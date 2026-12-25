/* Four places where the words on a page described something other than the
   number beside them, and the addresses that led to none of them.
   ─────────────────────────────────────────────────────────────────────────
   Every figure quoted below was read off production
   (https://fleet-dashboard-wpeqb.ondigitalocean.app) on 2026-09-02, over the
   window the dashboard opens on — two days — so the fixtures here are
   production's own bodies rather than invented ones.

   1. #unauthorized described the same field twice, twelve pixels apart, in two
      incompatible ways, and only the tile was right.
        headline: "71 are partial matches — a booking covers some of the
                   movement and not all of it."
        KPI row:  "INCONCLUSIVE 71 — telemetry gaps — cannot judge"
      Both read totals.partial from /api/unauthorized/summary. The product's
      own verdict dictionary settles it — api/public/segments.js VERDICT_MEANS
      .partial is "A telemetry gap falls inside this window, so we cannot claim
      to have observed the whole interval" — and so does the reconciler:
      src/reconcile.js NON_CANDIDATE_REASON.partial is "the journey is cut off
      by the edge of available telemetry", and classifySegment() returns
      `partial` BEFORE findMatch() is ever called, so no booking was compared
      against these at all. The distance belongs beside the headline's too:
      /api/unauthorized/summary?days=2 answers unauth_km 154 against 2,227 km
      under the 71 partials.

   2. "Sensor suspect 0 — excluded, likely hardware" sat directly above a table
      flagging 12 of 33 seat pads as NEVER TRIGGERS. The tile reads
      totals.sensor_suspect, which counts occupancy SEGMENTS whose reading was
      implausible — a pad stuck ON. A DEAD pad emits no occupancy segment at
      all, so a fleet whose pads are all dead scores 0 on a tile captioned
      "likely hardware". Production, same window: sensor_suspect 0,
      /api/sensor-health 12 of 33 trackers with occupied_fixes 0 over 20+ fixes.

   3. #finance's "Platform payouts" named two platforms over a figure holding
      one. accounted_payouts (api/income_sql.js:222) sums only rows whose basis
      is payout or partial_payout; payout_platforms / payout_days /
      payout_drivers (api/server.js:506-508) are computed over EVERY platform
      with a payout row. On production at days=2 the tile read
      "AED 38,106 — Uber, Yango · 2 days of statements, 237 drivers" while
      /api/kpis?days=2 gives payouts 38,194.57 against accounted_payouts
      38,105.71: yango's AED 89 is in the caption and deliberately out of the
      figure, because yango is counted on its fares. The exclusion is right and
      the label was wrong.

   4. Any unknown hash silently rendered Unit economics under the Unit
      economics title. Verified live: #hotels and #zzznotarealpage both drew
      the full Unit economics page with no banner and nothing saying the
      address was not recognised (the hotel channel is at #corporate). A stale
      money link therefore landed a reader on a different money page showing a
      real figure as though they had arrived.

   The whole test drives the real api/public against fixtures, so a regression
   in the page or in the router fails here. */
import express from 'express';
import { readFileSync } from 'node:fs';
import { launchChromium } from './browser.mjs';

let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? (pass++, console.log(`  ✓ ${n}`)) : (fail++, console.log(`  ✗ ${n} ${x}`)); };

/* ── production's own bodies, 2026-09-02, the window the app opens on ────── */

/* GET /api/unauthorized/summary?days=2, verbatim. */
const UNAUTH_SUMMARY = {
  byVerdict: [
    { verdict: 'authorized', n: 81, km: '1975', minutes: '3861' },
    { verdict: 'partial', n: 71, km: '2227', minutes: '4199' },
    { verdict: 'stationary', n: 31, km: '20', minutes: '93' },
    { verdict: 'unauthorized', n: 9, km: '154', minutes: '324' },
    { verdict: 'pending', n: 2, km: '5', minutes: '36' },
  ],
  coverage: { days_with_data: 2, days_in_window: 2, complete: true },
  totals: { unauthorized: 9, authorized: 81, unverifiable: 0, pending: 2, partial: 71,
    sensor_suspect: 0, stationary: 31, segments: 194, unauth_km: '154',
    low_confidence: 0, needs_a_human: 2 },
};

