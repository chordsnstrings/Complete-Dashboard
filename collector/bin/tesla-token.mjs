#!/usr/bin/env node
/* The Tesla token keeper: run this from a network Tesla answers.
   ──────────────────────────────────────────────────────────────────────────
   WHY THIS EXISTS, measured rather than assumed. Tesla's edge refuses the
   production server's whole provider range on BOTH documented auth hosts. Not
   the request shape — four header sets, including a full browser one, all 403.
   Not the hostname — auth.tesla.com and fleet-auth.prd.vn.cloud.tesla.com,
   both 403 from there and both fine from elsewhere. Not one address — three
   different DigitalOcean egress IPs across three deploys, all 403. It is the
   range, which is ordinary Akamai policy for datacentres.

   But the DATA host answers production normally (401, no block page). So the
   split is precise and small:

     minting and refreshing   must happen somewhere Tesla answers  ← this file
     using the token          happens on production, unchanged

   Run it from an office machine, a laptop, a GitHub runner (8 of 8 tries
   reached the sign-in server on 2026-12-25), anything that is not in a blocked
   cloud range. It talks to Tesla, then writes the result back to the dashboard
   over its own settings API.

     node bin/tesla-token.mjs keep        as the GitHub job: collect the key from FleetMirror,
                                          ask for a token, bring it back
     node bin/tesla-token.mjs mint        the same from a laptop, with the key in its environment
     node bin/tesla-token.mjs status      what the dashboard holds right now
     node bin/tesla-token.mjs claim       spend the held sign-in code, once
     node bin/tesla-token.mjs refresh     renew, and store the rotation
     node bin/tesla-token.mjs check       ask Tesla for the vehicle list

   `keep` IS WHAT RUNS NOW (.github/workflows/tesla-token.yml, every 4 hours).
   THE KEY IS SAVED IN FLEETMIRROR, Settings → Tesla, and nowhere on GitHub
   (the operator, 2026-12-25: "do it in fleetmirror"). GitHub signs a statement
   of which repository, branch and workflow file this run is; FleetMirror checks
   it and gives the key to this job only (api/tesla_keeper_routes.js).
   The key belongs to a Tesla BUSINESS account: client_credentials, an 8-hour
   token, no refresh token and nobody to sign in. claim/refresh/check are the
   older personal sign-in and are kept for it.

   THE REPOSITORY AND ITS JOB LOGS ARE PUBLIC, so `keep` and `mint` print no token, no
   secret and none of what Tesla or the dashboard answered — only a status
   number, Tesla's own one-word error code, and what to do. The repository is
   told nothing a reader could use.

   REFRESH TOKENS ARE SINGLE USE. Tesla's documentation: "single use only and
   expires after 3 months", with up to 24 hours of grace on the most recently
   used one. Every renewal invalidates the token it was given, so `refresh`
   MUST store what comes back or the fleet is signed out a day later. That is
   why this writes before it reports, and reports what it wrote. Schedule it
   well inside the access token's life — every six hours is comfortable. */
const BASE = String(process.env.DASH_BASE || 'https://fleet-dashboard-wpeqb.ondigitalocean.app').replace(/\/+$/, '');
const AUTH_DEFAULT = 'https://fleet-auth.prd.vn.cloud.tesla.com/oauth2/v3';
const REDIRECT = `${BASE}/teslaredirect`;

const die = (m) => { console.error(`\n  ${m}\n`); process.exit(1); };
const j = async (path, opts) => {
  const r = await fetch(`${BASE}${path}`, opts);
  const t = await r.text();
  try { return { status: r.status, body: JSON.parse(t) }; }
  catch { return { status: r.status, body: t }; }
};

/* The dashboard is the source of truth for every credential here, so nothing
   is pasted into a shell and nothing lands in a shell history file. */
const settings = async () => {
  const { status, body } = await j('/api/settings');
  if (status !== 200) die(`the dashboard answered ${status} for /api/settings`);
  const rows = Array.isArray(body) ? body : (body.settings || body.rows || []);
  return Object.fromEntries(rows.map((r) => [r.key, r]));
};
/* PUT with an object of key -> value, which is the contract api/server.js
   actually implements: it iterates Object.entries(req.body) and treats '' or
   null as "clear this". A POST of {key, value} — the shape this was first
   written against — hits no route at all and 404s, which would have looked
   like the dashboard refusing the token rather than like a wrong verb. */
