import 'server-only'
import { and, asc, desc, eq, gte, inArray, lt, sql } from 'drizzle-orm'
import { db } from './db'
import {
  crushingLines,
  crushingOps,
  crushingPlans,
  crushingPlanTargets,
  kirankanAdjustments,
  kirankanReceipts,
  kirankanShipments,
  kirankanStockpiles,
  loaders,
  oreFeeds,
  oreReceipts,
  shiftClosureLines,
  shiftClosures,
  shiftPlans,
  stockpileAdjustments,
  stockpiles,
} from './db/schema'
import { shiftBounds, type ShiftKey, type ShiftNo } from './shift'
import { parseBucketMode, type LoaderBucket } from './bucket'
import { processingFeed } from './feed-kinds'

export type Stockpile = {
  id: number
  name: string
  initialTonnage: number
  auGrade: number
  bulkDensity: number | null
  bucketWeightT: number | null
  isActive: boolean
  isHistorical: boolean
  createdAt: Date
}

/** По умолчанию исторические штабели исключены — они видны только во вкладке «Исторические данные». */
export async function getStockpiles(
  options: { activeOnly?: boolean; includeHistorical?: boolean; historicalOnly?: boolean } = {},
): Promise<Stockpile[]> {
  const historyFilter = options.historicalOnly
    ? eq(stockpiles.isHistorical, true)
    : options.includeHistorical
      ? undefined
      : eq(stockpiles.isHistorical, false)
  const rows = await db
    .select()
    .from(stockpiles)
    .where(and(options.activeOnly ? eq(stockpiles.isActive, true) : undefined, historyFilter))
    .orderBy(asc(stockpiles.name))
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    initialTonnage: Number(r.initialTonnage),
    auGrade: Number(r.auGrade),
    bulkDensity: r.bulkDensity == null ? null : Number(r.bulkDensity),
    bucketWeightT: r.bucketWeightT == null ? null : Number(r.bucketWeightT),
    isActive: r.isActive,
    isHistorical: r.isHistorical,
    createdAt: r.createdAt,
  }))
}

export type Loader = LoaderBucket & { id: number; name: string; isActive: boolean }

export function toLoader(r: typeof loaders.$inferSelect): Loader {
  return {
    id: r.id,
    name: r.name,
    bucketMode: parseBucketMode(r.bucketMode),
    bucketWeightT: Number(r.bucketWeightT),
    bucketVolumeM3: r.bucketVolumeM3 == null ? null : Number(r.bucketVolumeM3),
    isActive: r.isActive,
  }
}

export async function getLoaders(options: { activeOnly?: boolean } = {}): Promise<Loader[]> {
  const rows = await db
    .select()
    .from(loaders)
    .where(options.activeOnly ? eq(loaders.isActive, true) : undefined)
    .orderBy(asc(loaders.name))
  return rows.map(toLoader)
}

export type StockpileBalance = Stockpile & {
  received: number
  fed: number
  crushedIn: number
  crushedOut: number
  /** Маркшейдерские уточнения: + излишек, − недостача */
  adjusted: number
  balance: number
}

export const crushLineWeight = sql`coalesce(${crushingLines.bucketWeightT}, ${crushingOps.bucketWeightT})`
const crushLineTonnage = sql<string>`coalesce(sum(${crushingLines.bucketCount} * ${crushLineWeight}), 0)`

/** Остатки по штабелям. `until` — учитывать только движения строго раньше этого момента. */
export async function getBalances(
  until?: Date,
  options: { includeHistorical?: boolean; historicalOnly?: boolean } = {},
): Promise<StockpileBalance[]> {
  const [piles, receiptTotals, feedTotals, crushInTotals, crushOutTotals, closureTotals, adjustTotals] = await Promise.all([
    getStockpiles(options),
    db
      .select({ stockpileId: oreReceipts.stockpileId, total: sql<string>`coalesce(sum(${oreReceipts.netWeightT}), 0)` })
      .from(oreReceipts)
      .where(until ? lt(oreReceipts.occurredAt, until) : undefined)
      .groupBy(oreReceipts.stockpileId),
    db
      .select({
        stockpileId: oreFeeds.stockpileId,
        total: sql<string>`coalesce(sum(${oreFeeds.bucketCount} * ${oreFeeds.bucketWeightT}), 0)`,
      })
      .from(oreFeeds)
      .where(and(processingFeed, until ? lt(oreFeeds.occurredAt, until) : undefined))
      .groupBy(oreFeeds.stockpileId),
    db
      .select({ stockpileId: crushingOps.targetStockpileId, total: crushLineTonnage })
      .from(crushingLines)
      .innerJoin(crushingOps, eq(crushingOps.id, crushingLines.opId))
      .where(until ? lt(crushingOps.occurredAt, until) : undefined)
      .groupBy(crushingOps.targetStockpileId),
    db
      .select({ stockpileId: crushingLines.sourceStockpileId, total: crushLineTonnage })
      .from(crushingLines)
      .innerJoin(crushingOps, eq(crushingOps.id, crushingLines.opId))
      .where(until ? lt(crushingOps.occurredAt, until) : undefined)
      .groupBy(crushingLines.sourceStockpileId),
    db
      .select({
        stockpileId: shiftClosureLines.stockpileId,
        total: sql<string>`coalesce(sum(${shiftClosureLines.deltaT}), 0)`,
      })
      .from(shiftClosureLines)
      .innerJoin(shiftClosures, eq(shiftClosures.id, shiftClosureLines.closureId))
      .where(until ? lt(shiftClosures.occurredAt, until) : undefined)
      .groupBy(shiftClosureLines.stockpileId),
    db
      .select({
        stockpileId: stockpileAdjustments.stockpileId,
        total: sql<string>`coalesce(sum(${stockpileAdjustments.deltaT}), 0)`,
      })
      .from(stockpileAdjustments)
      .where(until ? lt(stockpileAdjustments.occurredAt, until) : undefined)
      .groupBy(stockpileAdjustments.stockpileId),
  ])

  const toMap = (rows: { stockpileId: number; total: string }[]) =>
    new Map(rows.map((r) => [r.stockpileId, Number(r.total)]))
  const receivedMap = toMap(receiptTotals)
  const fedMap = toMap(feedTotals)
  // Корректировки закрытия смены входят в «подано»: досписание увеличивает, возврат излишка уменьшает.
  for (const [id, delta] of toMap(closureTotals)) fedMap.set(id, (fedMap.get(id) ?? 0) + delta)
  const inMap = toMap(crushInTotals)
  const outMap = toMap(crushOutTotals)
  const adjMap = toMap(adjustTotals)

  return piles.map((p) => {
    const received = receivedMap.get(p.id) ?? 0
    const fed = fedMap.get(p.id) ?? 0
    const crushedIn = inMap.get(p.id) ?? 0
    const crushedOut = outMap.get(p.id) ?? 0
    const adjusted = adjMap.get(p.id) ?? 0
    // Начальный остаток действует с момента заведения штабеля, а не задним числом.
    const initial = !until || p.createdAt < until ? p.initialTonnage : 0
    return {
      ...p,
      received,
      fed,
      crushedIn,
      crushedOut,
      adjusted,
      balance: initial + received + crushedIn - fed - crushedOut + adjusted,
    }
  })
}

