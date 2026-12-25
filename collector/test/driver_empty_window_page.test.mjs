/* A ZERO NOBODY MEASURED, IN A COLUMN OF FIGURES SOMEBODY DID.
   ═══════════════════════════════════════════════════════════════════════════
   THE DEFECT, AS THE OPERATOR MET IT. They opened Muhammad Nadeem Ajmal's
   profile (Uber e3cd308b2b5f48e19877b924b48bbb9d) on "This month" — September
   2026 — and asked what had happened to the page. It rendered as a wall of
   blanks with one loud zero in the middle of it:

     CASH COLLECTED   AED 0    no cash booking in this window

   beside five tiles correctly reading "—". MEASURED on production for that id
   over 2026-09-01..09-16, which is what every fixture below reproduces:

     /api/driver/profile   span.trips 0, span.days_worked 0, span.last_trip null
                           accounts[0] uber, trips 1203, last_trip 2026-03-29
     /api/driver/kpis      trips 0, days_worked 0, bookings 0, priced_trips 0,
                           revenue null, km null, avg_fare null
     /api/driver/mix       {distance:[], product:[], payment:[], status:[],
                            platform:[]}   ← payment is EMPTY
     /api/driver/earnings  components [{payouts 0.00}, {your_earnings 0.00}],
                           2 periods, counted null on both, counted_total 0

   Nothing there is wrong. The person did not work in September; their last trip
   was in March; the read layer returns NULL for what it could not measure. The
   defect is entirely in the rendering, and it is the house principle this
   product exists to uphold: A FIGURE THAT CANNOT BE MEASURED RENDERS ABSENT
   WITH A REASON — never as zero, and never with a reason that is not the true
   one.

   WHAT THIS FILE PINS, and why each one is load-bearing:

     1. a MONEY figure over an empty population is absent, not nought. This is
        the reported defect.
     2. a money figure over a population that EXISTS and settled no cash is
        still AED 0 — because that is a measurement, and turning it into a dash
        would be the same defect facing the other way and harder to see.
     3. a COUNT of nought stays nought. trips 0 for a person who did not work is
        a true count. The fix must not sweep counts up with money.
     4. the reason beside an absence names the WIDER fact when the wider fact is
        what happened. "no cash booking in this window" is true and narrow when
        no booking of ANY kind was in the window.
     5. the page says once, above the tabs, which of the two empty-window cases
        this is — a quiet month, or a person with no work on record at all — and
        says it in two different sentences, because they are two different facts
        about a person.

   Run in a real browser against the shipped modules, for the reason
   test/absent_columns.test.mjs gives: these paths build elements, set innerHTML
   and are reached only through renderDriver's own awaits, so a hand-rolled
   document shim would be testing the shim. The API is stubbed here — every
   fixture is this file's own, shaped from the production payloads quoted above
   — so nothing in this file talks to a database or to production.

   Each assertion was proved by REVERSION rather than by passing; the reversion
   that proves it is written beside it. */
import express from 'express';
import { launchChromium } from './browser.mjs';
/* The money statement the Earnings tab's At a glance draws since WTM1b, built
   by the route's own arithmetic from each fixture's parts below. */
import { assembleDriver } from '../api/where_money_routes.js';

let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? (pass++, console.log(`  ✓ ${n}`)) : (fail++, console.log(`  ✗ ${n} ${x}`)); };

/* ── the fixtures ─────────────────────────────────────────────────────────
   Four people, and the difference between them is the whole subject. */
const UBER_ACC = (trips, first, last) => ({ platform: 'uber', driver_ext_id: 'x1', trips,
  first_trip: first, last_trip: last });

