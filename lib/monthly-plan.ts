import 'server-only'
import { and, eq, gte, lt, or, sql } from 'drizzle-orm'
import { db } from './db'
import { monthlyPlans, oreFeeds, shiftPlanAlts } from './db/schema'
import { processingFeed } from './feed-kinds'
import { autoBlend, type BlendResult } from './auto-blend'
import type { StockpileBalance } from './queries'
import type { ShiftKey } from './shift'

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

export type MonthlyStatus = {
  month: string
  plan: { tonnageT: number; auGrade: number } | null
  factT: number
  factGrade: number
  remainingT: number
  remainingShifts: number
  perShiftT: number
  targetGrade: number
  suggestion: BlendResult | null
}

export async function getMonthlyStatus(key: ShiftKey, balances: StockpileBalance[]): Promise<MonthlyStatus> {
  const month = monthOf(key.date)
  const [planRows, factRows] = await Promise.all([
    db.select().from(monthlyPlans).where(eq(monthlyPlans.month, month)),
    db
      .select({
        tonnage: sql<string>`coalesce(sum(${oreFeeds.bucketCount} * ${oreFeeds.bucketWeightT}), 0)`,
        metal: sql<string>`coalesce(sum(${oreFeeds.bucketCount} * ${oreFeeds.bucketWeightT} * ${oreFeeds.auGrade}), 0)`,
      })
      .from(oreFeeds)
      .where(
        and(
          processingFeed,
          gte(oreFeeds.shiftDate, month),
          lt(oreFeeds.shiftDate, nextMonth(month)),
          or(lt(oreFeeds.shiftDate, key.date), and(eq(oreFeeds.shiftDate, key.date), lt(oreFeeds.shiftNo, key.shift))),
        ),
      ),
  ])

  const factT = Number(factRows[0]?.tonnage ?? 0)
  const factMetal = Number(factRows[0]?.metal ?? 0)
  const shifts = remainingShifts(key)
  const planRow = planRows[0]
  const plan = planRow ? { tonnageT: Number(planRow.tonnageT), auGrade: Number(planRow.auGrade) } : null

  if (!plan) {
    return {
      month,
      plan,
      factT,
      factGrade: factT > 0 ? factMetal / factT : 0,
      remainingT: 0,
      remainingShifts: shifts,
      perShiftT: 0,
      targetGrade: 0,
      suggestion: null,
    }
  }

  const remainingT = Math.max(0, plan.tonnageT - factT)
  const remainingMetal = plan.tonnageT * plan.auGrade - factMetal
  const targetGrade = remainingT > 0 ? Math.max(0, remainingMetal / remainingT) : plan.auGrade
  const perShiftT = shifts > 0 ? remainingT / shifts : 0

  const suggestion =
    perShiftT > 0
      ? autoBlend(
          balances
            .filter((b) => b.isActive && b.balance > 0)
            .map((b) => ({ id: b.id, name: b.name, available: b.balance, grade: b.auGrade })),
          perShiftT,
          targetGrade,
        )
      : null

  return {
    month,
    plan,
    factT,
    factGrade: factT > 0 ? factMetal / factT : 0,
    remainingT,
    remainingShifts: shifts,
    perShiftT,
    targetGrade,
    suggestion,
  }
}
