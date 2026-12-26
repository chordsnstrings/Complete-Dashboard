/* #airport — flights landing at Dubai, the fleet's airport trips, and how
   the two move together.
   ───────────────────────────────────────────────────────────────────────
   The operator, 2026-11-16: "add flight details and flights actually
   landing, and how that impacts the airport trips. use api - any free api."

   One Dubai day at a time (the day in the address: #airport/2026-11-15, and
   the airport after it: #airport/2026-11-15/both), read from /api/airport
   (api/airport_routes.js):
     00 at a glance — landings, airport pickups and drop-offs, the
        relationship at its best lag;
     01 hour by hour — landings over airport pickups on the same 24 hours,
        two charts one above the other (two measures, two scales: one axis
        each, never a second axis on one chart);
     02 each hour — the figures and what each landing count rests on;
     03 the impact over a window of days — the correlation at lags 0–3 h,
        pickups per 10 landings, the daily totals, and the caveat;
     04 where the landings came from — OpenSky's estimated origins;
     05 the airport trips by platform;
     † what the page does not know.

   Two sources, never blended without saying so. Landings are OpenSky's
   nightly confirmed list where that UTC day is in; today (until the list
   arrives) they are LIVE ESTIMATES inferred from final approaches, drawn
   hatched and named "live" in every row they touch. An hour neither covers
   has no bar and says why. Airport trips are found by address text, and
   "Airport Rd – Al Garhoud" is a road, not the airport.

   Three things the review of 2026-11-16 corrected (FIX-STATUS FLT-R3):
     · WHOSE BOOKINGS. The head said "the airport trips are the fleet’s,
       both fleets" whatever the answer held. The page sends no fleet (it is
       in NO_FILTER), but the access gate writes a one-fleet reader's fleet
       into ?fleet= (api/access/middleware.js), and the route then counts
       that fleet's bookings only — so for that reader the sentence was
       false. It now says whose bookings the answer counts, from `d.fleet`.
     · THE LEAD. "Pickups follow landings … — r 0.12" claimed a relationship
       r 0.12 does not show: the best lag is the highest r, however small.
       The verb now carries the strength (closely / — / weakly / do not).
     · empty() ESCAPES ITS MESSAGE (charts.js), so a reason passed through
       esc() first was escaped twice: an error carrying "<!DOCTYPE" read
       "&lt;!DOCTYPE". The reasons go to empty() as plain text.

   Rebuilt for the reader, 2026-12-25 (audit, airport 1–9). The page said its
   finding as "r 0.07" and never what it meant for a dispatcher:
     · THE ANSWER FIRST. The band opens with the day's pickups against its
       landings and what the link between them is, in words. The number behind
       the words stays, on the −1 to 1 scale it belongs to.
     · ONE DAY, ONE COUNT. Today's row in the day table was "—" beside a tile
       reading 316: the row now prints the same estimate, marked "est.".
     · A DAY WHOSE LIST LOOKS INCOMPLETE (7–9 December: 111, 90, 77 landings
       where the other days run 349–509) is marked and left out of the
       comparison (api/airport_routes.js LOW_DAY_SHARE).
     · MONEY. What the airport pickups were charged, and what one is worth
       against the fleet's Revenue per Trip — the same fares /api/kpis adds.
     · THE WAIT. The answer took 45–72 s on production. The query behind it
       was reading one table once per landing (fixed in the route); the
       default view is one the server keeps ready (api/warm.js); an answer
       this browser already holds is drawn at once (data.js), now with the
       time it was worked out; and a wait that is still long says what it is
       doing. */
import { el, esc, panel, tableFrom, pill, dayStr, timeStr, glance, glanceBand, bandTiles, verdict,
  absenceBand, pageFoot, countOf, sourceLabel, money, legendHtml, foldRows, dayField } from './ui.js';
import { dubaiDay, dayMonth } from './tz.js';
import { barChart, empty, fmt } from './charts.js';
import { api, href } from './data.js';
import { swr } from './swr.js';
import { fleetLabel, allFleetsLabel } from './access.js';
import { T } from './terms.js';