export type ShiftBalanceRow = {
  id: number
  name: string
  isActive: boolean
  isHistorical: boolean
  auGrade: number
  opening: number
  received: number
  crushedIn: number
  crushedOut: number
  fed: number
  /** Маркшейдерская корректировка за период — отдельно, не входит в поступление и подачу */
  adjusted: number
  closing: number
}

/** Остаток на начало и конец смены и движение за смену. */
export async function getShiftBalanceReport(key: ShiftKey): Promise<ShiftBalanceRow[]> {
  const { start, end } = shiftBounds(key)
  return getPeriodBalanceReport(start, end)
}

/** Остатки на начало смены 1 и конец смены 2 и движение за сутки. */
export async function getDailyBalanceReport(
  date: string,
  options: { includeHistorical?: boolean } = {},
): Promise<ShiftBalanceRow[]> {
  const { start } = shiftBounds({ date, shift: 1 })
  const { end } = shiftBounds({ date, shift: 2 })
  return getPeriodBalanceReport(start, end, options)
}

/** Остатки на начало/конец произвольного периода [start, end) с движением за период. */
export async function getPeriodBalanceReport(
  start: Date,
  end: Date,
  options: { includeHistorical?: boolean } = {},
): Promise<ShiftBalanceRow[]> {
  // По умолчанию исторические штабели исключены; отчёты включают их только по явной опции.
  const [opening, closing] = await Promise.all([getBalances(start, options), getBalances(end, options)])
  const openMap = new Map(opening.map((b) => [b.id, b]))
  return closing.map((c) => {
    const o = openMap.get(c.id)
    return {
      id: c.id,
      name: c.name,
      isActive: c.isActive,
      isHistorical: c.isHistorical,
      auGrade: c.auGrade,
      opening: o?.balance ?? c.initialTonnage,
      received: c.received - (o?.received ?? 0),
      crushedIn: c.crushedIn - (o?.crushedIn ?? 0),
      crushedOut: c.crushedOut - (o?.crushedOut ?? 0),
      fed: c.fed - (o?.fed ?? 0),
      adjusted: c.adjusted - (o?.adjusted ?? 0),
      closing: c.balance,
    }
  })
}

