/* The #capacity headline, checked against the response it is drawn from.
   ─────────────────────────────────────────────────────────────────────────
   Three faults, all of them visible on production on 2026-09-02 and none of
   them reachable from an endpoint test, because the endpoint was right and the
   page was wrong:

     1. The figure SUBTRACTED DRIVERS FROM BOOKINGS. It summed
        `expected_per_occurrence - drivers_per_occurrence` — Tuesday 18:00
        contributed 38.7 bookings less 22.3 drivers — and printed the remainder
        as "301 DRIVER-SHIFTS SHORT". Bookings and drivers are not the same
        unit, so the number was neither; the real weekly gap, summing the
        per-cell `driver_gap` the same response already carries, is 763. It
        also summed over `shortfall`, which is the twenty largest gaps, under a
        claim counting all 166 short hours.

     2. The sub-line said "0 hours have people to spare, so some of this is a
        rota that can be moved rather than people who have to be hired" —
        drawing a conclusion about moving people from a count of zero, beside a
        panel reading "No hour is covered beyond its projection". Meanwhile the
        "most ever seen" column showed 149 of those 166 hours have carried at
        least as many drivers as the projection needs.

     3. The paragraph explaining WHY the week reads short keyed on
        `d.trailing_bookings`, a field /api/capacity has never sent (it is
        `observed_bookings`), so it never rendered and the coarser fallback
        beneath it did.

   Rewritten with the page (side stage, 2026-12-25). What each of the three
   protected is still asserted, on the page as it is now: the hours are drivers
   less drivers, over the hours the first line counts; a reader is never told to
   move people out of hours that cannot exist; and why the week reads short is
   said, in the first screen. REVERSION (run that day, capacity.js of baff321
   back): ten checks fail and the run stops at the switch, which that page has not.

   The page is driven here against a hand-built /api/capacity body rather than
   a seeded database: the assertion is arithmetic on the join between response
   and screen, and a fixture that produced a 40%-lift forecast would be a test
   of forecastMonths instead.

     node test/capacity_headline.test.mjs */
import express from 'express';
import { launchChromium } from './browser.mjs';

let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? (pass++, console.log(`  ✓ ${n}`)) : (fail++, console.log(`  ✗ ${n} ${x}`)); };

/* Four hours, shaped so the two arithmetics cannot be confused for one
   another. Bookings-minus-drivers over the shortfall rows is (20−4)+(30−5) =
   41; the sum of the gaps over the same hours is 6+5 = 11. */
const cell = (dow, hour, { expected, have, rate, need, seen }) => ({
  dow, hour, observed_bookings: expected * 4, occurrences_observed: 12,
  bookings_per_occurrence: expected, share_pct: 1, expected_month: expected * 4,
  occurrences_next: 4, thin: false,
  expected_per_occurrence: expected,
  drivers_per_occurrence: have,
  bookings_per_driver: rate,
  most_drivers_seen: seen,
  drivers_needed: need,
  driver_gap: +(need - have).toFixed(1),
});
const SHORT_A = cell(1, 10, { expected: 20, have: 4, rate: 2, need: 10, seen: 6 });
const SHORT_B = cell(1, 9, { expected: 30, have: 5, rate: 3, need: 10, seen: 12 });
const LEVEL_A = cell(2, 9, { expected: 6, have: 6, rate: 1, need: 6, seen: 8 });
const LEVEL_B = cell(2, 10, { expected: 4, have: 4, rate: 1, need: 4, seen: 5 });
const SPARE = cell(3, 9, { expected: 4, have: 8, rate: 1, need: 4, seen: 9 });

const body = (cells, spare) => ({
  ok: true,
  target_month: '2026-10', target_is_next_month: true,
  platform: null, fleet: null,
  target_bookings: 4500, target_low: 3800, target_high: 5200,
  forecast_kind: 'forecast',
  /* 8,400 over 84 days is 3,000 a month against a 4,500 projection: a 50%
     lift, which is the shape production is in and the reason every hour reads
     short. Named `observed_bookings`, as the endpoint names it. */
  window_days: 84, observed_bookings: 8400,
  cells,
  shortfall: cells.filter((c) => c.driver_gap >= 0.5).sort((a, b) => b.driver_gap - a.driver_gap),
  surplus: spare,
  totals: {
    cells_short: cells.filter((c) => c.driver_gap >= 0.5).length,
    cells_spare: spare.length,
    cells_thin: 0,
    drivers_needed_peak: Math.max(...cells.map((c) => c.drivers_needed)).toFixed(1),
    /* drivers_needed is drivers_now × (projected ÷ measured), so when this is
       above 1 in every cell no cell CAN read spare and "0 hours have people to
       spare" is arithmetic rather than a finding. Reported by the endpoint so
       the page can tell the two apart. */
    min_need_ratio: +Math.min(...cells.filter((c) => c.drivers_per_occurrence > 0)
      .map((c) => c.drivers_needed / c.drivers_per_occurrence)).toFixed(3),
  },
  /* An average week: 40 driver-hours by 4 drivers, so 10 hours each. */
  week: { drivers: 4, driver_hours: 40, hours_per_driver: 10 },
  caveat: 'Drivers needed is a division, not a limit.',
});

