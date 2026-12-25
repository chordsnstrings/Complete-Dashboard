/* Where every provider field ends up, and what an answer was (2026-12-25).
   ──────────────────────────────────────────────────────────────────────────
   Provider fields said "229 fields we are not keeping". The figure was decided
   by the spelling of a name, and it counted three refusals as data. Each check
   below is one of the readings that was wrong on production that day.

   I tried each one: fieldHome() without the register's names (every field its
   endpoint's default) fails the ledger, the driver list and the money checks;
   outcomeOf() without isErrorOnly fails "a refusal inside a 200"; without the
   http_status == null branch fails "never reached"; readProbe() with `retired`
   always false fails the old answers. */
import { readFileSync } from 'node:fs';
import { fieldHome, notInColumn, outcomeOf, readProbe, isErrorOnly, endpointOf, ENDPOINTS, MONEY_FIELDS } from '../src/provider_fields.js';
import { RAW_ALIASES, payloadError } from '../src/probe.js';
import { personalField, typeWord } from '../api/public/field_words.js';

let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? (pass++, console.log(`  ✓ ${n}`)) : (fail++, console.log(`  ✗ ${n} ${x}`)); };
const F = (key, fill = 100, values = null) => ({ key, type: 'string', fill_pct: fill, distinct_seen: 3, values });
const NOW = '2026-12-25T10:25:00Z';
const row = (provider, surface, x = {}) => ({ provider, surface, ok: true, http_status: 200, record_count: 5, fields: [], unmapped: null, error: null, note: null, probed_at: NOW, ...x });

console.log('\nwhere a field is');
{
  const kept = ['category_id', 'driver_profile_id', 'event_at', 'order_id', 'currency_code', 'amount', 'id'];
  check('Yango’s ledger: the five fields the page called not kept are columns', kept.every((k) => fieldHome('yango', 'transactions/list', k).state === 'stored'), JSON.stringify(kept.map((k) => fieldHome('yango', 'transactions/list', k))));
  const src = readFileSync('src/sources/yango.js', 'utf8');
  check('…and the collector does write them', /driver_ext_id: t\.driver_profile_id/.test(src) && /order_ref: t\.order_id, event_at: t\.event_at/.test(src) && /category: t\.category_id/.test(src) && /currency: t\.currency_code/.test(src));
  check('a field that only ends in a word of ours is not called stored', fieldHome('yango', 'orders/list', 'driver_work_rule.id').state === 'record' && fieldHome('hotel', 'trip-report', 'authorization._id').state === 'record');
  check('a credential dropped on purpose is "no", and says so', fieldHome('hotel', 'trip-report', 'driver.password').state === 'no' && /on purpose/.test(fieldHome('hotel', 'trip-report', 'driver.password').where));
  check('a field nobody has named takes the endpoint’s own default', fieldHome('yango', 'orders/list', 'brand_new').state === 'record' && fieldHome('uber', 'vehicles', 'brand_new').state === 'no');
  check('an endpoint this file does not know has no answer of its own', fieldHome('uber', 'something-new', 'x') === null && notInColumn('uber', 'something-new', [F('x')]) === null);
  check('the fleet in the name is not part of the endpoint', endpointOf('bolt', 'egari:getFleetOrders').base === 'getFleetOrders' && endpointOf('bolt', 'egari:getFleetOrders').fleet === 'egari');
  check('an always-empty field is not counted as lost', JSON.stringify(notInColumn('yango', 'orders/list', [F('flags', 0), F('events')])) === '["events"]');
  /* The collectors' alias tables are what the raw-field inventory on
     Collection health reads: the two may not disagree about a mapped field. */
  const lost = [];
  for (const [p, e, t] of [['fms', 'GetTripPassenger', 'fms'], ['hotel', 'trip-report', 'hotel']]) {
    for (const k of Object.keys(RAW_ALIASES.trip[t])) if (fieldHome(p, e, k).state !== 'stored') lost.push(`${p} ${k}`);
  }
  check('every trip field the collectors’ own table maps is stored here too', lost.length === 0, lost.join(', '));
  check('every endpoint has a plain name, with no code in it', Object.values(ENDPOINTS).every((e) => /^[A-Z][a-z ,]+$/.test(e.name)), JSON.stringify(Object.values(ENDPOINTS).map((e) => e.name)));
}

console.log('\nwhat an answer was');
{
  const refusal = [F('code', 100, ['503']), F('error_hint', 100, ['COMPANIES_NOT_ALLOWED']), F('message', 100, ['NOT_AUTHORIZED'])];
  check('a refusal inside a 200: Bolt’s, for a company the login does not cover', outcomeOf(row('bolt', 'ecosine:getDrivers', { record_count: 0, fields: refusal })).outcome === 'refused'
    && /does not cover this company/.test(outcomeOf(row('bolt', 'ecosine:getDrivers', { record_count: 0, fields: refusal })).said));
  check('…and the daily check itself now records it as one', payloadError({ code: 503, error_hint: 'COMPANIES_NOT_ALLOWED', message: 'NOT_AUTHORIZED' }) !== null);
  check('…while Bolt’s code 0 is a success with nothing in it', payloadError({ code: 0, message: 'OK' }) === null);
  const down = outcomeOf(row('cabman', 'egari:GetIVDData', { ok: false, http_status: null, record_count: null, fields: null, error: 'TypeError: fetch failed (UND_ERR_CONNECT_TIMEOUT) https://x' }));
  check('never reached: a timeout is no answer at all', down.outcome === 'unreachable' && down.said === 'No connection (timeout)', JSON.stringify(down));
  check('a 404 and a 400 each say what they are', outcomeOf(row('bolt', 'egari:getCompanyEarnings', { ok: false, http_status: 404 })).said === 'Not found (404)' && outcomeOf(row('fms', 'egari:GetVehicleCurrentDetails', { ok: false, http_status: 400 })).said === 'Request rejected (400)');
  check('no login set is not a refusal', outcomeOf(row('uber', 'x', { ok: false, http_status: null, fields: null, error: 'Error: UBER_WEB_COOKIE not set (session expired?)' })).outcome === 'not_asked');
  check('a record with a field called message is still data', outcomeOf(row('uber', 'transactions', { fields: [F('message'), F('amount')] })).outcome === 'data' && !isErrorOnly(['message', 'amount']) && !isErrorOnly(['code', 'status']));
}

