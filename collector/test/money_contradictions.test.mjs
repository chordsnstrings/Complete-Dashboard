/* Three places a money page contradicted itself, and the arithmetic that says so.
   ─────────────────────────────────────────────────────────────────────────────
   Every figure quoted below was read off production
   (https://fleet-dashboard-wpeqb.ondigitalocean.app) at 2026-09-02T13:16Z and
   2026-09-02T13:18Z, during collector job 41's backfill — so the money moves,
   and each assertion here is against the SHAPE of the contradiction rather
   than against a frozen amount.

   1. #revenue counted the same bookings twice, in opposite directions.
      /api/revenue?days=365 put uber on basis `partial_payout` (a real net
      payout of AED 2,401,822.21 covering 209 of the 365 days uber worked) and
      fleetIncome() then counted uber's 232,832 bookings BOTH in the measured
      set (accounted_bookings) AND in darkRows (dark_bookings). The page
      printed, in one row of tiles:
        "Accounted for AED 2,533,853 across 234,499 of 234,499 bookings"
        "Bookings with no money value 232,832 — 99.3% of the window"
      of the identical rows. accounted_bookings + dark_bookings = 467,331 over
      a window of 234,499 bookings.

   2. The channel table's caption claimed "Reconciled on July 2026 these agree
      to 0.7% once the cash is accounted for" directly under the two columns it
      named. Those two columns are 14.2% apart:
      /api/revenue?from=2026-07-01&to=2026-07-31 gives uber statement_net
      382,915.61 + tips 4,219.36 + salik 0 − statement_cash 75,805.92 =
      311,329.05 expected against payouts 355,419.78 — AED 44,090.73 apart —
      and /api/reconcile's July row agrees to the fils (expected_payout
      311,329.05, bank_covered 355,419.78, delta 44,090.73, delta_pct 14.2).
      The 0.7% is the reconciliation against the OPERATOR'S OWN LEDGER
      (driver_statement_day source='ledger'), which this page never displays.

   3. #unit's "Idle vehicle-days" tile paired a day count with a cost that
      prices a fraction of it. /api/economics/assets?days=2 at 13:18Z:
      idle_vehicle_days 289, forgone_at_own_rate AED 2,056 — and that 2,056
      prices SEVEN of the 289 days. The other 282 belong to 141 vehicles in
      band `still` that have never earned and so have no daily rate of their
      own (api/economics_routes.js correctly leaves those null). Dividing the
      tile's two numbers gave AED 7.11 a day, three tiles below the same
      page's "Per earning vehicle-day AED 377".

   The UI half renders the real views. Section 1 is pure arithmetic and needs
   no browser; sections 2 and 3 serve api/public against fixtures whose totals
   are produced by the REAL fleetIncome(), so a regression in either layer
   fails here. */
import express from 'express';
import { fleetIncome } from '../api/income_sql.js';
import { launchChromium } from './browser.mjs';

let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? (pass++, console.log(`  ✓ ${n}`)) : (fail++, console.log(`  ✗ ${n} ${x}`)); };

/* ── 1. the split, in arithmetic ─────────────────────────────────────────── */
console.log('\na part-window payout is measured money, not dark money');

/* Production's four channels on the 365-day window, 2026-09-02T13:16Z. */
const platformRows = () => [
  { platform: 'uber', bookings: 232832, priced_bookings: 0, fares: null, km: 2778038,
    payouts: 2401822.21, cash: null, payout_days: 209, booking_days: 365,
    statement_net: 2279334.52, statement_gross: 3029666.13, statement_fees: 757475.85,
    statement_tips: 25057.87, statement_salik: 1837.65, statement_cash: 450325.88,
    statement_bank: null, statement_days: 206, statement_drivers: 234,
    tips: 25057.87, drivers: 207, vehicles: 137, payout_drivers: 234,
    collection_status: 'ok', collection_error: null },
  { platform: 'hotel', bookings: 1631, priced_bookings: 1616, fares: 130218.92, km: 19088,
    priced_km: 19032, payouts: null, cash: null, payout_days: 0, booking_days: 58,
    drivers: 37, vehicles: 38, collection_status: 'ok', collection_error: null },
  { platform: 'yango', bookings: 36, priced_bookings: 36, fares: 1812, km: 454,
    priced_km: 454, payouts: 17611.22, cash: 6411.52, payout_days: 115, booking_days: 14,
    drivers: 3, vehicles: 3, collection_status: 'error',
    collection_error: 'yango /api/reports-api/v1/orders/list refused: HTTP 403' },
  { platform: 'bolt', bookings: 0, priced_bookings: 0, fares: null, km: null,
    payouts: null, cash: null, payout_days: 0, booking_days: 0, drivers: 0, vehicles: 0,
    collection_status: 'partial',
    collection_error: 'BOLT_CLIENT_ID is not entitled to company_id 142868 — code=503' },
];

