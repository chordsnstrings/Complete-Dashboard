/* OFF THE ROAD — every car that is not working today, why, and when it is back.
   ─────────────────────────────────────────────────────────────────────────
   The operator's morning question (docs/GARAGE-PLAN.md; the approved mockup
   "Off the road today", 2026-12-25): which cars are not working, why, and
   when are they back? So the page opens with that sentence, then the cars
   nobody has explained, then the list.

   PEOPLE ENTER, THE SYSTEM ONLY SUGGESTS (ruling 1). "Needs an answer" is
   what Tesla, the trackers and the bookings noticed. Its button opens a form
   already filled in; nothing is recorded until a person saves. A suggestion
   a person dismisses is not asked again unless something new happens, which
   the server decides from the suggestion's key.

   THE TABLE NEVER GUESSES. A car with no visit and no reason says "No reason
   given"; a visit with no date says "No date given"; a Tesla's battery is
   printed with the age of its reading, because the car reports it and may
   have been asleep for days. Late is a word and a colour, never a colour.

   A CAR THAT STOPPED THIS WEEK MUST NOT BE BURIED. The first look at the live
   page (2026-12-25) had 48 cars, none with a reason: 14 had stopped in the
   last 30 days and 34 had stood longer, the oldest since September 2025. The
   longest stood first, so the car that stopped yesterday was the last of 48
   cards, 19,588 pixels down a phone, and the big figure read "0 in a garage".
   So the big figure is the cars not working; the long-standing ones, which
   have probably left the fleet, are one folded list under the others; and
   among the unexplained the newest stop comes first.

   TWENTY CARS, ONE REASON (audit C14, 2026-12-28). The same reason was typed
   once a car, and the list could not be taken away. So "One reason for many
   cars" ticks them and saves once, a car out of service has an expected day
   like one in a garage, and the list is a file.

   ONE PRESS (OPS, 2026-12-30). "Say why" opened a form of five fields for an
   answer that is one word: six presses a car, for 48 cars. So each reason is a
   button on the car's own row, and on its question above, and pressing it saves:
   out since the day the car stopped, as the form filled in. "Another reason" asks
   for the words the server wants, and whoever has not said who they are is asked
   for their name, once. The form with another first day, a day back or a note is
   behind "Say more". The row changes where it stands and the list does not jump,
   so a person works down it; a wrong press is put right with "Change the reason",
   which corrects what was set the same day (api/garage_routes.js putOut). */
import { el, esc, panel, note, loading, tableFrom, entity, countOf, dayStr, dtStr, plural, foldChildren, foldRows,
  verdict, glance, glanceBand, absenceBand, pageFoot } from './ui.js';
import { href } from './data.js';
import { excelButton } from './listexcel.js';
import { fleetLabel, canDo } from './access.js';
import { OUT_REASONS, WORK_TYPE, VISIT_STATE, labelOf } from './garage_model.js';
import { read, send, recorder, mayRecord, whoField, saveLine, input, area, choice, dueHtml, batteryHtml, isOld, today, addDays, seesNames, noName } from './garage_ui.js';

/* ── the sentence ─────────────────────────────────────────────────────────
   Exported so the phone's Fleet tab prints the same words as the page. */
export function offRoadLine(t) {
  if (!t || t.cars == null || t.off_road == null) return null;
  if (!t.off_road) return `All ${countOf(t.cars, 'car')} are working.`;
  const first = `${t.off_road} of ${countOf(t.cars, 'car')} ${plural(t.off_road, 'is', 'are')} not working.`;
  return `${first} ${t.no_reason ? `${t.no_reason} ${plural(t.no_reason, 'has', 'have')} no reason.` : 'Each has a reason.'}`;
}

const DO = { open_visit: 'Open a visit', close_visit: 'It is back', look: 'Look' };
/* Where a suggestion's button goes. The key travels in the address, so the
   form can be reloaded or sent to somebody and still arrive filled in; the
   form reads the suggestion back by that key (garagevisit.js). */
