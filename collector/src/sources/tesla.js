/* TESLA — what each car last told Tesla: battery, tyres, warnings, warranty,
   Tesla's own service visits and Supercharger sessions.
   ═════════════════════════════════════════════════════════════════════════
   The operator's ruling (master plan, stage 7): "the free Tesla data goes live
   now". Measured 2026-12-25 with the business key: 79 cars, all 79 answered
   the cached read (docs/COVERAGE.md "Tesla").

   FREE AND ASLEEP, BY CONSTRUCTION. Tesla charges for its live reads, and a
   live read, a wake-up or a command reaches the car itself. The same key could
   ask for all three, and going over the allowance suspends the application,
   which the charging company shares. So there is ONE network function here,
   teslaGet. It sends GET and one POST that is itself a free read (`access`,
   which cars take a command from us), it builds its address from the table
   below, and it checks the finished address against that same table before
   anything leaves. `vehicle_data`, `wake_up` and every command are not in the
   table, so they cannot be asked for by mistake
   (test/tesla_collector.test.mjs tries).

   THE READING IS THE CAR'S, NOT OURS. `vehicle_data_cached` is what the car
   last sent to Tesla. Its own time was 3.1 hours old at the middle car and over
   a week old for 21 of 79. That time is the row's key: a car asleep since
   Tuesday gives Tuesday's reading at every pass and is stored once.

   NEVER STORED, although Tesla sends some of it: the car's name (people type
   anything there), its position, its drivers, what it is playing. A driver
   being IN the seat is kept as yes or no, with nobody's name.

   THREE PASSES, each its own cron in src/index.js:
     read    every 30 minutes  the list of cars, then each one's last reading
     alerts  every 3 hours     each car's recent alerts
     night   once, 03:19 Dubai service visits (each visit's detail once, and
                               again while it is not finished), warranties,
                               Supercharger sessions, then the range each car
                               really gets (api/tesla_range.js learnRanges)

   At most 4 requests at a time, 30 seconds each, no retry: the next pass is
   the retry. 401, 402 and 429 stop the pass at once, because each means every
   further request would get the same answer and count against us. Any other
   failure costs that one car, and the rest still land. Requests are counted a
   day in tesla_call_day.

   WITH NO TOKEN it asks nothing and records why. This server cannot get one
   itself (src/auth/tesla.js); a GitHub job leaves one every 4 hours. */
import { logRun } from '../db.js';
import { noteCredential } from '../auth_state.js';
import { accessToken, teslaBase } from '../auth/tesla.js';
import { log as defaultLog } from '../log.js';
import { dubaiIso } from '../util.js';
import { learnRanges } from '../../api/tesla_range.js';

export const SOURCE = 'tesla';
export const AT_ONCE = 4;
const TIMEOUT_MS = 30_000;
const KM = 1.609344;
export const SESSIONS_PAGE = 50;          // Tesla's most, whatever is asked for (measured: 1000 gave 50)
const HISTORY_PAGE = 50;                  // Tesla's most for service visits

/* ── the one network function ─────────────────────────────────────────── */

const VIN = '[A-HJ-NPR-Z0-9]{17}';
/* Every address this module may ask for. `make` writes it, `ok` is what the
   finished text must match in full. */
const PATHS = Object.freeze({
  /* THE ONE POST, AND IT IS A READ: "which of these cars has our key, and does it
     take only signed commands?" (Tesla control, 2026-12-29). Tesla lists it with
     no price and it reaches no car. Its body is the VINs and nothing else. */
  access: { make: () => '/api/1/vehicles/fleet_status', ok: /^\/api\/1\/vehicles\/fleet_status$/, post: ({ vins }) => ({ vins }) },
  list: { make: ({ page }) => `/api/1/vehicles?page=${page}&per_page=100`, ok: /^\/api\/1\/vehicles\?page=\d{1,3}&per_page=100$/ },
  cached: { make: ({ vin }) => `/api/1/vehicles/${vin}/vehicle_data_cached`, ok: new RegExp(`^/api/1/vehicles/${VIN}/vehicle_data_cached$`) },
  alerts: { make: ({ vin }) => `/api/1/vehicles/${vin}/recent_alerts`, ok: new RegExp(`^/api/1/vehicles/${VIN}/recent_alerts$`) },
  history: { make: ({ vin, page }) => `/api/1/vehicles/${vin}/service_history?page=${page}&per_page=${HISTORY_PAGE}`,
    ok: new RegExp(`^/api/1/vehicles/${VIN}/service_history\\?page=\\d{1,3}&per_page=${HISTORY_PAGE}$`) },
  visit: { make: ({ vin, visit }) => `/api/1/vehicles/${vin}/service_history/${visit}`, ok: new RegExp(`^/api/1/vehicles/${VIN}/service_history/\\d{1,20}$`) },
  warranty: { make: ({ vin }) => `/api/1/dx/warranty/details?vin=${vin}`, ok: new RegExp(`^/api/1/dx/warranty/details\\?vin=${VIN}$`) },
  sessions: { make: ({ offset }) => `/api/1/dx/charging/sessions?limit=${SESSIONS_PAGE}&offset=${offset}`, ok: /^\/api\/1\/dx\/charging\/sessions\?limit=50&offset=\d{1,6}$/ },
});
export const allowed = (path) => Object.values(PATHS).some((p) => p.ok.test(String(path)));

