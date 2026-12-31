/* THE PUBLIC DRIVER API (api/public_api_routes.js, FIX-STATUS PUB).
   ───────────────────────────────────────────────────────────────
   Another site reads our drivers' name, photograph, money and rank from
   /api/public/v1/drivers, with no sign-in. Against a real schema (PGlite) and
   the real routes, what must hold:
     · only people with a completed booking in the last 60 days, never the
       hotel-only staff;
     · last month and all time ranked by money, competition ranking (1,2,2,4),
       overall and inside each fleet; today by completed trips alone;
     · all time counts the running week's statement filed on days still ahead
       (earned, only misdated); today's money is fares priced, never a seventh
       of the week's statement;
     · a figure that cannot be measured is null WITH its reason; a measured 0
       is 0 and its rank reason says so; a month with days driven but no money
       on file says how short it is;
     · nothing internal leaves — no account id, plate or person_key — and a
       person whose trips carry no name has name null, never his account id;
     · the published keys are exactly the FIELDS list;
     · the photograph is found under any account of his, and served by public id;
     · CORS for browsers, GET only; the shared cache never holds these answers,
       whatever the letter case of the address.
   Synthetic drivers only. */
import './clock_midmonth.mjs';   // on the 1st, yesterday's trip is last month's: another test
import express from 'express';
import { PGlite } from '@electric-sql/pglite';
import { applySchema } from './schema.mjs';
import { mountAll } from './mount.mjs';
import { FIELDS, BASIS, publicId, rankRows, publicCors } from '../api/public_api_routes.js';
import { responseCache } from '../api/cache.js';

let pass = 0; let fail = 0;
const check = (n, ok, x = '') => { ok ? (pass++, console.log(`  ✓ ${n}`)) : (fail++, console.log(`  ✗ ${n} ${x}`)); };
const j = (x) => JSON.stringify(x);

const pg = new PGlite();
await applySchema(pg);
const q = (t, p = []) => pg.query(t, p).then((r) => r.rows);
await q(`INSERT INTO fleet (id, name) VALUES ('ecosine','Ecosine'),('egari','Egari') ON CONFLICT DO NOTHING`);

const [D] = await q(`SELECT t::text AS today, (t - 1)::text AS yday, (t + 3)::text AS ahead,
    (date_trunc('month', t) - interval '1 month')::date::text AS lm_from,
    (date_trunc('month', t) - interval '1 month' + interval '9 days')::date::text AS lm_day,
    (date_trunc('month', t) - interval '1 month' + interval '10 days')::date::text AS lm_day2,
    (date_trunc('month', t) - interval '2 month' + interval '9 days')::date::text AS older,
    (t - 90)::text AS long_ago
  FROM (SELECT (now() AT TIME ZONE 'Asia/Dubai')::date AS t) x`);
const LABEL = new Date(`${D.lm_from}T00:00:00Z`).toLocaleString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });

let n = 0;
const trip = (ext, name, { platform = 'uber', fleet = 'ecosine', day = D.yday, plate = 'L1' } = {}) => q(
  `INSERT INTO trip (platform, external_id, fleet_id, plate, driver_ext_id, driver_name, requested_at, status, price, distance_km)
   VALUES ($1, $2, $3, $4, $5, $6, $7::timestamptz, 'completed', 30, 10)`,
  [platform, `t${++n}`, fleet, plate, ext, name, `${day}T10:00:00+04:00`]);
const keyOf = async (ext) => (await q('SELECT person_key FROM trip WHERE driver_ext_id = $1 LIMIT 1', [ext]))[0].person_key;
const day = (ext, pk, d, { fleet = 'ecosine', completed = 1, money = null, src = 'none', platforms = ['uber'], fares = null } = {}) => q(
  `INSERT INTO driver_day (driver_ext_id, day, fleet_id, platforms, trips, completed, money, money_source, person_key, fares)
   VALUES ($1, $2::date, $3, $4, $5, $5, $6, $7, $8, $9)`,
  [ext, d, fleet, platforms, completed, money, src, pk, fares]);

