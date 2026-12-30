/* CASH OPERATIONS TAKES FROM A DRIVER, ACCEPTED BY ACCOUNTS: /api/cash/taken
   (api/public/cashtaken.js draws it, api/cash_taken.js says where it is kept and
   what reads it).
   ─────────────────────────────────────────────────────────────────────────
   OPS, 2026-12-30. The operator: "Operations Manager can record cash, Accounts
   will have to accept that".

   ONE PERSON RECORDS (cash.take): the driver, the amount, when, a picture of the
   signed paper or why there is none. ANOTHER ONE ACCEPTS (cash.record: Finance,
   the cash desk, the Owner) or sends it back with a reason. Accepted, the ORDINARY
   hand-in is written by the ordinary function (ledgerTools.write), under the name
   of the person who took it, with a receipt number like every other.

   ONCE AND ONLY ONCE. Every write takes the one lock the requests of ledger_ask
   have always taken, then the rows themselves:
     two people accept together   the second waits, finds it answered, and is told
                                  by whom;
     the answer was lost          sent again by the same person, it is told what was
                                  accepted and with which receipt; nothing is
                                  written. (data.js sendOnce keeps the same key for
                                  15 minutes; this holds for ever, and after a
                                  restart of the server.)
     accepted while sent back     whichever came first stands.
   The table itself refuses a second entry for one row and the same name on both.

   THE AMOUNT IS NEVER CHANGED ON THE WAY. There is no field to accept another
   amount: 480 in the envelope of 500 is sent back and recorded again. The person
   accepting sends the total they saw, and it must be the sum of the rows to the
   fils, or nothing is accepted.

   A CLOSED MONTH. Nothing is recorded into one. What was taken in a month that is
   closed since cannot be accepted either, and is never moved to another day by
   itself: the sentence says which month to open, or it is sent back. The month
   close (api/month_close.js) does not let a month close over it in the first
   place.

   WHO SEES WHAT. Operations holds no class CASH: no balance, no total of anybody
   else. A signed-in reader gets `mine`, the rows they typed themselves with the
   amount they typed, as a complaint keeps the refund its writer typed. `waiting`,
   `answered` and the totals are class CASH in the manifest and are left out of any
   other answer. Nor does recording say that an amount is more than the driver
   holds: that would tell what the driver holds. It is asked at the desk. While
   signing in is optional and nobody is signed in, the page shows every row, as the
   whole product does. */
import { payForms, no, missing, clash, text, reason, id as anId, money, blank, r2, aed, same, personOf, audit } from './pay_form.js';
import { ledgerTools } from './ledger_routes.js';
import { TAKEN, TAKEN_OPEN, TAKEN_KIND, BACK_OPEN, BACK_DAYS } from './cash_taken.js';
import { STANDING, cashHeld, HELD_DAYS } from './cash_held.js';
import { closedMonthRefusal } from './period_lock.js';
import { signedInActor, refuseOwn } from './access/actor.js';
import { inFleetSql, notInFleet, NOT_THIS_FLEET } from '../src/person_fleet.js';
import { sayWho } from './cost_statement.js';
import { dubaiToday, daysBack } from '../src/card_notes.js';
import { dubaiIso } from '../src/util.js';

