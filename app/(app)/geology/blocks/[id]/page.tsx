import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { ChevronRight } from 'lucide-react'
import { cn } from '@/lib/utils'
import { getBlock, listComments, listHistory } from '@/lib/geology/data'
import { blockStatus, confirmBlockers, formatDate, formatDateTime } from '@/lib/geology/model'
import { requireGeologistPage } from '@/lib/session'
import { BlockStatusPill, GeoIcon } from '@/components/geology/geo-ui'
import { Checklist } from '@/components/geology/checklist'
import { GradeDashboard } from '@/components/geology/grade-dashboard'
import { BlockHistory } from '@/components/geology/block-history'
import { ConfirmControls } from '@/components/geology/confirm-controls'

export const metadata: Metadata = { title: 'Эксплуатационный блок' }

const TABS = [
  { key: 'dashboard', label: 'Дашборд содержаний' },
  { key: 'checklist', label: 'Чек-лист' },
  { key: 'history', label: 'История изменений' },
] as const
type Tab = (typeof TABS)[number]['key']

export default async function BlockPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>
  searchParams: Promise<{ tab?: string }>
}) {
  const user = await requireGeologistPage()
  const { id: rawId } = await params
  const id = Number(rawId)
  if (!Number.isInteger(id) || id <= 0) notFound()
  const { tab: rawTab } = await searchParams
  const tab: Tab = TABS.some((t) => t.key === rawTab) ? (rawTab as Tab) : 'dashboard'

  const block = await getBlock(id)
  if (!block) notFound()
  const [comments, history] = await Promise.all([
    tab === 'dashboard' ? listComments(id) : Promise.resolve([]),
    tab === 'history' ? listHistory(id) : Promise.resolve([]),
  ])
  const status = blockStatus(block.records, block.confirmedAt)

  return (
    <div className="flex flex-col gap-6">
      <nav aria-label="Навигация" className="flex items-center gap-1 text-sm text-muted-foreground">
        <Link href="/geology/blocks" className="hover:text-foreground">
          Реестр блоков
        </Link>
        <ChevronRight className="size-4" aria-hidden />
        <span className="text-foreground">{block.code}</span>
      </nav>

      <header className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex items-center gap-4">
          <GeoIcon name="block" size={52} />
          <div className="flex flex-col gap-1.5">
            <h1 className="flex flex-wrap items-baseline gap-x-3 text-2xl font-semibold tracking-tight">
              <span className="font-mono">{block.code}</span>
              <span className="text-lg font-normal text-muted-foreground">{block.area}</span>
            </h1>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
              <BlockStatusPill status={status} />
              {block.periodFrom || block.periodTo ? (
                <span className="tabular-nums">
                  {formatDate(block.periodFrom)} – {formatDate(block.periodTo)}
                </span>
              ) : null}
              {block.confirmedAt ? (
                <span>
                  {block.confirmedBy} · {formatDateTime(block.confirmedAt)}
                </span>
              ) : null}
            </div>
          </div>
        </div>
        <ConfirmControls
          blockId={block.id}
          confirmed={Boolean(block.confirmedAt)}
          blockers={confirmBlockers(block.records).map((s) => s.id)}
        />
      </header>

      <nav className="flex gap-1 overflow-x-auto border-b" aria-label="Разделы блока">
        {TABS.map((t) => (
          <Link
            key={t.key}
            href={`/geology/blocks/${block.id}?tab=${t.key}`}
            aria-current={tab === t.key ? 'page' : undefined}
            className={cn(
              '-mb-px border-b-2 px-4 py-2.5 text-sm whitespace-nowrap transition-colors',
              tab === t.key
                ? 'border-primary font-medium text-foreground'
                : 'border-transparent text-muted-foreground hover:text-foreground',
            )}
          >
            {t.label}
          </Link>
        ))}
      </nav>

      {tab === 'dashboard' ? <GradeDashboard block={block} comments={comments} /> : null}
      {tab === 'checklist' ? <Checklist block={block} userName={user.name?.trim() || user.email} /> : null}
      {tab === 'history' ? <BlockHistory entries={history} /> : null}
    </div>
  )
}
