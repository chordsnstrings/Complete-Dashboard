/* RECORDS AND SET-UP › SUPPLIERS — what we owe, to whom, and what is late.
   ─────────────────────────────────────────────────────────────────────────
   docs/MASTER-PLAN.md Stage 9; mockup new-suppliers. A bill is typed once, on
   Cost or supplier bill or on a garage visit, and is read here; a payment is
   recorded here against the bills it pays (api/supplier_book.js). The cost
   counts in the month of the work, whatever day it is paid, so nothing on this
   page changes a profit.

   #suppliers/s3 is one supplier's account: their bills and our payments in order,
   with what we owe after each line.

   WHAT IS EXPECTED EVERY MONTH is on this page too: rent, licences, software,
   the office staff as one total without names (api/overheads.js). A line there
   is a question and not a cost: it is asked on What is missing until its bill
   is in.

   WHERE THIS LEAVES THE MOCKUP. "Prepare a payment" there sends an instruction
   to a bank; nothing here sends anything, so a payment is recorded once the
   money has left. "Load a supplier's statement" there is a file; what is
   checked against is one figure and its date, so those two are typed. The rule
   about changed bank details has nothing to guard: no supplier's bank details
   are kept. */
import { el, esc, panel, note, loading, tableFrom, countOf, dayStr, plural, verdict, glance, glanceBand, pageFoot, entity, pill } from './ui.js';
import { href } from './data.js';
import { whoField, input, select, choice, digits, today } from './garage_ui.js';
import { read, asked, aed, monthName, sendCost, proofField, mustRead, whoName, checkLine, checksList, heading, sums, reasonForm, spanWords, mayRecordCost, mayApprove, plainDays, cap1 } from './cost_ui.js';
import { nameForm, monthPick, monthList, redrawer, acts, onAct, lnk, linkBtn, small, asMonth } from './company_ui.js';

const OVER_STATE = { in: ['in', 'good'], waiting: ['waits for a second person', 'warn'], set_aside: ['does not apply', null], missing: ['not in', 'warn'] };
const PAY_STATE = { paid: 'paid', waiting: 'waits for a second person', refused: 'turned down, paid nothing', undone: 'undone, paid nothing' };
const dayN = (n) => countOf(n, 'day');

/* A bill that waits for a second person is in no balance, so "nothing is owed"
   alone would hide it. */
const waitLine = (bills, amount) => (bills ? ` ${countOf(bills, 'bill')} of ${aed(amount)} ${plural(bills, 'waits', 'wait')} for a second person and ${plural(bills, 'is', 'are')} not in that.` : '');
/** The page's first sentence. */
export function oweLine(d) {
  if (!d.payees.length) return 'No supplier bill is recorded yet.';
  if (!d.left) return `${d.ahead ? `Every bill that counts is paid, and ${aed(d.ahead)} is paid ahead.` : d.waiting.bills ? 'Every supplier bill that counts is paid.' : 'Every supplier bill recorded here is paid.'}${waitLine(d.waiting.bills, d.waiting.amount)}`;
  return `The company owes suppliers ${aed(d.left)}. ${d.late.bills ? `${aed(d.late.amount)} of it is late.` : 'None of it is late.'}`;
}
const billWords = (b) => (b.key[0] === 'g' ? `Garage bill ${b.number || 'with no number'}` : b.number ? `Bill ${b.number}` : 'Bill with no number');
function stateHtml(b) {
  const part = b.part_paid ? small(`${esc(aed(b.paid))} of ${esc(aed(b.amount))} is paid`) : b.paying ? small(`${esc(aed(b.paying))} waits for a second person`) : '';
  if (b.state === 'late') return `${pill(`${dayN(b.late_days)} late`, 'warn')}${part}`;
  if (b.state === 'due') return `${esc(b.due_in === 0 ? 'due today' : `due in ${dayN(b.due_in)}`)}${part}`;
  if (b.state === 'no_date') return `<span class="g-none">no due date</span>${part}`;
  if (b.state === 'waiting') return `<b>Waits for a second person</b>${small('it cannot be paid before that')}`;
  return `<span class="g-none">no amount on the garage visit yet</span>`;
}