export function suggestionHref(s) {
  const p = s.action?.prefill || {};
  if (s.action?.do === 'open_visit') return href('garage-visit', 'new', s.plate, { s: s.key });
  if (s.action?.do === 'close_visit' && p.visit_id) return href('garage-visit', p.visit_id, null, { do: 'back', at: p.back_at || null });
  if (s.action?.do === 'look' && p.visit_id) return href('garage-visit', p.visit_id);
  return s.plate ? href('vehicle', s.plate, 'garage') : null;
}

/* Unexplained first, then late, then in a garage, then out of service. Among
   the unexplained the newest stop comes first, because that is the one somebody
   can still do something about today; elsewhere the longest does. */
export const LONG_DAYS = 30;
export const isLong = (r) => r.why === 'no_reason' && (r.days || 0) > LONG_DAYS;
const rankOf = (r) => (r.why === 'no_reason' ? 0 : (r.days_late ?? r.visit?.days_late ?? 0) > 0 ? 1 : r.why === 'garage' ? 2 : 3);
export const inOrder = (rows) => [...rows].sort((a, b) => rankOf(a) - rankOf(b)
  || (rankOf(a) === 0 ? (a.days || 0) - (b.days || 0) : (b.days || 0) - (a.days || 0)) || String(a.plate).localeCompare(String(b.plate)));

const TRACKER = { silent: 'tracker silent', none: 'no tracker' };
function whyHtml(r) {
  if (r.why === 'garage' && r.visit) {
    const v = r.visit; const work = WORK_TYPE[v.work_type]?.label || 'work not named';
    return `<a class="ent" href="${href('garage-visit', v.id)}">${esc(v.garage || 'Garage not decided')}: ${esc(work)}</a>`
      + `<div class="dim">${esc([VISIT_STATE[v.state]?.label, v.kind === 'accident' ? 'accident' : null].filter(Boolean).join(' · '))}</div>`;
  }
  if (r.why === 'out_of_service' && r.out) return `${esc(labelOf(OUT_REASONS, r.out.reason) || 'Out of service')}${r.out.note ? `<div class="dim">${esc(r.out.note)}</div>` : ''}`;
  const seen = [r.last_booking_at ? `last booking ${dtStr(r.last_booking_at)}` : 'no booking on record', r.last_driver ? `by ${r.last_driver}` : null, TRACKER[r.tracker]].filter(Boolean).join(', ');
  return `<span class="g-bad">No reason given</span><div class="dim">${esc(seen)}</div>`;
}
/* A car with no booking on record has only the day we began to watch it. */
const sinceHtml = (r) => (!r.since ? '<span class="g-none">not known</span>' : `<span class="g-nw">${esc(dayStr(r.since))}</span>${r.since_at_least ? '<div class="dim">or before</div>' : ''}`);
const carHtml = (r) => `${entity('vehicle', r.plate, r.plate)}<div class="dim">${esc([[r.make, r.model].filter(Boolean).join(' '), r.fleet_id ? fleetLabel(r.fleet_id) : null].filter(Boolean).join(' · '))}</div>`;

/* The reasons as buttons, in words short enough for a phone; the whole sentence
   is what a screen reader says. */
const PRESS = { no_driver: 'No driver', papers: 'Papers', for_sale: 'For sale', held: 'Police or RTA', other: 'Another reason' };
const reasonsHtml = (plate, now = null) => `<div class="g-acts of-why" role="group" aria-label="Why is ${esc(plate)} not working?">${OUT_REASONS.filter((o) => o.code !== now).map((o) => `<button type="button" class="btn g-act" data-do="reason" data-code="${o.code}" data-plate="${esc(plate)}" aria-label="${esc(`${plate}: ${o.label}`)}">${esc(PRESS[o.code] || o.label)}</button>`).join('')}</div>`;
/* One press saves, unless something has still to be said: then `ask` gives a
   place for the few words, or for the name of who is recording. */
