/* MAKING SIGN-IN REQUIRED, AND KNOWING FIRST THAT IT WILL WORK.
   ─────────────────────────────────────────────────────────────────────────
   Required sign-in was one select and one Save. The comment above it said it was
   "refused while no Owner could sign in afterwards"; nothing checked. It could be
   pressed with one Owner, nobody invited and no warning in view, and one lost
   phone would then have locked the whole company out (the audit of 2026-12-28,
   docs/ULM-DESIGN.md §17). This file is what stands between that button and the
   company:

     GET  /api/access/ready          where things stand, every line with its reason
     POST /api/access/ready/skip     "we have none", "the Owner does this"
     POST /api/access/ready/code     a new emergency code, shown once
     POST /api/access/ready/test     a test message to the Owner who asks
     POST /api/access/plan           the day, its sentence on every page, or no day
     POST /api/access/ask            a visitor: "I have no account"
     POST /api/access/asks/:id       an Owner has dealt with it
     GET  /api/access/guide          the line on the staff guide: who to call
     POST /api/access/guide          an Owner types it
     POST /api/access/invites/read   a pasted list or a file → its columns, proposed
     POST /api/access/invites/check  every problem in words; writes nothing
     POST /api/access/invites        the chosen people, all or none
     POST /api/access/links          a new link to each of these people

   and, used by routes.js: waysIn (may the switch happen), switchMode (the one
   place that writes it, with its date), goliveSweep (the day itself, every minute),
   issueLink (the one place a manager's link is made), peopleState, planNotice.

   THE SWITCH IS REFUSED, NOT WARNED ABOUT, on one ground only: that no Owner could
   be sure to get back in (§17.2 point 1). Everything else on the page is a person's
   judgment and is said, never enforced.

   WHO IS TOLD A LINK. An Owner sees the link they made. An Access admin never does:
   the link goes to the person's own address, and the answer says only that it left
   (§17.2 point 7), because whoever holds the link can open the account. */
import express from 'express';
import * as svc from './service.js';
import { appendAudit } from './audit.js';
import { sendLink, waysToSend } from './send_link.js';
import { rescueState, newEmergencyCode } from './rescue.js';
import { context, decide, save, inTx, readPeople, peopleOf, roleFor, wordsOf } from './invite.js';
import { ROLES, ROLE, roleIsSensitive } from '../public/access_model.js';
import {
  MIN_CODES, MAX_ROWS, whenOf, dayOf, listOf, count, dayWarnings, usualMessage, startWords, mobileWords, nameOfSignin,
} from '../public/golive_words.js';
import { readTable } from '../../src/salik_statement.js';
import { resendSend } from '../../src/daily_report.js';
import { http as realHttp } from '../../src/http.js';
import { sendSms, uaeMobile } from '../../src/smsala.js';
import { get } from '../../src/settings.js';
import { clientKey } from '../ops.js';

const DAY = 86400_000;
const all = async (db, sql, p) => (await db.query(sql, p)).rows;
const called = (u) => u.name || nameOfSignin(u.email);
const iso = (v) => (v ? new Date(v).toISOString() : null);
export const RESCUE = Object.freeze({ state: rescueState, make: newEmergencyCode });

/* A company value this part keeps beside the others in access_config. service.js
   setConfig takes only the settings it knows by name, and getConfig carries any row
   there is, so reviews.js reads `enforced_at` with no change to either. */
const keep = (c, key, value, by) => (value == null
  ? c.query('DELETE FROM access_config WHERE key = $1', [key])
  : c.query(`INSERT INTO access_config (key, value, updated_by, updated_at) VALUES ($1, $2, $3, now())
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_by = EXCLUDED.updated_by, updated_at = now()`, [key, JSON.stringify(value), by ?? null]));

/* ═════════════════ may the switch happen ═════════════════ */

/* One sentence for each: joined with "and", what two Owners lack read as one person's. */
const each = (owners) => owners.slice(0, 3).map((o) => `${o.name} ${listOf(o.missing)}.`).join(' ') + (owners.length > 3 ? ` ${owners.length - 3} more are not ready either.` : '');

/** Which Owners are sure to get in, whether there is a second way, and why not. */
export async function waysIn(db, { rescue = RESCUE } = {}) {
  const ids = (await svc.activeOwners(db)).map((o) => o.id);
  const rows = ids.length ? await all(db, `SELECT id, email, name, totp_enabled, last_login_at, COALESCE(cardinality(recovery_codes), 0) AS codes
    FROM access_user WHERE id = ANY($1::bigint[]) ORDER BY id`, [ids]) : [];
  const owners = rows.map((o) => {
    const missing = [];
    if (!o.last_login_at) missing.push('has never signed in');
    if (!o.totp_enabled) missing.push('has no two-step sign-in');
    else if (Number(o.codes) < MIN_CODES) missing.push(`has ${count(Number(o.codes), 'recovery code', 'recovery codes')} left and needs at least ${MIN_CODES}`);
    return { id: Number(o.id), name: called(o), ok: !missing.length, codes: Number(o.codes), missing };
  });
  const code = await Promise.resolve(rescue.state(db)).catch(() => ({ code: false }));
  const ready = owners.filter((o) => o.ok);
  const reasons = [];
  if (!ready.length) reasons.push(owners.length ? `No Owner is sure to get in yet: ${each(owners)}` : 'There is no Owner who can sign in.');
  if (!(ready.length >= 2 || code.code)) reasons.push('There is no second way in. A second Owner must sign in with two-step on, or you print an emergency code.');
  return { can: !reasons.length, reasons, owners, code: Boolean(code.code), code_made_at: iso(code.code_made_at) };
}

/** The one place the mode is written. `enforced_at` is the day the reviews count from. */
export async function switchMode(db, mode, { by = null, planId = null } = {}) {
  const now = new Date().toISOString();
  const did = await inTx(db, async (c) => {
    if (planId) {
      /* Two servers run side by side for a minute at every deploy: one of them gets the row. */
      const { rows } = await c.query(`UPDATE access_switch_plan SET status = 'done', decided_at = now() WHERE id = $1 AND status = 'planned' RETURNING id`, [planId]);
      if (!rows.length) return false;
    } else if (mode === 'enforced') await c.query(`UPDATE access_switch_plan SET status = 'done', decided_at = now() WHERE status = 'planned'`);
    await keep(c, 'enforced_at', mode === 'enforced' ? now : null, by);
    await svc.setConfig(c, 'mode', mode, by);
    return true;
  });
  await svc.getConfig(db, { fresh: true });
  return did;
}

/* ═════════════════ what is waiting ═════════════════ */

/* Records that wait for a second person. Before sign-in a form named one of four
   people from a list, so the app cannot tell whether the person who approves today,
   under an account, is the one who typed it. */
