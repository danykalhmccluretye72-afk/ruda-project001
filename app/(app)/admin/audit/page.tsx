import { AuditLogView } from '@/components/audit-log-view'
import { PageHeader } from '@/components/page-header'
import { AUDIT_LIST_LIMIT, isAuditKind, listAudit, listAuditUsers } from '@/lib/audit-log'
import { requireAdminPage } from '@/lib/session'
import { KHV_OFFSET_MS, shiftDateOffset } from '@/lib/shift'

export const dynamic = 'force-dynamic'

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/

function validDate(value: string | undefined) {
  return value && DATE_RE.test(value) && !Number.isNaN(Date.parse(value)) ? value : null
}

export default async function AuditLogPage({
  searchParams,
}: {
  searchParams: Promise<{ from?: string; to?: string; kind?: string; user?: string }>
}) {
  await requireAdminPage()
  const params = await searchParams

  const today = new Date(Date.now() + KHV_OFFSET_MS).toISOString().slice(0, 10)
  let from = validDate(params.from) ?? shiftDateOffset(today, -6)
  let to = validDate(params.to) ?? today
  if (from > to) [from, to] = [to, from]
  const kind = isAuditKind(params.kind) ? params.kind : null
  const userId = params.user && params.user.length <= 64 ? params.user : null

  const [entries, users] = await Promise.all([listAudit({ from, to, kind, userId }), listAuditUsers()])

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="История изменений"
        description="Кто, когда и что менял в учёте: поступления, подачи, пульт, штабели, пользователи и настройки. Время — Хабаровск."
      />
      <AuditLogView
        entries={entries}
        users={users}
        filters={{ from, to, kind, userId }}
        today={today}
        limit={AUDIT_LIST_LIMIT}
      />
    </div>
  )
}
