/* THE TESLA KEY LIVES IN FLEETMIRROR AND ONE JOB MAY COLLECT IT
   (api/tesla_keeper_routes.js, bin/tesla-token.mjs keep).
   ══════════════════════════════════════════════════════════
   The only address in the product that gives out a stored secret, so most of
   this is refusals. A made-up GitHub signs with a real RSA key; the routes are
   the real ones on a real HTTP server; the store is a real Postgres (PGlite).
     1. our job gets the key, once, and it is written down;
     2. every statement that is not our job's is refused, each for the one
        thing wrong with it, and no refusal carries the key;
     3. a statement GitHub did not sign is refused whatever it says;
     4. the token comes back the same way, and rubbish is not stored;
     5. the job itself, as a process: statement, key, Tesla, token; it prints
        no value on success or on any failure;
     6. the names this file pins are the names the workflow has.
   Made-up keys only.
   REVERSIONS, run 2026-12-25: each line taken out of notOurJob fails its own
   check in 2; the signature check taken out of verifySigned fails 3; the
   single use taken out fails "a second time" in 1. 30 in all, each caught. */
import crypto from 'node:crypto';
import express from 'express';
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { teslaKeeperRoutes, KEEPER, GITHUB_ISSUER } from '../api/tesla_keeper_routes.js';
import { KEEPER_AUDIENCE, keep } from '../bin/tesla-token.mjs';
import { teslaBase, teslaRegion } from '../src/auth/tesla.js';

let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? (pass++, console.log(`  ✓ ${n}`)) : (fail++, console.log(`  ✗ ${n} ${x}`)); };

const ID = 'made-up-client-id-0001'; const SECRET = 'made-up.secret!val*ue$0002'; const TOKEN = 'made-up-access-token-value-0003';
const leaks = (t) => [ID, SECRET, TOKEN].filter((x) => String(t).includes(x)).length;

/* ── a made-up GitHub ───────────────────────────────────────────── */
const pair = () => crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const gh = pair(); const stranger = pair(); const KID = 'made-up-kid';
const jwks = { keys: [{ ...gh.publicKey.export({ format: 'jwk' }), kid: KID, use: 'sig', alg: 'RS256' }] };
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const sign = (claims, { key = gh.privateKey, header = {} } = {}) => {
  const input = `${b64({ typ: 'JWT', alg: 'RS256', kid: KID, ...header })}.${b64(claims)}`;
  return `${input}.${crypto.sign('sha256', Buffer.from(input), key).toString('base64url')}`;
};
let n = 0;
const claims = (over = {}) => {
  const t = Math.floor(Date.now() / 1000); const repository = 'someone/some-repo';
  return { iss: GITHUB_ISSUER, aud: KEEPER.audience, iat: t, nbf: t - 600, exp: t + 300, jti: `made-up-jti-${n += 1}`, sub: `repo:${repository}:ref:${KEEPER.ref}`,
    repository, repository_id: KEEPER.repository_id, repository_owner_id: KEEPER.repository_owner_id, ref: KEEPER.ref, ref_type: 'branch',
    workflow_ref: `${repository}/${KEEPER.workflow}@${KEEPER.ref}`, job_workflow_ref: `${repository}/${KEEPER.workflow}@${KEEPER.ref}`,
    event_name: 'schedule', runner_environment: 'github-hosted', run_id: '4242', ...over };
};

/* ── the real routes on a real server ──────────────────────────────── */
const pg = new PGlite();
await pg.query(`CREATE TABLE source_state (source TEXT NOT NULL, fleet_id TEXT NOT NULL DEFAULT '-', key TEXT NOT NULL, value TEXT,
  updated_at TIMESTAMPTZ DEFAULT now(), PRIMARY KEY (source, fleet_id, key))`);
