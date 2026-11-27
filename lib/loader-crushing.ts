import 'server-only'
import { and, eq, inArray } from 'drizzle-orm'
import type { db } from './db'
import { crushingLines, crushingOps, oreFeeds } from './db/schema'
import type { ShiftKey } from './shift'

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0]

const round3 = (v: number) => Math.round(v * 1000) / 1000

/**
 * Пересчитывает записи дробления смены по событиям пульта погрузчика.
 * Подано в бункер со штабелей (crush_feed) − снято с конуса (cone_out) = ушло в переработку.
 * Снятое с конуса оформляется операцией дробления на целевой штабель пропорционально поданному,
 * остаток — подачей в переработку (crush_process) с содержанием исходных штабелей.
 */
export async function syncLoaderCrushing(tx: Tx, key: ShiftKey) {
  const shiftWhere = and(eq(crushingOps.shiftDate, key.date), eq(crushingOps.shiftNo, key.shift))
  const old = await tx
    .select({ id: crushingOps.id })
    .from(crushingOps)
    .where(and(shiftWhere, eq(crushingOps.sourceKind, 'loader')))
  const oldIds = old.map((o) => o.id)
  if (oldIds.length > 0) {
    await tx.delete(oreFeeds).where(inArray(oreFeeds.crushingOpId, oldIds))
    await tx.delete(crushingLines).where(inArray(crushingLines.opId, oldIds))
    await tx.delete(crushingOps).where(inArray(crushingOps.id, oldIds))
  }

  const events = await tx
    .select({
      kind: oreFeeds.feedKind,
      stockpileId: oreFeeds.stockpileId,
      buckets: oreFeeds.bucketCount,
      weight: oreFeeds.bucketWeightT,
      au: oreFeeds.auGrade,
      loaderId: oreFeeds.loaderId,
      loader: oreFeeds.loader,
      occurredAt: oreFeeds.occurredAt,
    })
    .from(oreFeeds)
    .where(
      and(
        eq(oreFeeds.shiftDate, key.date),
        eq(oreFeeds.shiftNo, key.shift),
        inArray(oreFeeds.feedKind, ['crush_feed', 'cone_out']),
      ),
    )
  if (events.length === 0) return

  const sources = new Map<number, { buckets: number; tons: number; metal: number }>()
  const targets = new Map<number, number>()
  let lastAt = events[0].occurredAt
  for (const e of events) {
    const tons = Number(e.buckets) * Number(e.weight)
    if (e.occurredAt > lastAt) lastAt = e.occurredAt
    if (e.kind === 'crush_feed') {
      const s = sources.get(e.stockpileId) ?? { buckets: 0, tons: 0, metal: 0 }
      s.buckets += Number(e.buckets)
      s.tons += tons
      s.metal += tons * Number(e.au)
      sources.set(e.stockpileId, s)
    } else {
      targets.set(e.stockpileId, (targets.get(e.stockpileId) ?? 0) + tons)
    }
  }
  const fedT = [...sources.values()].reduce((s, v) => s + v.tons, 0)
  if (fedT <= 0) return
  const coneT = [...targets.values()].reduce((s, v) => s + v, 0)
  // С конуса нельзя снять больше, чем подано за смену: излишек в расчёт не попадает.
  const coneScale = coneT > fedT ? fedT / coneT : 1
  const lastEvent = events.find((e) => e.loaderId != null) ?? events[0]

  const movedBySource = new Map<number, number>()
  let anchorOpId: number | null = null
  for (const [targetId, targetT] of targets) {
    const share = (targetT * coneScale) / fedT
    if (share <= 0) continue
    const lines = [...sources]
      .filter(([sourceId]) => sourceId !== targetId)
      .map(([sourceId, s]) => {
        const weight = round3((s.tons * share) / s.buckets)
        return { sourceId, buckets: s.buckets, weight, au: s.tons > 0 ? s.metal / s.tons : 0 }
      })
      .filter((l) => l.weight > 0)
    if (lines.length === 0) continue
    const totalBuckets = lines.reduce((s, l) => s + l.buckets, 0)
    const totalT = lines.reduce((s, l) => s + l.buckets * l.weight, 0)
    const [op] = await tx
      .insert(crushingOps)
      .values({
        occurredAt: lastAt,
        shiftDate: key.date,
        shiftNo: key.shift,
        targetStockpileId: targetId,
        loaderId: lastEvent.loaderId,
        loader: lastEvent.loader,
        bucketWeightT: round3(totalT / totalBuckets).toFixed(3),
        sourceKind: 'loader',
        note: 'Пульт погрузчика: снято с конуса',
      })
      .returning({ id: crushingOps.id })
    anchorOpId ??= op.id
    await tx.insert(crushingLines).values(
      lines.map((l) => ({
        opId: op.id,
        sourceStockpileId: l.sourceId,
        bucketCount: l.buckets,
        bucketWeightT: l.weight.toFixed(3),
        auGrade: l.au.toFixed(3),
      })),
    )
    for (const l of lines) movedBySource.set(l.sourceId, (movedBySource.get(l.sourceId) ?? 0) + l.buckets * l.weight)
  }

  const processRows = [...sources]
    .map(([sourceId, s]) => {
      const processT = s.tons - (movedBySource.get(sourceId) ?? 0)
      return { sourceId, buckets: s.buckets, weight: round3(processT / s.buckets), au: s.tons > 0 ? s.metal / s.tons : 0 }
    })
    .filter((r) => r.weight > 0)
  if (processRows.length === 0) return

  // Расчётная подача привязывается к операции дробления смены, чтобы удаляться вместе с ней при пересчёте.
  let opId = anchorOpId
  if (opId == null) {
    const [op] = await tx
      .insert(crushingOps)
      .values({
        occurredAt: lastAt,
        shiftDate: key.date,
        shiftNo: key.shift,
        targetStockpileId: processRows[0].sourceId,
        loaderId: lastEvent.loaderId,
        loader: lastEvent.loader,
        bucketWeightT: '0',
        sourceKind: 'loader',
        note: 'Пульт погрузчика: дробление без съёма с конуса',
      })
      .returning({ id: crushingOps.id })
    opId = op.id
  }
  await tx.insert(oreFeeds).values(
    processRows.map((r) => ({
      stockpileId: r.sourceId,
      loaderId: lastEvent.loaderId,
      loader: lastEvent.loader,
      occurredAt: lastAt,
      bucketCount: r.buckets,
      bucketWeightT: r.weight.toFixed(3),
      auGrade: r.au.toFixed(3),
      shiftDate: key.date,
      shiftNo: key.shift,
      feedKind: 'crush_process',
      crushingOpId: opId,
      note: 'Дробление: ушло в переработку (подано − снято с конуса)',
    })),
  )
}
