-- UNAUTHORIZED TRIPS THAT BECOME MONEY: the case, its history, what was
-- received for it, the places a car may be with somebody in it, and the rules
-- (docs/COMPANY-SYSTEM-PLAN.md section 5A; docs/MASTER-PLAN.md stage 4).
-- ─────────────────────────────────────────────────────────────────────────
-- WHY A CASE HAS A TABLE OF ITS OWN. The journeys no booking explains are in
-- occupancy_segment, and src/reconcile.js deletes and writes that table again
-- on every pass: a journey's start moves by minutes when FMS files its final
-- record, and its row can go altogether when a sensor is judged broken. A
-- decision about a person, and money received because of it, cannot hang on a
-- row that may not be there tomorrow. So the evidence is COPIED here when the
-- case opens (evidence, est_*) and never written again.
--
-- WHAT IS NEVER DONE HERE. No row is deleted and no amount is changed. A
-- mistake in the money is a second row that names the first (reverses_id); a
-- decision that was wrong is another decision, and unbooked_case_event keeps
-- both with who made them.

-- ── 1. the case ──────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS unbooked_case (
  id             BIGSERIAL PRIMARY KEY,
  -- the car, and the journey as it was when the case opened
  plate          TEXT NOT NULL,
  fleet_id       TEXT,
  started_at     TIMESTAMPTZ NOT NULL,
  ended_at       TIMESTAMPTZ NOT NULL,
  -- everything the page shows as "what the app saw": sources, places, km,
  -- nearest booking, who it names and why, which tests it passed or failed
  evidence       JSONB NOT NULL,
  grade          TEXT NOT NULL CHECK (grade IN ('strong', 'possible')),
  -- what such a trip usually pays: a range, never a charge
  est_low        NUMERIC(12,2) CHECK (est_low IS NULL OR est_low >= 0),
  est_mid        NUMERIC(12,2),
  est_high       NUMERIC(12,2),
  est_basis      TEXT CHECK (est_basis IS NULL OR est_basis IN ('same_trip', 'same_distance', 'per_km')),
  est_bookings   INTEGER,
  -- the driver the case is about. Null until somebody is named.
  person_id      BIGINT REFERENCES driver(id),
  person_name    TEXT,
  person_how     TEXT CHECK (person_how IS NULL OR person_how IN ('evidence', 'person')),
  status         TEXT NOT NULL DEFAULT 'found'
                 CHECK (status IN ('found', 'reviewed', 'asked', 'answered', 'confirmed', 'refused', 'explained')),
  opened_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  reviewed_at    TIMESTAMPTZ,
  reviewed_by    TEXT,
  asked_at       TIMESTAMPTZ,
  asked_by       TEXT,
  asked_how      TEXT CHECK (asked_how IS NULL OR asked_how IN ('person', 'text')),
  answered_at    TIMESTAMPTZ,
  answer         TEXT CHECK (answer IS NULL OR answer IN ('paid', 'not_paid', 'not_me')),
  answer_note    TEXT,
  -- 'not me' stops the case until a person has looked at who was driving
  blocked        BOOLEAN NOT NULL DEFAULT false,
  decided_at     TIMESTAMPTZ,
  decided_by     TEXT,
  agreed_aed     NUMERIC(12,2) CHECK (agreed_aed IS NULL OR agreed_aed > 0),
  agreed_way     TEXT,
  refused_why    TEXT,
  -- a booking that turned up for the same journey
  booking_platform TEXT,
  booking_id     TEXT,
  booking_found_at TIMESTAMPTZ,
  -- set while a confirmed case and a booking claim the same journey: its money
  -- is in no total until a person has chosen one
  choose_one     BOOLEAN NOT NULL DEFAULT false,
  chosen_at      TIMESTAMPTZ,
  chosen_by      TEXT,
  CONSTRAINT unbooked_case_times_ck CHECK (ended_at >= started_at),
  -- an amount belongs to a confirmed case and a reason to a refused one
  CONSTRAINT unbooked_case_agreed_ck CHECK ((status = 'confirmed') = (agreed_aed IS NOT NULL)),
  CONSTRAINT unbooked_case_refused_ck CHECK ((status = 'refused') = (refused_why IS NOT NULL)),
  CONSTRAINT unbooked_case_person_ck CHECK (status <> 'confirmed' OR person_id IS NOT NULL)
);
-- One car starts one journey at one instant: two passes at once open one case.
CREATE UNIQUE INDEX IF NOT EXISTS unbooked_case_journey_uq ON unbooked_case (plate, started_at);
CREATE INDEX IF NOT EXISTS unbooked_case_status_idx ON unbooked_case (status, started_at);
CREATE INDEX IF NOT EXISTS unbooked_case_person_idx ON unbooked_case (person_id, started_at);
CREATE INDEX IF NOT EXISTS unbooked_case_started_idx ON unbooked_case (started_at);

