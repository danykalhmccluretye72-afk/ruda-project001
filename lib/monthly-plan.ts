import 'server-only'
import { and, eq, gte, lt, or, sql } from 'drizzle-orm'
import { db, pool } from './db'
import { monthlyPlans, oreFeeds, shiftPlanAlts } from './db/schema'
import { processingFeed } from './feed-kinds'
import { autoBlend, drainBlend, type BlendAllocation, type BlendResult } from './auto-blend'
import type { StockpileBalance } from './queries'
import { nextShift, type ShiftKey } from './shift'

export function monthOf(date: string) {
  return `${date.slice(0, 7)}-01`
}

function nextMonth(month: string) {
  const [y, m] = month.split('-').map(Number)
  return new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 10)
}

/** Смен до конца месяца, включая выбранную. */
export function remainingShifts(key: ShiftKey) {
  const [y, m, d] = key.date.split('-').map(Number)
  const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate()
  return (daysInMonth - d + 1) * 2 - (key.shift === 2 ? 1 : 0)
}

export async function getShiftPlanAlt(key: ShiftKey): Promise<Map<number, number>> {
  const rows = await db
    .select({ stockpileId: shiftPlanAlts.stockpileId, plannedT: shiftPlanAlts.plannedT })
    .from(shiftPlanAlts)
    .where(and(eq(shiftPlanAlts.shiftDate, key.date), eq(shiftPlanAlts.shiftNo, key.shift)))
  return new Map(rows.map((r) => [r.stockpileId, Number(r.plannedT)]))
}

/* ---------- Настройки автошихты на месяц ---------- */

export type BlendMode = 'precise' | 'drain'
export type MonthlyOptions = {
  enabled: boolean
  mode: BlendMode
  maxPiles: number | null
  /** Максимальная переработка за смену, т (производительность дробления) */
  maxShiftT: number | null
  /** Не больше этой доли одного штабеля в сменной шихте, % (по умолчанию для всех) */
  maxSharePct: number | null
}
export type PileLimit = {
  excluded: boolean
  maxShiftT: number | null
  maxMonthT: number | null
  /** Индивидуальная доля штабеля в шихте, %; перекрывает общую */
  maxSharePct: number | null
}

export const DEFAULT_OPTIONS: MonthlyOptions = {
  enabled: true,
  mode: 'drain',
  maxPiles: 3,
  maxShiftT: null,
  maxSharePct: null,
}
const NO_LIMIT: PileLimit = { excluded: false, maxShiftT: null, maxMonthT: null, maxSharePct: null }

export function effectiveSharePct(limit: PileLimit, options: MonthlyOptions) {
  return limit.maxSharePct ?? options.maxSharePct
}
export const MAX_PILES_LIMIT = 10

let tablesReady: Promise<unknown> | null = null

export function ensureMonthlyTables() {
  tablesReady ??= pool
    .query(
      `create table if not exists monthly_plan_options (
        month date primary key,
        enabled boolean not null default true,
        mode text not null default 'drain',
        max_piles smallint,
        updated_at timestamptz not null default now()
      );
      create table if not exists monthly_pile_limits (
        month date not null,
        stockpile_id integer not null,
        excluded boolean not null default false,
        max_shift_t numeric(14,3),
        max_month_t numeric(14,3),
        primary key (month, stockpile_id)
      );
      alter table monthly_plan_options add column if not exists max_shift_t numeric(14,3);
      alter table monthly_plan_options add column if not exists max_share_pct numeric(5,2);
      alter table monthly_pile_limits add column if not exists max_share_pct numeric(5,2);`,
    )
    .catch((error) => {
      tablesReady = null
      throw error
    })
  return tablesReady
}

