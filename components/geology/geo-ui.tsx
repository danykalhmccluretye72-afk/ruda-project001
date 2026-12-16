import Image from 'next/image'
import { TriangleAlert } from 'lucide-react'
import { cn } from '@/lib/utils'
import {
  BLOCK_STATUS_LABELS,
  STAGE_STATUS_LABELS,
  formatSigned,
  type BlockStatus,
  type GeoIconName,
  type StageStatus,
} from '@/lib/geology/model'

export function GeoIcon({
  name,
  size = 24,
  alt = '',
  className,
}: {
  name: GeoIconName
  size?: number
  alt?: string
  className?: string
}) {
  return (
    <Image
      src={`/geology/${name}.png`}
      width={size}
      height={size}
      alt={alt}
      aria-hidden={alt ? undefined : true}
      className={cn('shrink-0 select-none object-contain', className)}
      style={{ width: size, height: size }}
    />
  )
}

export function StageStatusIcon({ status, size = 22 }: { status: StageStatus; size?: number }) {
  const label = STAGE_STATUS_LABELS[status]
  if (status === 'attention') {
    return (
      <span
        className="flex shrink-0 items-center justify-center rounded-full bg-destructive/15 text-destructive"
        style={{ width: size, height: size }}
        title={label}
      >
        <TriangleAlert className="size-3.5" aria-hidden />
        <span className="sr-only">{label}</span>
      </span>
    )
  }
  const icon: GeoIconName = status === 'ready' ? 'check' : status === 'in_progress' ? 'clock' : 'minus'
  return (
    <span title={label} className="flex shrink-0">
      <GeoIcon name={icon} size={size} alt={label} />
    </span>
  )
}

const STAGE_TONE: Record<StageStatus, string> = {
  ready: 'bg-success/15 text-success',
  in_progress: 'bg-primary/15 text-primary',
  attention: 'bg-destructive/15 text-destructive',
  empty: 'bg-muted text-muted-foreground',
}

export function StageNumber({ n, status }: { n: number; status: StageStatus }) {
  return (
    <span
      className={cn(
        'flex size-6 shrink-0 items-center justify-center rounded-full font-mono text-xs font-semibold tabular-nums',
        STAGE_TONE[status],
      )}
    >
      {n}
    </span>
  )
}

const BLOCK_TONE: Record<BlockStatus, { dot: string; pill: string }> = {
  confirmed: { dot: 'bg-success', pill: 'border-success/30 bg-success/10 text-success' },
  ready: { dot: 'bg-success', pill: 'border-success/30 bg-success/10 text-success' },
  in_progress: { dot: 'bg-primary', pill: 'border-primary/30 bg-primary/10 text-primary' },
  attention: { dot: 'bg-destructive', pill: 'border-destructive/30 bg-destructive/10 text-destructive' },
  empty: { dot: 'bg-muted-foreground/50', pill: 'border-border bg-muted text-muted-foreground' },
}

export function BlockStatusDot({ status }: { status: BlockStatus }) {
  return (
    <span className="inline-flex items-center gap-2 text-sm">
      <span className={cn('size-2 shrink-0 rounded-full', BLOCK_TONE[status].dot)} aria-hidden />
      {BLOCK_STATUS_LABELS[status]}
    </span>
  )
}

export function BlockStatusPill({ status }: { status: BlockStatus }) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-2 rounded-full border py-1 pr-3 pl-1.5 text-sm font-medium',
        BLOCK_TONE[status].pill,
      )}
    >
      {status === 'confirmed' || status === 'ready' ? (
        <GeoIcon name="check" size={20} />
      ) : status === 'in_progress' ? (
        <GeoIcon name="clock" size={20} />
      ) : status === 'empty' ? (
        <GeoIcon name="minus" size={20} />
      ) : (
        <TriangleAlert className="size-4" aria-hidden />
      )}
      {BLOCK_STATUS_LABELS[status]}
    </span>
  )
}

/** Отклонение: снижение — красным со стрелкой вниз, рост — зелёным со стрелкой вверх. */
export function Delta({
  value,
  digits,
  suffix = '',
  className,
}: {
  value: number | null | undefined
  digits: number
  suffix?: string
  className?: string
}) {
  if (value == null) return <span className={cn('text-muted-foreground', className)}>—</span>
  const rounded = Math.round(value * 10 ** digits) / 10 ** digits
  const tone = rounded > 0 ? 'text-success' : rounded < 0 ? 'text-destructive' : 'text-muted-foreground'
  return (
    <span className={cn('inline-flex items-center gap-1 tabular-nums', tone, className)}>
      {rounded !== 0 ? (
        <span aria-hidden className="text-[0.7em]">
          {rounded < 0 ? '▼' : '▲'}
        </span>
      ) : null}
      <span className="sr-only">{rounded < 0 ? 'снижение' : rounded > 0 ? 'рост' : 'без изменений'}</span>
      {formatSigned(value, digits)}
      {suffix}
    </span>
  )
}

export function SectionCard({
  title,
  icon,
  action,
  children,
  className,
}: {
  title: string
  icon?: GeoIconName
  action?: React.ReactNode
  children: React.ReactNode
  className?: string
}) {
  return (
    <section className={cn('flex flex-col overflow-hidden rounded-lg border bg-card', className)}>
      <header className="flex items-center justify-between gap-3 border-b bg-secondary/60 px-4 py-3">
        <h2 className="flex items-center gap-2 text-sm font-semibold">
          {icon ? <GeoIcon name={icon} size={22} /> : null}
          {title}
        </h2>
        {action}
      </header>
      {children}
    </section>
  )
}
