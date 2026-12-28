/* ADD A CAR: one by one, or a spreadsheet of new ones; and a car's new plate.
   ─────────────────────────────────────────────────────────────────────────
   docs/RUN-PLAN.md, cars; sql/schema_v187.sql car_added; the page is
   api/public/addcar.js. api/car_add.js is the one way a car is added.

     GET  /api/fleet/cars        cars added by hand, and what the forms need
     POST /api/fleet/cars        add one (a check unless dry_run is false)
     POST /api/fleet/cars/sheet  add many from the car spreadsheet
     POST /api/fleet/cars/undo   take one back, only while nothing hangs on it
     POST /api/fleet/cars/vin    a platform reports another VIN: which is right

   WHO. Whoever records garage visits (Operations, the Technician) or costs
   (Finance): a car is on the road before its price is known, and the person who
   collects it is seldom the one who pays for it. So the sheet here reads the
   seven columns of a new car and nothing else, and says how many cells it left:
   prices, leases and premiums go in through Car file, by who may see them. */
import express from 'express';
import { costHands, Refusal, no, text } from './cost_routes.js';
import { holdOpen } from './period_lock.js';
import { readCars, syncCars } from '../src/car_file.js';
import { readTable, MAX_STATEMENT } from '../src/salik_statement.js';
import { SHEET_FIELDS, proposeColumns, readCarRows } from '../src/car_sheet.js';
import { dubaiIso } from '../src/util.js';
import { addCar, takeBackCar, settleVin, vinOf } from './car_add.js';
import { carQuestions } from '../src/car_questions.js';
import { papersDue } from './papers.js';

