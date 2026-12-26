/* The calculation audit of 2026-12-17, revenue and economics (FIX-STATUS
   CAL-R1, R2, R3, R4, R5, R8, R9, R10, R11, K3, K4, M2).
   ─────────────────────────────────────────────────────────────────────────
   Each finding was a figure that read one thing on production and was another
   when recomputed from the raw rows. This holds each one on synthetic rows
   shaped like the production case — never a real driver, id or token:

     R1   "N drivers paid" counted every Uber account with a zero payout row
     M2   a Yango summary with no money field was stored as a measured 0.00
     K4   the people ledger dropped set-aside fares without saying so
     R2/K3  economics/drivers folded people on a spelling of their name
     R3   the Overview delta compared raw driver_day while the tile was filled
     R4   the Net earnings caption left the derived open-week money unnamed
          and printed a rounding remainder as statement net
     R5   #causes said "no platform statement covers this month" of a month
          an Uber statement covered in full
     R8   /api/mix counted complimentary rides as revenue
     R9   the payout tree described the weeks inside the window, unlabelled
     R10  "Average fare … over N priced trips" counted cancellation fees
     R11  /api/day counted FMS journeys as dark bookings, the trend fell back
          to every offer for fare coverage, and paid_not_driving was per day

   Each check below was run against the code with its fix reverted and seen to
   fail (the revert proofs are recorded in FIX-STATUS). */
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { applySchema } from './schema.mjs';
import { mountAll } from './mount.mjs';
import { refreshRollups } from '../src/rollup.js';
import { summaryEarnings } from '../src/sources/yango.js';

let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? (pass++, console.log(`  ✓ ${n}`)) : (fail++, console.log(`  ✗ ${n} ${x}`)); };

const db = new PGlite();
await applySchema(db);
const q = (t, p = []) => db.query(t, p).then((r) => r.rows);

