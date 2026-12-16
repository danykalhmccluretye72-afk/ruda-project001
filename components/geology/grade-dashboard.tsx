import Link from 'next/link'
import { CircleCheck, CircleDashed, TrendingDown, TrendingUp } from 'lucide-react'
import { cn, formatTons } from '@/lib/utils'
import {
  GRADE_DIGITS,
  GRADE_TOLERANCE_PCT,
  STAGES,
  buildInsights,
  deviation,
  finalFact,
  formatNumber,
  metalTonnes,
  projectValue,
  stageMeta,
  stageStatus,
  stageValue,
  type Block,
  type GeoIconName,
  type GradeMetal,
  type Insight,
} from '@/lib/geology/model'
import type { GeoComment } from '@/lib/geology/data'
import { Delta, GeoIcon, SectionCard, StageStatusIcon } from '@/components/geology/geo-ui'
import { GradeChart } from '@/components/geology/grade-chart'
import { CommentsPanel } from '@/components/geology/comments-panel'

const COLOR: Record<GradeMetal, string> = { au: 'var(--primary)', ag: 'var(--silver)' }

export function GradeDashboard({ block, comments }: { block: Block; comments: GeoComment[] }) {
  const rec = block.records
  const proj = { au: projectValue(rec, 'au'), ag: projectValue(rec, 'ag'), t: projectValue(rec, 'tonnage') }
  const fact = { au: finalFact(rec, 'au'), ag: finalFact(rec, 'ag'), t: finalFact(rec, 'tonnage') }
  const dev = {
    au: deviation(fact.au?.value, proj.au?.value),
    ag: deviation(fact.ag?.value, proj.ag?.value),
    t: deviation(fact.t?.value, proj.t?.value),
  }
  const metalAu = metalTonnes(fact.t?.value, fact.au?.value)
  const metalAg = metalTonnes(fact.t?.value, fact.ag?.value)

  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Kpi
          icon="gold"
          label="Au (итоговый факт)"
          value={fact.au ? `${formatNumber(fact.au.value, 2)} г/т` : null}
          sub={dev.au ? <DevLine abs={dev.au.abs} pct={dev.au.pct} digits={2} /> : null}
          source={fact.au ? stageMeta(fact.au.stage).short : null}
        />
        <Kpi
          icon="silver"
          label="Ag (итоговый факт)"
          value={fact.ag ? `${formatNumber(fact.ag.value, 1)} г/т` : null}
          sub={dev.ag ? <DevLine abs={dev.ag.abs} pct={dev.ag.pct} digits={1} /> : null}
          source={fact.ag ? stageMeta(fact.ag.stage).short : null}
        />
        <Kpi
          icon="ore"
          label="Тоннаж (факт)"
          value={fact.t ? `${formatTons(fact.t.value)} т` : null}
          sub={dev.t?.pct != null ? <Delta value={dev.t.pct} digits={1} suffix="%" className="text-sm" /> : null}
          source={fact.t ? stageMeta(fact.t.stage).short : null}
        />
        <Kpi
          icon="silver"
          label="Металл Au"
          value={metalAu != null ? `${formatNumber(metalAu, 3)} т` : null}
          sub={metalAg != null ? <span className="text-sm text-muted-foreground tabular-nums">Ag — {formatNumber(metalAg, 2)} т</span> : null}
          source={metalAu != null ? 'тоннаж × содержание' : null}
        />
      </div>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
        <ChainTable block={block} projectAu={proj.au?.value ?? null} projectAg={proj.ag?.value ?? null} />
        <div className="flex flex-col gap-4">
          {(['au', 'ag'] as const).map((m) => (
            <SectionCard
              key={m}
              title={`Динамика ${m === 'au' ? 'Au' : 'Ag'}, г/т`}
              icon={m === 'au' ? 'gold' : 'silver'}
              action={
                <span className="flex items-center gap-3 text-xs text-muted-foreground">
                  <span className="flex items-center gap-1.5">
                    <span className="h-0.5 w-4 rounded" style={{ background: COLOR[m] }} aria-hidden />
                    По этапам
                  </span>
                  <span className="flex items-center gap-1.5 tabular-nums">
                    <span className="w-4 border-t-2 border-dashed border-muted-foreground" aria-hidden />
                    Проект{proj[m] ? ` (${formatNumber(proj[m]!.value, GRADE_DIGITS[m])})` : ''}
                  </span>
                </span>
              }
            >
              <GradeChart
                label={m === 'au' ? 'Au' : 'Ag'}
                digits={GRADE_DIGITS[m]}
                color={COLOR[m]}
                project={proj[m]?.value ?? null}
                points={STAGES.map((s) => ({ label: s.short, value: stageValue(rec, s.id, m), kind: s.kind }))}
              />
            </SectionCard>
          ))}
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <SectionCard title="Отклонения от проекта">
          <div className="flex flex-col divide-y">
            {(['au', 'ag'] as const).map((m) => (
              <div key={m} className="flex items-center gap-4 p-4">
                <GeoIcon name={m === 'au' ? 'gold' : 'silver'} size={44} />
                <div className="flex flex-1 flex-col">
                  <span className="text-xs text-muted-foreground">{m === 'au' ? 'Au' : 'Ag'}</span>
                  {dev[m] ? (
                    <DevLine abs={dev[m]!.abs} pct={dev[m]!.pct} digits={GRADE_DIGITS[m]} large />
                  ) : (
                    <span className="text-sm text-muted-foreground">Нет проекта или факта</span>
                  )}
                </div>
                <Tolerance metal={m} pct={dev[m]?.pct ?? null} />
              </div>
            ))}
          </div>
        </SectionCard>
        <SectionCard title="Ключевые выводы" icon="flask">
          <Insights items={buildInsights(rec)} />
        </SectionCard>
        <SectionCard title="Комментарии">
          <CommentsPanel blockId={block.id} comments={comments} />
        </SectionCard>
      </div>
    </div>
  )
}

