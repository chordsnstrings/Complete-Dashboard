/* UNAUTHORIZED TRIPS › TO REVIEW, one case, and the places and rules it goes by
   (docs/COMPANY-SYSTEM-PLAN.md section 5A, mockup new-review).
   ─────────────────────────────────────────────────────────────────────────
   The page answers one question for each trip: what was it, and what do we do
   about it. Three rules shape it:
     · THE ESTIMATE NEVER FILLS THE AMOUNT. It stands beside the form as "est."
       with what it rests on; the box is empty until a person types;
     · A DRIVER IS NAMED WITH HOW HE CAME TO BE NAMED, always, and "it was not
       me" stops the case until a person has looked;
     · every button is one step of the path drawn above it, and the server
       refuses a step out of order in words (api/unbooked_routes.js).
   WHO MAY DECIDE WORKS DOWN THE LIST (workList, 2026-12-30): the evidence, Call
   and the driver's answers are on the row, the decision opens under it, and the
   next trip opens by itself. Everybody else reads the table.
   Reads are never a kept copy (garage_ui.js read), because the page is a form. */
import { el, esc, panel, loading, note, tableFrom, money, glance, glanceBand, verdict, tabBar, pageFoot, countOf, plural, fmt,
  dayStr, dtStr, timeStr, entity, statement, sourceLabel, segSourceLabel, foldChildren } from './ui.js';
import { href, personAddr } from './data.js';
import { dubaiDay } from './tz.js';
import { canDo, levelOf, fleetList, fleetLabel, allFleetsLabel } from './access.js';
import { read, send, recorder, whoField, input, area, select, choice, digits, saveLine, today } from './garage_ui.js';
import { reach } from './reach.js';
import { PATH, STATUS_LABEL, OPEN_STATUSES, GRADE, REFUSED, REFUSED_LABEL, ANSWERS, ANSWER_LABEL, WAYS, WAY_LABEL, PLACE_KINDS, PLACE_LABEL, NAMED_BY, TESTS, RULE, EST_BASIS } from './unbooked_model.js';
import { verdictLabel } from './unauthorized_words.js';

export const aed = (v) => money(v, 'AED');
export const mayDecide = () => canDo('finding.own');
export const mayTakeMoney = () => canDo('cash.record');
export const seesMoney = () => levelOf('CASH') === 'F';
const seesWho = () => levelOf('ACCUSE') === 'F' && levelOf('ID') === 'F';

/* "1 January 2027": the start day is the one date on these pages that is
   always in another year sooner or later. */
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export const longDay = (iso, year = true) => { const [y, m, d] = String(iso).slice(0, 10).split('-').map(Number); return `${d} ${MONTHS[m - 1]}${year ? ` ${y}` : ''}`; };
export const est = (r) => (r.est_low == null ? null : `est. ${aed(r.est_low)} to ${money(r.est_high)}`);
const cap = (t) => (t ? t[0].toUpperCase() + t.slice(1) : t);
const estWhy = (r) => (r.est_basis && EST_BASIS[r.est_basis] ? EST_BASIS[r.est_basis](fmt(r.est_bookings)) : '');
export const NO_EST = 'none of our own bookings is near enough to compare';
export const nobodyHtml = () => `<span class="g-none">${seesWho() ? 'Nobody on record' : 'not shown to your role'}</span>`;
const driverAddr = (r) => (r.driver_id ? personAddr(r.driver_id) : null);
const where = (r) => `${r.from || 'an unnamed area'} to ${r.to || 'an unnamed area'}`;
export const waited = (w) => (!w ? '' : w.days < 1 ? 'since today' : countOf(w.days, 'day'));

/* ── which fleet: a supervisor reviews one ──────────────────────────────── */
let FLEET = null;
const withFleet = (path) => (FLEET ? `${path}${path.includes('?') ? '&' : '?'}fleet=${encodeURIComponent(FLEET)}` : path);
export function fleetChips(redraw) {
  const list = fleetList(); if (list.length < 2) return null;
  const box = el('div', 'depchips ub-fleets'); box.setAttribute('role', 'group'); box.setAttribute('aria-label', 'Fleet');
  for (const f of [{ id: null, name: allFleetsLabel() }, ...list]) {
    const b = el('button', `depchip${FLEET === f.id ? ' on' : ''}`, esc(f.name)); b.type = 'button'; b.setAttribute('aria-pressed', String(FLEET === f.id));
    b.onclick = () => { FLEET = f.id; redraw(); }; box.append(b);
  }
  return box;
}
export const fleetNow = () => FLEET;

const TABS = [['review', 'To review'], ['waiting', 'Waiting for the driver'], ['decide', 'To decide'], ['agreed', 'Amount agreed'], ['closed', 'Closed'], ['setup', 'Places and rules']];
/* The first line of the page. */
export function reviewLine(d) {
  const c = d.counts;
  if (!d.started) return `No case opens for a trip before ${longDay(d.start_day)}, so nothing is waiting.`;
  /* An agreed trip a booking was found for is under To decide too. Left out of
     this line, the page said 9 were waiting above tiles of 5, 2 and 3. */
  const two = c.choose_one ? `${countOf(c.choose_one, 'agreed trip')} ${plural(c.choose_one, 'is', 'are')} also on a booking: choose one.` : '';
  if (!c.open) return two || 'No trip is waiting for a decision.';
  return `${countOf(c.open, 'trip')} ${plural(c.open, 'is', 'are')} waiting. The oldest has waited ${c.oldest_days < 1 ? 'less than a day' : countOf(c.oldest_days, 'day')}.${two && ` ${two}`}`;
}
const lateWords = (n, days) => (n ? `${fmt(n)} ${plural(n, 'has', 'have')} waited more than ${countOf(days, 'day')}` : null);

export async function renderToReview(root, param = null) {
  if (/^\d+$/.test(String(param || ''))) return renderCase(root, param);
  if (param === 'setup') return renderSetup(root);
  const show = TABS.some(([k]) => k === param) ? param : 'review';
  root.innerHTML = '';
  const { band, vHost, tilesHost } = glanceBand(root, 'Now, in Dubai'); loading(tilesHost);
  let d;
  try { d = await read(withFleet(`/api/unbooked/cases?show=${show}`)); } catch (e) {
    if (e?.name === 'WithheldError') throw e;
    tilesHost.innerHTML = ''; band.append(note(`The trips could not be read: ${e.message}`, 'err')); return;
  }
  if (!root.isConnected) return;
  const redraw = () => renderToReview(root, param);
  const R = d.rules; const tabs = tabBar(TABS.map(([id, label]) => ({ id, label })), show, (id) => href('to-review', id === 'review' ? null : id));
  tilesHost.classList.add('g-two');
  /* The first line, the tiles and the numbers on the tabs: painted again after
     each step taken in the list, or the page would say nine wait over eight. */
  const head = (x) => {
    const c = x.counts; vHost.innerHTML = ''; verdict(vHost, { claim: reviewLine(x) });
    glance(tilesHost, [
      { key: 'ub-review', label: 'To review', value: c.review, sub: lateWords(c.review_late, R.review_days) || (c.review ? `${fmt(c.review_new)} nobody has looked at` : 'nothing to look at') },
      { key: 'ub-waiting', label: 'Waiting for the driver’s answer', value: c.waiting, sub: lateWords(c.waiting_late, R.answer_days) || (c.waiting ? 'all inside the time he has' : 'nobody is asked') },
      { key: 'ub-decide', label: 'To decide', value: c.decide + c.choose_one, sub: [c.decide ? `${fmt(c.decide)} answered` : null, c.choose_one ? `${fmt(c.choose_one)} also found as a booking` : null].filter(Boolean).join(', ') || 'nothing to decide' },
      { key: 'ub-receive', label: 'Agreed, money to come', value: c.to_receive, sub: c.to_receive ? 'the cash desk takes it' : 'nothing is owed' },
    ]);
    const n = { review: c.review, waiting: c.waiting, decide: c.decide + c.choose_one };
    for (const [id, label] of TABS) { const t = n[id] ? `${label} ${fmt(n[id])}` : label; const b = tabs.querySelector('.show-b b'); if (b && id === show) b.textContent = t;
      for (const a of tabs.querySelectorAll('a')) if (a.getAttribute('href') === href('to-review', id === 'review' ? null : id)) a.textContent = t; }
  };
  head(d);
  const chips = fleetChips(redraw); if (chips) root.append(chips);

  if (d.sensor_holds.length) root.append(holdsPanel(d.sensor_holds, redraw).panel);

  root.append(tabs);
  const works = mayDecide() && Boolean(ORDER[show]);
  const list = panel(TABS.find(([k]) => k === show)[1], {
    review: `${works ? '' : 'Strong cases first. '}The driver may be asked at once on a strong one.`, waiting: works ? 'Asked, and no answer written down yet.' : 'The one who has waited longest is first.', decide: 'He has answered, or a booking was found for the same trip.',
    agreed: 'Money counts when it arrives.', closed: 'Not a paid trip, or a booking was found.' }[show], 'ub-list');
  root.append(list.panel);
  if (!d.rows.length) list.body.append(note(!d.started ? `Cases open for journeys from ${longDay(d.start_day)}. Set the day under Places and rules.` : 'None in this list.', 'ok'));
  else if (works) workList(list.body, d, show, { redraw, refresh: async () => { const x = await read(withFleet(`/api/unbooked/cases?show=${show}`)).catch(() => null); if (x && root.isConnected) head(x); return x; } });
  else list.body.append(caseTable(d.rows, show));
  if (d.truncated) list.body.append(note(`The first ${fmt(d.shown)} are shown.`));
  pageFoot({ basis: `Journeys come from the seat sensors and FMS. The driver is named from the bookings before and after. The usual fare comes from our own past bookings. `
      + `A shorter trip than ${fmt(R.min_km)} km, or one within ${fmt(R.near_min)} minutes of a booking, is counted and nobody is asked. These limits are rules with a start day, under Places and rules.`,
    colophon: ['Now · Dubai time', FLEET ? fleetLabel(FLEET) : allFleetsLabel(), `Cases open from ${longDay(d.start_day)}`] }, root);
}