async function getOptions(month: string): Promise<MonthlyOptions> {
  await ensureMonthlyTables()
  const { rows } = await pool.query<{
    enabled: boolean
    mode: string
    max_piles: number | null
    max_shift_t: string | null
    max_share_pct: string | null
  }>('select enabled, mode, max_piles, max_shift_t, max_share_pct from monthly_plan_options where month = $1', [month])
  const row = rows[0]
  if (!row) return DEFAULT_OPTIONS
  return {
    enabled: row.enabled,
    mode: row.mode === 'precise' ? 'precise' : 'drain',
    maxPiles: row.max_piles && row.max_piles > 0 ? row.max_piles : null,
    maxShiftT: positiveOrNull(row.max_shift_t),
    maxSharePct: positiveOrNull(row.max_share_pct),
  }
}

function positiveOrNull(v: string | null) {
  if (v == null) return null
  const n = Number(v)
  return Number.isFinite(n) && n > 0 ? n : null
}

async function getLimits(month: string): Promise<Map<number, PileLimit>> {
  await ensureMonthlyTables()
  const { rows } = await pool.query<{
    stockpile_id: number
    excluded: boolean
    max_shift_t: string | null
    max_month_t: string | null
    max_share_pct: string | null
  }>(
    'select stockpile_id, excluded, max_shift_t, max_month_t, max_share_pct from monthly_pile_limits where month = $1',
    [month],
  )
  return new Map(
    rows.map((r) => [
      r.stockpile_id,
      {
        excluded: r.excluded,
        maxShiftT: r.max_shift_t == null ? null : Number(r.max_shift_t),
        maxMonthT: r.max_month_t == null ? null : Number(r.max_month_t),
        maxSharePct: positiveOrNull(r.max_share_pct),
      },
    ]),
  )
}

/* ---------- Расчёт ---------- */

export type MonthlyPile = {
  id: number
  name: string
  grade: number
  balance: number
  usedMonthT: number
  limit: PileLimit
  /** Сколько можно взять до конца месяца с учётом лимитов */
  capT: number
  /** Сколько возьмём по прогнозу */
  takeT: number
}

export type ScheduleRow = {
  key: ShiftKey
  totalT: number
  grade: number
  byPile: Record<number, number>
  stockAfterT: number
}

export type MonthlyDeficit = {
  shortT: number
  metalShortG: number
  /** Содержание руды, которую нужно завезти на недостающий тоннаж */
  neededGradeForShort: number | null
  /** Если тоннажа хватает, но металла нет: какую бедную руду заменить и на какое содержание */
  replace: { name: string; tons: number; neededGrade: number } | null
}

export type MonthlyStatus = {
  month: string
  plan: { tonnageT: number; auGrade: number } | null
  options: MonthlyOptions
  factT: number
  factGrade: number
  remainingT: number
  remainingShifts: number
  perShiftT: number
  targetGrade: number
  /** Сколько успеет переработать дробление до конца месяца при лимите за смену */
  capacityT: number | null
  /** Сколько не успеем переработать из-за лимита за смену */
  capacityShortT: number
  /** Какое содержание нужно на доступный тоннаж, чтобы всё равно выполнить план по металлу */
  capacityGrade: number | null
  stockT: number
  piles: MonthlyPile[]
  horizon: BlendResult | null
  schedule: ScheduleRow[]
  deficit: MonthlyDeficit | null
  suggestion: BlendResult | null
}

const EPS = 0.05

