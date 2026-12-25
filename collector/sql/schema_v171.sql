-- COMPANY MONEY: SUPPLIERS, OVERHEADS, THE BANK AND THE MONTH CLOSE
-- (docs/MASTER-PLAN.md Stage 9, docs/COMPANY-SYSTEM-PLAN.md 4.7 to 4.10 and 6.2).
--
-- WHAT WAS HERE BEFORE. schema_v157 holds the cost book: every bill with its
-- supplier and its invoice number, and the closed months. It does not say if a
-- bill was PAID, when it is due, what the company expects every month, what
-- the bank shows, or what a month looked like on the day it was closed.
--
-- WHAT IS NOT HERE. There is no second list of bills. A bill is a cost_entry
-- with a supplier, or a garage_invoice. This file holds only what is said
-- about it afterwards: its due date and the payments made against it.
--
-- THE RULE FOR EVERY TABLE BELOW. A line is never deleted and never edited. It
-- is undone by naming who, when and why, and both stay to be read
-- (company_money_keep at the end).

-- 1. One kind of cost the overheads need and the cost book did not have.
INSERT INTO cost_category (code, label, line, source, source_note, belongs_to, cadence, expected_for, driver_share, ledger_type, second_person, needs_proof, has_vat, owner, sort, note) VALUES
  ('office_licences', 'Trade licences and permits', 'office', 'manual', NULL, '{office}', 'cover', 'none', 'never', NULL, 'above_limit', true, true, 'Office', 535, NULL)
ON CONFLICT (code) DO NOTHING;

-- 2. Suppliers: how long they give us, when a bill is due, what was paid.
CREATE TABLE IF NOT EXISTS supplier_terms (
  id          bigserial PRIMARY KEY,
  supplier_id bigint REFERENCES supplier(id),
  garage_id   bigint REFERENCES garage(id),
  days        int NOT NULL CHECK (days BETWEEN 0 AND 365),
  set_by      text NOT NULL,
  set_at      timestamptz NOT NULL DEFAULT now(),
  CHECK (num_nonnulls(supplier_id, garage_id) = 1)
);
-- The last row about a bill is its due date.
CREATE TABLE IF NOT EXISTS bill_due (
  id                bigserial PRIMARY KEY,
  entry_id          bigint REFERENCES cost_entry(id),
  garage_invoice_id bigint REFERENCES garage_invoice(id),
  due_on            date NOT NULL,
  why               text,
  set_by            text NOT NULL,
  set_at            timestamptz NOT NULL DEFAULT now(),
  CHECK (num_nonnulls(entry_id, garage_invoice_id) = 1)
);
CREATE INDEX IF NOT EXISTS bill_due_entry_idx ON bill_due (entry_id, id DESC);
CREATE INDEX IF NOT EXISTS bill_due_garage_idx ON bill_due (garage_invoice_id, id DESC);

-- 3. The bank accounts. The number itself is not kept: its last four digits
-- are, for a person to read, and a one-way print of the whole of it, so a file
-- that names another account is refused.
CREATE TABLE IF NOT EXISTS bank_account (
  id           bigserial PRIMARY KEY,
  name         text NOT NULL,
  bank         text NOT NULL,
  fleet_id     text,                        -- null = the company, both fleets
  last4        text CHECK (last4 IS NULL OR last4 ~ '^[0-9A-Z]{4}$'),
  number_print text,
  starts_on    date NOT NULL,               -- statements are expected from this month on
  added_by     text NOT NULL,
  added_at     timestamptz NOT NULL DEFAULT now(),
  retired_on   date,
  retired_by   text,
  retired_at   timestamptz
);
CREATE UNIQUE INDEX IF NOT EXISTS bank_account_name_uq ON bank_account (lower(name)) WHERE retired_at IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS bank_account_print_uq ON bank_account (number_print) WHERE retired_at IS NULL AND number_print IS NOT NULL;

