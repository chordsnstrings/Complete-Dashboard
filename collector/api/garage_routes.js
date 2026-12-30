/* THE GARAGE: visits, what they cost, and which cars are off the road.
   ─────────────────────────────────────────────────────────────────────────
   docs/GARAGE-PLAN.md holds the operator's rulings of 2026-10-14 these routes
   keep; sql/schema_v150.sql the tables; api/public/garage_model.js the fixed
   words. The reads are api/garage_sql.js and api/garage_suggest.js.

   ── EVERY WRITE ─────────────────────────────────────────────────────────
   One transaction with the row that says who changed what: a visit's change
   and its garage_visit_event commit together or not at all. Nothing is
   deleted; a mistake is voided with a reason, and a voided row counts in no
   figure. Every refusal is a 400, 404 or 409 whose `detail` is a sentence that
   says what to do. `dry_run: true` runs the real statements and rolls them
   back (api/tx.js), so a form can be checked on production without leaving a
   visit behind; without it a write is a write.

   WHO RECORDED IT is the signed-in person, or, while signing in is optional,
   `by` naming one of SUPERVISORS — exactly as POST /api/ledger/entry has it.

   ── ONE FLEET'S READER ──────────────────────────────────────────────────
   Every read and every write about a car takes ?fleet=, and the access gate
   writes it for a reader who holds one fleet ('param' in the manifest). A
   garage row carries no fleet: the car's does, so every query starts from
   that fleet's cars. What a car DID — its bookings, its tracker — is read for
   the whole company even then (outsideFleetScope, `free` below): a booking
   filed under the other fleet's account still means the car worked, and
   narrowed it would have been called idle to one reader and working to
   another. Only cars already filtered to the reader's fleet are asked about.

   ── WHAT EACH CLASS COVERS ──────────────────────────────────────────────
   Costs, invoices and who pays are GAR; which garage a tracker puts a car at
   is LOC; a driver's or a responsible person's name is ID; the rest is VEH.
   So a driver, a payer and a tracker's place never travel inside a sentence:
   each has its own field for the manifest to name. */
import express from 'express';
import { createHash } from 'node:crypto';
import { signedInActor } from './access/actor.js';
import { SUPERVISORS } from './ledger_routes.js';
import { winDays } from './window.js';
import { dubaiIso } from '../src/util.js';
import { normPlate } from '../src/config.js';
import { outsideFleetScope } from '../src/fleet_scope.js';
import {
  WORK_TYPE, VISIT_KINDS, VISIT_STATE, FAULTS, PAYERS, GARAGE_KINDS, OUT_REASONS, ATTACHMENT_KINDS, REPEAT_DAYS, labelOf,
} from './public/garage_model.js';
import {
  garageCarsSql, garageBoardSql, garageVisitsSql, garageRepeatsSql, garageOdometerSql, garageDay, garageNum, garageAddDays,
  garageVisit, garageRepeatRows, garageStanding, garageTracker, garageOut, LINE_COUNTS, LINE_WAITS,
} from './garage_sql.js';
import { teslaCar } from './tesla_fleet_routes.js';
import { closedMonthRefusal } from './period_lock.js';
import { putBack } from './upkeep_parts.js';
import { leftBy } from '../src/car_left.js';
import { UNDONE } from './cost_statement.js';
import { countedTwice } from './accident_money.js';
import { settle } from './garage_second.js';
import { Workbook } from '../src/xlsx_write.js';
import { stampWorkbook, exportStamp } from './access/watermark.js';
import { TESLA_NOW_SQL, gatherSuggestions, buildSuggestions, openSuggestions, readKey } from './garage_suggest.js';

const ID = /^\d{1,15}$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const n = garageNum;

/* ── a refusal is an answer, not a fault ────────────────────────────────
   { error: a code, detail: the sentence }, as the forms read every other
   refusal in this product. */
const CODE = { 400: 'invalid', 404: 'not_found', 409: 'conflict' };
class Refusal extends Error {
  constructor(status, message, extra = {}) { super(message); this.status = status; this.extra = extra; }
}
const no = (message, extra) => { throw new Refusal(400, message, extra); };
const missing = (message, extra) => { throw new Refusal(404, message, extra); };
const clash = (message, extra) => { throw new Refusal(409, message, extra); };

/* What two people pressing at once meets, after the checks have both passed. */
const UNIQUE = {
  garage_visit_open_uq: 'This car already has a visit open. Reload and update that one.',
  garage_visit_tesla_uq: 'That Tesla visit is already recorded here.',
  garage_invoice_number_uq: 'That garage’s invoice number is already recorded.',
  garage_name_uq: 'There is already a garage with that name.',
  car_out_of_service_open_uq: 'This car is already out of service.',
};

/* ── reading what a form sent ────────────────────────────────────────── */
const has = (b, k) => Object.prototype.hasOwnProperty.call(b, k);
const blank = (v) => v == null || String(v).trim() === '';
const text = (v, { max = 500, what }) => {
  if (blank(v)) return null;
  // eslint-disable-next-line no-control-regex
  const s = String(v).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').trim();
  if (s.length > max) no(`${what} is too long: keep it under ${max} characters.`);
  return s || null;
};
const why = (v) => { const s = text(v, { max: 500, what: 'The reason' }); if (!s || s.length < 3) no('Say why, in a few words.'); return s; };
const code = (list, v, what) => {
  const c = String(v ?? '').trim();
  if (!list.some((x) => x.code === c)) no(`${what} must be one of: ${list.map((x) => x.label).join(', ')}.`);
  return c;
};
const day = (v, what) => {
  const s = String(v ?? '').trim();
  if (!DAY.test(s) || Number.isNaN(Date.parse(`${s}T00:00:00Z`)) || new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) !== s) no(`${what} must be a real date.`);
  return s;
};
/* A time without a zone is the clock on a wall in Dubai: that is what a phone's
   date box sends. A day alone is the start of that day. */
const moment = (v, what) => {
  const s = String(v ?? '').trim();
  const m = /^(\d{4}-\d{2}-\d{2})(?:[T ](\d{2}:\d{2}(?::\d{2}(?:\.\d{1,6})?)?)(Z|[+-]\d{2}:?\d{2})?)?$/.exec(s);
  if (!m) no(`${what} must be a date and time.`);
  day(m[1], what);
  const at = new Date(`${m[1]}T${m[2] || '00:00'}${m[3] || '+04:00'}`);
  if (Number.isNaN(at.getTime())) no(`${what} must be a real time.`);
  if (at.getTime() > Date.now() + 10 * 60e3) no(`${what} cannot be in the future.`);
  if (at.getTime() < Date.parse('2020-01-01T00:00:00Z')) no(`${what} is too long ago to be right.`);
  return at.toISOString();
};
const rowId = (v, what) => { const s = String(v ?? '').trim(); if (!ID.test(s)) no(`${what} is not one we know.`); return s; };
/* Money goes to Postgres as the text that was typed: 0.1 + 0.2 is Postgres's
   to add. More than two decimals is a typo, and rounding it would hide it. */
const money = (v, what) => {
  const s = String(v ?? '').trim().replace(/,/g, '');
  if (!/^\d{1,9}(\.\d{1,2})?$/.test(s)) no(`${what} must be an amount in AED, like 1250.50.`);
  return s;
};
const whole = (v, what, max) => {
  if (blank(v)) return null;
  const s = String(v).trim();
  if (!/^\d{1,7}$/.test(s) || Number(s) < 1 || Number(s) > max) no(`${what} must be a whole number from 1 to ${max.toLocaleString('en-US')}.`);
  return Number(s);
};
const kilometres = (v, what) => {
  if (blank(v)) return null;
  const s = String(v).trim().replace(/,/g, '');
  if (!/^\d{1,7}(\.\d)?$/.test(s)) no(`${what} must be a number of km.`);
  return s;
};
const dubaiDayOf = (at) => dubaiIso(new Date(at));
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const said = (d) => `${Number(d.slice(8, 10))} ${MON[Number(d.slice(5, 7)) - 1]}`;

/* ── attachments ─────────────────────────────────────────────────────── */
/* The limit is this route's and not the process's 256 kb (api/server.js):
   a scanned invoice is a few megabytes. Built beside the route, as the
   receipt's is (api/ledger_routes.js says why). */
export const GARAGE_FILE_TYPES = Object.freeze(['image/jpeg', 'image/webp', 'image/png', 'application/pdf']);
const fileBody = express.raw({ type: GARAGE_FILE_TYPES, limit: '5mb' });
const KEEP_YEARS = 5;   // ruling 16

/** What a file IS, from its first bytes. A header is what the sender says. */
export function fileTypeOf(b) {
  if (!Buffer.isBuffer(b) || b.length < 12) return null;
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') return 'image/webp';
  if (b.toString('latin1', 0, 5) === '%PDF-') return 'application/pdf';
  return null;
}
/* An invoice is a cost and a police report names people, so each needs its own
   class as well as the route's. */
const FILE_CLASS = { invoice: 'GAR', police_report: 'ID' };

