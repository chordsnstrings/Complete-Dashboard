/* PEOPLE: A RENEWED PAPER, LEAVE THAT IS ASKED FOR, A NOTE, THE OFFICE.
   ─────────────────────────────────────────────────────────────────────────
   RUN (docs/RUN-PLAN.md), findings P9, P12, P13, P14 and P24 of 2026-12-28,
   found by trying the HR officer's, the manager's and the supervisor's day on a
   practice copy. Four things had no place in the app and were kept on paper:

     a renewed paper   GET  /api/hr/papers        every date typed here, or the
                                                  five papers of one driver
                       POST /api/hr/paper         the new last day, or take back
     leave asked for   GET  /api/pay/leave/requests
                       POST /api/pay/leave/request | answer | take-back | limit
     a note            GET  /api/driver-notes, /api/driver-notes/picture/:sha
                       POST /api/driver-notes
     the office        GET  /api/hr/staff
                       POST /api/hr/staff, /api/hr/staff/leave

   Which of two dates of a paper counts is api/papers_of_people.js; what a day
   away needs before it is written is api/leave_book.js. Tables: schema_v182.

   LEAVE WAITS BEHIND THE PAY GATE like the Leave page itself (api/pay_gate.js):
   while signing in is optional it answers the reason and nothing else. Papers,
   notes and the list of office people work for a visitor who chooses his name,
   as every other form does.

   A DOCUMENT NUMBER IS KEPT AND NOT SHOWN: these addresses say whether one is
   on file. The driver page alone prints a licence and an Emirates ID number
   (api/hr_roster.js hrForProfile). */
import { payForms, personOf, audit, no, clash, missing, blank, text, reason, day, id, LONG_NUMBER } from './pay_form.js';
import { payGate } from './pay_gate.js';
import { rosterView } from './hr_roster.js';
import { typedPapers, typedOnly, PAPER, PAPER_KINDS } from './papers_of_people.js';
import { LEAVE, LEAVE_KINDS, ASKED_KINDS, awayLimit, leaveLeft, leaveChecks, freeDays, spanProblem, recordAbsence, undoAbsence } from './leave_book.js';
import { between } from '../src/pay/service.js';
import { dubaiIso } from '../src/util.js';
import { refuseOwn } from './access/actor.js';

const D = (c) => `to_char(${c}, 'YYYY-MM-DD')`;
const ON = (c) => `to_char(${c} AT TIME ZONE 'Asia/Dubai', 'YYYY-MM-DD')`;
const EXT = (c) => `(SELECT min(pid.external_id) FROM driver_platform_id pid WHERE pid.driver_id = ${c} AND pid.detached_at IS NULL)`;
const cap1 = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const low = (s) => (/^(Emirates|RTA)/.test(s) ? s : s.charAt(0).toLowerCase() + s.slice(1));
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

export const NOTE_KINDS = Object.freeze([['talk', 'A talk'], ['written_warning', 'Written warning'], ['final_warning', 'Final warning'], ['praise', 'Praise']]);
const NOTE = Object.fromEntries(NOTE_KINDS);
export const NOTE_CAUSES = Object.freeze([['unauthorized_trip', 'Unauthorized trip'], ['accident', 'Accident'], ['fine', 'Traffic fine'], ['complaint', 'Complaint']]);
const CAUSE = Object.fromEntries(NOTE_CAUSES);
/* A state a request is in, once, for the list and for the driver's own page. */
export const requestState = (r) => (r.taken_by ? 'taken_back' : !r.answer ? 'waiting' : r.answer === 'refused' ? 'refused' : r.undone_by ? 'undone' : 'approved');
/* The office people as they stand: the last line of each. */
export const STAFF_NOW = `SELECT s.id::int AS id, l.name, l.job, ${D('l.joined_on')} AS joined, ${D('l.last_day')} AS last_day, l.phone, l.leave_left::float AS leave_left, ${D('l.leave_left_on')} AS leave_left_on,
    l.why, l.entered_by, ${ON('l.entered_at')} AS entered_on FROM office_staff s JOIN LATERAL (SELECT * FROM office_staff_line x WHERE x.staff_id = s.id ORDER BY x.id DESC LIMIT 1) l ON true`;

/* A worker's number or an Emirates ID in a sentence would be shown to everybody
   who can open the page. */
const plainText = (s) => { if (s && LONG_NUMBER.test(s)) no('Leave long numbers out of the text. Say where the paper is kept.'); return s; };

/** A picture that arrived through the door of a person, kept at least until
    `until` (the store's own rule is twelve months). */
async function pictureOf(tq, sha, { dry, until = null }) {
  if (blank(sha)) return null;
  const s = String(sha).trim();
  const [row] = await tq(`SELECT 1 AS yes FROM driver_ledger_receipt WHERE sha256 = $1`, [s]); if (!row) no('The picture did not arrive. Add it again.');
  if (!dry && until) await tq(`UPDATE driver_ledger_receipt SET expires_on = greatest(expires_on, $2::date) WHERE sha256 = $1`, [s, until]);
  return s;
}
const staffOf = async (tq, v) => { const [s] = await tq(`${STAFF_NOW} WHERE s.id = $1::bigint`, [id(v, 'That person')]); if (!s) missing('That person is not on the list of office staff.'); return s; };