const rows365 = platformRows();
const t365 = fleetIncome(rows365, 365);
const uber = rows365.find((r) => r.platform === 'uber');
const totalBookings = rows365.reduce((a, r) => a + r.bookings, 0);

/* THE BASIS MOVED, THE RULE DID NOT.
   ─────────────────────────────────────────────────────────────────────────
   chooseBasis now prefers a channel's STATEMENT NET to its payout, because
   driver_payout_day.earnings is Uber's netOutstanding — the amount wired to
   the bank (src/sources/uber.js:1430) — and not what the work earned. So uber
   here is partial_statement, over the 206 of 365 days its statements cover,
   rather than partial_payout over the 209 its payouts cover. Both are
   part-window; the figure taken is the earnings one now.

   Everything this block was written to defend is unchanged and is still
   checked below: a part-window figure is measured money and not dark money,
   the two counts partition the window's bookings rather than both claiming
   them, and a channel we hold millions for is never called "no money value". */
check('the window puts uber on a part-window STATEMENT, not a part-window payout',
  uber.basis === 'partial_statement' && uber.statement_coverage_days === 206
  && uber.statement_coverage_base === 365,
  `basis=${uber.basis} ${uber.statement_coverage_days}/${uber.statement_coverage_base}`);
check('…and it is the earnings figure that is taken, not the bank one',
  uber.best === 2279334.52,
  `best=${uber.best} — 2,279,334.52 is the statement net, 2,401,822.21 the payout`);
check('…and still counts its AED 2.2m inside the accounted total',
  t365.accounted > 2200000 && t365.accounted_statements === 2279334.52,
  `accounted=${t365.accounted} statements=${t365.accounted_statements}`);
/* The bank side does not disappear when it stops being the basis — it moves
   to its own field, because twelve surfaces read it as "what reached the
   bank" and accounted_payouts now holds only the rows COUNTED on a payout. */
check('…while what actually reached the bank is still reported, under its own name',
  t365.reported_payouts === 2401822.21 + 17611.22
  && t365.reported_payout_platforms.join() === 'uber,yango',
  `reported_payouts=${t365.reported_payouts} from ${t365.reported_payout_platforms}`);
check('…and Yango is counted on what it paid, not on the fares under it',
  rows365.find((r) => r.platform === 'yango')?.basis === 'payout',
  String(rows365.find((r) => r.platform === 'yango')?.basis));
check('…so the fare half is the hotel channel alone, which takes no commission',
  t365.accounted_fares === 130218.92 && t365.accounted_fare_bookings === 1616,
  `${t365.accounted_fares} over ${t365.accounted_fare_bookings}`);

/* THE failing assertion: the two counts partition the window's bookings, they
   do not both claim it. Before the fix this read 467331 against 234499. */
check('accounted and dark bookings cannot both count the same rows',
  t365.accounted_bookings + t365.dark_bookings <= totalBookings,
  `accounted_bookings ${t365.accounted_bookings} + dark_bookings ${t365.dark_bookings} `
  + `= ${t365.accounted_bookings + t365.dark_bookings} over a window of ${totalBookings}`);
check('a channel we hold AED 2,401,822.21 for is not "no money value"',
  t365.dark_bookings === 0 && t365.dark_pct === 0,
  `dark_bookings=${t365.dark_bookings} dark_pct=${t365.dark_pct}`);
/* The safety net this whole section exists for, and the one thing the basis
   change nearly broke: the first version of it took the statement whenever one
   existed and reported no coverage at all, which turned uber's amber
   "part-window" into a green "accounted for" over a statement covering 206 of
   365 days. partial_statement rides with partial_payout in the under-covered
   set for exactly that reason. undercovered_payouts keeps its name and its
   meaning — payout rows only — and undercovered_income is the honest total
   across both kinds. */
check('…it is reported as under-covered instead, with its own count',
  t365.undercovered_bookings === 232832
  && t365.undercovered_income === 2279334.52
  && t365.undercovered_platforms.join() === 'uber',
  `undercovered_bookings=${t365.undercovered_bookings} `
  + `income=${t365.undercovered_income} platforms=${t365.undercovered_platforms}`);