CREATE TABLE IF NOT EXISTS supplier_payment (
  id           bigserial PRIMARY KEY,
  supplier_id  bigint REFERENCES supplier(id),
  garage_id    bigint REFERENCES garage(id),
  paid_on      date NOT NULL,
  amount       numeric(14,2) NOT NULL CHECK (amount > 0),
  way          text NOT NULL CHECK (way IN ('bank', 'card', 'cheque', 'cash')),
  reference    text,
  note         text,
  receipt_sha  text,
  needs_second boolean NOT NULL,
  second_why   text NOT NULL,
  entered_by   text NOT NULL,
  entered_ip   text,
  entered_at   timestamptz NOT NULL DEFAULT now(),
  approved_by  text,
  approved_at  timestamptz,
  refused_by   text,
  refused_at   timestamptz,
  refused_why  text,
  undone_by    text,
  undone_at    timestamptz,
  undone_why   text,
  CHECK (num_nonnulls(supplier_id, garage_id) = 1),
  CHECK (approved_by IS NULL OR approved_by <> entered_by),
  CHECK (approved_by IS NULL OR refused_by IS NULL),
  CHECK ((refused_by IS NULL) = (refused_why IS NULL)),
  CHECK ((undone_by IS NULL) = (undone_why IS NULL))
);
CREATE INDEX IF NOT EXISTS supplier_payment_supplier_idx ON supplier_payment (supplier_id, paid_on);
CREATE INDEX IF NOT EXISTS supplier_payment_garage_idx ON supplier_payment (garage_id, paid_on);

-- Which bills a payment is for. What is left over is money paid ahead.
CREATE TABLE IF NOT EXISTS supplier_payment_part (
  id                bigserial PRIMARY KEY,
  payment_id        bigint NOT NULL REFERENCES supplier_payment(id),
  entry_id          bigint REFERENCES cost_entry(id),
  garage_invoice_id bigint REFERENCES garage_invoice(id),
  amount            numeric(14,2) NOT NULL CHECK (amount > 0),
  CHECK (num_nonnulls(entry_id, garage_invoice_id) = 1)
);
CREATE UNIQUE INDEX IF NOT EXISTS supplier_payment_part_uq ON supplier_payment_part (payment_id, coalesce(entry_id, 0), coalesce(garage_invoice_id, 0));
CREATE INDEX IF NOT EXISTS supplier_payment_part_entry_idx ON supplier_payment_part (entry_id);
CREATE INDEX IF NOT EXISTS supplier_payment_part_garage_idx ON supplier_payment_part (garage_invoice_id);

-- What a supplier says we owe on a day, typed from the statement he sends.
CREATE TABLE IF NOT EXISTS supplier_statement (
  id          bigserial PRIMARY KEY,
  supplier_id bigint REFERENCES supplier(id),
  garage_id   bigint REFERENCES garage(id),
  as_of       date NOT NULL,
  balance     numeric(14,2) NOT NULL,
  note        text,
  entered_by  text NOT NULL,
  entered_at  timestamptz NOT NULL DEFAULT now(),
  CHECK (num_nonnulls(supplier_id, garage_id) = 1)
);

