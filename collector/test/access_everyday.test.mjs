/* ACCESS, EVERY DAY: what waits for a person, previewing a role, a team that
   holds a sensitive role, what the audit log says changed, the e-mail lists,
   the checking tool and the public list's switch (docs/ULM-DESIGN.md §17).
   ─────────────────────────────────────────────────────────────────────────
   Through the real gate, the real routes and a real schema, with sign-in
   required (test/access_harness.mjs). Made-up people; nothing is ever sent.

   REVERSIONS, each made and run on 2026-12-28, each failing as named:
     team_joins.js waitingFor: name every Owner, the asking one too → "for whom".
     principal.js: forget the fleet of a preview → "for one fleet".
     routes.js /api/auth/request: drop the look for the same open request →
       "asking twice is one request".
     routes.js team member: never wait → "waits for the other Owner".
     routes.js invite: treat every team as an ordinary one → "an invitation into
       that team waits too".
     audit.js NEVER_FULL: drop CASH → "the amount is not in the log".
     routes.js /api/access/audit: send before and after to everybody → "not the
       values and not which driver".
     middleware.js publicNote: write nothing → "the Tesla token job leaves a row".
     email_lists.js listMembers: do not start the list → "the move loses nobody";
       start(): look only at addresses still on the list → "stays empty".
     routes.js suspend: drop takeOffLists → "takes their address off all four".
     middleware.js: let a tool send any method → "any change is refused"; take
       its key from the cookie → "not as a cookie".
     service.js deviceLives: forget the last day → "after its last day".
     routes.js makeTool: drop the ninety days → "within ninety days".
     public_api_routes.js: ignore the switch → "off: 404 with the reason". */
import { readFileSync, readdirSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { harness } from './access_harness.mjs';
import { auditSentence, auditChanges } from '../api/public/audit_words.js';

let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? (pass++, console.log(`  ✓ ${n}`)) : (fail++, console.log(`  ✗ ${n} ${typeof x === 'string' ? x : JSON.stringify(x)}`.slice(0, 700))); };

process.env.PAY_BY_DRIVER = 'practice';
process.env.CASH_REPORT_RECIPIENTS = 'Desk@Example.test, both@example.test';
process.env.LOW_TRIPS_RECIPIENTS = 'ops@example.test; both@example.test';
process.env.MONTHLY_REPORT_RECIPIENTS = 'partner@example.test';
process.env.REPORT_RECIPIENTS = 'both@example.test, owner@example.test';
const H = await harness();
const { q, db, svc, person, visitor, log } = H;
const own = await person('owner', 'OWN', { name: 'First Owner' });
const own2 = await person('owner2', 'OWN', { name: 'Second Owner' });
const acc = await person('admin', 'ACC');
const fin = await person('finance', 'FIN');
const today = new Date(Date.now() + 4 * 3600e3).toISOString().slice(0, 10);

console.log('\n1. what waits, and who can help');
{
  const none = await person('nobody');
  const m = (await none.get('/api/auth/me')).json;
  check('a person with no access is told so, and who the Owners are', m.signedIn && m.waiting?.length === 0 && m.owners?.join() === 'First Owner,Second Owner', m);
  const g = await own.post('/api/access/grants', { userId: none.id, role: 'FIN', fleets: null, reason: 'does the accounts' });
  const w = (await none.get('/api/auth/me')).json.waiting;
  check('a sensitive role waits, and the person reads which one and for whom: the Owner who did not give it', g.status === 200 && w?.length === 1 && w[0].role === 'FIN' && w[0].waits_for?.join() === 'Second Owner', [g.json, w]);
  check('an Owner is told of other Owners only', (await own.get('/api/auth/me')).json.owners?.join() === 'Second Owner');
  const v = await visitor('/api/auth/me');
  check('a stranger is told nothing of it', !v.text.includes('Owner') && v.json?.waiting === undefined && v.json?.owners === undefined, v.text);
}

