/* THE RANGE PREDICTION — api/tesla_range.js, its arithmetic and its nightly read.
   ═══════════════════════════════════════════════════════════════════════════
   The operator, 2026-12-25: "can we also predict the range from the battery?"
   What is pinned:
     1. a stretch is cut at every charge, however we learn of it: Tesla saying
        it is charging, PowerDrive, a Supercharger, a battery that rose, a new
        charge figure;
     2. the kilometres are the tracker's own counter, both ends from one
        tracker, and a tracker gap is not used;
     3. small, odd and backwards stretches are left out; the rest are weighted
        by the battery used;
     4. under 5 stretches or 100% of battery the figure is Tesla's and says
        what is missing; the prediction never passes 1.15 times Tesla's;
     5. low ≤ middle ≤ high;
     6. the check predicts each stretch without using it, and says nothing at
        all until there are enough;
     7. the nightly read against a real schema (PGlite), end to end.
   Made-up cars, plates and VINs.
   REVERSIONS, run 2026-12-25, each fails the check named beside it below:
   the cap, the leave-one-out filter, the gap rule, the weighting, the new
   charge figure. */
import { PGlite } from '@electric-sql/pglite';
import { applySchema } from './schema.mjs';
import { RULES, stretchesOf, counterAt, measure, learn, lacking, predict, backtest, learnRanges } from '../api/tesla_range.js';

let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? (pass++, console.log(`  ✓ ${n}`)) : (fail++, console.log(`  ✗ ${n} ${x}`)); };
const j = JSON.stringify; const near = (a, b, e = 1e-6) => Math.abs(a - b) <= e;
const H = 3_600_000; const T0 = Date.parse('2026-12-01T00:00:00Z');
const rd = (h, pct, o = {}) => ({ at: T0 + h * H, pct, charging_state: 'Disconnected', added_kwh: 40, ...o });
const cut = (r, c) => stretchesOf(r, c).map((s) => `${(s.from.at - T0) / H}-${(s.to.at - T0) / H}:${s.used}`).join(' ');

console.log('\n1. cutting the timeline at every charge');
{
  check('one run with no charge is one stretch', cut([rd(0, 90), rd(2, 70), rd(5, 40)]) === '0-5:50', cut([rd(0, 90), rd(2, 70), rd(5, 40)]));
  check('order in does not matter', cut([rd(5, 40), rd(0, 90), rd(2, 70)]) === '0-5:50');
  check('a car that says it is charging ends the stretch, and that reading is not its end',
    cut([rd(0, 90), rd(2, 70), rd(3, 60, { charging_state: 'Charging' }), rd(4, 85, { added_kwh: 12 }), rd(6, 65, { added_kwh: 12 })]) === '0-2:20 4-6:20');
  check('a battery that rose is a charge nobody recorded', cut([rd(0, 50), rd(1, 30), rd(4, 80), rd(6, 55)]) === '0-1:20 4-6:25');
  check('a rise of 1% is not', cut([rd(0, 50), rd(1, 30), rd(2, 31), rd(3, 20)]) === '0-3:30');
  const small = [rd(0, 60), rd(1, 50), rd(5, 45, { added_kwh: 8 }), rd(7, 30, { added_kwh: 8 })];
  check('a small charge hidden by the driving around it shows in Tesla\'s charge figure', cut(small) === '0-1:10 5-7:15', cut(small));
  const pd = [{ from: T0 + 3 * H, to: T0 + 4 * H, start_pct: 25, end_pct: null }];
  check('PowerDrive\'s plug-in level ends the stretch, later than Tesla\'s last reading', cut([rd(0, 90), rd(2, 40), rd(5, 88), rd(8, 60)], pd) === '0-3:65 5-8:28', cut([rd(0, 90), rd(2, 40), rd(5, 88), rd(8, 60)], pd));
  check('a session with no level still cuts, at the last reading', cut([rd(0, 90), rd(2, 40), rd(5, 39)], [{ ...pd[0], start_pct: null }]) === '0-2:50', cut([rd(0, 90), rd(2, 40), rd(5, 39)], [{ ...pd[0], start_pct: null }]));
  check('a reading taken during a session is inside the charge', cut([rd(0, 90), rd(2, 40), rd(3.5, 60), rd(5, 88), rd(8, 60)], pd) === '0-3:65 5-8:28');
  const two = [{ from: T0, to: T0 + H, start_pct: 20, end_pct: 90 }, { from: T0 + 9 * H, to: T0 + 10 * H, start_pct: 30, end_pct: 80 }];
  check('charge to charge, the day PowerDrive reports an end level', cut([], two) === '1-9:60', cut([], two));
  check('a reading with no level is not a level', cut([rd(0, 90), rd(1, null), rd(2, 70)]) === '0-2:20');
  check('nothing in, nothing out', stretchesOf([], []).length === 0);
  /* Two charges nobody told us of (server review, 2026-12-25). Revert either
     line of stretchesOf and the check fails: 0-20:35 and 0-6:20. */
  const quiet = [rd(0, 90), rd(2, 70), rd(18, 60, { added_kwh: null }), rd(20, 55, { added_kwh: 12 }), rd(24, 30, { added_kwh: 12 })];
  check('a missed charge, first read without its energy: the stretch ends where it was last sure', cut(quiet) === '0-2:20 20-24:25', cut(quiet));
  const creep = [rd(0, 50), rd(1, 51), rd(2, 52), rd(3, 53), rd(4, 54), rd(6, 30)];
  check('a level that climbs one at a time is a charge, not a stretch', cut(creep.map((r) => ({ ...r, charging_state: null, added_kwh: null }))).endsWith('4-6:24'), cut(creep));
}

