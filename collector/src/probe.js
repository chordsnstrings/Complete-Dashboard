/* What each provider actually sends.
   ──────────────────────────────────────────────────────────────────────────
   Every collector in this repo maps a chosen subset of a response into
   columns, and drops the rest at the door. Six months later "does Uber tell us
   whether a trip was corporate?" cannot be answered from the code, because the
   code only describes what somebody decided to keep.

   For rows we persist, /api/schema/raw-fields answers that from the stored
   payload. For the surfaces we call and do NOT persist — a driver roster, a
   ledger page, a vehicle list, a property list — there has never been anything
   to inspect at all. This closes that gap.

   Three rules make it safe to run on a schedule:

   1. Every surface below is one the collectors already call, with the same
      credentials and the same read-only verb. Nothing here discovers new
      endpoints by guessing at names, and there is no pass-through of a
      caller-supplied URL, so it cannot be turned into a proxy onto the fleet's
      credentials.
   2. The window is deliberately tiny — a few days — because the question is
      what the shape is, not what the numbers are.
   3. Responses are reduced to SHAPE before anything is stored. Field names,
      fill rates, and sample values ONLY for fields narrow enough to be a
      dimension. A field with many distinct values is an identifier, an address
      or free text, and its contents never leave this module.
   4. And a NARROW field is not automatically a safe one. Narrow cardinality is
      exactly what makes a credential cheap to guess, so a secret-shaped key
      has its sample suppressed however few distinct values it has. Measured on
      production 2026-09-05 with curl and no credentials: /api/probe/results
      answers anonymously off this table, and the same sampler behind
      /api/schema/raw-values returned bcrypt hashes — $2b$10$…, Emirates IDs
      and ExponentPushToken[…] — outright. What a probe records today, an
      unauthenticated GET serves tomorrow. */

import { config, loadSettings } from './config.js';
import { http, qs } from './http.js';
import { upsert } from './db.js';
import { uberOAuthToken, uberWebHeaders, UBER_WEB_HOST, forgetUberTokens } from './auth/uber.js';
import { fiToken } from './sources/bolt.js';
import { dotDate, iso, daysAgo } from './util.js';
import { log } from './log.js';
import { probeEarnerWindow } from './sources/uber.js';
import { probeTransactions, TXN_COLS, TXN_ALIASES } from './sources/uber_transactions.js';
import { YANGO_SURFACES, consoleGate } from './sources/yango.js';
import { isErrorOnly, notInColumn } from './provider_fields.js';
/* Whether a FIELD NAME is one whose values must not be sampled. api/redact.js
   is the single authority on that line and on why phone and email stay the
   right side of it; this module asks it rather than growing a second opinion,
   the way api/server.js's raw-value sampler does. Imported across src/ → api/
   like src/rollup.js reaches api/custody_sql.js. */
import { secretField } from '../api/redact.js';
import { createHash } from 'node:crypto';

const SRC = 'probe';
const MAX_VALUES = 12;

/* What a suppressed sample says instead of a value.
   ──────────────────────────────────────────────────────────────────────────
   A string rather than an empty list, because api/public/providers.js renders
   `values: null` as "wide — an identifier or free text, contents not
   recorded", which would be a plain untruth about a two-value password field.
   One chip, in the renderer the page already has, saying the thing that is
   actually true — the same trade /api/schema/raw-values makes when it returns
   value "(withheld)" with a reason beside it. */
const WITHHELD = '(withheld — a credential or an identity document by name)';
const WITHHELD_REASON = 'This field\'s NAME marks it as a credential or an identity document '
  + '(api/redact.js), so the probe records how many distinct values it saw and never what they '
  + 'were. The count is real and unredacted: it is what answers "is this a dimension worth a '
  + 'column, or an identifier?", and it answers it without printing anything.';

/* Reduce any JSON to a description of its shape. */
export function describe(records, { maxValues = MAX_VALUES } = {}) {
  const rows = Array.isArray(records) ? records : [records];
  const fields = new Map();
  const walk = (obj, prefix = '', depth = 0) => {
    if (obj == null || typeof obj !== 'object' || depth > 3) return;
    for (const [k, v] of Object.entries(obj)) {
      const path = prefix ? `${prefix}.${k}` : k;
      if (v && typeof v === 'object' && !Array.isArray(v)) { walk(v, path, depth + 1); continue; }
      /* Judged on the LEAF, which is the key the provider actually chose —
         `driver.password` is a password however deep it sits, and that is the
         rule SECRET_KEY states: "matched against the KEY, at any depth".
         Judged once, when the field is first seen, because the answer is a
         property of the name and not of the row. */
      const f = fields.get(path)
        || { key: path, present: 0, filled: 0, values: new Set(), all: new Set(), type: null,
          secret: secretField(k) };
      f.present++;
      if (v !== null && v !== '' && !(Array.isArray(v) && !v.length)) f.filled++;
      f.type = f.type || (Array.isArray(v) ? 'array' : typeof v);
      if (!Array.isArray(v)) {
        const val = String(v).slice(0, 48);
        /* Two counters, because they answer different questions. `values` is
           the SAMPLE the page may print and stays capped — a field with many
           distinct values is an identifier or free text and its contents never
           leave this module. `all` is the COUNT, and a count is not contents.

           They were one set, capped at maxValues + 2, so distinct_seen
           saturated at exactly 14 for every wide field in the corpus: the page
           reported "14 distinct" for a trip uuid, a plate, a driver name and a
           timestamp alike, and 14 was never once the real answer. Bounded by
           the 300-row sample below, so an uncapped count is at most 300. */
        if (f.secret) {
          /* The count, from something that is not the value. A secret is
             counted by the DIGEST of what was seen, so the distinct total
             stays exact — a sha256 of a 48-character sample collides with
             nothing — while the value itself is never held in a structure some
             later edit could decide to report. `values` here has always been
             the set the row prints; `all` has always been a counter that never
             leaves this function, and this keeps that true by construction
             rather than by everyone remembering it. */
          f.all.add(createHash('sha256').update(val).digest('hex'));
        } else {
          if (f.values.size <= maxValues + 1) f.values.add(val);
          f.all.add(val);
        }
      }
      fields.set(path, f);
    }
  };
  const sample = rows.slice(0, 300);
  sample.forEach((r) => walk(r));
  return [...fields.values()].map((f) => {
    const row = {
      key: f.key, type: f.type,
      fill_pct: f.present ? Math.round((f.filled / f.present) * 100) : 0,
      distinct_seen: f.all.size,
      // True where every row in the sample carried a different value, so the
      // count is a floor rather than the field's real cardinality.
      distinct_capped: f.all.size >= sample.length && sample.length > 0,
      values: f.all.size <= maxValues ? [...f.values] : null,
    };
    /* A field with nothing withheld is byte-identical to what this function
       returned before, so no surface grows a caveat it has not earned — the
       same rule /api/schema/raw-values follows for a row it did not touch.
       And a withheld field says so IN the row rather than by having an empty
       one: "the probe would not print this" and "the provider sent nothing"
       are different facts and the page has to be able to tell them apart. */
    if (!f.secret) return row;
    return { ...row, values: [WITHHELD], values_withheld: true,
      values_withheld_reason: WITHHELD_REASON };
  }).sort((a, b) => b.fill_pct - a.fill_pct || a.key.localeCompare(b.key));
}

