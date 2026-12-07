'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import type { ActionState } from '@/app/actions'
import { assertAdmin } from '@/lib/session'
import { saveTelegramSettings } from '@/lib/telegram/config'
import { sendShiftReportNow } from '@/lib/telegram/dispatch'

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
})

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
  })
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? 'Проверьте поля' }

  const { token, ...rest } = parsed.data
  try {
    await saveTelegramSettings({ ...rest, token: token || undefined }, user.email ?? user.id)
  } catch {
    return { ok: false, message: 'Не удалось сохранить настройки Telegram' }
  }
  revalidatePath('/settings')
  return { ok: true, message: 'Настройки Telegram сохранены' }
}

export async function sendTelegramReportNow(): Promise<{ ok: true } | { ok: false; error: string }> {
  await assertAdmin()
  try {
    await sendShiftReportNow()
    revalidatePath('/settings')
    return { ok: true }
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : 'Не удалось отправить отчёт' }
  }
}
