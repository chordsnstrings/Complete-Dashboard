/* WHAT THE CAR FILE'S SCREENS SHARE: the forms that record something about a
   car, the words for where a line or a paper stands, and one car's statement.
   ─────────────────────────────────────────────────────────────────────────
   docs/MASTER-PLAN.md Stage 7. The car's own page (vehicle.js), Papers due
   (papersdue.js), Record › Car file (recordcar.js), Handovers (handover.js) and
   Profit per car (profitcar.js) all draw from here, so a lease reads the same on
   the car, on the form and on the list, and a line that is not whole says so in
   the same words everywhere.

   Every form is the cost book's: check first, read what it will do, then save
   (cost_ui.js checkLine). The fields are the garage's. */
import { el, esc, note, dayStr, dateStr, statement, countOf, fmt } from './ui.js';
import { canDo, NOT_SHOWN } from './access.js';
import { T } from './terms.js';
import { whoField, field, input, select, choice, digits, today, addDays, area } from './garage_ui.js';
import { sendCost, proofField, checkLine, checksList, reasonForm, personField, mustRead, aed, cap1, plainDays, whoName, heading, sums, monthName } from './cost_ui.js';

export const mayHold = () => canDo('cost.record');
/* The paper of a car is recorded by the garage's people AND by Safety: the server
   took it from Safety and no page offered them the button (2026-12-28). A
   handover and a new plate stay with the garage's people. */
export const mayPaper = () => canDo('garage.record') || canDo('finding.own');
/* The Dispatcher hands cars over too (the operator, 2026-12-30); a new plate
   stays with the garage's people. */
export const mayHandover = () => canDo('garage.record') || canDo('desk.record');
export const mayPlate = () => canDo('garage.record');
export const mayRule = () => canDo('cost.policy');
export const mayExcept = () => canDo('finding.own');
export const mayApproveCar = () => canDo('cost.approve');
export const PAPER = { registration: 'Registration', insurance: 'Insurance', rta_permit: 'RTA permit' };
/* A day as every page prints it, with its year when that is not this year. */
export const dayY = (d) => (!d ? '\u2014' : String(d).slice(0, 4) === today().slice(0, 4) ? dayStr(d) : dateStr(d));

/* ── where a paper stands, in words ────────────────────────────────────── */
export function dueWords(p, { short = false } = {}) {
  if (!p || p.state === 'none') return 'Not recorded';
  if (p.to == null) return `Expired (${p.by} gives no date)`;
  const d = p.days_left;
  if (p.state === 'expired' && d < 0) return `Expired ${countOf(-d, 'day')} ago${short ? '' : ` (${dayY(p.to)})`}`;
  if (p.state === 'expired') return `${p.by} marks it expired`;
  return `${d === 0 ? 'Due today' : `Due in ${countOf(d, 'day')}`}${short ? '' : ` (${dayY(p.to)})`}`;
}
/* Colour never alone: the word says it, the tone only repeats it. */
export const dueHtml = (p, o) => { const w = esc(dueWords(p, o)); return p?.state === 'expired' ? `<b style="color:var(--sem-neg)">${w}</b>` : p?.state === 'soon' ? `<b>${w}</b>` : `<span class="${p?.state === 'none' ? 'ent-off' : 'dim'}">${w}</span>`; };

/* ── one car's statement ───────────────────────────────────────────────────
   The lines are the server's (api/car_statement.js), in its order. A line with
   no figure prints its reason; one that is not whole says what is missing and
   never sits under a profit. */
