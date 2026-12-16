'use server'

import { revalidatePath } from 'next/cache'
import { pool } from '@/lib/db'
import { recordAudit } from '@/lib/audit-log'
import { assertGeologist } from '@/lib/session'
import { ensureGeologyTables } from '@/lib/geology/data'
import {
  STAGE_STATUS_LABELS,
  confirmBlockers,
  isStageId,
  isStageStatus,
  stageMeta,
  type StageId,
  type StageRecord,
  type StageStatus,
} from '@/lib/geology/model'

export type GeoActionState = { ok: boolean; message: string; blockId?: number } | null

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/

function userName(user: { name?: string | null; email: string }) {
  return user.name?.trim() || user.email
}

function text(fd: FormData, key: string, max: number) {
  const v = fd.get(key)
  if (typeof v !== 'string') return null
  const t = v.trim()
  if (!t) return null
  if (t.length > max) throw new ValidationError(`Поле слишком длинное (до ${max} символов)`)
  return t
}

function date(fd: FormData, key: string) {
  const v = text(fd, key, 10)
  if (!v) return null
  if (!DATE_RE.test(v) || Number.isNaN(Date.parse(v))) throw new ValidationError('Некорректная дата')
  return v
}

function decimal(fd: FormData, key: string, label: string, max: number, integer = false) {
  const raw = text(fd, key, 30)
  if (raw == null) return null
  const n = Number(raw.replace(/\s/g, '').replace(',', '.'))
  if (!Number.isFinite(n) || n < 0 || n > max || (integer && !Number.isInteger(n))) {
    throw new ValidationError(`${label}: ${integer ? 'целое ' : ''}число от 0 до ${max.toLocaleString('ru-RU')}`)
  }
  return n
}

class ValidationError extends Error {}

function fail(error: unknown): GeoActionState {
  if (error instanceof ValidationError) return { ok: false, message: error.message }
  if (error instanceof Error && error.message === 'Недостаточно прав') return { ok: false, message: error.message }
  console.error('[geology] action failed', error)
  return { ok: false, message: 'Не удалось сохранить. Попробуйте ещё раз.' }
}

function revalidate(blockId?: number) {
  revalidatePath('/geology/blocks')
  if (blockId) revalidatePath(`/geology/blocks/${blockId}`)
}

export async function createBlock(_prev: GeoActionState, fd: FormData): Promise<GeoActionState> {
  try {
    const user = await assertGeologist()
    const code = text(fd, 'code', 60)
    const area = text(fd, 'area', 80)
    if (!code) throw new ValidationError('Укажите номер блока')
    if (!area) throw new ValidationError('Укажите участок')
    const from = date(fd, 'periodFrom')
    const to = date(fd, 'periodTo')
    if (from && to && from > to) throw new ValidationError('Начало периода позже окончания')

    await ensureGeologyTables()
    const name = userName(user)
    const client = await pool.connect()
    try {
      await client.query('BEGIN')
      const exists = await client.query('select 1 from geo_blocks where lower(code) = lower($1)', [code])
      if (exists.rowCount) {
        await client.query('ROLLBACK')
        return { ok: false, message: `Блок «${code}» уже есть в реестре` }
      }
      const { rows } = await client.query<{ id: number }>(
        `insert into geo_blocks (code, area, period_from, period_to, created_by) values ($1, $2, $3, $4, $5) returning id`,
        [code, area, from, to, name],
      )
      await client.query(
        `insert into geo_history (block_id, user_name, action, new_value) values ($1, $2, 'Создан блок', $3)`,
        [rows[0].id, name, `${code} · ${area}`],
      )
      await client.query('COMMIT')
      await recordAudit('geology', `Создан эксплуатационный блок ${code} (${area})`)
      revalidate(rows[0].id)
      return { ok: true, message: 'Блок создан', blockId: rows[0].id }
    } catch (error) {
      await client.query('ROLLBACK').catch(() => {})
      throw error
    } finally {
      client.release()
    }
  } catch (error) {
    return fail(error)
  }
}

type StageInput = Omit<StageRecord, 'stage' | 'updatedAt' | 'updatedBy'>

const FIELD_LABELS: Record<keyof StageInput, string> = {
  status: 'Статус',
  au: 'Au, г/т',
  ag: 'Ag, г/т',
  tonnage: 'Тоннаж, т',
  samples: 'Кол-во проб',
  responsible: 'Ответственный',
  measuredOn: 'Дата',
  source: 'Источник',
  comment: 'Комментарий',
}

function show(key: keyof StageInput, v: unknown) {
  if (v == null) return null
  if (key === 'status') return STAGE_STATUS_LABELS[v as StageStatus]
  return String(v)
}

