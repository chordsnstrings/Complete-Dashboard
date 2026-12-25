/* The phone's screens.
   ─────────────────────────────────────────────────────────────────────────
   Five destinations and the drill-downs behind them. The set is not the
   desktop's fourteen views shrunk: it is what someone actually opens a phone
   for — is the fleet working, is the money arriving, who is out, where are the
   cars, and what needs doing — with everything else one tap away in More.

   Every screen is `async (deck, ctx)`. `ctx.alive()` is false once the reader
   has navigated away, and every await is followed by a check: on a slow
   connection a reader taps twice, and the second screen must not be painted
   over by the first one's response arriving late.
*/
import { state, q, qAll, qChan, api, href, windowLabel } from '../data.js';
import { el, esc, money, fmt, dayStr, card, lede, stats, rows, row, seg, search, chips,
  skeleton, empty, failed, spark, bars, unwrap, cut, splitToday, atGlance, rowMark } from './ui.js';
/* The redesign's page-contract pieces (docs/UI-REDESIGN-PLAN.md "Phone PWA —
   redesign"), the desktop's own: the numbered section head and the absence
   band, so a phone section and a desktop panel are one form, and the reason
   the desktop gives for an unpriced booking is the sentence the phone gives. */
import { secHead, absenceBand, UBER_FARE_WHY, swatch, inFaresWord } from '../ui.js';
/* The driver money tiles left ../ui.js for the desktop first screen's sake (FIX-STATUS LAZY10). */
import { moneyInTile, faresTile, cashOnHandTile, bankDepositTile } from '../moneytiles.js';
/* The deposit rules, shared with the desktop form rather than copied. A
   validation living in two bundles is how the phone comes to refuse what the
   desktop accepts — and the person standing next to the car with the cash in
   their hand is the one who finds out. */
import { compress, putReceipt, submitEntry, recorders, defaultRecorder, recorderLabel, aed, parseAmount,
  loadPeople, personRef } from '../deposit_core.js';
/* The one place a channel key becomes a word a person reads — and the one
   place an instant becomes a clock. Both shared with the desktop rather than
   copied, so 'fms' is "FMS telematics" on both screens and 13:00Z is 17:00 on
   both: timeStr and dtStr pass timeZone: TZ, which is what makes the phone's
   collector-health times equal the ones on the desktop page beside them. */
import { sourceLabel, timeStr, dtStr, custodyText, standingNote, dialable,
  countOf, TIER_SHORT,
  alertRateFigure, splitAlerts, avgKmSub } from '../ui.js';
import { dubaiClock, dubaiDay, dayMonth } from '../tz.js';
import { who, roleNames, signOut, fleetNames } from '../access.js';
import { todayLive, todayLede, FARES_LAG, tripValue, moneyHalves, wiredNote } from '../today.js';
import { targetLive, targetView, downloadToday } from '../target.js';
import { targetHoursLive, todayHtml, hoursNearHtml, REFRESH_MS } from '../targetpage.js';
/* The three words the desktop page uses for the three states it refuses to
   colour. Imported rather than retyped — see the comment on GREY there. */
import { GREY, startWords, onlineWords, probableCar, notCheckedLine, feedLine, startGroups } from '../onlinetime.js';
import { parseParam, pageHref, listUrl, watchUrl, parseSpans, HOTEL_WORD, shortDay as lpDay, spanWords as lpSpan, pts as lpPts } from '../lowperf.js';
import { focusSwitch } from './focus-m.js';
import { carsOf, countsOf, feedsDown, downWhy, ageText, byState, noPlaceWhy, untracked, FRESH_MIN } from '../live_model.js';
import { safetyOf, timesFleet, typeMakes } from '../safety_model.js';
import { T, OPS, areaName } from '../terms.js';
import { outcomeWord } from '../bookingwords.js';
import { findingSentence, findingsWindow, foundLine, gapOf, inUnit, sideOf } from '../findingwords.js';
import { verdictLabel, seenBy } from '../unauthorized_words.js';
import { catBadge, noCategories, catFailure, tierBadge } from '../category.js';
import { medianGain, RANK_FLOOR_H } from '../hourrates.js';

export const TABS = [
  { id: 'today', route: 'today', label: 'Today', ic: '◱', owns: ['today', 'target', 'overview', 'demand'] },
  { id: 'money', route: 'money', label: 'Money', ic: '◈',
    owns: ['money', 'where', 'finance', 'receipts', 'platforms', 'payouts', 'deposits',
      /* The Money-section pages that have no phone screen of their own still
         belong to this tab. Left out, opening one from a desktop link on a
         phone shows the fallback under NO tab marked — which reads as having
         navigated out of the product rather than into a page that is simply
         wide. */
      'charging', 'advances', 'advance', 'hotel-payment', 'salary', 'monthly-totals', 'salik-statement', 'record-cost', 'recovered-trip', 'missing', 'opening', 'import-sheet', 'policy'] },
  /* 'online-time' is a People page and has a phone screen of its own — the
     one screen here whose rows dial rather than drill, because chasing a
     driver who has not come online is done from the phone in your hand. */
  { id: 'people', route: 'people', label: 'People', ic: '◧', owns: ['people', 'drivers', 'driver', 'online-time', 'performance'] },
  { id: 'fleet', route: 'fleet', label: 'Fleet', ic: '▤',
    /* The garage's pages and Tesla health are Fleet pages; each has its screen below. */
    owns: ['fleet', 'vehicles', 'vehicle', 'off-road', 'garage', 'garage-visit', 'accidents', 'accident', 'car-health'] },
  { id: 'more', route: 'more', label: 'More', ic: '⋯',
    owns: ['more', 'live', 'safety', 'unauthorized', 'to-review', 'money-recovered', 'insights', 'compliance',
      'sources', 'settings', 'corporate', 'analyst', 'property', 'credentials',
      'optimise', 'trips', 'provenance', 'identity'] },
];

/* The header names the window the screen is ACTUALLY showing. It said
   "Last N days" unconditionally, which under a calendar period is a label for
   a window the screen is not using. */
const WINDOW_NOTE = () => windowLabel()
  + (state.platform ? ` · ${state.platform}` : '') + (state.fleet ? ` · ${state.fleet}` : '');

export function titleFor(view, param) {
  const t = {
    /* The screen leads with the day and then widens; the subtitle said
       THIS MONTH under a tab called Today, which named the second half of
       the screen and not the first. */
    today: ['Today', `now, then ${WINDOW_NOTE()}`],
    /* #target is the desktop's name for the same screen: the phone's Today
       already leads with the target cards, so the address opens them rather
       than "Built for a bigger screen" (audit, target #15). */
    target: ['Today', `now, then ${WINDOW_NOTE()}`],
    money: ['Money', WINDOW_NOTE()],
    revenue: ['Money', WINDOW_NOTE()],
    unit: ['Money', WINDOW_NOTE()],
    settlement: ['Money', WINDOW_NOTE()],
    people: ['People', WINDOW_NOTE()],
    'online-time': ['Late starts', 'Who came online after the start time'],
    /* Rendered by the desktop module through SCREENS.fallback, like every
       other People page without a phone screen of its own — but NAMED here,
       because a header reading "performance" is the router's word for the page
       and not the product's. */
    performance: ['Week on week', 'Against each driver\u2019s own record'],
    'low-performers': ['Below target', 'Each driver against their share of the target'],
    watchlist: ['Watch list', 'Followed from the day it was saved'],
    fleet: ['Fleet', WINDOW_NOTE()],
    'off-road': ['Off the road', 'Every car that is not working'],
    'garage-visit': ['Garage visit', 'What is done, what it costs'],
    garage: ['Garage', 'Visits, costs, work done twice'],
    accidents: ['Accidents', 'What happened, who pays'],
    accident: ['Accident', 'The claim and who bears it'],
    'car-health': ['Tesla health', 'As each Tesla reports it'],
    'to-review': [/^\d+$/.test(param || '') ? 'One trip' : 'To review', 'Trips with no booking'],
    'money-recovered': ['Money recovered', 'By the month of the trip'],
    'recovered-trip': ['Recovered trip', 'Agreed, not received yet'],
    more: ['More', 'Everything else'],
    trips: ['Every booking', WINDOW_NOTE()],
    live: ['Fleet right now', param === 'map' ? 'The map' : param === 'day' ? 'One car\u2019s day' : 'Positions and how old they are'],
    safety: ['Driving safety', 'Braking, turns and speeding'],
    unauthorized: ['Unauthorized', 'Moved with no booking'],
    sources: ['Collection health', 'Collector health'],
    driver: [param || 'Driver', 'Everything on this person'],
    vehicle: [param || 'Vehicle', 'Everything on this car'],
    /* Named, even where the screen is the fallback: a header reading
       "insights" is the router's word for the page, not the product's. */
    corporate: ['Hotel and corporate accounts', 'What they earn and still owe'],
    credentials: ['Credentials', 'Tested before they are stored'],
    analyst: ['Automated findings', 'Patterns the data confirms'],
    optimise: ['Where cars wait', 'And which cars to move'],
    /* The menu's names for the five that open the message about wide screens. */
    supply: ['Online time', 'Built for a bigger screen'],
    forecast: ['Forecast', 'Built for a bigger screen'],
    capacity: ['Driver cover', 'Built for a bigger screen'],
    corridors: ['Routes', 'Built for a bigger screen'],
    'online-hours': ['Online hours', 'Built for a bigger screen'],
    insights: ['Findings', 'Built for a bigger screen'],
    /* The one finding page, which the action list links straight into and
       which had no entry here at all — so a phone opening a finding got a
       header reading "action", the router's word, over a screen that names
       people and asks somebody to ring them. */
    action: ['Finding', 'One flag, and who it is about'],
    receipts: ['Provider statements', 'Every figure a provider filed'],
    /* Not "Payouts" — the word means a driver's payout everywhere else in this
       product, and this screen is about the wire that reached the COMPANY's
       bank. The subtitle says whose money it is. */
    payouts: ['Settlements received', 'Every transfer a platform made to the company'],
    deposits: ['Cash hand-in', 'Record a driver handing cash back'],
    where: ['Where the money is', 'Every dirham riders paid, and where it is now'],
    identity: ['Driver records', 'Records the roster proves are one driver'],
    compliance: ['Papers due', 'Built for a bigger screen'],
    demand: ['When bookings come in', 'Built for a bigger screen'],
    platforms: ['Platforms', 'Built for a bigger screen'],
    causes: ['Why bookings changed', 'Built for a bigger screen'],
    map: ['Map and replay', 'Built for a bigger screen'],
    settings: ['Settings', 'Built for a bigger screen'],
    /* NAMED, even though each of these renders the fallback. This file says it
       three times already — "a header reading 'insights' is the router's word
       for the page and not the product's" — and a phone opening #charging from
       a desktop link showed a header reading "charging" over a message about
       wide tables, which names nothing and helps nobody. */
    /* A screen of its own since 2026-12-14 (charging(), below). */
    charging: ['Charging', 'Every car\u2019s charges, yesterday and today'],
    advances: ['Advances', 'What each driver owes'],
    advance: ['Advance or deduction', 'Built for a bigger screen'],
    'hotel-payment': ['Hotel payment', 'Built for a bigger screen'],
    salary: ['Monthly payroll', 'One entry per driver per month'],
    opening: ['Opening cash balances', 'What each driver was holding when counted'],
    'monthly-totals': ['Payroll and Salik totals', 'The two figures Gross Profit waits for'],
    'salik-statement': ['Salik statement', 'Load it as a file'],
    'record-cost': ['Cost or supplier bill', 'What we spent, with its proof'],
    missing: ['What is missing', 'And closing the month'],
    'import-sheet': ['Import a sheet', 'Balances from a spreadsheet'],
    policy: ['Advance limit', 'The most a driver may owe, as a share of Net Revenue'],
    /* Flights landing and the fleet's airport trips (2026-11-16): a desktop
       page with two charts and four tables; named here so the phone's
       fallback header is not the router's word. */
    airport: ['Airport', 'Built for a bigger screen'],
    /* Three statement pages whose header still read the router's word
       ("finance", "provenance"; 2026-12-25). */
    finance: ['Income and cash', 'What came in, and what it cost'],
    reconcile: ['Payout check', 'Built for a bigger screen'],
    provenance: ['Audit trail', 'Built for a bigger screen'],
  }[view];
  return { title: t ? t[0] : (view || 'Fleet'), sub: t ? t[1] : 'Built for a bigger screen' };
}

/* A number the API sends as a string stays a string all the way to the screen
   unless something converts it — `round(sum(...)::numeric)` comes back as
   "100733", and "100733" + 0 is a bug waiting for a total. */
const n = (v) => (v == null || v === '' ? null : Number(v));
const D3M = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
/* Where the window is changed from, in the words of the shell the reader has.
   The old phone opened its sheet from a ⋮ in the header; the redesign has no
   ⋮ — its control bar names the window and opens the same sheet — so an empty
   state telling a reader to use "the ⋮ menu" would point at a control that
   is not on their screen. */
const WIDEN = () => ('Widen the window from the bar above.');
const countOfDays = (nDays) => `${fmt(nDays)} ${nDays === 1 ? 'day' : 'days'}`;

/* ── the revenue target card ──────────────────────────────────────────────
   The desktop's panel in the phone's card: the same words from ../target.js
   (so the two shells cannot word a verdict differently), stacked, with the
   month day by day under them and the Today workbook a tap away — fetched,
   so a refusal is said here rather than opened as a page. */
function targetBand(vm) {
  const box = el('div', 'targetnow tg-phone');
  if (vm.absent) {
    box.append(el('p', 'tg-absent', esc(vm.absent)));
  } else {
    const g = el('div', 'tg-cells');
    for (const x of vm.cells) {
      const cell = el('div', `tg-cell${x.tone ? ` tg-${x.tone}` : ''}`);
      cell.dataset.tg = x.key;
      cell.append(el('span', 'tg-l', esc(x.label)), el('b', 'tg-v', esc(x.value)));
      if (x.bar != null) {
        const b = el('span', 'tg-bar');
        const i = document.createElement('i');
        i.style.width = `${x.bar.toFixed(1)}%`;
        b.append(i);
        cell.append(b);
      }
      for (const sub of x.subs) cell.append(el('span', `tg-sub${sub.tone ? ` tg-${sub.tone}` : ''}`, esc(sub.text)));
      g.append(cell);
    }
    /* A chart here, not thirty-one controls: a day's square is eleven
       pixels wide at 390px, a quarter of what a thumb needs (44px,
       test/phone_arkiv), so on the phone it says its day and links nowhere.
       The desktop's squares are links; a pointer can hit them. */
    const strip = el('div', 'tg-strip');
    for (const d of vm.strip) {
      const a = el('span', `tg-d tg-${d.tone}`, String(d.n));
      a.title = d.title;
      a.setAttribute('aria-label', d.title);
      strip.append(a);
    }
    box.append(g, strip);
  }
  return box;
}
function targetCard(vm) {
  const c = card(vm.title, vm.meta ? `${vm.scope} \u00b7 ${vm.meta}` : vm.scope);
  c.card.classList.add('m-target');
  const box = targetBand(vm);
  const btn = el('button', 'm-btn tg-xl', 'Download today as Excel');
  btn.type = 'button';
  const msg = el('p', 'm-cap');
  msg.hidden = true;
  btn.addEventListener('click', async () => {
    btn.disabled = true;
    msg.hidden = true;
    try { await downloadToday(); } catch (e) { msg.textContent = e.message; msg.hidden = false; }
    finally { btn.disabled = false; }
  });
  c.body.append(box, btn, msg);
  return c.card;
}
/* The trips minimum, the revenue card's twin — the operator, the same day:
   "There should also be a minimum 12 trips per day per active driver. there
   should be a similar chart for that too." Same words as the desktop's band
   (../target.js tripsView), the same cells, the same strip. */
function tripsCard(b) {
  const c = card(b.title, b.meta ? `${b.scope} \u00b7 ${b.meta}` : b.scope);
  c.card.classList.add('m-target');
  c.body.append(targetBand(b));
  return c.card;
}

/* ── today against its target, hour by hour (../targetpage.js) ───────────
   The desktop's first page in the phone's cards — the operator, 2026-10-05:
   "change the phone's today screen too. But keep more information like
   unauthorized trips and who did it in one single page." Same words as the
   desktop (todayHtml, hoursNearHtml); the phone keeps the hours a shift acts
   on — three gone, this one, two to come — and #target has all 24. */
function hoursCards(h, why, waiting = false) {
  const c0 = card('Today against target', 'both fleets');
  const c1 = card('Revenue, hour by hour', null);
  const c2 = card('Trips, hour by hour', null);
  for (const c of [c0, c1, c2]) c.card.classList.add('m-target', 'm-hours');
  const fill = (x, err = why) => {
    if (!x) {
      c0.body.innerHTML = `<p class="tg-absent">${esc(`Today’s hourly target could not be read${err ? `: ${err}` : '.'}`)}</p>`;
      c1.card.hidden = true;
      c2.card.hidden = true;
      return;
    }
    c0.body.innerHTML = `<div class="targetnow tg-phone tg-page">${todayHtml(x)}</div>`;
    c1.body.innerHTML = hoursNearHtml(x.revenue, x, { isMoney: true });
    c2.body.innerHTML = hoursNearHtml(x.trips, x, { isMoney: false });
    c1.card.hidden = false;
    c2.card.hidden = false;
    c0.card.querySelector(':scope > .m-cap').textContent = `both fleets · ${x.cut_by === 'collection' ? `counted to ${x.clock}, the last collection`
      : x.cut_by === 'received' ? `counted to ${x.clock}, the newest data received` : `as of ${x.clock}`} · again every minute`;
  };
  if (waiting) {
    c0.body.innerHTML = '<p class="m-cap">Reading today against its target…</p>';
    c1.card.hidden = true;
    c2.card.hidden = true;
  } else fill(h);
  return { cards: [c0.card, c1.card, c2.card], fill };
}

/* ── who drove the journeys no booking explains ───────────────────────────
   /api/unauthorized/attributed since yesterday: each ride once (a journey
   two providers saw is one ride), the person the attribution rules name and
   the rule that named them — in ../ui.js's words — and the fare it would
   have earned at the fleet's own rate. Every name is an INFERENCE, never a
   trip record (the route's own note), and the card says so. */
const yesterdayOf = (day) => new Date(Date.parse(`${day}T12:00:00Z`) - 864e5).toISOString().slice(0, 10);
function namedBy(r) {
  const names = (r.attribution_candidates || []).map((x) => x && x.name).filter(Boolean);
  const tier = r.attribution_tier;
  if (tier === 'unknown' || !names.length) return 'no driver on record';
  /* A last trip days old is a weaker naming; said in the few words a phone
     row has room for ("that trip 21 days before" was cut by its ellipsis). */
  const gap = Number(r.attribution_last_trip_gap_min);
  const rule = tier === 'last_trip' && gap > 1440 ? `last trip ${Math.round(gap / 1440)} d before` : (TIER_SHORT[tier] || tier);
  return tier === 'ambiguous' ? `${names.slice(0, 2).join(' or ')}${names.length > 2 ? ` +${names.length - 2}` : ''} · ${TIER_SHORT.ambiguous}`
    : `${r.attribution_responsible || names[0]} · ${rule}`;
}
function unauthWhoCard(u, why) {
  const c = card('Unauthorized trips and the likely driver', 'yesterday and today · both fleets · seat occupied, car moved, no booking on any platform');
  c.card.classList.add('m-who');
  if (!u) {
    c.body.append(el('p', 'tg-absent', esc(`Could not be read${why ? `: ${why}` : '.'}`)));
    return c.card;
  }
  const once = (u.rows || []).filter((r) => r.counts_once !== false);
  if (!once.length) {
    c.body.append(el('p', 'm-cap', 'None since yesterday: every journey with a passenger that could be judged had a booking.'));
    return c.card;
  }
  const lost = once.reduce((a, r) => a + (Number(r.forgone_aed) || 0), 0);
  const tally = new Map();
  for (const r of once) {
    const one = r.attribution_tier !== 'ambiguous' && r.attribution_tier !== 'unknown' && r.attribution_candidates?.[0];
    if (!one) continue;
    const t = tally.get(one.id) || { name: r.attribution_responsible || one.name, id: one.id, n: 0, km: 0 };
    t.n += 1;
    t.km += Number(r.distance_km) || 0;
    tally.set(one.id, t);
  }
  const top = [...tally.values()].sort((a, b) => b.n - a.n || b.km - a.km).slice(0, 5);
  c.body.append(el('p', 'm-cap', esc(`${fmt(u.rides ?? once.length)} ${(u.rides ?? once.length) === 1 ? 'journey' : 'journeys'}`
    + ` · est. lost revenue ${money(lost)}${u.truncated ? ' (the most recent shown)' : ''}`)));
  if (top.length) {
    c.body.append(el('p', 'm-cap', '<b>Linked most often</b> · journeys each'));
    rows(c.body, top.map((t) => row({ title: t.name, sub: `${fmt(t.km, 1)} km`, value: `${fmt(t.n)}`, to: href('driver', t.id) })));
  }
  c.body.append(el('p', 'm-cap', '<b>Latest</b> · est. lost revenue at the fleet’s rate'));
  rows(c.body, once.slice(0, 8).map((r) => row({
    title: `${r.plate || '—'} · ${dtStr(r.started_at)} · ${fmt(r.distance_km, 1)} km`,
    sub: namedBy(r),
    value: r.forgone_aed != null ? money(r.forgone_aed) : '—',
    to: href('vehicle', r.plate),
  })));
  c.body.append(el('p', 'm-cap', 'Each name comes from a rule about who had the car. It is not proof of who drove.'));
  rows(c.body, [row({ title: 'Every unauthorized trip', sub: 'the rule behind each name, and its evidence', to: href('unauthorized') })]);
  return c.card;
}

