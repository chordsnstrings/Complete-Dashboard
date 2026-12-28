/* THE DRIVER AT A GLANCE, for every team (the operator, 2026-12-28: "this
   should have more modals that will give required data to everyone at one
   glance", under a picture of the Earnings tab: four tiles and an empty half
   row; and "remember terminology should be all consistent everywhere").
   ════════════════════════════════════════════════════════════════════════════
   One list of tiles, in four groups, read by the driver's Overview on the
   computer and by the driver's page on the phone:
     Money            Finance, the Cash desk
     Work             Operations, Dispatch
     Car and safety   the garage, Safety
     Papers and people  HR, Management
   The Earnings tab draws the first group with the work behind it.

   · Every name comes from terms.js. A tile here may not type a label that
     terms.js has (test/driver_glance.test.mjs).
   · Every figure is the one the tab behind it prints, from the same answer, and
     the tile opens that tab. Nothing is worked out a second time here.
   · What cannot be measured keeps its reason (`na`); the page lists those once,
     at its foot. What a role may not read is not there at all.
   · Money and Work are drawn with the page. The other two wait for slower
     answers and are filled when they come, so the first figures are never late.

   Tiles only, no page: both builds draw them with their own tile. */
import { fmt, money, pct, dayStr, dateStr, countOf, sourceLabel, splitAlerts, alertRateFigure } from './ui.js';
import { href, qAll, api } from './data.js';
import { moneyTile } from './earnglance.js';
import { catText } from './category.js';
import { canOpenView, levelOf } from './access.js';
import { T, OPS, PAPER_NAME } from './terms.js';
import { dubaiDay } from './tz.js';

const sum = (list, k) => list.reduce((a, r) => a + (Number(r[k]) || 0), 0);
const at = (day) => dayStr(`${String(day).slice(0, 10)}T12:00:00`);
const none = 'no booking in these dates';
const noFare = (worked) => (worked ? 'no booking in these dates reports a fare. A platform sends the fare some days after the trip' : none);

/* ── money ────────────────────────────────────────────────────────────── */
/** PowerDrive over the page's own dates, or why not. { value, text, sub, na } */
export function chargingOf(pd) {
  const na = (why) => ({ na: why });
  if (!pd) return na('this account is not placed on a person, and a PowerDrive wallet is linked to a person');
  if (pd._err) return na(`PowerDrive could not be read here: ${pd._err.message || 'no answer'}`);
  if (pd.why) return na(pd.why.replace(/\.$/, ''));
  const w = pd.in_dates;
  if (!w) return na('the server did not say what was charged in these dates');
  if (w.cost == null) return na(`PowerDrive states no amount on ${w.charges === 1 ? 'the one charge' : `any of the ${fmt(w.charges)} charges`} of these dates`);
  const least = w.cost_unknown || pd.history_read === false ? 'at least ' : '';
  return { value: Number(w.cost), least: !!least, text: `${least}${money(w.cost)}`,
    sub: w.charges ? `${countOf(w.charges, 'session')}, ${fmt(w.kwh)} kWh, VAT included` : 'no PowerDrive session in these dates' };
}

