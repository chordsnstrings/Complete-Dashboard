-- v193 — the Access pages, made ready for the day sign-in is required
-- (docs/ULM-DESIGN.md §17, decisions 8, 11, 13). Additive only, safe to run twice.
--
-- 1. A REVIEW ENDS NOTHING BY ITSELF. Until now a line nobody decided ended 14 days
--    after its review closed, by the hourly sweep: with one busy Owner that was the
--    whole company losing its access on one morning. A late line now stays, is shown as
--    late, and an Owner ends it. The end dates already written are taken away here, so
--    no line that carries one can end by surprise (the code ignores them as well).
UPDATE access_review_item  SET expires_at = NULL WHERE state = 'unattested' AND expires_at IS NOT NULL;
UPDATE access_review_cycle SET expires_at = NULL WHERE expires_at IS NOT NULL;

-- The e-mails to the Owners: one when a review opens, one three days before it closes.
-- One row per review, occasion and Owner, so an hourly job sends each once.
CREATE TABLE IF NOT EXISTS access_review_notice (
  cycle_id    bigint NOT NULL REFERENCES access_review_cycle(id) ON DELETE CASCADE,
  what        text NOT NULL CHECK (what IN ('opened', 'closing')),
  user_id     bigint NOT NULL,
  status      text NOT NULL CHECK (status IN ('sent', 'failed')),
  error       text,
  tries       integer NOT NULL DEFAULT 1,
  updated_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (cycle_id, what, user_id)
);

-- 2. THE E-MAIL LISTS. Three of the four morning and monthly e-mails read their
--    addresses from a hosting setting, so a person who left kept getting drivers' names,
--    mobiles and cash until somebody edited the hosting page. One row per list and
--    address, filled once from that setting (src/email_lists.js); a removal stays as a
--    row, so an emptied list is never taken for one that was never filled. The daily
--    report keeps its own table of the same shape (report_recipient, v91).
CREATE TABLE IF NOT EXISTS email_list_member (
  id          bigserial PRIMARY KEY,
  list        text NOT NULL CHECK (list IN ('cash', 'low_trips', 'monthly')),
  email       text NOT NULL,
  added_by    text NOT NULL,
  added_at    timestamptz NOT NULL DEFAULT now(),
  removed_by  text,
  removed_at  timestamptz
);
CREATE UNIQUE INDEX IF NOT EXISTS email_list_member_live
  ON email_list_member (list, lower(email)) WHERE removed_at IS NULL;

-- 3. A CHECKING TOOL is a device row beside the wall screens: the Auditor role, reading
--    only, with an end date. And a preview can be of one fleet. Both are columns on access
--    tables, so each is guarded as v122 does: a refused ALTER leaves the rest standing.
DO $$ BEGIN
  ALTER TABLE access_device ADD COLUMN IF NOT EXISTS kind text NOT NULL DEFAULT 'screen';
  ALTER TABLE access_device ADD COLUMN IF NOT EXISTS expires_at timestamptz;
EXCEPTION WHEN insufficient_privilege THEN
  RAISE NOTICE 'access_device not changed: %', SQLERRM;
END $$;
DO $$ BEGIN
  ALTER TABLE access_session ADD COLUMN IF NOT EXISTS view_as_fleet text;
EXCEPTION WHEN insufficient_privilege THEN
  RAISE NOTICE 'access_session not changed: %', SQLERRM;
END $$;

-- 4. A PLACE IN A TEAM THAT GIVES A SENSITIVE ROLE WAITS like the role itself
--    (docs/ULM-DESIGN.md §6.4). Giving somebody Finance manager needed a second Owner;
--    putting them in a team that holds Finance manager took one press of one person.
--    `status`: pending (another Owner must say yes), waiting (the only Owner: it starts at
--    effective_at), done, declined.
CREATE TABLE IF NOT EXISTS access_team_join (
  id            bigserial PRIMARY KEY,
  team_id       bigint NOT NULL REFERENCES access_team(id) ON DELETE CASCADE,
  user_id       bigint NOT NULL REFERENCES access_user(id) ON DELETE CASCADE,
  asked_by      bigint,
  asked_at      timestamptz NOT NULL DEFAULT now(),
  effective_at  timestamptz,
  status        text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'waiting', 'done', 'declined')),
  decided_by    bigint,
  decided_at    timestamptz
);
CREATE UNIQUE INDEX IF NOT EXISTS access_team_join_open
  ON access_team_join (team_id, user_id) WHERE status IN ('pending', 'waiting');

-- 5. "ASK FOR ACCESS" names everything the page left out, not only one thing.
DO $$ BEGIN
  ALTER TABLE access_request ADD COLUMN IF NOT EXISTS classes text[];
EXCEPTION WHEN insufficient_privilege THEN
  RAISE NOTICE 'access_request not changed: %', SQLERRM;
END $$;
