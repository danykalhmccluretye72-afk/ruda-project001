import 'server-only'
import { pool } from '@/lib/db'
import { getShiftClosure } from '@/lib/queries'
import { listPlanSwitches, type PlanSwitchEntry } from '@/lib/plan-switch'
import { formatShift, formatShiftDate, shiftBounds, toKhvInputValue, type ShiftKey } from '@/lib/shift'
import { formatGrade, formatMetal, formatPercent, formatTons } from '@/lib/utils'

export type NarrativeTone = 'ok' | 'warn' | 'muted'
export type NarrativeLine = { text: string; tone?: NarrativeTone; indent?: boolean }
export type NarrativeSection = { title: string; lines: NarrativeLine[] }
export type NarrativeGroup = { title: string; sections: NarrativeSection[] }
export type Narrative = { title: string; groups: NarrativeGroup[] }

const isProcessing = (kind: string) => kind === 'process' || kind === 'crush_process'

const time = (at: Date) => toKhvInputValue(at).slice(11, 16)
const signed = (t: number) => `${t > 0 ? '+' : t < 0 ? '−' : ''}${formatTons(Math.abs(t))} т`
const pct = (part: number, whole: number) => (whole > 0 ? (part / whole) * 100 : 0)
const plural = (n: number, one: string, few: string, many: string) => {
  const m10 = n % 10
  const m100 = n % 100
  if (m10 === 1 && m100 !== 11) return one
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few
  return many
}

type PlanRow = { name: string; plannedT: number; auGrade: number }
type FeedRow = { kind: string; pile: string; loader: string | null; buckets: number; tons: number; metal: number }

type ShiftData = {
  key: ShiftKey
  plan: PlanRow[]
  alt: PlanRow[]
  feeds: FeedRow[]
  crushing: { target: string; source: string; buckets: number; tons: number; metal: number }[]
  crushOps: number
  receipts: { pile: string; trips: number; tons: number }[]
  adjustments: { at: Date; pile: string; deltaT: number; note: string | null }[]
  kirankan: { kind: 'receipt' | 'shipment' | 'adjustment'; pile: string; count: number; tons: number }[]
  switches: PlanSwitchEntry[]
  closure: Awaited<ReturnType<typeof getShiftClosure>>
}

async function loadPlan(table: 'shift_plans' | 'shift_plan_alts', key: ShiftKey): Promise<PlanRow[]> {
  const { rows } = await pool.query<{ name: string; planned_t: string; au_grade: string }>(
    `select s.name, p.planned_t, s.au_grade from ${table} p join stockpiles s on s.id = p.stockpile_id
     where p.shift_date = $1 and p.shift_no = $2 and p.planned_t > 0 order by p.planned_t desc`,
    [key.date, key.shift],
  )
  return rows.map((r) => ({ name: r.name, plannedT: Number(r.planned_t), auGrade: Number(r.au_grade) }))
}