/* Once a person has named somebody, what the app went by is no longer why. */
const namedBy = (r) => (r.person_how === 'person' ? 'A person named this driver' : NAMED_BY[r.named_by] || '');
function caseTable(rows, show) {
  const open = !['agreed', 'closed'].includes(show);
  const cols = [
    { label: 'Trip', key: 'started_at', render: (r) => `<a href="${esc(href('to-review', r.id))}"><b>${esc(dtStr(r.started_at))}</b></a><div class="dim">${esc(where(r))}</div>` },
    { label: 'Car', key: 'plate', render: (r) => `${entity('vehicle', r.plate, r.plate)}<div class="dim">${esc(fleetLabel(r.fleet_id))}</div>` },
    { label: 'Distance', key: 'km', num: true, render: (r) => (r.km == null ? '<span class="g-none">not measured</span>' : `${fmt(r.km, 1)} km`) },
    { label: 'Driver', key: 'driver', render: (r) => (r.driver ? `${entity('driver', driverAddr(r), r.driver)}<div class="dim">${esc(namedBy(r))}</div>` : nobodyHtml()) },
    ...(open ? [
      { label: 'Evidence', key: 'grade', render: (r) => esc(GRADE[r.grade]?.label || r.grade) },
      { label: 'Usually pays', key: 'est_low', num: true, render: (r) => esc(est(r) || '—') },
      { label: 'Waiting', key: 'wait', num: true, sortValue: (r) => r.wait?.days ?? -1,
        render: (r) => (r.choose_one ? 'choose one' : r.wait?.late ? `<span class="g-bad">${esc(waited(r.wait))}, late</span>` : esc(waited(r.wait))) },
    ] : show === 'agreed' ? [
      { label: 'Agreed', key: 'agreed', num: true, render: (r) => (r.agreed == null ? '—' : esc(money(r.agreed))) },
      { label: 'Received', key: 'received', num: true, render: (r) => esc(money(r.received)) },
      { label: 'Still to come', key: 'still', num: true, render: (r) => (r.still == null ? '—' : esc(money(r.still))) },
    ] : [
      { label: 'Result', key: 'status', render: (r) => esc(resultWords(r)) },
      { label: 'Closed', key: 'decided_at', render: (r) => esc(dayStr(r.decided_at)) },
    ]),
    { label: 'Action', render: (r) => `<a class="btn g-act" href="${esc(href('to-review', r.id))}">${{ review: 'Look', waiting: 'Record his answer', decide: 'Decide', agreed: r.still > 0 ? 'Take the money' : 'Open', closed: 'Open' }[show]}</a>` },
  ];
  return tableFrom(rows, cols, { sortable: true, sortId: `ub-${show}`, cards: true, cardLead: 'started_at' });
}
export const resultWords = (r) => (r.status === 'explained' ? `A booking was found on ${sourceLabel(r.booking?.platform)}` : r.status === 'refused' ? REFUSED_LABEL[r.refused_why] || 'Not a paid trip' : STATUS_LABEL[r.status]);

/* ── working down the list ───────────────────────────────────────────────
   OPS, 2026-12-30. One trip took 17 presses and 7 changes of page: open it, go
   back for the driver, open the driver for the number, ring, come back, open the
   trip, two presses to say they were asked, three for the answer, four to agree,
   go back, open the next one. (15 and 5 for somebody who rang before reading.)
   Now the row holds what the case page holds, and a decision is taken on it.

     · THE CHECKS ARE THE SAME. Every press goes to the same route as on the page
       of one trip, step by step. An answer pressed on a trip nobody was asked
       about yet is two steps, "asked" and "answered", sent one after the other;
       when the second fails the row says what was written and what was not.
     · THE EVIDENCE COMES FIRST. It is on the row before any button, and nothing
       can be decided until the case itself was read again: a booking may cover
       the trip by now, or a colleague may have closed it.
     · WHERE ONE TEST FAILED, somebody still says that they looked, with a press
       of its own, before the answers are there.
     · A DECISION IS NOT TAKEN BACK BY WHO TOOK IT. The server lets only somebody
       else open a trip again, so the row offers it to them alone and says so. */
const ORDER = {
  review: [['strong', 'Strong cases first'], ['wait', 'The longest wait first'], ['driver', 'By driver'], ['car', 'By car'], ['far', 'The longest journey first']],
  waiting: [['wait', 'The longest wait first'], ['driver', 'By driver'], ['car', 'By car'], ['far', 'The longest journey first']],
  decide: [['wait', 'The longest wait first'], ['driver', 'By driver'], ['car', 'By car'], ['far', 'The longest journey first']],
};
const SORTS = {
  strong: null, wait: (a, b) => String(a.wait?.since || '~').localeCompare(String(b.wait?.since || '~')),
  driver: (a, b) => String(a.driver || '~').localeCompare(String(b.driver || '~')), car: (a, b) => a.plate.localeCompare(b.plate), far: (a, b) => (b.km ?? -1) - (a.km ?? -1),
};
/* Something is left to do on it now. A driver who was asked and has not
   answered is waited for: the next trip is the one to go on with. */
const toDo = (c) => c.choose_one || ['found', 'reviewed', 'answered'].includes(c.status);
const ROW_FACTS = ['km', 'sensor', 'near', 'grade', 'usual'];

const small = (t) => { const p = el('p', 'cap ub-say', esc(t)); p.dataset.fx = 'keep'; return p; };