export const TYPED = [
  ['cost_entry', 'entered_by', 'needs_second AND approved_by IS NULL AND refused_by IS NULL', 'cost', 'costs', 'record-cost'],
  ['supplier_payment', 'entered_by', 'needs_second AND approved_by IS NULL AND refused_by IS NULL AND undone_by IS NULL', 'payment to a supplier', 'payments to suppliers', 'suppliers'],
  ['car_holding', 'entered_by', 'needs_second AND approved_by IS NULL AND undone_at IS NULL', 'car price', 'car prices', 'record-car'],
  ['car_end', 'entered_by', 'needs_second AND approved_by IS NULL AND undone_at IS NULL', 'car sale', 'car sales', 'record-car'],
  ['statement_import', 'loaded_by', "status = 'waiting'", 'Salik statement', 'Salik statements', 'salik-statement'],
  ['pay_run', 'prepared_by', 'approved_by IS NULL AND dropped_by IS NULL', 'pay run', 'pay runs', 'pay-run'],
  ['pay_rule_version', 'prepared_by', 'approved_by IS NULL AND refused_by IS NULL', 'change of the pay rules', 'changes of the pay rules', 'pay-rules'],
  ['pay_person_term', 'entered_by', 'approved_by IS NULL AND refused_by IS NULL', 'pay term of one driver', 'pay terms of one driver', 'pay-rules'],
  ['service_payment', 'entered_by', 'approved_by IS NULL AND refused_by IS NULL AND undone_by IS NULL', 'end of service payment', 'end of service payments', 'end-of-service'],
  ['work_fact', 'entered_by', 'approved_by IS NULL AND refused_by IS NULL', 'contract or bank detail', 'contract or bank details', 'contracts'],
  ['work_rule', 'set_by', 'approved_by IS NULL AND refused_by IS NULL', 'change of the leave rules', 'changes of the leave rules', 'contracts'],
  ['bank_file_company', 'entered_by', 'approved_by IS NULL AND refused_by IS NULL', 'line of the bank file', 'lines of the bank file', 'contracts'],
  ['ledger_ask', 'entered_by', "approved_by IS NULL AND refused_by IS NULL AND type_code <> 'cash_deposit'", 'cash entry on a driver', 'cash entries on drivers', 'cash-day'],
  /* The same table, another page: api/cash_taken.js. */
  ['ledger_ask', 'entered_by', "approved_by IS NULL AND refused_by IS NULL AND type_code = 'cash_deposit'", 'hand-in Operations took', 'hand-ins Operations took', 'deposits'],
  ['cash_box_move', 'entered_by', 'needs_second AND approved_by IS NULL AND refused_by IS NULL AND undone_by IS NULL', 'payment from the cash box', 'payments from the cash box', 'cash-box'],
  ['garage_second', 'asked_by', 'approved_at IS NULL AND refused_at IS NULL AND dropped_at IS NULL', 'garage bill', 'garage bills', 'garage'],
  ['last_money', 'prepared_by', 'approved_by IS NULL AND refused_by IS NULL', 'last payment to a driver who leaves', 'last payments to drivers who leave', 'leavers'],
  ['investor_fee', 'set_by', 'needs_second AND approved_by IS NULL AND refused_by IS NULL', 'investor amount', 'investor amounts', 'driver-category'],
  ['leave_request', 'asked_by', "answer IS NULL AND taken_at IS NULL AND asked_from = 'office'", 'request for leave', 'requests for leave', 'leave'],
  ['driver_account_split', 'entered_by', 'approved_by IS NULL AND refused_by IS NULL', 'record of a driver to take apart', 'records of drivers to take apart', 'driver-sheet'],
  ['driver_sheet', 'entered_by', 'approved_by IS NULL AND refused_by IS NULL', 'driver sheet', 'driver sheets', 'driver-sheet'],
  ['period_close_ask', 'asked_by', 'ended_at IS NULL', 'month to close', 'months to close', 'month-close'],
  ['fine_notice', 'entered_by', 'decision IS NULL AND withdrawn_at IS NULL', 'fine to decide', 'fines to decide', 'fine'],
  ['accident_share', 'asked_by', 'decision IS NULL', 'part of an accident a driver may pay', 'parts of accidents a driver may pay', 'accidents'],
  ['cost_share s JOIN cost_entry e ON e.id = s.entry_id', 'e.entered_by', "s.bearer = 'driver' AND s.decision IS NULL AND e.refused_by IS NULL AND e.reverses_id IS NULL AND NOT EXISTS (SELECT 1 FROM cost_entry x WHERE x.reverses_id = e.id AND x.refused_by IS NULL)", 'part of a cost a driver may pay', 'parts of costs a driver may pay', 'missing'],
];
/* test/golive.test.mjs holds this list against every file that asks for a second person. */
/** [{ n, words, page }] of records typed under a name, or null when they could not be counted. */
export async function typedWaiting(db) {
  try {
    const rows = await all(db, TYPED.map(([t, who, when], i) => `SELECT ${i} AS i, count(*)::int AS n FROM ${t} WHERE ${when} AND ${who} NOT LIKE '%@%' AND ${who} !~ '(^|\\()account [0-9]+\\)?$'`).join(' UNION ALL '));
    return rows.filter((r) => r.n > 0).sort((a, b) => a.i - b.i).map((r) => ({ n: r.n, words: count(r.n, TYPED[r.i][3], TYPED[r.i][4]), page: TYPED[r.i][5] }));
  } catch { return null; }
}

/* ═════════════════ people ═════════════════ */

/** Per person: the newest link, how it was sent, the mobile it can go to. */
export async function peopleState(db, { owner = true } = {}) {
  const [links, sends, phones] = await Promise.all([
    all(db, `SELECT DISTINCT ON (user_id) user_id, purpose, expires_at, used_at, created_at FROM access_link ORDER BY user_id, created_at DESC, expires_at DESC`),
    all(db, `SELECT DISTINCT ON (user_id, via) user_id, via, status, sent_at FROM access_link_send ORDER BY user_id, via, sent_at DESC, id DESC`),
    all(db, 'SELECT id, email_norm, status, phone, phone_verified_at FROM access_user')]);
  const out = {};
  for (const p of phones) out[Number(p.id)] = { link: null, sent: {}, mobile: textable(p, owner) ? mobileWords(p.phone) : null };
  for (const l of links) {
    const o = out[Number(l.user_id)]; if (!o) continue;
    o.link = { purpose: l.purpose, made_at: iso(l.created_at), ends_at: iso(l.expires_at), used: Boolean(l.used_at), live: !l.used_at && new Date(l.expires_at).getTime() > Date.now() };
  }
  for (const s of sends) { const o = out[Number(s.user_id)]; if (o) o.sent[s.via] = { ok: s.status === 'sent', at: iso(s.sent_at) }; }
  return out;
}
/* A link may be texted to a mobile the person confirmed, to the one that is their
   sign-in name, or — before the account was ever opened — to the one the invitation
   was given. A number somebody else typed on an account in use is not the person's:
   a reset sent there would hand the account over. The invitation's number is an
   Owner's to use: an Access admin could type a number of their own next to somebody's
   e-mail address, wait until the Owner had approved the role, and be sent the link. */
const textable = (u, owner) => (u.phone && (u.phone_verified_at || (owner && u.status === 'invited') || u.email_norm === `+${u.phone}`) ? u.phone : null);

