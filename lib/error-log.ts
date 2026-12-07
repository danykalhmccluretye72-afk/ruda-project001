import { format } from 'node:util'
import { pool } from '@/lib/db'

export const ERROR_LOG_LIMIT = 100
const MAX_MESSAGE = 4000

export type ErrorLogEntry = { id: number; at: string; message: string }

let tableReady: Promise<unknown> | null = null

function ensureTable() {
  tableReady ??= pool
    .query(
      `create table if not exists app_error_log (
        id bigserial primary key,
        at timestamptz not null default now(),
        message text not null
      )`,
    )
    .catch((error) => {
      tableReady = null
      throw error
    })
  return tableReady
}

let writing = false

/** Stores one error line and keeps only the most recent entries. Never throws. */
export async function recordError(args: unknown[]) {
  if (writing) return
  writing = true
  try {
    const message = format(...args).slice(0, MAX_MESSAGE)
    if (!message.trim()) return
    await ensureTable()
    await pool.query('insert into app_error_log (message) values ($1)', [message])
    await pool.query(
      `delete from app_error_log where id <= (
        select id from app_error_log order by id desc offset $1 limit 1)`,
      [ERROR_LOG_LIMIT],
    )
  } catch {
    // Logging must never break the request that produced the error.
  } finally {
    writing = false
  }
}

export async function listErrors(): Promise<ErrorLogEntry[]> {
  await ensureTable()
  const { rows } = await pool.query<{ id: string; at: Date; message: string }>(
    'select id, at, message from app_error_log order by id desc limit $1',
    [ERROR_LOG_LIMIT],
  )
  return rows.map((r) => ({ id: Number(r.id), at: r.at.toISOString(), message: r.message }))
}

export async function clearErrors() {
  await ensureTable()
  await pool.query('delete from app_error_log')
}

/** Mirrors every console.error of the server process into the error log. */
export function captureConsoleErrors() {
  const g = globalThis as unknown as { errorLogPatched?: boolean }
  if (g.errorLogPatched) return
  g.errorLogPatched = true
  const original = console.error.bind(console)
  console.error = (...args: unknown[]) => {
    original(...args)
    void recordError(args)
  }
}
