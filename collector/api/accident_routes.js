/* ACCIDENTS AND INSURANCE CLAIMS.
   ─────────────────────────────────────────────────────────────────────────
   docs/COMPANY-SYSTEM-PLAN.md C6, docs/GARAGE-PLAN.md rulings 9 and 10; the
   tables are sql/schema_v169.sql, the words api/public/accident_model.js.

   ONE FACT, ONE PLACE
     · The accident holds who drove, the colour of the police report, its
       number, and the claim. A garage visit joined to it is given the same
       (`spread` below), and takes a change of them from here only
       (api/garage_routes.js visit/update).
     · What the repair cost is the visit's own lines, read each time.
     · What came back is the cost book's own lines (cost_entry), read each time
       through accident_money. No amount received is stored here, so the claim,
       the car's cost and the Income Statement cannot differ.

   THE MONEY COMES BACK ONCE
     · A payment is one cost_entry below zero on that car, written by the cost
       book's own functions (costTools): the closed month, the second person
       above the limit and the picture are its rules, not copies of them.
     · The same transfer number is refused. The same amount on the same day is
       a question. More than the insurer agreed is refused.
     · An insurer that paid the garage itself already took the repair out of
       the company's cost, so the same money received as well would count
       twice; the same for a driver who paid the garage: api/accident_money.js,
       asked after every write that can make it so.
     · Undoing it is the cost book's undoing (POST /api/costs/reverse).

   A DRIVER PAYS only when one named person asked, ANOTHER decided, and there is
   a picture of what he signed. Then one line goes on his account and one line
   below zero on the car, together or not at all. Never by itself.

   Every write is one transaction with its accident_event row. `dry_run: true`
   is the real save, rolled back; without it a write is a write. */
import express from 'express';
import { createHash } from 'node:crypto';
import { signedInActor, refuseOwn } from './access/actor.js';
import { SUPERVISORS } from './ledger_routes.js';
import { dubaiIso } from '../src/util.js';
import { normPlate } from '../src/config.js';
import { garageCarsSql, garageDay, LINE_COUNTS, LINE_WAITS } from './garage_sql.js';
import { GARAGE_FILE_TYPES, fileTypeOf } from './garage_routes.js';
import { costTools } from './cost_routes.js';
import { costSetting, sayWho, COUNTED, WAITING, UNDONE } from './cost_statement.js';
import { companyLine, countedTwice } from './accident_money.js';
import { VISIT_STATE } from './public/garage_model.js';
import { REPORT_COLORS, WHOSE, ACCIDENT_FILES, claimState, whoBears } from './public/accident_model.js';

const CODE = { 400: 'invalid', 404: 'not_found', 409: 'conflict' };
class Refusal extends Error { constructor(status, message, extra = {}) { super(message); this.status = status; this.extra = extra; } }
const no = (m, x) => { throw new Refusal(400, m, x); };
const missing = (m, x) => { throw new Refusal(404, m, x); };
const clash = (m, x) => { throw new Refusal(409, m, x); };

const UNIQUE = {
  accident_report_uq: 'That police report is already on another accident.',
  accident_claim_one_uq: 'This accident already has a claim. Change that one.',
  accident_claim_number_uq: 'That claim number is already on another accident.',
  accident_share_open_uq: 'A question about the driver\u2019s part is already waiting for an answer.',
};
const KEEP_YEARS = 5;                 // GARAGE-PLAN ruling 16
const CLAIM_QUIET_DAYS = 14;          // an answer or a payment later than this is asked about
const has = (b, k) => Object.prototype.hasOwnProperty.call(b, k);
const blank = (v) => v == null || String(v).trim() === '';
const n = (v) => (v == null ? null : Number(v));
const r2 = (v) => Math.round((Number(v) + Number.EPSILON) * 100) / 100;
const aed = (v) => `AED ${r2(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const text = (v, what, max = 500) => {
  if (blank(v)) return null;
  // eslint-disable-next-line no-control-regex
  const s = String(v).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').trim();
  if (s.length > max) no(`${what} is too long: keep it under ${max} characters.`);
  return s || null;
};
const why = (v, ask = 'Say why, in a few words.') => { const s = text(v, 'The reason'); if (!s || s.length < 3) no(ask); return s; };
const isDay = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`)) && new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s;
const day = (v, what) => { const s = String(v ?? '').trim(); if (!isDay(s)) no(`${what} must be a real date.`); if (s > dubaiIso()) no(`${what} cannot be in the future.`); return s; };
const rowId = (v, what) => { const s = String(v ?? '').trim(); if (!/^\d{1,15}$/.test(s)) no(`${what} is not one we know.`); return s; };
const money = (v, what) => {
  const s = String(v ?? '').trim().replace(/,/g, '');
  if (!/^\d{1,9}(\.\d{1,2})?$/.test(s) || !(Number(s) > 0)) no(`${what} must be an amount in AED, like 1250.50.`);
  return Number(s);
};
const pick = (list, v, ask) => { const c = String(v ?? '').trim(); if (!list.some((x) => x.code === c)) no(ask); return c; };
/* A time without a zone is the clock on a wall in Dubai. */
const moment = (v, what) => {
  const m = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2})(?::\d{2}(?:\.\d{1,6})?)?(Z|[+-]\d{2}:?\d{2})?$/.exec(String(v ?? '').trim());
  if (!m || !isDay(m[1])) no(`${what} must be a date and time.`);
  const at = new Date(`${m[1]}T${m[2]}:00${m[3] || '+04:00'}`);
  if (Number.isNaN(at.getTime())) no(`${what} must be a real time.`);
  if (at.getTime() > Date.now() + 10 * 60e3) no(`${what} cannot be in the future.`);
  if (at.getTime() < Date.parse('2020-01-01T00:00:00Z')) no(`${what} is too long ago to be right.`);
  return at.toISOString();
};
const daysSince = (d) => Math.round((Date.parse(`${dubaiIso()}T12:00:00Z`) - Date.parse(`${d}T12:00:00Z`)) / 864e5);
const D = (c) => `to_char(${c}, 'YYYY-MM-DD')`;
const fileBody = express.raw({ type: GARAGE_FILE_TYPES, limit: '5mb' });
/* A police report names people, a claim paper carries amounts: each needs its
   own class as well as the route's, as on a garage visit (FILE_CLASS there). */
const FILE_CLASS = { police_report: 'ID', claim: 'GAR' };

/* The money of an accident, from the cost book. `state` is the cost's own:
   it counts, it waits for a second person, or it was undone or turned down. */
const MONEY_SQL = `SELECT m.accident_id, m.kind, m.claim_id, m.share_id, m.reference, e.id, (-e.gross)::float AS amount, ${D('e.bill_date')} AS on_day,
    ${D('e.book_from')} AS book_day, e.entered_by, e.approved_by, e.needs_second, e.receipt_sha IS NOT NULL AS has_picture, e.no_proof_why,
    CASE WHEN e.refused_by IS NOT NULL THEN 'turned down' WHEN ${WAITING('e')} THEN 'waiting' WHEN ${UNDONE('e')} THEN 'undone' ELSE 'counts' END AS state
  FROM accident_money m JOIN cost_entry e ON e.id = m.cost_entry_id`;
const LIVE = `e.refused_by IS NULL AND NOT ${UNDONE('e')}`;

