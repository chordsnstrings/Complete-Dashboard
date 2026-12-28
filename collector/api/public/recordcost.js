/* RECORD › COST OR SUPPLIER BILL — one cost at a time, with its proof.
   ─────────────────────────────────────────────────────────────────────────
   docs/MASTER-PLAN.md Stage 3; mockup new-record-cost, 2026-12-25. What did we
   spend, on which car or person, and who pays for it? The form, what saving it
   would do, and the list of what is already in for the month: what waits for a
   second person first, then everything else, with Undo on each.

   WHERE THIS LEAVES THE MOCKUP. The mockup records tyres here. Tyres, repairs,
   servicing and an insurance excess are recorded on the garage visit since
   2026-12-25, with the garage's own invoice, so this form sends a person there:
   typed in both places they would count twice. And the shares are amounts, not
   percentages, because a bill is split in dirhams and a third of AED 100 is
   not. */
import { el, esc, panel, note, loading, tableFrom, countOf, dayStr, verdict, glance, glanceBand, pageFoot, entity } from './ui.js';
import { href } from './data.js';
import { whoField, field, input, select, choice, digits, today } from './garage_ui.js';
import { read, recorder, asked, aed, monthName, lastDay, spanWords, sendCost, proofField, mustRead, whoName, plainDays, shortLabel, checkLine, checksList, heading, sums, reasonForm, personField, mayRecordCost, mayApprove, mayCharge } from './cost_ui.js';

const BELONGS = { car: 'A car', person: 'A driver', fleet: 'A fleet', office: 'The office' };
const BEARER = { company: 'The company', driver: 'The driver', insurer: 'An insurer', customer: 'A customer', warranty: 'A warranty' };
const GROUPS = [['office', 'Office'], ['vehicle', 'Cars'], ['stock', 'Spare parts'], ['employment', 'Drivers'], ['fees', 'Bank'], ['car_sales', 'Sale of a car']];
const STATE = { counts: 'counts', waiting: 'waits for a second person', 'turned down': 'turned down, in no total', undone: 'undone', 'undoes another': 'undoes another' };

