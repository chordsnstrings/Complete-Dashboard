-- UBER CASH TRIPS, BLOCKED BY HAND (FIX-STATUS CASHSTOP, 2026-12-29).
-- ─────────────────────────────────────────────────────────────────────────
-- The operator, 2026-12-29: "1000 aed total cash trip, it should stop but we
-- don't have access, so let's put a todo list for blocking uber cash trip to the
-- operations when it goes above 1000". Uber documents a cash block for one driver
-- and has not opened it to either of our two apps (invalid_scope, asked again on
-- 2026-12-29), so a person sets it in Uber's own portal and says so here.
--
-- One row is one block: who set it and when, what the driver held at that moment
-- and the limit it was judged by, when somebody last looked in Uber that it is
-- still on, and who allowed cash again. The app cannot read the block back from
-- Uber: a row says what a person did, and the bookings after it say whether it
-- worked (api/cash_stop.js).
--
--   · A driver has one open block at a time.
--   · What was recorded is never edited and never deleted. Pressed by mistake, it
--     is taken back with a reason.
CREATE TABLE IF NOT EXISTS cash_stop (
  id           bigserial PRIMARY KEY,
  person_id    bigint NOT NULL REFERENCES driver(id),
  fleet_id     text,
  platform     text NOT NULL DEFAULT 'uber' CHECK (platform = 'uber'),
  limit_aed    numeric(12,2) NOT NULL CHECK (limit_aed > 0),
  held_aed     numeric(12,2) NOT NULL CHECK (held_aed >= 0),
  blocked_by   text NOT NULL,
  blocked_at   timestamptz NOT NULL DEFAULT now(),
  checked_by   text,
  checked_at   timestamptz,
  allowed_by   text,
  allowed_at   timestamptz,
  undone_by    text,
  undone_at    timestamptz,
  undone_why   text,
  CHECK ((checked_by IS NULL) = (checked_at IS NULL)),
  CHECK ((allowed_by IS NULL) = (allowed_at IS NULL)),
  CHECK ((undone_by IS NULL) = (undone_at IS NULL)),
  CHECK (undone_at IS NULL OR length(btrim(coalesce(undone_why, ''))) >= 3)
);
CREATE UNIQUE INDEX IF NOT EXISTS cash_stop_open_one ON cash_stop (person_id, platform) WHERE allowed_at IS NULL AND undone_at IS NULL;
CREATE INDEX IF NOT EXISTS cash_stop_person_idx ON cash_stop (person_id, id DESC);

CREATE OR REPLACE FUNCTION cash_stop_keep() RETURNS trigger LANGUAGE plpgsql AS $f$
DECLARE a jsonb; b jsonb; may text[] := ARRAY['person_id', 'checked_by', 'checked_at', 'allowed_by', 'allowed_at', 'undone_by', 'undone_at', 'undone_why'];
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'a cash block is never deleted: take it back instead' USING ERRCODE = 'P0001';
  END IF;
  a := to_jsonb(OLD) - may; b := to_jsonb(NEW) - may;
  IF a IS DISTINCT FROM b THEN
    RAISE EXCEPTION 'a cash block is never edited: take it back and record it again' USING ERRCODE = 'P0001';
  END IF;
  /* Over means over: only the person may still change, when two records of one
     driver become one (src/pay/fold.js). */
  IF (OLD.allowed_at IS NOT NULL OR OLD.undone_at IS NOT NULL) AND (to_jsonb(NEW) - 'person_id') IS DISTINCT FROM (to_jsonb(OLD) - 'person_id') THEN
    RAISE EXCEPTION 'that cash block is over already' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $f$;
DROP TRIGGER IF EXISTS cash_stop_keep ON cash_stop;
CREATE TRIGGER cash_stop_keep BEFORE UPDATE OR DELETE ON cash_stop FOR EACH ROW EXECUTE FUNCTION cash_stop_keep();