export async function saveStage(_prev: GeoActionState, fd: FormData): Promise<GeoActionState> {
  try {
    const user = await assertGeologist()
    const blockId = Number(fd.get('blockId'))
    const stage = Number(fd.get('stage'))
    if (!Number.isInteger(blockId) || !isStageId(stage)) throw new ValidationError('Некорректный этап')
    const status = fd.get('status')
    if (!isStageStatus(status)) throw new ValidationError('Выберите статус этапа')

    const input: StageInput = {
      status,
      au: decimal(fd, 'au', 'Au', 1000),
      ag: decimal(fd, 'ag', 'Ag', 100_000),
      tonnage: decimal(fd, 'tonnage', 'Тоннаж', 1_000_000_000),
      samples: decimal(fd, 'samples', 'Кол-во проб', 1_000_000, true),
      responsible: text(fd, 'responsible', 120),
      measuredOn: date(fd, 'measuredOn'),
      source: text(fd, 'source', 200),
      comment: text(fd, 'comment', 2000),
    }
    const hasValues = input.au != null || input.ag != null || input.tonnage != null
    if (status === 'empty' && hasValues) {
      throw new ValidationError('У этапа есть значения — выберите статус «В работе», «Готово» или «Требует внимания»')
    }
    if (status === 'ready' && (input.au == null || input.ag == null)) {
      throw new ValidationError('Для статуса «Готово» укажите содержания Au и Ag')
    }

    await ensureGeologyTables()
    const name = userName(user)
    const client = await pool.connect()
    try {
      await client.query('BEGIN')
      const block = await client.query<{ code: string; confirmed_at: Date | null }>(
        'select code, confirmed_at from geo_blocks where id = $1 for update',
        [blockId],
      )
      if (!block.rowCount) {
        await client.query('ROLLBACK')
        return { ok: false, message: 'Блок не найден' }
      }
      if (block.rows[0].confirmed_at) {
        await client.query('ROLLBACK')
        return { ok: false, message: 'Блок подтверждён. Снимите подтверждение, чтобы изменить данные.' }
      }
      const prevRow = await client.query<Record<string, unknown>>(
        `select status, au_grade::float8 as au, ag_grade::float8 as ag, tonnage_t::float8 as tonnage,
                sample_count as samples, responsible, to_char(measured_on, 'YYYY-MM-DD') as "measuredOn", source, comment
           from geo_stage_records where block_id = $1 and stage = $2`,
        [blockId, stage],
      )
      const prev = prevRow.rows[0] as StageInput | undefined
      const changed = (Object.keys(FIELD_LABELS) as (keyof StageInput)[]).filter(
        (k) => (prev?.[k] ?? null) !== (input[k] ?? null),
      )
      if (!changed.length) {
        await client.query('ROLLBACK')
        return { ok: true, message: 'Изменений нет' }
      }
      if (prev?.status === 'ready' && fd.get('confirmOverwrite') !== 'on') {
        await client.query('ROLLBACK')
        return { ok: false, message: 'Этап уже был готов. Отметьте, что подтверждаете изменение данных.' }
      }

      await client.query(
        `insert into geo_stage_records
           (block_id, stage, status, au_grade, ag_grade, tonnage_t, sample_count, responsible, measured_on, source, comment, updated_at, updated_by)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11, now(), $12)
         on conflict (block_id, stage) do update set
           status = excluded.status, au_grade = excluded.au_grade, ag_grade = excluded.ag_grade,
           tonnage_t = excluded.tonnage_t, sample_count = excluded.sample_count, responsible = excluded.responsible,
           measured_on = excluded.measured_on, source = excluded.source, comment = excluded.comment,
           updated_at = now(), updated_by = excluded.updated_by`,
        [
          blockId,
          stage,
          input.status,
          input.au,
          input.ag,
          input.tonnage,
          input.samples,
          input.responsible,
          input.measuredOn,
          input.source,
          input.comment,
          name,
        ],
      )
      for (const key of changed) {
        await client.query(
          `insert into geo_history (block_id, stage, user_name, action, field, old_value, new_value)
           values ($1, $2, $3, 'Изменение этапа', $4, $5, $6)`,
          [blockId, stage, name, FIELD_LABELS[key], show(key, prev?.[key]), show(key, input[key])],
        )
      }
      await client.query('COMMIT')
      await recordAudit(
        'geology',
        `Блок ${block.rows[0].code}, п.${stage} «${stageMeta(stage as StageId).short}»: ${changed.map((k) => FIELD_LABELS[k]).join(', ')}`,
      )
      revalidate(blockId)
      return { ok: true, message: 'Этап сохранён', blockId }
    } catch (error) {
      await client.query('ROLLBACK').catch(() => {})
      throw error
    } finally {
      client.release()
    }
  } catch (error) {
    return fail(error)
  }
}