console.log('\n2. preview as a role');
{
  const c = await own.post('/api/access/roles', { code: 'C_night', name: 'Night desk', based_on: 'DSP', levels: { ID: 'F', BK: 'F', VEH: 'F' }, caps: [], description: 'Sees trips' });
  const code = c.json?.role?.code || c.json?.code || (await svc.customRoles(db))[0]?.code;
  const p = await own.post('/api/auth/preview', { role: code, fleet: 'egari' });
  const m = (await own.get('/api/auth/me')).json;
  check('a role the company made can be previewed, for one fleet, and has a name', p.status === 200 && m.preview === code && m.previewName === 'Night desk' && m.previewFleet === 'egari', [c.json, p.json, m.previewName]);
  check('…it shows that fleet and that role’s classes only', m.access.scope?.join() === 'egari' && m.access.byFleet.egari.BK === 'F' && !m.access.byFleet.egari.CASH && !Object.keys(m.access.byFleet.ecosine).length, m.access);
  const wr = await own.post('/api/ledger/policy', { pct: 10, effective_from: today, note: 'while previewing' });
  check('…and nothing can be saved while previewing', wr.status === 403, wr.json);
  await own.post('/api/auth/preview', { role: null });
  check('ended, everything is back', !(await own.get('/api/auth/me')).json.preview);
  check('nobody but an Owner previews, and an unknown role is refused', (await fin.post('/api/auth/preview', { role: 'DSP' })).status === 403 && (await own.post('/api/auth/preview', { role: 'NOPE' })).status === 400);
}

console.log('\n3. asking for access');
{
  const dsp = await person('dispatch', 'DSP');
  const r = await dsp.post('/api/auth/request', { view: 'finance', class: 'CASH', classes: ['CASH', 'PAY'], reason: 'I count the cash box on Fridays' });
  const [row] = await q('SELECT view, class_code, classes FROM access_request WHERE user_id = $1', [dsp.id]);
  check('the request says the page and every kind of data it hides', r.status === 200 && row.view === 'finance' && row.classes?.join() === 'CASH,PAY', row);
  const again = await dsp.post('/api/auth/request', { view: 'finance', class: 'CASH', classes: ['CASH', 'PAY'], reason: 'I count the cash box on Fridays' });
  check('asking twice is one request', again.json?.already === true && (await q('SELECT 1 FROM access_request WHERE user_id = $1', [dsp.id])).length === 1, again.json);
}

console.log('\n4. a team that holds a sensitive role');
{
  const t = (await own.post('/api/access/teams', { name: 'Accounts team' })).json;
  const id = t.id || t.team?.id;
  await svc.createGrant(db, { teamId: id, roleCode: 'FIN', reason: 'test' });
  const plain = (await own.post('/api/access/teams', { name: 'Dispatch team' })).json; const pid = plain.id || plain.team?.id;
  await svc.createGrant(db, { teamId: pid, roleCode: 'DSP', reason: 'test' });
  const x = await person('joiner');
  const members = async (tid) => (await q('SELECT user_id::int AS u FROM access_team_member WHERE team_id = $1', [tid])).map((r) => r.u);
  const a = await own.post(`/api/access/teams/${id}`, { member: { userId: x.id, on: true } });
  check('an Owner adding somebody waits for the other Owner, and says so', a.status === 200 && a.json.waiting === true && !(await members(id)).includes(x.id), a.json);
  const [j] = (await own.get('/api/access/overview')).json.joins;
  check('…the person has none of it yet', !(await x.get('/api/auth/me')).json.access?.levels?.CASH && j.user_id === x.id, j);
  const { todoItems } = await import('../api/access_todo.js');
  const todo = (await todoItems(q)).find((x) => x.key === 'access-join');
  check('…and an Owner’s To do says so, with no name on it', todo?.count === 1 && todo.owners.join() === 'OWN' && !/Test|@/.test(todo.text), todo);
  check('…the one who asked cannot approve it', (await own.post(`/api/access/joins/${j.id}`, { approve: true })).status === 403 && !(await members(id)).includes(x.id));
  check('…an Access admin cannot either', (await acc.post(`/api/access/joins/${j.id}`, { approve: true })).status === 403);
  check('…the other Owner can', (await own2.post(`/api/access/joins/${j.id}`, { approve: true })).status === 200 && (await members(id)).includes(x.id));
  check('an ordinary team adds at once', (await own.post(`/api/access/teams/${pid}`, { member: { userId: x.id, on: true } })).json.waiting !== true && (await members(pid)).includes(x.id));
  const inv = await own.post('/api/access/users', { email: 'invited@example.test', name: 'Invited One', grants: [], teams: [id], reason: 'joins the accounts' });
  const u = await svc.getUserByEmail(db, 'invited@example.test');
  check('an invitation into that team waits too', inv.status === 200 && inv.json.notes?.length === 1 && u && !(await members(id)).includes(u.id), inv.json);
  await own.post(`/api/access/users/${u.id}`, { action: 'offboard', reason: 'never started' });
  check('…and goes when the person leaves', ((await own.get('/api/access/overview')).json.joins || []).length === 0);
}