/* GET /api/sensor-health?days=2. The twelve dead pads are production's own
   plates and fix counts; the twenty working ones are stand-ins carrying the
   same verdict, because only the tally is under test here. Every row has
   sensor_suspect_segments 0 — which is the point: 33 trackers, 12 of them
   dead, and the summary above still says sensor_suspect 0. */
const DEAD = [['L44286', 223], ['L44259', 201], ['L78465', 84], ['L74169', 64],
  ['L44251', 55], ['L44284', 46], ['L12615', 45], ['L44295', 42], ['L44271', 41],
  ['L74170', 39], ['L44279', 39], ['L64007', 38]];
const sensorRow = (plate, occupied, total) => ({ plate,
  occupied_fixes: occupied, unreported_fixes: 0, total_fixes: total,
  occupied_pct: total ? +((occupied / total) * 100).toFixed(1) : 0,
  sensor_suspect_segments: 0, judgeable: total >= 20 });
const SENSOR_ROWS = [
  ...DEAD.map(([p, n]) => sensorRow(p, 0, n)),
  ...Array.from({ length: 20 }, (_, i) => sensorRow(`W${String(i).padStart(5, '0')}`, 98 - i, 530 - i * 9)),
  // The one tracker under the 20-fix floor: unjudged, not a finding.
  sensorRow('L78493', 0, 10),
];
const SENSOR_BODY = { rows: SENSOR_ROWS, total: SENSOR_ROWS.length,
  shown: SENSOR_ROWS.length, truncated: false };
const DEAD_PADS = DEAD.length;

/* /api/kpis?days=2's payout fields, laid over the mock's own body so every
   other tile on #finance still renders. uber is counted on its payout
   (38,105.71); yango holds a payout of 88.86 and is counted on its FARES, so
   its money is in accounted_fares and not in accounted_payouts — while its
   name, its 3 drivers and its statement days are all in the caption fields. */
const PROD_PAYOUTS = {
  payouts: 38194.57,
  /* What the platforms wired, across every channel that wired anything — the
     field the tile shows now. It used to show accounted_payouts, the payouts
     of the channels COUNTED on their payout, and once api/income_sql.js began
     preferring a channel's statement net that stopped being the payouts at
     all: on production it would have read AED 267 where it read AED 155,889,
     under a label promising the opposite. */
  reported_payouts: 38194.57,
  reported_payout_platforms: ['uber', 'yango'],
  /* Which channel's payout is NOT counted as income, and what it was counted
     on instead. The page used to infer this and got it wrong the moment two
     kinds of exclusion existed at once: it named uber's statement for money
     that was yango's fares. */
  uncounted_payouts: 88.86,
  uncounted_payout_platforms: ['yango'],
  uncounted_payout_bases: ['fares'],
  accounted_payouts: 38105.71,
  payout_days: 2,
  payout_drivers: 237,
  payout_platforms: ['uber', 'yango'],
  payout_coverage_pct: 100,
};
/* To the fils since the money ruling of 2026-09-23 — was Math.round(), 89. The
   fixture's own uncounted_payouts is 88.86, and that is what the page prints. */
const EXCLUDED = (PROD_PAYOUTS.payouts - PROD_PAYOUTS.accounted_payouts).toFixed(2);  // 88.86

/* ── the fixture server ─────────────────────────────────────────────────── */
const { app: mockApp } = await import('../mockapi.mjs');
const mockServer = mockApp.listen(0);
const mockPort = mockServer.address().port;

const kpisBody = async (query) => {
  const base = await (await fetch(`http://127.0.0.1:${mockPort}/api/kpis?${query}`)).json();
  return { ...base, ...PROD_PAYOUTS };
};

const shell = express();
shell.get('/api/unauthorized/summary', (_, res) => res.json(UNAUTH_SUMMARY));
shell.get('/api/sensor-health', (_, res) => res.json(SENSOR_BODY));
shell.get('/api/kpis', (req, res) => kpisBody(new URLSearchParams(req.query).toString())
  .then((b) => res.json(b)).catch((e) => res.status(500).json({ error: String(e) })));
