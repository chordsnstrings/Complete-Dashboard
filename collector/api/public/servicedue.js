/* FLEET › SERVICE DUE — which car is late for what, and what it has driven.
   ─────────────────────────────────────────────────────────────────────────
   docs/RUN-PLAN.md, cars (audit C9, 2026-12-28). The garage page knew what was
   repaired and nothing said what is due: a service was found late when the car
   stood still. No feed sends the number on the dashboard. A person reads it once
   a month, one box for a car or one spreadsheet for all of them, and between two
   readings the page adds what the car drove, and says that it did.

   THE LIST IS SORTED BY HOW LATE. "Book it" opens the garage visit with the car
   and the work filled in; when that visit is finished the car starts again from
   zero. A car nobody has read says so: it is never "not due".

   #service-due, #service-due/km, #service-due/rules. The arithmetic is
   api/upkeep_service.js. */
import { el, esc, panel, note, tableFrom, foldRows, countOf, plural, verdict, glance, pageFoot, tabBar, fmt } from './ui.js';
import { href } from './data.js';
import { canDo } from './access.js';
import { input, select, whoField, digits, today, mayRecord, read } from './garage_ui.js';
import { begin, again, none } from './pay_ui.js';
import { ageText } from './live_model.js';
import { heading, reasonForm, sendCost, checkLine, checksList, mustRead, plainDays, whoName, mayRecordCost } from './cost_ui.js';
import { openUnder, dayY } from './car_ui.js';
import { sheetLoader, leftOut } from './sheetload.js';

const TABS = [{ id: 'due', label: 'What is due' }, { id: 'km', label: 'Kilometers' }, { id: 'rules', label: 'How often' }];
const mayRead = () => mayRecord() || mayRecordCost(); const mayRuleIt = () => canDo('garage.assign');
const km = (n) => `${fmt(Math.round(n))} km`;
/* The server gives "about" when the kilometers decide, and a fixed day when the
   months do. */
const byMonths = (x) => x.about === false;
/** "1,450 km late", "12 days late", "2,300 km left", "due in 40 days". Where the
    car drove at least so much, it is at least so late, and at most so much is left. */
export function dueText(x) {
  if (byMonths(x)) { const n = Math.abs(x.left_days); return x.left_days < 0 ? `${countOf(n, 'day')} late` : x.left_days === 0 ? 'due today' : `due in ${countOf(n, 'day')}`; }
  return x.left_km < 0 ? `${x.at_least ? 'at least ' : ''}${km(-x.left_km)} late` : x.left_km === 0 ? 'due now' : `${x.at_least ? 'at most ' : ''}${km(x.left_km)} left`;
}
const dueSub = (x) => (byMonths(x) ? `due on ${dayY(x.due_on)}` : `due at ${x.due_km != null ? km(x.due_km) : `${km(x.every_km)} after the last one`}${x.left_km > 0 && x.due_on ? `, about ${dayY(x.due_on)}` : ''}`);
export const everyText = (r) => (r.not_needed ? 'not needed' : [r.every_km ? `every ${km(r.every_km)}` : null, r.every_months ? `every ${r.every_months === 1 ? 'month' : `${r.every_months} months`}` : null].filter(Boolean).join(' or '));
const HOW = { typed: 'read', garage: 'typed on a garage visit', handover: 'typed at a handover', said: 'typed with its last service', tracker: 'the tracker\u2019s own counter' };
const BOX = { cabman: 'CABMAN', fms: 'FMS' };
/** Where a car's number comes from, in one line. */
export const kmText = (k) => (k ? `${km(k.read)} ${k.how === 'accepted' ? `from its ${BOX[k.source] || ''} tracker, accepted by ${whoName(k.by)}` : HOW[k.how]}${k.by && k.how === 'typed' ? ` by ${whoName(k.by)}` : ''} on ${dayY(k.day)}${k.added ? `, and ${k.at_least ? 'at least ' : ''}${km(k.added)} driven since` : ''}` : 'Nobody has read this car yet');
const carCell = (x) => `<a class="lnk" href="${esc(href('vehicle', x.plate, 'garage'))}"><b>${esc(x.plate)}</b></a><div class="dim">${esc(x.name || '')}</div>`;

