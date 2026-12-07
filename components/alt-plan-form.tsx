'use client'

import { useActionState, useState } from 'react'
import { saveAltShiftPlan, switchToAltPlan, type ActionState } from '@/app/actions'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { useActionToast } from '@/hooks/use-action-toast'
import { formatShift, type ShiftKey } from '@/lib/shift'
import { cn, formatGrade, formatPercent, formatTons } from '@/lib/utils'

type Row = { id: number; name: string; balance: number; auGrade: number; planned: number; mainPlanned: number }
type Mode = 'tons' | 'ratio'

function toNumber(value: string) {
  const n = Number(value.replace(',', '.'))
  return Number.isFinite(n) && n > 0 ? n : 0
}

function round1(n: number) {
  return Math.round(n * 10) / 10
}

export function AltPlanForm({ shift, rows }: { shift: ShiftKey; rows: Row[] }) {
  const savedTotal = rows.reduce((s, r) => s + r.planned, 0)
  const mainTotal = rows.reduce((s, r) => s + r.mainPlanned, 0)

  const [mode, setMode] = useState<Mode>('tons')
  const [values, setValues] = useState<Record<number, string>>(() =>
    Object.fromEntries(rows.map((r) => [r.id, r.planned > 0 ? String(r.planned) : ''])),
  )
  const [shares, setShares] = useState<Record<number, string>>({})
  const [targetTotal, setTargetTotal] = useState(() => {
    const base = savedTotal > 0 ? savedTotal : mainTotal
    return base > 0 ? String(round1(base)) : ''
  })

  const [state, formAction, pending] = useActionState<ActionState, FormData>(saveAltShiftPlan, null)
  const [switchState, switchAction, switching] = useActionState<ActionState, FormData>(switchToAltPlan, null)
  useActionToast(state)
  useActionToast(switchState)

  const shareSum = rows.reduce((s, r) => s + toNumber(shares[r.id] ?? ''), 0)
  const target = toNumber(targetTotal)

  function plannedFor(id: number) {
    if (mode === 'tons') return toNumber(values[id] ?? '')
    if (shareSum <= 0) return 0
    return (target * toNumber(shares[id] ?? '')) / shareSum
  }

  function switchMode(next: Mode) {
    if (next === mode) return
    if (next === 'ratio') {
      const total = rows.reduce((s, r) => s + toNumber(values[r.id] ?? ''), 0)
      setShares(
        Object.fromEntries(
          rows.map((r) => {
            const t = toNumber(values[r.id] ?? '')
            return [r.id, total > 0 && t > 0 ? String(round1((t / total) * 100)) : '']
          }),
        ),
      )
      if (total > 0) setTargetTotal(String(round1(total)))
    } else {
      setValues(
        Object.fromEntries(
          rows.map((r) => {
            const t = plannedFor(r.id)
            return [r.id, t > 0 ? String(round1(t)) : '']
          }),
        ),
      )
    }
    setMode(next)
  }

  function clearAll() {
    setValues({})
    setShares({})
  }

  const parsed = rows.map((r) => {
    const value = plannedFor(r.id)
    return { ...r, value, over: value > Math.max(0, r.balance) + 1e-9 }
  })
  const total = parsed.reduce((s, r) => s + r.value, 0)
  const grade = total > 0 ? parsed.reduce((s, r) => s + r.value * r.auGrade, 0) / total : 0
  const mainGrade = mainTotal > 0 ? rows.reduce((s, r) => s + r.mainPlanned * r.auGrade, 0) / mainTotal : 0
  const short = parsed.filter((r) => r.over)

  return (
    <div className="flex flex-col gap-6">
      <Card>
        <CardHeader className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex flex-col gap-1.5">
            <CardTitle>Альтернативная шихта · {formatShift(shift)}</CardTitle>
            <CardDescription className="leading-relaxed text-pretty">
              Запасной вариант на случай, если основная шихта не может быть выполнена: штабель недоступен, техника на
              ремонте, руда не подошла. Переход меняет шихты местами — пульт погрузчика сразу работает по альтернативной,
              а прежняя основная остаётся запасной.
            </CardDescription>
          </div>
          <Tabs value={mode} onValueChange={(v) => switchMode(v as Mode)}>
            <TabsList aria-label="Способ задания альтернативной шихты">
              <TabsTrigger value="tons">Тоннаж</TabsTrigger>
              <TabsTrigger value="ratio">Пропорции</TabsTrigger>
            </TabsList>
          </Tabs>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <form action={formAction} className="flex flex-col gap-4">
            <input type="hidden" name="shiftDate" value={shift.date} />
            <input type="hidden" name="shiftNo" value={shift.shift} />
            {parsed.map((r) => (
              <input key={r.id} type="hidden" name={`plan_${r.id}`} value={r.value > 0 ? r.value.toFixed(3) : ''} />
            ))}

            {mode === 'ratio' ? (
              <div className="flex flex-col gap-3 rounded-md border border-border bg-muted/40 p-4 sm:flex-row sm:items-end sm:justify-between">
                <div className="flex flex-col gap-2">
                  <Label htmlFor="alt-target">Общий тоннаж альтернативной шихты, т</Label>
                  <Input
                    id="alt-target"
                    type="number"
                    inputMode="decimal"
                    min="0"
                    step="0.1"
                    placeholder="0"
                    className="w-44 text-right font-mono"
                    value={targetTotal}
                    onChange={(e) => setTargetTotal(e.target.value)}
                  />
                </div>
                <div className="flex flex-col items-start gap-2 sm:items-end">
                  {mainTotal > 0 ? (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => setTargetTotal(String(round1(mainTotal)))}
                    >
                      Как в основной · {formatTons(mainTotal)} т
                    </Button>
                  ) : null}
                  <p className="text-sm text-muted-foreground">
                    Сумма долей:{' '}
                    <span className="font-mono tabular-nums text-foreground">{formatTons(shareSum)}</span>
                    {shareSum > 0 && Math.abs(shareSum - 100) > 0.01 ? ' · доли будут нормированы к 100%' : ''}
                  </p>
                </div>
              </div>
            ) : null}

            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Штабель</TableHead>
                    <TableHead className="text-right">Остаток, т</TableHead>
                    <TableHead className="text-right">Au, г/т</TableHead>
                    <TableHead className="text-right">Основная, т</TableHead>
                    {mode === 'ratio' ? <TableHead className="w-32 text-right">Доля</TableHead> : null}
                    <TableHead className={cn('text-right', mode === 'tons' && 'w-36')}>Альтернативная, т</TableHead>
                    {mode === 'tons' ? <TableHead className="text-right">Доля</TableHead> : null}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {parsed.map((r) => (
                    <TableRow key={r.id}>
                      <TableCell className="font-medium">{r.name}</TableCell>
                      <TableCell className={cn('text-right font-mono tabular-nums', r.balance < 0 && 'text-destructive')}>
                        {formatTons(r.balance)}
                      </TableCell>
                      <TableCell className="text-right font-mono tabular-nums">{formatGrade(r.auGrade)}</TableCell>
                      <TableCell className="text-right font-mono tabular-nums text-muted-foreground">
                        {r.mainPlanned > 0 ? formatTons(r.mainPlanned) : '—'}
                      </TableCell>
                      {mode === 'ratio' ? (
                        <TableCell className="text-right">
                          <Input
                            type="number"
                            inputMode="decimal"
                            min="0"
                            step="0.1"
                            placeholder="0"
                            aria-label={`Доля в альтернативной шихте, ${r.name}, %`}
                            className="ml-auto w-24 text-right font-mono"
                            value={shares[r.id] ?? ''}
                            onChange={(e) => setShares((v) => ({ ...v, [r.id]: e.target.value }))}
                          />
                        </TableCell>
                      ) : null}
                      <TableCell className="text-right">
                        {mode === 'tons' ? (
                          <Input
                            type="number"
                            inputMode="decimal"
                            min="0"
                            step="0.1"
                            placeholder="0"
                            aria-label={`Альтернативная шихта, ${r.name}, т`}
                            className="ml-auto w-32 text-right font-mono tabular-nums"
                            value={values[r.id] ?? ''}
                            onChange={(e) => setValues((v) => ({ ...v, [r.id]: e.target.value }))}
                            aria-invalid={r.over || undefined}
                          />
                        ) : (
                          <span className={cn('font-mono tabular-nums', r.over && 'text-destructive')}>
                            {r.value > 0 ? formatTons(r.value) : '—'}
                          </span>
                        )}
                      </TableCell>
                      {mode === 'tons' ? (
                        <TableCell className="text-right font-mono tabular-nums text-muted-foreground">
                          {total > 0 && r.value > 0 ? formatPercent((r.value / total) * 100) : '—'}
                        </TableCell>
                      ) : null}
                    </TableRow>
                  ))}
                </TableBody>
                <TableFooter>
                  <TableRow>
                    <TableCell colSpan={3}>Итого</TableCell>
                    <TableCell className="text-right font-mono tabular-nums">
                      {formatTons(mainTotal)} · {formatGrade(mainGrade)} г/т
                    </TableCell>
                    {mode === 'ratio' ? <TableCell /> : null}
                    <TableCell className="text-right font-mono tabular-nums">
                      {formatTons(total)} · {formatGrade(grade)} г/т
                    </TableCell>
                    {mode === 'tons' ? <TableCell /> : null}
                  </TableRow>
                </TableFooter>
              </Table>
            </div>
            {short.length ? (
              <p role="status" className="text-sm text-destructive">
                Не хватает остатка:{' '}
                {short.map((r) => `${r.name} (−${formatTons(r.value - Math.max(0, r.balance))} т)`).join(', ')}
              </p>
            ) : null}
            <div className="flex flex-wrap items-center gap-3">
              <Button type="submit" disabled={pending}>
                {pending ? 'Сохранение…' : 'Сохранить альтернативную'}
              </Button>
              <Button type="button" variant="ghost" onClick={clearAll}>
                Очистить
              </Button>
            </div>
          </form>
          <form action={switchAction} className="flex flex-col gap-3 rounded-md border border-border bg-muted/40 p-4">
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