const putSetting = async (key, value) => {
  const { status, body } = await j('/api/settings', {
    method: 'PUT', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ [key]: value }) });
  if (status >= 300) die(`could not store ${key}: ${status} ${JSON.stringify(body).slice(0, 200)}`);
  if (!body || body.ok !== true) die(`the dashboard did not confirm storing ${key}: `
    + JSON.stringify(body).slice(0, 200));
};

/* Reads the values the dashboard will not echo back. /api/settings redacts
   secrets to ••••••<last 4> by design — correct, and it means this tool needs
   the id and secret given to it rather than read out. */
const need = (name) => process.env[name] || die(
  `${name} is not set. This tool needs the Tesla client id and secret in its own environment:\n`
  + '    export TESLA_CLIENT_ID=…\n    export TESLA_CLIENT_SECRET=…\n'
  + '  They are deliberately not readable back out of the dashboard.');

const tokenHost = async () => {
  const s = await settings();
  return (s.TESLA_TOKEN_HOST?.value || '').trim().replace(/\/+$/, '') || AUTH_DEFAULT;
};

const post = async (host, form) => {
  const r = await fetch(`${host}/token`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded',
      'user-agent': 'ecosine-fleet-dashboard/1.0' },
    body: new URLSearchParams(form).toString() });
  const text = await r.text();
  if (/<html|access denied/i.test(text)) {
    die(`Tesla's edge refused THIS machine too (HTTP ${r.status}).\n`
      + '  Run this from a different network — an office connection or a laptop on mobile data.\n'
      + '  Cloud and datacentre ranges are what Tesla is refusing.');
  }
  let data; try { data = JSON.parse(text); } catch { die(`Tesla answered unparseable: ${text.slice(0, 200)}`); }
  if (!r.ok) die(`Tesla refused (${r.status}): ${data.error || ''} ${data.error_description || ''}`);
  return data;
};

/* THE ACCESS TOKEN IS THE POINT OF THIS TOOL, not a by-product.
   The dashboard cannot mint one — Tesla refuses its network — so what it
   actually runs on is whatever this writes. The expiry goes with it so an
   expired token is reported as expired rather than as a revoked grant. */
const storeAccess = async (data) => {
  if (!data.access_token) return;
  await putSetting('TESLA_ACCESS_TOKEN', data.access_token);
  const life = Number(data.expires_in) || 28800;
  await putSetting('TESLA_ACCESS_EXPIRES', String(Date.now() + life * 1000));
  const h = Math.round(life / 360) / 10;
  console.log(`  stored an access token, good for about ${h} hours.`);
};

/* ASK FOR A TOKEN WITH THE BUSINESS KEY, AND STORE IT.
   ──────────────────────────────────────────────────────────────────────────
   Its own function, sharing neither `post` nor `putSetting`: those quote what
   the other side answered, which is right on a laptop and wrong in a public
   log. Everything said here is a status, a short error CODE that has been
   checked to look like one, and an instruction.

   The scopes are a constant and not the list the personal sign-in asks for.
   `vehicle_cmds` is not here: the collector that uses this token may not touch
   a car. (Until 2026-12-29 this said that Tesla refuses the whole request for
   a scope the key was not given. It does not, see below.)

   THE SECOND TOKEN (Tesla control, 2026-12-29) can send a command. It is asked
   for on its own, stored on its own and read by one module
   (src/tesla_control.js). Measured the same day: this key IS given both rights,
   and a right it does not have is left out of the token without an error, so
   FleetMirror reads the token's own list before it stores it. */
export const MINT_SCOPE = 'openid vehicle_device_data vehicle_location';
export const COMMAND_SCOPE = 'openid vehicle_device_data vehicle_location vehicle_cmds vehicle_charging_cmds';
/* A code such as `invalid_client`, or nothing. Anything longer or stranger is
   not quoted: it could hold a piece of what was sent. */
const code = (v) => (typeof v === 'string' && /^[a-z][a-z_]{2,40}$/.test(v) ? v : null);
/* An HTTPS address, or this machine itself (the test's own server). The secret
   and the token are sent to these two addresses and to no other. */
const safeUrl = (u) => { try { const x = new URL(u); return x.protocol === 'https:' || ['127.0.0.1', 'localhost'].includes(x.hostname); } catch { return false; } };

