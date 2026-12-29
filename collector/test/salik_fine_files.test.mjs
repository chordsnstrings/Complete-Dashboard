/* THE SALIK AND FINE FILES AS THEY ARE DOWNLOADED, READ BY THEIR CONTENT.
   ─────────────────────────────────────────────────────────────────────────
   2026-12-29. src/salary/xls.js, src/known_files.js, api/file_owner.js,
   src/fine_rule.js, POST /api/costs/salik and POST /api/fines/sheet. The rules
   were measured on 35 real files (docs/COVERAGE.md); every file here is made up
   (test/xls_write.mjs).

   Taken out one at a time and watched to fail:
     · held.has(l.txn) in cost_routes.js         section 3: counted twice
     · coalesce(i.complete_to, …) in salikCover  section 3: the month looks covered
     · takenAt's newest-line test                section 4: an impossible day taken
     · the broken() question in loadList         section 4: a fine that comes back
     · tint in payerOf                           section 5: a driver pays for tinting
     · step 3 in namedBy                         section 5: nobody named that day
     · STRONG for a wide gap in toll_match.js    section 6: nobody named
     · either EDGE() read in toll_match.js       section 6: nobody named
       (12 of 10,768 real crossings had another answer in another order)
     · `k.txn_id IS NOT NULL OR …` in noTwin     section 3: the same file counts twice
     · `void s.rows` in readTable                section 3: a server error
     · others in file_owner.js                   section 4: "Every car on it is" ticked
     · the K.lines.every() after `held`          section 4: "nothing new", a fine lost
     · EXISTS in the number's memory             section 4: refused for ever
     · `k.out` in the loop, and in `held`        section 4: a fine taken out comes back
     · f.sheet_id in decide()                    section 5: the loader decides alone
     · `typed` in decide()                       section 5: charged twice
     · `shown` in decide()                       section 5: another driver charged
     · the authority, the plate, or the ones typed by hand out of `out` in known()   section 4 */
import { PGlite } from '@electric-sql/pglite';
import { applySchema } from './schema.mjs';
import { mountAll } from './mount.mjs';
import { xls, salikXls, finesXls } from './xls_write.mjs';
import { isXls, readXls } from '../src/salary/xls.js';
import { knownFile, companyOf, authorityOf, englishOf } from '../src/known_files.js';
import { payerOf } from '../src/fine_rule.js';
import { whoHadCar, whoHadCars } from '../src/toll_match.js';
import { salikCover } from '../api/cost_statement.js';
import { dubaiIso } from '../src/util.js';

let pass = 0; let fail = 0;
const check = (n, ok, x = '') => { if (ok) { pass += 1; console.log(`  ✓ ${n}`); } else { fail += 1; console.log(`  ✗ ${n} ${typeof x === 'string' ? x : JSON.stringify(x)}`.slice(0, 1200)); } };
const today = dubaiIso(); const plus = (d, n) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const M = `${plus(`${today.slice(0, 7)}-01`, -40).slice(0, 7)}-01`; const day = (n) => plus(M, n - 1); const T1 = ['T', '10001']; const T2 = ['T', '10002']; const E1 = ['V', '20001'];
const line = (txn, n, time, plate, amount = 4, more = {}) => ({ txn, day: day(n), time, plate, amount, ...more });
const rowsOf = (b) => readXls(b).sheets[0].rows;

console.log('\n1. an old Excel file is read');
{
  const many = Array.from({ length: 900 }, (_, i) => [`text number ${i} of the shared table`, `نص ${i}`, i, i / 7, null, -3]);
  const w = readXls(xls([{ name: 'One', rows: many }, { name: 'Two', rows: [['only this']] }]));
  check('every text and number of 900 rows, over the end of a record, in two alphabets', w.sheets[0].rows.length === 900 && w.sheets[0].rows.every((r, i) => r[0] === many[i][0] && r[1] === many[i][1] && Number(r[2]) === i && Math.abs(Number(r[3]) - i / 7) < 1e-12 && Number(r[5]) === -3), w.sheets[0].rows.slice(0, 2));
  check('both sheets, by name', w.sheetNames.join() === 'One,Two' && w.sheets[1].rows[0][0] === 'only this', w.sheetNames);
  const b = xls([{ name: 'One', rows: [['a']] }]); check('it is known by its first bytes', isXls(b) && !isXls(Buffer.from('PK')));
  const says = (x) => { try { readXls(x); return 'read'; } catch (e) { return e.message; } };
  check('a file cut short is refused in words, and quickly', /Excel/.test(says(b.subarray(0, 900))) || says(b.subarray(0, 900)) !== 'read', says(b.subarray(0, 900)));
  const loop = Buffer.from(b); loop.writeInt32LE(1, loop.length - 512 + 4); check('a file whose parts go round in a circle ends', says(loop) !== 'read', says(loop));
}

