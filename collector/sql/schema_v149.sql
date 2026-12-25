-- TESLA'S OWN RECORD OF OUR CARS (docs/COVERAGE.md "Tesla"; the operator,
-- 2026-12-25: "let's plug in the data that we have at the moment and we can
-- utilize these for vehicle maintenance as well").
--
-- Only what Tesla gives without charge and without waking a car. Measured on
-- the account the same day: 79 cars, all 79 answered the cached read; the
-- car's own time on the reading was 3.1 hours old at the median, over a day
-- for 27 and over a week for 21. So every reading is keyed by THE CAR'S time
-- (read_at), never by when we asked (fetched_at), and every page says its age.
--
-- NOT STORED, by decision: where the car is, its name, who is allowed to
-- drive it, and what is playing. The VIN is the key because Tesla has no
-- plate; the plate is resolved against our register when the row is read.
CREATE TABLE IF NOT EXISTS tesla_vehicle (
  vin          text PRIMARY KEY,
  state        text,                      -- online | asleep | offline, as Tesla says it
  in_service   boolean,                   -- Tesla's flag: a suggestion, never our record
  listed       boolean NOT NULL DEFAULT true,   -- still on the account at the last list
  first_seen   timestamptz NOT NULL DEFAULT now(),
  in_service_since timestamptz,           -- when WE first saw the flag, cleared when it goes
  seen_at      timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS tesla_reading (
  vin                 text NOT NULL,
  read_at             timestamptz NOT NULL,   -- the car's own timestamp
  fetched_at          timestamptz NOT NULL DEFAULT now(),
  battery_level       numeric(5,2),
  usable_battery_level numeric(5,2),
  battery_range_km    numeric(7,1),           -- Tesla states miles; stored as km
  charging_state      text,
  charger_power_kw    numeric(7,1),
  charge_added_kwh    numeric(8,2),
  charge_limit        numeric(5,2),
  fast_charger        boolean,
  tyre_fl_bar numeric(5,3), tyre_fr_bar numeric(5,3), tyre_rl_bar numeric(5,3), tyre_rr_bar numeric(5,3),
  tyre_fl_warn text, tyre_fr_warn text, tyre_rl_warn text, tyre_rr_warn text,   -- hard | soft | null
  inside_c            numeric(5,1),
  outside_c           numeric(5,1),
  locked              boolean,
  sentry              boolean,
  driver_present      boolean,
  open_parts          text[],                 -- which doors, boot or bonnet stood open
  software            text,
  update_status       text,
  update_version      text,
  PRIMARY KEY (vin, read_at)
);
CREATE INDEX IF NOT EXISTS tesla_reading_read_idx ON tesla_reading (read_at);

CREATE TABLE IF NOT EXISTS tesla_alert (
  vin        text NOT NULL,
  name       text NOT NULL,                   -- Tesla's code for it
  at         timestamptz NOT NULL,
  text       text,                            -- Tesla's own sentence
  audiences  text[],
  first_seen timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (vin, name, at)
);
CREATE INDEX IF NOT EXISTS tesla_alert_at_idx ON tesla_alert (at);

-- Tesla's service visits: the garage's history for work Tesla itself did.
CREATE TABLE IF NOT EXISTS tesla_service_visit (
  visit_id      text PRIMARY KEY,
  vin           text NOT NULL,
  number        text,
  status        text,
  kind          text,
  checked_in_at timestamptz,
  completed_at  timestamptz,
  place         text,
  work          jsonb,                        -- [{code, description, pay_type}]; null until the detail is read
  currency      text,
  subtotal      numeric(12,2),
  tax           numeric(12,2),
  total         numeric(12,2),
  paid          numeric(12,2),
  due           numeric(12,2),
  read_at       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS tesla_service_visit_vin_idx ON tesla_service_visit (vin, checked_in_at DESC);

CREATE TABLE IF NOT EXISTS tesla_warranty (
  vin         text NOT NULL,
  type        text NOT NULL,
  name        text,
  state       text NOT NULL CHECK (state IN ('active', 'upcoming', 'expired')),
  until_day   date,
  until_km    integer,
  ended_at    timestamptz,                    -- when it ended, where Tesla says it has
  years       integer,
  read_at     timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (vin, type)
);

CREATE TABLE IF NOT EXISTS tesla_supercharge (
  session_id  text PRIMARY KEY,
  vin         text NOT NULL,
  started_at  timestamptz,
  stopped_at  timestamptz,
  place       text,
  country     text,
  kwh         numeric(10,3),
  currency    text,
  cost_excl_vat numeric(12,2),
  vat         numeric(12,2),
  cost_incl_vat numeric(12,2),                -- null where Tesla states no cost: 32 of the newest 50
  read_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS tesla_supercharge_vin_idx ON tesla_supercharge (vin, started_at DESC);

-- What we asked Tesla, per Dubai day. Its billing page says an answer below
-- 500 can count towards the bill, and the free reads are only believed free
-- until a month's usage page has been read against this.
CREATE TABLE IF NOT EXISTS tesla_call_day (
  day   date NOT NULL,
  kind  text NOT NULL,
  calls integer NOT NULL DEFAULT 0,
  failed integer NOT NULL DEFAULT 0,
  PRIMARY KEY (day, kind)
);