async function loadShift(key: ShiftKey): Promise<ShiftData> {
  const { start, end } = shiftBounds(key)
  const [plan, alt, feeds, crushing, receipts, adjustments, kirankan, switches, closure] = await Promise.all([
    loadPlan('shift_plans', key),
    loadPlan('shift_plan_alts', key),
    pool.query<{ kind: string; pile: string; loader: string | null; buckets: string; tons: string; metal: string }>(
      `select f.feed_kind as kind, s.name as pile, coalesce(l.name, f.loader) as loader,
              sum(f.bucket_count) as buckets, sum(f.bucket_count * f.bucket_weight_t) as tons,
              sum(f.bucket_count * f.bucket_weight_t * f.au_grade) as metal
       from ore_feeds f join stockpiles s on s.id = f.stockpile_id left join loaders l on l.id = f.loader_id
       where f.shift_date = $1 and f.shift_no = $2
       group by 1, 2, 3 order by tons desc`,
      [key.date, key.shift],
    ),
    pool.query<{ target: string; source: string; buckets: string; tons: string; metal: string; ops: string }>(
      `select t.name as target, s.name as source, sum(cl.bucket_count) as buckets,
              sum(cl.bucket_count * cl.bucket_weight_t) as tons,
              sum(cl.bucket_count * cl.bucket_weight_t * cl.au_grade) as metal,
              o.id as ops
       from crushing_ops o join crushing_lines cl on cl.op_id = o.id
       join stockpiles s on s.id = cl.source_stockpile_id left join stockpiles t on t.id = o.target_stockpile_id
       where o.shift_date = $1 and o.shift_no = $2
       group by o.id, t.name, s.name order by tons desc`,
      [key.date, key.shift],
    ),
    pool.query<{ pile: string; trips: string; tons: string }>(
      `select s.name as pile, count(*) as trips, sum(r.net_weight_t) as tons
       from ore_receipts r join stockpiles s on s.id = r.stockpile_id
       where r.occurred_at >= $1 and r.occurred_at < $2 group by 1 order by tons desc`,
      [start, end],
    ),
    pool.query<{ at: Date; pile: string; delta_t: string; note: string | null }>(
      `select a.occurred_at as at, s.name as pile, a.delta_t, a.note
       from stockpile_adjustments a join stockpiles s on s.id = a.stockpile_id
       where a.occurred_at >= $1 and a.occurred_at < $2 order by a.occurred_at`,
      [start, end],
    ),
    pool.query<{ kind: 'receipt' | 'shipment' | 'adjustment'; pile: string; count: string; tons: string }>(
      `select 'receipt' as kind, s.name as pile, count(*) as count, sum(r.net_weight_t) as tons
         from kirankan_receipts r join kirankan_stockpiles s on s.id = r.stockpile_id
         where r.occurred_at >= $1 and r.occurred_at < $2 group by s.name
       union all
       select 'shipment', s.name, count(*), sum(r.net_weight_t)
         from kirankan_shipments r join kirankan_stockpiles s on s.id = r.stockpile_id
         where r.occurred_at >= $1 and r.occurred_at < $2 group by s.name
       union all
       select 'adjustment', s.name, count(*), sum(r.delta_t)
         from kirankan_adjustments r join kirankan_stockpiles s on s.id = r.stockpile_id
         where r.occurred_at >= $1 and r.occurred_at < $2 group by s.name`,
      [start, end],
    ),
    listPlanSwitches([key]),
    getShiftClosure(key),
  ])

  const crushOps = new Set(crushing.rows.map((r) => r.ops)).size
  const crushMap = new Map<string, { target: string; source: string; buckets: number; tons: number; metal: number }>()
  for (const r of crushing.rows) {
    const id = `${r.target ?? '—'}|${r.source}`
    const prev = crushMap.get(id) ?? { target: r.target ?? '—', source: r.source, buckets: 0, tons: 0, metal: 0 }
    prev.buckets += Number(r.buckets)
    prev.tons += Number(r.tons)
    prev.metal += Number(r.metal)
    crushMap.set(id, prev)
  }

  return {
    key,
    plan,
    alt,
    feeds: feeds.rows.map((r) => ({
      kind: r.kind,
      pile: r.pile,
      loader: r.loader,
      buckets: Number(r.buckets),
      tons: Number(r.tons),
      metal: Number(r.metal),
    })),
    crushing: [...crushMap.values()],
    crushOps,
    receipts: receipts.rows.map((r) => ({ pile: r.pile, trips: Number(r.trips), tons: Number(r.tons) })),
    adjustments: adjustments.rows.map((r) => ({ at: r.at, pile: r.pile, deltaT: Number(r.delta_t), note: r.note })),
    kirankan: kirankan.rows.map((r) => ({ kind: r.kind, pile: r.pile, count: Number(r.count), tons: Number(r.tons) })),
    switches,
    closure,
  }
}

function sumBy<T>(rows: T[], key: (r: T) => string, pick: (r: T) => { tons: number; metal: number; buckets: number }) {
  const map = new Map<string, { tons: number; metal: number; buckets: number }>()
  for (const r of rows) {
    const v = pick(r)
    const prev = map.get(key(r)) ?? { tons: 0, metal: 0, buckets: 0 }
    map.set(key(r), { tons: prev.tons + v.tons, metal: prev.metal + v.metal, buckets: prev.buckets + v.buckets })
  }
  return [...map.entries()].map(([name, v]) => ({ name, ...v })).sort((a, b) => b.tons - a.tons)
}

