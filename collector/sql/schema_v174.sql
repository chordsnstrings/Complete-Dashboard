-- THE DRIVER'S OWN PAGE (docs/MASTER-PLAN.md Stage 6;
-- docs/COMPANY-SYSTEM-PLAN.md section 5.12 and phase C4).
-- ─────────────────────────────────────────────────────────────────────────
-- A driver signs in on his phone with a code sent to the number the company
-- holds for him, sees his own pay, and can say that a line is wrong. Nothing
-- here is open until an Owner opens it: no row in driver_page_setting is OFF.
--
-- NO TABLE HERE HOLDS A PHONE NUMBER, A CODE OR AN ADDRESS THAT CAN BE READ.
-- Each is stored as a keyed hash (api/access/crypto.js codeHmac), which is
-- enough to answer "is this the same one" and nothing else. An unknown number
-- typed by a stranger leaves a row too, with no person on it, so that the
-- limits and the answers are the same whether or not the number is known.

-- ── the one setting ───────────────────────────────────────────────────────
-- Append only: the last row stands. `audience` starts at the people listed in
-- driver_page_person, because the plan is about ten drivers first.
CREATE TABLE IF NOT EXISTS driver_page_setting (
  id           bigserial PRIMARY KEY,
  open         boolean NOT NULL,
  audience     text NOT NULL DEFAULT 'listed' CHECK (audience IN ('listed', 'everyone')),
  -- the person whose name a driver is told when he says a line is wrong
  answers_by   text,
  answer_days  int NOT NULL DEFAULT 3 CHECK (answer_days BETWEEN 1 AND 14),
  why          text NOT NULL,
  set_by       text NOT NULL,
  set_at       timestamptz NOT NULL DEFAULT now(),
  CHECK (NOT open OR answers_by IS NOT NULL)
);

