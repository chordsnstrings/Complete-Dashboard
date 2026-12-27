/* THE CASES: which journeys become one, what they are opened on, and what a
   later pass may and may not do to them (src/unbooked_cases.js).
   ─────────────────────────────────────────────────────────────────────────
   The rules proved: nothing before the start day; a case is opened once, on a
   frozen copy, and outlives the matcher deleting and writing its table again;
   a booking that turns up closes it by itself, but never undoes an amount a
   person agreed; nobody is texted.

   REVERSIONS (each run on 2026-12-25, each failed as named, then put back), in
   src/unbooked_cases.js:
     explainCases() matching nothing → "the case closes by itself" fails;
     explainCases() closing an agreed case → "an agreed amount stays agreed";
     the start_day test out of unbookedCasesRun() → "before the start day". */
import { kit, checker, dubaiDay } from './unbooked_kit.mjs';
import { unbookedCasesRun, estimateFare, followCaseFold, placeNear } from '../src/unbooked_cases.js';
import { gradeJourney, rulesOn, checkRule, moneyOf, RULES } from '../api/public/unbooked_model.js';

const { check, done } = checker();
const k = await kit();
const { q, day, at } = k;
const run = (from = at(6, '00:00'), to = new Date().toISOString()) => unbookedCasesRun({ q, from, to });
const cases = () => q(`SELECT *, id::int AS id FROM unbooked_case ORDER BY started_at, plate`);
const weak = () => q(`SELECT * FROM unbooked_set_aside ORDER BY plate, started_at`);

console.log('\n1. the rules, before anybody has set one');
{
  const r = rulesOn([], '2026-12-25');
  check('no case opens for a journey before 1 January 2027, and asking by text is off', r.start_day === '2027-01-01' && r.ask_by_text === 'off', r);
  check('a rule set for a later day does not apply yet', rulesOn([{ id: 1, code: 'min_km', value: '9', from_day: '2027-02-01' }], '2027-01-31').min_km === 4);
  check('the newest of two rules for one day applies', rulesOn([{ id: 1, code: 'min_km', value: '9', from_day: '2027-02-01' }, { id: 2, code: 'min_km', value: '7', from_day: '2027-02-01' }], '2027-02-01').min_km === 7);
  check('a value outside its limits is refused in words', /enter 1 to 100 km/.test(checkRule('min_km', '0').error) && checkRule('start_day', '2027-02-30').error && checkRule('ask_by_text', 'maybe').error);
  const says = RULES.every((x) => x.says && x.label);
  check('every rule says what it does', says);
}

console.log('\n2. how strong the evidence is');
{
  const R = rulesOn([], '2027-01-01');
  const good = { distance_km: 18, nearest_gap_min: 97, seat_seen: true, tier: 'bracketed' };
  const g = (o) => gradeJourney({ ...good, ...o }, R);
  check('every test passed is strong', g({}).grade === 'strong', g({}));
  check('one test failed is possible', g({ seat_seen: false }).grade === 'possible' && g({ tier: 'sole_custodian' }).grade === 'possible' && g({ not_collected: true }).grade === 'possible' && g({ tier: 'unknown' }).grade === 'possible');
  check('two failed is weak: two doubts are no reason to ask anybody', g({ seat_seen: false, tier: 'unknown' }).grade === 'weak');
  for (const [name, o] of [['under 4 km', { distance_km: 3.9 }], ['29 minutes from a booking', { nearest_gap_min: 29 }], ['starting at a known place', { known_start: { name: 'Yard' } }],
    ['ending at a known place', { known_end: { name: 'Yard' } }], ['a wrong clock', { clock_skew_min: 240 }], ['several drivers', { tier: 'ambiguous' }],
    ['CABMAN alone on a car with two trackers', { cabman_only: true, two_trackers: true, seat_seen: false }], ['a car whose sensor is in doubt', { sensor_held: true }]]) {
    check(`${name} is weak`, g(o).grade === 'weak', g(o));
  }
  check('no distance measured is weak, not a pass', g({ distance_km: null }).grade === 'weak');
  check('30 minutes from a booking and 4 km pass', g({ nearest_gap_min: 30, distance_km: 4 }).grade === 'strong');
}

