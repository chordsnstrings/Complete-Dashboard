/* What each provider sends, and where every field of it ends up.
   ──────────────────────────────────────────────────────────────────────────
   The page about this (Provider fields, #providers) decided "kept" by matching
   NAMES: a field was kept when its last part had the same letters as one of
   our columns, or was on a short list of aliases. Read on production,
   2026-12-25, over the 31 answers on file, that was wrong in both directions:

     · called NOT kept, and kept: Yango's ledger (category_id, event_at,
       driver_profile_id, order_id and currency_code are columns of
       ledger_entry under other names), every field of Uber's driver list,
       Uber's vehicle colour, plate, id and owner, the hotel drivers' licence
       and Emirates ID;
     · called KEPT, and not: anything ending in a word we use somewhere.
       driver_work_rule.id and car.id matched "id", authorization._id matched
       the booking's "_id".

   So 229 "fields we are not keeping" was a count of spellings. This file is
   the answer written down instead, field by field, from what each collector's
   own mapping does (src/sources/*.js), in one of three states:

     stored   a column of ours holds it, or a page reads it out of the original
              record. `where` says which, in words a reader can use.
     record   it is inside the original record we keep, and nothing reads it.
     no       nothing of it is kept.

   A field this file does not name takes the endpoint's own default: 'record'
   where the collector stores the provider's record whole, 'no' where it does
   not. So a field a provider adds tomorrow is counted correctly on the day it
   appears, and the default errs toward "nobody uses this".

   Read by the API (/api/probe/results), by the daily check itself
   (src/probe.js) and by the practice server, so there is one answer. */

/* A provider's answer that is only an error, whatever its status code said.
   Bolt answers 200 {code: 503, error_hint: "COMPANIES_NOT_ALLOWED", message:
   "NOT_AUTHORIZED"} for a company the login does not cover, and that was
   counted as an endpoint answering, with three fields nobody keeps. */
const ERROR_WORDS = new Set(['error', 'errors', 'errormessage', 'errorhint', 'errorcode', 'errordescription',
  'message', 'statusmessage', 'fault', 'code', 'status', 'statuscode']);
