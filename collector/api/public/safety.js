/* DRIVING SAFETY — who drives hardest, and is it getting better?
   ─────────────────────────────────────────────────────────────────────────
     #safety              by driver: who to coach, every rate, every driver
     #safety/vehicles     by car
     #safety/events       by type of alert, and the tracker's own faults

   Rebuilt 2026-12-25 from the UI audit (S7B). The first band stacked three
   statements that had nothing to do with each other: alerts nobody could be
   given, sharp turns at 68%, and "1,089 events per tracked vehicle", which had
   tracker faults in it. It leads with one rate now, the fleet's, on the base
   every other rate here uses (safety_model.js), then the driver furthest from
   it, then what to do.

   THE PLATFORM FILTER DOES NOT APPLY: an alert comes from the box in the car,
   not from a booking channel. The page asks for the whole fleet's km whatever
   the chip says, because /api/kpis would narrow the km and not the alerts.

   THE TWO LIMITS (no rate under so many km; coach above so many alerts) are
   dated entries the server sends (sql/schema_v170.sql safety_setting). */
import { el, esc, panel, note, loading, tableFrom, entity, countOf, plural, pct, sourceLabel, sourceToken, dayStr, tabBar, glance, glanceBand,
  absenceBand, pageFoot, foldRows, bandTiles } from './ui.js';
import { fmt, hbars, gapBars } from './charts.js';
import { api, state, href, qAll, currentGen, alive, windowLabel } from './data.js';
import { unlessWithheld, hides, nameless } from './access.js';
import { answer } from './answers.js';
import { mustRead } from './cost_ui.js';
import { asideSay } from './live_model.js';
import { safetyOf, timesFleet, typeMakes } from './safety_model.js';
import { withheldSentence } from './access_model.js';

const TABS = [{ id: 'people', label: 'By driver', ic: '◧' }, { id: 'vehicles', label: 'By car', ic: '▤' }, { id: 'events', label: 'By type of alert', ic: '△' }];
const FMS = () => sourceToken('fms') || '--mk-fill';
const none = (t, why = null) => `<span class="ent-off"${why ? ` title="${esc(why)}"` : ''}>${esc(t)}</span>`;

export async function renderSafety(root) {
  const tab = TABS.some((t) => t.id === state.param) ? state.param : 'people';
  root.append(tabBar(TABS, tab, (id) => href('safety', id === 'people' ? null : id)));
  const host = el('div', 'stack'); root.append(host); loading(host);
  const gen = currentGen(); const own = { fleet: state.fleet };
  /* The driver ranking is about conduct: a role that sees cars but not conduct
     still gets the other two tabs, and the banner says what was left out. */
  const got = await Promise.all([qAll('/api/alerts/summary', own), qAll('/api/alerts/by-vehicle', own),
    unlessWithheld(qAll('/api/alerts/by-driver', own), { rows: [], totals: {} }), qAll('/api/kpis', own).catch(() => ({})),
    api(`/api/alerts/weekly?weeks=12${state.fleet ? `&fleet=${encodeURIComponent(state.fleet)}` : ''}`).catch((e) => ({ failed: e.message }))])
    .catch((e) => { if (e?.name === 'WithheldError') throw e; return { failed: e }; });
  if (!alive(gen)) return;
  host.innerHTML = '';
  if (got.failed) { host.append(note(`The driving alerts could not be read: ${got.failed.message}`, 'err')); answer(root, 'safety', { err: got.failed }); return; }
  const [byType, byVeh, byDrv, fleet, weekly] = got;
  const S = safetyOf({ byType, byVeh, byDrv, fleet, limits: weekly.limits });
  if (!S.drivingN && !S.faultN) {
    host.append(note('No driving alert is on record in these dates. They come from the FMS trackers, so look at Missing days before reading that as good news.'));
    answer(root, 'safety', { S }); return;
  }
  answer(root, 'safety', { S });
  glanceOf(host, S, weekly);
  if (state.platform) host.append(note(`The platform filter does not apply here. An alert comes from the tracker in the car, not from a booking channel, so there is no ${sourceLabel(state.platform)} part of it: every figure below is the whole fleet.`, 'warn'));
  if (tab === 'vehicles') cars(host, S, byVeh, gen, own); else if (tab === 'events') types(host, S); else drivers(host, S, byDrv);
  weeks(host, weekly);
  absent(host, S);
  pageFoot({ basis: 'Alerts are the FMS trackers\u2019 own. An alert is given to whoever held the car on the day it happened, never to whoever holds it now.', colophon: [windowLabel(), 'the FMS alert feed'] }, root);
}

