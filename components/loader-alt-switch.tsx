'use client'

import { useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'
import { toast } from 'sonner'
import { Shuffle } from 'lucide-react'
import { loaderSwitchToAltPlan } from '@/app/loader-actions'
import { Button } from '@/components/ui/button'
import { formatTons } from '@/lib/utils'

export function LoaderAltSwitch({
  altPlan,
  onAlt = false,
}: {
  altPlan: { name: string; plannedT: number }[]
  onAlt?: boolean
}) {
  const otherLabel = onAlt ? 'Основная шихта' : 'Альтернативная шихта'
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [reason, setReason] = useState('')
  const [pending, startTransition] = useTransition()

  if (altPlan.length === 0) return null
  const total = altPlan.reduce((s, r) => s + r.plannedT, 0)
  const valid = reason.trim().length >= 3

  function submit() {
    startTransition(async () => {
      const res = await loaderSwitchToAltPlan(reason)
      if (res.ok) {
        toast.success(res.message)
        setOpen(false)
        setReason('')
        router.refresh()
      } else toast.error(res.message)
    })
  }

  if (!open) {
    return (
      <Button variant="outline" className="h-14 w-full text-base" onClick={() => setOpen(true)}>
        <Shuffle className="size-5" aria-hidden="true" />
        {onAlt ? 'Вернуться к основной шихте' : 'Основная шихта не исполнима'}
      </Button>
    )
  }

  return (
    <section aria-label={`Переход: ${otherLabel.toLowerCase()}`} className="flex flex-col gap-3 rounded-xl border-2 border-border bg-card p-4">
      <div>
        <p className="text-xs uppercase tracking-wide text-muted-foreground">{otherLabel} · {formatTons(total)} т</p>
        <ul className="mt-2 flex flex-col gap-1">
          {altPlan.map((r) => (
            <li key={r.name} className="flex items-baseline justify-between gap-2 text-base">
              <span className="truncate">{r.name}</span>
              <span className="shrink-0 font-mono text-sm text-muted-foreground">{formatTons(r.plannedT)} т</span>
            </li>
          ))}
        </ul>
      </div>
      <label className="flex flex-col gap-1.5 text-sm">
        <span className="font-medium">
          {onAlt ? 'Почему возвращаемся к основной шихте' : 'Почему основная шихта не может быть исполнена'}
        </span>
        <textarea
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          maxLength={500}
          rows={3}
          placeholder="Например: к штабелю нет подъезда"
          className="rounded-md border border-input bg-background px-3 py-2 text-base leading-relaxed"
        />
      </label>
      <div className="grid grid-cols-2 gap-3">
        <Button variant="outline" className="h-14 text-base" disabled={pending} onClick={() => setOpen(false)}>
          Отмена
        </Button>
        <Button className="h-14 text-base" disabled={pending || !valid} onClick={submit}>
          {pending ? 'Переключение…' : 'Перейти'}
        </Button>
      </div>
    </section>
  )
}
