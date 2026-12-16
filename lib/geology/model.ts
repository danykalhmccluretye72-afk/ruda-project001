export type GeoIconName =
  | 'block'
  | 'gold'
  | 'silver'
  | 'ore'
  | 'pickaxe'
  | 'blast'
  | 'truck'
  | 'warehouse'
  | 'plant'
  | 'sack'
  | 'flask'
  | 'check'
  | 'clock'
  | 'minus'
  | 'strata'
  | 'scale'

export const STAGE_IDS = [1, 2, 3, 4, 5, 6, 7] as const
export type StageId = (typeof STAGE_IDS)[number]

export function isStageId(value: number): value is StageId {
  return (STAGE_IDS as readonly number[]).includes(value)
}

export type StageMeta = {
  id: StageId
  title: string
  short: string
  icon: GeoIconName
  kind: 'project' | 'fact'
}

export const STAGES: StageMeta[] = [
  { id: 1, title: 'Геологические данные по RC (проект)', short: 'RC', icon: 'pickaxe', kind: 'project' },
  { id: 2, title: 'Товарная руда (проект)', short: 'Товарная руда', icon: 'ore', kind: 'project' },
  { id: 3, title: 'Данные по шламу БВР', short: 'Шлам БВР', icon: 'blast', kind: 'fact' },
  { id: 4, title: 'Фактические показатели отбойки РТ', short: 'Отбойка РТ', icon: 'truck', kind: 'fact' },
  {
    id: 5,
    title: 'Горстевое опробование / рудный склад (принятой к отгрузке)',
    short: 'Рудный склад',
    icon: 'warehouse',
    kind: 'fact',
  },
  { id: 6, title: 'МОФ — переопробование автосамосвалов', short: 'МОФ авто', icon: 'truck', kind: 'fact' },
  { id: 7, title: 'МОФ — переопробование рудных складов', short: 'МОФ склады', icon: 'plant', kind: 'fact' },
]

export function stageMeta(id: StageId) {
  return STAGES.find((s) => s.id === id)!
}

/**
 * Вес этапа в общей готовности блока. Пока все этапы равнозначны;
 * если методика предприятия задаст другие веса — меняются только эти значения.
 */
export const STAGE_WEIGHTS: Record<StageId, number> = { 1: 1, 2: 1, 3: 1, 4: 1, 5: 1, 6: 1, 7: 1 }

/** Проектное значение берётся с товарной руды, а если её нет — с RC. */
export const PROJECT_REFERENCE_STAGES: StageId[] = [2, 1]
/** Итоговый факт — последний заполненный фактический этап цепочки. */
export const FACT_STAGES: StageId[] = [3, 4, 5, 6, 7]

/**
 * Допустимое отклонение от проекта, %. null — допуск не задан:
 * значения утверждает методика предприятия, придумывать их нельзя.
 */
export const GRADE_TOLERANCE_PCT: Record<GradeMetal, number | null> = { au: null, ag: null }

export const STAGE_STATUSES = ['empty', 'in_progress', 'ready', 'attention'] as const
export type StageStatus = (typeof STAGE_STATUSES)[number]

export const STAGE_STATUS_LABELS: Record<StageStatus, string> = {
  empty: 'Не заполнено',
  in_progress: 'В работе',
  ready: 'Готово',
  attention: 'Требует внимания',
}

export function isStageStatus(value: unknown): value is StageStatus {
  return typeof value === 'string' && (STAGE_STATUSES as readonly string[]).includes(value)
}

export type StageRecord = {
  stage: StageId
  status: StageStatus
  au: number | null
  ag: number | null
  tonnage: number | null
  samples: number | null
  responsible: string | null
  measuredOn: string | null
  source: string | null
  comment: string | null
  updatedAt: string
  updatedBy: string | null
}

export type Block = {
  id: number
  code: string
  area: string
  periodFrom: string | null
  periodTo: string | null
  createdAt: string
  createdBy: string | null
  confirmedAt: string | null
  confirmedBy: string | null
  records: StageRecord[]
}

export const BLOCK_STATUSES = ['confirmed', 'ready', 'in_progress', 'attention', 'empty'] as const
export type BlockStatus = (typeof BLOCK_STATUSES)[number]

export const BLOCK_STATUS_LABELS: Record<BlockStatus, string> = {
  confirmed: 'Подтверждён',
  ready: 'Готов к подтверждению',
  in_progress: 'В работе',
  attention: 'Требует внимания',
  empty: 'Не заполнено',
}

export function isBlockStatus(value: unknown): value is BlockStatus {
  return typeof value === 'string' && (BLOCK_STATUSES as readonly string[]).includes(value)
}

export type GradeMetal = 'au' | 'ag'
export type Measure = GradeMetal | 'tonnage'

export function recordFor(records: StageRecord[], stage: StageId) {
  return records.find((r) => r.stage === stage)
}