/** The day that is set, for a page that is not signed in: { at, message } or null. */
export async function planNotice(db) {
  const [p] = await all(db, `SELECT at, message FROM access_switch_plan WHERE status = 'planned' LIMIT 1`).catch(() => []);
  return p ? { at: iso(p.at), message: p.message || usualMessage(p.at) } : null;
}

/* ═════════════════ where things stand ═════════════════ */

/* The jobs of the company in the words people use, and the role for each. */
const JOBS = [
  { id: 'cash', title: 'Takes cash from drivers', roles: ['CLK', 'FIN'] },
  { id: 'pay', title: 'Does the pay and the money', roles: ['FIN'] },
  { id: 'approve', title: 'Approves next to the finance manager', roles: ['MGT'] },
  { id: 'hr', title: 'Keeps the drivers\u2019 papers (HR)', roles: ['HRO'] },
  { id: 'ops', title: 'Runs the day (operations)', roles: ['OPS'] },
  { id: 'dispatch', title: 'Sends the cars out (dispatch)', roles: ['DSP'] },
  { id: 'garage', title: 'Looks after the cars (garage)', roles: ['TEC'] },
  { id: 'safety', title: 'Safety and accidents', roles: ['SAF'] },
];
/* What needs two different people. With one person holding it, nothing that person enters can be approved. */
const TWO = [
  { cap: 'cost.approve', what: 'costs, payments and pay' },
  { cap: 'cash.import.commit', what: 'a cash sheet that was imported' },
  { cap: 'identity.merge', what: 'putting two records of one driver together' },
  { cap: 'driver.charge', what: 'a cost a driver pays part of' },
];
const SKIPS = ['screens', ...JOBS.map((j) => `job:${j.id}`)];

export async function readiness(db, { rescue = RESCUE, me = null, owner = true, now = Date.now(), canSend = waysToSend({ email: 'a@example.test', phone: '971501234567' }) } = {}) {
  const cfg = await svc.getConfig(db, { fresh: true });
  const [ways, users, grants, custom, teams, devices, state, typed, plans, asks] = await Promise.all([
    waysIn(db, { rescue }), svc.listUsers(db), svc.listGrants(db, {}), svc.customRoles(db), svc.listTeams(db), svc.listDevices(db), peopleState(db, { owner }), typedWaiting(db),
    all(db, `SELECT id, at, message, status, why, decided_at FROM access_switch_plan ORDER BY (status = 'planned') DESC, id DESC LIMIT 1`),
    all(db, `SELECT id, name, contact, times, asked_at, last_at FROM access_account_ask WHERE handled_at IS NULL ORDER BY last_at DESC LIMIT 100`)]);
  const skips = new Set(Array.isArray(cfg.ready_skip) ? cfg.ready_skip : []);
  const people = users.filter((u) => ['invited', 'active'].includes(u.status));
  /* The roles a person has or will have without anybody else doing something. */
  const roleOf = (code) => ROLE[code] || custom[code] || null;
  const held = new Map(people.map((u) => [u.id, []])); const waits = new Map(people.map((u) => [u.id, []]));
  for (const g of grants) {
    if (g.expires_at && new Date(g.expires_at).getTime() <= now) continue;
    const to = g.user_id ? [g.user_id] : (teams.find((t) => t.id === g.team_id)?.members || []);
    for (const id of to) (g.status === 'active' ? held : waits).get(id)?.push(g.role_code);
  }
  const holds = (map, u, codes) => (map.get(u.id) || []).some((c) => codes.includes(c) || codes.includes(custom[c]?.basedOn));
  const isOwner = (u) => (held.get(u.id) || []).includes('OWN');
  const caps = (u) => new Set((held.get(u.id) || []).flatMap((c) => roleOf(c)?.caps || []));
  const rows = [];
  const row = (id, state, title, text, more = {}) => rows.push({ id, state, title, text, ...more });

  const best = ways.owners.find((o) => o.ok);
  row('owner', best ? 'done' : 'todo', 'An Owner who can always get in',
    best ? `${best.name} has signed in with two-step sign-in on and has ${best.codes} recovery codes left.`
      : ways.owners.length ? each(ways.owners) : 'Nobody is an Owner yet.', { people: ways.owners });
  const two = ways.owners.filter((o) => o.ok).length >= 2;
  const second = ways.owners.filter((o) => !o.ok && best);
  row('second', two || ways.code ? 'done' : 'todo', 'A second way in, if that phone is lost',
    two ? `${listOf(ways.owners.filter((o) => o.ok).map((o) => o.name))} can each get in.`
      : ways.code ? `An emergency code was printed${ways.code_made_at ? ` on ${dayOf(ways.code_made_at)}` : ''}. Keep it on paper, in a safe place.`
        : `Print an emergency code, or let a second Owner sign in with two-step on.${second.length ? ` ${second.map((o) => `${o.name} ${listOf(o.missing)}.`).join(' ')}` : ''}`, { code: ways.code });

  const jobs = JOBS.map((j) => {
    const has = people.filter((u) => holds(held, u, j.roles)); const soon = people.filter((u) => !has.includes(u) && holds(waits, u, j.roles));
    const skip = skips.has(`job:${j.id}`);
    return { id: j.id, title: j.title, role: j.roles[0], roleName: ROLE[j.roles[0]].name, state: has.length ? 'done' : skip ? 'skip' : 'todo',
      text: has.length ? listOf(has.map(called), 4) : soon.length ? `${listOf(soon.map(called), 3)}, once an Owner approves it` : skip ? 'An Owner does this' : 'Nobody yet' };
  });
  const alone = TWO.map((t) => ({ ...t, who: people.filter((u) => caps(u).has(t.cap)) })).filter((t) => t.who.length < 2)
    .map((t) => (t.who.length ? `Only ${called(t.who[0])} can approve ${t.what}, so nothing they enter themselves can be approved.` : `Nobody can approve ${t.what}.`));
  const open = jobs.filter((j) => j.state === 'todo');
  row('jobs', open.length || alone.length ? 'todo' : 'done', 'Every job has a person',
    open.length ? `Nobody yet for: ${listOf(open.map((j) => j.title.toLowerCase().replace('(hr)', '(HR)')), 8)}.` : alone.length ? 'Every job has a person, but one more is needed to approve.' : 'Every job has a person, and there are two for everything that needs two.', { jobs, alone });

  const on = cfg.mode === 'enforced'; const staff = people.filter((u) => !isOwner(u));
  const not = people.filter((u) => !u.last_login_at);
  row('people', !staff.length || not.length ? 'todo' : 'done', 'Everybody has signed in once',
    !staff.length && !not.length ? `Nobody but the Owner has an account yet. Invite the others${on ? '' : ' while sign-in is optional'}.`
      : not.length ? `${people.length - not.length} of ${people.length} have. Not yet: ${listOf(not.map(called), 8)}.` : `All ${people.length} have signed in.`,
    { not: not.map((u) => ({ id: u.id, name: called(u), signin: nameOfSignin(u.email), ...state[u.id] })), all: people.length });

  const screens = devices.filter((d) => !d.revoked_at); const dark = screens.filter((d) => !d.last_seen_at);
  row('screens', dark.length ? 'todo' : screens.length ? 'done' : skips.has('screens') ? 'skip' : 'todo', 'Screens on the wall',
    dark.length ? `Not opened with its own link yet: ${listOf(dark.map((d) => d.name))}.`
      : screens.length ? `${count(screens.length, 'screen has', 'screens have')} opened with a link of ${screens.length === 1 ? 'its' : 'their'} own: ${listOf(screens.map((d) => d.name))}.`
        : skips.has('screens') ? 'You have none.' : `A screen that shows the app without a link of its own ${on ? 'asks for a password now' : 'will ask for a password on the day'}. Give each one its own link${on ? '' : ' first'}.`);

  const t = cfg.send_test || {}; const mailOk = t.email?.ok; const textOk = t.text?.ok;
  const say = (k, can, name) => (!can ? `${name} is not set up in this app` : t[k] ? (t[k].ok ? `${name} works, tested ${dayOf(t[k].at)}` : `the last ${name === 'E-mail' ? 'e-mail' : 'text'} did not leave (${dayOf(t[k].at)}): ${t[k].why}`) : `${name === 'E-mail' ? 'e-mail' : 'texting'} is not tested yet`);
  const sending = [say('email', canSend.email, 'E-mail'), say('text', canSend.text, 'Texting')];
  row('send', mailOk && canSend.email && (textOk || !canSend.text) ? 'done' : 'todo', 'E-mails and texts leave the app',
    `${sending.map((s) => s[0].toUpperCase() + s.slice(1)).join('. ')}.${canSend.email ? '' : ' Links cannot be sent by e-mail until your developer sets it up; you can print them instead.'}`, { ways: canSend });

  row('typed', typed == null || typed.length ? 'todo' : 'done', 'Nothing old is waiting for a second person',
    typed == null ? 'These could not be counted just now. Open the page again.'
      : typed.length ? `Waiting: ${listOf(typed.map((x) => x.words), 12)}. They were entered under a typed name, so the app cannot tell whether the person who approves them is the same one. ${on ? 'Only an Owner approves them now; anybody who may answer them can turn them down.' : 'Approve them or turn them down before the day; from that day on only an Owner approves them.'}`
        : 'No record waits that was entered under a typed name.', { typed: typed || [] });

  row('public', 'done', 'What stays open to everybody',
    'The driver list for your other website stays public, as you decided: each driver\u2019s name, photo, earnings and place in the ranking. The page a driver opens for themselves, when you turn it on, asks for a code sent to their mobile. The guide for staff opens for everybody too. Everything else asks for an account.');

  const todo = rows.filter((r) => r.state === 'todo');
  const plan = plans[0];
  const since = cfg.enforced_at || null;
  const left = `${count(todo.length, 'thing is', 'things are')} still open below`;
  const first = on ? `Sign-in is required${since ? ` since ${whenOf(since)}` : ''}. ${people.length - not.length} of ${people.length} people have signed in.`
    : !ways.can ? `Sign-in cannot be required yet. ${ways.reasons[0]}`
      : plan?.status === 'planned' ? `Sign-in will be required from ${whenOf(plan.at)}. ${todo.length ? `${left[0].toUpperCase()}${left.slice(1)}.` : 'Everything is ready.'}`
        : todo.length ? `You can require sign-in, but ${left}.` : 'Everything is ready. Choose the day.';
  return { mode: cfg.mode, pinned: process.env.ACCESS_MODE === 'enforced', enforced_at: since, now: new Date(now).toISOString(), can: ways.can, reasons: ways.reasons, first, rows,
    plan: plan ? { at: iso(plan.at), message: plan.message, usual: usualMessage(plan.at), status: plan.status, why: plan.why, decided_at: iso(plan.decided_at), warnings: dayWarnings(plan.at, now) } : null,
    asks: asks.map((a) => ({ id: Number(a.id), name: a.name, contact: nameOfSignin(a.contact), times: a.times, at: iso(a.last_at), account: users.find((u) => [a.contact, `+${a.contact}`].includes(u.email_norm))?.id ?? null })),
    call: cfg.guide_call || '', after: on && since ? await afterSwitch(db, since, people, state, now, me) : null };
}