const TOTALS = new Set(['net', 'gross_profit', 'profit']);
export function carStatement(st) {
  /* Operations and the Analyst read what a car brought in and not what it cost:
     the server sends them no line, and the whole page stopped here for every car
     (2026-12-28). The first line is said, and the rest by its true reason. */
  if (!st.lines) {
    const net = lineOf(st, 'net');
    return statement([net ? { kind: 'sub', label: T.NET_REVENUE, value: aed(net.value) } : { label: T.NET_REVENUE, na: 'No booking of this car carries money in these dates' },
      { label: 'Costs of this car', na: cap1(NOT_SHOWN) }, { kind: 'total', label: T.CAR_PROFIT, na: cap1(NOT_SHOWN) }]);
  }
  return statement(st.lines.map((l) => ({ kind: TOTALS.has(l.key) ? (l.key === 'profit' ? 'total' : 'sub') : 'line', label: l.label,
    ...(l.value == null ? { na: plainDays(cap1(l.absent_reason || 'Not known')) } : { value: aed(l.value), note: plainDays(l.state === 'incomplete' ? cap1(l.state_text) : l.note || '') }) })));
}
/* "charging", but "Salik" and "RTA permit": a name keeps its capital inside a sentence. */
export const low = (s) => (/^(Salik|RTA|VAT|Uber|Bolt|Yango)\b/.test(String(s)) ? String(s) : String(s).charAt(0).toLowerCase() + String(s).slice(1));
export const lineOf = (st, key) => (st?.lines || []).find((l) => l.key === key)
  || (key === 'net' && st && !st.lines && st.net_revenue != null ? { key, value: st.net_revenue, state: 'complete', note: '' } : null);

/* ── the forms ─────────────────────────────────────────────────────────── */
/* The plate is typed once: on a car's own page it is already known. */
function plateBox(f, o) {
  if (o.plate && !o.pick) return { value: o.plate };
  const i = input(f, 'Plate of the car', { key: 'plate', list: 'car-plates', value: o.plate || '' });
  const dl = el('datalist'); dl.id = 'car-plates'; dl.innerHTML = (o.cars || []).filter((c) => !c.left).map((c) => `<option value="${esc(c.plate)}">${esc(c.name || '')}</option>`).join(''); i.after(dl);
  return i;
}
const shell = (host, title) => { const f = el('div', 'depform g-form g-grid'); host.append(f); if (title) f.append(el('p', 'g-formhead g-wide', esc(title))); return f; };
const said = (box, o) => box.append(heading('What saving this will do'), mustRead(esc(plainDays(o.sentence)), 'c-says'), heading('Checked for you'), checksList(o.checks || []));

/** How the car is held, since when, and what it cost. */
export function holdingForm(host, o) {
  const f = shell(host, o.title); const p = plateBox(f, o);
  const held = choice(f, 'Ownership', o.held, { key: 'held_as', value: o.start?.held_as || null, onPick: () => sync() });
  const from = input(f, 'The day we got it', { type: 'date', max: today(), key: 'from_day', value: o.start?.from || '' });
  const owner = input(f, 'Whose name is on the registration card', { key: 'owner', value: o.start?.owner || '' });
  const price = input(f, 'Price without VAT (AED)', { mode: 'decimal', key: 'price', value: o.start?.price ?? '' });
  const years = input(f, 'Years we keep it', { mode: 'decimal', key: 'life_years', hint: 'Leave it empty to use the company rule.', value: o.start?.life_years ?? '' });
  const resale = input(f, 'What it will sell for then (AED)', { mode: 'decimal', key: 'resale', hint: 'Leave it empty to use the company rule.', value: o.start?.resale ?? '' });
  const pic = proofField(f, { need: true }); const more = input(f, 'Note', { key: 'note', wide: true }); whoField(f);
  const mine = () => ['owned', 'financed'].includes(held.value);
  function sync() { for (const i of [price, years, resale]) i.closest('.depfield').hidden = !mine(); }
  sync();
  checkLine(f, { check: 'See what it will do', save: (x) => (x.needs_second ? 'Save and send for approval' : 'Save it'), cancel: o.cancel,
    missing: () => [String(p.value).trim() ? null : 'Type the plate.', held.value ? null : 'Say how the car is held.', from.value ? null : 'Type the day we got it.'].filter(Boolean),
    ask: async (m) => { const x = await pic.send(); return x.error ? { ok: false, error: x.error } : sendCost('/api/cars/holding', { ...m, plate: p.value, held_as: held.value, from_day: from.value, owner: owner.value.trim(), ...(mine() ? { price: price.value.trim(), life_years: years.value.trim(), resale: resale.value.trim() } : {}), note: more.value.trim(), ...x }); },
    show: said, done: o.done });
  return f;
}