export async function getMonthlyStatus(key: ShiftKey, balances: StockpileBalance[]): Promise<MonthlyStatus> {
  const month = monthOf(key.date)
  const beforeShift = or(
    lt(oreFeeds.shiftDate, key.date),
    and(eq(oreFeeds.shiftDate, key.date), lt(oreFeeds.shiftNo, key.shift)),
  )
  const [planRows, factRows, options, limits] = await Promise.all([
    db.select().from(monthlyPlans).where(eq(monthlyPlans.month, month)),
    db
      .select({
        stockpileId: oreFeeds.stockpileId,
        tonnage: sql<string>`coalesce(sum(${oreFeeds.bucketCount} * ${oreFeeds.bucketWeightT}), 0)`,
        metal: sql<string>`coalesce(sum(${oreFeeds.bucketCount} * ${oreFeeds.bucketWeightT} * ${oreFeeds.auGrade}), 0)`,
      })
      .from(oreFeeds)
      .where(and(processingFeed, gte(oreFeeds.shiftDate, month), lt(oreFeeds.shiftDate, nextMonth(month)), beforeShift))
      .groupBy(oreFeeds.stockpileId),
    getOptions(month),
    getLimits(month),
  ])

  const usedByPile = new Map(factRows.map((r) => [r.stockpileId, Number(r.tonnage)]))
  const factT = factRows.reduce((s, r) => s + Number(r.tonnage), 0)
  const factMetal = factRows.reduce((s, r) => s + Number(r.metal), 0)
  const shifts = remainingShifts(key)
  const planRow = planRows[0]
  const plan = planRow ? { tonnageT: Number(planRow.tonnageT), auGrade: Number(planRow.auGrade) } : null

  const stockPiles = balances.filter((b) => b.isActive && b.balance > EPS)
  const stockT = stockPiles.reduce((s, b) => s + b.balance, 0)

  const remainingT = plan ? Math.max(0, plan.tonnageT - factT) : 0
  const capacityT = options.maxShiftT != null ? options.maxShiftT * shifts : null
  const horizonNeedT = capacityT != null ? Math.min(remainingT, capacityT) : remainingT

  const piles: MonthlyPile[] = stockPiles
    .map((b) => {
      const limit = limits.get(b.id) ?? NO_LIMIT
      const sharePct = effectiveSharePct(limit, options)
      const usedMonthT = usedByPile.get(b.id) ?? 0
      const capT = limit.excluded
        ? 0
        : Math.max(
            0,
            Math.min(
              b.balance,
              limit.maxShiftT != null ? limit.maxShiftT * shifts : Number.POSITIVE_INFINITY,
              limit.maxMonthT != null ? limit.maxMonthT - usedMonthT : Number.POSITIVE_INFINITY,
              sharePct != null ? (horizonNeedT * sharePct) / 100 : Number.POSITIVE_INFINITY,
            ),
          )
      return { id: b.id, name: b.name, grade: b.auGrade, balance: b.balance, usedMonthT, limit, capT, takeT: 0 }
    })
    .sort((a, b) => b.grade - a.grade)

  const base = {
    month,
    plan,
    options,
    factT,
    factGrade: factT > 0 ? factMetal / factT : 0,
    remainingShifts: shifts,
    stockT,
    piles,
    capacityT,
  }

  if (!plan) {
    return {
      ...base,
      capacityShortT: 0,
      capacityGrade: null,
      remainingT: 0,
      perShiftT: 0,
      targetGrade: 0,
      horizon: null,
      schedule: [],
      deficit: null,
      suggestion: null,
    }
  }

  const remainingMetal = Math.max(0, plan.tonnageT * plan.auGrade - factMetal)
  const targetGrade = remainingT > 0 ? remainingMetal / remainingT : plan.auGrade
  const perShiftT = shifts > 0 ? horizonNeedT / shifts : 0
  const capacityShortT = Math.max(0, remainingT - horizonNeedT)
  const capacityGrade = capacityShortT > 0.5 && horizonNeedT > EPS ? remainingMetal / horizonNeedT : null

  if (!options.enabled || remainingT <= EPS || shifts <= 0) {
    return {
      ...base,
      remainingT,
      perShiftT,
      targetGrade,
      capacityShortT,
      capacityGrade,
      horizon: null,
      schedule: [],
      deficit: null,
      suggestion: null,
    }
  }

  const blendPiles = piles
    .filter((p) => p.capT > EPS)
    .map((p) => ({ id: p.id, name: p.name, grade: p.grade, available: p.capT }))
  const horizon =
    options.mode === 'drain'
      ? drainBlend(blendPiles, horizonNeedT, targetGrade)
      : autoBlend(blendPiles, horizonNeedT, targetGrade)

  const takeById = new Map(horizon.allocations.map((a) => [a.id, a.tons]))
  for (const p of piles) p.takeT = takeById.get(p.id) ?? 0

  const schedule = buildSchedule(key, shifts, horizon.allocations, piles, options, stockT)
  const deficit = buildDeficit(horizonNeedT, horizonNeedT * targetGrade, horizon)

  return {
    ...base,
    remainingT,
    perShiftT,
    targetGrade,
    capacityShortT,
    capacityGrade,
    horizon,
    schedule,
    deficit,
    suggestion: schedule[0] ? scheduleRowToBlend(schedule[0], piles) : null,
  }
}

