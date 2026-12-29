// Credential store: DB-backed settings, encrypted at rest, editable from the Settings page.
// Precedence: DB value (set via Settings UI) > environment variable > default.
// Secrets are encrypted with AES-256-GCM using SETTINGS_KEY (falls back to a key derived from
// DATABASE_URL so the app still works before a key is provisioned).
import crypto from 'node:crypto';
import { AsyncLocalStorage } from 'node:async_hooks';
import { pool } from './db.js';
import { log } from './log.js';
import { jwtExpiry } from './util.js';

const KEY = crypto.createHash('sha256')
  .update(process.env.SETTINGS_KEY || process.env.DATABASE_URL || 'fleet-dev-key')
  .digest();

function enc(plain) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', KEY, iv);
  const out = Buffer.concat([c.update(String(plain), 'utf8'), c.final()]);
  return `v1:${iv.toString('base64')}:${c.getAuthTag().toString('base64')}:${out.toString('base64')}`;
}
function dec(blob) {
  try {
    const [v, iv, tag, data] = String(blob).split(':');
    if (v !== 'v1') return null;
    const d = crypto.createDecipheriv('aes-256-gcm', KEY, Buffer.from(iv, 'base64'));
    d.setAuthTag(Buffer.from(tag, 'base64'));
    return Buffer.concat([d.update(Buffer.from(data, 'base64')), d.final()]).toString('utf8');
  } catch { return null; }
}

/* The values the code falls back to when neither the settings table nor the
   environment has one.
   ─────────────────────────────────────────────────────────────────────────
   src/config.js calls get('FMS_ECOSINE_USER', 'ecosinetranspor') — a working
   username, supplied by the code — and describeSettings reported the key as
   source "unset", configured false, which the Settings page paints amber. Two
   of the three warnings on that page were credentials that are present and in
   daily use: FMS has collected 41,809 trip rows with them. An operator reading
   amber goes looking for a credential that is not missing.

   Declared here rather than in config.js, and config.js reads THIS, so there
   is one place a default lives. Two copies of "what the fallback is" is how
   the page and the collector come to disagree about whether a thing is set. */