const DXB = (t, f = 'YYYY-MM-DD HH24:MI') => `to_char(${t} AT TIME ZONE 'Asia/Dubai', '${f}')`;
const SENT = Symbol('entries saved'); // goes to `after` and never into an answer
export const MOST = 100;
const some = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
/* Told to everybody the row concerns; "you" is for the page to say. */
const STATE = (a) => `CASE WHEN ${a}.approved_by IS NOT NULL THEN 'accepted' WHEN ${a}.refused_by IS NULL THEN 'waiting' WHEN lower(${a}.refused_by) = lower(${a}.entered_by) THEN 'taken_back' ELSE 'sent_back' END`;
const ROWS = (where) => `SELECT a.id::int AS id, a.person_id::int AS person_id, coalesce(d.full_name, a.person_name) AS name, a.amount::float AS amount, to_char(a.effective_on, 'YYYY-MM-DD') AS on,
      ${DXB("(a.body ->> 'taken_at')::timestamptz")} AS taken_at, a.body ->> 'words' AS words, a.receipt_sha, a.body ->> 'no_proof_why' AS no_proof_why, a.entered_by AS by, ${DXB('a.entered_at')} AS typed_at,
      ${STATE('a')} AS state, coalesce(a.approved_by, a.refused_by) AS answered_by, ${DXB('coalesce(a.approved_at, a.refused_at)')} AS answered_at, a.refused_why AS why,
      r.no::int AS receipt_no, a.entry_id::int AS entry_id, (l.id IS NOT NULL AND NOT (${STANDING('l')})) AS corrected, ${BACK_OPEN('a')} AS to_do
    FROM ledger_ask a LEFT JOIN driver d ON d.id = a.person_id LEFT JOIN cash_receipt r ON r.entry_id = a.entry_id LEFT JOIN driver_ledger l ON l.id = a.entry_id
   WHERE ${TAKEN('a')} AND ${where}`;

