/* DRIVERS OF OUR OWN: BEFORE THE FIRST TRIP, THE DRIVER SHEET, THE MOBILE, THE
   FLEET, AND AN ACCOUNT THAT IS NOT THEIRS.
   ─────────────────────────────────────────────────────────────────────────
   RUN (docs/RUN-PLAN.md), 2026-12-28; sql/schema_v181.sql, api/people_routes.js,
   api/people_sheet.js, src/people_join.js, src/persons.js, src/driver_sms.js.
   The real routes over a small database. Made-up people, numbers and accounts.

   REVERSIONS (each run 2026-12-28 against this file, failed as named, put back):
     persons.js, claims.personFor out                 → the first trip makes a second record
     persons.js, rematchLatest out                    → still "not matched" on Papers due
     persons.js, the cut edges out                    → a new account goes to the old record
     persons.js, keptApart out of foldComponent       → a confirmed link is asked to join them
     driver_sms.js, the set number not looked at      → texts go to the old number
     work.js, fleet_set out                           → the fleet is the accounts' guess
     people_sheet.js, `|| w?.joined` as the only day  → leave left refused beside its joining date
     people_sheet.js, the name check of a number out  → a wage lands on another driver
     people_routes.js, the second-person test out     → one person fills and approves
     work_routes.js, `own` out of answerMany          → an approver approves what they typed
   The review of 2026-12-28, section 10:
     people_sheet.js, a name taken for the driver     → a wage on the man with the same name
     people_routes.js, hrNumbers out of either form   → "no other driver has this mobile"
     people_sheet.js, hrNumbers out of the row        → the sheet sets another man's number
     people_join.js, the leaver left in               → his old number takes a new man's account
     person_fleet.js, driver_fleet not read           → a moved driver on the old fleet's list
     people_todo.js, `gone` out                       → a driver who left is late for ever */
import { PGlite } from '@electric-sql/pglite';
import { applySchema } from './schema.mjs';
import { mountAll } from './mount.mjs';
import { refreshPersons, foldComponent } from '../src/persons.js';
import { followPayFold } from '../src/pay/fold.js';
import { loadPhoneBook, phoneFor } from '../src/driver_sms.js';
import { holderOf, whoBook } from '../api/driver_page.js';
import { todoItems } from '../api/people_todo.js';
import { handClaims } from '../src/people_join.js';
import { peopleNames } from '../api/people_routes.js';
import { working } from '../api/text_routes.js';
import { clearIdentityLinkCache } from '../api/identity_links.js';
import { ibanProblem } from '../src/pay/iban.js';
import { dubaiIso } from '../src/util.js';

process.env.PAY_BY_DRIVER = 'practice';
let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? (pass++, console.log(`  ✓ ${n}`)) : (fail++, console.log(`  ✗ ${n} ${typeof x === 'string' ? x : JSON.stringify(x)}`)); };
const pg = new PGlite(); await applySchema(pg);
const q = async (t, v) => (await pg.query(t, v)).rows;
const { port, server } = await mountAll(pg); const base = `http://127.0.0.1:${port}`;
const get = async (p) => { const r = await fetch(base + p); return { status: r.status, body: await r.json().catch(() => null) }; };
const post = async (p, b) => { const r = await fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ by: 'ahsan', dry_run: false, ...b }) }); return { status: r.status, body: await r.json() }; };
const today = dubaiIso(); const ago = (n) => new Date(Date.parse(`${today}T12:00:00Z`) - n * 864e5).toISOString().slice(0, 10);
/* An account of a bank that does not exist, with check digits that add up. */
const iban = (n) => { const b = `999${String(n).padStart(16, '0')}`; for (let c = 2; c < 99; c += 1) { const v = `AE${String(c).padStart(2, '0')}${b}`; if (!ibanProblem(v)) return v; } return null; };
const mob = (n) => `9715000${String(n).padStart(5, '0')}`; const typed = (n) => `0${mob(n).slice(3)}`;
await q(`INSERT INTO fleet (id, name) VALUES ('ecosine', 'Ecosine'), ('egari', 'Egari') ON CONFLICT (id) DO UPDATE SET name = excluded.name`);
const account = async (platform, ext, name, { phone = null, fleet = 'ecosine', trips = [] } = {}) => {
  await q(`INSERT INTO driver_platform_state (platform, driver_ext_id, full_name, state, fleet_id) VALUES ($1, $2, $3, 'active', $4) ON CONFLICT DO NOTHING`, [platform, ext, name, fleet]);
  await q(`INSERT INTO driver_compliance (platform, driver_ext_id, full_name, phone) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING`, [platform, ext, name, phone]);
  for (const [i, d] of trips.entries()) { await q(`INSERT INTO trip (platform, fleet_id, external_id, driver_ext_id, driver_name, plate, status, requested_at) VALUES ($1, $2, $3, $4, $5, 'T00077', 'completed', $6)`, [platform, fleet, `${ext}-${i}`, ext, name, `${d}T08:00:00Z`]); await q(`INSERT INTO driver_day (driver_ext_id, day, fleet_id, platforms, trips, completed, fares) VALUES ($1, $2::date, $3, ARRAY[$4], 1, 1, 50) ON CONFLICT DO NOTHING`, [ext, d, fleet, platform]); }
};
const recordOf = async (ext) => (await q(`SELECT driver_id::int AS id, basis FROM driver_platform_id WHERE external_id = $1 AND detached_at IS NULL`, [ext]))[0] || null;

