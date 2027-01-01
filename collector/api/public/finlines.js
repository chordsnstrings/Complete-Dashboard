/* THE LINES EVERY FINANCE REPORT PRINTS (docs/MASTER-PLAN.md Stage 3, 2026-12-25).
   ─────────────────────────────────────────────────────────────────────
   WHAT WAS WRONG. "Money in and out" and "Where the money is" each had their
   own idea of the statement. The first led with a mixed-basis figure and put
   Gross Revenue seventh, "never added" to anything; the second stopped at Net
   Revenue, so neither answered "did we make money?". Their cash figures came
   from two reads and differed by AED 202.71 over the same thirty days (audit of
   2026-12-24, finance 1, 2, 4 and 10, where 2 and 4).

   WHAT THIS IS. The lines, laid out once, from the two answers that hold them:
   GET /api/finance/income-statement and GET /api/money/where, whose Net
   Revenue is one function (whereStatement). Nothing is computed here but
   shares and a week against a week; a line that is absent keeps the server's
   own reason, and "at most" and "at least" are words on the figure. */
import { esc, money, tableFrom, el, statement, pct, dayStr } from './ui.js';
import { T, DEF, NO_BANK_FEED } from './terms.js';
import { linesTree, lineName } from './uber_lines.js';

export const PLATFORM = { uber: 'Uber', bolt: 'Bolt', yango: 'Yango', hotel: 'Hotel' };
export const platformName = (p) => PLATFORM[p] || String(p || '');
export const FLEET = { ecosine: 'Ecosine', egari: 'Egari' };
export const fleetName = (f) => FLEET[String(f || '').toLowerCase()] || String(f || '');
const COST = { charging: T.CHARGING_COST, driver_pay: T.DRIVER_PAY, salik_paid: T.SALIK_PAID };
const cap1 = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s);
/* A profit of a month in which Uber never stated a day (estimate_reason). */
export const bound = (l) => `${l?.estimate ? 'estimate ' : ''}${l?.at_most ? 'at most ' : l?.at_least ? 'at least ' : ''}`;
/** "at most AED 5.00", or null where it was not measured. */
export const bounded = (l) => (l?.value == null ? null : `${bound(l)}${money(l.value)}`);
/** What the drivers hold, split by the dates it was taken in. The place is ALL
    they hold, and the server names the part from before these dates
    (api/where_money_routes.js, the "carried" part). On 1 January 2027 Finance
    called all of it a part of that one day's Net Revenue, and the share came out
    above 100%: nearly all of that cash was December's. Only `own` may be called
    a part of these dates' Net Revenue. */
export function cashOfDates(p) {
  if (p?.value == null) return { own: p || null, carried: 0, before: 0 };
  const cents = (v) => Math.round(v * 100) / 100;
  const carried = Number((p.parts || []).find((x) => x.key === 'carried')?.value) || 0;
  /* Hand-ins can pay for more than these dates took; then none of these dates'
     cash is left with the drivers, and never a minus. */
  const own = carried > 0 ? Math.max(0, cents(p.value - carried)) : p.value;
  return { own: { ...p, value: own }, carried, before: carried > 0 ? cents(p.value - own) : 0 };
}
const line = (label, v, note, more = {}) => ({ label, ...(v == null ? { na: note || 'not reported for these dates' } : { value: money(v), note }), ...more });
/** Days of the window whose Uber money is still an estimate, and how much. */
export function awaiting(byDay) {
  const days = (byDay || []).filter((d) => Number(d.uber_awaiting));
  return { days, amount: Math.round(days.reduce((a, d) => a + Number(d.uber_awaiting), 0) * 100) / 100 };
}

/** What the line after the charging cost is called: Net Revenue, and what else is in it. */
export function afterCharging(inc) {
  const more = [inc.investors ? T.INVESTOR_FEES : null, Number(inc.recovered_trips?.value) ? T.RECOVERED_TRIPS : null].filter(Boolean).map((x) => x.toLowerCase());
  if (!more.length) return T.AFTER_CHARGING;
  return `${T.NET_REVENUE}${more.length > 1 ? `, ${more[0]}` : ''} and ${more.at(-1)}, after charging cost`;
}

/** The Income Statement from Gross Revenue to Gross Profit, for ui.statement();
    with `fromNet`, only from Net Revenue down. */