/* Whose paper it is: a driver by his record, a driver HR lists and no platform
   knows by HR's number, or somebody of the office. `docs` are his papers as
   they count today. */
async function subjectOf(tq, b) {
  if (!blank(b.staff_id)) { const s = await staffOf(tq, b.staff_id); return { name: s.name, staff: s.id, docs: [typedOnly((await typedPapers(tq)).of({ staff: s.id }), dubaiIso())] }; }
  const view = await rosterView(tq);
  if (!blank(b.employee_id)) {
    const p = view.people.find((x) => x.fleet_id === String(b.fleet_id || '') && String(x.employee_id) === String(b.employee_id));
    if (!p) missing('Nobody on HR\u2019s list has that employee number.');
    return { name: p.name || `employee ${p.employee_id}`, person: p.person_id, employee: { fleet_id: p.fleet_id, employee_id: p.employee_id }, docs: [p.documents], hr: view.latest?.export_date };
  }
  const d = await personOf(tq, b.person_id); const all = view.people.filter((p) => p.person_ids.includes(d.id)); const on = all.filter((p) => p.on_list); const his = on.length ? on : all;
  return { name: d.name, person: d.id, employee: his.length === 1 ? { fleet_id: his[0].fleet_id, employee_id: his[0].employee_id } : null, hr: view.latest?.export_date,
    docs: his.length ? his.map((p) => p.documents) : [typedOnly((await typedPapers(tq)).of({ persons: [d.id] }), dubaiIso())] };
}
/* The one of two records that ends first is the one that has to be renewed. */
const soonest = (docs, kind) => docs.map((d) => d[kind]).filter(Boolean).sort((a, b) => (a.days_left ?? -1e9) - (b.days_left ?? -1e9))[0] || null;

