-- WHERE THE MONEY IS, Phase 2 (docs/WHERE-THE-MONEY-PLAN.md): hotel payments,
-- and the SMS receipt for a cash hand-in.
--
-- HOTEL PAYMENTS. Nothing in this database recorded a hotel paying: every
-- booking charged to a room, a hotel or a salary deduction was "owed" for
-- ever (api/analytics_routes.js receivables: "Nothing in this data records a
-- receivable being settled"; 2,675 bookings, AED 273,549.72 to 2026-12-23).
-- A payment is recorded against the BOOKINGS it settles: one row per payment
-- (what arrived, when, the invoice reference), and one row per booking it
-- covers. A booking is paid at most once — the primary key — so a second
-- payment over the same dates cannot settle the same booking twice; it is
-- refused and the operator narrows the dates instead.
--
-- PER BOOKING, NOT PER HOTEL, because the hotel is not known: trip.partner_id
-- comes from the hotel feed's `hotel` field and is null on every on-account
-- booking since July 2026 (COVERAGE). So a payment covers a class (charged to
-- an account, or posted for a salary deduction) over a span of dates. Whether
-- hotels pay per booking or per invoice is the operator's decision D7; both
-- fit this shape (an invoice is a span of bookings).
CREATE TABLE IF NOT EXISTS hotel_payment (
  id                bigserial PRIMARY KEY,
  settlement_class  text NOT NULL CHECK (settlement_class IN ('on_account', 'salary')),
  covers_from       date NOT NULL,
  covers_to         date NOT NULL,
  paid_on           date NOT NULL,
  amount            numeric(14,2) NOT NULL CHECK (amount > 0),
  bookings          int NOT NULL CHECK (bookings > 0),
  reference         text,
  note              text,
  entered_by        text NOT NULL,
  entered_ip        text,
  entered_at        timestamptz NOT NULL DEFAULT now(),
  CHECK (covers_to >= covers_from)
);

CREATE TABLE IF NOT EXISTS hotel_payment_booking (
  platform      text NOT NULL,
  external_id   text NOT NULL,
  payment_id    bigint NOT NULL REFERENCES hotel_payment(id),
  amount        numeric(14,2) NOT NULL,
  PRIMARY KEY (platform, external_id)
);
CREATE INDEX IF NOT EXISTS hotel_payment_booking_payment_idx ON hotel_payment_booking (payment_id);

-- THE SMS RECEIPT FOR A HAND-IN (decision D5, OFF until the operator turns it
-- on in settings: cash_receipt_sms). sms_outbox.kind is CHECK-constrained
-- (last widened in schema_v100.sql), so the new kind is added here; every
-- existing kind is kept.
ALTER TABLE sms_outbox DROP CONSTRAINT IF EXISTS sms_outbox_kind_check;
ALTER TABLE sms_outbox ADD CONSTRAINT sms_outbox_kind_check
  CHECK (kind IN ('reset_code', 'phone_code', 'trip_register', 'cash_deposit', 'cash_run',
                  'target_nudge', 'target_run', 'cash_receipt'));