/* A payload whose ONLY keys are error keys is a refusal, whatever the HTTP
   status said. FMS answers `{"error":"Authentication failed"}` with a 200, and
   the probe recorded {ok:true, record_count:0, top_keys:["error"]} — then
   offered "error" as an unmapped field we could keep, which reads as "the
   provider sends a field we are not storing" rather than "the provider will
   not talk to us". */
const ERROR_KEYS = new Set(['error', 'message', 'errormessage', 'fault', 'errors', 'status_message']);
export function payloadError(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return null;
  const keys = Object.keys(data);
  /* Bolt's refusal is {code: 503, error_hint: "COMPANIES_NOT_ALLOWED", message:
     "NOT_AUTHORIZED"} in a 200, and `code` and `error_hint` were not on the
     list: Ecosine's two Bolt endpoints were stored as answering, with 0 records
     and three fields nobody keeps, on production, 2026-12-25. isErrorOnly is the
     one rule, shared with the page, in src/provider_fields.js. A zero code is
     Bolt's own word for success. */
  if (!keys.length || !(keys.every((k) => ERROR_KEYS.has(norm(k))) || isErrorOnly(keys))) return null;
  if (keys.some((k) => /^(status|error)?code$/.test(norm(k)) && Number(data[k]) === 0)) return null;
  const said = keys.map((k) => String(data[k])).filter((v) => v && v !== 'null').join('; ');
  return said ? said.slice(0, 300) : null;
}

/* A gateway that rejects the REQUEST, in a 200, with an array that looks like
   data. Bolt's fleet-integration gateway answers a malformed call with
   `{code, message, validation_errors:[{property:"company_ids", error:"Is not
   array"}]}`; every other refusal shape in this file is caught by
   payloadError or by the HTTP status, and this one is caught by neither. It is
   named explicitly rather than generalised, because "an array whose objects
   carry an `error` key" would also swallow a genuine payload that happens to
   report per-row errors. */
export function validationRefusal(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return null;
  const v = data.validation_errors ?? data.validationErrors;
  if (!Array.isArray(v) || !v.length) return null;
  const said = v.map((e) => (e && typeof e === 'object'
    ? `${e.property ?? e.field ?? '?'}: ${e.error ?? e.message ?? '?'}`
    : String(e))).join('; ');
  return `the request was rejected before it was run — ${said}`.slice(0, 300);
}

/* Find the first array of objects in a response — providers wrap their lists
   under whatever key they like, and the shape is what matters. */
export function firstList(data) {
  if (Array.isArray(data)) return data;
  if (!data || typeof data !== 'object') return null;
  for (const v of Object.values(data)) {
    if (Array.isArray(v) && v.length && typeof v[0] === 'object') return v;
  }
  for (const v of Object.values(data)) {
    if (v && typeof v === 'object') { const inner = firstList(v); if (inner) return inner; }
  }
  return null;
}

/* Which of a surface's fields have no column on our side.
   ──────────────────────────────────────────────────────────────────────────
   Name-matching alone is not good enough here, and the first live pass proved
   it: FMS sends "Start Location", "StartLat", "Total Travel Distance" and
   "Trip Duration", every one of which the collector maps — to pickup_addr,
   pickup_lat, distance_km and duration_s. All twelve came back flagged as "not
   kept", which makes the single most useful column on the page worthless.

   So each surface declares its own aliases. A field is unmapped only when it
   matches no column name AND no declared alias. A false "unmapped" costs a
   reader's glance; a false "mapped" hides a field forever, so where the two
   trade off this still errs toward flagging. */
export const norm = (k) => String(k).toLowerCase().replace(/[^a-z0-9]/g, '');

export function unmappedAgainst(fields, columns, aliases = {}) {
  const have = new Set(columns.map(norm));
  const aliased = new Set(Object.keys(aliases).map(norm));
  return fields.filter((f) => {
    if (!f.fill_pct) return false;
    const leaf = norm(f.key.split('.').pop());
    const full = norm(f.key);
    return !have.has(leaf) && !have.has(full) && !aliased.has(leaf) && !aliased.has(full);
  }).map((f) => f.key);
}