/**
 * Раскладывает месячную квоту по сменам: каждая смена берёт равную долю оставшейся квоты
 * с её средним содержанием, не больше `maxPiles` штабелей, не больше сменного лимита штабеля,
 * его доли в шихте и производительности дробления за смену.
 */
function buildSchedule(
  start: ShiftKey,
  shifts: number,
  horizon: BlendAllocation[],
  piles: MonthlyPile[],
  options: MonthlyOptions,
  stockT: number,
): ScheduleRow[] {
  const quota = new Map(horizon.map((a) => [a.id, a.tons]))
  const info = new Map(piles.map((p) => [p.id, p]))
  const rows: ScheduleRow[] = []
  let stock = stockT
  let cursor = start

  for (let i = 0; i < shifts; i++) {
    const left = [...quota.entries()].filter(([, t]) => t > EPS)
    const qTotal = left.reduce((s, [, t]) => s + t, 0)
    if (qTotal <= EPS) break
    const qMetal = left.reduce((s, [id, t]) => s + t * (info.get(id)?.grade ?? 0), 0)
    const need = Math.min(qTotal / (shifts - i), options.maxShiftT ?? Number.POSITIVE_INFINITY)
    const pool = left.map(([id, t]) => {
      const p = info.get(id)
      const sharePct = p ? effectiveSharePct(p.limit, options) : null
      const cap = Math.min(
        p?.limit.maxShiftT ?? Number.POSITIVE_INFINITY,
        sharePct != null ? (need * sharePct) / 100 : Number.POSITIVE_INFINITY,
      )
      return { id, name: p?.name ?? '', grade: p?.grade ?? 0, available: Math.min(t, cap) }
    })
    const shiftBlend = autoBlend(pool, need, qMetal / qTotal, { maxPiles: options.maxPiles })
    const byPile: Record<number, number> = {}
    for (const a of shiftBlend.allocations) {
      byPile[a.id] = a.tons
      quota.set(a.id, (quota.get(a.id) ?? 0) - a.tons)
    }
    stock -= shiftBlend.totalT
    rows.push({ key: cursor, totalT: shiftBlend.totalT, grade: shiftBlend.grade, byPile, stockAfterT: Math.max(0, stock) })
    cursor = nextShift(cursor)
  }
  return rows
}

function scheduleRowToBlend(row: ScheduleRow, piles: MonthlyPile[]): BlendResult {
  const allocations = piles
    .filter((p) => (row.byPile[p.id] ?? 0) > 0)
    .map((p) => ({ id: p.id, name: p.name, grade: p.grade, tons: row.byPile[p.id] }))
    .sort((a, b) => b.tons - a.tons)
  return { allocations, totalT: row.totalT, grade: row.grade, shortT: 0 }
}

function buildDeficit(remainingT: number, remainingMetal: number, horizon: BlendResult): MonthlyDeficit | null {
  const horizonMetal = horizon.totalT * horizon.grade
  const shortT = Math.max(0, remainingT - horizon.totalT)
  const metalShortG = Math.max(0, remainingMetal - horizonMetal)
  if (shortT <= 0.5 && metalShortG <= remainingMetal * 0.005) return null

  let replace: MonthlyDeficit['replace'] = null
  if (shortT <= 0.5 && metalShortG > 0) {
    const poorest = [...horizon.allocations].sort((a, b) => a.grade - b.grade)[0]
    if (poorest && poorest.tons > 0) {
      replace = {
        name: poorest.name,
        tons: poorest.tons,
        neededGrade: (metalShortG + poorest.tons * poorest.grade) / poorest.tons,
      }
    }
  }
  return {
    shortT,
    metalShortG,
    neededGradeForShort: shortT > 0.5 ? metalShortG / shortT : null,
    replace,
  }
}
