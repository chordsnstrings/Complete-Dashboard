/* A BOOKING THAT COMES LATE, GOES AWAY, OR IS NOT THE ONE; TWO MEN AND ONE CAR
   (src/unbooked_cases.js, api/public/unbooked_model.js).
   ─────────────────────────────────────────────────────────────────────────
   Written by the review of 2026-12-25 from what its attack proved, on made-up
   cars. Before the fix, in the same order as below:
     · a booking filed for a trip older than the pass, or for a journey whose
       row the matcher had withdrawn, was never seen: AED 70 received stayed in
       the figure beside the booking's own fare;
     · after a person said "the booking is another trip", no later booking was
       ever looked at, so the right one arriving next was counted twice;
     · a case the app closed for a booking the platform then cancelled was on
       no list again, for good;
     · a man was named, as a strong case that may be put to him at once, on a
       car somebody else had driven for Bolt after his last Uber trip;
     · a journey set aside twice under two starts was two in the month.

   REVERSIONS (each run on 2026-12-25, each failed as named, then put back):
     the second loop of explainCases() out → "a booking for an old trip" and
       "a journey whose row is gone";
     ruledOut() answering an empty set → "the pass does not ask again about the
       booking a person ruled out";
     ruledOut() reading only the case row → "nor when the first one is matched
       again after the second";
     reopenCases() out of the pass → "the case is open again";
     othersOnCar() answering nobody → the two-driver checks;
     the DELETE in setAside() out → "one journey, one row";
     OTHER_RIDE made false → "the next ride opens its own case". */
import { kit, checker } from './unbooked_kit.mjs';
import { unbookedCasesRun, bookingFor } from '../src/unbooked_cases.js';
import { recoveredReceived } from '../api/unbooked_sql.js';
import { mountAll } from './mount.mjs';

const { check, done } = checker();
const k = await kit();
const { q, day, at, today } = k;
const run = (from = at(6, '00:00')) => unbookedCasesRun({ q, from, to: new Date().toISOString() });
const c1 = async (plate) => (await q(`SELECT *, id::int AS id FROM unbooked_case WHERE plate = $1 ORDER BY started_at`, [plate]))[0];
const whats = async (id) => (await q(`SELECT what FROM unbooked_case_event WHERE case_id = $1 ORDER BY id`, [id])).map((e) => e.what).join();
const one = await k.driver('Test Driver One', 'acc-1');
const two = await k.driver('Test Driver Two', 'acc-2');
await q(`INSERT INTO driver_platform_id (platform, external_id, driver_id) VALUES ('bolt','bolt-2',$1), ('bolt','bolt-1',$2)`, [two, one]);
await k.collected('uber'); await k.collected('bolt');
await k.rule('start_day', day(40));
const ONE = { account: 'acc-1', name: 'Test Driver One' };
const around = async (plate, ago) => { await k.booking(plate, at(ago, '09:30'), at(ago, '10:30'), ONE); await k.booking(plate, at(ago, '14:30'), at(ago, '15:00'), ONE); };
const trip = (plate, ago, o = {}) => k.journey(plate, at(ago, '12:00'), at(ago, '12:40'), { gap: 90, ...o });
/* Agreed at 70 and 70 received. */
const paid = async (plate) => {
  const c = await c1(plate);
  await q(`UPDATE unbooked_case SET status = 'confirmed', agreed_aed = 70, agreed_way = 'bank', decided_by = 'ahsan', decided_at = now() WHERE id = $1`, [c.id]);
  await q(`INSERT INTO unbooked_money (case_id, kind, amount, way, received_on, by_whom, bank_ref) VALUES ($1,'received',70,'bank',$2,'haseeb','REF')`, [c.id, today]);
  return c.id;
};
const matched = (plate, id) => q(`UPDATE occupancy_segment SET verdict = 'authorized', matched_platform = 'uber', matched_trip_id = $2 WHERE plate = $1`, [plate, id]);
const fig = async () => { const r = await recoveredReceived(q, { from: day(9), to: today }); return [r.amount, r.held]; };

