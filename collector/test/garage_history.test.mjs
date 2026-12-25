/* THE GARAGE'S PAST, LOADED FROM TWO WORKBOOKS: the reader, then the real
   routes on the real schema.
   ─────────────────────────────────────────────────────────────────────────
   src/garage_history.js, api/garage_history_routes.js, sql/schema_v170.sql,
   docs/GARAGE-PLAN.md "The existing records". Every sheet here is made up, in
   the shape the plan describes: documents where a payment, a revised copy, the
   same paper twice and an undated copy hide among the invoices, and a log with
   blank rows, a month's total and jobs written twice.

   What it holds: the count and the total a person states decide, to the fils;
   an old invoice is a cost of its own month, once; the log's amounts are a cost
   nowhere; a load goes in once and comes out whole; and nothing from the past
   reaches today's board, a warning, or a car's days off the road.

   REVERSIONS (each run 2026-12-25, failed as named, then put back;
   78 passed with everything in place):
     garage_history_routes.js, the count and total not compared → only the
       database still refuses, with no sentence: 74 passed, 4 failed;
     garage_history.js, the undated copy kept → eight invoices, and nothing
       after it can load;
     garage_history.js, lines used whether or not they fit → 77 passed, 1 failed;
     garage_history.js, two orders of dates taken → 77 passed, 1 failed;
     garage_history_routes.js, invoices already typed not looked for → 77
       passed, 1 failed; closed months not asked → 65 passed, 13 failed; work
       added by hand not looked for → 74 passed, 4 failed; the undo leaving the
       invoices → 76 passed, 2 failed;
     garage_history_routes.js, typed work of the same car and amount not looked
       for → 79 passed, 1 failed (the independent review);
     garage_sql.js, history among the repeats → 77 passed, 1 failed;
     garage_routes.js, costs joined to the car list → 77 passed, 1 failed. */
import { PGlite } from '@electric-sql/pglite';
import { applySchema } from './schema.mjs';
import { mountAll } from './mount.mjs';
import { DOCS, LINES, LOG, book, csv } from './garage_history_sheets.mjs';
import { readTable, proposeColumns, readInvoices, readLog, workOf, plateOf, NO_CAR } from '../src/garage_history.js';

let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? (pass++, console.log(`  ✓ ${n}`)) : (fail++, console.log(`  ✗ ${n} ${typeof x === 'string' ? x : JSON.stringify(x)}`)); };
const close = (a, b) => a != null && Math.abs(Number(a) - Number(b)) < 0.005;
const T = '2026-06-30';

const named = { payments: ['R0004'], replaced: [{ old: 'R0005', by: 'R0006' }] };

console.log('1. the invoices, read');
const g1 = proposeColumns('invoices', DOCS);
check('the columns are guessed from their headings', JSON.stringify(g1.columns) === JSON.stringify({ doc: 0, garage: 1, number: 2, day: 3, plate: 4, total: 6, vat: null, words: 5 }), g1.columns);
const gl = proposeColumns('lines', LINES); const inv = readInvoices(DOCS, g1, { ...named, today: T, lineRows: LINES, lineMap: gl });
check('eleven documents are seven invoices', inv.documents === 11 && inv.kept?.length === 7, inv.refused || inv.kept.map((k) => k.ref));
check('their total is the seven, to the fils', close(inv.total, 105 + 520 + 200 + 333.33 + 1000 + 77.7 + 50), inv.total);
check('each document left out says which rule took it', JSON.stringify(inv.left_out.map((l) => [l.rule, l.count, l.refs.join()])) === JSON.stringify([['payment', 1, 'R0004'], ['replaced', 1, 'R0005'], ['same', 1, 'R0002'], ['undated', 1, 'R0003']]), inv.left_out);
check('the sheet\u2019s own total row is not a document', !inv.kept.some((k) => close(k.total, 3896.03)));
const of = (r) => inv.kept.find((k) => k.ref === r);
check('lines with VAT on top make the invoice exactly', of('R0001').lines.length === 2 && close(of('R0001').lines.reduce((s, l) => s + l.parts, 0), 100) && close(of('R0001').lines.reduce((s, l) => s + l.vat, 0), 5), of('R0001').lines);
check('lines that already come to the invoice carry no VAT', of('R0007').lines.length === 2 && of('R0007').lines.every((l) => l.vat === 0), of('R0007').lines);
check('lines that do not fit their invoice are not used', of('R0008').lines.length === 1 && close(of('R0008').lines[0].parts, 333.33) && /not split/.test(of('R0008').lines[0].words), of('R0008').lines);
check('every invoice\u2019s lines come to it to the fils', inv.kept.every((k) => close(k.lines.reduce((s, l) => s + l.parts + l.vat, 0), k.total)));
check('two cars in one cell is no car', of('R0009').plate === null && of('R0009').car_words === 'T10001 and T10002');
check('without the payments named, there is one more', readInvoices(DOCS, g1, { ...named, payments: [], today: T }).kept.length === 8);
check('a document that is not in the file is refused by name', /R0999/.test(readInvoices(DOCS, g1, { payments: ['R0999'], today: T }).refused || ''));
check('an amount that cannot be read is refused by its row', /Row 2 .*no total/.test(readInvoices([DOCS[0], ['R0001', 'G', 'I', '2026-01-01', 'T10001', '', 'n/a']], g1, { today: T }).refused || ''));
check('a missing column is asked for by name', /Total with VAT/.test(readInvoices(DOCS, { ...g1, columns: { ...g1.columns, total: null } }, { today: T }).refused || ''));

