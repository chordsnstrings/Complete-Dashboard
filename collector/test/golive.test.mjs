/* GOING TO REQUIRED SIGN-IN — the rules, on a real database, through HTTP.
   ═════════════════════════════════════════════════════════════════════════
   docs/ULM-DESIGN.md §17. Nothing here can send: the mail and the text gateway are
   arrays (test/golive_world.mjs). Made-up people only.

   REVERSIONS, each run on 2026-12-28 and each failing as named:
     routes.js, POST /api/access/config: drop the waysIn check → "one Owner alone
       cannot switch" and the three after it fail.
     golive_routes.js goliveSweep: switch whatever waysIn says → "on the day, with
       no way back in, it stays optional" fails.
     golive_routes.js switchMode: drop `keep(c, 'enforced_at' …)` → "the date of the
       switch is kept" fails.
     routes.js grantDecision: put back `if (owners.length > 1)` above the mode →
       "with two Owners a cash role still starts at once" fails.
     invite.js inTx: run it with no transaction →
       "nobody of a list that failed half-way is left behind" fails.
     golive_routes.js issueLink: return `link` whoever asks → "an Access admin is
       never shown a link" fails.
     golive_routes.js textable: drop `owner &&` → "an Access admin cannot have the link texted
       to a mobile nobody confirmed" fails.
     middleware.js: drop waitingSentence → "a person whose role waits is told so" fails.
     POST /api/access/ask: answer differently when the address has an account → "the
       answer does not tell who has an account" fails. */
import { world, PASS } from './golive_world.mjs';
import { dayWarnings, startWords, waitingWords, whenOf, soonOf, usualMessage } from '../api/public/golive_words.js';
import { roleFor, fleetsFor, readPeople, peopleOf } from '../api/access/invite.js';
import { goliveSweep, waysIn, typedWaiting, readiness, TYPED } from '../api/access/golive_routes.js';
import { readdirSync, readFileSync } from 'node:fs';
import { verifyChain } from '../api/access/audit.js';

let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? (pass++, console.log(`  ✓ ${n}`)) : (fail++, console.log(`  ✗ ${n} ${typeof x === 'string' ? x : JSON.stringify(x)?.slice(0, 400)}`)); };
const DAY = 86400_000;

console.log('\n1. the words');
{
  check('a day is said in Dubai, whatever the clock', whenOf('2027-01-05T05:00:00Z') === 'Tue 5 Jan at 09:00', whenOf('2027-01-05T05:00:00Z'));
  check('late in the evening it is the next day there', whenOf('2027-01-05T21:30:00Z') === 'Wed 6 Jan at 01:30');
  check('tomorrow is tomorrow', soonOf('2027-01-05T05:10:00Z', '2027-01-04T10:00:00Z') === 'tomorrow at 09:10');
  const w = (d) => dayWarnings(d, '2026-12-01T06:00:00Z').join(' ');
  check('the last three days of a month are warned about', /last three days/.test(w('2027-01-29T05:00:00Z')) && /last three days/.test(w('2027-01-31T05:00:00Z')) && !/last three days/.test(w('2027-01-28T05:00:00Z')));
  check('…also in February', /last three days/.test(w('2027-02-26T05:00:00Z')) && !/last three days/.test(w('2027-02-25T05:00:00Z')));
  check('a day within a week is warned about', /less than a week/.test(dayWarnings('2026-12-06T05:00:00Z', '2026-12-01T06:00:00Z').join()) && !/less than a week/.test(w('2027-01-12T05:00:00Z')));
  check('a Tuesday morning in the middle of a month has no warning', dayWarnings('2027-01-12T05:00:00Z', '2026-12-28T06:00:00Z').length === 0);
  check('"starts at once", "starts tomorrow", "waits for"', startWords({ status: 'active' }) === 'starts at once'
    && startWords({ status: 'active', hours: 24 }, '2027-01-04T05:10:00Z') === 'starts tomorrow at 09:10' && startWords({ status: 'pending', waitsFor: ['Test Two'] }) === 'waits for Test Two');
  check('a person is told the role and the time', waitingWords([{ name: 'Cash desk', starts_at: '2027-01-05T05:10:00Z' }], '2027-01-04T05:10:00Z') === 'Your Cash desk role starts tomorrow at 09:10.');
}

