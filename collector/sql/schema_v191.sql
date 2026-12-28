-- v191 — getting in: links that are sent, a way back for the Owner, sessions of a phone (ULM go-live, docs/ULM-DESIGN.md §17).
--
-- An invitation was shown once on the Owner's screen and sent by hand (the audit of 2026-12-28). Each sending is a row here:
-- which way, whether it left, and why not. Never the link itself and never the whole address: the person's row holds that.
CREATE TABLE IF NOT EXISTS access_link_send (
  id         bigserial PRIMARY KEY,
  user_id    bigint NOT NULL REFERENCES access_user(id),
  purpose    text NOT NULL CHECK (purpose IN ('invite', 'reset', 'rescue')),
  via        text NOT NULL CHECK (via IN ('email', 'text')),
  status     text NOT NULL CHECK (status IN ('sent', 'failed')),
  detail     text,
  sent_by    bigint REFERENCES access_user(id),
  sent_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS access_link_send_user ON access_link_send (user_id, sent_at DESC);

-- THE EMERGENCY CODE. Printed by an Owner, kept on paper, typed at /signin when an Owner cannot get in: a new password, and
-- two-step set again. Only its scrypt hash is here. The newest row is the only one that counts; it works once.
CREATE TABLE IF NOT EXISTS access_rescue_code (
  id         bigserial PRIMARY KEY,
  code_hash  text NOT NULL,
  made_by    bigint NOT NULL REFERENCES access_user(id),
  made_at    timestamptz NOT NULL DEFAULT now(),
  ended_at   timestamptz,                             -- a newer one was made
  used_at    timestamptz,
  used_by    bigint REFERENCES access_user(id)
);

-- OWNER_RESCUE of the hosting settings: each value once. The value is not kept, only its hash.
CREATE TABLE IF NOT EXISTS access_rescue_boot (
  value_hash text PRIMARY KEY,
  user_id    bigint REFERENCES access_user(id),
  done_at    timestamptz NOT NULL DEFAULT now()
);

-- Is the key that seals the two-step secrets still the one they were sealed with? One known word, sealed. When it no longer
-- opens, SETTINGS_KEY was changed or lost, and every code typed since would be called wrong.
CREATE TABLE IF NOT EXISTS access_key_check (
  id       integer PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  sealed   text NOT NULL,
  made_at  timestamptz NOT NULL DEFAULT now()
);

-- Columns on the access tables (v86). The app's own user made them, so it may alter them; a refusal is reported and passed, as
-- in v122, because this file runs as one query and must not take the tables above with it.
--   access_link.replaced_at     a newer link took its place: used_at was set for that too, and "you have already used this"
--                               was then said to somebody who never had.
--   access_link.rescue          sent by the way back for an Owner: accepting it also turns two-step off until it is set again.
--   access_session.phone        opened on a phone: 30 days since last use (7 for the people who manage), moved on with every use.
--   access_user.record_name     how this person is written into records when the sign-in name is a mobile. Set once, never
--                               changed: two people being different is told by it, so a new name may not make a new person.
--   access_user.totp_next_*     the two-step key that waits for its first code: the same one for 30 minutes.
--   access_user.codes_kept_at   when the person said the recovery codes are kept.
DO $$
BEGIN
  ALTER TABLE access_link    ADD COLUMN IF NOT EXISTS replaced_at timestamptz;
  ALTER TABLE access_link    ADD COLUMN IF NOT EXISTS rescue boolean NOT NULL DEFAULT false;
  ALTER TABLE access_session ADD COLUMN IF NOT EXISTS phone boolean NOT NULL DEFAULT false;
  ALTER TABLE access_user    ADD COLUMN IF NOT EXISTS record_name text;
  ALTER TABLE access_user    ADD COLUMN IF NOT EXISTS totp_next_secret text;
  ALTER TABLE access_user    ADD COLUMN IF NOT EXISTS totp_next_at timestamptz;
  ALTER TABLE access_user    ADD COLUMN IF NOT EXISTS codes_kept_at timestamptz;
EXCEPTION WHEN insufficient_privilege THEN
  RAISE NOTICE 'v191: columns for signing in not added: %', SQLERRM;
END $$;
