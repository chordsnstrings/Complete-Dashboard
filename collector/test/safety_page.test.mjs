/* Driving safety, in a browser: #safety, #safety/vehicles, #safety/events.
   ═════════════════════════════════════════════════════════════════════════
   Rebuilt 2026-12-25. The page said "1,089 events per tracked vehicle" with
   the tracker's own power losses in it, and set the worst driver against a
   fleet rate on another base. Each figure here is compared with the answers
   the page was sent. Made-up data only.

   REVERSIONS, run 2026-12-25 with this file (each put back at once):
     - safety.js: the by-driver rows' `rate` shown under the floor too → 1 fails;
     - safety.js: the platform chip sent with /api/kpis → 1 fails;
     - safety.js: the faults added to a driver's driving alerts → 1 fails;
     - safety.js: a failed read drawn as "no driving alert" → 1 fails;
     - safety.js weeks(): the dark week drawn as a week at nought → 1 fails. */
import { harness, shape } from './arkiv_pages.mjs';

const { check, start, open, done } = harness('Driving safety — by driver, by car, by type');
await start();
const n = (v, d = 0) => (+v || 0).toLocaleString('en-US', { maximumFractionDigits: d });
const txt = (page, sel) => page.evaluate((s) => (document.querySelector(s)?.textContent || '').replace(/\s+/g, ' ').trim(), sel);
const bars = (page, key) => page.evaluate((k) => [...document.querySelectorAll(`[data-panel="${k}"] .hb`)].map((h) => ({ k: h.querySelector('.k')?.textContent.trim(), v: h.querySelector('.v')?.textContent.trim(), fill: h.querySelector('.fill')?.getAttribute('style') || '' })), key);
const table = (page, key) => page.evaluate((k) => { const t = document.querySelector(`[data-panel="${k}"] table`); if (!t) return null; const c = (r) => [...r.cells].map((x) => x.textContent.replace(/\s+/g, ' ').trim());
  return { heads: [...t.querySelectorAll('thead th')].map((h) => h.textContent.replace(/[↑↓]/g, '').trim()), rows: [...t.querySelectorAll('tbody tr')].map(c), foot: c(t.querySelector('tfoot tr') || { cells: [] }) }; }, key);
const NB = '(unattributed)';

