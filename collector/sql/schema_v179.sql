-- LEAVE, END OF SERVICE, AND THE SALARY BANK FILE.
-- ─────────────────────────────────────────────────────────────────────────
-- docs/MASTER-PLAN.md Stage 10; docs/COMPANY-SYSTEM-PLAN.md phase C8. It
-- extends Stage 5 (sql/schema_v164.sql): the dated leave record is still
-- person_absence, the pay run is still pay_run, and the switch in front of
-- everything that names a driver is still api/pay_gate.js. Nothing here copies
-- a line of them.
--
-- WHAT IS KEPT AND WHAT IS WORKED OUT. Days earned and the amount that has
-- built up are worked out each time they are read (src/pay/service.js). What a
-- person typed, a month recorded in the cost book, a file made for the bank and
-- what the bank answered are appended to and never edited (work_keep below).
--
-- No name, no worker number, no account and no amount of anybody's pay is in
-- this file.

-- ── the law's numbers, dated, each with where it was read ─────────────────
-- Not in the program: the law can change, and the company's adviser has not
-- looked at these yet. The row that stands on a day is the latest one approved
-- that starts on or before it. `starting value` rows were read by the app's
-- builder and need no approval to be shown; the page says they are to be
-- confirmed until work_rule_confirm says who confirmed them.
CREATE TABLE IF NOT EXISTS work_rule (
  id             bigserial PRIMARY KEY,
  code           text NOT NULL CHECK (code IN ('leave_year_days', 'leave_month_days', 'leave_first_months', 'leave_carry_days',
                   'sick_full_days', 'sick_half_days', 'sick_unpaid_days', 'service_first_days', 'service_first_years', 'service_after_days',
                   'service_least_years', 'service_most_years', 'year_days', 'month_days', 'pay_within_days', 'record_from')),
  value          numeric(8,2),
  day            date,
  effective_from date NOT NULL,
  source         text NOT NULL,
  source_url     text,
  read_on        date,
  set_by         text NOT NULL,
  set_at         timestamptz NOT NULL DEFAULT now(),
  approved_by    text,
  approved_at    timestamptz,
  refused_by     text,
  refused_at     timestamptz,
  refused_why    text,
  CHECK ((code = 'record_from') = (day IS NOT NULL)),
  CHECK ((value IS NULL) = (day IS NOT NULL)),
  CHECK (value IS NULL OR value >= 0),
  CHECK (approved_by IS NULL OR refused_by IS NULL),
  CHECK ((refused_by IS NULL) = (refused_why IS NULL)),
  CHECK (approved_by IS NULL OR set_by = 'starting value' OR lower(approved_by) <> lower(set_by))
);
CREATE INDEX IF NOT EXISTS work_rule_idx ON work_rule (code, effective_from DESC, id DESC);
INSERT INTO work_rule (code, value, day, effective_from, source, source_url, read_on, set_by, approved_by, approved_at)
SELECT v.code, v.value, v.day::date, DATE '2022-02-02', v.source, CASE WHEN v.law THEN 'https://www.mohre.gov.ae/assets/download/3bde4984/Federal%20Decree-Law%20No.%2033%20of%202021%20Regarding%20the%20Regulation%20of%20Employment%20Relationship%20and%20its%20amendments_638990571068264034.pdf.aspx' END,
       CASE WHEN v.law THEN DATE '2026-12-25' END, 'starting value', 'starting value', now()
  FROM (VALUES
    ('leave_year_days',     30::numeric, NULL, 'Federal Decree-Law 33 of 2021, Article 29: 30 days of annual leave for each year of service', true),
    ('leave_month_days',     2, NULL, 'Federal Decree-Law 33 of 2021, Article 29: 2 days for each month, for service of more than six months and less than a year', true),
    ('leave_first_months',   6, NULL, 'Federal Decree-Law 33 of 2021, Article 29: nothing before six months of service', true),
    ('leave_carry_days',    15, NULL, 'Cabinet Resolution 1 of 2022, Article 19: not more than half of the annual leave goes over into the next year', true),
    ('sick_full_days',      15, NULL, 'Federal Decree-Law 33 of 2021, Article 31: the first 15 sick days of a year with full pay, after the trial period', true),
    ('sick_half_days',      30, NULL, 'Federal Decree-Law 33 of 2021, Article 31: the next 30 sick days with half pay', true),
    ('sick_unpaid_days',    45, NULL, 'Federal Decree-Law 33 of 2021, Article 31: at most 90 sick days a year, so 45 more without pay', true),
    ('service_first_days',  21, NULL, 'Federal Decree-Law 33 of 2021, Article 51: 21 days of the basic wage for each of the first five years', true),
    ('service_first_years',  5, NULL, 'Federal Decree-Law 33 of 2021, Article 51: the first five years', true),
    ('service_after_days',  30, NULL, 'Federal Decree-Law 33 of 2021, Article 51: 30 days of the basic wage for each year after the first five', true),
    ('service_least_years',  1, NULL, 'Federal Decree-Law 33 of 2021, Article 51: only after one whole year. Parts of a year count after that', true),
    ('service_most_years',   2, NULL, 'Federal Decree-Law 33 of 2021, Article 51: not more than two years of the wage in all', true),
    ('year_days',          365, NULL, 'Federal Decree-Law 33 of 2021, Article 67: a year is 365 days', true),
    ('month_days',          30, NULL, 'Federal Decree-Law 33 of 2021, Article 67: a month is 30 days, so a day of the basic wage is a thirtieth of it', true),
    ('pay_within_days',     14, NULL, 'Federal Decree-Law 33 of 2021, Article 53: everything he is owed is paid within 14 days of his last day', true),
    ('record_from',       NULL, '2026-12-01', 'The first month leave is recorded in this app. Leave taken before it is not here, so the days he had left on a day are typed once', false)
  ) AS v(code, value, day, source, law)
 WHERE NOT EXISTS (SELECT 1 FROM work_rule r WHERE r.code = v.code);

