/* THE TESLA TOKEN: asked for on GitHub, stored with the dashboard, used here.
   ═══════════════════════════════════════════════════════════════════════════
   Measured 2026-12-25: Tesla's sign-in refuses production's network, its data
   address does not. So a GitHub job asks (bin/tesla-token.mjs mint, run by
   .github/workflows/tesla-token.yml) and production only uses the answer
   (src/auth/tesla.js accessToken). The repository and its job logs are public.
   What is pinned:
     1. what mint sends: client_credentials, the three scopes this key has and
        no more, the key in the body, the admin header only when one is set;
     2. what it writes: the token and its end, together, and nothing else;
     3. it says neither the token nor the secret, on success or on any failure,
        even when Tesla or the dashboard echoes them back;
     4. it fails loudly: exit 1, a sentence a person can act on;
     5. a stored token works with no refresh token and no client id here, and
        an expired one says so instead of "nobody has approved this";
     6. the workflow: every 4 hours and by hand, never on a pull request, read
        permission only, green with a notice while the secrets are missing.
   Made-up keys only.
   REVERSIONS, run 2026-12-25: `if (held)` back to `if (held && refresh)` in
   accessToken fails "an expired one says it expired"; quoting Tesla's answer
   in mint's refusal fails "no failure repeats the secret". */
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';

let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? (pass++, console.log(`  ✓ ${n}`)) : (fail++, console.log(`  ✗ ${n} ${x}`)); };

const ID = 'made-up-client-id-0001'; const SECRET = 'made-up-secret-value-0002'; const TOKEN = 'made-up-access-token-value-0003';
const { mint, MINT_SCOPE } = await import('../bin/tesla-token.mjs');

/* ── a fake Tesla and a fake dashboard behind one fetch ─────────────────── */
const world = ({ tesla = { status: 200, body: { access_token: TOKEN, expires_in: 28800 } }, dash = null } = {}) => {
  const calls = [];
  const fetchImpl = async (url, opts) => {
    calls.push({ url: String(url), ...opts });
    const a = String(url).endsWith('/token') ? tesla
      : dash || { status: 200, body: { ok: true, updated: Object.keys(JSON.parse(opts.body)).map((k) => `${k}:set`) } };
    if (a.throw) throw a.throw;
    return { status: a.status, text: async () => (typeof a.body === 'string' ? a.body : JSON.stringify(a.body)) };
  };
  return { calls, fetchImpl };
};
const run = async (w, env = {}) => {
  const said = [];
  try {
    const r = await mint({ env: { TESLA_CLIENT_ID: ID, TESLA_CLIENT_SECRET: SECRET, ...env }, fetchImpl: w.fetchImpl,
      now: () => 1_800_000_000_000, sleep: async () => {}, base: 'https://dash.example.test', host: 'https://auth.example.test/oauth2/v3', say: (m) => said.push(m) });
    return { r, said: said.join('\n') };
  } catch (e) { return { err: String(e.message), said: said.join('\n') }; }
};
const leaks = (t) => [ID, SECRET, TOKEN].filter((x) => String(t).includes(x));

console.log('\n1. what it asks Tesla, and what it stores');
{
  const w = world(); const { r, said, err } = await run(w);
  const [t, p] = w.calls; const f = new URLSearchParams(t.body);
  check('one request to the sign-in and one to the dashboard', w.calls.length === 2 && !err, err || String(w.calls.length));
  check('it asks as the business key: client_credentials with the id and secret in the body',
    t.method === 'POST' && t.url === 'https://auth.example.test/oauth2/v3/token' && f.get('grant_type') === 'client_credentials'
    && f.get('client_id') === ID && f.get('client_secret') === SECRET, t.url);
  check('the scopes are exactly the three this key has', f.get('scope') === 'openid vehicle_device_data vehicle_location' && MINT_SCOPE === f.get('scope'), f.get('scope'));
  check('no scope that could command a car', !/cmds/.test(f.get('scope')));
  check('the audience is the same data address the collector calls', f.get('audience') === 'https://fleet-api.prd.eu.vn.cloud.tesla.com', f.get('audience'));
  const body = JSON.parse(p.body);
  check('the dashboard gets PUT /api/settings with the token and its end, together', p.method === 'PUT' && p.url === 'https://dash.example.test/api/settings'
    && Object.keys(body).sort().join() === 'TESLA_ACCESS_EXPIRES,TESLA_ACCESS_TOKEN' && body.TESLA_ACCESS_TOKEN === TOKEN, Object.keys(body).join());
  check('the end is 8 hours from now, in milliseconds', body.TESLA_ACCESS_EXPIRES === String(1_800_000_000_000 + 28_800_000) && r?.life === 28800, body.TESLA_ACCESS_EXPIRES);
  check('neither address can redirect the secret or the token elsewhere', w.calls.every((c) => c.redirect === 'error'));
  check('no admin header when no ADMIN_TOKEN is set', !Object.keys(p.headers).some((h) => /admin/i.test(h)));
  check('it says how long the token is good for, and not the token', /good for about 8 hours/.test(said) && !leaks(said).length, said);
  const w2 = world(); await run(w2, { ADMIN_TOKEN: 'made-up-admin' });
  check('…and the x-admin-token header when one is', w2.calls[1].headers['x-admin-token'] === 'made-up-admin' && !w2.calls[0].headers['x-admin-token']);
}