console.log('\n2. kilometres from the counter, one tracker for both ends');
{
  const f = (h, km) => ({ at: T0 + h * H, km });
  const mid = counterAt(T0 + H, { before: f(0, 1000), after: f(2, 1010) });
  check('a moment between two fixes is placed by time', near(mid.km, 1005) && near(mid.unsure, 10), j(mid));
  check('a parked car is exact however long the tracker slept', j(counterAt(T0 + 5 * H, { before: f(0, 1000), after: f(20, 1000) })) === '{"km":1000,"unsure":0}');
  check('one side missing is not known', counterAt(T0, { before: f(0, 1) }) === null && counterAt(T0, null) === null);
  check('a counter that went back is not known', counterAt(T0 + H, { before: f(0, 1000), after: f(2, 900) }) === null);
  const s = { from: { at: T0 }, to: { at: T0 + 5 * H }, used: 50 };
  const at = (h, km) => ({ before: f(h, km), after: f(h, km) });
  const ok = measure(s, { fms: { from: at(0, 1000), to: at(5, 1200) } });
  check('50% over 200 km is 4 km for each 1%', ok.ok && near(ok.rate, 4) && ok.source === 'fms', j(ok));
  check('ends from two different trackers are never joined', measure(s, { fms: { from: at(0, 1000) }, cabman: { to: at(5, 1200) } }).no === 'gap');
  const loose = { from: { before: f(-1, 990), after: f(1, 1010) }, to: at(5, 1200) };
  check('the surer tracker is used', measure(s, { fms: loose, cabman: { from: at(0, 5000), to: at(5, 5180) } }).km === 180);
  check('ends unsure by a tenth of the stretch or less are used', measure(s, { fms: loose }).ok === true, j(measure(s, { fms: loose })));
  const gap = measure(s, { fms: { from: { before: f(-1, 980), after: f(1, 1010) }, to: at(5, 1200) } });
  check('by more, it is a tracker gap and is not used', !gap.ok && gap.no === 'gap', j(gap));
  check('under 10% used is not used', measure({ ...s, used: 9 }, { fms: { from: at(0, 1000), to: at(5, 1036) } }).no === 'small');
  check('no Tesla does 8 km for each 1%', measure(s, { fms: { from: at(0, 1000), to: at(5, 1400) } }).no === 'rate');
  check('nor under 1: that is a car standing for days', measure(s, { fms: { from: at(0, 1000), to: at(5, 1010) } }).no === 'rate' && measure(s, { fms: { from: at(0, 1000), to: at(5, 1000) } }).no === 'rate');
  check('a counter that went back over the stretch is not used', measure(s, { fms: { from: at(0, 1200), to: at(5, 1000) } }).no === 'counter');
}