check('…and the payout-only field is not quietly repurposed to say it',
  t365.undercovered_payouts == null,
  `undercovered_payouts=${t365.undercovered_payouts} — uber is not a payout row any more`);

/* And the other direction: money that really is absent still counts as dark.
   bolt with bookings and no figure of any kind, and a partial_fares channel. */
const absent = [
  { platform: 'bolt', bookings: 618, priced_bookings: 0, fares: null, payouts: null,
    payout_days: 0, booking_days: 31 },
  { platform: 'careem', bookings: 400, priced_bookings: 80, fares: 5100, payouts: null,
    payout_days: 0, booking_days: 31 },
];
const tAbsent = fleetIncome(absent, 31);
check('a channel with no figure at all is still dark',
  absent[0].basis === 'none' && tAbsent.dark_bookings >= 618, `dark=${tAbsent.dark_bookings}`);
/* 938, not 1018. A partial_fares channel contributes only the bookings
   NOTHING priced — 400 less the 80 that carry a fare — which is the rule the
   comment above dark_bookings had described all along while the code counted
   every booking on the channel. Measured on production over 365 days before
   the fix: the tile read "Bookings with no money value 27,463" in critical
   tone while 10,751 of those same Bolt bookings carried a fare the tile four
   places to its left was counting as income. */
check('…and so are the 320 of a partial channel’s 400 that nothing priced',
  absent[1].basis === 'partial_fares' && tAbsent.dark_bookings === 938
  && tAbsent.undercovered_bookings === 0,
  `dark=${tAbsent.dark_bookings} undercovered=${tAbsent.undercovered_bookings}`);
check('…and the 80 it DID price are not called money-less and income at once',
  tAbsent.dark_bookings === 618 + (400 - 80) && tAbsent.accounted_fares === 5100,
  `dark=${tAbsent.dark_bookings} fares=${tAbsent.accounted_fares}`);

/* The July window, where the same channel's report clears 80% coverage, takes
   the full basis and is neither dark nor under-covered. The split has to be a
   property of the COVERAGE, not of the channel — which is why the same row is
   partial over 365 days and whole over 31.

   It reads `statement` rather than `payout` now, for the reason at the top of
   chooseBasis: this row carries both, and the statement's 382,915.61 is what
   the work earned while the payout's 355,419.78 is what reached the bank after
   the drivers' cash came out of it. The 27,496 between them is that cash. */
const july = [{ platform: 'uber', bookings: 9655, priced_bookings: 0, fares: null,
  payouts: 355419.78, payout_days: 31, booking_days: 31,
  statement_net: 382915.61, statement_days: 31 }];
const tJuly = fleetIncome(july, 31);
check('a report that covers the window is neither dark nor under-covered',
  july[0].basis === 'statement' && tJuly.dark_bookings === 0 && tJuly.undercovered_bookings === 0,
  `basis=${july[0].basis} dark=${tJuly.dark_bookings} under=${tJuly.undercovered_bookings}`);
check('…and the coverage split is a property of the coverage, not the channel',
  uber.basis === 'partial_statement' && july[0].basis === 'statement',
  'the same channel is partial over 365 days and whole over 31');
/* A row with a payout and NO statement still takes the payout — the ordering
   prefers the statement, it does not require one. */
const noStmt = [{ platform: 'yango', bookings: 40, priced_bookings: 40, fares: 1800,
  payouts: 9000, payout_days: 31, booking_days: 31, statement_net: null }];
fleetIncome(noStmt, 31);
check('a channel that files no statement is unaffected by the new preference',
  noStmt[0].basis === 'payout' && noStmt[0].best === 9000, String(noStmt[0].basis));

/* ── the fixture server ──────────────────────────────────────────────────── */
/* Everything the shell needs comes from mockapi.mjs; the two routes under test
   are overridden with production's own shape. /api/revenue's `totals` is built
   by the real fleetIncome() rather than typed, so this half of the test cannot
   pass on a fixture the server would never send. */
const { app: mockApp } = await import('../mockapi.mjs');
const mockServer = mockApp.listen(0);
const mockPort = mockServer.address().port;

/* Production's four channels at days=300, every field as /api/revenue served
   them at 2026-09-05T18:51Z — the window where the payouts == null guard puts
   uber on a part-window payout while it prices 139,499 of the 147,780 bookings
   that could carry a fare, which is the pair of facts the caption below has to
   describe without contradicting either.

   Bolt's payout is the one field here that production does not serve: bolt
   reports no payout at all, and this row carries 0 instead, which is the shape
   the verifier reproduced against fleetIncome — a payout statement summing to
   exactly zero beside AED 519,818.70 of charged fares. Before it was answered
   those fares appeared in no field of the totals and in no sentence on this
   page. */