console.log('\n1. the money came first, the booking after it');
await around('T40001', 20); await trip('T40001', 20);
await around('T40002', 2); await trip('T40002', 2);
await run(at(25, '00:00'));
for (const p of ['T40001', 'T40002']) await paid(p);
check('two paid trips', (await fig()).join() === '140,0', await fig());
{
  await k.booking('T40001', at(20, '12:00'), at(20, '12:40'), { ...ONE, price: 60 });
  const r = await run();
  check('a booking for an old trip is found by the usual pass, whose days end long after it', r.choose_one === 1 && (await c1('T40001')).choose_one === true && (await fig()).join() === '70,70', [r, await fig()]);
  await q(`DELETE FROM occupancy_segment WHERE plate = 'T40002'`);
  await k.booking('T40002', at(2, '12:00'), at(2, '12:40'), { ...ONE, price: 60 });
  await run();
  check('a journey whose row is gone from the matcher’s table still finds its booking', (await c1('T40002')).choose_one === true && (await fig()).join() === '0,140', await fig());
}

console.log('\n2. it was another trip, and then the right booking comes');
{
  await around('T40003', 2); await trip('T40003', 2); await run();
  const id = await paid('T40003');
  const wrong = await k.booking('T40003', at(2, '12:50'), at(2, '13:20'), { ...ONE, price: 30 });
  await matched('T40003', wrong); await run();
  const m = await mountAll(k.pg);
  const post = async (step, b, by = 'haseeb') => (await fetch(`http://127.0.0.1:${m.port}/api/unbooked/case/step`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ by, case_id: id, step, ...b }) })).status;
  check('a person says the booking is another trip', await post('choose', { keep: 'trip', note: 'The next rider' }) === 200 && (await c1('T40003')).choose_one === false);
  await run(); await run();
  check('the pass does not ask again about the booking a person ruled out', (await c1('T40003')).choose_one === false && await bookingFor(q, await c1('T40003')) === null && (await whats(id)) === 'opened,choose_one,kept_trip', await whats(id));
  const right = await k.booking('T40003', at(2, '12:00'), at(2, '12:40'), { ...ONE, price: 60 });
  await matched('T40003', right);
  const before = (await fig())[0]; await run(); const c = await c1('T40003');
  check('the right one, coming later, is put to a person and the money waits', c.choose_one === true && c.booking_id === right && c.chosen_at === null && (await fig())[0] === before - 70, [c.booking_id, await fig()]);
  check('that is one more line of history, and the case can be decided again', (await whats(id)) === 'opened,choose_one,kept_trip,choose_one' && await post('choose', { keep: 'trip', note: 'Also another rider' }) === 200, await whats(id));
  await matched('T40003', wrong); await run();
  check('nor when the first one is matched again after the second', (await c1('T40003')).choose_one === false);
}

console.log('\n3. the booking that closed a case goes away');
{
  await around('T40004', 2); await trip('T40004', 2); await run();
  const id = (await c1('T40004')).id;
  await q(`UPDATE unbooked_case SET status = 'asked', asked_at = now(), asked_by = 'ahsan', asked_how = 'person' WHERE id = $1`, [id]);
  const b = await k.booking('T40004', at(2, '12:00'), at(2, '12:40'), { ...ONE, price: 60 });
  await matched('T40004', b); await run();
  check('it closes the case', (await c1('T40004')).status === 'explained');
  await q(`UPDATE trip SET status = 'rider_cancelled', price = 0 WHERE external_id = $1`, [b]);
  await q(`UPDATE occupancy_segment SET verdict = 'unauthorized', matched_platform = NULL, matched_trip_id = NULL WHERE plate = 'T40004'`);
  const r = await run(); const c = await c1('T40004');
  check('cancelled by the platform, the case is open again at the step it was at', r.reopened === 1 && c.id === id && c.status === 'asked' && c.booking_id === null && c.decided_by === null, c);
  check('with a line that says so', (await whats(id)) === 'opened,explained,booking_gone', await whats(id));
  check('and stays open', (await run()).reopened === 0 && (await c1('T40004')).status === 'asked');
  await q(`UPDATE trip SET status = 'completed', price = 60 WHERE external_id = $1`, [b]); await run();
  await q(`UPDATE unbooked_case SET decided_by = 'hossam' WHERE id = $1`, [id]);
  await q(`UPDATE trip SET status = 'rider_cancelled' WHERE external_id = $1`, [b]);
  check('one a person closed is left to a person', (await run()).reopened === 0 && (await c1('T40004')).status === 'explained');
}