console.log('\n2. what it is, from what is in it');
const S = { account: '90000001', from: day(1), to: day(3), lines: [line(501, 1, '08:01:05', T1), line(502, 1, '08:01:05', T1), line(503, 2, '23:10:00', T2, 6, { posted: day(3) })] };
{
  const k = knownFile(rowsOf(salikXls(S)));
  check('Salik: account, days, crossings with their own numbers, and the total', k.kind === 'salik' && k.account === '90000001' && k.from === day(1) && k.to === day(3) && k.lines.length === 3 && k.read_total === 14 && k.lines[2].posted === day(3) && k.lines[0].plate === 'T10001' && k.lines[0].time === '08:01:05', k);
  check('a day whose last crossing is after ten at night is whole', k.complete_to === day(2), k.complete_to);
  check('a day that ends at noon is not: complete to the day before', knownFile(rowsOf(salikXls({ ...S, lines: [...S.lines, line(504, 3, '12:00:00', T1)] }))).complete_to === day(2));
  const no = (x) => knownFile(rowsOf(salikXls({ ...S, ...x }))).refused || '';
  check('lines that do not add up to the printed total are refused', /not/.test(no({ total: 15 })) && /15\.00/.test(no({ total: 15 })), no({ total: 15 }));
  check('fewer lines than it says it has are refused', /4 trips/.test(no({ count: 4 })), no({ count: 4 }));
  check('a file without its last row is not whole', /not whole/.test(no({ last: false })), no({ last: false }));
  check('another report of Salik’s is not taken for this one', /charged trips/.test(no({ type: 'All trips' })), no({ type: 'All trips' }));
  check('the same number twice is refused, with both rows', /501|row/.test(no({ lines: [S.lines[0], S.lines[0]] })), no({ lines: [S.lines[0], S.lines[0]] }));
  const f = knownFile(rowsOf(finesXls({ file_no: '80000001', lines: [{ number: '7001', day: day(1), time: '16:05', plate: T1, fee: 620 }, { number: '7002', day: day(2), time: '00:10', plate: T2, fee: 200, status: 'No' }] })));
  check('fines: the traffic file, each fine at its whole fee, and the total to pay without the 20', f.kind === 'fines' && f.file_no === '80000001' && f.total === 820 && f.to_pay === 600 && f.agrees && f.lines[0].amount === 620 && f.lines[0].time === '16:05' && f.lines[1].time === '00:10' && !f.lines[1].payable, f);
  check('the words are the English ones', f.lines[0].reason === 'Exceeding the speed limit' && englishOf('مخالفة / Parking') === 'Parking', f.lines[0].reason);
  check('who gave it', authorityOf('Dubai Police') === 'Dubai Police' && authorityOf('PTA') === 'RTA' && authorityOf('Ajman Police') === 'Ajman Police' && authorityOf('Somebody') === 'Other' && authorityOf('') === null);
  check('any other file is neither', knownFile([['Date', 'Amount'], ['1', '2']]) === null);
  const cars = new Map([['A1', 'ecosine'], ['B1', 'egari']]);
  check('whose it is: the cars, then the number, and never against each other', companyOf({ plates: ['A1', 'X'], cars }).fleet === 'ecosine' && companyOf({ plates: ['X'], cars, was: 'egari' }).fleet === 'egari' && companyOf({ plates: ['A1'], cars, was: 'egari' }).refused === 'other' && Array.isArray(companyOf({ plates: ['A1', 'B1'], cars }).ask));
}

const db = new PGlite(); await applySchema(db); const m = await mountAll(db); const base = `http://127.0.0.1:${m.port}`;
const q = async (t, v = []) => (await db.query(t, v)).rows;
await q(`INSERT INTO fleet (id, name) VALUES ('ecosine', 'Ecosine'), ('egari', 'Egari') ON CONFLICT DO NOTHING`);
for (const [i, [p, f]] of [['T10001', 'ecosine'], ['T10002', 'ecosine'], ['T10003', 'ecosine'], ['T10004', 'ecosine'], ['V20001', 'egari']].entries()) await q(`INSERT INTO vehicle_profile (platform, vehicle_ext_id, plate, fleet_id, make, model, year, vin) VALUES ('uber', $1, $2, $3, 'Make', 'Model', 2024, $4)`, [`v${i}`, p, f, `MADEUPVIN0000000${i}`]);
const ids = {}; for (const n of ['One', 'Two', 'Three']) { const [d] = await q(`INSERT INTO driver (full_name) VALUES ($1) RETURNING id::int AS id`, [`Test Driver ${n}`]); ids[n] = d.id; await q(`INSERT INTO driver_platform_id (driver_id, platform, external_id) VALUES ($1, 'uber', $2)`, [d.id, `drv${n}`]); }
let nt = 0; const trip = (p, who, n, a, z) => q(`INSERT INTO trip (platform, external_id, fleet_id, plate, driver_ext_id, driver_name, requested_at, ended_at, status) VALUES ('uber', $1, 'ecosine', $2, $3, $4, $5, $6, 'completed')`, [`t${nt += 1}`, p, `drv${who}`, `Test Driver ${who}`, `${day(n)}T${a}:00+04:00`, `${day(n)}T${z}:00+04:00`]);
const send = async (path, bytes, about = {}) => { const r = await fetch(`${base}${path}?${new URLSearchParams({ about: JSON.stringify({ by: 'ahsan', name: 'any name.xls', dry_run: false, ...about }) })}`, { method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body: bytes }); return { status: r.status, body: await r.json().catch(() => null) }; };
const salik = (x, about) => send('/api/costs/salik', salikXls(x), about); const fines = (x, about) => send('/api/fines/sheet', finesXls(x), about);
const count = async (t, w = 'true') => (await q(`SELECT count(*)::int AS n FROM ${t} WHERE ${w}`))[0].n;

