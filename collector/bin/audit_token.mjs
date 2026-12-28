/* THE CHECKING TOOLS' WAY IN — one place, used by every program in bin/ that reads the dashboard.
   ─────────────────────────────────────────────────────────────────────────
   Once sign-in is required, every audit here gets 401 (2026-12-28: nine
   programs, not one of them with a way to say who it is). An Owner makes a
   "checking tool" on Access, Screens: the Auditor role, reading only, at most
   ninety days (api/access/service.js createDevice). Its key goes into a file
   OUTSIDE the repository, and

       AUDIT_TOKEN_FILE=/somewhere/else/key node bin/page-audit.mjs

   Without the variable nothing changes: the programs ask as a visitor does.

   Three rules, each one a way the key could get out:
     · a file inside the repository is refused, so it is never committed;
     · it goes only to the one address the program was pointed at, only on a
       GET, and never over plain http to another machine;
     · it is never given to a browser page. The programs that drive a browser
       (render-audit, numbers-audit, link-audit) point it at prod-mirror or
       live-ui, which add the key on their own side; and those two then answer
       this machine only (`localOnly`), because whoever reaches them reads
       as the Auditor. slice-audit reads files and asks nobody. */
import { readFileSync, realpathSync } from 'node:fs';
import { dirname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const LOOPBACK = /^(localhost|127\.0\.0\.1|\[::1\])$/;

/** The key in AUDIT_TOKEN_FILE, or null when none is named. Throws, without quoting it, when the file is wrong. */
export function auditKey(env = process.env) {
  if (!env.AUDIT_TOKEN_FILE) return null;
  let file;
  try { file = realpathSync(env.AUDIT_TOKEN_FILE); } catch { throw new Error('AUDIT_TOKEN_FILE names a file that is not there.'); }
  if (file.startsWith(realpathSync(ROOT) + sep)) throw new Error('AUDIT_TOKEN_FILE is inside the repository. Keep the key somewhere else.');
  const key = readFileSync(file, 'utf8').trim();
  if (!/^fmd_[A-Za-z0-9_-]{20,}$/.test(key)) throw new Error('AUDIT_TOKEN_FILE does not hold a checking tool’s key (it starts with fmd_).');
  return key;
}

/** fetch() for one address: a GET to `base` carries the key, everything else goes out untouched. */
export function keyedFetch(base, { env = process.env, http = globalThis.fetch } = {}) {
  const key = auditKey(env);
  if (!key) return http;
  const home = new URL(base);
  if (home.protocol !== 'https:' && !LOOPBACK.test(home.hostname)) throw new Error('The key is not sent over plain http to another machine.');
  return (url, init = {}) => {
    const to = new URL(url);
    if (to.origin !== home.origin || !['GET', 'HEAD'].includes(String(init.method || 'GET').toUpperCase())) return http(url, init);
    return http(url, { ...init, headers: { ...init.headers, authorization: `Bearer ${key}` } });
  };
}

/** For a program that serves a browser: with a key, listen on this machine only and answer no other name. */
export const listenHost = (env = process.env) => (auditKey(env) ? ['127.0.0.1'] : []);
export const localOnly = (env = process.env) => {
  const on = auditKey(env) != null;
  return (req, res, next) => (!on || LOOPBACK.test(String(req.headers.host || '').replace(/:\d+$/, '')) ? next()
    : res.status(403).json({ error: 'this machine only' }));
};
