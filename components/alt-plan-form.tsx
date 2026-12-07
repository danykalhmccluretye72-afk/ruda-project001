'use client'

import { useActionState, useState } from 'react'
import { saveAltShiftPlan, switchToAltPlan, type ActionState } from '@/app/actions'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useActionToast } from '@/hooks/use-action-toast'
import { formatShift, type ShiftKey } from '@/lib/shift'
import { formatGrade, formatTons } from '@/lib/utils'

type Row = { id: number; name: string; balance: number; auGrade: number; planned: number; mainPlanned: number }

function toNumber(value: string) {
  const n = Number(value.replace(',', '.'))
  return Number.isFinite(n) && n > 0 ? n : 0
}

export function AltPlanForm({ shift, rows }: { shift: ShiftKey; rows: Row[] }) {
  const [values, setValues] = useState<Record<number, string>>(() =>
    Object.fromEntries(rows.map((r) => [r.id, r.planned > 0 ? String(r.planned) : ''])),
  )
  const [state, formAction, pending] = useActionState<ActionState, FormData>(saveAltShiftPlan, null)
  const [switchState, switchAction, switching] = useActionState<ActionState, FormData>(switchToAltPlan, null)
  useActionToast(state)
  useActionToast(switchState)

  const parsed = rows.map((r) => ({ ...r, value: toNumber(values[r.id] ?? '') }))
  const total = parsed.reduce((s, r) => s + r.value, 0)
  const grade = total > 0 ? parsed.reduce((s, r) => s + r.value * r.auGrade, 0) / total : 0
  const mainTotal = rows.reduce((s, r) => s + r.mainPlanned, 0)
  const mainGrade = mainTotal > 0 ? rows.reduce((s, r) => s + r.mainPlanned * r.auGrade, 0) / mainTotal : 0
  const savedTotal = rows.reduce((s, r) => s + r.planned, 0)
  const short = parsed.filter((r) => r.value > r.balance)

  return (
    <div className="flex flex-col gap-6">
      <Card>
        <CardHeader>
          <CardTitle>Альтернативная шихта · {formatShift(shift)}</CardTitle>
          <CardDescription className="leading-relaxed text-pretty">
            Запасной вариант на случай, если основная шихта не может быть выполнена: штабель недоступен, техника на
            ремонте, руда не подошла. Переход меняет шихты местами — пульт погрузчика сразу работает по альтернативной,
            а прежняя основная остаётся запасной.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <form action={formAction} className="flex flex-col gap-4">
            <input type="hidden" name="shiftDate" value={shift.date} />
            <input type="hidden" name="shiftNo" value={shift.shift} />
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Штабель</TableHead>
                    <TableHead className="text-right">Остаток, т</TableHead>
                    <TableHead className="text-right">Au, г/т</TableHead>
                    <TableHead className="text-right">Основная, т</TableHead>
                    <TableHead className="w-36 text-right">Альтернативная, т</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {parsed.map((r) => (
                    <TableRow key={r.id}>
                      <TableCell className="font-medium">{r.name}</TableCell>
                      <TableCell className="text-right font-mono tabular-nums">{formatTons(r.balance)}</TableCell>
                      <TableCell className="text-right font-mono tabular-nums">{formatGrade(r.auGrade)}</TableCell>
                      <TableCell className="text-right font-mono tabular-nums text-muted-foreground">
                        {r.mainPlanned > 0 ? formatTons(r.mainPlanned) : '—'}
                      </TableCell>
                      <TableCell className="text-right">
                        <Input
                          name={`plan_${r.id}`}
                          inputMode="decimal"
                          aria-label={`Альтернативная шихта, ${r.name}, т`}
                          className="ml-auto w-32 text-right font-mono tabular-nums"
                          value={values[r.id] ?? ''}
                          onChange={(e) => setValues((v) => ({ ...v, [r.id]: e.target.value }))}
                          aria-invalid={r.value > r.balance || undefined}
                        />
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
                <TableFooter>
                  <TableRow>
                    <TableCell>Итого</TableCell>
                    <TableCell />
                    <TableCell />
                    <TableCell className="text-right font-mono tabular-nums">
                      {formatTons(mainTotal)} · {formatGrade(mainGrade)} г/т
                    </TableCell>
                    <TableCell className="text-right font-mono tabular-nums">
                      {formatTons(total)} · {formatGrade(grade)} г/т
                    </TableCell>
                  </TableRow>
                </TableFooter>
              </Table>
            </div>
            {short.length ? (
              <p role="status" className="text-sm text-destructive">
                Не хватает остатка: {short.map((r) => `${r.name} (−${formatTons(r.value - r.balance)} т)`).join(', ')}
              </p>
            ) : null}
            <div className="flex flex-wrap items-center gap-3">
              <Button type="submit" disabled={pending}>
                {pending ? 'Сохранение…' : 'Сохранить альтернативную'}
              </Button>
              <Button type="button" variant="ghost" onClick={() => setValues({})}>
                Очистить
              </Button>
            </div>
          </form>
          <form
            action={switchAction}
            className="flex flex-col gap-3 rounded-md border border-border bg-muted/40 p-4"
          >
            <input type="hidden" name="shiftDate" value={shift.date} />
            <input type="hidden" name="shiftNo" value={shift.shift} />
            <p className="text-sm leading-relaxed text-muted-foreground">
              {savedTotal > 0
                ? `Сохранена альтернатива на ${formatTons(savedTotal)} т. Переход действует только на эту смену.`
                : 'Сохраните альтернативную шихту, чтобы на неё можно было перейти.'}
            </p>
            <label className="flex flex-col gap-1.5 text-sm">
              <span className="font-medium">Почему основная шихта не может быть исполнена</span>
              <textarea
                name="reason"
                required
                minLength={3}
                maxLength={500}
                rows={2}
                disabled={savedTotal <= 0}
                placeholder="Например: штабель Б 273 залит водой, подъезд закрыт"
                className="rounded-md border border-input bg-background px-3 py-2 text-sm leading-relaxed"
              />
            </label>
            <Button type="submit" variant="secondary" className="self-start" disabled={switching || savedTotal <= 0}>
              {switching ? 'Переключение…' : 'Перейти на альтернативную'}
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  )
}
