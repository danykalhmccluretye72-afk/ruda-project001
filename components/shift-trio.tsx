import Link from 'next/link'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import type { StockpileBalance } from '@/lib/queries'
import { formatShift, shiftHref } from '@/lib/shift'
import {
  buildRows,
  shiftKindLabel as kindLabel,
  stockpileNames,
  summarizeColumn,
  type ShiftColumn,
} from '@/lib/shift-trio-rows'
import { cn, formatGrade, formatPercent, formatTons } from '@/lib/utils'

export type { ShiftColumn }

export function ShiftTrio({ columns, balances }: { columns: ShiftColumn[]; balances: StockpileBalance[] }) {
  const names = stockpileNames(balances)

  return (
    <section aria-labelledby="shift-trio-title" className="mb-6 flex flex-col gap-3">
      <h2 id="shift-trio-title" className="text-base font-semibold">
        Шихта по сменам
      </h2>
      <div className="grid gap-4 lg:grid-cols-3">
        {columns.map((col) => {
          const rows = buildRows(col, names)
          const { planT, factT, showFact, planGrade, grade } = summarizeColumn(col, rows, names)

          return (
            <Card key={col.kind} className={cn(col.kind === 'current' && 'border-primary')}>
              <CardHeader className="gap-1">
                <div className="flex items-center justify-between gap-2">
                  <CardTitle className="text-sm">{kindLabel[col.kind]}</CardTitle>
                  {col.kind === 'current' ? <Badge>сейчас</Badge> : null}
                </div>
                <Link
                  href={shiftHref(col.kind === 'next' ? '/planning' : '/shifts', col.key)}
                  className="text-xs text-muted-foreground underline-offset-4 hover:underline"
                >
                  {formatShift(col.key)}
                </Link>
              </CardHeader>
              <CardContent className="flex flex-col gap-3">
                <dl className="grid grid-cols-3 gap-2 text-xs">
                  <div>
                    <dt className="text-muted-foreground">План, т</dt>
                    <dd className="font-mono text-sm font-semibold tabular-nums">{formatTons(planT)}</dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground">Факт, т</dt>
                    <dd className="flex flex-col font-mono tabular-nums">
                      <span className="text-sm font-semibold">{showFact ? formatTons(factT) : '—'}</span>
                      {showFact ? (
                        <span
                          className={cn(
                            'text-xs',
                            planT > 0 && factT >= planT ? 'text-primary' : 'text-muted-foreground',
                          )}
                        >
                          {planT > 0 ? `${formatPercent((factT / planT) * 100)} плана` : 'без плана'}
                        </span>
                      ) : null}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground">Au, г/т</dt>
                    <dd className="flex flex-col font-mono tabular-nums">
                      <span className="text-sm font-semibold">{formatGrade(grade)}</span>
                      {showFact ? (
                        <span className="text-xs text-muted-foreground">
                          {planT > 0 ? `план ${formatGrade(planGrade)}` : 'без плана'}
                        </span>
                      ) : null}
                    </dd>
                  </div>
                </dl>
                {rows.length === 0 ? (
                  <p className="text-xs text-muted-foreground">
                    {col.kind === 'next' ? 'План не задан' : 'Подачи не было'}
                  </p>
                ) : (
                  <ul className="flex flex-col divide-y divide-border text-sm">
                    <li className="grid grid-cols-[minmax(0,1fr)_auto_3.5rem] items-center gap-3 pb-1 text-xs text-muted-foreground">
                      <span>Штабель</span>
                      <span className="text-right">{showFact ? 'факт / план, т' : 'план, т'}</span>
                      <span className="text-right">{showFact ? 'вып.' : 'доля'}</span>
                    </li>
                    {rows.map((r) => {
                      const pct = showFact
                        ? r.plan > 0
                          ? (r.fact / r.plan) * 100
                          : null
                        : planT > 0
                          ? (r.plan / planT) * 100
                          : null
                      return (
                        <li
                          key={r.id}
                          className="grid grid-cols-[minmax(0,1fr)_auto_3.5rem] items-center gap-3 py-1.5"
                        >
                          <span className="truncate" title={r.name}>
                            {r.name}
                          </span>
                          <span className="whitespace-nowrap text-right font-mono text-xs tabular-nums">
                            {showFact ? (
                              <>
                                <span className="font-semibold">{formatTons(r.fact)}</span>
                                {r.plan > 0 ? (
                                  <span className="text-muted-foreground"> / {formatTons(r.plan)}</span>
                                ) : (
                                  <span className="text-destructive"> вне плана</span>
                                )}
                              </>
                            ) : (
                              <span className="font-semibold">{formatTons(r.plan)}</span>
                            )}
                          </span>
                          <span
                            className={cn(
                              'whitespace-nowrap text-right font-mono text-xs tabular-nums',
                              showFact && r.plan > 0 && r.fact >= r.plan ? 'text-primary' : 'text-muted-foreground',
                            )}
                          >
                            {pct === null ? '—' : formatPercent(pct)}
                          </span>
                        </li>
                      )
                    })}
                  </ul>
                )}
              </CardContent>
            </Card>
          )
        })}
      </div>
    </section>
  )
}