const VISITS_SQL = `SELECT v.accident_id, v.id, v.kind, v.work_type, v.state, v.in_at, v.back_at, g.name AS garage, v.who_pays, k.total::float AS cost, k.ours::float AS ours, k.theirs::float AS theirs, kw.waits AS cost_waits,
    greatest(0, coalesce(${garageDay('v.back_at')}, $1::date) - ${garageDay('v.in_at')})::int AS days
  FROM garage_visit v LEFT JOIN garage g ON g.id = v.garage_id
  LEFT JOIN LATERAL (SELECT sum(l.parts + l.labour + l.vat) AS total, sum(l.parts + l.labour + l.vat) FILTER (WHERE ${companyLine()}) AS ours,
       sum(l.parts + l.labour + l.vat) FILTER (WHERE NOT ${companyLine()}) AS theirs FROM garage_line l WHERE l.visit_id = v.id AND ${LINE_COUNTS()}) k ON true
  LEFT JOIN LATERAL (SELECT sum(l.parts + l.labour + l.vat)::float AS waits FROM garage_line l WHERE l.visit_id = v.id AND l.voided_at IS NULL AND ${LINE_WAITS()}) kw ON true
  WHERE v.voided_at IS NULL`;
/* `ours` and `theirs`: whose cost its lines are, by the Income Statement's own
   rule (api/accident_money.js). Null when it has no such line. */

const total = (list) => r2(list.reduce((s, x) => s + Number(x.amount), 0));
/** One accident as every reader gets it. Exported so the practice server answers
    with this very function and not a copy of it. */
export function accidentShape(r, { visits, claim, cash, shares, files }) {
  const got = cash.filter((x) => x.kind === 'insurer');
  const paid = cash.filter((x) => x.kind === 'driver');
  const counts = (l) => total(l.filter((x) => x.state === 'counts'));
  const sumOf = (k) => (visits.some((v) => v[k] != null) ? r2(visits.reduce((s, v) => s + Number(v[k] || 0), 0)) : null);
  const received = counts(got);
  const state = claimState(claim, received);
  const repair = sumOf('ours');
  const share = shares[shares.length - 1] || null;
  const standing = share ? { id: Number(share.id), person_id: Number(share.person_id), name: share.name, amount: share.amount, why: share.why, asked_by: share.asked_by, asked_at: share.asked_at,
    decision: share.decision, decided_by: share.decided_by, decided_at: share.decided_at, decision_why: share.decision_why,
    ledger_entry_id: n(share.ledger_entry_id), given_back: share.given_back_id != null } : null;
  const out = {
    id: Number(r.id), plate: r.plate, fleet_id: r.fleet_id, make: r.make ?? null, model: r.model ?? null, happened_at: r.happened_at, on_day: r.on_day, place: r.place,
    person_id: n(r.person_id), driver: r.driver ?? null, no_driver_why: r.no_driver_why, driver_known: r.person_id != null || r.no_driver_why != null,
    fault: r.fault, police_report: r.police_report, report_held: files.some((f) => f.kind === 'police_report'), photos: files.filter((f) => f.kind === 'photo').length,
    what_happened: r.what_happened, recorded_by: r.recorded_by, recorded_at: r.recorded_at,
    voided: r.voided_at ? { at: r.voided_at, by: r.voided_by, reason: r.void_reason } : null,
    visits: visits.map((v) => ({ id: Number(v.id), garage: v.garage, work_type: v.work_type, state: v.state, state_label: VISIT_STATE[v.state]?.label || null, open: Boolean(VISIT_STATE[v.state]?.open) && !v.back_at,
      in_at: v.in_at, back_at: v.back_at, days: v.days, who_pays: v.who_pays, cost: v.cost, cost_waits: v.cost_waits ?? null })),
    claim: claim ? { id: Number(claim.id), insurer: claim.insurer, whose: claim.whose, claim_number: claim.claim_number, asked: claim.asked, asked_on: claim.asked_on, agreed: claim.agreed, agreed_on: claim.agreed_on,
      refused_on: claim.refused_on, refused_why: claim.refused_why, received, waiting: total(got.filter((x) => x.state === 'waiting')), owed: state.owed } : null,
    claim_state: state.code, claim_label: state.label, claim_open: state.open,
    money: cash.map((x) => ({ id: Number(x.id), kind: x.kind, amount: x.amount, on_day: x.on_day, book_day: x.book_day, reference: x.reference, state: x.state, entered_by: x.entered_by, approved_by: x.approved_by, has_picture: x.has_picture, no_picture_why: x.no_proof_why })),
    driver_share: standing,
    who_bears: whoBears({ repair, insurer: received, driver: counts(paid) }),
    repair, paid_by_others: sumOf('theirs'),
  };
  out.todo = todo(out);
  return out;
}
/* What is missing, in the order it is needed. No name and no amount: more
   people may read these lines than may read either. */
function todo(a) {
  if (a.voided) return [];
  const t = []; const add = (code, say) => t.push({ code, text: say });
  /* The driver pays a part that nobody may want him to pay any longer. Said
     before the smaller things: it is his money. */
  const pays = a.money.some((m) => m.kind === 'driver' && m.state === 'counts');
  if (pays && a.fault === 'not_at_fault') add('give_back', 'The report is green now and the driver still pays a part. Undo his part, so he gets it back.');
  else if (pays && a.who_bears?.company < 0) add('give_back', 'More came back than the repair cost, and the driver paid a part. Decide whether he gets it back.');
  const direct = (who) => a.visits.some((v) => v.who_pays === who);
  const sumOf = (kind) => total(a.money.filter((m) => m.kind === kind && ['counts', 'waiting'].includes(m.state)));
  if (['insurer', 'driver'].some((k) => direct(k) && sumOf(k) > Number(a.repair || 0) + 0.004)) add('twice', 'The same repair is marked as paid to the garage and as paid to us, so it counts twice. Correct Who pays on the visit, or undo the money.');
  if (!a.driver_known) add('driver', 'Say who was driving.');
  if (!a.police_report) add('report', 'Type the police report number. No garage may repair the car without the report.');
  else if (!a.report_held) add('paper', 'Add a picture of the police report.');
  if (a.fault === 'undecided') add('fault', 'The report is not red or green yet.');
  if (!a.visits.length) add('visit', 'No garage visit is joined to it.');
  if (!a.claim && a.fault === 'not_at_fault') add('claim', 'The other side was at fault and no claim was made to their insurer.');
  if (a.claim_state === 'to_send') add('send', 'The claim was opened and no amount was asked for.');
  if (a.claim_state === 'asked' && daysSince(a.claim.asked_on) > CLAIM_QUIET_DAYS) add('answer', `The insurer has not answered for ${daysSince(a.claim.asked_on)} days.`);
  if (['agreed', 'part'].includes(a.claim_state) && daysSince(a.claim.agreed_on) > CLAIM_QUIET_DAYS) add('chase', `The insurer agreed ${daysSince(a.claim.agreed_on)} days ago and has not paid it all.`);
  if (a.money.some((m) => m.state === 'waiting')) add('second', 'Money received waits for a second person to approve it.');
  if (a.driver_share && !a.driver_share.decision) add('decide', 'Somebody asked for the driver to pay a part. Another person decides.');
  else if (a.fault === 'at_fault' && a.person_id != null && !a.driver_share) add('ask', 'Our driver was at fault and nobody has said whether he pays a part.');
  return t;
}
/** The figures above the list, from the rows themselves. */
export function accidentTotals(rows, today = dubaiIso()) {
  const live = rows.filter((r) => !r.voided);
  const open = live.filter((r) => r.claim_open);
  const year = `${today.slice(0, 4)}-01-01`;
  const sum = (list, f) => r2(list.reduce((s, r) => s + Number(f(r) || 0), 0));
  const asked = open.filter((r) => r.claim_state === 'asked');
  return { accidents: live.length, this_year: live.filter((r) => r.on_day >= year).length, undecided: live.filter((r) => r.fault === 'undecided').length,
    claims_open: open.length, owed: sum(open, (r) => r.claim.owed), asked_open: sum(asked, (r) => r.claim.asked), claims_asked: asked.length,
    received_year: sum(live.flatMap((r) => r.money).filter((m) => m.kind === 'insurer' && m.state === 'counts' && m.on_day >= year), (m) => m.amount),
    waiting: sum(live, (r) => r.claim?.waiting), to_decide: live.filter((r) => r.driver_share && !r.driver_share.decision).length };
}

