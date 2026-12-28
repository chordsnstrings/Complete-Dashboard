-- A renewed paper between two HR exports, leave asked for and answered, notes
-- about a driver, and the people who work in the office (RUN, docs/RUN-PLAN.md,
-- part HR; findings P9, P12, P13, P14, P24 of 2026-12-28).
--
-- MEASURED on the practice copy, as each role. A driver came back from the
-- traffic department with a new licence: nothing in the app could take the new
-- date, and he stayed on Papers due until HR's next export, which on production
-- was 93 days old. Leave could only be recorded by HR after it was agreed
-- somewhere else, and nothing kept who agreed. A talk or a warning had no place
-- at all. The people of the office had none either.
--
-- WHAT IS KEPT WHERE, and why so:
--   person_paper      the date a person read from the new paper. HR's own rows
--                     (hr_roster_row) are never written: an export stays what
--                     HR said that day. api/papers_of_people.js takes the later
--                     of the two, in one place.
--   leave_request     what was asked, and the answer. It changes nobody's pay.
--                     An approved one writes ONE row into person_absence, which
--                     is all that src/pay/facts.js and src/pay/work.js read, so
--                     a day that is only asked for cannot reach a salary.
--   leave_away_limit  how many drivers may be away on one day before the page
--                     says so. The last row stands. No row: a starting value.
--   driver_note       a talk, a warning, praise.
--   office_staff      a person of the office. Kept apart from `driver`, so no
--                     count of drivers can ever hold one. No wage is kept.
--
-- Nothing here is edited or deleted: a wrong line is taken back with a reason
-- (hr_keep below), as in pay_keep of schema_v164.

CREATE TABLE IF NOT EXISTS office_staff (
  id          bigserial PRIMARY KEY,
  entered_by  text NOT NULL,
  entered_at  timestamptz NOT NULL DEFAULT now()
);
-- What is known of one, whole, each time somebody changes it. The last stands.
CREATE TABLE IF NOT EXISTS office_staff_line (
  id            bigserial PRIMARY KEY,
  staff_id      bigint NOT NULL REFERENCES office_staff(id),
  name          text NOT NULL CHECK (length(btrim(name)) > 1),
  job           text NOT NULL CHECK (length(btrim(job)) > 1),
  joined_on     date NOT NULL,
  last_day      date,
  phone         text,
  leave_left    numeric(6,2) CHECK (leave_left >= 0),
  leave_left_on date,
  why           text,
  entered_by    text NOT NULL,
  entered_at    timestamptz NOT NULL DEFAULT now(),
  CHECK (last_day IS NULL OR last_day >= joined_on),
  CHECK ((leave_left IS NULL) = (leave_left_on IS NULL))
);
CREATE INDEX IF NOT EXISTS office_staff_line_idx ON office_staff_line (staff_id, id DESC);

CREATE TABLE IF NOT EXISTS staff_absence (
  id          bigserial PRIMARY KEY,
  staff_id    bigint NOT NULL REFERENCES office_staff(id),
  kind        text NOT NULL CHECK (kind IN ('annual_leave', 'sick', 'unpaid_leave', 'absent', 'other')),
  from_day    date NOT NULL,
  to_day      date NOT NULL,
  note        text,
  entered_by  text NOT NULL,
  entered_at  timestamptz NOT NULL DEFAULT now(),
  undone_by   text,
  undone_at   timestamptz,
  undone_why  text,
  CHECK (to_day >= from_day),
  CHECK (kind <> 'other' OR note IS NOT NULL),
  CHECK ((undone_by IS NULL) = (undone_why IS NULL))
);
CREATE INDEX IF NOT EXISTS staff_absence_idx ON staff_absence (staff_id, from_day) WHERE undone_at IS NULL;

CREATE TABLE IF NOT EXISTS person_paper (
  id            bigserial PRIMARY KEY,
  person_id     bigint REFERENCES driver(id),
  -- HR's own key of the same driver, so that somebody who is only on HR's list
  -- can have a paper too.
  fleet_id      text,
  employee_id   text,
  staff_id      bigint REFERENCES office_staff(id),
  kind          text NOT NULL CHECK (kind IN ('passport', 'emirates_id', 'licence', 'visa', 'rta_permit')),
  expires       date NOT NULL,
  number        text,
  receipt_sha   text,
  no_proof_why  text,
  entered_by    text NOT NULL,
  entered_at    timestamptz NOT NULL DEFAULT now(),
  undone_by     text,
  undone_at     timestamptz,
  undone_why    text,
  CHECK ((fleet_id IS NULL) = (employee_id IS NULL)),
  CHECK (CASE WHEN staff_id IS NULL THEN person_id IS NOT NULL OR employee_id IS NOT NULL ELSE person_id IS NULL AND employee_id IS NULL END),
  CHECK (receipt_sha IS NOT NULL OR length(btrim(coalesce(no_proof_why, ''))) > 2),
  CHECK (kind <> 'visa' OR number IS NULL),
  CHECK ((undone_by IS NULL) = (undone_why IS NULL))
);
CREATE INDEX IF NOT EXISTS person_paper_person_idx ON person_paper (person_id) WHERE undone_at IS NULL;
CREATE INDEX IF NOT EXISTS person_paper_employee_idx ON person_paper (fleet_id, employee_id) WHERE undone_at IS NULL;
CREATE INDEX IF NOT EXISTS person_paper_staff_idx ON person_paper (staff_id) WHERE undone_at IS NULL;

