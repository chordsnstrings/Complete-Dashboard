/* EVERY ANSWER, SEARCHED FOR A FIGURE NO RULE COVERS (ULM audit r5, 2026-12-28).
   ─────────────────────────────────────────────────────────────────────────────
   What a role may not see is taken out of an answer by the rules in
   api/access/manifest.json, path by path. A figure somebody adds to an answer
   and to no rule is shown to everybody who may open the address: 21 addresses
   had one, among them the money inside a driver's statement for the technician
   and a driver's receipt text, with its amount, for whoever reads text messages.
   Reading the rules cannot find that; only the answers can.

   So: the stand-in app is asked for every address, each rule takes out what it
   names, and what is LEFT is looked through for a name that says money, a place,
   a phone number or a paper. One that is not a count is a failure, with the
   address and the path, for the roles that hold no class of that kind there. */
import { everyAnswer } from './answers.mjs';
import { allEntries } from '../api/access/manifest.js';
import { transform, parsePath, liftLevels, liftForRoles, subjectsFor, shapeBody } from '../api/access/shape.js';
import { ROLES, rank } from '../api/public/access_model.js';

let pass = 0; let fail = 0;
const check = (n, ok, x = '') => { if (ok) { pass += 1; console.log(`  \u2713 ${n}`); } else { fail += 1; console.log(`  \u2717 ${n} ${x}`); } };

const KINDS = {
  MONEY: { classes: ['EARN', 'CASH', 'SAL', 'REV', 'PAY', 'COST', 'GAR'],
    name: /(aed|amount|total|balance|net|gross|price|fare|cost|salary|wage|paid|owed|due|bill|earn|revenue|money|cash|fee|payout|share|profit|loss|value|worth|deposit|advance|charge|spent|income|commission|tips?|refund|limit|target|exposure|outstanding|received|statement|bank|collected)/i },
  LOC: { classes: ['LOC'], name: /(^|_)(lat|lng|lon|latitude|longitude|addr|address|pickup|dropoff|place|area|location|where|zone|h3|cell)(_|$)/i },
  CT: { classes: ['CT'], name: /phone|mobile|email|whatsapp|contact/i },
  DOC: { classes: ['DOC'], name: /licen[cs]e|emirates|passport|visa|permit|eid|expir/i },
};
/* Names that count things, whatever they are beside. */
const COUNTS = new RegExp(`^(${[
  '(un)?priced(_.*)?', '.*_(days|trips|bookings|jobs|km|pct|n|h|min|share|coverage|total|drivers|vehicles|fixes|pickups|periods|days_priced|days_unpriced|days_charged|entry_id|href|basis|caveat)',
  '(days|cars|worked|unpriced|value_coverage|share)_.*', 'total_(so_far|rows)', '(chargeable|uncharged|accounted_fare|uber_fee)_bookings', 'charges', 'charged_without_booking', 'cost_unknown', 'in_totals',
  'earning', 'moved_unpaid', 'drove_unpaid', 'others_earning', 'cannot_earn', 'awaiting_feed', '[ab]_unvalued', 'derived_fares', 'channel_not_collected', 'number_shared', 'overdue', 'with_(pickup|dropoff)', 'same_area', 'second_person_aed', 'limit', 't_multiplier',
  'expired', 'expiring_45', 'with_emirates_id', 'licence_(from_hr|typed|disagreements|precedence)', 'distinct_licence_numbers', 'anything_expiring', 'no_address',
].join('|')})$`);
/* Looked at one by one and left, with the reason. */
const LEFT = {
  '/api/analyst/rules': /^materiality\./,                                    // the size a finding must have
  '/api/capacity': /^(target_(bookings|low|high))$/,                         // a number of bookings
  '/api/breaks': /^\[\]\.value_(from|to)$/,                                  // a number of bookings
  '/api/driver/standing': /^metrics\[\]\.value$/,                          // a count or money by its key: the rules read the key (metrics[key=revenue])
  '/api/cars/file': /^handovers\[\]\.place$/, '/api/cars/handovers': /^rows\[\]\.place$/, '/api/cars/handover': /place$/,   // the desk a car was given at
  '/api/compliance/vehicles': /^rows\[\]\.expires_at$/, '/api/economics/assets': /^rows\[\]\.soonest_expiry$/, '/api/cars/papers': /expir/,   // a car's paper, not a person's
  '/api/ledger/entries': /^entries\[\]\.receipt\.expires_on$/,               // until when the picture is kept
  '/api/settings': /^\[\]\.expiry\.expires_at$/,                             // a login's last day
  '/api/retention': /^flow\[\]\.net$/,                                       // people in less people out
  '/api/events/web': /area$/,                                                // where a concert is
  '/api/forecast': /share$/, '/api/upkeep/service': /^due\[\]\.share$/,      // a part of the way to a service
  '/api/tesla/control': /^(limit_usd|spent\.usd)$/,                         // what our commands may cost at Tesla: told to whoever sends one
  '/api/sms/log': /cost$/,                                                   // what the text itself cost
  '/api/pay/leave/days': /\.(earned|unpaid)$/,                               // days of leave
  '/api/airport': /^airports\[\]\.l(at|on)$|^impact\.revenue_per_pickup$/, '/api/accidents': /^rows\[\]\.place$/, '/api/desk/complaint': /^item_where/, '/api/upkeep/parts': /place$/,   // an airport; where a report says it happened; a shelf
  '/api/tesla/fleet': /service\.place$/, '/api/tesla/car': /place$/, '/api/to-do/emails': /address$/,   // a workshop; an address in the Contact class
  '/api/vehicle/profile': /^documents/, '/api/vehicles/directory': /soonest_expiry$/, '/api/playbook': /^actions\[\]\.detail\[\]\.expires_at$/,   // a car's papers
  '/api/hotel-invoices': /address$/, '/api/hotel-invoices/one': /address$/,  // a company's address on its invoice
};

