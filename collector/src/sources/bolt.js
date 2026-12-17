// Bolt collector.
//  FI API (client_credentials)  : the Egari roster (getDrivers) AND Egari's trips (getFleetOrders,
//                                 src/sources/bolt_orders.js) — a second trip source on the one Bolt
//                                 credential that never expires, so trips keep coming when the
//                                 portal token is dead. "Egari only" is not a design choice, it is a
//                                 measured refusal: this OAuth client is not entitled to Ecosine's
//                                 company_id 142868 (code 503 COMPANIES_NOT_ALLOWED on both routes).
//                                 See the fiRefusal comment below for the probe that shows it.
//  Fleet Owner Portal (refresh) : trips + earnings for BOTH fleets — GUARDED on BOLT_REFRESH_TOKEN.
//                                 Refresh tokens last ~7 days; when expired the portal path is skipped
//                                 and the supervisor must re-capture one. Payouts and the balance
//                                 ledger exist only here.
import { config, normPlate, reconcilePlate } from '../config.js';
import { http } from '../http.js';
import { upsertMany, logRun, pool } from '../db.js';
import { unixS, iso, dubaiIso, jwtPayload, jwtExpiry } from '../util.js';
import { log } from '../log.js';
import { stateRow } from '../roster.js';
import { get, setSetting } from '../settings.js';
import { noteCredential, saysAuth } from '../auth_state.js';
import { ledgerDay, ledgerRow, nextPayoutOn, LEDGER_DAYS } from './bolt_balance.js';
import { pullFiOrders, supersedeFiRows, protectFiFills, FI_KIND, PORTAL_KIND } from './bolt_orders.js';

const SRC = 'bolt';

// Exported so the provider probe can describe the FI gateway's shape without
// duplicating the OAuth dance.
export async function fiToken() {
  const body = new URLSearchParams({
    client_id: config.bolt.clientId, client_secret: config.bolt.clientSecret,
    grant_type: 'client_credentials', scope: 'fleet-integration:api',
  }).toString();
  const { data } = await http(config.bolt.oidc, { method: 'POST', body, headers: { 'content-type': 'application/x-www-form-urlencoded' } });
  if (!data.access_token) throw new Error('bolt fi token failed');
  return data.access_token;
}

// FI roster → driver_performance (roster snapshot) + vehicle dim. company_id is per-fleet.
/* The FI gateway refuses a range longer than 31 days — "code=498806
   INVALID_DATE_RANGE, maximum allowed date range is 31 days" — and a backfill
   asks for a year. So every backfill run has failed at this call since backfill
   existed, with the roster for one fleet never collected and the run recorded
   as an error whose message named a date range nobody read as a limit.

   Clamped to the last 31 days of whatever was asked for, which is the right
   window regardless: getDrivers returns the roster as it stands, and a roster
   is a snapshot. Asking about a year of it does not return a year of history,
   it returns the same list — when it returns anything at all. */
const FI_MAX_DAYS = 31;
export function rosterWindow(from, to) {
  const end = new Date(to);
  const start = new Date(from);
  const earliest = new Date(end);
  earliest.setUTCDate(earliest.getUTCDate() - (FI_MAX_DAYS - 1));
  return [start > earliest ? start : earliest, end];
}

/* ── the FI gateway refuses a COMPANY, not a credential ───────────────────
   `code: 503, message: NOT_AUTHORIZED, error_hint: COMPANIES_NOT_ALLOWED` is a
   strange-looking triple, and the strangeness is the answer. The 503 is not an
   HTTP status: the HTTP status is 200 and 503 is the number Bolt puts in its
   own JSON `code` field. So it is not an outage, and there is nothing to wait
   out or retry.

   Which credential and which company was measured rather than guessed.
   Production /api/probe/results, one pass at 2026-09-02T10:52:23Z, with ONE
   set of client credentials minted by one call to fiToken():

     egari:getDrivers    company_id 142897 → http 200, code 0, 50 driver rows
     ecosine:getDrivers  company_id 142868 → http 200, code 503,
                                             NOT_AUTHORIZED,
                                             COMPANIES_NOT_ALLOWED

   Two calls 200ms apart carrying the same bearer token. The token therefore
   authenticates, the gateway is up, and the only thing that differs between
   the answer and the refusal is the company id — so the client credentials are
   being asked for a company they are not entitled to. The id is not a typo
   either: the portal half of this same collector authenticates company_id
   142868 for user 173999 on every run, and "portal ecosine" is not among the
   failures /api/status lists.

   None of that reached the operator. The run said

     "FI roster ecosine: code=503 NOT_AUTHORIZED hint=COMPANIES_NOT_ALLOWED"

   which names neither the credential that was refused nor the company it was
   refused for, so it reads like Bolt having a bad minute — and the obvious
   remedy it suggests, re-pasting BOLT_CLIENT_SECRET, cannot change the
   answer. */
const FI_CREDENTIAL = 'BOLT_CLIENT_ID';
const FI_SURFACE = 'fleet-integration getDrivers';
const NOT_ENTITLED = /COMPANIES?_NOT_ALLOWED/i;

/* One refusal, read. `allowed` is the companies that ANSWERED in the same
   pass on the same token — the evidence that separates "this credential is
   broken" from "this credential does not cover this company", which is the
   distinction the whole message turns on.

   Exported so the reading can be checked against Bolt's real payloads without
   standing up the gateway. */
export function fiRefusal(company, data, allowed = []) {
  const why = [data?.message, data?.error_hint && `hint=${data.error_hint}`]
    .filter(Boolean).join(' ') || 'no message';
  if (!NOT_ENTITLED.test(`${data?.error_hint ?? ''} ${data?.message ?? ''}`)) {
    /* Anything else — the 498806 INVALID_DATE_RANGE this file already carries a
       fix for, a validation error, a genuine outage — is not an authorization
       verdict, so it names no credential and writes no credential row. A panel
       that goes red for a bad date range is a panel nobody believes. The
       company id is still named, because a refusal that does not say what was
       asked for cannot be reproduced. */
    return { fail: `FI roster ${company.fleet} (company_id ${company.companyId}): code=${data?.code} ${why}`,
      credential: null };
  }
  const others = allowed.filter((c) => c.companyId !== company.companyId);
  // Kept short on purpose: credential_state.detail is truncated at 240 chars by
  // noteCredential, and a remedy past the cut is a remedy nobody reads.
  const proof = others.length
    ? ` The same token read ${others.map((c) => `${c.companyId} (${c.fleet})`).join(', ')}, so the secret is fine.`
    : '';
  return {
    credential: FI_CREDENTIAL,
    /* 'unentitled', not 'invalid'.
       ─────────────────────────────────────────────────────────────────────
       This function's own message has said "the secret is fine" since it was
       written, and it recorded the state that makes the banner say the
       opposite: "credentials stopped working — the surfaces behind them are
       collecting nothing until they are replaced". Replacing BOLT_CLIENT_ID
       would produce a new secret with exactly the same entitlement, and the
       proof is in `others` two lines above — the SAME token reads the other
       company. api/auth_routes.js scores 'unentitled' at the same severity,
       because nothing is being collected either way; what changes is that the
       banner asks for the errand that can actually work. */
    state: 'unentitled',
    fail: `FI roster ${company.fleet}: ${FI_CREDENTIAL} is not entitled to company_id ${company.companyId}`
      + ` — code=${data?.code} ${why}`,
    detail: `${FI_CREDENTIAL} is not entitled to company_id ${company.companyId} (${company.fleet}): ${why}.`
      + `${proof} Add ${company.companyId} to this fleet-integration app in the Bolt portal.`,
  };
}

async function pullFiRoster(from, to, fails, rowsByFleet = new Map()) {
  const token = await fiToken();
  let total = 0;
  const [rFrom, rTo] = rosterWindow(from, to);
  /* Gathered, then reported — so a refusal can be described using what the
     OTHER company did in the same pass. Reporting inside the loop could only
     ever say that about companies earlier in config order, and the config
     order is not something a message should depend on. */
  const allowed = [];
  const refused = [];
  for (const c of config.bolt.companies) {
    const body = JSON.stringify({ company_id: c.companyId, offset: 0, limit: 200, start_ts: Number(unixS(rFrom)), end_ts: Number(unixS(rTo)) });
    const { data } = await http(`${config.bolt.fiGateway}/getDrivers`,
      { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body });
    /* This logged a bare code — 498806 for one fleet, 503 for the other — and
       called both "not authorized", which is our guess rather than the
       gateway's. Two different codes are two different problems, and the
       message beside them is what says which. */
    if (data?.code !== 0) {
      refused.push({ c, data });
      continue;
    }
    allowed.push(c);
    const rows = (data.data?.drivers || []).map((d) => ({
      platform: SRC, fleet_id: c.fleet, driver_ext_id: d.driver_uuid,
      driver_name: `${d.first_name || ''} ${d.last_name || ''}`.trim(),
      /* The window actually asked for, not the run's. Stamping a backfill's
         whole year on a roster snapshot made one row per driver spanning 365
         days, which sql/schema_v23.sql then expands to a row per day. */
      plate: normPlate(d.active_vehicle?.reg_number), period_start: iso(rFrom), period_end: iso(rTo),
      rating: d.driver_rating, raw: d,
    })).filter((r) => r.driver_ext_id);
    if (rows.length) {
      const n = await upsertMany('driver_performance', rows, ['platform', 'driver_ext_id', 'period_start', 'period_end']);
      total += n;
      rowsByFleet.set(c.fleet, (rowsByFleet.get(c.fleet) || 0) + n);
    }

    /* Bolt is the only channel that reports WHY a driver is stopped, and it
       reports the vehicle they still hold while stopped. A suspended driver
       with a car attached is an asset earning nothing, which no page could see
       while this sat inside a raw payload. */
    const roster = (data.data?.drivers || []).map((d) => stateRow({
      platform: SRC, driverExtId: d.driver_uuid, fleetId: c.fleet,
      name: `${d.first_name || ''} ${d.last_name || ''}`.trim(),
      rawState: d.state, reason: d.suspension_reason,
      plate: d.active_vehicle?.reg_number ? normPlate(d.active_vehicle.reg_number) : null,
      vehicleExtId: d.active_vehicle?.uuid || (d.active_vehicle?.id != null ? String(d.active_vehicle.id) : null),
      score: d.driver_score,
      raw: { state: d.state, categories: d.active_categories, inactive: d.inactive_categories,
        has_cash_payment: d.has_cash_payment, eligible_for_scheduled_ride: d.eligible_for_scheduled_ride },
    })).filter((r) => r.driver_ext_id && r.driver_ext_id !== 'undefined');
    if (roster.length) await upsertMany('driver_platform_state', roster, ['platform', 'driver_ext_id']);
  }

  for (const { c, data } of refused) {
    const r = fiRefusal(c, data, allowed);
    log.warn(SRC, `FI getDrivers rejected for ${c.fleet} — ${data?.message || 'no message'}`
      + `${data?.error_hint ? ` hint=${data.error_hint}` : ''}`,
      { code: data?.code, company_id: c.companyId,
        credential: r.credential || 'none — this is not an authorization verdict',
        // The comparison that makes the refusal readable: the companies this
        // same bearer token DID read, in this same pass.
        companies_this_credential_did_read: allowed.map((a) => a.companyId) });
    fails.push({ fleet: c.fleet, text: r.fail });
    if (r.credential) {
      await noteCredential(pool, { provider: SRC, fleet: c.fleet, credential: r.credential,
        state: r.state, surface: FI_SURFACE, detail: r.detail });
    }
  }
  /* And the fleets that DID answer, recorded green. auth_state.js's own note:
     "a banner that can only ever go red never goes green again" — and without
     this the panel could never say that the FI client works for Egari, which
     is half of what makes the Ecosine refusal legible. */
  for (const c of allowed) {
    await noteCredential(pool, { provider: SRC, fleet: c.fleet, credential: FI_CREDENTIAL,
      state: 'ok', surface: FI_SURFACE, detail: null });
  }
  return total;
}

