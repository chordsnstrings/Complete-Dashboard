-- schema_v170 — the garage's past, loaded once from two workbooks
-- (docs/GARAGE-PLAN.md "The existing records, consolidated" and "The work done
-- most often"; docs/MASTER-PLAN.md Stage 8)
-- ---------------------------------------------------------------------------
-- WHY. The garage pages started empty. What the fleet spent before them is in
-- two workbooks the operator holds: the audit built from the garages' own
-- invoices, and the team's maintenance log. They hold plates, so they are not
-- in the repository; a person chooses each file on the page.
--
-- A LOAD IS ONE THING. garage_import is the file, who loaded it, what it said
-- it held (count and total, typed by the person and equal to what was read) and
-- when. Every visit, invoice and line it made names it (import_id), so the
-- pages can say "history", nothing in it reaches a target or a suggestion, and
-- the whole load can be taken back at once. A file already in use cannot be
-- loaded again: one of each kind stands at a time.
--
-- AN OLD INVOICE IS A COST OF THE MONTH IT IS DATED IN, the same as one typed
-- today (api/cost_statement.js garageSql). So a load that would put a line into
-- a closed month is refused, and names the month: it is reopened by a named
-- person first, or the load waits. The log's amounts are not invoices. They are
-- what somebody approved, kept beside the job (log_amount) and counted nowhere.
CREATE TABLE IF NOT EXISTS garage_import (
  id           bigserial PRIMARY KEY,
  kind         text NOT NULL CHECK (kind IN ('invoices', 'log')),
  file_name    text NOT NULL,
  file_sha256  text NOT NULL,
  column_map   jsonb NOT NULL,
  documents    int NOT NULL,                     -- rows of the file that are a document or a job
  kept         int NOT NULL,                     -- the invoices or jobs they come to
  total        numeric(14,2) NOT NULL,
  stated_count int NOT NULL,
  stated_total numeric(14,2) NOT NULL,
  left_out     jsonb NOT NULL,                   -- [{rule, count, amount, rows}]
  loaded_by    text NOT NULL,
  loaded_at    timestamptz NOT NULL DEFAULT now(),
  undone_by    text,
  undone_at    timestamptz,
  undone_why   text,
  CHECK (kept = stated_count AND total = stated_total),
  CHECK ((undone_at IS NULL) = (undone_why IS NULL))
);
-- One load of each kind stands at a time, so neither the same file nor a later
-- copy of it can be counted twice.
CREATE UNIQUE INDEX IF NOT EXISTS garage_import_one_uq ON garage_import (kind) WHERE undone_at IS NULL;

ALTER TABLE garage_visit ADD COLUMN IF NOT EXISTS import_id bigint REFERENCES garage_import(id);
ALTER TABLE garage_visit ADD COLUMN IF NOT EXISTS import_ref text;      -- the file's own number for it: R0395, log row 52
ALTER TABLE garage_visit ADD COLUMN IF NOT EXISTS history_undated boolean NOT NULL DEFAULT false; -- the paper gives no day: in_at is where a person put it
-- The log's own part. A job on a loaded invoice is written on that invoice's
-- visit, so a visit can be of one load and carry a job of the other.
ALTER TABLE garage_visit ADD COLUMN IF NOT EXISTS log_import_id bigint REFERENCES garage_import(id);
ALTER TABLE garage_visit ADD COLUMN IF NOT EXISTS log_ref text;
ALTER TABLE garage_visit ADD COLUMN IF NOT EXISTS log_amount numeric(14,2); -- what the log says was approved: evidence, not a cost
CREATE INDEX IF NOT EXISTS garage_visit_import_idx ON garage_visit (import_id) WHERE import_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS garage_visit_log_import_idx ON garage_visit (log_import_id) WHERE log_import_id IS NOT NULL;

-- UBER'S NEWEST DRIVER STATUS FOR A CAR (UI audit S7B, 2026-12-25).
-- /api/live now returns a car's newest tracker position beside the newest
-- status Uber sent for it (api/telemetry_sql.js NEWEST_PLATFORM_STATUS). A car
-- Uber does not report has no such row, and the question then read every
-- tracker row the car ever filed. Measured on PostgreSQL 16 with 1.06 million
-- rows over 130 cars: the answer went from 5 ms to 350 ms, on a page that asks
-- once a minute. With this index it is 65 ms. It holds only Uber's rows (5 MB
-- in that measurement), and an index changes no answer.
CREATE INDEX IF NOT EXISTS telemetry_uber_status_idx
  ON telemetry_snapshot (plate, captured_at DESC)
  WHERE source = 'uber';

-- THE TWO LIMITS THE DRIVING SAFETY PAGE WORKS BY, each from the day it starts
-- (UI audit S7B, 2026-12-25).
-- rate_floor_km  under this many booked km a driver or a car gets no rate: a
--                few alerts over a few km make a large number and mean nothing.
--                200 was written into the page's code until now.
-- coach_above    a driver above this many alerts per 100 km is on the list of
--                drivers to coach. 100 is the audit's figure.
-- Both are starting values until the operator confirms or changes them. The
-- last row whose day has come is in force, and the page prints both.
CREATE TABLE IF NOT EXISTS safety_setting (
  id             bigserial PRIMARY KEY,
  key            text NOT NULL CHECK (key IN ('rate_floor_km', 'coach_above')),
  value          numeric(8,2) NOT NULL CHECK (value > 0),
  effective_from date NOT NULL,
  set_by         text NOT NULL,
  set_at         timestamptz NOT NULL DEFAULT now(),
  why            text NOT NULL
);
CREATE INDEX IF NOT EXISTS safety_setting_idx ON safety_setting (key, effective_from DESC, id DESC);
INSERT INTO safety_setting (key, value, effective_from, set_by, why)
SELECT v.key, v.value, DATE '2026-01-01', 'starting value', v.why
  FROM (VALUES ('rate_floor_km', 200::numeric, 'What the page has used since 2026. The operator has not confirmed it.'),
               ('coach_above', 100::numeric, 'The UI audit''s figure of 2026-12-24. The operator has not confirmed it.')) AS v(key, value, why)
 WHERE NOT EXISTS (SELECT 1 FROM safety_setting s WHERE s.key = v.key);
