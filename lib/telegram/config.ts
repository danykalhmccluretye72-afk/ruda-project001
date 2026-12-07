import 'server-only'
import { createHmac, timingSafeEqual } from 'node:crypto'
import { pool } from '@/lib/db'

export type TelegramConfig = {
  token: string
  chatId: string
  threadId?: string
  apiUrl: string
  delayMin: number
}

export type TelegramSettingsView = {
  enabled: boolean
  hasToken: boolean
  tokenHint: string
  tokenFromEnv: boolean
  chatId: string
  threadId: string
  delayMin: number
}

type SettingsRow = {
  enabled: boolean
  bot_token: string | null
  chat_id: string | null
  thread_id: string | null
  delay_min: number | null
}

let tablePromise: Promise<unknown> | null = null

function ensureSettingsTable() {
  tablePromise ??= pool
    .query(
      `create table if not exists telegram_settings (
        id smallint primary key default 1 check (id = 1),
        enabled boolean not null default true,
        bot_token text,
        chat_id text,
        thread_id text,
        delay_min smallint,
        updated_at timestamptz not null default now(),
        updated_by text
      )`,
    )
    .catch((error) => {
      tablePromise = null
      throw error
    })
  return tablePromise
}

const clampDelay = (value: unknown) => {
  const n = Number(value)
  return Number.isFinite(n) ? Math.min(120, Math.max(0, Math.round(n))) : 5
}

const env = (key: string) => process.env[key]?.trim() || undefined

async function readRow(): Promise<SettingsRow | null> {
  await ensureSettingsTable()
  const { rows } = await pool.query<SettingsRow>(
    'select enabled, bot_token, chat_id, thread_id, delay_min from telegram_settings where id = 1',
  )
  return rows[0] ?? null
}

/** Значения из «Настроек» имеют приоритет; пустые поля берутся из .env. */
async function resolve() {
  const row = await readRow()
  const dbToken = row?.bot_token?.trim() || undefined
  return {
    enabled: row?.enabled ?? true,
    token: dbToken ?? env('TELEGRAM_BOT_TOKEN'),
    tokenFromEnv: !dbToken && Boolean(env('TELEGRAM_BOT_TOKEN')),
    chatId: row?.chat_id?.trim() || env('TELEGRAM_CHAT_ID'),
    threadId: row?.thread_id?.trim() || env('TELEGRAM_THREAD_ID'),
    delayMin: clampDelay(row?.delay_min ?? env('TELEGRAM_DELAY_MIN') ?? 5),
  }
}

export async function telegramConfig(): Promise<TelegramConfig | null> {
  const s = await resolve()
  if (!s.enabled || !s.token || !s.chatId) return null
  return {
    token: s.token,
    chatId: s.chatId,
    threadId: s.threadId,
    apiUrl: (env('TELEGRAM_API_URL') || 'https://api.telegram.org').replace(/\/+$/, ''),
    delayMin: s.delayMin,
  }
}

export async function getTelegramSettingsView(): Promise<TelegramSettingsView> {
  const s = await resolve()
  return {
    enabled: s.enabled,
    hasToken: Boolean(s.token),
    tokenHint: s.token ? `${s.token.split(':')[0]}:…${s.token.slice(-4)}` : '',
    tokenFromEnv: s.tokenFromEnv,
    chatId: s.chatId ?? '',
    threadId: s.threadId ?? '',
    delayMin: s.delayMin,
  }
}

export async function saveTelegramSettings(
  input: { enabled: boolean; token?: string; chatId: string; threadId: string; delayMin: number },
  updatedBy: string,
) {
  await ensureSettingsTable()
  await pool.query(
    `insert into telegram_settings (id, enabled, bot_token, chat_id, thread_id, delay_min, updated_at, updated_by)
     values (1, $1, $2, $3, $4, $5, now(), $6)
     on conflict (id) do update set
       enabled = excluded.enabled,
       bot_token = coalesce(excluded.bot_token, telegram_settings.bot_token),
       chat_id = excluded.chat_id,
       thread_id = excluded.thread_id,
       delay_min = excluded.delay_min,
       updated_at = now(),
       updated_by = excluded.updated_by`,
    [input.enabled, input.token ?? null, input.chatId || null, input.threadId || null, input.delayMin, updatedBy],
  )
}

/** Секрет внутреннего маршрута рассылки; выводится из BETTER_AUTH_SECRET, отдельно хранить не нужно. */
export function telegramTickSecret() {
  const base = process.env.BETTER_AUTH_SECRET
  if (!base) return null
  return createHmac('sha256', base).update('telegram-shift-tick').digest('hex')
}

export function isValidTickAuth(header: string | null) {
  const secret = telegramTickSecret()
  if (!secret || !header?.startsWith('Bearer ')) return false
  const given = Buffer.from(header.slice(7))
  const expected = Buffer.from(secret)
  return given.length === expected.length && timingSafeEqual(given, expected)
}
