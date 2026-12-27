/* ACCOUNTS RECEIVABLE: HOTELS & CORPORATE — one balance, as of today.
   ═══════════════════════════════════════════════════════════════════════
   The page that showed this debt added up to nothing. Read on 2026-12-24 over
   the last 30 days: a headline of AED 39,885.80 over 439 bookings, an ageing
   table of AED 275,159.72 over 2,687, a 0–30-day bucket of 41,415.80, and an
   "oldest debt" of 170 days over a table whose oldest row was 29. The headline
   and the table were filtered by the dates at the top of the page; the ageing
   was not. Money owed is a balance. It does not get smaller because a reader
   chose a shorter window.

   So: everything billed after the ride up to TODAY, less every booking a
   recorded hotel payment settled (sql/schema_v147.sql), and from that ONE set
   of bookings the balance, the ageing, the groups and the debtors — so the
   ageing adds up to the balance and the debtors add up to it too
   (test/receivables_balance.test.mjs). The window filters one thing only: how
   much was newly billed in it.

   TWO KINDS, KEPT APART. A booking charged to a room or a company is owed by
   that account; a booking posted for a salary deduction is owed by the
   employee it comes out of, and is collected on payday, not by an invoice.

   WHO OWES IT. The hotel system stopped sending the hotel's name with a
   booking in July 2026 (the feed's `hotel` field went; COVERAGE), so most of
   the hotel balance is on bookings that name nobody. That row says so in
   words and is never dressed up as a debtor called "(unnamed property)".

   A BOOKING WITH NO FARE is owed an unknown amount, not nothing: it is
   counted beside the balance and left out of the sum. */
import { dubaiToday } from '../src/card_notes.js';

const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
/* A ride no hotel payment had settled by the day asked about ($1). The payment's
   own day is read (Stage 10): asked about the last day of a month, a payment of
   the month after was taken off as well, so a balance "on 30 November" moved in
   December. For today nothing changes: no payment is dated later. */
export const UNPAID_SQL = `NOT EXISTS (SELECT 1 FROM hotel_payment_booking hb JOIN hotel_payment hp ON hp.id = hb.payment_id AND hp.paid_on <= $1::date
   WHERE hb.platform = trip_ext.platform AND hb.external_id = trip_ext.external_id)`;
const OPEN = UNPAID_SQL;
export const RECEIVABLE_GROUPS = {
  on_account: { label: 'Hotel and company accounts', billed_to: 'Hotel or company account' },
  salary: { label: 'Staff salary deductions', billed_to: 'The employee’s salary' },
};
export const NO_HOTEL_NAME = 'The hotel system stopped sending the hotel’s name with a booking in July 2026, so these bookings cannot be put under one hotel. '
  + 'Match them by date and booking number in the hotel portal.';
const BUCKETS = [['0–30 days', 0, 30], ['31–60 days', 31, 60], ['61–90 days', 61, 90], ['Over 90 days', 91, null]];
const DEBTOR = `CASE WHEN settlement_class = 'salary' THEN coalesce(nullif(btrim(driver_name), ''), '')
                     ELSE coalesce(nullif(btrim(partner_name), ''), nullif(btrim(partner_id), ''), '') END`;

