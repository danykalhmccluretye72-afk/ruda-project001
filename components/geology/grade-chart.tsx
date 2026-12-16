'use client'

import { useState } from 'react'
import { formatNumber, formatSigned } from '@/lib/geology/model'

export type ChartPoint = { label: string; value: number | null; kind: 'project' | 'fact' }

const W = 560
const H = 250
const PAD = { l: 44, r: 16, t: 18, b: 46 }

export function GradeChart({
  label,
  points,
  project,
  digits,
  color,
}: {
  label: string
  points: ChartPoint[]
  project: number | null
  digits: number
  color: string
}) {
  const [hover, setHover] = useState<number | null>(null)
  const values = points.map((p) => p.value).filter((v): v is number => v != null)
  if (values.length === 0) {
    return <p className="px-4 py-12 text-center text-sm text-muted-foreground">Нет данных по {label} для графика.</p>
  }

  const all = project == null ? values : [...values, project]
  const min = Math.min(...all)
  const max = Math.max(...all)
  const span = max - min || Math.abs(max) * 0.1 || 1
  const lo = min - span * 0.3
  const hi = max + span * 0.3
  const plotW = W - PAD.l - PAD.r
  const plotH = H - PAD.t - PAD.b
  const x = (i: number) => PAD.l + (points.length === 1 ? plotW / 2 : (i * plotW) / (points.length - 1))
  const y = (v: number) => PAD.t + ((hi - v) / (hi - lo)) * plotH
  const ticks = [0, 1, 2, 3].map((i) => lo + (i * (hi - lo)) / 3)

  const runs: { i: number; v: number }[][] = []
  points.forEach((p, i) => {
    if (p.value == null) return
    const last = runs.at(-1)
    if (last && last.at(-1)!.i === i - 1) last.push({ i, v: p.value })
    else runs.push([{ i, v: p.value }])
  })

  const hovered = hover != null ? points[hover] : null

  return (
    <div className="relative px-2 pb-2">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="h-auto w-full"
        role="img"
        aria-label={`Содержание ${label} по этапам цепочки${project != null ? `, проект ${formatNumber(project, digits)} г/т` : ''}`}
        onMouseLeave={() => setHover(null)}
      >
        {ticks.map((t) => (
          <g key={t}>
            <line x1={PAD.l} x2={W - PAD.r} y1={y(t)} y2={y(t)} stroke="var(--border)" strokeWidth={1} />
            <text x={PAD.l - 8} y={y(t)} dy="0.32em" textAnchor="end" className="fill-muted-foreground text-[11px] tabular-nums">
              {formatNumber(t, digits === 2 ? 2 : 1)}
            </text>
          </g>
        ))}
        {project != null ? (
          <line
            x1={PAD.l}
            x2={W - PAD.r}
            y1={y(project)}
            y2={y(project)}
            stroke="var(--muted-foreground)"
            strokeWidth={1.5}
            strokeDasharray="6 5"
          />
        ) : null}
        {runs.map((run) =>
          run.length > 1 ? (
            <g key={run[0].i}>
              <path
                d={`M${run.map((p) => `${x(p.i)},${y(p.v)}`).join('L')}L${x(run.at(-1)!.i)},${PAD.t + plotH}L${x(run[0].i)},${PAD.t + plotH}Z`}
                fill={color}
                opacity={0.1}
              />
              <path
                d={`M${run.map((p) => `${x(p.i)},${y(p.v)}`).join('L')}`}
                fill="none"
                stroke={color}
                strokeWidth={2.25}
                strokeLinejoin="round"
              />
            </g>
          ) : null,
        )}
        {points.map((p, i) =>
          p.value != null ? (
            <circle
              key={i}
              cx={x(i)}
              cy={y(p.value)}
              r={hover === i ? 6 : 4.5}
              fill={p.kind === 'project' ? 'var(--card)' : color}
              stroke={color}
              strokeWidth={2}
            />
          ) : null,
        )}
        {points.map((p, i) => {
          const words = p.label.split(' ')
          return (
            <text key={i} x={x(i)} y={H - PAD.b + 18} textAnchor="middle" className="fill-muted-foreground text-[11px]">
              {words.map((w, wi) => (
                <tspan key={wi} x={x(i)} dy={wi === 0 ? 0 : 13}>
                  {w}
                </tspan>
              ))}
            </text>
          )
        })}
        {points.map((_, i) => (
          <rect
            key={i}
            x={x(i) - plotW / Math.max(points.length - 1, 1) / 2}
            y={PAD.t}
            width={plotW / Math.max(points.length - 1, 1)}
            height={plotH}
            fill="transparent"
            onMouseEnter={() => setHover(i)}
          />
        ))}
      </svg>
      {hovered ? (
        <div
          className="pointer-events-none absolute top-2 z-10 -translate-x-1/2 rounded-md border bg-popover px-3 py-2 text-xs text-popover-foreground shadow-md"
          style={{ left: `${(x(hover!) / W) * 100}%` }}
        >
          <div className="font-medium">{hovered.label}</div>
          <div className="tabular-nums">
            {hovered.value == null ? 'нет данных' : `${formatNumber(hovered.value, digits)} г/т`}
          </div>
          {hovered.value != null && project != null && hovered.kind === 'fact' ? (
            <div className="text-muted-foreground tabular-nums">
              от проекта {formatSigned(hovered.value - project, digits)} г/т
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}
