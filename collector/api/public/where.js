/* FINANCE › WHERE THE MONEY IS (#where) — Net Revenue, and every place it is in.
   ─────────────────────────────────────────────────────────────────────
   The operator, 2026-12-24: "we need an easy option for the operations to
   understand where the money is". docs/WHERE-THE-MONEY-PLAN.md; the arithmetic
   is api/where_money_routes.js and is not repeated here.

   WHAT THE AUDIT OF 2026-12-24 FOUND (where 1–17). The places were called "In
   the bank", which no bank statement says, and "Owed by hotels", while the same
   figures had other names elsewhere. A bar in three grays had no legend. The
   page stopped at Net Revenue, so it did not say whether the fleet made money.
   The platform table had no total. An eight-field form for hotel payments and a
   hand-in form stood between the report's own sections, and the cash list ran
   to a hundred rows. The unexplained items were sentences, not a table, and
   added up to a fils more than their own total.

   WHAT THE PAGE IS NOW, in the order operations ask:
     00  Net Revenue, and the six places it is in; what needs somebody
     01  the cash position, line by line, adding up to Net Revenue
     02  what each platform and hotel still owes, and when it is due
     03  who is holding cash, oldest first: ten here, everybody one click away
     04  the Unreconciled Difference, cause by cause, with what to do
     05  settlements for these trips against settlements received in these dates
     06  revenue by platform with its total, and on down to Gross Profit
   NO FORM IS ON THIS PAGE. A hand-in is recorded on Cash hand-in and a hotel
   payment on Hotel payment, each one click from the row it belongs to. */
import { el, esc, panel, loading, note, tableFrom, money, glance, glanceBand, bandTiles,
  absenceBand, pageFoot, countOf, plural, statement, verdict, dateStr, nameCase } from './ui.js';
import { q, windowLabel, href, personAddr, currentGen, alive } from './data.js';
import { canOpenView } from './access.js';
import { takenHtml } from './money_parts.js';
import { T, DEF, NO_BANK_FEED } from './terms.js';
import { cashLines, incomeLines, platformTable, basisList, fromWhere, bounded, cashOfDates, platformName, fleetName } from './finlines.js';

const cap1 = (s) => (s ? `${s[0].toUpperCase()}${s.slice(1)}` : '');
const go = (html) => { const p = el('p', 'cap', html); p.dataset.fx = 'keep'; return p; };
const linkTo = (view, words, ...rest) => (canOpenView(view) ? `<a class="lnk" href="${esc(href(view, ...rest))}">${esc(words)}</a>` : esc(words));
const r2 = (v) => Math.round((v + Number.EPSILON) * 100) / 100;

/* What a place's tile says. AT MOST and AT LEAST go on the figure, where they
   cannot be missed; the one-line reason goes under it (where 8 and 9: the
   breakdown is the statement below, not a sub-line cut off with a "…"). */
export function placeTile(p) {
  if (!p) return null;
  const base = { label: p.label, who: false, key: `where-${p.key}` };
  if (p.value == null) return { ...base, value: null, na: p.absent_reason || 'not measured for these dates' };
  const sub = {
    bank: () => (p.at_least ? `not counted: ${p.at_least_reason}` : 'as the payers report it'),
    office: () => (p.at_least ? 'no hand-in is recorded yet' : 'cash handed in, as recorded'),
    /* Two lines fit under a tile, and "at most" is on the figure already. */
    drivers: () => { const { before } = cashOfDates(p); return before ? `${money(before)} is from before these dates` : p.at_most ? 'an upper limit: why is below' : 'less card payments and hand-ins'; },
    owed_platforms: () => ((p.lands || []).length ? `next due ${dateStr(p.lands[0].on)}` : 'nothing is waiting'),
    owed_hotels: () => 'rides in these dates, not recorded as paid',
    unexplained: () => (p.reasons?.length ? `${countOf(p.reasons.length, 'cause')}, itemized below` : 'every dirham is placed'),
  }[p.key]?.() || '';
  return { ...base, value: bounded(p), sub };
}

