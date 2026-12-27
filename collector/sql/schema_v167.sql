-- THE CAR FILE: every car as one car, whatever plate it carries, and what is
-- known about owning it.
-- ─────────────────────────────────────────────────────────────────────────
-- docs/MASTER-PLAN.md Stage 7; docs/COMPANY-SYSTEM-PLAN.md 2.2, 6.2 and C5.
--
-- WHAT WAS MISSING. `vehicle` is keyed on the plate, one row a plate, written
-- over in place, and 132 of its plates were never cars. So a car that changed
-- plate became a second car with no past; and who owns a car, what it cost,
-- what is still owed on it, when its insurance ends and when it was sold were
-- in nobody's table. The Income Statement could say "no car cost is recorded"
-- and never "139 cars, and nobody has said how they are held".
--
-- HOW IT IS KEPT
--   · A car is its VIN (`car`). Filled from the vehicle records that carry one,
--     by src/car_file.js, never from every plate.
--   · Its plates are dated (`car_plate`). Money, tolls and tickets join by
--     plate AND day, so a plate that moved to another car keeps each car's own.
--   · Everything a person says is a new row. Nothing is edited and nothing is
--     deleted: a wrong row is taken back (`undone_…`) and stays on the list.
--     The database refuses anything else (car_file_keep below).
--   · A schedule of instalments adds up to its contract, to the fils, or the
--     whole contract is refused (car_contract_sum below).
--   · NO COST IS KEPT HERE. A lease payment, a premium and a registration fee
--     are entries in the cost book (cost_entry, schema_v157). A contract says
--     what is DUE; the cost book says what it COST. What this file adds to the
--     cost of a car is only what no bill ever says: how much value it lost,
--     worked out from the price and the rule (api/car_cost.js).
--
-- Every table carries a text fleet_id, so the one-fleet filter
-- (src/fleet_scope.js) covers it by itself.

CREATE TABLE IF NOT EXISTS car (
  id        bigserial PRIMARY KEY,
  vin       text NOT NULL UNIQUE,
  fleet_id  text,
  make      text,
  model     text,
  year      int,
  added_at  timestamptz NOT NULL DEFAULT now(),
  added_by  text NOT NULL DEFAULT 'the vehicle records'
);

-- One row a plate a car carried. from_day empty: since before our records.
-- to_day empty: still on it.
CREATE TABLE IF NOT EXISTS car_plate (
  id         bigserial PRIMARY KEY,
  car_id     bigint NOT NULL REFERENCES car(id),
  plate      text NOT NULL,
  fleet_id   text,
  from_day   date,
  to_day     date,
  source     text NOT NULL DEFAULT 'feed' CHECK (source IN ('feed', 'typed')),
  why        text,
  entered_by text NOT NULL DEFAULT 'the vehicle records',
  entered_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  undone_by  text, undone_at timestamptz, undone_why text,
  CHECK (to_day IS NULL OR from_day IS NULL OR to_day >= from_day)
);
CREATE INDEX IF NOT EXISTS car_plate_plate_idx ON car_plate (plate) WHERE undone_at IS NULL;
CREATE INDEX IF NOT EXISTS car_plate_car_idx ON car_plate (car_id) WHERE undone_at IS NULL;

