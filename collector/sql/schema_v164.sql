-- DRIVER PAY BY THE OPERATOR'S RULES, SALIK PER DRIVER, AND TRAFFIC FINES.
-- ─────────────────────────────────────────────────────────────────────────
-- docs/MASTER-PLAN.md Stage 5; docs/COMPANY-SYSTEM-PLAN.md section 5 and 4.3.
--
-- This replaces "pay is recorded here, never calculated", the rule written at
-- the top of api/public/salary.js and in sql/schema_v77.sql and schema_v78.sql
-- (those files cannot be edited, so the new rule is stated here). The operator
-- gave the rules on 2026-12-25. What stays of the old rule is its reason: the
-- page never contradicts payroll, so there are separate figures with separate
-- names. ESTIMATED pay is the rules on the facts so far; CALCULATED pay is the
-- same rules once the month is over; RECORDED pay is the one `salary` line a
-- person approved into the driver account; the DIFFERENCE is always shown.
--
-- One engine works all of them out (src/pay/engine.js). Nothing here adds up.
--
-- WHAT IS KEPT AND WHAT IS WORKED OUT AGAIN. pay_estimate_day, pay_backtest
-- and toll_match are the app's own working and are written over by the next
-- pass. Everything a person typed or decided is appended to and never edited
-- (pay_keep below); a mistake is a second row.
--
-- No amount of anybody's pay, no name and no plate is in this file.

-- ── the rules, each version with its first month ──────────────────────────
-- One row is one whole set of rules (src/pay/rules.js has the shape and checks
-- it). In force for a month: the latest approved row that starts on or before
-- it. Prepared by one person, approved by another. A month that was paid keeps
-- the version it was paid on, because pay_run.version_id names it.
CREATE TABLE IF NOT EXISTS pay_rule_version (
  id              bigserial PRIMARY KEY,
  effective_month date NOT NULL CHECK (extract(day FROM effective_month) = 1),
  rules           jsonb NOT NULL,
  what_changed    text NOT NULL,
  prepared_by     text NOT NULL,
  prepared_at     timestamptz NOT NULL DEFAULT now(),
  approved_by     text,
  approved_at     timestamptz,
  refused_by      text,
  refused_at      timestamptz,
  refused_why     text,
  would_have      jsonb,
  CHECK (approved_by IS NULL OR refused_by IS NULL),
  CHECK ((refused_by IS NULL) = (refused_why IS NULL)),
  CHECK (approved_by IS NULL OR lower(approved_by) <> lower(prepared_by))
);
CREATE INDEX IF NOT EXISTS pay_rule_version_idx ON pay_rule_version (effective_month DESC, id DESC);
-- The operator's rules of 25 December 2026, with the answers MASTER-PLAN 9.2
-- assumes until he says otherwise. From January 2027; December is a trial, so
-- the version starts in December and `first_paid_month` says January.
INSERT INTO pay_rule_version (effective_month, rules, what_changed, prepared_by, approved_by, approved_at)
SELECT DATE '2026-12-01', '{
  "first_paid_month": "2027-01-01",
  "company": {
    "kind": "share_by_band", "applies_to": "whole",
    "bands": [
      {"to": 7000.00, "to_inclusive": true, "pct": 20},
      {"to": 12500.00, "to_inclusive": false, "pct": 25},
      {"to": 15000.00, "to_inclusive": false, "pct": 30},
      {"pct": 35}
    ]
  },
  "charging_per_kwh": 1.26,
  "extra_charging": "when_used",
  "tips": "driver_keeps",
  "hotel_jobs": "count",
  "part_month": "not_decided",
  "hotel": {"basic_salary": null},
  "tolls_no_refund": "company",
  "payday": {"first": 1, "rest": 5}
}'::jsonb, 'The first rules, as given on 25 December 2026. December is a trial month.', 'the plan of 25 December 2026', 'the operator', now()
 WHERE NOT EXISTS (SELECT 1 FROM pay_rule_version);

