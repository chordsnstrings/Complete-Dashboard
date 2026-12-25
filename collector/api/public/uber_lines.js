/* THE LINES OF UBER'S WEEKLY STATEMENT, IN PLAIN WORDS.
   ──────────────────────────────────────────────────────────────────────────
   Uber files its statement as a tree of codes: `little_fare` inside `fare`
   inside `your_earnings`. Revenue by platform printed the codes themselves,
   "Uber: little fare" and "transport fare charges reserve reservation fee
   coupled" (audit of 2026-12-19). One list of names, here, for every page that
   prints a line of that tree. The codes are the ones production filed over
   Aug to Dec 2026; a code not on the list prints its own words, and `known`
   says so.

   TWO REPORTS, ONE WEEK. Uber answers on two surfaces. `your_earnings` is the
   weekly statement. `earnings` (its children are net_fare, tip, tax) is the
   payments feed, which holds what was not yet paid out on the day it was read
   (CAL-M1, test/cal_rollups.test.mjs). For a week with both, the feed repeats
   part of the statement, and adding the two counted that part twice (CAL-M8
   is the same fault on another page). `linesTree` keeps the feed apart. */

const NAMES = {
  your_earnings: 'Earnings after Uber’s fee',
  fare: 'Fares',
  little_fare: 'Base fare',
  surge: 'Surge',
  wait_time: 'Wait time',
  transport_fare_charges_via_wait_time: 'Wait time at stops',
  cancellation: 'Cancellation fees',
  transport_fare_cancellation_extra_waiting: 'Waiting before a cancellation',
  transport_fare_charges_reserve_reservation_fee_coupled: 'Reservation fees',
  business_products_surcharge: 'Business trip surcharge',
  adjustment: 'Fare corrections',
  intermediary_fare_spot_driver_adjust_up: 'Fare raised by the driver’s offer',
  service_fee: 'Platform Commission',
  tip: 'Tips',
  taxes_earnings: 'VAT and taxes',
  tax_on_service_fee: 'VAT on commission',
  tax_earnings: 'Other tax',
  intermediary_charges_ams_airport_surcharge_driver_tax: 'Tax on the airport surcharge',
  other_earnings: 'Other earnings',
  other_fees: 'Other fees',
  promotion: 'Promotions',
  fare_split_fee: 'Split-fare fees',
  intermediary_misc_unknown: 'A fee Uber does not name',
  intermediary_misc_charge_cancellation_penalty: 'Cancellation penalties',
  reimbursements_expenses: 'Refunds and expenses',
  refunds: 'Refunds',
  toll: 'Salik and toll refunds',
  sharjah_city_surcharge: 'Sharjah surcharge',
  airport_fee_partner: 'Airport fees',
  expenses: 'Expenses',
  paid_to_third_parties: 'Paid to third parties',
  region_or_city_fee: 'City fee',
  post_trip_misc_adjustments: 'Corrections after the trip',
  paid_to_uber: 'Paid to Uber',
  payouts: 'Taken before the settlement',
  cash_collected: 'Cash collected by drivers',
  earnings: 'Uber’s payments feed: earnings not yet paid out',
  net_fare: 'Fares after Uber’s fee',
};
const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s);
export const known = (code) => Object.hasOwn(NAMES, String(code));
export const lineName = (code) => (known(code) ? NAMES[code] : cap(String(code ?? '').replace(/_/g, ' ')));

/** The tree in reading order: [{code, name, amount, accounts, depth, leaf, gap?, platform}].
    `apart` is the payments feed where the weekly statement covers the same
    platform; it is not in `total`. A child whose parent was not filed is
    listed at the top, so no line is lost. */
export function linesTree(components) {
  const rows = (components || []).filter((c) => Number.isFinite(Number(c.amount)));
  const out = [], apart = [], seen = new Set();
  const mainOf = new Set(rows.filter((c) => c.category === 'your_earnings').map((c) => c.platform));
  const kids = (c) => rows.filter((x) => x.platform === c.platform && x.parent === c.category && x !== c && !seen.has(x));
  const has = new Set(rows.map((c) => `${c.platform}|${c.category}`));
  const big = (a, b) => Math.abs(b.amount) - Math.abs(a.amount);
  const walk = (list, depth, to) => [...list].sort(big).forEach((c) => {
    if (seen.has(c)) return;
    seen.add(c);
    const k = kids(c);
    to.push({ platform: c.platform, code: c.category, name: lineName(c.category), amount: Number(c.amount),
      accounts: c.driver_accounts ?? c.drivers ?? null, depth, leaf: !k.length });
    walk(k, depth + 1, to);
    /* What the parent holds that its children do not: Uber files both and
       does not itemize the difference. A line of its own, so the statement
       adds up to the row above it. A dirham of rounding is not a line. */
    const gap = k.length ? Math.round((Number(c.amount) - k.reduce((a, x) => a + Number(x.amount), 0)) * 100) / 100 : 0;
    if (Math.abs(gap) >= 1) to.push({ platform: c.platform, code: null, name: 'Difference Uber does not itemize', amount: gap, accounts: null, depth: depth + 1, leaf: false, gap: true });
  });
  const roots = rows.filter((c) => c.parent == null || !has.has(`${c.platform}|${c.parent}`));
  const feed = (c) => c.category === 'earnings' && mainOf.has(c.platform);
  /* The statement first: a code both reports carry keeps its children there. */
  walk(roots.filter((c) => !feed(c)), 0, out);
  walk(roots.filter(feed), 0, apart);
  return { lines: out, apart, total: Math.round(out.filter((l) => l.depth === 0).reduce((a, l) => a + l.amount, 0) * 100) / 100 };
}
