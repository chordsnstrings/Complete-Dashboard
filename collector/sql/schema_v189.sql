-- WHO IS TOLD WHAT IS STILL TO DO, AND WHETHER THE APP ANSWERS.
-- ────────────────────────────────────────────────────────────────────
-- docs/RUN-PLAN.md, To do. The page itself keeps nothing: every line is worked
-- out from the records it is about, each time it is opened (api/todo_sources.js).
-- What has to be kept is who gets it by e-mail, what was sent, and what the app
-- answered when the collector asked it.
--
-- One row is one address on the list. A change is an end and a new row, so
-- "who got this in March" has an answer. NOBODY is on it until somebody is
-- written down: an empty table sends nothing.
CREATE TABLE IF NOT EXISTS todo_email (
  id        bigserial PRIMARY KEY,
  address   text NOT NULL CHECK (address = lower(btrim(address)) AND length(address) BETWEEN 6 AND 254),
  person    text NOT NULL CHECK (length(btrim(person)) >= 2),
  roles     text[] NOT NULL CHECK (cardinality(roles) BETWEEN 1 AND 14),
  -- 'morning': every working day. 'late': only on a day when something of his is late.
  send_when text NOT NULL CHECK (send_when IN ('morning', 'late')),
  added_by  text NOT NULL,
  added_at  timestamptz NOT NULL DEFAULT now(),
  ended_by  text, ended_at timestamptz, ended_why text,
  CHECK ((ended_at IS NULL) = (ended_by IS NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS todo_email_one ON todo_email (address) WHERE ended_at IS NULL;

CREATE OR REPLACE FUNCTION todo_email_keep() RETURNS trigger LANGUAGE plpgsql AS $f$
DECLARE may text[] := ARRAY['ended_by', 'ended_at', 'ended_why'];
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'a % row is never deleted: take the address off instead', TG_TABLE_NAME USING ERRCODE = 'P0001';
  END IF;
  IF (to_jsonb(OLD) - may) IS DISTINCT FROM (to_jsonb(NEW) - may) THEN
    RAISE EXCEPTION 'a % row is never edited: take the address off and write it down again', TG_TABLE_NAME USING ERRCODE = 'P0001';
  END IF;
  IF OLD.ended_at IS NOT NULL THEN
    RAISE EXCEPTION 'that address was already taken off' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $f$;
DROP TRIGGER IF EXISTS todo_email_keep ON todo_email;
CREATE TRIGGER todo_email_keep BEFORE UPDATE OR DELETE ON todo_email FOR EACH ROW EXECUTE FUNCTION todo_email_keep();

-- What the sender said, one row a day an address. A failed send is tried again
-- the same morning and never a second time once it went. 'nothing': there was
-- nothing to say, so nothing was sent, and that is written down too.
CREATE TABLE IF NOT EXISTS todo_email_send (
  day         date NOT NULL,
  address     text NOT NULL,
  kind        text NOT NULL CHECK (kind IN ('morning', 'test')),
  status      text NOT NULL CHECK (status IN ('sent', 'failed', 'nothing')),
  provider_id text,
  error       text,
  detail      jsonb NOT NULL DEFAULT '{}'::jsonb,
  attempts    int NOT NULL DEFAULT 1,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (day, address, kind)
);

-- WHETHER THE APP ANSWERS (src/app_watch.js). The API watches the collector
-- (api/alerts.js: a source that stops). Nothing watched the API: with it down,
-- the watcher was down with it. The collector asks it every five minutes and
-- keeps the last answer here, in one row.
CREATE TABLE IF NOT EXISTS app_watch (
  one          boolean PRIMARY KEY DEFAULT true CHECK (one),
  asked_at     timestamptz NOT NULL,
  ok           boolean,          -- null: it was not asked, and `said` says why
  said         text NOT NULL,
  http_status  int,
  ms           int,
  fails        int NOT NULL DEFAULT 0,
  failing_since timestamptz,
  last_ok_at   timestamptz,
  -- Who would be told if it stopped now ('push', 'e-mail'), or null with the
  -- reason in tell_why: a watch that can tell nobody must not look like one.
  tell_how     text,
  tell_why     text
);
-- One row for each time it stayed down for three questions in a row, with who
-- was told and how. An outage nobody could be told about says so.
CREATE TABLE IF NOT EXISTS app_outage (
  id         bigserial PRIMARY KEY,
  began_at   timestamptz NOT NULL,
  found_at   timestamptz NOT NULL DEFAULT now(),
  ended_at   timestamptz,
  said       text NOT NULL,
  told_at    timestamptz, told_how text, told_error text,
  back_told_at timestamptz, back_told_how text
);
CREATE UNIQUE INDEX IF NOT EXISTS app_outage_open ON app_outage ((true)) WHERE ended_at IS NULL;
