/* The Action list (#playbook).
   ─────────────────────────────────────────────────────────────────────
   Every other page in this product answers a question. This one tells somebody
   to go and do something, which is a much stronger claim, so each row carries
   three things a question never has to: how big it is, how the size was
   computed, and how certain that is.

   Rebuilt 2026-12-25 to the approved mockup (docs/MASTER-PLAN.md stage 1; the
   audit's 11 issues on this screen). What changed, and why:

   1. MONEY NOT YET IN THE BANK IS READ FROM ONE PLACE. The page headlined
      AED 222,119.23 "already earned and not yet in hand": the hotel
      receivables plus every cash fare the drivers TOOK in the window. Where
      the money is said the drivers held AED 165,269.25 of that same money,
      because it takes off card payments and hand-ins. The statement at the top
      is now that page's own answer (/api/money/where), line for line, and the
      gross cash fares are a note under it.
   2. ONLY CARS ON THE FLEET LIST ARE IDLE (api/playbook_routes.js).
   3. A BEST CASE IS NOT THE ANSWER. "35,952 bookings a month" was the largest
      number on the page and it is what would happen if every idle car matched
      the median working car. This fleet has measured what genuinely added
      capacity does: a new driver's first whole month is about a tenth of the
      median. So the realistic figure is printed and the best case sits under
      it in muted type; both the share and the Revenue per Trip can be changed
      in one small form, and are pre-filled with what was measured.
   4. ONE TABLE, then the working of each row folded underneath. It was eight
      cards in five panels, two screens tall before the last one.

   Money owed, money at stake and an estimated gain are three different things
   and are never added together. */

import { hides, NOT_SHOWN, trueWhy, unread } from './access.js';
import { dec, empty, fmt } from './charts.js';
import { el, esc, panel, loading, tableFrom, pill, money,
         entity, custody, custodyAsOf, foldRows, dateStr, countOf, verdict, glance, secHead, absenceBand, pageFoot, statement } from './ui.js';
import { q, href, store, currentGen, alive } from './data.js';
import { T } from './terms.js';

/* How sure the size is, in the words of the page. `means` is printed inside
   the working of each action. */
const SURE = {
  measured: { word: 'Measured', means: 'The records exist and carry the figure.' },
  'partly measured': { word: 'At least', means: 'Some of the records carry no fare, so the real figure is higher.' },
  observed: { word: 'Counted', means: 'Counted from what happened. It is a count, not a forecast.' },
  ceiling: { word: 'Estimate', means: 'What it could bring if it works. It is not a forecast.' },
};
const sentence = (w) => (w ? w[0].toUpperCase() + w.slice(1) : '');
const day = (d) => dateStr(`${String(d).slice(0, 10)}T12:00:00`);

/* The two assumptions a booking estimate needs. Both are pre-filled with what
   this fleet measured in the window, and a typed value replaces it (kept in
   the browser, per person). The share applies only to the actions sized as
   cars × the median working car (`best_case`): the cancellations estimate
   already carries its own assumption, and what is at stake on a car whose
   documents lapse is bookings it has now. */
function assumptions(d) {
  const f = d.fleet || {};
  const num = (k) => { const v = Number(store.get(k, '')); return Number.isFinite(v) && v > 0 ? v : null; };
  const measuredShare = f.median_bookings && f.new_driver_first_month != null
    ? Math.round((f.new_driver_first_month / f.median_bookings) * 100) : null;
  const measuredRate = f.revenue_per_trip == null ? null : Number(f.revenue_per_trip);
  const typedRate = num('aedPerTrip'), typedShare = num('bestCaseShare');
  return {
    rate: typedRate ?? measuredRate, rateTyped: typedRate != null, measuredRate,
    share: Math.min(100, typedShare ?? measuredShare ?? 100), shareTyped: typedShare != null, measuredShare,
  };
}
/* What one action is worth, as this page prints it. */
const OWED = { reconcile_cash: 'drivers', collect_receivables: 'owed_hotels' };
function worthOf(a, as, places) {
  const isBookings = /bookings/.test(a.ceiling_unit || '') && a.ceiling > 0;
  const bookings = !isBookings ? null
    : a.best_case ? Math.round(a.ceiling * as.share / 100) : a.ceiling;
  return {
    bookings, best: isBookings && a.best_case && as.share < 100 ? a.ceiling : null,
    atStake: a.direction === 'protect',
    aed: a.id in OWED ? (places[OWED[a.id]]?.value ?? null) : a.aed_measured != null ? a.aed_measured
      : bookings != null && as.rate != null ? Math.round(bookings * as.rate * 100) / 100 : null,
    owed: a.aed_measured != null,
  };
}

