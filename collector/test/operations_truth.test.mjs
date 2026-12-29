/* The Operations pages, read over data they were not drawn for: one channel,
   one month, no booking at all, a car with no model on record.
   ───────────────────────────────────────────────────────────────────────
   The review of 2026-12-25 opened each page over an empty database, one day of
   twelve Uber bookings, and fourteen months of four made-up channels. Every
   sentence below was on the screen and was not so. The names and plates are
   made up.

   Proved by taking each part out and watching its check fail (2026-12-25):
     · weekdayCells mapping only the answer's cells   -> "a weekend day is its days’ own average"
     · noDay without `w.days ?`                       -> "a quiet week is not “no whole day”"
     · nobodyTook() saying "No channel"               -> "a page narrowed to Bolt speaks of Bolt"
     · `rows.length ?` out of ended()                 -> "no booking is not a failed load"
     · ended() on r.n again                           -> "a column adds up to its foot"
     · /black|comfort|lux|premier/ put back           -> "Black and Comfort are those two"
     · the '(unknown)' test out of modelOf            -> "plates with no model are not one model"
     · `under` read from premium_gap_pct              -> "a car three points under says three"
     · `missed` back to `bolt`                        -> "Bolt’s report counts as Bolt’s"
     · `unsaid` always null                           -> "Yango never says by whom"
     · the one-month claim taken out                  -> "one month is not a comparison"
     · NONE_OF[kind] back to the bookings' words      -> "no tracker journey is not “no booking”"
     · the unit map of mockapi.mjs back to '%'        -> "a trip distance is in km"
     · hourProfile over the answer's hours alone      -> "an hour with no booking is the quietest"
     · the marked-in-the-table line taken out         -> "a holiday marked in the table is not “no list”"
     · andList for orList                             -> "none of three is said with or"
     · `none` always false in analyst.js              -> "no night of checks is not nought findings"
     · the Period column back                         -> "one period for all is said once"
     · scope() out of the average's sentence          -> "one channel’s average is said to be that
       channel’s"
     · whiteSpace left alone                          -> "the driver report fits a 1500 px screen" */
import express from 'express';
import { launchChromium } from './browser.mjs';
import { splitLive, weekShape, hourProfile } from '../api/public/demand.js';

let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? (pass++, console.log(`  ✓ ${n}`)) : (fail++, console.log(`  ✗ ${n} ${x}`)); };
const J = (x) => JSON.stringify(x);

/* ── a weekend day's average, worked out without a browser ─────────────── */
{
  /* Two whole weeks, Monday 2 to Sunday 15 November 2026. Nine bookings on one
     Saturday at 10:00 and nothing else on any weekend day; one booking each
     weekday at 08:00. */
  const days = Array.from({ length: 14 }, (_, i) => ({ d: `2026-11-${String(2 + i).padStart(2, '0')}`, trips: 0 }));
  const grid = [{ dow: 6, h: 10, trips: 8 }, { dow: 0, h: 11, trips: 1 }, ...[1, 2, 3, 4, 5].map((dow) => ({ dow, h: 8, trips: 2 }))];
  const w = splitLive(days, { now: new Date('2026-12-01T08:00:00Z') });
  const s = weekShape(grid, w, { hour: 12 });
  check('a weekend day is its days’ own average: 9 bookings over 4 weekend days', s.we === 9 / 4 && s.wd === 1, J([s.we, s.wd]));
}

{
  const p = hourProfile([{ h: 9, trips: 6 }, { h: 14, trips: 3 }], { days: 3 });
  const quiet = p.ranked.reduce((b, r) => (r.rate < b.rate ? r : b));
  check('an hour with no booking is the quietest, and has its place on the chart', p.rows.length === 24 && quiet.rate === 0 && p.peak.h === 9 && p.share === 67, J([p.rows.length, quiet, p.share]));
  check('…and an answer with no hour in it stays empty', hourProfile([], { days: 3 }).rows.length === 0);
}