/* One request, three tries: a runner's first connection sometimes drops, and
   the next run is four hours away. `redirect: 'error'` so neither the secret
   nor the token is ever re-sent to an address somebody else chose. */
const caller = ({ fetchImpl, sleep, tries = 3 }) => async (url, opts, what) => {
  for (let i = 1; ; i += 1) {
    const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 30000);
    try {
      const r = await fetchImpl(url, { ...opts, redirect: 'error', signal: ctl.signal });
      const text = await r.text();
      if (r.status >= 500 && i < tries) { await sleep(5000 * i); continue; }
      let body = null; try { body = JSON.parse(text); } catch { /* said below, by its status */ }
      return { status: r.status, body, html: /<html|access denied/i.test(text) };
    } catch (e) {
      if (i < tries) { await sleep(5000 * i); continue; }
      /* The kind of failure only. An error's message can quote its request. */
      throw new Error(`${what} did not answer (${code(String(e?.cause?.code || '').toLowerCase()) || (e?.name === 'AbortError' ? 'no answer in 30 seconds' : 'connection failed')}).`);
    } finally { clearTimeout(t); }
  }
};
/* In a GitHub job, hide a value from every later line before anything else can
   happen. The one line that names it is the command that masks it, and GitHub
   does not print that line. */
const masker = (env, say) => (v) => { if (env.GITHUB_ACTIONS === 'true' && v) say(`::add-mask::${String(v).replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A')}`); };

/** Ask Tesla for a token with the business key. Stores nothing. */
const REGIONS = ['eu', 'na', 'cn'];
async function askTesla({ id, secret, region: asked, host, call, mask, scope = MINT_SCOPE }) {
  const region = REGIONS.includes(asked) ? asked : 'eu';
  const audience = `https://fleet-api.prd.${region}.vn.cloud.tesla.com`;
  const t = await call(`${String(host).replace(/\/+$/, '')}/token`, { method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded', 'user-agent': 'fleet-dashboard/1.0' },
    body: new URLSearchParams({ grant_type: 'client_credentials', client_id: id, client_secret: secret, scope, audience }).toString() },
  'Tesla\'s sign-in');
  if (t.html) throw new Error(`Tesla's edge refused this machine's network (HTTP ${t.status}) before the sign-in saw it. The key is not the problem. Run it from another network.`);
  const token = t.body?.access_token;
  if (t.status !== 200 || typeof token !== 'string' || token.length < 20) {
    const c = code(t.body?.error);
    throw new Error(`Tesla gave no token (HTTP ${t.status}${c ? `, ${c}` : ''}).${
      c === 'invalid_client' || c === 'unauthorized_client' || t.status === 401 ? ' The client id or secret is wrong, or was replaced in the Tesla account.'
        : c === 'invalid_scope' ? ' The key no longer has the access this asks for.' : ''} The dashboard keeps its last token until that ends.`);
  }
  mask(token);
  return { token, life: Number(t.body.expires_in) > 0 ? Number(t.body.expires_in) : 28800 };
}
const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });
const stored = (say, life, until) => say(`Stored a Tesla token. It is good for about ${Math.round(life / 360) / 10} hours, until ${new Date(until).toISOString()}.`);