/* ── Today ──────────────────────────────────────────────────────────────── */
async function today(deck, ctx) {
  /* THE REDESIGN (docs/UI-REDESIGN-PLAN.md "Phone PWA — redesign"), only
     under the token. Every figure and sentence below is the same; what moves
     is the order and the form: the today card becomes the LIVEBAR (unnumbered,
     like the desktop's strip, and it says it does not follow the control bar
     that now sits above it, with Latest booking as one of its figures); the
     window's statement and tiles become 00 AT A GLANCE, Bookings the hero,
     above the chart rather than below it; and the screen closes on † what it
     does not know, in the desktop's own reasons. */
  skeleton(deck, 4);
  /* Asked first and never awaited: /api/unauthorized/attributed took 13–16 s
     on production uncached (2026-10-05), and the screen waited for it. Both
     cards are drawn at once and filled when their answers land. */
  const errOf = (e) => ({ err: String(e?.message || e) });
  const dayNow = dubaiDay(new Date());
  const hrsP = targetHoursLive().catch(errOf);
  const whoP = api(`/api/unauthorized/attributed?from=${yesterdayOf(dayNow)}&to=${dayNow}&limit=200`).catch(errOf);
  /* Yesterday's charging, for the shortcut under "Go to" (CCD, the operator
     2026-12-14: reach the per-car charging from the daily pages). Asked
     first, awaited last; the redesign only — the old skin's screen is held
     byte for byte (test/phone_classic.test.mjs). */
  const chgP = qAll('/api/charging/car-days', { from: yesterdayOf(dayNow), to: yesterdayOf(dayNow) }).catch(() => null);
  const [k, daily, status, unauth, now, tgt] = await Promise.all([
    q('/api/kpis').catch(() => null),
    q('/api/trips/daily').catch(() => []),
    api('/api/status').catch(() => []),
    q('/api/unauthorized/summary').catch(() => null),
    /* The day in its own right — see api/public/today.js. The rest of this
       screen is the WINDOW, which excludes today on purpose because a part-day
       averaged into a daily rate reads as a collapse. Both are true and they
       are different questions, so the screen answers them one after the other
       instead of choosing. */
    todayLive().catch(() => null),
    /* The month's revenue target (../target.js): first on this screen, as
       on the desktop's Today pages. A role not shown revenue gets no card. */
    targetLive().catch(() => null),
  ]);
  if (!ctx.alive()) return;
  deck.innerHTML = '';
  if (!k) { failed(deck, new Error('The overview could not be fetched.')); return; }
  const tvm = targetView(tgt, now);
  if (tvm) deck.append(targetCard(tvm));
  if (tvm?.trips) deck.append(tripsCard(tvm.trips));
  /* Today against its target and the hours around now, redrawn every minute
     while this screen is the one open — the same minute as the desktop. */
  const hc = hoursCards(null, null, true);
  deck.append(...hc.cards);
  hrsP.then((x) => { if (ctx.alive()) hc.fill(x?.err ? null : x, x?.err); });
  const tick = setInterval(async () => {
    if (!ctx.alive()) { clearInterval(tick); return; }
    if (document.hidden) return;
    const x = await targetHoursLive().catch(() => null);
    if (x && ctx.alive()) hc.fill(x);
  }, REFRESH_MS);
  const whoSlot = card('Unauthorized trips and the likely driver', 'yesterday and today · both fleets');
  whoSlot.card.classList.add('m-who');
  whoSlot.body.append(el('p', 'm-cap', 'Reading the unauthorized trips…'));
  deck.append(whoSlot.card);
  whoP.then((u) => { if (ctx.alive()) whoSlot.card.replaceWith(unauthWhoCard(u?.err ? null : u, u?.err)); });

  /* ── today, first, on the tab called Today ───────────────────────────────
     This screen led with the month and mentioned the current day in a clause
     at the end of a paragraph. An operator opening a fleet dashboard at 06:45
     is asking what the fleet has done since midnight and how many cars are
     reporting, and neither was on the screen.

     Absent, never zero: before the first booking lands, the card is a sentence
     with the minute it is speaking at rather than four noughts. */
  if (now) {
    /* The tiles carry the counts; the caption carries the two things they
       cannot — the minute this is true at, and that it is the whole fleet
       whatever the chips above say. Leading it with the booking count as
       well printed 21 twice in one card. */
    const t = card('Today so far', now.started
      ? `as of ${now.asOf} Dubai \u00b7 both fleets, every channel`
      : todayLede(now));
    /* The livebar. Unnumbered \u2014 it is the strip above the page, not a
       section of it, as on the desktop \u2014 with an ink dot before its name,
       and a caption that says what the desktop strip says on its face: these
       figures do not follow the window and channel the control bar now names
       directly above them. On the old phone the \u22ee hid the window, so the
       question never arose. */
    t.card.classList.add('ak-live');
    t.card.querySelector('.m-cap')?.append(
      ' \u2014 not the window or the channel in the bar above');
    if (now.started) {
      const tl = stats(t.body, [
        { label: 'Bookings', value: fmt(now.bookings),
          sub: now.completed != null
            ? `${fmt(now.completed)} done \u00b7 ${fmt(now.cancelled ?? 0)} cancelled` : null,
          href: href('day', now.day) },
        /* TRIP VALUE LEADS, because it is the question the screen is opened
           with. At 20:07 Dubai on 2026-09-08 this tile was captioned "Fares so
           far" and read AED 2,874 on 47 of 664 priced, beside a 7 September
           that read AED 35,965 — and the operator's reply was that 2,874
           "can't be right". It was right, and it was the answer to "what have
           we been told a price for" rather than to "what did the fleet do".
           /api/day now values the bookings that carry no price yet; ../today.js
           holds the wording, including the ≈ and the word estimated, so the
           two shells cannot drift into describing it differently. */
        (() => {
          const tv = tripValue(now, fmt, sourceLabel);
          /* `na`: with no amount, today.js's sub IS the reason ("no booking
             carries a price yet, and no settled day to value them from"). */
          return { label: 'Gross revenue', href: href('day', now.day), sub: tv.sub,
            na: tv.amount == null ? tv.sub : null,
            value: tv.amount == null ? '\u2014'
              : (tv.estimated ? `\u2248 ${money(tv.amount)}` : money(tv.amount)) };
        })(),
        /* The measured half kept beside it rather than replaced by it: an
           estimate with nothing to check it against is a number to be taken on
           faith, and this is the part of it that is on record. Dropped entirely
           on a settled day, where it would print the tile above it twice. */
        ...(now.expected != null ? [{ label: 'Priced so far',
          value: now.fares != null ? money(now.fares) : '\u2014',
          sub: now.priced ? `on ${fmt(now.priced)} of ${fmt(now.bookings)} bookings`
            : 'nothing priced yet',
          na: now.fares == null && !now.priced ? 'nothing priced yet' : null,
          href: href('day', now.day) }] : []),
        /* Money in, which is NOT the fares above and must not read as a second
           opinion about them: a fare where the channel publishes one, the
           platform's payout where it publishes a payout instead. Uber is why
           they diverge — it pays a net payout and its gross fares are not
           counted into this at all, which on 5 September was AED 24,118 here
           against AED 6,110 of fares. The sub-line names the two halves so the
           reader can see which is which rather than wondering why one tile
           disagrees with the one beside it. */
        { label: 'Net earnings', value: now.money != null ? money(now.money) : '\u2014',
          sub: now.money == null
            ? (now.moneyAnswered
              ? 'no channel has been credited yet today'
              : 'this figure did not load — reload the page')
            /* fils, not money: the currency is already on the value above, and
               repeating it twice more wrapped the sub onto a second line and
               made this tile taller than the one beside it. */
            : moneyHalves(now) || 'basis on the day page',
          na: now.money == null
            ? (now.moneyAnswered ? 'no channel has been credited yet today'
              : 'this figure did not load — reload the page') : null,
          href: href('day', now.day) },
        { label: 'Distance', value: now.km != null ? `${fmt(now.km)} km` : '\u2014',
          sub: now.drivers != null ? `${fmt(now.drivers)} out in ${fmt(now.vehicles)} cars` : null },
        { label: 'Reporting now', value: now.fresh != null ? fmt(now.fresh) : '\u2014',
          sub: now.tracked ? `of ${fmt(now.tracked)} tracked` : null,
          href: href('live') },
        /* The desktop livebar's own cell: the minute the last booking landed
           is a figure, and under the redesign it sits with the others rather
           than in a sentence under them. */
        ...(now.lastAt ? [{ label: 'Latest booking', value: timeStr(now.lastAt) }] : []),
      ]);
      /* Trip value carries the strip's one emphasis \u2014 a rule and a weight,
         no wash \u2014 which does not count against the screen's highlight budget
         (plan \u00a73 TODAY STRIP, the desktop's .lb-hl). */
      tl.children[1]?.classList.add('ak-lb-hl');
      /* A fares count well under the booking count at breakfast is a schedule,
         not a hole, and the phone has no hover to explain it in. */
      if (now.priced != null && now.bookings != null && now.priced < now.bookings) {
        t.body.append(el('p', 'm-cap', FARES_LAG));
      }
      /* Bookings on a channel with no settled day behind it — valued at
         nothing rather than at somebody else's price, and said so. */
      if (now.unrated) {
        t.body.append(el('p', 'm-cap',
          `${fmt(now.unrated)} booking${now.unrated === 1 ? '' : 's'} on `
          + `${(now.unratedPlatforms || []).map(sourceLabel).join(', ') || 'an unmeasured channel'} `
          + 'are not in the estimate at all: there is no settled day behind them to value them from.'));
      }
      const wired = wiredNote(now, sourceLabel);
      if (wired) t.body.append(el('p', 'm-cap', wired));
    } else {
      /* Not a grid of noughts. The cars are still worth stating: a fleet with
         no trips yet at 06:00 still has vehicles reporting a position. */
      t.body.append(el('p', 'm-cap',
        'No booking has landed yet on any channel today.'
        + (now.tracked ? ` ${fmt(now.fresh ?? 0)} of ${fmt(now.tracked)} tracked vehicles are reporting a position.` : '')));
      rows(t.body, [{ title: 'Fleet right now', sub: 'where every car is now', to: href('live') }]);
    }
    deck.append(t.card);
  }

  /* Today is still being collected, so it is neither averaged into the daily
     rate nor used as the "last full day" it was being compared as. On
     production that comparison read "down 81%" every morning — 103 bookings
     so far against yesterday's 543. */
  const { complete, today: partial } = splitToday(daily);
  const series = complete.map((d) => n(d.trips) || 0);
  const days = complete.length;
  /* NULL, NOT ZERO, when there is no complete day to average over.
     ─────────────────────────────────────────────────────────────────────────
     This read `days ? … : 0` and then printed that 0 unconditionally. On a
     TODAY-ONLY window there are no complete days by construction — today is
     excluded because it is still filling — so the screen led with "0 bookings
     a day" and, underneath it, "0 a day over the 0 days that are complete",
     directly above a tile reading 523. An operator sent a screenshot of a
     fleet that had done 523 jobs and been told it had done none.

     The desktop has answered this correctly since api/public/app.js:1072, in
     the same words: when today is the only day in the window it is not
     dropped, because then it is the entire question — the figure becomes what
     today has taken so far and says which minute it stopped at. The phone was
     ported without that rule. It has it now.

     A rate with no denominator is absent, never zero. It is the same house
     principle as alertRate in api/alert_coverage_sql.js, for the same reason:
     zero is a measurement, and a measurement is exactly what there isn't. */
  const perDay = days ? Math.round(series.reduce((a, b) => a + b, 0) / days) : null;
  const soFar = partial ? (n(partial.trips) || 0) : null;
  const last = series[series.length - 1] ?? 0;
  const prev = series[series.length - 2] ?? 0;
  const drift = prev ? Math.round(((last - prev) / prev) * 100) : 0;

  const statement = lede(deck, {
    claim: perDay != null
      ? `${fmt(perDay)} bookings a day`
      /* Today is the whole window, so today is the whole answer. */
      : soFar != null ? `${fmt(soFar)} bookings so far today`
        : `${fmt(k.trips)} bookings`,
    /* The TOTAL covers the whole window, today included; the RATE covers the
       complete days only. Pairing the two in one clause — "12,410 over 29
       days" — reads as a division that does not come out, so they are stated
       as the two different spans they are. */
    sub: `${fmt(k.trips)} across ${fmt(k.drivers)} drivers and ${fmt(k.vehicles)} vehicles. `
      + (perDay != null
        ? `${fmt(perDay)} a day over the ${countOfDays(days)} that are complete. `
          + (days >= 2
            ? `${dayStr(complete[days - 1].d)} ran ${drift >= 0 ? 'up' : 'down'} `
              + `${Math.abs(drift)}% on the day before it.`
            : '')
          /* The SAME number the card above it shows. This read the daily
             series, which is the stale-while-revalidate copy, while the card
             reads live — and on production the two printed 68 and 56 for the
             same day on the same screen. One today per screen. */
          + (partial || now?.started
            ? ` Today has ${fmt(now?.started ? now.bookings : soFar)} so far and is still being collected.`
            : '')
        /* No complete day, so no daily rate exists — and saying which minute
           the figure stopped at is what makes it usable instead of merely
           unexplained. */
        : `There is no whole day in this window yet, so there is no daily rate to give: `
          + `this is today, still being collected as of ${dubaiClock().hhmm} Dubai. `
          + 'Widen the range to compare it with days that finished.'),
    tone: perDay != null && drift < -25 ? 'warn' : null,
  });

  /* A chart of nothing, captioned "0 complete days", is a panel that looks
     broken. When there is nothing to draw, the caption is the whole answer and
     the empty axis is not drawn at all. */
  const trend = card('Bookings a day', days
    ? `${days} complete ${days === 1 ? 'day' : 'days'}`
      + (partial ? ', today excluded — it is still filling' : ' in this window')
    : 'nothing to chart yet — today is the only day in this window, and it is '
      + 'still being collected');
  if (days) {
    trend.body.append(spark(series, { h: 46 }));
    const foot = el('p', 'm-cap');
    foot.style.cssText = 'margin:8px 0 0;display:flex;justify-content:space-between';
    foot.append(el('span', null, dayStr((complete[0] || {}).d) || ''),
      el('span', null, dayStr((complete[days - 1] || {}).d) || ''));
    trend.body.append(foot);
  }
  deck.append(trend.card);

  const windowTiles = stats(deck, [
    /* `${fmt(perDay)} a day` printed "0 a day" beside 523 bookings. The
       sub-line says what the figure IS when there is no rate to give. */
    { label: 'Bookings', value: fmt(k.trips),
      sub: perDay != null ? `${fmt(perDay)} a day` : 'today so far' },
    /* TRIP VALUE AND MONEY IN ARE DIFFERENT QUESTIONS AND BOTH BELONG HERE.
       ─────────────────────────────────────────────────────────────────────
       This card carried Money in alone, on a note reading "`revenue` is
       sum(trip.price) and the Uber export carries no fare column, so on this
       fleet it describes 875 of 12,410 bookings — the hotel channel and
       Yango". That was true when it was written and it has stopped being
       true: src/sources/uber.js:563 walks Uber's weekly PAYMENTS report and
       UPDATEs trip.price to the RIDER FARE, and measured on production
       2026-09-08 that covers 12,567 of August's 13,993 bookings (89.8%) and
       9,610 of July's 10,780 (89.1%). The tenth left over is very nearly the
       cancellations that took no fee — 2026-09-07 ran 89.9% priced against
       87.6% completed.

       So `revenue` is now the fleet's GROSS TRIP VALUE, what riders paid,
       and `accounted` is what the fleet is credited with once each platform
       has taken its commission and each channel has been counted exactly
       once. August 2026: AED 744,136 against AED 585,058. Neither is the
       other and an operator needs both — the first is how much work the
       fleet did, the second is how much of it is ours.

       The operator asked for the first by name on 2026-09-08, having been
       shown only the second: "we should get the trip value overall which was
       35k yesterday which gives us better indication than what is there at
       the moment." */
    { label: 'Gross revenue', value: n(k.revenue) != null ? money(n(k.revenue)) : '\u2014',
      sub: n(k.priced_trips)
        ? `on ${fmt(k.priced_trips)} of ${fmt(k.trips)} bookings priced`
        : 'no booking in this range carries a price',
      na: n(k.revenue) == null && !n(k.priced_trips) ? 'no booking in this range carries a price' : null,
      /* A window that includes today is understated here by construction and
         has to say so rather than read as a bad week. */
      tone: n(k.priced_pct) != null && n(k.priced_pct) < 60 ? 'warn' : null },
    { label: 'Net earnings', value: money(n(k.accounted) ?? n(k.revenue)),
      sub: n(k.accounted) ? 'each channel counted once, on its own report'
        : 'fares on record' },
    /* THE COUNT, with the rate under it — not the rate alone.
       ─────────────────────────────────────────────────────────────────────
       This tile read "88.7%" over "11.2% cancelled" and gave no number at
       all, so the screen showed 789 bookings and nothing that said how many
       of them were actual rides. The operator asked for exactly that: "it
       should show a breakdown of total trips, actual number of trips,
       cancelled trips, rider cancelled and driver cancelled." A percentage
       is a comparison; a count is the thing being compared, and the tile had
       only the comparison. */
    { label: 'Completed', value: fmt(k.completed_trips),
      sub: n(k.completion_pct) != null ? `${n(k.completion_pct)}% of ${fmt(k.bookable_trips)}`
        : 'no booking in this range carries an outcome',
      tone: n(k.completion_pct) >= 90 ? 'good' : n(k.completion_pct) >= 80 ? null : 'warn' },
    { label: 'Cancelled', value: fmt(k.cancelled_trips),
      sub: n(k.cancel_pct) != null ? `${n(k.cancel_pct)}% of ${fmt(k.bookable_trips)}`
        : 'no booking in this range carries an outcome',
      tone: n(k.cancel_pct) >= 20 ? 'warn' : null },
    { label: 'Distance', value: `${fmt(k.km)} km`, sub: `${n(k.avg_km) ?? '—'} km a trip` },
  ], false, { hero: true });
  /* 00 · AT A GLANCE: the statement, then the window's tiles — ABOVE the
     chart, which is what SPEC §1 means by the band never being below the
     fold: a reader who stops at the top of the window's half leaves with its
     numbers, not with a sparkline. */
  deck.insertBefore(secHead('00', 'At a glance', WINDOW_NOTE()), statement);
  deck.insertBefore(windowTiles, trend.card);

  /* WHO CALLED THE CANCELLATIONS OFF, as rows rather than four more tiles: a
     breakdown is a list of parts of one number and tiles read as separate
     figures. Rendered only when there is something to break down.

     FOUR lines, not the two that were asked for, because two do not add up.
     api/cancellation_sql.js carries the measurement: over 2026, 5,307 of the
     fleet's 7,032 driver-attributed cancellations are Bolt offers nobody
     picked up — broadcast to several drivers at once, so refusing one leaves
     nobody waiting, and Uber never files them at all. Folding those into
     "driver cancelled" would make the line three-quarters an artefact of which
     app a driver works. Yango's are the fourth: it files the bare word
     'cancelled' and never names an actor. */
  if (n(k.cancelled_trips)) {
    /* The separator is part of the string, not a space: without it the row read
       "changed their mind or did not show 67% of them", which runs one clause
       into the next and makes the reader parse where the sentence ended. */
    const pct = (v) => (k.cancelled_trips
      ? ` · ${Math.round((v / k.cancelled_trips) * 100)}% of them` : '');
    const unplaced = n(k.other_outcome) || 0;
    deck.append(el('p', 'm-sec', 'Who called it off'));
    rows(deck, [
      row({ title: 'The rider', sub: `changed their mind or did not show${pct(k.cancelled_by_rider)}`,
        value: fmt(k.cancelled_by_rider) }),
      row({ title: 'The driver', sub: `took the job, then ended it${pct(k.cancelled_by_driver)}`,
        value: fmt(k.cancelled_by_driver),
        tone: n(k.cancelled_by_driver) ? 'bad' : null }),
      n(k.declined_offers)
        ? row({ title: 'Offer not taken',
          /* SHORT, because the row's sub-line is one line on a phone and the
             longer form truncated mid-word at 420px — "and nobody was left w…"
             is worse than a shorter sentence that finishes. The clause that
             had to survive is the one that stops a reader adding this to the
             line above it. */
          sub: `Bolt only — nobody was left waiting${pct(k.declined_offers)}`,
          value: fmt(k.declined_offers) })
        : null,
      n(k.cancelled_unsaid)
        ? row({ title: 'Nobody said who',
          sub: `the channel does not report it${pct(k.cancelled_unsaid)}`,
          value: fmt(k.cancelled_unsaid) })
        : null,
    ]);
    /* The remainder is NOT a fifth bucket, and it was rendered as one — a peer
       row under a heading asking who called the cancellations off, which reads
       as part of the 1,007 when it is not a cancellation at all. It is a
       booking that is neither completed nor cancelled: a status this product
       has not mapped. Named rather than dropped, because it is the difference
       between a breakdown that adds up and one that nearly does, but named
       BELOW the list rather than inside it. */
    if (unplaced) {
      const cap = el('p', 'm-cap');
      cap.style.cssText = 'margin:8px 2px 0';
      cap.textContent = `${fmt(unplaced)} more booking${unplaced === 1 ? ' is' : 's are'} neither `
        + 'completed nor cancelled — a status this product has not mapped to an outcome.';
      deck.append(cap);
    }
  }

  /* What needs a person, not a chart. A source that stopped and a car that
     moved with nobody's name on it are the two things worth a phone buzzing. */
  const bad = (status || []).filter((r) => r.status && r.status !== 'ok');
  const unauthN = (unauth?.byVerdict || []).find((v) => v.verdict === 'unauthorized')?.n;
  const attention = [];
  if (bad.length) {
    attention.push(row({
      title: `${bad.length} source${bad.length > 1 ? 's need' : ' needs'} attention`,
      sub: [...new Set(bad.map((b) => b.source))].join(', '),
      value: '›', to: href('sources'),
    }));
  }
  if (n(unauthN)) {
    attention.push(row({
      title: `${fmt(unauthN)} unauthorized trips`,
      sub: 'seat occupied, vehicle moved, no booking',
      value: '›', to: href('unauthorized'), tone: 'critical',
    }));
  }
  if (n(k.alerts)) {
    attention.push(row({
      title: `${fmt(k.alerts)} harsh-driving events`,
      sub: 'from the telematics layer', value: '›', to: href('safety'),
    }));
  }
  if (attention.length) {
    deck.append(el('p', 'm-sec', 'Needs attention'));
    rows(deck, attention);
  }

  deck.append(el('p', 'm-sec', 'Go to'));
  rows(deck, [
    row({ title: 'Fleet right now', sub: 'where every car is now', value: '›', to: href('live') }),
    row({ title: 'People', sub: 'who drove, and how much', value: '›', to: href('people') }),
    row({ title: 'Money', sub: 'revenue and payment mix', value: '›', to: href('money') }),
    chargingShortcut(await chgP),
  ]);

  /* † WHAT THIS SCREEN DOES NOT KNOW (the redesign only). The figures that
     size what the tiles above leave out, each with its TRUE reason — and the
     reasons are the desktop #overview's own sentences (app.js overviewContract,
     built on ui.js UBER_FARE_WHY), repeated here word for word because
     app.js is the desktop's entry module and cannot be imported on the phone;
     test/phone_arkiv.test.mjs fails if the two drift apart. An unmapped
     outcome appears only when there is one, exactly as its caption above
     does. */
  {
    const noPrice = n(k.trips) != null && n(k.priced_trips) != null ? n(k.trips) - n(k.priced_trips) : null;
    const noKm = n(k.trips) != null && n(k.trips_with_distance) != null ? n(k.trips) - n(k.trips_with_distance) : null;
    const unplaced = n(k.other_outcome) || 0;
    absenceBand(deck, [
      { label: 'Bookings not yet priced', fig: noPrice == null ? null : fmt(noPrice), hl: true, none: 'Not counted',
        why: noPrice == null ? 'The kpis answer carries no priced count for this window.'
          : `${fmt(k.priced_trips)} of ${fmt(k.trips)} bookings carry a price, and Gross Revenue is over those alone. `
            + `${UBER_FARE_WHY}, so the newest Uber bookings are priced only after it; a booking cancelled `
            + 'without a fee has no price to carry.' },
      { label: 'Bookings carrying no distance', fig: noKm == null ? null : fmt(noKm), none: 'Not counted',
        why: noKm == null ? 'The kpis answer carries no count of bookings with a distance.'
          : `The channel filed these bookings with no distance on them. The Distance tile's mean is over the `
            + `${fmt(k.trips_with_distance)} that carry one, never over all ${fmt(k.trips)}.`
            + (n(k.trips_without_vehicle) ? ` A further ${fmt(k.trips_without_vehicle)} name no plate, so they `
              + 'can appear on no per-car page.' : '') },
      unplaced ? { label: 'Outcome not mapped', fig: fmt(unplaced),
        why: `${unplaced === 1 ? 'This booking is' : 'These bookings are'} neither completed nor cancelled `
          + '— a status this product has not mapped to an outcome.' } : null,
    ], { name: '† What this screen does not know' });
  }
}

