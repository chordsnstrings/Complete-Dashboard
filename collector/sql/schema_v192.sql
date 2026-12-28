-- v192 — going to Required sign-in: the chosen day, the visitors who say they have no account, and a role told to an Owner (ULM go-live, docs/ULM-DESIGN.md §17).
--
-- The day was in nobody's notebook but the Owner's, and nothing on a page told a visitor that it was coming (the audit of
-- 2026-12-28). A day is a row here: what the pages say, who chose it, and what happened when it came. At most one is waiting.
CREATE TABLE IF NOT EXISTS access_switch_plan (
  id            bigserial PRIMARY KEY,
  at            timestamptz NOT NULL,
  message       text,                 -- NULL: the usual sentence, written from the day
  status        text NOT NULL DEFAULT 'planned' CHECK (status IN ('planned', 'done', 'stopped', 'cancelled')),
  why           text,                 -- why it was stopped, in words an Owner reads
  set_by        bigint REFERENCES access_user(id),
  set_at        timestamptz NOT NULL DEFAULT now(),
  decided_at    timestamptz
);
CREATE UNIQUE INDEX IF NOT EXISTS access_switch_plan_one ON access_switch_plan ((true)) WHERE status = 'planned';

-- "I have no account", from somebody who is not signed in. One open row per address: asking again counts, it does not add.
CREATE TABLE IF NOT EXISTS access_account_ask (
  id            bigserial PRIMARY KEY,
  name          text NOT NULL,
  contact       text NOT NULL,        -- an e-mail address or a UAE mobile, as the app writes it
  times         integer NOT NULL DEFAULT 1,
  asked_at      timestamptz NOT NULL DEFAULT now(),
  last_at       timestamptz NOT NULL DEFAULT now(),
  handled_at    timestamptz,
  handled_by    bigint REFERENCES access_user(id),
  handled_how   text CHECK (handled_how IN ('invited', 'dismissed'))
);
CREATE UNIQUE INDEX IF NOT EXISTS access_account_ask_open ON access_account_ask (contact) WHERE handled_at IS NULL;

-- When the Owners were told by e-mail that this role waits for one of them, or was given by one person alone.
-- Inside a guard: a second boot finds the column and takes no lock on a table every request reads.
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = 'access_grant' AND column_name = 'told_at') THEN
    ALTER TABLE access_grant ADD COLUMN IF NOT EXISTS told_at timestamptz;
    -- What was given before this existed is not news.
    UPDATE access_grant SET told_at = now();
  END IF;
END $$;
