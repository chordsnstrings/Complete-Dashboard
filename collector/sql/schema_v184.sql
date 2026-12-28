-- THE OFFICE CASH BOX, THE NUMBER ON A HAND-IN'S RECEIPT, WHO HELD A CARD
-- MACHINE, A SECOND PERSON FOR MONEY PAID OUT, AND ONE BANK LINE FOR SEVERAL ROWS.
-- ─────────────────────────────────────────────────────────────────────────
-- docs/RUN-PLAN.md, part CASH. What was wrong, measured on a practice copy:
--   · the cash desk saved an advance of AED 50,000 alone: no second person was
--     asked, though a bill of AED 1,001 asks for one;
--   · a driver got no paper for the cash he handed in, and an entry had only
--     the number the database gives it;
--   · cash left the office for a small purchase and nothing here knew it: the
--     desk may not open the cost book, and Month close said so in words;
--   · a payment on a card machine whose sheet names no driver could be placed
--     on nobody, though the office knows who had the machine;
--   · one transfer that paid twenty salaries could be matched to one of them.
-- Nothing in these tables is edited or deleted: a wrong row is taken back with
-- a reason, and both stay to be read (cash_box_keep below).

-- 1. An advance, or money paid out, above the limit of the cost book. It waits
-- HERE, outside driver_ledger: the balances have forty readers, and a waiting
-- row among the entries would need every one of them to leave it out. When a
-- second person approves it, the ordinary entry is written by the ordinary
-- function (api/ledger_routes.js) and entry_id names it.
CREATE TABLE IF NOT EXISTS ledger_ask (
  id           bigserial PRIMARY KEY,
  person_id    bigint REFERENCES driver(id),        -- empty: a roster account nobody has an entry for yet (body names it)
  person_name  text NOT NULL,
  type_code    text NOT NULL REFERENCES ledger_type(code),
  amount       numeric(12,2) NOT NULL CHECK (amount > 0),
  effective_on date NOT NULL,
  settles_via  text,
  note         text NOT NULL,
  receipt_sha  text,
  body         jsonb NOT NULL,                      -- the request exactly as it was typed
  limit_aed    numeric(12,2) NOT NULL,
  entered_by   text NOT NULL,
  entered_ip   text,
  entered_at   timestamptz NOT NULL DEFAULT now(),
  approved_by  text, approved_at timestamptz,
  refused_by   text, refused_at timestamptz, refused_why text,
  entry_id     bigint REFERENCES driver_ledger(id),
  CHECK (approved_by IS NULL OR refused_by IS NULL),
  CHECK (approved_by IS NULL OR lower(approved_by) <> lower(entered_by)),
  CHECK ((approved_by IS NULL) = (entry_id IS NULL)),
  CHECK ((refused_by IS NULL) = (refused_why IS NULL))
);
CREATE INDEX IF NOT EXISTS ledger_ask_open_idx ON ledger_ask (id) WHERE approved_by IS NULL AND refused_by IS NULL;
CREATE INDEX IF NOT EXISTS ledger_ask_person_idx ON ledger_ask (person_id);
CREATE UNIQUE INDEX IF NOT EXISTS ledger_ask_entry_uq ON ledger_ask (entry_id) WHERE entry_id IS NOT NULL;

-- 2. The number printed on the receipt of a hand-in. Given by the database the
-- moment the entry is written, whatever wrote it, and in one unbroken row: the
-- lock makes the second of two hand-ins wait for the first, and a save that is
-- rolled back gives its number back.
CREATE TABLE IF NOT EXISTS cash_receipt (
  no        bigint PRIMARY KEY CHECK (no > 0),
  entry_id  bigint NOT NULL UNIQUE REFERENCES driver_ledger(id) ON DELETE CASCADE,
  made_at   timestamptz NOT NULL DEFAULT now()
);
CREATE OR REPLACE FUNCTION cash_receipt_number() RETURNS trigger LANGUAGE plpgsql AS $f$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('cash_receipt'));
  INSERT INTO cash_receipt (no, entry_id) SELECT coalesce(max(r.no), 0) + 1, NEW.id FROM cash_receipt r;
  RETURN NULL;
