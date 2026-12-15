'use server'

import { and, eq, gte, inArray, lte, sql } from 'drizzle-orm'
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { db } from '@/lib/db'
import {
  crushingLines,
  crushingOps,
  crushingPlans,
  crushingPlanTargets,
  loaders,
  monthlyPlans,
  oreFeeds,
  oreReceipts,
  shiftPlanAlts,
  shiftPlans,
  stockpileAdjustments,
  stockpiles,
} from '@/lib/db/schema'
import { MAX_PILES_LIMIT, ensureMonthlyTables, getMonthlyStatus } from '@/lib/monthly-plan'
import { SWITCH_REASON_MAX, SWITCH_REASON_MIN, swapToAltPlan } from '@/lib/plan-switch'
import {
  MAX_BATCH_DAYS,
  formatShift,
  formatShiftDate,
  fromKhvInputValue,
  getShift,
  parseShiftKey,
  shiftBounds,
  shiftDateOffset,
  shiftsInRange,
  type ShiftNo,
} from '@/lib/shift'
import { assertOperator } from '@/lib/session'
import { getBalances, toLoader } from '@/lib/queries'
import { bucketWeightFor, parseBucketMode } from '@/lib/bucket'
import { formatTons } from '@/lib/utils'
import { audited, recordAudit } from '@/lib/audit-log'

export type ActionState = { ok: boolean; message: string } | null

const optionalText = z
  .string()
  .trim()
  .max(200)
  .optional()
  .transform((v) => (v ? v : null))

const occurredAtSchema = z
  .string()
  .optional()
  .transform((v, ctx) => {
    if (!v) return new Date()
    // datetime-local has no zone; the server runs in UTC, so read it as Khabarovsk time.
    const d = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(v) ? fromKhvInputValue(v) : new Date(v)
    if (Number.isNaN(d.getTime())) {
      ctx.addIssue({ code: 'custom', message: 'Некорректная дата' })
      return z.NEVER
    }
    return d
  })

const positiveNumber = (label: string) =>
  z.coerce
    .number({ message: `${label}: введите число` })
    .refine((v) => Number.isFinite(v) && v > 0, `${label}: значение должно быть больше нуля`)

const gradeSchema = z.coerce
  .number({ message: 'Содержание: введите число' })
  .refine((v) => Number.isFinite(v) && v >= 0 && v <= 1000, 'Содержание: от 0 до 1000 г/т')

function revalidateAll() {
  revalidatePath('/', 'layout')
}

function fail(error: z.ZodError): ActionState {
  return { ok: false, message: error.issues[0]?.message ?? 'Ошибка ввода' }
}

async function getActiveStockpile(id: number) {
  const [pile] = await db
    .select({
      id: stockpiles.id,
      name: stockpiles.name,
      auGrade: stockpiles.auGrade,
      bulkDensity: stockpiles.bulkDensity,
      bucketWeightT: stockpiles.bucketWeightT,
    })
    .from(stockpiles)
    .where(and(eq(stockpiles.id, id), eq(stockpiles.isActive, true)))
  return pile ?? null
}

async function pileName(id: number | null) {
  if (id == null) return 'штабель удалён'
  const [pile] = await db.select({ name: stockpiles.name }).from(stockpiles).where(eq(stockpiles.id, id))
  return pile ? `«${pile.name}»` : 'штабель удалён'
}

function densityOf(v: string | null) {
  return v == null ? null : Number(v)
}

function pileBucketOf(pile: { bulkDensity: string | null; bucketWeightT: string | null }) {
  return { bulkDensity: densityOf(pile.bulkDensity), bucketWeightT: densityOf(pile.bucketWeightT) }
}

function noDensityMessage(pileName: string, loaderName: string, mode?: string) {
  if (mode === 'pile') {
    return `У штабеля «${pileName}» не задан вес ковша, а погрузчик «${loaderName}» настроен на вес ковша по штабелю. Укажите его в «Настройках».`
  }
  return `У штабеля «${pileName}» не задан насыпной вес, а погрузчик «${loaderName}» настроен по объёму ковша. Укажите насыпной вес в «Настройках».`
}

/* ---------- Поступление ---------- */

const receiptSchema = z.object({
  stockpileId: z.coerce.number().int().positive({ message: 'Выберите штабель' }),
  occurredAt: occurredAtSchema,
  netWeightT: positiveNumber('Вес нетто').refine((v) => v <= 1000, 'Вес нетто: не более 1000 т на рейс'),
  truckNumber: optionalText,
  ticketNumber: optionalText,
  note: optionalText,
})

export async function addReceipt(_prev: ActionState, formData: FormData): Promise<ActionState> {
  await assertOperator()
  const parsed = receiptSchema.safeParse(Object.fromEntries(formData))
  if (!parsed.success) return fail(parsed.error)
  const data = parsed.data
  const pile = await getActiveStockpile(data.stockpileId)
  if (!pile) return { ok: false, message: 'Штабель не найден' }

  await db.insert(oreReceipts).values({
    stockpileId: data.stockpileId,
    occurredAt: data.occurredAt,
    netWeightT: data.netWeightT.toFixed(3),
    truckNumber: data.truckNumber,
    ticketNumber: data.ticketNumber,
    note: data.note,
  })
  revalidateAll()
  return audited(
    'receipts',
    { ok: true, message: `Поступление ${formatTons(data.netWeightT)} т записано` },
    `Поступление ${formatTons(data.netWeightT)} т на «${pile.name}»${data.truckNumber ? `, машина ${data.truckNumber}` : ''}`,
  )
}

export async function deleteReceipt(formData: FormData) {
  await assertOperator()
  const id = z.coerce.number().int().positive().parse(formData.get('id'))
  const [row] = await db
    .delete(oreReceipts)
    .where(eq(oreReceipts.id, id))
    .returning({ t: oreReceipts.netWeightT, pileId: oreReceipts.stockpileId })
  revalidateAll()
  if (row) await recordAudit('receipts', `Удалено поступление ${formatTons(Number(row.t))} т (${await pileName(row.pileId)})`)
}

/* ---------- Подача ---------- */