/* ── THE PORTAL DOES NOT ROTATE. IT SUPERSEDES. ───────────────────────────
   This block used to open "the refresh token is single-use … getAccessToken
   rotates the refresh token and invalidates the one presented", and that is
   measured false. It matters because it is the sentence that decided what the
   whole credential panel says to an operator, and the errand it sends them on
   does not fix the thing that is actually broken.

   MEASURED 2026-09-22, live, against fleetOwnerPortal/getAccessToken with a
   real Egari refresh token (owner 174036):

     the SAME refresh token was exchanged 15 times in a row
     every one answered code 0 / OK with an access token
     not one response carried a `refresh_token` field at any depth —
       data's keys are exactly: access_token, expires_timestamp,
       expires_in_seconds, next_update_in_seconds,
       next_update_give_up_timestamp
     the token was still good after all fifteen

   So nothing is spent by using it, there is no successor to keep, and a token
   that stops working did not stop because we exchanged it.

   WHAT ACTUALLY KILLS ONE. The portal keeps ONE live refresh token per fleet
   owner. Signing that owner into the portal again mints a new one and
   invalidates every older one at once — including the one an operator pasted
   here ten minutes earlier, while it is still days from its own `exp`.

   Measured end to end on 2026-09-22, three times over:

     an Ecosine token captured 13:13 on the 21st answered code 0 on its first
       exchange and, minutes later, code 210 REFRESH_TOKEN_INVALID
     production's /api/auth was at that moment refusing a DIFFERENT Ecosine
       token — another capture, another exp — with the same code
     an EGARI token captured 04:59 answered code 0 about twenty times over
       thirty-five minutes and then, with nothing in this deployment touching
       it, was refused too — while its own exp was seven days away

   Three tokens, two owners, none of them spent by us, all dead early.

   ── WHAT THE error_hint UUID IS NOT ──────────────────────────────────────
   This file used to say — and an earlier draft of THIS comment said — that the
   uuid in the hint is "the portal naming the token that superseded ours". That
   is wrong, and it is worth the paragraph because it is a very inviting
   reading. Measured:

     dead Ecosine token (owner 173999) → hint 5099637b-cfb0-48da-…
     dead Egari   token (owner 174036) → hint 5099637b-cfb0-48da-…  ← SAME

   The same uuid for two different owners' dead tokens cannot be either one's
   successor. It is a CONSTANT — stable across repeated calls, across hours,
   across both fleets. Treat it as a fixed marker meaning "a token we issued,
   which is no longer valid", not as an identifier of anything.

   So the two refusals still tell apart, and that distinction is real and
   useful — it is only the uuid's meaning that changes:

     never issued here  → error_hint "Invalid refresh token", in words.
                          Measured three ways: a real token with its signature
                          reversed, and forged JWTs for each owner, all answer
                          exactly this.
     issued, then killed → error_hint is the constant uuid above. The portal
                          recognises the token and is refusing it anyway.

   WHAT KILLS THEM IS NOT ESTABLISHED, AND THIS COMMENT WILL NOT PRETEND IT IS.
   What IS established is the half that decides the errand: it is not us, and
   it is not expiry. Nothing this deployment does spends a token, and the
   expiry is days away when they die.

   The available explanation is a portal sign-in: the portal appears to keep
   one live refresh token and to invalidate the older one when a new session
   mints another. Every capture is a sign-in, so an operator re-capturing is
   doing the thing that kills what they last pasted. That fits every
   observation above and nothing contradicts it.

   ONE THING IS OPEN AND MATTERS A LOT. The Egari token died in the window in
   which a new ECOSINE token was captured — a different fleet owner. If the
   invalidation is per ACCOUNT rather than per OWNER, then capturing one
   fleet's token kills the other's and the two fleets can never both be live,
   which would explain an operator re-pasting several times a day and never
   getting both. That is a prediction, not a finding: capture Egari's token and
   see whether Ecosine's dies at that instant. docs/COVERAGE.md carries it as
   the open question it is.

   Either way the remedy is NOT "capture a fresh one" on its own, which is what
   the panel has been saying — that instruction is performed by signing in,
   which is the suspected cause. It is "capture from the session signed in NOW,
   paste it, and stop", and check the other fleet afterwards.

   The write-back below is kept even so. It costs one comparison, it is correct
   if Bolt ever does start returning a successor, and `next` is null on every
   response measured — so today it simply never fires. What is NOT kept is any
   message claiming it rotates. */

// A portal refresh token is issued to one fleet owner, and the two fleets have
// different owners (userId 174036 / 173999), so each fleet gets its own key and
// falls back to the shared one for a single-fleet setup.
const RT_KEY = (fleet) => `BOLT_REFRESH_TOKEN_${String(fleet).toUpperCase()}`;
const refreshTokenFor = (fleet) => get(RT_KEY(fleet)) || config.bolt.refreshToken || null;

// Payload of a portal refresh token, or null if it is not a JWT we can read.
// Never throws: an unreadable token still gets attempted, it just cannot be
// pre-screened for expiry.
export function readRefreshToken(tok) {
  const p = jwtPayload(tok);
  if (!p) return null;
  return {
    ...(jwtExpiry(tok) || { expires_at: null, days_left: null, expired: false }),
    fleet_owner_id: p.data?.fleet_owner_id ?? null,
    jti: p.data?.jti ?? null,
  };
}

/* The truth about this token's expiry, in a clause — never the word "expired"
   about an instant that has not happened. See the call site for the production
   line that made this necessary. */
export function expiryNote(meta) {
  if (!meta?.expires_at) return '';
  if (meta.expired) return ` (expired ${meta.expires_at})`;
  const d = meta.days_left;
  return ` (NOT an expiry — this token is good until ${meta.expires_at}`
    + `${Number.isFinite(d) ? `, ${d.toFixed(1)} days away` : ''})`;
}

// Which fleet a portal owner id belongs to, by the same table the collector
// collects against — so a message cannot name a fleet the config does not have.
const fleetOfOwner = (id) =>
  (config.bolt.companies || []).find((c) => String(c.userId) === String(id))?.fleet || null;

/* ── a refresh token belongs to ONE owner, and cannot be lent to the other ──
   Measured, not inferred. The token the Egari path has been presenting is the
   one test/credentials.test.mjs keeps as its REAL fixture, and its payload
   reads `data.fleet_owner_id: 173999`, `exp: 1787834531`. 1787834531 is
   2026-08-27T12:42:11Z — the exact instant /api/status has been printing in
   "portal egari: refresh token expired 2026-08-27T12:42:11.000Z". 173999 is
   ECOSINE's owner in config.bolt.companies; Egari's is 174036. So Egari has
   been handed Ecosine's token, by the `|| config.bolt.refreshToken` fallback
   above, because BOLT_REFRESH_TOKEN_EGARI has never been set.

   The owner is checked BEFORE the expiry, and the order is the fix rather than
   a detail of it. Both facts are true of this token, only one of them is
   actionable, and the run has been printing the wrong one: "re-capture from
   the portal" sends an operator to a portal session signed in as 173999, which
   produces another Ecosine token that Egari refuses identically. An operator
   acts on the first sentence they are given, so it has to be the sentence that
   can work.

   And a token this function can already read as the wrong fleet's is not sent
   anywhere. Today's is also expired, so the expiry guard happens to spare the
   request — but for the whole week before 2026-08-27 it did not, and every
   cycle spent one getAccessToken call on company_id 142897 to be told no. That
   is measured: with the same token given a live `exp`, test/bolt_refusals
   recorded getAccessToken sent for 142897 before this guard existed. Nothing
   about an owner claim needs the network to read.

   (Whether the portal ROTATES a refresh token it then refuses is not something
   this deployment can observe from outside, so it is not claimed here — but if
   it does, the successor would have been written to BOLT_REFRESH_TOKEN_EGARI
   and Ecosine's live credential spent to fill the wrong slot. Not making the
   call removes the question.) */

/* ── WHAT THE MINT REQUEST ACTUALLY NEEDS, MEASURED ONE FIELD AT A TIME ───
   The operator supplied the browser request that works, and it differs from
   ours in three visible ways. Two of them were the standing suspects for why
   Bolt collection kept dying. Both are wrong, and they are written down here
   because the next person will suspect them again.

   Bisected live on 2026-09-22, one change at a time, same token, same minute,
   nine variants. EVERY ONE answered code 0 / OK with an access token:

     ours exactly as sent below (FO.3.856, language=en-us, one header)   OK
     ours + version=FO.3.2312 (the browser's)                            OK
     ours + language=en (the browser's)                                  OK
     ours + all thirteen browser headers                                 OK
     the browser request exactly                                         OK
     the browser request with version rolled back to FO.3.856            OK
     version=FO.3.2312 with content-type as the only header              OK

   So the VERSION STRING IS NOT LOAD-BEARING and the TWELVE MISSING BROWSER
   HEADERS ARE NOT LOAD-BEARING — not origin, not referer, not sec-ch-ua, not
   the user-agent. A second control settles the headers beyond argument: the
   operator sent two working captures, one from Chrome and one from Firefox,
   and they disagree with each other on sec-ch-ua*, priority, accept-encoding
   and the user-agent. Both work. A header the two working requests do not
   agree on cannot be one the server requires.

   WHAT IS LOAD-BEARING IS THE ONE THING THE BROWSER DOES NOT SEND: the
   `company` object in the body below. This is the trap, because the obvious
   "fix" on reading the operator's curl is to make our body match it, and that
   body is `{"refresh_token": …}` and nothing else.

   Measured the same day, same token:

     mint with {refresh_token} only          → code 0, OK, access_token issued
       …then orderHistory/getTable with it   → code 503 NOT_AUTHORIZED, no rows
     mint with {refresh_token, company}      → code 0, OK, access_token issued
       …then orderHistory/getTable with it   → code 0, OK, 70 orders

   The mint call reports success either way. The access token it hands back is
   scoped to the company named AT MINT TIME, and an unscoped one reads nothing.
   The browser gets away with the bare body because the console picks its
   company up in a later call; we have no later call, so the company goes here.

   AND THE COMPANY_ID IN THE getTable URL IS DECORATIVE. Same measurement:
   one access token minted for company 142897, then getTable asked with
   `company_id=142897` and with `company_id=142868` — byte-identical responses,
   70 rows both times, Egari's rows both times. The URL parameter selects
   nothing. Whoever is tempted to mint one access token and reuse it across
   both fleets would therefore write EGARI'S TRIPS INTO ECOSINE'S FLEET, with
   no refusal anywhere to say so. url(c) and portalToken(c) must stay paired on
   the same company, which is what the harvest loop below does.

   The portal does refuse a company the owner does not hold, at mint time, with
   its own code — see PORTAL_NOT_ENTITLED_CODE. */