const q = async (sql, p) => { if (noteFails > 0) { noteFails -= 1; throw new Error('made-up database trouble'); } return (await pg.query(sql, p)).rows; };
const store = { TESLA_CLIENT_ID: ID, TESLA_CLIENT_SECRET: SECRET };
const settings = { get: (k, d) => store[k] ?? d, setSetting: async (k, v) => { store[k] = v; }, loadSettings: async () => {} };
let ghUp = true; let noteFails = 0;
const http = async (url) => (ghUp && url === `${GITHUB_ISSUER}/.well-known/jwks` ? { status: 200, json: jwks } : { status: 503, json: null });
const wrap = (f) => (req, res) => Promise.resolve(f(req, res)).catch((e) => { res.status(500).json({ error: String(e.message) }); });
const told = []; // what the audit log is told (api/access/middleware.js publicNote)
const serve = async (opts = {}) => {
  const app = express(); app.use(express.json());
  app.use((_q, res, next) => { res.on('finish', () => { if (res.locals.audit && res.statusCode < 400) told.push(res.locals.audit); }); next(); });
  teslaKeeperRoutes(app, { q, wrap, http, settings, ...opts });
  const srv = app.listen(0, '127.0.0.1'); await new Promise((r) => { srv.once('listening', r); });
  return { base: `http://127.0.0.1:${srv.address().port}`, stop: () => new Promise((r) => { srv.close(r); }) };
};
const one = await serve();
const post = async (what, token, body = {}, base = one.base) => {
  const r = await fetch(`${base}/api/tesla/keeper/${what}`, { method: 'POST', body: JSON.stringify(body),
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) } });
  const text = await r.text(); let j = null; try { j = JSON.parse(text); } catch { /* not json */ }
  return { status: r.status, text, j, cache: r.headers.get('cache-control') };
};

console.log('\n1. our own job');
{
  const t = sign(claims()); const r = await post('key', t);
  check('gets the client id, the secret and the region', r.status === 200 && r.j.client_id === ID && r.j.client_secret === SECRET && r.j.region === 'eu', `${r.status} ${r.j?.error}`);
  check('and no cache may keep the answer', r.cache === 'no-store', r.cache);
  const row = (await q("SELECT value FROM source_state WHERE source = 'tesla' AND key = 'keeper'"))[0];
  const v = JSON.parse(row?.value || '{}');
  check('that the key was collected, when and by which run, is written down', !!v.key_at && v.key_run === '4242' && !leaks(row.value), row?.value);
  check('and the audit log is told that the key was read, never the key', told.at(-1)?.action === 'keeper.key' && !leaks(JSON.stringify(told)), told);
  const again = await post('key', t);
  check('the same statement a second time is refused', again.status === 403 && again.j.error === 'used' && !leaks(again.text), again.text);
  check('a run started by hand counts too', (await post('key', sign(claims({ event_name: 'workflow_dispatch' })))).status === 200);
}

console.log('\n2. a statement GitHub signed, but not for our job');
{
  const s = Math.floor(Date.now() / 1000); const repo = 'someone/some-repo';
  const bad = [
    ['another repository', { repository_id: '999' }, /repository_id/],
    ['a repository of another owner', { repository_owner_id: '999' }, /repository_id/],
    ['another branch', { ref: 'refs/heads/claude/other' }, /\(ref\)/],
    ['a pull request', { ref: 'refs/pull/7/merge', event_name: 'pull_request' }, /\(ref\)/],
    ['another workflow file', { workflow_ref: `${repo}/.github/workflows/ci.yml@${KEEPER.ref}` }, /\(workflow_ref\)/],
    ['our file on another branch', { workflow_ref: `${repo}/${KEEPER.workflow}@refs/heads/x` }, /\(workflow_ref\)/],
    ['steps from another workflow', { job_workflow_ref: `evil/repo/${KEEPER.workflow}@${KEEPER.ref}` }, /job_workflow_ref/],
    ['a push', { event_name: 'push' }, /event_name/],
    ['a pull request with the base\'s rights', { event_name: 'pull_request_target' }, /event_name/],
    ['somebody\'s own machine', { runner_environment: 'self-hosted' }, /runner_environment/],
    ['one made for another service', { aud: 'https://github.com/someone' }, /\(aud\)/],
    ['one for several services', { aud: [KEEPER.audience, 'other'] }, /\(aud\)/],
    ['another issuer', { iss: 'https://token.example.test' }, /issued by GitHub/],
    ['an expired one', { exp: s - 60 }, /\(exp\)/],
    ['one with no end', { exp: undefined }, /\(exp\)/],
    ['an old one with a long life', { iat: s - 3600, exp: s + 3600 }, /\(iat\)/],
    ['one from the future', { iat: s + 600 }, /\(iat\)/],
    ['one not valid yet', { nbf: s + 600 }, /\(nbf\)/],
    ['one with no number of its own', { jti: undefined }, /\(jti\)/],
  ];
  let leaked = 0;
  for (const [name, over, re] of bad) {
    const r = await post('key', sign(claims(over))); leaked += leaks(r.text);
    check(`${name}: refused, and why`, r.status === 403 && r.j.error === 'not_the_job' && re.test(r.j.detail), `${r.status} ${r.text}`);
  }
  const t = await post('token', sign(claims({ ref: 'refs/heads/x' })), { access_token: TOKEN, expires_in: 28800 }); leaked += leaks(t.text);
  check('and it may not store a token either', t.status === 403 && store.TESLA_ACCESS_TOKEN === undefined, t.text);
  check('no refusal carries the key', leaked === 0, String(leaked));
}

