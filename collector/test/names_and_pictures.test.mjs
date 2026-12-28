/* EVERY FORM THAT NAMES A DRIVER OR ADDS A PICTURE, FOR THE ROLE THAT FILLS IT.
   ─────────────────────────────────────────────────────────────────────────
   RUN (docs/RUN-PLAN.md), 2026-12-28. Tried as each role on a practice copy:
   the Leave form had nobody to choose for the HR officer, the Handover form
   nobody for Operations and the Technician, and a picture sent from either was
   refused with the one word "withheld". Both went through the cash desk's
   addresses. This holds the two new addresses, who may use them by the access
   list, and that no form goes back to the old ones.

   Reverted 2026-12-28, each watched to fail: peopleList() reading
   /api/ledger/people again (section 3); POINTS_AT.car without the handover line
   (section 2, the signature is not shown to the person who took it); the
   refusal printing the code of the right (section 4). */
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { applySchema } from './schema.mjs';
import { mountAll } from './mount.mjs';
import { lookupEntry } from '../api/access/manifest.js';
import { ROLES, ROLE, CAP, cannotSentence } from '../api/public/access_model.js';
import { subjectsFor, liftForRoles } from '../api/access/shape.js';
import { clearPersonMapCache } from '../api/person_map.js';

let pass = 0; let fail = 0;
const check = (n, ok, x = '') => { if (ok) { pass += 1; console.log(`  ✓ ${n}`); } else { fail += 1; console.log(`  ✗ ${n} ${x}`); } };

const db = new PGlite(); await applySchema(db);
const { port, server } = await mountAll(db); const base = `http://127.0.0.1:${port}`;
const q = async (t, v = []) => (await db.query(t, v)).rows;
const get = async (p) => { const r = await fetch(base + p); return { status: r.status, body: await r.json().catch(() => null) }; };

console.log('\n1. the names a form chooses from');
await q(`INSERT INTO driver (id, full_name) VALUES (901, 'Test Driver One'), (902, 'Test Driver Two'), (903, NULL)`);
await q(`INSERT INTO driver_platform_id (driver_id, platform, external_id, basis) VALUES (901, 'bolt', 'b-901', 'test')`).catch(async () => q(`INSERT INTO driver_platform_id (driver_id, platform, external_id) VALUES (901, 'bolt', 'b-901')`));
await q(`INSERT INTO driver_platform_state (platform, driver_ext_id, fleet_id) VALUES ('bolt', 'b-901', 'egari')`);
clearPersonMapCache();
const names = await get('/api/people/names');
check('everybody with a name, in order, and a name is all it carries', names.status === 200 && JSON.stringify(names.body.people) === JSON.stringify([{ person_id: 901, name: 'Test Driver One' }, { person_id: 902, name: 'Test Driver Two' }]), JSON.stringify(names.body));
check('one fleet’s names are those with an account of it', (await get('/api/people/names?fleet=egari')).body.people.map((p) => p.person_id).join() === '901' && (await get('/api/people/names?fleet=ecosine')).body.people.length === 0);

console.log('\n2. pictures that belong to a car');
const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64, 7)]);
const pdf = Buffer.from('%PDF-1.4 made up for a test, long enough to read');
const send = async (kind, bytes, type, by = 'ahsan') => { const r = await fetch(`${base}/api/picture/${kind}?by=${by}`, { method: 'POST', headers: { 'content-type': type }, body: bytes }); return { status: r.status, body: await r.json() }; };
const up = await send('car', png, 'image/png'); const sha = createHash('sha256').update(png).digest('hex');
check('a picture is kept under its fingerprint', up.status === 200 && up.body.sha256 === sha && up.body.already_held === false, JSON.stringify(up));
check('the same picture again is kept once and says so', (await send('car', png, 'image/png')).body.already_held === true && (await q(`SELECT count(*)::int AS n FROM driver_ledger_receipt`))[0].n === 1);
check('a PDF is a proof too', (await send('car', pdf, 'application/pdf')).status === 200);
check('a file that is not what its name says is refused in words', (await send('car', pdf, 'image/png')).status === 415);
check('a sender nobody named is refused', (await send('car', png, 'image/png', 'nobody')).status === 400);
check('a picture no car record points at is not shown', (await fetch(`${base}/api/picture/car/${sha}`)).status === 404);
await q(`INSERT INTO car (id, vin) VALUES (77, 'MADEUPVIN00000077')`).catch(() => q(`INSERT INTO car (id) VALUES (77)`));
await q(`INSERT INTO car_handover (car_id, plate, at, to_person, to_signed, entered_by) VALUES (77, 'T00077', now(), 901, $1, 'ahsan')`, [sha]);
const shown = await fetch(`${base}/api/picture/car/${sha}`);
check('a signature on a handover is shown to whoever sees cars', shown.status === 200 && shown.headers.get('content-type') === 'image/png' && Buffer.from(await shown.arrayBuffer()).equals(png));
check('…and not through the door of a person', (await fetch(`${base}/api/picture/person/${sha}`)).status === 404);

