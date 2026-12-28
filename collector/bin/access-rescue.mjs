#!/usr/bin/env node
/* THE WAY BACK IN, FROM THE HOSTING CONSOLE (docs/ULM-DESIGN.md §17.2 point 2, §17.3).
   ─────────────────────────────────────────────────────────────────────────
   DigitalOcean, the app, Console, the API component. Then one of

     node bin/access-rescue.mjs status
         who the Owners are (names shortened), when each last signed in, whether an emergency
         code is put away, and whether a link could reach them today
     node bin/access-rescue.mjs owner-link <sign-in name>
         a one-hour link to that Owner's own e-mail or mobile. The same as
         OWNER_RESCUE (api/access/rescue.js), without a restart
     node bin/access-rescue.mjs first-password
         a password for the first Owner, and the line to put in
         BOOTSTRAP_OWNER_PASSWORD_HASH. Needs no database: it can be run anywhere

   The link is never printed. Whoever can open this console can already read the
   database; what they must not be able to do is become an Owner without the Owner
   being told, so the link goes to the Owner and every Owner is written to when it
   is used. */
import { fileURLToPath } from 'node:url';
import { generatePassword, hashPassword } from '../api/access/crypto.js';
import * as svc from '../api/access/service.js';
import { sendOwnerLink, rescueState, keyState } from '../api/access/rescue.js';
import { waysToSend } from '../api/access/send_link.js';

const USE = 'Use: node bin/access-rescue.mjs status | owner-link <sign-in name> | first-password';
const day = (t) => (t ? `${new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Dubai', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(new Date(t))} (Dubai)` : null);
/* The console keeps what it shows, so an address is shown by its two ends: enough
   for the person who knows it, no use to anybody else. */
export const shortName = (s) => (svc.isMobileName(s) ? `mobile ending ${String(s).slice(-4)}`
  : String(s || '').replace(/^(.).*?(@.*)$/, '$1…$2'));

/** → the exit code. `db`, `out`, `mailHttp` and `smsSend` are the test's. */
export async function main(argv, { db, out = console.log, mailHttp, smsSend } = {}) {
  const [what, ...rest] = argv;
  if (what === 'first-password') {
    const password = generatePassword();
    out('The first Owner signs in with this password and chooses their own at once:');
    out(`\n    ${password}\n`);
    out('Put this line in the hosting settings as BOOTSTRAP_OWNER_PASSWORD_HASH, and the Owner\u2019s e-mail address (or UAE mobile) as BOOTSTRAP_OWNER_EMAIL:');
    out(`\n    ${hashPassword(password)}\n`);
    out('Then restart the app. It works until the first Owner has signed in once. Write the password down now: it is not kept anywhere.');
    return 0;
  }
  if (what === 'status') {
    const owners = await svc.activeOwners(db);
    if (!owners.length) out('There is no Owner yet. "first-password" explains how to make the first one.');
    for (const o of owners) {
      const w = waysToSend(await svc.ownAddresses(db, o));
      const ways = [w.email && 'e-mail', w.text && 'text'].filter(Boolean);
      const { rows: [u] } = await db.query('SELECT last_login_at, totp_enabled, locked_until FROM access_user WHERE id = $1', [o.id]);
      out(`Owner: ${o.name || 'no name yet'}, ${shortName(o.email)}. ${u.last_login_at ? `Last signed in ${day(u.last_login_at)}` : 'Has never signed in'}. `
        + `Two-step is ${u.totp_enabled ? 'on' : 'off'}. ${ways.length ? `A link can be sent by ${ways.join(' and ')}` : `A link CANNOT be sent: ${w.why || 'no e-mail or text service is set up on this service'}`}.`);
    }
    const r = await rescueState(db);
    out(r.code ? `Emergency code: made ${day(r.code_made_at)}, not used.` : 'Emergency code: none. An Owner makes one on their account page.');
    const k = await keyState(db);
    out(k.ok ? 'Stored two-step secrets and logins: they open.' : `Stored two-step secrets and logins: ${k.detail}`);
    return owners.length ? 0 : 1;
  }
  if (what === 'owner-link' && rest.join('').trim()) {
    const r = await sendOwnerLink(db, rest.join(' '), { by: 'system:console', ...(mailHttp ? { mailHttp } : {}), ...(smsSend ? { smsSend } : {}) });
    out(r.ok ? `A link was sent to that Owner by ${r.ways.join(' and ')}. It works for one hour, once. It is not shown here.`
      : `Nothing was sent: ${r.why}.`);
    return r.ok ? 0 : 1;
  }
  out(USE);
  return 2;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const argv = process.argv.slice(2);
  if (argv[0] === 'first-password' || !['status', 'owner-link'].includes(argv[0])) process.exitCode = await main(argv);
  else {
    const { pool } = await import('../src/db.js');
    const { loadSettings } = await import('../src/settings.js');
    await loadSettings(true).catch(() => {});
    try { process.exitCode = await main(argv, { db: pool }); } catch (e) { console.error(`It did not work: ${String(e?.message || e).slice(0, 200)}`); process.exitCode = 1; } finally { await pool.end(); }
  }
}