-- Who may sign in while the audience is 'listed'. The last row of a person
-- stands, so taking somebody off is a row that says so.
CREATE TABLE IF NOT EXISTS driver_page_person (
  id         bigserial PRIMARY KEY,
  person_id  bigint NOT NULL REFERENCES driver(id),
  allowed    boolean NOT NULL,
  set_by     text NOT NULL,
  set_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS driver_page_person_idx ON driver_page_person (person_id, id DESC);

-- Arabic and Urdu stay hidden until a named person who reads the language has
-- confirmed the words. `words` is what that person read, whole: a word changed
-- afterwards is not one he confirmed, and is shown in English until he does.
CREATE TABLE IF NOT EXISTS driver_page_language (
  id          bigserial PRIMARY KEY,
  lang        text NOT NULL CHECK (lang IN ('ar', 'ur')),
  shown       boolean NOT NULL,
  checked_by  text NOT NULL,
  words       jsonb,
  why         text,
  set_by      text NOT NULL,
  set_at      timestamptz NOT NULL DEFAULT now(),
  CHECK (NOT shown OR words IS NOT NULL)
);

-- ── signing in ────────────────────────────────────────────────────────────
-- One row a code asked for. `held` says why no text was sent, for the office
-- and never for whoever typed the number. Rows are dropped after a week
-- (api/driver_door.js): they are kept only to count.
CREATE TABLE IF NOT EXISTS driver_code (
  id            bigserial PRIMARY KEY,
  number_hash   text NOT NULL,
  address_hash  text,
  code_hash     text NOT NULL,
  person_id     bigint REFERENCES driver(id),
  held          text,
  attempts      int NOT NULL DEFAULT 0,
  created_at    timestamptz NOT NULL DEFAULT now(),
  expires_at    timestamptz NOT NULL,
  used_at       timestamptz
);
CREATE INDEX IF NOT EXISTS driver_code_number_idx ON driver_code (number_hash, id DESC);
CREATE INDEX IF NOT EXISTS driver_code_address_idx ON driver_code (address_hash, created_at DESC);
CREATE INDEX IF NOT EXISTS driver_code_at_idx ON driver_code (created_at);

-- A driver's session. Its own table and its own cookie: it is never a row of
-- access_session, so no code that reads staff sessions can take it for one.
CREATE TABLE IF NOT EXISTS driver_session (
  id            bigserial PRIMARY KEY,
  token_hash    text NOT NULL UNIQUE,
  person_id     bigint NOT NULL REFERENCES driver(id),
  number_hash   text NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now(),
  last_seen_at  timestamptz NOT NULL DEFAULT now(),
  expires_at    timestamptz NOT NULL,
  ended_at      timestamptz,
  ended_why     text
);
CREATE INDEX IF NOT EXISTS driver_session_person_idx ON driver_session (person_id) WHERE ended_at IS NULL;

-- ── "this is wrong" ───────────────────────────────────────────────────────
-- What he saw is kept with the question (the line, the amount and its day), so
-- it can be answered after the figure has moved. The answer is given once. It
-- changes no figure: a correction is a line a named person enters where that
-- money is kept, and the answer says so.
CREATE TABLE IF NOT EXISTS driver_question (
  id           bigserial PRIMARY KEY,
  person_id    bigint NOT NULL REFERENCES driver(id),
  about        text NOT NULL CHECK (about IN ('pay', 'trip', 'charging', 'toll', 'account', 'fine', 'payslip', 'paper')),
  month        date CHECK (month IS NULL OR extract(day FROM month) = 1),
  line_key     text NOT NULL,
  line_label   text NOT NULL,
  line_day     date,
  amount       numeric(12,2),
  reason       text NOT NULL CHECK (reason IN ('amount', 'not_mine', 'missing', 'twice', 'other')),
  note         text NOT NULL,
  lang         text NOT NULL DEFAULT 'en',
  assigned_to  text NOT NULL,
  answer_by    date NOT NULL,
  asked_at     timestamptz NOT NULL DEFAULT now(),
  outcome      text CHECK (outcome IN ('stands', 'will_correct', 'corrected')),
  answer       text,
  answered_by  text,
  answered_at  timestamptz,
  seen_at      timestamptz,
  CHECK ((outcome IS NULL) = (answered_by IS NULL) AND (answer IS NULL) = (answered_by IS NULL) AND (answered_at IS NULL) = (answered_by IS NULL))
);
CREATE INDEX IF NOT EXISTS driver_question_person_idx ON driver_question (person_id, id DESC);
CREATE INDEX IF NOT EXISTS driver_question_open_idx ON driver_question (answer_by) WHERE answered_at IS NULL;

-- A question passed to somebody else. The last row says whose it is now.
CREATE TABLE IF NOT EXISTS driver_question_pass (
  id           bigserial PRIMARY KEY,
  question_id  bigint NOT NULL REFERENCES driver_question(id),
  to_name      text NOT NULL,
  answer_by    date NOT NULL,
  why          text NOT NULL,
  passed_by    text NOT NULL,
  passed_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS driver_question_pass_idx ON driver_question_pass (question_id, id DESC);

-- ── nothing edited, nothing deleted ───────────────────────────────────────
-- Except an answer that was empty, once; when he first saw it; and the person,
-- when two records are found to be one human (src/pay/fold.js).
CREATE OR REPLACE FUNCTION driver_page_keep() RETURNS trigger LANGUAGE plpgsql AS $f$
DECLARE a jsonb; b jsonb; may text[]; k text;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'a % row is never deleted', TG_TABLE_NAME USING ERRCODE = 'P0001';
  END IF;
  may := CASE TG_TABLE_NAME WHEN 'driver_question' THEN ARRAY['outcome', 'answer', 'answered_by', 'answered_at', 'seen_at'] ELSE ARRAY[]::text[] END;
  a := to_jsonb(OLD) - may; b := to_jsonb(NEW) - may;
  IF TG_TABLE_NAME IN ('driver_question', 'driver_page_person') THEN
    a := a - 'person_id'; b := b - 'person_id';
  END IF;
  IF a IS DISTINCT FROM b THEN
    RAISE EXCEPTION 'a % row is never edited', TG_TABLE_NAME USING ERRCODE = 'P0001';
  END IF;
  a := to_jsonb(OLD); b := to_jsonb(NEW);
  FOREACH k IN ARRAY may LOOP
    IF a->>k IS NOT NULL AND a->>k IS DISTINCT FROM b->>k THEN
      RAISE EXCEPTION 'that question was already answered' USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  RETURN NEW;
END $f$;
DO $do$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['driver_page_setting', 'driver_page_person', 'driver_page_language', 'driver_question', 'driver_question_pass'] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS %I ON %I', t || '_keep', t);
    EXECUTE format('CREATE TRIGGER %I BEFORE UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION driver_page_keep()', t || '_keep', t);
  END LOOP;
END $do$;

-- ── the text that carries the code ────────────────────────────────────────
-- Filed like the staff codes: who it went to and whether it left, never the
-- code. Every kind already allowed is kept.
ALTER TABLE sms_outbox DROP CONSTRAINT IF EXISTS sms_outbox_kind_check;
ALTER TABLE sms_outbox ADD CONSTRAINT sms_outbox_kind_check
  CHECK (kind IN ('reset_code', 'phone_code', 'trip_register', 'cash_deposit', 'cash_run',
                  'target_nudge', 'target_run', 'cash_receipt', 'driver_code'));
