-- THE SALE OF A CAR (docs/MASTER-PLAN.md Stage 10; COMPANY-SYSTEM-PLAN.md C8).
-- ─────────────────────────────────────────────────────────────────────────
-- WHAT WAS WRONG. Stage 7 wrote down the day a car left us (car_end) and what
-- it sold for, and the form said by itself that the difference between that
-- price and what the car was still worth "is on no line of the Income Statement
-- yet". A car bought for AED 100,000, worth 60,000 in the books and sold for
-- 45,000 lost the company 15,000 that no page showed. And the price, the
-- largest amount anybody types in a year, was believed from one person.
--
-- WHAT THIS ADDS.
--   · a price above the limit waits for a second person, as a car's own price
--     and every bill do. Until then the car is gone and the gain is not known;
--   · a sale that is corrected keeps the row it replaces: the old one is taken
--     back, the new one says which row it corrects. Nothing is deleted;
--   · two kinds on a line of their own, car_sales: the gain or loss (worked out
--     in api/car_sales.js from the car file, never typed) and the bills it took
--     to sell the car (typed in the cost book, with their VAT, supplier and
--     proof, like any other bill).
--
-- WHY A LINE OF ITS OWN and not "Car costs": what a car costs to run and what
-- was won or lost by selling it answer two questions, and one good sale in
-- November would hide a dear month of repairs.

ALTER TABLE car_end ADD COLUMN IF NOT EXISTS needs_second boolean NOT NULL DEFAULT false;
ALTER TABLE car_end ADD COLUMN IF NOT EXISTS second_why  text;
ALTER TABLE car_end ADD COLUMN IF NOT EXISTS approved_by text;
ALTER TABLE car_end ADD COLUMN IF NOT EXISTS approved_at timestamptz;
ALTER TABLE car_end ADD COLUMN IF NOT EXISTS corrects_id bigint REFERENCES car_end(id);
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'car_end_second_ck') THEN
    ALTER TABLE car_end ADD CONSTRAINT car_end_second_ck CHECK (approved_by IS NULL OR lower(approved_by) <> lower(entered_by));
  END IF;
END $c$;

-- The keeper of the car file (schema_v167), with one more thing it lets
-- through: the second person's answer to a sale. Everything else is as it was.
CREATE OR REPLACE FUNCTION car_file_keep() RETURNS trigger LANGUAGE plpgsql AS $f$
DECLARE a jsonb; b jsonb; may text[];
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'a % row is never deleted: take it back instead', TG_TABLE_NAME USING ERRCODE = 'P0001';
  END IF;
  /* A plate's last day may be written once: that is what changing plates is.
     A person merged into another takes his rows with him. */
  may := ARRAY['undone_by', 'undone_at', 'undone_why']
    || CASE TG_TABLE_NAME WHEN 'car_plate' THEN ARRAY['to_day'] WHEN 'car_holding' THEN ARRAY['approved_by', 'approved_at'] WHEN 'car_end' THEN ARRAY['approved_by', 'approved_at'] WHEN 'paper_exception' THEN ARRAY['person_id']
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
  IF TG_TABLE_NAME IN ('car_holding', 'car_end') AND (to_jsonb(OLD) ->> 'approved_at') IS NOT NULL AND (to_jsonb(NEW) ->> 'approved_at') IS DISTINCT FROM (to_jsonb(OLD) ->> 'approved_at') THEN
    RAISE EXCEPTION 'that price was already approved' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $f$;

-- ── a line of its own ─────────────────────────────────────────────────────
ALTER TABLE cost_category DROP CONSTRAINT IF EXISTS cost_category_line_check;
ALTER TABLE cost_category ADD CONSTRAINT cost_category_line_check
  CHECK (line IN ('charging', 'driver_pay', 'salik_paid', 'vehicle', 'employment', 'fees', 'office', 'car_sales'));
INSERT INTO cost_category (code, label, line, source, source_note, belongs_to, cadence, expected_for, driver_share, ledger_type, second_person, needs_proof, has_vat, owner, sort, note) VALUES
  ('car_sale_gain', 'Gain or loss on a car sold', 'car_sales', 'feed', 'worked out from the car file: what the car sold for, less what it was still worth in the books that day', '{car}', 'as_it_happens', 'car', 'never', NULL, 'above_limit', false, false, 'Finance', 610, 'The sale itself is recorded on the car file.'),
  ('car_sale_cost', 'Cost of selling a car', 'car_sales', 'manual', NULL, '{car}', 'as_it_happens', 'none', 'never', NULL, 'above_limit', true, true, 'Finance', 620, 'An auction fee, an advert, a repair made only to sell it. It is taken off the gain, not added to what the car cost to run.')
ON CONFLICT (code) DO NOTHING;

-- ── the month as it closed: the hotels too ────────────────────────────────
-- The monthly file for the accountant (api/monthly_pack.js) says what each
-- hotel owed on the last day of the month. A ride whose price the hotel system
-- corrects in January would move November's balance in a file that was already
-- sent, so it is kept with the suppliers' at the close. Empty for a month that
-- closed before this: its file is worked out from today's records.
ALTER TABLE period_snapshot ADD COLUMN IF NOT EXISTS hotels jsonb;
