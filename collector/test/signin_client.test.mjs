/* SIGN-IN, FROM THE PAGE'S SIDE: WHAT THE SERVER SAYS TO IT.
   ═════════════════════════════════════════════════════════════════════════
   The ULM audit of 2026-12-28 pressed every button as every role and read what
   came back. A half of what stopped people was the server's answer to the page:
   the bank's file asked the accountant's own click for a header no link can
   carry; a receipt opened in the morning was a page of computer text; two people
   with one role shared one offline copy; Settings asked the Connections admin for
   a token nobody had given them; the address that makes the Tesla link could not
   be opened by anybody. The other half is the page's and is driven in
   signin_client_browser.test.mjs.

   THE WALK (part 5). Every address that can answer "confirm it is you" is found
   from the manifest, from the gate's own list of actions and from the handlers'
   source, so a new one joins by itself. For each: the server really asks; the
   guard does not leave it out; and every page that names it sends it through
   fetch(), under a shell that has installed the guard, never as a plain link, a
   form's action or a request the guard cannot see.

   TAKEN OUT, AND SEEN TO FAIL (2026-12-28), each alone:
     · middleware.js isDownload → false: "the bank's file opens from a plain link";
     · middleware.js, the `opened` wrapper: "…in a sentence, as a page";
     · middleware.js scopeOf without the person: "two people of one role…";
     · middleware.js, the 503 of identify's catch: "a database that does not answer…";
     · server.js admin-mode, the signed-in branch: "Settings is told…";
     · tesla_routes.js back to app.get: "the Tesla link…";
     · access.js DOOR widened to all of /api/auth/: "the guard answers for every…";
     · one page given an <a href="/api/settings/paste">: "no page reaches…".
   And on 2026-12-29:
     · middleware.js resolveSession, the count taken after the reads: "the next
       request is signed out…". */
import { readFileSync, readdirSync } from 'node:fs';
import { bootCompany, agent, signedInAs, PW, svc } from './signin_company.mjs';
import { STEPUP_CAPS } from '../api/access/middleware.js';
import { allEntries } from '../api/access/manifest.js';

let pass = 0, fail = 0;
const check = (name, ok, extra = '') => { if (ok) { pass++; console.log(`  ✓ ${name}`); } else { fail++; console.log(`  ✗ ${name} ${extra}`); } };
const C = await bootCompany();
const { base, people, owner, mode, longAgo } = C;
const clerk = await signedInAs(base, people.CLK.email, '10.0.0.2');
const fin = await signedInAs(base, people.FIN.email, '10.0.0.3');
const hr = await signedInAs(base, people.HRO.email, '10.0.0.4');
const con = await signedInAs(base, people.CON.email, '10.0.0.5');
const nobody = () => agent(base, '10.0.0.77');
const short = (r) => `${r.status} ${r.headers.location || ''} ${r.text.replace(/\s+/g, ' ').slice(0, 200)}`;
const BANK = '/api/pay/bank-file/text?id=1';

console.log('\n1 · signing in is optional: a visitor meets what they always met');
{
  const v = nobody();
  let r = await v.open('/api/kpis');
  check('a visitor opening an address gets the answer itself', r.status === 200 && r.j && !r.headers['x-fm-scope'], short(r));
  r = await v.get('/api/admin-mode');
  check('…and Settings is told about the token, as before', r.status === 200 && 'you_are_admin' in r.j && r.j.by !== 'signin', short(r));
  r = await v.open('/api/no-such-address');
  check('…and an error is still the plain answer', !/could not be opened/.test(r.text), short(r));
}

