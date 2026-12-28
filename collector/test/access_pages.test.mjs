/* YOUR ACCOUNT and SET UP → ACCESS — the two pages, driven in a real browser
   against the real server on a real Postgres.
   ═════════════════════════════════════════════════════════════════════════
   api/public/account.js and api/public/accessadmin.js draw what the server
   decides; this file proves they draw it and that every change they offer
   actually reaches the server and lands. It boots api/server.js exactly as
   production does (every migration, the bootstrapped first Owner) on its own
   database and port, signs that Owner in through the API — first password,
   the forced change, two-step set up with a real TOTP code — hands the
   session cookie to Chromium, and then works the pages as a person would:

     People     invite a Cash desk person → the one-time link is shown, whole
     (API)      the link is accepted, as the invitee would
     Person     give them Dispatcher → revoke it
     Teams      make a team → add them to it
     Roles      the fourteen built-in roles in the matrix; a custom one made
     Requests   the cash-desk person asks for access (API) → the Owner approves
     Reviews    this quarter's review opened → the roles given directly
                attested (a review is a cycle of lines since 2026-11-12)
     Screens    a wall display made (its link shown once) → switched off
     Audit      rows listed; the hash chain checked and intact
     Settings   sign-in required → and back to optional, each confirmed
     Account    sessions listed; preview as Dispatcher → ended; no look
                switch, and Arkiv whatever Classic is stored or asked for

   Then every address of both pages at 390px and 1440px, in Arkiv (and dark,
   and the phone build at 390): the page must not scroll sideways and must
   print no console error of its own. (Classic was swept too until the
   Classic screen was removed, 2026-12-25.)

   CONSOLE ERRORS. Chromium logs "Failed to load resource" for every 4xx a
   page's fetch receives, including the SHELL's (app.js's strip, freshness,
   source line) — which are not these pages. A 403 whose body is the access
   layer refusing a route this role does not hold, or one the route manifest
   does not declare yet (ULM-3, another part of the work), is counted and
   PRINTED as the shell's, by URL and reason, not hidden; anything else — any
   page error, any 4xx on /api/auth or /api/access, any other console error —
   fails. ACCESS_PAGES_STRICT=1 fails on the shell's too.

   Needs the local Postgres (ACCESS_PAGES_PG, default
   postgres://fleet@127.0.0.1:55432/fleet): when it cannot be reached this
   prints a skip line and exits 0. Synthetic people only (@example.test).

   REVERSIONS that prove it (each fails the named check):
     accessadmin.js invitePanel: drop `location.origin` from oneTimeLink's
       url (account.js) → "the invitation link is shown whole".
     accessadmin.js personTab: post the grant without `userId` →
       "Dispatcher is given".
     golive.js switchPanel: send `mode: 'open'` from the Yes button
       → "sign-in is now required".
   Each was reverted and run on 2026-09-28; each failed as named. And on
   2026-12-28:
     account.js twoStepPanel: a sentence of more than fifteen words →
       "nothing a person must know is folded away".
     sources.js renderSources: drop the line that reads who.problems →
       "Collection health says it whole, with what to do". */
import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import pg from 'pg';
import { hashPassword, hotp, totpStep } from '../api/access/crypto.js';
import { launchChromium } from './browser.mjs';
import { readWorkbook, sheetNamed } from '../src/salary/xlsx.js';

let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? (pass++, console.log(`  ✓ ${n}`)) : (fail++, console.log(`  ✗ ${n} ${x}`)); };

const PORT = Number(process.env.ACCESS_PAGES_PORT) || 8412;
const BASE = `http://127.0.0.1:${PORT}`;
const ADMIN_URL = process.env.ACCESS_PAGES_PG || 'postgres://fleet@127.0.0.1:55432/fleet';
const DB = process.env.ACCESS_PAGES_DB || 'fleet_access_pages';
const DB_URL = (() => { const u = new URL(ADMIN_URL); u.pathname = `/${DB}`; return u.toString(); })();
const OWNER = 'owner@example.test';
const FIRST = 'first handover phrase 2026';
const SECOND = 'granite harbour lantern 77';
const CASH = 'cash.desk@example.test';
const CASH_PW = 'copper willow meadow 42';
const SHOTS = process.env.ACCESS_PAGES_SHOTS || '';
const STRICT = process.env.ACCESS_PAGES_STRICT === '1';

/* ── is there a Postgres to boot on? ─────────────────────────────────── */
const admin = new pg.Client({ connectionString: ADMIN_URL, connectionTimeoutMillis: 3000 });
try { await admin.connect(); } catch (e) {
  console.log(`  - skipped: no Postgres at ${ADMIN_URL.replace(/\/\/[^@]*@/, '//')} (${String(e.message || e).slice(0, 80)})`);
  process.exit(0);
}
const portBusy = await fetch(`${BASE}/api/health`).then(() => true, () => false);
if (portBusy) {
  console.log(`  ✗ port ${PORT} is already in use — stop whatever is listening there and run again`);
  await admin.end();
  process.exit(1);
}
await admin.query(`DROP DATABASE IF EXISTS ${DB} WITH (FORCE)`);
await admin.query(`CREATE DATABASE ${DB}`);
await admin.end();

/* ── the real server ─────────────────────────────────────────────────── */
const env = { ...process.env, DATABASE_URL: DB_URL, DATABASE_SSL: 'false', PORT: String(PORT), WARM: 'off',
  BOOTSTRAP_OWNER_EMAIL: OWNER, BOOTSTRAP_OWNER_PASSWORD_HASH: hashPassword(FIRST) };
delete env.ACCESS_MODE;
const server = spawn(process.execPath, ['api/server.js'], { env, stdio: ['ignore', 'pipe', 'pipe'] });
let serverLog = '';
server.stdout.on('data', (d) => { serverLog = (serverLog + d).slice(-20000); });
server.stderr.on('data', (d) => { serverLog = (serverLog + d).slice(-20000); });
let browser = null;
const finish = async (code) => {
  try { await browser?.close(); } catch { /* already gone */ }
  try { await dbc.end(); } catch { /* already closed */ }
  if (server.exitCode == null && server.signalCode == null) {
    server.kill('SIGTERM');
    await new Promise((r) => { server.once('exit', r); setTimeout(r, 5000); });
    if (server.exitCode == null && server.signalCode == null) server.kill('SIGKILL');
  }
  process.exit(code);
};
process.on('uncaughtException', (e) => { console.log(`  ✗ crashed: ${e.stack || e}`); console.log(serverLog.slice(-3000)); finish(1); });
process.on('unhandledRejection', (e) => { console.log(`  ✗ crashed: ${e?.stack || e}`); console.log(serverLog.slice(-3000)); finish(1); });

const dbc = new pg.Client({ connectionString: DB_URL });
const until = async (what, fn, ms = 120000) => {
  const t0 = Date.now();
  for (;;) {
    try { if (await fn()) return; } catch { /* not yet */ }
    if (Date.now() - t0 > ms) throw new Error(`timed out waiting for ${what}\n${serverLog.slice(-3000)}`);
    await new Promise((r) => setTimeout(r, 500));
  }
};
await until('the server to answer', async () => (await fetch(`${BASE}/api/auth/me`)).status === 200);
await dbc.connect();
await until('the first Owner to be bootstrapped', async () =>
  (await dbc.query(`SELECT count(*)::int AS n FROM access_grant WHERE role_code = 'OWN' AND status = 'active'`)).rows[0].n === 1);

/* ── a cookie jar per person, for the API side ───────────────────────── */
function agent() {
  const jar = {};
  const header = () => Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; ');
  const call = async (method, path, body) => {
    const r = await fetch(BASE + path, { method, headers: { 'content-type': 'application/json', cookie: header(),
      ...(jar.fm_csrf ? { 'x-fm-csrf': decodeURIComponent(jar.fm_csrf) } : {}) }, body: body ? JSON.stringify(body) : undefined });
    for (const c of r.headers.getSetCookie()) {
      const kv = c.split(';')[0]; const i = kv.indexOf('=');
      const k = kv.slice(0, i); const v = kv.slice(i + 1);
      if (v === '') delete jar[k]; else jar[k] = v;
    }
    let j = null; try { j = await r.json(); } catch { /* not json */ }
    return { status: r.status, j };
  };
  return { jar, call };
}

