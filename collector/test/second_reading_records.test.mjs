/* The Record forms, hotel money, Salik, and the operations and data pages:
   what the second reading of 2026-12-26 found untrue.
   ───────────────────────────────────────────────────────────────────────
   Each check is a figure, a rule or a reason that was on a screen and was not
   so. The practice data is synthetic; so is every answer replaced here.

   Proved by putting each old line back and watching its check fail
   (2026-12-26); the change taken out is named beside each check. */
import './month_under_way.mjs';
import express from 'express';
import { launchChromium } from './browser.mjs';
import { refusedWords } from '../api/public/source_health.js';
import { MAY_BE_EMPTY } from '../src/settings.js';

let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? (pass++, console.log(`  ✓ ${n}`)) : (fail++, console.log(`  ✗ ${n} ${x}`)); };
const J = (x) => JSON.stringify(x);

/* ── no page ───────────────────────────────────────────────────────────── */
{
  const w = (e) => ({ from: '2026-01-01', to: '2026-01-31', error: e });
  const run = { source: 'uber', mode: 'backfill', finished_at: '2026-12-20T00:00:00Z' };
  /* out: the first window's reason said of all of them */
  const mixed = refusedWords({ ...run, failed_windows: [w('HTTP 429 too many requests'), w('fetch failed'), w('fetch failed')] });
  check('two reasons: the frequent one, and how many it is true of', /^3 date ranges refused, 2 of them: no connection/.test(mixed.text) && mixed.raw === 'fetch failed', J(mixed));
  const one = refusedWords({ ...run, failed_windows: [w('fetch failed'), w('fetch failed')] });
  check('one reason: said of all of them', /^2 date ranges refused: no connection/.test(one.text), J(one));
  /* out: the YANGO_COOKIE line of MAY_BE_EMPTY */
  check('the Yandex cookie is not a missing credential somebody has to find', /refuses this server/.test(MAY_BE_EMPTY.YANGO_COOKIE || ''));
}