function glanceOf(host, S, weekly) {
  const B = glanceBand(host, windowLabel()); const w = S.worst;
  glance(B.tilesHost, bandTiles([
    S.rate != null ? { key: 'fleet', label: 'Fleet alerts per 100 km', value: fmt(S.rate, 1), hero: true, sub: S.median != null ? `the median rated driver is at ${fmt(S.median, 1)}` : 'no driver has enough km to rate' }
      : { key: 'fleet', label: 'Fleet alerts per 100 km', needs: 'BK', hero: true, na: S.rateWhy || 'the alert feed covered no day in these dates' },
    w ? { key: 'worst', label: 'Highest alert rate', value: `${fmt(w.rate, 1)} per 100 km`, sub: `${w.driver_name ?? nameless()}${S.rate ? `, ${timesFleet(w.rate, S.rate)}` : ''}, over ${fmt(w.km)} km` }
      : { key: 'worst', label: 'Highest alert rate', needs: 'BK', na: `no driver has alerts and at least ${fmt(S.floor)} booked km` },
    { key: 'coach', label: `Drivers above ${fmt(S.coachAt)} per 100 km`, needs: 'BK', value: fmt(S.coach.length), sub: `of ${fmt(S.rated.length)} rated${S.unrated ? `; ${fmt(S.unrated)} more cannot be rated` : ''}` },
    { key: 'alerts', label: 'Driving alerts', value: fmt(S.drivingN), sub: 'braking, acceleration, turns, speeding' },
    { key: 'cars', label: 'Cars with an alert', value: S.tracked ? `${fmt(S.cars)} of ${fmt(S.tracked)}` : fmt(S.cars), sub: S.tracked ? 'tracked cars' : null, cohort: S.vRows.length ? 'safety-vehicles' : null },
    { key: 'drivers', label: 'Drivers with an alert', value: fmt(S.drivers), sub: 'who held the car that day', cohort: S.people.length ? 'safety-drivers' : null },
    { key: 'faults', label: 'Tracker faults', value: fmt(S.faultN), sub: 'power loss: a fault in the box, not driving' },
  ]).tiles);
  B.band.append(mustRead(`Every rate here is driving alerts per 100 booked km, on days the alert feed covered, in cars it watched.${S.dark && S.darkKm ? ` ${countOf(S.dark, 'car')} it never saw drove ${fmt(S.darkKm)} km more, and ${plural(S.dark, 'is', 'are')} not in the fleet\u2019s rate.` : ''}`));
  const aside = asideSay(S.roster);
  if (aside) B.band.append(mustRead(`Tracked cars: ${esc(aside)}`));
  if (weekly.limits) B.band.append(mustRead(`Under ${fmt(S.floor)} km gets no rate, and above ${fmt(S.coachAt)} per 100 km is a driver to coach. ${weekly.limits.starting ? 'Both are starting values nobody has confirmed yet.' : `In force from ${dayStr(weekly.limits.from)}.`}`));
}

/* ═══ BY DRIVER ══════════════════════════════════════════════════════════ */
const rateCell = (r, S) => (r.rate == null ? none('not measured', r.per_100km_absent || 'no booked distance on the days the alert feed covered')
  : r.km < S.floor ? none('\u2014', `${fmt(r.km)} km, under ${fmt(S.floor)}: too few km to rate`) : fmt(r.rate, 1));
