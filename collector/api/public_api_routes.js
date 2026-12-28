/* PUBLIC DRIVER API, v1 — what another site may read about our drivers.
   ─────────────────────────────────────────────────────────────────────────
   The operator, 2026-12-16: "create an api so that from this website another
   site can pull data on drivers … the photos, the amount earned for last
   month, their ranking within the fleet (each separate), and their ranking
   within the entire fleet … and current day's ranking live … name, photos,
   entire amount earned so far in the system, and we should be able to add
   more data when we want to. The api will be public." Consent: given when the
   driver joined the company. Callers: the other site's browsers AND its server.
   No per-driver hide switch ("don't bother about hide switch", same day).

     GET /api/public/v1/drivers               everyone, ranked
     GET /api/public/v1/drivers/:id           one driver
     GET /api/public/v1/drivers/:id/photo     his photograph (bytes)

   WHAT IS PUBLISHED IS A LIST, NOT A ROW. Every field a caller sees comes from
   FIELDS below — one entry each. Nothing internal is spread into the answer,
   so a column added to driver_day, a phone number on a profile or an Emirates
   ID can never leak by being "on the row". Adding a field later is one entry
   here, one line in the manifest notes and one check in
   test/public_api.test.mjs. The id is opaque (publicId): no platform account
   id, no Uber UUID, no plate, phone or document number is ever in an answer —
   and a person whose trips carry no name is published with name null, never
   with the key he is filed under (an account id, for exactly those people:
   found by the independent review, 2026-12-16).

   WHERE THE NUMBERS COME FROM. driver_day — the per-person, per-Dubai-day row
   the rollup writes at :15 and :45 (src/rollup.js refreshDriverDays) — holds
   the money the dashboard already resolved for that day (Uber's weekly
   statement net spread over its days where we hold one, trip fares where we
   do not; money_source says which) and the completed bookings. The leaderboard
   and the driver pages read the same rows, so this API cannot disagree with
   the dashboard about what a driver earned.

   THE RUNNING WEEK, MEASURED ON PRODUCTION 2026-12-16 BEFORE THIS SHIPPED.
   Uber is asked for the current week Monday-to-today (COVERAGE "The running
   week"), and that week-to-date net is spread evenly over all seven days of
   the week (money_period_days = 7) — so rows stood for 17–20 December holding
   money, and 34 people had money "today" without a trip. Two consequences:
     · a TOTAL counts those rows: the money is earned, only filed on days
       still ahead. Cutting all-time at today dropped up to 6/7 of every
       driver's week-to-date net (found by the independent review);
     · a DAY never reads money: a seventh of a week is not today's money.
       Today's money is driver_day.fares, the fares actually priced so far.
   SINCE CAL-M1 (2026-12-17) that spread is gone: the running week's REST
   figure is only what is unpaid since the driver's last daily payout, so
   driver_day values those days from their own trips (fare less Uber's fee)
   and no row stands ahead of today. All-time still sums every row, which
   is now the week to date itself.

   TODAY IS RANKED BY COMPLETED TRIPS ALONE (operator's choice of the
   recommended default, 2026-12-16). Uber's trip rows arrive every 30 minutes
   but its fare for a trip arrives hours after the trip ends (COVERAGE "UBER
   PUBLISHES A RIDE'S FARE HOURS LATER"). Money as a tie-break would rank two
   drivers with the same trips by whose fares happened to be priced first, and
   count an unpriced fare as zero; equal counts share a place instead.

   WHO IS LISTED: every person with at least one completed booking in the last
   60 Dubai days, other than people whose only bookings in that time were on
   the hotel channel (the salaried hotel staff — operator's default).

   A FIGURE THAT CANNOT BE MEASURED IS ABSENT WITH ITS REASON — never 0. A
   driver who did not drive last month has last_month.aed = null and says so;
   a month with days driven but no money on file yet says how many; a measured
   AED 0 is published as 0 and its rank reason says that, not "no money". */
import { createHash } from 'node:crypto';
import { moneyGrainSql } from './money_grain_sql.js';

