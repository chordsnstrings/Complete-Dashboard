/* Who is cancelling, and whether it was them or the rider.
   ──────────────────────────────────────────────────────────────────────────
   Every row on this page ends in a phone call, which is why the phone number
   is a column and not a click-through: an operator working a cancellation
   list should not have to open twelve profiles to make twelve calls.

   THE THIRD COLUMN IS THE HONEST ONE. Uber and Bolt both say who cancelled —
   measured across six drivers over thirty days: uber rider_cancelled 111 and
   driver_cancelled 3; bolt client_cancelled 11, driver_cancelled_after_accept
   2, driver_did_not_respond 2, driver_rejected 1. Yango says only the bare
   word `cancelled` and nothing in its payload names an actor.

   So this page shows three buckets, not two. A driver/rider split alone would
   have to put Yango's somewhere, and both somewheres are lies: on the rider it
   flatters every driver who works that channel, on the driver it accuses
   people on the strength of a word that does not say so. The reason is printed
   under the table, from the API, and only when such a cancellation is actually
   in the window — a caveat about data nobody is looking at teaches people to
   skip caveats.

   THE SIDE STAGE (MASTER-PLAN, 2026-12-25). The page ranked drivers by every
   cancellation on their name, and 82% of those were the RIDER's, so the
   busiest drivers looked the worst. It now leads with the driver cancellation
   rate (terms.js): cancelled by the driver after accepting, over the bookings
   that reached them. The fleet figures divide by every driver's bookings, not
   only by the bookings of drivers who had a cancellation (11.5% of 22,107 was
   printed where the fleet's rate was 11.1% of 22,906). */
import { el, esc, panel, loading, note, tableFrom, pill, fmt, entity, legendHtml,
  dialable, sourceLabel, pct, countOf, glance, glanceBand, bandTiles, absenceBand, pageFoot, andList, foldRows, dateStr } from './ui.js';
import { hbars, stackedBar } from './charts.js';
import { answer } from './answers.js';
/* q(), NOT api() + filterQuery(). filterQuery builds the query string for a
   LINK — it deliberately omits the window on views that hide the range
   control, and it is not what a page fetches with. params()/q() is, and every
   other page in this product uses it.

   Getting that wrong did not fail loudly: the page rendered, the table filled,
   and the numbers were the WHOLE RECORD. Production showed 68,194
   cancellations and 5,321 bookings against one driver under a URL that said
   `period=yesterday`, because with no window in the query the route falls back
   to 2000-01-01..2100-01-01. A window control that silently governs nothing is
   worse than no control: it tells the reader a figure is bounded when it is
   not. */
import { q, href, windowLabel } from './data.js';
import { lineFor, historyFailed } from './history.js';
import { hides, nameless, NOT_SHOWN } from './access.js';

/* The names of the five figures, once (terms.js "Bookings and trips", audit
   2026-12-25): the tile, the table and the chart must say the same words. */
const NAME = {
  all: 'Cancelled bookings',
  rider: 'Rider cancelled',
  dropped: 'Driver cancelled after accepting',
  rate: 'Driver cancellation rate',
  declined: 'Offers declined or missed (Bolt only)',
};
const share = (a, b) => (Number(b) ? `${((Number(a) / Number(b)) * 100).toFixed(1)}%` : null);
/* Every cancellation of a row (or of the page) came from a platform that does
   not say who cancelled. A 0 beside it, for the rider or for the driver, would
   be a count nobody made: with Yango alone chosen the page said the drivers
   had cancelled none (review of 2026-12-25). */
const unsaid = (r) => Number(r.cancelled) > 0 && Number(r.unattributed) === Number(r.cancelled);
const noBolt = (d) => d.on_offer_channel?.drivers === 0;
const NOT_SAID = '<span class="dim" title="The platform does not say who cancelled">not reported</span>';
/* "(Yango)" is said from the rows: whichever platforms filed a cancellation
   with nobody named. */
const partyName = (up) => `Party not reported${up.length ? ` (${up.map(sourceLabel).join(', ')})` : ''}`;

/* Declining an offer and abandoning an accepted job are different behaviours
   and only the second leaves a rider standing in the street. They used to be
   one column with this breakdown in a hover, which meant the number on the
   page — and the sort that used it — added them.

   It should not have. Over 2026 to date, 5,307 of the fleet's 7,032
   driver-attributed cancellations are Bolt offers nobody picked up, against
   566 jobs accepted and then abandoned. Bolt files an offer as a row and Uber
   does not, so one column ranked people by which app they work. So they are
   two columns, and each says what it is made of. */