/* ── recording a payment ──────────────────────────────────────────────── */
function payForm(host, d, { payee = '', bill = null, done, cancel = null }) {
  const f = el('div', 'depform g-form g-grid'); host.append(f);
  const who = select(f, 'Supplier', [{ code: '', label: 'Choose the supplier' }, ...d.suppliers.map((s) => ({ code: s.payee, label: s.name }))], { value: payee, key: 'payee' });
  const on = input(f, 'Day the money left', { type: 'date', value: today(), max: today(), key: 'paid_on' });
  const box = el('div', 'g-wide'); f.append(box); let parts = [];
  const amount = input(f, 'Amount paid (AED)', { mode: 'decimal', key: 'amount', hint: 'It fills itself from the bills. Type more only when some of it is paid ahead.' });
  const way = choice(f, 'How it was paid', d.ways, { value: 'bank', key: 'way' });
  const ref = input(f, 'Reference', { key: 'reference', placeholder: 'As the bank prints it', hint: 'It helps to find the payment on the bank statement.' });
  const pic = proofField(f, { need: false }); whoField(f); let typed = false; amount.addEventListener('input', () => { typed = true; });
  const total = () => { if (!typed) { const t = parts.reduce((a, p) => a + (digits(p.i.value) || 0), 0); amount.value = t ? t.toFixed(2) : ''; } };
  const draw = () => {
    box.innerHTML = ''; parts = []; typed = false; if (!who.value) { total(); return; }
    const open = d.bills.filter((b) => b.payee === who.value && b.left - b.paying > 0);
    box.append(heading('What it pays'));
    if (!open.length) { box.append(el('p', 'depnote', 'No bill of this supplier is open. Record the bill first, or type an amount that is paid ahead.')); total(); return; }
    const g = el('div', 'g-grid'); box.append(g);
    for (const b of open) { const left = Math.round((b.left - b.paying) * 100) / 100; const i = input(g, `${billWords(b)}, ${aed(left)} left (AED)`, { mode: 'decimal', value: bill && b.key !== bill ? '' : left.toFixed(2), key: `part-${b.key}`, hint: `${b.what} of ${dayStr(b.bill_date)}. Empty means none of it.` }); i.addEventListener('input', total); parts.push({ b, i }); }
    total();
  };
  who.addEventListener('change', draw); draw();
  checkLine(f, { check: 'See what it will do', save: (o) => (o.needs_second ? 'Save and send for approval' : 'Save the payment'), cancel,
    asks: { ask_duplicate: ['Yes, it is a second payment', { allow_duplicate: true }], ask_ahead: ['Yes, the rest is paid ahead', { ahead_ok: true }] },
    missing: () => [who.value ? null : 'Choose the supplier.', on.value ? null : 'Type the day the money left.', digits(amount.value) ? null : 'Type the amount paid.', way.value ? null : 'Say how it was paid.', parts.some((p) => p.i.value.trim() && digits(p.i.value) == null) ? 'One of the parts is not an amount.' : null].filter(Boolean),
    ask: async (more) => { const p = await pic.send(); if (p.error) return { ok: false, error: p.error };
      return sendCost('/api/costs/payment', { ...more, payee: who.value, paid_on: on.value, amount: amount.value.trim(), way: way.value, reference: ref.value.trim(), receipt_sha: p.receipt_sha, note: p.no_proof_why, parts: parts.filter((x) => digits(x.i.value)).map((x) => ({ bill: x.b.key, amount: x.i.value.trim() })) }); },
    show: (b, o) => b.append(heading('What saving this will do'), sums([{ label: `Owed to ${o.supplier} now`, value: aed(o.effect.before) }, { label: 'This payment', value: aed(-o.amount) }, { label: `Owed to ${o.supplier} after it`, value: aed(o.effect.after), kind: 'total', note: o.needs_second ? 'Once a second person approves it.' : '' }]), mustRead('No cost changes: the bills are already in the month of the work.'), heading('Checked for you'), checksList(o.checks)),
    done });
}
function dueForm(host, b, { done, cancel }) {
  let day; const R = reasonForm(host, { title: `When must ${billWords(b).replace(/^B|^G/, (x) => x.toLowerCase())} from ${b.supplier} be paid?`, label: b.due_from === 'bill' ? 'Why the day moves' : 'Note', hint: b.due_from === 'bill' ? null : 'Where the day comes from: "on the bill", "agreed by telephone".', save: 'Save the day', done, cancel, send: (x) => sendCost('/api/costs/bill/due', { ...x, bill: b.key, due_on: day.value }) });
  day = input(R.who, 'Pay it by', { type: 'date', min: b.bill_date, value: b.due_on || '', key: 'due_on' }); whoField(R.who);
}
function billsTable(rows, d, redraw, { supplier = true } = {}) {
  const t = tableFrom(rows, [
    supplier ? { label: 'Supplier', key: 'supplier', render: (b) => `<b>${lnk('suppliers', b.payee, b.supplier)}</b>` } : null,
    { label: 'Bill', key: 'number', render: (b) => `${b.visit_id ? lnk('garage-visit', b.visit_id, billWords(b)) : esc(billWords(b))}${small(esc(dayStr(b.bill_date)))}` },
    { label: 'For', key: 'what', render: (b) => `${esc(b.what)}${b.plate ? small(entity('vehicle', b.plate, b.plate)) : ''}` },
    { label: 'Amount', key: 'amount', num: true, render: (b) => esc(aed(b.amount)) },
    { label: 'Left to pay', key: 'left', num: true, render: (b) => (b.left == null ? '<span class="g-none">not yet</span>' : `<b>${esc(aed(b.left))}</b>`) },
    { label: 'Due', key: 'due_on', render: (b) => (b.due_on ? `<span class="g-nw">${esc(dayStr(b.due_on))}</span>${b.due_from === 'terms' ? small('by the usual days') : ''}` : '<span class="g-none">not known</span>') },
    { label: 'State', key: 'state', render: stateHtml },
    { label: 'Action', render: (b) => (mayRecordCost() ? acts(b.key, [b.left - b.paying > 0 ? ['pay', 'Record a payment', b.state === 'late'] : null, b.left > 0 ? ['due', b.due_on ? 'Move the day' : 'Set the day'] : null], b.state === 'waiting' ? 'approve it first' : 'nothing to do') : '<span class="g-none">view only</span>') },
  ].filter(Boolean), { cards: true, cardLead: supplier ? 'supplier' : 'number', sortable: true, sortId: 'bills', foot: { left: aed(rows.reduce((a, b) => a + (b.left || 0), 0)) } });
  return onAct(t, rows, (b) => b.key, (what, b, host, cancel) => (what === 'pay' ? payForm(host, d, { payee: b.payee, bill: b.key, done: redraw, cancel }) : dueForm(host, b, { done: redraw, cancel })));
}
function paymentsTable(rows, redraw, { supplier = true } = {}) {
  const t = tableFrom(rows, [
    { label: 'Day', key: 'paid_on', render: (p) => `<b class="g-nw">${esc(dayStr(p.paid_on))}</b>${small(esc(p.way_label))}` },
    supplier ? { label: 'Supplier', key: 'supplier', render: (p) => lnk('suppliers', p.payee, p.supplier) } : null,
    { label: 'For', key: 'parts', render: (p) => `${p.parts.length ? p.parts.map((x) => esc(`${x.number || 'a bill'}: ${aed(x.amount)}`)).join('<br>') : 'paid ahead'}${p.reference ? small(`reference ${esc(p.reference)}`) : ''}` },
    { label: 'Amount', key: 'amount', num: true, render: (p) => esc(aed(p.amount)) },
    { label: 'Where it stands', key: 'state', render: (p) => `${p.state === 'waiting' ? '<b>Waits for a second person</b>' : esc(PAY_STATE[p.state])}${small(esc([`entered by ${whoName(p.entered_by)}`, p.approved_by ? `approved by ${whoName(p.approved_by)}` : null, p.refused_by ? `${whoName(p.refused_by)}: ${p.refused_why}` : null, p.undone_by ? `${whoName(p.undone_by)}: ${p.undone_why}` : null, p.bank ? `the bank shows it on ${dayStr(p.bank.on)}` : null].filter(Boolean).join(' \u00b7 ')))}` },
    { label: 'Action', render: (p) => acts(p.id, [p.state === 'waiting' && mayApprove() ? ['approve', 'Approve', true] : null, p.state === 'waiting' && mayApprove() ? ['refuse', 'Turn down'] : null, ['paid', 'waiting'].includes(p.state) && mayRecordCost() ? ['undo', 'Undo'] : null]) },
  ].filter(Boolean), { cards: true, cardLead: 'paid_on', sortable: true, sortId: 'payments', foot: { amount: aed(rows.filter((p) => p.state === 'paid').reduce((a, p) => a + p.amount, 0)), state: rows.some((p) => p.state !== 'paid') ? 'only what is paid' : '' } });
  return onAct(t, rows, (p) => p.id, (what, p, host, cancel) => {
    const name = `${aed(p.amount)} to ${p.supplier}`; const go = { done: redraw, cancel };
    if (what === 'approve') { nameForm(host, { title: `Approve ${name}, entered by ${whoName(p.entered_by)}`, save: 'Approve', ...go, send: (x) => sendCost('/api/costs/payment/approve', { ...x, id: p.id, answer: 'approve' }) }); return; }
    const R = reasonForm(host, what === 'refuse' ? { title: `Turn down ${name}`, save: 'Turn it down', ...go, send: (x) => sendCost('/api/costs/payment/approve', { ...x, id: p.id, answer: 'refuse' }) }
      : { title: `Undo the payment of ${name}`, hint: 'Its bills are open again. The payment stays on the list with your reason.', save: 'Undo it', ...go, send: (x) => sendCost('/api/costs/payment/undo', { ...x, id: p.id }) }); whoField(R.who);
  });
}

