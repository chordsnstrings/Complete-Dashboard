/* The words for how a booking ended and how it was paid.
   ─────────────────────────────────────────────────────────────────────────
   The register of every booking printed the providers' own codes:
   "rider_cancelled", "driver_did_not_respond", "braintree", "kcp pg",
   "derivative", "posted-for-salary" (the audit of 2026-12-25, trips 0). A
   reader who does not write software cannot tell a card payment from a hotel
   bill in that list, and 23 payment codes on one chart hide the one thing the
   chart is for: who is holding the money.

   Two rules:
   · The words for an outcome are the ones Fleet activity counts by
     (overview.js OUTCOMES), so a row can be found under its own total.
   · A code nobody has explained is not explained here either. Uber files
     "offline" on a fifth of its bookings and documents it nowhere
     (docs/COVERAGE.md), so where that money sits is "to be confirmed", and not
     a guess. The code itself is always on the cell's hover text.

   Codes read off production on 2026-12-25, April 2025 to December 2026. */
import { sentence, sourceLabel, countOf } from './ui.js';
import { fmt } from './charts.js';
import { T } from './terms.js';

const plain = (raw) => sentence(String(raw || '').replace(/[_-]+/g, ' ').trim());
/* Bolt marks a booking it offered as a backup; that says how it was offered and
   not how it ended (api/cancellation_sql.js). */
const bare = (status) => String(status || '').trim().toLowerCase().replace(/^optional_ride_/, '');

const ENDED = {
  completed: 'Completed', finished: 'Completed', complete: 'Completed', closed: 'Completed', delivered: 'Completed',
  rider_cancelled: 'Cancelled by rider', client_cancelled: 'Cancelled by rider', client_did_not_show: 'Rider did not show',
  driver_cancelled: 'Cancelled by driver', driver_cancelled_after_accept: 'Cancelled by driver',
  driver_did_not_respond: 'Offer not answered', driver_rejected: 'Offer declined', offer_rejected: 'Offer declined', rejected: 'Offer declined',
  cancelled: 'Cancelled, reason not given', canceled: 'Cancelled, reason not given',
  started: 'In progress', driving_with_client: 'In progress', accepted: 'In progress', fare_split: 'Split fare',
};
export const outcomeWord = (status, outcome) => ENDED[bare(status)]
  || (status ? plain(bare(status)) : outcome === 'completed' ? 'Completed' : outcome === 'not_completed' ? 'Cancelled' : null);
/* Under way, and so without a fare yet for a reason of its own. */
export const underWay = (status) => ENDED[bare(status)] === 'In progress';

/* ── how it was paid ──────────────────────────────────────────────────────── */
const PAID = {
  braintree: 'Card in the app', zaakpay: 'Card in the app', kcp_pg: 'Card in the app', card: 'Card', credit_card: 'Card',
  apple_pay: 'Apple Pay', google_pay: 'Google Pay', paypal: 'PayPal', alipay2: 'Alipay', upi: 'UPI', stored_value: 'Uber balance',
  digital: 'Digital wallet', cash: 'Cash', 'cash-driver': 'Cash', 'cash-supervisor': 'Cash to a supervisor',
  'pos-driver': 'Card machine', 'pos-supervisor': 'Card machine (supervisor)',
  'room-charge': 'Charged to the room', 'hotel-charge': 'Charged to the hotel', 'posted-for-salary': 'Set against salary',
  'foc-complimentary': 'Free of charge', foc: 'Free of charge', complimentary: 'Free of charge',
  offline: 'Outside the Uber app', derivative: 'Uber adjustment', business: 'Company account',
};
export function paidBy(platform, code) {
  const c = String(code || '').trim().toLowerCase();
  if (!c) return null;
  if (c === 'in_app' || c === 'cashless') return platform ? `In the ${sourceLabel(platform)} app` : 'In the app';
  return PAID[c] || plain(c);
}
export const isFree = (code) => PAID[String(code || '').trim().toLowerCase()] === 'Free of charge';

/* The names are those of How riders paid (api/analytics_routes.js METHOD), so
   one way of paying has one name on every page.
   The lines a cashier would keep, in the order the money is found: with a
   platform, with a hotel, in the bank, with a driver, in the office. `where` is
   where the fare sits UNTIL somebody pays it over; the names are terms.js's. */
