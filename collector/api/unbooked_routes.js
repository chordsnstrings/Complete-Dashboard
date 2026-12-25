/* UNAUTHORIZED TRIPS THAT BECOME MONEY: the cases, what people decide about
   them, and the money that comes back (docs/COMPANY-SYSTEM-PLAN.md section 5A).
   ─────────────────────────────────────────────────────────────────────────
   The worker opens the cases (src/unbooked_cases.js) and this file is
   everything a person does with one. Three rules hold every route:

     · NOTHING IS A CHARGE UNTIL A PERSON DECIDED IT. The estimate is on the
       case and on the page; no route copies it into an amount.
     · MONEY RECEIVED IS RECORDED ONCE, IN A BOOK OF ITS OWN. One unbooked_money
       row and one driver_ledger row (book 'unbooked'), in one transaction, so
       the driver's account shows it and no balance moves: not cash in hand,
       not advances, not pay. A trip a booking now explains takes no money.
     · A MISTAKE IS A SECOND ROW. Nothing here deletes or edits an entry; the
       database refuses it too (schema_v161.sql unbooked_keep).

   A preview is the real save, rolled back (`dry_run`, the default for money),
   so what it says is what the save will do, refusals included. */
import { signedInActor } from './access/actor.js';
import { SUPERVISORS } from './ledger_routes.js';
import { dubaiIso } from '../src/util.js';
import { normPlate } from '../src/config.js';
import { loadRules, holdFaultySensors, bookingFor, KNOWN_PLACES_SQL } from '../src/unbooked_cases.js';
import { loadPhoneBook, phoneFor, readablePlace, tripText, next7am } from '../src/driver_sms.js';
import { CASE_COLS, CASE_FROM, caseRow, monthScore, lookFirst, recoveredReceived, waitOf } from './unbooked_sql.js';
import { OPEN_STATUSES, REFUSED_LABEL, ANSWER_LABEL, WAYS, WAY_LABEL, PLACE_LABEL, RULES, RULE, checkRule, moneyOf, stepOf, rulesOn } from './public/unbooked_model.js';

const CODE = { 400: 'invalid', 404: 'not_found', 409: 'conflict' };
class Refusal extends Error {
  constructor(status, message, extra = {}) { super(message); this.status = status; this.extra = extra; }
}
const no = (m, x) => { throw new Refusal(400, m, x); };
const missing = (m, x) => { throw new Refusal(404, m, x); };
const clash = (m, x) => { throw new Refusal(409, m, x); };