/* ── what is expected every month ─────────────────────────────────────── */
function lineForm(host, o, d, { done, cancel }) {
  const f = el('div', 'depform g-form g-grid'); host.append(f);
  const type = select(f, 'Type', [{ code: '', label: 'Choose the type' }, ...o.types.map((t) => ({ code: t.code, label: t.label }))], { key: 'line-type' }); const says = el('div', 'depnote'); type.after(says); type.addEventListener('change', () => { says.textContent = o.types.find((t) => t.code === type.value)?.note || ''; });
  const name = input(f, 'Name', { key: 'line-name', placeholder: 'Office rent, first floor' });
  const sup = select(f, 'Supplier', [{ code: '', label: 'No supplier' }, ...d.suppliers.filter((s) => s.payee[0] === 's').map((s) => ({ code: s.payee.slice(1), label: s.name }))], { key: 'line-supplier', hint: 'A bill from this supplier then answers the line by itself.' });
  const amount = input(f, 'About how much a month, with VAT (AED)', { mode: 'decimal', key: 'line-amount', hint: 'Leave it empty if it changes. It is never counted as a cost.' });
  const from = input(f, 'First month', { type: 'month', value: o.month.slice(0, 7), key: 'line-from' }); const to = input(f, 'Last month, if it ends', { type: 'month', value: '', key: 'line-to' }); whoField(f);
  checkLine(f, { check: 'Check it', save: 'Add the line', cancel, missing: () => [type.value ? null : 'Choose the type.', name.value.trim() ? null : 'Give it a name.', from.value ? null : 'Choose the first month.'].filter(Boolean),
    ask: (x) => sendCost('/api/costs/overhead', { ...x, category: type.value, label: name.value.trim(), supplier_id: sup.value || null, amount: amount.value.trim() || null, starts_on: `${from.value}-01`, ends_on: to.value ? `${to.value}-01` : null }),
    show: (b, x) => { const p = el('p', 'depsentence', esc(plainDays(x.sentence))); p.dataset.fx = 'keep'; b.append(p); }, done });
}
/* A bill that was typed before the line was, or from a supplier the line does
   not name, does not answer it by itself. */
