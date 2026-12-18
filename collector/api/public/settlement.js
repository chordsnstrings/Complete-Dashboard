/* Settlement — who settles the fare, and when.
   ──────────────────────────────────────────────────────────────────────────
   The dashboard already had a payment donut. It was charting fourteen labels,
   the largest of which was `braintree` — the name of a payment processor, which
   tells an operator nothing, and which sat beside `zaakpay`, `kcp_pg` and
   `alipay2` as if the four were different kinds of business.

   Grouped by who owes what to whom, the same column answers three questions
   this fleet actually has and could not previously ask:

     #settlement              mix          — how the fare is settled, by route
     #settlement/cash         cash         — what drivers are holding tonight
     #settlement/receivables  receivables  — what is outstanding, and from whom */

import { donut, hbars, stackedBar, scatter, empty, fmt } from './charts.js';
import { el, esc, panel, loading, tableFrom, kpiRow, tabBar, note, entity,
  dayStr, dateStr, dtStr, timeStr, money, pct, sourceLabel, countOf, plural, verdict,
  UBER_FARE_WHY, contract, glance, secHead, absenceBand, pageFoot, notRepeated } from './ui.js';
import { q, qAll, href, state, windowLabel } from './data.js';

export const SETTLE_TABS = [
  { id: 'mix', label: 'How fares are paid', ic: '◈' },
  { id: 'cash', label: 'Cash in hand', ic: '◧' },
  { id: 'receivables', label: 'Outstanding', ic: '❑' },
];

const TONE = { cash: 'warn', on_account: 'warn', salary: 'warn', complimentary: 'critical',
  card: 'good', wallet: 'good' };

export async function renderSettlement(root, tab = 'mix') {
  root.innerHTML = '';
  root.append(tabBar(SETTLE_TABS, tab, (id) => href('settlement', id === 'mix' ? null : id)));
  const host = el('div', 'stack'); root.append(host);
  await ({ mix: settleMix, cash: settleCash, receivables: settleReceivables }[tab] || settleMix)(host);
}