export async function renderServiceDue(root, param) {
  const tab = TABS.some((t) => t.id === param) ? param : 'due'; const g = await begin(root, '/api/upkeep/service', 'The kilometers of the cars'); if (!g) return; const { vHost, tilesHost, d } = g; const redraw = again(() => renderServiceDue(root, param), root); const t = d.totals; const has = d.rules.some((r) => !r.not_needed);
  verdict(vHost, { claim: !has ? 'Nobody has said yet how often a car needs its service, so nothing can be due.' : t.late ? `${countOf(t.late, 'car')} ${plural(t.late, 'is', 'are')} late for work ${plural(t.late, 'it needs', 'they need')}.` : t.soon ? `No car is late. ${countOf(t.soon, 'car')} ${plural(t.soon, 'needs', 'need')} work soon.` : t.unknown ? 'No car is known to be late.' : t.no_rule ? 'No car with a rule is late or due soon.' : 'No car is late, and none is due soon.',
    sub: !has ? 'Say it under How often.' : [t.no_rule ? `For ${countOf(t.no_rule, 'car')} no rule is set, so nothing can be due.` : null, t.unknown ? `For ${countOf(t.unknown, 'car')} nobody has said when the work was last done, or what the car has driven.` : null].filter(Boolean).join(' ') || null });
  /* It says why nothing is due, so it may not fold away (focus.js). */
  const why = vHost.querySelector('.vdct-sub'); if (why) why.dataset.fx = 'keep';
  glance(tilesHost, [{ key: 'u-late', label: 'Late', value: has ? t.late : null, na: has ? null : 'no rule is set', sub: t.in_garage ? `${countOf(t.in_garage, 'car')} in a garage for it now` : 'cars past the day or the kilometers' }, { key: 'u-soon', label: 'Due soon', value: has ? t.soon : null, na: has ? null : 'no rule is set', sub: 'nine tenths of the way there' },
    { key: 'u-unknown', label: 'Not known', value: has ? t.unknown : null, na: has ? null : 'no rule is set', sub: 'the last time was never recorded' }, { key: 'u-km', label: 'Cars not read this month', value: t.not_read, sub: t.no_km ? `${countOf(t.no_km, 'car')} never read at all` : `of ${countOf(t.cars, 'car')}` }]);
  root.append(tabBar(TABS, tab, (id) => href('service-due', id === 'due' ? null : id)));
  if (tab === 'km') kilometers(root, d, redraw, () => renderServiceDue(root, param)); else if (tab === 'rules') rules(root, d, redraw); else due(root, d, redraw, has);
  pageFoot({ basis: `The kilometers are what a person read, plus what the car drove since${d.tracked_to ? `, from the tracker up to ${dayY(d.tracked_to)} and from the bookings` : ''}. A day is given with "about" when it is worked out from the last thirty days of driving.`, colophon: [countOf(t.cars, 'car'), 'Dubai time'] }, root);
}