shell.use(express.static('api/public'));
shell.use(mockApp);
const server = shell.listen(0);
const base = `http://127.0.0.1:${server.address().port}`;

const browser = await launchChromium();
/* reducedMotion: countUp() animates every tile from nought over ~620ms of
   animation frames, and tiles() below trusts two equal reads 300ms apart. Under
   the full suite's load frames stall, two reads of a figure on its way up can
   agree, and this file failed twice in the page phase reading "AED 18,579.75"
   for the AED 38,194.57 tile — passing alone on every rerun. With motion
   reduced, countUp() does not run and a tile holds its real value from the
   first frame. Nothing this file checks is about motion. */
const page = await browser.newPage({ viewport: { width: 1600, height: 1400 }, reducedMotion: 'reduce' });
const open = async (hash, ready) => {
  await page.goto(`${base}/?ui=desktop`, { waitUntil: 'domcontentloaded' });
  await page.evaluate(() => { try { localStorage.clear(); sessionStorage.clear(); } catch { /* private mode */ } });
  await page.goto(`${base}/?ui=desktop${hash}`, { waitUntil: 'domcontentloaded' });
  for (let i = 0; i < 40; i++) {
    if (await page.evaluate(ready)) break;
    await page.waitForTimeout(500);
  }
  await page.waitForTimeout(600);
};
/* The unauthorized page builds its tiles as raw innerHTML with the caption in
   `.d`; kpiRow() puts it in `.s`. Read both. */
const readTiles = () => page.evaluate(() => [...document.querySelectorAll('.kpi')].map((k) => ({
  label: k.querySelector('.l')?.textContent.trim() || '',
  value: k.querySelector('.n')?.textContent.replace(/\s+/g, ' ').trim() || '',
  sub: (k.querySelector('.s') || k.querySelector('.d'))?.textContent.replace(/\s+/g, ' ').trim() || '',
})));
/* countUp() animates every KPI figure from zero, so a tile read the moment its
   label exists reads a number on its way up. Read until two reads agree. */
const tiles = async () => {
  let prev = JSON.stringify(await readTiles());
  for (let i = 0; i < 30; i++) {
    await page.waitForTimeout(300);
    const now = JSON.stringify(await readTiles());
    if (now === prev) return JSON.parse(now);
    prev = now;
  }
  return JSON.parse(prev);
};

/* ── 1. #unauthorized says one thing about `partial`, and it is the dictionary's ──
   The page was rewritten on 2026-12-25 (Stage 4): the 71 stood in the headline
   AND in a tile, which is how they came to disagree. They are one line of the
   statement now, and the rule is the same: the words beside the 71 are the
   dictionary's (api/public/unauthorized_words.js VERDICT.partial), with the
   kilometres under them, and never "a booking covers part of it". */
console.log('\n#unauthorized describes its 71 partials the way the verdict dictionary does');
await open('#unauthorized', () => !!document.querySelector('[data-panel="un-statement"] table.stmt'));
const unTiles = await tiles();
const lines = await page.evaluate(() => [...document.querySelectorAll('[data-panel="un-statement"] table.stmt tr')].map((r) => r.textContent.replace(/\s+/g, ' ').trim()));
const partial = lines.filter((l) => /(^|\D)71(\D|$)/.test(l));
const wholePage = await page.evaluate(() => document.querySelector('#view').textContent.replace(/\s+/g, ' '));
check('the 71 partials are on the page once, as one line of the statement', partial.length === 1 && /^Less: Not judged: gap in tracker data/.test(partial[0]), JSON.stringify(lines));
check('nowhere are they called partial MATCHES', !/partial match/i.test(wholePage));
check('…nor does anything claim a booking covered part of the movement', !/booking covers some of the movement/i.test(wholePage));
check('the line gives the reason the dictionary and the reconciler both give', /tracker went quiet during the journey, so part of it was not seen/.test(partial[0] || ''), partial[0]);
check('…and says outright that they are not judged, rather than that a booking was compared', /Not judged/.test(partial[0] || '') && !/booking/i.test(partial[0] || ''), partial[0]);
check('it states their km, beside the 154 of the unauthorized trips', /2,227 km/.test(partial[0] || '') && unTiles.some((k) => k.value === '154 km'), JSON.stringify([partial, unTiles]));
check('no tile repeats them, so nothing can contradict the line', !unTiles.some((k) => /(^|\D)71(\D|$)/.test(`${k.value} ${k.sub}`)), JSON.stringify(unTiles));

