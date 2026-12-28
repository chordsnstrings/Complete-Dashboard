/* FINANCE › INCOME STATEMENT (REV1, docs/REVAMP-PLAN.md R1)
   ─────────────────────────────────────────────────────────────────────
   The operator, 2026-12-25: "Net Revenue and income statement. Let's make all
   numbers name the same." The audit of 2026-12-24 found no page that answers
   "did we make money?": no income statement, no Cost of Revenue, no Gross
   Profit, and the fleet's revenue after commission under eight names.

   This page reads GET /api/finance/income-statement, whose Net Revenue is
   Where the money is's own figure (one function, whereStatement), and lays it
   out as an accountant reads one: Gross Revenue, Platform Commission, Tips,
   Tolls (Salik), Refunds & Adjustments, Net Revenue; then Cost of Revenue line
   by line and Gross Profit. A line that cannot be measured reads — with its
   true reason beside it, never AED 0.00; "at least" and "at most" are words.
   Every label is from ./terms.js. */
import { el, esc, panel, loading, note, tableFrom, statement, money, signedMoney, glance, glanceBand, bandTiles, pageFoot } from './ui.js';
import { q, windowLabel, href, hrefFilter } from './data.js';
import { T, DEF } from './terms.js';
import { canOpenView } from './access.js';
import { afterCharging } from './finlines.js';
import { dubaiDay } from './tz.js';

const PLATFORM = { uber: 'Uber', bolt: 'Bolt', yango: 'Yango', hotel: 'Hotel' };
const aed = (v) => (v == null ? '—' : money(v, 'AED'));
/* Said before a profit that is not final: a day Uber never stated is in it, on
   a named person's word (estimate_reason, api/where_money_routes.js). */
const sure = (p) => `${p?.estimate ? 'estimate ' : ''}${p?.at_least ? 'at least ' : ''}`;
const COST = { charging: T.CHARGING_COST, driver_pay: T.DRIVER_PAY, salik_paid: T.SALIK_PAID };
const OPS = { vehicle: T.CAR_COSTS, employment: T.EMPLOYMENT_COSTS, fees: T.FEE_COSTS, office: T.OFFICE_COSTS, car_sales: T.CAR_SALES };
/* A cost line's figure, and beside it whether that is all of it: a line that is
   part of its cost says so before it says what it holds (Stage 3,
   api/cost_statement.js). */
/* A gain is no cost and a loss is one: that line says its own sign, and is not
   introduced by "Less" (Stage 10). */
const figure = (l) => (l.value == null ? '\u2014' : l.key === 'car_sales' ? signedMoney(l.value) : `${l.at_most ? 'at most ' : l.at_least ? 'at least ' : ''}${aed(l.value)}`);
const standing = (l) => (l.value == null ? l.absent_reason : [l.state && l.state !== 'complete' ? `${l.state_text[0].toUpperCase()}${l.state_text.slice(1)}.` : '', l.note || ''].filter(Boolean).join(' '));

