'use client'

import { useActionState, useCallback, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Plus } from 'lucide-react'
import { createBlock, type GeoActionState } from '@/app/geology-actions'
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

export function NewBlockDialog({ areas }: { areas: string[] }) {
  const [open, setOpen] = useState(false)
  const router = useRouter()
  const [state, action, pending] = useActionState<GeoActionState, FormData>(createBlock, null)
  const onSuccess = useCallback(() => {
    setOpen(false)
    if (state?.blockId) router.push(`/geology/blocks/${state.blockId}?tab=checklist`)
  }, [router, state?.blockId])
  useActionToast(state, onSuccess)

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button>
          <Plus aria-hidden />
          Новый блок
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Новый эксплуатационный блок</DialogTitle>
          <DialogDescription>Этапы чек-листа заполняются после создания.</DialogDescription>
        </DialogHeader>
        <form action={action} className="flex flex-col gap-4">
          <div className="flex flex-col gap-2">
            <Label htmlFor="nb-code">Номер блока</Label>
            <Input id="nb-code" name="code" required maxLength={60} placeholder="КРК-12-730-1" autoComplete="off" />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="nb-area">Участок</Label>
            <Input id="nb-area" name="area" required maxLength={80} list="nb-areas" autoComplete="off" />
            <datalist id="nb-areas">
              {areas.map((a) => (
                <option key={a} value={a} />
              ))}
            </datalist>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="flex flex-col gap-2">
              <Label htmlFor="nb-from">Период с</Label>
              <Input id="nb-from" name="periodFrom" type="date" />
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="nb-to">по</Label>
              <Input id="nb-to" name="periodTo" type="date" />
            </div>
          </div>
          <DialogFooter>
            <Button type="submit" disabled={pending}>
              {pending ? 'Создание…' : 'Создать блок'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