console.log('\n1 · by driver');
{
  const { ctx, page, answer, answers } = await open('arkiv', 'safety');
  const s = await shape(page); const K = answer('/api/kpis'), D = answer('/api/alerts/by-driver'), T = answer('/api/alerts/summary'), W = answer('/api/alerts/weekly');
  const rows = D.rows.filter((r) => r.driver_name !== NB); const floor = W.limits.rate_floor_km;
  const rated = rows.filter((r) => r.per_100km != null && +r.alert_km >= floor).sort((a, b) => b.per_100km - a.per_100km); const above = rated.filter((r) => r.per_100km > W.limits.coach_above);
  const driving = T.filter((r) => !r.device).reduce((a, r) => a + r.n, 0), faults = T.filter((r) => r.device).reduce((a, r) => a + r.n, 0);
  check('the fleet’s rate leads, as the server worked it out', s.hero === 'Fleet alerts per 100 km' && s.values[s.hero] === n(K.alerts_per_100km, 1), JSON.stringify(s.values));
  check('the highest rate is the top rated driver’s, with its km', s.values['Highest alert rate'] === `${n(rated[0].per_100km, 1)} per 100 km` && s.subs['Highest alert rate'].includes(rated[0].driver_name), JSON.stringify([s.values, s.subs]));
  check('driving alerts and tracker faults are two figures', s.values['Driving alerts'] === n(driving) && s.values['Tracker faults'] === n(faults), JSON.stringify(s.values));
  check('drivers above the line, of how many rated', s.values[`Drivers above ${W.limits.coach_above} per 100 km`] === String(above.length) && s.subs[`Drivers above ${W.limits.coach_above} per 100 km`].startsWith(`of ${rated.length} rated`), JSON.stringify(s.subs));
  const band = await txt(page, '#view .cband');
  check('the base of every rate is named, and the cars it leaves out', /driving alerts per 100 booked km, on days the alert feed covered, in cars it watched\. 9 cars it never saw drove 2,310 km more/.test(band), band.slice(-600));
  check('the two limits are said to be starting values', /Under 200 km gets no rate, and above 6 per 100 km is a driver to coach\. Both are starting values nobody has confirmed yet\./.test(band), band.slice(-300));
  const c = await table(page, 'saf-coach');
  check('Coach these drivers: the rated drivers above the line, the highest first', c.rows.length === above.length && c.rows.every((r, i) => r[0] === above[i].driver_name), JSON.stringify(c.rows));
  const sp = await bars(page, 'saf-spread');
  check('drivers by alert rate: every rated driver in exactly one band', sp.length > 0 && sp.length <= 6 && sp.reduce((a, b) => a + +b.v, 0) === rated.length, JSON.stringify(sp));
  const t = await table(page, 'saf-drivers'); const at = (h) => t.heads.indexOf(h); const by = new Map(t.rows.map((r) => [r[0], r]));
  check('every driver sent is a row; the alerts nobody is on record for are the line under them', t.rows.length === rows.length && t.foot[0] === 'No driver on record that day' && t.foot[at('Driving alerts')] === n(D.rows.find((r) => r.driver_name === NB).driving_alerts), JSON.stringify(t.foot));
  check('a driver under the floor has a dash, one with only tracker faults is not measured, the rest their rate', rows.every((r) => { const v = by.get(r.driver_name)[at('Driving alerts per 100 km')];
    return r.per_100km == null ? v === 'not measured' : +r.alert_km < floor ? v === '—' : v === n(r.per_100km, 1); }), JSON.stringify(t.rows.map((r) => r[1])));
  check('tracker faults are in their own column and in nobody’s driving alerts', rows.every((r) => { const x = by.get(r.driver_name); return x[at('Driving alerts')] === n(r.driving_alerts) && x[at('Tracker faults')] === (r.device_alerts ? n(r.device_alerts) : '—'); }), JSON.stringify(t.rows));
  check('the kinds of a row add up to its driving alerts', t.rows.every((r) => ['Harsh brake', 'Harsh acceleration', 'Sharp turn', 'Speeding', 'Other'].reduce((a, h) => a + +r[at(h)], 0) === +r[at('Driving alerts')]), JSON.stringify(t.rows));
  check('a list cut by the server says so', /8 with the most alerts of 74\. Sorting re-orders these and does not reach the rest/.test(await txt(page, '[data-panel="saf-drivers"]')));
  check('both ways to the people and the cars kept', /cohort\/safety-vehicles/.test(s.hrefs['Cars with an alert'] || '') && /cohort\/safety-drivers/.test(s.hrefs['Drivers with an alert'] || ''), JSON.stringify(s.hrefs));
  const wk = await page.evaluate(() => ({ bars: document.querySelectorAll('[data-panel="saf-weeks"] svg rect.bar, [data-panel="saf-weeks"] svg .bar').length, t: document.querySelector('[data-panel="saf-weeks"]').textContent.replace(/\s+/g, ' ') }));
  const whole = W.weeks.filter((w) => w.per_100km != null && !w.partial && w.covered_days === w.days); const [b, a] = whole.slice(-2);
  check('week by week: the last two whole weeks set against each other, the unfinished one named', wk.t.includes(`ran at ${n(a.per_100km, 1)}, ${n(Math.abs(a.per_100km - b.per_100km), 1)} ${a.per_100km > b.per_100km ? 'above' : 'below'}`)
    && (!W.weeks.at(-1).partial || /The last bar is this week, \d of 7 days so far/.test(wk.t)), wk.t);
  check('a week the feed was dark for is an empty outline with the reason, never a week at nought', /1 of 12 weeks: the alert feed covered no day of it/.test(wk.t), wk.t);
  const ab = Object.fromEntries(s.abs.map((x) => [x.label, x]));
  check('what the page cannot know: what is harsh, the alerts with no driver, who cannot be rated, what happened', ab['What counts as harsh']?.none && ab['Alerts with no driver on record']?.fig === '9'
    && ab['Drivers who cannot be rated']?.fig === `${rows.length - rated.length} of ${rows.length}` && ab['What happened, and what it cost']?.none, JSON.stringify(s.abs));
  check('no word of the old page is left', !/device fault|Who drives hardest|Worst rate|per tracked vehicle|unattributed|OverSpeed|\bthin\b/i.test(await txt(page, '#view')), await txt(page, '#view .cband'));
  check('a dash is never a tile’s figure', s.bare.length === 0 && answers.length > 0, JSON.stringify(s.bare));
  await ctx.close();
}

