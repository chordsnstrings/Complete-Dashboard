/* Uber: who was online, hour by hour — one day, and a range of days.
   ───────────────────────────────────────────────────────────────────────
   The operator, 2026-10-14: "we need to show driver online by hour on uber and
   store it to fetch previous data". sql/schema_v106.sql keeps the hours;
   api/online_hours_sql.js defines them. These two routes read them.

   GET /api/online/hours?day=YYYY-MM-DD[&fleet=]
     The 24 hours of one Dubai day: how many Uber drivers were online in each,
     the driver-hours, and the average online at once — then every driver's
     minutes, hour by hour. What the TIMELINE recorded (stored, the record) is
     kept apart from what the LIVE status feed says about the hours the
     timeline has not reached yet (today, up to three hours behind): those
     come from driver_status_event at request time, never stored, and every
     hour says which source it rests on and whether it is complete.

   GET /api/online/hours/range?from=&to=[&fleet=]  (or ?days=)
     Day × hour, from the stored table only: drivers online and driver-hours
     per cell, and the per-hour average over the days that have a record —
     the history Uber's 31-day timeline does not keep.

   "Drivers" here are Uber ACCOUNTS: the timeline is keyed on the account and
   carries no person key (sql/schema_v37.sql). On this one channel an account
   is a driver; a person with two Uber accounts would count twice, and the
   response says so in `basis`. */
import { winDays } from './window.js';
import { dubaiIso } from '../src/util.js';
import { LIVE_HOURS_SQL, FIRST_LAST_SQL, ON_TRIP_SQL } from './online_hours_sql.js';

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;
const dubaiToday = () => dubaiIso();
const dayStartMs = (day) => Date.parse(`${day}T00:00:00+04:00`);
const r1 = (v) => Math.round(v * 10) / 10;

/* The day the timeline's record begins on production (collector/docs/
   COVERAGE.md: 100% of complete days from 2026-07-28, nothing before, and
   unrecoverable). An earlier day is answered absent with that reason. */
export const TIMELINE_FROM = '2026-07-28';

export const BASIS = 'Online means ONLINE or on a trip on Uber, from Uber’s own timeline of each '
  + 'account (collected every 3 hours, kept here hour by hour). Drivers are Uber accounts: the timeline '
  + 'carries no person key, so one person with two Uber accounts would count twice. Average online is '
  + 'the driver-minutes in the hour over the minutes of it that are measured — how many were online at '
  + 'once, on average.';

/* driver_status_event began at 13:41 UTC on 14 September 2026 (COVERAGE.md,
   "The live driver status was arriving every two minutes and being
   discarded"). Before it the live feed holds nothing, so an hour it would
   cover is not "live, nobody online" — it is not measured. */
export const LIVE_FROM = '2026-09-14T13:41:00Z';
const LIVE_FROM_MS = Date.parse(LIVE_FROM);