console.log('\n5. the log says what changed');
{
  await q(`INSERT INTO driver (id, full_name) VALUES (901, 'Test Driver One'), (902, 'Test Driver Two')`);
  await q(`INSERT INTO driver_platform_id (platform, external_id, driver_id, basis) VALUES ('uber','ue-1',901,'human:test'), ('uber','ue-2',902,'human:test')`);
  for (const [e, n] of [['ue-1', 'Test Driver One'], ['ue-2', 'Test Driver Two']]) await q(`INSERT INTO driver_day (driver_ext_id, driver_name, day, fleet_id, platforms, trips, completed) VALUES ($1, $2, $3::date - 1, 'ecosine', '{uber}', 2, 2)`, [e, n, today]).catch(() => q(`INSERT INTO driver_day (driver_ext_id, day, fleet_id, platforms, trips, completed) VALUES ($1, $2::date - 1, 'ecosine', '{uber}', 2, 2)`, [e, today]));
  const nth = async (path) => { const rows = await log(`subject_id = '${path}' AND (detail->>'status')::int = 200`); return rows.at(-1); };
  const say = (r) => `${auditSentence(r, {})} ${auditChanges(r, {}).join('; ')}`;

  const c = { person_id: 901, type_code: 'opening_balance', amount: 431.25, entered_by: 'x', note: 'handed in at the desk', settles_via: 'cash', effective_on: today, entry_source: 'manual' };
  const dry = await own.post('/api/ledger/entry', { ...c, dry_run: true });
  const d1 = await nth('POST /api/ledger/entry');
  check('a check that saved nothing is said as one', dry.status === 200 && /nothing was saved/.test(say(d1)), [dry.json, d1]);
  const e = await own.post('/api/ledger/entry', { ...c, dry_run: false });
  const [, d2] = await log(`subject_id = 'POST /api/ledger/entry' AND (detail->>'status')::int = 200`, 2);
  check('a cash entry names the driver and the kind of line', e.status === 200 && d2?.detail.about?.name === 'Test Driver One' && /^Recorded a cash entry: Test Driver One\./.test(say(d2)), [e.json, d2]);
  check('…and the amount is not in the log, only its hash', !JSON.stringify(d2?.detail).includes('431.25') && typeof d2?.detail.after?.amount?.hashed === 'string' && /not copied/.test(say(d2)), d2?.detail);

  await own.post('/api/ledger/policy', { pct: 20, effective_from: today, note: 'first limit', dry_run: false });
  const pol = await own.post('/api/ledger/policy', { pct: 25, effective_from: today, note: 'a little more', dry_run: false });
  const [, lim] = await log(`subject_id = 'POST /api/ledger/policy'`, 2);
  check('the advance limit: before and after', pol.status === 200 && lim.detail.before?.['percent of Net Revenue'] === 20 && lim.detail.after['percent of Net Revenue'] === 25 && /20 before, now 25/.test(say(lim)), [pol.json, lim?.detail]);

  const cat = await own.post('/api/driver-category', { person_ids: [901], category: 'investor', effective_from: today, note: 'owns the car' });
  const k = await nth('POST /api/driver-category');
  check('a driver’s category: before and after', cat.status === 200 && k.detail.before.category === 'no category' && /investor/i.test(k.detail.after.category) && /Test Driver One/.test(say(k)), [cat.json, k?.detail]);
  const last = `${new Date(Date.parse(`${today.slice(0, 7)}-01T12:00:00Z`) - 864e5).toISOString().slice(0, 7)}-01`;
  await q(`INSERT INTO driver_tier_month (person_id, month, tier, revenue, status, finalised_at) VALUES (901, $1::date, 'C', 100, 'final', now())`, [last]);
  const tier = await own.post('/api/driver-category/tier-override', { person_id: 901, month: last.slice(0, 7), tier: 'A', reason: 'covered for a sick colleague' });
  const tr = await nth('POST /api/driver-category/tier-override');
  check('a tier set by hand: before and after, with the reason', tier.status === 200 && tr.detail.before.tier === 'C' && tr.detail.after.tier === 'A' && /sick colleague/.test(say(tr)), [tier.json, tr?.detail]);

  const M = `${today.slice(0, 7)}-01`; const P = new Date(Date.parse(`${M}T12:00:00Z`) - 864e5).toISOString().slice(0, 7); const PM = `${P}-01`;
  const cost = await fin.post('/api/costs/monthly', { month: PM, items: [{ category: 'payroll_total', fleet_id: 'ecosine', amount: '4321', people: 3 }], dry_run: false });
  const cid = cost.json?.saved?.[0]?.id;
  const ap = await own.post('/api/costs/approve', { id: cid, answer: 'approve', dry_run: false });
  const ca = await nth('POST /api/costs/approve');
  check('a cost approved: which one, from waiting to approved, and the answer page is unchanged', ap.status === 200 && ap.json.log === undefined && ca.detail.about.id === cid && ca.detail.before.state === 'waiting' && ca.detail.after.state === 'approved' && ca.detail.after.amount === 4321, [cost.json, ap.json, ca?.detail]);
  const rv = await own.post('/api/costs/reverse', { id: cid, why: 'typed on the wrong month', dry_run: false });
  const cr = await nth('POST /api/costs/reverse');
  check('a cost undone: the reason is there', rv.status === 200 && /wrong month/.test(say(cr)) && /^Undid a cost/.test(say(cr)), [rv.json, cr?.detail]);

  const rules = structuredClone((await own.get('/api/pay/rules')).json?.versions?.[0]?.rules || {}); rules.charging_per_kwh = 1.4;
  const pr = await fin.post('/api/pay/rules/propose', { effective_month: M, rules, what_changed: 'Dearer charging', dry_run: false });
  const pl = await nth('POST /api/pay/rules/propose');
  check('new pay rules: each figure before and after', pr.status === 200 && Object.keys(pl.detail.after).length >= 2 && /before, now/.test(say(pl)), [pr.json, pl?.detail]);

  const cr1 = await own.put('/api/settings', { BOLT_TEST_NAME: 'super-private-value-123' });
  const st = await nth('PUT /api/settings');
  check('platform logins: by name, never a value', cr1.status === 200 && st.detail.about.name === 'BOLT_TEST_NAME' && st.detail.after.set?.join() === 'BOLT_TEST_NAME' && !JSON.stringify(st).includes('super-private'), [cr1.json, st?.detail]);

  const cfg = await own.post('/api/access/config', { low_trips_min: 12 });
  const [cc] = (await log(`action = 'access.config_changed'`)).slice(-1);
  check('a setting of this page: before and after', cfg.status === 200 && cc.detail.before.low_trips_min === 10 && cc.detail.after.low_trips_min === 12 && /10 before, now 12/.test(say(cc)), cc.detail);

  const asAcc = (await acc.get('/api/access/audit?limit=500')).json.rows; const asOwn = (await own.get('/api/access/audit?limit=500')).json.rows;
  const a1 = asAcc.find((r) => r.id === Number(ca.id)); const o1 = asOwn.find((r) => r.id === Number(ca.id)); const a2 = asAcc.find((r) => r.id === Number(d2.id));
  check('an Access admin sees who did what, not the values and not which driver', a1.detail.after === null && a1.detail.withheld === true && o1.detail.after.amount === 4321 && !JSON.stringify(asAcc.filter((r) => r.detail?.cls)).includes('Test Driver'), [a1.detail, a2.detail]);
  check('…and is told so in words', /not shown to your role/.test(say(a1)) && /a driver/.test(say(a2)), [say(a1), say(a2)]);
  /* A change by a caller with no account here (the driver's own question, Tesla's
     token job): the gate writes a row when the handler says what it did. */
  const { default: express } = await import('express');
  const app = express(); app.use(H.layer.identify); app.use(H.layer.gate);
  app.post('/api/tesla/keeper/token', (_q, res) => { res.locals.audit = { by: 'Tesla token job', action: 'keeper.token', about: { type: 'credentials', name: 'the Tesla access token' } }; res.json({ ok: true }); });
  app.post('/api/tesla/keeper/key', (_q, res) => { res.locals.audit = { action: 'keeper.key' }; res.status(403).json({}); });
  const srv = app.listen(0, '127.0.0.1'); await new Promise((r) => { srv.once('listening', r); });
  for (const w of ['key', 'token']) await fetch(`http://127.0.0.1:${srv.address().port}/api/tesla/keeper/${w}`, { method: 'POST', headers: { connection: 'close' } });
  const kept = await log(`action LIKE 'keeper.%'`); srv.close();
  check('the Tesla token job leaves a row, and a refused one none', kept.length === 1 && kept[0].actor_label === 'Tesla token job' && say(kept[0]).trim() === 'Saved a new Tesla access token.', kept);
  const { verifyChain } = await import('../api/access/audit.js');
  check('the chain still holds', (await verifyChain(db)).ok === true);
}

