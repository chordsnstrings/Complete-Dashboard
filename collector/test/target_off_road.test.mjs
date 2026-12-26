/* A CAR OFF THE ROAD LEAVES THAT DAY'S TARGET — api/off_road.js, asked by
   api/revenue_target.js carsOn (docs/GARAGE-PLAN.md ruling 13).
   ═════════════════════════════════════════════════════════════════════════
   What is pinned, on a fleet of ten made-up cars asked AED 10 each a day:
     1. a day's target before and after: 10 cars and AED 100 becomes 9 and
        AED 90 on the days a garage had one, and AED 10 a car stays AED 10;
     2. a car that took a fare on the day it went in worked that day;
     3. days to come: out until the day it is expected back; with no day, or
        with one gone by, until it is marked back;
     4. out of service, the same way;
     5. every page follows, because each asks carsAsOf: the month, one car's own
        page, the class figures, the Owner's panel, a new save;
     6. a finished month's plan does not move when a visit is typed, moved or
        voided after it ended, and the page is told how many car-days that was;
     7. no day before the rule began moves;
     8. a finished month's STORED target (revenue_target) is never written.
   REVERSIONS, run 2026-12-25, each put back after:
     · carsOn without the offRoadOn loop (the cars that earned, all of them)
         → 8 passed, 13 failed: the day in the garage reads 10 cars and 100;
     · `cut` taken as Infinity in offRoadOn (the record as it stands now)
         → 18 passed, 3 failed: September's plan falls from 3,000 to 2,960;
     · the save's rate over today's cars × the days left, as it was
         → 20 passed, 1 failed: a month typed as 3,000 reads more than that;
     · a car that took a fare left out all the same (carsOn's carDays check)
         → 18 passed, 3 failed: the day it went in at four loses its share;
     · lateCarDays without asking whether the car was among the day's cars
         → 24 passed, 1 failed: a visit typed late for a car at work is named. */
import { PGlite } from '@electric-sql/pglite';
import { applySchema } from './schema.mjs';

let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? (pass++, console.log(`  ✓ ${n}`)) : (fail++, console.log(`  ✗ ${n} ${typeof x === 'string' ? x : JSON.stringify(x)}`)); };
const { monthTarget, saveTarget, carTarget, classEditor, loadFacts, carsAsOf, addDays } = await import('../api/revenue_target.js');

const db = new PGlite();
await applySchema(db);
const q = (t, p = []) => db.query(t, p).then((r) => r.rows);
await q(`INSERT INTO fleet (id, name) VALUES ('ecosine','Ecosine') ON CONFLICT DO NOTHING`);
const at = (d, hhmm = '10:00') => new Date(`${d}T${hhmm}:00+04:00`).toISOString();
let n = 0;
const ride = (plate, d, hhmm = '12:00') => q(
  `INSERT INTO trip (platform, external_id, fleet_id, driver_ext_id, driver_name, plate, requested_at, ended_at, status, payment_type, price, currency, raw)
   VALUES ('uber', $1, 'ecosine', $2, $3, $4, $5::timestamptz, $5::timestamptz + interval '20 minutes', 'completed', 'card', 10, 'AED', '{}'::jsonb)`,
  [`t${++n}`, `u-${plate}`, `Test Driver ${plate}`, plate, at(d, hhmm)]);
/* C1 to C10 earn every day from 20 August, but for the days each is off. */
const away = { C3: ['2026-10-11', '2026-10-12'], C4: ['2026-10-14', '2026-10-15', '2026-10-16'], C5: ['2026-10-15'], C6: ['2026-09-10', '2026-09-11', '2026-09-12', '2026-09-13'] };
for (let d = '2026-08-20'; d <= '2026-10-15'; d = addDays(d, 1)) {
  for (let c = 1; c <= 10; c++) if (!away[`C${c}`]?.includes(d)) await ride(`C${c}`, d);
}
await q(`UPDATE target_rule SET counts_from = '2026-09-05'`);
for (const m of ['2026-09', '2026-10']) {
  const g = m === '2026-09' ? 3000 : 3100;
  await q(`INSERT INTO revenue_target (month, gross_target, cars, rate, past_plan, set_day, set_at, set_by_label) VALUES ($1::date, $2, 10, 10, 0, $1::date, $3, 'owner@example.test')`, [`${m}-01`, g, at(`${m}-01`, '08:00')]);
}
const month = (m, today) => monthTarget(q, { month: m, today, min: 1 });
const dayOf = (t, d) => t.days.find((x) => x.day === d);
const visit = async (plate, inAt, { back = null, expected = null, opened = inAt, state = back ? 'back' : 'repair' } = {}) => {
  const [v] = await q(`INSERT INTO garage_visit (plate, kind, work_type, state, in_at, back_at, expected_back, opened_by, opened_at)
      VALUES ($1, 'maintenance', 'tyres', $2, $3, $4, $5, 'ahsan', $6) RETURNING id`, [plate, state, inAt, back, expected, opened]);
  await q(`INSERT INTO garage_visit_event (visit_id, at, by_whom, what, field, now_is) VALUES ($1, $2, 'ahsan', 'opened', 'state', $3)`, [v.id, opened, back && opened !== inAt ? state : 'repair']);
  return v.id;
};
const close = async (id, back, when = back) => {
  await q(`INSERT INTO garage_visit_event (visit_id, at, by_whom, what, field, was, now_is) VALUES ($1, $2, 'ahsan', 'state', 'state', 'repair', 'back')`, [id, when]);
  await q(`UPDATE garage_visit SET state = 'back', back_at = $2 WHERE id = $1`, [id, back]);
};

