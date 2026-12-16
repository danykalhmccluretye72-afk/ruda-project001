import ExcelJS from 'exceljs'
import { getSession } from '@/lib/session'
import { canUseGeologyBlocks, normalizeRole } from '@/lib/roles'
import { getBlock, listBlocks } from '@/lib/geology/data'
import {
  BLOCK_STATUS_LABELS,
  STAGES,
  STAGE_STATUS_LABELS,
  deviation,
  filterBlocks,
  finalFact,
  isBlockStatus,
  isSortKey,
  metalTonnes,
  overlapsPeriod,
  projectValue,
  recordFor,
  sortBlocks,
  stageStatus,
  summarizeBlock,
} from '@/lib/geology/model'

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/

function xlsx(wb: ExcelJS.Workbook, filename: string) {
  return wb.xlsx.writeBuffer().then(
    (buf) =>
      new Response(buf as ArrayBuffer, {
        headers: {
          'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(filename)}`,
          'Cache-Control': 'no-store',
        },
      }),
  )
}

const round = (v: number | null | undefined, d: number) => (v == null ? null : Math.round(v * 10 ** d) / 10 ** d)

export async function GET(request: Request) {
  const session = await getSession()
  if (!session?.user) return new Response('Требуется вход', { status: 401 })
  if (!canUseGeologyBlocks(normalizeRole(session.user.role))) return new Response('Недостаточно прав', { status: 403 })

  const sp = new URL(request.url).searchParams
  const wb = new ExcelJS.Workbook()
  const blockParam = sp.get('block')

  if (blockParam) {
    const id = Number(blockParam)
    const block = Number.isInteger(id) && id > 0 ? await getBlock(id) : null
    if (!block) return new Response('Блок не найден', { status: 404 })
    const ws = wb.addWorksheet('Цепочка')
    ws.columns = [
      { header: '№', width: 5 },
      { header: 'Этап', width: 52 },
      { header: 'Статус', width: 18 },
      { header: 'Au, г/т', width: 10 },
      { header: 'Ag, г/т', width: 10 },
      { header: 'Тоннаж, т', width: 14 },
      { header: 'Проб', width: 8 },
      { header: 'ΔAu от проекта, %', width: 18 },
      { header: 'ΔAg от проекта, %', width: 18 },
      { header: 'Ответственный', width: 22 },
      { header: 'Дата', width: 12 },
      { header: 'Источник', width: 24 },
      { header: 'Комментарий', width: 40 },
    ]
    const pAu = projectValue(block.records, 'au')?.value
    const pAg = projectValue(block.records, 'ag')?.value
    for (const s of STAGES) {
      const r = recordFor(block.records, s.id)
      const st = stageStatus(block.records, s.id)
      const has = r && st !== 'empty'
      ws.addRow([
        s.id,
        s.title,
        STAGE_STATUS_LABELS[st],
        has ? r.au : null,
        has ? r.ag : null,
        has ? r.tonnage : null,
        has ? r.samples : null,
        s.kind === 'fact' && has ? round(deviation(r.au, pAu)?.pct, 1) : null,
        s.kind === 'fact' && has ? round(deviation(r.ag, pAg)?.pct, 1) : null,
        r?.responsible ?? null,
        r?.measuredOn ?? null,
        r?.source ?? null,
        r?.comment ?? null,
      ])
    }
    ws.getRow(1).font = { bold: true }
    const fT = finalFact(block.records, 'tonnage')?.value
    const fAu = finalFact(block.records, 'au')?.value
    const fAg = finalFact(block.records, 'ag')?.value
    ws.addRow([])
    ws.addRow(['', 'Итоговый факт Au, г/т', '', fAu ?? null])
    ws.addRow(['', 'Итоговый факт Ag, г/т', '', null, fAg ?? null])
    ws.addRow(['', 'Металл Au, т', '', round(metalTonnes(fT, fAu), 4)])
    ws.addRow(['', 'Металл Ag, т', '', round(metalTonnes(fT, fAg), 4)])
    return xlsx(wb, `Блок ${block.code}.xlsx`)
  }

  const from = DATE_RE.test(sp.get('from') ?? '') ? sp.get('from') : null
  const to = DATE_RE.test(sp.get('to') ?? '') ? sp.get('to') : null
  const status = sp.get('status')
  const sortKey = sp.get('sort')
  const blocks = await listBlocks()
  const rows = sortBlocks(
    filterBlocks(blocks.filter((b) => overlapsPeriod(b, from, to)).map(summarizeBlock), {
      q: (sp.get('q') ?? '').slice(0, 100),
      status: isBlockStatus(status) ? status : 'all',
      area: sp.get('area') ?? 'all',
    }),
    isSortKey(sortKey) ? sortKey : 'updatedAt',
    sp.get('dir') === 'asc' ? 'asc' : 'desc',
  )
  const ws = wb.addWorksheet('Реестр блоков')
  ws.columns = [
    { header: 'Блок', width: 18 },
    { header: 'Участок', width: 16 },
    { header: 'Статус', width: 22 },
    { header: 'Готовность, %', width: 14 },
    { header: 'ΔAu, г/т', width: 10 },
    { header: 'ΔAg, г/т', width: 10 },
    { header: 'Ответственный', width: 22 },
    { header: 'Период с', width: 12 },
    { header: 'Период по', width: 12 },
    { header: 'Обновлено', width: 20 },
  ]
  for (const r of rows) {
    ws.addRow([
      r.code,
      r.area,
      BLOCK_STATUS_LABELS[r.status],
      Math.round(r.readinessPct),
      round(r.auDev, 3),
      round(r.agDev, 2),
      r.responsible,
      r.periodFrom,
      r.periodTo,
      new Date(r.updatedAt),
    ])
  }
  ws.getRow(1).font = { bold: true }
  return xlsx(wb, 'Реестр эксплуатационных блоков.xlsx')
}
