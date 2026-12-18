/* Yango collector (Ecosine park). TWO HOSTS, and which one is not cosmetic.
   ─────────────────────────────────────────────────────────────────────────
   fleet.yango.com is the web CONSOLE and wants a Yandex session cookie. It has
   answered 403 since 2026-09-06 — with an HTML page from a CDN edge, and every
   Yango API refusal is JSON, so the HTML is something in FRONT of the API
   rather than the API. The park is provably right: /api/fleet/ui/v1/parks/
   users/profile returns 200 and names "ECOSINE TRANSPORTS LLC". The same call
   answers 401 with the cookie removed, and from one origin that pair is
   unreachable unless an edge is doing the refusing. No credential an operator
   can re-paste changes any of it; api/probe.js:post() carries the measurement.

   fleet-api.yango.tech is a DIFFERENT product — Yango's own Fleet API, keyed
   rather than cookied — and the YANGO_API_KEY this park already stores opens
   it under the client id shaped `taxi/park/<park id>`. Measured from
   production 2026-09-07, with no cookie anywhere: 145 drivers, 104 cars, live
   orders. So the three surfaces that matter moved:

     Trips   : POST fleet-api.yango.tech /v1/parks/orders/list          cursor
     Roster  : POST fleet-api.yango.tech /v1/parks/driver-profiles/list limit/offset
     Cars    : POST fleet-api.yango.tech /v1/parks/cars/list            limit/offset

   And two did not move, because they are not there. /v1/parks/transactions/
   list and /v1/parks/summary/drivers/list both answer 404 path_not_found, so
   the ledger and the weekly per-driver aggregate stay on the console host and
   stay refused until the session works. The aggregate could be recomputed from
   the orders — except that an order carries no commission field, and Yango's
   commission is about 24% of the gross (Aliyan Khalil, August 2026: gross
   3,069.00 against -749.58). Writing the gross into driver_performance.
   earnings would restate a number this collector was FIXED for, back to wrong,
   under a column api/income_sql.js describes to a reader as "the money that
   arrived". A figure that cannot be measured is absent with a reason.

   The two hosts also disagree about shape. The key host nests what the console
   kept flat, and the mapper below is written against the field names measured
   by /api/probe/yango/keyapi rather than remembered from the console:

     trip column     console                  key API
     driver_ext_id   driver_id                driver_profile.id
     driver_name     driver_full_name         driver_profile.name
     plate           car_license_number       car.license (object) / car.callsign
     pickup_addr     address_from (string)    address_from.address
     dropoff_addr    address_to               last of route_points[].address
     distance_km     mileage (number)         mileage (STRING)
     price           price (number)           price (STRING)                     */
import { config, normPlate } from '../config.js';
import { http } from '../http.js';
import { upsertMany, logRun, pool } from '../db.js';
import { iso, closedWeeks, dubaiIso } from '../util.js';
import { log } from '../log.js';
import { stateRow, rawJson } from '../roster.js';
import { noteCredential } from '../auth_state.js';
import { egressAddress } from '../egress.js';
import { weekComponents, rebuiltRows, REBUILD_WRITES } from '../yango_rebuild.js';

const SRC = 'yango';

/** Every path this collector reads, on the host that serves it.
    ─────────────────────────────────────────────────────────────────────────
    Exported because src/credcheck.js must ask THE ENDPOINT THE COLLECTOR ASKS.
    A check that picks its own path tests its own choice: the first version of
    the Yango check asked /api/v1/parks/orders/list and reported a dead cookie
    that the collector was using successfully at that moment. Two copies of a
    path is one copy too many, and test/yango_refusal.test.mjs reads this
    object rather than a literal so the two cannot drift. */
export const YANGO_SURFACES = Object.freeze({
  /* fleet-api.yango.tech — keyed, no cookie. These three are the collector. */
  key: Object.freeze({
    orders: '/v1/parks/orders/list',
    drivers: '/v1/parks/driver-profiles/list',
    cars: '/v1/parks/cars/list',
    /* THE LEDGER, WHICH WAS NEVER MISSING — WE WERE ASKING v1.
       ──────────────────────────────────────────────────────────────────
       This file has said since the key host was adopted that
       "/v1/parks/transactions/list and /v1/parks/summary/drivers/list both
       answer 404 path_not_found, so the ledger and the weekly per-driver
       aggregate stay on the console host and stay refused". The 404 is real
       and was measured. The conclusion drawn from it was wrong: Yango's own
       published Fleet API index lists SEVEN transaction paths and every one
       of them is v2 or v3. There is no v1 under Transactions to find.

       Proved on production 2026-09-16 through /api/probe/yango/ledger, both
       versions asked side by side in one pass with the same key and the same
       client id: v1 404 path_not_found, v2 200 with 1,325 rows over ninety
       days, complete, carrying event_at, category_id, category_name,
       group_id, amount, currency_code, driver_profile_id and order_id.

       So the ledger comes off the API key, with no cookie, and the weekly
       paste it was waiting for is not needed for it. The per-driver AGGREGATE
       is a separate question and still has no key-host path; that one stays
       on the console below. */
    ledger: '/v2/parks/transactions/list',
    ledgerCategories: '/v2/parks/transactions/categories/list',
  }),
  /* fleet.yango.com — the console, which wants a session and is refused by an
     edge. What is left here does not exist on the key host, which is the only
     reason it is still here. */
  console: Object.freeze({
    summary: '/api/reports-api/v2/summary/drivers/list',
  }),
});
/* ── THE CONSOLE IGNORES X-API-Key, AND SENDING IT MADE THE REFUSAL LIE ──
   This used to carry `'X-API-Key': config.yango.apiKey` alongside the session
   cookie, and the refusal branch below then named YANGO_API_KEY as one of the
   things an operator should go and check. It cannot be: the console does not
   read the header.

   Measured 2026-09-22 against /api/reports-api/v2/summary/drivers/list with a
   live session, three requests a second apart:

     with the real key   → HTTP 200
     with 'junk-not-a-real-key' → HTTP 200, byte-identical body (sha equal)
     with no X-API-Key header at all → HTTP 200, byte-identical body (sha equal)

   A credential a host ignores is a credential that cannot be the reason it
   refused, and this file has already written two essays about what naming the
   wrong credential costs — an operator spends the afternoon on an errand that
   could never work while the real cause goes unnamed. So the console request
   now carries only what the console actually reads: the park id, the session,
   and the content negotiation. YANGO_API_KEY keeps its own host below, where
   it is load-bearing and proven every run. */
const headers = () => ({
  'X-Park-Id': config.yango.parkId,
  'content-type': 'application/json', 'Accept-Language': 'en', cookie: config.yango.cookie,
});
/* The keyed host. No cookie, and deliberately no X-Park-Id: the park is named
   in the client id and again in every request body, and a third place to say
   it is a third place for it to disagree with itself. */
const keyHeaders = () => ({
  'X-API-Key': config.yango.apiKey, 'X-Client-ID': config.yango.clientId,
  'content-type': 'application/json', 'Accept-Language': 'en',
});
/* A refusal is not an empty day.
   ─────────────────────────────────────────────────────────────────────────
   This returned the response whatever its status, and every caller then read
   `data?.orders || []`. So a 403 — which is what an expired Yandex session
   gets — came back as zero orders, the loop ended, and the run logged `ok`
   with the rows the OTHER two pulls had written off the API key. Measured on
   production: the last Yango trip on record was 2026-08-26, three days before
   the source last reported itself healthy, and nothing anywhere said the
   session had stopped working.

   The credential check added alongside this is what found it — it asked this
   same endpoint with the same headers and got the 403 the collector had been
   swallowing. So the refusal is raised here, where the run can record it,
   which is the same fix fms.js already carries for the same reason. */
/* Who the pasted session belongs to, read out of the cookie rather than
   guessed. "Sign in again" is not an instruction somebody can follow without
   knowing which account they are currently signed in as, and the cookie
   carries it. */
