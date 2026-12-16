import 'server-only'
import { pool } from '@/lib/db'
import { getSession } from '@/lib/session'

export const AUDIT_KINDS = {
  receipts: 'Поступление',
  feeds: 'Подача',
  loader: 'Пульт погрузчика',
  crushing: 'Дробление',
  planning: 'Планирование',
  closing: 'Закрытие смены',
  survey: 'Замеры',
  stockpiles: 'Штабели',
  loaders: 'Погрузчики',
  kirankan: 'Киранкан',
  geology: 'Геология',
  users: 'Пользователи',
  settings: 'Настройки',
} as const

export type AuditKind = keyof typeof AUDIT_KINDS

export function isAuditKind(value: unknown): value is AuditKind {
  return typeof value === 'string' && Object.hasOwn(AUDIT_KINDS, value)
}

export const AUDIT_LIST_LIMIT = 1000
const MAX_SUMMARY = 1000
const TIME_ZONE = 'Asia/Vladivostok'

export type AuditEntry = {
  id: number
  at: string
  userName: string
  kind: AuditKind
  summary: string
}

let tableReady: Promise<unknown> | null = null

function ensureTable() {
  tableReady ??= pool
    .query(
      `create table if not exists app_audit_log (
        id bigserial primary key,
        at timestamptz not null default now(),
        user_id text,
        user_name text not null,
        kind text not null,
        summary text not null
      );
      create index if not exists app_audit_log_at_idx on app_audit_log (at desc);`,
    )
    .catch((error) => {
      tableReady = null
      throw error
    })
  return tableReady
}

/** Records who did what. Never throws: a failed audit write must not undo a completed change. */
export async function recordAudit(kind: AuditKind, summary: string) {
  try {
    const session = await getSession()
    const user = session?.user
    const userName = user?.name?.trim() || user?.email || 'Неизвестный пользователь'
    await ensureTable()
    await pool.query('insert into app_audit_log (user_id, user_name, kind, summary) values ($1, $2, $3, $4)', [
      user?.id ?? null,
      userName,
      kind,
      summary.slice(0, MAX_SUMMARY),
    ])
  } catch (error) {
    console.error('[audit] Не удалось записать в журнал изменений', error)
  }
}

/** Records a successful action result and passes it through unchanged. */
export async function audited<T extends { ok: boolean; message: string } | null>(
  kind: AuditKind,
  state: T,
  summary?: string,
): Promise<T> {
  if (state?.ok) await recordAudit(kind, summary ?? state.message)
  return state
}

/** Readable label of an account for entries about user management. */
export async function userLabel(userId: string) {
  try {
    const { rows } = await pool.query<{ name: string | null; email: string }>(
      'select name, email from "user" where id = $1',
      [userId],
    )
    const u = rows[0]
    if (!u) return 'пользователь'
    return u.name?.trim() ? `${u.name} (${u.email})` : u.email
  } catch {
    return 'пользователь'
  }
}

export type AuditFilters = {
  from: string
  to: string
  kind: AuditKind | null
  userId: string | null
}

export async function listAudit(filters: AuditFilters): Promise<AuditEntry[]> {
  await ensureTable()
  const { rows } = await pool.query<{ id: string; at: Date; user_name: string; kind: string; summary: string }>(
    `select id, at, user_name, kind, summary from app_audit_log
      where at >= ($1::date)::timestamp at time zone $5
        and at < ($2::date + 1)::timestamp at time zone $5
        and ($3::text is null or kind = $3)
        and ($4::text is null or user_id = $4)
      order by at desc, id desc
      limit $6`,
    [filters.from, filters.to, filters.kind, filters.userId, TIME_ZONE, AUDIT_LIST_LIMIT],
  )
  return rows.map((r) => ({
    id: Number(r.id),
    at: r.at.toISOString(),
    userName: r.user_name,
    kind: isAuditKind(r.kind) ? r.kind : 'settings',
    summary: r.summary,
  }))
}

/** Everyone who has ever appeared in the journal, for the user filter. */
export async function listAuditUsers(): Promise<{ id: string; name: string }[]> {
  await ensureTable()
  const { rows } = await pool.query<{ user_id: string; user_name: string }>(
    `select distinct on (user_id) user_id, user_name from app_audit_log
      where user_id is not null
      order by user_id, at desc`,
  )
  return rows.map((r) => ({ id: r.user_id, name: r.user_name })).sort((a, b) => a.name.localeCompare(b.name, 'ru'))
}
