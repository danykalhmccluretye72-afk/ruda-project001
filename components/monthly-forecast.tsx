'use client'

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import type { MonthlyPile, MonthlyStatus, ScheduleRow } from '@/lib/monthly-plan'
import { formatShiftDate } from '@/lib/shift'
import { formatGrade, formatMetal, formatTons } from '@/lib/utils'

type Row = { id: string; date: string; shift: string; totalT: number; grade: number; byPile: Record<number, number>; stockAfterT: number }

function byDay(rows: ScheduleRow[]): Row[] {
  const days = new Map<string, Row>()
  for (const r of rows) {
    const existing = days.get(r.key.date)
    const d = existing ?? { id: r.key.date, date: r.key.date, shift: '', totalT: 0, grade: 0, byPile: {}, stockAfterT: 0 }
    const metal = d.totalT * d.grade + r.totalT * r.grade
    d.totalT += r.totalT
    d.grade = d.totalT > 0 ? metal / d.totalT : 0
    for (const [id, t] of Object.entries(r.byPile)) d.byPile[Number(id)] = (d.byPile[Number(id)] ?? 0) + t
    d.stockAfterT = r.stockAfterT
    d.shift = existing ? `${d.shift}+${r.key.shift}` : String(r.key.shift)
    days.set(r.key.date, d)
  }
  return [...days.values()]
}

function num(v: number | undefined) {
  return v && v > 0.05 ? formatTons(v) : '—'
}

function ScheduleTable({ rows, piles, dayMode }: { rows: Row[]; piles: MonthlyPile[]; dayMode: boolean }) {
  const totalT = rows.reduce((s, r) => s + r.totalT, 0)
  const totalMetal = rows.reduce((s, r) => s + r.totalT * r.grade, 0)
  return (
    <div className="max-h-[32rem] overflow-auto rounded-md border border-border">
      <Table>
        <TableHeader className="sticky top-0 z-10 bg-card">
          <TableRow>
            <TableHead>Дата</TableHead>
            <TableHead>{dayMode ? 'Смены' : 'Смена'}</TableHead>
            <TableHead className="text-right">Тоннаж, т</TableHead>
            <TableHead className="text-right">Au, г/т</TableHead>
            {piles.map((p) => (
              <TableHead key={p.id} className="text-right">
                <span className="flex flex-col items-end leading-tight">
                  <span>{p.name}</span>
                  <span className="text-xs font-normal">{formatGrade(p.grade)} г/т</span>
                </span>
              </TableHead>
            ))}
            <TableHead className="text-right">Склад после, т</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((r) => (
            <TableRow key={r.id}>
              <TableCell className="font-mono tabular-nums">{formatShiftDate(r.date)}</TableCell>
              <TableCell className="font-mono tabular-nums">{r.shift}</TableCell>
              <TableCell className="text-right font-mono tabular-nums">{formatTons(r.totalT)}</TableCell>
              <TableCell className="text-right font-mono tabular-nums">{formatGrade(r.grade)}</TableCell>
              {piles.map((p) => (
                <TableCell key={p.id} className="text-right font-mono tabular-nums text-muted-foreground">
                  {num(r.byPile[p.id])}
                </TableCell>
              ))}
              <TableCell className="text-right font-mono tabular-nums">{formatTons(r.stockAfterT)}</TableCell>
            </TableRow>
          ))}
        </TableBody>
        <TableFooter>
          <TableRow>
            <TableCell colSpan={2}>Итого</TableCell>
            <TableCell className="text-right font-mono tabular-nums">{formatTons(totalT)}</TableCell>
            <TableCell className="text-right font-mono tabular-nums">
              {formatGrade(totalT > 0 ? totalMetal / totalT : 0)}
            </TableCell>
            {piles.map((p) => (
              <TableCell key={p.id} className="text-right font-mono tabular-nums">
                {num(rows.reduce((s, r) => s + (r.byPile[p.id] ?? 0), 0))}
              </TableCell>
            ))}
            <TableCell />
          </TableRow>
        </TableFooter>
      </Table>
    </div>
  )
}

