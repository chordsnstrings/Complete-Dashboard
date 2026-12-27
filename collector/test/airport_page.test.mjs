/* #airport in Chromium — api/public/airport.js (FIX-STATUS FLT, 2026-11-16).
   ═════════════════════════════════════════════════════════════════════════
   Synthetic data only: mockapi.mjs, whose /api/airport is the route's own
   airportShape over the REAL OpenSky arrivals of 2026-11-15 shifted a day at
   a time, and — for the states the clock decides (today's live hours, an
   hour the watch half-missed, no client at all) — /api/airport answered by
   page.route() with airportShape at a FIXED clock, so the test does not
   depend on the hour it runs. serviceWorkers: 'block' (the desktop registers
   /sw.js, and a worker would answer before page.route does).

     1. Yesterday at 1280, Arkiv light: 00 at a glance with the landings as
        hero; the two hour-by-hour charts drawn; the hours table, the impact
        (lead sentence, the caveat, four lags, the days), the origins and the
        platforms; the † band naming coverage, passengers, today's estimates
        and the address rule; no script error, no "Could not load".
     2. The same at 390 and in dark: no horizontal
        overflow, nothing thrown, every panel drawn.
     3. A fixed clock: today's live hours wear "live estimate", an hour the
        watch half-missed says why on hover, the hero says "so far".
     4. No client and nothing collected: the hero is absent with "no OpenSky
        client configured", the chart says so, the impact says why it is not
        measured — and no 0 is printed as a landing count.
     5. The phone shell opens #airport without a script error.
     7. The answer first (audit of 2026-12-25): the link in words, the day row
        that prints today's estimate, the day whose list looks incomplete, the
        money, the wait, and the time on an answer this browser already held.

   REVERSIONS (each made on 2026-11-16, each failed the checks named):
     · airport.js drawing the live bars without colorFor/projected → "today's
       live hours are drawn hatched" (no bar is marked projected).
     · the hours table printing `fmt(h.n)` for an absent hour (no reason) →
       "an hour the watch half-missed says why on hover".
     · the landings tile taking `fmt(Lg.total)` with no reason when absent →
       "no client: the landings are absent with the reason".
   And on 2026-12-25, for section 7:
     · `landings_est: null` in the route → "today's row prints the estimate";
     · LOW_DAY_SHARE = 0 → "a day whose list looks incomplete is marked";
     · `status.textContent = ''` in place of WAIT(days) → "a wait says what
       it is doing";
     · the `held` line taken out → "an answer this browser holds is drawn at
       once, with its time";
     · the verdict's sub left to focus.js → "what it means is on the face".
   And by the review of the same day:
     · `pick[0] === 'dwc'` taken out → "a share checked at DXB is not said of
       Al Maktoum";
     · the reason put back in the one sentence → "the † reasons and the gap
       lines are read whole". */
import { app as mock } from '../mockapi.mjs';
import { launchChromium } from './browser.mjs';
import { airportShape, addDays } from '../api/airport_routes.js';

let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? (pass++, console.log(`  ✓ ${n}`)) : (fail++, console.log(`  ✗ ${n} ${x}`)); };
const J = (o) => JSON.stringify(o).slice(0, 300);

const srv = mock.listen(0);
await new Promise((r) => srv.once('listening', r));
const base = `http://127.0.0.1:${srv.address().port}`;
const browser = await launchChromium();
const dubaiToday = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dubai', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
/* The last day whose every hour is published: OpenSky's day is the UTC day, so
   until 04:00 Dubai yesterday still has hours that are only estimated. */
const yday = addDays(new Date().toISOString().slice(0, 10), -1); // UTC on purpose