export function garageRoutes(app, { q, wrap, tx }) {
  /* What a car did, for the whole company whoever reads (the header). */
  const free = (t, p) => outsideFleetScope(() => q(t, p));
  const fleetOf = (req) => { const f = req.query.fleet; return typeof f === 'string' && f.trim() ? f.trim() : null; };
  const plateOf = (v) => (typeof v === 'string' || typeof v === 'number' ? normPlate(String(v)) : null);

  /* A read whose refusals are answers. */
  const read = (fn) => wrap(async (req, res) => {
    res.set('Cache-Control', 'private, no-store');
    try { return res.json(await fn(req, res)); } catch (e) {
      if (e instanceof Refusal) return res.status(e.status).json({ error: CODE[e.status], detail: e.message, ...e.extra });
      throw e;
    }
  });

  /* One write: who, the transaction, and every refusal as a sentence. */
  const actor = (req, by) => {
    const signed = signedInActor(req);
    if (signed) return signed;
    const name = String(by || '').trim().toLowerCase();
    if (!SUPERVISORS.includes(name)) no(`Choose who is recording this: ${SUPERVISORS.join(', ')}. Or sign in.`);
    return name;
  };
  const run = async (req, res, by, dry, fn) => {
    res.set('Cache-Control', 'no-store');
    try {
      const who = actor(req, by);
      const out = await tx((tq) => fn(tq, who), { rollback: dry });
      return res.json(dry ? { ok: true, dry_run: true, ...out, id: null } : { ok: true, ...out });
    } catch (e) {
      if (e instanceof Refusal) return res.status(e.status).json({ ok: false, error: CODE[e.status], detail: e.message, ...e.extra });
      if (e?.code === '23505') return res.status(409).json({ ok: false, error: 'conflict', detail: UNIQUE[e.constraint] || 'That is already recorded.' });
      throw e;
    }
  };
  const write = (fn) => wrap((req, res) => {
    const b = req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body) && !Array.isArray(req.body) ? req.body : {};
    return run(req, res, b.by, b.dry_run === true, (tq, who) => fn(tq, b, who, fleetOf(req)));
  });

  const note = (tq, visit, by, what, { field = null, was = null, now = null, say = null } = {}) => tq(
    `INSERT INTO garage_visit_event (visit_id, by_whom, what, field, was, now_is, note) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
    [visit, by, what, field, was == null ? null : String(was), now == null ? null : String(now), say]);

  /* Our car, or a sentence. */
  const carOf = async (tq, raw, fleet) => {
    const plate = plateOf(raw);
    if (!plate) no('Type the car’s plate.');
    const [c] = await tq(`SELECT * FROM (${garageCarsSql}) c WHERE c.plate = $1 AND ($2::text IS NULL OR c.fleet_id = $2)`, [plate, fleet]);
    if (!c) missing(`${plate} is not on our car list${fleet ? ' for your fleet' : ''}. Check the plate.`);
    return c;
  };
  /* One car's garage writes one at a time, so two people opening a visit
     together get one visit and one sentence. */
  const hold = (tq, plate) => tq(`SELECT pg_advisory_xact_lock(hashtext('garage'), hashtext($1))`, [plate]);
  const visitRow = async (tq, id, fleet, { live = true } = {}) => {
    const [v] = await tq(`SELECT v.*, ${garageDay('v.in_at')}::text AS in_day, v.expected_back::text AS expected_back_day,
        v.surveyed_on::text AS surveyed_on_day, v.approved_on::text AS approved_on_day FROM garage_visit v WHERE v.id = $1::bigint FOR UPDATE`, [rowId(id, 'That visit')]);
    if (!v) missing('There is no such visit.');
    if (fleet) await carOf(tq, v.plate, fleet);
    if (live && v.voided_at) clash('This visit was voided, so it cannot be changed. Open a new one.');
    return v;
  };
  /* Held while it is used. Read without a lock, a garage could be retired in the
     moment a visit was opened in it: 1 of 12 tries on Postgres 16 left an open
     visit in a retired garage (2026-12-25). Whoever retires waits for the
     visits being written, and then counts them. */
  const garageOf = async (tq, id, { retiredOk = false, lock = 'SHARE' } = {}) => {
    const [g] = await tq(`SELECT id, name, retired_at FROM garage WHERE id = $1::bigint FOR ${lock === 'UPDATE' ? 'UPDATE' : 'SHARE'}`, [rowId(id, 'That garage')]);
    if (!g) missing('There is no such garage. Add it to the list first.');
    if (g.retired_at && !retiredOk) clash(`${g.name} is no longer used. Choose another garage, or bring it back first.`);
    return g;
  };
  const driverOf = async (tq, id) => {
    const [d] = await tq(`SELECT id FROM driver WHERE id = $1::bigint`, [rowId(id, 'That driver')]);
    if (!d) missing('There is no such driver.');
    return String(d.id);
  };
  const odometer = async (tq, plate, at) => (await tq(garageOdometerSql, [plate, at]))[0]?.km ?? null;
  /* A car is in one garage at a time: no other visit may cover any of this one. */
  const noOverlap = async (tq, { plate, inAt, backAt, except = null }) => {
    const [o] = await tq(
      `SELECT v.id, v.back_at, v.state, g.name AS garage, ${garageDay('v.in_at')}::text AS in_day, ${garageDay('v.back_at')}::text AS back_day
         FROM garage_visit v LEFT JOIN garage g ON g.id = v.garage_id
        WHERE v.plate = $1 AND v.voided_at IS NULL AND ($4::bigint IS NULL OR v.id <> $4::bigint)
          AND ((v.back_at IS NULL AND v.state <> 'written_off' AND $3::timestamptz IS NULL)
            OR (v.in_at < coalesce($3::timestamptz, 'infinity') AND coalesce(v.back_at, CASE WHEN v.state = 'written_off' THEN v.in_at ELSE 'infinity' END) > $2::timestamptz))
        ORDER BY (v.back_at IS NULL) DESC, v.in_at DESC LIMIT 1`, [plate, inAt, backAt, except]);
    if (!o) return;
    const where = o.garage ? ` at ${o.garage}` : '';
    if (o.state === 'written_off') clash(`${plate} was written off on visit ${o.id}, which began ${said(o.in_day)}. Check the times.`, { visit_id: Number(o.id) });
    if (!o.back_at) clash(`${plate} already has visit ${o.id} open${where}, since ${said(o.in_day)}. Update that one, or close it first.`, { visit_id: Number(o.id) });
    clash(`${plate} was already${where} from ${said(o.in_day)} to ${said(o.back_day)} (visit ${o.id}). Check the times.`, { visit_id: Number(o.id) });
  };
  /* A CAR WRITTEN OFF IS OUT OF SERVICE, because the person who wrote it off
     said so. Without this its visit is no longer open and it would come back
     to the board next morning as a car nobody has explained, and the page
     would ask for a reason it had already been given. Undone the same way:
     opening the visit again, or voiding it, ends exactly the row it made. */
  const goneNote = (v) => `Written off on visit ${v.id}`;
  const writtenOff = async (tq, v, by) => {
    await tq(`INSERT INTO car_out_of_service (plate, from_day, reason, note, set_by) SELECT $1, $2::date, 'other', $3, $4
       WHERE NOT EXISTS (SELECT 1 FROM car_out_of_service WHERE plate = $1 AND to_day IS NULL)`, [v.plate, dubaiIso(), goneNote(v), by]);
  };
  const notWrittenOff = (tq, v, by) => tq(`UPDATE car_out_of_service SET to_day = greatest(from_day, $3::date - 1), ended_by = $4, ended_at = now()
       WHERE plate = $1 AND note = $2 AND to_day IS NULL`, [v.plate, goneNote(v), dubaiIso(), by]);
  /* What only an accident carries. */
  const accidentFields = async (tq, b, kind, cur = {}) => {
    const out = {};
    for (const [k, what] of [['fault', 'Fault'], ['police_report', 'A police report'], ['insurer', 'An insurer']]) {
      if (!has(b, k) || (blank(b[k]) && kind !== 'accident')) continue;
      if (kind !== 'accident') no(`${what} belongs to an accident. This visit is maintenance.`);
      out[k] = blank(b[k]) ? null : k === 'fault' ? code(FAULTS, b[k], 'Fault') : text(b[k], { max: 120, what });
    }
    if (kind === 'accident' && !(has(out, 'fault') ? out.fault : cur.fault)) no('Say who was at fault. Choose “Not decided yet” if nobody knows.');
    return out;
  };
  /* THE ACCIDENT HOLDS THEM. Who drove, the report and the insurer of a visit
     joined to an accident are changed there, and written here by it. */
  const ON_ACCIDENT = 'This visit belongs to an accident. Who was driving, the police report and the insurer are changed on the accident, and the visit follows.';
  const accidentOf = async (tq, id, car, kind) => {
    const [a] = await tq(`SELECT a.id, a.plate, a.person_id, a.fault, a.police_report, a.voided_at, c.insurer FROM accident a LEFT JOIN accident_claim c ON c.accident_id = a.id AND c.voided_at IS NULL
        WHERE a.id = $1::bigint FOR UPDATE OF a`, [rowId(id, 'That accident')]);
    if (!a) missing('There is no such accident.');
    if (a.voided_at) clash('That accident was cancelled.');
    if (a.plate !== car.plate) clash('That accident is another car’s.');
    if (kind !== 'accident') no('A visit for an accident is an accident visit, not maintenance.');
    return a;
  };
  /* MONEY THAT CAME BACK COUNTS ONCE. "The insurer pays" takes a repair out of
     the company's cost; money the insurer already sent the company lowers that
     cost too. Both together would count one repair twice (and the same for a
     driver's part). Asked after the write: api/accident_money.js. */
  const notTwice = async (tq, accident) => {
    const t = await countedTwice(tq, accident);
    if (t) clash(t.who === 'driver' ? 'The driver already pays a part of this accident on his account, and it lowers the company\u2019s cost. If he pays the garage as well, the repair would leave the cost twice. Undo his part on the accident first.'
      : 'Money from the insurer is already recorded on this accident, and it lowers the company\u2019s cost. If the insurer pays the garage as well, the repair would leave the cost twice. Undo that money on the accident first.', { accident_id: Number(accident) });
  };
  const workType = (v, kind) => {
    const c = String(v ?? '').trim();
    if (!WORK_TYPE[c] || WORK_TYPE[c].historyOnly) no('Choose the kind of work from the list.');
    if (WORK_TYPE[c].accidentOnly && kind !== 'accident') no(`${WORK_TYPE[c].label} belongs to an accident. This visit is maintenance.`);
    return c;
  };
  const answerSuggestion = async (tq, { key, plate, answer, by, visit = null, say = null, kept = false }) => {
    const k = readKey(key);
    if (!k || k.plate !== plate) no('That suggestion is not one of ours for this car.');
    const [row] = await tq(
      `INSERT INTO garage_suggestion_answer AS a (key, plate, answer, note, visit_id, by_whom) VALUES ($1,$2,$3,$4,$5,$6)
       ON CONFLICT (key) DO UPDATE SET answer = EXCLUDED.answer, note = EXCLUDED.note, visit_id = EXCLUDED.visit_id,
             by_whom = EXCLUDED.by_whom, at = now()
        WHERE EXISTS (SELECT 1 FROM garage_visit v WHERE v.id = a.visit_id AND v.voided_at IS NOT NULL)
       RETURNING key`, [String(key), plate, answer, say, visit, by]);
    if (row) return { already: false };
    const [was] = await tq(`SELECT answer, by_whom FROM garage_suggestion_answer WHERE key = $1`, [String(key)]);
    if (was.answer === answer || visit || kept) return { already: true };
    return clash(`${was.by_whom} already answered this: ${was.answer === 'done' ? 'done' : 'not needed'}.`);
  };

  /* ── loading for the reads ─────────────────────────────────────────── */
  const pairsOf = (qq, plates, fleet = null, days = REPEAT_DAYS) => (plates && !plates.length ? [] : qq(garageRepeatsSql, [plates, days, fleet]));
  const visitsOf = async (qq, today, where, params = [], known = null) => {
    const rows = await qq(garageVisitsSql(where), [today, ...params]);
    const pairs = await (known || pairsOf(qq, [...new Set(rows.map((r) => r.plate))]));
    return rows.map((r) => Object.assign(garageVisit(r, pairs), { in_day: r.in_day }));
  };
  const strip = ({ in_day, ...v }) => v;
  const noCost = ({ in_day, cost, ...v }) => v;
  const OPEN = `v.voided_at IS NULL AND v.back_at IS NULL AND v.state <> 'written_off'`;
  const teslaRow = (t) => (!t ? null : { read_at: t.read_at, state: t.state, in_service: t.in_service, battery: n(t.battery_level),
    tyres_warn: ['hard', 'soft'].find((w) => [t.tyre_fl_warn, t.tyre_fr_warn, t.tyre_rl_warn, t.tyre_rr_warn].includes(w)) || null });

  /* THE BOARD. Opened every morning by several people, so: one probe a car
     for its last booking, tracker, person and out-of-service day, the open
     visits, Tesla's newest reading, and the few facts the suggestions need. */
  const board = async (req) => {
    const today = dubaiIso();
    const fleet = fleetOf(req);
    const again = pairsOf(q, null, fleet);
    const [cars, visits, pairs] = await Promise.all([
      free(garageBoardSql, [fleet, today, null]),
      visitsOf(q, today, `${OPEN} AND ($2::text IS NULL OR c.fleet_id = $2)`, [fleet], again), again,
    ]);
    const visitOf = new Map(visits.map((v) => [v.plate, v]));
    for (const c of cars) c.standing = garageStanding(c, visitOf.get(c.plate), today);
    const vins = cars.map((c) => c.vin).filter(Boolean);
    const tesla = new Map((vins.length ? await q(TESLA_NOW_SQL, [vins]) : []).map((t) => [t.plate, t]));
    const facts = await gatherSuggestions({ q, free, cars, visits, tesla, pairs });
    const suggestions = await openSuggestions(q, buildSuggestions({ cars, visits, tesla, facts, today }));

    const rows = cars.filter((c) => c.standing.state !== 'working').map((c) => {
      const v = visitOf.get(c.plate);
      return { plate: c.plate, fleet_id: c.fleet_id, make: c.make, model: c.model, why: c.standing.state,
        visit: v ? noCost(v) : null, out: garageOut(c), days_late: v ? v.days_late : c.out_back && c.out_back < today ? Math.round((Date.parse(today) - Date.parse(c.out_back)) / 864e5) : 0, since: c.standing.since, days: c.standing.days,
        since_at_least: c.standing.since_at_least, last_booking_at: c.last_booking_at, last_driver: c.last_driver,
        last_driver_id: n(c.last_driver_id), last_seen_at: c.last_seen_at, tracker: garageTracker(c),
        responsible: c.responsible, tesla: teslaRow(tesla.get(c.plate)) };
    });
    /* Late first, then the longest off the road; a car nobody ever booked has
       no length to sort by and goes last. */
    rows.sort((a, b) => b.days_late - a.days_late || (b.days ?? -1) - (a.days ?? -1) || a.plate.localeCompare(b.plate));
    const is = (w) => rows.filter((r) => r.why === w).length;
    /* To the minute: nothing here is fresher than the trackers' five, and two
       readers a moment apart are given the same answer. */
    return { as_of: `${new Date().toISOString().slice(0, 16)}:00.000Z`, day: today,
      totals: { cars: cars.length, working: cars.length - rows.length, off_road: rows.length, in_garage: is('garage'),
        late: rows.filter((r) => r.days_late > 0).length, out_of_service: is('out_of_service'), no_reason: is('no_reason'),
        dark: rows.filter((r) => r.tracker !== 'reporting').length },
      rows, suggestions };
  };
  app.get('/api/garage/off-road', read(board));
  /* The same list as a file, for whoever rings round about the cars. */
  app.get('/api/export/off-road.xlsx', wrap(async (req, res) => {
    const d = await board(req); const wb = new Workbook(); const s = wb.sheet('Off the road', { widths: [14, 26, 14, 34, 14, 10, 16, 12, 28, 28, 40] }); const WHY = { garage: 'In a garage', out_of_service: 'Out of service', no_reason: 'Nobody has said why' };
    s.header(['Plate', 'Car', 'Fleet', 'Why', 'Since', 'Days', 'Expected back', 'Days late', 'Last driver', 'Responsible', 'Note'], ['text', 'text', 'text', 'text', 'date', 'int', 'date', 'int', 'text', 'text', 'text']);
    for (const r of d.rows) s.row([r.plate, [r.make, r.model].filter(Boolean).join(' '), r.fleet_id, r.out ? labelOf(OUT_REASONS, r.out.reason) || WHY[r.why] : r.visit ? `${WHY.garage}: ${[r.visit.garage, r.visit.reason].filter(Boolean).join(', ') || 'no garage named'}` : WHY[r.why], r.since, r.days, r.visit?.expected_back || r.out?.expected_back || null, r.days_late || null, r.last_driver, r.responsible, r.out?.note || (r.since_at_least ? 'at least this long: we hold no booking for it' : null)]);
    stampWorkbook(wb, exportStamp(req), { what: `Cars off the road, ${d.day}`, asked: req.query }); const buf = wb.toBuffer();
    res.set('Cache-Control', 'private, no-store'); res.setHeader('content-type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'); res.setHeader('content-disposition', `attachment; filename="off-the-road-${d.day}.xlsx"`); res.setHeader('content-length', String(buf.length)); return res.end(buf);
  }));

  /* 'all' lists the voided visits too, each marked, because a visit nobody can
     find again is a visit deleted. They are in no total. */
  app.get('/api/garage/visits', read(async (req) => {
    const today = dubaiIso();
    const state = String(req.query.state || 'open');
    if (!['open', 'closed', 'history', 'all'].includes(state)) no('state must be open, closed, history or all.');
    const bound = (k) => (blank(req.query[k]) ? null : day(req.query[k], k === 'from' ? 'The first day' : 'The last day'));
    const plate = blank(req.query.plate) ? null : plateOf(req.query.plate);
    /* The old records are a list of their own: hundreds of them would bury the
       visits somebody here opened and closed. `all` holds both. */
    const only = { open: OPEN, closed: `v.voided_at IS NULL AND v.import_id IS NULL AND NOT (${OPEN})`, history: 'v.voided_at IS NULL AND v.import_id IS NOT NULL', all: 'true' }[state];
    const rows = await visitsOf(q, today, `${only} AND ($2::text IS NULL OR c.fleet_id = $2) AND ($3::text IS NULL OR v.plate = $3)
       AND ($4::date IS NULL OR ${garageDay('v.in_at')} >= $4::date) AND ($5::date IS NULL OR ${garageDay('v.in_at')} <= $5::date)`,
    [fleetOf(req), plate, bound('from'), bound('to')]);
    const live = rows.filter((v) => !v.voided);
    const open = live.filter((v) => VISIT_STATE[v.state]?.open);
    return { rows: rows.map(strip), totals: { open: open.length, closed: live.length - open.length,
      late: open.filter((v) => v.days_late > 0).length, cost: await sumOf(live) } };
  }));
  /* Visits' totals added by Postgres, not here: null when none has a line. */
  const sumOf = async (rows) => {
    const have = rows.filter((v) => v.cost).map((v) => v.id);
    if (!have.length) return null;
    const [r] = await q(`SELECT sum(parts + labour + vat) AS total FROM garage_line l WHERE ${LINE_COUNTS()} AND visit_id = ANY($1::bigint[])`, [have]);
    return n(r.total);
  };

  app.get('/api/garage/visit', read(async (req) => {
    const today = dubaiIso();
    const id = rowId(req.query.id, 'That visit');
    const [mine] = await visitsOf(q, today, `v.id = $2::bigint AND ($3::text IS NULL OR c.fleet_id = $3)`, [id, fleetOf(req)]);
    if (!mine) missing('There is no such visit.');
    const [lines, invoices, events, files, earlier] = await Promise.all([
      q(`SELECT l.*, l.parts + l.labour + l.vat AS total, i.number AS invoice_number, l.voided_at IS NULL AND ${LINE_WAITS()} AS waits
           FROM garage_line l LEFT JOIN garage_invoice i ON i.id = l.invoice_id WHERE l.visit_id = $1::bigint ORDER BY l.id`, [id]),
      q(`SELECT i.*, to_char(i.invoice_date, 'YYYY-MM-DD') AS day, g.name AS garage, s.lines_total, i.total_incl - s.lines_total AS difference
           FROM garage_invoice i JOIN garage g ON g.id = i.garage_id
           LEFT JOIN LATERAL (SELECT sum(l.parts + l.labour + l.vat) AS lines_total FROM garage_line l
                               WHERE l.invoice_id = i.id AND l.voided_at IS NULL) s ON true
          WHERE i.visit_id = $1::bigint ORDER BY i.id`, [id]),
      q(`SELECT e.*, dw.full_name AS driver_was, dn.full_name AS driver_now FROM garage_visit_event e
           LEFT JOIN driver dw ON e.field = 'driver_id' AND dw.id::text = e.was
           LEFT JOIN driver dn ON e.field = 'driver_id' AND dn.id::text = e.now_is
          WHERE e.visit_id = $1::bigint ORDER BY e.id`, [id]),
      q(`SELECT a.sha256, a.kind, a.name, f.content_type, f.byte_len, a.added_by, a.added_at,
                to_char(f.expires_on, 'YYYY-MM-DD') AS expires_on, (f.sha256 IS NULL OR f.expires_on < $2::date) AS gone
           FROM garage_visit_attachment a LEFT JOIN garage_attachment f ON f.sha256 = a.sha256
          WHERE a.visit_id = $1::bigint ORDER BY a.added_at, a.sha256`, [id, today]),
      visitsOf(q, today, `v.plate = $2 AND v.voided_at IS NULL AND v.id <> $3::bigint AND v.in_at < $4::timestamptz`, [mine.plate, id, mine.in_at]),
    ]);
    const gone = (r) => (r.voided_at ? { at: r.voided_at, by: r.voided_by, reason: r.void_reason } : null);
    return { visit: strip(mine),
      lines: lines.map((l) => ({ id: n(l.id), work_type: l.work_type, description: l.description, quantity: n(l.quantity), parts: n(l.parts),
        labour: n(l.labour), vat: n(l.vat), total: n(l.total), warranty_months: l.warranty_months, warranty_km: l.warranty_km,
        invoice_id: n(l.invoice_id), invoice_number: l.invoice_number, added_by: l.added_by, added_at: l.added_at, waits: l.waits, from_shelf: l.from_shelf, voided: gone(l) })),
      invoices: invoices.map((i) => ({ id: n(i.id), number: i.number, garage: i.garage, invoice_date: i.day, total_incl: n(i.total_incl),
        lines_total: n(i.lines_total), difference: n(i.difference), voided: gone(i) })),
      /* A payer or a driver that changed sits in its own field: one is GAR,
         the other ID, and the sentence beside them is neither. */
      events: events.map((e) => ({ at: e.at, by: e.by_whom, what: e.what, field: e.field,
        was: ['who_pays', 'driver_id'].includes(e.field) ? null : e.was, now: ['who_pays', 'driver_id'].includes(e.field) ? null : e.now_is, note: e.note,
        who_pays: e.field === 'who_pays' ? { was: e.was, now: e.now_is } : null,
        driver: e.field === 'driver_id' ? { was: e.driver_was, now: e.driver_now } : null })),
      attachments: files.map((f) => ({ ...f, byte_len: n(f.byte_len) })),
      earlier: earlier.map(strip),
      /* The one function Tesla health builds its cars with, so the two pages
         cannot differ. Null when the car is not a Tesla on the account. */
      tesla: await teslaCar(q, mine.plate) };
  }));
  /* ── a visit: open, change, void ───────────────────────────────────── */
  app.post('/api/garage/visit', write(async (tq, b, by, fleet) => {
    const car = await carOf(tq, b.plate, fleet);
    const kind = code(VISIT_KINDS, b.kind, 'The visit');
    const type = workType(b.work_type, kind);
    const inAt = blank(b.in_at) ? new Date().toISOString() : moment(b.in_at, 'The time it went in');
    const backAt = blank(b.back_at) ? null : moment(b.back_at, 'The time it came back');
    if (backAt && backAt < inAt) no('The car cannot come back before it went in.');
    const expected = blank(b.expected_back) ? null : day(b.expected_back, 'Expected back');
    if (expected && expected < dubaiDayOf(inAt)) no('Expected back cannot be before the day it went in.');
    /* A crash waits for papers before anybody may touch it (Federal Traffic
       Law Art. 41, GARAGE-PLAN); maintenance starts in repair. */
    const state = backAt ? 'back' : blank(b.state) ? (kind === 'accident' ? 'waiting' : 'repair') : String(b.state);
    if (!backAt && !VISIT_STATE[state]?.open) no('A new visit starts waiting, in repair, waiting for parts, or ready.');
    /* A visit opened from an accident takes who drove, the report and the
       insurer from it: they are one fact, kept there (api/accident_routes.js). */
    const acc = blank(b.accident_id) ? null : await accidentOf(tq, b.accident_id, car, kind);
    const crash = acc ? { fault: acc.fault, police_report: acc.police_report, insurer: acc.insurer } : await accidentFields(tq, b, kind);
    const garage = blank(b.garage_id) ? null : await garageOf(tq, b.garage_id, { retiredOk: Boolean(backAt) });
    const driver = acc ? acc.person_id : blank(b.driver_id) ? null : await driverOf(tq, b.driver_id);
    const payer = blank(b.who_pays) ? null : code(PAYERS, b.who_pays, 'Who pays');
    const reason = text(b.reason, { max: 1000, what: 'The reason' });
    await hold(tq, car.plate);
    await noOverlap(tq, { plate: car.plate, inAt, backAt });
    let teslaId = null;
    if (!blank(b.tesla_visit_id)) {
      teslaId = text(b.tesla_visit_id, { max: 80, what: 'The Tesla visit' });
      const [s] = await tq(`SELECT s.vin, (SELECT g.id FROM garage_visit g WHERE g.tesla_visit_id = s.visit_id AND g.voided_at IS NULL) AS here
                              FROM tesla_service_visit s WHERE s.visit_id = $1`, [teslaId]);
      if (!s) missing('We hold no such Tesla visit.');
      if (String(s.vin).toUpperCase() !== car.vin) clash('That Tesla visit is another car’s.');
      if (s.here) clash(`That Tesla visit is already recorded as visit ${s.here}.`, { visit_id: Number(s.here) });
    }
    const typedKm = kilometres(b.km_in, 'The odometer');
    const seenKm = typedKm == null ? await odometer(tq, car.plate, inAt) : null;
    const typedOut = backAt ? kilometres(b.km_out, 'The odometer') : null;
    const seenOut = backAt && typedOut == null ? await odometer(tq, car.plate, backAt) : null;
    const [v] = await tq(
      `INSERT INTO garage_visit (plate, kind, garage_id, work_type, reason, state, in_at, expected_back, back_at, driver_id, fault, police_report,
             insurer, who_pays, km_in, km_in_from, km_out, km_out_from, tesla_visit_id, opened_by, accident_id)
       VALUES ($1,$2,$3,$4,$5,$6,$7::timestamptz,$8::date,$9::timestamptz,$10,$11,$12,$13,$14,$15::numeric,$16,$17::numeric,$18,$19,$20,$21) RETURNING id`,
      [car.plate, kind, garage?.id ?? null, type, reason, state, inAt, expected, backAt, driver, crash.fault ?? null, crash.police_report ?? null,
        crash.insurer ?? null, payer, typedKm ?? seenKm, typedKm != null ? 'typed' : seenKm != null ? 'tracker' : null,
        typedOut ?? seenOut, typedOut != null ? 'typed' : seenOut != null ? 'tracker' : null, teslaId, by, acc?.id ?? null]);
    if (acc) {
      await tq(`INSERT INTO accident_event (accident_id, by_whom, what, now_is) VALUES ($1,$2,'visit',$3)`, [acc.id, by, `Garage visit ${v.id}`]);
      await notTwice(tq, acc.id);
    }
    await note(tq, v.id, by, 'opened', { field: 'state', now: state, say: backAt ? 'Recorded after it came back' : null });
    if (!blank(b.suggestion_key)) await answerSuggestion(tq, { key: b.suggestion_key, plate: car.plate, answer: 'done', by, visit: v.id });
    return { id: Number(v.id) };
  }));

  app.post('/api/garage/visit/update', write(async (tq, b, by, fleet) => {
    const v0 = await visitRow(tq, b.id, fleet);
    await hold(tq, v0.plate);
    const v = { ...v0, id: String(v0.id) };
    if (has(b, 'kind') && b.kind !== v.kind) no('A visit keeps its kind. Void this one and open a new one.');
    const set = {}; const events = [];
    const ev = (what, field, was, now, say = null) => events.push([what, { field, was, now, say }]);
    const change = (field, was, now, { what = 'edited', shown = [was, now] } = {}) => {
      if (String(was ?? '') === String(now ?? '')) return;
      set[field] = now; ev(what, field, shown[0], shown[1]);
    };
    if (has(b, 'work_type')) change('work_type', v.work_type, workType(b.work_type, v.kind));
    if (has(b, 'reason')) change('reason', v.reason, text(b.reason, { max: 1000, what: 'The reason' }));
    const crash = await accidentFields(tq, b, v.kind, v);
    for (const k of Object.keys(crash)) change(k, v[k], crash[k]);
    if (v.accident_id != null) {
      if (has(b, 'driver_id') && String(b.driver_id ?? '') !== String(v.driver_id ?? '')) clash(ON_ACCIDENT, { accident_id: Number(v.accident_id) });
      if (['fault', 'police_report', 'insurer'].some((k) => k in set)) clash(ON_ACCIDENT, { accident_id: Number(v.accident_id) });
    }
    if (has(b, 'who_pays')) change('who_pays', v.who_pays, blank(b.who_pays) ? null : code(PAYERS, b.who_pays, 'Who pays'));
    /* Who pays decides whether its lines are the company's cost. */
    if ('who_pays' in set) for (const l of await tq(`SELECT DISTINCT invoice_id FROM garage_line WHERE visit_id = $1 AND voided_at IS NULL`, [v.id])) await monthOpen(tq, v, l.invoice_id);
    if (has(b, 'driver_id')) change('driver_id', v.driver_id, blank(b.driver_id) ? null : await driverOf(tq, b.driver_id));
    if (has(b, 'garage_id')) {
      const was = v.garage_id == null ? null : await garageOf(tq, v.garage_id, { retiredOk: true });
      if (blank(b.garage_id)) change('garage_id', v.garage_id, null, { shown: [was?.name, null] });
      else if (String(b.garage_id) !== String(v.garage_id)) {
        const g = await garageOf(tq, b.garage_id);
        change('garage_id', v.garage_id, String(g.id), { shown: [was?.name, g.name] });
      }
    }
    for (const [k, what] of [['surveyed_on', 'The survey date'], ['approved_on', 'The approval date']]) {
      if (has(b, k)) change(k, v[`${k}_day`], blank(b[k]) ? null : day(b[k], what));
    }
    if (has(b, 'expected_back')) {
      const d = blank(b.expected_back) ? null : day(b.expected_back, 'Expected back');
      if (d && d < v.in_day) no('Expected back cannot be before the day it went in.');
      change('expected_back', v.expected_back_day, d, { what: 'expected_back' });
    }
    const km = (k, what) => {
      if (!has(b, k)) return;
      const x = kilometres(b[k], what);
      if (Number(v[k] ?? NaN) === Number(x ?? NaN) || (v[k] == null && x == null)) return;
      set[k] = x; set[`${k}_from`] = x == null ? null : 'typed'; ev('edited', k, v[k], x);
    };
    km('km_in', 'The odometer going in'); km('km_out', 'The odometer coming out');

    /* The state, and the back time that goes with it. A back time alone closes
       the visit; leaving 'back' or 'written_off' opens it again. */
    const wasOpen = VISIT_STATE[v.state]?.open;
    const asked = has(b, 'state') ? String(b.state) : has(b, 'back_at') && !blank(b.back_at) ? 'back' : v.state;
    if (!VISIT_STATE[asked]) no('Choose a state from the list.');
    /* An old record is of a visit long over (sql/schema_v170.sql). Opened
       again it would take the car off today's road. */
    if (v.import_id != null && asked !== 'back') clash('This is an old record, loaded from a file. If the car is in a garage now, open a new visit.');
    if (has(b, 'back_at') && !blank(b.back_at) && asked !== 'back') no('A back time goes with “Back on the road”.');
    if (has(b, 'back_at') && blank(b.back_at) && asked === 'back' && v.state === 'back') no('To clear the back time, open the visit again.');
    if (asked === 'back') {
      const at = has(b, 'back_at') && !blank(b.back_at) ? moment(b.back_at, 'The time it came back')
        : v.back_at ? new Date(v.back_at).toISOString() : new Date().toISOString();
      if (at < new Date(v.in_at).toISOString()) no('The car cannot come back before it went in.');
      const was = v.back_at ? new Date(v.back_at).toISOString() : null;
      if (was !== at) { set.back_at = at; if (was) ev('edited', 'back_at', was, at); }
      if (set.back_at) await noOverlap(tq, { plate: v.plate, inAt: v.in_at, backAt: at, except: v.id });
      if (v.state !== 'back' && !has(b, 'km_out') && v.km_out == null) {
        const seen = await odometer(tq, v.plate, at);
        if (seen != null) { set.km_out = seen; set.km_out_from = 'tracker'; }
      }
    } else if (v.back_at) set.back_at = null;
    if (asked !== v.state) {
      if (!wasOpen && VISIT_STATE[asked].open) await noOverlap(tq, { plate: v.plate, inAt: v.in_at, backAt: null, except: v.id });
      set.state = asked;
      ev('state', 'state', v.state, asked, !wasOpen && VISIT_STATE[asked].open ? 'Opened again' : null);
    }
    const say = text(b.note, { max: 1000, what: 'The note' });
    if (say) ev('note', null, null, null, say);
    if (!events.length) no('Nothing to change: this is already what the visit says.');

    const cols = Object.keys(set);
    if (cols.length) {
      const CAST = { back_at: '::timestamptz', expected_back: '::date', surveyed_on: '::date', approved_on: '::date', km_in: '::numeric', km_out: '::numeric', garage_id: '::bigint', driver_id: '::bigint' };
      await tq(`UPDATE garage_visit SET ${cols.map((c, i) => `${c} = $${i + 2}${CAST[c] || ''}`).join(', ')} WHERE id = $1::bigint`, [v.id, ...cols.map((c) => set[c])]);
    }
    if ('who_pays' in set && v.accident_id != null) await notTwice(tq, v.accident_id);
    for (const [what, e] of events) await note(tq, v.id, by, what, e);
    if (set.state === 'written_off') await writtenOff(tq, v, by);
    else if (set.state && v.state === 'written_off') await notWrittenOff(tq, v, by);
    const [now] = await visitsOf(tq, dubaiIso(), 'v.id = $2::bigint', [v.id]);
    return { visit: strip(now) };
  }));

  app.post('/api/garage/visit/void', write(async (tq, b, by, fleet) => {
    const v = await visitRow(tq, b.id, fleet);
    const reason = why(b.reason);
    /* Its lines leave the month's cost with it. */
    for (const l of await tq(`SELECT DISTINCT invoice_id FROM garage_line WHERE visit_id = $1 AND voided_at IS NULL`, [v.id])) await monthOpen(tq, v, l.invoice_id);
    await tq(`UPDATE garage_visit SET voided_at = now(), voided_by = $2, void_reason = $3 WHERE id = $1`, [v.id, by, reason]);
    await tq(`UPDATE garage_second SET dropped_at = now() WHERE visit_id = $1 AND approved_at IS NULL AND refused_at IS NULL AND dropped_at IS NULL`, [v.id]);
    await putBack(tq, (await tq(`SELECT id FROM garage_line WHERE visit_id = $1 AND from_shelf AND voided_at IS NULL`, [v.id])).map((l) => l.id), by, reason);
    await note(tq, v.id, by, 'voided', { say: reason });
    if (v.state === 'written_off') await notWrittenOff(tq, v, by);
    /* ITS INVOICES GO WITH IT. A garage's invoice number is taken once, and a
       voided visit cannot be changed: a visit entered on the wrong car, voided
       to be entered again, kept its invoice for ever ("already on visit 2",
       and voiding it there "This visit was voided"). Its lines count in
       nothing already, and stay as they were written. */
    const gone = await tq(`UPDATE garage_invoice SET voided_at = now(), voided_by = $2, void_reason = $3 WHERE visit_id = $1 AND voided_at IS NULL RETURNING id`, [v.id, by, reason]);
    for (let i = 0; i < gone.length; i += 1) await note(tq, v.id, by, 'voided', { field: 'invoice', say: 'With its visit' });
    return { id: Number(v.id) };
  }));

  /* ── what it cost ──────────────────────────────────────────────────── */
  /* A garage line is a cost of the month its invoice is dated in, or of the
     month the car went in when there is none (api/cost_statement.js). A closed
     month takes no more of them, and gives none back. */
  const monthOpen = async (tq, v, invoice) => {
    const [i] = invoice ? await tq(`SELECT invoice_date::text AS on FROM garage_invoice WHERE id = $1::bigint`, [invoice]) : [];
    const shut = await closedMonthRefusal(tq, [i?.on || v.in_day]);
    if (shut) clash(shut);
  };
  app.post('/api/garage/line', write(async (tq, b, by, fleet) => {
    const v = await visitRow(tq, b.visit_id, fleet);
    const type = workType(b.work_type, v.kind);
    if (blank(b.parts) && blank(b.labour)) no('Type the parts or the labour. Type 0 if it was free.');
    let invoice = null;
    if (!blank(b.invoice_id)) {
      const [i] = await tq(`SELECT id, visit_id, voided_at FROM garage_invoice WHERE id = $1::bigint`, [rowId(b.invoice_id, 'That invoice')]);
      if (!i || String(i.visit_id) !== String(v.id)) missing('That invoice is not on this visit.');
      if (i.voided_at) clash('That invoice was voided. Choose another, or add the line without one.');
      invoice = i.id;
    }
    const qty = blank(b.quantity) ? '1' : String(b.quantity).trim();
    if (!/^\d{1,6}(\.\d{1,2})?$/.test(qty) || Number(qty) <= 0) no('The quantity must be more than 0.');
    await monthOpen(tq, v, invoice);
    const [l] = await tq(
      `INSERT INTO garage_line (visit_id, invoice_id, work_type, description, quantity, parts, labour, vat, warranty_months, warranty_km, added_by)
       VALUES ($1,$2,$3,$4,$5::numeric,$6::numeric,$7::numeric,$8::numeric,$9,$10,$11) RETURNING id`,
      [v.id, invoice, type, text(b.description, { max: 500, what: 'The description' }), qty, blank(b.parts) ? '0' : money(b.parts, 'Parts'),
        blank(b.labour) ? '0' : money(b.labour, 'Labour'), blank(b.vat) ? '0' : money(b.vat, 'VAT'),
        whole(b.warranty_months, 'The warranty in months', 120), whole(b.warranty_km, 'The warranty in km', 1000000), by]);
    /* No amount in the event: it is read by people who do not see costs. */
    await note(tq, v.id, by, 'line', { now: WORK_TYPE[type].label });
    return { id: Number(l.id), waits: await settle(tq, v.id, by, dubaiIso()) };
  }));
  /* A line or an invoice, voided. */
  const voided = (table, what, gone) => async (tq, b, by, fleet) => {
    const [r] = await tq(`SELECT id, visit_id, voided_at${table === 'garage_line' ? ', work_type, invoice_id, from_shelf' : ''} FROM ${table} WHERE id = $1::bigint FOR UPDATE`, [rowId(b.id, `That ${what}`)]);
    if (!r) missing(`There is no such ${what}.`);
    const v = await visitRow(tq, r.visit_id, fleet);
    if (r.voided_at) clash(`That ${what} was already voided.`);
    const reason = why(b.reason);
    await monthOpen(tq, v, table === 'garage_line' ? r.invoice_id : r.id);
    /* An invoice taken off leaves its lines on the visit, dated by the day the
       car went in: a line of December's invoice then fell into November, which
       was closed (the review of 2026-12-25). Both months must be open. */
    if (table === 'garage_invoice' && (await tq(`SELECT 1 AS x FROM garage_line WHERE invoice_id = $1 AND voided_at IS NULL LIMIT 1`, [r.id])).length) await monthOpen(tq, v, null);
    await tq(`UPDATE ${table} SET voided_at = now(), voided_by = $2, void_reason = $3 WHERE id = $1`, [r.id, by, reason]);
    /* A part from our own shelf goes back on it (api/upkeep_parts.js). */
    if (r.from_shelf) await putBack(tq, [r.id], by, reason);
    const more = gone ? await gone(tq, r) : null;
    await settle(tq, v.id, by, dubaiIso());
    await note(tq, v.id, by, 'voided', { field: what, was: r.work_type ? WORK_TYPE[r.work_type]?.label || r.work_type : null, say: [reason, more].filter(Boolean).join('. ') });
    return { id: Number(r.id) };
  };
  app.post('/api/garage/line/void', write(voided('garage_line', 'line')));

  app.post('/api/garage/invoice', write(async (tq, b, by, fleet) => {
    const v = await visitRow(tq, b.visit_id, fleet);
    if (v.garage_id == null) no('Choose the visit’s garage first: an invoice belongs to a garage.');
    const number = text(b.number, { max: 60, what: 'The invoice number' });
    if (!number) no('Type the invoice number.');
    const on = blank(b.invoice_date) ? null : day(b.invoice_date, 'The invoice date');
    if (on && on > dubaiIso()) no('The invoice date cannot be in the future.');
    const [same] = await tq(`SELECT i.visit_id, g.name FROM garage_invoice i JOIN garage g ON g.id = i.garage_id
       WHERE i.garage_id = $1 AND lower(i.number) = lower($2) AND i.voided_at IS NULL`, [v.garage_id, number]);
    if (same) clash(`${same.name}’s invoice ${number} is already on visit ${same.visit_id}.`, { visit_id: Number(same.visit_id) });
    /* The other half of the check api/cost_routes.js makes: a bill typed into
       the cost book first was taken here as well, and counted twice. */
    const [book] = await tq(`SELECT e.id, s.name FROM cost_entry e JOIN supplier s ON s.id = e.supplier_id JOIN garage g ON g.id = $1 AND lower(btrim(g.name)) = lower(btrim(s.name))
       WHERE lower(e.invoice_number) = lower($2) AND e.reverses_id IS NULL AND e.refused_by IS NULL AND NOT ${UNDONE('e')} LIMIT 1`, [v.garage_id, number]);
    if (book) clash(`${book.name}’s invoice ${number} is already recorded as a cost (cost ${book.id} on Cost or supplier bill). It would count twice. Undo it there first if it belongs on this visit.`);
    const [i] = await tq(
      `INSERT INTO garage_invoice (visit_id, garage_id, number, invoice_date, total_incl, added_by) VALUES ($1,$2,$3,$4::date,$5::numeric,$6) RETURNING id`,
      [v.id, v.garage_id, number, on, blank(b.total_incl) ? null : money(b.total_incl, 'The invoice total'), by]);
    /* Nor the invoice's number, for the same reason as the line's amount. */
    await note(tq, v.id, by, 'invoice');
    return { id: Number(i.id) };
  }));
  /* A voided invoice was typed wrong; the work on its lines was still done. The
     lines stay on the visit and in its cost, with no invoice, to be put right. */
  app.post('/api/garage/invoice/void', write(voided('garage_invoice', 'invoice', async (tq, r) => {
    const left = await tq(`UPDATE garage_line SET invoice_id = NULL WHERE invoice_id = $1 AND voided_at IS NULL RETURNING id`, [r.id]);
    return left.length ? `${left.length} line${left.length === 1 ? '' : 's'} kept, now without an invoice` : null;
  })));

  /* ── papers and photographs ────────────────────────────────────────── */
  app.post('/api/garage/attachment', fileBody, wrap((req, res) => run(req, res, req.query.by, false, async (tq, by) => {
    const sent = String(req.get('content-type') || '').split(';')[0].trim().toLowerCase();
    if (!GARAGE_FILE_TYPES.includes(sent)) no('Send a photo (JPEG, PNG or WebP) or a PDF.');
    const bytes = Buffer.isBuffer(req.body) && req.body.length ? req.body : no('The file arrived empty. Choose it again.');
    if (fileTypeOf(bytes) !== sent) no('That file is not what its name says. Send a photo or a PDF.');
    const kind = code(ATTACHMENT_KINDS, req.query.kind, 'The file');
    const v = await visitRow(tq, req.query.visit, fleetOf(req));
    const name = text(String(req.query.name || '').split(/[\\/]/).pop(), { max: 200, what: 'The file name' });
    const sha = createHash('sha256').update(bytes).digest('hex');
    /* The same bytes are kept once and the five years start again. */
    await tq(
      `INSERT INTO garage_attachment AS a (sha256, bytes, content_type, byte_len, uploaded_by, expires_on)
       VALUES ($1,$2,$3,$4,$5,((now() AT TIME ZONE 'Asia/Dubai')::date + make_interval(years => ${KEEP_YEARS}))::date)
       ON CONFLICT (sha256) DO UPDATE SET expires_on = greatest(a.expires_on, EXCLUDED.expires_on)`, [sha, bytes, sent, bytes.length, by]);
    const [link] = await tq(
      `INSERT INTO garage_visit_attachment (visit_id, sha256, kind, name, added_by) VALUES ($1,$2,$3,$4,$5)
       ON CONFLICT DO NOTHING RETURNING sha256`, [v.id, sha, kind, name, by]);
    if (!link) {
      /* The same file again, under another name for what it is. The kind decides
         who may open it, so it is put right rather than ignored: an invoice
         first sent as a photo stayed open to people who do not see costs. Only
         towards the closer kind; the other way is a question for a person. */
      const [held] = await tq(`SELECT kind FROM garage_visit_attachment WHERE visit_id = $1 AND sha256 = $2 FOR UPDATE`, [v.id, sha]);
      if (held.kind !== kind) {
        if (FILE_CLASS[held.kind]) clash(`That file is already on this visit as ${labelOf(ATTACHMENT_KINDS, held.kind)}.`);
        await tq(`UPDATE garage_visit_attachment SET kind = $3 WHERE visit_id = $1 AND sha256 = $2`, [v.id, sha, kind]);
        await note(tq, v.id, by, 'attachment', { was: labelOf(ATTACHMENT_KINDS, held.kind), now: labelOf(ATTACHMENT_KINDS, kind) });
      }
      return { sha256: sha, already_held: true };
    }
    await note(tq, v.id, by, 'attachment', { now: labelOf(ATTACHMENT_KINDS, kind) });
    return { sha256: sha, already_held: false };
  })));

  app.get('/api/garage/attachment', wrap(async (req, res) => {
    res.set('Cache-Control', 'private, no-store');
    res.set('X-Content-Type-Options', 'nosniff');
    const sha = String(req.query.sha256 || '').toLowerCase();
    const id = String(req.query.visit || '');
    if (!/^[0-9a-f]{64}$/.test(sha) || !ID.test(id)) return res.status(400).json({ error: 'invalid', detail: 'That is not one of our files.' });
    const [f] = await q(
      `SELECT a.kind, a.name, f.bytes, f.content_type, to_char(f.expires_on, 'YYYY-MM-DD') AS expires_on, coalesce(f.expires_on < $3::date, true) AS gone
         FROM garage_visit_attachment a JOIN garage_visit v ON v.id = a.visit_id JOIN (${garageCarsSql}) c ON c.plate = v.plate
         LEFT JOIN garage_attachment f ON f.sha256 = a.sha256
        WHERE a.visit_id = $1::bigint AND a.sha256 = $2 AND ($4::text IS NULL OR c.fleet_id = $4)`, [id, sha, dubaiIso(), fleetOf(req)]);
    if (!f) return res.status(404).json({ error: 'not_found', detail: 'That file is not on this visit.' });
    /* `levels` is set by the gate for anyone it judged; an unsigned visitor,
       while signing in is optional, is not judged on any route. */
    const cls = FILE_CLASS[f.kind];
    if (cls && req.fm?.levels && req.fm.levels[cls] !== 'F') {
      return res.status(403).json({ error: 'withheld', class: cls, level: req.fm.levels[cls] || '', detail: `Not shown to your role: this is ${f.kind === 'invoice' ? 'an invoice' : 'a police report'}.` });
    }
    if (f.gone) return res.status(410).json({ error: 'gone', detail: `This file was kept for ${KEEP_YEARS} years and is gone.`, expires_on: f.expires_on });
    const ext = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'application/pdf': 'pdf' }[f.content_type];
    const name = f.name || `${f.kind}.${ext}`;
    res.set('Content-Type', f.content_type);
    res.set('Content-Security-Policy', "default-src 'none'; sandbox");
    res.set('Content-Disposition', `${f.content_type === 'application/pdf' ? 'attachment' : 'inline'}; filename="${f.kind}.${ext}"; filename*=UTF-8''${encodeURIComponent(name).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)}`);
    return res.end(Buffer.from(f.bytes));
  }));

  /* ── the garages ───────────────────────────────────────────────────── */
  app.get('/api/garage/garages', read(async (req) => {
    const fleet = fleetOf(req);
    const [rows, pairs] = await Promise.all([
      q(`WITH c AS (${garageCarsSql}),
           v AS (SELECT v.* FROM garage_visit v LEFT JOIN c ON c.plate = v.plate WHERE v.voided_at IS NULL AND ($1::text IS NULL OR c.fleet_id = $1)),
           s AS (SELECT v.garage_id, count(*)::int AS visits, count(*) FILTER (WHERE ${OPEN})::int AS open_visits,
                        percentile_cont(0.5) WITHIN GROUP (ORDER BY ${garageDay('v.back_at')} - ${garageDay('v.in_at')})
                          FILTER (WHERE v.back_at IS NOT NULL AND v.import_id IS NULL) AS median_days,
                        /* An old invoice says one day, not how long the car stayed. */
                        count(*) FILTER (WHERE v.back_at IS NOT NULL AND v.import_id IS NULL)::int AS finished,
                        (SELECT sum(l.parts + l.labour + l.vat) FROM garage_line l JOIN v x ON x.id = l.visit_id
                          WHERE x.garage_id = v.garage_id AND l.voided_at IS NULL) AS cost
                   FROM v WHERE v.garage_id IS NOT NULL GROUP BY v.garage_id)
         SELECT g.*, s.visits, s.open_visits, s.median_days, s.finished, s.cost,
                (SELECT json_agg(json_build_object('id', p.id, 'label', p.label, 'lat', p.lat, 'lng', p.lng, 'radius_m', p.radius_m) ORDER BY p.id)
                   FROM garage_place p WHERE p.garage_id = g.id AND p.removed_at IS NULL) AS places
           FROM garage g LEFT JOIN s ON s.garage_id = g.id ORDER BY g.retired_at IS NOT NULL, lower(g.name)`, [fleet]),
      pairsOf(q, null, fleet)]);
    /* Visits whose work was done again within the window, wherever it went. */
    const back = new Map();
    for (const p of pairs) { const k = String(p.first_garage_id); if (!back.has(k)) back.set(k, new Set()); back.get(k).add(String(p.first_id)); }
    return { rows: rows.map((g) => ({ id: Number(g.id), name: g.name, kind: g.kind, contact_name: g.contact_name, contact_phone: g.contact_phone,
      notes: g.notes, retired_at: g.retired_at, places: g.places || [], open_visits: g.open_visits || 0, visits: g.visits || 0,
      median_days: n(g.median_days), cost: n(g.cost), came_back: g.finished ? (back.get(String(g.id))?.size || 0) : null })) };
  }));

  app.post('/api/garage/garage', write(async (tq, b, by) => {
    const adding = blank(b.id);
    const g = adding ? null : await garageOf(tq, b.id, { retiredOk: true, lock: 'UPDATE' });
    const set = {};
    if (adding || has(b, 'name')) { set.name = text(b.name, { max: 120, what: 'The name' }); if (!set.name) no('Type the garage’s name.'); }
    if (adding || has(b, 'kind')) set.kind = code(GARAGE_KINDS, b.kind, 'The kind of garage');
    for (const [k, what, max] of [['contact_name', 'The contact', 120], ['contact_phone', 'The phone', 40], ['notes', 'The notes', 1000]]) {
      if (has(b, k)) set[k] = text(b[k], { max, what });
    }
    const retire = has(b, 'retire') && b.retire != null ? b.retire === true : null;
    if (adding && retire) no('Add the garage first; retire it when it is no longer used.');
    if (set.name || retire === false) {
      const [same] = await tq(`SELECT id FROM garage WHERE lower(name) = lower($1) AND retired_at IS NULL AND ($2::bigint IS NULL OR id <> $2::bigint)`, [set.name || g.name, g?.id ?? null]);
      if (same) clash(`There is already a garage called ${set.name || g.name}.`);
    }
    if (retire && !g.retired_at) {
      const [o] = await tq(`SELECT count(*)::int AS cars FROM garage_visit v WHERE v.garage_id = $1 AND ${OPEN}`, [g.id]);
      if (o.cars) clash(`${o.cars} ${o.cars === 1 ? 'car is' : 'cars are'} still there. Close or move ${o.cars === 1 ? 'that visit' : 'those visits'} first.`);
    }
    let id = g?.id;
    if (adding) {
      [{ id }] = await tq(`INSERT INTO garage (name, kind, contact_name, contact_phone, notes, created_by) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`,
        [set.name, set.kind, set.contact_name ?? null, set.contact_phone ?? null, set.notes ?? null, by]);
    } else {
      const cols = Object.keys(set);
      await tq(`UPDATE garage SET updated_by = $2, updated_at = now()${cols.map((c, i) => `, ${c} = $${i + 3}`).join('')} WHERE id = $1`, [id, by, ...cols.map((c) => set[c])]);
      if (retire != null) await tq(`UPDATE garage SET retired_at = CASE WHEN $2 THEN coalesce(retired_at, now()) END, retired_by = CASE WHEN $2 THEN coalesce(retired_by, $3) END WHERE id = $1`, [id, retire, by]);
    }
    if (has(b, 'places')) {
      if (!Array.isArray(b.places) || b.places.length > 20) no('Give the places as a list, 20 at most.');
      const want = b.places.map((p) => {
        const lat = Number(p?.lat); const lng = Number(p?.lng); const r = blank(p?.radius_m) ? 150 : Number(p.radius_m);
        if (blank(p?.lat) || blank(p?.lng) || !(Math.abs(lat) <= 90) || !(Math.abs(lng) <= 180)) no('Each place needs a pin on the map.');
        if (Math.abs(lat) < 1 && Math.abs(lng) < 1) no('That pin is in the sea off Africa. Put it on the garage.');
        if (!Number.isInteger(r) || r < 30 || r > 2000) no('A place’s circle must be from 30 to 2,000 metres.');
        return { label: text(p.label, { max: 80, what: 'The place’s name' }), lat, lng, r };
      });
      const now = await tq(`SELECT id, label, lat, lng, radius_m FROM garage_place WHERE garage_id = $1 AND removed_at IS NULL`, [id]);
      const same = (x, w) => x.label === w.label && Number(x.lat) === w.lat && Number(x.lng) === w.lng && x.radius_m === w.r;
      for (const x of now) if (!want.some((w) => same(x, w))) await tq(`UPDATE garage_place SET removed_at = now() WHERE id = $1`, [x.id]);
      for (const w of want) if (!now.some((x) => same(x, w))) await tq(`INSERT INTO garage_place (garage_id, label, lat, lng, radius_m, added_by) VALUES ($1,$2,$3,$4,$5,$6)`, [id, w.label, w.lat, w.lng, w.r, by]);
    }
    return { id: Number(id) };
  }));

  /* ── who is responsible for each car ───────────────────────────────── */
  app.get('/api/garage/people', read(async (req) => {
    const [rows, people] = await Promise.all([
      q(`WITH c AS (${garageCarsSql})
         SELECT c.plate, c.fleet_id, c.make, c.model, o.person, o.user_id, to_char(o.from_day, 'YYYY-MM-DD') AS from_day, o.set_by
           FROM c LEFT JOIN LATERAL (SELECT * FROM car_owner w WHERE w.plate = c.plate AND w.from_day <= $2::date
                                      ORDER BY w.from_day DESC, w.id DESC LIMIT 1) o ON true
          WHERE ($1::text IS NULL OR c.fleet_id = $1) AND NOT ${leftBy('c.plate', '$2::date')} ORDER BY c.plate`, [fleetOf(req), dubaiIso()]),
      /* Anyone with a dashboard account (ruling 15), and anyone already named. */
      q(`SELECT u.id AS user_id, coalesce(nullif(btrim(u.name), ''), CASE WHEN u.email LIKE '+%' THEN 'Mobile ending ' || right(u.email, 4) ELSE split_part(u.email, '@', 1) END) AS name FROM access_user u WHERE u.status = 'active'
         UNION ALL
         SELECT NULL, w.person FROM car_owner w WHERE w.user_id IS NULL AND w.person IS NOT NULL GROUP BY w.person
         ORDER BY 2`),
    ]);
    return { rows: rows.map((r) => ({ ...r, user_id: n(r.user_id) })), people: people.map((p) => ({ user_id: n(p.user_id), name: p.name })) };
  }));

  app.post('/api/garage/person', write(async (tq, b, by, fleet) => {
    const list = Array.isArray(b.plates) ? b.plates : [b.plate];
    if (!list.length || list.length > 500) no('Choose at least one car.');
    let user = null; let person = text(b.person, { max: 120, what: 'The name' });
    if (!blank(b.user_id)) {
      const [u] = await tq(`SELECT id, status, coalesce(nullif(btrim(name), ''), CASE WHEN email LIKE '+%' THEN 'Mobile ending ' || right(email, 4) ELSE split_part(email, '@', 1) END) AS name FROM access_user WHERE id = $1::bigint`, [rowId(b.user_id, 'That account')]);
      if (!u) missing('There is no such account.');
      if (u.status !== 'active') clash(`${u.name}’s account is not active. Choose someone else.`);
      user = u.id; person = u.name;
    }
    const from = blank(b.from_day) ? dubaiIso() : day(b.from_day, 'The first day');
    const say = text(b.note, { max: 500, what: 'The note' });
    const plates = [];
    for (const p of list) plates.push((await carOf(tq, p, fleet)).plate);
    for (const p of new Set(plates)) {
      await tq(`INSERT INTO car_owner (plate, user_id, person, from_day, note, set_by) VALUES ($1,$2,$3,$4::date,$5,$6)`, [p, user, person, from, say, by]);
    }
    return { cars: new Set(plates).size, person, from_day: from };
  }));

  /* ── out of service: a person's word, never a provider's flag ──────── */
  /* ONE REASON FOR MANY CARS (RUN audit C14). Cars waiting for the same drivers
     or the same papers were written one by one: two plates in one call answered
     "Type the car's plate". `plates` puts every ticked car out with one reason
     and one day it is expected back; one that cannot be is left with its reason
     and the others are written. A car that is out for that same reason already
     only gets the new day. */
  const putOut = async (tq, plate, b, by, fleet) => {
    const car = await carOf(tq, plate, fleet);
    const reason = code(OUT_REASONS, b.reason, 'The reason');
    const say = text(b.note, { max: 500, what: 'The note' });
    if (reason === 'other' && !say) no('Say what the reason is in the note.');
    const from = blank(b.from_day) ? dubaiIso() : day(b.from_day, 'The first day');
    if (from > dubaiIso()) no('The first day cannot be in the future.');
    const back = blank(b.expected_back) ? null : day(b.expected_back, 'Expected back'); if (back && back < dubaiIso()) no('The day it is expected back is over. Choose today or a later day.');
    await hold(tq, car.plate);
    const [o] = await tq(`SELECT id, to_char(from_day, 'YYYY-MM-DD') AS a, to_char(to_day, 'YYYY-MM-DD') AS z, reason, (set_at AT TIME ZONE 'Asia/Dubai')::date = $3::date AS today FROM car_out_of_service
       WHERE plate = $1 AND (to_day IS NULL OR (to_day >= $2::date AND NOT (from_day = $3::date AND to_day = $3::date)))
       ORDER BY to_day IS NULL DESC, from_day DESC LIMIT 1`, [car.plate, from, dubaiIso()]);
    if (o && !o.z && back && o.reason === reason) { await tq(`UPDATE car_out_of_service SET expected_back = $2::date WHERE id = $1`, [o.id, back]); return { id: Number(o.id), plate: car.plate, only_day: true }; }
    /* ANOTHER REASON FOR A CAR THAT IS OUT ALREADY (OPS, 2026-12-30): one press
       saves a reason now, so a wrong one is put right with one press too. What was
       set today is corrected where it stands, first day and all. An older reason was
       true until yesterday: it ends there and the new one starts today. */
    /* The page may be older than the car's return: a new reason for an outage that
       is over would put the car out again. */
    if (b.instead === true && !(o && !o.z)) clash(`${car.plate} is not out of service any more. Load the page again.`);
    if (o && !o.z && b.instead === true) {
      if (o.reason === reason && reason !== 'other') clash(`${car.plate} is out of service for that reason already.`);
      if (o.today || o.a === dubaiIso()) await tq(`UPDATE car_out_of_service SET reason = $2, note = $3, set_by = $4 WHERE id = $1`, [o.id, reason, say, by]);
      else { await tq(`UPDATE car_out_of_service SET to_day = $2::date - 1, ended_by = $3, ended_at = now() WHERE id = $1`, [o.id, dubaiIso(), by]);
        await tq(`INSERT INTO car_out_of_service (plate, from_day, reason, note, set_by, expected_back) SELECT plate, $2::date, $3, $4, $5, expected_back FROM car_out_of_service WHERE id = $1`, [o.id, dubaiIso(), reason, say, by]); }
      return { id: Number(o.id), plate: car.plate, changed: true };
    }
    if (o && !o.z) clash(`${car.plate} is already out of service since ${said(o.a)}: ${labelOf(OUT_REASONS, o.reason) || o.reason}.`);
    if (o) clash(`${car.plate} was already out of service until ${said(o.z)}. Start the day after.`);
    const [r] = await tq(`INSERT INTO car_out_of_service (plate, from_day, reason, note, set_by, expected_back) VALUES ($1,$2::date,$3,$4,$5,$6::date) RETURNING id`, [car.plate, from, reason, say, by, back]);
    return { id: Number(r.id), plate: car.plate };
  };
  app.post('/api/garage/out', write(async (tq, b, by, fleet) => {
    if (!Array.isArray(b.plates)) return putOut(tq, b.plate, b, by, fleet);
    const list = [...new Set(b.plates.map((p) => plateOf(p)).filter(Boolean))].sort(); if (!list.length) no('Tick the cars first.'); if (list.length > 300) no('At most 300 cars at once.');
    /* What is wrong with the form itself is said once, not once a car. */
    const reason = code(OUT_REASONS, b.reason, 'The reason'); if (reason === 'other' && blank(b.note)) no('Say what the reason is in the note.');
    const done = []; const left = [];
    for (const p of list) {
      await tq('SAVEPOINT one_car');
      try { done.push(await putOut(tq, p, b, by, fleet)); await tq('RELEASE SAVEPOINT one_car'); } catch (e) {
        if (!e?.status || e.status === 400) throw e;
        await tq('ROLLBACK TO SAVEPOINT one_car'); await tq('RELEASE SAVEPOINT one_car'); left.push({ plate: p, why: e.message });
      }
    }
    if (!done.length) clash(`Nothing was changed. ${left[0].why}`, { left });
    const fresh = done.filter((d) => !d.only_day).length; const dated = done.length - fresh; const cars = (n) => `${n} car${n === 1 ? '' : 's'}`;
    return { done: done.map((d) => d.plate), left, sentence: `${[fresh ? `${cars(fresh)} out of service: ${labelOf(OUT_REASONS, reason)}` : null, dated ? `${cars(dated)} already out for that reason, with the new day` : null].filter(Boolean).join('. ')}.${left.length ? ` ${cars(left.length)} left as ${left.length === 1 ? 'it was' : 'they were'}.` : ''}` };
  }));
  app.post('/api/garage/out/end', write(async (tq, b, by, fleet) => {
    const car = await carOf(tq, b.plate, fleet);
    const [o] = await tq(`SELECT id, to_char(from_day, 'YYYY-MM-DD') AS a FROM car_out_of_service WHERE plate = $1 AND to_day IS NULL FOR UPDATE`, [car.plate]);
    if (!o) missing(`${car.plate} is not out of service.`);
    /* The last day out. Pressed today, the car is back today, so yesterday was
       the last day — unless it only went out today. */
    const yesterday = garageAddDays(dubaiIso(), -1);
    const to = blank(b.to_day) ? (o.a > yesterday ? o.a : yesterday) : day(b.to_day, 'The last day');
    if (to > dubaiIso()) no('The last day cannot be in the future.');
    if (to < o.a) no(`It went out of service on ${said(o.a)}. The last day cannot be before that.`);
    await tq(`UPDATE car_out_of_service SET to_day = $2::date, ended_by = $3, ended_at = now() WHERE id = $1`, [o.id, to, by]);
    return { id: Number(o.id), to_day: to };
  }));

  app.post('/api/garage/suggestion', write(async (tq, b, by, fleet) => {
    const car = await carOf(tq, b.plate, fleet);
    if (!['done', 'dismissed'].includes(b.answer)) no('The answer must be done or dismissed.');
    const say = text(b.note, { max: 500, what: 'The note' });
    const also = b.also == null ? [] : Array.isArray(b.also) && b.also.length <= 50 ? b.also : no('That list of warnings is not one of ours.');
    const r = await answerSuggestion(tq, { key: b.key, plate: car.plate, answer: b.answer, by, say });
    /* The card stood for these too (onePerCar). One somebody answered first
       keeps their answer: this one was about the card. */
    for (const key of also) await answerSuggestion(tq, { key, plate: car.plate, answer: b.answer, by, say, kept: true });
    return r;
  }));

  /* ── the same work again, and what it all cost ─────────────────────── */
  app.get('/api/garage/repeats', read(async (req) => {
    const days = blank(req.query.days) ? REPEAT_DAYS : whole(req.query.days, 'days', 730);
    return { days, rows: garageRepeatRows(await pairsOf(q, null, fleetOf(req), days)) };
  }));

  /* A cost belongs to the day the car went in, so the visits, the days and the
     money of one window are the same visits'. */
  app.get('/api/garage/costs', read(async (req) => {
    const today = dubaiIso();
    const asked = !blank(req.query.from) || !blank(req.query.to) || !blank(req.query.days) || !blank(req.query.period) || !blank(req.query.day);
    let [from, to] = asked ? winDays(req) : [`${today.slice(0, 8)}01`, today];
    if (to > today) to = today;
    if (from > to) from = to;
    const p = [today, from, to, fleetOf(req)];
    const base = `WITH c AS (${garageCarsSql}),
      v AS (SELECT v.*, g.name AS garage, ${garageDay('v.in_at')} AS in_day,
                   CASE WHEN v.import_id IS NOT NULL AND v.back_at = v.in_at THEN NULL ELSE greatest(0, least(coalesce(${garageDay('v.back_at')}, ${garageDay(`(SELECT max(x.at) FROM garage_visit_event x
                      WHERE v.state = 'written_off' AND x.visit_id = v.id AND x.field = 'state' AND x.now_is = 'written_off')`)}, $1::date), $3::date) - ${garageDay('v.in_at')}) END::int AS days_off
              /* A car that has left the list, and an old invoice that names no
                 car, still cost what they cost: joined away, this page and the
                 Income Statement (cost_statement.js garageSql) would give two
                 totals for one month. */
              FROM garage_visit v LEFT JOIN c ON c.plate = v.plate LEFT JOIN garage g ON g.id = v.garage_id
             WHERE v.voided_at IS NULL AND ${garageDay('v.in_at')} BETWEEN $2::date AND $3::date AND ($4::text IS NULL OR c.fleet_id = $4)),
      l AS (SELECT l.visit_id, l.work_type, l.parts + l.labour AS net, l.vat, l.parts + l.labour + l.vat AS total
              FROM garage_line l JOIN v ON v.id = l.visit_id WHERE ${LINE_COUNTS()}),
      w AS (SELECT l.visit_id, sum(l.parts + l.labour + l.vat) AS waits FROM garage_line l JOIN v ON v.id = l.visit_id WHERE l.voided_at IS NULL AND ${LINE_WAITS()} GROUP BY 1),
      k AS (SELECT visit_id, sum(net) AS net, sum(vat) AS vat, sum(total) AS total FROM l GROUP BY 1)`;
    const [[all], byCar, byType, byGarage, byPayer, byMonth] = await Promise.all([
      q(`${base} SELECT count(*)::int AS visits, count(*) FILTER (WHERE k.visit_id IS NULL AND w.visit_id IS NULL)::int AS without_cost, sum(k.total) AS total, sum(k.vat) AS vat, sum(w.waits) AS waits, count(w.visit_id)::int AS waiting
           FROM v LEFT JOIN k ON k.visit_id = v.id LEFT JOIN w ON w.visit_id = v.id`, p),
      q(`${base} SELECT v.plate, count(*)::int AS visits, sum(v.days_off)::int AS days_off, sum(k.net) AS net, sum(k.vat) AS vat, sum(k.total) AS total
           FROM v LEFT JOIN k ON k.visit_id = v.id GROUP BY 1 ORDER BY sum(k.total) DESC NULLS LAST, 1`, p),
      q(`${base} SELECT work_type, count(*)::int AS lines, sum(total) AS total FROM l WHERE $1::date IS NOT NULL GROUP BY 1 ORDER BY 3 DESC, 1`, p),
      q(`${base} SELECT v.garage_id, v.garage, count(*)::int AS visits, sum(k.total) AS total
           FROM v LEFT JOIN k ON k.visit_id = v.id GROUP BY 1, 2 ORDER BY 4 DESC NULLS LAST, 2`, p),
      q(`${base} SELECT v.who_pays, sum(k.total) AS total FROM v JOIN k ON k.visit_id = v.id GROUP BY 1 ORDER BY 2 DESC, 1`, p),
      q(`${base} SELECT to_char(v.in_day, 'YYYY-MM') AS month, sum(k.total) AS total FROM v JOIN k ON k.visit_id = v.id GROUP BY 1 ORDER BY 1`, p),
    ]);
    const sums = (r) => ({ ...r, ...Object.fromEntries(['net', 'vat', 'total'].filter((k) => has(r, k)).map((k) => [k, n(r[k])])) });
    return { from, to, total: n(all.total), vat: n(all.vat), visits: all.visits, by_car: byCar.map(sums), by_type: byType.map(sums),
      by_garage: byGarage.map((r) => ({ ...sums(r), garage_id: n(r.garage_id) })), by_payer: byPayer.map(sums), by_month: byMonth.map(sums),
      without_cost: all.without_cost, waits: { visits: all.waiting, total: n(all.waits) } };
  }));

  /* ONE CAR: where it stands, every visit, and its days off the road. A day
     off is a finished day without a booking (api/garage_sql.js), counted from
     the car's first booking so the days before it joined are not its fault. */
  app.get('/api/garage/car', read(async (req) => {
    const today = dubaiIso();
    const plate = plateOf(req.query.plate);
    if (!plate) no('Type the car’s plate.');
    const [r] = await free(garageBoardSql, [fleetOf(req), today, plate]);
    if (!r) missing(`${plate} is not on our car list.`);
    const [visits, pairs, [off], [cost]] = await Promise.all([
      visitsOf(q, today, 'v.plate = $2', [plate]),
      pairsOf(q, [plate]),
      free(`WITH f AS (SELECT t.local_day AS day FROM trip_norm t WHERE t.plate = $1 AND t.is_booking ORDER BY t.requested_at LIMIT 1),
              s AS (SELECT f.day, greatest(f.day, $2::date - 30) AS m, greatest(f.day, date_trunc('year', $2::date)::date) AS y FROM f),
              b AS (SELECT DISTINCT t.local_day AS day FROM trip_norm t, s WHERE t.plate = $1 AND t.is_booking
                       AND t.requested_at >= (least(s.m, s.y)::timestamp AT TIME ZONE 'Asia/Dubai') AND t.requested_at < ($2::date::timestamp AT TIME ZONE 'Asia/Dubai'))
            SELECT greatest(0, $2::date - s.m)::int - (SELECT count(*) FROM b WHERE b.day >= s.m)::int AS month,
                   greatest(0, $2::date - s.y)::int - (SELECT count(*) FROM b WHERE b.day >= s.y)::int AS year FROM s`, [plate, today]),
      q(`SELECT sum(l.parts + l.labour) AS net, sum(l.vat) AS vat, sum(l.parts + l.labour + l.vat) AS total, count(*)::int AS lines
           FROM garage_line l JOIN garage_visit v ON v.id = l.visit_id WHERE v.plate = $1 AND v.voided_at IS NULL AND ${LINE_COUNTS()}`, [plate]),
    ]);
    const open = visits.find((v) => !v.voided && VISIT_STATE[v.state]?.open) || null;
    const at = garageStanding(r, open, today);
    return { plate, now: { state: at.state, since: at.since, since_at_least: at.since_at_least, visit: open ? strip(open) : null, out: garageOut(r) },
      responsible: r.responsible, visits: visits.map(strip), cost: cost.lines ? { net: n(cost.net), vat: n(cost.vat), total: n(cost.total) } : null,
      days_off_30: off ? off.month : null, days_off_year: off ? off.year : null,
      days_off_why: off ? null : 'We hold no booking for this car, so its days off cannot be counted.',
      repeats: garageRepeatRows(pairs) };
  }));
}