export const SETTING_DEFAULTS = {
  FMS_BASE: 'http://103.185.74.197/currentinfotest/ItlService.svc',
  FMS_ECOSINE_USER: 'ecosinetranspor',
  FMS_EGARI_USER: 'egariluxury',
  CABMAN_URL: 'https://app.cabman.ae/dtcabmanrestservice/api/trackingServices/GetIVDData',
  CABMAN_ECOSINE_ID: '81',
  CABMAN_ECOSINE_USER: 'admin_ecosine',
  CABMAN_EGARI_ID: '81',
  CABMAN_EGARI_USER: 'Egari_Luxury_Cars_Integration',
  CABMAN_CRON: '*/5 * * * *',
  /* Charging (src/sources/yocharge.js): PowerDrive's customers live on
     YoCharge's MENA region, not the global host — the global one answers
     "Token does not exist." to a working key (docs/COVERAGE.md "YoCharge"). */
  YOCHARGE_HOST: 'https://api.mena.yocharge.com',
  /* Every six hours, at 17 past, off the half-hour runs: a full read of the
     customers takes ~20 minutes at the host's pace. */
  YOCHARGE_CRON: '17 */6 * * *',
  YOCHARGE_WALLETS_CRON: '17 3,9,15,21 * * *',
  /* Tesla's free data (src/sources/tesla.js), on Dubai's clock: each car's last
     reading twice an hour, its alerts every three hours, and once a night its
     service visits, warranties, Supercharger sessions and learned range. */
  TESLA_CRON: '13,43 * * * *',
  TESLA_ALERTS_CRON: '29 1,4,7,10,13,16,19,22 * * *',
  TESLA_NIGHT_CRON: '19 3 * * *',
  /* PowerDrive's names for our fleets there (measured 2026-11-03: ecofleet
     104 customers, egari 47, ecofleet investor fleet 5). */
  YOCHARGE_FLEET_GROUPS: 'ecofleet,egari,ecofleet investor fleet',
  /* Card-machine payments (src/sources/network_cards.js, FIX-STATUS CARD-1):
     the Network International sheet the operator's team keeps, read hourly.
     NO sheet id here: the sheet is open to anyone with its link, so the link
     IS the credential — it reads every driver's Emirates ID — and it lives in
     DigitalOcean as the secret NETWORK_SHEET_LINK (CARD-1b, 2026-11-23). */
  NETWORK_SHEET_ID: '',
  NETWORK_SHEET_RANGE: 'A:J',
  NETWORK_CARDS_CRON: '33 * * * *',
  /* Network International's emailed POS reports (src/sources/ni_reports.js,
     FIX-STATUS NIR): read, read-only, inside the card-payments tick above. The
     mailbox's address and password live in DigitalOcean (NI_MAIL_USER,
     NI_MAIL_PASS — the password a secret); nothing is read until both are set. */
  NI_MAIL_HOST: '',
  NI_MAIL_PORT: '993',
  /* Which filter vouches for the sender, and which merchants a report may be
     for (the review of 2026-11-26). The sender itself is one fixed address in
     src/sources/ni_reports.js (SENDER), by the operator's ruling — not a
     setting. */
  NI_MAIL_AUTHSERV: 'mailspamprotection.com',
  NI_MERCHANTS: '200600866495:ecosine,200601523517:egari',
  /* FLIGHTS from the OpenSky Network (src/sources/flights.js, 2026-11-16).
     Two hosts: the token comes from OpenSky's Keycloak realm (OAuth2 client
     credentials — Basic auth on the REST API was switched off by OpenSky on
     2026-03-18), the data from the REST API. Both end in _URL, so both are
     environment-only (ENV_ONLY_KEYS below): the client secret is POSTed to
     the first of them. */
  OPENSKY_API_URL: 'https://opensky-network.org/api',
  OPENSKY_TOKEN_URL: 'https://auth.opensky-network.org/auth/realms/opensky-network/protocol/openid-connect/token',
  /* How many UTC days back the first run fills (and any later run re-asks
     where a day is missing). 30 days × 2 airports × 30 credits = 1,800 of the
     free account's 4,000 a day (measured: one one-day arrivals query costs 30). */
  OPENSKY_BACKFILL_DAYS: '30',
  /* Stop asking for arrivals once OpenSky says fewer than this many credits
     remain today (its X-Rate-Limit-Remaining header), so a backfill can never
     spend the whole day's allowance. */
  OPENSKY_CREDIT_FLOOR: '600',
  /* BytePlus SearchInfinity, the account's web search (src/sources/events_web.js,
     FIX-STATUS EVW2). Ends in _URL, so environment-only: the API key is sent to it. */
  SEARCHINFINITY_URL: 'https://torchlight.byteintlapi.com/search_api/web_search',
  /* Uber's fares, hourly at five past — src/run.js fareRefresh says why. Five
     past so it queues behind the :00 incremental and lands before the :15
     rollup; hourly because Uber publishes a ride's fare hours after it and
     the delay varies (measured 2026-10-07/08: 4 h one night, 15 h the next). */
  FARES_CRON: '5 * * * *',
  /* Three-hourly, offset off the hour so it does not start alongside the
     thirty-minute incremental and compete with it for the same session. */
  UBER_TIMELINE_CRON: '17 */3 * * *',
  /* THE WHOLE-ROSTER SWEEP, which had no schedule at all and last ran
     2026-08-27.
     ────────────────────────────────────────────────────────────────────────
     The three-hourly tick now asks about the whole roster over two days, so
     the daily hole is closed by that. This is the deep one: thirty days, which
     is what repairs history as Uber's window slides. Uber serves at most 31
     days, so a day that falls out of that window is unrecoverable for ever —
     nothing before 2026-07-28 exists because that is when the only sweep ever
     run started.

     Weekly, at 03:40 Dubai on a Sunday (23:40 UTC Saturday), which is the
     quietest hour the fleet has and well clear of the 02:40 Dubai full
     re-collection. Measured cost: the 2026-08-27 sweep wrote 132,038 rows
     across both fleets and the two fleet runs finished 97 seconds apart, so it
     is a two-minute job — there was never a cost reason for it to be
     unscheduled. */
  UBER_ROSTER_CRON: '40 23 * * 6',
  /* Uber runs two OAuth environments and an application belongs to ONE of
     them. A Test-environment client answers `unauthorized_client — the current
     application environment is mismatched with the OAuth server runtime` on
     the production endpoint while being perfectly valid on the sandbox one,
     which is a sentence nobody decodes on the first read. Overridable so a
     Test application can be pointed at the environment it was registered in
     rather than looking broken. */
  UBER_TOKEN_URL: 'https://login.uber.com/oauth/v2/token',
  /* The one REST surface that takes no org_id, and therefore the only one that
     can say what a valid org_id IS. Two callers need it — the diagnosis that
     turns a 403 into a sentence (src/auth_state.js) and the check that reads a
     pasted OAuth application (src/credcheck.js) — so it is named once here
     rather than spelled twice, and overridable for the same reason
     UBER_TOKEN_URL is: a Test-environment application lives on another host. */
  UBER_ORGS_URL: 'https://api.uber.com/v1/vehicle-suppliers/orgs',
  YANGO_BASE: 'https://fleet.yango.com',
  /* The OTHER Yango host, and the one the collector reads from now.
     fleet.yango.com is the web console and wants a Yandex session; it has
     answered 403 with an HTML page from a CDN edge since 2026-09-06, while
     the same park answers 401 with the cookie removed — a pair that is
     unreachable from one origin unless an edge is doing the refusing.
     fleet-api.yango.tech is Yango's own Fleet API, keyed rather than
     cookied, and the YANGO_API_KEY already stored opens it. Measured from
     production 2026-09-07: 145 drivers, 104 cars, live orders, no cookie. */
  YANGO_KEY_BASE: 'https://fleet-api.yango.tech',
  HOTEL_BASE: 'https://whale-app-iofbt.ondigitalocean.app',
  HOTEL_DOMAIN: 'hotel.ecosine.ae',
  /* BytePlus ModelArk again (2026-11-16), with thinking switched off.
     History: ModelArk was the first default, and every analyst pass on
     production timed out against it (`This operation was aborted` after 242 s
     — 120 s, twice) while the page called the analyst quiet; MiniMax replaced
     it, and from 2026-11-11 23:10Z every pass failed there with 402, "Token
     Plan usage limit reached". The timeouts were the model reasoning before
     it answered: with {thinking: {type: 'disabled'}} (src/config.js
     thinkingSwitch) production's real 30-day brief came back from
     DeepSeek V4 Pro, its GA build and Seed 2.0 Pro in 17-25 s, every
     proposal well-formed (COVERAGE "The analyst on ModelArk"). The key is
     ARK_API_KEY (config.analystModel falls back to it), already on both
     components for the daily report. The model is Seed 2.0 Pro, the one
     production's own measurement kept the most from: one pass each on
     2026-11-16, Seed 7 confirmed of 12 measured with none refuted or
     dropped (28 s), DeepSeek V4 Pro GA 5 of 9 with 1 refuted and 3 dropped
     (34 s) — COVERAGE "The analyst on ModelArk". It is also the chat
     assistant's model (AGENT_MODEL). */
  ANALYST_BASE_URL: 'https://ark.ap-southeast.bytepluses.com/api/v3',
  ANALYST_MODEL: 'seed-2-0-pro-260328',
  BACKFILL_MONTHS: '12',
  INCREMENTAL_DAYS: '3',
  /* Data retention (src/data_retention.js). dry_run counts what a pass would
     remove and removes nothing; only "on" removes. Telemetry is thinned past
     400 days and never inside the weekly backfill's window whatever this
     says; alerts are kept for ever unless a number of days (at least 365) is
     set — FMS keeps them ~100 days, so ours are the only long-term record. */
  RETENTION_MODE: 'dry_run',
  RETENTION_TELEMETRY_DAYS: '400',
  RETENTION_ALERT_DAYS: '0',
  RETENTION_BATCH: '5000',
  /* The two sites the operator named. Written as they appear in the address
     text, because that is the only handle the trip data gives — there is no
     geofence to match against. */
  /* Comma-separated sites; a `|` inside one lists the ways that ONE site is
     written in trip addresses. Terminal 3's parking stands in Al Garhoud and
     the two providers address it both ways — a fact this codebase already
     measures and states on /api/optimise — so a car recorded at "Dubai Int'l
     Airport" may be sitting on the Al Garhoud charger, and the address text
     cannot say which. Listing the alias is not a claim that the terminal has
     its own charger; it is a refusal to pretend the two names are two
     places. */
  CHARGING_SITES: "Al Garhoud|Dubai Int'l Airport, Dubai Production City",
  /* A driver who holds more cash than this is on the list "Block Uber cash trips"
     (api/cash_stop.js). The operator, 2026-12-29: AED 1,000. */
  UBER_CASH_STOP_AED: '1000',
  /* The SMS gateway (src/smsala.js). ECOSINE is the sender the operator chose
     on 2026-09-28; it delivers although the gateway's sender list still says
     "Requested" for it (docs/COVERAGE.md "SMSala"). */
  SMSALA_BASE: 'https://api2.smsala.com',
  /* ntfy push alerts (src/ntfy.js, api/alerts.js). The public server unless
     the operator runs their own. */
  NTFY_URL: 'https://ntfy.sh',
  /* The 07:00 daily report email (src/daily_report.js). GLM 5.2 on ModelArk
     writes its commentary — the operator's choice, 2026-09-29, and the model
     measured right about Ramadan 1448 where MiniMax was a year stale
     (docs/COVERAGE.md). ecosine.ae is the domain registered on Resend. */
  REPORT_MODEL_BASE_URL: 'https://ark.ap-southeast.bytepluses.com/api/v3',
  REPORT_MODEL: 'glm-5-2-260617',
  REPORT_FROM: 'Ecosine Fleet <reports@ecosine.ae>',
  /* The chat assistant (api/agent_routes.js): Seed 2.0 Pro, Seed 2.0 Lite when
     Pro does not answer (the operator, 2026-10-09). Both verified callable on
     the account that day with ModelArk's free probe. */
  AGENT_BASE_URL: 'https://ark.ap-southeast.bytepluses.com/api/v3',
  AGENT_MODEL: 'seed-2-0-pro-260328',
  AGENT_FALLBACK_MODEL: 'seed-2-0-lite-260428',
  SMSALA_SENDER: 'ECOSINE',
};

// The full catalogue the Settings page renders. `secret:true` values are never returned in clear.
/* What to do with a Bolt portal token, in a manager's words. It was eighty
   words about JWTs and sent the reader to "the Sources page", which is called
   Collection health and does not count it down: this page does. */
const BOLT_TOKEN_HINT = 'Lasts 7 days and does not renew itself: copy a new one from the Bolt owner portal. '
  + 'Signing that owner in again ends the old one, so paste it, then leave the portal alone. Do one fleet at a time.';