console.log('\n3. a statement GitHub did not sign');
{
  const good = sign(claims()); const [h, , sig] = good.split('.');
  const bad = [
    ['nothing at all', null], ['a word', 'made-up-word-made-up-word'],
    ['signed with another key', sign(claims(), { key: stranger.privateKey })],
    ['real, with the claims changed after', `${h}.${b64(claims({ run_id: '1' }))}.${sig}`],
    ['with no signature', `${b64({ alg: 'none', kid: KID })}.${b64(claims())}.`],
    ['signed with the public key as a password', (() => { const i = `${b64({ alg: 'HS256', kid: KID })}.${b64(claims())}`;
      return `${i}.${crypto.createHmac('sha256', gh.publicKey.export({ type: 'spki', format: 'pem' })).update(i).digest('base64url')}`; })()],
    ['naming a key GitHub does not publish', sign(claims(), { header: { kid: 'other' } })],
  ];
  for (const [name, t] of bad) {
    const r = await post('key', t);
    check(`${name}: refused`, r.status === 401 && r.j.error === 'not_the_job' && !leaks(r.text), `${r.status} ${r.text}`);
  }
  ghUp = false; const two = await serve(); const r = await post('key', sign(claims()), {}, two.base); ghUp = true; await two.stop();
  check('GitHub\'s keys cannot be read: nobody is let in, and it says that and not "refused"', r.status === 503 && r.j.error === 'github_keys' && !leaks(r.text), r.text);
}

console.log('\n4. the token comes back');
{
  const t0 = Date.now(); const r = await post('token', sign(claims({ run_id: '4243' })), { access_token: TOKEN, expires_in: 28800 });
  check('stored, with its end 8 hours away', r.status === 200 && r.j.ok === true && store.TESLA_ACCESS_TOKEN === TOKEN
    && Number(store.TESLA_ACCESS_EXPIRES) >= t0 + 28_800_000 && r.j.until === Number(store.TESLA_ACCESS_EXPIRES), r.text);
  check('and the answer does not repeat it', !leaks(r.text));
  const v = JSON.parse((await q("SELECT value FROM source_state WHERE source = 'tesla' AND key = 'keeper'"))[0].value);
  check('written down beside the last collection of the key, not over it', !!v.key_at && !!v.token_at && v.token_run === '4243', JSON.stringify(v));
  for (const [name, body] of [['nothing', {}], ['no end', { access_token: TOKEN }], ['a page of HTML', { access_token: '<html> Access Denied </html>', expires_in: 28800 }],
    ['a life of a year', { access_token: `${TOKEN}x`, expires_in: 31_536_000 }]]) {
    const b = await post('token', sign(claims()), body);
    check(`${name}: not stored`, b.status === 400 && store.TESLA_ACCESS_TOKEN === TOKEN, `${b.status} ${b.text}`);
  }
  /* The key for commands (Tesla control, 2026-12-29): beside the other, never in its place. */
  const jwt = (scp, x = 'a') => `e30.${Buffer.from(JSON.stringify({ scp, x })).toString('base64url')}.made-up-sign`;
  const can = jwt(['openid', 'vehicle_cmds']); const cannot = jwt(['openid', 'vehicle_device_data'], 'b');
  const two = await post('token', sign(claims()), { access_token: TOKEN, expires_in: 28800, command_token: can, command_expires_in: 28800 });
  check('a key for commands is stored apart, with its own end, and not repeated', two.status === 200 && two.j.commands === true && store.TESLA_COMMAND_TOKEN === can && store.TESLA_ACCESS_TOKEN === TOKEN && Number(store.TESLA_COMMAND_EXPIRES) >= t0 + 28_800_000 && !two.text.includes(can), two.text);
  const three = await post('token', sign(claims()), { access_token: TOKEN, expires_in: 28800, command_token: cannot, command_expires_in: 28800 });
  check('one Tesla left the right out of is not stored as if it could send', three.status === 200 && three.j.ok === true && three.j.commands === false && store.TESLA_COMMAND_TOKEN === can, three.text);
  const four = await post('token', sign(claims()), { access_token: TOKEN, expires_in: 28800 });
  check('an older job brings none: the readings still get their token', four.status === 200 && four.j.commands === undefined && store.TESLA_COMMAND_TOKEN === can, four.text);
  noteFails = 1; const nn = await post('token', sign(claims()), { access_token: TOKEN, expires_in: 28800 });
  check('stored, and the line about it could not be written: it says stored', nn.status === 200 && nn.j.ok === true, nn.text);
  const kept = store.TESLA_CLIENT_SECRET; delete store.TESLA_CLIENT_SECRET;
  const none = await post('key', sign(claims())); store.TESLA_CLIENT_SECRET = kept;
  check('no key saved: it says where to save one, and half a key is not given out', none.status === 409 && none.j.error === 'no_key' && /Settings, Tesla/.test(none.j.detail) && !leaks(none.text), none.text);
}

