'use server'

import { and, desc, eq, inArray } from 'drizzle-orm'
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { db } from '@/lib/db'
import { crushingPlanTargets, loaders, oreFeeds, stockpiles } from '@/lib/db/schema'
import { syncLoaderCrushing } from '@/lib/loader-crushing'
import { SWITCH_REASON_MAX, SWITCH_REASON_MIN, swapToAltPlan } from '@/lib/plan-switch'
import { assertLoaderOperator, assertOperator } from '@/lib/session'
import { formatShift, getShift, parseShiftKey } from '@/lib/shift'
import { formatTons } from '@/lib/utils'
import { bucketWeightFor, missingBucketDataMessage } from '@/lib/bucket'
import { toLoader } from '@/lib/queries'
import { audited } from '@/lib/audit-log'

export type LoaderActionState = { ok: boolean; message: string }

const idSchema = z.coerce.number().int().positive()

/** Погрузчик переходит на альтернативную шихту текущей смены, указывая причину. */
export async function loaderSwitchToAltPlan(reason: string): Promise<LoaderActionState> {
  const user = await assertLoaderOperator()
  const text = String(reason ?? '').trim()
  if (text.length < SWITCH_REASON_MIN) return { ok: false, message: 'Укажите, почему основная шихта не может быть исполнена' }
  if (text.length > SWITCH_REASON_MAX) return { ok: false, message: `Причина: не более ${SWITCH_REASON_MAX} символов` }
  const switched = await swapToAltPlan(getShift(new Date()), { userName: user.name ?? user.email ?? null, reason: text })
  if (!switched) return { ok: false, message: 'Альтернативная шихта на эту смену не задана' }
  revalidatePath('/', 'layout')
  return audited(
    'loader',
    { ok: true, message: 'Пульт работает по альтернативной шихте' },
    `Пульт перешёл на альтернативную шихту. Причина: ${text}`,
  )
}

/** Записать один ковш в подачу текущей смены. */
export async function recordBucket(stockpileId: number, loaderId: number): Promise<LoaderActionState> {
  await assertLoaderOperator()
  const pileId = idSchema.safeParse(stockpileId)
  const machineId = idSchema.safeParse(loaderId)
  if (!pileId.success || !machineId.success) return { ok: false, message: 'Некорректные данные' }

  const [[pile], [loader]] = await Promise.all([
    db
      .select({
        id: stockpiles.id,
        name: stockpiles.name,
        auGrade: stockpiles.auGrade,
        bulkDensity: stockpiles.bulkDensity,
        bucketWeightT: stockpiles.bucketWeightT,
      })
      .from(stockpiles)
      .where(and(eq(stockpiles.id, pileId.data), eq(stockpiles.isActive, true), eq(stockpiles.isHistorical, false))),
    db
      .select()
      .from(loaders)
      .where(and(eq(loaders.id, machineId.data), eq(loaders.isActive, true))),
  ])
  if (!pile) return { ok: false, message: 'Штабель не найден' }
  if (!loader) return { ok: false, message: 'Погрузчик не найден' }

  const machine = toLoader(loader)
  const weight = bucketWeightFor(machine, {
    bulkDensity: pile.bulkDensity == null ? null : Number(pile.bulkDensity),
    bucketWeightT: pile.bucketWeightT == null ? null : Number(pile.bucketWeightT),
  })
  if (weight == null) return { ok: false, message: missingBucketDataMessage(machine, pile.name) }

  const now = new Date()
  const shift = getShift(now)
  await db.insert(oreFeeds).values({
    stockpileId: pile.id,
    loaderId: loader.id,
    loader: loader.name,
    occurredAt: now,
    bucketCount: 1,
    bucketWeightT: weight.toFixed(3),
    auGrade: pile.auGrade,
    shiftDate: shift.date,
    shiftNo: shift.shift,
    note: 'Погрузчик: ковш',
  })
  revalidatePath('/', 'layout')
  return audited(
    'loader',
    { ok: true, message: `Ковш из «${pile.name}» записан` },
    `Ковш ${formatTons(weight)} т из «${pile.name}», погрузчик «${loader.name}»`,
  )
}