/* The portal's own numbers on the MINT path. Named because a bare 210 in a log
   is unreadable, and because these two need opposite errands. */
const REFRESH_TOKEN_INVALID_CODE = 210;
/* 900101 FLEET_OWNER_NOT_AUTHORIZED_COMPANY. Measured 2026-09-22 by minting
   with Egari's owner-174036 token against Ecosine's company 142868: the portal
   answers `{"code":900101,"message":"FLEET_OWNER_NOT_AUTHORIZED_COMPANY"}`.
   This is the portal agreeing with the owner guard above — a token really
   cannot be lent between the fleets — and it is NOT a broken credential, so it
   must never be filed as one. */
const PORTAL_NOT_ENTITLED_CODE = 900101;
/* A uuid, as opposed to the words "Invalid refresh token". The portal writes a
   bare uuid here when the token presented is one it DID issue and has since
   invalidated, and words when it does not recognise the value at all.

   Matched on SHAPE rather than on the uuid's value, deliberately. The value
   measured on 2026-09-22 is a constant — the same one for both fleet owners'
   dead tokens — but it is the portal's constant, not ours, and pinning it
   would turn the day Bolt changes it into a silent misreading rather than a
   test failure. The shape is the signal. */
const KILLED_HINT = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/* One refusal from the mint path, read. Exported so the reading can be checked
   against the portal's real payloads without standing up the portal. */
export function portalRefusal(data, company) {
  const code = Number(data?.code);
  const hint = data?.error_hint || null;
  const why = [data?.message, hint && `hint=${hint}`, Number.isFinite(code) && `code=${code}`]
    .filter(Boolean).join(' ') || 'no access_token in response';
  if (code === PORTAL_NOT_ENTITLED_CODE) {
    return { state: 'unentitled', err: why,
      detail: `this refresh token's owner does not hold company_id ${company.companyId}`
        + ` (${company.fleet}) — the portal refused the mint with ${data?.message}.`
        + ` A different token for the same owner cannot change that;`
        + ` ${RT_KEY(company.fleet)} has to come from a portal session signed in as ${company.userId}.` };
  }
  if (code === REFRESH_TOKEN_INVALID_CODE && hint && KILLED_HINT.test(String(hint))) {
    /* NOT "somebody already spent this one", and NOT "here is the token that
       replaced it". Nothing spends a Bolt refresh token — fifteen consecutive
       exchanges proved that — and the uuid is a constant, identical for both
       fleet owners' dead tokens, so it names nothing. See the block at the top
       of this section for both measurements.

       What the product can say honestly is: the portal issued this token and
       has since invalidated it, it was not expiry, and it was not us. */
    return { state: 'invalid', err: why,
      detail: 'the portal issued this token and has since invalidated it — this is not expiry'
        + ' (the exp is separate and is checked before the call) and nothing here spent it:'
        + ' exchanging a Bolt refresh token does not consume it. The likeliest cause is a'
        + ` newer Bolt portal sign-in. Capture ${RT_KEY(company.fleet)} from the session`
        + ' signed in NOW, paste it, and then stop — and check the OTHER fleet straight'
        + ' afterwards, because a capture may invalidate its token too.' };
  }
  if (code === REFRESH_TOKEN_INVALID_CODE) {
    return { state: 'invalid', err: why,
      detail: `the portal does not recognise this value as a token it issued (${why}).`
        + ` Capture ${RT_KEY(company.fleet)} again, whole — a truncated or re-wrapped`
        + ' paste reads exactly like this.' };
  }
  return { state: 'invalid', err: why, detail: null };
}

/* Exchange, and keep the successor. Returns { at, err } — never throws, because
   one fleet's dead token must not cost us the other fleet's trips. */
export async function portalToken(company) {
  const { fleet, companyId, userId } = company;
  const rt = refreshTokenFor(fleet);
  if (!rt) return { at: null, err: 'no refresh token configured' };

  const meta = readRefreshToken(rt);
  /* String-compared: a settings value that arrives as "174036" and a JWT claim
     that arrives as 174036 are the same owner, and a strict !== here would
     switch off a fleet that is working. */
  if (meta && meta.fleet_owner_id != null && userId != null
      && String(meta.fleet_owner_id) !== String(userId)) {
    const theirs = fleetOfOwner(meta.fleet_owner_id);
    return { at: null, meta, wrongOwner: true,
      err: `refresh token is owner ${meta.fleet_owner_id}'s${theirs ? ` (${theirs})` : ''},`
        + ` not owner ${userId}'s — not asked, it cannot work;`
        + ` set ${RT_KEY(fleet)} from a portal session signed in as ${userId}` };
  }
  if (meta?.expired) {
    return { at: null, meta, err: `refresh token expired ${meta.expires_at} — re-capture from the portal` };
  }

  const { data } = await http(`${config.bolt.portalBase}/getAccessToken?language=en-us&version=FO.3.856&brand=bolt`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ refresh_token: rt, company: { company_id: companyId, company_type: 'fleet_company' } }),
  });

  const at = data?.data?.access_token || data?.access_token || null;

  /* Kept for the day the portal starts handing one back. Measured 2026-09-22
     over fifteen consecutive exchanges of one live token, `next` was null every
     single time — the portal does not rotate, it supersedes (see the block
     above). So this never fires today. It stays because it costs one
     comparison, it is right if that ever changes, and it is written per fleet
     so one fleet could not overwrite the other's credential if it did. */
  const next = data?.data?.refresh_token || data?.refresh_token || null;
  if (next && next !== rt) {
    try {
      await setSetting(RT_KEY(fleet), next);
      const m = readRefreshToken(next);
      log.info(SRC, `the Bolt portal returned a SUCCESSOR refresh token for ${fleet}`
        + ' — it has never done this before; the collector\'s reading that it does not rotate'
        + ' is now out of date and src/sources/bolt.js should be re-measured',
      { expires_at: m?.expires_at || 'unknown', days_left: m?.days_left ?? null });
    } catch (e) {
      // Losing the successor means the next run fails, so say so loudly rather
      // than letting it surface a week later as "the supervisor pasted a stale token".
      log.error(SRC, `could not store the successor refresh token for ${fleet} — next run will fail`,
        { err: String(e).slice(0, 200) });
    }
  }

  if (at) return { at, err: null };
  /* Read, not flattened. `210 REFRESH_TOKEN_INVALID` is one message for three
     different situations and only the hint tells them apart — and the errand
     each one needs is different. See portalRefusal above for the measurements. */
  const r = portalRefusal(data, company);
  return { at: null, err: r.err, detail: r.detail, state: r.state, meta };
}

// Portal trips (orderHistory) — the only Bolt surface carrying trips and fares;
// the FI gateway is roster-only.
/* ── the order table, as the portal actually serves it ────────────────────
   Measured against the live endpoint on 2026-09-03 with verified tokens for
   both fleets. Every constant here is a refusal boundary found by asking. */
const PORTAL_PAGE = 100;      // 200 answers "limit: Integer is not in range"
const PORTAL_MAX_DAYS = 30;   // 31 answers DATE_RANGE_TOO_BIG
/* EVERY state, which is what an empty list means here — measured, not assumed.
   Over 2026-08-06..2026-09-03 the six-state list returned 401 orders and [] 
   returned 402; the extra was a `driving_with_client`, a ride still in
   progress. The list also silently omitted `offer_rejected` and all three
   `optional_ride_*` variants, which the portal serves and which are real
   orders with a driver, a plate and a route. A state list is a filter nobody
   revisits, and the portal's vocabulary is the portal's to change. */
const PORTAL_STATES = [];
/* "You asked for a day older than we keep." A fact about the provider's
   retention, not about this fleet, this token or this run. */
const RETENTION_CODE = 25809;
/* "Slow down." Found by doing exactly that: a two-year harvest is 25 windows
   but ~210 requests once paging is counted — January 2026 alone is 3,932
   orders, forty pages — and the portal answered code 1005 partway through.
   A rate limit is the one refusal that is not an answer about the data: the
   same request will succeed later, so skipping the window loses a month of
   trips for no reason. It is waited out, not recorded. */
const RATE_LIMIT_CODE = 1005;
/* The access token the portal mints is short-lived — measured at 900 s — and a
   real harvest outlives it several times over. 503 on the READ path is that
   token's age, never the refresh token's fault, so it re-mints and retries
   rather than reaching the credential panel. */
const ACCESS_TOKEN_MS = 900_000;
const ACCESS_TOKEN_MARGIN_MS = 120_000;
const STALE_TOKEN_CODE = 503;
const RATE_LIMIT_TRIES = 5;
const backoffMs = (n) => 2000 * (2 ** n);   // 2s, 4s, 8s, 16s, 32s
/* Injectable, so the tests can drive five retries without waiting a minute. */
const realSleep = (ms) => new Promise((r) => { setTimeout(r, ms); });
/* The only codes that are about the CREDENTIAL. Everything else is about the
   request, and filing it against the token sends somebody to re-paste a
   credential that was never the problem. */
const AUTH_CODES = new Set([700, 701, 703, 50003]);

const url = (c) => `${config.bolt.portalBase}/orderHistory/getTable`
  + `?language=en-us&version=FO.3.856&company_id=${c.companyId}&user_id=${c.userId}&brand=bolt`;

/* Half-open windows of at most n days, so a backfill of any length is asked
   for in pieces the endpoint will accept. */
/* A Date or a 'YYYY-MM-DD' string, both to the same UTC midnight. The
   collector hands these a Date and a queued job row hands them a string, and a
   window boundary is not the place to find out which. */
const midnight = (v) => new Date(`${typeof v === 'string' ? v.slice(0, 10) : iso(v)}T00:00:00Z`).getTime();

function* dayChunks(from, to, n) {
  const DAY = 864e5;
  let s = midnight(from);
  const end = midnight(to);
  while (s <= end) {
    const e = Math.min(s + (n - 1) * DAY, end);
    yield { start: new Date(s), end: new Date(e) };
    s = e + DAY;
  }
}

/* COLUMN-oriented to row-oriented. The portal returns one object per column
   carrying every value for it — data.columns[i].cells[n] is field i of row n —
   which is why a reader looking for data.orders found nothing and reported an
   empty window. Keyed on the column's own `key`, so a column added or moved
   changes nothing here. */
export function pivot(data) {
  const cols = data?.columns;
  if (!Array.isArray(cols) || !cols.length) return [];
  const n = cols.reduce((m, c) => Math.max(m, c.cells?.length || 0), 0);
  return Array.from({ length: n }, (_, i) =>
    Object.fromEntries(cols.map((c) => [c.key || c.id || c.title, c.cells?.[i]])));
}

/* One order, in this product's words.
   `created` and the other timestamps are unix SECONDS, and 0 is the portal's
   way of writing "did not happen" — a cancelled ride has fare_finalised 0 —
   so 0 becomes null rather than 1970. */