const F = {
  /* THE OPERATOR'S DRIVER, exactly as production answers for him — including
     the two 0.00 components Uber really did publish, which are the one honest
     nought on this tab and which the fix must NOT sweep away. */
  quiet: {
    profile: { name: 'Quiet Record', id: 'quiet', platforms: ['uber', 'yango'], ids: ['x1', 'x2'],
      accounts: [UBER_ACC(1203, '2025-10-17T04:00:00Z', '2026-03-29T16:02:28Z')],
      span: { trips: 0, days_worked: 0, vehicles: 0, first_trip: null, last_trip: null },
      compliance: [], standing: [], vehicles: [], identity_withheld: [], identity_held: [],
      banned_on: [], platform_compliance: [] },
    kpis: { trips: 0, days_worked: 0, bookings: 0, priced_trips: 0, outcome_n: 0, revenue: null,
      km: null, avg_fare: null, completion_pct: null, reported_earnings: null, cash_earnings: null,
      cash_bookings: 0, statement_fares: null, priced_km: null, priced_measured_revenue: null,
      statement_platforms: ['uber'],
      /* THE DAY-LEVEL MONEY, EXACTLY AS PRODUCTION ANSWERS IT. day_money 0 is a
         nought the platform PUBLISHED: Uber filed statements for 13 of these 16
         days and every line of them reads 0.00. It must stay a number — and the
         sentence beside it has to say that, rather than the generic line the
         tile fell through to. */
      window_days: 16, day_money: 0, day_money_days: 13, day_money_period_days: 7,
      day_money_source: 'statement', day_stmt_net: 0, day_stmt_days: 13, day_cash: null,
      day_cash_days: 0, day_rows: 13 },
    mix: { distance: [], product: [], payment: [], status: [], platform: [] },
    /* THE THIRTEEN DAYS PRODUCTION REALLY RETURNS for this person: a feed
       reached each date and reported nothing on it. trips 0, km null, revenue
       null, first_hour NULL — and `+null` is 0, which is finite, which is how
       thirteen dots ended up plotted along the 00:00 line. */
    daily: Array.from({ length: 13 }, (_, i) => ({
      day: `2026-09-${String(i + 1).padStart(2, '0')}`, trips: 0, cancelled: 0,
      km: null, revenue: null, first_hour: null, last_hour: null, span_h: null,
      hours_online: null, hours_online_basis: null })),
    earnings: { components: [{ category: 'payouts', parent: null, amount: '0.00', currency: 'AED' },
      { category: 'your_earnings', parent: null, amount: '0.00', currency: 'AED' }],
    periods: [
      { platform: 'uber', period_start: '2026-09-01', period_end: '2026-09-07', period_days: 7,
        days_used: 7, trips: null, earnings: '0.00', counted: null, cash_earnings: null },
      /* days_used 6, exactly as production answers: this period straddles the
         window's opening edge, so six of its seven days fall inside. 7 + 6 = 13
         resolved days, and the caption has to say 13. */
      { platform: 'uber', period_start: '2026-08-31', period_end: '2026-09-06', period_days: 7,
        days_used: 6, trips: null, earnings: '0.00', counted: null, cash_earnings: null },
    ],
    tips: null, tip_pct: null, statement_days: 0, fare: null, statement_cash: null },
  },
  /* The same empty window with NOTHING measured anywhere — no statement reached
     us at all. Nothing on this tab may render as a money nought. */
  bare: {
    statement: {},
    profile: { person_id: 9102, name: 'Bare Window', id: 'bare', platforms: ['uber'], ids: ['x1'],
      accounts: [UBER_ACC(412, '2025-11-02T04:00:00Z', '2026-04-11T09:10:00Z')],
      span: { trips: 0, days_worked: 0, vehicles: 0, first_trip: null, last_trip: null },
      compliance: [], standing: [], vehicles: [], identity_withheld: [], identity_held: [],
      banned_on: [], platform_compliance: [] },
    kpis: { trips: 0, days_worked: 0, bookings: 0, priced_trips: 0, outcome_n: 0, revenue: null,
      km: null, avg_fare: null, reported_earnings: null, cash_earnings: null, statement_fares: null },
    mix: { distance: [], product: [], payment: [], status: [], platform: [] },
    daily: [],
    earnings: { components: [], periods: [], tips: null, tip_pct: null, statement_days: 0,
      fare: null, statement_cash: null },
  },
  /* NEVER HAD A TRIP AT ALL. Two platform accounts, neither of which has ever
     taken a booking we hold. A different fact from a quiet month, and it has to
     read as a different sentence. */
  never: {
    profile: { name: 'No Record', id: 'never', platforms: ['bolt', 'yango'], ids: ['y1', 'y2'],
      accounts: [],
      span: { trips: 0, days_worked: 0, vehicles: 0, first_trip: null, last_trip: null },
      compliance: [], standing: [], vehicles: [], identity_withheld: [], identity_held: [],
      banned_on: [], platform_compliance: [] },
    kpis: { trips: 0, days_worked: 0, bookings: 0, priced_trips: 0, revenue: null, km: null,
      avg_fare: null, reported_earnings: null, cash_earnings: null, statement_fares: null },
    mix: { distance: [], product: [], payment: [], status: [], platform: [] },
    daily: [],
    earnings: { components: [], periods: [], tips: null, tip_pct: null, statement_days: 0 },
  },
  /* WORKED, AND TOOK NO CASH. 84 bookings, every one of them on a card. AED 0
     is the right answer here and must survive the fix. */
  cardonly: {
    statement: { uberDays: [{ fleet: 'ecosine', day: '2026-09-01', fares: 12400, fee: -3100, cash: 0, tips: 0, salik: 0, payout: 9300, payout_rows: 1 }] },
    profile: { person_id: 9104, name: 'Card Only', id: 'cardonly', platforms: ['uber'], ids: ['z1'],
      accounts: [UBER_ACC(1290, '2025-10-17T04:00:00Z', '2026-09-15T18:00:00Z')],
      span: { trips: 84, days_worked: 19, vehicles: 1, first_trip: '2026-09-01T05:00:00Z',
        last_trip: '2026-09-15T18:00:00Z' },
      compliance: [], standing: [], vehicles: [], identity_withheld: [], identity_held: [],
      banned_on: [], platform_compliance: [] },
    kpis: { trips: 84, days_worked: 19, bookings: 84, priced_trips: 84, outcome_n: 84,
      revenue: 12400, km: 980, avg_fare: 147.6, completion_pct: 97, reported_earnings: 9300,
      cash_earnings: null, cash_bookings: 0, statement_fares: null, priced_km: 980,
      priced_measured_revenue: 12400, priced_measured_trips: 84,
      // What /api/driver/kpis sends since 2026-10-20 (trip_cash): none taken.
      cash_trips: 0, cash_taken: null, cash_unvalued: 0 },
    mix: { distance: [], product: [], status: [], platform: [{ label: 'uber', n: 84 }],
      payment: [{ label: 'card', n: 84, revenue: 12400 }] },
    daily: [{ day: '2026-09-01', trips: 6, km: 70, revenue: 900, first_hour: 7.5, cancelled: 0 }],
    earnings: { components: [{ category: 'your_earnings', parent: null, amount: '9300.00', currency: 'AED' }],
      /* TWO periods, one of which carries no counted figure — the shape that
         made the caption say "counted across 2 statements" over a total summed
         from one of them. */
      periods: [{ platform: 'uber', period_start: '2026-09-01', period_end: '2026-09-07',
        period_days: 7, days_used: 7, trips: 40, earnings: '4400.00', counted: '4400.00',
        cash_earnings: null },
      { platform: 'uber', period_start: '2026-09-08', period_end: '2026-09-14',
        period_days: 7, days_used: 7, trips: 44, earnings: '4900.00', counted: null,
        cash_earnings: null }],
      tips: 120, tip_pct: 1.3, statement_days: 7, fare: 9300, statement_cash: null },
  },
  /* PUBLISHED AT NOUGHT. 84 bookings, 12 of them cash, and the statement says
     in as many words that the cash taken was AED 0.00. "not reported" about a
     figure the platform reported is the same defect facing the other way. */
  zerocash: {
    statement: { uberDays: [{ fleet: 'ecosine', day: '2026-09-01', fares: 12400, fee: -3100, cash: 0, tips: 0, salik: 0, payout: 9300, payout_rows: 1 }], cashDays: [{ day: '2026-09-01', trips: 12, cash: 0 }] },
    profile: { person_id: 9105, name: 'Zero Cash', id: 'zerocash', platforms: ['uber'], ids: ['z2'],
      accounts: [UBER_ACC(900, '2025-10-17T04:00:00Z', '2026-09-15T18:00:00Z')],
      span: { trips: 84, days_worked: 19, vehicles: 1, first_trip: '2026-09-01T05:00:00Z',
        last_trip: '2026-09-15T18:00:00Z' },
      compliance: [], standing: [], vehicles: [], identity_withheld: [], identity_held: [],
      banned_on: [], platform_compliance: [] },
    kpis: { trips: 84, days_worked: 19, bookings: 84, priced_trips: 84, outcome_n: 84,
      revenue: 12400, km: 980, avg_fare: 147.6, reported_earnings: 9300, cash_earnings: 0,
      statement_fares: null, priced_km: 980, priced_measured_revenue: 12400, priced_measured_trips: 84,
      // trip_cash over the same twelve rides: valued, at nought.
      cash_bookings: 12, cash_trips: 12, cash_taken: 0, cash_unvalued: 0 },
    mix: { distance: [], product: [], status: [], platform: [],
      payment: [{ label: 'cash', n: 12, revenue: 0 }, { label: 'card', n: 72, revenue: 12400 }] },
    daily: [{ day: '2026-09-01', trips: 6, km: 70, revenue: 900, first_hour: 7.5, cancelled: 0 }],
    earnings: { components: [], periods: [], tips: null, tip_pct: null, statement_days: 0,
      fare: null, statement_cash: null },
  },
  /* CASH COLLECTED IS CASH TAKEN (2026-10-20, docs/FIXLIST DR3). The shape of
     Sana Ullah Sher Zamin's 1-20 October: 56 bookings paid in cash, 12 never
     completed; the 44 that were total AED 2,445.99 at Uber's own
     cash-collected figure. The tile read AED 2,310.58 — the fares of all 56 —
     where "Excel ⤓ this driver" read AED 2,445.99 over 44. */
  cashtaken: {
    statement: { uberDays: [{ fleet: 'ecosine', day: '2026-09-01', fares: 8644.3, fee: -2161.08, cash: 2445.99, tips: 0, salik: 0, payout: 4037.23, payout_rows: 1 }], cashDays: [{ day: '2026-09-01', trips: 44, cash: 2445.99 }] },
    profile: { person_id: 9106, name: 'Cash Taken', id: 'cashtaken', platforms: ['uber'], ids: ['z9'],
      accounts: [UBER_ACC(900, '2025-10-17T04:00:00Z', '2026-09-15T18:00:00Z')],
      span: { trips: 165, days_worked: 19, vehicles: 1, first_trip: '2026-09-01T05:00:00Z',
        last_trip: '2026-09-15T18:00:00Z' },
      compliance: [], standing: [], vehicles: [], identity_withheld: [], identity_held: [],
      banned_on: [], platform_compliance: [] },
    kpis: { trips: 165, days_worked: 19, bookings: 165, priced_trips: 151, outcome_n: 165,
      revenue: 8644.30, km: 1794, avg_fare: 57.25, reported_earnings: 4343.18, cash_earnings: null,
      statement_fares: null, priced_km: 1784, priced_measured_revenue: 8584.30, priced_measured_trips: 147,
      cash_bookings: 56, cash_bookings_priced: 49, cash_booking_value: 2310.58,
      cash_trips: 44, cash_taken: 2445.99, cash_unvalued: 0 },
    mix: { distance: [], product: [], status: [], platform: [],
      payment: [{ label: 'cash', n: 56, revenue: 2310.58 }, { label: 'braintree', n: 109, revenue: 6333.72 }] },
    daily: [{ day: '2026-09-01', trips: 9, km: 90, revenue: 450, first_hour: 10.5, cancelled: 1 }],
    earnings: { components: [], periods: [], tips: 25, tip_pct: 0.46, statement_days: 20,
      fare: 5413.42, statement_cash: 1804.94 },
  },
  /* CASH-LIKE LABELS THAT ARE NOT CASH IN HAND (independent review,
     2026-10-20). pos-driver is a card terminal, cash-supervisor is collected
     by a supervisor: trip_cash counts neither, the driver's Excel reads 0.00,
     and so must the tile — it printed AED 1,585 of card fares for one such
     driver on 1-20 October. */
  posonly: {
    statement: { others: [{ platform: 'hotel', fleet: 'ecosine', day: '2026-09-01', fares: 3640, off: 0, cash: 0 }],
      hotel: { cash_supervisor: 355, card_driver: 1230, on_account: 2055, salary: 0 }, card: { on_cash: 0, on_pos: 1230, days: [] } },
    profile: { person_id: 9107, name: 'Pos Only', id: 'posonly', platforms: ['hotel'], ids: ['z10'],
      accounts: [UBER_ACC(900, '2025-10-17T04:00:00Z', '2026-09-15T18:00:00Z')],
      span: { trips: 60, days_worked: 12, vehicles: 1, first_trip: '2026-09-01T05:00:00Z',
        last_trip: '2026-09-15T18:00:00Z' },
      compliance: [], standing: [], vehicles: [], identity_withheld: [], identity_held: [],
      banned_on: [], platform_compliance: [] },
    kpis: { trips: 60, days_worked: 12, bookings: 60, priced_trips: 60, outcome_n: 60,
      revenue: 3640, km: 700, avg_fare: 60.7, reported_earnings: null, cash_earnings: null,
      statement_fares: null, cash_bookings: 0, cash_trips: 0, cash_taken: null, cash_unvalued: 0,
      pos_trips: 29, pos_fares: 1230, pos_payments: 1230, pos_card_total: null, pos_card_unmatched: null,
      cash_in_hand: null, cash_in_hand_card: null, cash_in_hand_card_absent_reason: null },
    mix: { distance: [], product: [], status: [], platform: [],
      payment: [{ label: 'pos-driver', n: 29, revenue: 1230 }, { label: 'cash-supervisor', n: 9, revenue: 355 },
        { label: 'room-charge', n: 22, revenue: 2055 }] },
    daily: [{ day: '2026-09-01', trips: 5, km: 60, revenue: 300, first_hour: 9.5, cancelled: 0 }],
    earnings: { components: [], periods: [], tips: null, tip_pct: null, statement_days: 0,
      fare: null, statement_cash: null },
  },
  /* WORKED, AND NOBODY RECORDED HOW ANY OF IT WAS PAID. /api/driver/mix
     coalesces a null payment_type to 'unknown', so the row exists and never
     matches CASH_LABEL. AED 0 here claims a measurement over rows where none
     was taken. */
  unknownpay: {
    statement: { uberDays: [{ fleet: 'ecosine', day: '2026-09-01', fares: 12400, fee: -3100, cash: 0, tips: 0, salik: 0, payout: 9300, payout_rows: 1 }] },
    profile: { person_id: 9108, name: 'Unknown Pay', id: 'unknownpay', platforms: ['uber'], ids: ['z3'],
      accounts: [UBER_ACC(900, '2025-10-17T04:00:00Z', '2026-09-15T18:00:00Z')],
      span: { trips: 84, days_worked: 19, vehicles: 1, first_trip: '2026-09-01T05:00:00Z',
        last_trip: '2026-09-15T18:00:00Z' },
      compliance: [], standing: [], vehicles: [], identity_withheld: [], identity_held: [],
      banned_on: [], platform_compliance: [] },
    kpis: { trips: 84, days_worked: 19, bookings: 84, priced_trips: 84, outcome_n: 84,
      revenue: 12400, km: 980, avg_fare: 147.6, reported_earnings: 9300, cash_earnings: null,
      statement_fares: null, cash_bookings: 0, cash_trips: 0, cash_taken: null, cash_unvalued: 0 },
    mix: { distance: [], product: [], status: [], platform: [],
      payment: [{ label: 'unknown', n: 84, revenue: null }] },
    daily: [{ day: '2026-09-01', trips: 6, km: 70, revenue: 900, first_hour: 7.5, cancelled: 0 }],
    earnings: { components: [], periods: [], tips: null, tip_pct: null, statement_days: 0,
      fare: null, statement_cash: null },
    /* Plainly worked, and no row carries a normalised outcome — the shape the
       Quality tab's empty branch used to call "worked no day in this window". */
    quality: { cancels: [], alerts: [], cancel_daily: [], alert_km: null,
      telematics_journeys: 3, fleet_alerts_per_100km: null, alert_coverage: null },
  },
  /* NO PAYOUT-PERIOD STATEMENT, AND A DAY-LEVEL ONE THAT REPORTS REAL MONEY.
     The banner and the caption both denied money this same tab prints. */
  daylevel: {
    profile: { name: 'Day Level', id: 'daylevel', platforms: ['uber'], ids: ['z4'],
      accounts: [UBER_ACC(900, '2025-10-17T04:00:00Z', '2026-09-15T18:00:00Z')],
      span: { trips: 84, days_worked: 19, vehicles: 1, first_trip: '2026-09-01T05:00:00Z',
        last_trip: '2026-09-15T18:00:00Z' },
      compliance: [], standing: [], vehicles: [], identity_withheld: [], identity_held: [],
      banned_on: [], platform_compliance: [] },
    kpis: { trips: 84, days_worked: 19, bookings: 84, priced_trips: 0, outcome_n: 84,
      revenue: null, km: 980, avg_fare: null, reported_earnings: null, cash_earnings: null,
      statement_fares: null },
    mix: { distance: [], product: [], status: [], platform: [],
      payment: [{ label: 'card', n: 84, revenue: null }] },
    daily: [],
    earnings: { components: [], periods: [], tips: null, tip_pct: null, statement_days: 7,
      fare: '6000.00', statement_cash: '250.00', statement_gross: null },
  },
};

