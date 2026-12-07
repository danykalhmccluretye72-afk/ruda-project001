import { isValidTickAuth } from '@/lib/telegram/config'
import { runShiftTick } from '@/lib/telegram/dispatch'

export const dynamic = 'force-dynamic'

export async function POST(request: Request) {
  if (!isValidTickAuth(request.headers.get('authorization'))) {
    return Response.json({ error: 'Forbidden' }, { status: 403 })
  }
  const result = await runShiftTick()
  return Response.json(result, { status: result.status === 'failed' ? 502 : 200 })
}