export function moneyTiles(D, { to = null, pd = null, tipPct = null } = {}) {
  const { k, worked, S, M } = D; const F = M.figs; const P = S && !S._err ? S.places : null;
  const chg = chargingOf(pd);
  const owed = P && worked ? (Number(P.owed_platforms?.value) || 0) + (Number(P.owed_hotels?.value) || 0) : null;
  const next = (P?.owed_platforms?.lands || []).find((x) => x && x.on);
  const gross = Number(F.gross.v);
  return [
    moneyTile(F.gross, { to }),
    moneyTile(F.commission, F.commission.na || !(gross > 0) ? { to } : { to, sub: `${pct((Math.abs(F.commission.v) / gross) * 100, 1)} of ${T.GROSS_REVENUE}` }),
    moneyTile(F.tips, F.tips.na || tipPct == null ? { to } : { to, sub: `${pct(tipPct, 1)} of the fares on Uber\u2019s statements` }), moneyTile(F.tolls, { to }),
    chg.na ? { label: T.CHARGING_COST, key: 'charging', na: chg.na } : { label: T.CHARGING_COST, key: 'charging', value: chg.text, sub: chg.sub, to, who: false },
    F.net.na || chg.na ? { label: T.AFTER_CHARGING, key: 'after-charging', na: F.net.na || chg.na }
      : { label: T.AFTER_CHARGING, key: 'after-charging', value: `${chg.least ? 'at most ' : ''}${money(Math.round((Number(F.net.v) - chg.value) * 100) / 100)}`, sub: 'the two figures, one less the other' },
    k.avg_fare == null ? { label: T.REVENUE_PER_TRIP, key: 'per-trip', na: noFare(worked) }
      : { label: T.REVENUE_PER_TRIP, key: 'per-trip', value: money(k.avg_fare, 'AED', 2), sub: `over the ${countOf(+k.priced_trips || 0, 'booking')} with a fare` },
    Number(k.priced_km) > 0 && k.priced_measured_revenue != null
      ? { label: T.REVENUE_PER_KM, key: 'per-km', value: money(Number(k.priced_measured_revenue) / Number(k.priced_km), 'AED', 2), sub: `${fmt(k.priced_km)} km over the ${countOf(+k.priced_measured_trips || 0, 'trip')} with a fare and a distance` }
      : { label: T.REVENUE_PER_KM, key: 'per-km', na: k.avg_fare == null ? noFare(worked) : 'no booking reports both a fare and a distance' },
    !worked || P?.driver?.collected == null ? { label: T.CASH_FARES, key: 'cash-fares', na: worked ? F.cash.na || 'the money statement could not be read' : none }
      : { label: T.CASH_FARES, key: 'cash-fares', value: money(P.driver.collected), sub: `${countOf(sum(S.days || [], 'cash_trips'), 'completed cash trip')} in these dates`, to, who: false },
    moneyTile(F.cash, { to }),
    owed == null ? { label: T.STILL_OWED, key: 'owed', na: worked ? F.net.na || 'the money statement could not be read' : none }
      : { label: T.STILL_OWED, key: 'owed', value: money(owed), sub: next ? `by the platforms and hotels \u00b7 ${money(next.amount)} from ${sourceLabel(next.platform)} due ${at(next.on)}` : owed ? 'by the platforms and hotels' : 'every platform has paid these dates', to, who: false },
  ];
}

/** Whether to ask for it: what a driver earns is not every role's to read. */
export const seesTarget = () => ['M', 'F'].includes(levelOf('EARN'));
/** The month's target, from GET /api/target/driver. */
export function targetTile(d, to = null) {
  const label = T.MONTH_TARGET;
  if (!d || d._err) return d?._err?.name === 'WithheldError' ? null : { label, key: 'target', na: 'the target could not be read just now' };
  const s = d.so_far;
  if (!s) return d.why_not ? { label, key: 'target', na: d.why_not.replace(/\.$/, '') } : null;
  return { label, key: 'target', value: s.pct == null ? money(s.target) : `${fmt(s.pct)}%`, sub: `${money(s.gross, 'AED', 0)} of ${money(s.target, 'AED', 0)} to ${at(s.through)}`, to, who: false };
}