export async function receivables(q, { from = null, to = null, platform = null, fleet = null, today = dubaiToday() } = {}) {
  const PF = 'AND ($2::text IS NULL OR platform = $2) AND ($3::text IS NULL OR fleet_id = $3)';
  const p = [today, platform, fleet];
  const age = (lo, hi) => `($1::date - local_day) >= ${lo}${hi == null ? '' : ` AND ($1::date - local_day) <= ${hi}`}`;
  const [open, billed, paid, fresh] = await Promise.all([
    q(`SELECT settlement_class AS grp, ${DEBTOR} AS debtor, max(partner_id) AS partner_id,
              (array_agg(driver_ext_id ORDER BY driver_ext_id) FILTER (WHERE driver_ext_id IS NOT NULL))[1] AS driver_ext_id,
              array_remove(array_agg(DISTINCT driver_ext_id), NULL) AS driver_ids,
              count(DISTINCT driver_ext_id)::int AS driver_accounts,
              count(*)::int AS trips, count(*) FILTER (WHERE has_fare)::int AS priced_trips,
              count(*) FILTER (WHERE has_fare AND price > 0)::int AS owing_trips,
              coalesce(sum(price) FILTER (WHERE has_fare), 0) AS amount,
              to_char(min(local_day) FILTER (WHERE has_fare AND price > 0), 'YYYY-MM-DD') AS oldest_owing,
              min(requested_at) AS oldest, max(requested_at) AS newest,
              ${BUCKETS.map(([, lo, hi], i) => `coalesce(sum(price) FILTER (WHERE has_fare AND ${age(lo, hi)}), 0) AS a${i},
              count(*) FILTER (WHERE has_fare AND price > 0 AND ${age(lo, hi)})::int AS n${i}`).join(',\n              ')}
         FROM trip_ext WHERE local_day <= $1::date AND is_booking AND is_receivable AND ${OPEN} ${PF}
        GROUP BY 1, 2`, p),
    /* Billed ever, per debtor, so a row can show what was paid off it. */
    q(`SELECT settlement_class AS grp, ${DEBTOR} AS debtor, coalesce(sum(price) FILTER (WHERE has_fare), 0) AS amount
         FROM trip_ext WHERE local_day <= $1::date AND is_booking AND is_receivable ${PF} GROUP BY 1, 2`, p),
    /* A payment names no platform or fleet; its bookings do. */
    q(`SELECT p.id, p.settlement_class AS grp, to_char(p.paid_on, 'YYYY-MM-DD') AS paid_on, to_char(p.covers_from, 'YYYY-MM-DD') AS covers_from,
              to_char(p.covers_to, 'YYYY-MM-DD') AS covers_to, p.reference, p.entered_by, p.amount::float AS payment,
              sum(hb.amount)::float AS amount, count(*)::int AS bookings
         FROM hotel_payment p JOIN hotel_payment_booking hb ON hb.payment_id = p.id
         JOIN trip t ON t.platform = hb.platform AND t.external_id = hb.external_id
        WHERE p.paid_on <= $1::date AND ($2::text IS NULL OR t.platform = $2) AND ($3::text IS NULL OR t.fleet_id = $3)
        GROUP BY p.id ORDER BY p.paid_on DESC, p.id DESC`, p),
    from && to ? q(`SELECT settlement_class AS grp, count(*)::int AS trips, count(*) FILTER (WHERE has_fare)::int AS priced_trips,
              coalesce(sum(price) FILTER (WHERE has_fare), 0) AS amount,
              coalesce(sum(price) FILTER (WHERE has_fare AND NOT ${OPEN}), 0) AS paid
         FROM trip_ext WHERE local_day BETWEEN $4::date AND $5::date AND local_day <= $1::date AND is_booking AND is_receivable ${PF}
        GROUP BY 1`, [...p, from, to]) : [],
  ]);
  const billedBy = new Map(billed.map((b) => [`${b.grp}|${b.debtor}`, r2(b.amount)]));
  const daysTo = (d) => (d ? Math.max(0, Math.round((Date.parse(today) - Date.parse(d)) / 864e5)) : null);
  const row = (x) => {
    const named = x.debtor !== '';
    const amount = x.priced_trips ? r2(x.amount) : null;
    const billedTotal = billedBy.get(`${x.grp}|${x.debtor}`) ?? null;
    return {
      settlement_class: x.grp, label: RECEIVABLE_GROUPS[x.grp]?.billed_to || x.grp,
      counterparty: named ? x.debtor : x.grp === 'salary' ? 'Employee not named on the booking' : 'Hotel not named on the booking',
      named, name_absent_reason: named ? null : x.grp === 'salary' ? 'the booking carries no driver name' : NO_HOTEL_NAME,
      partner_id: x.partner_id, driver_ext_id: x.driver_ext_id, driver_ids: x.driver_ids, driver_accounts: x.driver_accounts,
      trips: x.trips, priced_trips: x.priced_trips, owing_trips: x.owing_trips,
      billed: billedTotal, received: billedTotal == null || amount == null ? null : r2(billedTotal - amount), amount,
      oldest: x.oldest, newest: x.newest, oldest_on: x.oldest_owing, age_days: daysTo(x.oldest_owing),
      ageing: BUCKETS.map((_, i) => r2(x[`a${i}`])),
    };
  };
  const rows = open.map(row).sort((a, b) => (a.settlement_class < b.settlement_class ? -1 : a.settlement_class > b.settlement_class ? 1
    : (b.amount || 0) - (a.amount || 0)));
  /* AED 0.00 IS NOT A DEBTOR. A row whose bookings carry a fare of nought, or
     no fare at all, is kept but apart: the first is owed nothing, the second
     an amount nobody wrote down. */
  const owing = rows.filter((x) => (x.amount || 0) > 0);
  const nothing = rows.filter((x) => !((x.amount || 0) > 0));
  const groups = Object.entries(RECEIVABLE_GROUPS).map(([key, g]) => {
    const mine = owing.filter((x) => x.settlement_class === key);
    const all = rows.filter((x) => x.settlement_class === key);
    const got = paid.filter((x) => x.grp === key);
    const now = fresh.find((x) => x.grp === key);
    const old = mine.map((x) => x.oldest_on).filter(Boolean).sort()[0] || null;
    return { key, label: g.label, balance: r2(mine.reduce((a, x) => a + x.amount, 0)), bookings: mine.reduce((a, x) => a + x.owing_trips, 0),
      debtors: mine.filter((x) => x.named).length, unnamed: mine.some((x) => !x.named),
      received: r2(got.reduce((a, x) => a + x.amount, 0)), payments: got.length,
      last_received_on: got[0]?.paid_on || null,
      no_fare_bookings: all.reduce((a, x) => a + (x.trips - x.priced_trips), 0),
      oldest_on: old, oldest_days: daysTo(old),
      ageing: BUCKETS.map((_, i) => r2(mine.reduce((a, x) => a + x.ageing[i], 0))),
      new_billed: from && to ? r2(now?.amount || 0) : null, new_bookings: from && to ? (now?.priced_trips || 0) : null,
      new_still_owed: from && to ? r2((Number(now?.amount) || 0) - (Number(now?.paid) || 0)) : null };
  });
  const total = r2(groups.reduce((a, g) => a + g.balance, 0));
  const oldest = groups.map((g) => g.oldest_on).filter(Boolean).sort()[0] || null;
  const bk = (i) => ({ label: BUCKETS[i][0], from_days: BUCKETS[i][1], to_days: BUCKETS[i][2],
    trips: owing.length ? open.filter((x) => Number(x.amount) > 0).reduce((a, x) => a + x[`n${i}`], 0) : 0,
    counterparties: owing.filter((x) => x.ageing[i] > 0).length,
    amount: r2(owing.reduce((a, x) => a + x.ageing[i], 0)) });
  const anyTrip = open.reduce((a, x) => a + x.trips, 0);
  const anyPriced = open.reduce((a, x) => a + x.priced_trips, 0);
  return {
    as_of: today,
    /* Bookings billed after the ride and not one of them priced: the balance
       is not known. No such booking at all: it is a true nought. */
    total: anyTrip && !anyPriced ? null : total,
    total_absent_reason: anyTrip && !anyPriced ? `${anyTrip} bookings were billed after the ride and none of them carries a fare` : null,
    total_trips: owing.reduce((a, x) => a + x.owing_trips, 0), priced_trips: anyPriced,
    no_fare_trips: anyTrip - anyPriced, counterparties: owing.length,
    oldest_on: oldest, oldest_days: daysTo(oldest), ages_over_all_time: true,
    received: { total: r2(paid.reduce((a, x) => a + x.amount, 0)), payments: paid.length, last_on: paid[0]?.paid_on || null, list: paid.slice(0, 50) },
    window: from && to ? { from, to: to < today ? to : today, new_billed: r2(groups.reduce((a, g) => a + g.new_billed, 0)),
      new_bookings: groups.reduce((a, g) => a + g.new_bookings, 0), still_owed: r2(groups.reduce((a, g) => a + g.new_still_owed, 0)) } : null,
    groups, rows: owing, nothing_owed: nothing,
    ageing: { as_at: today, note: 'By the date of the ride. A booking leaves this list when a hotel payment recorded under Record settles it.',
      total_trips: owing.reduce((a, x) => a + x.owing_trips, 0), buckets: BUCKETS.map((_, i) => bk(i)) },
    shown: owing.length, truncated: false,
  };
}
