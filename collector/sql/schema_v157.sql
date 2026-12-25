-- schema_v157 — the cost book (docs/MASTER-PLAN.md Stage 3; COMPANY-SYSTEM-PLAN
-- sections 2.1, 3, 4 and 6.2, phase C1)
-- ---------------------------------------------------------------------------
-- WHY. Until this file the product held one cost it could prove: PowerDrive's
-- charging sessions. What the drivers were paid and what Salik took were
-- recorded nowhere, so Gross Profit has never been shown. These tables hold
-- what people type and the statement files they load, each line with its date,
-- its type, its supplier, who bears it, its proof, and who entered and who
-- approved it.
--
-- NOTHING TYPED GOES INTO money_event. src/rollup.js deletes and rebuilds that
-- table every fifteen minutes, and a typed row there would be gone by the next
-- pass (sql/schema_v78.sql has the story).
--
-- NOTHING IS EDITED AND NOTHING IS DELETED. A correction is a second entry
-- that undoes the first and says why; both stay. The triggers below hold that
-- in the database: on cost_entry only the approval columns and the person a
-- merge moves can change, and no row can be deleted.
--
-- ONE SOURCE PER TYPE OF COST. cost_category.source says where a type comes
-- from: 'feed' (collected by the app), 'garage' (the garage's own invoices),
-- 'total' (one figure a fleet a month, typed or read off a statement) or
-- 'manual' (typed here). Typing a cost that a feed or the garage supplies is
-- refused by the route, so no cost can be in the statement twice.
--
-- fleet_id IS ON EVERY TABLE THAT HOLDS A FLEET'S MONEY, as text: the
-- row-level security of schema_v124 narrows a one-fleet reader by it. Null
-- means the whole company (office rent), which that reader is not shown.

-- ── the list of cost types ────────────────────────────────────────────────
--   line          which line of the statement it lands on
--   belongs_to    what an entry of this type may be put against
--   cadence       daily | monthly | cover (a policy or a licence that covers
--                 dates) | as_it_happens
--   expected_for  what must have one for a month to be complete: each fleet,
--                 the company, each car, or nothing
--   driver_share  never | by_rule | on_fault: whether a driver may bear a part
--   ledger_type   the kind of line his part becomes on his account
--   second_person above_limit | always
--   owner, due_day whose job it is, and the day of the NEXT month it is due by.
--                 Both are starting values, not the operator's ruling.
CREATE TABLE IF NOT EXISTS cost_category (
  code          text PRIMARY KEY,
  label         text NOT NULL,
  line          text NOT NULL CHECK (line IN ('charging', 'driver_pay', 'salik_paid', 'vehicle', 'employment', 'fees', 'office')),
  source        text NOT NULL CHECK (source IN ('feed', 'garage', 'total', 'manual')),
  source_note   text,
  belongs_to    text[] NOT NULL,
  cadence       text NOT NULL CHECK (cadence IN ('daily', 'monthly', 'cover', 'as_it_happens')),
  expected_for  text NOT NULL DEFAULT 'none' CHECK (expected_for IN ('fleet', 'company', 'car', 'none')),
  driver_share  text NOT NULL DEFAULT 'never' CHECK (driver_share IN ('never', 'by_rule', 'on_fault')),
  ledger_type   text REFERENCES ledger_type(code),
  second_person text NOT NULL DEFAULT 'above_limit' CHECK (second_person IN ('above_limit', 'always')),
  needs_proof   boolean NOT NULL DEFAULT true,
  has_vat       boolean NOT NULL DEFAULT true,
  owner         text NOT NULL DEFAULT 'Finance',
  due_day       int NOT NULL DEFAULT 5 CHECK (due_day BETWEEN 1 AND 28),
  active        boolean NOT NULL DEFAULT true,
  sort          int NOT NULL,
  note          text,
  CHECK (driver_share = 'never' OR ledger_type IS NOT NULL)
);

INSERT INTO cost_category (code, label, line, source, source_note, belongs_to, cadence, expected_for, driver_share, ledger_type, second_person, needs_proof, has_vat, owner, sort, note) VALUES
  ('charging', 'Charging', 'charging', 'feed', 'PowerDrive, read by the app every six hours', '{car}', 'daily', 'company', 'never', NULL, 'above_limit', false, true, 'Collected by the app', 10, NULL),
  ('payroll_total', 'Driver pay, one total', 'driver_pay', 'total', 'One total a fleet a month, until pay runs are built', '{fleet}', 'monthly', 'fleet', 'never', NULL, 'always', false, false, 'Finance', 20, 'No names. It covers every driver paid for the month.'),
  ('salik_total', 'Salik, one total', 'salik_paid', 'total', 'One total a fleet a month, or the Salik statement', '{fleet}', 'monthly', 'fleet', 'never', NULL, 'above_limit', true, true, 'Finance', 30, 'The amount printed on the statement, with its VAT.'),

  ('car_service', 'Servicing', 'vehicle', 'garage', 'The garage''s own invoices', '{car}', 'as_it_happens', 'none', 'never', NULL, 'above_limit', true, true, 'Garage', 110, NULL),
  ('car_repair', 'Repairs and parts', 'vehicle', 'garage', 'The garage''s own invoices', '{car}', 'as_it_happens', 'none', 'never', NULL, 'above_limit', true, true, 'Garage', 120, NULL),
  ('car_tyres', 'Tyres', 'vehicle', 'garage', 'The garage''s own invoices', '{car}', 'as_it_happens', 'none', 'never', NULL, 'above_limit', true, true, 'Garage', 130, NULL),
  ('car_insurance', 'Car insurance', 'vehicle', 'manual', NULL, '{car}', 'cover', 'car', 'never', NULL, 'above_limit', true, true, 'Office', 140, 'Type the dates the policy covers. The cost is spread over them by day.'),
  ('car_registration', 'Registration and inspection', 'vehicle', 'manual', NULL, '{car}', 'cover', 'car', 'never', NULL, 'above_limit', true, true, 'Office', 150, 'Type the dates the card covers. The cost is spread over them by day.'),
  ('car_lease', 'Car lease or rental', 'vehicle', 'manual', NULL, '{car,fleet}', 'monthly', 'none', 'never', NULL, 'above_limit', true, true, 'Finance', 160, NULL),
  ('car_cleaning', 'Cleaning', 'vehicle', 'manual', NULL, '{car,fleet}', 'as_it_happens', 'none', 'never', NULL, 'above_limit', true, true, 'Operations', 170, NULL),
  ('car_parking', 'Parking', 'vehicle', 'manual', NULL, '{car,fleet}', 'as_it_happens', 'none', 'never', NULL, 'above_limit', true, true, 'Operations', 180, NULL),
  ('car_tracker', 'Trackers and cameras', 'vehicle', 'manual', NULL, '{car,fleet}', 'monthly', 'none', 'never', NULL, 'above_limit', true, true, 'Operations', 190, NULL),
  ('traffic_fine', 'Traffic fine', 'vehicle', 'manual', NULL, '{car}', 'as_it_happens', 'none', 'on_fault', 'traffic_fine', 'above_limit', true, false, 'Operations', 200, 'A driver pays only after a named person decides.'),
  ('insurance_excess', 'Insurance excess', 'vehicle', 'garage', 'The garage''s own invoices', '{car}', 'as_it_happens', 'none', 'never', NULL, 'above_limit', true, true, 'Garage', 210, NULL),
  ('car_other', 'Other car cost', 'vehicle', 'manual', NULL, '{car,fleet}', 'as_it_happens', 'none', 'on_fault', 'damage', 'above_limit', true, true, 'Operations', 290, NULL),

  ('visa_permits', 'Visa, Emirates ID, medical test and work permit', 'employment', 'manual', NULL, '{person,fleet}', 'as_it_happens', 'none', 'never', NULL, 'above_limit', true, true, 'HR', 310, 'Never charged to a driver: the law forbids it.'),
  ('rta_permit', 'RTA permit and licence renewal', 'employment', 'manual', NULL, '{person,fleet}', 'as_it_happens', 'none', 'never', NULL, 'above_limit', true, true, 'HR', 320, NULL),
  ('medical_insurance', 'Medical insurance', 'employment', 'manual', NULL, '{person,fleet}', 'cover', 'none', 'never', NULL, 'above_limit', true, true, 'HR', 330, 'Type the dates the policy covers.'),
  ('accommodation', 'Accommodation and staff transport', 'employment', 'manual', NULL, '{fleet,person}', 'monthly', 'none', 'never', NULL, 'above_limit', true, true, 'HR', 340, NULL),
  ('training', 'Training', 'employment', 'manual', NULL, '{person,fleet}', 'as_it_happens', 'none', 'never', NULL, 'above_limit', true, true, 'HR', 350, NULL),
  ('uniform_phone', 'Uniform, SIM and phone', 'employment', 'manual', NULL, '{person,fleet}', 'as_it_happens', 'none', 'never', NULL, 'above_limit', true, true, 'HR', 360, NULL),
  ('driver_other', 'Other driver cost', 'employment', 'manual', NULL, '{person,fleet}', 'as_it_happens', 'none', 'never', NULL, 'above_limit', true, true, 'HR', 390, NULL),

  ('card_fees', 'Card machine fees', 'fees', 'feed', 'The bank''s own daily report, read from its email', '{fleet}', 'daily', 'fleet', 'never', NULL, 'above_limit', false, true, 'Collected by the app', 410, NULL),
  ('bank_charges', 'Other bank charges', 'fees', 'manual', NULL, '{fleet,office}', 'as_it_happens', 'none', 'never', NULL, 'above_limit', true, true, 'Finance', 420, NULL),

  ('office_rent', 'Office rent', 'office', 'manual', NULL, '{office}', 'monthly', 'company', 'never', NULL, 'above_limit', true, true, 'Office', 510, NULL),
  ('office_staff', 'Office staff, one total', 'office', 'manual', NULL, '{office}', 'monthly', 'company', 'never', NULL, 'always', false, false, 'Finance', 520, 'No names.'),
  ('office_telecom', 'Telephone and internet', 'office', 'manual', NULL, '{office}', 'monthly', 'company', 'never', NULL, 'above_limit', true, true, 'Office', 530, NULL),
  ('office_software', 'Software', 'office', 'manual', NULL, '{office}', 'as_it_happens', 'none', 'never', NULL, 'above_limit', true, true, 'Office', 540, NULL),
  ('office_other', 'Other office cost', 'office', 'manual', NULL, '{office}', 'as_it_happens', 'none', 'never', NULL, 'above_limit', true, true, 'Office', 590, NULL)
ON CONFLICT (code) DO NOTHING;

-- ── who we buy from ───────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS supplier (
  id         bigserial PRIMARY KEY,
  name       text NOT NULL,
  kind       text NOT NULL CHECK (kind IN ('garage', 'insurer', 'government', 'landlord', 'telecom', 'software', 'lease', 'bank', 'other')),
  trn        text CHECK (trn IS NULL OR trn ~ '^[0-9]{15}$'),
  added_by   text NOT NULL,
  added_at   timestamptz NOT NULL DEFAULT now(),
  retired_by text,
  retired_at timestamptz
);
CREATE UNIQUE INDEX IF NOT EXISTS supplier_name_uq ON supplier (lower(name)) WHERE retired_at IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS supplier_trn_uq ON supplier (trn) WHERE trn IS NOT NULL AND retired_at IS NULL;

-- ── a statement file somebody loaded ──────────────────────────────────────
-- The file's own bytes are kept: it is the proof of every crossing it holds.
-- status 'ok' only when every line was read and they add up to the total
-- printed on the statement, and a second person approved it where one is
-- needed ('waiting' until then, and counted in nothing). 'refused' keeps the
-- file with the reason and is used for nothing. 'withdrawn' was taken out again
-- by a named person. One file counts once: its fingerprint is unique among
-- those waiting or in use.
CREATE TABLE IF NOT EXISTS statement_import (
  id            bigserial PRIMARY KEY,
  kind          text NOT NULL CHECK (kind IN ('salik')),
  fleet_id      text NOT NULL,
  account       text NOT NULL,
  covers_from   date NOT NULL,
  covers_to     date NOT NULL,
  file_name     text NOT NULL,
  file_sha256   text NOT NULL,
  file_bytes    bytea NOT NULL,
  column_map    jsonb NOT NULL,
  stated_total  numeric(14,2) NOT NULL,
  read_total    numeric(14,2) NOT NULL,
  lines         int NOT NULL,
  lines_kept    int NOT NULL,
  lines_repeated int NOT NULL,
  status        text NOT NULL CHECK (status IN ('waiting', 'ok', 'refused', 'withdrawn')),
  why           text,
  loaded_by     text NOT NULL,
  loaded_at     timestamptz NOT NULL DEFAULT now(),
  approved_by   text,
  approved_at   timestamptz,
  ended_by      text,
  ended_at      timestamptz,
  CHECK (covers_to >= covers_from),
  CHECK (status NOT IN ('ok', 'waiting') OR read_total = stated_total),
  CHECK (status IN ('ok', 'waiting') OR why IS NOT NULL),
  CHECK (approved_by IS NULL OR lower(approved_by) <> lower(loaded_by))
);
CREATE UNIQUE INDEX IF NOT EXISTS statement_import_file_uq ON statement_import (kind, file_sha256) WHERE status IN ('ok', 'waiting');
CREATE INDEX IF NOT EXISTS statement_import_when_idx ON statement_import (kind, fleet_id, covers_from);

-- Every crossing a statement holds, as written. No driver is named here and
-- none is worked out: that is Stage 5. `nth` tells apart two lines of one file
-- that are the same in every way, so the sum stays the statement's own. `live` goes false when the statement is
-- withdrawn, so the same line can be loaded again and is never counted twice.
CREATE TABLE IF NOT EXISTS toll_crossing (
  id          bigserial PRIMARY KEY,
  import_id   bigint NOT NULL REFERENCES statement_import(id),
  fleet_id    text NOT NULL,
  account     text NOT NULL,
  line_no     int NOT NULL,
  crossed_at  timestamptz NOT NULL,
  crossed_day date NOT NULL,
  gate        text,
  plate       text,
  tag         text,
  amount      numeric(10,2) NOT NULL,
  nth         int NOT NULL DEFAULT 1,
  live        boolean NOT NULL DEFAULT true
);
CREATE UNIQUE INDEX IF NOT EXISTS toll_crossing_uq ON toll_crossing
  (account, crossed_at, coalesce(gate, ''), coalesce(plate, ''), coalesce(tag, ''), amount, nth) WHERE live;
CREATE INDEX IF NOT EXISTS toll_crossing_day_idx ON toll_crossing (fleet_id, crossed_day) WHERE live;
CREATE INDEX IF NOT EXISTS toll_crossing_import_idx ON toll_crossing (import_id);

-- ── one cost ──────────────────────────────────────────────────────────────
--   gross        what was paid, VAT included; a reversal is the same amount
--                below zero
--   net, vat     as printed on the bill; both null when the paper does not say
--   service_from, service_to   the days it is for, as typed
--   book_from, book_to         the days the statement counts it on. The same,
--                except when those days are in a closed month: then the first
--                open day, and late_for names the month it belongs to
--   people       how many people a pay total covers
CREATE TABLE IF NOT EXISTS cost_entry (
  id             bigserial PRIMARY KEY,
  category       text NOT NULL REFERENCES cost_category(code),
  belongs_to     text NOT NULL CHECK (belongs_to IN ('car', 'person', 'fleet', 'office')),
  fleet_id       text,
  plate          text,
  person_id      bigint REFERENCES driver(id),
  bill_date      date NOT NULL,
  service_from   date NOT NULL,
  service_to     date NOT NULL,
  book_from      date NOT NULL,
  book_to        date NOT NULL,
  late_for       date,
  net            numeric(14,2),
  vat            numeric(14,2),
  gross          numeric(14,2) NOT NULL CHECK (gross <> 0),
  people         int CHECK (people IS NULL OR people > 0),
  supplier_id    bigint REFERENCES supplier(id),
  invoice_number text,
  description    text NOT NULL,
  receipt_sha    text,
  no_proof_why   text,
  reverses_id    bigint REFERENCES cost_entry(id),
  reversal_why   text,
  needs_second   boolean NOT NULL,
  second_why     text,
  entered_by     text NOT NULL,
  entered_ip     inet,
  entered_at     timestamptz NOT NULL DEFAULT now(),
  approved_by    text,
  approved_at    timestamptz,
  refused_by     text,
  refused_at     timestamptz,
  refused_why    text,
  CHECK (service_to >= service_from),
  CHECK (book_to >= book_from),
  CHECK ((net IS NULL) = (vat IS NULL)),
  CHECK (net IS NULL OR net + vat = gross),
  CHECK ((belongs_to = 'car') = (plate IS NOT NULL)),
  CHECK (belongs_to <> 'person' OR person_id IS NOT NULL),
  CHECK (belongs_to = 'office' OR fleet_id IS NOT NULL),
  CHECK (reverses_id IS NULL OR reverses_id <> id),
  CHECK ((reverses_id IS NULL) = (reversal_why IS NULL)),
  CHECK (approved_by IS NULL OR refused_by IS NULL),
  CHECK ((refused_by IS NULL) = (refused_why IS NULL)),
  CHECK (approved_by IS NULL OR lower(approved_by) <> lower(entered_by))
);
-- A cost is undone once. An undoing a second person turned down undid nothing,
-- so it does not stand in the way of the next one.
CREATE UNIQUE INDEX IF NOT EXISTS cost_entry_reverses_uq ON cost_entry (reverses_id) WHERE reverses_id IS NOT NULL AND refused_by IS NULL;
CREATE INDEX IF NOT EXISTS cost_entry_book_idx ON cost_entry (book_from, book_to);
CREATE INDEX IF NOT EXISTS cost_entry_plate_idx ON cost_entry (plate, bill_date) WHERE plate IS NOT NULL;
CREATE INDEX IF NOT EXISTS cost_entry_person_idx ON cost_entry (person_id) WHERE person_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS cost_entry_supplier_idx ON cost_entry (supplier_id, lower(invoice_number)) WHERE supplier_id IS NOT NULL;

-- ── who bears it ──────────────────────────────────────────────────────────
-- The parts add up to the whole, held by the trigger below. A driver's part is
-- only a proposal until a named person decides: 'charge' writes one line on
-- his account (ledger_entry_id), 'company' leaves it with the company. While
-- it waits, the statement counts it as the company's.
CREATE TABLE IF NOT EXISTS cost_share (
  id              bigserial PRIMARY KEY,
  entry_id        bigint NOT NULL REFERENCES cost_entry(id),
  fleet_id        text,
  bearer          text NOT NULL CHECK (bearer IN ('company', 'driver', 'insurer', 'customer', 'warranty')),
  amount          numeric(14,2) NOT NULL,
  person_id       bigint REFERENCES driver(id),
  reason          text,
  decision        text CHECK (decision IN ('charge', 'company')),
  decided_by      text,
  decided_at      timestamptz,
  decision_why    text,
  ledger_entry_id bigint REFERENCES driver_ledger(id),
  CHECK ((bearer = 'driver') = (person_id IS NOT NULL)),
  CHECK ((decision IS NULL) = (decided_by IS NULL)),
  CHECK (ledger_entry_id IS NULL OR decision = 'charge'),
  UNIQUE (entry_id, bearer)
);
CREATE UNIQUE INDEX IF NOT EXISTS cost_share_ledger_uq ON cost_share (ledger_entry_id) WHERE ledger_entry_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS cost_share_person_idx ON cost_share (person_id) WHERE person_id IS NOT NULL;

-- ── set aside, with a reason ──────────────────────────────────────────────
-- Something expected for a month that does not apply, or will never come, and
-- who said so. Taken back by a named person, never deleted.
CREATE TABLE IF NOT EXISTS expected_exception (
  id         bigserial PRIMARY KEY,
  category   text NOT NULL REFERENCES cost_category(code),
  month      date NOT NULL CHECK (extract(day FROM month) = 1),
  fleet_id   text,
  plate      text,
  why        text NOT NULL,
  set_by     text NOT NULL,
  set_at     timestamptz NOT NULL DEFAULT now(),
  undone_by  text,
  undone_at  timestamptz,
  undone_why text
);
CREATE UNIQUE INDEX IF NOT EXISTS expected_exception_uq ON expected_exception
  (category, month, coalesce(fleet_id, ''), coalesce(plate, '')) WHERE undone_at IS NULL;

-- ── a month, closed or open ───────────────────────────────────────────────
-- Append only: the last row about a month says whether it is closed. The
-- check is made by every write that carries a date, inside its own transaction
-- (api/period_lock.js).
CREATE TABLE IF NOT EXISTS period_lock_event (
  id       bigserial PRIMARY KEY,
  month    date NOT NULL CHECK (extract(day FROM month) = 1),
  action   text NOT NULL CHECK (action IN ('closed', 'reopened')),
  by_whom  text NOT NULL,
  at       timestamptz NOT NULL DEFAULT now(),
  why      text,
  set_aside int NOT NULL DEFAULT 0,
  CHECK (action = 'closed' OR why IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS period_lock_event_idx ON period_lock_event (month, id DESC);

-- ── the figures the cost book works by, each with the day it starts ───────
-- second_person_above  a cost above this many dirhams needs a second person
-- proof_years          how long the picture of a bill is kept
-- salik_accounts       how many Salik accounts a fleet has (a month is only
--                      complete when a statement of every one is in)
-- starting value       every one of these is an assumption until the operator
--                      changes it (MASTER-PLAN 9.2)
CREATE TABLE IF NOT EXISTS cost_setting (
  id             bigserial PRIMARY KEY,
  key            text NOT NULL CHECK (key IN ('second_person_above', 'proof_years', 'salik_accounts')),
  fleet_id       text,
  value          numeric(12,2) NOT NULL CHECK (value >= 0),
  effective_from date NOT NULL,
  set_by         text NOT NULL,
  set_at         timestamptz NOT NULL DEFAULT now(),
  why            text NOT NULL
);
CREATE INDEX IF NOT EXISTS cost_setting_idx ON cost_setting (key, effective_from DESC, id DESC);
INSERT INTO cost_setting (key, value, effective_from, set_by, why)
SELECT v.key, v.value, DATE '2026-01-01', 'starting value', v.why
  FROM (VALUES ('second_person_above', 1000::numeric, 'The plan''s starting figure. The operator has not confirmed it.'),
               ('proof_years', 7::numeric, 'Seven years, which corporate tax asks for. The operator has not confirmed it.'),
               ('salik_accounts', 1::numeric, 'One Salik account a fleet, until somebody says otherwise.')) AS v(key, value, why)
 WHERE NOT EXISTS (SELECT 1 FROM cost_setting s WHERE s.key = v.key);

-- ── nothing edited, nothing deleted ───────────────────────────────────────
CREATE OR REPLACE FUNCTION cost_book_keep() RETURNS trigger LANGUAGE plpgsql AS $f$
DECLARE a jsonb; b jsonb; may text[];
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'a % row is never deleted: enter a second line that undoes it', TG_TABLE_NAME USING ERRCODE = 'P0001';
  END IF;
  may := CASE TG_TABLE_NAME
    WHEN 'cost_entry' THEN ARRAY['person_id', 'approved_by', 'approved_at', 'refused_by', 'refused_at', 'refused_why']
    WHEN 'cost_share' THEN ARRAY['person_id', 'decision', 'decided_by', 'decided_at', 'decision_why', 'ledger_entry_id']
    WHEN 'toll_crossing' THEN ARRAY['live']
    WHEN 'statement_import' THEN ARRAY['status', 'why', 'approved_by', 'approved_at', 'ended_by', 'ended_at']
    ELSE ARRAY[]::text[] END;
  a := to_jsonb(OLD) - may; b := to_jsonb(NEW) - may;
  IF a IS DISTINCT FROM b THEN
    RAISE EXCEPTION 'a % row is never edited: enter a second line that undoes it', TG_TABLE_NAME USING ERRCODE = 'P0001';
  END IF;
  IF TG_TABLE_NAME = 'cost_entry' THEN
    IF OLD.approved_by IS NOT NULL AND NEW.approved_by IS DISTINCT FROM OLD.approved_by
       OR OLD.refused_by IS NOT NULL AND NEW.refused_by IS DISTINCT FROM OLD.refused_by THEN
      RAISE EXCEPTION 'this cost was already answered by a second person' USING ERRCODE = 'P0001';
    END IF;
  END IF;
  RETURN NEW;
END $f$;
DROP TRIGGER IF EXISTS cost_entry_keep ON cost_entry;
CREATE TRIGGER cost_entry_keep BEFORE UPDATE OR DELETE ON cost_entry FOR EACH ROW EXECUTE FUNCTION cost_book_keep();
DROP TRIGGER IF EXISTS cost_share_keep ON cost_share;
CREATE TRIGGER cost_share_keep BEFORE UPDATE OR DELETE ON cost_share FOR EACH ROW EXECUTE FUNCTION cost_book_keep();
DROP TRIGGER IF EXISTS toll_crossing_keep ON toll_crossing;
CREATE TRIGGER toll_crossing_keep BEFORE UPDATE OR DELETE ON toll_crossing FOR EACH ROW EXECUTE FUNCTION cost_book_keep();
DROP TRIGGER IF EXISTS statement_import_keep ON statement_import;
CREATE TRIGGER statement_import_keep BEFORE UPDATE OR DELETE ON statement_import FOR EACH ROW EXECUTE FUNCTION cost_book_keep();
DROP TRIGGER IF EXISTS period_lock_event_keep ON period_lock_event;
CREATE TRIGGER period_lock_event_keep BEFORE UPDATE OR DELETE ON period_lock_event FOR EACH ROW EXECUTE FUNCTION cost_book_keep();

-- ── the parts add up to the whole ─────────────────────────────────────────
-- Checked when the transaction ends, so an entry and its parts can be written
-- one after the other. An entry with no part at all is refused too.
CREATE OR REPLACE FUNCTION cost_share_sum() RETURNS trigger LANGUAGE plpgsql AS $f$
DECLARE eid bigint; g numeric; s numeric;
BEGIN
  IF TG_TABLE_NAME = 'cost_share' THEN eid := NEW.entry_id; ELSE eid := NEW.id; END IF;
  SELECT gross INTO g FROM cost_entry WHERE id = eid;
  SELECT sum(amount) INTO s FROM cost_share WHERE entry_id = eid;
  IF s IS DISTINCT FROM g THEN
    RAISE EXCEPTION 'the parts of cost % come to %, and the cost is %', eid, coalesce(s, 0), g USING ERRCODE = 'P0001';
  END IF;
  RETURN NULL;
END $f$;
DROP TRIGGER IF EXISTS cost_share_sum_t ON cost_share;
CREATE CONSTRAINT TRIGGER cost_share_sum_t AFTER INSERT ON cost_share DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION cost_share_sum();
DROP TRIGGER IF EXISTS cost_entry_sum_t ON cost_entry;
CREATE CONSTRAINT TRIGGER cost_entry_sum_t AFTER INSERT ON cost_entry DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION cost_share_sum();
