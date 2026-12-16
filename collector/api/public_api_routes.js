/* PUBLIC DRIVER API, v1 — what another site may read about our drivers.
   ─────────────────────────────────────────────────────────────────────────
   The operator, 2026-12-16: "create an api so that from this website another
   site can pull data on drivers … the photos, the amount earned for last
   month, their ranking within the fleet (each separate), and their ranking
   within the entire fleet … and current day's ranking live … name, photos,
   entire amount earned so far in the system, and we should be able to add
   more data when we want to. The api will be public." Consent: given when the
   driver joined the company. Callers: the other site's browsers AND its server.

     GET /api/public/v1/drivers               everyone, ranked
     GET /api/public/v1/drivers/:id           one driver
     GET /api/public/v1/drivers/:id/photo     his photograph (bytes)
     GET /api/public-api/hidden               admin: who is hidden
     POST /api/public-api/hidden              admin: hide / unhide a person

   WHAT IS PUBLISHED IS A LIST, NOT A ROW. Every field a caller sees comes from
   FIELDS below — one entry each. Nothing internal is spread into the answer,
   so a column added to driver_day, a phone number on a profile or an Emirates
   ID can never leak by being "on the row". Adding a field later is one entry
   here, one line in the manifest notes and one check in
   test/public_api.test.mjs. The id is opaque (publicId): no platform account
   id, no Uber UUID, no plate, phone or document number is ever in an answer.

   WHERE THE NUMBERS COME FROM. driver_day — the per-person, per-Dubai-day row
   the rollup writes at :15 and :45 (src/rollup.js refreshDriverDays) — holds
   the money the dashboard already resolved for that day (Uber's weekly
   statement net spread over its days where we hold one, trip fares where we
   do not; money_source says which) and the completed bookings. The leaderboard
   and the driver pages read the same rows, so this API cannot disagree with
   the dashboard about what a driver earned.

   TODAY IS RANKED BY COMPLETED TRIPS, NOT MONEY (operator's choice of the
   recommended default, 2026-12-16). Uber's trip rows arrive every 30 minutes
   but its fare for a trip arrives hours after the trip ends (COVERAGE "UBER
   PUBLISHES A RIDE'S FARE HOURS LATER"), and its net only weekly. Ranking
   today on money would rank drivers by how early their fares happened to be
   priced. Completed trips are complete within the half hour; money so far
   today is still published beside them, marked as fares priced so far.

   TODAY'S MONEY IS driver_day.fares, NOT driver_day.money — measured on
   production 2026-12-16 before this shipped. driver_day.money for today is the
   current week's Uber statement spread evenly over its seven days
   (money_period_days = 7): 34 people "earned" today with no trip, and rows
   already stood for 17–20 December, AED 4,249.29 a day, with nothing driven.
   A seventh of a week is not today, and a day that has not happened is not
   earned: today reads the fares actually priced, and every sum stops at today.

   WHO IS LISTED: every person with at least one completed booking in the last
   60 Dubai days, other than people whose only bookings in that time were on
   the hotel channel (the salaried hotel staff — operator's default), and other
   than anyone switched off in public_driver_hidden.

   A FIGURE THAT CANNOT BE MEASURED IS ABSENT WITH ITS REASON — never 0. A
   driver who did not drive last month has last_month.aed = null and says so;
   he is not ranked last with AED 0. */
import { createHash } from 'node:crypto';
import { adminGate, isAdmin } from './admin_gate.js';

/* The routes below spell this out literally, because test/access_manifest and
   test/endpoint_coverage find routes by the literal path string handed to Express. */
export const PUBLIC_PREFIX = '/api/public/v1';
export const ACTIVE_DAYS = 60;
const TTL_MS = 60_000;
const FLEET_NAME = { ecosine: 'Ecosine', egari: 'Egari' };
const PHOTO_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);

export const BASIS = {
  statement: "Uber's weekly statement net, after Uber's fee",
  fares: 'trip fares as booked',
  mixed: "Uber's statement net where we hold one, trip fares for the rest",
};
const TODAY_BASIS = "gross trip fares priced so far today, before Uber's fee";
const FARE_LAG = 'Uber prices a trip some hours after it ends, so money for today keeps rising after the trips are done.';

/** Stable, opaque, and derived from the person — never an account id. It changes
    only if the identity register merges this person with another. */
export function publicId(personKey) {
  return `d_${createHash('sha256').update(`fleet-public-v1:${personKey}`).digest('hex').slice(0, 16)}`;
}