console.log('\n1 · the bootstrapped Owner signs in through the API');
const own = agent();
let secret = null; let lastStep = 0; let stepupAt = 0;
{
  let r = await own.call('POST', '/api/auth/login', { email: OWNER, password: FIRST });
  check('the first password signs in, and must be changed', r.status === 200 && r.j?.mustChangePassword === true, JSON.stringify(r.j));
  r = await own.call('POST', '/api/auth/password', { current: FIRST, next: SECOND });
  check('the password is changed', r.status === 200, JSON.stringify(r.j));
  r = await own.call('GET', '/api/auth/me');
  check('…and two-step is now owed (policy: admins)', r.j?.restricted === 'mfa', r.j?.restricted);
  r = await own.call('POST', '/api/auth/totp/setup', {});
  secret = r.j?.secret;
  lastStep = totpStep();
  r = await own.call('POST', '/api/auth/totp/enable', { code: hotp(secret, lastStep) });
  stepupAt = Date.now();
  check('two-step is turned on with a real code', r.status === 200 && r.j?.recoveryCodes?.length === 10, JSON.stringify(r.j)?.slice(0, 120));
  r = await own.call('GET', '/api/auth/me');
  check('the session is the Owner’s, unrestricted', r.j?.owner === true && !r.j?.restricted, JSON.stringify(r.j?.restricted));
}
/* Changes to access are re-confirmed within ten minutes (§5.1). The browser
   shares this session, so re-confirming here re-confirms it there. A code is
   accepted once, so a fresh one waits for the next thirty-second step. */
async function ensureStepup() {
  if (Date.now() - stepupAt < 7 * 60_000) return;
  while (totpStep() <= lastStep) await new Promise((r) => setTimeout(r, 1000));
  lastStep = totpStep();
  const r = await own.call('POST', '/api/auth/stepup', { code: hotp(secret, lastStep) });
  if (r.status !== 200) throw new Error(`step-up refused: ${JSON.stringify(r.j)}`);
  stepupAt = Date.now();
}

/* ── the browser ─────────────────────────────────────────────────────── */
browser = await launchChromium();
const cookies = () => Object.entries(own.jar).map(([name, value]) => ({ name, value, domain: '127.0.0.1', path: '/',
  httpOnly: name !== 'fm_csrf', sameSite: name === 'fm_csrf' ? 'Strict' : 'Lax' }));
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, serviceWorkers: 'block' });
await ctx.addCookies(cookies());
const page = await ctx.newPage();
/* A step whose element never appears fails its own check and the run goes
   on, rather than one missing button hiding every check after it. */
page.setDefaultTimeout(15000);

/* Console errors, sorted into ours and the shell's (see the header). */
const refused = new Map();          // url → the body's error code, for 4xx answers
const mine = [];
const shell = [];
const watch = (p) => {
  p.on('response', async (res) => {
    if (res.status() < 400) return;
    let code = '';
    try { code = (await res.json())?.error || ''; } catch { /* not json */ }
    refused.set(res.url(), { status: res.status(), code });
  });
  p.on('pageerror', (e) => mine.push(`page error: ${e.message}`));
  p.on('console', (m) => {
    if (m.type() !== 'error') return;
    const url = m.location()?.url || '';
    const text = m.text();
    if (/Failed to load resource/.test(text) && url) {
      const path = new URL(url, BASE).pathname;
      const ours = /^\/api\/(auth|access)\//.test(path) || !path.startsWith('/api/');
      if (!ours) { shell.push({ url: path, status: /status of (\d+)/.exec(text)?.[1] || '?' }); return; }
    }
    mine.push(`${text} @ ${url}`);
  });
};
watch(page);
const settle = async (p = page) => {
  await p.waitForLoadState('networkidle').catch(() => {});
  await p.waitForTimeout(250);
};
const go = async (addr, { skin = 'arkiv', ui = 'desktop', p = page } = {}) => {
  await p.goto(`${BASE}/?ui=${ui}${skin ? `&skin=${skin}` : ''}#${addr}`, { waitUntil: 'domcontentloaded' });
  await p.waitForSelector('.acx-page', { timeout: 20000 });
  await settle(p);
};
const flash = async () => (await page.locator('[data-acx="flash"]').innerText().catch(() => '')).trim();
const waitFlash = async (re, ms = 15000) => {
  await page.waitForFunction((src) => new RegExp(src).test(document.querySelector('[data-acx="flash"]')?.innerText || ''), re.source, { timeout: ms })
    .catch(() => {});
  return flash();
};
/* Each numbered part runs to its end or fails one check saying where it
   stopped: a button that never appeared must not take every later check
   down with it (the reversions in the header each leave the rest running). */
const section = async (n, fn) => {
  try { await fn(); } catch (e) { check(`part ${n} ran to its end`, false, String(e.message || e).split('\n')[0].slice(0, 200)); }
};
const noErrorsSoFar = (where) => {
  const got = mine.splice(0);
  check(`${where}: no console error of the page’s own`, got.length === 0, got.join(' | ').slice(0, 600));
};

console.log('\n2 · People: invite a Cash desk person');
let inviteToken = null; let cashId = null;
await section('2', async () => {
  await ensureStepup();
  await go('access');
  check('the People tab opens for the Owner', await page.locator('[data-panel="acx-people"]').count() === 1);
  check('the Owner is listed', (await page.locator('[data-panel="acx-people"]').innerText()).includes(OWNER));
  const inv = page.locator('[data-panel="acx-invite"]');
  await inv.locator('[data-acx="invite-email"]').fill(CASH);
  await inv.locator('[data-acx="invite-name"]').fill('Test Cash Desk');
  await inv.locator('.acx-grant select').first().selectOption('CLK');
  await inv.locator('[data-acx="invite-reason"]').fill('Records cash handed in at the desk');
  await inv.locator('[data-acx="invite-send"]').click();
  await page.waitForSelector('[data-acx="invite"]', { timeout: 15000 }).catch(() => {});
  const link = await page.locator('[data-acx="invite"]').inputValue().catch(() => '');
  check('the invitation link is shown whole', link.startsWith(`${BASE}/signin#invite=`), link.slice(0, 60));
  check('…with how to send it and for how long', /privately[\s\S]*once, for 7 days/.test(await page.locator('[data-acx="invite-box"]').innerText().catch(() => '')));
  inviteToken = decodeURIComponent(link.split('#invite=')[1] || '');
  check('…and the new person is in the table', (await page.locator('[data-panel="acx-people"]').innerText()).includes('Test Cash Desk'));
  noErrorsSoFar('People');
});

console.log('\n3 · the invitation is accepted (as the invitee would, on /signin)');
const cash = agent();
await section('3', async () => {
  const r = await cash.call('POST', '/api/auth/link/accept', { token: inviteToken, password: CASH_PW });
  check('the link sets their password', r.status === 200 && r.j?.email === CASH, JSON.stringify(r.j));
  const again = await cash.call('POST', '/api/auth/link/accept', { token: inviteToken, password: CASH_PW });
  check('…and works only once', again.status === 410 && again.j?.error === 'used', JSON.stringify(again.j));
  const l = await cash.call('POST', '/api/auth/login', { email: CASH, password: CASH_PW });
  check('they can sign in', l.status === 200 && l.j?.ok === true, JSON.stringify(l.j));
  cashId = (await dbc.query('SELECT id FROM access_user WHERE email_norm = $1', [CASH])).rows[0]?.id;
  cashId = Number(cashId);
});