export function incomeLines(inc, { fromNet = false } = {}) {
  const by = inc.by_platform || [];
  const wait = awaiting(inc.by_day);
  const inv = inc.investors || null;
  const costs = inc.cost_of_revenue?.lines || [];
  const gp = inc.gross_profit || {};
  const all = inv ? inv.net_revenue_all_drivers : inc.net_revenue;
  const why = inc.net_revenue_absent_reason || 'not measured for these dates';
  const NAME = inv ? (T.NET_REVENUE_ALL || 'Net Revenue, every driver') : T.NET_REVENUE;
  const out = [
    line(T.GROSS_REVENUE, inc.gross_revenue, 'what riders and hotels were charged', { kind: 'sub' }),
    ...by.map((b) => line(platformName(b.platform), b.gross_revenue, '', { kind: 'of' })),
    line(`Less ${T.PLATFORM_COMMISSION}`, inc.platform_commission, inc.platform_commission == null ? why : 'what each platform kept'),
    ...by.map((b) => line(platformName(b.platform), b.platform_commission, b.platform_commission == null ? b.absent_reason
      : Number(b.platform_commission) === 0 ? 'our own channel: no commission'
        : b.commission_parts?.service_fee != null ? `service fee ${money(b.commission_parts.service_fee)}, VAT on it ${money(b.commission_parts.vat_on_fee)}` : b.basis, { kind: 'of' })),
    line(`Plus ${T.TIPS}`, inc.tips),
    line(`Plus ${T.TOLLS}`, inc.tolls, inc.tolls == null ? (by.some((b) => b.platform === 'uber') ? 'Uber files its tolls inside refunds, and nothing else here reports any' : 'not reported for these dates') : 'Bolt and Yango; Uber files its tolls inside refunds'),
    line(`Plus ${T.REFUNDS}`, inc.refunds, inc.refunds == null ? 'only Uber reports these, and it has nothing in these dates' : 'Uber’s, tolls included'),
    line(NAME, all, all == null ? why : 'what the fleet keeps from the trips', { kind: 'total' }),
    wait.amount ? line(`of it, Uber days awaiting a statement (estimate)`, wait.amount,
      `${wait.days.map((d) => dayStr(d.day)).join(', ')}: the fares less Uber’s commission on each trip. Uber has not filed these days, so its VAT, tips and refunds are not in yet`, { kind: 'of' }) : null,
    ...(inv ? [line(`Less ${T.INVESTOR_REVENUE || 'Investor drivers’ revenue'}`, inv.net_revenue == null ? null : -inv.net_revenue, inv.net_revenue_absent_reason),
      line(T.NET_REVENUE, inc.net_revenue, inc.net_revenue == null ? why : 'the company’s part', { kind: 'total' }),
      { label: `Plus ${T.INVESTOR_FEES || 'Investor fees'}`, ...(inv.fees?.value == null ? { na: inv.fees?.absent_reason } : { value: bounded(inv.fees), note: inv.fees.note }) }] : []),
    ...(inc.recovered_trips ? [line(`Plus ${T.RECOVERED_TRIPS || 'Recovered trips'}`, inc.recovered_trips.value, inc.recovered_trips.value == null ? inc.recovered_trips.absent_reason : inc.recovered_trips.note)] : []),
    ...costs.map((l) => ({ label: `Less ${COST[l.key] || l.key}`, ...(l.value == null ? { na: l.absent_reason }
      : { value: bounded(l), note: [l.state && l.state !== 'complete' ? `${cap1(l.state_text)}.` : '', l.note || ''].filter(Boolean).join(' ') }) })),
    inc.after_charging && gp.value == null ? { label: afterCharging(inc), value: bounded(inc.after_charging), note: costs.some((l) => l.key === 'charging' && l.incomplete) ? 'the charging cost above is not all in yet, so this is not final' : 'the part below Net Revenue that can be measured today', kind: 'sub' } : null,
    { label: T.GROSS_PROFIT, ...(gp.value == null ? { na: gp.absent_reason } : { value: bounded(gp), note: [inc.gross_margin_pct != null ? `${T.GROSS_MARGIN} ${inc.gross_margin_pct}%` : '', gp.estimate ? cap1(gp.estimate_reason) : ''].filter(Boolean).join('. ') }), kind: 'total' },
  ].filter(Boolean);
  return fromNet ? out.slice(out.findIndex((l) => l.kind === 'total')) : out;
}

/** Where that Net Revenue is now, adding up to it. Every place is a line in
    bold with its parts under it; the bold lines are the ones that add up, and the bank statement nobody reads is said, not left
    for a reader to assume (where 2 and 9, finance 4). */