function drivers(host, S, page) {
  const c = panel('Coach these drivers', `Above ${fmt(S.coachAt)} driving alerts per 100 km.`, 'saf-coach'); host.append(c.panel);
  if (!S.coach.length) c.body.append(note(S.rated.length ? `No rated driver runs above ${fmt(S.coachAt)} per 100 km in these dates.` : 'No driver has enough booked km to rate in these dates.', S.rated.length ? 'ok' : null));
  else {
    foldRows(c.body, tableFrom(S.coach, [
      { label: 'Driver', key: 'driver_name', render: (r) => entity('driver', r.driver_ext_id, r.driver_name) },
      { label: 'Driving alerts per 100 km', key: 'rate', num: true, render: (r) => `<b>${fmt(r.rate, 1)}</b>${S.rate ? `<div class="dim">${esc(timesFleet(r.rate, S.rate))}</div>` : ''}` },
      { label: 'Most of them', key: '_m', render: (r) => esc(mostOf(r)) },
      { label: 'Driving alerts', key: 'n', num: true, render: (r) => fmt(r.n) }, { label: 'Distance (km)', key: 'km', num: true, render: (r) => fmt(r.km) },
      { label: 'Action', key: '_a', render: (r) => (r.driver_ext_id ? `<a class="btn" href="${href('driver', r.driver_ext_id, 'quality')}">Open alerts</a>` : none(nameless('no page'))) },
    ], { cards: true, cardLead: 'driver_name' }), { shown: 8, noun: 'driver', key: 'saf-coach' });
  }

  const r = panel('Highest alert rate', `The 12 highest, for drivers with ${fmt(S.floor)} booked km or more.`, 'saf-rate'); host.append(r.panel);
  if (S.rated.length) {
    hbars(r.body, S.rated.slice(0, 12).map((x) => ({ label: `${x.driver_name ?? nameless()}, ${fmt(x.km)} km`, n: x.rate, id: x.driver_ext_id })), { signed: false, color: FMS(), valueFmt: (v) => fmt(v, 1),
      onClick: (d) => { if (d.id) location.hash = href('driver', d.id, 'quality'); } });
    if (S.rate != null) r.body.append(mustRead(`The fleet as a whole runs at ${fmt(S.rate, 1)} per 100 km.`));
  } else r.body.append(note(`No driver in these dates has both an alert and ${fmt(S.floor)} booked km to rate it over.`));

  const h = panel('Drivers by alert rate', 'How many rated drivers fall in each band of alerts per 100 km.', 'saf-spread'); host.append(h.panel);
  if (!S.rated.length) h.body.append(note('Nobody is rated in these dates.')); else hbars(h.body, bands(S.rated), { signed: false, color: FMS() });

  /* "Every" only when it is every: the list stops at a cap and says so. */
  const cut = page.truncated; const all = S.drivers;
  const t = panel(cut ? `Drivers with an alert: ${fmt(S.people.length)} of ${fmt(all)}` : `Every driver with an alert: ${fmt(S.people.length)}`,
    'Tracker faults stand in their own column and are in nobody\u2019s driving alerts.', 'saf-drivers'); host.append(t.panel);
  if (!S.people.length) { t.body.append(note('No alert falls on a day somebody is on record with the car.')); return; }
  const four = (x) => ['harsh_brake', 'harsh_accel', 'sharp_turn', 'overspeed'].reduce((s, k) => s + (Number(x[k]) || 0), 0);
  t.body.append(tableFrom(S.people, [
    { label: 'Driver', key: 'driver_name', render: (x) => entity('driver', x.driver_ext_id, x.driver_name) },
    { label: 'Driving alerts per 100 km', key: 'rate', num: true, sortValue: (x) => (x.rate != null && x.km >= S.floor ? x.rate : null), render: (x) => rateCell(x, S) },
    { label: 'Driving alerts', key: 'n', num: true, render: (x) => fmt(x.n) },
    { label: 'Harsh brake', key: 'harsh_brake', num: true }, { label: 'Harsh acceleration', key: 'harsh_accel', num: true }, { label: 'Sharp turn', key: 'sharp_turn', num: true }, { label: 'Speeding', key: 'overspeed', num: true },
    { label: 'Other', key: '_o', num: true, sortValue: (x) => x.n - four(x), render: (x) => fmt(Math.max(0, x.n - four(x))) },
    /* Which cars, not just how many: a count is not a thing a person can open. */
    { label: 'Cars', key: 'plate_list', render: (x) => { const l = x.plate_list || []; return l.length ? l.map((p) => entity('vehicle', p, p)).join(' ') + (x.plates > l.length ? ` <span class="dim">+${fmt(x.plates - l.length)}</span>` : '') : fmt(x.plates); } },
    { label: 'Distance (km)', key: 'booked_km', num: true, sortValue: (x) => Number(x.booked_km) || 0, render: (x) => (x.booked_km == null ? '\u2014' : fmt(x.booked_km)) },
    { label: 'Tracker faults', key: 'faults', num: true, render: (x) => (x.faults ? fmt(x.faults) : '\u2014') },
  ], { sortable: true, sortId: 'safetydrv', defaultSort: { key: 'rate', dir: 'desc' }, capped: cut ? `all ${fmt(all)} drivers with an alert` : null,
    foot: S.nobody ? { driver_name: 'No driver on record that day', n: fmt(S.nobodyN), harsh_brake: fmt(S.nobody.harsh_brake), harsh_accel: fmt(S.nobody.harsh_accel), sharp_turn: fmt(S.nobody.sharp_turn), overspeed: fmt(S.nobody.overspeed), faults: S.nobody.device_alerts ? fmt(S.nobody.device_alerts) : '\u2014' } : null }));
  if (cut) t.body.append(mustRead(`The ${fmt(S.people.length)} with the most alerts of ${fmt(all)}. Sorting re-orders these and does not reach the rest.`));
  t.body.append(mustRead(`A driver under ${fmt(S.floor)} booked km has no rate, nor one whose cars sent only tracker faults. Booked km is every booking of his with a distance on record; the rate uses only the days the alert feed covered, in the cars it watched.`));
}
function mostOf(r) {
  const k = [['harsh_brake', 'harsh braking'], ['harsh_accel', 'harsh acceleration'], ['sharp_turn', 'sharp turns'], ['overspeed', 'speeding']].map(([f, w]) => [w, Number(r[f]) || 0]).sort((a, b) => b[1] - a[1])[0];
  return k[1] && r.n ? `${k[0]}, ${Math.round((k[1] / r.n) * 100)}%` : 'no one type';
}
/* Equal bands from nought to a round figure over the highest rate, at most
   six: fixed bands put all but nine drivers in the last one on production. */