function workList(host, d, show, { refresh, redraw }) {
  const rows = d.rows.map((c) => ({ c, li: el('li', 'ub-row') })); let now = null; let order = rows;
  const said = el('p', 'ub-now'); said.setAttribute('role', 'status'); const ol = el('ol', 'ub-work'); const end = el('div', 'ub-end');
  const top = el('div', 'depform g-form ub-order'); const by = select(top, 'Order', ORDER[show].map(([code, label]) => ({ code, label })), { value: ORDER[show][0][0], key: 'order' });
  const sort = () => { const f = SORTS[by.value]; order = f ? [...rows].sort((a, b) => f(a.c, b.c)) : rows; ol.append(...order.map((r) => r.li)); };
  by.onchange = sort; host.append(small(show === 'decide' ? 'Decide, and the next trip opens by itself.' : 'Ring, press what the driver said, then decide. The next trip opens by itself.'), ...(rows.length > 1 ? [top] : []), said, ol, end);
  const mayReopen = (c) => Boolean(recorder() && c.decided_by && c.decided_by !== recorder());
  /* Whose name is pressed decides who may open a closed trip again. */
  ol.addEventListener('click', (e) => { if (e.target.closest('[data-by]')) for (const r of rows) if (r.done && r.k && r.may !== mayReopen(r.k)) paint(r); });

  const button = (label, on, { cls = '', act = null } = {}) => { const b = el('button', `btn${cls ? ` ${cls}` : ''}`, esc(label)); b.type = 'button'; if (act) b.dataset.act = act; b.onclick = on; return b; };

  function paint(r) {
    const c = r.c; const { li } = r; const open = now === r && !r.done; li.innerHTML = ''; li.dataset.case = c.id; li.dataset.fx = 'keep'; li.tabIndex = -1;
    li.className = `ub-row${open ? ' on' : ''}${r.done ? ' ub-shut' : ''}`; if (open) li.setAttribute('aria-current', 'true'); else li.removeAttribute('aria-current');
    li.setAttribute('aria-label', `${dayStr(c.started_at)}, ${timeStr(c.started_at)}, car ${c.plate}${c.driver ? `, ${c.driver}` : ''}`);
    const when = `<a class="ub-when" href="${esc(href('to-review', c.id))}"><b>${esc(dayStr(c.started_at))}, ${esc(timeStr(c.started_at))} to ${esc(timeStr(c.ended_at))}</b></a>`;
    if (r.done) { shut(r, when); return; }
    const trip = el('div', 'ub-trip', `${when}<span>${esc(where(c))}</span>`);
    trip.append(facts(saw(c).filter((x) => ROW_FACTS.includes(x.key)).map((x) => ({ ...x, total: false, label: x.key === 'usual' ? 'Usually pays' : x.label, note: x.key === 'grade' && c.grade !== 'strong' ? x.note : null }))));
    const who = el('div', 'ub-who', `<span class="ub-name">${c.driver ? `<b>${entity('driver', driverAddr(c), c.driver)}</b>` : nobodyHtml()}</span>${c.driver ? `<span class="dim">${esc(namedBy(c))}</span>` : ''}`
      + `${c.driver_id ? reach({ person: c.driver_id, name: c.driver, about: 'trip', text: false }) : ''}<span>${entity('vehicle', c.plate, c.plate)} <span class="dim">${esc(fleetLabel(c.fleet_id))}</span></span>`);
    const act = el('div', 'ub-act'); if (c.wait) act.append(el('span', c.wait.late ? 'g-bad' : 'dim', esc(c.wait.days < 1 ? 'Waiting since today' : `Waiting ${waited(c.wait)}${c.wait.late ? ', late' : ''}`)));
    next(r, act, open); li.append(trip, who, act);
    if (open) { r.pane = el('div', 'ub-pane'); li.append(r.pane); decide(r); }
  }

  /* What can be pressed on the row itself. */
  function next(r, act, open) {
    const c = r.c; const look = button(open ? 'Hide' : c.blocked ? 'Name who was driving' : !c.driver_id && seesWho() ? 'Name the driver' : show === 'decide' ? 'Decide' : 'Look', () => (open ? close(r) : go(r)), { cls: open || show !== 'decide' ? '' : 'primary', act: 'open' }); look.setAttribute('aria-expanded', String(open));
    const says = el('div', 'depverdict'); says.setAttribute('role', 'status'); r.says = says; if (r.say) { const x = note(r.say[0], r.say[1]); x.dataset.fx = 'keep'; says.append(x); }
    const name = () => { if (!open) return; const f = form(act); f.classList.add('ub-by'); whoField(f); if (!f.children.length) { f.remove(); return; }
      f.addEventListener('input', () => { const p = r.pend; if (p && recorder()) { r.pend = null; p(); } }); };
    if (!seesWho() || c.choose_one || !c.driver_id || c.blocked) act.append(small(c.choose_one ? 'A booking was found for the same trip.' : !seesWho() ? 'The driver is not shown to your role, so no answer can be written down here.' : c.blocked ? 'The driver said it was not him.' : NOBODY), says, look);
    else if (c.status === 'found' && c.grade !== 'strong') { act.append(small(LOOK_FIRST), button('I have looked at it', () => press(r, [{ step: 'look', was: 'that you looked at it' }]), { cls: 'primary', act: 'look' }), says); name(); act.append(look); } else {
      const g = el('div', 'ub-ans'); g.setAttribute('role', 'group'); g.setAttribute('aria-label', 'What the driver said'); g.append(el('span', 'deplabel', 'What the driver said'));
      const asked = ['asked', 'answered'].includes(c.status); const ask = asked ? [] : [{ step: 'ask', how: 'person', was: 'that the driver was asked' }];
      for (const a of ANSWERS) { const on = c.status === 'answered' && c.answer === a.code; const b = button(a.label, () => { if (!on) press(r, [...ask, { step: 'answer', answer: a.code, was: 'the answer' }]); }, { cls: on ? 'on' : '' }); b.dataset.answer = a.code; b.setAttribute('aria-pressed', String(on)); g.append(b); }
      act.append(g);
      if (!asked) act.append(button('I have asked, no answer yet', () => press(r, ask), { cls: 'ub-wait', act: 'asked' }));
      else act.append(small(c.status === 'answered' ? 'The wrong one? Press the right one.' : `Asked ${dayStr(c.asked_at)}. No answer is not a yes: a person decides.`));
      act.append(says); if (c.status !== 'answered') name(); act.append(look);
    }
  }

  /* Under the row: the rest of the evidence, then the decision this trip allows.
     Nothing to decide with is drawn until the case itself has been read. */
  function decide(r) {
    const host2 = r.pane; const c = r.k; host2.innerHTML = '';
    if (r.lost) { host2.append(note(`The trip could not be read: ${r.lost}`, 'err'), button('Try again', () => fill(r), { act: 'again' })); return; }
    if (!c) { loading(host2); return; }
    host2.append(...stops(c, true), facts(saw(c).filter((x) => ['why', 'later', 'usual'].includes(x.key) && (x.key !== 'usual' || x.value)).map((x) => ({ ...x, total: false }))));
    const S = steps(c, (out) => after(r, out)); const box = el('div', 'ub-dec', '<span class="deplabel">Your decision</span>'); host2.append(box);
    const own = (a) => a.form(form(box)); const closeIt = () => S.refuse('Close the case');
    if (c.choose_one) { box.append(small(CHOOSE)); actions(box, [S.keepBooking(), S.keepTrip()]); } else if (c.blocked) { own(S.name()); actions(box, [closeIt()]); } else if (!c.driver_id) { if (seesWho()) own(S.name()); actions(box, [closeIt()]); } else if (c.status === 'answered') {
      if (c.answer === 'not_paid') { own(S.refuse()); actions(box, [S.agree()]); } else { own(S.agree()); actions(box, [closeIt()]); }
    } else actions(box, [closeIt(), S.name('It was another driver')]);
    host2.append(el('p', 'cap ub-links', `<a href="${esc(href('to-review', c.id))}">See the full case</a> <a href="${esc(href('segment', c.plate, new Date(c.started_at).toISOString()))}">See the trip on the map</a>`));
  }

  /* Decided, or waiting for the driver: one line with what it was. */
  function shut(r, when) {
    const c = r.k || r.c; const { li, done } = r;
    const what = c.status === 'confirmed' ? `${aed(c.agreed)} agreed, ${(WAY_LABEL[c.agreed_way] || '').toLowerCase()}` : resultWords(c);
    li.innerHTML = `<div class="ub-trip">${when}<span>${esc([c.plate, c.driver].filter(Boolean).join(', '))}</span></div><div class="ub-res"><b>${esc(what)}</b></div>`;
    const res = li.querySelector('.ub-res'); const limit = d.rules.second_person_aed;
    for (const t of [done.say, done.warning, c.status === 'confirmed' && c.agreed > limit ? `Above ${aed(limit)}, somebody else must record the money.` : null].filter(Boolean)) res.append(small(t));
    if (!r.k || c.status === 'asked' || c.choose_one || c.received || c.written_off) return;
    r.may = mayReopen(c);
    if (r.may) { const x = el('div', 'ub-pane'); li.append(x); actions(x, [steps(c, (out) => after(r, out)).reopen()]); } else res.append(small('A mistake? Somebody else can open it again, and says why.'));
  }

  /* The case as it is this minute. False when it could not be read. A read that a
     press has overtaken is thrown away: it would bring back the step before. */
  async function fill(r) {
    const turn = r.turn = (r.turn || 0) + 1; r.lost = null; let k; let lost = null;
    try { k = await read(`/api/unbooked/case?id=${encodeURIComponent(r.c.id)}`); } catch (e) { lost = e.message || 'no answer came'; }
    if (!ol.isConnected || r.turn !== turn) return false;
    if (lost) { r.lost = lost; if (r.pane?.isConnected) decide(r); return false; }
    const same = r.k == null && ['status', 'driver_id', 'blocked', 'choose_one', 'answer'].every((x) => k[x] === r.c[x]);
    r.k = k; r.c = { ...r.c, ...k }; if (same && r.pane?.isConnected) decide(r); else r.stale = true;
    return true;
  }

  function turnTo(r) {
    const was = now; now = r; r.k = null; r.say = null; r.lost = null; if (was && was !== r && !was.done) { was.pend = null; was.say = null; paint(was); }
    paint(r);
  }
  async function go(r, { move = false, auto = false } = {}) {
    turnTo(r); if (move) { r.li.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); r.li.focus({ preventScroll: true }); }
    if (!(await fill(r)) || now !== r) return;
    /* A colleague, or the hourly check, was here first. */
    if (!toDo(r.c) && r.c.status !== 'asked') { finish(r, { say: 'This one was closed before you came to it.' }, auto); return; }
    if (r.stale) { r.stale = false; paint(r); if (move) r.li.focus({ preventScroll: true }); }
  }
  function close(r) { now = null; r.pend = null; paint(r); r.li.querySelector('[data-act="open"]')?.focus(); }

  /* One press on the row: its steps one after the other, and an honest line when
     only the first of them was written. */
  async function press(r, list) {
    if (r.busy) return; const here = now === r; if (!here) turnTo(r);
    if (!recorder()) { r.pend = () => press(r, list); r.say = ['Press your name, and it is written down.', 'warn']; paint(r); if (!here) fill(r); r.li.querySelector('[data-by]')?.focus({ preventScroll: true }); return; }
    r.busy = true; r.pend = null; r.turn = (r.turn || 0) + 1; for (const b of r.li.querySelectorAll('button')) b.disabled = true;
    const did = []; let bad = null; let out = null;
    for (const { was, ...body } of list) { const o = await send(STEP, { case_id: r.c.id, ...body, by: recorder() }); if (o.error) { bad = { was, o }; break; } did.push(was); out = o; Object.assign(r.c, { status: o.status, blocked: o.blocked }); }
    r.busy = false; if (!ol.isConnected) return;
    if (bad) { r.say = [`${did.length ? `Saved: ${did.join(' and ')}. ` : ''}${bad.o.lost ? '' : `Not saved: ${bad.was}. `}${bad.o.error}`, 'err']; await fill(r); r.stale = false; if (did.length) refresh(); paint(r); r.li.querySelector('.ub-act .btn')?.focus({ preventScroll: true }); return; }
    await after(r, out);
  }

  /* A step is written: read the case again, then stay for what is left on this
     trip or go on to the next. */
  async function after(r, out) {
    const was = now; now = r; if (was && was !== r) paint(was); r.done = null; r.say = [[out.say, out.warning].filter(Boolean).join(' '), 'ok']; Object.assign(r.c, { status: out.status, blocked: out.blocked }); refresh();
    const got = await fill(r); r.stale = false; if (!ol.isConnected) return;
    if (!toDo(r.c)) { if (!got) r.k = null; finish(r, out, true); return; }
    /* Looked at, or named: the answers are next, on the row itself. */
    paint(r); const f = (r.c.status === 'answered' && r.pane.querySelector('.ub-dec .depform input, .ub-dec .depform button')) || r.li; f.focus({ preventScroll: true }); f.scrollIntoView({ block: 'nearest' });
  }
  function finish(r, out, on) {
    r.done = { say: out.say, warning: out.warning }; r.say = null; if (now === r) now = null; paint(r); if (!on) return;
    const at = order.indexOf(r); const n = [...order.slice(at + 1), ...order.slice(0, at)].find((x) => !x.done); said.textContent = out.say || '';
    if (n) { go(n, { move: true, auto: true }); return; }
    end.innerHTML = ''; end.append(note('That was the last trip in this list.', 'ok')); const more = el('div', 'g-next'); end.append(more);
    if (d.truncated) more.append(button('Show the rest', redraw, { cls: 'primary' }));
    refresh().then((x) => { if (!x) return; for (const [id, k] of [['review', x.counts.review], ['waiting', x.counts.waiting], ['decide', x.counts.decide + x.counts.choose_one]]) if (id !== show && k) { const a = el('a', 'btn', esc(`${TABS.find((t) => t[0] === id)[1]} ${fmt(k)}`)); a.href = href('to-review', id === 'review' ? null : id); more.append(a); } });
    end.scrollIntoView({ block: 'nearest' }); end.tabIndex = -1; end.focus({ preventScroll: true });
  }

  for (const r of rows) paint(r); sort(); go(order[0]);
}