process.env.TZ = 'UTC';
const { app } = await import('../mockapi.mjs');
const server = app.listen(0); await new Promise((r) => { server.once('listening', r); });
const quiet = console.error; console.error = () => {};
const data = await everyAnswer(`http://127.0.0.1:${server.address().port}`);
console.error = quiet; server.close();

const entries = allEntries().filter((e) => e.method === 'GET' && !e.self && !e.public);
const answered = entries.filter((e) => data[e.path]?.j && data[e.path].st < 400);
console.log('\n1 \u00b7 every address is asked');
check(`the stand-in app answers most of them (${answered.length} of ${entries.length})`, answered.length > 270, String(answered.length));

function* leaves(v, path = '') {
  if (v == null) return;
  if (typeof v !== 'object') { yield [path, v]; return; }
  if (Array.isArray(v)) { for (const x of v) yield* leaves(x, `${path}[]`); return; }
  for (const k of Object.keys(v)) if (k !== '_withheld') yield* leaves(v[k], path ? `${path}.${k}` : k);
}
/** This role's levels on this address, or null where the gate refuses it. */
function levelsAt(e, r) {
  const L = { ...r.levels }; liftLevels(L, e); liftForRoles(L, e, [r.code]);
  const s = subjectsFor(e, [r.code]).map((c) => L[c] || '').sort((x, y) => rank(y) - rank(x))[0];
  if (!s || (['record', 'list'].includes(e.grain) && (s === 'A' || r.device))) return null;
  if ((e.whole || []).some((c) => !L[c] || (L[c] === 'A' && e.grain !== 'aggregate'))) return null;
  if (e.cap && ![e.cap, ...(e.capAny || [])].some((c) => r.caps.includes(c))) return null;
  return L;
}
/** What of this kind no rule names, for the roles that hold none of its classes in full. */
function uncovered(e, body, kind) {
  const { classes, name } = KINDS[kind];
  const roles = ROLES.filter((r) => { const L = levelsAt(e, r); return L && !classes.some((c) => L[c] === 'F' || (kind === 'LOC' && L[c] === 'A')); });   // an area's name in a total is what "totals only" means
  if (!roles.length) return [];
  const seen = new Map();
  /* What the shaper leaves for the role that sees most of it: rules by path, and the names it always masks. */
  for (const r of roles) for (const [p, v] of leaves(shapeBody(structuredClone(body), e, levelsAt(e, r), {}).body)) if (!seen.has(p)) seen.set(p, [v, r.code]);
  return [...seen].filter(([p, [v]]) => {
    const k = p.replace(/\[\]/g, '').split('.').pop();
    if (typeof v === 'boolean' || !name.test(k) || /\u2022/.test(String(v))) return false;
    if (kind === 'MONEY' && !/^-?\d+(\.\d+)?$/.test(String(v))) return false;
    if (kind === 'CT' && !/\d{5}|@/.test(String(v))) return false;
    if (kind === 'LOC' && typeof v === 'string' && !/[a-z]{3}/i.test(v)) return false;
    return !COUNTS.test(k) && k !== 'total' && !LEFT[e.path]?.test(p);
  }).map(([p, [v, r]]) => `${kind} ${e.path} ${p}=${JSON.stringify(v).slice(0, 24)} (${r})`);
}