/* ── Money ──────────────────────────────────────────────────────────────── */
async function moneyScreen(deck, ctx) {
  /* THE REDESIGN, only under the token: 00 AT A GLANCE (the statement, then
     the four tiles with Trip value the hero) above the day-by-day line; the
     sections numbered; a swatch beside each channel's name (L1: identity sits
     beside the word, never in it); and † what the screen does not know. */
  skeleton(deck, 4);
  const [k, daily, settle, plats] = await Promise.all([
    q('/api/kpis').catch(() => null),
    q('/api/trips/daily').catch(() => []),
    q('/api/settlement/mix').catch(() => null),
    q('/api/platforms').catch(() => []),
  ]);
  if (!ctx.alive()) return;
  deck.innerHTML = '';
  if (!k) { failed(deck, new Error('The money view could not be fetched.')); return; }

  /* Today drops the last point to a fraction of a day's fares and the spark
     draws it as a cliff. Same separation as the Today screen. */
  const { complete: fullDays, today: partialDay } = splitToday(daily);
  const rev = fullDays.map((d) => n(d.revenue) || 0);
  const total = n(k.revenue) || 0;
  const priced = (daily || []).reduce((a, d) => a + (n(d.priced_trips) || 0), 0);

  /* Cash in a driver's hand and a fare charged to a room are money the fleet
     has EARNED and does not HOLD. That distinction is the reason this screen
     exists on a phone, so it is the headline rather than a tile. */
  const cls = settle?.classes || [];
  /* Cash a supervisor took is in the office already, so it is not owed. */
  const owed = (settle?.methods || []).filter((c) => ['cash_drivers', 'receivable'].includes(c.lands_in))
    .reduce((a, c) => a + (n(c.trips) || 0), 0);
  const routed = cls.reduce((a, c) => a + (n(c.trips) || 0), 0);

  /* TWO FIGURES, TWO QUESTIONS, AND ONE OF THEM HAD GONE STALE.
     ───────────────────────────────────────────────────────────────────────
     This said "`revenue` is the fares alone, which on this fleet is one
     channel in three and 7% of the bookings", and the lede below it told the
     reader that "Uber publishes no per-trip fare, so most of the work is in
     the second figure". Both were true when written. Uber's weekly PAYMENTS
     walk (src/sources/uber.js:563) now UPDATEs trip.price to the RIDER FARE,
     and measured on production 2026-09-08 that is 12,567 of August's 13,993
     bookings — 89.8%, not 7%. Telling an operator most of their work is
     missing from a figure that holds nine tenths of it is the kind of stale
     note that makes a correct number look broken.

     So `revenue` is TRIP VALUE — what riders paid — and `accounted` is money
     in, each channel counted once on the best report it files. August 2026:
     AED 744,136 against AED 585,058. */
  const inAll = n(k.accounted);
  const statement = lede(deck, {
    claim: owed && routed
      ? `${Math.round((owed / routed) * 100)}% of bookings were not paid to the platform or the bank`
      : `${money(inAll ?? total)} in`,
    sub: (owed && routed
      ? `${fmt(owed)} of ${fmt(routed)} bookings settled into a driver's hand, onto a room, or `
        + 'against salary. '
      : `Over ${fmt(k.trips)} bookings. `)
      /* TWO FIGURES, STATED SIDE BY SIDE, WITH NO ARITHMETIC BETWEEN THEM.
         A first draft of this said "${money(inAll)} of that is money in" and
         closed with "the gap is what the platforms keep". Both are false on a
         window that still holds unpriced bookings, which is every window that
         includes today: on 2026-09-08 money in was AED 7,170 against AED 2,874
         of trip value, so money in was the LARGER of the two and there was no
         gap to attribute. Each figure now states what it is and what it was
         measured over, and the sentence draws no relation it cannot prove. */
      + (inAll
        ? `Gross revenue is ${money(total)} — what riders paid, on the ${fmt(priced)} of `
          + `${fmt(k.trips)} bookings that carry a price. Net earnings is ${money(inAll)}, `
          + 'each channel counted once on the best report it files: '
          + [n(k.accounted_statements) ? `${money(n(k.accounted_statements))} on platform statements` : null,
            /* The open Uber week's part, which /api/kpis names apart from the
               statements (nameDerived); the desktop Overview names it since
               CAL-R4 and this list did not, so on any window touching the
               running week its parts fell short of the figure they explain
               (CAL-M1b review). */
            n(k.accounted_derived) ? `${money(n(k.accounted_derived))} worked out from the Uber week not `
              + 'filed yet, at the commission measured on the weeks before' : null,
            n(k.accounted_fares) ? `${money(n(k.accounted_fares))} ${inFaresWord(k)}` : null,
            n(k.accounted_payouts) ? `${money(n(k.accounted_payouts))} in payouts` : null,
          ].filter(Boolean).join(', ')
          + '.'
        : `${money(total)} is what the priced bookings came to.`),
    tone: routed && owed / routed >= 0.3 ? 'warn' : null,
  });

  const c = card('Gross revenue a day', (priced
    ? `${fmt(priced)} of ${fmt(k.trips)} bookings carry a price` : 'no booking carries a price')
    + (partialDay ? ' · today excluded, it is still filling' : ''));
  c.body.append(spark(rev, { h: 46, tone: 'var(--s3)' }));
  deck.append(c.card);

  const moneyTiles = stats(deck, [
    { label: 'Gross revenue', value: money(total),
      sub: priced ? `what riders paid on ${fmt(priced)} of ${fmt(k.trips)} bookings`
        : 'no booking carries a price', long: true },
    { label: 'Net earnings', value: money(inAll ?? total),
      sub: inAll ? 'each channel counted once, on its own report' : 'fares only' },
    { label: 'Per priced booking',
      value: total && priced ? money(total / priced, 'AED', 0) : '\u2014',
      sub: priced ? `${fmt(priced)} priced` : 'none priced',
      na: !priced ? 'none priced' : null },
    /* From the server, over the trips reporting BOTH a fare and a distance.
       This divided the priced fares by EVERY trip's distance — 65,367 over
       154,746 km — got 0.42, and then Math.round made it "AED 0". Two
       different populations and a rounding that destroys any rate below one. */
    { label: 'Per km', value: money(n(k.revenue_per_km), 'AED', 2),
      sub: n(k.priced_measured_trips)
        ? `over ${fmt(k.priced_measured_trips)} priced trips with a distance` : 'no priced distance',
      na: !n(k.priced_measured_trips) ? 'no priced distance' : null },
    /* Four, not five. The grid is two across, so an odd tile sits alone in a
       row of its own — and the one that was orphaned here was Bookings, which
       is the Today screen's headline and says nothing about money. */
  ], false, { hero: true });
  deck.insertBefore(secHead('00', 'At a glance', WINDOW_NOTE()), statement);
  deck.insertBefore(moneyTiles, c.card);

  if (cls.length) {
    const m = card('How fares settle', 'Every booking that records a settlement route');
    bars(m.body, cls.map((r) => ({ label: r.label || r.settlement_class, n: n(r.trips) })), { max: 6 });
    if (settle.unlabelled_trips) {
      const note = el('p', 'm-cap');
      note.style.cssText = 'margin:9px 0 0';
      note.textContent = `${fmt(settle.unlabelled_trips)} more record no route at all`
        + `${settle.unlabelled_platforms?.length ? ` (${settle.unlabelled_platforms.join(', ')})` : ''}`
        + ' — this card can say nothing about those.';
      m.body.append(note);
    }
    deck.append(m.card);
  }

  const pl = unwrap(plats).rows;
  if (pl.length) {
    deck.append(el('p', 'm-sec', 'By channel'));
    const byPlat = new Map();
    pl.forEach((p2) => {
      const cur = byPlat.get(p2.platform) || { trips: 0, fares: 0 };
      cur.trips += n(p2.window_bookings ?? p2.bookings ?? p2.trips) || 0;
      cur.fares += n(p2.fares) || 0;
      byPlat.set(p2.platform, cur);
    });
    const totalTrips = [...byPlat.values()].reduce((a, v) => a + v.trips, 0) || 1;
    const byChannel = [...byPlat.entries()].sort((a, b) => b[1].trips - a[1].trips);
    const chanRows = rows(deck, byChannel.map(([name, v]) => row({
      title: name === 'fms' ? 'FMS telematics' : name[0].toUpperCase() + name.slice(1),
      sub: `${Math.round((v.trips / totalTrips) * 100)}% of bookings`,
      value: v.fares ? money(v.fares) : fmt(v.trips),
      note: v.fares ? 'fares' : 'bookings',
    })));
    /* The channel's identity BESIDE its name (SPEC L1, L5.6), from the one
       swatch the desktop draws — never the name in the channel's colour. */
    byChannel.forEach(([name], i) => chanRows.children[i]?.querySelector('.k b')
      ?.insertAdjacentHTML('afterbegin', swatch(name)));
  }

  /* † WHAT THIS SCREEN DOES NOT KNOW (the redesign only), each with the
     reason the screen or the desktop already gives: the bookings Trip value
     is not over (the desktop #overview's sentence, word for word — see the
     Today screen), the day-by-day line Money in cannot have (the desktop's
     "Money in, day by day" cell, word for word), and the bookings no
     settlement route describes (this screen's own caption, as a figure). */
  const noPrice = n(k.trips) != null ? n(k.trips) - priced : null;
  absenceBand(deck, [
    { label: 'Bookings not yet priced', fig: noPrice == null ? null : fmt(noPrice), hl: true, none: 'Not counted',
      why: noPrice == null ? 'The kpis answer carries no booking count for this window.'
        : `${fmt(priced)} of ${fmt(k.trips)} bookings carry a price, and Gross Revenue is over those alone. `
          + `${UBER_FARE_WHY}, so the newest Uber bookings are priced only after it; a booking cancelled `
          + 'without a fee has no price to carry.' },
    { label: 'Net earnings, day by day', fig: null, none: 'No series',
      why: n(k.accounted_statements)
        ? `${money(n(k.accounted_statements))} of the ${money(n(k.accounted))} is payout statements, which a platform `
          + 'files a week at a time, so Net earnings has no day-by-day figure. Gross revenue is the daily money line: '
          + 'what riders paid, booking by booking.'
        : 'Net earnings has no day-by-day series on this page; Gross revenue, what riders paid per booking, is the daily money line.' },
    settle?.unlabelled_trips ? { label: 'Bookings with no settlement route', fig: fmt(settle.unlabelled_trips),
      why: `They record no route at all${settle.unlabelled_platforms?.length
        ? ` (${settle.unlabelled_platforms.join(', ')})` : ''}, so How fares settle can say nothing about them.` }
      : null,
  ], { name: '† What this screen does not know' });
}

/* ── People ─────────────────────────────────────────────────────────────── */
async function people(deck, ctx) {
  const bar = el('div');
  bar.style.cssText = 'display:flex;flex-direction:column;gap:10px';
  deck.append(bar);
  const list = el('div');
  deck.append(list);
  skeleton(list, 5);

  const board = unwrap(await q('/api/drivers/leaderboard').catch(() => []));
  if (!ctx.alive()) return;
  list.innerHTML = '';
  if (!board.rows.length) {
    empty(list, 'Nobody drove in this window', WIDEN());
    return;
  }
  /* The redesign's section head over the list — the search and the sort
     above it are its controls, not a section — naming how many people the
     window holds, which the old screen said only at the foot of a cut list. */
  deck.insertBefore(secHead(null, 'People who drove',
    `${fmt(board.total)} ${board.total === 1 ? 'person' : 'people'} · ${WINDOW_NOTE()}`), list);

  /* No folding here. /api/drivers/leaderboard already answers per PERSON —
     `platforms` and `accounts` are how many channel identities that person
     holds — so folding again on this side would only be a second, worse copy
     of a rule the server already applies. */
  /* Money, not `revenue`.
     ───────────────────────────────────────────────────────────────────────
     `revenue` is sum(trip.price), and Uber's trip export carries no fare
     column at all — so this tab printed an em-dash for 72 of 100 people at a
     month and 81 of 100 at a year, then sorted every one of those dashes to
     zero. Everybody driving Uber filed below anybody with a single priced
     hotel booking; Nauman Hassan, 40,596 km, ranked on nothing.

     None of that was unmeasured. The same response now carries `money` —
     driver_day's resolution, the statement's net where a channel filed one and
     its fares where it did not — and it is present for all 72. `revenue`
     stays as the fallback so a row that somehow has only the trip-side figure
     still shows it, and a row with neither is a dash WITH a reason, which is
     the only honest dash on this column. */
  const moneyOf = (d) => (d.money != null ? n(d.money)
    : (d.revenue != null ? n(d.revenue) : null));
  const KEY = { trips: (d) => n(d.trips) || 0, km: (d) => n(d.km) || 0, money: moneyOf };
  /* Which record the figure came out of, said on the row rather than left for
     the reader to assume it is fares. money_period_days is the coarsest period
     behind the total — most of it is a weekly statement divided across its
     days — and a page that prints the money without it states a week's figure
     over a day. */
  const moneySub = (d) => {
    if (d.money == null) {
      return d.revenue != null ? 'fares on the bookings themselves'
        : 'no fare on any booking and no statement covers this window';
    }
    const src = { statement: 'from the platform statements',
      fares: 'from the fares on the bookings (Uber\u2019s less its fee)',
      mixed: 'statements and fares' }[d.money_source] || 'from the daily ledger';
    return src + (d.money_period_days > 1
      ? `, weekly figures split across days` : '');
  };
  let sort = 'trips', term = '';
  const draw = () => {
    list.innerHTML = '';
    const shown = board.rows
      .filter((d) => !term || String(d.driver_name || d.person || '')
        .toLowerCase().includes(term.toLowerCase()))
      /* Absences last in this descending sort, not first and not as zero — the
         same rule the desktop tables follow in ui.js. */
      .sort((a, b) => (KEY[sort](b) ?? -1) - (KEY[sort](a) ?? -1));
    if (!shown.length) { empty(list, 'Nobody matches that', 'Try part of a name.'); return; }
    rows(list, shown.map((d) => row({
      title: d.driver_name || d.person || d.driver_ext_id,
      name: d.driver_name || d.person || '?',
      photo: d.picture_url || null,
      sub: `${(d.platforms || []).join(', ') || 'no channel'} \u00b7 ${fmt(d.km)} km`
        + (d.accounts > 1 ? ` \u00b7 ${d.accounts} accounts` : '')
        + (sort === 'money' ? ` \u00b7 ${moneySub(d)}` : ''),
      value: sort === 'money'
        ? (moneyOf(d) == null ? '\u2014' : money(moneyOf(d)))
        : fmt(KEY[sort](d)),
      note: { trips: 'bookings', km: 'km', money: 'net earnings' }[sort],
      to: href('driver', d.driver_ext_id),
    })));
    if (!term) cut(list, board, 'people who drove');
  };
  search(bar, 'Search people', (v) => { term = v; draw(); });
  seg(bar, [{ id: 'trips', label: 'Bookings' }, { id: 'km', label: 'Distance' },
    { id: 'money', label: 'Net earnings' }], sort, (id) => { sort = id; draw(); });
  draw();
}

/* ── Fleet ──────────────────────────────────────────────────────────────── */
async function fleet(deck, ctx) {
  /* THE CARS THAT ARE NOT WORKING, FIRST (offroad.js; docs/GARAGE-PLAN.md).
     The morning's question is asked at the cars, so its answer heads this
     tab, in the page's own sentence. It is filled in when it arrives and
     never holds the list below; where it cannot be read, the link is still
     the way to the page. A link of its own and not a row: every row on this
     tab is a car. */
  const bar = el('div');
  bar.style.cssText = 'display:flex;flex-direction:column;gap:10px';
  deck.append(bar);
  const road = el('a', 'g-road', '<b>Off the road</b><span>every car that is not working, and why</span><i aria-hidden="true">\u203a</i>');
  road.href = href('off-road');
  bar.append(road);
  const roadSays = road.querySelector('span');
  Promise.all([import('../offroad.js'), api('/api/garage/off-road', { cache: 'no-store' })])
    .then(([m, d]) => { const said = m.offRoadLine(d?.totals); if (said && ctx.alive()) roadSays.textContent = said; }).catch(() => { /* the words stay as they are */ });
  const list = el('div');
  deck.append(list);
  skeleton(list, 5);

  /* THE CARS THAT DID NOT WORK, TOO (FIXLIST V9, 2026-10-14).
     ────────────────────────────────────────────────────────────────�
     This tab read /api/vehicles alone, which lists a plate only when it took a
     booking in the window — so a car laid up for a month was not on the phone
     at all (32 of the 139 cars over 30 days, measured on production on
     2026-10-14). They are listed under their own head from
     /api/vehicles/directory, the cars
     only (a VIN: CABMAN's tracker-only plates are not cars), longest without
     a booking first, each with what its tracker says and the area it was last
     in. A directory that cannot be fetched says so; it never reads as "every
     car worked". */
  const [carsRaw, live, dirRaw] = await Promise.all([
    q('/api/vehicles').catch(() => []),
    api('/api/live').catch(() => []),
    q('/api/vehicles/directory').catch(() => null),
  ]);
  if (!ctx.alive()) return;
  const cars = unwrap(carsRaw);
  const fleetCars = dirRaw ? unwrap(dirRaw).rows.filter((r) => r.vin) : null;
  const idle = fleetCars ? fleetCars.filter((r) => !(n(r.trips) > 0)) : null;
  list.innerHTML = '';
  const idleHost = el('div', 'fleet-idle');
  deck.append(idleHost);
  if (!cars.rows.length && !idle?.length) {
    empty(list, 'No vehicle worked in this window', WIDEN());
    return;
  }
  /* The redesign's section head over the list, as on People: how many cars
     the window holds, which the old screen said only in its cut line. Each
     row's live state is the /api/live answer, in Fleet right now's own words
     (live_model.js): an Uber status in the feed is not a tracker reporting. */
  deck.insertBefore(secHead(null, 'Vehicles that worked',
    `${fmt(cars.total)} ${cars.total === 1 ? 'vehicle' : 'vehicles'} · ${WINDOW_NOTE()}`), list);

  const pos = new Map(carsOf(live).map((c) => [c.plate, c]));
  let sort = 'trips', term = '';
  const draw = () => {
    list.innerHTML = '';
    drawIdle();
    if (!cars.rows.length) { empty(list, 'No vehicle worked in this window', WIDEN()); return; }
    const key = (c) => (sort === 'trips' ? (c.trips ?? c.bookings) : c[sort]);
    const shown = cars.rows
      .filter((c) => !term || String(c.plate).toLowerCase().includes(term.toLowerCase()))
      .sort((a, b) => (n(key(b)) || 0) - (n(key(a)) || 0));
    if (!shown.length) { empty(list, 'No plate matches that', 'Try part of a plate.'); return; }
    rows(list, shown.map((c) => {
      const p = pos.get(c.plate);
      const where = !p ? 'in no feed' : p.state === 'trip' ? 'passenger on board' : p.moving ? `moving ${Math.round(p.speed)} km/h`
        : p.state === 'standing' ? 'standing' : p.state === 'none' ? 'no tracker' : `last seen ${ageText(p.age) || 'long'} ago`;
      return row({
        title: c.plate,
        sub: `${where}${c.current_driver ? ` \u00b7 ${c.current_driver}` : ''}`,
        value: sort === 'revenue' ? money(n(c.revenue)) : fmt(n(key(c))),
        note: { trips: 'bookings', km: 'km', revenue: 'fares' }[sort],
        to: href('vehicle', c.plate),
      });
    }));
    if (!term) cut(list, cars, 'vehicles');
  };
  /* Longest without a booking first; a car that never took one heads the list. */
  const since = (r) => (r.last_trip_ever ? Date.parse(r.last_trip_ever) : -Infinity);
  const drawIdle = () => {
    idleHost.innerHTML = '';
    if (!fleetCars) {
      idleHost.append(el('p', 'm-cap', 'The cars that took no booking could not be fetched, so this tab lists only the ones that did.'));
      return;
    }
    const shown = idle
      .filter((c) => !term || String(c.plate).toLowerCase().includes(term.toLowerCase()))
      .sort((a, b) => since(a) - since(b));
    const title = 'Cars that took no booking';
    const note = `${fmt(idle.length)} of ${fmt(fleetCars.length)} cars \u00b7 ${WINDOW_NOTE()}`;
    let host = idleHost;
    idleHost.append(secHead(null, title, note));
    if (!idle.length) { host.append(el('p', 'm-cap', 'Every car took a booking in this window.')); return; }
    if (!shown.length) { host.append(el('p', 'm-cap', 'No plate matches that.')); return; }
    rows(host, shown.map((c) => {
      const p = pos.get(c.plate);
      const tracker = !c.last_fix ? 'no tracker' : c.stale ? 'tracker quiet' : (c.status || 'tracked');
      const area = p?.position?.place?.area;
      const moved = n(c.days_moved) > 0 ? `moved on ${fmt(c.days_moved)} ${c.days_moved === 1 ? 'day' : 'days'}` : null;
      const days = c.last_trip_ever ? Math.max(0, Math.floor((Date.now() - Date.parse(c.last_trip_ever)) / 864e5)) : null;
      return row({
        title: c.plate,
        sub: [tracker, area, moved].filter(Boolean).join(' \u00b7 '),
        value: days == null ? '\u2014' : fmt(days),
        note: days == null ? 'never booked' : `days since ${dayStr(c.last_trip_ever)}`,
        to: href('vehicle', c.plate),
      });
    }));
  };
  search(bar, 'Search plates', (v) => { term = v; draw(); });
  seg(bar, [{ id: 'trips', label: 'Bookings' }, { id: 'km', label: 'Distance' },
    { id: 'revenue', label: 'Fares' }], sort, (id) => { sort = id; draw(); });
  draw();
}

/* ── Fleet right now ────────────────────────────────────────────────────
   The desktop page's own counts and words (live_model.js), so the two cannot
   disagree about a car: the old screen's "Moving" counted a speed four days
   old, and "Reporting" counted 136 cars of which 57 had reported. The map and
   one car's day are the desktop's module, at #live/map and #live/day. */
async function live(deck, ctx) {
  if (ctx.param === 'map' || ctx.param === 'day') { await rightNowMap(deck, ctx); return; }
  skeleton(deck, 4);
  const feed = await api('/api/live').catch(() => null);
  if (!ctx.alive()) return;
  deck.innerHTML = '';
  if (!feed) { failed(deck, new Error('The live feed could not be fetched.')); return; }
  if (!feed.length) { empty(deck, 'No car is reporting', 'No feed reports any car right now.'); return; }

  const cars = carsOf(feed), k = countsOf(cars);
  const checked = feed.map((v) => v.polled_at).filter(Boolean).sort().pop();
  const why = untracked(k); const told = (t) => (why && t.value != null ? { label: t.label, na: why } : t);
  atGlance(deck, [
    { label: 'Reporting now', value: `${fmt(k.reporting)} of ${fmt(k.cars)}`, sub: `the tracker reported in the last ${FRESH_MIN} minutes` },
    k.seats ? { label: 'Passenger on board', value: `${fmt(k.passenger)} of ${fmt(k.seats)}`, sub: 'cars whose seat sensor reported' }
      : { label: 'Passenger on board', na: 'no car with a seat sensor reported in the last 30 minutes' },
    { label: 'Moving now', value: fmt(k.moving), sub: 'above 3 km/h' },
    { label: 'Stale position', value: fmt(k.stale), sub: '30 minutes to 24 hours old', tone: k.stale ? 'warn' : 'good' },
    { label: 'Tracker silent over 24 h', value: fmt(k.silent), sub: k.longest ? `the longest ${ageText(k.longest.age)}` : 'none', tone: k.silent ? 'warn' : 'good' },
  ].map(told), { note: checked ? `last checked ${timeStr(checked)} Dubai` : 'no reading carries a time' });
  for (const f of feedsDown(cars)) {
    const bar = el('div', 'm-stale', esc(`${sourceLabel(f.source)}: no position from any of its ${countOf(f.n, 'car')} for ${ageText(f.age)}. ${downWhy(f)}`));
    bar.setAttribute('role', 'status'); deck.append(bar);
  }
  rows(deck, [
    row({ title: 'The map', sub: `${fmt(k.onMap)} of ${fmt(k.cars)} cars have a position`, to: href('live', 'map') }),
    row({ title: 'One car\u2019s day', sub: 'where it went, with a passenger or empty', to: href('live', 'day') }),
  ]);

  deck.append(el('p', 'm-sec', 'Every car'));
  const list = [...cars].sort(byState);
  const vehRows = rows(deck, list.map((c) => row({
    title: c.plate,
    /* How old the position is, on every row: a place without its age reads as
       where the car is. Uber's word stands beside the tracker's, never over it. */
    sub: [c.position ? `position ${ageText(c.position.age) || 'of unknown age'}${c.position.age == null ? '' : ' old'}` : noPlaceWhy(c).toLowerCase(), c.position?.place?.area,
      c.uberFresh && c.uberWord ? `Uber: ${c.uberWord.toLowerCase()}` : null, c.source ? sourceLabel(c.source) : 'Uber'].filter(Boolean).join(' \u00b7 ').replace(/^./, (x) => x.toUpperCase()),
    value: c.moving ? fmt(Math.round(c.speed)) : c.state === 'silent' || c.state === 'stale' ? (ageText(c.age) || '\u2014') : c.state === 'none' ? '\u2014' : fmt(Math.round(c.speed || 0)),
    note: { trip: 'km/h, passenger', moving: 'km/h', standing: 'km/h, standing', stale: 'since it reported', silent: 'silent', none: 'no tracker' }[c.state],
    tone: c.state === 'silent' ? 'warn' : null,
    to: href('vehicle', c.plate),
  })));
  /* Which feed saw each car, as SPEC §4's row marker: a 3px rule in the
     channel's identity in the gutter, never a tinted row and never the plate
     in a colour. The feed's name stays in the sub-line. */
  list.forEach((c, i) => rowMark(vehRows.children[i], c.source || 'uber'));
}

/* ── Safety and unauthorized ────────────────────────────────────────────── */
async function safety(deck, ctx) {
  skeleton(deck, 3);
  /* The whole fleet, whatever platform chip is on: an alert comes from the box
     in the car (safety.js asks the same way). */
  const own = { fleet: state.fleet };
  const lost = {};
  const read = (what, call, none) => call.catch((e) => { lost[what] = e; return none; });
  const [sum, byVeh, byDrv, fleet, weekly] = await Promise.all([
    read('sum', qAll('/api/alerts/summary', own), []), read('veh', qAll('/api/alerts/by-vehicle', own), { rows: [] }),
    read('drv', qAll('/api/alerts/by-driver', own), { rows: [], totals: {} }), read('rate', qAll('/api/kpis', own), {}),
    read('weeks', api(`/api/alerts/weekly?weeks=12${state.fleet ? `&fleet=${encodeURIComponent(state.fleet)}` : ''}`), {}),
  ]);
  if (!ctx.alive()) return;
  deck.innerHTML = '';
  /* A SUMMARY THAT DID NOT LOAD IS NOT A WINDOW WITH NO EVENTS. */
  if (lost.sum) { failed(deck, new Error('The driving alerts could not be fetched.')); return; }
  const S = safetyOf({ byType: sum || [], byVeh, byDrv, fleet, limits: weekly.limits });
  if (!S.drivingN && !S.faultN) { empty(deck, 'No driving alert in this window', 'Nothing to review.'); return; }
  const w = S.worst;
  const statement = lede(deck, { claim: S.rate != null ? `${fmt(S.rate, 1)} driving alerts per 100 km` : `${fmt(S.drivingN)} driving alerts`,
    sub: S.rate != null ? `${fmt(S.drivingN)} alerts across the fleet${S.median != null ? `; the median rated driver is at ${fmt(S.median, 1)}` : ''}.${S.top ? ` ${typeMakes(S.top.type).replace(/^./, (c) => c.toUpperCase())} ${Math.round(S.topShare)}% of them.` : ''}`
      : `No rate: ${S.rateWhy || (lost.rate ? 'the fleet\u2019s km could not be fetched' : 'the alert feed covered no day in these dates')}.` });
  /* The statement IS the glance here (ruling 7: its figure is not repeated
     as a tile), so 00 heads it directly. */
  deck.insertBefore(secHead('00', 'At a glance', windowLabel() + (state.fleet ? ` \u00b7 ${state.fleet}` : '')), statement);

  deck.append(el('p', 'm-sec', `Coach these drivers: above ${fmt(S.coachAt)} per 100 km`));
  if (lost.drv) deck.append(el('p', 'm-cap', 'The alerts by driver could not be fetched.'));
  else if (!S.coach.length) deck.append(el('p', 'm-cap', S.rated.length ? `No rated driver is above it.${w ? ` The highest is ${esc(w.driver_name)}, ${fmt(w.rate, 1)}.` : ''}` : `No driver has ${fmt(S.floor)} booked km to rate.`));
  else rows(deck, S.coach.map((r) => row({ title: r.driver_name, name: r.driver_name, sub: [`${fmt(r.n)} alerts over ${fmt(r.km)} km`, S.rate ? timesFleet(r.rate, S.rate) : null].filter(Boolean).join(' \u00b7 '),
    value: fmt(r.rate, 1), note: 'per 100 km', to: r.driver_ext_id ? href('driver', r.driver_ext_id, 'quality') : null })));
  if (weekly.limits) deck.append(el('p', 'm-cap', `Under ${fmt(S.floor)} booked km gets no rate.${weekly.limits.starting ? ' Both limits are starting values nobody has confirmed yet.' : ''}`));

  const c = card('Alerts by type', null);
  bars(c.body, S.driving.map((r) => ({ label: r.type, n: r.n })), { max: 8 });
  if (S.faultN) c.body.append(el('p', 'm-cap', `${countOf(S.faultN, 'tracker fault')} on top: the box losing power, not driving.`));
  deck.append(c.card);
  const vRows = S.vRows.map((r) => ({ ...r, n: n(r.driving_alerts ?? r.alerts) || 0 })).filter((r) => r.n).sort((a, b) => b.n - a.n);
  if (vRows.length) {
    deck.append(el('p', 'm-sec', 'By car'));
    rows(deck, vRows.map((r) => row({
      title: r.plate,
      sub: [r.sharp_turn && countOf(r.sharp_turn, 'sharp turn'), r.harsh_brake && `${fmt(r.harsh_brake)} harsh braking`, r.harsh_accel && `${fmt(r.harsh_accel)} harsh acceleration`,
        r.overspeed && `${fmt(r.overspeed)} speeding`].filter(Boolean).join(' \u00b7 ') || 'alerts recorded',
      value: fmt(r.n), note: 'driving alerts', to: href('vehicle', r.plate),
    })));
    if (byVeh.truncated) deck.append(el('p', 'm-cap', `The ${fmt(vRows.length)} cars with the most, of ${fmt(S.cars)}.`));
  }
  if (S.nobodyN) deck.append(el('p', 'm-cap', `${countOf(S.nobodyN, 'alert')} fell on a day nobody is on record with the car, so ${S.nobodyN === 1 ? 'it is' : 'they are'} given to no one.`));
}