export async function renderIncome(root) {
  root.innerHTML = '';
  loading(root);
  let d;
  try {
    d = await q('/api/finance/income-statement');
  } catch (e) {
    root.innerHTML = '';
    root.append(note(`The ${T.INCOME_STATEMENT} could not be read: ${String(e.message || e)}`, 'bad'));
    return;
  }
  root.innerHTML = '';
  const lines = d.cost_of_revenue?.lines || [];
  const line = (k) => lines.find((l) => l.key === k) || {};
  const gp = d.gross_profit || {};
  /* Only while somebody is an investor (api/investor.js): the total for every
     driver, what investors keep of it, and what they owe the company. With
     none the answer has no such key and the page has no such line. */
  const inv = d.investors || null;
  const invOf = (b) => { const x = (inv?.by_platform || []).find((y) => y.platform === b.platform); return x ? x.net_revenue : 0; };
  const minus = (v) => (v == null ? null : v === 0 ? 0 : -v);

  /* ── 00 the answer: what came in, what the fleet kept, what it made ── */
  const tiles = [
    { label: T.GROSS_REVENUE, value: aed(d.gross_revenue), who: false, key: 'inc-gross', sub: 'what riders and hotels were charged' },
    { label: T.PLATFORM_COMMISSION, value: d.platform_commission == null ? null : aed(d.platform_commission), who: false, key: 'inc-commission',
      na: d.platform_commission == null ? (d.net_revenue_absent_reason || 'not measured for these dates') : null,
      sub: Number(d.gross_revenue) && d.platform_commission != null ? `${(Math.abs(d.platform_commission) / d.gross_revenue * 100).toFixed(1)}% of ${T.GROSS_REVENUE}` : null },
    d.net_revenue == null
      ? { label: T.NET_REVENUE, value: null, na: d.net_revenue_absent_reason, hero: true, who: false, key: 'inc-net' }
      : { label: T.NET_REVENUE, value: aed(d.net_revenue), hero: true, who: false, key: 'inc-net', sub: inv ? `${T.NET_REVENUE_ALL} ${aed(inv.net_revenue_all_drivers)}, less ${aed(inv.net_revenue)} that ${inv.people} investor driver${inv.people === 1 ? ' keeps' : 's keep'}` : 'after commission, with tips, tolls and refunds' },
    ...(inv ? [inv.fees?.value == null ? { label: T.INVESTOR_FEES, value: null, na: inv.fees?.absent_reason, who: false, key: 'inc-investor-fees' }
      : { label: T.INVESTOR_FEES, value: `${inv.fees.at_least ? 'at least ' : ''}${aed(inv.fees.value)}`, who: false, key: 'inc-investor-fees', sub: inv.fees.note }] : []),
    line('charging').value == null
      ? { label: T.CHARGING_COST, value: null, na: line('charging').absent_reason, who: false, key: 'inc-charging' }
      : { label: T.CHARGING_COST, value: `${line('charging').at_most ? 'at most ' : ''}${aed(line('charging').value)}`, who: false, key: 'inc-charging',
        sub: line('charging').sessions ? `${Number(line('charging').sessions).toLocaleString('en-US')} session${line('charging').sessions === 1 ? '' : 's'}, VAT included; who paid is not split` : line('charging').note },
    gp.value == null
      ? { label: T.GROSS_PROFIT, value: null, na: gp.absent_reason, who: false, key: 'inc-gp' }
      : { label: T.GROSS_PROFIT, value: `${sure(gp)}${aed(gp.value)}`, who: false, key: 'inc-gp',
        sub: gp.estimate ? gp.estimate_reason : d.gross_margin_pct != null ? `${T.GROSS_MARGIN} ${d.gross_margin_pct}%` : DEF[T.GROSS_PROFIT] },
  ];
  const reasons = Object.fromEntries(tiles.filter((t) => t.na).map((t) => [t.label, t.na]));
  const AKB = glanceBand(root, windowLabel());
  glance(AKB.tilesHost, bandTiles(tiles, { reasons }).tiles);

  /* ── 01 the statement, one column per platform and a total ───────── */
  const by = d.by_platform || [];
  const cols = [{ label: 'Line', key: 'line' }, ...by.map((b) => ({ label: PLATFORM[b.platform] || b.platform, key: b.platform, num: true })),
    { label: 'Total, AED', key: 'total', num: true }];
  const row = (label, f, total, kind = 'line') => {
    const o = { line: label, kind };
    for (const b of by) { const v = f(b); o[b.platform] = v === undefined ? '' : v == null ? '—' : aed(v); }
    o.total = total === undefined ? '' : total == null ? '—' : aed(total);
    return o;
  };
  const atLeast = (b, v) => (v != null && b.tips_tolls_at_least_reason ? `at least ${aed(v)}` : undefined);
  const stmt = [
    row(T.GROSS_REVENUE, (b) => b.gross_revenue, d.gross_revenue),
    row(`Less ${T.PLATFORM_COMMISSION}`, (b) => b.platform_commission, d.platform_commission),
    row(`Plus ${T.TIPS}`, (b) => b.tips, d.tips),
    row(`Plus ${T.TOLLS}`, (b) => b.tolls, d.tolls),
    row(`Plus ${T.REFUNDS}`, (b) => b.refunds ?? null, d.refunds),
    ...(inv ? [
      row(T.NET_REVENUE_ALL, (b) => b.net_revenue, inv.net_revenue_all_drivers, 'total'),
      row(`Less ${T.INVESTOR_REVENUE}`, (b) => minus(invOf(b)), minus(inv.net_revenue)),
      row(T.NET_REVENUE, (b) => (b.net_revenue == null || invOf(b) == null ? null : Math.round((b.net_revenue - invOf(b)) * 100) / 100), d.net_revenue, 'total'),
      row(`Plus ${T.INVESTOR_FEES}`, () => undefined, inv.fees?.value ?? null),
    ] : [row(T.NET_REVENUE, (b) => b.net_revenue, d.net_revenue, 'total')]),
  ];
  for (const r of stmt) for (const b of by) {
    const al = (r.line === `Plus ${T.TIPS}` && atLeast(b, b.tips)) || (r.line === `Plus ${T.TOLLS}` && atLeast(b, b.tolls));
    if (al) r[b.platform] = al;
    if (al) r.total = r.total && r.total !== '—' ? `at least ${r.total.replace(/^at least /, '')}` : r.total;   // as Where the money is says it: a part that is a floor makes the total one
    if (r.line === `Plus ${T.TOLLS}` && b.tolls == null && b.tolls_absent_reason) r[b.platform] = 'in refunds';
  }
  const p1 = panel(`${T.INCOME_STATEMENT}: from ${T.GROSS_REVENUE} to ${T.NET_REVENUE}`,
    `Each platform on its own terms, then the total. ${DEF[T.NET_REVENUE]}`, 'income-statement');
  p1.body.append(tableFrom(stmt, cols.map((c) => ({ ...c, render: (r) => (c.key === 'line'
    ? (r.kind === 'total' ? `<b>${esc(r.line)}</b>` : esc(r.line))
    : (r.kind === 'total' ? `<b>${esc(r[c.key] ?? '')}</b>` : esc(r[c.key] ?? ''))) })), { compact: true }));
  const why = el('ul', 'where-basis');
  /* The tiles carry a few words; the whole definition is here (they were cut off with a "…"). */
  for (const k of [T.GROSS_REVENUE, T.PLATFORM_COMMISSION]) why.append(el('li', 'dim', `${esc(k)}: ${esc(DEF[k])}`));
  const files = by.filter((b) => b.refunds != null).map((b) => PLATFORM[b.platform] || b.platform);
  if (files.length && files.length < by.length) why.append(el('li', 'dim', `Refunds: only ${esc(files.join(' and '))} ${files.length === 1 ? 'files' : 'file'} them.`));
  for (const b of by) {
    const name = PLATFORM[b.platform] || b.platform;
    if (b.absent_reason) why.append(el('li', 'dim', `${esc(name)}: ${esc(b.absent_reason)}`));
    const tt = b.tips_tolls_absent_reason || b.tips_tolls_at_least_reason || b.tolls_absent_reason;
    if (tt) why.append(el('li', 'dim', `${esc(name)} ${esc(T.TIPS.toLowerCase())} and tolls: ${esc(tt)}`));
    if (b.basis) why.append(el('li', 'dim', `${esc(name)}: ${esc(b.basis)}`));
  }
  if (inv) {
    why.append(el('li', 'dim', `${esc(T.INVESTOR_REVENUE)}: ${esc(inv.people)} ${inv.people === 1 ? 'driver' : 'drivers'} on the days their category is Investor. ${esc(DEF[T.INVESTOR_REVENUE])}`));
    why.append(el('li', 'dim', `${esc(T.INVESTOR_FEES)}: ${esc(inv.fees?.value == null ? inv.fees?.absent_reason || '' : inv.fees.note || '')}`));
  }
  if (why.children.length) p1.body.append(why);
  root.append(p1.panel);

  /* ── 02 below Net Revenue: Cost of Revenue and Gross Profit ───────── */
  const p2 = panel(`${T.COST_OF_REVENUE} and ${T.GROSS_PROFIT}`,
    `${DEF[T.COST_OF_REVENUE]} A cost FleetMirror does not hold reads — with the reason, never AED 0.00.`, 'income-cost');
  const crows = [
    { line: T.NET_REVENUE, value: aed(d.net_revenue), why: d.net_revenue_absent_reason || '', kind: 'total' },
    ...(inv ? [{ line: `Plus ${T.INVESTOR_FEES}`, value: inv.fees?.value == null ? '—' : `${inv.fees.at_least ? 'at least ' : ''}${aed(inv.fees.value)}`,
      why: inv.fees?.value == null ? inv.fees?.absent_reason : inv.fees.note, kind: 'line' }] : []),
    /* Money received for unauthorized trips: under Net Revenue and in Gross
       Profit, never inside a platform's figures (api/where_money_routes.js). */
    ...(d.recovered_trips ? [{ line: `Plus ${T.RECOVERED_TRIPS}`, value: aed(d.recovered_trips.value),
      why: d.recovered_trips.value == null ? d.recovered_trips.absent_reason : d.recovered_trips.note, kind: 'line' }] : []),
    ...lines.map((l) => ({ line: `Less ${COST[l.key] || l.key}`, value: figure(l), why: standing(l), kind: 'line' })),
    /* Investor fees and recovered trips are in this sum when there are any, so
       the line and its reason say so; without them both are the words they
       always were. */
    ...(d.after_charging ? [{ line: afterCharging(d), value: `${d.after_charging.at_least ? 'at least ' : ''}${aed(d.after_charging.value)}`,
      why: line('charging').incomplete ? 'The charging cost above is not all in yet, so this is not final.' : afterCharging(d) !== T.AFTER_CHARGING ? 'The lines above, less the charging cost: the part that can be measured today.' : DEF[T.AFTER_CHARGING], kind: 'subtotal' }] : []),
    { line: T.GROSS_PROFIT, value: gp.value == null ? '—' : `${sure(gp)}${aed(gp.value)}`,
      why: gp.value == null ? gp.absent_reason : [d.gross_margin_pct != null ? `${T.GROSS_MARGIN} ${d.gross_margin_pct}%` : '', gp.estimate ? `It is ${gp.estimate_reason}` : ''].filter(Boolean).join('. '), kind: 'total' },
  ];
  /* As a statement and not a table of three columns: at 390 px the reason had a
     column 60 px wide and one line of it ran to a screen's height (the review
     of 2026-12-25). The same drawing as Where the money is. */
  const costTable = (rows) => statement(rows.map((r) => ({ label: r.line, value: r.value, note: r.why, kind: { total: 'total', subtotal: 'sub' }[r.kind] })));
  p2.body.append(costTable(crows));
  /* Where to go when a line is short. A month's total answers a whole month
     and nothing else, so a window that is not whole months says it. */
  const keep = (html) => { const p = el('p', 'cap', html); p.dataset.fx = 'keep'; p2.body.append(p); };
  const months = d.months || []; const short = [...lines, ...(d.operating_costs?.lines || [])].some((l) => (l.missing || []).length);
  if (months.length && !d.whole_months) {
    const m = months.find((x) => !x.whole)?.month; const [y, k] = m.split('-').map(Number);
    const last = `${m.slice(0, 8)}${String(new Date(Date.UTC(y, k, 0, 12)).getUTCDate()).padStart(2, '0')}`;
    keep(`These dates are not whole months, and a total typed for a month is used for whole months only.${last <= d.to || last < dubaiDay() ? ` <a href="${esc(hrefFilter('income', { period: null, from: m, to: last }))}">Show the whole month</a>` : ''}`);
  }
  if (short) keep(`<a href="${esc(href('missing', null, null, { month: months.at(-1)?.month }))}">What is missing, and whose job it is \u2192</a>`);
  root.append(p2.panel);

  /* ── below Gross Profit: what the company spends to run (Stage 3) ──── */
  const ops = d.operating_costs?.lines || []; const op = d.operating_profit || {};
  /* What a dirham of Net Revenue goes on. Only where both are measured. */
  const share = (v) => (v == null || !(d.net_revenue > 0) ? '' : `${(Math.abs(v) / d.net_revenue * 100).toFixed(1)}% of ${T.NET_REVENUE}`);
  const moved = (cm, k) => { const c = cm.changes.find((x) => x.key === k); return !c ? 'the same today' : c.now == null ? 'not measured today' : `today ${aed(c.now)}`; };
  if (ops.length) {
    const p4 = panel(`${T.OPERATING_COSTS} and ${T.OPERATING_PROFIT}`, `${DEF[T.OPERATING_COSTS]} ${T.OPERATING_PROFIT} is shown once every line is in and the month is closed.`, 'income-operating');
    p4.body.append(costTable([
      { line: T.GROSS_PROFIT, value: gp.value == null ? '\u2014' : `${sure(gp)}${aed(gp.value)}`, why: gp.value == null ? 'not measured: the reason is above' : '', kind: 'total' },
      ...ops.map((l) => ({ line: l.key === 'car_sales' ? T.CAR_SALES : `Less ${OPS[l.key] || l.key}`, value: figure(l), why: [l.incomplete ? '' : share(l.value), standing(l)].filter(Boolean).join('. '), kind: 'line' })),
      { line: T.OPERATING_PROFIT, value: op.value == null ? '\u2014' : `${sure(op)}${aed(op.value)}`,
        why: op.value == null ? op.absent_reason : [d.operating_margin_pct != null ? `${T.OPERATING_MARGIN} ${d.operating_margin_pct}%` : '', op.estimate ? op.estimate_reason : ''].filter(Boolean).join('. It is '), kind: 'total' },
      ...(d.ebitda ? [{ line: T.EBITDA, value: d.ebitda.value == null ? '\u2014' : `${sure(d.ebitda)}${aed(d.ebitda.value)}`, why: d.ebitda.absent_reason || DEF[T.EBITDA], kind: 'line' }] : []),
    ]));
    const say = (html) => { const p = el('p', 'cap', html); p.dataset.fx = 'keep'; p4.body.append(p); };
    if (ops.some((l) => l.key === 'car_sales') && canOpenView('cars-sold')) say(`Each car that was sold, and how its gain or loss is worked out, is on <a class="lnk" href="${href('cars-sold')}">Cars sold</a>.`);
    say('Not in it, on purpose: loan interest and corporate tax; and what drivers, insurers and hotels still owe, which is money to come and not a cost. What the cars lose in value is in Vehicle costs.');
    /* THE MONTH AS IT WAS CLOSED (Stage 9). Every figure on this page is
       today's: a platform can correct a day after the month is closed, and
       two Net Revenues for one month would be two answers to one question.
       What was kept at the close is said here, with what has moved, and the
       whole of it is on Month close. */
    const cm = d.closed_month; const one = months.length === 1 && d.whole_months && !d.fleet && !d.platform;
    if (cm) { const p5 = panel(`${cm.name} is closed`, cm.kept ? 'The figures on this page are today\u2019s. These were kept on the day it closed.' : null, 'income-closed'); const was = (v) => (v == null ? '\u2014' : aed(v));
      if (!cm.kept) p5.body.append(el('p', 'cap', 'No figures were kept when it closed, so what has moved since cannot be said.'));
      else { p5.body.append(statement([{ label: T.NET_REVENUE, value: was(cm.net_revenue), note: moved(cm, 'net_revenue') }, { label: T.GROSS_PROFIT, value: was(cm.gross_profit), note: `${cm.estimate_reason ? `${cm.estimate_reason}; ` : ''}${moved(cm, 'gross_profit')}` }, { label: T.OPERATING_PROFIT, value: was(cm.operating_profit), note: `${cm.estimate_reason ? 'an estimate, for the same reason; ' : ''}${moved(cm, 'operating_profit')}`, kind: 'total' }]));
        const p = el('p', 'cap', `${cm.changes.length ? `${cm.changes.length} ${cm.changes.length === 1 ? 'line has' : 'lines have'} moved since` : 'Nothing has moved since'}. <a href="${esc(href('month-close', cm.month.slice(0, 7)))}">Who closed it, and every line that moved \u2192</a>`); p.dataset.fx = 'keep'; p5.body.append(p); }
      root.append(p4.panel, p5.panel); }
    else if (one) say(`This month is not closed. <a href="${esc(href('month-close', months[0].month.slice(0, 7)))}">What is left before it can be closed \u2192</a>`);
    if (one) say(`<a href="/api/export/accountant.xlsx?month=${esc(months[0].month)}" download>The accountant\u2019s file for this month (Excel)</a>: this statement, every cost with its VAT and what each supplier is owed. No driver is named in it.`);
    if (!p4.panel.parentNode) root.append(p4.panel);
  }

  /* ── 03 the bridge: where this Net Revenue is now ─────────────────── */
  const p3 = panel(`Where this ${T.NET_REVENUE} is now`, 'The same figure, placed', 'income-bridge');
  p3.body.append(el('p', 'cap', `${esc(d.bridge?.note || '')} <a href="${esc(href('where'))}">Where the money is →</a>`));
  root.append(p3.panel);

  pageFoot({ colophon: [`${windowLabel()} · Dubai time`, `${T.NET_REVENUE} ${aed(d.net_revenue)}`] }, root);
}
