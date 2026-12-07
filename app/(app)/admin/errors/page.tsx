import { ErrorLogView } from '@/components/error-log-view'
import { PageHeader } from '@/components/page-header'
import { ERROR_LOG_LIMIT, listErrors } from '@/lib/error-log'
import { requireAdminPage } from '@/lib/session'

export const dynamic = 'force-dynamic'

export default async function ErrorLogPage() {
  await requireAdminPage()
  const entries = await listErrors()

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Журнал ошибок"
        description={`Последние ${ERROR_LOG_LIMIT} ошибок сервера: отправка в Telegram, база данных, страницы. Новые сверху, время — Хабаровск.`}
      />
      <ErrorLogView entries={entries} />
    </div>
  )
}
