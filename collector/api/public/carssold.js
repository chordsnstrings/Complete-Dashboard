/* FINANCE › CARS SOLD — what each sale won or lost against the books.
   ─────────────────────────────────────────────────────────────────────────
   docs/MASTER-PLAN.md Stage 10; api/car_sales.js. There was no mockup.

   A car is bought once and paid for over years: each month takes a little of
   its price off the profit (Stage 7). On the day it is sold the books still
   hold some of that price, and the buyer pays more or less than that. The
   difference is the gain or loss, and it is a line of its own on the Income
   Statement. This page is that line taken apart, sale by sale, for the same
   dates, and its total IS that line: the server works both out once.

   It holds no form. A sale is recorded on Record › Car file, corrected on the
   car's own page, and never deleted: a wrong one stays at the bottom here with
   who took it back and why. */
import { el, esc, panel, note, loading, tableFrom, foldRows, countOf, verdict, glance, glanceBand, pageFoot, entity, statement, signedMoney, pill } from './ui.js';
import { href, q, windowLabel } from './data.js';
import { aed, cap1, plainDays, mustRead, monthName, whoName } from './cost_ui.js';
import { dayY, mayHold, mayApproveCar } from './car_ui.js';
import { canOpenView } from './access.js';
import { small, lnk } from './company_ui.js';
import { T } from './terms.js';

const none = (t) => `<span class="ent-off">${esc(t)}</span>`;
const add = (list, k) => list.reduce((a, x) => a + Math.round((x[k] || 0) * 100), 0) / 100;
/* A gain is good and a loss is not, and the word says it too. */
const gainHtml = (v) => `<b${v < 0 ? ' style="color:var(--sem-neg)"' : ''}>${esc(signedMoney(v))}</b>${small(v < 0 ? 'loss' : v > 0 ? 'gain' : 'neither')}`;

/** The page's first sentence. */
export function salesLine(d, when) {
  const n = d.sales.length;
  if (!n) return `${when}: no car was sold.${d.left.length ? ` ${countOf(d.left.length, 'car')} left us without a sale.` : ''}`;
  const open = d.sales.filter((s) => s.gain == null).length; const g = add(d.sales, 'gain');
  if (open === n) return `${when}: ${countOf(n, 'car')} ${n === 1 ? 'was' : 'were'} sold. What ${n === 1 ? 'it' : 'they'} won or lost is not known yet.`;
  return `${when}: ${countOf(n, 'car')} ${n === 1 ? 'was' : 'were'} sold, ${open ? `and the ${n - open === 1 ? 'one' : n - open} that can be judged` : 'and'} ${g < 0 ? `lost ${aed(-g)} against` : g > 0 ? `won ${aed(g)} over` : 'came to exactly'} the books.`;
}