console.log('1. a driver before the first trip');
const one = { name: 'Test Driver One', phone: typed(1), fleet_id: 'ecosine', category: 'commissioned', joined: ago(3) };
const dry = await post('/api/people/driver', { ...one, dry_run: true });
check('the check says what would happen and keeps nothing', dry.status === 200 && dry.body.dry_run && /Commissioned Driver, Ecosine, from/.test(dry.body.sentence) && (await q(`SELECT count(*)::int AS n FROM driver`))[0].n === 0, dry);
const made = await post('/api/people/driver', one); const first = made.body.person_id;
check('saved: the record, the mobile, the fleet and the category stand at once', made.status === 200 && first > 0 && (await q(`SELECT (SELECT phone FROM driver_phone WHERE person_id = $1 AND ended_at IS NULL) AS phone, (SELECT fleet_id FROM driver_fleet WHERE person_id = $1) AS fleet, (SELECT subcategory FROM driver_category_change WHERE person_id = $1) AS cat`, [first])).map((r) => [r.phone, r.fleet, r.cat].join())[0] === `${mob(1)},ecosine,commissioned`, made);
check('…and the joining date waits on Contracts for a second person', (await get('/api/pay/contracts')).body.waiting.filter((w) => w.person_id === first && w.kind === 'joined' && w.value === ago(3)).length === 1);
const again = await post('/api/people/driver', { ...one, name: 'Test Driver Other' });
check('the same mobile again: refused, and it says whose record it is', again.status === 409 && again.body.person_id === first && /Test Driver One/.test(again.body.detail), again);
const twin = await post('/api/people/driver', { ...one, name: 'ONE, Test Driver', phone: typed(2) });
check('the same name, however it is written: asked, not refused', twin.status === 409 && twin.body.same_name === true && twin.body.person_id === first, twin);
const second = (await post('/api/people/driver', { ...one, name: 'One Test Driver', phone: typed(2), same_name: true, bolt_id: 'BOLT-Expected-2' })).body.person_id;
check('…and saved once somebody says it is another person', second > 0 && second !== first);
check('neither a mobile nor an id: refused, because nothing could join the first trip to it', (await post('/api/people/driver', { ...one, name: 'Test Driver Nobody', phone: '' })).status === 400);
check('a joining date a year ahead is refused', (await post('/api/people/driver', { ...one, name: 'Test Driver Nobody', phone: typed(3), joined: ago(-365) })).status === 400);
const hired = (await post('/api/people/driver', { ...one, name: 'Test Driver Three', phone: typed(3) })).body.person_id;

console.log('\n2. the first account finds that record by itself');
await q(`INSERT INTO hr_roster_upload (id, sha256, export_date, export_date_from, byte_len, rows_read, uploaded_by, summary) VALUES (1, repeat('a', 64), $1, 'filename', 10, 2, 'test', '{}')`, [ago(1)]);
await q(`INSERT INTO hr_roster_row (upload_id, fleet_id, employee_id, full_name, phone, bolt_id, match_basis, matched_accounts) VALUES (1, 'ecosine', 'E1', 'Test Driver One', $1, NULL, 'none', '[]'), (1, 'ecosine', 'E4', 'Test Driver Four', $2, 'bolt-four', 'none', '[]')`, [mob(1), mob(4)]);
await account('uber', 'u-one', 'Test D. One', { phone: `+${mob(1)}`, trips: [ago(1)] });
await account('bolt', 'bolt-expected-2', 'Somebody Else Entirely', { trips: [ago(1)] });
await account('bolt', 'bolt-four', 'Test Driver Four', { trips: [ago(1)] });
await account('uber', 'u-nobody', 'Test Driver Three', { phone: `+${mob(99)}`, trips: [ago(1)] });
const t1 = await refreshPersons(pg);
check('joined by the mobile', (await recordOf('u-one'))?.id === first && (await recordOf('u-one')).basis === 'office', [await recordOf('u-one'), first, t1]);
check('joined by the platform id we were told to expect, whatever its letters', (await recordOf('bolt-expected-2'))?.id === second, await recordOf('bolt-expected-2'));
check('a name alone joins nobody', (await recordOf('u-nobody'))?.id !== hired && t1.joined_to_added === 2, [t1, await recordOf('u-nobody')]);
const hr = await q(`SELECT employee_id, match_basis, jsonb_array_length(matched_accounts) AS n FROM hr_roster_row ORDER BY employee_id`);
check('and HR’s list is read against them again, so nobody stands twice on Papers due', hr.every((r) => r.match_basis !== 'none' && r.n === 1) && t1.hr_rematched === 2, [hr, t1]);
const t2 = await refreshPersons(pg);
check('a second pass changes nothing', t2.joined_to_added === 0 && t2.hr_rematched === 0 && (await recordOf('u-one')).id === first, t2);
const added = (await get('/api/people/added')).body;
check('the page’s list puts the ones still without an account first', added.people[0].name === 'Test Driver Three' && added.people[0].accounts === 0 && added.people.find((p) => p.person_id === first).accounts === 1, added.people);