const platformRows300 = () => [
  { platform: 'uber', bookings: 165803, chargeable_bookings: 147780,
    uncharged_bookings: 18023, priced_bookings: 139499, fares: 8220967.15, km: 1990000,
    priced_km: 1700000, payouts: 2305171.07, cash: null, payout_days: 212,
    booking_days: 300, statement_net: 2299035.17, statement_gross: 3060000,
    statement_days: 206, statement_drivers: 234, drivers: 207, vehicles: 137,
    payout_drivers: 234, collection_status: 'ok', collection_error: null },
  { platform: 'bolt', bookings: 22180, chargeable_bookings: 8697, uncharged_bookings: 13483,
    priced_bookings: 8686, fares: 519818.7, km: 260000, priced_km: 105000,
    payouts: 0, cash: null, payout_days: 41, booking_days: 300, drivers: 40, vehicles: 40,
    collection_status: 'ok', collection_error: null },
  { platform: 'hotel', bookings: 1735, chargeable_bookings: 1735, uncharged_bookings: 0,
    priced_bookings: 1719, fares: 138458.92, km: 20400, priced_km: 20300, payouts: null,
    cash: null, payout_days: 0, booking_days: 61, drivers: 37, vehicles: 38,
    collection_status: 'ok', collection_error: null },
  { platform: 'yango', bookings: 36, chargeable_bookings: 36, uncharged_bookings: 0,
    priced_bookings: 36, fares: 1812, km: 454, priced_km: 454, payouts: 17744.5,
    cash: 6411.52, payout_days: 118, booking_days: 14, drivers: 3, vehicles: 3,
    collection_status: 'ok', collection_error: null },
];

const bodyFor = (rows, windowDays, window) => {
  const income = fleetIncome(rows, windowDays);
  for (const r of rows) {
    const paid = r.basis === 'payout' || r.basis === 'partial_payout';
    r.revenue_per_km = paid && r.payouts != null && r.km
      ? Math.round((r.payouts / r.km) * 100) / 100
      : (r.fares != null && r.priced_km ? Math.round((r.fares / r.priced_km) * 100) / 100 : null);
    r.per_km_basis = paid && r.payouts != null && r.km ? 'payout' : (r.fares != null && r.priced_km ? 'fares' : null);
    r.per_km_km = r.per_km_basis === 'payout' ? r.km : r.priced_km ?? null;
  }
  return {
    window,
    platforms: rows.sort((a, b) => b.bookings - a.bookings),
    window_days: windowDays,
    totals: {
      bookings: rows.reduce((a, r) => a + r.bookings, 0),
      priced_bookings: rows.reduce((a, r) => a + (r.priced_bookings || 0), 0),
      fares: rows.reduce((a, r) => a + (r.fares || 0), 0) || null,
      payouts: rows.reduce((a, r) => a + (r.payouts || 0), 0) || null,
      cash: rows.reduce((a, r) => a + (r.cash || 0), 0) || null,
      statement_net: rows.reduce((a, r) => a + (r.statement_net || 0), 0) || null,
      statement_cash: rows.reduce((a, r) => a + (r.statement_cash || 0), 0) || null,
      statement_bank: null,
      tips: rows.reduce((a, r) => a + (r.tips || 0), 0) || null,
      ...income,
    },
    components: [],
    /* null under the corrected rule: nothing in this window is money we do not
       hold. api/revenue_routes.js still builds this sentence with the old
       filter (partial_payout counted as dark) — reported, not editable here. */
    caveat: null,
    measured_platforms: income.accounted_platforms,
    silent_platforms: [],
  };
};
const revenueBody = () => bodyFor(platformRows(), 365, ['2025-09-03', '2026-09-02']);
const revenue300Body = () => bodyFor(platformRows300(), 300, ['2025-11-10', '2026-09-05']);

/* Production's idle-day split at ?days=2, 2026-09-02T13:18Z, laid over the
   mock's own asset rows so every other field the page reads stays intact:
   7 earning cars carrying one idle day each and priced, and 141 cars that have
   never earned carrying two idle days each and priced at nothing. */
