/* WHAT A DRIVER READS ON HIS OWN PAGE: his figures, from the staff page's own.
   ─────────────────────────────────────────────────────────────────────────
   docs/MASTER-PLAN.md Stage 6; docs/COMPANY-SYSTEM-PLAN.md 5.12 and C4. Who he
   is, and whether the page is open at all, was settled before any of this runs
   (api/driver_door.js): a request that did not come through the door has no
   req.driverDoor and is told the page is closed.

     GET  /api/me/start       open to anybody: the languages, and who is signed in
     POST /api/me/code        send me a code
     POST /api/me/sign-in     the number and the code
     POST /api/me/sign-out
     GET  /api/me/pay         his pay so far, or a finished month
     GET  /api/me/trips       his completed trips of the month
     GET  /api/me/charging    his charges
     GET  /api/me/tolls       his toll crossings, and what they cost him
     GET  /api/me/account     advances, deductions and corrections
     GET  /api/me/fines       fines a named person decided he pays
     GET  /api/me/payslips    approved pay runs, and salaries typed by hand
     GET  /api/me/papers      his papers that expire
     GET  /api/me/questions   what he asked, and the answers
     POST /api/me/questions   "this is wrong"
     GET  /api/me/leave       the leave he asked for, the answer, the days left
     POST /api/me/leave       asks for leave, or takes back what has no answer yet

   ONE NUMBER PER IDEA. Every amount is read where the staff page reads it: his
   pay is the same row of pay_estimate_day through the same shownPay, a toll
   the same rule (api/salik_sql.js), a trip the same split (api/net_split.js),
   a paper the same HR list. Nothing is worked out here. A page that worked his
   pay out a second time would one day disagree with the office about it, on
   the one screen where that costs the most.

   NO PARAMETER NAMES A PERSON. The month is the only thing read from the
   address. `me` is req.driver.person_id and comes from the session row; an id
   sent in the address or the body is not looked at.

   WHAT IS LEFT OUT, on purpose: where a trip or a charge or a crossing was, any
   phone, anybody else's name, and every sentence the office wrote for itself.
   The reasons go out as codes and the page says them in the driver's language
   (api/public/driver_words.js). A line is named to him by a reference made for
   him alone, not by its number in our books: another driver's reference opens
   nothing. */
import { dubaiIso } from '../src/util.js';
import { monthOf, monthEnd } from './period_lock.js';
import { shownPay, estimatePass, estimateRow } from './pay_routes.js';
import { versionFor } from '../src/pay/rules.js';
import { ruleVersions } from '../src/pay/facts.js';
import { crossingsOf } from './salik_sql.js';
import { tripsOf } from './net_split.js';
import { LINK_SQL } from './charging_routes.js';
import { UNDONE, sayWho } from './cost_statement.js';
import { rosterView } from './hr_roster.js';
import { typedPapers, typedOnly } from './papers_of_people.js';
import { ASKED_KINDS, leaveLeft } from './leave_book.js';
import { requestState } from './hr_routes.js';
import { between } from '../src/pay/service.js';
import { codeHmac } from './access/crypto.js';
import { CLOSED, languages, othersNamed } from './driver_page.js';

