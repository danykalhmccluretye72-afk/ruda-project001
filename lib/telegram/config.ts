import { createHmac, timingSafeEqual } from 'node:crypto'

export type TelegramConfig = {
  token: string
  chatId: string
  threadId?: string
  apiUrl: string
  delayMin: number
}

export function telegramConfig(): TelegramConfig | null {
  const token = process.env.TELEGRAM_BOT_TOKEN?.trim()
  const chatId = process.env.TELEGRAM_CHAT_ID?.trim()
  if (!token || !chatId) return null
  const delay = Number(process.env.TELEGRAM_DELAY_MIN ?? 5)
  return {
    token,
    chatId,
    threadId: process.env.TELEGRAM_THREAD_ID?.trim() || undefined,
    apiUrl: (process.env.TELEGRAM_API_URL?.trim() || 'https://api.telegram.org').replace(/\/+$/, ''),
    delayMin: Number.isFinite(delay) ? Math.min(120, Math.max(0, Math.round(delay))) : 5,
  }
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
