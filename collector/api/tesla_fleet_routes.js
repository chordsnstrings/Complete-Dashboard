/* TESLA HEALTH: what every Tesla of ours last said about itself, and what that
   asks somebody to do. GET /api/tesla/fleet, GET /api/tesla/car?plate=
   ═════════════════════════════════════════════════════════════════════════
   The operator, 2026-12-25: "the free Tesla data goes live now", and "can we
   also predict the range from the battery?" (api/tesla_range.js).

   THESE READ WHAT src/sources/tesla.js STORED and never call Tesla. The older
   /api/tesla/status, /connect and /vehicles (api/tesla_routes.js) are the
   sign-in tools and do.

   THREE RULES THIS FILE HOLDS.

   1. A READING HAS THE CAR'S OWN TIME, and an old one never raises "now".
      Measured 2026-12-25: the middle reading was 3.1 hours old, 27 of 79 were
      over a day old and 21 over a week. A hard tyre warning from last Tuesday
      sends somebody to a tyre that was changed on Wednesday. `fresh` is 24
      hours, and "now" needs it.

   2. THE PLATE IS OURS. Tesla knows a car by its VIN and by a name people type,
      so the plate is found in our own register by VIN, at every read: a car
      that gets a new plate is right on the next one. Of the VIN only the last
      four leave the server. A car whose VIN we do not hold is still shown,
      with no plate, and counted as `unmatched`.

   3. WHAT IS NOT KNOWN IS NULL WITH A REASON, never 0: a session with no cost
      stated, a warranty never read, a range nobody can work out.

   Soft tyre warnings are COUNTED, not listed as something to do: 41 of the 52
   cars with a fresh reading carried one, against 13 hard, and a list of
   everything is a list of nothing.

   Every query is one pass over all the cars asked for, never one a car. */
import { dubaiDay } from './window.js';
import { PLATE_BY_VIN, predict } from './tesla_range.js';

export const FRESH_H = 24;
export const SILENT_H = 72;
export const BATTERY_LOW = 15;
export const WARRANTY_SOON_DAYS = 60;
export const ALERT_DAYS = 7;
/* Who is driving is said only while it is recent. The register's "current
   driver" is the last day anybody drove the car, which can be last spring. */
export const DRIVER_DAYS = 7;
const DAY = 86_400_000;

const n = (v) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));
const iso = (v) => (v == null ? null : v instanceof Date ? v.toISOString() : new Date(v).toISOString());
const by = (rows, k) => { const m = new Map(); for (const r of rows) { if (!m.has(r[k])) m.set(r[k], []); m.get(r[k]).push(r); } return m; };
/* "12 Feb 2027" for a calendar day, on no clock at all. */
const MONTH = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const dayText = (d) => { const [y, m, x] = String(d).slice(0, 10).split('-').map(Number); return `${x} ${MONTH[m - 1]} ${y}`; };
const addDays = (d, k) => new Date(Date.parse(`${d}T00:00:00Z`) + k * DAY).toISOString().slice(0, 10);

/** Tesla writes "What is wrong/What to do". Both halves, as two sentences:
    "Unable to charge/Disconnect and retry" → "Unable to charge. Disconnect and
    retry." A slash inside a word or a number ("km/h", "12V/Li-ion") is not that
    join: it is only taken where a capital starts the second half and the first
    is more than one word long. */
export function alertText(t, name = null) {
  const s = String(t || '').trim();
  if (!s) return name ? `Tesla gave no words for it (${String(name).slice(0, 40)}).` : null;
  const end = (x) => (/[.!?]$/.test(x) ? x : `${x}.`);
  const m = s.match(/^(.+?\s.*?[^\s/])\s*\/\s*(?=[A-Z])(.+)$/);
  return m ? `${end(m[1])} ${end(m[2])}` : end(s);
}
/** Does Tesla's own sentence ask for a garage? */
export const asksService = (t) => /service\s+(is\s+|may be\s+|will be\s+)?(now\s+)?(required|needed|recommended|necessary)|schedule\s+(a\s+)?service|(needs?|requires?)\s+service|contact\s+(tesla\s+)?service|take\s+.*\bto\s+.*service/i.test(String(t || ''));