/* ── synthetic rows ──────────────────────────────────────────────────────── */
let seq = 0;
const trip = (platform, id, name, at, { price = null, status = 'completed', km = 12, fleet = 'ecosine',
  product = null, pay = 'cashless', plate = 'T00001' } = {}) => q(
  `INSERT INTO trip (platform, external_id, fleet_id, plate, driver_ext_id, driver_name,
     requested_at, ended_at, distance_km, status, price, product, payment_type)
   VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
  [platform, `${platform}-t${++seq}`, fleet, plate, id, name, `${at}T10:00:00+04:00`,
    `${at}T10:30:00+04:00`, km, status, price, product, pay]);
const perf = (platform, id, name, from, to, earnings, raw, { trips = 1, cash = null } = {}) => q(
  `INSERT INTO driver_performance (platform, fleet_id, driver_ext_id, driver_name, period_start,
     period_end, trips, earnings, cash_earnings, raw)
   VALUES ($1,'ecosine',$2,$3,$4,$5,$6,$7,$8,$9)`,
  [platform, id, name, from, to, trips, earnings, cash, raw ? JSON.stringify(raw) : null]);
const stmt = (platform, id, name, day, net, gross, { fleet = 'ecosine', periodDays = 1 } = {}) => q(
  `INSERT INTO driver_statement_day (platform, fleet_id, driver_name, driver_ext_id, day, gross, net,
     source, period_days)
   VALUES ($1,$2,$3,$4,$5,$6,$7,'api',$8)`,
  [platform, fleet, name, id, day, gross, net, periodDays]);

/* R1: one Uber account paid, one filed a zero row and a zero statement and
   never drove — the 138 of 240 the Revenue page called "paid". */
await trip('uber', 'u-p1', 'Test Driver One', '2026-11-03');
await trip('uber', 'u-p1', 'Test Driver One', '2026-11-04');
await perf('uber', 'u-p1', 'Test Driver One', '2026-11-03', '2026-11-03', 150, null);
await perf('uber', 'u-p1', 'Test Driver One', '2026-11-04', '2026-11-04', 120, null);
await perf('uber', 'u-p2', 'Test Driver Two', '2026-11-03', '2026-11-03', 0, null);
await perf('uber', 'u-p2', 'Test Driver Two', '2026-11-04', '2026-11-04', 0, null);
await stmt('uber', 'u-p1', 'Test Driver One', '2026-11-03', 140, 186);
await stmt('uber', 'u-p1', 'Test Driver One', '2026-11-04', 112, 150);
await stmt('uber', 'u-p2', 'Test Driver Two', '2026-11-03', 0, 0);
await stmt('uber', 'u-p2', 'Test Driver Two', '2026-11-04', 0, 0);
/* Paid by a statement and never drove at all — R11's one true
   "paid, not driving". */
await stmt('uber', 'u-p3', 'Test Driver Three', '2026-11-12', 75, 100);

/* R2/K3: one human on two accounts whose names differ by more than case or a
   repeated word. The spine (driver_platform_id) says they are one person. */
await q(`INSERT INTO driver (id, full_name) VALUES (9001, 'Sample Person Gamma')`);
await q(`INSERT INTO driver_platform_id (platform, external_id, driver_id) VALUES
           ('uber','u-s1',9001), ('bolt','b-s1',9001)`);
await trip('uber', 'u-s1', 'Sample Person Gamma', '2026-11-05');
await perf('uber', 'u-s1', 'Sample Person Gamma', '2026-11-05', '2026-11-05', 200, null);
await stmt('uber', 'u-s1', 'Sample Person Gamma', '2026-11-05', 190, 253);
await trip('bolt', 'b-s1', 'Sample Person Gamma Delta', '2026-11-06', { price: 50 });
/* The Bolt account's standing, filed under its own spelling: the person
   cannot earn on Bolt, which is the answer for the whole person. */
await q(`INSERT INTO driver_platform_state (platform, driver_ext_id, full_name, state, can_earn)
         VALUES ('bolt','b-s1','Sample Person Gamma Delta','blocked',false)`);
/* A Bolt booking nobody took: no fare, and no part of fare coverage (R11). */
await trip('bolt', 'b-s1', 'Sample Person Gamma Delta', '2026-11-06', { status: 'cancelled' });

/* M2: a Yango week whose summary carries trips and no money field. */
await trip('yango', 'y-1', 'Yango Tester One', '2026-11-07', { price: 60 });
await trip('yango', 'y-1', 'Yango Tester One', '2026-11-07', { price: 40 });
await perf('yango', 'y-1', 'Yango Tester One', '2026-11-02', '2026-11-08',
  summaryEarnings({ count_orders_completed: 2 }), { count_orders_completed: 2 }, { trips: 2 });
/* R11: FMS journeys the same day — telematics, never a booking. */
for (let i = 0; i < 3; i++) await trip('fms', null, null, '2026-11-07', { status: 'completed', km: 30 });

/* K4: a GENUINE zero payout beside a priced booking, in October. */
await trip('yango', 'y-2', 'Yango Tester Two', '2026-10-12', { price: 80 });
await perf('yango', 'y-2', 'Yango Tester Two', '2026-10-12', '2026-10-18', 0,
  { price_cash: 0, price_cashless: 0, count_orders_completed: 1 });

/* M2's restatement: a row stored as 0.00 by the old collector. */
await perf('yango', 'y-3', 'Yango Tester Three', '2026-08-03', '2026-08-09', 0,
  { count_orders_completed: 1 });

/* R8: hotel — a complimentary ride, and per-km pairs. */
await trip('hotel', 'h-1', 'Hotel Driver One', '2026-11-08', { price: 300, pay: 'FOC', product: 'drop_off', km: 10 });
await trip('hotel', 'h-1', 'Hotel Driver One', '2026-11-08', { price: 100, pay: 'offline', product: 'drop_off', km: 10 });
await trip('hotel', 'h-1', 'Hotel Driver One', '2026-11-08', { price: 60, pay: 'offline', product: 'drop_off', km: null });
await trip('hotel', 'h-1', 'Hotel Driver One', '2026-11-08', { price: 40, pay: 'offline', product: 'drop_off', km: 5 });
await trip('hotel', 'h-1', 'Hotel Driver One', '2026-11-09', { price: 350, pay: 'offline', product: 'hourly', km: null });
await trip('hotel', 'h-1', 'Hotel Driver One', '2026-11-09', { price: 400, pay: 'offline', product: 'hourly', km: null });
await trip('hotel', 'h-1', 'Hotel Driver One', '2026-11-09', { price: 350, pay: 'offline', product: 'hourly', km: 10 });

/* R10: an Uber cancellation that charged a fee — priced, not a trip. */
await trip('uber', 'u-p1', 'Test Driver One', '2026-11-04', { price: 18, status: 'rider_cancelled' });

/* R5's control: a month of unpriced Uber work with no payout and no
   statement — the month the sentence was written for. */
await trip('uber', 'u-p1', 'Test Driver One', '2026-09-10');

/* R9: the payout tree, with weeks straddling both edges of November. Filed
   under the account's own name, as Uber files it: the rollup derives
   statement days from these rows, and a nameless one would key a second
   person onto the same account. */
for (const [a, b, amt] of [['2026-10-26', '2026-11-01', 500], ['2026-11-02', '2026-11-08', 300],
  ['2026-11-30', '2026-12-06', 200]]) {
  await q(`INSERT INTO driver_earnings_component (platform, driver_ext_id, period_start, period_end,
             category, parent, amount, fleet_id, driver_name)
           VALUES ('uber','u-p1',$1,$2,'your_earnings',NULL,$3,'ecosine','Test Driver One')`, [a, b, amt]);
}

/* R3/R4: an Uber statement week still open today, in its own fleet. Closed
   days carry a 75% keep-rate; the open week's statement so far is a sliver
   spread over all seven days, a part of a fils left over by rounding. */
const shift = (d, n) => { const x = new Date(`${d}T00:00:00Z`); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const TODAY = new Date(Date.now() + 4 * 3600e3).toISOString().slice(0, 10);
for (let i = -20; i <= -4; i++) {
  const d = shift(TODAY, i);
  await trip('uber', 'u-r3', 'Open Week Driver', d, { price: 100, fleet: 'egari' });
  await stmt('uber', 'u-r3', 'Open Week Driver', d, 75, 100, { fleet: 'egari', periodDays: 7 });
}
for (let i = -3; i <= 3; i++) {
  const d = shift(TODAY, i);
  if (i <= 0) await trip('uber', 'u-r3', 'Open Week Driver', d, { price: 100, fleet: 'egari' });
  await stmt('uber', 'u-r3', 'Open Week Driver', d, 10.004, 13, { fleet: 'egari', periodDays: 7 });
}

/* The migration's restatement re-run over rows the old collector wrote
   (applySchema ran it over an empty table). */
await db.exec(readFileSync(new URL('../sql/schema_v139.sql', import.meta.url), 'utf8'));
await refreshRollups({ db });

const { get: raw, server } = await mountAll(db);
const get = async (p) => {
  const r = await raw(p);
  if (r.status !== 200 || !r.body) { fail++; console.log(`  ✗ ${p} answered ${r.status}: ${JSON.stringify(r.body || r.raw).slice(0, 300)}`); return {}; }
  return r.body;
};
const NOV = 'from=2026-11-01&to=2026-11-30&fleet=ecosine';

/* ── M2: absent is not zero ─────────────────────────────────────────────── */
console.log('M2 — a Yango summary with no money field');
check('a summary carrying none of the three money fields is NULL, not 0.00',
  summaryEarnings({ count_orders_completed: 4, work_time_seconds: 3600 }) === null,
  String(summaryEarnings({ count_orders_completed: 4 })));
check('a summary carrying them is the net: cash + cashless + the (negative) commission',
  summaryEarnings({ price_cash: '10', price_cashless: 30, price_platform_commission: -9 }) === 31);
check('a summary filing them as zero is a real zero',
  summaryEarnings({ price_cash: 0, price_cashless: 0 }) === 0);
const [y3] = await q(`SELECT earnings FROM driver_performance WHERE driver_ext_id = 'y-3'`);
const [y2] = await q(`SELECT earnings FROM driver_performance WHERE driver_ext_id = 'y-2'`);
check('schema_v139 restates a stored 0.00 whose summary carried no money field to NULL',
  y3.earnings === null, String(y3.earnings));
check('…and leaves a zero the summary actually filed alone', Number(y2.earnings) === 0, String(y2.earnings));

/* ── R1: people PAID ─────────────────────────────────────────────────────── */
console.log('R1 — drivers paid');
const K = await get(`/api/kpis?${NOV}`);
check('/api/kpis payout_drivers counts the people a payout paid, not every account with a row',
  K.payout_drivers === 2, `${K.payout_drivers} (expected 2: u-p1, u-s1)`);
check('…and payout_accounts the accounts', K.payout_accounts === 2, String(K.payout_accounts));
/* Review: the Bank-collection tile prints "wired by ‹payout_platforms›", and
   this listed every platform with a ROW — Yango's no-money week included. */
check('/api/kpis payout_platforms names the channels that wired money, not every channel with a row',
  JSON.stringify(K.payout_platforms) === '["uber"]', JSON.stringify(K.payout_platforms));
const R = await get(`/api/revenue?${NOV}`);
const ru = (R.platforms || []).find((p) => p.platform === 'uber') || {};
check('/api/revenue Uber payout_drivers: 2, not the 3 accounts with a row',
  ru.payout_drivers === 2, String(ru.payout_drivers));
check('/api/revenue Uber statement_drivers: 3 with a statement that says something, not 4',
  ru.statement_drivers === 3, String(ru.statement_drivers));

/* ── M2 through the pages: Yango's no-money week ─────────────────────────── */
const ry = (R.platforms || []).find((p) => p.platform === 'yango') || {};
check('a Yango week with no money field is no payout day',
  (ry.payout_days ?? 0) === 0 && ry.payouts == null, `payout_days ${ry.payout_days}, payouts ${ry.payouts}`);
check('…so Yango is counted on its fares, as the asset ledger and driver_day count it',
  ry.basis === 'fares' && Number(ry.best) === 100, `${ry.basis} ${ry.best}`);

/* ── R2/K3: one person, one row ──────────────────────────────────────────── */
console.log('R2/K3 — who is one person');
const D = await get(`/api/economics/drivers?${NOV}&basis=mixed`);
const rows = D.rows || [];
const gam = rows.filter((r) => (r.ids || []).some((id) => id === 'u-s1' || id === 'b-s1'));
check('two accounts the spine holds as one person are one row, however their names are spelled',
  gam.length === 1, `${gam.length} rows: ${gam.map((r) => r.driver_name).join(' | ')}`);
check('…carrying both accounts', gam[0] && gam[0].ids.includes('u-s1') && gam[0].ids.includes('b-s1'),
  JSON.stringify(gam[0]?.ids));
check('…and both channels\' money: the Uber statement 190 plus the Bolt fares 50',
  gam[0] && Number(gam[0].money) === 240, String(gam[0]?.money));
check('…ranked on all of it per day worked (2 days)',
  gam[0] && Number(gam[0].aed_per_day_worked) === 120, String(gam[0]?.aed_per_day_worked));
check('…and carrying the standing filed against either account, not against a spelling',
  gam[0] && gam[0].can_earn === false, String(gam[0]?.can_earn));

/* ── K4: never silently dropped ──────────────────────────────────────────── */
console.log('K4 — set-aside fares on the people ledger');
const y1 = rows.find((r) => (r.ids || []).includes('y-1'));
check('a Yango driver whose summary reported no money is counted on his fares and is earning',
  y1 && Number(y1.money) === 100 && y1.band === 'earning', JSON.stringify(y1 && { m: y1.money, b: y1.band }));
const DO = await get('/api/economics/drivers?from=2026-10-01&to=2026-10-31&fleet=ecosine&basis=mixed');
const y2r = (DO.rows || []).find((r) => (r.ids || []).includes('y-2'));
check('a genuine zero payout beside a priced booking returns the fares it set aside',
  y2r && Number(y2r.set_aside_fares) === 80 && y2r.money == null,
  JSON.stringify(y2r && { m: y2r.money, s: y2r.set_aside_fares }));
check('…and bands him money_unstated, not "drove, no money"', y2r && y2r.band === 'money_unstated', y2r?.band);
check('…counted in totals.money_unstated and totals.set_aside_fares, not in drove_unpaid',
  DO.totals?.money_unstated === 1 && Number(DO.totals?.set_aside_fares) === 80 && DO.totals?.drove_unpaid === 0,
  JSON.stringify(DO.totals && { u: DO.totals.money_unstated, s: DO.totals.set_aside_fares, d: DO.totals.drove_unpaid }));

/* ── R5: a statement-covered month is not "no statement" ──────────────────── */
console.log('R5 — the causes month note');
const T = await get('/api/trend/monthly?fleet=ecosine');
const nov = (T.months || []).find((m) => m.m === '2026-11') || {};
const sep = (T.months || []).find((m) => m.m === '2026-09') || {};
check('a month an Uber statement covers is not flagged income_missing',
  nov.income_missing === false, `${nov.income_missing} (statements ${nov.accounted_statements})`);
check('a month of unpriced work with neither payout nor statement still is',
  sep.income_missing === true, String(sep.income_missing));

/* ── R11: the trend's fare coverage over the bookings that could carry one ── */
console.log('R11 — dark bookings and paid_not_driving');
const [rm] = await q(`SELECT chargeable_bookings FROM rollup_month
                       WHERE month = '2026-11-01' AND platform = 'bolt' AND fleet_id = 'ecosine'`);
check('rollup_month carries chargeable_bookings: 1 Bolt booking could carry a fare, not 2',
  rm && rm.chargeable_bookings === 1, JSON.stringify(rm));
check('the trend reads no Bolt booking as dark when every one that could carry a fare did',
  !(nov.dark_bookings > 0), `dark_bookings ${nov.dark_bookings}`);
const DAY = await get('/api/day?day=2026-11-07');
check('/api/day: FMS telematics journeys are not dark bookings',
  !(DAY.headline?.dark_bookings > 0), `dark_bookings ${DAY.headline?.dark_bookings}`);
/* No fleet chip: a day with money and no trip carries no fleet on driver_day
   (an account's fleet comes from its trips), which is a separate absence. */
const C = await get('/api/compare/period?from=2026-11-01&to=2026-11-30');
check('paid_not_driving is the people with no trip all window and money that is not zero',
  C.now?.paid_not_driving === 1, `${C.now?.paid_not_driving} (expected 1: u-p3)`);

/* ── R3/R4: the open week, on the tile's own basis ───────────────────────── */
console.log('R3/R4 — the open Uber week');
const W = `from=${shift(TODAY, -3)}&to=${TODAY}&fleet=egari`;
const CW = await get(`/api/compare/period?${W}`);
check('compare/period puts the open week on the tile\'s basis: 4 days × 100 × 75% = 300',
  Math.abs(Number(CW.now?.money) - 300) < 0.03, String(CW.now?.money));
check('…so the delta against four closed days at 75 is flat, not a collapse',
  CW.change_pct?.money === 0, `${CW.change_pct?.money}%`);
const KW = await get(`/api/kpis?${W}`);
check('/api/kpis names the derived open-week money', Number(KW.accounted_derived) === 300, String(KW.accounted_derived));
check('…and a rounding remainder left in statements is no statement (null, not 0.02)',
  KW.accounted_statements == null, String(KW.accounted_statements));

/* ── R4, R10: the captions, from the page's own functions ────────────────── */
const sliceFn = (file, name) => {
  const src = readFileSync(new URL(`../api/public/${file}`, import.meta.url), 'utf8');
  const at = src.indexOf(`function ${name}(`);
  const end = src.indexOf('\n}\n', at);
  return src.slice(at, end + 2);
};
const stubs = {
  money: (v) => (v == null ? '—' : `AED ${Number(v).toFixed(2)}`),
  fmt: (v) => String(v), pct: (v) => `${v}%`, sourceLabel: (s) => s, href: (x) => `#${x}`,
  countOf: (n, w) => `${n} ${w}`, plural: (n, a, b) => (n === 1 ? a : b), andList: (xs) => xs.join(', '),
};
const live = (file, name) => new Function('ctx', `with (ctx) { return (${sliceFn(file, name)}); }`)(
  new Proxy(stubs, { has: (t, k) => !(k in globalThis) || k in t, get: (t, k) => (k in t ? t[k] : () => '') }));
/* R4 became REV1 (docs/REVAMP-PLAN.md): the overview's money is Net Revenue
   from the Income Statement, never the mixed-basis accounted total. The page
   prints the statement's own lines since 2026-12-25 (overview.js); the browser
   half is in test/arkiv_today.test.mjs. */
const ovSrc = readFileSync(new URL('../api/public/overview.js', import.meta.url), 'utf8');
check('REV1: the overview prints the Income Statement\u2019s own lines', /rev\.body\.append\(statement\(revenueLines\(inc\)\)\)/.test(ovSrc));
check('REV1: \u2026and never reads the mixed-basis total, under any name', !/accounted|Net earnings/.test(ovSrc.replace(/\/\*[\s\S]*?\*\//g, '')));
check('REV1: \u2026Net Revenue not measured carries the statement\u2019s own reason', /amt\(inc\?\.net_revenue, inc\?\.net_revenue_absent_reason\)/.test(ovSrc));
/* The caption moved to finance.js tiersPanel (2026-12-25). It is read by
   running the panel function: the first kpiRow it draws carries the tile. */
let tiles10 = [];
const panel10 = { body: { innerHTML: '', append() {} } };
Object.assign(stubs, { kpiRow: (t) => { tiles10 = t; return {}; }, productName: (r) => r.label, T: { GROSS_REVENUE: 'Gross Revenue', REVENUE_PER_TRIP: 'Revenue per Trip', REVENUE_PER_KM: 'Revenue per km' },
  tableFrom: () => ({}), el: () => ({ append() {} }), foldRows: () => {} });
live('finance.js', 'tiersPanel')(panel10, [{ label: 'uber: UberX', n: 25181, priced_n: 25181, revenue: 64.03 * 25181 }], [], { avg_fare: 64.03, priced_trips: 25181, priced_fee_bookings: 576 });
const avg = (tiles10.find((t) => t.label === 'Revenue per Trip') || {}).sub || '';
check('R10: the Revenue per Trip caption says priced BOOKINGS and how many are fees',
  /25181 bookings that carry a fare/.test(avg) && /576 of them a cancellation/.test(avg) && !/trips/.test(avg), avg);
const K10 = await get(`/api/kpis?${NOV}`);
check('R10: /api/kpis counts the priced bookings that did not complete', K10.priced_fee_bookings === 1,
  String(K10.priced_fee_bookings));

/* ── R8: complimentary rides are not revenue ─────────────────────────────── */
console.log('R8 — /api/mix');
const MP = await get(`/api/mix?by=platform&${NOV}`);
const mh = (Array.isArray(MP) ? MP : []).find((r) => r.label === 'hotel') || {};
check('hotel revenue excludes the complimentary ride: 1,300 over 6 priced, not 1,600 over 7',
  Number(mh.revenue) === 1300 && mh.priced_n === 6, `${mh.revenue} over ${mh.priced_n}`);
const MX = await get(`/api/mix?by=product&${NOV}`);
const drop = (Array.isArray(MX) ? MX : []).find((r) => r.label === 'hotel: drop_off') || {};
const hourly = (Array.isArray(MX) ? MX : []).find((r) => r.label === 'hotel: hourly') || {};
check('per km pairs the revenue of the rows WITH a distance with that distance: 140 / 15 km',
  Number(drop.revenue_per_km) === 9.33, String(drop.revenue_per_km));
check('…and is absent where fewer than half the priced rows carry one (1 hourly charter in 3)',
  hourly.revenue_per_km === null, String(hourly.revenue_per_km));

/* ── R9: the payout tree says which days it describes ────────────────────── */
console.log('R9 — the payout tree span');
const sp = R.components_span || {};
check('components_span names the weeks wholly inside the window: Nov 2 to Nov 8',
  sp.from === '2026-11-02' && sp.to === '2026-11-08' && sp.days === 7 && sp.whole_window === false,
  JSON.stringify(sp));
const note = live('revenue.js', 'treeSpanNote')({ components_span: sp });
check('…and the page prints it under the tree', /wholly inside this window/.test(note) && /7 of its 30 days/.test(note), note);

/* ── Review: what the captions claim ─────────────────────────────────────── */
console.log('Review — captions and the fee count');
/* R10: a priced ride that is neither completed nor cancelled (the hotel
   channel's 'started' maps to outcome 'other') stays in the priced bookings
   and is NOT "a cancellation that carried only a fee". Added last so no
   figure above moves. */
await trip('hotel', 'h-9', 'Hotel Driver Nine', '2026-11-20', { price: 300, pay: 'offline', status: 'started' });
const K10b = await get(`/api/kpis?${NOV}`);
check('R10: a priced ride with outcome other is a priced booking but not a cancellation fee',
  K10b.priced_trips === K10.priced_trips + 1 && K10b.priced_fee_bookings === 1,
  `priced ${K10.priced_trips} → ${K10b.priced_trips}, fees ${K10b.priced_fee_bookings}`);
/* R1's sibling on #unit: the people ledger carries everyone with a payout
   ROW, and a zero row is not a payment — the caption must not call them paid
   (u-p2 filed only zero rows and never drove). */
const ED = await get(`/api/economics/drivers?${NOV}&basis=mixed`);
const p2 = (ED.rows || []).find((r) => (r.ids || []).includes('u-p2')) || {};
check('a person with only zero payout rows is on the people ledger under No trip, not earning',
  p2.band === 'idle', String(p2.band));
const econSrc = readFileSync(new URL('../api/public/economics.js', import.meta.url), 'utf8');
check('…and #unit never says the ledger\'s people "were paid" — it says they were in a payout file, in both places',
  !/who drove or were paid|(?:and|or) (?:was|were) paid/.test(econSrc) && /was in a payout file for them/.test(econSrc) && /who drove or were in a payout file/.test(econSrc));
/* R3: the Overview prints no change on this money any more (overview.js,
   2026-12-25), so there is no caption to name its basis; the answer still
   carries it for whoever asks. */
check('the comparison still says when its money is moved off driver_day for the open week', CW.now?.open_week_delta != null);

server.close();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