/* Cars that open no more cases, because drivers keep saying the sensor is
   wrong. The next step is a person with the car, so the garage is one press. */
function holdsPanel(holds, redraw) {
  const p = panel('Check the seat sensor on these cars', 'Until its sensor is checked, the car opens no case.', 'ub-holds');
  const box = el('div', 'g-asks');
  for (const h of holds) {
    const a = el('div', 'g-ask'); a.dataset.plate = h.plate;
    a.innerHTML = `<div class="g-ask-w"><b>${entity('vehicle', h.plate, h.plate)}</b><span class="dim">Stopped ${esc(dayStr(h.held_from))}, after ${esc(countOf(h.answers, 'answer'))} that the sensor was wrong</span></div>`
      + `<div class="g-ask-a">${canDo('garage.record') ? `<a class="btn" href="${esc(href('garage-visit', 'new', h.plate))}">Send it to a garage</a>` : ''}${mayDecide() ? '<button class="btn" type="button">It was checked</button>' : ''}</div><div class="g-under"></div>`;
    const b = a.querySelector('button'); const u = a.querySelector('.g-under');
    if (b) b.onclick = () => { if (u.firstChild) { u.innerHTML = ''; return; } const f = form(u); const w = area(f, 'What was found', { key: 'note' }); whoField(f);
      saveLine(f, { label: 'It opens cases again', path: '/api/unbooked/sensor', check: () => (w.value.trim().length < 3 ? ['Write what was found.'] : []), body: () => ({ plate: h.plate, note: w.value.trim() }), done: redraw, cancel: () => { u.innerHTML = ''; } }); };
    box.append(a);
  }
  p.body.append(box);
  return p;
}
const form = (host) => { const f = el('div', 'depform g-form g-grid'); host.append(f); return f; };