export function cashLines(w, { causes = 'each cause is on Where the money is' } = {}) {
  const out = [];
  for (const p of w.places || []) {
    const un = p.key === 'unexplained';
    out.push({ label: p.label, kind: 'sub', ...(p.value == null ? { na: p.absent_reason || 'not measured for these dates' }
      : { value: bounded(p), note: p.at_most ? (p.at_most_reasons || []).join('; ') : p.at_least ? p.at_least_reason : (p.note || (un ? causes : '')) }) });
    if (!un) for (const x of p.parts || []) out.push({ ...line(x.label, x.value, x.value == null ? x.absent_reason : (x.note || '')), kind: 'of' });
  }
  const c = w.check || {};
  if (c.cash_advanced) out.push(line('Less cash advanced to drivers', -c.cash_advanced, 'it is with the drivers, and it was never revenue'));
  if (c.kept_as_advance) out.push(line('Plus cash fares kept as an advance', c.kept_as_advance, 'earned, and owed on the drivers\u2019 advances now'));
  if (c.carried_in) out.push(line('Less cash from before these dates', -c.carried_in, 'opening counts and hand-ins for earlier cash'));
  out.push(line(w.top?.investors ? (T.NET_REVENUE_ALL || 'Net Revenue, every driver') : T.NET_REVENUE, w.top?.earned,
    w.top?.earned == null ? w.top?.earned_absent_reason : 'the lines above, added up', { kind: 'total' }));
  out.push({ label: T.BANK_STATEMENT, na: NO_BANK_FEED, kind: 'of' });
  return out;
}

/* One row a platform on one basis, from either answer. */
export const fromIncome = (b) => ({ platform: b.platform, gross: b.gross_revenue, fee: b.platform_commission, net: b.net_revenue,
  tips: b.tips, tolls: b.tolls, refunds: b.refunds, b });
export const fromWhere = (b) => ({ platform: b.platform, gross: b.riders_paid, fee: b.fee, net: b.earned, tips: b.tips, tolls: b.tolls, refunds: b.refunds, b });
const share = (fee, gross) => (fee == null || !Number(gross) ? null : (Math.abs(Number(fee)) / Number(gross)) * 100);
/** The revenue table with its total row. `t` is the statement's own totals, so
    the row is the hero figure and not a sum made in the browser. */
export function platformTable(rows, t, { sortId = 'platrev' } = {}) {
  const low = rows.some((r) => r.b.tips_tolls_at_least_reason);
  const al = (r, v) => (v == null ? '—' : `${r.b.tips_tolls_at_least_reason ? 'at least ' : ''}${esc(money(v))}`);
  const n = (v) => (v == null ? '—' : esc(money(v)));
  return tableFrom(rows, [
    { label: 'Platform', key: 'platform', render: (r) => esc(platformName(r.platform)) },
    { label: T.GROSS_REVENUE, key: 'gross', num: true, render: (r) => n(r.gross) },
    { label: T.PLATFORM_COMMISSION, key: 'fee', num: true, render: (r) => (r.fee == null ? `<span class="dim">${esc(r.b.absent_reason || 'not measured')}</span>` : n(r.fee)) },
    { label: 'Commission, % of gross', key: '_c', num: true, sortValue: (r) => share(r.fee, r.gross), render: (r) => pct(share(r.fee, r.gross), 1) },
    { label: T.TIPS, key: 'tips', num: true, render: (r) => al(r, r.tips) },
    { label: T.TOLLS, key: 'tolls', num: true, render: (r) => (r.tolls == null && r.platform === 'uber' && r.refunds != null ? 'in refunds' : al(r, r.tolls)) },
    { label: T.REFUNDS, key: 'refunds', num: true, render: (r) => n(r.refunds) },
    { label: T.NET_REVENUE, key: 'net', num: true, render: (r) => (r.net == null ? '—' : `<b>${n(r.net)}</b>`) },
  ], { compact: true, sortId, foot: { platform: 'Total', gross: n(t.gross), fee: n(t.fee), _c: pct(share(t.fee, t.gross), 1),
    tips: t.tips == null ? '—' : `${low ? 'at least ' : ''}${n(t.tips)}`, tolls: t.tolls == null ? '—' : `${low ? 'at least ' : ''}${n(t.tolls)}`, refunds: n(t.refunds), net: `<b>${n(t.net)}</b>` } });
}
/** How each platform is measured, under its table.
    The first line is about VAT. The audit of 24 Dec 2026 asked for "incl. VAT"
    beside Gross Revenue; that would be a claim nobody has made. Of the fare
    lines the four sources send, none carries a VAT part: the VAT they file is
    on their own fee (Uber's tax_on_service_fee, AED -10,445.47 of the 30 days
    to 24 Dec; Yango's inside its fee groups, src/driver_tiers.js). So the page
    says what is held and takes nothing out. */