console.log('\n1. a day in a garage, before and after');
const TODAY = '2026-10-15';
const before = await month('2026-10', TODAY);
check('before: the 11th and the 12th count 10 cars and ask AED 100 each', [11, 12].every((d) => dayOf(before, `2026-10-${d}`).cars === 10 && dayOf(before, `2026-10-${d}`).plan === 100), dayOf(before, '2026-10-11'));
const v3 = await visit('C3', at('2026-10-10', '16:00'));
await close(v3, at('2026-10-12', '18:00'));
const after = await month('2026-10', TODAY);
check('after: 9 cars and AED 90 on both, one car left out', [11, 12].every((d) => { const x = dayOf(after, `2026-10-${d}`); return x.cars === 9 && x.plan === 90 && x.cars_off === 1; }), dayOf(after, '2026-10-11'));
check('each working car is still asked AED 10', dayOf(after, '2026-10-11').rate === 10 && dayOf(before, '2026-10-11').rate === 10);
check('the day it went in at four it had worked: still counted', dayOf(after, '2026-10-10').cars === 10 && dayOf(after, '2026-10-10').plan === 100);
check('the day after it came back it counts again', dayOf(after, '2026-10-13').cars === 10);
check('the month falls by exactly those two shares', before.summary.month_target - after.summary.month_target === 20, [before.summary.month_target, after.summary.month_target]);
check('the page is told: since when, and how many car-days', after.off_road?.from === '2026-09-05' && after.off_road.car_days === 2 && after.off_road.late_car_days === 0, after.off_road);

console.log('\n2. today and the days to come');
await visit('C4', at('2026-10-14', '09:00'), { expected: '2026-10-18' });
let t = await month('2026-10', TODAY);
check('today it is out, and so is each day to the one it is expected back', dayOf(t, TODAY).cars === 9 && dayOf(t, '2026-10-16').cars === 9 && dayOf(t, '2026-10-18').cars === 9 && dayOf(t, '2026-10-19').cars === 10, t.days.slice(13, 20).map((x) => x.cars));
await q(`UPDATE garage_visit SET expected_back = NULL WHERE plate = 'C4'`);
t = await month('2026-10', TODAY);
check('with no day to expect it, it is out until somebody marks it back', dayOf(t, '2026-10-31').cars === 9);
await q(`INSERT INTO car_out_of_service (plate, from_day, reason, set_by, set_at) VALUES ('C5', '2026-10-15', 'papers', 'ahsan', $1)`, [at('2026-10-15', '08:00')]);
t = await month('2026-10', TODAY);
check('a car a person put out of service leaves the same way', dayOf(t, TODAY).cars === 8 && dayOf(t, TODAY).plan === 80 && t.off_road.today === 2, dayOf(t, TODAY));

console.log('\n3. every page asks the one function');
const facts = await loadFacts(q, '2026-10-01', TODAY);
check('carsAsOf is the page\u2019s count', carsAsOf(facts, TODAY).size === 8 && t.context.cars_7_days === 8 && t.context.cars_off === 2, t.context);
const own = await carTarget(q, 'C3', { today: '2026-10-14', days: 4 });
check('the car\u2019s own page: asked nothing on the 11th, AED 10 on the 13th', own.days.find((d) => d.day === '2026-10-11')?.plan === 0 && own.days.find((d) => d.day === '2026-10-13')?.plan === 10, own.days);
check('the class figures count it on neither day', (await classEditor(q, { today: TODAY })).cars_now === 8);
const saved = await saveTarget(q, { month: '2026-11', gross: 3000, now: new Date(at(TODAY)), byLabel: 'owner@example.test' });
await q(`UPDATE garage_visit SET expected_back = '2026-10-31' WHERE plate = 'C4'`);
await q(`DELETE FROM revenue_target WHERE month = '2026-11-01'`);
const again = await saveTarget(q, { month: '2026-11', gross: 3000, now: new Date(at(TODAY)), byLabel: 'owner@example.test' });
const nov = await month('2026-11', TODAY);
check('a target typed while cars are away reads what was typed, and is shared over each day\u2019s own cars', saved.row.cars === 8 && again.row.rate < saved.row.rate && Math.abs(nov.summary.month_target - 3000) < 0.02 && nov.days[0].cars === 9, [saved.row, again.row, nov.summary.month_target, nov.days[0].cars]);