const app = express();
/* Route by id, so one static server carries four people. */
const send = (kind) => (req, res) => {
  const f = F[req.query.id];
  if (!f) return res.status(404).json({ error: 'unknown driver' });
  return res.json(f[kind]);
};
app.get('/api/driver/profile', send('profile'));
app.get('/api/driver/kpis', send('kpis'));
app.get('/api/driver/mix', send('mix'));
app.get('/api/driver/daily', send('daily'));
app.get('/api/driver/earnings', send('earnings'));
/* Keyed on the person, as the route is. A fixture with no person_id is an
   account nobody placed on one, and the tab never asks. */
app.get('/api/driver/money-statement', (req, res) => {
  const f = Object.values(F).find((x) => x.profile.person_id != null && String(x.profile.person_id) === String(req.query.person));
  if (!f) return res.status(404).json({ error: 'driver not found' });
  return res.json({ person_id: f.profile.person_id,
    ...assembleDriver({ from: '2026-09-01', to: '2026-09-16', today: '2026-09-16', ...f.statement }) });
});
/* Everything the tab does not read, answered emptily rather than 404'd, so a
   failed request never masquerades as an empty window. */
app.get('/api/status/driver', (req, res) => res.json({ absent: 'not collected in this test' }));
app.get('/api/driver/trips', (req, res) => res.json({ rows: [], total: 0, offset: 0, truncated: false }));
app.get('/api/driver/standing', (req, res) => res.json([]));
/* Per fixture where one is given. The DEFAULT carries telematics_journeys
   null, which is what production returns for the operator's driver: no custody
   row places him in a car on any day of this window, so the harsh-event count
   was never taken over any population at all. */
