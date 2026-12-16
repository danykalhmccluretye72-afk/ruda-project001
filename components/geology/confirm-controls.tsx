'use client'

import { useActionState, useCallback, useState } from 'react'
import { Download } from 'lucide-react'
import { confirmBlock, unconfirmBlock, type GeoActionState } from '@/app/geology-actions'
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
import { useActionToast } from '@/hooks/use-action-toast'

export function ConfirmControls({
  blockId,
  confirmed,
  blockers,
}: {
  blockId: number
  confirmed: boolean
  blockers: number[]
}) {
  const [state, action, pending] = useActionState<GeoActionState, FormData>(confirmBlock, null)
  useActionToast(state)

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button variant="outline" asChild>
        <a href={`/api/geology/export?block=${blockId}`}>
          <Download aria-hidden />
          Экспорт
        </a>
      </Button>
      {confirmed ? (
        <UnconfirmDialog blockId={blockId} />
      ) : (
        <form action={action}>
          <input type="hidden" name="blockId" value={blockId} />
          <Button
            type="submit"
            disabled={pending || blockers.length > 0}
            title={blockers.length ? `Не готовы этапы: ${blockers.map((n) => `п.${n}`).join(', ')}` : undefined}
          >
            {pending ? 'Подтверждение…' : 'Подтвердить блок'}
          </Button>
        </form>
      )}
    </div>
  )
}

function UnconfirmDialog({ blockId }: { blockId: number }) {
  const [open, setOpen] = useState(false)
  const [state, action, pending] = useActionState<GeoActionState, FormData>(unconfirmBlock, null)
  const close = useCallback(() => setOpen(false), [])
  useActionToast(state, close)
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline">Снять подтверждение</Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Снять подтверждение блока</DialogTitle>
          <DialogDescription>После этого данные этапов снова можно редактировать. Причина попадёт в историю.</DialogDescription>
        </DialogHeader>
        <form action={action} className="flex flex-col gap-4">
          <input type="hidden" name="blockId" value={blockId} />
          <div className="flex flex-col gap-2">
            <Label htmlFor="unconfirm-reason">Причина</Label>
            <Input id="unconfirm-reason" name="reason" required minLength={3} maxLength={500} />
          </div>
          <DialogFooter>
            <Button type="submit" variant="destructive" disabled={pending}>
              {pending ? 'Снятие…' : 'Снять подтверждение'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
