/* LATE AND NOT SEEN: the first thing on Late starts, on the desktop and on the
   phone.
   ─────────────────────────────────────────────────────────────────────────
   FIX-STATUS OPSDAY, step 2, 2026-12-30. The page judged everybody against one time
   the reader sets, so whom to ring was found by reading the whole list: 3 minutes
   20 seconds, twice a shift. This is that answer alone: who is past THEIR OWN
   start and has not been seen, the longest late first, with the start, where the
   start is from, what was last known, and Call.

   Who is on it is decided in api/late_own.js and nowhere else; this file only
   says it. Three things are said here on purpose:
     the basis in words. "planned 06:00" is an agreement; "usually 05:40" is a
       habit, and a driver who is always late looks on time against it.
     nobody is late who has no start time known. They are counted, with the
       reason and the way to the shift plan.
     a call does not take a driver off. "Coming" moves the row under those nobody
       has rung yet, and it goes when the driver is seen. Only "sick" and "day
       off" set it apart. */
import { el, esc, entity, countOf, timeStr } from './ui.js';
import { href } from './data.js';
import { dubaiDay, dayMonth } from './tz.js';
import { canOpenView, hides, NOT_SHOWN } from './access.js';
import { reach } from './reach.js';
import { read } from './garage_ui.js';

export const EVERYBODY = 'all';
const REFRESH_MS = 12e4;
/** The list of this minute. Never a kept copy: a call made a minute ago is on it. */
export const readLate = () => read(`/api/online-time?day=${dubaiDay()}&only=own`).then((d) => d.own);

const long = (m) => { const h = Math.floor(m / 60); const r = m % 60; return h ? (r ? `${h} h ${r} min` : `${h} h`) : `${r} min`; };
/** "planned 06:00", "usually 05:40", the same words on every page. */
export const ownStart = (start, basis, varies = false) => (!start ? null : basis === 'plan' ? `planned ${start}` : `usually ${start}${varies ? ', but it varies' : ''}`);
/** What was last known of a driver, whatever the day. */
export function lastKnown(r, now = new Date()) {
  const on = r.last_online_at && new Date(r.last_online_at); const bk = r.last_booking_at && new Date(r.last_booking_at);
  const at = on && bk ? (bk > on ? bk : on) : on || bk; if (!at) return 'not online in the last 14 days';
  const day = dubaiDay(at); const today = dubaiDay(now); const yesterday = dubaiDay(new Date(now.getTime() - 864e5));
  return `${at === on ? 'last online' : 'last booking'} ${day === today ? 'today' : day === yesterday ? 'yesterday' : `on ${dayMonth(at)}`} at ${timeStr(at)}`;
}

/** The one sentence over the list, for either shell. */
export function lateClaim(d) {
  const past = `Late means ${d.grace_min} minutes or more past their own start.`;
  if (!d.known) return { claim: 'No driver\u2019s start time is known today', sub: 'Nobody can be called late without one.', tone: null };
  /* An empty list says nothing about the drivers nobody could look at. */
  if (!d.count && d.waiting) return { claim: `${countOf(d.waiting, 'driver')} past their start cannot be judged yet`, sub: 'Uber\u2019s record has not been read since then. No other driver is late and not seen.', tone: null };
  if (!d.count) return { claim: 'Nobody is late and not seen', sub: d.to_come ? `${countOf(d.to_come, 'driver')} still to start today.` : past, tone: 'good' };
  return { claim: `${countOf(d.count, 'driver')} ${d.count === 1 ? 'is' : 'are'} late and not seen`, sub: `${d.to_call === d.count ? (d.count === 1 ? 'Not rung yet.' : 'None rung yet.') : d.to_call ? `${d.to_call} not rung yet.` : 'All of them were rung.'} ${past}`, tone: d.to_call ? 'bad' : null };
}

const rowHtml = (r) => {
  const li = el('li', 'lo-row'); if (r.person_id != null) li.dataset.person = r.person_id; if (r.called) li.dataset.called = r.called.result;
  li.innerHTML = `<div class="lo-who"><b>${r.account ? entity('driver', r.account, r.name || r.account) : esc(r.name || '')}</b><span class="lo-start">${esc(ownStart(r.start, r.basis, r.varies))}</span></div>`
    + `<div class="lo-what">${r.minutes_late == null ? '' : `<b class="num">${esc(long(r.minutes_late))} late</b>`}<span>${esc(lastKnown(r))}${r.plate ? ` \u00b7 ${r.plate_from === 'plan' ? 'planned in' : 'Uber lists car'} ${entity('vehicle', r.plate, r.plate)}` : ''}</span></div>`
    + `<div class="lo-call">${reach({ person: r.person_id, account: r.person_id == null ? r.account : null, name: r.name, about: 'late' })}</div>`;
  return li;
};

