/* The access layer over the real routes, for the two everyday suites
   (test/access_everyday.test.mjs and test/access_everyday_ui.test.mjs):
   a real schema, real sessions, sign-in required, nothing that can send. */
import express from 'express';
import { PGlite } from '@electric-sql/pglite';
import { applySchema } from './schema.mjs';
import { mountAll } from './mount.mjs';
import { accessLayer } from '../api/access/middleware.js';
import { accessRoutes } from '../api/access/routes.js';
import { signinMethodRoutes } from '../api/access/signin_methods.js';
import * as svc from '../api/access/service.js';
import { hashPassword } from '../api/access/crypto.js';

export const PASSWORD = 'granite harbour lantern';
export async function harness({ mode = 'enforced', front = false } = {}) {
  const pg = new PGlite();
  await applySchema(pg);
  const db = { query: (t, p) => pg.query(t, p) };
  const q = (t, p = []) => pg.query(t, p).then((r) => r.rows);
  await q(`INSERT INTO fleet (id, name) VALUES ('ecosine','Ecosine'),('egari','Egari') ON CONFLICT DO NOTHING`);
  const layer = accessLayer({ db });
  const mails = [];
  const wrap = (fn) => (req, res) => Promise.resolve(fn(req, res)).catch((e) => res.status(500).json({ error: 'internal', detail: String(e).slice(0, 300) }));
  const m = await mountAll(pg, { pre: (app) => {
    app.use(layer.identify); app.use(layer.gate);
    accessRoutes(app, { db, layer, wrap, log: { info() {}, warn() {}, error() {}, debug() {} },
      smsSend: async () => ({ ok: false, error: 'a test sends nothing' }),
      reportHttp: async (url, o) => { mails.push(JSON.parse(o?.body || '{}')); return { ok: true, status: 200, json: async () => ({ id: 'm' }), text: async () => '{}' }; } });
    signinMethodRoutes(app, { db, layer, wrap, log: { info() {}, warn() {}, error() {}, debug() {} } });
    if (front) {
      app.get('/signin', (_q, res) => res.sendFile(`${process.cwd()}/api/public/signin.html`));
      app.use(express.static('api/public', { etag: false }));
      app.get('/', (_q, res) => res.sendFile(`${process.cwd()}/api/public/index.html`));
    }
  } });
  await svc.setConfig(db, 'mfa', 'none', null);
  await svc.setConfig(db, 'mode', mode, null);
  const cfg = await svc.getConfig(db, { fresh: true });
  const hash = hashPassword(PASSWORD);
  /** A person with one role (or none), signed in, who confirmed it was them a moment ago. */
  async function person(key, role = null, { fleets = null, name = `Test ${key}` } = {}) {
    const u = await svc.createUser(db, { email: `${key}@example.test`, name, status: 'active', passwordHash: hash, mustChange: false });
    if (role) await svc.createGrant(db, { userId: u.id, roleCode: role, fleets, reason: 'test' });
    const s = await svc.createSession(db, { userId: u.id, mfaOk: true, cfg });
    await q('UPDATE access_session SET stepup_at = now() WHERE user_id = $1', [u.id]);
    const jar = { fm_sid: s.token, fm_csrf: null };
    const call = async (method, path, body, headers = {}) => {
      if (method !== 'GET' && !jar.fm_csrf) await call('GET', '/api/auth/me');
      const r = await fetch(`http://127.0.0.1:${m.port}${path}`, { method, headers: { 'content-type': 'application/json', connection: 'close',
        cookie: Object.entries(jar).filter(([, v]) => v).map(([k, v]) => `${k}=${v}`).join('; '), ...(jar.fm_csrf ? { 'x-fm-csrf': decodeURIComponent(jar.fm_csrf) } : {}), ...headers },
      body: body === undefined ? undefined : JSON.stringify(body) });
      for (const c of r.headers.getSetCookie?.() || []) { const [, k, v] = /^([^=]+)=([^;]*)/.exec(c) || []; if (k in jar && v) jar[k] = v; }
      const text = await r.text(); let json = null; try { json = JSON.parse(text); } catch { /* not json */ }
      return { status: r.status, json, text };
    };
    return { id: u.id, key, email: u.email, name, jar, get: (p, h) => call('GET', p, undefined, h), post: (p, b = {}, h) => call('POST', p, b, h), put: (p, b, h) => call('PUT', p, b, h) };
  }
  const visitor = async (path, { method = 'GET', headers = {}, body } = {}) => {
    const r = await fetch(`http://127.0.0.1:${m.port}${path}`, { method, headers: { connection: 'close', ...headers }, body });
    const text = await r.text(); let json = null; try { json = JSON.parse(text); } catch { /* not json */ }
    return { status: r.status, json, text, headers: r.headers };
  };
  /** Entries of the audit log, newest last; the log is written after the answer, so it waits a moment for `n`. */
  const log = async (where = 'true', n = 1) => {
    for (let i = 0; ; i += 1) {
      const rows = await q(`SELECT id, actor_id, actor_label, action, subject_type, subject_id, detail FROM access_audit WHERE ${where} ORDER BY id`);
      if (rows.length >= n || i > 40) return rows;
      await new Promise((r) => setTimeout(r, 50));
    }
  };
  return { pg, db, q, layer, mails, base: `http://127.0.0.1:${m.port}`, server: m.server, person, visitor, log, svc };
}
