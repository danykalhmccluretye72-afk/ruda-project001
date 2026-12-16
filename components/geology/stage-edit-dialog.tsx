'use client'

import { useActionState, useCallback, useState } from 'react'
import { Lock, Pencil } from 'lucide-react'
import { saveStage, type GeoActionState } from '@/app/geology-actions'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { useActionToast } from '@/hooks/use-action-toast'
import { STAGE_STATUSES, STAGE_STATUS_LABELS, type StageMeta, type StageRecord } from '@/lib/geology/model'
import { GeoIcon } from '@/components/geology/geo-ui'

const str = (v: number | string | null | undefined) => (v == null ? '' : String(v))

export function StageEditDialog({
  blockId,
  stage,
  record,
  defaultResponsible,
  locked,
}: {
  blockId: number
  stage: StageMeta
  record: StageRecord | undefined
  defaultResponsible: string
  locked: boolean
}) {
  const [open, setOpen] = useState(false)
  const [state, action, pending] = useActionState<GeoActionState, FormData>(saveStage, null)
  const close = useCallback(() => setOpen(false), [])
  useActionToast(state, close)
  const wasReady = record?.status === 'ready'
  const id = (k: string) => `st${stage.id}-${k}`

  if (locked) {
    const hint = 'Блок подтверждён. Чтобы изменить этап, снимите подтверждение.'
    return (
      <span
        role="img"
        aria-label={`Этап ${stage.id}: ${hint}`}
        title={hint}
        className="inline-flex size-8 shrink-0 items-center justify-center text-muted-foreground/60"
      >
        <Lock className="size-4" aria-hidden />
      </span>
    )
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="ghost" size="icon-sm" aria-label={`Редактировать этап ${stage.id}`}>
          <Pencil />
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-3">
            <GeoIcon name={stage.icon} size={32} />
            <span className="text-pretty">
              {stage.id}. {stage.title}
            </span>
          </DialogTitle>
          <DialogDescription>
            {stage.kind === 'project' ? 'Проектные данные этапа.' : 'Фактические данные этапа.'} Содержания — в г/т.
          </DialogDescription>
        </DialogHeader>
        <form action={action} className="flex flex-col gap-4">
          <input type="hidden" name="blockId" value={blockId} />
          <input type="hidden" name="stage" value={stage.id} />
          <div className="flex flex-col gap-2">
            <Label htmlFor={id('status')}>Статус</Label>
            <Select name="status" defaultValue={record?.status ?? 'in_progress'}>
              <SelectTrigger id={id('status')}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {STAGE_STATUSES.map((s) => (
                  <SelectItem key={s} value={s}>
                    {STAGE_STATUS_LABELS[s]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Field id={id('au')} name="au" label="Au, г/т" defaultValue={str(record?.au)} />
            <Field id={id('ag')} name="ag" label="Ag, г/т" defaultValue={str(record?.ag)} />
            <Field id={id('t')} name="tonnage" label="Тоннаж, т" defaultValue={str(record?.tonnage)} />
            <Field id={id('n')} name="samples" label="Проб" defaultValue={str(record?.samples)} inputMode="numeric" />
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="flex flex-col gap-2">
              <Label htmlFor={id('resp')}>Ответственный</Label>
              <Input
                id={id('resp')}
                name="responsible"
                maxLength={120}
                defaultValue={record?.responsible ?? defaultResponsible}
              />
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor={id('date')}>Дата данных</Label>
              <Input id={id('date')} name="measuredOn" type="date" defaultValue={record?.measuredOn ?? ''} />
            </div>
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor={id('src')}>Источник</Label>
            <Input
              id={id('src')}
              name="source"
              maxLength={200}
              defaultValue={record?.source ?? ''}
              placeholder="Акт, протокол, лаборатория…"
            />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor={id('cmt')}>Комментарий</Label>
            <textarea
              id={id('cmt')}
              name="comment"
              maxLength={2000}
              rows={3}
              defaultValue={record?.comment ?? ''}
              className="min-h-20 rounded-md border border-input bg-transparent px-3 py-2 text-sm leading-relaxed shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
            />
          </div>
          {wasReady ? (
            <label className="flex items-start gap-2 rounded-md border border-primary/30 bg-primary/10 p-3 text-sm">
              <input type="checkbox" name="confirmOverwrite" className="mt-0.5 size-4 accent-[var(--primary)]" />
              <span>Этап уже отмечен как готовый. Подтверждаю изменение данных — старые значения сохранятся в истории.</span>
            </label>
          ) : null}
          <DialogFooter>
            <Button type="submit" disabled={pending}>
              {pending ? 'Сохранение…' : 'Сохранить этап'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function Field({
  id,
  name,
  label,
  defaultValue,
  inputMode = 'decimal',
}: {
  id: string
  name: string
  label: string
  defaultValue: string
  inputMode?: 'decimal' | 'numeric'
}) {
  return (
    <div className="flex flex-col gap-2">
      <Label htmlFor={id}>{label}</Label>
      <Input id={id} name={name} inputMode={inputMode} defaultValue={defaultValue} autoComplete="off" className="tabular-nums" />
    </div>
  )
}