-- ── what the law allows to come off a wage ────────────────────────────────
-- Kept apart from the rules, dated, with where it was read. A run that would
-- take more is stopped and names the limit; nothing is trimmed by the app.
CREATE TABLE IF NOT EXISTS pay_limit (
  id             bigserial PRIMARY KEY,
  code           text NOT NULL CHECK (code IN ('all_deductions', 'damage_days')),
  value          numeric(8,2) NOT NULL CHECK (value > 0),
  effective_from date NOT NULL,
  source         text NOT NULL,
  set_by         text NOT NULL,
  set_at         timestamptz NOT NULL DEFAULT now()
);
INSERT INTO pay_limit (code, value, effective_from, source, set_by)
SELECT v.code, v.value, DATE '2026-01-01', v.source, 'starting value'
  FROM (VALUES
    ('all_deductions', 50::numeric, 'UAE labor law, read in an unofficial translation on 25 December 2026: never more than 50% of the wage. Not checked by a lawyer.'),
    ('damage_days', 5::numeric, 'UAE labor law, read in an unofficial translation on 25 December 2026: damage, at most 5 days of the wage in a month. Not checked by a lawyer.')) AS v(code, value, source)
 WHERE NOT EXISTS (SELECT 1 FROM pay_limit l WHERE l.code = v.code);

-- ── what is agreed with one driver ────────────────────────────────────────
--   basic_salary       a hotel driver's own amount a month, where it is not
--                      the amount in the rules
--   advance_a_month    how much of what he was advanced comes off each month's
--                      pay. Nothing is taken without one: the law asks for his
--                      written consent, and `note` says where it is
-- Counts once a second person has approved it. A later row replaces it.
CREATE TABLE IF NOT EXISTS pay_person_term (
  id           bigserial PRIMARY KEY,
  person_id    bigint NOT NULL REFERENCES driver(id),
  kind         text NOT NULL CHECK (kind IN ('basic_salary', 'advance_a_month')),
  amount       numeric(12,2) NOT NULL CHECK (amount >= 0),
  from_month   date NOT NULL CHECK (extract(day FROM from_month) = 1),
  note         text NOT NULL,
  entered_by   text NOT NULL,
  entered_at   timestamptz NOT NULL DEFAULT now(),
  approved_by  text,
  approved_at  timestamptz,
  refused_by   text,
  refused_at   timestamptz,
  refused_why  text,
  CHECK (approved_by IS NULL OR refused_by IS NULL),
  CHECK (approved_by IS NULL OR lower(approved_by) <> lower(entered_by))
);
CREATE INDEX IF NOT EXISTS pay_person_term_idx ON pay_person_term (person_id, kind, from_month DESC, id DESC);

-- ── leave and absence ─────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS person_absence (
  id          bigserial PRIMARY KEY,
  person_id   bigint NOT NULL REFERENCES driver(id),
  kind        text NOT NULL CHECK (kind IN ('annual_leave', 'sick', 'unpaid_leave', 'absent', 'other')),
  from_day    date NOT NULL,
  to_day      date NOT NULL,
  note        text,
  entered_by  text NOT NULL,
  entered_at  timestamptz NOT NULL DEFAULT now(),
  undone_by   text,
  undone_at   timestamptz,
  undone_why  text,
  CHECK (to_day >= from_day),
  CHECK (kind <> 'other' OR note IS NOT NULL),
  CHECK ((undone_by IS NULL) = (undone_why IS NULL))
);
CREATE INDEX IF NOT EXISTS person_absence_idx ON person_absence (person_id, from_day) WHERE undone_at IS NULL;