const ymd = (c) => `to_char(${c}, 'YYYY-MM-DD')`;
const BODY = express.raw({ type: ['text/csv', 'application/vnd.ms-excel', 'application/octet-stream', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'], limit: MAX_STATEMENT });
const some = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
export const NEW_CAR = Object.freeze(['plate', ...SHEET_FIELDS.filter((f) => f.fresh).map((f) => f.key)]);

export function fleetAddRoutes(app, { q, wrap, tx }) {
  const { read, write, run, oneAtATime } = costHands({ q, wrap, tx });
  const fleetOf = (req) => { const f = req.query.fleet; return typeof f === 'string' && f.trim() ? f.trim() : null; };
  const start = async (tq) => { await oneAtATime(tq); await holdOpen(tq); return syncCars(tq); };

  app.get('/api/fleet/cars', read(async (req) => {
    const fleet = fleetOf(req); const today = dubaiIso();
    const [fleets, rows, { cars }, questions] = await Promise.all([q(`SELECT id, name FROM fleet WHERE ($1::text IS NULL OR id = $1) ORDER BY name`, [fleet]),
      q(`SELECT a.id::int AS id, a.car_id::int AS car_id, a.plate, a.vin, k.vin AS vin_now, a.make, a.model, a.year, a.color, a.fleet_id, f.name AS fleet_name, ${ymd('a.first_day')} AS first_day, a.note, a.sheet_name, a.entered_by, ${ymd(`(a.entered_at AT TIME ZONE 'Asia/Dubai')`)} AS entered_on,
            a.joined_how, ${ymd(`(a.joined_at AT TIME ZONE 'Asia/Dubai')`)} AS joined_on, a.undone_by, a.undone_why, ${ymd(`(a.undone_at AT TIME ZONE 'Asia/Dubai')`)} AS undone_on,
            (SELECT p.plate FROM car_plate p WHERE p.car_id = a.car_id AND p.undone_at IS NULL ORDER BY p.to_day DESC NULLS FIRST, p.id DESC LIMIT 1) AS plate_now,
            EXISTS (SELECT 1 FROM car_holding h WHERE h.car_id = a.car_id AND h.undone_at IS NULL) AS held,
            EXISTS (SELECT 1 FROM car_handover h WHERE h.car_id = a.car_id AND h.undone_at IS NULL) AS given
           FROM car_added a JOIN car k ON k.id = a.car_id LEFT JOIN fleet f ON f.id = a.fleet_id
          WHERE ($1::text IS NULL OR a.fleet_id = $1) ORDER BY a.id DESC LIMIT 501`, [fleet]), readCars(q, { fleet }), carQuestions(q, { fleet, today })]);
    const live = cars.filter((c) => !c.end);
    /* A paper is held when Papers due holds one: typed here, filed by a platform
       or paid for in the cost book. A car that left us needs none. */
    const papers = new Map(rows.some((r) => !r.undone_by) ? (await papersDue(q, { fleet, today })).cars.map((c) => [c.id, c.papers]) : []);
    const holds = (r, kind) => { const p = papers.get(r.car_id); return !p || p[kind].state !== 'none'; };
    return { today, fleets, ours: live.length, truncated: rows.length > 500, questions,
      added: rows.slice(0, 500).map((r) => ({ ...r, registration: holds(r, 'registration'), insurance: holds(r, 'insurance'), name: `${r.year} ${r.make} ${r.model}`, state: r.undone_by ? 'taken back' : r.joined_how ? 'reported by a platform' : 'by hand' })),
      plates: live.map((c) => ({ plate: c.plate, name: c.name, fleet_id: c.fleet_id })),
      models: [...new Map(live.filter((c) => c.make && c.model).map((c) => [`${c.make}|${c.model}`.toLowerCase(), { make: c.make, model: c.model }])).values()].sort((a, b) => `${a.make} ${a.model}`.localeCompare(`${b.make} ${b.model}`)),
      columns: SHEET_FIELDS.filter((f) => NEW_CAR.includes(f.key)).map(({ key, label, note }) => ({ key, label, note, need: key !== 'color' })) };
  }));

  app.post('/api/fleet/cars', write(async (tq, b, by, { dry, fleet }) => {
    await start(tq); const out = await addCar(tq, b, by, { fleet });
    return { ...out, id: dry ? null : out.id };
  }));
  app.post('/api/fleet/cars/undo', write(async (tq, b, by, { fleet }) => { await start(tq); return takeBackCar(tq, b, by, { fleet }); }));
  app.post('/api/fleet/cars/vin', write(async (tq, b, by, { fleet }) => { await start(tq); return settleVin(tq, b, by, { fleet }); }));

  app.post('/api/fleet/cars/sheet', BODY, wrap((req, res) => {
    let b; try { b = JSON.parse(String(req.query.about || '{}')); } catch { b = {}; }
    return run(req, res, b, async (tq, _b, by, { dry, fleet }) => {
      const bytes = Buffer.isBuffer(req.body) ? req.body : null; if (!bytes?.length) no('The file arrived empty. Choose a CSV or an Excel file.');
      const name = text(String(b.name || '').split(/[\\/]/).pop(), 'The file name', 200) || 'cars';
      const table = readTable(bytes, { sheet: b.sheet || null }); if (table.refused) no(table.refused.replace('Download the statement as', 'Save the list as'));
      const guess = proposeColumns(table.rows); const only = (c) => Object.fromEntries(NEW_CAR.map((k) => [k, c[k] ?? null]));
      const file = { name, sheet: table.sheet, sheets: table.sheets, rows: table.rows.slice(guess.header + 1).filter((r) => r.some((c) => c != null && String(c).trim() !== '')).length, guess: { ...guess, columns: only(guess.columns) } };
      if (!b.map) return { step: 'columns', file };
      const map = { ...guess, ...b.map, columns: only({ ...guess.columns, ...(b.map.columns || {}) }) };
      const got = readCarRows(table.rows, map); if (got.refused) no(got.refused, { file, step: 'columns' });
      await start(tq); const { carNamed } = await readCars(tq);
      const added = []; const same = []; const refused = []; const seen = new Map(); const otherVin = [];
      for (const r of got.rows) {
        const say = (why) => refused.push({ row: r.row, plate: r.plate || null, why });
        if (r.bad.length) { say(r.bad.join('; ')); continue; }
        if (seen.has(r.plate)) { say(`${r.plate} is also on row ${seen.get(r.plate)}`); continue; } seen.set(r.plate, r.row);
        /* The template carries our own plates, so a car we have is passed over. */
        const have = carNamed(r.plate); if (have && !have.end) { same.push({ row: r.row, plate: r.plate }); if (r.vin && vinOf(r.vin) !== have.vin) otherVin.push(r.plate); continue; }
        await tq('SAVEPOINT new_car');
        try {
          const x = await addCar(tq, r, by, { fleet, sheet: `From the list ${name}, row ${r.row}` });
          await tq('SET CONSTRAINTS ALL IMMEDIATE'); await tq('SET CONSTRAINTS ALL DEFERRED'); await tq('RELEASE SAVEPOINT new_car');
          added.push({ row: r.row, plate: x.plate, name: x.name, fleet_name: x.fleet_name, first_day: x.first_day });
        } catch (e) {
          if (!(e instanceof Refusal) && e?.code !== 'P0001') throw e;
          await tq('ROLLBACK TO SAVEPOINT new_car'); await tq('RELEASE SAVEPOINT new_car'); say(e.message.replace(/\.$/, ''));
        }
      }
      const left = SHEET_FIELDS.filter((f) => !NEW_CAR.includes(f.key) && guess.columns[f.key] != null && table.rows.slice(map.header + 1).some((r) => String(r[guess.columns[f.key]] ?? '').trim() !== ''));
      return { step: 'read', file, map, read: got.rows.length, added, same, refused, checks: [
        { ok: !refused.length, text: refused.length ? `${some(refused.length, 'row is', 'rows are')} refused, each with its reason below. The other rows ${dry ? 'would go' : 'went'} in.` : 'Every row was understood.' },
        ...(same.length ? [{ ok: true, text: `${some(same.length, 'car')} on it ${same.length === 1 ? 'is' : 'are'} ours already and ${same.length === 1 ? 'stays' : 'stay'} as ${same.length === 1 ? 'it is' : 'they are'}.` }] : []),
        ...(otherVin.length ? [{ ok: false, text: `${some(otherVin.length, 'row has', 'rows have')} another VIN than the one we hold for that plate, and it was not used: ${otherVin.slice(0, 8).join(', ')}.` }] : []),
        ...(left.length ? [{ ok: false, text: `Not read here: ${left.map((f) => f.label).join(', ')}. Finance loads the same file on Car file for those.` }] : [])],
      sentence: `${some(added.length, 'new car')} ${dry ? 'would be' : added.length === 1 ? 'was' : 'were'} added, ${same.length} already ours, ${refused.length} refused, of ${some(got.rows.length, 'row')}.` };
    });
  }));
}