-- How the car is held, from a day. The row in force on a day is the newest
-- from_day not after it. `price` is what the car cost the company with
-- everything paid to get it (a leased car and an investor's car have none).
-- life_years and resale are this car's own; empty, the company's rule applies.
CREATE TABLE IF NOT EXISTS car_holding (
  id          bigserial PRIMARY KEY,
  car_id      bigint NOT NULL REFERENCES car(id),
  fleet_id    text,
  held_as     text NOT NULL CHECK (held_as IN ('owned', 'financed', 'leased', 'investor')),
  owner       text,
  from_day    date NOT NULL,
  price       numeric(12,2) CHECK (price IS NULL OR price > 0),
  life_years  numeric(4,1) CHECK (life_years IS NULL OR life_years BETWEEN 1 AND 20),
  resale      numeric(12,2) CHECK (resale IS NULL OR resale >= 0),
  receipt_sha text,
  no_proof_why text,
  note        text,
  sheet_id    bigint,
  entered_by  text NOT NULL,
  entered_at  timestamptz NOT NULL DEFAULT clock_timestamp(),
  -- A price above the limit in cost_setting is used in no figure until a
  -- second person approves it: every month's loss of value comes out of it.
  needs_second boolean NOT NULL DEFAULT false,
  second_why  text,
  approved_by text, approved_at timestamptz,
  undone_by   text, undone_at timestamptz, undone_why text,
  CHECK (approved_by IS NULL OR lower(approved_by) <> lower(entered_by)),
  CHECK (held_as IN ('owned', 'financed') OR (price IS NULL AND life_years IS NULL AND resale IS NULL)),
  CHECK (resale IS NULL OR price IS NULL OR resale <= price)
);
CREATE INDEX IF NOT EXISTS car_holding_car_idx ON car_holding (car_id, from_day DESC) WHERE undone_at IS NULL;

-- A lease or a loan, and its payments. `total` is everything the contract
-- takes, the first payment included; the rows of car_instalment add up to it.
CREATE TABLE IF NOT EXISTS car_contract (
  id          bigserial PRIMARY KEY,
  car_id      bigint NOT NULL REFERENCES car(id),
  fleet_id    text,
  kind        text NOT NULL CHECK (kind IN ('lease', 'loan')),
  supplier_id bigint REFERENCES supplier(id),
  number      text,
  signed_on   date NOT NULL,
  ends_on     date NOT NULL,
  total       numeric(12,2) NOT NULL CHECK (total > 0),
  -- A loan: the money borrowed. What is paid above it is the finance charge.
  borrowed    numeric(12,2) CHECK (borrowed IS NULL OR borrowed > 0),
  receipt_sha text,
  no_proof_why text,
  note        text,
  sheet_id    bigint,
  entered_by  text NOT NULL,
  entered_at  timestamptz NOT NULL DEFAULT clock_timestamp(),
  undone_by   text, undone_at timestamptz, undone_why text,
  CHECK (ends_on >= signed_on),
  CHECK (kind = 'loan' OR borrowed IS NULL),
  CHECK (borrowed IS NULL OR borrowed <= total)
);
CREATE INDEX IF NOT EXISTS car_contract_car_idx ON car_contract (car_id) WHERE undone_at IS NULL;

CREATE TABLE IF NOT EXISTS car_instalment (
  id          bigserial PRIMARY KEY,
  contract_id bigint NOT NULL REFERENCES car_contract(id),
  fleet_id    text,
  n           int NOT NULL CHECK (n >= 0),
  due_on      date NOT NULL,
  covers_from date NOT NULL,
  covers_to   date NOT NULL,
  amount      numeric(12,2) NOT NULL CHECK (amount > 0),
  CHECK (covers_to >= covers_from),
  UNIQUE (contract_id, n)
);

-- A paper with an end: registration, insurance, permit. The app reads some
-- registrations from Uber; what a person types stands beside it, never over it.
CREATE TABLE IF NOT EXISTS car_paper (
  id          bigserial PRIMARY KEY,
  car_id      bigint NOT NULL REFERENCES car(id),
  fleet_id    text,
  kind        text NOT NULL CHECK (kind IN ('registration', 'insurance', 'rta_permit', 'other')),
  number      text,
  issuer      text,
  valid_from  date,
  valid_to    date NOT NULL,
  receipt_sha text,
  no_proof_why text,
  note        text,
  sheet_id    bigint,
  entered_by  text NOT NULL,
  entered_at  timestamptz NOT NULL DEFAULT clock_timestamp(),
  undone_by   text, undone_at timestamptz, undone_why text,
  CHECK (valid_from IS NULL OR valid_to >= valid_from)
);
CREATE INDEX IF NOT EXISTS car_paper_car_idx ON car_paper (car_id, kind, valid_to DESC) WHERE undone_at IS NULL;

-- "This one is not needed, and here is why": a named person, a reason and a
-- last day. After that day it stands on the list again.
CREATE TABLE IF NOT EXISTS paper_exception (
  id         bigserial PRIMARY KEY,
  subject    text NOT NULL CHECK (subject IN ('car', 'driver')),
  car_id     bigint REFERENCES car(id),
  person_id  bigint REFERENCES driver(id),
  fleet_id   text,
  kind       text NOT NULL CHECK (kind IN ('registration', 'insurance', 'rta_permit', 'licence')),
  until_day  date NOT NULL,
  why        text NOT NULL CHECK (length(btrim(why)) >= 3),
  set_by     text NOT NULL,
  set_at     timestamptz NOT NULL DEFAULT now(),
  undone_by  text, undone_at timestamptz, undone_why text,
  CHECK ((subject = 'car' AND car_id IS NOT NULL AND person_id IS NULL AND kind <> 'licence')
      OR (subject = 'driver' AND person_id IS NOT NULL AND car_id IS NULL AND kind = 'licence'))
);

-- The day a car left us, and how.
CREATE TABLE IF NOT EXISTS car_end (
  id          bigserial PRIMARY KEY,
  car_id      bigint NOT NULL REFERENCES car(id),
  fleet_id    text,
  kind        text NOT NULL CHECK (kind IN ('sold', 'returned', 'written_off')),
  on_day      date NOT NULL,
  price       numeric(12,2) CHECK (price IS NULL OR price >= 0),
  to_whom     text,
  receipt_sha text,
  no_proof_why text,
  why         text,
  entered_by  text NOT NULL,
  entered_at  timestamptz NOT NULL DEFAULT clock_timestamp(),
  undone_by   text, undone_at timestamptz, undone_why text,
  CHECK (kind = 'sold' OR price IS NULL)
);
CREATE UNIQUE INDEX IF NOT EXISTS car_end_uq ON car_end (car_id) WHERE undone_at IS NULL;

-- One spreadsheet of all the cars: which file, who loaded it, what came of it.
CREATE TABLE IF NOT EXISTS car_sheet (
  id         bigserial PRIMARY KEY,
  fleet_id   text,
  file_name  text NOT NULL,
  file_sha   text NOT NULL,
  rows_read  int NOT NULL,
  rows_saved int NOT NULL,
  rows_same  int NOT NULL,
  rows_refused int NOT NULL,
  refused    jsonb NOT NULL DEFAULT '[]'::jsonb,
  -- The entries it made in the cost book, so one answer covers the list.
  cost_ids   jsonb NOT NULL DEFAULT '[]'::jsonb,
  loaded_by  text NOT NULL,
  loaded_at  timestamptz NOT NULL DEFAULT now()
);

-- Dated settings, never edited: the newest effective_from on a day is in force.
CREATE TABLE IF NOT EXISTS car_setting (
  id             bigserial PRIMARY KEY,
  fleet_id       text,
  key            text NOT NULL CHECK (key IN ('paper_warn_days', 'depreciation_years', 'depreciation_resale_pct')),
  value          numeric(10,2) NOT NULL CHECK (value >= 0),
  effective_from date NOT NULL,
  set_by         text NOT NULL,
  why            text NOT NULL,
  set_at         timestamptz NOT NULL DEFAULT clock_timestamp(),
  CHECK (key <> 'depreciation_resale_pct' OR value <= 90),
  CHECK (key <> 'depreciation_years' OR value BETWEEN 1 AND 20),
  CHECK (key <> 'paper_warn_days' OR value BETWEEN 1 AND 180)
);
CREATE INDEX IF NOT EXISTS car_setting_idx ON car_setting (key, effective_from DESC, id DESC);
-- Forty-five days is what the page already warned at. The rule for loss of
-- value has NO starting value: nobody has given one, and a made-up one would
-- put a made-up cost on every car.
INSERT INTO car_setting (key, value, effective_from, set_by, why)
SELECT 'paper_warn_days', 45, '2026-01-01', 'starting value', 'What the page used before it could be set. The Owner has not confirmed it.'
 WHERE NOT EXISTS (SELECT 1 FROM car_setting WHERE key = 'paper_warn_days');

-- The one car cost no bill ever says. source = 'feed': it is worked out by the
-- app, so the cost form refuses to have it typed as well.
INSERT INTO cost_category (code, label, line, source, source_note, belongs_to, cadence, expected_for, driver_share, ledger_type, second_person, needs_proof, has_vat, owner, sort, note) VALUES
  ('car_depreciation', 'Loss of value (depreciation)', 'vehicle', 'feed', 'worked out from the car file: the price, the years and the resale value', '{car}', 'monthly', 'car', 'never', NULL, 'above_limit', false, false, 'Finance', 165, 'Worked out day by day from the price of the car.')
ON CONFLICT (code) DO NOTHING;
-- A lease is expected of a car that has one (its contract says which months), so
-- a month's gap can be set aside with a reason, like any other.
UPDATE cost_category SET expected_for = 'car' WHERE code = 'car_lease' AND expected_for = 'none';

-- ── what the database keeps by itself ─────────────────────────────────────
CREATE OR REPLACE FUNCTION car_file_keep() RETURNS trigger LANGUAGE plpgsql AS $f$
DECLARE a jsonb; b jsonb; may text[];
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'a % row is never deleted: take it back instead', TG_TABLE_NAME USING ERRCODE = 'P0001';
  END IF;
  /* A plate's last day may be written once: that is what changing plates is.
     A person merged into another takes his rows with him. */
  may := ARRAY['undone_by', 'undone_at', 'undone_why']
    || CASE TG_TABLE_NAME WHEN 'car_plate' THEN ARRAY['to_day'] WHEN 'car_holding' THEN ARRAY['approved_by', 'approved_at'] WHEN 'paper_exception' THEN ARRAY['person_id']
         WHEN 'car_handover' THEN ARRAY['from_person', 'to_person'] WHEN 'car_handover_mark' THEN ARRAY['bears', 'decided_by', 'decided_at', 'decision_why'] ELSE ARRAY[]::text[] END;
  a := to_jsonb(OLD) - may; b := to_jsonb(NEW) - may;
  IF a IS DISTINCT FROM b THEN
    RAISE EXCEPTION 'a % row is never edited: take it back and enter it again', TG_TABLE_NAME USING ERRCODE = 'P0001';
  END IF;
  IF (to_jsonb(OLD) ->> 'undone_at') IS NOT NULL AND (to_jsonb(NEW) ->> 'undone_at') IS DISTINCT FROM (to_jsonb(OLD) ->> 'undone_at') THEN
    RAISE EXCEPTION 'that was already taken back' USING ERRCODE = 'P0001';
  END IF;
  IF TG_TABLE_NAME = 'car_plate' AND (to_jsonb(OLD) ->> 'to_day') IS NOT NULL AND (to_jsonb(NEW) ->> 'to_day') IS DISTINCT FROM (to_jsonb(OLD) ->> 'to_day') THEN
    RAISE EXCEPTION 'the last day on that plate is already recorded: take the row back and enter it again' USING ERRCODE = 'P0001';
  END IF;
  IF TG_TABLE_NAME = 'car_holding' AND (to_jsonb(OLD) ->> 'approved_at') IS NOT NULL AND (to_jsonb(NEW) ->> 'approved_at') IS DISTINCT FROM (to_jsonb(OLD) ->> 'approved_at') THEN
    RAISE EXCEPTION 'that price was already approved' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $f$;
DO $t$ DECLARE x text; BEGIN
  FOREACH x IN ARRAY ARRAY['car_plate', 'car_holding', 'car_contract', 'car_instalment', 'car_paper', 'paper_exception', 'car_end', 'car_sheet', 'car_setting'] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS %I ON %I', x || '_keep', x);
    EXECUTE format('CREATE TRIGGER %I BEFORE UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION car_file_keep()', x || '_keep', x);
  END LOOP;
END $t$;

-- One plate is on one car a day, and one car carries one plate a day.
-- THE ROW IS READ AGAIN WHEN THE TRANSACTION ENDS, never taken from NEW. NEW is
-- the row as it was at that one step. A car first seen with two plates is
-- written plate by plate in one transaction: the first plate goes in with no
-- last day, gets one a moment later, and NEW still said "no last day" at the
-- end. So the check refused what was right, and with it the whole hour's list:
-- one VIN on two plates in the vehicle records, and no car was ever on file
-- and no form of the car file could save (found in review, 2026-12-25;
-- test/car_file_moves.test.mjs, "a car first seen on two plates").
CREATE OR REPLACE FUNCTION car_plate_one() RETURNS trigger LANGUAGE plpgsql AS $f$
DECLARE o record; me record;
BEGIN
  SELECT * INTO me FROM car_plate WHERE id = NEW.id;
  IF NOT FOUND OR me.undone_at IS NOT NULL THEN RETURN NULL; END IF;
  SELECT p.plate, p.car_id = me.car_id AS same_car INTO o FROM car_plate p
   WHERE p.id <> me.id AND p.undone_at IS NULL AND (p.plate = me.plate OR p.car_id = me.car_id)
     AND daterange(p.from_day, p.to_day, '[]') && daterange(me.from_day, me.to_day, '[]') LIMIT 1;
  IF FOUND THEN
    IF o.plate = me.plate AND NOT o.same_car THEN
      RAISE EXCEPTION 'plate % is on another car on some of those days', me.plate USING ERRCODE = 'P0001';
    END IF;
    RAISE EXCEPTION 'this car already carries plate % on some of those days', o.plate USING ERRCODE = 'P0001';
  END IF;
  RETURN NULL;
END $f$;
DROP TRIGGER IF EXISTS car_plate_one_t ON car_plate;
CREATE CONSTRAINT TRIGGER car_plate_one_t AFTER INSERT OR UPDATE ON car_plate DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION car_plate_one();

-- The payments come to the contract, to the fils. Checked when the transaction
-- ends, so the contract and its rows can be written one after the other; a
-- contract with no payment at all is refused too.
CREATE OR REPLACE FUNCTION car_contract_sum() RETURNS trigger LANGUAGE plpgsql AS $f$
DECLARE cid bigint; t numeric; s numeric;
BEGIN
  IF TG_TABLE_NAME = 'car_instalment' THEN cid := NEW.contract_id; ELSE cid := NEW.id; END IF;
  SELECT total INTO t FROM car_contract WHERE id = cid;
  SELECT sum(amount) INTO s FROM car_instalment WHERE contract_id = cid;
  IF s IS DISTINCT FROM t THEN
    RAISE EXCEPTION 'the payments come to AED % and the contract is AED %', to_char(coalesce(s, 0), 'FM999,999,990.00'), to_char(t, 'FM999,999,990.00') USING ERRCODE = 'P0001';
  END IF;
  RETURN NULL;
END $f$;
DROP TRIGGER IF EXISTS car_instalment_sum_t ON car_instalment;
CREATE CONSTRAINT TRIGGER car_instalment_sum_t AFTER INSERT ON car_instalment DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION car_contract_sum();
DROP TRIGGER IF EXISTS car_contract_sum_t ON car_contract;
CREATE CONSTRAINT TRIGGER car_contract_sum_t AFTER INSERT ON car_contract DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION car_contract_sum();
