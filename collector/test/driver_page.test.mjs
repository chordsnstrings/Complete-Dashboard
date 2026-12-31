/* WHAT A DRIVER READS IS WHAT THE OFFICE READS, and it is only his own.
   ─────────────────────────────────────────────────────────────────────────
   docs/MASTER-PLAN.md Stage 6; api/me_routes.js, api/driver_page_routes.js. The
   practice fleet (mock_pay.mjs): 26 made-up drivers on every pay plan, with the
   real routes, estimates, tolls and pay run. Each of them signs in, one after
   the other, and every figure on his page is held against the staff page's
   answer for the same man, to the fils.

   REVERSIONS (each run 2026-12-25, failed as named, then put back):
     me_routes.js, ?person_id= taken before the session → another man's pay
     me_routes.js, the driver taken out of a line's reference → another man's line
     me_routes.js, the pay run's own lines left in a payslip → tolls taken twice
     me_routes.js, a fine's reason always shown → another driver's name
     driver_page_routes.js, an answer that names another driver let through
     me_routes.js, `in_english` always empty → a changed word nobody has read
     driver_page_routes.js, the end of the unlisted drivers' sessions out → a
       driver who is no longer allowed stays in (2026-12-26)
   NOT proved here: with a list running to the month's end instead of the day the
   pay stops nothing fails, because these made-up trips stop on that day too. */
import express from 'express';
import { fromPeople } from './driver_page_people.mjs';
import { buildPractice } from '../mock_pay.mjs';
import { phoneOf, CODE } from '../mock_me.mjs';
import { rosterView } from '../api/hr_roster.js';
import { WORDS } from '../api/public/driver_words.js';
import { driverAccountRoutes } from '../api/driver_account_routes.js';
import * as facts from '../src/pay/facts.js';
import { driverPageRoutes } from '../api/driver_page_routes.js';
import { pgliteTx } from '../api/tx.js';

process.env.PAY_BY_DRIVER = 'practice';
let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? (pass++, console.log(`  ✓ ${n}`)) : (fail++, console.log(`  ✗ ${n} ${(typeof x === 'string' ? x : JSON.stringify(x))?.slice(0, 700)}`)); };
const fils = (v) => (v == null ? null : Math.round(Number(v) * 100));
const B = await buildPractice(fromPeople(26)); const { app, q, P, today, THIS, M, door } = B;
driverAccountRoutes(app, { q, wrap: (fn) => (req, res) => Promise.resolve(fn(req, res)).catch((e) => res.status(500).json({ error: String(e) })), F: facts.F, W: facts.W });
/* Things he must never be shown, put where the routes could pick them up. */
/* The ten newest trips and charges of each driver, not every row: one UPDATE over
   all of them runs PGlite out of memory. */
for (const p of P) await q(`UPDATE trip SET pickup_addr = 'Secretplace Street', dropoff_addr = 'Secretplace Tower' WHERE ctid IN (SELECT ctid FROM trip WHERE driver_ext_id = $1 ORDER BY requested_at DESC LIMIT 10)`, [p.ext]);
await q(`UPDATE charging_session SET property_name = 'Secretplace Mall' WHERE ctid IN (SELECT ctid FROM charging_session ORDER BY started_at DESC LIMIT 200)`);
const told = []; // what the audit log is told (api/access/middleware.js publicNote)
const srv = app.listen(0); srv.on('request', (_q, res) => res.on('finish', () => { if (res.locals?.audit && res.statusCode < 400) told.push(res.locals.audit); })); const base = `http://127.0.0.1:${srv.address().port}`;
const call = async (method, path, body, cookie = '') => { const r = await fetch(base + path, { method, headers: { ...(body ? { 'content-type': 'application/json', 'x-fm-driver': '1' } : {}), ...(cookie ? { cookie } : {}) }, body: body ? JSON.stringify(body) : undefined }); const text = await r.text(); let j = null; try { j = JSON.parse(text); } catch { /* not json */ } return { status: r.status, body: j, text, cookie: r.headers.getSetCookie()[0]?.split(';')[0] }; };
const staff = async (path) => (await call('GET', path)).body;
const save = (path, body, by = 'ahsan') => call('POST', path, { by, dry_run: false, ...body });
await q(`INSERT INTO driver_page_setting (open, audience, answers_by, answer_days, why, set_by) VALUES (true, 'everyone', 'ahsan', 3, 'a test', 'owner')`);
const signIn = async (p) => { await q('DELETE FROM driver_code'); await call('POST', '/api/me/code', { number: phoneOf(p.i) }); await door.settled(); return (await call('POST', '/api/me/sign-in', { number: phoneOf(p.i), code: CODE })).cookie; };