/* 401 the token, 402 the allowance, 429 the pace: the next answer would be the
   same, so the pass ends. */
export const STOP = Object.freeze({
  401: 'Tesla refused the token (HTTP 401).',
  402: 'Tesla’s free allowance is used up or payment is due (HTTP 402).',
  429: 'Tesla says we asked too often (HTTP 429).',
});
export class Stop extends Error { constructor(status) { super(STOP[status]); this.status = status; } }

export function teslaClient({ token, base = teslaBase(), fetchImpl = fetch, timeoutMs = TIMEOUT_MS }) {
  const counts = new Map();               // kind → { calls, failed }
  let stopped = null;
  const teslaGet = async (kind, args = {}) => {
    if (stopped) throw stopped;
    const path = PATHS[kind]?.make(args);
    if (!path || !allowed(path)) throw new Error(`not an address this collector may ask for (${String(kind).slice(0, 20)})`);
    const n = counts.get(kind) || { calls: 0, failed: 0 }; counts.set(kind, n);
    n.calls += 1;
    const ctl = new AbortController(); const timer = setTimeout(() => ctl.abort(), timeoutMs);
    try {
      /* `redirect: 'error'`: the token goes to Tesla's data address and to no
         address an answer names. */
      const send = PATHS[kind].post?.(args);
      const r = await fetchImpl(`${base}${path}`, { method: send ? 'POST' : 'GET', redirect: 'error', signal: ctl.signal,
        headers: { authorization: `Bearer ${token}`, accept: 'application/json', 'user-agent': 'fleet-dashboard/1.0', ...(send ? { 'content-type': 'application/json' } : {}) },
        ...(send ? { body: JSON.stringify(send) } : {}) });
      if (STOP[r.status]) { stopped ||= new Stop(r.status); throw stopped; }
      const text = await r.text(); let body = null;
      try { body = JSON.parse(text); } catch { /* counted as a failure below */ }
      if (r.status !== 200 || body === null) {
        const e = new Error(r.status === 200 ? 'an answer that is not JSON' : `HTTP ${r.status}`); e.status = r.status; throw e;
      }
      return { body, total: Number(r.headers?.get?.('x-total-count')) || null };
    } catch (e) {
      n.failed += 1;
      if (e instanceof Stop || e.status) throw e;
      /* Its kind, never its words: a fetch error can quote the address, and
         the address holds a VIN. */
      throw new Error(e?.name === 'AbortError' ? `no answer in ${Math.round(timeoutMs / 1000)} seconds`
        : /not JSON|not an address/.test(String(e?.message)) ? e.message : 'the connection failed');
    } finally { clearTimeout(timer); }
  };
  return { teslaGet, counts, get stopped() { return stopped; } };
}

/** Each item, at most AT_ONCE at a time. Its own failure is its own; a Stop
    ends the rest. Returns [{item, ok, value, error}] for those that were tried. */
async function each(items, fn, atOnce = AT_ONCE) {
  const out = []; let i = 0; let stop = null;
  const worker = async () => {
    while (!stop && i < items.length) {
      const item = items[i]; i += 1;
      try { out.push({ item, ok: true, value: await fn(item) }); } catch (e) {
        if (e instanceof Stop) { stop = e; return; }
        out.push({ item, ok: false, error: e });
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(atOnce, items.length) }, worker));
  return { done: out, failed: out.filter((x) => !x.ok), stop };
}

