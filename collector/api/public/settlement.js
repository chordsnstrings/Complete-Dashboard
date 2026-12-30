/* COLLECTIONS & RECEIVABLES — three tabs, one question each.
   ──────────────────────────────────────────────────────────────────────────
     #settlement              how riders paid, in AED, and where it goes first
     #settlement/cash         what the drivers hold, how it is built, since when
     #settlement/receivables  what hotels, companies and staff owe as of today

   Rebuilt 2026-12-25 from the audit of the three pages. The first led with a
   count of bookings ("4,538 still to collect"); the second called the cash
   fares COLLECTED the cash in hand, over 197 rows for 112 people; the third
   printed a headline of AED 39,885.80 above an ageing table of 275,159.72.
   Each now reads one answer made on the server and adds nothing up itself:
     how riders paid   GET /api/settlement/mix        (methods, methods_total)
     cash held         GET /api/money/cash-held       (api/cash_held.js)
     what is owed      GET /api/settlement/receivables (api/receivables.js)

   There is no form on any of the three. A hand-in and a hotel payment are
   recorded under Record, one form each, and these pages link to them. */
import { recorderLabel } from './deposit_core.js';
import { hbars, empty, fmt } from './charts.js';
import { el, esc, panel, loading, tableFrom, tabBar, note, entity, tripTime,
  dateStr, money, sourceLabel, countOf, plural, verdict, asList,
  UBER_FARE_WHY, glance, secHead, absenceBand, pageFoot, notRepeated } from './ui.js';
import { unread, hides, nameless } from './access.js';
import { q, href, windowLabel, currentGen, alive } from './data.js';
import { T } from './terms.js';
import { heldText, heldFrom, heldStatement, heldReasons, driverLink, heldDays, sinceCell, daysText, formLink, formLine,
  landsCell, methodCols, methodFoot, ageingTable, onlyWords, takenHtml } from './money_parts.js';

export const SETTLE_TABS = [
  { id: 'mix', label: 'How riders paid', ic: '◈' },
  { id: 'cash', label: 'Cash held by drivers', ic: '◧' },
  { id: 'receivables', label: 'Hotels owed', ic: '❑' },
];

export async function renderSettlement(root, tab = 'mix') {
  root.innerHTML = '';
  root.append(tabBar(SETTLE_TABS, tab, (id) => href('settlement', id === 'mix' ? null : id)));
  const host = el('div', 'stack chat-gutter'); root.append(host);
  await ({ mix: settleMix, cash: settleCash, receivables: settleReceivables }[tab] || settleMix)(host);
}

const band = (host, when) => {
  const b = el('section', 'cband');
  b.append(secHead('00', 'At a glance', when));
  host.append(b);
  return b;
};
const tiles = (b, list, figure = null) => {
  const h = el('div'); b.append(h);
  glance(h, notRepeated(list.filter(Boolean), figure).tiles);
};
const sum = (xs, k) => xs.reduce((a, x) => a + (Number(x[k]) || 0), 0);