/* ── a fleet ──────────────────────────────────────────────────────────── */
const one = await k.driver('Test Driver One', 'acc-1', 'acc-1b');
const two = await k.driver('Test Driver Two', 'acc-2');
await k.collected('uber'); await k.collected('bolt');
for (const [lat, lng, a] of [[25.1, 55.2, 'Area One'], [25.2, 55.3, 'Area Two']]) await k.cell(lat, lng, a);
/* Test Driver One drove T20001 just before and just after every journey here. */
const bracket = async (plate, ago, before, after, who = ['acc-1', 'Test Driver One']) => {
  await k.booking(plate, at(ago, before[0]), at(ago, before[1]), { account: who[0], name: who[1] });
  await k.booking(plate, at(ago, after[0]), at(ago, after[1]), { account: who[0], name: who[1] });
};
await bracket('T20001', 2, ['08:00', '08:30'], ['11:00', '11:30']);
await k.journey('T20001', at(2, '09:30'), at(2, '10:05'), { gap: 55 });
await bracket('T20002', 2, ['08:00', '08:30'], ['11:00', '11:30']);
await k.journey('T20002', at(2, '09:30'), at(2, '10:05'), { source: 'fms_trip', gap: 55 });      // no seat sensor saw it
await bracket('T20003', 2, ['08:00', '08:30'], ['11:00', '11:30']);
await k.journey('T20003', at(2, '09:30'), at(2, '09:40'), { km: 2, gap: 55 });                    // short
await bracket('T20004', 2, ['08:00', '08:30'], ['11:00', '11:30']);
await q(`INSERT INTO known_place (kind, name, lat, lng, radius_m, added_by) VALUES ('yard','Yard A',25.3000,55.4000,200,'ahsan')`);
await k.journey('T20004', at(2, '09:30'), at(2, '10:05'), { from: [25.3005, 55.4005], gap: 55 });   // from the yard

console.log('\n3. nothing old is put to anybody');
{
  await run();
  check('before the start day no case and no set-aside journey exists', (await cases()).length === 0 && (await weak()).length === 0);
  await k.rule('start_day', day(3));
}

console.log('\n4. the first pass');
let first;
{
  const r = await run();
  first = await cases();
  const [a, b] = ['T20001', 'T20002'].map((p) => first.find((c) => c.plate === p));
  check('a journey a seat sensor saw, with one driver either side of it, is a strong case', a?.grade === 'strong' && a.status === 'found', { r, a });
  check('it names the driver as one person, by the evidence', Number(a?.person_id) === one && a?.person_name === 'Test Driver One' && a.person_how === 'evidence' && a.evidence.driver.tier === 'bracketed', a?.evidence?.driver);
  check('only FMS’s own journey count, which is never below one, is possible and says which test failed', b?.grade === 'possible' && JSON.stringify(b.evidence.failed) === '["no_seat"]', b?.evidence);
  check('the evidence is copied: places, km, nearest booking', a?.evidence.start.area === 'Area One' && a.evidence.end.area === 'Area Two' && a.evidence.km === 18, a?.evidence);
  const w = Object.fromEntries((await weak()).map((x) => [x.plate, x.reasons]));
  check('the short one and the one from the yard are counted and set aside, each with its reason', w.T20003?.join() === 'short' && w.T20004?.join() === 'known_place' && first.length === 2, w);
  check('no name is kept on a journey set aside', !(await q(`SELECT column_name FROM information_schema.columns WHERE table_name = 'unbooked_set_aside'`)).some((c) => /person|driver|name/.test(c.column_name)));
  check('nothing was sent to anybody', (await q(`SELECT 1 FROM sms_outbox`)).length === 0);
  check('the case opened with a line of history', (await q(`SELECT what, by_whom FROM unbooked_case_event WHERE case_id = $1`, [a.id])).map((e) => `${e.what}/${e.by_whom}`).join() === 'opened/the app');
}

console.log('\n5. the matcher deletes and writes its table again');
{
  await q(`DELETE FROM occupancy_segment`);
  /* The same journeys, FMS's final record starting a few minutes earlier. */
  await k.journey('T20001', at(2, '09:26'), at(2, '10:06'), { gap: 55, km: 18.4 });
  await k.journey('T20002', at(2, '09:30'), at(2, '10:05'), { source: 'fms_trip', gap: 55 });
  await k.journey('T20003', at(2, '09:30'), at(2, '09:40'), { km: 2, gap: 55 });
  await run(); await run();
  const now = await cases();
  check('the same two cases, not four', now.length === 2 && now.map((c) => c.id).join() === first.map((c) => c.id).join(), now.map((c) => [c.plate, c.started_at]));
  check('what each was opened on has not moved', JSON.stringify(now.map((c) => [c.started_at, c.evidence])) === JSON.stringify(first.map((c) => [c.started_at, c.evidence])));
  check('a journey set aside is not set aside twice', (await weak()).filter((w) => w.plate === 'T20003').length === 1);
  let kept = null;
  try { await q(`UPDATE unbooked_case SET evidence = '{}'::jsonb`); } catch (e) { kept = e.message; }
  check('the database itself refuses to change what a case was opened on', /never edited/.test(kept || ''), kept);
  kept = null;
  try { await q(`DELETE FROM unbooked_case_event`); } catch (e) { kept = e.message; }
  check('and to remove a line of its history', /never deleted/.test(kept || ''), kept);
}