const HH = (h) => `${String(h).padStart(2, '0')}:00`;
const AIRPORTS = [['dxb', 'OMDB', 'DXB — Dubai International'], ['dwc', 'OMDW', 'DWC — Al Maktoum'], ['both', 'both', 'DXB and DWC']];
const WINDOWS = [14, 28, 60];
const BASIS_WORD = { confirmed: 'Final', live: 'Estimated', absent: 'Not measured', future: '—' };
const pct = (v) => (v == null ? '—' : `${fmt(v, 1)}%`);
/* Why hours have no landings, each reason once with its hours. */
const whyNoLandings = (gaps) => {
  const by = new Map();
  for (const g of gaps) { const w = g.why || 'not measured'; by.set(w, [...(by.get(w) || []), HH(g.hour)]); }
  return [...by].map(([w, hs]) => `${hs.length > 3 ? `${hs[0]} and ${hs.length - 1} more hours` : hs.join(', ')}: ${w}.`).join(' ');
};
/* A day as YYYY-MM-DD, moved by whole days — noon-anchored, so the UTC date
   read back cannot cross a midnight (test/timezone.test.mjs). */
const shiftDay = (d, n) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);

/* How close a link is, in words. The bands are the usual reading of a
   correlation on its −1 to 1 scale; under 0.2 a planner should act as if
   there were none. The best of the four lags is the HIGHEST r, so a
   negative one means the pickups fell, if anything, as landings rose. */
const linkWord = (r) => (r >= 0.7 ? 'Strong' : r >= 0.4 ? 'Moderate' : r >= 0.2 ? 'Weak' : r > -0.2 ? 'Very weak' : 'Opposite');
const meaning = (r) => (r >= 0.7 ? 'Airport pickups rise and fall with the landings, so a busy arrivals hour is worth covering.'
  : r >= 0.4 ? 'Airport pickups rise with the landings, but not closely: treat a busy arrivals hour as a hint.'
    : 'Landings do not predict our airport pickups. Do not send cars to the airport on landings alone.');
const laterWord = (lag) => (lag ? `${lag} ${lag === 1 ? 'hour' : 'hours'} after the landings` : 'in the same hour as the landings');
/* Two places under one tenth: "0.1" for a slope of 0.05 doubles it. */
const small = (v) => (v == null ? '—' : fmt(v, Math.abs(v) < 0.1 && v !== 0 ? 2 : 1));
const WAIT = (days) => `Comparing ${days} days of landings with the airport pickups. This can take up to a minute.`;

