/* RECORD › HOTEL INVOICE — put a month's rides of one hotel together.
   ─────────────────────────────────────────────────────────────────────────
   docs/MASTER-PLAN.md Stage 10; api/hotel_invoices.js. There was no mockup.

   WHY A PERSON TICKS. The hotel feed has sent no hotel name since July 2026.
   What it does send is where the guest was picked up and dropped, so the list
   can be cut to one place and ticked in one press; a booking that names another
   hotel is marked, and the check says so again. Nothing is guessed: a booking
   is on an invoice because a person put it there.

   What is set once is below the form: the hotels and what is printed about each,
   who the invoices are from, and the VAT a hotel ride carries. VAT has no
   starting value; until it is typed no draft gets a number. */
import { el, esc, panel, note, loading, tableFrom, countOf, dayStr, plural, verdict, pageFoot, pill } from './ui.js';
import { href } from './data.js';
import { canDo } from './access.js';
import { whoField, input, area, select, today } from './garage_ui.js';
import { read, asked, aed, sendCost, mustRead, whoName, checkLine, checksList, heading, sums, reasonForm, plainDays, mayRecordCost } from './cost_ui.js';
import { monthList, redrawer, acts, onAct, lnk, small, asMonth } from './company_ui.js';

const SHOWN = 60; const bookings = (n) => countOf(n, 'booking');
const place = (s) => String(s || '').trim();

/* The places most of the unpaid bookings start or end at. */
export function placesOf(rides) {
  const m = new Map(); for (const r of rides) for (const p of new Set([place(r.pickup), place(r.dropoff)].filter(Boolean))) m.set(p, (m.get(p) || 0) + 1);
  return [...m.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 40);
}