/** Отменить последний ковш этого погрузчика в текущей смене. */
export async function undoLastBucket(loaderId: number): Promise<LoaderActionState> {
  await assertLoaderOperator()
  const machineId = idSchema.safeParse(loaderId)
  if (!machineId.success) return { ok: false, message: 'Некорректные данные' }

  const shift = getShift(new Date())
  const [last] = await db
    .select({ id: oreFeeds.id, name: stockpiles.name })
    .from(oreFeeds)
    .leftJoin(stockpiles, eq(stockpiles.id, oreFeeds.stockpileId))
    .where(
      and(
        eq(oreFeeds.loaderId, machineId.data),
        eq(oreFeeds.feedKind, 'process'),
        eq(oreFeeds.shiftDate, shift.date),
        eq(oreFeeds.shiftNo, shift.shift),
        eq(oreFeeds.bucketCount, 1),
      ),
    )
    .orderBy(desc(oreFeeds.occurredAt), desc(oreFeeds.id))
    .limit(1)
  if (!last) return { ok: false, message: 'В этой смене нет ковшей для отмены' }

  await db.delete(oreFeeds).where(eq(oreFeeds.id, last.id))
  revalidatePath('/', 'layout')
  return audited('loader', { ok: true, message: `Ковш из «${last.name ?? 'штабеля'}» отменён` })
}

async function loadPileAndLoader(stockpileId: number, loaderId: number) {
  const [[pile], [loader]] = await Promise.all([
    db
      .select({
        id: stockpiles.id,
        name: stockpiles.name,
        auGrade: stockpiles.auGrade,
        bulkDensity: stockpiles.bulkDensity,
        bucketWeightT: stockpiles.bucketWeightT,
      })
      .from(stockpiles)
      .where(and(eq(stockpiles.id, stockpileId), eq(stockpiles.isActive, true), eq(stockpiles.isHistorical, false))),
    db
      .select()
      .from(loaders)
      .where(and(eq(loaders.id, loaderId), eq(loaders.isActive, true))),
  ])
  return { pile, loader }
}

/** Пульт дробления: ковш со штабеля в бункер дробилки или ковш с конуса на целевой штабель. */
async function recordCrushingBucket(
  kind: 'crush_feed' | 'cone_out',
  stockpileId: number,
  loaderId: number,
): Promise<LoaderActionState> {
  const now = new Date()
  const shift = getShift(now)
  const { pile, loader } = await loadPileAndLoader(stockpileId, loaderId)
  if (!pile) return { ok: false, message: 'Штабель не найден' }
  if (!loader) return { ok: false, message: 'Погрузчик не найден' }

  const machine = toLoader(loader)
  const weight = bucketWeightFor(machine, {
    bulkDensity: pile.bulkDensity == null ? null : Number(pile.bulkDensity),
    bucketWeightT: pile.bucketWeightT == null ? null : Number(pile.bucketWeightT),
  })
  if (weight == null) return { ok: false, message: missingBucketDataMessage(machine, pile.name) }

  await db.transaction(async (tx) => {
    await tx.insert(oreFeeds).values({
      stockpileId: pile.id,
      loaderId: loader.id,
      loader: loader.name,
      occurredAt: now,
      bucketCount: 1,
      bucketWeightT: weight.toFixed(3),
      auGrade: pile.auGrade,
      shiftDate: shift.date,
      shiftNo: shift.shift,
      feedKind: kind,
      note: kind === 'crush_feed' ? 'Погрузчик: подача на дробление' : 'Погрузчик: съём с конуса',
    })
    await syncLoaderCrushing(tx, shift)
  })
  revalidatePath('/', 'layout')
  return audited(
    'crushing',
    {
      ok: true,
      message: kind === 'crush_feed' ? `Подача на дробление из «${pile.name}» записана` : `Съём с конуса на «${pile.name}» записан`,
    },
    `${kind === 'crush_feed' ? `Подача на дробление из «${pile.name}»` : `Съём с конуса на «${pile.name}»`}: ковш ${formatTons(weight)} т, погрузчик «${loader.name}»`,
  )
}

export async function recordCrushFeed(stockpileId: number, loaderId: number): Promise<LoaderActionState> {
  await assertLoaderOperator()
  const pileId = idSchema.safeParse(stockpileId)
  const machineId = idSchema.safeParse(loaderId)
  if (!pileId.success || !machineId.success) return { ok: false, message: 'Некорректные данные' }

  const shift = getShift(new Date())
  const [target] = await db
    .select({ id: crushingPlanTargets.targetStockpileId })
    .from(crushingPlanTargets)
    .where(and(eq(crushingPlanTargets.shiftDate, shift.date), eq(crushingPlanTargets.shiftNo, shift.shift)))
  if (target?.id === pileId.data) return { ok: false, message: 'Целевой штабель дробления не может быть исходным' }
  return recordCrushingBucket('crush_feed', pileId.data, machineId.data)
}

export async function recordConeOut(loaderId: number): Promise<LoaderActionState> {
  await assertLoaderOperator()
  const machineId = idSchema.safeParse(loaderId)
  if (!machineId.success) return { ok: false, message: 'Некорректные данные' }

  const shift = getShift(new Date())
  const [target] = await db
    .select({ id: crushingPlanTargets.targetStockpileId })
    .from(crushingPlanTargets)
    .where(and(eq(crushingPlanTargets.shiftDate, shift.date), eq(crushingPlanTargets.shiftNo, shift.shift)))
  if (!target) return { ok: false, message: 'В плане дробления не указан штабель для дроблёной руды' }
  return recordCrushingBucket('cone_out', target.id, machineId.data)
}