const open = async (route, { width = 1280, theme = 'light', skin = 'arkiv', stub = null, ui = 'desktop' } = {}) => {
  /* reducedMotion: the Arkiv motion layer raises bars and counts figures up
     on arrival; a read or a screenshot taken mid-rise sees half a chart. */
  const c = await browser.newContext({ viewport: { width, height: 900 }, serviceWorkers: 'block', timezoneId: 'Asia/Dubai',
    colorScheme: theme, reducedMotion: 'reduce' });
  const page = await c.newPage();
  const errs = []; page.on('pageerror', (e) => errs.push(String(e).slice(0, 200)));
  if (stub) await page.route(/\/api\/airport(\?|$)/, (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(stub) }));
  await page.goto(`${base}/?ui=${ui}&skin=${skin}#${route}`, { waitUntil: 'load' });
  if (ui === 'desktop') {
    await page.waitForFunction(() => {
      const t = document.querySelector('[data-panel="ap-impact"]')?.textContent || '';
      return t.length > 40 && !/Loading…/.test(t);
    }, null, { timeout: 20000 }).catch(() => {});
  } else {
    await page.waitForTimeout(2500);
  }
  return { c, page, errs };
};
const READ = () => {
  const P = (k) => document.querySelector(`[data-panel="${k}"]`);
  const txt = (e) => (e ? e.textContent.replace(/\s+/g, ' ').trim() : '');
  const glance = [...document.querySelectorAll('[data-band="glance"] .kpi, #view .kpi')].map((k) => txt(k));
  return {
    title: document.title,
    glance,
    charts: P('ap-chart') ? P('ap-chart').querySelectorAll('svg').length : 0,
    /* A projected bar is painted with a hatch pattern (charts.js hatches):
       a rect or, under Arkiv's end-rounded bars, a path. */
    projected: P('ap-chart') ? P('ap-chart').querySelectorAll('rect[fill^="url("], path[fill^="url("]').length : 0,
    chartText: txt(P('ap-chart')),
    hoursRows: P('ap-hours') ? P('ap-hours').querySelectorAll('tbody tr').length : 0,
    hoursText: txt(P('ap-hours')),
    /* The Landings column's own cell (the second): a dash with the reason. */
    absentTitles: P('ap-hours') ? [...P('ap-hours').querySelectorAll('tbody tr td:nth-child(2) .ent-off[title]')].map((e) => e.getAttribute('title')) : [],
    lead: txt(P('ap-impact')?.querySelector('.ap-lead')),
    caveat: txt(P('ap-impact')?.querySelector('.ap-caveat')),
    caveatFull: P('ap-impact')?.querySelector('.ap-caveat')?.getAttribute('title') || '',
    /* On the face of the page, not folded under ⓘ by focus.js. */
    shown: ['.ap-lead', '.ap-caveat'].map((q) => { const e = P('ap-impact')?.querySelector(q); return !!e && e.getClientRects().length > 0 && getComputedStyle(e).display !== 'none'; }),
    impactRows: P('ap-impact') ? P('ap-impact').querySelectorAll('tbody tr').length : 0,
    impactText: txt(P('ap-impact')),
    dayRows: P('ap-days') ? P('ap-days').querySelectorAll('tbody tr').length : 0,
    daysText: txt(P('ap-days')),
    firstDay: txt(P('ap-days')?.querySelector('tbody tr')),
    dayFoot: txt(P('ap-days')?.querySelector('tfoot')),
    marks: P('ap-days') ? [...P('ap-days').querySelectorAll('.pill[title]')].map((e) => `${txt(e)}|${e.title}`) : [],
    claim: txt(document.querySelector('.vdct-claim')), meaning: txt(document.querySelector('.vdct-sub')),
    meaningShown: (() => { const e = document.querySelector('.vdct-sub'); return !!e && e.getClientRects().length > 0; })(),
    origins: P('ap-origins') ? P('ap-origins').querySelectorAll('tbody tr').length : 0,
    originsText: txt(P('ap-origins')),
    platforms: txt(P('ap-platforms')),
    absence: [...document.querySelectorAll('[data-band="absence"] .absb-lab')].map((e) => txt(e)),
    view: txt(document.querySelector('#view')),
    overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
  };
};

