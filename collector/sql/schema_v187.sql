-- A CAR ADDED BY HAND, A LIST OF FINES FROM A FILE, A SECOND PERSON FOR A
-- GARAGE BILL, AND THE DAY A CAR OFF THE ROAD IS EXPECTED BACK.
-- ─────────────────────────────────────────────────────────────────────────
-- docs/RUN-PLAN.md, cars and upkeep. Measured on a practice copy, December 2026:
--   · nobody could add a car. Every form answered "not on our car list", and
--     the list came only from what a platform reports (vehicle, vehicle_profile);
--   · fines were typed one at a time, and a saved one could not be given its
--     driver or its picture without being taken out and typed again;
--   · a garage bill of AED 6,300 counted the moment one person typed it, while
--     the same amount in the cost book waits for a second person;
--   · a reason was set for one car at a time, with no day it is expected back.
--
-- Everything a person says here is a new row: taken back or answered once,
-- never edited, never deleted (car_added_keep below).

-- ── a car added by hand ───────────────────────────────────────────────────
-- What was typed, kept as it was typed. The car itself is where every reader
-- already looks: `vehicle`, and `vehicle_profile` under the platform 'typed'
-- (src/car_add.js), so it is on every list the moment it is saved. `was` is
-- the vehicle row the plate had before, put back if the car is taken back.
CREATE TABLE IF NOT EXISTS car_added (
  id           bigserial PRIMARY KEY,
  car_id       bigint NOT NULL REFERENCES car(id),
  car_plate_id bigint NOT NULL REFERENCES car_plate(id),
  fleet_id     text NOT NULL,
  plate        text NOT NULL,
  vin          text NOT NULL,
  make         text NOT NULL,
  model        text NOT NULL,
  year         int NOT NULL CHECK (year BETWEEN 1980 AND 2100),
  color        text,
  first_day    date NOT NULL,
  note         text,
  was          jsonb,
  vin_before   text,                        -- the VIN the records had on this plate then: another car's
  sheet_name   text,                        -- the spreadsheet it came from, with its row
  entered_by   text NOT NULL,
  entered_at   timestamptz NOT NULL DEFAULT clock_timestamp(),
  -- a platform has reported it since: the two are one car (src/car_add.js)
  joined_at    timestamptz,
  joined_how   text,
  -- a platform reports another VIN on the plate, and a person who read the card
  -- said ours is right: that VIN is not asked about again (api/car_add.js settleVin)
  vin_not      text[] NOT NULL DEFAULT '{}',
  vin_not_by   text, vin_not_at timestamptz, vin_not_why text,
  undone_by    text, undone_at timestamptz, undone_why text,
  CHECK ((undone_by IS NULL) = (undone_why IS NULL))
);
-- For a copy that was made before those four columns.
ALTER TABLE car_added ADD COLUMN IF NOT EXISTS vin_not text[] NOT NULL DEFAULT '{}';
ALTER TABLE car_added ADD COLUMN IF NOT EXISTS vin_not_by text;
ALTER TABLE car_added ADD COLUMN IF NOT EXISTS vin_not_at timestamptz;
ALTER TABLE car_added ADD COLUMN IF NOT EXISTS vin_not_why text;
CREATE UNIQUE INDEX IF NOT EXISTS car_added_live_uq ON car_added (car_id) WHERE undone_at IS NULL;
CREATE INDEX IF NOT EXISTS car_added_plate_idx ON car_added (plate) WHERE undone_at IS NULL;