// A — Ecosine, a photograph, a cased name on Uber and an all-caps one on Bolt.
// Today as production holds it: the running week's statement spread over its
// seven days, on today AND on a day still ahead; today's fares are 200.
await trip('uA', 'Amal Ahmed', { plate: 'PLATE-A1' }); await trip('bA', 'AMAL AHMED', { platform: 'bolt' });
const pA = await keyOf('uA');
await day('uA', pA, D.older, { money: 1000, src: 'statement' });
await day('uA', pA, D.lm_day, { money: 3000, src: 'statement' });
await day('uA', pA, D.today, { completed: 5, money: 571.43, src: 'statement', fares: 200 });
await day('uA', pA, D.ahead, { completed: 0, money: 571.43, src: 'statement' });
// …and his Bolt account drove the same day last month, with no money of its own on that row
await day('bA', pA, D.lm_day, { completed: 1, platforms: ['bolt'] });
// B — Ecosine, more money last month, the same trips as A today; his photo sits
// under an OLD account that drove long ago and appears in no recent trip
await trip('uB', 'Bilal Khan'); const pB = await keyOf('uB');
await day('uB', pB, D.lm_day, { money: 5000, src: 'statement' });
await day('uB', pB, D.today, { completed: 5, money: 120, src: 'statement', fares: 300 });
await day('uB-old', pB, D.long_ago, { money: 10, src: 'fares' });
// C and H — Egari, tied last month (fares basis); C no trip today
await trip('uC', 'Chen Li', { fleet: 'egari' }); const pC = await keyOf('uC');
await day('uC', pC, D.lm_day, { fleet: 'egari', money: 4000, src: 'fares' });
await day('uC', pC, D.yday, { fleet: 'egari', completed: 3, money: 90, src: 'fares' });
await trip('uH', 'Hana Tie', { fleet: 'egari' }); const pH = await keyOf('uH');
await day('uH', pH, D.lm_day, { fleet: 'egari', money: 4000, src: 'fares' });
// P — Egari, drove two days last month, money on file for one of them
await trip('uP', 'Pia Partial', { fleet: 'egari' }); const pP = await keyOf('uP');
await day('uP', pP, D.lm_day, { fleet: 'egari', money: 500, src: 'fares' });
await day('uP', pP, D.lm_day2, { fleet: 'egari', completed: 2 });
// Z — Egari, a measured AED 0 last month
await trip('uZ', 'Zed Zero', { fleet: 'egari' }); const pZ = await keyOf('uZ');
await day('uZ', pZ, D.lm_day, { fleet: 'egari', money: 0, src: 'statement' });
// N — Egari, trips with NO name: filed under his account id
await trip('acct-7f3e-nameless', null, { fleet: 'egari' });
const pN = 'acct-7f3e-nameless';     // the rollup files a nameless account under its own id (src/rollup.js PERSON fallback)
await day('acct-7f3e-nameless', pN, D.yday, { fleet: 'egari', completed: 2 });
// D — hotel channel only: the salaried hotel staff, never listed
await trip('hD', 'Dana Hotel', { platform: 'hotel' }); const pD = await keyOf('hD');
await day('hD', pD, D.yday, { completed: 4, money: 400, src: 'fares', platforms: ['hotel'] });
// E — Egari, new this month: nothing last month, trips today not priced yet
await trip('uE', 'Eli New', { fleet: 'egari' }); const pE = await keyOf('uE');
await day('uE', pE, D.today, { fleet: 'egari', completed: 2 });
// F — last drove 90 days ago: not listed
await trip('uF', 'Fay Gone', { day: D.long_ago }); const pF = await keyOf('uF');
await day('uF', pF, D.long_ago, { money: 9000, src: 'statement' });

await q(`INSERT INTO driver_photo (platform, driver_ext_id, bytes, content_type, byte_len, sha256)
         VALUES ('uber', 'uA', '\\x89504e47'::bytea, 'image/png', 4, 'abc123'),
                ('uber', 'uB-old', '\\x89504e47'::bytea, 'image/png', 4, 'def456')`);

const app = await mountAll(pg);
const base = `http://127.0.0.1:${app.port}`;
const get = async (path, init) => { const r = await fetch(`${base}${path}`, init); const t = await r.text(); let body = null; try { body = JSON.parse(t); } catch { /* bytes */ } return { r, status: r.status, body, text: t }; };

console.log('\n1. who is listed');
const L = (await get('/api/public/v1/drivers')).body;
const B = Object.fromEntries(L.drivers.map((d) => [d.name ?? '∅', d]));
check('the eight who drove in the last 60 days — not the hotel-only staff, not the driver gone 90 days',
  L.count === 8 && j(Object.keys(B).sort()) === j(['Amal Ahmed', 'Bilal Khan', 'Chen Li', 'Eli New', 'Hana Tie', 'Pia Partial', 'Zed Zero', '∅']), j(Object.keys(B)));
check('a cased name wins over the all-capitals spelling of the same person', !!B['Amal Ahmed'], j(Object.keys(B)));
check('the id is the opaque public id of the person, nothing else', B['Amal Ahmed'].id === publicId(pA) && /^d_[0-9a-f]{16}$/.test(B['Amal Ahmed'].id));
const N = B['∅'] || L.drivers.find((d) => d.id === publicId(pN)) || {};
check('a person whose trips carry no name: name null with the reason — never his account id',
  N.name === null && N.name_absent_reason === 'no name on file for this driver' && !j(L).includes('acct-7f3e-nameless'), j(N).slice(0, 160));

