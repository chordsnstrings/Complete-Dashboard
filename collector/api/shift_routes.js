/* THE SHIFT PLAN: /api/shift/* (api/shift_plan.js reads and judges a day,
   sql/schema_v185.sql holds it, api/public/shiftplan.js is the page).
   ─────────────────────────────────────────────────────────────────────────
   RUN (docs/RUN-PLAN.md), 2026-12-28. Every save is a check first: the whole save
   is made and rolled back unless dry_run is false, so what the page shows before
   Save is what the database would take. Two people planning at the same time take
   turns on a day (a lock on that day), or both would be told a car is free.

   WHO MAY WRITE. Present rights only, no new one: garage.record (Operations and
   the Technician, who know which cars can go out) or drivers.categorise
   (Operations and HR, who know which drivers can). The Dispatcher reads. */
import { payForms, no, missing, clash, text, reason, isDay, day as aDay, id as anId, blank, personOf } from './pay_form.js';
import { readDay, dayBody, checkRow, fromLast, fromDay, fromUsual, takeList, planned, everyChange, shiftTimes, timesOn, hoursOf, plusDays, usualCars } from './shift_plan.js';
import { garageBoardSql } from './garage_sql.js';
import { peopleNames } from './people_routes.js';
import { Workbook } from '../src/xlsx_write.js';
import { exportStamp, stampWorkbook } from './access/watermark.js';
import { dubaiIso } from '../src/util.js';

const AHEAD = 60;
const SOURCE = { last: 'who had each car last', yesterday: 'the day before', last_week: 'the same day last week', usual: 'each driver’s usual car' };
const n_ = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const say = (d) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });

export function shiftRoutes(app, { q, wrap, tx }) {
  const { fleetOf, read, write } = payForms({ q, wrap, tx, unique: { shift_plan_person_uq: 'That driver was put on a car for the same shift a moment ago.', usual_car_person_uq: 'That driver has a usual car already.', shift_times_day_uq: 'Shift times from that day are already recorded. Take them back first.' } });
  const dayOf = (v, fallback) => { const s = String(v ?? '').trim(); if (!s) return fallback; if (!isDay(s)) no('The day must be a real date.'); return s; };
  const namesOf = async (fleet) => { if (!fleet) return null; const l = await peopleNames(q, { fleet }); return l ? new Set(l.map((p) => p.person_id)) : null; };
  const lock = (tq, day) => tq(`SELECT pg_advisory_xact_lock(hashtext('shift_plan'), hashtext($1))`, [day]);
  /* A plan is for what is still to come: a finished day shows what was planned. */
  const open = (d) => { if (d.day > plusDays(d.today, AHEAD)) no(`Plan up to ${AHEAD} days ahead.`); if (Math.max(...d.t.shifts.map((s) => hoursOf(d.day, s).to)) <= d.now) clash(`${say(d.day)} is over, so its plan stays as it was.`); };
  const put = (tq, r, by) => tq(`INSERT INTO shift_plan (day, shift, plate, fleet_id, person_id, how, asked, why, entered_by) VALUES ($1::date, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id::int AS id`, [r.day, r.shift, r.plate, r.fleet_id, r.person_id, r.how, r.asked || null, r.why || null, by]).then((x) => x[0].id);
  const back = (tq, ids, by, why) => tq(`UPDATE shift_plan SET undone_by = $2, undone_at = now(), undone_why = $3 WHERE id = ANY($1::bigint[]) AND undone_at IS NULL RETURNING id`, [ids, by, why]);

  app.get('/api/shift/day', read(async (req) => {
    const fleet = fleetOf(req); const today = dubaiIso();
    const [d, names] = await Promise.all([readDay(q, { day: dayOf(req.query.day, today), fleet }), namesOf(fleet)]);
    return dayBody(d, { names });
  }));

  /* A week is what was typed, car by car: seven days of bookings would answer a
     question the day view answers better. */
  app.get('/api/shift/week', read(async (req) => {
    const fleet = fleetOf(req); const today = dubaiIso(); const from = dayOf(req.query.from, today); const days = Array.from({ length: 7 }, (_, i) => plusDays(from, i));
    const [rows, board, times] = await Promise.all([planned(q, from, days[6], fleet), q(garageBoardSql, [fleet, today, null]), shiftTimes(q)]);
    const cars = new Map(board.map((c) => [c.plate, { plate: c.plate, fleet_id: c.fleet_id, name: [c.year, c.make, c.model].filter(Boolean).join(' ') || null, days: {} }]));
    for (const r of rows) { const c = cars.get(r.plate) || { plate: r.plate, fleet_id: r.fleet_id, name: null, days: {} }; (c.days[r.day] ||= []).push({ id: r.id, person_id: r.person_id, name: r.name, shift: r.shift }); cars.set(r.plate, c); }
    const names = Object.fromEntries(days.flatMap((d) => timesOn(times, d).shifts).map((s) => [s.code, s.name]));
    return { from, to: days[6], today, fleet, days: days.map((d) => { const l = rows.filter((r) => r.day === d); return { day: d, drivers: new Set(l.map((r) => r.person_id)).size, cars: new Set(l.map((r) => r.plate)).size }; }), shifts: Object.entries(names).map(([code, name]) => ({ code, name })), cars: [...cars.values()].sort((a, b) => (a.plate < b.plate ? -1 : 1)) };
  }));

  app.get('/api/shift/changes', read(async (req) => { const day = dayOf(req.query.day, dubaiIso()); return { day, rows: await everyChange(q, day, fleetOf(req)) }; }));

  /* The times, every one ever set, and each driver's usual car. */
  app.get('/api/shift/settings', read(async (req) => {
    const fleet = fleetOf(req); const [times, usual, names] = await Promise.all([shiftTimes(q), usualCars(q), namesOf(fleet)]); const today = dubaiIso();
    return { today, now: timesOn(times, today), times, usual: usual.filter((u) => !names || names.has(u.person_id)) };
  }));

  /* ONE DRIVER ON ONE CAR. A stop is refused with every reason at once. What is
     only a question comes back as `asks`; sent again with agreed: true it is
     saved and the question stays on the row. `replaces` moves a driver or a car:
     the old row is taken back in the same save. */
  app.post('/api/shift/row', write(async (tq, b, by, { fleet }) => {
    const day = aDay(b.day, 'The day'); await lock(tq, day);
    const d = await readDay(tq, { day, fleet, light: true }); open(d);
    const plate = String(b.plate || '').trim().toUpperCase(); if (!plate) no('Choose the car.'); if (blank(b.person_id)) no('Choose the driver.');
    const person = await personOf(tq, b.person_id); const r = { day, plate, shift: String(b.shift || ''), person_id: person.id };
    const gone = blank(b.replaces) ? null : d.rows.find((x) => x.id === Number(b.replaces)); if (!blank(b.replaces) && !gone) missing('The row this replaces is not on the plan any more. Load the page again.');
    const { stops, asks } = checkRow(d, r, d.rows.filter((x) => x !== gone));
    if (stops.length) clash(stops.join(' '), { stops });
    /* Asked at the check already: what a person is shown before Save is what
       Save does (found by the page suite: the question came only after it). */
    if (asks.length && b.agreed !== true) clash(`${asks.join(' ')} Say that it is right to save it.`, { asks });
    if (gone) await back(tq, [gone.id], by, gone.person_id === r.person_id ? `Moved to ${plate}` : `${person.name} instead`);
    const s = d.t.shifts.find((x) => x.code === r.shift);
    const id = await put(tq, { ...r, fleet_id: d.cars.get(plate)?.fleet_id || null, how: 'typed', asked: asks.join(' ') || null, why: text(b.why, 'The note') }, by);
    return { id, asks, sentence: `${person.name} is on ${plate} for the ${s.name.toLowerCase()} shift of ${say(day)}.` };
  }));

  app.post('/api/shift/undo', write(async (tq, b, by, { fleet }) => {
    const why = reason(b.why);
    if (blank(b.id)) { const day = aDay(b.day, 'The day'); await lock(tq, day); const d = { day, today: dubaiIso(), now: Date.now(), t: timesOn(await shiftTimes(tq), day) }; open(d);
      const rows = await planned(tq, day, day, fleet); if (!rows.length) missing('Nothing is planned on that day.'); await back(tq, rows.map((r) => r.id), by, why);
      return { taken: rows.length, sentence: `The plan of ${say(day)} is taken back: ${n_(rows.length, 'row')}.` }; }
    const [r] = await tq(`SELECT to_char(day, 'YYYY-MM-DD') AS day, plate, undone_at FROM shift_plan WHERE id = $1::bigint`, [anId(b.id, 'That row')]);
    if (!r) missing('There is no such row on the plan.'); if (r.undone_at) clash('That row was already taken back.');
    open({ day: r.day, today: dubaiIso(), now: Date.now(), t: timesOn(await shiftTimes(tq), r.day) });
    await back(tq, [Number(b.id)], by, why); return { taken: 1, sentence: `Taken off ${r.plate}.` };
  }));

  /* A WHOLE DAY AT ONCE, from what is known. Rows with a stop or a question are
     left out and named with the reason; what is planned already stays. */
  app.post('/api/shift/fill', write(async (tq, b, by, { fleet }) => {
    const day = aDay(b.day, 'The day'); const from = String(b.from || ''); if (!SOURCE[from]) no('Say what the day starts from.'); await lock(tq, day);
    const d = await readDay(tq, { day, fleet, light: true }); open(d);
    const list = from === 'last' ? await fromLast(tq, d) : from === 'usual' ? fromUsual(d) : await fromDay(tq, d, plusDays(day, from === 'yesterday' ? -1 : -7));
    const { add, left } = takeList(d, list);
    if (!add.length && !left.length) missing(list.length ? 'All of it is on this day already.' : from === 'last' ? 'No booking and no handover of the last 7 days says who had a car.' : from === 'usual' ? 'No driver has a usual car yet.' : `Nothing is planned on ${say(plusDays(day, from === 'yesterday' ? -1 : -7))}.`);
    /* Nothing to save is said as that, with the first reasons, not "0 drivers". */
    if (!add.length) clash(`Nobody is added: ${n_(left.length, 'row')} left out. ${left.slice(0, 4).map((l) => `${l.name} on ${l.plate}: ${l.why}`).join(' ')}${left.length > 4 ? ` And ${left.length - 4} more.` : ''}`, { left });
    await tq(`INSERT INTO shift_plan (day, shift, plate, fleet_id, person_id, how, entered_by) SELECT $2::date, x.shift, x.plate, x.fleet_id, x.person_id, $3, $4 FROM jsonb_to_recordset($1::jsonb) AS x(shift text, plate text, fleet_id text, person_id bigint)`, [JSON.stringify(add), day, from, by]);
    return { from: SOURCE[from], add, left, kept: d.rows.filter((r) => !fleet || r.fleet_id === fleet).length, sentence: `${n_(add.length, 'driver')} put on ${say(day)}, from ${SOURCE[from]}.` };
  }));

  /* THE USUAL CAR: one a driver. A new one takes the old one back. Everybody at
     once from a planned day, so nobody types it. */
  app.post('/api/shift/usual', write(async (tq, b, by) => {
    const today = dubaiIso(); const now = await usualCars(tq); const had = new Map(now.map((u) => [u.person_id, u]));
    const off = (ids, why) => tq(`UPDATE usual_car SET undone_by = $2, undone_at = now(), undone_why = $3 WHERE id = ANY($1::bigint[]) AND undone_at IS NULL`, [ids, by, why]);
    if (!blank(b.undo)) { const u = now.find((x) => x.id === Number(b.undo)); if (!u) missing('That usual car is not in force any more.'); await off([u.id], reason(b.why)); return { sentence: `${u.name} has no usual car now.` }; }
    let rows;
    if (!blank(b.from_day)) { const day = aDay(b.from_day, 'The day'); const seen = new Set(); rows = (await planned(tq, day, day)).filter((r) => !seen.has(r.person_id) && seen.add(r.person_id)); if (!rows.length) missing('Nothing is planned on that day.'); }
    else { const p = await personOf(tq, b.person_id); const plate = String(b.plate || '').trim().toUpperCase(); const [c] = await tq(garageBoardSql, [null, today, plate || '-']); if (!c) no('Choose a car we have today.');
      const t = timesOn(await shiftTimes(tq), today); if (!t.shifts.some((s) => s.code === b.shift)) no('Choose the shift.'); rows = [{ person_id: p.id, name: p.name, plate, shift: b.shift, fleet_id: c.fleet_id }]; }
    const fresh = rows.filter((r) => { const u = had.get(r.person_id); return !(u && u.plate === r.plate && u.shift === r.shift); });
    if (!fresh.length) clash(rows.length === 1 ? `${rows[0].plate} is the usual car already.` : 'Each of them has that usual car already.');
    const old = fresh.map((r) => had.get(r.person_id)?.id).filter(Boolean); if (old.length) await off(old, 'Another usual car was set');
    await tq(`INSERT INTO usual_car (person_id, plate, shift, fleet_id, entered_by) SELECT x.person_id, x.plate, x.shift, x.fleet_id, $2 FROM jsonb_to_recordset($1::jsonb) AS x(person_id bigint, plate text, shift text, fleet_id text)`, [JSON.stringify(fresh.map((r) => ({ person_id: r.person_id, plate: r.plate, shift: r.shift, fleet_id: r.fleet_id }))), by]);
    return { set: fresh.length, changed: old.length, sentence: fresh.length === 1 ? `${fresh[0].plate} is the usual car of ${fresh[0].name || had.get(fresh[0].person_id)?.name || 'the driver'}.` : `${n_(fresh.length, 'driver')} now ${fresh.length === 1 ? 'has' : 'have'} a usual car.` };
  }));

  /* THE TIMES, FROM A DAY ON. The day is today or later: a day already worked
     keeps the hours it was worked under. Two shifts may not overlap, or one
     booking would belong to both. */
  app.post('/api/shift/times', write(async (tq, b, by) => {
    const today = dubaiIso(); const all = await shiftTimes(tq);
    if (!blank(b.undo)) { const t = all.find((x) => x.id === Number(b.undo)); if (!t) missing('Those times are not in force any more.'); if (t.from < today) clash('They have been in force, so days were planned under them. Set new times from a day instead.');
      await tq(`UPDATE shift_times SET undone_by = $2, undone_at = now(), undone_why = $3 WHERE id = $1`, [t.id, by, reason(b.why)]); return { sentence: 'Those times are taken back.' }; }
    const from = aDay(b.from_day, 'The first day'); if (from < today) no('Choose today or a later day.'); const why = reason(b.why);
    const list = Array.isArray(b.shifts) ? b.shifts : []; if (!list.length || list.length > 3) no('Give one to three shifts.');
    const CODES = ['day', 'night', 'third']; const shifts = list.map((s, i) => { const name = text(s?.name, 'The name of the shift', 20); if (!name) no('Give each shift a name.');
      for (const k of ['starts', 'ends']) if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(String(s?.[k] || ''))) no(`Say when the ${name.toLowerCase()} shift ${k === 'starts' ? 'starts' : 'ends'}.`);
      return { code: CODES[i], name, starts: s.starts, ends: s.ends }; });
    if (new Set(shifts.map((s) => s.name.toLowerCase())).size !== shifts.length) no('Two shifts have the same name.');
    const spans = shifts.map((s) => ({ ...s, ...hoursOf('2026-01-02', s) })).sort((x, y) => x.from - y.from);
    spans.forEach((s, i) => { const next = i + 1 < spans.length ? spans[i + 1].from : spans[0].from + 864e5; if (s.to > next) no(`The ${s.name.toLowerCase()} shift ends after the next one starts.`); });
    const [r] = await tq(`INSERT INTO shift_times (from_day, shifts, why, set_by) VALUES ($1::date, $2::jsonb, $3, $4) RETURNING id::int AS id`, [from, JSON.stringify(shifts), why, by]);
    return { id: r.id, shifts, sentence: `From ${say(from)}: ${shifts.map((s) => `${s.name} ${s.starts} to ${s.ends}`).join(', ')}.` };
  }));

  app.get('/api/export/shift-plan.xlsx', wrap(async (req, res) => {
    const fleet = fleetOf(req); const day = isDay(String(req.query.day || '')) ? String(req.query.day) : dubaiIso(); const [d, names] = await Promise.all([readDay(q, { day, fleet }), namesOf(fleet)]); const b = dayBody(d, { names });
    const nm = (c) => b.shifts.find((s) => s.code === c)?.name || c; const wb = new Workbook();
    const a = wb.sheet('Plan', { widths: [12, 26, 10, 12, 30, 46, 60] }); a.text(`Shift plan for ${say(day)}`, 'title'); a.header(['Plate', 'Car', 'Fleet', 'Shift', 'Driver', 'What happened', 'To look at'], Array(7).fill('text'));
    for (const c of b.cars) { for (const r of c.planned) a.row([c.plate, c.name, c.fleet_id, nm(r.shift), r.name, r.outcome?.text || '', r.problems.join(' ')]); if (!c.planned.length) a.row([c.plate, c.name, c.fleet_id, '', c.can_work ? 'Nobody' : 'Cannot go out', '', c.stops.join(' ')]); }
    const f = wb.sheet('Free cars', { widths: [12, 26, 12, 30, 14] }); f.header(['Plate', 'Car', 'Fleet', 'Last driver', 'Last day'], ['text', 'text', 'text', 'text', 'date']); for (const c of b.cars.filter((x) => x.can_work && !x.planned.length)) f.row([c.plate, c.name, c.fleet_id, c.last?.name || '', c.last?.on || null]);
    const p = wb.sheet('Drivers with no car', { widths: [32, 14, 14, 14, 44] }); p.header(['Driver', 'Usual car', 'Last car', 'Last day', 'Note'], ['text', 'text', 'text', 'date', 'text']); for (const x of b.no_car) p.row([x.name, x.usual_plate || '', x.last_plate || '', x.last_day, x.recent ? '' : 'No booking in the last 30 days']); for (const x of b.cannot) p.row([x.name, x.usual_plate || '', x.last_plate || '', x.last_day, x.why]);
    stampWorkbook(wb, exportStamp(req), { what: `The shift plan of ${say(day)}`, asked: req.query }); const buf = wb.toBuffer();
    res.set({ 'Cache-Control': 'private, no-store', 'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'Content-Disposition': `attachment; filename="shift-plan-${day}.xlsx"`, 'Content-Length': String(buf.length) }); return res.end(buf);
  }));
}
