import 'server-only'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { ImageResponse } from 'next/og'
import { getCurrentShiftBalances, getShiftFeedReport, getShiftPlan, type StockpileBalance } from '@/lib/queries'
import { formatShift, getShift, nextShift, prevShift, type ShiftKey } from '@/lib/shift'
import {
  buildRows,
  shiftKindLabel,
  stockpileNames,
  summarizeColumn,
  type ShiftColumn,
} from '@/lib/shift-trio-rows'
import { formatGrade, formatPercent, formatTons } from '@/lib/utils'

// Dark theme tokens from globals.css, converted to hex because the image renderer has no oklch support.
const C = {
  bg: '#141210',
  card: '#1c1a17',
  muted: '#262320',
  border: '#33302c',
  fg: '#f2f0ec',
  mutedFg: '#a39e97',
  primary: '#eeb337',
  primaryFg: '#2a1f10',
  success: '#4fc58c',
  destructive: '#ef5f4c',
}

const WIDTH = 1200
const PAD = 32
const GAP = 16
const CARD_W = (WIDTH - PAD * 2 - GAP * 2) / 3
const TRIO_ROW_H = 31
const TABLE_ROW_H = 38
const COLS = { balance: 120, grade: 84, received: 128, crushed: 116, fed: 104, survey: 116, bar: 120 }

let fontsPromise: Promise<{ name: string; data: Buffer; weight: 400 | 600; style: 'normal' }[]> | null = null

function loadFonts() {
  fontsPromise ??= Promise.all(
    (
      [
        ['Geist', 'geist', 400],
        ['Geist', 'geist', 600],
        ['Geist Mono', 'mono', 400],
        ['Geist Mono', 'mono', 600],
      ] as const
    ).flatMap(([name, file, weight]) =>
      (['latin', 'cyrillic'] as const).map(async (subset) => ({
        name,
        weight,
        style: 'normal' as const,
        data: await readFile(path.join(process.cwd(), 'assets', 'fonts', `${file}-${subset}-${weight}.ttf`)),
      })),
    ),
  ).catch((error) => {
    fontsPromise = null
    throw error
  })
  return fontsPromise
}

function signed(value: number) {
  if (value > 0) return `+${formatTons(value)}`
  if (value < 0) return `−${formatTons(-value)}`
  return formatTons(0)
}

const tone = (v: number, positive = C.success, negative = C.destructive) =>
  v > 0 ? positive : v < 0 ? negative : C.mutedFg

export async function loadShiftSnapshot(at = new Date()) {
  const current = getShift(at)
  const prev = prevShift(current)
  const next = nextShift(current)
  const [balances, prevReport, report, prevPlan, plan, nextPlan] = await Promise.all([
    getCurrentShiftBalances(current),
    getShiftFeedReport(prev),
    getShiftFeedReport(current),
    getShiftPlan(prev),
    getShiftPlan(current),
    getShiftPlan(next),
  ])
  const columns: ShiftColumn[] = [
    { key: prev, kind: 'prev', plan: prevPlan, report: prevReport },
    { key: current, kind: 'current', plan, report },
    { key: next, kind: 'next', plan: nextPlan, report: null },
  ]
  return { current, columns, balances }
}

function sumBalances(rows: StockpileBalance[]) {
  return rows.reduce(
    (acc, b) => ({
      received: acc.received + b.received,
      crushed: acc.crushed + b.crushedIn - b.crushedOut,
      fed: acc.fed + b.fed,
      balance: acc.balance + b.balance,
      positive: acc.positive + Math.max(0, b.balance),
      metal: acc.metal + Math.max(0, b.balance) * b.auGrade,
      adjusted: acc.adjusted + b.adjusted,
    }),
    { received: 0, crushed: 0, fed: 0, balance: 0, positive: 0, metal: 0, adjusted: 0 },
  )
}

const mono = { fontFamily: 'Geist Mono' }
const num = { ...mono, display: 'flex', justifyContent: 'flex-end' } as const