console.log('2. the log, read');
const lg = proposeColumns('log', LOG);
check('the log\u2019s columns are guessed', JSON.stringify(lg.columns) === JSON.stringify({ plate: 0, garage: 2, day: 3, out: 8, words: 4, amount: 5, after: 6, number: 7 }), lg.columns);
const l0 = readLog(LOG, lg, { today: T });
check('seven jobs before anybody says which are the same', l0.kept?.length === 7 && l0.documents === 9, l0.refused || l0.kept.length);
check('the blank row and the month\u2019s total are not jobs', JSON.stringify(l0.left_out.map((x) => [x.rule, x.count])) === JSON.stringify([['blank', 1], ['total', 1]]), l0.left_out);
check('two neighbours of one amount are shown, not decided', JSON.stringify(l0.alike.map((a) => [a.row, a.of, a.said])) === JSON.stringify([[4, 3, false], [10, 9, false]]), l0.alike);
const l1 = readLog(LOG, lg, { today: T, same: [4] });
check('a row a person calls the same job adds nothing', l1.kept.length === 6 && close(l1.total, 105 + 650 + 300 + 90 + 90), [l1.kept.length, l1.total]);
check('a discount is the amount', l1.kept[1].amount === 650);
check('words for a date are no date, and are said', l1.kept.filter((j) => !j.day).length === 2 && l1.kept.some((j) => j.unread_day === 'before nov 2025'));
check('a job with no amount is held with none, not zero', l1.kept[3].amount === null && l1.no_amount === 1, l1.kept[3]);
check('another garage\u2019s bill for the same job adds its amount to it', (() => {
  const two = [LOG[0], ['T10001', '', 'Third Garage', '05/05/2026', 'Door', '100', '', '', ''], ['T10001', '', 'Made Up Garage', '05/05/2026', 'door', '40', '', '', '']];
  const a = readLog(two, lg, { today: T }); const b = readLog(two, lg, { today: T, same: [3] });
  return /another garage/.test(a.alike[0]?.why || '') && b.kept.length === 1 && b.kept[0].amount === 140;
})());
check('a row of another car cannot be called the same job', /not the same car/.test(readLog(LOG, lg, { today: T, same: [3] }).refused || ''));
const mixed = [LOG[0], ['T10001', '', 'G', new Date('2026-11-08T00:00:00Z'), 'x', '1', '', '', ''], ['T10001', '', 'G', '23-08-2026', 'y', '2', '', '', '']];
check('dates in two orders are refused, with the way out', /CSV/.test(readLog(mixed, lg, { today: '2026-12-01' }).refused || ''));
check('a year far from its neighbours is pointed at', (() => { const r = [LOG[0], ...['01/05/2026', '02/05/2026', '03/05/2024', '04/05/2026'].map((d, i) => ['T10001', '', `G${i}`, d, `w${i}`, String(i + 1), '', '', ''])]; const x = readLog(r, lg, { today: T }).look; return x.length === 1 && x[0].row === 4; })());
check('the work is read from the words', ['Break pads change', 'A/C gas', 'Tyrechange 2', 'Depot to the yard', 'Lower arm', 'To many work done'].map(workOf).join() === 'brakes,ac,tyres,recovery,suspension,not_named', ['Break pads change', 'A/C gas', 'Tyrechange 2', 'Depot to the yard', 'Lower arm', 'To many work done'].map(workOf));
check('a plate is one word with a digit in it', plateOf('t 10001') === 'T10001' && plateOf('T10001 and T10002') === null && plateOf('office') === null && plateOf('') === null);

