-- schema_v169 — accidents and insurance claims, and the car that leaves the
-- day's target while it is off the road (docs/MASTER-PLAN.md Stage 8;
-- docs/GARAGE-PLAN.md rulings 9, 10, 13; COMPANY-SYSTEM-PLAN C6)
-- ---------------------------------------------------------------------------
-- WHY. A garage visit could say "accident", with a fault, a police report and
-- an insurer, and that was all. Nobody could see which claims were still owed,
-- nothing brought the insurer's money back to the car it was for, and a crash
-- that never reached a garage could not be recorded at all.
--
-- ONE FACT, ONE PLACE. The accident holds who drove, the paper, the police
-- report and the insurer. A garage visit joined to it (garage_visit.accident_id)
-- shows the same, because the accident writes them there; the visit no longer
-- takes them by itself. What the repair cost is the visit's own lines, read
-- each time and never typed here. What the insurer paid is a line of the cost
-- book (cost_entry), read each time and never typed here.
--
-- NOTHING IS DELETED. A mistake is voided with who, when and why.

CREATE TABLE IF NOT EXISTS accident (
  id             bigserial PRIMARY KEY,
  fleet_id       text NOT NULL,                  -- text: the one-fleet reader's rule (schema_v124)
  plate          text NOT NULL,
  happened_at    timestamptz NOT NULL,
  place          text,
  person_id      bigint REFERENCES driver(id),   -- who drove; null = not known yet
  no_driver_why  text,                           -- or why nobody was driving (parked)
  fault          text NOT NULL CHECK (fault IN ('at_fault', 'not_at_fault', 'undecided')),
  police_report  text,                           -- the report's number
  what_happened  text,
  recorded_by    text NOT NULL,
  recorded_at    timestamptz NOT NULL DEFAULT now(),
  voided_at      timestamptz,
  voided_by      text,
  void_reason    text,
  CHECK ((voided_at IS NULL) = (void_reason IS NULL)),
  CHECK (person_id IS NULL OR no_driver_why IS NULL)
);
CREATE INDEX IF NOT EXISTS accident_plate_idx ON accident (plate, happened_at DESC);
CREATE INDEX IF NOT EXISTS accident_when_idx ON accident (happened_at DESC);
CREATE INDEX IF NOT EXISTS accident_person_idx ON accident (person_id) WHERE person_id IS NOT NULL;
-- A police report is one accident. Typed again it is the same one.
CREATE UNIQUE INDEX IF NOT EXISTS accident_report_uq ON accident (regexp_replace(lower(police_report), '[^a-z0-9]', '', 'g'))
  WHERE police_report IS NOT NULL AND voided_at IS NULL;

-- A tow and a body shop are two visits of one accident.
ALTER TABLE garage_visit ADD COLUMN IF NOT EXISTS accident_id bigint REFERENCES accident(id);
CREATE INDEX IF NOT EXISTS garage_visit_accident_idx ON garage_visit (accident_id) WHERE accident_id IS NOT NULL;