/* The first line: where this Net Revenue is. Cash from before these dates is
   with the drivers too, and it is no part of it (cashOfDates above); without
   it the three parts and the Unreconciled Difference add up to Net Revenue. */
export function whereVerdict(top, P, NAME = T.NET_REVENUE) {
  const sum = (...ks) => r2(ks.reduce((a, k) => a + (Number(P[k]?.value) || 0), 0));
  const at = P.drivers?.at_most || P.office?.at_least ? 'about ' : '';
  /* Dates with no fare at all read "Of AED 0.00 Net Revenue, — is settled,
     about AED 0.00 is cash", and dates before the card payments are read said
     "— is settled" (the review of 2026-12-25). Both are said in words. */
  if (!Number(top.earned) && !Number(top.riders_paid)) return { claim: `No fare is recorded for these dates, so there is no ${NAME} to place` };
  const settled = P.bank?.value == null ? 'what is settled is not measured' : `${money(P.bank.value)} is settled`;
  const { carried, before } = cashOfDates(P.drivers);
  return {
    claim: `Of ${money(top.earned)} ${NAME}, ${settled}, ${at}${money(r2(sum('office', 'drivers') - carried))} is cash, and ${money(sum('owed_platforms', 'owed_hotels'))} is still owed`,
    sub: [before ? `Drivers also hold ${bounded({ ...P.drivers, value: before })} from before these dates.` : '',
      P.drivers?.at_most ? `The cash is about, because ${(P.drivers.at_most_reasons || [])[0] || 'part of it is not measured'}.` : ''].filter(Boolean).join(' ') || null,
  };
}

/* What to do about each cause (where 10). A cause with no known action says
   who can look, never a made-up step. */
const ACTION = {
  uber_statement: () => 'Nothing to collect: it closes when Uber files the next day’s statement',
  hotel_card: () => `Match the card payments on ${linkTo('deposits', 'Cash hand-in')}`,
  hotel_card_supervisor: () => 'Name the driver on the card machine’s report',
  hotel_other: () => `Check these bookings on ${linkTo('corporate', 'the hotel pages')}`,
  untraced: () => 'No cause is known: report it',
  card_unmatched: () => `Match them on ${linkTo('deposits', 'Cash hand-in')}`,
};
const CAUSE = { uber_statement: 'Uber’s daily statement and its trips differ', hotel_card: 'Hotel fares paid by card, with no card payment found', hotel_card_supervisor: 'Hotel fares paid on a supervisor’s card machine',
  hotel_other: 'Hotel fares paid another way', untraced: 'No cause found', card_unmatched: 'Card payments that match no fare' };
const causeTable = (rows, total, words) => tableFrom(rows, [
  { label: words, key: 'cause', render: (r) => `<b>${esc(r.name || CAUSE[r.key] || 'Another cause')}</b><div class="dim">${esc(cap1(String(r.why || '').replace(/^card payments that match no fare: /, '')))}</div>` },
  { label: 'AED', key: 'amount', num: true, render: (r) => esc(money(r.amount)) },
  { label: 'What to do', key: 'do', render: (r) => (r.key === 'rounding' ? '—' : ACTION[r.key]?.() || '—') },
], { compact: true, cards: true, cardLead: 'cause', foot: total == null ? null : { cause: 'Total', amount: esc(money(total)) } });

/* Transfers a platform reports making INSIDE these dates, for whichever trips,
   beside the settlements FOR the trips of these dates (where 2: 696,152.81 on
   one page and 776,358.35 on another, both called "paid into the bank"). */
function settlementRows(d, pay) {
  const bank = (d.places || []).find((p) => p.key === 'bank');
  const by = new Map();
  for (const x of bank?.parts || []) if (['uber', 'bolt'].includes(x.key)) by.set(x.key, { platform: x.key, trips: x.value, why: x.absent_reason || null, received: null, transfers: 0 });
  for (const t of pay?.totals || []) {
    const x = by.get(t.platform) || { platform: t.platform, trips: null, received: null, transfers: 0 };
    x.received = r2((x.received || 0) + Number(t.total)); x.transfers += Number(t.transfers) || 0;
    by.set(t.platform, x);
  }
  return [...by.values()];
}