const at = (v) => (Number(v) > 0 ? new Date(Number(v) * 1000).toISOString() : null);
/* ZERO IS ABSENCE ON THIS FEED, NOT A MEASUREMENT.
   ─────────────────────────────────────────────────────────────────────────
   The portal writes 0 for a fare that was never charged and a distance never
   driven, and 0 is not NULL: has_fare in sql/schema_v18.sql is `price IS NOT
   NULL`, so every cancelled ride counted as a priced one. Measured on
   production over 365 days: Bolt's average fare read AED 23.60 where its
   completed rides average AED 60.67 — 61% low — because 16,846 of 27,440 rows
   were cancellations at price 0 sitting in the denominator.

   Safe because the feed is consistent about it, which I checked rather than
   assumed: of 51 `finished` rows in a live window, none carries price 0 and
   none carries distance 0, while every one of the 48 non-completions carries
   both. A no-show is the interesting case and it works — client_did_not_show
   comes back with a real price and a cancellation fee, so nulling only the
   zeros keeps the money the rider was actually charged. */
const money = (v) => (Number(v) > 0 ? Number(v) : null);
/* A PRICE IS MONEY ONLY ONCE BOLT FINALISED A FARE (2026-12-17, FIX-STATUS BQP).
   ─────────────────────────────────────────────────────────────────────────
   From September 2026 the portal writes the price QUOTED to the rider on a
   booking the rider cancelled — a ride nobody ran and nobody paid for — and
   every figure that sums trip.price counted it as a fare. Measured on
   production 2026-12-17 over every Bolt row the portal has served:

     status            period       rows  priced  fare finalised  price = Bolt's cancellation_fee
     finished          all        23,796  23,745          23,796  — (no cancellation fee on any)
     client_cancelled  to Aug     10,265     180             180  180 of 180
     client_cancelled  from Sep      819     796              18  18 of 18; the other 778 are quotes
     client_did_not_show  all        611      65              65  65 of 65

   Every other status carries no price. So `fare_finalised` (unix seconds,
   0 when nothing was charged) is the portal's own word for "money changed
   hands": on a ride that did not run it is set exactly when the rider paid a
   cancellation or no-show fee, and the price is then that fee. The 778
   quotes — AED 44,966, 3 Sep to 17 Dec — were 45% on top of Bolt's real
   November fares. A quote is kept in raw (`raw.price`), never in `price`.
   sql/schema_v135.sql clears the ones already stored. */
const charged = (o) => String(o.status || '').toLowerCase() === 'finished' || Number(o.fare_finalised) > 0;

export function portalRow(o, c, plates = null) {
  const route = Array.isArray(o.route) ? o.route : [];
  const arrived = Array.isArray(o.arrived_to_destinations) ? o.arrived_to_destinations : [];
  return {
    platform: SRC,
    /* THERE IS NO ORDER ID IN THIS RESPONSE. partner_identifier looks like one
       — it is a uuid, one per row — and it is the DRIVER's: 50 rows carried 18
       of them, 18 drivers, one uuid each, ten rides sharing the busiest. Using
       it as the key would have collapsed 547 trips into 71 and called the rest
       duplicates.

       So the key is synthesised, the way the alert table already synthesises
       one (sql/schema.sql: "alertId or synthetic"). A driver cannot begin two
       rides in the same second, and `created` is second-granular: verified
       unique over all 547 orders on both fleets, 2026-08-06..2026-09-03.
       The plate is deliberately NOT in it — it adds no uniqueness there, and a
       key holding a correctable field duplicates the row when it is
       corrected. */
    external_id: o.driver?.id != null && Number(o.created) > 0
      ? `${o.driver.id}|${o.created}` : null,
    fleet_id: c.fleet,
    plate: reconcilePlate(o.car_reg_number, plates),
    driver_ext_id: o.driver?.id != null ? String(o.driver.id) : null,
    driver_name: o.driver?.name || null,
    requested_at: at(o.created),
    ended_at: at(arrived[arrived.length - 1]) || at(o.fare_finalised),
    /* route is the full stop list, so the last entry is where the ride ended
       however many stops it had. A cancelled ride can carry a route and no
       arrival, which is why the two are read separately. */
    pickup_addr: route[0] || null,
    dropoff_addr: route.length > 1 ? route[route.length - 1] : null,
    /* A DISTANCE ONLY FOR A RIDE THAT RAN (2026-12-17, CAL-T5). The rule BQP
       put on the price, applied to the distance it left behind: since
       September the portal also writes the QUOTED route distance on a
       booking that never ran, and every km sum filters only on has_distance.
       Measured on production: not-run Bolt bookings carrying a distance went
       from 18–21 a month in July and August to 260, 300 and 302 in
       September, October and November — 2,976 km in November on top of
       5,407 km of completed rides (+55%), up to 5% on one driver's km and
       2.6–3.2% on a plate's. A car does not drive a route nobody rode, and a
       fee Bolt charged for a cancellation or a no-show is money, not
       kilometres, so `finished` alone carries one. The quote stays in
       raw.distance; sql/schema_v138.sql clears the ones already stored.
       (Bolt's fleet-integration feed sends no ride_distance on an order that
       did not finish — 0 of 5,641 on production — so its fill cannot put one
       back.) */
    distance_km: String(o.status || '').toLowerCase() === 'finished' ? money(o.distance) : null,
    status: o.status || null,
    product: o.category || null,
    payment_type: o.payment_method || null,
    /* What the rider paid for the ride. The fees Bolt itemises beside it are
       kept in raw rather than folded in: a booking fee added to the fare would
       silently change what every per-trip figure in this product means. A
       booking that never ran has a price only when Bolt charged a fee
       (`charged` above); otherwise the portal's figure is a quote. */
    price: charged(o) ? money(o.price) : null,
    currency: 'AED',
    raw: o,
  };
}

/* ── the window-and-page walk, extracted so it can be tested ──────────────
   NEWEST WINDOW FIRST, and a refusal on one window is not a refusal of the run.

   The first shape of this loop lived inline, kept a single error variable, and
   discarded EVERY row it had collected the moment any window refused. That is
   not hypothetical. The two-year backfill queued on 2026-09-03 began at
   2024-09-03, the portal answered

     {"code":25809,"message":"START_DATE_TOO_FAR_IN_THE_PAST"}

   on the very first chunk, and the whole fleet's harvest went in the bin — 70
   rows written over two years while a three-day incremental beside it wrote
   182. It then filed that against BOLT_REFRESH_TOKEN as `invalid`, which is
   the mistake this codebase has already made twice and written essays about:
   blaming a credential for a refusal that has nothing to do with it. The token
   was fine. The DATE was too old.

   It is a function now, taking its request as an argument, because the defect
   survived a green test suite for exactly one reason — nothing could reach the
   loop to drive a refusal through it.

   The portal keeps a ROLLING window: binary-searched against the live endpoint
   on 2026-09-03, 2024-11-26 answers and 2024-11-25 does not, so about 645 days.
   That boundary MOVES, which is why it is not a constant here — it is found by
   asking, and asking newest-first means the first refusal IS the boundary and
   every older window would be refused too, so we stop rather than spend twenty
   more requests being told the same thing. */
/* `answered(win, {askedAt, first, last, rows, short})` is told about every
   window the portal ANSWERED — not refused, not thrown, not the retention
   boundary — after that window's rows are written. It is how the second Bolt
   trip source learns which instants the portal has now answered for
   (src/sources/bolt_orders.js supersedeFiRows): `askedAt` is the moment the
   window's first page was requested, because an order created after that
   cannot be in the answer; `first`/`last` are the window's earliest and
   latest requested_at, the evidence of which clock the portal's dates are on.

   A SHORT window is passed on too, with its shortfall. Withholding it looks
   like caution and is the opposite: the portal's rows for that window are
   written either way, so a stand-in the answer does not retire sits beside
   the portal's own row for the same ride — a double count, for as long as no
   later window answers in full, whenever the match rule that would otherwise
   tidy it up fails to hold. Retiring on a short answer costs only what the
   shortfall already costs: the few orders lost to offset paging stay held, as
   they were lost before this feed existed. Optional, so every existing caller
   is unaffected. */