app.get('/api/driver/quality', (req, res) => res.json((F[req.query.id] || {}).quality || {
  cancels: [], alerts: [], cancel_daily: [], alert_km: null, telematics_journeys: null,
  fleet_alerts_per_100km: null, alert_coverage: null }));
app.get('/api/driver/heatmap', (req, res) => res.json([]));
app.get('/api/driver/custody', (req, res) => res.json([]));
app.get('/api/driver/shift', (req, res) => res.json([]));
app.get('/api/driver/days', (req, res) => res.json([]));
app.get('/api/driver/unauthorized', (req, res) => res.json({ rows: [], candidates: { rows: [] },
  coverage: { days_with_data: 0 }, tier_means: {} }));
app.use(express.static('api/public'));
const server = app.listen(0);
const port = server.address().port;

const browser = await launchChromium();
const page = await browser.newPage();
/* The Classic screen was removed (2026-12-25). This file used to open
   ?skin=classic, where a tile with no figure printed "—" in the value slot
   and its reason in the sub-line. Every browser now draws Arkiv, whose tile
   prints the REASON in the value slot (.n.t-na, plan §3 "Page contract":
   never a bare "—", never 0) and has no sub-line. So an absent tile is
   asserted as `na`, and its reason is read through why() below, which is
   the same sentence the old sub-line carried. */
await page.goto(`http://127.0.0.1:${port}/index.html`, { waitUntil: 'domcontentloaded' });

/* Render one driver's one tab through the SHIPPED renderDriver, and read back
   what a person would actually see. */
const render = (id, tab) => page.evaluate(async ([who, t]) => {
  const d = await import('/driver.js');
  const host = document.createElement('div');
  document.body.append(host);
  await d.renderDriver(host, who, t);
  const txt = (n) => (n ? n.textContent.replace(/\s+/g, ' ').trim() : null);
  return {
    all: host.textContent.replace(/\s+/g, ' ').trim(),
    banner: txt(host.querySelector('.stack > .note')),
    notes: [...host.querySelectorAll('.note')].map((n) => n.textContent.replace(/\s+/g, ' ').trim()),
    caps: [...host.querySelectorAll('p.cap')].map((n) => n.textContent.replace(/\s+/g, ' ').trim()),
    tiles: [...host.querySelectorAll('.kpi')].map((k) => ({
      label: txt(k.querySelector('.l')), value: txt(k.querySelector('.n')), sub: txt(k.querySelector('.s')),
      na: !!k.querySelector('.n.t-na'),
    })),
    hbarValues: [...host.querySelectorAll('.hbars .hb .v')].map((v) => v.textContent.trim()),
    /* The statement table, found by a heading it has always had rather than by
       position, so the Counted column can be examined cell by cell. */
    statements: (() => {
      const t = [...host.querySelectorAll('table')].find((x) => [...x.querySelectorAll('thead th')]
        .some((h) => h.textContent.trim() === 'Statement'));
      if (!t) return null;
      const heads = [...t.querySelectorAll('thead th')].map((h) => h.textContent.trim());
      const at = heads.indexOf('Counted');
      return { heads,
        counted: at < 0 ? null : [...t.querySelectorAll('tbody tr')]
          .map((tr) => (tr.children[at] ? tr.children[at].textContent.trim() : null)) };
    })(),
    idcard: txt(host.querySelector('.idcard')),
    /* Counted, not inspected: the defect was thirteen circles on a chart, so
       the assertion is about how many circles exist. */
    scatterPoints: host.querySelectorAll('svg circle').length,
  };
}, [id, tab]);

const tile = (r, label) => r.tiles.find((t) => t.label === label);
/* The reason an ABSENT tile gives: Arkiv prints it where the figure would be. */
const why = (t) => (t ? (t.na ? t.value : t.sub) : null);
/* "AED 0" but not "AED 0.00" and not "AED 0,00" — a bare nought in a money
   slot is the defect; a published 0.00 quoted in a sentence is not. The
   lookahead has to allow a SENTENCE-ENDING full stop ("…net to AED 0.") while
   still rejecting a decimal one ("AED 0.00"), which is why it tests for a digit
   after the separator rather than for the separator itself. */
/* Widened on 2026-09-23. money() now prints every figure to the fils, so the
   nought this hunts for is "AED 0.00" as well as "AED 0" — the old pattern
   let the new money(0) straight through, and a reversion of any fix below
   would have passed. Still not "AED 0.001" or "AED 0.50". */
const MONEY_ZERO = /AED\s0(?:[.,]00)?(?![.,]?\d)/;

console.log('\nthe reported defect: a money figure over an empty population');

const quiet = await render('quiet', 'earnings');
const bare = await render('bare', 'earnings');

/* THE CASH TILE IS "Cash collected by the driver" SINCE WTM1b (2026-12-24):
   the Earnings tab's At a glance reads the money statement
   (api/public/earnglance.js), and Cash trips (including POS), POS payments
   and Cash in hand moved to the Money tab. Every guard this file held on the
   old tile is held on the new one, on the same fixtures.

   `bare` is placed on a person and its statement has no line at all.
   REVERSION THAT PROVES THIS: in earnglance.js, return a figure for
   `!worked` in cashWhy (or let statementState treat an empty by_platform as
   a statement). The value becomes "AED 0.00" and this assertion fails. */
const qc = tile(bare, 'Cash collected by the driver');
check('cash collected on an empty window draws no figure at all',
  qc && qc.na && !/AED/.test(qc.value), JSON.stringify(qc));
/* REVERSION: make the not-worked reason 'no cash trip in this window'. The
   sentence still reads true-but-narrow and this assertion fails. */
check('…and the reason names the WIDER fact, not the narrow one',
  qc && /no booking of any kind in this window/.test(why(qc)), why(qc));
check('…so it never claims the fleet looked at this person’s bookings',
  qc && !/^no cash (booking|trip) in this window$/.test(why(qc)), why(qc));
/* `quiet` is an account nobody placed on a person: there is no statement,
   and the tab says so on every money tile rather than reading it as nought.
   REVERSION: drop the person_id test in statementState. */
const quietMoney = ['Gross Revenue', 'Platform Commission', 'Tips', 'Tolls (Salik)', 'Net Revenue',
  'Paid to the bank by platforms', 'Cash collected by the driver', 'Not paid yet by platforms'].map((l) => tile(quiet, l));
check('an account not placed on a person: every money tile absent, saying why',
  quietMoney.every((t) => t && t.na && /not placed on a person yet/.test(why(t))), JSON.stringify(quietMoney.map((t) => t && [t.label, t.value, t.na])));

/* The whole tab, on the fixture where genuinely nothing was measured. This is
   the assertion the brief asks for in as many words: no money figure anywhere
   on the tab is a zero.

   REVERSION: any one of money(0) in the cash tile, `+c.amount || 0` in the
   components chart, or `Number(r.counted ?? r.earnings ?? 0)` in the statement
   total puts an "AED 0" back on this page and fails this. */