-- "To be confirmed by the company's adviser", and the day he did. It confirms
-- the rules as they stood then: `up_to` is the last rule there was, so a rule
-- changed afterwards asks for him again.
CREATE TABLE IF NOT EXISTS work_rule_confirm (
  id           bigserial PRIMARY KEY,
  up_to        bigint NOT NULL REFERENCES work_rule(id),
  adviser      text NOT NULL,
  confirmed_on date NOT NULL,
  note         text NOT NULL,
  entered_by   text NOT NULL,
  entered_at   timestamptz NOT NULL DEFAULT now()
);

-- ── what his contract says, and where his pay goes ────────────────────────
--   joined         the first day of his contract (from_day)
--   basic_wage     the contract's basic wage a month, from a day. A driver on
--                  the hotel plan has his basic salary in pay_person_term, and
--                  it is not typed twice
--   leave_left     how many days of annual leave he had left at the end of
--                  from_day, for one who joined before leave was recorded here
--   unpaid_before  unpaid days from his joining to from_day, taken before leave
--                  was recorded here
--   worker_no      the number the ministry gave him (labor card)
--   bank_account   his bank's routing code and his account
-- A number of his is kept sealed (api/access/crypto.js), with the last four for
-- a page and a keyed print to see the same one typed for two people. It is
-- never written to a log or into the audit trail.
-- Counts once a second person has approved it. A later row replaces it.
CREATE TABLE IF NOT EXISTS work_fact (
  id           bigserial PRIMARY KEY,
  person_id    bigint NOT NULL REFERENCES driver(id),
  kind         text NOT NULL CHECK (kind IN ('joined', 'basic_wage', 'leave_left', 'unpaid_before', 'worker_no', 'bank_account')),
  from_day     date NOT NULL,
  amount       numeric(12,2) CHECK (amount IS NULL OR amount >= 0 OR kind = 'leave_left'),
  sealed       text,
  last4        text CHECK (last4 IS NULL OR last4 ~ '^[0-9A-Z]{4}$'),
  print        text,
  route_code   text CHECK (route_code IS NULL OR route_code ~ '^[0-9]{9}$'),
  note         text NOT NULL,
  entered_by   text NOT NULL,
  entered_at   timestamptz NOT NULL DEFAULT now(),
  approved_by  text,
  approved_at  timestamptz,
  refused_by   text,
  refused_at   timestamptz,
  refused_why  text,
  CHECK ((kind IN ('basic_wage', 'leave_left', 'unpaid_before')) = (amount IS NOT NULL)),
  CHECK ((kind IN ('worker_no', 'bank_account')) = (sealed IS NOT NULL AND last4 IS NOT NULL AND print IS NOT NULL)),
  CHECK ((kind = 'bank_account') = (route_code IS NOT NULL)),
  CHECK (sealed IS NULL OR sealed LIKE 'a1:%'),
  CHECK (approved_by IS NULL OR refused_by IS NULL),
  CHECK ((refused_by IS NULL) = (refused_why IS NULL)),
  CHECK (approved_by IS NULL OR lower(approved_by) <> lower(entered_by))
);
CREATE INDEX IF NOT EXISTS work_fact_idx ON work_fact (person_id, kind, id DESC);
CREATE INDEX IF NOT EXISTS work_fact_print_idx ON work_fact (print) WHERE print IS NOT NULL;

