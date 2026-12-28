/* FINANCE › PROFIT PER DRIVER — what each driver brought in, less what
   their trips cost, and what is on nobody.
   ─────────────────────────────────────────────────────────────────────────
   docs/COMPANY-SYSTEM-PLAN.md 4.1; mockup new-profit-driver. Net Revenue and
   recovered trips, less charging, driver pay and the Salik the company bore.
   The last row is the Income Statement's own figures, line for line, and what
   no driver's row holds is a row of its own above it, so nothing is hidden in
   the difference (api/pay_routes.js /api/pay/profit).

   A profit with a missing line is not printed as a smaller one: the row says
   which line is missing, and the rest of it stands. Employment costs (visa,
   permit, insurance) are beside it, not inside it, as on the Income Statement.

   AN INVESTOR brings the company his fixed amount and nothing else. */
import { bound } from './finlines.js';
import { esc, panel, note, tableFrom, foldRows, glance, pageFoot, countOf, fmt, entity } from './ui.js';
import { href } from './data.js';
import { T } from './terms.js';
import { aed, cap1, mustRead } from './cost_ui.js';
import { askedMonth, begin, closedPage, lead, monthPick, near, none } from './pay_ui.js';

export async function renderProfitDriver(root) {
  const m = askedMonth(); const g = await begin(root, `/api/pay/profit${m ? `?month=${m}` : ''}`, 'Profit per driver'); if (!g) return;
  const { vHost, tilesHost, d } = g;
  if (d.shown === false) { await closedPage(root, g, d, { title: 'Profit per driver', shows: [`A driver at a time: ${T.NET_REVENUE}, their charging, their pay, the Salik left with the company, and their ${T.DRIVER_GROSS_PROFIT}`, 'What is on no driver', 'The total, which is the Income Statement\u2019s, line for line'], still: `The same lines for the whole company are on the <a class="lnk" href="${href('income')}">${T.INCOME_STATEMENT}</a>.` }); return; }
  const full = d.rows.filter((r) => r.profit != null && !r.investor).sort((a, b) => b.profit - a.profit); const lose = full.filter((r) => r.profit < 0); const gaps = d.rows.filter((r) => r.profit == null);
  lead(vHost, { claim: !d.rows.length ? `Nobody has a trip or a cost in ${d.month_name}.` : !full.length ? `Nobody we pay has a complete profit for ${d.month_name} yet.` : `${full[0].name} made the company the most in ${d.month_name}: ${near(full[0].profit)}.`,
    sub: !d.rows.length ? null : !full.length ? `${cap1(topReason(gaps))}. The lines that are known stand below.` : lose.length ? `${countOf(lose.length, 'driver')} cost more than they brought in.` : `Nobody with every line in cost more than they brought in${gaps.length ? `. ${countOf(gaps.length, 'driver')} ${gaps.length === 1 ? 'has' : 'have'} a line missing` : ''}.` });
  const gp = d.gross_profit; const h = (full.length - 1) / 2; const mid = full.length ? (full[Math.floor(h)].profit + full[Math.ceil(h)].profit) / 2 : null;
  glance(tilesHost, [
    { key: 'pd-gp', label: `${T.GROSS_PROFIT}, the company`, value: gp?.value == null ? null : `${bound(gp)}${near(gp.value)}`, na: gp?.value == null ? cap1(gp?.absent_reason || 'a line is missing') : null, sub: gp?.value == null ? null : gp.estimate ? gp.estimate_reason : 'the Income Statement\u2019s', href: href('income') },
    { key: 'pd-mid', label: `Median ${T.DRIVER_GROSS_PROFIT}`, value: mid == null ? null : near(mid), na: mid == null ? 'nobody has every line in' : null, sub: mid == null ? null : `of ${countOf(full.length, 'driver')} with every line in` },
    { key: 'pd-lose', label: 'Cost more than they brought in', value: full.length ? lose.length : null, na: full.length ? null : 'nobody has every line in', sub: full.length ? 'drivers' : null },
    { key: 'pd-gap', label: 'A line is missing', value: d.rows.length ? gaps.length : null, na: d.rows.length ? null : 'nobody is on the list', sub: gaps.length ? topReason(gaps) : d.rows.length ? 'every line is in' : null },
  ]);
  monthPick(root, d, 'profit-driver');
  const p = panel(`Every driver, ${d.month_name}`, d.over ? null : 'The month is not over: these are the days so far.', 'profit-drivers'); root.append(p.panel);
  const cell = (r, k, why) => (r[k] == null ? none(why || 'missing') : aed(k === 'net_revenue' || k === 'recovered' ? r[k] : -r[k]));
  const st = d.statement; const np = d.not_placed; const sg = (k) => (['net_revenue', 'recovered'].includes(k) ? 1 : -1); const money = (v, k) => (v == null ? none('not known') : aed(sg(k) * v));
  const foot = (o) => Object.fromEntries(['net_revenue', 'recovered', 'charging', 'driver_pay', 'salik_borne'].map((k) => [k, money(o[k], k)]));
  /* Folded, never a box that scrolls inside the page: the totals and the line
     that proves the sum stay in view under the first fifteen drivers. */
  if (d.rows.length) foldRows(p.body, tableFrom(d.rows, [
    { label: 'Driver', key: 'name', render: (r) => `${entity('driver', r.ext_id, r.name)}<div class="dim" data-fx="keep">${esc(r.investor ? 'Investor: only their fixed amount is the company\u2019s' : countOf(r.trips, 'trip'))}</div>` },
    { label: T.NET_REVENUE, key: 'net_revenue', num: true, render: (r) => cell(r, 'net_revenue') }, { label: T.RECOVERED_TRIPS, key: 'recovered', num: true, render: (r) => (r.recovered ? aed(r.recovered) : none('none')) },
    { label: T.CHARGING_COST, key: 'charging', num: true, render: (r) => (r.investor ? none('their own') : cell(r, 'charging')) }, { label: T.DRIVER_PAY, key: 'driver_pay', num: true, render: (r) => (r.investor ? none('not paid') : r.nothing_due ? none('nothing is due') : cell(r, 'driver_pay', d.over ? 'not recorded' : 'month not over')) },
    { label: 'Salik the company bore', key: 'salik_borne', num: true, render: (r) => cell(r, 'salik_borne', 'no statement') }, { label: T.DRIVER_GROSS_PROFIT, key: 'profit', num: true, render: (r) => (r.profit == null ? `<span class="dim seg-why" data-fx="keep">${esc(cap1(r.missing[0] || 'a line is missing'))}</span>` : `<b>${aed(r.profit)}</b>`) },
    { label: T.EMPLOYMENT_COSTS, key: 'employment', num: true, render: (r) => (r.employment ? aed(-r.employment) : none('none recorded')) },
  ], { cards: true, cardLead: 'name', sortable: true, sortId: 'profit-driver', defaultSort: { key: full.length ? 'profit' : 'net_revenue', dir: 'desc' }, foot: [
    { name: 'On no driver', ...foot(np), profit: '' }, { name: `The ${T.INCOME_STATEMENT}`, ...foot(st), profit: gp?.value == null ? none('not known') : `<b>${bound(gp)}${aed(gp.value)}</b>` }] }), { shown: 15, total: d.rows.length, noun: 'driver', key: 'profit-driver' });
  else p.body.append(note('Nothing to show for this month.'));
  const why = Object.entries(d.statement_why || {}).filter(([, v]) => v); const NAME = { net_revenue: T.NET_REVENUE, charging: T.CHARGING_COST, driver_pay: T.DRIVER_PAY, salik_borne: T.SALIK_PAID };
  if (why.length) { const w = panel('What is missing, and why', null, 'profit-missing'); root.append(w.panel); w.body.append(tableFrom(why.map(([k, v]) => ({ k: NAME[k] || k, v })), [{ label: 'Line', key: 'k' }, { label: 'Why', key: 'v', render: (x) => esc(cap1(x.v)) }], { cards: true, cardLead: 'k' })); }
  root.append(mustRead(`\u201cOn no driver\u201d is charging in a wallet nobody is matched to or an investor\u2019s own, trips with no driver on record, and tolls nobody is named for. Car costs are on the car, not on the driver. <a class="lnk" href="${href('missing', null, null, { month: d.month })}">What is missing</a> · <a class="lnk" href="${href('pay-run', null, null, { month: d.month })}">Pay run</a> · <a class="lnk" href="${href('salik', null, null, { month: d.month })}">Salik</a>`, 'depnote'));
  pageFoot({ basis: `${T.DRIVER_GROSS_PROFIT} is ${T.NET_REVENUE} and ${T.RECOVERED_TRIPS.toLowerCase()}, less the driver\u2019s charging, pay and the Salik the company bore on their trips.`, colophon: [d.month_name, d.over ? 'whole month' : 'so far', `${fmt(d.rows.length)} drivers`, 'Dubai time'] }, root);
}
/* The reason most rows share. */
const topReason = (rows) => { const n = new Map(); for (const r of rows) for (const x of r.missing) n.set(x, (n.get(x) || 0) + 1); const [w] = [...n].sort((a, b) => b[1] - a[1]); return w ? `${w[0]} (${countOf(w[1], 'driver')})` : 'a line is missing'; };
