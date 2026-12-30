/* WHO APPROVES, WHAT A SCREEN SHOWS, WHAT A MADE ROLE KEEPS (ULM audit, 2026-12-28).
   ──────────────────────────────────────────────────────────────────────────────
   Through the real gate and the real routes, sign-in required. Made-up people.

   1  A cost typed as a first name before sign-in was approved by the same person
      signed in: two texts that differ, one person. An Owner answers those.
   2  A wall screen's link, which lives a year, opened every hotel's invoices and
      the profit of each car. A screen reads totals.
   3  A role made from Finance with exactly its rights was refused at Contracts.
   4  Rights a role held that did nothing, and rights nobody but the Owner held.
   5  Paying people, and the file with whole account numbers, never asked "is it you".
   6  Every address behind a pay gate must answer fresh, never from a kept copy. */
import { readFileSync, readdirSync } from 'node:fs';
import { harness } from './access_harness.mjs';
import { notSecond, noteOwner } from '../api/access/actor.js';
import { NEVER } from '../api/cache.js';
import { ROLE, ROLES, CLASS_CODES, CAPS } from '../api/public/access_model.js';

let pass = 0; let fail = 0;
const check = (n, ok, x = '') => { if (ok) { pass += 1; console.log(`  \u2713 ${n}`); } else { fail += 1; console.log(`  \u2717 ${n} ${typeof x === 'string' ? x : JSON.stringify(x)}`.slice(0, 500)); } };
process.env.PAY_BY_DRIVER = 'practice';
const H = await harness(); const { q, svc, db, person, visitor } = H;
const own = await person('owner', 'OWN'); const mgt = await person('manager', 'MGT'); const fin = await person('finance', 'FIN');
const day = new Date(Date.now() + 4 * 3600e3).toISOString().slice(0, 10);
const cost = async (by) => (await q(`WITH e AS (INSERT INTO cost_entry (category, belongs_to, fleet_id, bill_date, service_from, service_to, book_from, book_to, net, vat, gross, description, no_proof_why, needs_second, second_why, entered_by)
  VALUES ('office_rent','fleet','ecosine',$2::date,$2::date,$2::date,$2::date,$2::date,7777,0,7777,'a made-up bill','test',true,'It is above the limit.',$1) RETURNING id)
  INSERT INTO cost_share (entry_id, fleet_id, bearer, amount) SELECT id, 'ecosine', 'company', 7777 FROM e RETURNING entry_id::int AS id`, [by, day]))[0].id;

console.log('\n1 \u00b7 the second person, across the day sign-in starts');
{
  const typed = await cost('haseeb');
  let r = await mgt.post('/api/costs/approve', { id: typed, answer: 'approve', dry_run: false });
  check('what was entered under a typed name is not approved by somebody it may have been', r.status === 400 && /typed name \u201chaseeb\u201d/.test(r.json?.detail) && /An Owner answers it/.test(r.json?.detail), r.text);
  check('\u2026and nothing was written', (await q('SELECT approved_by FROM cost_entry WHERE id = $1', [typed]))[0].approved_by == null);
  r = await own.post('/api/costs/approve', { id: typed, answer: 'approve', dry_run: false });
  check('an Owner approves it', r.status === 200 && (await q('SELECT approved_by FROM cost_entry WHERE id = $1', [typed]))[0].approved_by === own.email, r.text);
  const theirs = await cost(fin.email);
  r = await fin.post('/api/costs/approve', { id: theirs, answer: 'approve', dry_run: false });
  check('nobody approves their own', r.status === 400 && /you entered it yourself/.test(r.json?.detail), r.text);
  r = await mgt.post('/api/costs/approve', { id: theirs, answer: 'approve', dry_run: false });
  check('another signed-in person does', r.status === 200, r.text);
  r = await mgt.post('/api/costs/approve', { id: await cost('haseeb'), answer: 'refuse', why: 'not ours', dry_run: false });
  check('anybody who may answer can still turn a typed one down', r.status === 200, r.text);
  check('entered under an account, approved under a typed name: sign in first (review, 2026-12-28)', /Sign in to approve/.test(notSecond('haseeb', 'sara@example.test', 'own') || '') && /Sign in to approve/.test(notSecond('ahsan', 'Test Person (account 7)', 'own') || ''));
  check('before sign-in two typed names are two people, as they were', notSecond('ahsan', 'haseeb', 'own') === null && notSecond('Haseeb', 'haseeb', 'own') === 'own');
  check('somebody who signs in with a mobile is an account too', /typed name/.test(notSecond('Test Person (account 7)', 'haseeb', 'own') || '') && notSecond('a@example.test', 'account 7', 'own') === null);
  noteOwner('was@example.test', true); noteOwner('was@example.test', false);
  check('\u2026and an Owner who is one no longer does not count as one', /An Owner/.test(notSecond('was@example.test', 'haseeb', 'own') || ''));
  /* Every place that approves uses the one check: a comparison of two names beside an approval is the old rule. */
  const old = readdirSync(new URL('../api/', import.meta.url)).filter((f) => f.endsWith('.js')).flatMap((f) => readFileSync(new URL(`../api/${f}`, import.meta.url), 'utf8').split('\n')
    .filter((l) => /(if \((same\(by, |by === )[\w.]*(entered_by|set_by|asked_by|by_whom)\)?\)|toLowerCase\(\) === by\.toLowerCase\(\)\)) (no|clash)\(/.test(l)).map((l) => `${f}: ${l.trim().slice(0, 90)}`));
  check('no approval compares two names by itself', !old.length, old.join(' | '));
}

