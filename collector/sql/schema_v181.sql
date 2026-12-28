-- PEOPLE AS RECORDS OF OUR OWN, BEFORE AND BESIDE THE PLATFORMS.
-- ─────────────────────────────────────────────────────────────────────────
-- RUN (docs/RUN-PLAN.md), 2026-12-28. Tried as each role on a practice copy, no
-- address of the product created a driver: a person existed once a platform
-- filed an account, and somebody hired today had no category, no contract and no
-- number to text until the first trip. The rest of what is here follows from
-- that: the mobile number and the fleet were read off the accounts and could not
-- be typed, one contract fact was typed and approved at a time (about 2,800 of
-- them for the drivers there are), and an account joined to the wrong person
-- could not be taken off again (driver_platform_id.detached_at existed and
-- nothing wrote it).
--
-- Every table here is appended to. A row is answered or ended once, never
-- edited, never deleted (people_keep below); the one thing that may move is
-- whose row it is, when two records turn out to be one human (src/pay/fold.js).
-- No name, phone, account or amount of anybody is in this file.

-- ── a driver somebody typed ───────────────────────────────────────────────
-- The person himself is a `driver` row like everybody else's. This says who
-- typed it and from where, so the page can list those still waiting for their
-- first account.
CREATE TABLE IF NOT EXISTS driver_added (
  id         bigserial PRIMARY KEY,
  person_id  bigint NOT NULL REFERENCES driver(id),
  how        text NOT NULL CHECK (how IN ('form', 'sheet', 'account')),
  sheet_id   bigint,
  note       text,
  entered_by text NOT NULL,
  entered_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS driver_added_person_idx ON driver_added (person_id);

-- An account id a person was told to expect ("his Uber id will be ..."). The
-- first time the platform files it, src/persons.js joins it to this record.
CREATE TABLE IF NOT EXISTS driver_expected_account (
  id          bigserial PRIMARY KEY,
  person_id   bigint NOT NULL REFERENCES driver(id),
  platform    text NOT NULL CHECK (platform IN ('uber', 'bolt', 'yango', 'hotel')),
  external_id text NOT NULL,
  entered_by  text NOT NULL,
  entered_at  timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS driver_expected_account_one ON driver_expected_account (platform, lower(external_id));

-- ── the mobile number HR sets ─────────────────────────────────────────────
-- Used before the platforms' and before the HR export's (src/driver_sms.js
-- loadPhoneBook, the one place every text and the driver's sign-in code ask).
-- One stands for a person at a time, and a number stands for one person. A new
-- one ends the one before it, so the history is the table.
--   shared_ok  another record files this number too, and the person who typed it
--              said it is this driver's all the same
CREATE TABLE IF NOT EXISTS driver_phone (
  id         bigserial PRIMARY KEY,
  person_id  bigint NOT NULL REFERENCES driver(id),
  phone      text NOT NULL CHECK (phone ~ '^9715[024568][0-9]{7}$'),
  shared_ok  boolean NOT NULL DEFAULT false,
  note       text NOT NULL,
  sheet_id   bigint,
  entered_by text NOT NULL,
  entered_at timestamptz NOT NULL DEFAULT now(),
  ended_by   text,
  ended_at   timestamptz,
  ended_why  text,
  CHECK ((ended_at IS NULL) = (ended_by IS NULL)),
  CHECK ((ended_at IS NULL) = (ended_why IS NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS driver_phone_one_person ON driver_phone (person_id) WHERE ended_at IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS driver_phone_one_number ON driver_phone (phone) WHERE ended_at IS NULL;

-- ── the fleet he works for, from a day ────────────────────────────────────
-- Contracts, Leave, End of service and Driver category read the row in force on
-- the day they ask about (src/pay/work.js); with none, the fleet his accounts
-- point at, as before. driver.fleet_id stays as it is: it has no date and was
-- empty on every record (measured 2026-12-28: 317 of 317).
CREATE TABLE IF NOT EXISTS driver_fleet (
  id         bigserial PRIMARY KEY,
  person_id  bigint NOT NULL REFERENCES driver(id),
  fleet_id   text NOT NULL REFERENCES fleet(id),
  from_day   date NOT NULL,
  note       text NOT NULL,
  sheet_id   bigint,
  entered_by text NOT NULL,
  entered_at timestamptz NOT NULL DEFAULT now(),
  undone_by  text,
  undone_at  timestamptz,
  undone_why text,
  CHECK ((undone_at IS NULL) = (undone_by IS NULL)),
  CHECK ((undone_at IS NULL) = (undone_why IS NULL))
);
CREATE INDEX IF NOT EXISTS driver_fleet_idx ON driver_fleet (person_id, from_day DESC, id DESC) WHERE undone_at IS NULL;

-- ── the driver sheet ──────────────────────────────────────────────────────
-- One spreadsheet, one row a driver, one approval by one second person. A row
-- is HELD here until then: nothing of it is a category, a wage, a number or a
-- driver before that, so a sheet turned down leaves nothing behind. On approval
-- all of it is written at once to the tables the pages already read
-- (driver_category_change, work_fact, pay_person_term, driver_phone,
-- driver_fleet), under both names.
CREATE TABLE IF NOT EXISTS driver_sheet (
  id          bigserial PRIMARY KEY,
  file_name   text NOT NULL,
  file_sha    text NOT NULL,
  leave_day   date NOT NULL,
  rows_read   integer NOT NULL,
  rows_held   integer NOT NULL,
  rows_same   integer NOT NULL,
  refused     jsonb NOT NULL DEFAULT '[]',
  entered_by  text NOT NULL,
  entered_at  timestamptz NOT NULL DEFAULT now(),
  approved_by text,
  approved_at timestamptz,
  refused_by  text,
  refused_at  timestamptz,
  refused_why text,
  CHECK (approved_by IS NULL OR refused_by IS NULL),
  CHECK ((approved_by IS NULL) = (approved_at IS NULL)),
  CHECK ((refused_by IS NULL) = (refused_why IS NULL)),
  CHECK (approved_by IS NULL OR lower(approved_by) <> lower(entered_by))
);
-- One waits at a time: two sheets of the same drivers would each be checked
-- against what stood before the other.
CREATE UNIQUE INDEX IF NOT EXISTS driver_sheet_one_waits ON driver_sheet ((true)) WHERE approved_by IS NULL AND refused_by IS NULL;

-- A number of his is sealed the moment the file is read (api/access/crypto.js),
-- with its last four and a keyed print, exactly as in work_fact.
--   did   what the approval wrote, in the words the page shows
CREATE TABLE IF NOT EXISTS driver_sheet_row (
  id            bigserial PRIMARY KEY,
  sheet_id      bigint NOT NULL REFERENCES driver_sheet(id),
  row_no        integer NOT NULL,
  person_id     bigint REFERENCES driver(id),
  is_new        boolean NOT NULL DEFAULT false,
  name          text NOT NULL,
  phone         text,
  fleet_id      text REFERENCES fleet(id),
  category      text,
  subcategory   text,
  joined        date,
  basic_wage    numeric(12,2) CHECK (basic_wage IS NULL OR basic_wage > 0),
  worker_sealed text CHECK (worker_sealed IS NULL OR worker_sealed LIKE 'a1:%'),
  worker_last4  text,
  worker_print  text,
  iban_sealed   text CHECK (iban_sealed IS NULL OR iban_sealed LIKE 'a1:%'),
  iban_last4    text,
  iban_print    text,
  route_code    text CHECK (route_code IS NULL OR route_code ~ '^[0-9]{9}$'),
  same_bank     boolean,  -- the bank code is of the account's own bank: the account is sealed, so this is asked once, when the file is read
  leave_left    numeric(8,2),
  unpaid_before numeric(8,2),
  starts_on     date,
  did           jsonb,
  CHECK ((worker_sealed IS NULL) = (worker_print IS NULL)),
  CHECK ((iban_sealed IS NULL) = (iban_print IS NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS driver_sheet_row_one ON driver_sheet_row (sheet_id, row_no);

-- ── "this account is not theirs" ──────────────────────────────────────────
-- Asked by one person with a reason, answered by a second. Approved, the account
-- moves to a record of its own, or to the driver named. `stayed` are the
-- accounts that did not go: src/persons.js never joins the account to them again
-- by a phone number or a link. Money typed on the driver's account stays where
-- it is; `said` is what the page told the person who approved it.
CREATE TABLE IF NOT EXISTS driver_account_split (
  id           bigserial PRIMARY KEY,
  platform     text NOT NULL,
  external_id  text NOT NULL,
  from_person  bigint NOT NULL REFERENCES driver(id),
  to_person    bigint REFERENCES driver(id),
  why          text NOT NULL,
  entered_by   text NOT NULL,
  entered_at   timestamptz NOT NULL DEFAULT now(),
  approved_by  text,
  approved_at  timestamptz,
  stayed       text[],
  said         jsonb,
  refused_by   text,
  refused_at   timestamptz,
  refused_why  text,
  CHECK (approved_by IS NULL OR refused_by IS NULL),
  CHECK ((refused_by IS NULL) = (refused_why IS NULL)),
  CHECK (approved_by IS NULL OR lower(approved_by) <> lower(entered_by)),
  CHECK (approved_by IS NULL OR (to_person IS NOT NULL AND stayed IS NOT NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS driver_account_split_one_waits ON driver_account_split (platform, external_id) WHERE approved_by IS NULL AND refused_by IS NULL;

CREATE OR REPLACE FUNCTION people_keep() RETURNS trigger LANGUAGE plpgsql AS $f$
DECLARE a jsonb; b jsonb; may text[]; k text;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'a % row is never deleted', TG_TABLE_NAME USING ERRCODE = 'P0001';
  END IF;
  may := CASE TG_TABLE_NAME
    WHEN 'driver_phone' THEN ARRAY['ended_by', 'ended_at', 'ended_why']
    WHEN 'driver_fleet' THEN ARRAY['undone_by', 'undone_at', 'undone_why']
    WHEN 'driver_sheet' THEN ARRAY['approved_by', 'approved_at', 'refused_by', 'refused_at', 'refused_why']
    WHEN 'driver_sheet_row' THEN ARRAY['did']
    WHEN 'driver_account_split' THEN ARRAY['approved_by', 'approved_at', 'stayed', 'said', 'refused_by', 'refused_at', 'refused_why']
    ELSE ARRAY[]::text[] END;
  -- whose row it is moves when two records become one
  a := to_jsonb(OLD) - may - ARRAY['person_id', 'from_person', 'to_person'];
  b := to_jsonb(NEW) - may - ARRAY['person_id', 'from_person', 'to_person'];
  IF a IS DISTINCT FROM b THEN
    RAISE EXCEPTION 'a % row is never edited', TG_TABLE_NAME USING ERRCODE = 'P0001';
  END IF;
  a := to_jsonb(OLD); b := to_jsonb(NEW);
  FOREACH k IN ARRAY may LOOP
    IF a->>k IS NOT NULL AND a->>k IS DISTINCT FROM b->>k THEN
      RAISE EXCEPTION 'that was already answered: it cannot be answered twice' USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  RETURN NEW;
END $f$;
DO $do$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['driver_added', 'driver_expected_account', 'driver_phone', 'driver_fleet', 'driver_sheet', 'driver_sheet_row', 'driver_account_split'] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS %I ON %I', t || '_keep', t);
    EXECUTE format('CREATE TRIGGER %I BEFORE UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION people_keep()', t || '_keep', t);
  END LOOP;
END $do$;