console.log('\n4. two men and one car: neither is asked first');
{
  await k.booking('T40005', at(2, '07:30'), at(2, '08:00'), ONE);
  await k.booking('T40005', at(2, '09:00'), at(2, '09:30'), { platform: 'bolt', account: 'bolt-2', name: 'Test Driver Two' });
  await trip('T40005', 2);
  await k.booking('T40006', at(2, '07:30'), at(2, '08:00'), ONE);
  await k.booking('T40006', at(2, '17:00'), at(2, '17:30'), { account: 'acc-2', name: 'Test Driver Two' });
  await trip('T40006', 2);
  await k.booking('T40007', at(2, '07:30'), at(2, '08:00'), ONE);
  await k.booking('T40007', at(2, '09:00'), at(2, '09:30'), { platform: 'bolt', account: 'bolt-1', name: 'T. Driver One' });
  await trip('T40007', 2);
  await k.booking('T40008', at(2, '07:30'), at(2, '08:00'), ONE);
  await k.booking('T40008', at(1, '08:00'), at(1, '08:30'), { account: 'acc-2', name: 'Test Driver Two' });
  await trip('T40008', 2);
  await run();
  check('somebody else drove it since his last Uber trip: no case, and nobody is named', !(await c1('T40005')) && (await q(`SELECT reasons FROM unbooked_set_aside WHERE plate = 'T40005'`))[0]?.reasons.join() === 'several_drivers');
  const c = await c1('T40006');
  check('somebody else had it later that day: a person must look before he is asked', c?.grade === 'possible' && c.evidence.failed.join() === 'other_driver' && c.evidence.driver.later_that_day.join() === 'Test Driver Two', c?.evidence);
  check('his own Bolt account is not somebody else', (await c1('T40007'))?.grade === 'strong' && Number((await c1('T40007')).person_id) === one);
  check('nor is the man who had it the next day', (await c1('T40008'))?.grade === 'strong');
}

console.log('\n5. a journey is one journey');
{
  await around('T40009', 2); await k.journey('T40009', at(2, '12:00'), at(2, '12:10'), { gap: 90, km: 1.5 }); await run();
  const [a] = await q(`SELECT * FROM unbooked_set_aside WHERE plate = 'T40009'`);
  await q(`DELETE FROM occupancy_segment WHERE plate = 'T40009'`); await k.journey('T40009', at(2, '11:55'), at(2, '12:12'), { gap: 85, km: 2.9 }); await run();
  const w = await q(`SELECT * FROM unbooked_set_aside WHERE plate = 'T40009'`);
  check('one journey, one row, though the tracker’s last record starts earlier and is longer', w.length === 1 && Number(w[0].distance_km) === 2.9 && String(w[0].first_seen_at) === String(a.first_seen_at), w);
  await around('T40010', 2); await k.journey('T40010', at(2, '12:00'), at(2, '12:31'), { gap: 90 }); await run();
  await q(`UPDATE occupancy_segment SET ended_at = $1 WHERE plate = 'T40010'`, [at(2, '12:28')]); await k.journey('T40010', at(2, '12:30'), at(2, '13:10'), { gap: 80 }); await run();
  const cs = async (p) => (await q(`SELECT count(*)::int AS n FROM unbooked_case WHERE plate = $1`, [p]))[0].n;
  check('the next ride opens its own case, though the first record of the one before ran into it', await cs('T40010') === 2);
  await around('T40011', 2); await k.journey('T40011', at(2, '12:00'), at(2, '12:30'), { gap: 90 }); await run();
  await q(`DELETE FROM occupancy_segment WHERE plate = 'T40011'`); await k.journey('T40011', at(2, '12:20'), at(2, '12:52'), { gap: 90 }); await run();
  check('a record that moved twenty minutes is the same ride, not a second case', await cs('T40011') === 1);
  check('nobody was texted by any of this', (await q(`SELECT 1 FROM sms_outbox`)).length === 0);
}
done();
