/* THE SALIK STATEMENT: READING ONE, AND REFUSING ONE.
   ─────────────────────────────────────────────────────────────────────────
   src/salik_statement.js and POST /api/costs/salik, for a file of any shape but
   Salik's own (that one: test/salik_fine_files.test.mjs). NO REAL SALIK FILE HAS
   BEEN SEEN: every file here is made up, with made-up plates, in shapes a
   statement could have. What is proved is that a person's columns are followed,
   that the file must add up to its own total, and that one crossing counts
   once. It does not prove that the first real file reads without help.

   REVERSIONS (each run 2026-12-25, failed as named, then put back):
     cost_routes.js, the `got.read_total !== stated` test out → a file that does
       not add up is used;
     cost_routes.js, the fingerprint test out → the same file twice is an
       index error with no name in it;
     salik_statement.js, `nth` left at 1 → a statement that lists the same
       crossing twice loses one;
     salik_statement.js, `bad.length` ignored → a line that cannot be read is
       dropped quietly;
     cost_routes.js, replaceTotals() out → the typed total and the statement are
       both live. */
import { PGlite } from '@electric-sql/pglite';
import { applySchema } from './schema.mjs';
import { mountAll } from './mount.mjs';
import { readTable, proposeMap, readCrossings, moneyOf, whenOf } from '../src/salik_statement.js';
import { Workbook } from '../src/xlsx_write.js';

let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? (pass++, console.log(`  ✓ ${n}`)) : (fail++, console.log(`  ✗ ${n} ${typeof x === 'string' ? x : JSON.stringify(x)}`)); };