console.log('\n2 · Settings and the logins, signed in');
{
  for (const [who, A] of [['the Connections admin', con], ['the Owner', owner]]) {
    const r = await A.get('/api/admin-mode');
    check(`Settings is told that ${who} works by their role, not by a token`, r.j?.by === 'signin' && r.j.you_are_admin === true && !/token/i.test(r.j.detail), short(r));
  }
  let r = await clerk.get('/api/admin-mode');
  check('…and that a cash desk may not change a login', r.status === 403 || r.j?.you_are_admin === false, short(r));
  for (const [who, A] of [['the Connections admin', con], ['the Owner', owner]]) {
    await longAgo();
    r = await A.put('/api/settings', { uber_client_id: 'made-up-id' });
    check(`saving a login asks ${who} to confirm`, r.status === 403 && r.j.error === 'stepup', short(r));
    const { rows: [u] } = await C.db.query('SELECT totp_enabled FROM access_user WHERE email=$1', [A === con ? people.CON.email : people.OWN.email]).catch(() => ({ rows: [{}] }));
    if (A === con) {
      r = await A.post('/api/auth/stepup', { password: PW });
      check('…confirming it works', r.status === 200, short(r));
    } else { await C.db.query('UPDATE access_session SET stepup_at = now()'); (await import('../api/access/service.js')).bumpAccess(); }
    r = await A.put('/api/settings', { uber_client_id: 'made-up-id' });
    check('…and the same request saves it, with no token sent', r.status === 200, `${short(r)} ${JSON.stringify(u)}`);
    r = await A.post('/api/settings/paste', { text: 'nothing readable here' });
    check('…pasting one is judged by its content, not by a token', r.status !== 401 && r.j?.error !== 'stepup', short(r));
    r = await A.post('/api/settings/trigger', { mode: 'incremental' });
    check('…"Collect latest now" is queued, or says in words that it already is', [200, 202].includes(r.status) || (r.status === 409 && /already waiting to run/.test(r.j.detail)), short(r));
    r = await A.post('/api/settings/trigger', { mode: 'tesla' });
    check('…and so is reading Tesla', [200, 202, 409].includes(r.status) && r.j?.error !== 'unauthorized', short(r));
    r = await A.post('/api/tesla/connect');
    check('…the Tesla link is made by a press, and says what is missing in words', r.status === 400 && r.j.error === 'not_set' && /client ID/.test(r.j.detail), short(r));
    r = await A.get('/api/tesla/connect');
    check('…and never by opening an address, which changes nothing', r.status === 404 || r.status === 403, short(r));
  }
  r = await con.post('/api/settings/trigger', { mode: 'analyst' });
  check('the analyst is not the Connections admin’s, and the sentence says whose', r.status === 403 && / /.test(r.j.detail || ''), short(r));
}

console.log('\n3 · the HR list, as the HR officer');
{
  await longAgo();
  let r = await hr.post('/api/hr-roster/preview?filename=x.xlsx', Buffer.from('not a workbook'), { headers: { 'content-type': 'application/octet-stream' } });
  check('reading the file asks to confirm', r.status === 403 && r.j.error === 'stepup', short(r));
  await hr.post('/api/auth/stepup', { password: PW });
  r = await hr.post('/api/hr-roster/preview?filename=x.xlsx', Buffer.from('not a workbook'), { headers: { 'content-type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' } });
  check('…and after that the file is judged, with a reason in words', r.j && r.status !== 401 && r.j.error !== 'stepup' && (r.j.refusals || []).some((s) => / /.test(s)), short(r));
}

