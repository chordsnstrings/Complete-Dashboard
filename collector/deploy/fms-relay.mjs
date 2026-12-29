/* The FMS relay: passes our own read calls to the tracker companies' servers.
   ──────────────────────────────────────────────────────────────────────────
   WHY IT EXISTS. Since 26 December 2026 the FMS server cannot be reached from
   Germany, where the app runs (App Platform, region fra): no connection is
   made, so no login and no fixed address helps. From India it can be reached
   (COVERAGE, traps). This one file runs there as its own small App Platform
   app; the dashboard's FMS_BASE points at it. bin/fms-relay.mjs creates it.

   CABMAN TOO. Its server answered none of 60 places in 33 countries on 29
   December 2026, and did answer from here, so its one read call passes as well.

   WHAT IT WILL PASS ON, and nothing else:
     - GET, to those TWO servers, and only the operations the collector and its
       probes make (OPS, and CABMAN's GetIVDData);
     - for our own accounts (RELAY_USERS). The provider still checks the
       password itself; this only keeps the relay useless to anybody else.
   The answer comes back as it came: same status, same bytes. A 400 must stay a
   400, because fms.js halves a window that was refused for its size.

   FMS TAKES THE PASSWORD IN THE ADDRESS (CABMAN in a header), so neither is ever
   logged: a line says which operation, the status, the size and the time.

   A failure of the relay's own says so ("relay: …") and is a 502, which
   src/http.js tries again. */
import { createServer, get as httpGet } from 'node:http';
import { get as httpsGet } from 'node:https';
import { connect } from 'node:net';

export const OPS = ['Login', 'GetTripPassenger', 'GetAlertData', 'GetVehicleStatus', 'GetVehicleCurrentDetails', 'GetVehicleActivity'];
const PATH = '/currentinfotest/ItlService.svc/';
export const CABMAN = '/dtcabmanrestservice/api/trackingServices/GetIVDData';
const CABMAN_HEADERS = ['interfaceuniqueid', 'interfaceusername', 'interfacepassword'];
const LIMIT = 8;          // calls at a time: the collector makes two
const TIMEOUT = 115_000;  // fms.js gives up at 120 s

const place = (url) => { const u = new URL(url); const tls = u.protocol === 'https:'; return { host: u.hostname, port: Number(u.port) || (tls ? 443 : 80), ask: tls ? httpsGet : httpGet }; };

export function relay({ upstream, cabman, users, log = console.log }) {
  const at = { FMS: place(upstream), CABMAN: place(cabman) }; const allowed = new Set(users); let busy = 0;
  const say = (res, status, body) => { if (res.headersSent || res.destroyed) { res.destroy(); return; }
    res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' }); res.end(JSON.stringify(body)); };

  return createServer((req, res) => {
    let u; try { u = new URL(req.url, 'http://relay'); } catch { return say(res, 400, { error: 'relay: not an address' }); }
    /* Says only that the relay itself is up. Were it to ask FMS, an outage of FMS
       would make the platform restart a relay that is fine. */
    if (u.pathname === '/healthz') return say(res, 200, { ok: true });
    if (u.pathname === '/reach') {
      const who = u.searchParams.get('who') === 'cabman' ? 'CABMAN' : 'FMS';
      const t = Date.now(); const s = connect({ host: at[who].host, port: at[who].port, timeout: 10_000 });
      const done = (ok, why) => { s.destroy(); say(res, ok ? 200 : 502, { who, reaches: ok, ms: Date.now() - t, why }); };
      s.once('connect', () => done(true)); s.once('timeout', () => done(false, 'ETIMEDOUT')); s.once('error', (e) => done(false, e.code));
      return undefined;
    }
    const who = u.pathname === CABMAN ? 'CABMAN' : 'FMS';
    const op = who === 'CABMAN' ? 'GetIVDData' : (u.pathname.startsWith(PATH) ? u.pathname.slice(PATH.length) : null);
    if (req.method !== 'GET') return say(res, 405, { error: 'relay: read only' });
    if (who === 'FMS' && !OPS.includes(op)) return say(res, 404, { error: 'relay: not an operation it passes on' });
    /* GetVehicleStatus is asked with the UserId that Login gave, not the name. */
    const names = u.searchParams.getAll('username');
    const ours = who === 'CABMAN' ? allowed.has(req.headers.interfaceusername) : names.length === 1 ? allowed.has(names[0]) : (op === 'GetVehicleStatus' && !names.length && /^\d{1,9}$/.test(u.searchParams.get('UserId') || ''));
    if (!ours) return say(res, 403, { error: 'relay: not one of our accounts' });
    if (busy >= LIMIT) return say(res, 503, { error: 'relay: busy' });

    busy += 1; const t = Date.now(); let bytes = 0; let over = false;
    const end = (status) => { if (over) return; over = true; busy -= 1; log(`${who} ${op} ${status} ${bytes}B ${Date.now() - t}ms`); };
    const headers = { accept: 'application/json', 'user-agent': String(req.headers['user-agent'] || 'fms-relay') };
    if (who === 'CABMAN') for (const h of CABMAN_HEADERS) if (req.headers[h] != null) headers[h] = req.headers[h];
    const up = at[who].ask({ host: at[who].host, port: at[who].port, path: u.pathname + (who === 'CABMAN' ? '' : u.search), timeout: TIMEOUT, headers }, (r) => {
      res.writeHead(r.statusCode, { 'content-type': r.headers['content-type'] || 'application/json', 'cache-control': 'no-store' });
      r.on('data', (c) => { bytes += c.length; }); r.on('end', () => end(r.statusCode));
      /* Cut off half way: cut ours off too. A short answer that looks whole would be stored as the whole day. */
      r.on('error', () => { end('cut off'); res.destroy(); }); r.pipe(res);
    });
    up.on('timeout', () => up.destroy(Object.assign(new Error(), { code: 'ETIMEDOUT' })));
    up.on('error', (e) => { end(e.code); say(res, 502, { error: `relay: could not read ${who} (${e.code || 'error'})` }); });
    res.on('close', () => { if (!res.writableFinished) { up.destroy(); end('caller left'); } });
    return undefined;
  });
}

if (process.env.RELAY_USERS) {
  relay({ upstream: 'http://103.185.74.197', cabman: 'https://app.cabman.ae', users: process.env.RELAY_USERS.split(',') })
    .listen(Number(process.env.PORT ?? 8080), () => console.log('fms relay up'));
}