async function pickRides(host, a, month, done) {
  host.innerHTML = ''; loading(host); let d; try { d = await read(`/api/hotel-invoices/rides?account=${a.id}&month=${month}`); } catch (e) { host.innerHTML = ''; host.append(note(`The bookings could not be read: ${e.message}`, 'err')); return; }
  if (!host.isConnected) return; host.innerHTML = '';
  if (!d.over) { host.append(note(`${d.month_name} is not over yet. An invoice is for a whole month.`, 'warn')); return; }
  for (const b of d.before) host.append(mustRead(`${esc(a.name)} already has ${lnk('hotel-invoice', b.id, b.no || 'a draft')} for ${esc(d.month_name)}: ${esc(bookings(b.bookings))}, ${esc(aed(b.gross))}.`));
  const out = d.left_out; const why = [out.no_price ? `${bookings(out.no_price)} ${plural(out.no_price, 'has', 'have')} no price` : null, out.paid ? `${out.paid} ${plural(out.paid, 'is', 'are')} already paid` : null, out.on_invoice ? `${out.on_invoice} ${plural(out.on_invoice, 'is', 'are')} already on an invoice or a draft` : null].filter(Boolean);
  if (!d.rides.length) { host.append(note(`No unpaid booking of ${d.month_name} is free for an invoice.${why.length ? ` ${why.join(', ')}.` : ''}`)); return; }
  const on = new Set(d.rides.filter((r) => r.mine === true).map((r) => r.external_id)); let cut = ''; let all = false; const f = el('div', 'depform g-form'); host.append(f);
  const places = placesOf(d.rides); const at = select(f, 'Show the bookings of', [{ code: '', label: `Every place, ${bookings(d.rides.length)}` }, ...places.map(([p, n]) => ({ code: p, label: `${p} (${n})` }))], { key: 'place' }); at.closest('.depfield').before(mustRead(esc(`The hotel feed has sent no hotel name since July 2026. Choose the place the guests of ${a.name} are picked up at or taken to, then tick its bookings.`)));
  const box = el('div', 'g-wide'); f.append(box); const sum = el('p', 'depsentence'); sum.setAttribute('role', 'status'); sum.dataset.fx = 'keep';
  const seen = () => d.rides.filter((r) => !cut || place(r.pickup) === cut || place(r.dropoff) === cut); const picked = () => d.rides.filter((r) => on.has(r.external_id));
  const say = () => { const p = picked(); sum.innerHTML = p.length ? `<b>${esc(bookings(p.length))} ticked, ${esc(aed(p.reduce((x, r) => x + Math.round(r.price * 100), 0) / 100))}</b>` : 'No booking is ticked yet.'; };
  const draw = () => {
    box.innerHTML = ''; const rows = seen(); const show = all ? rows : rows.slice(0, SHOWN); const bar = el('div', 'depactions'); const b = (w, go) => { const x = el('button', 'btn', esc(w)); x.type = 'button'; x.onclick = () => { go(); f.dispatchEvent(new Event('change')); draw(); }; bar.append(x); };
    b(`Tick ${rows.length === d.rides.length ? 'all' : 'these'} ${rows.length}`, () => rows.forEach((r) => on.add(r.external_id))); b(`Untick ${rows.length === d.rides.length ? 'all' : 'these'}`, () => rows.forEach((r) => on.delete(r.external_id))); if (rows.length > show.length) b(`Show all ${rows.length}`, () => { all = true; }); box.append(bar);
    const t = tableFrom(show, [
      { label: 'On the invoice', key: 'on', render: (r) => `<label class="hi-tick"><input type="checkbox" data-ride="${esc(r.external_id)}"${on.has(r.external_id) ? ' checked' : ''}> <span>${esc(r.external_id)}</span></label>` }, { label: 'Day', key: 'day', render: (r) => `<span class="g-nw">${esc(dayStr(r.day))}</span>` },
      { label: 'From', key: 'pickup', render: (r) => esc(r.pickup || 'not sent by the feed') }, { label: 'To', key: 'dropoff', render: (r) => esc(r.dropoff || 'not sent by the feed') }, { label: 'Hotel named', key: 'hotel', render: (r) => (r.mine === false ? pill(`${r.hotel || r.hotel_id}`, 'warn') : r.mine ? pill('this hotel', 'good') : '<span class="g-none">none</span>') }, { label: 'Price', key: 'price', num: true, render: (r) => esc(aed(r.price)) },
    ], { cards: true, cardLead: 'on' });
    t.addEventListener('change', (e) => { const r = e.target.dataset?.ride; if (!r) return; if (e.target.checked) on.add(r); else on.delete(r); say(); }); box.append(t);
    if (rows.length > show.length) box.append(mustRead(`${show.length} of ${rows.length} are shown. The buttons above work on all ${rows.length}.`)); say();
  };
  at.addEventListener('change', () => { cut = at.value; all = false; draw(); }); draw(); f.append(sum); if (why.length) f.append(mustRead(`Not in this list: ${esc(why.join(', '))}.`)); const memo = input(f, 'Note', { key: 'note', placeholder: 'Optional. It is not printed.' }); whoField(f);
  checkLine(f, { check: 'Check the draft', save: 'Make the draft', asks: { ask_second: ['Yes, it is a second invoice for that month', { second_ok: true }] }, missing: () => (on.size ? [] : ['Tick the bookings of this hotel first.']),
    ask: (x) => sendCost('/api/hotel-invoices/draft', { ...x, account_id: a.id, month, rides: [...on], note: memo.value.trim() }), done,
    show: (b, o) => b.append(heading('What saving this will do'), sums([{ label: `${a.name}, ${d.month_name}`, value: aed(o.gross), note: bookings(o.bookings), kind: 'total' }]), heading('Checked for you'), checksList(o.checks), mustRead('It is a draft: it has no number, and what the hotel owes does not change. You give it its number on the next page.')) });
}

