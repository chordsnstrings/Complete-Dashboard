/* AN UBER DAY WITH NO STATEMENT IS WORTH ITS FARES LESS UBER'S OWN FEE
   (FIX-STATUS UNS, 2026-12-18)
   ─────────────────────────────────────────────────────────────────────────
   The operator, 2026-12-18: "Uber days with no statement at all (Oct 2025 –
   Feb 2026): these are valued at gross fares, about 25% above net. Calculate
   real figures based on uber commission. We know that."

   Uber files no statement here before 9 February 2026, and every money
   surface took such a day at sum(price) — what the riders paid. Measured on
   production 2026-12-18: driver_day held October 2025 at 1,779,252.38 of
   'fares' money; /api/revenue counted Uber's October at basis 'fares', best
   1,705,647.78, "the GROSS the rider was charged", while Uber's own fee on
   those 29,153 trips, −426,567, sits on every one of them in
   raw.uber_payments.service_fee (Uber's payments report).

   One synthetic driver, shaped like that: two October 2025 days with no
   statement at all — three Uber trips at 100 with Uber's fee of −25 each,
   one Uber trip at 40 the payments report has not reached (no fee), and one
   Bolt trip at 50 on the same car. Uber's fares 340, its fees −75 on 3 of
   the 4 priced trips, so Uber is worth 265; Bolt stays at its 50 (the
   decision is about Uber). A second driver works a week Uber DID file
   (your_earnings 300 over 9–15 Feb 2026) with two trips at 100 and a fee of
   −25 each: his day must keep the statement's share, 300/7, and move
   nowhere.

   Each check was run with its fix reverted and seen to fail; the revert
   proofs are in FIX-STATUS UNS. Synthetic names, ids and amounts only. */
import { PGlite } from '@electric-sql/pglite';
import { applySchema } from './schema.mjs';
import { mountAll } from './mount.mjs';
import { refreshRollups } from '../src/rollup.js';
import { companyMonth } from '../src/monthly_report.js';
import { chooseBasis, faresMoney } from '../api/income_sql.js';
import { readFileSync } from 'node:fs';
import { fareMoneyWord, carFaresNetOfUberFee, inFaresWord } from '../api/public/ui.js';

let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? (pass++, console.log(`  ✓ ${n}`)) : (fail++, console.log(`  ✗ ${n} ${x}`)); };
const near = (a, b, tol = 0.02) => a != null && Math.abs(Number(a) - b) <= tol;
const j = JSON.stringify;

const db = new PGlite();
await applySchema(db);
const q = (t, p = []) => db.query(t, p).then((r) => r.rows);

const A = 'u-ns1', AB = 'b-ns1', NAME_A = 'Nostat Alpha';
const B = 'u-ns2', NAME_B = 'Nostat Beta';
const D1 = '2025-10-06', D2 = '2025-10-07';
let seq = 0;
const trip = (platform, id, name, day, price, { fee = null, plate = 'NS1', hour = 10 } = {}) => q(
  `INSERT INTO trip (platform, fleet_id, external_id, driver_ext_id, driver_name, plate, requested_at,
                     ended_at, status, distance_km, price, currency, payment_type, raw)
   VALUES ($1,'ecosine',$2,$3,$4,$5,$6::timestamptz,$6::timestamptz + interval '20 minutes',
           'completed',10,$7,'AED','cashless',$8::jsonb)`,
  [platform, `ns-t${++seq}`, id, name, plate, `${day}T${String(hour).padStart(2, '0')}:00:00+04:00`, price,
    j(fee == null ? {} : { uber_payments: { fare: price, service_fee: fee } })]);

/* The person register files A's two accounts under one person, as the
   money breakdown reads them. */
await q(`INSERT INTO driver (id, full_name) VALUES (901, $1)`, [NAME_A]);
await q(`INSERT INTO driver_platform_id (platform, external_id, driver_id, basis) VALUES
           ('uber', $1, 901, 'human:test'), ('bolt', $2, 901, 'human:test')`, [A, AB]);