export async function getRecentCrushing(limit = 50) {
  const ops = await db
    .select({
      id: crushingOps.id,
      occurredAt: crushingOps.occurredAt,
      shiftDate: crushingOps.shiftDate,
      shiftNo: crushingOps.shiftNo,
      targetName: stockpiles.name,
      loaderName: sql<string | null>`coalesce(${loaders.name}, ${crushingOps.loader})`,
      bucketWeightT: crushingOps.bucketWeightT,
      note: crushingOps.note,
    })
    .from(crushingOps)
    .leftJoin(stockpiles, eq(stockpiles.id, crushingOps.targetStockpileId))
    .leftJoin(loaders, eq(loaders.id, crushingOps.loaderId))
    .orderBy(desc(crushingOps.occurredAt), desc(crushingOps.id))
    .limit(limit)
  if (ops.length === 0) return []

  const lines = await db
    .select({
      opId: crushingLines.opId,
      sourceName: stockpiles.name,
      bucketCount: crushingLines.bucketCount,
      bucketWeightT: crushingLines.bucketWeightT,
      auGrade: crushingLines.auGrade,
    })
    .from(crushingLines)
    .leftJoin(stockpiles, eq(stockpiles.id, crushingLines.sourceStockpileId))
    .where(inArray(crushingLines.opId, ops.map((o) => o.id)))
    .orderBy(asc(crushingLines.id))

  return ops.map((op) => {
    const bucketWeightT = Number(op.bucketWeightT)
    const sources = lines
      .filter((l) => l.opId === op.id)
      .map((l) => ({
        name: l.sourceName ?? '—',
        buckets: l.bucketCount,
        bucketWeightT: l.bucketWeightT == null ? bucketWeightT : Number(l.bucketWeightT),
        tonnage: l.bucketCount * (l.bucketWeightT == null ? bucketWeightT : Number(l.bucketWeightT)),
        auGrade: Number(l.auGrade),
      }))
    const tonnage = sources.reduce((s, l) => s + l.tonnage, 0)
    const metal = sources.reduce((s, l) => s + l.tonnage * l.auGrade, 0)
    return {
      id: op.id,
      occurredAt: op.occurredAt.toISOString(),
      shiftNo: op.shiftNo,
      targetName: op.targetName ?? '—',
      loaderName: op.loaderName,
      bucketWeightT,
      note: op.note,
      sources,
      buckets: sources.reduce((s, l) => s + l.buckets, 0),
      tonnage,
      grade: tonnage > 0 ? metal / tonnage : 0,
    }
  })
}

export type BlendLine = {
  stockpileId: number
  stockpileName: string
  tonnage: number
  buckets: number
  metalG: number
}

export type ShiftFeedReport = {
  tonnage: number
  buckets: number
  metalG: number
  grade: number
  byStockpile: BlendLine[]
  byLoader: { loaderName: string; tonnage: number; buckets: number }[]
}

const tonnageExpr = sql<string>`coalesce(sum(${oreFeeds.bucketCount} * ${oreFeeds.bucketWeightT}), 0)`
const bucketsExpr = sql<string>`coalesce(sum(${oreFeeds.bucketCount}), 0)`
const metalExpr = sql<string>`coalesce(sum(${oreFeeds.bucketCount} * ${oreFeeds.bucketWeightT} * ${oreFeeds.auGrade}), 0)`

export async function getShiftFeedReport(key: ShiftKey): Promise<ShiftFeedReport> {
  const where = and(processingFeed, eq(oreFeeds.shiftDate, key.date), eq(oreFeeds.shiftNo, key.shift))
  const [byPile, byLoader] = await Promise.all([
    db
      .select({
        stockpileId: oreFeeds.stockpileId,
        stockpileName: stockpiles.name,
        tonnage: tonnageExpr,
        buckets: bucketsExpr,
        metal: metalExpr,
      })
      .from(oreFeeds)
      .leftJoin(stockpiles, eq(stockpiles.id, oreFeeds.stockpileId))
      .where(where)
      .groupBy(oreFeeds.stockpileId, stockpiles.name)
      .orderBy(asc(stockpiles.name)),
    db
      .select({
        loaderName: sql<string>`coalesce(${loaders.name}, ${oreFeeds.loader}, 'Не указан')`,
        tonnage: tonnageExpr,
        buckets: bucketsExpr,
      })
      .from(oreFeeds)
      .leftJoin(loaders, eq(loaders.id, oreFeeds.loaderId))
      .where(where)
      .groupBy(sql`1`),
  ])

  const lines: BlendLine[] = byPile.map((r) => ({
    stockpileId: r.stockpileId,
    stockpileName: r.stockpileName ?? '—',
    tonnage: Number(r.tonnage),
    buckets: Number(r.buckets),
    metalG: Number(r.metal),
  }))
  const tonnage = lines.reduce((s, l) => s + l.tonnage, 0)
  const metalG = lines.reduce((s, l) => s + l.metalG, 0)

  return {
    tonnage,
    buckets: lines.reduce((s, l) => s + l.buckets, 0),
    metalG,
    grade: tonnage > 0 ? metalG / tonnage : 0,
    byStockpile: lines,
    byLoader: byLoader.map((r) => ({ loaderName: r.loaderName, tonnage: Number(r.tonnage), buckets: Number(r.buckets) })),
  }
}

export type ShiftSummaryRow = {
  date: string
  shift: ShiftNo
  tonnage: number
  buckets: number
  grade: number
  metalG: number
  plannedT: number
}

export async function getShiftHistory(limit = 14): Promise<ShiftSummaryRow[]> {
  const [fact, plan] = await Promise.all([
    db
      .select({
        date: oreFeeds.shiftDate,
        shift: oreFeeds.shiftNo,
        tonnage: tonnageExpr,
        buckets: bucketsExpr,
        metal: metalExpr,
      })
      .from(oreFeeds)
      .where(and(processingFeed, sql`${oreFeeds.shiftDate} is not null`))
      .groupBy(oreFeeds.shiftDate, oreFeeds.shiftNo)
      .orderBy(desc(oreFeeds.shiftDate), desc(oreFeeds.shiftNo))
      .limit(limit),
    db
      .select({
        date: shiftPlans.shiftDate,
        shift: shiftPlans.shiftNo,
        planned: sql<string>`coalesce(sum(${shiftPlans.plannedT}), 0)`,
      })
      .from(shiftPlans)
      .groupBy(shiftPlans.shiftDate, shiftPlans.shiftNo),
  ])
  const planMap = new Map(plan.map((p) => [`${p.date}-${p.shift}`, Number(p.planned)]))

  return fact.map((r) => {
    const tonnage = Number(r.tonnage)
    const metalG = Number(r.metal)
    return {
      date: r.date as string,
      shift: r.shift as ShiftNo,
      tonnage,
      buckets: Number(r.buckets),
      metalG,
      grade: tonnage > 0 ? metalG / tonnage : 0,
      plannedT: planMap.get(`${r.date}-${r.shift}`) ?? 0,
    }
  })
}