async function tieForm(host, l, o, { done, cancel }) {
  loading(host); let d; try { d = await read(`/api/costs/entries?month=${o.month}`); } catch (e) { host.innerHTML = ''; host.append(note(e.message, 'err')); return; } if (!host.isConnected) return; host.innerHTML = '';
  const got = d.entries.filter((e) => e.category === l.category && ['counts', 'waiting'].includes(e.state)); if (!got.length) { host.append(note(`No bill of the type “${l.type}” is recorded for ${o.month_name}. Record it.`)); return; }
  const f = el('div', 'depform g-form'); host.append(f); const s = select(f, `Which one is ${l.label}?`, got.map((e) => ({ code: e.id, label: `${aed(e.gross)}, ${e.supplier || e.description || 'no supplier'}, ${dayStr(e.bill_date)}` })), { value: got[0].id, key: 'tie-entry' });
  nameForm(f, { title: 'The cost itself does not change.', save: 'It is this one', done, cancel, send: (x) => sendCost('/api/costs/overhead/bill', { ...x, id: l.id, entry_id: Number(s.value) }) });
}
function overheadPanel(root, o, d, redraw) {
  const p = panel('What is expected every month', 'Rent, licenses, software, the office staff as one total. Each is asked for until it is in.', 'overheads'); root.append(p.panel);
  monthPick(p.body, monthList({ ahead: 1 }), o.month, (m) => href('suppliers', null, null, { month: m }));
  if (!o.lines.length) p.body.append(note(`No monthly line is written down for ${o.month_name}. Until one is, What is missing asks only for the rent, the staff and the telephone.`));
  else {
    const seen = o.lines.filter((l) => l.expected != null);
    const t = tableFrom(o.lines, [
      { label: 'Expected', key: 'label', render: (l) => `<b>${esc(l.label)}</b>${small(esc([l.type, l.supplier].filter(Boolean).join(' \u00b7 ')))}` },
      { label: 'About', key: 'expected', num: true, render: (l) => (l.expected == null ? '<span class="g-none">not typed</span>' : esc(aed(l.expected))) },
      { label: o.month_name, key: 'state', render: (l) => `${pill(OVER_STATE[l.state][0], OVER_STATE[l.state][1])}${small(esc(l.state === 'set_aside' ? `${whoName(l.skip_by)}: ${l.skip_why}` : l.entry_id ? [l.invoice_number ? `bill ${l.invoice_number}` : null, `for ${spanWords(l.covers_from, l.covers_to)}`].filter(Boolean).join(', ') : ''))}` },
      { label: 'Its bill', key: 'billed', num: true, render: (l) => (l.billed == null ? '<span class="g-none">none</span>' : `${esc(aed(l.billed))}${l.difference ? small(esc(`${aed(Math.abs(l.difference))} ${l.difference > 0 ? 'more' : 'less'} than expected`)) : ''}`) },
      { label: 'Runs', key: 'starts_on', render: (l) => esc(`from ${monthName(l.starts_on)}${l.ends_on ? ` to ${monthName(l.ends_on)}` : ''}`) },
      { label: 'Action', render: (l) => (!mayRecordCost() || o.closed ? `<span class="g-none">${o.closed ? 'the month is closed' : 'view only'}</span>` : acts(l.id, [l.state === 'missing' ? ['tie', 'It is already in'] : null, l.tied ? ['untie', 'Not this bill'] : null, l.state === 'missing' ? ['skip', 'Set aside'] : null, l.state === 'set_aside' ? ['back', 'Put it back'] : null, l.ends_on ? null : ['end', 'It ends']], 'nothing to do', l.state === 'missing' ? linkBtn(href('record-cost', null, null, { type: l.category, month: o.month, line: l.id, name: l.label, supplier: l.supplier_id }), 'Record it', true) : '')) },
    ], { cards: true, cardLead: 'label', foot: seen.length ? { expected: aed(seen.reduce((a, l) => a + l.expected, 0)), billed: `${o.in} of ${o.expected} in` } : null });
    onAct(t, o.lines, (l) => l.id, (what, l, host, cancel) => {
      if (what === 'tie') { tieForm(host, l, o, { done: redraw, cancel }); return; }
      if (what === 'untie') { const R = reasonForm(host, { title: `This bill is not for ${l.label}`, hint: 'The cost stays as it is. Only the line asks again.', save: 'Take it off the line', done: redraw, cancel, send: (x) => sendCost('/api/costs/overhead/bill', { ...x, undo: l.entry_id }) }); whoField(R.who); return; }
      if (what === 'end') { let m; const R = reasonForm(host, { title: `${l.label} ends`, label: 'Why it ends', save: 'Save the last month', done: redraw, cancel, send: (x) => sendCost('/api/costs/overhead/end', { ...x, id: l.id, last_month: m.value ? `${m.value}-01` : null }) }); m = input(R.who, 'The last month it is paid for', { type: 'month', value: o.month.slice(0, 7), key: 'last-month' }); whoField(R.who); return; }
      const R = reasonForm(host, what === 'skip' ? { title: `${l.label} does not apply in ${o.month_name}`, hint: 'It stops being asked for in this month only.', save: 'Set it aside', done: redraw, cancel, send: (x) => sendCost('/api/costs/set-aside', { ...x, overhead_id: l.id, month: o.month }) }
        : { title: `Ask for ${l.label} again`, save: 'Put it back', done: redraw, cancel, send: (x) => sendCost('/api/costs/set-aside', { ...x, undo: l.skip_id }) }); whoField(R.who);
    });
    p.body.append(t);
  }
  if (o.others.length) p.body.append(mustRead(`Not expected in ${esc(o.month_name)}: ${o.others.map((x) => esc(`${x.label} (${x.ends_on && x.ends_on < o.month ? `ended after ${monthName(x.ends_on)}: ${x.ended_why || 'no reason'}` : `from ${monthName(x.starts_on)}`})`)).join(', ')}.`));
  if (mayRecordCost()) { const under = el('div', 'g-under'); const b = el('button', 'btn g-add', 'Add a monthly line'); b.type = 'button'; b.onclick = () => { if (under.childElementCount) { under.innerHTML = ''; return; } lineForm(under, o, d, { done: redraw, cancel: () => { under.innerHTML = ''; } }); under.querySelector('select')?.focus({ preventScroll: true }); }; p.body.append(b, under); }
}