check('with nothing measured, no money figure on the tab renders as nought',
  !MONEY_ZERO.test(bare.all), (bare.all.match(/AED[^·.]{0,12}/g) || []).join(' | '));

console.log('\nthe one nought that is honest survives');

/* Uber DID file those two components and every line of them reads 0.00. That is
   a figure the platform published about this window, not a figure nobody took,
   so it must still be reported — as a sentence, because a bar of zero length is
   a component that does not exist.

   REVERSION: restore the unconditional hbars() call over `roots`. Two
   zero-length bars come back, hbarValues gains two "0" entries, and the first
   two assertions below fail. */
const compNote = quiet.notes.find((n) => /top-level component/i.test(n)) || '';
check('two components published at nought are not drawn as two bars',
  quiet.hbarValues.every((v) => v !== '0'), JSON.stringify(quiet.hbarValues));
check('…they are stated, with both amounts, as the platform published them',
  /payouts AED 0\.00/.test(compNote) && /your earnings AED 0\.00/.test(compNote), compNote);
check('…and the sentence says the platform published them',
  /published/.test(compNote), compNote);
/* REVERSION: restore the caption `${countOf(roots.length,…)} netting to
   ${money(net)}` built from `+c.amount || 0`. "netting to AED 0" returns. */
check('nothing on the page claims these components netted to anything',
  // "AED 0.00" too, since money(0) prints the fils (ruling of 2026-09-23).
  !/netting to AED 0(?:[.,]00)?(?![.,]?\d)/.test(quiet.all)
  && !/net to AED 0(?:[.,]00)?(?![.,]?\d)/.test(quiet.all),
  (quiet.all.match(/net[a-z]* to AED[^.]*\./g) || []).join(' | '));

console.log('\nthe statement total: counted null is not counted nought');

/* Production returns counted: null on BOTH periods. The old reduce was
   `Number(r.counted ?? r.earnings ?? 0)` — two fallbacks, the first silently
   substituting a different measurement and the second turning that into zero —
   and the caption then asserted the two columns AGREED.

   REVERSION: restore that reduce and the single-branch caption. "AED 0 counted
   across 2 statements. None of them overlap, so Statement and Counted agree."
   comes back and both assertions below fail. */
check('no line claims a nought was counted across the statements',
  // "AED 0.00" too, since money(0) prints the fils (ruling of 2026-09-23).
  !/AED 0(?:[.,]00)? counted across/.test(quiet.all),
  (quiet.all.match(/AED[^.]{0,10} counted across[^.]*\./g) || []).join(' | '));
check('…and nothing asserts Statement and Counted agree over two coerced zeros',
  !/Statement and Counted agree/.test(quiet.all),
  quiet.caps.filter((c) => /statement/i.test(c)).join(' | '));
/* REVERSION THAT PROVES THIS: restore `render: (r) => money(r.counted ?? r.earnings)`
   on the Counted column. `counted` is null on both periods and `earnings` is
   "0.00", so every cell comes back reading "AED 0" — the neighbouring column's
   number, under a heading that promises the window-clamped one. */
check('the statement table is on the page at all',
  !!quiet.statements && quiet.statements.heads.includes('Statement'),
  JSON.stringify(quiet.statements && quiet.statements.heads));
check('the Counted column prunes itself rather than borrowing the Statement column',
  quiet.statements && (quiet.statements.counted === null
    || quiet.statements.counted.every((c) => c === '—')),
  JSON.stringify(quiet.statements && quiet.statements.counted));

console.log('\na measurement of nought is still a measurement');

const card = await render('cardonly', 'earnings');
const cc = tile(card, 'Cash collected by the driver');
/* THE BRANCH THAT MUST NOT CHANGE. 84 bookings, none of them cash: AED 0 is a
   real measurement of the cash this driver took, and rendering it as an absence
   would be this same defect facing the other way.

   REVERSION: make earnglance.js's cashWhy refuse every nought (`: 'not
   measured'` in place of its final `: null`) and this driver's genuine
   nought disappears. */
// Was 'AED 0': a measured nought now carries its fils like every money figure.
check('a driver who worked and took no cash still reads AED 0.00',
  cc && cc.value === 'AED 0.00', JSON.stringify(cc));
/* THE SENTENCE IS NARROWER THAN THIS ASSERTION FIRST DEMANDED, AND THE NARROWER
   ONE IS RIGHT. This checked for "none of their 84 bookings in this window was
   paid in cash", and driver.js prints "none of the 84 bookings in this window
   WHOSE PAYMENT METHOD WAS RECORDED was paid in cash" — because the 84 is
   `labelledTrips`, the bookings that carry a payment method at all, not every
   booking. Where a channel files a booking with no method, the shorter sentence
   claims the fleet looked at bookings it never saw. So the assertion follows
   the code rather than the code being trimmed to the assertion: it requires the
   population, the count, AND the qualification that makes the count honest. */
check('…with a reason that names the population it was measured over',
  cc && /none of the 84 bookings in this window whose payment method was recorded was paid in cash/
    .test(cc.sub), cc && cc.sub);

console.log('\na nought the PLATFORM published is not a figure nobody reported');

/* THE OVER-CORRECTION, IN THE EXACT EXPRESSION THE FIRST FIX REWROTE.
   The repaired tile opened `if (v) return money(v);` — a TRUTHINESS test on the
   end of a `??` chain whose entire job is telling null from zero. A statement
   saying the cash taken was AED 0.00 fell straight through it, and with cash
   trips present the tile then printed "not reported": the page asserting that
   the platform reported nothing about a figure the platform reported. Uber
   publishes 0.00 lines for this fleet routinely — the driver in this very
   defect gets `payouts 0.00` back from /api/driver/earnings.

   Since WTM1b the figure is the statement's cash collected over the 12 cash
   trips trip_cash holds, valued at nought. REVERSION THAT PROVES THIS: test
   `nonZero(collected)` alone (drop `|| cashTrips`) in earnglance.js's
   cashWhy. A nought over twelve cash trips is then read as "no cash trip",
   the value becomes a reason and both assertions below fail. */
const zc = await render('zerocash', 'earnings');
const zt = tile(zc, 'Cash collected by the driver');
// Was 'AED 0': a published nought now carries its fils like every money figure.
check('a cash figure the platform published AT nought still reads AED 0.00',
  zt && zt.value === 'AED 0.00', JSON.stringify(zt));
check('…and is never described as not reported',
  zt && zt.value !== 'not reported', zt && zt.value);

/* CASH TAKEN, as the driver's Excel states it (2026-10-20, docs/FIXLIST DR3):
   trip_cash, completed cash trips at the platform's own cash figure — which
   is what the money statement's cash collected is (api/where_money_routes.js
   reads trip_cash). REVERSION: drop the `openCash` clause from the sub and
   the second check fails. */
const ct = tile(await render('cashtaken', 'earnings'), 'Cash collected by the driver');
check('the tile reads cash taken, as the driver\u2019s Excel does: AED 2,445.99',
  ct && ct.value === 'AED 2,445.99', JSON.stringify(ct));
check('…over the 44 completed cash trips, and says the 12 not completed are not counted',
  ct && /44 completed cash trips/.test(ct.sub) && /12 cash bookings not completed, not counted/.test(ct.sub), ct && ct.sub);

/* CASH-LIKE LABELS THAT ARE NOT CASH IN HAND (independent review,
   2026-10-20): pos-driver is the driver's card machine and cash-supervisor is
   collected by a supervisor; trip_cash counts neither, the driver's Excel
   reads 0.00, and so does the tile — naming them rather than saying none was
   "paid in cash". The card-machine fares and the supervisor's cash are not
   lost: they are terms of the check line, which closes on Earned. POS
   payments and Cash in hand left this tab in WTM1b (they are the Money
   tab's). REVERSION: drop the cashLabels branch in earnglance.js — the
   sentence claims a supervisor's cash fares were not cash and the first
   check fails; drop card_on_pos from the check line's terms and the second
   fails. */
