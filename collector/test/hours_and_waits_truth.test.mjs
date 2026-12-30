/* Online time, Where cars wait, Forecast, Driver cover, Routes, Online hours
   and Late starts, read over data they were not drawn for.
   ───────────────────────────────────────────────────────────────────────
   The review of 2026-12-25 opened each page over an empty database, one day of
   twelve Uber bookings, fourteen months of a small made-up fleet, and Bolt
   alone. Every sentence below was on the screen and was not so. The names and
   plates are made up.

   Proved by taking each part out and watching its check fail (2026-12-25):
     · the areas request caught as an empty list      -> "waits that did not load are not “too few trips”"
     · balanceGrid's one reason for both blanks       -> "under one online hour is not “not collected”"
     · "all platforms" over the waits                 -> "Bolt’s waits are called Bolt’s"
     · the charger tile without opt.handovers         -> "no wait: no charger hours, not nought"
     · `noRank` back to one sentence                  -> "Bolt: the online times are not collected"
     · twins() without the list of areas seen         -> "another name is flagged only where it is on the list"
     · the "mostly Uber" sentence                     -> "routes with no fare: Uber’s are counted"
     · "No platform sends it" for the ride            -> "only Bolt sends the length of a ride"
     · the online-hours tile's `confirmed_h == null`  -> "nothing confirmed is not “all confirmed”"
     · the never-answered branch of the live line     -> "a list that never answered counts nobody"
     · "yet" on a past day                            -> "a past day has no “yet”"
     · `reads` chosen from the lift alone             -> "why no hour reads short"
     · the title "Hours with drivers to spare"        -> "nothing short and nothing spare"
     · the forecast's break said as a drop, always    -> "a 3% move is not a drop"
     · the shock named whatever the month             -> "the closed airspace belongs to March"
     · refused() naming the platform alone            -> "one fleet’s refusal is about that fleet"
     · the phone's two utilization reasons            -> "phone: confirmed, and nobody online"
     · the phone's one reason for no gain             -> "phone: no online time is not “no hour below”"
     · the claim over an empty list                   -> "an empty list is not “no driver came online after 06:00”"
     · the phone's claim over one                     -> "phone: an empty list praises nobody"
     · the five names in titleFor                     -> "phone: each page carries its menu name"
     · sideways()                                     -> "a grid that runs past the edge says so" */
import express from 'express';
import { launchChromium } from './browser.mjs';

let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? (pass++, console.log(`  ✓ ${n}`)) : (fail++, console.log(`  ✗ ${n} ${x}`)); };
const J = (x) => JSON.stringify(x);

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
const open = async (hash, stubs = {}, { phone = false, act, width } = {}) => {
  S = stubs;
  const ctx = await browser.newContext({ viewport: { width: width || (phone ? 390 : 1500), height: 1000 }, isMobile: phone, hasTouch: phone, reducedMotion: 'reduce', serviceWorkers: 'block' });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`${hash}: ${String(e.message).slice(0, 160)}`));
  await page.goto(`${base}/?ui=${phone ? 'phone' : 'desktop'}#${hash}`, { waitUntil: 'load' });
  await page.waitForFunction((ph) => { const v = document.querySelector(ph ? 'body' : '#view');
    return v?.querySelector(ph ? '.m-card, .m-stat, .lede, .m-rows, .m-empty, .empty, .m-page .kpis, .m-page .glance, .m-page .panel' : '.kpis, .glance, .empty') && !/Loading/.test(v.textContent); }, phone, { timeout: 30000 });
  await page.waitForTimeout(700);
  if (act) await act(page);
  const out = await page.evaluate((ph) => {
    const t = (n) => (n?.textContent || '').replace(/\s+/g, ' ').trim();
    return { view: t(document.querySelector(ph ? 'body' : '#view')), claim: t(document.querySelector('.vdct')),
      panels: Object.fromEntries([...document.querySelectorAll('[data-panel]')].map((p) => [p.dataset.panel, t(p)])),
      rows: Object.fromEntries([...document.querySelectorAll('[data-panel]')].map((p) => [p.dataset.panel, [...p.querySelectorAll('tbody tr')].map(t)])),
      cue: [...document.querySelectorAll('.tcue')].filter((x) => !x.hidden).map(t).join(' '), head: document.title,
      titles: [...document.querySelectorAll('.sup-c')].map((c) => c.title), over: document.documentElement.scrollWidth - window.innerWidth };
  }, phone);
  await ctx.close();
  return out;
};