/* The seven days after: who has been in, who tried and could not, who has not come. */
const WHY = { 'auth.login_failed': 'wrong password', 'auth.code_failed': 'wrong code from the two-step app', 'auth.login_refused': 'the account is suspended or closed' };
async function afterSwitch(db, since, people, state, now, me) {
  if (new Date(now).getTime() - new Date(since).getTime() > 7 * DAY) return null;
  const tries = await all(db, `SELECT subject_type, subject_id, action, count(*)::int AS n, max(at) AS last FROM access_audit
     WHERE at >= $1 AND action = ANY($2::text[]) GROUP BY 1, 2, 3 ORDER BY last DESC`, [since, Object.keys(WHY)]);
  /* Somebody who was signed in when the switch was pressed is in, and need not type the password again.
     `me` is reading this page now; a session is written down once a minute. */
  const used = new Set((await all(db, 'SELECT DISTINCT user_id FROM access_session WHERE user_id IS NOT NULL AND last_seen_at >= $1', [since])).map((r) => Number(r.user_id)));
  const seen = (u) => u.id === me || used.has(u.id) || (u.last_login_at && new Date(u.last_login_at).getTime() >= new Date(since).getTime());
  const failed = [];
  for (const u of people) {
    const mine = tries.filter((t) => t.subject_type === 'user' && Number(t.subject_id) === u.id && (!u.last_login_at || new Date(t.last) > new Date(u.last_login_at)));
    if (mine.length) failed.push({ id: u.id, name: called(u), n: mine.reduce((a, t) => a + t.n, 0), last: iso(mine[0].last), why: listOf([...new Set(mine.map((t) => WHY[t.action]))]), ...state[u.id] });
  }
  return { since, until: new Date(new Date(since).getTime() + 7 * DAY).toISOString(), signed: people.filter(seen).length, of: people.length, failed,
    strangers: tries.filter((t) => t.subject_type !== 'user').reduce((a, t) => a + t.n, 0),
    not: people.filter((u) => !seen(u) && !failed.some((f) => f.id === u.id)).map((u) => ({ id: u.id, name: called(u), signin: nameOfSignin(u.email), never: !u.last_login_at, ...state[u.id] })) };
}

/* ═════════════════ the day, every minute ═════════════════ */

const base = () => String(get('PUBLIC_URL', '') || '').replace(/\/+$/, '');
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
async function mail(to, { subject, lines, open, path }, { mailHttp, idem }) {
  const key = get('RESEND_API_KEY', '');
  if (!mailHttp && !key) return { ok: false, off: true, error: 'E-mail is not set up in this app.' };
  const url = base() ? `${base()}${path}` : null;
  return resendSend({ http: mailHttp || realHttp, key, from: get('REPORT_FROM', 'Ecosine Fleet <reports@ecosine.ae>'), to, subject, idem,
    text: `${lines.join('\n\n')}${url ? `\n\n${open}: ${url}` : ''}\n`, html: `${lines.map((l) => `<p>${esc(l)}</p>`).join('')}${url ? `<p><a href="${esc(url)}">${esc(open)}</a></p>` : ''}` })
    .catch((e) => ({ ok: false, error: String(e?.message || e).slice(0, 200) }));
}
const byMail = (owners) => owners.filter((o) => svc.validEmail(o.email));

