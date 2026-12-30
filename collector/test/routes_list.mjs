/* Every address the product answers, in one place.
   ─────────────────────────────────────────────────────────────────────────
   Two harnesses walk this list — test/smoke_views.mjs, which proves each page
   RENDERS, and bin/render-audit.mjs, which proves each page renders WELL — and
   a list kept in two files is a list that disagrees with itself within a week.
   A route added here is audited by both from that moment on.

   Entity ids are the mock's. Both harnesses substitute real ones when pointed
   at a real database; see the SUB table in each. */
import { VIEWS } from '../api/public/menu.js';

const LISTED = [
  // The first screen and its two ledgers.
  /* Company money (Stage 9): what is owed, one supplier, the bank, the month. */
  'suppliers', 'suppliers/s2', 'cost-types', 'vehicle-costs', 'bank-match', 'month-close', 'month-close/2026-10',
  'unit', 'unit/assets', 'unit/drivers', 'unit/nonsense',
  /* The Month target page (2026-10-08): this month — days gone, today, days
     to come — and a month that is over, the branch where the last cell says
     whether the target was met instead of what each day left must bring. */
  'month-target', 'month-target/2026-08',
  /* Both lists, and two drill-downs: drv-0 has an Uber status row, drv-9
     deliberately has none, so the branch that says so is rendered too. */
  'top-performers', 'low-performers', 'performer/drv-0', 'performer/drv-9',
  /* Low performers (2026-10-19) with its own period, hotel switch and fleet
     in the address, and a watch list followed — saved lists, one list, and
     one compared over two days of the reader's choosing. */
  'low-performers/2026-09-01..2026-09-20/show.egari', 'watchlist', 'watchlist/1', 'watchlist/1/2026-09-15_2026-09-22',
  /* Better or worse, in the three shapes it is reachable in: the default
     (the latest COMPLETE period), an explicit period, and the month grain —
     which is a different set of periods and a different set of baselines, not
     a relabelling of the same page. */
  'performance', 'performance?grain=month',
  /* Category (2026-12-25): the page was built after this list and never put on
     it, so no audit had opened it. Its three lists and its other tab. */
  'driver-category', 'driver-category/recent', 'driver-category/all', 'driver-category/tiers',
  'overview', 'demand', 'day/2026-08-14', 'day/not-a-date', 'drivers',
  /* Compare, in all four shapes it is reachable in: no days at all (today
     against yesterday), one day, two days, and the reader's override that
     drops the like-for-like cut. */
  'compare', 'compare/2026-08-25', 'compare/2026-08-25/2026-08-24',
  'compare/2026-08-25/2026-08-24?cut=full', 'compare/not-a-date',
  'driver/drv-0', 'driver/drv-0/activity', 'driver/drv-0/territory',
  'driver/drv-0/earnings', 'driver/drv-0/quality', 'driver/drv-0/trips', 'driver/drv-0/pay',
  /* The Record tab at both grains, and on the driver the fixture gives no
     fares at all — the branch where the value column has to go absent with a
     reason rather than to zero is the one worth auditing every render. */
  'driver/drv-0/record', 'driver/drv-0/record?grain=month', 'driver/drv-3/record',
  /* The call list. Audited from the day it existed, because a page whose
     whole product is refusing to colour a row it cannot support is a page
     whose rendering has to be looked at. */
  'online-time', 'online-time/all',
  /* Uber online by hour (2026-10-14): today, and a past day in the address. */
  'online-hours', 'online-hours/2026-09-20',
  'roster', 'roster/pipeline', 'roster/idle', 'roster/blocked', 'roster/states',
  'vehicles', 'vehicle/L45235', 'vehicle/L45235/drivers', 'vehicle/L45235/movement',
  'vehicle/L45235/earnings', 'vehicle/L45235/safety', 'vehicle/L45235/compliance',
  'vehicle/L45235/trips',
  /* The garage and the Tesla feed (2026-12-25): each tab, a visit open, a
     visit finished, one that is not there, the form, and a car's own tab. */
  'off-road', 'garage', 'garage/costs', 'garage/repeats', 'garage/garages', 'garage/people',
  'garage-visit/101', 'garage-visit/90', 'garage-visit/999999', 'garage-visit/new',
  'car-health', 'tesla-control', 'tesla-control/T10001', 'vehicle/L45235/garage',
  /* The car file (2026-12-25): the money of each car, a handover open, one
     that is not there, the form, and the three tabs of the Record page. */
  'profit-car', 'cars-sold', 'hotel-invoices', 'hotel-invoice/1', 'hotel-invoice/999999', 'make-invoice', 'handover', 'handover/new', 'handover/1', 'handover/999999',
  'record-car', 'record-car/sheet', 'record-car/settings',
  /* The drill-downs behind the tiles. One of each kind — a driver set from a
     ledger, a vehicle set from a directory, a roster bucket — plus a key
     nothing declares, because a stale bookmark must render a message rather
     than the first entry of VIEWS under somebody else's title. */
  'cohort/unit-drove-unpaid', 'cohort/unit-idle-documented',
  'cohort/vehicles-moved-no-booking', 'cohort/roster-blocked', 'cohort/not-a-cohort',
  'cohort/retention-stopped', 'cohort/safety-drivers', 'cohort/settlement-cash', 'cohort/tiers-behind',
  'platforms', 'platforms/tiers', 'platforms/funnel',
  'corridors', 'finance', 'receipts', 'identity', 'settlement', 'settlement/cash', 'settlement/receivables',
  'corporate', 'corporate/properties', 'corporate/guests',
  'corporate/leakage', 'corporate/leakage/complimentary',
  'corporate/approach', 'corporate/approach/daypart',
  'property/h-palm', 'property/h-palm/guests', 'property/h-palm/drivers',
  'causes', 'forecast', 'trips', 'provenance', 'retention', 'playbook', 'capacity', 'optimise', 'revenue',
  'reconcile', 'reconcile/2026-08',
  'insights', 'action/idle_vehicle/L45235', 'action/nope/-',
  'analyst', 'analyst/refuted', 'analyst/immaterial', 'analyst/unsupported', 'analyst/rules',
  'compliance', 'unauthorized',
  /* Unauthorized trips as cases (Stage 4, 2026-12-25): the list, a case that
     is waiting, one a booking closed, the places and
     rules; the money form; and a month with money and a month without. */
  'to-review', 'to-review/402', 'to-review/418', 'to-review/setup',
  'recovered-trip', 'money-recovered', 'money-recovered/2025-01', 'driver/drv-0/unauthorized',
  // Segments and slots: the pages that replaced the eleven modals. Every filter
  // kind is a route, including one nobody would type, because a facet chip can
  // produce any of them.
  'segments', 'segments/verdict/unauthorized', 'segments/verdict/authorized',
  'segments/plate/L45235', 'segments/day/2026-08-03', 'segments/driver/Ahmed',
  'segments/nonsense/x',
  'segment/L45235/2026-08-03T04:00:00.000Z', 'segment/L45235/not-a-time',
  'slot/2/19', 'slot/0/3', 'slot/9/99',
  'safety', 'safety/vehicles', 'safety/events', 'live', 'live/map', 'live/day', 'live/day/L45235?day=2026-08-21', 'feeds', 'map', 'sources', 'coverage', 'providers', 'settings',
  /* The action list's facets are addresses now, so a filtered list can be sent
     to the person who has to act on it. A category nobody has is included on
     purpose: the empty state must say "nothing has this severity", not "no data
     for this range". */
  'insights/severity/critical', 'insights/safety', 'insights/nosuchcategory',
  /* One raw field's values — the drill-down behind "Fields we are not keeping",
     which was the most valuable number on #providers and unopenable. */
  'providers/uber/trips/Surge%20multiplier',
  // The map's own state is an address: mode, plate and day.
  'map/replay/L45235',
  // The window and platform filters now live in the address. A link carrying
  // them has to render the same as one that does not.
  'overview?days=90&platform=uber', 'drivers?days=7&fleet=egari',
  'unit?days=90&fleet=ecosine', 'unit/assets?days=7&platform=uber',
  'segments/verdict/unauthorized?days=180',
];

/* Every page of the menu that no line above opens, at its plain address. The menu
   is the list, so a new page is walked from the day it has a row: by 2026-12-29 the
   audits had never opened 48 of the menu's 109 pages, Salik, fines, the income
   statement and the cash desk among them, because nobody had added them here. */
const opened = new Set(LISTED.map((r) => r.split(/[/?]/)[0]));
export const ROUTES = [...LISTED, ...VIEWS.map((v) => v.id).filter((id) => !opened.has(id))];
