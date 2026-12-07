import { PageHeader } from '@/components/page-header'
import { TelegramSendButton } from '@/components/telegram-send-button'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { requireAdminPage } from '@/lib/session'
import { formatShiftDate, shiftHours } from '@/lib/shift'
import { telegramConfig } from '@/lib/telegram/config'
import { getRecentTelegramPosts } from '@/lib/telegram/dispatch'
import { formatDateTime } from '@/lib/utils'

export const dynamic = 'force-dynamic'

const mask = (value: string) => (value.length <= 4 ? value : `…${value.slice(-4)}`)

export default async function TelegramAdminPage() {
  await requireAdminPage()
  const config = telegramConfig()
  const posts = await getRecentTelegramPosts(12)

  return (
    <>
      <PageHeader
        title="Отчёт в Telegram"
        description="В начале каждой смены (07:00 и 19:00 по Хабаровску) бот публикует в чат картинку: шихта по сменам и остатки по активным штабелям."
      />

      <div className="mb-6 grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
        <Card>
          <CardHeader>
            <CardTitle>Настройка</CardTitle>
            <CardDescription>Параметры задаются в файле .env на сервере.</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-4 text-sm">
            <dl className="flex flex-col gap-2">
              <div className="flex items-center justify-between gap-4">
                <dt className="text-muted-foreground">Статус</dt>
                <dd>{config ? <Badge>включено</Badge> : <Badge variant="outline">не настроено</Badge>}</dd>
              </div>
              <div className="flex items-center justify-between gap-4">
                <dt className="text-muted-foreground">Чат</dt>
                <dd className="font-mono">{config ? mask(config.chatId) : '—'}</dd>
              </div>
              <div className="flex items-center justify-between gap-4">
                <dt className="text-muted-foreground">Задержка после начала смены</dt>
                <dd className="font-mono">{config ? `${config.delayMin} мин` : '—'}</dd>
              </div>
            </dl>
            {config ? null : (
              <p className="leading-relaxed text-muted-foreground">
                Задайте <code className="font-mono text-foreground">TELEGRAM_BOT_TOKEN</code> и{' '}
                <code className="font-mono text-foreground">TELEGRAM_CHAT_ID</code> и перезапустите приложение. Инструкция — в
                DEPLOY.md, раздел «Отчёт в Telegram».
              </p>
            )}
            <TelegramSendButton disabled={!config} />
            <p className="text-xs leading-relaxed text-muted-foreground">
              Ручная отправка публикует текущее состояние и не отменяет плановую публикацию смены.
            </p>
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
                    <TableHead>Ошибка</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {posts.map((p) => (
                    <TableRow key={`${p.shiftDate}-${p.shiftNo}`}>
                      <TableCell className="whitespace-nowrap">
                        {formatShiftDate(p.shiftDate)}, смена {p.shiftNo} ({shiftHours(p.shiftNo === 1 ? 1 : 2)})
                      </TableCell>
                      <TableCell>
                        {p.status === 'sent' ? (
                          <Badge>отправлено</Badge>
                        ) : (
                          <Badge variant="outline">попыток: {p.attempts}</Badge>
                        )}
                      </TableCell>
                      <TableCell className="whitespace-nowrap font-mono text-xs">
                        {p.sentAt ? formatDateTime(p.sentAt) : '—'}
                      </TableCell>
                      <TableCell className="max-w-72 truncate text-xs text-destructive" title={p.lastError ?? undefined}>
                        {p.lastError ?? ''}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Предпросмотр</CardTitle>
          <CardDescription>Так картинка выглядит сейчас.</CardDescription>
        </CardHeader>
        <CardContent>
          {/* eslint-disable-next-line @next/next/no-img-element -- dynamic PNG from our own route */}
          <img
            src="/api/telegram/preview"
            alt="Предпросмотр отчёта для Telegram: шихта по сменам и остатки по штабелям"
            className="w-full max-w-5xl rounded-md border border-border"
          />
        </CardContent>
      </Card>
    </>
  )
}
