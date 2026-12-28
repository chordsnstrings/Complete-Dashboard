-- SERVICE BY KILOMETERS, AND SPARE PARTS.
-- ─────────────────────────────────────────────────────────────────────────
-- docs/RUN-PLAN.md, cars and upkeep. Nothing said when a car was due for a
-- service: garage visits kept its kilometers and no rule read them. And parts
-- bought for the shelf had no place: a box of brake pads could be typed only as
-- the cost of one car.
--
-- Nothing is edited or deleted: a wrong row is taken back with its reason
-- (upkeep_keep, sql/schema_v187.sql).

-- ── what a person read on the dashboard of a car ──────────────────────────
CREATE TABLE IF NOT EXISTS car_km (
  id         bigserial PRIMARY KEY,
  car_id     bigint REFERENCES car(id),
  plate      text NOT NULL,
  fleet_id   text,
  on_day     date NOT NULL,
  km         numeric(9,1) NOT NULL CHECK (km > 0 AND km < 2000000),
  why        text,                         -- said when it is lower than one before, or far above
  sheet_name text,
  entered_by text NOT NULL,
  entered_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  undone_by  text, undone_at timestamptz, undone_why text,
  CHECK ((undone_by IS NULL) = (undone_why IS NULL))
);
CREATE INDEX IF NOT EXISTS car_km_plate_idx ON car_km (plate, on_day DESC, id DESC) WHERE undone_at IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS car_km_day_uq ON car_km (plate, on_day, km) WHERE undone_at IS NULL;

