/* TO DO, WHO GETS IT BY E-MAIL, AND WHETHER THE APP ANSWERS.
   ───────────────────────────────────────────────────────────────────────
   docs/RUN-PLAN.md; sql/schema_v189.sql.

     GET  /api/to-do             the list (api/todo_sources.js)
     GET  /api/to-do/emails      who gets it by e-mail, and what was sent
     POST /api/to-do/email       write an address down, or change one
     POST /api/to-do/email/end   take an address off
     POST /api/to-do/email/test  send one address of the list a test now
     GET  /api/app-watch         what the app answered the collector last

   WHOSE LINES. A reader who is signed in gets the lines that are his roles' job
   and no other; the Owner gets every line, each with whose it is. Nobody signed
   in: every line, and the page asks which role to look as. A line names no person
   and carries no amount of one, so that shows no more than the pages do today.

   WHO SETS THE LIST. Signed in: whoever manages access (access.manage: an Owner
   or an Access admin), as for the 07:00 report. While nobody signs in: as every
   other setting is changed (api/admin_gate.js), with the name of who did it. A
   reader who may not change it is shown addresses with the middle left out,
   because an address is a person's. */
import { payForms, no, shut, missing, clash, text, reason, blank, id } from './pay_form.js';
import { adminVerdict } from './admin_gate.js';
import { collectTodo, forRoles } from './todo_sources.js';
import { ROLES, ROLE } from './public/access_model.js';
import { SUPERVISORS } from './ledger_routes.js';
import { onList, todoTest, workingDay } from '../src/todo_email.js';
import { EMAIL } from '../src/daily_report.js';
import { FAILS_TO_TELL } from '../src/app_watch.js';
import { get as setting } from '../src/settings.js';
import { log } from '../src/log.js';
import { dubaiIso } from '../src/util.js';

/** The roles of who is asking, or null when nobody is signed in. */
export const rolesOf = (req) => {
  const fm = req.fm; if (fm?.kind === 'device') return [fm.device?.role].filter(Boolean); if (fm?.kind !== 'user') return null;
  return fm.access?.preview ? [fm.access.preview] : [...new Set((fm.grants || []).map((g) => g.role_code))];
};
export const maskAddress = (a) => { const [n, d] = String(a).split('@'); return `${n.slice(0, 1)}\u2022\u2022\u2022@${d || ''}`; };
export const MOST = 30;
const D = (c) => `to_char(${c} AT TIME ZONE 'Asia/Dubai', 'YYYY-MM-DD')`; const DT = (c) => `to_char(${c} AT TIME ZONE 'Asia/Dubai', 'YYYY-MM-DD HH24:MI')`;
/* A screen on a wall and the drivers' own page are nobody's address book. */
const JOBS = ROLES.filter((r) => !r.device);

