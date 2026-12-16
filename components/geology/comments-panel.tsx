'use client'

import { useActionState, useCallback, useRef } from 'react'
import { addComment, type GeoActionState } from '@/app/geology-actions'
import { Button } from '@/components/ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { useActionToast } from '@/hooks/use-action-toast'
import { STAGES, formatDateTime } from '@/lib/geology/model'

type Comment = { id: number; stage: number | null; body: string; author: string; createdAt: string }

export function CommentsPanel({ blockId, comments }: { blockId: number; comments: Comment[] }) {
  const formRef = useRef<HTMLFormElement>(null)
  const [state, action, pending] = useActionState<GeoActionState, FormData>(addComment, null)
  const reset = useCallback(() => formRef.current?.reset(), [])
  useActionToast(state, reset)

  return (
    <div className="flex flex-col gap-4 p-4">
      <form ref={formRef} action={action} className="flex flex-col gap-2">
        <input type="hidden" name="blockId" value={blockId} />
        <label htmlFor="geo-comment" className="sr-only">
          Комментарий
        </label>
        <textarea
          id="geo-comment"
          name="body"
          required
          maxLength={2000}
          rows={3}
          placeholder="Комментарий к блоку или этапу"
          className="min-h-20 rounded-md border border-input bg-transparent px-3 py-2 text-sm leading-relaxed outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
        />
        <div className="flex gap-2">
          <Select name="stage" defaultValue="none">
            <SelectTrigger className="flex-1" aria-label="Этап">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="none">Весь блок</SelectItem>
              {STAGES.map((s) => (
                <SelectItem key={s.id} value={String(s.id)}>
                  п.{s.id} {s.short}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button type="submit" disabled={pending}>
            {pending ? 'Отправка…' : 'Добавить'}
          </Button>
        </div>
      </form>
      {comments.length ? (
        <ul className="flex flex-col divide-y">
          {comments.map((c) => (
            <li key={c.id} className="flex flex-col gap-1 py-3 first:pt-0">
              <p className="text-sm leading-relaxed whitespace-pre-wrap text-pretty">{c.body}</p>
              <p className="text-xs text-muted-foreground">
                {c.author} · {formatDateTime(c.createdAt)}
                {c.stage ? ` · п.${c.stage}` : ''}
              </p>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">Комментариев пока нет.</p>
      )}
    </div>
  )
}