END $f$;
DROP TRIGGER IF EXISTS cash_receipt_number_t ON driver_ledger;
CREATE TRIGGER cash_receipt_number_t AFTER INSERT ON driver_ledger FOR EACH ROW
  WHEN (NEW.type_code = 'cash_deposit' AND NEW.entry_source <> 'verification') EXECUTE FUNCTION cash_receipt_number();
-- The hand-ins from before this file get theirs in the order they were entered.
INSERT INTO cash_receipt (no, entry_id)
  SELECT (SELECT coalesce(max(r.no), 0) FROM cash_receipt r) + row_number() OVER (ORDER BY l.id), l.id
    FROM driver_ledger l WHERE l.type_code = 'cash_deposit' AND l.entry_source <> 'verification'
     AND NOT EXISTS (SELECT 1 FROM cash_receipt r WHERE r.entry_id = l.id);

-- 3. The office cash box. One box for the company, or one for each fleet: the
-- newest row says which. `box` on the rows below is 'office' for the one box,
-- or the fleet's id.
CREATE TABLE IF NOT EXISTS cash_box_setting (
  id        bigserial PRIMARY KEY,
  per_fleet boolean NOT NULL,
  why       text NOT NULL,
  set_by    text NOT NULL,
  set_at    timestamptz NOT NULL DEFAULT now()
);
-- What nobody else records: money put into the box, cash paid for a purchase
-- or to a supplier, cash taken to the bank. Hand-ins and cash advances are
-- entries of a driver's account already and are read from there, never copied.
CREATE TABLE IF NOT EXISTS cash_box_move (
  id             bigserial PRIMARY KEY,
  box            text NOT NULL,
  kind           text NOT NULL CHECK (kind IN ('put_in', 'paid', 'to_bank')),
  amount         numeric(12,2) NOT NULL CHECK (amount > 0),
  on_day         date NOT NULL,
  what           text NOT NULL,
  paid_to        text,                              -- who got it, as the cash desk knows the name
  invoice_number text,
  from_bank      boolean NOT NULL DEFAULT false,    -- put in: it was taken out of the bank, so the bank shows it too
  receipt_sha    text,
  no_proof_why   text,
  needs_second   boolean NOT NULL,
  second_why     text NOT NULL,
  entered_by     text NOT NULL,
  entered_ip     text,
  entered_at     timestamptz NOT NULL DEFAULT now(),
  approved_by    text, approved_at timestamptz,
  refused_by     text, refused_at timestamptz, refused_why text,
  undone_by      text, undone_at timestamptz, undone_why text,
  CHECK (kind = 'paid' OR (paid_to IS NULL AND invoice_number IS NULL)),
  CHECK (kind = 'put_in' OR NOT from_bank),
  CHECK (kind <> 'paid' OR receipt_sha IS NOT NULL OR no_proof_why IS NOT NULL),
  CHECK (approved_by IS NULL OR refused_by IS NULL),
  CHECK (approved_by IS NULL OR lower(approved_by) <> lower(entered_by)),
  CHECK ((refused_by IS NULL) = (refused_why IS NULL)),
  CHECK ((undone_by IS NULL) = (undone_why IS NULL))
);
CREATE INDEX IF NOT EXISTS cash_box_move_box_idx ON cash_box_move (box, on_day);
-- What Finance made of cash paid out: a cost in the cost book, and with a
-- supplier the payment of that bill; or the payment of a bill that was in the
-- book already. Whether it still stands is read from those rows, so a cost that
-- is undone or turned down puts the purchase back on Finance's list by itself.
CREATE TABLE IF NOT EXISTS cash_box_cost (
  id         bigserial PRIMARY KEY,
  move_id    bigint NOT NULL REFERENCES cash_box_move(id),
  entry_id   bigint REFERENCES cost_entry(id),
  payment_id bigint REFERENCES supplier_payment(id),
  by_whom    text NOT NULL,
  at         timestamptz NOT NULL DEFAULT now(),
  CHECK (entry_id IS NOT NULL OR payment_id IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS cash_box_cost_move_idx ON cash_box_cost (move_id, id DESC);
CREATE INDEX IF NOT EXISTS cash_box_cost_entry_idx ON cash_box_cost (entry_id);
CREATE INDEX IF NOT EXISTS cash_box_cost_payment_idx ON cash_box_cost (payment_id);
-- A count of the box, by notes and coins. `expected` is the count before it and
-- everything RECORDED since; the first count of a box has nothing to be compared
-- with, and says so by an empty expected. `recent` names what was recorded in
-- the ten minutes before the count: an entry saved in the same second is then
-- neither lost between two counts nor in both (api/cash_box.js).
CREATE TABLE IF NOT EXISTS cash_box_count (
  id         bigserial PRIMARY KEY,
  box        text NOT NULL,
  counted_on date NOT NULL,
  pieces     jsonb NOT NULL,                        -- {"1000": 3, "0.25": 2}
  total      numeric(12,2) NOT NULL CHECK (total >= 0),
  expected   numeric(12,2),                         -- empty on a first count: nothing to compare it with
  came_in    numeric(12,2),                         -- since the count before it
  went_out   numeric(12,2),
  difference numeric(12,2),
  why        text,
  counted_by text NOT NULL,                         -- who had the notes in hand
  recent     text[] NOT NULL DEFAULT '{}',
  entered_by text NOT NULL,
  entered_ip text,
  entered_at timestamptz NOT NULL DEFAULT now(),
  undone_by  text, undone_at timestamptz, undone_why text,
  CHECK ((expected IS NULL) = (difference IS NULL) AND (expected IS NULL) = (came_in IS NULL) AND (expected IS NULL) = (went_out IS NULL)),
  CHECK (difference IS NULL OR difference = total - expected),
  CHECK (difference IS NULL OR difference = 0 OR why IS NOT NULL),
  CHECK ((undone_by IS NULL) = (undone_why IS NULL))
);
-- A line typed after a count, for the day of that count: only a person knows if
-- the money was in the box already. The last answer for a line stands.
CREATE TABLE IF NOT EXISTS cash_box_seen (
  id       bigserial PRIMARY KEY,
  count_id bigint NOT NULL REFERENCES cash_box_count(id),
  key      text NOT NULL,                           -- the line, as api/cash_box.js names it
  was_in   boolean NOT NULL,
  by_whom  text NOT NULL,
  at       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS cash_box_seen_idx ON cash_box_seen (count_id, key, id DESC);
CREATE INDEX IF NOT EXISTS cash_box_count_box_idx ON cash_box_count (box, id DESC) WHERE undone_at IS NULL;

-- 4. Who had a card machine, from day to day, as the office knows it. It is
-- asked only where the Google Sheet names no driver (card_payment.emirates_id
-- is empty): what the sheet says stands. The payments themselves are read again
-- from the sheet every hour, so nothing is written on them; whose they are is
-- worked out where they are read (src/card_holder.js).
CREATE TABLE IF NOT EXISTS card_machine_hold (
  id          bigserial PRIMARY KEY,
  terminal_id text NOT NULL,
  person_id   bigint NOT NULL REFERENCES driver(id),
  from_day    date NOT NULL,
  to_day      date,                                 -- empty: the driver still has it
  note        text,
  set_by      text NOT NULL,
  set_at      timestamptz NOT NULL DEFAULT now(),
  undone_by   text, undone_at timestamptz, undone_why text,
  CHECK (to_day IS NULL OR to_day >= from_day),
  CHECK ((undone_by IS NULL) = (undone_why IS NULL))
);
CREATE INDEX IF NOT EXISTS card_machine_hold_idx ON card_machine_hold (terminal_id, from_day) WHERE undone_at IS NULL;
CREATE INDEX IF NOT EXISTS card_machine_hold_person_idx ON card_machine_hold (person_id) WHERE undone_at IS NULL;

-- 5. One bank line may be several rows of ours that add up to it: twenty
-- salaries in one transfer, a hotel's one payment for two invoices. Each row is
-- a match of its own, `part` counts them, and one row of ours still answers one
-- line (bank_match_target_uq, schema_v171). The old index said one line, one match.
ALTER TABLE bank_match ADD COLUMN IF NOT EXISTS part int NOT NULL DEFAULT 1;
DROP INDEX IF EXISTS bank_match_line_uq;
CREATE UNIQUE INDEX IF NOT EXISTS bank_match_line_part_uq ON bank_match (line_id, part) WHERE undone_at IS NULL;

-- 6. Nothing edited, nothing deleted; an answer is given once. Two records
-- found to be one person move their rows with them (src/pay/fold.js).
CREATE OR REPLACE FUNCTION cash_box_keep() RETURNS trigger LANGUAGE plpgsql AS $f$
DECLARE a jsonb; b jsonb; may text[]; k text;
BEGIN
  IF TG_OP = 'DELETE' THEN
    /* A number goes only with its entry, and nothing in the app deletes one. */
    IF TG_TABLE_NAME = 'cash_receipt' THEN
      IF NOT EXISTS (SELECT 1 FROM driver_ledger l WHERE l.id = (to_jsonb(OLD) ->> 'entry_id')::bigint) THEN RETURN OLD; END IF;
    END IF;
    RAISE EXCEPTION 'a % row is never deleted: take it back with a reason', TG_TABLE_NAME USING ERRCODE = 'P0001';
  END IF;
  may := CASE TG_TABLE_NAME
    WHEN 'ledger_ask' THEN ARRAY['approved_by', 'approved_at', 'refused_by', 'refused_at', 'refused_why', 'entry_id']
    WHEN 'cash_box_move' THEN ARRAY['approved_by', 'approved_at', 'refused_by', 'refused_at', 'refused_why', 'undone_by', 'undone_at', 'undone_why']
    WHEN 'cash_box_count' THEN ARRAY['undone_by', 'undone_at', 'undone_why']
    WHEN 'card_machine_hold' THEN ARRAY['undone_by', 'undone_at', 'undone_why']
    ELSE ARRAY[]::text[] END;
  a := to_jsonb(OLD) - may; b := to_jsonb(NEW) - may;
  IF TG_TABLE_NAME IN ('ledger_ask', 'card_machine_hold') THEN a := a - 'person_id'; b := b - 'person_id'; END IF;
  IF a IS DISTINCT FROM b THEN
    RAISE EXCEPTION 'a % row is never edited: take it back and enter it again', TG_TABLE_NAME USING ERRCODE = 'P0001';
  END IF;
  a := to_jsonb(OLD); b := to_jsonb(NEW);
  FOREACH k IN ARRAY may LOOP
    IF a->>k IS NOT NULL AND a->>k IS DISTINCT FROM b->>k THEN
      RAISE EXCEPTION 'that was already answered: it cannot be answered twice' USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  RETURN NEW;
END $f$;
DO $t$ DECLARE x text; BEGIN
  FOREACH x IN ARRAY ARRAY['ledger_ask', 'cash_receipt', 'cash_box_setting', 'cash_box_move', 'cash_box_cost', 'cash_box_count', 'cash_box_seen', 'card_machine_hold'] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS %I ON %I', x || '_keep', x);
    EXECUTE format('CREATE TRIGGER %I BEFORE UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION cash_box_keep()', x || '_keep', x);
  END LOOP;
END $t$;