/* ── the supplier's own word ──────────────────────────────────────────── */
function saysForm(host, d, { payee = '', done, cancel }) {
  const f = el('div', 'depform g-form g-grid'); host.append(f);
  const who = select(f, 'Supplier', [{ code: '', label: 'Choose the supplier' }, ...d.payees.map((s) => ({ code: s.payee, label: s.name }))], { value: payee, key: 'says-payee' });
  const on = input(f, 'Date of their statement', { type: 'date', value: today(), max: today(), key: 'as_of' }); const v = input(f, 'What it says we owe (AED)', { mode: 'decimal', key: 'balance', hint: 'Type 0 if it says that nothing is owed.' }); whoField(f);
  checkLine(f, { check: 'Set it beside ours', save: 'Keep it', cancel, missing: () => [who.value ? null : 'Choose the supplier.', on.value ? null : 'Type the date.', v.value.trim() ? null : 'Type the balance.'].filter(Boolean),
    ask: (x) => sendCost('/api/costs/supplier/statement', { ...x, payee: who.value, as_of: on.value, balance: v.value.trim() }), show: (b, x) => { const p = el('p', 'depsentence', esc(plainDays(x.sentence))); p.dataset.fx = 'keep'; b.append(p); }, done });
}
const termsForm = (host, p, { done, cancel }) => { const f = el('div', 'depform g-form'); host.append(f); f.append(el('p', 'g-formhead', esc(`How many days does ${p.name} give?`))); const n = input(f, 'Days after the date of the bill', { mode: 'numeric', value: p.terms_days ?? '', key: 'days' }); nameForm(f, { title: 'A bill with a due date of its own keeps it.', save: 'Save the days', done, cancel, send: (x) => sendCost('/api/costs/supplier/terms', { ...x, payee: p.payee, days: n.value.trim() }) }); };
const opener = (host, label, draw) => { const under = el('div', 'g-under'); const b = el('button', 'btn g-add', esc(label)); b.type = 'button'; b.onclick = () => { if (under.childElementCount) { under.innerHTML = ''; return; } draw(under, () => { under.innerHTML = ''; }); under.querySelector('select,input')?.focus({ preventScroll: true }); }; host.append(b, under); };

