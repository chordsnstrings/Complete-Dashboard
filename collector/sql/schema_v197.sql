-- THE CALL AND THE NOTE FOR THE NEXT SHIFT (FIX-STATUS OPSDAY, 2026-12-30).
-- ─────────────────────────────────────────────────────────────────────────
-- The operator, 2026-12-30: "complete step 1 to 3", said of the plan that came
-- out of the audit of Operations' working day. Two things had nowhere to live.
--
-- driver_call: WHAT A CALL TO A DRIVER GAVE. Two people of one shift rang the
-- same late driver, because the first call was in nobody's sight. One row is one
-- call: whom, when, what came of it (one of four answers, pressed) and a few
-- words if there is more. It says what a person heard and decides nothing: a
-- driver who said "sick" is not off the plan and not on leave by this.
--
-- shift_note: WHAT IS LEFT FOR THE NEXT SHIFT. The end of a shift went into a
-- chat. One row is one hand-over between two shifts: the words, and what was
-- still open at that minute, counted by the app and kept as it stood, so the
-- next shift can see what the one before saw.
--
--   · Neither is ever edited or deleted. Pressed by mistake, a call or a note is
--     taken back with a reason.
--   · A note is read once: who read it and when is kept.
CREATE TABLE IF NOT EXISTS driver_call (
  id          bigserial PRIMARY KEY,
  person_id   bigint NOT NULL REFERENCES driver(id),
  result      text NOT NULL CHECK (result IN ('coming', 'no_answer', 'sick', 'day_off')),
  about       text NOT NULL CHECK (about IN ('late', 'target', 'live', 'shift', 'trip', 'car', 'cash', 'other')),
  on_day      date NOT NULL,
  words       text CHECK (words IS NULL OR length(words) BETWEEN 1 AND 300),
  called_by   text NOT NULL,
  called_at   timestamptz NOT NULL DEFAULT now(),
  undone_by   text,
  undone_at   timestamptz,
  undone_why  text,
  CHECK ((undone_by IS NULL) = (undone_at IS NULL)),
  CHECK (undone_at IS NULL OR length(btrim(coalesce(undone_why, ''))) >= 3)
);
CREATE INDEX IF NOT EXISTS driver_call_day_idx ON driver_call (on_day DESC, person_id);
CREATE INDEX IF NOT EXISTS driver_call_person_idx ON driver_call (person_id, id DESC);

CREATE TABLE IF NOT EXISTS shift_note (
  id          bigserial PRIMARY KEY,
  fleet_id    text,
  words       text NOT NULL CHECK (length(btrim(words)) BETWEEN 1 AND 1000),
  still_open  jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(still_open) = 'array'),
  written_by  text NOT NULL,
  written_at  timestamptz NOT NULL DEFAULT now(),
  read_by     text,
  read_at     timestamptz,
  undone_by   text,
  undone_at   timestamptz,
  undone_why  text,
  CHECK ((read_by IS NULL) = (read_at IS NULL)),
  CHECK ((undone_by IS NULL) = (undone_at IS NULL)),
  CHECK (undone_at IS NULL OR length(btrim(coalesce(undone_why, ''))) >= 3)
);
CREATE INDEX IF NOT EXISTS shift_note_when_idx ON shift_note (written_at DESC);

/* One guard for both: `may` are the columns that may still change, and a row
   that was taken back changes no more, but for the person of a call when two
   records of one driver become one (src/pay/fold.js). */
CREATE OR REPLACE FUNCTION shift_desk_keep() RETURNS trigger LANGUAGE plpgsql AS $f$
DECLARE may text[]; what text;
BEGIN
  IF TG_TABLE_NAME = 'driver_call' THEN may := ARRAY['person_id', 'undone_by', 'undone_at', 'undone_why']; what := 'a call';
  ELSE may := ARRAY['read_by', 'read_at', 'undone_by', 'undone_at', 'undone_why']; what := 'a note'; END IF;
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION '% is never deleted: take it back instead', what USING ERRCODE = 'P0001'; END IF;
  IF (to_jsonb(OLD) - may) IS DISTINCT FROM (to_jsonb(NEW) - may) THEN
    RAISE EXCEPTION '% is never edited: take it back and write it again', what USING ERRCODE = 'P0001';
  END IF;
  IF OLD.undone_at IS NOT NULL AND (to_jsonb(NEW) - 'person_id') IS DISTINCT FROM (to_jsonb(OLD) - 'person_id') THEN
    RAISE EXCEPTION '% was taken back already', what USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $f$;
DROP TRIGGER IF EXISTS driver_call_keep ON driver_call;
CREATE TRIGGER driver_call_keep BEFORE UPDATE OR DELETE ON driver_call FOR EACH ROW EXECUTE FUNCTION shift_desk_keep();
DROP TRIGGER IF EXISTS shift_note_keep ON shift_note;
CREATE TRIGGER shift_note_keep BEFORE UPDATE OR DELETE ON shift_note FOR EACH ROW EXECUTE FUNCTION shift_desk_keep();