const poPage = await render('posonly', 'earnings');
const po = tile(poPage, 'Cash collected by the driver');
check('card-machine (POS) and supervisor fares are not cash in the driver\'s hand: AED 0.00, naming both',
  po && po.value === 'AED 0.00' && /none of these bookings was cash in the driver’s hand: 29 pos-driver, 9 cash-supervisor/.test(po.sub)
  && !/was paid in cash/.test(po.sub), JSON.stringify(po));
const poCheck = poPage.caps.find((c) => /^Check:/.test(c)) || '';
check('…the AED 1,230.00 on the card machine and the AED 355.00 a supervisor took are named in the check, which closes on Earned',
  /hotel fares paid on the driver’s card machine AED 1,230\.00/.test(poCheck) && /cash a supervisor took at the hotel AED 355\.00/.test(poCheck)
  && /= AED 3,640\.00 Net Revenue/.test(poCheck) && (tile(poPage, 'Net Revenue') || {}).value === 'AED 3,640.00', poCheck);
check('…and POS payments and Cash in hand are not on this tab any more', !tile(poPage, 'POS payments') && !tile(poPage, 'Cash in hand')
  && !tile(poPage, 'Cash trips (including POS)'));

console.log('\na population is not coverage: nobody recorded how any of it was paid');

/* THE THIRD CAUSE OF cashTrips === 0, which the first fix did not separate: the
   bookings exist and nobody recorded how any of them was settled.
   /api/driver/mix builds the breakdown as `coalesce(payment_type,'unknown')`,
   so an unlabelled booking produces a row that never matches CASH_LABEL. The
   repaired sentence was STRONGER than the one it replaced — "none of their 84
   bookings in this window was paid in cash" — with no extra test behind it.

   REVERSION THAT PROVES THIS (since WTM1b, on Cash collected by the driver):
   drop the `!labelledTrips` branch from earnglance.js's cashWhy. The value
   returns to AED 0.00 and the sentence returns to claiming a measurement over
   84 bookings nobody classified. */
const up = await render('unknownpay', 'earnings');
const ut = tile(up, 'Cash collected by the driver');
check('a window whose every booking is unlabelled draws no cash figure at all',
  ut && ut.na && !/AED/.test(ut.value), JSON.stringify(ut));
check('…and says nobody recorded how it was paid, not that none of it was cash',
  ut && /records how it was paid/.test(why(ut)) && !/was paid in cash/.test(why(ut)), why(ut));
/* The panel under the tiles has to tell the same story the tile does, or the
   reader has two accounts of one fact. Asserted on `quiet`, whose payment list
   is EMPTY — unknownpay has a real 'unknown' row and draws a real ring, which
   is correct.

   REVERSION: restore the unconditional `donut(pay.body, mix.payment, {max:6})`.
   charts.js:donut falls through to empty() and "No data for this range yet"
   comes back on the one tab that is entirely about money. */
check('…and the payment panel gives a reason rather than the generic box',
  /no payment to break down/.test(quiet.all) && !/No data for this range yet/.test(quiet.all),
  (quiet.notes.join(' | ') || '').slice(0, 300));

console.log('\nthe Counted column states the reason the payload supports');

/* BOTH NEW SENTENCES NAMED A CAUSE THE PAYLOAD DISPROVES.
   api/driver_routes.js computes `days_used = count(*)` and
   `counted = round(sum(earnings),2)` over the SAME driver_payout_day rows,
   already restricted to `day BETWEEN $1 AND $2`. So `counted` is null exactly
   when in-window days DO exist and every one of them carries a null earnings —
   the days were resolved. MEASURED on production for the operator's driver:
   days_used 7 and 6, counted null on both, and the table printed "7" and
   "6 of 7" in its Days column while the sentence beneath it said none of them
   had been resolved onto a day inside the window.

   REVERSION THAT PROVES THIS: restore the single-branch caption "…and the
   server resolved none of them onto a day inside it…" and the static `absent:`
   string on the Counted column. Both assertions below fail. */
check('the caption does not claim the statements resolved onto no day here',
  !/resolved no(ne of them| part of)[^.]*onto a day inside it/.test(quiet.all),
  quiet.caps.filter((c) => /statement/i.test(c)).join(' | ').slice(0, 400));
check('…it says the resolved days carry no earnings figure',
  /resolved them onto 13 days inside it/.test(quiet.all)
  && /carries no earnings figure at all/.test(quiet.all),
  quiet.caps.filter((c) => /resolv/i.test(c)).join(' | ').slice(0, 400));

console.log('\nthe Quality tab does not tell a working driver they did not work');

/* `cd` is cancel_daily filtered to trips > 0, and cancel_daily.trips is
   `count(*) FILTER (WHERE outcome IS NOT NULL)` over trip_norm — NULL for every
   platform='fms' row and every row with a null status. So cd.length === 0 means
   "no row carries a normalised outcome", not "nobody worked". The first fix
   replaced hedged copy with a confident claim about a person's month.

   REVERSION THAT PROVES THIS: drop the `&& !workedQ` from the empty branch. The
   Quality tab tells a driver with 84 trips and 19 days worked that they worked
   no day in this window, and both assertions below fail. */
const upq = await render('unknownpay', 'quality');
check('a driver with 84 trips is not told they worked no day in this window',
  !/worked no day in this window/.test(upq.all),
  (upq.notes.join(' | ') || '').slice(0, 300));
check('…it says no day carries a trip whose outcome any platform reported',
  /no day of it carries a trip whose outcome any platform reported/.test(upq.all),
  (upq.notes.join(' | ') || '').slice(0, 300));

console.log('\na count over a population that does not exist is not a count');

/* HARSH EVENTS read 0 under "no matched distance" while PER 100 KM, the same
   numerator over a denominator, correctly read "not measured" beside it.
   Attribution is a join of alert rows against vehicle_driver_day rows; with no
   custody row the join has nothing on its right and the count comes back 0 for
   a reason that has nothing to do with driving. `telematics_journeys` is null
   exactly when plate_days is 0.

   REVERSION THAT PROVES THIS: remove the `qy.telematics_journeys === null`
   branch from the Harsh events tile. The digit comes back. */
const qual2 = await render('quiet', 'quality');
const he = tile(qual2, 'Harsh events');
check('harsh events over a window with no custody day draws no count',
  he && he.na && !/\d/.test(he.value), JSON.stringify(he));
check('…with a reason that says it is unmeasured, not clean',
  he && /no custody record places this driver in a car/.test(why(he)), why(he));
/* THE GUARD AGAINST OVER-CORRECTING: a driver whose cars ARE on the feed and
   who triggered nothing still gets the digit. telematics_journeys 3 on the
   unknownpay fixture. */
const he2 = tile(upq, 'Harsh events');
check('…while a driver the feed did see still reads a real 0',
  he2 && he2.value === '0', JSON.stringify(he2));

console.log('\nno full-size axis with nothing under it');

/* Trips per day drew a 1090x327 SVG holding 13 zero-height rects and no caption
   at all, on the first tab a reader opens — barChart's own empty() never fires
   because the ROWS exist and it is the VALUES that are nought.

   REVERSION THAT PROVES THIS: restore the unconditional
   `barChart(vol.body, daily.map(…), { x:'label', y:'trips' })`. The axis
   returns and the sentence goes. */