/* ── the routes ───────────────────────────────────────────────────────── */
const pg = new PGlite(); await applySchema(pg);
const q = (t, p) => pg.query(t, p).then((r) => r.rows);
const m = await mountAll(pg, {});
const get = async (path) => (await m.get(`${path}${path.includes('?') ? '&' : '?'}_=${Math.random()}`)).body;
const post = async (path, body, by = 'ahsan') => { const r = await fetch(`http://127.0.0.1:${m.port}${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ by, ...body }) }); return { status: r.status, body: await r.json().catch(() => null) }; };
const load = async (bytes, about, fleet = '') => { const r = await fetch(`http://127.0.0.1:${m.port}/api/garage/history?${fleet}${new URLSearchParams({ about: JSON.stringify({ by: 'ahsan', name: 'made-up.xlsx', ...about }) })}`, { method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body: bytes }); return { status: r.status, body: await r.json().catch(() => null) }; };
await q(`INSERT INTO vehicle (plate, fleet_id, make, model, year, vin) VALUES ('T10001','ecosine','Make','Model',2023,'MADEUPVIN1'), ('T10002','egari','Make','Model',2023,'MADEUPVIN2')`);
await q(`INSERT INTO garage (id, name, kind, created_by) VALUES (900, 'Made Up Garage', 'mechanical', 'ahsan')`);
const wb = await book([['Summary', [['Audit', 'made up']]], ['Documents', DOCS], ['Lines', LINES]]); const logCsv = csv(LOG);
const counts = async () => (await q(`SELECT (SELECT count(*) FROM garage_visit WHERE voided_at IS NULL)::int AS visits, (SELECT count(*) FROM garage_invoice WHERE voided_at IS NULL)::int AS invoices, (SELECT count(*) FROM garage_line WHERE voided_at IS NULL)::int AS lines, (SELECT coalesce(sum(parts+labour+vat),0)::float FROM garage_line WHERE voided_at IS NULL) AS cost, (SELECT count(*) FROM garage_import)::int AS loads, (SELECT count(*) FROM garage WHERE retired_at IS NULL)::int AS garages`))[0];

console.log('3. the file is read, and nothing is kept');
const bare = { kind: 'invoices', sheet: 'Documents' };
const s1 = await load(wb, bare);
check('the file alone answers its sheets and a guess at its columns', s1.status === 200 && s1.body.step === 'columns' && s1.body.file.sheets.join() === 'Summary,Documents,Lines' && s1.body.file.guess.columns.total === 6, s1.body);
const said = { ...bare, map: { order: 'dmy' }, ...named, lines: { sheet: 'Lines' } };
const s2 = await load(wb, { ...said, step: 'read' });
check('read, it says what it comes to and what was left out', s2.body.reading?.kept === 7 && close(s2.body.reading.total, 2286.03) && s2.body.reading.left_out.length === 4 && s2.body.reading.undated === 1 && s2.body.reading.no_car === 1, s2.body);
check('the first of its invoices and the last are named', s2.body.reading.from === '2026-03-02' && s2.body.reading.to === '2026-05-01');
const ok = { ...said, stated_count: '7', stated_total: '2,286.03', undated_day: '2026-02-01' };
const off1 = await load(wb, { ...ok, stated_total: '2286.04' });
check('one fils apart is refused, with both amounts', off1.status === 400 && /2,286\.03/.test(off1.body.detail) && /0\.01 apart/.test(off1.body.detail), off1.body);
const off2 = await load(wb, { ...ok, stated_count: 11 });
check('another count is refused, with both counts', off2.status === 400 && /7 invoices/.test(off2.body.detail) && /11/.test(off2.body.detail), off2.body);
check('a count that is right for the wrong reason still needs the total', (await load(wb, { ...ok, payments: ['R0008'], stated_count: '7' })).status === 400);
check('an invoice with no date asks for a day', /no date/.test((await load(wb, { ...ok, undated_day: null })).body.detail || ''));
const chk = await load(wb, ok);
check('the check says what it will do', chk.status === 200 && chk.body.dry_run === true && /7 invoices become 6 garage visits/.test(chk.body.sentence) && chk.body.id === null, chk.body);
check('and keeps nothing', JSON.stringify(await counts()) === JSON.stringify({ visits: 0, invoices: 0, lines: 0, cost: 0, loads: 0, garages: 1 }), await counts());
check('somebody who looks after one fleet cannot load both', (await load(wb, ok, 'fleet=ecosine&')).status === 400);
check('a name nobody knows cannot load', (await load(wb, { ...ok, by: 'nobody' })).status === 400);

console.log('4. a closed month, and an invoice somebody already typed');
await q(`INSERT INTO period_lock_event (month, action, by_whom) VALUES ('2026-04-01','closed','haseeb')`);
const shut = await load(wb, { ...ok, dry_run: false });
check('a closed month is named and nothing goes in', shut.status === 409 && /April 2026 is closed/.test(shut.body.detail) && (await counts()).visits === 0, shut.body);
await q(`INSERT INTO period_lock_event (month, action, by_whom, why) VALUES ('2026-04-01','reopened','haseeb','Made up')`);
const mine = await post('/api/garage/visit', { plate: 'T10001', kind: 'maintenance', work_type: 'brakes', garage_id: 900, in_at: '2026-03-02T09:00', back_at: '2026-03-02T15:00' });
const typed = await post('/api/garage/invoice', { visit_id: mine.body.id, number: 'inv-1', invoice_date: '2026-03-02' });
const dup = await load(wb, { ...ok, dry_run: false });
check('an invoice already typed for that garage stops the load', dup.status === 409 && /INV-1 of Made Up Garage/.test(dup.body.detail) && dup.body.visit_id === mine.body.id, dup.body);
await post('/api/garage/visit/void', { id: mine.body.id, reason: 'Made up' });

/* Typed with no invoice number, or under the garage's other spelling, nothing
   but the car and the amount can say it is the same work. */
const loose = await post('/api/garage/visit', { plate: 'T10001', kind: 'maintenance', work_type: 'brakes', in_at: '2026-03-05T09:00', back_at: '2026-03-05T15:00' });
const bill = await post('/api/garage/line', { visit_id: loose.body.id, work_type: 'brakes', parts: 100, labour: 0, vat: 5 });
const twin = await load(wb, ok); const warn = twin.body.checks?.find((c) => /already typed/.test(c.text));
check('work typed without its invoice number is shown before the save: same car, same amount, within a month', twin.status === 200 && warn?.ok === false && warn.text.includes(`R0001, T10001, AED 105.00, is on visit ${loose.body.id}`) && /^1 invoice looks/.test(warn.text), twin.body);
await q(`UPDATE garage_visit SET in_at = in_at + interval '70 days', back_at = back_at + interval '70 days' WHERE id = $1`, [loose.body.id]);
check('two months apart it is not said to be the same', !(await load(wb, ok)).body.checks.some((c) => /already typed/.test(c.text)));
await post('/api/garage/line/void', { id: bill.body.id, reason: 'Made up' }); await post('/api/garage/visit/void', { id: loose.body.id, reason: 'Made up' });

console.log('5. loaded');
const before = await get('/api/garage/costs?from=2026-03-01&to=2026-05-31');
const saved = await load(wb, { ...ok, dry_run: false }); const inId = saved.body.id; const c1 = await counts();
check('seven invoices in six visits', saved.status === 200 && c1.visits === 6 && c1.invoices === 7 && c1.loads === 1, [saved.body, c1]);
check('the books go up by the stated total, to the fils', close(c1.cost, 2286.03), c1.cost);
const visits = (await get('/api/garage/visits?state=history')).rows;
check('each visit is marked as an old record, with its document', visits.length === 6 && visits.every((v) => v.history?.ref && v.state === 'back'), visits.map((v) => v.history));
check('the paper with no date says so', visits.filter((v) => v.history.undated).length === 1 && visits.find((v) => v.history.undated).in_at.slice(0, 10) === '2026-02-01');
check('how long it stayed is not known, not none', visits.every((v) => v.days === null), visits.map((v) => v.days));
check('two invoices of one garage, car and day are one visit', visits.some((v) => v.history.ref === 'R0001, R0007' && close(v.cost.total, 305)));
const nums = (await q(`SELECT number FROM garage_invoice WHERE voided_at IS NULL ORDER BY id`)).map((r) => r.number);
check('a number the garage used twice carries its document', nums.includes('S-8') && nums.includes('S-8 (R0011)'), nums);
check('an invoice for two cars belongs to no car', visits.filter((v) => v.plate === NO_CAR).length === 1 && /T10001 and T10002/.test(visits.find((v) => v.plate === NO_CAR).reason));
const cost = await get('/api/garage/costs?from=2026-03-01&to=2026-05-31');
check('the Costs tab counts them all, the one with no car too', close(cost.total, 2286.03 - 77.7) && !before.total, [before.total, cost.total]);
check('and gives no days off for a car it has only papers for', cost.by_car.every((r) => r.days_off === null), cost.by_car);
const inc = await q(`SELECT sum(l.parts+l.labour+l.vat)::float AS s FROM garage_line l JOIN garage_invoice i ON i.id = l.invoice_id WHERE l.voided_at IS NULL AND i.invoice_date BETWEEN '2026-04-01' AND '2026-04-30'`);
check('an invoice keeps its own date, so its month is its own', close(inc[0].s, 520 + 333.33 + 1000), inc);
const st = JSON.stringify(await get('/api/finance/income-statement?from=2026-04-01&to=2026-04-30'));
check('the Income Statement of April carries them as costs of the cars', st.includes('1853.33'), st.slice(0, 1500));
const again = await load(wb, { ...ok, dry_run: false });
check('loaded once: the second time names the first', again.status === 409 && /already loaded: "made-up\.xlsx", by Ahsan/.test(again.body.detail), again.body);
check('the database holds that too', await q(`INSERT INTO garage_import (kind, file_name, file_sha256, column_map, documents, kept, total, stated_count, stated_total, left_out, loaded_by) VALUES ('invoices','b','x','{}',1,1,1,1,1,'[]','ahsan')`).then(() => false, (e) => e.code === '23505'));
check('and refuses a load whose total is not the stated one', await q(`INSERT INTO garage_import (kind, file_name, file_sha256, column_map, documents, kept, total, stated_count, stated_total, left_out, loaded_by) VALUES ('log','b','x','{}',1,1,1,1,2,'[]','ahsan')`).then(() => false, (e) => e.code === '23514'));

console.log('6. nothing of the past reaches today');
const gar = (await get('/api/garage/garages')).rows.find((g) => g.name === 'Made Up Garage');
check('a garage\u2019s usual stay is not read off old papers', gar.visits === 1 && gar.median_days === null && gar.came_back === null, gar);
await post('/api/garage/visit', { plate: 'T10001', kind: 'maintenance', work_type: 'alignment', garage_id: 900, in_at: '2026-05-20T09:00', back_at: '2026-05-21T09:00' });
check('the same work after an old record is no repeat', (await get('/api/garage/repeats?days=90')).rows.length === 0);
const edit = await post('/api/garage/visit/update', { id: visits[0].id, state: 'waiting' });
check('an old record cannot be opened again', edit.status === 409 && /old record/.test(edit.body.detail), edit.body);
const closed = (await get('/api/garage/visits?state=closed')).rows;
check('the visits recorded here are listed without the old ones', closed.length === 1 && !closed[0].history, closed.length);
check('nobody can choose "work not named" for a visit of today', (await post('/api/garage/visit', { plate: 'T10002', kind: 'maintenance', work_type: 'not_named', in_at: '2026-05-20T09:00' })).status === 400);

console.log('7. the log, joined to its invoices');
const lb = { kind: 'log', name: 'log.csv', map: { order: 'dmy' }, same: [4], stated_count: 6, stated_total: 1235, undated_day: '2025-10-31' };
const early = await load(logCsv, { ...lb, dry_run: false, stated_total: 1234 });
check('the log\u2019s total must be the stated one too', early.status === 400 && /1,235\.00/.test(early.body.detail), early.body);
const ls = await load(logCsv, { ...lb, dry_run: false }); const c2 = await counts();
check('the job on an invoice is written on its visit, the others are their own', ls.status === 200 && ls.body.made.joined === 1 && ls.body.made.visits === 5, ls.body);
check('no cost changed', close(c2.cost, c1.cost), [c1.cost, c2.cost]);
const hist = (await get('/api/garage/visits?state=history')).rows; const joined = hist.find((v) => /R0001/.test(v.history.ref));
check('the invoice\u2019s visit says what the log says of it', joined.history.log_ref === 'log row 2' && joined.history.log_amount === 105, joined.history);
const own = hist.find((v) => v.history.ref === 'log row 3');
check('a job of its own keeps its days and what was approved', own.days === 2 && own.history.log_amount === 650 && own.cost === null, own);
check('a job with no amount has none', hist.find((v) => v.history.ref === 'log row 8').history.log_amount === null);
const H = await get('/api/garage/history');
check('the page is told both loads, who and what', H.loads.length === 2 && H.standing.log && H.standing.invoices === inId && H.loads.find((l) => l.kind === 'log').joined === 1 && !('refs' in H.loads[0].left_out[0]), H.loads);

console.log('8. taken back, whole');
check('the invoices wait for the log to go first', /log first/.test((await post('/api/garage/history/undo', { id: inId, why: 'made up', dry_run: false })).body.detail || ''));
const u1 = await post('/api/garage/history/undo', { id: H.standing.log, why: 'Wrong tab', dry_run: false }); const c3 = await counts();
check('undoing the log takes its visits and leaves the invoices', u1.status === 200 && u1.body.visits === 5 && c3.visits === c1.visits + 1 && close(c3.cost, c1.cost), [u1.body, c3]);
check('and wipes what it had written on them', (await get('/api/garage/visits?state=history')).rows.every((v) => v.history.log_ref === null && v.history.log_amount === null));
const hand = await post('/api/garage/line', { visit_id: joined.id, work_type: 'brakes', description: 'By hand', parts: 10, labour: 0, vat: 0 });
const held = await post('/api/garage/history/undo', { id: inId, why: 'Wrong file', dry_run: false });
check('work added by hand is not lost with the load', held.status === 409 && /added by hand/.test(held.body.detail) && held.body.visit_id === joined.id, held.body);
await post('/api/garage/line/void', { id: hand.body.id, reason: 'Made up' });
await q(`INSERT INTO period_lock_event (month, action, by_whom) VALUES ('2026-03-01','closed','haseeb')`);
check('a month closed since stops the undo', /March 2026 is closed/.test((await post('/api/garage/history/undo', { id: inId, why: 'Wrong file', dry_run: false })).body.detail || ''));
await q(`INSERT INTO period_lock_event (month, action, by_whom, why) VALUES ('2026-03-01','reopened','haseeb','Made up')`);
const u0 = await post('/api/garage/history/undo', { id: inId, why: 'Wrong file' });
check('a check of the undo keeps the load', u0.body.dry_run === true && close((await counts()).cost, c1.cost));
const u2 = await post('/api/garage/history/undo', { id: inId, why: 'Wrong file', dry_run: false }); const c4 = await counts();
check('undone, not one invoice or fils of it is left', u2.status === 200 && c4.invoices === 0 && close(c4.cost, 0), [u2.body, c4]);
check('the garages it added are off the list, the one that was there stays', (await q(`SELECT name FROM garage WHERE retired_at IS NULL ORDER BY 1`)).map((g) => g.name).join() === 'Made Up Garage');
check('its visits stay, cancelled, with the reason', (await q(`SELECT count(*)::int AS n FROM garage_visit WHERE import_id = $1 AND void_reason LIKE '%Wrong file'`, [inId]))[0].n === 6);
check('and the same file can then be loaded again', (await load(wb, { ...ok, dry_run: false })).status === 200 && close((await counts()).cost, 2286.03));

await m.close?.(); console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