console.log('\n4. a finished month');
const sep = await month('2026-09', TODAY);
const rows = await q(`SELECT * FROM revenue_target WHERE month = '2026-09-01'`);
check('September was planned at 3,000', sep.summary.month_target === 3000 && sep.off_road.car_days === 0, sep.summary.month_target);
const late = await visit('C6', at('2026-09-10', '09:00'), { back: at('2026-09-13', '18:00'), opened: at('2026-10-05') });
let s2 = await month('2026-09', TODAY);
check('a September visit typed in October moves nothing in September', s2.summary.month_target === 3000 && dayOf(s2, '2026-09-11').cars === 10, [s2.summary.month_target, dayOf(s2, '2026-09-11').cars]);
check('and the page names it: 4 car-days recorded too late to count', s2.off_road.late_car_days === 4, s2.off_road);
const busy = await visit('C1', at('2026-09-20', '09:00'), { back: at('2026-09-22', '18:00'), opened: at('2026-10-05') });
const never = await visit('C99', at('2026-09-20', '09:00'), { back: at('2026-09-22', '18:00'), opened: at('2026-10-05') });
s2 = await month('2026-09', TODAY);
check('nor counts a day the car worked, or a car that was not among the day\u2019s cars: those would have changed nothing', s2.off_road.late_car_days === 4, s2.off_road);
for (const id of [busy, never]) { await q(`DELETE FROM garage_visit_event WHERE visit_id = $1`, [id]); await q(`DELETE FROM garage_visit WHERE id = $1`, [id]); }
await q(`DELETE FROM garage_visit_event WHERE visit_id = $1`, [late]); await q(`DELETE FROM garage_visit WHERE id = $1`, [late]);
const intime = await visit('C6', at('2026-09-10', '09:00')); await close(intime, at('2026-09-13', '18:00'));
s2 = await month('2026-09', TODAY);
check('typed in September it counted: 2,960', s2.summary.month_target === 2960 && s2.off_road.car_days === 4 && s2.off_road.late_car_days === 0, [s2.summary.month_target, s2.off_road]);
await q(`UPDATE garage_visit SET voided_at = $2, voided_by = 'ahsan', void_reason = 'wrong car' WHERE id = $1`, [intime, at('2026-10-07')]);
s2 = await month('2026-09', TODAY);
check('voided in October, September stays 2,960 and the page names the 4 car-days', s2.summary.month_target === 2960 && s2.off_road.late_car_days === 4, [s2.summary.month_target, s2.off_road]);
check('the stored September target is the row it was', JSON.stringify(await q(`SELECT * FROM revenue_target WHERE month = '2026-09-01'`)) === JSON.stringify(rows));

console.log('\n5. before the rule');
await q(`UPDATE target_rule SET counts_from = '2026-10-12'`);
t = await month('2026-10', TODAY);
check('the 11th, before it began, is as it was; the 12th follows it', dayOf(t, '2026-10-11').cars === 10 && dayOf(t, '2026-10-11').cars_off === null && dayOf(t, '2026-10-12').cars === 9, [dayOf(t, '2026-10-11'), dayOf(t, '2026-10-12').cars]);

console.log('\n6. what the page says');
{
  const { monthFiguresHtml } = await import('../api/public/targetpage.js');
  const say = (o) => monthFiguresHtml({ ...after, off_road: o }).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ');
  check('the cars off the road, since when, and that they are asked nothing', /Cars off the road 2 cars today and 5 car-days so far this month in a garage or out of service, so not asked for a share\. Counted this way since 26 Dec/.test(say({ from: '2026-12-26', today: 2, car_days: 5, late_car_days: 0 })), say({ from: '2026-12-26', today: 2, car_days: 5, late_car_days: 0 }).slice(0, 700));
  check('a finished month names what came too late', /3 car-days recorded after the month ended are not in it: a finished month keeps its target/.test(say({ from: '2026-12-26', today: null, car_days: 5, late_car_days: 3 })));
  check('before the rule there is no such row', !/off the road/.test(say(null)));
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