/* ── what Tesla's words become ────────────────────────────────────────── */

const num = (v) => (v === null || v === undefined || v === '' || typeof v === 'boolean' || !Number.isFinite(Number(v)) ? null : Number(v));
const bool = (v) => (typeof v === 'boolean' ? v : null);
const text = (v, n = 300) => { const s = typeof v === 'string' ? v.trim() : ''; return s ? s.slice(0, n) : null; };
const iso = (v) => { if (v == null || v === '') return null; const t = Date.parse(v); return Number.isFinite(t) ? new Date(t).toISOString() : null; };
const vinOf = (v) => { const s = String(v || '').trim().toUpperCase(); return new RegExp(`^${VIN}$`).test(s) ? s : null; };

/* Tesla's letters: d(river) or p(assenger), f(ront) or r(ear), then the two
   lids. Anything but 0 is open. */
export const PARTS = { df: 'driver’s door', pf: 'front passenger door', dr: 'rear door, driver’s side', pr: 'rear door, passenger’s side', ft: 'bonnet', rt: 'boot' };

/** One car's cached answer as a tesla_reading row, or null when it carries no
    time of its own (a reading with no time cannot be placed, so is not kept). */
export function readingOf(vin, r, now = Date.now()) {
  const c = r?.charge_state || {}; const k = r?.climate_state || {}; const v = r?.vehicle_state || {};
  /* The three blocks carry the same moment (79 of 79 within 3.1 seconds). The
     battery's comes first because the range is learned from it. */
  const at = [c.timestamp, v.timestamp, k.timestamp].map(num).find((t) => t !== null && t > 1.4e12 && t < now + 600_000);
  if (at === undefined) return null;
  const miles = num(c.battery_range);
  const tyre = (w) => ({ bar: num(v[`tpms_pressure_${w}`]), warn: v[`tpms_hard_warning_${w}`] === true ? 'hard' : v[`tpms_soft_warning_${w}`] === true ? 'soft' : null });
  const t = { fl: tyre('fl'), fr: tyre('fr'), rl: tyre('rl'), rr: tyre('rr') };
  const known = Object.keys(PARTS).filter((p) => num(v[p]) !== null);
  return {
    vin, read_at: new Date(at).toISOString(),
    battery_level: num(c.battery_level), usable_battery_level: num(c.usable_battery_level),
    battery_range_km: miles === null ? null : Math.round(miles * KM * 10) / 10,
    charging_state: text(c.charging_state, 30), charger_power_kw: num(c.charger_power), charge_added_kwh: num(c.charge_energy_added),
    charge_limit: num(c.charge_limit_soc), fast_charger: bool(c.fast_charger_present),
    tyre_fl_bar: t.fl.bar, tyre_fr_bar: t.fr.bar, tyre_rl_bar: t.rl.bar, tyre_rr_bar: t.rr.bar,
    tyre_fl_warn: t.fl.warn, tyre_fr_warn: t.fr.warn, tyre_rl_warn: t.rl.warn, tyre_rr_warn: t.rr.warn,
    inside_c: num(k.inside_temp), outside_c: num(k.outside_temp),
    locked: bool(v.locked), sentry: bool(v.sentry_mode), driver_present: bool(v.is_user_present),
    open_parts: known.length ? known.filter((p) => num(v[p]) !== 0).map((p) => PARTS[p]) : null,
    /* "2026.44.3 a1b2c3d4": the version, without the build's own code. */
    software: text(v.car_version)?.split(/\s+/)[0] || null,
    update_status: text(v.software_update?.status, 60), update_version: text(v.software_update?.version, 60),
  };
}

export function alertsOf(vin, r) {
  return (Array.isArray(r?.recent_alerts) ? r.recent_alerts : []).map((a) => ({ vin, name: text(a?.name, 120), at: iso(a?.time), text: text(a?.user_text, 500),
    audiences: Array.isArray(a?.audiences) ? a.audiences.filter((x) => typeof x === 'string').map((x) => x.slice(0, 40)) : null }))
    .filter((a) => a.name && a.at);
}

const visitOf = (vin, s) => ({ visit_id: /^\d{1,20}$/.test(String(s?.service_visit_id ?? '')) ? String(s.service_visit_id) : null, vin, number: text(s?.service_visit_number, 60),
  status: text(s?.status, 40), kind: text(s?.visit_type, 40), checked_in_at: iso(s?.checked_in_at), completed_at: iso(s?.completed_at), place: text(s?.location?.name, 200) });