const ov = await render('quiet', 'overview');
check('trips per day says why it is empty instead of drawing an empty axis',
  /carries a trip for this driver, so every bar would be nought/.test(ov.all),
  (ov.notes.join(' | ') || '').slice(0, 300));
/* REVERSION: restore the unconditional percentileBars call. charts.js:empty()
   draws "NOTHING TO SHOW / No data for this range yet" above the true sentence
   and this fails. */
check('…and no panel on the tab prints the generic empty box at all',
  !/No data for this range yet/.test(ov.all),
  (ov.all.match(/Nothing to show[^.]{0,80}/g) || []).join(' | '));

console.log('\nthe one money tile that still drew a nought, and why it stays one');

/* MONEY IN read AED 0 on the tab the page OPENS on — one loud money nought
   beside four money tiles correctly reading an em dash, under a banner saying
   no trip of this driver's falls in the window. MEASURED on production:
   day_money 0, day_money_days 13, day_stmt_net 0, window_days 16.

   The FIGURE is right and must stay a digit: moneyParts returns NaN when
   day_money is null, and the tile already renders that as an absence, so a zero
   here means rows existed and summed to nought. By this brief's own rule that
   is a report about the window.

   The REASON was the defect. Both halves of `parts` test their value for TRUTH,
   so a statement half of nought and a priced half of nought both dropped out
   and the tile fell through to "what the platforms report this driver earned,
   across every channel" — a description of the tile, not a statement about
   these dates.

   REVERSION THAT PROVES THIS: remove the `if (p.gross === 0)` branch from
   moneyInTile in api/public/ui.js. The value is unchanged and the second
   assertion fails, which is the point: the number was never the bug. */
const mi = tile(ov, 'Net earnings');
// Was 'AED 0': a published nought now carries its fils like every money figure.
check('a nought the platforms published is still a number',
  mi && mi.value === 'AED 0.00', JSON.stringify(mi));
check('\u2026and the reason beside it names the days it was measured over',
  mi && /13 days in this window/.test(mi.sub) && /published about this window/.test(mi.sub),
  mi && mi.sub);
check('\u2026and does not fall through to a description of the tile',
  mi && !/^what the platforms report this driver earned/.test(mi.sub), mi && mi.sub);

console.log('\nthe Record tab is not four headings and a blank');

/* /api/performance/driver answers 404 for an id /api/driver/profile answers in
   full. The catch branch emptied all four panel bodies and returned, so the tab
   rendered as 92/110/92/92px of whitespace under four headings — literally the
   wall of blanks the operator sent a screenshot of.

   REVERSION THAT PROVES THIS: restore
   `[jobs.body, val.body, pos.body, tbl.body].forEach((b) => { b.innerHTML = ''; })`
   in driverrecord.js. All three assertions below fail. */
const recTab = await render('quiet', 'record');
check('a failed record read puts a reason in every panel it emptied',
  (recTab.notes.filter((n) => /could not be read/.test(n)).length) >= 5,
  `${recTab.notes.length} notes: ${recTab.notes.join(' | ').slice(0, 300)}`);
check('…and says the failure is not a measurement of the driver',
  /says nothing either way about what they did/.test(recTab.all), recTab.all.slice(0, 300));
/* REVERSION: drop the `tab === 'record'` branch from emptyWindowNote. The
   banner goes back to asserting the record is intact directly above a strip
   saying the record could not be read. */
check('…and the banner above it no longer claims the record is intact',
  !/not the record of it/.test(recTab.banner || ''), recTab.banner);

console.log('\nthe banner does not deny money the tab prints underneath it');

/* moneyMeasured never consulted e.fare, e.statement_cash, e.statement_gross or
   the periods' own cash_earnings, all four of which this tab renders. So one
   render could carry "none of it carries a money figure … no statement covering
   these dates has reached us" and, four lines lower, "The day-level statements
   covering 7 days of this window report AED 6,000 net, AED 250 already taken in
   cash."

   REVERSION THAT PROVES THIS: remove `e.fare != null || e.statement_cash != null`
   from moneyMeasured. The banner returns and the first assertion fails; restore
   the caption's old wording and the second fails. */
const dl = await render('daylevel', 'earnings');
check('a tab printing AED 6,000 does not open by saying no money was measured',
  !/none of it carries a money figure/.test(dl.all),
  (dl.notes.join(' | ') || '').slice(0, 300));
check('…and the empty statement table names the PAYOUT-PERIOD feed, not every feed',
  /No payout-period statement from any platform/.test(dl.all)
  && !/No statement from any platform covers a day of this window/.test(dl.all),
  dl.caps.join(' | ').slice(0, 300));

console.log('\na count of nought is a true count and stays a count');

/* REVERSION: none needed — this is the guard against over-correcting. If a
   future edit turns the empty window's COUNTS into dashes alongside its money,
   the identity card stops saying how much work is on record and this fails. */
check('the identity card still states 0 trips in this window as a number',
  /In this window 0 trips/.test(quiet.idcard), quiet.idcard);
check('…while still carrying the 1,203 trips that are on record',
  /1,203/.test(quiet.idcard), quiet.idcard);

console.log('\nthe empty window is explained once, above the tabs');

/* REVERSION: delete the `const ew = emptyWindowNote(prof, tab); if (ew) …` pair
   from renderDriver. Every assertion in this block fails and the page goes back
   to nine panels each explaining its own blank. */
check('a driver with no trip in this window gets a standing sentence',
  !!quiet.banner && quiet.banner.length > 60, quiet.banner);
check('…which names the window on the toolbar',
  /This month/.test(quiet.banner || ''), quiet.banner);
check('…and says the work is missing, not the record',
  /not the record of it/.test(quiet.banner || ''), quiet.banner);
/* Locale-agnostic: whatever dateStr renders, the banner and the card have to
   render the SAME string, which is the whole reason both read personRecord().
   REVERSION: derive lastEver inside emptyWindowNote from p.span.last_trip
   instead (null here) and the banner loses the date the card still shows. */
const DATE_29 = /(29 Mar(ch)? 2026|Mar(ch)? 29,? 2026)/;
check('…and dates their last trip from the record, as the card does',
  DATE_29.test(quiet.banner || '') && DATE_29.test(quiet.idcard || ''),
  `${quiet.banner} || CARD: ${quiet.idcard}`);

const never = await render('never', 'earnings');
/* REVERSION: collapse emptyWindowNote's two branches into one sentence. The two
   banners become identical and this fails — which is the point: a quiet month
   and an empty record are different facts about a person. */
check('a driver who has never had a trip gets a DIFFERENT sentence',
  !!never.banner && never.banner !== quiet.banner, never.banner);
check('…which says there is no work on record at all',
  /no work on record at all/.test(never.banner || ''), never.banner);
check('…and does not claim they merely did not work this period',
  !/not the record of it/.test(never.banner || ''), never.banner);
check('a driver who DID work in this window gets no banner at all',
  card.banner == null || !/falls in|ever reported a trip/.test(card.banner), card.banner);

console.log('\nthe banner changes its tail with the tab, and its head never does');

const quietTrips = await render('quiet', 'trips');
check('the same two sentences open the banner on another tab',
  quietTrips.banner && quietTrips.banner.startsWith(quiet.banner.split(' Every figure')[0]),
  quietTrips.banner);
/* REVERSION: drop EMPTY_WINDOW_TAIL from emptyWindowNote. Both tabs print the
   same sentence and the tab-specific half disappears. */
check('…with a tail that belongs to the tab being read',
  /There are no rows/.test(quietTrips.banner || '')
  && /which figures were never measured/.test(quiet.banner || ''),
  quietTrips.banner);

console.log('\nno tone: a man who took six months off is not an incident');