console.log('\n4 · One person: give Dispatcher, then revoke it');
await section('4', async () => {
  await ensureStepup();
  await go('access');
  await page.locator('[data-panel="acx-people"] a', { hasText: 'Test Cash Desk' }).first().click();
  await page.waitForSelector('[data-panel="acx-person-give"]', { timeout: 15000 });
  await settle();
  check('their page opens from the table', page.url().endsWith(`#access/person/${cashId}`), page.url());
  /* innerText is what the reader sees, so case-blind: Arkiv sets pills in capitals. */
  check('…showing Cash desk, in force', /Cash desk[\s\S]*in force/i.test(await page.locator('[data-panel="acx-person-grants"]').innerText()));
  const give = page.locator('[data-panel="acx-person-give"]');
  await give.locator('.acx-grant select').selectOption('DSP');
  await give.locator('[data-acx="grant-reason"]').fill('Covering the dispatch desk this week');
  await give.locator('[data-acx="grant-give"]').click();
  const f1 = await waitFlash(/Dispatcher given/);
  check('Dispatcher is given', /Dispatcher given to Test Cash Desk/.test(f1), f1);
  const row = page.locator('[data-panel="acx-person-grants"] tr', { hasText: 'Dispatcher' });
  check('…and listed on their page', await row.count() === 1);
  const g = (await dbc.query(`SELECT status FROM access_grant WHERE user_id = $1 AND role_code = 'DSP'`, [cashId])).rows[0];
  check('…and in force on the server', g?.status === 'active', JSON.stringify(g));
  if (await row.count() === 1) {
    await row.locator('button[data-revoke]').click();
    await page.locator('[data-acx="reason"]').fill('Cover ended');
    await page.locator('[data-acx="confirm"]').click();
  }
  const f2 = await waitFlash(/revoked/);
  check('Dispatcher is revoked', /Dispatcher revoked for Test Cash Desk/.test(f2), f2);
  check('…and gone from their page', await page.locator('[data-panel="acx-person-grants"] tr', { hasText: 'Dispatcher' }).count() === 0);
  const g2 = (await dbc.query(`SELECT status FROM access_grant WHERE user_id = $1 AND role_code = 'DSP'`, [cashId])).rows[0];
  check('…and revoked on the server', g2?.status === 'revoked', JSON.stringify(g2));
  noErrorsSoFar('One person');
});

console.log('\n5 · Teams: make one, add a member');
await section('5', async () => {
  await ensureStepup();
  await go('access/teams');
  await page.locator('[data-acx="team-name"]').fill('Cash office');
  await page.locator('[data-acx="team-create"]').click();
  const f = await waitFlash(/Made the team/);
  check('the team is made', /Made the team Cash office/.test(f), f);
  const team = page.locator('[data-team="Cash office"]');
  check('…and has its own panel', await team.count() === 1);
  await team.locator('[data-acx="member-pick"]').selectOption({ label: `Test Cash Desk (${CASH})` });
  await team.locator('[data-acx="member-add"]').click();
  const f2 = await waitFlash(/added to Cash office/);
  check('a member is added', /Test Cash Desk added to Cash office/.test(f2), f2);
  check('…and listed in the team', (await page.locator('[data-team="Cash office"]').innerText()).includes('Test Cash Desk'));
  noErrorsSoFar('Teams');
});

console.log('\n6 · Roles: the matrix, and a role of the company’s own');
await section('6', async () => {
  await ensureStepup();
  await go('access/roles');
  const n = await page.locator('[data-acx="matrix"] thead th[data-role]').count();
  check('the matrix has the fourteen built-in roles', n === 14, String(n));
  const rows = await page.locator('[data-acx="matrix"] tbody tr:not(.acx-grp)').count();
  check('…across the twenty-two classes', rows === 22, String(rows));
  await page.locator('[data-acx="role-base"]').selectOption('CLK');
  await page.locator('[data-acx="role-name"]').fill('Night cash desk');
  await page.locator('[data-acx="role-create"]').click();
  const f = await waitFlash(/Made the role/);
  check('a custom role is made from Cash desk', /Made the role Night cash desk/.test(f), f);
  check('…and joins the matrix', await page.locator('[data-acx="matrix"] thead th[data-role]').count() === 15);
  noErrorsSoFar('Roles');
});

console.log('\n7 · Requests: the cash-desk person asks; the Owner approves');
await section('7', async () => {
  const r = await cash.call('POST', '/api/auth/request', { view: 'revenue', class: 'REV', reason: 'Month-end revenue check' });
  check('the request is sent (as the cash-desk person)', r.status === 200 && r.j?.id, JSON.stringify(r.j));
  await ensureStepup();
  await go('access/requests');
  const card = page.locator(`[data-request="${r.j?.id}"]`);
  check('the request is listed with its reason', (await card.innerText().catch(() => '')).includes('Month-end revenue check'));
  check('…and the tab counts it', /Requests · 1/.test(await page.locator('#view .tabs').innerText()));
  await card.locator('.acx-grant select').selectOption('ANL');
  await card.locator('[data-acx="approve"]').click();
  const f = await waitFlash(/Approved/);
  check('the Owner approves it', /Approved: Analyst for Test Cash Desk/.test(f), f);
  const mineNow = await cash.call('GET', '/api/auth/requests');
  check('…and the person sees it approved', mineNow.j?.requests?.[0]?.status === 'approved', JSON.stringify(mineNow.j?.requests?.[0]?.status));
  check('…under Decided', /approved/i.test(await page.locator('[data-panel="acx-requests-done"]').innerText().catch(() => '')));
  noErrorsSoFar('Requests');
});

/* A review is a cycle of LINES since 2026-11-12 (api/access/reviews.js):
   one per role given directly and one per place in a team that holds a role.
   Cash office holds no role, so this review is the roles given directly —
   the Owner's own (theirs to leave to another Owner) and the cash-desk
   person's. */
console.log('\n8 · Reviews: open this quarter, attest the roles given directly');
await section('8', async () => {
  await ensureStepup();
  await go('access/reviews');
  await page.locator('[data-acx="review-open"]').click();
  const f = await waitFlash(/Opened|already/);
  check('this quarter’s review is opened, line by line', /^Opened: \d+ lines? to answer by \d+ \w+ \d{4}\./.test(f.trim()), f);
  const card = page.locator('[data-review-group="direct"]').first();
  const t = await card.innerText().catch(() => '');
  check('…listing the roles given directly, the cash-desk person’s among them', t.includes('Test Cash Desk'), t.slice(0, 200));
  check('…and the Owner’s own line, which they cannot attest', /You cannot confirm your own access/.test(t), t.slice(0, 200));
  /* Nothing is chosen for them since 2026-12-28: every line is answered by a
     press on it, or by "Keep all". Here: the cash-desk person's, kept. */
  await card.locator('.acx-rv:has-text("Test Cash Desk") input[type="radio"]').first().check();
  await card.locator('[data-acx="attest"]').click();
  const f2 = await waitFlash(/kept/);
  check('the line is confirmed and the person kept', /: 1 kept\./.test(f2), f2);
  noErrorsSoFar('Reviews');
});

console.log('\n9 · Screens: make a wall display, then switch it off');
await section('9', async () => {
  await ensureStepup();
  await go('access/screens');
  await page.locator('[data-acx="screen-name"]').fill('Office wall');
  await page.locator('[data-acx="screen-create"]').click();
  await page.waitForSelector('[data-acx="screen"]', { timeout: 15000 }).catch(() => {});
  const link = await page.locator('[data-acx="screen"]').inputValue().catch(() => '');
  check('the screen link is shown whole, once', link.startsWith(`${BASE}/signin#device=`), link.slice(0, 50));
  const off = page.locator('[data-panel="acx-screens"] button[data-off]');
  check('…and the screen is listed, on', await off.count() === 1);
  await off.click();
  await off.click();
  /* The link box above also says "switched off" (in its advice), so the wait
     is for the report of this change by name. */
  const f = await waitFlash(/Office wall is switched off/);
  check('the screen is switched off', /Office wall is switched off/.test(f), f);
  const d = (await dbc.query(`SELECT revoked_at FROM access_device WHERE name = 'Office wall'`)).rows[0];
  check('…on the server', d?.revoked_at != null);
  noErrorsSoFar('Screens');
});

console.log('\n10 · Audit: the rows, and the chain');
await section('10', async () => {
  await go('access/audit');
  await page.waitForSelector('[data-panel="acx-audit"] table', { timeout: 15000 }).catch(() => {});
  const rows = await page.locator('[data-panel="acx-audit"] tbody tr').count();
  check('the log lists what was just done', rows >= 10, String(rows));
  check('…in words', /Invited /.test(await page.locator('[data-panel="acx-audit"]').innerText()));
  await page.locator('[data-acx="chain-check"]').click();
  await page.waitForFunction(() => /^(No|Yes)\./.test(document.querySelector('[data-acx="chain"]')?.innerText || ''), null, { timeout: 45000 }).catch(() => {});
  const v = await page.locator('[data-acx="chain"]').innerText();
  check('the log is checked: nobody changed it', /^No\. All \d+ entries/.test(v.trim()), v);
  await page.locator('[data-acx="audit-kind"]').selectOption('access.');
  await settle();
  const actions = await page.locator('[data-panel="acx-audit"] [data-action]').evaluateAll((l) => l.map((e) => e.dataset.action));
  check('the kind filter narrows it', actions.length > 0 && actions.every((a) => a.startsWith('access.')), actions.slice(0, 4).join(','));
  noErrorsSoFar('Audit');
});