const yangoAccount = () => {
  const m = /(?:^|;\s*)yandex_login=([^;]+)/.exec(config.yango.cookie || '');
  try { return m ? decodeURIComponent(m[1]).slice(0, 60) : null; } catch { return null; }
};

/* WHAT A CONSOLE ANSWER PROVES, AND WHAT IT DOES NOT — read, not compared.
   ─────────────────────────────────────────────────────────────────────────
   Until 2026-09-29 every refusal here sent a second, cookie-free copy of the
   request, and a 403 with the cookie beside a 401 without it was read as "the
   session AUTHENTICATES" — YANGO_COOKIE was written 'ok' on that evidence, the
   paste box said "the session authenticates as <the account>", and the panel
   showed the cookie green from 2026-09-06 onwards.

   The two answers came from two different machines. The 403 is an HTML page
   from Yandex's CDN edge (its <title> is 403, its CSS and logo are served
   from cdn.yandex.net, and every Yango API refusal is JSON). The 401 is JSON
   from Yango's API. The edge turned the first request away BEFORE the API saw
   the session, so the pair proves only that the edge reacts to a cookie being
   present — not that the session is signed in. Measured on production
   2026-09-29: a cookie pasted at 09:19:39Z was refused at the edge within
   seconds from both containers, and the panel showed it 'ok' forty minutes
   later without anything having read it. A green row nobody earned is the
   reason the house principle exists: stated as true, and not established.

   The comparison also doubled every refused request, and there were about a
   thousand a week (incremental every 30 minutes, the daily catch-up, and 105
   weeks every Sunday — 210 requests in one burst), all of them refused.

   So each answer is read for what it is, once, with no second request:

     answer                               console row   cookie row
     200 JSON with items                  ok            ok        (proven)
     an HTML page, any status             blocked       unknown   (not read)
     401 JSON from the API                expired       expired   (signed out)
     a redirect off fleet.yango.com
       to a passport/sign-in host         expired       expired   (signed out)
     403 JSON from the API                unentitled    unknown
     anything else                        unknown       unknown

   'unknown' for the cookie is the true state while the edge refuses this
   server: whether the session is signed in cannot be told from here. The
   panel scores it at-risk rather than red or green, and last_ok_at keeps the
   last time it was genuinely proven. */
const EDGE_PAGE = /<html|<!doctype/i;
export function readConsoleAnswer(r, base = config.yango.base) {
  const status = Number(r?.status) || 0;
  const page = typeof r?.data === 'string' && EDGE_PAGE.test(r.data);
  const host = (u) => { try { return new URL(u).host; } catch { return null; } };
  const landed = r?.redirected ? host(r.finalUrl) : null;
  const offHost = landed && landed !== host(base);
  if (offHost) {
    const signIn = /passport|sso|login|auth/i.test(`${landed}${String(r.finalUrl).split(landed)[1] || ''}`);
    return signIn
      ? { kind: 'signed_out', ok: false, console: 'expired', cookie: 'expired',
        why: `redirected to ${landed} — the session is signed out` }
      : { kind: 'moved', ok: false, console: 'moved', cookie: 'unknown',
        why: `redirected to ${landed}, which is not the console` };
  }
  if (status >= 200 && status < 300 && r.data && typeof r.data === 'object' && Array.isArray(r.data.items)) {
    return { kind: 'answered', ok: true, console: 'ok', cookie: 'ok', why: null };
  }
  /* A page with a success status is not the edge refusing: it is something
     answering with a page where the API answers JSON — a sign-in page served
     without a redirect is the likeliest. Not called 'blocked', because that
     sends an operator after the address when the session may be the fault. */
  if (page && status >= 200 && status < 300) {
    return { kind: 'failed', ok: false, console: 'unknown', cookie: 'unknown',
      why: `an HTML page with HTTP ${status} instead of the driver list — often a sign-in page` };
  }
  if (page) {
    return { kind: 'edge', ok: false, console: 'blocked', cookie: 'unknown',
      why: `an HTML page from Yandex’s edge (HTTP ${status}), refusing this server before Yango’s API reads anything` };
  }
  if (status === 401) {
    return { kind: 'signed_out', ok: false, console: 'expired', cookie: 'expired',
      why: 'Yango’s API answered 401 — the session is signed out' };
  }
  if (status === 403) {
    const said = r.data && typeof r.data === 'object'
      ? [r.data.code, r.data.message].filter(Boolean).join(': ').slice(0, 80) : '';
    return { kind: 'refused', ok: false, console: 'unentitled', cookie: 'unknown',
      why: `Yango’s API refused park ${config.yango.parkId} (403${said ? ` ${said}` : ''})` };
  }
  return { kind: 'failed', ok: false, console: 'unknown', cookie: 'unknown',
    why: status >= 200 && status < 300
      ? `HTTP ${status} with no driver list in it`
      : `HTTP ${status || 'no status'}` };
}

/* The page, as text, so the log keeps what it SAYS rather than its markup.
   http.js logs the first 600 characters of any refused body, which on this
   page ends inside an empty <pre> — whatever the edge says after it (a rule
   reference, a request id, an address) was cut off every time. It is asked
   once a day now, so the whole text is affordable. */
export const pageText = (html) => String(html || '')
  .replace(/<(script|style)[^>]*>[\s\S]*?<\/\1>/gi, ' ')
  .replace(/<[^>]+>/g, ' ')
  .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
  .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n))
  .replace(/\s+/g, ' ').trim();

/* The panel's sentence per state. noteCredential keeps 240 characters, so
   these are written to fit rather than cut. */
const cookieDetail = (v, ip) => ({
  ok: null,
  expired: `signed out — ${v.why}. Sign in to fleet.yango.com${yangoAccount() ? ` as ${yangoAccount()}` : ''} `
    + 'and paste the session again; only the weekly summary uses it.',
  unknown: v.kind === 'edge'
    ? `not checked — Yandex’s edge refused this server${ip ? ` (${ip})` : ''} before Yango read the `
      + 'session, so whether it is signed in cannot be told from here. Re-pasting cannot change that.'
    : `not established — ${v.why}.`,
}[v.cookie] ?? null);
const consoleDetail = (v, ip) => (v.ok ? null
  : `fleet.yango.com: ${v.why}${ip ? `; asked from ${ip}` : ''}. Only the weekly per-driver `
    + 'summary is behind it; asked once a day.');

const post = async (path, body) => {
  /* No retries. http() retries 429 and 5xx four times with backoff, which is
     right for a host that answers; this one is asked once a day precisely so
     that it is asked as little as possible. */
  const r = await http(`${config.yango.base}${path}`, {
    method: 'POST', headers: headers(), body: JSON.stringify(body), retries: 0,
  });
  const v = readConsoleAnswer(r);
  const refused = r.status && r.status >= 400;
  const ip = v.ok ? null : await egressAddress();
  if (v.kind === 'edge') {
    log.warn(SRC, 'console refused at the edge', { path, status: r.status, egress: ip,
      bytes: String(r.data).length, page: pageText(r.data).slice(0, 4000) });
  }
  /* Both rows, every time, from what THIS answer shows. The cookie row is the
     one the operator reads to decide whether to re-paste, so it is never
     written 'ok' by anything short of an answer. */
  await noteCredential(pool, {
    provider: SRC, fleet: config.yango.fleet || '*', credential: 'YANGO_CONSOLE',
    state: v.console, surface: path, detail: consoleDetail(v, ip),
  });
  await noteCredential(pool, {
    provider: SRC, fleet: config.yango.fleet || '*', credential: 'YANGO_COOKIE',
    state: v.cookie, surface: path, detail: cookieDetail(v, ip),
  });
  if (refused || !v.ok) {
    throw new Error(`yango ${path} refused: HTTP ${r.status} — ${v.why}${ip ? ` (from ${ip})` : ''}`);
  }
  return r;
};
/* The keyed host's transport, which is a different diagnosis from post()'s.
   ─────────────────────────────────────────────────────────────────────────
   post() spends an extra request working out whether the COOKIE is what is
   being refused, because the console sends three credentials and the refusal
   names none of them. Here there is no cookie and there are two: the API key
   and the client id. Yango tells them apart itself — a wrong client id
   answers 403 {"code":"403","message":"invalid client id or api key"}, and a
   path that does not exist answers 404 {"code":"path_not_found"} — so the
   honest thing is to quote the provider rather than to guess between them.

   A 404 is NOT a credential failure and must never be recorded as one. Three
   of the six paths tried on this host answer 404, and a red row against
   YANGO_API_KEY for a path Yango does not serve would send an operator to
   replace a key that works. */