await q(`INSERT INTO driver_page_setting (open, audience, answers_by, why, set_by) VALUES (true, 'everyone', 'the cash desk', 'a test', 'test')`);
console.log('\n3. the mobile HR sets comes first');
const phoneOf = async (pid) => phoneFor(await loadPhoneBook(q), String(pid)); const signIn = async (n) => holderOf(await whoBook(q), n);
await account('uber', 'u-five', 'Test Driver Five', { phone: `+${mob(5)}`, trips: [ago(1)] }); await refreshPersons(pg); const five = (await recordOf('u-five')).id;
check('before: the number Uber has', (await phoneOf(five)).phone === mob(5) && (await signIn(mob(5))).person === five, await phoneOf(five));
const set = await post('/api/people/phone', { person_id: five, phone: typed(55), note: 'He called from it' });
check('set: the texts use it', set.status === 200 && (await phoneOf(five)).phone === mob(55) && (await phoneOf(five)).source === 'set', set);
check('…and so does the sign-in code: the new number opens the page, the old one does not', (await signIn(mob(55))).person === five && !(await signIn(mob(5))).person, [await signIn(mob(55)), await signIn(mob(5))]);
const ask = await post('/api/people/phone', { person_id: five, phone: typed(1), note: 'A shared phone' });
check('a number set for another driver is refused by name', ask.status === 409 && /Test Driver One/.test(ask.body.detail), ask);
await account('uber', 'u-six', 'Test Driver Six', { phone: `+${mob(6)}`, trips: [ago(1)] }); await refreshPersons(pg); const six = (await recordOf('u-six')).id;
const shared = await post('/api/people/phone', { person_id: five, phone: typed(6), note: 'The number moved' });
check('a number a platform has for another driver is asked about, and what it costs is said', shared.status === 409 && shared.body.same_number === true && /texts for Test Driver Six then stop/i.test(shared.body.detail), shared);
check('…and set once it is said', (await post('/api/people/phone', { person_id: five, phone: typed(6), note: 'The number moved', shared_ok: true })).status === 200 && (await signIn(mob(6))).person === five && !(await phoneOf(six)).phone, [await signIn(mob(6)), await phoneOf(six)]);
check('taken back, with a reason: the earlier way stands again', (await post('/api/people/phone', { person_id: five, remove: true, note: 'It was a mistake' })).status === 200 && (await phoneOf(five)).phone === mob(5));
const history = (await get(`/api/people/one?person=${five}`)).body;
check('every number stays in the history with who and why', history.phones.length === 2 && history.phones.every((p) => p.state === 'ended' && p.ended_by === 'ahsan') && history.phone.phone === mob(5) && history.phone.source === 'from Uber', history.phones);
check('a number is never deleted or rewritten in the table', await q(`DELETE FROM driver_phone`).then(() => false, () => true) && await q(`UPDATE driver_phone SET phone = '971500000000'`).then(() => false, () => true));

console.log('\n4. the fleet, from a day');
await q(`INSERT INTO driver_category_change (person_id, category, subcategory, effective_from, set_by) VALUES ($1, 'company', 'commissioned', $2, 'test')`, [five, ago(300)]);
const fleetOn = async () => (await get('/api/pay/contracts')).body.people.find((p) => p.person_id === five)?.fleet_name;
check('a driver nobody set a fleet for has none on Contracts until pay has seen a day', (await fleetOn()) == null, await fleetOn());
const mv = await post('/api/people/fleet', { person_id: five, fleet_id: 'egari', from_day: ago(-5), note: 'The new contract' });
check('a fleet that starts next week is not in force today', mv.status === 200 && (await fleetOn()) == null, mv);
await post('/api/people/fleet', { person_id: five, fleet_id: 'ecosine', from_day: ago(200), note: 'The first contract' });
check('one that has started is, on Contracts and on Driver category', (await fleetOn()) === 'Ecosine' && (await get('/api/driver-category')).body.rows.find((r) => r.person_id === five).fleet_id === 'ecosine');
check('the same fleet twice is refused', (await post('/api/people/fleet', { person_id: five, fleet_id: 'ecosine', from_day: ago(100), note: 'Again' })).status === 409);
const lines = (await get(`/api/people/one?person=${five}`)).body.fleets;
check('taken back with a reason', (await post('/api/people/fleet/undo', { id: lines.find((l) => l.state === 'in force').id, why: 'The wrong driver' })).status === 200 && (await fleetOn()) == null);