export const FARE_VAT = 'No platform states a VAT part inside a fare, so none is taken out. The VAT on a platform’s own fee is inside its commission.';
export function basisList(rows) {
  const ul = el('ul', 'where-basis');
  if (rows.length) ul.append(el('li', 'dim', `${esc(T.GROSS_REVENUE)}: ${FARE_VAT}`));
  for (const { platform, b } of rows) {
    if (b.basis) ul.append(el('li', 'dim', `${esc(platformName(platform))}: ${esc(b.basis)}`));
    const why = b.tips_tolls_absent_reason || b.tips_tolls_at_least_reason || b.tolls_absent_reason;
    if (why) ul.append(el('li', 'dim', `${esc(platformName(platform))}, tips and tolls: ${esc(why)}`));
  }
  return ul;
}

/** The last seven full days against the seven before, over one series. Null
    with its reason where the window holds fewer than fourteen: a week cannot
    be compared with part of one. */
export function weekOnWeek(byDay, key, today) {
  const days = (byDay || []).filter((d) => d.day < today && d[key] != null);
  if (days.length < 14) return { value: null, na: `not compared: ${days.length} full ${days.length === 1 ? 'day' : 'days'} here, and a week against a week needs 14` };
  const last = days.slice(-7), before = days.slice(-14, -7);
  const sum = (a) => a.reduce((x, d) => x + Math.abs(Number(d[key]) || 0), 0);
  const b = sum(before);
  if (!b) return { value: null, na: 'not compared: the seven days before hold nothing' };
  return { value: ((sum(last) - b) / b) * 100, unit: '%', of: 'last 7 full days, against the 7 before',
    span: { last: [last[0].day, last[6].day], before: [before[0].day, before[6].day], estimated: last.filter((d) => Number(d.uber_awaiting)).length } };
}

/* UBER'S STATEMENT, FROM FARE TO PAYOUT (finance 6). It was a bar chart of
   Uber's own field names, parents and children on one scale, with a "share of
   its parent" that ran to 148.7%. It is a statement: the lines inside Uber's
   earnings, their total, what is added and taken after it, and what is left. */
const EXTRA = { lost_item_return: 'Lost item returned', promotions: 'Promotions', uber_special_event_surcharge: 'Special event surcharge',
  reimbursements: 'Refunds and expenses', toll_reimbursement: 'Salik and toll refunds' };
const nameOf = (l) => (l.code && EXTRA[l.code]) || (l.code ? lineName(l.code) : l.name);
/** `components` rows → { lines, unvalued, apart } for ui.statement(). */
export function uberLines(components) {
  const rows = components || [];
  /* A line filed with no amount is named, never drawn as AED 0.00. */
  const unvalued = rows.filter((c) => c.amount == null).map((c) => EXTRA[c.category] || lineName(c.category));
  const tree = linesTree(rows.filter((c) => c.amount != null));
  const people = (l) => (l.accounts == null ? '' : `${l.accounts} ${Number(l.accounts) === 1 ? 'driver' : 'drivers'}`);
  const under = (k) => [k.under.map((u) => `${nameOf(u)} ${money(u.amount)}`).join(', '), people(k.l)].filter(Boolean).join(' · ');
  const build = (list) => {
    const groups = [];
    for (const l of list) {
      if (l.depth === 0) groups.push({ root: l, kids: [] });
      else if (l.depth === 1) groups.at(-1)?.kids.push({ l, under: [] });
      else groups.at(-1)?.kids.at(-1)?.under.push(l);
    }
    return groups;
  };
  const main = build(tree.lines);
  const lines = [];
  main.forEach((g, i) => {
    if (i === 0 && g.kids.length) {
      for (const k of g.kids) lines.push({ label: nameOf(k.l), value: money(k.l.amount),
        note: under(k) });
      lines.push({ label: nameOf(g.root), value: money(g.root.amount), note: people(g.root), kind: 'sub' });
      return;
    }
    /* A line with one part of the same amount is that part. */
    if (g.kids.length === 1 && Number(g.kids[0].l.amount) === Number(g.root.amount)) {
      lines.push({ label: nameOf(g.kids[0].l), value: money(g.root.amount), note: under(g.kids[0]) });
      return;
    }
    lines.push({ label: nameOf(g.root), value: money(g.root.amount), note: people(g.root) });
    for (const k of g.kids) lines.push({ label: nameOf(k.l), value: money(k.l.amount), kind: 'of',
      note: under(k) });
  });
  if (lines.length) lines.push({ label: 'Left for Uber to pay out', value: money(tree.total), kind: 'total', note: 'the lines above, added up' });
  return { lines, unvalued, apart: build(tree.apart).map((g) => ({ name: nameOf(g.root), amount: g.root.amount, kids: g.kids.map((k) => `${nameOf(k.l)} ${money(k.l.amount)}`) })) };
}
export { statement, DEF };