/* ── one case ───────────────────────────────────────────────────────────── */
/* The path, with who and when under each step already done. */
export function stepsOf(c) {
  const closed = ['refused', 'explained'].includes(c.status);
  const order = PATH.map((p) => p.code); const at = order.indexOf(c.step);
  const under = { found: dtStr(c.opened_at), reviewed: c.reviewed_at ? `${dayStr(c.reviewed_at)}${c.reviewed_by ? `, ${c.reviewed_by}` : ''}` : null,
    asked: c.asked_at ? `${dayStr(c.asked_at)}, ${c.asked_how === 'text' ? 'by text' : `by ${c.asked_by}`}` : null,
    answered: c.answered_at ? ANSWER_LABEL[c.answer] || dayStr(c.answered_at) : null, confirmed: c.agreed == null ? null : aed(c.agreed),
    received: c.agreed == null ? null : c.still > 0 ? `${aed(c.received)} so far` : aed(c.received) };
  return PATH.map((p, i) => {
    const done = closed ? Boolean(under[p.code]) && i <= 3 : i <= at;
    return { ...p, done, now: !closed && i === at + 1, at: under[p.code] || null };
  });
}
/* The rule reaches back three weeks, and "31,000 minutes" is not a time
   anybody can read: minutes to two hours, hours to two days, then days. */
const gapWords = (min) => (min < 120 ? countOf(Math.round(min), 'minute') : min < 2880 ? countOf(Math.round(min / 60), 'hour') : countOf(Math.round(min / 1440), 'day'));
/* Why this driver, in one sentence with its minutes. "Uber", because that is
   the one platform the rule reads: another man may have driven the car for
   Bolt or a hotel since, and "the last booking" said nobody had. */
export function whyNamed(c) {
  const d = c.evidence?.driver || {};
  if (c.person_how === 'person') return 'A person named him. The reason is under What was done';
  if (d.tier === 'bracketed' && d.before_min != null && d.after_min != null) return `His booking before it ended ${gapWords(d.before_min)} earlier, and his next began ${gapWords(d.after_min)} after`;
  if (d.tier === 'last_trip' && d.last_trip_min != null) return `He had the last Uber trip on this car. It ended ${gapWords(d.last_trip_min)} before this one`;
  return NAMED_BY[d.tier] || NAMED_BY.unknown;
}
/* Which sensor saw it: each of the three is a seat reading. */
export const sensorWords = (e) => [...new Set((e?.sources || []).map((x) => segSourceLabel({ source: x })))].join(' and ') || 'not recorded';
/* Facts in words, beside their names: statement() is for sums, and set these
   sentences in its column of figures. */
export function facts(list) {
  const d = el('dl', 'ub-facts');
  for (const x of list.filter(Boolean)) {
    const row = el('div', x.total ? 'ub-total' : null, `<dt>${esc(x.label)}</dt><dd>${x.value == null ? `<span class="g-none">${esc(x.na || 'not known')}</span>` : esc(x.value)}${x.note ? `<span class="dim">${esc(x.note)}</span>` : ''}</dd>`);
    /* Evidence is what the page is for: never folded away as a long note. */
    for (const n of [row, ...row.querySelectorAll('*')]) n.dataset.fx = 'keep';
    d.append(row);
  }
  return d;
}

/* WHAT THE APP SAW, once for the row of the list and for the page of one trip, so
   the two cannot say different things. A row carries the nearest booking and the
   test that failed (api/unbooked_sql.js caseRow); why this driver is named, in
   minutes, comes with the case and stands where the row is opened. */
const nearWords = (n) => (n?.minutes == null ? 'None that day on this car' : `${gapWords(Math.abs(n.minutes))} away, on ${sourceLabel(n.platform)}`);
export function saw(c) {
  const e = c.evidence || {}; const failed = (c.failed || e.failed || [])[0]; const bk = levelOf('BK') === 'F'; const near = c.nearest || e.nearest;
  return [
    { key: 'when', label: 'When', value: `${dayStr(c.started_at)}, ${timeStr(c.started_at)} to ${timeStr(c.ended_at)}` },
    { key: 'where', label: 'Where', value: where(c), note: c.from && c.to ? null : 'no booking of ours names that place' },
    { key: 'km', label: 'Distance', value: c.km == null ? null : `${fmt(c.km, 1)} km in ${countOf(Math.round(c.minutes || 0), 'minute')}`, na: 'not measured' },
    { key: 'sensor', label: 'Which sensor', value: sensorWords(c) },
    { key: 'near', label: 'Nearest booking', value: bk ? nearWords(near) : null, na: 'not shown to your role' },
    c.evidence ? { key: 'why', label: c.driver ? `Why ${c.driver} is named` : 'The driver', value: whyNamed(c) } : null,
    (e.driver?.later_that_day || []).length ? { key: 'later', label: 'Also on this car that day', value: e.driver.later_that_day.join(', '), note: 'Their booking came later the same day.' } : null,
    { key: 'grade', label: 'Evidence', value: GRADE[c.grade]?.label, note: failed ? `${TESTS[failed]}.` : GRADE[c.grade]?.says },
    { key: 'usual', total: true, label: 'What such a trip usually pays', value: est(c), na: NO_EST, note: est(c) ? `${cap(estWhy(c))}. Never charged by itself.` : null },
  ].filter(Boolean);
}
/* What stops a trip, or changes how it reads. Seen before anything is decided. */
function stops(c, open) {
  const out = [];
  if (c.blocked) out.push('<b>The driver said it was not him.</b> Nothing more happens until a person names who was driving, or closes the case.');
  if (c.choose_one) out.push(`<b>A booking was found for the same trip, on ${esc(sourceLabel(c.booking?.platform))}.</b> Choose one below. Until then this money is in no total, so the trip is not counted twice.`);
  else if (c.booking_now) out.push(`<b>A booking on ${esc(sourceLabel(c.booking_now.platform))} now covers this trip.</b> Its fare is already in our figures. ${open ? 'The case closes by itself at the next check, within the hour.' : 'You will be asked to choose one at the next check, within the hour.'}`);
  if (c.verdict_now && open) out.push(`<b>The trackers’ record of this trip has changed.</b> It now reads “${esc(verdictLabel(c.verdict_now))}”. The case below shows what was seen when it opened.`);
  return out.map((html) => { const n = el('div', 'g-warn'); n.dataset.fx = 'keep'; n.innerHTML = html; return n; });
}
const mapLink = (c) => `<a href="${esc(href('segment', c.plate, new Date(c.started_at).toISOString()))}">See the trip on the map</a>`;