const droppedDetail = (r) => {
  const bits = [];
  if (r.driver_cancelled_uber) bits.push(`${fmt(r.driver_cancelled_uber)} on Uber`);
  if (r.driver_after_accept) bits.push(`${fmt(r.driver_after_accept)} on Bolt`);
  if (r.accepted) bits.push(`of ${fmt(r.accepted)} accepted bookings`);
  return bits.join(' · ');
};

/* Only Bolt files an offer at all, which is why this column is blank for most
   of the fleet and why a blank must say so. An Uber-only driver has no offers
   on record because Uber's export contains dispatched trips and the offers
   that preceded them are not in it — not because they took everything they
   were shown, which is what an em-dash here would let a reader conclude about
   a named person. */
const declinedCell = (r) => (r.on_offer_channel
  ? `<span${r.declined >= 20 ? ' style="font-weight:600"' : ''}>${fmt(r.declined)}</span>`
  : '<span class="dim" title="Only Bolt reports the offers a driver was shown. '
    + 'This driver had no Bolt booking here, so nothing can be counted; '
    + 'it does not mean they took every offer.">n/a: no Bolt</span>');

export async function renderCancellations(root) {
  root.innerHTML = '';
  loading(root);
  /* THE CANCELLATIONS LINE (plan §4 cancellations): cancellations a day over
     this window, from the day roll-up (api/history_routes.js), in ONE request
     beside the list. q(), so it follows the platform and fleet chips exactly
     as /api/cancellations now does — the line and its own figure always cover
     the same bookings. */
  const histP = q('/api/history', { page: 'cancellations' }).catch(historyFailed);
  let d;
  try {
    d = await q('/api/cancellations');
  } catch (e) {
    root.innerHTML = '';
    root.append(note(`The cancellation list could not be read: ${String(e.message || e)}`));
    answer(root, 'cancellations', { err: e });
    return;
  }
  root.innerHTML = '';

  const t = d.totals || {}, A = d.all || {};
  const rows = d.rows || [];
  const up = [...new Set(rows.flatMap((r) => r.unattributed_platforms || []))].sort();
  answer(root, 'cancellations', { d });

  /* No booking at all: six tiles of 0 would be six measurements of nothing. */
  if (A.bookings === 0) {
    const p = panel('Drivers with a cancelled booking', '');
    p.body.append(note('No booking is on record for these dates, so there is nothing to have been cancelled.'));
    root.append(p.panel);
    pageFoot({ colophon: [windowLabel(), 'no booking on record'] }, root);
    return;
  }
  const hist = await histP;
  /* The dates beside the name of the window: "This month" alone is a different
     set of days for every reader who opens it. */
  const band = glanceBand(root, `${windowLabel()}${d.from && d.to ? ` · ${dateStr(d.from)} – ${dateStr(d.to)}` : ''}`);
  const on = d.on_offer_channel || {}, off = d.off_offer_channel || {};
  const split = [on.rate_pct != null ? `Bolt drivers ${pct(on.rate_pct, 1)}` : null,
    off.rate_pct != null ? `others ${pct(off.rate_pct, 1)}` : null].filter(Boolean).join(' · ');
  /* "Cancelled none themselves" only of drivers whose every cancellation names
     somebody else: a Yango cancellation could be theirs. */
  const noneOwn = rows.filter((r) => !r.dropped && !r.unattributed).length;
  const quiet = unsaid(t), says = `${andList(up.map(sourceLabel))} ${up.length === 1 ? 'does' : 'do'} not say who`;
  glance(band.tilesHost, bandTiles([
    { label: NAME.rate, hero: true, value: A.rate_pct == null ? '—' : pct(A.rate_pct, 1),
      na: A.rate_pct != null ? null : quiet ? `${says} cancelled, so it cannot be worked out.` : A.accepted === 0 ? 'No accepted booking in these dates, so there is nothing to divide by.'
        : 'The fleet’s accepted bookings did not come with this answer.',
      sub: split || null },
    { label: NAME.all, value: fmt(t.cancelled), ...lineFor(hist, 'cancelled'),
      ...(A.cancel_pct != null ? { sub: `${pct(A.cancel_pct, 1)} of ${fmt(A.with_outcome)} bookings` } : {}) },
    quiet ? { label: NAME.rider, value: '—', na: `${says} cancelled` } : { label: NAME.rider, value: fmt(t.by_rider), sub: t.cancelled ? `${share(t.by_rider, t.cancelled)} of cancellations` : null },
    quiet ? { label: NAME.dropped, value: '—', na: `${says} cancelled` } : { label: NAME.dropped, value: fmt(t.dropped),
      sub: !rows.length ? null : `${t.cancelled ? `${share(t.dropped, t.cancelled)} of cancellations` : ''}${noneOwn ? ` · ${countOf(noneOwn, 'driver')} cancelled none themselves` : ''}` },
    /* Bolt alone files an offer, so with no Bolt booking in these dates there
       is nothing to count: a 0 would read as offers always taken. */
    noBolt(d) ? { label: NAME.declined, value: '—', na: 'No Bolt booking in these dates' }
      : { label: NAME.declined, value: fmt(t.declined), sub: Number(t.declined) ? 'no rider was left waiting' : null },
    /* Rendered even at zero — a zero here means "every platform in these dates
       names who cancelled", which is a fact worth having, and a tile that
       vanishes at zero leaves a reader unsure whether it was measured. */
    { label: partyName(up), value: fmt(t.unattributed || 0),
      sub: t.unattributed ? says : t.cancelled ? 'every platform said who' : 'nothing was cancelled' },
  ]).tiles);

  if (!rows.length) {
    const p = panel('Drivers with a cancelled booking', '');
    p.body.append(note(A.bookings === 1 ? 'The one booking in these dates was not cancelled.'
      : A.bookings ? `None of the ${countOf(A.bookings, 'booking')} in these dates was cancelled.` : 'No booking was cancelled in these dates.'));
    root.append(p.panel);
    cancAbsence(root, d, up);
    return;
  }
  cancWho(root, d, t, rows, up);
  cancTable(root, d, t, rows, up);
  cancByDriver(root, d, rows);
  cancByGroup(root, d);
  cancAbsence(root, d, up);
}

