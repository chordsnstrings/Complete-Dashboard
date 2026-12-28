-- v183: A DRIVER WHO LEAVES (RUN, docs/RUN-PLAN.md; findings P22, P23, Pb7).
--
-- WHAT WAS WRONG, tried on a practice copy on 2026-12-28. Several drivers leave
-- every month. Category said that a driver who had left still drove, still had a
-- live account, a car and a debt, and nobody could note that any of it was
-- done, by whom or when. The money stood on four pages. What was taken off his
-- end of service was a figure typed by hand and was written nowhere, so the
-- account still said he owed what had been kept back.
--
-- leaver          one row for one leaving: the last day and why. The last day in
--                 force is the one on Category; this keeps the one it was opened
--                 with.
-- leaver_step     what was said about each step, a line at a time. The newest
--                 line of a step stands.
-- last_money      the last money worked out in one figure, kept line by line as
--                 the second person saw it.
-- account_take    which charge on the account was paid by what was kept back, as
--                 pay_run_take says it for a pay run. A take counts while the
--                 account line it names still stands, so undoing the one undoes
--                 the other.
--
-- Nothing is edited or deleted (leaver_keep below).

-- WHAT A DRIVER PAID BACK BEYOND HIS ADVANCE goes out with his last money. Like a
-- deduction that is given back (sql/schema_v165.sql) it is on both sides of his
-- account: the advance is level again, and his pay is owed that much more.
INSERT INTO ledger_type (code, book, label, direction, needs_proof, active, sort, note) VALUES
  ('repayment_given_back',  'advance', 'Paid back too much, given back', 1, false, false, 424,
   'What a driver paid back beyond the advance, given back with his last money. Written only by the last money.'),
  ('repayment_back_in_pay', 'pay',     'Paid back too much, given back', -1, false, false, 425,
   'The same money on his pay: owed to him on top of the last pay. It is not driver pay. Written only by the last money.')
ON CONFLICT (code) DO UPDATE SET label = EXCLUDED.label, needs_proof = EXCLUDED.needs_proof, active = EXCLUDED.active, sort = EXCLUDED.sort, note = EXCLUDED.note;

CREATE TABLE IF NOT EXISTS leaver (
  id          bigserial PRIMARY KEY,
  person_id   bigint NOT NULL REFERENCES driver(id),
  last_day    date NOT NULL,
  why         text NOT NULL,
  note        text,
  opened_by   text NOT NULL,
  opened_at   timestamptz NOT NULL DEFAULT now(),
  undone_by   text,
  undone_at   timestamptz,
  undone_why  text,
  CHECK ((undone_by IS NULL) = (undone_why IS NULL))
);
CREATE INDEX IF NOT EXISTS leaver_person_idx ON leaver (person_id, id DESC);
CREATE UNIQUE INDEX IF NOT EXISTS leaver_once_uq ON leaver (person_id, last_day) WHERE undone_at IS NULL;