export async function renderWhere(root) {
  const gen = currentGen();
  root.innerHTML = '';
  loading(root);
  const read = (path) => q(path).then((r) => r || { failed: 'no answer' }, (e) => ({ failed: String(e?.message || e) }));
  const [d, inc, pay] = await Promise.all(['/api/money/where', '/api/finance/income-statement', '/api/finance/payouts'].map(read));
  if (!alive(gen)) return;
  root.innerHTML = '';
  if (d.failed) { root.append(note(`Where the money is could not be read: ${d.failed}`, 'bad')); return; }
  const P = Object.fromEntries((d.places || []).map((p) => [p.key, p]));
  const top = d.top || {};
  /* Investors' money sits in the same places as everybody's, so this page is
     about every driver; while somebody is an investor the figure is named so
     and the company's part stands beside it (api/investor.js). */
  const inv = top.investors || null;
  const NAME = inv ? T.NET_REVENUE_ALL : T.NET_REVENUE;
  const none = 'not measured for these dates';

  const TILES = [
    top.earned == null
      ? { label: NAME, value: null, na: top.earned_absent_reason || none, hero: true, who: false }
      : { label: NAME, value: money(top.earned), hero: true, who: false, key: 'where-earned', sub: 'after commission, with tips, tolls and refunds' },
    ...(inv ? [inv.company_net_revenue == null ? { label: T.NET_REVENUE, value: null, na: inv.absent_reason, who: false }
      : { label: T.NET_REVENUE, value: money(inv.company_net_revenue), who: false, key: 'where-company', sub: `the company’s part: ${money(inv.net_revenue)} is kept by ${countOf(inv.people, 'investor driver')}` }] : []),
    ...['bank', 'office', 'drivers', 'owed_platforms', 'owed_hotels', 'unexplained'].map((k) => placeTile(P[k])).filter(Boolean),
  ];
  const AKB = glanceBand(root, windowLabel());
  if (top.earned != null) verdict(AKB.vHost, whereVerdict(top, P, NAME));
  glance(AKB.tilesHost, bandTiles(TILES, { reasons: Object.fromEntries(TILES.filter((t) => t.na).map((t) => [t.label, t.na])) }).tiles);
  /* THE DAILY CHECK (docs/WHERE-THE-MONEY-PLAN.md, Phase 3): what needs
     someone, from this same answer. */
  if ((d.flags || []).length) {
    const box = el('div', 'where-flags');
    box.append(el('h3', '', 'Needs attention'));
    const ul = el('ul', '');
    for (const f of d.flags) { const li = el('li', '', esc(f.text)); li.dataset.fx = 'keep'; ul.append(li); }  // a warning is never folded away
    box.append(ul);
    if (d.flags_note) box.append(el('p', 'cap dim', esc(d.flags_note)));
    root.append(box);
  } else if (d.flags_note) root.append(el('p', 'cap dim where-flags-note', esc(d.flags_note)));

  /* ── 01 the cash position ───────────────────────────────────────── */
  const p1 = panel('Cash position', `Where this ${NAME} is now. The lines in bold add up to it.`, 'where-places');
  p1.body.append(statement(cashLines(d, { causes: 'each cause is below' })));
  root.append(p1.panel);

  /* ── 02 what is owed, and when ──────────────────────────────────── */
  const lands = P.owed_platforms?.lands || [];
  const hotels = Number(P.owed_hotels?.value) || 0;
  const p2 = panel('What is still owed', 'By platform and by the date it is due, then the hotels and companies.', 'where-owed');
  const owedRows = lands.map((l) => ({ who: platformName(l.platform), fleet: l.fleet ? fleetName(l.fleet) : '—', on: l.on, overdue: l.overdue, amount: Number(l.amount) }));
  const undated = r2((Number(P.owed_platforms?.value) || 0) - owedRows.reduce((a, r) => a + r.amount, 0));
  if (P.owed_platforms?.value != null && Math.abs(undated) >= 0.01) owedRows.push({ who: 'Platforms, no due date known', fleet: '—', on: null, amount: undated });
  for (const x of P.owed_hotels?.parts || []) if (Number(x.value)) owedRows.push({ who: `Hotels and companies: ${x.label[0].toLowerCase()}${x.label.slice(1)}`, fleet: '—', on: null, amount: Number(x.value) });
  if (owedRows.length) {
    p2.body.append(tableFrom(owedRows, [
      { label: 'Who owes it', key: 'who' },
      { label: 'Fleet', key: 'fleet' },
      { label: 'Due', key: 'on', render: (r) => (r.on ? `${esc(dateStr(r.on))}${r.overdue ? ' <b>· overdue</b>' : ''}` : '<span class="dim">no date is recorded</span>') },
      { label: 'AED', key: 'amount', num: true, render: (r) => esc(money(r.amount)) },
    ], { compact: true, foot: { who: 'Total', amount: esc(money(r2(owedRows.reduce((a, r) => a + r.amount, 0)))) } }));
  } else p2.body.append(note('Nothing is owed for these dates.'));
  if (hotels > 0 && canOpenView('hotel-payment')) p2.body.append(go(`${linkTo('hotel-payment', 'Record a hotel payment')} · ${linkTo('settlement', 'Who owes it, and how old it is', 'receivables')}`));
  root.append(p2.panel);

  /* ── 03 who is holding cash ─────────────────────────────────────── */
  const people = d.collect?.people || [];
  const SHOWN = 10;
  const p3 = panel('Who is holding cash', 'Oldest cash first: collect from the top of this list.', 'where-collect');
  const canDriver = canOpenView('driver', 'money');
  const canRecord = canOpenView('deposits');
  if (!people.length) p3.body.append(note('No driver holds cash from these dates.'));
  else {
    const add = (k) => r2(people.reduce((a, r) => a + (Number(r[k]) || 0), 0));
    const anyAdv = people.some((r) => r.advanced > 0); const anyKept = people.some((r) => r.kept > 0);
    const noCard = people.every((r) => r.paid_by_card == null);
    p3.body.append(tableFrom(people.slice(0, SHOWN), [
      { label: 'Driver', key: 'name', render: (r) => (canDriver && r.person_id
        ? `<a href="${esc(href('driver', personAddr(r.person_id), 'money'))}">${esc(nameCase(r.name) || 'Driver')}</a>` : esc(nameCase(r.name) || 'Driver'))
        + `<div class="dim">${esc([fleetName(r.fleet_id), (r.platforms || []).map(platformName).join(', ')].filter(Boolean).join(' · '))}</div>` },
      { label: `${T.CASH_FARES} since ${dateStr(d.from)}`, key: 'collected', num: true, render: (r) => esc(money(r.collected)) },
      ...(anyAdv ? [{ label: 'Advanced', key: 'advanced', num: true, render: (r) => esc(money(r.advanced || 0)) }] : []),
      ...(anyKept ? [{ label: 'Kept as an advance', key: 'kept', num: true, render: (r) => esc(money(r.kept || 0)) }] : []),
      { label: 'Paid by card', key: 'paid_by_card', num: true, render: (r) => (r.paid_by_card == null ? '<span class="dim">not split</span>' : esc(money(r.paid_by_card))) },
      { label: 'Handed in', key: 'handed_in', num: true, render: (r) => esc(money(r.handed_in)) },
      { label: 'Cash held by driver', key: 'with_driver', num: true, render: (r) => `<b>${esc(money(r.with_driver))}</b>${takenHtml(r.taken)}` },
      { label: 'Holding since', key: 'oldest_open_day', render: (r) => esc(r.oldest_open_day ? dateStr(r.oldest_open_day) : '—') },
      ...(canRecord ? [{ label: 'Record', render: (r) => (r.person_id
        ? `<a class="lnk where-recv" href="${esc(href('deposits', r.person_id, Number(r.with_driver).toFixed(2)))}">Received</a>` : '') }] : []),
    ], { compact: true, sortable: true, sortId: 'wherecash',
      foot: { name: `All ${countOf(people.length, 'driver')}`, collected: esc(money(add('collected'))), ...(anyAdv ? { advanced: esc(money(add('advanced'))) } : {}), ...(anyKept ? { kept: esc(money(add('kept'))) } : {}),
        paid_by_card: noCard ? '<span class="dim">not split</span>' : esc(money(add('paid_by_card'))), handed_in: esc(money(add('handed_in'))), with_driver: esc(money(add('with_driver'))) } }));
    if (people.length > SHOWN) p3.body.append(go(`The ${SHOWN} who have held cash longest. ${linkTo('settlement', `All ${countOf(people.length, 'driver')}`, 'cash')}.`));
  }
  if (d.collect?.note) p3.body.append(el('p', 'cap', esc(`${cap1(d.collect.note.replace(/\b\d{4}-\d{2}-\d{2}\b/g, (x) => dateStr(x)))}${/[.!?]$/.test(d.collect.note) ? '' : '.'}`)));
  if (d.collect?.unplaced_cash > 0) p3.body.append(note(`${money(d.collect.unplaced_cash)} of cash fares belong to accounts not yet placed on a person: it is in ${T.CASH_DRIVERS} and on nobody’s row here.`));
  root.append(p3.panel);

  /* ── 04 the difference, cause by cause ──────────────────────────── */
  const ux = P.unexplained || { reasons: [] };
  const p4 = panel(T.UNRECONCILED, 'What the places above do not hold, cause by cause.', 'where-unexplained');
  if (ux.value == null) p4.body.append(note(cap1(ux.absent_reason || none)));
  else {
    const rows = [...(ux.reasons || [])];
    /* The causes are rounded one by one and the total once. A fils left
       between them is a line, never a total that does not add up (where 14). */
    const left = r2(Number(ux.value) - rows.reduce((a, r) => a + Number(r.amount), 0));
    if (rows.length && Math.abs(left) >= 0.005) rows.push({ key: 'rounding', name: 'Rounding', amount: left, why: 'each cause is rounded to the fils on its own' });
    if (rows.length) p4.body.append(causeTable(rows, ux.value, 'Cause'));
    else p4.body.append(note('Every dirham of these dates is placed.', 'ok'));
  }
  if ((d.not_in_sum || []).length) p4.body.append(el('h3', '', 'Outside the total'), causeTable(d.not_in_sum, null, 'Item'));
  root.append(p4.panel);

  /* ── 05 the two meanings of "settled" ───────────────────────────── */
  const p5 = panel('Settlements: for these trips, and received in these dates', 'Two questions with two answers. A payment in these dates is mostly for the week before them.', 'where-settled');
  if (pay.failed) p5.body.append(note(`The transfers the platforms report could not be read: ${pay.failed}`));
  else {
    const rows = settlementRows(d, pay);
    const t = (k) => (rows.some((r) => r[k] != null) ? r2(rows.reduce((a, r) => a + (Number(r[k]) || 0), 0)) : null);
    const n = (v) => (v == null ? '—' : esc(money(v)));
    if (rows.length) {
      p5.body.append(tableFrom(rows, [
        { label: 'Platform', key: 'platform', render: (r) => esc(platformName(r.platform)) },
        { label: T.SETTLEMENTS_FOR_TRIPS, key: 'trips', num: true, render: (r) => (r.trips == null ? `<span class="dim">${esc(r.why || 'not measured')}</span>` : n(r.trips)) },
        { label: `${T.SETTLEMENTS_RECEIVED} in these dates`, key: 'received', num: true, render: (r) => (r.received == null ? '<span class="dim">no transfer in these dates</span>' : n(r.received)) },
        { label: 'Difference', key: '_d', num: true, render: (r) => (r.trips == null || r.received == null ? '—' : n(r2(r.received - r.trips))) },
      ], { compact: true, foot: { platform: `${rows.map((r) => platformName(r.platform)).join(' and ')}${rows.length > 1 ? ' together' : ''}`, trips: n(t('trips')), received: n(t('received')), _d: t('trips') != null && t('received') != null ? n(r2(t('received') - t('trips'))) : '—' } }));
      /* The tile and the Cash position hold the card machines too: without this
         line one name stood over two totals on one page. */
      const card = (P.bank?.parts || []).find((x) => x.key === 'card');
      if (Number(card?.value)) p5.body.append(go(`${esc(T.CARD_SETTLEMENTS)}, ${esc(money(card.value))}, are not in this table: the card company reports them by the day of the payment.`));
    } else p5.body.append(note('No platform reports a transfer for these dates.'));
    p5.body.append(go(`The difference is timing: earlier weeks paid inside these dates, and these weeks paid after them. ${linkTo('payouts', 'Every transfer, by its date')}.`));
  }
  p5.body.append(statement([{ label: T.BANK_STATEMENT, na: NO_BANK_FEED, kind: 'of' }]));
  root.append(p5.panel);

  /* ── 06 how it was earned, and what is left after costs ─────────── */
  const rows = (top.by_platform || []).map(fromWhere);
  const p6 = panel(`From ${T.GROSS_REVENUE} to ${T.NET_REVENUE}, by platform`, 'Every platform on the same basis, with the total.', 'where-top');
  if (rows.length) p6.body.append(platformTable(rows, { gross: top.riders_paid, fee: top.fees, net: top.earned,
    ...Object.fromEntries(['tips', 'tolls', 'refunds'].map((k) => [k, rows.some((r) => r[k] != null) ? r2(rows.reduce((a, r) => a + (Number(r[k]) || 0), 0)) : null])) }, { sortId: 'whereplat' }), basisList(rows));
  else p6.body.append(note('No trip with a fare falls in these dates.'));
  root.append(p6.panel);

  const p7 = panel(`From ${T.NET_REVENUE} to ${T.GROSS_PROFIT}`, DEF[T.COST_OF_REVENUE], 'where-profit');
  if (inc.failed) p7.body.append(note(`The costs could not be read: ${inc.failed}`));
  else p7.body.append(statement(incomeLines(inc, { fromNet: true })), go(`The whole statement: ${linkTo('income', T.INCOME_STATEMENT)}.`));
  /* TWO READINGS, ONE PAGE. Each answer is kept until the collector next
     writes, and Uber's live fares do not count as a write (api/cache.js), so
     with today in the dates the two are minutes apart: production printed two
     Net Revenues on this page, a few trips apart (2026-12-27). */
  const net7 = inc.investors?.net_revenue_all_drivers ?? inc.net_revenue;
  const apart = inc.failed || net7 == null || top.earned == null ? 0 : r2(top.earned - net7);
  if (apart) p7.body.append(el('p', 'cap where-apart', esc(`This part and the top of the page were read at different minutes: ${T.NET_REVENUE} is ${money(Math.abs(apart))} ${apart > 0 ? 'less' : 'more'} here.`)));
  root.append(p7.panel);

  /* The line itself is in the statement above, with what is agreed and not
     received. This said "in none of the figures above" of an amount two lines
     higher, once stages 3 and 4 were joined (2026-12-25). */
  const rec = d.recovered_trips;
  if (rec && (rec.value || rec.to_come > 0)) root.append(el('p', 'cap where-recovered', `${T.RECOVERED_TRIPS} are unauthorized trips a driver paid back: ${linkTo('money-recovered', 'Money recovered')}.`));

  const absent = (d.places || []).flatMap((p) => [
    ...(p.value == null ? [{ label: p.label, none: 'Not measured', why: p.absent_reason }] : []),
    ...(p.parts || []).filter((x) => x.value == null).map((x) => ({ label: `${p.label}: ${x.label}`, none: 'Not measured', why: x.absent_reason })),
  ]).filter((x, i, all) => x.why && all.findIndex((y) => y.why === x.why) === i).map((x) => ({ ...x, why: `${cap1(x.why)}.` }));
  const host = el('div'); root.append(host);
  absenceBand(host, [...absent, { label: T.BANK_STATEMENT, none: 'Not read', why: `${cap1(NO_BANK_FEED)}.` }]);
  for (const n of d.notes || []) root.append(note(`${cap1(n)}.`));
  pageFoot({ colophon: [windowLabel(), `${countOf(people.length, 'driver')} ${plural(people.length, 'holds', 'hold')} cash; nothing before these dates is counted`] }, root);
}
