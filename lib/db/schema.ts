import { boolean, date, integer, numeric, pgTable, serial, smallint, text, timestamp, unique } from 'drizzle-orm/pg-core'

export const appSettings = pgTable('app_settings', {
  key: text('key').primaryKey(),
  value: text('value').notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
})

export const stockpiles = pgTable('stockpiles', {
  id: serial('id').primaryKey(),
  name: text('name').notNull().unique(),
  initialTonnage: numeric('initial_tonnage', { precision: 14, scale: 3 }).notNull().default('0'),
  auGrade: numeric('au_grade', { precision: 10, scale: 3 }).notNull().default('0'),
  /** Насыпной вес, т/м³ — для погрузчиков с настройкой по объёму ковша */
  bulkDensity: numeric('bulk_density', { precision: 10, scale: 3 }),
  /** Вес ковша, т — для погрузчиков с настройкой «вес ковша по штабелю» */
  bucketWeightT: numeric('bucket_weight_t', { precision: 10, scale: 3 }),
  isActive: boolean('is_active').notNull().default(true),
  isHistorical: boolean('is_historical').notNull().default(false),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
})

export const loaders = pgTable('loaders', {
  id: serial('id').primaryKey(),
  name: text('name').notNull().unique(),
  /** 'weight' — задан вес ковша; 'volume' — объём ковша, вес = объём × насыпной вес штабеля */
  bucketMode: text('bucket_mode').notNull().default('weight'),
  bucketWeightT: numeric('bucket_weight_t', { precision: 10, scale: 3 }).notNull(),
  bucketVolumeM3: numeric('bucket_volume_m3', { precision: 10, scale: 3 }),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
})