// The columns each surface's data would land in, so "unmapped" means something.
const TRIP_COLS = ['platform', 'external_id', 'fleet_id', 'plate', 'driver_ext_id', 'driver_name',
  'requested_at', 'ended_at', 'pickup_addr', 'pickup_lat', 'pickup_lng', 'dropoff_addr', 'dropoff_lat',
  'dropoff_lng', 'distance_km', 'duration_s', 'status', 'product', 'payment_type', 'seat_count',
  'price', 'currency', 'deadhead_km', 'cost', 'margin', 'hours', 'zone', 'partner_id', 'partner_name',
  'is_scheduled', 'is_missing', 'driver_own', 'authorized', 'service_type', 'vehicle_ext_id'];
const DRIVER_COLS = ['platform', 'driver_ext_id', 'fleet_id', 'full_name', 'phone', 'emirates_id',
  'licence_no', 'licence_expires', 'state', 'device_brand', 'device_model', 'rating',
  'acceptance_rate', 'cancellation_rate', 'completion_rate', 'trips', 'earnings'];
const VEHICLE_COLS = ['platform', 'vehicle_ext_id', 'plate', 'fleet_id', 'make', 'model', 'year',
  'colour', 'colour_hex', 'vin', 'image_url', 'owner_ext_id', 'assigned_driver_ext_id', 'compliance_status'];

/* ── the surfaces ─────────────────────────────────────────────────────────
   Each is a call one of the collectors already makes. `cols` names the table
   its data lands in, so the probe can report what the provider sends that we
   have nowhere to put. */

/* What each provider's oddly-named fields actually land in. Written from the
   collector's own mapping, so if a collector stops mapping a field the alias
   here is what makes the probe say so. */
const FMS_TRIP_ALIASES = {
  'Plate No': 'plate', 'Start Time': 'requested_at', 'End Time': 'ended_at',
  'Start Location': 'pickup_addr', 'End Location': 'dropoff_addr',
  StartLat: 'pickup_lat', StartLon: 'pickup_lng', EndLat: 'dropoff_lat', EndLon: 'dropoff_lng',
  'Total Travel Distance': 'distance_km', 'Trip Duration': 'duration_s',
  'Seat Count': 'seat_count', Slno: 'external_id',
};
const HOTEL_TRIP_ALIASES = {
  _id: 'external_id', startTime: 'requested_at', endTime: 'ended_at',
  pickLocation: 'pickup_addr', dropOffLocation: 'dropoff_addr',
  startLat: 'pickup_lat', startLon: 'pickup_lng', endLat: 'dropoff_lat', endLon: 'dropoff_lng',
  totalDistance: 'distance_km', paymentMethod: 'payment_type', type: 'product',
  tripZone: 'zone', isScheduled: 'is_scheduled', isMissingTrip: 'is_missing',
  driverOwnTrip: 'driver_own', hotel: 'partner_id',
  'car.licenseNumber': 'plate', 'driver._id': 'driver_ext_id', 'driver.firstName': 'driver_name',
  'driver.lastName': 'driver_name', driverStartLat: 'deadhead_km', driverStartLon: 'deadhead_km',
};
const YANGO_TRIP_ALIASES = {
  id: 'external_id', car_license_number: 'plate', driver_id: 'driver_ext_id',
  driver_full_name: 'driver_name', booked_at: 'requested_at', ended_at: 'ended_at',
  address_from: 'pickup_addr', address_to: 'dropoff_addr', mileage: 'distance_km',
  category: 'product', payment_method: 'payment_type', currency_code: 'currency',
  /* fleet-api.yango.tech nests what the console kept flat — the table at the
     head of src/sources/yango.js — and the probe now asks that host. */
  'driver_profile.id': 'driver_ext_id', 'driver_profile.name': 'driver_name',
  'car.callsign': 'plate', 'car.license.number': 'plate',
  'address_from.address': 'pickup_addr', 'route_points.address': 'dropoff_addr',
};
const BOLT_DRIVER_ALIASES = {
  driver_uuid: 'driver_ext_id', first_name: 'full_name', last_name: 'full_name',
  phone: 'phone', state: 'state',
};
/* Bolt's fleet-integration getFleetOrders, mapped the way src/sources/bolt_orders.js
   does in orderFacts, orderTripRow and fiOrderRow. Matched on the LEAF name, so
   `order_price.ride_price` is found by `ride_price`. order_stops is an array
   the shape sampler does not descend into; its pickup/dropoff coordinates are
   what fill pickup_lat … dropoff_lng. driver_phone is deliberately absent —
   the collector drops it before storing anything. */
const BOLT_ORDER_ALIASES = {
  order_reference: 'order_reference', order_created_timestamp: 'requested_at',
  driver_uuid: 'driver_ext_id', partner_uuid: 'partner_uuid', driver_name: 'driver_name',
  vehicle_license_plate: 'plate', pickup_address: 'pickup_addr', destination_address: 'dropoff_addr',
  order_stops: 'pickup_lat', order_status: 'status', payment_method: 'payment_type',
  'category_info.name': 'product', ride_distance: 'distance_km', is_scheduled: 'is_scheduled',
  order_drop_off_timestamp: 'ended_at', order_finished_timestamp: 'ended_at',
  order_pickup_timestamp: 'duration_s', ride_price: 'price',
  commission: 'commission', net_earnings: 'net_earnings',
};
/* bolt_fi_order's own columns (sql/schema_v116.sql): where the per-ride money
   and Bolt's order id are kept, which no trip column holds. */
const BOLT_FI_ORDER_COLS = ['order_reference', 'partner_uuid', 'ride_price', 'commission', 'net_earnings'];
/* Uber's trip export names every column in English prose, so norm() — which
   strips non-alphanumerics and compares against information_schema — can never
   match "Trip request time" to requested_at. /api/schema/raw-fields did
   exactly that comparison and reported THIRTEEN of Uber's fifteen fields as
   "RAW ONLY", including Trip UUID, Number plate, Driver UUID, Trip distance,
   Trip request time, Trip drop-off time, Trip status, both addresses and
   Product type — every one of which the collector maps. The single most useful
   column on the Data sources page said the opposite of the truth. */