const WARRANTY = [['activeWarranty', 'active'], ['upcomingWarranty', 'upcoming'], ['expiredWarranty', 'expired']];
/** One row a warranty type. null when the answer is not a warranty answer, so a
    changed shape never reads as "no warranty". */
export function warrantiesOf(vin, body) {
  const b = body?.response && typeof body.response === 'object' ? body.response : body;
  if (!WARRANTY.some(([k]) => Array.isArray(b?.[k]))) return null;
  const by = new Map();
  for (const [k, state] of WARRANTY) {
    for (const w of Array.isArray(b[k]) ? b[k] : []) {
      const type = text(w?.warrantyType, 80) || text(w?.warrantyDisplayName, 80);
      if (!type || by.has(type)) continue;      // running before upcoming before ended
      const far = num(w.expirationOdometer);
      by.set(type, { vin, type, name: text(w.warrantyDisplayName, 200), state,
        /* A calendar date Tesla writes as midnight UTC: its day is its first
           ten letters, on any clock. */
        until_day: /^\d{4}-\d{2}-\d{2}/.test(w.expirationDate || '') ? w.expirationDate.slice(0, 10) : null,
        until_km: far === null ? null : Math.round(/^mi/i.test(w.odometerUnit || '') ? far * KM : far),
        ended_at: state === 'expired' ? iso(w.warrantyExpiredOn) : null, years: num(w.coverageAgeInYears) === null ? null : Math.round(num(w.coverageAgeInYears)) });
    }
  }
  return [...by.values()];
}

export function sessionOf(s) {
  const vin = vinOf(s?.vin); const id = text(String(s?.id ?? ''), 100);
  if (!vin || !id) return null;
  const kwh = num(s.total_energy); const cost = s.total_cost || {};
  /* NO COST STATED IS NOT FREE. 32 of the 50 newest sessions carried none. A 0
     beside energy that was really delivered is the same silence written as a
     number, so it is kept as unknown too. */
  const said = num(cost.incl_vat) !== null && !(num(cost.incl_vat) === 0 && kwh > 0);
  return { session_id: id, vin, started_at: iso(s.start_date_time), stopped_at: iso(s.stop_date_time), place: text(s.location?.name, 200),
    country: text(s.location?.country, 10), kwh, currency: text(s.tariffs?.currency, 10) || text(s.currency, 10),
    cost_excl_vat: said ? num(cost.excl_vat) : null, vat: said ? num(cost.vat) : null, cost_incl_vat: said ? num(cost.incl_vat) : null };
}

/* ── writing ──────────────────────────────────────────────────────────── */

const insert = (table, row, tail) => {
  const k = Object.keys(row);
  return [`INSERT INTO ${table} (${k.join(', ')}) VALUES (${k.map((_, i) => `$${i + 1}`).join(', ')}) ${tail}`, k.map((x) => row[x])];
};
const over = (keys) => keys.map((k) => `${k} = EXCLUDED.${k}`).join(', ');
const stateGet = async (q, key) => {
  const [r] = await q('SELECT value FROM source_state WHERE source = $1 AND fleet_id = \'-\' AND key = $2', [SOURCE, key]);
  try { return r ? JSON.parse(r.value) : null; } catch { return null; }
};
const stateSet = (q, key, value) => q(`INSERT INTO source_state (source, fleet_id, key, value, updated_at) VALUES ($1, '-', $2, $3, now())
  ON CONFLICT (source, fleet_id, key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`, [SOURCE, key, JSON.stringify(value)]);

/* ── pass one: the cars and their last readings ───────────────────────── */