-- ── fines ─────────────────────────────────────────────────────────────────
-- One file of fines, with one picture or PDF for all of them. The rows that
-- were refused are kept by their row number and reason.
CREATE TABLE IF NOT EXISTS fine_sheet (
  id           bigserial PRIMARY KEY,
  fleet_id     text,                        -- empty: the file held cars of more than one fleet
  file_name    text NOT NULL,
  file_sha     text NOT NULL,
  receipt_sha  text,
  no_proof_why text,
  rows_read    int NOT NULL,
  rows_saved   int NOT NULL,
  refused      jsonb NOT NULL DEFAULT '[]'::jsonb,
  loaded_by    text NOT NULL,
  loaded_at    timestamptz NOT NULL DEFAULT clock_timestamp(),
  CHECK ((receipt_sha IS NULL) <> (no_proof_why IS NULL))
);
ALTER TABLE fine_notice ADD COLUMN IF NOT EXISTS sheet_id bigint REFERENCES fine_sheet(id);
CREATE INDEX IF NOT EXISTS fine_notice_sheet_idx ON fine_notice (sheet_id) WHERE sheet_id IS NOT NULL;
-- What was added to a fine after it was saved, or put right on it: the driver
-- or the picture. The driver stands on fine_notice (every reader reads him
-- there) and who stood there before is here; the picture stands here.
CREATE TABLE IF NOT EXISTS fine_change (
  id            bigserial PRIMARY KEY,
  fine_id       bigint NOT NULL REFERENCES fine_notice(id),
  fleet_id      text NOT NULL,
  kind          text NOT NULL CHECK (kind IN ('driver', 'picture')),
  person_id     bigint REFERENCES driver(id),
  was_person_id bigint REFERENCES driver(id),
  receipt_sha   text,
  why           text,
  by_whom       text NOT NULL,
  at            timestamptz NOT NULL DEFAULT clock_timestamp(),
  CHECK (kind <> 'picture' OR receipt_sha IS NOT NULL),
  CHECK (kind <> 'driver' OR why IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS fine_change_idx ON fine_change (fine_id, id DESC);
CREATE UNIQUE INDEX IF NOT EXISTS fine_change_picture_uq ON fine_change (fine_id) WHERE kind = 'picture';

-- ── a garage bill above the limit waits for a second person ───────────────
-- One row is one bill asked about: the work lines of an invoice, or of a visit
-- that has no invoice yet. Its lines carry `second_id`. A line counts when it
-- has none (it was under the limit, or it was typed before this rule: those
-- stay counted) or when its bill was approved. api/garage_second.js.
CREATE TABLE IF NOT EXISTS garage_second (
  id           bigserial PRIMARY KEY,
  visit_id     bigint REFERENCES garage_visit(id),
  invoice_id   bigint REFERENCES garage_invoice(id),
  import_id    bigint REFERENCES garage_import(id),   -- the bills above the limit in one load of old invoices
  why          text NOT NULL,
  asked_by     text NOT NULL,               -- who typed the last line of it: never the one who approves
  asked_at     timestamptz NOT NULL DEFAULT clock_timestamp(),
  approved_by  text, approved_at timestamptz,
  refused_by   text, refused_at timestamptz, refused_why text,
  dropped_at   timestamptz,                 -- a line was taken out and the rest is under the limit
  CHECK (num_nonnulls(visit_id, import_id) = 1),
  CHECK (num_nonnulls(approved_at, refused_at, dropped_at) <= 1),
  CHECK ((refused_by IS NULL) = (refused_why IS NULL))
);
CREATE INDEX IF NOT EXISTS garage_second_visit_idx ON garage_second (visit_id);
CREATE INDEX IF NOT EXISTS garage_second_open_idx ON garage_second (id) WHERE approved_at IS NULL AND refused_at IS NULL AND dropped_at IS NULL;
ALTER TABLE garage_line ADD COLUMN IF NOT EXISTS second_id bigint REFERENCES garage_second(id);
-- True on every line that was there before this rule: it stays counted. A line
-- written from now on is held against the limit.
ALTER TABLE garage_line ADD COLUMN IF NOT EXISTS before_second boolean NOT NULL DEFAULT true;
ALTER TABLE garage_line ALTER COLUMN before_second SET DEFAULT false;
-- A part taken from our own shelf (part_move, sql/schema_v188.sql): its bill was
-- the supplier's, which had its own second person.
ALTER TABLE garage_line ADD COLUMN IF NOT EXISTS from_shelf boolean NOT NULL DEFAULT false;
CREATE INDEX IF NOT EXISTS garage_line_second_idx ON garage_line (second_id) WHERE second_id IS NOT NULL;

-- ── off the road: the day it is expected back ─────────────────────────────
ALTER TABLE car_out_of_service ADD COLUMN IF NOT EXISTS expected_back date;

-- ── nothing edited, nothing deleted ───────────────────────────────────────
CREATE OR REPLACE FUNCTION upkeep_keep() RETURNS trigger LANGUAGE plpgsql AS $f$
DECLARE a jsonb; b jsonb; once text[]; may text[]; k text;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'a % row is never deleted: take it back instead', TG_TABLE_NAME USING ERRCODE = 'P0001';
  END IF;
  /* What may be answered once, and what may follow a fact kept elsewhere. */
  once := CASE TG_TABLE_NAME WHEN 'car_added' THEN ARRAY['undone_by', 'undone_at', 'undone_why', 'joined_at', 'joined_how']
      WHEN 'garage_second' THEN ARRAY['approved_by', 'approved_at', 'refused_by', 'refused_at', 'refused_why', 'dropped_at']
      WHEN 'fine_change' THEN ARRAY[]::text[] WHEN 'fine_sheet' THEN ARRAY[]::text[]
      WHEN 'part_move' THEN ARRAY['line_id', 'undone_by', 'undone_at', 'undone_why']
      ELSE ARRAY['undone_by', 'undone_at', 'undone_why'] END;
  may := CASE TG_TABLE_NAME WHEN 'car_added' THEN ARRAY['vin_not', 'vin_not_by', 'vin_not_at', 'vin_not_why'] WHEN 'fine_change' THEN ARRAY['person_id', 'was_person_id'] WHEN 'garage_second' THEN ARRAY['asked_by', 'why'] ELSE ARRAY[]::text[] END;
  a := to_jsonb(OLD) - once - may; b := to_jsonb(NEW) - once - may;
  IF a IS DISTINCT FROM b THEN
    RAISE EXCEPTION 'a % row is never edited: take it back and enter it again', TG_TABLE_NAME USING ERRCODE = 'P0001';
  END IF;
  a := to_jsonb(OLD); b := to_jsonb(NEW);
  FOREACH k IN ARRAY once LOOP
    IF a ->> k IS NOT NULL AND a ->> k IS DISTINCT FROM b ->> k THEN
      RAISE EXCEPTION 'that was already answered: it cannot be answered twice' USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  RETURN NEW;
END $f$;
DO $t$ DECLARE x text; BEGIN
  FOREACH x IN ARRAY ARRAY['car_added', 'fine_sheet', 'fine_change', 'garage_second'] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS %I ON %I', x || '_keep', x);
    EXECUTE format('CREATE TRIGGER %I BEFORE UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION upkeep_keep()', x || '_keep', x);
  END LOOP;
END $t$;