const UBER_TRIP_ALIASES = {
  'Trip UUID': 'external_id', 'Trip ID': 'external_id',
  'Number plate': 'plate', 'Vehicle plate': 'plate', 'License plate': 'plate',
  'Driver UUID': 'driver_ext_id', 'Driver ID': 'driver_ext_id',
  'Driver First Name': 'driver_name', 'Driver Last Name': 'driver_name',
  'Driver name': 'driver_name',
  'Trip request time': 'requested_at', 'Request time': 'requested_at',
  'Trip drop-off time': 'ended_at', 'Drop-off time': 'ended_at',
  'Trip distance': 'distance_km', 'Distance (km)': 'distance_km',
  'Trip duration': 'duration_s', 'Trip Duration': 'duration_s',
  'Trip status': 'status', 'Product type': 'product',
  'Pick-up address': 'pickup_addr', 'Drop-off address': 'dropoff_addr',
  'Payment type': 'payment_type', 'Organization': 'fleet_id',
  'Vehicle UUID': 'vehicle_ext_id',
};

/* The alias tables, by the shape they describe, so a reader OTHER than the
   probe can use them. /api/schema/raw-fields answers the same question about
   the same payloads — "what does this provider send that we have nowhere to
   put" — and was matching on names alone, so it disagreed with the probe about
   thirteen Uber fields. One table, two readers. */
export const RAW_ALIASES = {
  trip: {
    uber: UBER_TRIP_ALIASES, fms: FMS_TRIP_ALIASES,
    hotel: HOTEL_TRIP_ALIASES, yango: YANGO_TRIP_ALIASES,
  },
  driver_performance: { bolt: BOLT_DRIVER_ALIASES, yango: {} },
  alert: { fms: { 'Plate No': 'plate', 'Alert Name': 'alert_type',
    'Alert Date Time': 'occurred_at', Slno: 'external_id' } },
  telemetry_snapshot: { cabman: { VehicleID: 'plate', gmt: 'captured_at', state: 'ignition',
    SeatSensorValue: 'seat_occupied', Status: 'status' } },
  vehicle_profile: {},
};

/* Is this Uber API client approved for the per-driver cash block? (2026-11-16)
   ──────────────────────────────────────────────────────────────────────────
   Uber documents POST /v1/vehicle-suppliers/cash-block-action, on scope
   vehicle_suppliers.cash_block.write, and POST
   /v1/vehicle-suppliers/query-cash-block-actions, on ….cash_block.read: a fleet
   can stop or allow cash trips for named drivers. The operator asked whether
   Uber has approved either for us, checked through production — the only
   place the two fleets' client secrets exist.

   What this asks, and what it does not:
   - ONE token grant per scope, with the same client, the same grant and the
     same token endpoint every Uber collector already uses — only the scope
     differs. It calls neither cash-block endpoint: approval is a property of
     the grant, and an endpoint call adds nothing but risk.
   - Each scope alone, because a request naming both is refused whole when
     either is missing, and "which one" is the answer.
   - The token itself is never kept, logged or returned. A record says which
     scope was asked, whether it was granted, and Uber's short error code.

   Reading the answer. "yes" is conclusive. "no" with invalid_scope means this
   client cannot be granted the scope by client_credentials — and Uber's page
   marks both endpoints "Authorization Code", so a client Uber HAS approved for
   the browser-consent flow may still answer "no" here. That caveat travels
   with the row (its note) rather than living only in this comment. Some OAuth
   servers issue a token and silently drop a scope instead of refusing, so
   "granted" is read off the scope list the token came back with, never off
   the bare fact that a token was issued.

   A check that WAS issued a token calls forgetUberTokens(): Uber does not
   document whether a new client-credentials token retires the older ones,
   and nothing recovers a retired cached token from a 401. */
export const CASH_BLOCK_SCOPES = ['vehicle_suppliers.cash_block.read', 'vehicle_suppliers.cash_block.write'];
export async function cashScopeCheck(oauth, opts = {}) {
  const httpImpl = opts.httpImpl || http;
  const forget = opts.forget || forgetUberTokens;
  const tokenUrl = opts.tokenUrl || config.uber.oauth.tokenUrl;
  const data = [];
  let issued = false;
  for (const scope of CASH_BLOCK_SCOPES) {
    const body = new URLSearchParams({ client_id: oauth.clientId, client_secret: oauth.clientSecret,
      grant_type: 'client_credentials', scope }).toString();
    let r;
    try {
      r = await httpImpl(tokenUrl, { method: 'POST', body, timeoutMs: 30000, retries: 0,
        headers: { 'content-type': 'application/x-www-form-urlencoded' } });
    } catch (e) {
      data.push({ asked: scope, granted: 'unknown', uber_said: String(e?.message || e).slice(0, 48) });
      continue;
    }
    const d = r?.data || {};
    if (d.access_token) {
      issued = true;
      const listed = typeof d.scope === 'string' ? d.scope.split(/\s+/) : null;
      data.push({ asked: scope,
        granted: listed ? (listed.includes(scope) ? 'yes' : 'no') : 'unknown',
        uber_said: listed ? (listed.includes(scope) ? 'granted' : 'token issued without this scope')
          : 'token issued with no scope list' });
    } else {
      data.push({ asked: scope, granted: 'no',
        uber_said: String(d.error || d.message || `HTTP ${r?.status ?? '?'}`).slice(0, 48) });
    }
  }
  if (issued) forget();
  return { data, status: 200 };
}

