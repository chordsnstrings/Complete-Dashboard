// Hotel (ecosine.ae) trips collector — the corporate/hotel booking channel.
// GET /api/operation-managers/report/get-trip-report?startDate=&endDate=
//   Authorization: Bearer <token>, x-domain: hotel.ecosine.ae
// Verified: returns {data:{totalTrips, trips:[...]}} with car.licenseNumber ("L-46185"),
// driver, pick/drop locations + lat/lon, totalDistance, cost, paymentMethod, status, tripZone.
import { config, normPlate } from '../config.js';
import { http } from '../http.js';
import { upsertMany, logRun, pool } from '../db.js';
import { dateChunks, iso } from '../util.js';
import { log } from '../log.js';
import { stateRow } from '../roster.js';
/* isoDay(), imported rather than re-written: it is the one reading of a day
   this codebase has agreed on, and parseLicenceDate() below needs both of its
   halves (a string passed through untouched, a Date read by its LOCAL
   components). No cycle — ledger.js imports only ../db.js and ../log.js, both
   of which this file already imports; api/day_routes.js and src/insights.js
   reach for it the same way. */
import { isoDay } from './ledger.js';
import { noteCredential, saysAuth } from '../auth_state.js';
/* The one place this codebase decides what is a credential and what is a fact.
   Imported across src/ → api/ rather than copied: src/rollup.js already reaches
   for api/custody_sql.js the same way, and a second matcher in a second file is
   a second thing nobody re-reads when the provider adds a field. No cycle —
   api/redact.js imports nothing. */
import { redactRaw } from '../../api/redact.js';

const SRC = 'hotel';