console.log('\n6. a booking turns up late');
{
  const [a] = await cases();
  const id = await k.booking('T20001', at(2, '09:30'), at(2, '10:05'), { account: 'acc-1', name: 'Test Driver One', price: 60 });
  await q(`UPDATE occupancy_segment SET verdict = 'authorized', matched_platform = 'uber', matched_trip_id = $1 WHERE plate = 'T20001'`, [id]);
  const r = await run();
  const [c] = await q(`SELECT * FROM unbooked_case WHERE id = $1`, [a.id]);
  check('the case closes by itself, naming the booking', r.explained === 1 && c.status === 'explained' && c.booking_id === id && c.decided_by === 'the app', c);
  check('no money exists for it anywhere', (await q(`SELECT 1 FROM unbooked_money`)).length === 0 && (await q(`SELECT 1 FROM driver_ledger`)).length === 0);
  check('and no second case opens', (await run()).opened === 0);
  /* A ride beside it is another ride. */
  await bracket('T20005', 2, ['08:00', '08:30'], ['12:00', '12:30']);
  await k.journey('T20005', at(2, '09:30'), at(2, '10:05'), { gap: 55 });
  await run();
  await k.journey('T20005', at(2, '10:04'), at(2, '10:50'), { source: 'cabman', verdict: 'authorized', match: 'bk-x' });
  await run();
  check('a booked ride touching the case by one minute does not explain it', (await q(`SELECT status FROM unbooked_case WHERE plate = 'T20005'`))[0].status === 'found');
  await q(`UPDATE occupancy_segment SET verdict = 'authorized', matched_platform = 'uber', matched_trip_id = 'bk-y' WHERE plate = 'T20003'`);
  await run();
  check('a journey set aside that a booking explains says so', (await weak()).find((w) => w.plate === 'T20003').explained_at != null);
}

console.log('\n7. what a person decided is not touched');
{
  await q(`UPDATE unbooked_case SET status = 'confirmed', agreed_aed = 70, decided_by = 'ahsan', decided_at = now() WHERE plate = 'T20005'`);
  await q(`UPDATE unbooked_case SET status = 'refused', refused_why = 'company', decided_by = 'ahsan', decided_at = now() WHERE plate = 'T20002'`);
  await q(`UPDATE occupancy_segment SET verdict = 'authorized', matched_platform = 'uber', matched_trip_id = 'bk-late' WHERE plate IN ('T20002') OR (plate = 'T20005' AND source = 'fms_live')`);
  const r = await run();
  const s = Object.fromEntries((await cases()).map((c) => [c.plate, c]));
  check('an agreed amount stays agreed, and a person is asked to choose one', s.T20005.status === 'confirmed' && Number(s.T20005.agreed_aed) === 70 && s.T20005.choose_one === true && r.choose_one === 1, s.T20005);
  check('a refused case stays refused, with the booking noted', s.T20002.status === 'refused' && s.T20002.choose_one === false && s.T20002.booking_id === 'bk-late', s.T20002);
}

console.log('\n8. the text the app already sends');
{
  await bracket('T20006', 1, ['08:00', '08:30'], ['11:00', '11:30']);
  await k.journey('T20006', at(1, '09:30'), at(1, '10:05'), { gap: 55 });
  await run();
  await q(`INSERT INTO sms_outbox (kind, dedupe_key, person_id, plate, trip_start, trip_end, status, sent_at) VALUES ('trip_register','trip:T20006:x',$1,'T20006',$2,$3,'held',NULL)`, [one, at(1, '09:30'), at(1, '10:05')]);
  await run();
  check('a text that was held is not one he received', (await q(`SELECT status FROM unbooked_case WHERE plate = 'T20006'`))[0].status === 'found');
  await q(`UPDATE sms_outbox SET status = 'sent', sent_at = now()`);
  await run();
  const [c] = await q(`SELECT * FROM unbooked_case WHERE plate = 'T20006'`);
  check('one that reached him puts a strong case to waiting for his answer', c.status === 'asked' && c.asked_how === 'text' && c.asked_at != null, c);
  check('the pass itself still sent nothing', (await q(`SELECT count(*)::int AS n FROM sms_outbox`))[0].n === 1);
}