const feedSchema = z.object({
  stockpileId: z.coerce.number().int().positive({ message: 'Выберите штабель' }),
  loaderId: z.coerce.number().int().positive({ message: 'Выберите погрузчик' }),
  occurredAt: occurredAtSchema,
  bucketCount: z.coerce
    .number({ message: 'Количество ковшей: введите число' })
    .refine((v) => Math.abs(v * 10 - Math.round(v * 10)) < 1e-6, 'Количество ковшей: не более одного знака после запятой')
    .positive('Количество ковшей должно быть больше нуля')
    .max(10000, 'Количество ковшей: не более 10000 за запись'),
  note: optionalText,
})

export async function addFeed(_prev: ActionState, formData: FormData): Promise<ActionState> {
  await assertOperator()
  const parsed = feedSchema.safeParse(Object.fromEntries(formData))
  if (!parsed.success) return fail(parsed.error)
  const data = parsed.data

  const pile = await getActiveStockpile(data.stockpileId)
  if (!pile) return { ok: false, message: 'Штабель не найден' }
  const [loader] = await db
    .select()
    .from(loaders)
    .where(and(eq(loaders.id, data.loaderId), eq(loaders.isActive, true)))
  if (!loader) return { ok: false, message: 'Погрузчик не найден' }

  const bucketWeight = bucketWeightFor(toLoader(loader), pileBucketOf(pile))
  if (bucketWeight == null) return { ok: false, message: noDensityMessage(pile.name, loader.name, loader.bucketMode) }
  const shift = getShift(data.occurredAt)
  await db.insert(oreFeeds).values({
    stockpileId: data.stockpileId,
    loaderId: loader.id,
    loader: loader.name,
    occurredAt: data.occurredAt,
    bucketCount: data.bucketCount,
    bucketWeightT: bucketWeight.toFixed(3),
    auGrade: pile.auGrade,
    shiftDate: shift.date,
    shiftNo: shift.shift,
    note: data.note,
  })
  revalidateAll()
  return audited(
    'feeds',
    {
      ok: true,
      message: `Подача ${data.bucketCount} ковш. × ${formatTons(bucketWeight)} т = ${formatTons(data.bucketCount * bucketWeight)} т записана в смену ${shift.shift}`,
    },
    `Подача из «${pile.name}»: ${data.bucketCount} ковш. = ${formatTons(data.bucketCount * bucketWeight)} т, погрузчик «${loader.name}», ${formatShift(shift)}`,
  )
}

export async function deleteFeed(formData: FormData) {
  await assertOperator()
  const id = z.coerce.number().int().positive().parse(formData.get('id'))
  const [row] = await db
    .delete(oreFeeds)
    .where(and(eq(oreFeeds.id, id), eq(oreFeeds.feedKind, 'process')))
    .returning({ buckets: oreFeeds.bucketCount, w: oreFeeds.bucketWeightT, pileId: oreFeeds.stockpileId })
  revalidateAll()
  if (row) {
    const tons = Number(row.buckets) * Number(row.w)
    await recordAudit('feeds', `Удалена подача ${row.buckets} ковш. = ${formatTons(tons)} т (${await pileName(row.pileId)})`)
  }
}

/* ---------- Погрузчики ---------- */

const decimalInput = (v: unknown) => (typeof v === 'string' ? v.trim().replace(',', '.') : v)

const loaderSchema = z.discriminatedUnion('bucketMode', [
  z.object({
    bucketMode: z.literal('weight'),
    name: z.string().trim().min(1, 'Укажите название погрузчика').max(100),
    bucketWeightT: z.preprocess(
      decimalInput,
      positiveNumber('Вес ковша').refine((v) => v <= 100, 'Вес ковша: не более 100 т'),
    ),
  }),
  z.object({
    bucketMode: z.literal('volume'),
    name: z.string().trim().min(1, 'Укажите название погрузчика').max(100),
    bucketVolumeM3: z.preprocess(
      decimalInput,
      positiveNumber('Объём ковша').refine((v) => v <= 100, 'Объём ковша: не более 100 м³'),
    ),
  }),
  z.object({
    bucketMode: z.literal('pile'),
    name: z.string().trim().min(1, 'Укажите название погрузчика').max(100),
  }),
])

function loaderValues(data: z.infer<typeof loaderSchema>, previousWeight?: string) {
  if (data.bucketMode === 'weight') {
    return { name: data.name, bucketMode: 'weight', bucketWeightT: data.bucketWeightT.toFixed(3) }
  }
  // Вес ковша погрузчика сохраняется на случай обратного переключения на настройку по весу.
  if (data.bucketMode === 'pile') {
    return { name: data.name, bucketMode: 'pile', bucketWeightT: previousWeight ?? '0' }
  }
  return {
    name: data.name,
    bucketMode: 'volume',
    bucketVolumeM3: data.bucketVolumeM3.toFixed(3),
    bucketWeightT: previousWeight ?? '0',
  }
}

function parseLoaderForm(formData: FormData) {
  return loaderSchema.safeParse({
    bucketMode: parseBucketMode(formData.get('bucketMode')),
    name: formData.get('name') ?? '',
    bucketWeightT: formData.get('bucketWeightT') ?? undefined,
    bucketVolumeM3: formData.get('bucketVolumeM3') ?? undefined,
  })
}

export async function addLoader(_prev: ActionState, formData: FormData): Promise<ActionState> {
  await assertOperator()
  const parsed = parseLoaderForm(formData)
  if (!parsed.success) return fail(parsed.error)
  const inserted = await db
    .insert(loaders)
    .values(loaderValues(parsed.data))
    .onConflictDoNothing({ target: loaders.name })
    .returning({ id: loaders.id })
  if (inserted.length === 0) return { ok: false, message: 'Погрузчик с таким названием уже существует' }
  revalidateAll()
  return audited('loaders', { ok: true, message: `Погрузчик «${parsed.data.name}» добавлен` })
}