/* Driver A — no statement anywhere. */
await trip('uber', A, NAME_A, D1, 100, { fee: -25, hour: 9 });
await trip('uber', A, NAME_A, D1, 100, { fee: -25, hour: 11 });
await trip('uber', A, NAME_A, D1, 40, { hour: 13 });          // not in the payments report yet
await trip('bolt', AB, NAME_A, D1, 50, { hour: 15 });
await trip('uber', A, NAME_A, D2, 100, { fee: -25, hour: 10 });

/* Driver B — a week Uber filed from its your_earnings root. */
const WK = ['2026-02-09', '2026-02-15'];
await q(`INSERT INTO driver_earnings_component (platform, driver_ext_id, period_start, period_end, category,
           amount, driver_name, fleet_id, parent) VALUES ('uber',$1,$2,$3,'your_earnings',300,$4,'ecosine',NULL)`,
[B, WK[0], WK[1], NAME_B]);
await trip('uber', B, NAME_B, '2026-02-10', 100, { fee: -25, plate: 'NS2', hour: 9 });
await trip('uber', B, NAME_B, '2026-02-10', 100, { fee: -25, plate: 'NS2', hour: 11 });

await refreshRollups({ db });

/* ── (a) driver_day — the record every person page sums ────────────────── */
console.log('(a) driver_day values a day with no Uber statement at fare + Uber\u2019s fee');
const dd = await q(`SELECT to_char(day, 'YYYY-MM-DD') d, round(sum(money)::numeric, 2)::float m,
                           round(sum(fares)::numeric, 2)::float f,
                           string_agg(DISTINCT money_source, ',') FILTER (WHERE money IS NOT NULL) s
                      FROM driver_day WHERE driver_ext_id = ANY($1) GROUP BY 1 ORDER BY 1`, [[A, AB]]);
const day = (d) => dd.find((r) => r.d === d) || {};
check('6 Oct: Uber 75 + 75 + 40 (no fee yet, at its price) + Bolt 50 = 240, not the gross 290',
  near(day(D1).m, 240), j(day(D1)));
check('7 Oct: 100 less Uber\u2019s fee of 25 = 75', near(day(D2).m, 75), j(day(D2)));
check('…money_source stays \u201cfares\u201d (no new value for a reader to learn)', day(D1).s === 'fares' && day(D2).s === 'fares', j(dd));
check('…and the fares column stays the gross the trips priced (290, 100)', near(day(D1).f, 290) && near(day(D2).f, 100), j(dd));
const [fb] = await q(`SELECT round(sum(money)::numeric, 2)::float m, round(sum(stmt_net)::numeric, 2)::float s
                        FROM driver_day WHERE driver_ext_id = $1 AND day = '2026-02-10'`, [B]);
check('a day Uber FILED keeps the statement\u2019s share (300/7 = 42.86), not its trips (150 or 200)',
  near(fb?.m, 42.86) && near(fb?.s, 42.86), j(fb));

/* ── (b) fleet money — the basis chooser and every route that calls it ─── */
console.log('(b) the fleet counts an Uber window with no statement at fares less Uber\u2019s fee');
const { get: raw } = await mountAll(db);
const get = async (p) => {
  const r = await raw(p);
  if (r.status !== 200 || !r.body) { fail++; console.log(`  ✗ ${p} answered ${r.status}: ${j(r.body || r.raw).slice(0, 300)}`); return {}; }
  return r.body;
};
const W = `from=${D1}&to=${D2}`;
const R = await get(`/api/revenue?${W}`);
const ru = (R.platforms || []).find((r) => r.platform === 'uber') || {};
const rb = (R.platforms || []).find((r) => r.platform === 'bolt') || {};
check('/api/revenue: Uber on basis fares, worth 340 − 75 = 265', ru.basis === 'fares' && near(ru.best, 265),
  j({ basis: ru.basis, best: ru.best }));