async function readCars({ q, teslaGet, now }) {
  const cars = []; let whole = false;
  for (let page = 1; page <= 20; page++) {
    const { body } = await teslaGet('list', { page });
    const got = Array.isArray(body?.response) ? body.response : null;
    if (!got) throw new Error('the list of cars came back in a shape we do not know');
    cars.push(...got);
    if (got.length < 100) { whole = true; break; }
  }
  const seen = [];
  for (const c of cars) {
    const vin = vinOf(c?.vin); if (!vin) continue;
    seen.push(vin);
    /* in_service_since is OUR first sight of the flag, because Tesla gives no
       date for it, and it goes when the flag goes. An answer without the flag
       changes nothing. */
    await q(`INSERT INTO tesla_vehicle (vin, state, in_service, listed, first_seen, in_service_since, seen_at)
             VALUES ($1, $2, $3::boolean, true, $4::timestamptz, CASE WHEN $3::boolean THEN $4::timestamptz END, $4::timestamptz)
             ON CONFLICT (vin) DO UPDATE SET state = EXCLUDED.state, listed = true, seen_at = EXCLUDED.seen_at,
               in_service = coalesce(EXCLUDED.in_service, tesla_vehicle.in_service),
               in_service_since = CASE WHEN EXCLUDED.in_service IS NULL THEN tesla_vehicle.in_service_since
                                       WHEN EXCLUDED.in_service THEN coalesce(tesla_vehicle.in_service_since, EXCLUDED.seen_at) END`,
    [vin, text(c.state, 20), bool(c.in_service), now.toISOString()]);
  }
  /* A car missing from the WHOLE list has left the account. Half a list proves
     nothing, and an empty one is likelier a fault than 79 cars sold at once. */
  if (whole && seen.length) await q('UPDATE tesla_vehicle SET listed = false WHERE listed AND NOT vin = ANY($1::text[])', [seen]);
  return seen;
}
const knownCars = async (q) => (await q('SELECT vin FROM tesla_vehicle WHERE listed ORDER BY vin')).map((r) => r.vin);

async function readReadings({ q, teslaGet, now, vins }) {
  let fresh = 0; let none = 0;
  const r = await each(vins, async (vin) => {
    let a;
    /* 404: Tesla holds nothing for this car. 412: the car is of a kind that
       keeps nothing there. Both are answers, not faults. */
    try { a = await teslaGet('cached', { vin }); } catch (e) { if (e.status === 404 || e.status === 412) { none += 1; return; } throw e; }
    const row = readingOf(vin, a.body?.response, now.getTime());
    if (!row) { none += 1; return; }
    const [sql, p] = insert('tesla_reading', { ...row, fetched_at: now.toISOString() }, 'ON CONFLICT (vin, read_at) DO NOTHING RETURNING vin');
    fresh += (await q(sql, p)).length;
  });
  return { ...r, fresh, none, answered: r.done.length - r.failed.length };
}

/* WHICH CARS TAKE A COMMAND FROM US, once a day (tesla_car_access, v194). A car
   Tesla does not name keeps its last answer. Tesla takes up to 100 at a time. */
export const ACCESS_EVERY_H = 20;
async function readAccess({ q, teslaGet, vins, now }) {
  const [last] = await q('SELECT min(checked_at) AS at, count(*)::int AS n FROM tesla_car_access WHERE vin = ANY($1::text[])', [vins]);
  if (last?.n >= vins.length && now - new Date(last.at) < ACCESS_EVERY_H * 3_600_000) return null;
  let rows = 0;
  for (let i = 0; i < vins.length; i += 100) {
    const some = vins.slice(i, i + 100); const { body } = await teslaGet('access', { vins: some });
    const r = body?.response; if (!r || !Array.isArray(r.key_paired_vins) || !r.vehicle_info) throw new Error('which cars take a command came back in a shape we do not know');
    const has = new Set(r.key_paired_vins);
    for (const vin of some) {
      const x = r.vehicle_info[vin]; if (!x && !has.has(vin)) continue;
      await q(`INSERT INTO tesla_car_access (vin, key_on_car, signed_only, keys_on_car, checked_at) VALUES ($1, $2, $3, $4, $5)
          ON CONFLICT (vin) DO UPDATE SET key_on_car = EXCLUDED.key_on_car, signed_only = EXCLUDED.signed_only, keys_on_car = EXCLUDED.keys_on_car, checked_at = EXCLUDED.checked_at`,
      [vin, has.has(vin), bool(x?.vehicle_command_protocol_required), num(x?.total_number_of_keys), now.toISOString()]);
      rows += 1;
    }
  }
  return rows;
}

/* ── pass two: alerts ─────────────────────────────────────────────────── */

async function readAlerts({ q, teslaGet, vins }) {
  let fresh = 0;
  const r = await each(vins, async (vin) => {
    const { body } = await teslaGet('alerts', { vin });
    for (const a of alertsOf(vin, body?.response)) {
      const [sql, p] = insert('tesla_alert', a, 'ON CONFLICT (vin, name, at) DO NOTHING RETURNING vin');
      fresh += (await q(sql, p)).length;
    }
  });
  return { ...r, fresh };
}

