import 'server-only'
import { createHmac, timingSafeEqual } from 'node:crypto'
import { pool } from '@/lib/db'

export type TelegramConfig = {
  token: string
  chatId: string
  threadId?: string
  apiUrl: string
  proxyUrl?: string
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
  apiUrl: string
  hasProxy: boolean
  proxyHint: string
  proxyFromEnv: boolean
}

type SettingsRow = {
  enabled: boolean
  bot_token: string | null
  chat_id: string | null
  thread_id: string | null
  delay_min: number | null
  api_url: string | null
  proxy_url: string | null
}

export const DEFAULT_TELEGRAM_API_URL = 'https://api.telegram.org'

const isPort = (v: string) => /^\d{1,5}$/.test(v)

/**
 * Приводит прокси к виду scheme://user:pass@host:port.
 * Принимает также форматы продавцов прокси: host:port:user:pass и user:pass:host:port.
 */
export function normalizeProxyUrl(raw: string) {
  const value = raw.trim()
  if (!value) return ''
  const match = /^([a-z0-9]+):\/\/(.*)$/i.exec(value)
  const scheme = match ? match[1].toLowerCase() : 'socks5'
  const rest = match ? match[2] : value
  if (rest.includes('@')) return `${scheme}://${rest}`
  const parts = rest.split(':')
  if (parts.length === 2 && isPort(parts[1])) return `${scheme}://${rest}`
  if (parts.length === 4) {
    const enc = encodeURIComponent
    if (isPort(parts[1])) {
      const [host, port, user, pass] = parts
      return `${scheme}://${enc(user)}:${enc(pass)}@${host}:${port}`
    }
    if (isPort(parts[3])) {
      const [user, pass, host, port] = parts
      return `${scheme}://${enc(user)}:${enc(pass)}@${host}:${port}`
    }
  }
  return value
}

/** Хост и порт прокси без логина и пароля — для показа в интерфейсе. */
export function describeProxy(proxyUrl: string) {
  try {
    const u = new URL(proxyUrl)
    return `${u.protocol}//${u.username ? '***@' : ''}${u.host}`
  } catch {
    return 'задан'
  }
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
      );
      alter table telegram_settings add column if not exists api_url text;
      alter table telegram_settings add column if not exists proxy_url text;`,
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
    'select enabled, bot_token, chat_id, thread_id, delay_min, api_url, proxy_url from telegram_settings where id = 1',
  )
  return rows[0] ?? null
}

/** Значения из «Настроек» имеют приоритет; пустые поля берутся из .env. */
async function resolve() {
  const row = await readRow()
  const dbToken = row?.bot_token?.trim() || undefined
  const dbProxy = row?.proxy_url?.trim() || undefined
  return {
    apiUrl: (row?.api_url?.trim() || env('TELEGRAM_API_URL') || DEFAULT_TELEGRAM_API_URL).replace(/\/+$/, ''),
    proxyUrl: normalizeProxyUrl(dbProxy ?? env('TELEGRAM_PROXY_URL') ?? '') || undefined,
    proxyFromEnv: !dbProxy && Boolean(env('TELEGRAM_PROXY_URL')),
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
    apiUrl: s.apiUrl,
    proxyUrl: s.proxyUrl,
    delayMin: s.delayMin,
  }
}

/** Транспорт для проверки соединения: нужен только токен, чат и флаг «включено» не обязательны. */
export async function telegramTransport() {
  const s = await resolve()
  return { token: s.token, apiUrl: s.apiUrl, proxyUrl: s.proxyUrl, chatId: s.chatId }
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
    apiUrl: s.apiUrl,
    hasProxy: Boolean(s.proxyUrl),
    proxyHint: s.proxyUrl ? describeProxy(s.proxyUrl) : '',
    proxyFromEnv: s.proxyFromEnv,
  }
}

export async function saveTelegramSettings(
  input: {
    enabled: boolean
    token?: string
    chatId: string
    threadId: string
    delayMin: number
    apiUrl: string
    /** undefined — не менять, null — удалить, строка — заменить. */
    proxyUrl?: string | null
  },
  updatedBy: string,
) {
  await ensureSettingsTable()
  await pool.query(
    `insert into telegram_settings
       (id, enabled, bot_token, chat_id, thread_id, delay_min, api_url, proxy_url, updated_at, updated_by)
     values (1, $1, $2, $3, $4, $5, $6, $7, now(), $8)
     on conflict (id) do update set
       enabled = excluded.enabled,
       bot_token = coalesce(excluded.bot_token, telegram_settings.bot_token),
       chat_id = excluded.chat_id,
       thread_id = excluded.thread_id,
       delay_min = excluded.delay_min,
       api_url = excluded.api_url,
       proxy_url = case when $9 then excluded.proxy_url else telegram_settings.proxy_url end,
       updated_at = now(),
       updated_by = excluded.updated_by`,
    [
      input.enabled,
      input.token ?? null,
      input.chatId || null,
      input.threadId || null,
      input.delayMin,
      input.apiUrl || null,
      input.proxyUrl ?? null,
      updatedBy,
      input.proxyUrl !== undefined,
    ],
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
