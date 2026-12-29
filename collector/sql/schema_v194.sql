-- v194 — Tesla control (api/tesla_control_routes.js, src/tesla_control.js,
-- docs/FIX-STATUS.md TCTL). Additive only, safe to run twice.
--
-- The operator, 29 December 2026: "the operation needs tesla specific operation
-- dashboard. They need to be able to see tesla, control from here."
--
-- 1. WHICH CARS TAKE A COMMAND FROM US. Tesla's own answer (POST fleet_status, a
--    free read that reaches no car): is our key on the car, and does the car only
--    take signed commands? Measured the same day: our key is on 72 of 79 cars, 5
--    take only signed commands, 2 have no key.
CREATE TABLE IF NOT EXISTS tesla_car_access (
  vin          text PRIMARY KEY,
  key_on_car   boolean,
  signed_only  boolean,
  keys_on_car  integer,
  checked_at   timestamptz NOT NULL
);

-- 2. THE SWITCH AND THE MONTH'S LIMIT, one row. Off until an Owner turns it on.
--    The limit is in US dollars because Tesla charges in them, and the allowance is
--    shared with the charging company: over it, Tesla suspends the application.
CREATE TABLE IF NOT EXISTS tesla_control (
  one         boolean PRIMARY KEY DEFAULT true CHECK (one),
  is_on       boolean NOT NULL DEFAULT false,
  limit_usd   numeric(8,2) NOT NULL DEFAULT 3 CHECK (limit_usd >= 0 AND limit_usd <= 100),
  changed_by  text,
  changed_at  timestamptz,
  -- What the month (UTC, as Tesla bills) has cost so far. It is kept here, on the
  -- one row, because the price is added and the limit checked in ONE update of it:
  -- nine cars at once each saw their own sum of tesla_command and passed the limit
  -- in 16 of 20 tries (the review of 29 December 2026).
  spent_month    date,
  spent_usd      numeric(10,4) NOT NULL DEFAULT 0,
  spent_commands integer NOT NULL DEFAULT 0,
  spent_wakes    integer NOT NULL DEFAULT 0,
  spent_reads    integer NOT NULL DEFAULT 0
);
INSERT INTO tesla_control (one) VALUES (true) ON CONFLICT (one) DO NOTHING;

-- 3. EVERY COMMAND, kept: who, which car, what, what Tesla answered, what it cost.
--    `state` ends as done, not_done (nothing happened) or unknown (no answer came,
--    so nobody may say which). `seen` is what the car said when it was read for this
--    command, its position included; it is cleared after 30 days.
CREATE TABLE IF NOT EXISTS tesla_command (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  batch        text NOT NULL,
  vin          text NOT NULL,
  plate        text,
  fleet_id     text,
  action       text NOT NULL,
  args         jsonb NOT NULL DEFAULT '{}'::jsonb,
  may_wake     boolean NOT NULL DEFAULT false,
  asked_by     text NOT NULL,
  asked_at     timestamptz NOT NULL DEFAULT now(),
  state        text NOT NULL DEFAULT 'waiting'
               CHECK (state IN ('waiting', 'waking', 'reading', 'sending', 'done', 'not_done', 'unknown')),
  said         text,
  tesla_said   text,
  http_status  integer,
  sent_at      timestamptz,
  ended_at     timestamptz,
  commands     integer NOT NULL DEFAULT 0,
  wakes        integer NOT NULL DEFAULT 0,
  reads        integer NOT NULL DEFAULT 0,
  cost_usd     numeric(10,4) NOT NULL DEFAULT 0,
  seen         jsonb,
  CHECK ((state IN ('done', 'not_done', 'unknown')) = (ended_at IS NOT NULL))
);
-- One command at a time for one car, held by the database: two people, or two
-- presses, cannot both reach it.
CREATE UNIQUE INDEX IF NOT EXISTS tesla_command_one_open ON tesla_command (vin) WHERE ended_at IS NULL;
CREATE INDEX IF NOT EXISTS tesla_command_asked ON tesla_command (asked_at DESC);
CREATE INDEX IF NOT EXISTS tesla_command_car ON tesla_command (vin, asked_at DESC);
CREATE INDEX IF NOT EXISTS tesla_command_batch ON tesla_command (batch);