check('…its fares stay the gross the riders paid (340), the fee beside them (−75 on 3 trips)',
  near(ru.fares, 340) && near(ru.uber_fees, -75) && ru.uber_fee_bookings === 3, j({ f: ru.fares, u: ru.uber_fees, n: ru.uber_fee_bookings }));
check('…and the note names the basis and the trip the report has not reached',
  /LESS Uber’s own fee on each trip, from Uber’s payments report/.test(ru.basis_note || '')
    && /AED 75\.00 on 3 of the 4 priced trips/.test(ru.basis_note || '')
    && /the other 1 is not in that report yet and counts at its fare/.test(ru.basis_note || ''),
  ru.basis_note);
check('…no longer calls it the GROSS', !/GROSS/.test(ru.basis_note || ''), ru.basis_note);
check('Bolt is untouched: its 50, still named the gross', near(rb.best, 50) && /GROSS/.test(rb.basis_note || ''), j({ b: rb.best, n: rb.basis_note }));
check('accounted 315 = 265 + 50, and the fares half adds back to it', near(R.totals?.accounted, 315) && near(R.totals?.accounted_fares, 315),
  j({ a: R.totals?.accounted, f: R.totals?.accounted_fares }));
check('…while the gross fares total is still reported as what it is (390)', near(R.totals?.fares, 390), String(R.totals?.fares));

const K = await get(`/api/kpis?${W}`);
check('/api/kpis agrees with /api/revenue (315)', near(K.accounted, 315), String(K.accounted));

const FD = await get(`/api/finance/daily?${W}`);
const fdDays = FD.days || FD.rows || [];
const fd = (d) => fdDays.find((x) => x.d === d) || {};
check('/api/finance/daily: the bars are on the tile\u2019s basis (240 and 75), revenue still gross (290)',
  near(fd(D1).money, 240) && near(fd(D2).money, 75) && near(fd(D1).revenue, 290), j([fd(D1), fd(D2)]));

const T = await get('/api/trend/monthly');
const tm = (T.months || []).find((m) => (m.month || m.m) === '2025-10') || {};
check('/api/trend/monthly: October 2025 accounted 315 from rollup_month\u2019s fee column', near(tm.accounted, 315), j(tm).slice(0, 300));
const [rm] = await q(`SELECT uber_fees::float f, uber_fee_bookings n FROM rollup_month
                       WHERE month = '2025-10-01' AND platform = 'uber' AND fleet_id = '*'`);
check('…which the rollup carries: −75 on 3 trips', near(rm?.f, -75) && rm?.n === 3, j(rm));

const DY = await get(`/api/day?day=${D1}`);
check('/api/day for 6 Oct: 190 + 50 = 240', near(DY.headline?.accounted, 240), String(DY.headline?.accounted));

const cm = await companyMonth(q, '2025-10', null);
check('the monthly report: earned 315, Uber on "fares less its fee", not "fares (before commission)"',
  near(cm.earned, 315) && cm.earned_basis.uber === 'fares_net' && cm.earned_basis.bolt === 'fares', j([cm.earned, cm.earned_basis]));

const VD = await get(`/api/vehicles/directory?${W}`);
const vr = (Array.isArray(VD) ? VD : VD.rows || []).find((r) => r.plate === 'NS1') || {};
check('/api/vehicles/directory: the car\u2019s money counted on fares is 315, not 390', near(vr.revenue, 315), j({ revenue: vr.revenue }));
const EA = await get(`/api/economics/assets?${W}`);
const ea = (EA.by_platform || EA.platforms || []).find((r) => r.platform === 'uber') || {};
check('/api/economics/assets: Uber\u2019s channel money 265', near(ea.money, 265), j(ea).slice(0, 200));