console.log('\n2. money and ranks');
const A = B['Amal Ahmed'];
check('last month: AED 3,000 on the statement basis', A.earned.last_month.aed === 3000 && A.earned.last_month.basis === BASIS.statement, j(A.earned.last_month));
check('all time counts the running week filed on a day still ahead: AED 5,142.86', A.earned.all_time.aed === 5142.86
  && A.earned.all_time.since === D.older, j(A.earned.all_time));
check('today: the AED 200 of fares priced so far, not a seventh of the week (571.43); 5 completed trips',
  A.earned.today.aed === 200 && A.earned.today.completed_trips === 5, j(A.earned.today));
check('last month overall 1,2,2,4,5 — a tie shares its place (Bilal 1, Chen 2, Hana 2, Amal 4, Pia 5)',
  B['Bilal Khan'].rank.last_month.overall === 1 && B['Chen Li'].rank.last_month.overall === 2
  && B['Hana Tie'].rank.last_month.overall === 2 && A.rank.last_month.overall === 4 && B['Pia Partial'].rank.last_month.overall === 5,
  j(L.drivers.map((d) => [d.name, d.rank.last_month])));
check('…and inside each fleet (Ecosine: Bilal 1, Amal 2; Egari: Chen 1, Hana 1, Pia 3)',
  B['Bilal Khan'].rank.last_month.fleet === 1 && A.rank.last_month.fleet === 2 && B['Chen Li'].rank.last_month.fleet === 1
  && B['Hana Tie'].rank.last_month.fleet === 1 && B['Pia Partial'].rank.last_month.fleet === 3);
check('today ranks completed trips alone: Amal and Bilal share 1st (5 each, whatever was priced), Eli 3rd; Eli first in Egari',
  A.rank.today.overall === 1 && B['Bilal Khan'].rank.today.overall === 1 && B['Eli New'].rank.today.overall === 3
  && B['Eli New'].rank.today.fleet === 1, j(L.drivers.map((d) => [d.name, d.rank.today])));
check('the ranked counts per window and fleet', j(L.ranked.last_month) === j({ overall: 5, ecosine: 2, egari: 3 })
  && L.ranked.today.overall === 3, j(L.ranked));

console.log('\n3. absent, partial and zero — each with its true reason');
const E = B['Eli New']; const C = B['Chen Li']; const Z = B['Zed Zero']; const P = B['Pia Partial'];
check('no trip last month: aed null and the reason, not AED 0', E.earned.last_month.aed === null
  && E.earned.last_month.absent_reason === `no trip in ${LABEL}`, j(E.earned.last_month));
check('…and not ranked last month, with that reason', E.rank.last_month.overall === null && E.rank.last_month.absent_reason === `no money in ${LABEL}, so not ranked`, j(E.rank.last_month));
check('a measured AED 0 is published as 0, and its rank reason says it was 0 — not "no money"',
  Z.earned.last_month.aed === 0 && Z.rank.last_month.absent_reason === `earned AED 0 in ${LABEL}; only positive earnings are ranked`, j([Z.earned.last_month, Z.rank.last_month]));
check('a day on two accounts is ONE day, and it has money if either account has (no partial_reason for Amal)',
  A.earned.last_month.aed === 3000 && A.earned.last_month.partial_reason === undefined, j(A.earned.last_month));
check('days driven with no money on file: the total says how short it is',
  P.earned.last_month.aed === 500 && P.earned.last_month.partial_reason === `1 of the 2 days he drove in ${LABEL} have no money on file yet, so this is short by those days`,
  j(P.earned.last_month));
check('trips today not priced yet: aed null, the fare lag named, trips still counted',
  E.earned.today.aed === null && /not priced yet/.test(E.earned.today.absent_reason) && E.earned.today.completed_trips === 2, j(E.earned.today));
check('no trip today: not ranked today, with the reason', C.rank.today.overall === null && C.rank.today.absent_reason === 'no completed trip yet today, so not ranked', j(C.rank.today));
check('fares basis named where that is what the money is', C.earned.last_month.basis === BASIS.fares);
check('the windows say what today is ranked on, how fresh, why money lags, and what fleet means',
  L.windows.today.ranked_by.startsWith('completed trips') && L.windows.today.refresh === 'every 30 minutes'
  && L.windows.last_month.from === D.lm_from && L.windows.last_month.label === LABEL && /latest trip/.test(L.windows.fleet), j(L.windows));

console.log('\n4. nothing internal leaves');
const txt = j(L);
check('no account id, plate or person_key anywhere in the public answer',
  !['uA', 'bA', 'uB', 'uB-old', 'PLATE-A1', pA, pB, pN].some((s) => txt.includes(`"${s}"`)), 'leaked');