export async function updateLoader(_prev: ActionState, formData: FormData): Promise<ActionState> {
  await assertOperator()
  const id = z.coerce.number().int().positive().safeParse(formData.get('id'))
  if (!id.success) return { ok: false, message: 'Погрузчик не найден' }
  const parsed = parseLoaderForm(formData)
  if (!parsed.success) return fail(parsed.error)
  const [current] = await db.select({ w: loaders.bucketWeightT }).from(loaders).where(eq(loaders.id, id.data))
  if (!current) return { ok: false, message: 'Погрузчик не найден' }
  try {
    await db
      .update(loaders)
      .set(loaderValues(parsed.data, current.w))
      .where(eq(loaders.id, id.data))
  } catch {
    return { ok: false, message: 'Погрузчик с таким названием уже существует' }
  }
  revalidateAll()
  return audited(
    'loaders',
    { ok: true, message: 'Погрузчик обновлён. Новая настройка ковша применяется к следующим записям.' },
    `Изменены настройки погрузчика «${parsed.data.name}»`,
  )
}

export async function toggleLoaderActive(formData: FormData) {
  await assertOperator()
  const id = z.coerce.number().int().positive().parse(formData.get('id'))
  const active = formData.get('active') === 'true'
  const [row] = await db
    .update(loaders)
    .set({ isActive: active })
    .where(eq(loaders.id, id))
    .returning({ name: loaders.name })
  revalidateAll()
  if (row) await recordAudit('loaders', `Погрузчик «${row.name}» ${active ? 'включён' : 'выключен'}`)
}

/* ---------- Штабели ---------- */

const stockpileSchema = z.object({
  name: z.string().trim().min(1, 'Укажите название штабеля').max(100),
  initialTonnage: z.coerce
    .number({ message: 'Исходный остаток: введите число' })
    .refine((v) => Number.isFinite(v) && v >= 0, 'Исходный остаток не может быть отрицательным'),
  auGrade: gradeSchema,
  bulkDensity: z.preprocess(
    (v) => {
      const s = decimalInput(v)
      return s === '' || s == null ? null : s
    },
    z.coerce
      .number({ message: 'Насыпной вес: введите число' })
      .refine((v) => Number.isFinite(v) && v > 0 && v <= 10, 'Насыпной вес: от 0 до 10 т/м³')
      .nullable(),
  ),
  bucketWeightT: z.preprocess(
    (v) => {
      const s = decimalInput(v)
      return s === '' || s == null ? null : s
    },
    z.coerce
      .number({ message: 'Вес ковша: введите число' })
      .refine((v) => Number.isFinite(v) && v > 0 && v <= 100, 'Вес ковша: от 0 до 100 т')
      .nullable(),
  ),
})

const optionalFixed = (v: number | null) => (v == null ? null : v.toFixed(3))

export async function addStockpile(_prev: ActionState, formData: FormData): Promise<ActionState> {
  await assertOperator()
  const parsed = stockpileSchema.safeParse(Object.fromEntries(formData))
  if (!parsed.success) return fail(parsed.error)
  const inserted = await db
    .insert(stockpiles)
    .values({
      name: parsed.data.name,
      initialTonnage: parsed.data.initialTonnage.toFixed(3),
      auGrade: parsed.data.auGrade.toFixed(3),
      bulkDensity: optionalFixed(parsed.data.bulkDensity),
      bucketWeightT: optionalFixed(parsed.data.bucketWeightT),
    })
    .onConflictDoNothing({ target: stockpiles.name })
    .returning({ id: stockpiles.id })
  if (inserted.length === 0) return { ok: false, message: 'Штабель с таким названием уже существует' }
  revalidateAll()
  return audited(
    'stockpiles',
    { ok: true, message: `Штабель «${parsed.data.name}» добавлен` },
    `Добавлен штабель «${parsed.data.name}»: ${formatTons(parsed.data.initialTonnage)} т, ${parsed.data.auGrade} г/т`,
  )
}

export async function updateStockpile(_prev: ActionState, formData: FormData): Promise<ActionState> {
  await assertOperator()
  const id = z.coerce.number().int().positive().safeParse(formData.get('id'))
  if (!id.success) return { ok: false, message: 'Штабель не найден' }
  const parsed = stockpileSchema.safeParse(Object.fromEntries(formData))
  if (!parsed.success) return fail(parsed.error)

  try {
    await db
      .update(stockpiles)
      .set({
        name: parsed.data.name,
        initialTonnage: parsed.data.initialTonnage.toFixed(3),
        auGrade: parsed.data.auGrade.toFixed(3),
        bulkDensity: optionalFixed(parsed.data.bulkDensity),
        bucketWeightT: optionalFixed(parsed.data.bucketWeightT),
      })
      .where(eq(stockpiles.id, id.data))
  } catch {
    return { ok: false, message: 'Штабель с таким названием уже существует' }
  }
  revalidateAll()
  return audited(
    'stockpiles',
    { ok: true, message: 'Штабель обновлён' },
    `Изменён штабель «${parsed.data.name}»: исходный остаток ${formatTons(parsed.data.initialTonnage)} т, ${parsed.data.auGrade} г/т`,
  )
}

export async function toggleStockpileActive(formData: FormData) {
  await assertOperator()
  const id = z.coerce.number().int().positive().parse(formData.get('id'))
  const active = formData.get('active') === 'true'
  const [row] = await db
    .update(stockpiles)
    .set({ isActive: active })
    .where(eq(stockpiles.id, id))
    .returning({ name: stockpiles.name })
  revalidateAll()
  if (row) await recordAudit('stockpiles', `Штабель «${row.name}» ${active ? 'возвращён в работу' : 'убран в архив'}`)
}

/** Перенос в «Исторические данные» допускается только при нулевом остатке, чтобы не искажать итоги. */
export async function moveStockpileToHistory(id: number): Promise<ActionState> {
  await assertOperator()
  const pileId = z.coerce.number().int().positive().safeParse(id)
  if (!pileId.success) return { ok: false, message: 'Штабель не найден' }
  const pile = (await getBalances()).find((b) => b.id === pileId.data)
  if (!pile) return { ok: false, message: 'Штабель не найден' }
  if (Math.abs(pile.balance) > 0.0005) {
    return {
      ok: false,
      message: `Остаток ${formatTons(pile.balance)} т — в историю можно перенести только штабель с нулевым остатком. Уточните остаток маркшейдерским замером.`,
    }
  }
  await db.update(stockpiles).set({ isHistorical: true, isActive: false }).where(eq(stockpiles.id, pileId.data))
  revalidateAll()
  return audited('stockpiles', { ok: true, message: `«${pile.name}» перенесён в исторические данные` })
}