export async function renderAirport(root, param, sub) {
  root.innerHTML = '';
  const today = dubaiDay();
  const day = /^\d{4}-\d{2}-\d{2}$/.test(String(param || '')) && param <= today ? param : today;
  const pick = AIRPORTS.find((a) => a[0] === String(sub || '').toLowerCase()) || AIRPORTS[0];
  const dayWord = day === today ? 'Today' : dayMonth(`${day}T12:00:00`, { weekday: true });
  let days = 28;
  const AKB = glanceBand(root, `${day === today ? 'Today, ' : ''}${dayMonth(`${day}T12:00:00`, { weekday: true, year: true })}`);

  const head = panel('Choose the day and the airport', 'The landings are the same for every reader', 'ap-head');
  const headCap = head.panel.querySelector('p.cap');
  root.append(head.panel);
  const controls = el('div', 'btnrow');
  controls.style.cssText = 'margin:10px 0;gap:10px;align-items:center;flex-wrap:wrap';
  const prev = el('button', 'btn', '‹ Day before'); prev.type = 'button';
  const next = el('button', 'btn', 'Day after ›'); next.type = 'button';
  const dayIn = el('input'); dayIn.type = 'date'; dayIn.className = 'inp'; dayIn.value = day; dayIn.max = today;
  dayIn.setAttribute('aria-label', 'Day');
  const apIn = el('select', 'inp'); apIn.setAttribute('aria-label', 'Airport');
  apIn.innerHTML = AIRPORTS.map(([k, , label]) => `<option value="${k}"${k === pick[0] ? ' selected' : ''}>${esc(label)}</option>`).join('');
  const winIn = el('select', 'inp'); winIn.setAttribute('aria-label', 'Compare landings and pickups over');
  winIn.innerHTML = WINDOWS.map((n) => `<option value="${n}"${n === days ? ' selected' : ''}>Compare over the last ${n} days</option>`).join('');
  controls.append(prev, dayField(dayIn), next, apIn, winIn);
  head.body.append(controls);
  const status = el('p', 'cap'); status.dataset.fx = 'keep'; status.setAttribute('role', 'status');
  head.body.append(status);

  const impactP = panel('What the landings mean for us', 'Landings in an hour against airport pickups in that hour and the next three', 'ap-impact');
  const chartP = panel('Landings and airport pickups by hour', 'Landings above, the fleet’s airport pickups below, on the same 24 Dubai hours', 'ap-chart');
  const daysP = panel('Day by day', 'Landings, airport trips and what the pickups were charged', 'ap-days');
  const platP = panel('Airport trips by platform', `${dayWord}: bookings whose address names the airport`, 'ap-platforms');
  const originP = panel('Where the landings came from', 'OpenSky’s estimate of each flight’s departure airport', 'ap-origins');
  const hoursP = panel('Each hour', 'Final: OpenSky’s nightly list. Estimated: aircraft seen on final approach.', 'ap-hours');
  const PANELS = [impactP, chartP, daysP, platP, originP, hoursP];
  root.append(...PANELS.map((p) => p.panel));
  const absHost = el('div'); root.append(absHost);

  const go = (d, a = pick[0]) => { location.hash = href('airport', d, a === 'dxb' ? null : a); };
  prev.onclick = () => go(shiftDay(day, -1));
  next.onclick = () => { const n = shiftDay(day, 1); if (n <= today) go(n); };
  next.disabled = day >= today;
  dayIn.onchange = () => { if (dayIn.value) go(dayIn.value); };
  apIn.onchange = () => go(day, apIn.value);
  winIn.onchange = () => { days = Number(winIn.value) || 28; load(); };

  /* The default view is asked for BARE — today, DXB, 28 days are the route's
     own defaults — because that is the one address the server keeps ready
     (api/warm.js BARE_PATHS). A kept answer can be yesterday's in the first
     minutes of a day, so an answer about another day is asked for again by
     name. */
  const named = () => `/api/airport?day=${encodeURIComponent(day)}&airport=${pick[1]}&days=${days}`;
  const load = async () => {
    const asked = days;
    const plain = day === today && pick[1] === 'OMDB' && days === 28;
    /* data.js answers from this browser's last copy when it has one and asks
       again behind it; the page redraws itself if the new answer differs. So
       the only thing missing was the time of what is on the screen. */
    const held = swr.get(plain ? '/api/airport' : named());
    status.textContent = held?.at && held.body?.day === day
      ? `Figures of ${timeStr(new Date(held.at))}. The page updates by itself when newer ones are ready.` : WAIT(days);
    PANELS.forEach((p) => { p.body.innerHTML = '<div class="loading">Loading…</div>'; });
    let d;
    try {
      d = plain ? await api('/api/airport') : null;
      if (d?.day !== day) d = await api(named());
    } catch (e) {
      status.textContent = '';
      PANELS.forEach((p) => { p.body.innerHTML = ''; empty(p.body, `Could not load the airport: ${String(e.message || e)}`); });
      return;
    }
    if (days !== asked) return;   // the reader chose another window meanwhile
    if (!held) status.textContent = '';
    draw(d);
  };

  const draw = (d) => {
    const Lg = d.landings || {};
    const Bk = d.bookings || {};
    const Bt = Bk.totals || {};
    const Im = d.impact || {};
    const where = d.label || pick[2];
    if (headCap) {
      headCap.textContent = `Landings are all airlines\u2019. The trips are ${d.fleet
        ? `${fleetLabel(d.fleet)}’s bookings only, the fleet your access covers` : `the bookings of ${allFleetsLabel().toLowerCase()}`}.`;
    }
    /* A total the page can stand behind: every past hour measured, or the
       hours so far, named. "est." wherever a live hour is in it. */
    const est = Lg.live_hours ? ' (est.)' : '';
    const landed = Lg.total != null ? Lg.total : (Lg.hours_measured ? Lg.total_so_far : null);
    const partHours = Lg.total == null && Lg.hours_measured ? `${Lg.hours_measured} of ${Lg.hours_past} hours measured` : null;
    /* A fare the page was not sent is not a fare nobody charged: `priced` is
       a count every reader gets, so a null amount beside it is the reader's
       access, not the booking. */
    const cash = (v, priced, none) => (v != null ? { value: money(v) }
      : { na: priced ? 'not shown to your role' : none });

    /* ── 00 ── */
    AKB.vHost.innerHTML = '';
    const pickups = Bt.bookings ? `${countOf(Bt.pickups, 'airport pickup')}, ${pct(Bt.share_pickups_pct)} of ${countOf(Bt.bookings, 'booking')}` : 'no booking yet';
    const said = verdict(AKB.vHost, {
      claim: `${dayWord}: ${pickups}${landed != null ? `, against ${Lg.live_hours || Lg.total == null ? 'about ' : ''}${fmt(landed)} landings at ${where}` : ''}.`,
      sub: Im.r == null ? `Whether landings bring airport pickups is not measured: ${Im.absent_why || 'no answer'}.` : meaning(Im.r),
    });
    /* What a dispatcher should do with the figures: never folded under ⓘ. */
    said.querySelector('.vdct-sub').dataset.fx = 'keep';
    const TILES = [
      { label: 'Airport pickups', key: 'pickups', hero: true, value: fmt(Bt.pickups),
        sub: Bt.bookings ? `${pct(Bt.share_pickups_pct)} of ${countOf(Bt.bookings, 'booking')}` : 'no booking on this day' },
      { label: 'Airport drop-offs', key: 'dropoffs', value: fmt(Bt.dropoffs), sub: 'passengers taken to fly' },
      landed == null ? { label: `Landings at ${where} (seen)`, key: 'landings', na: Lg.total_why || 'not measured' }
        : { label: `Landings at ${where} (seen)`, key: 'landings', value: `${fmt(landed)}${est}`,
          sub: partHours || (Lg.live_hours ? `${countOf(Lg.live_hours, 'hour')} estimated live` : 'about 3 in 4 of all landings') },
      Im.r == null ? { label: 'Link between landings and pickups', key: 'link', na: Im.absent_why || 'not measured' }
        : { label: 'Link between landings and pickups', key: 'link', value: linkWord(Im.r), sub: `${fmt(Im.r, 2)} on a scale from −1 to 1` },
      { label: `${T.GROSS_REVENUE} from airport pickups`, key: 'revenue',
        ...cash(Bt.revenue, Bt.priced, Bt.pickups ? 'no airport pickup carries a fare yet' : 'no airport pickup on this day'),
        sub: Bt.priced ? `${fmt(Bt.priced)} of ${countOf(Bt.pickups, 'pickup')} with a fare` : null },
    ];
    AKB.tilesHost.innerHTML = '';
    glance(AKB.tilesHost, bandTiles(TILES).tiles);

    /* ── 01 what it means ── */
    impactP.body.innerHTML = '';
    /* The finding and the caveat are each one short line, so the focus layer
       (focus.js: 15 words or fewer stays on the face of the page) never folds
       either under ⓘ. An absent finding is a statement of absence, which
       focus.js keeps visible whatever its length. */
    const lead = el('p', 'ap-lead');
    if (Im.r == null) {
      lead.textContent = `Not measured over ${dayStr(`${Im.from}T12:00:00`)} – ${dayStr(`${Im.to}T12:00:00`)}: ${Im.absent_why}.`;
    } else {
      const verb = Im.r >= 0.7 ? 'closely follow' : Im.r >= 0.4 ? 'follow' : Im.r >= 0.2 ? 'weakly follow' : 'hardly follow';
      lead.textContent = `Pickups ${verb} the landings. Closest ${laterWord(Im.best_lag)}.`;
    }
    const caveat = el('p', 'cap ap-caveat', 'The two moving together does not mean one causes the other.');
    caveat.title = Im.caveat || '';
    impactP.body.append(lead, caveat);
    if (Im.r != null) {
      const extra = Im.slope_per_10_landings;
      impactP.body.append(el('p', 'cap', `${countOf(Im.days_complete, 'day')} compared. For every 10 landings the fleet took ${small(Im.pickups_per_10_landings)} airport pickups`
        + `${extra != null ? `; an hour with 10 more landings brought ${extra > 0 ? `about ${small(extra)} more` : 'no more'}` : ''}.`));
    }
    impactP.body.append(tableFrom(Im.lags || [], [
      { label: 'Pickups counted', key: 'lag', render: (x) => (x.lag ? `${x.lag} ${x.lag === 1 ? 'hour' : 'hours'} after the landings` : 'In the same hour')
        + (Im.best_lag === x.lag && Im.r != null ? ' <span class="dim">(closest)</span>' : '') },
      { label: 'Link (−1 to 1)', key: 'r', num: true, render: (x) => (x.r == null ? '<span class="ent-off" title="the hours do not vary">—</span>'
        : `${fmt(x.r, 2)} <span class="dim">${esc(linkWord(x.r).toLowerCase())}</span>`) },
      { label: 'Pickups per 10 landings', key: 'pickups_per_10_landings', num: true, render: (x) => small(x.pickups_per_10_landings) },
      { label: 'Extra pickups per 10 extra landings', key: 'slope_per_10_landings', num: true, render: (x) => small(x.slope_per_10_landings) },
      { label: 'Hours in the comparison', key: 'hours', num: true, render: (x) => fmt(x.hours) },
    ], { compact: true }));

    /* ── 02 by hour ── */
    chartP.body.innerHTML = '';
    const rows = (Lg.hours || []).map((h, i) => ({ h: HH(h.hour).slice(0, 2), landings: h.n, live: h.basis === 'live',
      pickups: Bk.hours?.[i]?.pickups ?? null }));
    const lBox = el('div'); const pBox = el('div');
    const lCap = el('p', 'cap'); const pCap = el('p', 'cap');
    const top = (k) => rows.reduce((b, r) => (r[k] != null && (b == null || r[k] > b[k]) ? r : b), null);
    const span = (r) => `${r.h}:00–${String((Number(r.h) + 1) % 24).padStart(2, '0')}:00`;
    const topL = top('landings'), topP = top('pickups');
    if (topL?.landings) {
      const said = el('p', 'ap-peak', `Most landings: ${span(topL)} (${fmt(topL.landings)}). ${topP?.pickups ? `Most airport pickups: ${span(topP)} (${fmt(topP.pickups)}).` : 'No airport pickup yet.'}`);
      said.dataset.fx = 'keep';
      chartP.body.append(said);
    }
    chartP.body.append(el('h4', 'ap-sub', `Landings at ${esc(where)}`), lBox, lCap, el('h4', 'ap-sub', 'Airport pickups (the fleet’s bookings)'), pBox, pCap);
    if (!rows.some((r) => r.landings != null)) {
      /* total_why already opens with "no hour of this day has a landing
         figure: …" (api/airport_routes.js), so it is printed as it stands —
         prefixed, the sentence said its first half twice. */
      const tw = Lg.total_why || 'no hour of this day has a landing figure';
      empty(lBox, `${tw.charAt(0).toUpperCase()}${tw.slice(1)}.`);
    } else {
      /* The product's one drawing grammar: solid is measured, hatched is an
         estimate. A legend says so whenever both are on the chart. */
      barChart(lBox, rows, { x: 'h', y: 'landings', label: 'landings', color: '--mk-fill',
        colorFor: (r) => (r.live ? '--b300' : null), projected: (r) => r.live, aria: `Landings at ${where} in each Dubai hour of ${dayWord}` });
      if (Lg.live_hours) lCap.insertAdjacentHTML('beforebegin', legendHtml([['lg-ink', 'Final'], ['lg-hatch', 'Estimated (est.)']]));
      const gaps = (Lg.hours || []).filter((h) => h.basis === 'absent');
      /* The fact in one short line and the reason in a note under it: as one
         sentence it was cut in the middle of the reason, at every width. */
      lCap.textContent = gaps.length ? `${countOf(gaps.length, 'hour')} ${gaps.length === 1 ? 'has' : 'have'} no bar: nothing measured ${gaps.length === 1 ? 'it' : 'them'}.` : '';
      if (!lCap.textContent) lCap.remove();
      else lCap.after(el('p', 'cap', esc(whyNoLandings(gaps))));
    }
    if (!rows.some((r) => r.pickups)) {
      empty(pBox, Bt.bookings ? 'No booking on this day was picked up at the airport.' : 'No booking on this day yet.');
    } else {
      barChart(pBox, rows, { x: 'h', y: 'pickups', label: 'airport pickups', color: '--b400',
        aria: `The fleet’s airport pickups in each Dubai hour of ${dayWord}` });
      pCap.textContent = 'By the hour the booking was made, whatever became of it.';
    }

    /* ── 03 day by day ── */
    daysP.body.innerHTML = '';
    const dly = (Im.daily || []).slice().reverse();
    const landCell = (x) => (x.landings != null
      ? (x.incomplete ? `${fmt(x.landings)} ${pill('incomplete', 'warn', x.incomplete_why)}` : fmt(x.landings))
      : x.landings_est ? `<span title="${esc(`${x.landings_est.hours} of ${x.landings_est.hours_past} hours measured. ${x.landings_why || ''}`)}">${fmt(x.landings_est.n)} <span class="dim">${d.is_today && x.day === day && !Lg.live_hours ? '(so far)' : '(est.)'}</span></span>`
        : `<span class="ent-off" title="${esc(x.landings_why || 'not measured')}">—</span>`);
    const sumOf = (k) => dly.reduce((s, x) => s + (Number(x[k]) || 0), 0);
    const finals = dly.filter((x) => x.landings != null && !x.incomplete);
    if (Im.revenue_per_pickup != null) {
      /* Over PICKUPS with a fare (airport_routes.js), and the page counts a
         drop-off as an airport trip too: "per airport trip" named a figure
         nobody had worked out. */
      const worth = el('p', 'ap-worth', `Revenue per airport pickup: <b>${money(Im.revenue_per_pickup)}</b> over these ${fmt(Im.days)} days`
        + `${Im.fleet_revenue_per_trip != null ? `, against ${money(Im.fleet_revenue_per_trip)} for all the fleet’s trips` : ''}.`);
      worth.dataset.fx = 'keep';
      daysP.body.append(worth);
    }
    daysP.body.append(...(() => {
      const box = el('div');
      foldRows(box, tableFrom(dly, [
        { label: 'Day', key: 'day', render: (x) => `<a class="lnk" style="white-space:nowrap" href="${href('airport', x.day, pick[0] === 'dxb' ? null : pick[0])}">${esc(dayMonth(`${x.day}T12:00:00`, { weekday: true }))}</a>`
          + (x.day === d.today ? ' <span class="dim">so far</span>' : '') },
        { label: `Landings at ${where}`, key: 'landings', num: true, render: landCell },
        { label: 'Airport pickups', key: 'pickups', num: true, render: (x) => fmt(x.pickups) },
        { label: 'Airport drop-offs', key: 'dropoffs', num: true, render: (x) => fmt(x.dropoffs) },
        { label: 'Airport share of bookings', key: 'share_pct', num: true, render: (x) => pct(x.share_pct) },
        { label: `${T.GROSS_REVENUE} from pickups`, key: 'revenue', num: true,
          render: (x) => (x.revenue != null ? money(x.revenue)
            : `<span class="ent-off" title="${x.priced ? 'not shown to your role' : x.pickups ? 'no airport pickup of this day carries a fare yet' : 'no airport pickup on this day'}">—</span>`) },
      ], { compact: true, foot: { day: `${fmt(dly.length)} days`,
        /* No complete day is no total. It read "0 (0 complete days)" under 28
           rows of "—": nought landings at Dubai International. */
        landings: finals.length ? `${fmt(finals.reduce((s, x) => s + x.landings, 0))} <span class="dim">(${countOf(finals.length, 'complete day')})</span>`
          : '<span class="ent-off" title="no day here has a complete count of landings">—</span> <span class="dim">(no complete day)</span>',
        pickups: fmt(sumOf('pickups')), dropoffs: fmt(sumOf('dropoffs')), share_pct: pct(Im.share_pickups_pct),
        ...(Im.revenue != null ? { revenue: money(Im.revenue) } : {}) } }),
      { shown: 7, total: dly.length, noun: 'day', key: 'airport-days' });
      return [box];
    })());
    if (Im.days_incomplete?.length) {
      const list = Im.days_incomplete.map((x) => dayStr(`${x}T12:00:00`)).join(', ');
      const p = el('p', 'cap', `Landings incomplete: ${esc(list)}. Far under the usual ${fmt(Im.usual_landings)} a day, so left out of the comparison.`);
      p.dataset.fx = 'keep';
      daysP.body.append(p);
    }
    daysP.body.append(el('p', 'cap', `Only days whose every hour is on OpenSky’s final list enter the comparison: ${Im.days_complete} of ${Im.days} here. `
      + 'Hover a dash or a mark for that day’s reason.'));

    /* ── 04 platforms ── */
    platP.body.innerHTML = '';
    const plats = Bk.platforms || [];
    if (!plats.length) empty(platP.body, 'No booking on this day.');
    else {
      const add = (k) => plats.reduce((s, x) => s + (Number(x[k]) || 0), 0);
      platP.body.append(tableFrom(plats, [
        { label: 'Platform', key: 'platform', render: (x) => esc(sourceLabel(x.platform) || x.platform) },
        { label: 'Airport pickups', key: 'pickups', num: true, render: (x) => fmt(x.pickups) },
        { label: 'Airport drop-offs', key: 'dropoffs', num: true, render: (x) => fmt(x.dropoffs) },
        { label: 'All bookings', key: 'bookings', num: true, render: (x) => fmt(x.bookings) },
        { label: `${T.GROSS_REVENUE} from pickups`, key: 'revenue', num: true,
          render: (x) => (x.revenue != null ? money(x.revenue)
            : `<span class="ent-off" title="${x.priced ? 'not shown to your role' : x.pickups ? 'no fare on these pickups yet' : 'no airport pickup'}">—</span>`) },
        { label: 'No pickup address', key: 'no_address', num: true, render: (x) => fmt(x.no_address) },
      ], { compact: true, foot: { platform: 'Total', pickups: fmt(add('pickups')), dropoffs: fmt(add('dropoffs')), bookings: fmt(add('bookings')),
        ...(Bt.revenue != null ? { revenue: money(Bt.revenue) } : {}), no_address: fmt(add('no_address')) } }));
      platP.body.append(el('p', 'cap', esc(Bk.rule || '')));
    }

    /* ── 05 origins ── */
    originP.body.innerHTML = '';
    const og = d.origins?.day || d.origins?.window;
    const ogWhat = d.origins?.day ? dayWord.toLowerCase() === 'today' ? 'today' : `on ${dayWord}` : `in the ${Im.days} days to ${dayStr(`${day}T12:00:00`)}`;
    if (!og || !og.top?.length) {
      empty(originP.body, d.origins?.day_why ? `No origin to show: ${d.origins.day_why}.` : 'No final landing with an origin in these dates.');
    } else {
      const known = og.total - og.unknown;
      /* Of what: the count the shares are of, and the day's own total, which
         on a day in progress is mostly landings with no list yet. */
      const of = d.origins?.day && landed != null && landed > og.total ? landed : og.total;
      const cov = el('p', 'cap', `Origins known for ${fmt(known)} of ${fmt(of)} landings ${esc(ogWhat)}. The shares are of those ${fmt(known)}.`);
      cov.dataset.fx = 'keep';
      originP.body.append(cov);
      if (!d.origins?.day && d.origins?.day_why) originP.body.append(el('p', 'cap', `${esc(d.origins.day_why.charAt(0).toUpperCase() + d.origins.day_why.slice(1))}.`));
      originP.body.append(tableFrom(og.top, [
        { label: 'From', key: 'origin', render: (x) => (x.name ? `${esc(x.name)} <span class="dim">${esc(x.origin)}</span>` : `Airport code ${esc(x.origin)}`)
          + (x.note ? `<br><span class="dim">${esc(x.note)}</span>` : '') },
        { label: 'Landings', key: 'n', num: true, render: (x) => fmt(x.n) },
        { label: 'Share of known origins', key: 'share_pct', num: true, render: (x) => (known ? pct((x.n / known) * 100) : '—') },
      ], { compact: true }));
      originP.body.append(el('p', 'cap', `${countOf(og.unknown, 'landing')} on the final list ${og.unknown === 1 ? 'has' : 'have'} no origin: OpenSky could not tell where ${og.unknown === 1 ? 'it' : 'they'} started, and none is guessed.`));
    }

    /* ── 06 each hour ── */
    hoursP.body.innerHTML = '';
    const tableRows = (Lg.hours || []).filter((h) => h.basis !== 'future').map((h) => ({ ...h, ...(Bk.hours?.[h.hour] || {}) }));
    if (!tableRows.length) empty(hoursP.body, 'This day has not started.');
    else {
      hoursP.body.append(tableFrom(tableRows, [
        { label: 'Hour', key: 'hour', sortValue: (h) => h.hour, render: (h) => `${HH(h.hour)}–${HH((h.hour + 1) % 24)}` },
        { label: 'Landings', key: 'n', num: true, render: (h) => (h.n == null ? `<span class="ent-off" title="${esc(h.why || 'not measured')}">—</span>`
          : `${fmt(h.n)}${h.so_far ? ' <span class="dim">so far</span>' : ''}`) },
        { label: 'Landings are', key: 'basis', render: (h) => (h.basis === 'live' ? pill(BASIS_WORD.live, 'warn')
          : h.basis === 'absent' ? `<span class="ent-off" title="${esc(h.why || '')}">${esc(BASIS_WORD.absent)}</span>` : esc(BASIS_WORD[h.basis] || h.basis)) },
        { label: 'Airport pickups', key: 'pickups', num: true, render: (h) => fmt(h.pickups) },
        { label: 'Airport drop-offs', key: 'dropoffs', num: true, render: (h) => fmt(h.dropoffs) },
        { label: 'All bookings', key: 'bookings', num: true, render: (h) => fmt(h.bookings) },
      ], { compact: true, sortable: true, sortId: 'ap-hours', defaultSort: { key: 'hour', dir: 'asc' },
        foot: { hour: 'Total', n: landed == null ? '—' : `${fmt(landed)}${est}`, pickups: fmt(Bt.pickups), dropoffs: fmt(Bt.dropoffs), bookings: fmt(Bt.bookings) } }));
      const firstGap = tableRows.find((h) => h.basis === 'absent');
      if (firstGap) hoursP.body.append(el('p', 'cap', 'An hour marked “Not measured” has no landing figure.'), el('p', 'cap', esc(whyNoLandings(tableRows.filter((h) => h.basis === 'absent')))));
    }

    /* ── † ── */
    const noAddr = plats.reduce((s, x) => s + (x.no_address || 0), 0);
    absHost.innerHTML = '';
    absenceBand(absHost, [
      /* Checked once, at DXB: said of Al Maktoum it was a guess. */
      { label: 'Landings OpenSky did not see', fig: pick[0] === 'dwc' ? null : `About 1 in 4${pick[0] === 'both' ? ' at DXB' : ''}`, none: 'Not measured',
        why: pick[0] === 'dwc' ? 'Its count was checked against traffic figures at DXB only.' : 'Checked once: on 15 Nov 2026 it saw 438 of roughly 550–600 at DXB.' },
      { label: 'Passengers on each flight', fig: null, none: 'Not sent',
        why: 'OpenSky sends no aircraft type and no seat count.' },
      { label: d.is_today ? 'Today’s final landings' : 'Final landings', fig: Lg.live_hours ? `${countOf(Lg.live_hours, 'hour')} estimated` : null,
        none: Lg.total == null && !tableRows.some((h) => h.basis !== 'absent') ? 'Not measured' : tableRows.some((h) => h.basis === 'absent') ? 'Every hour measured is final' : 'All hours are final',
        why: 'OpenSky’s nightly list arrives after its day ends, at 04:00 in Dubai.' },
      { label: 'Airport trips with no address', fig: noAddr ? countOf(noAddr, 'booking') : null, none: 'None on this day',
        why: noAddr ? `With no pickup address ${noAddr === 1 ? 'it' : 'they'} cannot be placed.` : Bt.bookings ? 'Every booking of this day names its pickup address.' : 'No booking on this day.' },
    ], { note: 'The reason for each' });
    absHost.append(el('p', 'cap', `${esc(Lg.note || 'OpenSky’s coverage of Dubai is partial; the share it sees is an estimate.')} Until the nightly list arrives a landing is an aircraft seen on final approach: OpenSky’s receivers do not see Dubai’s ground traffic.`),
      el('p', 'cap', 'No booking carries a map position, so a trip is an airport trip only when its address names the airport. “Airport Rd – Al Garhoud” is a road, not the airport, and is not counted.'));
    pageFoot({ colophon: [dayStr(`${day}T12:00:00`), where, `compared over ${Im.days} days`,
      d.live?.last_poll_at ? `live ${timeStr(d.live.last_poll_at)}` : 'OpenSky Network'] }, root);
  };

  load();
}