console.log('\n11 · Settings: require sign-in, then make it optional again');
await section('11', async () => {
  await ensureStepup();
  await go('access/settings');
  const panelMode = async () => { await page.reload({ waitUntil: 'domcontentloaded' }); await page.waitForSelector('[data-panel="acx-mode"]', { timeout: 20000 }); return page.locator('[data-panel="acx-mode"]').innerText(); };
  check('Settings says that sign-in is optional, and leads to the page with the switch', /Sign-in is optional/.test(await panelMode())
    && (await page.locator('[data-panel="acx-mode"] a[href="#access/ready"]').count()) === 1);
  /* Since 2026-12-28 the switch is on "Ready to switch on", and the server refuses it while one lost
     phone would shut every Owner out (test/golive.test.mjs has the rules). A second Owner is in here. */
  await go('access/ready');
  await page.locator('[data-panel="gl-switch"]').waitFor({ timeout: 15000 });
  check('with one Owner and no emergency code the switch is not offered, and the page says why',
    (await page.locator('[data-acx="switch"]').count()) === 0 && /There is no second way in/.test(await page.locator('[data-panel="gl-switch"]').innerText()));
  const sql = new pg.Client({ connectionString: DB_URL }); await sql.connect();
  await sql.query(`WITH u AS (INSERT INTO access_user (email, email_norm, name, status, password_hash, totp_enabled, recovery_codes, last_login_at)
    SELECT 'spare@example.test', 'spare@example.test', 'Spare Owner', 'active', password_hash, true, ARRAY['a','b','c','d','e'], now() FROM access_user WHERE password_hash IS NOT NULL LIMIT 1 RETURNING id)
    INSERT INTO access_grant (user_id, role_code) SELECT id, 'OWN' FROM u`);
  await go('access'); await go('access/ready');
  await page.locator('[data-acx="switch"]').click();
  const conf = await page.locator('[data-acx="switch-confirm"]').innerText();
  check('the confirmation says who cannot get in yet and how to go back', /Cannot get in yet|Everybody with an account has signed in once/.test(conf) && /To go back/.test(conf), conf.slice(0, 300));
  await page.locator('[data-acx="switch-yes"]').click();
  const f = await waitFlash(/asked to sign in/);
  check('sign-in is now required', /asked to sign in from now on/.test(f), f);
  await go('access/settings');
  check('…and Settings says that it is required once it is', /Sign-in is required/.test(await panelMode()));
  const anon = await (await fetch(`${BASE}/api/auth/me`)).json();
  check('…and the server says so to a stranger', anon.mode === 'enforced', anon.mode);
  const refusedAnon = await fetch(`${BASE}/api/kpis?days=1`);
  check('…and refuses a stranger the data', refusedAnon.status === 401, String(refusedAnon.status));
  await go('access/ready');
  await page.locator('[data-acx="switch-back"]').click();
  const f2 = await waitFlash(/optional again/);
  check('sign-in is optional again', /Sign-in is optional again/.test(f2), f2);
  const anon2 = await (await fetch(`${BASE}/api/auth/me`)).json();
  check('…on the server', anon2.mode === 'open', anon2.mode);
  await sql.query(`DELETE FROM access_user WHERE email_norm = 'spare@example.test'`); await sql.end();
  await go('access/settings');
  /* The 08:00 low-trips email's minimum (src/low_trips_email.js), which the
     operator asked to set "in admin panel" (2026-09-30). REVERSION (run
     2026-09-30): drop its panel from accessadmin.js -> 144 passed, 1 FAILED
     (the first check; the second is not reached without the field). */
  const trips = page.locator('[data-acx="low-trips"]');
  check('the minimum trips a day is on the settings page, showing 10', (await trips.count()) === 1 && (await trips.inputValue()) === '10',
    String(await trips.count()));
  if (await trips.count()) {
    await trips.fill('8');
    await page.locator('[data-acx="save-low_trips_min"]').click();
    const f3 = await waitFlash(/Saved: 8 trips/);
    const saved = await page.evaluate(() => fetch('/api/access/overview').then((r) => r.json()).then((j) => j.config?.low_trips_min));
    /* Since 2026-10-11 the setting is the minimum on an AVERAGE day: each
       weekday asks its own share of it (api/target_weights.js minimumOn). */
    check('…the Owner changes it to 8, is told so, and the server has 8',
      /Saved: 8 trips on an average day/.test(f3) && saved === 8, `${f3} / ${saved}`);
  }
  /* The monthly revenue target (api/revenue_target.js), the operator's of
     2026-10-02: on the settings page with the cars it will be shared over,
     what a figure comes to before Save, the Owner's save — with who — and the
     Today page leading with it. Three cars earned yesterday, AED 100 each.
     REVERSION (run 2026-10-02): drop targetPanel(host, ctx) from
     settingsTab -> 146 passed, 1 FAILED (the first; the other three need
     the box and are not reached). Divide a first save by the days LEFT in
     the preview -> 149 passed, 1 FAILED ("…says what a figure comes to"):
     the bug this check found, the preview reading AED 10,333.33 a car a
     day for a save that stored 10,000.00. */
  const yAt = new Date(Date.now() - 864e5).toISOString();
  for (let c = 1; c <= 3; c++) {
    await dbc.query(`INSERT INTO trip (platform, external_id, fleet_id, driver_ext_id, driver_name, plate, requested_at, status, payment_type, price, currency, raw)
      VALUES ('uber', $1, 'ecosine', $2, $3, $4, $5::timestamptz, 'completed', 'card', 100, 'AED', '{}'::jsonb)`,
    [`tgt-${c}`, `u-tgt-${c}`, `Test Driver T${c}`, `C${c}`, yAt]);
  }
  /* A real reload: go() to the address the page is already on is a same-
     document hash jump, and the panel would keep the figures it drew before
     these trips existed. */
  await go('access/settings');
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.acx-page', { timeout: 20000 });
  await settle();
  const tp = page.locator('[data-panel="acx-target"]');
  await page.waitForFunction(() => /cars earned/.test(document.querySelector('[data-panel="acx-target"]')?.innerText || ''), null, { timeout: 15000 }).catch(() => {});
  const tpText = async () => (await tp.innerText().catch(() => '')).replace(/\s+/g, ' ');
  check('the revenue target is on the settings page, with the cars it will be shared over',
    (await tp.count()) === 1 && /3 cars earned in the 7 days to yesterday; 3 earned yesterday/.test(await tpText()), (await tpText()).slice(0, 300));
  const dubaiNow = new Date(Date.now() + 4 * 3600e3);
  const D = new Date(Date.UTC(dubaiNow.getUTCFullYear(), dubaiNow.getUTCMonth() + 1, 0)).getUTCDate();
  const rateText = (930000 / (D * 3)).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  if (await page.locator('[data-acx="target-gross"]').count()) {
    await page.locator('[data-acx="target-gross"]').fill('930000');
    check('…and says what a figure comes to before it is saved', (await tpText()).includes(`AED ${rateText} a car a day over the 3 cars`),
      (await tpText()).slice(0, 400));
    await page.locator('[data-acx="target-save"]').click();
    await page.waitForFunction(() => /Saved:/.test(document.querySelector('[data-panel="acx-target"]')?.innerText || ''), null, { timeout: 15000 }).catch(() => {});
    const saved = (await dbc.query(`SELECT gross_target, cars, set_by_label FROM revenue_target ORDER BY id DESC LIMIT 1`)).rows[0];
    check('…the Owner saves it, is told so, and the server holds it with who saved it',
      /Saved: .* at AED 930,000\.00/.test(await tpText()) && Number(saved?.gross_target) === 930000 && saved.cars === 3 && saved.set_by_label === OWNER,
      `${(await tpText()).slice(0, 300)} / ${JSON.stringify(saved)}`);
    /* The first page (#target, 2026-10-02): the month and today, live. */
    await page.goto(`${BASE}/?ui=desktop&skin=arkiv#target`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => /AED 930,000\.00/.test(document.querySelector('#view .tg-page')?.innerText || ''), null, { timeout: 20000 }).catch(() => {});
    const panelText = (await page.locator('#view').innerText().catch(() => '')).replace(/\s+/g, ' ');
    check('…and the first page leads with it: the month target and what today needs',
      /AED 930,000\.00/.test(panelText) && /to earn/.test(panelText), panelText.slice(0, 300));
  }
  noErrorsSoFar('Settings');
});

