/* MONEY FROM UNAUTHORIZED TRIPS: the form that takes it (Record › Recovered
   trip) and the month's result (Unauthorized trips › Money recovered).
   docs/COMPANY-SYSTEM-PLAN.md sections 5A.6 to 5A.10; mockups
   new-recovered-form and new-money-recovered.
   ─────────────────────────────────────────────────────────────────────────
   THE FORM IS NOT A CASH HAND-IN. A hand-in settles fares he took on bookings;
   this money was on no booking. Saving writes a book of its own, so the cash he
   holds from booked fares does not move, and the preview says so. The check is
   the real save, rolled back: what it lists is what the save will do.

   THE MONTH IS THE MONTH OF THE TRIPS, so every line is about the same trips
   and the statement adds up. What arrived in the month, whatever month the trip
   was in, is one line of its own, and it is the Income Statement's figure. */
import { el, esc, panel, loading, note, tableFrom, money, glance, glanceBand, verdict, pageFoot, countOf, plural, fmt, dayStr, entity, statement, segSourceLabel, foldChildren } from './ui.js';
import { href, personAddr } from './data.js';
import { dubaiDay } from './tz.js';
import { fleetLabel, allFleetsLabel } from './access.js';
import { read, send, recorder, whoField, field, input, select, choice, digits, today } from './garage_ui.js';
import { compress, putReceipt, keepOne } from './deposit_core.js';
import { WAYS, REFUSED_LABEL, WEAK } from './unbooked_model.js';
import { aed, longDay, nobodyHtml, fleetChips, fleetNow, mayTakeMoney } from './to_review.js';
import { T } from './terms.js';
import { whoName } from './cost_ui.js';

const monthName = (m, year = true) => { const s = longDay(`${m}-01`).split(' '); return year ? `${s[1]} ${m.slice(0, 4)}` : s[1]; };
const addMonth = (m, n) => { const [y, k] = m.split('-').map(Number); return new Date(Date.UTC(y, k - 1 + n, 1)).toISOString().slice(0, 7); };