-- ── end of service: a month of it in the cost book ────────────────────────
-- One row a month, whose total is ONE line of the cost book for the whole
-- company (cost_entry, belongs_to 'office'); the lines a driver are here,
-- behind the pay gate. It stands while that cost stands: undone there, the
-- month can be recorded again.
--   closing   what had built up at the month's last day
--   opening   what the month before it closed with
--   found     what had built up before this month for a driver who was not in
--             the month before: his paper was typed late. It is said on the
--             page and is in no month's cost, because it belongs to none here
--   settled   what was paid to those who left, with what was taken off for
--             money they owed
--   cost      closing + settled − opening − found
CREATE TABLE IF NOT EXISTS service_month (
  id            bigserial PRIMARY KEY,
  month         date NOT NULL CHECK (extract(day FROM month) = 1),
  people        int NOT NULL,
  without       int NOT NULL,
  opening       numeric(14,2) NOT NULL,
  found         numeric(14,2) NOT NULL,
  settled       numeric(14,2) NOT NULL,
  closing       numeric(14,2) NOT NULL,
  cost          numeric(14,2) NOT NULL,
  cost_entry_id bigint REFERENCES cost_entry(id),
  recorded_by   text NOT NULL,
  recorded_at   timestamptz NOT NULL DEFAULT now(),
  -- A month that came to nothing has no line in the cost book to undo, so it is
  -- undone here. Without it such a month stood for ever, and a payment made in
  -- it could never be recorded.
  undone_by     text,
  undone_at     timestamptz,
  undone_why    text,
  CHECK (cost = closing + settled - opening - found),
  CHECK (cost_entry_id IS NOT NULL OR cost = 0),
  CHECK ((undone_by IS NULL) = (undone_why IS NULL)),
  CHECK (undone_by IS NULL OR cost_entry_id IS NULL)
);
CREATE INDEX IF NOT EXISTS service_month_idx ON service_month (month, id DESC);
CREATE TABLE IF NOT EXISTS service_month_person (
  id          bigserial PRIMARY KEY,
  month_id    bigint NOT NULL REFERENCES service_month(id),
  person_id   bigint NOT NULL REFERENCES driver(id),
  service_days int NOT NULL,
  basic_wage  numeric(12,2) NOT NULL,
  opening     numeric(12,2) NOT NULL,
  found       numeric(12,2) NOT NULL,
  settled     numeric(12,2) NOT NULL,
  closing     numeric(12,2) NOT NULL
);
CREATE INDEX IF NOT EXISTS service_month_person_idx ON service_month_person (month_id, person_id);