/* ── who cancelled: a table that adds up, and the drivers' part of it ────── */
/* This was four bars with an unlabelled midpoint tick across each of them, and
   beside it a bar titled "what a driver cancellation was" that held Yango's
   unattributed cancellations — which the page itself said are not driver
   cancellations — between two teals nobody could tell apart. A table with a
   total answers the first question; the bar keeps only what drivers did, each
   part named with its count. */
function cancWho(root, d, t, rows, up) {
  const g = el('div', 'grid g2'); root.append(g);
  const a = panel('Who cancelled', 'Every cancelled booking in these dates', 'canc-who');
  const b = panel('What the drivers did', 'Cancelled after accepting, and Bolt offers not taken', 'canc-what');
  g.append(a.panel, b.panel);
  const lines = [
    { who: 'Rider', n: Number(t.by_rider) || 0 },
    { who: 'Driver, after accepting', n: Number(t.dropped) || 0 },
    { who: 'Offer declined or missed (Bolt)', n: Number(t.declined) || 0 },
    { who: partyName(up), n: Number(t.unattributed) || 0 },
  ].filter((x, i) => i === 3 || (!unsaid(t) && !(i === 2 && noBolt(d))));
  a.body.append(tableFrom(lines, [
    { label: 'Who cancelled', key: 'who' },
    { label: 'Bookings', key: 'n', num: true, render: (r) => fmt(r.n) },
    { label: 'Share', key: 'share', num: true, render: (r) => share(r.n, t.cancelled) || '—' },
  ], { compact: true, foot: { who: 'Total cancelled', n: fmt(t.cancelled), share: t.cancelled ? '100%' : '' } }));

  const sum = (k) => rows.reduce((x, r) => x + (Number(r[k]) || 0), 0);
  const parts = [
    { label: `Offers declined or missed on Bolt: ${fmt(t.declined)}`, n: Number(t.declined) || 0, c: '--grey' },
    { label: `Cancelled after accepting, Uber: ${fmt(sum('driver_cancelled_uber'))}`, n: sum('driver_cancelled_uber'), c: '--c-uber' },
    { label: `Cancelled after accepting, Bolt: ${fmt(sum('driver_after_accept'))}`, n: sum('driver_after_accept'), c: '--c-bolt' },
  ].filter((x) => x.n > 0);
  if (unsaid(t)) { b.body.append(note(`Not known: ${andList(up.map(sourceLabel))} ${up.length === 1 ? 'does' : 'do'} not say who cancelled.`)); return; }
  if (!parts.length) { b.body.append(note('No driver cancelled a booking or declined an offer in these dates.')); return; }
  const box = el('div'); b.body.append(box);
  stackedBar(box, parts, { colorFor: (x) => x.c, aria: 'What the drivers did' });
  b.body.append(el('p', 'cap', 'An offer goes to several drivers at once, so declining one leaves nobody waiting.'));
}