const { app: mockApp } = await import('../mockapi.mjs');
let S = {};
const app = express();
app.use((req, r, next) => { const f = S[req.path]; if (f === undefined) return next(); return r.json(typeof f === 'function' ? f(req.query) : f); });
app.use(express.static('api/public'));
app.use(mockApp);
const server = app.listen(0);
const base = `http://127.0.0.1:${server.address().port}`;
const browser = await launchChromium();
const errors = [];
const open = async (hash, stubs = {}, { width = 1440, act } = {}) => {
  S = stubs;
  const ctx = await browser.newContext({ viewport: { width, height: 1000 }, reducedMotion: 'reduce', serviceWorkers: 'block' });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`${hash}: ${String(e.message).slice(0, 160)}`));
  await page.goto(`${base}/?ui=desktop#${hash}`, { waitUntil: 'load' });
  await page.waitForFunction(() => { const v = document.querySelector('#view'); return v?.querySelector('.kpis, .glance, .empty') && !/Loading/.test(v.textContent); }, null, { timeout: 30000 });
  await page.waitForTimeout(600);
  if (act) await act(page);
  const out = await page.evaluate(() => {
    const t = (n) => (n?.innerText || '').replace(/\s+/g, ' ').trim();
    const panel = (k) => document.querySelector(`[data-panel="${k}"]`);
    return { view: t(document.querySelector('#view')), claim: t(document.querySelector('.vdct')),
      tiles: Object.fromEntries([...document.querySelectorAll('.glance .kpi, .kpis .kpi, .glance > *')].map((k) => [t(k.querySelector('.k, .kl, .lbl, dt') || k.firstElementChild), t(k)])),
      panels: Object.fromEntries([...document.querySelectorAll('[data-panel]')].map((p) => [p.dataset.panel, t(p)])),
      rows: Object.fromEntries([...document.querySelectorAll('[data-panel]')].map((p) => [p.dataset.panel, [...p.querySelectorAll('tbody tr, tfoot tr')].map((r) => [...r.cells].map((c) => ({ t: t(c), why: c.querySelector('[title]')?.title || '' })))])),
      heads: Object.fromEntries([...document.querySelectorAll('[data-panel]')].map((p) => [p.dataset.panel, [...p.querySelectorAll('thead th')].map(t)])),
      wide: [...document.querySelectorAll('#view .tscroll')].filter((x) => x.scrollWidth > x.clientWidth + 1).map((x) => [x.closest('[data-panel]')?.dataset.panel, x.scrollWidth, x.clientWidth]),
      panelOf: !!panel, over: document.documentElement.scrollWidth - window.innerWidth };
  });
  await ctx.close();
  return out;
};
const tile = (o, name) => Object.entries(o.tiles).find(([, v]) => v.startsWith(name))?.[1] || '';

/* ── no booking at all, on one channel ─────────────────────────────────── */
const dayBack = (n) => new Date(Date.now() + 4 * 36e5 - n * 864e5).toISOString().slice(0, 10);
const quiet = Array.from({ length: 15 }, (_, i) => ({ d: dayBack(14 - i), trips: 0, completed: 0, cancelled: 0, drivers: 0, km: 0, revenue: null, priced_trips: 0, uncollected: false }));
{
  const o = await open('demand?platform=bolt&days=15', { '/api/trips/daily': quiet, '/api/trips/hourly': [], '/api/trips/heatmap': [], '/api/context': [] });
  check('a quiet week is not “no whole day”: the reason is that nothing was booked',
    /no booking in these dates/.test(tile(o, 'Busiest hour')) && !/no whole day/.test(o.view), tile(o, 'Busiest hour'));
  check('…the average weekend day is nought, not missing', /Average weekend day 0/.test(o.view), tile(o, 'Average weekend day'));
  check('…and a channel is called by its name', /No booking on Bolt in these dates/.test(o.view) && !/on bolt/.test(o.view), o.view.slice(0, 200));
  const why = o.rows['demand-days'][0]?.map((c) => c.why).join('|') || '';
  check('…a day with no booking says so, and not that a platform kept its outcomes back', /no booking on this day/.test(why) && !/how the bookings of this day ended/.test(why), why);
}
{
  const zero = { trips: 0, bookable_trips: 0, completed_trips: 0, cancelled_by_rider: 0, cancelled_by_driver: 0, telematics_journeys: 0 };
  const held = [{ platform: 'uber', fleet_id: 'ecosine', bookings: 500, window_bookings: 12, windowed: true, collection_status: 'ok', collection_at: '2026-12-25T08:00:00Z' }];
  const o = await open('platforms?platform=bolt', { '/api/mix': [], '/api/kpis': zero, '/api/platforms': held });
  check('a page narrowed to Bolt speaks of Bolt, not of every channel', /^Bolt took no booking in these dates/.test(o.claim) && !/No channel took/.test(o.view), o.claim);
  check('no booking is not a failed load', /none has an outcome/.test(o.panels['plat-ends']) && !/did not load/.test(o.view), o.panels['plat-ends']);
  check('a channel we hold nothing from is not called “not collecting”', /Nothing held from Bolt, Hotel and Yango/.test(o.view) && !/not collecting/.test(o.view), o.view.slice(-600));
}