/* ── how riders paid ──────────────────────────────────────────────────── */
async function settleMix(host) {
  const gen = currentGen();
  loading(host);
  const [s, held, owed] = await Promise.all([
    q('/api/settlement/mix'),
    q('/api/money/cash-held').catch(() => null),
    q('/api/settlement/receivables').catch(() => null),
  ]);
  if (!alive(gen)) return;
  host.innerHTML = '';
  const methods = s.methods || [];
  if (!methods.length) { host.append(note('No booking in these dates says how it was paid.')); return; }
  const total = s.methods_total;
  const by = Object.fromEntries(methods.map((m) => [m.method, m]));
  const inApp = methods.filter((m) => m.lands_in === 'platform' && m.method !== 'adjustment');
  const appMoney = sum(inApp, 'revenue');
  const win = owed?.window || null;
  const grp = (k) => (owed?.groups || []).find((g) => g.key === k) || null;
  const toCollect = held && win ? held.value + win.still_owed : null;

  const b = band(host, windowLabel());
  const figure = toCollect == null ? null : money(toCollect);
  verdict(b, {
    claim: toCollect == null ? `Riders were charged ${money(total.revenue)}`
      : `${held.at_most ? 'At most ' : ''}${figure} is still to be collected${onlyWords()}`,
    figure: figure || money(total.revenue), unit: toCollect == null ? 'fares' : 'not collected yet',
    /* Its two parts. It read "of <fares> in fares" until the review of
       2026-12-25: the cash is counted from each driver's opening count, so
       AED 1,005.00 "of AED 515.00 in fares" was drawn for a true database. */
    meta: toCollect == null ? countOf(total.trips, 'booking') : `${money(held.value)} in cash, ${money(win.still_owed)} billed`,
    sub: toCollect == null ? unread('/api/money/cash-held', 'What is still to be collected did not load.', 'What is still to be collected is not shown to your role.')
      : 'Cash the drivers hold, and rides in these dates that a hotel, a company or a salary still owes.',
  });
  const owes = (k, label) => (grp(k)?.new_still_owed == null ? null
    : { label, value: money(grp(k).new_still_owed), sub: `${countOf(grp(k).new_bookings, 'booking')} in these dates`,
      to: href('settlement', 'receivables'), who: false });
  tiles(b, [
    { label: T.GROSS_REVENUE, value: money(total.revenue), hero: true, sub: `over ${countOf(total.priced_trips, 'booking')}` },
    { label: 'Paid through a platform', value: money(appMoney), sub: total.revenue ? `${fmt(appMoney / total.revenue * 100, 1)}% of ${T.GROSS_REVENUE}` : null },
    held ? { label: T.CASH_DRIVERS, value: heldText(held), sub: countOf(held.holders, 'driver'), to: href('settlement', 'cash'), who: false }
      : { label: T.CASH_DRIVERS, na: 'the cash read did not load' },
    owes('on_account', 'Hotels and companies owe'),
    owes('salary', 'Staff salaries owe'),
    { label: 'Free of charge', value: fmt(by.complimentary?.trips || 0), sub: 'rides given free, no fare' },
  ], figure);

  const p = panel('Every way of paying', `${T.GROSS_REVENUE} is what riders were charged, before the platform’s commission.`, 'pay-methods');
  host.append(p.panel);
  p.body.append(tableFrom(methods, [
    ...methodCols(total),
    { label: 'Platforms', key: 'platforms', render: (m) => esc(m.platforms.map(sourceLabel).join(', ')) },
    { label: 'Where the money goes', key: 'lands_in', render: (m) => landsCell(m) },
  ], { cards: true, cardLead: 'label', foot: methodFoot(total) }));
  /* An average over a tenth of the rows is not the average of the method. */
  const thin = methods.filter((m) => m.trips && m.priced_trips && m.priced_trips / m.trips < 0.5);
  if (thin.length) {
    p.body.append(el('p', 'cap', esc(`Fewer than half the bookings carry a fare for ${thin.map((m) => m.label).join(', ')}, so do not compare that average with another.`)));
  }

  const absHost = el('div'); host.append(absHost);
  const blind = +s.unlabelled_trips || 0;
  const noFare = total.trips - total.priced_trips - (by.complimentary?.trips || 0);
  absenceBand(absHost, [
    { label: 'Bookings with no payment method', hl: true, fig: fmt(blind),
      why: blind ? `They say nothing about how they were paid${s.unlabelled_platforms?.length ? ` (${s.unlabelled_platforms.map(sourceLabel).join(', ')})` : ''}, `
        + 'so they are left out of the table.' : 'Every booking in these dates says how it was paid.' },
    { label: 'Bookings with no fare yet', fig: fmt(Math.max(0, noFare)),
      why: noFare > 0 ? `${UBER_FARE_WHY}. The count is known today and the fare follows.` : 'Every booking that should carry a fare does.' },
  ]);
  pageFoot({ colophon: [windowLabel(), `${fmt(total.trips)} bookings`, `${money(total.revenue)} in fares`] }, host);
}

