/* FINANCE › HOTEL INVOICES — which invoices are out, and who has not paid.
   ─────────────────────────────────────────────────────────────────────────
   docs/MASTER-PLAN.md Stage 10; api/hotel_invoices.js. There was no mockup.

   ONE BALANCE. The first figure is the hotels' line of Accounts Receivable, the
   same one Hotels owed shows, to the fils. This page says where each part of
   it stands: on an invoice, on a draft, or on no invoice yet. It never shows a
   second total of its own.

   #hotel-invoice/12 is one invoice: the document as it is printed, and the steps
   a person takes with it. Nothing here sends anything: a person prints it, or
   saves it as a PDF or an Excel file, sends it, and says on which day. The
   making of one is under Record (makeinvoice.js); this page holds no form. */
import { el, esc, panel, note, loading, tableFrom, countOf, dayStr, plural, verdict, glance, glanceBand, pageFoot, pill } from './ui.js';
import { href } from './data.js';
import { T } from './terms.js';
import { canOpenView, hides, NOT_SHOWN } from './access.js';
import { whoField, input, today } from './garage_ui.js';
import { read, aed, sendCost, mustRead, whoName, plainDays, monthName, checkLine, checksList, heading, sums, reasonForm, mayRecordCost } from './cost_ui.js';
import { redrawer, lnk, linkBtn, small } from './company_ui.js';

const TONE = { draft: null, to_send: 'warn', sent: 'warn', part_paid: 'warn', paid: 'good', cancelled: null, part_credited: 'good', dropped: null };
const bookings = (n) => countOf(n, 'booking');

/* Bookings on account with no price are owed something nobody can say. With
   nothing but those, the page said "No hotel owes the company anything today",
   over a balance Hotels owed itself shows as not known (the review, 2026-12-27). */
const unpriced = (d) => { const n = d.owed.no_fare; return n ? `${bookings(n)} ${plural(n, 'has', 'have')} no price` : ''; };
/** The page's first sentence. */
export function owedLine(d) {
  if (!d.owed.hotels) return d.owed.no_fare ? `Nobody can say what hotels owe: ${unpriced(d)}.` : 'No hotel owes the company anything today.';
  const s = d.split; const all = s.invoiced.amount >= d.owed.hotels;
  if (!s.invoiced.amount) return `Hotels owe ${aed(d.owed.hotels)}, and none of it is on an invoice.`;
  return `Hotels owe ${aed(d.owed.hotels)}. ${all ? 'All of it is on an invoice.' : `${aed(s.invoiced.amount)} of it is on an invoice.`}${d.late.invoices ? ` ${countOf(d.late.invoices, 'invoice')} ${plural(d.late.invoices, 'is', 'are')} late.` : ''}`;
}
const stateHtml = (i) => `${pill(i.state_label, TONE[i.state])}${small([i.late_days ? `<b>${esc(countOf(i.late_days, 'day'))} late</b>` : i.open && i.due_on ? `due ${esc(dayStr(i.due_on))}` : i.open ? 'no due date' : '', i.credit_no ? `${esc(i.credit_no)}, ${esc(aed(i.credit))}` : '', i.settled && i.left ? `${esc(aed(i.settled))} is paid` : ''].filter(Boolean).join(' \u00b7 '))}`;