function bands(rated) {
  const top = rated[0].rate; const raw = top / 6; const mag = 10 ** Math.floor(Math.log10(raw || 1));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((x) => x >= raw) || 10 * mag; const d = step % 1 ? 1 : 0;
  const B = Array.from({ length: Math.max(1, Math.ceil(top / step + 1e-9)) }, (_, i) => [i * step, (i + 1) * step]);
  return B.map(([lo, hi], i) => ({ label: `${fmt(lo, d)}–${fmt(hi, d)}`, n: rated.filter((r) => r.rate >= lo && (i === B.length - 1 ? r.rate <= hi : r.rate < hi)).length }));
}

/* ═══ BY CAR ═════════════════════════════════════════════════════════════ */
function cars(host, S, page, gen, own) {
  const rows = S.vRows.map((r) => ({ ...r, n: Number(r.driving_alerts ?? r.alerts) || 0, faults: Number(r.device_alerts) || 0 })).sort((a, b) => b.n - a.n);
  const p = panel('Above the fleet rate, car by car', `Driving alerts per 100 booked km, for cars with ${fmt(S.floor)} km or more.`, 'saf-veh-rate'); host.append(p.panel); loading(p.body);
  const w = panel('Cars with the most alerts', 'A count: a car that drives more raises more. The rate above is the fair comparison.', 'saf-veh-count'); host.append(w.panel);
  if (rows.length) hbars(w.body, rows.slice(0, 12).map((r) => ({ label: r.plate, n: r.n })), { color: FMS(), signed: false, onClick: (d) => { location.hash = href('vehicle', d.label, 'safety'); } });
  else w.body.append(note('No car raised a driving alert in these dates.'));
  const t = panel(page.truncated ? `Cars with an alert: ${fmt(rows.length)} of ${fmt(S.cars)}` : `Every car with an alert: ${fmt(rows.length)}`, 'Who drove it, and what it raised.', 'saf-cars'); host.append(t.panel); loading(t.body);
  /* The rate per car comes with the cars themselves; a slow answer holds up
     neither the chart nor the table. */
  qAll('/api/vehicles/directory', own).then((d) => new Map((Array.isArray(d) ? d : d.rows || []).map((r) => [r.plate, { rate: r.alerts_per_100km == null ? null : Number(r.alerts_per_100km), km: Number(r.alert_km) || 0, per_100km_absent: r.alerts_per_100km_absent }])))
    .catch(() => null).then((by) => {
      if (!alive(gen)) return;
      p.body.innerHTML = ''; t.body.innerHTML = '';
      const rated = by ? [...by.entries()].map(([plate, r]) => ({ plate, ...r })).filter((r) => r.rate != null && r.km >= S.floor).sort((a, b) => b.rate - a.rate) : [];
      if (!by) p.body.append(note('The per-car rates could not be loaded.', 'warn'));
      else if (!rated.length) p.body.append(note(`No car has ${fmt(S.floor)} booked km on the days the alert feed covered.`));
      else {
        hbars(p.body, rated.slice(0, 12).map((r) => ({ label: r.plate, n: r.rate, km: r.km })), { signed: false, color: FMS(), valueFmt: (v) => fmt(v, 1), shareOf: (x) => `over ${fmt(x.km)} km`, onClick: (x) => { location.hash = href('vehicle', x.label, 'safety'); } });
        const above = S.rate == null ? null : rated.filter((r) => r.rate > S.rate).length;
        p.body.append(mustRead(above == null ? 'The fleet\u2019s own rate was not measured in these dates.' : `The fleet runs at ${fmt(S.rate, 1)} per 100 km; ${countOf(above, 'car')} of the ${fmt(rated.length)} rated ${plural(above, 'is', 'are')} above it.`));
      }
      if (!rows.length) { t.body.append(note('No car raised an alert in these dates.')); return; }
      const four = (x) => ['harsh_brake', 'harsh_accel', 'sharp_turn', 'overspeed'].reduce((s, k) => s + (Number(x[k]) || 0), 0);
      for (const r of rows) Object.assign(r, { rate: null, km: 0, ...(by?.get(r.plate) || {}) });
      t.body.append(tableFrom(rows, [
        { label: 'Car', key: 'plate', render: (r) => entity('vehicle', r.plate, r.plate) },
        { label: 'Driving alerts per 100 km', key: 'rate', num: true, sortValue: (r) => (r.rate != null && r.km >= S.floor ? r.rate : null), render: (r) => (by ? rateCell(r, S) : none('\u2014', 'the per-car rates could not be loaded')) },
        { label: 'Driving alerts', key: 'n', num: true, render: (r) => fmt(r.n) },
        { label: 'Harsh brake', key: 'harsh_brake', num: true }, { label: 'Harsh acceleration', key: 'harsh_accel', num: true }, { label: 'Sharp turn', key: 'sharp_turn', num: true }, { label: 'Speeding', key: 'overspeed', num: true },
        { label: 'Other', key: '_o', num: true, sortValue: (r) => r.n - four(r), render: (r) => fmt(Math.max(0, r.n - four(r))) },
        { label: 'Tracker faults', key: 'faults', num: true, render: (r) => (r.faults ? fmt(r.faults) : '\u2014') },
        { label: 'Drivers', key: 'drivers', num: true },
        { label: 'Most of them with', key: 'top_driver', render: (r) => (r.top_driver ? entity('driver', r.top_driver_id, r.top_driver) : none('no driver on record', 'nobody is on record with the car on the days these happened')) },
      ], { sortable: true, sortId: 'safetyveh', defaultSort: { key: 'n', dir: 'desc' }, capped: page.truncated ? `all ${fmt(S.cars)} cars with an alert` : null }));
      if (page.truncated) t.body.append(mustRead(`The ${fmt(rows.length)} with the most alerts of ${fmt(S.cars)}. Sorting re-orders these and does not reach the rest.`));
      t.body.append(mustRead('Drivers counts everyone who held the car on a day one of these happened, one person once.'));
    });
}