console.log('\n1 · yesterday at 1280, Arkiv light');
{
  const o = await open(`airport/${yday}`);
  const x = await o.page.evaluate(READ);
  check('00 at a glance: the airport pickups first, the landings beside them', /airport pickups/i.test(x.glance[0] || '') && x.glance.some((g) => /landings at dxb/i.test(g) && /\d{3}/.test(g)), J(x.glance));
  check('…pickups with their share, drop-offs, the link in words with its number, and the money',
    x.glance.length === 5 && x.glance.some((g) => /airport pickups/i.test(g) && /%/.test(g)) && x.glance.some((g) => /strong 0\.\d\d on a scale from −1 to 1/i.test(g))
      && x.glance.some((g) => /gross revenue from airport pickups AED [\d,]+\.\d\d/i.test(g)), J(x.glance));
  check('two hour-by-hour charts, landings over pickups', x.charts >= 2, String(x.charts));
  check('the hours table, every hour of a past day, all final', x.hoursRows === 24 && (x.hoursText.match(/:00Final/g) || x.hoursText.match(/Final\d/g) || []).length >= 20, `${x.hoursRows}`);
  check('the impact: a lead line with the closest hour, and pickups per 10 landings in the table', /after the landings|same hour/.test(x.lead) && !/\br 0/.test(x.lead) && /per 10 landings/i.test(x.impactText), x.lead);
  check('…the caveat that one does not cause the other, its reasoning on hover', /does not mean one causes/i.test(x.caveat) && /time of day/.test(x.caveatFull), x.caveat);
  check('…both on the face of the page, not folded under ⓘ', x.shown.every(Boolean), J(x.shown));
  check('…four lags and the days of the window', x.impactRows === 4 && x.dayRows === 28, `${x.impactRows}/${x.dayRows}`);
  check('the origins, named, with the unknown counted apart', x.origins >= 5 && /have no origin/.test(x.originsText), x.originsText.slice(0, 120));
  check('the platforms, with the address rule printed', /Airport Rd/.test(x.platforms) && /uber/i.test(x.platforms));
  check('† names coverage, passengers, the final landings and the address rule', x.absence.length === 4
    && x.absence.some((a) => /did not see/i.test(a)) && x.absence.some((a) => /passengers/i.test(a))
    && x.absence.some((a) => /final landings/i.test(a)) && x.absence.some((a) => /airport trips/i.test(a)), J(x.absence));
  check('no horizontal overflow at 1280', x.overflow <= 0, String(x.overflow));
  check('nothing thrown, nothing failed to load', !o.errs.length && !/Could not load/.test(x.view), o.errs.join(' | '));
  await o.page.screenshot({ path: `${process.env.SHOT_DIR || '/tmp'}/airport-1280-light.png`, fullPage: true }).catch(() => {});
  await o.c.close();
}

/* The two Classic renders went with the Classic screen (2026-12-25). */
console.log('\n2 · 390 and dark');
for (const [label, opts] of [['390 light', { width: 390 }], ['390 dark', { width: 390, theme: 'dark' }],
  ['1280 dark', { theme: 'dark' }]]) {
  const o = await open(`airport/${yday}`, opts);
  const x = await o.page.evaluate(READ);
  check(`${label}: drawn (charts, hours, impact), no horizontal overflow, nothing thrown`,
    x.charts >= 2 && x.hoursRows === 24 && /does not mean one causes/i.test(x.caveat) && x.overflow <= 0 && !o.errs.length,
    J({ charts: x.charts, rows: x.hoursRows, overflow: x.overflow, errs: o.errs }));
  await o.page.screenshot({ path: `${process.env.SHOT_DIR || '/tmp'}/airport-${label.replace(/\s+/g, '-')}.png`, fullPage: true }).catch(() => {});
  await o.c.close();
}

