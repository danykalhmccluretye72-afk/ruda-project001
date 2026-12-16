import { Info } from 'lucide-react'
import {
  GRADE_DIGITS,
  STAGES,
  STAGE_STATUS_LABELS,
  formatDate,
  formatNumber,
  readiness,
  recordFor,
  stageStatus,
  type Block,
} from '@/lib/geology/model'
import { GeoIcon, SectionCard, StageNumber, StageStatusIcon } from '@/components/geology/geo-ui'
import { StageEditDialog } from '@/components/geology/stage-edit-dialog'

export function Checklist({ block, userName }: { block: Block; userName: string }) {
  const locked = Boolean(block.confirmedAt)
  const { counts, percent } = readiness(block.records)
  const pending = STAGES.filter((s) => stageStatus(block.records, s.id) !== 'ready')

  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_300px]">
      <SectionCard title="Чек-лист эксплуатационного блока">
        <ol className="divide-y">
          {STAGES.map((s) => {
            const r = recordFor(block.records, s.id)
            const status = stageStatus(block.records, s.id)
            return (
              <li key={s.id} id={`stage-${s.id}`} className="flex scroll-mt-24 items-center gap-3 px-4 py-3 target:bg-primary/10">
                <StageNumber n={s.id} status={status} />
                <GeoIcon name={s.icon} size={36} />
                <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="font-medium text-pretty">{s.title}</span>
                  <span className="text-xs text-muted-foreground">
                    {status === 'empty'
                      ? STAGE_STATUS_LABELS.empty
                      : `${r?.responsible ?? '—'} · ${formatDate(r?.measuredOn ?? null)}${r?.source ? ` · ${r.source}` : ''}`}
                  </span>
                  {r?.comment ? <span className="text-xs text-muted-foreground italic text-pretty">{r.comment}</span> : null}
                </div>
                <dl className="hidden shrink-0 gap-4 text-right text-sm tabular-nums sm:flex">
                  <div>
                    <dt className="text-xs text-muted-foreground">Au</dt>
                    <dd>{r?.au != null && status !== 'empty' ? formatNumber(r.au, GRADE_DIGITS.au) : '—'}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted-foreground">Ag</dt>
                    <dd>{r?.ag != null && status !== 'empty' ? formatNumber(r.ag, GRADE_DIGITS.ag) : '—'}</dd>
                  </div>
                </dl>
                <StageStatusIcon status={status} />
                <StageEditDialog blockId={block.id} stage={s} record={r} defaultResponsible={userName} locked={locked} />
              </li>
            )
          })}
        </ol>
      </SectionCard>

      <div className="flex flex-col gap-4">
        <SectionCard title="Общая готовность">
          <div className="flex items-center gap-5 p-4">
            <Donut percent={percent} />
            <ul className="flex flex-col gap-1.5 text-sm">
              <Legend dot="bg-success" label={`Готово — ${counts.ready}`} />
              <Legend dot="bg-primary" label={`В работе — ${counts.in_progress}`} />
              <Legend dot="bg-destructive" label={`Внимание — ${counts.attention}`} />
              <Legend dot="bg-muted-foreground/50" label={`Не заполнено — ${counts.empty}`} />
            </ul>
          </div>
        </SectionCard>
        <div className="flex gap-3 rounded-lg border bg-card p-4 text-sm leading-relaxed">
          <Info className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
          <p className="text-pretty">
            {locked
              ? `Блок подтверждён${block.confirmedBy ? ` (${block.confirmedBy})` : ''}. Чтобы изменить данные, снимите подтверждение.`
              : pending.length
                ? `Для подтверждения блока завершите этапы: ${pending.map((s) => `п.${s.id}`).join(', ')}.`
                : 'Все этапы готовы — блок можно подтвердить.'}
          </p>
        </div>
      </div>
    </div>
  )
}

function Legend({ dot, label }: { dot: string; label: string }) {
  return (
    <li className="flex items-center gap-2 tabular-nums">
      <span className={`size-2 rounded-full ${dot}`} aria-hidden />
      {label}
    </li>
  )
}

function Donut({ percent }: { percent: number }) {
  const r = 34
  const c = 2 * Math.PI * r
  return (
    <svg viewBox="0 0 84 84" className="size-24 shrink-0" role="img" aria-label={`Готовность ${formatNumber(percent, 0)}%`}>
      <circle cx="42" cy="42" r={r} fill="none" stroke="var(--muted)" strokeWidth="9" />
      <circle
        cx="42"
        cy="42"
        r={r}
        fill="none"
        stroke="var(--success)"
        strokeWidth="9"
        strokeLinecap="round"
        strokeDasharray={`${(percent / 100) * c} ${c}`}
        transform="rotate(-90 42 42)"
      />
      <text x="42" y="42" dy="0.35em" textAnchor="middle" className="fill-foreground text-[17px] font-semibold tabular-nums">
        {formatNumber(percent, 0)}%
      </text>
    </svg>
  )
}