export function MonthlyForecast({ status }: { status: MonthlyStatus }) {
  const h = status.horizon
  if (!h) return null
  const used = status.piles.filter((p) => p.takeT > 0.05)
  const stockEnd = status.stockT - h.totalT
  const d = status.deficit
  const shiftRows: Row[] = status.schedule.map((r) => ({
    id: `${r.key.date}-${r.key.shift}`,
    date: r.key.date,
    shift: String(r.key.shift),
    totalT: r.totalT,
    grade: r.grade,
    byPile: r.byPile,
    stockAfterT: r.stockAfterT,
  }))

  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle>Прогноз до конца месяца</CardTitle>
          <CardDescription className="leading-relaxed text-pretty">
            Сколько руды нужно взять из каждого штабеля, чтобы закрыть остаток плана{' '}
            {formatTons(status.remainingT)} т при {formatGrade(status.targetGrade)} г/т, и что останется на складе.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          {d ? (
            <div role="status" className="flex flex-col gap-1 rounded-md border border-destructive/50 bg-destructive/10 p-3 text-sm leading-relaxed">
              <p className="font-medium">План из текущих остатков не закрывается.</p>
              {d.shortT > 0.5 ? (
                <p>
                  Не хватает {formatTons(d.shortT)} т руды
                  {d.neededGradeForShort && d.neededGradeForShort > 0
                    ? ` с содержанием не ниже ${formatGrade(d.neededGradeForShort)} г/т (${formatMetal(d.metalShortG)} г металла).`
                    : ' любого содержания — по металлу план выполняется.'}
                </p>
              ) : null}
              {d.replace ? (
                <p>
                  Тоннажа хватает, но не хватает {formatMetal(d.metalShortG)} г металла. Например, вместо{' '}
                  {formatTons(d.replace.tons)} т руды «{d.replace.name}» нужна руда не беднее{' '}
                  {formatGrade(d.replace.neededGrade)} г/т.
                </p>
              ) : null}
              <p className="text-muted-foreground">Проверьте лимиты и исключённые штабели — они сужают выбор.</p>
            </div>
          ) : null}

          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Штабель</TableHead>
                  <TableHead className="text-right">Au, г/т</TableHead>
                  <TableHead className="text-right">Остаток, т</TableHead>
                  <TableHead className="text-right">Взять до конца месяца, т</TableHead>
                  <TableHead className="text-right">Останется, т</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {status.piles.map((p) => {
                  const left = p.balance - p.takeT
                  return (
                    <TableRow key={p.id} className={p.takeT > 0.05 ? undefined : 'text-muted-foreground'}>
                      <TableCell className="font-medium">
                        {p.name}
                        {p.limit.excluded ? <span className="ml-2 text-xs font-normal">исключён</span> : null}
                      </TableCell>
                      <TableCell className="text-right font-mono tabular-nums">{formatGrade(p.grade)}</TableCell>
                      <TableCell className="text-right font-mono tabular-nums">{formatTons(p.balance)}</TableCell>
                      <TableCell className="text-right font-mono tabular-nums">{num(p.takeT)}</TableCell>
                      <TableCell className="text-right font-mono tabular-nums">
                        {left < 0.5 ? 'выбран' : formatTons(left)}
                      </TableCell>
                    </TableRow>
                  )
                })}
              </TableBody>
              <TableFooter>
                <TableRow>
                  <TableCell>Итого</TableCell>
                  <TableCell className="text-right font-mono tabular-nums">{formatGrade(h.grade)}</TableCell>
                  <TableCell className="text-right font-mono tabular-nums">{formatTons(status.stockT)}</TableCell>
                  <TableCell className="text-right font-mono tabular-nums">{formatTons(h.totalT)}</TableCell>
                  <TableCell className="text-right font-mono tabular-nums">{formatTons(Math.max(0, stockEnd))}</TableCell>
                </TableRow>
              </TableFooter>
            </Table>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>План по сменам до конца месяца</CardTitle>
          <CardDescription className="leading-relaxed text-pretty">
            Ориентировочная раскладка. Пересчитывается с каждой поданной сменой: если смена отработала беднее или
            меньше, следующие получат руду богаче или больше тоннажа.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {shiftRows.length ? (
            <Tabs defaultValue="shifts">
              <TabsList>
                <TabsTrigger value="shifts">По сменам</TabsTrigger>
                <TabsTrigger value="days">По суткам</TabsTrigger>
              </TabsList>
              <TabsContent value="shifts">
                <ScheduleTable rows={shiftRows} piles={used} dayMode={false} />
              </TabsContent>
              <TabsContent value="days">
                <ScheduleTable rows={byDay(status.schedule)} piles={used} dayMode />
              </TabsContent>
            </Tabs>
          ) : (
            <p className="text-sm text-muted-foreground">Нет руды для раскладки.</p>
          )}
        </CardContent>
      </Card>
    </>
  )
}