-- 4. What the company expects every month: rent, a licence, a subscription,
-- the office staff as one total. It is not a cost. It says one should arrive,
-- and stands on What is missing until a cost answers it.
CREATE TABLE IF NOT EXISTS overhead (
  id          bigserial PRIMARY KEY,
  category    text NOT NULL REFERENCES cost_category(code),
  label       text NOT NULL,
  supplier_id bigint REFERENCES supplier(id),
  amount      numeric(14,2) CHECK (amount IS NULL OR amount > 0),   -- with VAT; null = it changes every month
  starts_on   date NOT NULL CHECK (extract(day FROM starts_on) = 1),
  ends_on     date CHECK (ends_on IS NULL OR extract(day FROM ends_on) = 1),   -- the last month it is expected
  note        text,
  entered_by  text NOT NULL,
  entered_at  timestamptz NOT NULL DEFAULT now(),
  ended_by    text,
  ended_at    timestamptz,
  ended_why   text
);
CREATE INDEX IF NOT EXISTS overhead_months_idx ON overhead (starts_on, ends_on);
-- The bill that answers it. One bill answers one line.
CREATE TABLE IF NOT EXISTS overhead_bill (
  id          bigserial PRIMARY KEY,
  overhead_id bigint NOT NULL REFERENCES overhead(id),
  entry_id    bigint NOT NULL REFERENCES cost_entry(id),
  linked_by   text NOT NULL,
  linked_at   timestamptz NOT NULL DEFAULT now(),
  undone_by   text,
  undone_at   timestamptz,
  undone_why  text
);
CREATE UNIQUE INDEX IF NOT EXISTS overhead_bill_uq ON overhead_bill (entry_id) WHERE undone_at IS NULL;
CREATE INDEX IF NOT EXISTS overhead_bill_overhead_idx ON overhead_bill (overhead_id);
-- A month it does not apply to, with the reason.
CREATE TABLE IF NOT EXISTS overhead_skip (
  id          bigserial PRIMARY KEY,
  overhead_id bigint NOT NULL REFERENCES overhead(id),
  month       date NOT NULL CHECK (extract(day FROM month) = 1),
  why         text NOT NULL,
  set_by      text NOT NULL,
  set_at      timestamptz NOT NULL DEFAULT now(),
  undone_by   text,
  undone_at   timestamptz,
  undone_why  text
);
CREATE UNIQUE INDEX IF NOT EXISTS overhead_skip_uq ON overhead_skip (overhead_id, month) WHERE undone_at IS NULL;

-- 5. The bank's own statements, whole, and every line on them.
-- A refused file keeps its row and its reason and has no lines.
CREATE TABLE IF NOT EXISTS bank_statement (
  id           bigserial PRIMARY KEY,
  account_id   bigint NOT NULL REFERENCES bank_account(id),
  format       text NOT NULL CHECK (format IN ('csv', 'xlsx', 'mt940', 'camt053')),
  file_name    text NOT NULL,
  file_sha256  text NOT NULL,
  file_bytes   bytea NOT NULL,
  column_map   jsonb,
  covers_from  date,
  covers_to    date,
  opening      numeric(14,2),
  closing      numeric(14,2),
  money_in     numeric(14,2),
  money_out    numeric(14,2),
  lines        int NOT NULL DEFAULT 0,
  status       text NOT NULL CHECK (status IN ('ok', 'refused', 'withdrawn')),
  why          text,
  loaded_by    text NOT NULL,
  loaded_ip    text,
  loaded_at    timestamptz NOT NULL DEFAULT now(),
  withdrawn_by text,
  withdrawn_at timestamptz,
  withdrawn_why text,
  -- The one rule that makes a statement true: what it opened with, and what
  -- moved, is what it closed with.
  CHECK (status = 'refused' OR (opening IS NOT NULL AND closing IS NOT NULL AND covers_from IS NOT NULL AND covers_to >= covers_from
         AND opening + money_in - money_out = closing)),
  CHECK (status <> 'refused' OR why IS NOT NULL)
);
CREATE UNIQUE INDEX IF NOT EXISTS bank_statement_file_uq ON bank_statement (file_sha256) WHERE status = 'ok';
CREATE INDEX IF NOT EXISTS bank_statement_account_idx ON bank_statement (account_id, covers_from);

CREATE TABLE IF NOT EXISTS bank_line (
  id           bigserial PRIMARY KEY,
  statement_id bigint NOT NULL REFERENCES bank_statement(id),
  account_id   bigint NOT NULL REFERENCES bank_account(id),
  line_no      int NOT NULL,
  booked_on    date NOT NULL,
  value_on     date,
  amount       numeric(14,2) NOT NULL CHECK (amount <> 0),          -- in is above nought, out is below
  balance      numeric(14,2),
  reference    text,
  words        text NOT NULL,                                       -- what the bank printed
  UNIQUE (statement_id, line_no)
);
CREATE INDEX IF NOT EXISTS bank_line_day_idx ON bank_line (account_id, booked_on);