async function unauthorized(deck, ctx) {
  skeleton(deck, 3);
  const [sum, listRaw] = await Promise.all([
    q('/api/unauthorized/summary').catch(() => null),
    /* Each ride once, as the figure above the list counts it. */
    q('/api/unauthorized/list', { once: 1 }).catch(() => []),
  ]);
  if (!ctx.alive()) return;
  deck.innerHTML = '';
  if (!sum) { failed(deck, new Error('The unauthorized trips could not be fetched.')); return; }
  /* THE REDESIGN, only under the token: 00 heads the statement; the tiles
     stay the verdict breakdown with no hero (ruling 7 — the statement's
     figure is the headline and is not made a second one); the coverage note,
     which qualifies the statement, moves directly under it; every row carries
     the mark of the provider that saw it; and the list says it was cut. */
  const v = Object.fromEntries((sum.byVerdict || []).map((r) => [r.verdict, r]));
  /* No journey recorded is missing evidence. "0 unauthorized trips" in the
     green of a good result stood here over a period no sensor had watched
     (review, 2026-12-25); the desktop page's words are used. */
  const examined = (sum.byVerdict || []).reduce((a, r) => a + (+r.n || 0), 0);
  const statement = lede(deck, !examined ? { claim: 'No seat sensor recorded a journey in this period',
    sub: 'This is missing evidence. It does not mean that every journey was booked.', tone: null } : {
    claim: `${countOf(v.unauthorized?.n || 0, 'unauthorized trip')}`,
    sub: 'The seat was occupied, the car moved, and no platform has a booking.',
    tone: (v.unauthorized?.n || 0) > 0 ? 'bad' : 'good',
  });
  stats(deck, ['unauthorized', 'partial', 'authorized', 'sensor_suspect'].map((key) => v[key] && ({
    label: verdictLabel(key),
    value: fmt(v[key].n),
    sub: `${fmt(v[key].km)} km`,
    tone: key === 'unauthorized' ? 'bad' : key === 'authorized' ? 'good' : null,
  })).filter(Boolean));
  /* Each provider's own count beside the combined one, and the rule that
     relates them: the figures above count a ride once across CABMAN DT, FMS's
     live seat count and FMS's journeys, and the providers' own counts can add
     up to more. A provider with nothing reads "no evidence", never 0. */
  if (examined && sum.by_source) {
    const per = ['cabman', 'fms_live', 'fms_trip'].map((k) => {
      const e = sum.by_source[k] || {};
      return `${e.label || k} ${e.unauthorized == null ? 'nothing recorded' : fmt(e.unauthorized)}`;
    }).join(' · ');
    deck.append(el('p', 'm-cap', `By sensor: ${per}. A ride two sensors saw is counted once in the figures above.`));
  }
  /* The window asked for is not the window answered: only the days a
     seat-sensor provider watched can be judged. Saying "21 trips in 30 days"
     over three days of evidence would be the most misleading sentence on the
     phone. Three sources reach back three different distances, so the
     sentence names each provider's days. */
  const cov = sum.coverage;
  if (examined && cov && cov.complete === false) {
    const c2 = el('div', 'm-stale');
    const per = cov.by_source
      ? ` (${['cabman', 'fms_live', 'fms_trip'].map((k) => `${cov.by_source[k]?.label || k} `
        + `${cov.by_source[k]?.days_with_data || 0}`).join(', ')})` : '';
    c2.textContent = `A seat sensor watched only ${cov.days_with_data} of the ${cov.days_in_window} days in this `
      + `period${per}. The count is over those days.`;
    deck.append(c2);
    /* Directly under the claim it qualifies: read after the tiles, "21
       trips" had already been read as 21 in thirty days. */
    deck.insertBefore(c2, statement.nextSibling);
  }
  deck.insertBefore(secHead('00', 'At a glance', WINDOW_NOTE()), statement);
  const items = unwrap(listRaw).rows;
  if (items.length) {
    deck.append(el('p', 'm-sec', 'The latest unauthorized trips'));
    const segRows = rows(deck, items.slice(0, 40).map((r) => row({
      title: r.plate || '—',
      /* custodyText, not r.driver_name — a field /api/segments has never
         returned, so every row said "no driver" including the ones naming two
         people. See its definition in ../ui.js for what the words mean. */
      /* With its provider: a ride two providers saw is two rows here. */
      sub: `${custodyText(r)}${r.started_at ? ` · ${dayStr(r.started_at)}` : ''} · ${seenBy(r).text}`,
      value: r.distance_km != null ? `${n(r.distance_km)}` : '',
      note: r.distance_km != null ? 'km' : '',
      to: href('vehicle', r.plate),
    })));
    /* The provider's mark: CABMAN DT, or FMS (its live seat count and its
       journeys are both FMS's). The provider's own words stay in the row. */
    items.slice(0, 40).forEach((r, i) => rowMark(segRows.children[i],
      /^fms/.test(String(r.source || '')) ? 'fms' : r.source));
    /* THE LIST WAS CUT AND DID NOT SAY SO. The screen draws forty rows of
       what /api/unauthorized/list returns — newest first, and that route
       stops at 300 (api/server.js) — under a heading reading "Every one of
       them". cut() says which forty, of how many. */
    cut(deck, { rows: items.slice(0, 40), total: items.length, truncated: items.length > 40 },
      items.length >= 300 ? 'journeys (this list stops at 300)' : 'journeys', 'most recent');
  }
}

/* ── Sources ────────────────────────────────────────────────────────────── */
/* ONE READING OF THE RUNS, THE DESKTOP'S (2026-12-25). This screen judged each
   collector by the status of its own latest run and printed it: "3 of 8
   collectors need attention", "uber_fleet · ecosine", "partial", and OK for a
   feed whose newest position was a fortnight old. source_health.js says what
   state a SOURCE is in, from its runs and from the age of its data; here it is
   one row each, the worst first. Loaded with the screen, not with the app: it
   is this screen's alone. */
async function sources(deck, ctx) {
  skeleton(deck, 3);
  const [st, cov, health] = await Promise.all([api('/api/status').catch(() => null),
    api('/api/coverage').catch(() => null), import('../source_health.js')]);
  if (!ctx.alive()) return;
  deck.innerHTML = '';
  if (!Array.isArray(st)) { failed(deck, new Error('The state of the collection could not be read.')); return; }
  const states = health.sourceStates(st, cov);
  const n = (s) => states.filter((x) => x.state === s).length;
  const down = n('down'), part = n('part');
  const statement = lede(deck, {
    claim: !states.length ? 'No source has been read yet'
      : down ? `${down} of ${states.length} sources ${down === 1 ? 'is' : 'are'} down`
        : part ? `No source is down; ${part} partly collected` : `All ${states.length} sources are collected`,
    sub: down ? `A source that is down stops the figures where they were.${part ? ` ${part} more ${part === 1 ? 'is' : 'are'} partly collected.` : ''}`
      : part ? 'Partly collected: some of the dates asked for were refused.' : 'Every source finished its last run, and its data is new.',
    tone: down ? 'critical' : part ? 'warn' : 'good',
  });
  deck.insertBefore(secHead('00', 'At a glance', 'runs, and the age of the data'), statement);
  if (!states.length) return;
  deck.append(secHead(null, 'Every source', `${fmt(states.length)} · the worst first`));
  /* An error nothing here has a phrase for is printed whole: the reason a
     source stopped is the one thing this screen exists to say. */
  const said = (i) => `${i.text.endsWith('…') && i.raw ? i.raw : i.text}${i.fleets.length ? ` (${i.fleets.map(sourceLabel).join(', ')})` : ''}`;
  const srcRows = rows(deck, states.map((s) => row({
    title: s.label,
    sub: s.issues.length ? s.issues.map(said).join('. ')
      : s.state === 'hand' ? `written by hand; covers up to ${s.covers ? dayStr(s.covers) : 'a day not recorded'}`
        : s.lastData ? `${s.dataIs === 'last run that stored something' ? 'last stored something' : `newest ${s.dataIs}`} ${dtStr(s.lastData)}` : 'nothing has arrived yet',
    value: health.STATE_WORD[s.state],
    note: s.lastTry ? `last run ${timeStr(s.lastTry)}` : null,
    tone: { down: 'critical', part: 'warn', ok: 'good' }[s.state],
  })));
  states.forEach((s, i) => { rowMark(srcRows.children[i], s.source); srcRows.children[i].classList.add('wrapsub'); });
}

/* ── Every trip ─────────────────────────────────────────────────────────── */
/* The record, on the device it gets asked about from.
   ─────────────────────────────────────────────────────────────────────────
   "What happened on that job" is a question asked standing next to the car,
   not at a desk. The desktop's nine-column table does not survive a 390px
   screen, so this is the same list as a stack of cards: who, which car, when,
   and the two ends of the journey — with the same search, because a plate and
   a name are the two things somebody has in their head at that moment.

   The channel is on every card for the same reason it is on every desktop
   row: a mixed list with the channel in a filter somewhere above reads as one
   channel's. */
const AREA = (a) => { const s = String(a || ''); return (s.split(' - ')[1] || s).trim(); };

async function tripsScreen(deck, ctx) {
  /* THE REDESIGN, only under the token: the search and the kind stay first
     as the list's controls; 00 heads the count; each booking carries its
     channel's row mark (its name stays in the row, L5.6); and the pager
     brings the reader back to the top of the list it just replaced — the old
     one scrolled the WINDOW, which on the phone does not scroll (the deck
     does), so "Older ›" left the reader at the foot of forty new rows. */
  const host = el('div');
  let term = '', kind = 'bookings', offset = 0;

  search(deck, 'Plate, driver or place', (v) => { term = v; offset = 0; draw(); });
  seg(deck, [{ id: 'bookings', label: 'Bookings' }, { id: 'telematics', label: 'Journeys' },
    { id: 'all', label: 'Both' }], kind, (v) => { kind = v; offset = 0; draw(); });
  deck.append(host);

  async function draw() {
    skeleton(host, 4);
    let d;
    try {
      d = await q('/api/trips/list', { limit: 40, offset, q: term, kind: kind === 'bookings' ? '' : kind });
    } catch (e) { if (ctx.alive()) { host.innerHTML = ''; failed(host, e); } return; }
    if (!ctx.alive()) return;
    host.innerHTML = '';
    host.append(secHead('00', 'At a glance', WINDOW_NOTE()));

    lede(host, {
      claim: `${fmt(d.total)} ${kind === 'telematics' ? 'tracker journeys' : kind === 'all' ? 'bookings and tracker journeys' : 'bookings'}`
        + (term ? ` matching “${term}”` : ''),
      /* The total of the search, as on the desktop's last row: "how much did
         this car take" is asked standing next to the car. */
      sub: kind === 'telematics' ? 'What the trackers saw: cars moving, not bookings.'
        : d.total && d.completed != null ? `${fmt(d.completed)} became trips${d.revenue != null ? `; ${T.GROSS_REVENUE} ${money(d.revenue)}` : ''}. Newest first.`
          : 'Newest first.',
    });
    if (!d.rows.length) {
      empty(host, term ? 'Nothing matches that' : 'No booking in these dates',
        term ? 'Try a plate, part of a name, or a community.' : '');
      return;
    }
    /* Two columns, and what goes in each is decided by what a phone can fit.
       The left is who and where — the half that identifies the job and the
       half that is long. The right is when and on whose behalf, both short.
       Putting the route in the right column, beside a channel name, gave
       every card an ellipsis three words in. */
    const tripRows = rows(host, d.rows.map((r) => row({
      title: r.driver_name || r.driver_ext_id || 'Unnamed driver',
      /* How it ended, first and in words: "cancelled" alone did not say by
         whom, and an offer a Bolt driver did not take is not a cancellation. */
      sub: (r.outcome === 'not_completed' ? `${outcomeWord(r.status, r.outcome)} · ` : '')
        + (r.has_fare ? `${money(r.price, r.currency || 'AED')} · ` : '')
        + `${r.plate || 'no vehicle'} · ${AREA(r.pickup_addr) || '—'} → ${AREA(r.dropoff_addr) || '—'}`,
      /* Was a local `clock` helper: ui.js's options object copied a fifth
         time with 'Asia/Dubai' written out by hand. It was CORRECT — the one
         phone clock that already said Dubai — but a literal is not reachable
         from the constant that decides it, and timeStr is the same formatter
         (2-digit, h23, timeZone: TZ) the other three now go through. */
      value: timeStr(r.requested_at),
      note: `${dayStr(r.requested_at)} · ${sourceLabel(r.platform)}`,
      tone: r.outcome === 'not_completed' ? 'critical' : null,
      to: r.plate ? href('vehicle', r.plate) : (r.driver_ext_id ? href('driver', r.driver_ext_id) : null),
    })));
    d.rows.forEach((r, i) => rowMark(tripRows.children[i], r.platform));

    /* Rows, not page numbers: what a reader wants to know is how much of the
       window is behind them, not which page they are on. */
    const nav = el('div', 'm-seg');
    const mk = (label, on, go) => {
      const b = el('button', null, label);
      b.type = 'button'; b.disabled = !on;
      b.onclick = () => {
        offset = go; draw();
        deck.scrollTo({ top: 0 });
      };
      nav.append(b);
    };
    mk('‹ Newer', offset > 0, Math.max(0, offset - 40));
    mk('Older ›', d.truncated, offset + 40);
    host.append(nav);
    host.append(el('p', 'm-cap',
      `${fmt(d.offset + 1)}–${fmt(d.offset + d.shown)} of ${fmt(d.total)}`));
    /* Counted over the rows on this screen. It took the window's count of
       fares from the page's count of rows, two different sets, and gave "the
       channel publishes none" as the reason, which is not true of any channel:
       Uber sends its fares hours after the trip. */
    const waiting = d.rows.filter((r) => !r.has_fare && r.outcome === 'completed' && r.platform === 'uber').length;
    if (waiting) host.append(el('p', 'm-cap', `${fmt(waiting)} of these ${waiting === 1 ? 'trips waits' : 'trips wait'} for a fare: Uber sends it hours after the trip.`));
  }
  await draw();
}

/* ── More ───────────────────────────────────────────────────────────────── */
async function more(deck) {
  deck.append(el('p', 'm-sec', 'Analyse'));
  rows(deck, [
    row({ title: 'Where cars wait', sub: 'and which cars to move', value: '›', to: href('optimise') }),
    row({ title: 'Hotel and corporate accounts', sub: 'what they earn and still owe', value: '›', to: href('corporate') }),
    /* Under Analyse and not under "On the desktop", which is where a view with
       no phone screen goes. It has one now. */
    row({ title: 'Settlements received', sub: 'every transfer a platform made', value: '›', to: href('payouts') }),
    row({ title: 'Automated findings', sub: 'patterns the data confirms', value: '›', to: href('analyst') }),
    /* Low performers (2026-10-19), under the redesign only: the old skin's
       phone draws what it drew before, byte for byte, until the operator
       flips the default (test/phone_classic.test.mjs) — its readers reach the
       screen by its address. */
    row({ title: 'Below target', sub: 'drivers under their share, and watch lists', value: '›', to: href('low-performers') }),
  ]);
  deck.append(el('p', 'm-sec', 'Operate'));
  rows(deck, [
    row({ title: 'Fleet right now', sub: 'positions now', value: '›', to: href('live') }),
    row({ title: 'Driving safety', sub: 'who to coach, and is it getting better', value: '›', to: href('safety') }),
    row({ title: 'Every booking', sub: 'one card per booking, searchable', value: '›', to: href('trips') }),
    row({ title: 'Unauthorized trips', sub: 'moved with no booking', value: '›', to: href('unauthorized') }),
    row({ title: 'To review', sub: 'each of those trips, until it is decided', value: '›', to: href('to-review') }),
    row({ title: 'Recovered trip', sub: 'take the money that was agreed', value: '›', to: href('recovered-trip') }),
    row({ title: 'Money recovered', sub: 'by month', value: '›', to: href('money-recovered') }),
    row({ title: 'Charging', sub: 'every car, yesterday and today', value: '›', to: href('charging') }),
    /* A bill is photographed with the phone in the hand, and What is missing
       links to the other Record pages (Stage 3, 2026-12-25). */
    row({ title: 'Cost or supplier bill', sub: 'record what we spent, with its picture', value: '›', to: href('record-cost') }),
    row({ title: 'What is missing', sub: 'what has not arrived this month', value: '›', to: href('missing') }),
    row({ title: 'Collection health', sub: 'collector health', value: '›', to: href('sources') }),
    row({ title: 'Paste a credential', sub: 'read, tested, then stored', value: '›', to: href('credentials') }),
  ]);
  deck.append(el('p', 'm-sec', 'On the desktop'));
  rows(deck, ['provenance', 'insights', 'compliance', 'demand', 'settings'].map((v) => row({
    title: { provenance: 'Audit trail', insights: 'Findings',
      compliance: 'Papers due', demand: 'When bookings come in', settings: 'Settings' }[v],
    sub: 'built for a bigger screen', value: '›', to: href(v),
  })));

  const c = card('This app', null);
  const p = el('p', 'm-cap');
  p.style.margin = '0';
  p.innerHTML = 'Installed from the browser menu — <b>Add to Home Screen</b>. It keeps the last '
    + 'numbers it saw, so it opens with something to read even with no signal.';
  c.body.append(p);
  const b = el('button', 'm-chip');
  b.type = 'button'; b.textContent = 'Open the desktop version';
  b.style.marginTop = '10px';
  b.onclick = () => { location.href = `/?ui=desktop${location.hash}`; };
  c.body.append(b);
  /* FOCUS's switch (m/focus-m.js), under the redesign: the desktop keeps it
     in the control bar beside the theme; the phone's bar is the window's, so
     it lives with the other things about this app. After the desktop button,
     which stays the card's first. */
  c.body.append(focusSwitch());
  c.body.append(accountBlock());
  deck.append(c.card);
  /* Under the redesign "This app" carries the masthead the header has no
     room for — the wordmark and whose fleet this is — and the way to the
     desktop is a full-width button, the form every other action on the
     phone takes, rather than a chip that reads as a filter. */
  const mast = el('p', 'ak-mast');
  mast.append(el('span', 'ak-mast-word', '<span class="logo" aria-hidden="true"></span>FleetMirror'), el('span', 'ak-mast-org', `${esc(fleetNames())} · Dubai`));
  c.body.prepend(mast);
  b.className = 'm-btn';
}

/* The account, at the end of "This app": who is signed in and as what, the
   account page, the Access pages and Approvals for those who use them, and
   sign out — or, for a visitor, the way to sign in. Full-width buttons, the
   form every action on the phone takes (48px, a thumb's target). After the
   desktop button, so the card's first button is still the one it was. */
function accountBlock() {
  const box = el('div', 'acct-block');
  const link = (to, text) => { const a = el('a', 'm-btn', esc(text)); a.href = to; return a; };
  if (who.signedIn && who.kind === 'user') {
    const caps = who.access?.caps || [];
    const p = el('p', 'm-cap', `Signed in as <b>${esc(who.user?.name || who.user?.email || '')}</b>`
      + `${roleNames().length ? ` — ${esc(roleNames().join(', '))}` : ''}.`);
    p.style.margin = '14px 0 0';
    box.append(p, link('#account', 'Your account'));
    if (caps.includes('access.manage')) box.append(link('#access', 'Access'));
    if (['cash.import', 'cash.import.commit', 'identity.merge'].some((x) => caps.includes(x))) box.append(link('#approvals', 'Approvals'));
    const out = el('button', 'm-btn', 'Sign out');
    out.type = 'button';
    out.onclick = () => signOut();
    box.append(out);
  } else if (who.signedIn && who.kind === 'device') {
    const p = el('p', 'm-cap', `This screen is signed in as “${esc(who.device?.name || 'a display')}”.`);
    p.style.margin = '14px 0 0';
    box.append(p);
  } else {
    box.append(link('/signin', 'Sign in'));
  }
  return box;
}

/* ── to the bank ────────────────────────────────────────────────────────
   ═══════════════════════════════════════════════════════════════════════════
   THE SCREEN THAT WAS NOT HERE. #payouts had no entry in SCREENS, so a phone
   asking for it got fallback() — "Built for a bigger screen. This view is a
   wide table, and squeezing it onto a phone would lose the row you are
   reading," and a button to the desktop build. Verified on production
   2026-09-18 with a coarse pointer at 390px, which is the only way to see it:
   without `hasTouch` the shell picker in index.html falls through to the
   DESKTOP bundle, and a whole afternoon of responsive work was measured
   against the wrong app because of it.

   The fallback's sentence is true of a nine-column table and it is not true of
   the subject. A transfer is four facts — a date, a platform, an amount, and
   whether it matches what we say was earned — and four facts are a phone
   screen. So this is not the desktop page narrowed; it is the same register
   asked the questions a phone is opened for, in the order they are asked:

     what arrived last, and did it match  →  the lede
     how much has ever arrived            →  the tiles
     every transfer, newest first         →  rows
     the ones we cannot check, and WHY    →  a sentence per reason, not per row
     the days nobody has asked Uber about →  a count with its true reason

   qChan and not q: this register's subject is the whole record, and the window
   selector came off the desktop page for the same reason — a page of sparse
   weekly events showed 6 of 303 transfers under the shell's default month.
   See the block comment in api/public/payouts.js. */
