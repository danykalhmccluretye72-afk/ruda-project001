import 'server-only'
import { type Dispatcher, FormData, ProxyAgent, Socks5ProxyAgent, fetch } from 'undici'
import { describeProxy, type TelegramConfig } from './config'

type TelegramResponse<T> = { ok: boolean; description?: string; result?: T }
type Transport = { token: string; apiUrl: string; proxyUrl?: string }

const dispatchers = new Map<string, Dispatcher>()

function dispatcherFor(proxyUrl?: string): Dispatcher | undefined {
  if (!proxyUrl) return undefined
  let agent = dispatchers.get(proxyUrl)
  if (!agent) {
    const protocol = new URL(proxyUrl).protocol
    agent =
      protocol === 'socks5:' || protocol === 'socks:'
        ? new Socks5ProxyAgent(proxyUrl)
        : new ProxyAgent({ uri: proxyUrl, proxyTunnel: true })
    dispatchers.set(proxyUrl, agent)
  }
  return agent
}

const NETWORK_REASONS: Record<string, string> = {
  ENOTFOUND: 'адрес не найден (DNS)',
  EAI_AGAIN: 'ошибка DNS',
  ECONNREFUSED: 'соединение отклонено',
  ECONNRESET: 'соединение сброшено',
  ETIMEDOUT: 'таймаут соединения',
  EHOSTUNREACH: 'хост недоступен',
  ENETUNREACH: 'сеть недоступна',
  UND_ERR_CONNECT_TIMEOUT: 'таймаут соединения',
  UND_ERR_SOCKET: 'ошибка сокета',
  CERT_HAS_EXPIRED: 'просрочен TLS-сертификат',
  DEPTH_ZERO_SELF_SIGNED_CERT: 'самоподписанный TLS-сертификат',
}

/** Причина без URL: в адресе запроса есть токен бота, поэтому исходный текст ошибки не показываем. */
function networkReason(error: unknown) {
  if (error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError')) return 'таймаут'
  let current: unknown = error
  for (let depth = 0; depth < 5 && current instanceof Error; depth++) {
    const code = (current as Error & { code?: string }).code
    if (code && NETWORK_REASONS[code]) return NETWORK_REASONS[code]
    if (/407|proxy auth/i.test(current.message)) return 'прокси требует логин и пароль (407)'
    if (/socks/i.test(current.message)) return 'ошибка SOCKS-прокси'
    if (/proxy/i.test(current.message)) return 'ошибка прокси'
    if (code) return `код ${code}`
    current = current.cause
  }
  return 'нет соединения'
}

async function callTelegram<T>(
  t: Transport,
  method: string,
  body?: FormData,
  timeoutMs = 30_000,
): Promise<T | undefined> {
  const route = t.proxyUrl ? `через прокси ${describeProxy(t.proxyUrl)}` : `напрямую к ${new URL(t.apiUrl).host}`
  let res: Awaited<ReturnType<typeof fetch>>
  try {
    res = await fetch(`${t.apiUrl}/bot${t.token}/${method}`, {
      method: body ? 'POST' : 'GET',
      body,
      dispatcher: dispatcherFor(t.proxyUrl),
      signal: AbortSignal.timeout(timeoutMs),
    })
  } catch (error) {
    throw new Error(`Telegram API недоступен (${networkReason(error)}), ${route}.`)
  }

  const data = (await res.json().catch(() => null)) as TelegramResponse<T> | null
  if (!res.ok || !data?.ok) {
    if (res.status === 401) throw new Error('Telegram: неверный токен бота (401).')
    throw new Error(`Telegram: ${data?.description ?? `HTTP ${res.status}`}`)
  }
  return data.result
}

export async function sendTelegramPhoto(config: TelegramConfig, png: Buffer, caption: string) {
  const form = new FormData()
  form.set('chat_id', config.chatId)
  if (config.threadId) form.set('message_thread_id', config.threadId)
  form.set('caption', caption.slice(0, 1024))
  form.set('photo', new Blob([new Uint8Array(png)], { type: 'image/png' }), 'shift-report.png')

  const result = await callTelegram<{ message_id: number }>(config, 'sendPhoto', form)
  return result?.message_id ?? null
}

export type ConnectionCheck = {
  ok: boolean
  steps: { label: string; ok: boolean; detail: string }[]
}

export async function checkTelegramConnection(t: Partial<Transport> & { chatId?: string }): Promise<ConnectionCheck> {
  const steps: ConnectionCheck['steps'] = []
  const apiUrl = t.apiUrl ?? 'https://api.telegram.org'
  steps.push({
    label: 'Маршрут',
    ok: true,
    detail: t.proxyUrl ? `через прокси ${describeProxy(t.proxyUrl)} → ${new URL(apiUrl).host}` : `напрямую → ${new URL(apiUrl).host}`,
  })
  if (!t.token) {
    steps.push({ label: 'Бот', ok: false, detail: 'токен бота не задан' })
    return { ok: false, steps }
  }
  const transport = { token: t.token, apiUrl, proxyUrl: t.proxyUrl }

  const started = Date.now()
  try {
    const me = await callTelegram<{ username?: string; first_name?: string }>(transport, 'getMe', undefined, 15_000)
    steps.push({
      label: 'Бот',
      ok: true,
      detail: `@${me?.username ?? me?.first_name ?? '?'}, ответ за ${Date.now() - started} мс`,
    })
  } catch (error) {
    steps.push({ label: 'Бот', ok: false, detail: error instanceof Error ? error.message : 'ошибка' })
    return { ok: false, steps }
  }

  if (!t.chatId) {
    steps.push({ label: 'Чат', ok: false, detail: 'ID чата не задан' })
    return { ok: false, steps }
  }
  try {
    const form = new FormData()
    form.set('chat_id', t.chatId)
    const chat = await callTelegram<{ title?: string; username?: string; type?: string }>(transport, 'getChat', form, 15_000)
    steps.push({ label: 'Чат', ok: true, detail: chat?.title ?? (chat?.username ? `@${chat.username}` : (chat?.type ?? 'доступен')) })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'ошибка'
    steps.push({
      label: 'Чат',
      ok: false,
      detail: /chat not found/i.test(message) ? 'чат не найден — добавьте бота в чат и проверьте ID' : message,
    })
    return { ok: false, steps }
  }
  return { ok: true, steps }
}