/* A finished month paid through the real pay run, a fine decided against a
   driver, a corrected line on an account. */
const co = P.filter((p) => p.plan === 'company');
const fine = (await staff('/api/fines')).rows.find((r) => r.state === 'open');
await save('/api/fines/decide', { id: fine.id, decision: 'driver', why: 'He was driving' }, 'haseeb');
const run = await save('/api/pay/run/prepare', { month: M }); const people = async () => (await staff(`/api/pay/run?month=${M}`)).runs[0].people;
for (const s of (await people()).filter((r) => r.state === 'stopped')) await save('/api/pay/run/decide', { id: s.id, leave_out: true, why: 'Later' });
const ok = await save('/api/pay/run/approve', { id: run.body.id }, 'haseeb');
const paid = await save('/api/pay/run/paid', { run_id: run.body.id, all: true, paid_on: today, ref: 'B1' });
/* On the 1st the platforms have not filed the last days of the month before, so most drivers wait; nobody has a base yet either. */
const FIRST = today.endsWith('-01');
check('the made-up month was paid through the real run', ok.status === 200 && ok.body.drivers > (FIRST ? 2 : 5) && paid.status === 200, [ok.body, paid.body]);
await q(`WITH a AS (INSERT INTO driver_ledger (person_id, person_name, resolved_from, effective_on, type_code, direction, book, amount, note, settles_via, entered_by) VALUES ($1, 'x', 'practice', $2::date, 'cash_advance', 1, 'advance', 900, 'Given to First5 Last5 by mistake', 'cash', 'ahsan') RETURNING id)
   INSERT INTO driver_ledger (person_id, person_name, resolved_from, effective_on, type_code, direction, book, amount, note, settles_via, entered_by, reverses_id) SELECT $1, 'x', 'practice', $2::date, 'correction_advance_down', -1, 'advance', -900, 'wrong man', 'none', 'haseeb', id FROM a`, [co[0].id, THIS]);
const { payPass } = await import('../src/pay/estimate.js'); const { makeNetSplit } = await import('../api/net_split.js');
await payPass({ q, netSplit: makeNetSplit({ q, F: facts.F, W: facts.W }), today }); // the estimate after the run and the fine

