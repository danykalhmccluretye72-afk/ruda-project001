'use server'

import { revalidatePath } from 'next/cache'
import { clearErrors } from '@/lib/error-log'
import { assertAdmin } from '@/lib/session'

export async function clearErrorLogAction() {
  await assertAdmin()
  await clearErrors()
  revalidatePath('/admin/errors')
}