{
  const o = await open('platforms?days=16', { '/api/mix': (q) => (q.by === 'platform' ? [{ label: 'uber', n: 12, revenue: null, priced_n: 0 }] : [{ label: 'ecosine', n: 12, revenue: null, priced_n: 0 }]) });
  check('none of three is said with or, not and', /No booking came from \S+, \S+ or the hotel channel in these dates/.test(o.view) || /No booking came from [^.]* or [^.]* in these dates/.test(o.view), o.view.slice(0, 500));
  const n = await open('platforms', { '/api/mix': [] });
  check('no booking on any channel is said once', /No channel took a booking/.test(n.claim) && !/No booking came from/.test(n.view), n.claim);
  /* With the menu folded: beside the open one (2026-12-29) the page has 244px less,
     and the report scrolls in its own frame, the drivers' names staying in view. */
  const f = await open('platforms/funnel', {}, { width: 1500, act: async (p) => { await p.click('#navFold'); await p.waitForTimeout(400); } });
  check('one period for all is said once, over the table', /One row per driver, .+ to /.test(f.panels['funnel-drivers']) && !f.heads['funnel-drivers'].includes('Period'), J(f.heads['funnel-drivers']));
  check('the driver report fits a 1500 px screen with the menu folded', f.wide.length === 0, J(f.wide));
}
{
  /* Fourteen whole days with weather, and a holiday on today only. */
  const days = Array.from({ length: 15 }, (_, i) => ({ d: dayBack(14 - i), trips: 20 + i, completed: 20, cancelled: 0, drivers: 5, km: 100, revenue: null, priced_trips: 0, uncollected: false }));
  const ctx = days.map((r, i) => ({ day: r.d, temp_max: 30 + (i % 5), temp_min: 20, precipitation: 0, is_ramadan: false, is_holiday: i === 14, holiday_name: i === 14 ? 'Test Holiday' : null }));
  const h = await open('demand?days=15', { '/api/trips/daily': days, '/api/context': ctx });
  check('a holiday marked in the table is not “no list of them is collected”', /Test Holiday/i.test(h.view) && /Public holidays 0 one marked above, not a whole day/.test(h.view), tile(h, 'Public holidays'));
  const z = await open('demand?days=15', { '/api/trips/daily': days, '/api/context': ctx.map((c) => ({ ...c, is_holiday: false, holiday_name: null })) });
  const y = await open('demand?days=15&platform=yango', { '/api/trips/daily': days, '/api/context': ctx });
  check('one channel’s average is said to be that channel’s', /averaged \d+ bookings a day on Yango\./.test(y.view) && /averaged \d+ bookings a day\./.test(h.view), y.view.slice(0, 300));
  check('…and with none on record the tile says no list is held', /Public holidays Not held no list of them is collected/.test(z.view), tile(z, 'Public holidays'));
}

/* ── the outcomes and the rate beside them are one count ───────────────── */
{
  const K = { uber: { trips: 96, bookable_trips: 96, completed_trips: 90, completion_pct: '93.8', cancelled_by_rider: 6 },
    yango: { trips: 50, bookable_trips: 50, completed_trips: 40, completion_pct: '80.0', cancelled_unsaid: 10 } };
  const o = await open('platforms', { '/api/mix': (q) => (q.by === 'platform' ? [{ label: 'uber', n: 100, revenue: 5000, priced_n: 90 }, { label: 'yango', n: 50, revenue: 900, priced_n: 40 }]
    : [{ label: 'ecosine', n: 150, revenue: 5900, priced_n: 130 }]),
  '/api/kpis': (q) => ({ cancelled_by_rider: 0, cancelled_by_driver: 0, declined_offers: 0, other_outcome: 0, no_outcome: 0, cancelled_unsaid: 0,
    ...(K[q.platform] || { trips: 146, bookable_trips: 146, completed_trips: 130, completion_pct: '89.0' }) }), '/api/platforms': [] });
  const R = o.rows['plat-ends'], col = o.heads['plat-ends'].indexOf('Uber');
  const n = (c) => Number(String(c.t).split(' ')[0].replace(/,/g, '')) || 0;
  const parts = R.slice(0, -1).reduce((a, r) => a + n(r[col]), 0), foot = n(R[R.length - 1][col]);
  check('a column adds up to its foot, and its first share is the completion rate', parts === foot && foot === 96 && /93\.8%/.test(R[0][col].t), J(R.map((r) => r[col].t)));
}

