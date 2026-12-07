'use client'

import { useActionState } from 'react'
import { applyAutoBlend, saveMonthlyPlan, type ActionState } from '@/app/actions'
import { MonthlyBlendSettings } from '@/components/monthly-blend-settings'
import { MonthlyForecast } from '@/components/monthly-forecast'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useActionToast } from '@/hooks/use-action-toast'
import type { MonthlyStatus } from '@/lib/monthly-plan'
import { formatShift, type ShiftKey } from '@/lib/shift'
import { formatGrade, formatTons } from '@/lib/utils'

const monthFormatter = new Intl.DateTimeFormat('ru-RU', { month: 'long', year: 'numeric', timeZone: 'UTC' })

function Figure({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="flex flex-col gap-1 rounded-md border border-border p-3">
      <span className="text-xs text-muted-foreground">{label}</span>
      <span className="font-mono text-lg font-semibold tabular-nums">{value}</span>
      {hint ? <span className="text-xs text-muted-foreground">{hint}</span> : null}
    </div>
  )
}

export function MonthlyPlanPanel({ shift, status }: { shift: ShiftKey; status: MonthlyStatus }) {
  const [planState, planAction, planPending] = useActionState<ActionState, FormData>(saveMonthlyPlan, null)
  const [autoState, autoAction, autoPending] = useActionState<ActionState, FormData>(applyAutoBlend, null)
  useActionToast(planState)
  useActionToast(autoState)

  const rawMonth = monthFormatter.format(new Date(`${status.month}T00:00:00Z`)).replace(' г.', '')
  const monthLabel = rawMonth.charAt(0).toUpperCase() + rawMonth.slice(1)
  const s = status.suggestion
  const gradeMiss = s && status.targetGrade > 0 ? Math.abs(s.grade - status.targetGrade) / status.targetGrade > 0.02 : false

  return (
    <div className="flex flex-col gap-6">
      <Card>
        <CardHeader>
          <CardTitle>Месячный план · {monthLabel}</CardTitle>
          <CardDescription className="leading-relaxed text-pretty">
            Тоннаж и содержание золота на месяц. Остаток плана делится на оставшиеся смены, требуемое содержание
            пересчитывается по фактической подаче — если первые смены шли беднее, автошихта предложит руду богаче.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-6">
          <form action={planAction} className="flex flex-wrap items-end gap-4">
            <input type="hidden" name="month" value={status.month.slice(0, 7)} />
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="mp-tonnage">План переработки, т</Label>
              <Input
                id="mp-tonnage"
                name="tonnageT"
                inputMode="decimal"
                required
                className="w-44 font-mono tabular-nums"
                defaultValue={status.plan ? String(status.plan.tonnageT) : ''}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="mp-grade">Содержание Au, г/т</Label>
              <Input
                id="mp-grade"
                name="auGrade"
                inputMode="decimal"
                required
                className="w-32 font-mono tabular-nums"
                defaultValue={status.plan ? String(status.plan.auGrade) : ''}
              />
            </div>
            <Button type="submit" disabled={planPending}>
              {planPending ? 'Сохранение…' : status.plan ? 'Обновить план' : 'Сохранить план'}
            </Button>
          </form>

          {status.plan ? (
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
              <Figure
                label="Подано до этой смены"
                value={`${formatTons(status.factT)} т`}
                hint={`${formatGrade(status.factGrade)} г/т`}
              />
              <Figure label="Осталось по плану" value={`${formatTons(status.remainingT)} т`} />
              <Figure
                label="На смену"
                value={`${formatTons(status.perShiftT)} т`}
                hint={`смен до конца месяца: ${status.remainingShifts}`}
              />
              <Figure label="Требуемое содержание" value={`${formatGrade(status.targetGrade)} г/т`} />
              {status.capacityShortT > 0.5 ? (
                <p role="alert" className="col-span-full text-sm text-destructive">
                  Дробление не успевает: при {formatTons(status.options.maxShiftT ?? 0)} т/смену до конца месяца
                  можно переработать {formatTons(status.capacityT ?? 0)} т, недобор {formatTons(status.capacityShortT)} т.
                  {status.capacityGrade != null
                    ? ` Чтобы закрыть план по металлу, содержание в шихте должно быть ${formatGrade(status.capacityGrade)} г/т.`
                    : ''}
                </p>
              ) : null}
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">Задайте план, чтобы получить автошихту.</p>
          )}
        </CardContent>
      </Card>

      <MonthlyBlendSettings month={status.month} options={status.options} piles={status.piles} />

      {status.plan && !status.options.enabled ? (
        <p className="text-sm text-muted-foreground">
          Автошихта выключена — прогноз и посменная раскладка не считаются. Включите её в параметрах.
        </p>
      ) : null}

      {status.plan && status.options.enabled ? (
        <Card>
          <CardHeader>
            <CardTitle>Автошихта · {formatShift(shift)}</CardTitle>
            <CardDescription className="leading-relaxed text-pretty">
              Первая строка посменного плана с учётом режима и лимитов. При записи расчёт повторяется на сервере
              по актуальным данным.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            {s && s.allocations.length ? (
              <>
                <div className="overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Штабель</TableHead>
                        <TableHead className="text-right">Au, г/т</TableHead>
                        <TableHead className="text-right">Тоннаж, т</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {s.allocations.map((a) => (
                        <TableRow key={a.id}>
                          <TableCell className="font-medium">{a.name}</TableCell>
                          <TableCell className="text-right font-mono tabular-nums">{formatGrade(a.grade)}</TableCell>
                          <TableCell className="text-right font-mono tabular-nums">{formatTons(a.tons)}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                    <TableFooter>
                      <TableRow>
                        <TableCell>Итого</TableCell>
                        <TableCell className="text-right font-mono tabular-nums">{formatGrade(s.grade)}</TableCell>
                        <TableCell className="text-right font-mono tabular-nums">{formatTons(s.totalT)}</TableCell>
                      </TableRow>
                    </TableFooter>
                  </Table>
                </div>
                {s.shortT > 0.5 || gradeMiss ? (
                  <div role="status" className="rounded-md border border-destructive/50 bg-destructive/10 p-3 text-sm leading-relaxed">
                    {s.shortT > 0.5 ? <p>Остатков не хватает на {formatTons(s.shortT)} т до сменного задания.</p> : null}
                    {gradeMiss ? (
                      <p>
                        Требуемое содержание {formatGrade(status.targetGrade)} г/т недостижимо из текущих штабелей —
                        подобрано ближайшее: {formatGrade(s.grade)} г/т.
                      </p>
                    ) : null}
                  </div>
                ) : null}
                <form action={autoAction} className="flex flex-wrap gap-3">
                  <input type="hidden" name="shiftDate" value={shift.date} />
                  <input type="hidden" name="shiftNo" value={shift.shift} />
                  <Button type="submit" name="target" value="main" disabled={autoPending}>
                    Записать в основную
                  </Button>
                  <Button type="submit" name="target" value="alt" variant="secondary" disabled={autoPending}>
                    Записать в альтернативную
                  </Button>
                </form>
              </>
            ) : (
              <p className="text-sm text-muted-foreground">
                {status.remainingT <= 0 ? 'Месячный план уже выполнен.' : 'Нет активных штабелей с остатком.'}
              </p>
            )}
          </CardContent>
        </Card>
      ) : null}

      {status.plan && status.options.enabled ? <MonthlyForecast status={status} /> : null}
    </div>
  )
}
