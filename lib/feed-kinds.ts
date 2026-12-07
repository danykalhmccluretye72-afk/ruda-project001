import { sql } from 'drizzle-orm'
import { oreFeeds } from './db/schema'

export type FeedKind = 'process' | 'crush_feed' | 'cone_out' | 'crush_process'

/** Записи, которые реально ушли в переработку (уменьшают остатки и попадают в шихту). */
export const processingFeed = sql`${oreFeeds.feedKind} in ('process', 'crush_process')`
