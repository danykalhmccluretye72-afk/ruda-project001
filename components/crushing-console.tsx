'use client'

import { useRouter } from 'next/navigation'
import { useEffect, useState, useTransition } from 'react'
import { toast } from 'sonner'
import { ArrowDownToLine, ArrowUpFromLine, RotateCcw } from 'lucide-react'
import { recordConeOut, recordCrushFeed, undoLastCrushing } from '@/app/loader-actions'
import { Button } from '@/components/ui/button'
import { cn, formatTons } from '@/lib/utils'

export type CrushPile = {
  id: number
  name: string
  bucketWeightT: number
  plannedT: number
  fedT: number
  planned: number
  done: number
}

type Props = {
  loaderId: number
  piles: CrushPile[]
  extraPiles: { id: number; name: string }[]
  currentId: number | null
  target: { name: string; bucketWeightT: number | null } | null
  coneT: number
  coneBuckets: number
  previous: { label: string; occurredAt: string } | null
}

const timeFmt = new Intl.DateTimeFormat('ru-RU', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Vladivostok' })

export function CrushingConsole({ loaderId, piles, extraPiles, currentId, target, coneT, coneBuckets, previous }: Props) {
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  const [showOther, setShowOther] = useState(false)

  useEffect(() => {
    const t = setInterval(() => router.refresh(), 20_000)
    return () => clearInterval(t)
  }, [router])

  const current = piles.find((p) => p.id === currentId) ?? null
  const fedT = piles.reduce((s, p) => s + p.fedT, 0)
  const plannedT = piles.reduce((s, p) => s + p.plannedT, 0)
  const processedT = Math.max(0, fedT - coneT)
  const overCone = coneT > fedT + 0.0005

  function run(action: () => Promise<{ ok: boolean; message: string }>) {
    startTransition(async () => {
      const res = await action()
      if (res.ok) toast.success(res.message)
      else toast.error(res.message)
      setShowOther(false)
      router.refresh()
    })
  }

  if (piles.length === 0 && !target) {
    return (
      <p className="rounded-lg border border-border bg-card p-6 text-center text-muted-foreground">
        На текущую смену дробление не запланировано.
      </p>
    )
  }

  return (
    <>
      <dl className="grid grid-cols-3 gap-2 rounded-lg border border-border bg-card p-3 text-center">
        <div>
          <dt className="text-xs text-muted-foreground">Подано</dt>
          <dd className="font-mono text-base font-semibold">{formatTons(fedT)} т</dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">С конуса</dt>
          <dd className={cn('font-mono text-base font-semibold', overCone && 'text-destructive')}>{formatTons(coneT)} т</dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">В переработку</dt>
          <dd className="font-mono text-base font-semibold">{formatTons(processedT)} т</dd>
        </div>
      </dl>
      {overCone && (
        <p role="status" className="text-sm text-destructive">
          С конуса снято больше, чем подано на дробление. Проверьте записи.
        </p>
      )}

      <div className="rounded-lg border border-border bg-card px-4 py-3">
        <p className="text-xs uppercase tracking-wide text-muted-foreground">Прошлая запись</p>
        <p className="mt-1 flex items-baseline justify-between gap-2">
          <span className="truncate text-base">{previous?.label ?? '—'}</span>
          {previous && (
            <span className="font-mono text-xs text-muted-foreground">{timeFmt.format(new Date(previous.occurredAt))}</span>
          )}
        </p>
      </div>

      <section aria-label="Подача на дробление" className="flex flex-col gap-4 rounded-xl border-2 border-primary bg-card p-5">
        <div>
          <p className="text-xs uppercase tracking-wide text-primary">Подача на дробление</p>
          <p className="mt-1 text-balance text-3xl font-bold leading-tight">{current?.name ?? 'План выполнен'}</p>
          {current && (
            <p className="mt-1 font-mono text-sm text-muted-foreground">
              ковш {current.done + 1} из {current.planned} · {formatTons(current.bucketWeightT)} т
            </p>
          )}
        </div>
        {current && (
          <Button
            size="lg"
            className="h-20 w-full text-xl font-semibold"
            disabled={pending}
            onClick={() => run(() => recordCrushFeed(current.id, loaderId))}
          >
            <ArrowDownToLine className="size-6" aria-hidden="true" />
            Подано в бункер
          </Button>
        )}
      </section>

      <section aria-label="Съём с конуса" className="flex flex-col gap-4 rounded-xl border border-border bg-card p-5">
        <div>
          <p className="text-xs uppercase tracking-wide text-muted-foreground">Съём с конуса</p>
          <p className="mt-1 text-xl font-semibold">{target ? `на «${target.name}»` : 'Штабель не указан в плане'}</p>
          <p className="mt-1 font-mono text-sm text-muted-foreground">снято ковшей: {coneBuckets}</p>
        </div>
        <Button
          size="lg"
          variant="secondary"
          className="h-16 w-full text-lg font-semibold"
          disabled={pending || !target}
          onClick={() => run(() => recordConeOut(loaderId))}
        >
          <ArrowUpFromLine className="size-6" aria-hidden="true" />
          Снято с конуса
        </Button>
      </section>

      <div className="grid grid-cols-2 gap-3">
        <Button variant="outline" className="h-14 text-base" disabled={pending} onClick={() => run(() => undoLastCrushing(loaderId))}>
          <RotateCcw className="size-5" aria-hidden="true" />
          Отменить
        </Button>
        <Button
          variant="outline"
          className="h-14 text-base"
          disabled={pending}
          aria-expanded={showOther}
          onClick={() => setShowOther((v) => !v)}
        >
          Другой штабель
        </Button>
      </div>

      {showOther && (
        <section aria-label="Подано из другого штабеля" className="flex flex-col gap-2">
          <p className="text-sm text-muted-foreground">Подали на дробление из другого штабеля? Отметьте, откуда:</p>
          {[...piles, ...extraPiles.filter((e) => !piles.some((p) => p.id === e.id))].map((p) => (
            <Button
              key={p.id}
              variant="secondary"
              className="h-14 justify-start text-base"
              disabled={pending}
              onClick={() => run(() => recordCrushFeed(p.id, loaderId))}
            >
              <span className="truncate">{p.name}</span>
            </Button>
          ))}
        </section>
      )}

      {piles.length > 0 && (
        <section aria-label="Подача по штабелям" className="rounded-lg border border-border bg-card">
          <ul className="divide-y divide-border">
            {piles.map((p) => {
              const pct = p.planned > 0 ? Math.min(100, (p.done / p.planned) * 100) : 100
              const over = p.done > p.planned
              return (
                <li key={p.id} className="flex flex-col gap-1.5 px-4 py-3">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className={cn('truncate', p.id === current?.id && 'font-semibold text-primary')}>{p.name}</span>
                    <span className={cn('shrink-0 font-mono text-sm', over && 'text-destructive')}>
                      {p.done}/{p.planned} ковш.
                    </span>
                  </div>
                  <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                    <div className={cn('h-full', over ? 'bg-destructive' : 'bg-primary')} style={{ width: `${pct}%` }} />
                  </div>
                  <span className="font-mono text-xs text-muted-foreground">
                    {formatTons(p.fedT)} / {formatTons(p.plannedT)} т
                  </span>
                </li>
              )
            })}
          </ul>
          <p className="border-t border-border px-4 py-2 font-mono text-xs text-muted-foreground">
            Итого: {formatTons(fedT)} / {formatTons(plannedT)} т
          </p>
        </section>
      )}
    </>
  )
}