async function payouts(deck, ctx) {
  /* THE REDESIGN, only under the token: 00 heads the last wire's statement
     and the register's tiles (To the bank the hero); every transfer and every
     comparison carries its channel's row mark, and each platform its swatch;
     and what the register cannot say — the transfers with nothing to compare
     against, and the Uber days nobody has asked about — is gathered into
     † WHAT THIS SCREEN DOES NOT KNOW, figure first, each with the sentence
     the old screen printed for it, word for word. Nothing is dropped: the
     sentences move from under a card into the band. */
  const unknown = [];
  skeleton(deck, 4);
  const [d, rec] = await Promise.all([
    qChan('/api/finance/payouts').catch(() => null),
    qChan('/api/finance/payouts/reconcile').catch(() => null),
  ]);
  if (!ctx.alive()) return;
  deck.innerHTML = '';
  if (!d) { failed(deck, new Error('The payout register could not be fetched.')); return; }

  const list = (d.payouts || []).slice();
  const total = list.reduce((a, r) => a + (n(r.amount) || 0), 0);
  const dates = new Set(list.map((r) => String(r.paid_on).slice(0, 10)));
  /* FULL weekday names, not D3M's three letters. "every one a Mon" is a
     shorthand of a finding, and the finding is that 303 transfers across
     twenty-one months have every one of them landed on a Monday. */
  const DFULL = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const weekdays = new Set([...dates].map((x) => DFULL[new Date(`${x}T12:00:00Z`).getUTCDay()]));
  const spans = (d.coverage || []).flatMap((c) => c.record_span || []);
  const earliest = spans.map((x) => String(x.earliest).slice(0, 10)).filter(Boolean).sort()[0] || null;

  if (!list.length) {
    empty(deck, 'No transfer has been collected yet',
      'That is a fact about collection rather than about the platforms — the band below says '
      + 'what each one publishes.');
  }

  /* ── the lede: the last wire, and whether it matched ──────────────────
     The most recent transfer is what a phone is opened for, and the second
     thing asked is always whether it agreed with our own figure. Both in one
     sentence, or the honest reason there is no second half. */
  const recRows = (rec && Array.isArray(rec.rows)) ? rec.rows : [];
  /* The newest payout date holds Bolt and Uber, and only Uber's can be checked,
     so the lede takes the checked one of that date when there is one (it led
     with a AED 1,385.62 Bolt payout that has nothing to compare, 2026-12-25). */
  const last = recRows.find((r) => r.paid_on === recRows[0].paid_on && n(r.delta) != null) || recRows[0] || null;
  /* Why a settlement cannot be checked, in the desktop page's words. */
  const whyNot = (r) => (r.calculated_absent === 'provider_states_no_period' ? `${sourceLabel(r.platform)} does not say which week a payout covers`
    : r.calculated_absent === 'uber_period_not_derived' ? 'the week this payout covers is not known' : 'Uber’s payout report is not held for that week');
  let statement = null;
  if (last) {
    const delta = n(last.delta);
    const matched = delta != null;
    /* TWO DECIMALS ON EVERY FIGURE IN THIS COMPARISON, exactly as the desktop
       panel does and for the same reason: the claim is a difference of 217.57
       against a wire of 111,179.66, and rounded to the dirham the difference
       survives while the check a reader could do by hand does not. money()
       rounds to whole dirhams by default, which is right for a tile and wrong
       for this sentence. */
    statement = lede(deck, {
      claim: `${money(n(last.wire), 'AED', 2)} on ${dayStr(last.paid_on)}`,
      sub: `${sourceLabel(last.platform)} · ${sourceLabel(last.fleet_id) || last.fleet_id}. `
        + (matched
          ? `Uber’s payout report for the week it settles says ${money(n(last.calculated), 'AED', 2)}, `
            + `a variance of ${delta >= 0 ? '+' : '−'}${money(Math.abs(delta), 'AED', 2)}`
            + (last.delta_pct != null ? ` (${last.delta_pct >= 0 ? '+' : '−'}${Math.abs(last.delta_pct)}%)` : '')
            + '. The bank statement is not read.'
          /* NEVER "no difference" and never a zero: the reason travels from the
             route, which is the one place the three absences are told apart. */
          : `It cannot be checked: ${whyNot(last)}.`),
      tone: matched && Math.abs(last.delta_pct || 0) >= 2 ? 'warn' : null,
    });
  }

  const payTiles = stats(deck, [
    { label: 'Settlements received', value: money(total), long: true,
      sub: list.length
        ? `${fmt(list.length)} transfers on ${fmt(dates.size)} dates`
        : 'nothing on record' },
    { label: 'Dates money arrived', value: fmt(dates.size),
      sub: weekdays.size === 1 ? `every one a ${[...weekdays][0]}`
        : (weekdays.size ? `across ${fmt(weekdays.size)} weekdays` : 'no dated transfer') },
    earliest ? { label: 'The record starts', value: dayStr(earliest), long: true,
      sub: 'the earliest transfer held for any platform' } : null,
  ], false, { hero: true });
  /* #payouts takes no window (it is the whole register), so 00 names the
     register's own span. */
  deck.insertBefore(secHead('00', 'At a glance', 'every transfer on record'), statement || payTiles);

  /* ── every transfer, newest first ──────────────────────────────────────
     Rows and not a table: a transfer is a date, a channel and an amount, and
     those are exactly the three slots a row already has. cut() names what is
     being held back, because a list that stops at twenty-five without saying
     so reads as a register that stops at twenty-five. */
  {
    const c = card('Every transfer, newest first',
      'One row per payout a platform reports, on the date it reports. The bank statement is not read.');
    const SHOWN = 25;
    const wires = rows(c.body, list.slice(0, SHOWN).map((r) => row({
      title: dayStr(r.paid_on),
      sub: `${sourceLabel(r.platform)} · ${sourceLabel(r.fleet_id) || r.fleet_id}`
        + (r.period_start && r.period_end
          ? ` · settles ${dayStr(r.period_start)}–${dayStr(r.period_end)}`
          : ' · no period stated'),
      value: money(n(r.amount)),
    })));
    list.slice(0, SHOWN).forEach((r, i) => rowMark(wires.children[i], r.platform));
    cut(c.body, { rows: list.slice(0, SHOWN), total: list.length, truncated: list.length > SHOWN },
      'transfers', 'most recent');
    deck.append(c.card);
  }

  /* ── what could be checked, and what could not ─────────────────────────
     GROUPED BY THE KIND OF ABSENCE and never by the row. The desktop page
     printed one note per reason string, and the Uber reason names the week it
     settles, so fifty transfers produced fifty identical-looking notes.
     `calculated_absent` is the route's own name for which of the three
     absences a row has; api/payout_routes.js carries the measurement. */
  if (rec) {
    const comparable = recRows.filter((r) => r.calculated != null);
    const c = card('Against Uber’s payout report',
      'Each Uber settlement beside its payout report, driver by driver, for the same days.');
    if (comparable.length) {
      rows(c.body, comparable.slice(0, 12).map((r) => {
        const dl = n(r.delta);
        const pc = n(r.delta_pct);
        /* THE SUB LINE IS ONE LINE WITH NO WRAP (m.css: .m-row .k span is
           white-space:nowrap with an ellipsis), and "Uber · wire AED
           111,179.66 · ours AED 110,962.09" measured past it on production —
           the reader got "ours AED 110…" and the figure the row exists to
           compare was the half that got cut. The channel moves into the title,
           where there is room, and the two figures get the line to
           themselves. */
        const el2 = row({
          title: `${dayStr(r.paid_on)} · ${sourceLabel(r.platform)}`,
          sub: `settled ${money(n(r.wire), 'AED', 2)} · report ${money(n(r.calculated), 'AED', 2)}`,
          value: `${dl >= 0 ? '+' : '−'}${money(Math.abs(dl), 'AED', 2)}`,
          note: pc == null ? null : `${pc >= 0 ? '+' : '−'}${Math.abs(pc)}%`,
          tone: Math.abs(pc || 0) >= 2 ? 'warn' : 'good',
        });
        /* This row's sub is two six-figure amounts, which do not fit 390px —
           measured on production at 9px over, with the ellipsis eating the
           second one, the figure the row exists to compare the first against.
           .wrapsub lets it take a second line rather than lose a number. */
        el2.classList.add('wrapsub');
        rowMark(el2, r.platform);
        return el2;
      }));
    }
    const byKind = new Map();
    for (const r of recRows) {
      if (r.calculated != null) continue;
      const k = r.calculated_absent
        ? `${r.platform}|${r.fleet_id}|${r.calculated_absent}`
        : (r.calculated_basis || 'unstated');
      if (!byKind.has(k)) byKind.set(k, []);
      byKind.get(k).push(r);
    }
    for (const rs of byKind.values()) {
      const who = [...new Set(rs.map((x) => sourceLabel(x.platform)))].join(', ');
      const starts = rs.map((x) => x.period_start).filter(Boolean).sort();
      const ends = rs.map((x) => x.period_end).filter(Boolean).sort();
      const span = starts.length && ends.length
        ? `${dayStr(starts[0])} to ${dayStr(ends[ends.length - 1])}` : null;
      const why = rs[0].calculated_absent === 'no_driver_day_rows' && span
        ? `Uber’s payout report is not held for the weeks they settle, ${span}.`
        : `${whyNot(rs[0])[0].toUpperCase()}${whyNot(rs[0]).slice(1)}.`;
      const p2 = el('p', 'm-cap');
      p2.style.cssText = 'margin:10px 2px 0';
      p2.textContent = `${fmt(rs.length)} ${rs.length === 1 ? 'transfer' : 'transfers'} `
        + `(${who}) cannot be compared, and that is not a difference of zero. ${why}`;
      /* Labelled with the fleet as well as the channel: the kinds are keyed
         per fleet, and two cells both reading "Not compared — Bolt" (91 and
         88, measured on production) read as one figure printed twice. */
      unknown.push({ label: `Not compared — ${who} · ${[...new Set(rs.map((x) => sourceLabel(x.fleet_id) || x.fleet_id))].join(', ')}`,
        fig: fmt(rs.length), why: p2.textContent });
    }
    deck.append(c.card);

    /* ── the days nobody has asked Uber about ───────────────────────────
       The count and the TRUE reason, with no ask control: POST
       /api/finance/payouts/verify walks Uber's report limiter for up to four
       minutes, and a screen that holds a phone for four minutes to ask about
       five days is a worse offer than no offer. The count is what a phone
       reader needs — it is the one thing that stops the register above being
       read as exhaustive. */
    const un = (rec.unchecked || []).filter((u) => u.count);
    if (un.length) {
      const total2 = un.reduce((a, u) => a + u.count, 0);
      const u2 = card('Uber statement days not collected', null);
      const p3 = el('p', 'm-cap');
      p3.style.margin = '0';
      p3.textContent = `No Uber statement is held for ${fmt(total2)} days `
        + `(${un.map((u) => `${sourceLabel(u.fleet_id) || u.fleet_id} ${fmt(u.count)}`).join(', ')}). `
        + 'Either the day was never asked for, or Uber refused: its report limit closes for minutes at a time. '
        + 'A day with no statement is not a day with no transfer. The nightly job collects them, Mondays first.';
      u2.body.append(p3);
      unknown.push({ label: 'Uber statement days not collected', fig: fmt(total2), why: p3.textContent });
    }
  }

  /* ── what each platform publishes, and the one that publishes nothing ─── */
  {
    const c = card('What each platform publishes', null);
    /* A ROW'S SUB IS ONE NOWRAP LINE, so only a label goes in it.
       ──────────────────────────────────────────────────────────────────
       m.css has `.m-row .k span { white-space:nowrap; text-overflow:ellipsis }`,
       and the first build of this put `cv.cadence` there — Uber's is a whole
       sentence about the Monday-to-Sunday week and what the wire is measured
       against. Measured on production: it ran 1,875px past its line and the
       reader got "Uber wires on a Monday, settling the Monday-to-Sun…". An
       explanation cut mid-clause is worse than no explanation, because nothing
       on screen says it was cut. */
    const pubRows = rows(c.body, (d.coverage || []).map((cv) => {
      const mine = (cv.record_span || []).reduce((a, x) => a + (n(x.transfers) || 0), 0);
      return row({
        title: sourceLabel(cv.platform),
        sub: cv.publishes_payouts ? 'dates its own transfers' : 'publishes none',
        value: cv.publishes_payouts ? fmt(mine) : '—',
        note: cv.publishes_payouts ? (mine === 1 ? 'transfer' : 'transfers') : null,
        tone: cv.publishes_payouts ? null : 'warn',
      });
    }));
    (d.coverage || []).forEach((cv, i) => pubRows.children[i]?.querySelector('.k b')
      ?.insertAdjacentHTML('afterbegin', swatch(cv.platform)));
    /* The sentence in full, under the rows, where a paragraph may wrap. Both
       kinds: a provider's cadence, and — for the one that publishes nothing —
       why there is no figure rather than a zero. */
    for (const cv of (d.coverage || [])) {
      const said = cv.absent || cv.cadence || null;
      if (!said) continue;
      const p4 = el('p', 'm-cap');
      p4.style.cssText = 'margin:10px 2px 0';
      p4.textContent = `${sourceLabel(cv.platform)}: ${said}`;
      c.body.append(p4);
    }
    deck.append(c.card);
  }
  if (unknown.length) {
    unknown[0].hl = true;
    absenceBand(deck, unknown, { name: '† What this screen does not know' });
  }
}

/* ── driver ─────────────────────────────────────────────────────────────
   One person, everything about them, in the order a phone is read in: who
   they are, how they are doing against the fleet, then the detail. The
   standing block is the part a desktop table buries — a percentile answers
   "is 268 trips good?", which the number alone never does. */
async function driver(deck, ctx) {
  const id = ctx.param;
  skeleton(deck, 4);
  /* Which reads FAILED, as against answered with nothing — see "A READ THAT
     FAILED" below. Recording it changes nothing the old phone draws. */
  const lost = new Set();
  const [profile, kpis, daily, standing, quality] = await Promise.all([
    qAll('/api/driver/profile', { id }).catch(() => null),
    qAll('/api/driver/kpis', { id }).catch(() => { lost.add('kpis'); return null; }),
    qAll('/api/driver/daily', { id }).catch(() => []),
    qAll('/api/driver/standing', { id }).catch(() => { lost.add('standing'); return null; }),
    /* The PER-PERSON endpoint, not the fleet leaderboard.
       ───────────────────────────────────────────────────────────────────
       This asked /api/alerts/by-driver with &id=, and that route reads no
       id at all: it ranks the WHOLE FLEET and stops at a hundred. So a page
       headed "Aamir Khan Amin - 0 bookings in this window" printed the top
       six rows of that leaderboard as his - 1,186 / 620 / 585 / 532 / 523 /
       519 events, measured on production 2026-09-04 - and at days=365 one
       man's page showed 40,270 events where his own record holds 3,548. One
       of those rows belonged to a near-namesake, so a reader would have gone
       and coached the wrong man.

       /api/driver/quality is id-scoped, is what the desktop has always used,
       and carries what a ranked list never could: the rate, the fleet
       baseline it should be read against, and the server's own sentence for
       why the rate is sometimes not measurable at all. */
    qAll('/api/driver/quality', { id }).catch(() => { lost.add('quality'); return null; }),
  ]);
  if (!ctx.alive()) return;
  deck.innerHTML = '';
  if (!profile) { failed(deck, new Error('Nothing in the record matches this id.')); return; }

  /* ── THE ARKIV SKIN: 00 over the person, the reason in every empty tile ──
     UI-REDESIGN-PLAN.md, "Phone PWA — redesign": the face as a plate in the
     statement, contact rows first, 00 tiles. So under the token, 00 At a
     glance heads the statement (the face is already a square plate, §7 of
     m/arkiv-m.css), Contact follows it as part of the statement rather than
     as a numbered section of its own — reaching the driver is what the phone
     is for, and it stays the first thing under their name — and the tiles
     follow with Bookings as the hero. 01 onwards are the sections that were
     there: Bookings a day, Against the other N, Harsh driving, More.

     THE REASON IN THE VALUE SLOT. Every money tile here comes from a ui.js
     helper that, when it has no figure, returns '—' with the TRUE reason as
     its sub-line ("no platform statement and no priced booking covers this
     window", "no channel reports the cash taken, so …"), so under the skin
     that sub-line is the `na`. Two tiles built here had no reason at all:
       Completed — completion_pct is NULL exactly when no booking in the
         window records an outcome (api/driver_routes.js, /api/driver/kpis:
         nullif(count(*) FILTER (WHERE outcome IS NOT NULL), 0)), so that
         is what it says;
       Distance — printed "— km" when km was NULL: a dash with a unit
         glued on, which isAbsent() cannot see, so it read as a figure.
         avgKmSub() already names the reason ("no booking here carries a
         usable distance"), and under the skin it takes the value slot.
     Harsh driving's "not measured" gets its reason, alertRateFigure()'s own
     title, in the value slot the same way.

     A READ THAT FAILED. /api/driver/kpis, /standing and /quality each
     `.catch(() => null)`, and the old phone then drew as though they had
     answered with nothing: a failed kpis read printed every money tile with
     "no platform statement and no priced booking covers this window" — a
     reason, and not the true one — and a failed standing or quality read
     removed its section without a word. Under the skin each says it could
     not be fetched, in its own place (the Safety screen's rule, P8). The old
     phone keeps the defect until the flip — named in FIX-STATUS P24. */
  const why = (t) => (t && t.value === '—' && t.sub ? { ...t, na: t.sub } : t);
  const k = kpis || {};
  /* The compliance row is where a person's face, phone and email live — see
     sql/schema_v57.sql. The first row that carries a picture wins: a person
     with a hotel record and an Uber one has two, and only Uber's has a photo. */
  const cRows = profile.compliance || [];
  const c = cRows.find((x) => x && x.picture_url) || cRows[0] || {};
  /* "— bookings in this window" under a failed read is a dash dressed as a
     count; the head says what happened instead. */
  ctx.setTitle(profile.name || id, lost.has('kpis') ? 'the figures could not be fetched'
    : `${fmt(k.trips)} bookings in this window`);
  /* The window alone: platform and fleet do not apply to a person (the
     control bar says so), so WINDOW_NOTE's channel suffix would be wrong. */
  deck.append(secHead('00', 'At a glance', windowLabel()));
  lede(deck, {
    claim: profile.name || id,
    name: profile.name || id,
    photo: c.picture_url || null,
    sub: `${(profile.platforms || []).join(', ') || 'no channel'}`
      + `${profile.span?.days_worked ? ` \u00b7 ${countOfDays(profile.span.days_worked)} worked` : ''}`
      + `${(profile.ids || []).length > 1 ? ` \u00b7 ${profile.ids.length} platform accounts` : ''}`,
  });
  /* The driver category, READ-ONLY (FIX-STATUS DCT): set on the desktop
     Driver category page, never here. Fetched after the lede and never
     holding the screen; a 404 is a server with no categories (the recorded
     answers the phone harness serves), and draws nothing. */
  if (profile.person_id != null) {
    /* Placed after the lede when it answers, never as a placeholder first:
       an empty line waiting on a read is DOM the old skin never drew. */
    const anchor = deck.lastElementChild;
    const put = (html) => { if (ctx.alive() && anchor?.isConnected) anchor.after(el('p', 'cap dcat-badge', html)); };
    api(`/api/driver-category/${encodeURIComponent(profile.person_id)}/history`)
      .then((h) => put(`Category ${catBadge(h.current || {}, { next: h.next })} ${h.tier !== undefined ? tierBadge(h.tier) : ''}`))
      .catch((e) => { if (!noCategories(e)) put(`Category: ${catFailure(e)}`); });
  }

  /* Reaching a driver is what a phone is FOR. On a desktop these sit in a row
     of identity facts; here they are the two things somebody standing in a
     yard actually wants, and they are tappable. */
  const reach = [c.phone && { label: 'Call', v: c.phone, to: `tel:${dialable(c.phone)}` },
    c.email && { label: 'Email', v: c.email, to: `mailto:${c.email}` }].filter(Boolean);
  if (reach.length) {
    const rc = card('Contact', c.platform ? `from the ${sourceLabel(c.platform)} record` : null);
    rows(rc.body, reach.map((x) => row({ title: x.v, sub: x.label, to: x.to })));
    /* Part of the statement under the skin: unnumbered, on a hairline. */
    rc.card.classList.add('ak-reach');
    deck.append(rc.card);
  }

  if (lost.has('kpis')) {
    failed(deck, new Error('This driver’s figures could not be fetched, so none of them is shown.'));
  } else stats(deck, [
    { label: 'Bookings', value: fmt(k.trips), sub: k.days_worked ? `${countOfDays(k.days_worked)} worked` : null },
    /* NOT k.revenue. Uber's trip export carries no fare column, so `revenue` is
       null for most of this fleet however much they earned — and this tile
       printed a dash for a driver with 48 bookings, AED 22,925 paid out and
       AED 27,761 of statement fares sitting in the very response it had
       already fetched. The desktop had the chooser and the phone did not; it
       is in ui.js now and both call it. */
    why(moneyInTile(k)),
    /* The same two cards as the desktop, from the same helpers, because the
       one thing this pair must never do is disagree about a person's money on
       two screens. */
    why(cashOnHandTile(k)),
    why(bankDepositTile(k)),
    why(faresTile(k)),
    { label: 'Completed', value: k.completion_pct != null ? `${n(k.completion_pct)}%` : '\u2014',
      sub: k.not_completed != null ? `${fmt(k.not_completed)} did not` : null,
      /* …and no warning dot on it: n(null) is below 80, so the old tile
         painted a figure nobody has as a warning. Absent is not bad news. */
      ...(k.completion_pct == null
        ? { na: 'no booking in this window records whether it was completed', tone: null }
        : { tone: n(k.completion_pct) >= 90 ? 'good' : n(k.completion_pct) >= 80 ? null : 'warn' }) },
    /* avgKmSub, not "N km a booking". avg_km is kilometres per booking THAT
       REPORTS A DISTANCE and the tile beside it counts every booking — the
       helper in ui.js exists for exactly this and its own comment records that
       the phone was ported without it. Measured on production over every
       driver who worked 2026-09-06: 39 of 87 have a distance denominator
       smaller than their booking count, overstating by 26% at the median and
       by 197% at the worst (10 km over 3 bookings, 1 of them measured, printed
       as "9.9 km a booking"). The driver this came in about read "16.7 km a
       booking" for 100 km over 10 bookings, which is 10.0. */
    k.km == null
      ? { label: 'Distance', value: '—', na: avgKmSub(k), long: true }
      : { label: 'Distance', value: `${fmt(k.km)} km`, sub: avgKmSub(k), long: true },
  ], false, { hero: true });

  /* TODAY IS NOT A DAY YET, and this chart drew it as one.
     ───────────────────────────────────────────────────────────────────────
     The two other charts on this phone already exclude the part-day and say
     so — the Today trend at :252 and Fares a day at :372, both through
     splitToday. This one plotted it beside seven finished days, so a driver
     eight hours into a shift showed a collapse at the right-hand edge.
     Measured for Shahab Ali Shaukat Hayat at 15:35 Dubai on 2026-09-08: seven
     whole days of 12, 11, 11, 12, 12, 9 and 14, then today's 9-so-far drawn as
     though the day were over.

     splitToday keys on `d` or `day` now; these rows carry `day`, so it
     returned "no today" here and the exclusion never fired. */
  const { complete: fullTripDays, today: partialTripDay } = splitToday(daily);
  const series = (fullTripDays || []).map((d) => n(d.trips) || 0);
  if (series.length > 1) {
    const c = card('Bookings a day',
      `${countOfDays(series.length)}`
      + (partialTripDay
        ? ` · today excluded, it is still filling — ${countOf(n(partialTripDay.trips) || 0, 'booking')} so far`
        : ' in this window'));
    c.body.append(spark(series, { h: 44 }));
    deck.append(c.card);
  }

  /* Against the fleet, not against nothing. */
  if (lost.has('standing')) {
    deck.append(el('p', 'm-sec', 'Against the fleet'));
    failed(deck, new Error('How this driver stands against the fleet could not be fetched.'));
  }
  if (standing?.metrics?.length) {
    deck.append(el('p', 'm-sec', `Against the other ${fmt(standing.n_peers)} who drove`));
    rows(deck, standing.metrics.slice(0, 6).map((m) => row({
      title: m.label,
      sub: m.median != null ? `fleet median ${fmt(m.median)}` : null,
      value: fmt(m.value),
      /* "top 76%" is not a compliment and not an insult; it is a number
         facing the wrong way, so below the median it is said as a bottom. And
         the best in the fleet came out as "top 0%", which is not a share of
         anything — at the very top the honest phrasing names the rank.

         In ui.js now, with the desktop, because two of the sentences this
         block used to produce were false: "lowest in the fleet" in warn colour
         over a value equal to the median (a tie the percentile cannot express)
         and the same phrase over the fleet's WORST cancellation rate, which
         the server ranks inverted. See standingNote for both measurements. */
      ...(() => { const sn = standingNote(m); return { note: sn.text, tone: sn.tone }; })(),
    })));
  }

  /* How this person drives, and how that compares - not a count on its own.
     ───────────────────────────────────────────────────────────────────────
     A bare list of event types answers "how many", which is the question
     nobody has: 87 events is good over 40,000 km and alarming over 900. The
     rate and the fleet's own rate come back in the same response, so both are
     on the tile. Main Power Lost is the tracker complaining about its own
     wiring and is split out rather than counted as driving - the word list is
     the server's, in api/alert_coverage_sql.js, and splitAlerts reads the flag
     the rows already carry. */
  const qy = quality || {};
  const ev = splitAlerts(qy.alerts || []);
  const rate = alertRateFigure(qy);
  if (lost.has('quality')) {
    deck.append(el('p', 'm-sec', 'Harsh driving'));
    failed(deck, new Error('This driver’s harsh-driving figures could not be fetched.'));
  }
  if (ev.total || rate.measured) {
    deck.append(el('p', 'm-sec', 'Harsh driving'));
    const base = qy.fleet_alerts_per_100km;
    const ratio = rate.measured && base > 0 ? rate.value / base : null;
    stats(deck, [
      /* Absent WITH THE REASON, never a zero. An untracked car supplies a full
         denominator from the trip table and an empty numerator, and the 0.0
         that used to print made exactly those people the fleet's safest. */
      rate.measured
        ? { label: 'Per 100 km', value: rate.text,
            sub: base != null
              ? `fleet ${fmt(base, 1)}${ratio ? ` - ${ratio >= 1 ? `${fmt(ratio, 1)}x it`
                : `${fmt(1 / ratio, 1)}x better`}` : ''}`
              : (rate.title || 'over the days the alert feed covered'),
            tone: ratio == null ? null
              : ratio <= 0.7 ? 'good' : ratio <= 1.3 ? null : 'warn' }
        : { label: 'Per 100 km', value: 'not measured', sub: rate.title, long: true,
            ...(rate.title ? { na: rate.title } : {}) },
      /* When the feed has not marked which rows are tracker faults, the count
         is every row and the tile says so rather than heading a total nobody
         has split with the word "driving". */
      { label: 'Events', value: fmt(ev.drivingN),
        sub: !ev.classified && ev.total
          ? 'not split from tracker faults - this channel does not mark them'
          : (qy.alert_km ? `over ${fmt(qy.alert_km)} km the feed covered`
            : 'no matched distance') },
      /* Named, not hidden. A car whose every alert is its own power loss has a
         wiring job waiting, and that is worth a line even though it is not
         this person's driving. */
      ev.deviceN
        ? { label: 'Tracker faults', value: fmt(ev.deviceN),
            sub: 'the box reporting its own power loss, not driving' }
        : null,
    ], true);
    if (ev.driving.length) {
      rows(deck, ev.driving.slice(0, 6).map((r) => row({
        title: r.alert_type || 'event',
        sub: r.latest ? `latest ${dayStr(r.latest)}` : null,
        value: fmt(n(r.n)), note: 'events',
      })));
    }
  }

  deck.append(el('p', 'm-sec', 'More'));
  rows(deck, [
    row({ title: 'Their bookings', sub: 'every trip, on the desktop', value: '\u203a',
      to: `#driver/${encodeURIComponent(id)}/trips` }),
    row({ title: 'Their vehicles', sub: 'custody, on the desktop', value: '\u203a',
      to: `#driver/${encodeURIComponent(id)}/activity` }),
  ]);
}