// Haversine, km. Used for the approach leg (driver start → passenger pickup).
const R_KM = 6371;
const rad = (d) => (d * Math.PI) / 180;
function haversine(aLat, aLng, bLat, bLng) {
  const dLat = rad(bLat - aLat), dLng = rad(bLng - aLng);
  const x = Math.sin(dLat / 2) ** 2 + Math.cos(rad(aLat)) * Math.cos(rad(bLat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R_KM * Math.asin(Math.sqrt(x));
}

// Straight-line distance between two reported positions, discarding the
// implausible. Understates real road distance, so treat any result as a floor
// on empty running, not a measure of it.
function legKm(aLat, aLng, bLat, bLng) {
  if ([aLat, aLng, bLat, bLng].some((v) => v == null)) return null;
  const km = haversine(Number(aLat), Number(aLng), Number(bLat), Number(bLng));
  return km > 200 || !isFinite(km) ? null : Math.round(km * 100) / 100;   // discard bad fixes
}

// The APPROACH leg: where the driver set off, to where the passenger got in.
const deadheadKm = (t) => legKm(t.driverStartLat, t.driverStartLon, t.startLat, t.startLon);

/* The RETURN leg: from the drop-off point to where the driver actually was
   when the job closed. Reported on most bookings and never stored, so every
   deadhead figure in this product has been describing half the empty running —
   and the half that is easiest to accept, because a driver being sent a few
   kilometres to a pickup is normal while being left somewhere with no return
   work is the expensive kind. */
const returnDeadheadKm = (t) => legKm(t.endLat, t.endLon, t.driverEndLat, t.driverEndLon);

/* AN END TIME HOURS PAST ANY DRIVE THE BOOKING COULD HAVE BEEN IS NOT A
   DROP-OFF (2026-12-17, the calculation audit, CAL-T2).
   ─────────────────────────────────────────────────────────────────────────
   The portal's endTime is when the booking was CLOSED, and on a drop-off or
   pick-and-drop that is the drop-off only when the driver closes it there.
   Some are left open for hours. Measured on production, November 2026,
   non-hourly bookings: p50 15.8 min for a drop-off and 23.8 for a
   pick-and-drop, while 93 drop-offs ran longer than 3 h at an average of
   13.2 h (one 114.1 h; 35.6 km and AED 153 on average) and 59
   pick-and-drops at 12.8 h (one 60 h). Stored as the drop-off, they were
   80% of the channel's on-job time: /api/supply/balance read 2,348.9 hotel
   on-job hours for 1–29 Nov, 1,880 of them from those bookings; one driver's
   on-job time was 2.7 times his normal trips', and driver_day stretched his
   day to a last drop-off of midnight on four days.

   THE RULE. A booking that is not an hourly hire keeps the portal's end
   only while the booking lasted no longer than the longer of 3 hours and
   1 hour plus its route at 40 km/h. Measured on production over June –
   December 2026, the 24 non-hourly bookings between 3 h and that limit are
   every one an intercity run — 93 to 313 km, AED 170 to 1,500 — while the
   ones beyond it average 26 to 55 km. November: 146 of 1,177 non-hourly
   bookings fall outside it, 1,958 of their 2,433 hours.

   Beyond it the end is stored as UNKNOWN (NULL), the state every reader
   already handles: the booking counts, its time on job and the waiting
   after it are left out rather than invented, and the day's span ends at
   the last drop-off that is believable. Not capped to the limit — a capped
   end is a time nobody recorded. The portal's own endTime stays in raw,
   so nothing is lost. An hourly hire is left alone: its end is the hire's
   end, and the channel files the hours booked beside it.

   sql/schema_v138.sql clears the ends already stored with the same three
   numbers; test/cal_rollups.test.mjs holds the two to each other. */
export const HOTEL_END_LIMIT = Object.freeze({ minHours: 3, slackHours: 1, kmh: 40 });
/** The longest a hotel job of `km` can believably have lasted, in hours. */
export const longestJob = (km) => { const d = Number(km) > 0 ? Number(km) : 0; return Math.max(HOTEL_END_LIMIT.minHours, HOTEL_END_LIMIT.slackHours + d / HOTEL_END_LIMIT.kmh); };
export function believableEnd({ start, end, product, km }) {
  if (end == null || end === '') return null;
  if (String(product || '').toLowerCase() === 'hourly') return end;
  const s = new Date(start).getTime(), e = new Date(end).getTime();
  if (!Number.isFinite(s) || !Number.isFinite(e)) return end;
  return (e - s) / 3600e3 > longestJob(km) ? null : end;
}

/* The provider's record, minus what should never have been written down.
   ──────────────────────────────────────────────────────────────────────────
   Measured on production 2026-09-05, with curl and NO credentials — this
   product has no user authentication, so every /api route answers a request
   with no cookie, no header and no token:

     GET /api/trip?platform=hotel&id=…  answered 200 and trip.raw.driver
     carried `password` ($2b$10$…, bcrypt cost 10), `emiratesId`
     784-YYYY-NNNNNNN-N and `notificationToken` ExponentPushToken[…] — on 12 of
     12 hotel trips sampled, and 0 of 36 uber/bolt/yango ones.

   This channel is a document store whose booking EMBEDS the whole driver
   record, so `raw: t` wrote a live login credential onto every trip it
   collected: 1,714 stored rows hold one today (sql/schema_v59.sql scrubs
   them).

   ── why this is stripped here, when the general rule is the boundary ──────
   api/redact.js's header argues the general case and it stands: `raw` is the
   audit trail this product rests on, so the stored row keeps what the provider
   sent and api/trip_routes.js decides what leaves. This is the exception that
   file names in as many words — a bcrypt hash and a push token are not
   evidence about a ride and should never have been written at all. A boundary
   holds only for the routes that call it; the next route added next year will
   not remember to, and a value that was never stored cannot leak from one.

   ── what it takes, measured on the live record ───────────────────────────
   Exactly four paths: driver.password, driver.emiratesId,
   driver.notificationToken and car.licenseNumber. The fourth is a false
   positive on the key NAME — it holds the plate, "L-46185", not a driving
   licence — and it costs no fact anybody can lose: the plate is a column on
   this same row (normPlate above) and the Emirates ID is a column on
   driver_compliance, both written from `t` a few lines below and unaffected by
   what `raw` keeps. driver.driverLicense is NOT matched by the rule and stays,
   so the licence numbers /api/compliance/drivers prints are untouched. The two
   paths that map to no column are precisely the two that must not exist here.

   ── and the row says what it lost ────────────────────────────────────────
   A field silently missing from `raw` is indistinguishable from a field the
   provider never sent, and telling those two apart is this product's central
   claim. So the removed paths go back on the record under a key no provider
   owns, and /api/trip reports the same thing at the boundary as
   `raw_redacted`. */
function storableRaw(t) {
  const { value, removed } = redactRaw(t);
  return removed.length ? { ...value, _redacted: removed } : value;
}

/* Hotel licence dates arrive as "1/1/26" or "01/01/2026" — day-first, two- or
   four-digit year. That is the live shape: measured on production 2026-09-02,
   /api/schema/raw-values?table=trip&platform=hotel&key=driver returns 19
   distinct driver records for June–September and every one of them carries
   licenseExpireDate "1/1/26", which is why all 94 dated hotel licences on
   /api/compliance/drivers read 2026-01-01. The regex arm is what production
   takes; the fallback is what a change of provider format falls into. */
function parseLicenceDate(v) {
  if (!v) return null;
  const s = String(v).trim();
  const m = s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2,4})$/);
  if (!m) {
    /* Free text this parser does not recognise, handed to the JS Date parser —
       and WHICH CLOCK that parser used depends on the shape of the text, which
       is what made the single toISOString() here wrong. Measured:

         TZ=Asia/Dubai   new Date('Jan 1 2026').toISOString().slice(0,10)
                           → '2025-12-31'
         TZ=America/New_York
                         new Date('2026-01-01') read by local components
                           → '2025-12-31'

       A non-ISO date-only string ('Jan 1 2026', '1 Jan 2026', '2026/01/01') is
       parsed at LOCAL midnight, which east of UTC is the previous day in UTC —
       so a licence expiring on the 1st was stored as having expired on 31
       December, a day of false "expired" on a page that tells an operator to
       stand a driver down. That is the same trap as the pg DATE in
       src/sources/ledger.js, and isoDay()'s local-component reading is its fix.

       But that reading is not right for the other shape: 'YYYY-MM-DD' and
       'YYYY-MM-DDTHH:MM:SSZ' are parsed as UTC, so reading them locally under
       any zone WEST of UTC — a developer's laptop, a US-region container —
       loses a day in the other direction. Neither clock is right for both, so
       the shape decides: ISO text already carries its day and is taken as
       text, with no clock touching it at all. */
    if (/^\d{4}-\d{2}-\d{2}/.test(s)) return isoDay(s);
    const d = new Date(s);
    return isNaN(d) ? null : isoDay(d);
  }
  let [, dd, mm, yy] = m;
  if (yy.length === 2) yy = String(2000 + Number(yy));
  /* toISOString() is correct on THIS arm and should stay. The string being
     parsed is one we just built in ISO date-only form, which JS parses as UTC
     midnight, so the UTC day it prints back is the day that was written — no
     local clock is involved, and the answer is the same under Asia/Dubai, UTC
     and America/New_York (measured).

     What the round trip does NOT do is check the calendar: measured, "31/02/2026"
     comes back 2026-03-03 rather than null, because Date rolls an impossible day
     over. That is a data-quality gap, not a clock one, and it is left exactly as
     it was — this edit changes nothing on the arm production actually takes. */
  const d = new Date(`${yy}-${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}`);
  return isNaN(d) ? null : d.toISOString().slice(0, 10);
}