/* ── cash held by drivers ─────────────────────────────────────────────── */
async function settleCash(host) {
  const gen = currentGen();
  loading(host);
  const c = await q('/api/money/cash-held');
  if (!alive(gen)) return;
  host.innerHTML = '';
  const stale = c.stale?.days ?? 3;
  const line = (k) => (c.lines || []).find((l) => l.key === k);
  const lineTile = (k, label, sub) => {
    const l = line(k);
    return !l || l.value == null ? { label, na: `${l?.absent_reason || 'not recorded'}` } : { label, value: money(Math.abs(l.value)), sub };
  };
  const running = (c.running_week || []).filter((w) => w && w.from);

  /* The days the figure is counted over, which are at least 30 whatever dates
     are chosen: "This month" on the 2nd is not what drivers hold on the 2nd. */
  const b = band(host, `${dateStr(c.from)} to ${dateStr(c.to)}`);
  verdict(b, {
    claim: c.value > 0 ? `Drivers hold ${heldText(c)} in cash${onlyWords() && ` from rides${onlyWords()}`}` : `No driver holds cash from these dates${onlyWords()}`,
    figure: money(c.value), unit: c.at_most ? 'at most' : 'held by drivers',
    tone: c.stale?.drivers ? 'warn' : null, meta: countOf(c.holders, 'driver'),
    sub: c.stale?.drivers ? `${countOf(c.stale.drivers, 'driver')} ${plural(c.stale.drivers, 'has', 'have')} held ${money(c.stale.amount)} for more than ${stale} days.`
      : `Nobody has held cash for more than ${stale} days.`,
  });
  tiles(b, [
    { ...lineTile('collected', 'Cash fares collected', c.trips == null && hides('BK') ? null : `${countOf(c.trips?.total || 0, 'cash trip')}`), hero: true },
    lineTile('card', 'Paid by card', 'card machine, taken off'),
    lineTile('handins', 'Handed in', 'given to the office'),
    c.oldest ? { label: 'Oldest cash not handed in', value: dateStr(c.oldest.on), sub: `${daysText(c.oldest.days)} ago` } : null,
    { label: `Held over ${stale} days`, value: money(c.stale?.amount || 0), sub: countOf(c.stale?.drivers || 0, 'driver') },
    { label: 'Taken by a supervisor', value: money(c.with_supervisors?.amount || 0), sub: `${windowLabel()}. With the office, not in this figure` },
  ], money(c.value));

  const bp = panel('How the figure is made', heldFrom(c), 'cash-build');
  host.append(bp.panel);
  bp.body.append(heldStatement(c), heldReasons(c));
  const add = formLink('deposits', 'Record a cash hand-in');
  if (add) bp.body.append(formLine(add));

  const people = c.people || [];
  if (!people.length) { empty(host, `No driver took cash${onlyWords()} in these dates.`); } else {
    const some = (k) => people.some((r) => Number(r[k]) > 0);
    const tp = panel(`Who holds it: ${countOf(c.holders, 'driver')}`, 'The driver who has held cash longest is first.', 'cash-holders');
    host.append(tp.panel);
    const stmt = people.some((r) => r.statement_cash != null);
    tp.body.append(tableFrom(people, [
      { label: 'Driver', key: 'name', render: (r) => driverLink(r.person_id, r.name, 'money') },
      { label: 'Still held', key: 'with_driver', num: true, render: (r) => `<b>${esc(money(r.with_driver))}</b>${takenHtml(r.taken)}` },
      { label: 'Holding since', key: 'oldest_open_day', render: sinceCell },
      { label: 'Days held', key: 'days_held', num: true, render: (r) => heldDays(r, stale) },
      people.some((r) => r.opening != null) ? { label: 'Opening count', key: 'opening', num: true,
        render: (r) => (r.opening == null ? '<span class="dim">not counted</span>' : `${esc(money(r.opening))} <span class="dim">${esc(dateStr(r.start_on))}</span>`) } : null,
      { label: 'Cash collected', key: 'collected', num: true, render: (r) => esc(money(r.collected)) },
      some('advanced') ? { label: 'Cash advances', key: 'advanced', num: true, render: (r) => esc(money(r.advanced)) } : null,
      some('kept') ? { label: 'Kept as an advance', key: 'kept', num: true, render: (r) => esc(money(r.kept)) } : null,
      { label: 'Paid by card', key: 'paid_by_card', num: true, render: (r) => (r.paid_by_card == null
        ? '<span class="dim" title="card payments could not be taken off here">—</span>' : esc(money(r.paid_by_card))) },
      { label: 'Handed in', key: 'handed_in', num: true, render: (r) => (r.handed_in ? esc(money(r.handed_in)) : '<span class="dim">none</span>') },
      stmt ? { label: 'Platform’s own figure', key: 'statement_cash', num: true,
        render: (r) => (r.statement_cash == null ? '<span class="dim">—</span>' : `<span class="dim">${esc(money(r.statement_cash))}</span>`) } : null,
      { label: 'Cash trips', key: 'cash_trips', num: true, render: (r) => fmt(r.cash_trips)
        + (r.no_amount ? ` <span class="dim">${fmt(r.no_amount)} without an amount</span>` : '') },
      { label: 'Last cash trip', key: 'last_cash_trip', render: (r) => (r.last_cash_trip ? tripTime(r.plates?.[0], r.last_cash_trip) : '<span class="dim">—</span>') },
      { label: 'Platforms', key: 'platforms', render: (r) => esc(asList(r.platforms).map(sourceLabel).join(', ') || '—') },
      { label: 'Cars', key: 'plates', render: (r) => (r.plates?.length ? r.plates.slice(0, 3).map((x) => entity('vehicle', x, x)).join(', ')
        + (r.plates.length > 3 ? ` <span class="dim">and ${r.plates.length - 3} more</span>` : '') : '<span class="dim">—</span>') },
    ].filter(Boolean), { sortable: true, sortId: 'cash', defaultSort: { key: 'days_held', dir: 'desc' }, cards: true, cardLead: 'name',
      foot: { name: 'Total', with_driver: esc(money(sum(people, 'with_driver'))),
        opening: esc(money(sum(people, 'opening'))), collected: esc(money(sum(people, 'collected'))), advanced: esc(money(sum(people, 'advanced'))), kept: esc(money(sum(people, 'kept'))),
        paid_by_card: people.every((r) => r.paid_by_card == null) ? '—' : esc(money(sum(people, 'paid_by_card'))),
        handed_in: sum(people, 'handed_in') ? esc(money(sum(people, 'handed_in'))) : 'none', statement_cash: `<span class="dim">${esc(money(c.statement_cash))}</span>`,
        cash_trips: fmt(sum(people, 'cash_trips')) } }));
    if (stmt) tp.body.append(el('p', 'cap', 'The platform’s own figure is a check. It is never added to the others.'));
  }

  const noAmt = c.trips?.no_amount || 0;
  const why = Object.entries(c.trips?.no_amount_by || {}).map(([pl, n]) => (pl === 'uber'
    ? `${fmt(n)} on Uber: the amount comes later, on its payments report` : `${fmt(n)} on ${sourceLabel(pl)}: it sent no price for them`)).join('; ');
  const absHost = el('div'); host.append(absHost);
  absenceBand(absHost, [
    { label: 'Cash trips with no amount', hl: noAmt > 0, fig: c.trips?.no_amount == null ? null : fmt(noAmt), none: 'Not shown to your role',
      why: c.trips?.no_amount == null ? null : noAmt ? `${why}. Their cash is not in the figure.` : 'Every cash trip in these dates has an amount.' },
    { label: 'Cash held by drivers before the first day', fig: null, none: 'Not known',
      why: c.note ? 'An opening count is recorded against a driver, not a fleet or a platform, so none is used here.' : c.counted ? `${countOf(c.counted, 'driver')} ${plural(c.counted, 'has', 'have')} an opening count. Nobody has counted the others.`
        : 'No driver has an opening count yet. Enter one under Record, Opening cash balances.' },
    { label: 'Cash on no driver’s name', fig: money(c.unplaced_cash || 0),
      why: c.unplaced_cash ? 'Taken on platform accounts no driver is linked to. It is in the total.' : 'All of the cash is on a named driver.' },
    running.length ? { label: 'Platform’s own figure, this week', fig: null, none: 'Not filed yet',
      why: `${running.map((w) => `${sourceLabel(w.platform)} ${dateStr(w.from)} to ${dateStr(w.to)}`).join(', ')}: ${running[0].why}` } : null,
  ]);
  pageFoot({ colophon: [`${dateStr(c.from)} to ${dateStr(c.to)}`, c.trips == null && hides('BK') ? null : `${fmt(c.trips?.total || 0)} cash trips`, `${heldText(c)} held`].filter(Boolean) }, host);
}