export function surfaces({ from, to }) {
  const list = [];
  const add = (provider, surface, cols, note, run, aliases) =>
    list.push({ provider, surface, cols, note, run, aliases: aliases || null });

  /* A provider that is not configured must produce a VISIBLE row, never
     silence. The first live pass returned no Uber surfaces at all — not an
     error, an absence — because the guard tested config.uber.clientId when the
     real path is config.uber.oauth.clientId. Zero rows and "this provider has
     nothing to offer" looked identical, which is the exact confusion this whole
     module exists to remove. */
  const skip = (provider, why) =>
    list.push({ provider, surface: '(not configured)', cols: null, note: why, aliases: null,
      run: async () => { throw new Error(why); } });

  /* Uber — OAuth REST. The trip report itself needs the web session cookie and
     is probed separately, because that cookie expires and its absence is worth
     reporting as its own finding rather than as a failure of everything. */
  if (!config.uber?.oauth?.clientId) skip('uber', 'UBER_CLIENT_ID is not set, so no Uber surface can be probed');
  else {
    const rest = {
      drivers: (org) => `https://api.uber.com/v1/vehicle-suppliers/drivers?org_id=${encodeURIComponent(org)}&limit=50`,
      'driver-actions': (org) => `https://api.uber.com/v1/vehicle-suppliers/drivers/actions?org_id=${encodeURIComponent(org)}&limit=50`,
      vehicles: (org) => `https://api.uber.com/v1/vehicle-suppliers/vehicles?org_id=${encodeURIComponent(org)}&limit=50`,
      // The one surface that might carry the money the trip export omits.
      'earner-payments': (org) => `https://api.uber.com/v1/vehicle-suppliers/earners/payments?${qs({ org_id: org,
        start_time: new Date(from).getTime(), end_time: new Date(to).getTime(), page_size: 50 })}`,
    };
    const cols = { drivers: DRIVER_COLS, 'driver-actions': DRIVER_COLS, vehicles: VEHICLE_COLS,
      'earner-payments': ['category', 'amount', 'parent', 'driver_ext_id'] };
    for (const [name, url] of Object.entries(rest)) {
      add('uber', name, cols[name], 'OAuth REST', async () => {
        const token = await uberOAuthToken();
        const { data, status } = await http(url(config.uber.org), {
          timeoutMs: 45000, retries: 0, headers: { authorization: `Bearer ${token}` } });
        return { data, status };
      });
    }

    /* THE LIVE TRANSACTIONS FEED, ASKED THE WAY IT ANSWERS.
       ─────────────────────────────────────────────────────────────────────
       This sat in `rest` above and was asked with GET, like its neighbours —
       but Uber documents it as POST, and a GET draws `404 page not found`. So
       every night this row recorded {http_status: 404, record_count: 0}, and
       for months the product's record of the surface was "the provider has
       nothing here" about a feed that serves per-trip money at sub-minute
       freshness: docs/COVERAGE.md, "Uber's live per-trip feed WORKS".

       Asked now through src/sources/uber_transactions.js — the collector's
       own request builder, so the probe and the collector describe one
       request: POST, the snake_case envelope, timeRange IN_RANGE over epoch
       milliseconds as strings, the newest legal 15-minute window, ending at
       least six minutes ago. Not the probe's three-day window, which this
       surface cannot serve: it answers 15 minutes at a time from the last 24
       hours. The surface keeps its name, so its provider_probe row is
       corrected in place rather than joined by a second one. Its fields are
       measured against the columns they land in, uber_live_transaction. */
    add('uber', 'transactions', TXN_COLS,
      'OAuth REST — POST, the newest legal 15-minute window; the feed serves only the last 24 h',
      async () => {
        const { data, status } = await probeTransactions({ org: config.uber.org });
        return { data, status };
      }, TXN_ALIASES);

    /* Does the provider still hold what we are missing?
       ─────────────────────────────────────────────────────────────────────
       Uber earnings are absent for every month before about March 2026 —
       20,016 bookings in September 2025 with no payout row against any of them.
       The backfill asked for those windows, none failed, and all came back
       empty. Either the provider will not serve data that old, in which case
       the half-year is gone and the product should say so, or we asked wrongly
       and re-collecting recovers it.

       An API route was written for this first and could not answer: it runs in
       the web service, and UBER_WEB_COOKIE is set on the collector alone. This
       is the process that holds it. Two windows — one known to be present and
       one known to be missing — because "the old window returned nothing" only
       means anything beside a window that returns something. */
    for (const [label, w] of Object.entries(HISTORY_PROBE)) {
      add('uber', `earner-history:${label}`, ['earnerUuid', 'netOutstanding'],
        'does the provider still serve this window', async () => {
          const r = await probeEarnerWindow(new Date(w.from), new Date(w.to));
          if (r.err) throw new Error(r.err);
          /* An ARRAY of one entry per row the provider returned, because
             record_count is the length of the first array found in the payload
             — and returning an object whose first array was the two-element
             window made every result read "2 records". Both windows reported
             the same number, I read it as two rows of earnings, and told
             somebody the missing months were recoverable on that basis. They
             were the two ends of a date range.

             One field, and it carries no identifier: the whole question is
             whether ANY row came back and whether any of it was money. */
          return {
            data: Array.from({ length: r.rows }, (_, i) => ({
              money: i < r.rows_with_money ? 'yes' : 'no',
            })),
            status: 200,
          };
        });
    }

    add('uber', 'trip-report-session', null,
      'The trip export needs a fleethub.uber.com session cookie, which expires and has to be re-pasted',
      async () => {
        // Ask for a report over three days and read only whether the session
        // was accepted. Nothing is downloaded.
        const { data, status } = await http(
          `${UBER_WEB_HOST}/api/vs-sp-reports-management/GenerateReport?localeCode=en-GB`, {
            method: 'POST', timeoutMs: 30000, retries: 0, headers: uberWebHeaders(),
            body: JSON.stringify({
              orgId: { uuid: { value: config.uber.orgUuid } }, reportType: 'REPORT_TYPE_TRIP_ACTIVITY',
              startDate: { value: iso(new Date(from)) }, endDate: { value: iso(new Date(to)) },
              childOrgUuids: [{ uuid: { value: config.uber.orgUuid } }] }),
          });
        return { data: { accepted: data?.status === 'success' }, status };
      });

    /* Has Uber approved each fleet's API client for the per-driver CASH BLOCK?
       One surface per distinct client — a fleet that falls back to the shared
       pair would only ask the same question twice. cashScopeCheck says what it
       asks, why only the token endpoint, and how to read the answer. */
    const askedClients = new Set();
    for (const o of config.uber.oauthOrgs || []) {
      if (askedClients.has(o.oauth.clientId)) continue;
      askedClients.add(o.oauth.clientId);
      add('uber', `cash-block-scope:${o.fleet}`, null,
        `Is ${o.fleet}'s API client approved for vehicle_suppliers.cash_block.read / .write? Asks the token endpoint only; `
        + 'Uber documents these scopes on the Authorization Code grant, so "no" here may mean the grant type, not a refusal',
        () => cashScopeCheck(o.oauth));
    }
  }

  /* FMS / InfoTrack — the surfaces documented at the top of sources/fms.js.
     ─────────────────────────────────────────────────────────────────────────
     EVERY configured fleet, not the first one with a password. This took
     `.find(...)` and then `break`, so the page described Ecosine's InfoTrack
     account and said nothing at all about Egari's — two separate logins to the
     same service, which fail separately, on a page whose subject is whether
     each credential still works. A fleet with no password gets a visible
     "(not probed)" row naming the credential, the same treatment an
     unconfigured provider already gets. */
  const fmsFleets = config.fms?.fleets || [];
  if (!fmsFleets.some((f) => f.password)) skip('fms', 'no FMS fleet has a password set, so no FMS surface can be probed');
  for (const f of fmsFleets.filter((x) => !x.password)) {
    list.push({ provider: 'fms', surface: `${f.fleet}:(not probed)`, cols: null, aliases: null,
      note: `the ${f.fleet} InfoTrack account has no stored credential`,
      run: async () => { throw new Error(`FMS_${f.fleet.toUpperCase()}_PASS is not set`); } });
  }
  for (const fleet of fmsFleets.filter((x) => x.password)) {
    const call = async (op, extra = {}) => {
      const { data, status } = await http(
        `${config.fms.base}/${op}?${qs({ username: fleet.username, Password: fleet.password, ...extra })}`,
        { timeoutMs: 120000, retries: 0 });
      return { data, status };
    };
    add('fms', `${fleet.fleet}:GetTripPassenger`, TRIP_COLS, 'historical journeys', () =>
      call('GetTripPassenger', { vehicleno: 'ALL', fromdate: dotDate(new Date(from)), todate: dotDate(new Date(to)) }),
      FMS_TRIP_ALIASES);
    add('fms', `${fleet.fleet}:GetAlertData`, ['platform', 'external_id', 'plate', 'alert_type', 'occurred_at', 'lat', 'lng'],
      'harsh-driving and power events', () =>
      call('GetAlertData', { vehicleno: 'ALL', fromdate: dotDate(new Date(from)), todate: dotDate(new Date(to)) }),
      { 'Plate No': 'plate', 'Alert Name': 'alert_type', 'Alert Date Time': 'occurred_at',
        'Start Location': 'pickup_addr', Slno: 'external_id' });
    /* vehicleno=ALL, as GetTripPassenger sends it. Without it FMS answered
       "Authentication failed" every night on both fleets, so this surface
       read as a dead login while the same login served every other call.
       seat_count is FMS's live seat count, now collected by src/sources/fms.js. */
    add('fms', `${fleet.fleet}:GetVehicleCurrentDetails`,
      ['plate', 'captured_at', 'lat', 'lng', 'speed', 'status', 'ignition', 'odometer', 'seat_count'],
      'live position and seat count', () => call('GetVehicleCurrentDetails', { vehicleno: 'ALL' }),
      { 'Plate No': 'plate', TrackTime: 'captured_at', Lat: 'lat', Lon: 'lng', Seatcount: 'seat_count',
        Ignition: 'ignition', Odometer: 'odometer' });
  }

  /* CABMAN DT — the realtime tracking feed. One interface account per fleet,
     and the surface is named with the fleet: a panel headed "GetIVDData" over a
     two-fleet operator does not say whose feed it describes. */
  const cabFleets = config.cabman?.fleets || [];
  if (!cabFleets.some((f) => f.pass)) skip('cabman', 'no CABMAN fleet has a password set, so the realtime feed cannot be probed');
  for (const f of cabFleets.filter((x) => !x.pass)) {
    list.push({ provider: 'cabman', surface: `${f.fleet}:(not probed)`, cols: null, aliases: null,
      note: `the ${f.fleet} CABMAN interface account has no stored credential`,
      run: async () => { throw new Error(`CABMAN_${f.fleet.toUpperCase()}_PASS is not set`); } });
  }
  for (const cab of cabFleets.filter((x) => x.pass)) {
    add('cabman', `${cab.fleet}:GetIVDData`, ['plate', 'captured_at', 'lat', 'lng', 'speed', 'status',
      'seat_occupied', 'ignition', 'odometer'], 'realtime seat and position feed', async () => {
      // Credentials go in HEADERS on this service, not in a JSON body — the
      // collector has always done it this way and the probe must match it, or
      // it describes a 401 instead of the feed.
      const { data, status } = await http(config.cabman.url, {
        timeoutMs: 60000, retries: 0,
        headers: { InterfaceUniqueId: cab.interfaceId, InterfaceUserName: cab.user, InterfacePassword: cab.pass },
      });
      return { data, status };
    }, { VehicleID: 'plate', gmt: 'captured_at', state: 'ignition', SeatSensorValue: 'seat_occupied',
      Status: 'status' });
  }

  /* Hotel — the corporate channel. */
  if (!config.hotel?.token) skip('hotel', 'HOTEL_TOKEN is not set, so the corporate channel cannot be probed');
  else {
    const h = config.hotel;
    const get = async (path) => {
      const { data, status } = await http(`${h.base}${path}`, {
        timeoutMs: 60000, retries: 0,
        headers: { authorization: `Bearer ${h.token}`, 'x-domain': h.domain } });
      return { data, status };
    };
    add('hotel', 'hotels', ['partner_id', 'partner_name'], 'the property list', () =>
      get('/api/operation-managers/hotels'));
    add('hotel', 'trip-report', TRIP_COLS, 'the bookings themselves', () =>
      get(`/api/operation-managers/report/get-trip-report?startDate=${iso(new Date(from))}&endDate=${iso(new Date(to))}`),
      HOTEL_TRIP_ALIASES);
  }

  /* Yango — trips, drivers and the park ledger. */
  /* ON THE HOSTS THE COLLECTOR ACTUALLY READS. (2026-09-29)
     ─────────────────────────────────────────────────────────────────────
     All three of these asked fleet.yango.com with the session cookie: trips
     at /api/reports-api/v1/orders/list, the ledger at /api/v1/reports/
     transactions/park/list and the weekly summary. The collector left the
     console for trips on 2026-09-07 and for the ledger on 2026-09-16, and the
     v1 orders path answers 400 even from a network the edge admits, measured
     2026-09-22 — so two of the three rows described surfaces the
     product no longer uses, refused at the edge every night, and put the
     session on the wire from a refused address twice more a day for nothing.

     Trips and the ledger are now probed on fleet-api.yango.tech with the API
     key, exactly as src/sources/yango.js asks them. The weekly summary is
     still the console's, and is asked here only when the collector has not
     already asked it today, which consoleGate reads — the collector's answer is the
     YANGO_CONSOLE row on the credentials panel, and a second refusal the same
     day adds nothing to it. */
  if (!config.yango?.apiKey) skip('yango', 'YANGO_API_KEY is not set, so no Yango surface can be probed');
  else {
    const keyPost = async (path, body) => {
      const { data, status } = await http(`${config.yango.keyBase}${path}`, {
        method: 'POST', timeoutMs: 60000, retries: 0,
        headers: { 'X-API-Key': config.yango.apiKey, 'X-Client-ID': config.yango.clientId,
          'content-type': 'application/json', 'Accept-Language': 'en' },
        body: JSON.stringify(body) });
      return { data, status };
    };
    const dubai = (d, end) => `${iso(new Date(d))}T${end ? '23:59:59' : '00:00:00'}+04:00`;
    add('yango', 'orders/list', TRIP_COLS, 'trips — fleet-api.yango.tech, API key', () =>
      keyPost(YANGO_SURFACES.key.orders, { query: { park: { id: config.yango.parkId,
        order: { booked_at: { from: dubai(from), to: dubai(to, true) } } } }, limit: 50 }),
      YANGO_TRIP_ALIASES);
    add('yango', 'summary/drivers/list', DRIVER_COLS, 'per-driver weekly summary — fleet.yango.com, session', async () => {
      const gate = await consoleGate();
      if (!gate.open) {
        throw new Error(`not asked — the collector asked fleet.yango.com today, and it was ${gate.state}; `
          + 'the console is asked once a day, and its answer is the YANGO_CONSOLE row on the credentials panel');
      }
      const { data, status } = await http(`${config.yango.base}${YANGO_SURFACES.console.summary}`, {
        method: 'POST', timeoutMs: 60000, retries: 0,
        headers: { 'X-Park-Id': config.yango.parkId, 'content-type': 'application/json',
          'Accept-Language': 'en', cookie: config.yango.cookie },
        body: JSON.stringify({ date_from: iso(new Date(from)), date_to: iso(new Date(to)),
          sort: { field: 'driver_id', direction: 'asc' } }) });
      return { data, status };
    });
    add('yango', 'transactions/list', ['platform', 'external_id', 'occurred_at', 'category', 'amount'],
      'the park ledger — fleet-api.yango.tech, API key', () =>
      keyPost(YANGO_SURFACES.key.ledger, { query: { park: { id: config.yango.parkId,
        transaction: { event_at: { from: dubai(from), to: dubai(to, true) } } } }, limit: 50 }));
  }

  /* Bolt — the fleet integration gateway.
     ─────────────────────────────────────────────────────────────────────────
     Both companies, and three surfaces each rather than one. The probe offered
     exactly `getDrivers` for exactly the first company, while /api/status
     reports COMPANIES_NOT_ALLOWED for Ecosine and REFRESH_TOKEN_INVALID for
     Egari — two different failures on two different accounts, described by one
     row that named neither. And the two surfaces that would carry the trips
     and the money this channel has never delivered were not probed at all, so
     the page could not say whether they exist. */
  if (!config.bolt?.clientId) skip('bolt', 'BOLT_CLIENT_ID is not set, so no Bolt surface can be probed');
  else {
    const boltCall = (path, company, body) => async () => {
      const t = await fiToken();
      const { data, status } = await http(`${config.bolt.fiGateway}/${path}`, {
        method: 'POST', timeoutMs: 45000, retries: 0,
        headers: { authorization: `Bearer ${t}`, 'content-type': 'application/json' },
        body: JSON.stringify({ company_id: company?.companyId,
          start_ts: Math.floor(new Date(from).getTime() / 1000),
          end_ts: Math.floor(new Date(to).getTime() / 1000), ...body }) });
      return { data, status };
    };
    for (const company of (config.bolt.companies || [])) {
      add('bolt', `${company.fleet}:getDrivers`, DRIVER_COLS, 'driver roster and state',
        boltCall('getDrivers', company, { offset: 0, limit: 50 }), BOLT_DRIVER_ALIASES);
      /* company_ids, PLURAL AND AN ARRAY — which is not what the shared body
         sends. getDrivers takes `company_id` and works; getFleetOrders takes
         `company_ids: [...]` and has been answering
             200 {code, message, validation_errors:[
                    {property:"company_ids", error:"Is not array"}]}
         on every probe since this surface was added. The route EXISTS, is
         routed, and is reachable on the FI CLIENT SECRET rather than on the
         seven-day portal refresh token — so if it returns orders it takes
         Bolt's trips off the only Bolt credential that cannot be made
         long-lived, and per FIXLIST H11 those orders carry per-ride
         commission and net_earnings as well. It has never been called
         correctly. The `...body` spread in boltCall runs last, so this
         overrides the shared field. */
      /* COLLECTED NOW (src/sources/bolt_orders.js, 2026-11-12): every run, over
         the portal harvest's own windows, onto the same trip rows — filling
         what the portal leaves empty and standing in for the instants the
         portal has not answered for. The note said "the trips this channel
         has never delivered" for as long as the route was only probed; a
         probe that keeps saying that about a collected surface sends the
         next reader to build it again. The aliases name the columns the
         collector writes each field to — trip, and bolt_fi_order for the
         money — so "unmapped" lists only what is really kept in raw alone. */
      add('bolt', `${company.fleet}:getFleetOrders`, [...TRIP_COLS, ...BOLT_FI_ORDER_COLS],
        'trips and per-ride money — collected every run by src/sources/bolt_orders.js beside the portal'
          + ' (a company the client is not entitled to answers COMPANIES_NOT_ALLOWED)',
        boltCall('getFleetOrders', company, { company_ids: [company?.companyId], offset: 0, limit: 50 }),
        BOLT_ORDER_ALIASES);
      add('bolt', `${company.fleet}:getCompanyEarnings`,
        ['platform', 'driver_ext_id', 'period_start', 'period_end', 'earnings', 'cash_earnings'],
        'the money this channel has never delivered',
        boltCall('getCompanyEarnings', company, {}));
    }
  }

  return list;
}