/* ── what is due ──────────────────────────────────────────────────────── */
function due(root, d, redraw, has) {
  if (!has) { const P = panel('What is due', null, 'due-list'); root.append(P.panel); P.body.append(mustRead(`First say how often each kind of work is needed. ${mayRuleIt() ? `<a class="btn primary" href="${esc(href('service-due', 'rules'))}">Say how often</a>` : 'Operations or a manager does that.'}`, 'c-says')); return; }
  const cars = new Map(d.cars.map((c) => [c.plate, c])); const act = (x) => { const o = [];
    if (x.visit_id) o.push(`<a class="btn g-act" href="${esc(href('garage-visit', x.visit_id))}">Open the visit</a>`);
    else if (cars.get(x.plate)?.visit_id) o.push(`<a class="btn g-act" href="${esc(href('garage-visit', cars.get(x.plate).visit_id))}">In a garage: add it there</a>`);
    else if (mayRecord() && x.state !== 'ok') o.push(`<a class="btn g-act${x.state === 'late' ? ' primary' : ''}" href="${esc(href('garage-visit', 'new', x.plate, { w: x.work_type }))}">Book it</a>`);
    if (mayRead() && !x.visit_id) o.push(`<button type="button" class="btn g-act" data-do="done" data-key="${esc(`${x.plate}|${x.work_type}`)}">${x.last ? 'It was done since' : 'Say when it was last done'}</button>`); if (mayRead() && x.last?.said_id) o.push(`<button type="button" class="btn g-act" data-do="undo" data-key="${esc(`${x.plate}|${x.work_type}`)}">Take that day back</button>`); return o.length ? `<div class="g-acts">${o.join('')}</div>` : none('nothing to do'); };
  const table = (rows, id) => { const t = tableFrom(rows, [{ label: 'Car', key: 'plate', render: carCell }, { label: 'Work', key: 'work', render: (x) => `${esc(x.work)}<div class="dim" data-fx="keep">${esc(everyText(x))}</div>` },
    { label: 'How late', key: 'share', render: (x) => (x.state === 'unknown' ? `<span data-fx="keep">${esc(x.why)}</span>` : x.state === 'in_garage' ? `In a garage for it now<div class="dim" data-fx="keep">${x.why ? esc(x.why) : `${esc(dueText(x))}`}</div>` : `${x.state === 'late' ? `<b>${esc(dueText(x))}</b>` : esc(dueText(x))}<div class="dim" data-fx="keep">${esc(dueSub(x))}</div>`) },
    { label: 'Last done', key: 'last', render: (x) => (x.last ? `${x.last.visit_id ? `<a class="lnk" href="${esc(href('garage-visit', x.last.visit_id))}">${esc(dayY(x.last.day))}</a>` : esc(dayY(x.last.day))}<div class="dim" data-fx="keep">${esc([x.last.km != null ? `at ${km(x.last.km)}` : 'kilometers not written down', x.last.garage].filter(Boolean).join(', '))}</div>` : none('nobody knows')) },
    { label: 'Kilometers now', key: 'now', num: true, render: (x) => { const k = cars.get(x.plate)?.km; return k ? `<span class="g-nw">${k.added || k.how === 'tracker' ? 'about ' : ''}${esc(km(k.now))}</span>` : none('never read'); } }, { label: 'Action', key: 'go', render: act }], { cards: true, cardLead: 'plate', sortable: true, sortId: id });
  t.addEventListener('click', (ev) => { const b = ev.target.closest('button[data-do]'); if (!b) return; const x = d.due.find((y) => `${y.plate}|${y.work_type}` === b.dataset.key); openUnder(t, b, (h, cancel) => (b.dataset.do === 'done' ? doneForm(h, x, { done: redraw, cancel }) : whoField(reasonForm(h, { title: `Take back: ${x.work} of ${x.plate}, done on ${dayY(x.last.day)}`, hint: 'Typed for the wrong car, or on the wrong day. What stood before it stands again.', save: 'Take it back', send: (y) => sendCost('/api/upkeep/done/undo', { ...y, id: x.last.said_id }), done: redraw, cancel }).who))); }); return t; };
  const now = d.due.filter((x) => ['late', 'soon', 'in_garage'].includes(x.state)); const unknown = d.due.filter((x) => x.state === 'unknown'); const ok = d.due.filter((x) => x.state === 'ok');
  const P = panel('Late and due soon', now.length ? 'What is late the longest stands first' : null, 'due-list'); root.append(P.panel); if (now.length) foldRows(P.body, table(now, 'due-now'), { shown: 25, total: now.length, noun: 'line', key: 'due-now' }); else P.body.append(note('Nothing is late or due soon, of what is known.'));
  if (unknown.length) { const U = panel('Nobody knows', 'Say once when it was last done, and the car is on the list above', 'due-unknown'); root.append(U.panel); foldRows(U.body, table(unknown, 'due-unknown'), { shown: 10, total: unknown.length, noun: 'line', key: 'due-unknown' }); }
  if (ok.length) { const O = panel('Not due yet', null, 'due-ok'); root.append(O.panel); foldRows(O.body, table(ok, 'due-ok'), { shown: 5, total: ok.length, noun: 'line', key: 'due-ok' }); }
}
function doneForm(host, x, { done, cancel }) {
  const f = el('div', 'depform g-form'); host.append(f); f.append(el('p', 'g-formhead', esc(`${x.work} of ${x.plate}: when was it last done?`)), mustRead('A garage visit written here says it by itself. This is for work done before, or somewhere else.'));
  const on = input(f, 'The day', { type: 'date', max: today(), key: 'on_day' }); const at = input(f, 'Kilometers on that day', { mode: 'numeric', key: 'km', hint: 'Leave it empty if nobody knows.' }); const why = input(f, 'How you know', { key: 'why', placeholder: 'The sticker on the door, the old invoice' }); whoField(f);
  checkLine(f, { check: 'See what it will do', save: 'Save the day', cancel, missing: () => [on.value ? null : 'Choose the day.', why.value.trim().length < 3 ? 'Say how you know.' : null].filter(Boolean), ask: (m) => sendCost('/api/upkeep/done', { ...m, plate: x.plate, work_type: x.work_type, on_day: on.value, km: at.value.trim() || null, why: why.value.trim() }), show: (b, o) => b.append(note(plainDays(o.sentence))), done });
}