export async function getShiftPlan(key: ShiftKey): Promise<Map<number, number>> {
  const rows = await db
    .select({ stockpileId: shiftPlans.stockpileId, plannedT: shiftPlans.plannedT })
    .from(shiftPlans)
    .where(and(eq(shiftPlans.shiftDate, key.date), eq(shiftPlans.shiftNo, key.shift)))
  return new Map(rows.map((r) => [r.stockpileId, Number(r.plannedT)]))
}

export async function getRecentReceipts(limit = 100) {
  const rows = await db
    .select({
      id: oreReceipts.id,
      occurredAt: oreReceipts.occurredAt,
      stockpileName: stockpiles.name,
      truckNumber: oreReceipts.truckNumber,
      ticketNumber: oreReceipts.ticketNumber,
      netWeightT: oreReceipts.netWeightT,
      note: oreReceipts.note,
    })
    .from(oreReceipts)
    .leftJoin(stockpiles, eq(stockpiles.id, oreReceipts.stockpileId))
    .orderBy(desc(oreReceipts.occurredAt), desc(oreReceipts.id))
    .limit(limit)
  return rows.map((r) => ({ ...r, occurredAt: r.occurredAt.toISOString(), netWeightT: Number(r.netWeightT) }))
}

export async function getRecentFeeds(limit = 100) {
  const rows = await db
    .select({
      id: oreFeeds.id,
      occurredAt: oreFeeds.occurredAt,
      stockpileName: stockpiles.name,
      bucketCount: oreFeeds.bucketCount,
      bucketWeightT: oreFeeds.bucketWeightT,
      auGrade: oreFeeds.auGrade,
      shiftDate: oreFeeds.shiftDate,
      shiftNo: oreFeeds.shiftNo,
      loaderName: sql<string | null>`coalesce(${loaders.name}, ${oreFeeds.loader})`,
      note: oreFeeds.note,
    })
    .from(oreFeeds)
    .leftJoin(stockpiles, eq(stockpiles.id, oreFeeds.stockpileId))
    .leftJoin(loaders, eq(loaders.id, oreFeeds.loaderId))
    .where(processingFeed)
    .orderBy(desc(oreFeeds.occurredAt), desc(oreFeeds.id))
    .limit(limit)
  return rows.map((r) => {
    const bucketWeightT = Number(r.bucketWeightT)
    return {
      ...r,
      occurredAt: r.occurredAt.toISOString(),
      bucketWeightT,
      auGrade: Number(r.auGrade),
      tonnage: r.bucketCount * bucketWeightT,
    }
  })
}

/** Current balances with movement columns limited to the given (current) shift. */
export async function getCurrentShiftBalances(key: ShiftKey): Promise<StockpileBalance[]> {
  const { start, end } = shiftBounds(key)
  const until = end.getTime() > Date.now() ? undefined : end
  // В прошлых сменах показываем и штабели, которые позже ушли в историю, — иначе их остатки «пропадают».
  const options = { includeHistorical: Boolean(until) }
  const [closing, opening] = await Promise.all([getBalances(until, options), getBalances(start, options)])
  const openingById = new Map(opening.map((b) => [b.id, b]))
  const movedOrHeld = (b: StockpileBalance) => {
    const o = openingById.get(b.id)
    return (
      Math.abs(b.balance) > 0.0005 ||
      Math.abs(o?.balance ?? 0) > 0.0005 ||
      b.received !== (o?.received ?? 0) ||
      b.fed !== (o?.fed ?? 0) ||
      b.crushedIn !== (o?.crushedIn ?? 0) ||
      b.crushedOut !== (o?.crushedOut ?? 0) ||
      b.adjusted !== (o?.adjusted ?? 0)
    )
  }
  const visible = closing.filter(
    (b) => b.createdAt < end && (!b.isHistorical || movedOrHeld(b)),
  )
  return visible.map((b) => {
    const o = openingById.get(b.id)
    // Маркшейдерские корректировки не смешиваются с поступлением и подачей; `adjusted` — за выбранную смену.
    return {
      ...b,
      received: b.received - (o?.received ?? 0),
      fed: b.fed - (o?.fed ?? 0),
      crushedIn: b.crushedIn - (o?.crushedIn ?? 0),
      crushedOut: b.crushedOut - (o?.crushedOut ?? 0),
      adjusted: b.adjusted - (o?.adjusted ?? 0),
    }
  })
}

export type KirankanStockpile = { id: number; name: string; auGrade: number }

export type KirankanBalance = KirankanStockpile & {
  received: number
  shipped: number
  adjusted: number
  balance: number
}