/* ── 2. the sensor tile counts the fault it can see AND the one it cannot ── */
console.log('\n…and the seat-sensor tile names the dead sensors its own table is flagging');
const suspect = unTiles.find((k) => k.label === 'Seat sensor faults');
check('there is a seat-sensor tile', !!suspect, unTiles.map((k) => k.label).join(' | '));
check('it does not read 0 over a table of dead sensors', suspect?.value === String(DEAD_PADS), `${suspect?.value}: ${suspect?.sub}`);
check('the two faults are told apart: always "passenger", and never',
  new RegExp(`(^|\\D)0 sensors that say “passenger” almost always, ${DEAD_PADS} that never do`).test(suspect?.sub || ''), `sub "${suspect?.sub}"`);
check('…and it says where they are listed', /See Seat sensor health below/.test(suspect?.sub || ''), `sub "${suspect?.sub}"`);
const flaggedRows = await page.evaluate(() => [...document.querySelectorAll('[data-panel="un-health"] table tbody tr')]
  .filter((tr) => /never says “passenger”/i.test(tr.textContent)).length);
check('…and that count is the one the table below actually flags',
  flaggedRows === DEAD_PADS, `table flags ${flaggedRows}, tile says ${DEAD_PADS}`);

/* ── 3. #finance's payout tile ───────────────────────────────────────────── */
console.log('\n#finance no longer names two platforms over a figure holding one');
await open('#finance',
  () => [...document.querySelectorAll('.kpi .l')].some((l) => /Bank collection/.test(l.textContent)));
const finTiles = await tiles();
const payTile = finTiles.find((k) => k.label === 'Bank collection');
check('the tile is on the page', !!payTile, finTiles.map((k) => k.label).join(' | '));
/* THE DEFECT IS FIXED BY THE FIGURE NOW, NOT BY THE CAPTION.
   ─────────────────────────────────────────────────────────────────────────
   This block was written because the tile named two platforms over a figure
   holding one. The answer then was to caption the names as "statements held".
   The tile shows what the platforms WIRED now — which really is both of them —
   so naming both is simply correct, and the caption's job is the smaller one
   of saying how much of it is counted as income here. The rule the block
   defends is unchanged: every name and number in the caption must describe the
   figure above it. */
/* Since 2026-11-24 Bank collection adds the POS payments, which come into
   the bank (the operator): the AED 38,194.57 the platforms wired plus the
   AED 22,600 of POS payments in the mock's settlement mix, and its caption
   names both parts. */
check('the figure is what the platforms wired, across every channel that wired, plus the POS payments',
  // Was 'AED 38,195'; every money figure now carries its fils (ruling of 2026-09-23).
  payTile?.value === 'AED 60,794.57' && /plus AED 22,600\.00 of POS payments/.test(payTile?.sub || ''), `reads "${payTile?.value}" / "${payTile?.sub}"`);
check('…so naming both platforms over it is correct rather than misleading',
  /Uber, Yango/.test(payTile?.sub || ''), `sub "${payTile?.sub}"`);
check('…and the caption says what that figure is',
  /wired by/i.test(payTile?.sub || ''), `sub "${payTile?.sub}"`);
check(`…and names the AED ${EXCLUDED} of it that is not counted as income here`,
  new RegExp(`AED ${EXCLUDED}`).test(payTile?.sub || '')
  && /not counted as income here/i.test(payTile?.sub || ''), `sub "${payTile?.sub}"`);
check('…with the reason, so the exclusion reads as correct rather than missing',
  /counted on their fares/i.test(payTile?.sub || '')
  && /not counted twice/i.test(payTile?.sub || ''), `sub "${payTile?.sub}"`);

