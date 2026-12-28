/* The world the go-live suites run in: the real access layer, routes and cache, a
   database built from every schema file, and nothing that can leave the machine —
   the mail and the text gateway are the arrays `mails` and `texts`. With `pages`
   the practice server (mockapi.mjs) answers everything that is not access, so a
   browser can walk the real pages with a real session. Made-up people only. */
import { PGlite } from '@electric-sql/pglite';
import express from 'express';
import { applySchema } from './schema.mjs';
import { accessLayer } from '../api/access/middleware.js';
import { accessRoutes } from '../api/access/routes.js';
import { responseCache } from '../api/cache.js';
import * as svc from '../api/access/service.js';
import { hashPassword, hotp, totpStep, newRecoveryCodes, seal } from '../api/access/crypto.js';

export const PASS = 'granite harbour lantern';
const SECRET = 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP';

export async function world({ pages = false, port = 0 } = {}) {
  process.env.PUBLIC_URL ||= 'https://fleet.example.test';
  const db = new PGlite(); await applySchema(db);
  const mails = []; const texts = []; const say = { mail: 200, text: true };
  const mailHttp = async (url, o) => { mails.push({ ...JSON.parse(o.body), at: Date.now() }); return say.mail === 200 ? { status: 200, data: { id: `t-${mails.length}` } } : { status: say.mail, data: { message: 'refused in this test' } }; };
  const smsSend = async (m) => { texts.push(m); return say.text ? { ok: true, messageId: `t-${texts.length}` } : { ok: false, error: 'refused in this test' }; };
  const printed = { code: false, at: null };
  const rescue = { state: async () => ({ code: printed.code, code_made_at: printed.at, platform: false }),
    make: async () => { printed.code = true; printed.at = new Date().toISOString(); return { code: 'TEST-ONLY-0000-CODE' }; } };
  const app = express(); app.set('trust proxy', 1); app.use(express.json({ limit: '256kb' }));
  const layer = accessLayer({ db });
  app.use(layer.identify); app.use(layer.gate);
  const cache = responseCache({ pool: db, ttlMs: 0 }); app.use('/api', cache);
  const errors = [];
  const wrap = (fn) => (req, res) => Promise.resolve(fn(req, res)).catch((e) => { errors.push(String(e?.stack || e)); res.status(500).json({ error: 'internal', detail: String(e) }); });
  accessRoutes(app, { db, layer, wrap, smsSend, reportHttp: mailHttp, rescue });
  if (pages) {
    for (const f of ['guide', 'signin']) app.get(`/${f}`, (_q, r) => r.sendFile(new URL(`../api/public/${f}.html`, import.meta.url).pathname));
    const { app: mock } = await import('../mockapi.mjs'); app.use(mock);
  }
  const server = app.listen(port); await new Promise((r) => { server.once('listening', r); });
  const base = `http://127.0.0.1:${server.address().port}`; cache.setPort(server.address().port);

  const browser = (extra = {}) => {
    const jar = {};
    const call = async (method, path, body, { headers = {} } = {}) => {
      const h = { ...extra, ...headers, cookie: Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; ') };
      const raw = Buffer.isBuffer(body);
      if (body !== undefined) h['content-type'] ||= raw ? 'application/octet-stream' : 'application/json';
      if (jar.fm_csrf && method !== 'GET') h['x-fm-csrf'] = decodeURIComponent(jar.fm_csrf);
      const r = await fetch(base + path, { method, headers: h, body: body === undefined ? undefined : raw ? body : JSON.stringify(body) });
      for (const c of r.headers.getSetCookie?.() || []) { const [kv] = c.split(';'); const i = kv.indexOf('='); if (/Max-Age=0/.test(c)) delete jar[kv.slice(0, i)]; else jar[kv.slice(0, i)] = kv.slice(i + 1); }
      const text = await r.text(); let json = null; try { json = JSON.parse(text); } catch { /* not json */ }
      return { status: r.status, json, text };
    };
    return { jar, get: (p, o) => call('GET', p, undefined, o), post: (p, b = {}, o) => call('POST', p, b, o) };
  };
  /* A person with a password and their roles, written past the form: what the form
     itself does is what the suites test. `twostep` as an Owner must have it. */
  const person = async (email, name, roles = [], { twostep = false, codes = 10, status = 'active', password = PASS, seen = false } = {}) => {
    const u = await svc.createUser(db, { email, name, status, passwordHash: password ? hashPassword(password) : null });
    if (twostep) await db.query('UPDATE access_user SET totp_enabled = true, totp_secret = $2, recovery_codes = $3 WHERE id = $1', [u.id, seal(SECRET), newRecoveryCodes(codes)]);
    for (const r of roles) await svc.createGrant(db, { userId: u.id, roleCode: r.role || r, fleets: r.fleets || null, by: null });
    if (seen) await db.query('UPDATE access_user SET last_login_at = now(), last_seen_at = now() WHERE id = $1', [u.id]);
    return u;
  };
  const signIn = async (email, { password = PASS, b = browser() } = {}) => {
    /* The same six digits work once: put the last used step back, as time would. */
    await db.query('UPDATE access_user SET totp_last_step = NULL WHERE email_norm = $1', [email]);
    let r = await b.post('/api/auth/login', { email, password });
    if (r.json?.mfa) r = await b.post('/api/auth/login/code', { ticket: r.json.ticket, code: hotp(SECRET, totpStep()) });
    b.answer = r;
    await db.query('UPDATE access_session SET stepup_at = now() WHERE user_id = (SELECT id FROM access_user WHERE email_norm = $1)', [email]);
    layer.sessions?.clear?.(); await b.get('/api/auth/me');
    return b;
  };
  return { db, svc, app, layer, base, mails, texts, say, printed, rescue, errors, browser, person, signIn, mailHttp, smsSend, SECRET, close: async () => { server.close(); server.closeAllConnections?.(); await db.close(); } };
}