/* ═══ Record › Recovered trip ═══════════════════════════════════════════════ */
let SAID = null;
export async function renderRecoveredTrip(root, param = null) {
  root.innerHTML = '';
  const { band, vHost, tilesHost } = glanceBand(root, 'Agreed and not received yet'); loading(tilesHost);
  let d;
  try { d = await read('/api/unbooked/to-receive'); } catch (e) {
    if (e?.name === 'WithheldError') throw e;
    tilesHost.innerHTML = ''; band.append(note(`The agreed trips could not be read: ${e.message}`, 'err')); return;
  }
  if (!root.isConnected) return;
  tilesHost.remove();
  const redraw = () => renderRecoveredTrip(root, null);
  const rows = d.rows; const all = rows.reduce((a, r) => a + Math.round(r.still * 100), 0) / 100;
  let c = rows.find((r) => String(r.case_id) === String(param)) || rows[0] || null;
  const line = (r) => (r ? `${r.driver || 'The driver'} still has to hand in ${aed(r.still)} for the trip of ${dayStr(r.trip_at)}.` : 'No agreed amount is waiting for money.');
  const v = verdict(vHost, { claim: line(c), sub: rows.length > 1 ? `${countOf(rows.length, 'agreed trip')} ${plural(rows.length, 'is', 'are')} waiting for ${aed(all)} in all.` : null });
  for (const s of SAID || []) root.append(note(s, 'ok')); SAID = null;
  if (!c) {
    root.append(note('An amount is agreed on the case first, under Unauthorized trips, To review.')); foot(root, d); return;
  }
  if (!mayTakeMoney()) { root.append(note('Your role can read this. The cash desk or Finance records the money.')); listPanel(root, rows); foot(root, d); return; }

  const p = panel('The money', 'Not a cash hand-in: this trip was on no booking.', 'rt-form'); root.append(p.panel);
  const f = el('div', 'depform g-form g-grid'); p.body.append(f);
  const which = select(f, 'Trip', rows.map((r) => ({ code: r.case_id, label: `${dayStr(r.trip_at)}, ${r.plate || 'car not shown'}, ${r.driver || 'driver not shown'} (agreed ${aed(r.agreed)})` })), { value: c.case_id, key: 'case', wide: true });
  const amt = input(f, 'Received (AED)', { mode: 'decimal', key: 'amount', hint: 'Less than was agreed is fine: the rest stays open.' });
  const day = input(f, 'Day received', { type: 'date', value: today(), max: today(), key: 'day' });
  const way = select(f, 'How', WAYS, { value: c.agreed_way || 'cash', key: 'way' });
  const no = input(f, 'Receipt number (you may leave it empty)', { key: 'receipt' });
  const bank = input(f, 'Bank or card reference', { key: 'bank' });
  const pic = photoField(f);
  const ok = choice(f, 'Has he agreed to it?', [{ code: 'yes', label: 'Yes, he agreed that it comes out of his pay' }], { key: 'agreed' });
  const n = input(f, 'Note (you may leave it empty)', { key: 'note' }); whoField(f);
  const says = el('div', 'depverdict'); says.setAttribute('role', 'status');
  const row = el('div', 'depactions'); const check = el('button', 'btn', 'Preview'); const save = el('button', 'btn primary', 'Save'); check.type = 'button'; save.type = 'button'; save.disabled = true;
  row.append(check, save); f.append(says, row);
  /* An answer to what the form held before is not shown, and does not open Save. */
  let turn = 0; const stale = () => { turn += 1; save.disabled = true; says.innerHTML = ''; again = false; };
  let again = false; const kept = keepOne((b) => putReceipt(b, recorder()));
  const proof = () => WAYS.find((w) => w.code === way.value)?.proof;
  const show = () => { pic.wrap.hidden = proof() !== 'photo'; bank.closest('.depfield').hidden = proof() !== 'bank'; ok.wrap.hidden = way.value !== 'from_pay'; };
  const fill = () => { c = rows.find((r) => String(r.case_id) === which.value); amt.value = Number(c.still).toFixed(2); way.value = c.agreed_way || 'cash'; v.querySelector('.vdct-claim').textContent = line(c); show(); stale(); };
  which.onchange = fill; way.onchange = () => { show(); stale(); }; for (const i of [amt, day, no, bank, n]) i.oninput = stale; ok.wrap.addEventListener('click', stale); pic.onNew = () => { kept.touch(); stale(); };
  fill();
  const body = (dry) => ({ case_id: c.case_id, kind: 'received', amount: amt.value.trim(), way: way.value, received_on: day.value, receipt_no: no.value.trim() || null, bank_ref: bank.value.trim() || null, proof_sha: proof() === 'photo' ? kept.sha : null,
    he_agreed: way.value === 'from_pay' ? ok.value === 'yes' : undefined, note: n.value.trim() || null, by: recorder(), dry_run: dry, ...(again ? { again: true } : {}) });
  /* Asked before anything is sent: what is missing, in words. */
  const missing = () => [...(digits(amt.value) > 0 ? [] : ['Write the amount in AED.']), ...(day.value ? [] : ['Choose the day.']), ...(proof() === 'photo' && !pic.shot() ? ['Add a photo of the receipt.'] : []),
    ...(proof() === 'bank' && !bank.value.trim() ? ['Write the bank or card reference.'] : []), ...(way.value === 'from_pay' && ok.value !== 'yes' ? ['Say that he has agreed to it.'] : []), ...(recorder() ? [] : ['Say who received it.'])];
  check.onclick = async () => {
    says.innerHTML = ''; const m = missing(); if (m.length) { says.append(note(m.join(' '), 'warn')); return; }
    check.disabled = true; const mine = turn;
    if (proof() === 'photo') { try { await kept.send(() => pic.shot()); } catch (e) { check.disabled = false; says.append(note(`The photo was not kept: ${e.said?.detail || e.message}`, 'err')); return; } if (mine !== turn) { check.disabled = false; return; } }
    const o = await send('/api/unbooked/money', body(true)); check.disabled = false; if (!f.isConnected || mine !== turn) return;
    if (o.error) {
      says.append(note(o.error, 'err'));
      if (/already recorded for this trip/.test(o.error)) { const b = el('button', 'btn', 'It is a second payment'); b.type = 'button'; b.onclick = () => { again = true; check.click(); }; says.append(b); }
      return;
    }
    const x = o.effect; const mon = monthName(x.month);
    says.append(el('p', 'g-formhead', 'What saving this will do'), statement([
      { label: `${T.RECOVERED_TRIPS}, ${mon}, before`, value: aed(x.recovered_before) }, { label: 'This trip', value: `+${aed(o.amount)}` },
      { kind: 'subtotal', label: `${T.RECOVERED_TRIPS}, ${mon}, after`, value: aed(x.recovered_after), note: 'a line of its own under Net Revenue, with no commission' },
      { label: 'His base for his share', value: x.share_base_added ? `+${aed(x.share_base_added)}` : 'No change', note: x.share_rule === 'on' ? 'he earns his share on it, found first or not' : 'the rule for a trip we found first is off' },
      { label: 'Cash he holds from booked fares', value: 'No change', note: 'this money was never part of that figure' },
      { kind: 'total', label: 'Still to come on this trip', value: aed(o.still) }]));
    save.disabled = false; save.textContent = `Save ${aed(o.amount)}`;
  };
  /* A SAVE WHOSE ANSWER WAS LOST KEEPS ITS SAVE BUTTON (as checkLine in
     cost_ui.js). "Press the button again" stood under a Save that was off, and
     Preview, the only button left, answered "already recorded for this trip"
     with "It is a second payment" beside it: one tap from writing the same AED
     10 twice (measured on the practice server, 2026-12-26). */
  save.onclick = async () => { save.disabled = true; const o = await send('/api/unbooked/money', body(false)); if (!f.isConnected) return; if (o.error) { says.innerHTML = ''; says.append(note(o.error, 'err')); save.disabled = !o.lost; return; } SAID = [o.say]; await redraw(); };
  listPanel(root, rows); foot(root, d);
}
function listPanel(root, rows) {
  const l = panel('Agreed, and not received yet', null, 'rt-list'); root.append(l.panel); const sum = (k) => esc(money(rows.reduce((a, r) => a + Math.round(r[k] * 100), 0) / 100));
  l.body.append(tableFrom(rows, [
    { label: 'Trip', key: 'trip_at', render: (r) => `<b>${esc(dayStr(r.trip_at))}</b><div class="dim">${esc(r.plate)}</div>` }, { label: 'Driver', key: 'driver', render: (r) => (r.driver ? entity('driver', r.driver_id ? personAddr(r.driver_id) : null, r.driver) : nobodyHtml()) },
    { label: 'Agreed', key: 'agreed', num: true, render: (r) => `${esc(money(r.agreed))}<div class="dim">${esc(dayStr(r.agreed_on))}, ${esc(r.agreed_by ? whoName(r.agreed_by) : '')}</div>` }, { label: 'Received', key: 'received', num: true, render: (r) => esc(money(r.received)) },
    { label: 'Still to come', key: 'still', num: true, render: (r) => esc(money(r.still)) }, { label: 'Action', render: (r) => `<a class="btn g-act" href="${esc(href('recovered-trip', r.case_id))}">Record it</a>` },
  ], { sortable: true, sortId: 'rt', cards: true, cardLead: 'trip_at', foot: { agreed: sum('agreed'), received: sum('received'), still: sum('still') } }));
}
const foot = (root, d) => pageFoot({ basis: `The agreed amount comes from the case. The received amount is what the cash desk counted. Above ${aed(d.second_person_aed)}, somebody other than the person who agreed it records the money. That limit is a rule, under Unauthorized trips, To review, Places and rules.`,
  colophon: ['Now · Dubai time', countOf(d.rows.length, 'agreed trip')] }, root);