console.log('\n3 · today at a fixed clock (14:30 Dubai): live estimates, labelled');
{
  const nowMs = Date.parse('2026-11-16T10:30:00Z');
  const D = '2026-11-16';
  const fixed = airportShape({ day: D, airport: 'OMDB', days: 28, nowMs, backfillDays: 30,
    coverage: [{ airport: 'OMDB', utc_day: '2026-11-15', status: 'collected', landings: 438 },
      { airport: 'OMDB', utc_day: D, status: 'not_published', reason: 'OpenSky has not published this day yet — its flights arrive in a nightly batch' }],
    landed: [0, 1, 2, 3].map((h) => ({ airport: 'OMDB', d: D, h, n: 20 + h })),
    live: [4, 5, 7, 8, 9, 10, 11, 12, 13, 14].map((h) => ({ airport: 'OMDB', d: D, h, n: 12 + (h % 4) })),
    liveHours: [...[4, 5, 7, 8, 9, 10, 11, 12, 13].map((h) => ({ d: D, h, polls: 30, polls_ok: 30 })),
      { d: D, h: 6, polls: 30, polls_ok: 9, last_error: 'OpenSky answered HTTP 503' }, { d: D, h: 14, polls: 16, polls_ok: 16 }],
    bookings: [{ d: D, h: 9, platform: 'uber', pu: 'OMDB', dr: null, n: 3, done: 3, noaddr: 0 },
      { d: D, h: 9, platform: 'bolt', pu: null, dr: 'OMDB', n: 2, done: 2, noaddr: 1 }],
    runs: { live: { status: 'ok', finished_at: '2026-11-16T10:30:00Z' } } });
  const o = await open(`airport/${D}`, { stub: fixed });
  const x = await o.page.evaluate(READ);
  check('today’s live hours read “Estimated” in the hours table', (x.hoursText.match(/Estimated/g) || []).length >= 10, x.hoursText.slice(0, 160));
  check('today’s live hours are drawn hatched (marked projected)', x.projected > 0 && /Estimated \(est\.\)/.test(x.chartText), `${x.projected}`);
  check('an hour the watch half-missed says why on hover', x.absentTitles.some((t) => /9 of 30 polls/.test(t) && /not published yet/.test(t)), J(x.absentTitles));
  const seen = x.glance.find((g) => /landings at/i.test(g)) || '';
  check('the landings tile says it is an estimate and how many hours are measured', /\(est\.\)/.test(seen) && /14 of 15 hours measured/.test(seen), seen);
  check('the impact is not measured, and says why', /^Not measured/.test(x.lead) && /none of these 28 days/.test(x.lead), x.lead);
  check('nothing thrown', !o.errs.length, o.errs.join(' | '));
  await o.c.close();
}

console.log('\n4 · no client, nothing collected');
{
  const NO = 'no OpenSky client configured — set OPENSKY_CLIENT_ID and OPENSKY_CLIENT_SECRET on the Settings page';
  const nowMs = Date.parse('2026-11-16T10:30:00Z');
  const none = airportShape({ day: '2026-11-10', airport: 'OMDB', days: 28, nowMs, backfillDays: 30,
    runs: { arrivals: { status: 'error', error: NO, finished_at: '2026-11-16T10:00:00Z' }, live: { status: 'error', error: NO } } });
  const o = await open('airport/2026-11-10', { stub: none });
  const x = await o.page.evaluate(READ);
  const none0 = x.glance.find((g) => /landings at/i.test(g)) || '';
  check('no client: the landings are absent with the reason, and no count', /no hour of this day has a landing figure/i.test(none0)
    && /no OpenSky client configured/.test(none0) && !/\d/.test(none0.split(':')[0]), none0);
  check('…the landings chart says so instead of drawing zeros', /no OpenSky client configured/.test(x.chartText), x.chartText.slice(0, 200));
  check('…every hour in the table is “Not measured”, with the reason on hover', x.hoursRows === 24 && x.absentTitles.filter((t) => /no OpenSky client configured/.test(t)).length >= 24,
    String(x.absentTitles.length));
  check('…and the impact says why it is not measured', /^Not measured/.test(x.lead), x.lead);
  check('nothing thrown', !o.errs.length, o.errs.join(' | '));
  await o.c.close();
}

/* 5 · the review of 2026-11-16 (FIX-STATUS FLT-R3). Three sentences the
   page wrote whatever the answer said:
     · the head called the airport trips "both fleets" even when the gate had
       written a one-fleet reader's fleet into ?fleet= and the route counted
       that fleet's only;
     · the lead said "Pickups follow landings … — r 0.12";
     · a reason handed to empty() went through esc() first and was escaped
       twice ("&lt;!DOCTYPE").
   REVERSIONS (each made on 2026-11-16, each failed the check named): the old
   static head caption → "a one-fleet answer says whose bookings…"; the old
   verb → "a weak r is not called…"; esc() back around Lg.total_why → "a
   reason reaches the page as written". */
