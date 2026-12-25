-- THE GARAGE (docs/GARAGE-PLAN.md, the operator's rulings of 2026-10-14; asked
-- for with the Tesla data on 2026-12-25: "Also try incorporating that with
-- garage module so that we have live data").
--
-- STAFF ENTER; THE SYSTEM ONLY SUGGESTS (ruling 1). Nothing a tracker, a
-- booking or Tesla says is written into these tables by the collector, except
-- car_day_state, which records what was OBSERVED about a car that day.
-- Nothing is deleted: a mistake is voided, with who, when and why, and a
-- garage no longer used is retired so its visits keep their name.
CREATE TABLE IF NOT EXISTS garage (
  id            bigserial PRIMARY KEY,
  name          text NOT NULL,
  kind          text NOT NULL,                -- api/public/garage_model.js GARAGE_KINDS
  contact_name  text,
  contact_phone text,
  notes         text,
  created_by    text NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_by    text,
  updated_at    timestamptz,
  retired_at    timestamptz,
  retired_by    text
);
CREATE UNIQUE INDEX IF NOT EXISTS garage_name_uq ON garage (lower(name)) WHERE retired_at IS NULL;

-- One business can have several sites.
CREATE TABLE IF NOT EXISTS garage_place (
  id         bigserial PRIMARY KEY,
  garage_id  bigint NOT NULL REFERENCES garage(id),
  label      text,
  lat        double precision NOT NULL CHECK (lat BETWEEN -90 AND 90),
  lng        double precision NOT NULL CHECK (lng BETWEEN -180 AND 180),
  radius_m   integer NOT NULL DEFAULT 150 CHECK (radius_m BETWEEN 30 AND 2000),
  added_by   text NOT NULL,
  added_at   timestamptz NOT NULL DEFAULT now(),
  removed_at timestamptz
);

-- Who in the company is responsible for each car (ruling 3). Effective-dated
-- and never overwritten; the row with the latest from_day on or before a day
-- is that day's. person null = nobody from that day.
CREATE TABLE IF NOT EXISTS car_owner (
  id        bigserial PRIMARY KEY,
  plate     text NOT NULL,
  user_id   bigint,                           -- access_user.id where they have an account
  person    text,
  from_day  date NOT NULL,
  note      text,
  set_by    text NOT NULL,
  set_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS car_owner_plate_idx ON car_owner (plate, from_day DESC, id DESC);

-- "Out of service" is set by people, never inferred (ruling 5).
CREATE TABLE IF NOT EXISTS car_out_of_service (
  id        bigserial PRIMARY KEY,
  plate     text NOT NULL,
  from_day  date NOT NULL,
  to_day    date,                             -- the last day out; null = still out
  reason    text NOT NULL,                    -- OUT_REASONS
  note      text,
  set_by    text NOT NULL,
  set_at    timestamptz NOT NULL DEFAULT now(),
  ended_by  text,
  ended_at  timestamptz,
  CHECK (to_day IS NULL OR to_day >= from_day)
);
CREATE UNIQUE INDEX IF NOT EXISTS car_out_of_service_open_uq ON car_out_of_service (plate) WHERE to_day IS NULL;

CREATE TABLE IF NOT EXISTS garage_visit (
  id              bigserial PRIMARY KEY,
  plate           text NOT NULL,
  kind            text NOT NULL CHECK (kind IN ('maintenance', 'accident')),
  garage_id       bigint REFERENCES garage(id),   -- null = the garage is not decided yet
  work_type       text NOT NULL,                  -- the main reason, one of the fifteen (+ excess)
  reason          text,                           -- in the person's own words
  state           text NOT NULL,                  -- VISIT_STATES
  in_at           timestamptz NOT NULL,
  expected_back   date,
  back_at         timestamptz,
  driver_id       bigint,                         -- driver.id: who was driving it
  fault           text CHECK (fault IN ('at_fault', 'not_at_fault', 'undecided')),
  police_report   text,
  insurer         text,
  surveyed_on     date,
  approved_on     date,
  who_pays        text CHECK (who_pays IN ('company', 'insurer', 'driver', 'warranty')),
  km_in           numeric(9,1),
  km_in_from      text CHECK (km_in_from IN ('typed', 'tracker')),
  km_out          numeric(9,1),
  km_out_from     text CHECK (km_out_from IN ('typed', 'tracker')),
  tesla_visit_id  text,                           -- tesla_service_visit it was opened from
  opened_by       text NOT NULL,
  opened_at       timestamptz NOT NULL DEFAULT now(),
  voided_at       timestamptz,
  voided_by       text,
  void_reason     text,
  CHECK (back_at IS NULL OR back_at >= in_at),
  CHECK (kind = 'accident' OR (fault IS NULL AND police_report IS NULL AND insurer IS NULL)),
  CHECK (kind = 'maintenance' OR fault IS NOT NULL),
  CHECK ((voided_at IS NULL) = (void_reason IS NULL))
);
-- One car can have only one open visit.
CREATE UNIQUE INDEX IF NOT EXISTS garage_visit_open_uq ON garage_visit (plate)
  WHERE back_at IS NULL AND voided_at IS NULL AND state <> 'written_off';
CREATE UNIQUE INDEX IF NOT EXISTS garage_visit_tesla_uq ON garage_visit (tesla_visit_id)
  WHERE tesla_visit_id IS NOT NULL AND voided_at IS NULL;
CREATE INDEX IF NOT EXISTS garage_visit_plate_idx ON garage_visit (plate, in_at DESC);

-- Every change, kept: a moved expected-back date is itself a finding.
CREATE TABLE IF NOT EXISTS garage_visit_event (
  id        bigserial PRIMARY KEY,
  visit_id  bigint NOT NULL REFERENCES garage_visit(id),
  at        timestamptz NOT NULL DEFAULT now(),
  by_whom   text NOT NULL,
  what      text NOT NULL,                        -- opened | state | expected_back | edited | line | invoice | attachment | voided | note
  field     text,
  was       text,
  now_is    text,
  note      text
);
CREATE INDEX IF NOT EXISTS garage_visit_event_visit_idx ON garage_visit_event (visit_id, id);

CREATE TABLE IF NOT EXISTS garage_invoice (
  id           bigserial PRIMARY KEY,
  visit_id     bigint NOT NULL REFERENCES garage_visit(id),
  garage_id    bigint NOT NULL REFERENCES garage(id),
  number       text NOT NULL,
  invoice_date date,
  total_incl   numeric(12,2),                     -- as printed; checked against the lines, never replacing them
  added_by     text NOT NULL,
  added_at     timestamptz NOT NULL DEFAULT now(),
  voided_at    timestamptz,
  voided_by    text,
  void_reason  text
);
CREATE UNIQUE INDEX IF NOT EXISTS garage_invoice_number_uq ON garage_invoice (garage_id, lower(number)) WHERE voided_at IS NULL;

-- The visit's cost is the sum of its lines, never typed.
CREATE TABLE IF NOT EXISTS garage_line (
  id              bigserial PRIMARY KEY,
  visit_id        bigint NOT NULL REFERENCES garage_visit(id),
  invoice_id      bigint REFERENCES garage_invoice(id),
  work_type       text NOT NULL,
  description     text,
  quantity        numeric(10,2) NOT NULL DEFAULT 1 CHECK (quantity > 0),
  parts           numeric(12,2) NOT NULL DEFAULT 0,   -- AED for the line, before VAT
  labour          numeric(12,2) NOT NULL DEFAULT 0,   -- AED for the line, before VAT
  vat             numeric(12,2) NOT NULL DEFAULT 0,
  warranty_months integer,
  warranty_km     integer,
  added_by        text NOT NULL,
  added_at        timestamptz NOT NULL DEFAULT now(),
  voided_at       timestamptz,
  voided_by       text,
  void_reason     text,
  CHECK (parts >= 0 AND labour >= 0 AND vat >= 0)
);
CREATE INDEX IF NOT EXISTS garage_line_visit_idx ON garage_line (visit_id);

-- The bytes, by their digest (the driver_ledger_receipt pattern, schema_v78),
-- widened to PDFs and kept five years (ruling 16). A visit points at the
-- digest and never at where the bytes live, so a cheaper store can replace it.
CREATE TABLE IF NOT EXISTS garage_attachment (
  sha256       text PRIMARY KEY,
  bytes        bytea NOT NULL,
  content_type text NOT NULL CHECK (content_type IN ('image/jpeg', 'image/webp', 'image/png', 'application/pdf')),
  byte_len     integer NOT NULL CHECK (byte_len > 0),
  uploaded_by  text NOT NULL,
  uploaded_at  timestamptz NOT NULL DEFAULT now(),
  expires_on   date NOT NULL
);
CREATE TABLE IF NOT EXISTS garage_visit_attachment (
  visit_id  bigint NOT NULL REFERENCES garage_visit(id),
  sha256    text NOT NULL,                        -- no foreign key: the record outlives an expired file
  kind      text NOT NULL,                        -- ATTACHMENT_KINDS
  name      text,
  added_by  text NOT NULL,
  added_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (visit_id, sha256)
);

-- A suggestion a person has answered, so it is not asked again. key names the
-- car, the kind and the fact it stood on: a NEW fact asks again.
CREATE TABLE IF NOT EXISTS garage_suggestion_answer (
  key       text PRIMARY KEY,
  plate     text NOT NULL,
  answer    text NOT NULL CHECK (answer IN ('done', 'dismissed')),
  note      text,
  visit_id  bigint REFERENCES garage_visit(id),
  by_whom   text NOT NULL,
  at        timestamptz NOT NULL DEFAULT now()
);

-- What was observed of each car on each finished Dubai day, so "since when"
-- never rests on a provider's flag that is overwritten.
CREATE TABLE IF NOT EXISTS car_day_state (
  day           date NOT NULL,
  plate         text NOT NULL,
  state         text NOT NULL CHECK (state IN ('worked', 'garage', 'out_of_service', 'moved', 'parked', 'dark')),
  bookings      integer NOT NULL DEFAULT 0,
  km            numeric(9,1),                     -- null = no tracker measured it
  visit_id      bigint,
  last_fix_at   timestamptz,
  written_at    timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (day, plate)
);
CREATE INDEX IF NOT EXISTS car_day_state_plate_idx ON car_day_state (plate, day DESC);