/* ── pass three: service, warranty, Superchargers ─────────────────────── */

async function readVisits({ q, teslaGet, vins, now }) {
  let rows = 0;
  const lists = await each(vins, async (vin) => {
    for (let page = 1; page <= 20; page++) {
      let a;
      /* 403: Tesla has no start date for this owner, so it keeps no history to
         show. That is its answer for this car. */
      try { a = await teslaGet('history', { vin, page }); } catch (e) { if (e.status === 403 || e.status === 404) return; throw e; }
      for (const s of Array.isArray(a.body?.response) ? a.body.response : []) {
        const v = visitOf(vin, s); if (!v.visit_id) continue;
        const keys = Object.keys(v).filter((k) => k !== 'visit_id');
        const [sql, p] = insert('tesla_service_visit', { ...v, read_at: now.toISOString() }, `ON CONFLICT (visit_id) DO UPDATE SET ${over([...keys, 'read_at'])}`);
        await q(sql, p); rows += 1;
      }
      if (!a.body?.pagination?.next) return;
    }
  });
  if (lists.stop) return { ...lists, rows };
  /* THE DETAIL ONCE, and again while the answer can still change: the visit is
     not finished, or it finished in the last 14 days with no invoice yet. Tesla
     gives no work and no cost until the final invoice. */
  const want = await q(`SELECT visit_id, vin FROM tesla_service_visit WHERE vin = ANY($1::text[])
       AND (work IS NULL OR completed_at IS NULL OR coalesce(status, '') NOT IN ('delivered', 'diverted')
            OR (total IS NULL AND completed_at > $2::timestamptz - interval '14 days')) ORDER BY checked_in_at DESC NULLS LAST`, [vins, now.toISOString()]);
  const details = await each(want, async ({ visit_id: visit, vin }) => {
    const { body } = await teslaGet('visit', { vin, visit });
    const r = body?.response; if (!r || !Array.isArray(r.work_items)) throw new Error('a service visit came back in a shape we do not know');
    const work = r.work_items.map((w) => ({ code: text(w?.correction_code, 40), description: text(w?.description, 300), pay_type: text(w?.pay_type, 40) }));
    const c = r.cost || {};
    await q(`UPDATE tesla_service_visit SET work = $2::jsonb, currency = $3, subtotal = $4, tax = $5, total = $6, paid = $7, due = $8, read_at = $9 WHERE visit_id = $1`,
      [visit, JSON.stringify(work), text(c.currency, 10), num(c.subtotal), num(c.tax), num(c.total), num(c.paid), num(c.due), now.toISOString()]);
    rows += 1;
  });
  return { rows, done: [...lists.done, ...details.done], failed: [...lists.failed, ...details.failed], stop: details.stop };
}

async function readWarranties({ q, teslaGet, vins, now }) {
  let rows = 0;
  const r = await each(vins, async (vin) => {
    const list = warrantiesOf(vin, (await teslaGet('warranty', { vin })).body);
    if (!list) throw new Error('a warranty came back in a shape we do not know');
    for (const w of list) {
      const [sql, p] = insert('tesla_warranty', { ...w, read_at: now.toISOString() }, `ON CONFLICT (vin, type) DO UPDATE SET ${over(['name', 'state', 'until_day', 'until_km', 'ended_at', 'years', 'read_at'])}`);
      await q(sql, p); rows += 1;
    }
    if (list.length) await q('DELETE FROM tesla_warranty WHERE vin = $1 AND NOT type = ANY($2::text[])', [vin, list.map((w) => w.type)]);
  });
  return { ...r, rows };
}

/* SUPERCHARGER SESSIONS, one page of 50 after another: 5,368 of them on
   2026-12-25, so the first walk is about 108 pages, one at a time with a rest
   between, and it keeps its place so a night that is cut short goes on where it
   stopped. After that the newest page usually holds nothing new and the read is
   one request.
   WHY THE COUNT IS CHECKED TOO. "Stop at the first page we know" is only right
   if new sessions come first. Tesla's order is not written down anywhere, so
   the walk ends early only when it has also found as many new ones as Tesla's
   own total grew by. If they ever come last, it walks on to them. */