/* ── every address, both widths ───────────────────────────────────────── */
/* The Classic screen was removed (2026-12-25): index.html stamps Arkiv on
   every load and no longer reads ?skin=, so the Classic half of this sweep
   would only sweep Arkiv a second time and then report that it "drew
   arkiv". The sweep keeps its look check, against Arkiv. */
console.log('\n12 · every address: no sideways scroll, no console error, in Arkiv, at 390px and 1440px');
const ADDRS = ['account', 'access', `access/person/${cashId}`, 'access/teams', 'access/roles', 'access/requests',
  'access/approvals', 'access/reviews', 'access/screens', 'access/audit', 'access/settings'];
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
/* Two measurements, because two things can scroll sideways. The PAGE'S OWN
   content: every element under .acx-page must end inside the viewport,
   except inside a box built to scroll (a table, the role matrix) — strict,
   always. And the DOCUMENT: when it scrolls sideways, the same look and width
   is measured on a control page these files have nothing to do with
   (#policy); if the control overflows just as far, the overflow is the
   shell's (app.js / app.css), printed with its width, and fails only under
   ACCESS_PAGES_STRICT. Wider than the control is ours, and fails. */
const shellWide = [];
const sweep = async ({ skin, width, ui = 'desktop', scheme = 'light', addrs = ADDRS }) => {
  const c = await browser.newContext({ viewport: { width, height: 900 }, serviceWorkers: 'block', colorScheme: scheme,
    ...(ui === 'phone' ? { hasTouch: true, isMobile: true } : {}) });
  await c.addCookies(cookies());
  const p = await c.newPage();
  watch(p);
  await p.goto(`${BASE}/?ui=${ui}&skin=${skin}#policy`, { waitUntil: 'domcontentloaded' });
  await settle(p);
  const control = await p.evaluate(() => document.documentElement.scrollWidth);
  const wide = []; const own = []; const broken = [];
  for (const a of addrs) {
    await go(a, { skin, ui, p });
    const m = await p.evaluate(() => {
      const iw = innerWidth;
      const past = [];
      for (const n of document.querySelectorAll('.acx-page, .acx-page *')) {
        /* .acx-tablewrap too: the class-targets table's own sideways scroller
           (access.css, overflow-x: auto; max-width: 100%). Found when this
           file first ran with a Postgres in reach, 2026-11-03: the table
           scrolls inside it at 390px and the page does not. */
        if (n.parentElement?.closest('.tscroll, .acx-scroll, .acx-tablewrap')) continue;
        const r = n.getBoundingClientRect();
        if (r.width > 0 && r.right > iw + 0.5) past.push(`${n.tagName.toLowerCase()}.${String(n.className).split(' ')[0]} ${Math.round(r.right)}`);
      }
      return { sw: document.documentElement.scrollWidth, iw, past: past.slice(0, 4),
        skin: getComputedStyle(document.documentElement).getPropertyValue('--pg-contract').trim() === '1' ? 'arkiv' : 'classic',
        failed: /Could not load this view|This page did not open/.test(document.body.innerText) };
    });
    if (m.past.length) own.push(`#${a}: ${m.past.join(', ')}`);
    if (m.sw > m.iw) (m.sw > control ? wide : shellWide).push(`#${a} ${m.sw}>${m.iw} (${skin}, ${scheme}, ${ui})`);
    if (m.failed || m.skin !== skin) broken.push(`#${a}${m.failed ? ' failed to render' : ` drew ${m.skin}`}`);
    if (SHOTS) await p.screenshot({ path: `${SHOTS}/${ui}-${skin}-${scheme}-${width}-${a.replace(/\//g, '_')}.png`, fullPage: true });
  }
  await c.close();
  const tag = `${skin}, ${scheme}, ${ui} at ${width}px`;
  check(`${tag}: every address rendered in its look`, broken.length === 0, broken.join(' · '));
  check(`${tag}: nothing on these pages reaches past the screen's edge`, own.length === 0, own.join(' · '));
  check(`${tag}: the document scrolls sideways no further than a control page does (#policy, ${control}px)`, wide.length === 0, wide.join(' · '));
  noErrorsSoFar(tag);
};
/* A stored login locked with a key this server does not have, as after a changed
   SETTINGS_KEY; read in 13b (looked at once a minute, so it is put in early). */
await dbc.query("INSERT INTO app_setting (key, value, is_secret) VALUES ('TEST_ONLY_LOGIN', 'v1:bm90LW91ci1rZXk=:AAAA:AAAA', true)");
for (const width of [390, 1440]) await sweep({ skin: 'arkiv', width });
await sweep({ skin: 'arkiv', width: 390, scheme: 'dark', addrs: ['account', 'access', 'access/roles', 'access/settings'] });
await sweep({ skin: 'arkiv', width: 390, ui: 'phone', addrs: ['account', 'access', 'access/roles'] });

