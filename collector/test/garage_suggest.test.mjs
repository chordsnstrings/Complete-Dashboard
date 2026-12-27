/* WHAT THE GARAGE ASKS, and when it stops asking.
   ─────────────────────────────────────────────────────────────────────────
   Over the real schema and the real routes; every car, VIN, name, place and
   Tesla row is made up. One car stands for each question, and for each a car
   beside it that must NOT raise one: the reading a day old, the tyre only a
   little low, the car passing the garage, the Tesla visit already entered.

   Then the rule the page lives by: an answered question stays answered, the
   same facts read again ask nothing new, and a new fact asks again.

   REVERSIONS (each run on 2026-12-25, each failed as named, then put back):
     garage_suggest.js, `fresh &&` out of the tyre line → a reading 30 hours
       old raises a tyre warning;
     garage_suggest.js, the tyre key made from t.read_at instead of the start
       of the run → the next reading asks the answered question again;
     garage_sql.js, garageStandingSql `* 1.5` out → a position that wandered
       over the edge moves the arrival, and the answered question is back;
     garage_suggest.js, the in_at/back_at overlap out of TESLA_VISITS_SQL → the
       stay already entered by hand is offered again;
     garage_suggest.js, `AND v.voided_at IS NULL` out of ANSWERED_SQL → a visit
       voided as a mistake leaves its question answered.
     garage_suggest.js, `${s.garage_id}:` back in the at_garage key → the key
       says which garage to a reader who may not see where a car is. */
import { PGlite } from '@electric-sql/pglite';
import { applySchema } from './schema.mjs';
import { mountAll } from './mount.mjs';
import { teslaWorkType, readKey } from '../api/garage_suggest.js';

let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? (pass++, console.log(`  ✓ ${n}`)) : (fail++, console.log(`  ✗ ${n} ${typeof x === 'string' ? x : JSON.stringify(x)}`)); };
const pg = new PGlite();
await applySchema(pg);
const q = (t, p) => pg.query(t, p).then((r) => r.rows);
const today = new Date(Date.now() + 4 * 3600e3).toISOString().slice(0, 10);
const day = (ago) => new Date(Date.parse(`${today}T00:00:00Z`) - ago * 864e5).toISOString().slice(0, 10);
const at = (ago, hm = '10:00') => new Date(`${day(ago)}T${hm}:00+04:00`).toISOString();
const hoursAgo = (h) => new Date(Date.now() - h * 3600e3).toISOString();

const PLATES = ['S20001', 'S20002', 'S20003', 'S20004', 'S20005', 'S20006', 'S20007', 'S20008', 'S20009', 'S20010', 'S20011', 'S20012'];
const vin = (p) => `MADEUPVIN00${p}`;
for (const p of PLATES) await q(`INSERT INTO vehicle (plate, fleet_id, make, model, year, vin) VALUES ($1,'ecosine','Make','Model',2023,$2)`, [p, vin(p)]);
let k = 0;
const trip = (plate, when, status = 'completed') => q(`INSERT INTO trip (platform, external_id, fleet_id, plate, driver_ext_id, driver_name, requested_at, status, distance_km)
  VALUES ('uber',$1,'ecosine',$2,'u1','Driver One',$3,$4,8)`, [`x${k += 1}`, plate, when, status]);
for (const p of PLATES) if (p !== 'S20009') await trip(p, at(1));           // all working but one, so each question stands alone
await trip('S20009', at(5));
const tesla = (p, o = {}) => q(`INSERT INTO tesla_vehicle (vin, state, in_service, in_service_since) VALUES ($1,'online',$2,$3)`, [vin(p), o.in ?? false, o.since ?? null]);
const reading = (p, when, warn = {}) => q(`INSERT INTO tesla_reading (vin, read_at, battery_level, tyre_fl_bar, tyre_fr_bar, tyre_rl_bar, tyre_rr_bar, tyre_fl_warn, tyre_rr_warn)
  VALUES ($1,$2,60,1.9,2.9,2.9,2.9,$3,$4)`, [vin(p), when, warn.fl ?? null, warn.rr ?? null]);
const alert = (p, name, when, text, aud) => q(`INSERT INTO tesla_alert (vin, name, at, text, audiences) VALUES ($1,$2,$3,$4,$5)`, [vin(p), name, when, text, aud]);
const fix = (plate, when, lat, lng) => q(`INSERT INTO telemetry_snapshot (source, fleet_id, plate, captured_at, lat, lng, speed) VALUES ('fms','ecosine',$1,$2,$3,$4,0)`, [plate, when, lat, lng]);