/** Does this warning ask for a garage? The one rule for Tesla health and for the
    garage's questions, which gave two answers for one car until 2026-12-25.
    Tesla asks in two ways: it says so in the sentence, or it addresses the
    warning to 'service-fix'. THE ADDRESS ALONE IS NOT ENOUGH. In the first week
    read from the real cars (2026-12-25, 79 cars) Tesla had addressed 75
    warnings to its service side, and 48 of them told the driver what to do:
    "Unable to charge. Disconnect and retry." (36) and "Charge port door must be
    closed to drive." (11) among them. Those are a cable put in badly, not a car
    for a garage. So a sentence that names the driver's own remedy, or says that
    the thing comes back by itself, does not ask for one, whoever it is
    addressed to. Tyres are left out: both pages read those from the pressure
    itself, and would ask twice. */
const DRIVER_FIXES = /\bretry\b|try again|try (a )?different|must be closed|may be restored|parking brake not set/i;
export const alertAsksService = (a) => (/t[iy]re|tpms/i.test(`${a.name || ''} ${a.text || ''}`) ? false
  : asksService(a.text) || ((a.audiences || []).includes('service-fix') && !DRIVER_FIXES.test(String(a.text || ''))));

const WHEEL = { fl: 'front left', fr: 'front right', rl: 'rear left', rr: 'rear right' };
const CHARGING = new Set(['Charging', 'Starting']);
const WAITING = { available: 'ready to install', downloading_wifi_wait: 'waiting for Wi-Fi', downloading: 'downloading', scheduled: 'scheduled' };
const cap1 = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s);
const STATUS = { delivered: 'Completed', diverted: 'Moved to another centre' };
const statusText = (s) => (s ? STATUS[s] || cap1(String(s).replace(/_/g, ' ')) : null);

/* Money is AED or it is unknown. A cost in another currency is not converted
   and not passed off as dirhams. */
const aed = (v, currency) => (n(v) === null || String(currency || '').toUpperCase() !== 'AED' ? null : n(v));

function tyresOf(r) {
  const one = (w) => ({ bar: n(r[`tyre_${w}_bar`]), warn: r[`tyre_${w}_warn`] || null });
  const t = { fl: one('fl'), fr: one('fr'), rl: one('rl'), rr: one('rr') }; const all = Object.values(t);
  if (!all.some((x) => x.bar !== null || x.warn)) return null;
  return { ...t, warn: all.some((x) => x.warn === 'hard') ? 'hard' : all.some((x) => x.warn === 'soft') ? 'soft' : null };
}
const warrantyOf = (w) => (w ? { state: w.state, until_day: w.until_day, until_km: n(w.until_km), ended_at: iso(w.ended_at) } : null);
const BASIC = /new_mfg|basic/i; const BATTERY = /battery/i;
const pickWarranty = (list, re) => list.find((w) => re.test(w.type)) || list.find((w) => re.test(w.name || ''));
function serviceOf(s) {
  if (!s) return null;
  const work = (Array.isArray(s.work) ? s.work : []).map((w) => w.description).filter(Boolean);
  return { at: iso(s.checked_in_at || s.completed_at), completed_at: iso(s.completed_at), place: s.place || null, status: statusText(s.status),
    work: work.length ? work.slice(0, 2).join(', ') + (work.length > 2 ? ` and ${work.length - 2} more` : '') : null, cost: aed(s.total, s.currency) };
}
const days = (h) => { const d = Math.floor(h / 24); return `${d} ${d === 1 ? 'day' : 'days'}`; };