console.log('\n3. Salik, through the route');
{
  const at = { taken_at: `${day(3)}T09:00:00+04:00` };
  const dry = await salik(S, { ...at, dry_run: true }); check('a check says all of it and keeps nothing', dry.status === 200 && dry.body.fleet_id === 'ecosine' && dry.body.kept === 3 && dry.body.id === null && (await count('statement_import')) === 0, dry);
  const a = await salik(S, at); const [im] = await q(`SELECT status, account, covers_from::text AS a, covers_to::text AS z, complete_to::text AS c, fleet_id FROM statement_import`);
  check('it counts at once, with nobody asked for anything', a.status === 200 && a.body.needs_second === false && im?.status === 'ok' && im.fleet_id === 'ecosine' && im.c === day(2), [a.body, im]);
  check('two crossings of one second are two', (await count('toll_crossing', `live AND plate = 'T10001'`)) === 2);
  const again = await salik(S, { ...at, name: 'another name.xls' }); check('the same file again is answered quietly and not kept', again.status === 200 && again.body.nothing === true && /nothing new/.test(again.body.sentence) && (await count('statement_import')) === 1, again);
  const longer = { ...S, to: day(5), lines: [...S.lines, line(505, 4, '23:30:00', T1, 6)] }; const b = await salik(longer, { taken_at: `${day(5)}T09:00:00+04:00` });
  check('the next download brings only its new crossing', b.body.kept === 1 && b.body.kept_total === 6 && b.body.repeated === 3 && (await count('toll_crossing', 'live')) === 4, b);
  const quiet = await salik({ ...longer, to: day(12), lines: [...longer.lines, line(506, 5, '23:10:00', T1)] }, { taken_at: `${day(12)}T09:00:00+04:00` });
  check('a week with nothing charged is said: look at the balance', quiet.body.checks.some((c) => !c.ok && /charged nothing after/.test(c.text) && /balance/.test(c.text)), quiet.body.checks);
  const covers = async (z) => (await salikCover(q, [{ month: M, from: M, to: z }])).better.has(`${M}|ecosine`);
  check('the days up to its last whole day are covered, the days after it are not', (await covers(day(5))) && !(await covers(day(6))) && !(await covers(day(12))), [await covers(day(5)), await covers(day(6)), await covers(day(12))]);
  const half = await salik({ ...longer, to: day(6), lines: [...longer.lines, line(506, 5, '23:10:00', T1), line(507, 6, '10:00:00', T1)] }, { taken_at: `${day(6)}T11:00:00+04:00` });
  check('a day it holds only the morning of is not covered yet', half.body.kept === 1 && !(await covers(day(6))) && (await covers(day(5))), [half.body.sentence, await covers(day(6))]);
  const other = await salik({ account: '90000001', from: day(1), to: day(2), lines: [line(601, 1, '09:00:00', E1)] }); check('one company’s account with the other’s cars is refused', other.status === 400 && /90000001 was Ecosine.*before.*Egari/.test(other.body.detail), other);
  const eg = await salik({ account: '90000002', from: day(1), to: day(2), lines: [line(602, 1, '23:00:00', E1)] }); check('the other company’s file goes to the other company', eg.body.fleet_id === 'egari', eg);
  const strange = { account: '90000003', from: day(1), to: day(2), lines: [line(603, 1, '23:00:00', ['Z', '99999'])] }; const s1 = await salik(strange); check('no car of ours and a new number: one question, with the companies', s1.status === 400 && s1.body.needs === 'fleet_id' && s1.body.fleets.length >= 2, s1);
  const s2 = await salik(strange, { fleet_id: 'egari' }); check('…answered, it is taken, and the strange car is named', s2.status === 200 && s2.body.checks.some((c) => !c.ok && /Z99999/.test(c.text)), s2);
  const wrong = await send('/api/costs/salik', finesXls({ file_no: '80000001', lines: [{ number: '1', day: day(1), time: '10:00', plate: T1, fee: 100 }] })); check('a list of fines sent here says what it is', wrong.status === 400 && wrong.body.kind === 'fines', wrong);
  /* A statement chosen column by column carries no number of Salik's, and was loaded under a name somebody typed. */
  const typed = Buffer.from(`Trip Date,Trip Time,Plate,Amount\n${day(8)},09:15:00,V20001,4.00\n`); const how = { fleet_id: 'egari', account: 'typed-1', covers_from: day(8), covers_to: day(8), stated_total: '4', name: 'typed.csv', map: { header: 0, order: 'ymd', columns: { date: 0, time: 1, plate: 2, amount: 3 } } };
  const t1 = await send('/api/costs/salik', typed, how); const twice = await salik({ account: '90000002', from: day(8), to: day(9), lines: [line(701, 8, '09:15:00', E1)] });
  check('Salik’s own file over a crossing already in from a typed statement is refused in words, and nothing is kept', t1.status === 200 && t1.body.kept === 1 && twice.status === 409 && /already in from "typed\.csv".*under account typed-1.*count twice/.test(twice.body.detail) && (await count('toll_crossing', `live AND plate = 'V20001' AND crossed_day = '${day(8)}'`)) === 1, [t1, twice]);
  /* Alike in everything, and only one of the two carries Salik's number: the
     same file under the right account, loaded column by column and as it is. */
  const cols = { header: 0, order: 'ymd', columns: { date: 0, time: 1, plate: 2, gate: 3, tag: 4, amount: 5 } }; const csv = (n, h) => Buffer.from(`Trip Date,Trip Time,Plate,Gate,Tag,Amount\n${day(n)},${h},V20001,Made-up Gate,900001,4.00\n`);
  const by = (n) => ({ fleet_id: 'egari', account: '90000002', covers_from: day(n), covers_to: day(n), stated_total: '4', name: 'same.csv', map: cols }); const at10 = async (n) => count('toll_crossing', `live AND plate = 'V20001' AND crossed_day = '${day(n)}'`);
  const c1 = await send('/api/costs/salik', csv(10, '11:15:00'), by(10)); const c2 = await salik({ account: '90000002', from: day(10), to: day(11), lines: [line(711, 10, '11:15:00', E1)] });
  check('column by column first, Salik\u2019s own after: refused, and counted once', c1.status === 200 && c1.body.kept === 1 && c2.status === 409 && /count twice/.test(c2.body.detail) && (await at10(10)) === 1, [c1, c2]);
  const c3 = await salik({ account: '90000002', from: day(12), to: day(13), lines: [line(712, 12, '11:15:00', E1)] }); const c4 = await send('/api/costs/salik', csv(12, '11:15:00'), by(12));
  check('\u2026and the other way round', c3.status === 200 && c3.body.kept === 1 && c4.status === 409 && /count twice/.test(c4.body.detail) && (await at10(12)) === 1, [c3, c4]);
  const ok = salikXls(S); let bad = null; for (let i = 512; i < ok.length && !bad; i += 1) { if (ok[i] === 255) continue; const x = Buffer.from(ok); x[i] = 255; let w; try { w = readXls(x); } catch { continue; } try { for (const s of w.sheets) void s.rows; } catch { bad = x; } }
  const dmg = await send('/api/costs/salik', bad); check('a file damaged in its rows is refused in words, not with a server error', bad && dmg.status === 400 && /could not be opened/.test(dmg.body.detail), dmg);
}

