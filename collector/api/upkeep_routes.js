/* SERVICE DUE AND SPARE PARTS: what they read and what a person saves.
   ─────────────────────────────────────────────────────────────────────────
   docs/RUN-PLAN.md, cars and upkeep; sql/schema_v188.sql. The figures are
   api/upkeep_service.js and api/upkeep_parts.js; this file takes what is typed.

     GET  /api/upkeep/service       every car with its kilometers, and what is due
     POST /api/upkeep/km            kilometers read on the dashboards, one or many
     POST /api/upkeep/km/sheet      the same from a spreadsheet
     GET  /api/upkeep/km/trackers   the trackers' counters held against what people
                                    read, and which may be accepted (api/km_trackers.js)
     POST /api/upkeep/km/accept     those counters taken as the readings of this month
     POST /api/upkeep/km/undo       one reading taken back
     GET  /api/export/car-km.xlsx   the empty list, with our plates in it
     POST /api/upkeep/rule          how often a kind of work is due
     POST /api/upkeep/done          when it was last done, if no visit says so
     POST /api/upkeep/done/undo     taken back
     GET  /api/upkeep/parts …       api/upkeep_parts.js

   Every save is a check first (dry_run unless false) and nothing is edited. */
import express from 'express';
import { costHands, no, missing, clash, text, reason, isDay, day, id, blank } from './cost_routes.js';
import { readCars } from '../src/car_file.js';
import { readTable, MAX_STATEMENT } from '../src/salik_statement.js';
import { KM_FIELDS, proposeKm, readKmRows } from '../src/km_sheet.js';
import { dubaiIso } from '../src/util.js';
import { Workbook } from '../src/xlsx_write.js';
import { stampWorkbook, exportStamp } from './access/watermark.js';
import { DUE_WORK, serviceState, readings, daysFrom } from './upkeep_service.js';
import { partRoutes } from './upkeep_parts.js';
import { A_DAY, TRACKERS, trackerState } from './km_trackers.js';