const assetsBody = async () => {
  const base = await (await fetch(`http://127.0.0.1:${mockPort}/api/economics/assets?days=2`)).json();
  const tpl = base.rows.find((r) => r.band === 'earning');
  /* 294 × 5 + 293 × 2 = the AED 2,056 production priced those seven days at,
     and one idle day each at a rate of its own means the tile above reads
     AED 294 per earning vehicle-day — the number the old sub-line invited a
     reader to compare AED 7.11 against. */
  const earning = [294, 294, 294, 294, 294, 293, 293].map((v, i) => ({ ...tpl,
    plate: `E${String(i).padStart(5, '0')}`, band: 'earning',
    window_days: 2, idle_days: 1, days_moved: 1, days_earning: 1,
    money: v, payouts: v, fares: null, forgone_at_own_rate: v,
    aed_per_earning_day: v, aed_per_booking: null, aed_per_km: null }));
  const stillOne = base.rows.find((r) => r.band === 'still') || base.rows[base.rows.length - 1];
  const still = Array.from({ length: 141 }, (_, i) => ({ ...stillOne, band: 'still',
    plate: `S${String(i).padStart(5, '0')}`, window_days: 2, idle_days: 2, days_moved: 0,
    days_earning: 0, money: null, fares: null, payouts: null, bookings: 0, km: null,
    aed_per_earning_day: null, aed_per_km: null, aed_per_booking: null,
    forgone_at_own_rate: null, current_driver: null, current_driver_id: null }));
  const rows = [...earning, ...still];
  const sum = (f) => rows.reduce((a, r) => a + (Number(f(r)) || 0), 0);
  return { ...base, window_days: 2, rows,
    totals: { ...base.totals,
      vehicles: rows.length, earning: earning.length, moved_unpaid: 0, still: still.length,
      earning_vehicle_days: earning.length,
      idle_vehicle_days: sum((r) => r.idle_days),
      forgone_at_own_rate: sum((r) => r.forgone_at_own_rate) || null,
      idle_days_priced: rows.reduce((n, r) => n + (r.forgone_at_own_rate != null ? r.idle_days : 0), 0),
      money: sum((r) => r.money) || null,
      aed_per_earning_day: Math.round((sum((r) => r.money) / earning.length) * 100) / 100 } };
};

const shell = express();
/* The page sends from/to rather than a day count (api/public/data.js
   windowParams), so the fixture picks its window by the span it is asked for:
   the 365-day body for the double-count section above, the 300-day one for the
   caption section below. */
shell.get('/api/revenue', (req, res) => {
  const span = req.query.from && req.query.to
    ? Math.round((Date.parse(req.query.to) - Date.parse(req.query.from)) / 86400000) + 1
    : 365;
  res.json(span <= 330 ? revenue300Body() : revenueBody());
});
shell.get('/api/economics/assets', (_, res) => assetsBody().then((b) => res.json(b))
  .catch((e) => res.status(500).json({ error: String(e) })));
shell.use(express.static('api/public'));
shell.use(mockApp);
const server = shell.listen(0);
const base = `http://127.0.0.1:${server.address().port}`;

const browser = await launchChromium();
/* reducedMotion: countUp() animates every figure from zero, and a stalled
   animation frame under load held "0" long enough for two reads to agree — the
   idle tile failed on "0" against 289 during the 2026-09-28 full suite while a
   second browser suite ran, and passed alone. With reduced motion the figure
   is written once, final. */
const page = await browser.newPage({ viewport: { width: 1600, height: 1400 }, reducedMotion: 'reduce' });
const open = async (hash, ready) => {
  /* The Classic screen was removed (2026-12-25): this used to open
     ?skin=classic. Every browser draws Arkiv now, whose tiles carry the same
     labels, handles and sub-lines this file reads — except where ruling 7
     folds a tile into 00's verdict (see the 300-day block below). */
  await page.goto(`${base}/?ui=desktop`, { waitUntil: 'domcontentloaded' });
  await page.evaluate(() => { try { localStorage.clear(); sessionStorage.clear(); } catch { /* private mode */ } });
  await page.goto(`${base}/?ui=desktop${hash}`, { waitUntil: 'domcontentloaded' });
  for (let i = 0; i < 40; i++) {
    if (await page.evaluate(ready)) break;
    await page.waitForTimeout(500);
  }
  await page.waitForTimeout(600);
};
const readTiles = () => page.evaluate(() => [...document.querySelectorAll('.kpi')].map((k) => ({
  key: k.dataset.kpi || null,
  label: k.querySelector('.l')?.textContent.trim() || '',
  value: k.querySelector('.n')?.textContent.trim() || '',
  sub: k.querySelector('.s')?.textContent.trim() || '',
  tone: [...k.classList].find((c) => c.startsWith('t-')) || null,
})));
/* app.js countUp() animates every KPI figure from zero, so a tile read the
   moment its label exists reads a number on its way up — 212, then 240, then
   288 on three runs of an idle count that is 289. Read until two consecutive
   reads agree. */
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