/* ── the drivers ──────────────────────────────────────────────────────────── */
function cancTable(root, d, t, rows, up) {
  const A = d.all || {};
  const p = panel('Drivers with a cancelled booking',
    'Most cancelled after accepting first. The rate is out of the bookings they accepted.', 'canc-drivers');
  root.append(p.panel);
  /* The list, or the same drivers with their phone numbers. The number is what
     somebody RINGING needs and nobody reading does; it stood in the third
     column and pushed the cancellations off a laptop screen. */
  const bar = el('div', 'btnrow'); p.body.append(bar);
  const host = el('div'); p.body.append(host);
  const btn = (label) => { const b = el('button', 'btn', esc(label)); b.type = 'button'; bar.append(b); return b; };
  const bList = btn('Cancellations'), bCall = btn('Phone list');
  const view = rows.map((r) => ({ ...r,
    rate: r.accepted && !unsaid(r) ? (r.dropped / r.accepted) * 100 : null,
    declined: r.on_offer_channel ? r.declined : null }));
  const driver = { label: 'Driver', key: 'driver_name',
    /* driver_ext_id, not driver_ext_ids[0]: the endpoint returns a stable
       singular id for exactly this, so the link does not move between
       refreshes when array_agg happens to reorder. */
    render: (r) => entity('driver', r.driver_ext_id, r.driver_name || nameless()) };
  /* The car MOST of their cancelled bookings were in — "which car were you
     in" is the next question after "why did you cancel" — and how many more. */
  const car = { label: 'Main car', key: 'main_plate',
    absent: 'A blank here is a cancellation whose platform sent no plate with it.',
    render: (r) => {
      const ps = r.plates || [], main = r.main_plate || ps[0];
      if (!main) return '<span class="dim">no plate on the booking</span>';
      return entity('vehicle', main, main) + (ps.length > 1
        ? `<span class="dim" title="${esc(`Also ${ps.filter((x) => x !== main).join(', ')}`)}"> (+${ps.length - 1})</span>` : '');
    } };
  const own = { label: NAME.dropped, key: 'dropped', num: true,
    absent: 'A blank here is a driver who cancelled no booking they had accepted.',
    render: (r) => (unsaid(r) ? NOT_SAID : r.dropped
      ? `<span title="${esc(droppedDetail(r) || '')}"${r.dropped >= 5 ? ' style="font-weight:600"' : ''}>${fmt(r.dropped)}</span>`
      : '0') };
  const rate = { label: NAME.rate, key: 'rate', num: true,
    render: (r) => (r.rate == null ? (unsaid(r) ? NOT_SAID : `<span class="dim">${hides('BK') ? NOT_SHOWN : 'no accepted booking'}</span>`) : pct(r.rate, 1)) };
  const own_ = (n) => (unsaid(t) ? '' : fmt(n)), offers = noBolt(d) ? '' : fmt(t.declined);
  const drawList = () => tableFrom(view, [
    driver,
    { label: 'Bookings', key: 'bookings', num: true },
    own, rate,
    { label: NAME.declined, key: 'declined', num: true, render: declinedCell },
    { label: NAME.rider, key: 'by_rider', num: true, render: (r) => (unsaid(r) ? NOT_SAID : fmt(r.by_rider)) },
    { label: partyName(up), key: 'unattributed', num: true,
      absent: 'A blank here is a driver whose platforms all said who cancelled.',
      render: (r) => (r.unattributed
        ? pill(fmt(r.unattributed), null, `${(r.unattributed_platforms || []).map(sourceLabel).join(', ')}: no party named`)
        : '—') },
    /* Rider cancellations are 82% of these, so the count is not a mark
       against the driver and the heading says whose it is. */
    { label: 'All cancellations, rider included', key: 'cancelled', num: true,
      render: (r) => `${fmt(r.cancelled)}<span class="dim"> ${r.bookings ? `${Math.round((r.cancelled / r.bookings) * 100)}%` : ''}</span>` },
    car,
    /* Sorted on the bookings a rider was left waiting for, matching the ORDER
       BY the endpoint already applies: a client-side defaultSort RE-SORTS the
       rows the server ordered, so the two must name the same column. */
  ], { sortable: true, defaultSort: { key: 'dropped', dir: 'desc' },
    foot: [
      { driver_name: rows.length === 1 ? 'This driver' : `These ${countOf(rows.length, 'driver')}`, bookings: fmt(rows.reduce((a, r) => a + (r.bookings || 0), 0)),
        dropped: own_(t.dropped), rate: unsaid(t) ? '' : share(t.dropped, rows.reduce((a, r) => a + (r.accepted || 0), 0)) || '',
        declined: offers, by_rider: own_(t.by_rider), unattributed: fmt(t.unattributed || 0), cancelled: fmt(t.cancelled) },
      ...(A.bookings != null ? [{ driver_name: A.drivers === 1 ? 'The one driver with a booking' : `All ${countOf(A.drivers, 'driver')} with a booking`, bookings: fmt(A.bookings),
        dropped: own_(A.dropped), rate: A.rate_pct == null ? '' : pct(A.rate_pct, 1),
        declined: offers, by_rider: own_(t.by_rider), unattributed: fmt(t.unattributed || 0), cancelled: fmt(A.cancelled) }] : []),
    ] });
  /* The only thing on this page that may build a tel: href — ui.js's
     dialable() puts a stored 971… into E.164 so the phone actually dials, and
     the LINK TEXT is the normalised form too: on production 2026-09-10 the
     table printed +971… and 971… in adjacent rows, and a column where some
     numbers carry the plus reads as one where some are incomplete. */
  const drawCall = () => tableFrom(view.filter((r) => r.dropped).slice(), [
    driver,
    { label: 'Phone', key: 'phone',
      render: (r) => (dialable(r.phone)
        ? `<a href="tel:${esc(dialable(r.phone))}">${esc(dialable(r.phone))}</a>`
        : '<span class="dim" title="No platform this driver works on sent a phone number">no phone on record</span>') },
    own, rate, car,
  ], { sortable: true, sortId: 'call', defaultSort: { key: 'dropped', dir: 'desc' } });
  const show = (call) => {
    host.innerHTML = '';
    /* Folded, so the two total rows are on screen with the first drivers
       instead of at the end of a hundred. */
    if (!call) foldRows(host, drawList(), { shown: 12, total: view.length, noun: 'driver', key: 'cancellations' });
    else host.append(view.some((r) => r.dropped) ? drawCall() : note('No driver here cancelled after accepting, so there is nobody to call.'));
    bList.setAttribute('aria-pressed', String(!call)); bCall.setAttribute('aria-pressed', String(call));
    bList.classList.toggle('primary', !call); bCall.classList.toggle('primary', call);
  };
  bList.addEventListener('click', () => show(false));
  bCall.addEventListener('click', () => show(true));
  show(false);
}

