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
  RECOVERED_TRIPS: 'Recovered trips',
  COST_OF_REVENUE: 'Cost of Revenue',
  CHARGING_COST: 'Charging cost',
  DRIVER_PAY: 'Driver pay',
  END_OF_SERVICE: 'End of service',
  LAST_MONEY: 'Last money',
  SALIK_PAID: 'Salik paid',
  AFTER_CHARGING: 'Net Revenue after charging cost',
  GROSS_PROFIT: 'Gross Profit',
  GROSS_MARGIN: 'Gross Margin',
  DRIVER_GROSS_PROFIT: 'Driver Gross Profit',
  // below Gross Profit (docs/MASTER-PLAN.md Stage 3)
  OPERATING_COSTS: 'Operating Costs',
  CAR_COSTS: 'Vehicle costs',
  EMPLOYMENT_COSTS: 'Driver employment costs',
  FEE_COSTS: 'Card and bank fees',
  OFFICE_COSTS: 'Office costs',
  // the one line below the costs that can be above zero (Stage 10)
  CAR_SALES: 'Gain or loss on cars sold',
  OPERATING_PROFIT: 'Operating Profit',
  OPERATING_MARGIN: 'Operating Margin',
  // one car (docs/MASTER-PLAN.md Stage 7)
  CAR_GROSS_PROFIT: 'Car Gross Profit',
  CAR_PROFIT: 'Car Profit',
  INCOME_STATEMENT: 'Income Statement',
  // ── where the money is ────────────────────────────────────────────────
  CASH_DRIVERS: 'Cash held by drivers',
  CASH_DRIVER: 'Cash held by driver',
  CASH_DRIVER_FARES: 'Cash fares held by driver',
  CASH_OFFICE: 'Cash on Hand (office)',
  AR_PLATFORMS: 'Accounts Receivable: Platforms',
  AR_HOTELS: 'Accounts Receivable: Hotels & Corporate',
  STILL_OWED: 'Still owed',
  TIER_BASE: 'Tier base',
  // ── settlements: two questions, two names (audit of 2026-12-24: one word,
  //    'the bank', stood for three figures over the same thirty days) ─────
  SETTLEMENTS_FOR_TRIPS: 'Settlements for these trips',
  SETTLEMENTS_RECEIVED: 'Settlements received',
  CARD_SETTLEMENTS: 'Card-machine settlements',
  CASH_FARES: 'Cash fares',
  UNRECONCILED: 'Unreconciled Difference',
  BANK_STATEMENT: 'Bank statement',
  EBITDA: 'EBITDA',
  // ── what a platform reported against what we recorded ─────────────────
  EXPECTED_PAYOUT: 'Expected payout',
  PAYOUT_REPORT: 'Payout per Uber report',
  PAYOUT_VARIANCE: 'Payout variance',
  // ── rates ─────────────────────────────────────────────────────────────
  REVENUE_PER_TRIP: 'Revenue per Trip',
  REVENUE_PER_KM: 'Revenue per km',
  /* The same three over Net Revenue, and what a car earns on a day it earns.
     "Revenue per Trip" is Gross Revenue; these say Net, so two pages can never
     print two figures under one name. */
  NET_PER_TRIP: 'Net Revenue per Trip',
  NET_PER_KM: 'Net Revenue per km',
  NET_PER_HOUR: 'Net Revenue per Online Hour',
  NET_PER_CAR_DAY: 'Net Revenue per Car-Day',
  NET_PER_DAY: 'Net Revenue per day worked',
  MONTH_TARGET: 'Month target',
  // ── unauthorized trips ────────────────────────────────────────────────
  LOST_REVENUE: 'Estimated lost revenue',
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
  [T.RECOVERED_TRIPS]: 'Money received for unauthorized trips, in the month it arrived. No platform took a commission.',
  [T.COST_OF_REVENUE]: 'The direct cost of running the trips that FleetMirror holds: charging, driver pay, Salik the fleet pays.',
  [T.CHARGING_COST]: 'PowerDrive charging sessions, including the VAT paid on them (it goes to the government and is not reclaimed).',
  [T.DRIVER_PAY]: 'What the drivers were paid: one total a fleet and month, or one entry a driver, typed on Monthly payroll or written by an approved pay run. Never the two added.',
  [T.LAST_MONEY]: 'Everything due to a driver who leaves, in one figure: the last pay, end of service and leave not taken, less the advance, the deductions, the tolls and the cash of rides still held. A second person approves it, and what was kept back is written off the account in the same moment.',
  [T.END_OF_SERVICE]: 'What the law owes a driver when he leaves, for the years he served. It builds up day by day, and each month\u2019s part is a cost of that month. Leave he did not use is paid with it, and is a cost of the month he is paid.',
  [T.SALIK_PAID]: 'Salik tolls the fleet itself pays: the crossings on its statements less the tolls charged to drivers, or one total a fleet and month.',
  [T.AFTER_CHARGING]: 'Net Revenue less the charging cost: the part of the statement below Net Revenue that can be measured today.',
  [T.GROSS_PROFIT]: 'Net Revenue and Recovered trips, less Cost of Revenue.',
  [T.GROSS_MARGIN]: 'Gross Profit as a share of Net Revenue and Recovered trips.',
  [T.DRIVER_GROSS_PROFIT]: 'Net Revenue and Recovered trips of one driver, less their charging, their pay and the Salik the company bore on their trips.',
  [T.OPERATING_COSTS]: 'What the company spends beyond running the trips: cars, drivers’ papers, card and bank fees, the office. Every cost with its VAT.',
  [T.CAR_COSTS]: 'Lease, what the cars lose in value, insurance, registration, garage work, fines and the other costs of a car, except its charging and Salik.',
  [T.CAR_SALES]: 'What a car was sold for, less what it was worth in our books that day and what it cost to sell.',
  [T.EMPLOYMENT_COSTS]: 'Visas, permits, medical insurance, housing and training: what a driver costs besides pay.',
  [T.FEE_COSTS]: 'What the bank keeps on card payments, from its own daily report, and its other charges.',
  [T.CAR_GROSS_PROFIT]: 'What one car brought in, less charging it, the Salik it paid and the pay of its drivers for its days.',
  [T.CAR_PROFIT]: 'Car Gross Profit less the car’s own costs: lease, lost value, insurance, registration, garage and card-machine fees. Before office costs. Shown only when every line is recorded.',
  [T.OFFICE_COSTS]: 'Rent, office staff, telephone, software and the rest of the office.',
  [T.OPERATING_PROFIT]: 'Gross Profit less Operating Costs. Shown once every line is in and the month is closed.',
  [T.OPERATING_MARGIN]: 'Operating Profit as a share of Net Revenue and Recovered trips.',
  [T.CASH_DRIVERS]: 'Cash fares drivers took, less what they handed in and what was paid by card.',
  [T.CASH_DRIVER]: 'Cash fares and cash advances of one driver, less what he paid by card and handed in. At most, until a hand-in is recorded.',
  [T.CASH_DRIVER_FARES]: 'The cash fares in Cash held by driver, without the cash advances. This is what the limit for Uber cash trips is measured on.',
  [T.CASH_OFFICE]: 'Cash handed in to the office or taken by a supervisor, not banked yet.',
  [T.AR_PLATFORMS]: 'Earned on Uber, Bolt and Yango and not paid out yet.',
  [T.AR_HOTELS]: 'Rides charged to a hotel, a company or a staff salary and not paid yet.',
  [T.STILL_OWED]: 'Net Revenue of these dates that a platform or a hotel has not paid yet.',
  [T.TIER_BASE]: 'A driver’s revenue for the month after platform commission, with hotel trips at their fares. It decides the tier. Tips and tolls are not in it, so it is not Net Revenue.',
  [T.SETTLEMENTS_FOR_TRIPS]: 'What the platforms and the card company report paying for the trips of these dates, whenever they paid it.',
  [T.SETTLEMENTS_RECEIVED]: 'What a platform reports it paid to the fleet inside these dates, for whichever trips it was.',
  [T.CARD_SETTLEMENTS]: 'Card payments taken on the drivers’ card machines, as Network International’s daily report lists them.',
  [T.CASH_FARES]: 'Fares riders paid the driver in cash, as each platform files them.',
  [T.UNRECONCILED]: 'Net Revenue less everything the places on this page account for. Every cause we can name has its own line.',
  [T.BANK_STATEMENT]: 'The bank’s own list of what came in and what went out. A person loads it on Bank match and says what each line is.',
  [T.EBITDA]: 'Operating Profit before what the cars lose in value and the gain or loss on cars sold. Loan interest and corporate tax are not recorded here, so nothing was taken off for them.',
  [T.EXPECTED_PAYOUT]: 'Uber’s net earnings plus tips and Salik refunds, less the cash its drivers took: what the payout should be.',
  [T.PAYOUT_REPORT]: 'What Uber’s daily report, driver by driver, says it paid out: after its commission and the cash the drivers kept.',
  [T.PAYOUT_VARIANCE]: 'The payout Uber reports less the payout we expected. A difference either way needs the same check.',
  [T.REVENUE_PER_TRIP]: 'Gross Revenue divided by the bookings that carry a fare.',
  [T.NET_PER_TRIP]: 'Net Revenue divided by the completed trips it came from.',
  [T.NET_PER_KM]: 'Net Revenue divided by the kilometers of the trips that report a distance.',
  [T.NET_PER_HOUR]: 'Net Revenue divided by the hours drivers were online on Uber, over the drivers whose hours were measured.',
  [T.NET_PER_DAY]: 'Net Revenue of the drivers divided by the days they worked.',
  [T.NET_PER_CAR_DAY]: 'Net Revenue of the cars divided by the days on which a car earned.',
  [T.REVENUE_PER_KM]: 'Gross Revenue divided by the kilometers of the trips that report both a fare and a distance.',
  [T.MONTH_TARGET]: 'The Gross Revenue a driver is asked for in the month: an equal part of each day’s target on the days they were active, or the amount set for that driver.',
  [T.LOST_REVENUE]: 'What the distance would have earned at the fleet’s own fares for each km. An estimate: nobody owes it.',
});