/* ── vehicle ────────────────────────────────────────────────────────────── */
async function vehicle(deck, ctx) {
  const plate = ctx.param;
  skeleton(deck, 4);
  /* This car's charging, day by day (CCD): asked beside the rest, drawn
     after "Who drove it". The redesign only (see today()). */
  const chgP = qAll('/api/charging/car-days', { plate }).catch((e) => ({ _err: e }));
  /* Which reads FAILED — the driver screen's rule; see its block comment. */
  const lost = new Set();
  const [profile, kpis, daily, drivers, safe] = await Promise.all([
    qAll('/api/vehicle/profile', { plate }).catch(() => null),
    qAll('/api/vehicle/kpis', { plate }).catch(() => { lost.add('kpis'); return null; }),
    qAll('/api/vehicle/daily', { plate }).catch(() => []),
    qAll('/api/vehicle/drivers', { plate }).catch(() => { lost.add('drivers'); return []; }),
    qAll('/api/vehicle/safety', { plate }).catch(() => { lost.add('safety'); return null; }),
  ]);
  if (!ctx.alive()) return;
  deck.innerHTML = '';
  if (!profile) { failed(deck, new Error('No vehicle in the record carries this plate.')); return; }

  /* ── THE ARKIV SKIN: the driver screen's form, for a car ────────────────
     00 At a glance heads the statement, whose claim is the PLATE — set in
     the mono a registration is read in, because it is a code and not a
     name — then the tiles with Bookings as the hero, then the sections that
     were there, numbered: Bookings a day, Harsh-driving events, Who drove it,
     More. Found and fixed under the skin, the old phone keeping each until
     the flip (FIX-STATUS P25):
       Fares — "AED 36.40 a booking" beside a Bookings tile of every booking,
         where avg_fare is avg(price) FILTER (WHERE has_fare)
         (api/vehicle_routes.js, /api/vehicle/kpis): the average over the
         bookings that CARRY a fare. The same denominator defect avgKmSub()
         exists for, said the same way — "over the N that report a fare"
         where N is not every booking. With no fare at all the tile is
         absent with the desktop vehicle page's own reason.
       Distance — "— km" as though a figure; absent with avgKmSub()'s reason.
       Harsh-driving events — Main Power Lost is the tracker reporting its
         own power loss, and the phone drew it as one more harsh-driving bar
         and counted it in every share. The desktop vehicle page marks it
         "(tracker fault)" in the bar's own label and says what it is; the
         phone now does both, in the desktop's words (the desktop's closing
         clause about a rate is left out: this screen shows no rate).
       A failed read — kpis, safety and drivers each `.catch()` to nothing,
         so a failed kpis read printed "—" and "— km" and a failed safety or
         drivers read removed its section without a word. Each now says it
         could not be fetched, in its own place. */
  const k = kpis || {}, spec = profile.spec || {};
  ctx.setTitle(plate, [spec.make, spec.model].filter(Boolean).join(' ') || 'vehicle');
  deck.append(secHead('00', 'At a glance', windowLabel()));
  const plateLede = lede(deck, {
    claim: plate,
    sub: [spec.year, spec.make, spec.model].filter(Boolean).join(' ')
      + (spec.colour ? ` \u00b7 ${spec.colour}` : '')
      + (spec.compliance_status ? ` \u00b7 ${spec.compliance_status.toLowerCase()}` : ''),
    tone: spec.compliance_status && spec.compliance_status !== 'ACTIVE' ? 'warn' : null,
  });
  plateLede.classList.add('ak-plate');

  const priced = n(k.priced_trips);
  const fareSub = !k.avg_fare ? null
    : priced != null && k.trips != null && priced !== n(k.trips)
      ? `${money(n(k.avg_fare))} a booking over the ${fmt(priced)} that report a fare`
      : `${money(n(k.avg_fare))} a booking`;
  if (lost.has('kpis')) {
    failed(deck, new Error('This car\u2019s figures could not be fetched, so none of them is shown.'));
  } else stats(deck, [
    { label: 'Bookings', value: fmt(k.trips), sub: k.days_worked ? `${countOfDays(k.days_worked)} worked` : null },
    { label: 'Fares', value: money(n(k.revenue)), sub: fareSub,
      ...(k.revenue == null ? { na: 'no booking on this vehicle carries a fare' } : {}) },
    /* Same rule, same helper — /api/vehicle/kpis spells the denominator
       measured_trips rather than trips_with_distance and avgKmSub reads both. */
    k.km == null
      ? { label: 'Distance', value: '\u2014', na: avgKmSub(k), long: true }
      : { label: 'Distance', value: `${fmt(k.km)} km`, sub: avgKmSub(k), long: true },
    { label: 'Drivers', value: fmt(k.attributed_drivers ?? unwrap(drivers).total),
      sub: 'held this car' },
  ], false, { hero: true });

  /* WHERE THE CAR IS AND HOW LONG SINCE IT EARNED (FIXLIST V9, V10). The
     phone's car page had the window's figures and nothing about the car now:
     not whether its tracker is reporting, not where it stands, not how long
     since it last took a booking — the three things asked of a car that is
     not working. From /api/vehicle/profile: the tracker's state in the one
     vocabulary the desktop uses (moving, standing, quiet), the area of the
     newest fix that carried a real position, and the last booking on any
     channel, unwindowed. Each absent one says why. */
  {
    const t = profile.telemetry, w = profile.last_position, b = profile.last_booking_ever;
    const ago = (iso) => { const d = Math.max(0, Math.floor((Date.now() - Date.parse(iso)) / 864e5));
      return d === 0 ? 'today' : d === 1 ? 'yesterday' : `${fmt(d)} days ago`; };
    const at = (iso) => `${dayStr(iso)} ${timeStr(iso)}`;
    rows(deck, [
      t ? { title: 'Tracker', value: t.stale ? 'quiet' : (t.tracker_state || 'reporting'),
        sub: `${String(t.source || 'tracker').toUpperCase()} \u00b7 last fix ${at(t.last_fix)}`,
        tone: t.stale ? 'warn' : null }
        : { title: 'Tracker', value: 'none', sub: 'no CABMAN or FMS tracker has ever reported this car', tone: 'warn' },
      w ? { title: 'Last seen', value: w.place?.area || 'unnamed area',
        sub: `${at(w.at)} \u00b7 ${ago(w.at)}${w.place?.area ? '' : ' \u00b7 no trip has named this spot'}` }
        : { title: 'Last seen', value: '\u2014', sub: 'no fix from its tracker has ever carried a position' },
      b ? { title: 'Last booking', value: ago(b), sub: dayStr(b) }
        : { title: 'Last booking', value: '\u2014', sub: 'no channel has ever filed a booking in this car' },
    ]);
  }

  /* TODAY IS NOT A DAY YET, and this chart drew it as one.
     ───────────────────────────────────────────────────────────────────────
     The two other charts on this phone already exclude the part-day and say
     so — the Today trend at :252 and Fares a day at :372, both through
     splitToday. This one plotted it beside seven finished days, so a driver
     eight hours into a shift showed a collapse at the right-hand edge.
     Measured for Shahab Ali Shaukat Hayat at 15:35 Dubai on 2026-09-08: seven
     whole days of 12, 11, 11, 12, 12, 9 and 14, then today's 9-so-far drawn as
     though the day were over.

     splitToday keys on `d` or `day` now; these rows carry `day`, so it
     returned "no today" here and the exclusion never fired. */
  const { complete: fullTripDays, today: partialTripDay } = splitToday(daily);
  const series = (fullTripDays || []).map((d) => n(d.trips) || 0);
  if (series.length > 1) {
    const c = card('Bookings a day',
      `${countOfDays(series.length)}`
      + (partialTripDay
        ? ` · today excluded, it is still filling — ${countOf(n(partialTripDay.trips) || 0, 'booking')} so far`
        : ' in this window'));
    c.body.append(spark(series, { h: 44 }));
    deck.append(c.card);
  }

  if (lost.has('safety')) {
    const c = card('Harsh-driving events', null);
    failed(c.body, new Error('This car\u2019s harsh-driving events could not be fetched.'));
    deck.append(c.card);
  }
  if (safe?.by_type?.length) {
    const c = card('Harsh-driving events', 'A count says more about how far this car drove than how it was driven.');
    bars(c.body, safe.by_type.map((r) => ({
      label: r.device === true ? `${r.alert_type} (tracker fault)` : r.alert_type, n: n(r.n) })), { max: 6 });
    const ev = splitAlerts(safe.by_type);
    if (ev.deviceN) {
      c.body.append(el('p', 'm-cap',
        `${fmt(ev.deviceN)} of these ${fmt(ev.total)} events are the tracker reporting its own `
        + 'power loss rather than anything done at the wheel. They are a wiring job.'));
    }
    deck.append(c.card);
  }

  if (lost.has('drivers')) {
    deck.append(el('p', 'm-sec', 'Who drove it'));
    failed(deck, new Error('Who drove this car could not be fetched.'));
  }
  const dr = unwrap(drivers).rows;
  if (dr.length) {
    deck.append(el('p', 'm-sec', 'Who drove it'));
    rows(deck, dr.slice(0, 10).map((r) => row({
      title: r.driver_name || r.driver_ext_id || '\u2014',
      sub: r.days ? `${fmt(r.days)} days` : null,
      value: fmt(n(r.trips)), note: 'bookings',
      to: r.driver_ext_id ? href('driver', r.driver_ext_id) : null,
    })));
  }

  if (chgP) {
    const cd = await chgP;
    if (!ctx.alive()) return;
    carCharging(deck, cd);
  }

  deck.append(el('p', 'm-sec', 'More'));
  rows(deck, [
    row({ title: 'Where it went', sub: 'movement and replay, on the desktop', value: '\u203a',
      to: `#vehicle/${encodeURIComponent(plate)}/movement` }),
    row({ title: 'Its documents', sub: 'compliance, on the desktop', value: '\u203a',
      to: `#vehicle/${encodeURIComponent(plate)}/compliance` }),
  ]);
}

/* ── charging ──────────────────────────────────────────────────────────────
   The operator, 2026-12-14: "let's start tracking charging sessions per car
   per day from now on" — and, asked how people would reach it, a phone
   screen for it rather than the "built for a bigger screen" note #charging
   showed here. The desktop grid is a month of columns; on a phone the
   question is the one asked at the start of a shift: which cars charged
   yesterday (or today so far), which took bookings and had no PowerDrive
   charge, and how many charges are on no car and why. One read, the
   desktop panel's own (/api/charging/car-days for those two Dubai days),
   so the two cannot disagree. A battery reading of 0 is the charger's "did
   not read the car" and reads "no reading" (CCD2). */
const chDay = (d) => dayMonth(`${d}T12:00:00Z`, { weekday: true });
const chCount = (n, one, many = `${one}s`) => `${fmt(n)} ${n === 1 ? one : many}`;
const chWithheld = (e) => e?.name === 'WithheldError';
/* A field withheld from this reader arrives null, named in `_withheld`. */
const chHid = (d) => (cls) => !!(d && d._withheld && Object.prototype.hasOwnProperty.call(d._withheld, cls));
let chPick = 'yesterday';
async function charging(deck, ctx) {
  skeleton(deck, 4);
  const today = dubaiDay(new Date());
  const yday = yesterdayOf(today);
  const d = await qAll('/api/charging/car-days', { from: yday, to: today }).catch((e) => ({ _err: e }));
  if (!ctx.alive()) return;
  deck.innerHTML = '';
  if (d?._err) {
    if (chWithheld(d._err)) { empty(deck, 'Not shown to your role', d._err.message); return; }
    failed(deck, d._err);
    return;
  }
  if (d.why) { empty(deck, 'PowerDrive not read yet', d.why); return; }
  if (!Array.isArray(d.rows) || !Array.isArray(d.worked_only)) { failed(deck, new Error('The charging answer was not the shape this screen reads.')); return; }
  const hid = chHid(d);
  seg(deck, [{ id: 'yesterday', label: chDay(yday) }, { id: 'today', label: 'Today so far' }], chPick, (id) => { chPick = id; draw(); });
  const body = el('div');
  deck.append(body);
  function draw() {
    body.innerHTML = '';
    const day = chPick === 'today' ? today : yday;
    const cars = d.rows.filter((r) => r.day === day).sort((a, b) => b.charges - a.charges || (a.plate < b.plate ? -1 : 1));
    const idle = d.worked_only.filter((w) => w.day === day).sort((a, b) => b.trips - a.trips || (a.plate < b.plate ? -1 : 1));
    const off = (d.off_car || []).find((o) => o.day === day) || null;
    let charges = 0; let kwh = 0;
    for (const r of cars) { charges += r.charges; kwh += r.kwh; }
    lede(body, { claim: `${chCount(cars.length, 'car')} charged at PowerDrive ${chCount(charges, 'time')}`,
      sub: `${chPick === 'today' ? 'Today so far — PowerDrive is read every three hours' : chDay(day)}`
        + `${d.synced_at ? `; last read ${dtStr(d.synced_at)}` : ''}.` });
    stats(body, [
      { label: 'Charges', value: fmt(charges), sub: `${fmt(Math.round(kwh))} kWh` },
      { label: 'Cars charged', value: fmt(cars.length), sub: cars.some((r) => r.soc_low) ? `${fmt(cars.filter((r) => r.soc_low).length)} plugged in under 20%` : null },
      { label: 'Worked, no PowerDrive charge', value: fmt(idle.length), sub: 'cars with bookings' },
      /* Every reason with its count, so they add up to the figure: on
         production the day after 61 wallets were confirmed, 15 read "6 by
         unlinked customers, 1 by a driver with no trip" — the other 8 were
         waiting to be put on cars (not_yet), and were not said. */
      off ? { label: 'On no car', value: fmt(off.charges), sub: offReasons(off) || null }
        : { label: 'On no car', value: '0', sub: 'every charge that day was put on a car' },
    ]);
    if (cars.length) {
      body.append(el('p', 'm-sec', 'Cars charged'));
      rows(body, cars.map((r) => row({ title: r.plate,
        sub: [`${fmt(r.kwh)} kWh`, r.soc_known ? `lowest ${fmt(r.soc_min)}%` : 'no battery reading',
          hid('ID') ? null : (r.drivers || []).join(', ') || null].filter(Boolean).join(' · '),
        value: fmt(r.charges), note: r.charges === 1 ? 'charge' : 'charges', tone: r.soc_low ? 'warn' : null,
        to: href('vehicle', r.plate) })));
    }
    if (idle.length) {
      body.append(el('p', 'm-sec', 'Worked, no PowerDrive charge'));
      const cap = el('p', 'm-cap', esc('Bookings that day and no PowerDrive charge put on the car: it may have charged elsewhere, or by a driver whose wallet is not linked.'));
      body.append(cap);
      rows(body, idle.map((w) => row({ title: w.plate, sub: hid('ID') ? null : (w.drivers || []).join(', ') || null,
        value: fmt(w.trips), note: w.trips === 1 ? 'booking' : 'bookings', to: href('vehicle', w.plate) })));
    }
    if (!cars.length && !idle.length) {
      empty(body, chPick === 'today' ? 'Nothing read yet today' : 'No charge and no booking',
        chPick === 'today' ? 'PowerDrive is read every three hours; the day fills as it is read.' : `No car charged at PowerDrive or took a booking on ${chDay(day)}.`);
    }
    body.append(el('p', 'm-sec', 'More'));
    rows(body, [row({ title: 'Every car, day by day', sub: 'the month grid, on the desktop', value: '›', to: '/?ui=desktop#charging' })]);
  }
  draw();
}
/* Why charges are on no car, every reason with its count. */
const offReasons = (o) => [
  o.no_link ? chCount(o.no_link, 'by an unlinked customer', 'by unlinked customers') : null,
  o.no_trip ? chCount(o.no_trip, 'by a driver with no trip', 'by drivers with no trip') : null,
  o.not_yet ? `${fmt(o.not_yet)} not yet worked out` : null,
].filter(Boolean).join(', ');
/* The Today screen's shortcut: yesterday's figures when they could be read,
   the address either way. */
function chargingShortcut(d) {
  const ok = d && !d.why && d.totals;
  return row({ title: 'Charging',
    sub: ok ? `yesterday: ${chCount(d.totals.cars_charged, 'car')} charged, ${fmt(d.totals.cars_worked_never_charged)} worked with no PowerDrive charge`
      : 'every car, yesterday and today',
    value: '›', to: href('charging') });
}
/* One car's charging, day by day, on its phone screen. */
function carCharging(deck, cd) {
  deck.append(el('p', 'm-sec', 'Charging'));
  if (cd?._err) {
    if (chWithheld(cd._err)) { rows(deck, [row({ title: 'Charging', value: '—', sub: 'not shown to your role' })]); return; }
    failed(deck, new Error('This car’s charging could not be fetched.'));
    return;
  }
  if (!cd || cd.why) { rows(deck, [row({ title: 'Charging', value: '—', sub: cd?.why || 'PowerDrive has not been read' })]); return; }
  const hid = chHid(cd);
  const days = [...cd.rows.map((r) => ({ ...r, worked_only: false })),
    ...cd.worked_only.map((w) => ({ ...w, worked_only: true, charges: 0 }))].sort((a, b) => (a.day < b.day ? 1 : -1));
  if (!days.length) {
    rows(deck, [row({ title: 'No PowerDrive charge', value: '—',
      sub: `${cd.from} to ${cd.to}: it may charge elsewhere, or by a driver whose wallet is not linked` })]);
    return;
  }
  rows(deck, days.slice(0, 10).map((r) => (r.worked_only
    ? row({ title: chDay(r.day), sub: `${chCount(r.trips, 'booking')} · no PowerDrive charge on record`, value: '—' })
    : row({ title: chDay(r.day),
      sub: [`${fmt(r.kwh)} kWh`, r.cost == null ? (hid('CASH') ? null : 'no amount stated') : money(r.cost),
        r.soc_known ? `lowest ${fmt(r.soc_min)}%` : 'no battery reading'].filter(Boolean).join(' · '),
      value: fmt(r.charges), note: r.charges === 1 ? 'charge' : 'charges', tone: r.soc_low ? 'warn' : null }))));
  if (days.length > 10) {
    const p = el('p', 'm-cap', esc(`The 10 most recent of ${fmt(days.length)} days; every day is on the desktop.`));
    p.style.cssText = 'margin:8px 2px 0';
    deck.append(p);
  }
}

/* ── corporate ────────────────────────────────────────────────────────────
   Gross Revenue and what is still owed, as the desktop page has led with since
   2026-12-25. The screen used to say what "the driver was paid" and what was
   "kept": the hotel system files the price of the ride as its cost, so both
   were the same figure read twice (api/analytics_routes.js has the count). */
async function corporate(deck, ctx) {
  skeleton(deck, 4);
  const [sum, props, recv] = await Promise.all([
    q('/api/corporate/summary').catch(() => null),
    q('/api/corporate/properties').catch(() => []),
    q('/api/settlement/receivables').catch(() => null),
  ]);
  if (!ctx.alive()) return;
  deck.innerHTML = '';
  if (!sum) { failed(deck, new Error('The hotel bookings could not be fetched.')); return; }
  if (!sum.bookings) { empty(deck, 'No hotel or company booking in these dates', WIDEN()); return; }
  const owed = (k) => (recv?.groups || []).find((x) => x.key === k)?.balance ?? null;
  const noOwed = recv ? 'no ride has been charged this way' : 'the balance could not be read';
  const statement = lede(deck, {
    claim: sum.revenue == null ? `${fmt(sum.bookings)} hotel bookings, none with a fare yet`
      : `${money(n(sum.revenue))} from ${fmt(sum.bookings)} hotel bookings`,
    sub: recv?.total != null ? `${money(n(recv.total))} is still owed as of today.` : 'What is still owed could not be read.',
  });
  const tile = (label, v, why, sub = null, more = {}) => (v == null ? { label, value: '—', na: why, ...more } : { label, value: v, sub, ...more });
  stats(deck, [
    tile('Owed by hotels, today', owed('on_account') == null ? null : money(n(owed('on_account'))), noOwed, 'as of today', { hero: true }),
    tile('Owed from staff salaries, today', owed('salary') == null ? null : money(n(owed('salary'))), noOwed, 'as of today'),
    tile('Gross Profit', sum.gross_profit == null ? null : money(n(sum.gross_profit)), (sum.cost_absent_reason || 'no real cost is filed').replace(/\.$/, '')),
    tile('Average fare', sum.avg_fare == null ? null : money(n(sum.avg_fare)), 'no booking here has a fare'),
    tile('Gross Revenue per km', sum.revenue_per_km ? money(n(sum.revenue_per_km)) : null, sum.priced ? 'no booking here has a fare and a distance' : 'no booking here has a fare'),
    tile('Empty km to pickup', sum.deadhead_km == null ? null : `${fmt(sum.deadhead_km)} km`, 'no booking here says where the driver set off',
      sum.deadhead_ratio_pct != null ? `unpaid, ${n(sum.deadhead_ratio_pct)}% of the paid km` : 'unpaid', { tone: n(sum.deadhead_ratio_pct) > 20 ? 'warn' : null }),
    { label: 'Complimentary rides', value: fmt(sum.foc_trips ?? 0), sub: 'given free on purpose' },
  ], false, { hero: true });
  deck.insertBefore(secHead('00', 'At a glance', WINDOW_NOTE()), statement);
  const rowsIn = unwrap(props);
  const named = rowsIn.rows.filter((r) => r.partner_id);
  if (!named.length) { deck.append(el('p', 'm-sec', 'By hotel'), el('div', 'm-fieldnote', 'Bookings carry no hotel name, so they cannot be split by hotel.')); return; }
  deck.append(el('p', 'm-sec', 'By hotel'));
  rows(deck, rowsIn.rows.map((r) => row({
    title: r.name || r.partner_id,
    sub: `${fmt(r.bookings)} bookings · ${money(n(r.avg_fare))} average`,
    value: money(n(r.revenue)), note: 'fares',
    to: r.partner_id ? href('property', r.partner_id) : null,
  })));
  cut(deck, rowsIn, 'hotels');
}

/* ── analyst ────────────────────────────────────────────────────────────── */
async function analyst(deck, ctx) {
  skeleton(deck, 3);
  /* The desktop's own request and words (../findingwords.js): one row a
     finding at its latest check, whole fleet, the last 30 nights. This screen
     said "230 of 336 claims held up", which was 28 findings counted nightly. */
  const d = await api(`/api/analyst/findings?${new URLSearchParams({ ...findingsWindow(), view: 'claims' })}`).catch(() => null);
  if (!ctx.alive()) return;
  deck.innerHTML = '';
  if (!d) { failed(deck, new Error('The findings could not be reached.')); return; }
  if (!d.runs) {
    empty(deck, 'No nightly check has run yet', d.empty_reason || 'So there is no finding to show.');
    return;
  }
  const n = d.distinct || {};
  const like = (d.claims || []).filter((f) => !f.not_comparable), ok = like.filter((f) => f.verdict === 'confirmed');
  const by = (side) => ok.filter((f) => sideOf(f) === side).sort((a, b) => String(a.unit).localeCompare(String(b.unit)) || Math.abs(b.effect) - Math.abs(a.effect));
  const problems = by('problem');
  const statement = lede(deck, {
    claim: foundLine(d),
    sub: `${problems.length ? `${countOf(problems.length, 'problem')}. ` : ''}Each is measured in the database, over ${countOf(d.nights ?? d.runs, 'night')} of checks.`,
  });
  stats(deck, [
    { label: 'Confirmed', value: fmt(n.confirmed) },
    { label: 'Rejected', value: fmt(n.refuted) },
    { label: 'Too small', value: fmt(n.immaterial) },
    { label: 'Not checkable', value: fmt(n.unsupported) },
  ]);
  /* 00 heads the statement; the four verdicts stay tiles with no hero (the
     statement's figure is the headline — ruling 7). */
  deck.insertBefore(secHead('00', 'At a glance', 'the last 30 nights, both fleets'), statement);
  for (const [title, list] of [['Problems', problems], ['Strengths', by('strength')], ['Other differences', by('other')]]) {
    if (!list.length) continue;
    deck.append(el('p', 'm-sec', title));
    list.forEach((f) => {
      const c = card(null, null);
      c.card.classList.add('m-finding');
      c.body.append(el('b', 'ak-claim', esc(findingSentence(f))),
        el('p', 'm-cap', esc(`${inUnit(f, f.measured_value)} against ${inUnit(f, f.baseline_value)}: ${gapOf(f)}, over ${countOf(f.segment_n, 'booking')}.`)),
        el('p', 'm-cap', esc(`Last confirmed ${dayMonth(f.last_confirmed)}, on ${countOf(f.nights_confirmed, 'night')} in all.`)));
      if (f.action) c.body.append(el('p', 'm-cap', `<b>Suggested by the model, not checked:</b> ${esc(f.action)}`));
      deck.append(c.card);
    });
  }
  const apart = Number(n.not_comparable) || 0;
  if (apart) deck.append(el('p', 'm-cap', esc(`${countOf(apart, 'more claim', 'more claims')} ${apart === 1 ? 'is' : 'are'} not counted: ${apart === 1 ? 'it sets' : 'they set'} bookings beside something that is not a booking.`)));
  if (d.last_run) {
    /* dtStr, because this one crosses a DAY: 23:10 UTC is the next day in
       Dubai (production, measured). */
    deck.append(el('p', 'm-cap', esc(`Last check ${dtStr(d.last_run)}.`)));
  }
}

/* ── paste a credential ─────────────────────────────────────────────────
   On a phone this is not a devtools workflow — it is the one where somebody
   sends you a token and you want it in before the collector's next tick,
   standing somewhere that is not a desk. Same endpoint as the desktop panel,
   same rule: nothing is stored until the provider has accepted it. */