async function settleMix(host) {
  /* Under the page contract (plan §4 settlement/mix): the verdict and the
     tiles are a 00 band (the verdict's figure not repeated — ruling 7; no
     tile toned, a share is a level), the stacked bar becomes ranked bars,
     the class cards lose their tone borders and keep their links, and the
     two notes are the † band. */
  const ak = contract();
  loading(host);
  const s = await q('/api/settlement/mix');
  host.innerHTML = '';
  if (!s.classes.length) {
    host.append(note('No booking in this range records how it was paid.'));
    return;
  }
  const total = s.classes.reduce((a, c) => a + c.trips, 0);
  const cash = s.classes.find((c) => c.settlement_class === 'cash');
  const owed = s.classes.filter((c) => ['on_account', 'salary'].includes(c.settlement_class));
  const clean = s.classes.filter((c) => ['card', 'wallet'].includes(c.settlement_class));
  const AKM = {};

  /* Fields read off /api/settlement/mix on production: total_trips,
     unlabelled_trips, unlabelled_platforms, and classes[] with
     settlement_class, trips, revenue.

     A settlement route decides whether the fleet already HAS the money. Card
     and wallet are done at the ride; cash is in somebody's hand; on-account
     and salary are owed. The bookings that record no route at all are the ones
     this page cannot say anything about, and they were a subtitle. */
  {
    const atRide = clean.reduce((a, c) => a + c.trips, 0);
    const later = owed.reduce((a, c) => a + c.trips, 0);
    const inHand = cash ? cash.trips : 0;
    const blind = +s.unlabelled_trips || 0;
    const outstanding = inHand + later;
    /* The claim says what the figure MEASURES. It used to read "not settled
       at the ride", which is a different set from the one it counted: cash IS
       settled at the ride — the driver was handed the money — it simply has
       not been banked, while the 2,302 bookings the platform settles
       off-platform are not settled at the ride in any sense and are not in
       this number. The tile directly below it says "Settled at the ride
       54.8%", so the two sentences contradicted each other on one screen. */
    if (ak) { AKM.band = el('section', 'cband'); AKM.band.append(secHead('00', 'At a glance', windowLabel())); host.append(AKM.band); }
    verdict(ak ? AKM.band : host, {
      claim: outstanding
        ? `${Math.round((outstanding / total) * 100)}% of bookings are still to be collected`
        : 'Every booking is already in the bank',
      figure: fmt(outstanding), unit: 'still to collect',
      tone: total && outstanding / total >= 0.3 ? 'warn' : null,
      meta: `${fmt(total)} with a route`,
      sub: `${fmt(atRide)} settled by card or wallet, ${fmt(inHand)} in cash and ${fmt(later)} on `
        + 'account or against salary.'
        + (blind
          ? ` A further ${fmt(blind)} record no route at all${s.unlabelled_platforms?.length
            ? ` (${s.unlabelled_platforms.map(sourceLabel).join(', ')})` : ''} — this page can say `
            + 'nothing about those.'
          : ''),
    });
  }

  const MIX_TILES = [
    { label: 'Bookings with a settlement route', value: fmt(total),
      sub: s.unlabelled_trips ? `${fmt(s.unlabelled_trips)} record none` : 'all of them' },
    { label: 'Settled at the ride', value: pct((clean.reduce((a, c) => a + c.trips, 0) / total) * 100, 1),
      sub: 'card and wallet — no cash risk, nothing outstanding', tone: 'good' },
    { label: 'Paid in cash', value: cash ? pct((cash.trips / total) * 100, 1) : '—',
      sub: cash ? `${fmt(cash.trips)} bookings` : null, tone: 'warn' },
    { label: 'Settled after the ride', value: pct((owed.reduce((a, c) => a + c.trips, 0) / total) * 100, 1),
      sub: 'on account or against salary', tone: owed.length ? 'warn' : null },
    /* The largest route the summary row was leaving out.
       ─────────────────────────────────────────────────────────────────────
       The three tiles above cover card+wallet, cash, and on-account+salary —
       54.6%, 22.1% and 2.7% on this fleet, which is 79.4% of the bookings. The
       missing fifth was almost all ONE route: settled off-platform, 18.8%,
       2,206 bookings. It has a card further down like every other route, and a
       reader who stops at the tiles — which is what a tile row is for — was
       left with a fifth of the fleet's settlements unaccounted and no hint
       that the remainder was anything in particular.

       It belongs in the summary on its own merits, too: money settled outside
       the app is the route an operator most wants counted, and the one this
       page can say least about. */
    (() => {
      const off = s.classes.find((c) => c.settlement_class === 'off_platform');
      if (!off) return null;
      /* The tone was `warn` because this route was the one the page could say
         least about. It can say plenty now: the payments report prices these
         rides like any other, at a slightly HIGHER average fare than card or
         cash, with nothing collected in cash and Uber's usual quarter taken
         out. So the sub says what they earned where that is known, and the
         warning is kept only while the money for them is still uncollected —
         which is a statement about this product's collection, not about the
         rides. */
      const known = off.priced_trips > 0;
      return { label: 'Settled off-platform', value: pct((off.trips / total) * 100, 1),
        sub: known
          ? `${fmt(off.trips)} bookings — settled outside the app, and paid for like any other: `
            + `${money(off.revenue)} over the ${fmt(off.priced_trips)} of them whose fare has been `
            + `collected, at ${money(off.avg_fare, 'AED', 2)} a ride`
          : `${fmt(off.trips)} bookings — settled outside the app, and no fare for them has been `
            + 'collected yet, so their value is not known here',
        tone: known ? null : 'warn' };
    })(),
    /* Whatever the four tiles above do not name. They covered card, wallet,
       cash, on-account, salary and off-platform — 98.2% — under a first tile
       reading "11,758, all of them", leaving 208 bookings in `adjustment` and
       `complimentary` with no tile and no mention. Computed as a remainder
       rather than from a list, so a route a provider invents next month shows
       up here instead of quietly leaving the tiles short of 100%. */
    (() => {
      const NAMED = new Set(['card', 'wallet', 'cash', 'on_account', 'salary', 'off_platform']);
      const rest = s.classes.filter((c) => !NAMED.has(c.settlement_class));
      const n = rest.reduce((a, c) => a + c.trips, 0);
      if (!n) return null;
      return { label: 'Everything else', value: pct((n / total) * 100, 1),
        sub: `${countOf(n, 'booking')} — ${rest.map((c) => `${c.label || c.settlement_class} `
          + `${fmt(c.trips)}`).join(', ')}. The tiles above and this one cover every booking.` };
    })(),
  ];
  if (ak) {
    /* The route count folds into the band's opening line (the plan), and no
       tile keeps a tone. */
    const [routes, ...rest] = MIX_TILES;
    const line = el('p', 'cap');
    line.textContent = `${routes.value} bookings with a settlement route — ${routes.sub}.`;
    AKM.band.append(line);
    const tl = el('div'); AKM.band.append(tl);
    /* "Paid in cash" printed a bare dash when no booking was: that is a
       measured nought, and says so. */
    glance(tl, rest.filter(Boolean).map((t, i) => ({ ...t, tone: null, hero: i === 0,
      ...(t.label === 'Paid in cash' && !cash ? { value: pct(0, 1), sub: 'no booking in this window was paid in cash' } : {}) })));
  } else host.append(kpiRow(MIX_TILES));

  const { panel: p0, body: b0 } = panel('Every booking, by how it was paid', null);
  if (ak) {
    /* Ranked bars: one per class with its count and share. Cleared at the
       ride (card, wallet) is ink; every other route grey — the only split
       this page judges. */
    const cleared = new Set(['card', 'wallet']);
    hbars(b0, [...s.classes].sort((a, b) => b.trips - a.trips).map((c) => ({ label: c.label, n: c.trips, cls: c.settlement_class })),
      { signed: false, colorFor: (d) => (cleared.has(d.cls) ? '--ink' : '--grey'),
        shareOf: (d) => (total ? `${(d.n / total * 100).toFixed(1)}%` : null) });
    b0.append(el('p', 'cap', 'Ink is settled at the ride (card and wallet); grey is every route where the money is somewhere else first.'));
  } else stackedBar(b0, s.classes.map((c) => ({ label: c.label, n: c.trips })));
  host.append(p0);

  /* Each card is a route. They were plain divs — the Cash card printed 2,650
     bookings and did not link to the Cash tab, and "On account" and "Salary
     deduction" did not link to Outstanding, on a page whose whole structure is
     three tabs answering exactly those three questions. */
  const TAB = { cash: ['settlement', 'cash'], on_account: ['settlement', 'receivables'],
    salary: ['settlement', 'receivables'], complimentary: ['corporate', 'leakage'] };
  const wrap = el('div', 'cards'); host.append(wrap);
  s.classes.forEach((c) => {
    const to = TAB[c.settlement_class];
    const card = el(to ? 'a' : 'div', `card t-${ak ? 'flat' : (TONE[c.settlement_class] || 'flat')}${to ? ' card-link' : ''}`);
    if (to) card.href = href(...to);
    /* An average over a tenth of the rows is not the average of the class.
       Wallet reported "Average fare AED 101.70" from 10 priced bookings of
       2,753, beside Card's AED 61.27 from 246 of 3,779 — two numbers a reader
       would compare, computed over 0.4% and 6.5% of their populations. */
    const cover = c.trips ? (c.priced_trips / c.trips) * 100 : 0;
    const thin = cover < 50;
    card.innerHTML = `
      <div class="card-h"><b>${esc(c.label)}</b><span class="num">${fmt(c.trips)}</span></div>
      <div class="card-n num">${pct(c.trip_share_pct, 1)}</div>
      <p>${esc(c.meaning || '')}</p>
      <dl>
        <div><dt>Revenue</dt><dd class="num">${c.revenue == null ? 'not reported' : money(c.revenue)}</dd></div>
        <div><dt>Average fare</dt><dd class="num${thin ? ' dim' : ''}"${thin
    ? ` title="over only ${c.priced_trips} of ${c.trips} bookings — too little coverage to compare against another route"`
    : ''}>${c.avg_fare == null ? 'not reported'
    : `${money(c.avg_fare, 'AED', 2)}${thin ? ' *' : ''}`}</dd></div>
        <div><dt>Priced bookings</dt><dd class="num">${fmt(c.priced_trips)} of ${fmt(c.trips)}<span class="dim"> · ${pct(cover, 0)}</span></dd></div>
        <div><dt>Channels</dt><dd>${esc(c.platforms.map(sourceLabel).join(', '))}</dd></div>
      </dl>
      ${to ? '<p class="cap">Open →</p>' : ''}`;
    wrap.append(card);
  });
  if (s.classes.some((c) => c.trips && (c.priced_trips / c.trips) * 100 < 50)) {
    host.append(el('p', 'cap',
      '* the average is over fewer than half of that route\'s bookings, so it describes the priced '
      + 'minority rather than the route. Two starred averages are not comparable with each other.'));
  }

  if (ak) {
    const absHost = el('div'); host.append(absHost);
    absenceBand(absHost, [
      { label: 'Bookings with no route', hl: true, fig: fmt(+s.unlabelled_trips || 0),
        why: s.unlabelled_trips ? `${fmt(s.unlabelled_trips)} bookings carry no payment label at all`
          + `${s.unlabelled_platforms.length ? ` (${s.unlabelled_platforms.map(sourceLabel).join(', ')})` : ''} and are left out `
          + 'of every share above rather than counted as cash.' : 'Every booking in this window records how it was paid.' },
      { label: 'Revenue "not reported"', fig: 'Not zero',
        why: `${UBER_FARE_WHY}, so for a route that is mostly Uber the count is known and the value follows behind it — `
          + 'inventing a number in the meantime is how this dashboard once reported an average fare of AED 6.98. Where a fare '
          + 'IS shown it is the gross the rider was charged; Uber keeps a quarter of it.' },
    ]);
    pageFoot({ colophon: [windowLabel(), `${fmt(total)} bookings with a route`] }, host);
    return;
  }
  if (s.unlabelled_trips) {
    host.append(note(`${fmt(s.unlabelled_trips)} bookings carry no payment label at all`
      + `${s.unlabelled_platforms.length ? ` (${s.unlabelled_platforms.map(sourceLabel).join(', ')})` : ''} and are left out `
      + 'of every share above rather than counted as cash.'));
  }
  host.append(note(`"Revenue: not reported" is not zero. ${UBER_FARE_WHY}, so for a route that is `
    + 'mostly Uber the count is known and the value follows behind it — and inventing a number in '
    + 'the meantime is how this dashboard once reported an average fare of AED 6.98. Where a fare '
    + 'IS shown it is the gross the rider was charged; Uber keeps a quarter of it.'));
}