/** Draw the list. A saved call moves its row at once, without a new read. */
export function drawLate(host, d) {
  const list = el('div', 'lo'); host.replaceChildren(list);
  if (d.rows == null) { list.append(el('p', 'cap', esc(hides('BK') ? 'Who is late is not shown to your role.' : NOT_SHOWN))); return; }
  const parts = {
    /* Whom somebody rang is not shown to a role without phone numbers, so to them
       nothing is said about it. */
    todo: [hides('CT') ? 'Late and not seen' : 'Not rung yet', 'Longest late first.'],
    rung: ['Already rung', 'They stay here until they are seen.'],
    off: ['Not coming today', 'Sick or a day off, as they said on the phone.'],
  };
  const box = {};
  for (const [k, [title, sub]] of Object.entries(parts)) {
    const s = el('section', 'lo-part'); s.dataset.part = k;
    s.append(el('h3', 'lo-h', `<span>${esc(title)}</span> <b class="num"></b><span class="lo-sub">${esc(sub)}</span>`), el('ul', 'lo-list')); list.append(s); box[k] = s;
  }
  const lines = (k) => box[k].querySelector('.lo-list');
  const count = () => { for (const s of Object.values(box)) { const n = s.querySelector('.lo-list').children.length; s.querySelector('.lo-h b').textContent = n; s.hidden = !n; } };
  for (const r of d.rows) lines(r.called ? 'rung' : 'todo').append(rowHtml(r));
  for (const r of d.not_coming || []) lines('off').append(rowHtml(r));
  count();
  /* The newest answer decides: "Coming" after "No answer" stays in the middle
     part, "Sick" goes to the last one. */
  list.addEventListener('called', (e) => {
    const li = e.target.closest('.lo-row'); if (!li) return; const c = e.detail; li.dataset.called = c.result;
    const all = [...(d.rows || []), ...(d.not_coming || [])]; const r = all.find((x) => x.person_id === c.person_id); if (!r) return;
    r.called = { result: c.result, by: c.by, at: c.at };
    d.rows = all.filter((x) => !['sick', 'day_off'].includes(x.called?.result)); d.not_coming = all.filter((x) => ['sick', 'day_off'].includes(x.called?.result));
    d.count = d.rows.length; d.to_call = d.rows.filter((x) => !x.called).length;
    const to = lines(['sick', 'day_off'].includes(c.result) ? 'off' : 'rung'); if (li.parentElement !== to) to.append(li); count();
    host.dispatchEvent(new CustomEvent('late-changed', { detail: d }));
  });
}

/** Under the list: everybody who is not on it, and why. */
export function lateRest(host, d) {
  host.innerHTML = ''; const p = (html, cls = '') => host.append(el('p', `lo-note${cls}`, html));
  if (d.waiting && d.count) p(`<b>${esc(countOf(d.waiting, 'driver'))}</b> past their start cannot be judged yet: Uber\u2019s record has not been read since then. This says nothing about them.`);
  const known = [d.seen ? `${d.seen} came online` : '', d.to_come ? `${d.to_come} still to start` : '', d.away ? `${d.away} away on agreed leave` : '', d.cannot_see ? `${d.cannot_see} on a channel that does not tell us who is online` : ''].filter(Boolean);
  if (known.length) p(`Everybody else with a start time: ${esc(known.join(', '))}.`);
  if (d.unknown) {
    const w = d.unknown_why || {}; const why = d.no_record ? ['the record of past hours is not in yet'] : [w.none ? `${w.none} not online on Uber in the last 14 days` : '', w.stopped ? `${w.stopped} last worked more than 3 days ago` : '', w.few ? `${w.few} with fewer than 5 days of work to go by` : ''].filter(Boolean);
    p(`<b>${esc(countOf(d.unknown, 'driver'))} with no start time known</b>, so never called late: ${esc(why.join(', '))}.${canOpenView('shift-plan') ? ` <a class="lnk" href="${href('shift-plan')}">Put them on the shift plan</a>` : ''}`, ' lo-none');
  }
  p(`\u201cPlanned\u201d is the shift plan. \u201cUsually\u201d is the middle of a driver\u2019s own starts in the last 14 days, so somebody who always starts late looks on time: read the time beside the name.${d.planned ? '' : ' Nobody is on the shift plan today.'}`);
}

/** Read again every two minutes while the page is open and nobody is typing in it,
    and at once when a call was taken back: which part the row is in then is the
    server's to say, because an older call may still stand. */
export function keepLate(host, again) {
  host.addEventListener('call-undone', () => again());
  const timer = setInterval(() => { if (!host.isConnected) { clearInterval(timer); return; } if (!document.hidden && !host.querySelector('.rc-pane')) again(); }, REFRESH_MS);
  return timer;
}