/* The fleet-wide per-car ledgers read the fee only on days Uber filed no
   statement for at all (api/income_sql.js unfiledUberDaysSql): on driver B's
   filed day his car's Uber channel has no payout and stays on its fares, and
   the row says why the fee is not taken there rather than claiming the
   payments report has not reached the trips. */
const EF = await get('/api/economics/assets?from=2026-02-10&to=2026-02-10');
const efu = (EF.by_platform || []).find((r) => r.platform === 'uber') || {};
check('a car\u2019s Uber trips on a day Uber FILED stay at their fares (200), named as on a filed day',
  near(efu.money, 200) && /2 priced trips are on days Uber filed a statement for/.test(efu.basis_note || '')
    && !/not in that report yet/.test(efu.basis_note || ''), j({ m: efu.money, n: efu.basis_note }));
/* The car's own page reads the fee on the same days as the directory row it
   opens from (review of UNS): it read it over every trip of the window and
   put the filed-day car at 150 beside the directory's 200. */
const VK1 = await get(`/api/vehicle/kpis?plate=NS1&${W}`);
check('/api/vehicle/kpis on the unfiled days: the car\u2019s money is 315, as its directory row',
  near(VK1.accounted, 315) && near(VK1.accounted, vr.revenue), j({ page: VK1.accounted, dir: vr.revenue }));
const VDF = await get('/api/vehicles/directory?from=2026-02-10&to=2026-02-10');
const vrf = (Array.isArray(VDF) ? VDF : VDF.rows || []).find((r) => r.plate === 'NS2') || {};
const VKF = await get('/api/vehicle/kpis?plate=NS2&from=2026-02-10&to=2026-02-10');
check('…and on a day Uber FILED it agrees with its directory row (200), not 150',
  near(vrf.revenue, 200) && near(VKF.accounted, 200), j({ page: VKF.accounted, dir: vrf.revenue }));
/* The words the pages put on those figures (review of UNS). Four places
   named a fare-basis figure from its basis alone — "gross fare", "a rider's
   charge, not what the fleet kept", "a rider's fare before commission" —
   over an Uber figure that is now the fares less Uber's fee. */
check('the pages\u2019 word for Uber\u2019s fares-basis money is "fares less Uber\u2019s fee", Bolt\u2019s still "gross fare"',
  fareMoneyWord(ru) === 'fares less Uber\u2019s fee' && fareMoneyWord(ea) === 'fares less Uber\u2019s fee'
    && fareMoneyWord(rb) === 'gross fare', j([fareMoneyWord(ru), fareMoneyWord(ea), fareMoneyWord(rb)]));
check('a directory row carries the fee taken off its Fares (\u221275 on the unfiled days, none on the filed day)',
  near(vr.fares_uber_fee, -75) && vrf.fares_uber_fee === null
    && carFaresNetOfUberFee([vr]) && !carFaresNetOfUberFee([vrf]), j([vr.fares_uber_fee, vrf.fares_uber_fee]));
const src = (f) => readFileSync(new URL(`../api/public/${f}`, import.meta.url), 'utf8');
const revSrc = src('revenue.js'); const ecoSrc = src('economics.js'); const vehSrc = src('vehicles.js');
/* Revenue by platform left the two bases on 2026-12-25: Net Revenue on every
   platform, so its figure per km is Net Revenue too and needs no such word. */
check('the Revenue page\u2019s figure per km is Net Revenue per booked km, with no second basis to name',
  /NET_REVENUE\} per booked km/.test(revSrc) && !/fareMoneyWord|revenue_per_km|per_km_basis|gross fare/.test(revSrc));
/* Revenue per car and driver has one basis on every platform since 2026-12-25
   (net=1, api/net_ledgers.js), so it has no basis to put a word on. */
check('Revenue per car and driver reads Net Revenue on every platform, and names no other basis',
  /const NET = \{ net: 1 \}/.test(ecoSrc) && !/fareMoneyWord|partial_fares|gross fare|net payout/.test(ecoSrc));