-- ── 2. everything that happened to it, added to and never changed ────────
CREATE TABLE IF NOT EXISTS unbooked_case_event (
  id           BIGSERIAL PRIMARY KEY,
  case_id      BIGINT NOT NULL REFERENCES unbooked_case(id),
  at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  by_whom      TEXT NOT NULL,          -- a person, or 'the app'
  what         TEXT NOT NULL,
  from_status  TEXT,
  to_status    TEXT,
  note         TEXT,
  detail       JSONB NOT NULL DEFAULT '{}'::jsonb
);
CREATE INDEX IF NOT EXISTS unbooked_case_event_idx ON unbooked_case_event (case_id, id);

-- ── 3. the money: received, or written off ───────────────────────────────
CREATE TABLE IF NOT EXISTS unbooked_money (
  id           BIGSERIAL PRIMARY KEY,
  case_id      BIGINT NOT NULL REFERENCES unbooked_case(id),
  kind         TEXT NOT NULL CHECK (kind IN ('received', 'written_off')),
  amount       NUMERIC(12,2) NOT NULL CHECK (amount <> 0),
  way          TEXT CHECK (way IS NULL OR way IN ('cash', 'bank', 'passenger', 'from_pay')),
  -- the Dubai day the money arrived, which is the month it counts in
  received_on  DATE NOT NULL,
  receipt_no   TEXT,
  proof_sha    TEXT,                   -- the photograph, in driver_ledger_receipt
  bank_ref     TEXT,
  note         TEXT,
  -- its row in the driver's account, in a book of its own
  ledger_id    BIGINT REFERENCES driver_ledger(id),
  reverses_id  BIGINT REFERENCES unbooked_money(id),
  by_whom      TEXT NOT NULL,
  at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  -- the one row that is below nought is the one that undoes another
  CONSTRAINT unbooked_money_sign_ck CHECK ((amount < 0) = (reverses_id IS NOT NULL)),
  CONSTRAINT unbooked_money_self_ck CHECK (reverses_id IS NULL OR reverses_id <> id),
  CONSTRAINT unbooked_money_way_ck CHECK ((kind = 'received') = (way IS NOT NULL)),
  CONSTRAINT unbooked_money_why_ck CHECK (kind = 'received' OR note IS NOT NULL)
);
CREATE UNIQUE INDEX IF NOT EXISTS unbooked_money_reverses_uq ON unbooked_money (reverses_id) WHERE reverses_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS unbooked_money_case_idx ON unbooked_money (case_id);
CREATE INDEX IF NOT EXISTS unbooked_money_day_idx ON unbooked_money (received_on);

-- ── 4. journeys nobody explained that are too weak to ask anybody about ──
-- Counted, with the reason, so a month adds up. No name is ever kept here.
CREATE TABLE IF NOT EXISTS unbooked_set_aside (
  id            BIGSERIAL PRIMARY KEY,
  plate         TEXT NOT NULL,
  fleet_id      TEXT,
  started_at    TIMESTAMPTZ NOT NULL,
  ended_at      TIMESTAMPTZ NOT NULL,
  distance_km   NUMERIC(10,2),
  reasons       TEXT[] NOT NULL,
  first_seen_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  explained_at  TIMESTAMPTZ            -- a booking turned up later
);
CREATE UNIQUE INDEX IF NOT EXISTS unbooked_set_aside_uq ON unbooked_set_aside (plate, started_at);
CREATE INDEX IF NOT EXISTS unbooked_set_aside_started_idx ON unbooked_set_aside (started_at);

-- ── 5. which cars were watched, day by day ───────────────────────────────
-- A car with no seat reading cannot be caught, and a count of trips is only
-- fair per car watched. Kept by the day because the readings themselves are
-- millions of rows and are cleared after a time.
CREATE TABLE IF NOT EXISTS unbooked_watch (
  day       DATE NOT NULL,             -- the Dubai day
  plate     TEXT NOT NULL,
  fleet_id  TEXT,
  sources   TEXT[] NOT NULL,           -- 'cabman', 'fms_live'
  readings  INTEGER NOT NULL,
  PRIMARY KEY (day, plate)
);

-- ── 6. the places a car may carry somebody without a booking ─────────────
-- Garages are already pinned in garage_place and are read from there.
CREATE TABLE IF NOT EXISTS known_place (
  id          BIGSERIAL PRIMARY KEY,
  kind        TEXT NOT NULL CHECK (kind IN ('yard', 'garage', 'charging', 'housing', 'other')),
  name        TEXT NOT NULL,
  lat         DOUBLE PRECISION NOT NULL CHECK (lat BETWEEN -90 AND 90),
  lng         DOUBLE PRECISION NOT NULL CHECK (lng BETWEEN -180 AND 180),
  radius_m    INTEGER NOT NULL DEFAULT 200 CHECK (radius_m BETWEEN 30 AND 3000),
  added_by    TEXT NOT NULL,
  added_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  retired_by  TEXT,
  retired_at  TIMESTAMPTZ
);
CREATE UNIQUE INDEX IF NOT EXISTS known_place_name_uq ON known_place (lower(btrim(name))) WHERE retired_at IS NULL;

