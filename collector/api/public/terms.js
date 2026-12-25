/* ONE NAME FOR EACH THING (docs/REVAMP-PLAN.md §2–3, REV1).
   ─────────────────────────────────────────────────────────────────────
   The audit of 2026-12-24 found the fleet's revenue after commission under
   eight names with five values ("Earned", "Net earnings", "Accounted for",
   "Money placed on cars", …). The operator, 2026-12-25: "Let's make all
   numbers name the same." So a page does not type a money label: it imports
   it from here, with the one-line definition a reader sees under the figure
   or on hover. test/terms.test.mjs fails on a retired label in the files
   that have moved to this list.

   Plain data, no imports: safe for any page, the phone included, and free on
   the first screen (it is a few hundred bytes). */

export const T = Object.freeze({
  // ── the income statement ──────────────────────────────────────────────
  GROSS_REVENUE: 'Gross Revenue',
  PLATFORM_COMMISSION: 'Platform Commission',
  TIPS: 'Tips',
  TOLLS: 'Tolls (Salik)',
  REFUNDS: 'Refunds & Adjustments',
  NET_REVENUE: 'Net Revenue',
  COST_OF_REVENUE: 'Cost of Revenue',
  CHARGING_COST: 'Charging cost',
  DRIVER_PAY: 'Driver pay',
  SALIK_PAID: 'Salik paid',
  AFTER_CHARGING: 'Net Revenue after charging cost',
  GROSS_PROFIT: 'Gross Profit',
  GROSS_MARGIN: 'Gross Margin',
  INCOME_STATEMENT: 'Income Statement',
});

export const DEF = Object.freeze({
  [T.GROSS_REVENUE]: 'What riders and hotels were charged for completed trips, before any platform commission.',
  [T.PLATFORM_COMMISSION]: 'What each platform kept: Uber’s service fee and the VAT on it, Bolt’s and Yango’s commission. The hotel channel keeps none.',
  [T.TIPS]: 'What riders added for the driver, as each platform files it.',
  [T.TOLLS]: 'Salik and toll roads the riders paid back through the platform.',
  [T.REFUNDS]: 'Refunds, reimbursements and platform corrections credited to the fleet.',
  [T.NET_REVENUE]: 'Gross Revenue less Platform Commission, plus Tips, Tolls and Refunds: what the fleet keeps from the trips.',
  [T.COST_OF_REVENUE]: 'The direct cost of running the trips that FleetMirror holds: charging, driver pay, Salik the fleet pays.',
  [T.CHARGING_COST]: 'PowerDrive charging sessions, including the VAT paid on them (it goes to the government and is not reclaimed).',
  [T.DRIVER_PAY]: 'Salary recorded on Salary for these dates.',
  [T.SALIK_PAID]: 'Salik tolls the fleet itself pays.',
  [T.AFTER_CHARGING]: 'Net Revenue less the charging cost: the part of the statement below Net Revenue that can be measured today.',
  [T.GROSS_PROFIT]: 'Net Revenue less Cost of Revenue.',
  [T.GROSS_MARGIN]: 'Gross Profit as a share of Net Revenue.',
});

/* Retired money labels: a page that has moved to this list must not show
   them (test/terms.test.mjs). Kept here so the list and the rule live
   together. */
export const RETIRED = Object.freeze(['Riders paid', 'Platform fees', 'Earned', 'Net earnings', 'Accounted for',
  'Tips, tolls and adjustments', 'Plus tips and tolls', 'Fee or commission']);