/* Run every surface, store the shape. One surface failing never stops the
   others: a provider being down is itself a result worth recording. */
/* One window the record has and one it does not. A window returning nothing
   says nothing on its own — it has to be read beside one that returns
   something, or "the provider is empty" and "our request is wrong" look
   identical. Dates rather than offsets: these name specific known facts about
   this fleet's history, and a rolling window would stop meaning them. */
const HISTORY_PROBE = {
  present: { from: '2026-08-01', to: '2026-08-07' },
  missing: { from: '2025-11-01', to: '2025-11-07' },
};

export async function probeAll({ days = 3 } = {}) {
  await loadSettings(true);
  const to = new Date();
  const from = daysAgo(days);
  const list = surfaces({ from, to });
  log.info(SRC, 'probing', { surfaces: list.length });

  const out = [];
  for (const s of list) {
    let row;
    try {
      const { data, status } = await s.run();
      /* A VALIDATION ERROR IS NOT A ROW OF DATA, and it took months to notice
         because it looks exactly like one. Bolt's getFleetOrders answers
         200 {code, message, validation_errors:[{property, error}]}. firstList
         finds that array, calls it the payload, and the surface records
         `ok: true, record_count: 1` — a refusal counted as a successful call
         returning one record. payloadError could not save it either: it only
         fires when EVERY key is an error key, and `code` is not one.
         So it is checked first and by name. */
      const invalid = validationRefusal(data);
      const arr = invalid ? null : firstList(data);
      const fields = describe(arr || data || {});
      /* ok meant "the call returned without throwing", which is not the same
         as "the provider answered". Yango's orders/list, summary/drivers/list
         and transactions/park/list all came back {http_status: 403, ok: true},
         Uber's transactions {404, ok: true}, and the page counted every one of
         them under "ANSWERING 18 / NOT ANSWERING 0" with failing:[]. A 403 is
         the single most actionable thing a probe can find and it was being
         reported as a success. */
      const good = status == null || (status >= 200 && status < 300);
      const refusal = invalid || (arr ? null : payloadError(data));
      row = {
        provider: s.provider, surface: s.surface,
        ok: good && !refusal,
        http_status: status || 200,
        record_count: Array.isArray(arr) ? arr.length : 0,
        // How many of those rows the shape below was actually read from —
        // describe() samples the first 300, and record_count was 10,423 beside
        // a description of 300.
        described_n: Math.min(Array.isArray(arr) ? arr.length : 0, 300),
        top_keys: data && typeof data === 'object' && !Array.isArray(data)
          ? Object.keys(data).slice(0, 25) : [],
        fields: JSON.stringify(fields),
        // A refused surface has no fields worth keeping, and offering its
        // "error" key as an unmapped column is worse than offering nothing.
        unmapped: s.cols && good && !refusal
          ? notInColumn(s.provider, s.surface, fields) ?? unmappedAgainst(fields, s.cols, s.aliases || {}) : null,
        error: refusal || (good ? null : `HTTP ${status}`),
        note: s.note || null,
      };
    } catch (e) {
      row = { provider: s.provider, surface: s.surface, ok: false, http_status: null,
        record_count: null, described_n: null, top_keys: null, fields: null, unmapped: null,
        error: String(e).slice(0, 300), note: s.note || null };
    }
    await upsert('provider_probe', { ...row, probed_at: new Date().toISOString() },
      ['provider', 'surface']);
    out.push(row);
    log.info(SRC, `${row.provider}/${row.surface}`,
      { ok: row.ok, records: row.record_count, unmapped: row.unmapped?.length ?? null,
        err: row.error?.slice(0, 90) });
  }
  return out;
}