-- ── the daily estimate ────────────────────────────────────────────────────
-- One row a person, a month and a day it was worked out, with its lines, so
-- "what changed since yesterday" can be answered. The last pass of a day
-- stands for the day; the days before are kept.
CREATE TABLE IF NOT EXISTS pay_estimate_day (
  person_id    bigint NOT NULL REFERENCES driver(id),
  month        date NOT NULL CHECK (extract(day FROM month) = 1),
  day          date NOT NULL,
  worked_at    timestamptz NOT NULL DEFAULT now(),
  version_id   bigint REFERENCES pay_rule_version(id),
  name         text,
  fleet_id     text,
  plan         text NOT NULL CHECK (plan IN ('company', 'hotel', 'investor', 'none')),
  base         numeric(12,2),
  pct          numeric(5,2),
  pay          numeric(12,2),
  pay_low      numeric(12,2),
  pay_usual    numeric(12,2),
  pay_high     numeric(12,2),
  result       jsonb NOT NULL,
  PRIMARY KEY (person_id, month, day)
);
CREATE INDEX IF NOT EXISTS pay_estimate_day_idx ON pay_estimate_day (month, day);
CREATE TABLE IF NOT EXISTS pay_estimate_pass (
  month      date NOT NULL CHECK (extract(day FROM month) = 1),
  day        date NOT NULL,
  worked_at  timestamptz NOT NULL DEFAULT now(),
  people     int NOT NULL,
  company    jsonb NOT NULL,
  PRIMARY KEY (month, day)
);
-- How often the month-end range was right, counted on finished months. Whole
-- company only: no person is in it.
CREATE TABLE IF NOT EXISTS pay_backtest (
  month     date NOT NULL CHECK (extract(day FROM month) = 1),
  on_day    int NOT NULL CHECK (on_day BETWEEN 1 AND 31),
  run_at    timestamptz NOT NULL DEFAULT now(),
  drivers   int NOT NULL,
  in_range  int NOT NULL,
  right_pct int NOT NULL,
  typical_error_pct numeric(6,2),
  bias_pct  numeric(6,2),
  PRIMARY KEY (month, on_day)
);

-- ── the pay run ───────────────────────────────────────────────────────────
-- Worked out by the app, looked at, approved by a second person. A month can
-- have more than one: what is final on the 1st, the rest on the 5th.
CREATE TABLE IF NOT EXISTS pay_run (
  id           bigserial PRIMARY KEY,
  month        date NOT NULL CHECK (extract(day FROM month) = 1),
  version_id   bigint NOT NULL REFERENCES pay_rule_version(id),
  prepared_by  text NOT NULL,
  prepared_at  timestamptz NOT NULL DEFAULT now(),
  approved_by  text,
  approved_at  timestamptz,
  dropped_by   text,
  dropped_at   timestamptz,
  dropped_why  text,
  CHECK (approved_by IS NULL OR lower(approved_by) <> lower(prepared_by)),
  CHECK (approved_by IS NULL OR dropped_by IS NULL),
  CHECK ((dropped_by IS NULL) = (dropped_why IS NULL))
);
-- One run of a month waits at a time.
CREATE UNIQUE INDEX IF NOT EXISTS pay_run_waiting_uq ON pay_run (month) WHERE approved_by IS NULL AND dropped_by IS NULL;
CREATE TABLE IF NOT EXISTS pay_run_person (
  id              bigserial PRIMARY KEY,
  run_id          bigint NOT NULL REFERENCES pay_run(id),
  person_id       bigint NOT NULL REFERENCES driver(id),
  name            text NOT NULL,
  fleet_id        text,
  plan            text NOT NULL,
  state           text NOT NULL CHECK (state IN ('ready', 'waiting', 'stopped')),
  base            numeric(12,2),
  pct             numeric(5,2),
  pay             numeric(12,2),
  tolls           numeric(12,2) NOT NULL DEFAULT 0,
  toll_carry_out  numeric(12,2) NOT NULL DEFAULT 0,
  deductions      numeric(12,2) NOT NULL DEFAULT 0,
  advance         numeric(12,2) NOT NULL DEFAULT 0,
  transfer        numeric(12,2),
  result          jsonb NOT NULL,
  -- a named person's answer to a run that a limit stopped
  take            numeric(12,2),
  left_out        boolean NOT NULL DEFAULT false,
  decided_by      text,
  decided_at      timestamptz,
  decided_why     text,
  -- his one salary line, written when the run is approved. The other lines of
  -- the same payslip carry the same source_ref, pay_run:<run>:<this row>
  salary_entry_id bigint REFERENCES driver_ledger(id),
  -- what reached him
  paid_entry_id   bigint REFERENCES driver_ledger(id),
  paid_amount     numeric(12,2),
  paid_on         date,
  paid_ref        text,
  paid_by         text,
  difference_why  text
);
CREATE INDEX IF NOT EXISTS pay_run_person_idx ON pay_run_person (run_id);
CREATE INDEX IF NOT EXISTS pay_run_person_who_idx ON pay_run_person (person_id, run_id);
-- Which deduction a run took, and how much of it, so one fine is not taken
-- twice and what was left comes off a later month.
CREATE TABLE IF NOT EXISTS pay_run_take (
  id              bigserial PRIMARY KEY,
  run_person_id   bigint NOT NULL REFERENCES pay_run_person(id),
  ledger_entry_id bigint NOT NULL REFERENCES driver_ledger(id),
  amount          numeric(12,2) NOT NULL CHECK (amount > 0),
  UNIQUE (run_person_id, ledger_entry_id)
);
CREATE INDEX IF NOT EXISTS pay_run_take_entry_idx ON pay_run_take (ledger_entry_id);