console.log('\n1. every driver in turn, against the staff page');
const roster = await rosterView(q); const fines = (await staff('/api/fines')).rows; const runRows = await people(); const book = (await staff('/api/ledger/advance-book')).rows;
const off = { pay: [], trips: [], charging: [], tolls: [], account: [], fines: [], slips: [], papers: [] }; const seen = new Map(); const texts = new Map(); let figures = 0; let signedIn = 0;
for (const p of P) {
  const me = await signIn(p); if (!me) continue; signedIn += 1; const my = async (path) => { const r = await call('GET', `/api/me/${path}`, null, me); texts.set(p.id, `${texts.get(p.id) || ''}${r.text}`); return r.body; };
  for (const month of [THIS, M]) {
    const [a, b] = [await my(`pay?month=${month}`), await staff(`/api/pay/driver?person=${p.id}&month=${month}`)]; const r = b.result;
    if (!r) { if (a.absent == null) off.pay.push([p.i, month, 'absent']); continue; }
    const same = (what, x, y) => { figures += 1; if (fils(x) !== fils(y)) off.pay.push([p.i, month, what, x, y]); };
    for (const k of ['pay', 'share', 'salary', 'tips', 'base', 'pct', 'transfer']) same(k, a[k], r[k]);
    for (const k of ['more', 'worth', 'pct', 'trips']) same(`next ${k}`, a.next?.[k], r.next?.[k]);
    for (const k of ['low', 'usual', 'high']) same(`range ${k}`, a.range?.[k].pay, r.range?.[k].pay);
    for (const k of ['usual_charge', 'drop', 'pct_after']) same(`late ${k}`, a.safety?.[k], r.safety?.[k]);
    if (a.lines.length !== r.lines.length || a.worked_at !== b.worked_at || a.waits.length !== new Set(r.waits.map((w) => w.code)).size) off.pay.push([p.i, month, 'lines']);
    a.lines.forEach((l, i) => { same(`line ${l.key}`, l.amount, r.lines[i].state === 'missing' ? null : r.lines[i].amount); if (l.key !== r.lines[i].key || l.state !== r.lines[i].state) off.pay.push([p.i, month, l.key]); });
    const trips = await my(`trips?month=${month}`); figures += 1; if (trips.lines.length !== r.trips) off.trips.push([p.i, month, trips.lines.length, r.trips]);
    const ch = await my(`charging?month=${month}`); figures += 1; if (Math.abs(ch.kwh - (r.kwh || 0)) > 0.0005 && r.kwh != null) off.charging.push([p.i, month, ch.kwh, r.kwh]);
    const kept = r.lines.find((l) => l.key === 'charging'); if (kept && a.per_kwh && fils(ch.kwh * a.per_kwh) !== -fils(kept.amount)) off.charging.push([p.i, month, 'amount', ch.kwh, kept.amount]);
    const to = await my(`tolls?month=${month}`); if (r.tolls?.known) { figures += 1; if (fils(to.total) !== fils(r.tolls.cost) || fils(a.tolls.refund) !== fils(r.tolls.refund) || fils(a.tolls.charged) !== fils(r.tolls.charged)) off.tolls.push([p.i, month, to.total, r.tolls.cost]); }
  }
  const ac = await my('account'); const bk = book.find((x) => x.person_id === p.id); figures += 1; if (fils(ac.advance_left + ac.deductions_left) !== fils(bk?.net_owed || 0)) off.account.push([p.i, ac.advance_left, ac.deductions_left, bk?.net_owed]);
  const fi = await my('fines'); const hisFines = fines.filter((f) => f.person_id === p.id && f.state === 'driver pays'); figures += 1; if (fils(fi.total) !== fils(hisFines.reduce((x, f) => x + f.amount, 0)) || fi.lines.length !== hisFines.length) off.fines.push([p.i, fi.total]);
  const sl = (await my('payslips')).lines.filter((l) => !l.typed); const row = runRows.find((x) => x.person_id === p.id && ['approved', 'paid'].includes(x.state));
  if (sl.length !== (row ? 1 : 0)) off.slips.push([p.i, sl.length, row?.state]); else if (row) for (const [k, k2] of [['base', 'base'], ['pct', 'pct'], ['share', 'share'], ['salary', 'salary'], ['tips', 'tips'], ['pay', 'pay'], ['tolls', 'tolls'], ['advance', 'advance'], ['transfer', 'transfer'], ['paid', 'paid_amount']]) { figures += 1; if (fils(sl[0][k]) !== fils(row[k2])) off.slips.push([p.i, k, sl[0][k], row[k2]]); }
  if (row) { figures += 1; if (fils(sl[0].took.reduce((x, t) => x + t.amount, 0)) !== fils(row.deductions)) off.slips.push([p.i, 'took', sl[0].took, row.deductions]); }
  const pa = await my('papers'); const hr = roster.people.find((x) => x.person_id === p.id && x.on_list); if (!hr !== (pa.absent === 'not_on_list')) off.papers.push([p.i, pa.absent]); if (hr) for (const l of pa.lines) { figures += 1; if (l.expires !== hr.documents[l.key].expires || l.days_left !== hr.documents[l.key].days_left) off.papers.push([p.i, l.key]); }
  await my('questions'); await my('start'); seen.set(p.id, { me, refs: new Set((texts.get(p.id).match(/"ref":"\w+"/g) || [])) });
}
check(`${signedIn} of 26 signed in: all but the two on one number and the one with none`, signedIn === 23, signedIn);
check('his pay, its lines, the next step, the range and what a late charge can change', !off.pay.length, off.pay);
check('as many trips as his pay counts', !off.trips.length, off.trips);
check('his charging, in kWh and in AED', !off.charging.length, off.charging);
check('his crossings add up to his toll cost', !off.tolls.length, off.tolls);
check('what he owes on advances and deductions', !off.account.length, off.account);
check('the fines decided against him', !off.fines.length && fines.some((f) => f.state === 'driver pays'), off.fines);
check('his payslip, and what reached him', !off.slips.length && runRows.some((r) => r.state === 'paid'), off.slips);
check('his papers', !off.papers.length, off.papers);
check(`and there was something to compare: ${figures} figures`, figures > (FIRST ? 1300 : 1500), figures);

