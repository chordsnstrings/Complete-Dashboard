-- THE SHIFT PLAN, AND TEXTS A PERSON WRITES (RUN, docs/RUN-PLAN.md, 2026-12-28).
-- ─────────────────────────────────────────────────────────────────────────
-- Who drives which car tomorrow was planned in a spreadsheet and a chat group.
-- Two pages of this product said what had happened (who had the car, which car
-- had no driver) and nothing said what was meant to happen, so a car that stood
-- still because nobody was put on it looked like a car that stood still.
--
--   · One row is one driver on one car for one shift of one day. A driver is on
--     one car in a shift: the database says so by itself (shift_plan_person_uq).
--     Two drivers on one car in a shift is asked about, not refused: one takes
--     over from the other in the middle of it.
--   · Nothing is edited. A row that is changed is taken back, with who and why,
--     and a new one is written: the day keeps its whole history.
--   · The times of the shifts are a setting with a date. A day already planned
--     keeps the times it was planned under. The first times are measured, not
--     ruled: over 10 to 24 December 2026, of 142 driver accounts with at least
--     ten bookings, 81 took nine in ten or more between 06:00 and 18:00 and the
--     other 61 fewer than two in ten. Nobody stood in between.
CREATE TABLE IF NOT EXISTS shift_times (
  id          bigserial PRIMARY KEY,
  from_day    date NOT NULL,
  shifts      jsonb NOT NULL CHECK (jsonb_typeof(shifts) = 'array' AND jsonb_array_length(shifts) BETWEEN 1 AND 3),
  why         text NOT NULL,
  set_by      text NOT NULL,
  set_at      timestamptz NOT NULL DEFAULT now(),
  undone_by   text,
  undone_at   timestamptz,
  undone_why  text
);
CREATE UNIQUE INDEX IF NOT EXISTS shift_times_day_uq ON shift_times (from_day) WHERE undone_at IS NULL;
INSERT INTO shift_times (from_day, shifts, why, set_by)
SELECT DATE '2026-01-01', '[{"code":"day","name":"Day","starts":"06:00","ends":"18:00"},{"code":"night","name":"Night","starts":"18:00","ends":"06:00"}]'::jsonb,
       'Read from when bookings are taken. Nobody has confirmed it.', 'starting value'
 WHERE NOT EXISTS (SELECT 1 FROM shift_times);

CREATE TABLE IF NOT EXISTS shift_plan (
  id          bigserial PRIMARY KEY,
  day         date NOT NULL,
  shift       text NOT NULL CHECK (shift ~ '^[a-z0-9]{1,12}$'),
  plate       text NOT NULL,
  fleet_id    text,
  person_id   bigint NOT NULL REFERENCES driver(id),
  how         text NOT NULL CHECK (how IN ('typed', 'last', 'yesterday', 'last_week', 'usual')),
  -- what was asked before it was saved, and that somebody said yes
  asked       text,
  why         text,
  entered_by  text NOT NULL,
  entered_at  timestamptz NOT NULL DEFAULT now(),
  undone_by   text,
  undone_at   timestamptz,
  undone_why  text
);
CREATE UNIQUE INDEX IF NOT EXISTS shift_plan_person_uq ON shift_plan (day, shift, person_id) WHERE undone_at IS NULL;
CREATE INDEX IF NOT EXISTS shift_plan_day_idx ON shift_plan (day, plate);
CREATE INDEX IF NOT EXISTS shift_plan_person_idx ON shift_plan (person_id, day);

-- The car a driver normally has. One a driver; a new one takes the old one back.
CREATE TABLE IF NOT EXISTS usual_car (
  id          bigserial PRIMARY KEY,
  person_id   bigint NOT NULL REFERENCES driver(id),
  plate       text NOT NULL,
  shift       text NOT NULL CHECK (shift ~ '^[a-z0-9]{1,12}$'),
  fleet_id    text,
  entered_by  text NOT NULL,
  entered_at  timestamptz NOT NULL DEFAULT now(),
  undone_by   text,
  undone_at   timestamptz,
  undone_why  text
);
CREATE UNIQUE INDEX IF NOT EXISTS usual_car_person_uq ON usual_car (person_id) WHERE undone_at IS NULL;
CREATE INDEX IF NOT EXISTS usual_car_plate_idx ON usual_car (plate) WHERE undone_at IS NULL;

