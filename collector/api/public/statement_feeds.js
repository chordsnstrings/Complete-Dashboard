/* THE DATA FEEDS, ONE NAME AND ONE SENTENCE EACH (docs/MASTER-PLAN.md Stage 3,
   2026-12-25).
   ─────────────────────────────────────────────────────────────────────
   WHAT WAS WRONG. "Provider statements" and "Where a figure came from" printed
   the store's own words for a feed and for what it holds: "uber graphql
   breakdown · payout", "uber rest payments · component" (UI audit 2026-12-24,
   receipts 3 and 4, provenance 3). Nobody at a desk knows which of those is a
   fare. And each page said for itself whether a feed counts, from a rule that
   had moved: Uber's fares were "held out" of a headline that is built on them.

   WHAT THIS IS. The words, once, for both pages. `used` is what the Net Revenue
   calculation reads (api/where_money_routes.js, readFleet), not a guess:
     Gross Revenue        every platform's fares, trip by trip
     Platform Commission  Uber: the fee on each trip, and the VAT on it from the
                          daily fleet statement · Bolt: its orders · Yango: its
                          account ledger
     Tips, tolls, refunds Uber: the daily fleet statement · Bolt: its orders ·
                          Yango: its account ledger
   A payout is what is left of the same trips after the cash the drivers kept,
   so it is never added to them. */
import { T } from './terms.js';

export const KIND = {
  fare: { name: 'Gross Revenue (per trip)', holds: 'What riders were charged, trip by trip' },
  payout: { name: 'Payout statement', holds: 'What the platform says it paid for a day or a week' },
  component: { name: 'Payout statement line', holds: 'One named line inside a payout: fare, fee, tip' },
  ledger: { name: 'Yango account ledger', holds: 'Fees and credits between the fleet and Yango' },
  statement: { name: 'Statement we imported', holds: 'A month typed in from a statement the platform no longer serves' },
};
export const kindName = (k) => KIND[k]?.name || 'Another kind of amount';

/* `uber_fleet_statement` is not in the two answers: those rows are read from the
   account statements, and the trail names it because Net Revenue uses it. */
const FEED = {
  uber_trips: { name: 'Uber trip export', used: 'Yes', why: `${T.GROSS_REVENUE}, and Uber’s fee on each trip` },
  uber_fleet_statement: { name: 'Uber daily fleet statement', used: 'Yes', why: 'The VAT on Uber’s fee, tips and refunds' },
  uber_graphql_breakdown: { name: 'Uber daily earnings report', used: 'No', why: 'A payout: what is left of the same trips after the cash drivers kept' },
  uber_components: { name: 'Uber weekly payment lines', used: 'No', why: 'Inside a payout' },
  uber_rest_payments: { name: 'Uber payments feed', used: 'No', why: 'Mostly the week Uber has not settled yet; the trips are counted instead' },
  hotel_trip_report: { name: 'Hotel trip report', used: 'Yes', why: `${T.GROSS_REVENUE}; the hotel channel keeps no commission` },
  bolt_order_history: { name: 'Bolt orders', used: 'Yes', why: `${T.GROSS_REVENUE}, Bolt’s commission, tips and tolls` },
  yango_orders: { name: 'Yango orders', used: 'Yes', why: T.GROSS_REVENUE },
  yango_park_ledger: { name: 'Yango ledger', used: 'In part', why: 'Only its fee, tip and toll lines; the rest moves money between accounts' },
  yango_driver_summary: { name: 'Yango weekly driver summary', used: 'No', why: 'A payout: what is left of the same trips after the cash drivers kept' },
  statement_import: { name: 'Statement we imported', used: 'No', why: 'For months the platforms no longer serve; the trips are counted instead' },
};
/** A feed the page has not met is named in plain words, with nothing claimed about it. */
export const feedOf = (code) => FEED[code] || { name: String(code || 'a feed with no name').replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase()), used: 'Not known', why: 'A new feed: nobody has said yet what it counts toward' };
export const feedName = (code) => feedOf(code).name;

/** Lines that hold each total and also the parts inside it have no sum. Only
    Uber's weekly lines do: its payments feed sends separate amounts. */
export const noSum = (source) => /_components$/.test(String(source || ''));
export const NO_SUM = 'each total and the parts inside it are all lines here, so a sum would count money twice';

/* YANGO'S OWN LEDGER LINES, once called "the operator ledger", which is also
   what the page called the fleet's own salary and advances book (finance 7).
   Moved here from finance.js so the audit trail reads the same names. */
const YANGO = { card: 'Fares paid by card', cash_collected: 'Fares paid in cash', platform_ride_fee: 'Yango’s commission', platform_mandatory_fee: 'Yango’s fixed fee a trip',
  platform_reposition_fee: 'Yango’s fee for sending a car to a busier area', platform_ride_vat: 'VAT on the commission', promotion_discount: 'Discounts Yango paid back',
  promotion_promocode: 'Promo codes Yango paid back', card_toll_road: 'Tolls (Salik) paid by riders', tip: 'Tips', compensation: 'Compensation' };
export const ledgerName = (c) => YANGO[c] || String(c || '').replace(/_/g, ' ').replace(/^./, (x) => x.toUpperCase());