export async function renderSuppliers(root, param = null) {
  if (/^[sg]\d+$/.test(String(param || ''))) return renderAccount(root, param);
  root.innerHTML = ''; const { band, vHost, tilesHost } = glanceBand(root); loading(tilesHost); const month = asMonth(asked().get('month')) || `${today().slice(0, 7)}-01`; let d; let o;
  try { [d, o] = await Promise.all([read('/api/costs/suppliers'), read(`/api/costs/overheads?month=${month}`)]); } catch (e) { if (e?.name === 'WithheldError') throw e; tilesHost.innerHTML = ''; band.append(note(`The suppliers could not be read: ${e.message}`, 'err')); return undefined; }
  if (!root.isConnected) return undefined;
  const redraw = redrawer(root, renderSuppliers); verdict(vHost, { claim: oweLine(d) }); tilesHost.innerHTML = '';
  glance(tilesHost, [
    { key: 'su-owed', label: 'Owed today', value: aed(d.left), sub: d.open_bills ? `${countOf(d.open_bills, 'open bill')}${d.ahead ? `; ${aed(d.ahead)} is paid ahead` : ''}` : 'no bill is open' },
    { key: 'su-late', label: 'Late', value: aed(d.late.amount), sub: d.late.bills ? countOf(d.late.bills, 'bill') : 'no bill is late' },
    { key: 'su-week', label: 'Due in the next 7 days', value: aed(d.week.amount), sub: d.week.bills ? countOf(d.week.bills, 'bill') : 'none' },
    { key: 'su-later', label: 'Due later', value: aed(d.later.amount), sub: d.later.bills ? countOf(d.later.bills, 'bill') : 'none' },
    d.no_date.bills ? { key: 'su-none', label: 'With no due date', value: aed(d.no_date.amount), sub: countOf(d.no_date.bills, 'bill') } : null,
    d.paying.payments ? { key: 'su-paying', label: 'Payments that wait', value: aed(d.paying.amount), sub: `${countOf(d.paying.payments, 'payment')}, for a second person` } : null,
  ]);
  const p1 = panel('Bills to pay', 'Late first, then by the day each is due.', 'supplier-bills'); root.append(p1.panel);
  if (d.bills.length) p1.body.append(billsTable(d.bills, d, redraw)); else p1.body.append(note(d.payees.length ? 'No bill is open.' : 'No bill from a supplier is recorded yet. Record one on Cost or supplier bill, with the supplier chosen.', d.payees.length ? 'ok' : undefined));
  if (mayRecordCost()) { opener(p1.body, 'Record a payment', (h, cancel) => payForm(h, d, { done: redraw, cancel })); p1.body.append(mustRead(`${linkBtn(href('record-cost'), 'Record a bill')} on its own page: a bill is a cost.`)); }
  p1.body.append(mustRead('A payment above the limit needs a second person, and the person who entered it cannot approve it. A cost counts in the month of the work, not the month it is paid.'));

  overheadPanel(root, o, d, redraw);

  const p3 = panel('Every supplier', 'What was billed less what was paid. One line for each supplier with a bill or a payment.', 'supplier-list'); root.append(p3.panel);
  if (!d.payees.length) p3.body.append(note('No supplier has a bill or a payment yet.'));
  else {
    const t = tableFrom(d.payees, [
      { label: 'Supplier', key: 'name', render: (x) => `<b>${lnk('suppliers', x.payee, x.name)}</b>${small(esc([x.kind_label, x.terms_days != null ? `gives ${dayN(x.terms_days)}` : null].filter(Boolean).join(' \u00b7 ')))}` },
      { label: 'Billed', key: 'billed', num: true, render: (x) => `${esc(aed(x.billed))}${small(esc(countOf(x.bills, 'bill')))}` }, { label: 'Paid', key: 'paid', num: true, render: (x) => `${esc(aed(x.paid))}${x.last_paid ? small(esc(`last on ${dayStr(x.last_paid)}`)) : ''}` },
      { label: 'Owed', key: 'balance', num: true, render: (x) => `<b>${esc(aed(x.balance))}</b>${x.ahead ? small(esc(`${aed(x.ahead)} of it paid ahead`)) : ''}` },
      { label: 'Late', key: 'late', num: true, render: (x) => (x.late ? `${esc(aed(x.late))}${small(esc(countOf(x.late_bills, 'bill')))}` : '<span class="g-none">none</span>') },
      { label: 'Action', render: (x) => (mayRecordCost() ? acts(x.payee, [['terms', 'Usual days']]) : '<span class="g-none">view only</span>') },
    ], { cards: true, cardLead: 'name', sortable: true, sortId: 'payees', foot: { billed: aed(d.payees.reduce((a, x) => a + x.billed, 0)), paid: aed(d.payees.reduce((a, x) => a + x.paid, 0)), balance: aed(d.owed), late: aed(d.late.amount) } });
    p3.body.append(onAct(t, d.payees, (x) => x.payee, (_w, x, host, cancel) => termsForm(host, x, { done: redraw, cancel })));
  }
  if (d.borne_by_others) p3.body.append(mustRead(esc(`${countOf(d.borne_by_others, 'garage bill')} ${plural(d.borne_by_others, 'is', 'are')} paid by an insurer, a driver or a warranty, so the company does not owe ${plural(d.borne_by_others, 'it', 'them')}.`)));

  const p4 = panel('Checked against each supplier\u2019s own statement', 'A difference is a bill or a payment that one side does not have.', 'supplier-says'); root.append(p4.panel);
  if (!d.checked.length) p4.body.append(note('No supplier\u2019s statement is typed yet, so nothing here is checked against a supplier\u2019s own books.'));
  else p4.body.append(tableFrom(d.checked, [{ label: 'Supplier', key: 'name', render: (c) => `<b>${lnk('suppliers', c.payee, c.name)}</b>${small(esc(`typed by ${whoName(c.entered_by)}`))}` }, { label: 'Date', key: 'as_of', render: (c) => esc(dayStr(c.as_of)) }, { label: 'They say', key: 'theirs', num: true, render: (c) => esc(aed(c.theirs)) }, { label: 'We had that day', key: 'ours', num: true, render: (c) => esc(aed(c.ours)) },
    { label: 'Difference', key: 'difference', num: true, render: (c) => (c.difference ? `<b>${esc(aed(c.difference))}</b>` : `${pill('they agree', 'good')}`) }, { label: 'Why', key: 'why', render: (c) => (c.why ? esc(cap1(c.why)) : '') }], { cards: true, cardLead: 'name' }));
  if (mayRecordCost() && d.payees.length) opener(p4.body, 'Type a supplier\u2019s statement', (h, cancel) => saysForm(h, d, { done: redraw, cancel }));

  const p5 = panel('Payments of the last 90 days', null, 'supplier-payments'); root.append(p5.panel);
  if (d.payments.length) p5.body.append(paymentsTable(d.payments, redraw)); else p5.body.append(note('No payment is recorded since ' + dayStr(d.payments_from) + '.'));
  pageFoot({ basis: 'Bills are the costs with a supplier and the garage\u2019s invoices, read from where they were typed. A bill or a payment that waits for a second person counts in no total.', colophon: [countOf(d.payees.length, 'supplier'), `as of ${dayStr(d.today)}`, 'Dubai time'] }, root);
  return undefined;
}