const flat = (k) => String(k ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
export const isErrorOnly = (keys) => keys.length > 0 && keys.every((k) => ERROR_WORDS.has(flat(k)))
  /* A code and a status alone are an acknowledgment. There has to be a word
     of what went wrong. */
  && keys.some((k) => /error|message|fault/.test(flat(k)));

const at = (where, ...keys) => Object.fromEntries(keys.map((k) => [k, where]));
const TRIP = 'on the trip';
const YANGO_TRIP = {
  ...at(TRIP, 'id', 'status', 'created_at', 'ended_at', 'price', 'mileage'),
  ...at('on the trip, as the plate', 'car.callsign', 'car.license.number'),
  ...at('on the trip, as the product', 'category'),
  ...at('on the trip, as the driver', 'driver_profile.id', 'driver_profile.name'),
  ...at('on the trip, as the payment type', 'payment_method'),
  ...at('on the trip, as the pickup', 'address_from.address', 'address_from.lat', 'address_from.lon'),
  ...at('on the trip, as the drop-off', 'route_points'),
};
/* Yango's account ledger: ledger_entry. */
const YANGO_LEDGER = {
  ...at('in the Yango ledger', 'id', 'amount', 'description'),
  ...at('in the Yango ledger, as the category', 'category_id', 'category_name'),
  ...at('in the Yango ledger, as the driver', 'driver_profile_id'),
  ...at('in the Yango ledger, as the time', 'event_at'),
  ...at('in the Yango ledger, as the order', 'order_id', 'order.id'),
  ...at('in the Yango ledger, as the currency', 'currency_code'),
  ...at('in the daily account totals, as the kind of money', 'group_id'),
};
const YANGO_WEEK = {
  ...at('on the driver’s week', 'driver.id', 'driver.first_name', 'driver.last_name', 'driver.middle_name', 'distance', 'car.callsign',
    'price_cash', 'price_cashless', 'price_platform_commission'),
  ...at('on the driver’s week, as hours online', 'work_time_seconds'),
  ...at('read by the Yango acceptance table', 'count_orders_all', 'count_orders_accepted', 'count_orders_completed',
    'count_orders_cancelled_by_driver', 'count_orders_cancelled_by_client'),
};
const BOLT_DRIVER = {
  ...at('on the driver', 'driver_uuid', 'first_name', 'last_name', 'state', 'suspension_reason', 'driver_score', 'driver_rating'),
  ...at('on the driver, as the car held', 'active_vehicle.reg_number', 'active_vehicle.uuid', 'active_vehicle.id'),
};
const BOLT_ORDER = {
  ...at(TRIP, 'order_reference', 'order_status', 'driver_uuid', 'driver_name', 'is_scheduled', 'ride_distance'),
  ...at('on the Bolt order', 'partner_uuid'),
  ...at('on the trip, as the time asked', 'order_created_timestamp'),
  ...at('on the trip, as the end and the length', 'order_pickup_timestamp', 'order_drop_off_timestamp', 'order_finished_timestamp'),
  ...at('on the trip, as the plate', 'vehicle_license_plate'),
  ...at('on the trip, as the pickup and drop-off', 'pickup_address', 'destination_address', 'order_stops'),
  ...at('on the trip, as the payment type', 'payment_method'),
  ...at('on the trip, as the product', 'category_info.name'),
  ...at('on the Bolt order', 'order_price.ride_price', 'order_price.commission', 'order_price.net_earnings'),
  ...at('read from the original order by the money pages', 'order_price.tip', 'order_price.toll_fee',
    'order_price.booking_fee', 'order_price.cash_discount'),
};
/* Dropped before anything is stored, on purpose (keptOrder, storableRaw). */
const BOLT_ORDER_DROPPED = at('dropped on purpose: a phone number nothing reads', 'driver_phone');
const HOTEL_TRIP = {
  ...at(TRIP, '_id', 'status', 'cost', 'computedPrice', 'hours'),
  ...at('on the trip, as the start and end', 'startTime', 'endTime'),
  ...at('on the trip, as the pickup and drop-off', 'pickLocation', 'dropOffLocation', 'startLat', 'startLon', 'endLat', 'endLon'),
  ...at('on the trip, as the distance', 'totalDistance'),
  ...at('on the trip, as the payment type', 'paymentMethod'),
  ...at('on the trip, as the product', 'type'),
  ...at('on the trip, as the zone', 'tripZone'),
  ...at('on the trip, as a mark', 'isScheduled', 'isMissingTrip', 'driverOwnTrip'),
  ...at('on the trip, as the plate', 'car.licenseNumber'),
  ...at('on the trip, as the property', 'hotel'),
  ...at('on the trip, as the driver', 'driver._id', 'driver.firstName', 'driver.lastName'),
  ...at('on the trip, as the distance driven before and after', 'driverStartLat', 'driverStartLon', 'driverEndLat', 'driverEndLon'),
  ...at('on the driver’s documents', 'driver.phone', 'driver.emiratesId', 'driver.driverLicense', 'driver.licenseExpireDate',
    'driver.currentStatus', 'driver.active', 'driver.device.brand', 'driver.device.model'),
  ...at('read from the original booking by the Hotel page', 'authorization.authorizationStatus', 'operatorApproval.status', 'client', 'hotelOperator',
    'roomNumber', 'tripPurpose', 'overRun', 'stops', 'hourlyTripMargin'),
};
const HOTEL_DROPPED = at('dropped on purpose: a credential', 'driver.password', 'driver.notificationToken');
const HOTEL_PROPERTY = at('on the property', '_id', 'name', 'active', 'address', 'phone', 'tripApprovalRequired', 'tripPurposeRequired', 'canEditAmountOfTrip');
const CABMAN_NOW = {
  ...at('on the position', 'lat', 'lng', 'speed', 'odometer', 'Status'),
  ...at('on the position, as the plate', 'VehicleID'), ...at('on the position, as the time', 'gmt'),
  ...at('on the position, as the ignition', 'state'), ...at('on the position, as the seat', 'SeatSensorValue'),
};
const FMS_TRIP = {
  ...at('on the journey, as the plate', 'Plate No'), ...at('on the journey, as the start and end', 'Start Time', 'End Time'),
  ...at('on the journey, as the start and end place', 'Start Location', 'End Location', 'StartLat', 'StartLon', 'EndLat', 'EndLon'),
  ...at('on the journey, as the distance and length', 'Total Travel Distance', 'Trip Duration'),
  ...at('on the journey, as the seat count', 'Seat Count'), ...at('on the journey, as its number', 'Slno'),
};
const FMS_ALERT = { ...at('on the alert', 'Alert Name', 'Alert Date Time', 'Plate No', 'Start Location', 'Slno') };
/* GetVehicleCurrentDetails is asked beside GetVehicleStatus, which gives the
   position; this one gives the seat count and four more (detailsFields). */
const FMS_NOW = {
  ...at('on the position', 'Lat', 'Lon', 'speed', 'Odometer'),
  ...at('on the position, as the plate', 'Plate No'), ...at('on the position, as the time', 'TrackTime'),
  ...at('on the position, as the ignition', 'Ignition'), ...at('on the position, as the seat count', 'Seatcount'),
  ...at('on the position, as the heading', 'direction'), ...at('on the position, as the engine', 'Engine status'),
};
const UBER_STATUS = {
  ...at('on the driver', 'driverInfo.driverUuid', 'driverInfo.firstName', 'driverInfo.lastName', 'onboardingStatus'),
  ...at('on the driver’s contact details', 'driverInfo.email', 'driverInfo.phone'),
  ...at('on the driver, as the car held', 'vehicleInfo.licensePlate'),
  ...at('in the driver’s status history', 'statusEntries'),
};
/* The driver list, the vehicle list and the names beside the money are asked
   by the daily check at one address and by the collector at another; the fact
   is held, from the other one. */
const UBER_DRIVERS = at('held from Uber’s driver status', 'driverId', 'email', 'firstName', 'lastName', 'phoneNumber.number', 'phoneNumber.countryCode');
const UBER_VEHICLES = at('held from Uber’s fleet portal', 'id', 'license_plate', 'make', 'model', 'year', 'vin', 'color_name', 'color_hex_code', 'owner_id', 'assignments');
const UBER_WEEK = {
  ...at('on the driver’s weekly statement, line by line', 'paymentBreakdowns', 'earnerInfo.uuid', 'earnerInfo.firstName', 'earnerInfo.lastName'),
  ...at('held from Uber’s driver status', 'earnerInfo.email', 'earnerInfo.phoneNumber'),
};
const UBER_LIVE = {
  ...at('on the live transaction', 'driverInfo.driverUuid', 'transactionInfo.breakDowns', 'transactionInfo.description',
    'transactionInfo.processedAt', 'transactionInfo.transactionUuid', 'transactionInfo.tripUuid'),
  ...at('held from Uber’s driver status', 'driverInfo.firstName', 'driverInfo.lastName'),
};

/* One entry per endpoint: its name in plain words, the fields we hold, what
   happens to the rest, and which of our tables keeps the original record (the
   field page can list values only from one of those five). */
export const ENDPOINTS = {
  'uber/driver-actions': { name: 'Driver status now', home: UBER_STATUS, rest: 'record', table: 'telemetry_snapshot' },
  'uber/drivers': { name: 'Driver list', home: UBER_DRIVERS, rest: 'no' },
  'uber/vehicles': { name: 'Vehicle list', home: UBER_VEHICLES, rest: 'no' },
  'uber/earner-payments': { name: 'Weekly statement, by driver', home: UBER_WEEK, rest: 'no' },
  'uber/transactions': { name: 'Live transactions', home: UBER_LIVE, rest: 'no' },
  'yango/orders/list': { name: 'Orders', home: YANGO_TRIP, rest: 'record', table: 'trip' },
  'yango/transactions/list': { name: 'Account ledger', home: YANGO_LEDGER, rest: 'record' },
  'yango/summary/drivers/list': { name: 'Weekly summary, by driver', home: YANGO_WEEK, rest: 'record', table: 'driver_performance' },
  'bolt/getDrivers': { name: 'Driver list', home: BOLT_DRIVER, rest: 'record', table: 'driver_performance' },
  'bolt/getFleetOrders': { name: 'Orders and their money', home: BOLT_ORDER, dropped: BOLT_ORDER_DROPPED, rest: 'record' },
  'bolt/getCompanyEarnings': { name: 'Company earnings', home: {}, rest: 'no' },
  'hotel/hotels': { name: 'Property list', home: HOTEL_PROPERTY, rest: 'record' },
  'hotel/trip-report': { name: 'Bookings', home: HOTEL_TRIP, dropped: HOTEL_DROPPED, rest: 'record', table: 'trip' },
  'fms/GetTripPassenger': { name: 'Journeys', home: FMS_TRIP, rest: 'record', table: 'trip' },
  'fms/GetAlertData': { name: 'Safety alerts', home: FMS_ALERT, rest: 'record', table: 'alert' },
  'fms/GetVehicleCurrentDetails': { name: 'Live position and seat count', home: FMS_NOW, kept: ['Status Duration', 'RFID'], rest: 'no' },
  'cabman/GetIVDData': { name: 'Live position and seat sensor', home: CABMAN_NOW, rest: 'record', table: 'telemetry_snapshot' },
};
/* Questions with a yes or no answer, asked beside the endpoints. What comes
   back is our own note of the answer, not a field a provider sends, so none is
   counted among endpoints or fields: "money" and "granted" stood on the page
   as Uber fields we do not keep. `ask` turns the stored note into the answer. */
const CHECKS = {
  'trip-report-session': { ask: 'Is the web session for the trip report still accepted?', yes: (v) => v('accepted').includes('true') },
  'cash-block-scope': { ask: 'May our login stop cash trips for a driver?', yes: (v) => v('granted').includes('yes'),
    no: 'Uber gives this right only to a login made by signing in on its own page, so “no” may be about the kind of login' },
  'earner-history:present': { ask: 'Does Uber still serve earnings for early August 2026?', yes: (v, s) => (s.record_count || 0) > 0 },
  'earner-history:missing': { ask: 'Does Uber still serve earnings for early November 2025?', yes: (v, s) => (s.record_count || 0) > 0,
    no: 'Uber serves about six months back; those weeks can no longer be fetched' },
};

const FLEETS = /^(ecosine|egari):(.+)$/;
/* "ecosine:getDrivers" → the fleet and the endpoint. */
export function endpointOf(provider, surface) {
  const s = String(surface || '');
  const m = s.match(FLEETS);
  const fleet = m ? m[1] : (s.match(/^cash-block-scope:(.+)$/) || [])[1] || null;
  const base = m ? m[2] : s.replace(/^cash-block-scope:.+$/, 'cash-block-scope');
  const checkOf = provider === 'uber' ? CHECKS[base] : null;
  return { base, fleet, entry: ENDPOINTS[`${provider}/${base}`] || null, check: checkOf || null };
}

/* Where one field is. Null when the endpoint is not in this file: the page
   then has only the check's own reading and says so. */
export function fieldHome(provider, surface, key) {
  const { entry } = endpointOf(provider, surface);
  if (!entry) return null;
  if (entry.home[key]) return { state: 'stored', where: entry.home[key] };
  if (entry.dropped?.[key]) return { state: 'no', where: entry.dropped[key] };
  if (entry.rest === 'record' || entry.kept?.includes(key)) return { state: 'record', where: 'in the original record only' };
  return { state: 'no', where: null };
}
/* The fields of one answer no column holds. A field that came back empty every
   time is not counted: there was nothing in it to store. */
export function notInColumn(provider, surface, fields) {
  if (!endpointOf(provider, surface).entry) return null;
  return (fields || []).filter((f) => f.fill_pct && fieldHome(provider, surface, f.key).state !== 'stored').map((f) => f.key);
}

/* What happened when the endpoint was asked, in one of five words, with what
   came back said plainly. `http_status` null means no answer arrived at all:
   CABMAN's two rows, "fetch failed (UND_ERR_CONNECT_TIMEOUT)", were printed as
   "answered 200 with an error body", which is a server that did answer. */
const sampled = (s, name) => (s.fields || []).filter((f) => flat(f.key) === name).flatMap((f) => f.values || []).map(String);
export function outcomeOf(s) {
  const err = String(s.error || '');
  const st = s.http_status;
  if (/not configured|not probed/.test(s.surface)) return { outcome: 'not_asked', said: 'No login is set for it' };
  if (st == null) {
    if (/^(Error: )?not asked/i.test(err)) return { outcome: 'not_asked', said: 'Not asked again today: the collector already had its answer' };
    if (/not set|no .*credential|session expired/i.test(err)) return { outcome: 'not_asked', said: 'No login is set for it' };
    if (/timeout|timed out|abort/i.test(err)) return { outcome: 'unreachable', said: 'No connection (timeout)' };
    if (/fetch failed|ECONN|ENOTFOUND|EAI_AGAIN|socket|network/i.test(err)) return { outcome: 'unreachable', said: 'No connection' };
    if (err) return { outcome: 'refused', said: 'The request failed' };
  }
  const words = `${err} ${sampled(s, 'errorhint').join(' ')} ${sampled(s, 'message').join(' ')}`;
  const keys = (s.fields || []).map((f) => f.key);
  const errorOnly = isErrorOnly(keys) && !(s.record_count > 0);
  const bad = st != null && !(st >= 200 && st < 300);
  if (bad || s.ok === false || errorOnly) {
    if (/COMPAN(Y|IES)_NOT_ALLOWED/i.test(words)) return { outcome: 'refused', said: 'Not allowed: our login does not cover this company' };
    if (/validation|rejected before it was run/i.test(words)) return { outcome: 'refused', said: 'Our request was rejected' };
    if (st === 404) return { outcome: 'refused', said: 'Not found (404)' };
    if (st === 400) return { outcome: 'refused', said: 'Request rejected (400)' };
    if (st === 401 || st === 403) return { outcome: 'refused', said: `Not allowed (${st})` };
    if (st >= 500) return { outcome: 'refused', said: `Their server failed (${st})` };
    if (/authenticat|authoriz|token|login/i.test(words)) return { outcome: 'refused', said: 'Login not accepted' };
    return { outcome: 'refused', said: bad ? `Refused (${st})` : 'It answered with an error' };
  }
  if (!keys.length) return { outcome: 'empty', said: 'Answered, with nothing in it' };
  return { outcome: 'data', said: 'Responded with data' };
}

/* The money each provider sends, against the line of the accounts it belongs
   to. The question finance opens the page with, and the reason a tip or a toll
   is or is not on a statement. `keys` are matched in the endpoint's own
   fields; `where` overrides the register's words. */
export const MONEY_FIELDS = [
  { provider: 'uber', endpoint: 'earner-payments', keys: ['paymentBreakdowns'], field: 'Weekly statement: fares, service fee, tips, tolls, cash, incentives', line: 'Gross Revenue, Platform Commission, Tips, Tolls, Net Revenue' },
  { provider: 'uber', endpoint: 'transactions', keys: ['transactionInfo.breakDowns'], field: 'Each trip’s fare, service fee, tax, tip and cash', line: 'Gross Revenue, Platform Commission, Tips' },
  { provider: 'bolt', endpoint: 'getFleetOrders', keys: ['order_price.ride_price', 'order_price.commission', 'order_price.net_earnings'], field: 'Ride price, commission, net earnings', line: 'Gross Revenue, Platform Commission, Net Revenue' },
  { provider: 'bolt', endpoint: 'getFleetOrders', keys: ['order_price.tip'], field: 'Tip', line: 'Tips' },
  { provider: 'bolt', endpoint: 'getFleetOrders', keys: ['order_price.toll_fee'], field: 'Toll', line: 'Tolls' },
  { provider: 'bolt', endpoint: 'getFleetOrders', keys: ['order_price.booking_fee', 'order_price.cash_discount'], field: 'Booking fee, cash discount', line: 'Cash the driver took' },
  { provider: 'bolt', endpoint: 'getFleetOrders', keys: ['order_price.cancellation_fee'], field: 'Cancellation fee', line: 'Gross Revenue' },
  { provider: 'bolt', endpoint: 'getFleetOrders', keys: ['order_price.in_app_discount'], field: 'In-app discount', line: 'Discounts' },
  { provider: 'bolt', endpoint: 'getCompanyEarnings', keys: [], field: 'Company earnings', line: 'Payouts' },
  { provider: 'yango', endpoint: 'transactions/list', keys: ['category_id', 'amount'], field: 'Every ledger line: fares, commission, tips, tolls, cash', line: 'Gross Revenue, Platform Commission, Tips, Tolls' },
  { provider: 'hotel', endpoint: 'trip-report', keys: ['cost'], field: 'Booked amount', line: 'Gross Revenue' },
  { provider: 'hotel', endpoint: 'trip-report', keys: ['platformFees', 'netEarnings'], field: 'Portal fee and net earnings', line: 'Platform Commission, Net Revenue' },
];

const DAY = 864e5;
/* The whole answer of /api/probe/results, from the stored rows. */
export function readProbe(rows) {
  const all = rows.map((r) => ({ ...r, fields: typeof r.fields === 'string' ? JSON.parse(r.fields) : r.fields }));
  const last = all.reduce((a, r) => (!a || new Date(r.probed_at) > new Date(a) ? r.probed_at : a), null);
  const surfaces = all.map((r) => {
    const { base, fleet, entry, check } = endpointOf(r.provider, r.surface);
    const { outcome, said } = outcomeOf(r);
    /* The check overwrites its own rows and never removes one, so an endpoint
       it no longer asks (Bolt's and CABMAN's, before each fleet was asked
       apart) keeps the answer of 25 August for ever, and was counted as an
       endpoint responding today. */
    const retired = last != null && new Date(last) - new Date(r.probed_at) > 7 * DAY;
    const v = (name) => sampled(r, name);
    const yes = check && (outcome === 'data' || outcome === 'empty') ? check.yes(v, r) : null;
    const fields = (outcome === 'data' && !check ? r.fields || [] : []).map((f) => {
      const h = fieldHome(r.provider, r.surface, f.key);
      return h ? { ...f, state: h.state, where: h.where } : { ...f, state: r.unmapped?.includes(f.key) ? 'record' : 'stored', where: null };
    });
    const filled = fields.filter((f) => f.fill_pct);
    const n = (st) => filled.filter((f) => f.state === st).length;
    const unmapped = r.unmapped == null && !fields.length ? r.unmapped : filled.filter((f) => f.state !== 'stored').map((f) => f.key);
    return { ...r, fields: check || outcome !== 'data' ? r.fields : fields, unmapped: check || outcome !== 'data' ? null : unmapped,
      unmapped_n: check || outcome !== 'data' ? null : unmapped?.length ?? null,
      endpoint: base, fleet, endpoint_name: check ? null : entry?.name || base, table: entry?.table || null,
      outcome, said, retired: !!retired,
      sent_n: filled.length, stored_n: n('stored'), record_n: n('record'), dropped_n: n('no'),
      check: check ? { ask: check.ask, answer: yes == null ? null : yes ? 'yes' : 'no', why: yes === false ? check.no || null : null } : null };
  });
  const live = surfaces.filter((s) => !s.retired);
  const money = MONEY_FIELDS.map((m) => {
    const rows2 = live.filter((s) => s.provider === m.provider && s.endpoint === m.endpoint);
    const ok = rows2.filter((s) => s.outcome === 'data');
    const homes = m.keys.map((k) => fieldHome(m.provider, m.endpoint, k)).filter(Boolean);
    const state = !m.keys.length || (rows2.length && !ok.length) ? 'unknown'
      : homes.every((h) => h.state === 'stored') ? 'stored' : homes.some((h) => h.state === 'no') ? 'no' : 'record';
    return { ...m, state, where: state === 'stored' ? homes[0]?.where || null : null,
      asked: rows2.length, fleets_with: ok.map((s) => s.fleet).filter(Boolean), fleets_without: rows2.filter((s) => s.outcome !== 'data').map((s) => s.fleet).filter(Boolean),
      said: ok.length ? null : rows2[0]?.said || null };
  });
  return {
    surfaces, last_probe: last,
    failing: live.filter((s) => s.outcome === 'refused' || s.outcome === 'unreachable').map((s) => ({ provider: s.provider, surface: s.surface, error: s.error || s.said })),
    money_fields: money,
    note: 'Each endpoint here is one the collectors already call, with the same login. Values are shown '
      + 'only where a field takes a few different ones.',
  };
}