/* ── 4. an address that names nothing says so ────────────────────────────── */
console.log('\nan unrecognised address renders a not-found page, not Unit economics');
const headerOf = () => page.evaluate(() => ({
  title: document.querySelector('#viewTitle')?.textContent.trim() || '',
  sub: document.querySelector('#viewSub')?.textContent.trim() || '',
  body: (document.querySelector('#view')?.textContent || '').replace(/\s+/g, ' ').trim(),
  kpis: [...document.querySelectorAll('.kpi .l')].map((l) => l.textContent.trim()),
}));

await open('#zzznotarealpage', () => !!document.querySelector('#view')?.textContent.trim());
const lost = await headerOf();
check('the title is not "Unit economics"', lost.title !== 'Unit economics', `title "${lost.title}"`);
check('the title says the page was not found', /not found/i.test(lost.title), `title "${lost.title}"`);
check('the address itself is quoted back to the reader',
  lost.body.includes('#zzznotarealpage'), lost.body.slice(0, 300));
check('…and no unit-economics figure is rendered under it',
  !lost.kpis.some((l) => /Per earning vehicle-day|Idle vehicle-days/.test(l)),
  lost.kpis.join(' | '));

check('…and nothing attributes the empty page to feeds it never queried',
  !/Built from/.test(lost.body), lost.body.slice(0, 300));
const lostControls = await page.evaluate(() => ['#fRange', '#fPlatform', '#fFleet', '#fGrain']
  .filter((s) => document.querySelector(s) && document.querySelector(s).style.display !== 'none'));
check('…and no window or channel control offers to filter it',
  lostControls.length === 0, `still shown: ${lostControls.join(', ')}`);

await open('#hotels', () => !!document.querySelector('#view')?.textContent.trim());
const hotels = await headerOf();
check('#hotels is not silently answered by Unit economics either',
  /not found/i.test(hotels.title), `title "${hotels.title}"`);
check('…and it points at the page that does hold the hotel channel',
  /Hotels and companies/.test(hotels.body), hotels.body.slice(0, 300));

/* The address is quoted back into innerHTML, and a hash is reader-supplied. */
await open('#%3Cimg%20src=x%20onerror=window.__x=1%3E',
  () => !!document.querySelector('#view')?.textContent.trim());
check('an address carrying markup is escaped, not executed',
  await page.evaluate(() => window.__x === undefined
    && !document.querySelector('#view img')),
  await page.evaluate(() => document.querySelector('#view')?.innerHTML.slice(0, 200)));

/* The landing behaviour the reshuffle was for stays exactly as it was: an
   EMPTY address is not a mistyped one. */
await open('', () => [...document.querySelectorAll('.kpi .l')].length > 0);
const landing = await headerOf();
/* Pinned to the DESTINATION, not to its title. This line used to assert
   `landing.title === 'Unit economics'`, which made it a test about the wording
   of a page name — so renaming that page for the dispatchers who read it broke
   an assertion that was actually about routing. The property is: an empty
   address renders whatever app.js declares as LANDING, and is not treated as a
   mistyped one. */
const LANDING = (readFileSync(new URL('../api/public/app.js', import.meta.url), 'utf8')
  .match(/export const LANDING = '([a-z-]+)'/) || [])[1];
check('app.js names one landing destination', !!LANDING, String(LANDING));
await open(`#${LANDING}`, () => [...document.querySelectorAll('.kpi .l')].length > 0);
const named = await headerOf();
check('an empty address lands on the declared landing page, not the not-found one',
  landing.title === named.title && !/not found|unrecognised/i.test(landing.title),
  `empty "${landing.title}" vs #${LANDING} "${named.title}"`);

/* …and the controls the not-found state hides come back. Nothing else in the
   app sets #fGrain's display, so hiding it without setting it both ways would
   cost the reader that control on every page after one bad address. */
await page.evaluate(() => { location.hash = '#zzznotarealpage'; });
await page.waitForTimeout(1200);
await page.evaluate(() => { location.hash = '#overview'; });
await page.waitForTimeout(2500);
const backControls = await page.evaluate(() => ['#fRange', '#fPlatform', '#fFleet', '#fGrain']
  .filter((s) => document.querySelector(s)?.style.display === 'none'));
check('…and navigating on from a bad address restores every filter control',
  backControls.length === 0, `still hidden: ${backControls.join(', ')}`);

await browser.close();
server.close();
mockServer.close();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