/* EBITDA. Until Stage 7 nothing here said what a car lost in value, so
   Operating Profit was this figure already and one sentence said so. Stage 7
   put the loss of value into Vehicle costs and left that sentence standing, on the
   Income Statement and in the accountant's file: from the first car with a
   price it was false (Stage 10, 2026-12-25). Now the loss of value, and what a
   car was sold for above or below its books, are put back into Operating
   Profit. Without an Operating Profit there is none of it either. */
export const EBITDA_WHY = 'it is Operating Profit with what the cars lost in value put back, so it waits for Operating Profit';

/* THE ONE SENTENCE ABOUT THE BANK. FleetMirror has no bank feed. Since Stage 9
   a person can load a bank statement and match its lines (Bank match), so "not
   read by FleetMirror" stopped being true; but no figure on these pages is made
   of it. A page may say that the bank has a payment only for a matched line, and
   only Settlements received and Bank match do. Every other page that shows a
   settlement prints this beside it. */
export const NO_BANK_FEED = 'not read on this page: every settlement here is what a platform or the card company reports. Bank match says which of them the bank shows';

/* Retired money labels: a page that has moved to this list must not show
   them (test/terms.test.mjs). Kept here so the list and the rule live
   together. */
export const RETIRED = Object.freeze(['Riders paid', 'Platform fees', 'Earned', 'Net earnings', 'Accounted for',
  'Tips, tolls and adjustments', 'Plus tips and tolls', 'Fee or commission']);