/* ── 2. the two tiles, on the rendered page ──────────────────────────────── */
console.log('\n#revenue no longer prints the same bookings as accounted and as dark');
await open('#revenue?days=365',
  () => [...document.querySelectorAll('.kpi .l')].some((l) => /Accounted for/.test(l.textContent)));
const revTiles = await tiles();
const accTile = revTiles.find((k) => k.label === 'Accounted for');
const darkTile = revTiles.find((k) => k.label === 'Bookings with no money value');

check('both tiles are on the page', !!accTile && !!darkTile,
  revTiles.map((k) => k.label).join(' | '));
check('the dark tile no longer claims uber\'s 232,832 bookings',
  darkTile.value === '0', `reads "${darkTile.value}"`);
/* The sentence names the report the row was COUNTED on, which is the statement
   now. It had to change with the basis: written against the payout it read
   "232,832 more are covered by a report that reaches  — money we hold", a
   blank where the days should be, because the row carries no payout coverage
   to read once it is counted on its statement. The count and the list that
   explains it come from one filter now. */
check('…and says where those bookings actually went',
  /232,832 more are covered by a report that reaches Uber’s statement over 206 of the 365 days it worked/
    .test(darkTile.sub),
  `sub was "${darkTile.sub}"`);
check('…with no blank left where the coverage should be',
  !/reaches\s+—/.test(darkTile.sub), `sub was "${darkTile.sub}"`);
check('…and is amber rather than critical, because the money is held',
  darkTile.tone === 't-warn', `tone ${darkTile.tone}`);
check('the accounted tile no longer says "across 234,499 of 234,499 bookings"',
  !/across 234,499 of 234,499 bookings/.test(accTile.sub), `sub was "${accTile.sub}"`);
/* The denominator moves with the numerator. 1,616 and not 1,652: Yango's 36
   priced bookings are counted on Yango's payout now, so naming them under a
   fares figure they contribute nothing to would describe a different
   measurement from the one above them. */
/* Whole dirhams until the operator's money ruling of 2026-09-23 (every money
   figure to the fils); the fixture's own cents are what the page prints now. */
check('…it names the fare base and its own denominator',
  /AED 130,218\.92 in fares over 1,616 priced bookings/.test(accTile.sub), `sub was "${accTile.sub}"`);
/* Three halves now, and the largest of them is the statement. The payout half
   is Yango alone — the only channel left that is counted on what it wired
   rather than on what it reported earning. */
check('…and the statement base, which is where most of the money now is',
  // was 2,279,335 (fils ruling)
  /AED 2,279,334\.52 in statement net from Uber/.test(accTile.sub), `sub was "${accTile.sub}"`);
check('…and the payout base and ITS denominator, which is days',
  // was 17,611 (fils ruling)
  /AED 17,611\.22 in net payout over 14 of the 14 days Yango worked/.test(accTile.sub),
  `sub was "${accTile.sub}"`);
check('…and stays amber while 99.3% of the work sits on a part-window payout',
  accTile.tone === 't-warn', `tone ${accTile.tone}`);

/* ── the reconciliation claim ────────────────────────────────────────────── */
console.log('\n…and it claims only the reconciliation it can show');
const caps = await page.evaluate(() => [...document.querySelectorAll('p.cap')].map((p) => p.textContent));
const recon = caps.find((c) => /Three views of the same money/.test(c)) || '';
check('the caption is there', !!recon, caps.join('\n---\n').slice(0, 400));
check('it no longer claims a 0.7% agreement between two columns 29% apart',
  !/0\.7%/.test(recon), recon);
/* uber is the only channel with both sides: 2,279,334.52 + 25,057.87 + 1,837.65
   − 450,325.88 = 1,855,904.16 expected against 2,401,822.21 wired. */
/* Whole dirhams until the operator's money ruling of 2026-09-23 (every money
   figure to the fils); the fixture's own cents are what the page prints now. */
check('…it prints the gap these two columns actually leave',
  /AED 1,855,904\.16 expected against AED 2,401,822\.21 wired/.test(recon), recon);
check('…with the size of it, and which side is ahead',
  /AED 545,918\.05 apart \(29\.4%, the bank ahead\)/.test(recon), recon);
check('…and the two denominators, which are not the same days',
  /206 statement days and 209 payout days on Uber/.test(recon), recon);