/* The photo, made small on the device before it is sent (deposit_core.js). */
function photoField(f) {
  const w = field(f, 'Receipt photo', { key: 'photo' }); const i = w.bind(el('input', 'depinput depfile')); i.type = 'file'; i.accept = 'image/*'; i.setAttribute('capture', 'environment');
  const s = el('div', 'depnote'); w.append(s); let shot = null; const out = { wrap: w, shot: () => shot, onNew: () => {} };
  i.onchange = async () => { shot = null; out.onNew(); const x = i.files?.[0]; if (!x) { s.textContent = ''; return; } s.textContent = 'Making it smaller'; const c = await compress(x); if (x !== i.files?.[0]) return; if (c.error) { s.textContent = c.error; return; } shot = c.blob; s.textContent = 'Ready.'; };
  return out;
}

/* ═══ Unauthorized trips › Money recovered ══════════════════════════════════ */
/* A month before the start day has no sorted trip. That is not a month with no
   unauthorized trip, so it is never drawn as a column of zeros: December 2026
   said "Journeys with no booking 0" beside an Unauthorized page counting them
   (review, 2026-12-25). */
const noneSorted = (d) => !!d.before_start && !d.journeys?.found;
/* The first line: received of agreed, and what is open. */
export function monthLine(d) {
  const m = d.money; const name = monthName(d.month, false);
  if (noneSorted(d)) return `No case opens for a trip before ${longDay(d.start_day)}, so ${name} has none.`;
  if (!d.journeys.found) return `${name}: no journey without a booking has been counted yet.`;
  const open = d.journeys.open ? ` ${countOf(d.journeys.open, 'case')} ${plural(d.journeys.open, 'is', 'are')} still open.` : ' No case is open.';
  return m.agreed ? `${name}: ${aed(m.received)} recovered of ${aed(m.agreed)} agreed.${open}` : `${name}: no amount is agreed yet.${open}`;
}
const minus = (n) => (n ? `−${fmt(n)}` : '0');
export async function renderMoneyRecovered(root, param = null) {
  const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(String(param || '')) ? param : today().slice(0, 7);
  root.innerHTML = '';
  const { band, vHost, tilesHost } = glanceBand(root, monthName(month)); loading(tilesHost);
  let d;
  try { d = await read(`/api/unbooked/month?month=${month}${fleetNow() ? `&fleet=${encodeURIComponent(fleetNow())}` : ''}`); } catch (e) {
    if (e?.name === 'WithheldError') throw e;
    tilesHost.innerHTML = ''; band.append(note(`The month could not be read: ${e.message}`, 'err')); return;
  }
  if (!root.isConnected) return;
  const redraw = () => renderMoneyRecovered(root, param);
  const m = d.money; const j = d.journeys; const fa = d.false_alarms;
  verdict(vHost, { claim: monthLine(d) });
  const early = noneSorted(d) ? `cases open for trips from ${longDay(d.start_day)}` : null;
  const none = early || 'no amount is agreed for this month’s trips yet';
  glance(tilesHost, [
    { key: 'mr-received', label: 'Recovered', value: m.agreed ? aed(m.received) : null, na: m.agreed ? null : none, sub: m.agreed ? `${m.received_pct}% of what was agreed` : null },
    { key: 'mr-still', label: 'Still to come', value: m.agreed ? aed(m.still) : null, na: m.agreed ? null : none, sub: m.agreed ? 'agreed, not received yet' : null },
    { key: 'mr-off', label: 'Written off', value: m.agreed ? aed(m.written_off) : null, na: m.agreed ? null : none, sub: m.agreed ? (m.written_off_cases ? `${countOf(m.written_off_cases, 'case')}, each with a reason` : 'none') : null },
    { key: 'mr-false', label: 'False alarms', value: fa.pct == null ? null : `${fmt(fa.pct, fa.pct % 1 ? 1 : 0)}%`, na: fa.pct == null ? early || 'no case of this month has been decided yet' : null,
      sub: fa.pct == null ? null : `${fmt(fa.refused)} of ${fmt(fa.answered)} decided. ${fa.pct > fa.limit_pct ? 'Over' : 'Under'} the ${fmt(fa.limit_pct)}% limit` },
  ]);
  const nav = el('div', 'depchips ub-months'); nav.setAttribute('role', 'group'); nav.setAttribute('aria-label', 'Month'); const link = (x, label) => { const a = el('a', 'depchip', esc(label)); a.href = href('money-recovered', x); return a; };
  nav.append(link(addMonth(month, -1), `← ${monthName(addMonth(month, -1))}`)); if (month < today().slice(0, 7)) nav.append(link(addMonth(month, 1), `${monthName(addMonth(month, 1))} →`)); root.append(nav);
  const chips = fleetChips(redraw); if (chips) root.append(chips);
  if (fa.pct != null && fa.pct > fa.limit_pct) root.append(note(`More than ${fmt(fa.limit_pct)}% of the decided cases were not paid trips. The rules are too hard on drivers: change them under To review, Places and rules, before more are asked.`, 'warn'));

  const s = panel('Where every trip went', early ? `Trips of ${monthName(month)}` : `Trips of ${monthName(month)}${d.start_day > d.from && d.start_day <= d.to ? ` from ${dayStr(d.start_day)}, the day cases start` : ''}. Every line is about the same trips, so it adds up.`, 'mr-where'); root.append(s.panel);
  if (early) {
    const x = note('', null); x.dataset.fx = 'keep';
    x.innerHTML = `The trips of ${esc(monthName(month))} were not sorted into cases, because no case opens for a trip before ${esc(longDay(d.start_day))}. They are counted on <a class="lnk" href="${esc(href('unauthorized'))}">Unauthorized trips</a>.`;
    s.body.append(x);
  }
  const weak = j.found - d.cases.opened; const booked = d.cases.opened - j.refused - j.confirmed - j.open;
  if (!early) s.body.append(statement([
    { label: 'Journeys with no booking', value: fmt(j.found) },
    { label: 'Set aside: too weak to ask anybody about', value: minus(j.set_aside) },
    ...(weak > j.set_aside ? [{ label: 'Matched a booking, so no case was opened', value: minus(weak - j.set_aside) }] : []),
    { kind: 'subtotal', label: 'Cases opened', value: fmt(d.cases.opened) },
    { label: 'A booking was found after the case opened', value: minus(booked) }, { label: 'Not a paid trip', value: minus(j.refused) }, { label: 'A paid trip, amount agreed', value: minus(j.confirmed), note: m.waiting_for_a_choice.trips ? `${countOf(m.waiting_for_a_choice.trips, 'trip')} also ${plural(m.waiting_for_a_choice.trips, 'has', 'have')} a booking: somebody must choose one` : null },
    { kind: 'total', label: 'Still open', value: fmt(j.open), note: j.open && d.cases.oldest_open_days != null ? `the oldest has waited ${d.cases.oldest_open_days < 1 ? 'less than a day' : countOf(d.cases.oldest_open_days, 'day')}` : null }]));
  if (d.set_aside_by.length || d.refused_by.length) s.body.append(whyTable(d));

  const mp = panel('The money of these trips', 'Agreed amounts and money received. The estimate is in no total.', 'mr-money'); root.append(mp.panel);
  if (m.agreed) {
    mp.body.append(statement([{ label: 'Agreed', value: aed(m.agreed), note: `${countOf(m.trips, 'trip')}${m.waiting_for_a_choice.trips ? `. ${aed(m.waiting_for_a_choice.agreed)} more is left out until somebody chooses between the trip and a booking` : ''}` }, { label: 'Received', value: `−${aed(m.received)}` }, { label: 'Written off', value: m.written_off ? `−${aed(m.written_off)}` : aed(0) }, { kind: 'total', label: 'Still to come', value: aed(m.still) },
      m.est_low == null ? null : { label: 'What these trips usually pay', value: `est. ${aed(m.est_low)} to ${money(m.est_high)}`, note: `our own past bookings, in no total${m.no_estimate ? `; ${countOf(m.no_estimate, 'trip')} had none to compare with` : ''}` }]));
  } else mp.body.append(note(`Nothing to show: ${none}.`));
  const a = d.arrived; const got = el('p', 'cap mr-arrived');
  got.innerHTML = a.amount == null ? 'No money has been recorded for an unauthorized trip yet, in any month.'
    : `Received in ${esc(monthName(month))}, whichever month the trip was in: <b>${esc(aed(a.amount))}</b>, for ${esc(countOf(a.trips, 'trip'))}. This is the ${esc(T.RECOVERED_TRIPS)} line of the <a href="${esc(href('income'))}">${esc(T.INCOME_STATEMENT)}</a>.`;
  got.dataset.fx = 'keep'; mp.body.append(got);

  const by = panel('By driver, agreed trips only', 'A trip that was not a paid one leaves no mark against anybody.', 'mr-drivers'); root.append(by.panel);
  if (!d.by_driver?.length) by.body.append(note('No driver has an agreed trip in this month.', 'ok'));
  else {
    const t = d.by_driver; const sum = (k) => esc(money(t.reduce((x, r) => x + Math.round(r[k] * 100), 0) / 100));
    by.body.append(tableFrom(t, [{ label: 'Driver', key: 'driver', render: (r) => (r.driver ? entity('driver', r.driver_id ? personAddr(r.driver_id) : null, r.driver) : nobodyHtml()) }, { label: 'Agreed trips', key: 'confirmed', num: true, render: (r) => fmt(r.confirmed) }, { label: 'Agreed', key: 'agreed', num: true, render: (r) => esc(money(r.agreed)) },
      { label: 'Received', key: 'received', num: true, render: (r) => esc(money(r.received)) }, { label: 'Still to come', key: 'still', num: true, render: (r) => esc(money(r.still)) }, { label: 'Written off', key: 'written_off', num: true, render: (r) => esc(money(r.written_off)) }],
    { sortable: true, sortId: 'mr-by', cards: true, cardLead: 'driver', foot: { confirmed: fmt(t.reduce((x, r) => x + r.confirmed, 0)), agreed: sum('agreed'), received: sum('received'), still: sum('still'), written_off: sum('written_off') } }));
  }

  const L = d.look_first; const lp = panel('Where to look first', `Agreed trips of the ${fmt(L.days)} days to ${dayStr(d.to)}. This tells a supervisor where to look. It decides nothing.`, 'mr-look'); root.append(lp.panel);
  const li = lookLines(L); if (li.length) { const ul = el('ul', 'mr-look'); for (const x of li) { const y = el('li', null, x); y.dataset.fx = 'keep'; ul.append(y); } lp.body.append(ul); } else lp.body.append(note('No car, driver or place stands out.', 'ok'));

  const w = d.watched; const wp = panel('Cars we could watch', 'A car with no working seat sensor finds nothing, whatever happened in it.', 'mr-watched'); root.append(wp.panel);
  const wl = el('p', null, w.cars ? `${esc(countOf(w.cars, 'car'))} sent a seat reading in ${esc(monthName(month))}${w.counted_from ? `, counted from ${esc(dayStr(w.counted_from))}` : ''}${w.per_100_car_days == null ? '.'
    : `: <b>${esc(fmt(w.per_100_car_days, 1))}</b> journeys with no booking for every 100 days a car was watched.`}` : 'No seat reading has been counted for this month, so nothing can be given for each car watched.'); wl.dataset.fx = 'keep'; wp.body.append(wl);
  if (w.by_source.length) wp.body.append(tableFrom(w.by_source, [{ label: 'Sensor', key: 'source', render: (r) => esc(segSourceLabel(r)) }, { label: 'Cars', key: 'cars', num: true, render: (r) => fmt(r.cars) },
    { label: 'Last reading in the month', key: 'last_day', render: (r) => (r.last_day < d.to ? `<span class="g-bad">${esc(dayStr(r.last_day))}, nothing since</span>` : esc(dayStr(r.last_day))) }], { compact: true }));
  if (w.not_watched.length) {
    wp.body.append(el('p', 'cap', `${esc(countOf(w.not_watched.length, 'car'))} took bookings ${w.counted_from ? `from ${esc(dayStr(w.counted_from))}` : 'in this month'} and sent no seat reading. Nobody watches ${plural(w.not_watched.length, 'it', 'them')}:`));
    const box = el('div', 'mr-cars'); for (const x of w.not_watched) box.append(el('span', null, `${entity('vehicle', x.plate, x.plate)} <span class="dim">${esc(countOf(x.bookings, 'booking'))}</span>`)); wp.body.append(box); foldChildren(wp.body, box, { shown: 24, noun: 'car', key: 'mr-cars' });
  }
  pageFoot({ basis: 'Money counts only when it is received. Estimates are in no total. Every limit is a rule with a start day, under To review, Places and rules.',
    colophon: [monthName(month), fleetNow() ? fleetLabel(fleetNow()) : allFleetsLabel(), `Cases open from ${longDay(d.start_day)}`] }, root);
}
function whyTable(d) {
  const rows = [...d.set_aside_by.map((x) => ({ what: 'Set aside', why: WEAK[x.why] || x.why, n: x.n })), ...d.refused_by.map((x) => ({ what: 'Not a paid trip', why: REFUSED_LABEL[x.why] || x.why, n: x.n }))];
  const t = tableFrom(rows, [{ label: 'Result', key: 'what' }, { label: 'Why', key: 'why' }, { label: 'Trips', key: 'n', num: true, render: (r) => fmt(r.n) }], { compact: true }); const w = el('div', 'mr-why'); w.append(t);
  if (d.set_aside_by.reduce((a, x) => a + x.n, 0) > d.journeys.set_aside) w.append(el('p', 'cap', 'A trip can be set aside for more than one reason, so these add up to more than the trips.'));
  return w;
}
const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
export function lookLines(L) {
  return [
    ...(L.cars || []).map((c) => `${entity('vehicle', c.plate, c.plate)} has ${esc(countOf(c.cases, 'case'))} with ${esc(countOf(c.drivers, 'different driver'))}. Check its seat sensor before asking anybody.`),
    ...(L.drivers || []).map((r) => `${r.driver ? entity('driver', r.driver_id ? personAddr(r.driver_id) : null, r.driver) : 'A driver not shown to your role'} has ${esc(countOf(r.trips, 'agreed trip'))}${r.per_100_hours == null ? '. His hours online are not known, so it cannot be set against how much he works' : `, in ${esc(fmt(r.hours))} hours online: ${esc(fmt(r.per_100_hours, 1))} for every 100 hours`}.`),
    ...(L.places || []).map((p) => `${esc(p.area)}, ${esc(DAYS[p.weekday - 1])} at ${esc(String(p.hour).padStart(2, '0'))}:00: agreed trips started here in ${esc(countOf(p.weeks, 'week'))}. This may be a regular customer.`)];
}