async function renderCase(root, id) {
  root.innerHTML = '';
  const { band, vHost, tilesHost } = glanceBand(root, 'One trip'); loading(tilesHost);
  let c;
  try { c = await read(`/api/unbooked/case?id=${encodeURIComponent(id)}`); } catch (e) {
    if (e?.name === 'WithheldError') throw e;
    tilesHost.innerHTML = ''; band.append(note(e.message, 'err')); return;
  }
  if (!root.isConnected) return;
  tilesHost.remove();
  const redraw = () => renderCase(root, id);
  const open = OPEN_STATUSES.includes(c.status);
  verdict(vHost, { claim: `${c.driver || 'Car'} ${c.driver ? 'and car ' : ''}${c.plate}: ${countOf(Math.round(c.minutes || 0), 'minute')} on ${longDay(dubaiDay(c.started_at))} with no booking.`,
    sub: open ? `${STATUS_LABEL[c.status]}.${c.wait?.late ? ` It has waited ${waited(c.wait)}: the limit is ${countOf(c.wait.limit, 'day')}.` : ''}` : c.status === 'confirmed' ? moneyLine(c) : `Closed: ${resultWords(c)}.` });

  const ps = panel('Where it stands', null, 'ub-steps'); root.append(ps.panel);
  const ol = el('ol', 'g-steps');
  for (const s of stepsOf(c)) {
    const li = el('li', s.now ? 'now' : s.done ? 'done' : 'todo'); li.dataset.step = s.code; if (s.now) li.setAttribute('aria-current', 'step');
    li.innerHTML = `<b><span aria-hidden="true">${s.now ? '●' : s.done ? '✓' : '○'}</span> ${esc(s.label)}</b><span class="dim">${esc(s.now ? 'next' : s.at || (s.done ? 'done' : 'not yet'))}</span>`;
    ol.append(li);
  }
  ps.body.append(ol);
  ps.body.append(...stops(c, open));

  const seen = panel('What the app saw', 'Kept as it was when the case opened.', 'ub-saw'); root.append(seen.panel);
  seen.body.append(facts(saw(c)), el('p', 'cap', mapLink(c)));

  if (mayDecide()) root.append(decisionPanel(c, redraw).panel);
  else root.append(note('Your role can read this case. A supervisor decides it.'));
  if (c.agreed != null && (seesMoney() || c.money.length)) root.append(moneyPanel(c, redraw).panel);

  const h = panel('What was done', 'Nothing here is ever changed or removed.', 'ub-history'); root.append(h.panel);
  const box = el('div', 'g-asks');
  for (const x of [...c.events].reverse()) box.append(el('div', 'g-ask', `<div class="g-ask-w"><b>${esc(eventWords(x))}</b><span class="dim">${esc(dtStr(x.at))}, ${esc(x.by_whom)}${x.note ? `: ${esc(x.note)}` : ''}</span></div>`));
  h.body.append(box); foldChildren(h.body, box, { shown: 8, noun: 'line', key: 'ub-history' });
  pageFoot({ basis: 'The trip comes from the seat sensors and FMS, the driver from the bookings around it, the usual fare from our own past bookings. A driver who was not paid keeps no mark against him.',
    colophon: [`Case ${c.id}`, fleetLabel(c.fleet_id), `Opened ${dtStr(c.opened_at)}`] }, root);
}
export const moneyLine = (c) => `${aed(c.agreed)} is agreed. ${c.received ? `${aed(c.received)} has come` : 'None of it has come'}${c.written_off ? `, ${aed(c.written_off)} is written off` : ''}${c.still > 0 ? `, ${aed(c.still)} is still to come` : ''}.`;
/* One line of the history in words. */
export function eventWords(x) {
  const d = x.detail || {};
  return { opened: `Found by the app: ${(GRADE[d.grade]?.label || '').toLowerCase()} evidence`, reviewed: 'Looked at', named: 'The driver was named by a person',
    asked: d.how === 'text' ? 'The driver was sent a text' : 'The driver was asked', answered: `He answered: ${ANSWER_LABEL[d.answer] || ''}`,
    agreed: `${d.amount == null ? 'An amount' : aed(d.amount)} agreed${d.way ? `, ${(WAY_LABEL[d.way] || '').toLowerCase()}` : ''}`, refused: `Closed: ${REFUSED_LABEL[d.why] || 'not a paid trip'}`,
    reopened: 'Opened again', explained: `Closed: a booking was found on ${sourceLabel(d.platform)}`, choose_one: `A booking was found on ${sourceLabel(d.platform)} for a trip already agreed`,
    booking_gone: `Open again: the booking on ${sourceLabel(d.platform)} was cancelled or no longer covers this trip`,
    booking_noted: `A booking was found on ${sourceLabel(d.platform)}`, kept_trip: 'Chosen: the booking is another trip', kept_booking: 'Chosen: it was the booking',
    received: `${d.amount == null ? 'Money' : aed(d.amount)} received`, written_off: `${d.amount == null ? 'Money' : aed(d.amount)} written off`, undone: `${d.amount == null ? 'An entry' : aed(d.amount)} undone` }[x.what] || 'A change';
}

/* Buttons that open one form at a time under them. */
function actions(host, list) {
  const bar = el('div', 'g-next'); const under = el('div', 'g-under'); host.append(bar, under);
  for (const a of list.filter(Boolean)) {
    const b = el('button', `btn${a.primary ? ' primary' : ''}`, esc(a.label)); b.type = 'button'; b.dataset.act = a.key;
    b.onclick = () => { const was = under.dataset.open === a.key; under.innerHTML = ''; under.dataset.open = ''; if (was) return; under.dataset.open = a.key;
      const f = form(under); a.form(f, () => { under.innerHTML = ''; under.dataset.open = ''; }); f.querySelector('input,select,textarea,button')?.focus({ preventScroll: true }); };
    bar.append(b);
  }
  return bar;
}
/* One step: whatever the form asks, then the server's own answer in words, which
   `after` is given: the page of one trip redraws, the list goes on. */
const STEP = '/api/unbooked/case/step';
const stepForm = (c, step, label, after, build) => (f, shut) => {
  const b = build ? build(f) : { check: () => [], body: () => ({}) }; whoField(f);
  saveLine(f, { label, path: STEP, check: b.check || (() => []), body: () => ({ case_id: c.id, step, ...b.body() }), cancel: shut, done: after });
};
let SAID = null;
const noteBox = (f, label = 'Note (you may leave it empty)') => { const w = area(f, label, { key: 'note' }); return () => w.value.trim() || null; };
const askNote = (f, label) => { const w = area(f, label, { key: 'note' }); return { value: () => w.value.trim(), check: () => (w.value.trim().length < 3 ? ['Write why, in a few words.'] : []) }; };
const withWhy = (c, step, label, ask, after, extra = {}) => stepForm(c, step, label, after, (f) => { const n = askNote(f, ask); return { check: n.check, body: () => ({ ...extra, note: n.value() }) }; });

/* Every step a person can take on a case, as a button and the form it opens: once
   for the page of one trip and once for its row, so neither asks less. */
const steps = (c, after) => ({
  refuse: (label = 'It was not a paid trip') => ({ key: 'refuse', label, form: stepForm(c, 'refuse', 'Close the case', after, (f) => {
    const w = choice(f, 'What it was', REFUSED, { key: 'why' }); const n = noteBox(f);
    return { check: () => [...(w.value ? [] : ['Choose what it was.']), ...(w.value === 'other' && !n() ? ['Say what it was.'] : [])], body: () => ({ why: w.value, note: n() }) }; }) }),
  name: (label) => ({ key: 'name', label, form: stepForm(c, 'name', 'Name this driver', after, (f) => { const d = driverBox(f); const n = askNote(f, 'How you know it was him');
    return { check: () => [...(d.id() ? [] : ['Pick the driver from the list.']), ...n.check()], body: () => ({ person_id: d.id(), person_name: d.name(), note: n.value() }) }; }) }),
  ask: (label) => ({ key: 'ask', primary: true, label, form: stepForm(c, 'ask', 'I have asked him', after, (f) => {
    const how = c.rules?.ask_by_text === 'on' ? choice(f, 'How', [{ code: 'person', label: 'I asked him myself' }, { code: 'text', label: 'Send him the text' }], { value: 'person', key: 'how' }) : null; const n = noteBox(f);
    return { body: () => ({ how: how?.value || 'person', note: n() }) }; }) }),
  answer: () => ({ key: 'answer', primary: true, label: 'Record his answer', form: stepForm(c, 'answer', 'Save his answer', after, (f) => { const a = choice(f, 'What he said', ANSWERS, { key: 'answer' }); const n = noteBox(f, 'In his words (you may leave it empty)');
    return { check: () => (a.value ? [] : ['Choose what he said.']), body: () => ({ answer: a.value, note: n() }) }; }) }),
  look: () => ({ key: 'look', primary: true, label: 'I have looked at it', form: stepForm(c, 'look', 'Mark as looked at', after, (f) => { const n = noteBox(f); return { body: () => ({ note: n() }) }; }) }),
  agree: () => ({ key: 'agree', label: 'Agree an amount', form: (f) => agreeFields(f, c, after) }),
  reopen: () => ({ key: 'reopen', label: 'Open it again', form: withWhy(c, 'reopen', 'Open it again', 'Why it is opened again', after) }),
  keepBooking: () => ({ key: 'keep-booking', primary: true, label: 'It was the booking', form: withWhy(c, 'choose', 'Keep the booking', 'How you know', after, { keep: 'booking' }) }),
  keepTrip: () => ({ key: 'keep-trip', label: 'They are two trips', form: withWhy(c, 'choose', 'Keep the recovered trip', 'How you know', after, { keep: 'trip' }) }),
});
const CHOOSE = 'An agreed trip and a booking claim the same journey. Which one is right?';
const NOBODY = 'No driver is on record for this trip, so nobody can be asked yet.';
const LOOK_FIRST = 'One test failed, so look at it before the driver is asked.';