export const SETTING_DEFS = [
  { key: 'FMS_ECOSINE_USER', group: 'FMS / InfoTrack', label: 'Ecosine username', secret: false },
  { key: 'FMS_ECOSINE_PASS', group: 'FMS / InfoTrack', label: 'Ecosine password', secret: true },
  { key: 'FMS_EGARI_USER', group: 'FMS / InfoTrack', label: 'Egari username', secret: false },
  { key: 'FMS_EGARI_PASS', group: 'FMS / InfoTrack', label: 'Egari password', secret: true },

  { key: 'CABMAN_ECOSINE_ID', group: 'CABMAN DT', label: 'Ecosine interface unique id', secret: false },
  { key: 'CABMAN_ECOSINE_USER', group: 'CABMAN DT', label: 'Ecosine interface username', secret: false },
  { key: 'CABMAN_ECOSINE_PASS', group: 'CABMAN DT', label: 'Ecosine interface password', secret: true },
  { key: 'CABMAN_EGARI_ID', group: 'CABMAN DT', label: 'Egari interface unique id', secret: false },
  { key: 'CABMAN_EGARI_USER', group: 'CABMAN DT', label: 'Egari interface username', secret: false },
  { key: 'CABMAN_EGARI_PASS', group: 'CABMAN DT', label: 'Egari interface password', secret: true },

  { key: 'UBER_CLIENT_ID', group: 'Uber', label: 'OAuth client id', secret: false },
  { key: 'UBER_CLIENT_SECRET', group: 'Uber', label: 'OAuth client secret', secret: true },
  /* An Uber OAuth application is registered UNDER one org, so a second business
     needs a second application — not a second copy of the first one's keys.
     Left unset, both fleets share the pair above, which is what they did before
     these existed. */
  { key: 'UBER_TOKEN_URL', group: 'Uber', label: 'OAuth token endpoint', secret: false,
    hint: 'Leave as-is for production apps; sandbox-login.uber.com for a Test-environment app' },
  { key: 'UBER_ORGS_URL', group: 'Uber', label: 'Organisation list endpoint', secret: false,
    hint: 'The one REST surface that takes no org id, so it is what a pasted OAuth application '
      + 'is asked to name its own fleet. Moves with UBER_TOKEN_URL for a Test-environment app' },
  { key: 'UBER_CLIENT_ID_EGARI', group: 'Uber', label: 'OAuth client id — Egari', secret: false,
    hint: 'Only if Egari has its own Uber application; otherwise the shared client is used' },
  { key: 'UBER_CLIENT_SECRET_EGARI', group: 'Uber', label: 'OAuth client secret — Egari', secret: true,
    hint: 'Must be a PRODUCTION application registered under the Egari org, not a Test one' },
  { key: 'UBER_ORG_ENCRYPTED', group: 'Uber', label: 'Org id (encrypted, REST)', secret: false },
  { key: 'UBER_ORG_UUID', group: 'Uber', label: 'Org uuid (GraphQL/reports)', secret: false },
  { key: 'UBER_WEB_COOKIE', group: 'Uber', label: 'Supplier web session cookie', secret: true, hint: 'Expires — re-paste from a logged-in fleethub.uber.com session' },
  { key: 'UBER_ORG_UUID_EGARI', group: 'Uber', label: 'Org uuid — Egari', secret: false },
  { key: 'UBER_ORG_ENCRYPTED_EGARI', group: 'Uber', label: 'Org id (encrypted, REST) — Egari', secret: false },
  { key: 'UBER_WEB_COOKIE_EGARI', group: 'Uber', label: 'Supplier web session cookie — Egari', secret: true, hint: 'Expires — re-paste from a logged-in fleethub.uber.com session for the Egari org' },

  { key: 'YANGO_PARK_ID', group: 'Yango', label: 'Park id', secret: false },
  { key: 'YANGO_API_KEY', group: 'Yango', label: 'API key', secret: true },
  /* THE HINT SENT PEOPLE ON THE ONE ERRAND THAT CANNOT HELP. It opened with
     "Expires — re-paste from a logged-in fleet.yango.com session", and on
     2026-09-29 a cookie was re-pasted at 09:19:39Z and refused by Yandex's
     edge within seconds, exactly as the one before it was. The edge refuses
     this server's address before the session is read (docs/COVERAGE.md, the
     Yango console section), so what the operator needs from this line is what
     the cookie is for, and that pasting it again does not move the refusal. */
  { key: 'YANGO_COOKIE', group: 'Yango', label: 'Yandex session cookie', secret: true, hint: 'Used only for the weekly per-driver summary (online hours); trips, drivers, cars and payments come from the API key. Yandex\u2019s edge refuses this server\u2019s address before it reads the session, so re-pasting cannot help until that changes. The console is asked once a day.' },
  /* The second half of the KEY-BASED route, which needs no session at all.
     fleet.yango.com authenticates with a Yandex browser session, and Yandex's
     edge refuses that session when it is replayed from this host — measured
     2026-09-07, an HTML 403 from cdn.yandex.net in front of an API that
     answers JSON to everything else. fleet-api.yango.tech is the other door:
     X-API-Key and X-Client-ID, no cookie, nothing to re-paste weekly and
     nothing bound to a network. The key is already set; this is the piece
     that is missing. */
  { key: 'YANGO_CLIENT_ID', group: 'Yango', label: 'Fleet API client id', secret: false,
    hint: 'For fleet-api.yango.tech, which needs no cookie — issued with the API key in the Yango fleet portal' },

  { key: 'BOLT_CLIENT_ID', group: 'Bolt', label: 'OAuth client id', secret: false },
  { key: 'BOLT_CLIENT_SECRET', group: 'Bolt', label: 'OAuth client secret', secret: true },
  { key: 'BOLT_REFRESH_TOKEN', group: 'Bolt', label: 'Fleet-portal refresh token', secret: true,
    hint: 'The older shared token. Each fleet has one of its own below, so this one may stay empty.' },
  // Per fleet, because a token is issued to one fleet owner and the two fleets
  // have two. This comment used to say "single-use: the portal rotates it on
  // every exchange", contradicting the two hints three lines below it. The
  // hints were right — measured again 2026-09-22, fifteen consecutive
  // exchanges of one live token, code 0 every time, no successor in any
  // response. Nothing writes back here; a human re-captures when the exp runs
  // out, or sooner if somebody signs that owner into the portal again.
  /* "Rotates on use; the collector keeps it current" was the hint on both of
     these, and it is measured false. Spending a token against
     fleetOwnerPortal/getAccessToken on 2026-09-10 returned an access token and
     NO new refresh token — `code: 0`, and the refresh token that went in is the
     one still in hand. So nothing keeps it current: the JWT carries a hard
     seven-day life in its own claims (iat 13:59 on the 10th, exp 13:59 on the
     17th) and when that runs out somebody re-captures it from the portal.

     The difference is a week of collection. A hint saying the collector
     maintains it tells an operator there is nothing to diarise, and the first
     they would learn otherwise is Bolt going quiet. */
  { key: 'BOLT_REFRESH_TOKEN_ECOSINE', group: 'Bolt', label: 'Portal refresh token — Ecosine', secret: true, hint: BOLT_TOKEN_HINT },
  { key: 'BOLT_REFRESH_TOKEN_EGARI', group: 'Bolt', label: 'Portal refresh token — Egari', secret: true, hint: BOLT_TOKEN_HINT },

  { key: 'HOTEL_TOKEN', group: 'Hotel (ecosine.ae)', label: 'Operations manager bearer token', secret: true },
  { key: 'HOTEL_DOMAIN', group: 'Hotel (ecosine.ae)', label: 'x-domain header', secret: false },
  { key: 'HOTEL_BASE', group: 'Hotel (ecosine.ae)', label: 'API base url', secret: false },
  { key: 'HOTEL_EGARI_TOKEN', group: 'Hotel (Egari)', label: 'Operations manager bearer token — Egari', secret: true, hint: 'Egari hotel bookings are not collected until this is set (x-domain defaults to hotel.egari.ae). Until an Egari hotel booking is stored, no Egari journey is called unauthorized, because a hotel job cannot be ruled out.' },
  { key: 'HOTEL_EGARI_DOMAIN', group: 'Hotel (Egari)', label: 'x-domain header — Egari (blank = hotel.egari.ae)', secret: false },
  { key: 'HOTEL_EGARI_BASE', group: 'Hotel (Egari)', label: 'API base url — Egari (blank = the Ecosine one)', secret: false },

  /* TESLA FLEET API.
     ────────────────────────────────────────────────────────────────────────
     The fleet owns 80 Teslas — 70 Model Y and 10 Model 3 of 273 vehicles,
     measured on production 2026-09-10 — and we already hold a VIN for each,
     which is Tesla's own join key.

     Two tokens, and they are not interchangeable. The CLIENT ID and SECRET
     produce a PARTNER token through client_credentials, which authenticates
     the application and owns no vehicles: measured live, it answers
     `GET /api/1/vehicles` with 200 and a count of 0. Reading the fleet's cars
     needs a THIRD-PARTY token, which only the authorization-code flow can
     issue and which only the person who owns the cars in their Tesla account
     can approve. That approval yields a refresh token, and the refresh token
     is what lives here — it is the only one of the three that cannot be
     recovered without a human going back to Tesla and signing in again. */
  { key: 'TESLA_CLIENT_ID', group: 'Tesla', label: 'Client ID', secret: true,
    hint: 'From the app in Tesla’s developer account. Save it together with the secret below.' },
  { key: 'TESLA_CLIENT_SECRET', group: 'Tesla', label: 'Client secret', secret: true,
    hint: 'If Tesla gives a new one, paste it here and nowhere else. It is used within 4 hours.' },
  { key: 'TESLA_REFRESH_TOKEN', group: 'Tesla', label: 'Refresh token (from the Tesla sign-in)',
    secret: true,
    hint: 'Only for a personal Tesla account. The business account used now does not need it: leave it as it is.' },
  /* THE PENDING SIGN-IN, and it is here rather than in memory because the
     link is meant to be FORWARDED.
     ────────────────────────────────────────────────────────────────────────
     api/tesla_routes.js used to hold the OAuth `state` in a Map, on the
     reasoning that a handshake is one browser round trip and a value that
     survived a redeploy is a value an attacker had longer to guess. That
     reasoning describes a person signing in at their own keyboard. This link
     is built to be shown, copied and sent to whoever actually holds the Tesla
     account — usually not the person looking at the dashboard — and a
     forwarded link that dies in fifteen minutes, or the moment a basic-xxs
     container recycles, is a link that fails in normal use. It did, on the
     first real attempt: "That sign-in has expired", with nobody having done
     anything wrong.

     Persisting it costs nothing that matters. The value is still 24 random
     bytes, still compared in constant time, still single-use — consumed on
     the first match — and now it also has an explicit expiry stored beside
     it, which the Map only ever had by accident of process lifetime. */
  /* WHICH TOKEN HOST TO USE, as a setting rather than a constant.
     Tesla documents two auth hosts — auth.tesla.com for the authorize step and
     fleet-auth.prd.vn.cloud.tesla.com for the token exchange — and both answer
     a token POST. Tesla's edge refuses this server's provider range on one of
     them, so being able to point at the other without a deploy is the
     difference between a setting change and an infrastructure project.
     /api/probe/tesla/egress reports which one this server can reach. */
  /* THE CODE TESLA SENT BACK, HELD BECAUSE WE CANNOT SPEND IT HERE.
     ────────────────────────────────────────────────────────────────────────
     Tesla's edge refuses this server's provider range on both auth hosts
     (measured — see docs/COVERAGE.md), so the authorization code arrives
     perfectly and cannot be exchanged. Discarding it wasted the operator's
     entire sign-in: they did the one thing only they can do, and the result
     was thrown away because of a network problem downstream of them.

     So it is kept, briefly, for `bin/tesla-token.mjs` to spend from a network
     Tesla answers. A code is single-use and short-lived by design, which is
     also why holding one is a small thing to hold. */
  /* MARKED SECRET, and the argument for not marking it was simply wrong.
     ────────────────────────────────────────────────────────────────────────
     This was set to `secret: false` on the reasoning that redaction would
     otherwise hide the code from the only tool that exists to spend it. That
     reasoning was not checked, and it is false: api/admin_gate.js's
     redactSettings blanks `value` on EVERY row it is given, secret or not —
     the flag decides encryption at rest, not whether a non-admin can read the
     value back. So the change gave up encryption and bought no readability at
     all, which is the worst of both.

     The code reaches the person who needs it by being PRINTED ON THE CALLBACK
     PAGE — they have just completed the sign-in, so they are exactly the
     right audience for it, and nothing has to be read back out of the store
     at all. bin/tesla-token.mjs takes it as an argument. */
  { key: 'TESLA_PENDING_CODE', group: 'Tesla', label: 'Unspent sign-in code (set automatically)',
    secret: true,
    hint: 'Written when Tesla returns a code this server cannot exchange, and cleared once it '
      + 'is spent. The callback page shows it; it is not read back out of here.' },
  /* THE ACCESS TOKEN, STORED — because this server cannot mint one.
     ────────────────────────────────────────────────────────────────────────
     Normally an access token is a derived thing nobody stores: you hold the
     refresh token and mint one whenever you need it. That assumes you can
     REACH the auth host, and this server cannot — Tesla's edge refuses its
     provider range (measured; docs/COVERAGE.md). The data host answers it
     perfectly.

     So the split is: something on a network Tesla answers mints the token
     (bin/tesla-token.mjs), and this server USES it until it expires. Storing
     the expiry beside it is what keeps that honest — a token used past its
     life produces a 401 that reads like a revoked grant, and the difference
     between "expired, ask the keeper to run" and "Tesla revoked us" is the
     difference between a chore and an incident. */
  { key: 'TESLA_ACCESS_TOKEN', group: 'Tesla', label: 'Access token (set by the GitHub job “Tesla token”)',
    secret: true,
    hint: 'Set automatically every 4 hours; each one lasts 8. Tesla refuses this server’s sign-in, so '
      + 'a GitHub job takes the client ID and secret above, asks, and saves it here. If it stops, run that job by hand on GitHub.' },
  { key: 'TESLA_ACCESS_EXPIRES', group: 'Tesla', label: 'Access token expiry (epoch ms)',
    secret: false,
    hint: 'Set beside the token, so an expired one is said to be expired and not refused by Tesla.' },
  { key: 'TESLA_COMMAND_TOKEN', group: 'Tesla', label: 'Key for commands (set by the GitHub job “Tesla token”)',
    secret: true,
    hint: 'Set automatically every 4 hours, beside the access token. It is the one key that can send a command to a car; '
      + 'only Tesla control uses it, and only while an Owner has turned control on there.' },
  { key: 'TESLA_COMMAND_EXPIRES', group: 'Tesla', label: 'Key for commands expiry (epoch ms)',
    secret: false,
    hint: 'Set beside the key for commands, so an expired one is said to be expired.' },
  { key: 'TESLA_TOKEN_HOST', group: 'Tesla', label: 'OAuth token host', secret: false,
    hint: 'Leave blank for the documented default. Set it to '
      + 'https://auth.tesla.com/oauth2/v3 if the default is refused from this server.' },
  { key: 'TESLA_OAUTH_STATE', group: 'Tesla', label: 'Pending sign-in (set automatically)',
    secret: true,
    hint: 'Written when a sign-in link is minted and cleared the moment it is used. Not '
      + 'something to set by hand.' },
  /* Region decides the API host AND the token audience, and the two must
     match or every call 401s. Tesla serves three: na, eu and cn. A UAE fleet
     is EMEA, which Tesla routes through `eu`. Kept as a setting rather than a
     constant because the fleet could be re-homed and because getting it wrong
     produces an authentication error that reads like a bad secret. */
  /* CHARGING — PowerDrive (a YoCharge white label). The key is minted on the
     portal's API-keys page (cpms.powerdrive.ae/api-keys); the client id is
     PowerDrive's tenant id, the one its own portal sends with every request.
     Read-only: src/sources/yocharge.js can only send GET. */
  { key: 'YOCHARGE_API_KEY', group: 'Charging (PowerDrive)', label: 'API key', secret: true,
    hint: 'From the PowerDrive portal\u2019s API keys page. Read-only use: the collector only ever reads users, wallets and sessions.' },
  { key: 'YOCHARGE_CLIENT_ID', group: 'Charging (PowerDrive)', label: 'Client id (tenant)', secret: false,
    hint: 'PowerDrive\u2019s tenant id on YoCharge, sent as the client-id header beside the key.' },
  { key: 'YOCHARGE_HOST', group: 'Charging (PowerDrive)', label: 'API host', secret: false,
    hint: 'YoCharge\u2019s MENA region. The global host refuses a working PowerDrive key.' },
  { key: 'YOCHARGE_FLEET_GROUPS', group: 'Charging (PowerDrive)', label: 'Our fleet groups at PowerDrive', secret: false,
    hint: 'Comma-separated. Their customers\u2019 sessions are kept and a name-only match among them is offered for review.' },
  { key: 'YOCHARGE_CRON', group: 'Collector', label: 'Charging schedule (cron)', secret: false,
    hint: 'A full read of PowerDrive\u2019s customers takes ~20 minutes at its pace; every six hours is the default.' },
  { key: 'YOCHARGE_WALLETS_CRON', group: 'Collector', label: 'Charging wallets refresh (cron)', secret: false,
    hint: 'Our own drivers\u2019 wallets only, between the full reads: 03:17, 09:17, 15:17 and 21:17 Dubai by default.' },
  /* CARD MACHINES — Network International, read from a Google Sheet
     (src/sources/network_cards.js, src/google_sheets.js). A Google Cloud
     service account with the Sheets API enabled; the sheet is shared with its
     client_email as Viewer. */
  { key: 'NETWORK_SHEET_LINK', group: 'Card machines (Network International)', label: 'Sheet link (anyone with the link can view)', secret: true,
    hint: 'The card-payments sheet\u2019s link, as copied from the browser. Anyone holding it can read every driver\u2019s Emirates ID, so it is kept as a secret.' },
  { key: 'GOOGLE_SERVICE_ACCOUNT_JSON', group: 'Card machines (Network International)', label: 'Google service account key (JSON) — only if the link is restricted', secret: true,
    hint: 'The whole JSON key file of a Google Cloud service account with the Google Sheets API enabled. Share the card-payments sheet with the account\u2019s client_email as Viewer.' },
  { key: 'NETWORK_SHEET_ID', group: 'Card machines (Network International)', label: 'Google Sheet id', secret: false,
    hint: 'Only with a service account key: the long id in the sheet\u2019s address. Without one, it is taken from the link.' },
  { key: 'NETWORK_SHEET_RANGE', group: 'Card machines (Network International)', label: 'Range to read', secret: false,
    hint: 'A:J reads the first tab. Name a tab to read another, e.g. Data!A:J.' },
  { key: 'NI_MAIL_HOST', group: 'Card machines (Network International)', label: 'Emailed reports: mail server (IMAP)', secret: false,
    hint: 'The server of the mailbox Network International\u2019s daily MERCHANT TRANSACTION ACTIVITY reports are forwarded to. The password is sent there, so it is set in DigitalOcean, not here. Read only: nothing is marked read, moved or deleted.' },
  { key: 'NI_MAIL_PORT', group: 'Card machines (Network International)', label: 'Emailed reports: IMAP port (TLS)', secret: false,
    hint: '993 by default.' },
  { key: 'NI_MAIL_USER', group: 'Card machines (Network International)', label: 'Emailed reports: mailbox address', secret: false,
    hint: 'The mailbox\u2019s login. With the password, the bank\u2019s amounts replace the sheet\u2019s on the days a report covers; the driver still comes from the sheet.' },
  { key: 'NI_MAIL_PASS', group: 'Card machines (Network International)', label: 'Emailed reports: mailbox password', secret: true,
    hint: 'Kept as a secret.' },
  { key: 'NI_MAIL_AUTHSERV', group: 'Card machines (Network International)', label: 'Emailed reports: receiving server that vouches for senders', secret: false,
    hint: 'The id on the receiving filter’s Authentication-Results header. A report is read only when that server passed DMARC (or SPF) for the sender’s domain.' },
  { key: 'NI_MERCHANTS', group: 'Card machines (Network International)', label: 'Emailed reports: merchant numbers and fleets', secret: false,
    hint: 'merchant:fleet pairs, comma-separated. A report under any other merchant number is stored and never used for an amount.' },
  { key: 'NETWORK_CARDS_CRON', group: 'Collector', label: 'Card payments schedule (cron)', secret: false,
    hint: 'Hourly at 33 past by default, so a day\u2019s card payments are in before the 05:00 cash text.' },
  /* FLIGHTS — the OpenSky Network (src/sources/flights.js). A free account's
     API client (opensky-network.org → Account → API client): a client id and
     a client secret, exchanged for a 30-minute token. 4,000 credits a day;
     one day's arrivals at one airport costs 30, a live poll of the Dubai box 1
     (from a separate allowance). Without both, every run records "no OpenSky
     client configured" and the Airport page says so — never a zero. */
  { key: 'OPENSKY_CLIENT_ID', group: 'Flights (OpenSky)', label: 'API client id', secret: false,
    hint: 'From opensky-network.org, Account \u2192 API client. Not a password on its own; it travels with the secret below.' },
  { key: 'OPENSKY_CLIENT_SECRET', group: 'Flights (OpenSky)', label: 'API client secret', secret: true,
    hint: 'Exchanged for a 30-minute token at OpenSky\u2019s sign-in host. Read-only use: arrivals at DXB and DWC, and live positions over Dubai.' },
  { key: 'OPENSKY_API_URL', group: 'Flights (OpenSky)', label: 'API host', secret: false,
    hint: 'OpenSky\u2019s REST API. Set in DigitalOcean, not here: the token is sent to it.' },
  { key: 'OPENSKY_TOKEN_URL', group: 'Flights (OpenSky)', label: 'Token endpoint', secret: false,
    hint: 'OpenSky\u2019s OAuth2 token endpoint. Set in DigitalOcean, not here: the client secret is sent to it.' },
  { key: 'OPENSKY_BACKFILL_DAYS', group: 'Flights (OpenSky)', label: 'Days of arrivals to fill', secret: false,
    hint: 'UTC days back the arrivals collector fills where a day is missing. 30 days costs about 1,800 of the 4,000 daily credits, once.' },
  { key: 'OPENSKY_CREDIT_FLOOR', group: 'Flights (OpenSky)', label: 'Credits to leave unspent', secret: false,
    hint: 'The arrivals collector stops for the day once OpenSky reports fewer credits left than this.' },
  /* BytePlus SearchInfinity — the web search behind "Coming up in Dubai" on
     #causes. A Bearer key from console.byteplus.com → SearchInfinity → API key
     (the key, not its numeric key id). Without it the tier tries ModelArk's
     built-in Responses tool, which production's account refuses (403). */
  { key: 'SEARCHINFINITY_API_KEY', group: 'Events (SearchInfinity)', label: 'API key', secret: true,
    hint: 'From the BytePlus console, SearchInfinity \u2192 API key. Used once a day for a handful of searches about events in Dubai.' },
  { key: 'SEARCHINFINITY_URL', group: 'Events (SearchInfinity)', label: 'Search endpoint', secret: false,
    hint: 'SearchInfinity\u2019s web search endpoint. Set in DigitalOcean, not here: the API key is sent to it.' },
  { key: 'TESLA_REGION', group: 'Tesla', label: 'Fleet API region', secret: false,
    hint: 'eu for the Middle East, na for the Americas and Asia-Pacific, cn for China' },
  { key: 'TESLA_CRON', group: 'Collector', label: 'Tesla readings schedule (cron, Dubai time)', secret: false,
    hint: 'Each car’s last reading. Free, and never wakes a car. Default 13 and 43 past every hour.' },
  { key: 'TESLA_ALERTS_CRON', group: 'Collector', label: 'Tesla alerts schedule (cron, Dubai time)', secret: false,
    hint: 'Default 29 past, every three hours.' },
  { key: 'TESLA_NIGHT_CRON', group: 'Collector', label: 'Tesla nightly schedule (cron, Dubai time)', secret: false,
    hint: 'Service visits, warranties, Supercharger sessions and learned range. Default 03:19.' },

  { key: 'BACKFILL_MONTHS', group: 'Collector', label: 'Months of history', secret: false,
    hint: 'How many months \u201cRe-collect full history\u201d asks for.' },
  /* Data retention — the nightly pass at 19:53 UTC (src/data_retention.js).
     Its record is on the Settings page under "Data retention". */
  { key: 'RETENTION_MODE', group: 'Data retention', label: 'Retention mode', secret: false,
    hint: 'dry_run (the default) counts what the nightly pass would remove and removes nothing; on removes it; off skips the pass.' },
  { key: 'RETENTION_TELEMETRY_DAYS', group: 'Data retention', label: 'Thin positions older than (days)', secret: false,
    hint: 'Past this age a car keeps one fix per 15 minutes plus every change of ignition, seat, status or moving, and each day\u2019s last fix. Never inside the weekly backfill\u2019s window plus a week, whatever this says. 0 = never thin.' },
  { key: 'RETENTION_ALERT_DAYS', group: 'Data retention', label: 'Remove safety alerts older than (days)', secret: false,
    hint: '0 (the default) keeps every alert for ever. FMS keeps alerts about 100 days, so ours are the only long-term record; a number below 365 is raised to 365.' },
  { key: 'RETENTION_BATCH', group: 'Data retention', label: 'Rows removed per statement', secret: false,
    hint: 'Each removal is its own short transaction of at most this many rows (100 to 50,000).' },
  { key: 'INCREMENTAL_DAYS', group: 'Collector', label: 'Incremental window (days)', secret: false },
  { key: 'CABMAN_CRON', group: 'Collector', label: 'CABMAN schedule (cron)', secret: false },
  { key: 'FARES_CRON', group: 'Collector', label: 'Uber fares schedule (cron, UTC)', secret: false },
  { key: 'UBER_ROSTER_CRON', group: 'Collector', secret: false,
    label: 'Uber whole-roster timeline sweep (cron)',
    help: 'The deep repair pass: every driver on the roster, thirty days back. The three-hourly '
      + 'timeline tick already asks about the whole roster over two days; this one refills '
      + 'history as Uber\u2019s 31-day window slides, and a day that falls out of it cannot be '
      + 'recovered. Weekly is enough; it is a two-minute job.' },
  { key: 'UBER_TIMELINE_CRON', group: 'Collector', label: 'Uber driver-timeline schedule (cron)', secret: false,
    hint: 'One request per working driver per run — three-hourly by default' },

  /* Not a credential — a fact about the fleet that changes what a number
     MEANS. A car parked for fifty minutes at a place with a charger is not
     necessarily waiting for work; it may be plugged in, which for a fleet
     that is 44% electric is a large share of its measured downtime. Without
     this list the optimiser reads charging as waste and recommends moving
     the cars away from the only place they can refuel. */
  /* SMS. A setting rather than only an environment variable so the operator
     can rotate the token on the Settings page without a deploy. */
  { key: 'SMSALA_API_TOKEN', group: 'SMSala (SMS)', label: 'API token', secret: true,
    hint: 'From the SMSala portal. The account’s IP allowlist must admit this server: the app has no fixed '
      + 'outbound address, so the operator added 0.0.0.0 (2026-09-28).' },
  { key: 'SMSALA_SENDER', group: 'SMSala (SMS)', label: 'Sender name', secret: false,
    hint: 'The name drivers see. ECOSINE by default; VOLT and AD-VOLT are the other senders the account can use.' },
  { key: 'SMSALA_BASE', group: 'SMSala (SMS)', label: 'API base url', secret: false },

  /* Push alerts to a phone when a source stops or comes back (api/alerts.js).
     The topic is a secret on the public server: whoever knows the name can
     read every message and post to it, so it is stored like a credential. */
  { key: 'NTFY_TOPIC', group: 'ntfy (phone alerts)', label: 'Topic', secret: true,
    hint: 'Subscribe to this topic in the ntfy app. Long and unguessable — on ntfy.sh the name is the '
      + 'only lock. Empty turns the alerts off.' },
  { key: 'NTFY_URL', group: 'ntfy (phone alerts)', label: 'Server', secret: false,
    hint: 'https://ntfy.sh unless you run your own ntfy server.' },
  { key: 'NTFY_TOKEN', group: 'ntfy (phone alerts)', label: 'Access token (optional)', secret: true,
    hint: 'Only for a protected topic or a private server.' },

  /* The daily report email. Recipients are managed on the Access page by the
     Owner and Access admins; REPORT_RECIPIENTS only seeds that list the first
     time it is found empty. */
  { key: 'RESEND_API_KEY', group: 'Daily report', label: 'Resend API key', secret: true,
    hint: 'Sends every e-mail of the app: the 07:00 report, the cash list, the to-do list. The sending domain (REPORT_FROM) must be verified on Resend' },
  { key: 'REPORT_FROM', group: 'Daily report', label: 'Sender', secret: false,
    hint: 'Name and address on a domain verified on Resend, e.g. Ecosine Fleet <reports@ecosine.ae>' },
  { key: 'REPORT_RECIPIENTS', group: 'Daily report', label: 'First recipients', secret: false,
    hint: 'Comma-separated; used once, to start the list. Add and remove people on the Access page' },
  /* The 08:00 cash email (src/cash_sms_email.js): drivers' names, mobiles
     and amounts, so the addresses are the cash desk's and nobody else's. */
  { key: 'CASH_REPORT_RECIPIENTS', group: 'Daily report', label: 'Cash email recipients', secret: false,
    hint: 'Comma-separated; used once, to start the list. Add and remove people on Access, Settings. At 08:00 they get every driver texted that morning to deposit the day before’s cash: name, mobile, amount and platform' },
  /* The 08:00 low-trips email (src/low_trips_email.js). The minimum itself
     is a company setting on the Access page (low_trips_min). */
  { key: 'LOW_TRIPS_RECIPIENTS', group: 'Daily report', label: 'Low-trips email recipients', secret: false,
    hint: 'Comma-separated; used once, to start the list. Add and remove people on Access, Settings. At 08:00 they get every active driver who completed fewer than the minimum trips the day before' },
  /* The monthly report email (src/monthly_report.js). */
  { key: 'MONTHLY_REPORT_RECIPIENTS', group: 'Daily report', label: 'Monthly report recipients', secret: false,
    hint: 'Comma-separated; used once, to start the list. Add and remove people on Access, Settings. On the 1st of each month (by the 3rd at the latest) they get last month against the month before and the same month last year' },
  /* The 07:30 to-do e-mail (src/todo_email.js) has no key here: who gets it, and
     which jobs, is a list on the To do page, and an empty list sends nothing. */
  { key: 'REPORT_MODEL_API_KEY', group: 'Daily report', label: 'Commentary model key (ModelArk)', secret: true,
    hint: 'GLM 5.2 writes two or three sentences from the figures; without a key the email is sent without them' },
  { key: 'REPORT_MODEL', group: 'Daily report', label: 'Commentary model', secret: false },
  { key: 'REPORT_MODEL_BASE_URL', group: 'Daily report', label: 'Commentary model base url', secret: false },

  { key: 'AGENT_API_KEY', group: 'Assistant', label: 'Chat assistant model key (ModelArk)', secret: true,
    hint: 'Optional — without it the assistant uses the daily report\'s ModelArk key' },
  { key: 'AGENT_MODEL', group: 'Assistant', label: 'Chat assistant model', secret: false },
  { key: 'AGENT_FALLBACK_MODEL', group: 'Assistant', label: 'Chat assistant fallback model', secret: false,
    hint: 'Used when the main model does not answer' },
  { key: 'AGENT_BASE_URL', group: 'Assistant', label: 'Chat assistant model base url', secret: false },

  { key: 'UBER_CASH_STOP_AED', group: 'Fleet', label: 'Block Uber cash trips above (AED held)', secret: false,
    hint: 'A driver who holds more cash than this is put on the to-do list of Operations, who block Uber cash trips for them in Uber. Whole dirhams.' },
  { key: 'CHARGING_SITES', group: 'Fleet', label: 'Areas with a charging station', secret: false,
    hint: "Comma-separated area names as they appear in trip addresses. Use | to list the ways one site is written: Al Garhoud|Dubai Int'l Airport" },
];
const DEF_BY_KEY = Object.fromEntries(SETTING_DEFS.map((d) => [d.key, d]));

