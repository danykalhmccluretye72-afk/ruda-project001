import { TelegramCheckButton } from '@/components/telegram-check-button'
import { TelegramSendButton } from '@/components/telegram-send-button'
import { TelegramSettingsForm } from '@/components/telegram-settings-form'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { formatShiftDate, shiftHours } from '@/lib/shift'
import { getTelegramSettingsView } from '@/lib/telegram/config'
import { getRecentTelegramPosts } from '@/lib/telegram/dispatch'
import { formatDateTime } from '@/lib/utils'

export async function TelegramSettingsSection() {
  const [settings, posts] = await Promise.all([getTelegramSettingsView(), getRecentTelegramPosts(8)])
  const active = settings.enabled && settings.hasToken && Boolean(settings.chatId)

  return (
    <section id="telegram" aria-labelledby="telegram-title" className="flex scroll-mt-6 flex-col gap-4">
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <Card>
          <CardHeader>
            <div className="flex items-center justify-between gap-3">
              <CardTitle id="telegram-title">Отчёт в Telegram</CardTitle>
              {active ? (
                <Badge>включено</Badge>
              ) : (
                <Badge variant="outline">{settings.enabled ? 'не настроено' : 'выключено'}</Badge>
              )}
            </div>
            <CardDescription className="leading-relaxed">
              В начале каждой смены (07:00 и 19:00 по Хабаровску) бот публикует в чат картинку: шихта по сменам и остатки
              по активным штабелям. Бота нужно добавить в чат.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-6">
            <TelegramSettingsForm settings={settings} />
            <div className="border-t border-border pt-4">
              <TelegramCheckButton />
            </div>
            <div className="flex flex-col gap-2 border-t border-border pt-4">
              <TelegramSendButton disabled={!active} />
              <p className="text-xs leading-relaxed text-muted-foreground">
                Отправляет текущее состояние для проверки и не отменяет плановую публикацию смены.
              </p>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Последние публикации</CardTitle>
          </CardHeader>
          <CardContent>
            {posts.length === 0 ? (
              <p className="py-6 text-center text-sm text-muted-foreground">Публикаций пока не было.</p>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Смена</TableHead>
                    <TableHead>Статус</TableHead>
                    <TableHead>Отправлено</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {posts.map((p) => (
                    <TableRow key={`${p.shiftDate}-${p.shiftNo}`}>
                      <TableCell className="whitespace-nowrap">
                        {formatShiftDate(p.shiftDate)}, см. {p.shiftNo} ({shiftHours(p.shiftNo === 1 ? 1 : 2)})
                      </TableCell>
                      <TableCell title={p.lastError ?? undefined}>
                        {p.status === 'sent' ? (
                          <Badge>отправлено</Badge>
                        ) : (
                          <Badge variant="outline" className="text-destructive">
                            ошибка, попыток: {p.attempts}
                          </Badge>
                        )}
                      </TableCell>
                      <TableCell className="whitespace-nowrap font-mono text-xs">
                        {p.sentAt ? formatDateTime(p.sentAt) : '—'}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>
      </div>

      <details className="rounded-lg border border-border bg-card">
        <summary className="cursor-pointer px-6 py-4 text-sm font-medium">Предпросмотр картинки</summary>
        <div className="px-6 pb-6">
          {/* eslint-disable-next-line @next/next/no-img-element -- dynamic PNG from our own route */}
          <img
            src="/api/telegram/preview"
            alt="Предпросмотр отчёта для Telegram: шихта по сменам и остатки по штабелям"
            loading="lazy"
            className="w-full max-w-5xl rounded-md border border-border"
          />
        </div>
      </details>
    </section>
  )
}