-- The claim. Each amount is null until it is known. What was received is not
-- here: it is the cost book's lines in accident_money.
CREATE TABLE IF NOT EXISTS accident_claim (
  id           bigserial PRIMARY KEY,
  accident_id  bigint NOT NULL REFERENCES accident(id),
  fleet_id     text NOT NULL,
  insurer      text NOT NULL,
  whose        text NOT NULL CHECK (whose IN ('ours', 'theirs')),  -- whose policy pays
  claim_number text,
  asked        numeric(14,2) CHECK (asked IS NULL OR asked > 0),
  asked_on     date,
  agreed       numeric(14,2) CHECK (agreed IS NULL OR agreed > 0),
  agreed_on    date,
  refused_on   date,
  refused_why  text,
  opened_by    text NOT NULL,
  opened_at    timestamptz NOT NULL DEFAULT now(),
  voided_at    timestamptz,
  voided_by    text,
  void_reason  text,
  CHECK ((asked IS NULL) = (asked_on IS NULL)),
  CHECK ((agreed IS NULL) = (agreed_on IS NULL)),
  CHECK ((refused_on IS NULL) = (refused_why IS NULL)),
  CHECK ((voided_at IS NULL) = (void_reason IS NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS accident_claim_one_uq ON accident_claim (accident_id) WHERE voided_at IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS accident_claim_number_uq ON accident_claim (lower(insurer), lower(claim_number))
  WHERE claim_number IS NOT NULL AND voided_at IS NULL;

-- What a driver is asked to pay, and what was decided. One named person asks,
-- ANOTHER decides. 'charge' writes one line on his account and one line below
-- zero on the car, together; 'company' writes neither. Never automatic.
CREATE TABLE IF NOT EXISTS accident_share (
  id              bigserial PRIMARY KEY,
  accident_id     bigint NOT NULL REFERENCES accident(id),
  fleet_id        text NOT NULL,
  person_id       bigint NOT NULL REFERENCES driver(id),
  amount          numeric(14,2) NOT NULL CHECK (amount > 0),
  why             text NOT NULL,
  asked_by        text NOT NULL,
  asked_at        timestamptz NOT NULL DEFAULT now(),
  decision        text CHECK (decision IN ('charge', 'company')),
  decided_by      text,
  decided_at      timestamptz,
  decision_why    text,
  ledger_entry_id bigint REFERENCES driver_ledger(id),
  given_back_id   bigint REFERENCES driver_ledger(id),
  CHECK ((decision IS NULL) = (decided_by IS NULL)),
  CHECK (decided_by IS NULL OR lower(decided_by) <> lower(asked_by) OR decision = 'company'),
  CHECK (ledger_entry_id IS NULL OR decision = 'charge'),
  CHECK (given_back_id IS NULL OR ledger_entry_id IS NOT NULL)
);
-- One question at a time.
CREATE UNIQUE INDEX IF NOT EXISTS accident_share_open_uq ON accident_share (accident_id) WHERE decision IS NULL;
CREATE INDEX IF NOT EXISTS accident_share_person_idx ON accident_share (person_id);

-- Which lines of the cost book are this accident's money. The amount is the
-- cost book's; undoing it there undoes it here.
CREATE TABLE IF NOT EXISTS accident_money (
  cost_entry_id bigint PRIMARY KEY REFERENCES cost_entry(id),
  accident_id   bigint NOT NULL REFERENCES accident(id),
  fleet_id      text NOT NULL,
  kind          text NOT NULL CHECK (kind IN ('insurer', 'driver')),
  claim_id      bigint REFERENCES accident_claim(id),
  share_id      bigint REFERENCES accident_share(id),
  reference     text,                            -- the transfer or cheque number
  CHECK ((kind = 'insurer') = (claim_id IS NOT NULL)),
  CHECK ((kind = 'driver') = (share_id IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS accident_money_idx ON accident_money (accident_id);

-- Photos and papers: the garage's own store, by sha256 (ruling 16).
CREATE TABLE IF NOT EXISTS accident_attachment (
  accident_id bigint NOT NULL REFERENCES accident(id),
  sha256      text NOT NULL,                     -- no foreign key: the record outlives an expired file
  kind        text NOT NULL CHECK (kind IN ('police_report', 'photo', 'claim', 'other')),
  name        text,
  added_by    text NOT NULL,
  added_at    timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (accident_id, sha256)
);

-- Every change, kept. `was`/`now_is` hold words; `amount_was`/`amount_now` hold
-- money, apart, because more people may read the words than the money.
CREATE TABLE IF NOT EXISTS accident_event (
  id          bigserial PRIMARY KEY,
  accident_id bigint NOT NULL REFERENCES accident(id),
  at          timestamptz NOT NULL DEFAULT now(),
  by_whom     text NOT NULL,
  what        text NOT NULL,
  field       text,
  was         text,
  now_is      text,
  amount_was  numeric(14,2),
  amount_now  numeric(14,2),
  note        text
);
CREATE INDEX IF NOT EXISTS accident_event_idx ON accident_event (accident_id, id);

-- Two types of cost that only an accident writes. `source` 'garage' is what
-- stops them being typed in the cost book as well (api/cost_routes.js).
INSERT INTO cost_category (code, label, line, source, source_note, belongs_to, cadence, expected_for, driver_share, ledger_type, second_person, needs_proof, has_vat, owner, sort, note) VALUES
  ('insurance_received', 'Received from insurers', 'vehicle', 'garage', 'The accident''s claim', '{car}', 'as_it_happens', 'none', 'never', NULL, 'above_limit', true, false, 'Garage', 215, 'Money an insurer paid for a car. It lowers that car''s cost, once.'),
  ('accident_driver_share', 'Paid by drivers for accidents', 'vehicle', 'garage', 'The accident''s decision', '{car}', 'as_it_happens', 'none', 'never', NULL, 'above_limit', false, false, 'Operations', 216, 'What a named person decided a driver pays. It lowers that car''s cost, once.')
ON CONFLICT (code) DO NOTHING;

-- ── which cars a day's target counts ──────────────────────────────────────
-- Ruling 13: a car in a garage or out of service on a day is not one of that
-- day's cars. The rule starts on a day, and that day is written down, so no
-- day judged before it moves. The last row whose day has come is in force.
CREATE TABLE IF NOT EXISTS target_rule (
  id          bigserial PRIMARY KEY,
  rule        text NOT NULL CHECK (rule IN ('off_road')),
  counts_from date NOT NULL,
  applies     boolean NOT NULL DEFAULT true,
  set_by      text NOT NULL,
  set_at      timestamptz NOT NULL DEFAULT now(),
  why         text NOT NULL
);
CREATE INDEX IF NOT EXISTS target_rule_idx ON target_rule (rule, counts_from, id);
INSERT INTO target_rule (rule, counts_from, set_by, why)
SELECT 'off_road', (now() AT TIME ZONE 'Asia/Dubai')::date, 'starting value',
       'The operator, 2026-10-14: cars out of commission are not in the target. It starts on the day the app began to follow it, so no earlier day changes.'
 WHERE NOT EXISTS (SELECT 1 FROM target_rule WHERE rule = 'off_road');
