/* THE PUBLIC DRIVER API (api/public_api_routes.js, FIX-STATUS PUB).
   ───────────────────────────────────────────────────────────────
   Another site reads our drivers' name, photograph, money and rank from
   /api/public/v1/drivers, with no sign-in. Against a real schema (PGlite) and
   the real routes, what must hold:
     · only people with a completed booking in the last 60 days, never the
       hotel-only staff, never someone switched off;
     · last month and all time ranked by money, competition ranking (1,2,2,4),
       overall and inside each fleet;
     · today ranked by completed trips, then money so far today;
     · a figure that cannot be measured is null WITH its reason — a driver who
       did not drive last month is not AED 0 and not ranked last;
     · a cased name wins over an all-capitals one;
     · nothing internal leaves: no account id, plate or person_key in a public
       answer; the photo is addressed by the public id only;
     · the published keys are exactly the FIELDS list — the one place a new
       field is added;
     · CORS for browsers, GET only; the hide switch takes a person out of the
       list, the single read and the photo at once, and brings him back.
   Synthetic drivers only. */
import { PGlite } from '@electric-sql/pglite';
import { applySchema } from './schema.mjs';
import { mountAll } from './mount.mjs';
import { FIELDS, BASIS, publicId, rankRows } from '../api/public_api_routes.js';

let pass = 0; let fail = 0;
const check = (n, ok, x = '') => { ok ? (pass++, console.log(`  ✓ ${n}`)) : (fail++, console.log(`  ✗ ${n} ${x}`)); };
const j = (x) => JSON.stringify(x);

const pg = new PGlite();
await applySchema(pg);
const q = (t, p = []) => pg.query(t, p).then((r) => r.rows);
await q(`INSERT INTO fleet (id, name) VALUES ('ecosine','Ecosine'),('egari','Egari') ON CONFLICT DO NOTHING`);

const [D] = await q(`SELECT t::text AS today, (t - 1)::text AS yday,
    (date_trunc('month', t) - interval '1 month')::date::text AS lm_from,
    (date_trunc('month', t) - interval '1 month' + interval '9 days')::date::text AS lm_day,
    (date_trunc('month', t) - interval '2 month' + interval '9 days')::date::text AS older,
    (t - 90)::text AS long_ago, (t + 3)::text AS ahead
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

// A — Ecosine, a photograph, a cased name on Uber and an all-caps one on Bolt
await trip('uA', 'Amal Ahmed', { plate: 'PLATE-A1' }); await trip('bA', 'AMAL AHMED', { platform: 'bolt' });
const pA = await keyOf('uA');
await day('uA', pA, D.older, { money: 1000, src: 'statement' });
await day('uA', pA, D.lm_day, { money: 3000, src: 'statement' });
/* Today as production holds it: the week's statement spread over seven days
   (money_period_days = 7) on today AND on days still ahead — neither is money
   earned today. Today's money is the fares priced so far. */
await day('uA', pA, D.today, { completed: 5, money: 571.43, src: 'statement', fares: 200 });
await day('uA', pA, D.ahead, { completed: 0, money: 571.43, src: 'statement' });
// B — Ecosine, more money last month, same trips today but more money so far
await trip('uB', 'Bilal Khan'); const pB = await keyOf('uB');
await day('uB', pB, D.lm_day, { money: 5000, src: 'statement' });
await day('uB', pB, D.today, { completed: 5, money: 120, src: 'statement', fares: 300 });
// C and H — Egari, tied last month (fares basis); C no trip today
await trip('uC', 'Chen Li', { fleet: 'egari' }); const pC = await keyOf('uC');
await day('uC', pC, D.lm_day, { fleet: 'egari', money: 4000, src: 'fares' });
await day('uC', pC, D.yday, { fleet: 'egari', completed: 3, money: 90, src: 'fares' });
await trip('uH', 'Hana Tie', { fleet: 'egari' }); const pH = await keyOf('uH');
await day('uH', pH, D.lm_day, { fleet: 'egari', money: 4000, src: 'fares' });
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
         VALUES ('uber', 'uA', '\\x89504e47'::bytea, 'image/png', 4, 'abc123')`);

const app = await mountAll(pg);
const base = `http://127.0.0.1:${app.port}`;
const get = async (path, init) => { const r = await fetch(`${base}${path}`, init); const t = await r.text(); let body = null; try { body = JSON.parse(t); } catch { /* bytes */ } return { r, status: r.status, body, text: t }; };