console.log('\n5. the job, as GitHub runs it');
{
  let tesla = { status: 200, body: { access_token: TOKEN, expires_in: 28800 } }; let over = {}; const asked = [];
  const world = createServer((req, res) => { let b = ''; req.on('data', (d) => { b += d; }); req.on('end', () => {
    const u = new URL(req.url, 'http://x'); asked.push({ path: u.pathname, auth: req.headers.authorization, aud: u.searchParams.get('audience'), b });
    const a = u.pathname === '/oidc' ? { status: 200, body: { value: sign(claims({ aud: u.searchParams.get('audience'), ...over })) } } : tesla;
    res.writeHead(a.status, { 'content-type': 'application/json' }); res.end(typeof a.body === 'string' ? a.body : JSON.stringify(a.body)); }); });
  await new Promise((r) => { world.listen(0, '127.0.0.1', r); });
  const at = `http://127.0.0.1:${world.address().port}`;
  const go = (env = {}) => new Promise((done) => {
    const p = spawn(process.execPath, [new URL('../bin/tesla-token.mjs', import.meta.url).pathname, 'keep'], { env: { PATH: process.env.PATH, GITHUB_ACTIONS: 'true',
      DASH_BASE: one.base, TESLA_AUTH_BASE: `${at}/oauth2/v3`, ACTIONS_ID_TOKEN_REQUEST_URL: `${at}/oidc?api-version=2`, ACTIONS_ID_TOKEN_REQUEST_TOKEN: 'made-up-runner-pass', ...env } });
    let out = ''; p.stdout.on('data', (d) => { out += d; }); p.stderr.on('data', (d) => { out += d; }); p.on('close', (c) => done({ code: c, out }));
  });
  /* GitHub never prints a line that is a masking command; everybody can read
     every other line. */
  const seen = (out) => out.split('\n').filter((l) => !l.startsWith('::add-mask::')).join('\n');
  delete store.TESLA_ACCESS_TOKEN;
  const ok = await go();
  check('it ends 0 and FleetMirror holds the token', ok.code === 0 && store.TESLA_ACCESS_TOKEN === TOKEN, ok.out.slice(0, 300));
  const f = new URLSearchParams(asked.find((a) => a.path.endsWith('/token')).b);
  const scopes = asked.filter((a) => a.path.endsWith('/token')).map((a) => new URLSearchParams(a.b).get('scope'));
  check('and a second time, on its own, for a key that can send commands', scopes.length === 2 && scopes[1] === 'openid vehicle_device_data vehicle_location vehicle_cmds vehicle_charging_cmds' && /key for commands was not stored/.test(ok.out), scopes.join(' | '));
  check('Tesla was asked with the key FleetMirror holds, for the three scopes', f.get('client_id') === ID && f.get('client_secret') === SECRET && f.get('scope') === 'openid vehicle_device_data vehicle_location');
  check('GitHub was asked for a statement made for this and nothing else', asked[0].aud === KEEPER.audience && KEEPER_AUDIENCE === KEEPER.audience && asked[0].auth === 'Bearer made-up-runner-pass');
  check('the secret, the id, the token and both statements are each masked first', [SECRET, ID, TOKEN].every((x) => ok.out.includes(`::add-mask::${x}\n`))
    && (ok.out.match(/^::add-mask::eyJ/gm) || []).length === 2);
  check('no line anybody can read holds one of them', !leaks(seen(ok.out)) && !/eyJ/.test(seen(ok.out)) && /good for about 8 hours/.test(ok.out), seen(ok.out));

  tesla = { status: 401, body: { error: 'invalid_client', error_description: `${ID} ${SECRET}` } }; const no = await go();
  check('Tesla refuses the key: it ends 1, in words, without it', no.code === 1 && /client id or secret is wrong/.test(no.out) && !leaks(seen(no.out)), seen(no.out));
  /* The database is away for a moment when the key is asked for: the second try
     must bring a statement of its own, or it is refused as used. */
  tesla = { status: 200, body: { access_token: TOKEN, expires_in: 28800 } }; const before = asked.length; noteFails = 1;
  const re = await go();
  check('one lost answer: it tries again with a new statement and ends 0', re.code === 0 && asked.slice(before).filter((a) => a.path === '/oidc').length === 3
    && !/used already/.test(re.out), seen(re.out));
  over = { ref: 'refs/heads/x' }; const br = await go(); over = {};
  check('run from another branch: it ends 1 with FleetMirror\'s reason', br.code === 1 && /not from the production branch/.test(br.out) && !leaks(br.out), br.out);
  const id = store.TESLA_CLIENT_ID; delete store.TESLA_CLIENT_ID; const none = await go(); store.TESLA_CLIENT_ID = id;
  check('no key saved yet: green, with a notice saying where to save it', none.code === 0 && /::notice[^\n]*FleetMirror \(Settings, Tesla\)/.test(none.out), none.out);
  const lap = await go({ ACTIONS_ID_TOKEN_REQUEST_URL: '' });
  check('without GitHub\'s proof it asks nobody and says what is missing', lap.code === 1 && /id-token: write/.test(lap.out), lap.out);
  await new Promise((r) => { world.close(r); });

  /* The region is part of an address our token is sent to. The review of
     2026-12-25 saved one with somebody else's address in it, and the token went
     there. */
  const odd = 'x@somebody.example/#'; process.env.TESLA_REGION = odd;
  const mine = [teslaRegion(), teslaBase(), teslaBase(odd)]; process.env.TESLA_REGION = 'NA'; const na = teslaBase(); delete process.env.TESLA_REGION;
  check('a region that is not one of Tesla\'s three never becomes part of an address', mine.join(' ') === 'eu https://fleet-api.prd.eu.vn.cloud.tesla.com https://fleet-api.prd.eu.vn.cloud.tesla.com'
    && na === 'https://fleet-api.prd.na.vn.cloud.tesla.com', `${mine.join(' ')} ${na}`);
  const sent = []; const fake = async (u, o) => { sent.push(String(o?.body || '')); const b = String(u).includes('oidc') ? { value: 'a.b.c' }
    : String(u).endsWith('/key') ? { client_id: ID, client_secret: SECRET, region: odd } : String(u).endsWith('/keeper/token') ? { ok: true, until: 1 } : { access_token: TOKEN, expires_in: 28800 };
    return { status: 200, text: async () => JSON.stringify(b) }; };
  await keep({ env: { ACTIONS_ID_TOKEN_REQUEST_URL: 'https://gh.example.test/oidc', ACTIONS_ID_TOKEN_REQUEST_TOKEN: 'x' }, fetchImpl: fake, sleep: async () => {}, base: 'https://dash.example.test', host: 'https://auth.example.test', say: () => {} });
  check('and the job does not take one from FleetMirror\'s answer either', sent.some((b) => b.includes('fleet-api.prd.eu.vn')) && !sent.some((b) => b.includes('somebody')));

  const said = []; let e = null; const old = async (u) => (String(u).includes('oidc') ? { status: 200, text: async () => JSON.stringify({ value: 'a.b.c' }) } : { status: 404, text: async () => `{"error":"${SECRET}"}` });
  try { await keep({ env: { ACTIONS_ID_TOKEN_REQUEST_URL: 'https://gh.example.test/oidc', ACTIONS_ID_TOKEN_REQUEST_TOKEN: 'x' }, fetchImpl: old, sleep: async () => {}, base: 'https://dash.example.test', host: 'https://auth.example.test', say: (m) => said.push(m) }); } catch (x) { e = x.message; }
  check('a FleetMirror older than the job is said to be that', /does not have this address yet/.test(e || '') && !leaks(e + said.join()), e);
}

console.log('\n6. the names pinned here are the workflow\'s own');
{
  const y = readFileSync(new URL(`../../${KEEPER.workflow}`, import.meta.url), 'utf8');
  check('the file FleetMirror trusts exists and runs this job', /tesla-token\.mjs keep/.test(y));
  const ci = readFileSync(new URL('../../.github/workflows/ci.yml', import.meta.url), 'utf8');
  check('the branch is the one production builds from', ci.includes(KEEPER.ref.replace('refs/heads/', '')), KEEPER.ref);
  check('the events are the two the workflow has', KEEPER.events.every((x) => new RegExp(`^ {2}${x}:`, 'm').test(y)));
  const m = JSON.parse(readFileSync(new URL('../api/access/manifest.json', import.meta.url), 'utf8')).filter((r) => r.path.startsWith('/api/tesla/keeper/'));
  check('both addresses are declared, and open to a caller with no account once sign-in is required', m.length === 2 && m.every((r) => r.method === 'POST' && r.public === true && r.subject === 'CRED'));
}

await one.stop(); await pg.close();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
