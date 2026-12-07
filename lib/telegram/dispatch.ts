import 'server-only'
import { pool } from '@/lib/db'
import { getShift, shiftBounds } from '@/lib/shift'
import { telegramConfig } from './config'
import { renderShiftReport } from './report-image'
import { sendTelegramPhoto } from './send'

const SEND_WINDOW_MS = 3 * 60 * 60 * 1000
const MAX_ATTEMPTS = 10

let tablePromise: Promise<unknown> | null = null

function ensureTable() {
  tablePromise ??= pool
    .query(
      `create table if not exists telegram_shift_posts (
        shift_date date not null,
        shift_no smallint not null,
        status text not null default 'pending',
        attempts integer not null default 0,
        last_attempt_at timestamptz,
        sent_at timestamptz,
        message_id bigint,
        last_error text,
        primary key (shift_date, shift_no)
      )`,
    )
    .catch((error) => {
      tablePromise = null
      throw error
    })
  return tablePromise
}

export type TickResult =
  | { status: 'disabled' | 'waiting' | 'skipped' }
  | { status: 'sent'; messageId: number | null }
  | { status: 'failed'; error: string }

/** Вызывается раз в минуту: публикует отчёт один раз в начале каждой смены. */
export async function runShiftTick(now = new Date()): Promise<TickResult> {
  const config = await telegramConfig()
  if (!config) return { status: 'disabled' }

  const shift = getShift(now)
  const elapsed = now.getTime() - shiftBounds(shift).start.getTime()
  if (elapsed < config.delayMin * 60_000 || elapsed > SEND_WINDOW_MS) return { status: 'waiting' }

  await ensureTable()
  // Atomic claim: survives restarts and several app instances, and retries failures no more than every 3 minutes.
  const claim = await pool.query(
    `insert into telegram_shift_posts (shift_date, shift_no, attempts, last_attempt_at)
     values ($1, $2, 1, now())
     on conflict (shift_date, shift_no) do update
       set attempts = telegram_shift_posts.attempts + 1, last_attempt_at = now()
       where telegram_shift_posts.status <> 'sent'
         and telegram_shift_posts.attempts < $3
         and telegram_shift_posts.last_attempt_at < now() - interval '3 minutes'
     returning attempts`,
    [shift.date, shift.shift, MAX_ATTEMPTS],
  )
  if (!claim.rowCount) return { status: 'skipped' }

  try {
    const { png, caption } = await renderShiftReport(now)
    const messageId = await sendTelegramPhoto(config, png, caption)
    await pool.query(
      `update telegram_shift_posts set status = 'sent', sent_at = now(), message_id = $3, last_error = null
       where shift_date = $1 and shift_no = $2`,
      [shift.date, shift.shift, messageId],
    )
    return { status: 'sent', messageId }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    await pool.query(`update telegram_shift_posts set last_error = $3 where shift_date = $1 and shift_no = $2`, [
      shift.date,
      shift.shift,
      message.slice(0, 500),
    ])
    console.error('[telegram] Не удалось отправить отчёт смены:', message)
    return { status: 'failed', error: message }
  }
}

/** Ручная отправка из админки; не отмечает смену, чтобы плановая публикация всё равно прошла. */
export async function sendShiftReportNow() {
  const config = await telegramConfig()
  if (!config) throw new Error('Бот не настроен или выключен: укажите токен и чат в «Настройках»')
  const { png, caption } = await renderShiftReport(new Date())
  return sendTelegramPhoto(config, png, caption)
}

export type TelegramPost = {
  shiftDate: string
  shiftNo: number
  status: string
  attempts: number
  sentAt: Date | null
  lastError: string | null
}

export async function getRecentTelegramPosts(limit = 10): Promise<TelegramPost[]> {
  await ensureTable()
  const { rows } = await pool.query(
    `select to_char(shift_date, 'YYYY-MM-DD') as "shiftDate", shift_no as "shiftNo", status, attempts,
            sent_at as "sentAt", last_error as "lastError"
     from telegram_shift_posts order by shift_date desc, shift_no desc limit $1`,
    [limit],
  )
  return rows
}