/** По умолчанию — только штабели в обороте; исторические показываются отдельным блоком на вкладке Киранкан. */
export async function getKirankanStockpiles({ historical = false } = {}): Promise<KirankanStockpile[]> {
  const rows = await db
    .select()
    .from(kirankanStockpiles)
    .where(eq(kirankanStockpiles.isHistorical, historical))
    .orderBy(asc(kirankanStockpiles.name))
  return rows.map((r) => ({ id: r.id, name: r.name, auGrade: Number(r.auGrade) }))
}

export async function kirankanTotals(from?: Date, to?: Date) {
  const range = (
    col:
      | typeof kirankanReceipts.occurredAt
      | typeof kirankanShipments.occurredAt
      | typeof kirankanAdjustments.occurredAt,
  ) =>
    and(from ? gte(col, from) : undefined, to ? lt(col, to) : undefined)
  const [receipts, shipments, adjustments] = await Promise.all([
    db
      .select({ stockpileId: kirankanReceipts.stockpileId, total: sql<string>`coalesce(sum(${kirankanReceipts.netWeightT}), 0)` })
      .from(kirankanReceipts)
      .where(range(kirankanReceipts.occurredAt))
      .groupBy(kirankanReceipts.stockpileId),
    db
      .select({ stockpileId: kirankanShipments.stockpileId, total: sql<string>`coalesce(sum(${kirankanShipments.netWeightT}), 0)` })
      .from(kirankanShipments)
      .where(range(kirankanShipments.occurredAt))
      .groupBy(kirankanShipments.stockpileId),
    db
      .select({ stockpileId: kirankanAdjustments.stockpileId, total: sql<string>`coalesce(sum(${kirankanAdjustments.deltaT}), 0)` })
      .from(kirankanAdjustments)
      .where(range(kirankanAdjustments.occurredAt))
      .groupBy(kirankanAdjustments.stockpileId),
  ])
  const toMap = (rows: { stockpileId: number; total: string }[]) =>
    new Map(rows.map((r) => [r.stockpileId, Number(r.total)]))
  return { received: toMap(receipts), shipped: toMap(shipments), adjusted: toMap(adjustments) }
}

/** Kirankan balances: balance is current; received/shipped/adjusted are the current shift's movement. */
export async function getKirankanBalances(key: ShiftKey): Promise<KirankanBalance[]> {
  const { start, end } = shiftBounds(key)
  const until = end.getTime() > Date.now() ? undefined : end
  const [piles, all, shift] = await Promise.all([
    getKirankanStockpiles(),
    kirankanTotals(undefined, until),
    kirankanTotals(start, until),
  ])
  return piles.map((p) => ({
    ...p,
    received: shift.received.get(p.id) ?? 0,
    shipped: shift.shipped.get(p.id) ?? 0,
    adjusted: shift.adjusted.get(p.id) ?? 0,
    balance: (all.received.get(p.id) ?? 0) - (all.shipped.get(p.id) ?? 0) + (all.adjusted.get(p.id) ?? 0),
  }))
}

export type KirankanJournalEntry = {
  kind: 'receipt' | 'shipment' | 'adjustment'
  id: number
  occurredAt: Date
  stockpileName: string | null
  truckNumber: string | null
  ticketNumber: string | null
  tonnage: number
  note: string | null
}

export async function getKirankanJournal(limit = 100): Promise<KirankanJournalEntry[]> {
  const [receipts, shipments, adjustments] = await Promise.all([
    db
      .select({
        id: kirankanReceipts.id,
        occurredAt: kirankanReceipts.occurredAt,
        stockpileName: kirankanStockpiles.name,
        truckNumber: kirankanReceipts.truckNumber,
        ticketNumber: kirankanReceipts.ticketNumber,
        tonnage: kirankanReceipts.netWeightT,
        note: kirankanReceipts.note,
      })
      .from(kirankanReceipts)
      .leftJoin(kirankanStockpiles, eq(kirankanStockpiles.id, kirankanReceipts.stockpileId))
      .orderBy(desc(kirankanReceipts.occurredAt))
      .limit(limit),
    db
      .select({
        id: kirankanShipments.id,
        occurredAt: kirankanShipments.occurredAt,
        stockpileName: kirankanStockpiles.name,
        truckNumber: kirankanShipments.truckNumber,
        ticketNumber: kirankanShipments.ticketNumber,
        tonnage: kirankanShipments.netWeightT,
        note: kirankanShipments.note,
      })
      .from(kirankanShipments)
      .leftJoin(kirankanStockpiles, eq(kirankanStockpiles.id, kirankanShipments.stockpileId))
      .orderBy(desc(kirankanShipments.occurredAt))
      .limit(limit),
    db
      .select({
        id: kirankanAdjustments.id,
        occurredAt: kirankanAdjustments.occurredAt,
        stockpileName: kirankanStockpiles.name,
        tonnage: kirankanAdjustments.deltaT,
        note: kirankanAdjustments.note,
      })
      .from(kirankanAdjustments)
      .leftJoin(kirankanStockpiles, eq(kirankanStockpiles.id, kirankanAdjustments.stockpileId))
      .orderBy(desc(kirankanAdjustments.occurredAt))
      .limit(limit),
  ])
  const entries: KirankanJournalEntry[] = [
    ...receipts.map((r) => ({ ...r, kind: 'receipt' as const, tonnage: Number(r.tonnage) })),
    ...shipments.map((r) => ({ ...r, kind: 'shipment' as const, tonnage: Number(r.tonnage) })),
    ...adjustments.map((r) => ({
      ...r,
      kind: 'adjustment' as const,
      truckNumber: null,
      ticketNumber: null,
      tonnage: Number(r.tonnage),
    })),
  ]
  return entries.sort((a, b) => b.occurredAt.getTime() - a.occurredAt.getTime()).slice(0, limit)
}