/* ── the kilometers ───────────────────────────────────────────────────── */
/* THE TRACKERS' COUNTERS (FIX-STATUS OPSDAY, 2026-12-30; api/km_trackers.js). A
   counter is not the dashboard until it has shown that it is: ten cars a person
   read, held against the counter of that time. Until then this says how far the
   comparison is and which cars to read first. After it, the readings of the other
   cars are one press, and each keeps the tracker's name and the person's. */
const ofTen = (n) => `${fmt(Math.min(n, 10))} of 10`;
function sourceSays(s, t) {
  const apart = s.differ ? `, ${fmt(s.differ)} ${plural(s.differ, 'does', 'do')} not` : ''; const say = `${fmt(s.agree)} ${plural(s.agree, 'agrees', 'agree')} within ${fmt(t.within_km)} km${apart}`;
  if (s.open) return `${countOf(s.compared, 'car')} compared: ${say}. Its counters can be accepted below.`;
  if (!s.compared) return `${ofTen(0)} cars compared. It counted on ${countOf(s.fresh, 'car')} in the last day, and nobody has typed the dashboard of one of them at the same time yet.`;
  if (s.agree < t.need) return `${ofTen(s.compared)} cars compared: ${say}. Ten that agree are needed.`;
  return `${countOf(s.compared, 'car')} compared: ${say}. More than one in ten does not agree, so its counters are not used.`;
}
function trackers(host, t, { redraw, compare }) {
  const seen = t.sources.filter((s) => s.cars); if (!seen.length) return;
  const P = panel('From the trackers', 'A counter is compared with the dashboard first, and accepted after', 'km-trackers'); host.append(P.panel);
  for (const s of seen) {
    const b = el('div', 'km-src'); b.dataset.source = s.source; b.dataset.open = String(s.open); P.body.append(b); b.append(mustRead(`<b>${esc(s.label)}</b> ${esc(sourceSays(s, t))}`, 'c-says'));
    if (s.differing.length) { const u = el('ul', 'km-diff'); u.dataset.fx = 'keep'; for (const x of s.differing) u.append(el('li', null, `<a class="lnk" href="${esc(href('vehicle', x.plate, 'garage'))}">${esc(x.plate)}</a>: a person read ${esc(km(x.km))} on ${esc(dayY(x.day))}, the tracker counted ${esc(km(x.counted))}. <b>${esc(km(x.apart))} apart.</b>`)); b.append(u); }
    if (s.unclear) b.append(mustRead(`${esc(countOf(s.unclear, 'more car'))} ${s.unclear === 1 ? 'was' : 'were'} read while the tracker was silent, or on a day the car drove a lot. That proves nothing either way.`, 'dim'));
  }
  const wait = seen.filter((s) => !s.open && s.to_compare.length);
  if (wait.length && mayRead()) {
    const n = new Set(wait.flatMap((s) => s.to_compare)); P.body.append(mustRead('Please read and type ten cars of each tracker first. When they agree, the others are accepted here with one press.', 'c-says'));
    const row = el('div', 'depactions'); const b = el('button', 'btn', `Show the ${countOf(n.size, 'car')} to type first`); b.type = 'button'; b.dataset.do = 'compare'; b.onclick = () => compare(n); row.append(b); P.body.append(row);
  }
  if (!seen.some((s) => s.open)) return;
  if (!t.ready.length) P.body.append(mustRead('No other car has a counter that can be accepted now.', 'c-says'));
  else {
    const f = el('div', 'depform g-form km-take'); P.body.append(f); f.append(heading(`${countOf(t.ready.length, 'car')} with a counter from the last day`)); const out = new Set(); const may = mayRead();
    foldRows(f, tableFrom(t.ready, [{ label: 'Car', key: 'plate', render: (r) => (may ? `<label class="g-tickrow km-tick"><input type="checkbox" checked data-take="${esc(r.plate)}"><span><b>${esc(r.plate)}</b><span class="dim">${esc(r.name || '')}</span></span></label>` : `<b>${esc(r.plate)}</b>`) },
      { label: 'Its counter', key: 'km', num: true, render: (r) => `${esc(km(r.km))}<div class="dim">${esc(r.tracker)}, ${esc(ageText(r.age_min))} ago</div>` }, { label: 'Last reading', key: 'was', num: true, render: (r) => (r.was == null ? none('nobody read it yet') : `${esc(km(r.was))}<div class="dim">${esc(dayY(r.was_day))}</div>`) }, { label: 'Driven since', key: 'driven', num: true, render: (r) => (r.driven == null ? '\u2014' : esc(km(r.driven))) }], { cards: true, cardLead: 'plate' }), { shown: 12, total: t.ready.length, noun: 'car', key: 'km-take' });
    if (may) {
      f.addEventListener('change', (e) => { const p = e.target.dataset?.take; if (p) { if (e.target.checked) out.delete(p); else out.add(p); } }, true); whoField(f, 'Who accepts them?'); const mine = () => t.ready.filter((r) => !out.has(r.plate));
      checkLine(f, { check: 'Check them', save: (o) => `Accept ${countOf(o.saved.length, 'reading')} from the trackers`, missing: () => (mine().length ? [] : ['Tick at least one car.']),
        ask: (m) => sendCost('/api/upkeep/km/accept', { ...m, rows: mine().map((r) => ({ plate: r.plate, source: r.source, at: r.at })) }), show: (b, o) => { b.append(note(plainDays(o.sentence))); leftOut(b, o.left, { title: 'Not taken', lead: 'plate' }); }, done: redraw });
    }
  }
  if (t.left.length) { P.body.append(heading(`${countOf(t.left.length, 'car')} to type as before`)); foldRows(P.body, tableFrom(t.left, [{ label: 'Car', key: 'plate', render: (r) => `<b>${esc(r.plate)}</b>` }, { label: 'Why', key: 'why', render: (r) => `<span data-fx="keep">${esc(cap(r.why))}</span>` }], { cards: true, cardLead: 'plate' }), { shown: 8, total: t.left.length, noun: 'car', key: 'km-left' }); }
}
function kilometers(root, d, redraw, back) {
  const T = el('div'); root.append(T); let only = null;
  read('/api/upkeep/km/trackers').then((t) => { if (!T.isConnected) return; trackers(T, t, { redraw, compare: (set) => { only = set; if (![...which.options].some((o) => o.value === 'compare')) { const o = el('option', null, `To compare with a tracker (${fmt(set.size)})`); o.value = 'compare'; which.append(o); } which.value = 'compare'; find.value = ''; shown = MANY; draw(); P.panel.scrollIntoView({ block: 'start' }); } }); })
    .catch((e) => { if (T.isConnected) T.append(note(`The trackers\u2019 counters could not be read: ${esc(plainDays(e.message))}`, 'warn')); });
  const P = panel('Read the cars', 'Once a month: the number on the dashboard of each car', 'km-form'); root.append(P.panel); const typed = new Map(); const ask = new Map(); let sheetForm = null;
  if (!mayRead()) P.body.append(note('Your role can read the kilometers and not type them.', 'warn'));
  const f = el('div', 'depform g-form'); P.body.append(f); const top = el('div', 'g-grid'); f.append(top); const on = mayRead() ? input(top, 'Read on', { type: 'date', value: today(), max: today(), key: 'on_day', hint: 'One day for all you type now.' }) : null;
  const find = input(top, 'Find a car', { type: 'search', key: 'find', placeholder: 'Plate or model' }); const which = select(top, 'Show', [{ code: 'left', label: `Not read this month (${fmt(d.totals.not_read)})` }, { code: 'all', label: `Every car (${fmt(d.totals.cars)})` }], { key: 'which', value: d.totals.not_read ? 'left' : 'all' });
  const box = el('div'); f.append(box); const MANY = 40; let shown = MANY;
  const draw = () => {
    box.innerHTML = ''; const w = find.value.trim().toLowerCase(); const all = d.cars.filter((c) => (which.value === 'compare' ? only.has(c.plate) || typed.has(c.plate) : which.value === 'all' || !c.read_this_month || typed.has(c.plate)) && [c.plate, c.name].join(' ').toLowerCase().includes(w)); const rows = all.slice(0, shown);
    if (!rows.length) { box.append(note(w ? 'No car matches that.' : 'Every car was read this month.')); return; }
    const t = tableFrom(rows, [{ label: 'Car', key: 'plate', render: carCell }, { label: 'What we know', key: 'km', render: (c) => `${c.km ? `${c.km.added || c.km.how === 'tracker' ? 'About ' : ''}<b>${esc(km(c.km.now))}</b> now` : '<b>Not known</b>'}<div class="dim" data-fx="keep">${esc(kmText(c.km))}</div>${c.typed_id && c.read_this_month && mayRead() ? `<button type="button" class="btn g-act" data-do="undo" data-plate="${esc(c.plate)}">Take it back</button>` : ''}` },
      ...(mayRead() ? [{ label: 'On the dashboard', key: 'box', render: (c) => `<input class="depinput" inputmode="numeric" autocomplete="off" data-km="${esc(c.plate)}" aria-label="Kilometers of ${esc(c.plate)}" value="${esc(typed.get(c.plate)?.km || '')}">${ask.has(c.plate) ? `<div class="note warn" data-fx="keep">${esc(cap(ask.get(c.plate)))}</div><input class="depinput" data-why="${esc(c.plate)}" aria-label="Why the number of ${esc(c.plate)} is right" placeholder="Why it is right" value="${esc(typed.get(c.plate)?.why || '')}">` : ''}` }] : [])], { cards: true, cardLead: 'plate' });
    t.addEventListener('click', (ev) => { const b = ev.target.closest('button[data-do="undo"]'); if (!b) return; const c = d.cars.find((x) => x.plate === b.dataset.plate); openUnder(t, b, (h, cancel) => whoField(reasonForm(h, { title: `Take back the ${km(c.km.read)} of ${c.plate}`, hint: 'The reading before it stands again.', save: 'Take it back', send: (y) => sendCost('/api/upkeep/km/undo', { ...y, id: c.typed_id }), done: redraw, cancel }).who)); });
    box.append(t); if (all.length > rows.length) { const b = el('button', 'btn', `Show ${countOf(Math.min(MANY, all.length - rows.length), 'more car')}`); b.type = 'button'; b.onclick = () => { shown += MANY; draw(); }; const more = el('div', 'depactions'); more.append(b); box.append(more); }
  };
  find.oninput = (e) => { e.stopPropagation(); shown = MANY; draw(); }; which.onchange = (e) => { e.stopPropagation(); shown = MANY; draw(); };
  box.addEventListener('input', (ev) => { const i = ev.target; const p = i.dataset.km || i.dataset.why; if (!p) return; const x = typed.get(p) || {}; if (i.dataset.km) x.km = i.value.trim(); else x.why = i.value.trim(); if (!x.km && !x.why) typed.delete(p); else typed.set(p, x); });
  draw(); if (!mayRead()) return; const filled = () => [...typed].filter(([, x]) => x.km); whoField(f);
  checkLine(f, { self: false, check: 'Check them', save: (o) => `Save ${countOf(o.saved.length, 'car')}`, missing: () => [filled().length ? null : 'Type the kilometers of at least one car.', on.value ? null : 'Choose the day they were read.', ...filled().filter(([p, x]) => !digits(x.km)).map(([p]) => `The kilometers of ${p} are digits only.`)].filter(Boolean),
    ask: async (m) => { const out = await sendCost('/api/upkeep/km', { ...m, rows: filled().map(([plate, x]) => ({ plate, km: x.km, why: x.why || null, on_day: on.value })) }); const odd = (out.left || []).filter((x) => x.ask); const more = odd.some((x) => !ask.has(x.plate)); ask.clear(); for (const x of odd) ask.set(x.plate, x.why); if (more || odd.length) draw(); return out; },
    show: (b, o) => { b.append(note(plainDays(o.sentence))); leftOut(b, o.left, { title: 'Not taken', lead: 'plate' }); }, done: redraw });

  const S = panel('Or load them from one spreadsheet', 'One row for each car. An empty box changes nothing', 'km-sheet'); root.append(S.panel); S.body.append(mustRead('<a class="btn" href="/api/export/car-km.xlsx">Download the list of our cars (Excel)</a> Fill in the column "Kilometers now" and load it here again.', 'c-says')); let when = null;
  sheetForm = sheetLoader(S.body, { path: '/api/upkeep/km/sheet', columns: d.columns, save: (o) => `Save ${countOf(o.saved.length, 'car')}`, back: 'Back to the kilometers', again: back, extra: (h) => { when = input(h, 'Read on, where the file does not say', { type: 'date', value: today(), max: today(), key: 'sheet_day' }); }, about: () => ({ on_day: when.value }),
    show: (b, o) => { leftOut(b, o.left, { title: 'Not taken' }); if (!o.saved.length) return; b.append(heading('Cars that go in')); foldRows(b, tableFrom(o.saved, [{ label: 'Car', key: 'plate', render: (r) => `<b>${esc(r.plate)}</b>` }, { label: 'Kilometers', key: 'km', num: true, render: (r) => esc(km(r.km)) }, { label: 'Read on', key: 'on_day', render: (r) => esc(dayY(r.on_day)) }, { label: 'Before', key: 'was', num: true, render: (r) => (r.was == null ? none('first reading') : esc(km(r.was))) }], { cards: true, cardLead: 'plate' }), { shown: 12, total: o.saved.length, noun: 'car' }); } });
  return sheetForm;
}
const cap = (t) => { const s = plainDays(String(t || '')); return `${s[0]?.toUpperCase() || ''}${s.slice(1)}${/[.?]$/.test(s) ? '' : '.'}`; };

