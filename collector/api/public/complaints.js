/* COMPLAINTS AND LOST PROPERTY — what was reported, who follows it, how it ended
   (#complaints, #complaints/new, #complaints/<number>).
   ─────────────────────────────────────────────────────────────────────────
   RUN (docs/RUN-PLAN.md), 2026-12-28; api/desk_routes.js. A lost phone and a
   hotel's complaint lived in a chat: nobody could say who followed it up, by when
   or how it ended, and nothing showed that one driver was in five of them.

   THE FORM LOOKS FOR THE TRIP. A passenger says "a white car, about nine". By the
   booking number, or the car (or the driver) and the time, the bookings that fit
   are offered with how far off each is; a person chooses, and the booking then
   says the car, the driver and the minute itself. With no booking it says who had
   the car, and by what.

   THE LATE ONES STAND FIRST, and every one has a person and a day from the start.
   Each step is a line with its name. Money given back is written as said, never
   booked: the books have their own form.

   A PASSENGER'S NAME AND PHONE are shown only to roles that see passenger details.
   The page says that one is on record, and who can read it (class PAX). */
import { el, esc, panel, note, loading, tableFrom, foldRows, tabBar, countOf, verdict, glance, glanceBand, pageFoot, entity, fmt, dayStr } from './ui.js';
import { href } from './data.js';
import { canDo, levelOf } from './access.js';
import { read, whoField, localBox } from './garage_ui.js';
import { input, area, choice, select, today, addDays, digits, personField, sendCost, checkLine, mustRead, cap1, whoName, dayY, aed } from './car_ui.js';
import { reasonForm, asked } from './cost_ui.js';
import { KINDS, REPORTED, CHANNELS, WHERE, OUTCOMES, nameOf, outcomesFor, DUE_IN } from './desk_model.js';

/* finding.own, drivers.categorise or export, by a role that sees contact details
   (api/access/manifest.json says why export: the Dispatcher holds nothing else). */