/* ---------- Закрытие смены ---------- */

export type ShiftClosureLine = { stockpileId: number; stockpileName: string; deltaT: number; auGrade: number }

export type ShiftClosure = {
  id: number
  date: string
  shift: ShiftNo
  scaleT: number
  fedT: number
  blendGrade: number
  targetStockpileId: number | null
  targetStockpileName: string | null
  note: string | null
  updatedAt: Date
  lines: ShiftClosureLine[]
}

export async function getShiftClosure(key: ShiftKey): Promise<ShiftClosure | null> {
  const [row] = await db
    .select({
      id: shiftClosures.id,
      scaleT: shiftClosures.scaleT,
      fedT: shiftClosures.fedT,
      blendGrade: shiftClosures.blendGrade,
      targetStockpileId: shiftClosures.targetStockpileId,
      targetStockpileName: stockpiles.name,
      note: shiftClosures.note,
      updatedAt: shiftClosures.updatedAt,
    })
    .from(shiftClosures)
    .leftJoin(stockpiles, eq(stockpiles.id, shiftClosures.targetStockpileId))
    .where(and(eq(shiftClosures.shiftDate, key.date), eq(shiftClosures.shiftNo, key.shift)))
  if (!row) return null
  const lines = await db
    .select({
      stockpileId: shiftClosureLines.stockpileId,
      stockpileName: stockpiles.name,
      deltaT: shiftClosureLines.deltaT,
      auGrade: shiftClosureLines.auGrade,
    })
    .from(shiftClosureLines)
    .leftJoin(stockpiles, eq(stockpiles.id, shiftClosureLines.stockpileId))
    .where(eq(shiftClosureLines.closureId, row.id))
    .orderBy(asc(stockpiles.name))
  return {
    id: row.id,
    date: key.date,
    shift: key.shift,
    scaleT: Number(row.scaleT),
    fedT: Number(row.fedT),
    blendGrade: Number(row.blendGrade),
    targetStockpileId: row.targetStockpileId,
    targetStockpileName: row.targetStockpileName,
    note: row.note,
    updatedAt: row.updatedAt,
    lines: lines.map((l) => ({
      stockpileId: l.stockpileId,
      stockpileName: l.stockpileName ?? '—',
      deltaT: Number(l.deltaT),
      auGrade: Number(l.auGrade),
    })),
  }
}

export type ShiftClosureSummary = {
  date: string
  shift: ShiftNo
  scaleT: number
  fedT: number
  blendGrade: number
  targetStockpileName: string | null
}

export async function getRecentClosures(limit = 20): Promise<ShiftClosureSummary[]> {
  const rows = await db
    .select({
      date: shiftClosures.shiftDate,
      shift: shiftClosures.shiftNo,
      scaleT: shiftClosures.scaleT,
      fedT: shiftClosures.fedT,
      blendGrade: shiftClosures.blendGrade,
      targetStockpileName: stockpiles.name,
    })
    .from(shiftClosures)
    .leftJoin(stockpiles, eq(stockpiles.id, shiftClosures.targetStockpileId))
    .orderBy(desc(shiftClosures.shiftDate), desc(shiftClosures.shiftNo))
    .limit(limit)
  return rows.map((r) => ({
    date: r.date,
    shift: (r.shift === 1 ? 1 : 2) as ShiftNo,
    scaleT: Number(r.scaleT),
    fedT: Number(r.fedT),
    blendGrade: Number(r.blendGrade),
    targetStockpileName: r.targetStockpileName,
  }))
}

export type BlendRange = {
  plan: Map<number, number>
  fact: BlendLine[]
}

/** Плановая и фактическая шихта по штабелям, отсуммированная за диапазон дат и выбранные смены */
export async function getBlendRange(from: string, to: string, shifts: ShiftNo[]): Promise<BlendRange> {
  const feedWhere = and(
    processingFeed,
    gte(oreFeeds.shiftDate, from),
    sql`${oreFeeds.shiftDate} <= ${to}`,
    inArray(oreFeeds.shiftNo, shifts),
  )
  const planWhere = and(
    gte(shiftPlans.shiftDate, from),
    sql`${shiftPlans.shiftDate} <= ${to}`,
    inArray(shiftPlans.shiftNo, shifts),
  )
  const [fact, plan] = await Promise.all([
    db
      .select({
        stockpileId: oreFeeds.stockpileId,
        stockpileName: stockpiles.name,
        tonnage: tonnageExpr,
        buckets: bucketsExpr,
        metal: metalExpr,
      })
      .from(oreFeeds)
      .leftJoin(stockpiles, eq(stockpiles.id, oreFeeds.stockpileId))
      .where(feedWhere)
      .groupBy(oreFeeds.stockpileId, stockpiles.name),
    db
      .select({
        stockpileId: shiftPlans.stockpileId,
        planned: sql<string>`coalesce(sum(${shiftPlans.plannedT}), 0)`,
      })
      .from(shiftPlans)
      .where(planWhere)
      .groupBy(shiftPlans.stockpileId),
  ])
  return {
    plan: new Map(plan.map((p) => [p.stockpileId, Number(p.planned)])),
    fact: fact.map((r) => ({
      stockpileId: r.stockpileId,
      stockpileName: r.stockpileName ?? '—',
      tonnage: Number(r.tonnage),
      buckets: Number(r.buckets),
      metalG: Number(r.metal),
    })),
  }
}