console.log('\n9. a seat sensor drivers keep saying is wrong');
{
  for (const [i, ago] of [[0, 5], [1, 4], [2, 4]]) {
    await q(`INSERT INTO unbooked_case (plate, fleet_id, started_at, ended_at, evidence, grade, status, refused_why, decided_at, decided_by) VALUES ('T20007','ecosine',$1,$2,'{}','strong','refused','sensor_fault',now(),'ahsan')`,
      [at(ago, `1${i}:00`), at(ago, `1${i}:30`)]);
  }
  check('three such answers stop the car', (await run()).held === 1 && (await q(`SELECT answers FROM unbooked_sensor_hold WHERE plate = 'T20007'`))[0]?.answers === 3);
  await bracket('T20007', 1, ['08:00', '08:30'], ['11:00', '11:30']);
  await k.journey('T20007', at(1, '09:30'), at(1, '10:05'), { gap: 55 });
  await run();
  check('its next journey is counted, and no case opens', (await weak()).find((w) => w.plate === 'T20007')?.reasons.join() === 'sensor_fault' && (await q(`SELECT count(*)::int AS n FROM unbooked_case WHERE plate = 'T20007'`))[0].n === 3);
  await q(`UPDATE unbooked_sensor_hold SET cleared_at = now(), cleared_by = 'ahsan', cleared_why = 'pad replaced'`);
  check('once it is checked, old answers do not stop it again', (await run()).held === 0);
}

console.log('\n10. what such a trip usually pays');
{
  const R = rulesOn([], day(0));
  const S = at(1, '09:30');
  check('no booking to compare with: no estimate, not nought', await estimateFare(q, { startedAt: S, km: 18, from: 'Area One', to: 'Area Two' }, R) === null);
  /* Twelve bookings of about 18 km, 100 to 210 dirhams, on another day. */
  for (let i = 0; i < 12; i += 1) await k.booking('T29999', at(20, '20:00'), at(20, '20:40'), { km: 18, price: 100 + i * 10, id: `est-${i}` });
  const d = await estimateFare(q, { startedAt: S, km: 18, from: 'Area One', to: 'Area Two' }, R);
  check('bookings of the same distance give a range, and how many', d.basis === 'same_distance' && d.bookings === 12 && d.low === 127.5 && d.high === 182.5, d);
  /* Ten of the same two areas in the same part of the day, 60 to 78. */
  for (let i = 0; i < 10; i += 1) { const id = await k.booking('T29999', at(21, '07:30'), at(21, '08:00'), { km: 9, price: 60 + i * 2, id: `same-${i}` }); await k.place(id, 'Area One', 'Area Two'); }
  const s = await estimateFare(q, { startedAt: S, km: 18, from: 'Area One', to: 'Area Two' }, R);
  check('ten of the same areas and part of the day come first', s.basis === 'same_trip' && s.bookings === 10 && s.low >= 60 && s.high <= 78, s);
  const night = await estimateFare(q, { startedAt: at(1, '02:00'), km: 18, from: 'Area One', to: 'Area Two' }, R);
  check('another part of the day does not borrow them', night.basis === 'same_distance', night);
  const far = await estimateFare(q, { startedAt: S, km: 200, from: null, to: null }, R);
  check('nothing like it: our fares for each km, over the distance', far.basis === 'per_km' && far.low < far.high && far.bookings >= 22, far);
}

console.log('\n11. cars watched, and two records of one man');
{
  await q(`INSERT INTO telemetry_snapshot (source, fleet_id, plate, captured_at, seat_count) VALUES ('fms','ecosine','T20001',$1,1), ('fms','ecosine','T20001',$2,0), ('fms','ecosine','T20003',$1,NULL)`, [at(1, '10:00'), at(1, '10:05')]);
  await run();
  const w = await q(`SELECT day::text AS day, plate, sources, readings FROM unbooked_watch`);
  check('a car with a seat reading was watched that day; one without was not', w.length === 1 && w[0].plate === 'T20001' && w[0].readings === 2 && w[0].sources.join() === 'fms_live', w);
  await q(`DELETE FROM telemetry_snapshot`); await run();
  check('clearing the readings does not take the day back', (await q(`SELECT readings FROM unbooked_watch`))[0].readings === 2);
  await followCaseFold(q, two, [one]);
  check('his cases follow him when two records become one', (await q(`SELECT count(*)::int AS n FROM unbooked_case WHERE person_id = $1`, [one]))[0].n === 0 && (await q(`SELECT count(*)::int AS n FROM unbooked_case WHERE person_id = $1`, [two]))[0].n > 0);
  check('a pin counts inside its circle only', placeNear([{ name: 'Yard A', kind: 'yard', lat: 25.3, lng: 55.4, radius_m: 200 }], 25.3015, 55.4)?.name === 'Yard A' && placeNear([{ name: 'Yard A', kind: 'yard', lat: 25.3, lng: 55.4, radius_m: 200 }], 25.303, 55.4) === null);
  check('money is added in whole fils', moneyOf(0.3, [{ kind: 'received', amount: 0.1 }, { kind: 'received', amount: 0.2 }]).still === 0);
}
void dubaiDay;
done();