async function pressReason(b, r, { ask, done }) {
  const code = b.dataset.code; const instead = r.why === 'out_of_service';
  const body = (note = null) => ({ plate: r.plate, reason: code, ...(instead ? { instead: true } : { from_day: r.since || today() }), note, by: recorder() });
  if (code !== 'other' && recorder()) {
    const all = b.parentElement.querySelectorAll('button'); all.forEach((x) => { x.disabled = true; }); const o = await send('/api/garage/out', body()); if (!b.isConnected) return; all.forEach((x) => { x.disabled = false; });
    if (o.error) { ask((h) => { const n = note(o.error, 'err'); n.dataset.fx = 'keep'; h.append(n); }); return; }
    await done(o); return;
  }
  ask((h, cancel) => {
    const f = el('div', 'depform g-form of-ask'); h.append(f); f.append(el('p', 'g-formhead', esc(`${r.plate}: ${labelOf(OUT_REASONS, code)}`))); let words = null;
    if (code === 'other') { words = input(f, 'What is the reason', { key: 'note' }); words.maxLength = 300; words.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); f.querySelector('.depactions .primary').click(); } }); }
    whoField(f); saveLine(f, { label: 'Save the reason', path: '/api/garage/out', cancel, done, check: () => (words && words.value.trim().length < 3 ? ['Say what the reason is, in a few words.'] : []), body: () => body(words ? words.value.trim() : null) });
    /* Only the name was missing: pressing it is the answer. */
    if (!words) f.addEventListener('input', () => { if (recorder()) f.querySelector('.depactions .primary').click(); });
  });
}

/* Why a car stands and since when is also the Dispatcher's to say ("All, texts
   included", the operator, 2026-12-30): they hear it first. The page asked for
   the garage's right alone, so signed in they read "Needs an answer" with no
   button under it. A garage visit, and setting a hint aside, stay with the
   garage (api/access/manifest.json has the same five entries). */
const maySay = () => mayRecord() || canDo('desk.record');
function actionsHtml(r) {
  if (r.why === 'garage' && r.visit) return `<div class="g-acts"><a class="btn g-act" href="${href('garage-visit', r.visit.id)}">Open the visit</a></div>`;
  if (!maySay()) return '';
  const send = !mayRecord() ? '' : `<a class="btn g-act" href="${href('garage-visit', 'new', r.plate)}">Send to a garage</a>`;
  return r.why === 'out_of_service'
    ? `<div class="g-acts"><button type="button" class="btn g-act" data-do="end" data-plate="${esc(r.plate)}">Working again</button><button type="button" class="btn g-act" data-do="day" data-plate="${esc(r.plate)}">${r.out?.expected_back ? 'Move the day' : 'Say when'}</button><button type="button" class="btn g-act" data-do="change" data-plate="${esc(r.plate)}">Change the reason</button>${send}</div>`
    : `${reasonsHtml(r.plate)}<div class="g-acts"><button type="button" class="btn g-act" data-do="why" data-plate="${esc(r.plate)}">Say more</button>${send}</div>`;
}

/* ── the two small forms, opened under the row they are about ─────────── */
function whyForm(host, r, { done, cancel }) {
  const f = el('div', 'depform g-form'); host.append(f);
  f.append(el('p', 'g-formhead', `Why is ${esc(r.plate)} not working?`));
  const why = choice(f, 'The reason', OUT_REASONS, { key: 'reason' });
  const from = input(f, 'Since', { type: 'date', value: r.since || today(), max: today(), key: 'from_day' });
  const back = input(f, 'Expected back', { type: 'date', min: today(), key: 'expected_back', hint: 'Leave it empty if nobody knows.' });
  const words = area(f, 'Note', { hint: 'Needed for "Another reason".', key: 'note' });
  whoField(f);
  saveLine(f, { label: 'Save the reason', path: '/api/garage/out', cancel, done,
    check: () => [why.value ? null : 'Choose the reason.', from.value ? null : 'Say since when.', why.value === 'other' && words.value.trim().length < 3 ? 'Say what the other reason is.' : null].filter(Boolean),
    body: () => ({ plate: r.plate, reason: why.value, from_day: from.value, expected_back: back.value || null, note: words.value.trim() || null }) });
}
function dayForm(host, r, { done, cancel }) {
  const f = el('div', 'depform g-form'); host.append(f);
  f.append(el('p', 'g-formhead', `When is ${esc(r.plate)} expected back?`));
  const back = input(f, 'Expected back', { type: 'date', value: r.out?.expected_back || '', min: today(), key: 'expected_back' }); whoField(f);
  saveLine(f, { label: 'Save the day', path: '/api/garage/out', cancel, done, check: () => (back.value ? [] : ['Choose the day.']), body: () => ({ plate: r.plate, reason: r.out?.reason, expected_back: back.value }) });
}
/* Many cars, one reason, one day. The ticks are kept while the search box
   narrows the list, and a car the server left as it was is named. */