export async function harvestPortal({ from, to, ask, row, sink = null, warn = () => {},
  page = PORTAL_PAGE, maxDays = PORTAL_MAX_DAYS, sleep = realSleep, answered = null }) {
  const rows = [];
  /* Every refusal, not the first one. A single `refused` reported one window
     and hid the rest, which on a long backfill is the difference between "one
     window failed" and "a third of the history is missing". */
  const refusals = [];
  /* One entry per window attempted, in the shape logRun stores: {from, to,
     rows, error}. Bolt was the only chunking source whose windows never
     reached /api/status, so a run that lost fifteen of twenty-one months
     looked exactly like one that lost none. */
  const chunkLog = [];
  let tooOld = null, asked = 0, limited = 0, dropped = 0, short = 0;
  /* THE END DATE MAY NOT BE IN THE FUTURE, and the newest window is the one
     that matters most.
     ─────────────────────────────────────────────────────────────────────────
     Measured against the live endpoint on 2026-09-03: end_date 2026-09-03
     answers with 79 orders, 2026-09-04 answers `INVALID_REQUEST` (code 702).
     A run whose window ends tomorrow — a backfill given a round upper bound, or
     any caller working in UTC while the fleet works in Dubai — therefore loses
     TODAY, silently in every version of this code before the one that reports
     per-window refusals. Clamped here rather than at the caller, because it is
     a fact about this provider and every caller would otherwise have to know
     it. Dubai's day, like every other date in this product. */
  const today = dubaiIso();
  /* from/to reach this function as a Date from the scheduler and as a string
     from a test or a hand-queued run, and midnight() already takes both.
     midnight() has already fixed the value to a UTC midnight, so slicing its
     ISO string back off is the same calendar day it went in as — this is not a
     second timezone conversion. */
  const day = (v) => new Date(midnight(v)).toISOString().slice(0, 10);
  const end = day(to) > today ? today : day(to);
  const chunks = [...dayChunks(from, end, maxDays)].reverse();
  /* Attempted, not generated. The walk stops at the retention boundary, so the
     generated list overstates what was actually asked — and a coverage figure
     that overstates itself is the thing this whole review was about. */
  let attempted = 0;
  for (const win of chunks) {
    attempted++;
    let offset = 0, guard = 0, stop = false, before = rows.length;
    let declared = null, err = null;
    const askedAt = Date.now();
    /* Keyed as they are collected, so a window can check itself against the
       count the portal declared for it. */
    const seen = new Set();
    for (;;) {
      let data = null;
      try {
        /* Ask, and wait out a rate limit rather than treating it as an answer.
           The same request succeeds later; abandoning the window because the
           provider asked us to slow down loses a month of trips to a delay. */
        for (let tryN = 0; ; tryN++) {
          data = await ask(win, offset);
          asked++;
          if (Number(data?.code) !== RATE_LIMIT_CODE) break;
          if (tryN >= RATE_LIMIT_TRIES - 1) break;
          limited++;
          warn('rate limited, waiting', { win: iso(win.start), offset, wait_ms: backoffMs(tryN) });
          await sleep(backoffMs(tryN));
        }
      } catch (e) {
        /* A THROWN REQUEST IS A WINDOW THAT DID NOT ANSWER, NOT A RUN THAT
           FAILED. src/http.js re-throws after four retries, so one TCP reset on
           page 200 of 357 used to unwind this whole function and take every row
           from every window already collected with it — the same defect as the
           single `says`, one level up. */
        err = String(e && e.message ? e.message : e).slice(0, 200);
        refusals.push({ code: null, window: iso(win.start), offset,
          collected: rows.length - before, of: declared,
          says: `${err} on ${iso(win.start)}..${iso(win.end)}`
            + describeShortfall(rows.length - before, declared) });
        break;
      }
      /* SUCCESS IS EXPLICIT, not the absence of a failure.
         ─────────────────────────────────────────────────────────────────────
         `data.code != null && data.code !== 0` reads anything WITHOUT a numeric
         code as a good empty window — and an HTML error page from a CDN edge,
         or a proxy's 403 body, is exactly that: no code, no columns, no rows,
         no refusal, and the credential then written 'ok'. A silent zero is the
         one outcome this file exists to stop producing, so a page counts only
         when the portal actually said OK and actually sent columns. */
      const code = Number(data?.code);
      if (!(Number.isFinite(code) && code === 0 && Array.isArray(data?.data?.columns))) {
        if (Number.isFinite(code) && code === RETENTION_CODE) { tooOld = win; stop = true; break; }
        const says = Number.isFinite(code)
          ? `${data.message || 'refused'} (code ${code})`
          : `unrecognisable response (${typeof data}${data && typeof data === 'object' ? `, keys ${Object.keys(data).slice(0, 4).join()}` : ''})`;
        refusals.push({ code: Number.isFinite(code) ? code : null, window: iso(win.start),
          offset, collected: rows.length - before, of: declared,
          says: `${says} on ${iso(win.start)}..${iso(win.end)}`
            + describeShortfall(rows.length - before, declared) });
        err = says;
        break;
      }
      declared = Number(data.data.total_rows) || 0;
      const got = pivot(data.data);
      /* Rows that arrive and are DROPPED are counted. A renamed column makes
         every row fail the key test, and the run then reports a healthy empty
         window over a full one — the same silence, arrived at differently. */
      const mapped = got.map(row);
      const kept = mapped.filter((r) => r && r.external_id);
      dropped += mapped.length - kept.length;
      for (const r of kept) seen.add(r.external_id);
      rows.push(...kept);
      offset += page;
      /* total_rows is the count for the WHOLE window, not the page, so the loop
         stops on it as well as on a short page — a short page is also what the
         last page looks like, and the two only coincide when the total does not
         divide exactly. */
      if (got.length < page || offset >= declared) break;
      if (++guard > 200) { warn('page guard hit', { win: iso(win.start) }); break; }
    }
    /* OFFSET PAGING OVER A NON-UNIQUE SORT KEY LOSES ROWS. Orders are ordered
       by `created`, which is second-granular and ties; when a tie straddles a
       multiple of the page size the second row is never served, and no error
       says so. There is no cursor to ask for instead, so the loss cannot be
       prevented here — but it CAN be detected, because the portal declares the
       window's total and a shortfall against it is arithmetic. Said out loud
       rather than fixed, because a number quietly missing is worse than a
       number known to be missing. */
    const collected = rows.length - before;
    if (!err && declared != null && seen.size < declared) {
      short += declared - seen.size;
      warn('window short of the count the portal declared', {
        win: iso(win.start), collected: seen.size, declared,
        missing: declared - seen.size });
    }
    chunkLog.push({ from: iso(win.start), to: iso(win.end), rows: collected,
      error: err || (declared != null && seen.size < declared
        ? `collected ${seen.size} of ${declared} declared` : null) });
    const shortBy = !err && declared != null && seen.size < declared ? declared - seen.size : 0;
    let first = null, last = null;
    for (let i = before; i < rows.length; i++) {
      const t = rows[i]?.requested_at;
      if (t && (first == null || t < first)) first = t;
      if (t && (last == null || t > last)) last = t;
    }
    /* Written per WINDOW, not once at the end. Everything above is about a
       throw not costing the rows already collected; handing them over as they
       are collected is what makes that true of a throw in the WRITE as well. */
    if (sink && collected) await sink(rows.splice(before, collected), win);
    if (answered && !err && !stop) await answered(win, { askedAt, first, last, rows: collected, short: shortBy });
    if (stop) break;
  }
  /* The first refusal is what the operator is shown, with a count beside it so
     a single bad window and fifteen bad windows do not read identically. */
  const refused = refusals.length
    ? { ...refusals[0], count: refusals.length,
        says: refusals[0].says + (refusals.length > 1 ? ` (and ${refusals.length - 1} more window${refusals.length > 2 ? 's' : ''})` : '') }
    : null;
  return { rows, refused, refusals, chunks: chunkLog, tooOld, asked, limited,
    dropped, short, windows: attempted, generated: chunks.length,
    /* Said out loud when it happens, so a caller asking for tomorrow is not
       left wondering why its window came back a day short. */
    clamped: day(to) > today ? { asked_to: day(to), served_to: today } : null };
}

/* "after 100 of 4,624 rows" — the difference between a re-queue and a shrug. */
function describeShortfall(collected, declared) {
  if (!declared) return '';
  return ` after ${collected} of ${declared} rows`;
}

/* Every plate this fleet is known to run, so a Bolt row that arrives without
   its letter code can be reconciled to the car it belongs to. One query per
   run, not per row. */
async function knownPlates() {
  const { rows } = await pool.query(
    `SELECT DISTINCT plate FROM (
       SELECT plate FROM vehicle
       UNION SELECT plate FROM trip WHERE plate IS NOT NULL AND platform <> 'bolt'
     ) v WHERE plate ~ '^[A-Z]+[0-9]+$'`);
  return new Set(rows.map((r) => r.plate));
}

async function pullPortalTrips(from, to, fails, allChunks = [], rowsByFleet = new Map()) {
  let total = 0;
  /* Seeded from every OTHER channel's plates, deliberately: Bolt is the feed
     that drops the letter, so letting its own rows vote would let a phantom
     plate confirm itself. */
  const plates = await knownPlates().catch((e) => {
    log.warn(SRC, 'could not read the known plates; plates arrive as filed', { err: String(e).slice(0, 120) });
    return null;
  });
  for (const c of config.bolt.companies) {
    /* ONE FLEET'S FAILURE IS NOT THE OTHER FLEET'S PROBLEM.
       ─────────────────────────────────────────────────────────────────────
       config.bolt.companies is ordered [egari, ecosine], and nothing in this
       loop was guarded — so a dropped connection on egari's hundredth request
       unwound the whole function and ecosine, with 34,699 orders waiting, was
       never asked at all. Two separate businesses on two separate credentials
       share this loop and nothing else. */
    try {
      const n = await oneFleet(c, from, to, fails, allChunks, plates);
      total += n;
      rowsByFleet.set(c.fleet, (rowsByFleet.get(c.fleet) || 0) + n);
    } catch (e) {
      const why = String(e && e.message ? e.message : e).slice(0, 200);
      log.error(SRC, `portal ${c.fleet} failed`, { err: why });
      fails.push({ fleet: c.fleet, text: `portal ${c.fleet}: ${why}` });
      allChunks.push({ from: iso(from), to: iso(to), rows: 0, error: why, fleet: c.fleet, kind: PORTAL_KIND });
    }
  }
  return total;
}