console.log('\n5 · whose bookings, how strong, and reasons as written');
{
  const real = await (await fetch(`${base}/api/airport?day=${yday}&airport=OMDB&days=28`)).json();
  const weak = { ...real, fleet: 'egari', impact: { ...real.impact, r: 0.12, best_lag: 0,
    lags: real.impact.lags.map((x) => ({ ...x, r: x.lag === 0 ? 0.12 : 0.05 })) } };
  const o = await open(`airport/${yday}`, { stub: weak });
  const x = await o.page.evaluate(READ);
  const headCap = await o.page.evaluate(() => document.querySelector('[data-panel="ap-head"] p.cap')?.textContent || '');
  check('a one-fleet answer says whose bookings it counts, and never “both fleets”', /Egari/.test(headCap) && !/both fleets/i.test(headCap), headCap);
  check('a very weak link is not called a relationship, and says what to do', /^Pickups hardly follow the landings\. Closest in the same hour/.test(x.lead)
    && /do not predict our airport pickups/i.test(x.meaning) && x.glance.some((g) => /very weak 0\.12/i.test(g)), `${x.lead} | ${x.meaning}`);
  check('nothing thrown', !o.errs.length, o.errs.join(' | '));
  await o.c.close();
  const both = await open(`airport/${yday}`);
  const cap2 = await both.page.evaluate(() => document.querySelector('[data-panel="ap-head"] p.cap')?.textContent || '');
  check('…and an answer for every fleet says so', /both fleets|every fleet/i.test(cap2), cap2);
  {
    const band = () => [...document.querySelectorAll('[data-band="absence"] *')].filter((e) => !e.children.length).map((e) => e.textContent.trim()).join(' | ');
    const dxb = await both.page.evaluate(band);
    const w = await open(`airport/${yday}/dwc`);
    const dwc = await w.page.evaluate(band);
    check('a share checked at DXB is not said of Al Maktoum', /About 1 in 4/.test(dxb) && !/About 1 in 4/.test(dwc) && /at DXB only/.test(dwc), dwc);
    await w.c.close();
    const n = await open('airport', { width: 390 });
    const cut = await n.page.evaluate(() => [...document.querySelectorAll('[data-band="absence"] *, #view p.cap')].filter((e) => e.offsetParent && !e.children.length
      && /no bar|no landing figure|15 Nov 2026|seat count|04:00 in Dubai|cannot be placed/.test(e.textContent) && (e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).textOverflow === 'ellipsis')).map((e) => e.textContent.slice(0, 90)));
    const lines = await n.page.evaluate(() => [...document.querySelectorAll('#view p.cap')].filter((e) => /has no bar|has no landing figure/.test(e.textContent)).map((e) => e.textContent.trim()));
    check('the † reasons and the gap lines are read whole', !cut.length && lines.every((l) => l.length < 80), J([cut, lines]));
    await n.c.close();
  }
  await both.c.close();

  const NOJSON = 'Unexpected token \'<\', "<!DOCTYPE "... is not valid JSON';
  const nowMs = Date.parse('2026-11-16T10:30:00Z');
  const broken = airportShape({ day: '2026-11-10', airport: 'OMDB', days: 28, nowMs, backfillDays: 30,
    runs: { arrivals: { status: 'error', error: NOJSON, finished_at: '2026-11-16T10:00:00Z' }, live: { status: 'error', error: NOJSON } } });
  const b = await open('airport/2026-11-10', { stub: broken });
  const y = await b.page.evaluate(READ);
  check('a reason reaches the page as written, escaped once', y.chartText.includes('"<!DOCTYPE "') && !/&lt;|&quot;|&amp;/.test(y.chartText), y.chartText.slice(0, 240));
  /* The chart's empty state printed "No hour of this day has a landing
     figure: no hour of this day has a landing figure: …" — the page's prefix
     before the API's total_why, which already opens with it. REVERSION:
     put the prefix back → this fails. */
  check('…and says “no hour of this day has a landing figure” once, not twice',
    (y.chartText.match(/no hour of this day has a landing figure/gi) || []).length === 1, y.chartText.slice(0, 240));
  /* REVERSION 2026-12-25 (review): the foot without `finals.length ?` prints
     "0 (0 complete days)" under 28 days nobody measured. */
  check('a table with no complete day totals no landings, and never 0', /—\s*\(no complete day\)/.test(y.dayFoot) && !/\b0 \(0 complete/.test(y.dayFoot), y.dayFoot);
  await b.c.close();
}