export const oreReceipts = pgTable('ore_receipts', {
  id: serial('id').primaryKey(),
  stockpileId: integer('stockpile_id').notNull(),
  occurredAt: timestamp('occurred_at', { withTimezone: true }).notNull().defaultNow(),
  truckNumber: text('truck_number'),
  ticketNumber: text('ticket_number'),
  netWeightT: numeric('net_weight_t', { precision: 12, scale: 3 }).notNull(),
  note: text('note'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
})

export const oreFeeds = pgTable('ore_feeds', {
  id: serial('id').primaryKey(),
  stockpileId: integer('stockpile_id').notNull(),
  occurredAt: timestamp('occurred_at', { withTimezone: true }).notNull().defaultNow(),
  bucketCount: numeric('bucket_count', { precision: 10, scale: 1, mode: 'number' }).notNull(),
  bucketWeightT: numeric('bucket_weight_t', { precision: 10, scale: 3 }).notNull(),
  loader: text('loader'),
  loaderId: integer('loader_id'),
  auGrade: numeric('au_grade', { precision: 10, scale: 3 }).notNull().default('0'),
  shiftDate: date('shift_date'),
  shiftNo: smallint('shift_no'),
  /**
   * process       — подача в переработку;
   * crush_feed    — пульт: ковш со штабеля в бункер дробилки (только учёт, на остатки не влияет);
   * cone_out      — пульт: ковш с конуса на целевой штабель (только учёт, на остатки не влияет);
   * crush_process — расчётная часть дроблёной руды, ушедшая в переработку (подано − снято с конуса).
   */
  feedKind: text('feed_kind').notNull().default('process'),
  crushingOpId: integer('crushing_op_id'),
  note: text('note'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
})

export const crushingOps = pgTable('crushing_ops', {
  id: serial('id').primaryKey(),
  occurredAt: timestamp('occurred_at', { withTimezone: true }).notNull().defaultNow(),
  shiftDate: date('shift_date').notNull(),
  shiftNo: smallint('shift_no').notNull(),
  targetStockpileId: integer('target_stockpile_id').notNull(),
  loaderId: integer('loader_id'),
  loader: text('loader'),
  bucketWeightT: numeric('bucket_weight_t', { precision: 10, scale: 3 }).notNull(),
  /** manual — введено оператором; loader — рассчитано по съёму с конуса из пульта погрузчика */
  sourceKind: text('source_kind').notNull().default('manual'),
  note: text('note'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
})

export const crushingLines = pgTable('crushing_lines', {
  id: serial('id').primaryKey(),
  opId: integer('op_id').notNull(),
  sourceStockpileId: integer('source_stockpile_id').notNull(),
  bucketCount: numeric('bucket_count', { precision: 10, scale: 1, mode: 'number' }).notNull(),
  /** Вес ковша для этого исходного штабеля; null в старых записях — берётся из операции */
  bucketWeightT: numeric('bucket_weight_t', { precision: 10, scale: 3 }),
  auGrade: numeric('au_grade', { precision: 10, scale: 3 }).notNull().default('0'),
})

/** Уточнение остатка по маркшейдерскому замеру: delta_t > 0 — излишек, < 0 — недостача */
export const stockpileAdjustments = pgTable('stockpile_adjustments', {
  id: serial('id').primaryKey(),
  stockpileId: integer('stockpile_id').notNull(),
  occurredAt: timestamp('occurred_at', { withTimezone: true }).notNull().defaultNow(),
  deltaT: numeric('delta_t', { precision: 14, scale: 3 }).notNull(),
  note: text('note'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
})

export const kirankanStockpiles = pgTable('kirankan_stockpiles', {
  id: serial('id').primaryKey(),
  name: text('name').notNull().unique(),
  auGrade: numeric('au_grade', { precision: 10, scale: 3 }).notNull().default('0'),
  isHistorical: boolean('is_historical').notNull().default(false),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
})

export const kirankanReceipts = pgTable('kirankan_receipts', {
  id: serial('id').primaryKey(),
  stockpileId: integer('stockpile_id').notNull(),
  occurredAt: timestamp('occurred_at', { withTimezone: true }).notNull().defaultNow(),
  truckNumber: text('truck_number'),
  ticketNumber: text('ticket_number'),
  netWeightT: numeric('net_weight_t', { precision: 12, scale: 3 }).notNull(),
  note: text('note'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
})

export const kirankanShipments = pgTable('kirankan_shipments', {
  id: serial('id').primaryKey(),
  stockpileId: integer('stockpile_id').notNull(),
  occurredAt: timestamp('occurred_at', { withTimezone: true }).notNull().defaultNow(),
  truckNumber: text('truck_number'),
  ticketNumber: text('ticket_number'),
  netWeightT: numeric('net_weight_t', { precision: 12, scale: 3 }).notNull(),
  auGrade: numeric('au_grade', { precision: 10, scale: 3 }).notNull().default('0'),
  note: text('note'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
})

export const kirankanAdjustments = pgTable('kirankan_adjustments', {
  id: serial('id').primaryKey(),
  stockpileId: integer('stockpile_id').notNull(),
  occurredAt: timestamp('occurred_at', { withTimezone: true }).notNull().defaultNow(),
  deltaT: numeric('delta_t', { precision: 14, scale: 3 }).notNull(),
  note: text('note'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
})

export const shiftClosures = pgTable(
  'shift_closures',
  {
    id: serial('id').primaryKey(),
    shiftDate: date('shift_date').notNull(),
    shiftNo: smallint('shift_no').notNull(),
    scaleT: numeric('scale_t', { precision: 12, scale: 3 }).notNull(),
    fedT: numeric('fed_t', { precision: 12, scale: 3 }).notNull(),
    blendGrade: numeric('blend_grade', { precision: 10, scale: 3 }).notNull().default('0'),
    targetStockpileId: integer('target_stockpile_id'),
    occurredAt: timestamp('occurred_at', { withTimezone: true }).notNull(),
    note: text('note'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique().on(t.shiftDate, t.shiftNo)],
)

/** delta_t > 0 — досписание со штабеля, delta_t < 0 — возврат излишка в штабель */
export const shiftClosureLines = pgTable('shift_closure_lines', {
  id: serial('id').primaryKey(),
  closureId: integer('closure_id').notNull(),
  stockpileId: integer('stockpile_id').notNull(),
  deltaT: numeric('delta_t', { precision: 14, scale: 3 }).notNull(),
  auGrade: numeric('au_grade', { precision: 10, scale: 3 }).notNull().default('0'),
})

export const shiftPlans = pgTable(
  'shift_plans',
  {
    id: serial('id').primaryKey(),
    shiftDate: date('shift_date').notNull(),
    shiftNo: smallint('shift_no').notNull(),
    stockpileId: integer('stockpile_id').notNull(),
    plannedT: numeric('planned_t', { precision: 12, scale: 3 }).notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique().on(t.shiftDate, t.shiftNo, t.stockpileId)],
)

export const crushingPlans = pgTable(
  'crushing_plans',
  {
    id: serial('id').primaryKey(),
    shiftDate: date('shift_date').notNull(),
    shiftNo: smallint('shift_no').notNull(),
    stockpileId: integer('stockpile_id').notNull(),
    plannedT: numeric('planned_t', { precision: 12, scale: 3 }).notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique().on(t.shiftDate, t.shiftNo, t.stockpileId)],
)

export const shiftPlanAlts = pgTable(
  'shift_plan_alts',
  {
    id: serial('id').primaryKey(),
    shiftDate: date('shift_date').notNull(),
    shiftNo: smallint('shift_no').notNull(),
    stockpileId: integer('stockpile_id').notNull(),
    plannedT: numeric('planned_t', { precision: 12, scale: 3 }).notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique().on(t.shiftDate, t.shiftNo, t.stockpileId)],
)

export const monthlyPlans = pgTable('monthly_plans', {
  month: date('month').primaryKey(),
  tonnageT: numeric('tonnage_t', { precision: 14, scale: 3 }).notNull(),
  auGrade: numeric('au_grade', { precision: 10, scale: 3 }).notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
})

export const crushingPlanTargets = pgTable('crushing_plan_targets', {
  shiftDate: date('shift_date').notNull(),
  shiftNo: smallint('shift_no').notNull(),
  targetStockpileId: integer('target_stockpile_id').notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
})