/* ── work ─────────────────────────────────────────────────────────────── */
export function workTiles(D, { days = null, to = null, completedTo = null } = {}) {
  /* The days of the window that have begun: "9 of 31 days" on the 28th would count three nobody could work. */
  const end = days?.to && dubaiDay(new Date()) < days.to ? dubaiDay(new Date()) : days?.to;
  const daysAsked = days?.from && end ? Math.round((Date.parse(end) - Date.parse(days.from)) / 864e5) + 1 : 0;
  const { k, worked, bookingsN } = D;
  const known = k.outcome_n && k.completed != null; const noEnd = worked ? 'no platform here says how a booking ended' : none;
  const noOnline = k.hours_online_absent || 'no platform this driver works on reports when a driver is online';
  return [
    known ? { label: OPS.TRIPS_COMPLETED, key: 'trips', hero: true, value: fmt(k.completed), to: completedTo, who: false, sub: `of ${countOf(bookingsN, 'booking')}${Number(k.trips_per_day) ? ` \u00b7 ${fmt(k.trips_per_day, 1)} bookings a day worked` : ''}` }
      : { label: OPS.TRIPS_COMPLETED, key: 'trips', na: noEnd },
    k.completion_pct == null ? { label: OPS.COMPLETION_RATE, key: 'completion', na: noEnd }
      : { label: OPS.COMPLETION_RATE, key: 'completion', value: pct(k.completion_pct, 1), sub: `${countOf(+k.not_completed || 0, 'booking')} did not complete \u00b7 target 95%`, to: to?.quality, who: false },
    worked ? { label: OPS.DAYS_WORKED, key: 'days', value: fmt(k.days_worked), sub: daysAsked >= k.days_worked ? `of ${countOf(daysAsked, 'day')}` : 'days with a booking', to: to?.activity, who: false }
      : { label: OPS.DAYS_WORKED, key: 'days', na: none },
    k.hours_online == null ? { label: OPS.ONLINE_HOURS, key: 'online', na: noOnline }
      : { label: OPS.ONLINE_HOURS, key: 'online', value: `${fmt(k.hours_online, 1)} h`, sub: `Uber, over ${countOf(+k.hours_days, 'day')} \u00b7 ${fmt(k.hours_on_job, 1)} h on a trip on those days`, to: to?.activity, who: false },
    k.utilisation_pct == null ? { label: OPS.UTILIZATION, key: 'utilization', na: k.hours_online == null ? noOnline : 'it needs both the hours online and the hours on a trip' }
      : { label: OPS.UTILIZATION, key: 'utilization', value: pct(k.utilisation_pct), sub: 'hours on a trip, of the hours online', to: to?.activity, who: false },
  ];
}

/* ── car and safety ───────────────────────────────────────────────────── */
export function carTiles({ live, prof, k, quality, unauthorized, fines, accidents, to = {} }) {
  const out = [];
  const held = [...(prof?.vehicles || [])].sort((a, b) => String(b.last_day || '').localeCompare(String(a.last_day || '')))[0];
  const plate = live && !live._err && live.plate ? live.plate : held?.plate || null;
  out.push(plate ? { label: 'Car', key: 'car', value: plate, sub: live?.plate ? `${live.stale ? 'last seen in it' : 'in it now'} on Uber` : `last held ${dateStr(held.last_day)}`, to: canOpenView('vehicle') ? href('vehicle', plate) : null, who: false }
    : { label: 'Car', key: 'car', na: 'no booking of this driver names a car' });
  if (quality && !quality._err) {
    const ev = splitAlerts(quality.alerts || []); const r = alertRateFigure(quality); const base = quality.fleet_alerts_per_100km;
    out.push(r.measured ? { label: OPS.ALERT_RATE, key: 'alerts', value: r.text, sub: `${base == null ? 'the fleet\u2019s rate is not known' : `the fleet\u2019s is ${fmt(base, 1)}`} \u00b7 ${countOf(ev.drivingN, 'alert')}`, to: to.quality, who: false }
      : { label: OPS.ALERT_RATE, key: 'alerts', na: String(r.title || '').replace(/^Not measured\. /, '').replace(/\.$/, '') || 'nothing says how far the car drove while the tracker was reporting' });
  } else if (!quiet(quality)) out.push({ label: OPS.ALERT_RATE, key: 'alerts', na: 'the driving alerts could not be read just now' });
  out.push(k?.rating == null ? { label: OPS.RIDER_RATING, key: 'rating', na: 'no platform has sent a rating for this driver' }
    : { label: OPS.RIDER_RATING, key: 'rating', value: Number(k.rating).toFixed(2), sub: `${sourceLabel(k.rating_platform || 'uber')}\u2019s own, out of 5`, to: to.quality, who: false });
  const u = unauthorized;
  if (u && !u._err && u.attributed) {
    const c = u.coverage || {}; const n = +u.attributed.total || 0; const sure = u.attributed.by_tier?.bracketed || 0;
    out.push(c.days_with_data === 0 || c.plates_held === 0 ? { label: OPS.UNAUTHORIZED, key: 'unauthorized', na: c.plates_held === 0 ? 'this driver had no car in these dates, so there was nothing to watch' : 'no seat sensor watched this driver\u2019s car in these dates' }
      : { label: OPS.UNAUTHORIZED, key: 'unauthorized', value: fmt(n), sub: `${n ? `linked to this driver, ${fmt(sure)} proven by trip times` : 'none linked to this driver'} \u00b7 ${fmt(c.days_with_data)} of ${countOf(+c.days_in_window || 0, 'day')} watched`, to: to.unauthorized, who: false });
  } else if (!quiet(u)) out.push({ label: OPS.UNAUTHORIZED, key: 'unauthorized', na: 'the list could not be read just now' });
  if (fines && !fines._err) {
    const t = fines.totals || {}; const live2 = (fines.rows || []).filter((r) => r.state !== 'withdrawn' && r.state !== 'undone');
    out.push({ label: 'Fines', key: 'fines', value: fmt(live2.length), sub: !live2.length ? 'none on record for this driver' : t.open ? `${fmt(t.open)} not decided${t.open_amount == null ? '' : `, ${money(t.open_amount)}`}${t.late ? ` \u00b7 ${fmt(t.late)} past the day to pay` : ''}` : 'each one is decided', to: href('fine'), who: false });
  }
  if (accidents && !accidents._err) {
    const t = accidents.totals || {};
    out.push({ label: 'Accidents', key: 'accidents', value: fmt(t.accidents || 0), sub: !t.accidents ? 'none on record for this driver' : `${fmt(t.this_year || 0)} this year${t.claims_open ? ` \u00b7 ${countOf(t.claims_open, 'claim')} open` : ''}`, to: href('accidents'), who: false });
  }
  return out;
}
/* A refusal is not a failure: the role may not read it, and the page says so
   once at its top. Nothing asked is nothing to say. */