-- What a line is. `target` names the row on our side: a payout, a card
-- settlement, a hotel payment, a supplier payment, pay, a cost, money for a
-- recovered trip. A line named by a person has no target and says so in words;
-- so does cash the office banked, because the app keeps no list of that.
CREATE TABLE IF NOT EXISTS bank_match (
  id          bigserial PRIMARY KEY,
  line_id     bigint NOT NULL REFERENCES bank_line(id),
  kind        text NOT NULL CHECK (kind IN ('payout', 'card', 'hotel', 'supplier', 'cost', 'pay', 'recovered', 'cash', 'named')),
  target      text,
  said_amount numeric(14,2),                                        -- what our side said, signed as the bank would
  said_on     date,
  words       text NOT NULL,                                        -- what our side is called
  how         text NOT NULL CHECK (how IN ('suggested', 'person')),
  why         text,
  by_whom     text NOT NULL,
  at          timestamptz NOT NULL DEFAULT now(),
  undone_by   text,
  undone_at   timestamptz,
  undone_why  text,
  CHECK (kind IN ('named', 'cash') OR target IS NOT NULL),
  CHECK (kind <> 'named' OR target IS NULL),
  CHECK (target IS NOT NULL OR why IS NOT NULL),
  CHECK ((undone_by IS NULL) = (undone_why IS NULL))
);
-- One line has one match, and one row on our side answers one line.
CREATE UNIQUE INDEX IF NOT EXISTS bank_match_line_uq ON bank_match (line_id) WHERE undone_at IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS bank_match_target_uq ON bank_match (kind, target) WHERE undone_at IS NULL AND target IS NOT NULL;

-- 6. Closing a month: one person asks, another closes it.
CREATE TABLE IF NOT EXISTS period_close_ask (
  id        bigserial PRIMARY KEY,
  month     date NOT NULL CHECK (extract(day FROM month) = 1),
  asked_by  text NOT NULL,
  asked_at  timestamptz NOT NULL DEFAULT now(),
  note      text,
  ended_as  text CHECK (ended_as IN ('closed', 'refused', 'withdrawn')),
  ended_by  text,
  ended_at  timestamptz,
  ended_why text,
  CHECK ((ended_as IS NULL) = (ended_by IS NULL)),
  CHECK (ended_as IS DISTINCT FROM 'closed' OR ended_by <> asked_by)
);
CREATE UNIQUE INDEX IF NOT EXISTS period_close_ask_uq ON period_close_ask (month) WHERE ended_as IS NULL;

-- A check that is not met, left as it is by a named person. Printed on the
-- closed statement.
CREATE TABLE IF NOT EXISTS period_check_exception (
  id         bigserial PRIMARY KEY,
  month      date NOT NULL CHECK (extract(day FROM month) = 1),
  check_key  text NOT NULL,
  who        text NOT NULL,                 -- whose job it stays
  why        text NOT NULL,
  found      text NOT NULL,                 -- what the check said when it was left
  set_by     text NOT NULL,
  set_at     timestamptz NOT NULL DEFAULT now(),
  undone_by  text,
  undone_at  timestamptz,
  undone_why text
);
CREATE UNIQUE INDEX IF NOT EXISTS period_check_exception_uq ON period_check_exception (month, check_key) WHERE undone_at IS NULL;

