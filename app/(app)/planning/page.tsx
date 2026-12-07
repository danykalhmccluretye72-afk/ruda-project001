import Link from 'next/link'
import { PageHeader } from '@/components/page-header'
import { PlanForm } from '@/components/plan-form'
import { ShiftPicker } from '@/components/shift-picker'
import { CrushingPlanForm } from '@/components/crushing-plan-form'
import { AltPlanForm } from '@/components/alt-plan-form'
import { MonthlyPlanPanel } from '@/components/monthly-plan-panel'
import {
  getBalances,
  getCrushingPlan,
  getLoaderCrushingState,
  getLoaders,
  getShiftFeedReport,
  getShiftPlan,
} from '@/lib/queries'
import { getMonthlyStatus, getShiftPlanAlt } from '@/lib/monthly-plan'
import { getShift, parseShiftKey, shiftHref, type ShiftKey } from '@/lib/shift'
import { cn } from '@/lib/utils'

import { requireOperatorPage } from '@/lib/session'

export const dynamic = 'force-dynamic'

const TABS = [
  { id: 'blend', label: 'Шихта' },
  { id: 'alt', label: 'Альтернативная' },
  { id: 'month', label: 'Месячный план' },
  { id: 'crushing', label: 'Дробление' },
] as const
type Tab = (typeof TABS)[number]['id']

const DESCRIPTIONS: Record<Tab, string> = {
  blend: 'Распределите тоннаж по штабелям или задайте пропорции на смену — содержание и количество ковшей считаются автоматически.',
  alt: 'Запасная шихта на смену и переход на неё, если основную выполнить не удаётся.',
  month: 'Месячный план переработки и автошихта по остаткам и содержаниям штабелей.',
  crushing: 'План подачи на дробление и целевой штабель для снятия с конуса.',
}

function PlanningTabs({ active, shift }: { active: Tab; shift: ShiftKey }) {
  return (
    <nav aria-label="Разделы планирования" className="mb-6 flex flex-wrap gap-1 rounded-lg bg-muted p-1 sm:w-fit">
      {TABS.map((t) => (
        <Link
          key={t.id}
          href={`${shiftHref('/planning', shift)}&tab=${t.id}`}
          aria-current={active === t.id ? 'page' : undefined}
          className={cn(
            'rounded-md px-3 py-1.5 text-sm font-medium transition-colors',
            active === t.id ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground',
          )}
        >
          {t.label}
        </Link>
      ))}
    </nav>
  )
}

export default async function PlanningPage({
  searchParams,
}: {
  searchParams: Promise<{ date?: string; shift?: string; tab?: string }>
}) {
  await requireOperatorPage()
  const params = await searchParams
  const current = getShift(new Date())
  const selected = parseShiftKey(params.date, params.shift) ?? current
  const tab: Tab = TABS.some((t) => t.id === params.tab) ? (params.tab as Tab) : 'blend'
  const key = `${selected.date}-${selected.shift}`

  const balances = await getBalances()

  let content: React.ReactNode
  if (tab === 'blend') {
    const [plan, report, loaders] = await Promise.all([
      getShiftPlan(selected),
      getShiftFeedReport(selected),
      getLoaders({ activeOnly: true }),
    ])
    const fedById = Object.fromEntries(report.byStockpile.map((l) => [l.stockpileId, l.tonnage]))
    content = (
      <PlanForm
        key={key}
        shift={selected}
        rows={balances
          .filter((b) => b.isActive || plan.has(b.id))
          .map((b) => ({
            id: b.id,
            name: b.name,
            balance: b.balance,
            auGrade: b.auGrade,
            planned: plan.get(b.id) ?? 0,
            fed: fedById[b.id] ?? 0,
          }))}
        loaders={loaders.map((l) => ({ id: l.id, name: l.name, bucketWeightT: l.bucketWeightT }))}
      />
    )
  } else if (tab === 'alt') {
    const [plan, alt] = await Promise.all([getShiftPlan(selected), getShiftPlanAlt(selected)])
    content = (
      <AltPlanForm
        key={`alt-${key}-${[...alt.values()].join('-')}`}
        shift={selected}
        rows={balances
          .filter((b) => b.isActive || plan.has(b.id) || alt.has(b.id))
          .map((b) => ({
            id: b.id,
            name: b.name,
            balance: b.balance,
            auGrade: b.auGrade,
            planned: alt.get(b.id) ?? 0,
            mainPlanned: plan.get(b.id) ?? 0,
          }))}
      />
    )
  } else if (tab === 'month') {
    const status = await getMonthlyStatus(selected, balances)
    content = <MonthlyPlanPanel key={`month-${key}`} shift={selected} status={status} />
  } else {
    const [crushPlan, crushState] = await Promise.all([getCrushingPlan(selected), getLoaderCrushingState(selected)])
    const crushFed = new Map(crushState.rows.map((r) => [r.stockpileId, r.fedT]))
    content = (
      <CrushingPlanForm
        key={`crush-${key}`}
        shift={selected}
        targetId={crushPlan.targetId}
        coneT={crushState.coneT}
        rows={balances
          .filter((b) => b.isActive || crushPlan.plan.has(b.id) || b.id === crushPlan.targetId)
          .map((b) => ({
            id: b.id,
            name: b.name,
            balance: b.balance,
            auGrade: b.auGrade,
            planned: crushPlan.plan.get(b.id) ?? 0,
            fed: crushFed.get(b.id) ?? 0,
          }))}
      />
    )
  }

  return (
    <>
      <PageHeader title="Планирование" description={DESCRIPTIONS[tab]} />
      <PlanningTabs active={tab} shift={selected} />
      <div className="mb-6">
        <ShiftPicker path="/planning" value={selected} current={current} query={`tab=${tab}`} />
      </div>
      {content}
    </>
  )
}