/* The Vehicles page had the same two bases, and a sentence for each. It reads
   Net Revenue from the split on every platform now (api/net_split.js). */
check('the Vehicles page reads Net Revenue per car from the split, and names no other basis',
  /qAll\('\/api\/money\/split\/cars'\)/.test(vehSrc) && !/fares_uber_fee|carFaresNetOfUberFee|before commission|\.payout\b/.test(vehSrc));
/* The fares half of every Money in / Net earnings / Accounted tile says
   "in fares" beside accounted_fares; its Uber part is not gross any more, so
   the fleet income carries the fee inside it and the tiles say so. */
const RF = await get('/api/revenue?from=2026-02-10&to=2026-02-10');
check('fleetIncome names Uber\u2019s fee inside accounted_fares (\u221275) on every money route, none on a filed day',
  near(R.totals?.accounted_fares_uber_fee, -75) && near(K.accounted_fares_uber_fee, -75)
    && near(FD.totals?.accounted_fares_uber_fee, -75) && near(DY.headline?.accounted_fares_uber_fee, -50)
    && near(VK1.accounted_fares_uber_fee, -75)
    && VKF.accounted_fares_uber_fee == null && RF.totals?.accounted_fares_uber_fee == null,
  j([R.totals?.accounted_fares_uber_fee, K.accounted_fares_uber_fee, FD.totals?.accounted_fares_uber_fee,
    DY.headline?.accounted_fares_uber_fee, VK1.accounted_fares_uber_fee, VKF.accounted_fares_uber_fee,
    RF.totals?.accounted_fares_uber_fee]));
check('\u2026and the tiles\u2019 words follow it: "in fares (Uber\u2019s less Uber\u2019s own fee)" there, "in fares" on the filed day',
  inFaresWord(K) === 'in fares (Uber\u2019s less Uber\u2019s own fee)' && inFaresWord(VKF) === 'in fares',
  j([inFaresWord(K), inFaresWord(VKF)]));