function hotelForm(host, d, a, { done, cancel, fleet = '' }) {
  const f = el('div', 'depform g-form g-grid'); host.append(f); const fl = a ? null : select(f, 'Whose hotel portal the rides come from', [{ code: '', label: 'Choose the fleet' }, ...d.fleets.map((x) => ({ code: x.id, label: x.name }))], { value: fleet, key: 'hotel-fleet' });
  const name = a ? null : input(f, 'Hotel, as you call it', { key: 'hotel-name' }); const legal = input(f, 'Its name on the invoice', { value: a?.legal_name || '', key: 'hotel-legal', hint: 'The company\u2019s legal name. Empty means the name above.' }); const trn = input(f, 'Its TRN', { value: a?.trn || '', mode: 'numeric', key: 'hotel-trn', hint: '15 digits. Empty if you do not have it.' });
  const days = input(f, 'Days it has to pay', { value: a?.days_to_pay ?? '', mode: 'numeric', key: 'hotel-days', hint: 'Counted from the date of the invoice.' }); const to = input(f, 'Who gets the invoice', { value: a?.send_to || '', key: 'hotel-to', hint: 'The department or the person. It is a note for you: the app sends nothing.' }); const adr = area(f, 'Its address', { value: a?.address || '', key: 'hotel-address' }); whoField(f);
  checkLine(f, { check: 'Check it', save: a ? 'Save the change' : 'Add the hotel', cancel, missing: () => (a ? [] : [fl.value ? null : 'Choose the fleet.', name.value.trim() ? null : 'Type the hotel\u2019s name.'].filter(Boolean)), done,
    ask: (x) => sendCost('/api/hotel-invoices/account', { ...x, id: a?.id, fleet_id: fl?.value, name: name?.value.trim(), legal_name: legal.value.trim(), trn: trn.value.trim(), days_to_pay: String(days.value).trim(), send_to: to.value.trim(), address: adr.value.trim() }), show: (b, o) => b.append(mustRead(esc(plainDays(o.sentence))), checksList(o.checks)) });
}
function sellerForm(host, d, fl, { done, cancel }) {
  const f = el('div', 'depform g-form g-grid'); host.append(f); const s = fl.seller || {}; f.append(el('p', 'g-formhead', esc(`Who the invoices of ${fl.name} are from`))); const name = input(f, 'Legal name of the company', { value: s.legal_name || '', key: 'seller-name', hint: 'As on its trade license.' }); const trn = input(f, 'Its TRN', { value: s.trn || '', mode: 'numeric', key: 'seller-trn', hint: '15 digits. An invoice with VAT must show it.' });
  const adr = area(f, 'Its address', { value: s.address || '', key: 'seller-address' }); const pay = area(f, 'How to pay, as printed', { value: s.pay_to || '', key: 'seller-pay', placeholder: 'Bank, account name and IBAN' }); const from = input(f, 'From which day', { type: 'date', value: today(), key: 'seller-from' }); whoField(f);
  checkLine(f, { check: 'Check it', save: 'Save it', cancel, done, missing: () => (name.value.trim() ? [] : ['Type the company\u2019s legal name.']), ask: (x) => sendCost('/api/hotel-invoices/setting', { ...x, what: 'seller', fleet_id: fl.id, legal_name: name.value.trim(), trn: trn.value.trim(), address: adr.value.trim(), pay_to: pay.value.trim(), effective_from: from.value }), show: (b, o) => b.append(mustRead(esc(plainDays(o.sentence)))) });
}
function vatForm(host, d, { done, cancel }) {
  const R = reasonForm(host, { title: 'The VAT inside the price of a hotel ride', label: 'Who decided it, or why there is none', hint: 'With 0% these words are printed on the invoice. Ask the tax adviser: carrying passengers inside the country can be exempt.', save: 'Save the rate', cancel, done, send: (x) => sendCost('/api/hotel-invoices/setting', { ...x, what: 'vat', pct: pct.value.trim(), effective_from: from.value }) });
  const pct = input(R.who, 'VAT, %', { mode: 'decimal', key: 'vat-pct', hint: 'Type 0 if a hotel ride carries none.' }); const from = input(R.who, 'For rides from', { type: 'date', value: `${today().slice(0, 4)}-01-01`, key: 'vat-from' }); whoField(R.who);
}