console.log('\n2 \u00b7 a wall screen shows totals');
{
  const wall = await svc.createDevice(db, { name: 'Office wall', by: own.id });
  const tool = await svc.createDevice(db, { name: 'Checker', by: own.id, kind: 'tool', expiresAt: new Date(Date.now() + 864e5) });
  const as = (d) => (p) => visitor(p, { headers: { authorization: `Bearer fmd_${d.token}` } }); const w = as(wall); const t = as(tool);
  for (const p of ['/api/hotel-invoices', '/api/cars/profit', '/api/hotel-invoices/one?id=1']) {
    const r = await w(p); check(`${p} is closed to it, with the reason`, r.status === 403 && /totals only/.test(r.json?.reason || ''), `${r.status} ${r.text.slice(0, 120)}`);
  }
  for (const p of ['/api/target', '/api/target/month', `/api/kpis?from=${day}&to=${day}`]) { const r = await w(p); check(`${p.split('?')[0]} is open to it`, r.status === 200, `${r.status} ${r.text.slice(0, 120)}`); }
  check('a checking tool is not a screen', (await t('/api/hotel-invoices')).status === 200, (await t('/api/hotel-invoices')).text.slice(0, 200));
}

console.log('\n3 \u00b7 a role the company made from one of ours');
{
  await svc.createRole(db, { code: 'C_FIN_HELP', name: 'Finance assistant', basedOn: 'FIN', levels: { ...ROLE.FIN.levels }, caps: ['cost.record'], by: own.id });
  await svc.createRole(db, { code: 'C_FIN_LESS', name: 'Finance, no pay', basedOn: 'FIN', levels: { ...ROLE.FIN.levels, SAL: '' }, caps: [], by: own.id });
  await svc.createRole(db, { code: 'C_ALONE', name: 'Not from any', levels: { ...ROLE.FIN.levels }, caps: [], by: own.id });
  const a = await person('assist', 'C_FIN_HELP'); const b = await person('less', 'C_FIN_LESS'); const c = await person('alone', 'C_ALONE');
  const at = async (p) => (await p.get('/api/pay/contracts')).status;
  check('it keeps the door opened for Finance', await at(fin) === 200 && await at(a) === 200, `${await at(fin)} ${await at(a)}`);
  check('\u2026only while it holds what the door is about', await at(b) === 403, String(await at(b)));
  check('\u2026and a role made from nothing gets no door', await at(c) === 403, String(await at(c)));
  check('the page is told, so that the menu says the same', (await a.get('/api/auth/me')).json.bases?.C_FIN_HELP === 'FIN');
  const looks = async (role) => { await q('UPDATE access_session SET view_as = $2 WHERE user_id = $1', [own.id, role]); svc.bumpAccess(); return (await own.get('/api/pay/contracts')).status; };
  const seen = [await looks('C_FIN_HELP'), await looks('C_ALONE'), await looks(null)];
  check('an Owner looking as each of them sees what they see', seen.join() === '200,403,200', seen.join());
}