-- ── 7. a car whose seat sensor drivers keep saying is wrong ──────────────
CREATE TABLE IF NOT EXISTS unbooked_sensor_hold (
  id          BIGSERIAL PRIMARY KEY,
  plate       TEXT NOT NULL,
  held_from   TIMESTAMPTZ NOT NULL DEFAULT now(),
  answers     INTEGER NOT NULL,        -- how many "seat fault" answers led here
  cleared_at  TIMESTAMPTZ,
  cleared_by  TEXT,
  cleared_why TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS unbooked_sensor_hold_uq ON unbooked_sensor_hold (plate) WHERE cleared_at IS NULL;

-- ── 8. the rules, each with the day it starts ────────────────────────────
-- Nothing assumed is fixed in the program. A rule nobody has set takes the
-- plan's own figure (api/public/unbooked_model.js RULES); a change is a new
-- row, so what applied on any day can be read back.
CREATE TABLE IF NOT EXISTS unbooked_rule (
  id        BIGSERIAL PRIMARY KEY,
  code      TEXT NOT NULL,
  value     TEXT NOT NULL,
  from_day  DATE NOT NULL,
  set_by    TEXT NOT NULL,
  set_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  note      TEXT
);
CREATE INDEX IF NOT EXISTS unbooked_rule_idx ON unbooked_rule (code, from_day, id);

-- ── 9. a book of its own in the driver's account ─────────────────────────
-- Money received for an unauthorized trip was never cash the driver held from
-- a booked fare. Entered as "Cash handed in" it would lower the cash he owes
-- from his booked fares, and he would owe that much too little. So it has a
-- fifth book that no balance reads: not cash in hand, not advances, not pay.
-- Both types are `active = false` because only api/unbooked_routes.js writes
-- them, in the same transaction as the unbooked_money row.
ALTER TABLE ledger_type DROP CONSTRAINT IF EXISTS ledger_type_book_ck;
ALTER TABLE ledger_type ADD CONSTRAINT ledger_type_book_ck
  CHECK (book IN ('advance', 'cash', 'deduction', 'pay', 'unbooked'));

INSERT INTO ledger_type (code, book, label, direction, needs_proof, active, sort, note) VALUES
  ('unbooked_fare',      'unbooked', 'Recovered trip: money received', -1, true,  false, 410,
   'Money received for an unauthorized trip. Belongs to one case, and changes neither the cash he holds from booked fares nor what he owes.'),
  ('unbooked_fare_undo', 'unbooked', 'Recovered trip: entry undone',    1, false, false, 411,
   'Undoes one wrong "Recovered trip: money received" entry. Names the entry it undoes.')
ON CONFLICT (code) DO UPDATE SET label = EXCLUDED.label, needs_proof = EXCLUDED.needs_proof,
  active = EXCLUDED.active, sort = EXCLUDED.sort, note = EXCLUDED.note;

-- ── 10. nothing edited, nothing deleted ──────────────────────────────────
-- Held by the database, not only by the routes: the history and the money are
-- added to and never changed, and what a case was opened on stays as it was.
CREATE OR REPLACE FUNCTION unbooked_keep() RETURNS trigger LANGUAGE plpgsql AS $f$
DECLARE a jsonb; b jsonb; may text[];
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'a % row is never deleted: enter a second one that undoes it', TG_TABLE_NAME USING ERRCODE = 'P0001';
  END IF;
  may := CASE TG_TABLE_NAME
    WHEN 'unbooked_case' THEN ARRAY['person_id', 'person_name', 'person_how', 'status', 'reviewed_at', 'reviewed_by',
      'asked_at', 'asked_by', 'asked_how', 'answered_at', 'answer', 'answer_note', 'blocked', 'decided_at', 'decided_by',
      'agreed_aed', 'agreed_way', 'refused_why', 'booking_platform', 'booking_id', 'booking_found_at', 'choose_one', 'chosen_at', 'chosen_by']
    ELSE ARRAY[]::text[] END;
  a := to_jsonb(OLD) - may; b := to_jsonb(NEW) - may;
  IF a IS DISTINCT FROM b THEN
    RAISE EXCEPTION 'a % row is never edited: what it says stays as it was written', TG_TABLE_NAME USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $f$;
DROP TRIGGER IF EXISTS unbooked_case_keep ON unbooked_case;
CREATE TRIGGER unbooked_case_keep BEFORE UPDATE OR DELETE ON unbooked_case FOR EACH ROW EXECUTE FUNCTION unbooked_keep();
DROP TRIGGER IF EXISTS unbooked_case_event_keep ON unbooked_case_event;
CREATE TRIGGER unbooked_case_event_keep BEFORE UPDATE OR DELETE ON unbooked_case_event FOR EACH ROW EXECUTE FUNCTION unbooked_keep();
DROP TRIGGER IF EXISTS unbooked_money_keep ON unbooked_money;
CREATE TRIGGER unbooked_money_keep BEFORE UPDATE OR DELETE ON unbooked_money FOR EACH ROW EXECUTE FUNCTION unbooked_keep();
