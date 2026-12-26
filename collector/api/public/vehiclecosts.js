/* FINANCE › VEHICLE COSTS — one line of the Income Statement, taken apart.
   ─────────────────────────────────────────────────────────────────────────
   docs/MASTER-PLAN.md section 4; api/cost_types.js. Leases, insurance,
   registration, the garage, fines, cleaning and the value the cars lost: by
   type, by month and by car. It is the statement's own answer, so the total here
   is the line there to the fils, and each car's amount is the one on Profit per
   car.

   Nothing is typed here. A bill is typed once, on Cost or supplier bill, on the
   car file or on a garage visit. */
import { el, esc, panel, note, loading, tableFrom, foldRows, countOf, verdict, glance, glanceBand, pageFoot, entity, fmt } from './ui.js';
import { href, q, windowLabel } from './data.js';
import { aed, cap1, plainDays, mustRead, monthName, mayRecordCost } from './cost_ui.js';
import { lnk, small, linkBtn } from './company_ui.js';
import { T } from './terms.js';

const share = (v, all) => (all ? `${Math.round((100 * v) / all)}%` : '\u2014');
const WHERE = { garage: 'from the garage visits', feed: 'read by the app', manual: 'typed as a bill' };
const whereFrom = (t) => (t.code === 'car_depreciation' ? 'worked out from the price on the car file' : WHERE[t.source] || '');