/** A lease or a loan, and every payment it asks for. */
export function contractForm(host, o) {
  const f = shell(host, o.title); const p = plateBox(f, o);
  const kind = choice(f, 'What it is', [{ code: 'lease', label: 'A lease' }, { code: 'loan', label: 'A loan' }], { key: 'kind', value: o.start?.kind || null, onPick: () => sync() });
  const sup = select(f, 'With which company', [{ code: '', label: 'Choose' }, ...o.suppliers.map((s) => ({ code: s.id, label: s.name })), { code: 'new', label: 'Add a new company' }], { key: 'supplier' });
  const fresh = input(f, 'Name of the new company', { key: 'supplier-name' });
  const number = input(f, 'Contract number', { key: 'number' }); const signed = input(f, 'Signed on', { type: 'date', key: 'signed_on' });
  const total = input(f, 'Contract total (AED)', { mode: 'decimal', key: 'total', hint: 'Everything that is paid, with what is paid at signing.' });
  const borrowed = input(f, 'Amount borrowed (AED)', { mode: 'decimal', key: 'borrowed' });
  const deposit = input(f, 'Paid at signing (AED)', { mode: 'decimal', key: 'deposit', hint: 'Leave it empty if nothing was.' });
  const first = input(f, 'First monthly payment due', { type: 'date', key: 'first_due' }); const count = input(f, 'How many monthly payments', { mode: 'numeric', key: 'count' });
  const monthly = input(f, 'Each monthly payment (AED)', { mode: 'decimal', key: 'monthly' }); const last = input(f, 'The last payment, if it is different (AED)', { mode: 'decimal', key: 'last_payment' });
  const pic = proofField(f, { label: 'Picture of the contract' }); whoField(f);
  function sync() { fresh.closest('.depfield').hidden = sup.value !== 'new'; borrowed.closest('.depfield').hidden = kind.value !== 'loan'; }
  sup.addEventListener('change', sync); sync();
  checkLine(f, { check: 'Add up the payments', save: 'Save the contract', cancel: o.cancel,
    missing: () => [String(p.value).trim() ? null : 'Type the plate.', kind.value ? null : 'Say whether it is a lease or a loan.', sup.value ? null : 'Choose the company.', digits(total.value) ? null : 'Type the contract total.', first.value ? null : 'Type the date of the first payment.', count.value.trim() ? null : 'Type how many payments there are.', digits(monthly.value) ? null : 'Type the monthly payment.'].filter(Boolean),
    ask: async (m) => { const x = await pic.send(); if (x.error) return { ok: false, error: x.error };
      return sendCost('/api/cars/contract', { ...m, plate: p.value, kind: kind.value, supplier_id: sup.value && sup.value !== 'new' ? sup.value : null, supplier: sup.value === 'new' ? { name: fresh.value.trim() } : null, number: number.value.trim(), signed_on: signed.value || null, total: total.value.trim(), borrowed: borrowed.value.trim(), deposit: deposit.value.trim(), first_due: first.value, count: count.value.trim(), monthly: monthly.value.trim(), last_payment: last.value.trim(), ...x }); },
    show: (box, x) => { said(box, x); const l = x.plan || []; box.append(sums([...l.slice(0, 3).map((i) => ({ label: `${i.n === 0 ? 'At signing' : `Payment ${i.n}`}, ${dayY(i.due)}`, value: aed(i.amount) })), ...(l.length > 4 ? [{ label: `${fmt(l.length - 4)} more like it`, value: '' }] : []), ...(l.length > 3 ? [{ label: `Payment ${l.at(-1).n}, ${dayY(l.at(-1).due)}`, value: aed(l.at(-1).amount) }] : []), { kind: 'total', label: 'The contract', value: aed(x.total) }])); },
    done: o.done });
  return f;
}

