/* THE COST BOOK: what a person records about what the fleet spends.
   ─────────────────────────────────────────────────────────────────────────
   docs/MASTER-PLAN.md Stage 3; COMPANY-SYSTEM-PLAN sections 3, 4 and 6;
   sql/schema_v157.sql holds the tables and the rules the database keeps.
   Every figure read back here comes from api/cost_statement.js, which the
   Income Statement reads too, so a form cannot promise a figure the statement
   does not print.

   ── EVERY WRITE ─────────────────────────────────────────────────────────
     · A CHECK BY DEFAULT. Without `dry_run: false` the real statements run
       against the real rules and are rolled back (api/tx.js). What the form
       shows before saving is what the save did.
     · ONE NAME. The signed-in person, or while sign-in is optional one of
       SUPERVISORS, exactly as the driver account has it (api/ledger_routes.js).
     · A SECOND PERSON for pay, for any cost above the limit in cost_setting
       and for a Salik statement above it. Until somebody else approves, the
       cost is on the list and in no figure. The database refuses an approval
       under the same name.
     · ONE SOURCE. A type the app collects or the garage records is refused
       here, with where it is recorded.
     · THE CLOSED MONTH is checked inside the transaction (api/period_lock.js).
     · NOTHING IS EDITED OR DELETED. Undoing writes a second entry.
     · A DRIVER PAYS only after a named person, other than the one who entered
       the cost, decides it. That writes one line on his account and links the
       two, so they can never differ.

   ── WHAT IS REFUSED AND WHAT IS ONLY WARNED ─────────────────────────────
   The same supplier with the same invoice number is one bill, whatever the
   amount: refused, naming the entry that holds it. The same amount for the same
   thing on the same day can be two bills, so it is a question the person
   answers (`allow_duplicate`).

   Every refusal is a 400, 404 or 409 whose `detail` says what to do. */
import express from 'express';
import { signedInActor, refuseOwn } from './access/actor.js';
import { SUPERVISORS } from './ledger_routes.js';
import { dubaiIso } from '../src/util.js';
import { normPlate } from '../src/config.js';
import { carListSql, carOnSql } from '../src/car_file.js';
import { outsideFleetScope } from '../src/fleet_scope.js';
import { closedMonths, closedMonthRefusal, holdOpen, holdToClose, monthOf, monthEnd, monthName, nextMonth } from './period_lock.js';
import { costStatement, costSetting, sayWho, fleetNames, COUNTED, WAITING, UNDONE, OWN_PART } from './cost_statement.js';
import { readTable, proposeMap, readCrossings, fingerprint, MAX_STATEMENT, FIELDS } from '../src/salik_statement.js';
/* Company money (docs/MASTER-PLAN.md Stage 9): four books that read this one
   and write beside it. They are mounted at the end of costRoutes with the same
   tools, so a check, a save and a refusal work the same everywhere. */
import { supplierBook, bookDue, paidOn } from './supplier_book.js';
import { overheadBook, tieOverhead } from './overheads.js';
import { costTypes } from './cost_types.js';
import { bankBook, costAtBank } from './bank_book.js';
import { monthClose } from './month_close.js';
import { hotelInvoices } from './hotel_invoices.js';
import { saleInLater } from './car_sales.js';
import { matchTolls } from '../src/toll_match.js';
import { garageWaiting } from './garage_sql.js';
import { knownFile } from '../src/known_files.js';
import { fileOwner, takenAt } from './file_owner.js';
import { answerGarage } from './garage_second.js';
import { COMPLETED_SQL } from './income_sql.js';

const CODE = { 400: 'invalid', 404: 'not_found', 409: 'conflict' };
export class Refusal extends Error { constructor(status, message, extra = {}) { super(message); this.status = status; this.extra = extra; } }
const no = (m, x) => { throw new Refusal(400, m, x); };
const missing = (m, x) => { throw new Refusal(404, m, x); };
const clash = (m, x) => { throw new Refusal(409, m, x); };

