/* THE TO-DO E-MAIL: what is late, what waits and what runs out, to the person
   whose job it is, at half past seven on a working day.
   ───────────────────────────────────────────────────────────────────────
   docs/RUN-PLAN.md. The page answers whoever opens it; nobody is told to open
   it. This tells them, in the same lines: the page and the e-mail are one
   reading (api/todo_sources.js), narrowed to the roles written beside the
   address, so the two cannot say different things.

   NOBODY GETS ONE UNTIL SOMEBODY IS WRITTEN DOWN (todo_email, set on the To do
   page). No address has a default and none is taken from another list.

   NOTHING PERSONAL IS IN IT. A line is a count, a sentence and a link: no name,
   no phone, no amount of one person (the sources are held to that). An e-mail is
   forwarded and printed; the page behind the link asks who is reading.

   WHEN. 07:31 Dubai, Monday to Friday, not on a public holiday of the calendar
   the app keeps; again at 07:46, 08:31 and 08:46 for a send that failed. One
   address gets one a day. Where a list could not be read, the first three rounds
   wait for it and the last goes without it and says so: silence would mean
   "nothing is waiting", and that would not be true.
     'morning'  every working day there is something of his to do
     'late'     only on a day when something of his is late
   A day with nothing to say sends nothing, and that is written down as well.

   THE SAME FUNCTION SENDS A TEST (todoTest): the same reading, the same words,
   to one address on the list. Everything that reaches outside is handed in as
   `http`; no test of ours sends. */
import { http as realHttp } from './http.js';
import { get } from './settings.js';
import { log } from './log.js';
import { dubaiIso } from './util.js';
import { resendSend, T, SERIF, SANS, esc, longDay } from './daily_report.js';
import { ROLE } from '../api/public/access_model.js';
import { KINDS, HEAD, whenOf, placeOf } from '../api/public/todo_words.js';

const SRC = 'todo-email';
/** The last round, in minutes after midnight in Dubai (08:46): it goes whatever answered. */
export const LAST_ROUND = 8 * 60 + 45;
export const TEST_GAP_MIN = 5;
const many = (n, one, more = `${one}s`) => `${Number(n).toLocaleString('en-US')} ${n === 1 ? one : more}`;
const dubaiMinute = (t) => { const d = new Date(+t + 4 * 3600e3); return d.getUTCHours() * 60 + d.getUTCMinutes(); };
const shortDay = (d) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });

/** A day people come to work: Monday to Friday, and no public holiday. */
export async function workingDay(q, day) {
  const w = new Date(`${day}T12:00:00Z`).getUTCDay(); if (w === 0 || w === 6) return { works: false, why: 'the weekend' };
  const [c] = await q('SELECT holiday_name FROM calendar_day WHERE day = $1::date AND is_holiday', [day]);
  return c ? { works: false, why: c.holiday_name || 'a public holiday' } : { works: true, why: null };
}

/** The address a line opens. The same address the page builds (todo.js). */
export const linkOf = (base, page, ask = null) => `${String(base).replace(/\/+$/, '')}/#${page.filter(Boolean).map(encodeURIComponent).join('/')}${ask ? `?${new URLSearchParams(ask)}` : ''}`;

/** What one address is told, from the one reading of the day. An Owner's own
    lines come whole, and everybody else's as a count for each role. */
export function factsFor(all, { roles, person }) {
  const owner = roles.includes('OWN'); const mine = all.items.filter((x) => x.owners.some((r) => roles.includes(r)));
  const n = (l, k) => l.filter((x) => x.kind === k).length;
  const others = !owner ? [] : Object.keys(ROLE).filter((r) => !roles.includes(r)).map((r) => { const l = all.items.filter((x) => x.owners.includes(r) && !mine.includes(x)); return { role: r, name: ROLE[r].name, items: l.length, late: n(l, 'late') }; }).filter((x) => x.items);
  return { day: all.day, person, roles, items: KINDS.flatMap((k) => mine.filter((x) => x.kind === k)), late: n(mine, 'late'), others, failed: all.failed.map((f) => f.label), counts: { items: mine.length, late: n(mine, 'late'), not_read: all.failed.length } };
}