/* ── what hotels, companies and staff owe ─────────────────────────────── */
async function settleReceivables(host) {
  const gen = currentGen();
  loading(host);
  const r = await q('/api/settlement/receivables');
  if (!alive(gen)) return;
  host.innerHTML = '';
  const groups = r.groups || [];
  const g = Object.fromEntries(groups.map((x) => [x.key, x]));
  const got = r.received || {};
  const b = band(host, `As of ${dateStr(r.as_of)}`);
  verdict(b, {
    claim: r.total == null ? 'What is owed is not known' : r.total > 0
      ? `Hotels, companies and staff owe ${money(r.total)}${onlyWords() && ` for rides${onlyWords()}`}`
      : onlyWords() ? `Nobody owes for a ride${onlyWords()}` : 'Nobody owes the fleet for a ride',
    figure: r.total == null ? '—' : money(r.total), unit: 'owed today',
    tone: r.ageing?.buckets?.[3]?.amount > 0 ? 'warn' : null, meta: countOf(r.total_trips, 'booking'),
    sub: r.total == null ? r.total_absent_reason : got.payments ? `${money(got.total)} has been recorded as paid.` : onlyWords() ? `No payment has been recorded for rides${onlyWords()}.`
      : 'No payment has been recorded yet, so every billed ride still counts as owed.',
  });
  const owed = (x, label) => (x ? { label, value: money(x.balance), sub: countOf(x.bookings, 'booking') } : null);
  tiles(b, [
    { ...owed(g.on_account, 'Hotel and company accounts'), hero: true },
    owed(g.salary, 'Staff salary deductions'),
    r.oldest_days == null ? { label: 'Oldest unpaid ride', na: 'nothing is owed' }
      : { label: 'Oldest unpaid ride', value: daysText(r.oldest_days), sub: dateStr(r.oldest_on) },
    { label: 'Over 90 days old', value: money(r.ageing?.buckets?.[3]?.amount || 0), sub: countOf(r.ageing?.buckets?.[3]?.trips || 0, 'booking') },
    got.payments ? { label: 'Payments recorded', value: money(got.total), sub: `last on ${dateStr(got.last_on)}` }
      : { label: 'Payments recorded', na: 'no payment recorded' },
    r.window ? { label: 'New in these dates', value: money(r.window.new_billed), sub: countOf(r.window.new_bookings, 'booking') } : null,
  ], r.total == null ? null : money(r.total));

  /* ── how old it is: the four ages add up to the balance ── */
  const age = panel('How old it is', 'By the date of the ride. The four ages add up to the balance.', 'recv-ageing');
  host.append(age.panel);
  const buckets = r.ageing?.buckets || [];
  if (!r.total) empty(age.body, 'Nothing is owed.');
  else {
    hbars(age.body, buckets.map((x) => ({ label: `${x.label} · ${countOf(x.trips, 'booking')}`, n: +x.amount || 0 })),
      { signed: false, color: '--mk-fill', valueFmt: (v) => money(v) });
    age.body.append(ageingTable(r));
  }

  /* ── who owes it, the two kinds apart ── */
  for (const x of groups) {
    const rows = (r.rows || []).filter((d) => d.settlement_class === x.key);
    const p = panel(`${x.label}: ${money(x.balance)}`, x.key === 'salary'
      ? 'A ride posted against an employee’s salary. The payroll pays it over.' : 'Rides charged to a room, a hotel or a company.', `recv-${x.key}`);
    host.append(p.panel);
    if (!rows.length) { empty(p.body, 'Nothing is owed here.'); continue; }
    p.body.append(tableFrom(rows, [
      { label: 'Debtor', key: 'counterparty', render: (d) => (d.counterparty == null ? `<span class="ent-off">${esc(nameless('no name on record', 'ID', 'CASH'))}</span>` : !d.named ? `<b>${esc(d.counterparty)}</b>`
        : x.key === 'salary' ? entity('driver', d.driver_ext_id, d.counterparty)
          : d.partner_id ? entity('property', d.partner_id, d.counterparty) : esc(d.counterparty)) },
      { label: 'Billed to', key: 'label', render: (d) => esc(d.label) },
      { label: 'Still owed', key: 'amount', num: true, render: (d) => `<b>${esc(money(d.amount))}</b>` },
      { label: 'Bookings', key: 'owing_trips', num: true, render: (d) => fmt(d.owing_trips) },
      { label: 'Billed in all', key: 'billed', num: true, render: (d) => esc(money(d.billed)) },
      { label: 'Received', key: 'received', num: true, render: (d) => (d.received ? esc(money(d.received)) : '<span class="dim">no payment recorded</span>') },
      { label: 'Oldest unpaid ride', key: 'oldest_on', render: (d) => esc(dateStr(d.oldest_on)) },
      { label: 'Age', key: 'age_days', num: true, render: (d) => (d.age_days > 90 ? `<span class="tag bad">${esc(daysText(d.age_days))}</span>`
        : d.age_days > 30 ? `<span class="tag warn">${esc(daysText(d.age_days))}</span>` : esc(daysText(d.age_days))) },
    ], { sortable: true, sortId: `recv-${x.key}`, defaultSort: { key: 'amount', dir: 'desc' }, cards: true, cardLead: 'counterparty',
      foot: { counterparty: 'Subtotal', amount: esc(money(x.balance)), owing_trips: fmt(x.bookings),
        billed: esc(money(sum(rows, 'billed'))), received: sum(rows, 'received') ? esc(money(sum(rows, 'received'))) : 'none recorded' } }));
    const why = rows.find((d) => !d.named)?.name_absent_reason;
    if (why) p.body.append(el('p', 'cap', esc(why)));
  }

  /* ── what has been paid ── */
  const pay = panel('Payments recorded', null, 'recv-paid');
  host.append(pay.panel);
  if (!got.payments) empty(pay.body, 'No payment has been recorded.');
  else {
    pay.body.append(tableFrom(got.list, [
      { label: 'Paid on', key: 'paid_on', render: (x) => esc(dateStr(x.paid_on)) },
      { label: 'Paid by', key: 'grp', render: (x) => esc(g[x.grp]?.label || x.grp) },
      { label: 'Amount', key: 'amount', num: true, render: (x) => esc(money(x.amount)) },
      { label: 'Bookings paid', key: 'bookings', num: true, render: (x) => fmt(x.bookings) },
      { label: 'Rides from', key: 'covers_from', render: (x) => esc(dateStr(x.covers_from)) },
      { label: 'Rides to', key: 'covers_to', render: (x) => esc(dateStr(x.covers_to)) },
      { label: 'Reference', key: 'reference', render: (x) => esc(x.reference || '—') },
      { label: 'Recorded by', key: 'entered_by', render: (x) => esc(x.entered_by ? recorderLabel(x.entered_by) : '—') },
    ], { sortable: true, sortId: 'recv-paid', defaultSort: { key: 'paid_on', dir: 'desc' }, cards: true, cardLead: 'paid_on',
      foot: { paid_on: 'Total', amount: esc(money(sum(got.list, 'amount'))), bookings: fmt(sum(got.list, 'bookings')) },
      capped: got.payments > got.list.length ? `all ${fmt(got.payments)} payments` : null }));
  }
  const add = formLink('hotel-payment', 'Record a hotel payment');
  const inv = formLink('hotel-invoices', 'Which of it is on an invoice, and who has not paid');
  if (add || inv) pay.body.append(formLine(add, inv));

  const none = r.nothing_owed || [];
  const zero = none.reduce((a, d) => a + d.priced_trips, 0);
  const absHost = el('div'); host.append(absHost);
  const unnamed = (r.rows || []).filter((d) => !d.named);
  absenceBand(absHost, [
    unnamed.length ? { label: 'Owed under no name', hl: true, fig: money(sum(unnamed, 'amount')),
      why: 'The bookings name no hotel or employee. The reason is under each table.' }
      : { label: 'Owed under no name', fig: money(0), why: 'Every debtor is named.' },
    { label: 'Bookings with no fare', fig: fmt(r.no_fare_trips || 0),
      why: r.no_fare_trips ? 'They are owed for, and nobody wrote the amount down. They are not in the balance.' : 'Every booking billed after the ride carries a fare.' },
    zero ? { label: 'Bookings with a fare of AED 0.00', fig: fmt(zero), why: `On ${countOf(none.length, 'name')} that ${plural(none.length, 'owes', 'owe')} nothing, so they are not listed.` } : null,
  ]);
  pageFoot({ colophon: [`as of ${dateStr(r.as_of)}`, countOf(r.total_trips, 'unpaid booking'), r.total == null ? null : `${money(r.total)} owed`] }, host);
}