/** What this car asks somebody to do. "now" only from a fresh reading. */
export function needsOf({ car, row, alerts, warranties, since, visits, now }) {
  const out = []; const add = (code, severity, text, at) => out.push({ code, text, severity, since: iso(at) }); const today = dubaiDay(now);
  if (car.fresh && car.tyres?.warn === 'hard') {
    const low = Object.keys(WHEEL).filter((w) => car.tyres[w].warn === 'hard').map((w) => `${WHEEL[w]}${car.tyres[w].bar === null ? '' : ` ${car.tyres[w].bar.toFixed(1)} bar`}`);
    add('tyre_hard', 'now', `Tyre pressure very low: ${low.join(', ')}`, since?.hard || row.read_at);
  }
  if (car.fresh && car.battery && car.battery.level !== null && car.battery.level < BATTERY_LOW && !car.battery.charging) {
    add('battery_low', 'now', `Battery at ${Math.round(car.battery.level)}%${car.range?.km != null ? `, about ${car.range.km} km left` : ''}, and not charging`, since?.low || row.read_at);
  }
  /* A service finished after the warning has answered it. Tesla's own visit, or
     one of ours that brought the car back. */
  const fixed = Math.max(0, ...visits.map((v) => (v.done ? new Date(v.done).getTime() : 0)));
  const ask = alerts.filter((a) => new Date(a.at).getTime() > Math.max(fixed, now.getTime() - ALERT_DAYS * DAY) && alertAsksService(a));
  if (ask.length) {
    const name = ask[0].name; const same = ask.filter((a) => a.name === name); const other = new Set(ask.map((a) => a.name)).size - 1;
    add('alert_service', 'soon', alertText(ask[0].text) + (other ? ` ${other} more ${other === 1 ? 'warning asks' : 'warnings ask'} for service.` : ''), same[same.length - 1].at);
  }
  if (car.in_service && !car.visit) add('in_service', 'soon', 'Tesla has it in service. No garage visit is recorded here.', row.in_service_since);
  for (const w of warranties) {
    if (w.state !== 'active' || !w.until_day || w.until_day < today || w.until_day > addDays(today, WARRANTY_SOON_DAYS)) continue;
    add('warranty_ending', 'soon', `${w.name || 'A warranty'} ends on ${dayText(w.until_day)}`, null);
  }
  if (car.read_at === null ? now - new Date(row.first_seen) > SILENT_H * 3_600_000 : car.age_h > SILENT_H) {
    add('not_reporting', 'soon', car.read_at === null ? 'Has never sent a reading' : `No new reading for ${days(car.age_h)}`, car.read_at || row.first_seen);
  }
  const u = car.update && WAITING[car.update.status];
  if (u) add('update_waiting', 'info', `Software update${car.update.version ? ` ${car.update.version}` : ''} ${u}`, null);
  return out;
}

const HARD = (r) => `'hard' IN (${['fl', 'fr', 'rl', 'rr'].map((w) => `coalesce(${r}.tyre_${w}_warn, '')`).join(', ')})`;
/* A reading that carried no pressure says nothing about the tyres. Counted as
   "no warning" it began the run again, so Tesla health and the garage gave two
   dates for one warning (found 2026-12-25). */
const MEASURED = (r) => `coalesce(${['fl', 'fr', 'rl', 'rr'].map((w) => `${r}.tyre_${w}_bar`).join(', ')}) IS NOT NULL`;

async function rangeState(q) {
  const [r] = await q(`SELECT value FROM source_state WHERE source = 'tesla' AND fleet_id = '-' AND key = 'range'`);
  try { return r ? JSON.parse(r.value) : null; } catch { return null; }
}

/** Every listed Tesla in the CAR shape (one fleet's, or one plate's).
    [{ car, vin, warranties }] so a caller never needs the VIN from the shape. */