/* WHERE A REQUEST GOES IS NOT A PAGE SETTING (system audit 2026-11-12, CRIT 1).
   ─────────────────────────────────────────────────────────────────────────
   UBER_TOKEN_URL, AGENT_BASE_URL and eight more were ordinary settings: PUT
   /api/settings stored any value, get() preferred the stored value to the
   environment, and the code then sent the credential to whatever it said —
   auth/uber.js POSTs the fleet's client id and secret to UBER_TOKEN_URL,
   agent_model.js sends the model key as a bearer to AGENT_BASE_URL, the SMS,
   hotel, charging, Tesla and ntfy clients likewise. With sign-in optional and
   ADMIN_TOKEN unset (admin_gate.js passes everyone), anyone who could reach
   the site could point the Uber token request at their own host and wait for
   the next refresh. Measured on production the same day: none of the ten was
   stored in the database (all default, or HOTEL_BASE from the environment),
   so nobody had ever needed to change one from the page.

   So a destination lives only in the environment, which a web page cannot
   rewrite: get() never reads a stored value for one, setSetting() refuses one,
   both save routes refuse one with this sentence before writing anything, and
   the Settings page shows it read-only with the same reason. The set is a RULE
   (a key named _URL/_HOST/_BASE/_ENDPOINT, or one whose default is an http(s)
   address), not a list, so a destination added later is covered the day it
   arrives; test/settings_env_only.test.mjs pins the ten it covers today. */