function decisionPanel(c, redraw) {
  const p = panel('Your decision', null, 'ub-decide');
  if (SAID) { for (const s of SAID) p.body.append(note(s, 'ok')); SAID = null; }
  const after = async (out) => { SAID = [out.say, out.warning].filter(Boolean); await redraw(); }; const S = steps(c, after);
  const say = (t) => p.body.append(el('p', 'cap ub-say', esc(t)));

  if (c.choose_one) {
    say(CHOOSE);
    actions(p.body, [S.keepBooking(), S.keepTrip()]);
  } else if (['refused', 'explained'].includes(c.status)) {
    say(`Closed${c.decided_by ? ` by ${c.decided_by}` : ''}: ${resultWords(c)}. Somebody else can open it again when the driver disagrees or new facts come.`);
    actions(p.body, [S.reopen()]);
  } else if (c.status === 'confirmed') {
    say(`Agreed by ${c.decided_by}. The money is recorded by the cash desk.`);
    actions(p.body, c.received || c.written_off ? [] : [S.reopen()]);
  } else if (c.blocked) actions(p.body, [{ ...S.name('Name who was driving'), primary: true }, S.refuse()]);
  else if (c.status === 'answered') {
    agreeFields(form(p.body), c, after);
    actions(p.body, [S.refuse(), { ...S.ask('Ask the driver again'), primary: false }, S.name('It was another driver')]);
  } else if (c.status === 'asked') {
    say(`Asked ${c.asked_how === 'text' ? 'by text' : `by ${c.asked_by}`} on ${dayStr(c.asked_at)}. No answer is not a yes: a person decides.`);
    actions(p.body, [S.answer(), S.refuse(), S.name('It was another driver')]);
  } else if (!c.driver_id) { say(NOBODY); actions(p.body, [{ ...S.name('Name the driver'), primary: true }, S.refuse()]); }
  else if (c.status === 'found' && c.grade !== 'strong') { say(LOOK_FIRST); actions(p.body, [S.look(), S.refuse(), S.name('It was another driver')]); }
  else { say(c.rules?.ask_by_text === 'on' ? 'Ask the driver yourself, or send him the text.' : 'Ask the driver yourself. The app sends him nothing from this page.'); actions(p.body, [S.ask('Ask the driver'), S.refuse(), S.name('It was another driver')]); }
  return p;
}
/* What the passenger paid: the box starts empty, always. */
function agreeFields(f, c, after) {
  f.dataset.form = 'agree';
  const amt = input(f, 'What the passenger paid (AED)', { mode: 'decimal', placeholder: '0.00', key: 'amount', hint: est(c) ? `Such a trip usually pays ${est(c)}.` : 'We have no booking like it to compare with.' });
  const two = el('p', 'depnote g-wide'); two.hidden = true; const limit = c.rules?.second_person_aed;
  const way = choice(f, 'How he will pay it', WAYS, { key: 'way' }); f.append(two); const n = noteBox(f); whoField(f);
  const s = saveLine(f, { label: 'Agree', path: STEP,
    check: () => [...(digits(amt.value) > 0 ? [] : ['Write the amount in AED.']), ...(way.value ? [] : ['Choose how he will pay it.'])],
    body: () => ({ case_id: c.id, step: 'agree', amount: amt.value.trim(), way: way.value, note: n() }), done: after });
  amt.oninput = () => { const v = digits(amt.value); s.save.textContent = v > 0 ? `Agree ${aed(v)}` : 'Agree';
    two.hidden = !(limit != null && v > limit); two.textContent = two.hidden ? '' : `Above ${aed(limit)}, somebody else must record the money.`; };
}
/* The driver, from the list of people: a typed name cannot settle who it is. */
function driverBox(f) {
  const i = input(f, 'The driver', { list: 'ub-people', placeholder: 'Type a name', key: 'person' }); i.autocomplete = 'off';
  const dl = el('datalist'); dl.id = 'ub-people'; i.after(dl); const by = new Map();
  read('/api/people/names').then((d) => { for (const p of d.people || []) if (p.person_id != null) { const k = by.has(p.name) ? `${p.name} (${p.person_id})` : p.name; by.set(k, p.person_id); }
    dl.innerHTML = [...by.keys()].map((k) => `<option value="${esc(k)}"></option>`).join(''); }).catch(() => { i.placeholder = 'The list of drivers could not be read'; });
  return { id: () => by.get(i.value.trim()) || null, name: () => i.value.trim() };
}

/* ── the money of one case ──────────────────────────────────────────────── */
function moneyPanel(c, redraw) {
  const p = panel('The money', 'Only money that has arrived counts as revenue.', 'ub-money');
  p.body.append(statement([
    { label: 'Agreed', value: aed(c.agreed), note: c.agreed_way ? WAY_LABEL[c.agreed_way] : null }, { label: 'Received', value: `−${aed(c.received)}` },
    c.written_off ? { label: 'Written off', value: `−${aed(c.written_off)}` } : null, { kind: 'total', label: 'Still to come', value: aed(c.still) }]));
  const rows = c.money.filter((m) => m.reverses_id == null);
  if (rows.length) {
    const t = tableFrom(rows, [
      { label: 'Day', key: 'received_on', render: (m) => esc(dayStr(m.received_on)) },
      { label: 'What', key: 'kind', render: (m) => `${m.kind === 'received' ? esc(WAY_LABEL[m.way] || 'Received') : 'Written off'}<div class="dim">${esc([m.receipt_no && `receipt ${m.receipt_no}`, m.bank_ref && `reference ${m.bank_ref}`, m.note].filter(Boolean).join(', '))}${m.proof_sha ? ` <a href="/api/ledger/receipt/${esc(m.proof_sha)}" target="_blank" rel="noopener">photo</a>` : ''}</div>` },
      { label: 'AED', key: 'amount', num: true, render: (m) => (m.undone ? `<s>${esc(money(m.amount))}</s> undone` : esc(money(m.amount))) },
      { label: 'Recorded by', key: 'by_whom', render: (m) => esc(m.by_whom) },
      ...(mayTakeMoney() ? [{ label: 'Action', render: (m) => (m.undone ? '' : `<button class="btn g-act" type="button" data-undo="${esc(m.id)}">Undo</button>`) }] : []),
    ], { compact: true });
    t.addEventListener('click', (ev) => {
      const b = ev.target.closest('button[data-undo]'); if (!b) return; const tr = b.closest('tr'); const open = tr.nextElementSibling?.classList.contains('g-formrow'); t.querySelectorAll('.g-formrow').forEach((x) => x.remove()); if (open) return;
      const fr = el('tr', 'g-formrow'); const td = el('td'); td.colSpan = tr.children.length; fr.append(td); tr.after(fr); const f = form(td); const n = askNote(f, 'What was wrong with it'); whoField(f);
      saveLine(f, { label: 'Undo this entry', path: '/api/unbooked/money/undo', check: n.check, body: () => ({ money_id: Number(b.dataset.undo), note: n.value(), dry_run: false }), cancel: () => fr.remove(), done: async (o) => { SAID = [o.say]; await redraw(); } });
    });
    p.body.append(t);
  }
  if (mayTakeMoney() && c.still > 0 && !c.choose_one) {
    const bar = actions(p.body, [{ key: 'write-off', label: 'This money will not come', form: (f, shut) => {
      const a = input(f, 'Amount to write off (AED)', { value: Number(c.still).toFixed(2), mode: 'decimal', key: 'amount' }); const n = askNote(f, 'Why it will not come'); whoField(f);
      f.append(el('p', 'depnote g-wide', `Somebody other than ${esc(c.decided_by || 'the one who agreed it')} must do this.`));
      saveLine(f, { label: 'Write it off', path: '/api/unbooked/money', check: () => [...(digits(a.value) > 0 ? [] : ['Write the amount.']), ...n.check()], cancel: shut,
        body: () => ({ case_id: c.id, kind: 'written_off', amount: a.value.trim(), note: n.value(), dry_run: false }), done: async (o) => { SAID = [o.say]; await redraw(); } }); } }]);
    const go = el('a', 'btn primary', `Take the ${esc(aed(c.still))}`); go.href = href('recovered-trip', c.id); bar.prepend(go);
  }
  return p;
}