/** A paper and the last day it is valid. */
export function paperForm(host, o) {
  const f = shell(host, o.title); const p = plateBox(f, o);
  const kind = o.kind ? { value: o.kind } : select(f, 'Which paper', [{ code: '', label: 'Choose' }, ...Object.entries(PAPER).map(([code, label]) => ({ code, label })), { code: 'other', label: 'Another paper' }], { key: 'kind' });
  const which = input(f, 'What that paper is', { key: 'which' }); const to = input(f, 'Last day it is valid', { type: 'date', key: 'valid_to' }); const from = input(f, 'First day it is valid', { type: 'date', key: 'valid_from' });
  const number = input(f, 'Number on it', { key: 'number' }); const issuer = input(f, 'Who issued it', { key: 'issuer' }); const pic = proofField(f, { label: 'Picture of the paper', door: 'car' }); whoField(f);
  const sync = () => { which.closest('.depfield').hidden = kind.value !== 'other'; }; kind.addEventListener?.('change', sync); sync();
  checkLine(f, { check: 'See what it will do', save: 'Save the paper', cancel: o.cancel,
    missing: () => [String(p.value).trim() ? null : 'Type the plate.', kind.value ? null : 'Choose which paper it is.', to.value ? null : 'Type the last day it is valid.', pic.has() ? null : 'Add a picture of the paper, or say why there is none.'].filter(Boolean),
    ask: async (m) => { const x = await pic.send(); return x.error ? { ok: false, error: x.error } : sendCost('/api/cars/paper', { ...m, plate: p.value, kind: kind.value, note: kind.value === 'other' ? which.value.trim() : '', valid_to: to.value, valid_from: from.value || null, number: number.value.trim(), issuer: issuer.value.trim(), ...x }); },
    show: said, done: o.done });
  return f;
}

/** Why this may work all the same, and until which day. A car's paper, or a
    driver's licence when `person_id` is given. */
export function exceptionForm(host, o) {
  const f = shell(host, o.title); f.append(mustRead(`The ${o.person_id ? 'driver' : 'car'} leaves this list until that day, and the reason stays with your name. It lasts at most 90 days.`, 'dim g-wide'));
  const until = input(f, 'Set aside until', { type: 'date', min: today(), max: addDays(today(), 90), key: 'until_day' }); const why = input(f, 'Why this is all right for now', { key: 'why', wide: true }); whoField(f);
  checkLine(f, { check: 'See what it will do', save: 'Set it aside', cancel: o.cancel, missing: () => [until.value ? null : 'Type the last day.', why.value.trim().length < 3 ? 'Say why, in a few words.' : null].filter(Boolean),
    ask: (m) => sendCost('/api/cars/exception', { ...m, ...(o.person_id ? { person_id: o.person_id } : { plate: o.plate, kind: o.kind }), until_day: until.value, why: why.value.trim() }), show: (box, x) => box.append(mustRead(esc(plainDays(x.sentence)), 'c-says')), done: o.done });
  return f;
}

/** The car has a new plate, from a day: one car, one history. */
export function plateForm(host, o) {
  const f = shell(host, o.title); const p = plateBox(f, o); const now = input(f, 'The new plate', { key: 'new_plate' }); const from = input(f, 'First day on it', { type: 'date', max: today(), key: 'from_day' }); const why = input(f, 'Why it changed', { key: 'why' }); whoField(f);
  checkLine(f, { check: 'See what it will do', save: 'Save the new plate', cancel: o.cancel, missing: () => [String(p.value).trim() ? null : 'Type the plate it has now.', now.value.trim() ? null : 'Type the new plate.', from.value ? null : 'Type the first day on it.', why.value.trim().length < 3 ? 'Say why it changed.' : null].filter(Boolean),
    ask: (m) => sendCost('/api/cars/plate', { ...m, plate: p.value, new_plate: now.value.trim(), from_day: from.value, why: why.value.trim() }), show: (box, x) => { box.append(mustRead(esc(plainDays(x.sentence)), 'c-says')); if (x.checks?.length) box.append(checksList(x.checks)); }, done: o.done });
  return f;
}