const blank = (v) => v == null || String(v).trim() === '';
const text = (v, what, max = 500) => {
  if (blank(v)) return null;
  // eslint-disable-next-line no-control-regex
  const s = String(v).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').trim();
  if (s.length > max) no(`${what} is too long: keep it under ${max} characters.`);
  return s || null;
};
const reason = (v, ask = 'Say why, in a few words.') => { const s = text(v, 'The reason'); if (!s || s.length < 3) no(ask); return s; };
const rowId = (v, what) => { const s = String(v ?? '').trim(); if (!/^[1-9]\d{0,17}$/.test(s)) no(`${what} is not one we know.`); return s; };
/* Money goes to Postgres as the text that was typed. */
const money = (v, what = 'The amount') => {
  const s = String(v ?? '').trim().replace(/,/g, '');
  if (!/^\d{1,7}(\.\d{1,2})?$/.test(s) || !(Number(s) > 0)) no(`${what} must be an amount in AED above nought, like 70.00.`);
  return s;
};
const dayOf = (v, what) => {
  const s = String(v ?? '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || Number.isNaN(Date.parse(`${s}T00:00:00Z`)) || new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) !== s) no(`${what} must be a real date.`);
  return s;
};
const cents = (v) => Math.round(Number(v) * 100);
const aed = (v) => `AED ${Number(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const MON = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const said = (d) => `${Number(d.slice(8, 10))} ${MON[Number(d.slice(5, 7)) - 1]}`;
const monthSaid = (d) => `${MON[Number(d.slice(5, 7)) - 1]} ${d.slice(0, 4)}`;
const monthEnd = (first) => { const [y, m] = first.split('-').map(Number); return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10); };
const PLATFORM = { uber: 'Uber', bolt: 'Bolt', yango: 'Yango', hotel: 'the hotel channel' };

/* The month lock (docs/COMPANY-SYSTEM-PLAN.md section 4.6). The company costs
   module keeps it (period_lock_event: the last row about a month says whether
   it is closed). Asked inside the same transaction as the entry; where that
   table is not there yet, no month can be closed. */
export async function monthClosed(tq, day) {
  const [t] = await tq(`SELECT to_regclass('period_lock_event') IS NOT NULL AS there`);
  if (!t.there) return null;
  const [r] = await tq(`SELECT action, by_whom FROM period_lock_event WHERE month = date_trunc('month', $1::date)::date ORDER BY id DESC LIMIT 1`, [day]);
  return r?.action === 'closed' ? r : null;
}

const SHOW = {
  review: `c.status IN ('found', 'reviewed')`,
  waiting: `c.status = 'asked'`,
  decide: `(c.status = 'answered' OR c.choose_one)`,
  agreed: `c.status = 'confirmed'`,
  closed: `c.status IN ('refused', 'explained')`,
  all: 'true',
};

export function unbookedRoutes(app, { q, wrap, tx }) {
  const fleetOf = (req) => { const f = req.query.fleet; return typeof f === 'string' && f.trim() ? f.trim() : null; };
  const read = (fn) => wrap(async (req, res) => {
    res.set('Cache-Control', 'private, no-store');
    try { return res.json(await fn(req)); } catch (e) {
      if (e instanceof Refusal) return res.status(e.status).json({ error: CODE[e.status], detail: e.message, ...e.extra });
      throw e;
    }
  });
  /* Who is recording: the signed-in person, or one of the four supervisors
     while signing in is optional (the ledger's own rule). */
  const actor = (req, by) => {
    const signed = signedInActor(req);
    if (signed) return signed;
    const name = String(by || '').trim().toLowerCase();
    if (!SUPERVISORS.includes(name)) no(`Choose who is recording this: ${SUPERVISORS.join(', ')}. Or sign in.`);
    return name;
  };
  /* `dry` says whether a request with no dry_run is a preview: yes for money. */
  const write = (fn, { dryDefault = false } = {}) => wrap(async (req, res) => {
    res.set('Cache-Control', 'no-store');
    const b = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};
    const dry = dryDefault ? b.dry_run !== false : b.dry_run === true;
    try {
      const who = actor(req, b.by);
      const out = await tx((tq) => fn(tq, b, who, fleetOf(req), req), { rollback: dry });
      return res.json({ ok: true, ...(dry ? { dry_run: true } : {}), ...out });
    } catch (e) {
      if (e instanceof Refusal) return res.status(e.status).json({ ok: false, error: CODE[e.status], detail: e.message, ...e.extra });
      if (e?.code === '23505') return res.status(409).json({ ok: false, error: 'conflict', detail: 'That is already recorded. Reload the page.' });
      throw e;
    }
  });

  const event = (tq, id, by, what, { from = null, to = null, note = null, detail = {} } = {}) => tq(
    `INSERT INTO unbooked_case_event (case_id, by_whom, what, from_status, to_status, note, detail) VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb)`,
    [id, by, what, from, to, note, JSON.stringify(detail)]);
  /* The case, held until this transaction ends: two people cannot decide it,
     or take the same money, at once. */
  const hold = async (tq, id, fleet) => {
    const [c] = await tq(`SELECT * FROM unbooked_case WHERE id = $1::bigint AND ($2::text IS NULL OR fleet_id = $2) FOR UPDATE`, [rowId(id, 'That case'), fleet]);
    if (!c) missing(`There is no such case${fleet ? ' in your fleet' : ''}.`);
    return c;
  };
  const moneyRows = (tq, id) => tq(`SELECT * FROM unbooked_money WHERE case_id = $1 ORDER BY id`, [id]);
  /* A booking covers this journey, so there is nothing to agree or to take.
     A booking a person already said is another trip does not count. */
  const notBooked = async (tq, c) => {
    const b = await bookingFor(tq, c);
    if (!b || (c.chosen_at && b.id === c.booking_id && b.platform === c.booking_platform)) return;
    clash(`A booking on ${PLATFORM[b.platform] || b.platform} now covers this trip, so its fare is already in our figures. Nothing is added twice. The case closes by itself at the next check, within the hour.`, { booking: b });
  };
  const one = async (qq, id, fleet) => {
    const [r] = await qq(`SELECT ${CASE_COLS} FROM ${CASE_FROM} WHERE c.id = $1::bigint AND ($2::text IS NULL OR c.fleet_id = $2)`, [rowId(id, 'That case'), fleet]);
    if (!r) missing(`There is no such case${fleet ? ' in your fleet' : ''}.`);
    return r;
  };

  /* ── the cases ───────────────────────────────────────────────────────── */
  app.get('/api/unbooked/cases', read(async (req) => {
    const show = Object.hasOwn(SHOW, req.query.show) ? req.query.show : 'review';
    const fleet = fleetOf(req);
    const rules = await loadRules(q);
    const [rows, all, holds] = await Promise.all([
      q(`SELECT ${CASE_COLS} FROM ${CASE_FROM} WHERE ${SHOW[show]} AND ($1::text IS NULL OR c.fleet_id = $1)
          ORDER BY ${['agreed', 'closed', 'all'].includes(show) ? 'c.started_at DESC' : `(c.grade = 'strong') DESC, c.opened_at`}, c.id LIMIT 300`, [fleet]),
      q(`SELECT c.id, c.status, c.choose_one, c.opened_at, c.reviewed_at, c.asked_at, c.answered_at, c.agreed_aed,
                (SELECT sum(m.amount) FROM unbooked_money m WHERE m.case_id = c.id)::numeric(12,2) AS paid
           FROM unbooked_case c WHERE ($1::text IS NULL OR c.fleet_id = $1) AND (c.status IN ('found','reviewed','asked','answered','confirmed'))`, [fleet]),
      q(`SELECT h.plate, h.held_from, h.answers FROM unbooked_sensor_hold h LEFT JOIN vehicle v ON v.plate = h.plate
          WHERE h.cleared_at IS NULL AND ($1::text IS NULL OR v.fleet_id = $1) ORDER BY h.held_from`, [fleet]),
    ]);
    const now = Date.now();
    const waits = all.filter((c) => OPEN_STATUSES.includes(c.status)).map((c) => ({ c, w: waitOf(c, rules, now) }));
    const of = (...s) => waits.filter((x) => s.includes(x.c.status));
    const late = (l) => l.filter((x) => x.w?.late).length;
    const oldest = waits.length ? Math.max(...waits.map((x) => Math.floor((now - new Date(x.c.opened_at).getTime()) / 864e5))) : null;
    const toCome = all.filter((c) => c.status === 'confirmed' && !c.choose_one).map((c) => (cents(c.agreed_aed) - cents(c.paid || 0)) / 100).filter((x) => x > 0);
    return {
      show, rows: rows.map((r) => caseRow(r, rules, now)), shown: rows.length, truncated: rows.length === 300,
      counts: { open: waits.length, oldest_days: oldest,
        review: of('found', 'reviewed').length, review_new: of('found').length, review_late: late(of('found', 'reviewed')),
        waiting: of('asked').length, waiting_late: late(of('asked')),
        decide: of('answered').length, decide_late: late(of('answered')), choose_one: all.filter((c) => c.choose_one).length,
        to_receive: toCome.length },
      sensor_holds: holds, rules, start_day: rules.start_day, started: rules.start_day <= dubaiIso(),
    };
  }));

  app.get('/api/unbooked/case', read(async (req) => {
    const fleet = fleetOf(req);
    const rules = await loadRules(q);
    const r = await one(q, req.query.id, fleet);
    const [events, rows, near, now] = await Promise.all([
      q(`SELECT id, at, by_whom, what, from_status, to_status, note, detail FROM unbooked_case_event WHERE case_id = $1 ORDER BY id`, [r.id]),
      q(`SELECT m.id, m.kind, m.amount, m.way, m.received_on::text AS received_on, m.receipt_no, m.proof_sha, m.bank_ref, m.note, m.by_whom, m.at, m.reverses_id,
                EXISTS (SELECT 1 FROM unbooked_money u WHERE u.reverses_id = m.id) AS undone FROM unbooked_money m WHERE m.case_id = $1 ORDER BY m.id`, [r.id]),
      r.status === 'confirmed' || OPEN_STATUSES.includes(r.status) ? bookingFor(q, r) : null,
      /* What the matcher says about the same journey today. The case keeps
         what it was opened on; when the two differ, the person deciding is
         told so. */
      q(`SELECT DISTINCT verdict FROM occupancy_segment WHERE plate = $1 AND started_at < $3::timestamptz AND ended_at > $2::timestamptz`, [r.plate, r.started_at, r.ended_at]),
    ]);
    const row = caseRow(r, rules);
    return {
      ...row, step: stepOf(r, row.still), evidence: r.evidence, reviewed_at: r.reviewed_at, reviewed_by: r.reviewed_by, asked_by: r.asked_by,
      answered_at: r.answered_at, answer_note: r.answer_note, decided_by: r.decided_by, agreed_way: r.agreed_way, person_how: r.person_how,
      verdict_now: !now.length || now.some((x) => x.verdict === 'unauthorized') ? null : now[0].verdict,
      booking_now: near && !(r.chosen_at && near.id === r.booking_id) ? near : null,
      events: events.map((e) => ({ ...e, id: Number(e.id) })),
      money: rows.map((m) => ({ ...m, id: Number(m.id), amount: Number(m.amount), reverses_id: m.reverses_id == null ? null : Number(m.reverses_id) })), rules,
    };
  }));

  /* What the cash desk needs to take the money, and nothing about why a man
     was asked: the case, the driver, what was agreed and what is left. */
  app.get('/api/unbooked/to-receive', read(async (req) => {
    const rows = await q(`SELECT ${CASE_COLS} FROM ${CASE_FROM} WHERE c.status = 'confirmed' AND NOT c.choose_one AND ($1::text IS NULL OR c.fleet_id = $1)
       ORDER BY c.decided_at, c.id`, [fleetOf(req)]);
    const rules = await loadRules(q);
    return { rows: rows.map((r) => { const c = caseRow(r, rules);
      return { case_id: c.id, driver: c.driver, driver_id: c.driver_id, plate: c.plate, trip_at: c.started_at, agreed: c.agreed, agreed_way: r.agreed_way, agreed_on: c.decided_at, agreed_by: r.decided_by, received: c.received, written_off: c.written_off, still: c.still }; })
      .filter((c) => c.still > 0), second_person_aed: rules.second_person_aed };
  }));

  /* ── what a person decides ───────────────────────────────────────────── */
  const STEPS = {
    /* Somebody has looked at it. */
    async look(tq, c, b, who) {
      if (c.status !== 'found') clash('Somebody has already looked at this one. Reload the page.');
      if (c.blocked) clash('The driver said it was not him. Name the driver first.');
      await tq(`UPDATE unbooked_case SET status = 'reviewed', reviewed_at = now(), reviewed_by = $2 WHERE id = $1`, [c.id, who]);
      await event(tq, c.id, who, 'reviewed', { from: c.status, to: 'reviewed', note: text(b.note, 'The note') });
      return 'Marked as looked at.';
    },
    /* The driver it is about, named by a person: nobody was on record, or the
       one the evidence named says it was not him. */
    async name(tq, c, b, who) {
      if (!OPEN_STATUSES.includes(c.status)) clash('This case is closed. Reopen it first.');
      const [d] = await tq(`SELECT id, full_name FROM driver WHERE id = $1::bigint`, [rowId(b.person_id, 'That driver')]);
      if (!d) missing('There is no such driver.');
      const why = reason(b.note, 'Say how you know it was this driver.');
      await tq(`UPDATE unbooked_case SET person_id = $2, person_name = $3, person_how = 'person', blocked = false, status = 'reviewed',
                  reviewed_at = now(), reviewed_by = $4, asked_at = NULL, asked_by = NULL, asked_how = NULL, answered_at = NULL, answer = NULL, answer_note = NULL WHERE id = $1`,
      [c.id, d.id, d.full_name, who]);
      await event(tq, c.id, who, 'named', { from: c.status, to: 'reviewed', note: why, detail: { person_id: Number(d.id), was: c.person_id == null ? null : Number(c.person_id) } });
      return 'The driver is named. He has not been asked yet.';
    },
    /* Asked by a person, or by text where the Owner has switched that on. */
    async ask(tq, c, b, who, rules) {
      if (!['found', 'reviewed', 'asked', 'answered'].includes(c.status)) clash('This case is closed. Reopen it first.');
      if (c.blocked) clash('The driver said it was not him. A person must name the driver before anybody is asked again.');
      if (c.person_id == null) clash('No driver is named on this case. Name one first.');
      if (c.status === 'found' && c.grade !== 'strong') clash('One test failed on this trip, so somebody must look at it before the driver is asked.');
      const how = b.how === 'text' ? 'text' : 'person';
      let sms = null;
      if (how === 'text') {
        if (rules.ask_by_text !== 'on') clash('Asking by text is switched off, so nothing was sent. Ask the driver yourself and record that you did.');
        sms = await queueText(tq, c);
      }
      await tq(`UPDATE unbooked_case SET status = 'asked', asked_at = now(), asked_by = $2, asked_how = $3, answered_at = NULL, answer = NULL, answer_note = NULL,
                  reviewed_at = coalesce(reviewed_at, now()), reviewed_by = coalesce(reviewed_by, $2) WHERE id = $1`, [c.id, who, how]);
      await event(tq, c.id, who, 'asked', { from: c.status, to: 'asked', note: text(b.note, 'The note'), detail: { how, ...(sms ? { sms } : {}) } });
      return how === 'text' ? 'The text to the driver is on its way.' : `Recorded that you asked him. He has ${rules.answer_days} days to answer.`;
    },
    async answer(tq, c, b, who) {
      if (!['asked', 'answered'].includes(c.status)) clash('He has not been asked yet. Record that first.');
      if (!ANSWER_LABEL[b.answer]) no('Choose what he said.');
      const said_ = text(b.note, 'What he said');
      const notMe = b.answer === 'not_me';
      await tq(`UPDATE unbooked_case SET status = 'answered', answered_at = now(), answer = $2, answer_note = $3, blocked = $4 WHERE id = $1`, [c.id, b.answer, said_, notMe]);
      await event(tq, c.id, who, 'answered', { from: c.status, to: 'answered', note: said_, detail: { answer: b.answer } });
      return notMe ? 'Everything about this trip has stopped until a person has looked at who was driving.' : 'His answer is recorded.';
    },
    /* The amount he and the supervisor agreed. This is a person's decision:
       the estimate is beside the form, and never fills it. */
    async agree(tq, c, b, who) {
      if (c.blocked) clash('The driver said it was not him, so nothing can be agreed. Name the driver first.');
      if (c.status !== 'answered') clash(c.status === 'confirmed' ? `${aed(c.agreed_aed)} is already agreed for this trip.` : 'Record his answer first.');
      if (c.person_id == null) clash('No driver is named on this case. Name one first.');
      const amount = money(b.amount);
      if (!WAY_LABEL[b.way]) no('Choose how it will be paid.');
      await notBooked(tq, c);
      const note = text(b.note, 'The note');
      await tq(`UPDATE unbooked_case SET status = 'confirmed', agreed_aed = $2::numeric, agreed_way = $3, decided_at = now(), decided_by = $4 WHERE id = $1`, [c.id, amount, b.way, who]);
      const low = c.est_low != null && Number(amount) < Number(c.est_low) / 2;
      await event(tq, c.id, who, 'agreed', { from: c.status, to: 'confirmed', note, detail: { amount: Number(amount), way: b.way, far_below: low } });
      return { say: `${aed(amount)} is agreed. It counts when the money arrives, not before.`,
        warning: low ? `This is far below what such a trip usually pays: est. ${aed(c.est_low)} to ${aed(c.est_high)}.` : null };
    },
    async refuse(tq, c, b, who, rules) {
      if (!OPEN_STATUSES.includes(c.status)) clash('This case is already closed or agreed.');
      if (!REFUSED_LABEL[b.why]) no('Choose why it was not a paid trip.');
      const note = b.why === 'other' ? reason(b.note, 'Say what it was, in a few words.') : text(b.note, 'The note');
      await tq(`UPDATE unbooked_case SET status = 'refused', refused_why = $2, blocked = false, decided_at = now(), decided_by = $3 WHERE id = $1`, [c.id, b.why, who]);
      await event(tq, c.id, who, 'refused', { from: c.status, to: 'refused', note, detail: { why: b.why } });
      const held = b.why === 'sensor_fault' ? await holdFaultySensors(tq, rules, c.plate) : [];
      return held.length
        ? `Closed. Drivers have now said ${rules.seat_faults} times that the seat sensor on ${c.plate} is wrong, so this car opens no more cases until the sensor has been checked.`
        : 'Closed. A trip that was not a paid one leaves no mark against the driver.';
    },
    /* An appeal, or a mistake: decided again, by somebody who did not decide
       it the first time. */
    async reopen(tq, c, b, who) {
      if (OPEN_STATUSES.includes(c.status)) clash('This case is open already.');
      const why = reason(b.note, 'Say why it is opened again.');
      if (c.decided_by === who) clash('You closed this one, so somebody else must open it again.');
      const m = moneyOf(c.agreed_aed, await moneyRows(tq, c.id));
      if (m.received || m.written_off) clash('Money is recorded on this case. Undo that entry first.');
      if (c.choose_one) clash('A booking was found for this trip. Choose the trip or the booking first.');
      await tq(`UPDATE unbooked_case SET status = 'reviewed', refused_why = NULL, agreed_aed = NULL, agreed_way = NULL, decided_at = NULL, decided_by = NULL,
                  chosen_at = CASE WHEN booking_id IS NULL THEN chosen_at ELSE now() END, chosen_by = CASE WHEN booking_id IS NULL THEN chosen_by ELSE $2 END WHERE id = $1`, [c.id, who]);
      await event(tq, c.id, who, 'reopened', { from: c.status, to: 'reviewed', note: why, detail: { agreed: c.agreed_aed == null ? null : Number(c.agreed_aed), refused_why: c.refused_why } });
      return 'Open again. It is back in the list to review.';
    },
    /* An agreed trip and a booking claim the same journey. */
    async choose(tq, c, b, who) {
      if (!c.choose_one) clash('There is nothing to choose on this case.');
      const why = reason(b.note, 'Say how you know.');
      if (b.keep === 'trip') {
        await tq(`UPDATE unbooked_case SET choose_one = false, chosen_at = now(), chosen_by = $2 WHERE id = $1`, [c.id, who]);
        await event(tq, c.id, who, 'kept_trip', { from: c.status, to: c.status, note: why, detail: { platform: c.booking_platform, booking: c.booking_id } });
        return 'The booking is another trip. The money of this one counts again.';
      }
      if (b.keep !== 'booking') no('Choose the recovered trip or the booking.');
      const m = moneyOf(c.agreed_aed, await moneyRows(tq, c.id));
      if (m.received || m.written_off) clash(`${aed(m.received || m.written_off)} is recorded on this case. Undo that entry first, then choose the booking: the fare must not be in our figures twice.`);
      await tq(`UPDATE unbooked_case SET status = 'explained', choose_one = false, agreed_aed = NULL, agreed_way = NULL, chosen_at = now(), chosen_by = $2, decided_at = now(), decided_by = $2 WHERE id = $1`, [c.id, who]);
      await event(tq, c.id, who, 'kept_booking', { from: c.status, to: 'explained', note: why, detail: { agreed: Number(c.agreed_aed), platform: c.booking_platform, booking: c.booking_id } });
      return 'Closed. The booking’s fare is already in our figures, and nothing is added for this trip.';
    },
  };
  /* The same words, the same phone and the same hours as the app's own text
     (src/driver_sms.js). It is only queued here: the worker sends it, and reads
     the switch and the journey again before it does. Reached only when the rule
     ask_by_text is on, and it is off until somebody turns it on. */
  const queueText = async (tq, c) => {
    const e = c.evidence || {};
    const from = readablePlace(e.start?.area); const to = readablePlace(e.end?.area);
    if (!from || !to) clash('The places of this trip have no name a driver could read, so it cannot be asked by text. Ask him yourself.');
    const ph = phoneFor(await loadPhoneBook(tq), String(c.person_id));
    if (!ph.phone) clash('There is no phone number we may text for this driver. Ask him yourself.');
    const now = new Date(); const h = (now.getUTCHours() + 4) % 24;
    const [r] = await tq(
      `INSERT INTO sms_outbox (kind, dedupe_key, person_id, fleet_id, destination, message_text, status, not_before, plate, trip_start, trip_end, business_day, detail)
       VALUES ('trip_register', $1, $2, $3, $4, $5, 'queued', $6, $7, $8, $9, ($8::timestamptz AT TIME ZONE 'Asia/Dubai')::date, $10::jsonb)
       ON CONFLICT (dedupe_key) DO NOTHING RETURNING id`,
      [`case:${c.id}:${dubaiIso()}`, c.person_id, c.fleet_id, ph.phone, tripText(from, to, Math.round(Number(e.km || 0)), dubaiIso(new Date(c.started_at))),
        h >= 23 || h < 7 ? next7am(now).toISOString() : null, c.plate, c.started_at, c.ended_at, JSON.stringify({ case_id: Number(c.id), km: e.km })]);
    if (!r) clash('He was already texted about this trip today.');
    return Number(r.id);
  };

  app.post('/api/unbooked/case/step', write(async (tq, b, who, fleet) => {
    const step = Object.hasOwn(STEPS, b.step) ? STEPS[b.step] : null;
    if (!step) no('That is not a step this page knows.');
    const c = await hold(tq, b.case_id, fleet);
    const rules = await loadRules(tq);
    const out = await step(tq, c, b, who, rules);
    const [r] = await tq(`SELECT status, blocked FROM unbooked_case WHERE id = $1`, [c.id]);
    return { case_id: Number(c.id), status: r.status, blocked: r.blocked, ...(typeof out === 'string' ? { say: out } : out) };
  }));

  /* ── the money ───────────────────────────────────────────────────────── */
  const monthOf = async (tq, day) => {
    const from = `${day.slice(0, 7)}-01`;
    return (await recoveredReceived(tq, { from, to: monthEnd(from) })).amount || 0;
  };
  const intoLedger = async (tq, req, { c, type, amount, day, way, note, sha, by, reverses = null }) => {
    const [d] = await tq(`SELECT full_name FROM driver WHERE id = $1`, [c.person_id]);
    const [t] = await tq(`SELECT code, direction, book FROM ledger_type WHERE code = $1`, [type]);
    const [l] = await tq(
      `INSERT INTO driver_ledger (person_id, person_name, resolved_from, type_code, direction, book, amount, settles_via, effective_on, entered_by, entered_ip, note, source_ref, reverses_id, receipt_sha)
       VALUES ($1,$2,$3,$4,$5::int,$6,$7::numeric * $5::int,$8,$9::date,$10,$11,$12,$13,$14,$15) RETURNING id`,
      [c.person_id, d?.full_name || c.person_name, `human:${c.decided_by}`, t.code, t.direction, t.book, amount,
        WAYS.find((w) => w.code === way)?.settles || 'none', day, by, req.ip || null, note, `case:${c.id}`, reverses, sha]);
    await tq(`INSERT INTO driver_ledger_audit (actor, ip, action, outcome, entry_id, person_id, payload) VALUES ($1,$2,'insert','accepted',$3,$4,$5::jsonb)`,
      [by, req.ip || null, l.id, c.person_id, JSON.stringify({ type, amount: Number(amount), effective_on: day, case_id: Number(c.id) })]);
    return Number(l.id);
  };

  app.post('/api/unbooked/money', write(async (tq, b, who, fleet, req) => {
    const c = await hold(tq, b.case_id, fleet);
    const rules = await loadRules(tq);
    const kind = b.kind === 'written_off' ? 'written_off' : 'received';
    if (c.choose_one) clash('A booking was found for this trip. Choose the trip or the booking first: its fare must not be in our figures twice.');
    if (c.status !== 'confirmed') clash('No amount is agreed for this trip, so no money can be recorded on it.');
    if (kind === 'received') await notBooked(tq, c);
    const amount = money(b.amount);
    const before = await moneyRows(tq, c.id);
    const m = moneyOf(c.agreed_aed, before);
    if (cents(amount) > cents(m.still)) clash(m.still > 0 ? `Only ${aed(m.still)} is still to come on this trip.` : 'Nothing more is to come on this trip.');
    const day = kind === 'received' ? dayOf(b.received_on, 'The day it was received') : dubaiIso();
    if (day > dubaiIso()) no('The day cannot be in the future.');
    if (day < dubaiIso(new Date(c.started_at))) no(`The trip was on ${said(dubaiIso(new Date(c.started_at)))}: money for it cannot have come before that.`);
    const shut = await monthClosed(tq, day);
    if (shut) clash(`${monthSaid(day)} is closed, so nothing can be added to it. Use the day the money was counted, in a month that is open, or ask the Owner to open ${monthSaid(day)} again.`);
    let way = null; let sha = null; let bank = null;
    let note = text(b.note, 'The note');
    if (kind === 'written_off') {
      note = reason(b.note, 'Say why this money will not come.');
      if (c.decided_by === who) clash('You agreed the amount, so somebody else must write it off.');
    } else {
      way = WAY_LABEL[b.way] ? b.way : no('Choose how the money came.');
      if (Number(amount) > rules.second_person_aed && c.decided_by === who) {
        clash(`You agreed this amount. Above ${aed(rules.second_person_aed)}, somebody else must record the money.`);
      }
      const proof = WAYS.find((w) => w.code === way).proof;
      if (proof === 'photo') {
        sha = String(b.proof_sha || '').trim();
        if (!/^[0-9a-f]{64}$/.test(sha)) no('Add a photo of the receipt.');
        if (!(await tq(`SELECT 1 FROM driver_ledger_receipt WHERE sha256 = $1`, [sha])).length) no('The photo did not arrive. Add it again.');
      }
      if (proof === 'bank') { bank = text(b.bank_ref, 'The bank reference', 120); if (!bank) no('Enter the bank or card reference, so the money can be found on the statement.'); }
      if (way === 'from_pay' && b.he_agreed !== true) no('Money comes out of his pay only when he has agreed to it. Tick that he has.');
      const undone = new Set(before.filter((x) => x.reverses_id != null).map((x) => String(x.reverses_id)));
      const same = before.find((x) => x.kind === 'received' && x.reverses_id == null && !undone.has(String(x.id)) && cents(x.amount) === cents(amount) && dubaiIso(new Date(x.received_on)) === day && x.way === way);
      if (same && b.again !== true) clash(`${aed(amount)} was already recorded for this trip on that day. If it is a second payment, say so and save again.`, { duplicate: true });
    }
    const receiptNo = text(b.receipt_no, 'The receipt number', 60);
    const month = kind === 'received' ? { month: day.slice(0, 7), before: await monthOf(tq, day) } : null;
    const ledger = kind === 'received' ? await intoLedger(tq, req, { c, type: 'unbooked_fare', amount, day, way, sha, by: who,
      note: `Recovered trip of ${said(dubaiIso(new Date(c.started_at)))}, car ${c.plate}. ${WAY_LABEL[way]}.${note ? ` ${note}` : ''}` }) : null;
    const [row] = await tq(
      `INSERT INTO unbooked_money (case_id, kind, amount, way, received_on, receipt_no, proof_sha, bank_ref, note, ledger_id, by_whom)
       VALUES ($1,$2,$3::numeric,$4,$5::date,$6,$7,$8,$9,$10,$11) RETURNING id`,
      [c.id, kind, amount, way, day, receiptNo, sha, bank, note, ledger, who]);
    await event(tq, c.id, who, kind, { from: c.status, to: c.status, note, detail: { amount: Number(amount), way, day, money_id: Number(row.id) } });
    const after = moneyOf(c.agreed_aed, await moneyRows(tq, c.id));
    return {
      id: b.dry_run === false ? Number(row.id) : null, case_id: Number(c.id), kind, amount: Number(amount), received_on: day, ...after,
      effect: kind === 'received' ? { month: month.month, recovered_before: month.before, recovered_after: await monthOf(tq, day),
        /* The operator's formula adds a recovered trip to the base of the
           driver's share, whether or not he was found first (share_found).
           The share itself is worked out by the pay page. */
        share_base_added: rules.share_found === 'on' ? Number(amount) : 0, share_rule: rules.share_found, cash_in_hand: 'no_change' } : null,
      say: kind === 'received'
        ? `${aed(amount)} received. ${after.still > 0 ? `${aed(after.still)} is still to come.` : 'Nothing more is to come on this trip.'}`
        : `${aed(amount)} written off. ${after.still > 0 ? `${aed(after.still)} is still to come.` : 'Nothing more is to come on this trip.'}`,
    };
  }, { dryDefault: true }));

  app.post('/api/unbooked/money/undo', write(async (tq, b, who, fleet, req) => {
    const [r] = await tq(`SELECT m.*, m.received_on::text AS day FROM unbooked_money m WHERE m.id = $1::bigint`, [rowId(b.money_id, 'That entry')]);
    if (!r) missing('There is no such entry.');
    const c = await hold(tq, r.case_id, fleet);
    if (r.reverses_id != null) clash('That line is itself an undo. Record the money again instead.');
    if ((await tq(`SELECT 1 FROM unbooked_money WHERE reverses_id = $1`, [r.id])).length) clash('That entry is already undone.');
    const why = reason(b.note, 'Say what was wrong with it.');
    /* The undo carries the entry's own day, so the month is right at every
       date; a closed month is left as it was and the undo is dated today. */
    const day = (await monthClosed(tq, r.day)) ? dubaiIso() : r.day;
    if (day !== r.day && await monthClosed(tq, day)) clash(`${monthSaid(day)} is closed too. Ask the Owner to open it.`);
    const amount = String(r.amount);
    const ledger = r.ledger_id == null ? null : await intoLedger(tq, req, { c, type: 'unbooked_fare_undo', amount, day, way: null, sha: null, by: who, reverses: r.ledger_id, note: `Undoes entry ${r.ledger_id}: ${why}` });
    const [u] = await tq(
      `INSERT INTO unbooked_money (case_id, kind, amount, way, received_on, note, ledger_id, reverses_id, by_whom)
       VALUES ($1,$2,-$3::numeric,$4,$5::date,$6,$7,$8,$9) RETURNING id`, [c.id, r.kind, amount, r.way, day, why, ledger, r.id, who]);
    await event(tq, c.id, who, 'undone', { from: c.status, to: c.status, note: why, detail: { amount: Number(r.amount), kind: r.kind, money_id: Number(r.id) } });
    return { id: b.dry_run === false ? Number(u.id) : null, case_id: Number(c.id), day, ...moneyOf(c.agreed_aed, await moneyRows(tq, c.id)),
      say: `${aed(r.amount)} is undone. Both lines stay on the case.` };
  }, { dryDefault: true }));

  /* ── the month ───────────────────────────────────────────────────────── */
  app.get('/api/unbooked/month', read(async (req) => {
    const today = dubaiIso();
    const m = String(req.query.month || '').trim() || today.slice(0, 7);
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(m)) no('Choose a month.');
    const from = `${m}-01`; const last = monthEnd(from); const to = last > today ? (from > today ? last : today) : last;
    const fleet = fleetOf(req);
    const rules = await loadRules(q, to);
    const [score, look, open] = await Promise.all([
      monthScore(q, { from, to, fleet, rules }), lookFirst(q, { to, fleet, rules }),
      q(`SELECT count(*)::int AS n FROM unbooked_case c WHERE c.status IN ('found','reviewed','asked','answered') AND ($1::text IS NULL OR c.fleet_id = $1)`, [fleet]),
    ]);
    return { month: m, ...score, look_first: look, open_now: open[0].n, start_day: rules.start_day, before_start: to < rules.start_day, rules };
  }));

  /* ── known places and rules ──────────────────────────────────────────── */
  app.get('/api/unbooked/setup', read(async () => {
    const [places, rows] = await Promise.all([
      q(`SELECT * FROM (${KNOWN_PLACES_SQL}) p ORDER BY kind, name`),
      q(`SELECT id, code, value, from_day::text AS from_day, set_by, set_at, note FROM unbooked_rule ORDER BY id DESC`)]);
    const today = dubaiIso(); const now = rulesOn(rows, today);
    return {
      places,
      rules: RULES.map((r) => ({ code: r.code, value: now[r.code], assumed: !rows.some((x) => x.code === r.code && x.from_day <= today),
        history: rows.filter((x) => x.code === r.code).map(({ id, code, ...x }) => x) })),
    };
  }));
  app.post('/api/unbooked/place', write(async (tq, b, who) => {
    if (b.remove != null) {
      const id = /^p([1-9]\d{0,17})$/.exec(String(b.remove))?.[1];
      if (!id) no('A garage’s pin is kept on the Garage page. Change it there.');
      const [r] = await tq(`UPDATE known_place SET retired_at = now(), retired_by = $2 WHERE id = $1::bigint AND retired_at IS NULL RETURNING name`, [id, who]);
      if (!r) missing('That place is not in the list any more.');
      return { say: `${r.name} no longer counts as a known place.` };
    }
    const name = text(b.name, 'The name', 80); if (!name) no('Give the place a name.');
    if (!PLACE_LABEL[b.kind]) no('Choose what kind of place it is.');
    const at = (v, lim, what) => { const x = Number(String(v ?? '').trim()); if (blank(v) || !Number.isFinite(x) || Math.abs(x) > lim) no(`${what} must be a number, as the map shows it.`); return x; };
    const lat = at(b.lat, 90, 'The latitude'); const lng = at(b.lng, 180, 'The longitude');
    /* A pin outside the Emirates is a typing mistake, and would never match. */
    if (lat < 22 || lat > 27 || lng < 51 || lng > 57) no('That pin is not in the Emirates. Check the two numbers and their order.');
    const radius = blank(b.radius_m) ? 200 : Number(b.radius_m);
    if (!Number.isInteger(radius) || radius < 30 || radius > 3000) no('The distance around the pin must be 30 to 3,000 meters.');
    const [r] = await tq(`INSERT INTO known_place (kind, name, lat, lng, radius_m, added_by) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`, [b.kind, name, lat, lng, radius, who]);
    return { id: b.dry_run === true ? null : `p${r.id}`, say: `${name} is a known place now. A trip that starts or ends there is counted and nobody is asked.` };
  }));
  app.post('/api/unbooked/rule', write(async (tq, b, who) => {
    const v = checkRule(b.code, b.value);
    if (v.error) no(v.error);
    const from = blank(b.from_day) ? dubaiIso() : dayOf(b.from_day, 'The day it starts');
    if (from < dubaiIso()) no('A rule cannot start in the past: what was decided under the old one stays.');
    await tq(`INSERT INTO unbooked_rule (code, value, from_day, set_by, note) VALUES ($1,$2,$3::date,$4,$5)`, [b.code, v.value, from, who, reason(b.note, 'Say why the rule changes.')]);
    return { say: `Saved. “${RULE[b.code].label}” is ${v.value}${RULE[b.code].unit ? ` ${RULE[b.code].unit}` : ''} from ${said(from)}.` };
  }));
  /* The sensor on a stopped car has been checked. */
  app.post('/api/unbooked/sensor', write(async (tq, b, who, fleet) => {
    const plate = normPlate(String(b.plate || ''));
    const why = reason(b.note, 'Say what was found.');
    const [r] = await tq(`UPDATE unbooked_sensor_hold h SET cleared_at = now(), cleared_by = $2, cleared_why = $3 WHERE h.plate = $1 AND h.cleared_at IS NULL
        AND ($4::text IS NULL OR EXISTS (SELECT 1 FROM vehicle v WHERE v.plate = h.plate AND v.fleet_id = $4)) RETURNING plate`, [plate, who, why, fleet]);
    if (!r) missing('That car is not stopped.');
    return { say: `${r.plate} opens cases again.` };
  }));
}