export function stageStatus(records: StageRecord[], stage: StageId): StageStatus {
  return recordFor(records, stage)?.status ?? 'empty'
}

/** Значение этапа; у незаполненного этапа значений нет. */
export function stageValue(records: StageRecord[], stage: StageId, measure: Measure) {
  const r = recordFor(records, stage)
  if (!r || r.status === 'empty') return null
  return r[measure]
}

export function readiness(records: StageRecord[]) {
  const counts: Record<StageStatus, number> = { empty: 0, in_progress: 0, ready: 0, attention: 0 }
  let total = 0
  let done = 0
  for (const s of STAGES) {
    const st = stageStatus(records, s.id)
    counts[st] += 1
    total += STAGE_WEIGHTS[s.id]
    if (st === 'ready') done += STAGE_WEIGHTS[s.id]
  }
  return { counts, percent: total > 0 ? (done / total) * 100 : 0 }
}

export function blockStatus(records: StageRecord[], confirmedAt: string | null): BlockStatus {
  if (confirmedAt) return 'confirmed'
  const statuses = STAGES.map((s) => stageStatus(records, s.id))
  if (statuses.includes('attention')) return 'attention'
  if (statuses.every((s) => s === 'ready')) return 'ready'
  if (statuses.every((s) => s === 'empty')) return 'empty'
  return 'in_progress'
}

/** Этапы, которые мешают подтвердить блок. */
export function confirmBlockers(records: StageRecord[]) {
  return STAGES.filter((s) => stageStatus(records, s.id) !== 'ready')
}

export function projectValue(records: StageRecord[], measure: Measure) {
  for (const id of PROJECT_REFERENCE_STAGES) {
    const value = stageValue(records, id, measure)
    if (value != null) return { stage: id, value }
  }
  return null
}

export function finalFact(records: StageRecord[], measure: Measure) {
  for (const id of [...FACT_STAGES].reverse()) {
    const value = stageValue(records, id, measure)
    if (value != null) return { stage: id, value }
  }
  return null
}

export function deviation(fact: number | null | undefined, project: number | null | undefined) {
  if (fact == null || project == null) return null
  const abs = fact - project
  return { abs, pct: project === 0 ? null : (abs / project) * 100 }
}

/** Металл, т: тоннаж (т) × содержание (г/т) / 10⁶. */
export function metalTonnes(tonnage: number | null | undefined, grade: number | null | undefined) {
  if (tonnage == null || grade == null) return null
  return (tonnage * grade) / 1_000_000
}

export type BlockSummary = {
  id: number
  code: string
  area: string
  periodFrom: string | null
  periodTo: string | null
  status: BlockStatus
  readinessPct: number
  auDev: number | null
  agDev: number | null
  responsible: string | null
  updatedAt: string
}

export function summarizeBlock(block: Block): BlockSummary {
  const latest = [...block.records].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0]
  const times = [block.createdAt, block.confirmedAt, latest?.updatedAt].filter((t): t is string => Boolean(t))
  return {
    id: block.id,
    code: block.code,
    area: block.area,
    periodFrom: block.periodFrom,
    periodTo: block.periodTo,
    status: blockStatus(block.records, block.confirmedAt),
    readinessPct: readiness(block.records).percent,
    auDev: deviation(finalFact(block.records, 'au')?.value, projectValue(block.records, 'au')?.value)?.abs ?? null,
    agDev: deviation(finalFact(block.records, 'ag')?.value, projectValue(block.records, 'ag')?.value)?.abs ?? null,
    responsible: latest?.responsible ?? block.createdBy,
    updatedAt: times.sort().at(-1)!,
  }
}

export type RegistryFilters = { q: string; status: BlockStatus | 'all'; area: string }
export const SORT_KEYS = ['code', 'area', 'status', 'readinessPct', 'auDev', 'agDev', 'responsible', 'updatedAt'] as const
export type SortKey = (typeof SORT_KEYS)[number]
export type SortDir = 'asc' | 'desc'

export function isSortKey(value: unknown): value is SortKey {
  return typeof value === 'string' && (SORT_KEYS as readonly string[]).includes(value)
}

export function filterBlocks(rows: BlockSummary[], f: RegistryFilters) {
  const q = f.q.trim().toLowerCase()
  return rows.filter(
    (r) =>
      (!q || r.code.toLowerCase().includes(q)) &&
      (f.status === 'all' || r.status === f.status) &&
      (f.area === 'all' || r.area === f.area),
  )
}

export function sortBlocks(rows: BlockSummary[], key: SortKey, dir: SortDir) {
  const sign = dir === 'asc' ? 1 : -1
  return [...rows].sort((a, b) => {
    const x = key === 'status' ? BLOCK_STATUSES.indexOf(a.status) : a[key]
    const y = key === 'status' ? BLOCK_STATUSES.indexOf(b.status) : b[key]
    if (x == null && y == null) return 0
    if (x == null) return 1
    if (y == null) return -1
    if (typeof x === 'number' && typeof y === 'number') return (x - y) * sign
    return String(x).localeCompare(String(y), 'ru', { numeric: true }) * sign
  })
}