/* REVERSION: pass 'warn' to note() in renderDriver. The banner turns amber and
   the honest answer starts reading as a failure. */
const bannerClass = await page.evaluate(() => {
  const n = document.querySelector('.stack > .note');
  return n ? n.className : null;
});
check('the standing sentence carries no warn tone',
  bannerClass === 'note', bannerClass);

console.log('\nno chart draws a pattern nobody measured');

/* THE WORST OF THE LOT, AND IT IS ON THE TAB THE PAGE OPENS ON.
   startScatter filtered its days with `Number.isFinite(+d.first_hour)`. `+null`
   is 0 and 0 is finite, so all thirteen days that carry NO first trip passed —
   and the Overview tab drew thirteen dots along the 00:00 line, computed a
   quartile band from thirteen zeros, and captioned it "the middle half of start
   times (00:00–00:00). Each dot is one working day", under a DAYS WORKED tile
   reading 0. A fabricated shift pattern is worse than a fabricated figure: it
   is a whole picture of something that did not happen.

   REVERSION THAT PROVES THIS: restore `days.filter((d) =>
   Number.isFinite(+d.first_hour))` in startScatter. Thirteen circles come back
   and both assertions below fail. */
const over = await render('quiet', 'overview');
check('no start-time dot is plotted for a day with no first trip',
  over.scatterPoints === 0, `${over.scatterPoints} dots plotted`);
check('…and the panel says why it is empty instead of drawing a band',
  /no first trip to plot|records the hour of their first trip/.test(over.all),
  (over.all.match(/Nothing to show[^.]*\./g) || []).join(' | '));
check('…while the DAYS WORKED count beside it is still the number 0',
  (tile(over, 'Days worked') || {}).value === '0',
  JSON.stringify(tile(over, 'Days worked')));

/* REVERSION: restore `km: +d.km || 0` and the unconditional barChart in the
   Activity tab's distance panel. The bare axis comes back with no note at all. */
const act = await render('quiet', 'activity');
check('the distance panel says nothing was measured rather than drawing a bare axis',
  /no distance to plot/.test(act.all), (act.notes.join(' | ') || '').slice(0, 300));

console.log('\na sentence that interpolates its own emptiness');

/* driver.js printed, verbatim: "No cancellations on any of the 0 days this
   driver worked in this window." `cd` is the list of days with trips, `cd.length`
   is 0, and the sentence interpolated it — broken English on exactly the page an
   operator opens to ask why everything is blank, and, read as English, a claim
   of a clean cancellation record over a window with no work in it.

   REVERSION THAT PROVES THIS: remove the `if (!cd.length)` branch from
   tabQuality so the count falls through into the sentence again. */
const qual = await render('quiet', 'quality');
check('no sentence says "the 0 days this driver worked"',
  !/\b0 days this driver worked/.test(qual.all),
  (qual.all.match(/No cancellations[^.]*\./g) || []).join(' | '));
check('…it says there was no day on which anything could have been cancelled',
  /no day on which they could have cancelled/.test(qual.all),
  qual.notes.join(' | ').slice(0, 300));

console.log('\nthe fleet page’s twin of this tile carries the same guard');

/* api/public/app.js:2738 had the IDENTICAL collapse on the Finance page —
   `value: cash ? (…) : money(0)` — and the same true-but-narrow sub-line, "no
   cash booking in this range". Its distinguishing fact is the same one: the
   range's own booking count, from the /api/kpis it has already fetched.

   Asserted against the shipped module's SOURCE rather than its DOM, on the
   precedent of test/unauthorized_attribution_page.test.mjs's last block: that
   page's tiles sit behind nine endpoints and a settlement payload, and standing
   all of that up here would be testing the fixture. The two guards below are
   the two forms the defect can take, and they are exactly the two strings that
   were there.

   REVERSION THAT PROVES THIS: restore `: money(0)` on the Cash collected —
   measured portion tile, or restore the bare `: 'no cash booking in this range'`
   sub. One assertion each. */
const appSrcRaw = await (await fetch(`http://127.0.0.1:${port}/app.js`)).text();
/* Block comments stripped first. This file's house style is to quote the
   defective expression in the comment that explains why it is gone, so a naive
   grep for the old code finds the tombstone and reports the bug as still
   present. */
const appSrc = appSrcRaw.replace(/\/\*[\s\S]*?\*\//g, '');
check('the fleet cash tile no longer falls through to money(0)',
  !/money\(cash\.revenue\)\)\s*:\s*money\(0\)/.test(appSrc)
  && !/:\s*money\(0\),/.test(appSrc), 'api/public/app.js still renders money(0)');
check('…and its reason names the wider fact when no booking is in the range',
  /no booking of any kind falls in this range/.test(appSrc)
  && !/'no cash booking in this range'/.test(appSrc),
  'api/public/app.js still prints the narrow sentence');
/* REVERSION: restore `n: +r.amount || 0` in the Finance ledger chart, or the
   unconditional `cur.amount += +c.amount || 0` seed in componentTree. A null
   amount becomes a zero-length bar labelled with its category again. */
check('no hbars caller in app.js coerces a null amount to a zero-length bar',
  !/n:\s*\+[a-z]\.amount\s*\|\|\s*0/.test(appSrc),
  'api/public/app.js still passes `+x.amount || 0` to hbars');
check('…and componentTree records whether anything behind a category was valued',
  /cur\.measured = true/.test(appSrc) && /c\.amount != null/.test(appSrc),
  'api/public/app.js aggregates amounts from a zero seed regardless of nulls');
/* THE HALF OF THAT FIX THAT STOPPED AT THE CHART. `measured` gated the bars and
   the net, and the children table eighty lines below went on reading `c.amount`
   — seeded at 0 and left there — so one category was named in words as carrying
   no amount and then printed AED 0.00 in a column of measured ones.

   REVERSION THAT PROVES THIS: restore `amount: c.amount` in componentTree's
   rows.push and this fails. */
check('…and its children table carries an unvalued category through as null',
  /amount: c\.measured \? c\.amount : null/.test(appSrc),
  'api/public/app.js still prints AED 0.00 for a category nobody valued');
/* The fleet cash tile's denominator: /api/settlement/mix classifies only what
   it can and returns unlabelled_trips beside the classes, and the Finance
   page's own settlement caption says so. Naming k.trips as "bookings" quoted a
   denominator the same page calls the wrong one.

   REVERSION: restore `+k.trips > 0 ? money(0) : '—'` and the k.trips sentence. */
check('…and the fleet cash tile counts the bookings whose route was recorded',
  /settle\.unlabelled_trips/.test(appSrc)
  && /whose settlement route is/.test(appSrc),
  'api/public/app.js still measures cash over every booking in the range');

console.log('\nthe statement caption counts the statements that contributed');

/* "counted across 16 statements" was over e.periods.length while the total
   beside it was summed over the rows that carry a figure — and on a working
   driver measured through bin/live-ui.mjs one of those sixteen is null.

   REVERSION THAT PROVES THIS: restore
   `${countOf(e.periods.length, 'statement')}` in that caption. The sentence
   says 2 where 1 contributed and this fails. */
check('the total is stated across the statements it was summed over',
  /counted across 1 statement\b/.test(card.all) && !/counted across 2 statements/.test(card.all),
  (card.all.match(/AED[^.]{0,14} counted across[^.]*\./g) || []).join(' | '));
check('…and the ones that carried no figure are named rather than folded in',
  /carry no earnings figure on any day of|carries no earnings figure on any day of/.test(card.all),
  card.caps.filter((c) => /counted across/.test(c)).join(' | ').slice(0, 400));

await browser.close();
server.close();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
