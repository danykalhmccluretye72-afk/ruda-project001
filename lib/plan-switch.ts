import 'server-only'
import { and, eq, sql } from 'drizzle-orm'
import { db, pool } from '@/lib/db'
import { shiftPlanAlts, shiftPlans, stockpiles } from '@/lib/db/schema'
import type { ShiftKey, ShiftNo } from '@/lib/shift'
import { formatTons } from '@/lib/utils'

export const SWITCH_REASON_MIN = 3
export const SWITCH_REASON_MAX = 500

export type PlanSwitchEntry = {
  id: number
  shiftDate: string
  shiftNo: ShiftNo
  at: Date
  userName: string | null
  reason: string
  fromPlan: string
  toPlan: string
}

let tableReady: Promise<unknown> | null = null

function ensureTable() {
  tableReady ??= pool
    .query(
      `create table if not exists shift_plan_switches (
        id bigserial primary key,
        shift_date date not null,
        shift_no smallint not null,
        at timestamptz not null default now(),
        user_name text,
        reason text not null,
        from_plan text not null,
        to_plan text not null
      )`,
    )
    .catch((error) => {
      tableReady = null
      throw error
    })
  return tableReady
}

type PlanRow = { stockpileId: number; plannedT: string; name: string | null }

function describePlan(rows: PlanRow[]) {
  if (!rows.length) return 'не задана'
  const total = rows.reduce((s, r) => s + Number(r.plannedT), 0)
  const parts = rows
    .slice()
    .sort((a, b) => Number(b.plannedT) - Number(a.plannedT))
    .map((r) => `${r.name ?? '—'} ${formatTons(Number(r.plannedT))} т`)
  return `${formatTons(total)} т: ${parts.join('; ')}`
}

/** Swaps main and alternative blends for a shift and records who switched and why. */
export async function swapToAltPlan(key: ShiftKey, by: { userName: string | null; reason: string }) {
  await ensureTable()
  return db.transaction(async (tx) => {
    const mainWhere = and(eq(shiftPlans.shiftDate, key.date), eq(shiftPlans.shiftNo, key.shift))
    const altWhere = and(eq(shiftPlanAlts.shiftDate, key.date), eq(shiftPlanAlts.shiftNo, key.shift))
    const [main, alt] = await Promise.all([
      tx
        .select({ stockpileId: shiftPlans.stockpileId, plannedT: shiftPlans.plannedT, name: stockpiles.name })
        .from(shiftPlans)
        .leftJoin(stockpiles, eq(stockpiles.id, shiftPlans.stockpileId))
        .where(mainWhere),
      tx
        .select({ stockpileId: shiftPlanAlts.stockpileId, plannedT: shiftPlanAlts.plannedT, name: stockpiles.name })
        .from(shiftPlanAlts)
        .leftJoin(stockpiles, eq(stockpiles.id, shiftPlanAlts.stockpileId))
        .where(altWhere),
    ])
    if (!alt.length) return false
    const strip = (rows: PlanRow[]) => rows.map((r) => ({ shiftDate: key.date, shiftNo: key.shift, stockpileId: r.stockpileId, plannedT: r.plannedT }))
    await tx.delete(shiftPlans).where(mainWhere)
    await tx.delete(shiftPlanAlts).where(altWhere)
    await tx.insert(shiftPlans).values(strip(alt))
    if (main.length) await tx.insert(shiftPlanAlts).values(strip(main))
    await tx.execute(sql`
      insert into shift_plan_switches (shift_date, shift_no, user_name, reason, from_plan, to_plan)
      values (${key.date}, ${key.shift}, ${by.userName}, ${by.reason}, ${describePlan(main)}, ${describePlan(alt)})`)
    return true
  })
}

export async function getAltPlanRows(key: ShiftKey) {
  const rows = await db
    .select({ name: stockpiles.name, plannedT: shiftPlanAlts.plannedT })
    .from(shiftPlanAlts)
    .innerJoin(stockpiles, eq(stockpiles.id, shiftPlanAlts.stockpileId))
    .where(and(eq(shiftPlanAlts.shiftDate, key.date), eq(shiftPlanAlts.shiftNo, key.shift)))
  return rows
    .map((r) => ({ name: r.name, plannedT: Number(r.plannedT) }))
    .filter((r) => r.plannedT > 0)
    .sort((a, b) => b.plannedT - a.plannedT)
}

export type ActiveBlend = {
  kind: 'main' | 'alt'
  lastSwitch: { at: Date; userName: string | null; reason: string } | null
}

/** Each switch swaps the blends, so an odd number of switches means the shift runs on the alternative. */
export async function getActiveBlend(key: ShiftKey): Promise<ActiveBlend> {
  await ensureTable()
  const { rows } = await pool.query<{ total: string; at: Date | null; user_name: string | null; reason: string | null }>(
    `select count(*) over () as total, at, user_name, reason
     from shift_plan_switches where shift_date = $1::date and shift_no = $2
     order by at desc limit 1`,
    [key.date, key.shift],
  )
  const last = rows[0]
  if (!last) return { kind: 'main', lastSwitch: null }
  return {
    kind: Number(last.total) % 2 === 1 ? 'alt' : 'main',
    lastSwitch: last.at ? { at: last.at, userName: last.user_name, reason: last.reason ?? '' } : null,
  }
}

export async function listPlanSwitches(keys: ShiftKey[]): Promise<PlanSwitchEntry[]> {
  if (!keys.length) return []
  await ensureTable()
  const dates = keys.map((k) => k.date)
  const { rows } = await pool.query<{
    id: string
    shift_date: string
    shift_no: number
    at: Date
    user_name: string | null
    reason: string
    from_plan: string
    to_plan: string
  }>(
    `select id, to_char(shift_date, 'YYYY-MM-DD') as shift_date, shift_no, at, user_name, reason, from_plan, to_plan
     from shift_plan_switches where shift_date = any($1::date[]) order by at`,
    [dates],
  )
  const wanted = new Set(keys.map((k) => `${k.date}:${k.shift}`))
  return rows
    .filter((r) => wanted.has(`${r.shift_date}:${r.shift_no}`))
    .map((r) => ({
      id: Number(r.id),
      shiftDate: r.shift_date,
      shiftNo: r.shift_no as ShiftNo,
      at: r.at,
      userName: r.user_name,
      reason: r.reason,
      fromPlan: r.from_plan,
      toPlan: r.to_plan,
    }))
}