export type StockpileAdjustmentEntry = {
  id: number
  occurredAt: Date
  stockpileName: string
  deltaT: number
  note: string | null
}

export async function getStockpileAdjustments(limit = 50): Promise<StockpileAdjustmentEntry[]> {
  const rows = await db
    .select({
      id: stockpileAdjustments.id,
      occurredAt: stockpileAdjustments.occurredAt,
      stockpileName: stockpiles.name,
      deltaT: stockpileAdjustments.deltaT,
      note: stockpileAdjustments.note,
    })
    .from(stockpileAdjustments)
    .leftJoin(stockpiles, eq(stockpiles.id, stockpileAdjustments.stockpileId))
    .orderBy(desc(stockpileAdjustments.occurredAt))
    .limit(limit)
  return rows.map((r) => ({ ...r, stockpileName: r.stockpileName ?? '—', deltaT: Number(r.deltaT) }))
}

export type LoaderShiftPlanRow = {
  stockpileId: number
  name: string
  auGrade: number
  bulkDensity: number | null
  bucketWeightT: number | null
  plannedT: number
  fedT: number
}
export type LoaderShiftFeed = {
  id: number
  stockpileId: number
  stockpileName: string | null
  bucketCount: number
  loaderId: number | null
  occurredAt: string
}

/** Задание шихты на смену и фактическая подача ковшами (без дробления — это не подача). */
export async function getLoaderShiftState(key: ShiftKey): Promise<{ rows: LoaderShiftPlanRow[]; recent: LoaderShiftFeed[] }> {
  const shiftFilter = and(
    eq(oreFeeds.feedKind, 'process'),
    eq(oreFeeds.shiftDate, key.date),
    eq(oreFeeds.shiftNo, key.shift),
  )
  const [plans, fedTotals, recent] = await Promise.all([
    db
      .select({
        stockpileId: shiftPlans.stockpileId,
        plannedT: shiftPlans.plannedT,
        name: stockpiles.name,
        auGrade: stockpiles.auGrade,
        bulkDensity: stockpiles.bulkDensity,
        bucketWeightT: stockpiles.bucketWeightT,
      })
      .from(shiftPlans)
      .innerJoin(stockpiles, eq(stockpiles.id, shiftPlans.stockpileId))
      .where(and(eq(shiftPlans.shiftDate, key.date), eq(shiftPlans.shiftNo, key.shift))),
    db
      .select({
        stockpileId: oreFeeds.stockpileId,
        fedT: sql<string>`coalesce(sum(${oreFeeds.bucketCount} * ${oreFeeds.bucketWeightT}), 0)`,
      })
      .from(oreFeeds)
      .where(shiftFilter)
      .groupBy(oreFeeds.stockpileId),
    db
      .select({
        id: oreFeeds.id,
        stockpileId: oreFeeds.stockpileId,
        stockpileName: stockpiles.name,
        bucketCount: oreFeeds.bucketCount,
        loaderId: oreFeeds.loaderId,
        occurredAt: oreFeeds.occurredAt,
      })
      .from(oreFeeds)
      .leftJoin(stockpiles, eq(stockpiles.id, oreFeeds.stockpileId))
      .where(shiftFilter)
      .orderBy(desc(oreFeeds.occurredAt), desc(oreFeeds.id))
      .limit(5),
  ])
  const fed = new Map(fedTotals.map((r) => [r.stockpileId, Number(r.fedT)]))
  const rows = plans
    .map((p) => ({
      stockpileId: p.stockpileId,
      name: p.name,
      auGrade: Number(p.auGrade),
      bulkDensity: p.bulkDensity == null ? null : Number(p.bulkDensity),
      bucketWeightT: p.bucketWeightT == null ? null : Number(p.bucketWeightT),
      plannedT: Number(p.plannedT),
      fedT: fed.get(p.stockpileId) ?? 0,
    }))
    .filter((r) => r.plannedT > 0)
    .sort((a, b) => b.plannedT - a.plannedT || a.name.localeCompare(b.name, 'ru'))
  return { rows, recent: recent.map((r) => ({ ...r, occurredAt: r.occurredAt.toISOString() })) }
}

export type CrushingPlan = { targetId: number | null; plan: Map<number, number> }

export async function getCrushingPlan(key: ShiftKey): Promise<CrushingPlan> {
  const [rows, [target]] = await Promise.all([
    db
      .select({ stockpileId: crushingPlans.stockpileId, plannedT: crushingPlans.plannedT })
      .from(crushingPlans)
      .where(and(eq(crushingPlans.shiftDate, key.date), eq(crushingPlans.shiftNo, key.shift))),
    db
      .select({ id: crushingPlanTargets.targetStockpileId })
      .from(crushingPlanTargets)
      .where(and(eq(crushingPlanTargets.shiftDate, key.date), eq(crushingPlanTargets.shiftNo, key.shift))),
  ])
  return { targetId: target?.id ?? null, plan: new Map(rows.map((r) => [r.stockpileId, Number(r.plannedT)])) }
}

