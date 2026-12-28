-- v190: PAY AND THE MONTH, what was in the way (RUN, docs/RUN-PLAN.md; findings
-- P16, P19, M14, M16, M20).
--
-- pay_nothing_due   "nothing is due this month", said by a named person with a
--                   reason. A driver who completed one booking and is owed
--                   nothing kept the month open for ever: a salary of 0 is
--                   refused by the account, and rightly, because it is not one.
-- driver_target     a target typed for one driver. It takes the place of the one
--                   the app works out, from its month until the next line.
-- investor_fee      an amount an investor pays now waits for a second person.
--                   The rows of before stand as they are (needs_second false).
-- driver_question_fix  the account line a question was about, and the line that
--                   corrected it, written in the same transaction.
CREATE TABLE IF NOT EXISTS pay_nothing_due (
  id          bigserial PRIMARY KEY,
  month       date NOT NULL CHECK (extract(day FROM month) = 1),
  person_id   bigint NOT NULL REFERENCES driver(id),
  why         text NOT NULL,
  said_by     text NOT NULL,
  said_at     timestamptz NOT NULL DEFAULT now(),
  undone_by   text,
  undone_at   timestamptz,
  undone_why  text,
  CHECK ((undone_by IS NULL) = (undone_why IS NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS pay_nothing_due_uq ON pay_nothing_due (month, person_id) WHERE undone_at IS NULL;

CREATE TABLE IF NOT EXISTS driver_target (
  id          bigserial PRIMARY KEY,
  person_id   bigint NOT NULL REFERENCES driver(id),
  from_month  date NOT NULL CHECK (extract(day FROM from_month) = 1),
  -- null: from this month the app's own target applies again
  amount      numeric(12,2) CHECK (amount IS NULL OR amount > 0),
  why         text NOT NULL,
  set_by      text NOT NULL,
  set_at      timestamptz NOT NULL DEFAULT now(),
  undone_by   text,
  undone_at   timestamptz,
  undone_why  text,
  CHECK ((undone_by IS NULL) = (undone_why IS NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS driver_target_uq ON driver_target (person_id, from_month) WHERE undone_at IS NULL;

ALTER TABLE investor_fee ADD COLUMN IF NOT EXISTS needs_second boolean NOT NULL DEFAULT false;
ALTER TABLE investor_fee ADD COLUMN IF NOT EXISTS approved_by text;
ALTER TABLE investor_fee ADD COLUMN IF NOT EXISTS approved_at timestamptz;
ALTER TABLE investor_fee ADD COLUMN IF NOT EXISTS refused_by text;
ALTER TABLE investor_fee ADD COLUMN IF NOT EXISTS refused_at timestamptz;
ALTER TABLE investor_fee ADD COLUMN IF NOT EXISTS refused_why text;
ALTER TABLE investor_fee DROP CONSTRAINT IF EXISTS investor_fee_second_ck;
ALTER TABLE investor_fee ADD CONSTRAINT investor_fee_second_ck CHECK (approved_by IS NULL OR lower(approved_by) <> lower(set_by));
ALTER TABLE investor_fee DROP CONSTRAINT IF EXISTS investor_fee_answer_ck;
ALTER TABLE investor_fee ADD CONSTRAINT investor_fee_answer_ck CHECK ((approved_by IS NULL OR refused_by IS NULL) AND (refused_by IS NULL) = (refused_why IS NULL));
-- A correction that was turned down leaves the entry free to be corrected again.
DROP INDEX IF EXISTS investor_fee_replaces_uq;
CREATE UNIQUE INDEX IF NOT EXISTS investor_fee_replaces_live_uq ON investor_fee (replaces_id) WHERE replaces_id IS NOT NULL AND refused_by IS NULL;

CREATE TABLE IF NOT EXISTS driver_question_fix (
  id             bigserial PRIMARY KEY,
  question_id    bigint NOT NULL REFERENCES driver_question(id),
  entry_id       bigint NOT NULL REFERENCES driver_ledger(id),
  correction_id  bigint NOT NULL REFERENCES driver_ledger(id),
  by_name        text NOT NULL,
  at             timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS driver_question_fix_uq ON driver_question_fix (question_id, entry_id);

CREATE OR REPLACE FUNCTION month_keep() RETURNS trigger LANGUAGE plpgsql AS $f$
DECLARE a jsonb; b jsonb; may text[]; k text;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'a % row is never deleted: take it back with a reason', TG_TABLE_NAME USING ERRCODE = 'P0001';
  END IF;
  may := CASE WHEN TG_TABLE_NAME = 'driver_question_fix' THEN ARRAY[]::text[] ELSE ARRAY['undone_by', 'undone_at', 'undone_why'] END;
  a := to_jsonb(OLD) - may - 'person_id'; b := to_jsonb(NEW) - may - 'person_id';
  IF a IS DISTINCT FROM b THEN
    RAISE EXCEPTION 'a % row is never edited: take it back with a reason', TG_TABLE_NAME USING ERRCODE = 'P0001';
  END IF;
  a := to_jsonb(OLD); b := to_jsonb(NEW);
  FOREACH k IN ARRAY may LOOP
    IF a->>k IS NOT NULL AND a->>k IS DISTINCT FROM b->>k THEN
      RAISE EXCEPTION 'that was already taken back' USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  RETURN NEW;
END $f$;
DO $do$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['pay_nothing_due', 'driver_target', 'driver_question_fix'] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS %I ON %I', t || '_keep', t);
    EXECUTE format('CREATE TRIGGER %I BEFORE UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION month_keep()', t || '_keep', t);
  END LOOP;
END $do$;