function costForm(host, d, { start, done }) {
  const f = el('div', 'depform g-form g-grid'); host.append(f);
  const byCode = new Map(d.types.map((t) => [t.code, t]));
  const typeW = field(f, 'Type', { key: 'category', wide: true }); const type = el('select', 'depinput');
  type.innerHTML = '<option value="">Choose the type of cost</option>' + GROUPS.map(([line, name]) => `<optgroup label="${esc(name)}">${d.types.filter((t) => t.line === line && t.may_type).map((t) => `<option value="${esc(t.code)}">${esc(t.label)}</option>`).join('')}</optgroup>`).join('');
  typeW.bind(type); const typeNote = el('div', 'depnote'); type.after(typeNote);
  const billed = input(f, 'Date of the bill', { type: 'date', max: today(), key: 'bill_date', value: start.day || today() });
  const invoice = input(f, 'Invoice number', { key: 'invoice_number', placeholder: 'As printed' });
  const from = input(f, 'First day it is for', { type: 'date', key: 'service_from', hint: 'Leave empty when it is for the day of the bill.' });
  const to = input(f, 'Last day it is for', { type: 'date', key: 'service_to', hint: 'A cost for many days is spread over them.' });
  if (start.month) { from.value = start.month; to.value = start.last || ''; }

  /* A bill has a day it must be paid by. Left empty, the supplier's usual days
     answer, or Suppliers says that there is no due date (supplier_book.js). */
  const due = input(f, 'Pay it by', { type: 'date', key: 'due_on', hint: 'As printed on the bill. Leave it empty if it shows none.' });
  const supplier = select(f, 'Supplier', [{ code: '', label: 'No supplier' }, ...d.suppliers.map((s) => ({ code: s.id, label: s.name })), { code: 'new', label: 'Add a new supplier' }], { key: 'supplier' });
  const fresh = el('div', 'g-acc'); f.append(fresh);
  const sName = input(fresh, 'Name of the new supplier', { key: 'supplier-name' });
  const sKind = select(fresh, 'What it is', [{ code: '', label: 'Choose' }, ...d.supplier_kinds], { key: 'supplier-kind' });
  const sTrn = input(fresh, 'TRN, 15 digits', { mode: 'numeric', key: 'supplier-trn', hint: 'Leave it empty if the bill shows none.' });
  if (start.supplier && d.suppliers.some((s) => String(s.id) === String(start.supplier))) supplier.value = start.supplier;
  const showNew = () => { fresh.hidden = supplier.value !== 'new'; due.closest('.depfield').hidden = !supplier.value; }; supplier.addEventListener('change', showNew); showNew();

  const net = input(f, 'Amount before VAT (AED)', { mode: 'decimal', key: 'net' });
  const vat = input(f, 'VAT as printed on the bill (AED)', { mode: 'decimal', key: 'vat', hint: 'Type 0 if the bill shows none. It is never worked out for you.' });

  let to_ = null;
  const forBox = el('div', 'g-acc'); f.append(forBox);
  const forPick = choice(forBox, 'It is for', Object.entries(BELONGS).map(([code, label]) => ({ code, label })), { key: 'belongs_to', onPick: (v) => { to_ = v; sync(); } });
  const plate = input(forBox, 'Plate of the car', { key: 'plate', list: 'c-plates' }); const dl = el('datalist'); dl.id = 'c-plates'; dl.innerHTML = d.cars.map((c) => `<option value="${esc(c.plate)}">${esc([c.make, c.model].filter(Boolean).join(' '))}</option>`).join(''); forBox.append(dl);
  const fleet = select(forBox, 'Fleet', [{ code: '', label: 'Choose the fleet' }, ...d.fleets.map((x) => ({ code: x.id, label: x.name }))], { key: 'fleet_id' });
  const person = personField(forBox, 'Driver', { key: 'person_id' });

  const bearBox = el('div', 'g-acc'); f.append(bearBox);
  const bears = choice(bearBox, 'Who pays it', [{ code: 'company', label: 'The company, all of it' }, { code: 'split', label: 'Somebody pays a part' }], { value: 'company', key: 'bears', onPick: () => sync() });
  const parts = {};
  for (const k of ['company', 'driver', 'insurer', 'customer', 'warranty']) parts[k] = input(bearBox, `${BEARER[k]} pays (AED)`, { mode: 'decimal', key: `part-${k}` });
  const who = personField(bearBox, 'Which driver', { key: 'part-person' }); const whoSays = el('div', 'depnote'); who.after(whoSays);
  const whyHim = input(bearBox, 'Why the driver would pay', { key: 'part-why', hint: 'Nothing is taken from the driver until a second, named person decides it.' });

  const what = input(f, 'What it was for', { wide: true, key: 'description' });
  const pic = proofField(f); whoField(f);

  const hide = (n, h) => { n.closest('.depfield').hidden = h; };
  let hadFor = '';
  async function whoHad() {
    const t = byCode.get(type.value); const key = `${plate.value.trim()}|${billed.value}`;
    if (!t || t.driver_share === 'never' || to_ !== 'car' || bears.value !== 'split' || !plate.value.trim() || !billed.value || hadFor === key) return;
    hadFor = key; whoSays.textContent = 'Reading the bookings of that day';
    const h = await read(`/api/costs/who-had?${new URLSearchParams({ plate: plate.value.trim(), day: billed.value })}`).catch((e) => ({ why: e.message, drivers: [] }));
    if (!f.isConnected) return;
    whoSays.textContent = [h.why, ...(h.drivers || []).slice(0, 4).map((x) => `${x.name || 'A driver with no name'}: ${countOf(x.bookings, 'booking')}, ${x.first} to ${x.last}.`)].filter(Boolean).join(' ');
    if (h.suggestion != null && !who.value) { await who.fill(h.suggestion); }
  }
  function sync() {
    const t = byCode.get(type.value);
    typeNote.textContent = t ? [t.note, t.second_person === 'always' ? 'A second person always approves it.' : null, t.source_note].filter(Boolean).join(' ') : '';
    const may = t ? t.belongs_to : [];
    for (const b of forPick.box.children) b.hidden = !may.includes(b.dataset.code);
    if (t && !may.includes(to_)) { to_ = may[0]; forPick.pick(may[0]); return; }
    forBox.hidden = !t;
    hide(plate, to_ !== 'car'); hide(fleet, !['fleet', 'person'].includes(to_)); hide(person, to_ !== 'person');
    if (to_ === 'person' && person.options.length < 2) person.fill();
    hide(vat, Boolean(t && !t.has_vat)); net.closest('.depfield').querySelector('label').textContent = t && !t.has_vat ? 'Amount (AED)' : 'Amount before VAT (AED)';
    bearBox.hidden = !t; const split = bears.value === 'split'; const drv = split && t && t.driver_share !== 'never';
    for (const k of Object.keys(parts)) hide(parts[k], !split || (k === 'driver' && !drv));
    hide(who, !drv); hide(whyHim, !drv);
    if (drv && who.options.length < 2) who.fill();
    whoHad();
  }
  type.addEventListener('change', sync); plate.addEventListener('change', whoHad); billed.addEventListener('change', whoHad);
  if (start.type && byCode.get(start.type)?.may_type) type.value = start.type;
  if (start.fleet) fleet.value = start.fleet; if (start.plate) plate.value = start.plate;
  sync();

  const body = async (more) => {
    const t = byCode.get(type.value); const p = await pic.send(); if (p.error) return { error: p.error };
    const shares = bears.value === 'split' ? Object.entries(parts).filter(([k, i]) => i.value.trim() && !i.closest('.depfield').hidden).map(([bearer, i]) => ({ bearer, amount: i.value.trim(), ...(bearer === 'driver' ? { person_id: who.value, reason: whyHim.value.trim() } : {}) })) : [];
    return { ...more, category: type.value, bill_date: billed.value, service_from: from.value || null, service_to: to.value || null, net: net.value.trim(), vat: t.has_vat ? vat.value.trim() : '0', belongs_to: to_, plate: plate.value.trim(), fleet_id: fleet.value, person_id: person.value,
      supplier_id: supplier.value && supplier.value !== 'new' ? supplier.value : null, supplier: supplier.value === 'new' ? { name: sName.value.trim(), kind: sKind.value, trn: sTrn.value.trim() } : null,
      invoice_number: invoice.value.trim(), description: what.value.trim(), due_on: supplier.value ? due.value || null : null, overhead_id: start.overhead || null, shares, ...p };
  };
  checkLine(f, { check: 'See what it will do', save: (o) => (o.needs_second ? 'Save and send for approval' : 'Save the cost'),
    missing: () => { const t = byCode.get(type.value);
      return [t ? null : 'Choose the type of cost.', billed.value ? null : 'Type the date of the bill.', digits(net.value) ? null : 'Type the amount.', t?.has_vat && digits(vat.value) == null ? 'Type the VAT printed on the bill, or 0.' : null,
        what.value.trim().length < 3 ? 'Say what it was for.' : null, t?.needs_proof && !pic.has() ? 'Add a picture of the bill, or say why there is none.' : null].filter(Boolean); },
    ask: async (more) => { const b = await body(more); return b.error ? { ok: false, error: b.error } : sendCost('/api/costs/entry', b); },
    show: (box, o) => {
      box.append(heading('What saving this will do'), sums([
        { label: 'Total of the bill, with VAT', value: aed(o.gross), note: o.vat ? `${aed(o.net)} and ${aed(o.vat)} VAT` : '' },
        ...(o.shares.length > 1 ? o.shares.map((s) => ({ kind: 'of', label: s.bearer === 'driver' ? s.name : BEARER[s.bearer], value: aed(s.amount) })) : []),
        ...(o.effect.spread ? [{ kind: 'of', label: `Of it in ${monthName(o.effect.month)}`, value: aed(o.effect.added), note: 'The rest falls in the other months it covers.' }] : []),
        { label: `${o.label}, ${monthName(o.effect.month)}, before`, value: aed(o.effect.before) },
        { label: `${o.label}, ${monthName(o.effect.month)}, after`, value: aed(o.effect.after), kind: 'total', note: o.needs_second ? 'Once a second person approves it.' : '' }]),
      heading('Checked for you'), checksList(o.checks));
    },
    done });
  return f;
}