/** Once a minute (server.js): the day, if it has come, and the roles an Owner must be told about. */
export async function goliveSweep(db, { log = { info() {}, warn() {} }, mailHttp, rescue = RESCUE, now = new Date() } = {}) {
  const out = { switched: false, stopped: null, told: 0 };
  const [plan] = await all(db, `SELECT id, at, set_by FROM access_switch_plan WHERE status = 'planned' AND at <= $1`, [now.toISOString()]);
  if (plan) {
    const owners = byMail(await svc.activeOwners(db)); const late = now.getTime() - new Date(plan.at).getTime() > DAY;
    const ways = await waysIn(db, { rescue });
    /* Down for more than a day: the office has had a day nobody was warned about, so nobody is surprised a day later. */
    const why = late ? 'The app was not running at the time you set.' : ways.can ? null : ways.reasons.join(' ');
    if (!why) out.switched = await switchMode(db, 'enforced', { by: plan.set_by, planId: plan.id });
    else out.stopped = (await all(db, `UPDATE access_switch_plan SET status = 'stopped', why = $2, decided_at = now() WHERE id = $1 AND status = 'planned' RETURNING id`, [plan.id, why])).length ? why : null;
    if (out.switched || out.stopped) {
      await appendAudit(db, { actorLabel: 'the day that was set', action: out.switched ? 'access.mode_required_on_the_day' : 'access.mode_day_stopped', subjectType: 'config', detail: { at: iso(plan.at), ...(why ? { why } : {}) } })
        .catch((e) => log.warn('access', 'audit of the day failed', { err: String(e).slice(0, 160) }));
      const m = out.switched
        ? { subject: 'FleetMirror now asks everybody to sign in', lines: [`Since ${whenOf(now)} everybody needs an account to open FleetMirror, as you set.`, 'The page below shows who has signed in and who could not. If something is wrong, any Owner can make sign-in optional again there with one button.'] }
        : { subject: 'Sign-in was not made required', lines: [`You had set ${whenOf(plan.at)} as the time from which everybody must sign in. It did not happen: ${why}`, 'Everybody can still open FleetMirror as before. Put this right, then choose a new day.'] };
      for (const o of owners) await mail(o.email, { ...m, open: 'Open the page', path: '/#access/ready' }, { mailHttp, idem: `golive-${plan.id}-${out.switched ? 'on' : 'off'}-${o.id}` });
    }
  }
  out.told = await tellOwners(db, { log, mailHttp, now });
  return out;
}

/* A role that waits for another Owner waited in silence: they found it if they
   opened Approvals. And while sign-in is optional an Owner gives any role alone, and
   an Access admin gives an ordinary one alone (§17.2 points 6 and 7): the others
   are told of both, in one message a minute at most, however many there are. */
async function tellOwners(db, { log, mailHttp, now }) {
  const rows = await all(db, `SELECT g.id, g.role_code, g.status, g.granted_by, g.user_id, u.name, u.email, b.name AS by_name, b.email AS by_email, t.name AS team
     FROM access_grant g LEFT JOIN access_user u ON u.id = g.user_id LEFT JOIN access_team t ON t.id = g.team_id LEFT JOIN access_user b ON b.id = g.granted_by
    WHERE g.told_at IS NULL AND g.granted_by IS NOT NULL AND g.approved_by IS NULL AND g.status IN ('pending', 'active') AND g.created_at <= $1::timestamptz - interval '60 seconds' ORDER BY g.id LIMIT 500`, [now.toISOString()]);
  if (!rows.length) return 0;
  const owners = byMail(await svc.activeOwners(db)); const custom = await svc.customRoles(db);
  const ids = new Set(owners.map((o) => o.id)); let told = 0; let failed = false;
  for (const o of owners) {
    const mine = rows.filter((g) => Number(g.granted_by) !== o.id && Number(g.user_id) !== o.id);
    const line = (g) => `${ROLE[g.role_code]?.name || custom[g.role_code]?.name || 'A role'} for ${g.team ? `the team ${g.team}` : g.name ? `${g.name} (${nameOfSignin(g.email)})` : nameOfSignin(g.email)}, from ${g.by_name || nameOfSignin(g.by_email)}`;
    const wait = mine.filter((g) => g.status === 'pending');
    const given = mine.filter((g) => g.status === 'active' && (roleIsSensitive(ROLE[g.role_code] || custom[g.role_code]) || !ids.has(Number(g.granted_by))));
    if (!wait.length && !given.length) continue;
    const lines = [];
    if (wait.length) lines.push(`${count(wait.length, 'role waits', 'roles wait')} for you to approve:`, ...wait.slice(0, 40).map(line));
    if (given.length) lines.push(`Given without a second person:`, ...given.slice(0, 40).map(line), 'If one of these is not right, open Access and take the role away.');
    const r = await mail(o.email, { subject: wait.length ? `${count(wait.length, 'role waits', 'roles wait')} for you in FleetMirror` : 'New roles were given in FleetMirror', lines, open: wait.length ? 'Open Approvals' : 'Open Access', path: wait.length ? '/#access/approvals' : '/#access/people' },
      { mailHttp, idem: `grants-${o.id}-${rows[rows.length - 1].id}` });
    if (r.ok) told += 1; else if (!r.off) { failed = true; log.warn('access', 'an Owner was not told of a waiting role', { err: String(r.error).slice(0, 160) }); }
  }
  /* Tried again next minute, for an hour; after that the page still says it. */
  await db.query(`UPDATE access_grant SET told_at = now() WHERE id = ANY($1::bigint[]) ${failed ? "AND created_at < now() - interval '1 hour'" : ''}`, [rows.map((r) => r.id)]);
  return told;
}

/* ═════════════════ a link for one person ═════════════════ */

const pause = (ms) => new Promise((r) => { setTimeout(r, ms); });
/** How many texts one sign-in link is billed as. The words are send_link.js's; the link is most of it. */
export const textParts = () => { const n = 64 + base().length + '/signin#invite='.length + 43; return n <= 160 ? 1 : Math.ceil(n / 153); };

/** Makes a link for `target` and sends it by the ways asked. → { refuse } or { sent, link? }.
    `link` is there only for an Owner who did not ask for it to be sent (`via: true` sends it
    the usual way and shows it to nobody). */