console.log('\n4. fines, through the route');
await trip('T10001', 'One', 2, '10:00', '10:40'); await trip('T10002', 'Two', 2, '08:00', '09:00');
await trip('T10003', 'Three', 1, '08:00', '09:00'); await trip('T10003', 'Three', 6, '08:00', '09:00');
await trip('T10004', 'One', 3, '08:00', '09:00'); await trip('T10004', 'Two', 3, '18:00', '19:00');
const F = { file_no: '80000001', lines: [
  { number: '7001', day: day(2), time: '10:20', plate: T1, fee: 620 }, { number: '7002', day: day(2), time: '20:00', plate: T2, fee: 200, source: 'PTA', status: 'No' },
  { number: '7003', day: day(4), time: '12:00', plate: ['T', '10003'], fee: 300 }, { number: '7004', day: day(3), time: '12:00', plate: ['T', '10004'], fee: 400 },
  { number: '7005', day: day(2), time: '10:30', plate: T1, fee: 500, what: 'نص / 2-14 Shading or tinting the taxi or limousine vehicle.' }] };
{
  const early = await fines(F, { taken_at: `${day(1)}T09:00:00+04:00` }); check('a day before its own newest fine cannot be when it was downloaded: it asks', early.status === 400 && early.body.needs === 'taken_at', early);
  const a = await fines(F, { taken_at: `${day(5)}T09:00:00+04:00` }); const of = (n) => a.body.rows.find((r) => r.number === n);
  check('five new fines, by the company of the cars', a.status === 200 && a.body.fleet_id === 'ecosine' && a.body.rows.length === 5 && a.body.total === 2020, a);
  check('a running booking names the driver', of('7001').name === 'Test Driver One' && of('7001').pays === 'driver');
  check('the only driver of that day is the driver', of('7002').name === 'Test Driver Two' && of('7002').strength === 'suggested' && of('7002').authority === 'RTA', of('7002'));
  check('no booking that day, the same driver before and after: that driver', of('7003').name === 'Test Driver Three', of('7003'));
  check('two drivers that day: a person names the driver', of('7004').name === null && of('7004').pays === 'to name', of('7004'));
  check('tinting is the company’s', of('7005').pays === 'company' && /tinting/.test(of('7005').rule_why), of('7005'));
  check('nothing is charged by loading', (await count('driver_ledger')) === 0 && (await count('cost_entry', `fleet_id = 'ecosine' AND category ILIKE '%fine%'`)) === 0);
  const same = await fines(F, { taken_at: `${day(6)}T09:00:00+04:00`, name: 'copy.xls' }); check('the same file again: nothing new', same.body.nothing === true && (await count('fine_sheet')) === 1, same);
  const next = { file_no: '80000001', lines: [F.lines[1], F.lines[2], { number: '7006', day: day(1), time: '09:00', plate: T1, fee: 100 }] };
  const b = await fines(next, { taken_at: `${day(8)}T09:00:00+04:00` }); check('three left the list since, and an older fine appears late', b.body.left.fines === 3 && b.body.left.total === 1520 && b.body.rows.length === 1 && b.body.rows[0].number === '7006', b);
  const list = (await (await fetch(`${base}/api/fines`)).json()).rows; const at = (n) => list.find((r) => r.number === n);
  check('paid is said on each, with the day it was off the list', at('7001').paid_by_day === day(8) && at('7002').paid_by_day === null, [at('7001'), at('7002')]);
  /* An old list loaded late, between the two. */
  const mid = await fines({ file_no: '80000001', lines: [F.lines[0], F.lines[1], F.lines[2], next.lines[2]] }, { taken_at: `${day(7)}T09:00:00+04:00` });
  check('an old list loaded late changes nothing it should not', mid.status === 200 && mid.body.rows.length === 0 && mid.body.left.fines === 0, mid);
  const odd = { file_no: '80000001', lines: [F.lines[0], F.lines[1], F.lines[2], next.lines[2], { number: '7007', day: day(1), time: '09:30', plate: T1, fee: 150 }] };
  const back = await fines(odd, { taken_at: `${day(9)}T09:00:00+04:00` }); check('a fine that is gone and back: it asks which day, and keeps nothing', back.status === 400 && back.body.needs === 'taken_at' && (await count('fine_sheet')) === 3, back);
  const sure = await fines(odd, { taken_at: `${day(9)}T09:00:00+04:00`, taken_sure: true }); check('…and takes a person’s word for it', sure.status === 200 && sure.body.rows.length === 1, sure);
  /* A car that is not on our list yet, and one of the other company's. */
  const Z = ['T', '10009']; const G = { file_no: '80000001', lines: [...odd.lines, { number: '7008', day: day(9), time: '10:00', plate: Z, fee: 220 }, { number: '7009', day: day(9), time: '11:00', plate: E1, fee: 100 }] }; const when = { taken_at: `${day(10)}T09:00:00+04:00` };
  const g1 = await fines(G, when); check('the car that is not ours is named with the fine, and so is the other company\u2019s car', g1.status === 200 && g1.body.refused.length === 1 && g1.body.refused[0].number === '7008' && g1.body.refused[0].amount === 220 && /T10009 is not on our car list/.test(g1.body.refused[0].why) && g1.body.checks.some((c) => !c.ok && /T10009/.test(c.text)) && g1.body.checks.some((c) => !c.ok && /1 car on it is Egari.*V20001/.test(c.text)) && !g1.body.checks.some((c) => /Every car on it/.test(c.text)), g1.body);
  const sheets = await count('fine_sheet'); const seen = await count('fine_seen'); const g2 = await fines(G, when); check('the same file while the car is still missing: it says so again, and is not "nothing new"', g2.status === 200 && !g2.body.nothing && g2.body.refused.length === 1 && g2.body.rows.length === 0, g2);
  await q(`INSERT INTO vehicle_profile (platform, vehicle_ext_id, plate, fleet_id, make, model, year, vin) VALUES ('uber', 'v9', 'T10009', 'ecosine', 'Make', 'Model', 2024, 'MADEUPVIN00000009')`);
  const g3 = await fines(G, when); check('the car is on the list now: the same file brings its fine, and is one list', g3.status === 200 && g3.body.rows.length === 1 && g3.body.rows[0].number === '7008' && (await count('fine_sheet')) === sheets && (await count('fine_seen')) === seen && (await fines(G, when)).body.nothing === true, g3);
  const W = { file_no: '80000007', lines: [{ number: '7101', day: day(2), time: '09:00', plate: ['Z', '99999'], fee: 100 }] }; const w1 = await fines(W, { taken_at: `${day(10)}T09:00:00+04:00`, fleet_id: 'egari' });
  const w2 = await fines({ file_no: '80000007', lines: [...W.lines, { number: '7102', day: day(2), time: '09:10', plate: T2, fee: 100 }] }, { taken_at: `${day(11)}T09:00:00+04:00` });
  check('a list of strange cars given to the wrong company by hand does not shut the right one out', w1.status === 200 && w1.body.rows.length === 0 && w2.status === 200 && w2.body.fleet_id === 'ecosine' && w2.body.rows.length === 1, [w1, w2]);
  const none = await fines({ file_no: '80000007', lines: [] }, { taken_at: `${day(12)}T09:00:00+04:00` }); check('a list with no fine on it is taken: what was on it is paid', none.status === 200 && none.body.reading.first === null && none.body.left.fines === 2, none);
  /* TAKEN OUT IS TAKEN OUT. The police cancelled one, a person took it out, and
     the same list loaded again brought it back, ready to be charged; so did the
     next list, for as long as the fine stood on it (2026-12-29). */
  const Y = { file_no: '80000008', lines: [{ number: '7201', day: day(2), time: '09:20', plate: T2, fee: 100 }] }; const y1 = await fines(Y, { taken_at: `${day(10)}T09:00:00+04:00` });
  const out = await fetch(`${base}/api/fines/withdraw`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: y1.body.rows[0].id, by: 'ahsan', why: 'The police cancelled it', dry_run: false }) }).then((r) => r.json());
  check('the person who takes a fine off a list out is told that no list brings it back', /A list that still holds it does not bring it back/.test(out.sentence), out);
  const notices = await count('fine_notice'); const y2 = await fines(Y, { taken_at: `${day(10)}T09:00:00+04:00`, name: 'again.xls' }); check('the same file again does not', y2.status === 200 && y2.body.nothing === true && (await count('fine_notice')) === notices, y2);
  const y3 = await fines({ file_no: '80000008', lines: [...Y.lines, { number: '7202', day: day(9), time: '09:20', plate: ['Z', '99998'], fee: 100 }] }, { taken_at: `${day(11)}T09:00:00+04:00` });
  check('…nor another list that still holds it, and it says who took it out and why', y3.status === 200 && y3.body.rows.length === 0 && (await count('fine_notice')) === notices && y3.body.checks.some((c) => c.ok && /1 fine taken out before stays out: 7201 \(.*The police cancelled it\)/.test(c.text)), y3);
  /* ONLY THE SAME FINE. Two authorities can use one number, and a fine typed by
     hand is taken out as cancelled or as a mistake: the list that says the same
     of it does not bring it back, one that says something else puts it right. */
  const y4 = await fines({ file_no: '80000008', lines: [...Y.lines, { number: '7201', day: day(9), time: '10:20', plate: T2, fee: 900, source: 'Abu Dhabi Police' }].slice(1) }, { taken_at: `${day(12)}T09:00:00+04:00` });
  check('another authority\u2019s fine with the same number is another fine', y4.status === 200 && y4.body.rows.length === 1 && y4.body.rows[0].authority === 'Abu Dhabi Police' && y4.body.rows[0].amount === 900, [y4.status, y4.body.rows, y4.body.checks]);
  const byHand = async (number, more) => (await fetch(`${base}/api/fines`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ authority: 'Dubai Police', number, plate: 'T10002', day: day(3), time: '11:00', amount: 400, reason: 'Speeding', no_proof_why: 'made up', by: 'ahsan', dry_run: false, ...more }) })).json();
  const takeOut = async (id, why) => (await fetch(`${base}/api/fines/withdraw`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id, by: 'ahsan', why, dry_run: false }) })).json();
  const h1 = await byHand('7203'); const h2 = await byHand('7204', { time: '11:30', plate: 'T10001' }); const said = await takeOut(h1.id, 'The police cancelled it'); await takeOut(h2.id, 'The wrong car was typed');
  const y5 = await fines({ file_no: '80000008', lines: [{ number: '7203', day: day(3), time: '11:00', plate: T2, fee: 400 }, { number: '7204', day: day(3), time: '11:30', plate: T2, fee: 400 }] }, { taken_at: `${day(13)}T09:00:00+04:00` });
  check('one typed by hand and cancelled stays out of the list that says the same; one typed for the wrong car comes back right', y5.status === 200 && y5.body.rows.map((r) => `${r.number} ${r.plate}`).join() === '7204 T10002' && y5.body.checks.some((c) => /stays out: 7203 /.test(c.text)) && /says the same of it does not bring it back; one with another car, time or amount does/.test(said.sentence), [y5.body.rows, y5.body.checks, said]);
  /* THE SAME FINE THROUGH BOTH KINDS OF LIST. A list whose columns a person chose
     gives both languages of the reason, and one authority for the whole of it:
     the department's own file gives neither, and the fine came back. */
  const D3 = day(3).split('-').reverse().join('/'); const chosen = (lines) => send('/api/fines/sheet', ['Ticket Number,Ticket Date,Ticket Time,Plate Code,Plate Number,Ticket Fee,Ticket Violation', ...lines].join('\n'), { map: {}, authority: 'Dubai Police', no_proof_why: 'made up' });
  const c1 = await chosen([`7205,${D3},12:00,T,10002,600,\u0645\u062e\u0627\u0644\u0641\u0629 / Speeding`]); await takeOut(c1.body.rows[0].id, 'The police cancelled it');
  const C = { file_no: '80000008', lines: [{ number: '7205', day: day(3), time: '12:00', plate: T2, fee: 600, what: '\u0645\u062e\u0627\u0644\u0641\u0629 / Speeding' }, { number: '7206', day: day(3), time: '12:05', plate: T2, fee: 200, source: 'PTA' }] }; const c2 = await fines(C, { taken_at: `${day(14)}T09:00:00+04:00` });
  check('one taken out of a list with chosen columns stays out of the department\u2019s own file, whatever the reason reads', c1.body.rows.length === 1 && c2.status === 200 && c2.body.rows.map((r) => r.number).join() === '7206' && c2.body.checks.some((c) => /stays out: 7205 /.test(c.text)), [c1.body.detail || c1.body.rows, c2.body.rows, c2.body.checks]);
  await takeOut(c2.body.rows[0].id, 'The RTA cancelled it'); const c4 = await fines(C, { taken_at: `${day(14)}T09:00:00+04:00` }); check('\u2026and the same file again has nothing new', c4.status === 200 && c4.body.nothing === true, c4.body); const c3 = await chosen([`7206,${D3},12:05,T,10002,200,Stopping on the bus lane`, `7207,${D3},12:10,T,10002,200,Parking`]);
  check('and one off the own file stays out of a list where another authority was picked for all of it', c2.body.rows[0].authority !== 'Dubai Police' && c3.body.rows.map((r) => r.number).join() === '7207' && c3.body.checks.some((c) => /stays out: 7206 /.test(c.text)), [c3.body.detail || c3.body.rows, c3.body.checks]);
  for (const r of [...y4.body.rows, ...y5.body.rows, ...c3.body.rows]) await takeOut(r.id, 'made up');
  const pic = await fetch(`${base}/api/picture/car/${list[0].picture}`); check('the list itself is kept as the proof, as a download', pic.status === 200 && /attachment/.test(pic.headers.get('content-disposition') || '') && isXls(Buffer.from(await pic.arrayBuffer())), pic.status);
}