/* ── what is in, and what each row lets a person do ───────────────────── */
function rowWords(e) {
  const bits = [e.supplier, e.invoice_number ? `bill ${e.invoice_number}` : null, e.people ? countOf(e.people, 'person', 'people') : null].filter(Boolean).join(', ');
  return `<b>${esc(shortLabel(e.label))}</b><div class="dim" data-fx="keep">${esc([e.description, bits].filter(Boolean).join(' \u00b7 '))}</div>`;
}
const forWhom = (e) => (e.plate ? entity('vehicle', e.plate, e.plate) : esc(e.person_name || e.fleet_name || 'The office'));
function sharesHtml(e) {
  const other = (e.shares || []).filter((s) => s.bearer !== 'company');
  if (!other.length) return '';
  return `<div class="dim" data-fx="keep">${other.map((s) => esc(`${s.bearer === 'driver' ? s.name || 'the driver' : BEARER[s.bearer]}: ${aed(Math.abs(s.amount))}${s.bearer !== 'driver' ? '' : s.decision === 'charge' ? `, charged by ${whoName(s.decided_by)}` : s.decision === 'company' ? `, the company pays (${whoName(s.decided_by)})` : ', not decided'}`)).join('<br>')}</div>`;
}
export function openUnder(table, b, draw) {
  const tr = b.closest('tr'); const again = tr.nextElementSibling?.classList.contains('g-formrow') && tr.nextElementSibling.dataset.do === b.dataset.do;
  table.querySelectorAll('.g-formrow').forEach((x) => x.remove()); if (again) return;
  const fr = el('tr', 'g-formrow'); fr.dataset.do = b.dataset.do; const td = el('td'); td.colSpan = tr.children.length; fr.append(td); tr.after(fr);
  draw(td, () => fr.remove()); td.querySelector('button,input')?.focus({ preventScroll: true });
}
export function costTable(rows, redraw) {
  const acts = (e) => {
    const out = []; const b = (d, label, prime) => `<button type="button" class="btn g-act${prime ? ' primary' : ''}" data-do="${d}" data-id="${e.id}">${label}</button>`;
    if (e.state === 'waiting' && mayApprove()) out.push(b('approve', 'Approve', true), b('refuse', 'Turn down'));
    if (e.state === 'counts' && mayCharge()) for (const s of e.shares || []) if (s.bearer === 'driver' && !s.decision) out.push(b(`charge-${s.id}`, 'The driver pays'), b(`company-${s.id}`, 'The company pays'));
    if (e.state === 'counts' && mayRecordCost()) out.push(b('undo', 'Undo'));
    if (e.receipt_sha) out.push(`<a class="btn g-act" href="/api/ledger/receipt/${esc(e.receipt_sha)}" target="_blank" rel="noopener">Picture</a>`);
    return out.join('') || '<span class="g-none">nothing to do</span>';
  };
  const t = tableFrom(rows, [
    { label: 'Cost', key: 'label', render: (e) => rowWords(e) },
    { label: 'For', key: 'for', sortValue: (e) => e.plate || e.person_name || e.fleet_name || 'office', render: (e) => `${forWhom(e)}${sharesHtml(e)}` },
    { label: 'Date', key: 'bill_date', render: (e) => `<span class="g-nw">${esc(dayStr(e.bill_date))}</span><div class="dim" data-fx="keep">${esc(e.service_from !== e.service_to ? `for ${spanWords(e.service_from, e.service_to)}` : e.late_for ? `for ${monthName(e.late_for)}` : '')}</div>` },
    { label: 'With VAT', key: 'gross', num: true, render: (e) => esc(aed(e.gross)) },
    { label: 'Where it stands', key: 'state', render: (e) => `${e.state === 'waiting' ? '<b>Waits for a second person</b>' : esc(STATE[e.state] || e.state)}<div class="dim" data-fx="keep">${esc([`entered by ${whoName(e.entered_by)}, ${dayStr(e.entered_on)}`, e.approved_by ? `approved by ${whoName(e.approved_by)}` : null, e.refused_by ? `${whoName(e.refused_by)}: ${e.refused_why}` : null, e.reversal_why].filter(Boolean).join(' \u00b7 '))}</div>` },
    { label: 'Action', render: (e) => `<div class="g-acts">${acts(e)}</div>` },
  ], { cards: true, cardLead: 'label', sortable: true, sortId: 'costs' });
  t.addEventListener('click', (ev) => {
    const b = ev.target.closest('button[data-do]'); if (!b) return; const e = rows.find((x) => String(x.id) === b.dataset.id); const what = b.dataset.do; if (!e) return;
    openUnder(t, b, (host, cancel) => {
      const name = `${shortLabel(e.label)} of ${aed(Math.abs(e.gross))}`;
      if (what === 'approve') { approveForm(host, { title: `Approve ${name}, entered by ${whoName(e.entered_by)}`, body: { id: e.id }, done: redraw, cancel }); return; }
      const share = /^(charge|company)-(\d+)$/.exec(what); const s = share && e.shares.find((x) => String(x.id) === share[2]);
      const R = reasonForm(host, what === 'refuse' ? { title: `Turn down ${name}`, save: 'Turn it down', done: redraw, cancel, send: (x) => sendCost('/api/costs/approve', { ...x, id: e.id, answer: 'refuse' }) }
        : what === 'undo' ? { title: `Undo ${name}`, hint: 'A second line below zero is written. Both stay on the list.', save: 'Undo it', done: redraw, cancel, send: (x) => sendCost('/api/costs/reverse', { ...x, id: e.id }) }
          : share[1] === 'charge' ? { title: `${s.name} pays ${aed(s.amount)}`, hint: `One line is written on the driver\u2019s account. ${s.reason || ''}`, save: 'Charge the driver', done: redraw, cancel, send: (x) => sendCost('/api/costs/decide', { ...x, share_id: s.id, decision: 'charge' }) }
            : { title: `The company pays the ${aed(s.amount)}`, hint: 'Nothing is written on the driver\u2019s account.', save: 'The company pays', done: redraw, cancel, send: (x) => sendCost('/api/costs/decide', { ...x, share_id: s.id, decision: 'company' }) });
      whoField(R.who);
    });
  });
  return t;
}
/* Garage bills above the limit wait here with every other cost (api/garage_second.js). */
export function garageBills(rows, redraw) {
  const t = tableFrom(rows, [
    { label: 'Garage bill', key: 'garage', render: (g) => `<b>${esc(g.garage || (g.import_id ? 'Garage bills from a file' : 'Garage not named'))}</b><div class="dim" data-fx="keep">${esc([g.invoice_number ? `invoice ${g.invoice_number}` : null, g.file_name, g.bills > 1 ? countOf(g.bills, 'bill') : null, g.reason, g.who_pays && g.who_pays !== 'company' ? 'not paid by the company' : null].filter(Boolean).join(', ') || countOf(g.lines, 'work line'))}</div>` },
    { label: 'For', key: 'plate', render: (g) => (g.plate ? entity('vehicle', g.plate, g.plate) : esc(g.fleet_name || 'several cars')) },
    { label: 'Date', key: 'a', render: (g) => `<span class="g-nw">${esc(g.a === g.b || !g.b ? dayStr(g.a) : spanWords(g.a, g.b))}</span>` },
    { label: 'With VAT', key: 'gross', num: true, render: (g) => esc(aed(g.gross)) },
    { label: 'Where it stands', key: 'state', render: (g) => `<b>Waits for a second person</b><div class="dim" data-fx="keep">${esc(`entered by ${whoName(g.entered_by)}, ${dayStr(g.entered_on)}`)}</div>` },
    { label: 'Action', render: (g) => `<div class="g-acts">${mayApprove() ? `<button type="button" class="btn g-act primary" data-do="approve" data-id="${g.id}">Approve</button><button type="button" class="btn g-act" data-do="refuse" data-id="${g.id}">Turn down</button>` : ''}${g.visit_id ? `<a class="btn g-act" href="${href('garage-visit', g.visit_id)}">Open the visit</a>` : ''}</div>` },
  ], { cards: true, cardLead: 'garage' });
  t.addEventListener('click', (ev) => {
    const b = ev.target.closest('button[data-do]'); if (!b) return; const g = rows.find((x) => String(x.id) === b.dataset.id); if (!g) return; const name = `the garage bill of ${aed(g.gross)}${g.plate ? ` for ${g.plate}` : ''}`;
    openUnder(t, b, (host, cancel) => {
      if (b.dataset.do === 'approve') { approveForm(host, { title: `Approve ${name}, entered by ${whoName(g.entered_by)}`, body: { garage_second_id: g.id }, done: redraw, cancel }); return; }
      const R = reasonForm(host, { title: `Turn down ${name}`, hint: 'Its work lines stay on the visit, crossed out, with your reason.', save: 'Turn it down', done: redraw, cancel, send: (x) => sendCost('/api/costs/approve', { ...x, garage_second_id: g.id, answer: 'refuse' }) }); whoField(R.who);
    });
  });
  t.dataset.part = 'garage-bills'; return t;
}
/* Approving needs a name and nothing else. */
export const approveForm = (host, { title, body, done, cancel }) => nameForm(host, { title, save: 'Approve', done, cancel, send: (x) => sendCost('/api/costs/approve', { ...body, ...x, answer: 'approve' }) });
export function nameForm(host, { title, save, send, done, cancel }) {
  const f = el('div', 'depform g-form'); host.append(f); f.append(el('p', 'g-formhead', esc(title))); whoField(f);
  const says = el('div', 'depverdict'); says.setAttribute('role', 'status'); const row = el('div', 'depactions');
  const b = el('button', 'btn primary', esc(save)); b.type = 'button'; const c = el('button', 'btn', 'Cancel'); c.type = 'button'; c.onclick = cancel; row.append(b, c); f.append(says, row);
  b.onclick = async () => {
    says.innerHTML = ''; if (!recorder()) { says.append(note('Say who is recording this.', 'warn')); return; }
    b.disabled = true; const out = await send({ by: recorder(), dry_run: false }); if (!f.isConnected) return; b.disabled = false;
    if (!out.ok) { says.append(note(plainDays(out.error), 'err')); return; } await done(out);
  };
}

