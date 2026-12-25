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
  TIPS_ADJUSTMENTS: 'Tips & Adjustments',
  NET_REVENUE: 'Net Revenue',
  NET_REVENUE_ALL: 'Net Revenue, all drivers',
  INVESTOR_REVENUE: 'Investor drivers’ revenue',
  INVESTOR_FEES: 'Investor fees',
  COST_OF_REVENUE: 'Cost of Revenue',
  CHARGING_COST: 'Charging cost',
  DRIVER_PAY: 'Driver pay',
  SALIK_PAID: 'Salik paid',
  AFTER_CHARGING: 'Net Revenue after charging cost',
  GROSS_PROFIT: 'Gross Profit',
  GROSS_MARGIN: 'Gross Margin',
  INCOME_STATEMENT: 'Income Statement',
  // ── where the money is ────────────────────────────────────────────────
  CASH_DRIVERS: 'Cash held by Drivers',
  CASH_OFFICE: 'Cash on Hand (office)',
  AR_PLATFORMS: 'Accounts Receivable: Platforms',
  AR_HOTELS: 'Accounts Receivable: Hotels & Corporate',
  SETTLED: 'Settled to the bank',
  CASH_COLLECTED: 'Cash collected by drivers',
  STILL_OWED: 'Still owed',
  TIER_BASE: 'Tier base',
});

export const DEF = Object.freeze({
  [T.GROSS_REVENUE]: 'What riders and hotels were charged for completed trips, before any platform commission.',
  [T.PLATFORM_COMMISSION]: 'What each platform kept: Uber’s service fee and the VAT on it, Bolt’s and Yango’s commission. The hotel channel keeps none.',
  [T.TIPS]: 'What riders added for the driver, as each platform files it.',
  [T.TOLLS]: 'Salik and toll roads the riders paid back through the platform.',
  [T.REFUNDS]: 'Refunds, reimbursements and platform corrections credited to the fleet.',
  [T.TIPS_ADJUSTMENTS]: 'Tips, Tolls (Salik) and Refunds & Adjustments together.',
  [T.NET_REVENUE]: 'Gross Revenue less Platform Commission, plus Tips, Tolls and Refunds: what the fleet keeps from the trips.',
  [T.NET_REVENUE_ALL]: 'Net Revenue from every driver’s trips, investor drivers included.',
  [T.INVESTOR_REVENUE]: 'Net Revenue from the trips of investor drivers. They keep it, so it is not the company’s.',
  [T.INVESTOR_FEES]: 'The fixed amount each investor driver owes the company for these dates, paid or not.',
  [T.COST_OF_REVENUE]: 'The direct cost of running the trips that FleetMirror holds: charging, driver pay, Salik the fleet pays.',
  [T.CHARGING_COST]: 'PowerDrive charging sessions, including the VAT paid on them (it goes to the government and is not reclaimed).',
  [T.DRIVER_PAY]: 'Salary recorded on Monthly payroll for these dates.',
  [T.SALIK_PAID]: 'Salik tolls the fleet itself pays.',
  [T.AFTER_CHARGING]: 'Net Revenue less the charging cost: the part of the statement below Net Revenue that can be measured today.',
  [T.GROSS_PROFIT]: 'Net Revenue less Cost of Revenue.',
  [T.GROSS_MARGIN]: 'Gross Profit as a share of Net Revenue.',
  [T.CASH_DRIVERS]: 'Cash fares drivers took, less what they handed in and what was paid by card.',
  [T.CASH_OFFICE]: 'Cash handed in to the office or taken by a supervisor, not banked yet.',
  [T.AR_PLATFORMS]: 'Earned on Uber, Bolt and Yango and not paid out yet.',
  [T.AR_HOTELS]: 'Rides charged to a hotel, a company or a staff salary and not paid yet.',
  [T.SETTLED]: 'What a platform or a hotel has paid the fleet for the trips of these dates.',
  [T.CASH_COLLECTED]: 'Fares riders paid the driver in cash.',
  [T.STILL_OWED]: 'Net Revenue of these dates that a platform or a hotel has not paid yet.',
  [T.TIER_BASE]: 'A driver’s revenue for the month after platform commission, with hotel trips at their fares. It decides the tier. Tips and tolls are not in it, so it is not Net Revenue.',
});

/* Retired money labels: a page that has moved to this list must not show
   them (test/terms.test.mjs). Kept here so the list and the rule live
   together. */
export const RETIRED = Object.freeze(['Riders paid', 'Platform fees', 'Earned', 'Net earnings', 'Accounted for',
  'Tips, tolls and adjustments', 'Plus tips and tolls', 'Fee or commission']);
