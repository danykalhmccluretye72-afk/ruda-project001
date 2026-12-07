'use client'

import { Check, PlugZap, X } from 'lucide-react'
import { useState, useTransition } from 'react'
import { checkTelegramConnectionNow } from '@/app/telegram-actions'
import { Button } from '@/components/ui/button'
import type { ConnectionCheck } from '@/lib/telegram/send'
import { cn } from '@/lib/utils'

export function TelegramCheckButton() {
  const [result, setResult] = useState<ConnectionCheck | null>(null)
  const [pending, startTransition] = useTransition()

  return (
    <div className="flex flex-col gap-3">
      <div>
        <Button
          type="button"
          variant="outline"
          disabled={pending}
          onClick={() =>
            startTransition(async () => {
              setResult(null)
              setResult(await checkTelegramConnectionNow())
            })
          }
        >
          <PlugZap className="size-4" aria-hidden="true" />
          {pending ? 'Проверка…' : 'Проверить соединение'}
        </Button>
      </div>

      <div aria-live="polite">
        {result ? (
          <ul
            className={cn(
              'flex flex-col gap-2 rounded-md border p-3 text-sm',
              result.ok ? 'border-border' : 'border-destructive/50',
            )}
          >
            {result.steps.map((step) => (
              <li key={step.label} className="flex items-start gap-2">
                {step.ok ? (
                  <Check className="mt-0.5 size-4 shrink-0 text-primary" aria-label="успешно" />
                ) : (
                  <X className="mt-0.5 size-4 shrink-0 text-destructive" aria-label="ошибка" />
                )}
                <span className="leading-relaxed">
                  <span className="font-medium">{step.label}:</span>{' '}
                  <span className={step.ok ? 'text-muted-foreground' : 'text-destructive'}>{step.detail}</span>
                </span>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
      <p className="text-xs leading-relaxed text-muted-foreground">
        Проверяет сохранённые настройки: доступ к API, токен и чат. Сообщения в чат не отправляет.
      </p>
    </div>
  )
}