export async function addComment(_prev: GeoActionState, fd: FormData): Promise<GeoActionState> {
  try {
    const user = await assertGeologist()
    const blockId = Number(fd.get('blockId'))
    if (!Number.isInteger(blockId)) throw new ValidationError('Некорректный блок')
    const body = text(fd, 'body', 2000)
    if (!body) throw new ValidationError('Введите текст комментария')
    const stageRaw = fd.get('stage')
    const stage = stageRaw && stageRaw !== 'none' ? Number(stageRaw) : null
    if (stage != null && !isStageId(stage)) throw new ValidationError('Некорректный этап')

    await ensureGeologyTables()
    const name = userName(user)
    const { rowCount } = await pool.query(
      `insert into geo_comments (block_id, stage, body, author)
       select id, $2, $3, $4 from geo_blocks where id = $1`,
      [blockId, stage, body, name],
    )
    if (!rowCount) return { ok: false, message: 'Блок не найден' }
    await pool.query(
      `insert into geo_history (block_id, stage, user_name, action, new_value) values ($1, $2, $3, 'Комментарий', $4)`,
      [blockId, stage, name, body.slice(0, 300)],
    )
    revalidate(blockId)
    return { ok: true, message: 'Комментарий добавлен', blockId }
  } catch (error) {
    return fail(error)
  }
}

export async function confirmBlock(_prev: GeoActionState, fd: FormData): Promise<GeoActionState> {
  try {
    const user = await assertGeologist()
    const blockId = Number(fd.get('blockId'))
    if (!Number.isInteger(blockId)) throw new ValidationError('Некорректный блок')
    await ensureGeologyTables()
    const name = userName(user)
    const client = await pool.connect()
    try {
      await client.query('BEGIN')
      const block = await client.query<{ code: string; confirmed_at: Date | null }>(
        'select code, confirmed_at from geo_blocks where id = $1 for update',
        [blockId],
      )
      if (!block.rowCount) throw new ValidationError('Блок не найден')
      if (block.rows[0].confirmed_at) throw new ValidationError('Блок уже подтверждён')
      const { rows } = await client.query<{ stage: number; status: string }>(
        'select stage, status from geo_stage_records where block_id = $1',
        [blockId],
      )
      const records = rows
        .filter((r) => isStageId(r.stage) && isStageStatus(r.status))
        .map((r) => ({ stage: r.stage, status: r.status }) as StageRecord)
      const blockers = confirmBlockers(records)
      if (blockers.length) {
        throw new ValidationError(`Не готовы этапы: ${blockers.map((s) => `п.${s.id}`).join(', ')}`)
      }
      await client.query('update geo_blocks set confirmed_at = now(), confirmed_by = $2 where id = $1', [blockId, name])
      await client.query(`insert into geo_history (block_id, user_name, action) values ($1, $2, 'Блок подтверждён')`, [
        blockId,
        name,
      ])
      await client.query('COMMIT')
      await recordAudit('geology', `Подтверждён блок ${block.rows[0].code}`)
      revalidate(blockId)
      return { ok: true, message: 'Блок подтверждён', blockId }
    } catch (error) {
      await client.query('ROLLBACK').catch(() => {})
      throw error
    } finally {
      client.release()
    }
  } catch (error) {
    return fail(error)
  }
}

export async function unconfirmBlock(_prev: GeoActionState, fd: FormData): Promise<GeoActionState> {
  try {
    const user = await assertGeologist()
    const blockId = Number(fd.get('blockId'))
    if (!Number.isInteger(blockId)) throw new ValidationError('Некорректный блок')
    const reason = text(fd, 'reason', 500)
    if (!reason || reason.length < 3) throw new ValidationError('Укажите причину снятия подтверждения')
    await ensureGeologyTables()
    const name = userName(user)
    const { rows } = await pool.query<{ code: string }>(
      `update geo_blocks set confirmed_at = null, confirmed_by = null
        where id = $1 and confirmed_at is not null returning code`,
      [blockId],
    )
    if (!rows[0]) return { ok: false, message: 'Блок не подтверждён' }
    await pool.query(
      `insert into geo_history (block_id, user_name, action, new_value) values ($1, $2, 'Подтверждение снято', $3)`,
      [blockId, name, reason],
    )
    await recordAudit('geology', `Снято подтверждение блока ${rows[0].code}: ${reason}`)
    revalidate(blockId)
    return { ok: true, message: 'Подтверждение снято', blockId }
  } catch (error) {
    return fail(error)
  }
}