console.log('\n5. this account is not theirs');
await account('uber', 'u-seven', 'Test Driver Seven', { phone: `+${mob(7)}`, trips: [ago(9), ago(8)] }); await account('bolt', 'b-seven', 'Test Driver Seventy', { phone: `+${mob(7)}`, trips: [ago(7), ago(6), ago(5)] });
await refreshPersons(pg); const seven = (await recordOf('u-seven')).id;
check('two accounts with one phone are one record', (await recordOf('b-seven')).id === seven);
const line = (n, ext) => q(`INSERT INTO driver_ledger (person_id, person_name, resolved_from, acct_platform, acct_ext_id, type_code, direction, book, amount, settles_via, effective_on, entered_by, note) SELECT $1, 'Test Driver Seven', 'test', $3, $2, code, direction, book, $4 * direction, 'none', $5::date, 'test', 'a test' FROM ledger_type WHERE code = 'cash_advance'`, [seven, ext, ext ? 'bolt' : null, n, ago(4)]);
await line(100, null); await line(40, 'b-seven');
const n0 = (await q(`SELECT count(*)::int AS n, coalesce(sum(amount), 0)::float AS t FROM driver_ledger WHERE person_id = $1`, [seven]))[0];
const asked = await post('/api/people/account', { platform: 'bolt', external_id: 'b-seven', why: 'The photo on Bolt is another man' });
check('asked: it says how many trips go and how many lines stay', asked.status === 200 && asked.body.money.trips === 3 && asked.body.money.lines === n0.n && asked.body.money.through === 1 && asked.body.checks.some((c) => /No money moves/.test(c.text)), asked);
check('nothing has moved yet', (await recordOf('b-seven')).id === seven);
check('the same person cannot agree with himself', (await post('/api/people/account/answer', { id: asked.body.id, answer: 'approve' })).status === 400);
const yes = await post('/api/people/account/answer', { id: asked.body.id, answer: 'approve', by: 'haseeb' });
const eight = (await recordOf('b-seven')).id; const n1 = (await q(`SELECT count(*)::int AS n, coalesce(sum(amount), 0)::float AS t FROM driver_ledger WHERE person_id = $1`, [seven]))[0];
check('a second person agrees: the account has its own record, and not one line of money moved', yes.status === 200 && eight !== seven && yes.body.person_id === eight && n1.n === n0.n && n1.t === n0.t && n0.n === 2, [yes, n0, n1]);
await refreshPersons(pg);
check('the next pass does not join them again by the phone they share', (await recordOf('b-seven')).id === eight && (await recordOf('u-seven')).id === seven, [await recordOf('b-seven'), eight]);
await account('yango', 'y-eight', 'Test Driver Seventy', { trips: [ago(2)] });
await q(`INSERT INTO driver_identity_link (alias_ext_id, alias_platform, alias_name, canonical_ext_id, canonical_platform, canonical_name, canonical_key, basis, evidence, confirmed_at, confirmed_by) VALUES ('y-eight', 'yango', 'Test Driver Seventy', 'b-seven', 'bolt', 'Test Driver Seventy', 'k2', 'same_name', '{}', now(), 'test')`);
clearIdentityLinkCache(); await refreshPersons(pg);
check('a new account of the one taken off goes to that record, not to the old one', (await recordOf('y-eight')).id === eight, [await recordOf('y-eight'), seven, eight]);
await q(`INSERT INTO driver_identity_link (alias_ext_id, alias_platform, alias_name, canonical_ext_id, canonical_platform, canonical_name, canonical_key, basis, evidence, confirmed_at, confirmed_by) VALUES ('b-seven', 'bolt', 'Test Driver Seventy', 'u-seven', 'uber', 'Test Driver Seven', 'k', 'same_name', '{}', now(), 'test') ON CONFLICT (alias_ext_id) DO UPDATE SET confirmed_at = now(), rejected = false`).catch((e) => console.log('   link', e.message));
clearIdentityLinkCache(); const kept = await foldComponent(pg, 'b-seven');
check('…nor by a link confirmed afterwards', kept.kept_apart === true && (await recordOf('b-seven')).id === eight, kept);
const rejoined = await post('/api/person/merge', { keep: seven, drop: eight, why: 'The photo was his after all' }); clearIdentityLinkCache(); await refreshPersons(pg);
check('joined again on purpose, it stays joined at the next pass', rejoined.status === 200 && rejoined.body.ok && (await recordOf('b-seven')).id === seven && (await recordOf('y-eight')).id === seven && (await recordOf('u-seven')).id === seven, [rejoined.body, await recordOf('b-seven')]);
const lone = await post('/api/people/account', { platform: 'uber', external_id: 'u-six', why: 'Not theirs at all' });
check('the only account of a record nobody typed anything on: refused, there is nobody else', lone.status === 400, lone);

