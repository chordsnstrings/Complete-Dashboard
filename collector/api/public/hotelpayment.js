/* RECORD › HOTEL PAYMENT — the one form for money a hotel, a company or the
   payroll pays the fleet for rides it was billed for.
   ─────────────────────────────────────────────────────────────────────
   The form stood on Where the money is, a report, and only for the dates that
   report was showing (2026-12-25). It is here now, under Record, beside what
   is still owed. A payment settles every unpaid booking of its kind in the
   dates it covers, and its amount must equal their total: the server checks
   that, and it writes a booking as paid once only (sql/schema_v147.sql). The
   check is the real save, rolled back.
   Since Stage 10 a payment can be set against one invoice instead of a span of
   dates (#hotel-payment?invoice=12, api/hotel_invoices.js): its bookings are
   listed, and one the hotel did not pay for is left out by name. */
import { recorderLabel } from './deposit_core.js';
import { el, esc, panel, note, loading, tableFrom, verdict, pageFoot, money, countOf, dateStr } from './ui.js';
import { api, currentGen, alive, sendOnce } from './data.js';
import { dubaiDay } from './tz.js';
import { confirmIdentity } from './access.js';
import { formLine, formLink } from './money_parts.js';
import { pageBand, pageTiles, field, inputOf, recorderField, twoButtons } from './record_parts.js';

/* The words for the two kinds are the ones the receivables page uses
   (api/receivables.js RECEIVABLE_GROUPS), and the server names its own. */
const KINDS = [['on_account', 'Hotel and company accounts', 'Rides charged to a room, a hotel or a company.'],
  ['salary', 'Staff salary deductions', 'Rides posted against an employee’s salary.']];

export async function postHotelPayment(body, again = true) {
  let r;
  try { r = await sendOnce('/api/money/hotel-payment', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); } catch (e) { return { error: e.message }; }
  const j = await r.json().catch(() => ({}));
  /* A large amount asks the person recording it to confirm it is them
     (api/access/middleware.js); then the same entry is sent once more. */
  if (r.status === 403 && j.error === 'stepup' && again) {
    try { await confirmIdentity(); } catch { return { error: 'Not saved: confirming it was you was cancelled.' }; }
    return postHotelPayment(body, false);
  }
  if (!r.ok || j.ok === false) return { error: (j.refused || []).map((x) => `${x[0].toUpperCase()}${x.slice(1)}.`).join(' ') || j.error || `refused (${r.status})` };
  return j;
}