export async function restoreStockpileFromHistory(id: number): Promise<ActionState> {
  await assertOperator()
  const pileId = z.coerce.number().int().positive().safeParse(id)
  if (!pileId.success) return { ok: false, message: 'Штабель не найден' }
  const [pile] = await db
    .update(stockpiles)
    .set({ isHistorical: false, isActive: true })
    .where(eq(stockpiles.id, pileId.data))
    .returning({ name: stockpiles.name })
  if (!pile) return { ok: false, message: 'Штабель не найден' }
  revalidateAll()
  return audited('stockpiles', { ok: true, message: `«${pile.name}» возвращён из исторических данных в оборот` })
}

/* ---------- Планирование ---------- */

const planValue = z.coerce
  .number({ message: 'План: введите число' })
  .refine((v) => Number.isFinite(v) && v >= 0 && v <= 100000, 'План: от 0 до 100 000 т')

type PlanEntry = { stockpileId: number; plannedT: number }

async function parsePlanEntries(formData: FormData): Promise<{ entries: PlanEntry[] } | { error: ActionState }> {
  const entries: PlanEntry[] = []
  for (const [name, raw] of formData.entries()) {
    if (!name.startsWith('plan_')) continue
    const stockpileId = Number(name.slice(5))
    if (!Number.isInteger(stockpileId) || stockpileId <= 0) continue
    const text = String(raw).trim().replace(',', '.')
    const parsed = planValue.safeParse(text === '' ? 0 : text)
    if (!parsed.success) return { error: fail(parsed.error) }
    entries.push({ stockpileId, plannedT: parsed.data })
  }
  const ids = entries.map((e) => e.stockpileId)
  const valid = ids.length
    ? await db.select({ id: stockpiles.id }).from(stockpiles).where(inArray(stockpiles.id, ids))
    : []
  const validIds = new Set(valid.map((v) => v.id))
  return { entries: entries.filter((e) => validIds.has(e.stockpileId)) }
}

export async function saveShiftPlan(_prev: ActionState, formData: FormData): Promise<ActionState> {
  await assertOperator()
  const key = parseShiftKey(String(formData.get('shiftDate') ?? ''), String(formData.get('shiftNo') ?? ''))
  if (!key) return { ok: false, message: 'Некорректная смена' }

  const parsedEntries = await parsePlanEntries(formData)
  if ('error' in parsedEntries) return parsedEntries.error
  const filtered = parsedEntries.entries

  await db.transaction(async (tx) => {
    await tx
      .delete(shiftPlans)
      .where(and(eq(shiftPlans.shiftDate, key.date), eq(shiftPlans.shiftNo, key.shift)))
    const rows = filtered
      .filter((e) => e.plannedT > 0)
      .map((e) => ({
        shiftDate: key.date,
        shiftNo: key.shift,
        stockpileId: e.stockpileId,
        plannedT: e.plannedT.toFixed(3),
      }))
    if (rows.length) await tx.insert(shiftPlans).values(rows)
  })
  revalidateAll()
  const total = filtered.reduce((s, e) => s + e.plannedT, 0)
  return audited('planning', { ok: true, message: `План на ${formatShift(key)} сохранён: ${formatTons(total)} т` })
}

export async function saveAltShiftPlan(_prev: ActionState, formData: FormData): Promise<ActionState> {
  await assertOperator()
  const key = parseShiftKey(String(formData.get('shiftDate') ?? ''), String(formData.get('shiftNo') ?? ''))
  if (!key) return { ok: false, message: 'Некорректная смена' }

  const parsedEntries = await parsePlanEntries(formData)
  if ('error' in parsedEntries) return parsedEntries.error
  const filtered = parsedEntries.entries.filter((e) => e.plannedT > 0)

  await db.transaction(async (tx) => {
    await tx
      .delete(shiftPlanAlts)
      .where(and(eq(shiftPlanAlts.shiftDate, key.date), eq(shiftPlanAlts.shiftNo, key.shift)))
    if (filtered.length) {
      await tx.insert(shiftPlanAlts).values(
        filtered.map((e) => ({
          shiftDate: key.date,
          shiftNo: key.shift,
          stockpileId: e.stockpileId,
          plannedT: e.plannedT.toFixed(3),
        })),
      )
    }
  })
  revalidateAll()
  const total = filtered.reduce((s, e) => s + e.plannedT, 0)
  return audited('planning', {
    ok: true,
    message: `Альтернативная шихта на ${formatShift(key)} сохранена: ${formatTons(total)} т`,
  })
}

/** Меняет местами основную и альтернативную шихту: пульт погрузчика начинает работать по альтернативной. */
export async function switchToAltPlan(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await assertOperator()
  const key = parseShiftKey(String(formData.get('shiftDate') ?? ''), String(formData.get('shiftNo') ?? ''))
  if (!key) return { ok: false, message: 'Некорректная смена' }
  const reason = String(formData.get('reason') ?? '').trim()
  if (reason.length < SWITCH_REASON_MIN) {
    return { ok: false, message: 'Укажите, почему основная шихта не может быть исполнена' }
  }
  if (reason.length > SWITCH_REASON_MAX) return { ok: false, message: `Причина: не более ${SWITCH_REASON_MAX} символов` }

  const result = await swapToAltPlan(key, { userName: user.name ?? user.email ?? null, reason })
  if (!result) return { ok: false, message: 'Альтернативная шихта не задана' }
  revalidateAll()
  return audited(
    'planning',
    { ok: true, message: `На ${formatShift(key)} действует альтернативная шихта. Прежняя основная сохранена как запасная.` },
    `Переход на альтернативную шихту, ${formatShift(key)}. Причина: ${reason}`,
  )
}

const monthlyPlanSchema = z.object({
  month: z.string().regex(/^\d{4}-\d{2}$/, 'Укажите месяц'),
  tonnageT: z.coerce
    .number({ message: 'План: введите тоннаж' })
    .refine((v) => Number.isFinite(v) && v > 0 && v <= 10_000_000, 'Тоннаж: от 0 до 10 000 000 т'),
  auGrade: z.coerce
    .number({ message: 'Содержание: введите число' })
    .refine((v) => Number.isFinite(v) && v > 0 && v <= 1000, 'Содержание: от 0 до 1000 г/т'),
})