CREATE TABLE IF NOT EXISTS leave_request (
  id                bigserial PRIMARY KEY,
  person_id         bigint REFERENCES driver(id),
  staff_id          bigint REFERENCES office_staff(id),
  -- A sick day and an absence are not asked for: they are recorded at once.
  kind              text NOT NULL CHECK (kind IN ('annual_leave', 'unpaid_leave', 'other')),
  from_day          date NOT NULL,
  to_day            date NOT NULL,
  note              text,
  asked_from        text NOT NULL CHECK (asked_from IN ('driver', 'office')),
  asked_by          text NOT NULL,
  asked_at          timestamptz NOT NULL DEFAULT now(),
  answer            text CHECK (answer IN ('approved', 'refused')),
  answered_by       text,
  answered_at       timestamptz,
  answer_why        text,
  -- the line an approval wrote, and the only thing that counts
  absence_id        bigint REFERENCES person_absence(id),
  staff_absence_id  bigint REFERENCES staff_absence(id),
  taken_by          text,
  taken_at          timestamptz,
  taken_why         text,
  CHECK (num_nonnulls(person_id, staff_id) = 1),
  CHECK (to_day >= from_day),
  CHECK (kind <> 'other' OR note IS NOT NULL),
  CHECK (num_nonnulls(answer, answered_by, answered_at) IN (0, 3)),
  CHECK (answer IS DISTINCT FROM 'refused' OR answer_why IS NOT NULL),
  CHECK (answer IS DISTINCT FROM 'approved' OR lower(answered_by) <> lower(asked_by)),
  CHECK ((answer IS NOT DISTINCT FROM 'approved') = (num_nonnulls(absence_id, staff_absence_id) = 1)),
  CHECK (num_nonnulls(taken_by, taken_at, taken_why) IN (0, 3))
);
CREATE INDEX IF NOT EXISTS leave_request_person_idx ON leave_request (person_id, id DESC);
CREATE INDEX IF NOT EXISTS leave_request_open_idx ON leave_request (from_day) WHERE answer IS NULL AND taken_at IS NULL;

CREATE TABLE IF NOT EXISTS leave_away_limit (
  id      bigserial PRIMARY KEY,
  most    int NOT NULL CHECK (most BETWEEN 0 AND 500),
  why     text NOT NULL,
  set_by  text NOT NULL,
  set_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS driver_note (
  id            bigserial PRIMARY KEY,
  person_id     bigint NOT NULL REFERENCES driver(id),
  kind          text NOT NULL CHECK (kind IN ('talk', 'written_warning', 'final_warning', 'praise')),
  on_day        date NOT NULL,
  what          text NOT NULL CHECK (length(btrim(what)) > 2),
  -- what it was about, on another page of the app: a type and a number only
  cause_type    text CHECK (cause_type IN ('unauthorized_trip', 'accident', 'fine', 'complaint')),
  cause_ref     text,
  receipt_sha   text,
  signed_sha    text,
  entered_by    text NOT NULL,
  entered_at    timestamptz NOT NULL DEFAULT now(),
  undone_by     text,
  undone_at     timestamptz,
  undone_why    text,
  CHECK (cause_ref IS NULL OR cause_type IS NOT NULL),
  CHECK ((undone_by IS NULL) = (undone_why IS NULL))
);
CREATE INDEX IF NOT EXISTS driver_note_person_idx ON driver_note (person_id, on_day DESC);

-- ── nothing edited, nothing deleted ───────────────────────────────────────
-- An answer that was empty may be written, once; and the person moves when two
-- records are found to be one human (src/pay/fold.js).
CREATE OR REPLACE FUNCTION hr_keep() RETURNS trigger LANGUAGE plpgsql AS $f$
DECLARE a jsonb; b jsonb; may text[]; k text;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'this line is never deleted: take it back with a reason' USING ERRCODE = 'P0001';
  END IF;
  may := CASE TG_TABLE_NAME
    WHEN 'person_paper' THEN ARRAY['undone_by', 'undone_at', 'undone_why']
    WHEN 'driver_note' THEN ARRAY['undone_by', 'undone_at', 'undone_why']
    WHEN 'staff_absence' THEN ARRAY['undone_by', 'undone_at', 'undone_why']
    WHEN 'leave_request' THEN ARRAY['answer', 'answered_by', 'answered_at', 'answer_why', 'absence_id', 'staff_absence_id', 'taken_by', 'taken_at', 'taken_why']
    ELSE ARRAY[]::text[] END;
  a := to_jsonb(OLD) - may; b := to_jsonb(NEW) - may;
  IF TG_TABLE_NAME IN ('person_paper', 'leave_request', 'driver_note') THEN
    a := a - 'person_id'; b := b - 'person_id';
  END IF;
  IF a IS DISTINCT FROM b THEN
    RAISE EXCEPTION 'this line is never edited: take it back with a reason and enter the right one' USING ERRCODE = 'P0001';
  END IF;
  a := to_jsonb(OLD); b := to_jsonb(NEW);
  FOREACH k IN ARRAY may LOOP
    IF a->>k IS NOT NULL AND a->>k IS DISTINCT FROM b->>k THEN
      RAISE EXCEPTION 'that was already answered: it cannot be answered twice' USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  RETURN NEW;
END $f$;
DO $do$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['office_staff', 'office_staff_line', 'staff_absence', 'person_paper', 'leave_request', 'leave_away_limit', 'driver_note'] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS %I ON %I', t || '_keep', t);
    EXECUTE format('CREATE TRIGGER %I BEFORE UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION hr_keep()', t || '_keep', t);
  END LOOP;
END $do$;