async function oneFleet(c, from, to, fails, allChunks, plates) {
  let total = 0;
  {
    const rt = refreshTokenFor(c.fleet);
    /* The key ACTUALLY in force, not the family name. A banner reading
       "BOLT_REFRESH_TOKEN expired — re-capture from the portal" sends an
       operator to overwrite the shared fallback, which is the OTHER fleet's
       working credential; the key that was read is BOLT_REFRESH_TOKEN_EGARI
       and only that one can fix it. */
    const credKey = get(RT_KEY(c.fleet)) ? RT_KEY(c.fleet) : 'BOLT_REFRESH_TOKEN';
    if (!rt) {
      log.warn(SRC, `portal skipped for ${c.fleet} — no refresh token (trips/earnings unavailable)`);
      fails.push({ fleet: c.fleet, text: `portal ${c.fleet}: no refresh token configured` });
      /* A credential that was never supplied is a different problem from one
         that stopped working, and the panel an operator opens to find out what
         to re-paste has to be able to say which. Both were silence before. */
      await noteCredential(pool, { provider: SRC, fleet: c.fleet, credential: RT_KEY(c.fleet),
        state: 'missing', surface: 'orderHistory',
        detail: `no refresh token configured (neither ${RT_KEY(c.fleet)} nor BOLT_REFRESH_TOKEN), `
          + 'so trips and earnings are not collected for this fleet' });
      return total;
    }

    const { at, err, meta, wrongOwner, detail: refusalDetail, state: refusalState } = await portalToken(c);
    if (!at) {
      const m = meta || readRefreshToken(rt);
      /* The owner the token was issued to, next to the fleet it is being used
         for: a token minted for one owner cannot read the other's company, and
         that mismatch is otherwise indistinguishable from an expired one. */
      log.warn(SRC, `portal token rejected for ${c.fleet} — ${err}`, {
        company_id: c.companyId,
        token_owner: m?.fleet_owner_id ?? 'unreadable',
        expected_owner: c.userId,
        // String-compared, like the guard in portalToken: a strict === between
        // a settings string and a JWT number would report a working token as
        // the wrong fleet's.
        owner_matches: m?.fleet_owner_id == null ? null : String(m.fleet_owner_id) === String(c.userId),
        expires_at: m?.expires_at || 'unknown',
        // So the log says outright that no request was spent, rather than
        // leaving a reader to infer it from the absence of a response line.
        asked: !wrongOwner,
      });
      fails.push({ fleet: c.fleet, text: `portal ${c.fleet}: ${err}` });
      /* Bolt refresh tokens last about seven days, so this is the routine
         end of one rather than a fault — but it is only routine to somebody
         who is told. It reached the operator as a source that had quietly
         stopped carrying trips. The owner mismatch is recorded separately
         because re-pasting cannot fix a token minted for the other fleet. */
      await noteCredential(pool, { provider: SRC, fleet: c.fleet, credential: credKey,
        /* 'unentitled', not 'invalid', when the portal itself says the owner
           does not hold the company — the same distinction fiRefusal() above
           makes for the FI gateway, for the same reason: re-pasting produces a
           credential with identical entitlement. */
        state: refusalState === 'unentitled' ? 'unentitled' : 'invalid', surface: 'orderHistory',
        /* The remedy is part of the sentence now. "It is the wrong fleet's
           token" told an operator what NOT to do and left them without
           anything to do instead — and the thing to do is not guessable: it is
           a different portal login, and a differently-named setting. */
        detail: m?.fleet_owner_id != null && String(m.fleet_owner_id) !== String(c.userId)
          ? `the token belongs to owner ${m.fleet_owner_id}${fleetOfOwner(m.fleet_owner_id) ? ` (${fleetOfOwner(m.fleet_owner_id)})` : ''},`
            + ` not ${c.userId} — it is the wrong fleet's token, not an expired one.`
            + ` Capture ${RT_KEY(c.fleet)} from a Bolt portal session signed in as owner ${c.userId}.`
          /* ── "(expired 2026-09-26T08:40:27.000Z)" ON 2026-09-22 ────────────
             This appended `(expired <exp>)` whenever the JWT carried an exp at
             all, whatever that exp said. Production printed exactly the line
             above on 2026-09-22 — calling a token expired four days before its
             own expiry, about a token whose real problem was that a newer
             portal sign-in had superseded it. A wrong reason is worse than no
             reason: it sends the operator to wait for a re-capture window that
             is not the thing standing in the way, and the house rule is that a
             figure that cannot be measured is absent WITH THE TRUE REASON.

             So the expiry is only mentioned when it has actually passed, and
             when it has not it is stated as the exclusion it is. `refusalDetail`
             comes first because the portal's own reading beats ours. */
          : refusalDetail || `${String(err).slice(0, 150)}${expiryNote(m)}` });
      return total;
    }
    /* The token was good; the request never was.
       ─────────────────────────────────────────────────────────────────────
       This call has been made since the portal path was written and has never
       once returned a row, and the reason was not the credential. Asked on
       2026-09-03 with two freshly-minted, verified access tokens, the endpoint
       answers, verbatim:

         {"code":702,"message":"INVALID_REQUEST","validation_errors":[
            {"error":"Is required","property":"limit"},
            {"error":"Is required","property":"offset"}]}

       It was telling us exactly what was missing, in a body nothing read. Fix
       that and the next refusal is DATE_RANGE_TOO_BIG, and the one after that
       is the real one: the response has no `orders` array at all. It is
       COLUMN-oriented — data.columns[i].cells[n] is field i of row n, with
       data.total_rows for the count — so `data?.data?.orders || []` could only
       ever be empty, and the "authenticated, no orders in window" line below
       reported a healthy empty window over 547 real trips.

       Measured bounds, each by asking until it refused: limit max 100
       (200 gives "Integer is not in range"), window max 30 days (31 gives
       DATE_RANGE_TOO_BIG). Both are encoded as constants rather than as a
       comment, because a limit nobody can see is a limit somebody raises. */
    /* The access token dies at a measured 900 s, and a real harvest outlives it.
       ─────────────────────────────────────────────────────────────────────────
       Ecosine's full walk is ~357 requests over about seven minutes, and a
       rate-limited stretch alone can spend fifteen minutes: the token minted
       before the loop is dead long before the loop is. Every window after that
       came back 503, and 503 is not the refresh token's fault — it is this
       access token's age — so it must never reach the credential panel. Minted
       inside `ask`, re-minted two minutes before expiry and once on a 503, and
       the same (window, offset) retried before anything is recorded. */
    let live = { at, until: Date.now() + ACCESS_TOKEN_MS };
    const fresh = async () => {
      if (Date.now() < live.until - ACCESS_TOKEN_MARGIN_MS) return live.at;
      const again = await portalToken(c);
      if (!again.at) throw new Error(`could not re-mint the access token: ${again.err}`);
      live = { at: again.at, until: Date.now() + ACCESS_TOKEN_MS };
      log.info(SRC, `portal ${c.fleet}: access token re-minted mid-harvest`);
      return live.at;
    };
    let utcSaid = false;
    const askOnce = async (win, offset, token) => http(url(c), {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ start_date: iso(win.start), end_date: iso(win.end),
        order_states: PORTAL_STATES, limit: PORTAL_PAGE, offset }),
    }).then((r) => r.data);

    const { rows, refused, refusals, chunks, tooOld, dropped, short } = await harvestPortal({
      from,
      to,
      row: (o) => portalRow(o, c, plates),
      /* Written per window rather than once at the end, so a throw costs the
         window in flight and not the six months behind it. The upsert is
         idempotent on (platform, external_id), so writing early costs nothing
         and a re-run repairs a partial harvest rather than duplicating it.

         protectFiFills: a column the fleet-integration feed filled on one of
         these rows (coordinates are never the portal's; an address, a price
         or a plate's letter code can be) is not overwritten by the portal's
         NULL for it. The portal's own values still win wherever it has one.
         See src/sources/bolt_orders.js. */
      sink: async (batch) => {
        total += await upsertMany('trip', await protectFiFills(batch), ['platform', 'external_id']);
      },
      /* THE PORTAL HAS NOW ANSWERED FOR THESE INSTANTS. The second Bolt trip
         source (getFleetOrders) stands in with rows of its own only for the
         moments the portal has not answered for; once it has, those stand-ins
         are removed and this feed's rows are the record, so one ride is never
         two rows. Its own try: a failure here must not cost the harvest the
         window it just wrote, and it is said rather than swallowed. */
      answered: async (win, meta) => {
        try {
          const r = await supersedeFiRows(c, win, meta);
          if (r.removed) {
            log.info(SRC, `portal ${c.fleet}: ${r.removed} fleet-integration stand-in rows replaced by the portal's`,
              { window: `${iso(win.start)}..${iso(win.end)}` });
          }
          if (r.evidence?.basis === 'utc' && !utcSaid) {
            utcSaid = true;
            log.warn(SRC, `portal ${c.fleet}: ${r.evidence.says}`);
            fails.push({ fleet: c.fleet, text: `portal ${c.fleet}: ${r.evidence.says}` });
          }
        } catch (e) {
          const why = String(e?.message || e).slice(0, 160);
          log.warn(SRC, `portal ${c.fleet}: could not retire fleet-integration stand-ins`, { err: why });
          fails.push({ fleet: c.fleet, text: `portal ${c.fleet}: answered ${iso(win.start)}..${iso(win.end)}`
            + ` but its fleet-integration stand-ins were not retired: ${why}` });
        }
      },
      ask: async (win, offset) => {
        const first = await askOnce(win, offset, await fresh());
        if (Number(first?.code) !== STALE_TOKEN_CODE) return first;
        live.until = 0;                       // force the re-mint, then ask again
        return askOnce(win, offset, await fresh());
      },
      warn: (m, x) => log.warn(SRC, `portal ${c.fleet}: ${m}`, x),
    });
    /* Named by the feed that served them: the run now carries windows from
       two Bolt surfaces, and /api/status projects `kind` so a reader can see
       which one answered for which dates. */
    for (const ch of chunks) allChunks.push({ ...ch, fleet: c.fleet, kind: PORTAL_KIND });
    /* Reaching the end of what the portal keeps is not a fault, and must not be
       reported as one — a backfill that asks for more history than exists will
       hit this every single time it runs. Said once, as a fact about the
       provider's retention, and the rows collected before it are kept. */
    if (tooOld) {
      log.info(SRC, `portal ${c.fleet}: reached the end of the portal's history`,
        { refused_from: iso(tooOld.start) });
    }
    /* Rows the portal sent and this collector could not key. Zero is the normal
       answer; anything else means a column was renamed and the trips are being
       thrown away one page at a time, which otherwise looks exactly like an
       empty window. */
    if (dropped) {
      log.warn(SRC, `portal ${c.fleet}: ${dropped} rows arrived that could not be keyed`,
        { hint: 'driver.id or created is missing — has the portal renamed a column?' });
      fails.push({ fleet: c.fleet, text: `portal ${c.fleet}: ${dropped} unkeyable rows` });
    }
    if (short) fails.push({ fleet: c.fleet, text: `portal ${c.fleet}: ${short} rows short of the counts the portal declared` });
    /* A refusal that is NOT the retention boundary is worth reporting — but it
       still does not throw away the windows that answered, and it only touches
       the credential when it is the credential being refused. A malformed
       request and a rejected token are different problems with different
       remedies, and reading the first as the second is what cost this source a
       year of empty tables. */
    if (refused) {
      fails.push({ fleet: c.fleet, text: `portal ${c.fleet}: ${refused.says}` });
      if (AUTH_CODES.has(refused.code)) {
        await noteCredential(pool, { provider: SRC, fleet: c.fleet, credential: credKey,
          state: 'invalid', surface: 'orderHistory', detail: refused.says });
        return total;
      }
    }
    /* 'ok' only when something actually ANSWERED.
       ─────────────────────────────────────────────────────────────────────
       A credential that can only ever be written 'invalid' keeps its last red
       row for ever — the defect this codebase has fixed twice, in
       src/sources/fms.js and src/sources/yango.js. But the opposite is just as
       bad and this is where it lived: if every window refused, `rows` is empty
       and nothing here distinguished that from a genuinely quiet week, so the
       run wrote 'ok' and logged "authenticated, no orders in window" — the
       exact sentence this file exists to stop printing. A token is working
       when a window came back OK, not when nothing came back at all. */
    const answered = chunks.some((ch) => !ch.error);
    if (answered) {
      await noteCredential(pool, { provider: SRC, fleet: c.fleet, credential: credKey,
        state: 'ok', surface: 'orderHistory', detail: null });
    }
    // An authenticated call that comes back with nothing is worth a line: it
    // separates "the token works and the window is empty" from "the token works
    // and we are reading the wrong field", which otherwise both read as zero.
    /* COUNT WHAT WAS COLLECTED, NOT WHAT IS LEFT IN THE ARRAY. harvestPortal
       hands each window's rows to the sink with rows.splice() as it goes, so
       by here `rows` is EMPTY on every run that wrote anything — and this line
       reported "no orders in window" on runs that had just written 103 trips
       (measured in the collector log, 2026-09-23 04:31Z). A reader of the log
       would conclude Bolt had no business. Each chunk records how many rows it
       collected before handing them over; that is the true count. */
    const collectedTotal = (chunks || []).reduce((a, ch) => a + (Number(ch?.rows) || 0), 0);
    if (answered && !collectedTotal && !refusals.length) {
      log.info(SRC, `portal ${c.fleet}: authenticated, no orders in window`,
        { from: iso(from), to: iso(to) });
    }
  }
  return total;
}
/* ── WHAT BOLT ACTUALLY TRANSFERRED, AND ON WHICH DATE ────────────────────
   /fleetOwnerPortal/getPayouts, a path this collector has never called.
   Found by reading the portal's own published bundle (fleets.bolt.eu, the
   apiProvider chunk of version 3.2295.0) rather than guessed at, and then
   measured on production 2026-09-16 with both fleets' live tokens:

     ecosine  89 payouts, 89 distinct days, 2024-12-30 -> 2026-09-07, AED 282,522.60
     egari    86 payouts, 86 distinct days, 2024-12-23 -> 2026-09-07, AED 108,343.76

   One row per transfer, already dated. That is the whole of the difficulty
   with this provider, and it is absent: Uber files Monday-to-Sunday and only
   gives a date if you ask it one day at a time; Bolt hands over `finished` as
   a unix second per payout and there is nothing to divide, apportion or infer.

   The shape, from the same measurement:

     id          number   Bolt's own payout id — the natural key
     client_name string   the fleet's own registered name, not a person
     created     number   unix s, when the payout was raised
     finished    number   unix s, when it completed — THE DATE
     sum         number   the amount, positive
     currency    string   'aed' lowercase
     strategy    string   how it was paid

   THE WHOLE LIST COMES BACK EVERY TIME. getPayouts takes no arguments at all
   — the portal's own page slices the response client-side fifty at a time —
   so this is one request per fleet per run for the entire history, and there
   is no window to walk and no cursor to lose. It is upserted on Bolt's id, so
   running it hourly for a year costs 89 unchanged rows a time. */
