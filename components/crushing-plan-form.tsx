'use client'

import { useActionState, useState } from 'react'
import { saveCrushingPlan, type ActionState } from '@/app/actions'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useActionToast } from '@/hooks/use-action-toast'
import { formatShift, type ShiftKey } from '@/lib/shift'
import { formatGrade, formatTons } from '@/lib/utils'

type Row = { id: number; name: string; balance: number; auGrade: number; planned: number; fed: number }

function toNumber(value: string) {
  const n = Number(value.replace(',', '.'))
  return Number.isFinite(n) && n > 0 ? n : 0
}

export function CrushingPlanForm({
  shift,
  rows,
  targetId,
  coneT,
}: {
  shift: ShiftKey
  rows: Row[]
  targetId: number | null
  coneT: number
}) {
  const [values, setValues] = useState<Record<number, string>>(() =>
    Object.fromEntries(rows.map((r) => [r.id, r.planned > 0 ? String(r.planned) : ''])),
  )
  const [target, setTarget] = useState(targetId ? String(targetId) : '')
  const [state, formAction, pending] = useActionState<ActionState, FormData>(saveCrushingPlan, null)
  useActionToast(state)

  const sources = rows.filter((r) => String(r.id) !== target)
  const total = sources.reduce((s, r) => s + toNumber(values[r.id] ?? ''), 0)
  const metal = sources.reduce((s, r) => s + toNumber(values[r.id] ?? '') * r.auGrade, 0)
  const fedTotal = rows.reduce((s, r) => s + r.fed, 0)
  const processed = Math.max(0, fedTotal - coneT)

  return (
    <Card>
      <CardHeader>
        <CardTitle>План дробления</CardTitle>
        <CardDescription className="leading-relaxed">
          Дробление идёт напрямую в бункер, без стакера: погрузчик подаёт руду на дробление и снимает её с конуса.
          Всё, что подано, но не снято с конуса, учитывается как ушедшее в переработку.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form action={formAction} className="flex flex-col gap-5">
          <input type="hidden" name="shiftDate" value={shift.date} />
          <input type="hidden" name="shiftNo" value={shift.shift} />

          <div className="flex flex-col gap-2 sm:max-w-sm">
            <Label htmlFor="crush-target">Штабель дроблёной руды (съём с конуса)</Label>
            <select
              id="crush-target"
              name="targetStockpileId"
              value={target}
              onChange={(e) => setTarget(e.target.value)}
              className="h-9 rounded-md border border-input bg-background px-3 text-sm"
            >
              <option value="">Не выбран</option>
              {rows.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>
          </div>

          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Штабель</TableHead>
                  <TableHead className="text-right">Остаток, т</TableHead>
                  <TableHead className="text-right">Au, г/т</TableHead>
                  <TableHead className="w-36 text-right">Подать на дробление, т</TableHead>
                  <TableHead className="text-right">Подано, т</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {sources.map((r) => (
                  <TableRow key={r.id}>
                    <TableCell className="font-medium">
                      <input type="hidden" name="crushStockpileId" value={r.id} />
                      {r.name}
                    </TableCell>
                    <TableCell className="text-right font-mono tabular-nums">{formatTons(r.balance)}</TableCell>
                    <TableCell className="text-right font-mono tabular-nums">{formatGrade(r.auGrade)}</TableCell>
                    <TableCell className="text-right">
                      <Input
                        name="crushPlannedT"
                        inputMode="decimal"
                        aria-label={`План дробления, ${r.name}`}
                        value={values[r.id] ?? ''}
                        onChange={(e) => setValues((v) => ({ ...v, [r.id]: e.target.value }))}
                        className="ml-auto h-8 w-28 text-right font-mono"
                        placeholder="0"
                      />
                    </TableCell>
                    <TableCell className="text-right font-mono tabular-nums text-muted-foreground">
                      {r.fed > 0 ? formatTons(r.fed) : '—'}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
              <TableFooter>
                <TableRow>
                  <TableCell>Итого</TableCell>
                  <TableCell />
                  <TableCell className="text-right font-mono tabular-nums">
                    {total > 0 ? formatGrade(metal / total) : '—'}
                  </TableCell>
                  <TableCell className="text-right font-mono tabular-nums">{formatTons(total)}</TableCell>
                  <TableCell className="text-right font-mono tabular-nums">{formatTons(fedTotal)}</TableCell>
                </TableRow>
              </TableFooter>
            </Table>
          </div>

          {fedTotal > 0 && (
            <dl className="grid grid-cols-3 gap-3 rounded-md border border-border p-3 text-sm">
              <div>
                <dt className="text-muted-foreground">Подано</dt>
                <dd className="font-mono tabular-nums">{formatTons(fedTotal)} т</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Снято с конуса</dt>
                <dd className="font-mono tabular-nums">{formatTons(coneT)} т</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">В переработку</dt>
                <dd className="font-mono tabular-nums">{formatTons(processed)} т</dd>
              </div>
            </dl>
          )}

          <div className="flex items-center justify-between gap-3">
            <p className="text-sm text-muted-foreground">{formatShift(shift)}</p>
            <Button type="submit" disabled={pending}>
              {pending ? 'Сохранение…' : 'Сохранить план дробления'}
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  )
}