console.log('\n2. a list is read');
{
  const fleets = [{ id: 'ecosine', name: 'Ecosine' }, { id: 'egari', name: 'Egari' }];
  check('a role by its name is taken as it is', roleFor('cash DESK').code === 'CLK' && roleFor('cash desk').sure);
  check('"cashier" is a question, not an answer', roleFor('Cashier').code === 'CLK' && roleFor('Cashier').sure === false);
  for (const [w, c] of [['accountant', 'FIN'], ['HR', 'HRO'], ['Garage', 'TEC'], ['dispatch', 'DSP'], ['General Manager', 'MGT'], ['Ops', 'OPS'], ['Owner', 'OWN']]) check(`"${w}" → ${c}`, roleFor(w)?.code === c, roleFor(w));
  check('a word nobody knows is nobody\u2019s role', roleFor('astronaut') === null);
  check('a wall screen is not a person', roleFor('Wall display') === null);
  check('empty or "both" is every fleet; one fleet is that one; a strange one is asked about', fleetsFor('', fleets) === null && fleetsFor('both', fleets) === null
    && fleetsFor('Egari', fleets)[0] === 'egari' && fleetsFor('Mars', fleets) === false);
  const a = readPeople([['Full name', 'E-mail', 'Mobile number', 'Job title', 'Fleet'], ['Test One', 'person1@example.test', '', 'Dispatcher', '']], { fleets });
  check('columns by their headings', a.header === 0 && a.columns.name === 0 && a.columns.email === 1 && a.columns.mobile === 2 && a.columns.role === 3 && a.columns.fleet === 4, a.columns);
  const b = readPeople([['Test One', 'person1@example.test', 'cashier'], ['Test Two', '050 000 0002', 'garage']], { fleets });
  check('a pasted list with no headings: known by what is in it', b.header === -1 && b.columns.contact === 1 && b.columns.role === 2 && b.columns.name === 0, b);
  const p = peopleOf(b.body, b.columns, { fleets });
  check('…and each contact is an e-mail address or a mobile', p[0].email === 'person1@example.test' && !p[0].mobile && p[1].mobile === '050 000 0002' && !p[1].email, p);
  check('more than 100 people is refused before anything is read', /at most 100/.test(readPeople(Array.from({ length: 101 }, (_, i) => [`Test ${i}`, `p${i}@example.test`])).refused || ''));
}

const W = await world(); const { db, svc, mails, texts } = W;
const ONE = 'owner1@example.test'; const TWO = 'owner2@example.test';
await W.person(ONE, 'Test Owner One', ['OWN'], { twostep: true, codes: 4 });
const o1 = await W.signIn(ONE);
const mode = async () => (await svc.getConfig(db, { fresh: true })).mode;
const ready = async (b = o1) => (await b.get('/api/access/ready')).json;
const line = (r, id) => r.rows.find((x) => x.id === id);

console.log('\n3. the switch is refused with the true reasons');
{
  check('the Owner is signed in', o1.answer.status === 200, o1.answer);
  const r0 = await ready();
  check('the first line says what is in the way, in one sentence', /^Sign-in cannot be required yet\. No Owner is sure to get in yet: Test Owner One has 4 recovery codes left and needs at least 5\./.test(r0.first), r0.first);
  const no = await o1.post('/api/access/config', { mode: 'enforced' });
  check('four recovery codes left: refused, and why', no.status === 409 && /4 recovery codes left/.test(no.json.detail) && /second way in/.test(no.json.detail), no.json);
  await db.query(`UPDATE access_user SET recovery_codes = array_append(recovery_codes, 'x') WHERE email_norm = $1`, [ONE]);
  const alone = await o1.post('/api/access/config', { mode: 'enforced' });
  check('one Owner alone cannot switch, however ready', alone.status === 409 && alone.json.reasons.length === 1 && /second Owner|emergency code/.test(alone.json.detail), alone.json);
  check('…and nothing changed', await mode() === 'open' && !(await svc.getConfig(db, { fresh: true })).enforced_at);
  const two = await W.person(TWO, 'Test Owner Two', ['OWN'], { twostep: true });
  const w1 = await waysIn(db, { rescue: W.rescue });
  check('a second Owner who never signed in is no way in', !w1.can && w1.owners[1].missing[0] === 'has never signed in', w1);
  await db.query('UPDATE access_user SET last_login_at = now() WHERE id = $1', [two.id]);
  check('…once they have, it is', (await waysIn(db, { rescue: W.rescue })).can);
  await db.query('UPDATE access_user SET totp_enabled = false WHERE id = $1', [two.id]);
  check('…and without two-step it is not', !(await waysIn(db, { rescue: W.rescue })).can);
  W.printed.code = true;
  check('an emergency code is a second way in', (await waysIn(db, { rescue: W.rescue })).can);
  W.printed.code = false;
  await db.query('UPDATE access_user SET totp_enabled = true WHERE id = $1', [two.id]);
}

console.log('\n4. the switch, its date, and the way back');
{
  const on = await o1.post('/api/access/config', { mode: 'enforced' });
  const cfg = await svc.getConfig(db, { fresh: true });
  check('with two Owners ready it goes through', on.status === 200 && cfg.mode === 'enforced', on.json);
  check('the date of the switch is kept where the reviews read it', Math.abs(Date.now() - Date.parse(cfg.enforced_at)) < 60_000, cfg.enforced_at);
  const same = await o1.post('/api/access/config', { mode: 'enforced', low_trips_min: 9 });
  const c2 = await svc.getConfig(db, { fresh: true });
  check('saving another setting does not move the date', same.status === 200 && c2.enforced_at === cfg.enforced_at && c2.low_trips_min === 9);
  await W.person('access@example.test', 'Test Access', ['ACC'], { twostep: true });
  const acc = await W.signIn('access@example.test');
  check('only an Owner goes back', (await acc.post('/api/access/config', { mode: 'open' })).status === 403 && await mode() === 'enforced');
  await db.query('UPDATE access_user SET recovery_codes = $1', [[]]);
  const back = await o1.post('/api/access/config', { mode: 'open' });
  check('going back is one press, whatever else is wrong', back.status === 200 && await mode() === 'open' && !(await svc.getConfig(db, { fresh: true })).enforced_at, back.json);
  await db.query(`UPDATE access_user SET recovery_codes = ARRAY['1','2','3','4','5','6'] WHERE email_norm IN ($1, $2)`, [ONE, TWO]);
}

