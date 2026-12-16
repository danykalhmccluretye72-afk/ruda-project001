'use client'

import { useMemo, useState } from 'react'
import Link from 'next/link'
import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight, Download, Search } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { cn } from '@/lib/utils'
import {
  BLOCK_STATUSES,
  BLOCK_STATUS_LABELS,
  GRADE_DIGITS,
  filterBlocks,
  formatDate,
  formatNumber,
  sortBlocks,
  type BlockStatus,
  type BlockSummary,
  type SortDir,
  type SortKey,
} from '@/lib/geology/model'
import { BlockStatusDot, Delta, GeoIcon } from '@/components/geology/geo-ui'

const PAGE_SIZE = 15

const COLUMNS: { key: SortKey; label: string; className?: string }[] = [
  { key: 'code', label: 'Блок' },
  { key: 'area', label: 'Участок' },
  { key: 'status', label: 'Готовность' },
  { key: 'auDev', label: 'ΔAu, г/т', className: 'text-right' },
  { key: 'agDev', label: 'ΔAg, г/т', className: 'text-right' },
  { key: 'responsible', label: 'Ответственный' },
  { key: 'updatedAt', label: 'Обновлено' },
]

export function BlockRegistry({ rows, areas, periodQuery }: { rows: BlockSummary[]; areas: string[]; periodQuery: string }) {
  const [q, setQ] = useState('')
  const [status, setStatus] = useState<BlockStatus | 'all'>('all')
  const [area, setArea] = useState('all')
  const [sort, setSort] = useState<{ key: SortKey; dir: SortDir }>({ key: 'updatedAt', dir: 'desc' })
  const [page, setPage] = useState(1)

  const filtered = useMemo(
    () => sortBlocks(filterBlocks(rows, { q, status, area }), sort.key, sort.dir),
    [rows, q, status, area, sort],
  )
  const pages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE))
  const current = Math.min(page, pages)
  const visible = filtered.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE)

  const exportHref = useMemo(() => {
    const p = new URLSearchParams(periodQuery)
    if (q.trim()) p.set('q', q.trim())
    if (status !== 'all') p.set('status', status)
    if (area !== 'all') p.set('area', area)
    p.set('sort', sort.key)
    p.set('dir', sort.dir)
    return `/api/geology/export?${p}`
  }, [periodQuery, q, status, area, sort])

  function toggleSort(key: SortKey) {
    setSort((s) => (s.key === key ? { key, dir: s.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: 'asc' }))
  }

  return (
    <div className="flex flex-col gap-4">
      <Kpis rows={rows} />

      <div className="flex flex-col gap-3 md:flex-row md:items-center">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input
            value={q}
            onChange={(e) => {
              setQ(e.target.value)
              setPage(1)
            }}
            placeholder="Поиск по номеру блока"
            aria-label="Поиск по номеру блока"
            className="pl-9"
          />
        </div>
        <Select
          value={status}
          onValueChange={(v) => {
            setStatus(v as BlockStatus | 'all')
            setPage(1)
          }}
        >
          <SelectTrigger className="md:w-56" aria-label="Статус">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Все статусы</SelectItem>
            {BLOCK_STATUSES.map((s) => (
              <SelectItem key={s} value={s}>
                {BLOCK_STATUS_LABELS[s]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select
          value={area}
          onValueChange={(v) => {
            setArea(v)
            setPage(1)
          }}
        >
          <SelectTrigger className="md:w-48" aria-label="Участок">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Все участки</SelectItem>
            {areas.map((a) => (
              <SelectItem key={a} value={a}>
                {a}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Button variant="outline" asChild>
          <a href={exportHref}>
            <Download aria-hidden />
            Экспорт
          </a>
        </Button>
      </div>

      <div className="overflow-hidden rounded-lg border bg-card">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[860px] text-sm">
            <thead className="bg-secondary/60 text-left text-xs text-muted-foreground">
              <tr>
                <th scope="col" className="w-12 px-4 py-3 font-medium">
                  №
                </th>
                {COLUMNS.map((c) => (
                  <th
                    key={c.key}
                    scope="col"
                    className={cn('px-4 py-3 font-medium', c.className)}
                    aria-sort={sort.key === c.key ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'}
                  >
                    <button
                      type="button"
                      onClick={() => toggleSort(c.key)}
                      className={cn(
                        'inline-flex items-center gap-1 rounded-sm hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring',
                        sort.key === c.key && 'text-foreground',
                      )}
                    >
                      {c.label}
                      {sort.key === c.key ? (
                        sort.dir === 'asc' ? (
                          <ArrowUp className="size-3" aria-hidden />
                        ) : (
                          <ArrowDown className="size-3" aria-hidden />
                        )
                      ) : null}
                    </button>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y">
              {visible.map((r, i) => (
                <tr key={r.id} className="transition-colors hover:bg-accent/40">
                  <td className="px-4 py-3 font-mono text-xs text-muted-foreground tabular-nums">
                    {(current - 1) * PAGE_SIZE + i + 1}
                  </td>
                  <td className="px-4 py-3">
                    <Link
                      href={`/geology/blocks/${r.id}`}
                      className="font-mono font-medium text-primary underline-offset-4 hover:underline"
                    >
                      {r.code}
                    </Link>
                  </td>
                  <td className="px-4 py-3">{r.area}</td>
                  <td className="px-4 py-3">
                    <div className="flex flex-col gap-1">
                      <BlockStatusDot status={r.status} />
                      <span className="text-xs text-muted-foreground tabular-nums">
                        {formatNumber(r.readinessPct, 0)}% этапов
                      </span>
                    </div>
                  </td>
                  <td className="px-4 py-3 text-right">
                    <Delta value={r.auDev} digits={GRADE_DIGITS.au} />
                  </td>
                  <td className="px-4 py-3 text-right">
                    <Delta value={r.agDev} digits={GRADE_DIGITS.ag} />
                  </td>
                  <td className="px-4 py-3">{r.responsible ?? '—'}</td>
                  <td className="px-4 py-3 text-muted-foreground tabular-nums">{formatDate(r.updatedAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {visible.length === 0 ? (
          <div className="flex flex-col items-center gap-3 px-6 py-12 text-center">
            <GeoIcon name="block" size={48} />
            <p className="text-sm text-muted-foreground">
              {rows.length === 0 ? 'В реестре пока нет блоков. Создайте первый блок.' : 'Нет блоков по выбранным фильтрам.'}
            </p>
          </div>
        ) : null}
        <footer className="flex items-center justify-between gap-3 border-t px-4 py-3 text-sm text-muted-foreground">
          <span className="tabular-nums">
            {filtered.length === 0
              ? 'Показано 0'
              : `Показано ${(current - 1) * PAGE_SIZE + 1}–${(current - 1) * PAGE_SIZE + visible.length} из ${filtered.length}`}
          </span>
          {pages > 1 ? (
            <nav className="flex items-center gap-1" aria-label="Страницы">
              <Button variant="ghost" size="icon-sm" disabled={current === 1} onClick={() => setPage(current - 1)} aria-label="Назад">
                <ChevronLeft />
              </Button>
              <span className="px-2 tabular-nums">
                {current} / {pages}
              </span>
              <Button variant="ghost" size="icon-sm" disabled={current === pages} onClick={() => setPage(current + 1)} aria-label="Вперёд">
                <ChevronRight />
              </Button>
            </nav>
          ) : null}
        </footer>
      </div>
    </div>
  )
}

function Kpis({ rows }: { rows: BlockSummary[] }) {
  const total = rows.length
  const ready = rows.filter((r) => r.status === 'ready' || r.status === 'confirmed').length
  const inWork = rows.filter((r) => r.status === 'in_progress' || r.status === 'empty').length
  const attention = rows.filter((r) => r.status === 'attention').length
  const share = (n: number) => (total ? `${formatNumber((n / total) * 100, 0)}%` : '—')
  const items = [
    { label: 'Всего блоков', value: total, note: null, icon: <GeoIcon name="block" size={44} /> },
    { label: 'Готово', value: ready, note: share(ready), icon: <GeoIcon name="check" size={40} /> },
    { label: 'В работе', value: inWork, note: share(inWork), icon: <GeoIcon name="clock" size={40} /> },
    { label: 'Требует внимания', value: attention, note: share(attention), icon: <GeoIcon name="strata" size={44} /> },
  ]
  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      {items.map((k) => (
        <div key={k.label} className="flex items-center gap-4 rounded-lg border bg-card p-4">
          {k.icon}
          <div className="flex flex-col">
            <span className="text-xs text-muted-foreground">{k.label}</span>
            <span className="text-2xl font-semibold tabular-nums">{k.value}</span>
            {k.note ? <span className="text-xs text-muted-foreground tabular-nums">{k.note}</span> : null}
          </div>
        </div>
      ))}
    </div>
  )
}