function manyForm(host, rows, { done, cancel }) {
  const f = el('div', 'depform g-form'); host.append(f); const picked = new Set();
  const free = rows.filter((r) => r.why !== 'garage'); f.append(el('p', 'g-formhead', 'One reason for many cars'));
  if (rows.length > free.length) f.append(el('p', 'cap', esc(`${countOf(rows.length - free.length, 'car')} in a garage ${plural(rows.length - free.length, 'is', 'are')} not listed: the visit is the reason.`)));
  const bar = el('div', 'gr-bar'); bar.innerHTML = '<input type="search" aria-label="Find a car" placeholder="Find a car"><button type="button" class="btn" data-tick>Tick all shown</button>';
  const box = el('div', 'g-carticks'); box.setAttribute('role', 'group'); box.setAttribute('aria-label', 'The cars'); const says = el('p', 'cap'); says.setAttribute('role', 'status'); f.append(bar, box, says);
  const find = bar.querySelector('input'); const shown = () => free.filter((r) => [r.plate, r.make, r.model, r.last_driver].join(' ').toLowerCase().includes(find.value.trim().toLowerCase()));
  const count = () => { says.textContent = picked.size ? `${countOf(picked.size, 'car')} ticked.` : 'Tick the cars.'; };
  const draw = () => { box.innerHTML = ''; const l = shown(); if (!l.length) box.append(el('p', 'cap', 'No car matches that.'));
    for (const r of l) box.append(el('label', 'g-tickrow', `<input type="checkbox" data-plate="${esc(r.plate)}"${picked.has(r.plate) ? ' checked' : ''}><span><b>${esc(r.plate)}</b> ${esc([r.make, r.model].filter(Boolean).join(' '))}<span class="dim">${esc(r.out ? labelOf(OUT_REASONS, r.out.reason) || 'out of service' : r.days == null ? 'no reason given' : `no reason given, ${countOf(r.days, 'day')}`)}</span></span>`)); count(); };
  find.oninput = draw; box.onchange = (e) => { const c = e.target.closest('[data-plate]'); if (!c) return; if (c.checked) picked.add(c.dataset.plate); else picked.delete(c.dataset.plate); count(); };
  bar.querySelector('[data-tick]').onclick = () => { const l = shown(); const all = l.length && l.every((r) => picked.has(r.plate)); for (const r of l) { if (all) picked.delete(r.plate); else picked.add(r.plate); } draw(); };
  draw();
  const why = choice(f, 'The reason', OUT_REASONS, { key: 'reason' }); const from = input(f, 'Since', { type: 'date', value: today(), max: today(), key: 'from_day' });
  const back = input(f, 'Expected back', { type: 'date', min: today(), key: 'expected_back', hint: 'Leave it empty if nobody knows.' }); const words = area(f, 'Note', { hint: 'Needed for "Another reason".', key: 'note' });
  whoField(f);
  saveLine(f, { label: 'Save for the ticked cars', path: '/api/garage/out', cancel, done: (out) => done(out),
    check: () => [picked.size ? null : 'Tick the cars first.', why.value ? null : 'Choose the reason.', from.value ? null : 'Say since when.', why.value === 'other' && words.value.trim().length < 3 ? 'Say what the other reason is.' : null].filter(Boolean),
    body: () => ({ plates: [...picked], reason: why.value, from_day: from.value, expected_back: back.value || null, note: words.value.trim() || null }) });
}
/* What a save for many cars did, once, over the list it changed. */
let FLASH = null;
function endForm(host, r, { done, cancel }) {
  const f = el('div', 'depform g-form'); host.append(f);
  f.append(el('p', 'g-formhead', `${esc(r.plate)} is working again`));
  const first = r.out?.from_day || r.since; const y = addDays(today(), -1);
  const to = input(f, 'Last day it did not work', { type: 'date', value: first && first > y ? first : y, min: first, max: today(), key: 'to_day' });
  whoField(f);
  saveLine(f, { label: 'Save', path: '/api/garage/out/end', cancel, done, check: () => (to.value ? [] : ['Choose the day.']), body: () => ({ plate: r.plate, to_day: to.value }) });
}