export function onlineHoursRoutes(app, { q, wrap }) {
  /* The last timeline run that reached Uber, per fleet asked for — before
     `asOf` when given. */
  const timelineTo = async (fleet, asOf = null) => {
    const [r] = await q(
      `SELECT max(finished_at) AS at FROM collection_run
        WHERE source = 'uber_timeline' AND status <> 'error'
          AND ($1::text IS NULL OR fleet_id = $1 OR fleet_id IS NULL)
          AND ($2::timestamptz IS NULL OR finished_at <= $2::timestamptz)`, [fleet, asOf]);
    return r?.at ? new Date(r.at).getTime() : null;
  };
  /* WHAT THE STORE HOLDS. The hours are read from driver_online_hour, which
     holds only what a rollup pass has built (sql/schema_v107.sql). Built from
     the timeline as it stood at `at`, and back to `from`. An hour is RECORDED
     only up to the last timeline run that finished before `at`, and only on a
     day at or after `from`; judging it by the timeline's own last run made an
     empty table read as a day with nobody online (production, 2026-10-14). */
  const builtState = async () => {
    const [r] = await q(`SELECT read_at, built_from::text AS built_from FROM driver_online_hour_build`, []);
    if (!r?.read_at) return null;
    return { at: new Date(r.read_at).toISOString(), from: String(r.built_from || '').slice(0, 10) || null };
  };
  const NOT_BUILT = 'the hour-by-hour record has not been built for this day yet — it is built from Uber’s timeline after each '
    + 'collection, and back through all of history every night';

  app.get('/api/online/hours', wrap(async (req, res) => {
    const day = String(req.query.day || dubaiToday());
    if (!ISO_DAY.test(day) || Number.isNaN(Date.parse(`${day}T00:00:00Z`))) {
      return res.status(400).json({ error: 'day must be YYYY-MM-DD' });
    }
    const fleet = ['ecosine', 'egari'].includes(req.query.fleet) ? req.query.fleet : null;
    const d0 = dayStartMs(day);
    const d1 = d0 + 864e5;
    const now = Date.now();
    if (d0 > now) return res.status(400).json({ error: 'that day has not started' });

    const [stored, names, toMs, built] = await Promise.all([
      q(`SELECT driver_ext_id, fleet_id, hour, online_min::float8 AS online_min, open_min::float8 AS open_min
           FROM driver_online_hour
          WHERE day = $1::date AND platform = 'uber' AND ($2::text IS NULL OR fleet_id = $2)`, [day, fleet]),
      q(`SELECT driver_ext_id, min(full_name) FILTER (WHERE btrim(coalesce(full_name, '')) <> '') AS name
           FROM driver_platform_state WHERE platform = 'uber' GROUP BY 1`, []),
      timelineTo(fleet),
      builtState(),
    ]);
    /* Recorded up to: the timeline run the store was last built from, on a
       day the store has been built back to. */
    const builtForDay = Boolean(built && built.from && day >= built.from);
    const recTo = builtForDay ? await timelineTo(fleet, built.at) : null;

    /* The live feed for what the store does not hold: from the later of the
       day's start and the recorded instant, to the earlier of the day's end
       and now — and never before the live feed itself began. */
    const liveFrom = Math.max(d0, recTo ?? d0, LIVE_FROM_MS);
    /* AND NEVER PAST ITS LAST ANSWER (review, 2026-12-25). The hours were taken
       as measured up to this moment whatever the feed had said, so with a feed
       that had stopped, or had never answered, every later hour read 0 drivers
       and "Provisional". It answers every two minutes; within ten it is taken
       as up to date, so the hour in progress stays whole. */
    const [seen] = await q(`SELECT max(observed_at) AS at FROM driver_status_now WHERE platform = 'uber'`, []);
    const polled = seen?.at ? new Date(seen.at).getTime() : 0;
    const liveTo = Math.min(d1, polled >= now - 10 * 60000 ? now : polled);
    const live = liveTo > liveFrom
      ? await q(LIVE_HOURS_SQL, [new Date(liveFrom).toISOString(), new Date(liveTo).toISOString(), fleet])
      : [];
    /* The exact first and last minute, and what the time was used for, both
       from the confirmed hours only. */
    const confirmedTo = recTo != null && recTo > d0 ? new Date(Math.min(d1, now, recTo)).toISOString() : null;
    const [spans, used] = confirmedTo ? await Promise.all([
      q(FIRST_LAST_SQL, [new Date(d0).toISOString(), new Date(d1).toISOString(), fleet]),
      q(ON_TRIP_SQL, [day, fleet, confirmedTo]),
    ]) : [[], []];

    const nameOf = new Map(names.map((n) => [n.driver_ext_id, n.name]));
    const people = new Map();
    const person = (id, fleetId) => {
      if (!people.has(id)) {
        people.set(id, { driver_ext_id: id, name: nameOf.get(id) || null, fleet_id: fleetId || null,
          minutes: Array(24).fill(0), live_minutes: Array(24).fill(0), open_minutes: Array(24).fill(0),
          first_at: null, last_at: null, live_last: null });
      }
      return people.get(id);
    };
    /* A day the store has not been built back to is read from the live feed
       alone: rows an earlier pass left there are not counted beside it, or one
       minute could be counted from both. */
    for (const r of builtForDay ? stored : []) {
      const p = person(r.driver_ext_id, r.fleet_id);
      p.minutes[r.hour] += r.online_min;
      p.open_minutes[r.hour] += r.open_min;
    }
    const ms = (v) => (v == null ? null : new Date(v).getTime());
    const reach = (p, a, b) => {
      if (a != null && (p.first_at == null || a < p.first_at)) p.first_at = a;
      if (b != null && (p.last_at == null || b > p.last_at)) p.last_at = b;
    };
    /* Only for an account the hours already hold: the spans are a second read
       of the same record and must not add a person to it. */
    for (const s of builtForDay ? spans : []) if (people.has(s.driver_ext_id)) reach(people.get(s.driver_ext_id), ms(s.first_at), ms(s.last_at));
    for (const r of live) {
      const p = person(r.driver_ext_id, r.fleet_id);
      p.live_minutes[r.hour] += r.online_min;
      reach(p, ms(r.first_at), ms(r.last_at));
      p.live_last = Math.max(p.live_last ?? 0, ms(r.last_at) ?? 0);
    }
    const tripBy = new Map();
    const hourUse = Array.from({ length: 24 }, () => ({ trip_min: 0, trips: 0 }));
    for (const u of used) {
      hourUse[u.hour].trip_min += u.trip_min; hourUse[u.hour].trips += u.trips;
      tripBy.set(u.driver_ext_id, (tripBy.get(u.driver_ext_id) || 0) + u.trip_min);
    }

    /* Each hour: which source it rests on, and how much of it is measured.
       The timeline's minutes end where its last run ended (toMs) and the live
       feed's begin there (liveFrom), so the two never cover the same minute. */
    const hours = Array.from({ length: 24 }, (_, h) => {
      const hs = d0 + h * 3600e3;
      const he = hs + 3600e3;
      if (hs >= now) {
        return { hour: h, state: 'future', drivers: null, drivers_live_only: 0, online_h: null, live_h: 0,
          avg_online: null, measured_min: 0, confirmed_h: null, trips: null, on_trip_h: null };
      }
      const elapsed = (Math.min(he, now) - hs) / 60000;
      const recMin = recTo == null ? 0 : Math.max(0, Math.min(he, now, recTo) - hs) / 60000;
      const liveCov = liveTo > liveFrom ? Math.max(0, Math.min(he, liveTo) - Math.max(hs, liveFrom)) / 60000 : 0;
      const covered = Math.min(elapsed, recMin + liveCov);
      let mins = 0, liveMins = 0, drivers = 0, liveOnly = 0;
      for (const p of people.values()) {
        const a = p.minutes[h], b = p.live_minutes[h];
        mins += a; liveMins += b;
        if (a + b > 0) { drivers += 1; if (a === 0) liveOnly += 1; }
      }
      const whole = (x) => x >= elapsed - 0.5;
      /* An hour nothing measured has no figure: 'not_built' where the
         timeline has reached it but the store has not been built from that
         run, 'not_collected' where the timeline has not reached it. */
      const none = covered <= 0;
      /* Nothing measured is asked first: in the first half minute of an hour
         "within half a minute of whole" is true of 0, and the row read
         "Confirmed" beside five dashes. */
      const state = none ? (toMs != null && toMs > hs ? 'not_built' : 'not_collected')
        : whole(recMin) ? 'recorded'
          : whole(covered) ? (recMin > 0 ? 'recorded+live' : 'live') : 'partial';
      return {
        hour: h, state, drivers: none ? null : drivers, drivers_live_only: liveOnly,
        online_h: none ? null : r1((mins + liveMins) / 60), live_h: r1(liveMins / 60),
        avg_online: covered > 0 ? r1((mins + liveMins) / covered) : null,
        measured_min: Math.round(covered),
        /* The part of it Uber's timeline has confirmed, and what that part was
           used for. Null, not 0, where nothing is confirmed. */
        confirmed_h: recMin > 0 ? r1(mins / 60) : null,
        trips: recMin > 0 ? hourUse[h].trips : null,
        on_trip_h: recMin > 0 ? r1(hourUse[h].trip_min / 60) : null,
      };
    });

    const list = [...people.values()].map((p) => {
      const per = p.minutes.map((m, h) => Math.round((m + p.live_minutes[h]) * 10) / 10);
      return { driver_ext_id: p.driver_ext_id, name: p.name, fleet_id: p.fleet_id,
        minutes: per, live: p.live_minutes.map((m) => m > 0),
        total_min: Math.round(per.reduce((a, b) => a + b, 0)),
        first_at: p.first_at == null ? null : new Date(p.first_at).toISOString(),
        last_at: p.last_at == null ? null : new Date(p.last_at).toISOString(),
        /* Online at the live feed's last look, not five minutes ago. */
        online_now: p.live_last != null && liveTo >= now - 1000 && p.live_last >= liveTo - 5 * 60000,
        /* Null, not 0, for an account with no confirmed minute: what its
           provisional ones were used for is not known yet. */
        on_trip_min: confirmedTo && (tripBy.has(p.driver_ext_id) || p.minutes.some((m) => m > 0))
          ? Math.round(tripBy.get(p.driver_ext_id) || 0) : null,
        first_hour: per.findIndex((m) => m > 0), last_hour: 23 - [...per].reverse().findIndex((m) => m > 0) };
    }).sort((a, b) => b.total_min - a.total_min || String(a.name).localeCompare(String(b.name)));

    const before = day < TIMELINE_FROM;
    const measured = hours.some((x) => x.measured_min > 0);
    const anyone = list.some((p) => p.total_min > 0);
    const liveRead = liveTo > liveFrom;
    /* THE DAY'S HOURS, AND THEIR SPLIT. The page printed 741.1 for a day its
       own list of days called 529.9: this route adds the live feed's hours to
       the timeline's and the other reads the timeline alone, and neither said
       so. Both parts are sent, summed from the minutes themselves (the total
       was a sum of each driver's whole minutes, up to half an hour adrift over
       a hundred drivers), so the parts add up to the total and the confirmed
       part is the other route's figure for the day. */
    const sum = (k) => [...people.values()].reduce((a, p) => a + p[k].reduce((x, m) => x + m, 0), 0) / 60;
    const confirmedH = r1(sum('minutes')), onlineH = r1(sum('minutes') + sum('live_minutes'));
    const tripH = r1(hourUse.reduce((a, u) => a + u.trip_min, 0) / 60);
    res.json({
      day, fleet, platform: 'uber',
      timeline_to: toMs ? new Date(toMs).toISOString() : null,
      recorded_to: recTo ? new Date(recTo).toISOString() : null,
      confirmed_to: confirmedTo,
      built_at: built?.at || null, built_from: built?.from || null,
      live_from: liveRead ? new Date(liveFrom).toISOString() : null,
      live_to: liveRead ? new Date(liveTo).toISOString() : null,
      hours, drivers: list,
      /* Nothing measured is no figure, never a zero. */
      totals: measured ? {
        drivers: list.filter((p) => p.total_min > 0).length,
        online_h: onlineH,
        confirmed_h: confirmedTo ? confirmedH : null,
        provisional_h: r1(onlineH - confirmedH),
        trips: confirmedTo ? hourUse.reduce((a, u) => a + u.trips, 0) : null,
        on_trip_h: confirmedTo ? tripH : null,
        utilization_pct: confirmedTo && confirmedH > 0 ? Math.round((tripH / confirmedH) * 100) : null,
        peak_hour: hours.reduce((b, x) => (x.drivers != null && (b == null || x.drivers > b.drivers) ? x : b), null)?.hour ?? null,
        peak_drivers: Math.max(0, ...hours.map((x) => x.drivers || 0)),
      } : { drivers: null, online_h: null, confirmed_h: null, provisional_h: null, trips: null, on_trip_h: null,
        utilization_pct: null, peak_hour: null, peak_drivers: null },
      absent_why: before
        ? 'Uber’s timeline is held from 28 July 2026; the days before it were never collected and Uber no longer answers for them'
        : anyone ? null
          : !measured
            ? (!builtForDay && toMs != null && toMs > d0 ? NOT_BUILT
              : 'the timeline has not run since this day began, and the live feed has not reached it either')
            : !builtForDay && toMs != null && toMs > d0
              ? `${NOT_BUILT}; the live status feed${liveRead ? ', read in its place,' : ''} recorded nobody online`
              : hours.every((x) => x.state === 'future' || x.state === 'recorded')
                ? 'no Uber account was recorded online on this day'
                : 'no Uber account was recorded online in the hours measured so far',
      basis: BASIS,
      sources: {
        timeline: 'Uber chronicle GetTimelineInfo, every 3 hours, stored per hour in driver_online_hour',
        live: 'Uber driver status, polled every 2 minutes since 14 Sep 2026; used only for hours the timeline has not reached, and not stored',
      },
    });
  }));

  app.get('/api/online/hours/range', wrap(async (req, res) => {
    const [from, to] = winDays(req);
    const fleet = ['ecosine', 'egari'].includes(req.query.fleet) ? req.query.fleet : null;
    const [cells, toMs, built] = await Promise.all([
      q(`SELECT day, hour, count(DISTINCT driver_ext_id)::int AS drivers,
                round(sum(online_min)::numeric / 60, 1)::float8 AS online_h, sum(online_min)::float8 AS mins
           FROM driver_online_hour
          WHERE day BETWEEN $1::date AND $2::date AND platform = 'uber'
            AND ($3::text IS NULL OR fleet_id = $3)
          GROUP BY 1, 2 ORDER BY 1, 2`, [from, to, fleet]),
      timelineTo(fleet),
      builtState(),
    ]);
    /* Complete only up to the timeline run the store was built from, and only
       on days it has been built back to (see builtState). */
    const recTo = built ? await timelineTo(fleet, built.at) : null;
    const iso = (d) => (d instanceof Date ? d.toISOString().slice(0, 10) : String(d).slice(0, 10));
    const byDay = new Map();
    for (const c of cells) {
      const k = iso(c.day);
      if (!byDay.has(k)) byDay.set(k, { day: k, drivers: Array(24).fill(0), online_h: Array(24).fill(0), mins: 0 });
      const d = byDay.get(k);
      d.drivers[c.hour] = c.drivers; d.online_h[c.hour] = c.online_h; d.mins += c.mins;
    }
    /* Every day in the window gets a row, so a day nothing was recorded on is
       a visible gap with its reason rather than a row that is not there. */
    const days = [];
    for (let t = Date.parse(`${from}T00:00:00Z`); t <= Date.parse(`${to}T00:00:00Z`); t += 864e5) {
      const k = new Date(t).toISOString().slice(0, 10);
      const row = byDay.get(k);
      const builtDay = Boolean(built && built.from && k >= built.from);
      const complete = builtDay && recTo != null && dayStartMs(k) + 864e5 <= recTo;
      /* From the minutes, as the day's own answer is: 24 rounded hours added
         up were up to 1.2 h away from it. */
      days.push(row ? { day: k, drivers: row.drivers, online_h: row.online_h, total_h: r1(row.mins / 60),
        peak: Math.max(...row.drivers), complete }
        : { day: k, drivers: null, online_h: null, total_h: null, peak: null, complete,
          absent_why: k < TIMELINE_FROM ? 'before Uber’s timeline was first collected (28 Jul 2026)'
            : !builtDay ? 'the hour-by-hour record has not been built back to this day yet (all of history is built every night)'
              : !complete ? (toMs != null && dayStartMs(k) + 864e5 <= toMs
                ? 'the timeline has reached this day but the hour-by-hour record has not been rebuilt from it yet'
                : 'the timeline has not yet reached this day')
                : 'no Uber account was recorded online' });
    }
    const held = days.filter((d) => d.drivers && d.complete);
    const avg = Array.from({ length: 24 }, (_, h) => (held.length
      ? r1(held.reduce((a, d) => a + d.drivers[h], 0) / held.length) : null));
    res.json({ from, to, fleet, platform: 'uber', days, avg_drivers_by_hour: avg, days_averaged: held.length,
      timeline_to: toMs ? new Date(toMs).toISOString() : null, recorded_to: recTo ? new Date(recTo).toISOString() : null,
      built_at: built?.at || null, built_from: built?.from || null, basis: BASIS });
  }));
}
