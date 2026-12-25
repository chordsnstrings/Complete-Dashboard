-- EACH CHARGING WALLET'S BALANCE, ONE ROW A DAY (docs/COMPANY-SYSTEM-PLAN.md
-- section 5.3; MASTER-PLAN stage 5).
--
-- The operator, 2026-12-25: "we top up the portal in powerdrive with money.
-- then the driver uses it. may be they didn't use 200 AED. that's already
-- paid for can be used. that's extra charging." What went into a wallet over
-- a month is the sessions it paid for plus its closing balance less its
-- opening one, so the balance at each month's edge has to be known — and
-- charging_user keeps ONE balance per customer, overwritten by every read
-- (src/sources/yocharge.js upsert). PowerDrive's customer record gives the
-- balance now and nothing else, so a day not kept is a day that cannot be
-- read back.
--
-- One row per wallet and Dubai day: the first reading of the day and the last.
-- The first reading of the 1st is the month's opening balance; the last of
-- the 31st its closing one; each says when it was read, because PowerDrive is
-- asked every three hours or so and a balance is only true at its reading.
-- Only wallets that are ours (watchedUsers: our fleet groups, or linked to one
-- of our people) are kept: a stranger's balance is not ours to hold.
-- No reader yet: this starts the record; stage 5 reads it.
CREATE TABLE IF NOT EXISTS charging_wallet_day (
  yc_user_id          text NOT NULL,
  day                 date NOT NULL,
  first_balance       numeric(12,2) NOT NULL,
  first_read_at       timestamptz NOT NULL,
  last_balance        numeric(12,2) NOT NULL,
  last_read_at        timestamptz NOT NULL,
  hold_amount         numeric(12,2),
  using_fleet_wallet  boolean,
  fleet_limit_used    numeric(12,2),
  PRIMARY KEY (yc_user_id, day),
  CHECK (last_read_at >= first_read_at)
);
CREATE INDEX IF NOT EXISTS charging_wallet_day_day_idx ON charging_wallet_day (day);