const NO_SPARE = body([SHORT_A, SHORT_B, LEVEL_A, LEVEL_B], []);
const WITH_SPARE = body([SHORT_A, SHORT_B, LEVEL_A, SPARE], [SPARE]);

/* A fourth body for the two tiles, shaped so the busiest hour and the
   hungriest hour are DIFFERENT hours — which is the whole fault. Thursday
   19:00 takes 40 bookings each time it comes round, more than any other hour
   here; Tuesday 18:00 takes 12, but its drivers manage half a booking each, so
   it needs 24 people against Thursday's 20. Production printed the Tuesday
   under the words "Busiest single hour". Every cell also needs more people
   than turn up (smallest ratio 1.11), so no cell can read spare. */
const BUSY = cell(4, 19, { expected: 40, have: 18, rate: 2, need: 20, seen: 25 });
const HUNGRY = cell(2, 18, { expected: 12, have: 6, rate: 0.5, need: 24, seen: 8 });
const MILD = cell(3, 9, { expected: 10, have: 8, rate: 1, need: 10, seen: 9 });
const PEAK = body([BUSY, HUNGRY, MILD], []);

/* The view, mounted on its own. The shell is not part of what is being
   checked and dragging it in would need every other endpoint stubbed too. */
const HARNESS = `<!doctype html><meta charset="utf-8">
<link rel="stylesheet" href="/app.css"><div id="root"></div>
<script type="module">
  import { renderCapacity } from '/capacity.js';
  renderCapacity(document.getElementById('root'))
    .then(() => { document.title = 'rendered'; })
    .catch((e) => { document.title = 'threw: ' + e.message; });
</script>`;

let answer = NO_SPARE;
const shell = express();
shell.get('/api/capacity', (_req, res) => res.json(answer));
shell.get('/api/platforms', (_req, res) => res.json([]));
shell.get('/harness.html', (_req, res) => res.type('html').send(HARNESS));
shell.use(express.static('api/public'));
const server = shell.listen(0);
const base = `http://127.0.0.1:${server.address().port}`;

const browser = await launchChromium();
/* A CONTEXT per scenario, not a reload. swr.js keeps every response in
   localStorage under the whole URL and serves it on the next ask, so the
   second scenario reloaded into the first scenario's body and quietly tested
   nothing — the same stale-read this cache exists to make invisible. */
const read = async (press) => {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 1200 } });
  const page = await ctx.newPage();
  await page.goto(`${base}/harness.html`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => document.title === 'rendered'
    || document.title.startsWith('threw'), null, { timeout: 20000 }).catch(() => {});
  if (press) await page.click(`[data-plan="${press}"]`);
  const out = await page.evaluate(() => {
    const t = (n) => (n?.textContent || '').replace(/\s+/g, ' ').trim();
    return {
      title: document.title,
      claim: t(document.querySelector('.vdct-claim')),
      band: t(document.querySelector('.cband')),
      why: t(document.querySelector('.cap-why')),
      plans: [...document.querySelectorAll('[data-plan]')].map((b) => [t(b), b.getAttribute('aria-pressed')].join('|')),
      table: [...document.querySelectorAll('[data-panel="cap-hours-table"] tbody tr')].map((r) => [...r.cells].map(t)),
      heads: [...document.querySelectorAll('[data-panel="cap-hours-table"] thead th')].map(t),
      line: [...document.querySelectorAll('[data-panel="cap-hours-table"] .cap')].map(t),
      titles: [...document.querySelectorAll('.panel h3')].map(t),
      notes: [...document.querySelectorAll('.note')].map(t),
      kpis: [...document.querySelectorAll('.kpi')].map((k) => ({
        label: t(k.querySelector('.l')), value: t(k.querySelector('.n')), sub: t(k.querySelector('.s')) })),
      empties: [...document.querySelectorAll('.empty')].map(t),
    };
  });
  await ctx.close();
  return out;
};

/* ── 1. the headline is drivers minus drivers ───────────────────────────── */
answer = NO_SPARE;
const a = await read();
check('the view rendered', a.title === 'rendered', a.title);

const shortCells = NO_SPARE.cells.filter((c) => c.driver_gap >= 0.5);
const gapSum = shortCells.reduce((s, c) => s + c.driver_gap, 0);          // 11
const mixedUnits = NO_SPARE.shortfall.reduce(
  (s, c) => s + (c.expected_per_occurrence - c.drivers_per_occurrence), 0); // 41

const kpiOf = (r, label) => r.kpis.find((k) => k.label.toLowerCase().startsWith(label.toLowerCase())) || {};
check('the first line counts the short hours, and names the month and the figure they rest on',
  /^If Oct 2026 brings 4,500 bookings, 2 of the 4 hours/.test(a.claim), a.claim);
const hrs = kpiOf(a, 'Extra driver-hours needed a week');
check('the hours are the sum of the per-hour driver gaps',
  hrs.value === `${Math.ceil(gapSum)} h`, `${hrs.value} vs ${gapSum}`);