export async function renderHotelInvoices(root) {
  root.innerHTML = ''; const { band, vHost, tilesHost } = glanceBand(root); loading(tilesHost); let d;
  try { d = await read('/api/hotel-invoices'); } catch (e) { if (e?.name === 'WithheldError') throw e; tilesHost.innerHTML = ''; band.append(note(`The invoices could not be read: ${e.message}`, 'err')); return; }
  if (!root.isConnected) return; tilesHost.innerHTML = ''; const open = d.invoices.filter((i) => i.open); const drafts = d.invoices.filter((i) => i.state === 'draft');
  verdict(vHost, { claim: owedLine(d) });
  glance(tilesHost, [
    { key: 'hi-owed', label: 'Hotels owe', value: d.owed.hotels || !d.owed.no_fare ? aed(d.owed.hotels) : null, na: d.owed.hotels || !d.owed.no_fare ? null : unpriced(d), sub: `${bookings(d.owed.bookings)} not paid, as of today${d.owed.no_fare ? `. ${unpriced(d)}, so ${plural(d.owed.no_fare, 'it is', 'they are')} not in it` : ''}` },
    { key: 'hi-on', label: 'On an invoice', value: aed(d.split.invoiced.amount), sub: open.length ? `${countOf(open.length, 'invoice')} not paid` : 'no invoice is waiting for money' },
    { key: 'hi-none', label: 'On no invoice yet', value: aed(d.split.none.amount), sub: `${bookings(d.split.none.bookings)}${d.split.draft.amount ? `; ${aed(d.split.draft.amount)} more on a draft` : ''}` },
    { key: 'hi-late', label: 'Late', value: open.some((i) => i.due_on) ? aed(d.late.amount) : null, na: open.some((i) => i.due_on) ? null : open.length ? 'no invoice has a day it must be paid by' : 'no invoice is waiting for money', sub: d.late.invoices ? countOf(d.late.invoices, 'invoice') : 'nothing is past its day' },
  ]);
  if (!d.agrees) band.append(note('The parts below do not add up to what the hotels owe. Do not use this page until that is found.', 'err'));

  const p1 = panel('Who has not paid', 'One row for each hotel with an invoice.', 'hotels-owe'); root.append(p1.panel); const owing = d.hotels.filter((h) => h.left > 0);
  if (!owing.length) p1.body.append(note(d.hotels.length ? 'Every invoice is paid or cancelled.' : 'No invoice has been made yet. The feed stopped sending the hotel\u2019s name in July 2026, so until rides are put on an invoice nobody can say which hotel owes them.'));
  else p1.body.append(tableFrom(owing, [
    { label: 'Hotel', key: 'name', render: (h) => `<b>${esc(h.name)}</b>${small(esc(h.fleet_name))}` },
    { label: 'Left to pay', key: 'left', num: true, render: (h) => `<b>${esc(aed(h.left))}</b>${h.owed_now !== h.left ? small(`today\u2019s records say ${esc(aed(h.owed_now))}`) : ''}` },
    { label: 'Invoices not paid', key: 'open', num: true }, { label: 'Oldest', key: 'oldest_days', num: true, render: (h) => esc(countOf(h.oldest_days, 'day')) },
    { label: 'Late', key: 'late', num: true, render: (h) => (h.late ? esc(aed(h.late)) : '<span class="g-none">nothing</span>') },
    { label: 'Invoiced since the start', key: 'invoiced', num: true, render: (h) => esc(aed(h.invoiced)) },
  ], { cards: true, cardLead: 'name', sortable: true, sortId: 'hotels-owe', defaultSort: { key: 'left', dir: 'desc' }, foot: { left: aed(d.asked), open: String(open.length) } }));

  const p2 = panel('How old the unpaid invoices are', 'Days since the date on the invoice.', 'invoice-age'); root.append(p2.panel);
  if (!open.length) p2.body.append(note('No invoice is waiting for money.'));
  else p2.body.append(tableFrom(d.ageing, [{ label: 'Age', key: 'label', render: (a) => `<b>${esc(a.label)}</b>` }, { label: 'Invoices', key: 'invoices', num: true }, { label: 'Left to pay', key: 'asked', num: true, render: (a) => esc(aed(a.asked)) }], { cards: true, cardLead: 'label', foot: { label: 'Total', invoices: String(open.length), asked: aed(d.asked) } }));
  p2.body.append(mustRead(`On ${lnk('settlement', 'receivables', 'Hotels owed')} the same money is aged by the date of the ride, so there it is older.`));

  if (d.changed.length) {
    const p = panel('Bookings that changed after the invoice', 'The invoice keeps what it asked for. What is owed follows today\u2019s records.', 'invoice-changed'); root.append(p.panel);
    p.body.append(tableFrom(d.changed, [{ label: 'Invoice', key: 'no', render: (c) => `<b>${lnk('hotel-invoice', c.invoice_id, c.no)}</b>${small(esc(c.account))}` }, { label: 'Booking', key: 'ride', render: (c) => `${esc(c.ride)}${small(esc(dayStr(c.day)))}` }, { label: 'On the invoice', key: 'was', num: true, render: (c) => esc(aed(c.was)) }, { label: 'Now', key: 'now', num: true, render: (c) => (c.now == null ? '<span class="g-none">no price</span>' : esc(aed(c.now))) }, { label: 'What happened', key: 'why', render: (c) => `${esc(c.why)}${c.paid ? small('the hotel paid what the invoice asked') : ''}` }], { cards: true, cardLead: 'no' }));
  }

  const p3 = panel('Every invoice', null, 'invoices'); root.append(p3.panel);
  if (!d.invoices.length) p3.body.append(note('No invoice has been made yet.'));
  else p3.body.append(tableFrom(d.invoices, [
    { label: 'Invoice', key: 'id', render: (i) => `<b>${lnk('hotel-invoice', i.id, i.no || 'Draft')}</b>${small(i.invoice_day ? esc(dayStr(i.invoice_day)) : `made ${esc(dayStr(i.drafted_on))}`)}` },
    { label: 'Hotel', key: 'account', render: (i) => `${esc(i.account)}${small(esc(i.fleet_name))}` }, { label: 'Rides of', key: 'month', render: (i) => `${esc(monthName(i.month))}${small(esc(bookings(i.bookings)))}` },
    { label: 'Amount', key: 'gross', num: true, render: (i) => esc(aed(i.gross)) }, { label: 'Left to pay', key: 'left', num: true, render: (i) => (i.numbered ? esc(aed(i.left)) : '<span class="g-none">not an invoice yet</span>') },
    { label: 'State', key: 'state', render: stateHtml }, { label: 'Days since', key: 'days', num: true, render: (i) => (i.open ? esc(String(i.days)) : '<span class="g-none">\u2014</span>') },
  ], { cards: true, cardLead: 'id', sortable: true, sortId: 'invoices', foot: { left: aed(d.asked) } }));

  const p4 = panel('Rides on no invoice yet', 'By month, over both hotel portals. This month\u2019s rides wait for the month to end.', 'to-invoice'); root.append(p4.panel); const make = mayRecordCost() && canOpenView('make-invoice');
  if (!d.to_make.length) p4.body.append(note('Every unpaid booking is on an invoice or a draft.'));
  else p4.body.append(tableFrom(d.to_make, [
    { label: 'Month', key: 'month', render: (w) => `<b>${esc(w.month_name)}</b>${small(esc(w.fleet_name))}` }, { label: 'Hotel, as the feed named it', key: 'hotel', render: (w) => (w.hotel ? esc(w.hotel) : '<span class="g-none">not named by the feed</span>') },
    { label: 'Bookings', key: 'bookings', num: true }, { label: 'Owed', key: 'amount', num: true, render: (w) => esc(aed(w.amount)) },
    { label: 'Next step', render: (w) => (!w.over ? '<span class="g-none">the month is not over</span>' : make ? linkBtn(href('make-invoice', null, null, { month: w.month.slice(0, 7), fleet: w.fleet_id }), 'Make an invoice') : '<span class="g-none">somebody who records costs makes it</span>') },
  ], { cards: true, cardLead: 'month', sortable: true, sortId: 'to-invoice', foot: { bookings: String(d.split.none.bookings), amount: aed(d.split.none.amount) } }));
  if (d.owed.no_fare) p4.body.append(mustRead(`${esc(bookings(d.owed.no_fare))} more ${plural(d.owed.no_fare, 'has', 'have')} no price, so ${plural(d.owed.no_fare, 'it is', 'they are')} in no figure here and on no invoice.`));
  if (d.owed.staff) p4.body.append(mustRead(`Staff owe ${esc(aed(d.owed.staff))} more, taken from their salaries. That is not on any invoice, and together with the hotels it is the ${esc(aed(d.owed.total))} on ${lnk('settlement', 'receivables', 'Hotels owed')}.`));
  pageFoot({ basis: `${d.notes.not_sent} ${d.notes.not_covered}${drafts.length ? ` ${countOf(drafts.length, 'draft')} ${plural(drafts.length, 'is', 'are')} not an invoice yet.` : ''}`, colophon: [T.AR_HOTELS, `as of ${dayStr(d.as_of)}`, 'both fleets'] }, root);
}