export function todoRoutes(app, { q, wrap, tx, http = null }) {
  const { fleetOf, read, write } = payForms({ q, wrap, tx, unique: { todo_email_one: 'That address is on the list already.' } });
  const signedIn = (req) => ['user', 'device'].includes(req.fm?.kind);
  const token = (req) => adminVerdict(process.env.ADMIN_TOKEN || null, req.get('x-admin-token') || null);
  const mayChange = (req) => (signedIn(req) ? (req.fm.access?.capsAny || []).includes('access.manage') : token(req).ok);
  /* Signed in, the gate has already asked for access.manage (the manifest). */
  const guard = (req) => { if (!signedIn(req) && !token(req).ok) { shut('While nobody signs in, this list is changed with the admin key, like Settings.'); } };

  app.get('/api/to-do', read(async (req) => {
    const roles = rolesOf(req); const fleet = fleetOf(req); const all = await collectTodo(q, { fleet, live: true });
    const broken = all.failed.filter((f) => !f.say); if (broken.length) log.warn('to-do', 'a source did not answer', { failed: broken.map((f) => `${f.key}: ${f.why}`).slice(0, 6) });
    const every = !roles || roles.includes('OWN'); const items = every ? all.items : forRoles(all.items, roles);
    return { day: all.day, signed_in: Boolean(roles), roles: roles || [], everybody: every, asked: all.asked, failed: all.failed.map((f) => ({ key: f.key, label: f.label, ...(f.say ? { say: f.say } : {}) })),
      items: items.map(({ from, ...x }) => x), jobs: JOBS.map((r) => ({ code: r.code, name: r.name })) };
  }));

  app.get('/api/to-do/emails', read(async (req) => {
    const may = mayChange(req); const today = dubaiIso();
    const rows = await q(`SELECT e.id::int AS id, e.address, e.person, e.roles, e.send_when, e.added_by, ${D('e.added_at')} AS added_on, s.day::text AS last_day, s.status AS last_status, s.error AS last_error, s.detail AS last_detail, ${DT('s.updated_at')} AS last_at, s.kind AS last_kind
        FROM todo_email e LEFT JOIN LATERAL (SELECT * FROM todo_email_send x WHERE x.address = e.address AND x.updated_at >= e.added_at ORDER BY x.updated_at DESC LIMIT 1) s ON true WHERE e.ended_at IS NULL ORDER BY e.person, e.id`);
    const gone = may ? await q(`SELECT address, person, ended_by, ${D('ended_at')} AS ended_on, ended_why FROM todo_email WHERE ended_at IS NOT NULL ORDER BY ended_at DESC LIMIT 20`) : [];
    const own = String(req.fm?.user?.email || '').toLowerCase(); const mine = rows.find((r) => r.address === own) || null;
    const seen = may || !signedIn(req) ? rows : mine ? [mine] : [];
    const day = await workingDay(q, today); const ready = Boolean(setting('RESEND_API_KEY', ''));
    return { today, may_change: may, count: rows.length, you: mine ? { roles: mine.roles, send_when: mine.send_when } : null, most: MOST,
      list: seen.map((r) => ({ id: r.id, address: may || r === mine ? r.address : maskAddress(r.address), person: r.person, roles: r.roles, send_when: r.send_when, added_by: r.added_by, added_on: r.added_on,
        last: r.last_day ? { day: r.last_day, at: r.last_at, status: r.last_status, test: r.last_kind === 'test', error: may ? r.last_error : null, items: r.last_detail?.items ?? null, late: r.last_detail?.late ?? null } : null })),
      gone, works_today: day.works, why_not: day.why, ready, ready_why: ready ? null : 'No key for sending e-mail is set (Settings, Daily report, Resend API key), so nothing can be sent.',
      jobs: JOBS.map((r) => ({ code: r.code, name: r.name })), supervisors: SUPERVISORS };
  }));

  const fields = (b) => {
    const address = String(b.address ?? '').trim().toLowerCase(); if (!EMAIL.test(address) || address.length > 254) no('That is not an e-mail address.');
    const person = text(b.person, 'The name', 80); if (!person || person.length < 2) no('Say whose address it is.');
    const roles = [...new Set((Array.isArray(b.roles) ? b.roles : [b.roles]).filter((x) => !blank(x)).map(String))]; if (!roles.length) no('Choose at least one job, so the e-mail knows which lines to send.');
    if (roles.some((r) => !JOBS.some((j) => j.code === r))) no('One of those jobs is not one we know.');
    if (!['morning', 'late'].includes(b.send_when)) no('Choose when it is sent: every working morning, or only when something is late.');
    return { address, person, roles, when: b.send_when };
  };
  const names = (l) => l.map((r) => ROLE[r].name).join(', ');
  const open = async (tq, v) => { const [x] = await tq(`SELECT id::int AS id, address, person, ended_at FROM todo_email WHERE id = $1::bigint FOR UPDATE`, [id(v, 'That address')]); if (!x || x.ended_at) missing('That address is not on the list any more. Load the page again.'); return x; };

  app.post('/api/to-do/email', write(async (tq, b, by, { req }) => {
    guard(req); await tq(`SELECT pg_advisory_xact_lock(hashtext('todo_email'))`); const f = fields(b);
    const was = blank(b.replaces) ? null : await open(tq, b.replaces);
    if (was) await tq(`UPDATE todo_email SET ended_at = now(), ended_by = $2, ended_why = 'changed' WHERE id = $1`, [was.id, by]);
    const [dup] = await tq(`SELECT person FROM todo_email WHERE address = $1 AND ended_at IS NULL`, [f.address]); if (dup) clash(`${f.address} is on the list already, as ${dup.person}. Change that line.`);
    const [{ n }] = await tq(`SELECT count(*)::int AS n FROM todo_email WHERE ended_at IS NULL`); if (n >= MOST) no(`There are ${MOST} addresses on the list already. Take one off first.`);
    const [row] = await tq(`INSERT INTO todo_email (address, person, roles, send_when, added_by) VALUES ($1, $2, $3::text[], $4, $5) RETURNING id::int AS id`, [f.address, f.person, f.roles, f.when, by]);
    return { id: row.id, sentence: `${f.person} (${f.address}) gets the lines of ${names(f.roles)} ${f.when === 'morning' ? 'every working morning at about 7:30' : 'at about 7:30, only on a working day when one of them is late'}.` };
  }));
  app.post('/api/to-do/email/end', write(async (tq, b, by, { req }) => {
    guard(req); const x = await open(tq, b.id); const why = reason(b.why, 'Say why, in a few words.');
    await tq(`UPDATE todo_email SET ended_at = now(), ended_by = $2, ended_why = $3 WHERE id = $1`, [x.id, by, why]);
    return { id: x.id, sentence: `${x.person} (${x.address}) gets no more to-do e-mails.` };
  }));
  /* Checked first and then sent, like every form; the send is not inside a
     transaction, because an e-mail cannot be rolled back. */
  app.post('/api/to-do/email/test', write(async (_tq, b, _by, { dry, req }) => {
    guard(req); const r = await todoTest({ q, id: id(b.id, 'That address'), dry, ...(http ? { http } : {}) });
    if (r.status === 404) missing(r.error); if (r.status !== 200) clash(r.error);
    return { id: Number(b.id), subject: r.subject, counts: r.counts, sentence: dry ? `This would go to ${r.address} now: “${r.subject}”.` : `Sent to ${r.address}: “${r.subject}”. Look in the spam folder if it is not there in a few minutes.` };
  }));

  app.get('/api/app-watch', read(async () => {
    const [w] = await q(`SELECT asked_at, ok, said, http_status, ms, fails, failing_since, last_ok_at, tell_how, tell_why, floor(extract(epoch FROM now() - asked_at) / 60)::int AS minutes FROM app_watch`);
    const outages = await q(`SELECT id::int AS id, began_at, ended_at, said, told_at, told_how, told_error, back_told_at, ceil(extract(epoch FROM coalesce(ended_at, now()) - began_at) / 60)::int AS minutes FROM app_outage WHERE began_at > now() - interval '90 days' ORDER BY began_at DESC LIMIT 20`);
    return { every_minutes: 5, tells_after: FAILS_TO_TELL, watched: Boolean(w), last: w || null, outages,
      /* The collector writes this line itself, every five minutes: an old one is
         the collector standing still, whatever it says about the app. */
      collector_quiet: w ? w.minutes > 20 : null, absent_reason: w ? null : 'The collector has not asked yet. It asks every five minutes once this version runs there.' };
  }));
}