/* ── 2b. the caption about the payout channels, against those channels' rows ──
   "<channels> carry no fare per booking and are accounted for by payout
   instead" was printed for every row on a payout basis, from the basis alone.
   The two are different facts. Measured on production 2026-09-05T18:51Z: yango
   is on basis payout at every window the page offers and prices 100% of its
   bookings in all of them, and uber joins the list at 300 and 365 days now
   that the payouts == null guard holds a real payout — pricing 94.4% and 94.9%
   of the bookings that could carry a fare. Nothing pinned the string, so
   nothing caught it.

   The assertions below compare the CLAIM to the FIGURES on the same rows: the
   percentages are computed from the fixture's own priced/chargeable counts, so
   a caption that states a number the row does not support fails here. */
console.log('\n…and the payout caption describes the same rows the table does');
await open('#revenue?days=300',
  () => [...document.querySelectorAll('.kpi .l')].some((l) => /Accounted for/.test(l.textContent))
    || !!document.querySelector('#view .rev-dropped'));
const tiles300 = await tiles();
const caps300 = await page.evaluate(() => [...document.querySelectorAll('p.cap')].map((c) => c.textContent.replace(/\s+/g, ' ').trim()));
const flip = caps300.find((c) => /accounted for by what the platform reports/.test(c)) || '';
/* Built from the fixture rows the same way api/income_sql.js coverage() builds
   them — priced over the bookings that COULD carry a fare — so this is the
   row's own figure and not a number typed twice. */
const rows300 = platformRows300();
const covOf = (p) => {
  const r = rows300.find((x) => x.platform === p);
  return `${(Math.round((r.priced_bookings / r.chargeable_bookings) * 1000) / 10).toFixed(1)}%`;
};

check('the caption is on the page', !!flip, caps300.join('\n---\n').slice(0, 400));
check('it no longer says the payout channels carry no fare per booking',
  !/carr(y|ies) no fare per booking/.test(flip), flip);
/* THE CHANNELS, AND WHICH FIGURE EACH IS COUNTED ON — two different figures
   now. api/income_sql.js prefers a channel's statement net to its payout, so
   this caption saying "by payout" over Uber would name the bank side of the
   money for a figure that is the earnings side. Uber is on its statement,
   Yango on its payout, and the sentence says so per channel. */
check('…it names which channels are not counted on their fares',
  /Uber and Yango are accounted for by what the platform reports rather than by the fares/
    .test(flip), flip);
check('…and which figure each of them is counted on',
  /Uber on its own statement of what the work earned and Yango on its net payout/.test(flip),
  flip);
check(`…and states Uber's fare coverage as Uber's own row reports it (${covOf('uber')})`,
  flip.includes(`Uber prices ${covOf('uber')} of the bookings that could carry a fare`), flip);
check(`…and Yango's (${covOf('yango')}), on the same window`,
  flip.includes(`Yango prices ${covOf('yango')} of the bookings that could carry a fare`), flip);
check('…and says outright that neither basis is the absence of a fare',
  /can be accounted on what the platform reports and still price its bookings/.test(flip), flip);
/* And that the three figures are one flow of money seen at three points, which
   is the whole reason only one of them may be counted. */
check('…and why only one of the three may be counted',
  /one flow of money seen at three points/.test(flip)
    && /only one of the three can be counted as income/.test(flip), flip);
/* The claim and the table cannot disagree: whatever the caption says about a
   channel's pricing, the row four columns to the left says the same. */
const priceCells = await page.evaluate(() => [...document.querySelectorAll('table tbody tr')]
  .map((tr) => tr.textContent.replace(/\s+/g, ' ').trim()));
const uberCell = priceCells.find((c) => /^Uber/.test(c)) || '';
const uberRow300 = rows300.find((r) => r.platform === 'uber');
check('…and the table row below it reports the same pricing, to its own rounding',
  uberCell.includes(uberRow300.priced_bookings.toLocaleString('en-US'))
  && uberCell.includes(`· ${Math.round(Number(covOf('uber').replace('%', '')))}%`),
  uberCell.slice(0, 160));

/* ── 2c. the fares beside a payout of exactly zero ───────────────────────────
   Bolt's row in this fixture holds a payout summing to exactly zero beside AED
   519,818.70 of charged fares. Before it was answered the row took basis
   partial_payout with best 0, which put it in the measured set and turned
   every total the function returns null — the fares appeared in no tile and no
   sentence. They are set aside now, and the tile says so. */