const editCrushingSchema = z.object({
  kind: z.enum(['crush_feed', 'cone_out']),
  stockpileId: idSchema,
  buckets: z.coerce.number().min(0).max(10000).multipleOf(0.5),
  weight: z.coerce.number().positive().max(100),
})

/**
 * Корректировка фактической подачи на дробление (или съёма с конуса) за смену по штабелю.
 * Записи группы заменяются одной итоговой, затем дробление смены пересчитывается.
 */
export async function editShiftCrushing(
  _prev: { ok: boolean; message: string } | null,
  formData: FormData,
): Promise<{ ok: boolean; message: string }> {
  await assertOperator()
  const key = parseShiftKey(String(formData.get('date') ?? ''), String(formData.get('shift') ?? ''))
  if (!key) return { ok: false, message: 'Некорректная смена' }
  const parsed = editCrushingSchema.safeParse({
    kind: formData.get('kind'),
    stockpileId: formData.get('stockpileId'),
    buckets: String(formData.get('buckets') ?? '').replace(',', '.'),
    weight: String(formData.get('weight') ?? '').replace(',', '.'),
  })
  if (!parsed.success) return { ok: false, message: 'Проверьте ковши (шаг 0,5) и вес ковша' }
  const { kind, stockpileId, buckets, weight } = parsed.data

  const groupWhere = and(
    eq(oreFeeds.shiftDate, key.date),
    eq(oreFeeds.shiftNo, key.shift),
    eq(oreFeeds.feedKind, kind),
    eq(oreFeeds.stockpileId, stockpileId),
  )
  const existing = await db
    .select()
    .from(oreFeeds)
    .where(groupWhere)
    .orderBy(desc(oreFeeds.occurredAt), desc(oreFeeds.id))
  if (existing.length === 0) return { ok: false, message: 'Записей для корректировки не найдено' }
  const last = existing[0]

  await db.transaction(async (tx) => {
    await tx.delete(oreFeeds).where(groupWhere)
    if (buckets > 0) {
      await tx.insert(oreFeeds).values({
        stockpileId,
        loaderId: last.loaderId,
        loader: last.loader,
        occurredAt: last.occurredAt,
        bucketCount: buckets,
        bucketWeightT: weight.toFixed(3),
        auGrade: last.auGrade,
        shiftDate: key.date,
        shiftNo: key.shift,
        feedKind: kind,
        note: `${kind === 'crush_feed' ? 'Подача на дробление' : 'Съём с конуса'}: скорректировано`,
      })
    }
    await syncLoaderCrushing(tx, key)
  })
  revalidatePath('/', 'layout')
  return audited(
    'crushing',
    { ok: true, message: `Скорректировано: ${formatTons(buckets * weight)} т, дробление пересчитано` },
    `Корректировка ${kind === 'crush_feed' ? 'подачи на дробление' : 'съёма с конуса'}, ${formatShift(key)}: ${buckets} ковш. × ${formatTons(weight)} т = ${formatTons(buckets * weight)} т`,
  )
}

/** Отменить последнюю подачу на дробление или съём с конуса этого погрузчика в текущей смене. */
export async function undoLastCrushing(loaderId: number): Promise<LoaderActionState> {
  await assertLoaderOperator()
  const machineId = idSchema.safeParse(loaderId)
  if (!machineId.success) return { ok: false, message: 'Некорректные данные' }

  const shift = getShift(new Date())
  const [last] = await db
    .select({ id: oreFeeds.id, kind: oreFeeds.feedKind, name: stockpiles.name })
    .from(oreFeeds)
    .leftJoin(stockpiles, eq(stockpiles.id, oreFeeds.stockpileId))
    .where(
      and(
        eq(oreFeeds.loaderId, machineId.data),
        inArray(oreFeeds.feedKind, ['crush_feed', 'cone_out']),
        eq(oreFeeds.shiftDate, shift.date),
        eq(oreFeeds.shiftNo, shift.shift),
      ),
    )
    .orderBy(desc(oreFeeds.occurredAt), desc(oreFeeds.id))
    .limit(1)
  if (!last) return { ok: false, message: 'В этой смене нет записей дробления для отмены' }

  await db.transaction(async (tx) => {
    await tx.delete(oreFeeds).where(eq(oreFeeds.id, last.id))
    await syncLoaderCrushing(tx, shift)
  })
  revalidatePath('/', 'layout')
  return audited('crushing', {
    ok: true,
    message: last.kind === 'crush_feed' ? `Подача на дробление из «${last.name ?? 'штабеля'}» отменена` : 'Съём с конуса отменён',
  })
}