export function accidentRoutes(app, { q, wrap, tx }) {
  const fleetOf = (req) => { const f = req.query.fleet; return typeof f === 'string' && f.trim() ? f.trim() : null; };
  const answer = (res, e) => {
    if (e?.status && e?.extra) return res.status(e.status).json({ ok: false, error: CODE[e.status], detail: e.message, ...e.extra });
    if (e?.code === '23505') return res.status(409).json({ ok: false, error: 'conflict', detail: UNIQUE[e.constraint] || 'That is already recorded.' });
    if (e?.code === 'P0001') return res.status(409).json({ ok: false, error: 'conflict', detail: `${e.message}.` });
    throw e;
  };
  const read = (fn) => wrap(async (req, res) => {
    res.set('Cache-Control', 'private, no-store');
    try { return res.json(await fn(req, res)); } catch (e) { return answer(res, e); }
  });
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
      const out = await tx(async (tq) => {
        const r = await fn(tq, who);
        await tq('SET CONSTRAINTS ALL IMMEDIATE');
        return r;
      }, { rollback: dry });
      return res.json(dry ? { ok: true, dry_run: true, ...out, id: null } : { ok: true, dry_run: false, ...out });
    } catch (e) { return answer(res, e); }
  };
  const write = (fn) => wrap((req, res) => {
    const b = req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body) && !Array.isArray(req.body) ? req.body : {};
    return run(req, res, b.by, b.dry_run === true, (tq, who) => fn(tq, b, who, { dry: b.dry_run === true, fleet: fleetOf(req), ip: req.ip || null }));
  });
  const note = (tq, id, by, what, { field = null, was = null, now = null, amountWas = null, amountNow = null, say = null } = {}) => tq(
    `INSERT INTO accident_event (accident_id, by_whom, what, field, was, now_is, amount_was, amount_now, note) VALUES ($1,$2,$3,$4,$5,$6,$7::numeric,$8::numeric,$9)`,
    [id, by, what, field, was == null ? null : String(was), now == null ? null : String(now), amountWas, amountNow, say]);

  const rowOf = async (tq, id, fleet, { live = true } = {}) => {
    const [a] = await tq(`SELECT a.*, ${D(garageDay('a.happened_at'))} AS on_day FROM accident a WHERE a.id = $1::bigint AND ($2::text IS NULL OR a.fleet_id = $2) FOR UPDATE`, [rowId(id, 'That accident'), fleet]);
    if (!a) missing('There is no such accident.');
    if (live && a.voided_at) clash('This accident was cancelled, so it cannot be changed. Record it again if it did happen.');
    return a;
  };
  const claimOf = async (tq, id) => (await tq(`SELECT *, asked::float AS asked, agreed::float AS agreed, ${D('asked_on')} AS asked_on, ${D('agreed_on')} AS agreed_on, ${D('refused_on')} AS refused_on
      FROM accident_claim WHERE accident_id = $1 AND voided_at IS NULL FOR UPDATE`, [id]))[0] || null;
  const personOf = async (tq, v) => {
    const [p] = await tq(`SELECT id, full_name AS name FROM driver WHERE id = $1::bigint`, [rowId(v, 'That driver')]);
    if (!p) missing('That driver is not on our records.');
    return { id: Number(p.id), name: p.name || `driver ${p.id}` };
  };

  /* What a garage visit joined to the accident says about it, kept the same by
     writing it there, with a line in the visit's own history. */
  const spread = async (tq, a, by) => {
    const claim = await claimOf(tq, a.id);
    const want = { driver_id: a.person_id == null ? null : String(a.person_id), fault: a.fault, police_report: a.police_report, insurer: claim?.insurer ?? null };
    for (const v of await tq(`SELECT id, driver_id, fault, police_report, insurer FROM garage_visit WHERE accident_id = $1 AND voided_at IS NULL FOR UPDATE`, [a.id])) {
      const set = Object.keys(want).filter((k) => String(v[k] ?? '') !== String(want[k] ?? ''));
      if (!set.length) continue;
      await tq(`UPDATE garage_visit SET ${set.map((k, i) => `${k} = $${i + 2}${k === 'driver_id' ? '::bigint' : ''}`).join(', ')} WHERE id = $1`, [v.id, ...set.map((k) => want[k])]);
      for (const k of set) await tq(`INSERT INTO garage_visit_event (visit_id, by_whom, what, field, was, now_is, note) VALUES ($1,$2,'edited',$3,$4,$5,'From the accident')`, [v.id, by, k, v[k], want[k]]);
    }
  };
  /* A police report is one accident, however its number is typed. */
  const reportFree = async (tq, number, except = 0) => {
    if (!number) return;
    const [x] = await tq(`SELECT id, plate, ${D(garageDay('happened_at'))} AS on_day FROM accident WHERE regexp_replace(lower(police_report), '[^a-z0-9]', '', 'g') = regexp_replace(lower($1), '[^a-z0-9]', '', 'g')
        AND voided_at IS NULL AND id <> $2 LIMIT 1`, [number, except]);
    if (x) clash(`That police report is already on the accident of ${x.on_day} (car ${x.plate}).`, { accident_id: Number(x.id) });
  };
  const facts = async (tq, b, cur = null) => {
    const out = {};
    const take = (k) => !cur || has(b, k);
    if (take('happened_at')) out.happened_at = moment(b.happened_at, 'When it happened');
    if (take('place')) out.place = text(b.place, 'The place', 200);
    if (take('fault')) out.fault = pick(REPORT_COLORS, b.fault, 'Say what the police report shows: red, green, or not decided yet.');
    if (take('police_report')) out.police_report = text(b.police_report, 'The police report number', 60);
    if (take('what_happened')) out.what_happened = text(b.what_happened, 'What happened', 1000);
    if (take('person_id') || take('no_driver_why')) {
      const person = blank(b.person_id) ? null : await personOf(tq, b.person_id);
      const none = text(b.no_driver_why, 'Why nobody was driving', 200);
      if (person && none) no('Either a driver was driving or nobody was. Clear one of the two.');
      out.person_id = person ? person.id : null; out.no_driver_why = none;
    }
    return out;
  };
  const joinable = async (tq, a, visitId, fleet) => {
    const [v] = await tq(`SELECT v.id, v.plate, v.kind, v.accident_id, v.voided_at, v.who_pays FROM garage_visit v JOIN (${garageCarsSql}) c ON c.plate = v.plate
        WHERE v.id = $1::bigint AND ($2::text IS NULL OR c.fleet_id = $2) FOR UPDATE OF v`, [rowId(visitId, 'That garage visit'), fleet]);
    if (!v) missing('There is no such garage visit.');
    if (v.voided_at) clash('That garage visit was cancelled.');
    if (v.plate !== a.plate) clash('That garage visit is another car\u2019s.');
    if (v.kind !== 'accident') clash('That garage visit is maintenance, not an accident. Cancel it and open one for the accident.');
    if (v.accident_id != null && String(v.accident_id) !== String(a.id)) clash('That garage visit already belongs to another accident.', { accident_id: Number(v.accident_id) });
    return v;
  };

  /* ── reading ───────────────────────────────────────────────────────── */
  const gather = async (where, params) => {
    const today = dubaiIso();
    const rows = await q(`SELECT a.*, ${D(garageDay('a.happened_at'))} AS on_day, c.make, c.model, d.full_name AS driver FROM accident a
        LEFT JOIN (${garageCarsSql}) c ON c.plate = a.plate LEFT JOIN driver d ON d.id = a.person_id WHERE ${where} ORDER BY a.happened_at DESC, a.id DESC LIMIT 2000`, params);
    const ids = rows.map((r) => r.id);
    if (!ids.length) return [];
    const [visits, claims, cash, shares, files] = await Promise.all([
      q(`${VISITS_SQL} AND v.accident_id = ANY($2::bigint[]) ORDER BY v.in_at, v.id`, [today, ids]),
      q(`SELECT c.*, c.asked::float AS asked, c.agreed::float AS agreed, ${D('c.asked_on')} AS asked_on, ${D('c.agreed_on')} AS agreed_on, ${D('c.refused_on')} AS refused_on
           FROM accident_claim c WHERE c.accident_id = ANY($1::bigint[]) AND c.voided_at IS NULL`, [ids]),
      q(`${MONEY_SQL} WHERE m.accident_id = ANY($1::bigint[]) ORDER BY e.bill_date, e.id`, [ids]),
      q(`SELECT s.*, s.amount::float AS amount, d.full_name AS name FROM accident_share s JOIN driver d ON d.id = s.person_id WHERE s.accident_id = ANY($1::bigint[]) ORDER BY s.id`, [ids]),
      q(`SELECT a.accident_id, a.sha256, a.kind, a.name, a.added_by, a.added_at, f.content_type, f.byte_len, (f.sha256 IS NULL OR f.expires_on < $2::date) AS gone
           FROM accident_attachment a LEFT JOIN garage_attachment f ON f.sha256 = a.sha256 WHERE a.accident_id = ANY($1::bigint[]) ORDER BY a.added_at, a.sha256`, [ids, today]),
    ]);
    const of = (list, id) => list.filter((x) => String(x.accident_id) === String(id));
    return rows.map((r) => accidentShape(r, { visits: of(visits, r.id), claim: of(claims, r.id)[0] || null, cash: of(cash, r.id), shares: of(shares, r.id), files: of(files, r.id) }));
  };
  app.get('/api/accidents', read(async (req) => {
    const fleet = fleetOf(req); const today = dubaiIso();
    /* ?person= : the accidents of one driver, for the driver's own page. */
    const one = req.query.person == null || req.query.person === '' ? null : rowId(req.query.person, 'That driver');
    const rows = await gather(`($1::text IS NULL OR a.fleet_id = $1) AND ($2::bigint IS NULL OR a.person_id = $2)`, [fleet, one]);
    /* Accident visits nobody has recorded the accident of. */
    const loose = await q(`SELECT v.id, v.plate, c.make, c.model, v.in_at, g.name AS garage FROM garage_visit v JOIN (${garageCarsSql}) c ON c.plate = v.plate LEFT JOIN garage g ON g.id = v.garage_id
        WHERE v.kind = 'accident' AND v.voided_at IS NULL AND v.accident_id IS NULL AND ($1::text IS NULL OR c.fleet_id = $1) ORDER BY v.in_at DESC, v.id DESC LIMIT 500`, [fleet]);
    return { day: today, rows, quiet_days: CLAIM_QUIET_DAYS,
      visits_without: loose.map((v) => ({ id: Number(v.id), plate: v.plate, make: v.make, model: v.model, in_at: v.in_at, garage: v.garage })),
      totals: accidentTotals(rows, today) };
  }));

  app.get('/api/accidents/one', read(async (req) => {
    const [a] = await gather(`a.id = $1::bigint AND ($2::text IS NULL OR a.fleet_id = $2)`, [rowId(req.query.id, 'That accident'), fleetOf(req)]);
    if (!a) missing('There is no such accident.');
    const [events, files, near, [limit], shares] = await Promise.all([
      q(`SELECT e.*, dw.full_name AS driver_was, dn.full_name AS driver_now FROM accident_event e
           LEFT JOIN driver dw ON e.field = 'person_id' AND dw.id::text = e.was LEFT JOIN driver dn ON e.field = 'person_id' AND dn.id::text = e.now_is
          WHERE e.accident_id = $1 ORDER BY e.id`, [a.id]),
      q(`SELECT a.sha256, a.kind, a.name, f.content_type, f.byte_len, a.added_by, a.added_at, ${D('f.expires_on')} AS expires_on, (f.sha256 IS NULL OR f.expires_on < $2::date) AS gone
           FROM accident_attachment a LEFT JOIN garage_attachment f ON f.sha256 = a.sha256 WHERE a.accident_id = $1 ORDER BY a.added_at, a.sha256`, [a.id, dubaiIso()]),
      q(`${VISITS_SQL} AND v.accident_id IS NULL AND v.kind = 'accident' AND v.plate = $2 ORDER BY v.in_at DESC LIMIT 20`, [dubaiIso(), a.plate]),
      costSetting(q, 'second_person_above', dubaiIso()).then((x) => [x]),
      q(`SELECT s.id, s.amount::float AS amount, d.full_name AS name, s.why, s.asked_by, s.asked_at, s.decision, s.decided_by, s.decided_at, s.decision_why, s.given_back_id IS NOT NULL AS given_back
           FROM accident_share s JOIN driver d ON d.id = s.person_id WHERE s.accident_id = $1 ORDER BY s.id`, [a.id]),
    ]);
    return { accident: a,
      /* A driver who changed sits in his own field, as on a garage visit. */
      events: events.map((e) => ({ at: e.at, by: e.by_whom, what: e.what, field: e.field, was: e.field === 'person_id' ? null : e.was, now: e.field === 'person_id' ? null : e.now_is,
        driver: e.field === 'person_id' ? { was: e.driver_was, now: e.driver_now } : null, amounts: e.amount_was == null && e.amount_now == null ? null : { was: n(e.amount_was), now: n(e.amount_now) }, note: e.note })),
      attachments: files.map((f) => ({ ...f, byte_len: n(f.byte_len) })),
      visits_to_join: near.map((v) => ({ id: Number(v.id), in_at: v.in_at, garage: v.garage })),
      shares: shares.map((s) => ({ ...s, id: Number(s.id) })),
      second_person_above: limit ? Number(limit.value) : null };
  }));

  /* ── the accident ──────────────────────────────────────────────────── */
  app.post('/api/accidents/record', write(async (tq, b, by, { fleet }) => {
    const plate = blank(b.plate) ? null : normPlate(String(b.plate));
    if (!plate) no('Type the car\u2019s plate.');
    const [c] = await tq(`SELECT plate, fleet_id FROM (${garageCarsSql}) c WHERE plate = $1 AND ($2::text IS NULL OR fleet_id = $2)`, [plate, fleet]);
    if (!c) missing(`${plate} is not on our car list${fleet ? ' for your fleet' : ''}. Check the plate.`);
    if (!c.fleet_id) no(`${plate} has no fleet on the car list, so its accident cannot be put on one.`);
    const f = await facts(tq, b);
    await tq(`SELECT pg_advisory_xact_lock(hashtext('accident'), hashtext($1))`, [c.plate]);
    await reportFree(tq, f.police_report);
    /* Two people recording the same crash. */
    const [near] = await tq(`SELECT id, ${D(garageDay('happened_at'))} AS on_day FROM accident WHERE plate = $1 AND voided_at IS NULL AND happened_at BETWEEN $2::timestamptz - interval '12 hours' AND $2::timestamptz + interval '12 hours' LIMIT 1`, [c.plate, f.happened_at]);
    if (near && b.allow_duplicate !== true) clash(`${c.plate} already has an accident on ${near.on_day}. Is this a second one?`, { ask_duplicate: true, accident_id: Number(near.id) });
    const [a] = await tq(`INSERT INTO accident (fleet_id, plate, happened_at, place, person_id, no_driver_why, fault, police_report, what_happened, recorded_by)
        VALUES ($1,$2,$3::timestamptz,$4,$5,$6,$7,$8,$9,$10) RETURNING *`,
    [c.fleet_id, c.plate, f.happened_at, f.place, f.person_id, f.no_driver_why, f.fault, f.police_report, f.what_happened, by]);
    await note(tq, a.id, by, 'recorded');
    if (!blank(b.visit_id)) {
      const v = await joinable(tq, a, b.visit_id, fleet);
      await tq(`UPDATE garage_visit SET accident_id = $2 WHERE id = $1`, [v.id, a.id]);
      await note(tq, a.id, by, 'visit', { now: `Garage visit ${v.id}` });
      await spread(tq, a, by);
    }
    return { id: Number(a.id) };
  }));

  app.post('/api/accidents/update', write(async (tq, b, by, { fleet }) => {
    const a = await rowOf(tq, b.id, fleet);
    const f = await facts(tq, b, a);
    if (f.police_report) await reportFree(tq, f.police_report, a.id);
    if (has(f, 'person_id') && String(f.person_id ?? '') !== String(a.person_id ?? '')) {
      const [s] = await tq(`SELECT id, decision FROM accident_share WHERE accident_id = $1 AND (decision IS NULL OR (decision = 'charge' AND given_back_id IS NULL)) LIMIT 1`, [a.id]);
      if (s) clash(s.decision ? 'The driver was charged for this accident. Undo that first, then change who was driving.' : 'A question about this driver\u2019s part is waiting. Answer it first.');
    }
    const same = (k) => (k === 'happened_at' ? new Date(a[k]).toISOString() === f[k] : String(a[k] ?? '') === String(f[k] ?? ''));
    const keys = Object.keys(f).filter((k) => !same(k));
    if (!keys.length) no('Nothing to change: this is already what the accident says.');
    await tq(`UPDATE accident SET ${keys.map((k, i) => `${k} = $${i + 2}${k === 'happened_at' ? '::timestamptz' : k === 'person_id' ? '::bigint' : ''}`).join(', ')} WHERE id = $1`, [a.id, ...keys.map((k) => f[k])]);
    for (const k of keys) await note(tq, a.id, by, 'edited', { field: k, was: k === 'happened_at' ? new Date(a[k]).toISOString() : a[k], now: f[k] });
    await spread(tq, { ...a, ...f }, by);
    return { id: Number(a.id) };
  }));

  /* What stands on it: nothing with money behind it can be cancelled away. */
  app.post('/api/accidents/void', write(async (tq, b, by, { fleet }) => {
    const a = await rowOf(tq, b.id, fleet);
    const reason = why(b.reason);
    const [m] = await tq(`SELECT m.kind FROM accident_money m JOIN cost_entry e ON e.id = m.cost_entry_id WHERE m.accident_id = $1 AND ${LIVE} LIMIT 1`, [a.id]);
    if (m) clash(`Money is recorded on this accident${m.kind === 'driver' ? ', on the driver\u2019s account' : ', from the insurer'}. Undo that first, on What was recorded.`);
    const [s] = await tq(`SELECT id FROM accident_share WHERE accident_id = $1 AND decision IS NULL`, [a.id]);
    if (s) clash('A question about the driver\u2019s part is waiting. Answer it first.');
    await tq(`UPDATE accident SET voided_at = now(), voided_by = $2, void_reason = $3 WHERE id = $1`, [a.id, by, reason]);
    await tq(`UPDATE accident_claim SET voided_at = now(), voided_by = $2, void_reason = $3 WHERE accident_id = $1 AND voided_at IS NULL`, [a.id, by, reason]);
    await tq(`UPDATE garage_visit SET accident_id = NULL WHERE accident_id = $1`, [a.id]);
    await note(tq, a.id, by, 'voided', { say: reason });
    return { id: Number(a.id) };
  }));

  app.post('/api/accidents/visit', write(async (tq, b, by, { fleet }) => {
    const a = await rowOf(tq, b.id, fleet);
    if (b.leave === true) {
      const [v] = await tq(`UPDATE garage_visit SET accident_id = NULL WHERE id = $1::bigint AND accident_id = $2 RETURNING id`, [rowId(b.visit_id, 'That garage visit'), a.id]);
      if (!v) missing('That garage visit is not on this accident.');
      await note(tq, a.id, by, 'visit', { was: `Garage visit ${v.id}` });
      return { id: Number(a.id), visit_id: Number(v.id) };
    }
    const v = await joinable(tq, a, b.visit_id, fleet);
    if (v.accident_id != null) no('That garage visit is already on this accident.');
    await tq(`UPDATE garage_visit SET accident_id = $2 WHERE id = $1`, [v.id, a.id]);
    await notTwice(tq, a.id);
    await note(tq, a.id, by, 'visit', { now: `Garage visit ${v.id}` });
    await spread(tq, a, by);
    return { id: Number(a.id), visit_id: Number(v.id) };
  }));

  /* ── the claim: asked, agreed, refused ─────────────────────────────── */
  app.post('/api/accidents/claim', write(async (tq, b, by, { fleet }) => {
    const a = await rowOf(tq, b.id, fleet);
    const c = await claimOf(tq, a.id);
    const f = {};
    const take = (k) => has(b, k) || !c;
    if (take('insurer')) { f.insurer = text(b.insurer, 'The insurer', 120); if (!f.insurer) no('Type the insurer\u2019s name.'); }
    if (take('whose')) f.whose = pick(WHOSE, b.whose, 'Say whose insurer it is: ours, or the other driver\u2019s.');
    if (take('claim_number')) f.claim_number = text(b.claim_number, 'The claim number', 60);
    for (const [k, what] of [['asked', 'The amount asked for'], ['agreed', 'The amount agreed']]) {
      if (!has(b, k)) continue;
      f[k] = blank(b[k]) ? null : money(b[k], what);
      f[`${k}_on`] = f[k] == null ? null : day(b[`${k}_on`] ?? dubaiIso(), k === 'asked' ? 'The day it was asked' : 'The day it was agreed');
      if (f[`${k}_on`] && f[`${k}_on`] < a.on_day) no(`${k === 'asked' ? 'The day it was asked' : 'The day it was agreed'} is before the accident.`);
    }
    if (has(b, 'refused_on')) {
      f.refused_on = blank(b.refused_on) ? null : day(b.refused_on, 'The day they refused');
      f.refused_why = f.refused_on ? why(b.refused_why, 'Say why the insurer refused, in a few words.') : null;
    }
    const got = await receivedOf(tq, a.id);
    const agreed = has(f, 'agreed') ? f.agreed : c?.agreed ?? null;
    if (got.all > 0 && (agreed == null || got.all > r2(agreed) + 0.004)) clash(`${aed(got.all)} was already received on this claim, so the amount agreed cannot be less than that.`);
    if (f.refused_on && got.all > 0) clash('Money was received on this claim, so it was not refused. Undo the money first if it was.');
    if (f.claim_number) {
      const [x] = await tq(`SELECT accident_id FROM accident_claim WHERE lower(insurer) = lower($1) AND lower(claim_number) = lower($2) AND voided_at IS NULL AND accident_id <> $3 LIMIT 1`, [f.insurer || c.insurer, f.claim_number, a.id]);
      if (x) clash('That claim number is already on another accident.', { accident_id: Number(x.accident_id) });
    }
    const keys = Object.keys(f).filter((k) => String(c?.[k] ?? '') !== String(f[k] ?? ''));
    if (c && !keys.length) no('Nothing to change: this is already what the claim says.');
    let id = c?.id;
    if (!c) {
      [{ id }] = await tq(`INSERT INTO accident_claim (accident_id, fleet_id, insurer, whose, claim_number, asked, asked_on, agreed, agreed_on, refused_on, refused_why, opened_by)
          VALUES ($1,$2,$3,$4,$5,$6::numeric,$7::date,$8::numeric,$9::date,$10::date,$11,$12) RETURNING id`,
      [a.id, a.fleet_id, f.insurer, f.whose, f.claim_number, f.asked ?? null, f.asked_on ?? null, f.agreed ?? null, f.agreed_on ?? null, f.refused_on ?? null, f.refused_why ?? null, by]);
    } else {
      const CAST = { asked: '::numeric', agreed: '::numeric', asked_on: '::date', agreed_on: '::date', refused_on: '::date' };
      await tq(`UPDATE accident_claim SET ${keys.map((k, i) => `${k} = $${i + 2}${CAST[k] || ''}`).join(', ')} WHERE id = $1`, [c.id, ...keys.map((k) => f[k])]);
    }
    for (const k of c ? keys : Object.keys(f).filter((x) => f[x] != null)) {
      if (k.endsWith('_on') && k !== 'refused_on') continue;
      const cash = k === 'asked' || k === 'agreed';
      await note(tq, a.id, by, c ? 'claim' : 'claim_opened', cash ? { field: k, amountWas: c?.[k] ?? null, amountNow: f[k], say: f[`${k}_on`] } : { field: k, was: c?.[k] ?? null, now: f[k] });
    }
    await spread(tq, a, by);
    return { id: Number(a.id), claim_id: Number(id) };
  }));
  const receivedOf = async (tq, id) => {
    const rows = await tq(`SELECT (-e.gross)::float AS amount, ${COUNTED('e')} AS counts FROM accident_money m JOIN cost_entry e ON e.id = m.cost_entry_id WHERE m.accident_id = $1 AND m.kind = 'insurer' AND ${LIVE}`, [id]);
    return { all: total(rows), counts: total(rows.filter((x) => x.counts)) };
  };
  /* THE SAME MONEY TWICE (api/accident_money.js). A visit whose "Who pays" is
     the insurer took its cost out of the company's already. */
  const notTwice = async (tq, id, extra) => {
    const t = await countedTwice(tq, id, extra);
    if (!t) return;
    no(t.who === 'driver' ? `Garage visit ${t.visit} says the driver paid the garage himself, so that repair is not in the company\u2019s cost. A part on his account as well would count it twice. If the company paid the garage, set Who pays to The company on that visit first.`
      : `Garage visit ${t.visit} says the insurer paid the garage itself, so that repair is not in the company\u2019s cost. This money as well would count it twice. If the company paid the garage, set Who pays to The company on that visit first.`, { visit_id: t.visit });
  };
  const driverPaid = async (tq, id) => r2((await tq(`SELECT coalesce(sum(-e.gross), 0)::float AS s FROM accident_money m JOIN cost_entry e ON e.id = m.cost_entry_id WHERE m.accident_id = $1 AND m.kind = 'driver' AND ${LIVE}`, [id]))[0].s);
  /* What an accident has cost the company so far, after what came back.
     `known` is false while no bill of the company's is entered. */
  const costSoFar = async (tq, id) => {
    const visits = await tq(`${VISITS_SQL} AND v.accident_id = $2`, [dubaiIso(), id]);
    return { known: visits.some((v) => v.ours != null), left: r2(visits.reduce((s, v) => s + Number(v.ours || 0), 0) - (await receivedOf(tq, id)).all) };
  };

  /* ── the insurer's money arrives ───────────────────────────────────── */
  app.post('/api/accidents/received', write(async (tq, b, by, { dry, fleet, ip }) => {
    await costTools.oneAtATime(tq);
    const a = await rowOf(tq, b.id, fleet);
    const c = await claimOf(tq, a.id);
    if (!c) no('Open the claim first: money received belongs to a claim.');
    if (c.agreed == null) no('Type the amount the insurer agreed first. What arrives is checked against it.');
    const amount = money(b.amount, 'The amount received');
    const on = day(b.on, 'The day the money arrived');
    if (on < a.on_day) no('The money cannot arrive before the accident.');
    const reference = text(b.reference, 'The transfer or cheque number', 60);
    if (!reference) no('Type the transfer or cheque number. It is how the same payment is not recorded twice.');
    const [same] = await tq(`SELECT m.accident_id, a.plate, ${D('e.bill_date')} AS on_day, e.entered_by FROM accident_money m JOIN cost_entry e ON e.id = m.cost_entry_id JOIN accident a ON a.id = m.accident_id
        WHERE m.kind = 'insurer' AND m.accident_id = $2 AND regexp_replace(lower(m.reference), '[^a-z0-9]', '', 'g') = regexp_replace(lower($1), '[^a-z0-9]', '', 'g') AND ${LIVE} LIMIT 1`, [reference, a.id]);
    if (same) clash(`Payment ${reference} is already recorded on this accident, on ${same.on_day} by ${sayWho(same.entered_by)}.`);
    /* One transfer can pay several claims; the same amount under one number
       on another accident is most likely a slip. */
    const checks = [];
    const [other] = await tq(`SELECT a.plate, (-e.gross)::float AS amount FROM accident_money m JOIN cost_entry e ON e.id = m.cost_entry_id JOIN accident a ON a.id = m.accident_id
        WHERE m.kind = 'insurer' AND m.accident_id <> $2 AND regexp_replace(lower(m.reference), '[^a-z0-9]', '', 'g') = regexp_replace(lower($1), '[^a-z0-9]', '', 'g') AND ${LIVE} LIMIT 1`, [reference, a.id]);
    const [twin] = await tq(`SELECT e.id FROM accident_money m JOIN cost_entry e ON e.id = m.cost_entry_id WHERE m.accident_id = $1 AND m.kind = 'insurer' AND e.bill_date = $2::date AND e.gross = $3::numeric AND ${LIVE} LIMIT 1`, [a.id, on, -amount]);
    if ((other || twin) && b.allow_duplicate !== true) {
      clash(twin ? `${aed(amount)} on ${on} is already recorded for this accident. Is this a second payment?`
        : `Payment ${reference} is already recorded for the accident of car ${other.plate}, ${aed(other.amount)}. Did one transfer pay both?`, { ask_duplicate: true });
    }
    checks.push(other || twin ? { ok: false, text: twin ? 'The same amount is already recorded on that day. You said this is a second payment.' : `Payment ${reference} is also on another accident. You said one transfer paid both.` }
      : { ok: true, text: `Payment ${reference} is not recorded anywhere yet.` });
    const got = await receivedOf(tq, a.id);
    const after = r2(got.all + amount);
    if (after > r2(c.agreed) + 0.004) no(`The insurer agreed ${aed(c.agreed)}${got.all ? ` and ${aed(got.all)} is recorded` : ''}. ${aed(amount)} more would be over it. Change the amount agreed first if it is higher.`);
    await notTwice(tq, a.id, { insurer: amount });
    checks.push({ ok: true, text: `${aed(after)} of the ${aed(c.agreed)} agreed is then recorded.` });
    /* The driver paid a part and now the insurer pays for it too. Money that
       arrived is a fact and is recorded; whether he gets his part back is a
       person's decision, and somebody has to be told there is one. */
    const mine = await driverPaid(tq, a.id);
    const cost = await costSoFar(tq, a.id);
    const over = cost.known ? r2(mine + amount - cost.left) : 0;
    if (mine && over > 0.004) checks.push({ ok: false, text: `The driver already pays ${aed(mine)} of it, so ${aed(over)} more comes back than the repair cost. Decide whether he gets his part back.` });
    const type = await costTools.typeOf(tq, 'insurance_received');
    const need = await costTools.second(tq, type, amount, on);
    checks.push({ ok: !need.needs, text: need.why });
    const pic = await costTools.proof(tq, type, b, dry);
    if (!pic.sha) checks.push({ ok: false, text: `No picture of the payment: ${pic.why}` });
    const book = await costTools.bookDays(tq, on, on, b.late === true, 'This money');
    const id = await costTools.insert(tq, { category: 'insurance_received', belongs_to: 'car', fleet_id: a.fleet_id, plate: a.plate, person_id: null, bill_date: on, service_from: on, service_to: on,
      book_from: book.from, book_to: book.to, late_for: book.late, net: null, vat: null, gross: -amount, description: `${c.insurer} paid for the accident of ${a.on_day}${c.claim_number ? `, claim ${c.claim_number}` : ''}`,
      receipt_sha: pic.sha, no_proof_why: pic.why, needs_second: need.needs, second_why: need.why, entered_by: by, ip }, [{ bearer: 'company', amount: -amount }]);
    await tq(`INSERT INTO accident_money (cost_entry_id, accident_id, fleet_id, kind, claim_id, reference) VALUES ($1,$2,$3,'insurer',$4,$5)`, [id, a.id, a.fleet_id, c.id, reference]);
    await note(tq, a.id, by, 'received', { amountNow: amount, say: need.needs ? 'Waits for a second person' : null });
    return { id: Number(a.id), cost_id: dry ? null : id, needs_second: need.needs, checks,
      sentence: `${aed(amount)} from ${c.insurer} lowers the cost of car ${a.plate} by the same amount, on ${book.from}${need.needs ? ', once a second person approves it' : ''}. ${after >= r2(c.agreed) - 0.004 ? 'The claim is then paid in full.' : `${aed(c.agreed - after)} is still owed.`}` };
  }));

  /* ── the driver's part ─────────────────────────────────────────────── */
  app.post('/api/accidents/share', write(async (tq, b, by, { fleet }) => {
    const a = await rowOf(tq, b.id, fleet);
    if (a.person_id == null) no('Say who was driving first.');
    if (a.fault === 'not_at_fault') no('The report is green: our driver was not at fault, so he pays nothing.');
    const amount = money(b.amount, 'The driver\u2019s part');
    const reason = why(b.why, 'Say why he would pay it, in a few words.');
    const [open] = await tq(`SELECT id, decision FROM accident_share WHERE accident_id = $1 AND (decision IS NULL OR (decision = 'charge' AND given_back_id IS NULL)) LIMIT 1`, [a.id]);
    if (open) clash(open.decision ? 'The driver already pays a part of this accident. Undo that first.' : 'A question about the driver\u2019s part is already waiting for an answer.');
    await notTwice(tq, a.id, { driver: amount });
    const { known, left } = await costSoFar(tq, a.id);
    if (known && amount > left + 0.004) no(`This accident has cost the company ${aed(left)} so far. A driver cannot pay more than that.`);
    const [s] = await tq(`INSERT INTO accident_share (accident_id, fleet_id, person_id, amount, why, asked_by) VALUES ($1,$2,$3,$4::numeric,$5,$6) RETURNING id`, [a.id, a.fleet_id, a.person_id, amount, reason, by]);
    await note(tq, a.id, by, 'share_asked', { amountNow: amount, say: reason });
    return { id: Number(a.id), share_id: Number(s.id), sentence: known ? null : 'The repair has no cost yet, so this could not be compared with it.' };
  }));

  app.post('/api/accidents/share/decide', write(async (tq, b, by, { dry, fleet, ip }) => {
    await costTools.oneAtATime(tq);
    const [s] = await tq(`SELECT s.*, s.amount::float AS amount, d.full_name AS name FROM accident_share s JOIN driver d ON d.id = s.person_id WHERE s.id = $1::bigint AND ($2::text IS NULL OR s.fleet_id = $2) FOR UPDATE OF s`, [rowId(b.share_id, 'That question'), fleet]);
    if (!s) missing('There is no such question.');
    if (s.decision) clash('That was already decided.');
    const a = await rowOf(tq, s.accident_id, fleet);
    const charge = b.decision === 'charge';
    if (!charge && b.decision !== 'company') no('Say whether the driver pays it or the company does.');
    const reason = why(b.why);
    if (!charge) {
      await tq(`UPDATE accident_share SET decision = 'company', decided_by = $2, decided_at = now(), decision_why = $3 WHERE id = $1`, [s.id, by, reason]);
      await note(tq, a.id, by, 'share_decided', { now: 'The company pays it', say: reason });
      return { id: Number(a.id), share_id: Number(s.id), sentence: `The company pays ${aed(s.amount)}. Nothing is written on ${s.name}\u2019s account.` };
    }
    refuseOwn(no, by, s.asked_by, 'Someone other than the person who asked decides that a driver pays.');
    if (a.fault === 'not_at_fault') no('The report is green: our driver was not at fault, so he pays nothing.');
    if (String(s.person_id) !== String(a.person_id ?? '')) clash('The driver on the accident changed since this was asked. Say the company pays it, and ask again.');
    /* Asked again now, not only when somebody asked: the bill, or the
       insurer's money, may have come in between. */
    await notTwice(tq, a.id, { driver: s.amount });
    const { known, left } = await costSoFar(tq, a.id);
    if (known && s.amount > left + 0.004) no(`This accident has cost the company ${aed(left)} so far. A driver cannot pay more than that. Say the company pays it, and ask again for the right amount.`);
    const type = await costTools.typeOf(tq, 'accident_driver_share');
    const pic = await costTools.proof(tq, type, b, dry);
    /* The account's own rule for a damage line (ledger_type.needs_proof). */
    if (!pic.sha) no('A charge to a driver needs a picture of what he signed. Add it, or let the company pay.');
    const today = dubaiIso();
    const ref = `accident:${a.id}`;
    const l = await costTools.chargeDriver(tq, { person: s.person_id, amount: s.amount, type: 'damage', on: today, by, ip, note: `His part of the accident of ${a.on_day} with ${a.plate}: ${reason}`, ref, sha: pic.sha });
    const id = await costTools.insert(tq, { category: 'accident_driver_share', belongs_to: 'car', fleet_id: a.fleet_id, plate: a.plate, person_id: null, bill_date: today, service_from: today, service_to: today,
      book_from: today, book_to: today, late_for: null, net: null, vat: null, gross: -s.amount, description: `Driver\u2019s part of the accident of ${a.on_day}`, receipt_sha: pic.sha,
      needs_second: false, second_why: `Two people are on it already: ${sayWho(s.asked_by)} asked and ${sayWho(by)} decided.`, entered_by: by, ip }, [{ bearer: 'company', amount: -s.amount }]);
    await tq(`UPDATE accident_share SET decision = 'charge', decided_by = $2, decided_at = now(), decision_why = $3, ledger_entry_id = $4 WHERE id = $1`, [s.id, by, reason, l.id]);
    await tq(`INSERT INTO accident_money (cost_entry_id, accident_id, fleet_id, kind, share_id) VALUES ($1,$2,$3,'driver',$4)`, [id, a.id, a.fleet_id, s.id]);
    await note(tq, a.id, by, 'share_decided', { now: 'The driver pays it', amountNow: s.amount, say: reason });
    return { id: Number(a.id), share_id: Number(s.id), cost_id: dry ? null : id, ledger_entry_id: dry ? null : l.id,
      sentence: `${l.name} pays ${aed(s.amount)}: one line on his account, and the cost of car ${a.plate} falls by the same amount.` };
  }));

  /* ── papers and photographs: the garage's own store, five years ─────── */
  app.post('/api/accidents/attachment', fileBody, wrap((req, res) => run(req, res, req.query.by, false, async (tq, by) => {
    const sent = String(req.get('content-type') || '').split(';')[0].trim().toLowerCase();
    if (!GARAGE_FILE_TYPES.includes(sent)) no('Send a photo (JPEG, PNG or WebP) or a PDF.');
    const bytes = Buffer.isBuffer(req.body) && req.body.length ? req.body : no('The file arrived empty. Choose it again.');
    if (fileTypeOf(bytes) !== sent) no('That file is not what its name says. Send a photo or a PDF.');
    const kind = pick(ACCIDENT_FILES, req.query.kind, 'Say what the file is.');
    const a = await rowOf(tq, req.query.accident, fleetOf(req));
    const name = text(String(req.query.name || '').split(/[\\/]/).pop(), 'The file name', 200);
    const sha = createHash('sha256').update(bytes).digest('hex');
    await tq(`INSERT INTO garage_attachment AS f (sha256, bytes, content_type, byte_len, uploaded_by, expires_on)
        VALUES ($1,$2,$3,$4,$5,((now() AT TIME ZONE 'Asia/Dubai')::date + make_interval(years => ${KEEP_YEARS}))::date)
        ON CONFLICT (sha256) DO UPDATE SET expires_on = greatest(f.expires_on, EXCLUDED.expires_on)`, [sha, bytes, sent, bytes.length, by]);
    const [link] = await tq(`INSERT INTO accident_attachment (accident_id, sha256, kind, name, added_by) VALUES ($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING RETURNING sha256`, [a.id, sha, kind, name, by]);
    if (!link) {
      const [held] = await tq(`SELECT kind FROM accident_attachment WHERE accident_id = $1 AND sha256 = $2 FOR UPDATE`, [a.id, sha]);
      if (held.kind === kind) return { id: Number(a.id), sha256: sha, already_held: true };
      /* The kind decides who may open it, so it only ever moves to the closer one. */
      if (FILE_CLASS[held.kind]) clash('That file is already on this accident.');
      await tq(`UPDATE accident_attachment SET kind = $3 WHERE accident_id = $1 AND sha256 = $2`, [a.id, sha, kind]);
      return { id: Number(a.id), sha256: sha, already_held: true };
    }
    await note(tq, a.id, by, 'file', { now: ACCIDENT_FILES.find((x) => x.code === kind).label });
    return { id: Number(a.id), sha256: sha, already_held: false };
  })));

  app.get('/api/accidents/attachment', wrap(async (req, res) => {
    res.set('Cache-Control', 'private, no-store');
    res.set('X-Content-Type-Options', 'nosniff');
    const sha = String(req.query.sha256 || '').toLowerCase(); const id = String(req.query.accident || '');
    if (!/^[0-9a-f]{64}$/.test(sha) || !/^\d{1,15}$/.test(id)) return res.status(400).json({ error: 'invalid', detail: 'That is not one of our files.' });
    const [f] = await q(`SELECT x.kind, x.name, f.bytes, f.content_type, ${D('f.expires_on')} AS expires_on, coalesce(f.expires_on < $3::date, true) AS gone FROM accident_attachment x JOIN accident a ON a.id = x.accident_id
        LEFT JOIN garage_attachment f ON f.sha256 = x.sha256 WHERE x.accident_id = $1::bigint AND x.sha256 = $2 AND ($4::text IS NULL OR a.fleet_id = $4)`, [id, sha, dubaiIso(), fleetOf(req)]);
    if (!f) return res.status(404).json({ error: 'not_found', detail: 'That file is not on this accident.' });
    const cls = FILE_CLASS[f.kind];
    if (cls && req.fm?.levels && req.fm.levels[cls] !== 'F') return res.status(403).json({ error: 'withheld', class: cls, level: req.fm.levels[cls] || '', detail: `Not shown to your role: this is a ${f.kind === 'claim' ? 'claim paper' : 'police report'}.` });
    if (f.gone) return res.status(410).json({ error: 'gone', detail: `This file was kept for ${KEEP_YEARS} years and is gone.`, expires_on: f.expires_on });
    const ext = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'application/pdf': 'pdf' }[f.content_type];
    res.set('Content-Type', f.content_type);
    res.set('Content-Security-Policy', "default-src 'none'; sandbox");
    res.set('Content-Disposition', `${f.content_type === 'application/pdf' ? 'attachment' : 'inline'}; filename="${f.kind}.${ext}"; filename*=UTF-8''${encodeURIComponent(f.name || `${f.kind}.${ext}`).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)}`);
    return res.end(Buffer.from(f.bytes));
  }));
}
