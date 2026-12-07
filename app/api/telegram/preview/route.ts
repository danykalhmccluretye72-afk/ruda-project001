import { assertAdmin } from '@/lib/session'
import { renderShiftReport } from '@/lib/telegram/report-image'

export const dynamic = 'force-dynamic'

export async function GET() {
  try {
    await assertAdmin()
  } catch {
    return new Response('Forbidden', { status: 403 })
  }
  const { png } = await renderShiftReport(new Date())
  return new Response(new Uint8Array(png), {
    headers: { 'Content-Type': 'image/png', 'Cache-Control': 'no-store' },
  })
}