async function settleCash(host) {
  loading(host);
  /* The platforms' own cash figure, beside the per-booking one.
     Three pages of this product carry a "cash" number — the Revenue tile, the
     Finance tile and this page — and no two agreed, because each reads a
     different source and none named which. This page measures cash from
     BOOKINGS that report a fare (8.5% of them); the payout statements report
     what the platforms say drivers took. Both are here now, labelled. */
  /* Under the page contract (plan §4 settlement/cash): a 00 band (Value we
     can see is the verdict's figure, so it is not a tile — ruling 7), the
     platforms' figure worded as smaller OR larger from the numbers (the
     plan's FIX: it always said "the larger of the two"), two readings of
     the same cash driver by driver, the table unchanged, and a † band with
     Cash banked computed from the hand-in record. */
  const ak = contract();
  const [c, rev, hand] = await Promise.all([
    q('/api/settlement/cash-exposure'),
    q('/api/revenue').catch(() => null),
    ak ? qAll('/api/ledger/entries', { type_code: 'cash_deposit' }).catch(() => null) : null,
  ]);
  host.innerHTML = '';
  const reported = rev && rev.totals
    ? (rev.totals.cash != null || rev.totals.statement_cash != null
      ? (+rev.totals.cash || 0) + (+rev.totals.statement_cash || 0) : null)
    : null;
  /* THE RUNNING UBER WEEK IS NOT IN EITHER STATEMENT FIGURE (CAL-M1b review).
     ─────────────────────────────────────────────────────────────────────────
     /api/revenue and this page's own endpoint leave the week Uber has not
     filed out of statement cash: its REST rows are only the cash taken since
     each driver's last daily payout. The tile below and the Statement cash
     column then fell back on their old absences — "no payout statement
     covers this window", "the platform statement feeds reach back about 192
     days" — neither of which is why. Measured on production for 14–17 Dec
     2026: Uber's payouts carry no cash (0 rows) and the only statement rows
     are the running week's REST rows (637 over 14–20 Dec), so with them left
     out the tile would read "—" over a reason that is false. The running
     week is named, with the true reason, on the tile, the column and the
     row. */
  const runningSpan = (ws) => ws.map((w) => `${sourceLabel(w.platform)} ${dayStr(w.from)} to ${dayStr(w.to)}`)
    .join(', ') + (ws.length === 1 ? ' is' : ' are');
  const revRunning = (rev?.running_week || []).filter((w) => w && w.from);
  const reportedRunning = revRunning.length
    ? `. ${runningSpan(revRunning)} not in it: ${revRunning[0].why}`
    : '';
  const reportedNone = revRunning.length
    ? `no filed payout statement reports cash for this window — ${runningSpan(revRunning)} left out: `
      + revRunning[0].why
    : 'no payout statement covers this window';
  const colRunning = (c.running_week || []).filter((w) => w && w.from);
  const AKC = {};
  /* Fields read off /api/settlement/cash-exposure on production:
     total_cash_trips, total_cash_value_known, value_known_pct, and the
     per-driver rows. Cash in a driver's hand is the fleet's money somewhere
     else, and the number that matters is how much of it we cannot even see —
     a cash booking with no fare on it is real money with no figure attached. */
  {
    const known = +c.total_cash_value_known || 0;
    const seen = c.value_known_pct == null ? null : +c.value_known_pct;
    const blind = seen == null ? null : Math.round(100 - seen);
    if (ak) { AKC.band = el('section', 'cband'); AKC.band.append(secHead('00', 'At a glance', windowLabel())); host.append(AKC.band); }
    AKC.figure = money(known);
    /* Completed cash trips only, at the platform's own cash figure where it
       has one (the API reads trip_cash since CAL-C1). A trip with no amount
       is one the platform has not priced YET — not a booking that never ran,
       which put no cash in a hand and is no longer counted. */
    verdict(ak ? AKC.band : host, {
      claim: blind
        ? `${blind}% of cash trips have no amount yet`
        /* TAKEN, not held (the review of the cash fixes): this is every
           completed cash trip's amount, with no card taken off and no
           hand-in, so it is what went INTO drivers' hands. What is still
           there is Finance's Cash in hand. */
        : known ? `${money(known)} was taken in cash` : 'No cash trip in this window',
      figure: money(known), unit: 'we can put a figure on',
      tone: blind != null && blind >= 40 ? 'warn' : null,
      meta: `${fmt(c.total_cash_trips)} completed cash trips`,
      sub: blind
        ? `The figure above is over the ${Math.round(seen)}% the platforms have priced — the rest are completed trips `
          + 'whose amount the platform has not sent yet, so this is a floor and not a total.'
        : 'Every completed cash trip in this window has an amount.',
      recommend: reported != null && reported > known
        ? `The platforms' own statements say ${money(reported)} — a different measurement of the same `
          + 'money, and the larger of the two.'
        : null,
    });
  }

  const CASH_TILES = [
    { label: 'Cash trips (completed)', value: fmt(c.total_cash_trips), sub: 'driver collected the money directly' },
    { label: 'Value we can see', value: money(c.total_cash_value_known),
      sub: `over the ${pct(c.value_known_pct, 0)} of completed cash trips with an amount: the platform’s own `
        + 'cash-collected figure where it filed one, the price otherwise — taken in cash, before card and hand-ins '
        + '(what is still held is Finance’s Cash in hand)',
      tone: c.value_known_pct != null && c.value_known_pct < 60 ? 'warn' : null },
    /* Two numbers for one thing on one page, again — this tile reads the
       whole fleet's statements and the Statement cash column below reads the
       people who took a cash BOOKING, so they are a superset and a subset and
       differed by AED 2,814 on production with nothing on screen saying why.
       The tile now names the part that belongs to the list under it. */
    reported != null
      ? { label: 'Cash the platforms report', value: money(reported),
        sub: 'from the payout statements, not from per-booking fares — a different measurement of '
          + 'the same money, and the larger of the two'
          /* NOT "of it": the tile reads every statement the fleet holds,
             including the lines the operator could not tie to a name, and the
             column below reads only the people who took a cash BOOKING. The
             two are not a whole and its part in either direction, and saying
             they were produced a part larger than its whole on production. */
          + (c.total_statement_cash != null
            ? `. The column below reads the same statements per person and comes to `
              + `${money(c.total_statement_cash)} across the `
              + `${countOf(c.statement_cash_drivers || 0, 'person', 'people')} on this list`
            : '')
          + reportedRunning }
      : { label: 'Cash the platforms report', value: '—',
        sub: reportedNone },
    /* Counted in the database. This was c.drivers.length — the length of a
       list the endpoint caps at 200 — under a label that reads as a fleet
       fact. It is right until the fleet has more than 200 drivers taking cash,
       and then it is quietly a cap. */
    /* PEOPLE, and the rows they occupy, said separately.
       ────────────────────────────────────────────────────────────────────
       driver_count was a count of ROWS — one per (name, platform id) — under
       a label that says drivers, and it read 252 on a fleet of 151 people who
       drove. It is folded on the merge register now (api/analytics_routes.js
       records the measurement). The list below still shows one row per
       account on purpose, so the sub-line says how many rows those people
       occupy rather than pretending the two numbers are the same. */
    { label: 'Drivers holding cash', value: fmt(c.driver_count ?? c.drivers.length),
      sub: (c.driver_rows && c.driver_count && c.driver_rows > c.driver_count
        ? `across ${fmt(c.driver_rows)} platform accounts`
        : (c.truncated ? `${fmt(c.drivers.length)} shown below` : 'every one of them listed below')),
      cohort: c.drivers.length ? 'settlement-cash' : null },
  ];
  if (ak) {
    const known = +c.total_cash_value_known || 0;
    const byLabel = Object.fromEntries(CASH_TILES.map((t) => [t.label, t]));
    const plat = byLabel['Cash the platforms report'];
    const cmpWord = reported == null ? '' : reported > known ? 'the larger of the two' : reported < known ? 'the smaller of the two' : 'the same figure';
    const tl = el('div'); AKC.band.append(tl);
    glance(tl, notRepeated([
      { ...byLabel['Value we can see'], tone: null },
      reported != null
        ? { ...plat, hero: true, sub: 'from the payout statements, not from per-booking fares — a different measurement of the same money, '
          + `and ${cmpWord}` + (c.total_statement_cash != null
            ? `. The column below reads the same statements per person and comes to ${money(c.total_statement_cash)} across the `
              + `${countOf(c.statement_cash_drivers || 0, 'person', 'people')} on this list` : '')
          + reportedRunning }
        : { label: 'Cash the platforms report', hero: true, na: reportedNone },
      byLabel['Cash trips (completed)'],
      byLabel['Drivers holding cash'],
    ], AKC.figure).tiles);
    if (c.drivers.length) {
      const sp = panel('Two readings of the same cash, driver by driver',
        'x is the cash amount of the completed cash trips; y is what the platform\u2019s own statement says they took. Never added.', 'cash-scatter');
      host.append(sp.panel);
      const both = c.drivers.filter((r) => r.cash_value != null && r.statement_cash != null);
      const one = c.drivers.length - both.length;
      if (!both.length) empty(sp.body, 'No row carries both readings in this window.');
      else {
        scatter(sp.body, both.map((r) => ({ name: r.driver_name, ext: r.driver_ext_id, v: +r.cash_value, st: +r.statement_cash })),
          { x: 'v', y: 'st', label: 'name', xLabel: 'value known', yLabel: 'statement cash',
            xFmt: (v) => money(v), yFmt: (v) => money(v),
            onClick: (r) => { if (r.ext) location.hash = href('driver', r.ext); } });
      }
      sp.body.append(el('p', 'cap', esc(`${fmt(both.length)} of ${fmt(c.drivers.length)} rows carry both readings; `
        + `${fmt(one)} carry only one, and a dot needs both.`)));
    }
  } else host.append(kpiRow(CASH_TILES));
  if (c.caveat) host.append(note(c.caveat));
  if (!c.drivers.length) return empty(host, 'No cash booking in this window');
  /* Sortable, and defaulting to the column somebody actually reconciles on.
     The list arrives ordered by cash bookings, so the driver holding the most
     KNOWN money — AED 1,566 — sat 38th behind thirty-seven rows reading "—",
     and there was no way to reach him but to scroll. */
  /* ROWS, because that is what the table below contains. One row per platform
     account is deliberate — the statement is filed under the NAME and both
     spellings have to be findable — so the heading counts rows and the tile
     above counts people, and neither pretends to be the other. */
  const cp = panel(`Who is holding it — ${countOf(c.drivers.length, 'row')}`
    + (c.driver_count && c.drivers.length > c.driver_count
      ? ` for ${fmt(c.driver_count)} ${c.driver_count === 1 ? 'person' : 'people'}` : ''),
    'One row per person. Value known is the cash amount of that driver\u2019s completed cash trips — the '
    + 'platform\u2019s own cash-collected figure where it filed one, the price otherwise — and Coverage is the '
    + 'share of them with an amount; Statement cash is what the platform\u2019s own '
    + 'weekly statement says they took. Two measurements of the same money from opposite sides — '
    + 'never added together. The statement is filed under the driver\u2019s name, so where this '
    + 'fleet spells one person two ways both rows show that person\u2019s money and are marked \u2020; '
    + 'the tile above counts it once.');
  host.append(cp.panel);
  cp.body.append(tableFrom(c.drivers, [
    { label: 'Driver', key: 'driver_name', render: (r) => entity('driver', r.driver_ext_id, r.driver_name) },
    { label: 'Cash trips', key: 'cash_trips', num: true },
    { label: 'Value known', key: 'cash_value', num: true,
      render: (r) => (r.cash_value
        ? money(r.cash_value)
        : '<span class="ent-off" title="none of this driver’s completed cash trips has an amount yet">—</span>') },
    { label: 'Coverage', key: 'value_known_pct', num: true, render: (r) => pct(r.value_known_pct, 0) },
    /* The column that answers the question this page is for. Value known is
       the fares of the cash bookings that carry one, and Uber's export carries
       none — so it read "—" for 106 of the 140 people listed, above a fleet
       tile confidently reporting the platforms' own cash figure. The figure
       behind that tile is per person, and this is it: what the platform's
       weekly statement says this driver took in cash.

       Its own column, never merged into Value known. The two measure the same
       cash from opposite sides — one from the bookings, one from the payout —
       and adding them counts it twice. */
    { label: 'Statement cash', key: 'statement_cash', num: true,
      /* The running Uber week is the true reason where it applies (CAL-M1b
         review): its REST rows are in the window and deliberately not here. */
      absent: colRunning.length
        ? `no filed payout statement in this window reports cash for anybody on this list — `
          + `${runningSpan(colRunning)} left out: ${colRunning[0].why}`
        : 'no payout statement in this window reports cash for anybody on this list — the '
          + 'platform statement feeds reach back about 192 days',
      render: (r) => (r.statement_cash == null
        ? `<span class="ent-off" title="${esc(colRunning.length
          ? `no filed payout statement in this window reports cash for this person; `
            + `${runningSpan(colRunning)} left out: ${colRunning[0].why}`
          : 'no payout statement in this window reports cash for this person')}">—</span>`
        : `${money(r.statement_cash)}<span class="dim" title="the platform's own weekly statement, over ${
          r.statement_days} day${r.statement_days === 1 ? '' : 's'} it covers"> stmt</span>${
          /* The statement is filed under the NAME, and this fleet spells one
             man's name two ways under two platform ids. Both rows show the
             money — a reader searching either spelling has to find it — and
             both say it is the same money, so nobody adds the column up. */
          r.statement_name_rows > 1
            ? `<span class="dim" title="filed under this name, which ${r.statement_name_rows} rows on this list share — the same money, not one figure each">†</span>`
            : ''}`) },
    { label: 'Channels', key: 'platforms', render: (r) => esc((r.platforms || []).map(sourceLabel).join(', ')) },
    { label: 'Vehicles', key: 'plates',
      render: (r) => ((r.plates || []).slice(0, 3).map((pl) => entity('vehicle', pl, pl)).join(' ')
        || '<span class="ent-off">none recorded</span>') },
    { label: 'Last cash trip', key: 'last_cash_trip',
      sortValue: (r) => (r.last_cash_trip ? Date.parse(r.last_cash_trip) : null),
      render: (r) => (r.last_cash_trip ? `${dateStr(r.last_cash_trip)} ${timeStr(r.last_cash_trip)}` : '—') },
  ], { sortable: true, sortId: 'cash', defaultSort: { key: 'cash_value', dir: 'desc' },
    capped: c.truncated ? `all ${fmt(c.driver_count)} drivers holding cash` : null }));
  /* Why most of a column is dashes, said once under the table rather than
     forty-two times in a tooltip.
     ─────────────────────────────────────────────────────────────────────
     bin/render-audit.mjs: "Value known is empty in 42 of 45 rows". It is, and
     the reason is in the caption above — the fares of a driver's cash bookings
     THAT CARRY ONE — but a reader scanning the column sees forty-two gaps and
     a definition, not an explanation of what they are looking at. The per-cell
     title says it, and nobody hovers forty-two cells; a phone cannot hover at
     all.

     Counted from the rows, and the silent channels named from the rows too: a
     hard-coded "Uber publishes no cash fare" would read correctly today and be
     wrong the day it starts, or the day another channel stops. */
  const priced = c.drivers.filter((r) => r.cash_value != null);
  const blank = c.drivers.length - priced.length;
  if (blank) {
    const pricedOn = new Set(priced.flatMap((r) => r.platforms || []));
    const silent = [...new Set(c.drivers.filter((r) => r.cash_value == null)
      .flatMap((r) => r.platforms || []))].filter((pl) => !pricedOn.has(pl));
    const stmt = c.drivers.filter((r) => r.statement_cash != null).length;
    cp.body.append(el('p', 'cap',
      `Value known is empty on ${blank} of these ${fmt(c.drivers.length)} rows: none of those `
      + `${plural(blank, 'driver', 'drivers')}\u2019 completed cash trips has an amount yet`
      + (silent.length ? ` (${silent.map((pl) => esc(sourceLabel(pl))).join(' or ')})` : '')
      + `${c.caveat ? ` \u2014 ${esc(c.caveat)}` : '.'} Statement cash beside it is the same money `
      + `seen from the payout side, and it is filled on ${fmt(stmt)} of them.`
      /* CAL-M1b: the running Uber week is not in that column, and why. */
      + ((c.running_week || []).length
        ? ` It leaves out ${c.running_week.map((w) => `${esc(sourceLabel(w.platform))} ${esc(dayStr(w.from))} to ${esc(dayStr(w.to))}`).join(', ')}: `
          + `${esc(c.running_week[0].why)}.`
        : '')));
  }
  /* The cap belongs with the table it caps, not adrift below it. */
  if (c.truncated) cp.body.append(note(
    `Listing the ${fmt(c.drivers.length)} drivers holding the most cash, of ${fmt(c.driver_count)}. `
    + 'The totals above are over all of them.'));
  if (ak) { cashAbsence(host, c, hand); return; }
  host.append(note('A fare collected by a supervisor is deliberately excluded: this is the money a '
    + 'driver personally ends a shift holding, which is the number a cash-handling control is sized on. '
    + 'It is also why this page counts fewer cash trips than the mix tab beside it — the difference '
    + 'is the supervisor-collected ones, which are the fleet\'s money already, and the cash bookings that '
    + 'never ran, which put no cash in anybody\'s hand.'));
}
function cashAbsence(host, c, hand) {
  const rows = hand?.totals?.rows || 0;
  const handed = hand?.totals?.cash;
  const span = hand && (hand.from || hand.to) ? `between ${hand.from || 'the first entry'} and ${hand.to || 'today'}` : 'over the whole record';
  const seen = c.value_known_pct == null ? null : +c.value_known_pct;
  const absHost = el('div'); host.append(absHost);
  absenceBand(absHost, [
    /* Handed in is not banked: the hand-in record is a driver giving cash
       to the fleet, and no bank statement is read by this product. So this
       is absent whatever the hand-in record holds, and says what it holds. */
    { label: 'Cash banked', fig: null, none: hand ? 'Not measured' : 'Not loaded',
      why: hand ? 'No bank statement is read by this product, so what reached the bank is not measured. '
        + `The hand-in record — a driver handing cash to the fleet — holds ${countOf(rows, 'entry', 'entries')} ${span}`
        + `${rows && handed != null ? `, ${money(Math.abs(handed))} in all` : ''}.`
        : 'The hand-in record did not answer, so not even the cash handed to the fleet is known here.' },
    { label: 'Completed cash trips with no amount', hl: true, fig: seen == null ? null : pct(100 - seen, 0), none: 'Not measured',
      why: 'A completed cash trip with no amount is real money with no figure against it yet; the value we can see is a floor, not a total.' },
    { label: 'Collected by a supervisor', fig: 'Left out',
      why: 'A fare collected by a supervisor is the fleet\u2019s money already, so it is excluded: this is what a driver personally ends a shift holding.' },
    { label: 'Statement cash, by name', fig: 'Filed by name',
      why: 'The platform\u2019s statement is filed under the driver\u2019s name; where one person is spelled two ways both rows show the same money (†) and it is counted once above.' },
  ]);
  pageFoot({ colophon: [windowLabel(), `${fmt(c.total_cash_trips)} completed cash trips`] }, host);
}