console.log('\n6 · the phone shell');
{
  const o = await open(`airport/${yday}`, { ui: 'phone', width: 390 });
  check('the phone shell opens #airport without a script error', !o.errs.length, o.errs.join(' | '));
  await o.c.close();
}

console.log('\n7 · the answer first, one day one count, the money and the wait');
{
  const o = await open(`airport/${dubaiToday}`);
  const x = await o.page.evaluate(READ);
  check('the first line answers the page: pickups, their share, and the landings', /airport pickups?, [\d.]+% of [\d,]+ bookings, against (about )?[\d,]+ landings at DXB/.test(x.claim), x.claim);
  check('…and what it means is on the face, not under ⓘ', x.meaningShown && x.meaning.length > 30, x.meaning);
  const tile = (x.glance.find((g) => /landings at/i.test(g)) || '').match(/([\d,]+) \(est\.\)|\(seen\)\D*([\d,]+)/)?.slice(1).find(Boolean);
  check('today’s row prints the figure the tile prints, never a dash: "so far" before any hour is estimated', !!tile && (x.firstDay.includes(`${tile} (est.)`) || x.firstDay.includes(`${tile} (so far)`)), `${tile} | ${x.firstDay}`);
  check('a day whose list looks incomplete is marked with the reason, and named as left out',
    x.marks.some((m) => /^incomplete\|/.test(m) && /usual day/.test(m) && /left out of the comparison/.test(m)) && /Landings incomplete:/.test(x.daysText), J(x.marks));
  check('the days carry a total row and the pickups’ Gross Revenue', /28 days/.test(x.dayFoot) && /complete days/.test(x.dayFoot) && /AED/.test(x.dayFoot), x.dayFoot);
  /* REVERSION 2026-12-25 (review): "per airport trip" put back fails this one.
     The figure is over pickups, and drop-offs are airport trips as well. */
  check('what an airport pickup is worth, against the fleet’s', /Revenue per airport pickup: AED [\d.]+ over these 28 days, against AED [\d.]+/.test(x.daysText), x.daysText.slice(0, 200));
  check('no statistics notation on the page', !/Correlation \(r\)|\br 0\.\d|Hours compared/.test(x.view), '');
  await o.c.close();

  /* The wait, and the last answer of the visit. The answer is held back by
     the test, so what the page says meanwhile can be read. */
  const c = await browser.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'block', timezoneId: 'Asia/Dubai', reducedMotion: 'reduce' });
  const page = await c.newPage();
  let hold = true; const held = [];
  await page.route(/\/api\/airport(\?|$)/, async (r) => { if (hold) held.push(r); else await r.continue(); });
  await page.goto(`${base}/?ui=desktop#airport`, { waitUntil: 'load' });
  await page.waitForSelector('[data-panel="ap-head"] [role="status"]', { state: 'attached' });
  await page.waitForTimeout(300);
  const wait = await page.evaluate(() => document.querySelector('[data-panel="ap-head"] [role="status"]').textContent);
  check('a wait says what it is doing and how long it can take', /Comparing 28 days of landings/.test(wait) && /up to a minute/.test(wait), wait);
  check('…and the default view is asked for at the address the server keeps ready', /\/api\/airport$/.test(new URL(held[0]?.request().url() || 'http://x/none').pathname + new URL(held[0]?.request().url() || 'http://x/none').search), held[0]?.request().url());
  hold = false; for (const r of held.splice(0)) await r.continue();
  await page.waitForSelector('[data-panel="ap-days"] tbody tr');
  await page.evaluate(() => { location.hash = '#causes'; });
  await page.waitForTimeout(400);
  hold = true;
  await page.evaluate(() => { location.hash = '#airport'; });
  await page.waitForTimeout(700);
  const again = await page.evaluate(() => ({ rows: document.querySelectorAll('[data-panel="ap-days"] tbody tr').length,
    said: document.querySelector('[data-panel="ap-head"] [role="status"]')?.textContent || '' }));
  check('an answer this browser holds is drawn at once, with its time', again.rows === 28 && /^Figures of \d/.test(again.said), J(again));
  hold = false; for (const r of held.splice(0)) await r.continue().catch(() => {});
  await c.close();
}

await browser.close();
srv.close();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