/* The routes below spell this out literally, because test/access_manifest and
   test/endpoint_coverage find routes by the literal path string handed to Express. */
export const PUBLIC_PREFIX = '/api/public/v1';
export const ACTIVE_DAYS = 60;
const TTL_MS = 60_000;
const FLEET_NAME = { ecosine: 'Ecosine', egari: 'Egari' };
const PHOTO_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);

export const BASIS = {
  statement: "Uber's weekly statement net, after Uber's fee",
  /* An Uber day with no filed statement is its trips' fares LESS Uber's own
     fee on each, from Uber's payments report (FIX-STATUS UNS, 2026-12-18). */
  fares: "trip fares as booked; an Uber trip's less Uber's fee on it (Uber's payments report)",
  mixed: "Uber's statement net where we hold one, trip fares for the rest (an Uber trip's less Uber's fee)",
};
const TODAY_BASIS = "gross trip fares priced so far today, before Uber's fee";
const FARE_LAG = 'Uber prices a trip some hours after it ends, so money for today keeps rising after the trips are done.';

/** Stable, opaque, and derived from the person — never an account id. It changes
    only if the person's key changes (a platform name change or a register merge). */
export function publicId(personKey) {
  return `d_${createHash('sha256').update(`fleet-public-v1:${personKey}`).digest('hex').slice(0, 16)}`;
}

