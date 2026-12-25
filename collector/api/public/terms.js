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
  // below Gross Profit (docs/MASTER-PLAN.md Stage 3)
  OPERATING_COSTS: 'Operating Costs',
  CAR_COSTS: 'Car costs',
  EMPLOYMENT_COSTS: 'Driver employment costs',
  FEE_COSTS: 'Card and bank fees',
  OFFICE_COSTS: 'Office costs',
  OPERATING_PROFIT: 'Operating Profit',
  OPERATING_MARGIN: 'Operating Margin',
  INCOME_STATEMENT: 'Income Statement',
  // ── where the money is ────────────────────────────────────────────────
  CASH_DRIVERS: 'Cash held by Drivers',
  CASH_OFFICE: 'Cash on Hand (office)',
  AR_PLATFORMS: 'Accounts Receivable: Platforms',
  AR_HOTELS: 'Accounts Receivable: Hotels & Corporate',
  // ── settlements: two questions, two names (audit of 2026-12-24: one word,
  //    'the bank', stood for three figures over the same thirty days) ─────
  SETTLEMENTS_FOR_TRIPS: 'Settlements for these trips',
  SETTLEMENTS_RECEIVED: 'Settlements received',
  CARD_SETTLEMENTS: 'Card-machine settlements',
  CASH_FARES: 'Cash fares',
  UNRECONCILED: 'Unreconciled Difference',
  BANK_STATEMENT: 'Bank statement',
  // ── what a platform reported against what we recorded ─────────────────
  EXPECTED_PAYOUT: 'Expected payout',
  PAYOUT_REPORT: 'Payout per Uber report',
  PAYOUT_VARIANCE: 'Payout variance',
  // ── rates ─────────────────────────────────────────────────────────────
  REVENUE_PER_TRIP: 'Revenue per Trip',
  REVENUE_PER_KM: 'Revenue per km',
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
  [T.DRIVER_PAY]: 'What the drivers were paid: one total a fleet and month, or one entry a driver on Monthly payroll. Never the two added.',
  [T.SALIK_PAID]: 'Salik tolls the fleet itself pays: the crossings on its statements, or one total a fleet and month.',
  [T.AFTER_CHARGING]: 'Net Revenue less the charging cost: the part of the statement below Net Revenue that can be measured today.',
  [T.GROSS_PROFIT]: 'Net Revenue less Cost of Revenue.',
  [T.GROSS_MARGIN]: 'Gross Profit as a share of Net Revenue.',
  [T.OPERATING_COSTS]: 'What the company spends beyond running the trips: cars, drivers’ papers, card and bank fees, the office. Every cost with its VAT.',
  [T.CAR_COSTS]: 'Insurance, registration, garage work, fines and the other costs of a car, except its charging and Salik.',
  [T.EMPLOYMENT_COSTS]: 'Visas, permits, medical insurance, housing and training: what a driver costs besides pay.',
  [T.FEE_COSTS]: 'What the bank keeps on card payments, from its own daily report, and its other charges.',
  [T.OFFICE_COSTS]: 'Rent, office staff, telephone, software and the rest of the office.',
  [T.OPERATING_PROFIT]: 'Gross Profit less Operating Costs. Shown once every line is in and the month is closed.',
  [T.OPERATING_MARGIN]: 'Operating Profit as a share of Net Revenue.',
  [T.CASH_DRIVERS]: 'Cash fares drivers took, less what they handed in and what was paid by card.',
  [T.CASH_OFFICE]: 'Cash handed in to the office or taken by a supervisor, not banked yet.',
  [T.AR_PLATFORMS]: 'Earned on Uber, Bolt and Yango and not paid out yet.',
  [T.AR_HOTELS]: 'Rides charged to a hotel, a company or a staff salary and not paid yet.',
  [T.SETTLEMENTS_FOR_TRIPS]: 'What the platforms and the card company report paying for the trips of these dates, whenever they paid it.',
  [T.SETTLEMENTS_RECEIVED]: 'What a platform reports it paid to the fleet inside these dates, for whichever trips it was.',
  [T.CARD_SETTLEMENTS]: 'Card payments taken on the drivers’ card machines, as Network International’s daily report lists them.',
  [T.CASH_FARES]: 'Fares riders paid the driver in cash, as each platform files them.',
  [T.UNRECONCILED]: 'Net Revenue less everything the places on this page account for. Every cause we can name has its own line.',
  [T.BANK_STATEMENT]: 'Not read by FleetMirror. Every settlement here is what a platform or the card company reports, not what the bank shows.',
  [T.EXPECTED_PAYOUT]: 'Uber’s net earnings plus tips and Salik refunds, less the cash its drivers took: what the payout should be.',
  [T.PAYOUT_REPORT]: 'What Uber’s daily report, driver by driver, says it paid out: after its commission and the cash the drivers kept.',
  [T.PAYOUT_VARIANCE]: 'The payout Uber reports less the payout we expected. A difference either way needs the same check.',
  [T.REVENUE_PER_TRIP]: 'Gross Revenue divided by the bookings that carry a fare.',
  [T.REVENUE_PER_KM]: 'Gross Revenue divided by the kilometers of the trips that report both a fare and a distance.',
});

/* THE ONE SENTENCE ABOUT THE BANK. FleetMirror has no bank feed, so no page
   may say a payment "reached the bank" or "was checked against the bank". Every
   page that shows a settlement prints this beside it. */
export const NO_BANK_FEED = 'not read by FleetMirror: every settlement here is what a platform or the card company reports, not what the bank shows';

/* Retired money labels: a page that has moved to this list must not show
   them (test/terms.test.mjs). Kept here so the list and the rule live
   together. */
export const RETIRED = Object.freeze(['Riders paid', 'Platform fees', 'Earned', 'Net earnings', 'Accounted for',
  'Tips, tolls and adjustments', 'Plus tips and tolls', 'Fee or commission']);