/* Which key-host paths have been refused during THIS run. Cleared at the top
   of collect(), so it is a fact about one run and not a memory of a bad week. */
const keyRefusals = new Set();

const keyPost = async (path, body) => {
  if (!config.yango.clientId || !config.yango.apiKey) {
    /* RECORDED, not only thrown. bolt.js, cabman.js and fms.js all write
       state 'missing' when a credential is absent; this threw before any HTTP
       and wrote nothing, so a deployment with no YANGO_PARK_ID showed Yango
       nowhere on the credential panel at all — indistinguishable from a source
       that is fine. An absent credential is a state, and 'missing' is the word
       api/auth_routes.js already scores for it. */
    const missing = !config.yango.apiKey ? 'YANGO_API_KEY' : 'YANGO_PARK_ID';
    await noteCredential(pool, {
      provider: SRC, fleet: config.yango.fleet || '*', credential: missing,
      state: 'missing', surface: path,
      detail: `${missing} is not set, so nothing can be collected from `
        + `${config.yango.keyBase} — the trips, the roster and the cars all come from there`,
    });
    throw new Error(`yango: ${missing} is not set`);
  }
  const r = await http(`${config.yango.keyBase}${path}`, {
    method: 'POST', headers: keyHeaders(), body: JSON.stringify(body),
  });
  if (r.status && r.status >= 400) {
    const said = typeof r.data === 'object' && r.data
      ? (r.data.message || r.data.code || '')
      : String(r.data || '').slice(0, 120);
    if (r.status === 401 || r.status === 403) {
      keyRefusals.add(path);
      /* A REFUSED METHOD IS NOT A DEAD KEY.
         ──────────────────────────────────────────────────────────────────
         Every 403 used to be written 'invalid', and the banner turned that
         into "stopped working and has to be replaced". From 2026-10-11 Yango
         answered /v1/parks/orders/list with 403 {"message":"Method not
         allowed"} while the SAME key, in the same run, read the roster (146
         drivers) and the cars (104): the key was accepted and one method was
         refused. Yango words a key or client id it does not accept itself —
         403 "invalid client id or api key", measured with the wrong client id
         shapes by /api/probe/yango/keyapi — so anything else on a 403 is the
         method, not the secret. Measured the same morning from the console:
         all four of the park's keys still listed
         fleet-api:v1-parks-orders-list:POST, and Yango's console carried the
         notice "Only main functions of the fleetroom are available at the
         moment". A new key would have been refused exactly the same.
         'unentitled' is the state that means "authenticates, and is refused
         what it asks for" (api/auth_routes.js), and its errand is a
         permission, not a replacement. Only for a JSON answer — Yango's API
         speaking; a page from something in front of it is not Yango refusing
         a method, and keeps the reading it had. */
      const badKey = r.status === 401 || !(r.data && typeof r.data === 'object')
        || /invalid client id or api key/i.test(said);
      await noteCredential(pool, {
        provider: SRC, fleet: config.yango.fleet || '*', credential: 'YANGO_API_KEY',
        state: badKey ? 'invalid' : 'unentitled', surface: path,
        /* Both credentials named, because Yango's own wording refuses to
           choose between them, and a detail line that picks one is inventing
           the half the provider withheld. */
        detail: badKey
          ? `HTTP ${r.status} on ${config.yango.keyBase}: ${said}`
            + ' — this host authenticates on X-API-Key plus X-Client-ID and its refusal'
            + ' does not say which; the client id shape that works is taxi/park/<park id>'
          /* Under the 240 characters noteCredential keeps (the path is the
             row's surface): the first draft lost its own conclusion there. */
          : `403 ${said || 'with no reason'} — Yango accepted the key and refused this method (a key it`
            + ' rejects is answered "invalid client id or api key"). A new key changes nothing: allow'
            + ' the method in Yango’s console › API, or Yango restores it',
      });
    }
    throw new Error(`yango ${path} refused: HTTP ${r.status}${said ? ` — ${said}` : ''}`
      + (r.status === 404 ? ' (this path does not exist on the key host)' : ''));
  }
  /* A 200 is the proof, and it is the only thing that can turn the panel green:
     noteCredential writes 'invalid' rows that nothing else clears.

     BUT NOT UNCONDITIONALLY, because three surfaces come through here in one
     run and credential_state is keyed (provider, fleet, credential) with no
     surface in the key — so the last writer decides the colour. A refused
     roster followed by a successful trips pull would have written 'invalid'
     and then 'ok' over it, and the panel would have shown green for a run that
     collected no drivers. The refusal is remembered for the rest of the run and
     only a run with NO refusal writes green; the next run starts clean, so a
     surface that recovers is not held against it for ever. */
  keyRefusals.delete(path);
  if (keyRefusals.size === 0) {
    for (const credential of ['YANGO_API_KEY', 'YANGO_PARK_ID']) {
      await noteCredential(pool, {
        provider: SRC, fleet: config.yango.fleet || '*', credential,
        state: 'ok', surface: path, detail: null,
      });
    }
  }
  return r;
};

/* Yango files numbers as STRINGS on this host — price "35.5", mileage "8123" —
   and Number('') is 0, which would file a fare of nothing as a fare of zero.
   Empty, null and unparseable all become null; a real zero stays zero. */
