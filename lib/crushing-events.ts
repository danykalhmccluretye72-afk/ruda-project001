import 'server-only'
import { and, asc, eq, inArray, sql } from 'drizzle-orm'
import { db } from './db'
import { oreFeeds, stockpiles } from './db/schema'
import type { ShiftKey } from './shift'

export type CrushingEventKind = 'crush_feed' | 'cone_out'

export type CrushingEventGroup = {
  kind: CrushingEventKind
  stockpileId: number
  stockpileName: string
  buckets: number
  tons: number
  avgWeightT: number
}

/** Подача на дробление и съём с конуса за смену, сгруппированные по штабелю. */
export async function getShiftCrushingEvents(key: ShiftKey): Promise<CrushingEventGroup[]> {
  const rows = await db
    .select({
      kind: oreFeeds.feedKind,
      stockpileId: oreFeeds.stockpileId,
      stockpileName: stockpiles.name,
      buckets: sql<string>`sum(${oreFeeds.bucketCount})`,
      tons: sql<string>`sum(${oreFeeds.bucketCount} * ${oreFeeds.bucketWeightT})`,
    })
    .from(oreFeeds)
    .innerJoin(stockpiles, eq(stockpiles.id, oreFeeds.stockpileId))
    .where(
      and(
        eq(oreFeeds.shiftDate, key.date),
        eq(oreFeeds.shiftNo, key.shift),
        inArray(oreFeeds.feedKind, ['crush_feed', 'cone_out']),
      ),
    )
    .groupBy(oreFeeds.feedKind, oreFeeds.stockpileId, stockpiles.name)
    .orderBy(asc(oreFeeds.feedKind), asc(stockpiles.name))

  return rows.map((r) => {
    const buckets = Number(r.buckets)
    const tons = Number(r.tons)
    return {
      kind: r.kind as CrushingEventKind,
      stockpileId: r.stockpileId,
      stockpileName: r.stockpileName,
      buckets,
      tons,
      avgWeightT: buckets > 0 ? tons / buckets : 0,
    }
  })
}