console.log('\n2. on GitHub the token is masked before anything else is said');
{
  const { said } = await run(world(), { GITHUB_ACTIONS: 'true' });
  const lines = said.split('\n');
  check('the first line is GitHub\'s own masking command', lines[0] === `::add-mask::${TOKEN}`);
  check('no other line holds it', !leaks(lines.slice(1).join('\n')).length);
}

console.log('\n3. every failure is loud, plain, and says neither the token nor the secret');
{
  const echo = `${ID} ${SECRET} ${TOKEN}`;
  const bad = [
    ['a refused key', world({ tesla: { status: 401, body: { error: 'invalid_client', error_description: echo } } }), /client id or secret is wrong/],
    ['a scope the key lost', world({ tesla: { status: 400, body: { error: 'invalid_scope', error_description: echo } } }), /no longer has the access/],
    ['a code that is not a code', world({ tesla: { status: 400, body: { error: echo } } }), /gave no token \(HTTP 400\)/],
    ['an answer that is not JSON', world({ tesla: { status: 200, body: echo } }), /gave no token/],
    ['a network Tesla refuses', world({ tesla: { status: 403, body: `<html>Access Denied ${echo}</html>` } }), /refused this machine's network/],
    ['a dashboard that wants ADMIN_TOKEN', world({ dash: { status: 401, body: { error: echo } } }), /asks for ADMIN_TOKEN/],
    ['a dashboard that stored one of the two', world({ dash: { status: 200, body: { ok: true, updated: ['TESLA_ACCESS_TOKEN:set'], echo } } }), /did not confirm storing/],
    ['a line that drops', world({ tesla: { throw: Object.assign(new Error(`fetch failed ${echo}`), { cause: { code: 'ECONNRESET' } }) } }), /did not answer \(econnreset\)|did not answer/],
  ];
  const said = [];
  for (const [n, w, re] of bad) {
    const r = await run(w); said.push(`${r.err || ''} ${r.said}`);
    check(`${n}: it stops and says why`, !!r.err && re.test(r.err), r.err || 'no error');
  }
  check('no failure repeats the secret, the id or the token', !leaks(said.join('\n')).length, leaks(said.join('\n')).length + ' leaked');
  const dropped = bad[7][1];
  check('a dropped line is tried three times', dropped.calls.length === 3, String(dropped.calls.length));
  const none = world(); const r = await run(none, { TESLA_CLIENT_SECRET: '' });
  check('with a secret missing it asks nobody, and names it', /TESLA_CLIENT_SECRET/.test(r.err || '') && !/TESLA_CLIENT_ID/.test(r.err || '') && !none.calls.length, r.err);
  let e = null; const w = world();
  try { await mint({ env: { TESLA_CLIENT_ID: ID, TESLA_CLIENT_SECRET: SECRET }, fetchImpl: w.fetchImpl, base: 'http://dash.example.test', host: 'https://auth.example.test', say: () => {} }); } catch (x) { e = x.message; }
  check('it will not send a token to an address that is not HTTPS', /not HTTPS/.test(e || '') && !w.calls.length, e);
}

console.log('\n4. as the job runs it: a real process against a local server');
{
  let answer = { status: 200, body: { access_token: TOKEN, expires_in: 28800 } }; const got = [];
  const srv = createServer((req, res) => { let b = ''; req.on('data', (d) => { b += d; }); req.on('end', () => {
    got.push({ m: req.method, u: req.url, b });
    const a = req.url.endsWith('/token') ? answer : { status: 200, body: { ok: true, updated: ['TESLA_ACCESS_TOKEN:set', 'TESLA_ACCESS_EXPIRES:set'] } };
    res.writeHead(a.status, { 'content-type': 'application/json' }); res.end(JSON.stringify(a.body)); }); });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const at = `http://127.0.0.1:${srv.address().port}`;
  const go = () => new Promise((done) => {
    const p = spawn(process.execPath, [new URL('../bin/tesla-token.mjs', import.meta.url).pathname, 'mint'],
      { env: { PATH: process.env.PATH, DASH_BASE: at, TESLA_AUTH_BASE: `${at}/oauth2/v3`, TESLA_CLIENT_ID: ID, TESLA_CLIENT_SECRET: SECRET } });
    let out = ''; p.stdout.on('data', (d) => { out += d; }); p.stderr.on('data', (d) => { out += d; });
    p.on('close', (c) => done({ code: c, out }));
  });
  const ok = await go();
  check('it ends 0 having stored the token', ok.code === 0 && got.some((g) => g.m === 'PUT' && g.u === '/api/settings' && g.b.includes(TOKEN)), ok.out);
  check('and its output holds neither the token nor the secret', !leaks(ok.out).length);
  answer = { status: 401, body: { error: 'invalid_client', error_description: SECRET } };
  const no = await go();
  check('a refusal ends 1, in words, without the secret', no.code === 1 && /client id or secret is wrong/.test(no.out) && !leaks(no.out).length, `${no.code} ${no.out}`);
  await new Promise((r) => srv.close(r));
}

console.log('\n5. on production: use what is stored, and say plainly when it has ended');
{
  for (const k of Object.keys(process.env)) if (k.startsWith('TESLA_')) delete process.env[k];
  const { accessToken } = await import('../src/auth/tesla.js');
  const nobody = await accessToken();
  check('nothing stored: it says what stores one, and asks Tesla nothing', !nobody.token && nobody.missing === true && /No Tesla token has been stored yet/.test(nobody.err || ''), nobody.err);
  process.env.TESLA_ACCESS_TOKEN = TOKEN; process.env.TESLA_ACCESS_EXPIRES = String(Date.now() + 3_600_000);
  const held = await accessToken();
  check('a stored token works with no refresh token and no client id here', held.token === TOKEN && held.expires_in > 3500 && held.expires_in <= 3600, held.err || String(held.expires_in));
  process.env.TESLA_ACCESS_EXPIRES = String(Date.now() + 30_000);
  check('one with half a minute left is not started on', !(await accessToken()).token);
  process.env.TESLA_ACCESS_EXPIRES = String(Date.now() - 45 * 60_000);
  const old = await accessToken();
  check('an expired one says it expired, when, and what renews it', !old.token && old.stale === true && /expired 45 minute\(s\) ago/.test(old.err) && /GitHub job/.test(old.err), old.err);
  check('…and does not send anybody to a sign-in page', !/approved|sign in/i.test(old.err));
  check('…and does not repeat the token', !leaks(old.err).length);

  /* The page that says whether we are connected read the refresh token alone,
     which this key never has: it said "nobody has approved this" for ever.
     Take TESLA_ACCESS_TOKEN out of `granted` in api/tesla_routes.js and the
     first check fails (run 2026-12-25). */
  let status = null;
  (await import('../api/tesla_routes.js')).teslaRoutes({ get: (p, h) => { if (p === '/api/tesla/status') status = h; }, post: () => {}, use: () => {} }, { q: async () => [], wrap: (h) => h });
  const say = async () => { let b = null; await status({}, { json: (x) => { b = x; }, set: () => {} }); return b; };
  process.env.TESLA_ACCESS_EXPIRES = String(Date.now() + 3_600_000);
  const on = await say();
  check('the status route counts a stored token as access', on.granted === true && on.live?.ok === true && on.why === null && !leaks(JSON.stringify(on)).length, JSON.stringify({ ...on, api_base: undefined }));
  process.env.TESLA_ACCESS_EXPIRES = String(Date.now() - 45 * 60_000);
  check('…and says when it has ended', (await say()).live?.ok === false && /expired 45 minute/.test((await say()).live.why));
  delete process.env.TESLA_ACCESS_TOKEN; delete process.env.TESLA_ACCESS_EXPIRES;
  const off = await say();
  check('with none stored it names the job that stores one, and no sign-in page', off.granted === false && /GitHub job/.test(off.why) && !/approved|sign/i.test(off.why), off.why);
}

console.log('\n6. the workflow');
{
  const y = readFileSync(new URL('../../.github/workflows/tesla-token.yml', import.meta.url), 'utf8');
  const code = y.split('\n').filter((l) => !/^\s*#/.test(l)).join('\n');
  const cron = code.match(/cron: '(\d+) ([\d,]+) \* \* \*'/);
  const hours = cron ? cron[2].split(',').map(Number) : [];
  check('every 4 hours, at an odd minute', !!cron && Number(cron[1]) % 2 === 1 && hours.length === 6 && hours.every((h, i) => !i || h - hours[i - 1] === 4), cron?.[0]);
  check('and by hand', /^ {2}workflow_dispatch:/m.test(code));
  check('never on a pull request or a push', !/pull_request|\bpush:/.test(code));
  check('it may read the code and nothing else', /^permissions:\n {2}contents: read\n/m.test(code) && (code.match(/permissions:/g) || []).length === 1 && !/: write/.test(code));
  check('missing secrets: green, with a notice naming both', /::notice[^\n]*TESLA_CLIENT_ID and TESLA_CLIENT_SECRET[^\n]*\n\s*exit 0/.test(code));
  check('the secrets reach one step only, by env and never on a command line', (code.match(/secrets\.TESLA_CLIENT_SECRET/g) || []).length === 1
    && !/run:[^\n]*secrets\./.test(code) && code.split('run: |')[1] && !code.split('run: |')[1].includes('secrets.'));
  check('only GitHub\'s own actions run in the job', (code.match(/uses: ([^\s@]+)/g) || []).every((u) => u.startsWith('uses: actions/')));
  check('it runs mint and nothing is installed beside the key', /node bin\/tesla-token\.mjs mint/.test(code) && !/npm (ci|i|install)/.test(code));
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