async function credentials(deck, ctx) {
  const c = card('Paste a credential',
    'A cookie jar, a token, or a whole curl command. It is tried against the provider before anything is stored.');
  deck.append(c.card);

  const ta = el('textarea');
  ta.rows = 6;
  ta.placeholder = 'Paste here — several at once is fine, separated by a blank line. '
    + 'An Uber OAuth application goes in as its two lines, id and secret, in either order.';
  ta.style.cssText = 'width:100%;background:var(--surface-2);border:1px solid var(--rule);'
    + "border-radius:11px;padding:11px 12px;font-family:'IBM Plex Mono',monospace;font-size:.76rem;"
    + 'line-height:1.5;resize:vertical;color:var(--ink);-webkit-appearance:none';
  c.body.append(ta);

  const btn = el('button', 'm-chip');
  btn.type = 'button';
  btn.textContent = 'Read and test';
  btn.style.cssText = 'margin-top:10px;min-height:40px;padding:9px 16px';
  c.body.append(btn);

  /* THE REDESIGN, only under the token: the paste box and both buttons in
     the redesign's forms — the buttons full-width 48px .m-btn (the old chips
     were 40px, set inline where no sheet can reach them), the first action
     the primary one — each provider's reason printed whole rather than cut
     at the end of one line, and "Stored …" marked as the good news it is:
     the old screen dressed it in the staleness bar's warning colours. */
  ta.removeAttribute('style'); ta.className = 'ak-paste';
  btn.removeAttribute('style'); btn.className = 'm-btn primary';

  const out = el('div');
  deck.append(out);

  const post = async (apply) => {
    const text = ta.value.trim();
    if (text.length < 20) return;
    btn.disabled = true;
    btn.textContent = apply ? 'Applying…' : 'Asking each provider…';
    out.innerHTML = '';
    let d;
    try {
      d = await api('/api/settings/paste', {
        method: 'POST',
        /* The token the desktop sends. The write gate is held open while
           ADMIN_TOKEN is unset, so this changed nothing today — and the day it
           is set, the phone was the one surface that would start refusing
           every paste, with no manual credential grid to fall back to. */
        headers: { 'content-type': 'application/json',
          ...(state.admin ? { 'x-admin-token': state.admin } : {}) },
        body: JSON.stringify({ text, apply }),
      });
    } catch (e) {
      btn.disabled = false; btn.textContent = 'Read and test';
      failed(out, e);
      return;
    }
    if (!ctx.alive()) return;
    btn.disabled = false; btn.textContent = 'Read and test';
    out.innerHTML = '';
    if (!d.proposals.length) {
      empty(out, 'Nothing recognised', 'No part of that looked like a credential this dashboard stores.');
      return;
    }
    const verdicts = rows(out, d.proposals.map((r) => row({
      /* Three keys where an OAuth application resolved to three. Showing the
         first alone would hide the two that make it work. */
      title: r.keys?.length ? r.keys.join(', ') : (r.key || 'could not be named'),
      sub: `${r.provider}${r.fleet ? ` \u00b7 ${r.fleet}` : ''} \u00b7 ${r.detail || r.why || ''}`,
      value: r.verdict === 'pass' ? 'accepted' : r.verdict === 'unknown' ? 'no answer' : 'refused',
      tone: r.verdict === 'pass' ? 'good' : r.verdict === 'unknown' ? 'warn' : 'critical',
    })));
    [...verdicts.children].forEach((r) => r.classList.add('wrapsub'));
    const good = d.proposals.filter((r) => r.verdict === 'pass');
    if (d.applied?.length) {
      out.append(el('div', 'm-stale ak-ok', `Stored ${d.applied.join(', ')} — live on the collector's next tick.`));
    } else if (good.length) {
      const go = el('button', 'm-chip');
      go.type = 'button';
      go.textContent = `Apply the ${good.length} that were accepted`;
      go.style.cssText = 'margin-top:12px;min-height:40px;padding:9px 16px';
      go.removeAttribute('style'); go.className = 'm-btn primary';
      go.onclick = () => post(true);
      const wrap = el('div');
      wrap.style.cssText = 'display:flex;justify-content:center';
      wrap.removeAttribute('style');
      wrap.append(go);
      out.append(wrap);
    }
  };
  btn.onclick = () => post(false);
}

/* ── Online time ─────────────────────────────────────────────────────────
   The one screen on this app that exists to make somebody pick up a phone.

   It was going to be the fallback — "built for a bigger screen, open the
   desktop version" — and that was the wrong call for this page specifically.
   Every other wide table here is something a reader LOOKS at; this one ends in
   an action, and the action is a phone call to a driver who has not come
   online. The person doing the chasing is holding the phone they would make
   the call on. Sending them to a desktop build to read a number they then type
   by hand is the opposite of what the page is for.

   So the row IS the call. `to` is a tel: link rather than a drill-down, which
   is the only screen here where that is true, and the caption says so — a
   chevron that dials is a surprise unless the page tells you first.

   The three grey states from api/online_routes.js survive the shrink intact.
   A phone has less room to explain, which is exactly why the temptation is to
   drop the reasons and show two colours; a two-colour version of this screen
   would put "LATE" beside a driver Uber was never asked about and send a
   caller to accuse somebody of something that was never measured. The chip
   carries the state's own short word and the sub carries the full sentence. */
/* THE CALL LIST'S 00 · AT A GLANCE (the redesign only).
   ─────────────────────────────────────────────────────────────────────────
   /api/online-time answers far more than the old phone printed: how many of
   the on-time were proved by a trip rather than a timeline, WHICH grey
   states the unjudged are in and how many of them drove anyway, how many
   drove at all out of those allowed to take work, the feed's own clock, and
   the day nobody has been asked about yet. The desktop page prints all of it
   (onlinetime.js renderOnlineTime); the design puts it in the 00 band; the
   operator's rule is that the new UI adds what it has more of. So it is
   added, in the desktop page's words: the sentences themselves are
   onlinetime.js's (notCheckedLine, feedLine, GREY), so the two builds cannot
   drift apart.

   How many came online after the start is the STATEMENT's figure and is not
   repeated as a tile (ruling 7). With no readable start time nothing is
   judged, and the tiles say so rather than printing a zero. The call list
   below keeps its order, its rows and its tel: links. */
function callListGlance(body, statement, d, judged) {
  const t = d.totals || {};
  body.insertBefore(secHead('00', 'At a glance',
    `${dayStr(`${d.day}T12:00:00`)} · ${judged ? `start ${d.expected_start}` : 'no start time'}`), statement);
  const when = d.day === dubaiDay() ? 'today' : 'on this day';
  const worked = t.worked ?? t.drove;
  stats(body, [
    { label: 'Started on time', value: judged ? fmt(t.on_time ?? 0) : '\u2014',
      na: judged ? null : 'no start time to judge against',
      sub: judged
        ? t.on_time_by_trip ? `${fmt(t.on_time_by_trip)} of them known from a booking` : `online by ${d.expected_start}`
        : null },
    { label: 'Not judged', value: judged ? fmt(t.unjudged ?? 0) : fmt(t.people),
      sub: judged
        ? 'each reason is counted below' : 'everyone, for want of a start time' },
    { label: `Took a booking ${when}`, value: fmt(worked),
      sub: `of ${fmt(t.people - (t.cannot_earn || 0))} who could work` },
  ]);
  const unread = notCheckedLine(d);
  if (unread) body.append(el('div', 'm-stale', esc(unread)));
  if (d.feed?.note) body.append(el('p', 'm-cap', esc(feedLine(d))));
}

async function onlineTime(deck, ctx) {
  /* The same localStorage key the desktop page writes. One reader, one
     standard for when the fleet starts — a phone that kept its own copy would
     colour the same morning two different ways depending which screen it was
     read on. */
  const KEY = 'online-time:start';
  const readStart = () => {
    try { return localStorage.getItem(KEY) || '06:00'; } catch { return '06:00'; }
  };
  let start = readStart();
  let day = dubaiDay();
  let only = 'late';

  const head = el('div');
  head.style.cssText = 'display:flex;flex-direction:column;gap:10px';
  deck.append(head);
  const body = el('div');
  deck.append(body);
  /* UBER, ONLINE BY THE HOUR (2026-10-14) — the operator's "show driver online
     by hour on uber". Under the call list, for the same day: how many were
     online in each hour, the busiest hour, the driver-hours, and the way to
     every driver's hours on the desktop page (#online-hours/<day>). Hours past
     the timeline's last run are the live feed's and say so. */
  // A section, not a div: the call list stays the deck's last div, where the
  // page's own tests and its scroll anchor look for it.
  const hoursHost = el('section');
  deck.append(hoursHost);
  const loadHours = async () => {
    hoursHost.innerHTML = '';
    let h;
    try { h = await q('/api/online/hours', { day }); } catch (e) {
      const c = card('Online hours', null); hoursHost.append(c.card);
      failed(c.body, new Error('The hours could not be fetched.')); return;
    }
    if (!ctx.alive()) return;
    const past = (h.hours || []).filter((x) => x.state !== 'future');
    const c = card('Online hours', `Uber accounts online in each hour of ${dayStr(`${day}T12:00:00`)}`);
    hoursHost.append(c.card);
    if (!past.some((x) => x.drivers)) {
      c.body.append(el('p', 'm-cap', esc(h.absent_why ? `Nobody to show: ${h.absent_why}.` : 'No Uber account was online on this day.')));
      return;
    }
    /* Only the hours something measured: an unmeasured hour is null, and
       `|| 0` drew it as an hour with nobody online. */
    c.body.append(spark(past.filter((x) => x.drivers != null).map((x) => x.drivers), { h: 44 }));
    const t = h.totals || {};
    /* The same words and the same split as the desktop page: the hours Uber has
       confirmed and the ones only the live feed has. */
    const h1 = (v) => Number(v).toFixed(1);
    rows(c.body, [
      { title: 'Peak hour', value: t.peak_drivers ? `${String(t.peak_hour).padStart(2, '0')}:00` : '\u2014',
        sub: t.peak_drivers ? `${fmt(t.peak_drivers)} accounts online` : 'nobody online' },
      { title: 'Uber accounts online', value: fmt(t.drivers), sub: 'a person with two accounts counts twice' },
      { title: 'Online Hours', value: t.online_h == null ? '\u2014' : `${h1(t.online_h)} h`, sub: t.provisional_h > 0
        ? `${h1(t.confirmed_h ?? 0)} confirmed + ${h1(t.provisional_h)} provisional`
        : t.confirmed_h == null ? 'none of it is confirmed yet' : t.provisional_h === 0 ? 'all confirmed by Uber' : 'added up over every account' },
      { title: 'Utilization', value: t.utilization_pct == null ? '\u2014' : `${t.utilization_pct}%`, sub: t.utilization_pct == null
        ? (t.confirmed_h == null ? 'no hour of this day is confirmed yet' : 'nobody was online in the confirmed hours') : 'of the confirmed hours were on a trip' },
      { title: 'Every hour, every driver', sub: 'on the full page', value: '\u203a', to: `#online-hours/${day}` },
    ]);
  };

  const ctrl = el('div');
  ctrl.style.cssText = 'display:flex;gap:10px;align-items:center;flex-wrap:wrap';
  const dayIn = el('input'); dayIn.type = 'date'; dayIn.value = day; dayIn.className = 'm-inp';
  const startIn = el('input'); startIn.type = 'time'; startIn.value = start; startIn.className = 'm-inp';
  const lab = (t, node) => {
    const w = el('label');
    w.style.cssText = 'display:flex;gap:6px;align-items:center;flex:1;min-width:0';
    w.append(el('span', 'm-cap', esc(t)), node);
    return w;
  };
  ctrl.append(lab('Day', dayIn), lab('Start', startIn));
  head.append(ctrl);

  const FILTERS = [
    { id: 'late', label: 'Call list' },
    { id: 'grey', label: 'Not judged' },
    { id: 'all', label: 'Everyone' },
  ];
  seg(head, FILTERS, only, (id) => { only = id; paint(); });

  let d = null;
  let gen = 0;

  const paint = () => {
    if (!d) return;
    body.innerHTML = '';
    const t = d.totals;
    /* Same rule as the desktop tiles: with no readable start time there is no
       verdict, and "Nobody is late" is a claim rather than an absence. The
       phone is the shell where that matters most — this lede is often the only
       line read. */
    const judged = d.expected_start != null;
    const statement = lede(body, {
      claim: !d.rows.length ? 'No driver with an Uber account on this day' : !judged ? 'Nobody can be judged yet'
        : (t.late
          ? `${t.late} ${t.late === 1 ? 'driver' : 'drivers'} came online after ${d.expected_start}`
          : `Nobody came online after ${d.expected_start}`),
      /* The grey count rides in the lede and not only in the list, because a
         reader who filters to "Call list" and sees three rows must not conclude
         that three is the whole problem when four more were never measured. */
      sub: !judged
        ? (d.start_why || 'No start time is set.')
        : `${fmt(t.on_time || 0)} started on time`
          + (t.unjudged ? ` · ${fmt(t.unjudged)} not judged` : '')
          + ` · ${fmt(t.people || 0)} drivers with an Uber account`,
      tone: !judged || !d.rows.length ? null : (t.late ? 'bad' : 'good'),
    });
    callListGlance(body, statement, d, judged);
    /* The same groups as the full page's table, one line each: every driver
       with an Uber account once, so the tiles' three sets of people meet. */
    const groupsCard = () => {
      const { card: gc, body: gb } = card('Every driver, counted once', `${fmt(t.people)} with an Uber account`);
      rows(gb, startGroups(d).map((g) => row({ title: g.g, sub: g.m, value: fmt(g.n) })));
      body.append(gc);
      const notes = [
        (t.worked ?? t.drove) > t.drove ? `${fmt((t.worked ?? t.drove) - t.drove)} took bookings on another channel only.` : '',
        judged && t.unjudged_but_worked ? `${fmt(t.unjudged_but_worked)} not judged did take a booking, but after ${d.expected_start}. That does not make them late.` : '',
      ].filter(Boolean).join(' ');
      if (notes) gb.append(el('p', 'm-cap', esc(notes)));
    };

    /* Worst first. The endpoint returns the roster in its own order and the
       desktop table re-sorts on the client; the phone has no column headers to
       sort by, so the order it is given IS the order, and the order a call
       list wants is the person who is furthest behind. Absences sort last
       rather than as zero — the same rule every table in ui.js follows. */
    const worstFirst = (a, b) => (b.minutes_late ?? -Infinity) - (a.minutes_late ?? -Infinity);
    const late = d.rows.filter((r) => r.late === true).sort(worstFirst);
    const grey = d.rows.filter((r) => r.late == null);
    const shown = only === 'late' ? late
      : (only === 'grey' ? grey : [...late, ...d.rows.filter((r) => r.late === false).sort(worstFirst), ...grey]);
    if (!shown.length) {
      /* An empty call list has TWO causes and they are opposite: everybody
         beat the start time, or there is no start time to beat. This read
         "Everyone measured on 2026-09-09 was online by null" — a claim that
         nobody was late, on a day nothing had been judged, with the missing
         time printed as the word null. */
      empty(body, only === 'late' ? (judged ? 'Nobody to call' : 'Nobody to call yet')
        : 'Nothing here',
        only !== 'late' ? 'No driver is in this state on this day.'
          : (!d.rows.length ? 'No driver with an Uber account is on record for this day.'
            : judged ? `Everyone measured on ${dayStr(`${d.day}T12:00:00`)} was online by ${d.expected_start}.`
            /* The lede two inches above already carries start_why in full.
               Repeating it here is the same sentence twice on a 402px screen. */
            : 'Set a start time above, as HH:MM, to see who came online after it.'));
      groupsCard();
      return;
    }

    const { card: c, body: cb } = card(
      only === 'late' ? 'Call list' : (only === 'grey' ? 'Not judged' : 'Everyone'),
      'Tap a row to call. Where there is no time, the reason is shown.');
    body.append(c);
    rows(cb, shown.map((r) => {
      const grey = r.late == null;
      const where = r.where?.area || null;
      /* The test here looked for "?" or "unknown" in a sentence that contains
         neither, so a car nobody saw the driver in was printed as theirs. */
      const car = r.plate ? `${r.plate}${probableCar(r) ? ' (probable)' : ''}` : null;
      /* The first booking on ANY channel, as the full page shows: this read
         Uber's own first trip, blank for everybody who worked elsewhere. */
      const first = r.worked_first_local || r.first_trip_local;
      return row({
        title: r.name || r.driver_ext_id || '?',
        name: r.name || '?',
        photo: r.picture_url || null,
        /* Car, place and first trip — the three things the caller is asked
           next. The reason sentence comes last and only when there is one,
           so a normal row stays one line. */
        sub: [car, where, first ? `first booking ${first}${r.worked_first_local ? ` ${sourceLabel(r.worked_first_platform)}` : ''}` : null]
          .filter(Boolean).join(' · ') || 'nothing else known about this day',
        value: onlineWords(r),
        tone: grey ? null : (r.late ? 'bad' : null),
        note: grey ? null : (r.late ? `${startWords(r)} after ${d.expected_start}` : startWords(r)),
        to: r.phone ? `tel:${dialable(r.phone)}` : null,
      });
    }));
    /* ONE LINE PER DISTINCT STATE, not one line for the list.
       ─────────────────────────────────────────────────────────────────────
       This printed the FIRST grey row's `online_why` under the whole list,
       which on the "Cannot judge" filter meant three drivers in three
       different states — never asked, not in yet, already on — sat above a
       single sentence explaining only the first of them. A reader takes a
       sentence under a list as being about the list. That is the house rule's
       exact failure: not an absent reason but a reason that is not the true
       one, which is worse, because it is believed.

       The word each row carries is the key, so the line and the chip cannot
       drift apart. */
    const reasons = new Map();
    for (const r of shown) {
      if (r.late == null && r.online_why && !reasons.has(r.online_basis)) {
        reasons.set(r.online_basis, r.online_why);
      }
    }
    for (const [basis, why] of reasons) {
      cb.append(el('p', 'm-cap', `${GREY[basis] || basis} — ${why}`));
    }
    /* Somebody with no number cannot be chased from here at all, and that is
       a roster gap the operations team can close — so it is stated, not left
       as a row that quietly does nothing when tapped. */
    const noPhone = shown.filter((r) => !r.phone).length;
    if (noPhone) {
      cb.append(el('p', 'm-cap',
        `${noPhone} of these ${shown.length} ${noPhone === 1 ? 'has' : 'have'} no phone number `
        + 'on file and cannot be called from here.'));
    }
    groupsCard();
  };

  const load = async () => {
    const mine = ++gen;
    body.innerHTML = '';
    skeleton(body, 5);
    try {
      /* q(path, extra) builds `path?<params>` — the query string is ITS job.
         Passing a path that already carried one produced
         `/api/online-time?day=..&start=..?from=..`, so `start` arrived with a
         `?from=` glued to it, failed the HH:MM validation, and the page
         rendered "Against null" and judged nobody. It looked like an empty
         day rather than a broken call, which is the dangerous kind of wrong
         on a page whose job is to produce a call list. */
      d = await q('/api/online-time', { day, start });
    } catch (e) {
      if (mine !== gen || !ctx.alive()) return;
      body.innerHTML = '';
      return failed(body, e);
    }
    if (mine !== gen || !ctx.alive()) return;
    paint();
  };

  dayIn.onchange = () => { day = dayIn.value || dubaiDay(); load(); loadHours(); };
  startIn.onchange = () => {
    start = startIn.value || '06:00';
    try { localStorage.setItem(KEY, start); } catch { /* private window */ }
    load();
  };
  loadHours();
  await load();
}

/* ── the fallback ───────────────────────────────────────────────────────
   A route this app has no screen for still has to resolve: an address someone
   sent to a phone must not dead-end. A driver or vehicle SUB-page renders the
   real desktop module, which exports its renderer and is styled by app.css;
   the rest are pages built around a wide table, and the honest answer for
   those is the desktop build, one tap away and returning to this address. */
/* ── Where cars wait (#optimise) ────────────────────────────── */
/* The desktop page's own order, for a phone: the median wait first, then
   WHERE cars stand and WHEN it is worth being online, as two ranked lists.
   Its names are the desktop's (terms.js), its best and weakest hours come off
   the one rule (hourrates.js), and "a month" is gone from the gain: it was
   printed under whatever window was chosen (side stage, 2026-12-25). */
async function optimise(deck, ctx) {
  skeleton(deck, 4);
  const [opt, bal] = await Promise.all([
    q('/api/optimise').catch((e) => ({ error: e.message })),
    q('/api/supply/balance').catch(() => null),
  ]);
  if (!ctx.alive()) return;
  deck.innerHTML = '';
  if (opt?.error) { failed(deck, new Error(opt.error)); return; }

  const T = bal?.covered ? bal.totals : null;
  const gain = medianGain(bal?.cells);
  const rated = (bal?.cells || []).filter((c) => n(c.online_h) >= RANK_FLOOR_H && n(c.jobs_per_online_h) != null)
    .sort((a, b) => n(b.jobs_per_online_h) - n(a.jobs_per_online_h));
  const med = opt.median_wait_overall;

  const statement = lede(deck, {
    claim: med != null ? `After a drop-off, a car waits more than ${med} minutes half of the time`
      : 'No area and hour has three waits of up to four hours, so there is no wait to state',
    sub: T && T.idle_pct != null
      ? `On Uber, ${fmt(n(T.idle_pct))}% of online hours were idle: ${fmt(n(T.on_job_h))} of ${fmt(n(T.online_h))} hours went on a trip.`
      : 'No online time was collected for this window, so idle time cannot be told from time off.',
  });

  /* THE REDESIGN: 00 heads the statement, and the tiles are two columns with
     the lead figure across the row — three to a row at 390px gave each figure
     110px, and "+1,234" at a display size does not fit that. */
  stats(deck, [
    { label: OPS.MEDIAN_WAIT, value: med != null ? `${med} min` : '\u2014', sub: `${fmt(opt.handovers)} waits, per car` },
    { label: OPS.CAR_WAIT, value: opt.handovers ? `${fmt(opt.idle_h_between_jobs)} h` : '\u2014', sub: 'gaps up to 4 hours' },
    { label: 'Bookings gained', value: gain.bookings >= 1 ? `+${fmt(Math.round(gain.bookings))}` : '\u2014',
      sub: gain.bookings >= 1 ? 'if weaker hours reached the median rate'
        : gain.median != null ? 'no hour is below the median rate' : !bal ? 'the online time did not load' : !T ? 'no online time was collected' : 'no hour has more than five online hours each time' },
  ], false, { hero: true });
  deck.insertBefore(secHead('00', 'At a glance', WINDOW_NOTE()), statement);

  const body = el('div');
  const bar = el('div');
  deck.append(bar, body);
  const at = (r) => `${D3M[r.dow]} ${String(r.h).padStart(2, '0')}:00`;

  const hours = () => {
    body.innerHTML = '';
    if (!rated.length) {
      empty(body, 'No hour has enough online time to rank',
        'Online time has to be collected before an hour can be judged.');
      return;
    }
    const line = (r) => ({
      title: at(r),
      sub: `${fmt(Math.round(n(r.online_h)))} hours online · ${fmt(n(r.jobs))} ${n(r.jobs) === 1 ? 'booking' : 'bookings'}`,
      value: n(r.jobs_per_online_h).toFixed(2),
      note: 'per online hour',
    });
    const c = card('Best hours to be online',
      'Bookings per online hour on Uber: a rate, so a quiet hour with two drivers can beat a busy one with twenty.');
    body.append(c.card);
    rows(c.body, rated.slice(0, 12).map(line));
    if (gain.median != null) c.body.append(el('p', 'm-cap', `Half of the hours of the week are below ${gain.median.toFixed(2)}.`));
    const w = card('Weakest hours with drivers online', 'The other end of the same list: hours to move drivers out of.');
    body.append(w.card);
    rows(w.body, [...rated].reverse().slice(0, 6).map(line));
  };

  const places = () => {
    body.innerHTML = '';
    const waits = opt.waits || [];
    if (!waits.length) {
      empty(body, 'No wait to list',
        'An area and hour is listed from its third wait: a drop-off, then the same car\u2019s next request within four hours.');
      return;
    }
    const top = waits.slice(0, 15);
    const c = card('Longest waits, by area and hour', 'Each car followed from a drop-off to its next request.');
    body.append(c.card);
    rows(c.body, top.map((r) => ({
      title: areaName(r.area) + (r.charging_site ? ' \u00b7 near a charger' : ''),
      sub: `${at(r)} · ${fmt(n(r.handovers))} ${n(r.handovers) === 1 ? 'wait' : 'waits'}`,
      value: `${fmt(Math.round(n(r.idle_h)))} h`,
      note: `median ${fmt(n(r.median_wait_min))} min`,
    })));
    const idle = top.reduce((a, r) => a + (n(r.idle_h) || 0), 0);
    c.body.append(el('p', 'm-cap',
      `These ${top.length} hold ${fmt(Math.round(idle))} of the ${fmt(opt.idle_h_between_jobs)} hours waited `
      + `(${Math.round((idle / Math.max(1, n(opt.idle_h_between_jobs))) * 100)}%)`
      + (opt.totals?.waits > top.length ? `, of ${fmt(opt.totals.waits)} areas and hours with a wait.` : '.')));
    if ((opt.charging_sites || []).length) {
      c.body.append(el('p', 'm-cap',
        `Near a charger: ${opt.idle_h_at_charging_sites != null ? `at most ${fmt(opt.idle_h_at_charging_sites)} hours ` : 'some of the hours '}`
        + `${opt.idle_h_charging_pct != null ? `(${opt.idle_h_charging_pct}%) ` : ''}`
        + `followed a drop-off in an area with one (${opt.charging_sites.join(' and ')}). It is matched on the address, `
        + 'so some of that time is charging and not waiting.'
        + ((opt.charging_aliases || []).length
          ? ` ${opt.charging_aliases.map((a) => `${a.site} is written `
            + `${a.written.map((x) => `\u201c${x}\u201d`).join(' and ')}`).join('; ')}.`
          : '')));
    }
    if (opt.empty_arrival_pct != null) {
      c.body.append(el('p', 'm-cap',
        `${opt.empty_arrival_pct}% of bookings with a known area (${fmt(opt.empty_arrivals)} of ${fmt(opt.placed_bookings)}) were more than the cars `
        + 'that had finished a trip there in the hour before.'));
    }
  };

  let tab = 'places';
  seg(bar, [{ id: 'places', label: 'Where' }, { id: 'hours', label: 'When' }], tab, (id) => {
    tab = id;
    (id === 'hours' ? hours : places)();
  });
  places();
}