function planLines(rows: PlanRow[]): NarrativeLine[] {
  const total = rows.reduce((s, r) => s + r.plannedT, 0)
  return rows.map((r) => ({
    text: `${r.name} — ${formatTons(r.plannedT)} т (${formatPercent(pct(r.plannedT, total))}), Au ${formatGrade(r.auGrade)} г/т`,
    indent: true,
  }))
}

function planHeadline(label: string, rows: PlanRow[]) {
  const total = rows.reduce((s, r) => s + r.plannedT, 0)
  const grade = total > 0 ? rows.reduce((s, r) => s + r.plannedT * r.auGrade, 0) / total : 0
  return `${label}: ${formatTons(total)} т, плановое содержание Au ${formatGrade(grade)} г/т`
}

function shiftSections(d: ShiftData): NarrativeSection[] {
  const sections: NarrativeSection[] = []
  const process = d.feeds.filter((f) => isProcessing(f.kind))
  const fedT = process.reduce((s, f) => s + f.tons, 0)
  const fedMetal = process.reduce((s, f) => s + f.metal, 0)
  const fedBuckets = process.reduce((s, f) => s + f.buckets, 0)
  const planT = d.plan.reduce((s, r) => s + r.plannedT, 0)

  const plan: NarrativeLine[] = d.plan.length
    ? [{ text: planHeadline('Действующая шихта', d.plan) }, ...planLines(d.plan)]
    : [{ text: 'Задание шихты на смену не задано.', tone: 'warn' }]
  if (d.alt.length) plan.push({ text: planHeadline('Запасная шихта', d.alt), tone: 'muted' }, ...planLines(d.alt))
  sections.push({ title: 'План шихтовки', lines: plan })

  sections.push({
    title: 'Переключения на альтернативную шихту',
    lines: d.switches.length
      ? d.switches.flatMap((s) => [
          { text: `${time(s.at)} — ${s.userName ?? 'пользователь'} перевёл подачу на альтернативную шихту.`, tone: 'warn' as const },
          { text: `Причина: ${s.reason}`, indent: true },
          { text: `Было: ${s.fromPlan}`, indent: true, tone: 'muted' as const },
          { text: `Стало: ${s.toPlan}`, indent: true, tone: 'muted' as const },
        ])
      : [{ text: 'Переключений не было, подача шла по основной шихте.', tone: 'muted' }],
  })

  const feedLines: NarrativeLine[] = []
  if (fedT > 0) {
    feedLines.push({
      text: `Подано ${formatTons(fedT)} т (${fedBuckets} ${plural(fedBuckets, 'ковш', 'ковша', 'ковшей')}), среднее содержание Au ${formatGrade(fedMetal / fedT)} г/т, металл ${formatMetal(fedMetal)}.`,
    })
    for (const p of sumBy(process, (f) => f.pile, (f) => f)) {
      feedLines.push({
        text: `${p.name} — ${formatTons(p.tons)} т (${formatPercent(pct(p.tons, fedT))}), ${p.buckets} ${plural(p.buckets, 'ковш', 'ковша', 'ковшей')}, Au ${formatGrade(p.tons > 0 ? p.metal / p.tons : 0)} г/т`,
        indent: true,
      })
    }
    const byLoader = sumBy(process, (f) => f.loader ?? 'без погрузчика', (f) => f)
    if (byLoader.length) {
      feedLines.push({ text: `По погрузчикам: ${byLoader.map((l) => `${l.name} — ${formatTons(l.tons)} т`).join('; ')}.`, tone: 'muted' })
    }
  } else {
    feedLines.push({ text: 'Подачи в переработку не было.', tone: 'muted' })
  }
  const tonsOf = (kind: string) => d.feeds.filter((f) => f.kind === kind).reduce((s, f) => s + f.tons, 0)
  const bunkerT = tonsOf('crush_feed')
  const coneT = tonsOf('cone_out')
  const crushedT = tonsOf('crush_process')
  if (bunkerT > 0 || coneT > 0) {
    feedLines.push({ text: 'Через дробилку (пульт погрузчика):', tone: 'muted' })
    feedLines.push({ text: `Загружено в бункер дробилки со штабелей — ${formatTons(bunkerT)} т`, indent: true })
    feedLines.push({ text: `Снято с конуса дроблёной руды — ${formatTons(coneT)} т`, indent: true })
    feedLines.push({ text: `Ушло в переработку (бункер − конус) — ${formatTons(crushedT)} т, учтено в подаче выше`, indent: true })
  }
  sections.push({ title: 'Подача в переработку', lines: feedLines })

  const exec: NarrativeLine[] = []
  if (planT > 0) {
    const done = pct(fedT, planT)
    exec.push({
      text: `План ${formatTons(planT)} т, факт ${formatTons(fedT)} т — ${formatPercent(done)}. ${done >= 99.5 ? 'План исполнен.' : `План не исполнен, недодано ${formatTons(planT - fedT)} т.`}`,
      tone: done >= 99.5 ? 'ok' : 'warn',
    })
    const planGrade = d.plan.reduce((s, r) => s + r.plannedT * r.auGrade, 0) / planT
    if (fedT > 0) {
      exec.push({ text: `Содержание: план ${formatGrade(planGrade)} г/т, факт ${formatGrade(fedMetal / fedT)} г/т.`, indent: true })
    }
    const factByPile = new Map(sumBy(process, (f) => f.pile, (f) => f).map((p) => [p.name, p.tons]))
    for (const r of d.plan) {
      const fact = factByPile.get(r.name) ?? 0
      factByPile.delete(r.name)
      exec.push({
        text: `${r.name}: план ${formatTons(r.plannedT)} т, факт ${formatTons(fact)} т (${signed(fact - r.plannedT)})`,
        indent: true,
        tone: Math.abs(fact - r.plannedT) > r.plannedT * 0.05 ? 'warn' : undefined,
      })
    }
    for (const [name, tons] of factByPile) {
      exec.push({ text: `${name}: вне задания подано ${formatTons(tons)} т`, indent: true, tone: 'warn' })
    }
  } else {
    exec.push({ text: 'Плана не было — исполнение не оценивается.', tone: 'muted' })
  }
  sections.push({ title: 'Исполнение плана', lines: exec })

  if (d.crushing.length) {
    const t = d.crushing.reduce((s, c) => s + c.tons, 0)
    sections.push({
      title: 'Дробление',
      lines: [
        { text: `${d.crushOps} ${plural(d.crushOps, 'операция', 'операции', 'операций')}, раздроблено ${formatTons(t)} т.` },
        ...d.crushing.map((c) => ({
          text: `${c.source} → ${c.target}: ${formatTons(c.tons)} т, ${c.buckets} ${plural(c.buckets, 'ковш', 'ковша', 'ковшей')}, Au ${formatGrade(c.tons > 0 ? c.metal / c.tons : 0)} г/т`,
          indent: true,
        })),
      ],
    })
  }

  const recT = d.receipts.reduce((s, r) => s + r.tons, 0)
  const recTrips = d.receipts.reduce((s, r) => s + r.trips, 0)
  sections.push({
    title: 'Приёмка руды',
    lines: d.receipts.length
      ? [
          { text: `Принято ${formatTons(recT)} т, ${recTrips} ${plural(recTrips, 'рейс', 'рейса', 'рейсов')}.` },
          ...d.receipts.map((r) => ({ text: `${r.pile} — ${formatTons(r.tons)} т, ${r.trips} ${plural(r.trips, 'рейс', 'рейса', 'рейсов')}`, indent: true })),
        ]
      : [{ text: 'Руда не поступала.', tone: 'muted' }],
  })

  sections.push({
    title: 'Корректировки остатков',
    lines: d.adjustments.length
      ? d.adjustments.map((a) => ({
          text: `${time(a.at)} — ${a.pile}: ${signed(a.deltaT)}${a.note ? `. ${a.note}` : ''}`,
          tone: 'warn' as const,
        }))
      : [{ text: 'Корректировок не было.', tone: 'muted' }],
  })

  const c = d.closure
  sections.push({
    title: 'Закрытие смены',
    lines: c
      ? [
          { text: `Смена закрыта (${formatShiftDate(toKhvInputValue(c.updatedAt).slice(0, 10))} ${time(c.updatedAt)}).`, tone: 'ok' },
          {
            text: `По весам ${formatTons(c.scaleT)} т, по ковшам ${formatTons(c.fedT)} т, расхождение ${signed(c.scaleT - c.fedT)} (${formatPercent(pct(c.scaleT - c.fedT, c.fedT))}).`,
            indent: true,
          },
          ...c.lines
            .filter((l) => l.deltaT !== 0)
            .map((l) => ({ text: `Поправка по штабелю ${l.stockpileName}: ${signed(l.deltaT)}`, indent: true })),
          ...(c.targetStockpileName ? [{ text: `Разница отнесена на ${c.targetStockpileName}.`, indent: true }] : []),
          ...(c.note ? [{ text: `Примечание: ${c.note}`, indent: true, tone: 'muted' as const }] : []),
        ]
      : [{ text: 'Смена не закрыта — данные весов не внесены.', tone: 'warn' }],
  })

  if (d.kirankan.length) {
    const label = { receipt: 'Принято', shipment: 'Отгружено', adjustment: 'Корректировка' } as const
    sections.push({
      title: 'Киранкан',
      lines: d.kirankan.map((k) => ({
        text: `${label[k.kind]} · ${k.pile}: ${k.kind === 'adjustment' ? signed(k.tons) : `${formatTons(k.tons)} т`}, ${k.count} ${plural(k.count, 'запись', 'записи', 'записей')}`,
      })),
    })
  }
  return sections
}