-- ── the rules: every so many kilometers, or months ────────────────────────
-- One kind of work (a work type of the garage) for one model, or for all cars.
-- The newest live row of the same kind and model stands; a model's own rule
-- goes before the one for all. `retired`: that rule is gone, so a model falls
-- back to the one for all. `not_needed`: this model never needs this work (an
-- electric car has no oil to change), whatever the rule for all says.
CREATE TABLE IF NOT EXISTS service_rule (
  id         bigserial PRIMARY KEY,
  work_type  text NOT NULL,
  make       text,                         -- both empty: every car
  model      text,
  every_km   int CHECK (every_km BETWEEN 500 AND 200000),
  every_months int CHECK (every_months BETWEEN 1 AND 120),
  retired    boolean NOT NULL DEFAULT false,
  not_needed boolean NOT NULL DEFAULT false,
  why        text NOT NULL,
  set_by     text NOT NULL,
  set_at     timestamptz NOT NULL DEFAULT clock_timestamp(),
  CHECK ((make IS NULL) = (model IS NULL)),
  CHECK (retired OR not_needed OR num_nonnulls(every_km, every_months) >= 1),
  CHECK (NOT not_needed OR model IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS service_rule_idx ON service_rule (work_type, lower(make), lower(model), id DESC);

-- ── the last time, when it is not on a garage visit of ours ───────────────
-- A car serviced before this list existed: a person says when, and at how many
-- kilometers. A finished visit with the same work is read by itself.
CREATE TABLE IF NOT EXISTS service_done (
  id         bigserial PRIMARY KEY,
  car_id     bigint REFERENCES car(id),
  plate      text NOT NULL,
  fleet_id   text,
  work_type  text NOT NULL,
  on_day     date NOT NULL,
  km         numeric(9,1) CHECK (km > 0 AND km < 2000000),
  why        text NOT NULL,
  entered_by text NOT NULL,
  entered_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  undone_by  text, undone_at timestamptz, undone_why text,
  CHECK ((undone_by IS NULL) = (undone_why IS NULL))
);
CREATE INDEX IF NOT EXISTS service_done_plate_idx ON service_done (plate, work_type, on_day DESC) WHERE undone_at IS NULL;

-- ── spare parts ───────────────────────────────────────────────────────────
-- What a part is. Its amount and its price are worked out from part_move.
CREATE TABLE IF NOT EXISTS part (
  id         bigserial PRIMARY KEY,
  name       text NOT NULL,
  number     text,                         -- the maker's or the supplier's number
  fits       text,                         -- which models, in words
  place      text,                         -- where it lies
  keep_at_least numeric(10,2) NOT NULL DEFAULT 0 CHECK (keep_at_least >= 0),
  work_type  text NOT NULL,                -- the kind of work it is used for: the garage line's
  added_by   text NOT NULL,
  added_at   timestamptz NOT NULL DEFAULT clock_timestamp(),
  changed_by text, changed_at timestamptz,
  retired_by text, retired_at timestamptz
);
CREATE UNIQUE INDEX IF NOT EXISTS part_number_uq ON part (lower(regexp_replace(number, '[^A-Za-z0-9]', '', 'g'))) WHERE retired_at IS NULL AND number IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS part_name_uq ON part (lower(name)) WHERE retired_at IS NULL AND number IS NULL;

-- One thing that happened to a part. `qty` is what it did to the shelf: above
-- zero in, below zero out. net and vat are the money that moved with it, the
-- same sign. A part COSTS WHEN IT IS USED: buying puts money on the shelf
-- (cost type parts_stock, on no line of the Income Statement), using it writes
-- a work line on the garage visit at the average price (line_id), and a piece
-- missing in a count is a cost of no car (parts_lost). api/upkeep_parts.js.
CREATE TABLE IF NOT EXISTS part_move (
  id            bigserial PRIMARY KEY,
  part_id       bigint NOT NULL REFERENCES part(id),
  kind          text NOT NULL CHECK (kind IN ('bought', 'used', 'counted')),
  on_day        date NOT NULL,
  qty           numeric(10,2) NOT NULL,
  net           numeric(12,2) NOT NULL DEFAULT 0,
  vat           numeric(12,2) NOT NULL DEFAULT 0,
  counted       numeric(10,2),             -- how many a person found on the shelf
  cost_entry_id bigint REFERENCES cost_entry(id),   -- bought: the supplier's bill
  visit_id      bigint REFERENCES garage_visit(id), -- used: the garage visit
  line_id       bigint REFERENCES garage_line(id),  -- used: the work line it wrote
  why           text,
  entered_by    text NOT NULL,
  entered_at    timestamptz NOT NULL DEFAULT clock_timestamp(),
  undone_by     text, undone_at timestamptz, undone_why text,
  CHECK ((undone_by IS NULL) = (undone_why IS NULL)),
  CHECK (kind <> 'bought' OR (qty > 0 AND net >= 0 AND vat >= 0)),
  CHECK (kind <> 'used' OR (qty < 0 AND net <= 0 AND vat <= 0 AND visit_id IS NOT NULL)),
  CHECK (kind <> 'counted' OR (counted IS NOT NULL AND why IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS part_move_part_idx ON part_move (part_id, id);
CREATE INDEX IF NOT EXISTS part_move_line_idx ON part_move (line_id) WHERE line_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS part_move_entry_idx ON part_move (cost_entry_id) WHERE cost_entry_id IS NOT NULL;

DO $t$ DECLARE x text; BEGIN
  FOREACH x IN ARRAY ARRAY['car_km', 'service_done', 'part_move'] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS %I ON %I', x || '_keep', x);
    EXECUTE format('CREATE TRIGGER %I BEFORE UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION upkeep_keep()', x || '_keep', x);
  END LOOP;
END $t$;

-- ── the cost book learns two words ────────────────────────────────────────
-- A bill for the shelf is on NO line of the Income Statement: what is bought is
-- owned until it is used. The bill itself is in the cost book, waits for a
-- second person above the limit and is owed to its supplier like any other.
-- No line is an empty `line`, and not a ninth word in it: sql/schema_v177.sql
-- sets the words again each time the files are replayed, and refused the row
-- (test/route_smoke.test.mjs, three boots, 2026-12-28). The readers say
-- coalesce(line, 'stock').
ALTER TABLE cost_category ALTER COLUMN line DROP NOT NULL;
UPDATE cost_category SET line = NULL WHERE code = 'parts_stock' AND line IS NOT NULL;
INSERT INTO cost_category (code, label, line, source, source_note, belongs_to, cadence, expected_for, driver_share, ledger_type, second_person, needs_proof, has_vat, owner, sort, note) VALUES
  ('parts_stock', 'Spare parts for the shelf', NULL, 'manual', NULL, '{office,fleet}', 'as_it_happens', 'none', 'never', NULL, 'above_limit', true, true, 'Garage', 135, 'Parts bought before a car needs them. They are a cost of a car on the day they are used, on Spare parts, so this bill is no cost by itself.'),
  ('parts_lost', 'Spare parts missing or broken', 'vehicle', 'feed', 'worked out from the counts on Spare parts', '{office}', 'as_it_happens', 'none', 'never', NULL, 'above_limit', false, false, 'Garage', 136, 'The difference between a count and what should be on the shelf, at the average price.')
ON CONFLICT (code) DO NOTHING;