/** Пересекается ли период блока с выбранным; блоки без периода показываются всегда. */
export function overlapsPeriod(block: Pick<Block, 'periodFrom' | 'periodTo'>, from: string | null, to: string | null) {
  if (from && block.periodTo && block.periodTo < from) return false
  if (to && block.periodFrom && block.periodFrom > to) return false
  return true
}

const METAL_LABEL: Record<GradeMetal, string> = { au: 'Au', ag: 'Ag' }

export type Insight = { tone: 'neutral' | 'down' | 'up' | 'todo' | 'ok'; text: string }

/** Выводы строятся только по этапам со статусом «Готово». */
export function buildInsights(records: StageRecord[]): Insight[] {
  const confirmed = records.filter((r) => r.status === 'ready')
  const out: Insight[] = []

  for (const metal of ['au', 'ag'] as const) {
    const digits = metal === 'au' ? 2 : 1
    const project = projectValue(confirmed, metal)
    const fact = finalFact(confirmed, metal)
    const dev = deviation(fact?.value, project?.value)
    if (project && fact && dev) {
      const pct = dev.pct
      const rounded = Number(dev.abs.toFixed(digits))
      if (rounded === 0) {
        out.push({
          tone: 'ok',
          text: `Итоговое содержание ${METAL_LABEL[metal]} (${stageMeta(fact.stage).short}) совпадает с проектом (${stageMeta(project.stage).short}).`,
        })
      } else {
        out.push({
          tone: rounded < 0 ? 'down' : 'up',
          text: `Итоговое содержание ${METAL_LABEL[metal]} (${stageMeta(fact.stage).short}) ${rounded < 0 ? 'ниже' : 'выше'} проектного на ${formatNumber(Math.abs(dev.abs), digits)} г/т${pct == null ? '' : ` (${formatNumber(Math.abs(pct), 1)}%)`}.`,
        })
      }
    }

    const chain = STAGES.map((s) => ({ s, v: stageValue(confirmed, s.id, metal) })).filter(
      (p): p is { s: StageMeta; v: number } => p.v != null,
    )
    let worst: { from: StageMeta; to: StageMeta; delta: number } | null = null
    for (let i = 1; i < chain.length; i++) {
      const delta = chain[i].v - chain[i - 1].v
      if (delta < 0 && (!worst || delta < worst.delta)) worst = { from: chain[i - 1].s, to: chain[i].s, delta }
    }
    if (worst && Number(worst.delta.toFixed(digits)) !== 0) {
      out.push({
        tone: 'down',
        text: `Наибольшее снижение ${METAL_LABEL[metal]} наблюдается на переходе «${worst.from.short}» → «${worst.to.short}»: −${formatNumber(-worst.delta, digits)} г/т.`,
      })
    }
  }

  const pending = STAGES.filter((s) => stageStatus(records, s.id) !== 'ready')
  const attention = STAGES.filter((s) => stageStatus(records, s.id) === 'attention')
  if (attention.length) {
    out.push({ tone: 'todo', text: `Требуют проверки: ${attention.map((s) => `п.${s.id} «${s.short}»`).join(', ')}.` })
  }
  if (pending.length) {
    out.push({
      tone: 'todo',
      text: `Для подтверждения блока завершите этапы: ${pending.map((s) => `п.${s.id}`).join(', ')}.`,
    })
  } else {
    out.push({ tone: 'ok', text: 'Все этапы цепочки готовы — блок можно подтвердить.' })
  }
  return out
}

const numberFormatters = new Map<number, Intl.NumberFormat>()
export function formatNumber(value: number, digits: number) {
  let f = numberFormatters.get(digits)
  if (!f) {
    f = new Intl.NumberFormat('ru-RU', { minimumFractionDigits: digits, maximumFractionDigits: digits })
    numberFormatters.set(digits, f)
  }
  const rounded = Math.round(value * 10 ** digits) / 10 ** digits
  return f.format(rounded === 0 ? 0 : rounded)
}

export function formatSigned(value: number, digits: number) {
  const rounded = Math.round(value * 10 ** digits) / 10 ** digits
  if (rounded > 0) return `+${formatNumber(rounded, digits)}`
  if (rounded < 0) return `−${formatNumber(-rounded, digits)}`
  return formatNumber(0, digits)
}

export const GRADE_DIGITS: Record<GradeMetal, number> = { au: 2, ag: 1 }

const dateTimeFormatter = new Intl.DateTimeFormat('ru-RU', {
  timeZone: 'Asia/Vladivostok',
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
})

export function formatDateTime(iso: string) {
  return dateTimeFormatter.format(new Date(iso))
}

export function formatDate(value: string | null) {
  if (!value) return '—'
  const [y, m, d] = value.slice(0, 10).split('-')
  return `${d}.${m}.${y}`
}