/** From a laptop: the key from this machine's own environment. */
export async function mint({ env = process.env, fetchImpl = fetch, now = () => Date.now(), sleep = wait,
  base = BASE, host = env.TESLA_AUTH_BASE || AUTH_DEFAULT, say = (m) => console.log(m) } = {}) {
  const id = String(env.TESLA_CLIENT_ID || '').trim(); const secret = String(env.TESLA_CLIENT_SECRET || '').trim();
  const missing = [!id && 'TESLA_CLIENT_ID', !secret && 'TESLA_CLIENT_SECRET'].filter(Boolean);
  if (missing.length) throw new Error(`Not set in this environment: ${missing.join(' and ')}. Nothing was asked and nothing was stored.`);
  if (!safeUrl(host) || !safeUrl(base)) throw new Error('The sign-in address or the dashboard address is not HTTPS. Nothing was sent.');
  const call = caller({ fetchImpl, sleep });
  const { token, life } = await askTesla({ id, secret, region: String(env.TESLA_REGION || 'eu').trim().toLowerCase(), host, call, mask: masker(env, say) });
  const until = now() + life * 1000;
  /* ONE PUT WITH BOTH, never two: a new token beside the old one's end reads
     as expired, and an old token beside the new end as good for hours. */
  const admin = String(env.ADMIN_TOKEN || '').trim();
  const p = await call(`${base}/api/settings`, { method: 'PUT',
    headers: { 'content-type': 'application/json', ...(admin ? { 'x-admin-token': admin } : {}) },
    body: JSON.stringify({ TESLA_ACCESS_TOKEN: token, TESLA_ACCESS_EXPIRES: String(until) }) }, 'The dashboard');
  if (p.status === 401 || p.status === 403) {
    throw new Error(`Tesla gave a token, but the dashboard refused to store it (HTTP ${p.status}). ${admin
      ? 'The ADMIN_TOKEN given is not the dashboard\'s.' : 'It asks for ADMIN_TOKEN.'}`);
  }
  const did = Array.isArray(p.body?.updated) ? p.body.updated : [];
  if (p.status !== 200 || p.body?.ok !== true || !did.includes('TESLA_ACCESS_TOKEN:set') || !did.includes('TESLA_ACCESS_EXPIRES:set')) {
    throw new Error(`Tesla gave a token, but the dashboard did not confirm storing it (HTTP ${p.status}).`);
  }
  stored(say, life, until);
  return { until, life };
}

/* THE GITHUB JOB. Three steps, and it holds nothing before or after them:
   a statement from GitHub of which job this is, the key from FleetMirror in
   exchange for it, and Tesla's token back to FleetMirror with the same. */
export const KEEPER_AUDIENCE = 'fleetmirror-tesla-token';
/* FleetMirror's own sentence on a refusal is ours and safe to print; anything
   that does not look like one is not. */