export function hrRoutes(app, { q, wrap, tx }) {
  const { read, gated, write } = payForms({ q, wrap, tx });
  const today = () => dubaiIso();

  /* ── a renewed paper ─────────────────────────────────────────────────── */
  app.get('/api/hr/papers', read(async (req) => {
    const one = blank(req.query.person) ? null : Number(id(req.query.person, 'That driver'));
    const view = await rosterView(q);
    const rows = await q(`SELECT p.id::int AS id, p.person_id::int AS person_id, p.fleet_id, p.employee_id, p.staff_id::int AS staff_id, coalesce(d.full_name, (SELECT x.name FROM office_staff_line x WHERE x.staff_id = p.staff_id ORDER BY x.id DESC LIMIT 1)) AS name, ${EXT('p.person_id')} AS ext_id,
          p.kind, ${D('p.expires')} AS expires, p.number IS NOT NULL AS number_on_file, p.receipt_sha, p.no_proof_why, p.entered_by, ${ON('p.entered_at')} AS entered_on, p.undone_by, p.undone_why
        FROM person_paper p LEFT JOIN driver d ON d.id = p.person_id ${one == null ? '' : 'WHERE p.person_id = $1'} ORDER BY p.undone_at IS NOT NULL, p.id DESC LIMIT 400`, one == null ? [] : [one]);
    const hrOf = (r) => view.people.find((p) => (r.employee_id != null && p.fleet_id === r.fleet_id && String(p.employee_id) === String(r.employee_id)) || (r.person_id != null && p.person_ids.includes(r.person_id)));
    const out = rows.map((r) => { const h = r.staff_id == null ? hrOf(r) : null; const doc = h?.documents[r.kind]; const counts = !r.undone_by && (!doc || doc.typed?.id === r.id);
      return { ...r, name: r.name || h?.name || (r.employee_id ? `employee ${r.employee_id}` : 'no name'), label: PAPER[r.kind], counts, hr_expires: doc ? (doc.source === 'typed' ? doc.hr_expires : doc.expires) : null, hr_disagrees: Boolean(counts && doc?.hr_disagrees) }; });
    const base = { today: today(), kinds: PAPER_KINDS.map(([code, label]) => ({ code, label })), hr_export: view.latest?.export_date || null, rows: out };
    if (one == null) return base;
    const his = view.people.filter((p) => p.person_ids.includes(one)); const listed = his.filter((p) => p.on_list); const from = listed.length ? listed : his;
    const docs = from.length ? from.map((p) => p.documents) : [typedOnly((await typedPapers(q)).of({ persons: [one] }), today())];
    return { ...base, on_hr_list: listed.length > 0, documents: Object.fromEntries(PAPER_KINDS.map(([k]) => [k, soonest(docs, k)])) };
  }));
  app.post('/api/hr/paper', write(async (tq, b, by, { dry, ip }) => {
    if (!blank(b.undo)) {
      const [r] = await tq(`SELECT id, person_id, kind, ${D('expires')} AS expires, undone_by FROM person_paper WHERE id = $1::bigint FOR UPDATE`, [id(b.undo, 'That line')]);
      if (!r) missing('There is no such line.'); if (r.undone_by) clash('That was already taken back.');
      const why = plainText(reason(b.why, 'Say why it is taken back.'));
      await tq(`UPDATE person_paper SET undone_by = $2, undone_at = now(), undone_why = $3 WHERE id = $1`, [r.id, by, why]);
      await audit(tq, { by, ip, action: 'person_paper', person: r.person_id == null ? null : Number(r.person_id), why, payload: { undone: Number(r.id) } });
      return { id: Number(r.id), sentence: `The ${low(PAPER[r.kind])} date of ${r.expires} is taken back. The date before it counts again.` };
    }
    if (!Object.hasOwn(PAPER, b.kind)) no('Choose which paper it is.');
    const s = await subjectOf(tq, b); const label = low(PAPER[b.kind]); const expires = day(b.expires, 'The new last day'); const now = today();
    if (expires < now) no('That day has passed. A renewed paper has a last day still to come.');
    if (Date.parse(expires) - Date.parse(now) > 15 * 366 * 864e5) no('That is more than fifteen years from now. Check the year.');
    await tq(`SELECT pg_advisory_xact_lock(hashtext($1))`, [`paper:${s.staff ?? ''}:${s.person ?? ''}:${s.person == null ? s.employee?.employee_id ?? '' : ''}:${b.kind}`]);
    const was = soonest(s.docs, b.kind);
    if (was?.expires && expires <= was.expires) no(`${s.name} already has a ${label} valid until ${was.expires}. A renewed one has a later last day. If the date on file is wrong, ${was.source === 'typed' ? 'take that line back first' : 'HR corrects it in its own list'}.`);
    const number = b.kind === 'visa' ? null : text(b.number, 'The number', 40);
    if (b.kind === 'visa' && !blank(b.number)) no('The number of a visa is not kept here. Leave it out.');
    if (number && !/^[A-Za-z0-9 /-]{3,40}$/.test(number)) no('A number on a paper has letters, digits, a dash or a slash.');
    const checks = [];
    let kept = number;
    if (number && b.kind === 'emirates_id') { kept = number.replace(/\D/g, ''); checks.push(/^784\d{12}$/.test(kept) ? { ok: true, text: 'The Emirates ID number has 15 digits and starts with 784.' } : { ok: false, text: 'An Emirates ID number has 15 digits and starts with 784. This one does not. Check it.' }); }
    const none = text(b.no_proof_why, 'The reason there is no picture', 300);
    if (blank(b.receipt_sha) && (!none || none.length < 3)) no('Add a picture of the new paper, or say why there is none.');
    const sha = await pictureOf(tq, b.receipt_sha, { dry, until: expires });
    const [row] = await tq(`INSERT INTO person_paper (person_id, fleet_id, employee_id, staff_id, kind, expires, number, receipt_sha, no_proof_why, entered_by) VALUES ($1, $2, $3, $4, $5, $6::date, $7, $8, $9, $10) RETURNING id`,
      [s.person ?? null, s.employee?.fleet_id ?? null, s.employee?.employee_id ?? null, s.staff ?? null, b.kind, expires, kept, sha, sha ? null : none, by]);
    await audit(tq, { by, ip, action: 'person_paper', person: s.person ?? null, why: `${cap1(label)} until ${expires}`, payload: { id: Number(row.id), kind: b.kind, expires, ...(s.staff ? { staff: s.staff } : {}) } });
    checks.unshift({ ok: true, text: was?.expires ? `The date on file until now is ${was.expires}${was.source === 'typed' ? ', typed here' : ', from HR\u2019s list'}.` : 'No date of this paper was on file until now.' });
    if (s.staff == null) checks.push({ ok: true, text: s.hr ? 'HR\u2019s next list cannot put an older date back. If it still has one, the page says so.' : 'No HR list has been loaded yet, so this is the only date.' });
    return { id: dry ? null : Number(row.id), checks, sentence: `${s.name}: ${label} valid until ${expires}. ${s.staff == null ? 'It counts at once, on Papers due, on HR documents and on the driver\u2019s own page.' : 'It counts at once on Office staff.'}` };
  }));

  /* ── leave that is asked for ─────────────────────────────────────────── */
  const REQ = `SELECT r.id::int AS id, r.person_id::int AS person_id, r.staff_id::int AS staff_id, coalesce(d.full_name, (SELECT x.name FROM office_staff_line x WHERE x.staff_id = r.staff_id ORDER BY x.id DESC LIMIT 1)) AS name, ${EXT('r.person_id')} AS ext_id, r.kind,
      ${D('r.from_day')} AS from_day, ${D('r.to_day')} AS to_day, r.to_day - r.from_day + 1 AS days, r.note, r.asked_from, r.asked_by, ${ON('r.asked_at')} AS asked_on, r.answer, r.answered_by, ${ON('r.answered_at')} AS answered_on, r.answer_why, r.absence_id, r.staff_absence_id,
      r.taken_by, ${ON('r.taken_at')} AS taken_on, r.taken_why, coalesce(a.undone_by, sa.undone_by) AS undone_by, coalesce(a.undone_why, sa.undone_why) AS undone_why
    FROM leave_request r LEFT JOIN driver d ON d.id = r.person_id LEFT JOIN person_absence a ON a.id = r.absence_id LEFT JOIN staff_absence sa ON sa.id = r.staff_absence_id`;
  app.get('/api/pay/leave/requests', gated(async () => {
    const rows = (await q(`${REQ} ORDER BY (r.answer IS NULL AND r.taken_at IS NULL) DESC, CASE WHEN r.answer IS NULL AND r.taken_at IS NULL THEN r.from_day END, r.id DESC LIMIT 300`)).map((r) => ({ ...r, days: Number(r.days), label: LEAVE[r.kind], state: requestState(r) }));
    const staff = await q(`SELECT id, name FROM (${STAFF_NOW}) n WHERE last_day IS NULL OR last_day::date >= $1::date ORDER BY name`, [today()]);
    return { today: today(), kinds: ASKED_KINDS.map((code) => ({ code, label: LEAVE[code] })), limit: await awayLimit(q), staff, waiting: rows.filter((r) => r.state === 'waiting').length, rows };
  }));
  const who = async (tq, b) => (blank(b.staff_id) ? personOf(tq, b.person_id).then((p) => ({ person: p.id, name: p.name })) : staffOf(tq, b.staff_id).then((s) => ({ staff: s.id, name: s.name })));
  const waitingOver = async (tq, { person = null, staff = null, name, from, to }) => { const [w] = await tq(`SELECT ${D('from_day')} AS f, ${D('to_day')} AS t FROM leave_request WHERE ${staff == null ? 'person_id' : 'staff_id'} = $1 AND answer IS NULL AND taken_at IS NULL AND from_day <= $3::date AND to_day >= $2::date LIMIT 1`, [staff ?? person, from, to]);
    if (w) clash(`${name} already asked for ${w.f} to ${w.t}, and nobody has answered. Answer that one first.`); };
  app.post('/api/pay/leave/request', write(async (tq, b, by, { dry, ip }) => {
    const s = await who(tq, b); if (!ASKED_KINDS.includes(b.kind)) no(b.kind === 'sick' || b.kind === 'absent' ? 'A sick day and an absence are not asked for. Record them on Who is away.' : 'Choose the kind of leave.');
    const from = day(b.from_day, 'The first day'); const to = day(b.to_day, 'The last day'); const note = plainText(text(b.note, 'The note', 300)); spanProblem({ kind: b.kind, from, to, note, today: today() });
    await freeDays(tq, { person: s.person, staff: s.staff, name: s.name, from, to }); await waitingOver(tq, { ...s, from, to });
    const checks = await leaveChecks(tq, { person: s.person ?? null, staff: s.staff ?? null, kind: b.kind, from, to }); const n = between(from, to);
    const [row] = await tq(`INSERT INTO leave_request (person_id, staff_id, kind, from_day, to_day, note, asked_from, asked_by) VALUES ($1, $2, $3, $4::date, $5::date, $6, 'office', $7) RETURNING id`, [s.person ?? null, s.staff ?? null, b.kind, from, to, note, by]);
    await audit(tq, { by, ip, action: 'leave_request', person: s.person ?? null, why: note || LEAVE[b.kind], payload: { id: Number(row.id), kind: b.kind, from, to } });
    return { id: dry ? null : Number(row.id), days: n, checks, sentence: `${s.name} asks for ${low(LEAVE[b.kind])}, ${from} to ${to}, ${plural(n, 'day')}. Nothing changes until a second person approves it.` };
  }, { gate: true }));
  const requestOf = async (tq, v) => { const [r] = await tq(`${REQ} WHERE r.id = $1::bigint FOR UPDATE OF r`, [id(v, 'That request')]); if (!r) missing('There is no such request.'); return { ...r, state: requestState(r) }; };
  app.post('/api/pay/leave/answer', write(async (tq, b, by, { ip }) => {
    const r = await requestOf(tq, b.id); const span = `${r.from_day} to ${r.to_day}`;
    if (r.state === 'taken_back') clash('That request was taken back.'); if (r.answer) clash(`${cap1(r.answered_by)} answered that already.`);
    if (!['approve', 'refuse'].includes(b.answer)) no('Say whether you approve it or not.');
    const why = plainText(text(b.why, 'The reason', 300));
    if (b.answer === 'refuse') {
      if (!why || why.length < 3) no('Say why it is refused. The person who asked reads it.');
      await tq(`UPDATE leave_request SET answer = 'refused', answered_by = $2, answered_at = now(), answer_why = $3 WHERE id = $1`, [r.id, by, why]);
      await audit(tq, { by, ip, action: 'leave_request', person: r.person_id, why, payload: { id: r.id, answer: 'refused' } });
      return { id: r.id, checks: [], sentence: `Refused: ${low(LEAVE[r.kind])} of ${r.name}, ${span}. Nothing changes in the pay.` };
    }
    refuseOwn(no, by, r.asked_by, 'A second person must approve it: you asked for it yourself.');
    const said = await leaveChecks(tq, { person: r.person_id, staff: r.staff_id, kind: r.kind, from: r.from_day, to: r.to_day });
    if (r.from_day < today()) said.unshift({ ok: false, text: 'The first day has passed already.' });
    const line = await recordAbsence(tq, { person: r.person_id, staff: r.staff_id, name: r.name, kind: r.kind, from: r.from_day, to: r.to_day, note: r.note, by, ip });
    await tq(`UPDATE leave_request SET answer = 'approved', answered_by = $2, answered_at = now(), answer_why = $3, ${r.staff_id == null ? 'absence_id' : 'staff_absence_id'} = $4 WHERE id = $1`, [r.id, by, why, line.id]);
    await audit(tq, { by, ip, action: 'leave_request', person: r.person_id, why: why || LEAVE[r.kind], payload: { id: r.id, answer: 'approved', line: line.id } });
    return { id: r.id, checks: [...said, ...line.checks], sentence: `Approved: ${low(LEAVE[r.kind])} of ${r.name}, ${span}, ${plural(line.days, 'day')}. ${r.staff_id == null ? 'It is on Who is away now, and the pay of the month counts it.' : 'It is on Office staff now.'}` };
  }, { gate: true }));
  app.post('/api/pay/leave/take-back', write(async (tq, b, by, { ip }) => {
    const r = await requestOf(tq, b.id); if (r.state === 'taken_back') clash('That was taken back already.'); if (r.state === 'refused') clash('That was refused already, so there is nothing to take back.'); if (r.state === 'undone') clash('The days were undone already on Who is away.');
    const why = plainText(reason(b.why, 'Say why it is taken back.'));
    await tq(`UPDATE leave_request SET taken_by = $2, taken_at = now(), taken_why = $3 WHERE id = $1`, [r.id, by, why]);
    if (r.state === 'approved') await undoAbsence(tq, { row: r.absence_id ?? r.staff_absence_id, staff: r.staff_id != null, person: r.person_id, by, ip, why });
    await audit(tq, { by, ip, action: 'leave_request', person: r.person_id, why, payload: { id: r.id, taken_back: true } });
    return { id: r.id, sentence: `Taken back: ${low(LEAVE[r.kind])} of ${r.name}, ${r.from_day} to ${r.to_day}. ${r.state === 'approved' ? 'The days count as working days again.' : 'It had no answer yet.'}` };
  }, { gate: true }));
  app.post('/api/pay/leave/limit', write(async (tq, b, by, { ip }) => {
    const s = String(b.most ?? '').trim(); if (!/^\d{1,3}$/.test(s) || Number(s) > 500) no('Type a number of drivers, like 5.'); const now = await awayLimit(tq);
    if (now.set_by && now.most === Number(s)) clash('That is the number in force already.'); const why = plainText(reason(b.why, 'Say why this number.'));
    await tq(`INSERT INTO leave_away_limit (most, why, set_by) VALUES ($1, $2, $3)`, [Number(s), why, by]); await audit(tq, { by, ip, action: 'leave_limit', why, payload: { most: Number(s), before: now.most } });
    return { sentence: `The page warns when more than ${plural(Number(s), 'driver')} would be away on one day. It never stops anybody.` };
  }, { gate: true }));

  /* ── a note about a driver ───────────────────────────────────────────── */
  app.get('/api/driver-notes', read(async (req) => {
    const one = blank(req.query.person) ? null : Number(id(req.query.person, 'That driver'));
    const rows = (await q(`SELECT n.id::int AS id, n.person_id::int AS person_id, d.full_name AS name, ${EXT('n.person_id')} AS ext_id, n.kind, ${D('n.on_day')} AS on_day, n.what, n.cause_type, n.cause_ref, n.receipt_sha, n.signed_sha, n.entered_by, ${ON('n.entered_at')} AS entered_on, n.undone_by, n.undone_why
        FROM driver_note n JOIN driver d ON d.id = n.person_id ${one == null ? '' : 'WHERE n.person_id = $1'} ORDER BY n.undone_at IS NOT NULL, n.on_day DESC, n.id DESC LIMIT 500`, one == null ? [] : [one])).map((r) => ({ ...r, label: NOTE[r.kind], cause_label: r.cause_type ? CAUSE[r.cause_type] : null }));
    const live = rows.filter((r) => !r.undone_by); const since = new Date(Date.parse(`${today()}T12:00:00Z`) - 365 * 864e5).toISOString().slice(0, 10);
    const warned = live.filter((r) => /warning$/.test(r.kind) && r.on_day >= since);
    return { today: today(), kinds: NOTE_KINDS.map(([code, label]) => ({ code, label })), causes: NOTE_CAUSES.map(([code, label]) => ({ code, label })), rows,
      counts: { all: live.length, year_from: since, ...Object.fromEntries(NOTE_KINDS.map(([k]) => [k, live.filter((r) => r.kind === k && r.on_day >= since).length])), warned: new Set(warned.map((r) => r.person_id)).size, final: new Set(warned.filter((r) => r.kind === 'final_warning').map((r) => r.person_id)).size } };
  }));
  app.post('/api/driver-notes', write(async (tq, b, by, { dry, ip }) => {
    if (!blank(b.undo)) {
      const [r] = await tq(`SELECT n.id, n.person_id, n.kind, n.undone_by, d.full_name AS name FROM driver_note n JOIN driver d ON d.id = n.person_id WHERE n.id = $1::bigint FOR UPDATE OF n`, [id(b.undo, 'That note')]);
      if (!r) missing('There is no such note.'); if (r.undone_by) clash('That was already taken back.'); const why = plainText(reason(b.why, 'Say why it is taken back.'));
      await tq(`UPDATE driver_note SET undone_by = $2, undone_at = now(), undone_why = $3 WHERE id = $1`, [r.id, by, why]); await audit(tq, { by, ip, action: 'driver_note', person: Number(r.person_id), why, payload: { undone: Number(r.id) } });
      return { id: Number(r.id), sentence: `The ${low(NOTE[r.kind]).replace(/^a /, '')} of ${r.name} is taken back. It stays on the list with the reason.` };
    }
    const p = await personOf(tq, b.person_id); if (!Object.hasOwn(NOTE, b.kind)) no('Choose what it was: a talk, a warning or praise.');
    const on = day(b.on_day, 'The day'); if (on > today()) no('That day has not come yet.'); if (on < '2015-01-01') no('That day is too long ago. Check the year.');
    const what = plainText(text(b.what, 'The text', 1500)); if (!what || what.length < 3) no('Say what happened, in a few words.');
    const cause = blank(b.cause_type) ? null : String(b.cause_type); if (cause && !Object.hasOwn(CAUSE, cause)) no('Choose what it was about.');
    const ref = blank(b.cause_ref) ? null : String(b.cause_ref).trim(); if (ref && !cause) no('Say what the number is of: a trip, an accident, a fine or a complaint.'); if (ref && !/^[A-Za-z0-9][A-Za-z0-9/-]{0,39}$/.test(ref)) no('The number has only letters, digits, a dash or a slash.');
    const checks = [];
    if (ref && ['accident', 'fine'].includes(cause)) {
      const [f] = !/^\d{1,15}$/.test(ref) && cause === 'accident' ? [] : cause === 'accident' ? await tq(`SELECT 1 AS yes FROM accident WHERE id = $1::bigint`, [ref]) : await tq(`SELECT 1 AS yes FROM fine_notice WHERE (id::text = $1 OR lower(number) = lower($1)) AND withdrawn_at IS NULL LIMIT 1`, [ref]);
      checks.push(f ? { ok: true, text: `${CAUSE[cause]} ${ref} is on record.` } : { ok: false, text: `No ${low(CAUSE[cause])} with the number ${ref} is on record. Check the number.` });
    }
    const [had] = await tq(`SELECT count(*) FILTER (WHERE kind = 'written_warning')::int AS w, count(*) FILTER (WHERE kind = 'final_warning')::int AS f FROM driver_note WHERE person_id = $1 AND undone_at IS NULL AND on_day > $2::date - 365`, [p.id, on]);
    if (/warning$/.test(b.kind)) checks.push(had.w + had.f ? { ok: b.kind === 'final_warning', text: `In the year before that day there ${had.w + had.f === 1 ? 'was' : 'were'} ${plural(had.w, 'written warning')} and ${plural(had.f, 'final warning')}.` }
      : { ok: b.kind !== 'final_warning', text: b.kind === 'final_warning' ? 'There is no written warning in the year before. A final warning usually follows one.' : 'This is the first warning in a year.' });
    const [twice] = await tq(`SELECT 1 AS yes FROM driver_note WHERE person_id = $1 AND kind = $2 AND on_day = $3::date AND lower(btrim(what)) = lower($4) AND undone_at IS NULL LIMIT 1`, [p.id, b.kind, on, what]); if (twice) clash('That note is on record already, with the same day and the same words.');
    /* A warning and its signed paper are kept as long as the proof of a cost. */
    const [y] = await tq(`SELECT ${D(`(now() AT TIME ZONE 'Asia/Dubai')::date + interval '7 years'`)} AS until`); const sha = await pictureOf(tq, b.receipt_sha, { dry, until: y.until }); const signed = await pictureOf(tq, b.signed_sha, { dry, until: y.until });
    if (b.kind === 'final_warning' || b.kind === 'written_warning') checks.push(signed || sha ? { ok: true, text: signed ? 'The driver signed it.' : 'The paper is attached.' } : { ok: false, text: 'It has no signature and no paper. That is allowed, and it is weaker if the driver says it never happened.' });
    const [row] = await tq(`INSERT INTO driver_note (person_id, kind, on_day, what, cause_type, cause_ref, receipt_sha, signed_sha, entered_by) VALUES ($1, $2, $3::date, $4, $5, $6, $7, $8, $9) RETURNING id`, [p.id, b.kind, on, what, cause, ref, sha, signed, by]);
    await audit(tq, { by, ip, action: 'driver_note', person: p.id, why: NOTE[b.kind], payload: { id: Number(row.id), kind: b.kind, on } });
    return { id: dry ? null : Number(row.id), checks, sentence: `${NOTE[b.kind]} for ${p.name}, ${on}${cause ? `, about ${/^[aeiou]/i.test(CAUSE[cause]) ? 'an' : 'a'} ${low(CAUSE[cause])}${ref ? ` (${ref})` : ''}` : ''}. The driver does not see it here.` };
  }));
  /* A supervisor is not an HR reader, so the HR door of pictures is shut to him
     (api/picture_routes.js). This one opens the paper and the signature of a
     note and nothing else that belongs to a person. */
  app.get('/api/driver-notes/picture/:sha', wrap(async (req, res) => {
    res.set('Cache-Control', 'private, no-store'); res.set('X-Content-Type-Options', 'nosniff'); const sha = String(req.params.sha || '').toLowerCase();
    if (!/^[0-9a-f]{64}$/.test(sha)) return res.status(400).json({ error: 'That is not one of our pictures.' });
    const [f] = await q(`SELECT r.bytes, r.content_type, ${D('r.expires_on')} AS expires_on, r.expires_on < (now() AT TIME ZONE 'Asia/Dubai')::date AS gone FROM driver_ledger_receipt r WHERE r.sha256 = $1 AND EXISTS (SELECT 1 FROM driver_note n WHERE n.receipt_sha = $1 OR n.signed_sha = $1)`, [sha]);
    if (!f) return res.status(404).json({ error: 'No note points at that picture.' }); if (f.gone) return res.status(410).json({ error: `That picture was kept until ${f.expires_on}. The note stays.` });
    res.set('Content-Type', f.content_type); res.set('Content-Security-Policy', "default-src 'none'; sandbox"); if (f.content_type === 'application/pdf') res.set('Content-Disposition', 'attachment; filename="paper.pdf"');
    return res.end(Buffer.from(f.bytes));
  }));

  /* ── the people of the office ────────────────────────────────────────── */
  app.get('/api/hr/staff', read(async (req) => {
    const now = today(); const typed = await typedPapers(q); const g = await payGate(q, req);
    const rows = (await q(`${STAFF_NOW} ORDER BY l.last_day IS NOT NULL AND l.last_day < $1::date, l.name`, [now])).map((s) => ({ ...s, left: Boolean(s.last_day && s.last_day < now), documents: typedOnly(typed.of({ staff: s.id }), now), pictures: Object.fromEntries(Object.entries(typed.of({ staff: s.id })).filter(([, r]) => r.receipt_sha).map(([k, r]) => [k, r.receipt_sha])) }));
    const lines = await q(`SELECT staff_id::int AS staff_id, name, job, ${D('joined_on')} AS joined, ${D('last_day')} AS last_day, why, entered_by, ${ON('entered_at')} AS entered_on FROM office_staff_line ORDER BY id DESC`);
    for (const s of rows) s.changes = lines.filter((l) => l.staff_id === s.id).map(({ staff_id, ...l }) => l);
    /* Leave says why somebody was away, a sick day among it: the same gate as
       the Leave page, and the rest of the list stands without it. */
    if (!g.shown) return { today: now, papers: PAPER_KINDS.map(([code, label]) => ({ code, label })), kinds: LEAVE_KINDS.map(([code, label]) => ({ code, label })), rows, leave: { shown: false, why: g.why.replace('Pay by driver', 'Leave'), opens_when: g.opens_when } };
    const away = (await q(`SELECT id::int AS id, staff_id::int AS staff_id, kind, ${D('from_day')} AS from_day, ${D('to_day')} AS to_day, to_day - from_day + 1 AS days, note, entered_by, ${ON('entered_at')} AS entered_on, undone_by, undone_why FROM staff_absence ORDER BY undone_at IS NOT NULL, from_day DESC, id DESC`)).map((a) => ({ ...a, days: Number(a.days), label: LEAVE[a.kind] }));
    for (const s of rows) { const mine = away.filter((a) => a.staff_id === s.id); const at = mine.find((a) => !a.undone_by && a.from_day <= now && a.to_day >= now); s.away = at ? { from: at.from_day, to: at.to_day } : null; s.lines = mine; s.balance = s.left ? null : await leaveLeft(q, { staff: s.id, on: now }); }
    return { today: now, papers: PAPER_KINDS.map(([code, label]) => ({ code, label })), kinds: LEAVE_KINDS.map(([code, label]) => ({ code, label })), rows, leave: { shown: true } };
  }));
  app.post('/api/hr/staff', write(async (tq, b, by, { dry, ip }) => {
    const old = blank(b.id) ? null : await staffOf(tq, b.id); const name = plainText(text(b.name, 'The name', 120)); if (!name || name.length < 2) no('Type the name.');
    const job = plainText(text(b.job, 'The job', 120)); if (!job || job.length < 2) no('Type the job, such as accountant or cleaner.');
    const joined = day(b.joined, 'The day they joined'); if (joined < '1980-01-01') no('That day is too long ago. Check the year.'); const last = blank(b.last_day) ? null : day(b.last_day, 'The last day'); if (last && last < joined) no('The last day is before the day they joined.');
    const phone = text(b.phone, 'The phone', 30); if (phone && !/^\+?[\d ()-]{7,20}$/.test(phone)) no('Type the phone as digits, with + in front if it has one.');
    const left = blank(b.leave_left) ? null : String(b.leave_left).trim(); if (left != null && !/^\d{1,4}(\.\d{1,2})?$/.test(left)) no('Type the days of leave left as a number, like 12 or 12.5.'); const leftOn = left == null ? null : day(b.leave_left_on, 'The day the leave was counted'); if (leftOn && (leftOn > today() || leftOn < joined)) no('The day the leave was counted lies between the first day and today.');
    const why = old ? plainText(reason(b.why, 'Say what changed and why.')) : null;
    if (old && old.name === name && old.job === job && old.joined === joined && (old.last_day || null) === last && (old.phone || null) === phone && String(old.leave_left ?? '') === String(left == null ? '' : Number(left)) && (old.leave_left_on || null) === leftOn) clash('Nothing changed.');
    if (!old && b.allow_same !== true) { const [t] = await tq(`SELECT name FROM (${STAFF_NOW}) n WHERE lower(btrim(name)) = lower($1) LIMIT 1`, [name]); if (t) clash(`${t.name} is on the list already. Is this another person with the same name?`, { allow_same: true }); }
    const [s] = old ? [{ id: old.id }] : await tq(`INSERT INTO office_staff (entered_by) VALUES ($1) RETURNING id`, [by]);
    await tq(`INSERT INTO office_staff_line (staff_id, name, job, joined_on, last_day, phone, leave_left, leave_left_on, why, entered_by) VALUES ($1, $2, $3, $4::date, $5::date, $6, $7::numeric, $8::date, $9, $10)`, [s.id, name, job, joined, last, phone, left, leftOn, why, by]);
    const count = await leaveLeft(tq, { staff: Number(s.id), on: today() });
    await audit(tq, { by, ip, action: 'office_staff', why: why || 'added', payload: { staff: Number(s.id) } });
    return { id: dry ? null : Number(s.id), checks: [{ ok: true, text: 'No wage is asked for, and this person is in no count of drivers.' }, ...(count.missing && !last ? [{ ok: false, text: `Their days of leave left cannot be counted: ${count.missing} is not on file. Type the days they have left and the day they were counted.` }] : [])],
      sentence: old ? `${name}: changed. The line before stays on record.${last ? ` Their last day is ${last}.` : ''}` : `${name}, ${job}, joined on ${joined}. They are added to the office staff.` };
  }));
  app.post('/api/hr/staff/leave', write(async (tq, b, by, { dry, ip }) => {
    if (!blank(b.undo)) {
      const [a] = await tq(`SELECT id, kind, undone_by, ${D('from_day')} AS f, ${D('to_day')} AS t FROM staff_absence WHERE id = $1::bigint FOR UPDATE`, [id(b.undo, 'That line')]); if (!a) missing('There is no such line.'); if (a.undone_by) clash('That was already undone.');
      const why = plainText(reason(b.why, 'Say why it is undone.')); await undoAbsence(tq, { row: a.id, staff: true, by, ip, why }); return { id: Number(a.id), sentence: `${LEAVE[a.kind]}, ${a.f} to ${a.t}, is undone. The line stays on the list.` };
    }
    const s = await staffOf(tq, b.staff_id); if (!Object.hasOwn(LEAVE, b.kind)) no('Choose the kind of leave or absence.');
    const from = day(b.from_day, 'The first day'); const to = day(b.to_day, 'The last day'); const note = plainText(text(b.note, 'The note', 300)); spanProblem({ kind: b.kind, from, to, note, today: today() });
    if (from < s.joined) no(`${s.name} joined on ${s.joined}. Choose days after it.`); if (s.last_day && to > s.last_day) no(`The last day of ${s.name} is ${s.last_day}. Choose days before it.`);
    const said = await leaveChecks(tq, { staff: s.id, kind: b.kind, from, to }); const line = await recordAbsence(tq, { staff: s.id, name: s.name, kind: b.kind, from, to, note, by, ip });
    return { id: dry ? null : line.id, checks: said, sentence: `${s.name}: ${low(LEAVE[b.kind])}, ${from} to ${to}, ${plural(line.days, 'day')}.` };
  }, { gate: true }));
}