const BODY = express.raw({ type: ['text/csv', 'application/vnd.ms-excel', 'application/octet-stream', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'], limit: MAX_STATEMENT });
const some = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`; const km0 = (n) => `${Number(n).toLocaleString('en-US')} km`;

export function upkeepRoutes(app, { q, wrap, tx }) {
  const { read, write, run, oneAtATime } = costHands({ q, wrap, tx });
  const fleetOf = (req) => { const f = req.query.fleet; return typeof f === 'string' && f.trim() ? f.trim() : null; };
  const lock = (tq) => tq(`SELECT pg_advisory_xact_lock(hashtext('upkeep'))`);
  const kindOf = (v) => { const w = DUE_WORK.find((x) => x.code === String(v || '')); if (!w) no('Choose the kind of work.'); return w; };
  const carFor = async (tq, plate, fleet) => {
    const { carNamed } = await readCars(tq); const c = carNamed(String(plate || '').toUpperCase().replace(/[\s-]/g, ''));
    if (!c || (fleet && c.fleet_id !== fleet)) missing(`${plate || 'That plate'} is not on our car list${fleet ? ' for your fleet' : ''}. Check the plate.`); if (c.end) clash(`${c.plate} has left us, so nothing is due on it.`); return c;
  };

  app.get('/api/upkeep/service', read(async (req) => {
    const s = await serviceState(q, { today: dubaiIso(), fleet: fleetOf(req) }); const models = [...new Map(s.cars.filter((c) => c.make && c.model).map((c) => [`${c.make}|${c.model}`.toLowerCase(), { make: c.make, model: c.model }])).values()].sort((a, b) => `${a.make} ${a.model}`.localeCompare(`${b.make} ${b.model}`));
    return { ...s, rules: s.rules.filter((r) => !r.retired), works: DUE_WORK.map(({ code, label }) => ({ code, label })), models: models.map((m) => ({ ...m, cars: s.cars.filter((c) => c.make === m.make && c.model === m.model).length })), columns: KM_FIELDS.map(({ key, label, need }) => ({ key, label, need })) };
  }));

  /* ── kilometers ────────────────────────────────────────────────────────
     A number lower than one read before, higher than one read after, or more
     than a car can drive in that time is asked about: saved only with a reason.
     One wrong box does not lose the other forty. */
  /* `counted`: the rows came from the tracker by /km/accept below. What a page
     sends as typed is a person's reading whatever else it says. */
  const saveKm = async (tq, rows, by, { fleet, sheet = null, counted = false }) => {
    const today = dubaiIso(); const { carNamed } = await readCars(tq); const all = (await readings(tq)).filter((r) => r.how !== 'tracker'); const saved = []; const left = []; let same = 0; const seen = new Set();
    for (const [i, r] of rows.entries()) {
      const typed = String(r.plate || '').toUpperCase().replace(/[\s-]/g, ''); const say = (why, ask = false) => left.push({ row: r.row ?? i + 1, plate: typed || null, why, ask });
      if (r.bad?.length) { say(r.bad.join('; ')); continue; }
      const c = carNamed(typed); if (!c || (fleet && c.fleet_id !== fleet)) { say(`${typed || 'That plate'} is not on our car list`); continue; } if (c.end) { say(`${c.plate} has left us`); continue; }
      if (seen.has(c)) { say(`${c.plate} is on it twice`); continue; } seen.add(c);
      const s = String(r.km ?? '').trim().replace(/,/g, ''); if (!/^\d{1,7}(\.\d)?$/.test(s) || !(Number(s) > 0)) { say(`“${String(r.km ?? '').trim() || 'nothing'}” is not a number of kilometers`); continue; } const km = Number(s);
      const on = blank(r.on_day) ? today : String(r.on_day); if (!isDay(on)) { say('its day is not a date'); continue; } if (on > today) { say('its day is in the future'); continue; }
      const mine = all.filter((x) => (x.car_id != null ? x.car_id === c.id : carNamed(x.plate) === c)); if (mine.some((x) => ['typed', 'accepted'].includes(x.how) && x.day === on && x.km === km)) { same += 1; continue; }
      const before = mine.filter((x) => x.day <= on).sort((a, b) => (b.day < a.day ? -1 : b.day > a.day ? 1 : b.km - a.km))[0]; const after = mine.filter((x) => x.day > on).sort((a, b) => (a.day < b.day ? -1 : 1))[0]; const why = text(r.why, 'The note', 200);
      const odd = before && km < before.km ? `it is lower than ${km0(before.km)} on ${before.day}` : before && km - before.km > A_DAY * (daysFrom(before.day, on) + 1) ? `it is ${km0(Math.round(km - before.km))} more than on ${before.day}` : after && km > after.km ? `it is higher than ${km0(after.km)} on ${after.day}` : !before && km > 700000 ? 'it is very high' : null;
      if (odd && counted) { say(`${km0(km)}: ${odd}`); continue; }
      if (odd && (why || '').length < 3) { say(`${km0(km)}: ${odd}. Correct it, or say why it is right`, true); continue; }
      await tq(`INSERT INTO car_km (car_id, plate, fleet_id, on_day, km, why, sheet_name, entered_by, source, counted_at) VALUES ($1,$2,$3,$4::date,$5::numeric,$6,$7,$8,$9,$10::timestamptz)`, [c.id, c.plate, c.fleet_id, on, String(km), why, sheet, by, counted ? r.source : null, counted ? r.counted_at : null]); saved.push({ plate: c.plate, km, on_day: on, was: before ? before.km : null });
    }
    return { saved, left, same };
  };
  const told = ({ saved, left, same }, dry) => [`${some(saved.length, 'car')} ${dry ? 'would be' : saved.length === 1 ? 'is' : 'are'} saved`, same ? `${same} already in` : null, left.length ? `${left.length} not saved` : null].filter(Boolean).join(', ').concat('.');
  app.post('/api/upkeep/km', write(async (tq, b, by, { fleet, dry }) => {
    const rows = Array.isArray(b.rows) ? b.rows.slice(0, 500) : [b]; const asked = rows.filter((r) => r && !blank(r.km)); if (!asked.length) no('Type the kilometers of at least one car.');
    await lock(tq); const out = await saveKm(tq, asked, by, { fleet });
    if (!out.saved.length && !out.same) clash(`Nothing was saved. ${out.left[0].plate ? `${out.left[0].plate}: ` : ''}${out.left[0].why}.`, { left: out.left });
    return { ...out, sentence: told(out, dry) };
  }));
  /* ── the trackers' counters ────────────────────────────────────────────
     Compared first, accepted after (api/km_trackers.js). What is saved is the
     count that was on the screen, named by its minute: a counter that moved on
     while somebody read the list does not put another number in its place. The
     number itself is read here again and never taken from the page. */
  app.get('/api/upkeep/km/trackers', read((req) => trackerState(q, { today: dubaiIso(), fleet: fleetOf(req) })));
  app.post('/api/upkeep/km/accept', write(async (tq, b, by, { fleet, dry }) => {
    const rows = (Array.isArray(b.rows) ? b.rows : []).filter((r) => r && typeof r === 'object').slice(0, 500); if (!rows.length) no('Choose at least one car.');
    await lock(tq); const s = await trackerState(tq, { today: dubaiIso(), fleet }); const can = new Map(s.ready.map((r) => [r.plate, r])); const why = new Map(s.left.map((r) => [r.plate, r.why])); const take = []; const left = [];
    for (const [i, r] of rows.entries()) {
      const plate = String(r.plate || '').toUpperCase().replace(/[\s-]/g, ''); const c = can.get(plate); const say = (w) => left.push({ row: i + 1, plate: plate || null, why: w });
      if (!c || !TRACKERS[r.source] || r.source !== c.source) { say(why.get(plate) || 'it was read this month already, or is not on our car list'); continue; }
      if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,6})?Z$/.test(String(r.at || ''))) { say('nobody said which count of its tracker'); continue; }
      const [k] = await tq(`SELECT round(odometer::numeric)::int AS km, to_char(captured_at AT TIME ZONE 'Asia/Dubai', 'YYYY-MM-DD') AS day FROM telemetry_snapshot WHERE plate = $1 AND source = $2 AND captured_at = $3::timestamptz AND odometer > 0 AND captured_at > now() - interval '30 hours' LIMIT 1`, [plate, r.source, r.at]);
      if (!k) { say('that count of its tracker is gone. Open the page again'); continue; } take.push({ row: i + 1, plate, km: k.km, on_day: k.day, source: r.source, counted_at: r.at });
    }
    const out = await saveKm(tq, take, by, { fleet, counted: true }); left.push(...out.left); if (!out.saved.length && !out.same) clash(`Nothing was saved. ${left[0].plate ? `${left[0].plate}: ` : ''}${left[0].why}.`, { left });
    return { ...out, left, sentence: told({ ...out, left }, dry) };
  }));
  app.post('/api/upkeep/km/sheet', BODY, wrap((req, res) => {
    let b; try { b = JSON.parse(String(req.query.about || '{}')); } catch { b = {}; }
    return run(req, res, b, async (tq, _b, by, { fleet, dry }) => {
      const bytes = Buffer.isBuffer(req.body) ? req.body : null; if (!bytes?.length) no('The file arrived empty. Choose a CSV or an Excel file.');
      const name = text(String(b.name || '').split(/[\\/]/).pop(), 'The file name', 200) || 'kilometers'; const table = readTable(bytes, { sheet: b.sheet || null }); if (table.refused) no(table.refused.replace('Download the statement as', 'Save the list as'));
      const guess = proposeKm(table.rows); const file = { name, sheet: table.sheet, sheets: table.sheets, rows: table.rows.slice(guess.header + 1).filter((r) => r.some((c) => c != null && String(c).trim() !== '')).length, guess }; if (!b.map) return { step: 'columns', file };
      const map = { ...guess, ...b.map, columns: { ...guess.columns, ...(b.map.columns || {}) } }; const got = readKmRows(table.rows, map); if (got.refused) no(got.refused, { file, step: 'columns' });
      await lock(tq); const day0 = isDay(b.on_day) ? b.on_day : null; const out = await saveKm(tq, got.rows.map((r) => ({ ...r, on_day: r.day || day0 })), by, { fleet, sheet: name });
      return { step: 'read', file, map, read: got.rows.length, empty: got.empty, ...out, checks: [{ ok: !out.left.length, text: out.left.length ? `${some(out.left.length, 'row is', 'rows are')} not taken, each with its reason below.` : 'Every row was understood.' }, ...(got.empty ? [{ ok: true, text: `${some(got.empty, 'car has', 'cars have')} an empty box and ${got.empty === 1 ? 'stays as it is' : 'stay as they are'}.` }] : [])], sentence: told(out, dry) };
    });
  }));
  const undone = (table, what) => async (tq, b, by, { fleet }) => {
    const [r] = await tq(`SELECT id, plate, fleet_id, undone_by FROM ${table} WHERE id = $1::bigint FOR UPDATE`, [id(b.id, 'That line')]); if (!r || (fleet && r.fleet_id !== fleet)) missing('There is no such line.'); if (r.undone_by) clash('It was already taken back.');
    await tq(`UPDATE ${table} SET undone_by = $2, undone_at = clock_timestamp(), undone_why = $3 WHERE id = $1`, [r.id, by, reason(b.why, 'Say why it is taken back.')]); return { id: Number(r.id), sentence: `${what} of ${r.plate} is taken back. The one before it stands again.` };
  };
  app.post('/api/upkeep/km/undo', write(undone('car_km', 'The kilometers')));
  app.post('/api/upkeep/done/undo', write(undone('service_done', 'The last service')));

  app.get('/api/export/car-km.xlsx', wrap(async (req, res) => {
    const s = await serviceState(q, { today: dubaiIso(), fleet: fleetOf(req) }); const wb = new Workbook(); const w = wb.sheet('Kilometers', { widths: [12, 30, 16, 14, 14, 30] });
    w.header(['Plate', 'Car', 'Kilometers now', 'Day it was read', 'Last kilometers', 'Last read on'], ['text', 'text', 'int', 'date', 'int', 'date']);
    for (const c of s.cars) w.row([c.plate, c.name || '', null, null, c.km?.read ?? null, c.km?.day ?? null]);
    stampWorkbook(wb, exportStamp(req), { what: 'The kilometers of every car', asked: req.query }); const buf = wb.toBuffer(); res.set('Cache-Control', 'private, no-store'); res.setHeader('content-type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'); res.setHeader('content-disposition', `attachment; filename="kilometers-${s.today}.xlsx"`); res.setHeader('content-length', String(buf.length)); return res.end(buf);
  }));

  /* ── the rules ─────────────────────────────────────────────────────── */
  app.post('/api/upkeep/rule', write(async (tq, b, by, { fleet, dry }) => {
    if (fleet) no('A rule stands for both fleets. Your access covers one.'); await lock(tq); const w = kindOf(b.work_type); const today = dubaiIso();
    const whole = (v, what, lo, hi) => { if (blank(v)) return null; const n = Number(String(v).replace(/,/g, '')); if (!Number.isInteger(n) || n < lo || n > hi) no(`${what} is a whole number from ${lo.toLocaleString('en-US')} to ${hi.toLocaleString('en-US')}.`); return n; };
    const make = text(b.make, 'The make', 80); const model = text(b.model, 'The model', 80); if (Boolean(make) !== Boolean(model)) no('Choose the model from the list, or all cars.');
    const before = await serviceState(tq, { today }); if (model && !before.cars.some((c) => c.make?.toLowerCase() === make.toLowerCase() && c.model?.toLowerCase() === model.toLowerCase())) missing(`No car of ours is a ${make} ${model}.`);
    const stop = b.stop === true; const never = b.not_needed === true; const km = whole(b.every_km, 'The kilometers', 500, 200000); const months = whole(b.every_months, 'The months', 1, 120); const forWhom = model ? `${make} ${model}` : 'all cars';
    const had = before.rules.find((r) => r.work_type === w.code && !r.retired && (r.model || '').toLowerCase() === (model || '').toLowerCase() && (r.make || '').toLowerCase() === (make || '').toLowerCase());
    if (stop && !had) clash(`There is no rule for ${w.label.toLowerCase()} of ${forWhom}.`); if (never && !model) no('Choose the model that does not need it.'); if (!stop && !never && km == null && months == null) no('Type the kilometers, the months, or both.');
    if (had && !stop && had.not_needed === never && had.every_km === km && had.every_months === months) clash('That is the rule already.');
    await tq(`INSERT INTO service_rule (work_type, make, model, every_km, every_months, retired, not_needed, why, set_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`, [w.code, make, model, stop || never ? null : km, stop || never ? null : months, stop, !stop && never, reason(b.why, 'Say where it comes from, for example the maker’s book.'), by]);
    const after = await serviceState(tq, { today }); const of = (s) => s.due.filter((d) => d.work_type === w.code); const n = (l, x) => l.filter((d) => d.state === x).length; const l = of(after); const often = [km ? `every ${km0(km)}` : null, months ? `every ${some(months, 'month')}` : null].filter(Boolean).join(' or ');
    return { work_type: w.code, late: n(l, 'late'), soon: n(l, 'soon'), unknown: n(l, 'unknown'), sentence: `${stop ? `${w.label}, ${forWhom}: the rule is gone${model ? ' and the one for all cars stands' : ''}` : never ? `${forWhom} ${dry ? 'would not need' : 'does not need'} ${w.label.toLowerCase()}` : `${w.label}, ${forWhom}: ${often}${km && months ? ', whichever comes first' : ''}`}. ${l.length ? `It holds for ${some(l.length, 'car')}: ${n(l, 'late') || 'none'} late, ${n(l, 'soon') || 'none'} due soon, ${n(l, 'unknown') || 'none'} not known.` : 'No car has a rule for it then.'}` };
  }));

  /* ── the last time, for a car serviced before this list ─────────────── */
  app.post('/api/upkeep/done', write(async (tq, b, by, { fleet }) => {
    await lock(tq); const w = kindOf(b.work_type); const c = await carFor(tq, b.plate, fleet); const today = dubaiIso(); const on = day(b.on_day, 'The day it was done'); if (on > today) no('That day is in the future.');
    const s = blank(b.km) ? null : String(b.km).trim().replace(/,/g, ''); if (s != null && (!/^\d{1,7}(\.\d)?$/.test(s) || !(Number(s) > 0))) no('The kilometers are digits. Leave the box empty if nobody knows.');
    const st = await serviceState(tq, { today, fleet }); const had = st.due.find((d) => d.plate === c.plate && d.work_type === w.code); const car = st.cars.find((x) => x.plate === c.plate);
    if (had?.last && had.last.day >= on) clash(`${c.plate} already has a later one, on ${had.last.day}${had.last.visit_id ? ` (garage visit ${had.last.visit_id})` : ''}.`); if (s != null && car?.km && Number(s) > car.km.read && on <= car.km.day) no(`${c.plate} showed ${km0(car.km.read)} on ${car.km.day}, so it was not at ${km0(s)} before that.`);
    await tq(`INSERT INTO service_done (car_id, plate, fleet_id, work_type, on_day, km, why, entered_by) VALUES ($1,$2,$3,$4,$5::date,$6::numeric,$7,$8)`, [c.id, c.plate, c.fleet_id, w.code, on, s, reason(b.why, 'Say how you know, for example the sticker or the service book.'), by]);
    const d = (await serviceState(tq, { today, fleet })).due.find((x) => x.plate === c.plate && x.work_type === w.code); const next = !d ? null : d.state === 'unknown' ? d.why : d.left_km != null && (d.due_by_months == null || d.about) ? (d.left_km < 0 ? `It is ${d.at_least ? 'at least ' : ''}${km0(-d.left_km)} late` : `It is due in ${d.at_least ? 'at most' : 'about'} ${km0(d.left_km)}`) : d.due_on ? (d.left_days < 0 ? `It was due on ${d.due_on}` : `It is due on ${d.due_on}`) : null;
    return { plate: c.plate, sentence: `${w.label} of ${c.plate}, last done on ${on}${s ? ` at ${km0(s)}` : ''}.${next ? ` ${next}.` : ' No rule says how often it is due.'}` };
  }));

  partRoutes(app, { q, wrap, tx, read, write, oneAtATime, fleetOf });
}
