'use server'

import { revalidatePath } from 'next/cache'
import { assertAdmin } from '@/lib/session'
import { sendShiftReportNow } from '@/lib/telegram/dispatch'

export async function sendTelegramReportNow(): Promise<{ ok: true } | { ok: false; error: string }> {
  await assertAdmin()
  try {
    await sendShiftReportNow()
    revalidatePath('/admin/telegram')
    return { ok: true }
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : 'Не удалось отправить отчёт' }
  }
}
