-- INVOICES TO HOTELS (docs/MASTER-PLAN.md Stage 10, docs/COMPANY-SYSTEM-PLAN.md
-- phase C8 and 3.3; api/hotel_invoice_routes.js).
--
-- WHAT WAS HERE BEFORE. A ride charged to a room is owed until a hotel payment
-- settles it (schema_v147, api/receivables.js), and that one balance is AED
-- 85,000 old in places. Nothing says which hotel was ever ASKED for which
-- rides: the invoice was made outside the app, so "who has not paid" had no
-- answer, and a ride could be asked for twice or never.
--
-- WHAT IS NOT HERE. There is no second balance. What a hotel owes stays the
-- rides nobody has paid for; an invoice is a list of those rides with a number
-- on it. It is paid when its rides are (hotel_payment_booking), so no table
-- here holds an amount paid.
--
-- THE RULES THE DATABASE HOLDS:
--   · a ride is on one live invoice, never two (hotel_invoice_line_live_uq).
--     Dropping a draft or a credit note sets it free again;
--   · numbers run without a gap, one series for each fleet, because each fleet
--     has its own hotel portal and may be its own company with its own TRN
--     (hotel_invoice_number_next); credit notes have a series of their own;
--   · once an invoice has a number nothing on it moves: not its rides, its
--     amounts, its VAT or the two addresses, whatever the ride says later. It
--     is cancelled by a credit note for everything on it that is not paid;
--   · nothing is deleted.

CREATE TABLE IF NOT EXISTS hotel_account (
  id        bigserial PRIMARY KEY,
  fleet_id  text NOT NULL,
  name      text NOT NULL CHECK (btrim(name) <> ''),
  -- The property's id in the hotel feed, for the rides that carry one. The feed
  -- stopped sending it in July 2026, so it is empty more often than not.
  feed_id   text,
  added_by  text NOT NULL,
  added_at  timestamptz NOT NULL DEFAULT clock_timestamp(),
  ended_by  text, ended_at timestamptz, ended_why text
);
CREATE UNIQUE INDEX IF NOT EXISTS hotel_account_name_uq ON hotel_account (fleet_id, lower(btrim(name))) WHERE ended_at IS NULL;