function Kpi({
  icon,
  label,
  value,
  sub,
  source,
}: {
  icon: GeoIconName
  label: string
  value: string | null
  sub: React.ReactNode
  source: string | null
}) {
  return (
    <div className="flex items-center gap-4 rounded-lg border bg-card p-4">
      <GeoIcon name={icon} size={56} />
      <div className="flex min-w-0 flex-col">
        <span className="text-xs text-muted-foreground">{label}</span>
        <span className="text-2xl font-semibold tracking-tight tabular-nums">{value ?? '—'}</span>
        {value ? sub : <span className="text-xs text-muted-foreground">Нет данных</span>}
        {source ? <span className="text-xs text-muted-foreground">{source}</span> : null}
      </div>
    </div>
  )
}

function DevLine({ abs, pct, digits, large }: { abs: number; pct: number | null; digits: number; large?: boolean }) {
  return (
    <span className={cn('flex items-baseline gap-1.5', large ? 'text-lg font-semibold' : 'text-sm')}>
      <Delta value={abs} digits={digits} suffix=" г/т" />
      {pct != null ? <Delta value={pct} digits={1} suffix="%" className="text-[0.85em] font-normal" /> : null}
    </span>
  )
}

function Tolerance({ metal, pct }: { metal: GradeMetal; pct: number | null }) {
  const limit = GRADE_TOLERANCE_PCT[metal]
  if (limit == null) {
    return <span className="rounded-md bg-muted px-2 py-1 text-xs text-muted-foreground">Допуск не задан</span>
  }
  if (pct == null) return null
  const within = Math.abs(pct) <= limit
  return (
    <span
      className={cn(
        'rounded-md px-2 py-1 text-xs',
        within ? 'bg-success/15 text-success' : 'bg-destructive/15 text-destructive',
      )}
    >
      {within ? 'В пределах допуска' : 'Вне допуска'}
    </span>
  )
}