export function cashTakenRoutes(app, { q, wrap, tx }) {
  const { read, write } = payForms({ q, wrap, tx, unique: { ledger_ask_entry_uq: 'That was accepted a moment ago.' } });
  /* The text a hand-in may send (off) goes after the save, as the desk's does. */
  const committed = (out) => { for (const e of out[SENT] || []) Promise.resolve().then(() => ledgerTools.committed?.(e)).catch(() => {}); };
  const alone = (tq) => tq(`SELECT pg_advisory_xact_lock(hashtext('ledger_ask'))`);
  const moment = (v) => { if (blank(v)) return new Date(); const s = String(v).trim(); const t = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(s) ? new Date(`${s}:00+04:00`) : new Date(s);
    if (Number.isNaN(t.getTime())) no('When you took it must be a real date and time.'); if (t.getTime() > Date.now() + 5 * 6e4) no('When you took it cannot be in the future.'); return t; };
  const ofFleet = async (tq, person, fleet) => !(await notInFleet(tq, [person], dubaiToday(), fleet)).length;

  app.get('/api/cash/taken', read(async (req) => {
    const today = dubaiToday(); const fleet = req.query.fleet ? String(req.query.fleet) : null; const me = signedInActor(req);
    const inIt = `($1::text IS NULL OR ${inFleetSql('a.person_id', '$2', '$1')})`; const lately = `coalesce(a.approved_at, a.refused_at) > now() - interval '30 days'`;
    const [waiting, answered, mine] = await Promise.all([
      q(`${ROWS(`${TAKEN_OPEN('a')} AND ${inIt}`)} ORDER BY a.effective_on, a.id LIMIT 500`, [fleet, today]),
      q(`${ROWS(`NOT ${TAKEN_OPEN('a')} AND ${lately} AND ${inIt}`)} ORDER BY coalesce(a.approved_at, a.refused_at) DESC, a.id DESC LIMIT 60`, [fleet, today]),
      me ? q(`${ROWS(`lower(a.entered_by) = lower($3) AND (${TAKEN_OPEN('a')} OR ${lately}) AND ${inIt}`)} ORDER BY a.id DESC LIMIT 200`, [fleet, today, me]) : null,
    ]);
    const sum = (l) => r2(l.reduce((a, x) => a + x.amount, 0));
    return { today, signed_in: Boolean(me), mine: mine || [], mine_waits: mine ? sum(mine.filter((x) => x.state === 'waiting')) : null,
      waiting, waiting_count: waiting.length, waiting_total: sum(waiting), answered, back_days: BACK_DAYS };
  }));

  app.post('/api/cash/taken', write(async (tq, b, by, { fleet, ip }) => {
    const p = await personOf(tq, b.person_id); const amount = money(b.amount, 'The amount'); const at = moment(b.taken_at); const on = dubaiIso(at);
    if (!await ofFleet(tq, p.id, fleet)) no(NOT_THIS_FLEET);
    const words = text(b.note, 'The note', 300); const sha = blank(b.receipt_sha) ? null : String(b.receipt_sha).trim().toLowerCase(); const none = text(b.no_proof_why, 'The reason', 300);
    if (!sha && (!none || none.length < 3)) no('Add a picture of the receipt or of the signed paper, or say why there is none.', { needs: 'picture' });
    if (sha) { const [pic] = await tq(`SELECT 1 AS x FROM driver_ledger_receipt WHERE sha256 = $1`, [sha]); if (!pic) no('The picture did not arrive. Add it again.'); }
    const shut = await closedMonthRefusal(tq, [on]); if (shut) clash(shut);
    await alone(tq);
    /* The same money recorded twice is the commonest mistake here too: by two
       people, or by one whose first answer was lost. */
    if (b.allow_duplicate !== true) {
      const [has] = await tq(`SELECT a.entered_by AS by, ${DXB('a.entered_at')} AS at FROM ledger_ask a WHERE ${TAKEN_OPEN('a')} AND a.person_id = $1 AND a.amount = $2::numeric AND a.effective_on = $3::date ORDER BY a.id DESC LIMIT 1`, [p.id, amount, on]);
      const already = []; if (has) already.push(`${aed(amount)} from ${p.name} for that day already waits for Accounts. ${sayWho(has.by)} recorded it at ${has.at}.`);
      const [desk] = await tq(`SELECT l.entered_by AS by, ${DXB('l.entered_at')} AS at FROM driver_ledger l WHERE l.person_id = $1 AND l.type_code = '${TAKEN_KIND}' AND ${STANDING('l')} AND abs(l.amount) = $2::numeric AND l.effective_on = $3::date ORDER BY l.id DESC LIMIT 1`, [p.id, amount, on]);
      if (desk) already.push(`${aed(amount)} from ${p.name} for that day is on their account already. ${sayWho(desk.by)} recorded it at ${desk.at}.`);
      /* Both are said before the one answer that goes past them. */
      if (already.length) clash(already.join(' '), { duplicate: true });
    }
    const note = `${words || 'Cash taken from the driver by Operations'}${sha ? '' : `. No picture: ${none}`}`;
    const [row] = await tq(`INSERT INTO ledger_ask (person_id, person_name, type_code, amount, effective_on, settles_via, note, receipt_sha, body, limit_aed, entered_by, entered_ip)
        VALUES ($1, $2, '${TAKEN_KIND}', $3::numeric, $4::date, 'cash', $5, $6, $7::jsonb, 0, $8, $9) RETURNING id::int AS id`,
    [p.id, p.name, amount, on, note, sha, JSON.stringify({ taken_at: at.toISOString(), words, no_proof_why: sha ? null : none }), by, ip]);
    await audit(tq, { by, ip, action: 'take_cash', person: p.id, why: 'waits for Accounts', payload: { ask: row.id, amount, effective_on: on } });
    return { log: { about: { type: 'driver', id: p.id, name: p.name } }, id: row.id, person_id: p.id, name: p.name, amount, on,
      sentence: `${aed(amount)} taken from ${p.name} on ${on} waits for Accounts. It counts for the driver when Accounts accepts it.` };
  }));

  const rowsFor = async (tq, ids, fleet) => {
    const rows = await tq(`SELECT a.id::int AS id, a.person_id::int AS person_id, coalesce(d.full_name, a.person_name) AS name, a.amount::text AS amount, to_char(a.effective_on, 'YYYY-MM-DD') AS on, a.note, a.receipt_sha, a.body ->> 'no_proof_why' AS no_proof_why, a.entered_by, a.entered_ip,
          a.approved_by, a.refused_by, a.refused_why, a.entry_id::int AS entry_id, (SELECT r.no::int FROM cash_receipt r WHERE r.entry_id = a.entry_id) AS receipt_no
        FROM ledger_ask a LEFT JOIN driver d ON d.id = a.person_id WHERE ${TAKEN('a')} AND a.id = ANY($1::bigint[]) ORDER BY a.id FOR UPDATE OF a`, [ids]);
    if (rows.length !== ids.length) missing(ids.length === 1 ? 'There is no such cash on the list. Open the page again.' : 'One of these is not on the list any more. Open the page again.');
    if (fleet) for (const r of rows) if (!await ofFleet(tq, r.person_id, fleet)) no(NOT_THIS_FLEET);
    return rows;
  };
  /* Summed in fils: 0.10 and 0.20 are 0.30 here. */
  const fils = (rows) => rows.reduce((a, r) => a + Math.round(Number(r.amount) * 100), 0);

  app.post('/api/cash/taken/answer', write(async (tq, b, by, { dry, fleet, ip }) => {
    const answer = String(b.answer || ''); if (!['accept', 'back'].includes(answer)) no('Say whether you accept it or send it back.');
    const ids = [...new Set((Array.isArray(b.ids) ? b.ids : []).map((v) => Number(anId(v, 'That row'))))].sort((x, y) => x - y);
    if (!ids.length) no('Tick at least one.'); if (ids.length > MOST) no(`At most ${MOST} at once.`);
    await alone(tq); const rows = await rowsFor(tq, ids, fleet); const total = fils(rows) / 100;
    /* Sent again after the answer was lost: what was done is said, and nothing is
       done. Only for the same person, the same answer and all of the rows. */
    if (rows.every((r) => (answer === 'accept' ? r.approved_by && same(r.approved_by, by) : r.refused_by && same(r.refused_by, by) && !same(r.entered_by, by)))) {
      return { again: true, count: rows.length, total, entries: answer === 'accept' ? rows.map((r) => ({ id: r.id, person_id: r.person_id, name: r.name, amount: Number(r.amount), receipt_no: r.receipt_no })) : [],
        sentence: `You ${answer === 'accept' ? 'accepted' : 'sent back'} ${rows.length === 1 ? 'this' : 'these'} already: ${aed(total)}. Nothing was written a second time.` };
    }
    for (const r of rows) {
      if (r.approved_by) clash(`${sayWho(r.approved_by)} accepted the ${aed(r.amount)} of ${r.name} already. Open the page again.`, { answered: r.id });
      if (r.refused_by) clash(`The ${aed(r.amount)} of ${r.name} is not open any more: ${same(r.refused_by, r.entered_by) ? `${sayWho(r.refused_by)} took it back` : `${sayWho(r.refused_by)} sent it back`}, because "${r.refused_why}". Open the page again.`, { answered: r.id });
    }
    for (const r of rows) refuseOwn(no, by, r.entered_by, `You took the ${aed(r.amount)} of ${r.name} yourself, so somebody else must ${answer === 'accept' ? 'accept it' : 'answer it. You can take it back'}.`);

    if (answer === 'back') {
      const why = reason(b.why, 'Say why you send it back.');
      await tq(`UPDATE ledger_ask SET refused_by = $2, refused_at = now(), refused_why = $3 WHERE id = ANY($1::bigint[])`, [ids, by, why]);
      for (const r of rows) await audit(tq, { by, ip, action: 'send_back', person: r.person_id, why, payload: { ask: r.id } });
      const who = [...new Set(rows.map((r) => sayWho(r.entered_by)))].join(' and ');
      return { count: rows.length, total, sentence: `Sent back to ${who}: ${rows.length === 1 ? `${aed(total)} of ${rows[0].name}` : `${rows.length} hand-ins, ${aed(total)}`}. Nothing is on ${rows.length === 1 ? 'the driver\u2019s account' : 'the drivers\u2019 accounts'}.` };
    }

    if (blank(b.total) ? !dry : Math.round(money(b.total, 'The total') * 100) !== fils(rows)) clash(blank(b.total) ? 'Say the total you accept.' : `The total on your page is ${aed(money(b.total, 'The total'))} and these ${rows.length} make ${aed(total)}. Open the page again.`, { total });
    /* Every account in one fixed order first, as the list of one day does
       (api/cashbox_routes.js): two saves then wait for each other in turn. */
    const shut = await closedMonthRefusal(tq, [...new Set(rows.map((r) => r.on))]);
    if (shut) clash(`${shut} Or send this back, and it is recorded again with a day in an open month.`);
    await tq(`SELECT pg_advisory_xact_lock(k) FROM (SELECT DISTINCT hashtext('driver_ledger:' || p) AS k FROM unnest($1::text[]) AS p ORDER BY 1) x`, [rows.map((r) => String(r.person_id))]);

    /* What the accountant should look at twice, by row: more than the driver is
       known to hold, and another hand-in of the same day. */
    const today = dubaiToday(); const { held } = await cashHeld(tq, { from: daysBack(today, HELD_DAYS - 1), to: today }); const left = new Map(held.people.map((x) => [Number(x.person_id), r2(Math.max(x.with_driver, 0))]));
    const has = await tq(`SELECT l.person_id::int AS person_id, to_char(l.effective_on, 'YYYY-MM-DD') AS on, sum(abs(l.amount))::float AS amount, max(l.entered_by) AS by FROM driver_ledger l WHERE l.type_code = '${TAKEN_KIND}' AND ${STANDING('l')} AND l.person_id = ANY($1::bigint[]) AND l.effective_on = ANY($2::date[]) GROUP BY 1, 2`, [rows.map((r) => r.person_id), rows.map((r) => r.on)]);
    const sure = new Set((Array.isArray(b.sure) ? b.sure : []).map(Number)); const doubts = [];
    for (const r of rows) {
      const why = []; const before = has.find((x) => x.person_id === r.person_id && x.on === r.on); const holds = left.get(r.person_id) || 0; const amount = Number(r.amount);
      if (before) why.push(`${aed(before.amount)} is already recorded for that day, by ${sayWho(before.by)}`);
      if (amount > holds + 0.005) why.push(holds > 0 ? `it is ${aed(amount - holds)} more than the ${aed(holds)} this driver holds at most` : 'this driver holds no cash from the last 30 days that we know of');
      left.set(r.person_id, r2(Math.max(0, holds - amount)));
      if (why.length) doubts.push({ id: r.id, person_id: r.person_id, name: r.name, amount, why: `${why.join(', and ')}.`, sure: sure.has(r.id) });
    }
    const open = doubts.filter((d) => !d.sure);
    if (!dry && open.length) clash(`${open.length === 1 ? 'One row needs' : `${open.length} rows need`} a second look. Say that ${open.length === 1 ? 'it is' : 'they are'} right, or send ${open.length === 1 ? 'it' : 'them'} back.`, { doubts });

    const saved = [];
    for (const r of rows) {
      const body = { person_id: r.person_id, person_name: r.name, type_code: TAKEN_KIND, amount: Number(r.amount), effective_on: r.on, settles_via: 'cash', receipt_sha: r.receipt_sha, note: r.note, allow_duplicate: true };
      const wrong = ledgerTools.refusals(body); const out = wrong.length ? { refused: wrong } : await ledgerTools.write(tq, body, { by: r.entered_by, ip: r.entered_ip, dryRun: false, noProofWhy: r.no_proof_why });
      if (out.refused) clash(`Nothing is accepted. ${r.name}: ${out.refused.join(' ')}`);
      await tq(`UPDATE ledger_ask SET approved_by = $2, approved_at = now(), entry_id = $3::bigint WHERE id = $1`, [r.id, by, out.entry.id]);
      await audit(tq, { by, ip, action: 'accept_cash', person: r.person_id, entry: out.entry.id, why: `cash taken by ${r.entered_by}`, payload: { ask: r.id } });
      saved.push({ ...out.entry, ask: r.id });
    }
    return { [SENT]: saved, log: rows.length === 1 ? { about: { type: 'driver', id: rows[0].person_id, name: rows[0].name } } : {}, count: rows.length, total, doubts, ready: !open.length,
      entries: dry ? [] : saved.map((e) => ({ id: e.ask, entry_id: Number(e.id), person_id: Number(e.person_id), name: e.person_name, amount: e.magnitude, receipt_no: e.receipt_no })),
      sentence: dry ? `${some(rows.length, 'hand-in')}, ${aed(total)}. ${rows.length === 1 ? 'It goes' : 'They go'} on the driver\u2019s account from the day the cash was taken, and into the office cash box today.`
        : `Accepted: ${rows.length === 1 ? `${aed(total)} of ${rows[0].name}` : `${rows.length} hand-ins, ${aed(total)}`}. ${rows.length === 1 ? `Receipt ${saved[0].receipt_no}.` : `Receipts ${Math.min(...saved.map((e) => e.receipt_no))} to ${Math.max(...saved.map((e) => e.receipt_no))}.`}` };
  }, { after: committed }));

  app.post('/api/cash/taken/undo', write(async (tq, b, by, { fleet, ip }) => {
    const id = Number(anId(b.id, 'That row')); await alone(tq); const [r] = await rowsFor(tq, [id], fleet);
    if (r.refused_by && same(r.refused_by, by) && same(r.entered_by, by)) return { again: true, id, sentence: 'You took this back already.' };
    if (r.approved_by) clash(`${sayWho(r.approved_by)} accepted it already, so it is on the driver\u2019s account. Ask Accounts to correct it there.`);
    if (r.refused_by) clash(`${sayWho(r.refused_by)} sent it back already: ${r.refused_why}`);
    if (!same(r.entered_by, by)) no(`${sayWho(r.entered_by)} took this cash, so only they can take it back. Accounts can send it back.`);
    const why = reason(b.why, 'Say why you take it back.');
    await tq(`UPDATE ledger_ask SET refused_by = $2, refused_at = now(), refused_why = $3 WHERE id = $1`, [id, by, why]);
    await audit(tq, { by, ip, action: 'take_back', person: r.person_id, why, payload: { ask: id } });
    return { id, sentence: `Taken back: ${aed(r.amount)} of ${r.name}. Accounts is not asked any more.` };
  }));
}

