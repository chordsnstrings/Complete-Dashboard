/* SHIFT PLAN — who drives which car, day by day (#shift-plan).
   ─────────────────────────────────────────────────────────────────────────
   RUN (docs/RUN-PLAN.md), 2026-12-28; api/shift_routes.js. Until now the plan was
   a sheet or a chat, and in the morning nobody could say which cars stood free,
   which drivers had none, or whether a planned driver was on leave. Every fact
   for it was already here: who had each car (handovers and bookings), who is away,
   what is in the garage, which papers ran out.

   Four screens at one address: a day (#shift-plan, #shift-plan/2026-12-29), a week
   (#shift-plan/week/2026-12-28), the shift times and the usual cars
   (#shift-plan/settings). The day opens on what still needs a hand: cars with
   nobody and drivers with no car, side by side, put together with one form that
   then opens the handover with both names in it.

   NOBODY TYPES 140 ROWS. "Fill the day" proposes from who really had each car, the
   day before, the same day last week or the usual cars; what cannot be is left out
   and named with the reason, and the rest is saved at once.

   A finished day shows the plan beside what happened. What is not read yet says so
   and up to when it is read: an empty line would read as "did not come". */
import { el, esc, panel, note, loading, tableFrom, foldRows, tabBar, countOf, verdict, glance, glanceBand, pageFoot, entity, fmt, dayStr, dayField } from './ui.js';
import { href } from './data.js';
import { canDo, fleetLabel } from './access.js';
import { read } from './garage_ui.js';
import { input, select, choice, today, addDays, whoField, sendCost, checkLine, mustRead, cap1, whoName, heading, dayY, mayPaper, openUnder } from './car_ui.js';
import { reasonForm, asked } from './cost_ui.js';
import { reach } from './reach.js';
import { fleetChips, fleetNow } from './to_review.js';
import { downloadFile } from './target.js';

/* The change needs one of two present rights (api/access/manifest.json). */
export const mayPlan = () => canDo('garage.record') || canDo('drivers.categorise') || canDo('desk.record');
const isDay = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ''));
const withFleet = (path) => (fleetNow() ? `${path}${path.includes('?') ? '&' : '?'}fleet=${encodeURIComponent(fleetNow())}` : path);
const dayWord = (d) => (d === today() ? 'Today' : d === addDays(today(), 1) ? 'Tomorrow' : d === addDays(today(), -1) ? 'Yesterday' : null);
const longDay = (d) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
const dayTitle = (d) => (dayWord(d) ? `${dayWord(d)}, ${longDay(d)}` : longDay(d));
const clean = (e) => cap1(String(e.message || e).replace(/^\d{3} [a-z_]+: /, ''));
const tabs = (on) => tabBar([{ id: 'day', label: 'One day' }, { id: 'week', label: 'A week' }, { id: 'settings', label: 'Shift times and usual cars' }], on, (id) => href('shift-plan', id === 'day' ? null : id));
const buttonOf = (label, onclick, primary = false) => { const b = el('button', `btn${primary ? ' primary' : ''}`, esc(label)); b.type = 'button'; b.onclick = onclick; return b; };
const says = (root, words) => { const n = note(words, 'ok'); n.dataset.fx = 'keep'; (root.querySelector('.sp-says') || root).prepend(n); };

export async function renderShiftPlan(root, param, sub) {
  root.innerHTML = '';
  if (param === 'week') return week(root, isDay(sub) ? sub : today());
  if (param === 'settings') return settings(root);
  return day(root, isDay(param) ? param : today());
}

