-- HANDING A CAR OVER: who gave which car to whom, when, and in what state.
-- ─────────────────────────────────────────────────────────────────────────
-- docs/MASTER-PLAN.md Stage 7; docs/COMPANY-SYSTEM-PLAN.md 2.2 (V11, V12), 4.3.
--
-- "Who had the car at that minute" was worked out from bookings alone
-- (api/unauthorized_sql.js attributionJoin). A handover two people signed says
-- it outright, so it stands above every booking rule there; where no handover
-- was recorded, nothing about those answers changes.
--
-- `to_person` empty: the car was given back to the office. The pictures and the
-- two signatures are in driver_ledger_receipt, the store the cost book and the
-- cash hand-ins already use; only their fingerprints are here.
CREATE TABLE IF NOT EXISTS car_handover (
  id           bigserial PRIMARY KEY,
  car_id       bigint NOT NULL REFERENCES car(id),
  plate        text NOT NULL,
  fleet_id     text,
  at           timestamptz NOT NULL,
  from_person  bigint REFERENCES driver(id),
  to_person    bigint REFERENCES driver(id),
  place        text,
  km           numeric(9,1) CHECK (km IS NULL OR km BETWEEN 0 AND 2000000),
  battery      int CHECK (battery IS NULL OR battery BETWEEN 0 AND 100),
  photos       jsonb NOT NULL DEFAULT '{}'::jsonb,
  from_signed  text,
  to_signed    text,
  unsigned_why text,
  note         text,
  entered_by   text NOT NULL,
  entered_at   timestamptz NOT NULL DEFAULT now(),
  undone_by    text, undone_at timestamptz, undone_why text,
  CHECK (from_person IS NOT NULL OR to_person IS NOT NULL),
  -- Two records found to be one person: the row is taken back, never lost.
  CHECK (undone_at IS NOT NULL OR from_person IS DISTINCT FROM to_person)
);
CREATE INDEX IF NOT EXISTS car_handover_plate_idx ON car_handover (plate, at DESC) WHERE undone_at IS NULL;
CREATE INDEX IF NOT EXISTS car_handover_car_idx ON car_handover (car_id, at DESC);

-- A mark on the car as it was handed over. `is_new`: it was not there at the
-- handover before. Who bears a new one is decided by a named person, later.
CREATE TABLE IF NOT EXISTS car_handover_mark (
  id           bigserial PRIMARY KEY,
  handover_id  bigint NOT NULL REFERENCES car_handover(id),
  fleet_id     text,
  spot         text NOT NULL,
  what         text NOT NULL,
  is_new       boolean NOT NULL,
  photo_sha    text,
  bears        text CHECK (bears IN ('company', 'driver', 'insurer')),
  decided_by   text,
  decided_at   timestamptz,
  decision_why text,
  CHECK ((bears IS NULL) = (decided_by IS NULL)),
  CHECK (is_new OR bears IS NULL)
);
CREATE INDEX IF NOT EXISTS car_handover_mark_idx ON car_handover_mark (handover_id);

DO $t$ DECLARE x text; BEGIN
  FOREACH x IN ARRAY ARRAY['car_handover', 'car_handover_mark'] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS %I ON %I', x || '_keep', x);
    EXECUTE format('CREATE TRIGGER %I BEFORE UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION car_file_keep()', x || '_keep', x);
  END LOOP;
END $t$;