console.log('\n5. the rule, and one yes from a second person');
{
  const decide = async (by, more = {}) => { const list = (await (await fetch(`${base}/api/fines`)).json()).rows.filter((r) => r.state === 'open'); const r = await fetch(`${base}/api/fines/decide`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ by, dry_run: false, decision: 'rule', ids: list.map((r2) => r2.id), ...more }) }); return { status: r.status, body: await r.json() }; };
  const self = await decide('ahsan', { dry_run: true }); check('whoever loaded them decides none of them, tinting included', self.status === 409 && self.body.left.length === 10 && self.body.left.some((x) => x.number === '7005' && /loaded the list/.test(x.why)), self);
  const [tint] = await q(`SELECT id FROM fine_notice WHERE number = '7005'`); const alone = await decide('ahsan', { ids: undefined, id: tint.id, decision: 'company', why: 'small enough' }); check('\u2026nor one by itself, however small', alone.status === 400 && /Someone other than the person who loaded the list/.test(alone.body.detail), alone);
  /* Typed on his account by hand before there were files, and the driver
     changed while the second person was looking. */
  const name = async (n) => (await q(`SELECT id::int AS id, person_id::int AS p, amount::float AS amount, to_char(at AT TIME ZONE 'Asia/Dubai', 'YYYY-MM-DD') AS on FROM fine_notice WHERE number = $1`, [n]))[0]; const t8 = await name('7001');
  await q(`INSERT INTO driver_ledger (person_id, person_name, resolved_from, effective_on, type_code, direction, book, amount, note, settles_via, entered_by) SELECT $1::bigint, 'x', 'test', $2::date, t.code, t.direction, t.book, $3::numeric, 'typed by hand', 'none', 'nadeem' FROM ledger_type t WHERE t.code = 'traffic_fine'`, [t8.p, plus(t8.on, 3), t8.amount]);
  const s2 = await name('7002'); const moved = await decide('haseeb', { ids: [t8.id, s2.id], people: { [t8.id]: t8.p, [s2.id]: t8.p }, dry_run: true });
  check('a fine typed on his account already stays open, with the reason', moved.body.left?.some((x) => x.id === t8.id && /already typed on Test Driver One.s account.*Nadeem/i.test(x.why)), moved); check('and one whose driver is another than the one shown stays open', moved.body.left?.some((x) => x.id === s2.id && /Another driver was named/.test(x.why)), moved);
  const ask = await decide('haseeb', { ids: undefined, id: t8.id, decision: 'driver', why: 'he drove' }); check('by itself it asks whether it is another fine', ask.status === 409 && ask.body.needs === 'another' && (await decide('haseeb', { ids: undefined, id: t8.id, decision: 'driver', why: 'he drove', another: true, dry_run: true })).status === 200, ask);
  await q(`INSERT INTO driver_ledger (person_id, person_name, resolved_from, effective_on, type_code, direction, book, amount, note, settles_via, entered_by, reverses_id) SELECT l.person_id, l.person_name, 'test', l.effective_on, t.code, t.direction, l.book, -l.amount, 'undone', 'none', 'nadeem', l.id FROM driver_ledger l JOIN ledger_type t ON t.code = 'correction_' || l.book || '_down' WHERE l.entered_by = 'nadeem'`); // as undoLines() writes it
  const d = await decide('haseeb'); check('a second person approves all at once: four on drivers, one on the company, and the five with no driver stay', d.status === 200 && d.body.driver.fines === 4 && d.body.driver.total === 1220 && d.body.company.fines === 1 && d.body.company.total === 500 && d.body.left.length === 5 && d.body.left.every((x) => /No driver/.test(x.why)), d);
  const led = await q(`SELECT amount::float AS amount, person_id FROM driver_ledger_standing ORDER BY 1`); check('each driver is charged the whole fee, the 20 with it', led.length === 4 && led.map((x) => Math.abs(x.amount)).join() === '100,200,300,620', led);
  check('why it is so is written on each', (await q(`SELECT decision_why FROM fine_notice WHERE number = '7005'`))[0].decision_why === payerOf({ reason: 'tinting' }).why);
  check('an investor pays tinting too, a hotel driver does not', payerOf({ reason: '2-14 Shading or tinting', plan: 'investor' }).pays === 'driver' && payerOf({ reason: '2-14 Shading or tinting', plan: 'hotel' }).pays === 'company' && payerOf({ reason: 'Speeding', plan: 'hotel' }).pays === 'driver');
}

