/* A RECEIPT FOR A HAND-IN, AND THE LIST TO SIGN: the two papers of the cash desk.
   ─────────────────────────────────────────────────────────────────────────
   Until 2026-12-28 a driver who handed cash in left with nothing: the only
   receipt was a text, switched off by default (docs/RUN-PLAN.md, finding M4).
   Each hand-in now has a number of its own (cash_receipt, sql/schema_v184.sql),
   given by the database at the save and never used twice, so a number missing
   from a row of papers means something.

   ONE PAPER, ANY WIDTH. A receipt is 72 mm wide: it fits an 80 mm receipt
   printer as it is, and on an ordinary printer each one takes an A6 page. It
   can be printed again at any time and says the same; one that was taken back
   says so in words, because the paper may still be in somebody's hand.

   The page's own name, menu and buttons stay off the paper (app.css, .cx-). */
import { el, esc, note, loading, dayStr, countOf } from './ui.js';
import { href } from './data.js';
import { read, aed, whoName, monthName } from './cost_ui.js';

const STYLE = 'cx-page-size';
/* A paper is read in another year: its day carries the year. */
const fullDay = (d) => `${Number(d.slice(8))} ${monthName(d)}`;
/** The size of the paper (in millimetres: A6 is no word that CSS knows, and
    a browser given it prints a full letter page), in the document only while this page is on it. */
export function paper(host, size) {
  let st = document.getElementById(STYLE); if (!st) { st = el('style'); st.id = STYLE; document.head.append(st); }
  st.textContent = `@media print{@page{size:${size};margin:6mm}}`;
  const off = () => { if (host.isConnected) return; if (document.getElementById(STYLE) === st) st.remove(); removeEventListener('hashchange', later); removeEventListener('beforeprint', off); };
  const later = () => setTimeout(off, 0); addEventListener('hashchange', later); addEventListener('beforeprint', off);
}
export const receiptHref = (entry) => href('cash-day', 'receipt', entry);
/** A receipt's number, as a link that opens the paper. */
export const receiptLink = (e) => (e.receipt_no == null ? '' : `<a class="lnk g-nw" href="${esc(receiptHref(e.id))}">Receipt ${esc(e.receipt_no)}</a>`);

export function receiptHtml(r) {
  const row = (k, v) => (v ? `<dt>${esc(k)}</dt><dd>${v}</dd>` : '');
  return `<article class="cx-receipt cx-paper" data-no="${esc(r.no)}">
    <h3>Receipt ${esc(r.no)}</h3><p class="cx-for">Cash handed in by a driver</p>
    <p class="cx-amount">${esc(aed(r.amount))}</p>
    <dl>${row('From', esc(r.name || 'a driver with no name on record'))}${row('Company', esc(r.fleet_name || ''))}${row('Day', esc(fullDay(r.on)))}${row('Paid in', r.settles_via === 'cash' || !r.settles_via ? 'cash' : esc(String(r.settles_via).replace(/_/g, ' ')))}${row('Taken by', esc(whoName(r.entered_by)))}${row('Written', esc(`${fullDay(r.typed.slice(0, 10))}, ${r.typed.slice(11)}`))}</dl>
    ${r.taken_back_by ? `<p class="cx-void"><b>This receipt does not count any more.</b> ${esc(whoName(r.taken_back_by))} took the entry back: ${esc(r.taken_back_why || 'no reason is on record')}</p>` : ''}
    <div class="cx-signs"><span>Driver</span><span>Cash desk</span></div></article>`;
}
const buttons = (back, words, extra = '') => {
  const bar = el('div', 'depactions cx-noprint'); const b = el('button', 'btn primary', 'Print'); b.type = 'button'; b.onclick = () => window.print(); bar.append(b);
  const s = el('span'); s.innerHTML = `${extra}<a class="btn" href="${esc(back)}">${esc(words)}</a>`; bar.append(...s.children); return bar;
};

/** One receipt (`entry`) or every receipt of a day (`day`), as they print. */
export async function renderReceipts(root, { day = null, entry = null }) {
  loading(root); let d;
  try { d = await read(`/api/cash/receipts?${new URLSearchParams(entry ? { entry } : { day })}`); } catch (e) {
    if (e?.name === 'WithheldError') throw e; root.innerHTML = '';
    root.append(note(/^404/.test(e.message) ? 'That entry has no receipt. Only cash that a driver handed in has one.' : `The receipts could not be read: ${e.message}`, 'err'));
    const s = el('p'); s.innerHTML = `<a class="lnk" href="${esc(href('cash-day', day))}">Open the cash of one day</a>`; root.append(s); return { title: 'Receipts' };
  }
  if (!root.isConnected) return null; root.innerHTML = ''; paper(root, '105mm 148mm'); const list = d.receipts; const n = list.length;
  const title = entry ? `Receipt ${list[0].no}` : `Receipts of ${dayStr(d.day)}`;
  const top = el('p', 'cap cx-noprint', esc(entry ? 'The receipt as it prints. It can be printed again at any time.' : n ? `${countOf(n, 'receipt')}, ${aed(list.reduce((a, r) => a + r.amount, 0))} in all. Each one prints on a paper of its own.` : `No cash was handed in on ${dayStr(d.day)}, so there is no receipt.`)); top.dataset.fx = 'keep';
  const bar = buttons(href('cash-day', d.day), `Cash of ${dayStr(d.day)}`, entry ? `<a class="btn" href="${esc(href('cash-day', d.day, 'receipts'))}">All receipts of that day</a>` : ''); if (!n) bar.firstChild.remove();
  const papers = el('div', 'cx-papers'); papers.dataset.panel = 'receipts'; papers.innerHTML = list.map(receiptHtml).join(''); root.append(top, bar, papers);
  return { title };
}

/** The list a person walks round with: who holds what, an empty box for the
    amount and one to sign in. Its photo is the one picture of the save. */
export function renderSheet(root, d) {
  root.innerHTML = ''; paper(root, 'A4'); const rows = d.rows.filter((r) => r.holds > 0);
  const top = el('p', 'cap cx-noprint', esc(rows.length ? 'Print it, let each driver sign beside the amount, then take one picture of it for the save.' : 'No driver holds cash of the last 30 days, so the list is empty.')); top.dataset.fx = 'keep';
  const bar = buttons(href('cash-day', d.day), `Cash of ${dayStr(d.day)}`); if (!rows.length) bar.firstChild.remove(); root.append(top, bar); if (!rows.length) return { title: 'The list to sign' };
  const s = el('section', 'cx-sheet cx-paper'); s.dataset.panel = 'cash-sheet';
  s.innerHTML = `<h3>Cash handed in on ${esc(fullDay(d.day))}</h3><p>${esc(countOf(rows.length, 'driver'))} ${rows.length === 1 ? 'holds' : 'hold'} at most ${esc(aed(d.holds))}.</p>
    <table><thead><tr><th scope="col">Driver</th><th scope="col" class="num">Holds at most</th><th scope="col">Handed in, AED</th><th scope="col">Driver signs</th></tr></thead>
    <tbody>${rows.map((r, i) => `<tr><td><span class="cx-n">${i + 1}</span> ${esc(r.name || 'no name on record')}</td><td class="num">${esc(aed(r.holds))}</td><td class="cx-blank"></td><td class="cx-blank"></td></tr>`).join('')}</tbody>
    <tfoot><tr><td>Total</td><td class="num">${esc(aed(d.holds))}</td><td class="cx-blank"></td><td></td></tr></tfoot></table>
    <div class="cx-signs"><span>Taken by, name</span><span>Signature</span></div>`;
  root.append(s); return { title: 'The list to sign' };
}
