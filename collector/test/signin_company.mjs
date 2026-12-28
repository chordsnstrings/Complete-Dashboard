/* A SMALL COMPANY TO SIGN IN TO, for the tests of the page's side of sign-in.
   ─────────────────────────────────────────────────────────────────────────
   The real gate, the real access routes and every read route over PGlite, with one
   person for each job. Nothing here can send: the text and the mail are fakes.
   Made-up names, @example.test, and passwords that exist for this run only. */
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import http from 'node:http';
import express from 'express';
import { PGlite } from '@electric-sql/pglite';
import { applySchema } from './schema.mjs';
import { seedFleet } from './fixture.mjs';
import { mountAll } from './mount.mjs';
import { accessLayer } from '../api/access/middleware.js';
import { accessRoutes } from '../api/access/routes.js';
import { signinMethodRoutes } from '../api/access/signin_methods.js';
import { onceOnly } from '../api/once_only.js';
import { refreshPersons } from '../src/persons.js';
import * as svc from '../api/access/service.js';
import { hashPassword, hotp, totpStep } from '../api/access/crypto.js';

const PUB = join(dirname(fileURLToPath(import.meta.url)), '..', 'api', 'public');
export const PW = 'granite harbour lantern 77';
export { svc };

export async function bootCompany() {
  const wire = { cut: false };
  const db = new PGlite();
  await applySchema(db); await seedFleet(db); await refreshPersons(db);
  const wrap = (fn) => (req, res) => Promise.resolve(fn(req, res)).catch((e) => { if (!res.headersSent) res.status(500).json({ error: 'internal', detail: String(e.message).slice(0, 200) }); });
  const layer = accessLayer({ db });
  /* One login to save, in the shape src/settings.js describeSettings answers with. */
  const describeSettings = async () => [{ key: 'UBER_CLIENT_ID', group: 'Uber', label: 'Uber client ID', hint: null, secret: false, value: '', configured: false, required: true, source: null, seen_by: [], updated_at: null }];
  const { app, server, port } = await mountAll(db, { inject: { describeSettings }, pre: (a) => {
    a.set('trust proxy', 1);
    a.use((req, res, next) => (wire.cut ? req.socket.destroy() : next()));     // the server is gone
    a.use(layer.identify); a.use(layer.gate); a.use(onceOnly());
    accessRoutes(a, { db, layer, wrap, smsSend: async () => ({ ok: true }), reportHttp: async () => ({ status: 200, data: {} }) });
    signinMethodRoutes(a, { db, layer, wrap });
  } });
  /* The worker as the server sends it: with a build of its own (api/sw_version.js). */
  app.get('/sw.js', (_, r) => { r.set({ 'Content-Type': 'application/javascript; charset=utf-8', 'Cache-Control': 'no-cache', 'Service-Worker-Allowed': '/' }); r.send(readFileSync(join(PUB, 'sw.js'), 'utf8').replace(/const VERSION = '[^']*';/, "const VERSION = 'fleet-0123456789ab';")); });
  app.use(express.static(PUB));
  app.get('/signin', (_, r) => r.sendFile(join(PUB, 'signin.html')));
  app.get('*', (_, r) => r.sendFile(join(PUB, 'index.html')));
  const base = `http://127.0.0.1:${port}`;
  const owner = agent(base, '10.0.0.9'); await owner.get('/api/auth/me');
  const first = 'first handover phrase 2026';
  await svc.bootstrapOwner(db, { email: 'owner@example.test', hash: hashPassword(first) });
  await owner.post('/api/auth/login', { email: 'owner@example.test', password: first });
  await owner.post('/api/auth/password', { current: first, next: PW });
  const { j: su } = await owner.post('/api/auth/totp/setup');
  await owner.post('/api/auth/totp/enable', { code: hotp(su.secret, totpStep()) });
  /* A code of the Owner's app, a step on: the server takes no code twice. */
  const ownerCode = () => hotp(su.secret, totpStep() + 1);
  const people = { OWN: { email: 'owner@example.test', name: 'Owner' } };
  const hash = hashPassword(PW);
  for (const [role, name] of [['CLK', 'Made-up Cashier'], ['FIN', 'Made-up Accountant'], ['HRO', 'Made-up HR officer'], ['CON', 'Made-up Connections'], ['OPS', 'Made-up Operations']]) {
    const email = `${role.toLowerCase()}@example.test`;
    const { rows: [u] } = await db.query(`INSERT INTO access_user (email, email_norm, name, status, password_hash, password_changed_at, last_login_at) VALUES ($1,$1,$2,'active',$3, now(), now() - interval '1 day') RETURNING id`, [email, name, hash]);
    await db.query('INSERT INTO access_grant (user_id, role_code, reason) VALUES ($1,$2,$3)', [u.id, role, 'office staff']);
    people[role] = { id: u.id, email, name };
  }
  svc.bumpAccess();
  /* Ten minutes and more since they typed their password: the server asks. */
  const longAgo = async () => { await db.query("UPDATE access_session SET stepup_at = now() - interval '1 hour'"); svc.bumpAccess(); };
  const endSession = async (role) => { await db.query('DELETE FROM access_session WHERE user_id = (SELECT id FROM access_user WHERE email=$1)', [people[role].email]); svc.bumpAccess(); };
  const mode = async (m) => { await svc.setConfig(db, 'mode', m); svc.bumpAccess(); };
  return { wire, db, app, server, port, base, layer, owner, ownerCode, people, longAgo, endSession, mode,
    close: async () => { server.closeAllConnections?.(); server.close(); await db.close(); } };
}

/* A person at a browser: their own cookies, their own address. `raw` is node's
   own http: fetch() sets sec-fetch-mode itself, and a link that is opened is
   what some of these checks are about. */
export function agent(base, ip = '10.0.0.1') {
  const jar = {};
  const cookie = () => Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; ');
  const call = (method, path, body, { headers = {}, csrf = true } = {}) => new Promise((ok, no) => {
    const data = body == null ? null : Buffer.isBuffer(body) ? body : Buffer.from(JSON.stringify(body));
    const req = http.request(base + path, { method, headers: { 'x-forwarded-for': ip, cookie: cookie(),
      ...(data ? { 'content-type': 'application/json', 'content-length': data.length } : {}),
      ...(csrf && jar.fm_csrf ? { 'x-fm-csrf': decodeURIComponent(jar.fm_csrf) } : {}), ...headers } }, (r) => {
      for (const c of r.headers['set-cookie'] || []) { const kv = c.split(';')[0]; const i = kv.indexOf('='); const v = kv.slice(i + 1); if (v) jar[kv.slice(0, i)] = v; else delete jar[kv.slice(0, i)]; }
      const parts = []; r.on('data', (d) => parts.push(d));
      r.on('end', () => { const text = Buffer.concat(parts).toString(); let j = null; try { j = JSON.parse(text); } catch { /* not json */ } ok({ status: r.statusCode, headers: r.headers, text, j }); });
    });
    req.on('error', no); req.end(data);
  });
  return { jar, call, get: (p, o) => call('GET', p, null, o), post: (p, b = {}, o) => call('POST', p, b, o), put: (p, b = {}, o) => call('PUT', p, b, o),
    open: (p) => call('GET', p, null, { csrf: false, headers: { accept: 'text/html,*/*;q=0.8', 'sec-fetch-mode': 'navigate' } }) };
}
export async function signedInAs(base, email, ip) {
  const A = agent(base, ip); await A.get('/api/auth/me');
  const r = await A.post('/api/auth/login', { email, password: PW });
  if (r.status !== 200) throw new Error(`sign-in as ${email}: ${r.status} ${r.text}`);
  return A;
}