const { app: mockApp } = await import('../mockapi.mjs');
let S = {};
const app = express();
app.use((req, r, next) => { const f = S[req.path]; if (f === undefined) return next(); return typeof f === 'function' ? f(req, r) : r.json(f); });
app.use(express.static('api/public'));
app.use(mockApp);
const server = app.listen(0);
const base = `http://127.0.0.1:${server.address().port}`;
const mock = async (p) => { S = {}; return (await fetch(base + p)).json(); };
const down = (req, r) => r.status(500).json({ error: 'no answer' });
const browser = await launchChromium();
const errors = [];
const open = async (hash, stubs = {}) => {
  S = stubs;
  const ctx = await browser.newContext({ viewport: { width: 1500, height: 1000 }, reducedMotion: 'reduce', serviceWorkers: 'block' });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`${hash}: ${String(e.message).slice(0, 160)}`));
  await page.goto(`${base}/?ui=desktop#${hash}`, { waitUntil: 'load' });
  await page.waitForFunction(() => { const v = document.querySelector('#view'); return v?.querySelector('.kpis, .glance, .empty') && !/Loading/.test(v.textContent); }, null, { timeout: 30000 });
  await page.waitForTimeout(900);
  const out = await page.evaluate(() => {
    const t = (n) => (n?.textContent || '').replace(/\s+/g, ' ').trim();
    return { view: t(document.querySelector('#view')), claim: t(document.querySelector('.vdct')),
      panels: Object.fromEntries([...document.querySelectorAll('[data-panel]')].map((p) => [p.dataset.panel, t(p)])),
      rows: Object.fromEntries([...document.querySelectorAll('[data-panel]')].map((p) => [p.dataset.panel, [...p.querySelectorAll('tbody tr')].map((r) => [...r.cells].map(t))])) };
  });
  await ctx.close();
  return out;
};
const aed = (n) => `AED ${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const find = (o, re) => (o.view.match(re) || [''])[0];

/* ── Trips: one rate, one denominator ──────────────────────────────────── */
{
  const k = await mock('/api/kpis');
  check('the practice server\'s rate is its own count over its own outcomes', k.cancel_pct === Math.round((k.cancelled_trips / k.bookable_trips) * 1000) / 10, J([k.cancel_pct, k.cancelled_trips, k.bookable_trips]));
  /* 400 bookings nobody filed an outcome for. out: share(all, n) */
  const o = await open('trips', { '/api/kpis': { ...k, trips: k.trips + 400, no_outcome: 400 } });
  check('the table\'s total is the rate on the tile, over the bookings with an outcome', new RegExp(`Total cancelled ?${k.cancelled_trips} ?${k.cancel_pct.toFixed(1)}%`).test(o.view) && /Share of bookings with an outcome/.test(o.view), find(o, /Total cancelled.{40}/));
}

/* ── Salik: the figure the Income Statement will show ──────────────────── */
{
  const d = await mock('/api/salik');
  const o = await open('salik');
  /* out: the old note, "The Salik paid line of the Income Statement" on the figure after refunds */
  check('what is left says it is after the refunds, and names the Income Statement\'s own figure', d.complete && o.panels['salik-sum'].includes(`After the refunds. Once the pay run is approved, the Income Statement shows ${aed(d.cost - d.charged)} as Salik paid`), o.panels['salik-sum']);
}

/* ── Record a payment, Advance limit, Opening cash ─────────────────────── */
{
  const rec = await mock('/api/settlement/receivables');
  const why = '4 bookings were billed after the ride and none of them carries a fare';
  /* out: `figure ? … : 'Nothing is owed'` */
  const o = await open('hotel-payment', { '/api/settlement/receivables': { ...rec, total: null, total_absent_reason: why } });
  check('a balance nobody can price is not "nothing is owed"', /What is owed is not known/.test(o.claim) && o.claim.includes(why) && !/Nothing is owed/.test(o.claim), o.claim);
  const z = await open('hotel-payment', { '/api/settlement/receivables': { ...rec, total: 0 } });
  check('and a balance of nothing is', /Nothing is owed/.test(z.claim), z.claim);

  /* out: the one reason for both */
  const p = await open('policy', { '/api/ledger/advance-book': down });
  check('a list that did not load is not "no limit is set"', /recorded by/.test(p.claim) && /Drivers over the limit (— )?the advance book did not load/.test(p.view) && !/nobody is over one/.test(p.view), p.view.slice(0, 500));

  /* out: `?? 0` */
  const c = await open('opening', { '/api/money/cash-held': down });
  const held = c.rows['opening-grid'].map((r) => r[2]);
  check('cash that was not read is a dash, not AED 0.00', held.length > 0 && held.every((x) => x === '—'), J(held));
  /* out: the count of everybody with a cash fare */
  const n = await open('opening');
  const left = n.rows['opening-grid'].filter((r) => r[1] === 'not counted' && r[3] !== 'no cash fare').length;
  check('of the drivers to count, only drivers to count are counted', new RegExp(`Drivers to count \\d+ ${left} of them ha(s|ve) cash fares on record`).test(n.view), `${left} ${find(n, /Drivers to count.{60}/)}`);
}

/* ── A car's price, a cost's button ────────────────────────────────────── */
{
  const f = await mock('/api/cars/form');
  const ours = f.cars.filter((c) => !c.left && ['owned', 'financed'].includes(c.held_as));
  const sure = ours.filter((c) => c.price != null && !c.waiting).length;
  const o = await open('record-car');
  /* out: `&& !c.waiting` */
  check('a price that waits for approval is not a price we hold', ours.some((c) => c.waiting) && new RegExp(`Prices we hold ${sure} of ${ours.length} cars? owned or financed, 1 waiting`).test(o.view), find(o, /Prices we hold.{60}/));
  const r = await open('record-cost');
  /* out: esc(save) */
  check('no program text stands behind the hidden Save', !/=>/.test(o.view + r.view), find(r, /.{30}=>.{40}/));
}

/* ── Money recovered: each line is its own count ───────────────────────── */
{
  const m = await mock('/api/unbooked/month');
  const o = await open('money-recovered');
  const early = m.journeys.found - m.cases.opened - m.journeys.set_aside;
  /* out: the note under one line for both */
  check('set aside is the count its reasons add up to, and the matched ones have their own line', early > 0
    && new RegExp(`too weak to ask anybody about ?−${m.journeys.set_aside}Matched a booking, so no case was opened ?−${early}`).test(o.panels['mr-where']), o.panels['mr-where'].slice(0, 420));
}

/* ── Where cars wait ───────────────────────────────────────────────────── */
{
  const O = await mock('/api/optimise');
  const o = await open('optimise');
  const first = o.rows['opt-moves'][0];
  /* out: the estimate under "Recommendation" */
  check('the recommendation is the first of the suggested moves', first && new RegExp(`move ${first[5]} cars? from ${first[1]} to ${first[3]} on `).test(o.claim), J([o.claim.slice(0, 700), first]));
  const left = O.totals.waits - O.waits.length;
  /* out: totals less the twenty rows of the table */
  check('the count of waits not listed is one count', new RegExp(`${left} shorter waits are on neither`).test(o.view) && o.view.includes(`${left} not listed`), find(o, /This table lists.{120}/));
  const none = await open('optimise', { '/api/optimise': { ...O, slots: [] } });
  check('with no move there is no recommendation, and the estimate stays', !/Recommendation/.test(none.claim) && /If every weak hour/.test(none.claim), none.claim);
}

/* ── Late starts, Hotels, Charging accounts ────────────────────────────── */
{
  const d = await mock('/api/online-time?start=06:00');
  const rows = d.rows.map((r) => ({ ...r, late: false, minutes_late: null }));
  const o = await open('online-time/all', { '/api/online-time': { ...d, rows, totals: { ...d.totals, late: 0 } } });
  /* out: the line, and the title "Call list" */
  check('nobody late: nobody to call, and the list is every driver', /Every driver on this day/.test(o.panels['ot-list']) && /Nobody to call: no driver is known to have come online after/.test(o.panels['ot-list']), J([d.totals, o.panels['ot-list'].slice(-400)]));
  const late = await open('online-time/all', { '/api/online-time': { ...d, rows: rows.map((r, i) => (i ? r : { ...r, late: true, minutes_late: 45 })), totals: { ...d.totals, late: 1 } } });
  check('somebody late: the line is not there', !/Nobody to call/.test(late.view));

  const mix = await mock('/api/settlement/mix?platform=hotel');
  const c = await open('corporate');
  /* out: the line under the table */
  check('the bookings the table leaves out are counted under it', mix.unlabelled_trips > 0 && c.panels['corp-paid'].includes(`${mix.unlabelled_trips} bookings do not say how they were paid`)
    && mix.unlabelled_trips + mix.methods_total.trips === mix.total_trips, J([mix.unlabelled_trips, c.panels['corp-paid'].slice(-200)]));

  const s = await open('same-person');
  /* out: the buttons whoever is reading. The server answers 401 without a sign-in. */
  check('charging accounts: a visitor is offered a sign-in, not a button the server refuses', /Sign in to answer/.test(s.panels['sp-charging-review']) && !/Not this driver ?(Sign|$)/.test(s.panels['sp-charging-review'].split('“Same driver”')[0]), s.panels['sp-charging-review'].slice(0, 400));
}

/* ── Driver cover, Collection health ───────────────────────────────────── */
{
  const o = await open('capacity');
  const third = Math.round(parseFloat((find(o, /start with .*? more drivers? in each/) && o.rows[Object.keys(o.rows).find((k) => o.rows[k][2]?.[1]?.includes('add'))][2][1]) || ''));
  /* out: Math.ceil, which said 5 beside a table of +4.3, +4.3 and +4.2 */
  check('the drivers to add in each hour are the table\'s own figure, rounded', third > 0 && new RegExp(`about ${third} more drivers? in each`).test(o.claim), J([third, o.claim.slice(0, 260)]));
  /* 9,200 is under the measured rate. out: one sentence whatever the lift */
  check('a forecast under the measured rate is not why the hours are short', !/below the rate/.test(o.view) || /the size of the forecast is not the reason/.test(o.view), find(o, /Why \d+ of.{260}/));
}
{
  S = {};
  const ctx = await browser.newContext({ viewport: { width: 1500, height: 1000 }, reducedMotion: 'reduce', serviceWorkers: 'block' });
  const page = await ctx.newPage();
  await page.goto(`${base}/?ui=desktop#sources`, { waitUntil: 'load' }); await page.waitForTimeout(3000);
  const ticks = await page.evaluate(() => { const p = [...document.querySelectorAll('.panel, [data-panel]')].filter((x) => /Date ranges refused/.test(x.textContent)).pop();
    return [...(p || document).querySelectorAll('svg')].map((s) => [...s.querySelectorAll('text')].map((t) => t.textContent.trim()).filter((t) => /^\d+$/.test(t)).map(Number)); });
  await ctx.close();
  /* out: a multiple of four over an axis of three steps (0, 1, 3, 4) */
  const t = ticks.filter((x) => x.length >= 3);
  check('the refusals\' axis is in even steps', t.length > 0 && t.every((x) => { const s = [...x].sort((a, b) => a - b); return s.every((v, i) => !i || v - s[i - 1] === s[1] - s[0]); }), J(ticks));
}

check('nothing threw', errors.length === 0, J(errors));
await browser.close(); server.close();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