async function fallback(deck, ctx) {
  const { view, param, sub } = ctx;
  const box = el('div', 'm-fallback');
  deck.append(box);
  if ((view === 'driver' || view === 'vehicle') && param) {
    skeleton(box, 3);
    try {
      const mod = view === 'driver' ? await import('../driver.js') : await import('../vehicle.js');
      if (!ctx.alive()) return;
      box.innerHTML = '';
      await (view === 'driver'
        ? mod.renderDriver(box, param, sub || 'overview')
        : mod.renderVehicle(box, param, sub || 'overview'));
    } catch (e) {
      if (!ctx.alive()) return;
      box.innerHTML = '';
      failed(box, e);
    }
    return;
  }
  empty(box, 'Built for a bigger screen',
    'This view is a wide table, and squeezing it onto a phone would lose the row you are reading.');
  /* Under the skin the one way on from here is the house's full-width 48px
     button, left under the sentence that explains it, as on Credentials —
     not a 44px chip floating in the middle of the screen, which is the
     form the redesign gives a FILTER. Same words, same address. */
  const b = el('button', 'm-btn');
  b.type = 'button';
  b.textContent = 'Open it on the desktop version';
  b.onclick = () => { location.href = `/?ui=desktop#${[view, param, sub].filter(Boolean).join('/')}`; };
  const wrap = el('div');
  wrap.append(b);
  deck.append(wrap);
}

/* ── below target, and a watch list followed (../lowperf.js) ────────────
   The desktop page's list as cards: grouped by how far below target, each
   person's share of their target, what they are short by, their days off and
   how their own share moved between the last two whole weeks.
   The grid and the written lines stay on the desktop: a fortnight of numbers
   across 390 pixels is the wide table this app exists not to squeeze. What
   travels (2026-10-19): the count of each measured cause at the top, and per
   person the two averages a day — active (a day off as nothing) and driven —
   and the causes they carry, in words. */
const LP_CAUSE = { days_off: 'days off', short_days: 'short days', low_rate: 'low revenue per hour on trip', late_start: 'late starts', few_trips: 'few trips', abandons: 'driver cancellations after accepting' };
/* Their OWN change first, the arrow on it (lowperf.js trendCell). */
const lpMove = (t) => (!t?.verdict ? (/provisional/.test(t?.why || '') ? 'last week provisional' : 'too few days to judge')
  : `${{ improving: '▲ ', slipping: '▼ ', steady: '' }[t.verdict]}${lpPts(t.change)} last week`);
const lpPct = (v) => (v == null ? '—' : `${fmt(v, 1)}%`);
async function lowPerformers(deck, ctx) {
  const r = parseParam(ctx.param === 'month' ? null : ctx.param, ctx.sub);
  const top = el('div');
  deck.append(top);
  chips(top, [{ id: 'hide', label: 'Hide hotel-only' }, { id: 'mostly', label: 'Hide mostly hotel' }, { id: 'show', label: 'Everyone' }],
    r.hotel, (h) => { location.hash = pageHref({ ...r, hotel: h }); });
  const list = el('div');
  deck.append(list);
  skeleton(list, 5);
  const [v, lists] = await Promise.all([api(listUrl(r)).catch((e) => ({ _err: e })), api('/api/lowperf/watch').catch(() => ({ lists: [] }))]);
  if (!ctx.alive()) return;
  list.innerHTML = '';
  if (v._err) { failed(list, v._err); return; }
  if (v.why) { empty(list, 'Nothing to judge yet', v.why); return; }
  const rowsIn = v.rows || [];
  const span = lpSpan(v.from, v.to);
  lede(list, { claim: `${fmt(rowsIn.length)} of ${fmt(v.totals.population)} drivers are below their Gross Revenue target`,
    sub: `${span} · ${HOTEL_WORD[v.hotel]} · on-target drivers at ${lpPct(v.yardstick?.rest?.pct)}`, tone: rowsIn.length ? 'critical' : null });
  const band = (k) => rowsIn.filter((x) => x.band === k);
  stats(list, [
    { label: 'Under half', value: fmt(band('lt50').length) },
    { label: 'Half to 80%', value: fmt(band('lt80').length) },
    { label: '80% or more', value: fmt(band('lt100').length) },
  ], true);
  const causes = (v.cause_rules || []).filter((c) => v.totals.causes?.[c.key]);
  if (causes.length) {
    const c = card('Why below target', `against the median of the ${fmt(v.medians?.people ?? 0)} on-target drivers`);
    rows(c.body, causes.map((x) => row({ title: x.label, sub: x.rule, value: fmt(v.totals.causes[x.key]) })));
    list.append(c.card);
  }
  for (const [k, title] of [['lt50', 'Under half of target'], ['lt80', 'Half to 80% of target'], ['lt100', '80% of target or more']]) {
    const b = band(k);
    if (!b.length) continue;
    const c = card(title, `${fmt(b.length)} ${b.length === 1 ? 'driver' : 'drivers'}`);
    rows(c.body, b.map((x) => row({ title: x.name || '(withheld)',
      sub: `${lpPct(x.gross_pct)} of target${x.days_off ? ` · ${fmt(x.days_off)} ${x.days_off === 1 ? 'day' : 'days'} off` : ''} · ${lpMove(x.trend)}`
        + `${x.avg_active != null ? ` · ${money(x.avg_active)} per day available${x.avg_driven != null ? `, ${money(x.avg_driven)} per day worked` : ''}` : ''}`
        + `${Object.keys(x.causes || {}).length ? ` · ${Object.keys(x.causes).map((k2) => LP_CAUSE[k2] || k2).join(', ')}` : ''}`,
      value: x.gross_short ? `▼ ${money(x.gross_short)}` : '—', tone: 'critical', to: x.driver_ext_id ? href('driver', x.driver_ext_id) : undefined })));
    list.append(c.card);
  }
  if (v.left_out?.length) list.append(el('p', 'm-cap', `Not counted: ${v.left_out.map((d) => d.label).join(', ')} — a day is judged once every channel has delivered it and its fares are in.`));
  const ls = (lists?.lists || []);
  if (ls.length) {
    const c = card('Watch lists', 'saved on a day, followed from then on');
    rows(c.body, ls.map((l) => row({ title: l.name, sub: `saved ${lpDay(l.saved_day)} · ${fmt(l.members)} people`, value: '›', to: href('watchlist', String(l.id)) })));
    list.append(c.card);
  }
}
async function watchList(deck, ctx) {
  if (!ctx.param) { location.hash = href('low-performers'); return; }
  skeleton(deck, 4);
  const w = await api(watchUrl(ctx.param, parseSpans(ctx.sub))).catch((e) => ({ _err: e }));
  if (!ctx.alive()) return;
  deck.innerHTML = '';
  if (w._err) { failed(deck, w._err); return; }
  const ch = (x) => (x == null ? '' : ` (${x >= 0 ? '+' : '−'}${fmt(Math.abs(x), 1)} points)`);
  lede(deck, { claim: w.watch.name, sub: `saved ${lpDay(w.watch.saved_day)} · ${w.rows.length} people · the list ${lpPct(w.list.a.pct)} → ${lpPct(w.list.b.pct)}${ch(w.list.change)}, everyone else ${lpPct(w.rest.a.pct)} → ${lpPct(w.rest.b.pct)}` });
  stats(deck, [
    { label: 'Up 10 points or more', value: fmt(w.moves.improving) },
    { label: 'Steady', value: fmt(w.moves.steady) },
    { label: 'Down 10 points or more', value: fmt(w.moves.slipping) },
  ], true);
  const c = card(`${w.a.label} → ${w.b.label}`, 'each driver’s own % of target');
  rows(c.body, w.rows.map((x) => row({ title: x.name || '(withheld)', sub: `${lpPct(x.a.pct)} → ${lpPct(x.b.pct)}`,
    value: x.move?.verdict ? `${{ improving: '▲ ', slipping: '▼ ', steady: '' }[x.move.verdict]}${lpPts(x.move.change)}` : '—', tone: x.move?.verdict === 'slipping' ? 'critical' : null,
    to: x.driver_ext_id ? href('driver', x.driver_ext_id) : undefined })));
  deck.append(c.card);
  if (w.missing.length) deck.append(el('p', 'm-cap', `${w.missing.length} saved ${w.missing.length === 1 ? 'person was' : 'people were'} not found on any day shown.`));
}

/* ── the garage's pages (docs/GARAGE-PLAN.md) ────────────────────────────
   Off the road and one visit are the desktop's own modules, laid out for a
   phone's width and a thumb: the form a person fills in beside the car must
   be the form the office sees, so it is one form. Fetched when opened. */
const ownPage = (load) => async (deck, ctx) => {
  const box = el('div', 'm-fallback');
  deck.append(box);
  skeleton(box, 3);
  const draw = await load();
  if (!ctx.alive()) return;
  const d = await draw(box, ctx.param, ctx.sub);
  if (d?.title && ctx.alive()) ctx.setTitle(d.title);
};
const offRoad = ownPage(async () => (await import('../offroad.js')).renderOffRoad);
const garageVisit = ownPage(async () => (await import('../garagevisit.js')).renderGarageVisit);
/* The map and one car's day of Fleet right now; the list has a screen here. */
const rightNowMap = ownPage(async () => (await import('../rightnow.js')).renderRightNow);
const accidentsPage = ownPage(async () => (await import('../accidents.js')).renderAccidents);
const accidentPage = ownPage(async () => (await import('../accidents.js')).renderAccident);
const garagePage = ownPage(async () => (await import('../garage.js')).renderGarage);
/* The cost book's forms (docs/MASTER-PLAN.md Stage 3), the same way. */
const recordCost = ownPage(async () => (await import('../recordcost.js')).renderRecordCost);
const monthlyTotals = ownPage(async () => (await import('../monthlytotals.js')).renderMonthlyTotals);
const salikStatement = ownPage(async () => (await import('../salikstatement.js')).renderSalikStatement);
const missingPage = ownPage(async () => (await import('../missing.js')).renderMissing);
/* An unauthorized trip as a case, the money for it and the month's result
   (docs/COMPANY-SYSTEM-PLAN.md 5A): a supervisor decides at the car. */
const toReview = ownPage(async () => (await import('../to_review.js')).renderToReview);
const moneyRecovered = ownPage(async () => (await import('../recovered.js')).renderMoneyRecovered);
const recoveredTrip = ownPage(async () => (await import('../recovered.js')).renderRecoveredTrip);
const teslaHealth = ownPage(async () => (await import('../carhealth.js')).renderCarHealth);

export const SCREENS = {
  today, money: moneyScreen, people, fleet, live, safety, unauthorized, sources, more,
  corporate, analyst, credentials, optimise, trips: tripsScreen, fallback,
  'online-time': onlineTime, payouts,
  'low-performers': lowPerformers, watchlist: watchList,
  /* The one screen here that WRITES. See its own block comment. */
  deposits,
  /* Every car's charging, yesterday and today (CCD, 2026-12-14). */
  charging,
  'off-road': offRoad,
  'garage-visit': garageVisit,
  garage: garagePage,
  accidents: accidentsPage,
  accident: accidentPage,
  'car-health': teslaHealth,
  'record-cost': recordCost, 'monthly-totals': monthlyTotals, 'salik-statement': salikStatement, missing: missingPage,
  'to-review': toReview,
  'money-recovered': moneyRecovered,
  'recovered-trip': recoveredTrip,
  /* A driver or vehicle with no sub-page gets the phone screen; a sub-page
     (`#driver/x/earnings`) is a desktop tab and goes to the fallback, which
     renders the real module. Decided in render() rather than here, because a
     route table cannot see whether `sub` is set. */
  driver, vehicle,
  /* The desktop's own addresses, so a link that predates this app still lands
     somewhere sensible rather than on the fallback. */
  target: today, overview: today, drivers: people, vehicles: fleet, finance: moneyScreen,
  unit: moneyScreen, settlement: moneyScreen, revenue: moneyScreen,
};

/* ── cash handed in ─────────────────────────────────────────────────────
   ═══════════════════════════════════════════════════════════════════════════
   THE ONE SCREEN IN THIS APP THAT WRITES. Everything else here answers a
   question; this records an event, and it is on the phone because that is
   where the event happens — a supervisor takes notes from a driver at the car,
   in a basement car park, one-handed.

   So the order is the order of the handover and not the order of the data
   model: who it came from, how much, a photograph, save. The supervisor names
   themselves once and it sticks, because somebody working through five drivers
   should not re-pick it five times — and re-picking per entry is how an audit
   column fills with whoever was last in the list.

   ── WHY IT IS NOT THE DESKTOP FORM NARROWED ──────────────────────────────
   The desktop screen is a worklist with a form beside it: who is carrying the
   most, what is already recorded, and the next receipt off the pile. Here
   there is no pile. There is one driver in front of you, and the only list
   that matters is the one you are searching to find them. Same rules, from
   ../deposit_core.js; different question.

   ── AND THE CAMERA IS IN THE FLOW, NOT BESIDE IT ─────────────────────────
   `capture="environment"` opens the rear camera directly rather than a file
   picker. The compressor then runs on this device: api/server.js is a 512MB
   instance serving every page in the product, and decoding a twelve-megapixel
   image there to resize it is how it dies. It also means the bytes crossing a
   car-park connection are the compressed ones, which is the difference between
   a save that completes and one that times out with the cash already handed
   over. */
let PHONE_SUP = null;

async function deposits(deck, ctx) {
  skeleton(deck, 3);
  /* THE ROSTER, not the people who already carry a balance. Exposure reads
     `driver`, which is empty until somebody records an entry — so this search
     found nobody on a fresh ledger and the supervisor standing at the car
     could not record the handover that would have created the first person.
     loadPeople() is the desktop's read too, for the reason the header of
     ../deposit_core.js gives: one rule, not two. */
  const d = await loadPeople();
  if (!ctx.alive()) return;
  deck.innerHTML = '';
  if (!d.ok) { failed(deck, new Error(d.error)); return; }

  const people = (d.people || []).filter((p) => p.name);

  /* ── THE ARKIV SKIN: the same five steps, and each state says how bad it is ──
     The redesign keeps this screen's order, its fields, its targets and its
     two buttons exactly (UI-REDESIGN-PLAN.md, "Phone PWA — redesign": the
     same steps in the same order, numbered 01–05 as ruled sections — the
     numbers are the deck's counter, arkiv-m.css §3, so nothing here counts).
     What it adds is the one thing the old form could not say: HOW MUCH a
     line under a field matters. The old phone paints every one of them the
     same red — "Write a note." and a save the server refused look alike —
     and paints "Nothing is recorded yet.", the line that must not be missed
     with the cash already handed over, in the same grey as a file size.

     Under the skin each state line carries a TONE, drawn as ruling 1's dot:
       warn  (hollow) the form is not finished — a field missing, an amount
             that is not money, a photograph that could not be read — or
             the check has passed and NOTHING IS RECORDED YET;
       crit  (solid)  the server refused the receipt or the entry, or the
             save failed: the cash is in hand and the ledger does not say so;
       ok    (good)   "Recorded.", the server's own word that it holds it.
     The words stay ink either way (never red words), and are the old
     screen's words, unchanged. Only under the token: the old phone's lines
     keep their one red, byte for byte. */
  const tone = (node, t) => {
    if (t) node.dataset.tone = t; else delete node.dataset.tone;
  };

  /* ── who is recording, once ─────────────────────────────────────────── */
  if (defaultRecorder()) PHONE_SUP = defaultRecorder();
  const whoCard = card('Recorded by', defaultRecorder()
    ? 'you are signed in, so the entry is recorded as you'
    : 'the name that goes on the entry');
  const supChips = chips(whoCard.body,
    recorders().map((x) => ({ id: x, label: recorderLabel(x) })),
    PHONE_SUP, (id) => {
      PHONE_SUP = id;
      [...whoCard.body.querySelectorAll('.m-chip')].forEach((c) => c.classList.toggle('on',
        c.textContent.toLowerCase() === String(recorderLabel(id)).toLowerCase()));
      state1.textContent = '';
      tone(state1, '');
    });
  /* Marks these as controls rather than filters — see m.css. */
  supChips.classList.add('m-supervisors');
  deck.append(whoCard.card);

  /* ── who it came from ───────────────────────────────────────────────── */
  const fromCard = card('From', 'a driver, picked — never a typed name');
  let chosen = null;
  const hits = el('div', 'm-picklist');
  const chosenLine = el('div', 'm-picked');
  chosenLine.style.display = 'none';
  const input = search(fromCard.body, 'Search a driver…', (term) => {
    hits.innerHTML = '';
    if (!term || term.length < 2) return;
    const t = term.toLowerCase();
    /* SEARCHED BY NAME, CHOSEN BY ROW. Two people can share a name — that is
       exactly the case api/identity_map.js refuses to fold — so the button
       carries the candidate object rather than looking one up by its text
       afterwards, and the hit line says which account it is so a supervisor
       looking at two identical names can tell them apart. */
    people.filter((p) => p.name.toLowerCase().includes(t)).slice(0, 8).forEach((p) => {
      const b = el('button', 'm-pick', esc(p.name)
        + (p.on_the_ledger ? '' : ' <span class="m-pickhint">new</span>')
        + (p.ext_id ? ` <span class="m-pickhint">${esc(p.platform || '')} ${esc(p.ext_id)}</span>` : ''));
      b.type = 'button';
      b.onclick = () => choose(p);
      hits.append(b);
    });
  });
  function choose(p) {
    chosen = p;
    hits.innerHTML = ''; input.value = '';
    chosenLine.style.display = '';
    chosenLine.innerHTML = `<strong>${esc(p.name)}</strong><span>${p.on_the_ledger
      ? `${p.accounts} account${p.accounts === 1 ? '' : 's'} · a deposit reduces what they `
        + 'hold whichever one it is entered against'
      : `on the ${esc(p.platform || 'platform')} roster as ${esc(p.ext_id || '')} · nothing has `
        + 'been recorded against them yet, so this opens their record'}</span>`;
    say('');
  }
  fromCard.body.append(hits, chosenLine);

  /* ── COLLECT TODAY (docs/WHERE-THE-MONEY-PLAN.md, Phase 2) ──────────────
     The drivers holding more than AED 99 of this month's cash, oldest cash
     first — the list the supervisor works from at the cars. A tap picks the
     driver and fills in what they hold; the photograph and the two-step save
     below are unchanged. Read from /api/money/cash-held, the one answer to
     "how much cash do drivers hold" (api/cash_held.js), over the same last 30
     days as Record › Cash hand-in, so the phone and the desk agree. */
  /* Under the Arkiv skin only: the classic phone is kept byte for byte
     (test/phone_classic.test.mjs), and a new card is a new look. */
  const collectCard = card('Collect today', 'over AED 99 held from the last 30 days, oldest first');
  /* LAST in the deck, after the save: the five steps keep their places and
     their numbers, and a tap here fills steps 02–03 and scrolls to them. */
  if (collectCard) api('/api/money/cash-held').then((w) => {
    if (!ctx.alive()) return;
    const due = (w.people || []).filter((x) => x.with_driver > 99)
      .sort((a, b) => (b.days_held ?? -1) - (a.days_held ?? -1)).slice(0, 12);
    if (!due.length) { collectCard.body.append(el('div', 'm-fieldnote', 'Nobody holds more than AED 99 from the last 30 days.')); return; }
    for (const x of due) {
      const b = el('button', 'm-collect', `${esc(x.name || 'Driver')} <span class="m-pickhint">${esc(aed(x.with_driver) || '')}`
        + `${x.oldest_open_day ? ` · since ${esc(dayStr(x.oldest_open_day))}` : ''}</span>`);
      b.type = 'button';
      b.onclick = () => {
        const p = people.find((y) => String(y.person_id) === String(x.person_id))
          || { person_id: x.person_id, name: x.name, accounts: null, on_the_ledger: true };
        choose(p);
        amt.value = Number(x.with_driver).toFixed(2);
        amt.oninput?.();
        amtCard.card.scrollIntoView?.({ block: 'center' });
      };
      collectCard.body.append(b);
    }
  }).catch(() => { if (ctx.alive()) collectCard.body.append(el('div', 'm-fieldnote', 'The list of who holds cash could not be read just now.')); });
  deck.append(fromCard.card);

  /* ── how much ───────────────────────────────────────────────────────── */
  const amtCard = card('Amount handed in', null);
  const amt = el('input', 'm-amount');
  amt.type = 'text'; amt.inputMode = 'decimal'; amt.placeholder = 'Type the amount';
  const amtEcho = el('div', 'm-fieldnote');
  amt.oninput = () => {
    const v = parseAmount(amt.value);
    amtEcho.textContent = v == null
      ? (amt.value.trim() ? 'digits, and at most two decimals' : '')
      : aed(v);
    amtEcho.classList.toggle('bad', v == null && !!amt.value.trim());
    tone(amtEcho, v == null && amt.value.trim() ? 'warn' : '');
    say('');
  };
  amtCard.body.append(amt, amtEcho);
  deck.append(amtCard.card);

  /* ── the proof ──────────────────────────────────────────────────────── */
  const picCard = card('Photograph of the receipt', 'compressed on this phone before it is sent');
  const pic = el('input', 'm-file');
  pic.type = 'file'; pic.accept = 'image/*'; pic.setAttribute('capture', 'environment');
  const picNote = el('div', 'm-fieldnote');
  const prev = el('img', 'm-shot'); prev.style.display = 'none';
  let shot = null; let sha = null;
  pic.onchange = async () => {
    shot = null; sha = null; prev.style.display = 'none'; say('');
    const f = pic.files && pic.files[0];
    tone(picNote, '');
    if (!f) { picNote.textContent = ''; return; }
    picNote.textContent = 'Compressing…'; picNote.classList.remove('bad');
    const out = await compress(f);
    if (out.error) {
      picNote.textContent = out.error; picNote.classList.add('bad'); tone(picNote, 'warn'); return;
    }
    shot = out;
    const kb = (v) => `${Math.round(v / 1024)}KB`;
    picNote.textContent = `${kb(out.from)} → ${kb(out.bytes)}`;
    prev.src = URL.createObjectURL(out.blob); prev.style.display = '';
  };
  picCard.body.append(pic, picNote, prev);
  deck.append(picCard.card);

  /* ── the note, and the save ─────────────────────────────────────────── */
  const endCard = card('Note', null);
  const noteIn = el('input', 'm-noteinput');
  noteIn.type = 'text'; noteIn.placeholder = 'For example: cash from 20 to 24 December';
  noteIn.oninput = () => say('');
  const state1 = el('div', 'm-fieldnote');
  const sentence = el('div', 'm-sentence'); sentence.style.display = 'none';
  const check = el('button', 'm-btn', 'Preview');
  const save = el('button', 'm-btn primary', 'Save the hand-in');
  check.type = 'button'; save.type = 'button'; save.disabled = true;
  endCard.body.append(noteIn, state1, sentence, check, save);
  deck.append(endCard.card);

  /* `crit` is the server's refusal, or a failed save, rather than a field
     this form found missing — see the tones above. */
  function say(text, bad = false, crit = false) {
    state1.textContent = text;
    state1.classList.toggle('bad', bad);
    tone(state1, bad ? (crit ? 'crit' : 'warn') : '');
    if (!text) { sentence.style.display = 'none'; save.disabled = true; }
  }
  const missing = () => {
    if (!PHONE_SUP) return 'Say who is recording this.';
    if (!chosen) return 'Pick the driver it came from.';
    if (parseAmount(amt.value) == null) return 'Enter the amount handed in.';
    if (!shot) return 'Take a photograph of the receipt.';
    if (noteIn.value.trim().length < 3) return 'Write a note.';
    return null;
  };
  const payload = () => ({
    /* By id where there is one, by account where there is not — the server
       resolves the second inside the same transaction as the entry. */
    ...personRef(chosen), person_name: chosen.name,
    type_code: 'cash_deposit', amount: parseAmount(amt.value), settles_via: 'cash',
    effective_on: dubaiDay(), entered_by: PHONE_SUP,
    note: noteIn.value.trim(), receipt_sha: sha,
  });

  check.onclick = async () => {
    const bad = missing();
    if (bad) { say(bad, true); return; }
    say('Checking…');
    if (!sha) {
      const up = await putReceipt(shot.blob, PHONE_SUP);
      if (up.error) { say(up.error, true, true); return; }
      sha = up.sha256;
    }
    const out = await submitEntry(payload());
    if (out.error) { say(out.error, true, true); return; }
    /* THE SERVER'S SENTENCE, verbatim. api/ledger_routes.js assembles it so
       this screen and the desktop form cannot describe one entry differently;
       composing a second one here would put that back. */
    sentence.textContent = out.sentence;
    sentence.style.display = '';
    state1.textContent = 'Nothing is recorded yet.';
    state1.classList.remove('bad');
    tone(state1, 'warn');
    save.disabled = false;
  };

  save.onclick = async () => {
    save.disabled = true;
    const out = await submitEntry(payload(), { commit: true });
    if (out.error) { say(out.error, true, true); save.disabled = false; return; }
    sentence.textContent = out.sentence;
    sentence.style.display = '';
    state1.textContent = 'Recorded.';
    state1.classList.remove('bad');
    tone(state1, 'ok');
    amt.value = ''; amtEcho.textContent = ''; noteIn.value = '';
    pic.value = ''; picNote.textContent = ''; prev.style.display = 'none';
    shot = null; sha = null; chosen = null;
    chosenLine.style.display = 'none';
  };
  if (collectCard) deck.append(collectCard.card);
}