-- What was paid to a driver who left. It goes against what had built up, so it
-- is not a cost a second time (service_month.settled).
CREATE TABLE IF NOT EXISTS service_payment (
  id             bigserial PRIMARY KEY,
  person_id      bigint NOT NULL REFERENCES driver(id),
  last_day       date NOT NULL,
  service_amount numeric(12,2) NOT NULL CHECK (service_amount >= 0),
  leave_days     numeric(7,2) NOT NULL,
  leave_amount   numeric(12,2) NOT NULL CHECK (leave_amount >= 0),
  taken_off      numeric(12,2) NOT NULL DEFAULT 0 CHECK (taken_off >= 0),
  taken_off_why  text,
  paid           numeric(12,2) NOT NULL CHECK (paid >= 0),
  difference_why text,
  paid_on        date NOT NULL,
  bank_ref       text NOT NULL,
  worked_out     jsonb NOT NULL,
  entered_by     text NOT NULL,
  entered_at     timestamptz NOT NULL DEFAULT now(),
  approved_by    text,
  approved_at    timestamptz,
  refused_by     text,
  refused_at     timestamptz,
  refused_why    text,
  undone_by      text,
  undone_at      timestamptz,
  undone_why     text,
  CHECK (taken_off = 0 OR taken_off_why IS NOT NULL),
  CHECK (paid + taken_off = service_amount + leave_amount OR difference_why IS NOT NULL),
  CHECK (approved_by IS NULL OR refused_by IS NULL),
  CHECK ((refused_by IS NULL) = (refused_why IS NULL)),
  CHECK ((undone_by IS NULL) = (undone_why IS NULL)),
  CHECK (approved_by IS NULL OR lower(approved_by) <> lower(entered_by))
);
-- Not unique: two records found to be one human may each hold one, and an index
-- that refused it would stop the pass that joins them (src/persons.js). The
-- route refuses a second payment for one last day (api/service_routes.js).
CREATE INDEX IF NOT EXISTS service_payment_idx ON service_payment (person_id, last_day);

-- source = 'feed': the app works it out, so the cost form refuses to have it
-- typed as well. `expected_for` company: a month without it can be set aside
-- with a reason. It is asked for only from the first month somebody records
-- (api/service_cost.js): an app that has never been told a joining date cannot
-- say this cost is late.
INSERT INTO cost_category (code, label, line, source, source_note, belongs_to, cadence, expected_for, driver_share, ledger_type, second_person, needs_proof, has_vat, owner, due_day, sort, note) VALUES
  ('end_of_service', 'End of service', 'employment', 'feed', 'worked out from the joining dates, the basic wages and the leave record, and recorded once a month on End of service', '{office}', 'monthly', 'company', 'never', NULL, 'above_limit', false, false, 'Finance', 5, 385, 'What the company comes to owe drivers for the day they leave, one total for the whole company.')
ON CONFLICT (code) DO NOTHING;