export async function renderMakeInvoice(root) {
  root.innerHTML = ''; const top = el('div'); root.append(top); loading(top); let d; try { d = await read('/api/hotel-invoices'); } catch (e) { if (e?.name === 'WithheldError') throw e; top.innerHTML = ''; top.append(note(`The hotels could not be read: ${e.message}`, 'err')); return; }
  if (!root.isConnected) return; top.innerHTML = ''; const redraw = redrawer(root, renderMakeInvoice); const A = asked(); const live = d.accounts.filter((a) => !a.ended); const may = mayRecordCost(); const set = canDo('cost.policy');
  verdict(top, { claim: d.split.none.amount ? `${aed(d.split.none.amount)} of what hotels owe is on no invoice yet.` : d.owed.no_fare ? `Every unpaid hotel booking with a price is on an invoice or a draft. ${bookings(d.owed.no_fare)} ${plural(d.owed.no_fare, 'has', 'have')} no price, and cannot be invoiced.` : d.owed.hotels ? 'Every unpaid hotel booking is on an invoice or a draft.' : 'No hotel owes the company anything today.', meta: bookings(d.split.none.bookings), sub: 'Choose the hotel and the month, tick its bookings, and check. Nothing is saved before that.' });
  const drafts = d.invoices.filter((i) => i.state === 'draft'); for (const i of drafts) top.append(mustRead(`${lnk('hotel-invoice', i.id, `The draft for ${i.account}`)}, ${esc(aed(i.gross))}, has no number yet.`));

  const p1 = panel('Make an invoice', null, 'make-invoice'); root.append(p1.panel);
  if (!may) p1.body.append(note('Your role reads invoices and does not make them.', 'warn'));
  else if (!live.length) p1.body.append(note('No hotel is on the list yet. Add the first one below: its rides can then be put on an invoice.'));
  else {
    const months = monthList({ back: 18 }).filter((m) => m.code < `${today().slice(0, 7)}-01`); const f = el('div', 'depform g-form g-grid'); p1.body.append(f); const fleet = A.get('fleet'); const first = live.find((a) => String(a.id) === A.get('hotel')) || (fleet ? live.filter((a) => a.fleet_id === fleet) : live).at(0);
    const who = select(f, 'Hotel', [{ code: '', label: 'Choose the hotel' }, ...live.map((a) => ({ code: a.id, label: d.fleets.length > 1 ? `${a.name} (${a.fleet_name})` : a.name }))], { value: A.get('hotel') && first ? first.id : live.length === 1 ? first?.id : '', key: 'hotel' }); const when = select(f, 'Month', months, { value: asMonth(A.get('month')) || months[0].code, key: 'invoice-month' });
    const list = el('div', 'g-under'); p1.body.append(list); const go = () => { list.innerHTML = ''; const a = live.find((x) => String(x.id) === who.value); if (a) pickRides(list, a, when.value, (out) => { location.hash = href('hotel-invoice', out.id); }); }; who.addEventListener('change', go); when.addEventListener('change', go); go();
  }

  const p2 = panel('Hotels that get invoices', 'What is printed about each. A change counts for the next invoice; the ones with a number keep what they say.', 'invoice-hotels'); root.append(p2.panel); const under = el('div', 'g-under');
  if (live.length) p2.body.append(onAct(tableFrom(live, [
    { label: 'Hotel', key: 'name', render: (a) => `<b>${esc(a.name)}</b>${small(esc(a.fleet_name))}` }, { label: 'On the invoice', key: 'legal_name', render: (a) => `${esc(a.legal_name || a.name)}${small(a.trn ? `TRN ${esc(a.trn)}` : 'no TRN')}` },
    { label: 'Address', key: 'address', render: (a) => (a.address ? esc(a.address) : '<span class="g-none">not typed</span>') }, { label: 'Days to pay', key: 'days_to_pay', num: true, render: (a) => (a.days_to_pay == null ? '<span class="g-none">not typed</span>' : esc(String(a.days_to_pay))) }, { label: 'Who gets it', key: 'send_to', render: (a) => (a.send_to ? esc(a.send_to) : '<span class="g-none">not typed</span>') },
    { label: 'Action', render: (a) => (may ? acts(a.id, [['change', 'Change'], ['end', 'Take it off the list']]) : '<span class="g-none">view only</span>') },
  ], { cards: true, cardLead: 'name' }), live, (a) => a.id, (what, a, host, cancel) => { if (what === 'change') hotelForm(host, d, a, { done: redraw, cancel }); else { const R = reasonForm(host, { title: `Take ${a.name} off the list`, hint: 'Its invoices stay.', save: 'Take it off', done: redraw, cancel, send: (x) => sendCost('/api/hotel-invoices/account', { ...x, id: a.id, end: true }) }); whoField(R.who); } }));
  if (may) { const b = el('button', `btn${live.length ? '' : ' primary'}`, 'Add a hotel'); b.type = 'button'; b.onclick = () => { under.innerHTML = ''; hotelForm(under, d, null, { done: redraw, cancel: () => { under.innerHTML = ''; }, fleet: d.fleets.length === 1 ? d.fleets[0].id : '' }); under.querySelector('select,input')?.focus({ preventScroll: true }); }; const row = el('div', 'depactions'); row.append(b); p2.body.append(row, under); }

  const p3 = panel('Set once: who the invoices are from, and VAT', 'Each has a first day. A rate or a name typed later changes no invoice that has a number.', 'invoice-setup'); root.append(p3.panel); const u3 = el('div', 'g-under'); const r3 = el('div', 'depactions');
  const opener = (label, first, draw) => { if (!set) return; const b = el('button', `btn${first ? ' primary' : ''}`, esc(label)); b.type = 'button'; b.onclick = () => { u3.innerHTML = ''; draw(u3, { done: redraw, cancel: () => { u3.innerHTML = ''; } }); u3.querySelector('input')?.focus({ preventScroll: true }); }; r3.append(b); };
  const ul = el('ul', 'c-checks'); ul.innerHTML = [...d.fleets.map((x) => (x.seller ? `<li class="ok" data-fx="keep">${esc(x.name)}: from ${esc(x.seller.legal_name)}, ${x.seller.trn ? `TRN ${esc(x.seller.trn)}` : 'with no TRN'}, since ${esc(dayStr(x.seller.since))} (${esc(whoName(x.seller.set_by))})</li>` : `<li class="look" data-fx="keep"><b>Look: </b>nobody has typed who the invoices of ${esc(x.name)} are from</li>`)),
    d.vat ? `<li class="ok" data-fx="keep">${d.vat.pct ? `${esc(String(d.vat.pct))}% VAT is inside the price of a hotel ride` : 'A hotel ride carries no VAT'}, for rides from ${esc(dayStr(d.vat.since))}: ${esc(d.vat.why)} (${esc(whoName(d.vat.set_by))})</li>` : '<li class="look" data-fx="keep"><b>Look: </b>nobody has said if a hotel ride carries VAT. Until then no invoice gets a number</li>'].join(''); p3.body.append(ul);
  for (const x of d.fleets) opener(`${x.seller ? 'Change' : 'Type'} who ${x.name} invoices as`, !x.seller, (h, o) => sellerForm(h, d, x, o)); opener(d.vat ? 'Change the VAT' : 'Set the VAT', !d.vat, (h, o) => vatForm(h, d, o));
  if (set) p3.body.append(r3, u3); else p3.body.append(note('Only the owner sets these two.'));
  pageFoot({ basis: `${d.notes.not_sent} ${d.notes.not_covered}`, colophon: ['A booking is on one invoice only', 'Dubai time'] }, root);
}
