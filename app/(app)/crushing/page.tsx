import { CrushingEventsEditor } from '@/components/crushing-events-editor'
import { CrushingForm } from '@/components/crushing-form'
import { CrushingTable } from '@/components/crushing-table'
import { PageHeader } from '@/components/page-header'
import { ShiftPicker } from '@/components/shift-picker'
import { getShiftCrushingEvents } from '@/lib/crushing-events'
import { getLoaders, getRecentCrushing, getStockpiles } from '@/lib/queries'
import { requireOperatorPage } from '@/lib/session'
import { getShift, parseShiftKey } from '@/lib/shift'

export const dynamic = 'force-dynamic'

export default async function CrushingPage({
  searchParams,
}: {
  searchParams: Promise<{ date?: string; shift?: string }>
}) {
  await requireOperatorPage()
  const params = await searchParams
  const current = getShift(new Date())
  const selected = parseShiftKey(params.date, params.shift) ?? current

  const [piles, loaders, ops, events] = await Promise.all([
    getStockpiles({ activeOnly: true }),
    getLoaders({ activeOnly: true }),
    getRecentCrushing(),
    getShiftCrushingEvents(selected),
  ])

  return (
    <>
      <PageHeader
        title="Дробление"
        description="Руда списывается с исходных штабелей и приходуется на целевой. Тоннаж = ковши × вес ковша погрузчика."
      />
      <div className="mb-6">
        <ShiftPicker path="/crushing" value={selected} current={current} />
      </div>
      <div className="mb-6">
        <CrushingEventsEditor shift={selected} events={events} />
      </div>
      <div className="grid gap-6 lg:grid-cols-[400px_1fr]">
        <CrushingForm stockpiles={piles} loaders={loaders} />
        <CrushingTable ops={ops} />
      </div>
    </>
  )
}