console.log('\n6. every entry has a sentence');
{
  const files = ['api', 'api/access', 'src', 'src/sources'].flatMap((d) => readdirSync(d).filter((f) => f.endsWith('.js')).map((f) => `${d}/${f}`));
  const acts = new Set();
  for (const f of files) for (const m of readFileSync(f, 'utf8').matchAll(/['"`]((?:auth|access|proposal|finding|report|target|fleet|keeper|driver)\.[a-z]+(?:_[a-z]+)+|auth\.(?:login|logout|stepup)|report\.sent_to_self|keeper\.(?:key|token))['"`]/g)) acts.add(m[1]);
  for (const a of ['suspend', 'offboard', 'reinstate', 'rename', 'reset_mfa', 'remove_passkeys', 'unlink_sso']) acts.add(`access.user_${a}`);
  for (const m of JSON.parse(readFileSync('api/access/manifest.json', 'utf8')).routes || []) { if (m.cap) acts.add(`act:${m.cap}`); if (m.auditRead) acts.add(`read:${m.path}`); }
  const bad = [...acts].map((a) => [a, auditSentence({ action: a, subject_type: 'user', subject_id: '7', detail: { status: 200, role: 'FIN' } }, { person: () => 'Somebody' })])
    .filter(([, s]) => /[a-z]_[a-z]|\b(null|undefined|NaN)\b|\bact:|read:|\/api|#\d|\{|\.\./.test(s) || !/\.$/.test(s.trim()));
  check(`no code, no "null", a full stop: ${acts.size} kinds of entry`, acts.size > 80 && !bad.length, bad);
  const rows = (await own.get('/api/access/audit?limit=500')).json.rows;
  const real = rows.map((r) => `${auditSentence(r, { person: () => 'Somebody', team: () => 'A team' })} ${auditChanges(r, { person: () => 'Somebody' }).join('. ')}`);
  check(`…and so has every entry this suite wrote (${rows.length})`, rows.length > 20 && real.every((s) => !/[a-z]_[a-z]|\bnull\b|undefined|\/api|\{/.test(s)), real.filter((s) => /[a-z]_[a-z]|\bnull\b|undefined|\/api|\{/.test(s)));
}

console.log('\n7. the e-mail lists');
{
  const { listAddresses, LISTS } = await import('../src/email_lists.js');
  const { recipients } = await import('../src/daily_report.js');
  const { cashEmailRun } = await import('../src/cash_sms_email.js');
  const all = async () => Object.fromEntries(await Promise.all(Object.keys(LISTS).map(async (l) => [l, (await listAddresses(q, l)).join()])));
  await q('DELETE FROM email_list_member'); // section 4 let somebody go, which starts the lists too: as before the first run
  const first = await all();
  check('the move loses nobody: each list starts with the addresses of its hosting setting', first.cash === 'desk@example.test,both@example.test' && first.low_trips === 'ops@example.test,both@example.test' && first.monthly === 'partner@example.test', first);
  const posts = [];
  await cashEmailRun({ q, day: today, now: new Date(Date.parse(`${today}T12:00:00Z`) + 2 * 864e5), http: async (_u, o) => { posts.push(JSON.parse(o.body).to); return { ok: false, status: 500, text: async () => '' }; } });
  check('the sending run writes to the list', (await q('SELECT recipient FROM cash_email_send ORDER BY recipient')).map((r) => r.recipient).join() === 'both@example.test,desk@example.test', posts);
  const rep = (await own.get('/api/access/report')).json;
  check('an Owner sees all three with their addresses', rep.lists?.map((l) => l.name).join() === 'Cash e-mail,Low-trips e-mail,Monthly report' && rep.lists[0].members.length === 2, rep.lists);
  const add = await own.post('/api/access/report/lists/cash', { email: 'New@example.test' });
  check('…adds one, and one address is on a list once', add.status === 200 && (await all()).cash.endsWith('new@example.test') && (await own.post('/api/access/report/lists/cash', { email: 'new@example.test' })).status === 409, add.json);
  check('an Access admin may not: the cash e-mail carries what they may not read', (await acc.post('/api/access/report/lists/cash', { email: 'mine@example.test' })).status === 403);
  const both = await person('both', 'CLK'); await recipients(q);
  const sus = await acc.post(`/api/access/users/${both.id}`, { action: 'suspend', reason: 'left suddenly' });
  const after = await all();
  check('stopping a person takes their address off all four lists', !Object.values(after).join().includes('both@') && !(await recipients(q)).includes('both@example.test') && (await recipients(q)).includes('owner@example.test'), after);
  check('…and says which', /Daily report, Cash e-mail, Low-trips e-mail/.test(sus.json?.note || ''), sus.json);
  check('…and nobody puts a stopped person back on', (await own.post('/api/access/report/lists/cash', { email: 'both@example.test' })).status === 409);
  for (const m of rep.lists.find((l) => l.key === 'monthly').members) await own.post(`/api/access/report/lists/monthly/${m.id}/remove`);
  check('a list emptied by an Owner stays empty: the setting starts it once', (await all()).monthly === '');
}

console.log('\n8. a checking tool');
{
  const day = (n) => new Date(Date.now() + n * 864e5).toISOString();
  check('only an Owner makes one', (await acc.post('/api/access/devices', { kind: 'tool', name: 'Weekly check', expires_at: day(30) })).status === 403);
  check('it needs a last day, within ninety days', (await own.post('/api/access/devices', { kind: 'tool', name: 'Weekly check' })).status === 400 && (await own.post('/api/access/devices', { kind: 'tool', name: 'Weekly check', expires_at: day(120) })).status === 400);
  const t = (await own.post('/api/access/devices', { kind: 'tool', name: 'Weekly check', expires_at: day(30) })).json;
  const as = { authorization: `Bearer ${t.key}` };
  const me = await visitor('/api/auth/me', { headers: as });
  check('its key reads as the Auditor', /^fmd_/.test(t.key || '') && me.json.kind === 'device' && me.json.roles?.join() === 'AUD' && (await visitor('/api/ledger/policy', { headers: as })).status === 200, me.json);
  const w = await visitor('/api/ledger/policy', { method: 'POST', headers: { ...as, 'content-type': 'application/json' }, body: '{}' });
  check('…it changes nothing: any change is refused', w.status === 403 && w.json.error === 'read_only', w.json);
  check('…not even through the sign-in addresses', (await visitor('/api/auth/logout', { method: 'POST', headers: as })).json?.error === 'read_only' && (await visitor('/api/auth/reveal', { method: 'POST', headers: { ...as, 'content-type': 'application/json' }, body: '{"class":"CT","reason":"because I want it"}' })).status === 403);
  check('…and it can manage nothing', (await visitor('/api/access/overview', { headers: as })).status === 403);
  const raw = t.key.slice(4);
  check('its key is no browser sign-in: not by the screen link, not as a cookie', (await visitor('/api/auth/device', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ token: raw }) })).status === 401
    && (await visitor('/api/ledger/policy', { headers: { cookie: `fm_dev=${raw}` } })).status === 401);
  const dv = (await own.get('/api/access/overview')).json.devices.find((d) => d.id === t.id);
  check('the list shows its last day and its last use, never the key', dv.kind === 'tool' && dv.expires_at && dv.last_seen_at && dv.token_hash === undefined, dv);
  await q(`UPDATE access_device SET expires_at = now() - interval '1 minute' WHERE id = $1`, [t.id]); H.layer.cache.clear();
  check('after its last day it opens nothing', (await visitor('/api/ledger/policy', { headers: as })).status === 401);
  await q(`UPDATE access_device SET expires_at = now() + interval '1 day' WHERE id = $1`, [t.id]); H.layer.cache.clear();
  check('switched off, it stops at once', (await visitor('/api/ledger/policy', { headers: as })).status === 200 && (await own.post(`/api/access/devices/${t.id}/revoke`)).status === 200 && (await visitor('/api/ledger/policy', { headers: as })).status === 401);

  const { auditKey, keyedFetch, localOnly } = await import('../bin/audit_token.mjs');
  const dir = mkdtempSync(join(tmpdir(), 'fm-key-')); const file = join(dir, 'key'); writeFileSync(file, `${t.key}\n`);
  const env = { AUDIT_TOKEN_FILE: file }; const seen = [];
  const f = keyedFetch('https://dash.example.test', { env, http: async (u, o = {}) => { seen.push([String(u), o.headers?.authorization || null]); } });
  await f('https://dash.example.test/api/kpis'); await f('https://dash.example.test/api/x', { method: 'POST' }); await f('https://other.example.test/api/kpis');
  check('the programs send the key on a read, to the one address, and nowhere else', seen[0][1] === `Bearer ${t.key}` && seen[1][1] === null && seen[2][1] === null, seen.map((s) => [s[0], Boolean(s[1])]));
  const same = async () => {}; check('…without a file they ask as before', auditKey({}) === null && keyedFetch('https://dash.example.test', { env: {}, http: same }) === same);
  const inRepo = (() => { try { auditKey({ AUDIT_TOKEN_FILE: 'package.json' }); return ''; } catch (e) { return e.message; } })();
  const http = (() => { try { keyedFetch('http://dash.example.test', { env }); return ''; } catch (e) { return e.message; } })();
  check('…a file inside the repository is refused, and so is plain http to another machine', /inside the repository/.test(inRepo) && /plain http/.test(http), [inRepo, http]);
  let st = 0; localOnly(env)({ headers: { host: 'evil.example.test:8200' } }, { status: (n) => { st = n; return { json() {} }; } }, () => { st = 1; });
  check('…and a mirror that holds a key answers this machine only', st === 403, st);
  for (const p of ['render-audit', 'numbers-audit', 'page-audit', 'live-audit', 'prod-mirror', 'live-ui', 'access-gateway']) {
    check(`…${p} takes it from the one helper`, /keyedFetch\((BASE|UP|B)\)/.test(readFileSync(`bin/${p}.mjs`, 'utf8')) && !/setExtraHTTPHeaders|extraHTTPHeaders/.test(readFileSync(`bin/${p}.mjs`, 'utf8')));
  }
  rmSync(dir, { recursive: true });
}

console.log('\n9. the public driver list');
{
  const on = await visitor('/api/public/v1/drivers');
  check('on by default: anybody may read it, sign-in or not', on.status === 200 && Array.isArray(on.json.drivers), on.text.slice(0, 200));
  check('only an Owner turns it off', (await acc.post('/api/access/config', { public_drivers: 'off' })).status === 403 && (await own.post('/api/access/config', { public_drivers: 'off' })).status === 200);
  await new Promise((r) => setTimeout(r, 5200));
  const off = await visitor('/api/public/v1/drivers');
  check('off: 404 with the reason, for the list, one driver and a photo', off.status === 404 && /turned this list off/.test(off.json.detail) && (await visitor('/api/public/v1/drivers/x/photo')).json?.error === 'turned off' && (await visitor('/api/public/v1/drivers/x')).json?.error === 'turned off', off.json);
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