console.log('\n2 · by car, by type');
{
  const rev = (q, real) => (Array.isArray(real) ? [...real].reverse() : { ...real, rows: [...(real.rows || [])].reverse() });
  const { ctx, page, answer } = await open('arkiv', 'safety/vehicles', { fixtures: { '/api/vehicles/directory': rev } });
  await page.waitForFunction(() => document.querySelectorAll('[data-panel="saf-veh-rate"] .hb').length > 0, null, { timeout: 8000 }).catch(() => {});
  const dir = answer('/api/vehicles/directory'); const rr = (Array.isArray(dir) ? dir : dir.rows).filter((r) => r.alerts_per_100km != null && +r.alert_km >= 200).sort((a, b) => b.alerts_per_100km - a.alerts_per_100km);
  const vr = await bars(page, 'saf-veh-rate');
  check('car by car: the rates over the floor, the highest first, whatever order they came in', vr.length === Math.min(12, rr.length) && vr.every((b, i) => b.k === rr[i].plate), JSON.stringify([vr.map((b) => b.k), rr.map((r) => r.plate)]));
  const V = answer('/api/alerts/by-vehicle').rows; const t = await table(page, 'saf-cars'); const at = (h) => t.heads.indexOf(h); const by = new Map(t.rows.map((r) => [r[0], r]));
  check('every car sent is a row, its driving alerts without the tracker’s faults', t.rows.length === V.length && V.every((r) => by.get(r.plate)[at('Driving alerts')] === n(r.driving_alerts) && by.get(r.plate)[at('Tracker faults')] === (r.device_alerts ? n(r.device_alerts) : '—')), JSON.stringify(t.rows[0]));
  const w = await bars(page, 'saf-veh-count');
  check('the count of alerts is said to be a count, below the fair comparison', w.length > 0 && /a car that drives more raises more/.test(await txt(page, '[data-panel="saf-veh-count"]')) && w[0].v === n(Math.max(...V.map((r) => r.driving_alerts))), JSON.stringify(w[0]));
  await ctx.close();
}
{
  const { ctx, page, answer } = await open('arkiv', 'safety/events');
  const T = answer('/api/alerts/summary').filter((r) => !r.device).sort((a, b) => b.n - a.n); const total = T.reduce((a, r) => a + r.n, 0);
  const t = await table(page, 'saf-kinds');
  check('by type: the driving kinds, their shares and a total that is their sum', t.rows.length === T.length && t.rows.reduce((a, r) => a + +r[1].replace(/,/g, ''), 0) === total && t.foot[1] === n(total) && t.foot[2] === '100%', JSON.stringify(t));
  check('the kind that is over half of everything is marked for caution, in words', /read with caution/.test(t.rows[0][0]) && /may be set too low\. Ask FMS/.test(await txt(page, '[data-panel="saf-kinds"]')), t.rows[0][0]);
  const f = await table(page, 'saf-faults');
  check('the tracker’s faults have a table of their own', f.rows.length === 1 && f.rows[0][0] === 'Main power lost' && f.rows[0][1] === '31', JSON.stringify(f));
  await ctx.close();
}

console.log('\n3 · the filters, a failure, and the phone’s width');
{
  const { ctx, page, answers } = await open('arkiv', 'safety?platform=uber&fleet=egari');
  const q = answers.filter((a) => ['/api/kpis', '/api/alerts/by-driver', '/api/alerts/weekly'].includes(a.path));
  /* The strip at the top of every page asks /api/kpis for itself; the page's own is the one with a fleet. */
  check('the platform chip is said not to apply, and no request of the page carries it', /The platform filter does not apply here/.test(await txt(page, '#view'))
    && q.filter((a) => a.query.fleet === 'egari').length >= 3 && q.filter((a) => a.query.fleet === 'egari').every((a) => !a.query.platform), JSON.stringify(q.map((a) => [a.path, a.query])));
  await ctx.close();
}
{
  const { ctx, page } = await open('arkiv', 'safety', { fixtures: { '/api/alerts/weekly': { weeks: [], limits: { rate_floor_km: 200, coach_above: 6, from: '2026-12-01', starting: false } }, '/api/alerts/summary': [] } });
  const v = await txt(page, '#view');
  check('no alert at all is not good news by itself: the page says where to look', /No driving alert is on record in these dates\. They come from the FMS trackers, so look at Missing days/.test(v), v.slice(0, 200));
  await ctx.close();
}
{
  const { ctx, page } = await open('arkiv', 'overview');
  await page.route((u) => new URL(u).pathname === '/api/alerts/summary', (r) => r.fulfill({ status: 503, contentType: 'application/json', body: '{"error":"the database did not answer"}' }));
  await page.evaluate(() => { location.hash = 'safety?days=90'; }); await page.waitForTimeout(3500);
  const v = await txt(page, '#view');
  check('a read that failed says it failed, never "no driving alert"', /The driving alerts could not be read/.test(v) && !/No driving alert/.test(v), v.slice(0, 200));
  await ctx.close();
}
for (const h of ['safety', 'safety/vehicles', 'safety/events']) {
  const { ctx, page } = await open('arkiv', h, { width: 390 });
  check(`#${h} at 390: nothing scrolls sideways`, (await shape(page)).overflowX <= 0);
  await ctx.close();
}
await done();