const today = new Date(Date.now() + 4 * 3600e3).toISOString().slice(0, 10);
const plus = (d, n) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const first = (d) => `${d.slice(0, 7)}-01`;
const M = first(plus(first(today), -1)); const E = plus(first(today), -1);
const dmy = (d) => d.split('-').reverse().join('/');
const csv = (rows) => Buffer.from(rows.map((r) => r.map((c) => (/[",]/.test(String(c)) ? `"${c}"` : c)).join(',')).join('\n'), 'utf8');

console.log('\n1. one cell at a time');
{
  check('amounts', moneyOf('AED 1,234.50') === 1234.5 && moneyOf('(4.20)') === -4.2 && moneyOf(4) === 4 && moneyOf('4.20 AED') === 4.2);
  check('a word is not an amount, and neither is a nought invented for it', moneyOf('n/a') === null && moneyOf('') === null);
  check('dates, each way round', whenOf('13/11/2026 07:05', 'dmy').day === '2026-11-13' && whenOf('11/13/2026 7:05 PM', 'mdy').time === '19:05:00' && whenOf('05-Nov-2026', 'dmy').day === '2026-11-05' && whenOf('2026-11-05T23:10:00', 'dmy').time === '23:10:00');
  check('a day that does not exist is not a date', whenOf('31/11/2026', 'dmy') === null && whenOf('soon', 'dmy') === null);
}

console.log('\n2. a file, and which column is which');
const HEAD = ['Transaction Date', 'Time', 'Toll Gate', 'Plate', 'Tag Number', 'Amount (AED)'];
const X = (d, t, g, p, a) => [dmy(d), t, g, p, '70001', a];
const LINES = [X(M, '08:01', 'Gate A', 'T10001', '4.00'), X(M, '08:30', 'Gate B', 'T10001', '6.00'), X(plus(M, 14), '18:00', 'Gate A', 'T10002', '4.00'),
  X(plus(M, 14), '18:00', 'Gate A', 'T10002', '4.00'), X(E, '23:59', 'Gate A', 'T10001', '6.00')];
const FILE = csv([['Salik account statement'], ['Account', '900001'], [], HEAD, ...LINES, ['Total', '', '', '', '', '24.00']]);
{
  const t = readTable(FILE); const g = proposeMap(t.rows);
  check('the header is found under a title, and each column named', g.header === 3 && g.columns.date === 0 && g.columns.time === 1 && g.columns.gate === 2 && g.columns.plate === 3 && g.columns.tag === 4 && g.columns.amount === 5, g);
  check('the statement\u2019s own total is offered, not added in', g.total === 24, g.total);
  check('the day and month order is settled by a number over 12', g.order === 'dmy' && g.order_sure === true, g);
  const r = readCrossings(t.rows, g);
  check('every crossing is read, the total row is not one', r.lines?.length === 5 && r.read_total === 24 && r.from === M && r.to === E, r.refused || [r.lines?.length, r.read_total]);
  check('two lines alike in every way are two crossings', r.lines.filter((l) => l.nth === 2).length === 1);
  const odd = readTable(csv([HEAD, [dmy(M), '08:00', 'A', 'T1', '1', '4'], ['nonsense', '08:00', 'A', 'T1', '1', '4']]));
  const bad = readCrossings(odd.rows, proposeMap(odd.rows));
  check('a line that cannot be read refuses the file, with its row', /Row 3: "nonsense" is not a date/.test(bad.refused || ''), bad);
  const unsure = proposeMap(readTable(csv([HEAD, ['03/04/2026', '08:00', 'A', 'T1', '1', '4']])).rows);
  check('03/04 alone does not settle the order: a person is asked', unsure.order_sure === false);
  const mixed = [['Date', 'Type', 'Amount'], [dmy(M), 'Toll', '-4.00'], [dmy(M), 'Top-up', '100.00']];
  const mt = readTable(csv(mixed)); const mg = proposeMap(mt.rows);
  check('top-ups among crossings: refused until their type is chosen', /holds more than crossings/.test(readCrossings(mt.rows, mg).refused || ''));
  const only = readCrossings(mt.rows, { ...mg, type_value: 'Toll' });
  check('…then left out, counted and said', only.read_total === 4 && only.left_out.count === 1 && only.left_out.amount === 100, only);
  check('a PDF, a broken old Excel file and a picture are refused in words', /PDF/.test(readTable(Buffer.from('%PDF-1.7 x')).refused) && /Excel/.test(readTable(Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 1])).refused) && /not a CSV/.test(readTable(Buffer.from([0x89, 0x50, 0, 0, 1, 2])).refused));
}
{
  const wb = new Workbook(); wb.sheet('Notes').text('made up');
  const s = wb.sheet('Trips'); s.header(HEAD, ['date', 'text', 'text', 'text', 'text', 'money']);
  for (const l of LINES) s.row([l[0].split('/').reverse().join('-'), l[1], l[2], l[3], l[4], Number(l[5])]);
  const t = readTable(wb.toBuffer()); const r = readCrossings(t.rows, proposeMap(t.rows));
  check('an Excel file: the sheet with the list is chosen, dates and all', t.sheet === 'Trips' && t.sheets.length === 2 && r.lines?.length === 5 && r.read_total === 24 && r.lines[0].day === M && r.lines[0].time === '08:01:00', [t.refused, t.sheet, r.refused || r.lines?.[0]]);
}

console.log('\n3. through the route, on real tables');
const pg = new PGlite(); await applySchema(pg);
const q = (t, p) => pg.query(t, p).then((r) => r.rows);
const m = await mountAll(pg, {});
for (const [f, x] of [['ecosine', 'a'], ['egari', 'b']]) await q(`INSERT INTO trip (platform, fleet_id, external_id, driver_ext_id, driver_name, plate, requested_at, status) VALUES ('uber',$1,$2,'U','Test Driver','T10001',$3,'completed')`, [f, x, `${M}T10:00:00+04`]);
const load = async (file, about, by = 'ahsan') => {
  const r = await fetch(`http://127.0.0.1:${m.port}/api/costs/salik?about=${encodeURIComponent(JSON.stringify({ by, ...about }))}`, { method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body: file });
  return { status: r.status, body: await r.json().catch(() => null) };
};
const post = async (path, body, by = 'ahsan') => { const r = await fetch(`http://127.0.0.1:${m.port}/api/costs/${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ by, dry_run: false, ...body }) }); return { status: r.status, body: await r.json().catch(() => null) }; };
const salik = async (more = '') => (await m.get(`/api/finance/income-statement?from=${M}&to=${E}${more}&_=${Math.random()}`)).body.cost_of_revenue.lines.find((l) => l.key === 'salik_paid');
const about = { name: 'made-up.csv', map: {}, fleet_id: 'ecosine', account: '900001', covers_from: M, covers_to: E, stated_total: '24.00' };
{
  const a = await load(FILE, { name: 'made-up.csv' });
  check('first the columns are shown with the file\u2019s own lines, and nothing is written', a.status === 200 && a.body.step === 'columns' && a.body.file.guess.sample.length === 6 && (await q('SELECT 1 FROM statement_import')).length === 0, a);
  const rd = await load(FILE, { ...about, step: 'read' });
  check('then what they read as', rd.body.step === 'read' && rd.body.reading.lines === 5 && rd.body.reading.read_total === 24, rd);
  await post('monthly', { month: M, items: [{ category: 'salik_total', fleet_id: 'ecosine', amount: '30', no_proof_why: 'made up' }] });
  check('a typed total is in', (await salik('&fleet=ecosine')).value === -30);
  const dry = await load(FILE, about);
  check('a check says what it replaces and writes nothing', dry.status === 200 && dry.body.step === 'done' && /replaces the AED 30\.00/.test(dry.body.sentence) && (await q('SELECT 1 FROM toll_crossing')).length === 0, dry);
  const off = await load(FILE, { ...about, stated_total: '25.00' });
  check('a file that does not add up is refused, saying how far apart', off.status === 400 && /AED 24\.00 and the statement says AED 25\.00: AED 1\.00 apart/.test(off.body.detail), off);
  const kept = await load(FILE, { ...about, stated_total: '25.00', dry_run: false });
  check('…sent for real it is kept with its reason and is in no total', !!kept.body.refused && (await q(`SELECT 1 FROM toll_crossing`)).length === 0 && (await q(`SELECT status FROM statement_import`))[0].status === 'refused' && (await salik('&fleet=ecosine')).value === -30, kept);
  const w = await load(FILE, { ...about, covers_to: plus(E, -1) });
  check('a crossing outside the days it covers refuses it', w.status === 400 && /outside/.test(w.body.detail), w);
  const ok = await load(FILE, { ...about, dry_run: false });
  check('it adds up: every crossing kept', ok.status === 200 && ok.body.kept === 5 && ok.body.repeated === 0 && (await q('SELECT 1 FROM toll_crossing WHERE live')).length === 5, ok);
  const s = await salik('&fleet=ecosine');
  check('the line is the statement\u2019s, not the typed total, and never the two added', s.value === -24 && s.state === 'complete' && s.parts[0].basis === 'statement' && (await q(`SELECT 1 FROM cost_entry WHERE category = 'salik_total' AND reverses_id IS NOT NULL`)).length === 1, s);
  check('the typed total cannot come back while the statement stands', (await post('monthly', { month: M, items: [{ category: 'salik_total', fleet_id: 'ecosine', amount: '30', no_proof_why: 'made up' }] })).status === 409);
  const again = await load(FILE, { ...about, name: 'renamed.csv' });
  check('the same file under another name is refused, naming the first', again.status === 409 && /made-up\.csv/.test(again.body.detail) && again.body.duplicate_of === ok.body.id, again);
  const more = csv([HEAD, LINES[4], X(E, '23:00', 'Gate C', 'T10001', '5.00')]);
  const over = await load(more, { ...about, name: 'two.csv', covers_from: E, stated_total: '11.00', dry_run: false });
  check('a second file that overlaps: the crossing already in is not counted twice', over.status === 200 && over.body.kept === 1 && over.body.repeated === 1 && (await salik('&fleet=ecosine')).value === -29, over);
  const half = await m.get(`/api/finance/income-statement?from=${M}&to=${plus(M, 4)}&fleet=ecosine&_=1`);
  check('with a statement, part of a month has a figure too', half.body.cost_of_revenue.lines.find((l) => l.key === 'salik_paid').value === -10, half.body.cost_of_revenue.lines);
  check('no driver is named anywhere in what is kept', !(await q(`SELECT column_name FROM information_schema.columns WHERE table_name = 'toll_crossing'`)).some((c) => /driver|person/.test(c.column_name)));
}
{
  const big = csv([HEAD, X(M, '09:00', 'Gate A', 'T10002', '1500.00')]);
  const b = { ...about, name: 'big.csv', fleet_id: 'egari', account: '900002', stated_total: '1500', dry_run: false };
  const r = await load(big, b);
  check('above the limit it waits for a second person, and is in no total', r.status === 200 && r.body.needs_second === true && (await salik('&fleet=egari')).value === null, r);
  const miss = (await m.get(`/api/costs/missing?month=${M}&_=2`)).body;
  check('…and What is missing says so', miss.gross.some((i) => i.statement_id === r.body.id && /waits for a second person/.test(i.text)), miss.gross);
  check('not by the one who loaded it', (await post('approve', { statement_id: r.body.id, answer: 'approve' })).status === 400);
  const ok = await post('approve', { statement_id: r.body.id, answer: 'approve' }, 'haseeb');
  check('approved: it counts', ok.status === 200 && (await salik('&fleet=egari')).value === -1500, ok);
  const [f] = await q(`SELECT id FROM statement_import WHERE file_name = 'made-up.csv' AND status = 'ok'`);
  const w1 = await post('salik/withdraw', { id: Number(f.id), why: 'Wrong file' });
  check('a statement a later one leans on is not taken out first', w1.status === 409 && /two\.csv/.test(w1.body.detail), w1);
  const w2 = await post('salik/withdraw', { id: r.body.id, why: 'Wrong file' });
  check('taken out: it is in no total, and can be loaded again', w2.status === 200 && (await salik('&fleet=egari')).value === null && (await load(big, b)).status === 200, w2);
}

m.close?.();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