const sentence = (v) => (typeof v === 'string' && /^[A-Za-z][A-Za-z0-9 ,.'()_:-]{5,200}$/.test(v) ? ` ${v}` : '');
export async function keep({ env = process.env, fetchImpl = fetch, sleep = wait, base = BASE,
  host = env.TESLA_AUTH_BASE || AUTH_DEFAULT, say = (m) => console.log(m) } = {}) {
  const url = String(env.ACTIONS_ID_TOKEN_REQUEST_URL || ''); const bearer = String(env.ACTIONS_ID_TOKEN_REQUEST_TOKEN || '');
  if (!url || !bearer) throw new Error('GitHub gave this run no way to prove which job it is. The job needs `permissions: id-token: write`. On a laptop, use `mint`.');
  if (!safeUrl(url) || !safeUrl(host) || !safeUrl(base)) throw new Error('An address this job would use is not HTTPS. Nothing was sent.');
  const call = caller({ fetchImpl, sleep }); const mask = masker(env, say);
  const once = caller({ fetchImpl, sleep, tries: 1 });
  /* A NEW STATEMENT FOR EVERY TRY. FleetMirror takes each one once, so a try
     that reached it and got no answer back would otherwise be refused as used
     the second time, and the run would end with a reason that is not the true
     one (the review of 2026-12-25). Doing either step twice changes nothing. */
  const mirror = async (what, body) => {
    for (let i = 1; ; i += 1) {
      const g = await call(`${url}${url.includes('?') ? '&' : '?'}audience=${KEEPER_AUDIENCE}`, { headers: { authorization: `Bearer ${bearer}` } }, 'GitHub');
      const proof = g.body?.value;
      if (g.status !== 200 || typeof proof !== 'string' || proof.split('.').length !== 3) throw new Error(`GitHub gave no signed statement for this run (HTTP ${g.status}).`);
      mask(proof);
      let r = null; let lost = null;
      try {
        r = await once(`${base}/api/tesla/keeper/${what}`, { method: 'POST', body: JSON.stringify(body),
          headers: { 'content-type': 'application/json', authorization: `Bearer ${proof}` } }, 'FleetMirror');
      } catch (e) { lost = e; }
      if (r && r.status < 500) return r;
      if (i >= 3) { if (lost) throw lost; return r; }
      await sleep(5000 * i);
    }
  };
  const k = await mirror('key', {});
  if (k.status === 409 && k.body?.error === 'no_key') return { missing: true };
  if (k.status !== 200) {
    throw new Error(k.status === 404 ? 'FleetMirror does not have this address yet: the version that is live is older than this job.'
      : `FleetMirror did not give the key (HTTP ${k.status}).${sentence(k.body?.detail)}`);
  }
  const { client_id: id, client_secret: secret } = k.body || {};
  if (typeof id !== 'string' || typeof secret !== 'string' || !id || !secret) throw new Error('FleetMirror answered without the key.');
  mask(secret); mask(id);
  const { token, life } = await askTesla({ id, secret, region: k.body.region, host, call, mask });
  /* Without it Tesla control waits; the readings must not. */
  let cmd = null;
  try { cmd = await askTesla({ id, secret, region: k.body.region, host, call, mask, scope: COMMAND_SCOPE }); } catch (e) { say(`No key for commands this time: ${e.message}`); }
  const p = await mirror('token', { access_token: token, expires_in: life, ...(cmd ? { command_token: cmd.token, command_expires_in: cmd.life } : {}) });
  if (p.status !== 200 || p.body?.ok !== true || !(Number(p.body.until) > 0)) {
    throw new Error(`Tesla gave a token, but FleetMirror did not store it (HTTP ${p.status}).${sentence(p.body?.detail)}`);
  }
  stored(say, life, Number(p.body.until));
  if (cmd) say(p.body.commands === true ? 'Stored a key for commands beside it.' : 'The key for commands was not stored: Tesla did not give it the right, or this FleetMirror is older than this job.');
  return { until: Number(p.body.until), life };
}

/* Run as a command, not when a test imports `mint`. */
const { pathToFileURL } = await import('node:url');
const isMain = !!process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
const cmd = isMain ? process.argv[2] || 'status' : null;

if (cmd === null) {
  /* imported */
} else if (cmd === 'mint' || cmd === 'keep') {
  try {
    const r = await (cmd === 'keep' ? keep : mint)();
    /* Green, with a notice: a red run every four hours for a key nobody has
       saved would teach everyone to ignore a red run. */
    if (r?.missing) console.log('::notice title=Tesla token::Nothing was asked. Save the Tesla client id and secret in FleetMirror (Settings, Tesla), then run this again.');
  } catch (e) {
    /* `::error::` puts it on the run's own page; without GitHub it is a line. */
    if (process.env.GITHUB_ACTIONS === 'true') console.log(`::error title=Tesla token::${e.message}`);
    die(e.message);
  }

} else if (cmd === 'status') {
  const s = await settings();
  console.log(`\n  dashboard   ${BASE}`);
  console.log(`  token host  ${await tokenHost()}`);
  const t = await j('/api/tesla/status');
  /* Read off /api/tesla/status, NOT off the settings values. /api/settings
     redacts secrets to an empty string for a non-admin reader — correctly —
     so `TESLA_CLIENT_ID.value` is blank whether it is set or not, and printing
     "NOT SET" from it tells an operator their credentials are missing when
     they are fine. `configured` is the field that answers the question that
     was actually asked. */
  console.log(`  client id   ${t.body?.client_configured ? 'set' : 'NOT SET'}`);
  console.log(`  refresh     ${t.body?.granted ? 'stored' : 'none — run `claim`'}`);
  console.log(`  held code   ${s.TESLA_PENDING_CODE?.configured
    ? 'yes — run `claim` promptly, codes are short-lived' : 'none'}`);
  console.log(`  granted     ${t.body?.granted}`);
  const exp = Number(s.TESLA_ACCESS_EXPIRES?.value || 0);
  console.log(`  access tok  ${exp ? (exp > Date.now()
    ? `valid for ${Math.round((exp - Date.now()) / 60000)} more minutes`
    : `EXPIRED ${Math.round((Date.now() - exp) / 60000)} minutes ago — run \`refresh\``)
    : 'none — run `claim` or `refresh`'}`);
  console.log(`  teslas      ${t.body?.total_teslas}\n`);

} else if (cmd === 'claim') {
  /* Spends the code the dashboard held when its own exchange was refused. */
  const id = need('TESLA_CLIENT_ID'); const secret = need('TESLA_CLIENT_SECRET');
  const s = await settings();
  /* TAKEN AS AN ARGUMENT, because it cannot be read back out of the
     dashboard: api/admin_gate.js's redactSettings blanks `value` on every row
     for a non-admin reader, whatever the secret flag says. The callback page
     prints the code for exactly this reason — the person who signed in is the
     one who has it. */
  const code = process.argv[3];
  if (!code) {
    if (s.TESLA_PENDING_CODE?.configured) {
      die('A sign-in code IS held, but it cannot be read back out — the dashboard redacts every\n'
        + '  stored value for a non-admin reader. It is printed on the page the operator saw\n'
        + '  after signing in. Pass it here:\n\n    node bin/tesla-token.mjs claim <code>\n');
    }
    die('No sign-in has been completed. Open the Tesla page in the dashboard, use the sign-in\n'
      + '  link as the person who owns the cars, then run this with the code that page prints:\n'
      + '\n    node bin/tesla-token.mjs claim <code>\n');
  }
  /* THE REGION COMES FROM THE CODE, not from our setting.
     ────────────────────────────────────────────────────────────────────────
     Tesla prefixes the authorization code with the region it was issued in —
     `EU_…`, `NA_…`, `CN_…` — and the `audience` on the exchange must match the
     account's region or every later call 401s in a way that reads like a bad
     secret (see src/auth/tesla.js). TESLA_REGION is OUR guess, set once; the
     prefix is Tesla's own answer for THIS sign-in.

     That distinction is about to matter: the personal account that first
     approved is UAE/EU, while the business account holding the 82 cars shows
     US in its portal. Reading the region off the code means the same command
     works for either without anybody remembering to change a setting. */
  const prefix = (code.match(/^([A-Z]{2})_/) || [])[1];
  const region = prefix ? prefix.toLowerCase() : (s.TESLA_REGION?.value || 'eu');
  if (prefix) console.log(`  the code is ${prefix}-issued, so the audience is the ${region} host`);
  const audience = `https://fleet-api.prd.${region}.vn.cloud.tesla.com`;
  const host = await tokenHost();
  const data = await post(host, { grant_type: 'authorization_code', client_id: id,
    client_secret: secret, code, redirect_uri: REDIRECT, audience });
  /* Stored, so the dashboard's own calls go to the same host the token was
     minted for. A token issued for one region and spent against another is
     the 401 that looks like a revoked grant. */
  if (prefix && region !== (s.TESLA_REGION?.value || '')) await putSetting('TESLA_REGION', region);
  if (!data.refresh_token) die('Tesla returned no refresh token. The grant is missing '
    + 'offline_access — check the scopes on the app in Tesla’s console.');
  await putSetting('TESLA_REFRESH_TOKEN', data.refresh_token);
  await storeAccess(data);
  /* Cleared, because a spent code is rubbish and a stored one invites a
     second attempt that can only fail. */
  await putSetting('TESLA_PENDING_CODE', '');
  console.log('  stored the refresh token, cleared the held code.');
  console.log('  the dashboard can read Tesla now — schedule `refresh` every 6 hours.\n');

} else if (cmd === 'refresh') {
  const id = need('TESLA_CLIENT_ID');
  const s = await settings();
  if (!s.TESLA_REFRESH_TOKEN?.value) die('No refresh token stored. Run `claim` first.');
  /* The dashboard redacts secrets, so the stored refresh token cannot be read
     back out — it has to be given here, or this has to run where it was last
     written. Kept explicit rather than silently failing. */
  const rt = process.env.TESLA_REFRESH_TOKEN
    || die('TESLA_REFRESH_TOKEN is not set in this environment. The dashboard redacts stored '
      + 'secrets, so the current one has to be supplied:\n    export TESLA_REFRESH_TOKEN=…\n'
      + '  `claim` prints nothing secret; keep the value it stored from that run.');
  const data = await post(await tokenHost(),
    { grant_type: 'refresh_token', client_id: id, refresh_token: rt });
  await storeAccess(data);
  if (data.refresh_token) {
    await putSetting('TESLA_REFRESH_TOKEN', data.refresh_token);
    console.log('\n  renewed, and stored the ROTATED refresh token.');
    console.log('  Tesla rotates on every renewal and the old one is now dead — if you keep this');
    console.log('  value anywhere, replace it with the one just stored.\n');
  } else {
    console.log('\n  renewed; Tesla returned no new refresh token this time.\n');
  }

} else if (cmd === 'check') {
  const t = await j('/api/tesla/vehicles');
  console.log(`\n  ${t.status} ${JSON.stringify(t.body).slice(0, 400)}\n`);

} else {
  die('usage: node bin/tesla-token.mjs [keep|mint|status|claim|refresh|check]');
}