/* ── THE OPERATIONS WORDS (side stage, 2026-12-25) ─────────────────────────
   Online time, Where cars wait and the phone's screen say the same six things
   and had eleven names for them: "Waiting between jobs" on one page and "Idle,
   between jobs" on the next were 13,874.7 and 5,811 hours, two measures under
   one name. A name here says what is counted. Two of them are not the audit's
   words, because the audit's would be untrue:
     · BOOKINGS per online hour, not trips: the server counts every Uber
       booking, the cancelled ones too (api/supply_routes.js);
     · hours ON A TRIP, not "with a passenger": the time runs from the request
       to the drop-off, so the drive to the rider is inside it. */
export const OPS = Object.freeze({
  TRIPS_COMPLETED: 'Trips Completed',
  COMPLETION_RATE: 'Completion Rate',
  CANCELLATION_RATE: 'Cancellation Rate',
  ACCEPTANCE_RATE: 'Acceptance Rate',
  DAYS_WORKED: 'Days worked',
  DISTANCE: 'Distance',
  RIDER_RATING: 'Rider rating',
  BOOKINGS: 'Bookings',
  LAST_BOOKING: 'Last booking',
  TRIPS_PER_DAY: 'Trips per day worked',
  BOOKINGS_PER_DAY: 'Bookings per day worked',
  AVERAGE_DISTANCE: 'Average trip distance',
  TRACKED_KM: 'Tracked km',
  TRACKER_JOURNEYS: 'Tracker journeys',
  CARS_USED: 'Cars used',
  DRIVERS_OUT: 'Drivers out',
  ACTIVE_CARS: 'Active Cars',
  ACTIVE_DRIVERS: 'Active Drivers',
  PER_ACTIVE_CAR: 'Bookings per Active Car',
  ALERTS: 'Driving alerts',
  ALERT_RATE: 'Driving alerts per 100 km',
  UNAUTHORIZED: 'Unauthorized trips',
  UTILIZATION: 'Utilization',
  IDLE_TIME: 'Idle Time',
  ONLINE_HOURS: 'Online Hours',
  HOURS_ON_TRIP: 'Hours on a trip',
  PER_ONLINE_HOUR: 'Bookings per Online Hour',
  DRIVER_WAIT: 'Driver wait between trips',
  CAR_WAIT: 'Car wait between trips',
  MEDIAN_WAIT: 'Median wait between trips',
  NO_AREA: 'Area not recorded',
  UNNAMED_AREA: 'Unnamed area',
});
export const OPS_DEF = Object.freeze({
  [OPS.TRIPS_COMPLETED]: 'Bookings the platform says were driven to the end. A cancelled booking is a booking, not a trip.',
  [OPS.COMPLETION_RATE]: 'Trips Completed as a share of the bookings whose ending is known.',
  [OPS.CANCELLATION_RATE]: 'Bookings that did not complete, as a share of the bookings whose ending is known.',
  [OPS.ACCEPTANCE_RATE]: 'Offers a driver took as a share of the offers sent, as the platform reports it.',
  [OPS.DAYS_WORKED]: 'Dubai days with at least one booking.',
  [OPS.DISTANCE]: 'Kilometers of the trips that report a distance. The drive to the rider is not in it.',
  [OPS.RIDER_RATING]: 'The platform’s own rating of the driver, out of 5.',
  [OPS.BOOKINGS]: 'Every request a platform or a hotel sent that a driver took, driven to the end or not.',
  [OPS.LAST_BOOKING]: 'The newest booking of any platform, driven to the end or not.',
  [OPS.TRIPS_PER_DAY]: 'Trips Completed divided by the days worked.',
  [OPS.BOOKINGS_PER_DAY]: 'Bookings divided by the days worked.',
  [OPS.AVERAGE_DISTANCE]: 'Distance divided by the trips that report one.',
  [OPS.TRACKED_KM]: 'Kilometers the tracker in the car measured, with a booking or without.',
  [OPS.TRACKER_JOURNEYS]: 'Drives the tracker in the car recorded, with a booking or without. Not bookings.',
  [OPS.CARS_USED]: 'Cars with a booking or a journey on their tracker that day.',
  [OPS.DRIVERS_OUT]: 'Drivers named on a booking or a journey that day. One person on two platforms is one.',
  [OPS.ACTIVE_CARS]: 'Cars with a booking in these dates.',
  [OPS.ACTIVE_DRIVERS]: 'Drivers with a booking in these dates.',
  [OPS.PER_ACTIVE_CAR]: 'Bookings divided by the Active Cars.',
  [OPS.ALERTS]: 'Hard braking, sharp acceleration, sharp turns and speeding, from the tracker in the car. A tracker fault is not one.',
  [OPS.ALERT_RATE]: 'Driving alerts for every 100 km driven on the days the tracker was reporting.',
  [OPS.UNAUTHORIZED]: 'Journeys with a passenger in the car and no booking on any platform.',
  [OPS.UTILIZATION]: 'Hours on a trip as a share of the hours drivers were online on Uber. A trip runs from the request to the drop-off.',
  [OPS.IDLE_TIME]: 'Hours online on Uber with no Uber trip under way.',
  [OPS.HOURS_ON_TRIP]: 'From the request to the drop-off of each trip, added up.',
  [OPS.NO_AREA]: 'The trip has no address and no position, so it is in no area.',
  [OPS.ONLINE_HOURS]: 'Hours drivers were online, from Uber\u2019s record of when each driver goes on and off.',
  [OPS.PER_ONLINE_HOUR]: 'Uber bookings, cancelled ones included, divided by the hours drivers were online on Uber.',
  [OPS.DRIVER_WAIT]: 'From a drop-off to the next request on the same driver account, all platforms. Gaps of 6 hours or more are left out: the shift had ended.',
  [OPS.CAR_WAIT]: 'From a drop-off to the same car\u2019s next request, all platforms. Gaps over 4 hours are left out: the shift had ended.',
  [OPS.UNNAMED_AREA]: 'The tracker placed the car, and no trip address has ever named that ground.',
  [OPS.MEDIAN_WAIT]: 'Half of the waits were shorter than this and half were longer.',
});
/* THE FIVE PAPERS OF A DRIVER, by the names HR uses, for every page that lists
   one (people_ui.js kept them, and the driver's tiles needed them too). */