export async function renderRecordCost(root) {
  root.innerHTML = '';
  const { band, vHost, tilesHost } = glanceBand(root); loading(tilesHost);
  const A = asked(); const now = today(); const month = /^\d{4}-\d{2}-01$/.test(A.get('month') || '') ? A.get('month') : `${now.slice(0, 7)}-01`;
  let d; let book;
  try { [d, book] = await Promise.all([read('/api/costs/form'), read(`/api/costs/entries?month=${month}`)]); } catch (e) {
    if (e?.name === 'WithheldError') throw e;
    tilesHost.innerHTML = ''; band.append(note(`The cost book could not be read: ${e.message}`, 'err')); return;
  }
  if (!root.isConnected) return;
  const redraw = async (out) => { await renderRecordCost(root); if (out?.sentence) { const n = note(plainDays(out.sentence), 'ok'); n.dataset.fx = 'keep'; root.querySelector('.panel')?.before(n); n.scrollIntoView({ block: 'center' }); } };
  verdict(vHost, { claim: 'One cost at a time, with its proof. You see what will change before you save.' });
  const waits = book.entries.filter((e) => e.state === 'waiting'); const live = book.entries.filter((e) => ['counts', 'undone', 'undoes another'].includes(e.state)); const garage = book.garage || []; const waiting = waits.length + garage.length;
  tilesHost.innerHTML = ''; tilesHost.classList.add('g-two');
  const sum = live.reduce((a, e) => a + e.gross, 0);
  glance(tilesHost, [
    { key: 'c-in', label: `Bills in ${monthName(month)}`, value: live.filter((e) => e.state === 'counts').length, sub: live.length ? `${aed(sum)} with VAT, the whole of each bill` : 'nothing is recorded yet' },
    { key: 'c-wait', label: 'Waiting for a second person', value: waiting, sub: garage.length ? `${garage.length === waiting ? (waiting === 1 ? 'a garage bill' : 'all garage bills') : countOf(garage.length, 'garage bill')}, in no total until approved` : waits.length ? 'not in any total until approved' : 'nothing waits' },
    { key: 'c-decide', label: 'Costs a driver may have to pay', value: book.to_decide, sub: book.to_decide ? 'the company pays until then' : 'nothing to decide' },
    { key: 'c-limit', label: 'Approval needed above', value: d.settings.second_person_above ? aed(d.settings.second_person_above.value) : null, na: d.settings.second_person_above ? null : 'no limit is set', sub: d.settings.second_person_above ? `since ${dayStr(d.settings.second_person_above.since)}` : null },
  ]);
  if (mayRecordCost()) {
    const p = panel('The cost', 'Nothing is saved until you have seen what it will do.', 'record-cost'); root.append(p.panel);
    p.body.append(mustRead(`Repairs, servicing, tyres and an insurance excess go on the <a class="lnk" href="${href('garage')}">garage visit</a>. Driver pay and Salik go on <a class="lnk" href="${href('monthly-totals')}">Payroll and Salik totals</a>.`));
    const m1 = A.get('month') && A.get('type') ? month : null;
    costForm(p.body, d, { start: { type: A.get('type'), fleet: A.get('f'), plate: A.get('plate'), month: m1, last: m1 ? lastDay(month) : null, supplier: A.get('supplier'), overhead: A.get('line') }, done: redraw });
    if (A.get('line') && A.get('name')) p.body.prepend(note(`This is the bill for “${A.get('name')}”, ${monthName(month)}. Saving it answers that line.`));
  } else root.append(note('You can read the costs. Recording one needs another permission.'));
  const w = panel('Waiting for a second person', 'In no total until somebody else approves it.', 'cost-waiting'); root.append(w.panel);
  if (waits.length) w.body.append(costTable(waits, redraw)); if (garage.length) w.body.append(garageBills(garage, redraw)); if (!waiting) w.body.append(note('Nothing waits.', 'ok'));
  const l = panel(`Recorded in ${monthName(month)}`, null, 'cost-list'); root.append(l.panel);
  const pick = el('div', 'depform g-form'); const mi = input(pick, 'Month', { type: 'month', value: month.slice(0, 7), max: now.slice(0, 7), key: 'list-month' }); l.body.append(pick);
  mi.onchange = () => { if (mi.value) location.hash = href('record-cost', null, null, { month: `${mi.value}-01` }); };
  const rest = book.entries.filter((e) => e.state !== 'waiting');
  if (rest.length) l.body.append(costTable(rest, redraw)); else l.body.append(note(`No cost is recorded for ${monthName(month)}. That is not the same as nothing spent.`));
  if (book.truncated) l.body.append(note('Only the newest 500 are listed.', 'warn'));
  if (d.suppliers.length) {
    const s = panel('Suppliers', 'A new one is added with its first bill.', 'cost-suppliers'); root.append(s.panel); const kind = new Map(d.supplier_kinds.map((k) => [k.code, k.label]));
    const t = tableFrom(d.suppliers, [{ label: 'Supplier', key: 'name' }, { label: 'What it is', key: 'kind', render: (x) => esc(kind.get(x.kind) || x.kind) }, { label: 'TRN', key: 'trn', render: (x) => esc(x.trn || 'not given') },
      { label: 'Action', render: (x) => (mayRecordCost() ? `<button type="button" class="btn g-act" data-do="retire" data-id="${esc(x.id)}">Take off the list</button>` : '<span class="g-none">view only</span>') }], { cards: true, cardLead: 'name' });
    t.addEventListener('click', (ev) => { const b = ev.target.closest('button[data-do]'); if (!b) return; const x = d.suppliers.find((y) => String(y.id) === b.dataset.id);
      openUnder(t, b, (host, cancel) => nameForm(host, { title: `Take ${x.name} off the list? Its bills stay as they are.`, save: 'Take it off', done: redraw, cancel, send: (y) => sendCost('/api/costs/supplier/retire', { ...y, id: x.id }) })); });
    s.body.append(t);
  }
  pageFoot({ basis: 'Costs are typed by people, once. Charging and card fees are collected by the app, garage work is on the garage visit.',
    colophon: [monthName(month), countOf(rest.length, 'entry', 'entries'), waiting ? `${waiting} waiting for approval` : null, 'Dubai time'].filter(Boolean) }, root);
}