-- The month as it stood at the moment it was closed. A reopened month that is
-- closed again has a second one; the first is kept.
CREATE TABLE IF NOT EXISTS period_snapshot (
  id        bigserial PRIMARY KEY,
  month     date NOT NULL CHECK (extract(day FROM month) = 1),
  event_id  bigint NOT NULL REFERENCES period_lock_event(id),
  taken_at  timestamptz NOT NULL DEFAULT now(),
  statement jsonb NOT NULL,
  checks    jsonb NOT NULL,
  suppliers jsonb NOT NULL,
  UNIQUE (event_id)
);
CREATE INDEX IF NOT EXISTS period_snapshot_month_idx ON period_snapshot (month, id DESC);

-- 7. Nothing edited, nothing deleted: held by the database, not only by the
-- pages (schema_v157 does the same for the cost book).
CREATE OR REPLACE FUNCTION company_money_keep() RETURNS trigger LANGUAGE plpgsql AS $f$
DECLARE a jsonb; b jsonb; may text[];
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'a % row is never deleted: undo it with a reason', TG_TABLE_NAME USING ERRCODE = 'P0001';
  END IF;
  may := CASE TG_TABLE_NAME
    WHEN 'supplier_payment' THEN ARRAY['approved_by', 'approved_at', 'refused_by', 'refused_at', 'refused_why', 'undone_by', 'undone_at', 'undone_why']
    WHEN 'overhead' THEN ARRAY['ends_on', 'ended_by', 'ended_at', 'ended_why']
    WHEN 'bank_account' THEN ARRAY['retired_on', 'retired_by', 'retired_at']
    WHEN 'bank_statement' THEN ARRAY['status', 'withdrawn_by', 'withdrawn_at', 'withdrawn_why']
    WHEN 'period_close_ask' THEN ARRAY['ended_as', 'ended_by', 'ended_at', 'ended_why']
    WHEN 'overhead_bill' THEN ARRAY['undone_by', 'undone_at', 'undone_why']
    WHEN 'overhead_skip' THEN ARRAY['undone_by', 'undone_at', 'undone_why']
    WHEN 'bank_match' THEN ARRAY['undone_by', 'undone_at', 'undone_why']
    WHEN 'period_check_exception' THEN ARRAY['undone_by', 'undone_at', 'undone_why']
    ELSE ARRAY[]::text[] END;
  a := to_jsonb(OLD) - may; b := to_jsonb(NEW) - may;
  IF a IS DISTINCT FROM b THEN
    RAISE EXCEPTION 'a % row is never edited: undo it and enter it again', TG_TABLE_NAME USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $f$;
DO $d$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['supplier_terms', 'bill_due', 'bank_account', 'supplier_payment', 'supplier_payment_part', 'supplier_statement', 'overhead', 'overhead_bill',
      'overhead_skip', 'bank_statement', 'bank_line', 'bank_match', 'period_close_ask', 'period_check_exception', 'period_snapshot'] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS %I ON %I', t || '_keep', t);
    EXECUTE format('CREATE TRIGGER %I BEFORE UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION company_money_keep()', t || '_keep', t);
  END LOOP;
END $d$;

-- A payment is never for more than itself. Checked when the transaction ends,
-- so a payment and its parts can be written one after the other.
CREATE OR REPLACE FUNCTION supplier_payment_sum() RETURNS trigger LANGUAGE plpgsql AS $f$
DECLARE whole numeric; parts numeric;
BEGIN
  SELECT amount INTO whole FROM supplier_payment WHERE id = NEW.payment_id;
  SELECT sum(amount) INTO parts FROM supplier_payment_part WHERE payment_id = NEW.payment_id;
  IF parts > whole THEN
    RAISE EXCEPTION 'the bills in payment % come to %, and the payment is %', NEW.payment_id, parts, whole USING ERRCODE = 'P0001';
  END IF;
  RETURN NULL;
END $f$;
DROP TRIGGER IF EXISTS supplier_payment_sum_t ON supplier_payment_part;
CREATE CONSTRAINT TRIGGER supplier_payment_sum_t AFTER INSERT ON supplier_payment_part DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION supplier_payment_sum();