console.log('\n13 · Your account: sessions, preview as Dispatcher, the look');
await section('13', async () => {
  await go('account');
  const s = await page.locator('[data-panel="acct-sessions"]').innerText();
  check('the sessions list shows which one this is', /this one/i.test(s), s.slice(0, 120));
  check('…and how long it lasts, and a phone', /signs you out after 12 hours without use/.test(s) && /stays signed in for 7 days/.test(s), s.slice(0, 300));
  const you = page.locator('[data-panel="acct-you"]');
  await you.locator('[data-acx="my-name"] button').click();
  await you.locator('[data-acx="my-name"] input').fill('Test Owner One');
  await you.locator('[data-acx="my-name"] button[type=submit]').click();
  await page.waitForFunction(() => /Test Owner One/.test(document.querySelector('[data-acx="my-name"]')?.innerText || ''), null, { timeout: 8000 }).catch(() => {});
  check('a person can change their own name', (await own.call('GET', '/api/auth/me')).j?.user?.name === 'Test Owner One');

  /* ── the emergency code (2026-12-28) ────────────────────────────────── */
  await ensureStepup();
  const em = page.locator('[data-panel="acct-emergency"]');
  await page.waitForSelector('[data-acx="emergency-make"]');
  check('an Owner is told there is no emergency code yet', /There is no emergency code/.test(await em.innerText()), await em.innerText());
  await em.locator('[data-acx="emergency-make"]').click();
  await page.waitForSelector('[data-acx="emergency-code"]');
  const code = await em.locator('[data-acx="emergency-code"]').innerText();
  check('…makes one, shown once: six words and four digits', /^([a-z]+-){6}\d{4}$/.test(code.trim()), code.length + ' characters');
  if (SHOTS) await em.screenshot({ path: `${SHOTS}/emergency-code.png` });
  /* What goes on paper: the sheet, and nothing of the page. */
  await page.evaluate(() => { window.print = () => { window.printed = true; }; });
  await em.locator('button', { hasText: 'Print it' }).click();
  await page.emulateMedia({ media: 'print' });
  const paper = await page.evaluate(() => ({ asked: window.printed, body: [...document.body.children].filter((e) => getComputedStyle(e).display !== 'none' && e.tagName !== 'SCRIPT').map((e) => e.className),
    text: document.querySelector('.acx-sheet')?.innerText || '' }));
  check('…printed as one sheet with the code and what to do with it', paper.asked && JSON.stringify(paper.body) === '["acx-sheet"]'
    && paper.text.includes(code.trim()) && /I am an Owner and cannot get in/.test(paper.text), JSON.stringify(paper).slice(0, 300).replace(code.trim(), '(code)'));
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/emergency-sheet.png` });
  await page.emulateMedia({ media: null });
  await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
  check('…and the page is back after printing', await page.evaluate(() => !document.querySelector('.acx-sheet') && !document.body.classList.contains('acx-printing')));
  await em.locator('button', { hasText: 'I have put it away' }).click();
  await page.waitForFunction(() => /A code was made on/.test(document.querySelector('[data-panel="acct-emergency"]')?.innerText || ''), null, { timeout: 8000 }).catch(() => {});
  check('…then only the day it was made is shown', /Kept[\s\S]*A code was made on/i.test(await em.innerText()) && !(await em.innerText()).includes(code.trim()));

  /* What the page is there to say stands on it: focus.js folds a sentence of
     more than fifteen words, and the state of two-step was one of them. */
  check('nothing a person must know is folded away', await page.evaluate(() => ['acct-emergency', 'acct-twostep', 'acct-mobile', 'acct-sessions']
    .every((n) => [...document.querySelectorAll(`[data-panel="${n}"] .acx-p, [data-panel="${n}"] .note`)].every((e) => e.offsetParent !== null && e.scrollWidth <= e.clientWidth + 1))));

  /* The same four panels in the phone build: big enough to press and to read,
     with the longest things open (the setup steps, a new emergency code). */
  const phone = await ctx.newPage();
  watch(phone);
  await phone.setViewportSize({ width: 390, height: 844 });
  await go('account', { ui: 'phone', p: phone });
  await phone.locator('[data-panel="acct-emergency"] [data-acx="emergency-make"]').click();
  await phone.waitForSelector('[data-acx="emergency-code"]');
  await phone.locator('[data-acx="totp-move"]').click();
  await phone.waitForSelector('[data-acx="secret"]');
  const small = await phone.evaluate(() => {
    const bad = [];
    for (const n of ['acct-you', 'acct-emergency', 'acct-twostep', 'acct-mobile', 'acct-sessions']) {
      const p = document.querySelector(`[data-panel="${n}"]`);
      for (const e of p.querySelectorAll('button, a.btn, input')) if (e.offsetParent && e.getBoundingClientRect().height < 43.5) bad.push(`${n}: ${e.innerText || e.tagName} ${Math.round(e.getBoundingClientRect().height)}px high`);
      for (const e of p.querySelectorAll('*')) {
        if (e.offsetParent && [...e.childNodes].some((c) => c.nodeType === 3 && c.textContent.trim()) && parseFloat(getComputedStyle(e).fontSize) < 11.99) bad.push(`${n}: "${e.innerText.slice(0, 20)}" ${getComputedStyle(e).fontSize}`);
        if (e.offsetParent && !e.closest('thead') && e.getBoundingClientRect().right > 390.5) bad.push(`${n}: ${e.className || e.tagName} is wider than the screen`);
      }
    }
    return bad;
  });
  check('in the phone build every control is 44px, every text 12px, nothing wider than the screen', !small.length, small.slice(0, 8).join(' | '));
  if (SHOTS) for (const n of ['acct-emergency', 'acct-twostep', 'acct-sessions']) await phone.locator(`[data-panel="${n}"]`).screenshot({ path: `${SHOTS}/phone-${n}.png` });
  await phone.close();

  /* ── the recovery codes ──────────────────────────────────────────────── */
  const two = page.locator('[data-panel="acct-twostep"]');
  check('two-step says the ten codes were never confirmed as kept', /Did you keep your 10 recovery codes\?/.test(await two.innerText()), await two.innerText());
  await two.locator('[data-acx="recovery-new"]').click();
  await page.waitForSelector('[data-acx="recovery-codes"]');
  check('new ones are shown', await two.locator('[data-acx="recovery-codes"] li').count() === 10);
  if (SHOTS) await two.screenshot({ path: `${SHOTS}/recovery-new.png` });
  await two.locator('[data-acx="recovery-kept"]').click();
  await page.waitForFunction(() => /Recovery codes: 10 left/.test(document.querySelector('[data-panel="acct-twostep"]')?.innerText || ''), null, { timeout: 8000 }).catch(() => {});
  check('…and once confirmed, counted', /Recovery codes: 10 left/.test(await two.innerText()), await two.innerText());
  await two.locator('[data-acx="totp-move"]').click();
  await page.waitForSelector('[data-acx="secret"]');
  const k1 = await two.locator('[data-acx="secret"]').innerText();
  check('two-step can move to another phone, with a key, a picture and a button', await two.locator('[data-acx="otpauth"][href^="otpauth://"]').count() === 1 && await two.locator('[data-acx="qr"] svg').count() === 1);
  await two.locator('[data-acx="totp-fresh"]').click();
  await page.waitForFunction((k) => { const t = document.querySelector('[data-acx="secret"]')?.innerText; return t && t !== k; }, k1, { timeout: 8000 }).catch(() => {});
  check('…and "Start with a new key" gives another', await two.locator('[data-acx="secret"]').innerText() !== k1);
  if (SHOTS) await two.screenshot({ path: `${SHOTS}/totp-move.png` });
  check('…while the old phone still works', (await own.call('GET', '/api/auth/me')).j?.user?.totp === true);
  noErrorsSoFar('The account page');
  check('your roles are listed', /Owner[\s\S]*every fleet/.test(await page.locator('[data-panel="acct-you"]').innerText()));
  await page.locator('[data-acx="preview-role"]').selectOption('DSP');
  await Promise.all([page.waitForEvent('load'), page.locator('[data-acx="start-preview"]').click()]);
  await page.waitForSelector('#previewBand', { timeout: 20000 }).catch(() => {});
  await settle();
  /* It opens the role's own first page, not the account page again (2026-12-28). */
  check('…it opens a page of that role', !/account/.test(page.url()) && await page.locator('.access-closed').count() === 0, page.url());
  await go('account');
  const me = await own.call('GET', '/api/auth/me');
  check('preview as Dispatcher starts', me.j?.preview === 'DSP', me.j?.preview);
  check('…and the page says it is read-only', /what Dispatcher sees\. Nothing can be changed/i.test(await page.locator('#previewBand').innerText().catch(() => '')));
  check('…and shows what a Dispatcher sees', /Not shown[\s\S]*driver cash/.test(await page.locator('[data-panel="acct-sees"]').innerText()));
  await go('access', { skin: 'arkiv' });
  check('Access is closed while previewing, with the reason', /cannot be changed while you preview/.test(await page.locator('.access-closed').innerText().catch(() => '')));
  await go('account');
  await Promise.all([page.waitForEvent('load'), page.locator('[data-acx="end-preview"]').click()]);
  await page.waitForSelector('[data-panel="acct-you"]', { timeout: 20000 });
  await settle();
  const me2 = await own.call('GET', '/api/auth/me');
  check('the preview ends', me2.j?.preview === null, String(me2.j?.preview));
  /* The preview's own refusals (a Dispatcher is not shown the shell's money
     strip) are the shell's; this page's are still counted. */
  noErrorsSoFar('Account and preview');

  /* The look is not a choice any more (Classic removed, 2026-12-25): the
     account page offers no switch, the page is Arkiv with a stored Classic
     choice, with ?skin=classic in the address, and with a Classic look on
     the account, and a request to keep one changes nothing. */
  const skinNow = () => page.evaluate(() => (getComputedStyle(document.documentElement).getPropertyValue('--pg-contract').trim() === '1' ? 'arkiv' : 'classic'));
  await page.evaluate(() => { try { localStorage.setItem('fleet.skin', 'classic'); } catch { /* refused */ } });
  await page.goto(`${BASE}/?ui=desktop&skin=classic#account`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-panel="acct-sessions"]');
  await settle();
  check('Arkiv, with Classic stored and asked for in the address', await skinNow() === 'arkiv');
  check('…the stored choice is forgotten', await page.evaluate(() => localStorage.getItem('fleet.skin')) === null);
  check('…and the account page offers no look switch', await page.locator('[data-panel="acct-look"], [data-acx^="look-"]').count() === 0);
  const p1 = await own.call('POST', '/api/auth/prefs', { look: 'classic' });
  check('…a request to keep Classic on the account keeps nothing', p1.status === 200 && p1.j?.prefs?.look === undefined, JSON.stringify(p1.j));
  noErrorsSoFar('The look');

  /* The mobile a reset code goes to (2026-09-28). This server has no SMS
     token, so a send cannot happen: the panel must say so in the server's
     words rather than pretend a code is on its way (and, since 2026-12-28,
     offer no box at all). */
  const mob = page.locator('[data-panel="acct-mobile"]');
  check('the account page has the mobile for a forgotten password', await mob.count() === 1
    && /forgotten password/i.test(await mob.innerText()), await mob.innerText().catch(() => ''));
  check('…and with no text service set up it says so, and offers no box that cannot work',
    /cannot send text messages yet/i.test(await mob.innerText()) && await mob.locator('input').count() === 0, await mob.innerText());
  await ensureStepup();
  const noText = await own.call('POST', '/api/auth/phone', { phone: '050 123 4567' });
  check('…and the server says the same', noText.status === 503 && noText.j?.error === 'cannot_send', JSON.stringify(noText.j));
  const otherErrors = mine.splice(0);
  check('…and the page raised no other console error', otherErrors.length === 0, otherErrors.join(' | ').slice(0, 400));
});