const quiet = (x) => x == null || x._err?.name === 'WithheldError' || x._err?.status === 403 || x._err?.status === 404;

/* ── papers and people ────────────────────────────────────────────────── */
export function peopleTiles({ prof, category, papers, notes, complaints, pay, to = {} }) {
  const out = [];
  const st = prof?.standing || []; const barred = new Set(prof?.banned_on || []);
  if (st.length || barred.size) {
    const by = new Map();
    for (const s of st) {
      const yes = s.is_banned || barred.has(s.platform) ? false : s.can_earn != null ? s.can_earn : s.state ? /^active$/i.test(s.state) : null;
      by.set(s.platform, by.get(s.platform) === true || yes === true ? true : yes ?? by.get(s.platform) ?? null);
    }
    for (const p of barred) if (!by.has(p)) by.set(p, false);
    const can = [...by].filter(([, y]) => y === true).map(([p]) => sourceLabel(p)); const not = [...by].filter(([, y]) => y === false).map(([p]) => sourceLabel(p));
    out.push(can.length || not.length ? { label: 'Can take work', key: 'work', value: can.length ? can.join(', ') : 'No', sub: not.length ? `not on ${not.join(', ')}` : 'on every platform that says', to: to.status, who: false }
      : { label: 'Can take work', key: 'work', na: 'no platform this driver has an account on says' });
  }
  if (category && !category._err) {
    const tier = category.tier?.tier;
    out.push({ label: 'Driver category', key: 'category', value: catText(category.current), sub: !category.current?.category ? 'pay and the tier wait for it' : tier ? `Tier ${tier}` : category.current.category === 'company' ? 'no tier yet' : null, to: canOpenView('driver-category') ? href('driver-category') : null, who: false });
  }
  if (papers && !papers._err && papers.documents) {
    const dated = Object.entries(papers.documents).filter(([, d]) => d?.expires).map(([kind, d]) => ({ kind, on: String(d.expires).slice(0, 10) })).sort((a, b) => a.on.localeCompare(b.on));
    const missing = Object.entries(papers.documents).filter(([, d]) => !d?.expires).length; const first = dated[0];
    const late = first && papers.today && first.on < papers.today;
    out.push(first ? { label: 'Next paper to end', key: 'papers', value: dateStr(first.on), sub: `${PAPER_NAME[first.kind] || first.kind}${late ? ', it has ended' : ''}${missing ? ` \u00b7 ${countOf(missing, 'paper')} with no date` : ''}`, to: to.papers, who: false }
      : { label: 'Next paper to end', key: 'papers', na: 'no paper of this driver has a date yet' });
  } else if (prof?.licence?.expires || prof?.hr?.licence_expires) {
    out.push({ label: 'Driving licence ends', key: 'papers', value: dateStr(prof.licence?.expires || prof.hr.licence_expires), who: false });
  }
  if (notes && !notes._err && notes.counts) {
    const w = (notes.counts.written_warning || 0) + (notes.counts.final_warning || 0);
    out.push({ label: 'Warnings', key: 'warnings', value: fmt(w), sub: `in 12 months, of ${countOf(notes.counts.all || 0, 'note')}`, to: to.notes, who: false });
  }
  if (complaints && !complaints._err && complaints.counts) {
    const c = complaints.counts;
    out.push({ label: 'Complaints', key: 'complaints', value: fmt(c.ever || 0), sub: c.ever ? `${fmt(c.open || 0)} not closed` : 'none about this driver', to: to.quality, who: false });
  }
  if (pay && !pay._err && pay.shown !== false) {
    const r = pay.result; const u = r?.range?.usual;
    out.push(r?.pay != null ? { label: T.DRIVER_PAY, key: 'pay', value: money(r.pay), sub: `${pay.month_name} so far${u?.pay != null ? ` \u00b7 usually ${money(u.pay, 'AED', 0)} by its end` : ''}`, to: to.pay, who: false }
      : { label: T.DRIVER_PAY, key: 'pay', na: String(r?.why || pay.absent_reason || 'it cannot be worked out yet').replace(/\.$/, '') });
  } else if (pay && !pay._err && pay.why) out.push({ label: T.DRIVER_PAY, key: 'pay', na: 'pay by driver is shown once signing in is required for everybody' });
  return out;
}