const M = (used, rate) => ({ ok: true, no: null, used, rate, km: used * rate });
console.log('\n3. learning a car\'s own rate');
{
  const five = [M(60, 4), M(10, 6), M(10, 6), M(10, 6), M(10, 6)];
  const m = learn(five);
  check('weighted by the battery used: all kilometres over all battery', near(m.km_per_pct, (240 + 240) / 100) && m.samples === 5 && m.used === 100, j(m));
  check('low and high hold the middle between them', m.low <= m.km_per_pct && m.km_per_pct <= m.high && near(m.low, 4) && near(m.high, 6), j(m));
  const even = learn([3, 3.5, 4, 4.5, 5].map((r) => M(30, r)));
  check('five even stretches: the spread is their own', near(even.low, 3) && near(even.high, 5) && near(even.km_per_pct, 4), j(even));
  check('four stretches are not enough', learn(five.slice(0, 4).map((x) => ({ ...x, used: 40 }))).km_per_pct === null);
  check('nor is 99% of battery in all', learn([20, 20, 20, 20, 19].map((u) => M(u, 4))).km_per_pct === null);
  check('exactly 5 and 100% are', near(learn([20, 20, 20, 20, 20].map((u) => M(u, 4))).km_per_pct, 4));
  const no = learn([M(30, 4), { ok: false, no: 'gap', used: 30 }, { ok: false, no: 'rate', used: 90 }, { ok: false, no: 'small', used: 3 }]);
  check('stretches that cannot be used are counted, never averaged in', no.samples === 1 && no.used === 30 && no.seen === 3 && no.gaps === 1, j(no));
}

console.log('\n4. the figure shown');
{
  const model = learn([3, 3.5, 4, 4.5, 5].map((r) => M(30, r)));
  const p = predict({ pct: 50, teslaKm: 240, model });
  check('level times the car\'s own rate, with Tesla\'s beside it', p.km === 200 && p.basis === 'predicted' && p.tesla_km === 240 && p.km_per_pct === 4 && p.samples === 5 && p.why === null, j(p));
  check('and a low and a high', p.low_km === 150 && p.high_km === 250, j(p));
  const c = predict({ pct: 50, teslaKm: 160, model });
  check('never more than 1.15 times Tesla\'s own figure, high included, and it says so', c.km === 184 && c.high_km === 184 && c.low_km === 150 && /1\.15 times/.test(c.why), j(c));
  const thin = learn([M(30, 4), M(30, 4)]); const t = predict({ pct: 50, teslaKm: 240, model: thin });
  check('too little to learn from: Tesla\'s figure, called Tesla\'s, and what is missing', t.km === 240 && t.basis === 'tesla' && t.km_per_pct === null && t.low_km === null && t.why === 'Has 2 of the 5 drives between charges it needs.', j(t));
  check('…or how much battery it still needs', lacking(learn([10, 10, 10, 10, 12].map((u) => M(u, 4)))) === 'Has 52% of the 100% battery use it needs.', lacking(learn([10, 10, 10, 10, 12].map((u) => M(u, 4)))));
  check('…or that the tracker is what is missing', /tracker missed/.test(lacking(learn([{ ok: false, no: 'gap', used: 40 }]))));
  check('…or that nothing was seen, or the car is not ours to measure', /seen yet/.test(lacking(learn([]))) && /register/.test(lacking({ no_plate: true })) && /each night/.test(lacking(null)));
  check('every one of those is under 15 words', [learn([]), learn([M(30, 4)]), { no_plate: true }, null, learn([{ ok: false, no: 'gap', used: 40 }])].every((m) => lacking(m).split(' ').length < 15));
  const n = predict({ pct: null, teslaKm: null, model });
  check('no battery level: no figure at all, and never 0', n.km === null && n.basis === null && n.tesla_km === null && !!n.why, j(n));
  check('an empty battery is 0 km, which is a figure', predict({ pct: 0, teslaKm: 0, model }).km === 0);
}

console.log('\n5. how far off it would have been');
{
  /* Six stretches, five at 4 and one at 5. Hidden from itself, the odd one is
     predicted at 4: 20% off. Each of the others sees four 4s and one 5: 4.2,
     which is 5% off. */
  const car = [...Array(5)].map(() => M(30, 4)).concat(M(30, 5));
  const b = backtest([car, car]);
  check('each stretch is predicted from the others only', b && b.cars === 2 && b.stretches === 12 && b.median_error_pct === 5, j(b));
  const worst = backtest([[...Array(5)].map(() => M(30, 4)).concat(M(30, 5)), [...Array(5)].map(() => M(30, 3)).concat(M(30, 6))]);
  check('the middle error, not the best', worst.median_error_pct > 5, j(worst));
  check('nothing is said until there are 10 to say it with', backtest([car]) === null && backtest([]) === null && RULES.minChecks === 10);
  check('a car whose others would not be enough is not tested', backtest([car, car, [...Array(5)].map(() => M(30, 4))]).cars === 2);
}