export function renderTodoEmail(f, { dashboard = null, test = false } = {}) {
  const lead = !f.items.length ? 'Nothing is waiting for you.' : `${many(f.items.length, 'thing')} ${f.items.length === 1 ? 'is' : 'are'} waiting for you${f.late ? `, ${f.late} of them late` : ''}.`;
  const place = (x) => placeOf(x, f.roles); const when = (x) => whenOf(x, f.day, shortDay);
  const gaps = f.failed.length ? `Could not be read this morning, so something may be missing here: ${f.failed.join('; ')}.` : null;
  const others = f.others.map((o) => `${o.name}: ${o.items}${o.late ? ` (${o.late} late)` : ''}`).join(' · ');
  const sections = KINDS.map((k) => [HEAD[k], f.items.filter((x) => x.kind === k)]).filter(([, l]) => l.length);
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light only"><title>To do, ${esc(longDay(f.day))}</title></head>
<body style="margin:0;padding:0;background:${T.paper2}"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${T.paper2}"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background:${T.paper}"><tr><td style="padding:28px 24px">
<div style="font:500 13px/1.4 ${SANS};color:${T.grey};padding-bottom:8px">To do${test ? ' · a test you asked for' : ''}</div>
<div style="font:400 28px/1.2 ${SERIF};color:${T.ink};padding-bottom:10px">${esc(longDay(f.day))}</div>
<div style="font:400 17px/1.5 ${SERIF};color:${T.ink2}">${esc(lead)}</div>
${gaps ? `<div style="font:400 14px/1.5 ${SANS};color:${T.ink};border-left:2px solid ${T.neg};padding:2px 0 2px 12px;margin-top:14px">${esc(gaps)}</div>` : ''}
${sections.map(([h, l]) => `<div style="font:600 14px/1.4 ${SANS};color:${T.ink};padding:22px 0 6px 0;border-bottom:1px solid ${T.ink}">${h} (${l.length})</div>
${l.map((x) => `<div style="padding:10px 0;border-bottom:1px solid ${T.hair};font:400 15px/1.5 ${SANS};color:${T.ink}">${esc(x.text)}${when(x) ? `<br><span style="font-size:13px;color:${T.grey}">${esc(when(x))}</span>` : ''}${dashboard ? `<br><a href="${esc(linkOf(dashboard, place(x), x.ask))}" style="color:${T.ink}">Open the list</a>` : ''}</div>`).join('\n')}`).join('\n')}
${others ? `<div style="font:600 14px/1.4 ${SANS};color:${T.ink};padding:22px 0 6px 0">Waiting for other people</div><div style="font:400 14px/1.6 ${SANS};color:${T.ink2}">${esc(others)}</div>` : ''}
<div style="font:400 13px/1.6 ${SANS};color:${T.grey};padding-top:24px">You get this because ${esc(f.person)} is on the list for ${esc(f.roles.map((r) => ROLE[r]?.name || r).join(', '))}.${dashboard ? ` <a href="${esc(linkOf(dashboard, ['to-do']))}" style="color:${T.ink}">Open To do</a>, where the list can also be changed.` : ''}</div>
</td></tr></table></td></tr></table></body></html>`;
  const text = [`To do, ${longDay(f.day)}${test ? ' (a test you asked for)' : ''}`, '', lead, gaps ? `\n${gaps}` : null,
    ...sections.map(([h, l]) => `\n${h} (${l.length})\n${l.map((x) => `- ${x.text}${when(x) ? ` (${when(x)})` : ''}${dashboard ? `\n  ${linkOf(dashboard, place(x), x.ask)}` : ''}`).join('\n')}`),
    others ? `\nWaiting for other people: ${others}` : null, `\nYou get this because ${f.person} is on the list for ${f.roles.map((r) => ROLE[r]?.name || r).join(', ')}.`, dashboard ? linkOf(dashboard, ['to-do']) : null].filter((x) => x != null).join('\n');
  const day = shortDay(f.day);
  return { html, text, subject: `${test ? 'Test: ' : ''}To do, ${day}: ${f.items.length ? `${many(f.items.length, 'thing')}${f.late ? `, ${f.late} late` : ''}` : 'nothing waits for you'}` };
}

export const onList = (q) => q(`SELECT id::int AS id, address, person, roles, send_when FROM todo_email WHERE ended_at IS NULL ORDER BY id`);
/* api/ is read when there is somebody to write to: the collector has 512 MB and
   an empty list should cost it nothing. */
const readTodo = async (q, o) => (await import('../api/todo_sources.js')).collectTodo(q, o);
const note = (q, day, address, kind, r, detail) => q(`INSERT INTO todo_email_send (day, address, kind, status, provider_id, error, detail) VALUES ($1::date, $2, $3, $4, $5, $6, $7::jsonb)
    ON CONFLICT (day, address, kind) DO UPDATE SET status = EXCLUDED.status, provider_id = EXCLUDED.provider_id, error = EXCLUDED.error, detail = EXCLUDED.detail, attempts = todo_email_send.attempts + 1, updated_at = now()`,
[day, address, kind, r.status, r.id || null, r.error || null, JSON.stringify(detail)]);
const post = async ({ http, to, mail, idem }) => {
  const key = get('RESEND_API_KEY', ''); if (!key) return { ok: false, error: 'no key for sending e-mail is set (RESEND_API_KEY, on Settings)' };
  return resendSend({ http, key, from: get('REPORT_FROM', 'Ecosine Fleet <reports@ecosine.ae>'), to, ...mail, idem }).catch((e) => ({ ok: false, error: String(e?.message || e).slice(0, 200) }));
};

/** The morning round. Asked four times a morning, sends an address once. */
export async function todoEmailRun({ q, now = new Date(), http = realHttp, dashboard = get('PUBLIC_URL', '') || null, collect = readTodo } = {}) {
  const day = dubaiIso(now); const list = await onList(q); if (!list.length) return { day, due: 0, why: 'nobody is written down' };
  const w = await workingDay(q, day); if (!w.works) return { day, due: 0, why: w.why };
  const done = new Set((await q(`SELECT address FROM todo_email_send WHERE day = $1::date AND kind = 'morning' AND status IN ('sent', 'nothing')`, [day])).map((r) => r.address));
  const due = list.filter((x) => !done.has(x.address)); if (!due.length) return { day, due: 0 };
  const all = await collect(q, { now, today: day }); const last = dubaiMinute(now) >= LAST_ROUND;
  if (all.failed.length && !last) { log.warn(SRC, 'waits for a list that could not be read', { day, not_read: all.failed.map((f) => `${f.key}: ${f.why}`) }); return { day, due: due.length, waiting: true }; }
  let sent = 0; let failed = 0; let nothing = 0;
  for (const x of due) {
    const f = factsFor(all, x); const wants = x.send_when === 'late' ? f.late > 0 : f.items.length > 0 || f.others.some((o) => o.late) || f.failed.length > 0;
    if (!wants) { await note(q, day, x.address, 'morning', { status: 'nothing' }, f.counts); nothing += 1; continue; }
    const r = await post({ http, to: x.address, mail: renderTodoEmail(f, { dashboard }), idem: `todo/${day}/${x.address}` });
    await note(q, day, x.address, 'morning', { status: r.ok ? 'sent' : 'failed', ...r }, f.counts); if (r.ok) sent += 1; else failed += 1;
  }
  log[failed ? 'warn' : 'info'](SRC, 'to-do e-mail', { day, sent, failed, nothing, not_read: all.failed.length });
  return { day, due: due.length, sent, failed, nothing };
}

/** One address of the list, now, whatever the day. The caller has checked who asks. */
export async function todoTest({ q, id, now = new Date(), http = realHttp, dashboard = get('PUBLIC_URL', '') || null, collect = readTodo, dry = true }) {
  const day = dubaiIso(now); const x = (await onList(q)).find((r) => String(r.id) === String(id)); if (!x) return { status: 404, error: 'That address is not on the list any more.' };
  const [b] = await q(`SELECT ceil($3::int - extract(epoch FROM now() - updated_at) / 60)::int AS wait FROM todo_email_send WHERE address = $1 AND kind = 'test' AND day >= $2::date - 1 AND updated_at > now() - make_interval(mins => $3::int) ORDER BY updated_at DESC LIMIT 1`, [x.address, day, TEST_GAP_MIN]);
  if (b) return { status: 409, error: `A test went to that address a moment ago. Try again in ${many(Math.max(1, b.wait), 'minute')}.` };
  const f = factsFor(await collect(q, { now, today: day }), x); const mail = renderTodoEmail(f, { dashboard, test: true });
  if (dry) return { status: 200, subject: mail.subject, counts: f.counts, address: x.address };
  const r = await post({ http, to: x.address, mail, idem: `todo-test/${+now}/${x.address}` });
  await note(q, day, x.address, 'test', { status: r.ok ? 'sent' : 'failed', ...r }, f.counts);
  return r.ok ? { status: 200, sent: true, subject: mail.subject, counts: f.counts, address: x.address } : { status: 502, error: `It was not sent: ${r.error}.` };
}
