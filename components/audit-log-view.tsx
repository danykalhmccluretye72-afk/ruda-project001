import Link from 'next/link'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { AUDIT_KINDS, type AuditEntry, type AuditFilters, type AuditKind } from '@/lib/audit-log'
import { shiftDateOffset } from '@/lib/shift'
import { cn } from '@/lib/utils'

const dayFormat = new Intl.DateTimeFormat('ru-RU', {
  timeZone: 'Asia/Vladivostok',
  weekday: 'short',
  day: 'numeric',
  month: 'long',
  year: 'numeric',
})

const timeFormat = new Intl.DateTimeFormat('ru-RU', {
  timeZone: 'Asia/Vladivostok',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
})

const dayKeyFormat = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Vladivostok' })

const selectClass =
  'h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm text-foreground shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50'

type Props = {
  entries: AuditEntry[]
  users: { id: string; name: string }[]
  filters: AuditFilters
  today: string
  limit: number
}

function groupByDay(entries: AuditEntry[]) {
  const groups: { key: string; label: string; items: AuditEntry[] }[] = []
  for (const e of entries) {
    const date = new Date(e.at)
    const key = dayKeyFormat.format(date)
    const last = groups.at(-1)
    if (last?.key === key) last.items.push(e)
    else groups.push({ key, label: dayFormat.format(date), items: [e] })
  }
  return groups
}

function hrefWith(filters: AuditFilters, patch: Partial<AuditFilters>) {
  const next = { ...filters, ...patch }
  const qs = new URLSearchParams({ from: next.from, to: next.to })
  if (next.kind) qs.set('kind', next.kind)
  if (next.userId) qs.set('user', next.userId)
  return `/admin/audit?${qs}`
}

export function AuditLogView({ entries, users, filters, today, limit }: Props) {
  const presets = [
    { label: 'Сегодня', from: today },
    { label: '7 дней', from: shiftDateOffset(today, -6) },
    { label: '30 дней', from: shiftDateOffset(today, -29) },
  ]
  const groups = groupByDay(entries)

  return (
    <div className="flex flex-col gap-4">
      <form
        method="get"
        action="/admin/audit"
        className="flex flex-col gap-4 rounded-xl border border-border bg-card p-4 md:p-6"
      >
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="flex flex-col gap-2">
            <Label htmlFor="audit-from">С</Label>
            <Input id="audit-from" name="from" type="date" defaultValue={filters.from} max={today} />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="audit-to">По</Label>
            <Input id="audit-to" name="to" type="date" defaultValue={filters.to} max={today} />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="audit-kind">Тип</Label>
            <select id="audit-kind" name="kind" defaultValue={filters.kind ?? ''} className={selectClass}>
              <option value="">Все типы</option>
              {(Object.entries(AUDIT_KINDS) as [AuditKind, string][]).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="audit-user">Пользователь</Label>
            <select id="audit-user" name="user" defaultValue={filters.userId ?? ''} className={selectClass}>
              <option value="">Все</option>
              {users.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name}
                </option>
              ))}
            </select>
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-2" aria-label="Быстрый выбор периода">
            {presets.map((p) => {
              const active = filters.from === p.from && filters.to === today
              return (
                <Button key={p.label} asChild size="sm" variant={active ? 'secondary' : 'ghost'}>
                  <Link href={hrefWith(filters, { from: p.from, to: today })} aria-current={active || undefined}>
                    {p.label}
                  </Link>
                </Button>
              )
            })}
          </div>
          <div className="flex gap-2">
            <Button asChild size="sm" variant="ghost">
              <Link href="/admin/audit">Сбросить</Link>
            </Button>
            <Button type="submit" size="sm">
              Показать
            </Button>
          </div>
        </div>
      </form>

      <p className="text-sm text-muted-foreground">
        {entries.length === 0
          ? 'За выбранный период изменений нет'
          : entries.length >= limit
            ? `Показаны последние ${limit} записей. Сузьте период, чтобы увидеть остальные`
            : `Записей: ${entries.length}`}
      </p>

      {groups.map((g) => (
        <section key={g.key} aria-labelledby={`audit-day-${g.key}`} className="flex flex-col gap-2">
          <h2 id={`audit-day-${g.key}`} className="text-sm font-medium text-muted-foreground first-letter:uppercase">
            {g.label}
          </h2>
          <ol className="flex flex-col divide-y divide-border rounded-xl border border-border bg-card">
            {g.items.map((e) => (
              <li key={e.id} className="flex flex-col gap-1 px-4 py-3 md:flex-row md:items-baseline md:gap-4">
                <time dateTime={e.at} className="shrink-0 font-mono text-xs tabular-nums text-muted-foreground md:w-16">
                  {timeFormat.format(new Date(e.at))}
                </time>
                <div className="flex shrink-0 flex-wrap items-baseline gap-x-2 text-sm md:w-72">
                  <span className="font-medium text-foreground">{e.userName}</span>
                  <Link
                    href={hrefWith(filters, { kind: e.kind })}
                    className={cn(
                      'text-xs text-muted-foreground underline-offset-4 hover:text-foreground hover:underline',
                      filters.kind === e.kind && 'text-foreground',
                    )}
                  >
                    {AUDIT_KINDS[e.kind]}
                  </Link>
                </div>
                <p className="min-w-0 flex-1 text-pretty break-words text-sm leading-relaxed text-foreground">
                  {e.summary}
                </p>
              </li>
            ))}
          </ol>
        </section>
      ))}
    </div>
  )
}