/* ── Online time ───────────────────────────────────────────────────────── */
{
  const bal = await mock('/api/supply/balance');
  bal.cells[3] = { ...bal.cells[3], online_h: 0.4, total_online_h: 2, jobs_per_online_h: 0 };
  const c = bal.cells[3];
  const o = await open('supply', { '/api/supply/balance': bal, '/api/supply/areas': down });
  check('waits that did not load are not “too few trips”', /The waits by area did not load/.test(o.panels['supply-areas']) && !/Not enough completed trips/i.test(o.view), o.panels['supply-areas']);
  const name = `${['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][c.dow]} ${String(c.h).padStart(2, '0')}:00`;
  const title = o.titles.find((x) => x.startsWith(name));
  check('an hour with under one online hour is not “not collected”', /0\.4 of an online hour/.test(title) && !o.titles.some((x) => /no availability collected/.test(x)), title);
  const small = await open('supply', { '/api/supply/balance': { ...bal, totals: { online_h: 27.1, on_job_h: 3.6, idle_h: 23.5, jobs: 9, idle_pct: 87, jobs_per_online_h: 0.33 } } });
  check('27.1 hours are printed as 27.1, and the share is of them', /3\.6 h on a trip of 27\.1 h online/.test(small.view) && /23\.5 h/.test(small.view), small.view.slice(0, 500));
  check('a wait on every platform is called that', /same driver account, all platforms\./.test(small.panels['supply-areas']), small.panels['supply-areas'].slice(0, 200));
  const none = { cells: [], totals: { online_h: 0, on_job_h: 0, idle_h: 0, jobs: 0, idle_pct: null, jobs_per_online_h: null }, covered: false, uncovered: { reason: 'no-feed' }, measured: null, job_platforms: ['uber'], basis: '' };
  const b = await open('supply?platform=bolt', { '/api/supply/balance': none, '/api/supply/areas': { areas: [], basis: '' } });
  check('Bolt’s waits are called Bolt’s', /same driver account, Bolt only\./.test(b.panels['supply-areas']), b.panels['supply-areas']);
  check('no wait at all: not “every wait has an area”', !/Every wait/.test(b.view) && /No wait to count/.test(b.view), b.view.slice(-700));
  check('“only Uber reports it” is gone: Bolt’s log says it too, and is not collected', !/Only Uber reports/.test(b.view + small.view) && /online times are collected here/.test(small.view), small.view.slice(-900));

  /* ── Where cars wait ─────────────────────────────────────────────────── */
  const opt = await mock('/api/optimise');
  const zero = { ...opt, placed_bookings: 0, empty_arrivals: 0, empty_arrival_pct: null, idle_h_between_jobs: 0, idle_h_at_charging_sites: 0, handovers: 0, median_wait_overall: null,
    waits: [], moves: [], surplus: [], slots: [], totals: { waits: 0, moves: 0, surplus: 0, slots: 0 }, shown: { waits: 0, moves: 0, surplus: 0, slots: 0 } };
  const z = await open('optimise?platform=bolt', { '/api/optimise': zero, '/api/supply/balance': none });
  check('no wait: no charger hours, not nought', !/\b0 h\b/.test(z.view), (z.view.match(/.{60}\b0 h\b.{40}/) || [''])[0]);
  check('Bolt: the online times are not collected, which is why no hour is ranked', /Best hour (— )?Bolt’s online times are not collected here/.test(z.view) && !/no hour sits below/.test(z.view), z.view.slice(0, 900));
  check('few waits are not “no car took two bookings”', !/No car took two bookings/i.test(z.view) && /No area and hour in these dates has three waits/.test(z.view), z.claim);
  check('nothing to compare is not “every area had as many cars”', !/Every area had as many/.test(z.view), z.view.slice(0, 100));
  const late = await open('optimise', { '/api/optimise': opt, '/api/supply/balance': down });
  check('online time that failed to load is said to have failed', /Best hour (— )?the online time did not load/.test(late.view), late.view.slice(0, 700));
  const slot = (area) => ({ area, dow: 4, h: 15, occurrences: 5, pickups: 20, arrivals: 12, gap: 8, per_occurrence: 4, avg_fare: 40, priced_pickups: 18 });
  const few = await open('optimise', { '/api/supply/balance': { ...bal, cells: bal.cells.map((c) => ({ ...c, online_h: Math.min(c.online_h, 4) })) } });
  check('an hour is ranked and none is large enough for the median: said apart', !/no hour has enough online time to rank/.test(few.view) && /Bookings gained at the median rate (— )?no hour has more than five online hours each time/.test(few.view), few.view.slice(0, 1100));
  const one = await open('optimise', { '/api/optimise': { ...opt, slots: [slot('Al Garhoud'), slot('Test Quarter')] } });
  const two = await open('optimise', { '/api/optimise': { ...opt, slots: [slot('Al Garhoud'), slot('Dubai Int\'l Airport')] } });
  const PART = /partly the same place/;
  check('another name is flagged only where it is on the list', !PART.test(one.view) && PART.test(two.view), J([(one.view.match(/.{80}partly the same place.{60}/) || [''])[0], PART.test(two.view)]));
}

