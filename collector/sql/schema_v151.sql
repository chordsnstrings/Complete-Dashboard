-- TWO THINGS A PERSON RECORDS, EACH CORRECTED BY A SECOND ENTRY AND NEVER
-- OVERWRITTEN (docs/MASTER-PLAN.md stage 2).
-- ─────────────────────────────────────────────────────────────────────────
-- 1. A WRONG ENTRY IN A DRIVER'S ACCOUNT CAN BE UNDONE.
--
-- sql/schema_v78.sql promised it — "a mistake is corrected by a REVERSING
-- entry that points at the row it undoes" — and gave driver_ledger the column
-- (reverses_id) and the guard against undoing one row twice. Nothing could
-- ever write one: the composite key says a type has ONE direction, so the
-- opposite of a cash advance (+) had no type to be entered under. The only way
-- to undo AED 5,000 typed against the wrong person was to call it a repayment,
-- which says money came back that never left.
--
-- So each book gets a correction in each direction. They are `active = false`
-- because nobody may pick one: POST /api/ledger/entry writes one only when it
-- names the entry it undoes (reverses_id), and takes the book, the date and
-- the opposite amount from that entry. needs_proof false: a correction is a
-- decision about a row, and there is no photograph of it.
--
-- THE CORRECTION CARRIES THE ORIGINAL'S OWN DATE, so the balance is right at
-- EVERY date and not only from the day somebody noticed: on any day the pair
-- is worth nothing. entered_at still says when it was corrected.
INSERT INTO ledger_type (code, book, label, direction, needs_proof, active, sort, note) VALUES
  ('correction_advance_down',   'advance',   'Correction of a wrong entry', -1, false, false, 910,
   'Undoes one wrong entry in the advances that had raised what the driver owes. Names the entry it undoes.'),
  ('correction_advance_up',     'advance',   'Correction of a wrong entry',  1, false, false, 911,
   'Undoes one wrong entry in the advances that had lowered what the driver owes. Names the entry it undoes.'),
  ('correction_cash_down',      'cash',      'Correction of a wrong entry', -1, false, false, 912,
   'Undoes one wrong entry in the cash book that had raised what the driver holds. Names the entry it undoes.'),
  ('correction_cash_up',        'cash',      'Correction of a wrong entry',  1, false, false, 913,
   'Undoes one wrong entry in the cash book, such as a hand-in that never happened. Names the entry it undoes.'),
  ('correction_deduction_down', 'deduction', 'Correction of a wrong entry', -1, false, false, 914,
   'Undoes one wrong deduction. Names the entry it undoes.'),
  ('correction_deduction_up',   'deduction', 'Correction of a wrong entry',  1, false, false, 915,
   'Undoes one wrong waiver of a deduction. Names the entry it undoes.'),
  ('correction_pay_down',       'pay',       'Correction of a wrong entry', -1, false, false, 916,
   'Undoes one wrong payment to the driver. Names the entry it undoes.'),
  ('correction_pay_up',         'pay',       'Correction of a wrong entry',  1, false, false, 917,
   'Undoes one wrong salary, commission, incentive or reimbursement. Names the entry it undoes.')
ON CONFLICT (code) DO UPDATE SET label = EXCLUDED.label, needs_proof = EXCLUDED.needs_proof,
  active = EXCLUDED.active, sort = EXCLUDED.sort, note = EXCLUDED.note;

-- THE ENTRIES THAT STILL STAND. A corrected entry and the entry that corrects
-- it are both kept and both shown, and neither is a hand-in, an advance or a
-- salary any more. A sum over a whole book comes out right with the pair in it
-- (they are equal and opposite on one date); a sum over ONE TYPE does not — a
-- corrected hand-in would still count as cash handed in, because its
-- correction is under another type. Every reader that asks "how much of this
-- type" or "was anything recorded" reads this view instead of the table.
-- Verification rows are left out here as they are everywhere.
CREATE OR REPLACE VIEW driver_ledger_standing AS
  SELECT l.* FROM driver_ledger l
   WHERE l.entry_source <> 'verification'
     AND l.reverses_id IS NULL
     AND NOT EXISTS (SELECT 1 FROM driver_ledger c WHERE c.reverses_id = l.id);

-- 2. WHAT AN INVESTOR DRIVER PAYS THE COMPANY.
--
-- The operator's terms are not decided (docs/MASTER-PLAN.md question 2). This
-- is the plan's suggestion: an investor keeps his fares and bears the running
-- costs, and pays the company one fixed amount a month. That amount is entered
-- here by a person who may set driver categories, with the day it starts and,
-- when it has one, the last day.
--
-- APPEND-ONLY. Changing or ending a fee is a new row that names the row it
-- replaces (replaces_id); a row entered by mistake is replaced by one with no
-- amount. The rows nobody has replaced are the ones that count, and the ones
-- that were replaced stay on record with who set them and when.
CREATE TABLE IF NOT EXISTS investor_fee (
  id           BIGSERIAL PRIMARY KEY,
  person_id    BIGINT NOT NULL REFERENCES driver(id),
  monthly_aed  NUMERIC(12,2) CHECK (monthly_aed IS NULL OR monthly_aed > 0),
  starts_on    DATE NOT NULL,
  ends_on      DATE,                    -- the last day it is due; null = no end
  replaces_id  BIGINT REFERENCES investor_fee(id),
  note         TEXT,
  set_by       TEXT NOT NULL,
  set_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT investor_fee_dates_ck CHECK (ends_on IS NULL OR ends_on >= starts_on),
  -- no amount means "that entry was a mistake", so it must say which entry
  CONSTRAINT investor_fee_void_ck CHECK (monthly_aed IS NOT NULL OR replaces_id IS NOT NULL),
  CONSTRAINT investor_fee_self_ck CHECK (replaces_id IS NULL OR replaces_id <> id)
);
CREATE INDEX IF NOT EXISTS investor_fee_person_idx ON investor_fee (person_id, starts_on);
-- One entry is replaced once: a second correction names the newer entry.
CREATE UNIQUE INDEX IF NOT EXISTS investor_fee_replaces_uq ON investor_fee (replaces_id) WHERE replaces_id IS NOT NULL;