const DESTINATION_KEY = /(_URL|_HOST|_BASE|_ENDPOINT)$/;
/* WHICH ONES MAY STAY EMPTY, and why.
   ─────────────────────────────────────────────────────────────────────────
   The Settings page counted "8 keys not set" (UI audit, 2026-12-24) and every
   one of the eight is empty on purpose: a value the code works out for itself,
   an address whose documented default is used, a field the program fills in. A
   tile that counts them sends somebody looking for credentials nobody issued.
   So a key that may be empty says so here, in the sentence the page shows, and
   the page counts as missing only what is NOT in this list. A new key is
   required until somebody writes down why it is not. */
export const MAY_BE_EMPTY = {
  UBER_CLIENT_ID_EGARI: 'the shared Uber application is used when Egari has none of its own',
  UBER_CLIENT_SECRET_EGARI: 'the shared Uber application is used when Egari has none of its own',
  YANGO_CLIENT_ID: 'it is worked out from the park id',
  YANGO_COOKIE: 'only the weekly driver summary needs it, and Yango refuses this server\u2019s address, so a new cookie does not help today',
  BOLT_REFRESH_TOKEN: 'each fleet has a token of its own; this older shared one is only the fallback',
  HOTEL_DOMAIN: 'the default domain is used',
  HOTEL_EGARI_DOMAIN: 'hotel.egari.ae is used',
  HOTEL_EGARI_BASE: 'the Ecosine address is used',
  TESLA_REFRESH_TOKEN: 'only a personal Tesla account needs it',
  TESLA_PENDING_CODE: 'the program fills it in during a sign-in',
  TESLA_OAUTH_STATE: 'the program fills it in during a sign-in',
  TESLA_TOKEN_HOST: 'Tesla’s documented address is used',
  GOOGLE_SERVICE_ACCOUNT_JSON: 'the card sheet is read through its link',
  NTFY_TOKEN: 'only a private topic needs one',
  AGENT_API_KEY: 'the daily report’s key is used',
};

