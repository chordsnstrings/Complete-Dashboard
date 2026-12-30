/* AN ADVANCE, OR MONEY PAID OUT, THAT WAITS FOR A SECOND PERSON.
   ─────────────────────────────────────────────────────────────────────────
   THE DEFECT (RUN, M2). The cash desk saved an advance of AED 50,000 alone on
   the practice copy, on the desk form. The cost book asks for a second person
   above AED 1,000; money given to a driver asked nobody.

   THE RULE is the cost book's own, read from the same setting
   (second_person_above, api/cost_statement.js costSetting), so the company has
   one limit and changes it in one place. Above it the entry is not written: it
   waits in ledger_ask (sql/schema_v184.sql) with everything that was typed, no
   balance counts it, and somebody who may approve a cost and did not type it
   answers. Approved, the ordinary entry is written by the ordinary function
   (api/ledger_routes.js), under the name of the person who typed it, and the
   request keeps the name of the one who approved.

   THE LIMIT IS OF A DAY, NOT OF AN ENTRY (review of 2026-12-28). Each entry was
   tested alone, so 1,000 and then 999 to one driver on one day went out on one
   name. What is tested is this entry and every other one of these kinds dated the
   same day for the same driver that no second person approved, standing or
   waiting. One that was approved is out of the sum: two people have seen it. So
   are the lines of a pay run and of a last money, for the same reason.

   WHAT IT COVERS: money that leaves the company for a driver. A cash, salary or
   charging advance, a refund, a reimbursement, and pay handed over. Not a toll, a fine or a
   damage (no money leaves), not a repayment or a hand-in (money comes in), and
   not the lines a pay run writes (a pay run has a second person of its own).

   THE SAME TABLE HOLDS CASH OPERATIONS TOOK FROM A DRIVER (api/cash_taken.js),
   which Accounts accepts on a page of its own and under another right. It is no
   advance: this file's list leaves it out, and the answer to an advance, which a
   manager without the right to record cash may give, does not reach it. */
import { costSetting, sayWho } from './cost_statement.js';
import { refuseOwn } from './access/actor.js';
import { STANDING } from './cash_held.js';
import { TAKEN, TAKEN_KIND, takenWaiting, takenSentence } from './cash_taken.js';