/* Exported for test/hotel_licence_date.test.mjs, which drives the shapes above
   under a non-Dubai process timezone as well as under Dubai — a fix for a
   clock that is only ever exercised on one clock is not tested. */
export { parseLicenceDate };

/* The property list, fetched once per run.
   This used to keep the name and throw the rest away. The rest turns out to
   decide whether a whole category of finding means anything: each property
   carries `tripApprovalRequired`, and without it the leakage report "charged
   with no authorisation on file" fired on 1,095 of 1,254 bookings, because most
   properties do not use the approval workflow at all. */
const hotelNames = new Map();
/* ── which statuses are the CREDENTIAL's fault ────────────────────────────
   Both guards here were `status >= 400`, and src/http.js retries 429/500/502/
   503/504 four times before returning — so a persistent gateway error, or a
   404 from a path that moved, painted HOTEL_TOKEN red and sent somebody to
   re-issue a bearer that was never refused. Only an authorization answer is an
   authorization verdict; everything else is a source error with its own
   message. The same discrimination uber.js and uber_fleet.js already apply. */
const isAuthStatus = (status, data) => status === 401 || status === 403
  || saysAuth(data?.message || data?.error || '');

async function loadHotels(c) {
  try {
    const { data, status } = await http(`${c.base}/api/operation-managers/hotels`, {
      timeoutMs: 30000, headers: { authorization: `Bearer ${c.token}`, 'x-domain': c.domain },
    });
    /* The same swallow, one function above the one that mattered: a 401 body is
       an object, `.filter` is not a function on it, and the TypeError landed in
       the catch below as "hotel list failed" — a warning about this code rather
       than about the credential, on a run that then reported ok with no
       property names. */
    if (status && status >= 400) {
      if (isAuthStatus(status, data)) {
        await noteCredential(pool, { provider: SRC, fleet: c.fleet || '*',
          credential: c.cred || 'HOTEL_TOKEN', state: 'invalid', surface: 'hotels',
          detail: `HTTP ${status}` });
      }
      throw new Error(`hotel property list refused: HTTP ${status}`);
    }
    const list = (Array.isArray(data?.data) ? data.data : Array.isArray(data) ? data : [])
      .filter((h) => h?._id);
    for (const h of list) hotelNames.set(h._id, h.name || null);
    if (list.length) {
      await upsertMany('partner', list.map((h) => ({
        platform: SRC, partner_id: h._id, name: h.name || null,
        active: h.active == null ? null : !!h.active,
        address: h.address || null, phone: h.phone || null,
        approval_required: h.tripApprovalRequired == null ? null : !!h.tripApprovalRequired,
        purpose_required: h.tripPurposeRequired == null ? null : !!h.tripPurposeRequired,
        editable_amount: h.canEditAmountOfTrip == null ? null : !!h.canEditAmountOfTrip,
        raw: h,
      })), ['platform', 'partner_id']);
      log.info(SRC, 'properties', { n: list.length,
        approval_required: list.filter((h) => h.tripApprovalRequired).length });
    }
  } catch (e) { log.warn(SRC, 'hotel list failed', { err: String(e).slice(0, 80) }); }
}