/* ── Routes ────────────────────────────────────────────────────────────── */
{
  const c = await mock('/api/geo/corridors');
  const rows = c.corridors.slice(0, 6).map((r, i) => ({ ...r, priced: i < 3 ? 0 : (r.priced || 4), platforms: i === 0 ? ['uber'] : i < 3 ? ['bolt'] : (r.platforms || ['bolt']) }));
  const o = await open('corridors', { '/api/geo/corridors': { ...c, corridors: rows } });
  check('routes with no fare: Uber’s are counted, not guessed at', /3 routes have no fare yet\. 1 had Uber bookings/.test(o.view) && !/mostly Uber/.test(o.view), (o.view.match(/no fare yet.{120}/) || [''])[0]);
  const b = await open('corridors?platform=bolt');
  check('Bolt’s pickups are not “every platform together”', /Pickup area, Bolt only\./.test(b.view) && /every platform together/.test(o.view), (b.view.match(/Pickup area, .{40}/) || [''])[0]);
  check('only Bolt sends the length of a ride', /Only Bolt sends it/.test(o.view) && !/No platform sends/i.test(o.view), (o.view.match(/Length of the ride.{120}/) || [''])[0]);
}

/* ── Online hours ──────────────────────────────────────────────────────── */
{
  const h = await mock('/api/online/hours');
  const o = await open('online-hours', { '/api/online/hours': { ...h, confirmed_to: null, totals: { ...h.totals, online_h: 0, confirmed_h: null, provisional_h: 0, trips: null, on_trip_h: null, utilization_pct: null } } });
  check('nothing confirmed is not “all confirmed”', /none of it is confirmed yet/.test(o.view) && !/all confirmed by Uber/.test(o.view), o.view.slice(0, 700));
  const p = await open('online-time/all', { '/api/online/hours': { ...h, totals: { ...h.totals, utilization_pct: null, online_h: 0, confirmed_h: 0, provisional_h: 0 } } }, { phone: true });
  check('phone: confirmed, and nobody online, is not “not confirmed yet”', /nobody was online in the confirmed hours/.test(p.view) && !/no hour of this day is confirmed yet/.test(p.view), p.view.slice(0, 900));
}

/* ── Late starts ───────────────────────────────────────────────────────── */
{
  const o = await open('online-time/all', { '/api/status/fleet': { drivers: [], totals: { online: 0, ontrip: 0, offline: 0 }, stale: true, feed_age_min: null } });
  check('a live list that never answered counts nobody', /Live count not available/.test(o.view) && !/Online now 0/.test(o.view), o.view.slice(0, 1200));
  const day = new Date(Date.now() + 4 * 36e5 - 3 * 864e5).toISOString().slice(0, 10);
  const past = await open('online-time/all', {}, { act: async (page) => { await page.fill('#view input[type=date]', day); await page.waitForTimeout(1200); } });
  check('a past day has no “yet”', /with no booking \d/.test(past.view) && /with no booking yet \d/.test(o.view), (past.view.match(/.{40}with no booking yet.{20}/) || [''])[0]);
  const none = { day, expected_start: '06:00', start_why: null, rows: [], totals: { people: 0, reported: 0, already_online: 0, awaiting_feed: 0, not_asked: 0, cannot_earn: 0, absent: 0, worked_elsewhere: 0,
    drove: 0, worked: 0, late: 0, on_time: 0, on_time_by_trip: 0, unjudged: 0, unjudged_by_basis: {} }, feed: { last_run_at: null, note: '' } };
  const e = await open('online-time/all', { '/api/online-time': none });
  check('an empty list is not “no driver came online after 06:00”', /^No driver with an Uber account is on record/.test(e.claim) && !/nobody who came online on this day/.test(e.view), e.claim);
  const pe = await open('online-time/all', { '/api/online-time': none }, { phone: true });
  check('phone: an empty list praises nobody', /No driver with an Uber account on this day/.test(pe.view) && !/Nobody came online after|was online by/.test(pe.view), pe.view.slice(0, 900));
  const NAMES = { supply: 'Online time', forecast: 'Forecast', capacity: 'Driver cover', corridors: 'Routes', 'online-hours': 'Online Hours', optimise: 'Where cars wait', 'online-time': 'Late starts' };
  const wrong = [];
  for (const [v, name] of Object.entries(NAMES)) { const p = await open(v, {}, { phone: true }); if (!p.head.startsWith(name)) wrong.push([v, p.head]); }
  check('phone: each page carries its menu name', wrong.length === 0, J(wrong));
  const narrow = await open('online-hours', {}, { width: 390 }), wide = await open('online-hours');
  check('a grid that runs past the edge says so, and one that fits does not', /Scroll sideways for the hours of the day/.test(narrow.cue) && !/Scroll sideways/.test(wide.cue), J([narrow.cue, wide.cue]));
  check('the tile and the claim call it the median', !/middle wait/i.test(o.view + past.view), past.claim);
}