/* ── car types ─────────────────────────────────────────────────────────── */
{
  const car = (plate, trips, premium_pct, over = {}) => ({ plate, trips, premium_pct, black: 1, comfort: 1, electric: 0, uberx: 0, km: 100, avg_km: 10, make: 'Maker', model: 'One', model_key: 'Maker One',
    model_best_pct: 28, premium_gap_pct: null, driver_refs: [], driver_n: 0, ...over });
  const none = { make: null, model: null, model_key: '(unknown)', model_best_pct: null };
  const o = await open('platforms/tiers', { '/api/tiers/by-vehicle': { fleet_premium_pct: 20, premium_min_trips: 20, premium_rated_vehicles: 5, vehicles: [car('T10001', 90, 28), car('T10002', 80, 24.8),
    car('T10003', 70, 12, { premium_gap_pct: 16 }), car('T10004', 5, 40), car('T10005', 60, 50, none), car('T10006', 50, 10, none)] },
  '/api/tiers/mix': [{ label: 'evening', tier: 'Black', n: 200, avg_km: 9 }, { label: 'evening', tier: 'Comfort EV', n: 110, avg_km: 9 }, { label: 'late', tier: 'Comfort', n: 250, avg_km: 9 }] });
  const at = (plate) => { const r = o.rows['tiers-cars'].find((x) => x[0].t.includes(plate)), i = o.heads['tiers-cars'].findIndex((h) => /^Points under it/.test(h)); return r[i]; };
  check('a car three points under says three, and the highest says nought', at('T10002').t === '3.2' && at('T10003').t === '16.0' && at('T10001').t === '0.0', J([at('T10002'), at('T10001')]));
  check('…a car with too few trips says that, and only that', at('T10004').t === '—' && at('T10004').why === 'fewer than 20 Uber trips in these dates', J(at('T10004')));
  check('…plates with no model are not one model', at('T10005').t === '—' && /not on record/.test(at('T10005').why) && !/unknown/.test(o.panels['tiers-spread']), o.panels['tiers-spread']);
  check('the tile says what it counts: more than 5 points below', /More than 5 points below their model’s highest 1 of 5 cars/.test(o.view), o.view.slice(0, 700));
  check('Black and Comfort are those two, never Comfort EV', /Most Black and Comfort trips run from 20:00 to 24:00: 250/.test(o.panels['tiers-daypart']), o.panels['tiers-daypart']);
  check('each part of the day carries its hours', /Late 20:00 to 24:00/.test(o.panels['tiers-daypart']), o.panels['tiers-daypart']);
  check('the lowest and the highest of a model are columns, not a cut label', o.rows['tiers-spread'].some((r) => J(r.map((c) => c.t)) === J(['Maker One', '3', '12.0%', '28.0%'])), J(o.rows['tiers-spread']));
}

/* ── offers ────────────────────────────────────────────────────────────── */
{
  const d = (over) => ({ platform: 'bolt', driver_ext_id: 'b1', driver_name: 'Test Driver One', period_start: '2026-12-14', period_end: '2026-12-20', offered: 100, accepted: 60, completed: 50, hours: 10,
    accept_pct: 60, complete_pct: 83.3, cancelled_driver: 1, cancelled_client: 2, state: 'active', gross: 400, commission_cost: 80, ...over });
  const k = { trips: 60, bookable_trips: 60, completed_trips: 50, declined_offers: 0, cancelled_by_rider: 2, cancelled_by_driver: 1, cancelled_unsaid: 0 };
  const o = await open('platforms/funnel?platform=bolt', { '/api/funnel/drivers': { rows: [d({}), d({ driver_ext_id: 'b2', driver_name: 'Test Driver Two', offered: 20, accepted: 15 })], total: 2 }, '/api/kpis': k,
    '/api/mix': [{ label: 'bolt', n: 60, revenue: 800, priced_n: 50 }] });
  check('Bolt’s report counts as Bolt’s: 45 offers not taken', /Offers not taken 45/.test(o.view) && !/it has none here/.test(o.view), tile(o, 'Offers not taken'));
  check('a page narrowed to Bolt does not say “all channels”', /after accepting, Bolt/.test(o.view) && !/all channels/.test(o.view), tile(o, 'Cancelled by driver'));
  check('the drivers’ total carries the money their rows carry', /AED 800\.00/.test(o.rows['funnel-drivers'].at(-1).map((c) => c.t).join(' ')) && /AED 160\.00/.test(o.rows['funnel-drivers'].at(-1).map((c) => c.t).join(' ')), J(o.rows['funnel-drivers'].at(-1)));
  const y = await open('platforms/funnel?platform=yango', { '/api/funnel/drivers': { rows: [], total: 0 }, '/api/mix': [{ label: 'yango', n: 40, revenue: 800, priced_n: 30 }],
    '/api/kpis': { trips: 40, bookable_trips: 40, completed_trips: 30, declined_offers: 0, cancelled_by_rider: 0, cancelled_by_driver: 0, cancelled_unsaid: 10 } });
  check('Yango never says by whom, so neither count is nought', /never says by whom/.test(tile(y, 'Cancelled by rider')) && !/Cancelled by (rider|driver) 0/.test(y.view), tile(y, 'Cancelled by rider'));
}