-- ── the salary bank file ──────────────────────────────────────────────────
-- The company's own line in it: its number at the ministry and its bank's
-- routing code. The latest approved row stands.
CREATE TABLE IF NOT EXISTS bank_file_company (
  id           bigserial PRIMARY KEY,
  employer_no  text NOT NULL CHECK (employer_no ~ '^[0-9A-Z]{13,35}$'),
  route_code   text NOT NULL CHECK (route_code ~ '^[0-9]{9}$'),
  reference    text CHECK (length(reference) <= 35),
  note         text NOT NULL,
  entered_by   text NOT NULL,
  entered_at   timestamptz NOT NULL DEFAULT now(),
  approved_by  text,
  approved_at  timestamptz,
  refused_by   text,
  refused_at   timestamptz,
  refused_why  text,
  CHECK (approved_by IS NULL OR refused_by IS NULL),
  CHECK ((refused_by IS NULL) = (refused_why IS NULL)),
  CHECK (approved_by IS NULL OR lower(approved_by) <> lower(entered_by))
);
-- Every file made, for ever: who, when, from which run, and for a second one
-- why. The text holds accounts, so it is sealed like them; `sha256` lets a file
-- on somebody's desk be compared with the one that was made.
CREATE TABLE IF NOT EXISTS bank_file (
  id         bigserial PRIMARY KEY,
  run_id     bigint NOT NULL REFERENCES pay_run(id),
  file_no    int NOT NULL CHECK (file_no >= 1),
  company_id bigint NOT NULL REFERENCES bank_file_company(id),
  layout     text NOT NULL,
  who        text NOT NULL CHECK (who IN ('everybody', 'rejected')),
  why        text,
  people     int NOT NULL CHECK (people > 0),
  total      numeric(14,2) NOT NULL CHECK (total > 0),
  sealed     text NOT NULL CHECK (sealed LIKE 'a1:%'),
  sha256     text NOT NULL,
  made_by    text NOT NULL,
  made_at    timestamptz NOT NULL DEFAULT now(),
  CHECK (file_no = 1 OR why IS NOT NULL),
  UNIQUE (run_id, file_no)
);
CREATE TABLE IF NOT EXISTS bank_file_person (
  id            bigserial PRIMARY KEY,
  file_id       bigint NOT NULL REFERENCES bank_file(id),
  run_person_id bigint NOT NULL REFERENCES pay_run_person(id),
  person_id     bigint NOT NULL REFERENCES driver(id),
  fact_ids      bigint[] NOT NULL,
  fixed         numeric(12,2) NOT NULL CHECK (fixed >= 0),
  variable      numeric(12,2) NOT NULL CHECK (variable >= 0),
  unpaid_days   int NOT NULL,
  last4         text NOT NULL,
  UNIQUE (file_id, run_person_id)
);
-- What the bank said about each person in a file. The latest answer stands.
CREATE TABLE IF NOT EXISTS bank_answer (
  id             bigserial PRIMARY KEY,
  file_person_id bigint NOT NULL REFERENCES bank_file_person(id),
  answer         text NOT NULL CHECK (answer IN ('accepted', 'rejected')),
  why            text,
  answered_on    date NOT NULL,
  how            text NOT NULL CHECK (how IN ('typed', 'loaded')),
  entered_by     text NOT NULL,
  entered_at     timestamptz NOT NULL DEFAULT now(),
  CHECK (answer = 'accepted' OR why IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS bank_answer_idx ON bank_answer (file_person_id, id DESC);

-- ── nothing edited, nothing deleted ───────────────────────────────────────
-- Except an answer that was empty, once; and the person, when two records are
-- found to be one human (src/pay/fold.js).
CREATE OR REPLACE FUNCTION work_keep() RETURNS trigger LANGUAGE plpgsql AS $f$
DECLARE a jsonb; b jsonb; may text[]; k text;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'a % row is never deleted: enter a second line that undoes it', TG_TABLE_NAME USING ERRCODE = 'P0001';
  END IF;
  may := CASE
    WHEN TG_TABLE_NAME IN ('work_rule', 'work_fact', 'bank_file_company') THEN ARRAY['approved_by', 'approved_at', 'refused_by', 'refused_at', 'refused_why']
    WHEN TG_TABLE_NAME = 'service_payment' THEN ARRAY['approved_by', 'approved_at', 'refused_by', 'refused_at', 'refused_why', 'undone_by', 'undone_at', 'undone_why']
    WHEN TG_TABLE_NAME = 'service_month' THEN ARRAY['undone_by', 'undone_at', 'undone_why']
    ELSE ARRAY[]::text[] END;
  a := to_jsonb(OLD) - may; b := to_jsonb(NEW) - may;
  IF TG_TABLE_NAME IN ('work_fact', 'service_month_person', 'service_payment', 'bank_file_person') THEN
    a := a - 'person_id'; b := b - 'person_id';
  END IF;
  IF a IS DISTINCT FROM b THEN
    RAISE EXCEPTION 'a % row is never edited: enter a second line that undoes it', TG_TABLE_NAME USING ERRCODE = 'P0001';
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
  FOREACH t IN ARRAY ARRAY['work_rule', 'work_rule_confirm', 'work_fact', 'service_month', 'service_month_person', 'service_payment', 'bank_file_company', 'bank_file', 'bank_file_person', 'bank_answer'] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS %I ON %I', t || '_keep', t);
    EXECUTE format('CREATE TRIGGER %I BEFORE UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION work_keep()', t || '_keep', t);
  END LOOP;
END $do$;