const m = await mountAll(pg);
const post = async (path, body) => { const r = await fetch(`http://127.0.0.1:${m.port}/api/garage/${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ by: 'haseeb', ...body }) }); return { status: r.status, body: await r.json() }; };
const ask = async () => (await m.get('/api/garage/off-road')).body.suggestions;
const of = (list, kind, plate) => list.filter((s) => s.kind === kind && (!plate || s.plate === plate));

const G = (await post('garage', { name: 'Garage A', kind: 'general', places: [{ label: 'Gate', lat: 25.2, lng: 55.3, radius_m: 200 }] })).body.id;
const T = (await post('garage', { name: 'Tesla made-up centre', kind: 'authorised' })).body.id;
await tesla('S20001', { in: true, since: at(2) });
await tesla('S20002'); await reading('S20002', hoursAgo(9)); await reading('S20002', hoursAgo(5), { fl: 'hard' }); await reading('S20002', hoursAgo(2), { fl: 'hard' });
await tesla('S20003'); await reading('S20003', hoursAgo(30), { fl: 'hard' });          // hard, but a day old
await tesla('S20004'); await reading('S20004', hoursAgo(1), { fl: 'soft', rr: 'soft' }); // a little low
await tesla('S20005');
await q(`INSERT INTO tesla_service_visit (visit_id, vin, status, checked_in_at, completed_at, place, work) VALUES
  ('sv-1',$1,'completed',$2,$3,'Made-up service centre',$4), ('sv-old',$1,'completed',$5,$6,'Made-up service centre',NULL)`,
[vin('S20005'), at(12), at(10, '17:00'), JSON.stringify([{ code: 'x', description: 'Replace front tyre', pay_type: 'customer' }]), at(200), at(199)]);
await tesla('S20006'); await tesla('S20012');
await alert('S20006', 'MADE_a1', at(3), 'Schedule service. Made-up system fault', ['customer', 'service-fix']);
await alert('S20006', 'MADE_a2', at(3), 'Door left open', ['customer']);
await alert('S20006', 'MADE_a3', at(60), 'Old fault', ['service-fix']);
await alert('S20012', 'MADE_a5', at(3), 'Made-up fault/Schedule service', ['customer']);
await alert('S20006', 'MADE_a4', at(2), 'Tyre pressure very low', ['service-fix']);
// S20007: away, then inside the circle for three hours. S20008: passed it ten minutes ago.
await fix('S20007', hoursAgo(5), 25.3, 55.4); await fix('S20007', hoursAgo(3), 25.2, 55.3); await fix('S20007', hoursAgo(1.2), 25.2012, 55.3); await fix('S20007', hoursAgo(0.1), 25.2, 55.3001);
await fix('S20008', hoursAgo(2), 25.3, 55.4); await fix('S20008', hoursAgo(0.1), 25.2, 55.3);

console.log('\n1. each question, and the car beside it that raises none');
let s = await ask();
{
  const a = of(s, 'tesla_in_service'); const p = a[0]?.action.prefill;
  check('Tesla’s in-service flag offers a visit from the day we saw it', a.length === 1 && a[0].plate === 'S20001' && p.in_at === at(2) && p.garage_id === T && a[0].source === 'Tesla', a);
  const t = of(s, 'tesla_tyre_hard');
  check('a hard tyre warning on a fresh reading is asked about, once a car', t.length === 1 && t[0].plate === 'S20002' && /Front left 1.9 bar/.test(t[0].detail) && t[0].action.prefill.work_type === 'tyres', t);
  check('a reading over a day old raises none, and a tyre a little low raises none', !s.some((x) => ['S20003', 'S20004'].includes(x.plate)), s.filter((x) => ['S20003', 'S20004'].includes(x.plate)));
  const v = of(s, 'tesla_service_visit'); const vp = v[0]?.action.prefill;
  check('a finished Tesla visit of the last 90 days is offered with its dates and work', v.length === 1 && v[0].plate === 'S20005' && vp.in_at === at(12) && vp.back_at === at(10, '17:00')
    && vp.tesla_visit_id === 'sv-1' && vp.work_type === 'tyres' && /Made-up service centre/.test(v[0].detail), v);
  const al = of(s, 'tesla_service_alert');
  check('a warning is asked about when Tesla sends it to its service side or says so, this week, and not a tyre', al.length === 2
    && al.some((x) => x.plate === 'S20006' && /Made-up system fault/.test(x.detail)) && al.some((x) => x.plate === 'S20012' && x.detail === 'Made-up fault. Schedule service.'), al);
  const g = of(s, 'at_garage');
  check('a car standing at a garage over an hour is asked about, one passing it is not', g.length === 1 && g[0].plate === 'S20007' && g[0].action.prefill.garage_id === G && g[0].place.garage === 'Garage A', g);
  check('it says since when, and leaves the place to its own field', g[0].action.prefill.in_at === new Date(g[0].at).toISOString() && Math.abs(new Date(g[0].at) - (Date.now() - 3 * 3600e3)) < 60e3 && !/Garage A/.test(g[0].title + g[0].detail), g);
  check('its key names the time and never the garage: every reader is sent the key', g[0].key === `at_garage:S20007:${g[0].action.prefill.in_at}`, g[0].key);
  const n = of(s, 'no_reason');
  check('a car four days without a booking needs a reason', n.length === 1 && n[0].plate === 'S20009' && /4 days/.test(n[0].title) && n[0].action.do === 'give_reason', n);
  check('every key is read back as ours', s.every((x) => readKey(x.key)?.plate === x.plate && readKey(x.key).kind === x.kind));
}

console.log('\n2. a visit, and the questions about it');
{
  await post('visit', { plate: 'S20010', kind: 'maintenance', work_type: 'ac', garage_id: G, in_at: at(3), expected_back: day(-2) });
  await trip('S20010', at(2, '12:00'), 'rider_cancelled');
  await post('visit', { plate: 'S20011', kind: 'maintenance', work_type: 'ac', garage_id: G, in_at: at(4), expected_back: day(2) });
  await q(`DELETE FROM trip WHERE plate = 'S20011'`);
  s = await ask();
  const w = of(s, 'visit_but_working');
  check('a ride finished while the visit is open is asked about, and offers the time it began', w.length === 1 && w[0].plate === 'S20010' && w[0].action.prefill.back_at === at(1) && w[0].action.do === 'close_visit', w);
  const o = of(s, 'overdue_back');
  check('a promised day gone by is asked about', o.length === 1 && o[0].plate === 'S20011' && /2 days late/.test(o[0].detail), o);
  check('a car in the garage is not also asked for a reason', !of(s, 'no_reason', 'S20011').length);
  await post('visit', { plate: 'S20012', kind: 'maintenance', work_type: 'tyres', garage_id: G, in_at: at(40), back_at: at(39) });
  const two = await post('visit', { plate: 'S20012', kind: 'maintenance', work_type: 'tyres', garage_id: G, in_at: at(10), back_at: at(9) });
  const d = of(await ask(), 'done_twice');
  check('the same work twice is asked about, by the visit that repeated it', d.length === 1 && d[0].key === `done_twice:S20012:tyres:v${two.body.id}` && d[0].action.do === 'look', d);
}

console.log('\n2b. one car, one card for all its warnings');
{
  /* One belt fault warns once for each seat: 25 warnings sat on 17 cars in the
     first real reading. Watched failing without onePerCar: three cards. */
  await alert('S20006', 'MADE_b1', at(2, '10:00'), 'Rear left belt fault/Service is required', ['service-fix']);
  await alert('S20006', 'MADE_b2', at(2, '10:01'), 'Rear right belt fault/Service is required', ['service-fix']);
  await alert('S20006', 'MADE_b3', at(2, '10:02'), 'Unable to charge/Disconnect and retry', ['service-fix']);
  const c = of(await ask(), 'tesla_service_alert', 'S20006');
  check('three warnings are one card, the newest first, the others named in it', c.length === 1 && c[0].also.length === 2
    && /^Rear right belt fault\. Service is required\. And 2 more: Rear left belt fault\./.test(c[0].detail) && /Made-up system fault/.test(c[0].detail) && !/Disconnect/.test(c[0].detail), c);
  check('the keys it stands for are not somebody else\u2019s', (await post('suggestion', { key: c[0].key, also: ['tesla_service_alert:S20012:x:2026-01-01'], plate: 'S20006', answer: 'dismissed' })).status === 400
    && of(await ask(), 'tesla_service_alert', 'S20006').length === 1);
  check('and a list that is no list is refused', (await post('suggestion', { key: c[0].key, also: 'x', plate: 'S20006', answer: 'dismissed' })).status === 400);
  check('answered once, all of it is answered', (await post('suggestion', { key: c[0].key, also: c[0].also, plate: 'S20006', answer: 'dismissed' })).status === 200 && !of(await ask(), 'tesla_service_alert', 'S20006').length);
  await alert('S20006', 'MADE_b4', at(1), 'Another fault/Service is required', ['service-fix']);
  const n = of(await ask(), 'tesla_service_alert', 'S20006');
  check('a warning that comes later is a new card, and brings none of the old ones back', n.length === 1 && !n[0].also.length && n[0].detail === 'Another fault. Service is required.', n);
}

console.log('\n3. answered stays answered; a new fact asks again');
{
  const t = of(s, 'tesla_tyre_hard')[0];
  check('an answer for another car is refused', (await post('suggestion', { key: t.key, plate: 'S20003', answer: 'dismissed' })).status === 400);
  check('an invented key is refused', (await post('suggestion', { key: 'made_up:S20002:x', plate: 'S20002', answer: 'dismissed' })).status === 400);
  check('dismissed', (await post('suggestion', { key: t.key, plate: 'S20002', answer: 'dismissed', note: 'Pumped up' })).status === 200);
  check('dismissed again is no error, and done instead is told who answered', (await post('suggestion', { key: t.key, plate: 'S20002', answer: 'dismissed' })).body.already === true
    && /haseeb/.test((await post('suggestion', { key: t.key, plate: 'S20002', answer: 'done' })).body.detail));
  await reading('S20002', hoursAgo(0.5), { fl: 'hard' });
  check('the next reading of the same warning asks nothing', !of(await ask(), 'tesla_tyre_hard').length, of(await ask(), 'tesla_tyre_hard'));
  await reading('S20002', hoursAgo(0.3)); await reading('S20002', hoursAgo(0.1), { fl: 'hard' });
  check('put right and low again is a new fact', of(await ask(), 'tesla_tyre_hard').length === 1);

  const g = of(s, 'at_garage')[0];
  await post('suggestion', { key: g.key, plate: 'S20007', answer: 'dismissed' });
  await fix('S20007', hoursAgo(2), 25.2019, 55.3);                                       // 211 m out of a 200 m circle, and back
  check('a parked car whose positions wander has not left', !of(await ask(), 'at_garage').length, of(await ask(), 'at_garage'));

  const v = of(await ask(), 'tesla_service_visit')[0];
  const opened = await post('visit', { ...v.action.prefill, garage_id: T, suggestion_key: v.key });
  check('recorded from the suggestion, it is answered with the visit', opened.status === 200 && !of(await ask(), 'tesla_service_visit').length
    && (await q(`SELECT visit_id FROM garage_suggestion_answer WHERE key = $1`, [v.key]))[0]?.visit_id == opened.body.id, opened);
  check('the same Tesla visit cannot be recorded twice', (await post('visit', { ...v.action.prefill, in_at: at(30), back_at: at(29) })).status === 409);
  check('nor on another car', (await post('visit', { ...v.action.prefill, plate: 'S20006' })).status === 409);
  await post('visit/void', { id: opened.body.id, reason: 'Wrong day' });
  check('the visit was a mistake, so the question is open again', of(await ask(), 'tesla_service_visit').length === 1);
  await post('visit', { plate: 'S20005', kind: 'maintenance', work_type: 'tyres', in_at: at(12, '08:00'), back_at: at(10) });
  check('the same stay entered by hand is not offered again', !of(await ask(), 'tesla_service_visit').length);

  await post('visit', { plate: 'S20012', kind: 'maintenance', work_type: 'diagnostics', in_at: at(2), back_at: at(1, '18:00') });
  check('a warning from before the car came back is answered by the visit', of(await ask(), 'tesla_service_alert').every((x) => x.plate === 'S20006'));
  await alert('S20012', 'MADE_a5', hoursAgo(0.1), 'Made-up fault/Schedule service', ['customer']);
  check('…and the same warning since then is a new fact', of(await ask(), 'tesla_service_alert', 'S20012').length === 1);
  await q(`INSERT INTO vehicle (plate, fleet_id, vin, updated_at) VALUES ('S20099','ecosine',$1,'2020-01-01')`, [vin('S20001')]);
  check('a car on the register under its old plate too is asked about once', of(await ask(), 'tesla_in_service').length === 1 && of(await ask(), 'tesla_in_service')[0].plate === 'S20001');
  const seen = (await m.get(`/api/garage/visit?id=${opened.body.id}`)).body.tesla;
  check('a Tesla’s visit carries what the car last said', seen?.plate === 'S20005' && seen.vin_end === '0005', seen);

  const n = of(await ask(), 'no_reason', 'S20009')[0];
  check('a reason given ends the question by itself', (await post('out', { plate: 'S20009', reason: 'no_driver', from_day: day(4) })).status === 200 && !of(await ask(), 'no_reason', 'S20009').length, n);
}

console.log('\n4. Tesla’s words for a job');
check('one kind of work is read, several or none is left to the person', teslaWorkType([{ description: 'Wheel alignment' }]) === 'alignment'
  && teslaWorkType([{ description: 'Brake pads' }, { description: 'Cabin filter' }]) === null && teslaWorkType([{ description: 'Something else' }]) === null && teslaWorkType(null) === null
  && teslaWorkType([{ description: 'Diagnose fault' }, { description: 'Replace front suspension link' }]) === 'suspension');

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