export async function renderVehicleCosts(root) {
  root.innerHTML = ''; const { band, vHost, tilesHost } = glanceBand(root); loading(tilesHost);
  let d; try { d = await q('/api/costs/vehicle'); } catch (e) { if (e?.name === 'WithheldError') throw e; tilesHost.innerHTML = ''; band.append(note(`The costs could not be read: ${e.message}`, 'err')); return; }
  if (!root.isConnected) return;
  const one = d.months.length === 1 ? monthName(d.months[0].month) : null; const when = windowLabel();
  const gaps = d.missing.filter((m) => m.kind !== 'not_closed'); const top = d.types[0]; const dear = d.cars.find((c) => c.ours);
  /* One gap is one kind of cost in one month, whatever number of bills it is. */
  const kinds = new Set(gaps.map((m) => m.category || m.text)).size;
  verdict(vHost, { claim: d.value == null ? `${when}: ${plainDays(d.absent_reason || 'no vehicle cost is recorded')}.` : `${when}: the cars cost ${aed(d.value)}${gaps.length ? ' so far' : ''}.${top && d.types.length > 1 ? ` The most went on ${top.label.toLowerCase()}, ${share(top.value, d.value)}.` : ''}`,
    ...(gaps.length ? { sub: `${countOf(gaps.length, 'thing')} ${gaps.length === 1 ? 'is' : 'are'} not in yet, so the real cost is higher.` } : {}) });
  tilesHost.innerHTML = '';
  const NA = d.absent_reason || 'nothing is recorded'; const mine = d.cars.filter((c) => c.ours);
  glance(tilesHost, [
    { key: 'vc-total', label: T.CAR_COSTS, ...(d.value == null ? { na: plainDays(NA) } : { value: aed(d.value) }), sub: gaps.length ? `${countOf(kinds, 'kind')} of cost ${kinds === 1 ? 'is' : 'are'} not complete: see Not in yet` : 'every bill is in', hero: true },
    { key: 'vc-each', label: 'A car, on average', ...(mine.length ? { value: aed(mine.reduce((a, c) => a + c.value, 0) / mine.length) } : { na: 'no cost is on a car' }), sub: `over the ${countOf(mine.length, 'car')} with a cost` },
    { key: 'vc-cars', label: 'Cars with a cost', value: fmt(mine.length), sub: `of ${countOf(d.fleet_cars, 'car')}` },
    { key: 'vc-dear', label: 'Highest cost', ...(dear ? { value: aed(dear.value) } : { na: 'no cost is on a car' }), sub: dear ? `${dear.plate}${dear.parts[0] ? `, mostly ${dear.parts[0].label.toLowerCase()}` : ''}` : '' }]);

  /* ── by type ────────────────────────────────────────────────────────── */
  if (d.types.length) {
    const A = panel('What it went on', 'Each type of cost, and where it comes from', 'vc-types'); root.append(A.panel);
    A.body.append(tableFrom(d.types, [
      { label: 'Type', key: 'label', render: (t) => `<b>${esc(t.label)}</b>${small(esc(whereFrom(t)))}` },
      { label: 'Entries', key: 'entries', num: true, render: (t) => esc(fmt(t.entries)) },
      { label: 'Cost', key: 'value', num: true, render: (t) => esc(aed(t.value)) },
      { label: 'Share', key: 'share', num: true, sortValue: (t) => t.value, render: (t) => esc(share(t.value, d.value)) },
    ], { cards: true, cardLead: 'label', sortable: true, sortId: 'vc-types', foot: { value: aed(d.value) } }));
    const say = [d.others ? `${aed(d.others)} more was paid by an insurer, a driver, a customer or a warranty. It is not in the total.` : '', d.undecided ? `${aed(d.undecided)} may be a driver\u2019s to pay. Nobody has decided yet, so it is counted here.` : ''].filter(Boolean);
    if (say.length) A.body.append(mustRead(esc(say.join(' ')), 'cap'));
  }

  /* ── by month ───────────────────────────────────────────────────────── */
  if (d.by_month.length > 1) {
    const B = panel('Month by month', 'A bill for a year is spread over the days it covers', 'vc-months'); root.append(B.panel);
    B.body.append(tableFrom([...d.by_month].reverse(), [
      { label: 'Month', key: 'month', render: (m) => `<b>${esc(m.name)}</b>${m.whole ? '' : small('only the chosen days')}` },
      { label: 'Cost', key: 'value', num: true, render: (m) => (m.value == null ? '\u2014' : esc(aed(m.value))) },
      { label: 'Most of it', key: 'most', render: (m) => { const [p] = [...m.parts].sort((a, b) => b.value - a.value); return p ? `${esc(p.label)}${small(esc(aed(p.value)))}` : '<span class="g-none">nothing recorded</span>'; } },
      { label: 'State', key: 'state', render: (m) => esc(m.closed ? 'closed' : m.state === 'complete' ? 'every bill is in' : 'not closed yet') },
    ], { cards: true, cardLead: 'month', foot: { value: aed(d.value) } }));
  }

  /* ── by car ─────────────────────────────────────────────────────────── */
  if (d.cars.length || d.no_car) {
    const C = panel('Car by car', 'The cars, and what is on no one car, come to the total', 'vc-cars-list'); root.append(C.panel);
    const rows = [...d.cars, ...(d.no_car ? [{ ...d.no_car, whole: true }] : [])];
    const t = tableFrom(rows, [
      { label: 'Car', key: 'plate', render: (c) => (c.whole ? `<b>On no one car</b>${small('a bill for the whole fleet')}` : c.ours ? `${entity('vehicle', c.plate, c.plate)}${small(esc(c.name || ''))}` : `<b>${esc(c.plate)}</b>${small('not a car on our list')}`) },
      { label: 'What it was for', key: 'parts', render: (c) => `<span data-fx="keep">${c.parts.map((p) => `${esc(p.label)} ${esc(aed(p.value))}`).join('<br>')}</span>` },
      { label: 'Cost', key: 'value', num: true, render: (c) => `<b>${esc(aed(c.value))}</b>` },
      { label: 'Share', key: 'share', num: true, sortValue: (c) => c.value, render: (c) => esc(share(c.value, d.value)) },
    ], { cards: true, cardLead: 'plate', sortable: true, sortId: 'vc-cars', foot: { value: aed(d.value) } });
    foldRows(C.body, t, { shown: 15, total: rows.length, noun: 'car', key: 'vc-cars' });
    C.body.append(mustRead(`What a car brought in against this is on ${lnk('profit-car', null, 'Profit per car')}.`, 'cap'));
  }

  /* ── what is missing ────────────────────────────────────────────────── */
  if (gaps.length) {
    const G = panel('Not in yet', 'The total grows when these are recorded', 'vc-missing'); root.append(G.panel);
    const ul = el('ul', 'c-checks'); ul.innerHTML = gaps.slice(0, 12).map((m) => `<li class="look" data-fx="keep">${esc(cap1(plainDays(m.text)))}</li>`).join(''); G.body.append(ul);
    if (gaps.length > 12) G.body.append(mustRead(`And ${fmt(gaps.length - 12)} more.`, 'cap'));
    G.body.append(el('p', null, `${linkBtn(href('missing', one ? d.months[0].month.slice(0, 7) : null), 'See what is missing', !mayRecordCost())} ${mayRecordCost() ? linkBtn(href('record-cost'), 'Record a cost', true) : ''}`));
  }
  pageFoot({ basis: `Every platform, whatever is chosen above. This is the ${T.CAR_COSTS} line of the Income Statement for the same dates. VAT is in it.` }, root);
}
