'use client'

import { useActionState } from 'react'
import { saveMonthlyLimits, saveMonthlyOptions, type ActionState } from '@/app/actions'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useActionToast } from '@/hooks/use-action-toast'
import type { MonthlyOptions, MonthlyPile } from '@/lib/monthly-plan'
import { cn, formatGrade, formatTons } from '@/lib/utils'

const MODES = [
  {
    id: 'drain',
    title: 'Разгрузка склада',
    text: 'Сначала забирает максимум бедной руды, богатой добирает ровно до нужного содержания. Бедные штабели не копятся.',
  },
  {
    id: 'precise',
    title: 'Точное попадание',
    text: 'Смешивает штабели, ближайшие к нужному содержанию. Богатая и бедная руда остаются в запасе на корректировку.',
  },
] as const

function tonsValue(v: number | null) {
  return v == null ? '' : String(v)
}

export function MonthlyBlendSettings({
  month,
  options,
  piles,
}: {
  month: string
  options: MonthlyOptions
  piles: MonthlyPile[]
}) {
  const [optState, optAction, optPending] = useActionState<ActionState, FormData>(saveMonthlyOptions, null)
  const [limState, limAction, limPending] = useActionState<ActionState, FormData>(saveMonthlyLimits, null)
  useActionToast(optState)
  useActionToast(limState)
  const monthKey = month.slice(0, 7)

  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle>Параметры автошихты</CardTitle>
          <CardDescription className="leading-relaxed text-pretty">
            Действуют на весь месяц. Автошихта только предлагает расчёт: в сменное задание он попадает, когда вы
            нажмёте «Записать».
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form action={optAction} className="flex flex-col gap-5">
            <input type="hidden" name="month" value={monthKey} />
            <label className="flex items-center gap-3 text-sm font-medium">
              <input
                type="checkbox"
                name="enabled"
                defaultChecked={options.enabled}
                className="size-4 accent-primary"
              />
              Автошихта включена
            </label>

            <fieldset className="flex flex-col gap-2">
              <legend className="mb-2 text-sm font-medium">Режим подбора</legend>
              <div className="grid gap-3 md:grid-cols-2">
                {MODES.map((m) => (
                  <label
                    key={m.id}
                    className={cn(
                      'flex cursor-pointer gap-3 rounded-md border border-border p-3 has-[:checked]:border-primary has-[:checked]:bg-primary/5',
                    )}
                  >
                    <input
                      type="radio"
                      name="mode"
                      value={m.id}
                      defaultChecked={options.mode === m.id}
                      className="mt-0.5 size-4 accent-primary"
                    />
                    <span className="flex flex-col gap-1">
                      <span className="text-sm font-medium">{m.title}</span>
                      <span className="text-xs leading-relaxed text-muted-foreground">{m.text}</span>
                    </span>
                  </label>
                ))}
              </div>
            </fieldset>

            <div className="flex flex-wrap items-end gap-4">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="mp-max-piles">Не больше штабелей в смене</Label>
                <Input
                  id="mp-max-piles"
                  name="maxPiles"
                  inputMode="numeric"
                  placeholder="без ограничения"
                  className="w-44 font-mono tabular-nums"
                  defaultValue={options.maxPiles ?? ''}
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="mp-max-shift">Макс. переработка за смену, т</Label>
                <Input
                  id="mp-max-shift"
                  name="maxShiftT"
                  inputMode="decimal"
                  placeholder="без ограничения"
                  className="w-44 font-mono tabular-nums"
                  defaultValue={tonsValue(options.maxShiftT)}
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="mp-max-share">Доля одного штабеля, не более %</Label>
                <Input
                  id="mp-max-share"
                  name="maxSharePct"
                  inputMode="decimal"
                  placeholder="без ограничения"
                  className="w-44 font-mono tabular-nums"
                  defaultValue={tonsValue(options.maxSharePct)}
                />
              </div>
              <Button type="submit" disabled={optPending}>
                {optPending ? 'Сохранение…' : 'Сохранить параметры'}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Ограничения по штабелям</CardTitle>
          <CardDescription className="leading-relaxed text-pretty">
            Снимите галочку, чтобы штабель не участвовал в автошихте. Лимит за смену — потолок для погрузчика, лимит
            за месяц — сколько всего можно взять из штабеля в этом месяце, с учётом уже поданного. Доля в шихте —
            сколько процентов сменной подачи может занимать штабель; пусто — действует общая доля из параметров
            {options.maxSharePct != null ? ` (${options.maxSharePct} %)` : ''}.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {piles.length ? (
            <form action={limAction} className="flex flex-col gap-4">
              <input type="hidden" name="month" value={monthKey} />
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="w-10">
                        <span className="sr-only">Участвует</span>
                      </TableHead>
                      <TableHead>Штабель</TableHead>
                      <TableHead className="text-right">Au, г/т</TableHead>
                      <TableHead className="text-right">Остаток, т</TableHead>
                      <TableHead className="text-right">Подано за месяц, т</TableHead>
                      <TableHead className="text-right">Лимит за смену, т</TableHead>
                      <TableHead className="text-right">Лимит за месяц, т</TableHead>
                      <TableHead className="text-right">Доля в шихте, %</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {piles.map((p) => (
                      <TableRow key={p.id}>
                        <TableCell>
                          <input type="hidden" name="pileId" value={p.id} />
                          <input
                            type="checkbox"
                            name={`use-${p.id}`}
                            defaultChecked={!p.limit.excluded}
                            aria-label={`${p.name}: участвует в автошихте`}
                            className="size-4 accent-primary"
                          />
                        </TableCell>
                        <TableCell className="font-medium">{p.name}</TableCell>
                        <TableCell className="text-right font-mono tabular-nums">{formatGrade(p.grade)}</TableCell>
                        <TableCell className="text-right font-mono tabular-nums">{formatTons(p.balance)}</TableCell>
                        <TableCell className="text-right font-mono tabular-nums">{formatTons(p.usedMonthT)}</TableCell>
                        <TableCell className="text-right">
                          <Input
                            name={`maxShift-${p.id}`}
                            inputMode="decimal"
                            placeholder="—"
                            aria-label={`${p.name}: лимит за смену, т`}
                            defaultValue={tonsValue(p.limit.maxShiftT)}
                            className="ml-auto h-8 w-28 text-right font-mono tabular-nums"
                          />
                        </TableCell>
                        <TableCell className="text-right">
                          <Input
                            name={`maxMonth-${p.id}`}
                            inputMode="decimal"
                            placeholder="—"
                            aria-label={`${p.name}: лимит за месяц, т`}
                            defaultValue={tonsValue(p.limit.maxMonthT)}
                            className="ml-auto h-8 w-28 text-right font-mono tabular-nums"
                          />
                        </TableCell>
                        <TableCell className="text-right">
                          <Input
                            name={`maxShare-${p.id}`}
                            inputMode="decimal"
                            placeholder={options.maxSharePct != null ? String(options.maxSharePct) : '—'}
                            aria-label={`${p.name}: максимальная доля в шихте, %`}
                            defaultValue={tonsValue(p.limit.maxSharePct)}
                            className="ml-auto h-8 w-20 text-right font-mono tabular-nums"
                          />
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
              <div>
                <Button type="submit" disabled={limPending}>
                  {limPending ? 'Сохранение…' : 'Сохранить ограничения'}
                </Button>
              </div>
            </form>
          ) : (
            <p className="text-sm text-muted-foreground">Нет активных штабелей с остатком.</p>
          )}
        </CardContent>
      </Card>
    </>
  )
}
