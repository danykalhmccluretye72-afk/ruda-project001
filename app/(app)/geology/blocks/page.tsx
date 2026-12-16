import type { Metadata } from 'next'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { BlockRegistry } from '@/components/geology/block-registry'
import { NewBlockDialog } from '@/components/geology/new-block-dialog'
import { listBlocks } from '@/lib/geology/data'
import { overlapsPeriod, summarizeBlock } from '@/lib/geology/model'
import { requireGeologistPage } from '@/lib/session'

export const metadata: Metadata = { title: 'Эксплуатационные блоки' }

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/
const asDate = (v: string | string[] | undefined) => (typeof v === 'string' && DATE_RE.test(v) ? v : null)

export default async function BlocksPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireGeologistPage()
  const sp = await searchParams
  const from = asDate(sp.from)
  const to = asDate(sp.to)
  const blocks = await listBlocks()
  const rows = blocks.filter((b) => overlapsPeriod(b, from, to)).map(summarizeBlock)
  const areas = [...new Set(blocks.map((b) => b.area))].sort((a, b) => a.localeCompare(b, 'ru'))
  const periodQuery = new URLSearchParams({ ...(from ? { from } : {}), ...(to ? { to } : {}) }).toString()

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div className="flex flex-col gap-1">
          <h1 className="text-2xl font-semibold tracking-tight text-balance">Реестр эксплуатационных блоков</h1>
          <p className="text-sm text-muted-foreground text-pretty">
            Контроль содержаний Au и Ag по цепочке от проекта до МОФ.
          </p>
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <form className="flex items-end gap-2" aria-label="Период">
            <div className="flex flex-col gap-1">
              <Label htmlFor="p-from" className="text-xs text-muted-foreground">
                Период с
              </Label>
              <Input id="p-from" name="from" type="date" defaultValue={from ?? ''} className="w-40" />
            </div>
            <div className="flex flex-col gap-1">
              <Label htmlFor="p-to" className="text-xs text-muted-foreground">
                по
              </Label>
              <Input id="p-to" name="to" type="date" defaultValue={to ?? ''} className="w-40" />
            </div>
            <Button type="submit" variant="outline">
              Применить
            </Button>
          </form>
          <NewBlockDialog areas={areas} />
        </div>
      </header>
      <BlockRegistry rows={rows} areas={areas} periodQuery={periodQuery} />
    </div>
  )
}
