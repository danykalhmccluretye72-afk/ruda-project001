-- Схема БД учёта рудного склада. Скрипт идемпотентен: можно запускать повторно.

CREATE TABLE IF NOT EXISTS app_settings (
  key text PRIMARY KEY,
  value text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS stockpiles (
  id serial PRIMARY KEY,
  name text NOT NULL UNIQUE,
  initial_tonnage numeric(14,3) NOT NULL DEFAULT 0,
  au_grade numeric(10,3) NOT NULL DEFAULT 0,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE stockpiles ADD COLUMN IF NOT EXISTS is_historical boolean NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS loaders (
  id serial PRIMARY KEY,
  name text NOT NULL UNIQUE,
  bucket_weight_t numeric(10,3) NOT NULL,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS ore_receipts (
  id serial PRIMARY KEY,
  stockpile_id integer NOT NULL,
  occurred_at timestamptz NOT NULL DEFAULT now(),
  truck_number text,
  ticket_number text,
  net_weight_t numeric(12,3) NOT NULL,
  note text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS ore_feeds (
  id serial PRIMARY KEY,
  stockpile_id integer NOT NULL,
  occurred_at timestamptz NOT NULL DEFAULT now(),
  bucket_count numeric(10,1) NOT NULL,
  bucket_weight_t numeric(10,3) NOT NULL,
  loader text,
  loader_id integer,
  au_grade numeric(10,3) NOT NULL DEFAULT 0,
  shift_date date,
  shift_no smallint,
  note text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS shift_plans (
  id serial PRIMARY KEY,
  shift_date date NOT NULL,
  shift_no smallint NOT NULL,
  stockpile_id integer NOT NULL,
  planned_t numeric(12,3) NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (shift_date, shift_no, stockpile_id)
);

-- Дробление: перемещение руды из одного или нескольких штабелей в целевой (учёт ковшами)
CREATE TABLE IF NOT EXISTS crushing_ops (
  id serial PRIMARY KEY,
  occurred_at timestamptz NOT NULL DEFAULT now(),
  shift_date date NOT NULL,
  shift_no smallint NOT NULL,
  target_stockpile_id integer NOT NULL,
  loader_id integer,
  loader text,
  bucket_weight_t numeric(10,3) NOT NULL,
  note text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS crushing_lines (
  id serial PRIMARY KEY,
  op_id integer NOT NULL REFERENCES crushing_ops(id) ON DELETE CASCADE,
  source_stockpile_id integer NOT NULL,
  bucket_count numeric(10,1) NOT NULL,
  au_grade numeric(10,3) NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS crushing_ops_target_time_idx ON crushing_ops (target_stockpile_id, occurred_at);
CREATE INDEX IF NOT EXISTS crushing_lines_op_idx ON crushing_lines (op_id);
CREATE INDEX IF NOT EXISTS crushing_lines_source_idx ON crushing_lines (source_stockpile_id);

CREATE INDEX IF NOT EXISTS ore_feeds_stockpile_time_idx ON ore_feeds (stockpile_id, occurred_at);
CREATE INDEX IF NOT EXISTS ore_feeds_shift_idx ON ore_feeds (shift_date, shift_no);
CREATE INDEX IF NOT EXISTS ore_receipts_stockpile_time_idx ON ore_receipts (stockpile_id, occurred_at);

-- Участок Киранкан: собственные штабели, поступление, отгрузка на Перевальное, корректировки остатка
CREATE TABLE IF NOT EXISTS kirankan_stockpiles (
  id serial PRIMARY KEY,
  name text NOT NULL UNIQUE,
  au_grade numeric(10,3) NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE kirankan_stockpiles ADD COLUMN IF NOT EXISTS is_historical boolean NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS kirankan_receipts (
  id serial PRIMARY KEY,
  stockpile_id integer NOT NULL REFERENCES kirankan_stockpiles(id) ON DELETE CASCADE,
  occurred_at timestamptz NOT NULL DEFAULT now(),
  truck_number text,
  ticket_number text,
  net_weight_t numeric(12,3) NOT NULL,
  note text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS kirankan_shipments (
  id serial PRIMARY KEY,
  stockpile_id integer NOT NULL REFERENCES kirankan_stockpiles(id) ON DELETE CASCADE,
  occurred_at timestamptz NOT NULL DEFAULT now(),
  truck_number text,
  ticket_number text,
  net_weight_t numeric(12,3) NOT NULL,
  au_grade numeric(10,3) NOT NULL DEFAULT 0,
  note text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS kirankan_adjustments (
  id serial PRIMARY KEY,
  stockpile_id integer NOT NULL REFERENCES kirankan_stockpiles(id) ON DELETE CASCADE,
  occurred_at timestamptz NOT NULL DEFAULT now(),
  delta_t numeric(14,3) NOT NULL,
  note text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS kirankan_receipts_pile_time_idx ON kirankan_receipts (stockpile_id, occurred_at);
CREATE INDEX IF NOT EXISTS kirankan_shipments_pile_time_idx ON kirankan_shipments (stockpile_id, occurred_at);
CREATE INDEX IF NOT EXISTS kirankan_adjustments_pile_time_idx ON kirankan_adjustments (stockpile_id, occurred_at);

CREATE TABLE IF NOT EXISTS shift_closures (
  id serial PRIMARY KEY,
  shift_date date NOT NULL,
  shift_no smallint NOT NULL,
  scale_t numeric(12,3) NOT NULL,
  fed_t numeric(12,3) NOT NULL,
  blend_grade numeric(10,3) NOT NULL DEFAULT 0,
  target_stockpile_id integer REFERENCES stockpiles(id) ON DELETE SET NULL,
  occurred_at timestamptz NOT NULL,
  note text,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (shift_date, shift_no)
);

CREATE TABLE IF NOT EXISTS shift_closure_lines (
  id serial PRIMARY KEY,
  closure_id integer NOT NULL REFERENCES shift_closures(id) ON DELETE CASCADE,
  stockpile_id integer NOT NULL REFERENCES stockpiles(id) ON DELETE CASCADE,
  delta_t numeric(14,3) NOT NULL,
  au_grade numeric(10,3) NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS shift_closure_lines_closure_idx ON shift_closure_lines (closure_id);

CREATE TABLE IF NOT EXISTS stockpile_adjustments (
  id serial PRIMARY KEY,
  stockpile_id integer NOT NULL REFERENCES stockpiles(id) ON DELETE CASCADE,
  occurred_at timestamptz NOT NULL DEFAULT now(),
  delta_t numeric(14,3) NOT NULL,
  note text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS stockpile_adjustments_pile_idx ON stockpile_adjustments (stockpile_id, occurred_at);

INSERT INTO loaders (name, bucket_weight_t)
SELECT 'Погрузчик №1', 5 WHERE NOT EXISTS (SELECT 1 FROM loaders);

ALTER TABLE ore_feeds ALTER COLUMN bucket_count TYPE numeric(10,1);
ALTER TABLE crushing_lines ALTER COLUMN bucket_count TYPE numeric(10,1);

ALTER TABLE loaders ADD COLUMN IF NOT EXISTS bucket_mode text NOT NULL DEFAULT 'weight';
ALTER TABLE loaders ADD COLUMN IF NOT EXISTS bucket_volume_m3 numeric(10,3);
ALTER TABLE stockpiles ADD COLUMN IF NOT EXISTS bulk_density numeric(10,3);
ALTER TABLE crushing_lines ADD COLUMN IF NOT EXISTS bucket_weight_t numeric(10,3);
UPDATE crushing_lines l SET bucket_weight_t = o.bucket_weight_t
  FROM crushing_ops o
  WHERE o.id = l.op_id AND l.bucket_weight_t IS NULL;

ALTER TABLE stockpiles ADD COLUMN IF NOT EXISTS bucket_weight_t numeric(10,3);
ALTER TABLE ore_feeds ADD COLUMN IF NOT EXISTS feed_kind text NOT NULL DEFAULT 'process';
ALTER TABLE ore_feeds ADD COLUMN IF NOT EXISTS crushing_op_id integer REFERENCES crushing_ops(id) ON DELETE CASCADE;
ALTER TABLE crushing_ops ADD COLUMN IF NOT EXISTS source_kind text NOT NULL DEFAULT 'manual';
CREATE INDEX IF NOT EXISTS ore_feeds_shift_kind_idx ON ore_feeds (shift_date, shift_no, feed_kind);

CREATE TABLE IF NOT EXISTS crushing_plans (
  id serial PRIMARY KEY,
  shift_date date NOT NULL,
  shift_no smallint NOT NULL,
  stockpile_id integer NOT NULL REFERENCES stockpiles(id) ON DELETE CASCADE,
  planned_t numeric(12,3) NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (shift_date, shift_no, stockpile_id)
);

CREATE TABLE IF NOT EXISTS crushing_plan_targets (
  shift_date date NOT NULL,
  shift_no smallint NOT NULL,
  target_stockpile_id integer NOT NULL REFERENCES stockpiles(id) ON DELETE CASCADE,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (shift_date, shift_no)
);

CREATE TABLE IF NOT EXISTS shift_plan_alts (
  id serial PRIMARY KEY,
  shift_date date NOT NULL,
  shift_no smallint NOT NULL,
  stockpile_id integer NOT NULL REFERENCES stockpiles(id) ON DELETE CASCADE,
  planned_t numeric(12,3) NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (shift_date, shift_no, stockpile_id)
);

CREATE TABLE IF NOT EXISTS monthly_plans (
  month date PRIMARY KEY,
  tonnage_t numeric(14,3) NOT NULL,
  au_grade numeric(10,3) NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Геология: эксплуатационные блоки
CREATE TABLE IF NOT EXISTS geo_blocks (
  id serial PRIMARY KEY,
  code text NOT NULL UNIQUE,
  area text NOT NULL,
  period_from date,
  period_to date,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by text,
  confirmed_at timestamptz,
  confirmed_by text,
  CHECK (period_from IS NULL OR period_to IS NULL OR period_from <= period_to)
);
CREATE TABLE IF NOT EXISTS geo_stage_records (
  block_id integer NOT NULL REFERENCES geo_blocks(id) ON DELETE CASCADE,
  stage smallint NOT NULL CHECK (stage BETWEEN 1 AND 7),
  status text NOT NULL DEFAULT 'empty' CHECK (status IN ('empty','in_progress','ready','attention')),
  au_grade numeric(10,3) CHECK (au_grade >= 0),
  ag_grade numeric(10,3) CHECK (ag_grade >= 0),
  tonnage_t numeric(14,3) CHECK (tonnage_t >= 0),
  sample_count integer CHECK (sample_count >= 0),
  responsible text,
  measured_on date,
  source text,
  comment text,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by text,
  PRIMARY KEY (block_id, stage)
);
CREATE TABLE IF NOT EXISTS geo_comments (
  id bigserial PRIMARY KEY,
  block_id integer NOT NULL REFERENCES geo_blocks(id) ON DELETE CASCADE,
  stage smallint CHECK (stage BETWEEN 1 AND 7),
  body text NOT NULL,
  author text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS geo_comments_block_idx ON geo_comments (block_id, created_at DESC);
CREATE TABLE IF NOT EXISTS geo_history (
  id bigserial PRIMARY KEY,
  block_id integer NOT NULL REFERENCES geo_blocks(id) ON DELETE CASCADE,
  stage smallint,
  at timestamptz NOT NULL DEFAULT now(),
  user_name text NOT NULL,
  action text NOT NULL,
  field text,
  old_value text,
  new_value text
);
CREATE INDEX IF NOT EXISTS geo_history_block_idx ON geo_history (block_id, at DESC);