/* WHICH ONES RENEW THEMSELVES, and how.
   ─────────────────────────────────────────────────────────────────────────
   Tesla's access token lasts eight hours and a GitHub job saves a new one
   every four, so it is always "about to expire": Settings put it first among
   the credentials somebody has to renew, every day, over the ones somebody
   does (the review of 2026-12-25). Only a lapse of one of these is work: it
   means the job has stopped. */
export const RENEWS_ITSELF = {
  TESLA_ACCESS_TOKEN: 'a GitHub job saves a new one every 4 hours',
  TESLA_COMMAND_TOKEN: 'a GitHub job saves a new one every 4 hours',
};

export const ENV_ONLY_KEYS = new Set(SETTING_DEFS
  .filter((d) => DESTINATION_KEY.test(d.key) || /^https?:\/\//i.test(String(SETTING_DEFAULTS[d.key] ?? '')))
  .map((d) => d.key));
export const envOnlyReason = (key) => (ENV_ONLY_KEYS.has(key)
  ? `${key} says where this dashboard sends a request, and a credential or a driver's details go with it, `
    + 'so it is set in DigitalOcean as an environment variable on the app, not from this page.'
  : null);

let cache = {}; let loadedAt = 0;
/* WHICH saved value each key holds in this process, beside the value itself.
   ─────────────────────────────────────────────────────────────────────────
   The collector loads its settings at the start of a run and uses that copy
   until the next load. On 2026-09-23 the operator saved UBER_WEB_COOKIE_EGARI
   22 seconds after a run began. The run asked Uber with the cookie it had
   loaded, the old one, and recorded that refusal a minute after the save. The
   banner showed the new, working cookie as stopped.

   A credential observation therefore has to say which value it was made
   with, and only this process knows that. The version is the stored row's
   updated_at in whole microseconds, as text, because a JS Date keeps only
   milliseconds and would never equal the column again. */
let versions = {};
const TTL_MS = 30000;   // collector picks up Settings changes within 30s — no redeploy needed

/** The SQL for a stored setting's version, over a row of app_setting. One
    expression, so the value a process loads and the value a query compares
    against are computed the same way. */
export const SETTING_VERSION_SQL = '(extract(epoch FROM updated_at) * 1000000)::bigint';

/* `db` is the pool in production. It is a parameter so a test can load
   settings from PGlite; see test/credential_save_check.test.mjs. */
export async function loadSettings(force = false, db = pool) {
  if (!force && Date.now() - loadedAt < TTL_MS) return cache;
  try {
    const { rows } = await db.query(
      `SELECT key, value, is_secret, (${SETTING_VERSION_SQL})::text AS version FROM app_setting`);
    const next = {}; const ver = {};
    for (const r of rows) {
      next[r.key] = r.is_secret ? dec(r.value) : r.value;
      ver[r.key] = r.version == null ? null : String(r.version);
    }
    cache = next; versions = ver; loadedAt = Date.now();
  } catch (e) { log.warn('settings', 'load failed, using env only', { err: String(e).slice(0, 120) }); }
  return cache;
}

/* ONE SNAPSHOT PER UNIT OF WORK.
   ─────────────────────────────────────────────────────────────────────────
   The cache above is shared by everything in the process, and the collector
   refreshes it from several places at once: liveStatusTick every 120s,
   cabmanTick every five minutes, the hourly visibility record. A source does
   not re-read its credentials on every request. uber.collect takes its org
   objects from config.uber.orgs once, and each carries `webCookie` as a plain
   value for the whole pass. So one half-hourly run could send the cookie it
   started with while the cache had already moved on to the one the operator
   had just saved. noteCredential, reading the version from the shared cache,
   then filed the old cookie's refusal under the new cookie's version. That
   is the incident of 2026-09-23 (src/auth_state.js), and a version read at
   note time only closed it when no tick happened to refresh the cache in the
   88 seconds between the run's start and the refusal.

   So a unit of work (each source inside a run, each tick) runs against its own
   copy of the values AND their versions, taken together. Everything it reads
   through get() and every version noteCredential stamps then come from the
   same moment, whatever the other ticks do to the shared cache meanwhile.
   Found by an independent review of the first version of this fix.

   What it costs: a value saved while a source is running is used from that
   source's next pass instead of mid-pass. Between sources the snapshot is
   retaken (with the usual 30-second TTL), so a save made during a run now
   reaches the sources after it in the SAME run, which it did not before.
   Nested calls share the outer snapshot, because two snapshots inside one
   unit of work would be the inconsistency this exists to remove. */
const pinned = new AsyncLocalStorage();
export async function withPinnedSettings(fn, { force = false, db = pool } = {}) {
  if (pinned.getStore()) return fn();
  await loadSettings(force, db);
  return pinned.run({ cache: { ...cache }, versions: { ...versions } }, fn);
}
const current = () => pinned.getStore() || { cache, versions };

// Synchronous read of the last loaded snapshot, falling back to env.
export const get = (key, dflt) => ((ENV_ONLY_KEYS.has(key) ? undefined : current().cache[key]) ?? process.env[key] ?? dflt);

/** The version of the value get(key) returns here: the stored row's
    updated_at in whole microseconds, or null when the value is not from the
    Settings page (environment, default, or unset). Taken from the same
    snapshot as get(), so the two always describe the same value. */
export const settingVersion = (key) => {
  const c = current();
  return c.cache[key] != null ? c.versions[key] ?? null : null;
};
export const getInt = (key, dflt) => { const v = parseInt(get(key, ''), 10); return Number.isFinite(v) ? v : dflt; };

/* A write made INSIDE a pinned unit of work, such as a source persisting a
   credential it was handed, is visible to the rest of that unit. The pin
   exists to keep values consistent, not to hide the unit's own writes. */
const repin = (key) => {
  const s = pinned.getStore();
  if (!s) return;
  if (cache[key] != null) { s.cache[key] = cache[key]; s.versions[key] = versions[key] ?? null; }
  else { delete s.cache[key]; delete s.versions[key]; }
};

export async function setSetting(key, value, db = pool) {
  if (ENV_ONLY_KEYS.has(key)) { const e = new Error(envOnlyReason(key)); e.code = 'env_only'; throw e; }
  const def = DEF_BY_KEY[key];
  if (!def) throw new Error(`unknown setting: ${key}`);
  const stored = def.secret ? enc(value) : String(value);
  await db.query(
    `INSERT INTO app_setting (key, value, is_secret, updated_at) VALUES ($1,$2,$3, now())
     ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value, is_secret=EXCLUDED.is_secret, updated_at=now()`,
    [key, stored, !!def.secret]);
  await loadSettings(true, db);
  repin(key);
}

export async function deleteSetting(key, db = pool) {
  await db.query('DELETE FROM app_setting WHERE key=$1', [key]);
  await loadSettings(true, db);
  repin(key);
}

/* What THIS process can see, recorded for the other one to read.
   ─────────────────────────────────────────────────────────────────────────
   The API and the collector are separate components with separate
   environments. On this deployment UBER_WEB_COOKIE and YANGO_COOKIE are set on
   the collector worker and nowhere else, which is right — only the collector
   calls those providers, and a web-facing service has no business holding a
   session cookie it never uses.

   The Settings page is served by the API, and it reported both as unset. An
   operator reading that would conclude the Uber session had expired and go
   capture a new one, while the collector had a working one all along. The page
   was describing the API's environment and calling it the fleet's credentials.

   Names and presence only. Never a value, not even a masked one: this row is
   read by a web service, and a secret that reaches it has been copied somewhere
   it was deliberately kept out of. */
export async function recordCredentialVisibility(component, db = pool) {
  await loadSettings(true);
  const rows = SETTING_DEFS.map((d) => {
    const fromDb = cache[d.key] != null;
    const fromEnv = !!process.env[d.key];
    // A code default counts as configured here too, for the same reason it
    // does on the page: get() will resolve it and the collector will use it.
    const hasDefault = SETTING_DEFAULTS[d.key] != null;
    return {
      component, key: d.key,
      configured: fromDb || fromEnv || hasDefault,
      source: fromDb ? 'settings' : fromEnv ? 'environment' : hasDefault ? 'default' : 'unset',
    };
  });
  for (const r of rows) {
    await db.query(
      `INSERT INTO credential_visibility (component, key, configured, source, observed_at)
       VALUES ($1,$2,$3,$4, now())
       ON CONFLICT (component, key) DO UPDATE
         SET configured = EXCLUDED.configured, source = EXCLUDED.source, observed_at = now()`,
      [r.component, r.key, r.configured, r.source]);
  }
  log.info('settings', `recorded credential visibility for ${component}`,
    { configured: rows.filter((r) => r.configured).length, of: rows.length });
  return rows;
}

// Safe view for the Settings UI: secrets are masked, never returned in clear.
export async function describeSettings() {
  await loadSettings(true);
  const { rows } = await pool.query('SELECT key, updated_at FROM app_setting');
  const updated = Object.fromEntries(rows.map((r) => [r.key, r.updated_at]));
  /* What the OTHER components can see, so this page describes the fleet's
     credentials rather than this process's environment. */
  let elsewhere = {};
  try {
    const { rows: vis } = await pool.query(
      `SELECT component, key, configured, source, observed_at FROM credential_visibility`);
    for (const v of vis) (elsewhere[v.key] ||= []).push(v);
  } catch { elsewhere = {}; }
  return SETTING_DEFS.map((d) => {
    const envOnly = ENV_ONLY_KEYS.has(d.key);
    /* A stored value for a destination is ignored by get(), so it is not the
       source and not the value — saying so would describe a request nobody makes. */
    const fromDb = !envOnly && cache[d.key] != null && updated[d.key] != null;
    /* A code default is a THIRD source, and it was being reported as no source
       at all. get() resolves settings > environment > default, so a key with a
       default is configured whether or not anyone has typed it in; saying
       "unset" about a username FMS is authenticating with right now sends an
       operator to fix something that works. */
    const dflt = SETTING_DEFAULTS[d.key];
    const val = (envOnly ? undefined : cache[d.key]) ?? process.env[d.key] ?? dflt ?? '';
    /* Held by SOME component, not necessarily this one.
       ─────────────────────────────────────────────────────────────────────
       seen_by below was added because a key scoped to the collector is not a
       missing key — and then `configured` was left meaning "this process can
       see it", so the row said configured:false directly above a seen_by
       naming the collector that holds it. Half the fix.

       UBER_WEB_COOKIE is the live case: it is deliberately only on the
       collector, which is the component that calls Uber, and the Settings page
       reported it unset while the collector was pulling both fleets' trips
       with it every thirty minutes. That is the same wrong errand the comment
       above describes, arriving by a different route — and it cost real time
       during the Egari session investigation, where the page's "not set" was
       read as evidence the Ecosine session had lapsed. */
    const held = (elsewhere[d.key] || []).some((v) => v.configured);
    return {
      key: d.key, group: d.group, label: d.label, hint: d.hint || null, secret: !!d.secret,
      env_only: envOnly, env_only_reason: envOnlyReason(d.key),
      optional: MAY_BE_EMPTY[d.key] || null,
      renews: RENEWS_ITSELF[d.key] || null,
      source: fromDb ? 'settings' : process.env[d.key] ? 'environment'
        : dflt != null ? 'default' : held ? 'elsewhere' : 'unset',
      /* What the code would fall back to, so a reader can tell an operator's
         value from the one that shipped with the deploy. Never for a secret:
         no secret has a default, and if one ever did, publishing it here would
         be the leak this whole file exists to avoid. */
      default_value: !d.secret && dflt != null ? dflt : null,
      configured: !!val || held,
      value: d.secret ? (val ? `••••••••${String(val).slice(-4)}` : '') : val,
      updated_at: updated[d.key] || null,
      /* A credential that expires on a schedule nobody is watching fails
         silently: the source writes zero rows and the page shows a healthy
         "settings" tag, because "configured" only ever meant "a string is
         present". A JWT states its own expiry, so the page can say "4 days
         left" instead of waiting for the supervisor to notice a flat chart. */
      expiry: val ? jwtExpiry(val) : null,
      /* Where else this credential is held. A key unset here but present on the
         collector is not missing — it is scoped to the process that uses it,
         which is the safer arrangement and was being reported as a fault. */
      seen_by: (elsewhere[d.key] || [])
        .filter((v) => v.configured)
        .map((v) => ({ component: v.component, source: v.source, observed_at: v.observed_at })),
    };
  });
}