console.log('\n4 \u00b7 rights that do something');
{
  const ops = await person('ops', 'OPS'); const acc = await person('acc', 'ACC'); const saf = await person('safety', 'SAF'); const tec = await person('tech', 'TEC');
  let r = await ops.post('/api/settings/trigger', { mode: 'incremental', platforms: ['uber'] });
  check('Operations may ask for a collection now', r.status !== 403, `${r.status} ${r.text.slice(0, 160)}`);
  r = await ops.post('/api/settings/trigger', { mode: 'backfill', platforms: ['uber'] });
  check('\u2026and not for a backfill', r.status === 403 && r.json?.error === 'not_allowed', r.text.slice(0, 160));
  check('no settings come back with it', !/token|secret|password/i.test(r.text));
  r = await ops.post('/api/driver-category/tier-override', {}); check('Operations may override a tier', r.status === 400, `${r.status} ${r.text.slice(0, 160)}`);
  check('\u2026the Access admin, who sees no driver, no longer seems to', !ROLE.ACC.caps.includes('tiers.configure') && (await acc.post('/api/driver-category/tier-override', {})).status === 403);
  for (const c of ['driver.charge', 'period.close', 'identity.merge']) check(`Management can be the second person for ${c}`, ROLE.MGT.caps.includes(c));
  r = await saf.post('/api/accidents/record', { dry_run: true }); check('Safety records an accident', r.status === 400, `${r.status} ${r.text.slice(0, 160)}`);
  r = await saf.post('/api/accidents/void', {}); check('\u2026and does not take one out', r.status === 403, String(r.status));
  check('the technician still records one', (await tec.post('/api/accidents/record', { dry_run: true })).status === 400);
  r = await fin.get('/api/unbooked/case?id=1'); check('Finance opens the case whose money it records', r.status !== 403, `${r.status} ${r.text.slice(0, 160)}`);
  const clk = await person('desk', 'CLK'); r = await clk.get(`/api/export/money.xlsx?from=${day}&to=${day}`);
  check('the money file tells the Cash desk that bookings are left out of it', r.status === 200);
}

console.log('\n5 \u00b7 "is it you" before money leaves');
{
  await q("UPDATE access_session SET stepup_at = now() - interval '1 hour' WHERE user_id = $1", [fin.id]); svc.bumpAccess();
  for (const [m, p, b] of [['post', '/api/pay/run/approve', { id: 1 }], ['post', '/api/pay/contract/answer', { id: 1 }], ['post', '/api/costs/payment/approve', { id: 1 }], ['get', '/api/pay/bank-file/text?id=1'], ['post', '/api/unbooked/money', { amount: 900000, dry_run: false }]]) {
    const r = await fin[m](p, b); check(`${p.split('?')[0]} asks`, r.status === 403 && r.json?.error === 'stepup', `${r.status} ${r.text.slice(0, 160)}`);
  }
  const r = await fin.post('/api/unbooked/money', { amount: 10, dry_run: false }); check('a small amount does not', r.json?.error !== 'stepup', r.text.slice(0, 160));
  /* Cash Operations took, several accepted at once: the total is what is asked about (OPS, 2026-12-30). REVERSION: the address off the list in api/access/middleware.js. */
  const many = await fin.post('/api/cash/taken/answer', { answer: 'accept', ids: [1, 2], total: 900000, dry_run: false }); check('a large total of cash Operations took asks', many.status === 403 && many.json?.error === 'stepup', `${many.status} ${many.text.slice(0, 160)}`);
  const few = await fin.post('/api/cash/taken/answer', { answer: 'accept', ids: [1, 2], total: 10, dry_run: false }); check('…and a small one does not', few.json?.error !== 'stepup', few.text.slice(0, 160));
}

console.log('\n6 \u00b7 pay is never answered from a kept copy');
{
  /* A workbook is sent as a file, and api/cache.js keeps only what goes out through res.json. */
  const dir = new URL('../api/', import.meta.url); const kept = [];
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.js') && !/^pay_(gate|form)\.js$/.test(x))) {
    const s = readFileSync(new URL(f, dir), 'utf8'); if (!/\b(payGate|bankGate)\b/.test(s)) continue;
    for (const [, p] of s.matchAll(/app\.get\('(\/api\/[^']+)'/g)) if (!p.startsWith('/api/export/') && !NEVER.some((n) => p === n || p.startsWith(n))) kept.push(`${f} ${p}`);
  }
  check('every address of a file that asks a pay gate is on that list', !kept.length, kept.join(' | '));
}

console.log('\n7 \u00b7 the design says what the model says');
{
  const doc = readFileSync(new URL('../docs/ULM-DESIGN.md', import.meta.url), 'utf8');
  const off = ROLES.filter((r) => !doc.includes(`| ${r.name} | ${CLASS_CODES.map((c) => r.levels[c] || '\u2014').join(' | ')} |`)).map((r) => r.name);
  check('the table of roles', doc.includes(`| role | ${CLASS_CODES.join(' | ')} |`) && !off.length, off.join(', '));
  const no = CAPS.filter((c) => !doc.includes(`| ${c.code} | ${c.name} | ${ROLES.filter((r) => (r.caps || []).includes(c.code)).map((r) => r.name).join(', ')} |`)).map((c) => c.code);
  check('and who may do what', !no.length, no.join(', '));
}

H.server.close(); console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
