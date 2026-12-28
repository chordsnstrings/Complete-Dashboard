/* What every form about pay, Salik and fines checks the same way, and how it is
   saved: a check first (the whole save, rolled back), then the save, under the
   name of the person who sent it. The cost book's pattern (api/cost_routes.js).
   Every refusal is a 400, 403, 404 or 409 whose `detail` says what to do. */
import { signedInActor } from './access/actor.js';
import { SUPERVISORS } from './ledger_routes.js';
import { payGate } from './pay_gate.js';
import { closedMonthRefusal, holdOpen } from './period_lock.js';

const CODE = { 400: 'invalid', 403: 'not_open', 404: 'not_found', 409: 'conflict' };
export class Refusal extends Error { constructor(status, message, extra = {}) { super(message); this.status = status; this.extra = extra; } }
export const no = (m, x) => { throw new Refusal(400, m, x); };
export const shut = (m, x) => { throw new Refusal(403, m, x); };
export const missing = (m, x) => { throw new Refusal(404, m, x); };
export const clash = (m, x) => { throw new Refusal(409, m, x); };

export const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
export const aed = (n) => `AED ${r2(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
export const blank = (v) => v == null || String(v).trim() === '';
export const text = (v, what, max = 500) => {
  if (blank(v)) return null;
  // eslint-disable-next-line no-control-regex
  const s = String(v).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').trim();
  if (s.length > max) no(`${what} is too long: keep it under ${max} characters.`);
  return s || null;
};
export const reason = (v, ask = 'Say why, in a few words.') => { const s = text(v, 'The reason'); if (!s || s.length < 3) no(ask); return s; };
/* A whole account or worker number in a sentence would be shown to everybody who
   can open the page. */
export const LONG_NUMBER = /\d(?:[\s-]?\d){11,}/;
export const isDay = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`)) && new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s;
export const day = (v, what) => { const s = String(v ?? '').trim(); if (!isDay(s)) no(`${what} must be a real date.`); return s; };
export const aMonth = (v) => { const s = String(v ?? '').trim().slice(0, 7); if (!/^20\d{2}-(0[1-9]|1[0-2])$/.test(s)) no('Choose the month.'); return `${s}-01`; };
export const id = (v, what) => { const s = String(v ?? '').trim(); if (!/^\d{1,15}$/.test(s)) no(`${what} is not one we know.`); return s; };
export const money = (v, what, { zero = false } = {}) => {
  const s = String(v ?? '').trim().replace(/,/g, '');
  if (!/^\d{1,9}(\.\d{1,2})?$/.test(s)) no(`${what} must be an amount in AED, like 1250.50.`);
  if (!zero && Number(s) === 0) no(`${what} cannot be 0.`);
  return Number(s);
};
/** "a.person@company" is long on a page: the part before the @, as a name. */
export const same = (a, b) => String(a || '').toLowerCase() === String(b || '').toLowerCase();

export function payForms({ q, wrap, tx, unique = {} }) {
  const fleetOf = (req) => { const f = req.query.fleet; return typeof f === 'string' && f.trim() ? f.trim() : null; };
  const actor = (req, by) => {
    const signed = signedInActor(req);
    if (signed) return signed;
    const name = String(by || '').trim().toLowerCase();
    if (!SUPERVISORS.includes(name)) no(`Choose who is recording this: ${SUPERVISORS.join(', ')}. Or sign in.`);
    return name;
  };
  const answer = (res, e) => {
    /* The cost book's refusals too: a month of end of service is saved through
       its functions (costTools), and they carry their own class. */
    if (e instanceof Refusal || (e?.status && e?.extra)) return res.status(e.status).json({ ok: false, error: CODE[e.status], detail: e.message, ...e.extra });
    if (e?.code === '23505') return res.status(409).json({ ok: false, error: 'conflict', detail: unique[e.constraint] || 'That is already recorded.' });
    if (e?.code === 'P0001') return res.status(409).json({ ok: false, error: 'conflict', detail: `${e.message}.` });
    throw e;
  };
  const read = (fn) => wrap(async (req, res) => {
    res.set('Cache-Control', 'private, no-store');
    try { return res.json(await fn(req, res)); } catch (e) { return answer(res, e); }
  });
  /* A read that names drivers beside their pay: closed, the reason and nothing
     else (api/pay_gate.js). `gate` is for what stays closed longer than pay
     does: accounts (bankGate). */
  const gated = (fn, gate = payGate) => read(async (req, res) => {
    const g = await gate(q, req);
    return g.shown ? { shown: true, ...(await fn(req, res)) } : { shown: false, why: g.why, opens_when: g.opens_when };
  });
  /* `after` runs once the save is in the database, and never for a check. */
  const write = (fn, { gate = false, after = null } = {}) => wrap(async (req, res) => {
    res.set('Cache-Control', 'no-store');
    const b = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};
    const dry = b.dry_run !== false;
    try {
      if (gate) { const g = await (gate === true ? payGate : gate)(q, req); if (!g.shown) shut(`${g.why} ${g.opens_when}`); }
      const by = actor(req, b.by);
      const out = await tx(async (tq) => {
        const r = await fn(tq, b, by, { dry, fleet: fleetOf(req), ip: req.ip || null, req });
        await tq('SET CONSTRAINTS ALL IMMEDIATE'); // a check that passes is a save that passes
        return r;
      }, { rollback: dry });
      const { log, ...rest } = out || {}; // what changed, for the audit log (api/access/audit.js changeNote)
      res.locals.audit = { ...log, dry };
      if (!dry && after) after(rest);
      return res.json({ ok: true, dry_run: dry, ...rest });
    } catch (e) { return answer(res, e); }
  });
  return { fleetOf, read, gated, write };
}

