'use client'

import { useActionState } from 'react'
import { editShiftCrushing } from '@/app/loader-actions'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { useActionToast } from '@/hooks/use-action-toast'
import type { CrushingEventGroup } from '@/lib/crushing-events'
import type { ShiftKey } from '@/lib/shift'
import { formatTons } from '@/lib/utils'

const fmt = (v: number, digits: number) => v.toFixed(digits).replace('.', ',')

function EventRow({ shift, event }: { shift: ShiftKey; event: CrushingEventGroup }) {
  const [state, action, pending] = useActionState(editShiftCrushing, null)
  useActionToast(state)
  const label = event.kind === 'crush_feed' ? 'Подача' : 'Съём с конуса'

  return (
    <form action={action} className="flex flex-wrap items-end gap-3 border-b border-border py-3 last:border-0">
      <input type="hidden" name="date" value={shift.date} />
      <input type="hidden" name="shift" value={shift.shift} />
      <input type="hidden" name="kind" value={event.kind} />
      <input type="hidden" name="stockpileId" value={event.stockpileId} />
      <div className="flex min-w-40 flex-1 flex-col gap-1">
        <span className="text-xs text-muted-foreground">{label}</span>
        <span className="font-medium">{event.stockpileName}</span>
        <span className="text-xs tabular-nums text-muted-foreground">Сейчас: {formatTons(event.tons)} т</span>
      </div>
      <label className="flex w-24 flex-col gap-1 text-xs text-muted-foreground">
        Ковши
        <Input name="buckets" inputMode="decimal" defaultValue={fmt(event.buckets, 1)} required />
      </label>
      <label className="flex w-28 flex-col gap-1 text-xs text-muted-foreground">
        Вес ковша, т
        <Input name="weight" inputMode="decimal" defaultValue={fmt(event.avgWeightT, 3)} required />
      </label>
      <Button type="submit" variant="outline" disabled={pending}>
        {pending ? 'Пересчёт…' : 'Сохранить'}
      </Button>
    </form>
  )
}

export function CrushingEventsEditor({ shift, events }: { shift: ShiftKey; events: CrushingEventGroup[] }) {
  const fed = events.filter((e) => e.kind === 'crush_feed').reduce((s, e) => s + e.tons, 0)
  const cone = events.filter((e) => e.kind === 'cone_out').reduce((s, e) => s + e.tons, 0)

  return (
    <Card>
      <CardHeader>
        <CardTitle>Корректировка подачи на дробление</CardTitle>
        <CardDescription>
          Факт с пульта погрузчика за смену. После сохранения дробление и уход в переработку пересчитываются.
          Чтобы убрать запись, поставьте 0 ковшей.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {events.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">За смену записей дробления с пульта нет.</p>
        ) : (
          <>
            <div className="flex flex-wrap gap-x-6 gap-y-1 text-sm tabular-nums">
              <span>Подано: {formatTons(fed)} т</span>
              <span>Снято с конуса: {formatTons(cone)} т</span>
              <span className="font-medium">В переработку: {formatTons(Math.max(fed - cone, 0))} т</span>
            </div>
            <div>
              {events.map((e) => (
                <EventRow
                  key={`${e.kind}-${e.stockpileId}-${e.buckets}-${e.avgWeightT}`}
                  shift={shift}
                  event={e}
                />
              ))}
            </div>
          </>
        )}
      </CardContent>
    </Card>
  )
}