/** The car left us: sold, given back or written off. With `was`, the row that is
    wrong: it is corrected by a new one, and stays on the list with the reason. */
export function endForm(host, o) {
  const was = o.was || null; const f = shell(host, o.title); const p = plateBox(f, was ? { ...o, pick: false } : o); const kind = choice(f, 'How it left', o.ends, { key: 'kind', value: was?.kind, onPick: () => sync() }); const on = input(f, 'The day it left', { type: 'date', max: today(), key: 'on_day', value: was?.on });
  const price = input(f, 'What it sold for, without VAT (AED)', { mode: 'decimal', key: 'price', value: was?.price }); const whom = input(f, 'Who has it now', { key: 'to_whom', value: was?.to_whom }); const why = input(f, 'What happened', { key: 'why', wide: true, value: was?.why }); const fix = was ? input(f, 'What was wrong', { key: 'fix_why', wide: true, hint: 'The first entry stays on Cars sold with this reason.' }) : null; const pic = proofField(f, { need: false, label: was?.kind === 'sold' ? 'A new picture of the sale paper, if there is one' : 'Picture of the sale paper' }); whoField(f);
  function sync() { const s = kind.value === 'sold'; price.closest('.depfield').hidden = !s; const l = whom.closest('.depfield')?.querySelector('.deplabel'); if (l) l.textContent = s ? 'Who bought it' : 'Who has it now'; } sync();
  checkLine(f, { check: 'See what it will do', save: 'Save it', cancel: o.cancel, missing: () => [String(p.value).trim() ? null : 'Type the plate.', kind.value ? null : 'Say how it left.', on.value ? null : 'Type the day it left.', kind.value === 'sold' && !digits(price.value) ? 'Type what it sold for.' : null, kind.value === 'sold' && !whom.value.trim() ? 'Type who bought it.' : null, kind.value !== 'sold' && kind.value && why.value.trim().length < 3 ? 'Say what happened, in a few words.' : null, was && fix.value.trim().length < 3 ? 'Say what was wrong.' : null, kind.value === 'sold' && was?.kind !== 'sold' && !pic.has() ? 'Add a picture of the sale paper, or say why there is none.' : null].filter(Boolean),
    ask: async (m) => { const x = await pic.send(); return x.error ? { ok: false, error: x.error } : sendCost('/api/cars/end', { ...m, plate: p.value, kind: kind.value, on_day: on.value, ...(kind.value === 'sold' ? { price: price.value.trim() } : {}), to_whom: whom.value.trim(), why: why.value.trim(), ...(was ? { corrects: was.id, fix_why: fix.value.trim() } : {}), ...x }); },
    show: (box, x) => { said(box, x); if (x.price != null && x.worth != null) box.append(sums([{ label: 'What it sold for', value: aed(x.price) }, { label: `Worth in our books on ${dayY(x.worth_day)}`, value: aed(x.worth) }, ...(x.costs ? [{ label: 'Bills for selling it, already recorded', value: aed(x.costs) }] : []), { kind: 'total', label: x.gain - x.costs < 0 ? 'Loss on the sale' : 'Gain on the sale', value: aed(Math.abs(x.gain - x.costs)), note: x.month ? `It counts in ${monthName(x.month)}.` : '' }])); }, done: o.done });
  return f;
}

/** One payment of a lease, into the cost book with the days it covers. The
    amount and the days are the contract's; the VAT is the bill's. */