const SAID = { Tesla: 'from Tesla', Tracker: 'from the tracker', Bookings: 'from the bookings', Garage: 'from the garage visits' };
/* ── needs an answer ──────────────────────────────────────────────────── */
function suggestionCard(s, { rows, redraw, pressed }) {
  const c = el('div', 'g-ask'); c.dataset.kind = s.kind; c.dataset.plate = s.plate || '';
  /* data-fx="keep": the pass that folds long prose (focus.js) must not fold
     these. The words are the question being asked, not an explanation of it. */
  const r = rows.find((x) => x.plate === s.plate);
  const words = el('div', 'g-ask-w', `<b>${s.plate ? `${entity('vehicle', s.plate, s.plate)} ` : ''}${esc(s.title)}</b>${s.detail ? `<span data-fx="keep">${esc(s.detail)}</span>` : ''}`
    /* Which garage is where the car is, so it has a field of its own that a
       reader without positions is not sent (api/garage_suggest.js). */
    + (s.place?.garage ? `<span data-fx="keep">${esc([s.place.garage, s.place.label && s.place.label !== s.place.garage ? s.place.label : null].filter(Boolean).join(', '))}</span>` : '')
    + `<span class="dim" data-fx="keep">${esc([r ? [r.make, r.model].filter(Boolean).join(' ') : null, SAID[s.source] || s.source, s.at ? dtStr(s.at) : null].filter(Boolean).join(' · '))}</span>`);
  words.dataset.fx = 'keep';
  const acts = el('div', 'g-ask-a'); const under = el('div', 'g-under');
  const shut = () => { under.innerHTML = ''; acts.hidden = false; };
  const open = (draw) => { under.innerHTML = ''; acts.hidden = true; draw(under); under.querySelector('button,input,textarea')?.focus({ preventScroll: true }); };
  const kind = s.action?.do; const to = suggestionHref(s);
  if (kind === 'give_reason' && maySay()) {
    c.classList.add('of-q'); acts.innerHTML = reasonsHtml(s.plate); const car = r || { plate: s.plate };
    acts.firstChild.addEventListener('click', (e) => { const b = e.target.closest('button[data-code]'); if (b) pressReason(b, car, { ask: (draw) => open((h) => draw(h, shut)), done: () => pressed(car) }); });
    const b = el('button', 'btn', 'Say more'); b.type = 'button'; b.onclick = () => open((h) => whyForm(h, car, { done: redraw, cancel: shut })); acts.append(b);
  } else if (to && (kind === 'look' || mayRecord())) {
    const a = el('a', 'btn primary', esc(DO[kind] || 'Look')); a.href = to; acts.append(a);
  }
  if (mayRecord()) {
    const d = el('button', 'btn', 'Dismiss'); d.type = 'button';
    d.onclick = () => open((h) => {
      const f = el('div', 'depform g-form'); h.append(f);
      const why = input(f, 'Why it needs no answer', { placeholder: 'Optional', key: 'note' }); whoField(f);
      saveLine(f, { label: 'Dismiss it', path: '/api/garage/suggestion', cancel: shut, done: redraw,
        body: () => ({ key: s.key, ...(s.also?.length ? { also: s.also } : {}), plate: s.plate, answer: 'dismissed', note: why.value.trim() || null }) });
    });
    acts.append(d);
  }
  c.append(words, acts, under);
  return c;
}