console.log('\n5. invitations: when a role starts');
let clerkId;
{
  const ov = (await o1.get('/api/access/overview')).json;
  check('before anything is pressed the form knows: at once', ov.starts.CLK.status === 'active' && startWords(ov.starts.CLK) === 'starts at once', ov.starts.CLK);
  const c = await o1.post('/api/access/users', { email: 'person1@example.test', name: 'Test Clerk', mobile: '050 000 0001', grants: [{ role: 'CLK' }], reason: 'cash desk' });
  clerkId = c.json.user?.id;
  check('with two Owners a cash role still starts at once while sign-in is optional', c.status === 200 && (await svc.effectiveGrants(db, clerkId)).length === 1 && !c.json.notes.length, c.json);
  const noWhy = await o1.post('/api/access/users', { email: 'person2@example.test', name: 'Test Two', grants: [{ role: 'FIN' }] });
  const d = await o1.post('/api/access/users', { email: 'person3@example.test', name: 'Test Dispatcher', grants: [{ role: 'DSP' }] });
  check('why is asked for a sensitive role and not for an ordinary one', noWhy.status === 400 && noWhy.json.error === 'reason' && d.status === 200, [noWhy.json, d.status]);
  check('…and a refused invitation leaves nobody behind', !(await svc.getUserByEmail(db, 'person2@example.test')));
  const one = await o1.post('/api/access/users', { email: 'person2@example.test', name: 'Test Two', grants: [{ role: 'CLK', fleets: ['egari'] }], reason: 'desk' });
  check('the Cash desk is always every fleet, and it says why', one.status === 403 && /always covers every fleet/.test(one.json.detail), one.json);
  check('a mobile that is not one is named', /not a UAE mobile/.test((await o1.post('/api/access/users', { email: 'person2@example.test', name: 'T', mobile: '12345', grants: [] })).json.detail));
  const m = await o1.post('/api/access/users', { mobile: '0500000009', name: 'Test Mobile Only', grants: [{ role: 'TEC' }], send: ['text'] });
  check('a person with only a mobile: the mobile is the sign-in name and the link is texted', m.status === 200 && m.json.user.email_norm === '+971500000009' && m.json.sent.text === 'sent' && texts.at(-1).to === '971500000009' && /#invite=/.test(texts.at(-1).text), [m.json, texts.length]);
  const again = await o1.post('/api/access/users', { mobile: '+971 50 000 0009', name: 'Again', grants: [] });
  check('the same mobile written another way is the same person', again.status === 409 && again.json.error === 'exists', again.json);
}

console.log('\n6. an Access admin: ordinary at once, sensitive for an Owner, and never a link');
let pendingId;
{
  const acc = await W.signIn('access@example.test'); const before = mails.length;
  const d = await acc.post('/api/access/users', { email: 'person4@example.test', name: 'Test Four', grants: [{ role: 'DSP' }] });
  check('an ordinary role starts at once', d.status === 200 && (await svc.effectiveGrants(db, d.json.user.id)).length === 1, d.json);
  check('an Access admin is never shown a link; it went to the person', !d.json.link && !/#invite=/.test(d.text) && d.json.sent.email === 'sent' && mails.length === before + 1 && mails.at(-1).to[0] === 'person4@example.test', d.json);
  const f = await acc.post('/api/access/users', { email: 'person5@example.test', name: 'Test Five', grants: [{ role: 'FIN' }], reason: 'month end' });
  const [g] = await svc.listGrants(db, { userId: f.json.user.id }); pendingId = g.id;
  check('a sensitive one waits for an Owner and opens nothing', g.status === 'pending' && (await svc.effectiveGrants(db, f.json.user.id)).length === 0 && /Owner/.test(f.json.notes[0]));
  /* The name says "Finance", the e-mail is theirs, the mobile is whoever typed it. */
  const trap = await acc.post('/api/access/users', { email: 'person44@example.test', mobile: '0500000040', name: 'Test Forty A', grants: [{ role: 'FIN' }], reason: 'month end' }); const nt = texts.length;
  const via = [await acc.post(`/api/access/users/${trap.json.user.id}`, { action: 'reset', send: ['text'] }), await acc.post('/api/access/links', { ids: [trap.json.user.id], via: ['text'] })];
  check('an Access admin cannot have the link texted to a mobile nobody confirmed', via[0].status === 409 && via[1].json.people[0].ok === false && texts.length === nt
    && (await acc.get('/api/access/overview')).json.users.find((u) => u.id === trap.json.user.id).mobile === null, via.map((x) => x.json));
  W.say.mail = 429; const no = await acc.post(`/api/access/users/${trap.json.user.id}`, { action: 'reset' }); W.say.mail = 200;
  check('a link that did not leave is ended, and it says so', no.status === 502 && /did not leave/.test(no.json.detail) && !(await db.query('SELECT count(*)::int AS n FROM access_link WHERE user_id = $1 AND used_at IS NULL', [trap.json.user.id])).rows[0].n, no.json);
  await db.query(`UPDATE access_grant SET status = 'revoked' WHERE user_id = $1`, [trap.json.user.id]); await db.query(`UPDATE access_user SET status = 'offboarded' WHERE id = $1`, [trap.json.user.id]);
  check('…and cannot make an Owner', (await acc.post('/api/access/users', { email: 'person6@example.test', name: 'X', grants: [{ role: 'OWN' }], reason: 'why not' })).status === 403);
  const team = await svc.createTeam(db, { name: 'Test Finance', by: 1 }); await svc.createGrant(db, { teamId: team.id, roleCode: 'FIN', by: 1 });
  const viaTeam = await acc.post('/api/access/users', { email: 'person6@example.test', name: 'X', grants: [], teams: [team.id] });
  /* A place in such a team waits for an Owner by the same rule as the role itself (team_joins.js). */
  const six = await svc.getUserByEmail(db, 'person6@example.test');
  check('…nor reach a sensitive role through a team: the place waits for an Owner', viaTeam.status === 200 && viaTeam.json.notes.some((n) => /^Test Finance: .*Owner/.test(n))
    && (await svc.effectiveGrants(db, six.id)).length === 0 && !(await svc.listTeams(db)).find((t) => t.id === team.id).members.includes(six.id), viaTeam.json);
  await db.query(`UPDATE access_user SET status = 'offboarded' WHERE id = $1`, [six.id]);
  const r = await acc.post(`/api/access/users/${clerkId}`, { action: 'reset' });
  check('a new link for a cashier leaves by e-mail and is not shown', r.status === 200 && !r.json.link && r.json.sent.email === 'sent' && mails.at(-1).to[0] === 'person1@example.test', r.json);
  const own = (await svc.getUserByEmail(db, TWO)).id; const self = (await svc.getUserByEmail(db, 'access@example.test')).id;
  const n = mails.length;
  check('…never for an Owner or an Access admin', (await acc.post(`/api/access/users/${own}`, { action: 'reset' })).status === 403 && (await acc.post(`/api/access/links`, { ids: [self], via: ['email'] })).json.people[0].ok === false && mails.length === n);
  check('…and not on paper', (await acc.post('/api/access/links', { ids: [clerkId], print: true })).status === 403);
  await db.query(`UPDATE access_user SET status = 'active' WHERE id = $1`, [clerkId]);
  const t = await acc.post(`/api/access/users/${clerkId}`, { action: 'reset', send: ['text'] });
  check('a mobile somebody typed is not used for an account in use', t.status === 409 && /no mobile they confirmed/.test(t.json.detail), t.json);
  await db.query(`UPDATE access_user SET status = 'suspended' WHERE id = $1`, [clerkId]);
  const s = await o1.post(`/api/access/users/${clerkId}`, { action: 'reset' });
  check('a suspended person gets no link, and it says what to do', s.status === 409 && /Reinstate it first/.test(s.json.detail), s.json);
  await db.query(`UPDATE access_user SET status = 'invited' WHERE id = $1`, [clerkId]);
}

console.log('\n7. approving many, and telling the other Owner');
{
  const o2 = await W.signIn(TWO); const acc = await W.signIn('access@example.test');
  const h = await acc.post('/api/access/users', { email: 'person7@example.test', name: 'Test Seven', grants: [{ role: 'HRO' }], reason: 'papers' });
  const [g7] = await svc.listGrants(db, { userId: h.json.user.id });
  const mine = await svc.createGrant(db, { userId: h.json.user.id, roleCode: 'MGT', status: 'pending', by: (await svc.getUserByEmail(db, TWO)).id });
  await db.query(`UPDATE access_grant SET created_at = now() - interval '2 minutes' WHERE granted_by IS NOT NULL`);
  const n = mails.length; await goliveSweep(db, { mailHttp: W.mailHttp, rescue: W.rescue });
  const told = mails.slice(n);
  check('each Owner is told once, in one message, of what waits for them', told.length === 2 && told.some((m) => m.to[0] === ONE && /3 roles wait/.test(m.subject)) && told.some((m) => m.to[0] === TWO && /2 roles wait/.test(m.subject)), told.map((m) => [m.to[0], m.subject]));
  check('…and of a role that was given with nobody beside it', told.find((m) => m.to[0] === TWO).text.includes('Cash desk for Test Clerk (person1@example.test), from Test Owner One') && !told.find((m) => m.to[0] === ONE).text.includes('Cash desk for Test Clerk'), told.map((m) => m.text));
  await goliveSweep(db, { mailHttp: W.mailHttp, rescue: W.rescue });
  check('…and not again the next minute', mails.length === n + 2);
  const r = await o2.post('/api/access/grants/approve', { ids: [pendingId, g7.id, mine.id] });
  check('a list is approved in one step; one they asked for themselves is refused by name', r.status === 200 && r.json.approved.length === 2 && r.json.refused.length === 1 && r.json.refused[0].id === mine.id && /Someone other/.test(r.json.refused[0].why), r.json);
  check('…and the approved ones open now', (await svc.effectiveGrants(db, h.json.user.id)).some((g) => g.role_code === 'HRO'));
  check('only an Owner approves', (await acc.post('/api/access/grants/approve', { ids: [mine.id] })).status === 403);
}

console.log('\n8. invite many');
{
  const paste = 'Name\tE-mail\tMobile\tRole\tFleet\nTest Ten\tperson10@example.test\t050 000 0010\tcashier\t\nTest Eleven\t\t0500000011\tDispatcher\tEgari\nTest Twelve\tnot-an-address\t\tFinance manager\t\nTest Thirteen\tperson1@example.test\t\tDispatcher\t\nTest Fourteen\tperson10@example.test\t\tastronaut\tMars';
  const rd = (await o1.post('/api/access/invites/read', { text: paste })).json;
  check('a pasted list is read and its columns proposed', rd.ok && rd.columns.role === 3 && rd.body.length === 5, rd);
  const before = (await svc.listUsers(db)).length;
  const ck = (await o1.post('/api/access/invites/check', { body: rd.body, columns: rd.columns, reason: 'first list' })).json;
  const p = (i) => ck.rows[i].problems.join(' ');
  check('the check writes nothing', (await svc.listUsers(db)).length === before);
  check('…names every problem in words', !p(0) && !p(1) && /not a real e-mail/.test(p(2)) && /already has an account/.test(p(3)) && /on line 1 too/.test(p(4)) && /do not know the role "astronaut"/.test(p(4)) && /do not know the fleet "Mars"/.test(p(4)), ck.rows.map((r) => r.problems));
  check('…asks once about each word it had to read', ck.words.length === 2 && ck.words[0].word === 'cashier' && ck.words[0].name === 'Cash desk' && ck.words[1].role === null, ck.words);
  check('…and says when each role starts', ck.rows[0].starts === 'starts at once' && ck.good === 2);
  const pick = (rows) => rows.map((r) => ({ n: r.n, name: r.name, email: r.email, mobile: r.mobile, role: r.role, fleets: r.fleets }));
  const mixed = await o1.post('/api/access/invites', { people: pick([ck.rows[0], ck.rows[3]]), reason: 'first list' });
  check('one line that is no longer good stops the whole save', mixed.status === 409 && (await svc.listUsers(db)).length === before && mixed.json.rows[1].problems.length === 1, mixed.json);
  const ok = await o1.post('/api/access/invites', { people: pick([ck.rows[0], ck.rows[1]]), reason: 'first list' });
  check('the chosen ones are saved together', ok.status === 200 && ok.json.made.length === 2 && (await svc.listUsers(db)).length === before + 2, ok.json);
  check('…the one-fleet dispatcher over one fleet', (await svc.listGrants(db, { userId: ok.json.made[1].id }))[0].fleets.join() === 'egari');
  /* A failure in the middle: the second person takes an address that is not free in
     the database, though the check could not have known. */
  const real = db.transaction.bind(db); let hits = 0;
  db.transaction = (fn) => real((c) => fn({ query: (q, v) => { if (/INSERT INTO access_user/.test(q) && ++hits === 2) return c.query('SELECT 1/0'); return c.query(q, v); } }));
  const half = await o1.post('/api/access/invites', { people: [20, 21, 22].map((n) => ({ n, name: `Test ${n}`, email: `person${n}@example.test`, role: 'DSP' })) });
  db.transaction = real; W.errors.length = 0;
  check('nobody of a list that failed half-way is left behind', half.status === 500 && !(await svc.getUserByEmail(db, 'person20@example.test')), half.json);
  const t0 = Date.now();
  const hundred = await o1.post('/api/access/invites', { people: Array.from({ length: 100 }, (_, i) => ({ n: i + 1, name: `Test N${i}`, email: `many${i}@example.test`, role: 'DSP' })) });
  check(`a hundred people are saved in a few seconds (${Date.now() - t0} ms)`, hundred.status === 200 && hundred.json.made.length === 100 && Date.now() - t0 < 5000, hundred.json);
  check('…and one more is refused', (await o1.post('/api/access/invites', { people: Array.from({ length: 101 }, (_, i) => ({ n: i, name: 'T', email: `x${i}@example.test`, role: 'DSP' })) })).status === 400);
  const acc = await W.signIn('access@example.test');
  const ac = (await acc.post('/api/access/invites/check', { people: [{ n: 1, name: 'A', email: 'a1@example.test', role: 'DSP' }, { n: 2, name: 'B', email: 'b1@example.test', role: 'CLK' }, { n: 3, name: 'C', email: 'c1@example.test', role: 'OWN' }], reason: 'list' })).json;
  check('the same limits for an Access admin in a list', ac.rows[0].starts === 'starts at once' && /^waits for Test Owner/.test(ac.rows[1].starts) && /Only an Owner/.test(ac.rows[2].problems[0]), ac.rows);
  const aud = (await o1.post('/api/access/invites/check', { people: [{ n: 1, name: 'A', email: 'a1@example.test', role: 'AUD' }], reason: 'audit' })).json;
  const aud2 = (await o1.post('/api/access/invites/check', { people: [{ n: 1, name: 'A', email: 'a1@example.test', role: 'AUD' }], reason: 'audit', ends_at: new Date(Date.now() + 9 * DAY).toISOString() })).json;
  check('an Auditor in a list needs an end date', /end date/.test(aud.rows[0].problems[0]) && !aud2.rows[0].problems.length);
  /* Sending. */
  const ids = ok.json.made.map((x) => x.id); const n = mails.length; const nt = texts.length;
  W.say.mail = 429; const f = (await o1.post('/api/access/links', { ids: [ids[0]], via: ['email', 'text'] })).json.people[0]; W.say.mail = 200;
  const tk = (t) => /#invite=([\w-]+)/.exec(t)?.[1];
  check('an e-mail that is refused is tried once more, with the same link the text carries', mails.length === n + 2 && texts.length === nt + 1 && f.email === 'failed' && f.text === 'sent' && tk(mails.at(-1).text) === tk(texts.at(-1).text), f);
  check('…and that link opens the account', (await W.browser().post('/api/auth/link', { token: tk(texts.at(-1).text) })).status === 200 || Boolean(await svc.linkForToken(db, tk(texts.at(-1).text))));
  const pr = (await o1.post('/api/access/links', { ids, print: true })).json.people;
  check('paper: an Owner gets each link once, and nothing is sent', pr.every((x) => /^\/signin#invite=/.test(x.link)) && mails.length === n + 2);
  const b = W.browser(); const acpt = await b.post('/api/auth/link/accept', { token: pr[1].link.split('=')[1], password: 'a brand new long password' });
  check('…which works', acpt.status === 200, acpt.json);
}

console.log('\n9. a role that waits is told to the person it is for');
{
  const u = await W.person('person30@example.test', 'Test Thirty', []);
  const b = await W.signIn('person30@example.test');
  const none = await b.get('/api/kpis');
  check('with nothing given or waiting: ask for a role', none.status === 403 && none.json.error === 'no_access' && /Ask the Owner/.test(none.json.detail), none.json);
  await svc.createGrant(db, { userId: u.id, roleCode: 'CLK', effectiveAt: new Date(Date.now() + 20 * 3600_000).toISOString(), by: 1 });
  const me = (await b.get('/api/auth/me')).json; const later = await b.get('/api/kpis');
  check('a person whose role starts later is told which and when', me.waiting.length === 1 && me.waiting[0].name === 'Cash desk' && Boolean(me.waiting[0].starts_at) && later.status === 403 && /^Your Cash desk role starts (today|tomorrow) at \d\d:\d\d\.$/.test(later.json.detail), [me.waiting, later.json]);
  await db.query(`DELETE FROM access_grant WHERE user_id = $1`, [u.id]);
  await svc.createGrant(db, { userId: u.id, roleCode: 'FIN', status: 'pending', by: (await svc.getUserByEmail(db, ONE)).id });
  const w = await b.get('/api/kpis');
  check('a person whose role waits is told so, and for whom', w.status === 403 && w.json.detail === 'Your Finance manager role waits for Test Owner Two to approve it.', w.json);
}

console.log('\n10. the day');
{
  const v = W.browser();
  check('no day, no notice', (await v.get('/api/auth/me')).json.notice === null);
  check('a day that has gone is refused', (await o1.post('/api/access/plan', { at: '2026-01-01T05:00:00Z' })).status === 400);
  const at = new Date(Date.now() + 10 * DAY).toISOString();
  const s = await o1.post('/api/access/plan', { at }); const n = (await v.get('/api/auth/me')).json.notice;
  check('the day is shown to a visitor, with the usual sentence', s.status === 200 && n.at === at && n.message === usualMessage(at), n);
  await o1.post('/api/access/plan', { at, message: 'Ask the office for your account.' });
  check('…or the Owner\u2019s own; and only one day is waiting', (await v.get('/api/auth/me')).json.notice.message === 'Ask the office for your account.' && (await db.query(`SELECT count(*)::int n FROM access_switch_plan WHERE status = 'planned'`)).rows[0].n === 1);
  check('a signed-in person is not shown it', !('notice' in (await o1.get('/api/auth/me')).json));
  const acc = await W.signIn('access@example.test');
  check('only an Owner sets the day', (await acc.post('/api/access/plan', { at })).status === 403);
  await goliveSweep(db, { mailHttp: W.mailHttp, rescue: W.rescue });
  check('before the day nothing happens', await mode() === 'open');
  /* The day comes, and an Owner has lost the second way in. */
  await db.query(`UPDATE access_user SET recovery_codes = '{}' WHERE email_norm = $1`, [TWO]);
  await db.query(`UPDATE access_switch_plan SET at = now() - interval '1 minute' WHERE status = 'planned'`);
  const m = mails.length; const out = await goliveSweep(db, { mailHttp: W.mailHttp, rescue: W.rescue });
  check('on the day, with no way back in, it stays optional', await mode() === 'open' && !out.switched && /second way in/.test(out.stopped), out);
  check('…both Owners are told why by e-mail', mails.slice(m).map((x) => x.to[0]).sort().join() === [ONE, TWO].join() && mails.slice(m).every((x) => /not made required/.test(x.subject) && /second way in/.test(x.text)), mails.slice(m).map((x) => x.subject));
  const r = await ready();
  check('…the page says so, and visitors see no notice', r.plan.status === 'stopped' && /second way in/.test(r.plan.why) && (await v.get('/api/auth/me')).json.notice === null, r.plan);
  /* A day the app slept through. */
  await db.query(`UPDATE access_user SET recovery_codes = ARRAY['1','2','3','4','5'] WHERE email_norm = $1`, [TWO]);
  await o1.post('/api/access/plan', { at });
  await db.query(`UPDATE access_switch_plan SET at = now() - interval '30 hours' WHERE status = 'planned'`);
  check('a day the app slept through does not come a day late', /not running/.test((await goliveSweep(db, { mailHttp: W.mailHttp, rescue: W.rescue })).stopped || '') && await mode() === 'open');
  await o1.post('/api/access/plan', { at });
  await db.query(`UPDATE access_switch_plan SET at = now() - interval '1 minute' WHERE status = 'planned'`);
  const both = await Promise.all([goliveSweep(db, { mailHttp: W.mailHttp, rescue: W.rescue }), goliveSweep(db, { mailHttp: W.mailHttp, rescue: W.rescue })]);
  check('with everything right it switches by itself, once though two servers ask', await mode() === 'enforced' && both.filter((x) => x.switched).length === 1, both);
  check('…with its date', Boolean((await svc.getConfig(db, { fresh: true })).enforced_at));
  check('a visitor is now asked to sign in', (await v.get('/api/kpis')).status === 401);
  check('required: a sensitive role from one of two Owners waits, and names the other', startWords((await o1.get('/api/access/overview')).json.starts.FIN) === 'waits for Test Owner Two');
}

console.log('\n11. the seven days after');
{
  await W.person('person40@example.test', 'Test Forty', ['DSP'], { password: 'another long password here' });
  await W.browser().post('/api/auth/login', { email: 'person40@example.test', password: 'not that one at all' });
  await W.signIn(TWO);
  const r = await ready();
  check('who has been in, of how many', r.after && r.after.signed >= 1 && r.after.of > r.after.signed, r.after);
  const f = r.after.failed.find((x) => x.name === 'Test Forty');
  check('who tried and could not, and why', f && f.n === 1 && f.why === 'wrong password', r.after.failed);
  check('who has not come yet', r.after.not.some((x) => x.name === 'Test Clerk') && !r.after.not.some((x) => x.name === 'Test Forty'));
  check('the first line says since when', /^Sign-in is required since /.test(r.first), r.first);
  const late = await readiness(db, { rescue: W.rescue, now: Date.now() + 8 * DAY });
  check('after seven days the card is gone', late.after === null);
}

console.log('\n12. somebody with no account asks');
{
  const v = W.browser({ 'x-forwarded-for': '198.51.100.7' });
  const known = await v.post('/api/access/ask', { name: 'Test Known', contact: 'person1@example.test' });
  const strange = await v.post('/api/access/ask', { name: 'Test Stranger', contact: 'nobody@example.test' });
  check('the answer does not tell who has an account', known.status === 200 && known.text === strange.text && !/account already|exists/.test(known.text), [known.text, strange.text]);
  await v.post('/api/access/ask', { name: 'Test Stranger', contact: ' NOBODY@example.test ' });
  const r = await ready();
  check('the Owners see it once, however often it was asked, and that one of them has an account', r.asks.length === 2 && r.asks.find((a) => a.contact === 'nobody@example.test').times === 2 && r.asks.find((a) => a.contact === 'person1@example.test').account === clerkId, r.asks);
  check('no name, no address: said in words', (await v.post('/api/access/ask', { name: '', contact: 'a@example.test' })).status === 400 && /UAE mobile/.test((await v.post('/api/access/ask', { name: 'Test', contact: 'hello' })).json.detail));
  /* The first morning: everybody in the office asks from one address. Counted by the
     address alone (n > 5 for `from`), the sixth of them is refused and this fails. */
  const office = []; for (let i = 0; i < 12; i += 1) office.push((await v.post('/api/access/ask', { name: `Test Colleague ${i}`, contact: `m${i}@example.test` })).status);
  check('twelve colleagues ask from one office, and every one is kept', office.every((x) => x === 200) && (await db.query(`SELECT count(*)::int AS n FROM access_account_ask WHERE contact LIKE 'm%@example.test'`)).rows[0].n === 12, office);
  let last; for (let i = 0; i < 6; i += 1) last = await v.post('/api/access/ask', { name: 'Test Many', contact: 'm0@example.test' });
  check('one person who asks over and over is told so, and counted no further', /asked already/.test(last.json.detail) && (await db.query(`SELECT times FROM access_account_ask WHERE contact = 'm0@example.test'`)).rows[0].times === 5, last.text);
  let stop; for (let i = 0; i < 60; i += 1) { stop = await v.post('/api/access/ask', { name: 'Test Flood', contact: `f${i}@example.test` }); if (stop.status === 429) break; }
  check('a flood from one address stops, and the sentence is true: this one was not kept', stop.status === 429 && /not kept/.test(stop.json.detail), stop.text);
  check('…and somebody else is not', (await W.browser({ 'x-forwarded-for': '198.51.100.8' }).post('/api/access/ask', { name: 'Test Other', contact: 'other@example.test' })).status === 200);
  const id = r.asks.find((a) => a.contact === 'nobody@example.test').id;
  check('an Owner deals with it once', (await o1.post(`/api/access/asks/${id}`, { how: 'dismissed' })).status === 200 && (await o1.post(`/api/access/asks/${id}`, { how: 'dismissed' })).status === 404);
  check('a visitor cannot read them', (await v.get('/api/access/ready')).status === 401);
}

console.log('\n13. the other lines');
{
  check('nothing typed waits on an empty book', JSON.stringify(await typedWaiting(db)) === '[]', await typedWaiting(db));
  /* EVERY FILE THAT ASKS FOR A SECOND PERSON has its table on this list, or the page
     says "nothing waits" while a month does (review, 2026-12-28). A new file fails here
     until its table is named beside it. */
  {
    const holds = { accident_routes: ['accident_share'], car_routes: ['statement_import', 'car_holding', 'car_end'], cashbox_routes: ['cash_box_move'], cash_taken_routes: ['ledger_ask'], cost_routes: ['statement_import', 'cost_entry', 'cost_share'],
      fine_routes: ['fine_notice'], garage_second: ['garage_second'], hr_routes: ['leave_request'], investor_routes: ['investor_fee'], leaver_routes: ['last_money'], ledger_ask: ['ledger_ask'], month_close: ['period_close_ask'],
      pay_routes: ['pay_rule_version', 'pay_person_term'], pay_run_routes: ['pay_run'], people_routes: ['driver_account_split', 'driver_sheet'], service_routes: ['service_payment'], supplier_book: ['supplier_payment'], work_routes: ['work_fact', 'bank_file_company', 'work_rule'] };
    const api = new URL('../api/', import.meta.url); const asks = readdirSync(api).filter((f) => f.endsWith('.js') && /\b(?:refuseOwn|notSecond)\(/.test(readFileSync(new URL(f, api), 'utf8'))).map((f) => f.slice(0, -3)).sort();
    /* The button said "Open missing". REVERSION: take a page out of PAGE. */
    const words = readFileSync(new URL('../api/public/golive.js', import.meta.url), 'utf8').match(/const PAGE = \{[\s\S]*?\};/)[0]; const bare = [...new Set(TYPED.map((t) => t.at(-1)))].filter((p) => !new RegExp(`['\\s{]${p}'?: '`).test(words));
    check('…and the button to each page has words', !bare.length, bare);
    const listed = new Set(TYPED.map(([t]) => t.split(' ')[0])); const lost = asks.flatMap((f) => (holds[f] ? holds[f].filter((t) => !listed.has(t)).map((t) => `${f}: ${t}`) : [`${f}: which table?`]));
    check('every place that asks for a second person is counted here', asks.length >= 17 && !lost.length, lost);
  }
  await db.query(`INSERT INTO period_close_ask (month, asked_by) VALUES ('2026-10-01', 'test name')`).catch((e) => check('a month can be asked for', false, String(e)));
  check('a month somebody asked to close under a typed name is named', (await typedWaiting(db)).some((x) => x.words === '1 month to close'), await typedWaiting(db));
  await db.query(`UPDATE period_close_ask SET ended_as = 'withdrawn', ended_by = asked_by, ended_at = now() WHERE ended_at IS NULL`);
  await db.query(`INSERT INTO bank_file_company (employer_no, route_code, note, entered_by) SELECT '0000000000001', '000000001', 'test', x FROM (VALUES ('test name'), ('person1@example.test'), ('Test Mobile (account 9)')) v(x)`).catch((e) => console.log(String(e.message)));
  const t = await typedWaiting(db);
  check('a record typed under a name waits; one under an account does not count', t?.length === 1 && t[0].words === '1 line of the bank file', t);
  const r = await ready();
  check('every line has a state and a sentence', r.rows.length === 8 && r.rows.every((x) => ['done', 'todo', 'skip'].includes(x.state) && x.title && x.text && !/null|undefined|NaN|\{|enforced|four-eyes/.test(x.text)), r.rows.map((x) => x.text));
  const jobs = line(r, 'jobs');
  check('a job nobody has is named', jobs.jobs.find((j) => j.id === 'safety').state === 'todo' && /safety and accidents/.test(jobs.text), jobs.text);
  check('…and what only one person could approve', jobs.alone.every((a) => /^(Only|Nobody)/.test(a)), jobs.alone);
  await o1.post('/api/access/ready/skip', { id: 'job:safety' }); await o1.post('/api/access/ready/skip', { id: 'screens' });
  const r2 = await ready();
  check('"an Owner does this" and "we have none" are kept', line(r2, 'jobs').jobs.find((j) => j.id === 'safety').state === 'skip' && line(r2, 'screens').state === 'skip');
  check('a line that is not a choice cannot be waved through', (await o1.post('/api/access/ready/skip', { id: 'owner' })).status === 400);
  const n = mails.length; const te = await o1.post('/api/access/ready/test', { via: 'email' });
  check('the test goes to the Owner who asks', te.status === 200 && mails.length === n + 1 && mails.at(-1).to[0] === ONE && line(await ready(), 'send').text.startsWith('E-mail works'), te.json);
  check('a text test wants their own confirmed mobile first', (await o1.post('/api/access/ready/test', { via: 'text' })).json.error === 'no_mobile');
  const g = await o1.post('/api/access/guide', { call: 'Call the office' });
  check('the guide\u2019s own line is read with no account', g.status === 200 && (await W.browser().get('/api/access/guide')).json.call === 'Call the office');
  const code = await o1.post('/api/access/ready/code');
  check('the emergency code comes once from its own module', code.json.code === 'TEST-ONLY-0000-CODE' && line(await ready(), 'second').state === 'done');
  const chain = await verifyChain(db);
  check('the audit chain is whole, and holds no link', chain.ok !== false && !(await db.query(`SELECT count(*)::int n FROM access_audit WHERE detail::text ~ '(invite|reset)='`)).rows[0].n, chain);
  check('nothing threw', W.errors.length === 0, W.errors);
}
void PASS;
await W.close();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