/* ── the rate, driver by driver ───────────────────────────────────────────── */
/* It was "Cancellations per driver, by rank": a hundred nameless columns of
   every cancellation, rider's included — so its tallest column was a busy
   driver whose riders had changed their minds. Named drivers now, on the one
   rate that is theirs, with the fleet's rate as a labelled line. Two or more
   each: one cancellation in forty bookings is 2.5% and says nothing about
   anybody. */
const CHART_MIN = 2, CHART_MAX = 15;
function cancByDriver(root, d, rows) {
  const fleet = (d.all || {}).rate_pct;
  const all = rows.filter((r) => r.accepted && r.dropped >= CHART_MIN)
    .map((r) => ({ id: r.driver_ext_id, label: r.driver_name || nameless(), n: (r.dropped / r.accepted) * 100, a: r.dropped, b: r.accepted }))
    .sort((x, y) => y.n - x.n);
  const p = panel('Driver cancellation rate by driver',
    'Cancelled by the driver after accepting, out of the bookings they accepted. Highest first.', 'canc-rate');
  root.append(p.panel);
  if (!all.length) {
    p.body.append(note(unsaid(d.totals || {}) ? 'Not known: the platform does not say who cancelled.'
      : `No driver cancelled ${CHART_MIN} or more bookings after accepting in these dates.`));
    return;
  }
  const top = all.slice(0, CHART_MAX), max = top[0].n;
  const box = el('div'); p.body.append(box);
  hbars(box, top, { signed: false, color: '--mk-fill', valueFmt: (v) => `${v.toFixed(1)}%`, shareOf: (r) => `${fmt(r.a)} of ${fmt(r.b)}`,
    onClick: (r) => { location.hash = href('driver', r.id); }, clickable: (r) => !!r.id });
  /* The bars' own midpoint rule becomes the fleet's rate, with a key: a
     faint unlabelled tick was one of the audit's findings on this page. */
  if (fleet != null && fleet <= max) {
    const x = ((fleet / max) * 100).toFixed(2);
    for (const tr of box.querySelectorAll('.track')) {
      tr.style.position = 'relative';
      const m = el('i', 'fleetmark'); m.setAttribute('aria-hidden', 'true');
      m.style.cssText = `position:absolute;top:0;bottom:0;left:${x}%;width:2px;background:var(--c-fms)`;
      tr.style.backgroundImage = 'none'; tr.append(m);
    }
    p.body.insertAdjacentHTML('beforeend', legendHtml([['lg-ink', 'The driver'], ['lg-line', `The whole fleet: ${pct(fleet, 1)}`]]));
  } else for (const tr of box.querySelectorAll('.track')) tr.style.backgroundImage = 'none';
  const over = fleet == null ? null : all.filter((r) => r.n > fleet).length;
  p.body.append(el('p', 'cap', `${all.length > top.length ? `The ${fmt(top.length)} highest of ` : ''}${countOf(all.length, 'driver')} with ${CHART_MIN} or more`
    + `${over == null ? '' : `; ${fmt(over)} above the fleet`}.`));
}