export const mayDesk = () => ['finding.own', 'drivers.categorise', 'export'].some(canDo) && ['M', 'F'].includes(levelOf('CT'));
const seesPassenger = () => levelOf('PAX') === 'F';
const clean = (e) => cap1(String(e.message || e).replace(/^\d{3} [a-z_]+: /, ''));
const opts = (list) => list.map(([code, label]) => ({ code, label }));
const when = (s) => (s ? `${dayStr(s)} ${s.slice(11, 16)}` : '');
const APP = { uber: 'Uber', bolt: 'Bolt', yango: 'Yango', hotel: 'Hotel' };
const dueHtml = (c) => (c.closed_at ? `<span class="dim">${esc(nameOf(OUTCOMES, c.outcome))}, ${esc(dayStr(c.closed_at))}</span>` : c.overdue ? `<b class="sp-bad">${countOf(c.days_late, 'day')} late</b><div class="dim" data-fx="keep">due ${esc(dayStr(c.due_on))}</div>` : c.days_late === 0 ? '<b>Today</b>' : esc(dayStr(c.due_on)));
const go = (id) => { location.hash = href('complaints', id).replace(/^.*#/, '#'); };

export async function renderComplaints(root, param) {
  root.innerHTML = '';
  if (param === 'new') return form(root);
  if (/^\d+$/.test(String(param || ''))) return one(root, param);
  return list(root, ['closed', 'all'].includes(param) ? param : 'open');
}

const columns = ({ who = true, car = true } = {}) => [{ label: 'What', key: 'kind', render: (c) => `<a class="lnk" href="${href('complaints', c.id)}">${esc(c.kind_name)}${c.item ? `: ${esc(c.item)}` : ''}</a><div class="dim tx-cut" data-fx="keep">${esc(c.words)}</div>` },
  { label: 'Reported', key: 'reported_at', render: (c) => `${esc(dayStr(c.reported_at))}<div class="dim" data-fx="keep">${esc(c.reported_by_name)}, ${esc(/^(Uber|WhatsApp)/.test(c.channel_name) ? c.channel_name : c.channel_name.toLowerCase())}</div>` },
  ...(who ? [{ label: 'Driver', key: 'driver', render: (c) => (c.person_id ? entity('driver', c.person_id, c.driver) : '<span class="dim">not known yet</span>') }] : []), ...(car ? [{ label: 'Car', key: 'plate', render: (c) => (c.plate ? entity('vehicle', c.plate, c.plate) : '<span class="dim">not known yet</span>') }] : []),
  { label: 'Followed by', key: 'follow_by', render: (c) => esc(whoName(c.follow_by)) }, { label: 'By when', key: 'due_on', render: dueHtml }];

/* ── the list ───────────────────────────────────────────────────────────── */
async function list(root, state) {
  root.append(tabBar([{ id: 'open', label: 'Open' }, { id: 'closed', label: 'Closed' }, { id: 'all', label: 'All' }], state, (id) => href('complaints', id === 'open' ? null : id)));
  const { band, vHost, tilesHost } = glanceBand(root); loading(tilesHost); let d;
  try { d = await read(`/api/desk/complaints?state=${state}`); } catch (e) { if (e?.name === 'WithheldError') throw e; tilesHost.innerHTML = ''; band.append(note(`The complaints could not be read: ${clean(e)}`, 'err')); return null; }
  if (!root.isConnected) return null; tilesHost.innerHTML = ''; const n = d.counts;
  verdict(vHost, { claim: !n.ever ? 'No complaint and no lost item is recorded yet.' : n.open ? `${countOf(n.open, 'case')} ${n.open === 1 ? 'is' : 'are'} open${n.overdue ? `, and ${fmt(n.overdue)} ${n.overdue === 1 ? 'is' : 'are'} late` : ', and none is late'}.` : 'Nothing is open.' });
  glance(tilesHost, [{ key: 'dk-open', label: 'Open', value: fmt(n.open), sub: 'complaints and lost items', hero: true }, { key: 'dk-late', label: 'Late', value: fmt(n.overdue), sub: 'past the day they had to be done by' }, { key: 'dk-lost', label: 'Lost items open', value: fmt(n.lost), sub: 'not given back yet' }, { key: 'dk-none', label: 'No driver known', value: fmt(n.no_driver), sub: 'open, and the trip is not found' }, { key: 'dk-done', label: 'Closed in 30 days', value: fmt(n.closed_30), sub: `${fmt(n.closed)} in all` }]);
  if (mayDesk()) { const r = el('div', 'depactions'); r.innerHTML = `<a class="btn primary" href="${href('complaints', 'new')}">Record a complaint or a lost item</a>`; root.append(r); } else root.append(note('Your role reads this list. Operations, Dispatch, Safety and HR write in it.', 'info'));
  if (d.no_fleet) root.append(note(`${countOf(d.no_fleet, 'open case')} ${d.no_fleet === 1 ? 'is' : 'are'} tied to no car and no driver yet, so ${d.no_fleet === 1 ? 'it is' : 'they are'} in no fleet and not on this list.`, 'warn'));
  const P = panel(state === 'closed' ? 'Closed' : state === 'all' ? 'Every case' : 'Open', state === 'closed' ? 'The newest first' : 'The late ones first, then by the day they must be done by', 'complaint-list'); root.append(P.panel);
  if (!d.rows.length) P.body.append(note(state === 'open' ? 'Nothing is open.' : 'Nothing here yet.', 'ok')); else foldRows(P.body, tableFrom(d.rows, columns(), { cards: true, cardLead: 'kind' }), { shown: 20, total: d.rows.length, noun: 'case', key: 'complaints' });
  pageFoot({ basis: 'Typed by whoever took the call or read the message. A case counts for the driver and the car of its trip once somebody has chosen the trip.' }, root);
  return null;
}

/* ── the trip: looked for, offered, chosen ──────────────────────────────── */
function tripField(form0, { plate = '', person = null, at = '' } = {}) {
  const w = el('div', 'g-wide depform dk-trip'); form0.append(w); let got = null; const chosen = el('div'); const ask = el('div', 'depform');
  const by = choice(ask, 'Which trip was it', [{ code: 'car', label: 'By car and time' }, { code: 'driver', label: 'By driver and time' }, { code: 'number', label: 'By booking number' }], { key: 'trip_by', value: person ? 'driver' : 'car', onPick: () => draw() }); const part = el('div', 'g-grid'); ask.append(part);
  const find = el('button', 'btn', 'Look for the trip'); find.type = 'button'; const out = el('div', 'dk-found'); out.setAttribute('role', 'status'); ask.append(find, out); w.append(chosen, ask); let P = null; let D = null; let T = null; let N = null;
  const draw = () => { const was = T?.value || at; part.innerHTML = ''; out.innerHTML = ''; P = D = T = N = null;
    if (by.value === 'number') N = input(part, 'Booking number', { key: 'booking', wide: true });
    else { if (by.value === 'car') P = input(part, 'Plate', { key: 'plate', value: plate }); else { D = personField(part, 'Driver', { key: 'person' }); D.fill(person); } T = input(part, 'About when', { type: 'datetime-local', key: 'happened_at', value: was }); } };
  const say = () => { chosen.innerHTML = ''; ask.hidden = !!got; if (!got) return; const p = mustRead(`<b>${esc([got.plate, got.driver].filter(Boolean).join(', '))}</b>${got.booking ? `<br>${esc(APP[got.platform] || got.platform)} booking of ${esc(when(got.at))}${got.from_place ? `, from ${esc(got.from_place)}` : ''}` : ''}`, 'c-says'); const b = el('button', 'btn g-act', 'Choose another'); b.type = 'button'; b.onclick = () => { got = null; say(); form0.dispatchEvent(new Event('input', { bubbles: true })); }; chosen.append(p, b); };
  const take = (t) => { got = t; say(); form0.dispatchEvent(new Event('input', { bubbles: true })); };
  find.onclick = async () => { out.innerHTML = ''; const qs = new URLSearchParams(); if (N) { if (!N.value.trim()) { out.append(note('Type the booking number.', 'warn')); return; } qs.set('booking', N.value.trim()); } else { if (!(P ? P.value.trim() : D.value) || !T.value) { out.append(note(P ? 'Type the plate and about when it was.' : 'Choose the driver and about when it was.', 'warn')); return; } qs.set(P ? 'plate' : 'person_id', P ? P.value.trim() : D.value); qs.set('at', T.value); }
    find.disabled = true; let r; try { r = await read(`/api/desk/find?${qs}`); } catch (e) { out.append(note(clean(e), 'err')); return; } finally { find.disabled = false; } if (!w.isConnected) return;
    if (r.none) out.append(note(r.none, 'warn'));
    if (r.had) { const x = el('div', 'dk-hit'); x.innerHTML = `<span>${esc(r.had.driver)} had this car, by ${r.had.from_what === 'handover' ? 'the handover' : 'the last booking before'}, ${esc(when(r.had.at))}.</span>`; if (r.had.person_id) { const b = el('button', 'btn g-act', 'Choose this driver'); b.type = 'button'; b.onclick = () => take({ plate: P.value.trim().toUpperCase(), person_id: r.had.person_id, driver: r.had.driver, happened_at: T.value }); x.append(b); } out.append(x); }
    for (const t of r.rows) { const x = el('div', 'dk-hit'); x.innerHTML = `<span><b>${esc(t.driver || 'driver not known')}</b>, ${esc(t.plate || 'car not known')}<br><span class="dim" data-fx="keep">${esc(APP[t.platform] || t.platform)}, ${esc(when(t.at))}${t.ended_at ? ` to ${esc(t.ended_at.slice(11, 16))}` : ''}${t.status && !/complet|finish/i.test(t.status) ? `, ${esc(String(t.status).toLowerCase().replace(/_/g, ' '))}` : ''}${t.minutes ? `, ${countOf(t.minutes, 'minute')} off` : t.minutes === 0 ? ', at that time' : ''}${t.from_place ? `<br>${esc(t.from_place)}${t.to_place ? ` to ${esc(t.to_place)}` : ''}` : ''}</span></span>`; const b = el('button', 'btn g-act', 'This one'); b.type = 'button'; b.onclick = () => take(t); x.append(b); out.append(x); } };
  draw();
  /* What was typed counts too: a car with no trip found is still a car. */
  return { el: w, body: () => (got ? (got.booking ? { platform: got.platform, booking: got.booking, person_id: got.person_id || null } : { plate: got.plate, person_id: got.person_id, happened_at: got.happened_at }) : { plate: P?.value.trim() || null, person_id: D?.value || null, happened_at: T?.value || null }), typed: () => !!(got || P?.value.trim() || D?.value) };
}
/* Names already used and people with an account; another name can be typed. */
async function followField(form0, value = '') {
  const id = 'dk-people'; const w = input(form0, 'Who follows it up', { key: 'follow_by', value, hint: 'Choose a name or type one.' }); w.setAttribute('list', id); const dl = el('datalist'); dl.id = id; w.after(dl);
  read('/api/desk/people').then((d) => { dl.innerHTML = d.people.map((p) => `<option value="${esc(p)}"></option>`).join(''); }).catch(() => { /* the box still takes a typed name */ }); return w;
}

/* ── recording one ──────────────────────────────────────────────────────── */
async function form(root) {
  const { band, vHost, tilesHost } = glanceBand(root); tilesHost.remove(); verdict(vHost, { claim: 'Write down what was said. Look for the trip, and give it to somebody with a day.' });
  if (!mayDesk()) { band.append(note('Your role reads complaints and does not record one.', 'warn')); return { title: 'Record a complaint' }; }
  const A = asked(); const P = panel('What was reported', null, 'complaint-new'); root.append(P.panel); const f = el('div', 'depform g-form g-grid'); P.body.append(f);
  const kind = choice(f, 'What is it about', opts(KINDS), { key: 'kind', value: A.get('kind'), onPick: () => shape() }); const from = choice(f, 'Who reported it', opts(REPORTED), { key: 'reported_by' }); const channel = choice(f, 'How did it reach us', opts(CHANNELS), { key: 'channel' });
  const words = area(f, 'What happened', { key: 'words', wide: true, placeholder: 'In the words of the person who reported it' }); const itemBox = el('div', 'g-wide g-grid'); f.append(itemBox); const item = input(itemBox, 'What was lost', { key: 'item', placeholder: 'A black phone' }); const where = select(itemBox, 'Where is it now', opts(WHERE.filter((x) => x[0] !== 'given_back')), { key: 'item_where', value: 'not_known' });
  const trip = tripField(f, { plate: A.get('plate') || '', person: A.get('person'), at: A.get('at') || '' });
  const pax = el('div', 'g-wide g-grid'); f.append(pax); const pn = input(pax, 'Passenger’s name', { key: 'passenger_name' }); const pc = input(pax, 'Passenger’s phone or e-mail', { key: 'passenger_contact', hint: seesPassenger() ? null : 'Kept, and not shown again to your role. Management and Finance can read it.' });
  const follow = await followField(f); const due = input(f, 'By when', { type: 'date', key: 'due_on', value: addDays(today(), (DUE_IN[kind.value] || 3)), min: today() }); let set = false; due.addEventListener('change', () => { set = true; }); whoField(f);
  const shape = () => { itemBox.hidden = kind.value !== 'lost_item'; pax.hidden = false; if (!set) { due.value = addDays(today(), (DUE_IN[kind.value] || 3)); due.dispatchEvent(new Event('input')); } }; shape();
  checkLine(f, { check: 'Check it', save: 'Save it', asks: { same_case: ['It is another one, record it', { again: true }] }, missing: () => [kind.value ? null : 'Say what it is about.', from.value ? null : 'Say who reported it.', channel.value ? null : 'Say how it reached us.', words.value.trim().length < 5 ? 'Write what happened.' : null, kind.value === 'lost_item' && !item.value.trim() ? 'Say what was lost.' : null, follow.value.trim() ? null : 'Say who follows it up.', due.value ? null : 'Choose the day.'].filter(Boolean),
    ask: (x) => sendCost('/api/desk/complaint', { ...x, kind: kind.value, reported_by: from.value, channel: channel.value, words: words.value.trim(), item: item.value.trim(), item_where: where.value, passenger_name: pn.value.trim(), passenger_contact: pc.value.trim(), ...trip.body(), follow_by: follow.value.trim(), due_on: due.value }),
    show: (b, o) => { b.append(mustRead(esc(o.sentence.replace(/^Number \d+: /, '').replace(/^./, (c) => c.toUpperCase())), 'c-says')); if (o.no_driver) b.append(note('No driver is tied to it yet. You can save it and look for the trip later.', 'warn')); }, done: (o) => go(o.id) });
  return { title: 'Record a complaint' };
}

/* ── one of them ────────────────────────────────────────────────────────── */
const STEP = { recorded: 'Recorded', note: 'Note', follow: 'Given to', due: 'New day', trip: 'The trip', item: 'The item', closed: 'Closed', opened: 'Opened again', taken_back: 'Taken back' };
async function one(root, id, said = null) {
  const redraw = (words) => { root.innerHTML = ''; return one(root, id, words); }; const { band, vHost, tilesHost } = glanceBand(root); loading(tilesHost); let c;
  try { c = await read(`/api/desk/complaint?id=${encodeURIComponent(id)}`); } catch (e) { if (e?.name === 'WithheldError') throw e; tilesHost.innerHTML = ''; band.append(note(clean(e), 'err'), el('p', null, `<a class="lnk" href="${href('complaints')}">All complaints and lost property</a>`)); return { title: `Case ${id}` }; }
  if (!root.isConnected) return null; tilesHost.innerHTML = ''; const lost = c.kind === 'lost_item'; const gone = !!c.undone_at; const may = mayDesk() && !gone;
  verdict(vHost, { claim: gone ? `Taken back by ${whoName(c.undone_by)}: ${c.undone_why}.` : c.closed_at ? `Closed by ${whoName(c.closed_by)} on ${dayY(c.closed_at.slice(0, 10))}: ${c.outcome_name.toLowerCase()}${c.refund_said ? `, ${aed(c.refund_said)} said, not booked here` : ''}.` : `${whoName(c.follow_by)} follows it${c.overdue ? `. It is ${countOf(c.days_late, 'day')} late.` : c.days_late === 0 ? ', to be done today.' : `, until ${dayStr(c.due_on)}.`}` });
  glance(tilesHost, [{ key: 'dk-kind', label: 'About', value: c.kind_name, sub: `case ${c.id}`, hero: true }, lost ? { key: 'dk-item', label: 'The item is', value: c.item_where_name, sub: c.item } : { key: 'dk-by', label: 'Reported by', value: c.reported_by_name, sub: c.channel_name }, { key: 'dk-driver', label: 'Driver', ...(c.driver ? { value: c.driver, sub: c.booking ? 'by the booking' : 'chosen by hand' } : { na: 'not known yet' }) }, { key: 'dk-car', label: 'Car', ...(c.plate ? { value: c.plate, sub: c.happened_at ? when(c.happened_at) : 'the time is not known' } : { na: 'not known yet' }) }]);
  if (said) { const n = note(said, 'ok'); n.dataset.fx = 'keep'; root.append(n); }
  const W = panel('What was reported', null, 'complaint-what'); root.append(W.panel); W.body.append(el('p', 'tx-words', esc(c.words)));
  const pax = c.passenger_name || c.passenger_contact ? [c.passenger_name, c.passenger_contact].filter(Boolean).map(esc).join(', ') : c.has_contact ? `<span class="dim">on record, not shown to your role. Management and Finance can read it</span>` : '<span class="dim">not written down</span>';
  W.body.append(tableFrom([['Reported', `${esc(c.reported_by_name)}, ${esc(c.channel_name)}, ${esc(when(c.reported_at))}`], ['Passenger', pax], ['Driver', c.person_id ? entity('driver', c.person_id, c.driver) : '<span class="dim">not known yet</span>'], ['Car', c.plate ? entity('vehicle', c.plate, c.plate) : '<span class="dim">not known yet</span>'], ['Trip', c.booking ? `<a class="lnk" href="${href('trip', c.platform, c.booking)}">${esc(APP[c.platform] || c.platform)}, ${esc(when(c.trip?.at || c.happened_at))}</a>${c.trip?.from_place ? `<div class="dim" data-fx="keep">${esc(c.trip.from_place)}${c.trip.to_place ? ` to ${esc(c.trip.to_place)}` : ''}</div>` : ''}` : c.happened_at ? `no booking chosen, about ${esc(when(c.happened_at))}` : '<span class="dim">not known yet</span>'], ...(lost ? [['The item', `${esc(c.item)}<div class="dim" data-fx="keep">${esc(c.item_where_name)}</div>`]] : []), ['Written down by', `${esc(whoName(c.entered_by))}, ${esc(when(c.entered_at))}`]].map(([a, b]) => ({ a, b })), [{ label: 'About it', key: 'a' }, { label: 'What we know', key: 'b', render: (r) => r.b }], { compact: true }));
  if (may) stepsPanel(root, c, lost, redraw);
  /* A warning is a note on the driver, kept on the page for those. */
  if (c.outcome === 'warning' && c.person_id && canDo('drivers.categorise')) root.append(el('p', null, `<a class="btn" href="${href('driver-notes', 'new', null, { person: c.person_id, cause: 'complaint', ref: c.id })}">Write the warning on the driver’s record</a>`));
  const H = panel('What was done', 'The newest first', 'complaint-steps'); root.append(H.panel);
  H.body.append(tableFrom(c.steps, [{ label: 'When', key: 'at', render: (s) => `${esc(when(s.at))}<div class="dim" data-fx="keep">${esc(whoName(s.by))}</div>` }, { label: 'What', key: 'what', render: (s) => `<b>${esc(STEP[s.what] || s.what)}</b>${s.now_is ? ` ${esc(s.what === 'due' || s.what === 'opened' ? dayY(s.now_is) : s.what === 'follow' ? whoName(s.now_is) : s.now_is)}` : ''}${s.was ? `<span class="dim" data-fx="keep">, before: ${esc(s.what === 'due' ? dayY(s.was) : s.was)}</span>` : ''}${s.words ? `<div>${esc(s.words)}</div>` : ''}` }], { cards: true, cardLead: 'at' }));
  root.append(el('p', 'cap', `<a class="lnk" href="${href('complaints')}">All complaints and lost property</a>`));
  return { title: `${c.kind_name}, case ${c.id}` };
}
function stepsPanel(root, c, lost, redraw) {
  const P = panel('What to do now', null, 'complaint-do'); root.append(P.panel); const row = el('div', 'depactions'); const under = el('div', 'g-under'); P.body.append(row, under); const off = () => { under.innerHTML = ''; for (const b of row.children) b.setAttribute('aria-expanded', 'false'); }; const done = (o) => redraw(o.sentence);
  const button = (label, draw, primary = false) => { const b = el('button', `btn${primary ? ' primary' : ''}`, esc(label)); b.type = 'button'; b.setAttribute('aria-expanded', 'false'); b.onclick = () => { const open = b.getAttribute('aria-expanded') === 'true'; off(); if (open) return; b.setAttribute('aria-expanded', 'true'); const f = el('div', 'depform g-form'); under.append(f); draw(f); under.querySelector('input,textarea,select,.depchip')?.focus({ preventScroll: true }); }; row.append(b); };
  const save = (f, o) => { whoField(f); checkLine(f, { cancel: off, done, show: (b, x) => b.append(mustRead(esc(x.sentence), 'c-says')), ...o, ask: (x) => sendCost(o.path || '/api/desk/step', { ...x, id: c.id, ...o.body() }) }); };
  if (c.closed_at) { button('Open it again', (f) => { const why = input(f, 'Why', { key: 'why' }); const due = input(f, 'By when', { type: 'date', key: 'due_on', value: addDays(today(), (DUE_IN[c.kind] || 3)), min: today() }); save(f, { missing: () => (why.value.trim().length < 3 ? ['Say why, in a few words.'] : []), body: () => ({ what: 'opened', words: why.value.trim(), due_on: due.value }) }); }); return; }
  button('Close it', (f) => { const list = outcomesFor(c.kind).filter((x) => x[0] !== 'warning' || c.person_id); const part = el('div', 'depform g-form'); let sum = null; const how = choice(f, 'How did it end', opts(list), { key: 'outcome', onPick: (v) => { part.innerHTML = ''; sum = v === 'refunded' ? input(part, 'Given back, in AED', { mode: 'decimal', key: 'refund', hint: 'Written down here, not booked. The money itself is booked in Finance.' }) : null; if (v === 'warning') part.append(mustRead('After it is closed, the page opens the driver’s record for the warning itself.', 'cap')); } }); f.append(part); const words = area(f, 'In a few words', { key: 'closed_words' });
    save(f, { path: '/api/desk/close', save: 'Close it', missing: () => (how.value ? [] : ['Say how it ended.']), body: () => ({ outcome: how.value, words: words.value.trim(), refund: sum ? digits(sum.value) : null }) }); }, true);
  button('Add a note', (f) => { const w = area(f, 'The note', { key: 'note' }); save(f, { missing: () => (w.value.trim() ? [] : ['Write the note.']), body: () => ({ what: 'note', words: w.value.trim() }) }); });
  if (lost) button('Where the item is', (f) => { const w = select(f, 'The item is', opts(WHERE.filter((x) => !['given_back', 'not_found'].includes(x[0]))), { key: 'item_where', value: c.item_where }); const n = input(f, 'Note', { key: 'note', hint: 'Given back or never found: close it instead.' }); save(f, { body: () => ({ what: 'item', item_where: w.value, words: n.value.trim() }) }); });
  button(c.person_id || c.plate ? 'Another trip or driver' : 'Find the trip', (f) => { const t = tripField(f, { plate: c.plate || '', at: c.happened_at ? c.happened_at.replace(' ', 'T') : localBox() }); save(f, { missing: () => (t.typed() ? [] : ['Choose the trip, the car or the driver.']), body: () => ({ what: 'trip', ...t.body() }) }); });
  button('Who follows it, by when', async (f) => { const w = await followField(f, c.follow_by); const due = input(f, 'By when', { type: 'date', key: 'due_on', value: c.due_on < today() ? addDays(today(), 1) : c.due_on, min: today() }); save(f, { missing: () => (w.value.trim() ? [] : ['Say who follows it up.']), body: () => ({ what: 'follow', follow_by: w.value.trim(), due_on: due.value }) }); });
  button('Take it back', (f) => { const R = reasonForm(f, { title: 'Recorded by mistake', save: 'Take it back', danger: true, send: (x) => sendCost('/api/desk/undo', { ...x, id: c.id }), done, cancel: off }); whoField(R.who); });
}

/* ── on a driver's page and on a car's page ─────────────────────────────── */
export async function complaintsPanel(host, { person = null, plate = null }) {
  const P = panel(`Complaints and lost items: this ${person ? 'driver' : 'car'}`, null, 'complaints-here'); host.append(P.panel); loading(P.body); let d;
  try { d = await read(`/api/desk/complaints?state=all&${person ? `person_id=${encodeURIComponent(person)}` : `plate=${encodeURIComponent(plate)}`}`); } catch (e) { P.body.innerHTML = ''; P.body.append(note(e?.name === 'WithheldError' ? 'Not shown to your role.' : `These could not be read: ${clean(e)}`, 'warn')); return; }
  if (!host.isConnected) return; P.body.innerHTML = ''; const n = d.counts; const about = person ? 'driver' : 'car';
  P.body.append(el('p', 'cap', n.ever ? `${countOf(n.ever, 'case')} about this ${about}, ${fmt(n.open)} open${n.overdue ? `, ${fmt(n.overdue)} late` : ''}.` : `No complaint and no lost item is recorded for this ${about}.`));
  if (d.rows.length) foldRows(P.body, tableFrom(d.rows, columns({ who: !person, car: !!person }), { cards: true, cardLead: 'kind' }), { shown: 5, total: d.rows.length, noun: 'case' });
  if (mayDesk()) P.body.append(el('p', null, `<a class="lnk" href="${href('complaints', 'new', null, person ? { person } : { plate })}">Record one about this ${about}</a>`));
}