export async function buildShiftNarrative(key: ShiftKey): Promise<Narrative> {
  const data = await loadShift(key)
  return { title: `Сводка смены · ${formatShift(key)}`, groups: [{ title: formatShift(key), sections: shiftSections(data) }] }
}

export async function buildDayNarrative(date: string): Promise<Narrative> {
  const shifts = await Promise.all([loadShift({ date, shift: 1 }), loadShift({ date, shift: 2 })])
  const fed = shifts.flatMap((s) => s.feeds.filter((f) => isProcessing(f.kind)))
  const fedT = fed.reduce((s, f) => s + f.tons, 0)
  const fedMetal = fed.reduce((s, f) => s + f.metal, 0)
  const planT = shifts.reduce((s, d) => s + d.plan.reduce((a, r) => a + r.plannedT, 0), 0)
  const recT = shifts.reduce((s, d) => s + d.receipts.reduce((a, r) => a + r.tons, 0), 0)
  const crushT = shifts.reduce((s, d) => s + d.crushing.reduce((a, r) => a + r.tons, 0), 0)
  const switches = shifts.reduce((s, d) => s + d.switches.length, 0)
  const adjustments = shifts.flatMap((d) => d.adjustments)
  const closed = shifts.filter((d) => d.closure).length

  const total: NarrativeLine[] = [
    planT > 0
      ? {
          text: `План ${formatTons(planT)} т, подано ${formatTons(fedT)} т — ${formatPercent(pct(fedT, planT))}.`,
          tone: pct(fedT, planT) >= 99.5 ? 'ok' : 'warn',
        }
      : { text: `Подано ${formatTons(fedT)} т, плана не было.` },
    ...(fedT > 0 ? [{ text: `Среднее содержание Au ${formatGrade(fedMetal / fedT)} г/т, металл ${formatMetal(fedMetal)}.`, indent: true }] : []),
    ...sumBy(fed, (f) => f.pile, (f) => f).map((p) => ({
      text: `${p.name} — ${formatTons(p.tons)} т (${formatPercent(pct(p.tons, fedT))}), Au ${formatGrade(p.tons > 0 ? p.metal / p.tons : 0)} г/т`,
      indent: true,
    })),
    { text: `Принято руды: ${formatTons(recT)} т.` },
    ...(crushT > 0 ? [{ text: `Раздроблено: ${formatTons(crushT)} т.` }] : []),
    {
      text: switches ? `Переключений на альтернативную шихту: ${switches}.` : 'Переключений на альтернативную шихту не было.',
      tone: switches ? 'warn' : 'muted',
    },
    {
      text: adjustments.length
        ? `Корректировок: ${adjustments.length}, суммарно ${signed(adjustments.reduce((s, a) => s + a.deltaT, 0))}.`
        : 'Корректировок не было.',
      tone: adjustments.length ? 'warn' : 'muted',
    },
    { text: `Закрыто смен: ${closed} из 2.`, tone: closed === 2 ? 'ok' : 'warn' },
  ]

  return {
    title: `Сводка суток · ${formatShiftDate(date)}`,
    groups: [
      { title: 'Итого за сутки', sections: [{ title: 'Итоги', lines: total }] },
      ...shifts.map((d) => ({ title: formatShift(d.key), sections: shiftSections(d) })),
    ],
  }
}