const unitWords = (u, v) => (u === '%' ? `${fmt(v)}%` : u === 'AED' ? aed(v) : u === 'km' ? `${fmt(v)} km` : countOf(v, u.replace(/s$/, '')));
/* ── places and rules ───────────────────────────────────────────────────── */
async function renderSetup(root) {
  root.innerHTML = '';
  root.append(tabBar(TABS.map(([id, label]) => ({ id, label })), 'setup', (id) => href('to-review', id === 'review' ? null : id)));
  const host = el('div'); root.append(host); loading(host);
  let d;
  try { d = await read('/api/unbooked/setup'); } catch (e) { if (e?.name === 'WithheldError') throw e; host.innerHTML = ''; host.append(note(`The rules could not be read: ${e.message}`, 'err')); return; }
  if (!root.isConnected) return;
  host.remove(); const redraw = () => renderSetup(root); const said = SAID; SAID = null;
  for (const s of said || []) root.append(note(s, 'ok'));

  const r = panel('The rules', 'Each has the day it starts. A change never touches what was decided under the old one.', 'ub-rules'); root.append(r.panel);
  const guessed = d.rules.filter((x) => x.assumed).length;
  if (guessed) r.body.append(note(`${countOf(guessed, 'rule')} ${plural(guessed, 'is', 'are')} still the plan’s own figure. Nobody has confirmed ${plural(guessed, 'it', 'them')} yet.`));
  const shown = (x) => (RULE[x.code].kind === 'day' ? longDay(x.value) : RULE[x.code].kind === 'switch' ? (x.value === 'on' ? 'On' : 'Off') : unitWords(RULE[x.code].unit, Number(x.value)));
  const t = tableFrom(d.rules, [
    { label: 'Rule', key: 'code', render: (x) => `<b>${esc(RULE[x.code].label)}</b><div class="dim">${esc(RULE[x.code].says)}</div>` },
    { label: 'Now', key: 'value', render: (x) => esc(shown(x)) },
    { label: 'Set by', key: 'assumed', render: (x) => { const next = x.history.find((h) => h.from_day > today()); const cur = x.history.find((h) => h.from_day <= today());
      return `${x.assumed ? '<span class="g-none">assumed, nobody has set it</span>' : `${esc(cur?.set_by || '')}<div class="dim">since ${esc(dayStr(cur?.from_day))}${cur?.note ? `: ${esc(cur.note)}` : ''}</div>`}${next ? `<div class="dim">${esc(shown({ ...x, value: next.value }))} from ${esc(dayStr(next.from_day))}</div>` : ''}`; } },
    ...(canDo('cash.policy') ? [{ label: 'Action', render: (x) => `<button class="btn g-act" type="button" data-rule="${esc(x.code)}">Change</button>` }] : []),
  ], { compact: true, cards: true, cardLead: 'code' });
  t.addEventListener('click', (ev) => {
    const b = ev.target.closest('button[data-rule]'); if (!b) return; const tr = b.closest('tr'); const open = tr.nextElementSibling?.classList.contains('g-formrow'); t.querySelectorAll('.g-formrow').forEach((x) => x.remove()); if (open) return;
    const rule = RULE[b.dataset.rule]; const cur = d.rules.find((x) => x.code === rule.code); const fr = el('tr', 'g-formrow'); const td = el('td'); td.colSpan = tr.children.length; fr.append(td); tr.after(fr); const f = form(td);
    const v = rule.kind === 'switch' ? choice(f, rule.label, [{ code: 'on', label: 'On' }, { code: 'off', label: 'Off' }], { value: cur.value, key: 'value' })
      : input(f, `${rule.label}${rule.unit ? ` (${rule.unit})` : ''}`, { type: rule.kind === 'day' ? 'date' : 'text', mode: rule.kind === 'number' ? 'numeric' : null, value: String(cur.value), key: 'value' });
    const from = input(f, 'It starts on', { type: 'date', value: today(), min: today(), key: 'from_day' }); const n = askNote(f, 'Why it changes'); whoField(f);
    saveLine(f, { label: 'Save the rule', path: '/api/unbooked/rule', check: n.check, body: () => ({ code: rule.code, value: v.value, from_day: from.value, note: n.value() }), cancel: () => fr.remove(), done: async (o) => { SAID = [o.say]; await redraw(); } });
  });
  r.body.append(t);

  const pl = panel('Known places', 'A trip that starts or ends here is counted, and nobody is asked about it. A garage’s pin comes from the Garage page.', 'ub-places'); root.append(pl.panel);
  if (!d.places.length) pl.body.append(note('No place is known yet. Add the yard and the staff housing first: a trip home is not a paid trip.', 'warn'));
  else {
    const pt = tableFrom(d.places, [
      { label: 'Known place', key: 'name', render: (x) => `<b>${esc(x.name)}</b><div class="dim">${esc(PLACE_LABEL[x.kind] || x.kind)}</div>` },
      { label: 'Around it', key: 'radius_m', num: true, render: (x) => `${fmt(x.radius_m)} m` },
      { label: 'Pin', key: 'lat', render: (x) => (x.lat == null || levelOf('LOC') !== 'F' ? '<span class="g-none">not shown to your role</span>' : `<a href="https://www.google.com/maps?q=${esc(x.lat)},${esc(x.lng)}" target="_blank" rel="noopener">See it on the map</a>`) },
      ...(mayDecide() ? [{ label: 'Action', render: (x) => (String(x.id).startsWith('p') ? `<button class="btn g-act" type="button" data-gone="${esc(x.id)}">Remove</button>` : `<a class="btn g-act" href="${esc(href('garage'))}">Garage page</a>`) }] : []),
    ], { compact: true });
    pt.addEventListener('click', async (ev) => { const b = ev.target.closest('button[data-gone]'); if (!b) return;
      if (b.dataset.sure !== '1') { b.dataset.sure = '1'; b.textContent = 'Press again to remove'; return; }
      const who = recorder(); if (!who) { pl.body.append(note('Say who is recording this, in the form below.', 'warn')); return; }
      const o = await send('/api/unbooked/place', { remove: b.dataset.gone, by: who }); if (o.error) pl.body.append(note(o.error, 'err')); else { SAID = [o.say]; await redraw(); } });
    pl.body.append(pt);
  }
  if (mayDecide()) {
    const f = form(pl.body); f.dataset.form = 'place';
    f.append(el('p', 'g-formhead g-wide', 'Add a place'));
    const kind = select(f, 'What it is', [{ code: '', label: 'Choose' }, ...PLACE_KINDS.filter((k) => k.code !== 'garage')], { key: 'kind' }); const name = input(f, 'Name', { key: 'name', placeholder: 'Main yard' });
    const pin = input(f, 'Pin from the map', { key: 'pin', placeholder: '25.1234, 55.1234', hint: 'In Google Maps, press and hold the place, then copy the two numbers.' }); const rad = input(f, 'Distance around it (meters)', { value: '200', mode: 'numeric', key: 'radius' }); whoField(f);
    const two = () => pin.value.split(/[,\s]+/).filter(Boolean);
    saveLine(f, { label: 'Add the place', path: '/api/unbooked/place', check: () => [...(kind.value ? [] : ['Choose what it is.']), ...(name.value.trim() ? [] : ['Give it a name.']), ...(two().length === 2 ? [] : ['Paste the two numbers of the pin.'])],
      body: () => ({ kind: kind.value, name: name.value.trim(), lat: two()[0], lng: two()[1], radius_m: rad.value.trim() }), done: async (o) => { SAID = [o.say]; await redraw(); } });
  }
  pageFoot({ basis: 'PowerDrive does not send where its charging sites are, so each one is added here by hand.', colophon: ['Places and rules', 'Unauthorized trips'] }, root);
}