export const PAY_LINES = [
  { key: 'card', label: 'Card through the platform', where: `${T.AR_PLATFORMS}, until it pays us` },
  { key: 'wallet', label: 'Apple Pay, Google Pay, PayPal and other wallets', where: `${T.AR_PLATFORMS}, until it pays us` },
  { key: 'app', label: 'In the Bolt or Yango app (card or wallet, not said)', where: `${T.AR_PLATFORMS}, until it pays us` },
  { key: 'offline', label: 'Paid outside the Uber app', where: 'To be confirmed: Uber files these as \u201coffline\u201d and does not explain it' },
  { key: 'adjust', label: 'Uber adjustment (split fare or credit)', where: `${T.AR_PLATFORMS}, until it pays us` },
  { key: 'company', label: 'Company account in the Bolt app', where: `${T.AR_PLATFORMS}, until it pays us` },
  { key: 'cash', label: 'Cash to the driver', where: `${T.CASH_DRIVERS}, until it is handed in` },
  { key: 'supervisor', label: 'Cash to a supervisor', where: T.CASH_OFFICE },
  { key: 'machine', label: 'Card machine in the car', where: `${T.CARD_SETTLEMENTS}, until the card company pays us` },
  { key: 'hotel', label: 'Billed to a hotel or company', where: T.AR_HOTELS },
  { key: 'salary', label: 'Taken from a staff salary', where: T.AR_HOTELS },
  { key: 'free', label: 'Free of charge', where: 'Nobody pays: no fare' },
  { key: 'other', label: 'Other codes', where: 'To be confirmed: the platform does not explain the code' },
  { key: 'none', label: 'Payment not recorded', where: 'Not known: the booking says nothing about payment' },
];
const LINE_OF = {
  braintree: 'card', zaakpay: 'card', kcp_pg: 'card', card: 'card', credit_card: 'card',
  apple_pay: 'wallet', google_pay: 'wallet', paypal: 'wallet', alipay2: 'wallet', digital: 'wallet', upi: 'wallet', stored_value: 'wallet', wallet: 'wallet',
  in_app: 'app', cashless: 'app', offline: 'offline', derivative: 'adjust', business: 'company',
  cash: 'cash', 'cash-driver': 'cash', 'cash-supervisor': 'supervisor', 'pos-driver': 'machine', 'pos-supervisor': 'machine',
  'room-charge': 'hotel', 'hotel-charge': 'hotel', 'posted-for-salary': 'salary', salary: 'salary',
  'foc-complimentary': 'free', foc: 'free', complimentary: 'free',
};
export const payLineOf = (code) => (code ? LINE_OF[String(code).trim().toLowerCase()] || 'other' : 'none');

/* /api/mix/detail?by=payment → one row per line above that occurred, and a
   total that is every booking of the window, the ones with no payment type
   included: the old chart was two bookings short of its own page. */
export function payLines(detail) {
  const by = new Map();
  const add = (key, g) => {
    const cur = by.get(key) || { key, n: 0, priced: 0, revenue: null, codes: new Set() };
    cur.n += +g.n || 0; cur.priced += +g.priced_n || 0;
    if (g.revenue != null) cur.revenue = (cur.revenue || 0) + Number(g.revenue);
    if (g.label) cur.codes.add(g.label);
    by.set(key, cur);
  };
  (detail?.groups || []).forEach((g) => add(payLineOf(g.label), g));
  if (+detail?.unlabelled_trips) add('none', { n: detail.unlabelled_trips, priced_n: detail.unlabelled_priced_n, revenue: detail.unlabelled_revenue });
  const rows = PAY_LINES.filter((l) => by.has(l.key)).map((l) => ({ ...l, ...by.get(l.key), codes: [...by.get(l.key).codes] }))
    .sort((a, b) => (b.revenue || 0) - (a.revenue || 0) || b.n - a.n);
  const sum = (k) => rows.reduce((a, r) => a + (r[k] || 0), 0);
  return { rows, total: { n: sum('n'), priced: sum('priced'), revenue: rows.some((r) => r.revenue != null) ? sum('revenue') : null } };
}

/* How many finished bookings of these dates name no driver, by channel: their
   fare is in Gross Revenue and in nobody's pay until somebody finds out who
   drove. Said beside the list, because the way to them is the list's filter. */
export const noDriverWords = (x) => (x.n ? `${countOf(x.n, 'finished booking')} in these dates ${x.n === 1 ? 'names' : 'name'} no driver, so ${x.n === 1 ? 'its' : 'their'} money is in nobody\u2019s pay: ${x.by_channel.map((c) => `${sourceLabel(c.platform)} ${fmt(c.n)}`).join(', ')}.`
  : 'Every finished booking in these dates names its driver.');