-- ── a text a person writes ────────────────────────────────────────────────
-- Every text this product sent was one it wrote by itself, so "the airport gate
-- is closed" went out from somebody's own phone and nobody could say later who
-- had been told. This keeps the words, who wrote them, who said yes when it goes
-- to many people, and for whom. The texts themselves are rows of sms_outbox like
-- every other, sent or held with the reason: the one sender, the same quiet
-- hours, and the SMS log shows them.
CREATE TABLE IF NOT EXISTS person_text (
  id            bigserial PRIMARY KEY,
  message_text  text NOT NULL,
  parts         int NOT NULL CHECK (parts BETWEEN 1 AND 10),
  to_kind       text NOT NULL CHECK (to_kind IN ('one', 'list', 'fleet', 'planned')),
  to_day        date,
  fleet_id      text,
  people        int NOT NULL CHECK (people > 0),
  with_number   int NOT NULL,
  written_by    text NOT NULL,
  written_at    timestamptz NOT NULL DEFAULT now(),
  needs_second  boolean NOT NULL DEFAULT false,
  approved_by   text,
  approved_at   timestamptz,
  undone_by     text,
  undone_at     timestamptz,
  undone_why    text,
  CHECK (approved_by IS NULL OR lower(approved_by) <> lower(written_by))
);
CREATE INDEX IF NOT EXISTS person_text_at_idx ON person_text (written_at DESC);
CREATE INDEX IF NOT EXISTS person_text_wait_idx ON person_text (written_at) WHERE needs_second AND approved_at IS NULL AND undone_at IS NULL;

CREATE TABLE IF NOT EXISTS person_text_to (
  id         bigserial PRIMARY KEY,
  text_id    bigint NOT NULL REFERENCES person_text(id),
  person_id  bigint NOT NULL REFERENCES driver(id),
  -- the row of sms_outbox, sent or held with its reason; empty while the text waits for a second person
  sms_id     bigint
);
CREATE INDEX IF NOT EXISTS person_text_to_text_idx ON person_text_to (text_id);
CREATE INDEX IF NOT EXISTS person_text_to_person_idx ON person_text_to (person_id);

-- What the database keeps by itself: a row is never deleted and never edited,
-- only taken back once. A person merged into another takes the rows along.
CREATE OR REPLACE FUNCTION plan_keep() RETURNS trigger LANGUAGE plpgsql AS $f$
DECLARE a jsonb; b jsonb; may text[];
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'a % row is never deleted: take it back instead', TG_TABLE_NAME USING ERRCODE = 'P0001';
  END IF;
  may := ARRAY['undone_by', 'undone_at', 'undone_why', 'person_id']
    || CASE TG_TABLE_NAME WHEN 'person_text' THEN ARRAY['approved_by', 'approved_at'] WHEN 'person_text_to' THEN ARRAY['sms_id'] ELSE ARRAY[]::text[] END;
  a := to_jsonb(OLD) - may; b := to_jsonb(NEW) - may;
  IF a IS DISTINCT FROM b THEN
    RAISE EXCEPTION 'a % row is never edited: take it back and enter it again', TG_TABLE_NAME USING ERRCODE = 'P0001';
  END IF;
  IF (to_jsonb(OLD) ->> 'undone_at') IS NOT NULL AND (to_jsonb(NEW) ->> 'undone_at') IS DISTINCT FROM (to_jsonb(OLD) ->> 'undone_at') THEN
    RAISE EXCEPTION 'that was already taken back' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $f$;
DO $t$ DECLARE x text; BEGIN
  FOREACH x IN ARRAY ARRAY['shift_times', 'shift_plan', 'usual_car', 'person_text', 'person_text_to'] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS %I ON %I', x || '_keep', x);
    EXECUTE format('CREATE TRIGGER %I BEFORE UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION plan_keep()', x || '_keep', x);
  END LOOP;
END $t$;

-- The outbox takes one more kind. Every kind already allowed is kept.
ALTER TABLE sms_outbox DROP CONSTRAINT IF EXISTS sms_outbox_kind_check;
ALTER TABLE sms_outbox ADD CONSTRAINT sms_outbox_kind_check
  CHECK (kind IN ('reset_code', 'phone_code', 'trip_register', 'cash_deposit', 'cash_run',
                  'target_nudge', 'target_run', 'cash_receipt', 'driver_code', 'person_text'));