console.log('\n6. the driver sheet');
const HEAD = ['Driver number', 'Name', 'Mobile', 'Fleet', 'Category', 'Joining date', 'Basic wage a month (AED)', 'Worker number', 'IBAN', 'Bank code', 'Leave days left', 'Unpaid days before', 'Starts on'];
const csv = (rows) => [HEAD, ...rows].map((r) => r.map((c) => (/[",]/.test(String(c ?? '')) ? `"${c}"` : c ?? '')).join(',')).join('\n');
const sheet = async (rows, about = {}) => { const r = await fetch(`${base}/api/people/sheet?about=${encodeURIComponent(JSON.stringify({ by: 'ahsan', name: 'drivers.csv', dry_run: true, map: {}, ...about }))}`, { method: 'POST', headers: { 'content-type': 'text/csv' }, body: csv(rows) }); return { status: r.status, body: await r.json() }; };
const rule = (await get('/api/pay/work-rules')).body.rules.find((r) => r.code === 'record_from').shown; const long = '2024-03-01';
await q(`INSERT INTO driver_category_change (person_id, category, subcategory, effective_from, set_by) VALUES ($1, 'company', 'fixed_salary', $2, 'test')`, [six, ago(300)]);
const cols = await sheet([[five, 'Test Driver Five', typed(5), '', '', '', '', '10000000000005', iban(5), '999999999']], { map: undefined });
check('first the columns: all thirteen found, and no number shown whole', cols.status === 200 && cols.body.step === 'columns' && Object.values(cols.body.file.guess.columns).every((c) => c != null) && !JSON.stringify(cols.body).includes('10000000000005') && !JSON.stringify(cols.body).includes(iban(5)), cols.body);
const RC = '099999999'; const rows = [
  [five, 'Test Driver Five', '', 'Egari', '', long, '1500', '10000000000005', iban(5), RC, '12.5', '3', ''],
  [six, 'Test Driver Six', '', 'Ecosine', '', long, '2,250.50', '10000000000006', iban(6), RC, '0', '', ''],
  ['', 'Test Driver Newcomer', typed(77), 'Ecosine', 'New Driver', ago(2), '1400', '10000000000077', iban(77), RC, '', '', ''],
  [first, 'Test Driver Five', '', '', '', long, '1500', '', '', '', '', '', ''],
  ['', 'Test Driver Broken', typed(78), 'Ecosine', 'Commissioned Driver', ago(2), '1400', '', iban(78).replace(/.$/, (d) => String((Number(d) + 1) % 10)), RC, '', '', ''],
  ['', 'Test Driver Nowhere', '', '', '', '', '1400', '', '', '', '', '', ''],
];
const chk = await sheet(rows); const at = (n) => chk.body.rows?.find((r) => r.row === n);
check('three rows can go, three are refused, each with its own reason', chk.status === 200 && chk.body.rows.filter((r) => r.bad.length).map((r) => r.row).join() === '5,6,7' && /sorted without the others/.test(at(5).bad[0]) && /check|IBAN/i.test(at(6).bad[0]) && /a mobile, a fleet, a category and a joining date/.test(at(7).bad[0]), chk.body);
check('leave days left are taken beside the joining date they need', at(2)?.changes.some((c) => c.kind === 'leave_left') && at(2).changes.some((c) => c.kind === 'joined' && c.to === long), at(2));
check('a hotel driver’s salary is the one pay uses, not a contract wage', /^AED 2,250\.50, from [A-Z]/.test(at(3)?.changes.find((c) => c.kind === 'basic_wage')?.to || ''), at(3));
check('no whole number in the answer', !JSON.stringify(chk.body).includes(iban(5)) && !JSON.stringify(chk.body).includes('10000000000005'));
check('the check kept nothing', (await q(`SELECT count(*)::int AS n FROM driver_sheet`))[0].n === 0);
const held = await sheet(rows, { dry_run: false }); const id = held.body.id;
check('saved: it waits, and nothing counts yet', held.status === 200 && id > 0 && !(await get('/api/pay/contracts')).body.people.find((p) => p.person_id === five).joined && (await get('/api/pay/contracts')).body.sheet_waiting?.drivers === 3, held.body.sentence);
check('the numbers are sealed in the table', !JSON.stringify(await q(`SELECT * FROM driver_sheet_row`)).includes(iban(5)));
check('a second sheet waits its turn', (await sheet(rows, { dry_run: false })).status === 409);
const view = (await get('/api/people/sheet')).body;
check('the approver sees every row with its old and new', view.sheet.id === id && view.sheet.rows.length === 3 && view.sheet.rows[0].changes.length >= 7 && view.sheet.refused.length === 3, view.sheet);
check('who loaded it cannot approve it', (await post('/api/people/sheet/answer', { id, answer: 'approve' })).status === 400);
const ok = await post('/api/people/sheet/answer', { id, answer: 'approve', by: 'haseeb' });
const con = (await get('/api/pay/contracts')).body; const c5 = con.people.find((p) => p.person_id === five); const c6 = con.people.find((p) => p.person_id === six); const cn = con.people.find((p) => p.name === 'Test Driver Newcomer');
check('one second person: all of it is in force, and Contracts shows the same', ok.status === 200 && c5.joined === long && c5.basic_wage === 1500 && c5.worker_no === '0005' && c5.bank_account.route_code === RC && c5.leave_left.days === 12.5 && c5.unpaid_before.days === 3 && c5.fleet_name === 'Egari' && !c5.missing.length && !con.waiting.some((w) => w.person_id === five), [ok, c5]);
check('…the hotel driver’s salary on Pay rules’ side', c6.hotel && c6.basic_wage === 2250.5 && (await q(`SELECT amount::float AS a, approved_by FROM pay_person_term WHERE person_id = $1`, [six]))[0]?.a === 2250.5, c6);
check('…and a new driver, with a mobile the first trip can find', cn && ok.body.made === 1 && cn.joined === ago(2) && (await phoneOf(cn.person_id)).phone === mob(77), cn);
check('nought days left is an answer, not an empty cell', c6.leave_left?.days === 0, c6.leave_left);
const names = await q(`SELECT DISTINCT entered_by, approved_by FROM work_fact WHERE person_id = $1`, [five]);
check('both names stand on every line', names.length === 1 && names[0].entered_by === 'ahsan' && names[0].approved_by === 'haseeb', names);
check('the same sheet again changes nothing', (await sheet(rows)).body.same === 3, (await sheet(rows)).body.sentence);
check('answered once only', (await post('/api/people/sheet/answer', { id, answer: 'refuse', why: 'Too late', by: 'haseeb' })).status === 409);
const file = await fetch(`${base}/api/export/driver-sheet.xlsx`); const buf = Buffer.from(await file.arrayBuffer());
check('the download is a real workbook', file.status === 200 && buf.subarray(0, 2).toString() === 'PK', file.status);
const back = await fetch(`${base}/api/people/sheet?about=${encodeURIComponent(JSON.stringify({ by: 'ahsan', name: 'drivers.xlsx', dry_run: true, map: {} }))}`, { method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body: buf }); const round = await back.json();
check('loaded back as it was downloaded, it changes nothing that was known and refuses nobody', back.status === 200 && round.rows.every((r) => !r.bad.length && r.changes.every((c) => ['fleet', 'phone'].includes(c.kind))), round.rows?.filter((r) => r.bad.length || r.changes.length).slice(0, 4) || round);
check('…and holds no number whole', !buf.toString('latin1').includes(iban(5)));

console.log('\n7. a sheet that no longer fits, and one of 315 rows');
const late = await sheet([[first, 'Test Driver One', '', '', '', '', '1700', '', '', '', '', '', '']], { dry_run: false });
await post('/api/pay/contract', { person_id: first, kind: 'basic_wage', amount: '1650', from_day: ago(1), note: 'His contract' });
const stale = await post('/api/people/sheet/answer', { id: late.body.id, answer: 'approve', by: 'haseeb' });
check('a wage typed on Contracts in between stops the sheet and says so', stale.status === 409 && /still waits for a second person/.test(stale.body.detail), stale);
check('turned down with a reason, it leaves the way free', (await post('/api/people/sheet/answer', { id: late.body.id, answer: 'refuse', why: 'The wage was typed by hand', by: 'haseeb' })).status === 200);
const many = Array.from({ length: 315 }, (_, i) => ['', `Test Person ${String.fromCharCode(65 + (i % 26))}${String.fromCharCode(97 + Math.floor(i / 26))}xx Number${String.fromCharCode(97 + (i % 26))}${String.fromCharCode(97 + Math.floor(i / 26))}`, typed(1000 + i), i % 2 ? 'Egari' : 'Ecosine', ['Commissioned Driver', 'Fixed Salary Driver', 'New Driver'][i % 3], i % 3 === 2 ? ago(5) : '2025-02-01', '1500', String(20000000000000 + i), iban(5000 + i), RC, i % 3 === 2 ? '' : '4', '', '']);
let s = Date.now(); const big = await sheet(many); const tCheck = Date.now() - s; s = Date.now(); const bigHeld = await sheet(many, { dry_run: false }); const tHold = Date.now() - s; s = Date.now(); const bigOk = await post('/api/people/sheet/answer', { id: bigHeld.body.id, answer: 'approve', by: 'haseeb' }); const tSave = Date.now() - s;
check(`315 new drivers: checked in ${tCheck} ms, held in ${tHold} ms, approved in ${tSave} ms, each under 8 seconds`, big.body.rows?.filter((r) => !r.bad.length).length === 315 && bigOk.body.made === 315 && Math.max(tCheck, tHold, tSave) < 8000, [big.body.sentence || big, bigOk]);

console.log('\n8. many contract facts at once');
await post('/api/pay/contract', { person_id: second, kind: 'basic_wage', amount: '1450', from_day: ago(3), note: 'The contract', by: 'haseeb' });
const w = (await get('/api/pay/contracts')).body.waiting; const mine = w.filter((x) => x.entered_by === 'ahsan').map((x) => x.id); const theirs = w.filter((x) => x.entered_by === 'haseeb').map((x) => x.id);
const mixed = await post('/api/pay/contract/answer', { ids: [...mine, ...theirs], answer: 'approve', by: 'haseeb' });
check('one of the approver’s own among them stops the whole, and it is named', mine.length > 1 && theirs.length === 1 && mixed.status === 400 && /yours/.test(mixed.body.detail) && (await get('/api/pay/contracts')).body.waiting.length === w.length, [mixed, mine, theirs]);
const both = await post('/api/pay/contract/answer', { ids: mine, answer: 'approve', by: 'haseeb' });
check('without it, all are approved together', both.status === 200 && both.body.ids.length === mine.length && (await get('/api/pay/contracts')).body.waiting.every((x) => !mine.includes(x.id)), both);
check('a line already answered stops the next approver', (await post('/api/pay/contract/answer', { ids: mine, answer: 'approve', by: 'haseeb' })).status === 409);

console.log('\n9. two records joined, and the To do page');
const p2 = (await post('/api/people/driver', { name: 'Test Driver Doubled', phone: typed(88), fleet_id: 'ecosine', joined: ago(1) })).body.person_id;
await followPayFold(q, hired, [p2]);
const nums = await q(`SELECT person_id::int AS p, phone, ended_at IS NULL AS stands FROM driver_phone WHERE person_id IN ($1, $2)`, [p2, hired]);
check('the surviving record keeps its own mobile in use, and the other’s in the history', nums.length === 2 && nums.every((n) => n.p === hired) && nums.filter((n) => n.stands).map((n) => n.phone).join() === mob(3), nums);
for (const n of ['Test Driver Mute', 'Test Driver Quiet']) await q(`WITH d AS (INSERT INTO driver (full_name) VALUES ($1) RETURNING id) INSERT INTO driver_category_change (person_id, category, subcategory, effective_from, set_by) SELECT id, 'company', 'commissioned', $2, 'test' FROM d`, [n, ago(40)]);
const todo = await todoItems(q, { today, month: `${today.slice(0, 7)}-01` });
check('each item is one sentence with a count, whose job it is and where to go, and names nobody', todo.length >= 1 && todo.every((t) => t.count > 0 && t.text.endsWith('.') && !/Test|9715/.test(t.text) && t.owners.length && Array.isArray(t.href) && ['late', 'waiting', 'expiring', 'today'].includes(t.kind)), todo);

const mute = (await get('/api/people/added')).body.no_mobile; const said = todo.find((t) => t.key === 'driver-no-mobile');
check('the drivers without a mobile are named where the to-do list sends HR', said && mute.length === said.count && mute.every((r) => r.name && /mobile|account/i.test(r.why)) && said.href[1] === 'one' && (mute.length === 1) === (said.href.length === 3), [mute, said]);

console.log('\n10. whose number, whose name, whose fleet');
const leave = (pid, last) => q(`INSERT INTO driver_category_change (person_id, category, effective_from, last_working_day, cancelled_on, cancel_reason, set_by) VALUES ($1, 'cancelled', $2, $2, $2, 'resigned', 'test')`, [pid, last]);
const bare = (r) => ['', r.name, r.phone || '', r.fleet || '', r.category || '', r.joined || '', r.wage || '', '', '', '', '', '', ''];
const namesake = (await sheet([bare({ name: 'Test Driver Six', phone: typed(660), fleet: 'Ecosine', category: 'Commissioned Driver', joined: ago(3), wage: '1700' })])).body.rows[0];
check('a row with the name of a driver and no number is refused, with his number and the two ways on', namesake.bad.join() === `a driver here has that name, number ${six}. Type the driver number, or add the new one with the form` && namesake.person_id === null && !namesake.changes.length, namesake);
const byMobile = (await sheet([bare({ name: 'Test Driver Newcomer', phone: typed(77), wage: '1500' })])).body.rows[0];
check('the name with the mobile of that driver still finds him', !byMobile.bad.length && byMobile.person_id === cn.person_id && byMobile.found_by === 'mobile', byMobile);

await q(`INSERT INTO hr_roster_row (upload_id, fleet_id, employee_id, full_name, phone, match_basis, matched_accounts) VALUES (1, 'ecosine', 'E71', 'Test Driver Listed', $1, 'none', '[]')`, [mob(71)]);
const newOne = { name: 'Test Driver Unlisted', phone: typed(71), fleet_id: 'ecosine', joined: ago(1) }; const q71 = await post('/api/people/driver', newOne);
check('a mobile HR’s list has for another name is asked about before a driver is added', q71.status === 409 && q71.body.hr_name === true && /HR.s list has that mobile for Test Driver Listed/.test(q71.body.detail), q71);
const y71 = await post('/api/people/driver', { ...newOne, hr_ok: true, dry_run: true }); check('…answered yes, it can be added, and the check says whose it is on HR’s list', y71.status === 200 && y71.body.checks.some((c) => !c.ok && /for Test Driver Listed/.test(c.text)) && !y71.body.checks.some((c) => /No other driver has this mobile/.test(c.text)), y71);
check('…the driver HR lists under that name is not asked', (await post('/api/people/driver', { ...newOne, name: 'Listed, Test Driver', dry_run: true })).status === 200);
const p71 = await post('/api/people/phone', { person_id: five, phone: typed(71), note: 'He called from it', dry_run: true }); check('the same on the mobile form', p71.status === 409 && p71.body.hr_name === true && (await post('/api/people/phone', { person_id: five, phone: typed(71), note: 'He called from it', dry_run: true, hr_ok: true })).status === 200, p71);
const s71 = (await sheet([bare({ ...newOne, fleet: 'Ecosine', category: 'Commissioned Driver', phone: typed(71) }), [five, 'Test Driver Five', typed(71), '', '', '', '', '', '', '', '', '', '']])).body.rows;
check('in the sheet the row is refused with the same sentence, for a new driver and for one we have', /HR.s list has this mobile for Test Driver Listed/.test(s71[0].bad.join()) && /HR.s list has this mobile for Test Driver Listed/.test(s71[1].bad.join()), s71);

const quitter = (await post('/api/people/driver', { name: 'Test Driver Leaver', phone: typed(72), fleet_id: 'ecosine', joined: ago(60) })).body.person_id; const claims = async () => (await handClaims(q)).personFor([{ platform: 'uber', ext_id: 'u-recycled' }]);
await q(`INSERT INTO driver_platform_state (platform, driver_ext_id, full_name, state, fleet_id) VALUES ('uber', 'u-recycled', 'Test Driver Fresh', 'active', 'ecosine')`); await q(`INSERT INTO driver_compliance (platform, driver_ext_id, full_name, phone) VALUES ('uber', 'u-recycled', 'Test Driver Fresh', $1)`, [`+${mob(72)}`]);
check('while he works, an account with his mobile is his', (await claims()) === quitter, await claims());
await leave(quitter, today); check('and on his last working day', (await claims()) === quitter); await q(`DELETE FROM driver_category_change WHERE person_id = $1`, [quitter]);
await leave(quitter, ago(1)); await refreshPersons(pg); check('from the day after it, an account that comes with the number is not his, and HR still has the number', (await recordOf('u-recycled'))?.id !== quitter && (await recordOf('u-recycled')) !== null && (await q(`SELECT 1 FROM driver_phone WHERE person_id = $1 AND phone = $2 AND ended_at IS NULL`, [quitter, mob(72)])).length === 1, await recordOf('u-recycled'));

const on = async (fleet) => (await peopleNames(q, { fleet })).map((p) => p.person_id); const textsTo = async (fleet) => (await working(q, { day: today, fleet })).map((p) => p.id);
await q(`UPDATE driver_fleet SET undone_by = 'test', undone_at = now(), undone_why = 'a test' WHERE person_id = $1`, [six]); check('no fleet set: the fleet of his accounts', (await on('ecosine')).includes(six) && !(await on('egari')).includes(six));
await q(`INSERT INTO driver_fleet (person_id, fleet_id, from_day, note, entered_by) VALUES ($1, 'egari', $2, 'moves', 'test')`, [six, ago(-5)]); check('a move that is still to come changes nothing today', (await on('ecosine')).includes(six) && !(await on('egari')).includes(six));
await q(`INSERT INTO driver_fleet (person_id, fleet_id, from_day, note, entered_by) VALUES ($1, 'egari', $2, 'moved', 'test')`, [six, ago(2)]);
check('moved by HR: on the new fleet’s lists and its texts, on none of the old one’s', (await on('egari')).includes(six) && !(await on('ecosine')).includes(six) && (await textsTo('egari')).includes(six) && !(await textsTo('ecosine')).includes(six), [await on('egari'), six]);
const soonHere = (await post('/api/people/driver', { name: 'Test Driver Soon', phone: typed(73), fleet_id: 'egari', joined: ago(-7) })).body.person_id; check('a driver with no account who starts next week is on the list of that fleet', (await on('egari')).includes(soonHere) && !(await on('ecosine')).includes(soonHere));

const stuck = async () => (await todoItems(q, { today: ago(-20) })).find((t) => t.key === 'added-no-account')?.count || 0;
const without = await stuck(); await q(`DELETE FROM driver_category_change WHERE person_id = $1`, [quitter]); check('a driver who left is not asked for an account any more', (await stuck()) === without + 1, [without, await stuck()]);

server.close(); await pg.close?.();
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