/* ── the rules ────────────────────────────────────────────────────────── */
function rules(root, d, redraw) {
  const P = panel('How often each work is needed', d.rules.length ? 'A rule for one model goes before the rule for all cars' : null, 'due-rules'); root.append(P.panel); const name = (r) => (r.model ? `${r.make} ${r.model}` : 'All cars'); const workOf = (r) => d.works.find((w) => w.code === r.work_type)?.label || r.work_type;
  if (!d.rules.length) P.body.append(note('No rule is set. Take the figures from the maker\u2019s service book of each model.'));
  else { const t = tableFrom(d.rules, [{ label: 'Work', key: 'work_type', render: (r) => `<b>${esc(workOf(r))}</b>` }, { label: 'For', key: 'model', render: (r) => esc(name(r)) }, { label: 'How often', key: 'every_km', render: (r) => `${esc(cap(everyText(r)).replace(/\.$/, ''))}${r.every_km && r.every_months ? '<div class="dim" data-fx="keep">whichever comes first</div>' : ''}` }, { label: 'Why', key: 'why', render: (r) => `<span data-fx="keep">${esc(r.why)}</span><div class="dim" data-fx="keep">${esc(whoName(r.set_by))}, ${esc(dayY(r.set_on))}</div>` },
      { label: 'Action', key: 'go', render: (r) => (mayRuleIt() ? `<button type="button" class="btn g-act" data-do="stop" data-id="${r.id}">Take it off</button>` : none('nothing to do')) }], { cards: true, cardLead: 'work_type' });
    t.addEventListener('click', (ev) => { const b = ev.target.closest('button[data-do]'); if (!b) return; const r = d.rules.find((x) => String(x.id) === b.dataset.id); openUnder(t, b, (h, cancel) => whoField(reasonForm(h, { title: `Take off: ${workOf(r)}, ${name(r)}`, hint: r.model ? 'The rule for all cars then holds for it too.' : 'Nothing is then due for it, except where a model has its own rule.', save: 'Take it off', send: (y) => sendCost('/api/upkeep/rule', { ...y, work_type: r.work_type, make: r.make, model: r.model, stop: true }), done: redraw, cancel }).who)); }); P.body.append(t); }
  if (!mayRuleIt()) return;
  const Q = panel('Set a rule', 'A new rule takes the place of the one before it', 'due-rule'); root.append(Q.panel); const f = el('div', 'depform g-form'); Q.body.append(f); const g = el('div', 'g-grid'); f.append(g);
  const work = select(g, 'Work', [{ code: '', label: 'Choose the work' }, ...d.works.map((w) => ({ code: w.code, label: w.label }))], { key: 'work_type' }); const model = select(g, 'For', [{ code: '', label: `All cars (${fmt(d.totals.cars)})` }, ...d.models.map((m, i) => ({ code: String(i), label: `${m.make} ${m.model} (${fmt(m.cars)})` }))], { key: 'model' });
  const kms = input(g, 'Every so many kilometers', { mode: 'numeric', key: 'every_km', placeholder: '10,000' }); const months = input(g, 'Or every so many months', { mode: 'numeric', key: 'every_months', placeholder: '12', hint: 'With both, whichever comes first.' });
  const nw = el('label', 'g-tickrow', '<input type="checkbox" data-k="not_needed"><span>This model does not need it<span class="dim">An electric car needs no oil service, for example</span></span>'); f.append(nw); const off = nw.querySelector('input'); const sync = () => { nw.hidden = model.value === ''; if (nw.hidden) off.checked = false; kms.closest('.depfield').hidden = months.closest('.depfield').hidden = off.checked; }; model.addEventListener('change', sync); off.addEventListener('change', sync); sync();
  const why = input(f, 'Where the figure comes from', { key: 'why', placeholder: 'The maker\u2019s service book' }); whoField(f);
  checkLine(f, { check: 'See what it will find', save: 'Save the rule', missing: () => [work.value ? null : 'Choose the work.', off.checked || digits(kms.value) || digits(months.value) ? null : 'Type the kilometers, the months or both.', why.value.trim().length < 3 ? 'Say where the figure comes from.' : null].filter(Boolean),
    ask: (m) => { const x = model.value === '' ? {} : d.models[Number(model.value)]; return sendCost('/api/upkeep/rule', { ...m, work_type: work.value, make: x.make || null, model: x.model || null, every_km: off.checked ? null : kms.value.trim() || null, every_months: off.checked ? null : months.value.trim() || null, not_needed: off.checked, why: why.value.trim() }); }, show: (b, o) => { b.append(note(plainDays(o.sentence))); if (o.checks?.length) b.append(checksList(o.checks)); }, done: redraw });
}