console.log('\n2 \u00b7 nothing of a kind a role may not see is left without a rule');
for (const kind of Object.keys(KINDS)) {
  const found = answered.flatMap((e) => uncovered(e, data[e.path].j, kind));
  check(`${{ MONEY: 'money', LOC: 'places', CT: 'phone numbers and addresses', DOC: 'papers' }[kind]}`, !found.length, `\n      ${found.slice(0, 12).join('\n      ')}`);
}
/* `total` counts rows everywhere but where it is money, and there a rule names it. */
{ const money = answered.flatMap((e) => [...leaves((() => { const b = structuredClone(data[e.path].j); for (const f of e.fields || []) for (const p of f.paths) transform(b, parsePath(p), () => null); return b; })())]
    .filter(([p, v]) => /(^|\.)total$/.test(p) && typeof v === 'number' && !Number.isInteger(v) && !['COST', 'CASH', 'SAL', 'PAY', 'REV', 'EARN', 'GAR'].includes(e.subject)).map(([p, v]) => `${e.path} ${p}=${v}`));
  const left = money.filter((x) => !/^\/api\/performance\/fleet .*split\.total/.test(x));
  check('no total with fils in it is left without a rule either', !left.length, left.slice(0, 8).join(' | ')); }

console.log('\n3 \u00b7 the walk itself sees one that is left out');
{ const e = answered.find((x) => x.path === '/api/driver/kpis'); const b = structuredClone(data[e.path].j); b.new_net_revenue = 5130.25; b.last_dropoff_area = 'Al Barsha';
  check('a figure added to an answer and to no rule is found', uncovered(e, b, 'MONEY').some((x) => /new_net_revenue/.test(x)));
  /* Found by this suite on its first run: the Dispatcher read the day each driver's licence ends among the day's actions. */
  const pb = entries.find((x) => x.path === '/api/playbook'); const body = { actions: [{ id: 'renew_documents', detail: [{ plate: 'T1', expires_at: '2027-01-02', days_left: 5 }] }, { id: 'renew_licences', detail: [{ driver: 'Made-up Driver', expires_at: '2027-01-03', days_left: 6 }] }] };
  const [car, lic] = shapeBody(body, pb, levelsAt(pb, ROLES.find((r) => r.code === 'DSP')), {}).body.actions;
  check('a driver’s licence day is a paper of theirs, a car’s is not', car.detail[0].expires_at === '2027-01-02' && lic.detail[0].expires_at == null && lic.detail[0].days_left == null, JSON.stringify(lic));
  check('…and a place', uncovered(e, b, 'LOC').some((x) => /last_dropoff_area/.test(x))); }

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
