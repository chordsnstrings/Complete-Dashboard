-- THREE THINGS A PAY RUN COULD NOT WRITE DOWN.
--
-- Found by the independent review of Stage 5, 2026-12-25, each by running it
-- (test/pay_by_hand.test.mjs).
--
-- 1. A MONTH OF NO PAY. The base of a driver can be zero or below: a few short
-- trips and a full battery. His share is then nothing, and approving wrote a
-- salary line of 0.00, which driver_ledger_nonzero_ck refused. The refusal
-- took the whole run with it: nobody in it could be paid, and the page said
-- "internal". Nothing is an answer here as it is for an opening cash count
-- (sql/schema_v160.sql): the line says his month was worked out and approved,
-- so he is not asked for again, and tolls he owes for the month have a line of
-- pay to stand beside. The line that undoes it is of 0 too, so a line that
-- undoes another may be: it can only ever be as large as the one it undoes.
--
-- Every other row keeps the rule it had, so no stored row can fail these.
ALTER TABLE driver_ledger DROP CONSTRAINT IF EXISTS driver_ledger_nonzero_ck;
ALTER TABLE driver_ledger ADD CONSTRAINT driver_ledger_nonzero_ck
  CHECK (amount <> 0 OR type_code IN ('cash_opening', 'salary') OR reverses_id IS NOT NULL);
ALTER TABLE driver_ledger DROP CONSTRAINT IF EXISTS driver_ledger_sign_ck;
ALTER TABLE driver_ledger ADD CONSTRAINT driver_ledger_sign_ck
  CHECK (sign(amount)::smallint = direction OR (amount = 0 AND (type_code IN ('cash_opening', 'salary') OR reverses_id IS NOT NULL)));

-- 2. MONEY GIVEN BACK. A fine came off a driver's pay, and was found not to be
-- his: his account was corrected, and the company owed him the fine for ever,
-- because no run gave anything back. The next run does now, and like what a
-- run takes it is written on both sides: the deductions are level again, and
-- his pay is owed that much more. `active = false` keeps both out of every
-- form.
INSERT INTO ledger_type (code, book, label, direction, needs_proof, active, sort, note) VALUES
  ('deduction_given_back', 'deduction', 'Given back with his pay', 1, false, false, 422,
   'What a pay run took for a deduction that was corrected or waived after, given back by a later run. Written only by the pay run.'),
  ('given_back_in_pay',    'pay',       'Deduction given back', -1, false, false, 423,
   'The same money on his pay: owed to him on top of the pay of the month. It is not driver pay. Written only by the pay run.')
ON CONFLICT (code) DO UPDATE SET label = EXCLUDED.label, needs_proof = EXCLUDED.needs_proof, active = EXCLUDED.active, sort = EXCLUDED.sort, note = EXCLUDED.note;