export async function saveMonthlyPlan(_prev: ActionState, formData: FormData): Promise<ActionState> {
  await assertOperator()
  const parsed = monthlyPlanSchema.safeParse({
    month: String(formData.get('month') ?? ''),
    tonnageT: String(formData.get('tonnageT') ?? '').replace(',', '.').replace(/\s/g, ''),
    auGrade: String(formData.get('auGrade') ?? '').replace(',', '.'),
  })
  if (!parsed.success) return fail(parsed.error)
  const month = `${parsed.data.month}-01`
  await db
    .insert(monthlyPlans)
    .values({ month, tonnageT: parsed.data.tonnageT.toFixed(3), auGrade: parsed.data.auGrade.toFixed(3) })
    .onConflictDoUpdate({
      target: monthlyPlans.month,
      set: { tonnageT: parsed.data.tonnageT.toFixed(3), auGrade: parsed.data.auGrade.toFixed(3), updatedAt: new Date() },
    })
  revalidateAll()
  return audited(
    'planning',
    { ok: true, message: `Месячный план сохранён: ${formatTons(parsed.data.tonnageT)} т` },
    `Месячный план на ${parsed.data.month}: ${formatTons(parsed.data.tonnageT)} т, ${parsed.data.auGrade} г/т`,
  )
}

/** Пересчитывает автошихту на сервере по актуальным остаткам и записывает её в основную или альтернативную. */
export async function applyAutoBlend(_prev: ActionState, formData: FormData): Promise<ActionState> {
  await assertOperator()
  const key = parseShiftKey(String(formData.get('shiftDate') ?? ''), String(formData.get('shiftNo') ?? ''))
  if (!key) return { ok: false, message: 'Некорректная смена' }
  const target = formData.get('target') === 'alt' ? 'alt' : 'main'

  const status = await getMonthlyStatus(key, await getBalances())
  if (!status.plan) return { ok: false, message: 'Сначала задайте месячный план' }
  if (!status.options.enabled) return { ok: false, message: 'Автошихта выключена в параметрах месяца' }
  const allocations = status.suggestion?.allocations ?? []
  if (!allocations.length) return { ok: false, message: 'Нет остатков для автошихты' }

  const rows = allocations.map((a) => ({
    shiftDate: key.date,
    shiftNo: key.shift,
    stockpileId: a.id,
    plannedT: a.tons.toFixed(3),
  }))
  await db.transaction(async (tx) => {
    if (target === 'alt') {
      await tx.delete(shiftPlanAlts).where(and(eq(shiftPlanAlts.shiftDate, key.date), eq(shiftPlanAlts.shiftNo, key.shift)))
      await tx.insert(shiftPlanAlts).values(rows)
    } else {
      await tx.delete(shiftPlans).where(and(eq(shiftPlans.shiftDate, key.date), eq(shiftPlans.shiftNo, key.shift)))
      await tx.insert(shiftPlans).values(rows)
    }
  })
  revalidateAll()
  const total = allocations.reduce((s, a) => s + a.tons, 0)
  return audited(
    'planning',
    { ok: true, message: `Автошихта записана в ${target === 'alt' ? 'альтернативную' : 'основную'}: ${formatTons(total)} т` },
    `Автошихта на ${formatShift(key)} записана в ${target === 'alt' ? 'альтернативную' : 'основную'}: ${formatTons(total)} т`,
  )
}

const monthKeySchema = z.string().regex(/^\d{4}-\d{2}$/, 'Укажите месяц')

const optionalNumber = z
  .string()
  .transform((v) => v.replace(',', '.').replace(/\s/g, ''))
  .transform((v) => (v ? Number(v) : null))
  .refine((v) => v === null || Number.isFinite(v), 'Введите число')

const sharePct = optionalNumber.refine(
  (v) => v === null || (v > 0 && v <= 100),
  'Доля штабеля в шихте: от 1 до 100 % или пусто',
)

export async function saveMonthlyOptions(_prev: ActionState, formData: FormData): Promise<ActionState> {
  await assertOperator()
  const parsed = z
    .object({
      month: monthKeySchema,
      enabled: z.boolean(),
      mode: z.enum(['precise', 'drain'], { message: 'Выберите режим подбора' }),
      maxPiles: z
        .string()
        .trim()
        .transform((v) => (v ? Number(v) : null))
        .refine(
          (v) => v === null || (Number.isInteger(v) && v >= 1 && v <= MAX_PILES_LIMIT),
          `Штабелей в смене: от 1 до ${MAX_PILES_LIMIT} или пусто`,
        ),
      maxShiftT: optionalNumber
        .refine((v) => v === null || (v > 0 && v <= 1_000_000), 'Переработка за смену: от 0 до 1 000 000 т или пусто'),
      maxSharePct: sharePct,
    })
    .safeParse({
      month: String(formData.get('month') ?? ''),
      enabled: formData.get('enabled') === 'on',
      mode: String(formData.get('mode') ?? ''),
      maxPiles: String(formData.get('maxPiles') ?? ''),
      maxShiftT: String(formData.get('maxShiftT') ?? ''),
      maxSharePct: String(formData.get('maxSharePct') ?? ''),
    })
  if (!parsed.success) return fail(parsed.error)
  const { month, enabled, mode, maxPiles, maxShiftT, maxSharePct } = parsed.data
  await ensureMonthlyTables()
  await db.execute(sql`
    insert into monthly_plan_options (month, enabled, mode, max_piles, max_shift_t, max_share_pct, updated_at)
    values (${`${month}-01`}, ${enabled}, ${mode}, ${maxPiles}, ${maxShiftT?.toFixed(3) ?? null}, ${maxSharePct?.toFixed(2) ?? null}, now())
    on conflict (month) do update
      set enabled = excluded.enabled, mode = excluded.mode, max_piles = excluded.max_piles,
          max_shift_t = excluded.max_shift_t, max_share_pct = excluded.max_share_pct, updated_at = now()`)
  revalidateAll()
  return audited(
    'planning',
    { ok: true, message: enabled ? 'Параметры автошихты сохранены' : 'Автошихта выключена' },
    enabled ? `Параметры автошихты на ${month} сохранены` : `Автошихта на ${month} выключена`,
  )
}