export async function readSessions({ q, teslaGet, now, sleep, maxPages = 200, restMs = 500 }) {
  const place = (await stateGet(q, 'sessions')) || { done: false, offset: 0, total: null };
  let offset = place.done ? 0 : Math.max(0, (place.offset || 0) - SESSIONS_PAGE);
  let fresh = 0; let rows = 0; let before = null; let total = null;
  for (let page = 0; page < maxPages; page++) {
    const a = await teslaGet('sessions', { offset });
    const data = Array.isArray(a.body?.data) ? a.body.data : null;
    if (!data) throw new Error('the Supercharger list came back in a shape we do not know');
    total = a.total ?? total;
    const first = data.length ? String(data[0]?.id) : null;
    if (first && first === before) throw new Error('Tesla gave the same Supercharger page twice, so older sessions could not be reached');
    before = first;
    let added = 0;
    for (const s of data) {
      const x = sessionOf(s); if (!x) continue;
      /* Written again when met again: a cost can be stated later than a session. */
      const [sql, p] = insert('tesla_supercharge', { ...x, read_at: now.toISOString() },
        `ON CONFLICT (session_id) DO UPDATE SET ${over(Object.keys(x).filter((k) => k !== 'session_id').concat('read_at'))} RETURNING (xmax = 0) AS fresh`);
      if ((await q(sql, p))[0]?.fresh) added += 1;
      rows += 1;
    }
    fresh += added; offset += data.length;
    const end = data.length < SESSIONS_PAGE;
    const grew = total !== null && place.total !== null ? total - place.total : 0;
    if (end || (place.done && added === 0 && fresh >= grew)) {
      await stateSet(q, 'sessions', { done: true, offset: 0, total: total ?? place.total, read_at: now.toISOString() });
      return { rows, fresh, pages: page + 1, done: true };
    }
    if (!place.done) await stateSet(q, 'sessions', { done: false, offset, total: null });
    await sleep(restMs);
  }
  return { rows, fresh, pages: maxPages, done: false };
}

/* ── the run ──────────────────────────────────────────────────────────── */

export const PASSES = Object.freeze({
  /* 'realtime', like the trackers' polls: any other mode tells the API's cache
     that the money moved, and every page anybody had open would be worked out
     again each half hour for a battery level (api/cache.js VERSION_SQL). */
  read: 'realtime', alerts: 'alerts', night: 'night',
});
const uniq = (a) => [...new Set(a)];
/* "3 of 79 cars: HTTP 500, no answer in 30 seconds" and never which car. */
const missed = (what, r, of) => (r.failed.length ? `${what}: ${r.failed.length} of ${of} failed (${uniq(r.failed.map((f) => String(f.error?.message || f.error).slice(0, 80))).slice(0, 3).join(', ')})` : null);