/* ── the To do list (api/todo_sources.js) ───────────────────────────────── */
export async function todoItems(q, { today, fleet = null } = {}) {
  const inIt = `($1::text IS NULL OR ${inFleetSql('a.person_id', '$2', '$1')})`; const p = [fleet, today];
  const [w] = await q(`SELECT count(DISTINCT a.person_id)::int AS n, to_char(min(a.effective_on), 'YYYY-MM-DD') AS on FROM ledger_ask a WHERE ${TAKEN_OPEN('a')} AND ${inIt}`, p);
  const [k] = await q(`SELECT count(*)::int AS n, ${DXB('min(a.refused_at)', 'YYYY-MM-DD')} AS on FROM ledger_ask a WHERE ${BACK_OPEN('a')} AND ${inIt}`, p);
  return [
    /* Late from the second day: cash taken in the evening is brought in the next morning. */
    w.n && { key: 'cash-taken:waits', kind: w.on < daysBack(today, 1) ? 'late' : 'today', count: w.n, owners: ['FIN', 'CLK'], href: ['deposits'], due: null, oldest: w.on,
      text: `Cash Operations took from ${some(w.n, 'driver')} waits for Accounts. Accept it or send it back.` },
    k.n && { key: 'cash-taken:back', kind: 'waiting', count: k.n, owners: ['OPS'], href: ['cash-taken'], due: null, oldest: k.on,
      text: `Accounts sent back cash that Operations took, ${k.n === 1 ? 'once' : `${k.n} times`}. Read why, and record it again with the right amount.` },
  ].filter(Boolean);
}