const limitTons = z
  .string()
  .transform((v) => v.replace(',', '.').replace(/\s/g, ''))
  .transform((v) => (v ? Number(v) : null))
  .refine((v) => v === null || (Number.isFinite(v) && v >= 0 && v <= 10_000_000), 'Лимит: от 0 до 10 000 000 т')

export async function saveMonthlyLimits(_prev: ActionState, formData: FormData): Promise<ActionState> {
  await assertOperator()
  const month = monthKeySchema.safeParse(String(formData.get('month') ?? ''))
  if (!month.success) return fail(month.error)

  const ids = [...new Set(formData.getAll('pileId').map((v) => Number(v)))].filter((v) => Number.isInteger(v) && v > 0)
  if (ids.length > 1000) return { ok: false, message: 'Слишком много штабелей' }
  const known = ids.length
    ? new Set((await db.select({ id: stockpiles.id }).from(stockpiles).where(inArray(stockpiles.id, ids))).map((r) => r.id))
    : new Set<number>()

  const rows: {
    id: number
    excluded: boolean
    maxShiftT: number | null
    maxMonthT: number | null
    maxSharePct: number | null
  }[] = []
  for (const id of ids) {
    if (!known.has(id)) continue
    const maxShift = limitTons.safeParse(String(formData.get(`maxShift-${id}`) ?? ''))
    if (!maxShift.success) return fail(maxShift.error)
    const maxMonth = limitTons.safeParse(String(formData.get(`maxMonth-${id}`) ?? ''))
    if (!maxMonth.success) return fail(maxMonth.error)
    const maxShare = sharePct.safeParse(String(formData.get(`maxShare-${id}`) ?? ''))
    if (!maxShare.success) return fail(maxShare.error)
    const excluded = formData.get(`use-${id}`) !== 'on'
    if (excluded || maxShift.data !== null || maxMonth.data !== null || maxShare.data !== null) {
      rows.push({ id, excluded, maxShiftT: maxShift.data, maxMonthT: maxMonth.data, maxSharePct: maxShare.data })
    }
  }

  const monthDate = `${month.data}-01`
  await ensureMonthlyTables()
  await db.transaction(async (tx) => {
    await tx.execute(sql`delete from monthly_pile_limits where month = ${monthDate}`)
    for (const r of rows) {
      await tx.execute(sql`
        insert into monthly_pile_limits (month, stockpile_id, excluded, max_shift_t, max_month_t, max_share_pct)
        values (${monthDate}, ${r.id}, ${r.excluded}, ${r.maxShiftT?.toFixed(3) ?? null}, ${r.maxMonthT?.toFixed(3) ?? null}, ${r.maxSharePct?.toFixed(2) ?? null})`)
    }
  })
  revalidateAll()
  return audited(
    'planning',
    { ok: true, message: 'Ограничения по штабелям сохранены' },
    `Ограничения по штабелям на ${month.data} сохранены`,
  )
}

export async function saveBatchShiftPlan(_prev: ActionState, formData: FormData): Promise<ActionState> {
  await assertOperator()
  const from = String(formData.get('batchFrom') ?? '')
  const to = String(formData.get('batchTo') ?? '')
  const shiftNos = formData
    .getAll('batchShift')
    .map(String)
    .filter((s) => s === '1' || s === '2')
    .map((s) => Number(s) as ShiftNo)
  const overwrite = formData.get('batchOverwrite') === 'on'

  if (!parseShiftKey(from, '1') || !parseShiftKey(to, '1')) return { ok: false, message: 'Укажите даты периода' }
  if (from > to) return { ok: false, message: 'Дата начала позже даты окончания' }
  if (shiftNos.length === 0) return { ok: false, message: 'Выберите хотя бы одну смену' }
  if (shiftDateOffset(from, MAX_BATCH_DAYS - 1) < to) {
    return { ok: false, message: `Период не может превышать ${MAX_BATCH_DAYS} дн.` }
  }

  const targets = shiftsInRange(from, to, shiftNos)
  const parsedEntries = await parsePlanEntries(formData)
  if ('error' in parsedEntries) return parsedEntries.error
  const entries = parsedEntries.entries.filter((e) => e.plannedT > 0)
  if (entries.length === 0) return { ok: false, message: 'План пуст — заполните тоннаж или доли' }

  const existing = await db
    .selectDistinct({ date: shiftPlans.shiftDate, shift: shiftPlans.shiftNo })
    .from(shiftPlans)
    .where(and(gte(shiftPlans.shiftDate, from), lte(shiftPlans.shiftDate, to)))
  const existingKeys = new Set(existing.map((e) => `${e.date}|${e.shift}`))
  const toWrite = overwrite ? targets : targets.filter((t) => !existingKeys.has(`${t.date}|${t.shift}`))
  if (toWrite.length === 0) {
    return { ok: false, message: 'На все выбранные смены план уже задан. Включите «Перезаписать».' }
  }

  await db.transaction(async (tx) => {
    for (const t of toWrite) {
      await tx.delete(shiftPlans).where(and(eq(shiftPlans.shiftDate, t.date), eq(shiftPlans.shiftNo, t.shift)))
    }
    await tx.insert(shiftPlans).values(
      toWrite.flatMap((t) =>
        entries.map((e) => ({
          shiftDate: t.date,
          shiftNo: t.shift,
          stockpileId: e.stockpileId,
          plannedT: e.plannedT.toFixed(3),
        })),
      ),
    )
  })
  revalidateAll()
  const perShift = entries.reduce((s, e) => s + e.plannedT, 0)
  const skipped = targets.length - toWrite.length
  return audited('planning', {
    ok: true,
    message: `План записан на ${toWrite.length} смен (${formatShiftDate(from)}–${formatShiftDate(to)}): ${formatTons(perShift * toWrite.length)} т${skipped ? `, пропущ��но ${skipped} смен с существующим планом` : ''}`,
  })
}

/* ---------- Полное удаление штабеля ---------- */