/* ── one invoice ──────────────────────────────────────────────────────── */
/* A document says the year. */
const whole = (d) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const lines = (o) => Object.entries(o).filter(([, v]) => v).map(([k, v]) => `<div class="hi-pair"><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('');
/** The document: what the hotel reads. On paper only this is printed. */
function documentPanel(i) {
  const p = panel(i.no ? `${i.vat_pct > 0 ? 'Tax invoice' : 'Invoice'} ${i.no}` : 'Draft, not an invoice yet', null, 'invoice-document'); const S = i.seller || i.ready?.seller || {}; const B = i.buyer || i.account_now || {}; const b = p.body;
  if (i.credited) { const n = note(`${i.state === 'cancelled' ? 'Cancelled' : 'Partly cancelled'} by credit note ${i.credit_no} of ${whole(i.credited_on)}, ${aed(i.credit)}: ${i.credit_why}`, 'warn'); n.dataset.fx = 'keep'; b.append(n); }
  const head = el('div', 'hi-head'); head.innerHTML = `<dl>${lines({ From: S.legal_name || `${i.fleet_name} (nobody has typed the company\u2019s name yet)`, TRN: S.trn, Address: S.address })}</dl><dl>${lines({ To: B.legal_name || i.account, TRN: B.trn, Address: B.address })}</dl><dl>${lines({ Date: i.invoice_day ? whole(i.invoice_day) : 'none yet', 'For rides of': i.month_name, 'Please pay by': i.due_on ? whole(i.due_on) : '', 'Pay to': S.pay_to })}</dl>`; b.append(head);
  const final = i.number != null; const money2 = (v) => (v == null ? '<span class="g-none">not yet</span>' : esc(aed(v)));
  b.append(tableFrom(i.lines, [{ label: 'Booking', key: 'external_id', render: (l) => `<b>${esc(l.external_id)}</b>${small(`<span class="g-nw">${esc(whole(l.day))}</span>`)}` }, { label: 'From', key: 'pickup', render: (l) => esc(l.pickup || (hides('LOC') ? NOT_SHOWN : 'not sent by the feed')) }, { label: 'To', key: 'dropoff', render: (l) => esc(l.dropoff || (hides('LOC') ? NOT_SHOWN : 'not sent by the feed')) },
    { label: 'Before VAT', key: 'net', num: true, render: (l) => money2(l.net) }, { label: 'VAT', key: 'vat', num: true, render: (l) => money2(l.vat) }, { label: 'Amount', key: 'gross', num: true, render: (l) => esc(aed(l.gross)) }],
  { cards: true, cardLead: 'external_id', foot: { external_id: `Total, ${bookings(i.lines.length)}`, net: final ? aed(i.net) : '', vat: final ? aed(i.vat) : '', gross: aed(i.gross) } }));
  b.append(mustRead(esc(final ? (i.vat_pct > 0 ? `VAT of ${i.vat_pct}% is inside the price of each booking.` : `No VAT: ${i.vat_why}`) : 'The VAT is worked out when the draft gets its number, by the rate in force on the day of the rides.')));
  return p.panel;
}

export async function renderHotelInvoice(root, id) {
  root.innerHTML = ''; loading(root); let i; try { i = await read(`/api/hotel-invoices/one?id=${encodeURIComponent(id || '')}`); } catch (e) { if (e?.name === 'WithheldError') throw e; root.innerHTML = ''; root.append(note(/^404/.test(e.message) ? 'There is no such invoice.' : `The invoice could not be read: ${e.message}`, 'err')); return { title: 'Hotel invoice' }; }
  if (!root.isConnected) return null; root.innerHTML = ''; const redraw = redrawer(root, (r) => renderHotelInvoice(r, id)); const name = i.no || 'The draft'; const may = mayRecordCost();
  const top = el('div', 'hi-noprint'); root.append(top); const { vHost, tilesHost } = glanceBand(top);
  verdict(vHost, { claim: { draft: `This is a draft for ${i.account}: ${bookings(i.lines.length)}, ${aed(i.gross)}. It has no number yet.`, to_send: `${name} asks ${i.account} for ${aed(i.gross)}. Nobody has said it was sent.`, sent: `${name} was sent on ${dayStr(i.sent_on)}. ${aed(i.left)} is not paid.`, part_paid: `${aed(i.settled)} of ${name} is paid, and ${aed(i.left)} is not.`, paid: `${name} is paid in full.`, cancelled: `${name} is cancelled by ${i.credit_no}.`, part_credited: `${aed(i.settled)} of ${name} is paid, and the rest is cancelled by ${i.credit_no}.`, dropped: 'This draft was dropped. Its bookings are free.' }[i.state] });
  if (i.numbered) glance(tilesHost, [{ key: 'one-left', label: 'Left to pay', value: aed(i.left), sub: `of ${aed(i.gross)}` }, { key: 'one-age', label: 'Days since the invoice', value: String(i.days), sub: `dated ${dayStr(i.invoice_day)}` }, { key: 'one-due', label: 'Pay by', value: i.due_on ? dayStr(i.due_on) : null, na: i.due_on ? null : 'this hotel has no days to pay on record', sub: i.late_days ? `${countOf(i.late_days, 'day')} late` : '' }, { key: 'one-sent', label: 'Sent', value: i.sent_on ? dayStr(i.sent_on) : null, na: i.sent_on ? null : 'nobody has said it was sent', sub: i.sent_on ? `${i.sent_how ? `${i.sent_how}, ` : ''}recorded by ${whoName(i.sent_by)}` : '' }]);
  const ch = i.changed; if (ch.length) { const n = note(`${bookings(ch.length)} on it changed after the invoice: ${ch.slice(0, 4).map((c) => `${c.ride}, ${aed(c.was)} on the invoice, and ${c.why}`).join('. ')}${ch.length > 4 ? ' and more' : ''}. The invoice stays as it is.`, 'warn'); n.dataset.fx = 'keep'; top.append(n); }
  if (i.state !== 'dropped') root.append(documentPanel(i));

  const p = panel('What to do with it', null, 'invoice-do'); p.panel.classList.add('hi-noprint'); root.append(p.panel); const u = el('div', 'g-under'); const row = el('div', 'depactions'); const shut = () => { u.innerHTML = ''; };
  const button = (label, first, draw) => { const b = el('button', `btn${first ? ' primary' : ''}`, esc(label)); b.type = 'button'; b.onclick = () => { shut(); draw(); u.querySelector('input,button')?.focus({ preventScroll: true }); }; row.append(b); };
  const link = (to, words, first = false) => { const h = el('span'); h.innerHTML = linkBtn(to, words, first); row.append(h.firstChild); };
  if (i.numbered) { const b = el('button', `btn${i.state === 'to_send' ? ' primary' : ''}`, 'Print or save as PDF'); b.type = 'button'; b.onclick = () => window.print(); row.append(b); }
  if (i.state !== 'dropped') { const h = el('span'); h.innerHTML = `<a class="btn" href="/api/export/hotel-invoice.xlsx?id=${esc(i.id)}" download>Save as Excel</a>`; row.append(h.firstChild); }
  if (may && i.state === 'draft') button('Give it its number', true, () => {
    const f = el('div', 'depform g-form g-grid'); u.append(f); const on = input(f, 'Date of the invoice', { type: 'date', value: today(), max: today(), key: 'invoice_day', hint: 'Not before the last ride on it, and not before the invoice that came last.' }); whoField(f);
    checkLine(f, { check: 'See what it will say', save: 'Give it this number', cancel: shut, missing: () => (on.value ? [] : ['Choose the date of the invoice.']), ask: (x) => sendCost('/api/hotel-invoices/step', { ...x, id: i.id, step: 'number', invoice_day: on.value }), done: redraw,
      show: (b, o) => b.append(heading(`Invoice ${o.no}`), sums([{ label: 'Before VAT', value: aed(o.net) }, { label: 'VAT', value: aed(o.vat) }, { label: 'The hotel pays', value: aed(o.gross), kind: 'total' }]), heading('Checked for you'), checksList(o.checks), mustRead('Once it has a number nothing on it can be changed. A mistake is taken back with a credit note.')) });
  });
  if (may && i.numbered && !i.credited && !i.sent_on) button('Record that I sent it', false, () => {
    const f = el('div', 'depform g-form g-grid'); u.append(f); const on = input(f, 'Day it was sent', { type: 'date', value: today(), min: i.invoice_day, max: today(), key: 'sent_on' }); const how = input(f, 'How', { key: 'sent_how', placeholder: 'By email to the accounts office' }); whoField(f);
    checkLine(f, { check: 'Check it', save: 'Record it as sent', cancel: shut, ask: (x) => sendCost('/api/hotel-invoices/step', { ...x, id: i.id, step: 'sent', sent_on: on.value, sent_how: how.value.trim() }), done: redraw, show: (b, o) => b.append(mustRead(esc(plainDays(o.sentence)))) });
  });
  if (i.open && canOpenView('hotel-payment')) link(href('hotel-payment', null, null, { invoice: i.id }), 'Record its payment', i.state === 'sent' || i.state === 'part_paid');
  if (may && i.open) button(i.settled ? 'Cancel the part not paid' : 'Cancel it with a credit note', false, () => { const R = reasonForm(u, { title: `Take back ${i.settled ? `the ${aed(i.left)} not paid on ${name}` : `the whole of ${name}, ${aed(i.gross)}`}`, label: 'Why, as printed on the credit note', hint: 'The invoice keeps its number and stays on the list. Its bookings can go on a new invoice.', save: 'Make the credit note', cancel: shut, done: redraw, send: (x) => sendCost('/api/hotel-invoices/step', { ...x, id: i.id, step: 'credit' }) }); whoField(R.who); });
  if (may && i.state === 'draft') button('Drop the draft', false, () => { const R = reasonForm(u, { title: 'Drop this draft', hint: 'Its bookings can go on another draft. No number is used.', save: 'Drop it', cancel: shut, done: redraw, send: (x) => sendCost('/api/hotel-invoices/step', { ...x, id: i.id, step: 'drop' }) }); whoField(R.who); });
  p.body.append(row, u); if (!may) p.body.append(note('Your role reads invoices and does not make them.')); p.body.append(mustRead(esc(i.notes.not_sent)), mustRead(esc(i.notes.not_covered)));

  const done = [[i.drafted_on, `${whoName(i.drafted_by)} made the draft`], i.dropped_on && [i.dropped_on, `${whoName(i.dropped_by)} dropped it: ${i.dropped_why}`], i.invoice_day && [i.invoice_day, `${whoName(i.numbered_by)} gave it the number ${i.no}`], i.sent_on && [i.sent_on, `sent${i.sent_how ? `, ${i.sent_how}` : ''}, on the word of ${whoName(i.sent_by)}`], ...i.payments.map((x) => [x.paid_on, `${aed(x.amount)} paid for ${bookings(x.bookings)}${x.reference ? `, reference ${x.reference}` : ''}`]), i.credited && [i.credited_on, `${whoName(i.credited_by)} made credit note ${i.credit_no}, ${aed(i.credit)}: ${i.credit_why}`]].filter(Boolean);
  const p5 = panel('What was done', null, 'invoice-history'); p5.panel.classList.add('hi-noprint'); root.append(p5.panel); const ul = el('ul', 'c-checks'); ul.innerHTML = done.map(([on, w]) => `<li data-fx="keep"><b>${esc(dayStr(on))}</b>: ${esc(w)}</li>`).join(''); p5.body.append(ul);
  return { title: i.no ? `${i.no}, ${i.account}` : `Draft for ${i.account}` };
}