const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const f2 = (n) => r2(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const aed = (n) => `AED ${f2(n)}`;
const blank = (v) => v == null || String(v).trim() === '';
const text = (v, what, max = 500) => {
  if (blank(v)) return null;
  // eslint-disable-next-line no-control-regex
  const s = String(v).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').trim();
  if (s.length > max) no(`${what} is too long: keep it under ${max} characters.`);
  return s || null;
};
const reason = (v, ask = 'Say why, in a few words.') => { const s = text(v, 'The reason'); if (!s || s.length < 3) no(ask); return s; };
const isDay = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`)) && new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s;
const day = (v, what) => { const s = String(v ?? '').trim(); if (!isDay(s)) no(`${what} must be a real date.`); return s; };
const aMonth = (v) => { const s = String(v ?? '').trim().slice(0, 7); if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(s)) no('Choose the month.'); return `${s}-01`; };
const id = (v, what) => { const s = String(v ?? '').trim(); if (!/^\d{1,15}$/.test(s)) no(`${what} is not one we know.`); return s; };
/* Money stays the text that was typed until Postgres has it. */
const money = (v, what, { zero = false } = {}) => {
  const s = String(v ?? '').trim().replace(/,/g, '');
  if (!/^\d{1,9}(\.\d{1,2})?$/.test(s)) no(`${what} must be an amount in AED, like 1250.50.`);
  if (!zero && Number(s) === 0) no(`${what} cannot be 0.`);
  return Number(s);
};
const addDays = (d, n) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);

const BEARERS = Object.freeze({ company: 'Company', driver: 'Driver', insurer: 'Insurer', customer: 'Customer', warranty: 'Warranty' });
export const SUPPLIER_KINDS = Object.freeze([['garage', 'Garage'], ['insurer', 'Insurance company'], ['government', 'Government'], ['landlord', 'Landlord'],
  ['telecom', 'Telephone or internet'], ['software', 'Software'], ['lease', 'Car lease or rental'], ['bank', 'Bank'], ['other', 'Other']]);
const UNIQUE = {
  supplier_name_uq: 'There is already a supplier with that name. Choose it from the list.',
  supplier_trn_uq: 'Another supplier already has that TRN.',
  cost_entry_reverses_uq: 'That cost was already undone.',
  statement_import_file_uq: 'That same file was loaded before.',
  expected_exception_uq: 'That is already set aside.',
  toll_crossing_uq: 'Somebody loaded the same crossings a moment ago. Check the list of statements.',
  toll_crossing_txn_uq: 'Somebody loaded the same crossings a moment ago. Check the list of statements.',
  overhead_bill_uq: 'That cost already answers a line. One bill answers one line.',
  overhead_skip_uq: 'That is already set aside.',
  bank_account_name_uq: 'There is already an account with that name.',
  bank_account_print_uq: 'That account number is already on the list.',
  bank_statement_file_uq: 'That same file was loaded before.',
  bank_match_line_part_uq: 'That bank line is already matched. Undo that match first.',
  bank_match_target_uq: 'That is already matched to another bank line. One line, one match.',
  period_close_ask_uq: 'Somebody already asked for this month to be closed.',
  period_check_exception_uq: 'That check is already left open with a reason.',
  hotel_account_name_uq: 'That hotel is already on the list for this fleet.',
  hotel_invoice_line_live_uq: 'One of these rides is on another invoice already. A ride is on one invoice only.',
  hotel_invoice_number_uq: 'Somebody numbered another invoice a moment ago. Try again.',
  hotel_credit_note_invoice_uq: 'That invoice is already cancelled by a credit note.',
  hotel_credit_note_number_uq: 'Somebody made another credit note a moment ago. Try again.',
};
/* Two invoice numbers that differ only in spaces, dashes and strokes. */
export const SAME_NUMBER = (a, b) => `(regexp_replace(lower(${a}), '[^a-z0-9]', '', 'g') = regexp_replace(lower(${b}), '[^a-z0-9]', '', 'g') AND regexp_replace(${a}, '[^A-Za-z0-9]', '', 'g') <> '')`;
const TOTALS = Object.freeze(['payroll_total', 'salik_total']);
const SALIK_FILES = ['text/csv', 'application/vnd.ms-excel', 'application/octet-stream', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'];
const statementBody = express.raw({ type: SALIK_FILES, limit: MAX_STATEMENT });

/* The cost book's own writing functions, for the one other place that writes a
   cost: an accident's insurance money and a driver's part of it
   (api/accident_routes.js). Shared so the closed month, the second person and
   the picture are one set of rules. Filled when the routes are mounted. */
export const costTools = {};

export function costRoutes(app, { q, wrap, tx, F, W }) {
  const fleetOf = (req) => { const f = req.query.fleet; return typeof f === 'string' && f.trim() ? f.trim() : null; };
  const actor = (req, by) => {
    const signed = signedInActor(req);
    if (signed) return signed;
    const name = String(by || '').trim().toLowerCase();
    if (!SUPERVISORS.includes(name)) no(`Choose who is recording this: ${SUPERVISORS.join(', ')}. Or sign in.`);
    return name;
  };
  const answer = (res, e) => {
    if (e instanceof Refusal) return res.status(e.status).json({ ok: false, error: CODE[e.status], detail: e.message, ...e.extra });
    if (e?.code === '23505') return res.status(409).json({ ok: false, error: 'conflict', detail: UNIQUE[e.constraint] || 'That is already recorded.' });
    /* The cost book's own triggers speak in sentences (schema_v157). */
    if (e?.code === 'P0001') return res.status(409).json({ ok: false, error: 'conflict', detail: `${e.message}.` });
    throw e;
  };
  const read = (fn) => wrap(async (req, res) => {
    res.set('Cache-Control', 'private, no-store');
    try { return res.json(await fn(req, res)); } catch (e) { return answer(res, e); }
  });
  const run = async (req, res, b, fn) => {
    res.set('Cache-Control', 'no-store');
    const dry = b.dry_run !== false;
    try {
      const by = actor(req, b.by);
      const out = await tx(async (tq) => {
        const r = await fn(tq, b, by, { dry, fleet: fleetOf(req), ip: req.ip || null });
        /* The parts-add-up rule waits for the end of a transaction, and a
           check never reaches one: ask now, so a check that passes is a save
           that passes. */
        await tq('SET CONSTRAINTS ALL IMMEDIATE');
        return r;
      }, { rollback: dry });
      const { log, ...rest } = out || {}; // what changed, for the audit log (api/access/audit.js changeNote)
      res.locals.audit = { ...log, dry };
      return res.json({ ok: true, dry_run: dry, ...rest });
    } catch (e) { return answer(res, e); }
  };
  const write = (fn) => wrap((req, res) => run(req, res, req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {}, fn));

  const audit = (tq, by, ip, person, why, payload) => tq(`INSERT INTO driver_ledger_audit (actor, ip, action, outcome, why, person_id, payload)
      VALUES ($1, $2, 'cost', 'accepted', $3, $4, $5::jsonb)`, [by, ip, why, person, JSON.stringify(payload)]);
  const typeOf = async (tq, code) => {
    const [t] = await tq(`SELECT * FROM cost_category WHERE code = $1 AND active`, [String(code || '')]);
    if (!t) no('Choose the type of cost from the list.');
    return t;
  };
  const oneAtATime = (tq) => tq(`SELECT pg_advisory_xact_lock(hashtext('cost_book'))`);
  /* Does this need a second person, and why. */
  const second = async (tq, type, gross, on) => {
    if (type.second_person === 'always') return { needs: true, why: 'Pay always needs a second person.' };
    const limit = await costSetting(tq, 'second_person_above', on);
    const above = limit ? Number(limit.value) : 0;
    return Math.abs(gross) > above ? { needs: true, why: `It is above ${aed(above)}, the limit in force since ${limit?.since || 'the start'}.`, limit: above }
      : { needs: false, why: `It is not above ${aed(above)}, so no second person is needed.`, limit: above };
  };
  /* The proof: a picture in the store the driver account uses, or one sentence
     saying why there is none. A picture that supports a cost is kept for the
     years in cost_setting, not the twelve months a hand-in's is. */
  const proof = async (tq, type, b, dry) => {
    const sha = blank(b.receipt_sha) ? null : String(b.receipt_sha).trim();
    if (!sha) {
      const w = text(b.no_proof_why, 'The reason there is no picture');
      if (type.needs_proof && (!w || w.length < 3)) no(`${type.label} needs a picture of the bill. Add one, or say in a few words why there is none.`);
      return { sha: null, why: w, used: 0 };
    }
    const [row] = await tq(`SELECT sha256 FROM driver_ledger_receipt WHERE sha256 = $1`, [sha]);
    if (!row) no('The picture did not arrive. Add it again.');
    const [u] = await tq(`SELECT (SELECT count(*) FROM cost_entry WHERE receipt_sha = $1)::int + (SELECT count(*) FROM driver_ledger WHERE receipt_sha = $1)::int AS n`, [sha]);
    const years = Number((await costSetting(tq, 'proof_years', dubaiIso()))?.value) || 7;
    if (!dry) await tq(`UPDATE driver_ledger_receipt SET expires_on = greatest(expires_on, ((now() AT TIME ZONE 'Asia/Dubai')::date + make_interval(years => $2::int))::date) WHERE sha256 = $1`, [sha, years]);
    return { sha, why: null, used: Number(u.n) };
  };
  const supplierOf = async (tq, b, by) => {
    if (!blank(b.supplier_id)) {
      const [s] = await tq(`SELECT id, name, kind, retired_at FROM supplier WHERE id = $1::bigint`, [id(b.supplier_id, 'That supplier')]);
      if (!s) missing('That supplier is not on the list.');
      if (s.retired_at) clash(`${s.name} is no longer used. Choose another supplier.`);
      return s;
    }
    const n = b.supplier && typeof b.supplier === 'object' ? b.supplier : null;
    if (!n || blank(n.name)) return null;
    const name = text(n.name, 'The supplier\u2019s name', 120);
    const kind = String(n.kind || '');
    if (!SUPPLIER_KINDS.some(([k]) => k === kind)) no('Say what kind of supplier it is.');
    const trn = blank(n.trn) ? null : String(n.trn).replace(/\s/g, '');
    if (trn && !/^\d{15}$/.test(trn)) no('A TRN has 15 digits. Leave it empty if the bill shows none.');
    const [held] = await tq(`SELECT id, name, kind FROM supplier WHERE lower(name) = lower($1) AND retired_at IS NULL`, [name]);
    if (held) return held;
    const [made] = await tq(`INSERT INTO supplier (name, kind, trn, added_by) VALUES ($1, $2, $3, $4) RETURNING id, name, kind`, [name, kind, trn, by]);
    return { ...made, fresh: true };
  };
  /* What it is for: a car, a person, a fleet or the office, with its fleet. */
  const subject = async (tq, type, b, fleet) => {
    const to = String(b.belongs_to || type.belongs_to[0]);
    if (!type.belongs_to.includes(to)) no(`${type.label} belongs to ${type.belongs_to.map((x) => ({ car: 'a car', person: 'a driver', fleet: 'a fleet', office: 'the office' })[x]).join(' or ')}.`);
    if (to === 'office') {
      if (fleet) no('Office costs are the whole company\u2019s. Your access covers one fleet.');
      return { to, fleet: null, plate: null, person: null, name: 'the office' };
    }
    if (to === 'car') {
      const plate = blank(b.plate) ? null : normPlate(String(b.plate));
      if (!plate) no('Type the car\u2019s plate.');
      const [c] = await tq(`SELECT plate, fleet_id FROM (${carListSql}) c WHERE plate = $1 AND ($2::text IS NULL OR fleet_id = $2)`, [plate, fleet]);
      if (!c) missing(`${plate} is not on our car list${fleet ? ' for your fleet' : ''}. Check the plate.`);
      if (!c.fleet_id) no(`${plate} has no fleet on the car list, so its cost cannot be put on one.`);
      return { to, fleet: c.fleet_id, plate: c.plate, person: null, name: `car ${c.plate}` };
    }
    const f = fleet || String(b.fleet_id || '').trim();
    const [known] = await tq(`SELECT 1 AS x WHERE EXISTS (SELECT 1 FROM fleet WHERE id = $1) OR EXISTS (SELECT 1 FROM trip WHERE fleet_id = $1)`, [f]);
    if (!known) no('Choose the fleet.');
    if (to === 'fleet') return { to, fleet: f, plate: null, person: null, name: (await fleetNames(tq))(f) };
    const p = await personOf(tq, b.person_id);
    return { to, fleet: f, plate: null, person: p.id, name: p.name };
  };
  const personOf = async (tq, v) => {
    const [p] = await tq(`SELECT id, full_name AS name FROM driver WHERE id = $1::bigint`, [id(v, 'That driver')]);
    if (!p) missing('That driver is not on our records.');
    return { id: Number(p.id), name: p.name || `driver ${p.id}` };
  };
  /* Who bears it: amounts that add up to the whole, to the fils. */
  const sharesOf = async (tq, type, b, gross) => {
    const sent = Array.isArray(b.shares) ? b.shares.filter((s) => s && !blank(s.amount) && Number(s.amount) !== 0) : [];
    if (!sent.length) return [{ bearer: 'company', amount: gross, person: null, reason: null }];
    const out = []; const seen = new Set();
    for (const s of sent) {
      const bearer = String(s.bearer || '');
      if (!BEARERS[bearer]) no('Who bears it must be the company, a driver, an insurer, a customer or a warranty.');
      if (seen.has(bearer)) no(`${BEARERS[bearer]} is there twice. Put its whole part on one line.`);
      seen.add(bearer);
      const amount = money(s.amount, `${BEARERS[bearer]}\u2019s part`);
      let person = null;
      if (bearer === 'driver') {
        if (type.driver_share === 'never') no(`${type.label} is never charged to a driver.`);
        person = await personOf(tq, s.person_id ?? b.driver_id);
        reason(s.reason, 'Say in a few words why the driver would pay a part.');
      }
      out.push({ bearer, amount, person, reason: text(s.reason, 'The reason') });
    }
    const total = r2(out.reduce((a, s) => a + s.amount, 0));
    if (total !== r2(gross)) no(`The parts come to ${aed(total)} and the bill is ${aed(gross)}. They must be the same.`);
    return out;
  };
  /* The days the statement counts a cost on. In a closed month nothing can be
     added, so a late bill goes to the first open day and says what month it
     belongs to (COMPANY-SYSTEM-PLAN 4.10). */
  const bookDays = async (tq, from, to, late, what) => {
    const shut = (await holdOpen(tq)).filter((c) => c.month >= monthOf(from) && c.month <= monthOf(to));
    if (!shut.length) return { from, to, late: null };
    const open = nextMonth(shut[shut.length - 1].month);
    if (late !== true) {
      clash(`${monthName(shut[0].month)} is closed. ${what} can go into ${monthName(open)}, marked as belonging to ${monthName(monthOf(from))}.`, { late_offer: true, closed_month: shut[0].month, open_month: open });
    }
    return { from: open, to: to > open ? to : open, late: monthOf(from) };
  };
  const insert = async (tq, e, shares) => {
    const [row] = await tq(`INSERT INTO cost_entry (category, belongs_to, fleet_id, plate, person_id, bill_date, service_from, service_to, book_from, book_to, late_for,
          net, vat, gross, people, supplier_id, invoice_number, description, receipt_sha, no_proof_why, reverses_id, reversal_why, needs_second, second_why, entered_by, entered_ip)
        VALUES ($1,$2,$3,$4,$5,$6::date,$7::date,$8::date,$9::date,$10::date,$11::date,$12::numeric,$13::numeric,$14::numeric,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26) RETURNING id`,
    [e.category, e.belongs_to, e.fleet_id, e.plate, e.person_id, e.bill_date, e.service_from, e.service_to, e.book_from, e.book_to, e.late_for,
      e.net, e.vat, e.gross, e.people ?? null, e.supplier_id ?? null, e.invoice_number ?? null, e.description, e.receipt_sha ?? null, e.no_proof_why ?? null,
      e.reverses_id ?? null, e.reversal_why ?? null, e.needs_second, e.second_why, e.entered_by, e.ip ?? null]);
    for (const s of shares) {
      await tq(`INSERT INTO cost_share (entry_id, fleet_id, bearer, amount, person_id, reason, decision, decided_by, decided_at, decision_why)
           VALUES ($1,$2,$3,$4::numeric,$5,$6,$7,$8,CASE WHEN $8::text IS NULL THEN NULL ELSE now() END,$9)`,
      [row.id, e.fleet_id, s.bearer, s.amount, s.person?.id ?? null, s.reason ?? null, s.decision ?? null, s.decided_by ?? null, s.decision_why ?? null]);
    }
    return Number(row.id);
  };
  /* What this type comes to in a month, counting and waiting apart. */
  const typeInMonth = async (tq, category, month, fleet) => {
    const [r] = await tq(`SELECT coalesce(sum(p.part) FILTER (WHERE p.counted), 0)::float AS counted, coalesce(sum(p.part) FILTER (WHERE p.waiting), 0)::float AS waiting FROM (
        SELECT ${COUNTED('e')} AS counted, ${WAITING('e')} AS waiting,
               round(o.own * (least(e.book_to, $3::date) - e.book_from + 1) / (e.book_to - e.book_from + 1), 2)
                 - round(o.own * greatest(0, $2::date - e.book_from) / (e.book_to - e.book_from + 1), 2) AS part
          FROM cost_entry e CROSS JOIN LATERAL (SELECT ${OWN_PART('e')} AS own) o
         WHERE e.category = $1 AND e.book_from <= $3::date AND e.book_to >= $2::date AND ($4::text IS NULL OR e.fleet_id = $4)) p`,
    [category, month, monthEnd(month), fleet]);
    return { counted: r2(r.counted), waiting: r2(r.waiting) };
  };

  /* The tools the books of Stage 9 are handed (imports at the top). */
  const kit = { q, wrap, tx, F, W, read, write, run, answer, no, missing, clash, text, reason, day, aMonth, id, money, blank, aed, f2, r2, addDays, today: dubaiIso, actor,
    typeOf, second, proof, supplierOf, oneAtATime, everyFleet: (fleet) => everyFleet(fleet), missingOf: (rq, month, fleet) => missingOf(rq, month, fleet), closedMonthRefusal, monthOf, fleetOf, costSetting };

  /* ── what a form needs to draw itself ──────────────────────────────── */
  app.get('/api/costs/form', read(async (req) => {
    const fleet = fleetOf(req); const today = dubaiIso();
    const [types, suppliers, cars, closed, fleets] = await Promise.all([
      q(`SELECT code, label, coalesce(line, 'stock') AS line, source, source_note, belongs_to, cadence, expected_for, driver_share, second_person, needs_proof, has_vat, owner, note FROM cost_category WHERE active ORDER BY sort`),
      q(`SELECT id, name, kind, trn FROM supplier WHERE retired_at IS NULL ORDER BY lower(name)`),
      q(`SELECT plate, fleet_id, make, model FROM (${carListSql}) c WHERE ($1::text IS NULL OR fleet_id = $1) ORDER BY plate`, [fleet]),
      closedMonths(q),
      q(`SELECT DISTINCT fleet_id AS id FROM (${carListSql}) c WHERE fleet_id IS NOT NULL AND ($1::text IS NULL OR fleet_id = $1) ORDER BY 1`, [fleet]),
    ]);
    const nameOf = await fleetNames(q);
    const [limit, years, accounts] = [await costSetting(q, 'second_person_above', today), await costSetting(q, 'proof_years', today), await costSetting(q, 'salik_accounts', today)];
    return { today, types: types.map((t) => ({ ...t, may_type: t.source === 'manual' })), suppliers: suppliers.map((s) => ({ ...s, id: Number(s.id) })),
      supplier_kinds: SUPPLIER_KINDS.map(([code, label]) => ({ code, label })), cars, fleets: fleets.map((f) => ({ id: f.id, name: nameOf(f.id) })),
      closed_months: closed.map((c) => c.month), settings: { second_person_above: limit, proof_years: years, salik_accounts: accounts }, salik_columns: FIELDS.map(({ key, label, need }) => ({ key, label, need })) };
  }));

  /* Who had the car that day, by its bookings (COMPANY-SYSTEM-PLAN 4.3). A
     suggestion only: a person confirms it, and nothing is charged by it. Read
     for the whole company, because a booking under the other fleet's account
     still says who was driving. */
  app.get('/api/costs/who-had', read(async (req) => {
    const plate = normPlate(String(req.query.plate || '')); const on = day(req.query.day, 'The date');
    const fleet = fleetOf(req);
    if (!plate) no('Type the car\u2019s plate.');
    const [c] = await q(`SELECT plate FROM (${carListSql}) c WHERE plate = $1 AND ($2::text IS NULL OR fleet_id = $2)`, [plate, fleet]);
    if (!c) missing(`${plate} is not on our car list${fleet ? ' for your fleet' : ''}. Check the plate.`);
    const rows = await outsideFleetScope(() => q(`SELECT p.driver_id::text AS person_id, coalesce(d.full_name, max(t.driver_name)) AS name, count(*)::int AS bookings,
          to_char(min(t.requested_at) AT TIME ZONE 'Asia/Dubai', 'HH24:MI') AS first, to_char(max(t.requested_at) AT TIME ZONE 'Asia/Dubai', 'HH24:MI') AS last
        FROM trip t LEFT JOIN driver_platform_id p ON p.platform = t.platform AND p.external_id = t.driver_ext_id AND p.detached_at IS NULL
        LEFT JOIN driver d ON d.id = p.driver_id
       WHERE t.plate = $1 AND t.requested_at >= ($2::date::timestamp AT TIME ZONE 'Asia/Dubai') AND t.requested_at < (($2::date + 1)::timestamp AT TIME ZONE 'Asia/Dubai')
         AND ${COMPLETED_SQL('t.status')} AND t.platform <> 'fms' GROUP BY p.driver_id, d.full_name, CASE WHEN p.driver_id IS NULL THEN t.driver_ext_id END ORDER BY count(*) DESC, 2`, [plate, on]));
    const placed = rows.filter((r) => r.person_id);
    /* A HANDOVER WRITTEN DOWN THAT DAY IS ASKED TOO (api/car_handover.js). A car
       given on at 14:05 to a man who took no booking said "only one driver took
       bookings on this car that day" and filled in the one before him, for a
       bill he is asked to pay (review, 2026-12-25). Two names, one from each
       record, is a question for a person. */
    const given = await q(`SELECT to_char(h.at AT TIME ZONE 'Asia/Dubai', 'HH24:MI') AS time, h.from_person::text AS a, f.full_name AS a_name, h.to_person::text AS z, t.full_name AS z_name
        FROM car_handover h LEFT JOIN driver f ON f.id = h.from_person LEFT JOIN driver t ON t.id = h.to_person
       WHERE h.car_id = ${carOnSql('$1', '$2::date')} AND h.undone_at IS NULL AND (h.at AT TIME ZONE 'Asia/Dubai')::date = $2::date ORDER BY h.at`, [plate, on]);
    const names = new Set([...rows.map((r) => r.person_id || r.name), ...given.flatMap((h) => [h.a, h.z]).filter(Boolean)]);
    const whose = (id, name) => (id ? name || `driver ${id}` : 'the office');
    const said = given.map((h) => `A handover at ${h.time} gave it from ${whose(h.a, h.a_name)} to ${whose(h.z, h.z_name)}.`).join(' ');
    const why = !rows.length ? `No booking on this car that day, so the bookings do not say who had it.`
      : rows.length === 1 ? 'Only one driver took bookings on this car that day.' : `${rows.length} drivers took bookings on this car that day, so a person must choose.`;
    return { plate, day: on, drivers: rows.map((r) => ({ person_id: r.person_id ? Number(r.person_id) : null, name: r.name, bookings: r.bookings, first: r.first, last: r.last })),
      suggestion: names.size === 1 && rows.length === 1 && placed.length === 1 ? Number(placed[0].person_id) : null,
      why: [why, said, given.length && names.size > 1 && rows.length < 2 ? 'Choose by the time of the damage.' : ''].filter(Boolean).join(' ') };
  }));

  /* ── one cost ──────────────────────────────────────────────────────── */
  /* Named, because the list of all cars records its premiums and fees through
     it too (api/car_routes.js): one way into the cost book, one set of rules. */
  const recordCost = async (tq, b, by, { dry, fleet, ip }) => {
    await oneAtATime(tq);
    const type = await typeOf(tq, b.category);
    if (type.source === 'feed') no(`${type.label} is collected by the app (${type.source_note}), so it is not typed here. Typed as well, it would count twice.`);
    if (['insurance_received', 'accident_driver_share'].includes(type.code)) no(`${type.label} is recorded on the accident. Typed here as well, it would count twice.`, { record_at: 'accidents' });
    if (type.source === 'garage') no(`${type.label} is recorded on the garage visit, with the garage\u2019s invoice. Typed here as well, it would count twice.`, { record_at: 'garage' });
    if (type.source === 'total') no(`${type.label} is recorded on Payroll and Salik totals.`, { record_at: 'monthly-totals' });
    const today = dubaiIso();
    const billed = day(b.bill_date, 'The date of the bill');
    if (billed > today) no('The date of the bill is in the future.');
    const from = blank(b.service_from) ? billed : day(b.service_from, 'The first day it is for');
    const to = blank(b.service_to) ? (blank(b.service_from) ? billed : from) : day(b.service_to, 'The last day it is for');
    if (to < from) no('The last day it is for is before the first.');
    if (type.cadence === 'cover' && blank(b.service_to)) no(`Type the first and last day the ${type.label.toLowerCase()} covers.`);
    if (Date.parse(to) - Date.parse(from) > 3660 * 864e5) no('That is more than ten years. Check the dates.');
    const net = money(b.net, 'The amount before VAT');
    /* VAT IS NEVER GUESSED: an empty box is a question, not a nought. */
    if (type.has_vat && blank(b.vat)) no('Type the VAT printed on the bill. Type 0 if it shows none.');
    const vat = type.has_vat ? money(b.vat, 'The VAT', { zero: true }) : 0;
    const gross = r2(net + vat);
    const description = text(b.description, 'What it was for');
    if (!description || description.length < 3) no('Say what it was for, in a few words.');
    const who = await subject(tq, type, b, fleet);
    const supplier = await supplierOf(tq, b, by);
    const invoice = text(b.invoice_number, 'The invoice number', 60);
    if (invoice && !supplier) no('Choose the supplier the invoice is from.');
    const shares = await sharesOf(tq, type, b, gross);
    const checks = [];

    if (supplier && invoice) {
      /* THE SUPPLIER IS THE NAME OR THE TRN, NOT THE ROW. Taken off the list
         and typed again, a supplier has a new row, and his bill of last month
         was accepted a second time (the review of 2026-12-25). */
      const [same] = await tq(`SELECT e.id, e.gross::float AS gross, e.entered_by, to_char(e.entered_at AT TIME ZONE 'Asia/Dubai', 'YYYY-MM-DD') AS on, e.invoice_number,
             lower(e.invoice_number) = lower($2) AS exact FROM cost_entry e JOIN supplier s ON s.id = e.supplier_id JOIN supplier me ON me.id = $1
          WHERE (s.id = me.id OR lower(btrim(s.name)) = lower(btrim(me.name)) OR s.trn = me.trn)
            AND (lower(e.invoice_number) = lower($2) OR ${SAME_NUMBER('e.invoice_number', '$2')})
            AND e.reverses_id IS NULL AND e.refused_by IS NULL AND NOT ${UNDONE('e')} ORDER BY exact DESC, e.id LIMIT 1`, [supplier.id, invoice]);
      /* "INV 7" beside "INV-7" is most likely the same paper: a question. */
      if (same && !same.exact && b.allow_duplicate !== true) {
        clash(`Bill ${same.invoice_number} from ${supplier.name} is already recorded: ${aed(same.gross)}, entered by ${sayWho(same.entered_by)} on ${same.on} (cost ${same.id}). ${invoice} looks like the same number. Is this a second, real bill?`, { duplicate_of: Number(same.id), ask_duplicate: true });
      }
      if (same?.exact) clash(`Bill ${invoice} from ${supplier.name} is already recorded: ${aed(same.gross)}, entered by ${sayWho(same.entered_by)} on ${same.on} (cost ${same.id}).`, { duplicate_of: Number(same.id) });
      const [g] = await tq(`SELECT i.visit_id FROM garage_invoice i JOIN garage g ON g.id = i.garage_id WHERE lower(i.number) = lower($1) AND lower(g.name) = lower($2) AND i.voided_at IS NULL LIMIT 1`, [invoice, supplier.name]);
      if (g) clash(`Bill ${invoice} from ${supplier.name} is already on garage visit ${g.visit_id}. It would count twice.`);
      checks.push(same ? { ok: false, text: `Bill ${same.invoice_number} from ${supplier.name} is already in. You said ${invoice} is a real one.` }
        : { ok: true, text: `No other bill has number ${invoice} from ${supplier.name}.` });
    }
    const twins = await tq(`SELECT e.id, e.entered_by, c.label, e.invoice_number FROM cost_entry e JOIN cost_category c ON c.code = e.category
        WHERE e.gross = $1::numeric AND e.bill_date = $2::date AND e.belongs_to = $3 AND e.plate IS NOT DISTINCT FROM $4 AND e.person_id IS NOT DISTINCT FROM $5::bigint
          AND e.fleet_id IS NOT DISTINCT FROM $6 AND e.reverses_id IS NULL AND e.refused_by IS NULL AND NOT ${UNDONE('e')} ORDER BY e.id DESC LIMIT 1`,
    [gross, billed, who.to, who.plate, who.person, who.fleet]);
    if (twins.length && b.allow_duplicate !== true) {
      const t = twins[0];
      clash(`${aed(gross)} for ${who.name} on ${billed} is already recorded once: ${t.label}, entered by ${sayWho(t.entered_by)} (cost ${t.id}). Is this a second, real bill?`, { duplicate_of: Number(t.id), ask_duplicate: true });
    }
    checks.push(twins.length ? { ok: false, text: `A second cost of ${aed(gross)} for ${who.name} on ${billed}. You said it is a real one.` }
      : { ok: true, text: `No other cost of this amount for ${who.name} that day.` });

    /* VAT COUNTED TWICE is a total typed in the box for the amount before VAT.
       It shows: the VAT is then not 5% of that box. A bill can hold lines
       without VAT, so it is said and not refused. */
    if (vat > 0 && Math.abs(vat - net * 0.05) > 0.05) checks.push({ ok: false, text: `The VAT is ${(100 * vat / net).toFixed(1)}% of ${aed(net)}, and VAT is 5%. Check that ${aed(net)} is the amount before VAT.` });
    /* A plate that moved. The cost goes to the car that carried it on the first
       day it covers (api/car_statement.js), which need not be the car that
       carries it today, so the person is told before he saves. */
    if (who.plate) {
      const [c] = await tq(`SELECT x.then_car, x.now_car, (SELECT p.plate FROM car_plate p WHERE p.car_id = x.then_car AND p.undone_at IS NULL ORDER BY p.to_day DESC NULLS FIRST, p.id DESC LIMIT 1) AS then_plate
          FROM (SELECT ${carOnSql('$1', '$2::date')} AS then_car, ${carOnSql('$1', '$3::date')} AS now_car) x`, [who.plate, from, dubaiIso()]);
      if (c?.then_car && c.now_car && String(c.then_car) !== String(c.now_car)) checks.push({ ok: false, text: `On ${from} the plate ${who.plate} was on another car${c.then_plate !== who.plate ? `, which carries ${c.then_plate} now` : ''}. This cost goes to that car, not to the one with ${who.plate} today.` });
    }
    /* A LOAN'S INSTALMENT IS NOT A LEASE. The value a car of ours loses is
       already its cost (api/car_cost.js), so a payment typed as a lease on top
       of it counts the same car twice. */
    if (type.code === 'car_lease' && who.plate) {
      const [h] = await tq(`SELECT h.held_as FROM car_holding h
          WHERE h.car_id = ${carOnSql('$1', '$2::date')} AND h.undone_at IS NULL AND h.from_day <= $2::date ORDER BY h.from_day DESC, h.id DESC LIMIT 1`, [who.plate, from]);
      if (h && ['owned', 'financed'].includes(h.held_as)) checks.push({ ok: false, text: `The car file says ${who.plate} is ${h.held_as === 'owned' ? 'owned' : 'bought with a loan'}, so its cost is the value it loses. An instalment typed here as well would count twice.` });
    }
    const need = await second(tq, type, gross, billed);
    checks.push({ ok: !need.needs, text: need.why });
    const pic = await proof(tq, type, b, dry);
    if (pic.used) checks.push({ ok: false, text: `The same picture is already on ${pic.used} other ${pic.used === 1 ? 'entry' : 'entries'}.` });
    if (!pic.sha && type.needs_proof) checks.push({ ok: false, text: `No picture of the bill: ${pic.why}` });
    if (!pic.sha && shares.some((s) => s.bearer === 'driver')) checks.push({ ok: false, text: 'A driver can be charged only with a picture of the bill. Without one the company pays that part.' });
    const book = await bookDays(tq, from, to, b.late === true, 'This bill');
    if (book.late) checks.push({ ok: false, text: `${monthName(book.late)} is closed, so it goes into ${monthName(monthOf(book.from))}, marked as belonging to ${monthName(book.late)}.` });

    const month = monthOf(book.from);
    const before = await typeInMonth(tq, type.code, month, who.fleet);
    const entryId = await insert(tq, { category: type.code, belongs_to: who.to, fleet_id: who.fleet, plate: who.plate, person_id: who.person, bill_date: billed, service_from: from, service_to: to,
      book_from: book.from, book_to: book.to, late_for: book.late, net, vat, gross, supplier_id: supplier?.id, invoice_number: invoice, description, receipt_sha: pic.sha, no_proof_why: pic.why,
      needs_second: need.needs, second_why: need.why, entered_by: by, ip }, shares);
    /* When it must be paid, and the expected line it answers (Stage 9). */
    const dueOn = await bookDue(kit, tq, { entry_id: entryId, billed, due_on: b.due_on, supplier, by });
    const answers = blank(b.overhead_id) ? null : await tieOverhead(kit, tq, { overhead_id: b.overhead_id, entry_id: entryId, by });
    const after = await typeInMonth(tq, type.code, month, who.fleet);
    const driver = shares.find((s) => s.bearer === 'driver');
    const added = r2(after.counted + after.waiting - before.counted - before.waiting);
    const spread = book.from !== book.to;
    return {
      id: dry ? null : entryId, category: type.code, label: type.label, for: who.name, fleet_id: who.fleet, net, vat, gross, needs_second: need.needs, checks,
      shares: shares.map((s) => ({ bearer: s.bearer, amount: s.amount, person_id: s.person?.id ?? null, name: s.person?.name ?? null })),
      effect: { month, before: before.counted, after: r2(before.counted + added), added, spread }, due_on: dueOn, answers: answers?.label ?? null,
      sentence: `${aed(gross)} with VAT for ${who.name}: ${type.label.toLowerCase()}${supplier ? ` from ${supplier.name}` : ''}, bill of ${billed}. `
        + (spread ? `It is spread by day over ${book.from} to ${book.to}: ${aed(added)} of it falls in ${monthName(month)}. ` : '')
        + `${type.label} for ${monthName(month)} goes from ${aed(before.counted)} to ${aed(before.counted + added)}${need.needs ? ', once a second person approves it' : ''}.`
        + (dueOn ? ` It is due on ${dueOn}.` : '') + (answers ? ` It answers ${answers.label}.` : '')
        + (driver ? ` ${driver.person.name}\u2019s part of ${aed(driver.amount)} stays with the company until a named person decides he pays it.` : ''),
    };
  };
  app.post('/api/costs/entry', write(recordCost)); 
  /* The two other doors a cost comes through: a bill for spare parts (api/upkeep_parts.js) and cash paid out of the office box (api/cashbox_routes.js). */
  costTools.record = recordCost;

  /* ── the two monthly totals ────────────────────────────────────────── */
  app.post('/api/costs/monthly', write(async (tq, b, by, { dry, fleet, ip }) => {
    await oneAtATime(tq);
    const month = aMonth(b.month); const last = monthEnd(month); const today = dubaiIso();
    if (last >= today) no(`${monthName(month)} is not over yet, so its total is not known. Record it from ${addDays(last, 1)}.`);
    const shut = await closedMonthRefusal(tq, [month]);
    if (shut) clash(shut);
    const items = (Array.isArray(b.items) ? b.items : []).filter((x) => x && !blank(x.amount));
    if (!items.length) no('Type at least one total.');
    const nameOf = await fleetNames(tq);
    const saved = [];
    for (const x of items) {
      const type = await typeOf(tq, x.category);
      if (!TOTALS.includes(type.code)) no('Only driver pay and Salik are recorded as one total a month.');
      const who = await subject(tq, type, { ...x, belongs_to: 'fleet' }, fleet);
      const label = `${type.code === 'payroll_total' ? 'Driver pay' : 'Salik'} for ${who.name}, ${monthName(month)}`;
      const gross = money(x.amount, label);
      const [same] = await tq(`SELECT e.id, e.gross::float AS gross, e.entered_by, ${WAITING('e')} AS waiting FROM cost_entry e WHERE e.category = $1 AND e.fleet_id = $2 AND e.service_from = $3::date
          AND e.reverses_id IS NULL AND e.refused_by IS NULL AND NOT ${UNDONE('e')} LIMIT 1`, [type.code, who.fleet, month]);
      if (same) clash(`${label} is already in: ${aed(same.gross)}, entered by ${sayWho(same.entered_by)}${same.waiting ? ', waiting for a second person' : ''}. Undo that one first if it is wrong.`, { duplicate_of: Number(same.id) });
      const checks = [{ ok: true, text: `No other total is in for ${who.name} and ${monthName(month)}.` }];
      let people = null; let vat = null; let net = null;
      if (type.code === 'payroll_total') {
        if (!/^\d{1,4}$/.test(String(x.people ?? '').trim()) || Number(x.people) < 1) no(`${label}: type how many people the total covers.`);
        people = Number(x.people); vat = 0; net = gross;
        /* One total is the whole month's pay, and only the number of people
           can show that it is not: 1 person beside 126 who drove. */
        const [w] = await tq(`SELECT count(DISTINCT coalesce(p.driver_id::text, 'a:' || t.platform || ':' || t.driver_ext_id))::int AS n
            FROM trip t LEFT JOIN driver_platform_id p ON p.platform = t.platform AND p.external_id = t.driver_ext_id
           WHERE t.fleet_id = $1 AND ${COMPLETED_SQL('t.status')} AND t.driver_ext_id IS NOT NULL AND t.platform <> 'fms'
             AND t.requested_at >= ($2::date::timestamp AT TIME ZONE 'Asia/Dubai') AND t.requested_at < (($3::date + 1)::timestamp AT TIME ZONE 'Asia/Dubai')`, [who.fleet, month, last]);
        const drove = Number(w.n);
        checks.push(people < drove ? { ok: false, text: `The total covers ${people} ${people === 1 ? 'person' : 'people'}, and ${drove} drivers completed a booking for ${who.name} in ${monthName(month)}. Check that it is everybody\u2019s pay.` }
          : { ok: true, text: `${drove} ${drove === 1 ? 'driver' : 'drivers'} completed a booking for ${who.name} in ${monthName(month)}, and the total covers ${people} ${people === 1 ? 'person' : 'people'}.` });
        const [lines] = await tq(`SELECT count(*)::int AS n FROM driver_ledger_standing WHERE type_code = 'salary' AND effective_on BETWEEN $1::date AND $2::date`, [month, last]);
        if (Number(lines.n)) checks.push({ ok: false, text: `${lines.n} salary ${Number(lines.n) === 1 ? 'entry is' : 'entries are'} also on Monthly payroll for ${monthName(month)}. The two are never added together: the entries count once every driver has one, and until then this total does.` });
      } else {
        if (!blank(x.vat)) { vat = money(x.vat, 'The VAT', { zero: true }); if (vat >= gross) no('The VAT is part of the total, so it must be less than it.'); net = r2(gross - vat); }
        /* One source. What the statement line reads for these days decides, so two
           statements that cover half the month each count as one that covers it
           (before, the total was saved beside them and used for nothing). */
        const held = await costStatement(tq, { from: month, to: last, fleet: who.fleet });
        const from = held.cost_of_revenue.find((l) => l.key === 'salik_paid').parts?.some((p) => p.basis === 'statement');
        if (from) clash(`${label} already comes from the Salik statement. One source only, or it would count twice.`);
        const [wait] = await tq(`SELECT file_name FROM statement_import WHERE kind = 'salik' AND fleet_id = $1 AND status = 'waiting' AND covers_from <= $3::date AND covers_to >= $2::date LIMIT 1`, [who.fleet, month, last]);
        if (wait) clash(`The Salik statement "${wait.file_name}" covers days of ${monthName(month)} and waits for a second person. Answer that one first.`);
      }
      const paid = blank(x.paid_on) ? last : day(x.paid_on, type.code === 'payroll_total' ? 'The date paid' : 'The date of the statement');
      if (paid > today) no('The date paid is in the future.');
      const need = await second(tq, type, gross, paid);
      checks.push({ ok: !need.needs, text: need.why });
      const pic = await proof(tq, type, x, dry);
      if (!pic.sha && pic.why) checks.push({ ok: false, text: `No picture: ${pic.why}` });
      const eid = await insert(tq, { category: type.code, belongs_to: 'fleet', fleet_id: who.fleet, plate: null, person_id: null, bill_date: paid, service_from: month, service_to: last, book_from: month, book_to: last,
        late_for: null, net, vat, gross, people, description: text(x.note, 'The note') || label, receipt_sha: pic.sha, no_proof_why: pic.why, needs_second: need.needs, second_why: need.why, entered_by: by, ip },
      [{ bearer: 'company', amount: gross }]);
      saved.push({ id: dry ? null : eid, category: type.code, fleet_id: who.fleet, for: who.name, amount: gross, people, needs_second: need.needs, checks,
        sentence: `${label}: ${aed(gross)}${people ? ` for ${people} ${people === 1 ? 'person' : 'people'}` : ''}${need.needs ? '. It counts once a second person approves it.' : '.'}` });
    }
    const st = await costStatement(tq, { from: month, to: last, fleet: fleet || null });
    return { month, saved, cost_of_revenue: st.cost_of_revenue.map((l) => ({ key: l.key, value: l.value, state: l.state, state_text: l.state_text, note: l.note, absent_reason: l.absent_reason ?? null })),
      sentence: saved.map((s) => s.sentence).join(' ') };
  }));

  /* ── the second person ─────────────────────────────────────────────── */
  const rowFor = async (tq, v, fleet) => {
    const [e] = await tq(`SELECT e.*, e.gross::float AS g, to_char(e.book_from, 'YYYY-MM-DD') AS bf, to_char(e.book_to, 'YYYY-MM-DD') AS bt, to_char(e.service_from, 'YYYY-MM-DD') AS sf, to_char(e.service_to, 'YYYY-MM-DD') AS st,
          to_char(e.bill_date, 'YYYY-MM-DD') AS bd, c.label, coalesce(c.line, 'stock') AS line, c.ledger_type, c.source FROM cost_entry e JOIN cost_category c ON c.code = e.category
        WHERE e.id = $1::bigint AND ($2::text IS NULL OR e.fleet_id = $2) FOR UPDATE OF e`, [id(v, 'That cost'), fleet]);
    if (!e) missing('There is no such cost.');
    return e;
  };
  /* The months a write touches must be open. The end of a year's policy is in
     months that cannot be closed yet. */
  const openFor = async (tq, e) => { const shut = await closedMonthRefusal(tq, [[e.bf, e.bt]]); if (shut) clash(shut); };
  /* One line on the driver's account for his part of a cost, or the line that
     gives it back when the cost is undone. Same table, same signs, same audit
     as every other line there (sql/schema_v78.sql). */
  const chargeDriver = async (tq, { person, amount, type, on, by, ip, note, ref, sha }) => {
    const [t] = await tq(`SELECT code, direction, book, label FROM ledger_type WHERE code = $1 AND active`, [type]);
    if (!t) clash('That kind of line is no longer used on driver accounts.');
    const p = await personOf(tq, person);
    const [row] = await tq(`INSERT INTO driver_ledger (person_id, person_name, resolved_from, type_code, direction, book, amount, settles_via, effective_on, entered_by, entered_ip, note, source_ref, receipt_sha)
        VALUES ($1, $2, 'cost_book', $3, $4, $5, $6::numeric, 'none', $7::date, $8, $9, $10, $11, $12) RETURNING id`,
    [p.id, p.name, t.code, t.direction, t.book, r2(Math.abs(amount) * t.direction), on, by, ip, note, ref, sha]);
    await audit(tq, by, ip, p.id, note, { cost: ref, type: t.code, amount: Math.abs(amount), effective_on: on });
    return { id: Number(row.id), name: p.name, label: t.label };
  };
  /* An undone cost gives the driver back what he was charged for it, at the
     moment the undoing counts. */
  const giveBack = async (tq, rev, by, ip) => {
    const rows = await tq(`SELECT s.id, s.amount::float AS amount, s.person_id FROM cost_share s WHERE s.entry_id = $1 AND s.bearer = 'driver' AND s.decision = 'charge' AND s.ledger_entry_id IS NULL`, [rev.id]);
    for (const s of rows) {
      const l = await chargeDriver(tq, { person: s.person_id, amount: s.amount, type: 'deduction_waived', on: dubaiIso(), by, ip, note: `Given back: cost ${rev.reverses_id} was undone. ${rev.reversal_why}`, ref: `cost:${rev.id}`, sha: null });
      await tq(`UPDATE cost_share SET ledger_entry_id = $2 WHERE id = $1`, [s.id, l.id]);
    }
    /* A driver's part of an accident is a line of its own (sql/schema_v169.sql):
       undone here, he gets it back the same way. */
    for (const s of await tq(`SELECT s.id, s.accident_id, s.amount::float AS amount, s.person_id FROM accident_money m JOIN accident_share s ON s.id = m.share_id WHERE m.cost_entry_id = $1 AND s.given_back_id IS NULL`, [rev.reverses_id])) {
      const l = await chargeDriver(tq, { person: s.person_id, amount: s.amount, type: 'deduction_waived', on: dubaiIso(), by, ip, note: `Given back: his part of an accident was undone. ${rev.reversal_why}`, ref: `accident:${s.accident_id}`, sha: null });
      await tq(`UPDATE accident_share SET given_back_id = $2 WHERE id = $1`, [s.id, l.id]);
    }
  };
  Object.assign(costTools, { typeOf, oneAtATime, second, proof, bookDays, insert, chargeDriver });

  /* WHAT CAME WITH A BILL GOES WITH IT when it is turned down (review of
     2026-12-28). Only the cost was marked, and two things it had made stood on:
       · the payment of a purchase from the cash box. The purchase asked for its
         cost again, a second payment was written, and a supplier billed 1,500
         read as paid 3,000;
       · its parts on the shelf, usable, at the price of a bill in no total: one
         of 5,250 turned down after its parts were used left 5,250 on a car.
     So the payment is undone here, the parts leave the shelf, and where some of
     them are gone already the bill is not turned down before they come back. */
  const dropWithIt = async (tq, e, by, why) => {
    const said = [];
    const parts = await tq(`SELECT p.name, sum(m.qty)::float AS qty, ((SELECT sum(y.qty) FROM part_move y WHERE y.part_id = m.part_id AND y.undone_at IS NULL) - sum(m.qty))::float AS rest
        FROM part_move m JOIN part p ON p.id = m.part_id WHERE m.cost_entry_id = $1 AND m.undone_at IS NULL GROUP BY m.part_id, p.name ORDER BY p.name`, [e.id]);
    const gone = parts.filter((p) => p.rest < -0.005);
    if (gone.length) clash(`${gone.map((p) => p.name).join(', ')} of this bill ${gone.length === 1 ? 'was' : 'were'} used on a car or counted off the shelf already. Take that back first, on Spare parts, then turn the bill down.`);
    if (parts.length) { await tq(`UPDATE part_move SET undone_by = $2, undone_at = clock_timestamp(), undone_why = $3 WHERE cost_entry_id = $1 AND undone_at IS NULL`, [e.id, by, `The bill was turned down: ${why}`]); said.push(`${parts.map((p) => p.name).join(', ')} ${parts.length === 1 ? 'is' : 'are'} off the shelf again.`); }
    const paid = await tq(`SELECT DISTINCT p.id, to_char(p.paid_on, 'YYYY-MM-DD') AS on FROM supplier_payment_part x JOIN supplier_payment p ON p.id = x.payment_id WHERE x.entry_id = $1 AND p.reference = 'office cash box' AND p.undone_by IS NULL AND p.refused_by IS NULL`, [e.id]);
    if (paid.length) {
      const shut = await closedMonthRefusal(tq, paid.map((p) => p.on)); if (shut) clash(shut);
      await tq(`UPDATE supplier_payment SET undone_by = $2, undone_at = now(), undone_why = $3 WHERE id = ANY($1::bigint[])`, [paid.map((p) => p.id), by, `The bill was turned down: ${why}`]);
      said.push('Its payment from the cash box is undone too, so that purchase waits for Finance again.');
    }
    return said.length ? ` ${said.join(' ')}` : '';
  };

  const aboutCost = (e) => ({ type: 'cost', id: Number(e.id), name: e.label });
  const answerCost = async (tq, b, by, { fleet, ip }) => {
    await oneAtATime(tq);
    const yes = b.answer === 'approve';
    if (!yes && b.answer !== 'refuse') no('Say whether you approve it or not.');
    if (!blank(b.statement_id)) {
      const [i] = await tq(`SELECT *, to_char(covers_from, 'YYYY-MM-DD') AS a, to_char(covers_to, 'YYYY-MM-DD') AS z, read_total::float AS total FROM statement_import WHERE id = $1::bigint AND ($2::text IS NULL OR fleet_id = $2) FOR UPDATE`, [id(b.statement_id, 'That statement'), fleet]);
      if (!i) missing('There is no such statement.');
      if (i.status !== 'waiting') clash('That statement was already answered.');
      if (!yes) { await endImport(tq, i, 'refused', by, reason(b.why, 'Say why it is turned down.')); return { id: Number(i.id), sentence: `"${i.file_name}" is turned down and is in no total.` }; }
      refuseOwn(no, by, i.loaded_by, 'A second person must approve it: you loaded it yourself.');
      const shut = await closedMonthRefusal(tq, [[i.a, i.z]]); if (shut) clash(shut);
      await tq(`UPDATE statement_import SET status = 'ok', approved_by = $2, approved_at = now() WHERE id = $1`, [i.id, by]);
      const gone = await replaceTotals(tq, i, by, ip);
      await matchTolls(tq, { importId: i.id }); // who had the car at each crossing (src/toll_match.js)
      return { id: Number(i.id), sentence: `Approved: "${i.file_name}", ${aed(i.total)}.${gone}` };
    }
    if (!blank(b.garage_second_id)) return answerGarage(tq, b, by, { fleet });
    const e = await rowFor(tq, b.id, fleet);
    if (e.refused_by) clash('That cost was already turned down.');
    if (e.approved_by) clash(`That cost was already approved by ${sayWho(e.approved_by)}.`);
    if (!e.needs_second) clash('That cost needs no second person. Undo it if it is wrong.');
    await openFor(tq, e);
    if (!yes) {
      const why = reason(b.why, 'Say why it is turned down.');
      const with_it = await dropWithIt(tq, e, by, why);
      await tq(`UPDATE cost_entry SET refused_by = $2, refused_at = now(), refused_why = $3 WHERE id = $1`, [e.id, by, why]);
      return { id: Number(e.id), sentence: `${e.label} of ${aed(Math.abs(e.g))} is turned down and is in no total.${with_it}`,
        log: { about: aboutCost(e), before: { state: 'waiting' }, after: { state: 'turned down', amount: e.g, why: String(b.why || '').slice(0, 200) } } };
    }
    refuseOwn(no, by, e.entered_by, 'A second person must approve it: you entered it yourself.');
    await tq(`UPDATE cost_entry SET approved_by = $2, approved_at = now() WHERE id = $1`, [e.id, by]);
    if (e.reverses_id) await giveBack(tq, e, by, ip);
    return { id: Number(e.id), sentence: `Approved: ${e.label.toLowerCase()} of ${aed(Math.abs(e.g))}, entered by ${sayWho(e.entered_by)}.${e.reverses_id ? ' The cost it undoes no longer counts.' : ''}`,
      log: { about: aboutCost(e), before: { state: 'waiting' }, after: { state: 'approved', amount: e.g } } };
  };
  app.post('/api/costs/approve', write(answerCost));
  costTools.answer = answerCost; // End of service answers its own month's line (api/service_routes.js)

  /* ── undoing a cost: a second entry, below zero ────────────────────── */
  const undo = async (tq, e, why, by, ip, { force = null } = {}) => {
    const total = TOTALS.includes(e.category);
    if (total) await openFor(tq, e);
    const book = total ? { from: e.bf, to: e.bt, late: null } : await bookDays(tq, e.bf, e.bt, true, 'The line that undoes it');
    const type = await typeOf(tq, e.category);
    const need = force || (e.needs_second ? { needs: true, why: type.second_person === 'always' ? 'Pay always needs a second person.' : 'The cost it undoes needed one.' } : { needs: false, why: 'The cost it undoes needed no second person.' });
    const shares = await tq(`SELECT bearer, amount::float AS amount, person_id, reason, decision FROM cost_share WHERE entry_id = $1 ORDER BY id`, [e.id]);
    const rid = await insert(tq, { category: e.category, belongs_to: e.belongs_to, fleet_id: e.fleet_id, plate: e.plate, person_id: e.person_id, bill_date: e.bd, service_from: e.sf, service_to: e.st, book_from: book.from, book_to: book.to, late_for: book.late,
      net: e.net == null ? null : -Number(e.net), vat: e.vat == null ? null : -Number(e.vat), gross: -e.g, people: e.people, supplier_id: e.supplier_id, invoice_number: e.invoice_number, description: `Undoes cost ${e.id}: ${e.description}`,
      reverses_id: e.id, reversal_why: why, needs_second: need.needs, second_why: need.why, entered_by: by, ip },
    shares.map((s) => ({ bearer: s.bearer, amount: -s.amount, person: s.person_id == null ? null : { id: s.person_id }, reason: s.reason, ...(s.decision ? { decision: s.decision, decided_by: by, decision_why: why } : {}) })));
    if (!need.needs) await giveBack(tq, { id: rid, reverses_id: e.id, reversal_why: why }, by, ip);
    return { id: rid, need, book };
  };
  const reverse = async (tq, b, by, { dry, fleet, ip }) => {
    await oneAtATime(tq);
    const e = await rowFor(tq, b.id, fleet);
    const why = reason(b.why, 'Say why it is undone.');
    if (e.reverses_id) clash('That line already undoes another. Record the cost again instead.');
    if (e.refused_by) clash('That cost was turned down, so it is in no total already.');
    /* An undoing that was turned down undid nothing, and may be asked again: a
       pay total whose undoing was refused once could be neither undone nor
       typed again, so its month was wrong for good (review of 2026-12-25). */
    const [r] = await tq(`SELECT id FROM cost_entry WHERE reverses_id = $1 AND refused_by IS NULL`, [e.id]);
    if (r) clash('It is already undone, or waiting for a second person to undo it.');
    if (e.needs_second && !e.approved_by) clash('It still waits for a second person, so it is in no total. Turn it down instead.', { waiting: true });
    /* A bill the supplier was paid for cannot vanish from under the payment. */
    const paid = await paidOn(tq, e.id);
    if (paid) clash(`${aed(paid.amount)} was paid against it on ${paid.paid_on} (payment ${paid.id}). Undo that payment first, on Suppliers.`);
    const seen = await costAtBank(tq, e.id);
    if (seen) clash(`The bank line of ${seen.booked_on} is matched to it. Undo that match first, on Bank match.`);
    /* Nor from under the parts it put on the shelf (api/upkeep_parts.js). */
    const [shelf] = await tq(`SELECT count(*)::int AS n FROM part_move WHERE cost_entry_id = $1 AND undone_at IS NULL`, [e.id]);
    if (shelf.n) clash(`${shelf.n} ${shelf.n === 1 ? 'part' : 'parts'} on the shelf came with this bill. Take ${shelf.n === 1 ? 'it' : 'them'} back first, on Spare parts.`);
    const u = await undo(tq, e, why, by, ip);
    return { id: dry ? null : u.id, needs_second: u.need.needs,
      sentence: `${e.label} of ${aed(e.g)} is undone by a second line of ${e.g < 0 ? aed(-e.g) : `minus ${aed(e.g)}`}. Both stay on the list.${u.need.needs ? ' It counts once a second person approves it.' : ''}${u.book.late ? ` ${monthName(monthOf(e.bf))} is closed, so the line goes into ${monthName(monthOf(u.book.from))}.` : ''}`,
      log: { about: aboutCost(e), before: { state: 'counts', amount: e.g }, after: { state: u.need.needs ? 'undone, once a second person approves' : 'undone', why } } };
  };
  app.post('/api/costs/reverse', write(reverse));
  costTools.reverse = reverse;

  /* ── a driver's part: a named person decides ───────────────────────── */
  app.post('/api/costs/decide', write(async (tq, b, by, { dry, fleet, ip }) => {
    await oneAtATime(tq);
    const [s] = await tq(`SELECT s.id, s.entry_id, s.amount::float AS amount, s.person_id, s.decision, s.reason, d.full_name AS name FROM cost_share s JOIN driver d ON d.id = s.person_id
        WHERE s.id = $1::bigint AND s.bearer = 'driver' AND ($2::text IS NULL OR s.fleet_id = $2) FOR UPDATE OF s`, [id(b.share_id, 'That part'), fleet]);
    if (!s) missing('There is no such part of a cost.');
    if (s.decision) clash('That was already decided.');
    const e = await rowFor(tq, s.entry_id, fleet);
    if (e.refused_by) clash('That cost was turned down.');
    if (e.needs_second && !e.approved_by) clash('The cost itself still waits for a second person. Approve it first.');
    const [u] = await tq(`SELECT 1 AS x FROM cost_entry WHERE reverses_id = $1 AND refused_by IS NULL`, [e.id]);
    if (u) clash('That cost is undone, or waiting to be.');
    const charge = b.decision === 'charge';
    if (!charge && b.decision !== 'company') no('Say whether the driver pays it or the company does.');
    const why = reason(b.why);
    await openFor(tq, e);
    if (!charge) {
      await tq(`UPDATE cost_share SET decision = 'company', decided_by = $2, decided_at = now(), decision_why = $3 WHERE id = $1`, [s.id, by, why]);
      return { id: Number(s.id), sentence: `The company pays ${aed(s.amount)} of this ${e.label.toLowerCase()}. Nothing is written on ${s.name}\u2019s account.` };
    }
    refuseOwn(no, by, e.entered_by, 'Someone other than the person who entered the cost decides that a driver pays.');
    const [t] = await tq(`SELECT needs_proof FROM ledger_type WHERE code = $1`, [e.ledger_type]);
    if (t?.needs_proof && !e.receipt_sha) no('A charge to a driver needs the picture of the bill, and this cost has none. Undo it and enter it again with the picture, or let the company pay.');
    const today = dubaiIso();
    const [bal] = await tq(`SELECT coalesce(sum(amount), 0)::float AS b FROM driver_ledger WHERE person_id = $1 AND book = 'deduction' AND entry_source <> 'verification'`, [s.person_id]);
    const l = await chargeDriver(tq, { person: s.person_id, amount: s.amount, type: e.ledger_type, on: today, by, ip, note: `${e.label}${e.plate ? ` on ${e.plate}` : ''}, bill of ${e.bd}: ${why}`, ref: `cost:${e.id}`, sha: e.receipt_sha });
    await tq(`UPDATE cost_share SET decision = 'charge', decided_by = $2, decided_at = now(), decision_why = $3, ledger_entry_id = $4 WHERE id = $1`, [s.id, by, why, l.id]);
    return { id: Number(s.id), ledger_entry_id: dry ? null : l.id, sentence: `${l.name} pays ${aed(s.amount)}. His deductions go from ${aed(bal.b)} to ${aed(bal.b + s.amount)}, and the company\u2019s cost falls by the same amount.` };
  }));

  /* ── the cost book, as a list ──────────────────────────────────────── */
  app.get('/api/costs/entries', read(async (req) => {
    const fleet = fleetOf(req); const today = dubaiIso();
    const month = blank(req.query.month) ? null : aMonth(req.query.month);
    const from = month || (isDay(String(req.query.from || '')) ? String(req.query.from) : monthOf(today));
    const to = month ? monthEnd(month) : isDay(String(req.query.to || '')) ? String(req.query.to) : today;
    const rows = await q(`SELECT e.id, e.category, c.label, coalesce(c.line, 'stock') AS line, e.belongs_to, e.fleet_id, e.plate, e.person_id::text AS person_id, d.full_name AS person_name, to_char(e.bill_date, 'YYYY-MM-DD') AS bill_date,
          to_char(e.service_from, 'YYYY-MM-DD') AS service_from, to_char(e.service_to, 'YYYY-MM-DD') AS service_to, to_char(e.late_for, 'YYYY-MM-DD') AS late_for,
          e.net::float AS net, e.vat::float AS vat, e.gross::float AS gross, e.people, sp.name AS supplier, e.invoice_number, e.description, e.receipt_sha, e.no_proof_why, e.reverses_id, e.reversal_why,
          (SELECT r.id FROM cost_entry r WHERE r.reverses_id = e.id AND r.refused_by IS NULL) AS undone_by_id,
          CASE WHEN e.refused_by IS NOT NULL THEN 'turned down' WHEN ${WAITING('e')} THEN 'waiting' WHEN ${UNDONE('e')} THEN 'undone' WHEN e.reverses_id IS NOT NULL THEN 'undoes another' ELSE 'counts' END AS state,
          e.entered_by, to_char(e.entered_at AT TIME ZONE 'Asia/Dubai', 'YYYY-MM-DD') AS entered_on, e.approved_by, to_char(e.approved_at AT TIME ZONE 'Asia/Dubai', 'YYYY-MM-DD') AS approved_on, e.refused_by, e.refused_why, e.second_why,
          ${OWN_PART('e')}::float AS company_part,
          (SELECT jsonb_agg(jsonb_build_object('id', s.id, 'bearer', s.bearer, 'amount', s.amount::float, 'person_id', s.person_id, 'name', dd.full_name, 'reason', s.reason, 'decision', s.decision, 'decided_by', s.decided_by, 'decision_why', s.decision_why, 'ledger_entry_id', s.ledger_entry_id) ORDER BY s.id)
             FROM cost_share s LEFT JOIN driver dd ON dd.id = s.person_id WHERE s.entry_id = e.id) AS shares
        FROM cost_entry e JOIN cost_category c ON c.code = e.category LEFT JOIN supplier sp ON sp.id = e.supplier_id LEFT JOIN driver d ON d.id = e.person_id
       WHERE ($1::text IS NULL OR e.fleet_id = $1) AND ((e.book_from <= $3::date AND e.book_to >= $2::date) OR ${WAITING('e')}) ORDER BY e.entered_at DESC, e.id DESC LIMIT 501`, [fleet, from, to]);
    const nameOf = await fleetNames(q);
    const statements = await statementsOf(q, fleet, from, to);
    /* Garage bills above the limit wait here too (api/garage_second.js). */
    const garage = (await garageWaiting(q, { fleet })).map((g) => ({ ...g, fleet_name: g.fleet_id ? nameOf(g.fleet_id) : null }));
    const N = (v) => (v == null ? null : Number(v));
    return { from, to, truncated: rows.length > 500, entries: rows.slice(0, 500).map((e) => ({ ...e, id: Number(e.id), person_id: N(e.person_id), reverses_id: N(e.reverses_id), undone_by_id: N(e.undone_by_id), fleet_name: e.fleet_id ? nameOf(e.fleet_id) : null })),
      waiting: rows.filter((e) => e.state === 'waiting').length + statements.filter((s) => s.status === 'waiting').length + garage.length,
      to_decide: rows.filter((e) => e.state === 'counts' && (e.shares || []).some((s) => s.bearer === 'driver' && !s.decision)).length, statements, garage };
  }));

  app.post('/api/costs/supplier/retire', write(async (tq, b, by) => {
    const [s] = await tq(`SELECT id, name, retired_at FROM supplier WHERE id = $1::bigint FOR UPDATE`, [id(b.id, 'That supplier')]);
    if (!s) missing('That supplier is not on the list.');
    if (s.retired_at) clash(`${s.name} was already taken off the list.`);
    await tq(`UPDATE supplier SET retired_at = now(), retired_by = $2 WHERE id = $1`, [s.id, by]);
    return { id: Number(s.id), sentence: `${s.name} is off the list. Its bills stay as they are.` };
  }));

  /* ── the Salik statement ───────────────────────────────────────────── */
  const statementsOf = async (tq, fleet, from, to) => (await tq(`SELECT i.id, i.fleet_id, i.account, to_char(i.covers_from, 'YYYY-MM-DD') AS covers_from, to_char(i.covers_to, 'YYYY-MM-DD') AS covers_to, i.file_name,
        i.stated_total::float AS stated_total, i.read_total::float AS read_total, i.lines, i.lines_kept, i.lines_repeated, i.status, i.why, i.loaded_by, to_char(i.loaded_at AT TIME ZONE 'Asia/Dubai', 'YYYY-MM-DD') AS loaded_on, i.approved_by, i.ended_by
      FROM statement_import i WHERE ($1::text IS NULL OR i.fleet_id = $1) AND ((i.covers_from <= $3::date AND i.covers_to >= $2::date) OR i.status = 'waiting') ORDER BY i.loaded_at DESC, i.id DESC LIMIT 100`, [fleet, from, to]))
    .map((s) => ({ ...s, id: Number(s.id) }));
  const endImport = async (tq, i, status, by, why) => {
    await tq(`UPDATE toll_crossing SET live = false WHERE import_id = $1 AND live`, [i.id]);
    await tq(`UPDATE statement_import SET status = $2, ended_by = $3, ended_at = now(), why = $4 WHERE id = $1`, [i.id, status, by, why]);
  };
  /* A typed total for a month the statements now cover in full is undone, in
     the same transaction: one source (the header of api/cost_statement.js). */
  const replaceTotals = async (tq, i, by, ip) => {
    const old = await tq(`SELECT e.id, e.gross::float AS gross, e.approved_by, e.needs_second, to_char(e.service_from, 'YYYY-MM-DD') AS month FROM cost_entry e
        WHERE e.category = 'salik_total' AND e.fleet_id = $1 AND e.reverses_id IS NULL AND e.refused_by IS NULL AND NOT ${UNDONE('e')} AND e.service_from <= $3::date AND e.service_to >= $2::date`, [i.fleet_id, i.a, i.z]);
    let said = '';
    for (const o of old) {
      const st = await costStatement(tq, { from: o.month, to: monthEnd(o.month), fleet: i.fleet_id });
      if (!st.cost_of_revenue.find((l) => l.key === 'salik_paid').parts?.some((p) => p.basis === 'statement')) continue;
      const why = `Replaced by the Salik statement "${i.file_name}"`;
      if (o.needs_second && !o.approved_by) await tq(`UPDATE cost_entry SET refused_by = $2, refused_at = now(), refused_why = $3 WHERE id = $1`, [o.id, by, why]);
      else {
        /* An undoing that still waits would be a second one of the same total. */
        await tq(`UPDATE cost_entry SET refused_by = $2, refused_at = now(), refused_why = $3 WHERE reverses_id = $1 AND refused_by IS NULL`, [o.id, by, why]);
        await undo(tq, await rowFor(tq, o.id, null), why, by, ip, { force: { needs: false, why } });
      }
      said += ` It replaces the ${aed(o.gross)} typed for ${monthName(o.month)}.`;
    }
    return said;
  };
  const noTwin = async (tq, { imp, lines, a, z, file, reading }) => {
    /* THE SAME CROSSINGS UNDER ANOTHER NAME. A crossing is known by its
       account, moment, gate, plate, tag and amount. The same file saved again
       and loaded with the account typed another way, with fewer columns
       chosen, or for the other fleet differs in one of those, and every line
       was taken a second time (AED 25 became 75, the review of 2026-12-25).
       So a line that agrees in moment and amount with one already in, and in
       everything both of them say, is that line: on one account whatever is
       left empty, on two accounts when the plate or the tag is the same. Two
       lines that both carry Salik's own number are two crossings, whatever else
       they share: the number is what a crossing is known by. Two lines with no
       number that are alike in everything never get here (the unique index), so
       only that pair is let through: the same file loaded column by column and
       as Salik's own report was counted twice (found 2026-12-29). */
    const same = (c) => `(k.${c} IS NULL OR o.${c} IS NULL OR k.${c} = o.${c})`;
    const [twin] = await tq(`SELECT count(DISTINCT k.id)::int AS n, min(i.file_name) AS file, min(i.account) AS account, min(i.fleet_id) AS fleet_id
        FROM toll_crossing k JOIN toll_crossing o ON o.crossed_at = k.crossed_at AND o.amount = k.amount AND o.live AND o.import_id <> k.import_id
        JOIN statement_import i ON i.id = o.import_id
       WHERE k.import_id = $1 AND k.live AND o.crossed_day BETWEEN $2::date AND $3::date
         AND (k.txn_id IS NULL OR o.txn_id IS NULL) AND ${same('gate')} AND ${same('plate')} AND ${same('tag')} AND (o.account = k.account OR o.plate = k.plate OR o.tag = k.tag)
         AND (k.txn_id IS NOT NULL OR o.txn_id IS NOT NULL OR NOT (o.account = k.account AND o.gate IS NOT DISTINCT FROM k.gate AND o.plate IS NOT DISTINCT FROM k.plate AND o.tag IS NOT DISTINCT FROM k.tag))`, [imp, a, z]);
    if (Number(twin.n)) {
      const nameOf = await fleetNames(tq);
      clash(`${twin.n} of the ${lines} crossings ${Number(twin.n) === 1 ? 'is' : 'are'} already in from "${twin.file}", loaded for ${nameOf(twin.fleet_id)} under account ${twin.account}: the same moment and the same amount. They would count twice. Check the fleet, the account and the columns, or take "${twin.file}" out first.`, { file, reading, twins: Number(twin.n) });
    }
  };
  /* SALIK'S OWN REPORT (src/known_files.js): the company, the days and the total
     are read from it and nobody types anything. It counts at once, whatever its
     total (the operator, 2026-12-29): a second person had nothing to compare,
     because every figure is the file's own and has to add up, and no driver pays
     a toll before the pay run, which has a second person. Every report starts at
     the first of the month again, so only crossings not in yet are written, and
     a report that brings none is answered and not kept. */
  const loadReport = async (tq, { K, b, by, ip, dry, fleet, name, sha, bytes, file }) => {
    if (K.refused) no(K.refused);
    await oneAtATime(tq);
    const [before] = await tq(`SELECT fleet_id FROM statement_import WHERE kind = 'salik' AND account = $1 AND status IN ('ok', 'waiting') ORDER BY id DESC LIMIT 1`, [K.account]);
    const own = await fileOwner(tq, { what: 'Salik account', number: K.account, plates: K.plates, was: before?.fleet_id || null, chosen: b.fleet_id, fleet, no });
    const at = (l) => `${l.day} ${l.time}`;
    const held = new Map((await tq(`SELECT txn_id, amount::float AS amount, plate, to_char(crossed_at AT TIME ZONE 'Asia/Dubai', 'YYYY-MM-DD HH24:MI:SS') AS at FROM toll_crossing WHERE live AND txn_id = ANY($1::text[])`, [K.lines.map((l) => l.txn)])).map((r) => [r.txn_id, r]));
    const L = K.lines.filter((l) => !held.has(l.txn)); const repeated = K.lines.length - L.length;
    const moved = K.lines.filter((l) => { const h = held.get(l.txn); return h && (h.amount !== l.amount || h.plate !== l.plate || h.at !== at(l)); }).length;
    const taken = takenAt(b.taken_at, `${K.last.day} ${K.last.time}`); const until = [K.to, taken ? dubaiIso(new Date(taken)) : dubaiIso()].sort()[0];
    const quiet = Math.round((Date.parse(until) - Date.parse(K.last.day)) / 864e5);
    const some = (n) => `${n.toLocaleString('en-US')} ${n === 1 ? 'crossing' : 'crossings'}`; const sum = r2(L.reduce((x, l) => x + l.amount, 0));
    const reading = { lines: K.lines.length, read_total: K.read_total, from: K.from, to: K.to, complete_to: K.complete_to, last: at(K.last), quiet: Math.max(0, quiet) };
    const checks = [{ ok: true, text: `Its ${some(K.lines.length)} add up to the total printed on it, ${aed(K.read_total)}.` }, ...own.lines,
      { ok: true, text: repeated ? `${some(repeated)} ${repeated === 1 ? 'was' : 'were'} in already and ${repeated === 1 ? 'is' : 'are'} not counted twice.` : 'None of its crossings was in before.' },
      K.complete_to === K.last.day ? { ok: true, text: `It holds every crossing up to the end of ${K.complete_to}.` } : { ok: false, text: `Its last crossing is at ${K.last.time.slice(0, 5)} on ${K.last.day}, so that day is not whole yet. The next file completes it.` },
      ...(quiet >= 2 ? [{ ok: false, text: `Salik has charged nothing after ${K.last.day}, though the file goes to ${until}. Look at the Salik balance: Salik stops charging when it is short.` }] : []),
      ...(moved ? [{ ok: false, text: `${some(moved)} came in before with another time, car or amount. What came first is kept. Tell whoever looks after the app.` }] : [])];
    const out = { step: 'done', kind: 'salik', known: true, file, fleet_id: own.fleet, fleet_name: own.name, account: K.account, reading, kept: L.length, kept_total: sum, repeated, needs_second: false, checks };
    /* Nothing new, and no day longer known to be whole: there is nothing to keep. */
    const [reach] = await tq(`SELECT max(complete_to)::text AS z FROM statement_import WHERE kind = 'salik' AND account = $1 AND status = 'ok' AND to_char(covers_from, 'YYYY-MM') = $2`, [K.account, K.from.slice(0, 7)]);
    if (!L.length && reach?.z && reach.z >= K.complete_to) return { ...out, id: null, nothing: true, sentence: `${own.name}: nothing new. All ${some(K.lines.length)} of this file were in already.` };
    if (L.length) { const days = L.map((l) => l.day).sort(); const shut = await closedMonthRefusal(tq, [[days[0], days[days.length - 1]]]); if (shut) clash(shut); }
    const [row] = await tq(`INSERT INTO statement_import (kind, fleet_id, account, covers_from, covers_to, complete_to, file_to, file_name, file_sha256, file_bytes, column_map, stated_total, read_total, lines, lines_kept, lines_repeated, status, loaded_by)
        VALUES ('salik', $1, $2, $3::date, $4::date, $5::date, $6::date, $7, $8, $9, '{"known":"salik"}'::jsonb, $10::numeric, $10::numeric, $11, $12, $13, 'ok', $14) RETURNING id`,
    [own.fleet, K.account, K.from, K.last.day, K.complete_to, until, name, sha, bytes, K.read_total, K.lines.length, L.length, repeated, by]);
    const imp = Number(row.id);
    if (L.length) {
      await tq(`INSERT INTO toll_crossing (import_id, fleet_id, account, line_no, crossed_at, crossed_day, posted_on, gate, plate, tag, amount, nth, txn_id)
          SELECT $1, $2, $3, x.r, (x.d || ' ' || x.t)::timestamp AT TIME ZONE 'Asia/Dubai', x.d::date, x.po::date, x.g, x.p, x.tg, x.a, 1, x.id
            FROM unnest($4::int[], $5::text[], $6::text[], $7::text[], $8::text[], $9::text[], $10::text[], $11::numeric[], $12::text[]) AS x(r, d, t, po, g, p, tg, a, id)`,
      [imp, own.fleet, K.account, L.map((l) => l.row), L.map((l) => l.day), L.map((l) => l.time), L.map((l) => l.posted), L.map((l) => l.gate), L.map((l) => l.plate), L.map((l) => l.tag), L.map((l) => l.amount), L.map((l) => l.txn)]);
      await noTwin(tq, { imp, lines: L.length, a: K.from, z: K.last.day, file, reading });
    }
    const replaced = await replaceTotals(tq, { id: imp, fleet_id: own.fleet, a: K.from, z: K.last.day, file_name: name }, by, ip);
    if (L.length && !dry) await matchTolls(tq, { importId: imp }); // who had the car at each crossing (src/toll_match.js)
    return { ...out, id: dry ? null : imp, sentence: `${own.name}: ${L.length ? `${some(L.length)} new, ${aed(sum)}` : 'no new crossing'}. Complete up to ${K.complete_to}.${replaced}` };
  };
  app.post('/api/costs/salik', statementBody, wrap((req, res) => {
    let b;
    try { b = JSON.parse(String(req.query.about || '{}')); } catch { b = {}; }
    return run(req, res, b, async (tq, _b, by, { dry, fleet, ip }) => {
      const bytes = Buffer.isBuffer(req.body) ? req.body : null;
      if (!bytes?.length) no('The file arrived empty. Choose a CSV or an Excel file.');
      const name = text(String(b.name || '').split(/[\\/]/).pop(), 'The file name', 200) || 'statement';
      const table = readTable(bytes, { sheet: b.sheet || null });
      if (table.refused) no(table.refused);
      const sha = fingerprint(bytes); const K = knownFile(table.rows);
      if (K?.kind === 'fines') no('This is a list of fines, not a Salik report. Load it with the fines.', { kind: 'fines' });
      if (K) return loadReport(tq, { K, b, by, ip, dry, fleet, name, sha, bytes, file: { name, rows: table.rows.length } });
      const [held] = await tq(`SELECT id, file_name, loaded_by, to_char(loaded_at AT TIME ZONE 'Asia/Dubai', 'YYYY-MM-DD') AS on FROM statement_import WHERE kind = 'salik' AND file_sha256 = $1 AND status IN ('ok', 'waiting')`, [sha]);
      if (held) clash(`This same file was loaded before: "${held.file_name}", by ${sayWho(held.loaded_by)} on ${held.on}.`, { duplicate_of: Number(held.id) });
      const guess = proposeMap(table.rows);
      const file = { name, sheet: table.sheet, sheets: table.sheets, rows: table.rows.length, guess };
      if (!b.map) return { step: 'columns', file };
      const map = { ...guess, ...b.map, columns: { ...guess.columns, ...(b.map.columns || {}) } };
      const got = readCrossings(table.rows, map);
      if (got.refused) no(got.refused, { file, step: 'columns' });
      const reading = { lines: got.lines.length, read_total: got.read_total, from: got.from, to: got.to, left_out: got.left_out, order: map.order };
      if (b.step === 'read') return { step: 'read', file, reading };

      await oneAtATime(tq);
      const who = await subject(tq, await typeOf(tq, 'salik_total'), { belongs_to: 'fleet', fleet_id: b.fleet_id }, fleet);
      const account = text(b.account, 'The account', 60);
      if (!account) no('Type the Salik account number on the statement.');
      const a = day(b.covers_from, 'The first day of the statement'); const z = day(b.covers_to, 'The last day of the statement');
      if (z < a) no('The last day of the statement is before the first.');
      if (z >= dubaiIso()) no('The statement must end before today: a day that is not over is not complete.');
      const outside = got.lines.filter((l) => l.day < a || l.day > z).length;
      if (outside) no(`${outside} ${outside === 1 ? 'crossing is' : 'crossings are'} outside ${a} to ${z}. Check the days, or which of day and month comes first.`);
      const stated = money(b.stated_total, 'The total printed on the statement');
      const shut = await closedMonthRefusal(tq, [[a, z]]); if (shut) clash(shut);
      const [busy] = await tq(`SELECT file_name FROM statement_import WHERE kind = 'salik' AND account = $1 AND status = 'waiting' AND covers_from <= $3::date AND covers_to >= $2::date LIMIT 1`, [account, a, z]);
      if (busy) clash(`"${busy.file_name}" covers some of the same days and still waits for a second person. Answer that one first.`);
      const put = async (status, why, kept, repeated) => Number((await tq(`INSERT INTO statement_import (kind, fleet_id, account, covers_from, covers_to, file_name, file_sha256, file_bytes, column_map, stated_total, read_total, lines, lines_kept, lines_repeated, status, why, loaded_by, ended_by, ended_at)
          VALUES ('salik',$1,$2,$3::date,$4::date,$5,$6,$7,$8::jsonb,$9::numeric,$10::numeric,$11,$12,$13,$14,$15,$16,$17,CASE WHEN $17::text IS NULL THEN NULL ELSE now() END) RETURNING id`,
      [who.fleet, account, a, z, name, sha, bytes, JSON.stringify({ sheet: table.sheet, header: map.header, columns: map.columns, order: map.order, type_value: map.type_value }), stated, got.read_total, got.lines.length, kept, repeated, status, why, by, status === 'refused' ? by : null]))[0].id);
      if (got.read_total !== stated) {
        const why = `The ${got.lines.length} lines come to ${aed(got.read_total)} and the statement says ${aed(stated)}: ${aed(Math.abs(got.read_total - stated))} apart. It is used for nothing.`;
        /* Kept with its reason, and counted nowhere. */
        if (!dry) return { refused_id: await put('refused', why, 0, 0), refused: why };
        no(why, { file, reading, step: 'total' });
      }
      const L = got.lines;
      const type = await typeOf(tq, 'salik_total');
      const need = await second(tq, type, stated, z);
      const imp = await put(need.needs ? 'waiting' : 'ok', null, 0, 0);
      const kept = await tq(`INSERT INTO toll_crossing (import_id, fleet_id, account, line_no, crossed_at, crossed_day, gate, plate, tag, amount, nth)
          SELECT $1, $2, $3, x.r, (x.d || ' ' || x.t)::timestamp AT TIME ZONE 'Asia/Dubai', x.d::date, x.g, x.p, x.tg, x.a, x.n
            FROM unnest($4::int[], $5::text[], $6::text[], $7::text[], $8::text[], $9::text[], $10::numeric[], $11::int[]) AS x(r, d, t, g, p, tg, a, n)
          ON CONFLICT DO NOTHING RETURNING id`,
      [imp, who.fleet, account, L.map((l) => l.row), L.map((l) => l.day), L.map((l) => l.time), L.map((l) => l.gate), L.map((l) => l.plate), L.map((l) => l.tag), L.map((l) => l.amount), L.map((l) => l.nth)]);
      const repeated = L.length - kept.length;
      await noTwin(tq, { imp, lines: L.length, a, z, file, reading });
      const checks = [{ ok: true, text: `Every line adds up to the statement\u2019s own total, ${aed(stated)}.` },
        { ok: !repeated, text: repeated ? `${repeated} of the ${L.length} crossings were already in from another statement and are not counted twice.` : 'None of the crossings was in before.' },
        { ok: !need.needs, text: need.why }];
      if (got.left_out.count) checks.push({ ok: false, text: `${got.left_out.count} ${got.left_out.count === 1 ? 'line that is' : 'lines that are'} not a crossing left out, ${aed(Math.abs(got.left_out.amount))}.` });
      const replaced = need.needs ? '' : await replaceTotals(tq, { id: imp, fleet_id: who.fleet, a, z, file_name: name }, by, ip);
      if (!need.needs && !dry) await matchTolls(tq, { importId: imp }); // who had the car at each crossing (src/toll_match.js)
      return { step: 'done', id: dry ? null : imp, file, reading, kept: kept.length, repeated, needs_second: need.needs, checks,
        sentence: `${kept.length} ${kept.length === 1 ? 'crossing' : 'crossings'} for ${who.name}, ${a} to ${z}, ${aed(stated)}.${need.needs ? ' It counts once a second person approves it.' : ''}${replaced}` };
    });
  }));
  app.post('/api/costs/salik/withdraw', write(async (tq, b, by, { fleet }) => {
    await oneAtATime(tq);
    const [i] = await tq(`SELECT *, to_char(covers_from, 'YYYY-MM-DD') AS a, to_char(covers_to, 'YYYY-MM-DD') AS z FROM statement_import WHERE id = $1::bigint AND ($2::text IS NULL OR fleet_id = $2) FOR UPDATE`, [id(b.id, 'That statement'), fleet]);
    if (!i) missing('There is no such statement.');
    if (!['ok', 'waiting'].includes(i.status)) clash('That statement is not in use.');
    const why = reason(b.why, 'Say why it is taken out.');
    const shut = await closedMonthRefusal(tq, [[i.a, i.z]]); if (shut) clash(shut);
    /* A later file skipped the lines this one already held. Taken out first,
       this one would leave a hole in the other. */
    const [later] = await tq(`SELECT file_name FROM statement_import WHERE kind = 'salik' AND account = $1 AND id > $2 AND status IN ('ok', 'waiting') AND lines_repeated >= 0 AND covers_from <= $4::date AND covers_to >= $3::date ORDER BY id DESC LIMIT 1`, [i.account, i.id, i.a, i.z]);
    if (later) clash(`"${later.file_name}" was loaded after it and covers some of the same days. Take that one out first.`);
    /* Tolls already taken from pay were taken because of these crossings. */
    const [taken] = i.status !== 'ok' ? [] : await tq(`SELECT to_char(min(s.effective_on), 'YYYY-MM-DD') AS on, count(*)::int AS n FROM driver_ledger_standing s WHERE s.type_code = 'salik' AND s.source_ref LIKE 'pay_run:%'
        AND s.effective_on >= date_trunc('month', $1::date) AND s.effective_on < date_trunc('month', $2::date) + interval '1 month'`, [i.a, i.z]);
    if (taken?.n) clash(`${monthName(monthOf(taken.on))}\u2019s pay run took tolls from ${taken.n} ${taken.n === 1 ? 'driver' : 'drivers'} by this statement. Undo those lines on Pay run first.`);
    await endImport(tq, i, 'withdrawn', by, why);
    /* A typed total it replaced was undone when it was loaded and does not come
       back by itself: Salik was then missing and nothing said so. */
    const st = await costStatement(tq, { from: `${i.a.slice(0, 7)}-01`, to: monthEnd(`${i.z.slice(0, 7)}-01`), fleet: i.fleet_id });
    const less = i.status === 'ok' && st.cost_of_revenue.find((l) => l.key === 'salik_paid').state !== 'complete';
    return { id: Number(i.id), sentence: `"${i.file_name}" is taken out. Its crossings are in no total, and it can be loaded again.${less ? ' Salik for those dates is not complete without it: load the right statement, or type the month\u2019s total.' : ''}` };
  }));

  /* ── what is missing ───────────────────────────────────────────────── */
  const RECORD = { payroll_total: 'monthly-totals', salik_total: 'monthly-totals', charging: null, card_fees: null, car_depreciation: 'record-car', car_lease: 'record-car', car_sale_gain: 'record-car', traffic_fine: 'fine', end_of_service: 'end-of-service' };
  const missingOf = async (rq, month, fleet) => {
    const last = monthEnd(month); const today = dubaiIso();
    const st = await costStatement(rq, { from: month, to: last, fleet });
    const types = new Map((await rq(`SELECT code, label, owner, due_day FROM cost_category`)).map((t) => [t.code, t]));
    const nameOf = await fleetNames(rq);
    const due = (code) => { const t = types.get(code); return `${nextMonth(month).slice(0, 8)}${String(t?.due_day || 5).padStart(2, '0')}`; };
    const items = [];
    for (const [profit, lines] of [['gross', st.cost_of_revenue], ['operating', st.operating_costs]]) for (const l of lines) for (const m of l.missing) {
      if (m.kind === 'not_closed') continue;
      const t = types.get(m.category);
      const saleWaits = m.kind === 'sale_waits'; const second1 = m.kind === 'second_person' || saleWaits;
      items.push({ profit, line: l.key, kind: m.kind, why: m.why ?? null, category: m.category, label: t?.label || null, month: m.month, fleet_id: m.fleet_id ?? null, fleet_name: m.fleet_id ? nameOf(m.fleet_id) : null, plate: m.plate ?? null, count: m.count ?? 1, of: m.of ?? null,
        plates: m.plates || null, entry_id: m.entry_id ?? null, overhead_id: m.overhead_id ?? null, name: m.name ?? null, supplier: m.supplier ?? null, supplier_id: m.supplier_id ?? null, text: m.text, have: m.of ? `${m.of - (m.count ?? 1)} of ${m.of} ${m.kind === 'cars' ? 'cars' : ['drivers', 'service'].includes(m.kind) ? 'drivers' : 'days'}` : second1 ? 'Entered, not approved' : 'Nothing recorded',
        owner: second1 ? 'A second person' : t?.owner || 'Finance', due: m.kind === 'not_finished' || m.kind === 'no_cost' ? null : due(m.category),
        by_app: ['charging', 'card_fees'].includes(m.category), record: saleWaits ? 'record-car' : second1 ? 'record-cost' : m.kind === 'drivers' ? 'salary' : m.category in RECORD ? RECORD[m.category] : 'record-cost',
        may_set_aside: !second1 && !['not_finished', 'no_cost', 'drivers', 'fines'].includes(m.kind) });
    }
    /* A statement waiting for a second person is what stands behind "Salik is
       not in", and has its own answer. */
    for (const s of (await statementsOf(rq, fleet, month, last)).filter((x) => x.status === 'waiting' && x.covers_from <= last && x.covers_to >= month)) {
      items.push({ profit: 'gross', line: 'salik_paid', kind: 'statement_second', category: 'salik_total', label: 'Salik statement', month, fleet_id: s.fleet_id, fleet_name: nameOf(s.fleet_id), plate: null, count: 1, of: null, plates: null, entry_id: null, statement_id: s.id,
        text: `Salik statement "${s.file_name}" of ${aed(s.read_total)}, loaded by ${sayWho(s.loaded_by)}, waits for a second person`, have: 'Loaded, not approved', owner: 'A second person', due: due('salik_total'), by_app: false, record: 'salik-statement', may_set_aside: false });
    }
    /* One job, one line: "Salik is not all in: a statement waits for a second
       person" and the statement that waits are the same thing to do. */
    const waits = new Set(items.filter((i) => i.kind === 'statement_second').map((i) => i.fleet_id));
    return { month, last, finished: last < today, st, items: items.filter((i) => !(i.kind === 'none' && i.category === 'salik_total' && waits.has(i.fleet_id))) };
  };
  app.get('/api/costs/missing', read(async (req) => {
    const fleet = fleetOf(req); const today = dubaiIso();
    const lastMonth = monthOf(addDays(monthOf(today), -1));
    const month = blank(req.query.month) ? lastMonth : aMonth(req.query.month);
    if (month > monthOf(today)) no('That month has not started.');
    const m = await missingOf(q, month, fleet);
    const history = await q(`SELECT id, to_char(month, 'YYYY-MM-DD') AS month, action, by_whom AS by, to_char(at AT TIME ZONE 'Asia/Dubai', 'YYYY-MM-DD HH24:MI') AS at, why, set_aside FROM period_lock_event WHERE month = $1::date ORDER BY id DESC`, [month]);
    const closed = (await closedMonths(q)).filter((c) => c.month === month)[0] || null;
    const decide = await q(`SELECT s.id, s.amount::float AS amount, s.reason, s.person_id::text AS person_id, d.full_name AS name, e.id AS entry_id, c.label, e.plate, to_char(e.bill_date, 'YYYY-MM-DD') AS bill_date, e.entered_by, (e.receipt_sha IS NOT NULL) AS has_proof
        FROM cost_share s JOIN cost_entry e ON e.id = s.entry_id JOIN cost_category c ON c.code = e.category JOIN driver d ON d.id = s.person_id
       WHERE s.bearer = 'driver' AND s.decision IS NULL AND e.reverses_id IS NULL AND ${COUNTED('e')} AND NOT ${UNDONE('e')} AND ($1::text IS NULL OR e.fleet_id = $1) AND e.book_from <= $3::date AND e.book_to >= $2::date ORDER BY e.id`, [fleet, month, m.last]);
    const nameOf = await fleetNames(q);
    const settings = await outsideFleetScope(() => q(`SELECT DISTINCT ON (key, coalesce(fleet_id, '')) key, fleet_id, value::float AS value, to_char(effective_from, 'YYYY-MM-DD') AS since, set_by, why FROM cost_setting WHERE effective_from <= $1::date ORDER BY key, coalesce(fleet_id, ''), effective_from DESC, id DESC`, [today])); // the company's rules, as costSetting()
    const gross = m.items.filter((i) => i.profit === 'gross'); const operating = m.items.filter((i) => i.profit === 'operating');
    const blocking = m.items;
    const months = []; for (let x = monthOf(today), k = 0; k < 14; k += 1) { months.push(x); x = monthOf(addDays(x, -1)); }
    const shut = new Set((await closedMonths(q)).map((c) => c.month));
    return { month, month_name: monthName(month), finished: m.finished, today, months: months.map((x) => ({ month: x, name: monthName(x), closed: shut.has(x) })),
      gross, operating, oldest_due: m.items.map((i) => i.due).filter(Boolean).sort()[0] || null,
      lines: [...m.st.cost_of_revenue, ...m.st.operating_costs].map((l) => ({ key: l.key, value: l.value, state: l.state, state_text: l.state_text, missing_count: l.missing_count, at_most: Boolean(l.at_most) })),
      set_aside: m.st.set_aside.map((a) => ({ ...a, fleet_name: a.fleet_id ? nameOf(a.fleet_id) : null })), to_decide: decide.map((d) => ({ ...d, id: Number(d.id), entry_id: Number(d.entry_id), person_id: Number(d.person_id) })),
      closed, history: history.map((h) => ({ ...h, id: Number(h.id) })),
      can_close: !fleet && m.finished && !closed && !blocking.length,
      close_why: closed ? `${monthName(month)} is closed.` : fleet ? 'Closing a month closes it for both fleets. Choose every fleet.' : !m.finished ? `${monthName(month)} is not over yet.`
        : blocking.length && blocking.every((i) => i.kind === 'not_finished') ? `${blocking.map((i) => i.text).join('; ')}. The app reads ${blocking.reduce((a, i) => a + i.count, 0) === 1 ? 'it' : 'them'} by itself, and the month can be closed after that.`
          : blocking.length ? `${blocking.length} ${blocking.length === 1 ? 'thing is' : 'things are'} still missing. Record each one, or set it aside with a reason.` : 'Nothing is missing here. Two people close the month, on Month close.',
      settings, fleets: [...new Set(m.st.cost_of_revenue.flatMap((l) => (l.parts || []).map((p) => p.fleet_id)).concat(m.items.map((i) => i.fleet_id)).filter(Boolean))].sort().map((f) => ({ id: f, name: nameOf(f) })) };
  }));

  app.post('/api/costs/set-aside', write(async (tq, b, by, { fleet }) => {
    /* A line a person wrote down to expect (api/overheads.js) is set aside by
       that line, not by its type: one of two rents may not apply this month. */
    if (/^o\d{1,15}$/.test(String(b.undo ?? '')) || !blank(b.overhead_id)) {
      everyFleet(fleet);
      if (!blank(b.undo)) {
        const [x] = await tq(`SELECT id, to_char(month, 'YYYY-MM-DD') AS month FROM overhead_skip WHERE id = $1::bigint AND undone_at IS NULL FOR UPDATE`, [String(b.undo).slice(1)]);
        if (!x) missing('There is no such line.');
        const shut = await closedMonthRefusal(tq, [x.month]); if (shut) clash(shut);
        await tq(`UPDATE overhead_skip SET undone_at = now(), undone_by = $2, undone_why = $3 WHERE id = $1`, [x.id, by, reason(b.why)]);
        return { id: `o${x.id}`, sentence: 'It is on the list of what is missing again.' };
      }
      const month = aMonth(b.month); const why = reason(b.why, 'Say why it does not apply, in a few words. It is kept with your name.');
      const [o] = await tq(`SELECT id, label FROM overhead WHERE id = $1::bigint AND starts_on <= $2::date AND (ends_on IS NULL OR ends_on >= $2::date)`, [id(b.overhead_id, 'That line'), month]);
      if (!o) missing('That line is not expected in that month.');
      const shut = await closedMonthRefusal(tq, [month]); if (shut) clash(shut);
      const [row] = await tq(`INSERT INTO overhead_skip (overhead_id, month, why, set_by) VALUES ($1, $2::date, $3, $4) RETURNING id`, [o.id, month, why, by]);
      return { id: `o${row.id}`, sentence: `${o.label} for ${monthName(month)} is set aside: ${why}` };
    }
    if (!blank(b.undo)) {
      const [x] = await tq(`SELECT id, category, to_char(month, 'YYYY-MM-DD') AS month, fleet_id, undone_at FROM expected_exception WHERE id = $1::bigint AND ($2::text IS NULL OR fleet_id = $2) FOR UPDATE`, [id(b.undo, 'That line'), fleet]);
      if (!x) missing('There is no such line.');
      if (x.undone_at) clash('That was already taken back.');
      const shut = await closedMonthRefusal(tq, [x.month]); if (shut) clash(shut);
      await tq(`UPDATE expected_exception SET undone_at = now(), undone_by = $2, undone_why = $3 WHERE id = $1`, [x.id, by, reason(b.why)]);
      return { id: Number(x.id), sentence: 'It is on the list of what is missing again.' };
    }
    const type = await typeOf(tq, b.category); const month = aMonth(b.month);
    if (month > monthOf(dubaiIso())) no(`${monthName(month)} has not started, so nothing is missing from it.`);
    const why = reason(b.why, 'Say why it does not apply, in a few words. It is kept with your name.');
    const shut = await closedMonthRefusal(tq, [month]); if (shut) clash(shut);
    let f = fleet || (blank(b.fleet_id) ? null : String(b.fleet_id)); const plate = blank(b.plate) ? null : normPlate(String(b.plate));
    /* A reason about one car carries that car's fleet, so a reader of the other
       fleet is not shown it. */
    if (plate) {
      const [c] = await tq(`SELECT fleet_id FROM (${carListSql}) c WHERE plate = $1 AND ($2::text IS NULL OR fleet_id = $2)`, [plate, fleet]);
      if (!c) missing(`${plate} is not on our car list${fleet ? ' for your fleet' : ''}. Check the plate.`);
      f = c.fleet_id;
    }
    if (type.expected_for === 'fleet' && !f) no('Choose the fleet.');
    /* The company's own item has no fleet. Kept with one, the reason was saved
       and the item stayed on the list. */
    if (type.expected_for === 'company') {
      if (fleet) no(`${type.label} is the whole company\u2019s. Your access covers one fleet.`);
      f = null;
    }
    if (type.expected_for === 'none') no(`${type.label} is not expected every month, so there is nothing to set aside.`);
    const [row] = await tq(`INSERT INTO expected_exception (category, month, fleet_id, plate, why, set_by) VALUES ($1, $2::date, $3, $4, $5, $6) RETURNING id`, [type.code, month, f, plate, why, by]);
    return { id: Number(row.id), sentence: `${type.label} for ${monthName(month)}${plate ? `, car ${plate},` : ''} is set aside: ${why}` };
  }));

  /* ── closing and reopening a month ─────────────────────────────────── */
  const everyFleet = (fleet) => { if (fleet) no('A month is closed or reopened for both fleets together. Choose every fleet.'); };
  /* Closing itself, with its checks, its second person and the figures as they
     stood, is api/month_close.js. */
  app.post('/api/costs/month/reopen', write(async (tq, b, by, { fleet }) => {
    everyFleet(fleet);
    await holdToClose(tq);
    const month = aMonth(b.month);
    if (!(await closedMonths(tq)).some((c) => c.month === month)) clash(`${monthName(month)} is not closed.`);
    const why = reason(b.why, 'Say why the month is reopened. It is kept with your name.');
    const held = await saleInLater(tq, month); if (held) clash(held);
    await tq(`INSERT INTO period_lock_event (month, action, by_whom, why) VALUES ($1::date, 'reopened', $2, $3)`, [month, by, why]);
    return { month, sentence: `${monthName(month)} is open again: ${why}` };
  }));

  /* ── the figures the cost book works by ────────────────────────────── */
  app.post('/api/costs/setting', write(async (tq, b, by, { fleet }) => {
    const NAMES = { second_person_above: 'The limit above which a second person approves', proof_years: 'The years a picture of a bill is kept', salik_accounts: 'The number of Salik accounts' };
    const key = String(b.key || '');
    if (!NAMES[key]) no('That setting is not one we know.');
    if (fleet) no('This is one setting for the whole company. Your access covers one fleet.');
    const s = String(b.value ?? '').trim().replace(/,/g, '');
    if (!/^\d{1,7}(\.\d{1,2})?$/.test(s)) no('Type a number.');
    const value = Number(s);
    if (key !== 'second_person_above' && (!Number.isInteger(value) || value < 1 || value > 50)) no('Type a whole number from 1 to 50.');
    const f = key === 'salik_accounts' && !blank(b.fleet_id) ? String(b.fleet_id) : null;
    const from = blank(b.effective_from) ? dubaiIso() : day(b.effective_from, 'The day it starts');
    const why = reason(b.why);
    /* A figure that starts before a closed month would be read by it: a second
       Salik account from October took a closed November's Salik away. */
    const shut = (await holdOpen(tq)).filter((c) => monthEnd(c.month) >= from);
    if (shut.length) clash(`${monthName(shut[shut.length - 1].month)} is closed, and a figure that starts on ${from} would change it. Start it on ${nextMonth(shut[shut.length - 1].month)} or later.`);
    const was = await costSetting(tq, key, from, f);
    await tq(`INSERT INTO cost_setting (key, fleet_id, value, effective_from, set_by, why) VALUES ($1, $2, $3::numeric, $4::date, $5, $6)`, [key, f, value, from, by, why]);
    const say = (v) => (key === 'second_person_above' ? aed(v) : String(v));
    return { key, value, sentence: `${NAMES[key]} goes from ${was ? say(was.value) : 'nothing'} to ${say(value)} from ${from}.` };
  }));

  supplierBook(app, kit); overheadBook(app, kit); bankBook(app, kit); monthClose(app, kit); costTypes(app, kit); hotelInvoices(app, kit);
  return { recordCost, answerCost, actor, read, run, write, proof, second, supplierOf, oneAtATime };
}

/** The rules every write of the cost book keeps, for the car file, which is
    typed by the same people with the same checks (api/car_routes.js): one name,
    a check by default, one transaction, refusals in sentences, a picture or the
    reason there is none, the second person above the limit. The routes are
    declared on an app that keeps none of them; what comes back are the very
    functions the cost book's own routes run. */
export const costHands = ({ q, wrap, tx }) => costRoutes({ get() {}, post() {} }, { q, wrap, tx });
export { no, missing, clash, text, reason, isDay, day, money, id, blank, aed, addDays, r2 };