/* Every fleet's hotel account in turn — see config.hotels for why Egari has
   its own and what reconcile does while it is unset. An account without a
   token or an x-domain is skipped with a warning, never guessed. */
export async function collect(args) {
  for (const c of config.hotels) {
    if (args?.fleet && args.fleet !== c.fleet) continue;   // a run narrowed to one fleet (src/run.js)
    if (!c.token || !c.domain) {
      log.warn(SRC, `no ${c.cred}${c.token ? ' x-domain' : ''} — ${c.fleet} hotel skipping`);
      continue;
    }
    await collectAccount(c, args);
  }
}

async function collectAccount(c, { from, to, mode }) {
  /* `total` lived inside the try, so the catch's rows_written: total threw a
     ReferenceError of its own and the error run was never logged. */
  let total = 0;
  try {
    await loadHotels(c);          // property names, so partner trips carry a label
    const chunks = [];
    for (const [s, e] of dateChunks(from, to, 31)) {
      const chunk = { from: iso(s), to: iso(e), rows: 0, error: null };
      chunks.push(chunk);
      let trips = [];
      try {
        const url = `${c.base}/api/operation-managers/report/get-trip-report?startDate=${iso(s)}&endDate=${iso(e)}`;
        const { data, status } = await http(url, {
          timeoutMs: 120000,
          headers: { authorization: `Bearer ${c.token}`, 'x-domain': c.domain },
        });
        /* http() resolves whatever the status, and this read `data?.data?.trips
           || []` — so an expired bearer produced zero trips for a month, which
           is indistinguishable from a month in which the corporate channel
           carried nobody. The window has to refuse rather than answer empty,
           and the credential has to be named where an operator looks for it. */
        if (status && status >= 400) {
          if (isAuthStatus(status, data)) {
            await noteCredential(pool, { provider: SRC, fleet: c.fleet || '*',
              credential: c.cred || 'HOTEL_TOKEN', state: 'invalid', surface: 'get-trip-report',
              detail: `HTTP ${status}` });
          }
          throw new Error(`hotel trip report refused: HTTP ${status}`
            + (isAuthStatus(status, data)
              ? ` — the ${c.fleet} corporate portal bearer (${c.cred}) is no longer accepted` : ''));
        }
        /* The bearer answered, so say so. HOTEL_TOKEN had no 'ok' writer
           anywhere in this file and no entry in src/credcheck.js's BY_KEY, so
           one bad gateway minute left it red for ever. */
        await noteCredential(pool, { provider: SRC, fleet: c.fleet || '*',
          credential: c.cred || 'HOTEL_TOKEN', state: 'ok', surface: 'get-trip-report', detail: null });
        trips = data?.data?.trips || [];
        /* The response counts its own trips, and nothing ever compared it with
           what arrived. A truncated window is otherwise indistinguishable from
           a quiet one — the failure this whole sweep is about. */
        const declared = Number(data?.data?.totalTrips);
        if (Number.isFinite(declared) && declared > trips.length) {
          log.warn(SRC, 'trip report returned fewer trips than it declared', {
            fleet: c.fleet, declared, received: trips.length,
            hint: 'this endpoint may page, or the 31-day window may be over its limit' });
        }
      } catch (err) {
        // One window failing must not abandon the rest — and must not be
        // invisible either. A run that skipped a month while succeeding on the
        // others is exactly the shape that hides a gap.
        chunk.error = String(err).slice(0, 300);
        log.error(SRC, `trip window ${iso(s)}..${iso(e)} FAILED`, { err: chunk.error });
        continue;
      }
      const rows = trips.map((t) => ({
        platform: SRC, external_id: t._id, fleet_id: c.fleet,
        plate: normPlate(t.car?.licenseNumber),
        driver_ext_id: t.driver?._id,
        driver_name: [t.driver?.firstName, t.driver?.lastName].filter((x) => x && x !== '.').join(' ').trim() || null,
        requested_at: t.startTime,
        /* NULL where the booking was left open past any drive it could have
           been (believableEnd above, CAL-T2); raw keeps endTime. */
        ended_at: believableEnd({ start: t.startTime, end: t.endTime, product: t.type, km: t.totalDistance }),
        pickup_addr: t.pickLocation, pickup_lat: t.startLat, pickup_lng: t.startLon,
        dropoff_addr: t.dropOffLocation, dropoff_lat: t.endLat, dropoff_lng: t.endLon,
        distance_km: t.totalDistance,
        status: t.status === 'finished' ? 'completed' : t.status,
        product: t.type || 'hotel', payment_type: t.paymentMethod,
        price: t.cost ?? t.computedPrice ?? null, currency: 'AED',
        // Hotel is the only source that records where the driver started FROM, so it is
        // the only place we can measure the unpaid approach leg honestly.
        deadhead_km: deadheadKm(t),
        return_deadhead_km: returnDeadheadKm(t),
        /* `cost` on this report is the charge for the ride, not what the ride
           cost us to deliver — it is the same number as `price`, and storing it
           in both columns produced a gross margin of exactly zero on every
           property across a full year of live data. There is one money figure
           on this channel; it is recorded once. A real cost only exists where
           the API also returns computedPrice, which across 1,254 bookings it
           never has. */
        cost: (t.computedPrice != null && t.cost != null) ? Number(t.cost) : null,
        margin: (t.computedPrice != null && t.cost != null) ? Number(t.computedPrice) - Number(t.cost) : null,
        hours: t.hours ?? null,
        zone: t.tripZone || null,
        partner_id: t.hotel || null,
        partner_name: hotelNames.get(t.hotel) || null,
        is_scheduled: !!t.isScheduled,
        is_missing: !!t.isMissingTrip,
        driver_own: !!t.driverOwnTrip,
        authorized: t.operatorApproval != null ? String(t.operatorApproval) : (t.authorization != null ? String(t.authorization) : null),
        // The booking as the provider sent it, less the driver's credentials —
        // see storableRaw() above for what comes out and why it is the one
        // thing stripped on the way IN rather than at the boundary.
        raw: storableRaw(t),
      })).filter((r) => r.external_id && r.requested_at);
      /* One booking, one fleet. Two accounts now write the same table, and a
         token pasted into the wrong slot (or a tenant that ignored x-domain)
         would hand one fleet's bookings to the other's pass; the upsert on
         (platform, external_id) would then refile them. A booking already stored under another fleet is
         dropped here and counted, never relabelled. */
      const { rows: taken } = rows.length ? await pool.query(
        `SELECT external_id FROM trip WHERE platform = $1 AND external_id = ANY($2) AND fleet_id IS DISTINCT FROM $3`,
        [SRC, rows.map((r) => r.external_id), c.fleet]) : { rows: [] };
      const other = new Set(taken.map((r) => r.external_id));
      if (other.size) {
        log.warn(SRC, `${c.fleet}: ${other.size} of ${rows.length} bookings are another fleet's — not refiled`,
          { domain: c.domain });
        chunk.other_fleet = other.size;
      }
      const mine = other.size ? rows.filter((r) => !other.has(r.external_id)) : rows;
      if (mine.length) total += await upsertMany('trip', mine, ['platform', 'external_id']);
      chunk.rows = mine.length;

      // Driver licence expiry rides along on every trip record — the only place we get it.
      const seen = new Map();
      for (const t of trips.filter((x) => !other.has(x._id))) {
        const d = t.driver; if (!d?._id || seen.has(d._id)) continue;
        seen.set(d._id, {
          platform: SRC, driver_ext_id: d._id, fleet_id: c.fleet,
          full_name: [d.firstName, d.lastName].filter((x) => x && x !== '.').join(' ').trim() || null,
          phone: d.phone || null, emirates_id: d.emiratesId || null,
          licence_no: d.driverLicense || null, licence_expires: parseLicenceDate(d.licenseExpireDate),
          state: d.currentStatus || (d.active ? 'active' : 'inactive'),
          device_brand: d.device?.brand || null, device_model: d.device?.model || null,
          // `password` is a bcrypt hash the API returns unasked; never persist it.
          raw: { role: d.role, active: d.active },
        });
      }
      if (seen.size) {
        await upsertMany('driver_compliance', [...seen.values()], ['platform', 'driver_ext_id']);
        // The same standing, in the one place every platform's version of it
        // can be compared.
        await upsertMany('driver_platform_state', [...seen.values()].map((d) => stateRow({
          platform: SRC, driverExtId: d.driver_ext_id, fleetId: d.fleet_id,
          name: d.full_name, rawState: d.state, raw: { licence_expires: d.licence_expires },
        })), ['platform', 'driver_ext_id']);
      }
      log.info(SRC, `trips ${iso(s)}..${iso(e)}`, { rows: rows.length });
    }
    await logRun({ source: SRC, fleet_id: c.fleet, mode, window_start: from, window_end: to,
      rows_written: total, chunks });
  } catch (e) {
    /* rows_written, not 0. src/db.js stores `run.rows_written || 0`, so
       omitting it told the status page that a run which had already written
       and committed rows wrote none. What landed, landed. */
    await logRun({ source: SRC, fleet_id: c.fleet, mode, window_start: from, window_end: to,
      status: 'error', rows_written: total, error: String(e) });
    log.error(SRC, 'failed', { err: String(e) });
  }
}