const titleCase = (s) => String(s || '').toLowerCase().replace(/\s+/g, ' ').trim()
  .replace(/(^|[\s'-])\p{L}/gu, (m) => m.toUpperCase());
/** A cased spelling where one exists ("Nizam Wazir Zada" over "NIZAM WAZIR ZADA"). */
export function displayName(cased, any, personKey) {
  if (cased && /\p{Lu}/u.test(cased)) return String(cased).replace(/\s+/g, ' ').trim();
  return titleCase(cased || any || personKey);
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
     WHERE dd.day >= w.active_from AND dd.completed > 0
       AND coalesce(dd.person_key, '') <> ''
       AND NOT EXISTS (SELECT 1 FROM public_driver_hidden h WHERE h.person_key = dd.person_key)
     GROUP BY dd.person_key
    HAVING bool_or(NOT (coalesce(dd.platforms, '{}'::text[]) <@ ARRAY['hotel', 'fms']::text[]))),
  agg AS (
    SELECT dd.person_key,
           sum(dd.money) FILTER (WHERE dd.day BETWEEN w.lm_from AND w.lm_to) AS lm_money,
           coalesce(sum(dd.completed) FILTER (WHERE dd.day BETWEEN w.lm_from AND w.lm_to), 0)::int AS lm_completed,
           CASE WHEN count(DISTINCT dd.money_source) FILTER (WHERE dd.day BETWEEN w.lm_from AND w.lm_to AND dd.money_source <> 'none') > 1
                THEN 'mixed'
                ELSE max(dd.money_source) FILTER (WHERE dd.day BETWEEN w.lm_from AND w.lm_to AND dd.money_source <> 'none') END AS lm_source,
           sum(dd.money) AS all_money,
           min(dd.day) FILTER (WHERE dd.money IS NOT NULL) AS all_since,
           CASE WHEN count(DISTINCT dd.money_source) FILTER (WHERE dd.money_source <> 'none') > 1 THEN 'mixed'
                ELSE max(dd.money_source) FILTER (WHERE dd.money_source <> 'none') END AS all_source,
           sum(dd.fares) FILTER (WHERE dd.day = w.today) AS today_money,
           coalesce(sum(dd.completed) FILTER (WHERE dd.day = w.today), 0)::int AS today_completed
      FROM driver_day dd JOIN pop USING (person_key) CROSS JOIN w
     WHERE dd.day <= w.today
     GROUP BY dd.person_key),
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
  SELECT pop.person_key, pop.fleet_id, agg.lm_money, agg.lm_completed, agg.lm_source, agg.all_money,
         agg.all_since::text AS all_since, agg.all_source, agg.today_money, agg.today_completed,
         nm.name_cased, nm.name_any, pic.platform AS photo_platform, pic.driver_ext_id AS photo_ext_id
    FROM pop JOIN agg USING (person_key)
    LEFT JOIN nm USING (person_key)
    LEFT JOIN LATERAL (
      SELECT dp.platform, dp.driver_ext_id FROM driver_photo dp
       WHERE dp.driver_ext_id = ANY(nm.ext_ids)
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
    person_key: r.person_key,
    fleet_id: r.fleet_id,
    name: displayName(r.name_cased, r.name_any, r.person_key),
    photo: r.photo_ext_id ? { platform: r.photo_platform, ext: r.photo_ext_id } : null,
    lm_money: n2(r.lm_money), lm_completed: r.lm_completed, lm_source: r.lm_source,
    all_money: n2(r.all_money), all_since: r.all_since, all_source: r.all_source,
    today_money: n2(r.today_money), today_completed: r.today_completed,
  }));
  const lm = rankRows(rows, (r) => (r.lm_money > 0 ? [r.lm_money] : null));
  const all = rankRows(rows, (r) => (r.all_money > 0 ? [r.all_money] : null));
  const today = rankRows(rows, (r) => (r.today_completed > 0 ? [r.today_completed, r.today_money || 0] : null));
  for (const r of rows) r.rank = { last_month: lm.ranks.get(r.id), all_time: all.ranks.get(r.id), today: today.ranks.get(r.id) };
  const label = monthLabel(win.lm_from);
  const windows = {
    today: {
      date: win.today,
      updated_at: win.updated_at ? new Date(win.updated_at).toISOString() : null,
      refresh: 'every 30 minutes',
      ranked_by: 'completed trips today, then money so far today',
      money_basis: TODAY_BASIS,
      note: FARE_LAG,
    },
    last_month: { from: win.lm_from, to: win.lm_to, label, ranked_by: 'money earned in the month' },
    all_time: { from: win.held_from, ranked_by: 'money earned since our records begin' },
  };
  const ranked = { last_month: lm.counts, all_time: all.counts, today: today.counts };
  return { rows, byId: new Map(rows.map((r) => [r.id, r])), windows, ranked, label, generated_at: new Date().toISOString() };
}

/* ── the published fields: ONE place ─────────────────────────────────── */
const money = (aed, basis, why, extra = {}) => (aed == null
  ? { aed: null, ...extra, absent_reason: why }
  : { aed, basis, ...extra });
const ranked = (rk, why) => (rk.overall == null ? { fleet: null, overall: null, absent_reason: why } : { ...rk });