const titleCase = (s) => String(s).toLowerCase().replace(/\s+/g, ' ').trim()
  .replace(/(^|[\s'-])\p{L}/gu, (m) => m.toUpperCase());
/** A cased spelling where one exists ("Nizam Wazir Zada" over "NIZAM WAZIR ZADA");
    null when no trip of his carries a name — NEVER the key he is filed under. */
export function displayName(cased, any) {
  if (cased && /\p{Lu}/u.test(cased)) return String(cased).replace(/\s+/g, ' ').trim();
  const s = cased || any;
  return s ? titleCase(s) : null;
}
const n2 = (v) => (v == null ? null : Math.round(Number(v) * 100) / 100);
const monthLabel = (iso) => new Date(`${iso}T00:00:00Z`).toLocaleString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const fleetName = (id) => FLEET_NAME[id] || (id ? id[0].toUpperCase() + id.slice(1) : null);

/** Competition ranking (1, 2, 2, 4) of the rows that have a value, overall and
    within each fleet. `key` returns a tuple, larger first; null = not ranked. */
export function rankRows(rows, key) {
  const out = new Map(rows.map((r) => [r.id, { fleet: null, overall: null }]));
  const cmp = (a, b) => { for (let i = 0; i < a.k.length; i += 1) if (a.k[i] !== b.k[i]) return b.k[i] - a.k[i]; return 0; };
  const assign = (list, slot) => {
    const s = list.map((r) => ({ r, k: key(r) })).filter((x) => x.k).sort(cmp);
    s.forEach((x, i) => { x.rank = i > 0 && cmp(s[i - 1], x) === 0 ? s[i - 1].rank : i + 1; out.get(x.r.id)[slot] = x.rank; });
    return s.length;
  };
  const counts = { overall: assign(rows, 'overall') };
  for (const f of [...new Set(rows.map((r) => r.fleet_id).filter(Boolean))].sort()) {
    counts[f] = assign(rows.filter((r) => r.fleet_id === f), 'fleet');
  }
  return { ranks: out, counts };
}

const BOARD_SQL = `
  WITH w AS (
    SELECT t AS today,
           (date_trunc('month', t) - interval '1 month')::date AS lm_from,
           (date_trunc('month', t) - interval '1 day')::date AS lm_to,
           (t - ($1::int - 1)) AS active_from
      FROM (SELECT (now() AT TIME ZONE 'Asia/Dubai')::date AS t) x),
  pop AS (
    SELECT dd.person_key,
           (array_agg(dd.fleet_id ORDER BY dd.day DESC) FILTER (WHERE dd.fleet_id IS NOT NULL))[1] AS fleet_id
      FROM driver_day dd, w
     WHERE dd.day >= w.active_from AND dd.day <= w.today AND dd.completed > 0
       AND coalesce(dd.person_key, '') <> ''
     GROUP BY dd.person_key
    HAVING bool_or(NOT (coalesce(dd.platforms, '{}'::text[]) <@ ARRAY['hotel', 'fms']::text[]))),
  agg AS (
    SELECT dd.person_key,
           sum(dd.money) FILTER (WHERE dd.day BETWEEN w.lm_from AND w.lm_to) AS lm_money,
           /* Read from the days that carry money (api/money_grain_sql.js, CAL-M6). */
           ${moneyGrainSql('dd', 'dd.day BETWEEN w.lm_from AND w.lm_to').source} AS lm_source,
           -- every row (see the header: the running week to date is on its own days since CAL-M1)
           sum(dd.money) AS all_money,
           min(dd.day) FILTER (WHERE dd.money IS NOT NULL) AS all_since,
           ${moneyGrainSql('dd').source} AS all_source,
           sum(dd.fares) FILTER (WHERE dd.day = w.today) AS today_money,
           coalesce(sum(dd.completed) FILTER (WHERE dd.day = w.today), 0)::int AS today_completed,
           array_agg(DISTINCT dd.driver_ext_id) AS ext_ids
      FROM driver_day dd JOIN pop USING (person_key) CROSS JOIN w
     GROUP BY dd.person_key),
  /* DAYS, not account-days. driver_day has a row per ACCOUNT per day, so a
     driver on Uber and Bolt the same day is two rows. Counted per row, the
     first production answer (2026-12-16) told one driver "90 of the 755 days he
     drove" — more days than had passed since his first trip. A day is one day,
     and it has no money only when none of his accounts has any for it. */
  pday AS (
    SELECT dd.person_key, dd.day, sum(dd.completed) AS c, sum(dd.money) AS m
      FROM driver_day dd JOIN pop USING (person_key)
     GROUP BY dd.person_key, dd.day),
  dcount AS (
    SELECT pday.person_key,
           count(*) FILTER (WHERE pday.day BETWEEN w.lm_from AND w.lm_to AND pday.c > 0)::int AS lm_days,
           count(*) FILTER (WHERE pday.day BETWEEN w.lm_from AND w.lm_to AND pday.c > 0 AND pday.m IS NULL)::int AS lm_days_nomoney,
           count(*) FILTER (WHERE pday.c > 0)::int AS all_days,
           count(*) FILTER (WHERE pday.c > 0 AND pday.m IS NULL AND pday.day < w.today)::int AS all_days_nomoney
      FROM pday CROSS JOIN w
     GROUP BY pday.person_key),
  nm AS (
    SELECT t.person_key,
           mode() WITHIN GROUP (ORDER BY n.driver_name) FILTER (WHERE n.driver_name ~ '[a-z]') AS name_cased,
           mode() WITHIN GROUP (ORDER BY n.driver_name) AS name_any,
           array_agg(DISTINCT n.driver_ext_id) FILTER (WHERE n.driver_ext_id IS NOT NULL) AS ext_ids
      FROM trip_norm n JOIN trip t ON t.platform = n.platform AND t.external_id = n.external_id
     CROSS JOIN w
     WHERE n.requested_at >= (w.active_from::timestamp AT TIME ZONE 'Asia/Dubai')
       AND n.outcome IS NOT NULL AND n.driver_name IS NOT NULL
       AND t.person_key IN (SELECT person_key FROM pop)
     GROUP BY t.person_key)
  SELECT pop.person_key, pop.fleet_id, agg.lm_money, dc.lm_days, dc.lm_days_nomoney, agg.lm_source,
         agg.all_money, dc.all_days, dc.all_days_nomoney, agg.all_since::text AS all_since, agg.all_source,
         agg.today_money, agg.today_completed,
         nm.name_cased, nm.name_any, pic.platform AS photo_platform, pic.driver_ext_id AS photo_ext_id
    FROM pop JOIN agg USING (person_key)
    JOIN dcount dc USING (person_key)
    LEFT JOIN nm USING (person_key)
    LEFT JOIN LATERAL (
      -- any account of his, all time, not only the named trips of the last 60 days
      SELECT dp.platform, dp.driver_ext_id FROM driver_photo dp
       WHERE dp.driver_ext_id = ANY(agg.ext_ids || coalesce(nm.ext_ids, '{}'::text[]))
       ORDER BY dp.fetched_at DESC NULLS LAST LIMIT 1) pic ON true`;

const WINDOW_SQL = `
  SELECT t::text AS today,
         (date_trunc('month', t) - interval '1 month')::date::text AS lm_from,
         (date_trunc('month', t) - interval '1 day')::date::text AS lm_to,
         (SELECT min(day)::text FROM driver_day WHERE money IS NOT NULL) AS held_from,
         (SELECT max(computed_at) FROM driver_day WHERE day >= t - 1) AS updated_at
    FROM (SELECT (now() AT TIME ZONE 'Asia/Dubai')::date AS t) x`;

/** Everything the three public GETs answer from, computed once a minute at most. */
export async function buildBoard(q) {
  const [raw, [win]] = await Promise.all([q(BOARD_SQL, [ACTIVE_DAYS]), q(WINDOW_SQL)]);
  const rows = raw.map((r) => ({
    id: publicId(r.person_key),
    fleet_id: r.fleet_id,
    name: displayName(r.name_cased, r.name_any),
    photo: r.photo_ext_id ? { platform: r.photo_platform, ext: r.photo_ext_id } : null,
    lm_money: n2(r.lm_money), lm_days: r.lm_days, lm_days_nomoney: r.lm_days_nomoney, lm_source: r.lm_source,
    all_money: n2(r.all_money), all_days: r.all_days, all_days_nomoney: r.all_days_nomoney,
    all_since: r.all_since, all_source: r.all_source,
    today_money: n2(r.today_money), today_completed: r.today_completed,
  }));
  const lm = rankRows(rows, (r) => (r.lm_money > 0 ? [r.lm_money] : null));
  const all = rankRows(rows, (r) => (r.all_money > 0 ? [r.all_money] : null));
  const today = rankRows(rows, (r) => (r.today_completed > 0 ? [r.today_completed] : null));
  for (const r of rows) r.rank = { last_month: lm.ranks.get(r.id), all_time: all.ranks.get(r.id), today: today.ranks.get(r.id) };
  const label = monthLabel(win.lm_from);
  const windows = {
    today: {
      date: win.today,
      updated_at: win.updated_at ? new Date(win.updated_at).toISOString() : null,
      refresh: 'every 30 minutes',
      ranked_by: 'completed trips today; equal counts share a place',
      money_basis: TODAY_BASIS,
      note: FARE_LAG,
    },
    last_month: { from: win.lm_from, to: win.lm_to, label, ranked_by: 'money earned in the month' },
    all_time: { from: win.held_from, ranked_by: 'money earned since our records begin, the running week to date included' },
    fleet: "a driver's fleet is the fleet of his latest trip; his fleet ranks compare him with that fleet's drivers",
  };
  const ranked = { last_month: lm.counts, all_time: all.counts, today: today.counts };
  return { rows, byId: new Map(rows.map((r) => [r.id, r])), windows, ranked, label, generated_at: new Date().toISOString() };
}

/* ── the published fields: ONE place ─────────────────────────────────── */
const aed = (v) => `AED ${Number(v).toLocaleString('en-GB', { maximumFractionDigits: 2 })}`;
const money = (v, basis, why, extra = {}) => (v == null
  ? { aed: null, ...extra, absent_reason: why }
  : { aed: v, basis, ...extra });
/** A total with days driven but no money on file says how short it is. */
const partial = (where, nomoney, days) => (v) => (nomoney > 0 && v.aed != null
  ? { ...v, partial_reason: `${nomoney} of the ${days} days he drove${where} have no money on file yet, so this is short by those days` }
  : v);
/** A rank, or its true reason: no figure at all, or a measured figure that is not positive. */
const ranked = (rk, v, none, notPositive) => {
  if (rk.overall == null) return { fleet: null, overall: null, absent_reason: v == null ? none : notPositive(v) };
  return rk.fleet == null ? { ...rk, fleet_absent_reason: 'no fleet on file for him' } : { ...rk };
};

export const FIELDS = [
  ['id', (r) => r.id],
  ['name', (r) => r.name],
  ['name_absent_reason', (r) => (r.name ? undefined : 'no name on file for this driver')],
  ['fleet', (r) => (r.fleet_id ? { id: r.fleet_id, name: fleetName(r.fleet_id) } : null)],
  ['photo_url', (r, c) => (r.photo ? `${c.base}${PUBLIC_PREFIX}/drivers/${r.id}/photo` : null)],
  ['photo_absent_reason', (r) => (r.photo ? undefined : 'no photograph on file for this driver')],
  ['earned', (r, c) => ({
    currency: 'AED',
    last_month: partial(` in ${c.label}`, r.lm_days_nomoney, r.lm_days)(money(r.lm_money, BASIS[r.lm_source] || BASIS.fares,
      r.lm_days ? `trips in ${c.label} but no money on file for them yet` : `no trip in ${c.label}`)),
    all_time: partial('', r.all_days_nomoney, r.all_days)(money(r.all_money, BASIS[r.all_source] || BASIS.fares,
      'no money on file for this driver yet', { since: r.all_since })),
    today: money(r.today_money, TODAY_BASIS,
      r.today_completed ? 'his trips today are not priced yet — Uber prices a trip some hours after it ends'
        : 'no completed trip yet today',
      { completed_trips: r.today_completed }),
  })],
  ['rank', (r, c) => ({
    last_month: ranked(r.rank.last_month, r.lm_money, `no money in ${c.label}, so not ranked`,
      (v) => `earned ${aed(v)} in ${c.label}; only positive earnings are ranked`),
    all_time: ranked(r.rank.all_time, r.all_money, 'no money on file, so not ranked',
      (v) => `earned ${aed(v)} in all; only positive earnings are ranked`),
    today: ranked(r.rank.today, null, 'no completed trip yet today, so not ranked', () => ''),
  })],
];

export function publish(r, ctx) {
  const o = {};
  for (const [k, get] of FIELDS) { const v = get(r, ctx); if (v !== undefined) o[k] = v; }
  return o;
}

/** CORS for the public prefix. server.js mounts it ABOVE the start-up 503, the
    request budget and the access gate, so their refusals reach the other site's
    browser readable (a 429 with its Retry-After, not an opaque network error)
    and a preflight is answered even once sign-in is required. Public data and no
    cookies, so '*' is safe; PUBLIC_API_ORIGINS narrows it to named sites. */
export function publicCors(env = process.env) {
  const origins = String(env.PUBLIC_API_ORIGINS || '*').split(',').map((s) => s.trim()).filter(Boolean);
  const any = origins.includes('*');
  return (req, res, next) => {
    const o = req.get('origin');
    if (any) res.set('Access-Control-Allow-Origin', '*');
    else {
      res.vary('Origin');                       // always, so a shared cache never serves one site's answer to another
      if (o && origins.includes(o)) res.set('Access-Control-Allow-Origin', o);
    }
    res.set('Access-Control-Allow-Methods', 'GET, OPTIONS');
    res.set('Access-Control-Max-Age', '86400');
    res.set('Access-Control-Expose-Headers', 'Retry-After');
    res.set('Cross-Origin-Resource-Policy', 'cross-origin');
    if (req.method === 'OPTIONS') return res.status(204).end();
    if (req.method !== 'GET' && req.method !== 'HEAD') return res.status(405).json({ error: 'read only', detail: 'This API answers GET only.' });
    return next();
  };
}

const baseUrl = (req, env) => {
  if (env.PUBLIC_API_BASE_URL) return String(env.PUBLIC_API_BASE_URL).replace(/\/+$/, '');
  const proto = String(req.get('x-forwarded-proto') || req.protocol || 'https').split(',')[0].trim();
  return `${proto}://${req.get('host')}`;
};
const byRank = (a, b) => (a.rank.last_month.overall ?? Infinity) - (b.rank.last_month.overall ?? Infinity)
  || (a.name || '').localeCompare(b.name || '');

export function publicApiRoutes(app, { q, wrap, env = process.env }) {
  let memo = null;
  const board = () => {
    if (memo && Date.now() - memo.at < TTL_MS) return memo.p;
    const p = buildBoard(q).catch((e) => { memo = null; throw e; });
    memo = { at: Date.now(), p };
    return p;
  };

  app.use(PUBLIC_PREFIX, publicCors(env));

  /* An Owner's switch (Access, Settings): on unless somebody turned it off.
     Read here, not through the access layer, so the answer is the same for
     everybody. If the switch cannot be read nothing goes out: 503, not a guess. */
  let sw = null;
  app.use(PUBLIC_PREFIX, async (_req, res, next) => {
    try {
      if (!sw || Date.now() - sw.at > 5000) {
        const rows = await q(`SELECT value FROM access_config WHERE key = 'public_drivers'`)
          .catch((e) => { if (e?.code === '42P01') return []; throw e; }); // no settings table yet: nobody can have turned it off
        sw = { at: Date.now(), off: rows[0]?.value === 'off' };
      }
    } catch { return res.status(503).set('Retry-After', '30').json({ error: 'try again', detail: 'The list cannot be read right now.' }); }
    if (!sw.off) return next();
    res.set('Cache-Control', 'no-store');
    return res.status(404).json({ error: 'turned off', detail: 'The company has turned this list off. Ask them if you need it.' });
  });

  const meta = (b) => ({
    api: 'drivers', version: 1, generated_at: b.generated_at, currency: 'AED', windows: b.windows,
    listed: `people with at least one completed booking in the last ${ACTIVE_DAYS} days, other than hotel-only staff`,
  });

  app.get('/api/public/v1/drivers', wrap(async (req, res) => {
    const b = await board();
    const ctx = { base: baseUrl(req, env), label: b.label };
    const fleets = Object.keys(b.ranked.last_month).filter((k) => k !== 'overall').sort()
      .map((id) => ({ id, name: fleetName(id), drivers: b.rows.filter((r) => r.fleet_id === id).length }));
    res.set('Cache-Control', 'public, max-age=60');
    res.json({ ...meta(b), fleets, ranked: b.ranked, count: b.rows.length,
      drivers: [...b.rows].sort(byRank).map((r) => publish(r, ctx)) });
  }));

  app.get('/api/public/v1/drivers/:id', wrap(async (req, res) => {
    const b = await board();
    const r = b.byId.get(String(req.params.id));
    if (!r) return res.status(404).json({ error: 'no driver with this id', detail: 'The id is not one this API lists today: it may be wrong, or the driver has not driven in the last 60 days.' });
    res.set('Cache-Control', 'public, max-age=60');
    return res.json({ ...meta(b), ranked: b.ranked, driver: publish(r, { base: baseUrl(req, env), label: b.label }) });
  }));

  /* The bytes come from a host we do not run and go out under our origin, so
     the stored type is checked again here (as /api/driver/photo does) and
     nosniff is set. Addressed by the public id only. */
  app.get('/api/public/v1/drivers/:id/photo', wrap(async (req, res) => {
    const b = await board();
    const r = b.byId.get(String(req.params.id));
    if (!r?.photo) {
      res.set('x-photo', r ? 'none on file for this driver' : 'no driver with this id');
      return res.status(404).json({ error: r ? 'no photo on file for this driver' : 'no driver with this id' });
    }
    const [row] = await q('SELECT bytes, content_type, sha256 FROM driver_photo WHERE platform = $1 AND driver_ext_id = $2',
      [r.photo.platform, r.photo.ext]);
    if (!row || !PHOTO_TYPES.has(String(row.content_type || '').toLowerCase())) {
      return res.status(404).json({ error: 'no photo on file for this driver' });
    }
    const etag = `"${row.sha256 || createHash('sha256').update(row.bytes).digest('hex')}"`;
    res.set({ 'Content-Type': row.content_type, 'Cache-Control': 'public, max-age=3600', ETag: etag, 'X-Content-Type-Options': 'nosniff' });
    if (req.get('if-none-match') === etag) return res.status(304).end();
    return res.end(row.bytes);
  }));
}