async function settleReceivables(host) {
  /* Under the page contract (plan §4 settlement/receivables): the three
     tiles and "bookings with no fare" as a 00 band, the ageing table as bars
     of amount per bucket (every column kept in the labels), the age pills'
     tones through the foundation, and the exposure note in the † band. */
  const ak = contract();
  loading(host);
  const r = await q('/api/settlement/receivables');
  host.innerHTML = '';
  const RECV_TILES = [
    /* Every one of these three came off the visible list, which the endpoint
       caps at 200 counterparties ordered by amount. An outstanding figure that
       silently excludes its own tail is worse than none, because somebody will
       reconcile against it. All three are computed over the table now. */
    { label: 'Outstanding', value: money(r.total),
      sub: `across ${fmt(r.total_trips)} bookings`
        + (r.priced_trips < r.total_trips
          ? `, ${fmt(r.total_trips - r.priced_trips)} of which carry no fare` : '') },
    { label: 'Counterparties', value: fmt(r.counterparties ?? r.rows.length),
      sub: r.truncated ? `${fmt(r.rows.length)} shown below` : 'every one of them listed below' },
    /* The ageing used to be computed INSIDE the window, so the oldest debt at
       days=7 was at most seven days old and the >60-day warn tone was
       unreachable below a 60-day range. RECV_TO_DATE binds only the upper end
       now, and the response says so in ages_over_all_time, so the tile can
       finally mean what it has always said. */
    { label: 'Oldest debt', value: r.oldest_days != null ? countOf(r.oldest_days, 'day') : '—',
      sub: r.ages_over_all_time
        ? 'since the earliest unsettled booking on record'
        : `bounded by the window: this is the oldest inside the selected range, not the oldest debt `
          + 'the fleet holds',
      tone: (r.oldest_days ?? 0) > 60 ? 'warn' : null },
  ];
  if (ak) {
    const band = el('section', 'cband');
    band.append(secHead('00', 'At a glance', windowLabel()));
    host.append(band);
    const tl = el('div'); band.append(tl);
    const noFare = r.total_trips != null && r.priced_trips != null ? +r.total_trips - +r.priced_trips : null;
    glance(tl, [{ ...RECV_TILES[0], hero: true }, RECV_TILES[1], { ...RECV_TILES[2], tone: null },
      noFare == null || noFare < 0
        ? { label: 'Bookings with no fare', na: noFare == null ? 'the answer does not count priced bookings'
          : 'the answer counts more priced bookings than bookings, so the difference is not a count of anything' }
        : { label: 'Bookings with no fare', value: fmt(noFare),
          sub: noFare ? 'owed, with no amount against them — the outstanding figure is over the rest' : 'every outstanding booking carries a fare' }]);
  } else host.append(kpiRow(RECV_TILES));
  /* r.ageing.buckets, not r.buckets.
     ─────────────────────────────────────────────────────────────────────
     The endpoint has always nested these one level down, inside `ageing`
     beside the as-at date and the note that explains them. This read the top
     level, found undefined, and the guard did the rest: the panel was ABSENT
     rather than empty, so there was nothing on the page to look wrong. Live
     on 2026-09-01 it was hiding four populated rows — 318 bookings and
     AED 36,739 in 0-30 days, 247 and AED 33,695 in 31-60 — AED 70,434 of
     outstanding receivables that the endpoint computed, shipped, and nobody
     ever saw. */
  const buckets = r.ageing?.buckets;
  if (ak && buckets?.length) {
    const ap = panel('How old the unpaid work is', 'Amount per age, with its bookings and counterparties. A bucket with nothing in it is a measured nought.', 'recv-ageing');
    host.append(ap.panel);
    hbars(ap.body, buckets.map((x) => ({ label: `${x.label} · ${countOf(x.trips || 0, 'booking')}, ${countOf(x.counterparties || 0, 'counterparty', 'counterparties')}`,
      n: +x.amount || 0 })), { signed: false, color: '--mk-fill', valueFmt: (v) => (v ? money(v) : 'nothing outstanding') });
    ap.body.append(el('p', 'cap',
      `${esc(r.ageing.note || '')} The tiles above cover the selected window; these bars cover `
      + `every unsettled booking up to ${dateStr(r.ageing.as_at)}, which is why their total is larger.`));
  } else if (buckets?.length) {
    host.append(tableFrom(buckets, [
      { label: 'Age', key: 'label' },
      { label: 'Counterparties', key: 'counterparties', num: true },
      { label: 'Bookings', key: 'trips', num: true },
      { label: 'Amount', key: 'amount', num: true, render: (x) => money(x.amount) },
    ], { compact: true }));
    /* Which population, said beside the numbers rather than left to be
       inferred. The tiles above are the window — AED 570 across 7 bookings on
       production today — and this table is every unsettled booking up to the
       end of it: AED 70,954 across 571. Both are right and they are not the
       same question, and a reader who meets them stacked without a sentence
       between them is entitled to conclude one of them is broken. */
    host.append(el('p', 'cap',
      `${esc(r.ageing.note || '')} The tiles above cover the selected window; this table covers `
      + `every unsettled booking up to ${dateStr(r.ageing.as_at)}, which is why its total is larger.`));
  }
  if (!r.rows.length) return empty(host, 'Nothing outstanding in this window');
  const rp = panel(`Who owes it — ${countOf(r.rows.length, 'counterparty', 'counterparties')}`,
    'A ride settled against a salary is owed by the person it comes out of, so it is listed under their '
    + 'name; a ride charged to an account is listed under the property. Ordered by amount.');
  host.append(rp.panel);
  rp.body.append(tableFrom(r.rows, [
    /* Branch on the CLASS, not on which id happens to be present. A salary
       deduction row carries both a `partner_id` (the "Office" partner that
       booked the ride) and a `driver_ext_id` (the person who owes it), and
       this tested partner_id first — so nine driver names opened a property
       page, all of them the same property. */
    { label: 'Owed by', key: 'counterparty', render: (x) => (x.settlement_class === 'salary'
      ? entity('driver', x.driver_ext_id, x.counterparty)
      : entity('property', x.partner_id, x.counterparty)) },
    { label: 'Route', key: 'label' },
    { label: 'Bookings', key: 'trips', num: true },
    { label: 'Amount', key: 'amount', num: true, render: (x) => money(x.amount) },
    { label: 'Oldest', key: 'oldest', render: (x) => dateStr(x.oldest) },
    { label: 'Age', key: 'age_days', num: true,
      render: (x) => (x.age_days == null ? '—'
        : `<span class="pill ${x.age_days > 90 ? 'bad' : x.age_days > 60 ? 'warn' : ''}">${x.age_days}d</span>`) },
    { label: 'Newest', key: 'newest', render: (x) => dateStr(x.newest) },
  ], { sortable: true, sortId: 'recv', defaultSort: { key: 'amount', dir: 'desc' },
    capped: r.truncated ? `all ${fmt(r.counterparties)} counterparties` : null }));
  if (ak) {
    const absHost = el('div'); host.append(absHost);
    absenceBand(absHost, [
      { label: 'Whether any of it has since been collected', fig: null, none: 'Not in this data',
        why: '"Outstanding" means the fare was recorded as settled after the ride — charged to a room, to a property account, '
          + 'or against an employee\u2019s salary. Whether it has since been collected is not in this data: this is the exposure, not the ledger.' },
    ]);
    pageFoot({ colophon: [windowLabel(), `${money(r.total)} outstanding`] }, host);
    return;
  }
  host.append(note('"Outstanding" here means the fare was recorded as settled after the ride — '
    + 'charged to a room, to a property account, or against an employee’s salary. Whether it has since '
    + 'been collected is not in this data; this is the exposure, not the ledger.'));
}