export async function renderPlaybook(root) {
  const gen = currentGen();
  root.innerHTML = '';
  loading(root);
  const [d, where] = await Promise.all([
    q('/api/playbook'),
    q('/api/money/where').then((w) => ({ w }), (e) => ({ why: e?.message || 'the request failed' })),
  ]);
  if (!alive(gen)) return;
  root.innerHTML = '';
  if (!d.actions.length) {
    return empty(root, 'Nothing to act on. Either the fleet is in good order, or the collectors have not '
      + 'finished a run: check Missing days before reading it as the first.');
  }
  draw(root, d, where);
}

function draw(root, d, where) {
  root.innerHTML = '';
  const as = assumptions(d);
  const f = d.fleet || {};
  const n = d.actions.length;
  const places = Object.fromEntries((where.w?.places || []).map((p) => [p.key, p]));
  const w = Array.isArray(d.window) ? d.window : d.window ? [d.window.from, d.window.to] : [];
  const winNote = w[0] && w[1] ? `Based on the last ${countOf(d.window_days, 'day')} (${day(w[0])} to ${day(w[1])})` : null;
  const cash = d.actions.find((a) => a.id === 'reconcile_cash');
  const recv = d.actions.find((a) => a.id === 'collect_receivables');
  const soon = d.actions.filter((a) => a.horizon === 'today' || a.horizon === 'this week').length;

  /* ── the statement of the page ───────────────────────────────────────── */
  const band = el('section', 'cband');
  const vHost = el('div'), sHost = el('div', 'pb-stmt');
  band.append(secHead('00', 'Earned, not yet received', winNote), vHost, sHost);
  root.append(band);
  const LINES = [
    ['drivers', T.CASH_DRIVERS, cash
      ? `${countOf(cash.size, 'driver')}. They took ${money(cash.aed_measured)} in cash fares; card payments and hand-ins are taken off`
      : 'cash fares less card payments and hand-ins'],
    ['office', T.CASH_OFFICE, 'handed in or taken by a supervisor, not banked yet'],
    ['owed_platforms', T.AR_PLATFORMS, 'earned on Uber, Bolt and Yango, not paid out yet'],
    ['owed_hotels', T.AR_HOTELS, recv ? countOf(recv.size, 'account') : 'charged to an account and not recorded as paid'],
  ];
  const known = LINES.filter(([k]) => places[k]?.value != null);
  const total = known.length ? Math.round(known.reduce((a, [k]) => a + Number(places[k].value), 0) * 100) / 100 : null;
  const pre = (p) => (p.at_least ? 'at least ' : p.at_most ? 'at most ' : '');
  if (where.w) {
    sHost.append(statement([
      ...LINES.map(([k, label, note]) => (places[k]?.value == null
        ? { label, na: places[k]?.absent_reason || 'not measured' }
        : { label, value: `${pre(places[k])}${money(places[k].value)}`, note })),
      total == null ? null : { label: 'Earned, not yet received', kind: 'total', value: money(total),
        note: known.length === LINES.length ? 'the four lines added' : `the ${known.length} lines that are measured` },
    ]));
    sHost.append(el('p', 'cap', `The same figures as <a class="lnk" href="${href('where')}">Where the money is</a>, over the same dates.`));
  } else {
    sHost.append(el('p', 'cap', esc(trueWhy(`Where the money is did not answer, so the amounts are not shown: ${where.why}`, { full: true }))));
  }
  const first = d.actions[0];
  const owedLine = [recv && places.owed_hotels?.value ? `${money(places.owed_hotels.value)} owed by ${countOf(recv.size, 'account')}` : null,
    places.drivers?.value ? `${money(places.drivers.value)} in cash with drivers` : null].filter(Boolean);
  verdict(vHost, {
    claim: owedLine.length
      ? `${countOf(n, 'action')}. The most valuable this week: collect ${owedLine.join(' and ')}`
      : `${countOf(n, 'action')}. First: ${first.title}`,
    figure: total != null ? money(total) : fmt(n),
    unit: total != null ? 'earned, not yet received' : 'actions',
    tone: null,
    sub: soon && soon < n ? `${fmt(soon)} of the ${fmt(n)} are due this week.` : null,
  });

  /* ── the list ────────────────────────────────────────────────────────── */
  const list = panel('What to do', 'Soonest first, then the surest', 'pb-list');
  root.append(list.panel);
  const rows = d.actions.map((a) => ({ ...a, w: worthOf(a, as, places) }));
  const sizeCell = (r) => {
    const main = r.w.bookings != null
      ? `${fmt(r.w.bookings)} bookings a month${r.w.atStake ? ' at stake' : ''}`
      : r.id === 'cut_return_deadhead' && r.ceiling ? `${fmt(r.ceiling)} km` : `${fmt(r.size)} ${esc(r.size_unit || '')}`;
    const under = r.w.best != null ? `best case ${fmt(r.w.best)}`
      : r.id === 'reduce_cancellations' ? `if a quarter of ${fmt(r.size)} come back`
        : r.w.bookings != null || r.id === 'cut_return_deadhead' ? `${fmt(r.size)} ${r.size_unit}` : null;
    return `${main}${under ? `<small class="dim pb-u">${esc(under)}</small>` : ''}`;
  };
  /* An action with no amount says why, and each has its own reason: "no amount
     recorded" stood beside papers that simply do not lapse this week. */
  const NO_AMOUNT = {
    renew_documents: 'none lapses this week',
    renew_licences: 'not sized in money',
    cut_return_deadhead: 'cost of a km is not recorded',
    staff_thin_slots: 'not sized in money',
  };
  const worthCell = (r) => {
    if (r.w.aed == null) {
      return `<span class="dim">\u2014</span><small class="dim pb-u">${esc(r.id in OWED ? unread('/api/money/where', 'Where the money is did not answer')
        : r.w.bookings != null ? 'no Revenue per Trip' : NO_AMOUNT[r.id] || 'no amount recorded')}</small>`;
    }
    const under = r.id === 'reconcile_cash' ? `${places.drivers.at_most ? 'at most, ' : ''}still with drivers`
      : r.w.owed ? 'owed now' : r.w.atStake ? 'a month at stake (est.)' : 'a month (est.)';
    return `${money(r.w.aed)}<small class="dim pb-u">${esc(under)}</small>`;
  };
  list.body.append(tableFrom(rows, [
    { label: 'Action', key: 'title', render: (r) => `<a class="lnk pb-t" href="${esc(r.link)}">${esc(r.title)}</a>` },
    { label: 'Due', key: 'horizon', render: (r) => esc(r.due || sentence(r.horizon)) },
    { label: 'Size', key: 'size', num: true, render: sizeCell },
    { label: 'Worth (AED)', key: 'worth', num: true, render: worthCell },
    { label: 'How sure', key: 'certainty', render: (r) => esc(r.id === 'reconcile_cash' && places.drivers?.at_most ? 'At most'
      : (SURE[r.certainty]?.word || sentence(r.certainty)) + (r.w.best != null ? ', realistic' : '')) },
    { label: 'Effort', key: 'effort', render: (r) => esc(sentence(r.effort)) },
  ], { cards: true, cardLead: 'title' }));
  list.body.append(el('p', 'cap', 'Money owed, money at stake and estimates are never added together.'));

  /* ── the estimates' two assumptions ──────────────────────────────────── */
  const est = panel('Estimate the upside', null, 'pb-est');
  root.append(est.panel);
  const form = el('div', 'pb-form');
  form.innerHTML = `<label>Revenue per Trip (AED)<input id="pbRate" type="number" min="0" step="0.01" inputmode="decimal"
      value="${as.rate == null ? '' : esc(as.rate)}"></label>
    <label>Share of the best case (%)<input id="pbShare" type="number" min="1" max="100" step="1" inputmode="numeric"
      value="${esc(as.share)}"></label>`;
  const gains = rows.filter((r) => !r.w.atStake && !r.w.owed && r.w.bookings != null);
  const gainN = gains.reduce((a, r) => a + r.w.bookings, 0);
  const out = el('div', 'pb-out');
  out.innerHTML = `<span class="l">Extra Gross Revenue a month (est.)</span><b class="num">${as.rate == null ? '\u2014' : money(Math.round(gainN * as.rate * 100) / 100)}</b>
    <small class="dim">${as.rate == null ? 'no booking in this window carries a fare, so type a Revenue per Trip'
      : `${fmt(gainN)} bookings × ${money(as.rate)}, over ${countOf(gains.length, 'action')}`}</small>`;
  form.append(out);
  const put = (key, input, measured) => {
    input.onchange = () => {
      const v = input.value.trim();
      store.set(key, v === '' || Number(v) === Number(measured) ? '' : v);
      draw(root, d, where);
    };
  };
  put('aedPerTrip', form.querySelector('#pbRate'), as.measuredRate);
  put('bestCaseShare', form.querySelector('#pbShare'), as.measuredShare);
  est.body.append(form);
  est.body.append(el('p', 'cap', esc([
    as.measuredRate != null ? `Measured Revenue per Trip: ${money(as.measuredRate)} over ${fmt(f.priced_trips)} bookings with a fare.` : null,
    as.measuredShare != null ? `Measured share: ${as.measuredShare}%, what a new driver brings in a first full month (${fmt(f.new_driver_first_month)} `
      + `bookings) against the median working car (${fmt(f.median_bookings)}), over ${countOf(f.new_drivers_measured || 0, 'recent joiner')}.`
      : 'No new driver has a full first month on record, so the share is not measured: the best case is shown.',
    as.rateTyped || as.shareTyped ? 'You changed a figure above; clear it to go back to the measured one.' : null,
  ].filter(Boolean).join(' '))));

  /* ── the cars ────────────────────────────────────────────────────────── */
  const cars = el('section', 'cband');
  const cHost = el('div');
  cars.append(secHead(null, `Car utilization, last ${countOf(d.window_days, 'day')}`, null), cHost);
  root.append(cars);
  const onList = f.on_list ?? f.vehicles_seen;
  const idleOn = f.idle_on_list ?? (f.vehicles_seen - f.earning);
  glance(cHost, [
    { label: 'Cars that earned', key: 'active', hero: true, value: fmt(f.earning), sub: `of ${fmt(onList)} on the fleet list` },
    { label: 'Idle cars', key: 'idle', value: fmt(idleOn),
      sub: f.off_list ? `${fmt(f.off_list)} more on record, no longer tracked` : 'took no booking' },
    { label: 'Bookings per Active Car', key: 'median', value: f.median_bookings == null ? null : fmt(f.median_bookings),
      na: f.median_bookings == null ? 'no car took a booking' : undefined, sub: 'the median, per 30 days' },
    { label: 'Revenue per Trip', key: 'rate', value: as.measuredRate == null ? null : money(as.measuredRate),
      na: as.measuredRate == null ? 'no booking here carries a fare' : undefined, sub: `${fmt(f.priced_trips || 0)} bookings with a fare` },
  ]);

  /* ── what expires, by name ───────────────────────────────────────────── */
  const docs = d.actions.find((a) => a.id === 'renew_documents' && a.detail?.length);
  if (docs) {
    const p = panel('Documents to renew', null, 'pb-docs');
    root.append(p.panel);
    p.body.append(evidence(docs));
  }

  /* ── the working of each action, folded ──────────────────────────────── */
  const how = panel('How each action was worked out', null, 'pb-how');
  root.append(how.panel);
  for (const r of rows) {
    const box = el('details', 'act-basis pb-act');
    box.dataset.action = r.id;
    box.innerHTML = `<summary>${esc(r.title)}</summary><p>${esc(r.why)}</p><p>${esc(r.basis)}</p>
      <p class="cap">${esc(SURE[r.certainty]?.means || '')}</p>`;
    if (r.detail?.length && r.id !== 'renew_documents') box.append(evidence(r));
    box.append(el('p', 'act-foot', `<a class="lnk" href="${esc(r.link)}">Open the full list</a>`));
    how.body.append(box);
  }

  /* ── what is not known ───────────────────────────────────────────────── */
  const absHost = el('div'); root.append(absHost);
  absenceBand(absHost, [
    { label: 'Who is doing each action, and whether it is done', fig: null, none: 'Not recorded',
      why: 'FleetMirror does not record an owner or a status for an action yet, so the list cannot show either.' },
    { label: 'Why an idle car took no booking', fig: null, none: 'Not recorded',
      why: 'It may be in the workshop, held in reserve or waiting for a driver. Nothing in the record says which.' },
    f.off_list ? { label: 'Cars no longer tracked', fig: fmt(f.off_list),
      why: 'The tracker has stopped listing these plates and no platform, document or booking has ever named them. '
        + 'Whether they have left the fleet is not recorded, so they are not counted as idle.' } : null,
    { label: 'The newest Uber fares', fig: null, none: 'Not here yet',
      why: 'Uber\'s payments report comes a week at a time, so its latest bookings are not in the Revenue per Trip yet.' },
  ].filter(Boolean), { name: 'What is not known, and why', note: null });
  /* The dates and nothing else: the number of actions leads the page, and it
     was printed again in a tile and again down here. */
  pageFoot({ colophon: [winNote] }, root);
}