console.log('\n6. the nightly read, on a real schema');
{
  const db = new PGlite(); await applySchema(db);
  const q = (t, p = []) => db.query(t, p).then((r) => r.rows);
  const A = 'TESTCAR0000000001'; const B = 'TESTCAR0000000002'; const C = 'TESTCAR0000000003';
  await q(`INSERT INTO vehicle (plate, fleet_id, make, model, vin, updated_at) VALUES ('OLDA', 'ecosine', 'Tesla', 'Model Y', $1, now() - interval '90 days'),
             ('CARA', 'ecosine', 'Tesla', 'Model Y', $2, now()), ('CARB', 'egari', 'Tesla', 'Model 3', $3, now())`, [A, ` ${A.toLowerCase()} `, B]);
  for (const v of [A, B, C]) await q(`INSERT INTO tesla_vehicle (vin, state) VALUES ($1, 'online')`, [v]);
  const now = new Date('2026-12-20T00:00:00Z');
  /* Car A: 7 days, each 90% → 60% over 4 hours and 120 km, charged each night
     by PowerDrive (its level 60, no end level, as in life). Car B the same with
     a tracker that never carried a counter. A day outside the 60 is there too. */
  const day = async (vin, plate, d, i, { km = 120, odo = true, src = 'fms' } = {}) => {
    const t = (h) => new Date(Date.parse(d) + h * H).toISOString(); const k0 = 50_000 + i * 200;
    for (const [h, pct] of [[6, 90], [8, 75], [10, 60]]) await q('INSERT INTO tesla_reading (vin, read_at, battery_level, usable_battery_level, battery_range_km, charging_state, charge_added_kwh) VALUES ($1, $2, $3, $4, 300, $5, $6)', [vin, t(h), pct + 1, pct, 'Disconnected', 20 + i]);
    for (const [h, f] of [[5.9, 0], [6, 0], [8, 0.5], [10, 1], [10.2, 1]]) await q('INSERT INTO telemetry_snapshot (source, plate, captured_at, odometer) VALUES ($1, $2, $3, $4)', [src, plate, t(h), odo ? k0 + km * f : null]);
    await q(`INSERT INTO charging_session (id, yc_user_id, started_at, stopped_at, kwh, soc_start, soc_end, plate, plate_basis) VALUES ($1, 'u', $2, $3, 20, 60, 0, $4, 'session_plate')`, [`${plate}-${d}`, t(10.1), t(11), plate]);
  };
  const days = [...Array(7)].map((_, i) => `2026-12-${String(10 + i).padStart(2, '0')}T00:00:00Z`);
  for (const [i, d] of days.entries()) { await day(A, 'CARA', d, i); await day(B, 'CARB', d, i, { odo: false }); }
  await day(A, 'CARA', '2026-09-01T00:00:00Z', 20, { km: 30 });
  await q('INSERT INTO telemetry_snapshot (source, plate, captured_at, odometer) SELECT \'uber\', plate, captured_at, 1 FROM telemetry_snapshot WHERE plate = \'CARB\'');
  const r = await learnRanges({ q, now });
  const a = r.cars[A];
  check('car A: seven stretches of 30% over 120 km, 4 km for each 1%', a.samples === 7 && a.used === 210 && near(a.km_per_pct, 4, 1e-3), j(a));
  check('the old plate\'s row does not win, and a day outside 60 is not read', a.seen === 7 && a.gaps === 0, j(a));
  check('car B: seen, and not measured, because its tracker counts nothing', r.cars[B].samples === 0 && r.cars[B].seen === 7 && r.cars[B].gaps === 7 && r.cars[B].km_per_pct === null, j(r.cars[B]));
  check('car C, on no plate of ours, says so', r.cars[C].no_plate === true);
  check('seven checks are too few to publish one', r.check === null && r.checks_needed === 10);
  for (let i = 0; i < 4; i++) await day(A, 'CARA', `2026-12-0${3 + i}T00:00:00Z`, 30 + i, { km: 132 });
  const r2 = await learnRanges({ q, now });
  check('eleven are enough, and the error is measured', r2.check && r2.check.cars === 1 && r2.check.stretches === 11 && r2.check.median_error_pct > 0 && r2.check.median_error_pct < 10, j(r2.check));
  const [f] = await q(`SELECT fleet_id FROM vehicle WHERE plate = 'CARA'`);
  check('a reader of one fleet gets the check on that fleet\'s cars only', j(r2.checks[f.fleet_id]) === j(r2.check) && Object.entries(r2.checks).every(([k, v]) => k === f.fleet_id || v === null), j(r2.checks));
  await q(`UPDATE charging_session SET plate_basis = 'nearest_trip', soc_start = 5`);
  const r3 = await learnRanges({ q, now });
  check('a level from a guessed car is not used, and the charge still cuts', r3.cars[A].samples === 11 && near(r3.cars[A].used, 330), j(r3.cars[A]));
  await db.close();
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
