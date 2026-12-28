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