export async function deleteStockpile(id: number, confirmName: string): Promise<ActionState> {
  await assertOperator()
  const pileId = z.number().int().positive().safeParse(id)
  if (!pileId.success) return { ok: false, message: 'Штабель не найден' }
  const [pile] = await db.select({ name: stockpiles.name }).from(stockpiles).where(eq(stockpiles.id, pileId.data))
  if (!pile) return { ok: false, message: 'Штабель не найден' }
  if (confirmName.trim() !== pile.name) return { ok: false, message: 'Название штабеля введено неверно' }

  await db.transaction(async (tx) => {
    await tx.delete(crushingOps).where(eq(crushingOps.targetStockpileId, pileId.data))
    await tx.delete(crushingLines).where(eq(crushingLines.sourceStockpileId, pileId.data))
    await tx.execute(sql`delete from crushing_ops o where not exists (select 1 from crushing_lines l where l.op_id = o.id)`)
    await tx.delete(shiftPlans).where(eq(shiftPlans.stockpileId, pileId.data))
    await tx.delete(oreFeeds).where(eq(oreFeeds.stockpileId, pileId.data))
    await tx.delete(oreReceipts).where(eq(oreReceipts.stockpileId, pileId.data))
    await tx.delete(stockpiles).where(eq(stockpiles.id, pileId.data))
  })
  revalidateAll()
  return { ok: true, message: `Штабель «${pile.name}» и все его записи удалены` }
}

/* ---------- Дробление ---------- */

const crushingSchema = z.object({
  targetStockpileId: z.coerce.number().int().positive({ message: 'Выберите целевой штабель' }),
  loaderId: z.coerce.number().int().positive({ message: 'Выберите погрузчик' }),
  occurredAt: occurredAtSchema,
  note: optionalText,
})

const crushingBuckets = z.preprocess(
  (v) => (typeof v === 'string' ? v.replace(',', '.') : v),
  z.coerce
  .number({ message: 'Количество ковшей: введите число' })
  .refine((v) => Math.abs(v * 10 - Math.round(v * 10)) < 1e-6, 'Количество ковшей: не более одного знака после запятой')
  .positive('Количество ковшей должно быть больше нуля')
  .max(10000, 'Количество ковшей: не более 10000 на штабель'),
)

export async function addCrushing(_prev: ActionState, formData: FormData): Promise<ActionState> {
  await assertOperator()
  const parsed = crushingSchema.safeParse({
    targetStockpileId: formData.get('targetStockpileId'),
    loaderId: formData.get('loaderId'),
    occurredAt: formData.get('occurredAt') ?? undefined,
    note: formData.get('note') ?? undefined,
  })
  if (!parsed.success) return fail(parsed.error)
  const data = parsed.data

  const sourceIds = formData.getAll('sourceId').map((v) => Number(v))
  const bucketValues = formData.getAll('buckets')
  if (sourceIds.length === 0 || sourceIds.length !== bucketValues.length) {
    return { ok: false, message: 'Добавьте хотя бы один исходный штабель' }
  }

  const lines: { sourceId: number; buckets: number }[] = []
  for (let i = 0; i < sourceIds.length; i++) {
    const sourceId = sourceIds[i]
    if (!Number.isInteger(sourceId) || sourceId <= 0) return { ok: false, message: 'Выберите исходный штабель' }
    const buckets = crushingBuckets.safeParse(bucketValues[i])
    if (!buckets.success) return fail(buckets.error)
    lines.push({ sourceId, buckets: buckets.data })
  }
  if (new Set(lines.map((l) => l.sourceId)).size !== lines.length) {
    return { ok: false, message: 'Один и тот же исходный штабель указан дважды' }
  }
  if (lines.some((l) => l.sourceId === data.targetStockpileId)) {
    return { ok: false, message: 'Целевой штабель не может быть исходным' }
  }

  const ids = [data.targetStockpileId, ...lines.map((l) => l.sourceId)]
  const piles = await db
    .select({
      id: stockpiles.id,
      name: stockpiles.name,
      auGrade: stockpiles.auGrade,
      bulkDensity: stockpiles.bulkDensity,
      bucketWeightT: stockpiles.bucketWeightT,
    })
    .from(stockpiles)
    .where(and(inArray(stockpiles.id, ids), eq(stockpiles.isActive, true)))
  const pileById = new Map(piles.map((p) => [p.id, p]))
  if (ids.some((id) => !pileById.has(id))) return { ok: false, message: 'Штабель не найден или в архиве' }

  const [loaderRow] = await db
    .select()
    .from(loaders)
    .where(and(eq(loaders.id, data.loaderId), eq(loaders.isActive, true)))
  if (!loaderRow) return { ok: false, message: 'Погрузчик не найден' }
  const loader = toLoader(loaderRow)

  const weighted: { sourceId: number; buckets: number; weight: number }[] = []
  for (const l of lines) {
    const pile = pileById.get(l.sourceId)!
    const weight = bucketWeightFor(loader, pileBucketOf(pile))
    if (weight == null) return { ok: false, message: noDensityMessage(pile.name, loader.name, loader.bucketMode) }
    weighted.push({ ...l, weight })
  }

  const shift = getShift(data.occurredAt)
  await db.transaction(async (tx) => {
    const [op] = await tx
      .insert(crushingOps)
      .values({
        occurredAt: data.occurredAt,
        shiftDate: shift.date,
        shiftNo: shift.shift,
        targetStockpileId: data.targetStockpileId,
        loaderId: loader.id,
        loader: loader.name,
        bucketWeightT: weighted[0].weight.toFixed(3),
        note: data.note,
      })
      .returning({ id: crushingOps.id })
    await tx.insert(crushingLines).values(
      weighted.map((l) => ({
        opId: op.id,
        sourceStockpileId: l.sourceId,
        bucketCount: l.buckets,
        bucketWeightT: l.weight.toFixed(3),
        auGrade: pileById.get(l.sourceId)?.auGrade ?? '0',
      })),
    )
  })
  revalidateAll()
  const buckets = weighted.reduce((s, l) => s + l.buckets, 0)
  const tonnage = weighted.reduce((s, l) => s + l.buckets * l.weight, 0)
  return { ok: true, message: `Дробление ${buckets} ковш. = ${formatTons(tonnage)} т записано в смену ${shift.shift}` }
}

