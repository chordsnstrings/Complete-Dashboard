-- COMPLAINTS AND LOST PROPERTY (RUN, docs/RUN-PLAN.md, 2026-12-28).
-- ─────────────────────────────────────────────────────────────────────────
-- "A passenger left a phone in the car last night" reached the office on
-- WhatsApp, was asked of a driver on WhatsApp, and nobody could say a week later
-- whether it went back. The same for a hotel that called about a driver. Nothing
-- in the product held either.
--
--   · What was reported is kept as it was reported and is never edited
--     (desk_keep below). What may change is who drove and which car, once that is
--     found, where the item is, who follows it, by when, and how it ended; each
--     change is a line of complaint_step with who made it.
--   · Every complaint has a person who follows it and a day. One without either
--     is one nobody follows, which is how they were lost.
--   · Money given back is written as it was said. It is NOT booked here: the cost
--     book and the platforms hold what was paid.
--   · The passenger's name and phone are passenger details (class PAX): most
--     roles that type them may not read them again.
CREATE TABLE IF NOT EXISTS complaint (
  id                 bigserial PRIMARY KEY,
  kind               text NOT NULL CHECK (kind IN ('driving', 'behavior', 'car', 'price', 'lost_item', 'other')),
  reported_by        text NOT NULL CHECK (reported_by IN ('passenger', 'hotel', 'driver', 'office')),
  channel            text NOT NULL CHECK (channel IN ('phone', 'whatsapp', 'email', 'in_person', 'platform', 'other')),
  reported_at        timestamptz NOT NULL,
  happened_at        timestamptz,
  words              text NOT NULL,
  passenger_name     text,
  passenger_contact  text,
  item               text,
  item_where         text CHECK (item_where IN ('not_known', 'in_car', 'with_driver', 'office', 'given_back', 'not_found')),
  platform           text,
  booking            text,
  plate              text,
  person_id          bigint REFERENCES driver(id),
  fleet_id           text,
  follow_by          text NOT NULL,
  due_on             date NOT NULL,
  entered_by         text NOT NULL,
  entered_at         timestamptz NOT NULL DEFAULT now(),
  outcome            text CHECK (outcome IN ('returned', 'not_found', 'refunded', 'warning', 'not_justified', 'solved')),
  refund_said        numeric(12,2) CHECK (refund_said > 0),
  closed_words       text,
  closed_by          text,
  closed_at          timestamptz,
  undone_by          text,
  undone_at          timestamptz,
  undone_why         text,
  CHECK ((outcome IS NULL) = (closed_at IS NULL)),
  CHECK (refund_said IS NULL OR outcome = 'refunded'),
  CHECK (kind = 'lost_item' OR item IS NULL),
  CHECK (kind <> 'lost_item' OR item IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS complaint_open_idx ON complaint (due_on) WHERE closed_at IS NULL AND undone_at IS NULL;
CREATE INDEX IF NOT EXISTS complaint_person_idx ON complaint (person_id, id DESC) WHERE person_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS complaint_plate_idx ON complaint (plate, id DESC) WHERE plate IS NOT NULL;
CREATE INDEX IF NOT EXISTS complaint_booking_idx ON complaint (platform, booking) WHERE booking IS NOT NULL;

CREATE TABLE IF NOT EXISTS complaint_step (
  id            bigserial PRIMARY KEY,
  complaint_id  bigint NOT NULL REFERENCES complaint(id),
  at            timestamptz NOT NULL DEFAULT now(),
  by            text NOT NULL,
  what          text NOT NULL CHECK (what IN ('recorded', 'note', 'follow', 'due', 'trip', 'item', 'closed', 'opened', 'taken_back')),
  was           text,
  now_is        text,
  words         text
);
CREATE INDEX IF NOT EXISTS complaint_step_idx ON complaint_step (complaint_id, id);

CREATE OR REPLACE FUNCTION desk_keep() RETURNS trigger LANGUAGE plpgsql AS $f$
DECLARE a jsonb; b jsonb; may text[];
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'a % row is never deleted: take it back instead', TG_TABLE_NAME USING ERRCODE = 'P0001';
  END IF;
  may := CASE TG_TABLE_NAME WHEN 'complaint' THEN ARRAY['happened_at', 'item_where', 'platform', 'booking', 'plate', 'person_id', 'fleet_id', 'follow_by', 'due_on',
    'outcome', 'refund_said', 'closed_words', 'closed_by', 'closed_at', 'undone_by', 'undone_at', 'undone_why'] ELSE ARRAY[]::text[] END;
  a := to_jsonb(OLD) - may; b := to_jsonb(NEW) - may;
  IF a IS DISTINCT FROM b THEN
    RAISE EXCEPTION 'what was reported is never edited: add a note, or take it back and enter it again' USING ERRCODE = 'P0001';
  END IF;
  IF (to_jsonb(OLD) ->> 'undone_at') IS NOT NULL AND (to_jsonb(NEW) - 'person_id') IS DISTINCT FROM (to_jsonb(OLD) - 'person_id') THEN
    RAISE EXCEPTION 'that was already taken back' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $f$;
DO $t$ DECLARE x text; BEGIN
  FOREACH x IN ARRAY ARRAY['complaint', 'complaint_step'] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS %I ON %I', x || '_keep', x);
    EXECUTE format('CREATE TRIGGER %I BEFORE UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION desk_keep()', x || '_keep', x);
  END LOOP;
END $t$;