export async function collect({ db, pass = 'read', now = new Date(), fetchImpl = fetch, tokenOf = accessToken, base, log = defaultLog,
  sleep = (ms) => new Promise((r) => setTimeout(r, ms)), learn = learnRanges, timeoutMs = TIMEOUT_MS, onlyIfNever = false } = {}) {
  const mode = PASSES[pass]; if (!mode) throw new Error(`no Tesla pass is called ${pass}`);
  const q = (t, p = []) => db.query(t, p).then((r) => r.rows);
  if (onlyIfNever && await stateGet(q, `${pass}_at`)) return { skipped: 'already read once; its own hour does the rest' };
  const out = { pass, rows: 0 };
  /* What the page says about the connection (/api/tesla/fleet status). Only the
     half-hourly pass sets it: it is the one that proves the cars can be read. */
  const say = async (status, why) => {
    if (pass !== 'read') return;
    const was = await stateGet(q, 'status');
    await stateSet(q, 'status', { status, why, at: now.toISOString(), good_at: status === 'ok' ? now.toISOString() : was?.good_at || null });
  };
  const t = await tokenOf();
  if (!t?.token) {
    const why = String(t?.err || 'No Tesla token has been stored yet.').slice(0, 300);
    if (t?.stale) await noteCredential(db, { provider: SOURCE, credential: 'TESLA_ACCESS_TOKEN', state: 'expired', detail: why, surface: pass });
    await say('no_token', why);
    await logRun({ source: SOURCE, fleet_id: null, mode, status: 'error', rows_written: 0, error: why }, db).catch(() => {});
    /* What each car's range is learned from is already here, token or not. */
    if (pass === 'night') await stateSet(q, 'range', await learn({ q, now })).catch(() => {});
    log.info(SOURCE, `${pass} not run`, { why: why.slice(0, 160) });
    return { ...out, error: why };
  }
  const client = teslaClient({ token: t.token, ...(base ? { base } : {}), fetchImpl, timeoutMs });
  const teslaGet = client.teslaGet; const notes = []; let error = null; let good = false;
  try {
    let vins = [];
    if (pass === 'read') {
      try { vins = await readCars({ q, teslaGet, now }); } catch (e) {
        if (e instanceof Stop) throw e;
        /* 403 on the very list: this key may not see the account's cars. */
        if (e.status === 403) throw Object.assign(new Error('Tesla refused to list the cars (HTTP 403).'), { status: 403, refused: true });
        /* Anything else: the cars we already know can still be read. */
        notes.push(`the list of cars: ${e.message}`); vins = await knownCars(q);
      }
      const r = await readReadings({ q, teslaGet, now, vins });
      out.rows = r.fresh; out.cars = vins.length; out.answered = r.answered; out.none = r.none;
      good = r.answered > 0;
      notes.push(missed('readings', r, vins.length)); if (r.stop) throw r.stop;
      try { out.access = await readAccess({ q, teslaGet, vins, now }); } catch (e) { if (e instanceof Stop) throw e; notes.push(`which cars take a command: ${e.message}`); }
    } else {
      vins = await knownCars(q);
      if (!vins.length) vins = await readCars({ q, teslaGet, now });
      out.cars = vins.length;
      if (pass === 'alerts') {
        const r = await readAlerts({ q, teslaGet, vins });
        out.rows = r.fresh; good = r.done.length > r.failed.length; notes.push(missed('alerts', r, vins.length)); if (r.stop) throw r.stop;
      } else {
        const v = await readVisits({ q, teslaGet, vins, now });
        out.visits = v.rows; out.rows += v.rows; good ||= v.done.length > v.failed.length; notes.push(missed('service visits', v, v.done.length)); if (v.stop) throw v.stop;
        const w = await readWarranties({ q, teslaGet, vins, now });
        out.warranties = w.rows; out.rows += w.rows; good ||= w.done.length > w.failed.length; notes.push(missed('warranties', w, vins.length)); if (w.stop) throw w.stop;
        try { out.sessions = await readSessions({ q, teslaGet, now, sleep }); out.rows += out.sessions.fresh; good = true; } catch (e) {
          if (e instanceof Stop) throw e; notes.push(`Supercharger sessions: ${e.message}`);
        }
      }
    }
  } catch (e) { error = e; }
  if (pass === 'night') {
    /* Asks Tesla nothing, so a refused pass does not cost it. */
    try { const r = await learn({ q, now }); await stateSet(q, 'range', r); out.learned = Object.values(r.cars).filter((c) => c.km_per_pct != null).length; } catch (e) {
      notes.push(`the range each car gets was not worked out: ${String(e.message || e).slice(0, 120)}`);
    }
  }
  const why = [error ? String(error.message || error) : null, ...notes].filter(Boolean).join(' ').slice(0, 300) || null;
  const refused = error && (error.status === 401 || error.refused);
  if (refused) await noteCredential(db, { provider: SOURCE, credential: 'TESLA_ACCESS_TOKEN', state: 'invalid', detail: why, surface: pass });
  else if (good) await noteCredential(db, { provider: SOURCE, credential: 'TESLA_ACCESS_TOKEN', state: 'ok', surface: pass });
  await say(good && !error ? 'ok' : refused ? 'refused' : 'error', why);
  const day = dubaiIso(now);
  for (const [kind, n] of client.counts) {
    await q(`INSERT INTO tesla_call_day (day, kind, calls, failed) VALUES ($1, $2, $3, $4)
             ON CONFLICT (day, kind) DO UPDATE SET calls = tesla_call_day.calls + EXCLUDED.calls, failed = tesla_call_day.failed + EXCLUDED.failed`, [day, kind, n.calls, n.failed]);
  }
  const status = good ? (why ? 'partial' : 'ok') : 'error';
  await logRun({ source: SOURCE, fleet_id: null, mode, status, rows_written: out.rows, error: why || (good ? null : 'Tesla has no reading for any car.') }, db).catch(() => {});
  if (good && !error) await stateSet(q, `${pass}_at`, now.toISOString());
  log[status === 'ok' ? 'info' : 'warn'](SOURCE, pass, { ...out, ...(why ? { why } : {}) });
  if (!good) out.error = why || 'Tesla has no reading for any car.';
  else if (why) out.partial = why;
  return out;
}