console.log('\n6. the same answer in any order');
{
  /* A car that stood still for forty days, then drove with the same man; and
     one that came back with another. The day asked about stands alone in its
     file, or beside a day two months away: the answer may not change. */
  const at = (d, h) => `${plus(M, d)}T${h}:00+04:00`; const [a, b] = await q(`SELECT driver_ext_id AS ext, driver_name AS name FROM trip WHERE driver_ext_id IS NOT NULL GROUP BY 1, 2 ORDER BY 1 LIMIT 2`); let k = 0;
  for (const [who, plate, d] of [[a, 'T30001', -60], [a, 'T30001', -20], [a, 'T30002', -60], [b, 'T30002', -20]]) await q(`INSERT INTO trip (platform, external_id, fleet_id, plate, driver_ext_id, driver_name, requested_at, ended_at, status) VALUES ('uber', $1, 'ecosine', $2, $3, $4, $5::timestamptz, $5::timestamptz + interval '20 minutes', 'completed')`, [`order-${++k}`, plate, who.ext, who.name, at(d, '10:00')]);
  const x = { plate: 'T30001', at: at(-40, '12:00') }; const y = { plate: 'T30002', at: at(-40, '12:00') }; const short = (w) => [w.step, w.strength, w.name];
  const alone = short(await whoHadCar(q, x)); const list = await whoHadCars(q, [{ plate: 'T30001', at: at(-70, '12:00') }, x, { plate: 'T30001', at: at(-15, '12:00') }]);
  check('the booking before and the one after are found twenty days away', alone[0] === 2 && alone[1] === 'strong' && alone[2] === a.name, alone);
  check('and beside other days it is the same answer', JSON.stringify(short(list[1])) === JSON.stringify(alone), list.map(short));
  check('two different drivers around it: nobody is named', short(await whoHadCar(q, y))[1] === 'nobody', await whoHadCar(q, y));
}
console.log(`\n${pass} passed, ${fail} failed`); m.server.close(); process.exit(fail ? 1 : 0);