CREATE TABLE IF NOT EXISTS leaver_step (
  id         bigserial PRIMARY KEY,
  leaver_id  bigint NOT NULL REFERENCES leaver(id),
  step       text NOT NULL CHECK (step IN ('car', 'account', 'cash', 'papers', 'pay', 'service')),
  ref        text NOT NULL DEFAULT '',        -- an account: platform and number on it
  state      text NOT NULL CHECK (state IN ('done', 'not_needed', 'open')),
  on_day     date,
  why        text,
  said_by    text NOT NULL,
  said_at    timestamptz NOT NULL DEFAULT now(),
  CHECK (state <> 'done' OR on_day IS NOT NULL),
  CHECK (state = 'done' OR why IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS leaver_step_idx ON leaver_step (leaver_id, step, ref, id DESC);

CREATE TABLE IF NOT EXISTS last_money (
  id             bigserial PRIMARY KEY,
  leaver_id      bigint NOT NULL REFERENCES leaver(id),
  person_id      bigint NOT NULL REFERENCES driver(id),
  last_day       date NOT NULL,
  worked_out     jsonb NOT NULL,              -- every line, in fils, and where it came from
  pay            numeric(12,2) NOT NULL CHECK (pay >= 0),
  service_amount numeric(12,2) NOT NULL DEFAULT 0 CHECK (service_amount >= 0),
  leave_days     numeric(7,2) NOT NULL DEFAULT 0,
  leave_amount   numeric(12,2) NOT NULL DEFAULT 0 CHECK (leave_amount >= 0),
  tolls          numeric(12,2) NOT NULL DEFAULT 0 CHECK (tolls >= 0),
  deductions     numeric(12,2) NOT NULL DEFAULT 0 CHECK (deductions >= 0),
  advance        numeric(12,2) NOT NULL DEFAULT 0 CHECK (advance >= 0),
  cash           numeric(12,2) NOT NULL DEFAULT 0 CHECK (cash >= 0),
  kept           numeric(12,2) NOT NULL CHECK (kept >= 0),
  transfer       numeric(12,2) NOT NULL CHECK (transfer >= 0),
  still_owed     numeric(12,2) NOT NULL DEFAULT 0 CHECK (still_owed >= 0),
  known_why      text,                        -- paid on what was known, and why
  prepared_by    text NOT NULL,
  prepared_at    timestamptz NOT NULL DEFAULT now(),
  approved_by    text,
  approved_at    timestamptz,
  refused_by     text,
  refused_at     timestamptz,
  refused_why    text,
  paid_on        date,
  paid_ref       text,
  paid_by        text,
  undone_by      text,
  undone_at      timestamptz,
  undone_why     text,
  CHECK (transfer + kept = pay + service_amount + leave_amount + (coalesce((worked_out->>'given_back')::numeric, 0) + coalesce((worked_out->>'unpaid')::numeric, 0) + coalesce((worked_out->>'overpaid')::numeric, 0)) / 100),
  CHECK (approved_by IS NULL OR refused_by IS NULL),
  CHECK (approved_by IS NULL OR lower(approved_by) <> lower(prepared_by)),
  CHECK ((refused_by IS NULL) = (refused_why IS NULL)),
  CHECK ((undone_by IS NULL) = (undone_why IS NULL)),
  CHECK (paid_on IS NULL OR (approved_by IS NOT NULL AND paid_ref IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS last_money_person_idx ON last_money (person_id, id DESC);
-- one at a time for one leaving: a second waits for the first to be answered
CREATE UNIQUE INDEX IF NOT EXISTS last_money_waiting_uq ON last_money (leaver_id) WHERE approved_by IS NULL AND refused_by IS NULL AND undone_by IS NULL;

CREATE TABLE IF NOT EXISTS account_take (
  id               bigserial PRIMARY KEY,
  ledger_entry_id  bigint NOT NULL REFERENCES driver_ledger(id),   -- the charge
  amount           numeric(12,2) NOT NULL CHECK (amount > 0),
  taken_entry_id   bigint NOT NULL REFERENCES driver_ledger(id),   -- the line that kept it back
  at               timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS account_take_entry_idx ON account_take (ledger_entry_id);
CREATE INDEX IF NOT EXISTS account_take_taken_idx ON account_take (taken_entry_id);

-- The end of service paid as a part of the last money is one row of the same
-- list, and is undone where the last money is.
ALTER TABLE service_payment ADD COLUMN IF NOT EXISTS last_money_id bigint REFERENCES last_money(id);

CREATE OR REPLACE FUNCTION leaver_keep() RETURNS trigger LANGUAGE plpgsql AS $f$
DECLARE a jsonb; b jsonb; may text[]; k text;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'a % row is never deleted: take it back with a reason', TG_TABLE_NAME USING ERRCODE = 'P0001';
  END IF;
  may := CASE TG_TABLE_NAME
    WHEN 'leaver' THEN ARRAY['undone_by', 'undone_at', 'undone_why']
    WHEN 'last_money' THEN ARRAY['approved_by', 'approved_at', 'refused_by', 'refused_at', 'refused_why', 'paid_on', 'paid_ref', 'paid_by', 'undone_by', 'undone_at', 'undone_why']
    ELSE ARRAY[]::text[] END;
  -- one human's two records becoming one moves the row to the record that stays
  a := to_jsonb(OLD) - may - 'person_id'; b := to_jsonb(NEW) - may - 'person_id';
  IF a IS DISTINCT FROM b THEN
    RAISE EXCEPTION 'a % row is never edited: take it back with a reason', TG_TABLE_NAME USING ERRCODE = 'P0001';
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
  FOREACH t IN ARRAY ARRAY['leaver', 'leaver_step', 'last_money', 'account_take'] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS %I ON %I', t || '_keep', t);
    EXECUTE format('CREATE TRIGGER %I BEFORE UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION leaver_keep()', t || '_keep', t);
  END LOOP;
END $do$;