check('…and NOT bookings-expected minus drivers-present',
  hrs.value !== `${Math.ceil(mixedUnits)} h`, `${hrs.value} vs the mixed-unit ${mixedUnits}`);
/* 11 driver-hours at 10 hours each is 1.1 drivers: two people. */
check('…and are translated into people, with the hours each stated',
  /about 2 more drivers at 10\.?0? h each/.test(hrs.sub), hrs.sub);

/* ── 2. nobody is told to move people who cannot exist ──────────────────── */
check('with no spare hour the table says nobody can be moved',
  a.line.some((x) => /No hour has drivers to spare at this figure, so nobody can be moved/.test(x)), JSON.stringify(a.line));
check('…and there is no empty panel for it', !a.titles.some((x) => /spare/i.test(x)), JSON.stringify(a.titles));
/* SHORT_B has seen 12 drivers against the 10 it needs; SHORT_A 6 against 10. */
check('…and how many short hours have once had the drivers they need',
  a.line.some((x) => /^1 of the 2 short hours has had that many drivers at least once/.test(x)), JSON.stringify(a.line));

/* ── 3. why the week reads short, in the first screen ───────────────────── */
check('the page says how far the forecast sits above the measured rate, in the band',
  /* October has 31 days: 8,400 over 84 days is 3,100 in a month as long, and
     4,500 is 45% above it. It was compared with 30 days' worth (50%). */
  /45% above/.test(a.why) && /3,100 bookings in 31 days/.test(a.why) && a.band.includes(a.why.slice(0, 40)), a.why);
check('…and that this is the forecast, not a fault in the rota', /size of the forecast, not a fault in the rota/.test(a.why), a.why);
check('the recommendation says which hours and how many people, not how the links work',
  /Recommendation: ?start with Monday 10:00, Monday 09:00: about 5 more drivers in each/.test(a.band) && !/slot page/.test(a.band), a.band.slice(0, 400));

/* ── 4. the same week at the low and the high end ───────────────────────── */
/* Scaled, not asked for again: 3,800 / 4,500 of the drivers needed. SHORT_A
   needs 8.4 (gap 4.4) and SHORT_B 8.4 (3.4): 7.8 hours, printed 8. */
check('the switch carries the forecast\'s three figures, the planning one pressed',
  JSON.stringify(a.plans) === JSON.stringify(['Low end: 3,800|false', 'Planning figure: 4,500|true', 'High end: 5,200|false']), JSON.stringify(a.plans));
const low = await read('low');
check('at the low end the hours shrink with it', kpiOf(low, 'Extra driver-hours needed a week').value === '8 h' && /^If Oct 2026 brings 3,800/.test(low.claim),
  JSON.stringify([low.claim, low.kpis]));
check('…and the drivers working the hour now do not move', low.table[0][3] === '4' && low.table[0][2] === '8.4', JSON.stringify(low.table[0]));
const high = await read('high');
check('at the high end they grow', Number((kpiOf(high, 'Extra driver-hours needed a week').value || '').replace(/\D/g, '')) > Math.ceil(gapSum), JSON.stringify(high.kpis[0]));

/* ── 5. and when there IS spare cover, it says where ────────────────────── */
answer = WITH_SPARE;
const b = await read();
check('with one spare hour the table names it and says to move drivers first',
  b.line.some((x) => /^1 hour has drivers to spare: Wednesday 09:00 \(4\)\. Move drivers from there/.test(x)), JSON.stringify(b.line));
check('…and the hours are still the gap sum over the short hours',
  kpiOf(b, 'Extra driver-hours needed a week').value === `${Math.ceil(WITH_SPARE.cells.filter((c) => c.driver_gap >= 0.5)
    .reduce((s, c) => s + c.driver_gap, 0))} h`, JSON.stringify(b.kpis[0]));

/* ── 6. the tile labelled "busiest" names the busiest hour ──────────────── */
/* Production on 2026-09-02 printed "Busiest single hour — Tuesday 18:00, 33.7
   drivers needed". Tue 18:00 was 12th of 168 by bookings per occurrence
   (25.83) behind Thu 19:00 (29.0): the tile sorted on drivers_needed and
   called the winner busy. */
answer = PEAK;
const c = await read();
check('the peak scenario rendered', c.title === 'rendered', c.title);
const busiest = kpiOf(c, 'Busiest hour lately');
check('the busiest tile names the hour with the most bookings, not the hour that needs the most people',
  /Thursday 19:00/.test(busiest.value), `${busiest.value} — Thu 19:00 takes 40 a time, Tue 18:00 takes 12`);
check('…and says it is what the hour HAD, on average', /had 40(\.0)? bookings on average/.test(busiest.sub), busiest.sub);
check('…while the table\'s figure for the same hour says it is the month to come',
  c.heads.includes('Bookings expected each week'), JSON.stringify(c.heads));
check('the biggest gap is its own tile', /Tuesday 18:00/.test(kpiOf(c, 'Biggest gap').value), JSON.stringify(kpiOf(c, 'Biggest gap')));

console.log(`\n${pass} passed, ${fail} failed`);
await browser.close(); server.close();
process.exit(fail ? 1 : 0);
