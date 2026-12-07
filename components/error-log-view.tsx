'use client'

import { useRouter } from 'next/navigation'
import { useTransition } from 'react'
import { RefreshCw, Trash2 } from 'lucide-react'
import { clearErrorLogAction } from '@/app/error-log-actions'
import { Button } from '@/components/ui/button'
import type { ErrorLogEntry } from '@/lib/error-log'

const timeFormat = new Intl.DateTimeFormat('ru-RU', {
  timeZone: 'Asia/Vladivostok',
  day: '2-digit',
  month: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
})

export function ErrorLogView({ entries }: { entries: ErrorLogEntry[] }) {
  const router = useRouter()
  const [refreshing, startRefresh] = useTransition()
  const [clearing, startClear] = useTransition()

  return (
    <section className="flex flex-col gap-4 rounded-xl border border-border bg-card p-4 md:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">
          {entries.length === 0 ? 'Ошибок нет' : `Записей: ${entries.length}`}
        </p>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" disabled={refreshing} onClick={() => startRefresh(() => router.refresh())}>
            <RefreshCw className={refreshing ? 'size-4 animate-spin' : 'size-4'} aria-hidden="true" />
            Обновить
          </Button>
          <Button
            variant="outline"
            size="sm"
            disabled={clearing || entries.length === 0}
            onClick={() => {
              if (!confirm('Очистить журнал ошибок?')) return
              startClear(() => clearErrorLogAction())
            }}
          >
            <Trash2 className="size-4" aria-hidden="true" />
            Очистить
          </Button>
        </div>
      </div>

      {entries.length > 0 ? (
        <ol className="flex flex-col divide-y divide-border rounded-lg border border-border">
          {entries.map((e) => (
            <li key={e.id} className="flex flex-col gap-1 p-3 md:flex-row md:gap-4">
              <time dateTime={e.at} className="shrink-0 font-mono text-xs leading-5 text-muted-foreground">
                {timeFormat.format(new Date(e.at))}
              </time>
              <pre className="min-w-0 flex-1 whitespace-pre-wrap break-words font-mono text-xs leading-5 text-foreground">
                {e.message}
              </pre>
            </li>
          ))}
        </ol>
      ) : null}
    </section>
  )
}