console.log('\n…and money beside a zero payout is set aside in words, not dropped');
const income300 = fleetIncome(platformRows300(), 300);
/* To the fils, as the page prints it since the money ruling of 2026-09-23 —
   this was Math.round() to the dirham. */
const aed = (v) => `AED ${Number(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
/* RULING 7 ON THE ARKIV PAGE. Over these 300 days no channel is dark or
   fare-less, so 00's verdict IS the accounted total, and the "Accounted for"
   tile that would print it a second time is folded into the verdict; its
   sub-line is kept in words under the band, as ".rev-dropped" — "Accounted
   for — <the sub-line>" (api/public/revenue.js). On the Classic page this
   file used to open, the tile was drawn. So the figure is read off the
   verdict and the sub-line off that caption when the tile is not drawn; what
   the three checks below assert about them is unchanged. */
const folded300 = await page.evaluate(() => ({
  fig: document.querySelector('#view .cband .vdct-fig b')?.textContent.trim() || null,
  cap: document.querySelector('#view .rev-dropped')?.textContent.replace(/\s+/g, ' ').trim() || '' }));
const accTile300 = tiles300.find((k) => k.label === 'Accounted for')
  || (folded300.cap.startsWith('Accounted for — ')
    ? { label: 'Accounted for', value: folded300.fig, sub: folded300.cap.slice('Accounted for — '.length) } : null);
const boltRow = rows300.find((r) => r.platform === 'bolt');
check('the accounted figure is the one fleetIncome computes, without those fares',
  accTile300?.value === aed(income300.accounted),
  `tile "${accTile300?.value}" vs ${aed(income300.accounted)}`);
check('…and the AED 519,819 of fares beside the zero payout is named, not missing',
  accTile300?.sub.includes(`${aed(boltRow.fares)} of fares on Bolt counted in neither half`),
  `sub "${accTile300?.sub}"`);
check('…with the reason, so it reads as excluded rather than as an error',
  /payout statement sums to exactly zero/.test(accTile300?.sub || '')
  && /neither was taken/.test(accTile300?.sub || ''), `sub "${accTile300?.sub}"`);
/* And it is not counted twice by being called dark as well: the bookings it
   carries are money we cannot settle, not money nothing reports. */
const darkTile300 = tiles300.find((k) => k.label === 'Bookings with no money value');
check('…and those 22,180 bookings are not also filed as having no money value',
  darkTile300?.value === '0', `reads "${darkTile300?.value}"`);

/* ── 3. the idle tile names the base its money was measured over ─────────── */
console.log('\n#unit pairs its idle days with the base the cost was measured over');
/* Both tiles by their HANDLE rather than their label. Pinned to the label,
   this block asserted that a tile called "Idle vehicle-days" exists — a
   sentence nobody in a yard says, and one the copy pass replaced with "Days a
   car sat idle". See kpiRow()'s `key` in api/public/ui.js. */
await open('#unit?days=2',
  () => !!document.querySelector('[data-kpi="unit-idle-days"]'));
const unitTiles = await tiles();
const idleTile = unitTiles.find((k) => k.key === 'unit-idle-days');
const perDay = unitTiles.find((k) => k.key === 'unit-aed-per-earning-day');
check('the tile is there and counts every idle day', idleTile?.value === '289',
  `value "${idleTile?.value}"`);
/* Two figures over two bases are two tiles (docs/MASTER-PLAN.md stage 2): the
   money no longer sits in the idle count's sub-line, where 2,056 beside 289
   read as AED 7 a day. Its own tile says the 7 days it was measured over. */
const forgone = unitTiles.find((k) => k.label === 'Revenue forgone');
check('…and carries no money of its own', !/AED/.test(idleTile.sub), `sub was "${idleTile.sub}"`);
check('Revenue forgone is its own tile, over the 7 days it was measured on',
  forgone?.value === 'AED 2,056.00' && /over 7 days of cars that earn/.test(forgone?.sub || ''), JSON.stringify(forgone));
check('…so neither can be read as AED 7 a day beside a AED 293.71 one', perDay?.value === 'AED 293.71', `per-day tile "${perDay?.value}"`);
const pageText = await page.evaluate(() => document.querySelector('#view').textContent.replace(/\s+/g, ' '));
check('…and the page says why the other 282 carry nothing', /The other 282 Idle Car-Days belong to cars that earned nothing here/.test(pageText), '');

console.log(`\n${pass} passed, ${fail} failed`);
await browser.close(); server.close(); mockServer.close();
process.exit(fail ? 1 : 0);
