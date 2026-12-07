export async function register() {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return
  if (!process.env.TELEGRAM_BOT_TOKEN || !process.env.TELEGRAM_CHAT_ID) return

  const { telegramTickSecret } = await import('./lib/telegram/config')
  const secret = telegramTickSecret()
  if (!secret) {
    console.error('[telegram] BETTER_AUTH_SECRET не задан — рассылка отчётов отключена')
    return
  }

  const globalForTelegram = globalThis as unknown as { telegramTimer?: ReturnType<typeof setInterval> }
  if (globalForTelegram.telegramTimer) return

  // Report rendering needs the React server environment, so the timer calls the app's own route.
  const url = `http://127.0.0.1:${process.env.PORT || 3000}/api/telegram/tick`
  const tick = () =>
    fetch(url, { method: 'POST', headers: { authorization: `Bearer ${secret}` } }).catch((error) =>
      console.error('[telegram] Планировщик не достучался до приложения:', error instanceof Error ? error.message : error),
    )

  setTimeout(tick, 20_000)
  globalForTelegram.telegramTimer = setInterval(tick, 60_000)
  console.log('[telegram] Рассылка отчётов в начале смены включена')
}