const FK = FIELDS.map(([k]) => k);
check('a driver\'s keys are exactly the FIELDS list, the absent-reason keys only when their value is absent',
  j(Object.keys(A)) === j(FK.filter((k) => !k.endsWith('_absent_reason')))
  && j(Object.keys(N)) === j(FK.filter((k) => k !== 'name_absent_reason' || true).filter((k) => k !== 'photo_absent_reason' || !N.photo_url)),
  j([Object.keys(A), Object.keys(N)]));
check('photo: a URL on the public id where we hold one — found under an OLD account of his too',
  A.photo_url.endsWith(`/api/public/v1/drivers/${A.id}/photo`) && B['Bilal Khan'].photo_url?.endsWith(`/drivers/${B['Bilal Khan'].id}/photo`), j(B['Bilal Khan'].photo_url));
check('…null with the reason where we hold none', C.photo_url === null && C.photo_absent_reason === 'no photograph on file for this driver');
const ph = await get(`/api/public/v1/drivers/${A.id}/photo`);
check('the photo route serves the bytes with their type, nosniff and an ETag', ph.status === 200
  && ph.r.headers.get('content-type') === 'image/png' && ph.r.headers.get('x-content-type-options') === 'nosniff'
  && ph.r.headers.get('etag') === '"abc123"', `${ph.status} ${ph.r.headers.get('content-type')}`);
check('…and 404 for a driver with none', (await get(`/api/public/v1/drivers/${C.id}/photo`)).status === 404);

console.log('\n5. one driver, CORS, read only');
const one = await get(`/api/public/v1/drivers/${A.id}`);
check('one driver by public id: the same fields', one.status === 200 && j(one.body.driver) === j(A), j(one.body).slice(0, 200));
check('an unknown id: 404 with the reasons it could be', (await get('/api/public/v1/drivers/d_0000000000000000')).status === 404);
check('CORS open to browsers on other sites', one.r.headers.get('access-control-allow-origin') === '*');
const pre = await get('/api/public/v1/drivers', { method: 'OPTIONS', headers: { Origin: 'https://example.com', 'Access-Control-Request-Method': 'GET' } });
check('a preflight is answered 204', pre.status === 204, pre.status);
check('GET only: a POST to the public prefix is refused', (await get('/api/public/v1/drivers', { method: 'POST' })).status === 405);
{
  const mw = publicCors({ PUBLIC_API_ORIGINS: 'https://ours.example' });
  const run = (origin, method = 'GET') => {
    const h = {}; let status = 200; let nexted = false;
    const res = { set: (k, v) => { h[k.toLowerCase()] = v; }, vary: (v) => { h.vary = v; }, status: (s) => { status = s; return res; }, end: () => res, json: () => res };
    mw({ get: (k) => (k.toLowerCase() === 'origin' ? origin : undefined), method }, res, () => { nexted = true; });
    return { h, status, nexted };
  };
  const ok = run('https://ours.example'); const other = run('https://other.example');
  check('narrowed by PUBLIC_API_ORIGINS: the named site gets its origin back, another gets none',
    ok.h['access-control-allow-origin'] === 'https://ours.example' && !other.h['access-control-allow-origin'] && ok.nexted && other.nexted, j([ok.h, other.h]));
  check('…and Vary: Origin on both, so a shared cache cannot serve one site\'s answer to the other', ok.h.vary === 'Origin' && other.h.vary === 'Origin');
}

console.log('\n6. never in the shared cache, whatever the letter case');
{
  let hits = 0;
  const capp = express();
  const cache = responseCache({ pool: { query: (t, p) => pg.query(t, p) }, ttlMs: 0 });
  capp.use('/api', cache);
  capp.get('/api/public/v1/drivers', (_q, res) => { hits++; res.json({ hits }); });
  const srv = capp.listen(0); cache.setPort?.(srv.address().port);
  const cget = (p) => fetch(`http://127.0.0.1:${srv.address().port}${p}`).then((r) => r.json());
  await cget('/api/Public/V1/drivers'); const second = await cget('/api/Public/V1/drivers');
  check('an odd-cased address reaches the route every time — not served from the cache', second.hits === 2, j(second));
  srv.close();
}

console.log('\n7. the ranking rule by itself');
const rr = rankRows([{ id: 1, fleet_id: 'x', v: 5 }, { id: 2, fleet_id: 'x', v: 5 }, { id: 3, fleet_id: 'y', v: 3 }, { id: 4, fleet_id: 'y', v: 0 }],
  (r) => (r.v > 0 ? [r.v] : null));
check('ties share, the next place skips, a zero is unranked', j([...rr.ranks.values()].map((x) => x.overall)) === j([1, 1, 3, null])
  && rr.counts.overall === 3 && rr.counts.y === 1, j([...rr.ranks.values()]));

await app.close?.();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