export async function renderCarsSold(root) {
  root.innerHTML = ''; const { band, vHost, tilesHost } = glanceBand(root); loading(tilesHost);
  let d; try { d = await q('/api/cars/sales'); } catch (e) { if (e?.name === 'WithheldError') throw e; tilesHost.innerHTML = ''; band.append(note(`The sales could not be read: ${e.message}`, 'err')); return; }
  if (!root.isConnected) return;
  const when = d.whole_months && d.from.slice(0, 7) === d.to.slice(0, 7) ? monthName(`${d.from.slice(0, 7)}-01`) : windowLabel();
  const S = d.sales; const line = d.line; const known = S.filter((s) => s.worth != null); const judged = S.filter((s) => s.gain != null).length;
  verdict(vHost, { claim: salesLine(d, when) });
  tilesHost.innerHTML = '';
  glance(tilesHost, [
    { key: 'cs-line', label: T.CAR_SALES, ...(line?.value != null ? { value: signedMoney(line.value) } : { na: line ? cap1(plainDays(line.absent_reason || 'not known yet')) : 'no car was sold in these dates' }), sub: 'the line on the Income Statement', hero: true },
    { key: 'cs-n', label: 'Cars sold', value: String(S.length), sub: `${d.ever} since the start` },
    { key: 'cs-price', label: 'Sold for', ...(S.length ? { value: aed(add(S, 'price')) } : { na: 'no car was sold in these dates' }), sub: 'without VAT' },
    { key: 'cs-worth', label: 'Worth in our books', ...(known.length ? { value: aed(add(known, 'worth')) } : { na: S.length ? 'not known for any of them' : 'no car was sold in these dates' }), sub: known.length < S.length ? `for ${known.length} of the ${S.length}` : S.some((s) => s.late) ? 'on the day beside each' : 'on the day each was sold' }]);

  if (d.waiting.length) band.append(mustRead(`${countOf(d.waiting.length, 'sale')} ${d.waiting.length === 1 ? 'waits' : 'wait'} for a second person: ${d.waiting.map((w) => `${esc(w.plate)} for ${esc(aed(w.price))}`).join(', ')}.${mayApproveCar() && canOpenView('record-car') ? ` <a class="lnk" href="${href('record-car')}">Open the list to approve</a>.` : ''}`, 'c-says'));

  const A = panel('Every sale', `Price, less what the car was worth in our books that day, less what it cost to sell`, 'cs-sales'); root.append(A.panel);
  if (!S.length) A.body.append(note(d.ever ? 'No car was sold in these dates. Choose a longer time to see the others.' : 'No sale has been recorded yet.'));
  else {
    const t = tableFrom(S, [
      { label: 'Car', key: 'plate', render: (s) => `${entity('vehicle', s.plate, s.plate)}${s.name ? small(esc(s.name)) : ''}` },
      { label: 'Sold', key: 'on', render: (s) => `<span class="g-nw">${esc(dayY(s.on))}</span>${s.late ? small(`counts in ${esc(s.month_name)}`) : ''}` },
      { label: 'Bought by', key: 'buyer', render: (s) => (s.buyer ? esc(s.buyer) : none('not written down')) },
      { label: 'Sold for', key: 'price', num: true, render: (s) => esc(aed(s.price)) },
      { label: 'Worth in our books', key: 'worth', num: true, render: (s) => (s.worth == null ? none('not known') : `${esc(aed(s.worth))}${s.late ? small(`on ${esc(dayY(s.worth_day))}`) : ''}`) },
      { label: 'Cost of selling', key: 'costs', num: true, render: (s) => (s.costs ? esc(aed(s.costs)) : none('none')) },
      { label: 'Gain or loss', key: 'gain', num: true, sortValue: (s) => s.gain, render: (s) => (s.gain == null ? none('not yet') : gainHtml(s.gain)) },
      ...(judged < S.length ? [{ label: 'Why not yet', key: 'missing_text', render: (s) => (s.gain == null ? esc(plainDays(cap1(s.missing_text || ''))) : '') }] : []),
      { label: 'Entered by', key: 'by', render: (s) => `${esc(whoName(s.by))}${small([s.receipt_sha ? `<a class="lnk" href="/api/ledger/receipt/${esc(s.receipt_sha)}" target="_blank" rel="noopener">sale paper</a>` : s.no_proof_why ? `no picture: ${esc(s.no_proof_why)}` : '', s.approved_by ? `approved by ${esc(whoName(s.approved_by))}` : ''].filter(Boolean).join(', '))}` },
    ], { cards: true, cardLead: 'plate', sortable: true, sortId: 'cars-sold', foot: S.length > 1 ? { price: aed(add(S, 'price')), worth: known.length ? aed(add(known, 'worth')) : '', costs: aed(add(S, 'costs')), gain: judged ? `${signedMoney(add(S, 'gain'))}${judged < S.length ? ` for ${judged} of ${S.length}` : ''}` : '' } : null });
    foldRows(A.body, t, { shown: 15, total: S.length, noun: 'sale', key: 'cars-sold' });
    if (S.some((s) => s.late)) A.body.append(mustRead('A sale that was typed after its month was closed counts in the first month that was still open. The closed month already holds what the car lost in value up to its last day, so the worth is taken on that day.', 'cap'));
    if (mayHold()) A.body.append(mustRead('A wrong sale is corrected on the car\u2019s own page, under Ownership and finance.', 'cap'));
  }

  if (line) {
    const B = panel('How it reaches the Income Statement', 'The same dates and the same figure', 'cs-join'); root.append(B.panel); const other = add(d.other_costs, 'value');
    /* A bill for selling a car counts when it comes, and the gain when the price
       is approved. Between the two these lines did not add up to the total. */
    const early = S.filter((s) => s.gain == null && s.costs);
    B.body.append(statement([
      { kind: 'line', label: 'Gain or loss on the sales above', ...(judged ? { value: signedMoney(add(S, 'gain')), note: judged < S.length ? `${judged} of the ${S.length}; the others are not known yet` : '' } : { na: S.length ? 'not known yet' : 'no car was sold in these dates' }) },
      ...(early.length ? [{ kind: 'line', label: `Less the cost of selling ${countOf(early.length, 'car')} with no gain or loss yet`, value: aed(-add(early, 'costs')), note: early.map((s) => s.plate).join(', ') }] : []),
      ...(other ? [{ kind: 'line', label: `Less the cost of selling ${countOf(d.other_costs.length, 'car')} not sold in these dates`, value: aed(-other), note: d.other_costs.map((c) => c.plate).join(', ') }] : []),
      { kind: 'total', label: T.CAR_SALES, ...(line.value == null ? { na: cap1(plainDays(line.absent_reason || 'not known yet')) } : { value: signedMoney(line.value), note: line.aside ? `${countOf(line.aside, 'sale')} set aside with a reason` : '' }) }]));
    if (canOpenView('income')) B.body.append(mustRead(`On the ${lnk('income', null, T.INCOME_STATEMENT)} it is the last line before ${esc(T.OPERATING_PROFIT)}, after the office.`, 'cap'));
  }

  if (d.left.length) {
    const C = panel('Left us without a sale', 'Given back, or written off', 'cs-left'); root.append(C.panel);
    C.body.append(tableFrom(d.left, [
      { label: 'Car', key: 'plate', render: (c) => `${entity('vehicle', c.plate, c.plate)}${c.name ? small(esc(c.name)) : ''}` },
      { label: 'How', key: 'label', render: (c) => pill(c.label, c.kind === 'written_off' ? 'warn' : null) }, { label: 'On', key: 'on', render: (c) => `<span class="g-nw">${esc(dayY(c.on))}</span>` },
      { label: 'What happened', key: 'why', render: (c) => esc(c.why || '') },
      { label: 'Worth in our books', key: 'worth', num: true, render: (c) => (c.not_ours ? none('not ours to lose') : c.worth == null ? none('not known') : esc(aed(c.worth))) }], { cards: true, cardLead: 'plate' }));
    if (d.left.some((c) => c.worth)) C.body.append(mustRead('What a written-off car was still worth is on no line of the Income Statement, because what an insurance company pays for it is recorded nowhere yet.', 'cap'));
  }
  if (d.taken_back.length) {
    const D = panel('Corrected or taken back', 'Every time, whatever the dates above. Nothing here is counted', 'cs-back'); root.append(D.panel);
    foldRows(D.body, tableFrom(d.taken_back, [
      { label: 'Car', key: 'plate', render: (c) => (c.plate ? entity('vehicle', c.plate, c.plate) : none('no plate')) }, { label: 'What was recorded', key: 'label', render: (c) => `${esc(c.label)} on ${esc(dayY(c.on))}${c.price != null ? ` for ${esc(aed(c.price))}` : ''}${c.buyer ? small(`to ${esc(c.buyer)}`) : ''}` },
      { label: 'By', key: 'entered_by', render: (c) => esc(whoName(c.entered_by)) }, { label: 'Then', key: 'corrected', render: (c) => `${pill(c.corrected ? 'Corrected' : 'Taken back', null)}${small(`${esc(whoName(c.taken_by))}, ${esc(dayY(c.taken_on))}`)}` }, { label: 'Why', key: 'why', render: (c) => esc(String(c.why || '').replace(/^Corrected: /, '')) }], { cards: true, cardLead: 'plate' }), { shown: 10, total: d.taken_back.length, noun: 'entry', key: 'cars-sold-back' });
  }
  pageFoot({ basis: 'What a car is worth in our books is its price less an equal part for every day we had it, by the rules on Record, Car file. It is not what a buyer would pay.' }, root);
}
