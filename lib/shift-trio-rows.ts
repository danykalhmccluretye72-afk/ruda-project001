import type { ShiftFeedReport, StockpileBalance } from '@/lib/queries'
import type { ShiftKey } from '@/lib/shift'

export type ShiftColumn = {
  key: ShiftKey
  kind: 'prev' | 'current' | 'next'
  plan: Map<number, number>
  report: ShiftFeedReport | null
}

export type ShiftTrioRow = { id: number; name: string; plan: number; fact: number; grade: number }

export const shiftKindLabel = { prev: 'Прошлая смена', current: 'Текущая смена', next: 'Будущая смена' } as const

export function stockpileNames(balances: StockpileBalance[]) {
  return new Map(balances.map((b) => [b.id, { name: b.name, grade: b.auGrade }]))
}

export function buildRows(column: ShiftColumn, names: Map<number, { name: string; grade: number }>): ShiftTrioRow[] {
  const ids = new Set<number>([...column.plan.keys(), ...(column.report?.byStockpile.map((l) => l.stockpileId) ?? [])])
  return [...ids]
    .map((id) => {
      const line = column.report?.byStockpile.find((l) => l.stockpileId === id)
      const info = names.get(id)
      return {
        id,
        name: line?.stockpileName ?? info?.name ?? '—',
        plan: column.plan.get(id) ?? 0,
        fact: line?.tonnage ?? 0,
        grade: line && line.tonnage > 0 ? line.metalG / line.tonnage : (info?.grade ?? 0),
      }
    })
    .sort((a, b) => a.name.localeCompare(b.name, 'ru'))
}

/** Итоги карточки смены: план, факт и содержание (для будущей смены — плановое). */
export function summarizeColumn(column: ShiftColumn, rows: ShiftTrioRow[], names: Map<number, { grade: number }>) {
  const planT = rows.reduce((s, r) => s + r.plan, 0)
  const factT = rows.reduce((s, r) => s + r.fact, 0)
  const showFact = column.kind !== 'next'
  const planGrade = planT > 0 ? rows.reduce((s, r) => s + r.plan * (names.get(r.id)?.grade ?? r.grade), 0) / planT : 0
  const grade = showFact ? (column.report?.grade ?? 0) : planGrade
  return { planT, factT, showFact, planGrade, grade }
}