export async function renderHotelPayment(root) {
  root.innerHTML = '';
  const gen = currentGen();
  const top = el('div'); root.append(top); loading(top);
  const form = panel('Record a payment', 'It marks the bookings of one invoice as paid, or every unpaid ride of that kind between two dates.', 'hotel-payment');
  /* The bookings since July 2026 name no hotel, so a payment by dates settles
     every unpaid ride of its kind in them and must equal their total. Said here,
     before a person types one hotel's transfer and meets the refusal. */
  const all = el('p', 'cap', 'By dates, the amount must equal the total of every hotel\u2019s unpaid rides. For the transfer of one hotel, choose its invoice.');
  all.dataset.fx = 'keep'; form.body.append(all);
  const done = panel('Payments recorded', null, 'hotel-payments');
  root.append(form.panel, done.panel);
  drawForm(form.body, () => draw());

  async function draw() {
    const r = await api('/api/settlement/receivables').catch((e) => ({ failed: e.message }));
    if (!alive(gen)) return;
    top.innerHTML = ''; done.body.innerHTML = '';
    if (r.failed) { top.append(note(`What is owed could not be read: ${r.failed}`, 'bad')); return; }
    const b = pageBand(top, `As of ${dateStr(r.as_of || dubaiDay())}`);
    const figure = r.total == null ? null : money(r.total);
    verdict(b, { claim: r.total == null ? 'What is owed is not known' : r.total > 0 ? `Hotels, companies and staff owe ${figure}` : 'Nothing is owed', figure, unit: 'owed today',
      meta: countOf(r.total_trips, 'booking'), sub: r.total == null ? r.total_absent_reason || 'No booking charged this way carries a fare.' : 'A payment recorded here takes its bookings off this balance.' });
    const g = (k) => (r.groups || []).find((x) => x.key === k) || {};
    /* An answer that is not split by who owes it is said so. "AED 0.00, nothing
       owed" stood under "owe AED 8,250.00" (the review of 2026-12-25). */
    pageTiles(b, [
      ...KINDS.map(([k, label], i) => (!Array.isArray(r.groups) ? { label, hero: i === 0, na: 'the amount owed is not split by who owes it' }
        : { label, value: money(g(k).balance || 0), hero: i === 0,
          sub: g(k).oldest_on ? `oldest ride ${dateStr(g(k).oldest_on)}` : 'nothing owed' })),
      r.received?.payments ? { label: 'Payments recorded', value: money(r.received.total), sub: `last on ${dateStr(r.received.last_on)}` }
        : { label: 'Payments recorded', na: r.received ? 'no payment has been recorded yet' : 'the payments already recorded are not in this answer' },
    ], figure);
    const to = formLink('settlement', 'See who owes it, and how old it is', 'receivables');
    if (to) top.append(formLine(to));
    const rows = r.received?.list || [];
    if (!r.received) done.body.append(note('The payments already recorded are not in this answer.'));
    else if (!rows.length) done.body.append(note('No payment has been recorded yet. The form above records the first.'));
    else {
      done.body.append(tableFrom(rows, [
        { label: 'Paid on', key: 'paid_on', render: (x) => esc(dateStr(x.paid_on)) },
        { label: 'Paid by', key: 'grp', render: (x) => esc((KINDS.find((k) => k[0] === x.grp) || [])[1] || x.grp) },
        { label: 'Amount', key: 'amount', num: true, render: (x) => esc(money(x.amount)) },
        { label: 'Bookings', key: 'bookings', num: true },
        { label: 'Rides from', key: 'covers_from', render: (x) => esc(dateStr(x.covers_from)) },
        { label: 'Rides to', key: 'covers_to', render: (x) => esc(dateStr(x.covers_to)) },
        { label: 'Reference', key: 'reference', render: (x) => esc(x.reference || '—') },
        { label: 'Recorded by', key: 'entered_by', render: (x) => esc(x.entered_by ? recorderLabel(x.entered_by) : '—') },
      ], { cards: true, cardLead: 'paid_on', sortable: true, sortId: 'hotelpay',
        foot: { paid_on: 'Total', amount: esc(money(rows.reduce((a, x) => a + Number(x.amount), 0))), bookings: String(rows.reduce((a, x) => a + Number(x.bookings), 0)) } }));
    }
  }
  await draw();
  pageFoot({ colophon: ['Every payment on record'] }, root);
}