export const personOf = async (tq, v) => {
  const [p] = await tq(`SELECT id, full_name AS name FROM driver WHERE id = $1::bigint`, [id(v, 'That driver')]);
  if (!p) missing('That driver is not on our records.');
  return { id: Number(p.id), name: p.name || `driver ${p.id}` };
};
export const audit = (tq, { by, ip, action, person = null, why, payload = {}, entry = null }) => tq(`INSERT INTO driver_ledger_audit (actor, ip, action, outcome, why, person_id, entry_id, payload)
    VALUES ($1, $2, $3, 'accepted', $4, $5, $6, $7::jsonb)`, [by, ip, action, why, person, entry, JSON.stringify(payload)]);
/** One line on a driver's account. The amount is a size: the type has the sign. */
export async function accountLine(tq, { person, type, amount, on, from = null, to = null, by, ip, note, ref, sha = null, settles = 'none' }) {
  const [t] = await tq(`SELECT code, direction, book, label FROM ledger_type WHERE code = $1`, [type]);
  if (!t) clash('That kind of line is not known on driver accounts.');
  const [row] = await tq(`INSERT INTO driver_ledger (person_id, person_name, resolved_from, type_code, direction, book, amount, settles_via, effective_on, period_start, period_end, entered_by, entered_ip, note, source_ref, receipt_sha)
      VALUES ($1, $2, 'pay', $3, $4, $5, $6::numeric, $7, $8::date, $9::date, $10::date, $11, $12, $13, $14, $15) RETURNING id`,
  [person.id, person.name, t.code, t.direction, t.book, r2(Math.abs(amount) * t.direction), settles, on, from, to, by, ip, note, ref, sha]);
  return Number(row.id);
}
/** Every line that still stands under one source_ref, undone by a line of its
    own: the lines of one approval stand or fall together. */
export async function undoLines(tq, { person, ref, note, by, ip }) {
  const lines = await tq(`SELECT id, book, direction, to_char(effective_on, 'YYYY-MM-DD') AS on, type_code FROM driver_ledger_standing WHERE person_id = $1 AND source_ref = $2 ORDER BY id`, [person, ref]);
  if (!lines.length) return lines;
  const [later] = await tq(`SELECT 1 AS x FROM pay_run_take k JOIN pay_run_person rp ON rp.id = k.run_person_id JOIN driver_ledger_standing s ON s.id = rp.salary_entry_id WHERE k.ledger_entry_id = ANY($1::bigint[]) AND s.source_ref <> $2
      UNION ALL SELECT 1 FROM account_take t JOIN driver_ledger_standing s ON s.id = t.taken_entry_id WHERE t.ledger_entry_id = ANY($1::bigint[]) AND s.source_ref <> $2 LIMIT 1`, [lines.map((l) => l.id), ref]);
  if (later) clash('Something later already took part of these lines. Take that back first.');
  await holdOpen(tq); const closed = await closedMonthRefusal(tq, [...new Set(lines.map((l) => l.on))]); if (closed) clash(closed);
  for (const l of lines) {
    const [t] = await tq(`SELECT code, direction FROM ledger_type WHERE code = $1`, [`correction_${l.book}_${Number(l.direction) > 0 ? 'down' : 'up'}`]);
    await tq(`INSERT INTO driver_ledger (person_id, person_name, resolved_from, type_code, direction, book, amount, settles_via, effective_on, period_start, period_end, entered_by, entered_ip, note, source_ref, entry_source, reverses_id)
        SELECT person_id, person_name, 'entry:' || id, $2, $3, book, -amount, 'none', effective_on, period_start, period_end, $4, $5, $6, source_ref, 'manual', id FROM driver_ledger WHERE id = $1`, [l.id, t.code, t.direction, by, ip, note]);
  }
  return lines;
}