function ChainTable({ block, projectAu, projectAg }: { block: Block; projectAu: number | null; projectAg: number | null }) {
  const rec = block.records
  return (
    <SectionCard title="Средние содержания по этапам">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[560px] text-sm">
          <thead className="text-left text-xs text-muted-foreground">
            <tr className="border-b">
              <th scope="col" className="px-4 py-2.5 font-medium">
                Источник данных
              </th>
              <th scope="col" className="px-3 py-2.5 text-right font-medium">
                Au, г/т
              </th>
              <th scope="col" className="px-3 py-2.5 text-right font-medium">
                Ag, г/т
              </th>
              <th scope="col" className="px-3 py-2.5 text-right font-medium">
                ΔAu от проекта
              </th>
              <th scope="col" className="px-3 py-2.5 text-right font-medium">
                ΔAg от проекта
              </th>
              <th scope="col" className="w-10 px-3 py-2.5">
                <span className="sr-only">Статус</span>
              </th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {STAGES.map((s) => {
              const au = stageValue(rec, s.id, 'au')
              const ag = stageValue(rec, s.id, 'ag')
              const dAu = s.kind === 'fact' ? deviation(au, projectAu) : null
              const dAg = s.kind === 'fact' ? deviation(ag, projectAg) : null
              return (
                <tr key={s.id} className="transition-colors hover:bg-accent/40">
                  <td className="px-4 py-2.5">
                    <Link
                      href={`/geology/blocks/${block.id}?tab=checklist#stage-${s.id}`}
                      className="flex items-center gap-2.5 underline-offset-4 hover:underline"
                    >
                      <GeoIcon name={s.icon} size={26} />
                      <span>
                        {s.short}
                        {s.kind === 'project' ? <span className="text-muted-foreground"> — проект</span> : null}
                      </span>
                    </Link>
                  </td>
                  <td className="px-3 py-2.5 text-right tabular-nums">{au != null ? formatNumber(au, 2) : '—'}</td>
                  <td className="px-3 py-2.5 text-right tabular-nums">{ag != null ? formatNumber(ag, 1) : '—'}</td>
                  <td className="px-3 py-2.5 text-right">
                    {dAu?.pct != null ? <Delta value={dAu.pct} digits={1} suffix="%" /> : <span className="text-muted-foreground">—</span>}
                  </td>
                  <td className="px-3 py-2.5 text-right">
                    {dAg?.pct != null ? <Delta value={dAg.pct} digits={1} suffix="%" /> : <span className="text-muted-foreground">—</span>}
                  </td>
                  <td className="px-3 py-2.5">
                    <StageStatusIcon status={stageStatus(rec, s.id)} size={20} />
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </SectionCard>
  )
}

const INSIGHT_ICON: Record<Insight['tone'], React.ReactNode> = {
  down: <TrendingDown className="size-4 text-destructive" aria-hidden />,
  up: <TrendingUp className="size-4 text-success" aria-hidden />,
  ok: <CircleCheck className="size-4 text-success" aria-hidden />,
  todo: <CircleDashed className="size-4 text-primary" aria-hidden />,
  neutral: <CircleDashed className="size-4 text-muted-foreground" aria-hidden />,
}

function Insights({ items }: { items: Insight[] }) {
  return (
    <div className="flex flex-col gap-3 p-4">
      <ul className="flex flex-col gap-3">
        {items.map((i, n) => (
          <li key={n} className="flex gap-2.5 text-sm leading-relaxed">
            <span className="mt-1 shrink-0">{INSIGHT_ICON[i.tone]}</span>
            <span className="text-pretty">{i.text}</span>
          </li>
        ))}
      </ul>
      <p className="text-xs text-muted-foreground">Расчёт по этапам со статусом «Готово».</p>
    </div>
  )
}