function drawForm(host, onSaved) {
  const form = el('div', 'depform'); host.append(form);
  const kinds = el('div', 'depchips'); let kind = KINDS[0];
  const hint = el('div', 'depnote', esc(kind[2]));
  const today = dubaiDay();
  let last = null;
  const changed = () => { last = null; ui.clear(); };
  const total = () => (mine ? mine.free.filter((l) => !mine.out.has(l.external_id)).reduce((a, l) => a + Math.round(l.gross * 100), 0) / 100 : 0);
  const byInvoice = () => kind[0] === 'on_account' && pick.value !== '';
  const showKind = () => { which.hidden = !(open.length && kind[0] === 'on_account'); for (const i of [from, to]) i.closest('.depfield').hidden = byInvoice(); own.hidden = !byInvoice(); };
  const drawOwn = async () => {
    own.innerHTML = ''; mine = null; showKind(); if (!byInvoice()) return;
    const id = pick.value; loading(own); let i; try { i = await api(`/api/hotel-invoices/one?id=${id}`, { cache: 'no-store' }); } catch (e) { own.innerHTML = ''; own.append(note(`The invoice could not be read: ${e.message}`, 'bad')); return; }
    if (!own.isConnected || pick.value !== id) return; own.innerHTML = '';
    mine = { id, no: i.no, out: new Set(), free: i.lines.filter((l) => l.payment_id == null) }; const sum = el('p', 'depsentence'); sum.setAttribute('role', 'status');
    const say = () => { const n = mine.free.length - mine.out.size; sum.textContent = `${n === mine.free.length ? 'All' : `${n} of the`} ${countOf(mine.free.length, 'unpaid booking')} of ${i.no}: ${money(total())}`; };
    const box = el('details'); box.append(el('summary', null, 'The hotel did not pay for all of them')); for (const l of mine.free) { const w = el('label', 'hi-tick', `<input type="checkbox" checked data-ride="${esc(l.external_id)}"> <span>${esc(`${l.external_id}, ${dateStr(l.day)}, ${money(l.gross)}`)}</span>`); w.querySelector('input').onchange = (e) => { if (e.target.checked) mine.out.delete(l.external_id); else mine.out.add(l.external_id); changed(); say(); }; const row = el('div'); row.append(w); box.append(row); }
    say(); own.append(sum); if (mine.free.length > 1) own.append(box);
  };

  KINDS.forEach((k) => {
    const b = el('button', `depchip${k === kind ? ' on' : ''}`, esc(k[1])); b.type = 'button';
    b.onclick = () => { kind = k; [...kinds.children].forEach((c) => c.classList.toggle('on', c === b)); hint.textContent = k[2]; changed(); showKind(); };
    kinds.append(b);
  });
  field(form, 'Who paid', kinds).after(hint);
  /* AGAINST AN INVOICE (Stage 10). A hotel pays an invoice, not a span of
     dates: its bookings are listed, each at the amount the invoice asked for,
     and one the hotel does not pay is unticked by name (api/hotel_invoices.js
     payInvoice). A person who may not read invoices is offered the dates, as
     before. */
  const pick = el('select', 'depinput'); pick.innerHTML = '<option value="">No invoice: every unpaid ride between two dates</option>';
  const which = el('div'); const own = el('div', 'hi-parts'); let open = []; let mine = null; which.hidden = true; form.append(which); field(which, 'Which invoice it pays', pick); which.append(own);
  pick.onchange = () => { changed(); drawOwn(); };
  const from = field(form, 'Rides from', inputOf('date', ''));
  const to = field(form, 'Rides to', inputOf('date', ''));
  const paid = field(form, 'Paid on', inputOf('date', today));
  const amount = field(form, 'Amount received, AED', inputOf('text', '', 'Type the amount'), 'Leave it empty and Preview shows the total of those rides.');
  amount.inputMode = 'decimal';
  const ref = field(form, 'Invoice or bank reference', inputOf('text'));
  const memo = field(form, 'Note', inputOf('text', '', 'Optional'));
  for (const i of [from, to, paid]) i.max = today;   // the server refuses a later day too
  const who = recorderField(form, { onChange: () => changed() });
  const ui = twoButtons(form, { save: 'Save payment' });
  const wanted = new URLSearchParams(location.hash.split('?')[1] || '').get('invoice');
  const readInvoices = (choose) => api('/api/hotel-invoices', { cache: 'no-store' }).then((d) => {
    if (!form.isConnected) return; open = d.invoices.filter((i) => i.open); while (pick.options.length > 1) pick.remove(1);
    for (const i of open) { const o = el('option', null, esc(`${i.no}, ${i.account}: ${money(i.left)} not paid`)); o.value = String(i.id); pick.append(o); }
    pick.value = open.some((i) => String(i.id) === choose) ? choose : ''; drawOwn();
  }).catch(() => { /* no invoice can be read: the dates are still there */ });
  readInvoices(wanted);
  const body = () => ({ settlement_class: kind[0], paid_on: paid.value,
    ...(byInvoice() ? { invoice_id: pick.value, leave_out: mine ? [...mine.out] : [] } : { covers_from: from.value, covers_to: to.value }),
    /* Sent as typed, thousands commas aside: "12 500" is the server's to refuse,
       never turned into nothing and replaced by the total. */
    amount: amount.value.trim() === '' ? null : amount.value.replace(/,/g, '').trim(),
    reference: ref.value.trim() || null, note: memo.value.trim() || null, entered_by: who() });
  [from, to, paid, amount, ref, memo].forEach((i) => i.addEventListener('input', changed));
  ui.check.onclick = async () => {
    ui.clear();
    const miss = [!who() && 'Say who is recording this.', byInvoice() ? !mine && 'Wait until the invoice is read.' : !from.value && 'Choose the first ride date.', !byInvoice() && !to.value && 'Choose the last ride date.', !paid.value && 'Say when it was paid.'].filter(Boolean);
    if (miss.length) { ui.say(miss.join(' ')); return; }
    const sent = body();
    const out = await postHotelPayment({ ...sent, dry_run: true });
    ui.clear();
    if (out.error) { ui.say(out.error, 'bad'); return; }
    ui.sentence(out.sentence);
    ui.say('Nothing is saved yet. Press Save payment to record it.', 'ok');
    /* Saving names the total the check showed. */
    last = { ...sent, amount: sent.amount ?? out.total };
    ui.commit.disabled = false;
  };
  ui.commit.onclick = async () => {
    if (!last) return;
    ui.commit.disabled = true;
    const out = await postHotelPayment({ ...last, dry_run: false });
    ui.clear();
    if (out.error) { ui.say(out.error, 'bad'); return; }
    ui.say(out.sentence, 'ok');
    amount.value = ''; ref.value = ''; memo.value = ''; last = null;
    if (open.length) await readInvoices('');
    await onSaved();
  };
}