/* The evidence behind one action: a table of the rows it counted. */
function evidence(a) {
  const basis = el('div', 'pb-evid');
  /* The evidence table is built from whatever keys the action returned, which
     kept it honest — a new field on an action appears here without anyone
     remembering to add it. But esc(String(v)) is only right for scalars: it
     printed a plate as dead text next to a driver as dead text, so the one
     table in the product whose whole job is "check this yourself" was the one
     you could not click out of. And once actions started carrying custody,
     it rendered [object Object].

     So: scalars still fall through to the generic path, and the handful of
     keys that name an entity render as links. Keys that exist only to carry
     an id or a count for another column are folded into it rather than shown
     as their own column of noise. */
  /* `partner_id` is a Mongo id no page navigates by; it was a column of
     twenty-four hex characters sitting where the reader looks for a name. */
  const HIDDEN = new Set(['expired', 'driver_ext_id', 'driver_n', 'partner_id']);
  const RENDER = {
    plate: (r) => entity('vehicle', r.plate, r.plate),
    plates: (r) => (Array.isArray(r.plates) && r.plates.length
      ? r.plates.map((pl) => entity('vehicle', pl, pl)).join(' ') : '\u2014'),
    driver: (r) => entity('driver', r.driver_ext_id, r.driver),
    driver_name: (r) => entity('driver', r.driver_ext_id, r.driver_name),
    counterparty: (r) => (r.driver_ext_id
      ? entity('driver', r.driver_ext_id, r.counterparty) : esc(String(r.counterparty ?? '\u2014'))),
    held_by: (r) => custodyAsOf(r.held_by),
    driver_refs: (r) => custody(r) + (r.driver_n > (r.driver_refs || []).length
      ? ` <span class="dim">+${fmt(r.driver_n - (r.driver_refs || []).length)} more</span>` : ''),
    amount: (r) => money(r.amount),
    pct: (r) => (r.pct == null ? '\u2014' : `${dec(r.pct, 1)}%`),
    avg_return_km: (r) => (r.avg_return_km == null ? '\u2014' : `${dec(r.avg_return_km, 1)} km`),
    /* Uber marks an expired registration EXPIRED and gives no date. */
    expires_at: (r) => (r.expires_at ? dateStr(r.expires_at) : r.expired ? 'expired, no date given' : r.driver && hides('DOC') ? NOT_SHOWN : '\u2014'),
    last_booking: (r) => dateStr(r.last_booking),
    days_left: (r) => (r.expired ? pill(r.days_left < 0 ? `${countOf(-r.days_left, 'day')} ago` : 'expired', 'critical') : r.days_left == null ? (r.driver && hides('DOC') ? NOT_SHOWN : '\u2014')
      : (Number(r.days_left) <= 0 ? pill('today', 'critical')
        : `${fmt(r.days_left)}${Number(r.days_left) <= 7 ? ' ' + pill('soon', 'warn') : ''}`)),
    state: (r) => pill(String(r.state ?? ''), 'warn'),
    settlement_class: (r) => pill(String(r.settlement_class ?? '').replace(/_/g, ' ')),
    platform: (r) => pill(String(r.platform ?? '')),
    /* `unpriced_channel: false` printed the word "false" under a heading that
       read "unpriced channel", which asks the reader to negate a negative to
       learn that the fare IS recorded. Stated the plain way round instead. */
    unpriced_channel: (r) => (r.unpriced_channel ? pill('no', 'warn') : 'yes'),
  };
  /* Every other table in this product uses sentence case; these were raw
     column names with the underscores swapped for spaces. */
  const LABEL = {
    driver_refs: 'Driven by', held_by: 'Held by', plate: 'Plate', plates: 'Plates',
    driver: 'Driver', driver_name: 'Driver', counterparty: 'Account',
    settlement_class: 'Charged to', trips: 'Bookings', amount: a.id === 'reconcile_cash' ? 'Cash fares taken' : 'Amount owed',
    oldest_days: 'Oldest, days', priced: 'With a fare', unpriced_channel: 'Every fare recorded', doc_type: 'Document',
    expires_at: 'Expires', days_left: 'Days left', state: 'Platform status',
    place: 'Drop-off area', drops: 'Drop-offs', avg_return_km: 'Average return',
    platform: 'Platform', lost: 'Cancelled', judged: 'Bookings with an outcome', pct: 'Share cancelled',
    journeys: 'Journeys', last_booking: 'Last booking', slot: 'Hour', drivers: 'Drivers', per_occurrence: 'Bookings each time',
  };
  /* Counts arrived through String(v): "45970" where the rest of the product
     writes 45,970. */
  const NUM = new Set(['trips', 'priced', 'drops', 'lost', 'judged', 'journeys', 'oldest_days']);
  /* Columns are built from whatever keys the finding's evidence carries, so a
     field the generator emits but never fills becomes a column of dashes —
     "last booking" was empty in all twelve rows of one action. The reason
     cannot be specific here, because the shape is different for every rule;
     what it CAN say is that the evidence itself carries nothing, which is
     the difference between "these vehicles have no last booking" and "this
     page failed to show one". */
  const cols = Object.keys(a.detail[0]).filter((k) => !HIDDEN.has(k)).map((k) => ({
    label: LABEL[k] || k.replace(/_/g, ' '), key: k,
    num: NUM.has(k) || k === 'amount' || k === 'pct' || k === 'days_left',
    absent: 'the evidence behind this finding carries no '
      + `${(LABEL[k] || k.replace(/_/g, ' ')).toLowerCase()} for any of its rows`,
    render: RENDER[k]
      || (NUM.has(k) ? (r) => (r[k] == null ? '\u2014' : fmt(r[k]))
        : (r) => (r[k] == null ? '\u2014' : esc(String(r[k])))),
  }));
  const tbl = tableFrom(a.detail, cols, { compact: true });
  /* The cars to renew are printed open on the page, all of them, so a long list
     folds after twelve; the other tables are already inside a fold. */
  if (a.id === 'renew_documents') foldRows(basis, tbl, { shown: 12, total: a.detail.length, noun: 'document', key: 'pb-docs' });
  else basis.append(tbl);
  if (a.detail_of) {
    /* Not every finding's evidence is a sample of what the finding counts.
       The cancellations rule counts lost BOOKINGS and hands back one row per
       PLATFORM, which the generic caption rendered as "Showing 3 of 1,288" —
       three of a thousand two hundred and eighty-eight what? */
    basis.append(el('p', 'cap',
      `${countOf(a.detail.length, a.detail_of)}, covering all `
      + `${fmt(a.size)} ${a.size_unit || 'rows'}.`));
  } else if (a.size > a.detail.length) {
    basis.append(el('p', 'cap', `Showing ${a.detail.length} of ${fmt(a.size)}.`));
  } else if (a.id === 'renew_documents') {
    /* The list counts the cars expiring this week and the evidence is the
       whole forty-five days, so the table says which is which. */
    const past = a.detail.filter((r) => r.expired).length;
    const week = a.detail.filter((r) => !r.expired && Number(r.days_left) <= 7).length; const later = a.detail.length - past - week;
    const said = [past ? `${countOf(past, 'document')} ${past === 1 ? 'is past its' : 'are past their'} date` : null, week ? `${countOf(week, 'document')} ${week === 1 ? 'expires' : 'expire'} this week` : null,
      later ? `${past || week ? 'the other ' : ''}${fmt(later)} within 45 days` : null].filter(Boolean);
    if (past || (week && later)) basis.append(el('p', 'cap', `${said.join('; ')}.`));
  }
  return basis;
}
