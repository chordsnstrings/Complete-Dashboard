-- A COUNTED ZERO IS A COUNT.
--
-- An opening count says what a driver was holding on the day somebody counted
-- it. The commonest honest answer is nothing: he had handed it all in. The
-- ledger could not take it: driver_ledger_nonzero_ck (sql/schema_v78.sql)
-- refuses an amount of 0 and driver_ledger_sign_ck compares the amount's sign
-- with the type's direction, and the sign of 0 is neither. So a driver counted
-- at nought looked exactly like a driver nobody had counted, and his cash was
-- still added up from before the count.
--
-- One type only. An advance, a fine or a hand-in of nothing is a mistake, and
-- is still refused. Every other row keeps the rule it had, so no stored row
-- can fail the new checks.
ALTER TABLE driver_ledger DROP CONSTRAINT IF EXISTS driver_ledger_nonzero_ck;
ALTER TABLE driver_ledger ADD CONSTRAINT driver_ledger_nonzero_ck
  CHECK (amount <> 0 OR type_code = 'cash_opening');
ALTER TABLE driver_ledger DROP CONSTRAINT IF EXISTS driver_ledger_sign_ck;
ALTER TABLE driver_ledger ADD CONSTRAINT driver_ledger_sign_ck
  CHECK (sign(amount)::smallint = direction OR (amount = 0 AND type_code = 'cash_opening'));