export async function issueLink(db, { fm, owner, target, via: asked = null, mailHttp, smsSend = sendSms, hours = null }) {
  if (target.status === 'offboarded') return { status: 409, error: 'offboarded', refuse: 'This person has left the company.' };
  if (target.status === 'suspended') return { status: 409, error: 'suspended', refuse: 'This account is suspended. Reinstate it first, then send a link.' };
  if (!owner) {
    const theirs = (await svc.heldOrWaiting(db, target.id)).map((g) => g.role_code);
    const custom = await svc.customRoles(db);
    if (theirs.some((c) => c === 'OWN' || (ROLE[c] || custom[c])?.caps?.includes('access.manage'))) {
      return { status: 403, error: 'ceiling', refuse: 'Only an Owner can send a new link to an Owner or an Access admin.' };
    }
  }
  const p = await svc.getPhone(db, target.id); const show = owner && asked !== true; const via = Array.isArray(asked) ? asked : null;
  const phone = textable({ ...target, phone: p.phone, phone_verified_at: p.verifiedAt }, owner);
  const can = waysToSend({ email: target.email, phone });
  const ok = { email: can.email || Boolean(mailHttp && svc.validEmail(target.email)), text: can.text || Boolean(smsSend !== sendSms && phone) };
  const want = (via || (show ? [] : [ok.email || !ok.text ? 'email' : 'text'])).filter((v) => ['email', 'text'].includes(v));
  const go = want.filter((v) => ok[v]);
  const why = go.length === want.length ? null : want.filter((v) => !ok[v]).map((v) => (v === 'email'
    ? (svc.validEmail(target.email) ? can.why || 'E-mail is not set up in this app.' : 'They have no e-mail address.')
    : phone ? can.why || 'Texting is not set up in this app.' : 'There is no mobile they confirmed.')).join(' ');
  /* Nothing would leave and nobody may be shown it: the link they have now stays good. */
  if (!show && !go.length) return { status: 409, error: 'cannot_send', refuse: `Nothing was sent. ${why} An Owner can print the link instead.` };
  const purpose = target.status === 'invited' ? 'invite' : 'reset'; const h = hours || (purpose === 'invite' ? 7 * 24 : 24);
  const token = await svc.createLink(db, target.id, purpose, fm.user.id, h);
  const send = (ways) => sendLink(db, { user: target, phone, purpose, token, hours: h, byId: fm.user.id, byName: fm.user.name || null, via: ways, mailHttp, smsSend });
  const sent = go.length ? await send(go) : { email: null, text: null };
  /* Resend takes a couple of messages a second and refuses the next one. Tried once
     more with the SAME link: a new one would end the link that was just texted. */
  if (sent.email === 'failed') { await pause(mailHttp ? 0 : 1200); sent.email = (await send(['email'])).email; }
  /* Nobody holds it, so it may not stay open. */
  if (!show && ![sent.email, sent.text].includes('sent')) {
    await db.query('UPDATE access_link SET used_at = now() WHERE user_id = $1 AND purpose = $2 AND used_at IS NULL', [target.id, purpose]);
    return { status: 502, error: 'not_sent', refuse: `It did not leave, so the link was ended. Try again in a few minutes${owner ? '' : ', or ask an Owner to print it'}.` };
  }
  return { purpose, hours: h, sent: { email: sent.email, text: sent.text, why }, ...(show ? { link: `/signin#${purpose}=${token}` } : {}) };
}

/* ═════════════════ the addresses ═════════════════ */

/** What this app can send at all, whoever it is for. */
export const appSends = ({ mailHttp, smsSend = sendSms } = {}) => { const w = waysToSend({ email: 'a@example.test', phone: '971501234567' }); return { email: w.email || Boolean(mailHttp), text: w.text || smsSend !== sendSms }; };