console.log('\n1. who is listed');
let L = (await get('/api/public/v1/drivers')).body;
const by = () => Object.fromEntries(L.drivers.map((d) => [d.name, d]));
let B = by();
check('the five who drove in the last 60 days, not the hotel-only staff, not the driver gone 90 days',
  L.count === 5 && j(Object.keys(B).sort()) === j(['Amal Ahmed', 'Bilal Khan', 'Chen Li', 'Eli New', 'Hana Tie']), j(Object.keys(B)));
check('a cased name wins over the all-capitals spelling of the same person', !!B['Amal Ahmed'], j(Object.keys(B)));
check('the id is the opaque public id of the person, nothing else', B['Amal Ahmed'].id === publicId(pA) && /^d_[0-9a-f]{16}$/.test(B['Amal Ahmed'].id));

console.log('\n2. money and ranks');
const A = B['Amal Ahmed'];
check('last month: AED 3,000 on the statement basis', A.earned.last_month.aed === 3000 && A.earned.last_month.basis === BASIS.statement, j(A.earned.last_month));
check('all time stops at today: AED 4,571.43, the spread statement on a day still ahead not counted',
  A.earned.all_time.aed === 4571.43 && A.earned.all_time.since === D.older, j(A.earned.all_time));
check('today: the AED 200 of fares priced so far, not a seventh of the week\'s statement (571.43); 5 completed trips',
  A.earned.today.aed === 200 && A.earned.today.completed_trips === 5, j(A.earned.today));
check('last month overall 1,2,2,4 — a tie shares its place (Bilal 1, Chen 2, Hana 2, Amal 4)',
  B['Bilal Khan'].rank.last_month.overall === 1 && B['Chen Li'].rank.last_month.overall === 2
  && B['Hana Tie'].rank.last_month.overall === 2 && A.rank.last_month.overall === 4, j(L.drivers.map((d) => [d.name, d.rank.last_month])));
check('…and inside each fleet (Ecosine: Bilal 1, Amal 2; Egari: Chen 1, Hana 1)',
  B['Bilal Khan'].rank.last_month.fleet === 1 && A.rank.last_month.fleet === 2
  && B['Chen Li'].rank.last_month.fleet === 1 && B['Hana Tie'].rank.last_month.fleet === 1);
check('today ranks completed trips, money breaking the tie: Bilal 1, Amal 2, Eli 3; Eli first in Egari',
  B['Bilal Khan'].rank.today.overall === 1 && A.rank.today.overall === 2 && B['Eli New'].rank.today.overall === 3
  && B['Eli New'].rank.today.fleet === 1, j(L.drivers.map((d) => [d.name, d.rank.today])));
check('the ranked counts per window and fleet', j(L.ranked.last_month) === j({ overall: 4, ecosine: 2, egari: 2 })
  && L.ranked.today.overall === 3, j(L.ranked));
check('the list comes in last-month order, the unranked last', L.drivers.map((d) => d.name).join(',') === 'Bilal Khan,Chen Li,Hana Tie,Amal Ahmed,Eli New',
  L.drivers.map((d) => d.name).join(','));

console.log('\n3. absent, with the reason — never a zero');
const E = B['Eli New']; const C = B['Chen Li'];
check('no trip last month: aed null and the reason, not AED 0', E.earned.last_month.aed === null
  && E.earned.last_month.absent_reason === `no trip in ${LABEL}`, j(E.earned.last_month));
check('…and not ranked last month, with the reason', E.rank.last_month.overall === null && /not ranked/.test(E.rank.last_month.absent_reason), j(E.rank.last_month));
check('trips today not priced yet: aed null, the fare lag named, trips still counted',
  E.earned.today.aed === null && /not priced yet/.test(E.earned.today.absent_reason) && E.earned.today.completed_trips === 2, j(E.earned.today));
check('no trip today: not ranked today, with the reason', C.rank.today.overall === null && C.rank.today.absent_reason === 'no completed trip yet today, so not ranked', j(C.rank.today));
check('fares basis named where that is what the money is', C.earned.last_month.basis === BASIS.fares);
check('the windows say what today is ranked on, how fresh, and why money lags',
  L.windows.today.ranked_by.startsWith('completed trips') && L.windows.today.refresh === 'every 30 minutes'
  && L.windows.last_month.from === D.lm_from && L.windows.last_month.label === LABEL, j(L.windows));

console.log('\n4. nothing internal leaves');
const txt = JSON.stringify(L);
check('no account id, plate or person_key anywhere in the public answer',
  !['uA', 'bA', 'uB', 'PLATE-A1', pA, pB].some((s) => txt.includes(`"${s}"`)), 'leaked');