const PAYOUT_EPOCH_MIN = 1262304000;   // 2010-01-01, below which a stamp is not a date

/* One portal payout row to one platform_payout row, or null if it is not one.
   Exported and pure so test/payout_register.test.mjs can drive it against the
   shapes the portal actually sends — a mapper that is only reachable through a
   live token is a mapper nothing checks. */
export function payoutRow(p, fleet) {
  const sec = Number(p?.finished);
  /* Number(null) IS 0 AND 0 IS FINITE, which is the whole reason this is a
     named helper rather than three inline coercions. `sum: null` on a payout
     Bolt has raised but not settled would have passed a bare Number.isFinite
     test and been written as a transfer of AED 0 — an imaginary wire, in the
     one table whose entire claim is that every row in it is a real one.
     test/payout_register.test.mjs caught it, on the first run. */
  const amt = p?.sum == null || p.sum === '' ? NaN : Number(p.sum);
  /* A payout with no finish stamp has not finished, and a payout with no
     amount is not a payout. Neither is written: a row that fails this table's
     claim would quietly weaken every total drawn from it. The caller counts
     these and reports them, because the NEWEST payout genuinely has no
     `finished` while it is still in flight and that is not a fault. */
  if (!Number.isFinite(sec) || sec < PAYOUT_EPOCH_MIN || !Number.isFinite(amt) || p?.id == null) {
    return null;
  }
  return {
    platform: SRC,
    fleet_id: fleet,
    payout_ext_id: String(p.id),
    /* THE FLEET'S DAY. Dubai is UTC+4 all year, so a payout finishing at 02:00
       local is 22:00 the previous day in UTC and a plain toISOString() would
       file it on the wrong date. dubaiIso owns that arithmetic for the whole
       codebase, and test/probe_window_dubai.test.mjs forbids the other
       spelling outright. */
    paid_on: dubaiIso(new Date(sec * 1000)),
    /* POSITIVE. platform_payout's claim is "this much reached the bank", and
       Uber files its own transfers negative because from the account's point of
       view they leave it. A table whose sign depended on which provider filled
       the row would be summed wrongly by the first query that touched both. */
    amount: Math.abs(amt),
    currency: String(p.currency || 'aed').toUpperCase(),
    /* Bolt does not say which period a payout settles, and NULL here means
       "not stated" rather than "the same day". Inventing the week from the
       finish date would be a reason that is not the true one. */
    period_start: null,
    period_end: null,
    method: 'bank',
    source: 'fleetOwnerPortal/getPayouts',
    raw: p,
  };
}

async function pullPayouts(fails, rowsByFleet) {
  let total = 0;
  for (const c of config.bolt.companies) {
    const credKey = get(RT_KEY(c.fleet)) ? RT_KEY(c.fleet) : 'BOLT_REFRESH_TOKEN';
    try {
      const { at, err } = await portalToken(c);
      if (!at) {
        /* NOT noteCredential'd here. The trips half of this collector asks the
           same token seconds earlier and records the verdict against the same
           key; writing it twice from two surfaces is how a credential row ends
           up flapping between states that describe the same fact. The run row
           still carries it, so it is not silent. */
        fails.push({ fleet: c.fleet, text: `payouts ${c.fleet}: ${err}` });
        continue;
      }
      const { data } = await http(
        `${config.bolt.portalBase}/getPayouts`
          + `?language=en-us&version=FO.3.856&company_id=${c.companyId}&user_id=${c.userId}&brand=bolt`,
        { method: 'GET', headers: { authorization: `Bearer ${at}`, 'content-type': 'application/json' } });

      /* HTTP 200 IS NOT SUCCESS ON THIS HOST. Bolt answers 200 and puts the
         refusal in its own `code` field — the trap AUTH_CODES above exists
         for, and the one that let `data?.data?.orders || []` report a healthy
         empty window over 547 real trips for the life of the portal path. */
      if (Number(data?.code) !== 0) {
        const says = [data?.message, data?.error_hint && `hint=${data.error_hint}`,
          data?.code != null && `code=${data.code}`].filter(Boolean).join(' ') || 'no code in response';
        fails.push({ fleet: c.fleet, text: `payouts ${c.fleet}: ${says}` });
        if (AUTH_CODES.has(Number(data?.code))) {
          await noteCredential(pool, { provider: SRC, fleet: c.fleet, credential: credKey,
            state: 'invalid', surface: 'getPayouts', detail: says });
        }
        continue;
      }
      const list = Array.isArray(data?.data?.list) ? data.data.list : null;
      if (!list) {
        /* A 200 with code 0 and no list is a SHAPE change, not an empty
           account, and the two must not read alike. This is the exact failure
           the portal's order table had for a year: an array that was never
           there, read as zero rows. */
        fails.push({ fleet: c.fleet,
          text: `payouts ${c.fleet}: answered OK with no \`list\` array — has the portal renamed it? `
            + `top-level keys: ${Object.keys(data?.data || {}).slice(0, 8).join(', ') || 'none'}` });
        continue;
      }

      let dropped = 0;
      const rows = [];
      for (const p of list) {
        const row = payoutRow(p, c.fleet);
        if (!row) { dropped += 1; continue; }
        rows.push(row);
      }
      if (dropped) {
        log.warn(SRC, `payouts ${c.fleet}: ${dropped} rows had no usable finish date or amount`,
          { hint: 'a payout still in flight has no `finished` — this is expected for the newest row' });
      }
      const n = await upsertMany('platform_payout', rows, ['platform', 'fleet_id', 'payout_ext_id']);
      total += n;
      rowsByFleet.set(c.fleet, (rowsByFleet.get(c.fleet) || 0) + n);
      const days = new Set(rows.map((r) => r.paid_on));
      log.info(SRC, `payouts ${c.fleet}`, { rows: rows.length, distinct_days: days.size,
        earliest: rows.length ? [...days].sort()[0] : null,
        latest: rows.length ? [...days].sort().at(-1) : null });
      await noteCredential(pool, { provider: SRC, fleet: c.fleet, credential: credKey,
        state: 'ok', surface: 'getPayouts', detail: null });

      /* THE LEDGER, BECAUSE getPayouts IS LATE. Its own try: the payout
         register above has already been written, and a refused ledger must
         not turn a successful payout run into a failed one. */
      await pullBalance(c, at, fails);
    } catch (e) {
      const why = String(e && e.message ? e.message : e).slice(0, 200);
      log.error(SRC, `payouts ${c.fleet} failed`, { err: why });
      fails.push({ fleet: c.fleet, text: `payouts ${c.fleet}: ${why}` });
    }
  }
  return total;
}

/* Bolt's balance ledger, one Dubai day at a time, and its summary.
   ─────────────────────────────────────────────────────────────────────────
   THE DEFECT THIS EXISTS FOR. On 2026-09-23 the operator reported a Bolt payout
   on Monday 21 September. getPayouts did not list it: that register LAGS — the
   14 September payout was absent from it on the 16th and present by the 21st.
   getFleetBalanceDetails over the single day 2026-09-21 answered "Weekly
   payout" 1,275.14 for Ecosine and 619.18 for Egari; over 2026-09-14 it
   answered 2,490.95 and 832.25, EXACTLY what getPayouts later recorded for
   that date. So the ledger is the same money, reported on time.

   ONE DAY PER CALL, NOT A WINDOW. Over a window the ledger sums every payout
   in it into one line with no date. Per day it is dated by construction —
   the day asked about — which is the only way to know WHICH Monday a payout
   belongs to without inferring it from Bolt's habit. Ninety days is refused
   outright (25810 DATE_RANGE_TOO_BIG); one day is always answered.

   LEDGER_DAYS back, every run: bounded at eight small requests per fleet, and
   a day is re-read until it drops out of that range, so a line Bolt posts late
   is still caught. collected_at is not in the row, so upsertMany never touches
   it and it keeps the FIRST time a day was stored. */
async function pullBalance(c, at, fails) {
  const q = `?language=en-us&version=FO.3.856&company_id=${c.companyId}&user_id=${c.userId}&brand=bolt`;
  const headers = { authorization: `Bearer ${at}`, 'content-type': 'application/json' };
  const post = (path, body) => http(`${config.bolt.portalBase}/${path}${q}`,
    { method: 'POST', headers, body: JSON.stringify(body) });

  try {
    const { data } = await post('getFleetBalanceSummary', {});
    if (Number(data?.code) === 0 && data?.data) {
      const d = data.data;
      await upsertMany('platform_balance_now', [{
        platform: SRC, fleet_id: c.fleet,
        currency: String(d.currency || 'AED').toUpperCase(),
        current_balance: Number.isFinite(Number(d.current_balance)) ? Number(d.current_balance) : null,
        next_payout_on: nextPayoutOn(d.next_payout_date),
        checked_at: new Date(),
      }], ['platform', 'fleet_id']);
    } else {
      fails.push({ fleet: c.fleet, text: `balance summary ${c.fleet}: `
        + `${data?.message || 'no message'} code=${data?.code ?? 'none'}` });
    }
  } catch (e) {
    fails.push({ fleet: c.fleet, text: `balance summary ${c.fleet}: ${String(e?.message || e).slice(0, 160)}` });
  }

  const rows = [];
  let refused = 0;
  for (let back = LEDGER_DAYS - 1; back >= 0; back -= 1) {
    const day = dubaiIso(new Date(Date.now() - back * 864e5));
    try {
      const { data } = await post('getFleetBalanceDetails',
        { start_date: day, end_date: day, offset: 0, limit: 25 });
      /* HTTP 200 IS NOT SUCCESS ON THIS HOST — the code field is. */
      if (Number(data?.code) !== 0 || !data?.data) { refused += 1; continue; }
      const L = ledgerDay(data.data);
      if (!L) { refused += 1; continue; }
      rows.push(ledgerRow(SRC, c.fleet, day, L));
    } catch (e) {
      refused += 1;
      log.warn(SRC, `balance ${c.fleet} ${day} failed`, { err: String(e?.message || e).slice(0, 160) });
    }
  }
  /* A STORE FAILURE IS NAMED AS ONE, HERE. Unguarded, a throw from this
     write left pullBalance and was caught by the caller as a failure of the
     PAYOUT LIST — the run read "payouts ecosine: invalid input syntax for
     type json" on 2026-09-23 while getPayouts had answered and stored fine.
     The run must say which book failed and that it was read, not refused. */
  let stored = rows.length > 0;
  if (rows.length) {
    try {
      await upsertMany('platform_balance_day', rows, ['platform', 'fleet_id', 'day']);
    } catch (e) {
      stored = false;
      fails.push({ fleet: c.fleet, text: `balance ${c.fleet}: ${rows.length} days read from Bolt `
        + `but not stored: ${String(e?.message || e).slice(0, 160)}` });
    }
  }
  const paid = rows.filter((r) => r.payout !== null);
  log.info(SRC, `balance ${c.fleet}`, { days: rows.length, stored, refused,
    payouts: paid.map((r) => `${r.day}=${r.payout}`).join(' ') || 'none',
    unbalanced: rows.filter((r) => r.balances === false).map((r) => r.day).join(' ') || 'none' });
  if (refused) fails.push({ fleet: c.fleet, text: `balance ${c.fleet}: ${refused} of ${LEDGER_DAYS} days not answered` });
}