/* ═══ BY TYPE ════════════════════════════════════════════════════════════ */
function types(host, S) {
  const p = panel('Alerts by type', 'Driving first. The tracker\u2019s own faults are a workshop ticket and are never in the total.', 'saf-kinds'); host.append(p.panel);
  const share = (r) => (S.drivingN ? pct((r.n / S.drivingN) * 100, 1) : '\u2014');
  if (S.driving.length) {
    p.body.append(tableFrom(S.driving, [
      { label: 'Type', key: 'type', render: (r) => `${esc(r.type)}${r.type === S.caution ? '<div class="dim">read with caution</div>' : ''}` },
      { label: 'Driving alerts', key: 'n', num: true, render: (r) => fmt(r.n) }, { label: 'Share of driving alerts', key: '_s', num: true, render: share },
      { label: 'Driving alerts per 100 km', key: '_r', num: true, render: (r) => (S.perType(r.n) == null ? none('\u2014', S.rateWhy || 'the fleet\u2019s km were not measured') : fmt(S.perType(r.n), 1)) },
    ], { compact: true, foot: { n: fmt(S.drivingN), _s: '100%', _r: S.rate == null ? '\u2014' : fmt(S.rate, 1) } }));
    const box = el('div'); p.body.append(box);
    hbars(box, S.driving.map((r) => ({ label: r.type, n: r.n })), { signed: false, color: FMS() });
  } else p.body.append(note('No driving alert in these dates.', 'ok'));
  if (S.caution) p.body.append(note(`${typeMakes(S.caution).replace(/^./, (c) => c.toUpperCase())} ${pct(S.topShare, 0)} of all driving alerts. When one type is most of everything, the tracker\u2019s own threshold may be set too low. Ask FMS what it is before a driver is judged on it.`, 'warn'));
  const f = panel('Tracker faults', 'The box reporting on itself. Not driving, and in no driver\u2019s count.', 'saf-faults'); host.append(f.panel);
  if (S.faults.length) {
    f.body.append(tableFrom(S.faults, [{ label: 'Fault', key: 'type' }, { label: 'Times', key: 'n', num: true, render: (r) => fmt(r.n) }], { compact: true, foot: { n: fmt(S.faultN) } }));
    f.body.append(mustRead(`<a class="lnk" href="${href('feeds')}">Tracker data</a> says which cars send nothing at all.`));
  } else f.body.append(note('No tracker reported a fault in these dates.', 'ok'));
}