export async function teslaCars(q, { fleet = null, plate = null, now = new Date(), learned } = {}) {
  const rows = await q(`SELECT t.vin AS car_vin, t.state, t.in_service, t.in_service_since, t.first_seen, p.plate, coalesce(v.fleet_id, vp.fleet_id) AS fleet_id,
             coalesce(v.make, vp.make) AS make, coalesce(v.model, vp.model) AS model, coalesce(v.year, vp.year) AS year, r.*
        FROM tesla_vehicle t
        LEFT JOIN (${PLATE_BY_VIN}) p ON p.vin = upper(btrim(t.vin))
        LEFT JOIN vehicle v ON v.plate = p.plate
        LEFT JOIN vehicle_plate vp ON vp.plate = p.plate
        LEFT JOIN LATERAL (SELECT * FROM tesla_reading x WHERE x.vin = t.vin ORDER BY x.read_at DESC LIMIT 1) r ON true
       WHERE t.listed AND ($1::text IS NULL OR coalesce(v.fleet_id, vp.fleet_id) = $1) AND ($2::text IS NULL OR p.plate = $2)
       ORDER BY p.plate NULLS LAST, r.read_at DESC NULLS LAST, t.vin`, [fleet, plate]);
  if (!rows.length) return [];
  const vins = rows.map((r) => r.car_vin); const plates = rows.map((r) => r.plate).filter(Boolean);
  /* When the present run of hard warnings, or of a low battery, began: the
     first reading after the last one without it. Only for cars that have one. */
  const hard = rows.filter((r) => ['fl', 'fr', 'rl', 'rr'].some((w) => r[`tyre_${w}_warn`] === 'hard')).map((r) => r.car_vin);
  const low = rows.filter((r) => n(r.battery_level) !== null && n(r.battery_level) < BATTERY_LOW).map((r) => r.car_vin);
  const [alerts, services, warranties, visits, drivers, starts, model] = await Promise.all([
    q(`SELECT vin, name, at, text, audiences FROM tesla_alert WHERE vin = ANY($1::text[]) AND at > $2::timestamptz - interval '30 days' ORDER BY at DESC, name`, [vins, now.toISOString()]),
    q(`SELECT DISTINCT ON (vin) * FROM tesla_service_visit WHERE vin = ANY($1::text[]) ORDER BY vin, coalesce(completed_at, checked_in_at) DESC NULLS LAST, visit_id DESC`, [vins]),
    q('SELECT vin, type, name, state, until_day::text AS until_day, until_km, ended_at FROM tesla_warranty WHERE vin = ANY($1::text[]) ORDER BY type', [vins]),
    plates.length ? q(`SELECT DISTINCT ON (v.plate, open) v.plate, v.id, v.state, v.expected_back::text AS expected_back, v.back_at, g.name AS garage, (v.back_at IS NULL) AS open
             FROM garage_visit v LEFT JOIN garage g ON g.id = v.garage_id
            WHERE v.plate = ANY($1::text[]) AND v.voided_at IS NULL AND v.import_id IS NULL AND v.state <> 'written_off' ORDER BY v.plate, open, coalesce(v.back_at, v.in_at) DESC`, [plates]) : [],
    plates.length ? q(`SELECT plate, driver_name, driver_ext_id FROM vehicle_current_driver WHERE plate = ANY($1::text[]) AND as_of >= $2::date`, [plates, addDays(dubaiDay(now), -DRIVER_DAYS)]) : [],
    hard.length || low.length ? q(`SELECT 'hard' AS what, r.vin, min(r.read_at) AS since FROM tesla_reading r WHERE r.vin = ANY($1::text[]) AND ${HARD('r')}
              AND r.read_at > coalesce((SELECT max(z.read_at) FROM tesla_reading z WHERE z.vin = r.vin AND NOT ${HARD('z')} AND ${MEASURED('z')}), '-infinity'::timestamptz) GROUP BY r.vin
            UNION ALL
           SELECT 'low', r.vin, min(r.read_at) FROM tesla_reading r WHERE r.vin = ANY($2::text[]) AND r.battery_level < ${BATTERY_LOW}
              AND r.read_at > coalesce((SELECT max(z.read_at) FROM tesla_reading z WHERE z.vin = r.vin AND NOT coalesce(z.battery_level < ${BATTERY_LOW}, true)), '-infinity'::timestamptz) GROUP BY r.vin`, [hard, low]) : [],
    learned === undefined ? rangeState(q) : learned]);
  const A = by(alerts, 'vin'); const S = by(services, 'vin'); const W = by(warranties, 'vin'); const V = by(visits, 'plate'); const D = by(drivers, 'plate'); const F = by(starts, 'vin');
  return rows.map((r) => {
    const vin = r.car_vin; const ageH = r.read_at ? Math.max(0, (now.getTime() - new Date(r.read_at).getTime()) / 3_600_000) : null;
    const mine = W.get(vin) || []; const al = A.get(vin) || []; const s = S.get(vin)?.[0] || null; const vs = V.get(r.plate) || []; const open = vs.find((v) => v.open); const d = D.get(r.plate)?.[0];
    const basic = warrantyOf(pickWarranty(mine, BASIC)); const battery = warrantyOf(pickWarranty(mine, BATTERY));
    const level = n(r.battery_level) ?? n(r.usable_battery_level);
    const day = now.getTime() - DAY;
    const car = {
      plate: r.plate || null, vin_end: vin.slice(-4), fleet_id: r.fleet_id || null, make: r.make || 'Tesla', model: r.model || null, year: n(r.year),
      driver: d?.driver_name || null, driver_id: d?.driver_ext_id || null,
      state: r.state || null, in_service: r.in_service === true, in_service_since: r.in_service ? iso(r.in_service_since) : null,
      read_at: iso(r.read_at), age_h: ageH === null ? null : Math.round(ageH * 10) / 10, fresh: ageH !== null && ageH <= FRESH_H,
      battery: level === null ? null : { level, limit: n(r.charge_limit), range_km: n(r.battery_range_km) === null ? null : Math.round(n(r.battery_range_km)),
        charging_state: r.charging_state || null, charging: CHARGING.has(r.charging_state) },
      /* The level the car can USE, which Tesla's own range follows: on a cold
         or old battery it is a point or two under the one on the screen. */
      range: level === null ? null : predict({ pct: n(r.usable_battery_level) ?? level, teslaKm: n(r.battery_range_km), model: r.plate ? model?.cars?.[vin] : { no_plate: true } }),
      tyres: r.read_at ? tyresOf(r) : null, open_parts: r.open_parts || [],
      /* Told apart from "no": null is what the car did not say (Tesla control). */
      locked: r.locked ?? null, sentry: r.sentry ?? null, in_seat: r.driver_present ?? null, inside_c: n(r.inside_c) === null ? null : Math.round(n(r.inside_c)), software: r.software || null,
      update: r.update_status || r.update_version ? { status: r.update_status || null, version: r.update_version || null } : null,
      alerts_24h: al.filter((a) => new Date(a.at).getTime() > day).length, last_alert: al[0] ? { at: iso(al[0].at), text: alertText(al[0].text, al[0].name) } : null,
      warranty: basic || battery ? { basic, battery } : null, last_service: serviceOf(s), needs: [],
      visit: open ? { id: Number(open.id), garage: open.garage || null, state: open.state, expected_back: open.expected_back || null } : null };
    car.needs = needsOf({ car, row: r, alerts: al, warranties: mine, now, since: Object.fromEntries((F.get(vin) || []).map((x) => [x.what, x.since])),
      visits: [{ done: s?.completed_at }, ...vs.map((v) => ({ done: v.back_at }))] });
    return { car, vin, warranties: mine };
  });
}