console.log('\n13b · a lost or changed key is said on Collection health');
await section('13b', async () => {
  let told = null;
  for (const t0 = Date.now(); !told && Date.now() - t0 < 65_000;) { told = (await own.call('GET', '/api/auth/me')).j?.problems?.[0]; if (!told) await new Promise((r) => setTimeout(r, 2000)); }
  check('the server tells the Owner', told?.code === 'settings_key' && /1 stored platform login cannot be read/.test(told.detail), JSON.stringify(told));
  await page.goto(`${BASE}/?ui=desktop#sources`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => /SETTINGS_KEY/.test(document.querySelector('.note.err')?.innerText || ''), null, { timeout: 20000 }).catch(() => {});
  const seen = await page.evaluate(() => { const n = [...document.querySelectorAll('.note.err')].find((e) => /SETTINGS_KEY/.test(e.innerText)); return n && { text: n.innerText, whole: n.scrollWidth <= n.clientWidth + 1, shown: n.offsetParent !== null }; });
  check('Collection health says it whole, with what to do', seen?.shown && seen.whole && /Put the old value back and restart the app/.test(seen.text), JSON.stringify(seen));
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/sources-key.png` });
  await dbc.query("DELETE FROM app_setting WHERE key = 'TEST_ONLY_LOGIN'");
  noErrorsSoFar('Collection health');
});

console.log('\n14 · the same pages for an Access admin, and for someone who manages nothing');
await section('14', async () => {
  /* An Access admin, invited through the API (the page's invite is proven in
     2), who must set up two-step before anything opens (policy: admins). */
  await ensureStepup();
  const inv = await own.call('POST', '/api/access/users', { email: 'access.admin@example.test', name: 'Test Access Admin',
    grants: [{ role: 'ACC', fleets: null }], reason: 'Runs access day to day' });
  check('an Access admin is invited', inv.status === 200, JSON.stringify(inv.j).slice(0, 160));
  const acc = agent();
  await acc.call('POST', '/api/auth/link/accept', { token: decodeURIComponent(inv.j?.link?.split('#invite=')[1] || ''), password: 'slate orbit fern 9031' });
  await acc.call('POST', '/api/auth/login', { email: 'access.admin@example.test', password: 'slate orbit fern 9031' });
  const setup = await acc.call('POST', '/api/auth/totp/setup', {});
  const en = await acc.call('POST', '/api/auth/totp/enable', { code: hotp(setup.j?.secret, totpStep()) });
  check('…signs in and sets up two-step', en.status === 200, JSON.stringify(en.j).slice(0, 120));
  const c2 = await browser.newContext({ viewport: { width: 1440, height: 900 }, serviceWorkers: 'block' });
  await c2.addCookies(Object.entries(acc.jar).map(([name, value]) => ({ name, value, domain: '127.0.0.1', path: '/',
    httpOnly: name !== 'fm_csrf', sameSite: name === 'fm_csrf' ? 'Strict' : 'Lax' })));
  const p2 = await c2.newPage();
  watch(p2);
  await go('access', { p: p2 });
  check('People opens for an Access admin', await p2.locator('[data-panel="acx-people"]').count() === 1);
  await go(`access/person/${cashId}`, { p: p2 });
  /* An Access admin never gets the link itself (2026-12-28): it is sent to the
     person's own address, and this server can send nothing. REVERSION: give the
     link back in routes.js — the second check fails. */
  check('an Access admin is not offered to see the link', await p2.locator('[data-acx="reset"]').count() === 0);
  await p2.locator('[data-acx="link-open"]').click();
  const reset = await p2.locator('.acx-page').innerText();
  check('a new link that nothing can carry says why, and cannot be pressed', /not set up/i.test(reset) && await p2.locator('[data-acx="send-go"]').isDisabled(), reset.slice(-500));
  check('…and shows no link', !/signin#/.test(reset) && await p2.locator('[data-acx="reset-box"]').count() === 0);
  const give = p2.locator('[data-panel="acx-person-give"]');
  /* Since 2026-12-28 an Access admin prepares a sensitive role for an Owner to approve (ULM-DESIGN 17.2
     point 7); making somebody an Owner stays an Owner's. */
  await give.locator('.acx-grant select').selectOption('OWN');
  await give.locator('[data-acx="grant-reason"]').fill('Month end');
  await give.locator('[data-acx="grant-give"]').click();
  await p2.waitForFunction(() => /Only an Owner can make/.test(document.querySelector('[data-panel="acx-person-give"] .acx-msg')?.textContent || ''), null, { timeout: 15000 }).catch(() => {});
  const refusal = await give.locator('.acx-msg').innerText();
  check('the ceiling: the server’s refusal is shown in place, in its words', /Only an Owner can make somebody an Owner/.test(refusal), refusal);
  /* That refusal is a 403 the browser logs; it is the one this step caused on purpose. */
  const expected = mine.filter((m) => /status of 403/.test(m) && /\/api\/access\/grants/.test(m));
  mine.splice(0, mine.length, ...mine.filter((m) => !expected.includes(m)));
  check('…and it is the only console error it caused', expected.length === 1, String(expected.length));
  await go('access/settings', { p: p2 });
  check('Settings are read-only for an Access admin, and say so', /Only an Owner changes these/.test(await p2.locator('.acx-tab').innerText())
    && await p2.locator('[data-acx="save-mfa"]').isDisabled());
  await go('access/audit', { p: p2 });
  await p2.waitForSelector('[data-panel="acx-audit"] table', { timeout: 15000 }).catch(() => {});
  check('the audit log opens for an Access admin', await p2.locator('[data-panel="acx-audit"] tbody tr').count() > 5);
  await go('access/approvals', { p: p2 });
  check('Approvals opens for an Access admin', await p2.locator('[data-panel="acx-approvals"]').count() === 1);
  await go('account', { p: p2 });
  check('their account lists the Access admin role, and no preview', /Access admin/.test(await p2.locator('[data-panel="acct-you"]').innerText())
    && await p2.locator('[data-panel="acct-preview"]').count() === 0);
  await c2.close();
  noErrorsSoFar('Access admin');

  /* The cash-desk person (Cash desk, Analyst from the request, the Cash office team). */
  const c3 = await browser.newContext({ viewport: { width: 390, height: 900 }, serviceWorkers: 'block' });
  await c3.addCookies(Object.entries(cash.jar).map(([name, value]) => ({ name, value, domain: '127.0.0.1', path: '/',
    httpOnly: name !== 'fm_csrf', sameSite: name === 'fm_csrf' ? 'Strict' : 'Lax' })));
  const p3 = await c3.newPage();
  watch(p3);
  await go('access', { p: p3 });
  check('Access is closed to someone who manages nothing, with the reason', /Access is managed by the Owner and Access admins/.test(await p3.locator('.access-closed').innerText().catch(() => '')));
  check('…and offers to ask for it', await p3.locator('.access-closed form.ac-ask').count() === 1);
  await go('account', { p: p3 });
  const you = await p3.locator('[data-panel="acct-you"]').innerText();
  check('their account lists their roles and team', /Cash desk/.test(you) && /Analyst/.test(you) && /Cash office/.test(you), you.slice(0, 200));
  check('…the answer to their request', /approved/i.test(await p3.locator('[data-panel="acct-requests"]').innerText()));
  check('…and what they are not shown', /Not shown[\s\S]*contact details/.test(await p3.locator('[data-panel="acct-sees"]').innerText()));
  check('…with no preview (Owners only)', await p3.locator('[data-panel="acct-preview"]').count() === 0);
  const w = await p3.evaluate(() => [document.documentElement.scrollWidth, innerWidth]);
  check('…and nothing scrolls sideways at 390px (Arkiv)', w[0] <= w[1], w.join('>'));
  await c3.close();
  noErrorsSoFar('Someone who manages nothing');
});

console.log('\n15 · Driver messages: what was texted and held back, signed in and not');
await section('15', async () => {
  /* Synthetic: a driver named for the test and a 97150000000x number. */
  await dbc.query(`INSERT INTO fleet (id, name) VALUES ('ecosine', 'Ecosine') ON CONFLICT DO NOTHING`);
  const { rows: [d] } = await dbc.query(`INSERT INTO driver (fleet_id, full_name) VALUES ('ecosine', 'Test Messages Driver') RETURNING id`);
  await dbc.query(
    `INSERT INTO sms_outbox (kind, dedupe_key, person_id, destination, sender, message_text, status, hold_reason,
       provider_message_id, business_day, detail, sent_at)
     VALUES ('cash_deposit', 'test-cash-1', $1, '971500000009', 'ECOSINE',
             'Please deposit AED 110.50 of cash you received yesterday. Talk to your supervisor on WhatsApp.',
             'sent', NULL, '2026092800000000001', current_date - 1, '{"amount":110.5,"source":"uber"}', now()),
            ('trip_register', 'test-trip-1', $1, NULL, NULL,
             'Please Register your trip from Al Garhoud to Deira - 12 km with your supervisor - ADMIN.',
             'held', 'number_shared', NULL, current_date, '{"tier":"bracketed"}', NULL)`, [d.id]);
  await page.goto(`${BASE}/?ui=desktop&skin=arkiv#messages`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-panel="msg-log"]', { timeout: 20000 });
  await settle();
  const t = await page.locator('[data-panel="msg-log"]').innerText();
  check('the log lists a message sent, with its words, its driver and the number', /Please deposit AED 110\.50/.test(t)
    && /Test Messages Driver/.test(t) && /971500000009/.test(t), t.slice(0, 300));
  check('…and one held back, with the reason in words', /held back/i.test(t) && /also on another driver/i.test(t), t.slice(0, 300));
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/messages-log-1440.png`, fullPage: true });
  await page.goto(`${BASE}/?ui=desktop&skin=arkiv#messages/next`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-panel="msg-next"] button[data-k="trip"]', { timeout: 20000 });
  await page.locator('[data-panel="msg-next"] button[data-k="trip"]').click();
  /* The answer itself, not the panel's caption (which says "nothing is
     sent" before anything has loaded): the result host holds something
     other than the loading skeleton. */
  await page.waitForSelector('[data-msg-out] > :not(.skel)', { timeout: 30000 });
  const n = await page.locator('[data-panel="msg-next"]').innerText();
  check('the dry run of the trip requests answers in words', /No journey with no booking|journey/i.test(n), n.slice(0, 200));
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/messages-next-1440.png`, fullPage: true });
  noErrorsSoFar('Driver messages');
  /* Signed out, in open mode: the page says why and offers the way in, and
     the API answers nothing about a driver. */
  const c4 = await browser.newContext({ viewport: { width: 390, height: 900 }, serviceWorkers: 'block' });
  const p4 = await c4.newPage();
  await p4.goto(`${BASE}/?ui=desktop#messages`, { waitUntil: 'domcontentloaded' });
  await p4.waitForSelector('.access-closed', { timeout: 20000 });
  const a = await p4.locator('.access-closed').innerText();
  check('signed out: the page says it needs a sign-in, and why', /Sign in to see this page/i.test(a) && /mobile numbers/i.test(a), a.slice(0, 160));
  if (SHOTS) await p4.screenshot({ path: `${SHOTS}/messages-signedout-390.png`, fullPage: true });
  await c4.close();
  const anon = await fetch(`${BASE}/api/sms/log`);
  const body = await anon.json();
  check('…and the API, asked with no session, refuses and names nobody', anon.status === 401 && !body.rows);
});