/* ── one day ────────────────────────────────────────────────────────────── */
async function day(root, d0, said = null) {
  const redraw = (words = null) => { root.innerHTML = ''; return day(root, d0, words); };
  root.append(tabs('day')); const { band, vHost, tilesHost } = glanceBand(root); loading(tilesHost); let d;
  try { d = await read(withFleet(`/api/shift/day?day=${d0}`)); } catch (e) { if (e?.name === 'WithheldError') throw e; tilesHost.innerHTML = ''; band.append(note(`The plan could not be read: ${clean(e)}`, 'err')); return null; }
  if (!root.isConnected) return null; const n = d.counts; const o = n.outcome; const past = d0 < d.today; const may = mayPlan() && !past;
  const shiftName = (c) => d.shifts.find((s) => s.code === c)?.name || c;
  verdict(vHost, { claim: `${dayTitle(d0)}: ${!n.rows ? (past ? 'nobody planned this day.' : `nobody is planned yet. ${countOf(n.can_work, 'car')} can go out.`)
    : past ? `${countOf(n.drivers, 'driver')} on ${countOf(n.planned_cars, 'car')}. ${o.here ? `${fmt(o.here)} came to the car they were planned on.` : ''}${o.other_car ? ` ${fmt(o.other_car)} took another car.` : ''}${o.nothing ? ` ${fmt(o.nothing)} ${o.nothing === 1 ? 'was' : 'were'} not seen.` : ''}${o.unknown ? ` ${fmt(o.unknown)} not known yet.` : ''}`.trim()
      : `${countOf(n.drivers, 'driver')} on ${countOf(n.planned_cars, 'car')}. ${n.free ? `${countOf(n.free, 'car')} ${n.free === 1 ? 'has' : 'have'} nobody` : 'Every car that can go out has a driver'}${n.no_car ? `, and ${countOf(n.no_car, 'driver')} ${n.no_car === 1 ? 'has' : 'have'} no car.` : '.'}`}` });
  tilesHost.innerHTML = '';
  glance(tilesHost, [{ key: 'sp-cars', label: 'Cars with a driver', value: fmt(n.planned_cars), sub: `of ${fmt(n.can_work)} that can go out`, hero: true }, { key: 'sp-free', label: 'Cars with nobody', value: fmt(n.free), sub: `${n.free_ask ? `${fmt(n.free_ask)} of them to ask about, ` : ''}${fmt(n.cars - n.can_work)} more cannot go out` },
    { key: 'sp-nocar', label: 'Drivers with no car', value: fmt(n.no_car), sub: n.no_car_quiet ? `${fmt(n.no_car_quiet)} more had no booking in 30 days` : 'all had a booking in 30 days' },
    past ? { key: 'sp-here', label: 'Came as planned', ...(n.rows ? { value: fmt(o.here), sub: o.unknown ? `${fmt(o.unknown)} not known yet` : `of ${countOf(n.rows, 'planned row')}` } : { na: 'nothing was planned' }) }
      : { key: 'sp-look', label: 'To look at', value: fmt(n.problems), sub: n.problems ? 'planned, and cannot be' : n.rows ? 'nothing on the plan is in the way' : 'nothing is planned yet' }]);

  const bar = el('div', 'sp-bar sp-noprint'); root.append(bar);
  const step = (x, label) => { const a = el('a', 'btn', label); a.href = href('shift-plan', x === today() ? null : x); return a; };
  const pick = el('input', 'depinput sp-day'); pick.type = 'date'; pick.value = d0; pick.setAttribute('aria-label', 'The day'); pick.onchange = () => { if (isDay(pick.value)) location.hash = href('shift-plan', pick.value).replace(/^.*#/, '#'); };
  bar.append(step(addDays(d0, -1), '← Day before'), dayField(pick), step(addDays(d0, 1), 'Day after →'), ...(d0 === today() ? [] : [step(today(), 'Today')]));
  const chips = fleetChips(() => redraw()); if (chips) bar.append(chips);
  const told = el('div', 'sp-says'); root.append(told); if (said) says(root, said);
  if (!d.times.confirmed) { const t = note(`Shift times: ${d.shifts.map((s) => `${s.name} ${s.starts} to ${s.ends}`).join(', ')}. Read from when bookings are taken; nobody has confirmed them. `, 'info'); t.append(el('a', 'lnk', mayPlan() ? 'Confirm or change them' : 'See them')); t.lastChild.href = href('shift-plan', 'settings'); told.append(t); }

  if (may) fillPanel(root, d, redraw);
  /* Two lists that belong together come first on a day that is still open. */
  if (!past) togetherPanel(root, d, may, redraw);
  carsPanel(root, d, { may, past, shiftName, redraw });
  if (!past && d.cannot.length) { const P = panel('Drivers who cannot come', 'Not on the list above, each with the reason', 'shift-cannot'); root.append(P.panel); P.panel.classList.add('sp-noprint');
    foldRows(P.body, tableFrom(d.cannot, [{ label: 'Driver', key: 'name', render: (p) => `${entity('driver', p.person_id, p.name)}${ring(p)}` }, { label: 'Why', key: 'why', render: (p) => esc(p.why) }, { label: 'Usual car', key: 'usual_plate', render: (p) => (p.usual_plate ? entity('vehicle', p.usual_plate, p.usual_plate) : '<span class="dim">none set</span>') }], { cards: true, cardLead: 'name' }), { shown: 8, total: d.cannot.length, noun: 'driver', key: 'sp-cannot' }); }
  changesPanel(root, d0, shiftName);
  const act = el('div', 'depactions sp-noprint'); root.append(act); const words = el('p', 'cap'); words.setAttribute('role', 'status');
  act.append(buttonOf('Print this day', () => { root.querySelectorAll('.sp-cars tr[hidden]').forEach((tr) => { tr.hidden = false; tr.dataset.was = '1'; }); window.print(); root.querySelectorAll('.sp-cars tr[data-was]').forEach((tr) => { tr.hidden = true; delete tr.dataset.was; }); }),
    buttonOf('Excel of this day', async () => { words.textContent = 'Making the file'; try { words.textContent = `Saved as ${await downloadFile(withFleet(`/api/export/shift-plan.xlsx?day=${d0}`), `shift-plan-${d0}.xlsx`)}.`; } catch (e) { words.textContent = e.message; } }));
  if (may && n.rows) act.append(buttonOf('Take the whole day back', (ev) => { const h = el('div', 'g-under'); ev.target.closest('.depactions').after(h); ev.target.disabled = true;
    const R = reasonForm(h, { title: `Take all ${countOf(n.rows, 'row')} of ${longDay(d0)} back`, save: 'Take the day back', send: (x) => sendCost(withFleet('/api/shift/undo'), { ...x, day: d0 }), done: (out) => redraw(out.sentence), cancel: () => { h.remove(); ev.target.disabled = false; }, danger: true }); whoField(R.who); }));
  root.append(words);
  if (!mayPlan()) root.append(note('Your role reads the plan. Operations, the Dispatcher, the Technician and HR change it.', 'info'));
  pageFoot({ basis: past ? 'What happened is read from bookings and from Uber’s minutes online. A driver counts in the shift the booking started in.' : 'A car can go out when it is ours, its papers are valid that day, and it is not in the garage or off the road. A driver has no car when nothing is planned for them that day.' }, root);
  return null;
}

/* ── fill the day from what is known ────────────────────────────────────── */
function fillPanel(root, d, redraw) {
  const P = panel('Fill the day', 'A proposal from what the app knows. Nothing is saved before you have seen it, and what is planned already stays', 'shift-fill'); P.panel.classList.add('sp-noprint'); root.append(P.panel);
  const f = el('div', 'depform g-form'); P.body.append(f);
  const from = choice(f, 'Start from', [{ code: 'last', label: 'Who had each car last' }, { code: 'yesterday', label: 'The day before' }, { code: 'last_week', label: 'The same day last week' }, { code: 'usual', label: 'The usual cars' }], { key: 'from', value: d.counts.rows ? null : 'last' }); whoField(f);
  checkLine(f, { check: 'See who goes where', save: (o) => `Put ${countOf(o.add.length, 'driver')} on the plan`, missing: () => (from.value ? [] : ['Choose what the day starts from.']), ask: (x) => sendCost(withFleet('/api/shift/fill'), { ...x, day: d.day, from: from.value }), done: (o) => redraw(o.sentence),
    show: (b, o) => { const name = (c) => d.shifts.find((s) => s.code === c)?.name || c;
      b.append(mustRead(`<b>${countOf(o.add.length, 'driver')}</b> on ${longDay(d.day)}, from ${esc(o.from)}.${o.left.length ? ` <b>${countOf(o.left.length, 'row')}</b> left out.` : ''}`, 'c-says'));
      const list = (title, rows, why, open) => { if (!rows.length) return; const x = el('details', 'c-fold'); x.open = open; x.innerHTML = `<summary>${esc(title)}</summary>`; x.append(tableFrom(rows, [{ label: 'Car', key: 'plate' }, { label: 'Shift', key: 'shift', render: (r) => esc(name(r.shift)) }, { label: 'Driver', key: 'name' }, ...(why ? [{ label: 'Why', key: 'why', render: (r) => esc(r.why) }] : [])], { compact: true })); b.append(x); };
      list(`Left out, ${countOf(o.left.length, 'row')}`, o.left, true, o.left.length < 9); list(`On the plan, ${countOf(o.add.length, 'row')}`, o.add, false, o.add.length < 9); } });
}

/* ── the free cars and the drivers with no car, put together ────────────── */
function togetherPanel(root, d, may, redraw) {
  /* A car somebody has to ask about first stands last. */
  const free = d.cars.filter((c) => c.can_work && !c.planned.length).sort((a, b) => a.asks.length - b.asks.length); const P = panel('Cars with nobody, drivers with no car', may ? 'Choose one of each. A driver’s last car and a car’s last driver are beside them' : null, 'shift-together'); P.panel.classList.add('sp-noprint'); root.append(P.panel);
  if (!free.length && !d.no_car.length) { P.body.append(note('Every car that can go out has a driver, and every driver has a car.', 'ok')); return; }
  let car = null; let man = null; let shift = null; const bar = el('div'); if (may) P.body.append(bar);
  const two = el('div', 'sp-two'); P.body.append(two); const lists = {};
  const mark = () => { for (const k of ['car', 'man']) for (const b of lists[k]?.querySelectorAll('button[data-pick]') || []) { const on = b.dataset.pick === String(k === 'car' ? car?.plate : man?.person_id); b.setAttribute('aria-pressed', String(on)); b.classList.toggle('primary', on); b.textContent = on ? 'Chosen' : 'Choose'; } };
  const form = () => { bar.innerHTML = ''; mark(); if (!car || !man) { bar.append(note(car ? `${car.plate} is chosen. Now choose the driver.` : man ? `${man.name} is chosen. Now choose the car.` : 'Choose a car and a driver below.', 'info')); return; }
    const f = el('div', 'depform g-form'); bar.append(f); f.append(el('p', 'g-formhead', `${esc(man.name)} on ${esc(car.plate)}`));
    const s = choice(f, 'Shift', d.shifts.filter((x) => car.free.includes(x.code)).map((x) => ({ code: x.code, label: `${x.name}, ${x.starts} to ${x.ends}` })), { key: 'shift', value: car.free.includes(shift || man.usual_shift) ? shift || man.usual_shift : null, onPick: (v) => { shift = v; } }); whoField(f);
    /* The handover is at the car, so it opens for today only, and only for a
       role that may record one. The car's last driver gives it. */
    const now = d.day === d.today && mayPaper() && car.last?.person_id !== man.person_id; const give = car.last?.from === 'handover' || car.last ? car.last?.person_id : null;
    checkLine(f, { save: now ? 'Save and open the handover' : 'Save', cancel: () => { car = null; man = null; form(); }, missing: () => (s.value ? [] : ['Choose the shift.']), asks: { asks: ['Yes, that is right', { agreed: true }] },
      ask: (x) => sendCost(withFleet('/api/shift/row'), { ...x, day: d.day, plate: car.plate, person_id: man.person_id, shift: s.value }), show: checked,
      done: (o) => { if (now) { location.hash = href('handover', 'new', null, { plate: car.plate, from: give || '', to: man.person_id }).replace(/^.*#/, '#'); return null; } return redraw(o.sentence); } });
    if (P.panel.getBoundingClientRect().top < 0) bar.scrollIntoView({ block: 'center', behavior: 'smooth' }); };
  const box = (key, title, rows, cols, noun, search, none) => { const h = el('div'); two.append(h); h.append(el('h4', 'c-head', `${esc(title)}: ${fmt(rows.length)}`)); if (!rows.length) { h.append(note(none, 'ok')); return; } let ask = null; const host = el('div'); lists[key] = host;
    const draw = () => { host.innerHTML = ''; const t = (ask?.value || '').trim().toLowerCase(); const l = t ? rows.filter((r) => search(r).toLowerCase().includes(t)) : rows; if (!l.length) { host.append(note('Nothing fits that.', 'info')); return; } foldRows(host, tableFrom(l, cols, { compact: true }), { shown: 8, total: l.length, noun }); mark(); };
    if (rows.length > 8) { ask = el('input', 'depinput'); ask.type = 'search'; ask.placeholder = key === 'car' ? 'Find a plate or a model' : 'Find a name or a plate'; ask.setAttribute('aria-label', ask.placeholder); ask.oninput = draw; h.append(ask); } h.append(host); draw();
    host.onclick = (ev) => { const b = ev.target.closest('button[data-pick]'); if (!b) return; if (key === 'car') car = car?.plate === b.dataset.pick ? null : rows.find((r) => r.plate === b.dataset.pick); else man = String(man?.person_id) === b.dataset.pick ? null : rows.find((r) => String(r.person_id) === b.dataset.pick); form(); }; };
  const pickCol = (id) => (may ? [{ label: '', key: 'pick', render: (r) => `<button type="button" class="btn g-act" data-pick="${esc(r[id])}" aria-pressed="false">Choose</button>` }] : []);
  box('car', 'Cars with nobody', free, [{ label: 'Car', key: 'plate', render: (c) => `${entity('vehicle', c.plate, c.plate)}<div class="dim" data-fx="keep">${esc(c.name || fleetLabel(c.fleet_id))}</div>${askHtml(c)}` }, { label: 'Last driver', key: 'last', render: (c) => lastHtml(c.last) }, ...pickCol('plate')], 'car', (c) => `${c.plate} ${c.name || ''} ${c.last?.name || ''}`, 'Every car that can go out has a driver.');
  box('man', 'Drivers with no car', d.no_car, [{ label: 'Driver', key: 'name', render: (p) => `${entity('driver', p.person_id, p.name)}${ring(p)}` }, { label: 'Last car', key: 'last_plate', render: (p) => (p.last_plate ? `${esc(p.last_plate)}<div class="dim" data-fx="keep">${esc(dayStr(p.last_day))}</div>` : '<span class="dim">no booking on record</span>') }, ...pickCol('person_id')], 'driver', (p) => `${p.name} ${p.last_plate || ''} ${p.usual_plate || ''}`, 'Every driver who can come has a car.');
  if (may) form();
}
/* Call or text the driver from their own line; never on paper. */
const ring = (p) => { const h = reach({ person: p.person_id, name: p.name, about: 'shift' }); return h ? `<div class="sp-noprint sp-ring">${h}</div>` : ''; };
const askHtml = (c) => c.asks.map((x) => `<div class="sp-out" data-fx="keep"><b class="sp-warn">Ask</b> ${esc(x)}</div>`).join('');
const lastHtml = (l) => (l ? `${esc(l.name || 'the office')}<div class="dim" data-fx="keep">${esc(dayStr(l.on))}, by ${l.from === 'handover' ? 'a handover' : 'a booking'}</div>` : '<span class="dim">nobody on record</span>');

/* ── every car, by shift ────────────────────────────────────────────────── */
const STATE = { here: ['Came', 'ok'], other_car: ['Another car', 'warn'], online: ['Online', 'ok'], nothing: ['Not seen', 'bad'], not_yet: ['Not yet', 'dim'], to_come: ['', 'dim'], unknown: ['Not known', 'dim'] };
const outcomeHtml = (x) => (!x || x.state === 'to_come' ? '' : `<div class="sp-out" data-fx="keep"><b class="sp-${STATE[x.state][1]}">${STATE[x.state][0]}</b> ${esc(x.text.replace(/^Not (seen|known yet|known): ?/, ''))}</div>`);
function carsPanel(root, d, { may, past, shiftName, redraw }) {
  const P = panel(past ? 'The plan and what happened' : 'Every car', `${d.shifts.map((s) => `${s.name} ${s.starts} to ${s.ends}`).join(', ')}`, 'shift-cars'); P.panel.classList.add('sp-cars'); root.append(P.panel);
  const KIND = [['all', 'All', () => true], ['on', 'With a driver', (c) => c.planned.length], ['free', 'With nobody', (c) => c.can_work && !c.planned.length], ...(d.day === d.today ? [['idle', 'Free since yesterday', (c) => c.idle]] : []), ['look', 'To look at', (c) => c.planned.some((r) => r.problems.length)], ['out', 'Cannot go out', (c) => !c.can_work], ...(past || d.day === d.today ? [['other', 'Driven, not planned', (c) => c.not_planned.length]] : [])].filter(([k, , f]) => k === 'all' || d.cars.some(f));
  let kind = KIND.some(([k]) => k === asked().get('cars')) ? asked().get('cars') : 'all'; const bar = el('div', 'toolbar sp-noprint'); const ask = el('input'); ask.type = 'search'; ask.placeholder = 'Find a plate or a driver'; ask.setAttribute('aria-label', 'Find a plate or a driver'); const chips = el('span', 'chips'); chips.setAttribute('role', 'group'); chips.setAttribute('aria-label', 'Which cars'); bar.append(ask, chips); P.body.append(bar); const host = el('div'); P.body.append(host);
  for (const [k, l, f] of KIND) { const b = el('button', `chip${k === kind ? ' on' : ''}`, `${esc(l)} ${fmt(d.cars.filter(f).length)}`); b.type = 'button'; b.setAttribute('aria-pressed', String(k === kind)); b.onclick = () => { kind = k; for (const x of chips.children) { x.classList.toggle('on', x === b); x.setAttribute('aria-pressed', String(x === b)); } draw(); }; chips.append(b); }
  const cell = (c, s) => { const on = c.planned.filter((r) => r.shift === s.code); const extra = c.not_planned.filter((r) => r.shift === s.code);
    return [...on.map((r) => `<div class="sp-who">${entity('driver', r.person_id, r.name)}${may ? ` <button type="button" class="btn g-act sp-noprint" data-do="change-${r.id}" data-id="${r.id}">Change</button>` : ''}${past ? '' : ring(r)}${outcomeHtml(r.outcome)}${r.problems.map((p) => `<div class="sp-out" data-fx="keep"><b class="sp-bad">Look</b> ${esc(p)}</div>`).join('')}${r.asked ? `<div class="dim" data-fx="keep">Asked and agreed: ${esc(r.asked)}</div>` : ''}</div>`),
      ...extra.map((r) => `<div class="sp-out" data-fx="keep"><b class="sp-warn">Not planned</b> ${entity('driver', r.person_id, r.name)}, ${countOf(r.bookings, 'booking')}</div>`),
      ...(on.length ? [] : c.can_work && may ? [`<button type="button" class="btn g-act sp-noprint" data-do="put-${s.code}" data-plate="${esc(c.plate)}" data-shift="${esc(s.code)}">Put a driver</button><span class="dim sp-only">nobody</span>`] : extra.length ? [] : [`<span class="dim">${c.can_work ? 'nobody' : 'cannot go out'}</span>`])].join(''); };
  const draw = () => { host.innerHTML = ''; const t = ask.value.trim().toLowerCase(); const f = KIND.find(([k]) => k === kind)[2]; const rows = d.cars.filter((c) => f(c) && (!t || `${c.plate} ${c.name || ''} ${c.planned.map((r) => r.name).join(' ')} ${c.last?.name || ''}`.toLowerCase().includes(t)));
    if (!rows.length) { host.append(note('No car fits that.', 'info')); return; }
    const table = tableFrom(rows, [{ label: 'Car', key: 'plate', render: (c) => `${entity('vehicle', c.plate, c.plate)}<div class="dim" data-fx="keep">${esc(c.name || fleetLabel(c.fleet_id))}</div>${c.stops.map((x) => `<div class="sp-out" data-fx="keep"><b class="sp-bad">Cannot go out</b> ${esc(x)}</div>`).join('')}${askHtml(c)}` },
      ...d.shifts.map((s) => ({ label: s.name, key: `s_${s.code}`, render: (c) => cell(c, s) })), ...(past ? [] : [{ label: 'Had it last', key: 'last', render: (c) => lastHtml(c.last) }])], { cards: true, cardLead: 'plate' });
    foldRows(host, table, { shown: 25, total: rows.length, noun: 'car', key: 'sp-cars' });
    table.addEventListener('click', (ev) => { const b = ev.target.closest('button[data-do]'); if (!b) return; if (b.dataset.id) openUnder(table, b, (h, off) => changeForm(h, d, d.cars.flatMap((c) => c.planned.map((r) => ({ ...r, plate: c.plate }))).find((r) => String(r.id) === b.dataset.id), shiftName, off, redraw)); else openUnder(table, b, (h, off) => putForm(h, d, { plate: b.dataset.plate, shift: b.dataset.shift }, shiftName, off, redraw)); }); };
  ask.oninput = draw; draw();
}
/* Whoever has no car first, then the others: the second list is only for the
   other shift, or for moving somebody. */
const driverOptions = (d) => { const on = new Map(d.cars.flatMap((c) => c.planned.map((r) => [r.person_id, { ...r, plate: c.plate }]))); return [{ code: '', label: 'Choose a driver' }, ...d.no_car.map((p) => ({ code: String(p.person_id), label: `${p.name}${p.last_plate ? `, last on ${p.last_plate}` : ''}` })), ...[...on.values()].sort((a, b) => a.name.localeCompare(b.name)).map((r) => ({ code: String(r.person_id), label: `${r.name}, on ${r.plate} already` })), ...d.cannot.map((p) => ({ code: String(p.person_id), label: `${p.name}, cannot come` }))]; };
/* The check says which questions were answered yes, so an answer given for one
   driver is not carried to another unseen. */
const checked = (b, o) => b.append(mustRead(`${esc(o.sentence)}${o.asks?.length ? `<br>Agreed: ${esc(o.asks.join(' '))}` : ''}`, 'c-says'));
const ASKS = { asks: ['Yes, that is right', { agreed: true }] };
function putForm(host, d, { plate, shift }, shiftName, off, redraw) {
  const f = el('div', 'depform g-form'); host.append(f); f.append(el('p', 'g-formhead', `${esc(plate)}, ${esc(shiftName(shift).toLowerCase())} shift`)); const c = d.cars.find((x) => x.plate === plate); const usual = c?.usual.find((u) => u.shift === shift && d.no_car.some((p) => p.person_id === u.person_id));
  const who = select(f, 'Driver', driverOptions(d), { key: 'driver', value: usual ? String(usual.person_id) : '' }); whoField(f);
  checkLine(f, { cancel: off, asks: ASKS, missing: () => (who.value ? [] : ['Choose the driver.']), ask: (x) => sendCost(withFleet('/api/shift/row'), { ...x, day: d.day, plate, shift, person_id: who.value }), show: checked, done: (o) => redraw(o.sentence) });
}
function changeForm(host, d, r, shiftName, off, redraw) {
  const f = el('div', 'depform g-form'); host.append(f); f.append(el('p', 'g-formhead', `${esc(r.name)}, ${esc(r.plate)}, ${esc(shiftName(r.shift).toLowerCase())} shift`), el('p', 'cap', `Put on the plan by ${esc(whoName(r.by))}, ${esc(dayY(r.at.slice(0, 10)))} at ${esc(r.at.slice(11, 16))}.`));
  const part = el('div'); const how = choice(f, 'What changes', [{ code: 'driver', label: 'Another driver on this car' }, { code: 'car', label: 'This driver on another car' }, { code: 'off', label: 'Take it off the plan' }], { key: 'how', onPick: (v) => show(v) }); f.append(part);
  const show = (v) => { part.innerHTML = ''; const g = el('div', 'depform g-form'); part.append(g);
    if (v === 'off') { const R = reasonForm(g, { title: 'Take it off the plan', save: 'Take it off', send: (x) => sendCost(withFleet('/api/shift/undo'), { ...x, id: r.id }), done: (o) => redraw(o.sentence), cancel: off }); whoField(R.who); return; }
    const to = v === 'driver' ? select(g, 'The driver instead', driverOptions(d).filter((x) => x.code !== String(r.person_id)), { key: 'driver' }) : select(g, 'The other car', [{ code: '', label: 'Choose a car' }, ...d.cars.filter((c) => c.can_work && c.plate !== r.plate).sort((a, b) => a.planned.length - b.planned.length).map((c) => ({ code: c.plate, label: `${c.plate}${c.name ? `, ${c.name}` : ''}${c.planned.length ? `, with ${c.planned.map((x) => x.name).join(' and ')}` : ', nobody on it'}` }))], { key: 'plate' });
    whoField(g); checkLine(g, { cancel: off, asks: ASKS, missing: () => (to.value ? [] : [v === 'driver' ? 'Choose the driver.' : 'Choose the car.']), ask: (x) => sendCost(withFleet('/api/shift/row'), { ...x, day: d.day, shift: r.shift, replaces: r.id, plate: v === 'driver' ? r.plate : to.value, person_id: v === 'driver' ? to.value : r.person_id }), show: checked, done: (o) => redraw(o.sentence) }); };
}

/* ── who changed what: read when it is opened ───────────────────────────── */
const HOW = { typed: 'by hand', last: 'from who had each car last', yesterday: 'from the day before', last_week: 'from the same day last week', usual: 'from the usual cars' };
function changesPanel(root, d0, shiftName) {
  const x = el('details', 'c-fold sp-noprint'); x.innerHTML = '<summary>Every change to this day, with who made it</summary>'; root.append(x);
  x.ontoggle = async () => { if (!x.open || x.dataset.read) return; x.dataset.read = '1'; const h = el('div'); x.append(h); loading(h); let c;
    try { c = await read(withFleet(`/api/shift/changes?day=${d0}`)); } catch (e) { h.innerHTML = ''; h.append(note(`The changes could not be read: ${clean(e)}`, 'err')); return; }
    h.innerHTML = ''; if (!c.rows.length) { h.append(note('Nothing was ever planned on this day.', 'info')); return; }
    foldRows(h, tableFrom(c.rows, [{ label: 'Put on', key: 'at', render: (r) => `${esc(dayStr(r.at))} ${esc(r.at.slice(11, 16))}<div class="dim" data-fx="keep">${esc(whoName(r.by))}, ${esc(HOW[r.how] || r.how)}</div>` }, { label: 'Car', key: 'plate' }, { label: 'Shift', key: 'shift', render: (r) => esc(shiftName(r.shift)) }, { label: 'Driver', key: 'name' }, { label: 'Asked and agreed', key: 'asked', render: (r) => esc(r.asked || ''), absent: 'No row of this day had a question to answer.' },
      { label: 'Taken off', key: 'undone_at', render: (r) => (r.undone_at ? `${esc(dayStr(r.undone_at))} ${esc(r.undone_at.slice(11, 16))}<div class="dim" data-fx="keep">${esc(whoName(r.undone_by))}: ${esc(r.undone_why)}</div>` : '<span class="dim">still on it</span>') }], { cards: true, cardLead: 'at' }), { shown: 12, total: c.rows.length, noun: 'change' }); };
}

/* ── a week ─────────────────────────────────────────────────────────────── */
async function week(root, from) {
  const redraw = () => { root.innerHTML = ''; return week(root, from); };
  root.append(tabs('week')); const { band, vHost, tilesHost } = glanceBand(root); loading(tilesHost); let w;
  try { w = await read(withFleet(`/api/shift/week?from=${from}`)); } catch (e) { if (e?.name === 'WithheldError') throw e; tilesHost.innerHTML = ''; band.append(note(`The week could not be read: ${clean(e)}`, 'err')); return null; }
  if (!root.isConnected) return null; tilesHost.remove(); const empty = w.days.filter((x) => !x.drivers && x.day >= w.today);
  verdict(vHost, { claim: `${cap1(dayStr(w.from))} to ${dayStr(w.to)}: ${w.days.every((x) => !x.drivers) ? 'nothing is planned in this week.' : empty.length > 2 ? `${countOf(empty.length, 'day')} still to come have nobody planned, the first is ${longDay(empty[0].day)}.` : empty.length ? `nobody is planned on ${empty.map((x) => longDay(x.day)).join(' and ')}.` : 'every day that is still to come has a plan.'}` });
  const bar = el('div', 'sp-bar sp-noprint'); root.append(bar); const step = (x, l) => { const a = el('a', 'btn', l); a.href = href('shift-plan', 'week', x); return a; }; bar.append(step(addDays(from, -7), '← Week before'), step(addDays(from, 7), 'Week after →'), ...(from === today() ? [] : [step(today(), 'From today')])); const chips = fleetChips(redraw); if (chips) bar.append(chips);
  const D = panel('Day by day', 'Open a day to change it', 'shift-week-days'); root.append(D.panel);
  D.body.append(tableFrom(w.days, [{ label: 'Day', key: 'day', render: (x) => `<a class="lnk" href="${href('shift-plan', x.day)}">${esc(dayTitle(x.day))}</a>` }, { label: 'Drivers', key: 'drivers', num: true, render: (x) => fmt(x.drivers) }, { label: 'Cars', key: 'cars', num: true, render: (x) => fmt(x.cars) }], { compact: true }));
  const rows = w.cars.filter((c) => Object.keys(c.days).length); const none = w.cars.length - rows.length; const P = panel('Car by car', `${none ? `${countOf(none, 'car')} with nobody all week ${none === 1 ? 'is' : 'are'} left out` : 'Every car has somebody in this week'}`, 'shift-week-cars'); P.panel.classList.add('sp-cars'); root.append(P.panel);
  if (!rows.length) { P.body.append(note('No car has a driver in this week yet.', 'info')); return null; }
  const short = (c) => (w.shifts.length > 1 ? `<span class="dim">${esc(w.shifts.find((s) => s.code === c)?.name || c)}:</span> ` : '');
  foldRows(P.body, tableFrom(rows, [{ label: 'Car', key: 'plate', render: (c) => entity('vehicle', c.plate, c.plate) }, ...w.days.map((x) => ({ label: dayStr(x.day), key: `d${x.day}`, render: (c) => (c.days[x.day] || []).map((r) => `<div class="sp-wk">${short(r.shift)}${entity('driver', r.person_id, r.name)}</div>`).join('') || '<span class="dim">nobody</span>' }))], { cards: true, cardLead: 'plate', compact: true }), { shown: 25, total: rows.length, noun: 'car', key: 'sp-week' });
  return null;
}

/* ── the times and the usual cars ───────────────────────────────────────── */
async function settings(root, said = null) {
  const redraw = (words = null) => { root.innerHTML = ''; return settings(root, words); };
  root.append(tabs('settings')); const { band, vHost, tilesHost } = glanceBand(root); loading(tilesHost); let s;
  try { s = await read(withFleet('/api/shift/settings')); } catch (e) { if (e?.name === 'WithheldError') throw e; tilesHost.innerHTML = ''; band.append(note(`The settings could not be read: ${clean(e)}`, 'err')); return null; }
  if (!root.isConnected) return null; tilesHost.remove(); const may = mayPlan(); const words = (t) => t.shifts.map((x) => `${x.name} ${x.starts} to ${x.ends}`).join(', ');
  verdict(vHost, { claim: `Today: ${words(s.now)}. ${s.now.by === 'starting value' ? 'Nobody has confirmed these times yet.' : `Set by ${whoName(s.now.by)}.`} ${s.usual.length ? `${countOf(s.usual.length, 'driver')} ${s.usual.length === 1 ? 'has' : 'have'} a usual car.` : 'No driver has a usual car yet.'}` });
  root.append(el('div', 'sp-says')); if (said) says(root, said);
  const T = panel('Shift times', 'Each from a day on. A day already worked keeps the times it was worked under', 'shift-times'); root.append(T.panel);
  const t = tableFrom([...s.times].sort((a, b) => (a.from < b.from ? 1 : -1)), [{ label: 'From', key: 'from', render: (x) => esc(dayY(x.from)) }, { label: 'Times', key: 'shifts', render: (x) => esc(words(x)) }, { label: 'Set by', key: 'by', render: (x) => `${x.by === 'starting value' ? 'The starting value' : esc(whoName(x.by))}<div class="dim" data-fx="keep">${esc(x.why || '')}</div>` }, ...(may ? [{ label: '', key: 'go', render: (x) => (x.from >= s.today && x.by !== 'starting value' ? `<button type="button" class="btn g-act" data-do="off-${x.id}" data-id="${x.id}">Take back</button>` : '') }] : [])], { cards: true, cardLead: 'from' });
  t.addEventListener('click', (ev) => { const b = ev.target.closest('button[data-do]'); if (b) openUnder(t, b, (h, off) => { const R = reasonForm(h, { title: 'Take these times back', save: 'Take them back', send: (x) => sendCost('/api/shift/times', { ...x, undo: b.dataset.id }), done: (o) => redraw(o.sentence), cancel: off }); whoField(R.who); }); }); T.body.append(t);
  if (may) { const x = el('details', 'c-fold'); x.innerHTML = '<summary>Set new times</summary>'; T.body.append(x); const f = el('div', 'depform g-form g-grid'); x.append(f); const day0 = input(f, 'From', { type: 'date', key: 'from_day', value: addDays(s.today, 1), min: s.today, wide: true });
    const rows = []; const add = (v = {}) => { const g = el('div', 'g-grid g-wide sp-three'); rows.push({ name: input(g, `Name of shift ${rows.length + 1}`, { key: `name${rows.length}`, value: v.name || '' }), starts: input(g, 'Starts', { type: 'time', key: `starts${rows.length}`, value: v.starts || '' }), ends: input(g, 'Ends', { type: 'time', key: `ends${rows.length}`, value: v.ends || '' }) }); more.before(g); };
    const more = buttonOf('Add a third shift', () => { add(); more.hidden = true; }); more.classList.add('g-add'); f.append(more); s.now.shifts.forEach(add); more.hidden = rows.length > 2; const why = input(f, 'Why', { key: 'why', wide: true, hint: 'Also when you only confirm the times: “confirmed with Operations”.' }); whoField(f);
    checkLine(f, { missing: () => [day0.value ? null : 'Choose the first day.', why.value.trim().length < 3 ? 'Say why, in a few words.' : null].filter(Boolean), ask: (m) => sendCost('/api/shift/times', { ...m, from_day: day0.value, why: why.value.trim(), shifts: rows.filter((r) => r.name.value.trim() || r.starts.value || r.ends.value).map((r) => ({ name: r.name.value.trim(), starts: r.starts.value, ends: r.ends.value })) }), show: checked, done: (o) => redraw(o.sentence) }); }
  const U = panel('Usual cars', 'Where a day can start from when nobody was on the car', 'usual-cars'); root.append(U.panel); const nm = (c) => s.now.shifts.find((x) => x.code === c)?.name || c;
  if (!s.usual.length) U.body.append(note('No driver has a usual car. Take them from a day that is planned, below, so nobody types them.', 'info'));
  else { const u = tableFrom(s.usual, [{ label: 'Driver', key: 'name', render: (r) => entity('driver', r.person_id, r.name) }, { label: 'Car', key: 'plate', render: (r) => entity('vehicle', r.plate, r.plate) }, { label: 'Shift', key: 'shift', render: (r) => esc(nm(r.shift)) }, { label: 'Set by', key: 'by', render: (r) => esc(whoName(r.by)) }, ...(may ? [{ label: '', key: 'go', render: (r) => `<button type="button" class="btn g-act" data-do="u-${r.id}" data-id="${r.id}">Take back</button>` }] : [])], { cards: true, cardLead: 'name' });
    u.addEventListener('click', (ev) => { const b = ev.target.closest('button[data-do]'); if (b) openUnder(u, b, (h, off) => { const R = reasonForm(h, { title: 'This driver has no usual car any more', save: 'Take it back', send: (x) => sendCost('/api/shift/usual', { ...x, undo: b.dataset.id }), done: (o) => redraw(o.sentence), cancel: off }); whoField(R.who); }); }); foldRows(U.body, u, { shown: 12, total: s.usual.length, noun: 'driver', key: 'sp-usual' }); }
  if (may) { const f = el('div', 'depform g-form'); U.body.append(f); f.append(heading('Take the usual cars from a planned day')); const day0 = input(f, 'The day', { type: 'date', key: 'usual_day', value: s.today }); whoField(f); checkLine(f, { missing: () => (day0.value ? [] : ['Choose the day.']), ask: (x) => sendCost('/api/shift/usual', { ...x, from_day: day0.value }), show: (b, o) => b.append(mustRead(`${esc(o.sentence)}${o.changed ? ` ${countOf(o.changed, 'driver')} had another one before.` : ''}`, 'c-says')), done: (o) => redraw(o.sentence) }); }
  pageFoot({ basis: 'The first times were read from when bookings are taken: in two weeks of December 2026 drivers worked either by day or by night, and nobody in between.' }, root);
  return null;
}