export type LoaderCrushingState = {
  target: { id: number; name: string; bulkDensity: number | null; bucketWeightT: number | null } | null
  rows: LoaderShiftPlanRow[]
  coneT: number
  coneBuckets: number
  recent: { id: number; kind: string; stockpileName: string | null; occurredAt: string }[]
}

/** План дробления смены и факт пульта: подано в бункер по штабелям и снято с конуса. */
export async function getLoaderCrushingState(key: ShiftKey): Promise<LoaderCrushingState> {
  const shiftFilter = (kind: 'crush_feed' | 'cone_out') =>
    and(eq(oreFeeds.feedKind, kind), eq(oreFeeds.shiftDate, key.date), eq(oreFeeds.shiftNo, key.shift))
  const [plans, [target], fedTotals, [cone], recent] = await Promise.all([
    db
      .select({
        stockpileId: crushingPlans.stockpileId,
        plannedT: crushingPlans.plannedT,
        name: stockpiles.name,
        auGrade: stockpiles.auGrade,
        bulkDensity: stockpiles.bulkDensity,
        bucketWeightT: stockpiles.bucketWeightT,
      })
      .from(crushingPlans)
      .innerJoin(stockpiles, eq(stockpiles.id, crushingPlans.stockpileId))
      .where(and(eq(crushingPlans.shiftDate, key.date), eq(crushingPlans.shiftNo, key.shift))),
    db
      .select({
        id: stockpiles.id,
        name: stockpiles.name,
        bulkDensity: stockpiles.bulkDensity,
        bucketWeightT: stockpiles.bucketWeightT,
      })
      .from(crushingPlanTargets)
      .innerJoin(stockpiles, eq(stockpiles.id, crushingPlanTargets.targetStockpileId))
      .where(and(eq(crushingPlanTargets.shiftDate, key.date), eq(crushingPlanTargets.shiftNo, key.shift))),
    db
      .select({ stockpileId: oreFeeds.stockpileId, fedT: tonnageExpr })
      .from(oreFeeds)
      .where(shiftFilter('crush_feed'))
      .groupBy(oreFeeds.stockpileId),
    db.select({ tons: tonnageExpr, buckets: bucketsExpr }).from(oreFeeds).where(shiftFilter('cone_out')),
    db
      .select({
        id: oreFeeds.id,
        kind: oreFeeds.feedKind,
        stockpileName: stockpiles.name,
        occurredAt: oreFeeds.occurredAt,
      })
      .from(oreFeeds)
      .leftJoin(stockpiles, eq(stockpiles.id, oreFeeds.stockpileId))
      .where(
        and(
          inArray(oreFeeds.feedKind, ['crush_feed', 'cone_out']),
          eq(oreFeeds.shiftDate, key.date),
          eq(oreFeeds.shiftNo, key.shift),
        ),
      )
      .orderBy(desc(oreFeeds.occurredAt), desc(oreFeeds.id))
      .limit(5),
  ])
  const fed = new Map(fedTotals.map((r) => [r.stockpileId, Number(r.fedT)]))
  const planned = new Map(plans.map((p) => [p.stockpileId, p]))
  const rows: LoaderShiftPlanRow[] = plans
    .filter((p) => Number(p.plannedT) > 0 || fed.has(p.stockpileId))
    .map((p) => ({
      stockpileId: p.stockpileId,
      name: p.name,
      auGrade: Number(p.auGrade),
      bulkDensity: p.bulkDensity == null ? null : Number(p.bulkDensity),
      bucketWeightT: p.bucketWeightT == null ? null : Number(p.bucketWeightT),
      plannedT: Number(p.plannedT),
      fedT: fed.get(p.stockpileId) ?? 0,
    }))
  // Подача со штабеля вне плана (через «Другой штабель») тоже должна быть видна.
  const extraIds = [...fed.keys()].filter((id) => !planned.has(id))
  if (extraIds.length > 0) {
    const extra = await db
      .select({
        id: stockpiles.id,
        name: stockpiles.name,
        auGrade: stockpiles.auGrade,
        bulkDensity: stockpiles.bulkDensity,
        bucketWeightT: stockpiles.bucketWeightT,
      })
      .from(stockpiles)
      .where(inArray(stockpiles.id, extraIds))
    for (const p of extra) {
      rows.push({
        stockpileId: p.id,
        name: p.name,
        auGrade: Number(p.auGrade),
        bulkDensity: p.bulkDensity == null ? null : Number(p.bulkDensity),
        bucketWeightT: p.bucketWeightT == null ? null : Number(p.bucketWeightT),
        plannedT: 0,
        fedT: fed.get(p.id) ?? 0,
      })
    }
  }
  rows.sort((a, b) => b.plannedT - a.plannedT || a.name.localeCompare(b.name, 'ru'))
  return {
    target: target
      ? {
          id: target.id,
          name: target.name,
          bulkDensity: target.bulkDensity == null ? null : Number(target.bulkDensity),
          bucketWeightT: target.bucketWeightT == null ? null : Number(target.bucketWeightT),
        }
      : null,
    rows,
    coneT: Number(cone?.tons ?? 0),
    coneBuckets: Number(cone?.buckets ?? 0),
    recent: recent.map((r) => ({ ...r, occurredAt: r.occurredAt.toISOString() })),
  }
}
