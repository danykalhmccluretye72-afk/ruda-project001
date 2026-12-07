import Link from 'next/link'
import { ArrowLeft } from 'lucide-react'
import { NarrativeReport } from '@/components/narrative-report'
import { PageHeader } from '@/components/page-header'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { requireOperatorPage } from '@/lib/session'
import { getShift, parseShiftKey } from '@/lib/shift'
import { buildDayNarrative, buildShiftNarrative } from '@/lib/shift-narrative'

export const dynamic = 'force-dynamic'

const fieldClass = 'h-9 rounded-md border border-input bg-background px-3 text-sm'

export default async function SummaryPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  await requireOperatorPage()
  const sp = await searchParams
  const current = getShift(new Date())
  const rawDate = typeof sp.date === 'string' ? sp.date : current.date
  const rawShift = typeof sp.shift === 'string' ? sp.shift : String(current.shift)
  const isDay = rawShift === 'day'
  const key = parseShiftKey(rawDate, isDay ? '1' : rawShift) ?? current
  const report = isDay ? await buildDayNarrative(key.date) : await buildShiftNarrative(key)

  return (
    <>
      <PageHeader
        title="Сводка смены и суток"
        description="Построчный отчёт по переделам: план и его исполнение, переключения шихты, подача, дробление, приёмка, корректировки и закрытие смены."
      />
      <Card className="mb-6">
        <CardContent className="pt-6">
          <form method="get" className="flex flex-wrap items-end gap-3">
            <label className="flex flex-col gap-1.5 text-sm">
              <span className="font-medium">Дата</span>
              <input type="date" name="date" defaultValue={key.date} required className={fieldClass} />
            </label>
            <label className="flex flex-col gap-1.5 text-sm">
              <span className="font-medium">Период</span>
              <select name="shift" defaultValue={isDay ? 'day' : String(key.shift)} className={fieldClass}>
                <option value="1">Смена 1 (19:00–07:00)</option>
                <option value="2">Смена 2 (07:00–19:00)</option>
                <option value="day">Сутки</option>
              </select>
            </label>
            <Button type="submit">Показать</Button>
            <Button asChild variant="ghost" className="ml-auto">
              <Link href="/reports">
                <ArrowLeft className="size-4" aria-hidden="true" />
                К отчётам
              </Link>
            </Button>
          </form>
        </CardContent>
      </Card>
      <Card>
        <CardContent className="pt-6">
          <h2 className="sr-only">{report.title}</h2>
          <NarrativeReport report={report} />
        </CardContent>
      </Card>
    </>
  )
}