export async function deleteCrushing(formData: FormData) {
  await assertOperator()
  const id = z.coerce.number().int().positive().parse(formData.get('id'))
  await db.delete(crushingOps).where(and(eq(crushingOps.id, id), eq(crushingOps.sourceKind, 'manual')))
  revalidateAll()
}

/* ---------- Уточнение остатка по маркшейдерскому замеру ---------- */

const surveySchema = z.object({
  stockpileId: z.coerce.number().int().positive('Выберите штабель'),
  actualT: z.coerce
    .number({ message: 'Фактический остаток: введите число' })
    .refine((v) => Number.isFinite(v) && v >= 0, 'Фактический остаток не может быть отрицательным'),
  note: z
    .string()
    .trim()
    .max(200)
    .optional()
    .transform((v) => (v ? v : undefined)),
})

export async function adjustStockpileBalance(_prev: ActionState, formData: FormData): Promise<ActionState> {
  await assertOperator()
  const parsed = surveySchema.safeParse(Object.fromEntries(formData))
  if (!parsed.success) return fail(parsed.error)
  const data = parsed.data
  const key = parseShiftKey(String(formData.get('date') ?? ''), String(formData.get('shift') ?? ''))
  if (!key) return { ok: false, message: 'Укажите дату и смену замера' }
  // Замер относится к концу выбранной смены: разница считается от остатка на этот момент.
  const occurredAt = new Date(shiftBounds(key).end.getTime() - 500)
  if (occurredAt.getTime() > Date.now() + 12 * 60 * 60 * 1000) {
    return { ok: false, message: 'Смена замера ещё не наступила' }
  }
  const pile = (await getBalances(occurredAt, { includeHistorical: true })).find((b) => b.id === data.stockpileId)
  if (!pile) return { ok: false, message: 'Штабель не найден' }
  const delta = Math.round((data.actualT - pile.balance) * 1000) / 1000
  if (delta === 0) return { ok: true, message: 'Остаток на конец смены совпадает с замером' }
  await db.insert(stockpileAdjustments).values({
    stockpileId: data.stockpileId,
    occurredAt,
    deltaT: delta.toFixed(3),
    note: data.note ?? 'Маркшейдерский замер',
  })
  revalidateAll()
  return {
    ok: true,
    message: `«${pile.name}» на ${formatShift(key)}: ${formatTons(data.actualT)} т (${delta > 0 ? '+' : '−'}${formatTons(Math.abs(delta))} т)`,
  }
}

export async function deleteStockpileAdjustment(formData: FormData) {
  await assertOperator()
  const id = z.coerce.number().int().positive().parse(formData.get('id'))
  await db.delete(stockpileAdjustments).where(eq(stockpileAdjustments.id, id))
  revalidateAll()
}

/* ---------- План дробления ---------- */

export async function saveCrushingPlan(_prev: ActionState, formData: FormData): Promise<ActionState> {
  await assertOperator()
  const key = parseShiftKey(String(formData.get('shiftDate') ?? ''), String(formData.get('shiftNo') ?? ''))
  if (!key) return { ok: false, message: 'Некорректная смена' }

  const targetRaw = String(formData.get('targetStockpileId') ?? '')
  const targetId = targetRaw ? Number(targetRaw) : null
  if (targetId != null && (!Number.isInteger(targetId) || targetId <= 0)) {
    return { ok: false, message: 'Выберите штабель для дроблёной руды' }
  }

  const ids = formData.getAll('crushStockpileId').map((v) => Number(v))
  const values = formData.getAll('crushPlannedT')
  if (ids.length !== values.length) return { ok: false, message: 'Некорректные данные плана' }
  const entries: { stockpileId: number; plannedT: number }[] = []
  for (let i = 0; i < ids.length; i++) {
    const raw = String(values[i] ?? '').trim().replace(',', '.')
    if (raw === '') continue
    const plannedT = Number(raw)
    if (!Number.isInteger(ids[i]) || ids[i] <= 0) return { ok: false, message: 'Некорректный штабель' }
    if (!Number.isFinite(plannedT) || plannedT < 0 || plannedT > 1_000_000) {
      return { ok: false, message: 'Тоннаж дробления: от 0 до 1 000 000 т' }
    }
    if (plannedT > 0) entries.push({ stockpileId: ids[i], plannedT })
  }
  if (targetId != null && entries.some((e) => e.stockpileId === targetId)) {
    return { ok: false, message: 'Штабель для дроблёной руды не может быть исходным' }
  }
  if (entries.length > 0 && targetId == null) {
    return { ok: false, message: 'Укажите штабель, на который снимается руда с конуса' }
  }

  const checkIds = [...new Set([...entries.map((e) => e.stockpileId), ...(targetId ? [targetId] : [])])]
  if (checkIds.length > 0) {
    const found = await db
      .select({ id: stockpiles.id })
      .from(stockpiles)
      .where(and(inArray(stockpiles.id, checkIds), eq(stockpiles.isHistorical, false)))
    if (found.length !== checkIds.length) return { ok: false, message: 'Штабель не найден' }
  }

  await db.transaction(async (tx) => {
    const shiftWhere = (t: typeof crushingPlans | typeof crushingPlanTargets) =>
      and(eq(t.shiftDate, key.date), eq(t.shiftNo, key.shift))
    await tx.delete(crushingPlans).where(shiftWhere(crushingPlans))
    await tx.delete(crushingPlanTargets).where(shiftWhere(crushingPlanTargets))
    if (entries.length > 0) {
      await tx.insert(crushingPlans).values(
        entries.map((e) => ({
          shiftDate: key.date,
          shiftNo: key.shift,
          stockpileId: e.stockpileId,
          plannedT: e.plannedT.toFixed(3),
        })),
      )
    }
    if (targetId != null) {
      await tx.insert(crushingPlanTargets).values({ shiftDate: key.date, shiftNo: key.shift, targetStockpileId: targetId })
    }
  })
  revalidateAll()
  const total = entries.reduce((s, e) => s + e.plannedT, 0)
  return { ok: true, message: `План дробления на ${formatShift(key)} сохранён: ${formatTons(total)} т` }
}