export async function collect({ from, to, mode }) {
  /* Every one of the four surfaces here — two fleets on the FI roster, two on
     the portal — could fail while this recorded status 'ok' with rows_written
     0, because only a thrown exception ever reached the catch. That is the
     same "the run reported success and wrote nothing" that hid a 299-day hole
     in the Uber trip history, and it is why Bolt has read as a healthy source
     for the life of the project while writing nothing at all.

     A surface that failed is named in the run now, so /api/status can say
     which half of Bolt is dark instead of showing a green tick over an empty
     table. */
  const fails = [];
  const chunks = [];
  const rowsByFleet = new Map();
  let roster = 0;
  let trips = 0;
  let payouts = 0;
  try {
    /* EACH SURFACE ON ITS OWN. The roster is a snapshot of who exists; the portal
       is every trip and every fare. They share nothing but this function, and a
       throw in the first used to skip the second entirely — so a rotated
       BOLT_CLIENT_SECRET, or one bad five minutes at oidc.bolt.eu, took the only
       surface carrying money down with the one carrying names. */
    try {
      roster = await pullFiRoster(from, to, fails, rowsByFleet);
    } catch (e) {
      const why = String(e && e.message ? e.message : e).slice(0, 200);
      log.error(SRC, 'FI roster failed', { err: why });
      fails.push({ fleet: null, text: `FI roster: ${why}` });
      /* Named, so the run does not report a fault against no credential at all.
         The roster's grant is BOLT_CLIENT_SECRET; the trips' is the portal
         refresh token, and only one of them just broke.

         ONLY WHEN THE FAILURE SAYS SOMETHING ABOUT THE CREDENTIAL, and this
         catch wraps the whole pull.
         ─────────────────────────────────────────────────────────────────
         Any throw reached it — a five-minute oidc.bolt.eu outage, an
         upsertMany that hit a database error, a mapper bug — and wrote
         'unknown' against BOLT_CLIENT_SECRET, which api/auth_routes.js scores
         'at-risk'. Nothing else in this codebase ever writes that credential
         name, so nothing could turn it green again: one bad tick pinned an
         amber row on the credential panel for ever, about a secret nothing had
         measured as bad. That is the "a state only something can clear" defect
         src/sources/fms.js and src/sources/yango.js were both fixed for, and
         this file's own comment forty lines up says it knows about it.

         saysAuth is the same test the portal branch below already applies. */
      if (saysAuth(why)) {
        await noteCredential(pool, { provider: SRC, fleet: '*', credential: 'BOLT_CLIENT_SECRET',
          state: 'unknown', surface: 'fiRoster', detail: why }).catch(() => {});
      }
    }

    try {
      trips = await pullPortalTrips(from, to, fails, chunks, rowsByFleet);
    } catch (e) {
      const why = String(e && e.message ? e.message : e).slice(0, 200);
      log.error(SRC, 'portal failed', { err: why });
      fails.push({ fleet: null, text: `portal: ${why}` });
    }

    /* THE SECOND TRIP SOURCE, AFTER THE PORTAL AND ON ITS OWN.
       ─────────────────────────────────────────────────────────────────────
       getFleetOrders on the fleet-integration client — the Bolt credential
       that never expires — over this same window (src/sources/bolt_orders.js
       carries the measurements and the rules). After the portal, because it
       fills the rows the portal has just written and stands in only for the
       instants the portal has not answered for, and the portal's harvest is
       what moves that mark. In its own try for the reason every surface here
       has one: neither half may take the other down. */
    let orders = null;
    try {
      /* No client configured is the roster's failure to report, once; a
         second copy per fleet from this pass would say nothing new. */
      if (config.bolt.clientId) {
        orders = await pullFiOrders(from, to, { fails, chunks, rowsByFleet, mint: fiToken,
          plates: await knownPlates().catch(() => null) });
      }
    } catch (e) {
      const why = String(e && e.message ? e.message : e).slice(0, 200);
      log.error(SRC, 'fleet-integration orders failed', { err: why });
      fails.push({ fleet: null, text: `fleet-integration orders: ${why}` });
    }
    /* WHICH SOURCE SERVED THE WINDOW, said on the run row. When the portal
       could not answer for a fleet, its failure is already the first thing
       that row says — "refresh token expired" — which on its own reads as
       "no Bolt trips", and that has stopped being true. So the same row now
       says who did serve them. Only then: on a run where the portal answered,
       a handful of orders newer than its answer becoming rows is the normal
       case and is not a fault to paint amber. */
    for (const c of config.bolt.companies) {
      const st = orders?.get(c.fleet);
      const mine = chunks.filter((ch) => ch.fleet === c.fleet);
      /* The portal fell short for this fleet when none of its windows
         answered (a dead or missing token returns before asking any) or one
         of them failed. Read off the windows, not off the failure texts. */
      const portalShort = !mine.some((ch) => ch.kind === PORTAL_KIND && !ch.error)
        || mine.some((ch) => ch.kind === PORTAL_KIND && ch.error);
      const ours = mine.filter((ch) => ch.kind === FI_KIND && !ch.error);
      if (!st || !portalShort || st.stop || st.failed || !ours.length) continue;
      const span = `${ours.map((ch) => ch.from).sort()[0]}..${ours.map((ch) => ch.to).sort().at(-1)}`;
      fails.push({ fleet: c.fleet, text: `fleet-integration getFleetOrders answered ${span}:`
        + ` ${st.inserted + st.refreshed} trip rows for instants the portal has not answered for`
        + ` (${st.inserted} new this run), ${st.enriched} portal rows matched` });
    }

    /* A THIRD SURFACE, and on its own for the same reason the first two are.
       The payout list is one GET per fleet for the whole history and takes no
       window, so it costs almost nothing — but it must not be able to take
       the trips down with it, and the trips must not be able to take it down.
       Run on EVERY mode, including the half-hourly incremental: the request
       is a single unwindowed read and a transfer that lands at 09:00 should
       not wait for the nightly pass to become visible. */
    try {
      payouts = await pullPayouts(fails, rowsByFleet);
    } catch (e) {
      const why = String(e && e.message ? e.message : e).slice(0, 200);
      log.error(SRC, 'payouts failed', { err: why });
      fails.push({ fleet: null, text: `payouts: ${why}` });
    }

    /* The windows go on the run. Bolt was the only chunking source whose windows
       never reached /api/status, so a harvest that lost fifteen of twenty-one
       months looked exactly like one that lost none — and the roster's row count
       was enough to make a completely dark trip harvest read 'partial'. logRun
       derives the honest status from these: all-failed is 'error', not 'partial'. */
    /* A FLOOR, not a verdict. logRun reads the chunks and can only make this
       WORSE — some windows failed is 'partial', all of them is 'error'
       (src/db.js). But the portal's windows know nothing about the FI roster,
       and passing nothing here let a run whose roster half was refused outright
       report 'ok' because every window the portal DID answer answered. Measured
       on production straight after the deploy: incremental, status ok, with
       "FI roster ecosine: BOLT_CLIENT_ID is not entitled" sitting in its own
       error column. A surface that failed has to reach the status the page
       paints, which is the whole reason this file records surfaces at all. */
    /* ONE RUN ROW PER FLEET, because a run row is what the pages read as a
       verdict about a business.
       ─────────────────────────────────────────────────────────────────────
       This wrote a single row with fleet_id null carrying every surface's
       failures joined together, and /api/platforms then printed it against
       both fleet rows. Measured on production 2026-09-09:

         bolt/ecosine  partial  "FI roster ecosine: BOLT_CLIENT_ID is not
                                 entitled to company_id 142868 …"
         bolt/egari    partial  "FI roster ecosine: BOLT_CLIENT_ID is not
                                 entitled to company_id 142868 …"

       Egari's row states an ECOSINE failure, and Egari's own roster reads
       company 142897 without complaint — the message says so in its own second
       sentence. An operator who had just pasted a fresh Egari-side credential
       read that as their paste being rejected, and went looking for a fault
       that was not there. A misattributed error costs more than a missing one.

       Every failure this file records already knows its fleet — the portal
       loop has `c` in scope at each push and the FI refusal is built per
       company — so the split is a grouping, not a guess. api/channels_sql.js
       was fixed at the same time to look health up per fleet; that fix can
       only be as good as what this writes, and until now this wrote one row
       for two businesses.

       A failure with NO fleet is a genuine one: the two catches around the
       whole of each pull fire before any company is reached, so neither fleet
       was collected and both rows must say so. Those ride with every fleet
       rather than being dropped or parked on an arbitrary one. */
    const shared = fails.filter((f) => f.fleet == null).map((f) => f.text);
    for (const c of config.bolt.companies) {
      const mine = [...fails.filter((f) => f.fleet === c.fleet).map((f) => f.text), ...shared];
      const rows = rowsByFleet.get(c.fleet) || 0;
      const ours = chunks.filter((ch) => ch.fleet === c.fleet);
      /* The same FLOOR as before, per fleet — see the note below. */
      const status = mine.length === 0 ? 'ok' : (rows > 0 ? 'partial' : 'error');
      await logRun({ source: SRC, fleet_id: c.fleet, mode, window_start: from, window_end: to,
        status,
        ...(ours.length ? { chunks: ours } : {}),
        rows_written: rows,
        error: mine.length ? mine.join('; ').slice(0, 500) : null });
    }
    const failedChunks = chunks.filter((c) => c.error).length;
    const fi = orders ? [...orders.values()] : [];
    log[fails.length ? 'warn' : 'info'](SRC, 'done',
      { roster, trips, payouts,
        fi_orders: fi.reduce((a, s) => a + s.orders, 0) || undefined,
        fi_stand_ins: fi.reduce((a, s) => a + s.inserted + s.refreshed, 0) || undefined,
        windows: chunks.length || undefined,
        failed_windows: failedChunks || undefined, failed: fails.length || undefined });
  } catch (e) {
    /* Both surfaces are guarded above, so nothing ordinary reaches here — this
       is the run row's own write, or something between them. It stays because a
       source that throws WITHOUT a collection_run row does not show as broken
       on the status page: it disappears from it, which is the one failure mode
       worse than being broken. */
    /* Per fleet here too. This catch fires for the run row's own write or for
       something between the two surfaces — neither fleet finished, so both say
       so rather than one of them silently having no row at all, which is the
       failure mode this whole block exists to prevent. */
    for (const c of config.bolt.companies) {
      await logRun({ source: SRC, fleet_id: c.fleet, mode, window_start: from, window_end: to,
        status: 'error', rows_written: rowsByFleet.get(c.fleet) || 0,
        error: [String(e), ...fails.filter((f) => f.fleet == null || f.fleet === c.fleet)
          .map((f) => f.text)].join('; ').slice(0, 500) });
    }
    log.error(SRC, 'failed', { err: String(e) });
  }
}
