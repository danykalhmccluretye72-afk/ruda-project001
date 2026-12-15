'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import type { ActionState } from '@/app/actions'
import { audited, recordAudit } from '@/lib/audit-log'
import { assertAdmin } from '@/lib/session'
import { normalizeProxyUrl, saveTelegramSettings, telegramTransport } from '@/lib/telegram/config'
import { sendShiftReportNow } from '@/lib/telegram/dispatch'
import { type ConnectionCheck, checkTelegramConnection } from '@/lib/telegram/send'

const settingsSchema = z.object({
  enabled: z.boolean(),
  token: z
    .string()
    .trim()
    .max(200)
    .refine((v) => v === '' || /^\d{5,20}:[A-Za-z0-9_-]{30,100}$/.test(v), 'Неверный формат токена бота'),
  chatId: z
    .string()
    .trim()
    .max(64)
    .refine((v) => v === '' || /^-?\d{1,20}$/.test(v) || /^@[A-Za-z0-9_]{4,64}$/.test(v), 'ID чата — число (например -100…) или @username'),
  threadId: z
    .string()
    .trim()
    .max(20)
    .refine((v) => v === '' || /^\d{1,20}$/.test(v), 'ID темы — целое число'),
  delayMin: z.coerce.number().int('Задержка — целое число минут').min(0).max(120, 'Задержка — от 0 до 120 минут'),
  apiUrl: z
    .string()
    .trim()
    .max(300)
    .refine((v) => v === '' || isUrl(v, ['https:']), 'Адрес API — ссылка вида https://…'),
  proxyUrl: z
    .string()
    .trim()
    .max(500)
    .transform(normalizeProxyUrl)
    .refine(
      (v) => v === '' || isUrl(v, ['http:', 'https:', 'socks5:', 'socks:'], true),
      'Прокси — socks5://user:pass@host:port, socks5://host:port:user:pass или http://host:port',
    ),
  clearProxy: z.boolean(),
})

function isUrl(value: string, protocols: string[], needsPort = false) {
  try {
    const u = new URL(value)
    return protocols.includes(u.protocol) && Boolean(u.hostname) && (!needsPort || Boolean(u.port))
  } catch {
    return false
  }
}

const text = (formData: FormData, key: string) => {
  const value = formData.get(key)
  return typeof value === 'string' ? value : ''
}

export async function updateTelegramSettings(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await assertAdmin()
  const parsed = settingsSchema.safeParse({
    enabled: formData.get('enabled') === 'on',
    token: text(formData, 'token'),
    chatId: text(formData, 'chatId'),
    threadId: text(formData, 'threadId'),
    delayMin: text(formData, 'delayMin') || '5',
    apiUrl: text(formData, 'apiUrl'),
    proxyUrl: text(formData, 'proxyUrl'),
    clearProxy: formData.get('clearProxy') === 'on',
  })
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? 'Проверьте поля' }

  const { token, proxyUrl, clearProxy, apiUrl, ...rest } = parsed.data
  try {
    await saveTelegramSettings(
      {
        ...rest,
        token: token || undefined,
        apiUrl: apiUrl.replace(/\/+$/, ''),
        proxyUrl: proxyUrl ? proxyUrl : clearProxy ? null : undefined,
      },
      user.email ?? user.id,
    )
  } catch {
    return { ok: false, message: 'Не удалось сохранить настройки Telegram' }
  }
  revalidatePath('/settings')
  return audited(
    'settings',
    { ok: true, message: 'Настройки Telegram сохранены' },
    `Изменены настройки Telegram: отправка ${rest.enabled ? 'включена' : 'выключена'}, задержка ${rest.delayMin} мин${token ? ', токен бота заменён' : ''}${proxyUrl ? ', прокси заменён' : clearProxy ? ', прокси убран' : ''}`,
  )
}

export async function checkTelegramConnectionNow(): Promise<ConnectionCheck> {
  await assertAdmin()
  try {
    return await checkTelegramConnection(await telegramTransport())
  } catch {
    return { ok: false, steps: [{ label: 'Настройки', ok: false, detail: 'не удалось прочитать настройки' }] }
  }
}

export async function sendTelegramReportNow(): Promise<{ ok: true } | { ok: false; error: string }> {
  await assertAdmin()
  try {
    await sendShiftReportNow()
    revalidatePath('/settings')
    await recordAudit('settings', 'Отчёт смены отправлен в Telegram вручную')
    return { ok: true }
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : 'Не удалось отправить отчёт' }
  }
}