const num = (v) => {
  if (v == null || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

const dubai = (d, end) => `${iso(d)}T${end ? '23:59:59' : '00:00:00'}+04:00`;

/* ── one name per Yango driver id ────────────────────────────────────────
   Yango hands the same driver_id back under three different name
   compositions, from three endpoints:

     orders/list        driver_full_name        "Khalil Aliyan"
     summary/drivers    first_name + last_name  "Aliyan Khalil"
     transactions/list  driver_name             (a third, unverified, string)

   The orders string puts the father's name first; the summary endpoint hands
   the parts back decomposed and in natural order. person_key is a GENERATED
   column folding each table's own name column (sql/schema_v20.sql for trip and
   driver_platform_state, v42 for money_event), so one Yango driver arrived as
   two people: their trips under one key and their roster row under another.
   That is how "Khalil Aliyan" came to sit beside "Aliyan khalil" in a roster
   of 395, and it is still live on at least two more accounts — Yango
   69f7e655… reads "Tariq Afzal Said Afzal" on screen while storing the
   person_key "said afzal tariq afzal", from one account, where two people is
   impossible.

   api/identity_map.js can only join the pairs a human has already verified,
   one at a time, after the fact. This stops the split being written.

   The decomposed name wins, because it is the one Yango gives us in parts and
   the only one whose word order we can account for. The map is seeded from
   what the roster already knows — so a run that pulls trips for a driver the
   summary endpoint does not return this window still files them under the
   name that driver's other rows carry — and pullDrivers overlays whatever it
   learns as it goes. An id we have never seen decomposed keeps the endpoint's
   own string: a name we cannot improve on is better than no name. */
const nameById = new Map();

/* The summary endpoint's decomposition, composed the same way everywhere and
   remembered, so the two calls after this one file the driver identically. */
function decomposed(d) {
  const name = `${d?.first_name || ''} ${d?.last_name || ''}`.trim();
  if (d?.id != null && name) nameById.set(String(d.id), name);
  return name || null;
}

async function seedNames() {
  nameById.clear();
  const { rows } = await pool.query(
    `SELECT driver_ext_id, full_name FROM driver_platform_state
      WHERE platform = $1 AND full_name IS NOT NULL AND full_name <> ''`, [SRC]);
  for (const r of rows) nameById.set(String(r.driver_ext_id), r.full_name);
  return nameById.size;
}

/* The endpoint's own string is the fallback, never an empty one. */
const nameFor = (id, given) => (id != null && nameById.get(String(id))) || given || null;

/* The plate an order was driven on, from three places in falling order of how
   much the field is a plate.
   ─────────────────────────────────────────────────────────────────────────
   The console gave `car_license_number`, one string. This host gives
   `car.license`, an object, plus `car.callsign` — and the park uses the plate
   AS the callsign, which is why the old pullDrivers read the plate out of
   `it.car?.callsign` and got it right. The object's own field names are read
   defensively rather than assumed: the probe walks two levels and `car.license`
   sits at the second, so its children were never measured. Whatever it holds
   is in `raw` either way, and /api/schema/raw-fields can be asked. */
/* The last route point that names anywhere — the DESTINATION. route_points is
   the whole itinerary and a two-stop order has three of them, so [0] would file
   the pickup twice under two column names. Taken once and read three times, so
   the address and the two coordinates cannot come from different points. */
const dropPoint = (o) => (o?.route_points || []).filter((rp) => rp?.address).slice(-1)[0] || null;

const orderPlate = (o) => normPlate(
  o?.car?.license?.normalized_number || o?.car?.license?.number
  || (typeof o?.car?.license === 'string' ? o.car.license : null)
  || o?.car?.callsign || null);

async function pullTrips(from, to) {
  let cursor, total = 0, guard = 0;
  do {
    const { data } = await keyPost(YANGO_SURFACES.key.orders, {
      query: { park: { id: config.yango.parkId,
        order: { booked_at: { from: dubai(from), to: dubai(to, true) } } } },
      limit: config.yango.pageSize,
      ...(cursor ? { cursor } : {}),
    });
    const orders = data?.orders || [];
    const rows = orders.map((o) => ({
      platform: SRC, external_id: o.id, fleet_id: config.yango.fleet, plate: orderPlate(o),
      driver_ext_id: o.driver_profile?.id,
      driver_name: nameFor(o.driver_profile?.id, o.driver_profile?.name),
      /* created_at, NOT booked_at — measured from the raw order on 2026-09-10.
         ────────────────────────────────────────────────────────────────────
         `booked_at` is Yango's CLOSING stamp, not the request. On order
         a9247ff0…:

             created_at   08:54:08   the order exists
             driving_at   08:54:11   the driver moves
             ended_at     08:54:21   the trip ends
             booked_at    08:55:07   AFTER the end

         and `order_time_interval` confirms it — its `to` is booked_at to the
         millisecond. Mapping booked_at onto requested_at therefore filed every
         Yango trip as ENDING BEFORE IT STARTED: 7 of 7 for this driver on this
         day, and it is systematic rather than occasional, so every Yango
         duration this product has ever shown was negative.

         Nothing noticed because nothing subtracts them where a reader would
         see it. The trip list prints both and the eye slides over an end time
         a minute earlier — which is exactly the sort of thing a page has to
         check rather than display. api/trip_shape_sql.js now refuses a
         negative duration outright.

         booked_at is kept as the fallback for an order that somehow carries no
         created_at: a request time that is late is better than none. */
      requested_at: o.created_at || o.booked_at, ended_at: o.ended_at,
      pickup_addr: o.address_from?.address || null,
      /* The coordinates, which the console never sent and this host does. The
         columns have existed since sql/schema.sql; leaving them null would put
         every Yango trip off the map beside Uber's, for want of two fields
         that arrive in the same object as the address already being read. */
      pickup_lat: num(o.address_from?.lat), pickup_lng: num(o.address_from?.lon),
      /* The DESTINATION is the last route point, not the first. route_points
         is the whole itinerary — a two-stop order has three of them — and
         taking [0] would file the pickup twice under two column names. */
      dropoff_addr: dropPoint(o)?.address || null,
      dropoff_lat: num(dropPoint(o)?.lat), dropoff_lng: num(dropPoint(o)?.lon),
      /* Metres, filed as a string. num() so an empty one is absent rather
         than a journey of zero kilometres. */
      distance_km: num(o.mileage) != null ? num(o.mileage) / 1000 : null,
      status: o.status, product: o.category, payment_type: o.payment_method,
      price: num(o.price),
      /* This host sends no currency_code. The park is Dubai and every fare it
         has ever filed is AED; the raw order is stored, so a park that one day
         is not can be found rather than silently converted. */
      currency: 'AED', raw: o,
    })).filter((r) => r.external_id);
    if (rows.length) total += await upsertMany('trip', rows, ['platform', 'external_id']);
    cursor = data?.cursor;
    if (orders.length === 0) break;
  } while (cursor && ++guard < 2000);
  return total;
}

/* ── the roster, from the endpoint that decomposes the name ──────────────
   This is the fix for the split this file has carried a comment about since
   the console days: one Yango driver arriving as two people because
   orders/list files "Khalil Aliyan" and the roster files "Aliyan Khalil".
   driver-profiles/list gives first_name and last_name SEPARATELY, so the
   composed name is the one whose word order we can account for — and it now
   comes from a host that needs no cookie, which is what makes it reachable at
   all while the console is refused.

   It writes driver_compliance as well as driver_platform_state, which the
   console path never did, and the phone is why: src/identity_link.js joins a
   person's two records on a phone number the roster filed against both, and
   Yango's drivers were invisible to it because nothing wrote their numbers. */
const firstString = (v) => {
  if (typeof v === 'string') return v.trim() || null;
  if (Array.isArray(v)) { for (const x of v) { const s = firstString(x); if (s) return s; } return null; }
  if (v && typeof v === 'object') {
    for (const k of ['number', 'phone', 'value', 'normalized_number', 'id']) {
      const s = firstString(v[k]); if (s) return s;
    }
  }
  return null;
};
/* The licence object's field names were never measured — it sits one level
   below where /api/probe/yango/keyapi stops — so the candidates are tried and
   the key set is LOGGED the first time none matches, which makes the next run's
   log the answer instead of another round trip. */
let licenceKeysLogged = false;
const licenceOf = (dl) => {
  if (!dl || typeof dl !== 'object') return { no: firstString(dl), exp: null };
  const no = firstString(dl.number ?? dl.normalized_number ?? dl.licence_number ?? dl.license_number);
  const exp = dl.expiry_date || dl.expiration_date || dl.expires_at || dl.valid_until || null;
  if (!no && !licenceKeysLogged) {
    licenceKeysLogged = true;
    log.warn(SRC, 'driver_license has no field this maps — the keys it does have',
      { keys: Object.keys(dl).slice(0, 20) });
  }
  return { no, exp: exp ? String(exp).slice(0, 10) : null };
};

async function pullRoster() {
  const LIMIT = 200;
  let offset = 0, seen = 0, total = 0, guard = 0;
  const states = [], compliance = [];
  for (;;) {
    const { data } = await keyPost(YANGO_SURFACES.key.drivers,
      { query: { park: { id: config.yango.parkId } }, limit: LIMIT, offset });
    const items = data?.driver_profiles || [];
    if (!items.length) break;
    for (const it of items) {
      const d = it.driver_profile || {};
      if (d.id == null) continue;
      /* decomposed(d) directly, not a rebuilt {id, first_name, last_name}.
         The driver_profile object already IS that shape, and composing the two
         parts a second time here would be a second place the name is built —
         which is the whole defect this endpoint is being read to avoid, and
         which test/yango_one_name.test.mjs counts. */
      const name = decomposed(d);
      const plate = it.car?.normalized_number || it.car?.number || it.car?.callsign || null;
      states.push(stateRow({
        platform: SRC, driverExtId: d.id, fleetId: config.yango.fleet, name,
        /* current_status is what the driver is doing right now (online, busy,
           offline) and work_status is whether the park employs them. The
           roster is a question about employment, so work_status leads and the
           live status is the fallback for a record that has none. */
        rawState: d.work_status || it.current_status?.status,
        reason: d.check_message || null,
        vehicleExtId: it.car?.id || null,
        plate: plate ? normPlate(plate) : null,
        raw: { work_status: d.work_status, current_status: it.current_status?.status,
          work_rule_id: d.work_rule_id, hire_date: d.hire_date,
          employment_type: d.employment_type, has_contract_issue: d.has_contract_issue },
      }));
      const lic = licenceOf(d.driver_license);
      compliance.push({
        platform: SRC, driver_ext_id: String(d.id), fleet_id: config.yango.fleet,
        full_name: name, phone: firstString(d.phones),
        licence_no: lic.no, licence_expires: lic.exp,
        state: d.work_status || it.current_status?.status || null,
        raw: rawJson({ driver_profile: d, current_status: it.current_status }),
      });
    }
    seen += items.length;
    offset += LIMIT;
    /* `total` only ends the walk when it is a REAL count. Number(null) is 0 and
       Number.isFinite(0) is true, so `seen >= known` was satisfied by a
       response that simply omitted the field — one page collected, no error,
       and a run that reports success with a fifth of the roster. A short page
       is the reliable signal and stays the primary one. */
    const known = data?.total == null ? null : Number(data.total);
    const complete = Number.isFinite(known) && known > 0 && seen >= known;
    if (items.length < LIMIT || complete || ++guard > 50) break;
  }
  if (states.length) {
    total += await upsertMany('driver_platform_state', states, ['platform', 'driver_ext_id']);
  }
  if (compliance.length) {
    await upsertMany('driver_compliance', compliance, ['platform', 'driver_ext_id']);
  }
  log.info(SRC, 'roster', { drivers: seen, with_phone: compliance.filter((c) => c.phone).length });
  return total;
}

/* ── the cars, which is a VIN per plate from a second independent source ──
   Nothing but src/sources/uber_fleet.js has ever written vehicle_profile, so
   every VIN this product holds came from one channel and could not be checked
   against anything. Yango names 104 of the same cars with their own VINs.

   The rows are keyed (platform, vehicle_ext_id), so these do not overwrite
   Uber's — they sit beside them, and sql/schema_v66.sql's vehicle_plate view
   is what makes one car read as one car afterwards. That view had to exist
   BEFORE this function did: four LEFT JOINs in the read API joined
   vehicle_profile on plate and would have printed a car known to both channels
   twice, or silently picked one of the two. */
async function pullCars() {
  const LIMIT = 200;
  let offset = 0, seen = 0, total = 0, guard = 0;
  for (;;) {
    const { data } = await keyPost(YANGO_SURFACES.key.cars,
      { query: { park: { id: config.yango.parkId } }, limit: LIMIT, offset });
    const cars = data?.cars || [];
    if (!cars.length) break;
    const rows = cars.filter((c) => c?.id != null && String(c.id).trim()).map((c) => ({
      platform: SRC, vehicle_ext_id: String(c.id), fleet_id: config.yango.fleet,
      plate: normPlate(c.normalized_number || c.number || c.callsign),
      make: c.brand || null, model: c.model || null,
      /* num(), not Number.isFinite(Number(x)). Number(null) and Number('') are
         both 0 and Number.isFinite(0) is true, so a car with no year on record
         was stored as the year 0 — a measurement where there was none, on a
         column a page prints beside the make. */
      year: num(c.year),
      colour: c.color || null,
      /* Uppercased and trimmed. A VIN is a 17-character identifier and the two
         channels must agree on its spelling or the cross-check this exists for
         compares a string with itself in another case and reports a fleet
         twice its size. */
      vin: c.vin ? String(c.vin).trim().toUpperCase() || null : null,
      /* NOT compliance_status. Yango's car `status` is a WORK status — the
         values are `working` and the like — while the only other writer of
         that column, src/sources/uber_fleet.js, puts Uber's document-compliance
         verdict there, and /api/vehicle/profile prints it as the car's
         compliance. Filing a work status under it would have made a working
         car read as document-compliant on a page an operator checks documents
         on. It rides in `raw`, where it is true, until a column means it. */
      raw: rawJson(c),
    }));
    if (rows.length) total += await upsertMany('vehicle_profile', rows, ['platform', 'vehicle_ext_id']);
    seen += cars.length;
    offset += LIMIT;
    /* Same trap as the roster walk above: an absent `total` reads as 0 and
       Number.isFinite(0) is true, which ends the walk after one page. */
    const known = data?.total == null ? null : Number(data.total);
    const complete = Number.isFinite(known) && known > 0 && seen >= known;
    if (cars.length < LIMIT || complete || ++guard > 50) break;
  }
  log.info(SRC, 'cars', { cars: seen, written: total });
  return total;
}

/* Weekly, on the same Monday grid as Uber — never one call for the run's whole
   window. The summary endpoint aggregates whatever range it is asked, so a
   backfill asking for a year got one 366-day row per driver, stamped with the
   run's own bounds. Ten of those smeared AED 17,000 across every month of the
   record at a flat forty-six dirhams a day — including months before Yango had
   carried a single trip — and the resolution in sql/schema_v23.sql could not
   help, because nothing finer existed for the days only the year-row covered.
   The window a report is asked for is the key it is stored under; a moving
   window is a duplicate and a huge one is a smear. */
/* ONCE A DUBAI DAY, AND ONLY FOR WEEKS WE DO NOT HAVE. (2026-09-29)
   ─────────────────────────────────────────────────────────────────────────
   This asked every closed week in the run's window on every run: the
   half-hourly incremental, the daily 30-day catch-up (five weeks) and the
   Sunday backfill (105 weeks), each refusal doubled by a cookie-free copy.
   About a thousand requests a week to a host that has refused every one of
   them since 2026-09-12, from an address its edge was already scoring as a
   robot — the volume is one of the things that may keep it that way, and it
   bought nothing: a refused week is refused whether it is asked once or
   forty-eight times.

   So the console is asked at most once per Dubai day (or once more after a
   new session is saved on the Settings page, which deserves its own try), for
   the closed weeks that hold no console-written rows, newest first, stopping
   at the first refusal. A day it answers, up to CONSOLE_WEEKS_PER_DAY weeks
   are fetched in one go. The cost is that a recovery is noticed within a day
   rather than half an hour, for a weekly figure.

   The one row every attempt writes — YANGO_CONSOLE's checked_at — is the
   gate, so it survives the redeploys that start a new process (28 on
   2026-09-10 alone) without a table of its own. */
export const CONSOLE_WEEKS_PER_DAY = 8;
/* The key in driver_performance.raw that marks a week REBUILT from the key
   host rather than read from the console, so that the console can still fill
   and overwrite it the day it answers. */
export const REBUILT_MARK = 'rebuilt_from';

export async function consoleGate(db = pool, now = new Date()) {
  const { rows } = await db.query(
    `SELECT c.checked_at, c.state,
            (SELECT updated_at FROM app_setting WHERE key = 'YANGO_COOKIE') AS saved_at
       FROM credential_state c
      WHERE c.provider = $1 AND c.credential = 'YANGO_CONSOLE'
      ORDER BY c.checked_at DESC NULLS LAST LIMIT 1`, [SRC]).catch(() => ({ rows: [] }));
  const last = rows?.[0];
  const asked = last?.checked_at ? new Date(last.checked_at) : null;
  if (!asked || Number.isNaN(asked.getTime())) return { open: true, why: 'never asked' };
  const saved = last.saved_at ? new Date(last.saved_at) : null;
  if (saved && saved > asked) return { open: true, why: 'a new session was saved after the last attempt' };
  if (dubaiIso(asked) !== dubaiIso(now)) return { open: true, why: 'not yet asked today' };
  return { open: false, asked, state: last.state };
}

/* Closed weeks in the window holding no console-written row, newest first —
   the week that has just closed is the one a reader is waiting for. */
async function weeksWanted(from, to, now = new Date(), db = pool) {
  const weeks = [...closedWeeks(from, to, now)];
  if (!weeks.length) return [];
  const { rows } = await db.query(
    `SELECT DISTINCT period_start::text AS s FROM driver_performance
      WHERE platform = $1 AND period_start BETWEEN $2::date AND $3::date
        AND period_end = period_start + 6
        AND NOT coalesce(raw ? '${REBUILT_MARK}', false)`,
    [SRC, iso(weeks[0].start), iso(weeks.at(-1).start)]).catch(() => ({ rows: [] }));
  const have = new Set((rows || []).map((r) => String(r.s).slice(0, 10)));
  return weeks.filter((w) => !have.has(iso(w.start))).reverse();
}

/* Not asked, on purpose. A run that skipped the console because it refused
   earlier today is not a run where everything worked, so it still reaches
   the run's status — as 'partial', with this sentence — but it is not an
   error to be logged at error level every half hour. */
class Held extends Error {}
const dubaiClock = (d) => new Date(d.getTime() + 4 * 3600e3).toISOString().slice(11, 16);

async function pullDrivers(from, to, chunks = [], now = new Date()) {
  let total = 0;
  const wanted = await weeksWanted(from, to, now);
  if (!wanted.length) return 0;
  const gate = await consoleGate(pool, now);
  if (!gate.open) {
    /* Answered today: whatever is still missing waits for tomorrow's pass. */
    if (gate.state === 'ok') return 0;
    throw new Held(`not asked — ${wanted.length} closed week${wanted.length === 1 ? '' : 's'} missing; `
      + `fleet.yango.com was asked at ${dubaiClock(gate.asked)} Dubai today and refused (${gate.state}), `
      + 'so it is asked again tomorrow, or sooner if a new session is saved');
  }
  /* closedWeeks, for the same reason Uber uses it: driver_performance is keyed
     on (period_start, period_end), so an open week asked for today would key a
     partial week under the whole week's identity — and this endpoint aggregates
     whatever range it is given, which is the smear the comment above is about.
     The week lands when it closes. */
  for (const { start, end } of wanted.slice(0, CONSOLE_WEEKS_PER_DAY)) {
    /* PER WEEK, like fms.js and uber.js already do — and now STOPPING at the
       first refusal rather than walking on. A window that refused is a
       window, not a run; but a host that refused this minute will refuse the
       next week this minute too, and asking it again is the volume the
       paragraph above is about. */
    let data = null;
    try {
      ({ data } = await post(YANGO_SURFACES.console.summary,
        { date_from: iso(start), date_to: iso(end), sort: { field: 'driver_id', direction: 'asc' } }));
    } catch (e) {
      const why = String(e && e.message ? e.message : e).slice(0, 300);
      log.warn(SRC, 'driver week refused', { from: iso(start), to: iso(end), err: why,
        not_asked: wanted.length - 1 });
      chunks.push({ from: iso(start), to: iso(end), rows: 0, error: why });
      break;
    }
    const items = data?.items || [];
    /* The console's own week replaces a REBUILT one whole: a driver the
       rebuild filed and the console did not would otherwise keep a rebuilt
       row beside the console's rows for the same week. Only when it answered
       WITH drivers — an empty list is not the console's account of a week
       the key host saw trips in, and must not erase that account. */
    if (items.length) {
      await pool.query(`DELETE FROM driver_performance WHERE platform = $1 AND period_start = $2::date
        AND period_end = $3::date AND coalesce(raw ? '${REBUILT_MARK}', false)`, [SRC, iso(start), iso(end)]);
    }
    /* NO LIMIT IS SENT AND NO CURSOR IS READ, while both sibling endpoints in
       this file page. uber.js:1115 records what that cost once already on the
       identical shape — an API's default page of 50 against a 152-driver
       fleet, so driver_platform_state held a third of the roster and every
       "on the books but not earning" figure was computed over that third.

       It is not fixed here because it cannot be measured here: this park
       answers 403 (YANGO_PARK_ID is not entitled), so the page size and the
       cursor's spelling are both unknown, and paging invented against an
       endpoint nobody can call is a guess shipped as a fix. What IS possible
       is noticing: a count sitting exactly on a round boundary is what a first
       page looks like, and saying so beats discovering it a year later. */
    if (items.length && items.length % 50 === 0) {
      log.warn(SRC, 'driver week landed exactly on a page boundary — is this endpoint paged?',
        { from: iso(start), to: iso(end), items: items.length,
          hint: 'measure the page size and cursor once the park is entitled, then page it like pullTrips' });
    }
    const rows = items.map((it) => ({
      platform: SRC, fleet_id: config.yango.fleet, driver_ext_id: it.driver?.id,
      driver_name: decomposed(it.driver),
      plate: normPlate(it.car?.callsign), period_start: iso(start), period_end: iso(end),
      /* `distance`, in metres — Yango's own field name. This read
         `sum_distance`, which the summary does not carry, so distance_km was
         NULL on every console row ever stored (measured 2026-09-29: the 112
         rows from 2026-05-11 carry raw.distance totalling 3,088 km). */
      trips: it.count_orders_completed,
      distance_km: (it.distance ?? it.sum_distance) != null ? Number(it.distance ?? it.sum_distance) / 1000 : null,
      hours_online: it.work_time_seconds != null ? it.work_time_seconds / 3600 : null,
      /* NET, like every other channel's earnings — this was the gross.
         ─────────────────────────────────────────────────────────────────
         driver_payout_day.earnings is one column and api/income_sql.js prints
         one sentence over it: "net payout, after the platform's commission —
         this is the money that arrived". Uber's side of that column is
         netOutstanding, which is net. Yango's was price_cash + price_cashless,
         which is what the riders paid — so a quarter of Yango's line was
         Yango's own commission, described to a reader as money that arrived.

         Measured on production for August 2026: Aliyan Khalil, gross 3,069.00
         against a platform commission of -749.58, which is 24.4%. Across the
         fleet's Yango line for the month, roughly AED 1,320-1,590 of the
         5,846.06 the product reported had never reached the operator.

         price_platform_commission is filed NEGATIVE by Yango — the funnel
         route at api/analytics_routes.js reads it as it stands — so this adds
         rather than subtracts, and a row that omits the field falls back to
         the gross rather than to nothing.

         RESTATING HISTORY NEEDS A BACKFILL: rows already stored keep the
         gross until this window is collected again. */
      /* A SUMMARY THAT CARRIES NO MONEY FIELD IS NOT A ZERO (CAL-M2).
         ─────────────────────────────────────────────────────────────────
         This summed the three with `|| 0`, so a field that was never sent
         became a measured 0.00 — the opposite of the promise in the paragraph
         above, which said an omitted field falls back to the gross "rather
         than to nothing". Since the week of 2026-10-12 Yango's driver summary
         carries none of the three: measured on production 2026-12-17, rows
         with price_cash, price_cashless or price_platform_commission ran Sep
         13 of 13, Oct 4 of 22, Nov 0 of 44, Dec 0 of 8, and the last one is
         the week starting 2026-10-05. The rows still pass the trips filter
         below, so November held 255 Yango payout-days over 11 drivers, every
         one at AED 0.00, beside AED 7,373 of Yango fares on 133 bookings —
         and api/income_sql.js then set those fares aside because "the payout
         rows sum to exactly zero", which is true and is not the reason.

         NULL when the summary carries none of the three: the platform
         reported trips and hours and no money, and that is what is stored.
         A row carrying any of them is summed as before, the missing ones
         counting nothing (a commission with no price is still a real figure
         to subtract from a price that was zero). Rows already stored are
         restated by sql/schema_v139.sql. */
      earnings: summaryEarnings(it),
      /* Unchanged, and deliberately: cash is what the driver was handed, which
         is a fact about custody rather than about commission. */
      cash_earnings: it.price_cash, raw: it,
    /* A driver who did nothing that week comes back as a row of zeros, and a
       zero is a measure — it would claim the week's days in the resolution and
       expand seven rows of nothing per idle driver per week. A week with no
       work is represented by no row, the same way a day with no trips is. */
    })).filter((r) => r.driver_ext_id
      && ((r.trips || 0) > 0 || (r.earnings || 0) > 0 || (r.hours_online || 0) > 0));
    if (rows.length) total += await upsertMany('driver_performance', rows,
      ['platform', 'driver_ext_id', 'period_start', 'period_end']);
    await maybeRoster(data);
    chunks.push({ from: iso(start), to: iso(end), rows: rows.length, error: null });
  }
  return total;
}

/* One driver-week's net from Yango's summary, or NULL where the summary
   reports no money at all — see the CAL-M2 paragraph where it is used.
   Exported so test/cal_revenue_economics.test.mjs can hold it. */
export function summaryEarnings(it) {
  const keys = ['price_cash', 'price_cashless', 'price_platform_commission'];
  if (!keys.some((k) => it?.[k] != null && it[k] !== '')) return null;
  return (Number(it.price_cash) || 0) + (Number(it.price_cashless) || 0)
    + (Number(it.price_platform_commission) || 0);
}

/* The roster snapshot rides on the summary response; one pass is enough and it
   is not window-keyed, so it upserts identically from any week. */
async function maybeRoster(data) {
  const roster = (data?.items || []).map((it) => stateRow({
    platform: SRC, driverExtId: it.driver?.id, fleetId: config.yango.fleet,
    name: decomposed(it.driver),
    rawState: it.driver?.status || it.status || it.driver?.work_status,
    reason: it.driver?.status_reason,
    plate: it.car?.callsign ? normPlate(it.car.callsign) : null,
    raw: { status: it.driver?.status, trips_per_hour: it.trips_per_hour },
  })).filter((r) => r.driver_ext_id);
  if (roster.length) await upsertMany('driver_platform_state', roster, ['platform', 'driver_ext_id']);
}

/* WHAT EACH LEDGER GROUP IS, AS A HEADLINE COLUMN.
   ─────────────────────────────────────────────────────────────────────────
   Yango publishes 89 transaction categories in 17 groups. Grouping is the
   provider's own — group_id arrives on every row — so this maps GROUPS and
   not categories, which is what makes it survive Yango adding a category.

   Measured on the Ecosine park over the ninety days to 2026-09-16, the eleven
   categories that actually carried a row:

     card                    platform_card         255 rows   +8,659.40
     cash_collected          cash_collected        235 rows   +4,214.00
     platform_ride_fee       platform_fees         238 rows   -2,710.84
     card_toll_road          platform_card         130 rows     +540.00
     platform_mandatory_fee  mandatory_taxes_fee   106 rows     -530.00
     platform_reposition_fee platform_fees          77 rows     -266.30
     platform_ride_vat       platform_fees         238 rows     -135.54
     promotion_discount      platform_promotion     15 rows     +133.00
     promotion_promocode     platform_promotion     15 rows      +89.60
     tip                     platform_tip           14 rows      +53.25
     compensation            platform_card           2 rows       +0.00

   THIS IS THE COMMISSION THIS FILE SAYS CANNOT BE MEASURED. The comment at the
   head of this module states, and has stated since the key host was adopted,
   that "an order carries no commission field, and Yango's commission is about
   24% of the gross (Aliyan Khalil, August 2026: gross 3,069.00 against
   -749.58)" — and that sentence is the reason driver_performance.earnings
   holds the GROSS for this provider under a column api/income_sql.js describes
   to a reader as "the money that arrived".

   The estimate was the right order and is now a measurement: fees of 3,642.68
   (platform_fees 3,112.68 + mandatory_taxes_fee 530.00) against a gross of
   13,413.40 (card 8,659.40 + cash 4,214.00 + tolls 540.00) is 27.2%.

   A group this table does not know is NOT silently dropped and NOT folded into
   a headline. It lands in `components` and in `unclassified`, and the run logs
   it by name — because a new group quietly added to `earnings` would move a
   money figure with nothing anywhere saying why. */
export const LEDGER_GROUPS = Object.freeze({
  cash_collected: 'cash_collected',
  platform_card: 'earnings',
  platform_corporate: 'earnings',
  platform_promotion: 'earnings',
  partner_rides: 'earnings',
  platform_marketing_other: 'earnings',
  platform_other: 'earnings',
  partner_contractor_other: 'earnings',
  platform_fees: 'commission',
  partner_fees: 'commission',
  mandatory_taxes_fee: 'taxes',
  platform_tip: 'tips',
});

async function pullLedger(from, to) {
  let cursor, total = 0, guard = 0;
  /* Per Dubai DAY, accumulated as the pages arrive rather than held as rows.
     The whole point of this pull for the Payout tab is a per-date figure, and
     summing at the end would mean holding every transaction of a backfill in
     memory on a basic-xxs instance to produce ninety numbers. */
  const days = new Map();
  const unknownGroups = new Set();
  do {
    const { data } = await keyPost(YANGO_SURFACES.key.ledger, {
      query: { park: { id: config.yango.parkId,
        transaction: { event_at: { from: dubai(from), to: dubai(to, true) } } } },
      /* A THOUSAND, which is the documented ceiling. The console path asked
         for a hundred because that was its ceiling; carrying that number over
         to a host that allows ten times as much would have made a ninety-day
         backfill thirteen round trips instead of two. */
      limit: 1000,
      ...(cursor ? { cursor } : {}),
    });
    const txns = data?.transactions || [];
    const rows = txns.map((t) => ({
      platform: SRC, external_id: t.id, fleet_id: config.yango.fleet,
      /* THE KEY HOST NAMES THIS FIELD DIFFERENTLY. The console sent driver_id
         and driver_name flat; this host sends driver_profile_id and no name at
         all. Mapping the console's names against this host's rows would have
         written a ledger with every driver null — the same class of silent
         mis-mapping the trip mapper at the head of this file was fixed for. */
      driver_ext_id: t.driver_profile_id,
      driver_name: nameFor(t.driver_profile_id, null),
      order_ref: t.order_id, event_at: t.event_at,
      category: t.category_id, amount: t.amount,
      currency: t.currency_code || 'AED', description: t.description, raw: t,
    })).filter((r) => r.external_id);
    if (rows.length) total += await upsertMany('ledger_entry', rows, ['platform', 'external_id']);

    for (const t of txns) {
      const amt = Number(t.amount);
      const day = dubaiIso(new Date(t.event_at));
      if (!Number.isFinite(amt) || !day) continue;
      const d = days.get(day) || { day, earnings: 0, cash_collected: 0, commission: 0,
        taxes: 0, tips: 0, unclassified: 0, components: {}, currency: t.currency_code || 'AED' };
      const col = LEDGER_GROUPS[t.group_id];
      if (col) d[col] += amt;
      else { d.unclassified += amt; if (t.group_id) unknownGroups.add(t.group_id); }
      const k = t.category_id || 'unknown';
      const c = d.components[k] || { rows: 0, sum: 0, group: t.group_id || null,
        name: t.category_name || null };
      c.rows += 1; c.sum += amt;
      d.components[k] = c;
      days.set(day, d);
    }

    cursor = data?.cursor;
    if (txns.length === 0) break;
  } while (cursor && ++guard < 2000);

  if (unknownGroups.size) {
    log.warn(SRC, 'ledger groups this collector does not classify', {
      groups: [...unknownGroups].join(', '),
      effect: 'their amounts are in platform_account_day.unclassified and in components, '
        + 'and in none of earnings, commission, taxes or tips',
    });
  }

  /* One row per day into the provider's-own-books table. Every figure here is
     SUMMED BY US from dated rows, which is a weaker thing than Uber's daily
     statement — Uber publishes an opening and a closing balance that can be
     checked against each other, and this has nothing to check against. basis
     says which, and the page must not present them as the same kind of fact.

     bank_transferred is NULL and stays NULL. Yango publishes no category
     anywhere in its 89 for a transfer from Yango to the company: the three
     that mention a bank — bank_payment, partner_service_transfer,
     partner_service_financial_statement — are in a group Yango itself names
     "Payouts from account balance to contractors", which is the PARK paying
     its DRIVERS, and none of the three carries a row for this park. A zero
     here would be a figure we cannot measure rendered as a number, which is
     the one thing this product exists not to do. */
  const rows = [...days.values()].map((d) => ({
    platform: SRC, fleet_id: config.yango.fleet, day: d.day, currency: d.currency,
    basis: 'ledger',
    opening_balance: null, closing_balance: null,
    earnings: Number(d.earnings.toFixed(2)),
    refunds_expenses: null,
    cash_collected: Number(d.cash_collected.toFixed(2)),
    bank_transferred: null,
    commission: Number(d.commission.toFixed(2)),
    tips: Number(d.tips.toFixed(2)),
    taxes: Number(d.taxes.toFixed(2)),
    components: { ...Object.fromEntries(Object.entries(d.components)
      .map(([k, v]) => [k, { ...v, sum: Number(v.sum.toFixed(2)) }])),
    ...(d.unclassified ? { _unclassified: { sum: Number(d.unclassified.toFixed(2)) } } : {}) },
    raw: null,
  }));
  if (rows.length) {
    await upsertMany('platform_account_day', rows, ['platform', 'fleet_id', 'day']);
    log.info(SRC, 'ledger summed per day', { days: rows.length,
      from: rows.map((r) => r.day).sort()[0], to: rows.map((r) => r.day).sort().at(-1) });
  }
  return total;
}

/* The weekly summary, rebuilt from the key host, for the closed weeks the
   console has not delivered — src/yango_rebuild.js has the whole account,
   including why online hours cannot be rebuilt. Only weeks the ledger's
   history reaches: a week before it would have trips and no money, and a
   zero there would be a figure nobody measured. */
export async function rebuildWeeks(from, to, now = new Date(), { db = pool, upsert = upsertMany, writes = REBUILD_WRITES } = {}) {
  if (!writes) return 0;
  const wanted = await weeksWanted(from, to, now, db);
  if (!wanted.length) return 0;
  const { rows: [span] } = await db.query(
    `SELECT min(event_at) AS first FROM ledger_entry WHERE platform = $1`, [SRC]);
  if (!span?.first) return 0;
  const covered = wanted.filter((w) => new Date(`${iso(w.start)}T00:00:00+04:00`) >= new Date(span.first));
  if (!covered.length) return 0;
  const comps = await weekComponents(db, iso(covered.at(-1).start), iso(covered[0].start));
  const keep = new Set(covered.map((w) => iso(w.start)));
  for (const [k, c] of comps) if (!keep.has(c.ws)) comps.delete(k);
  const rows = rebuiltRows(comps, { fleet: config.yango.fleet,
    nameOf: (id) => nameFor(id, null), plateOf: (p) => (p ? normPlate(p) : null) });
  if (rows.length) {
    await upsert('driver_performance', rows, ['platform', 'driver_ext_id', 'period_start', 'period_end']);
    log.info(SRC, 'weekly summary rebuilt from the key host',
      { weeks: keep.size, driver_weeks: rows.length });
  }
  return rows.length;
}

export async function collect({ from, to, mode }) {
  /* Per RUN, not for the life of the process. The collector is long-lived and
     a refusal remembered across runs would keep a recovered surface red until
     a restart. */
  keyRefusals.clear();
  const fails = [];
  const chunks = [];
  let drivers = 0, trips = 0, ledger = 0, rebuilt = 0;
  /* EACH SURFACE ON ITS OWN. Three endpoints — weekly driver summaries, the
     order list, the transaction ledger — sharing one try meant the first one
     to refuse took the other two with it, and this park refuses regularly.
     They are three different questions and two of them answering is worth
     having. */
  const surface = async (name, fn) => {
    try { return await fn(); } catch (e) {
      const why = String(e && e.message ? e.message : e).slice(0, 300);
      if (e instanceof Held) log.info(SRC, `${name} held`, { why });
      else log.error(SRC, `${name} failed`, { err: why });
      fails.push(`${name}: ${why}`);
      return 0;
    }
  };
  let cars = 0, roster = 0;
  try {
    /* Order matters, and it is the only reason it is this way round. A trip is
       filed under the DECOMPOSED name — first_name plus last_name, the one
       whose word order we can account for — so the endpoint that decomposes is
       asked before the endpoint that files trips, and seedNames() covers the
       drivers that endpoint does not return from what the roster already holds.
       On the console this was pullDrivers; on the key host it is pullRoster,
       and it is now the only thing standing between one Yango driver and two
       person_keys. */
    const known = await surface('names', seedNames);
    roster = await surface('roster', pullRoster);
    cars = await surface('cars', pullCars);
    trips = await surface('trips', () => pullTrips(from, to));
    /* The one the key host does not serve.
       ─────────────────────────────────────────────────────────────────────
       /v1/parks/summary/drivers/list answers 404 path_not_found and Yango
       publishes no key-host replacement for the weekly per-driver aggregate,
       so this stays on the console — which is refused at Yandex's edge, so it
       is expected to fail and its failure is not news. It is still ATTEMPTED,
       once a day (see consoleGate above pullDrivers), because "the console
       started working again" is a fact nobody will go and check by hand and
       this is the only thing that would notice.

       THE LEDGER USED TO BE IN THIS SENTENCE AND WAS NEVER ENTITLED TO BE.
       It was filed as console-only on the strength of a 404 at
       /v1/parks/transactions/list — a path Yango has never published, because
       every one of its seven transaction endpoints is v2 or v3. It is now on
       the key host with the rest of the collector, needs no cookie, and no
       longer waits on a session nobody can restore. */
    drivers = await surface('drivers (weekly aggregate — console only)',
      () => pullDrivers(from, to, chunks));
    ledger = await surface('ledger', () => pullLedger(from, to));
    /* After the ledger, because the rebuild reads what it just wrote. */
    rebuilt = await surface('weekly summary (rebuilt from the API key)', () => rebuildWeeks(from, to));
    log.info(SRC, 'names', { seeded: known, known: nameById.size });
    /* A floor the chunks can only worsen: logRun turns some-windows-failed into
       'partial' and all-failed into 'error', but it cannot see that a whole
       SURFACE was refused, because the driver weeks are the only windows here. */
    /* AND THE CHUNKS ARE ONE SURFACE, NOT THE RUN. (2026-09-29)
       ─────────────────────────────────────────────────────────────────────
       The driver weeks are the only windows this source reports, so logRun
       read "every window failed" as "the run failed" and wrote 'error' over
       this 'partial'. Measured on production: every Yango run since the
       console was refused was 'error' — incremental with 307 rows, catch-up
       with 789, the Sunday backfill with 15,112 — while trips, the roster,
       the cars and the ledger landed from the key host. /api/auth counts only
       ok/partial runs as the channel still collecting, so the YANGO_API_KEY
       and YANGO_PARK_ID rows had no run age at all and the console's
       'blocked' could not be scored as the one surface it is.

       `chunks_cover: 'surface'` tells logRun the windows belong to one
       surface among several; the status above already folds that surface's
       failure in. The trips surface is the one that decides 'error': a run
       whose trips failed has not collected Yango, whatever else it wrote. */
    const status = fails.length === 0 ? 'ok'
      : fails.some((f) => f.startsWith('trips:')) && !trips ? 'error'
        : (roster + cars + trips + drivers + ledger + rebuilt > 0 ? 'partial' : 'error');
    await logRun({ source: SRC, fleet_id: config.yango.fleet, mode,
      window_start: from, window_end: to, status,
      ...(chunks.length ? { chunks, chunks_cover: 'surface' } : {}),
      rows_written: trips + drivers + ledger + roster + cars + rebuilt,
      error: fails.length ? fails.join('; ').slice(0, 500) : null });
    log[fails.length ? 'warn' : 'info'](SRC, 'done',
      { trips, roster, cars, drivers, ledger, rebuilt, failed: fails.length || undefined });
  } catch (e) {
    /* Every surface is guarded above, so this is the run row's own write. It
       stays because a source that throws without one disappears from the
       status page rather than showing as broken. rows_written carries what
       actually landed rather than 0 — those rows are written and durable. */
    await logRun({ source: SRC, fleet_id: config.yango.fleet, mode,
      window_start: from, window_end: to, status: 'error',
      rows_written: trips + drivers + ledger + roster + cars + rebuilt,
      error: [String(e), ...fails].join('; ').slice(0, 500) });
    log.error(SRC, 'failed', { err: String(e) });
  }
}