/** One car in the CAR shape, or null: for the garage's visit page. */
export async function teslaCar(q, plate, opts = {}) {
  const p = String(plate || '').toUpperCase().replace(/[\s-]+/g, '');
  return p ? (await teslaCars(q, { ...opts, plate: p }))[0]?.car || null : null;
}

/* How the connection stands, as the half-hourly read left it. The contract's
   four words, and 'error' for a fault that is neither our key nor its absence
   (Tesla down, the allowance used up): "refused" would send somebody to replace
   a key that works. */
async function connection(q) {
  const [r] = await q(`SELECT value FROM source_state WHERE source = 'tesla' AND fleet_id = '-' AND key = 'status'`);
  let s = null; try { s = r ? JSON.parse(r.value) : null; } catch { /* as if never */ }
  if (!s) return { read_at: null, status: 'never', why: 'Tesla has not been read yet.' };
  return { read_at: s.good_at || null, status: s.status, why: s.why || null };
}

const FLEET = (req) => { const f = String(req.query.fleet || ''); return /^[a-z0-9_]{1,32}$/i.test(f) && f !== 'all' ? f : null; };

export function teslaFleetRoutes(app, { q, wrap }) {
  app.get('/api/tesla/fleet', wrap(async (req, res) => {
    res.set('Cache-Control', 'private, no-store');
    const fleet = FLEET(req); const now = new Date();
    const [conn, learned] = await Promise.all([connection(q), rangeState(q)]);
    const list = await teslaCars(q, { fleet, now, learned }); const cars = list.map((x) => x.car);
    const count = (f) => cars.filter(f).length; const need = (c, code) => c.needs.some((x) => x.code === code);
    const known = count((c) => c.warranty?.basic);
    return res.json({ ...conn, cars, unmatched: count((c) => !c.plate),
      totals: { cars: cars.length, fresh: count((c) => c.fresh), stale: count((c) => c.read_at && !c.fresh), never_answered: count((c) => !c.read_at),
        in_service: count((c) => c.in_service),
        /* Tyres and battery are about now, so only fresh readings are counted. */
        tyre_hard: count((c) => c.fresh && c.tyres?.warn === 'hard'), tyre_soft: count((c) => c.fresh && c.tyres?.warn === 'soft'), battery_low: count((c) => need(c, 'battery_low')),
        /* The car's own warranty (not the battery's) is over. null until Tesla's
           warranties have been read once: unread is not "all covered". */
        no_warranty: known ? count((c) => c.warranty?.basic?.state === 'expired') : null,
        /* Something to do, now or soon. An update waiting for Wi-Fi is on half
           the fleet and is not that. */
        with_needs: count((c) => c.needs.some((x) => x.severity !== 'info')) },
      /* How far off the prediction has been on drives it had not seen. null
         until enough of them exist, and then nothing may be claimed for it. */
      range_check: (fleet ? learned?.checks?.[fleet] : learned?.check) || null });
  }));

  app.get('/api/tesla/car', wrap(async (req, res) => {
    res.set('Cache-Control', 'private, no-store');
    const plate = String(req.query.plate || '').toUpperCase().replace(/[\s-]+/g, '');
    if (!plate) return res.status(400).json({ error: 'plate required' });
    const now = new Date(); const none = { history: [], alerts: [], services: [], warranties: [], supercharges: [], supercharge_total: null };
    const [mine] = await teslaCars(q, { fleet: FLEET(req), plate, now });
    if (!mine) {
      const conn = await connection(q);
      const [reg] = await q(`SELECT p.vin, t.vin IS NOT NULL AS was FROM (${PLATE_BY_VIN}) p LEFT JOIN tesla_vehicle t ON t.vin = p.vin WHERE p.plate = $1 ORDER BY was DESC LIMIT 1`, [plate]);
      const why = conn.status === 'never' ? conn.why : !reg ? 'We hold no VIN for this car, so it cannot be matched to Tesla.'
        : 'This car is not on the Tesla account.';
      return res.json({ car: null, why, ...none });
    }
    const { vin, car, warranties } = mine; const first = addDays(dubaiDay(now), -29);
    const [history, alerts, services, supers, [tot]] = await Promise.all([
      q(`SELECT to_char(read_at AT TIME ZONE 'Asia/Dubai', 'YYYY-MM-DD') AS day, min(battery_level) AS lo, max(battery_level) AS hi,
                min(least(tyre_fl_bar, tyre_fr_bar, tyre_rl_bar, tyre_rr_bar)) AS bar, bool_or(${HARD('r')}) AS hard, bool_or(${HARD('r').replace("'hard'", "'soft'")}) AS soft
           FROM tesla_reading r WHERE vin = $1 AND read_at >= ($2::date::timestamp AT TIME ZONE 'Asia/Dubai') GROUP BY 1 ORDER BY 1`, [vin, first]),
      q(`SELECT max(at) AS at, name, text, count(*)::int AS times FROM tesla_alert WHERE vin = $1 AND at >= ($2::date::timestamp AT TIME ZONE 'Asia/Dubai') GROUP BY name, text ORDER BY 1 DESC LIMIT 100`, [vin, first]),
      q(`SELECT s.*, (SELECT g.id FROM garage_visit g WHERE g.tesla_visit_id = s.visit_id AND g.plate = $2 AND g.voided_at IS NULL ORDER BY g.id LIMIT 1) AS garage_visit_id
           FROM tesla_service_visit s WHERE s.vin = $1 ORDER BY coalesce(s.completed_at, s.checked_in_at) DESC NULLS LAST, s.visit_id DESC`, [vin, plate]),
      q(`SELECT started_at, stopped_at, place, kwh, currency, cost_incl_vat FROM tesla_supercharge WHERE vin = $1 ORDER BY started_at DESC NULLS LAST LIMIT 200`, [vin]),
      q(`SELECT count(*)::int AS sessions, sum(kwh) AS kwh, sum(cost_incl_vat) FILTER (WHERE currency = 'AED') AS cost,
                count(*) FILTER (WHERE cost_incl_vat IS NULL OR currency IS DISTINCT FROM 'AED')::int AS cost_unknown FROM tesla_supercharge WHERE vin = $1`, [vin])]);
    return res.json({ car, why: null,
      history: history.map((h) => ({ day: h.day, battery_min: n(h.lo), battery_max: n(h.hi), tyre_min_bar: n(h.bar), warn: h.hard ? 'hard' : h.soft ? 'soft' : null })),
      alerts: alerts.map((a) => ({ at: iso(a.at), text: alertText(a.text, a.name), times: a.times })),
      services: services.map((s) => ({ visit_id: s.visit_id, at: iso(s.checked_in_at || s.completed_at), completed_at: iso(s.completed_at), place: s.place || null, status: statusText(s.status),
        work: (Array.isArray(s.work) ? s.work : []).map((w) => ({ description: w.description || null, pay_type: w.pay_type ? cap1(w.pay_type.replace(/_/g, ' ')) : null })),
        total: aed(s.total, s.currency), currency: s.currency || null, garage_visit_id: s.garage_visit_id == null ? null : Number(s.garage_visit_id) })),
      warranties: warranties.map((w) => ({ type: w.type, name: w.name || null, ...warrantyOf(w) })),
      supercharges: supers.map((s) => ({ at: iso(s.started_at), place: s.place || null, kwh: n(s.kwh), cost: aed(s.cost_incl_vat, s.currency),
        minutes: s.started_at && s.stopped_at ? Math.max(0, Math.round((new Date(s.stopped_at) - new Date(s.started_at)) / 60_000)) : null })),
      /* The known costs only, and how many sessions carry none: a total that
         left them out without saying so would read as cheap charging. */
      supercharge_total: tot.sessions ? { sessions: tot.sessions, kwh: n(tot.kwh), cost: n(tot.cost), cost_unknown: tot.cost_unknown } : null });
  }));
}