console.log('\n4 · files and pictures');
await mode('enforced');
{
  /* It holds whole account numbers, so it asks who is there first (ULM audit r18). */
  await C.db.query('UPDATE access_session SET stepup_at = NULL');
  let r = await fin.get(BANK, { csrf: false });
  check('the bank’s file asks to confirm it is them', r.status === 403 && r.j?.error === 'stepup', short(r));
  await fin.post('/api/auth/stepup', { password: PW });
  r = await fin.open(BANK);
  check('the bank’s file opens from a plain link', r.status === 404 && /could not be opened/.test(r.text), short(r));
  check('…and what is not there is said in a sentence, as a page', /text\/html/.test(r.headers['content-type']) && !/[{}]"/.test(r.text) && !/"error"/.test(r.text), short(r));
  r = await fin.get(BANK, { csrf: false });
  check('…the page’s own request still gets the answer it reads', r.j?.error && r.status === 404, short(r));
  r = await clerk.open(BANK);
  check('the header is the only thing dropped: another role is still refused', r.status === 403 && !/could not find|no such/i.test(r.text), short(r));
  r = await fin.post('/api/ledger/entry', { dry_run: true }, { csrf: false });
  check('…and a change still needs it', r.status === 403 && r.j.error === 'csrf', short(r));
  const files = ['/api/ledger/receipt/ab12', '/api/export/trips.csv', BANK, '/api/picture/car/ab12'];
  for (const f of files) {
    r = await nobody().open(f);
    const back = new URL(r.headers.location || '/', base).searchParams;
    check(`${f} opened by nobody leads to the sign-in page and back`, r.status === 302 && /^\/signin\?/.test(r.headers.location) && back.get('why') === 'required' && new URL(back.get('back'), base).searchParams.get('file') === f, short(r));
  }
  const gone = nobody(); gone.jar.fm_sid = 'a-session-that-ended';
  r = await gone.open(files[0]);
  check('"your session ended" is said only to a browser that had one', new URL(r.headers.location, base).searchParams.get('why') === 'expired', short(r));
  r = await nobody().get(files[0]);
  check('…while a request of the page’s own gets the plain 401', r.status === 401 && r.j.error === 'signin', short(r));
  const src = readFileSync(new URL('../api/public/access.js', import.meta.url), 'utf8');
  const list = new RegExp(src.match(/^const FILE = \/(.+)\/;$/m)[1]);
  check('…and the page will open every one of them, and nothing else of the API', files.every((f) => list.test(f.split('?')[0])) && !list.test('/api/kpis') && !list.test('/api/auth/logout') && !list.test('/api/settings'), String(list));
}

console.log('\n5 · what a browser may keep, and for whom');
{
  const fin2id = (await C.db.query(`INSERT INTO access_user (email, email_norm, name, status, password_hash, password_changed_at) SELECT 'fin2@example.test','fin2@example.test','Made-up Second',status,password_hash,now() FROM access_user WHERE email=$1 RETURNING id`, [people.FIN.email])).rows[0].id;
  await C.db.query("INSERT INTO access_grant (user_id, role_code, reason) VALUES ($1,'FIN','office staff')", [fin2id]);
  (await import('../api/access/service.js')).bumpAccess();
  const fin2 = await signedInAs(base, 'fin2@example.test', '10.0.0.6');
  const a = await fin.get('/api/finance'); const b = await fin2.get('/api/finance');
  check('two people of one role do not share one kept copy', a.headers['x-fm-scope'] && b.headers['x-fm-scope'] && a.headers['x-fm-scope'] !== b.headers['x-fm-scope'], `${a.headers['x-fm-scope']} ${b.headers['x-fm-scope']}`);
  const t = Number(a.headers['x-fm-until']) - Date.now();
  check('…and the browser is told how long this session can live', t > 60_000 && t <= 31 * 86400_000, String(t));
  const v = await nobody().get('/api/kpis');
  check('a reader who is not signed in is marked so, and nothing is said until when', v.headers['x-fm-scope'] === 'signed-out' && !v.headers['x-fm-until'], short(v));
}

console.log('\n6 · the server cannot tell who is here');
{
  const q = C.db.query.bind(C.db);
  C.db.query = (t, p) => (/FROM access_session/.test(t) ? Promise.reject(new Error('the database is not answering')) : q(t, p));
  (await import('../api/access/service.js')).bumpAccess();
  const r = await fin.get('/api/finance');
  C.db.query = q;
  (await import('../api/access/service.js')).bumpAccess();
  check('a database that does not answer is said to be that, and nobody is told to sign in', r.status === 503 && r.j?.error === 'try_again' && / /.test(r.j.detail), short(r));
  check('…and the page’s kept figures are left alone', r.headers['x-fm-scope'] !== 'signed-out', r.headers['x-fm-scope']);
}

/* The full run of 2026-12-29 saw it once in the browser suite (signin_client_browser,
   "each goes on after it": three changes just after a session ended, and one was
   answered as if it had not). Here it is made to happen every time: the session ends
   between the server reading it and the server keeping what it read. */
console.log('\n6b · a session that ends while a request is being answered');
{
  const gone = await signedInAs(base, people.CON.email, '10.0.0.6');
  const q = C.db.query.bind(C.db); let held = 0;
  svc.bumpAccess();
  C.db.query = async (t, p) => {
    const r = await q(t, p);
    if (!held && /FROM access_session s WHERE s\.id/.test(t)) {
      held += 1;
      await q('UPDATE access_session SET revoked_at = now() WHERE id = $1', [p[0]]); svc.bumpAccess();
    }
    return r;
  };
  await gone.get('/api/admin-mode');
  C.db.query = q;
  const r = await gone.get('/api/admin-mode');
  check('the next request is signed out, not answered from what was read before the end', held === 1 && r.status === 401, `${held} ${short(r)}`);
}

console.log('\n7 · THE WALK: every action the server asks a confirmation for');
{
  const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
  const manifest = allEntries();
  const capsOf = (e) => [e.cap, ...(e.capAny || []), ...(e.fourEyes ? [e.fourEyes.commit, e.fourEyes.propose] : []), ...(e.capBy ? [...Object.values(e.capBy.map), e.capBy.default] : [])];
  /* capAny opens the same change to other roles and never makes it ask: the gate judges the entry's own action. */
  const gate = manifest.filter((e) => e.stepup || capsOf({ ...e, capAny: [] }).some((c) => STEPUP_CAPS.has(c)));
  const asks = new Map(gate.map((e) => [`${e.method} ${e.path}`, 'gate']));
  const mw = read('api/access/middleware.js');
  for (const p of mw.match(/cap === 'cash\.record' && \[([^\]]+)\]/)[1].match(/\/api\/[\w/-]+/g)) asks.set(`POST ${p}`, 'amount');
  /* The handlers that ask by themselves: found in the source, route by route. */
  for (const f of ['api', 'api/access'].flatMap((d) => readdirSync(new URL(`../${d}`, import.meta.url)).filter((n) => n.endsWith('.js')).map((n) => `${d}/${n}`))) {
    const s = read(f); const at = [...s.matchAll(/\bapp\.(get|post|put|patch|delete)\(\s*'([^']+)'/g)];
    at.forEach((m, i) => { if (/stepup: true \}|!stepupFresh\(/.test(s.slice(m.index, at[i + 1]?.index ?? s.length))) asks.set(`${m[1].toUpperCase()} ${m[2]}`, asks.get(`${m[1].toUpperCase()} ${m[2]}`) || 'handler'); });
  }
  check(`the walk finds them (${asks.size})`, asks.size >= 24 && asks.has('PUT /api/settings') && asks.has('POST /api/hr-roster/commit') && asks.has('POST /api/access/grants') && asks.has('POST /api/ledger/entry'), [...asks.keys()].join(', '));

  /* 7a. The gate really asks, whoever holds it: the Owner holds every action. */
  await longAgo();
  const quiet = [];
  for (const [k, how] of asks) {
    if (how !== 'gate') continue;
    const [m, p] = k.split(' ');
    const e = manifest.find((x) => x.method === m && x.path === p);
    const r = await owner.call(m, p.replace(/:\w+/g, '1'), e.fourEyes ? { [e.fourEyes.dryRunField || 'x']: false, proposal: 1 } : {});
    if (r.status !== 403 || r.j?.error !== 'stepup') quiet.push(`${k}: ${short(r)}`);
  }
  check('…and each one of the gate’s is really asked', !quiet.length, quiet.join(' | '));

  /* 7b. The guard answers for all of them. */
  const door = new RegExp(read('api/public/access.js').match(/^const DOOR = \/(.+)\/;$/m)[1]);
  const left = [...asks.keys()].map((k) => k.split(' ')[1]).filter((p) => door.test(p.replace(/:\w+/g, '1')) && !/^\/api\/auth\/((passkey\/)?stepup|login\/code$)/.test(p)); // the code of a sign-in IS the confirmation
  check('the guard answers for every one of them', !left.length, left.join(' '));

  /* 7c. Every page that names one of them sends it where the guard can see it. */
  const pages = ['', 'm/'].flatMap((d) => readdirSync(new URL(`../api/public/${d}`, import.meta.url)).filter((n) => /\.(js|html)$/.test(n)).map((n) => `${d}${n}`)).filter((n) => n !== 'sw.js');
  const src = Object.fromEntries(pages.map((n) => [n, read(`api/public/${n}`)]));
  const hidden = []; const unnamed = [];
  /* A link to one of these is fetched by access.js (ASKED), where the guard sees it. */
  const asked = new RegExp(read('api/public/access.js').match(/^const ASKED = \/(.+)\/;$/m)[1]);
  for (const [k] of asks) {
    const p = k.split(' ')[1]; const stem = p.split('/:')[0];
    const esc = stem.replace(/[/-]/g, '\\$&');
    const names = new RegExp(`['"\`]${esc}(?=['"\`/?$])`);
    const users = pages.filter((n) => names.test(src[n]));
    if (!users.length) unnamed.push(p);
    if (asked.test(p)) continue;
    for (const n of users) if (new RegExp(`(?:href|action|src)\\s*=\\s*\\\\?["'\`]${esc}|(?:open|assign|replace|sendBeacon)\\(\\s*['"\`]${esc}|location(?:\\.href)?\\s*=\\s*['"\`]${esc}`).test(src[n])) hidden.push(`${n}: ${p}`);
  }
  check('no page reaches one of them by a link, a form’s action or a beacon', !hidden.length, hidden.join(' | '));
  check('…each has a page that asks for it', !unnamed.length, unnamed.join(' '));
  const other = pages.filter((n) => /XMLHttpRequest|sendBeacon\(/.test(src[n]));
  check('…no page has a way of sending that the guard cannot see', !other.length, other.join(' '));
  const shells = ['app.js', 'm/app.js'];
  check('…and both shells install the guard, before anything is asked', shells.every((n) => /^installFetchGuard\(\);/m.test(src[n])
    && src[n].search(/^installFetchGuard\(\);/m) < (src[n].search(/^\s*(await )?loadWho\(\)/m) + 1 || Infinity)), '');
  /* A form that answers for itself would ask twice. */
  const twice = pages.filter((n) => !/^(access|signin|signin_methods|signin_box)\.js$/.test(n) && /===? ?'stepup'/.test(src[n]));
  check('…and no page answers the question a second time', !twice.length, twice.join(' '));
}
await C.close();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
