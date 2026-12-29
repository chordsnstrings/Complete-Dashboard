-- schema_v195 — the Salik and fine files as they are really downloaded
-- ---------------------------------------------------------------------------
-- docs/COVERAGE.md "Salik and fine files as they are really downloaded",
-- measured on 35 files on 2026-12-29. Until then nobody building this had held
-- one, and two things were guessed that the files answer:
--   · a crossing has a number of its own (Transaction ID), and so needs no
--     guessing at which of two like lines is which;
--   · a report is complete up to its last crossing, not to the day printed on
--     it: Salik stops charging while the balance is short.
-- Nothing already written is changed: no Salik statement and no fine was in the
-- live database on that day.

-- ── Salik ─────────────────────────────────────────────────────────────────
--   txn_id       Salik's own number of the crossing
--   posted_on    the day Salik charged it, up to eight days after the crossing
--   complete_to  the last day the file holds every crossing of. Empty on a
--                statement a person typed the days of: covers_to says it there.
--   file_to      the last day printed on the report
ALTER TABLE toll_crossing ADD COLUMN IF NOT EXISTS txn_id text;
ALTER TABLE toll_crossing ADD COLUMN IF NOT EXISTS posted_on date;
ALTER TABLE statement_import ADD COLUMN IF NOT EXISTS complete_to date;
ALTER TABLE statement_import ADD COLUMN IF NOT EXISTS file_to date;
-- A numbered crossing is known by its number and nothing else. The old rule
-- (moment, gate, plate, tag, amount and the how-many-eth of that) stays for the
-- lines that have none; over numbered ones it would drop the second of two
-- crossings of one second when they came in two files.
DROP INDEX IF EXISTS toll_crossing_uq;
CREATE UNIQUE INDEX IF NOT EXISTS toll_crossing_uq ON toll_crossing
  (account, crossed_at, coalesce(gate, ''), coalesce(plate, ''), coalesce(tag, ''), amount, nth) WHERE live AND txn_id IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS toll_crossing_txn_uq ON toll_crossing (txn_id) WHERE live AND txn_id IS NOT NULL;

-- ── fines ─────────────────────────────────────────────────────────────────
--   file_no      the traffic file number printed on the list; which company it
--                is was learned from the cars and is remembered here
--   taken_at     when the list was downloaded: the time its file was saved, or
--                the day a person said
--   printed_total, printed_count   as printed on the list
ALTER TABLE fine_sheet ADD COLUMN IF NOT EXISTS file_no text;
ALTER TABLE fine_sheet ADD COLUMN IF NOT EXISTS taken_at timestamptz;
ALTER TABLE fine_sheet ADD COLUMN IF NOT EXISTS printed_total numeric(12,2);
ALTER TABLE fine_sheet ADD COLUMN IF NOT EXISTS printed_count int;
CREATE INDEX IF NOT EXISTS fine_sheet_file_idx ON fine_sheet (file_no, taken_at DESC) WHERE file_no IS NOT NULL;
CREATE INDEX IF NOT EXISTS fine_sheet_sha_idx ON fine_sheet (file_sha);
-- EVERY LINE OF EVERY LIST, new or not. A fine that a later list no longer holds
-- was paid (the operator, 2026-12-29). That is read from here each time and
-- stored nowhere, so the lists can be loaded in any order.
CREATE TABLE IF NOT EXISTS fine_seen (
  sheet_id  bigint NOT NULL REFERENCES fine_sheet(id),
  fine_key  text NOT NULL,                 -- the number, small letters and digits only
  payable   boolean NOT NULL,              -- status Yes: it is in the list's total to pay
  amount    numeric(12,2) NOT NULL,
  source    text,                          -- who gave it, in the list's own words
  PRIMARY KEY (sheet_id, fine_key)
);
CREATE INDEX IF NOT EXISTS fine_seen_key_idx ON fine_seen (fine_key, sheet_id);
DROP TRIGGER IF EXISTS fine_seen_keep ON fine_seen;
CREATE TRIGGER fine_seen_keep BEFORE UPDATE OR DELETE ON fine_seen FOR EACH ROW EXECUTE FUNCTION upkeep_keep();
-- The list itself is the proof of the fines on it, so the store of proofs takes it.
ALTER TABLE driver_ledger_receipt DROP CONSTRAINT IF EXISTS driver_ledger_receipt_type_ck;
ALTER TABLE driver_ledger_receipt ADD CONSTRAINT driver_ledger_receipt_type_ck
  CHECK (content_type IN ('image/jpeg', 'image/webp', 'image/png', 'application/pdf', 'application/vnd.ms-excel'));

-- ── what Uber paid back of a toll, by trip ────────────────────────────────
-- A driver pays the cost of his tolls less what the platforms paid back. Uber's
-- statement of each driver names about a twentieth of it (measured 7 to 20
-- December 2026, docs/COVERAGE.md); the payments report names all of it, on the
-- trip. One trip can be in the reports of two weeks (a ride, then a correction),
-- so a row is a trip in one week's report and a trip's refund is their sum.
-- Read by src/pay/toll_refund.js and by nothing else: Net Revenue is not touched.
CREATE TABLE IF NOT EXISTS uber_toll_refund (
  trip_external_id text NOT NULL,
  week             date NOT NULL,           -- the Monday the report starts at
  fleet_id         text NOT NULL,
  driver_ext_id    text,                    -- as the report names him
  amount           numeric(12,2) NOT NULL,
  PRIMARY KEY (trip_external_id, week)
);
CREATE INDEX IF NOT EXISTS uber_toll_refund_week_idx ON uber_toll_refund (fleet_id, week);
-- Which weeks were read, up to which day, and whether the report had the column.
-- No driver is charged a toll while a week of his month is missing here.
CREATE TABLE IF NOT EXISTS uber_payments_week (
  fleet_id    text NOT NULL,
  week        date NOT NULL,
  through     date NOT NULL,
  has_tolls   boolean NOT NULL,
  orders      int NOT NULL,
  tolls       numeric(12,2) NOT NULL,
  read_at     timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (fleet_id, week)
);