console.log('\n2. only his own');
{
  const leak = []; for (const p of P) for (const o of P) if (o.id !== p.id && texts.get(p.id)?.includes(o.name)) leak.push([p.name, o.name]);
  check('nobody\u2019s page has another driver\u2019s name in it', !leak.length, leak.slice(0, 5));
  const all = [...texts.values()].join(' ');
  check('no place, no gate, no account number, no phone', !/Secretplace|"gate"|pickup|property|person_id|ext_id|971\d{9}|0500000/.test(all) && !P.some((p) => all.includes(p.ext)), all.match(/.{40}(Secretplace|"gate"|pickup|property|person_id|ext_id|971\d{9}|0500000).{40}/)?.[0]);
  check('none of the office\u2019s sentences about him', !/\b(He|His|he|his)\b/.test(all.replace(/"(note|answer)":"[^"]*"/g, '')), all.match(/.{60}\b(He|His|he|his)\b.{60}/)?.[0]);
  const refs = [...seen.values()].map((s) => s.refs); let shared = 0; for (let i = 0; i < refs.length; i += 1) for (let j = i + 1; j < refs.length; j += 1) for (const r of refs[i]) if (refs[j].has(r)) shared += 1;
  check('no two pages name a line the same way', shared === 0, shared);
  const [a, b] = [co[0], co[1]]; const hisPay = (await call('GET', '/api/me/pay', null, seen.get(a.id).me)).body; const other = (await call('GET', '/api/me/pay', null, seen.get(b.id).me)).body;
  const tried = []; for (const s of [`person_id=${b.id}`, `person=${b.id}&id=${b.ext}&driver=${b.id}`, `person_id[]=${b.id}&me=${b.id}`, `month=${THIS}&person_id=${b.id}`]) tried.push(JSON.stringify((await call('GET', `/api/me/pay?${s}`, null, seen.get(a.id).me)).body) === JSON.stringify(hisPay));
  check('no parameter brings another man\u2019s pay', tried.every(Boolean) && (FIRST || hisPay.base !== other.base), tried);
  const steal = await call('POST', '/api/me/questions', { about: 'pay', month: THIS, ref: other.lines[0].ref, reason: 'amount', note: 'made up note', person_id: b.id }, seen.get(a.id).me);
  check('nor another man\u2019s line', steal.status === 404 && steal.body.error === 'no_line', steal.body);
  const his = seen.get(a.id).me; const [e1, e2] = [await call('GET', `/api/pay/driver?person=${b.id}`, null, his), await call('GET', '/api/driver-questions', null, his)]; check('and the office\u2019s pages are shut to him', e1.status === 403 && e2.status === 403);
  const acc = (await call('GET', '/api/me/account', null, his)).body; const un = acc.lines.find((l) => l.undone_on); check('a corrected line is shown as corrected, without the office\u2019s note', un?.amount === 900 && un.undone_on === today && acc.advance_left === 0 && !JSON.stringify(acc).includes('First5'), acc);
  /* The notice is append-only, so the made-up reason goes in past its trigger. */
  await q('ALTER TABLE fine_notice DISABLE TRIGGER USER'); const [t] = await q(`UPDATE fine_notice SET reason = 'Speeding. First7 Last7 was in the car' WHERE id = $1 RETURNING reason`, [fine.id]); await q('ALTER TABLE fine_notice ENABLE TRIGGER USER');
  const owner = P.find((p) => p.id === fine.person_id); const f = (await call('GET', '/api/me/fines', null, seen.get(owner.id).me)).body; check('a fine whose reason names somebody else is shown without the reason', /First7/.test(t.reason) && f.lines[0].amount === 600 && f.lines[0].reason === null, f);
}

console.log('\n3. "this is wrong"');
{
  const a = co[3]; const me = seen.get(a.id).me; const my = async (p) => (await call('GET', `/api/me/${p}`, null, me)).body; const pay = await my('pay'); const line = pay.lines.find((l) => l.key === 'charging');
  const send = (b) => call('POST', '/api/me/questions', { about: 'pay', month: THIS, ref: line.ref, reason: 'amount', note: 'I charged less than this.', ...b }, me);
  check('it says what is missing first', (await send({ reason: 'x' })).status === 400 && (await send({ note: 'no' })).status === 400 && (await send({ about: 'other' })).status === 400);
  const before = JSON.stringify(await staff(`/api/pay/driver?person=${a.id}`)); const s = await send({ amount: 1, line_label: 'x' }); const due = new Date(Date.parse(`${today}T12:00:00Z`) + 3 * 864e5).toISOString().slice(0, 10);
  check('sent: a name and a day come back', s.status === 200 && s.body.with === 'Ahsan' && s.body.answer_by === due, s.body);
  check('and the audit log is told: who asked, about which line', told.at(-1)?.action === 'driver.question' && told.at(-1).about.id === Number(a.id) && told.at(-1).after.line === 'Less charging', told);
  check('the line says it is being checked, on his page', (await my('pay')).lines.find((l) => l.key === 'charging').asked === true && (await send({})).body.error === 'already');
  const row = (await staff('/api/driver-questions')).rows.find((r) => r.person_id === a.id); check('the office sees the line and the amount as he saw it, whatever he sent', row.line_label === 'Less charging' && fils(row.amount) === fils(line.amount) && row.name === a.name && row.state === 'open' && row.note === 'I charged less than this.', row);
  const p1 = await save('/api/driver-questions/pass', { id: row.id, to: 'haseeb', why: 'He looks after charging' }); const q1 = (await my('questions')).questions[0]; check('passed on: he reads the new name', p1.status === 200 && q1.with === 'Haseeb' && !JSON.stringify(q1).includes('looks after'), q1);
  const named = await save('/api/driver-questions/answer', { id: row.id, outcome: 'stands', answer: 'That charge was made by First9 Last9.' }); check('an answer that names another driver is refused', named.status === 400 && /names another driver/.test(named.body.detail), named.body);
  const dry = await call('POST', '/api/driver-questions/answer', { id: row.id, outcome: 'will_correct', answer: 'You are right, one charge was not yours.', by: 'haseeb' }); check('a check keeps nothing', dry.body.dry_run === true && (await my('questions')).questions[0].outcome === null, dry.body);
  const an = await save('/api/driver-questions/answer', { id: row.id, outcome: 'will_correct', answer: 'You are right, one charge was not yours.' }, 'haseeb'); check('answered', an.status === 200 && /Nothing is corrected by this answer/.test(an.body.sentence), an.body);
  check('he is told there is an answer', (await my('start')).answers_new === 1); const q2 = (await my('questions')).questions[0]; check('and reads it, with the name', q2.answer === 'You are right, one charge was not yours.' && q2.answered_by === 'Haseeb' && q2.outcome === 'will_correct' && (await my('start')).answers_new === 0, q2);
  check('answered once', (await save('/api/driver-questions/answer', { id: row.id, outcome: 'stands', answer: 'It is right after all.' })).status === 409);
  check('no figure was moved by any of it', JSON.stringify(await staff(`/api/pay/driver?person=${a.id}`)) === before);
  check('the office sees the day he read it', (await staff('/api/driver-questions')).rows.find((r) => r.id === row.id).seen_on === today);
  const list = await my('trips'); const m = await call('POST', '/api/me/questions', { about: 'trip', month: THIS, ref: list.list.ref, reason: 'missing', note: 'A trip of last night is not here.' }, me); check('something that is not on the list can be asked about too', m.status === 200 && (await my('trips')).list.asked === true, m.body);
}

console.log('\n4. the office\u2019s side');
{
  const pg1 = await staff('/api/driver-page'); check('open, and it names nobody', pg1.open === true && pg1.setting.answers_by === 'ahsan' && !P.some((p) => JSON.stringify(pg1).includes(p.name)), pg1);
  const on = await save('/api/driver-page/setting', { open: false, why: 'a test' }); check('nobody but a signed-in Owner turns it on or off', on.status === 403, on.body);
  const ppl = (await staff('/api/driver-page/people')).people; const at = (i) => ppl.find((x) => x.person_id === P[i].id);
  check('it says who can sign in and what is in the way', at(0).can && at(0).phones >= 1 && at(0).number.endsWith('01') && !at(0).number.includes('0500') && /another driver/.test(at(7).why_not) && /another driver/.test(at(8).why_not) && /No UAE mobile set by HR/.test(at(10).why_not), [at(0), at(7), at(10)]);
  const some = P.find((p) => !ppl.find((x) => x.person_id === p.id).listed); const add = await save('/api/driver-page/person', { person_ids: [some.id], allowed: true }); check('put on the list', add.status === 200 && (await staff('/api/driver-page/people')).people.find((x) => x.person_id === some.id).listed, add.body);
  check('once', (await save('/api/driver-page/person', { person_ids: [some.id], allowed: true })).status === 409);
  await q(`INSERT INTO driver_page_setting (open, audience, answers_by, answer_days, why, set_by) VALUES (true, 'listed', 'ahsan', 3, 'a test', 'owner')`);
  const gone = await signIn(co[0]); await save('/api/driver-page/person', { person_ids: [co[0].id], allowed: false }); check('taken off it, his phone is out at once', (await call('GET', '/api/me/start', null, gone)).body.signed_in === false);

  /* An Owner who is signed in, in front of the real route. */
  const own = express(); own.use(express.json()); own.use((req, _res, next) => { req.fm = { mode: 'enforced', kind: 'user', user: { id: 1, email: 'owner@example.test' }, access: { caps: ['cost.policy'] } }; next(); });
  driverPageRoutes(own, { q, tx: pgliteTx(B.pg), wrap: (fn) => (req, res) => Promise.resolve(fn(req, res)).catch((e) => res.status(500).json({ error: String(e) })) }); const os = own.listen(0);
  const set = async (b) => { const r = await fetch(`http://127.0.0.1:${os.address().port}/api/driver-page/setting`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ by: 'ahsan', dry_run: false, why: 'a test', ...b }) }); return { status: r.status, body: await r.json() }; };
  const inNow = async (c) => (await call('GET', '/api/me/start', null, c)).body.signed_in;
  const no = [await set({ open: true, why: '' }), await set({ open: 'yes' }), await set({ open: true, audience: 'everyone', answer_days: 40 })]; check('it asks why, whether on or off, and for days that make sense', no.every((r) => r.status === 400), no);
  const wide = await set({ open: true, audience: 'everyone' }); const [a, b] = [await signIn(some), await signIn(co[0])]; check('on for everybody: a driver who is not on the list is in', wide.status === 200 && await inNow(a) && await inNow(b), wide.body);
  const narrow = await set({ open: true, audience: 'listed' }); check('back to the list: he is out at once, and who is on it is not', narrow.status === 200 && await inNow(b) === false && await inNow(a) === true, narrow.body);
  const shut = await set({ open: false }); check('off: everybody is out, and it says how many', shut.status === 200 && /\d+ phones were signed out/.test(shut.body.sentence) && (await call('GET', '/api/me/start', null, a)).status === 404, shut.body);
  os.close(); await q(`INSERT INTO driver_page_setting (open, audience, answers_by, answer_days, why, set_by) VALUES (true, 'listed', 'ahsan', 3, 'a test', 'owner')`);
}