const carSrc = src('vehicle.js'); const appSrc = src('app.js'); const daySrc = src('day.js'); const mSrc = src('m/screens.js');
const bare = /\$\{money\(n?\(?[a-z]\.accounted_fares\)?\)\} in fares/;
check('every Net earnings / Accounted sub-line takes the word from inFaresWord, none says a bare "in fares"',
  /* app.js left the list at REV1: Fleet activity's money tile is Net Revenue
     from the Income Statement and no longer captions the mixed-basis halves —
     but it still may not print a bare "in fares". */
  [daySrc, carSrc, mSrc].every((x) => /inFaresWord\([a-z]\)/.test(x) && !bare.test(x)) && !bare.test(appSrc) && !bare.test(revSrc)
    && /* one car page since the Classic twin went, 2026-12-25 */ (carSrc.match(/\$\{inFaresWord\(k\)\}/g) || []).length === 1
    && /is metered fares from \$\{andList\(onFares\)\}`\s*\n(\s*\/\*[^]*?\*\/\s*\n)?\s*\+ \(t\.accounted_fares_uber_fee != null/.test(appSrc)
    && (carSrc.match(/k\.accounted_fares_uber_fee != null \? 'Uber\\u2019s less/g) || []).length === 1
    && /sub: k\.accounted_fares_uber_fee != null/.test(appSrc));
const [rw] = await q(`SELECT uber_fees::float f, uber_fee_bookings n FROM rollup_week
                       WHERE week = '2025-10-06' AND platform = 'uber' AND fleet_id = '*'`);
check('the week grain sums the day grain\u2019s fee (−75 on 3 trips)', near(rw?.f, -75) && rw?.n === 3, j(rw));
const [rbolt] = await q(`SELECT uber_fees, uber_fee_bookings FROM rollup_day
                       WHERE day = '2025-10-06' AND platform = 'bolt' AND fleet_id = '*'`);
check('…and no other channel\u2019s rollup row carries a fee', rbolt && rbolt.uber_fees == null && rbolt.uber_fee_bookings == null, j(rbolt));

/* ── (c) person money ──────────────────────────────────────────────────── */
console.log('(c) a person\u2019s money agrees with driver_day');
const DK = await get(`/api/driver/kpis?id=${A}&${W}`);
check('the driver\u2019s Money in tile: Uber 265 + Bolt 50 = 315, never the gross 390',
  near(DK.accounted, 315) && near(DK.accounted_fares, 315), j({ a: DK.accounted, f: DK.accounted_fares }));
const [ddA] = await q(`SELECT round(sum(money)::numeric, 2)::float m FROM driver_day WHERE driver_ext_id = ANY($1)`, [[A, AB]]);
check('…which is driver_day\u2019s own figure for the same days', near(DK.accounted, ddA.m), j([DK.accounted, ddA.m]));
const ED = await get(`/api/economics/drivers?${W}`);
const er = (ED.rows || []).find((r) => (r.ids || [r.driver_ext_id]).includes(A)) || {};
check('the people ledger: 315', near(er.money, 315), j({ m: er.money }));
/* Economics says whose fares are not gross: its rows and totals carry
   Uber's fee inside `fares`, which the page's "in fares" reads (UNS
   follow-up, 2026-12-18). */
check('/api/economics/assets and /drivers: the totals carry Uber\u2019s fee inside fares (\u221275)',
  near(EA.totals?.fares_uber_fee, -75) && near(ED.totals?.fares_uber_fee, -75),
  j({ a: EA.totals?.fares_uber_fee, d: ED.totals?.fares_uber_fee }));
/* EBD-OPEN (2026-12-18): Where the money went takes those days INTO its Uber
   part, on the tile's basis, so the two agree and no sentence has to explain
   a gap. */
const MB = await get(`/api/driver/money-breakdown?person=901&${W}`);
const mbU = (MB.total?.parts || []).find((p) => p.platform === 'uber') || {};
check('Where the money went: Uber is 265, its days with no statement valued at fares less Uber\u2019s fee, and it agrees with the tile (315)',
  near(mbU.earned, 265) && /from the trips, each fare less Uber's own fee on it from its payments report \(1 trip not in that report yet at its fare\)/.test(mbU.basis || '')
    && near(MB.total?.tile_net_earnings, 315) && near(MB.total?.difference, 0) && !/Uber day/.test(MB.total?.why_different || ''),
  j({ mbU, t: MB.total?.tile_net_earnings, d: MB.total?.difference, w: MB.total?.why_different }));

/* ── (d) the pure rule ─────────────────────────────────────────────────── */
console.log('(d) the rule itself');
const row = (o) => chooseBasis({ bookings: 10, priced_bookings: 10, chargeable_bookings: 10, booking_days: 1,
  payouts: null, payout_days: 0, ...o }, 1);
check('an Uber row with no fee on file keeps its fares and says the report has not reached them',
  row({ platform: 'uber', fares: 1000, uber_fees: null, uber_fee_bookings: 0 }).best === 1000
    && /none of these trips is in Uber’s payments report yet/.test(row({ platform: 'uber', fares: 1000, uber_fees: null, uber_fee_bookings: 0 }).basis_note));
check('a row from a source that never measured the fee (NULL count) keeps the old wording',
  /GROSS the rider was charged/.test(row({ platform: 'uber', fares: 1000 }).basis_note));
check('Bolt carrying a fee field is still not netted (the decision is Uber\u2019s)',
  faresMoney({ platform: 'bolt', fares: 100, uber_fees: -25 }) === 100);
check('a statement still wins over the fee (a filed window is not revalued)',
  row({ platform: 'uber', fares: 1000, uber_fees: -250, uber_fee_bookings: 10, statement_net: 700, statement_days: 1 }).best === 700);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
