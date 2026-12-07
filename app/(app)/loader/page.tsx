import type { Metadata } from 'next'
import { CrushingConsole, type CrushPile } from '@/components/crushing-console'
import { LoaderConsole, type ConsolePile } from '@/components/loader-console'
import { bucketWeightFor, describeLoaderBucket } from '@/lib/bucket'
import { upcoming } from '@/lib/bucket-sequence'
import { formatTons } from '@/lib/utils'
import { getLoaderCrushingState, getLoaderShiftState, getLoaders, getStockpiles } from '@/lib/queries'
import { getActiveBlend, getAltPlanRows } from '@/lib/plan-switch'
import { requireLoaderPage } from '@/lib/session'
import { formatShift, getShift } from '@/lib/shift'

export const metadata: Metadata = { title: 'Погрузчик' }
export const dynamic = 'force-dynamic'

export default async function LoaderPage({
  searchParams,
}: {
  searchParams: Promise<{ loader?: string; mode?: string }>
}) {
  await requireLoaderPage()
  const { loader: loaderParam, mode: modeParam } = await searchParams
  const mode = modeParam === 'crush' ? 'crush' : 'process'
  const shift = getShift(new Date())
  const [machines, state, crushState, activePiles, altPlan, activeBlend] = await Promise.all([
    getLoaders({ activeOnly: true }),
    getLoaderShiftState(shift),
    mode === 'crush' ? getLoaderCrushingState(shift) : null,
    mode === 'crush' ? getStockpiles({ activeOnly: true }) : null,
    mode === 'crush' ? [] : getAltPlanRows(shift),
    mode === 'crush' ? null : getActiveBlend(shift),
  ])

  if (machines.length === 0) {
    return <p className="text-muted-foreground">Нет активных погрузчиков. Обратитесь к оператору.</p>
  }

  const machine = machines.find((m) => String(m.id) === loaderParam) ?? machines[0]
  const piles: ConsolePile[] = state.rows.map((r) => {
    // Без данных штабеля ковш не пересчитать — ориентируемся на номинальный вес погрузчика.
    const w = bucketWeightFor(machine, r) ?? machine.bucketWeightT
    return {
      id: r.stockpileId,
      name: r.name,
      auGrade: r.auGrade,
      bucketWeightT: w,
      plannedT: r.plannedT,
      fedT: r.fedT,
      planned: Math.max(1, Math.round(r.plannedT / w)),
      done: Math.round(r.fedT / w),
    }
  })
  const queue = upcoming(piles, 2)
  const last = state.recent[0]

  let crushing = null
  if (crushState) {
    const crushPiles: CrushPile[] = crushState.rows.map((r) => {
      const w = bucketWeightFor(machine, r) ?? machine.bucketWeightT
      return {
        id: r.stockpileId,
        name: r.name,
        bucketWeightT: w,
        plannedT: r.plannedT,
        fedT: r.fedT,
        planned: r.plannedT > 0 ? Math.max(1, Math.round(r.plannedT / w)) : 0,
        done: Math.round(r.fedT / w),
      }
    })
    const lastCrush = crushState.recent[0]
    crushing = (
      <CrushingConsole
        loaderId={machine.id}
        piles={crushPiles}
        extraPiles={(activePiles ?? [])
          .filter((p) => p.id !== crushState.target?.id)
          .map((p) => ({ id: p.id, name: p.name }))}
        currentId={upcoming(crushPiles.filter((p) => p.planned > 0), 1)[0] ?? null}
        target={
          crushState.target
            ? { name: crushState.target.name, bucketWeightT: bucketWeightFor(machine, crushState.target) }
            : null
        }
        coneT={crushState.coneT}
        coneBuckets={crushState.coneBuckets}
        previous={
          lastCrush
            ? {
                label:
                  lastCrush.kind === 'cone_out'
                    ? `С конуса → ${lastCrush.stockpileName ?? '—'}`
                    : `В бункер ← ${lastCrush.stockpileName ?? '—'}`,
                occurredAt: lastCrush.occurredAt,
              }
            : null
        }
      />
    )
  }

  return (
    <LoaderConsole
      shiftLabel={formatShift(shift)}
      loaders={machines.map((m) => ({ id: m.id, name: m.name, bucketLabel: describeLoaderBucket(m, formatTons) }))}
      loaderId={machine.id}
      piles={piles}
      currentId={queue[0] ?? null}
      nextId={queue[1] ?? null}
      previous={last ? { name: last.stockpileName ?? '—', occurredAt: last.occurredAt } : null}
      mode={mode}
      altPlan={altPlan}
      activeBlend={
        activeBlend
          ? {
              kind: activeBlend.kind,
              lastSwitch: activeBlend.lastSwitch
                ? {
                    at: activeBlend.lastSwitch.at.toISOString(),
                    userName: activeBlend.lastSwitch.userName,
                    reason: activeBlend.lastSwitch.reason,
                  }
                : null,
            }
          : null
      }
      crushing={crushing}
    />
  )
}
