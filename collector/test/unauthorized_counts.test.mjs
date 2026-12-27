/* ONE COUNT, ONE FIGURE, AND A SENSOR THAT CANNOT BE BELIEVED, over the real
   schema and the real handlers (Stage 4, the audit of 2026-12-24).
   ─────────────────────────────────────────────────────────────────────────
   What the audit measured on production: a headline of 915 journeys above a
   list of 1,137 rows; AED 69,503.61 on one page and AED 69,502.26 on the next
   for the same journeys; a menu that read "matched uber trip 15,898" over
   11,532 matched journeys; 1,100 journeys "not judged" and never why; and a
   car whose seat count said "passenger" on 99.7% of its readings, marked "ok",
   with 27 trips put against its drivers.

   REVERSIONS (each run on 2026-12-25, each failed as named, then put back):
     unauthorized_routes.js, `once ? AND ONCE` out of ROWS_SQL → "asked once,
       a ride is one row";
     segment_routes.js, `FILTER (WHERE o.once)` out of the reason facet → "the
       reasons count rides";
     server.js, forgone() on the rounded unauth_km → "one lost-revenue figure";
     server.js, `isStuck(...) ? ALWAYS` out of cabmanState → "a
       sensor that always says passenger is in doubt";
     unbooked_cases.js, `stuck` out of sensor_held → "opens no case";
     person_merge_routes.js, followCaseFold() out → "his cases move with him". */
import { kit, checker } from './unbooked_kit.mjs';
import { mountAll } from './mount.mjs';
import { unbookedCasesRun } from '../src/unbooked_cases.js';

const { check, done } = checker();
const k = await kit();
const { q, day, at } = k;
const m = await mountAll(k.pg);
const get = async (p) => (await m.get(p)).body;
const win = `from=${day(6)}&to=${day(0)}`;

const one = await k.driver('Test Driver One', 'acc-1');
const two = await k.driver('Test Driver Two', 'acc-2');
await k.collected('uber'); await k.collected('bolt');
await k.cell(25.1, 55.2, 'Area One'); await k.cell(25.2, 55.3, 'Area Two');
/* The rate: twelve priced bookings, AED 4.523 a km or so. */
for (let i = 0; i < 12; i += 1) await k.booking('T59999', at(5, `${String(6 + i).padStart(2, '0')}:00`), at(5, `${String(6 + i).padStart(2, '0')}:40`), { km: 17.3, price: 70 + i * 2.37 });
/* T50001: one ride FMS recorded twice (live, and as its own trip) and CABMAN
   a third time. T50002 and T50003: one record each. Kilometres that do not
   round the same way whole as in parts. */
const bracket = async (p) => { await k.booking(p, at(2, '08:00'), at(2, '08:30'), { account: 'acc-1', name: 'Test Driver One' }); await k.booking(p, at(2, '11:00'), at(2, '11:30'), { account: 'acc-1', name: 'Test Driver One' }); };
for (const p of ['T50001', 'T50002', 'T50003']) await bracket(p);
await k.journey('T50001', at(2, '09:30'), at(2, '10:05'), { source: 'fms_trip', km: 18.13, gap: 55 });
await k.journey('T50001', at(2, '09:31'), at(2, '10:04'), { source: 'fms_live', km: 17.9, gap: 55 });
await k.journey('T50001', at(2, '09:32'), at(2, '10:03'), { source: 'cabman', km: 18.4, gap: 55 });
await k.journey('T50002', at(2, '09:30'), at(2, '10:05'), { source: 'fms_live', km: 12.17, gap: 55 });
await k.journey('T50003', at(2, '09:30'), at(2, '10:05'), { source: 'cabman', km: 9.13, gap: 55 });
/* A ride with a booking, recorded by both FMS records. */
for (const s of ['fms_trip', 'fms_live']) await k.journey('T50004', at(2, '13:00'), at(2, '13:30'), { source: s, verdict: 'authorized', why: 'matched uber trip', km: 11, match: 'bk-x' });
/* Three journeys nobody could judge, for two recorded reasons. */
await k.journey('T50004', at(2, '15:00'), at(2, '15:20'), { verdict: 'unverifiable', why: 'journey runs past the end of telemetry coverage by 12 min', km: 5 });
await k.journey('T50004', at(2, '16:00'), at(2, '16:20'), { verdict: 'unverifiable', why: 'journey runs past the end of telemetry coverage by 31 min', km: 5 });
await k.journey('T50004', at(2, '17:00'), at(2, '17:20'), { verdict: 'unverifiable', why: 'tracker clock skew', km: 5 });

console.log('\n1. each ride once, and every record still there');
{
  const all = await get(`/api/unauthorized/attributed?${win}&verdict=unauthorized`);
  const once = await get(`/api/unauthorized/attributed?${win}&verdict=unauthorized&once=1`);
  check('without `once` every record of every sensor is listed (ruling 4)', all.rows.length === 5 && all.total === 5, [all.rows.length, all.total]);
  check('asked once, a ride is one row, and the total is that count', once.rows.length === 3 && once.total === 3 && once.distribution.segments === 3 && once.truncated === false, [once.rows.length, once.total, once.distribution]);
  const r = once.rows.find((x) => x.plate === 'T50001');
  check('the row names every sensor that recorded the ride', JSON.stringify(r?.seen_by) === '["cabman","fms_live","fms_trip"]' && r.source === 'fms_trip', r);
  const list = await get(`/api/segments?${win}&verdict=unauthorized&once=1`);
  const listAll = await get(`/api/segments?${win}&verdict=unauthorized`);
  check('the full list answers the same way', list.rows.length === 3 && list.total === 3 && listAll.rows.length === 5
    && JSON.stringify(list.rows.find((x) => x.plate === 'T50001').seen_by) === '["cabman","fms_live","fms_trip"]', [list.rows.length, list.total, listAll.rows.length]);
  const sum = await get(`/api/unauthorized/summary?${win}`);
  check('…and is as long as the headline count', sum.totals.unauthorized === 3, sum.totals);
  const un = await get(`/api/unauthorized/list?${win}&verdict=unauthorized&once=1`);
  check('the page\'s own list too', (un.rows || un).filter((x) => x.counts_once !== false).length === 3);
}