/* ── the slower answers ───────────────────────────────────────────────── */
/** What the last two groups are made from, a promise for each group. Every
    answer is on its own: one that fails or is refused leaves the others. What a
    role may not open is not asked for, so its tile is not there. An account on
    no person has no fine, paper or note of its own, so those are not asked. `given` hands over what the page has asked for already, by name: an
    answer, a promise, or a way to ask. */
export function readRest(id, prof, given = {}) {
  const p = prof?.person_id ?? null;
  const soft = (x) => Promise.resolve(x).catch((e) => ({ _err: e }));
  const got = (key, ask) => soft(typeof given[key] === 'function' ? given[key]() : given[key] ?? ask());
  const windowed = (key, path, may = true) => (may ? got(key, () => qAll(path, { id })) : null);
  const own = (key, path, may = true) => (p == null || !may ? null : got(key, () => api(path)));
  const papers = ['M', 'F'].includes(levelOf('HR')) && levelOf('DOC') === 'F';   // people_ui.js seesPapers
  const all = async (o) => Object.fromEntries(await Promise.all(Object.entries(o).map(async ([k, v]) => [k, await v])));
  return {
    car: all({ live: windowed('live', '/api/status/driver'), quality: windowed('quality', '/api/driver/quality', canOpenView('driver', 'quality')), unauthorized: windowed('unauthorized', '/api/driver/unauthorized', canOpenView('driver', 'unauthorized')),
      fines: own('fines', `/api/fines?person=${p}`, canOpenView('fine')), accidents: own('accidents', `/api/accidents?person=${p}`, canOpenView('accidents')) }),
    people: all({ category: own('category', `/api/driver-category/${p}/history`), papers: own('papers', `/api/hr/papers?person=${p}`, papers), notes: own('notes', `/api/driver-notes?person=${p}`, canOpenView('driver-notes')),
      complaints: own('complaints', `/api/desk/complaints?state=all&person_id=${p}`, canOpenView('complaints')), pay: own('pay', `/api/pay/driver?person=${p}`, canOpenView('driver', 'pay')) }),
  };
}

/** The addresses the tiles open, for a driver known by `addr`. */
export const doorsOf = (addr) => Object.fromEntries(['money', 'earnings', 'activity', 'quality', 'trips', 'unauthorized', 'pay']
  .map((tab) => [tab, canOpenView('driver', tab) ? href('driver', addr, tab) : null]));
/** The groups' names, one wording for both builds. */
export const GROUP = Object.freeze({ work: 'Work', money: 'Money', car: 'Car and safety', people: 'Papers and people' });