export const PAPERS = Object.freeze([['licence', 'Driving licence'], ['emirates_id', 'Emirates ID'], ['visa', 'Visa'], ['passport', 'Passport'], ['rta_permit', 'RTA driver permit']]);
export const PAPER_NAME = Object.freeze(Object.fromEntries(PAPERS));

/* The server marks a drop-off whose address names no area "(unrecorded)". */
export const areaName = (a) => (a == null || a === '' || /^\(?unrecorded\)?$/i.test(String(a).trim()) ? OPS.NO_AREA : String(a));

/* THE OTHER NAMES EACH FIGURE HAD (the operator, 2026-12-28: "remember
   terminology should be all consistent everywhere"). Counted over every page,
   the phone, the Excel files, the e-mails and the assistant's columns: Trips
   Completed was written four ways, the driving-alert rate three, Gross Revenue
   five, the distance of the bookings four. Each old name, and the one that
   stands for it now. test/terms.test.mjs fails on any of them in any of those
   files, and on a name of this list written with other capitals. */
export const JOINED = Object.freeze({
  'Trips completed': OPS.TRIPS_COMPLETED, 'Completed trips': OPS.TRIPS_COMPLETED,
  'Completion rate': OPS.COMPLETION_RATE, Completion: OPS.COMPLETION_RATE,
  'Hours online': OPS.ONLINE_HOURS, 'Online h': OPS.ONLINE_HOURS,
  'Hours on trip': OPS.HOURS_ON_TRIP, 'On a job': OPS.HOURS_ON_TRIP, 'Waiting online': OPS.IDLE_TIME,
  'Alerts per 100 km': OPS.ALERT_RATE, Rating: OPS.RIDER_RATING,
  'Average fare': T.REVENUE_PER_TRIP, 'Avg fare': T.REVENUE_PER_TRIP, 'Gross Revenue per trip': T.REVENUE_PER_TRIP, 'Gross Revenue per km': T.REVENUE_PER_KM,
  'Est. lost revenue': T.LOST_REVENUE, 'Gross fares': T.GROSS_REVENUE, 'Fare (gross)': 'Fare',
  'Booked km': OPS.DISTANCE, Km: OPS.DISTANCE, 'Distance driven': OPS.DISTANCE, 'Average km': OPS.AVERAGE_DISTANCE, 'Average trip length': OPS.AVERAGE_DISTANCE,
  'Cash held': T.CASH_DRIVER, 'Cash held now': T.CASH_DRIVER, 'Latest booking': OPS.LAST_BOOKING, 'Telematics journeys': OPS.TRACKER_JOURNEYS,
  'Bookings a working day': OPS.BOOKINGS_PER_DAY, 'Days driven': OPS.DAYS_WORKED,
  'Net Revenue per trip': T.NET_PER_TRIP, 'Net Revenue per trip completed': T.NET_PER_TRIP, 'Gross Revenue per trip completed': T.REVENUE_PER_TRIP, 'Net Revenue per day driven': T.NET_PER_DAY,
  'Net Revenue per booked km': T.NET_PER_KM, 'Net Revenue per hour online': T.NET_PER_HOUR, 'Revenue per Online Hour': T.NET_PER_HOUR, 'Revenue per Car-Day': T.NET_PER_CAR_DAY,
  Vehicle: 'Car', Vehicles: 'Cars', 'Car costs': T.CAR_COSTS,
});