function TrioCard({ column, names }: { column: ShiftColumn; names: ReturnType<typeof stockpileNames> }) {
  const rows = buildRows(column, names)
  const { planT, factT, showFact, planGrade, grade } = summarizeColumn(column, rows, names)
  const isCurrent = column.kind === 'current'

  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        width: CARD_W,
        padding: 20,
        gap: 16,
        borderRadius: 12,
        background: C.card,
        border: `1px solid ${isCurrent ? C.primary : C.border}`,
      }}
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ fontSize: 15, fontWeight: 600 }}>{shiftKindLabel[column.kind]}</div>
          {isCurrent ? (
            <div
              style={{
                display: 'flex',
                padding: '2px 10px',
                borderRadius: 999,
                fontSize: 12,
                fontWeight: 600,
                background: C.primary,
                color: C.primaryFg,
              }}
            >
              сейчас
            </div>
          ) : null}
        </div>
        <div style={{ fontSize: 12, color: C.mutedFg }}>{formatShift(column.key)}</div>
      </div>

      <div style={{ display: 'flex', fontSize: 12 }}>
        {[
          { label: 'План, т', value: formatTons(planT), sub: null as string | null },
          {
            label: 'Факт, т',
            value: showFact ? formatTons(factT) : '—',
            sub: showFact ? (planT > 0 ? `${formatPercent((factT / planT) * 100)} плана` : 'без плана') : null,
          },
          {
            label: 'Au, г/т',
            value: formatGrade(grade),
            sub: showFact ? (planT > 0 ? `план ${formatGrade(planGrade)}` : 'без плана') : null,
          },
        ].map((item) => (
          <div key={item.label} style={{ display: 'flex', flexDirection: 'column', width: '33.3%', gap: 2 }}>
            <div style={{ color: C.mutedFg }}>{item.label}</div>
            <div style={{ ...mono, fontSize: 15, fontWeight: 600 }}>{item.value}</div>
            {item.sub ? <div style={{ ...mono, color: C.mutedFg }}>{item.sub}</div> : null}
          </div>
        ))}
      </div>

      {rows.length === 0 ? (
        <div style={{ fontSize: 12, color: C.mutedFg }}>
          {column.kind === 'next' ? 'План не задан' : 'Подачи не было'}
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column' }}>
          <div
            style={{
              display: 'flex',
              paddingBottom: 6,
              fontSize: 12,
              color: C.mutedFg,
              borderBottom: `1px solid ${C.border}`,
            }}
          >
            <div style={{ display: 'flex', flex: 1 }}>Штабель</div>
            <div style={{ display: 'flex' }}>{showFact ? 'факт / план, т' : 'план, т'}</div>
            <div style={{ display: 'flex', width: 52, justifyContent: 'flex-end' }}>{showFact ? 'вып.' : 'доля'}</div>
          </div>
          {rows.map((r, i) => {
            const pct = showFact ? (r.plan > 0 ? (r.fact / r.plan) * 100 : null) : planT > 0 ? (r.plan / planT) * 100 : null
            const done = showFact && r.plan > 0 && r.fact >= r.plan
            return (
              <div
                key={r.id}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  height: TRIO_ROW_H,
                  fontSize: 13,
                  borderTop: i === 0 ? 'none' : `1px solid ${C.border}`,
                }}
              >
                <div
                  style={{
                    display: 'block',
                    flex: 1,
                    paddingRight: 8,
                    overflow: 'hidden',
                    whiteSpace: 'nowrap',
                    textOverflow: 'ellipsis',
                  }}
                >
                  {r.name}
                </div>
                <div style={{ ...mono, display: 'flex', gap: 6, flexShrink: 0, fontSize: 12 }}>
                  {showFact ? (
                    <div style={{ display: 'flex', gap: 6 }}>
                      <span style={{ fontWeight: 600 }}>{formatTons(r.fact)}</span>
                      {r.plan > 0 ? (
                        <span style={{ color: C.mutedFg }}>{`/ ${formatTons(r.plan)}`}</span>
                      ) : (
                        <span style={{ color: C.destructive }}>вне плана</span>
                      )}
                    </div>
                  ) : (
                    <span style={{ fontWeight: 600 }}>{formatTons(r.plan)}</span>
                  )}
                </div>
                <div
                  style={{
                    ...num,
                    width: 52,
                    fontSize: 12,
                    color: done ? C.primary : C.mutedFg,
                  }}
                >
                  {pct === null ? '—' : formatPercent(pct)}
                </div>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

function BalanceRow({
  name,
  values,
  bold,
  barPct,
  muted,
}: {
  name: string
  values: { balance: number; grade: number; received: number; crushed: number; fed: number; adjusted: number }
  bold?: boolean
  barPct?: number
  muted?: boolean
}) {
  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        height: TABLE_ROW_H,
        fontSize: 14,
        borderTop: `1px solid ${C.border}`,
        fontWeight: bold ? 600 : 400,
      }}
    >
      <div
        style={{
          display: 'block',
          flex: 1,
          paddingRight: 12,
          overflow: 'hidden',
          whiteSpace: 'nowrap',
          textOverflow: 'ellipsis',
          fontWeight: bold ? 600 : 500,
        }}
      >
        {name}
      </div>
      <div style={{ ...num, width: COLS.balance, fontWeight: 600, color: values.balance < 0 ? C.destructive : C.fg }}>
        {formatTons(values.balance)}
      </div>
      <div style={{ ...num, width: COLS.grade }}>{formatGrade(values.grade)}</div>
      <div style={{ ...num, width: COLS.received, color: muted ? C.fg : tone(values.received) }}>
        {signed(values.received)}
      </div>
      <div style={{ ...num, width: COLS.crushed, color: muted ? C.fg : tone(values.crushed) }}>
        {signed(values.crushed)}
      </div>
      <div style={{ ...num, width: COLS.fed, color: muted ? C.fg : tone(values.fed, C.destructive) }}>
        {signed(-values.fed)}
      </div>
      <div style={{ ...num, width: COLS.survey, color: muted ? C.fg : tone(values.adjusted) }}>
        {signed(values.adjusted)}
      </div>
      <div style={{ display: 'flex', width: COLS.bar, paddingLeft: 16 }}>
        {barPct === undefined ? null : (
          <div style={{ display: 'flex', width: '100%', height: 8, borderRadius: 999, background: C.muted }}>
            <div
              style={{
                display: 'flex',
                width: `${Math.max(0, Math.min(100, barPct))}%`,
                height: 8,
                borderRadius: 999,
                background: C.primary,
              }}
            />
          </div>
        )}
      </div>
    </div>
  )
}

function BalanceTableImage({ balances }: { balances: StockpileBalance[] }) {
  const max = Math.max(1, ...balances.map((b) => b.balance))
  const totals = sumBalances(balances)
  const header = (label: string, width: number) => (
    <div key={label} style={{ display: 'flex', width, justifyContent: 'flex-end' }}>
      {label}
    </div>
  )

  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        padding: 24,
        borderRadius: 12,
        background: C.card,
        border: `1px solid ${C.border}`,
      }}
    >
      <div style={{ fontSize: 17, fontWeight: 600 }}>Остатки по штабелям Перевальное</div>
      <div style={{ marginTop: 6, marginBottom: 16, fontSize: 13, color: C.mutedFg }}>
        Остаток на конец смены и движение за смену, тонны. Только активные штабели.
      </div>
      <div style={{ display: 'flex', height: 36, alignItems: 'center', fontSize: 13, fontWeight: 600 }}>
        <div style={{ display: 'flex', flex: 1 }}>Штабель</div>
        {header('Остаток', COLS.balance)}
        {header('Au, г/т', COLS.grade)}
        {header('Поступление', COLS.received)}
        {header('Дробление', COLS.crushed)}
        {header('Подача', COLS.fed)}
        {header('Маркш. замер', COLS.survey)}
        <div style={{ display: 'flex', width: COLS.bar }} />
      </div>
      {balances.length === 0 ? (
        <div style={{ padding: '24px 0', fontSize: 14, color: C.mutedFg }}>Активных штабелей нет.</div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column' }}>
          {balances.map((b) => (
            <BalanceRow
              key={b.id}
              name={b.name}
              barPct={(b.balance / max) * 100}
              values={{
                balance: b.balance,
                grade: b.auGrade,
                received: b.received,
                crushed: b.crushedIn - b.crushedOut,
                fed: b.fed,
                adjusted: b.adjusted,
              }}
            />
          ))}
          <BalanceRow
            name="Итого по активным"
            bold
            muted
            values={{
              ...totals,
              grade: totals.positive > 0 ? totals.metal / totals.positive : 0,
            }}
          />
        </div>
      )}
    </div>
  )
}