export const FIELDS = [
  ['id', (r) => r.id],
  ['name', (r) => r.name],
  ['fleet', (r) => (r.fleet_id ? { id: r.fleet_id, name: fleetName(r.fleet_id) } : null)],
  ['photo_url', (r, c) => (r.photo ? `${c.base}${PUBLIC_PREFIX}/drivers/${r.id}/photo` : null)],
  ['photo_absent_reason', (r) => (r.photo ? undefined : 'no photograph on file for this driver')],
  ['earned', (r, c) => ({
    currency: 'AED',
    last_month: money(r.lm_money, BASIS[r.lm_source] || BASIS.fares,
      r.lm_completed ? `trips in ${c.label} but no money on file for them yet` : `no trip in ${c.label}`),
    all_time: money(r.all_money, BASIS[r.all_source] || BASIS.fares, 'no money on file for this driver yet',
      { since: r.all_since }),
    today: money(r.today_money, TODAY_BASIS,
      r.today_completed ? 'his trips today are not priced yet — Uber prices a trip some hours after it ends'
        : 'no completed trip yet today',
      { completed_trips: r.today_completed }),
  })],
  ['rank', (r, c) => ({
    last_month: ranked(r.rank.last_month, `no money in ${c.label}, so not ranked`),
    all_time: ranked(r.rank.all_time, 'no money on file, so not ranked'),
    today: ranked(r.rank.today, 'no completed trip yet today, so not ranked'),
  })],
];

export function publish(r, ctx) {
  const o = {};
  for (const [k, get] of FIELDS) { const v = get(r, ctx); if (v !== undefined) o[k] = v; }
  return o;
}

const baseUrl = (req, env) => {
  if (env.PUBLIC_API_BASE_URL) return String(env.PUBLIC_API_BASE_URL).replace(/\/+$/, '');
  const proto = String(req.get('x-forwarded-proto') || req.protocol || 'https').split(',')[0].trim();
  return `${proto}://${req.get('host')}`;
};
const byRank = (a, b) => (a.rank.last_month.overall ?? Infinity) - (b.rank.last_month.overall ?? Infinity)
  || a.name.localeCompare(b.name);

export function publicApiRoutes(app, { q, wrap, requireAdmin = null, env = process.env }) {
  let memo = null;
  const board = () => {
    if (memo && Date.now() - memo.at < TTL_MS) return memo.p;
    const p = buildBoard(q).catch((e) => { memo = null; throw e; });
    memo = { at: Date.now(), p };
    return p;
  };
  const invalidate = () => { memo = null; };

  /* Browsers on the other site read these with fetch(), so CORS — on this
     prefix only. A plain GET needs no preflight; OPTIONS is answered for any
     caller that sends one. Public data and no cookies, so '*' is safe; set
     PUBLIC_API_ORIGINS to a comma list to narrow it to named sites. */
  const origins = String(env.PUBLIC_API_ORIGINS || '*').split(',').map((s) => s.trim()).filter(Boolean);
  app.use(PUBLIC_PREFIX, (req, res, next) => {
    const o = req.get('origin');
    if (origins.includes('*')) res.set('Access-Control-Allow-Origin', '*');
    else if (o && origins.includes(o)) { res.set('Access-Control-Allow-Origin', o); res.vary('Origin'); }
    res.set('Access-Control-Allow-Methods', 'GET, OPTIONS');
    res.set('Access-Control-Max-Age', '86400');
    res.set('Cross-Origin-Resource-Policy', 'cross-origin');
    if (req.method === 'OPTIONS') return res.status(204).end();
    if (req.method !== 'GET' && req.method !== 'HEAD') return res.status(405).json({ error: 'read only', detail: 'This API answers GET only.' });
    return next();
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
    if (!r) return res.status(404).json({ error: 'no driver with this id', detail: 'The id is not one this API lists today: it may be wrong, the driver may not have driven in the last 60 days, or he may be hidden.' });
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

  /* ── the hide switch (admin) ───────────────────────────────────────── */
  const gate = requireAdmin || adminGate({ env, warn: () => {} });
  app.get('/api/public-api/hidden', wrap(async (req, res) => {
    if (!isAdmin(req, env)) return res.status(403).json({ error: 'admin', detail: 'Only an administrator can see who is hidden.' });
    const rows = await q('SELECT person_key, hidden_at, note FROM public_driver_hidden ORDER BY hidden_at DESC');
    return res.json({ hidden: rows.map((r) => ({ id: publicId(r.person_key), person_key: r.person_key, hidden_at: r.hidden_at, note: r.note })) });
  }));
  app.post('/api/public-api/hidden', gate, wrap(async (req, res) => {
    const { id = null, person_key: pk = null, hidden, note = null } = req.body || {};
    if (typeof hidden !== 'boolean') return res.status(400).json({ error: 'hidden must be true or false' });
    let key = pk ? String(pk) : null;
    if (!key && id) {
      key = (await board()).byId.get(String(id))?.person_key
        || (await q('SELECT person_key FROM public_driver_hidden')).map((r) => r.person_key).find((k) => publicId(k) === String(id))
        || null;
    }
    if (!key) return res.status(404).json({ error: 'no such driver', detail: 'Give the public id from /api/public/v1/drivers, or a person_key.' });
    if (hidden) {
      await q(`INSERT INTO public_driver_hidden (person_key, note) VALUES ($1, $2)
               ON CONFLICT (person_key) DO UPDATE SET note = EXCLUDED.note`, [key, note]);
    } else {
      await q('DELETE FROM public_driver_hidden WHERE person_key = $1', [key]);
    }
    invalidate();
    return res.json({ ok: true, id: publicId(key), hidden });
  }));
}