/* ═══ WEEK BY WEEK, on the same base as the rate above ═══════════════════ */
function weeks(host, W) {
  const p = panel('The fleet\u2019s rate, week by week', 'Driving alerts per 100 booked km, the last 12 weeks whatever dates are chosen above.', 'saf-weeks'); host.append(p.panel);
  if (W.failed) { p.body.append(note(`The weeks could not be read: ${W.failed}`, 'warn')); return; }
  const ws = W.weeks || []; const got = ws.filter((w) => w.per_100km != null);
  if (!got.length) { p.body.append(note(hides('BK') ? withheldSentence('BK') : 'The alert feed covered no day of the last 12 weeks.')); return; }
  gapBars(p.body, ws.map((w) => ({ from: w.from, rate: w.per_100km ?? 0, none: w.per_100km == null, w })), { x: 'from', y: 'rate', label: 'Driving alerts per 100 km', gapKey: 'none', gapLabel: 'the alert feed covered no day of it', bucketNoun: 'weeks', color: FMS(), valueFmt: (v) => fmt(v, 1), inProgress: false });
  /* Two whole weeks against each other, never one that is still running. */
  const whole = got.filter((w) => !w.partial && w.covered_days === w.days); const now = ws[ws.length - 1]; const last = whole[whole.length - 1], before = whole[whole.length - 2];
  if (last && before) {
    const d = last.per_100km - before.per_100km;
    p.body.append(mustRead(`The week of ${esc(dayStr(last.from))} ran at ${fmt(last.per_100km, 1)}, ${Math.abs(d) < 0.05 ? 'the same as' : d > 0 ? `${fmt(d, 1)} above` : `${fmt(-d, 1)} below`} the week of ${esc(dayStr(before.from))}${Math.abs(d) < 0.05 ? '' : d > 0 ? ', which is worse' : ', which is better'}.`));
  }
  if (now?.partial) p.body.append(mustRead(`The last bar is this week, ${now.days} of 7 days so far.`));
  const part = ws.filter((w) => w.per_100km != null && w.covered_days < w.days).length;
  if (part) p.body.append(mustRead(`In ${countOf(part, 'week')} the alert feed was dark on some days; those days are in neither the alerts nor the km.`));
}

/* Why a driver has no rate, each reason with its own count. */
const whyUnrated = (S) => [S.short ? `${countOf(S.short, 'driver')} with under ${fmt(S.floor)} booked km on the days the alert feed covered: a rate over so little means nothing.` : null,
  S.faultOnly ? `${countOf(S.faultOnly, 'driver')} whose cars sent tracker faults and no driving alert, so nothing there measures the driving.` : null].filter(Boolean).join(' ');
function absent(host, S) {
  const a = el('div'); host.append(a);
  absenceBand(a, [
    { label: 'What counts as harsh', fig: null, none: 'The tracker\u2019s call', why: 'The tracker files an alert when its own threshold trips. FleetMirror does not hold that threshold and cannot say how hard a brake was.' },
    { label: 'Alerts with no driver on record', hl: S.nobodyN > 0, fig: S.nobodyN ? fmt(S.nobodyN) : null, none: 'None', why: S.nobodyN ? 'Nobody is on record with the car that day, so these are counted for the fleet and given to no one.' : 'Every alert falls on a day somebody held the car.' },
    { label: 'Drivers who cannot be rated', fig: S.unrated ? `${fmt(S.unrated)} of ${fmt(S.people.length)}` : null, none: 'None', why: S.unrated ? whyUnrated(S) : 'Every driver with an alert has enough booked km for a rate.' },
    { label: 'What happened, and what it cost', fig: null, none: 'Not recorded', why: 'No feed records a collision, a complaint or a near miss. People write accidents down, on the Accidents page.' },
  ]);
}