export function goliveRoutes(app, { db, layer, wrap, log, audit, fail, noStore, manager, isOwner, grantDecision, parseFleets, parseExpiry, smsSend = sendSms, mailHttp, rescue = RESCUE }) {
  const canSend = () => appSends({ mailHttp, smsSend });
  const ownerOnly = (req, res, o) => { const fm = manager(req, res, o); if (fm && !isOwner(fm)) { fail(res, 403, 'not_allowed', 'Only an Owner does this.'); return null; } return fm; };

  app.get('/api/access/ready', wrap(async (req, res) => {
    const fm = manager(req, res); if (!fm) return undefined;
    noStore(res);
    return res.json({ ...(await readiness(db, { rescue, me: fm.user?.id ?? null, owner: isOwner(fm), canSend: canSend() })), owner: isOwner(fm), text_parts: textParts() });
  }));

  app.post('/api/access/ready/skip', wrap(async (req, res) => {
    const fm = ownerOnly(req, res, { write: true }); if (!fm) return undefined;
    const id = String(req.body?.id || '');
    if (!SKIPS.includes(id)) return fail(res, 400, 'bad_line', 'That line cannot be left out.');
    const cfg = await svc.getConfig(db, { fresh: true }); const now = new Set(Array.isArray(cfg.ready_skip) ? cfg.ready_skip : []);
    if (req.body?.on === false) now.delete(id); else now.add(id);
    await keep(db, 'ready_skip', [...now], fm.user.id); await svc.getConfig(db, { fresh: true });
    await audit(req, 'access.ready_line', 'config', null, { id, not_needed: req.body?.on !== false });
    return res.json({ ok: true });
  }));

  app.post('/api/access/ready/code', wrap(async (req, res) => {
    const fm = ownerOnly(req, res, { write: true, stepup: true }); if (!fm) return undefined;
    noStore(res);
    const { code } = await rescue.make(db, { by: fm.user.id });
    return res.json({ ok: true, code });
  }));

  app.post('/api/access/ready/test', wrap(async (req, res) => {
    const fm = ownerOnly(req, res, { write: true }); if (!fm) return undefined;
    const via = req.body?.via === 'text' ? 'text' : 'email'; let r;
    if (via === 'email') {
      if (!svc.validEmail(fm.user.email)) return fail(res, 409, 'no_address', 'Your account has no e-mail address.');
      r = await mail(fm.user.email, { subject: 'A test from FleetMirror', lines: ['This is the test you asked for. E-mails from FleetMirror reach you.'], open: 'Open FleetMirror', path: '/' }, { mailHttp, idem: `golive-test-${fm.user.id}-${Date.now()}` });
    } else {
      const p = await svc.getPhone(db, fm.user.id);
      if (!p.phone || !(p.verifiedAt || `+${p.phone}` === fm.user.email_norm)) return fail(res, 409, 'no_mobile', 'Add and confirm your own mobile first, on your account page.');
      if (!canSend().text) r = { ok: false, error: 'Texting is not set up in this app.' };
      else { const s = await smsSend({ to: p.phone, text: 'FleetMirror: this is the test you asked for. Texts reach you.', type: 'transactional' }).catch((e) => ({ ok: false, error: String(e?.message || e) })); r = { ok: s?.ok !== false, error: s?.detail || s?.error }; }
    }
    const cfg = await svc.getConfig(db, { fresh: true });
    await keep(db, 'send_test', { ...(cfg.send_test || {}), [via]: { ok: Boolean(r.ok), at: new Date().toISOString(), why: r.ok ? null : String(r.error || 'no reason given').slice(0, 160) } }, fm.user.id);
    await svc.getConfig(db, { fresh: true });
    await audit(req, 'access.send_test', 'config', null, { via, ok: Boolean(r.ok) });
    return r.ok ? res.json({ ok: true, to: via === 'email' ? fm.user.email : 'your mobile' }) : fail(res, 502, 'not_sent', `It did not leave: ${r.error || 'no reason was given'}`);
  }));

  /* ── the day ── */
  app.post('/api/access/plan', wrap(async (req, res) => {
    const fm = ownerOnly(req, res, { write: true, stepup: true }); if (!fm) return undefined;
    if (req.body?.cancel) {
      const gone = await all(db, `UPDATE access_switch_plan SET status = 'cancelled', decided_at = now() WHERE status = 'planned' RETURNING id`);
      if (gone.length) await audit(req, 'access.mode_day_cancelled', 'config', null, {});
      return res.json({ ok: true, plan: null });
    }
    const cfg = await svc.getConfig(db, { fresh: true });
    if (cfg.mode === 'enforced') return fail(res, 409, 'already', 'Sign-in is required already.');
    const at = new Date(String(req.body?.at || ''));
    if (Number.isNaN(at.getTime())) return fail(res, 400, 'bad_day', 'Choose a day and a time.');
    if (at.getTime() < Date.now() + 5 * 60_000) return fail(res, 400, 'bad_day', 'Choose a time that is still to come. To switch now, use the button above.');
    if (at.getTime() > Date.now() + 120 * DAY) return fail(res, 400, 'bad_day', 'Choose a day in the next four months.');
    const message = String(req.body?.message || '').replace(/\s+/g, ' ').trim();
    if (message.length > 300) return fail(res, 400, 'long', 'Keep the message under 300 characters.');
    const own = message && message !== usualMessage(at) ? message : null;
    await inTx(db, async (c) => {
      await c.query(`UPDATE access_switch_plan SET status = 'cancelled', decided_at = now() WHERE status = 'planned'`);
      await c.query('INSERT INTO access_switch_plan (at, message, set_by) VALUES ($1, $2, $3)', [at.toISOString(), own, fm.user.id]);
    });
    await audit(req, 'access.mode_day_set', 'config', null, { at: at.toISOString(), message: own });
    return res.json({ ok: true, plan: { at: at.toISOString(), message: own || usualMessage(at) }, warnings: dayWarnings(at) });
  }));

  /* ── a visitor with no account ──
     Every visitor gets the same answer, whether the address has an account, asked
     before, or is one of too many: the answer must not tell who works here. */
  const asked = new Map();
  app.post('/api/access/ask', wrap(async (req, res) => {
    noStore(res);
    const name = String(req.body?.name || '').replace(/\s+/g, ' ').trim(); const typed = String(req.body?.contact || '').trim();
    const contact = uaeMobile(typed) || (svc.validEmail(typed) ? svc.normEmail(typed) : null);
    if (name.length < 2 || name.length > 80) return fail(res, 400, 'name', 'Write your name.');
    if (!contact || contact.length > 160) return fail(res, 400, 'contact', 'Write your e-mail address, or a UAE mobile like 050 123 4567.');
    const now = Date.now(); const from = clientKey(req).key;
    const times = (key) => {
      const t = asked.get(key); const n = t && now - t.at < 15 * 60_000 ? t.n + 1 : 1;
      asked.delete(key); asked.set(key, { n, at: n === 1 ? now : t.at });
      if (asked.size > 5000) asked.delete(asked.keys().next().value);
      return n;
    };
    const n = times(`${from} ${contact}`); const office = times(from);
    /* FIVE FROM ONE PERSON, SIXTY FROM ONE OFFICE. Counted by the address alone, the
       sixth colleague of a morning was told "you have asked several times, the Owners
       have what you sent", which was true of neither (review, 2026-12-28). */
    if (n > 5) return res.json({ ok: true, detail: 'You have asked already. If no link comes, ask an Owner yourself.' });
    if (office > 60) return fail(res, 429, 'slow_down', 'Too many requests came from this office just now, so this one was not kept. Try again in fifteen minutes, or ask an Owner.');
    const [{ n: open }] = await all(db, 'SELECT count(*)::int AS n FROM access_account_ask WHERE handled_at IS NULL');
    await db.query(open < 200
      ? `INSERT INTO access_account_ask (name, contact) VALUES ($1, $2) ON CONFLICT (contact) WHERE handled_at IS NULL DO UPDATE SET times = access_account_ask.times + 1, last_at = now()`
      : `UPDATE access_account_ask SET times = times + 1, last_at = now() WHERE contact = $2 AND handled_at IS NULL AND $1::text IS NOT NULL`, [name, contact]);
    /* Full: the same words whether this contact had asked before or not. */
    if (open >= 200) return res.json({ ok: true, detail: 'Very many requests are waiting, so a new one may not be kept. Ask an Owner for a link yourself.' });
    return res.json({ ok: true, detail: 'Thank you. The Owners have your request and will send you a link.' });
  }));
  app.post('/api/access/asks/:id', wrap(async (req, res) => {
    const fm = manager(req, res, { write: true }); if (!fm) return undefined;
    const how = req.body?.how === 'invited' ? 'invited' : 'dismissed';
    const [r] = await all(db, `UPDATE access_account_ask SET handled_at = now(), handled_by = $2, handled_how = $3 WHERE id = $1 AND handled_at IS NULL RETURNING id`, [Number(req.params.id) || 0, fm.user.id, how]);
    if (!r) return fail(res, 404, 'not_found', 'Somebody has dealt with that one already.');
    await audit(req, 'access.ask_handled', 'ask', Number(r.id), { how });
    return res.json({ ok: true });
  }));

  /* ── the staff guide: the one line that is the company's own ── */
  app.get('/api/access/guide', wrap(async (_req, res) => { noStore(res); return res.json({ call: (await svc.getConfig(db)).guide_call || '' }); }));
  app.post('/api/access/guide', wrap(async (req, res) => {
    const fm = ownerOnly(req, res, { write: true }); if (!fm) return undefined;
    const call = String(req.body?.call || '').replace(/\s+/g, ' ').trim();
    if (call.length > 160) return fail(res, 400, 'long', 'Keep it under 160 characters.');
    await keep(db, 'guide_call', call || null, fm.user.id); await svc.getConfig(db, { fresh: true });
    await audit(req, 'access.guide_line', 'config', null, { call });
    return res.json({ ok: true, call });
  }));

  /* ── invite many ── */
  const file = express.raw({ type: ['application/octet-stream', 'text/csv', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'], limit: '2mb' });
  app.post('/api/access/invites/read', file, wrap(async (req, res) => {
    const fm = manager(req, res, { write: true }); if (!fm) return undefined;
    noStore(res);
    const buf = Buffer.isBuffer(req.body) ? req.body : Buffer.from(String(req.body?.text || ''), 'utf8');
    const t = readTable(buf, { sheet: req.query.sheet ? String(req.query.sheet) : null });
    if (t.refused) return fail(res, 400, 'unreadable', Buffer.isBuffer(req.body) ? t.refused : 'Paste the list first, one person on each line.');
    const r = readPeople(t.rows, { fleets: await svc.allFleets(db) });
    if (r.refused) return fail(res, 400, 'unreadable', r.refused);
    return res.json({ ok: true, sheet: t.sheet, sheets: t.sheets, ...r });
  }));

  /* The same reading for the check and for the save: what was typed is read again
     here, never taken from the page as already good. */
  const judge = async (c, fm, body, ctx) => {
    const fleets = await svc.allFleets(db);
    const roles = [...ROLES, ...Object.values(ctx.custom)];
    const list = (Array.isArray(body?.people) ? body.people : Array.isArray(body?.body)
      ? peopleOf(body.body.slice(0, MAX_ROWS + 1), body.columns || {}, { roles, fleets, words: body.words || {} }) : []).slice(0, MAX_ROWS + 1);
    const taken = new Map(); const out = [];
    const ends = body?.ends_at || null; const reason = String(body?.reason || '').trim();
    for (const [i, p] of list.entries()) {
      const role = p.role || roleFor(p.said, roles)?.code || null;
      const r = await decide(c, fm, { n: Number(p.n) || i + 1, name: p.name, email: p.email, mobile: p.mobile,
        grants: [{ role, said: p.said, fleets: parseFleets(p.fleets), expires_at: (roles.find((x) => x.code === role)?.timeboxed ? ends : null) }] },
      { grantDecision, parseExpiry, ctx, reason, taken });
      if (!r.name) r.problems.push('No name.');
      if (p.fleetSaid) r.problems.push(`We do not know the fleet "${p.fleetSaid}". Leave it empty for every fleet.`);
      out.push({ ...r, said: p.said || '', fleetSaid: p.fleetSaid ? String(p.fleetSaid).slice(0, 60) : null, sure: p.sure !== false, role });
    }
    return { out, reason };
  };
  const shown = (r, now) => ({ n: r.n, name: r.name, email: r.email, mobile: r.phone ? mobileWords(r.phone) : r.typedMob || null, signin: nameOfSignin(r.signin), role: r.role, said: r.said, sure: r.sure,
    fleets: r.grants[0]?.fleets || null, fleetSaid: r.fleetSaid || null, starts: r.grants[0] ? startWords(r.grants[0].d, now) : null, problems: r.problems });

  app.post('/api/access/invites/check', wrap(async (req, res) => {
    const fm = manager(req, res, { write: true }); if (!fm) return undefined;
    noStore(res);
    const { out } = await judge(db, fm, req.body, await context(db, fm));
    if (!out.length) return fail(res, 400, 'nobody', 'There is nobody in the list.');
    if (out.length > MAX_ROWS) return fail(res, 400, 'many', `Send at most ${MAX_ROWS} people at a time.`);
    /* Each word that was read as a role without being its name, to be confirmed once. */
    const words = [...new Map(out.filter((r) => r.said && !r.sure).map((r) => [wordsOf(r.said), { word: r.said, key: wordsOf(r.said), role: r.role, name: ROLE[r.role]?.name || null }])).values()];
    const good = out.filter((r) => !r.problems.length);
    return res.json({ ok: true, rows: out.map((r) => shown(r, Date.now())), good: good.length, words, ways: canSend(), text_parts: textParts(),
      sensitive: out.some((r) => r.grants.some((g) => roleIsSensitive(g.role)) || r.problems.some((p) => p.startsWith('Say briefly why'))), auditor: out.some((r) => ROLE[r.role]?.timeboxed) });
  }));

  app.post('/api/access/invites', wrap(async (req, res) => {
    const fm = manager(req, res, { write: true, stepup: true }); if (!fm) return undefined;
    noStore(res);
    const list = Array.isArray(req.body?.people) ? req.body.people : [];
    if (!list.length) return fail(res, 400, 'nobody', 'Choose at least one person.');
    if (list.length > MAX_ROWS) return fail(res, 400, 'many', `Send at most ${MAX_ROWS} people at a time.`);
    const ctx = await context(db, fm); let bad = null; let made = [];
    try {
      made = await inTx(db, async (c) => {
        const { out, reason } = await judge(c, fm, { people: list, reason: req.body?.reason, ends_at: req.body?.ends_at }, ctx);
        if (out.some((r) => r.problems.length)) { bad = out; return []; }
        const done = [];
        for (const r of out) done.push({ user: await save(c, r, { by: fm.user.id, reason }), r });
        return done;
      });
    } catch (e) {
      if (!/unique|duplicate/i.test(String(e?.message || e))) throw e;
      return fail(res, 409, 'changed', 'Somebody else just made an account for one of these people. Nothing was saved. Check the list again.');
    }
    if (bad) return fail(res, 409, 'problems', 'Something changed since you checked the list. Nothing was saved.', { rows: bad.map((r) => shown(r, Date.now())) });
    layer.cache.clear();
    for (const { user, r } of made) {
      await audit(req, 'access.user_invited', 'user', user.id, { grants: r.grants.map((g) => ({ role: g.role.code, fleets: g.fleets, status: g.d.status, expires: g.exp })), list: made.length });
    }
    return res.json({ ok: true, made: made.map(({ user, r }) => ({ id: user.id, name: r.name, signin: nameOfSignin(r.signin), role: r.grants[0]?.role.name || null, email: r.email, mobile: r.phone && (isOwner(fm) || !r.email) ? mobileWords(r.phone) : null, starts: r.grants[0] ? startWords(r.grants[0].d) : null })) });
  }));

  /* A new link for each of these people, a few at a time so the page can say how
     far it is. Making one ends the link sent before it. `print`: an Owner gets them
     back, to hand out on paper. */
  app.post('/api/access/links', wrap(async (req, res) => {
    const fm = manager(req, res, { write: true, stepup: true }); if (!fm) return undefined;
    noStore(res);
    const ids = [...new Set((Array.isArray(req.body?.ids) ? req.body.ids : []).map(Number).filter(Boolean))];
    if (!ids.length) return fail(res, 400, 'nobody', 'Choose at least one person.');
    if (ids.length > 10) return fail(res, 400, 'many', 'Send at most 10 at a time.');
    const owner = isOwner(fm); const print = Boolean(req.body?.print);
    if (print && !owner) return fail(res, 403, 'not_allowed', 'Only an Owner can print links. Send them by e-mail or text.');
    const via = (Array.isArray(req.body?.via) ? req.body.via : []).filter((v) => ['email', 'text'].includes(v));
    if (!via.length && !print) return fail(res, 400, 'how', 'Choose e-mail, text or paper.');
    const out = [];
    for (const id of ids) {
      const target = await svc.getUser(db, id);
      if (!target) { out.push({ id, ok: false, why: 'There is no such person.' }); continue; }
      const mine = print ? [] : via;
      const r = await issueLink(db, { fm, owner, target, via: mine, mailHttp, smsSend });
      if (r.refuse) { out.push({ id, name: called(target), ok: false, why: r.refuse }); continue; }
      const left = r.sent.email === 'sent' || r.sent.text === 'sent';
      await audit(req, 'access.link_issued', 'user', id, { purpose: r.purpose, by: print ? 'paper' : via, email: r.sent.email, text: r.sent.text });
      out.push({ id, name: called(target), signin: nameOfSignin(target.email), ok: print || left, email: r.sent.email, text: r.sent.text, why: r.sent.why || (print || left ? null : 'It did not leave.'), hours: r.hours, ...(print ? { link: r.link } : {}) });
    }
    return res.json({ ok: true, people: out });
  }));
}