const FK = FIELDS.map(([k]) => k);
check('a driver\'s keys are exactly the FIELDS list (photo_absent_reason only when there is no photo)',
  j(Object.keys(A)) === j(FK.filter((k) => k !== 'photo_absent_reason')) && j(Object.keys(B['Bilal Khan'])) === j(FK.filter((k) => k !== 'photo_url' || true)),
  j([Object.keys(A), Object.keys(B['Bilal Khan'])]));
check('photo: a URL on the public id where we hold one; null with the reason where not',
  A.photo_url.endsWith(`/api/public/v1/drivers/${A.id}/photo`) && B['Bilal Khan'].photo_url === null
  && B['Bilal Khan'].photo_absent_reason === 'no photograph on file for this driver');
const ph = await get(`/api/public/v1/drivers/${A.id}/photo`);
check('the photo route serves the bytes with their type, nosniff and an ETag', ph.status === 200
  && ph.r.headers.get('content-type') === 'image/png' && ph.r.headers.get('x-content-type-options') === 'nosniff'
  && ph.r.headers.get('etag') === '"abc123"', `${ph.status} ${ph.r.headers.get('content-type')}`);
check('…and 404 for a driver with none', (await get(`/api/public/v1/drivers/${B['Bilal Khan'].id}/photo`)).status === 404);

console.log('\n5. one driver, CORS, read only');
const one = await get(`/api/public/v1/drivers/${A.id}`);
check('one driver by public id: the same fields', one.status === 200 && j(one.body.driver) === j(A), j(one.body).slice(0, 200));
check('an unknown id: 404 with the reasons it could be', (await get('/api/public/v1/drivers/d_0000000000000000')).status === 404);
check('CORS open to browsers on other sites', one.r.headers.get('access-control-allow-origin') === '*');
const pre = await get('/api/public/v1/drivers', { method: 'OPTIONS', headers: { Origin: 'https://example.com', 'Access-Control-Request-Method': 'GET' } });
check('a preflight is answered 204', pre.status === 204, pre.status);
check('GET only: a POST to the public prefix is refused', (await get('/api/public/v1/drivers', { method: 'POST' })).status === 405);

console.log('\n6. the hide switch');
process.env.ADMIN_TOKEN = 'test-admin-token';            // the gate as production would hold it once a token is set
const ADM = { 'x-admin-token': 'test-admin-token' };
const post = (body, h = ADM) => get('/api/public-api/hidden', { method: 'POST', headers: { 'content-type': 'application/json', ...h }, body: JSON.stringify(body) });
check('without the admin token a hide is refused', [401, 403].includes((await post({ id: 'x', hidden: true }, {})).status));
const hid = await post({ id: B['Hana Tie'].id, hidden: true, note: 'asked to be left out' });
check('hiding by public id', hid.status === 200 && hid.body.hidden === true, j(hid.body));
L = (await get('/api/public/v1/drivers')).body; B = by();
check('…takes her out of the list at once, and the ranks close up (Amal 3rd now)',
  !B['Hana Tie'] && L.count === 4 && B['Amal Ahmed'].rank.last_month.overall === 3, j(Object.keys(B)));
check('…and out of the single read', (await get(`/api/public/v1/drivers/${publicId(pH)}`)).status === 404);
const list = await get('/api/public-api/hidden', { headers: ADM });
check('the admin list names her', list.status === 200 && list.body.hidden.some((h) => h.id === publicId(pH)), j(list.body));
check('…and is not shown to an anonymous caller — who opted out is not public', (await get('/api/public-api/hidden')).status === 403);
await post({ id: publicId(pH), hidden: false });
L = (await get('/api/public/v1/drivers')).body; B = by();
check('unhiding by the same public id brings her back', !!B['Hana Tie'] && L.count === 5);
check('a body without hidden: true|false is refused', (await post({ id: A.id })).status === 400);

console.log('\n7. the ranking rule by itself');
const rr = rankRows([{ id: 1, fleet_id: 'x', v: 5 }, { id: 2, fleet_id: 'x', v: 5 }, { id: 3, fleet_id: 'y', v: 3 }, { id: 4, fleet_id: 'y', v: 0 }],
  (r) => (r.v > 0 ? [r.v] : null));
check('ties share, the next place skips, a zero is unranked', j([...rr.ranks.values()].map((x) => x.overall)) === j([1, 1, 3, null])
  && rr.counts.overall === 3 && rr.counts.y === 1, j([...rr.ranks.values()]));

await app.close?.();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