const A = (f) => (f == null ? null : Math.round(f) / 100);
const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const D = (col) => `to_char(${col}, 'YYYY-MM-DD')`;
const DXB = (col) => `to_char(${col} AT TIME ZONE 'Asia/Dubai', 'YYYY-MM-DD')`;
const plus = (day, n) => new Date(Date.parse(`${day}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);

export const ABOUT = Object.freeze(['pay', 'trip', 'charging', 'toll', 'account', 'fine', 'payslip', 'paper']);
export const REASONS = Object.freeze(['amount', 'not_mine', 'missing', 'twice', 'other']);
export const OPEN_AT_ONCE = 10;
/* Which lines of his account he is shown: what he was advanced and has paid
   back, what was put on him and taken off, and what was added to his pay. His
   cash hand-ins have their own reminders, and his salary is his payslip. */
const ACCOUNT = `(l.book IN ('advance', 'deduction') OR (l.book = 'pay' AND l.type_code IN ('commission', 'incentive', 'reimbursement')))`;

/* ── each part, for one person ───────────────────────────────────────────
   { …, lines: [{ id, label, day, amount, …what he sees }] }. `id` and `label`
   are for the office and never leave; `label` is what the queue calls the line
   he asked about. */
export const PARTS = {
  async pay(q, me, month) {
    const pass = await estimatePass(q, month);
    const row = pass ? await estimateRow(q, me, month, pass.day) : null;
    if (!row) return { absent: pass ? 'nothing_yet' : 'not_worked_out', lines: [] };
    const res = shownPay(row.result, { whole: true }); const rules = (await ruleVersions(q)).find((v) => v.id === row.version_id)?.rules || null;
    const kinds = new Map((row.result.take_off?.deductions || []).map((d) => [d.id, d.type]));
    /* With this rule his charging comes off at what the wallet paid, not by kWh. */
    const byWallet = rules?.extra_charging === 'when_topped_up';
    /* The pass of a month that is over still runs today: its figures stop on the
       last day of the month, and "up to" today would be a day it does not hold. */
    const end = monthEnd(month);
    return { absent: null, plan: row.plan, day: pass.day < end ? pass.day : end, worked_at: pass.at, over: row.result.over === true,
      pay: res.pay, share: res.share, salary: res.salary, tips: res.tips, base: res.base, pct: res.pct, transfer: res.transfer, trips: res.trips, days_worked: res.days_worked,
      kwh: res.kwh, per_kwh: byWallet ? null : rules?.charging_per_kwh ?? null, next: res.next, safety: res.safety, tolls: res.tolls ? { known: res.tolls.known, waits_for: res.tolls.known ? null : res.tolls.waits_for || 'statement', cost: res.tolls.cost, refund: res.tolls.refund, charged: res.tolls.charged, kept: res.tolls.kept, waiting: res.tolls.waiting } : null,
      range: res.range ? { low: res.range.low, high: res.range.high, usual: res.range.usual, days_left: res.range.days_left, work_days: res.range.work_days, shared: res.range.shared } : null,
      waits: [...new Set(res.waits.map((w) => w.code))],
      /* Said beside his pay and part of no sum, so not among the lines. He can
         say that one of them is wrong all the same. */
      also: [res.next && { id: 'next_step', label: 'The next step', day: null, amount: res.next.worth ?? null }, res.range && { id: 'month_end', label: 'Possible by the end of the month', day: null, amount: res.range.usual?.pay ?? null },
        res.safety && { id: 'late', label: 'What a late charge can change', day: null, amount: res.safety.drop ?? null }].filter(Boolean),
      lines: res.lines.map((l) => ({ id: l.entry ? `${l.key}:${l.entry}` : l.key, label: l.label, day: null, amount: l.state === 'missing' ? null : l.amount, key: l.key, kind: l.entry ? kinds.get(l.entry) || 'other' : null, state: l.state })) };
  },
  async trip(q, me, month, { to }) {
    const rows = await tripsOf(q, { person: me, from: month, to });
    return { upto: to, lines: rows.map((t) => ({ id: `${t.platform}|${t.external_id}`, label: `Trip on ${t.platform}, ${t.day} ${t.time}`, day: t.day, amount: t.fare, time: t.time, app: t.platform, plate: t.plate, km: t.km == null ? null : Math.round(t.km * 10) / 10, waits: t.waits, cash: t.paid_by === 'cash' })) };
  },
  async charging(q, me, month, { to }) {
    const at = `(s.started_at AT TIME ZONE 'Asia/Dubai')`;
    const rows = await q(`WITH link AS (${LINK_SQL}) SELECT s.id::text AS id, ${D(`${at}::date`)} AS day, to_char(${at}, 'HH24:MI') AS time, s.kwh::float AS kwh FROM charging_session s JOIN link l ON l.yc_user_id = s.yc_user_id
        WHERE l.person_id = $1::bigint AND s.kwh > 0 AND ${at}::date BETWEEN $2::date AND $3::date ORDER BY s.started_at DESC, s.id`, [me, month, to]);
    const [w] = await q(`WITH link AS (${LINK_SQL}) SELECT count(*)::int AS n FROM link WHERE person_id = $1::bigint`, [me]);
    return { upto: to, known: w.n > 0, kwh: Math.round(rows.reduce((a, r) => a + r.kwh, 0) * 1000) / 1000, lines: rows.map((r) => ({ id: r.id, label: `Charge of ${r.kwh} kWh, ${r.day} ${r.time}`, day: r.day, amount: null, time: r.time, kwh: r.kwh })) };
  },
  async toll(q, me, month, { to }) {
    const rules = versionFor(await ruleVersions(q), month)?.rules;
    const rows = await crossingsOf(q, { person: me, from: month, to, noRefund: rules?.tolls_no_refund || 'company' });
    return { upto: to, total: A(rows.reduce((a, r) => a + r.amount, 0)), lines: rows.map((r) => ({ id: r.id, label: `Toll crossing, ${r.day} ${r.time}`, day: r.day, amount: A(r.amount), time: r.time, plate: r.plate })) };
  },
  async account(q, me) {
    const rows = await q(`SELECT l.id::text AS id, l.type_code AS kind, l.book, t.label, ${D('l.effective_on')} AS day, l.amount::float AS amount, false AS undone, NULL AS undone_on FROM driver_ledger_standing l JOIN ledger_type t ON t.code = l.type_code WHERE l.person_id = $1 AND ${ACCOUNT}
       UNION ALL SELECT l.id::text, l.type_code, l.book, t.label, ${D('l.effective_on')}, l.amount::float, true, ${DXB('c.entered_at')} FROM driver_ledger l JOIN driver_ledger c ON c.reverses_id = l.id JOIN ledger_type t ON t.code = l.type_code WHERE l.person_id = $1 AND l.entry_source <> 'verification' AND ${ACCOUNT}
       ORDER BY 5 DESC, 1 DESC LIMIT 400`, [me]);
    const [sum] = await q(`SELECT coalesce(sum(amount) FILTER (WHERE book = 'advance'), 0)::float AS advance, coalesce(sum(amount) FILTER (WHERE book = 'deduction'), 0)::float AS deduction FROM driver_ledger_standing WHERE person_id = $1`, [me]);
    return { advance_left: r2(sum.advance), deductions_left: r2(sum.deduction), lines: rows.map((r) => ({ id: r.id, label: r.label, day: r.day, amount: r.amount, kind: r.kind, book: r.book, undone_on: r.undone ? r.undone_on : null })) };
  },
  async fine(q, me) {
    const rows = await q(`SELECT f.id::text AS id, f.authority, f.number, f.plate, ${DXB('f.at')} AS day, to_char(f.at AT TIME ZONE 'Asia/Dubai', 'HH24:MI') AS time, f.reason, f.amount::float AS amount, ${DXB('f.decided_at')} AS decided_on FROM fine_notice f LEFT JOIN cost_entry e ON e.id = f.cost_entry_id
        WHERE f.person_id = $1 AND f.decision = 'driver' AND f.withdrawn_at IS NULL AND NOT (e.id IS NOT NULL AND (e.refused_by IS NOT NULL OR ${UNDONE('e')})) ORDER BY f.at DESC, f.id DESC LIMIT 200`, [me]);
    /* The reason is a text somebody typed. */
    const out = [];
    for (const r of rows) out.push({ id: r.id, label: `Fine ${r.number}, ${r.authority}`, day: r.day, amount: r.amount, time: r.time, authority: r.authority, number: r.number, plate: r.plate, decided_on: r.decided_on, reason: (await othersNamed(q, me, r.reason)).length ? null : r.reason });
    /* A fine typed straight on his account has no notice here, and it comes off
       his pay all the same. With none of the above he would read that no fine
       was decided against him, beside a pay page that takes one off. */
    const [typed] = await q(`SELECT count(*)::int AS n FROM driver_ledger_standing l WHERE l.person_id = $1 AND l.type_code = 'traffic_fine'
        AND NOT EXISTS (SELECT 1 FROM cost_share c JOIN fine_notice f ON f.cost_entry_id = c.entry_id WHERE c.ledger_entry_id = l.id)`, [me]);
    return { total: r2(rows.reduce((a, r) => a + r.amount, 0)), on_account: typed.n, lines: out };
  },
  async payslip(q, me) {
    const runs = await q(`SELECT p.id::text AS id, ${D('r.month')} AS month, p.plan, p.base::float AS base, p.pct::float AS pct, p.pay::float AS pay, p.tolls::float AS tolls, p.advance::float AS advance, p.transfer::float AS transfer, p.result, p.paid_amount::float AS paid, ${D('p.paid_on')} AS paid_on, ${DXB('r.approved_at')} AS approved_on,
          coalesce((SELECT jsonb_agg(jsonb_build_object('kind', l.type_code, 'amount', t.amount) ORDER BY t.id) FROM pay_run_take t JOIN driver_ledger l ON l.id = t.ledger_entry_id WHERE t.run_person_id = p.id AND l.book = 'deduction' AND coalesce(l.source_ref, '') NOT LIKE 'pay_run:%'), '[]'::jsonb) AS took
        FROM pay_run_person p JOIN pay_run r ON r.id = p.run_id JOIN driver_ledger_standing s ON s.id = p.salary_entry_id WHERE p.person_id = $1 AND r.approved_by IS NOT NULL ORDER BY r.month DESC, p.id DESC`, [me]);
    const typed = await q(`SELECT id::text AS id, ${D('effective_on')} AS day, (-amount)::float AS amount FROM driver_ledger_standing WHERE person_id = $1 AND type_code = 'salary' AND coalesce(source_ref, '') NOT LIKE 'pay_run:%' ORDER BY effective_on DESC, id DESC LIMIT 60`, [me]);
    const lines = [...runs.map((p) => ({ id: `run:${p.id}`, label: `Payslip of ${p.month.slice(0, 7)}`, day: p.paid_on, amount: p.transfer, month: p.month, plan: p.plan, approved_on: p.approved_on, base: p.base, pct: p.pct, share: A(p.result.share), salary: A(p.result.salary), tips: A(p.result.tips), pay: p.pay, tolls: p.tolls,
      toll_cost: A(p.result.tolls?.cost ?? null), toll_refund: A(p.result.tolls?.refund ?? null), advance: p.advance, took: p.took.map((t) => ({ kind: t.kind, amount: Number(t.amount) })), transfer: p.transfer, paid: p.paid, paid_on: p.paid_on })),
    ...typed.map((t) => ({ id: `typed:${t.id}`, label: `Salary recorded on ${t.day}`, day: t.day, amount: r2(t.amount), month: monthOf(t.day), typed: true }))];
    return { lines: lines.sort((a, b) => (a.month < b.month ? 1 : a.month > b.month ? -1 : 0)) };
  },
  async paper(q, me) {
    const hr = await rosterView(q);
    let his = hr.people.filter((p) => p.on_list && p.person_ids.length === 1 && Number(p.person_id) === Number(me));
    if (!his.length) {
      /* Not on HR's list, and somebody may have typed his new licence all the
         same (api/papers_of_people.js): those papers are known. */
      const typed = (await typedPapers(q)).of({ persons: [me] });
      if (!Object.keys(typed).length) return hr.latest ? { absent: 'not_on_list', lines: [], asof: hr.latest.export_date } : { absent: 'no_list', lines: [] };
      his = [{ documents: Object.fromEntries(Object.entries(typedOnly(typed, dubaiIso())).filter(([, d]) => d.expires)) }];
    }
    /* Two employee records of one man: the paper that ends first is the one he
       has to do something about. */
    const lines = Object.keys(his[0].documents).map((key) => { const d = his.map((p) => p.documents[key]).sort((a, b) => (a.days_left ?? 1e9) - (b.days_left ?? 1e9))[0];
      return { id: key, label: `Paper: ${key.replace('_', ' ')}`, day: d.expires, amount: null, key, expires: d.expires, days_left: d.days_left, status: d.status, typed_on: d.source === 'typed' ? d.typed.on : null }; });
    return { absent: null, asof: his[0].on_list ? hr.latest.export_date : null, lines: lines.sort((a, b) => (a.days_left ?? 1e9) - (b.days_left ?? 1e9)) };
  },
};

const refOf = (me, about, month, id) => codeHmac(`${about}|${month || ''}|${id}`, { userId: me, purpose: 'driver-line' }).slice(0, 20);
/* Parts that belong to a month carry it in the reference and in the question. */
const MONTHLY = new Set(['pay', 'trip', 'charging', 'toll']);
const LIST = 'the list';

export function meRoutes(app, { q, wrap, tx }) {
  const today = () => dubaiIso();
  const answer = (res, status, error, detail) => res.status(status).json({ error, detail });
  const here = (fn) => wrap(async (req, res) => {
    res.set('Cache-Control', 'private, no-store');
    if (!req.driverDoor) return answer(res, 404, 'closed', CLOSED);
    return fn(req, res);
  });
  const mine = (fn) => here(async (req, res) => (req.driver ? fn(req, res, req.driver.person_id) : answer(res, 401, 'signed_out', 'Sign in with your phone number.')));

  app.get('/api/me/start', here(async (req, res) => {
    const lang = (await languages(q)).filter((l) => l.shown).map((l) => ({ code: l.code, name: l.name, dir: l.dir, in_english: l.stale }));
    const me = req.driver?.person_id;
    const n = me ? (await q(`SELECT count(*)::int AS n FROM driver_question WHERE person_id = $1 AND answered_at IS NOT NULL AND seen_at IS NULL`, [me]))[0].n : 0;
    return res.json({ today: today(), languages: lang, signed_in: !!me, name: req.driver?.name || null, answers_new: n, practice: req.driverDoor.page.practice });
  }));
  app.post('/api/me/code', here((req) => req.driverDoor.codeFor(req.body || {})));
  app.post('/api/me/sign-in', here((req) => req.driverDoor.signIn(req.body || {})));
  app.post('/api/me/sign-out', here((req) => req.driverDoor.signOut()));

  /* The months he has something in, newest first; the one asked for if it is a
     month at all, and otherwise this one. */
  const monthsOf = async (me) => { const now = monthOf(today());
    const got = (await q(`SELECT DISTINCT ${D('month')} AS m FROM pay_estimate_day WHERE person_id = $1 ORDER BY 1 DESC LIMIT 12`, [me])).map((r) => r.m);
    return [...new Set([now, ...got])].sort().reverse(); };
  const monthOfReq = (req) => { const s = String(req.query.month ?? '').slice(0, 7); const m = /^20\d{2}-(0[1-9]|1[0-2])$/.test(s) ? `${s}-01` : null; const now = monthOf(today()); return m && m <= now ? m : now; };
  /* A list stops on the day the pay stops, or it would hold trips that are not
     in the figure above it. */
  const upTo = async (month) => { const pass = await estimatePass(q, month); const end = monthEnd(month); const d = pass?.day || today(); return d < end ? d : end; };
  const partOf = async (me, about, month) => PARTS[about](q, me, month, MONTHLY.has(about) && about !== 'pay' ? { to: await upTo(month) } : {});

  const out = (about) => mine(async (req, res, me) => {
    const monthly = MONTHLY.has(about); const month = monthly ? monthOfReq(req) : null;
    const [part, open] = [await partOf(me, about, month), new Set((await q(`SELECT line_key FROM driver_question WHERE person_id = $1 AND about = $2 AND month IS NOT DISTINCT FROM $3::date AND answered_at IS NULL`, [me, about, month])).map((r) => r.line_key))];
    const show = ({ id, label, ...pub }) => ({ ref: refOf(me, about, month, id), asked: open.has(id), ...pub });
    return res.json({ today: today(), ...(monthly ? { month, months: await monthsOf(me) } : {}), ...part, ...(part.also ? { also: part.also.map((l) => ({ key: l.id, ...show(l) })) } : {}), lines: part.lines.map(show), list: { ref: refOf(me, about, month, LIST), asked: open.has(LIST) } });
  });
  app.get('/api/me/pay', out('pay'));
  app.get('/api/me/trips', out('trip'));
  app.get('/api/me/charging', out('charging'));
  app.get('/api/me/tolls', out('toll'));
  app.get('/api/me/account', out('account'));
  app.get('/api/me/fines', out('fine'));
  app.get('/api/me/payslips', out('payslip'));
  app.get('/api/me/papers', out('paper'));

  /* ── "this is wrong" ───────────────────────────────────────────────── */
  app.get('/api/me/questions', mine(async (req, res, me) => {
    const rows = await q(`SELECT x.id::text AS id, x.about, ${D('x.month')} AS month, x.line_key, x.line_label, ${D('x.line_day')} AS day, x.amount::float AS amount, x.reason, x.note, ${DXB('x.asked_at')} AS asked_on, coalesce(p.to_name, x.assigned_to) AS with, ${D('coalesce(p.answer_by, x.answer_by)')} AS answer_by,
          x.outcome, x.answer, x.answered_by, ${DXB('x.answered_at')} AS answered_on, x.answered_at IS NOT NULL AND x.seen_at IS NULL AS fresh FROM driver_question x LEFT JOIN LATERAL (SELECT to_name, answer_by FROM driver_question_pass WHERE question_id = x.id ORDER BY id DESC LIMIT 1) p ON true
        WHERE x.person_id = $1 ORDER BY x.id DESC LIMIT 100`, [me]);
    /* He has now been shown them: the office sees the day he read the answer. */
    if (rows.some((r) => r.fresh)) await q(`UPDATE driver_question SET seen_at = now() WHERE person_id = $1 AND answered_at IS NOT NULL AND seen_at IS NULL`, [me]);
    return res.json({ today: today(), questions: rows.map(({ id, line_key, line_label, ...r }) => ({ ref: refOf(me, 'question', null, id), key: r.about === 'pay' ? line_key.split(':')[0] : null, whole: line_key === LIST, ...r, with: sayWho(r.with), answered_by: r.answered_by ? sayWho(r.answered_by) : null, late: !r.outcome && r.answer_by < today() })) });
  }));
  app.post('/api/me/questions', mine(async (req, res, me) => {
    const b = req.body || {}; const no = (detail) => answer(res, 400, 'check', detail);
    if (!ABOUT.includes(b.about)) return no('Tap the line that is wrong first.');
    if (!REASONS.includes(b.reason)) return no('Choose what is wrong with it.');
    // eslint-disable-next-line no-control-regex
    const note = typeof b.note === 'string' ? b.note.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').trim() : '';
    if (note.length < 5) return no('Tell us in a few words what is wrong.');
    if (note.length > 600) return no('Keep it under 600 characters.');
    const month = MONTHLY.has(b.about) ? monthOfReq({ query: { month: b.month } }) : null;
    /* Only his own lines are looked through, so a reference that is not one of
       them is not found, whoever's it is. */
    const part = await partOf(me, b.about, month); const ref = String(b.ref || '');
    const line = [...part.lines, ...(part.also || [])].find((l) => refOf(me, b.about, month, l.id) === ref) || (refOf(me, b.about, month, LIST) === ref ? { id: LIST, label: 'Something is missing from the list', day: null, amount: null } : null);
    if (!line) return answer(res, 404, 'no_line', 'That line is not on your page any more. Go back and look again.');
    const setting = req.driverDoor.page.setting; const by = plus(today(), setting.answer_days);
    const got = await tx(async (t) => {
      await t(`SELECT pg_advisory_xact_lock(hashtext('driver_question:' || $1::text))`, [me]);
      const open = await t(`SELECT about, ${D('month')} AS month, line_key FROM driver_question WHERE person_id = $1 AND answered_at IS NULL`, [me]);
      if (open.some((o) => o.about === b.about && o.month === month && o.line_key === line.id)) return 'same';
      if (open.length >= OPEN_AT_ONCE) return 'many';
      await t(`INSERT INTO driver_question (person_id, about, month, line_key, line_label, line_day, amount, reason, note, lang, assigned_to, answer_by) VALUES ($1, $2, $3::date, $4, $5, $6::date, $7::numeric, $8, $9, $10, $11, $12::date)`,
        [me, b.about, month, line.id, line.label, line.day, line.amount, b.reason, note, ['en', 'ar', 'ur'].includes(b.lang) ? b.lang : 'en', setting.answers_by, by]);
      return null;
    });
    if (got === 'same') return answer(res, 409, 'already', 'You already asked about this line. It is being checked.');
    if (got === 'many') return answer(res, 409, 'too_many', `You have ${OPEN_AT_ONCE} questions open. Wait for an answer to one of them first.`);
    res.locals.audit = { by: 'driver', action: 'driver.question', cls: 'SAL', about: { type: 'driver', id: Number(me), name: req.driver.name || null }, after: { line: line.label, reason: b.reason, to: sayWho(setting.answers_by) } };
    return res.json({ sent: true, with: sayWho(setting.answers_by), answer_by: by });
  }));

  /* ── leave ─────────────────────────────────────────────────────────────
     He asks, the office answers on the Leave page (api/hr_routes.js). It is the
     same row an office person writes, so there is one list of what waits. A sick
     day is not asked for: he calls, and the office records it. A refusal comes
     with its reason, unless that reason names somebody else. */
  const MAX_AHEAD = 366; const OPEN_REQUESTS = 5;
  app.get('/api/me/leave', mine(async (req, res, me) => {
    const now = today();
    const rows = await q(`SELECT r.id::text AS id, r.kind, ${D('r.from_day')} AS from_day, ${D('r.to_day')} AS to_day, r.note, r.asked_from, ${DXB('r.asked_at')} AS asked_on, r.answer, ${DXB('r.answered_at')} AS answered_on, r.answered_by, r.answer_why, r.taken_by, ${DXB('coalesce(r.taken_at, a.undone_at)')} AS back_on, a.undone_by
        FROM leave_request r LEFT JOIN person_absence a ON a.id = r.absence_id WHERE r.person_id = $1 ORDER BY r.id DESC LIMIT 40`, [me]);
    const out = [];
    for (const r of rows) { const state = requestState(r); const said = r.answer_why && !(await othersNamed(q, me, r.answer_why)).length ? r.answer_why : null;
      out.push({ ref: refOf(me, 'leave', null, r.id), kind: r.kind, from: r.from_day, to: r.to_day, days: between(r.from_day, r.to_day), note: r.asked_from === 'driver' ? r.note : null, asked_on: r.asked_on, state: state === 'undone' ? 'taken_back' : state, answered_on: r.answered_on, answered_by: r.answered_by ? sayWho(r.answered_by) : null, why: state === 'refused' ? said : null, back_on: r.back_on, can_take_back: state === 'waiting' && r.asked_from === 'driver' }); }
    const l = await leaveLeft(q, { person: me, on: now });
    return res.json({ today: now, kinds: ASKED_KINDS, left: l.missing ? null : l.left, booked: l.missing ? null : l.booked, requests: out });
  }));
  app.post('/api/me/leave', mine(async (req, res, me) => {
    const b = req.body || {}; const no = (code, detail) => answer(res, 400, code, detail); const now = today();
    if (b.take_back != null) {
      const rows = await q(`SELECT id::text AS id FROM leave_request WHERE person_id = $1 AND asked_from = 'driver' AND answer IS NULL AND taken_at IS NULL`, [me]);
      const hit = rows.find((r) => refOf(me, 'leave', null, r.id) === String(b.take_back)); if (!hit) return answer(res, 409, 'leave_answered', 'That request was answered already, or taken back.');
      const [done] = await q(`UPDATE leave_request SET taken_by = $2, taken_at = now(), taken_why = 'The driver took it back.' WHERE id = $1::bigint AND answer IS NULL AND taken_at IS NULL RETURNING id`, [hit.id, req.driver.name]);
      return done ? res.json({ taken_back: true }) : answer(res, 409, 'leave_answered', 'That request was answered already, or taken back.');
    }
    if (!ASKED_KINDS.includes(b.kind)) return no('leave_kind', 'Choose the kind of leave.');
    const ok = (s) => typeof s === 'string' && /^20\d{2}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T12:00:00Z`)) && new Date(Date.parse(`${s}T12:00:00Z`)).toISOString().slice(0, 10) === s;
    if (!ok(b.from) || !ok(b.to)) return no('leave_days', 'Choose the first day and the last day.');
    if (b.from < now) return no('leave_past', 'Choose days still to come.'); if (b.to < b.from) return no('leave_order', 'The last day is before the first.');
    if (b.to > plus(now, MAX_AHEAD)) return no('leave_far', 'Choose days in the next twelve months.');
    // eslint-disable-next-line no-control-regex
    const note = typeof b.note === 'string' ? b.note.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').trim() : '';
    if (note.length > 300) return no('leave_note', 'Keep it under 300 characters.'); if (b.kind === 'other' && note.length < 3) return no('leave_say', 'Say in a few words what it is.');
    const got = await tx(async (t) => {
      await t(`SELECT pg_advisory_xact_lock(hashtext($1))`, [`absence:${me}`]);
      const [away] = await t(`SELECT 1 AS yes FROM person_absence WHERE person_id = $1 AND undone_at IS NULL AND from_day <= $3::date AND to_day >= $2::date LIMIT 1`, [me, b.from, b.to]); if (away) return 'leave_have';
      const open = await t(`SELECT ${D('from_day')} AS f, ${D('to_day')} AS t FROM leave_request WHERE person_id = $1 AND answer IS NULL AND taken_at IS NULL`, [me]);
      if (open.some((o) => o.f <= b.to && o.t >= b.from)) return 'leave_twice'; if (open.length >= OPEN_REQUESTS) return 'leave_many';
      await t(`INSERT INTO leave_request (person_id, kind, from_day, to_day, note, asked_from, asked_by) VALUES ($1, $2, $3::date, $4::date, $5, 'driver', $6)`, [me, b.kind, b.from, b.to, note || null, req.driver.name]);
      return null;
    });
    if (got) return answer(res, 409, got, { leave_have: 'You already have days off in that time.', leave_twice: 'You already asked for days in that time.', leave_many: `You have ${OPEN_REQUESTS} requests open. Wait for an answer first.` }[got]);
    return res.json({ sent: true });
  }));
}