/* ── months ────────────────────────────────────────────────────────────── */
{
  const m = { m: '2026-12', trips: 12, drivers: 3, drivers_known: true, partial_month: true, days_in_record: 1, booking_platforms: ['uber'], earning_vehicles: 3 };
  const one = await open('causes', { '/api/trend/monthly': { months: [m], breaks: [], gaps: [], year_ago: null }, '/api/breaks': [], '/api/events': [], '/api/events/web': { events: [], running: [], tier: null } });
  check('one month is not a comparison', /holds one month, Dec 2026, so there is no change/.test(one.claim) && /no month before it to compare with/.test(one.panels['causes-breaks']), one.claim);
  check('…and the reason is on the face, not behind “1 note”', !/1 note/.test(one.panels['causes-breaks']), one.panels['causes-breaks']);
  const none = await open('causes?platform=bolt', { '/api/trend/monthly': { months: [], breaks: [], gaps: [], year_ago: null }, '/api/breaks': [], '/api/events': [], '/api/events/web': { events: [], running: [], tier: null } });
  check('a record with no month claims nothing about its months', /No booking on Bolt is in the record yet/.test(none.view) && !/Every month/.test(none.view.split('What this page does not know')[1] || 'Every month'), none.view.slice(-500));
}

/* ── every booking ─────────────────────────────────────────────────────── */
{
  const o = await open('trips?platform=bolt', { '/api/trips/list': { rows: [], total: 0, shown: 0, offset: 0, limit: 100, truncated: false, priced: 0, notes: [], window: { from: dayBack(14), to: dayBack(0) } } },
  { act: async (p) => { await p.selectOption('select[title="What to list"]', 'telematics'); await p.waitForTimeout(900); } });
  check('no tracker journey is not “no booking”', /No tracker journey in these dates/.test(o.panels['trips-list']) && !/No booking in these dates/.test(o.panels['trips-list']), o.panels['trips-list']);
  check('nothing is not a hundred per cent of nothing', !/All bookings 0 100%/.test(o.view), o.panels['trips-price']);
  const b = await open('trips?platform=bolt');
  check('a page narrowed to Bolt counts Bolt’s bookings, and says so', /Bolt, however it ended/.test(b.view) && !/every channel, however/.test(b.view), tile(b, 'Bookings'));
  check('who files the length of a ride is said', /only Bolt files it/.test(b.view) && !/o channel sends it/.test(b.view), tile(b, 'Ride duration'));
}

/* ── automated findings, on the practice server ────────────────────────── */
{
  const o = await open('analyst');
  const v = await open('analyst', { '/api/analyst/findings': { claims: [], findings: [], counts: { confirmed: 0, refuted: 0, immaterial: 0, unsupported: 0 }, nights: 0, runs: 0, last_run: null, configured: true } });
  check('no night of checks is not nought findings', /Findings confirmed no check has run in these dates/.test(v.view) && !/Findings rejected 0/.test(v.view), v.view.slice(0, 700));
  check('a trip distance is in km', /14\.2 km/.test(o.panels['an-mixed']) && !/14\.2%/.test(o.panels['an-mixed']), o.panels['an-mixed']);
}

check('nothing was thrown', !errors.length, errors.join(' | '));
await browser.close(); server.close();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