export async function renderOffRoad(root) {
  root.innerHTML = '';
  const { band, vHost, tilesHost } = glanceBand(root, 'Today, in Dubai'); loading(tilesHost);
  let d;
  try { d = await read('/api/garage/off-road'); } catch (e) {
    if (e?.name === 'WithheldError') throw e;
    tilesHost.innerHTML = ''; band.append(note(`The list could not be read: ${e.message}`, 'err')); return;
  }
  if (!root.isConnected) return;
  const redraw = () => renderOffRoad(root);
  const rows = inOrder(d.rows || []);
  const long = rows.filter(isLong); const now = rows.filter((r) => !isLong(r)); const longPlates = new Set(long.map((r) => r.plate));
  /* A long-standing car is asked about once, in its own list below, not again
     as a question at the top. Anything else noticed about it (a Tesla at a
     service centre, say) still is a question. */
  const asks = (d.suggestions || []).filter((s) => !(s.kind === 'no_reason' && longPlates.has(s.plate)));
  /* The sentence and the figures, drawn again by themselves after a press. */
  const top = (t, rows, long) => { vHost.innerHTML = ''; tilesHost.innerHTML = '';
  verdict(vHost, { claim: offRoadLine(t) || 'The number of cars is not known.',
    ...(long.length ? { sub: `${long.length} of them ${plural(long.length, 'has', 'have')} had no booking for more than ${LONG_DAYS} days.` } : {}) });
  const SHORT = { no_driver: 'no driver', papers: 'papers', for_sale: 'for sale', held: 'held', other: 'other' };
  const by = OUT_REASONS.map((o) => [SHORT[o.code] || o.label, rows.filter((r) => r.out?.reason === o.code).length]).filter(([, n]) => n);
  tilesHost.classList.add('g-two');
  const fresh = (t.no_reason || 0) - long.length; const lateIn = rows.filter((r) => r.why === 'garage' && r.visit?.days_late > 0).length;
  glance(tilesHost, [
    { key: 'off-road', label: 'Not working', value: t.off_road, sub: t.cars == null ? null : `of ${countOf(t.cars, 'car')}` },
    { key: 'no-reason', label: 'No reason given', value: t.no_reason, sub: !t.no_reason ? 'every car has one'
      : long.length ? `${fresh} stopped in the last ${LONG_DAYS} days` : `${plural(t.no_reason, 'needs', 'need')} an answer today` },
    { key: 'in-garage', label: 'In a garage', value: t.in_garage, sub: !t.in_garage ? null : lateIn ? `${lateIn} ${plural(lateIn, 'is', 'are')} late` : 'none is late' },
    { key: 'out', label: 'Out of service', value: t.out_of_service, sub: by.map(([w, n]) => `${n} ${w}`).join(', ') || null },
    { key: 'dark', label: 'Not heard from', value: t.dark, sub: 'of these, no tracker signal' },
  ].map((x) => (x.value == null ? { ...x, na: 'not counted today', sub: null } : x))); };
  top(d.totals || {}, rows, long);
  /* A reason was pressed: the car's row says so where it stands, its question is
     gone, and what the page counts is read again. Nothing else moves. */
  const pressed = async (r) => {
    const now = await read('/api/garage/off-road').catch(() => null); if (!root.isConnected) return; const got = now?.rows?.find((x) => x.plate === r.plate); if (!got) { await redraw(); return; }
    const fresh = inOrder(now.rows); top(now.totals || {}, fresh, fresh.filter(isLong)); const mine = rows.find((x) => x.plate === r.plate) || r; for (const k of Object.keys(mine)) delete mine[k]; Object.assign(mine, got);
    for (const c of root.querySelectorAll('.g-ask')) if (c.dataset.plate === got.plate && c.dataset.kind === 'no_reason') c.remove();
    const tr = [...root.querySelectorAll('.g-roadlist tbody tr')].find((x) => x.querySelector(`button[data-plate="${CSS.escape(got.plate)}"]`)); if (!tr) return;
    if (tr.nextElementSibling?.classList.contains('g-formrow')) tr.nextElementSibling.remove();
    const next = table([mine], 'one').querySelector('tbody tr'); next.classList.add('of-said'); tr.replaceWith(next); next.querySelector('button')?.focus({ preventScroll: true });
  };

  /* A working car with a warning is worth knowing, and it is not what this
     page is about: on the first real reading such cars were half the list. So
     they follow, under their own heading, and the cars standing still lead. */
  const off = new Set(rows.map((r) => r.plate));
  const working = asks.filter((s) => s.source === 'Tesla' && !off.has(s.plate)); const still = asks.filter((s) => !working.includes(s));
  const askPanel = (title, sub, id, list, shown) => {
    const p = panel(title, sub, id); root.append(p.panel);
    if (!list.length) { p.body.append(note('Nothing needs an answer.', 'ok')); return; }
    const box = el('div', 'g-asks'); list.forEach((s) => box.append(suggestionCard(s, { rows, redraw, pressed })));
    p.body.append(box); foldChildren(p.body, box, { shown, noun: 'question', key: id });
  };
  askPanel('Needs an answer', 'Noticed by Tesla, the trackers and the bookings. Nothing is recorded until you press a reason or save a visit.', 'off-road-asks', still, 6);
  if (working.length) askPanel('Working, but may need a garage', 'These cars are taking bookings. Tesla reports something about each.', 'off-road-working', working, 3);

  /* What people do with the whole list: one reason for many, and the file. */
  if (rows.length) {
    const p = panel('The whole list', null, 'off-road-many'); root.append(p.panel); if (FLASH) { const n = note(FLASH, 'ok'); n.dataset.fx = 'keep'; p.body.append(n); FLASH = null; }
    const acts = el('div', 'depactions'); const under = el('div', 'g-under'); p.body.append(acts, under);
    if (maySay()) { const b = el('button', 'btn primary', 'One reason for many cars'); b.type = 'button'; b.dataset.do = 'many'; acts.append(b);
      b.onclick = () => { if (under.firstChild) { under.innerHTML = ''; return; } manyForm(under, rows, { cancel: () => { under.innerHTML = ''; }, done: async (out) => { FLASH = [out.sentence, ...(out.left || []).slice(0, 6).map((x) => x.why)].filter(Boolean).join(' '); await redraw(); root.querySelector('[data-panel="off-road-many"]')?.scrollIntoView({ block: 'nearest' }); } }); under.querySelector('input')?.focus({ preventScroll: true }); }; }
    const x = el('a', 'btn', 'Save the list as Excel'); x.href = '/api/export/off-road.xlsx'; x.setAttribute('download', ''); acts.append(x);
  }

  const table = (list, sortId) => {
    const node = tableFrom(list, [
      { label: 'Car', key: 'plate', render: (r) => carHtml(r) },
      { label: 'Why', key: 'why', render: whyHtml },
      { label: 'Since', key: 'since', render: sinceHtml },
      { label: 'Days', key: 'days', num: true, render: (r) => (r.days == null ? '<span class="g-none">not known</span>' : r.days === 0 ? 'today' : `${r.days}${r.since_at_least ? ' or more' : ''}`) },
      { label: 'Expected back', key: 'due', sortValue: (r) => r.visit?.expected_back || r.out?.expected_back || null, render: (r) => (r.why === 'garage' ? dueHtml(r.visit?.expected_back) : r.why === 'out_of_service' ? dueHtml(r.out?.expected_back) : '<span class="g-none">not in a garage</span>') },
      { label: 'Responsible', key: 'responsible', render: (r) => (r.responsible ? esc(r.responsible) : `<span class="g-none">${esc(noName('nobody yet'))}</span>`) },
      { label: 'Tesla battery', key: 'tesla', sortValue: (r) => r.tesla?.battery ?? null, render: (r) => batteryHtml(r.tesla) || `<span class="g-none">${/tesla/i.test(r.make || '') ? 'no reading from Tesla' : 'not a Tesla'}</span>` },
      { label: 'Action', render: (r) => actionsHtml(r) || '<span class="g-none">view only</span>' },
    ], { sortable: true, sortId, cards: true, cardLead: 'plate' });
    node.classList.add('g-roadlist');
    node.addEventListener('click', (ev) => {
      const b = ev.target.closest('button[data-do]'); if (!b) return;
      let tr = b.closest('tr'); const r = list.find((x) => x.plate === b.dataset.plate); if (!tr || !r) return; if (tr.classList.contains('g-formrow')) tr = tr.previousElementSibling;
      const kind = b.dataset.code || b.dataset.do; const was = tr.nextElementSibling?.classList.contains('g-formrow') ? tr.nextElementSibling.dataset.do : null;
      const under = (draw) => {
        node.querySelectorAll('.g-formrow').forEach((x) => x.remove()); if (was === kind) return;
        const fr = el('tr', 'g-formrow'); fr.dataset.do = kind; const td = el('td'); td.colSpan = tr.children.length; fr.append(td); tr.after(fr);
        draw(td, () => fr.remove()); td.querySelector('input,button')?.focus({ preventScroll: true });
      };
      if (b.dataset.do === 'reason') { pressReason(b, r, { ask: under, done: () => pressed(r) }); return; }
      if (b.dataset.do === 'change') { under((h) => { h.append(el('p', 'g-formhead', esc(`${r.plate}: what is the reason now?`))); h.insertAdjacentHTML('beforeend', reasonsHtml(r.plate, r.out?.reason)); }); return; }
      under((h, cancel) => ({ end: endForm, day: dayForm }[b.dataset.do] || whyForm)(h, r, { done: redraw, cancel }));
    });
    return node;
  };
  if (rows.length) excelButton(root, { list: 'off-road', root, panels: ['off-road-cars', 'off-road-long'] });
  const list = panel(long.length ? `Stopped in the last ${LONG_DAYS} days, or explained` : 'Every car that is not working', null, 'off-road-cars'); root.append(list.panel);
  if (!now.length) list.body.append(note(long.length ? `No car has stopped in the last ${LONG_DAYS} days.` : 'Every car is working.', 'ok'));
  else foldRows(list.body, table(now, 'offroad'), { shown: 10, noun: 'car', key: 'off-road-cars' });
  if (long.length) {
    const first = long.map((r) => r.since).filter(Boolean).sort()[0];
    const lp = panel(`No booking for more than ${LONG_DAYS} days`, 'Has the car left the fleet? Say why once and it is explained.', 'off-road-long'); root.append(lp.panel);
    const box = el('details', 'g-long'); box.append(el('summary', null, `Show the ${countOf(long.length, 'car')}${first ? `, the first since ${esc(dayStr(first))}` : ''}`)); lp.body.append(box);
    foldRows(box, table(long, 'offroad-long'), { shown: 40, noun: 'car', key: 'off-road-long' });
  }

  const old = rows.filter((r) => r.tesla?.read_at && isOld(r.tesla.read_at)).length;
  const nobody = seesNames() ? rows.filter((r) => !r.responsible).length : 0; const undated = rows.filter((r) => r.why === 'garage' && !r.visit?.expected_back).length;
  const cells = [
    undated ? { label: 'No date given', fig: undated, why: 'Nobody has written down when the garage expects to finish.' } : null,
    nobody ? { label: 'Nobody responsible', fig: nobody, why: 'Nobody has been named for the car, under Garage, Who is responsible.' } : null,
    old ? { label: 'Old Tesla readings', fig: old, why: 'The car has been asleep or offline, and we never wake it.' } : null,
  ].filter(Boolean);
  if (cells.length) absenceBand(root, cells);
  pageFoot({ basis: 'Reasons and visits are entered by people. Idle days come from the bookings, places from the trackers, batteries from Tesla.',
    colophon: [`Today · Dubai time`, `${countOf(rows.length, 'car')} listed`, d.as_of ? `as of ${dtStr(d.as_of)}` : null] }, root);
}