console.log('\n3. no form went back to the cash desk’s list');
const PUB = new URL('../api/public/', import.meta.url);
const uses = readdirSync(PUB).filter((f) => f.endsWith('.js') && /['"`]\/api\/ledger\/people/.test(readFileSync(new URL(f, PUB), 'utf8')));
check('only pages about cash read the cash list of people', uses.every((f) => ['card_panel.js', 'deposit_core.js', 'importsheet.js'].includes(f)), uses.join(', '));
const hand = readFileSync(new URL('handover.js', PUB), 'utf8');
check('a handover sends and shows its pictures through the car’s door', !hand.includes('/api/ledger/receipt') && (hand.match(/recorder\(\), (?:door \|\| )?'car'\)/g) || []).length === 2);

console.log('\n4. who may, by the access list');
const levels = (code, e) => { const L = { ...ROLE[code].levels }; return liftForRoles(L, e, [code]); };
const opens = (code, m, p) => { const e = lookupEntry(m, p); const L = levels(code, e); return subjectsFor(e, [code]).some((c) => ['M', 'F'].includes(L[c])) && (!e.cap || code === 'OWN' || [e.cap, ...(e.capAny || [])].some((c) => ROLE[code].caps.includes(c))); };
for (const [code, m, p, what] of [
  ['HRO', 'GET', '/api/people/names', 'HR chooses a driver on the Leave form'], ['OPS', 'GET', '/api/people/names', 'Operations chooses a driver on a handover'],
  ['TEC', 'GET', '/api/people/names', 'the Technician too'], ['SAF', 'GET', '/api/people/names', 'Safety names another driver'],
  ['OPS', 'POST', '/api/picture/car', 'Operations sends a signature'], ['TEC', 'POST', '/api/picture/car', 'the Technician sends a photo'], ['SAF', 'POST', '/api/cars/paper', 'Safety records a renewed paper'],
  ['HRO', 'POST', '/api/picture/person', 'HR sends the picture of a renewed card'],
  ['FIN', 'GET', '/api/salik/doubtful', 'Finance opens the crossings it must decide'], ['FIN', 'GET', '/api/pay/contracts', 'Finance opens the wages it must approve'], ['FIN', 'POST', '/api/pay/contract/answer', 'Finance approves one'],
  ['CLK', 'GET', '/api/card/review', 'the cash desk opens the card payments with no driver'], ['CLK', 'POST', '/api/card/link', 'the cash desk says whose they are'], ['FIN', 'POST', '/api/card/link', 'Finance too'],
  ['FIN', 'GET', '/api/charging/review', 'Finance opens the charging wallets with no driver'], ['FIN', 'POST', '/api/charging/link', 'Finance says whose they are']]) check(what, opens(code, m, p));
check('Finance sees who is on the hotel plan, the last day it pays by, and the pick-up of a hotel ride', levels('FIN', lookupEntry('GET', '/api/pay/terms')).HR === 'F' && levels('FIN', lookupEntry('GET', '/api/pay/service')).HR === 'F' && ['rides', 'one'].every((x) => levels('FIN', lookupEntry('GET', `/api/hotel-invoices/${x}`)).LOC === 'F'));
check('…and nowhere else: the HR export stays closed to it', !levels('FIN', lookupEntry('GET', '/api/hr-roster')).HR);
check('the Analyst, who also sees payouts, does not get in by Finance’s door', !opens('ANL', 'GET', '/api/pay/contracts'));
check('the Cash desk does not get a car’s pictures', !opens('CLK', 'GET', '/api/picture/car/x'));
const said = cannotSentence(['garage.record']);
check('a refusal says what in words and who can', said === 'Your role cannot do this: open and update garage visits. Operations manager, Fleet technician and the Owner can.', said);
check('no action is left without a name to print', ROLES.every((r) => r.caps.every((c) => CAP[c]?.name && cannotSentence([c]).startsWith(`Your role cannot do this: ${CAP[c].name.replace(/^[A-Z](?=[a-z])/, (x) => x.toLowerCase())}.`))));

server?.close?.(); await db.close();
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