export const ASK_TYPES = Object.freeze(['cash_advance', 'salary_advance', 'charging_advance', 'refund', 'reimbursement', 'pay_out']);
const aed = (n) => `AED ${(Math.round((Number(n) || 0) * 100) / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
export const OPEN_ASK = (a) => `${a}.approved_by IS NULL AND ${a}.refused_by IS NULL`;
const today = `to_char(now() AT TIME ZONE 'Asia/Dubai', 'YYYY-MM-DD')`;

/** Whether this amount of this kind waits, and the limit in force today. */
export async function secondFor(tq, typeCode, amount) {
  if (!ASK_TYPES.includes(typeCode)) return { needs: false };
  const [d] = await tq(`SELECT ${today} AS on`);
  const limit = await costSetting(tq, 'second_person_above', d.on);
  const above = limit ? Number(limit.value) : 0;
  return { needs: Number(amount) > above, limit: above };
}

/** What this driver was given on that day, or is asked for, on one name alone. */
async function aloneOn(tq, { person_id: person, person_name: name, effective_on: on }) {
  const [r] = await tq(`SELECT (SELECT coalesce(sum(abs(l.amount)), 0) FROM driver_ledger l WHERE l.person_id = $1::bigint AND l.type_code = ANY($3::text[]) AND l.effective_on = $4::date AND ${STANDING('l')}
        AND coalesce(l.source_ref, '') !~ '^(pay_run|last_money):' AND NOT EXISTS (SELECT 1 FROM ledger_ask k WHERE k.entry_id = l.id AND k.approved_by IS NOT NULL))::float
      + (SELECT coalesce(sum(a.amount), 0) FROM ledger_ask a WHERE ${OPEN_ASK('a')} AND a.type_code = ANY($3::text[]) AND a.effective_on = $4::date AND (a.person_id = $1::bigint OR (a.person_id IS NULL AND lower(a.person_name) = lower($2))))::float AS sum`,
  [person, name, ASK_TYPES, on]);
  return Math.round(r.sum * 100) / 100;
}

/** Write the entry, or keep it for a second person: the one way in for a typed
    entry. Written first and then added up with the day's others, because only
    the ledger's own function knows whose account it is; over the limit it is
    undone and asked for. */
export async function giveOrAsk(tq, b, { typeCode, amount, by, ip, dry, write }) {
  if (typeCode === TAKEN_KIND) return handIn(tq, b, { by, ip, dry, write });
  if (!ASK_TYPES.includes(typeCode)) return write(tq, b, { by, ip, dryRun: dry });
  /* Before any account is locked, as answerAsk does: two people who give the
     same driver money at once are added up one after the other. */
  await tq(`SELECT pg_advisory_xact_lock(hashtext('ledger_ask'))`);
  const { needs, limit } = await secondFor(tq, typeCode, amount);
  if (needs) return askSecond(tq, b, { by, ip, dry, limit, write });
  await tq('SAVEPOINT ledger_day_sum');
  const out = await write(tq, b, { by, ip, dryRun: dry }); if (out.refused) return out;
  const total = await aloneOn(tq, out.entry); if (total <= limit) return out;
  await tq('ROLLBACK TO SAVEPOINT ledger_day_sum');
  return askSecond(tq, b, { by, ip, dry, limit, total, write });
}

/** A hand-in typed at the desk while cash Operations took from the same driver
    waits: most often the same notes, which have just reached the office. Typed
    and then accepted they would be in twice, so it is asked first, the way a
    second hand-in of one day is (`duplicate` in the answer, allow_duplicate to
    say that it is another one). Cash paid into the bank never was in Operations'
    hands and is not asked about. */
async function handIn(tq, b, { by, ip, dry, write }) {
  await tq('SAVEPOINT ledger_taken');
  const out = await write(tq, b, { by, ip, dryRun: dry });
  if ((out.refused && !out.duplicate) || b.allow_duplicate === true || (b.settles_via || 'cash') !== 'cash') return out;
  /* ONE ANSWER, SO ONE QUESTION WITH BOTH FACTS (review, 2026-12-30). Where the
     same amount stood on the account that day too, that alone was asked, and the
     yes to it (allow_duplicate) went past the cash that waits without a word. */
  const person = Number(out.entry?.person_id ?? b.person_id) || null; if (!person) return out;
  const t = (await takenWaiting(tq, { person })).get(person); if (!t) return out;
  await tq('ROLLBACK TO SAVEPOINT ledger_taken');
  const had = out.duplicate ? ` ${aed(out.duplicate.amount)} of ${out.duplicate.on} is on the account already too, saved by ${sayWho(out.duplicate.entered_by)}.` : '';
  return { refused: [`${out.entry?.person_name || b.person_name || 'This driver'}: ${takenSentence(t)}.${had} If this is that cash, accept it at the top of Cash hand-in and do not type it again. If it is other cash, say that this is a second, separate hand-in.`],
    duplicate: { id: null, waits: true, entered_by: t.by.join(' and '), at: t.since, amount: t.amount, on: t.since } };
}

/** Try the entry, undo it, and keep what was typed for the second person.
    `write` is the ledger's own function; `dry` leaves nothing behind. */
export async function askSecond(tq, b, { by, ip, dry, limit, total = null, write }) {
  await tq('SAVEPOINT ledger_ask_try');
  const tried = await write(tq, b, { by, ip, dryRun: true });
  await tq('ROLLBACK TO SAVEPOINT ledger_ask_try');
  if (tried.refused) return tried;
  const e = tried.entry;
  /* The same money asked for twice is the commonest mistake here too. */
  await tq(`SELECT pg_advisory_xact_lock(hashtext('ledger_ask'))`);
  const [same] = await tq(`SELECT a.id, a.entered_by, to_char(a.entered_at AT TIME ZONE 'Asia/Dubai', 'YYYY-MM-DD') AS on FROM ledger_ask a
      WHERE ${OPEN_ASK('a')} AND a.type_code = $1 AND a.amount = $2::numeric AND a.effective_on = $3::date
        AND (a.person_id = $4::bigint OR (a.person_id IS NULL AND lower(a.person_name) = lower($5))) ORDER BY a.id DESC LIMIT 1`,
  [e.type, e.magnitude, e.effective_on, e.person_id, e.person_name]);
  if (same && b.allow_duplicate !== true) {
    return { refused: [`${e.label} of ${aed(e.magnitude)} for ${e.person_name} on ${e.effective_on} already waits for a second person. ${sayWho(same.entered_by)} typed it on ${same.on}.`],
      duplicate: { id: null, entered_by: same.entered_by, at: same.on, amount: e.magnitude, on: e.effective_on } };
  }
  let id = null;
  if (!dry) {
    /* The person as it stands now: a driver without a record yet has none, and
       is found again by his account when the entry is written. */
    const [known] = await tq(`SELECT id FROM driver WHERE id = $1::bigint`, [e.person_id]);
    const [row] = await tq(`INSERT INTO ledger_ask (person_id, person_name, type_code, amount, effective_on, settles_via, note, receipt_sha, body, limit_aed, entered_by, entered_ip)
        VALUES ($1::bigint, $2, $3, $4::numeric, $5::date, $6, $7, $8, $9::jsonb, $10::numeric, $11, $12) RETURNING id`,
    [known ? e.person_id : null, e.person_name, e.type, e.magnitude, e.effective_on, e.settles_via, e.note, b.receipt_sha || null,
      JSON.stringify({ ...b, dry_run: undefined, entered_by: undefined }), limit, by, ip]);
    id = Number(row.id);
    await tq(`INSERT INTO driver_ledger_audit (actor, ip, action, outcome, why, person_id, payload) VALUES ($1, $2, 'ask', 'accepted', 'waits for a second person', $3, $4::jsonb)`,
      [by, ip, known ? e.person_id : null, JSON.stringify({ ask: id, type: e.type, amount: e.magnitude, effective_on: e.effective_on })]);
  }
  return { entry: { ...e, id: null }, balances: { before: tried.balances.before, after: tried.balances.before }, waits: { id, limit },
    sentence: `${sayWho(by)} asks for ${e.label.toLowerCase()} of ${aed(e.magnitude)} for ${e.person_name}, dated ${e.effective_on}. ${total == null ? `It is above ${aed(limit)}` : `With what one person alone already gave this driver for that day, or asked for, it comes to ${aed(total)}, above ${aed(limit)}`}, so a second person must approve it. `
      + 'Until then it is not on the driver\u2019s account. Do not hand the money over before it is approved.' };
}

/** What waits, and what was answered in the last 30 days. */
export async function asksOf(q) {
  const rows = await q(`SELECT a.id, a.person_id, a.person_name, a.type_code, t.label, a.amount::float AS amount, to_char(a.effective_on, 'YYYY-MM-DD') AS on, a.settles_via, a.note, a.receipt_sha, a.limit_aed::float AS limit_aed,
        a.entered_by, to_char(a.entered_at AT TIME ZONE 'Asia/Dubai', 'YYYY-MM-DD') AS entered_on, a.approved_by, a.refused_by, a.refused_why, a.entry_id,
        to_char(coalesce(a.approved_at, a.refused_at) AT TIME ZONE 'Asia/Dubai', 'YYYY-MM-DD') AS answered_on,
        CASE WHEN a.approved_by IS NOT NULL THEN 'approved' WHEN a.refused_by IS NULL THEN 'waiting' WHEN lower(a.refused_by) = lower(a.entered_by) THEN 'taken_back' ELSE 'refused' END AS state
      FROM ledger_ask a JOIN ledger_type t ON t.code = a.type_code
     WHERE NOT ${TAKEN('a')} AND ((${OPEN_ASK('a')}) OR coalesce(a.approved_at, a.refused_at) > now() - interval '30 days') ORDER BY a.id DESC LIMIT 200`);
  return rows.map((r) => ({ ...r, id: Number(r.id), person_id: r.person_id == null ? null : Number(r.person_id), entry_id: r.entry_id == null ? null : Number(r.entry_id) }));
}

/** The second person's answer, or the first one taking it back.
    `kit` holds the refusals of api/pay_form.js. */
export async function answerAsk(tq, { id, answer, why }, by, { ip, dry, write, kit }) {
  const { no, missing, clash, reason } = kit;
  await tq(`SELECT pg_advisory_xact_lock(hashtext('ledger_ask'))`);
  const [a] = await tq(`SELECT a.*, a.amount::float AS size, to_char(a.effective_on, 'YYYY-MM-DD') AS on, t.label FROM ledger_ask a JOIN ledger_type t ON t.code = a.type_code WHERE a.id = $1::bigint FOR UPDATE OF a`, [id]);
  if (!a) missing('There is no such request.');
  if (a.type_code === TAKEN_KIND) missing('That is cash Operations took from a driver. Accounts accepts it or sends it back on Cash hand-in.');
  if (a.approved_by) clash(`${sayWho(a.approved_by)} already approved it.`);
  if (a.refused_by) clash(`${sayWho(a.refused_by)} already answered it: ${a.refused_why}`);
  const mine = by.toLowerCase() === String(a.entered_by).toLowerCase(); const what = `${a.label.toLowerCase()} of ${aed(a.size)} for ${a.person_name}`;
  if (answer === 'approve') {
    refuseOwn(no, by, a.entered_by, 'A second person must approve it: you typed it yourself.');
    const out = await write(tq, { ...a.body, person_id: a.person_id ?? a.body.person_id }, { by: a.entered_by, ip: a.entered_ip, dryRun: dry });
    if (out.refused) clash(`${out.refused.join(' ')} It was not approved.`, out.duplicate ? { duplicate: out.duplicate } : {});
    if (!dry) await tq(`UPDATE ledger_ask SET approved_by = $2, approved_at = now(), entry_id = $3::bigint WHERE id = $1`, [a.id, by, out.entry.id]);
    await tq(`INSERT INTO driver_ledger_audit (actor, ip, action, outcome, why, entry_id, person_id, payload) VALUES ($1, $2, 'approve', 'accepted', $3, $4, $5, $6::jsonb)`,
      [by, ip, `second person for a request of ${a.entered_by}`, out.entry.id, out.entry.person_id, JSON.stringify({ ask: Number(a.id) })]);
    return { id: Number(a.id), entry: out.entry, sentence: `Approved: ${what}. It is on the driver\u2019s account now, dated ${a.on}, typed by ${sayWho(a.entered_by)}.` };
  }
  if (!['refuse', 'withdraw'].includes(answer)) no('Say whether you approve it or not.');
  if (answer === 'withdraw' && !mine) no('Only the person who typed it can take it back. Turn it down instead.');
  if (answer === 'refuse' && mine) no('You typed it yourself. Take it back instead.');
  const w = reason(why, answer === 'refuse' ? 'Say why it is turned down.' : 'Say why it is taken back.');
  await tq(`UPDATE ledger_ask SET refused_by = $2, refused_at = now(), refused_why = $3 WHERE id = $1`, [a.id, by, w]);
  return { id: Number(a.id), sentence: `${answer === 'refuse' ? 'Turned down' : 'Taken back'}: ${what}. Nothing is written on the driver\u2019s account.` };
}