console.log('\nthe whole answer');
{
  const rows = [
    row('yango', 'transactions/list', { fields: JSON.stringify([F('category_id', 100, ['tip']), F('external_event_id')]), unmapped: ['category_id', 'external_event_id'] }),
    row('bolt', 'egari:getFleetOrders', { fields: [F('order_price.tip'), F('order_price.cancellation_fee'), F('driver_phone')], unmapped: ['order_price.tip', 'driver_phone'] }),
    row('bolt', 'ecosine:getFleetOrders', { record_count: 0, fields: [F('code', 100, ['503']), F('error_hint', 100, ['COMPANIES_NOT_ALLOWED']), F('message', 100, ['NOT_AUTHORIZED'])], unmapped: ['code', 'error_hint', 'message'] }),
    row('cabman', 'GetIVDData', { probed_at: '2026-08-25T07:09:00Z', fields: [F('VehicleID')] }),
    row('uber', 'cash-block-scope:egari', { fields: [F('asked'), F('granted', 100, ['no'])] }),
    row('uber', 'earner-history:present', { fields: [F('money', 100, ['yes', 'no'])], unmapped: ['money'], record_count: 10 }),
  ];
  const { analystRoutes } = await import('../api/analytics_routes.js');
  let handler; const app = { get: (path, h) => { if (path === '/api/probe/results') handler = h; }, post: () => {} };
  analystRoutes(app, { q: async () => rows, wrap: (h) => h, range: () => [] });
  let out; await handler({ query: {} }, { json: (x) => { out = x; } });
  const s = (p, n) => out.surfaces.find((x) => x.provider === p && x.surface === n);
  check('the route: fields, counts and the outcome of every row', s('yango', 'transactions/list').stored_n === 1 && s('yango', 'transactions/list').record_n === 1 && JSON.stringify(s('yango', 'transactions/list').unmapped) === '["external_event_id"]', JSON.stringify(s('yango', 'transactions/list')));
  check('a refused endpoint’s error fields are in no count', s('bolt', 'ecosine:getFleetOrders').sent_n === 0 && s('bolt', 'ecosine:getFleetOrders').unmapped === null);
  check('an answer from before each fleet was asked apart is retired', s('cabman', 'GetIVDData').retired === true && s('bolt', 'egari:getFleetOrders').retired === false);
  check('a yes or no question is answered and its note is not a provider’s field', s('uber', 'cash-block-scope:egari').check.answer === 'no' && s('uber', 'cash-block-scope:egari').fleet === 'egari' && s('uber', 'earner-history:present').check.answer === 'yes' && s('uber', 'earner-history:present').sent_n === 0);
  check('failing names what was refused, not what the old flag said', JSON.stringify(out.failing.map((x) => x.surface)) === '["ecosine:getFleetOrders"]', JSON.stringify(out.failing));
  const m = (f) => out.money_fields.find((x) => x.provider === 'bolt' && x.field === f);
  check('money: the tip is read by the money pages, the cancellation fee is on no page, for Egari only', m('Tip').state === 'stored' && m('Cancellation fee').state === 'record' && JSON.stringify([m('Tip').fleets_with, m('Tip').fleets_without]) === '[["egari"],["ecosine"]]', JSON.stringify([m('Tip'), m('Cancellation fee')]));
  const eb = readFileSync('api/where_money_routes.js', 'utf8') + readFileSync('api/earnings_breakdown_routes.js', 'utf8');
  check('…and what is called read is read: tip, toll, booking fee and cash discount in the money routes, the other two in none', ['tip', 'toll_fee', 'booking_fee', 'cash_discount'].every((k) => eb.includes(`'${k}'`)) && !/cancellation_fee|in_app_discount/.test(eb));
  check('every money field names a real endpoint', MONEY_FIELDS.every((x) => ENDPOINTS[`${x.provider}/${x.endpoint}`]));
  check('nothing stored yet: an empty answer, not a failure', readProbe([]).surfaces.length === 0 && readProbe([]).last_probe === null);
}

console.log('\nexamples and words');
{
  const hide = ['driver.lastName', 'driver_profile.name', 'phone', 'car.vin', 'Plate No', 'address_from.address', 'address_from.lat', 'order.short_id', 'driverInfo.driverUuid', 'car.callsign', 'roomNumber', '_id', 'driver.first_name'];
  const show = ['category_id', 'group_id', 'Alert Name', 'category_info.name', 'FuelTypeName', 'color_name', 'CompanyName', 'platform', 'driving_at', 'paymentMethod', 'status', 'driver_cancelled_reason'];
  check('a name, a phone, a plate, a place or an id is never an example', hide.every(personalField), hide.filter((k) => !personalField(k)).join(', '));
  check('a kind is', !show.some(personalField), show.filter(personalField).join(', '));
  check('the kind of a field in words', typeWord('boolean') === 'yes or no' && typeWord('array') === 'list' && typeWord(null) === 'empty');
}
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