export async function renderShiftReport(at = new Date()) {
  const [{ current, columns, balances: all }, fonts] = await Promise.all([loadShiftSnapshot(at), loadFonts()])
  const balances = all.filter((b) => b.isActive)
  const names = stockpileNames(all)
  const maxTrioRows = Math.max(1, ...columns.map((c) => buildRows(c, names).length))

  const trioH = 230 + maxTrioRows * TRIO_ROW_H
  const tableH = 130 + (Math.max(1, balances.length) + 1) * TABLE_ROW_H
  const height = Math.round(PAD + 64 + 24 + 32 + trioH + 24 + tableH + PAD)

  const generated = new Intl.DateTimeFormat('ru-RU', {
    timeZone: 'Asia/Vladivostok',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(at)

  const image = new ImageResponse(
    (
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          width: '100%',
          height: '100%',
          padding: PAD,
          background: C.bg,
          color: C.fg,
          fontFamily: 'Geist',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', height: 64 }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            <div style={{ fontSize: 26, fontWeight: 600 }}>Рудный склад · начало смены</div>
            <div style={{ fontSize: 15, color: C.mutedFg }}>{formatShift(current)}</div>
          </div>
          <div style={{ ...mono, fontSize: 13, color: C.mutedFg }}>{`сформировано ${generated} (Хабаровск)`}</div>
        </div>

        <div style={{ display: 'flex', marginTop: 24, height: 32, fontSize: 17, fontWeight: 600 }}>Шихта по сменам</div>
        <div style={{ display: 'flex', gap: GAP, alignItems: 'flex-start' }}>
          {columns.map((c) => (
            <TrioCard key={c.kind} column={c} names={names} />
          ))}
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', marginTop: 24 }}>
          <BalanceTableImage balances={balances} />
        </div>
      </div>
    ),
    { width: WIDTH, height, fonts },
  )

  const png = Buffer.from(await image.arrayBuffer())
  const planRows = buildRows(columns[1], names).filter((r) => r.plan > 0)
  const { planT, planGrade } = summarizeColumn(columns[1], planRows, names)
  const caption = [
    `Начало смены: ${formatShift(current)}`,
    planT > 0
      ? `План подачи: ${formatTons(planT)} т, Au ${formatGrade(planGrade)} г/т`
      : 'План подачи на смену не задан',
    ...planRows
      .sort((a, b) => b.plan - a.plan)
      .map((r) => `• ${r.name}: ${formatTons(r.plan)} т (${formatPercent((r.plan / planT) * 100)})`),
  ].join('\n')

  return { png, caption, shift: current as ShiftKey }
}