/* ── one supplier's account ───────────────────────────────────────────── */
async function renderAccount(root, key) {
  root.innerHTML = ''; const { band, vHost, tilesHost } = glanceBand(root); loading(tilesHost); let a; let d;
  try { [a, d] = await Promise.all([read(`/api/costs/supplier?payee=${encodeURIComponent(key)}`), read('/api/costs/suppliers')]); } catch (e) { if (e?.name === 'WithheldError') throw e; tilesHost.innerHTML = ''; band.append(/\b404\b/.test(e.message) ? note('No supplier has this number. The link may be old.', 'warn') : note(`The account could not be read: ${e.message}`, 'err'), mustRead(`<a class="lnk" href="${esc(href('suppliers'))}">\u2190 Every supplier</a>`)); return; }
  if (!root.isConnected) return; const redraw = redrawer(root, (r) => renderAccount(r, key)); const me = a.account;
  verdict(vHost, { claim: a.balance > 0 ? `The company owes ${a.name} ${aed(a.balance)}.` : a.balance < 0 ? `${a.name} holds ${aed(-a.balance)} that is paid ahead.` : `The company owes ${a.name} nothing.${waitLine(me?.waiting_bills, me?.waiting)}` }); tilesHost.innerHTML = '';
  glance(tilesHost, [{ key: 'sa-owed', label: 'Owed today', value: aed(a.balance), sub: me ? `${aed(me.billed)} billed less ${aed(me.paid)} paid` : 'no bill and no payment' }, { key: 'sa-late', label: 'Late', value: aed(me?.late || 0), sub: me?.late_bills ? countOf(me.late_bills, 'bill') : 'no bill is late' },
    { key: 'sa-days', label: 'Usual days to pay', value: me?.terms_days == null ? null : me.terms_days, na: me?.terms_days == null ? 'nobody typed them' : null }, { key: 'sa-paid', label: 'Last payment', value: me?.last_paid ? dayStr(me.last_paid) : null, na: me?.last_paid ? null : 'none is recorded' }]);
  const p0 = panel('Open bills', null, 'account-bills'); root.append(p0.panel); p0.body.append(mustRead(`<a class="lnk" href="${esc(href('suppliers'))}">\u2190 Every supplier</a>`)); const open = d.bills.filter((b) => b.payee === key);
  if (open.length) p0.body.append(billsTable(open, d, redraw, { supplier: false })); else p0.body.append(note('No bill is open.', 'ok'));
  if (mayRecordCost()) opener(p0.body, 'Record a payment', (h, cancel) => payForm(h, d, { payee: key, done: redraw, cancel }));
  const p1 = panel('The account, line by line', 'Bills add to what we owe, payments take from it. The last line is what is owed today.', 'account-lines'); root.append(p1.panel);
  if (a.lines.length) p1.body.append(tableFrom(a.lines, [{ label: 'Day', key: 'on', render: (l) => `<span class="g-nw">${esc(dayStr(l.on))}</span>` }, { label: 'What', key: 'words', render: (l) => `<b>${esc(l.words)}</b>` }, { label: 'Billed', key: 'up', num: true, render: (l) => (l.up == null ? '' : esc(aed(l.up))) }, { label: 'Paid', key: 'down', num: true, render: (l) => (l.down == null ? '' : esc(aed(l.down))) }, { label: 'Owed after it', key: 'balance', num: true, render: (l) => `<b>${esc(aed(l.balance))}</b>` }],
    { cards: true, cardLead: 'words', foot: { up: aed(a.lines.reduce((s, l) => s + (l.up || 0), 0)), down: aed(a.lines.reduce((s, l) => s + (l.down || 0), 0)), balance: aed(a.balance) } })); else p1.body.append(note(me?.waiting_bills ? 'No bill that counts and no payment is recorded for this supplier yet.' : 'Nothing is recorded for this supplier yet.'));
  if (a.payments.length) { const p2 = panel('Payments to this supplier', 'Also those that wait, were turned down or were undone.', 'account-payments'); root.append(p2.panel); p2.body.append(paymentsTable(a.payments, redraw, { supplier: false })); }
  pageFoot({ basis: 'The same bills and payments as the list of suppliers.', colophon: [a.name, `as of ${dayStr(a.today)}`, 'Dubai time'] }, root);
}
