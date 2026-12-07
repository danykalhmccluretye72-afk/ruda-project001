'use client'

import { Send } from 'lucide-react'
import { useTransition } from 'react'
import { toast } from 'sonner'
import { sendTelegramReportNow } from '@/app/telegram-actions'
import { Button } from '@/components/ui/button'

export function TelegramSendButton({ disabled }: { disabled: boolean }) {
  const [pending, startTransition] = useTransition()

  return (
    <Button
      disabled={disabled || pending}
      onClick={() =>
        startTransition(async () => {
          const result = await sendTelegramReportNow()
          if (result.ok) toast.success('Отчёт отправлен в Telegram')
          else toast.error(result.error)
        })
      }
    >
      <Send className="size-4" aria-hidden="true" />
      {pending ? 'Отправка…' : 'Отправить сейчас'}
    </Button>
  )
}