-- What is printed on its invoices. The newest row counts; an invoice that has a
-- number keeps the row it was made with.
CREATE TABLE IF NOT EXISTS hotel_account_detail (
  id          bigserial PRIMARY KEY,
  account_id  bigint NOT NULL REFERENCES hotel_account(id),
  legal_name  text NOT NULL CHECK (btrim(legal_name) <> ''),
  trn         text CHECK (trn IS NULL OR trn ~ '^[0-9]{15}$'),
  address     text,
  send_to     text,
  days_to_pay int CHECK (days_to_pay IS NULL OR days_to_pay BETWEEN 0 AND 180),
  set_by      text NOT NULL,
  set_at      timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX IF NOT EXISTS hotel_account_detail_idx ON hotel_account_detail (account_id, id DESC);

-- Who the invoice is from. One row says all of it, from a day.
CREATE TABLE IF NOT EXISTS hotel_invoice_seller (
  id             bigserial PRIMARY KEY,
  fleet_id       text NOT NULL,
  legal_name     text NOT NULL CHECK (btrim(legal_name) <> ''),
  trn            text CHECK (trn IS NULL OR trn ~ '^[0-9]{15}$'),
  address        text,
  pay_to         text,
  effective_from date NOT NULL,
  why            text,
  set_by         text NOT NULL,
  set_at         timestamptz NOT NULL DEFAULT clock_timestamp()
);
-- The VAT inside a hotel ride's price, by the day of the ride. NO STARTING
-- VALUE: nobody has said whether these rides carry VAT, so until a person does
-- no invoice gets a number. A rate of 0 says why (exempt, not registered).
CREATE TABLE IF NOT EXISTS hotel_invoice_vat (
  id             bigserial PRIMARY KEY,
  pct            numeric(5,2) NOT NULL CHECK (pct >= 0 AND pct <= 30),
  effective_from date NOT NULL,
  why            text NOT NULL CHECK (btrim(why) <> ''),
  set_by         text NOT NULL,
  set_at         timestamptz NOT NULL DEFAULT clock_timestamp()
);

CREATE TABLE IF NOT EXISTS hotel_invoice (
  id          bigserial PRIMARY KEY,
  account_id  bigint NOT NULL REFERENCES hotel_account(id),
  fleet_id    text NOT NULL,
  month       date NOT NULL CHECK (extract(day FROM month) = 1),
  note        text,
  drafted_by  text NOT NULL,
  drafted_at  timestamptz NOT NULL DEFAULT clock_timestamp(),
  -- A draft that is not wanted. Never one that has a number.
  dropped_by  text, dropped_at timestamptz, dropped_why text,
  -- Everything below is empty on a draft and never changes once it has a number.
  number      int CHECK (number IS NULL OR number > 0),
  invoice_day date,
  due_on      date,
  seller      jsonb,
  buyer       jsonb,
  vat_pct     numeric(5,2),
  vat_why     text,
  bookings    int,
  net         numeric(12,2),
  vat         numeric(12,2),
  gross       numeric(12,2),
  numbered_by text, numbered_at timestamptz,
  -- A person sends it; the app does not. This is his word that he did.
  sent_on     date, sent_how text, sent_by text, sent_at timestamptz,
  CHECK (dropped_at IS NULL OR number IS NULL),
  CHECK (sent_on IS NULL OR number IS NOT NULL),
  CHECK (number IS NULL OR (invoice_day IS NOT NULL AND seller IS NOT NULL AND buyer IS NOT NULL AND vat_pct IS NOT NULL AND bookings > 0
         AND net IS NOT NULL AND vat IS NOT NULL AND gross > 0 AND net + vat = gross AND numbered_by IS NOT NULL)),
  CHECK (due_on IS NULL OR due_on >= invoice_day)
);
CREATE UNIQUE INDEX IF NOT EXISTS hotel_invoice_number_uq ON hotel_invoice (fleet_id, number);
CREATE INDEX IF NOT EXISTS hotel_invoice_account_idx ON hotel_invoice (account_id, month);

CREATE TABLE IF NOT EXISTS hotel_invoice_line (
  id          bigserial PRIMARY KEY,
  invoice_id  bigint NOT NULL REFERENCES hotel_invoice(id),
  platform    text NOT NULL,
  external_id text NOT NULL,
  ride_at     timestamptz NOT NULL,
  ride_day    date NOT NULL,
  pickup      text,
  dropoff     text,
  gross       numeric(12,2) NOT NULL CHECK (gross > 0),
  net         numeric(12,2),
  vat         numeric(12,2),
  live        boolean NOT NULL DEFAULT true,
  CHECK (net IS NULL OR net + vat = gross)
);
CREATE UNIQUE INDEX IF NOT EXISTS hotel_invoice_line_live_uq ON hotel_invoice_line (platform, external_id) WHERE live;
CREATE INDEX IF NOT EXISTS hotel_invoice_line_invoice_idx ON hotel_invoice_line (invoice_id);

-- An invoice taken back: the whole of it, or, when the hotel paid for some of
-- its rides, the rest. Those rides are owed as before and can go on a new
-- invoice.
CREATE TABLE IF NOT EXISTS hotel_credit_note (
  id         bigserial PRIMARY KEY,
  invoice_id bigint NOT NULL REFERENCES hotel_invoice(id),
  fleet_id   text NOT NULL,
  number     int NOT NULL CHECK (number > 0),
  noted_on   date NOT NULL,
  net        numeric(12,2) NOT NULL,
  vat        numeric(12,2) NOT NULL,
  gross      numeric(12,2) NOT NULL CHECK (gross > 0 AND net + vat = gross),
  why        text NOT NULL CHECK (btrim(why) <> ''),
  by_whom    text NOT NULL,
  at         timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE UNIQUE INDEX IF NOT EXISTS hotel_credit_note_invoice_uq ON hotel_credit_note (invoice_id);
CREATE UNIQUE INDEX IF NOT EXISTS hotel_credit_note_number_uq ON hotel_credit_note (fleet_id, number);

-- Which invoice a hotel paid. Empty for a payment recorded by its dates, as all
-- were until now; an invoice is paid by its rides either way.
ALTER TABLE hotel_payment ADD COLUMN IF NOT EXISTS invoice_id bigint REFERENCES hotel_invoice(id);
CREATE INDEX IF NOT EXISTS hotel_payment_invoice_idx ON hotel_payment (invoice_id) WHERE invoice_id IS NOT NULL;

CREATE OR REPLACE FUNCTION hotel_invoice_keep() RETURNS trigger LANGUAGE plpgsql AS $f$
DECLARE a jsonb; b jsonb; may text[]; made int;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'nothing about an invoice is ever deleted: drop the draft, or cancel the invoice with a credit note' USING ERRCODE = 'P0001';
  END IF;
  may := ARRAY[]::text[];
  IF TG_TABLE_NAME = 'hotel_account' THEN may := ARRAY['ended_by', 'ended_at', 'ended_why'];
  ELSIF TG_TABLE_NAME = 'hotel_invoice' THEN
    IF OLD.number IS NULL AND OLD.dropped_at IS NULL THEN
      may := ARRAY['dropped_by', 'dropped_at', 'dropped_why', 'number', 'invoice_day', 'due_on', 'seller', 'buyer', 'vat_pct', 'vat_why', 'bookings', 'net', 'vat', 'gross', 'numbered_by', 'numbered_at'];
    ELSIF OLD.number IS NOT NULL AND OLD.sent_on IS NULL THEN may := ARRAY['sent_on', 'sent_how', 'sent_by', 'sent_at'];
    END IF;
  ELSIF TG_TABLE_NAME = 'hotel_invoice_line' THEN
    SELECT number INTO made FROM hotel_invoice WHERE id = OLD.invoice_id;
    may := CASE WHEN NOT OLD.live THEN ARRAY[]::text[] WHEN made IS NULL THEN ARRAY['live', 'gross', 'net', 'vat', 'ride_at', 'ride_day', 'pickup', 'dropoff'] ELSE ARRAY['live'] END;
  END IF;
  a := to_jsonb(OLD) - may; b := to_jsonb(NEW) - may;
  IF a IS DISTINCT FROM b THEN
    RAISE EXCEPTION 'an invoice is never edited once it has a number: cancel it with a credit note and make a new one' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $f$;
-- And no booking is put on it after its number, or on a draft that was dropped:
-- the trigger above sees a change to a line and never a new one, so a line
-- written straight into a numbered invoice was taken (the review, 2026-12-27).
CREATE OR REPLACE FUNCTION hotel_invoice_line_add() RETURNS trigger LANGUAGE plpgsql AS $f$
BEGIN
  IF EXISTS (SELECT 1 FROM hotel_invoice WHERE id = NEW.invoice_id AND (number IS NOT NULL OR dropped_at IS NOT NULL)) THEN
    RAISE EXCEPTION 'no booking is added to an invoice that has its number, or to a draft that was dropped' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $f$;
DROP TRIGGER IF EXISTS hotel_invoice_line_add ON hotel_invoice_line;
CREATE TRIGGER hotel_invoice_line_add BEFORE INSERT ON hotel_invoice_line FOR EACH ROW EXECUTE FUNCTION hotel_invoice_line_add();
-- The next number is one more than the last, and no invoice is older than the
-- one before it. A number nobody can skip is one nobody has to explain.
CREATE OR REPLACE FUNCTION hotel_invoice_number_next() RETURNS trigger LANGUAGE plpgsql AS $f$
DECLARE last int; last_day date; own date;
BEGIN
  IF TG_TABLE_NAME = 'hotel_invoice' THEN
    IF NEW.number IS NULL OR (TG_OP = 'UPDATE' AND OLD.number IS NOT NULL) THEN RETURN NEW; END IF;
    SELECT number, invoice_day INTO last, last_day FROM hotel_invoice WHERE fleet_id = NEW.fleet_id AND number IS NOT NULL ORDER BY number DESC LIMIT 1;
    own := NEW.invoice_day;
  ELSE
    SELECT number, noted_on INTO last, last_day FROM hotel_credit_note WHERE fleet_id = NEW.fleet_id ORDER BY number DESC LIMIT 1;
    own := NEW.noted_on;
  END IF;
  IF NEW.number <> coalesce(last, 0) + 1 THEN
    RAISE EXCEPTION 'number % does not follow %: numbers run without a gap', NEW.number, coalesce(last, 0) USING ERRCODE = 'P0001';
  END IF;
  IF own < last_day THEN
    RAISE EXCEPTION 'the last one before it is dated %, so this one cannot be dated earlier', to_char(last_day, 'YYYY-MM-DD') USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $f$;
DO $d$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['hotel_account', 'hotel_account_detail', 'hotel_invoice_seller', 'hotel_invoice_vat', 'hotel_invoice', 'hotel_invoice_line', 'hotel_credit_note'] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS %I ON %I', t || '_keep', t);
    EXECUTE format('CREATE TRIGGER %I BEFORE UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION hotel_invoice_keep()', t || '_keep', t);
  END LOOP;
  FOREACH t IN ARRAY ARRAY['hotel_invoice', 'hotel_credit_note'] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS %I ON %I', t || '_number', t);
    EXECUTE format('CREATE TRIGGER %I BEFORE INSERT OR UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION hotel_invoice_number_next()', t || '_number', t);
  END LOOP;
END $d$;
