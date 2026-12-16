import 'server-only'
import { pool } from '@/lib/db'
import { type Block, type StageRecord, isStageId, isStageStatus } from '@/lib/geology/model'

export const GEOLOGY_TABLES_SQL = `
CREATE TABLE IF NOT EXISTS geo_blocks (
  id serial PRIMARY KEY,
  code text NOT NULL UNIQUE,
  area text NOT NULL,
  period_from date,
  period_to date,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by text,
  confirmed_at timestamptz,
  confirmed_by text,
  CHECK (period_from IS NULL OR period_to IS NULL OR period_from <= period_to)
);
CREATE TABLE IF NOT EXISTS geo_stage_records (
  block_id integer NOT NULL REFERENCES geo_blocks(id) ON DELETE CASCADE,
  stage smallint NOT NULL CHECK (stage BETWEEN 1 AND 7),
  status text NOT NULL DEFAULT 'empty' CHECK (status IN ('empty','in_progress','ready','attention')),
  au_grade numeric(10,3) CHECK (au_grade >= 0),
  ag_grade numeric(10,3) CHECK (ag_grade >= 0),
  tonnage_t numeric(14,3) CHECK (tonnage_t >= 0),
  sample_count integer CHECK (sample_count >= 0),
  responsible text,
  measured_on date,
  source text,
  comment text,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by text,
  PRIMARY KEY (block_id, stage)
);
CREATE TABLE IF NOT EXISTS geo_comments (
  id bigserial PRIMARY KEY,
  block_id integer NOT NULL REFERENCES geo_blocks(id) ON DELETE CASCADE,
  stage smallint CHECK (stage BETWEEN 1 AND 7),
  body text NOT NULL,
  author text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS geo_comments_block_idx ON geo_comments (block_id, created_at DESC);
CREATE TABLE IF NOT EXISTS geo_history (
  id bigserial PRIMARY KEY,
  block_id integer NOT NULL REFERENCES geo_blocks(id) ON DELETE CASCADE,
  stage smallint,
  at timestamptz NOT NULL DEFAULT now(),
  user_name text NOT NULL,
  action text NOT NULL,
  field text,
  old_value text,
  new_value text
);
CREATE INDEX IF NOT EXISTS geo_history_block_idx ON geo_history (block_id, at DESC);
`

let tablesReady: Promise<unknown> | null = null

export function ensureGeologyTables() {
  tablesReady ??= pool.query(GEOLOGY_TABLES_SQL).catch((error) => {
    tablesReady = null
    throw error
  })
  return tablesReady
}

type BlockRow = {
  id: number
  code: string
  area: string
  period_from: string | null
  period_to: string | null
  created_at: Date
  created_by: string | null
  confirmed_at: Date | null
  confirmed_by: string | null
}

type RecordRow = {
  block_id: number
  stage: number
  status: string
  au_grade: string | null
  ag_grade: string | null
  tonnage_t: string | null
  sample_count: number | null
  responsible: string | null
  measured_on: string | null
  source: string | null
  comment: string | null
  updated_at: Date
  updated_by: string | null
}

const BLOCK_COLUMNS = `id, code, area,
  to_char(period_from, 'YYYY-MM-DD') as period_from,
  to_char(period_to, 'YYYY-MM-DD') as period_to,
  created_at, created_by, confirmed_at, confirmed_by`

const RECORD_COLUMNS = `block_id, stage, status, au_grade, ag_grade, tonnage_t, sample_count,
  responsible, to_char(measured_on, 'YYYY-MM-DD') as measured_on, source, comment, updated_at, updated_by`

const num = (v: string | null) => (v == null ? null : Number(v))

function toRecord(r: RecordRow): StageRecord | null {
  if (!isStageId(r.stage) || !isStageStatus(r.status)) return null
  return {
    stage: r.stage,
    status: r.status,
    au: num(r.au_grade),
    ag: num(r.ag_grade),
    tonnage: num(r.tonnage_t),
    samples: r.sample_count,
    responsible: r.responsible,
    measuredOn: r.measured_on,
    source: r.source,
    comment: r.comment,
    updatedAt: r.updated_at.toISOString(),
    updatedBy: r.updated_by,
  }
}

function toBlock(b: BlockRow, records: RecordRow[]): Block {
  return {
    id: b.id,
    code: b.code,
    area: b.area,
    periodFrom: b.period_from,
    periodTo: b.period_to,
    createdAt: b.created_at.toISOString(),
    createdBy: b.created_by,
    confirmedAt: b.confirmed_at?.toISOString() ?? null,
    confirmedBy: b.confirmed_by,
    records: records.map(toRecord).filter((r): r is StageRecord => r !== null),
  }
}

export async function listBlocks(): Promise<Block[]> {
  await ensureGeologyTables()
  const [blocks, records] = await Promise.all([
    pool.query<BlockRow>(`select ${BLOCK_COLUMNS} from geo_blocks order by code`),
    pool.query<RecordRow>(`select ${RECORD_COLUMNS} from geo_stage_records`),
  ])
  const byBlock = new Map<number, RecordRow[]>()
  for (const r of records.rows) byBlock.set(r.block_id, [...(byBlock.get(r.block_id) ?? []), r])
  return blocks.rows.map((b) => toBlock(b, byBlock.get(b.id) ?? []))
}

export async function getBlock(id: number): Promise<Block | null> {
  await ensureGeologyTables()
  const [blocks, records] = await Promise.all([
    pool.query<BlockRow>(`select ${BLOCK_COLUMNS} from geo_blocks where id = $1`, [id]),
    pool.query<RecordRow>(`select ${RECORD_COLUMNS} from geo_stage_records where block_id = $1`, [id]),
  ])
  const block = blocks.rows[0]
  return block ? toBlock(block, records.rows) : null
}

export type GeoComment = { id: number; stage: number | null; body: string; author: string; createdAt: string }

export async function listComments(blockId: number): Promise<GeoComment[]> {
  await ensureGeologyTables()
  const { rows } = await pool.query<{ id: string; stage: number | null; body: string; author: string; created_at: Date }>(
    'select id, stage, body, author, created_at from geo_comments where block_id = $1 order by created_at desc, id desc limit 200',
    [blockId],
  )
  return rows.map((r) => ({ id: Number(r.id), stage: r.stage, body: r.body, author: r.author, createdAt: r.created_at.toISOString() }))
}

export type GeoHistoryEntry = {
  id: number
  stage: number | null
  at: string
  userName: string
  action: string
  field: string | null
  oldValue: string | null
  newValue: string | null
}

export async function listHistory(blockId: number): Promise<GeoHistoryEntry[]> {
  await ensureGeologyTables()
  const { rows } = await pool.query<{
    id: string
    stage: number | null
    at: Date
    user_name: string
    action: string
    field: string | null
    old_value: string | null
    new_value: string | null
  }>(
    `select id, stage, at, user_name, action, field, old_value, new_value
       from geo_history where block_id = $1 order by at desc, id desc limit 500`,
    [blockId],
  )
  return rows.map((r) => ({
    id: Number(r.id),
    stage: r.stage,
    at: r.at.toISOString(),
    userName: r.user_name,
    action: r.action,
    field: r.field,
    oldValue: r.old_value,
    newValue: r.new_value,
  }))
}