/* ── Driver cover ──────────────────────────────────────────────────────── */
{
  const cap = await mock('/api/capacity');
  const flat = cap.cells.map((c) => ({ ...c, drivers_needed: +(c.drivers_per_occurrence * 1.02).toFixed(1), driver_gap: 0.1, expected_per_occurrence: c.bookings_per_occurrence }));
  const o = await open('capacity', { '/api/capacity': { ...cap, observed_bookings: 20000, cells: flat, shortfall: [], surplus: [], totals: { ...cap.totals, cells_short: 0, cells_spare: 0, min_need_ratio: 1.02 } } });
  check('why no hour reads short, over no short hour', /Why no hour reads short/.test(o.view) && !/nearly every hour reads short/.test(o.view), (o.view.match(/Why .{60}/) || [''])[0]);
  check('nothing short and nothing spare is not “drivers to spare”', /Every hour of the week/.test(o.panels['cap-hours-table']) && /no hour has half a driver to spare/.test(o.view) && !/about 0 drivers/.test(o.view), o.panels['cap-hours-table'].slice(0, 120));
  const s = await open('capacity');
  check('some short: how many, of how many', /Why \d+ of the \d+ hours read short/.test(s.view), (s.view.match(/Why .{60}/) || [''])[0]);
}

/* ── Forecast ──────────────────────────────────────────────────────────── */
{
  const f = await mock('/api/forecast?horizon=12');
  const fell = await open('forecast', { '/api/forecast': f });
  check('the fall of March is a drop, and the closed airspace is named', /have not come back to the old level/.test(fell.view) && /before the March 2026 drop|before the Mar 2026 drop/.test(fell.view), (fell.view.match(/Why the trend starts.{260}/) || [''])[0]);
  const months = f.observed.map((m, i) => ({ ...m, trips: i < 7 ? 180 : 180 + (i - 6) * 120 }));
  const o = await open('forecast', { '/api/forecast': { ...f, observed: months, break: { ...f.break, from: '2026-05', to: '2026-06', change_pct: -3 }, months_used: ['2026-06', '2026-07'], months_excluded: ['2026-04', '2026-05'] } });
  const why = (o.view.match(/Why the trend starts.{300}/) || [''])[0];
  check('a 3% move is not a drop, and nothing has “not come back”', /One line does not fit/.test(why) && !/not come back|Jun 2026 drop/.test(o.view), why);
  check('…and the closed airspace belongs to March, not to June', !/airspace/.test(why), why);
  const no = await open('forecast?fleet=egari', { '/api/forecast': { ok: false, reason: 'No booking has ever been collected.' } });
  check('one fleet’s refusal is about that fleet', /Egari: .*That is about this selection, not about the whole fleet/.test(no.view) && /Forecast the whole fleet/.test(no.view), no.view);
}

/* ── the phone's Where cars wait ───────────────────────────────────────── */
{
  const opt = await mock('/api/optimise');
  const p = await open('optimise', { '/api/optimise': opt, '/api/supply/balance': { cells: [], totals: null, covered: false, uncovered: { reason: 'no-feed' } } }, { phone: true });
  check('phone: no online time is not “no hour below the median rate”', /no online time was collected/.test(p.view) && !/no hour is below the median rate/.test(p.view), p.view.slice(0, 700));
}

check('no page threw', errors.length === 0, errors.join(' | '));
await browser.close();
server.close();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
