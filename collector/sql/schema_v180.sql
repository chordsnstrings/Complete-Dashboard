-- A PDF is a proof too (RUN, docs/RUN-PLAN.md, 2026-12-28). A renewed
-- registration or insurance arrives as a PDF; the store of proofs refused it
-- and the garage's own store, which takes one, is a visit's. The bytes are
-- checked by their first bytes in api/picture_routes.js before they reach here.
ALTER TABLE driver_ledger_receipt DROP CONSTRAINT IF EXISTS driver_ledger_receipt_type_ck;
ALTER TABLE driver_ledger_receipt ADD CONSTRAINT driver_ledger_receipt_type_ck
  CHECK (content_type IN ('image/jpeg', 'image/webp', 'image/png', 'application/pdf'));
