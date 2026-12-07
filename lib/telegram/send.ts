import 'server-only'
import type { TelegramConfig } from './config'

type TelegramResponse = { ok: boolean; description?: string; result?: { message_id: number } }

export async function sendTelegramPhoto(config: TelegramConfig, png: Buffer, caption: string) {
  const form = new FormData()
  form.set('chat_id', config.chatId)
  if (config.threadId) form.set('message_thread_id', config.threadId)
  form.set('caption', caption.slice(0, 1024))
  form.set('photo', new Blob([new Uint8Array(png)], { type: 'image/png' }), 'shift-report.png')

  let res: Response
  try {
    res = await fetch(`${config.apiUrl}/bot${config.token}/sendPhoto`, {
      method: 'POST',
      body: form,
      signal: AbortSignal.timeout(30_000),
    })
  } catch (error) {
    // The URL contains the bot token, so never surface the raw fetch error.
    const reason = error instanceof Error && error.name === 'TimeoutError' ? 'таймаут' : 'нет соединения'
    throw new Error(`Telegram API недоступен (${reason}). Проверьте доступ сервера к ${new URL(config.apiUrl).host}.`)
  }

  const data = (await res.json().catch(() => null)) as TelegramResponse | null
  if (!res.ok || !data?.ok) {
    throw new Error(`Telegram: ${data?.description ?? `HTTP ${res.status}`}`)
  }
  return data.result?.message_id ?? null
}