console.log('\n16 · The money workbook: the button, the file, a refusal');
await section('16', async () => {
  /* A cash trip two hours ago on an account no person holds yet (synthetic). */
  await dbc.query(`INSERT INTO trip (platform, external_id, fleet_id, driver_ext_id, driver_name, plate, requested_at, ended_at,
                                     status, payment_type, price, currency, raw)
                   VALUES ('bolt', 'xl-1', 'ecosine', 'b-xl', 'Test Workbook Driver', 'X1', now() - interval '2 hours',
                           now() - interval '100 minutes', 'completed', 'cash', 42.5, 'AED', '{}')`);
  await page.goto(`${BASE}/?ui=desktop&skin=arkiv#settlement`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#xlsxBtn:not([hidden])', { timeout: 20000 });
  await settle();
  check('a Finance page offers the workbook beside its dates', (await page.locator('#xlsxBtn').innerText()).trim() === 'Excel ⤓');
  const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 90000 }), page.click('#xlsxBtn')]);
  const file = readWorkbook(readFileSync(await dl.path()));
  check('the download is named for its dates', /^cash-and-money-\d{4}-\d{2}-\d{2}-to-\d{4}-\d{2}-\d{2}\.xlsx$/.test(dl.suggestedFilename()), dl.suggestedFilename());
  check('…and opens as the workbook, cash to collect first after the notes',
    file.sheetNames.slice(0, 3).join('|') === 'Read me|Cash to collect|Cash by day', file.sheetNames.join('|'));
  const cc = sheetNamed(file, 'Cash to collect').rows;
  const row = cc.find((r) => /Test Workbook Driver/.test(String(r[0] || '')));
  check('…with the cash trip on it, in AED, as a number', row && row.includes(42.5), JSON.stringify(row));
  noErrorsSoFar('The money workbook');
  await page.goto(`${BASE}/?ui=desktop&skin=arkiv#vehicles`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1500);
  check('a Fleet page does not offer it', await page.locator('#xlsxBtn').isHidden());
  const { rows: [d] } = await dbc.query(`SELECT id FROM driver WHERE full_name = 'Test Messages Driver'`);
  if (d) {
    await page.goto(`${BASE}/?ui=desktop&skin=arkiv#driver/p${d.id}`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#xlsxBtn:not([hidden])', { timeout: 20000 });
    check('a driver’s own page offers that driver’s file', (await page.locator('#xlsxBtn').innerText()).trim() === 'Excel ⤓ this driver');
  }
  /* Over a year: refused, and said beside the button — the reader stays on the page. */
  await page.goto(`${BASE}/?ui=desktop&skin=arkiv#settlement?from=2020-01-01&to=2026-09-28`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#xlsxBtn:not([hidden])', { timeout: 20000 });
  await settle();
  await page.click('#xlsxBtn');
  await page.waitForSelector('#xlsxMsg:not([hidden])', { timeout: 30000 });
  const why = await page.locator('#xlsxMsg').innerText();
  check('a range over a year is refused with the reason, on the page', /built for up to 366 days/.test(why) && /#settlement/.test(page.url()), why);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/workbook-refused-1440.png` });
  /* That 413 was asked for. Chromium logs it as a failed resource, which the
     watcher files as the shell's; it is this check's, so it is taken back
     out — by URL and status, so any other refusal still counts. */
  for (let i = shell.length - 1; i >= 0; i--) {
    if (shell[i].url === '/api/export/money.xlsx' && shell[i].status === '413') shell.splice(i, 1);
  }
  noErrorsSoFar('The money workbook, refused');
});

/* ── the shell's own sideways scroll, printed rather than hidden ───────── */
if (shellWide.length) {
  console.log(`\n  note: the shell scrolls sideways on ${shellWide.length} address(es), exactly as far as on #policy — not these pages: ${[...new Set(shellWide.map((x) => x.replace(/^#\S+ /, '')))].join('; ')}`);
  if (STRICT) check('ACCESS_PAGES_STRICT: the document never scrolls sideways', false, shellWide.slice(0, 6).join(' · '));
}

/* ── the shell's refusals, printed rather than hidden ───────────────────── */
const byUrl = new Map();
for (const s of shell) {
  const u = s.url;
  const why = [...refused.entries()].find(([k]) => new URL(k).pathname === u)?.[1]?.code || '';
  byUrl.set(u, `${s.status}${why ? ` ${why}` : ''}`);
}
if (byUrl.size) {
  const list = [...byUrl.entries()].map(([u, w]) => `${u} (${w})`).join(', ');
  console.log(`\n  note: the shell around these pages (app.js) had ${shell.length} request(s) refused, which is not these pages: ${list}`);
  const unexplained = [...byUrl.values()].filter((w) => !/withheld|undeclared|fleet_scope|signin|preview/.test(w));
  check('every shell refusal is the access layer’s own (withheld, undeclared, previewing)', unexplained.length === 0, unexplained.join(', '));
  if (STRICT) check('ACCESS_PAGES_STRICT: no shell refusal at all', false, list);
}

console.log(`\n${pass} passed, ${fail} failed`);
await finish(fail ? 1 : 0);