-- Two kinds of line only a pay run writes (`active = false` keeps them out of
-- every form). What comes off a driver's pay leaves the deductions he owes and
-- stays with the company, so both sides of it are written: without them a fine
-- already taken from his pay would go on being owed on Advances & deductions.
INSERT INTO ledger_type (code, book, label, direction, needs_proof, active, sort, note) VALUES
  ('deduction_taken', 'deduction', 'Taken from his pay', -1, false, false, 420,
   'Tolls, fines or damage that came off his pay in an approved pay run, so he no longer owes them. Written only by the pay run.'),
  ('kept_from_pay',   'pay',       'Kept back from his pay', 1, false, false, 421,
   'The part of his pay the company kept for tolls, deductions and advances in an approved pay run. Written only by the pay run.')
ON CONFLICT (code) DO UPDATE SET label = EXCLUDED.label, needs_proof = EXCLUDED.needs_proof, active = EXCLUDED.active, sort = EXCLUDED.sort, note = EXCLUDED.note;

-- ── who had the car at a crossing ─────────────────────────────────────────
-- The app's own answer, by the steps of COMPANY-SYSTEM-PLAN 4.3, worked out
-- again while no person has decided and no run has charged it. `step` 0 is a
-- signed handover; 1 a booking running at that minute; 2 the same driver
-- before and after; 3 the only driver that day; 4 two or more; 5 nobody.
CREATE TABLE IF NOT EXISTS toll_match (
  crossing_id   bigint PRIMARY KEY REFERENCES toll_crossing(id),
  fleet_id      text,
  person_id     bigint REFERENCES driver(id),
  step          int NOT NULL CHECK (step BETWEEN 0 AND 5),
  strength      text NOT NULL CHECK (strength IN ('strong', 'suggested', 'choose', 'nobody')),
  platform      text,
  booking_id    text,
  no_refund     boolean NOT NULL DEFAULT false,
  how           text NOT NULL,
  candidates    jsonb NOT NULL DEFAULT '[]'::jsonb,
  matched_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS toll_match_person_idx ON toll_match (person_id) WHERE person_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS toll_match_open_idx ON toll_match (strength) WHERE strength <> 'strong';
-- A named person's answer. The latest one about a crossing stands.
CREATE TABLE IF NOT EXISTS toll_decision (
  id           bigserial PRIMARY KEY,
  crossing_id  bigint NOT NULL REFERENCES toll_crossing(id),
  bearer       text NOT NULL CHECK (bearer IN ('driver', 'company')),
  person_id    bigint REFERENCES driver(id),
  why          text NOT NULL,
  decided_by   text NOT NULL,
  decided_at   timestamptz NOT NULL DEFAULT now(),
  CHECK ((bearer = 'driver') = (person_id IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS toll_decision_idx ON toll_decision (crossing_id, id DESC);
-- Whose each crossing in use is, in one place: the person's decision, or a
-- strong match, or nobody. A crossing during a booking on a platform that
-- states no toll refund stays with the company unless the rules say otherwise
-- (api/salik_sql.js reads the rule).
CREATE OR REPLACE VIEW toll_whose AS
  SELECT c.id AS crossing_id, c.import_id, c.fleet_id, c.crossed_at, c.crossed_day, c.gate, c.plate, c.amount,
         m.step, m.strength, m.how, m.candidates, m.platform, m.no_refund,
         d.id AS decision_id, d.bearer AS decided_bearer, d.decided_by, d.why AS decided_why, d.decided_at,
         CASE WHEN d.id IS NOT NULL THEN d.person_id WHEN m.strength = 'strong' THEN m.person_id END AS person_id,
         CASE WHEN d.id IS NOT NULL THEN 'decided' WHEN m.strength = 'strong' THEN 'found'
              WHEN m.crossing_id IS NULL THEN 'not_looked' WHEN m.strength = 'nobody' THEN 'nobody' ELSE 'doubtful' END AS state
    FROM toll_crossing c
    JOIN statement_import i ON i.id = c.import_id AND i.status = 'ok'
    LEFT JOIN toll_match m ON m.crossing_id = c.id
    LEFT JOIN LATERAL (SELECT * FROM toll_decision x WHERE x.crossing_id = c.id ORDER BY x.id DESC LIMIT 1) d ON true
   WHERE c.live;

-- ── a traffic fine ────────────────────────────────────────────────────────
-- The notice as it came, and the driver who had the car at that minute. It is
-- a cost once a named person has decided who pays: then one line in the cost
-- book, and, where the driver pays, one line on his account.
CREATE TABLE IF NOT EXISTS fine_notice (
  id             bigserial PRIMARY KEY,
  authority      text NOT NULL,
  number         text NOT NULL,
  fleet_id       text NOT NULL,
  plate          text NOT NULL,
  at             timestamptz NOT NULL,
  reason         text NOT NULL,
  amount         numeric(12,2) NOT NULL CHECK (amount > 0),
  pay_before     date,
  receipt_sha    text,
  no_proof_why   text,
  person_id      bigint REFERENCES driver(id),
  step           int NOT NULL CHECK (step BETWEEN 0 AND 5),
  strength       text NOT NULL CHECK (strength IN ('strong', 'suggested', 'choose', 'nobody')),
  how            text NOT NULL,
  person_why     text,
  entered_by     text NOT NULL,
  entered_ip     inet,
  entered_at     timestamptz NOT NULL DEFAULT now(),
  decision       text CHECK (decision IN ('driver', 'company')),
  decided_by     text,
  decided_at     timestamptz,
  decision_why   text,
  cost_entry_id  bigint REFERENCES cost_entry(id),
  withdrawn_by   text,
  withdrawn_at   timestamptz,
  withdrawn_why  text,
  CHECK ((decision IS NULL) = (decided_by IS NULL)),
  CHECK (decision IS DISTINCT FROM 'driver' OR (person_id IS NOT NULL AND lower(decided_by) <> lower(entered_by))),
  CHECK ((withdrawn_by IS NULL) = (withdrawn_why IS NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS fine_notice_uq ON fine_notice
  (lower(authority), regexp_replace(lower(number), '[^a-z0-9]', '', 'g')) WHERE withdrawn_at IS NULL;
CREATE INDEX IF NOT EXISTS fine_notice_open_idx ON fine_notice (fleet_id, at) WHERE decision IS NULL AND withdrawn_at IS NULL;
CREATE INDEX IF NOT EXISTS fine_notice_person_idx ON fine_notice (person_id) WHERE person_id IS NOT NULL;

-- ── "show pay by driver" ──────────────────────────────────────────────────
-- Off until an Owner turns it on or signing in is enforced (api/pay_gate.js).
-- Append only: the last row stands. No row is off.
CREATE TABLE IF NOT EXISTS pay_switch (
  id      bigserial PRIMARY KEY,
  shown   boolean NOT NULL,
  why     text NOT NULL,
  set_by  text NOT NULL,
  set_at  timestamptz NOT NULL DEFAULT now()
);

-- ── nothing edited, nothing deleted ───────────────────────────────────────
-- Except an answer that was empty, once; and the person, when two records are
-- found to be one human (src/pay/fold.js).
CREATE OR REPLACE FUNCTION pay_keep() RETURNS trigger LANGUAGE plpgsql AS $f$
DECLARE a jsonb; b jsonb; may text[]; k text;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'a % row is never deleted: enter a second line that undoes it', TG_TABLE_NAME USING ERRCODE = 'P0001';
  END IF;
  may := CASE TG_TABLE_NAME
    WHEN 'pay_rule_version' THEN ARRAY['approved_by', 'approved_at', 'refused_by', 'refused_at', 'refused_why']
    WHEN 'pay_person_term' THEN ARRAY['approved_by', 'approved_at', 'refused_by', 'refused_at', 'refused_why']
    WHEN 'person_absence' THEN ARRAY['undone_by', 'undone_at', 'undone_why']
    WHEN 'pay_run' THEN ARRAY['approved_by', 'approved_at', 'dropped_by', 'dropped_at', 'dropped_why']
    WHEN 'pay_run_person' THEN ARRAY['salary_entry_id', 'paid_entry_id', 'paid_amount', 'paid_on', 'paid_ref', 'paid_by', 'difference_why']
    WHEN 'fine_notice' THEN ARRAY['decision', 'decided_by', 'decided_at', 'decision_why', 'cost_entry_id', 'withdrawn_by', 'withdrawn_at', 'withdrawn_why']
    ELSE ARRAY[]::text[] END;
  a := to_jsonb(OLD) - may; b := to_jsonb(NEW) - may;
  -- one human's two records becoming one moves the row to the record that stays
  IF TG_TABLE_NAME IN ('pay_person_term', 'person_absence', 'pay_run_person', 'fine_notice', 'toll_decision') THEN
    a := a - 'person_id'; b := b - 'person_id';
  END IF;
  -- a run that waits can be answered again by a named person
  IF TG_TABLE_NAME = 'pay_run_person' AND to_jsonb(OLD)->>'salary_entry_id' IS NULL THEN
    a := a - ARRAY['take', 'left_out', 'decided_by', 'decided_at', 'decided_why', 'state', 'tolls', 'deductions', 'advance', 'transfer', 'result'];
    b := b - ARRAY['take', 'left_out', 'decided_by', 'decided_at', 'decided_why', 'state', 'tolls', 'deductions', 'advance', 'transfer', 'result'];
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
  FOREACH t IN ARRAY ARRAY['pay_rule_version', 'pay_limit', 'pay_person_term', 'person_absence', 'pay_run', 'pay_run_person', 'pay_run_take', 'toll_decision', 'fine_notice', 'pay_switch'] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS %I ON %I', t || '_keep', t);
    EXECUTE format('CREATE TRIGGER %I BEFORE UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION pay_keep()', t || '_keep', t);
  END LOOP;
END $do$;
