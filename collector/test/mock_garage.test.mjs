/* THE MADE-UP GARAGE (mock_garage.mjs) answers every garage route the pages
   call, in the shapes the pages read, and refuses what the server refuses.
   A mock that accepts anything would let a form pass here and fail beside a
   real car. Its totals must also add up, because the pages print them. */
import assert from 'node:assert/strict';
import express from 'express';
import { mountGarageMocks } from '../mock_garage.mjs';

const app = express(); mountGarageMocks(app);
const srv = app.listen(0); await new Promise((r) => srv.once('listening', r));
const base = `http://127.0.0.1:${srv.address().port}`;
const get = async (p) => { const r = await fetch(base + p); return { status: r.status, body: await r.json() }; };
const post = async (p, b) => { const r = await fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) }); return { status: r.status, body: await r.json() }; };
const by = 'hossam';

/* The house tally: run-all.mjs reads "N passed, M failed", which node:test
   never prints, so a green file was counted as failing. */
const cases = []; const test = (name, fn) => cases.push([name, fn]);

test('off the road adds up', async () => {
  const { body: d } = await get('/api/garage/off-road'); const t = d.totals; const n = (w) => d.rows.filter((r) => r.why === w).length;
  assert.equal(t.cars, t.working + t.off_road); assert.equal(d.rows.length, t.off_road);
  assert.equal(n('garage'), t.in_garage); assert.equal(n('out_of_service'), t.out_of_service); assert.equal(n('no_reason'), t.no_reason);
  assert.equal(d.rows.filter((r) => r.visit?.days_late > 0).length, t.late);
  assert.ok(d.suggestions.length > 0); assert.ok(d.suggestions.every((s) => s.key && s.title && s.action?.do));
});

test('every read answers', async () => {
  for (const p of ['/api/garage/visits?state=open', '/api/garage/visit?id=101', '/api/garage/garages', '/api/garage/people', '/api/garage/repeats?days=90', '/api/garage/costs', '/api/garage/car?plate=X10002']) assert.equal((await get(p)).status, 200, p);
  assert.equal((await get('/api/garage/visit?id=99999')).status, 404);
});

test('a visit from opening to the bill', async () => {
  const plate = 'X10050';
  assert.equal((await post('/api/garage/visit', { plate, kind: 'maintenance', work_type: 'brakes', in_at: new Date().toISOString() })).status, 400, 'nobody named');
  const o = await post('/api/garage/visit', { plate, kind: 'maintenance', work_type: 'brakes', in_at: new Date().toISOString(), by }); assert.equal(o.status, 200); const id = o.body.id;
  const again = await post('/api/garage/visit', { plate, kind: 'maintenance', work_type: 'tyres', in_at: new Date().toISOString(), by }); assert.equal(again.status, 409); assert.match(again.body.detail, /already has an open visit/);
  assert.equal((await post('/api/garage/invoice', { visit_id: id, number: 'T-1', by })).status, 400, 'an invoice needs a garage');
  await post('/api/garage/visit/update', { id, garage_id: 1, state: 'repair', by });
  const inv = await post('/api/garage/invoice', { visit_id: id, number: 'T-1', total_incl: 105, by }); assert.equal(inv.status, 200);
  assert.equal((await post('/api/garage/invoice', { visit_id: id, number: 't-1', by })).status, 409, 'the same number at the same garage');
  const l = await post('/api/garage/line', { visit_id: id, work_type: 'brakes', description: 'Pads', quantity: 1, parts: 80, labour: 20, vat: 5, invoice_id: inv.body.id, by });
  let v = (await get(`/api/garage/visit?id=${id}`)).body;
  assert.equal(v.visit.cost.total, 105); assert.equal(v.invoices[0].lines_total, 105);
  assert.equal((await post('/api/garage/line/void', { id: l.body.id, by })).status, 400, 'a reason, always');
  await post('/api/garage/line/void', { id: l.body.id, reason: 'Typed twice', by });
  v = (await get(`/api/garage/visit?id=${id}`)).body; assert.equal(v.lines[0].voided.reason, 'Typed twice'); assert.equal(v.invoices[0].lines_total, null, 'no line left is not zero');
  await post('/api/garage/visit/update', { id, state: 'back', back_at: new Date().toISOString(), by });
  assert.ok(!(await get('/api/garage/off-road')).body.rows.some((r) => r.plate === plate));
});

test('an accident needs an answer about fault', async () => {
  const b = { plate: 'X10051', kind: 'accident', work_type: 'body', in_at: new Date().toISOString(), by };
  assert.equal((await post('/api/garage/visit', b)).status, 400); assert.equal((await post('/api/garage/visit', { ...b, fault: 'undecided' })).status, 200);
});

test('a dismissed suggestion is not asked again, and a reason ends "no reason"', async () => {
  const first = (await get('/api/garage/off-road')).body; const s = first.suggestions.at(-1);
  await post('/api/garage/suggestion', { key: s.key, plate: s.plate, answer: 'dismissed', by });
  const bare = first.rows.find((r) => r.why === 'no_reason');
  await post('/api/garage/out', { plate: bare.plate, reason: 'papers', from_day: bare.since, by });
  const now = (await get('/api/garage/off-road')).body;
  assert.ok(!now.suggestions.some((x) => x.key === s.key)); assert.equal(now.totals.no_reason, first.totals.no_reason - 1);
  assert.equal(now.rows.find((r) => r.plate === bare.plate).out.reason, 'papers');
});

let pass = 0; let fail = 0;
for (const [name, fn] of cases) {
  try { await fn(); pass++; console.log(`  ✓ ${name}`); } catch (e) { fail++; console.log(`  ✗ ${name}\n${e.stack || e}`); }
}
srv.close();
console.log(`\n${pass} passed, ${fail} failed`);
process.exitCode = fail ? 1 : 0;