export function payForm(host, o) {
  const i = o.payment; const f = shell(host, o.title);
  f.append(mustRead(`The contract says ${esc(aed(i.amount))} for ${esc(dayY(i.covers_from))} to ${esc(dayY(i.covers_to))}. It is recorded once, in the cost book, and spread over those days.`, 'g-wide'));
  const billed = input(f, 'Date of the bill', { type: 'date', max: today(), key: 'bill_date', value: i.due_on <= today() ? i.due_on : today() }); const inv = input(f, 'Invoice number', { key: 'invoice_number' });
  const net = input(f, 'Amount before VAT (AED)', { mode: 'decimal', key: 'net' }); const vat = input(f, 'VAT as printed on the bill (AED)', { mode: 'decimal', key: 'vat', hint: 'Type 0 if the bill shows none.' }); const pic = proofField(f); whoField(f);
  checkLine(f, { check: 'See what it will do', save: (x) => (x.needs_second ? 'Save and send for approval' : 'Record the payment'), cancel: o.cancel,
    missing: () => [billed.value ? null : 'Type the date of the bill.', digits(net.value) ? null : 'Type the amount before VAT.', digits(vat.value) == null ? 'Type the VAT on the bill, or 0.' : null, pic.has() ? null : 'Add a picture of the bill, or say why there is none.'].filter(Boolean),
    ask: async (m) => { const x = await pic.send(); return x.error ? { ok: false, error: x.error } : sendCost('/api/costs/entry', { ...m, category: 'car_lease', bill_date: billed.value, service_from: i.covers_from, service_to: i.covers_to, net: net.value.trim(), vat: vat.value.trim(), belongs_to: 'car', plate: o.plate, supplier_id: o.supplier_id, invoice_number: inv.value.trim(), description: `${i.n === 0 ? 'Paid at signing' : `Payment ${i.n}`} of the lease`, shares: [], ...x }); },
    show: (box, x) => { box.append(heading('What saving this will do'), sums([{ label: 'Total of the bill, with VAT', value: aed(x.gross), note: Math.abs(x.gross - i.amount) > 0.005 ? `The contract says ${aed(i.amount)}. The difference is shown on the car's page.` : 'The same as the contract.' }]), heading('Checked for you'), checksList(x.checks || [])); }, done: o.done });
  return f;
}

/** Take back a row, with the reason. Nothing is deleted. */
export function undoForm(host, o) {
  const R = reasonForm(host, { title: o.title, hint: 'It stays on the car\u2019s history with your name.', save: 'Take it back', done: o.done, cancel: o.cancel, send: (x) => sendCost('/api/cars/undo', { ...x, what: o.what, id: o.id }) }); whoField(R.who); return R.f;
}
/** The second person's answer to a car's price, or to a whole loaded list. */
export function approveCar(host, o) {
  const f = shell(host, o.title); whoField(f); const says = el('div', 'depverdict g-wide'); says.setAttribute('role', 'status'); const row = el('div', 'depactions'); const b = el('button', 'btn primary', 'Approve'); b.type = 'button'; const c = el('button', 'btn', 'Cancel'); c.type = 'button'; c.onclick = o.cancel; row.append(b, c); f.append(says, row);
  b.onclick = async () => { b.disabled = true; const { recorder } = await import('./garage_ui.js'); const out = await sendCost('/api/cars/approve', { ...o.body, by: recorder(), dry_run: false }); if (!f.isConnected) return; b.disabled = false; says.innerHTML = ''; if (!out.ok) { says.append(note(plainDays(out.error), 'err')); return; } await o.done(out); };
  return f;
}

/** A form opened under a row of a table, or closed when it is asked for again. */
export function openUnder(table, b, draw) {
  const tr = b.closest('tr'); const again = tr.nextElementSibling?.classList.contains('g-formrow') && tr.nextElementSibling.dataset.do === b.dataset.do;
  table.querySelectorAll('.g-formrow').forEach((x) => x.remove()); if (again) return;
  const fr = el('tr', 'g-formrow'); fr.dataset.do = b.dataset.do; const td = el('td'); td.colSpan = tr.children.length; fr.append(td); tr.after(fr);
  draw(td, () => fr.remove()); td.querySelector('button,input')?.focus({ preventScroll: true });
}
export { field, input, select, choice, area, digits, today, whoField, personField, sendCost, proofField, checkLine, checksList, mustRead, aed, cap1, plainDays, whoName, heading, sums, addDays };