console.log('\n2. one lost-revenue figure for one set of journeys');
{
  const sum = await get(`/api/unauthorized/summary?${win}`);
  const att = await get(`/api/unauthorized/attributed?${win}&verdict=unauthorized&once=1`);
  const km = 18.13 + 12.17 + 9.13;                                     // 39.43
  check('the distance is the measured one, before any rounding', Math.abs(sum.value.km - 39.4) < 1e-9 && sum.value.km === att.value.km, [sum.value.km, att.value.km]);
  check('one lost-revenue figure: the summary and the list say the same amount', sum.value.forgone_aed != null && sum.value.forgone_aed === att.value.forgone_aed, [sum.value, att.value]);
  check('…which is the exact kilometres at the rate stated beside it', Math.abs(sum.value.forgone_aed - km * sum.value.aed_per_km) < 0.011, [sum.value, km]);
  const tiers = att.distribution.by_tier.reduce((a, t) => a + Number(t.forgone_aed || 0), 0);
  check('…and the levels add up to it, to the fil', Math.abs(tiers - att.value.forgone_aed) < 0.011, [tiers, att.value.forgone_aed]);
}

console.log('\n3. why a journey was not judged, and why the others were');
{
  const sum = await get(`/api/unauthorized/summary?${win}`);
  const n = sum.not_judged.reduce((a, r) => a + r.n, 0);
  check('every journey not judged is under a recorded reason, and the reasons add up', sum.totals.unverifiable === 3 && n === 3 && sum.not_judged.length === 2, sum.not_judged);
  const seg = await get(`/api/segments?${win}`);
  const matched = seg.facets.reason.find((r) => /matched/.test(r.key));
  check('the reasons count rides, not records', matched.n === 1 && matched.segments === 2, seg.facets.reason);
}

console.log('\n4. a sensor that always says "passenger"');
{
  /* T50003's CABMAN pad: 30 readings, every one of them a passenger.
     T50002's FMS count: 30 readings, 14 of them. */
  for (let i = 0; i < 30; i += 1) {
    const t = new Date(Date.parse(at(2, '06:00')) + i * 6 * 60e3).toISOString();
    await q(`INSERT INTO telemetry_snapshot (source, fleet_id, plate, captured_at, seat_occupied, polled_at) VALUES ('cabman','ecosine','T50003',$1,true,$1)`, [t]);
    await q(`INSERT INTO telemetry_snapshot (source, fleet_id, plate, captured_at, seat_count, polled_at) VALUES ('fms','ecosine','T50002',$1,$2,$1)`, [t, i < 14 ? 1 : 0]);
  }
  const h = await get(`/api/sensor-health?${win}`);
  const cab = h.rows.find((r) => r.plate === 'T50003' && r.source === 'cabman');
  const fms = h.rows.find((r) => r.plate === 'T50002' && r.source === 'fms_live');
  check('a sensor that always says passenger is in doubt, and the reason carries its count', cab?.state === 'always reads a passenger' && /30 of 30 readings/.test(cab.reason) && cab.unauthorized === 1, cab);
  check('one that does so on half its readings is not', fms?.state === 'ok', fms);
  check('the page can say how many cars and trips that touches', h.in_doubt.cars === 1 && h.in_doubt.journeys === 1 && h.in_doubt.pct === 90, h.in_doubt);
  const sum = await get(`/api/unauthorized/summary?${win}`);
  check('the trip stays in the total: it is marked, not hidden', sum.totals.unauthorized === 3, sum.totals);

  await k.rule('start_day', day(20));
  await unbookedCasesRun({ q, from: at(6, '00:00'), to: new Date().toISOString() });
  const cases = await q(`SELECT plate, grade, person_id::int AS person_id FROM unbooked_case ORDER BY plate`);
  check('a trip that rests on that sensor alone opens no case', !cases.some((c) => c.plate === 'T50003') && cases.some((c) => c.plate === 'T50001') && cases.some((c) => c.plate === 'T50002'), cases);
  const [aside] = await q(`SELECT * FROM unbooked_set_aside WHERE plate = 'T50003'`);
  check('…and is written down with the reason, so it can be read back', !!aside && /sensor/i.test(JSON.stringify(aside)), aside);
  await k.rule('stuck_pct', 60);
  const h2 = await get(`/api/sensor-health?${win}`);
  check('the 90 in 100 is a setting, and the table reads the one in force', h2.in_doubt.pct === 60, h2.in_doubt);
}

console.log('\n5. two records of one driver are joined');
{
  const before = await q(`SELECT count(*)::int AS n FROM unbooked_case WHERE person_id = $1`, [one]);
  const r = await fetch(`http://127.0.0.1:${m.port}/api/person/merge`, { method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ keep: two, drop: one, by: 'ahsan', why: 'the same person, made up for this test', dry_run: false }) });
  const body = await r.json().catch(() => null);
  const after = await q(`SELECT count(*)::int AS n FROM unbooked_case WHERE person_id = $1`, [two]);
  check('his cases move with him', r.status === 200 && before[0].n === 2 && after[0].n === 2, [r.status, body, before, after]);
}
m.server?.close?.();
done();