/* Bolt files declined offers as bookings and nobody else does, so the two
   groups are only comparable over accepted bookings — and over EVERY driver in
   the group, not only those with a cancellation, which is what this divided by
   until 2026-12-25. */
function cancByGroup(root, d) {
  const p = panel('Driver cancellation rate: Bolt and non-Bolt drivers', 'Out of accepted bookings, the one base both groups share', 'canc-group');
  root.append(p.panel);
  const line = (who, g) => (g && g.accepted ? { who, ...g } : null);
  const lines = [line('Drivers with a Bolt booking', d.on_offer_channel), line('Other drivers', d.off_offer_channel)].filter(Boolean);
  const A = d.all || {};
  if (!lines.length) {
    p.body.append(note(A.accepted === 0 ? 'No booking in these dates reached a driver, so there is nothing to divide by.'
      : 'The accepted bookings of the two groups did not come with this answer.'));
    return;
  }
  p.body.append(tableFrom(lines, [
    { label: 'Group', key: 'who' },
    { label: 'Drivers', key: 'drivers', num: true },
    { label: 'Accepted bookings', key: 'accepted', num: true, render: (r) => fmt(r.accepted) },
    /* A group with accepted bookings and no rate is one whose every
       cancellation came with nobody named. */
    { label: NAME.dropped, key: 'dropped', num: true, render: (r) => (r.rate_pct == null ? NOT_SAID : fmt(r.dropped)) },
    { label: NAME.rate, key: 'rate_pct', num: true, render: (r) => (r.rate_pct == null ? NOT_SAID : pct(r.rate_pct, 1)) },
  ], { compact: true, foot: { who: 'The whole fleet', drivers: fmt(A.drivers), accepted: fmt(A.accepted), dropped: A.rate_pct == null ? '' : fmt(A.dropped),
    rate_pct: A.rate_pct == null ? '' : pct(A.rate_pct, 1) } }));
}

/* One sentence per gap. The rating's own cell went with the rating column: a
   rating says nothing about a cancellation, and the driver's page has it. */
function cancAbsence(root, d, up) {
  const t = d.totals || {};
  const host = el('div'); root.append(host);
  absenceBand(host, [
    { label: 'Who cancelled', hl: !!t.unattributed, fig: t.unattributed ? `${fmt(t.unattributed)} not said` : null, none: t.cancelled ? 'Always said' : 'Nothing cancelled',
      why: t.unattributed ? `${andList(up.map(sourceLabel))} ${up.length === 1 ? 'does' : 'do'} not say who cancelled.`
        : t.cancelled ? 'Every platform here says who cancelled.' : 'No booking was cancelled in these dates.' },
    { label: 'Offers on other platforms', fig: null, none: 'Not sent',
      why: 'Only Bolt sends the offers a driver declined or missed.' },
  ], { name: 'Not measured' });
  pageFoot({ colophon: [windowLabel(), `${fmt(t.cancelled)} cancelled bookings`] }, root);
}