console.log('\n5. languages');
{
  const langs = async () => (await call('GET', '/api/me/start')).body.languages.map((l) => l.code).join();
  check('only English until somebody has read the others', (await langs()) === 'en');
  const no1 = await save('/api/driver-page/language', { lang: 'ar', shown: true, read_all: true }); const no2 = await save('/api/driver-page/language', { lang: 'ar', shown: true, checked_by: 'Test Reader' }); check('it takes a name, and that he read every word', no1.status === 400 && no2.status === 400 && (await langs()) === 'en', [no1.body, no2.body]);
  const yes = await save('/api/driver-page/language', { lang: 'ar', shown: true, checked_by: 'Test Reader', read_all: true }); check('confirmed: Arabic is offered, Urdu is not', yes.status === 200 && (await langs()) === 'en,ar', yes.body);
  await q('ALTER TABLE driver_page_language DISABLE TRIGGER driver_page_language_keep'); await q(`UPDATE driver_page_language SET words = jsonb_set(words, '{pay_so_far,to}', '"other"')`); await q('ALTER TABLE driver_page_language ENABLE TRIGGER driver_page_language_keep');
  const [, ar] = (await call('GET', '/api/me/start')).body.languages; check('a word changed since is said in English until it is read again', ar.in_english.join() === 'pay_so_far' && ar.dir === 'rtl', ar);
  check('and the office is told which', (await staff('/api/driver-page')).languages.find((l) => l.code === 'ar').stale.length === 1);
  const off2 = await save('/api/driver-page/language', { lang: 'ar', shown: false, why: 'A driver found a mistake' }); check('taken off again', off2.status === 200 && (await langs()) === 'en', off2.body);
  check('the dictionary is whole', Object.keys(WORDS.en).every((k) => WORDS.ar[k] && WORDS.ur[k]));
}
srv.close(); console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
