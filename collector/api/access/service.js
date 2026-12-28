/* The access store: people, sessions, grants, teams, links, requests, devices.
   ─────────────────────────────────────────────────────────────────────────
   Every function takes `db` first — the pool in production, a pglite handle or
   a local Postgres in the tests — and nothing here reads a request. The HTTP
   surface is api/access/routes.js; the decision is api/access/principal.js.

   CACHING. A session is looked up on every request, and its grants change
   rarely, so the resolved caller is held in memory for a short while. Any
   change to a grant, team, role, person or session bumps `accessVersion`, and
   an entry from an older version is recomputed: a revoked grant takes effect
   on the very next request, not after the cache ages out. */
import { computeAccess } from './principal.js';
import { hashPassword, verifyPassword, needsRehash, newToken, tokenHash, newNumericCode, codeHmac, safeEqual } from './crypto.js';
import { appendAudit } from './audit.js';
import { ROLE, CLASS_CODES } from '../public/access_model.js';
import { uaeMobile } from '../../src/smsala.js';

export const DEFAULTS = Object.freeze({
  mode: 'open',            // 'open' = sign-in available, not yet required; 'enforced' = required
  mfa: 'admins',           // 'admins' (Owner, Access admin) | 'writers' | 'none'
  cash_stepup_aed: 10000,  // re-confirm identity above this amount on a single cash entry
  idle_minutes: 720,       // 12 h without a request ends a session
  session_days: 7,         // absolute lifetime of a session
  single_owner_delay_hours: 24, // a sensitive grant by the only Owner waits this long once sign-in is required
  /* The two driver messages by SMS. On from the first night: the operator's
     ruling, 2026-09-28 ("live immediately"), with this switch as the brake. */
  sms_cash: 'on',          // 05:00 Dubai: "Please deposit AED X of cash you received yesterday…"
  sms_trip: 'on',          // an unexplained journey: "Please Register your trip from X to Y - z km…"
  /* The receipt texted to a driver when a cash hand-in is recorded
     (src/cash_receipt_sms.js). OFF until the operator decides (D5,
     docs/WHERE-THE-MONEY-PLAN.md): every message costs money. */
  sms_receipt: 'off',      // "FleetMirror: we received AED X of cash from you on 24 Dec. Thank you."
  /* Texts a person writes (api/text_routes.js, RUN 2026-12-28). On, with this
     switch as the brake: off also stops the ones waiting for 07:00. */
  sms_person: 'on',
  /* The 13:00 / 18:00 goal texts (src/target_sms.js). Dry run first, by the
     operator's ruling of 2026-10-06: 'dry' decides and records, sends nothing. */
  sms_target: 'dry',       // 'off' | 'dry' | 'on'
  /* The 08:00 low-trips email (src/low_trips_email.js): an active driver who
     completed fewer than this many trips yesterday is listed. The operator,
     2026-09-30: "This number of trips will change so we should be able to set
     it up in admin panel". */
  low_trips_min: 10,
  /* The public list of drivers another site reads (api/public_api_routes.js):
     on by the operator's ruling of 2026-12-16. Off answers 404 with a reason. */
  public_drivers: 'on',    // 'on' | 'off'
  /* Passkeys and single sign-on (api/access/signin_methods.js): OFF until
     the Owner turns them on — ULM-DESIGN §14 decision 3 is the Owner's. The
     provider's address and secret are never here: they are environment
     variables (OIDC_*), which a page cannot rewrite. */
  passkeys: 'off',         // 'off' | 'on'
  sso: 'off',              // 'off' | 'on'
  sso_provision: 'off',    // 'on' = a verified address on an allowed domain with no account gets one (with no access)
  sso_domains: [],         // the email domains single sign-on accepts, e.g. ['example.com']
});

let accessVersion = 1;
export const bumpAccess = () => { accessVersion += 1; };
export const currentAccessVersion = () => accessVersion;

const num = (v) => (v == null ? null : Number(v));
/* THE SIGN-IN NAME: an e-mail address or a UAE mobile (ULM-DESIGN §17.2 point 3).
   ─────────────────────────────────────────────────────────────────────────
   Dispatchers and the cash desk often have no company mailbox, and all of them
   have a phone. A mobile is kept in the e-mail column as +9715XXXXXXXX however
   it was typed (050 123 4567, 00971…, +971 50…), so one unique index still says
   that a name belongs to one account. Everything that looks a person up by what
   they typed goes through normEmail(), so the login, the throttle and the reset
   all mean the same person. */
export const mobileName = (raw) => {
  const s = String(raw ?? '').trim();
  const d = s && !s.includes('@') ? uaeMobile(s) : null;
  return d ? `+${d}` : null;
};
export const normEmail = (e) => mobileName(e) || String(e || '').trim().toLowerCase();
export const validEmail = (e) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(e || '').trim());
export const isMobileName = (name) => /^\+9715\d{8}$/.test(String(name || ''));
/** { name, kind: 'email' | 'mobile' }, or null when it is neither. */
export function signInName(raw) {
  const m = mobileName(raw);
  if (m) return { name: m, kind: 'mobile' };
  return validEmail(raw) ? { name: String(raw).trim(), kind: 'email' } : null;
}
/* WHO DID IT, as written into records and the audit log. An e-mail account
   writes its address, as it always has. A mobile account must not write the
   person's number into every record a clerk can open, and must not write a name
   that can be changed afterwards: "a second person must approve it" compares
   these words (api/car_routes.js, api/month_close.js), and a person who could
   rename themselves would become that second person. So it writes record_name:
   the name they had at their first sign-in and the number of the account, fixed
   from then on. */
export const recordName = (u) => (!u ? null : isMobileName(u.email)
  ? (u.record_name || `account ${u.id}`) : String(u.email || ''));
/* What a screen shows for a person: the name, else how they sign in. Another
   reader is not shown a whole mobile. */
export const shownName = (u) => String(u?.name || '').trim()
  || (isMobileName(u?.email) ? `Mobile ending ${String(u.email).slice(-4)}` : String(u?.email || ''));

/* ── config ─────────────────────────────────────────────────────────── */
let cfgCache = null; let cfgAt = 0;
export async function getConfig(db, { fresh = false } = {}) {
  if (!fresh && cfgCache && Date.now() - cfgAt < 5000) return cfgCache;
  const { rows } = await db.query('SELECT key, value FROM access_config');
  const out = { ...DEFAULTS };
  for (const r of rows) out[r.key] = r.value;
  /* The environment may pin the mode (tests, and a break-glass on the
     platform). It can only ever make sign-in REQUIRED, never lift it. */
  if (process.env.ACCESS_MODE === 'enforced') out.mode = 'enforced';
  cfgCache = out; cfgAt = Date.now();
  return out;
}
export async function setConfig(db, key, value, by) {
  if (!(key in DEFAULTS)) throw new Error(`unknown access setting ${key}`);
  await db.query(
    `INSERT INTO access_config (key, value, updated_by, updated_at) VALUES ($1, $2, $3, now())
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_by = EXCLUDED.updated_by, updated_at = now()`,
    [key, JSON.stringify(value), by ?? null]);
  cfgCache = null;
}

/* ── fleets ─────────────────────────────────────────────────────────── */
let fleetCache = null; let fleetAt = 0;
export async function allFleets(db) {
  if (fleetCache && Date.now() - fleetAt < 60_000) return fleetCache;
  /* The NAME only when the platforms gave it (basis 'brand') or an admin
     chose it from their words ('chosen'). Before the first discovery run
     fleet.name is what schema.sql typed; a fleet no platform names says
     "Unnamed fleet — …" — neither is a name to print in every masthead, so
     the pages fall back to the fleet's own id (access.js fleetLabel), and the
     Fleet names page says why. name_basis is read defensively: a database
     from before v87 has no such column. */
  const { rows } = await db.query('SELECT to_jsonb(f) AS f FROM fleet f ORDER BY f.id');
  fleetCache = rows.map(({ f }) => ({ id: f.id,
    name: ['brand', 'chosen'].includes(f.name_basis) ? f.name : null, basis: f.name_basis ?? null }));
  fleetAt = Date.now();
  return fleetCache;
}
export const resetFleetCache = () => { fleetCache = null; };

/* ── people ─────────────────────────────────────────────────────────── */
const USER_COLS = `id, email, email_norm, name, status, must_change_password, totp_enabled,
  failed_logins, locked_until, password_changed_at, last_login_at, last_seen_at, prefs,
  suspended_reason, created_at, created_by, offboarded_at, to_jsonb(access_user) ->> 'record_name' AS record_name`;
const userOut = (r) => (r ? { ...r, id: num(r.id), created_by: num(r.created_by) } : null);

export async function getUser(db, id) {
  const { rows } = await db.query(`SELECT ${USER_COLS} FROM access_user WHERE id = $1`, [id]);
  return userOut(rows[0]);
}
export async function getUserByEmail(db, email) {
  const { rows } = await db.query(
    `SELECT ${USER_COLS}, password_hash, totp_secret, totp_last_step, recovery_codes
       FROM access_user WHERE email_norm = $1`, [normEmail(email)]);
  return rows[0] ? { ...userOut(rows[0]), password_hash: rows[0].password_hash,
    totp_secret: rows[0].totp_secret, totp_last_step: rows[0].totp_last_step,
    recovery_codes: rows[0].recovery_codes } : null;
}
export async function getUserSecrets(db, id) {
  const { rows } = await db.query(
    `SELECT id, email, name, status, locked_until, password_hash, must_change_password, totp_secret, totp_enabled, totp_last_step, recovery_codes,
            to_jsonb(access_user) ->> 'totp_next_secret' AS totp_next_secret,
            (to_jsonb(access_user) ->> 'totp_next_at')::timestamptz AS totp_next_at
       FROM access_user WHERE id = $1`, [id]);
  return rows[0] ? { ...rows[0], id: num(rows[0].id) } : null;
}
export async function listUsers(db) {
  const { rows } = await db.query(`SELECT ${USER_COLS} FROM access_user ORDER BY lower(name), email_norm`);
  return rows.map(userOut);
}
export async function createUser(db, { email, name = '', status = 'invited', passwordHash = null,
  mustChange = false, createdBy = null }) {
  const { rows } = await db.query(
    `INSERT INTO access_user (email, email_norm, name, status, password_hash, must_change_password,
       password_changed_at, created_by)
     VALUES ($1, $2, $3, $4, $5, $6, CASE WHEN $5::text IS NULL THEN NULL ELSE now() END, $7)
     RETURNING ${USER_COLS}`,
    [mobileName(email) || String(email).trim(), normEmail(email), String(name || '').trim(), status, passwordHash, mustChange, createdBy]);
  bumpAccess();
  return userOut(rows[0]);
}
export async function updateUser(db, id, patch) {
  const allowed = ['name', 'status', 'must_change_password', 'suspended_reason', 'prefs', 'offboarded_at'];
  const sets = []; const vals = [];
  for (const [k, v] of Object.entries(patch)) {
    if (!allowed.includes(k)) continue;
    vals.push(k === 'prefs' ? JSON.stringify(v) : v);
    sets.push(`${k} = $${vals.length}`);
  }
  if (!sets.length) return getUser(db, id);
  vals.push(id);
  const { rows } = await db.query(
    `UPDATE access_user SET ${sets.join(', ')} WHERE id = $${vals.length} RETURNING ${USER_COLS}`, vals);
  bumpAccess();
  return userOut(rows[0]);
}
/* A person's name as they or an admin typed it: no line breaks or control marks,
   and something to read. '' when there is nothing. */
export const cleanName = (raw) => {
  const n = String(raw ?? '').replace(/[\u0000-\u001f\u007f<>]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120);
  return /\p{L}/u.test(n) ? n : '';
};
/* Two-step off, with everything that belongs to it. */
export async function clearTwoStep(db, id) {
  await db.query(
    `UPDATE access_user SET totp_enabled = false, totp_secret = NULL, totp_last_step = NULL, recovery_codes = '{}',
            totp_next_secret = NULL, totp_next_at = NULL, codes_kept_at = NULL WHERE id = $1`, [id]);
  bumpAccess();
}
export async function setPassword(db, id, plain, { mustChange = false } = {}) {
  await db.query(
    `UPDATE access_user SET password_hash = $2, must_change_password = $3, password_changed_at = now(),
       failed_logins = 0, locked_until = NULL,
       status = CASE WHEN status = 'invited' THEN 'active' ELSE status END
     WHERE id = $1`, [id, hashPassword(plain), mustChange]);
  /* Every link still open for this person is over: the password they lead to
     has just been chosen. */
  await endLinks(db, id);
  bumpAccess();
}

/* Sign-in bookkeeping. Five wrong passwords lock the account for fifteen
   minutes; the lock is per account so an attacker cannot spray one password
   across every address without each of them locking in turn. */
/* Fifty, not five: the per-address, per-device throttle in routes.js stops
   one guesser after five; this closes the account only against a spread-out
   attack, so a stranger cannot lock the Owner out (security review,
   2026-09-28). */
export const LOCK_AFTER = 50;
export const LOCK_MINUTES = 15;
export async function recordFailure(db, id) {
  /* A lock that has run out starts the count again. It never went down before a
     sign-in, so after fifty in all, one wrong password every fifteen minutes from
     anybody kept the account closed (review, 2026-12-28). */
  const { rows } = await db.query(
    `UPDATE access_user u SET failed_logins = n.v,
       locked_until = CASE WHEN n.v >= $2 THEN now() + ($3 || ' minutes')::interval END
       FROM (SELECT id, CASE WHEN locked_until <= now() THEN 1 ELSE failed_logins + 1 END AS v FROM access_user WHERE id = $1 FOR UPDATE) n
     WHERE u.id = n.id RETURNING u.failed_logins, u.locked_until`, [id, LOCK_AFTER, String(LOCK_MINUTES)]);
  return rows[0];
}
export async function recordSuccess(db, id, plain, storedHash) {
  await db.query(
    `UPDATE access_user SET failed_logins = 0, locked_until = NULL, last_login_at = now(), last_seen_at = now()
     WHERE id = $1`, [id]);
  /* The words this person is recorded by, once (recordName above). */
  await db.query(
    `UPDATE access_user SET record_name = COALESCE(NULLIF(btrim(name), ''), 'No name') || ' (account ' || id || ')'
      WHERE id = $1 AND record_name IS NULL AND email_norm LIKE '+%'`, [id]);
  if (plain && needsRehash(storedHash)) {
    await db.query('UPDATE access_user SET password_hash = $2 WHERE id = $1', [id, hashPassword(plain)]);
  }
}
export { verifyPassword };

/* ── roles ──────────────────────────────────────────────────────────── */
export async function customRoles(db) {
  const { rows } = await db.query(
    'SELECT code, name, description, based_on, levels, caps, created_at, created_by FROM access_role WHERE archived_at IS NULL ORDER BY name');
  return Object.fromEntries(rows.map((r) => [r.code, {
    code: r.code, name: r.name, desc: r.description, basedOn: r.based_on,
    levels: r.levels || {}, caps: r.caps || [], custom: true, created_by: num(r.created_by),
  }]));
}
export async function roleByCode(db, code) {
  return ROLE[code] || (await customRoles(db))[code] || null;
}
export async function createRole(db, { code, name, description = '', basedOn = null, levels, caps, by }) {
  const clean = Object.fromEntries(Object.entries(levels || {})
    .filter(([c, l]) => CLASS_CODES.includes(c) && ['F', 'M', 'A'].includes(l)));
  await db.query(
    `INSERT INTO access_role (code, name, description, based_on, levels, caps, created_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [code, name, description, basedOn, JSON.stringify(clean), caps || [], by ?? null]);
  bumpAccess();
}

/* ── grants ─────────────────────────────────────────────────────────── */
const grantOut = (r) => ({ ...r, id: num(r.id), user_id: num(r.user_id), team_id: num(r.team_id),
  granted_by: num(r.granted_by), approved_by: num(r.approved_by), revoked_by: num(r.revoked_by) });

/* The grants that confer anything right now: active, started, not ended —
   given to the person directly or to a team they are in. */
export async function effectiveGrants(db, userId) {
  const { rows } = await db.query(
    `SELECT g.* FROM access_grant g
      WHERE g.status = 'active' AND g.effective_at <= now()
        AND (g.expires_at IS NULL OR g.expires_at > now())
        AND (g.user_id = $1 OR g.team_id IN (
              SELECT m.team_id FROM access_team_member m JOIN access_team t ON t.id = m.team_id
               WHERE m.user_id = $1 AND t.archived_at IS NULL))`, [userId]);
  return rows.map(grantOut);
}
/* Everything a person holds OR IS WAITING FOR: active grants whether or not
   they have taken effect yet, and pending ones, directly and through teams.
   The account actions (reset, two-step reset, reinstate…) measure the target
   against the manager's own ceiling with this, not with effectiveGrants: a
   grant that waits for an Owner's approval is access the account will have,
   and taking the account over before the approval would collect it
   (security review, 2026-09-28). */
export async function heldOrWaiting(db, userId) {
  const { rows } = await db.query(
    `SELECT g.* FROM access_grant g
      WHERE g.status IN ('active', 'pending')
        AND (g.expires_at IS NULL OR g.expires_at > now())
        AND (g.user_id = $1 OR g.team_id IN (
              SELECT m.team_id FROM access_team_member m JOIN access_team t ON t.id = m.team_id
               WHERE m.user_id = $1 AND t.archived_at IS NULL
              UNION SELECT j.team_id FROM access_team_join j WHERE j.user_id = $1 AND j.status IN ('pending', 'waiting')))`, [userId]);
  return rows.map(grantOut);
}
export async function listGrants(db, { userId = null, teamId = null, statuses = ['active', 'pending'] } = {}) {
  const { rows } = await db.query(
    `SELECT * FROM access_grant
      WHERE status = ANY($3::text[])
        AND ($1::bigint IS NULL OR user_id = $1) AND ($2::bigint IS NULL OR team_id = $2)
      ORDER BY created_at DESC`, [userId, teamId, statuses]);
  return rows.map(grantOut);
}
export async function getGrant(db, id) {
  const { rows } = await db.query('SELECT * FROM access_grant WHERE id = $1', [id]);
  return rows[0] ? grantOut(rows[0]) : null;
}
export async function createGrant(db, { userId = null, teamId = null, roleCode, fleets = null,
  expiresAt = null, effectiveAt = null, status = 'active', reason = '', by = null }) {
  const { rows } = await db.query(
    `INSERT INTO access_grant (user_id, team_id, role_code, fleets, expires_at, effective_at, status, reason, granted_by)
     VALUES ($1, $2, $3, $4, $5, COALESCE($6::timestamptz, now()), $7, $8, $9) RETURNING *`,
    [userId, teamId, roleCode, fleets && fleets.length ? fleets : null, expiresAt, effectiveAt, status, reason, by]);
  bumpAccess();
  return grantOut(rows[0]);
}
export async function approveGrant(db, id, by) {
  const { rows } = await db.query(
    `UPDATE access_grant SET status = 'active', approved_by = $2, approved_at = now(),
       effective_at = GREATEST(effective_at, now())
     WHERE id = $1 AND status = 'pending' RETURNING *`, [id, by]);
  bumpAccess();
  return rows[0] ? grantOut(rows[0]) : null;
}
export async function endGrant(db, id, by, status = 'revoked') {
  const { rows } = await db.query(
    `UPDATE access_grant SET status = $3, revoked_by = $2, revoked_at = now()
     WHERE id = $1 AND status IN ('active', 'pending') RETURNING *`, [id, by, status]);
  bumpAccess();
  return rows[0] ? grantOut(rows[0]) : null;
}
/* THE OWNER ROLE IS HELD BY A PERSON, FOR GOOD. Not by a team (activeOwners below
   reads a person's own roles, so somebody who is an Owner through a team could be
   suspended by an Access admin) and not until a date: a second Owner "until 31
   January" lets the first be removed, and in February the company has none
   (review, 2026-12-28). A sentence when it is asked, else null. */
export const ownerRule = (role, { expires = null, team = null } = {}) => (role?.code !== 'OWN' ? null
  : team ? 'The Owner role is given to a person, not to a team.'
    : expires ? 'The Owner role has no end date. Another Owner can take it away on the day.' : null);

/* COUNTING THE OWNERS AND THEN REMOVING ONE is one step, never two at once: two
   Owners who suspended each other in the same second both read "there are two"
   and left none, and with no Owner every way back refuses (review, 2026-12-28).
   One copy of the API runs (deploy/app-spec.redacted.yaml), so a queue here is
   enough. Never call one of these from inside another. */
let ownerQueue = Promise.resolve();
export const ownersOneAtATime = (work) => { const run = ownerQueue.then(work, work); ownerQueue = run.catch(() => {}); return run; };

/* Owners who hold the role directly and are active — the people a sensitive
   grant must be approved by. */
export async function activeOwners(db) {
  const { rows } = await db.query(
    `SELECT DISTINCT u.id, u.email, u.name FROM access_user u
       JOIN access_grant g ON g.user_id = u.id
      WHERE g.role_code = 'OWN' AND g.status = 'active' AND g.effective_at <= now()
        AND (g.expires_at IS NULL OR g.expires_at > now()) AND u.status = 'active'`);
  return rows.map((r) => ({ ...r, id: num(r.id) }));
}

/* ── teams ──────────────────────────────────────────────────────────── */
export async function listTeams(db) {
  const { rows } = await db.query(
    `SELECT t.*, COALESCE(array_agg(m.user_id) FILTER (WHERE m.user_id IS NOT NULL), '{}') AS members
       FROM access_team t LEFT JOIN access_team_member m ON m.team_id = t.id
      WHERE t.archived_at IS NULL GROUP BY t.id ORDER BY lower(t.name)`);
  return rows.map((r) => ({ ...r, id: num(r.id), lead_user_id: num(r.lead_user_id),
    members: (r.members || []).map(Number) }));
}
export async function createTeam(db, { name, description = '', leadUserId = null, by = null }) {
  const { rows } = await db.query(
    `INSERT INTO access_team (name, name_norm, description, lead_user_id, created_by)
     VALUES ($1, lower(trim($1)), $2, $3, $4) RETURNING *`, [String(name).trim(), description, leadUserId, by]);
  bumpAccess();
  return { ...rows[0], id: num(rows[0].id) };
}
export async function updateTeam(db, id, { name, description, leadUserId, archived }) {
  await db.query(
    `UPDATE access_team SET
       name = COALESCE($2, name), name_norm = COALESCE(lower(trim($2)), name_norm),
       description = COALESCE($3, description),
       lead_user_id = CASE WHEN $4::boolean THEN $5 ELSE lead_user_id END,
       archived_at = CASE WHEN $6::boolean THEN now() ELSE archived_at END
     WHERE id = $1`,
    [id, name ?? null, description ?? null, leadUserId !== undefined, leadUserId ?? null, Boolean(archived)]);
  bumpAccess();
}
export async function setMember(db, teamId, userId, on, by = null) {
  if (on) {
    await db.query(
      `INSERT INTO access_team_member (team_id, user_id, added_by) VALUES ($1, $2, $3)
       ON CONFLICT DO NOTHING`, [teamId, userId, by]);
  } else {
    await db.query('DELETE FROM access_team_member WHERE team_id = $1 AND user_id = $2', [teamId, userId]);
  }
  bumpAccess();
}
export async function teamsOf(db, userId) {
  const { rows } = await db.query(
    `SELECT t.id, t.name, t.lead_user_id FROM access_team t JOIN access_team_member m ON m.team_id = t.id
      WHERE m.user_id = $1 AND t.archived_at IS NULL ORDER BY t.name`, [userId]);
  return rows.map((r) => ({ id: num(r.id), name: r.name, lead: num(r.lead_user_id) === Number(userId) }));
}

/* ── sessions ───────────────────────────────────────────────────────── */
/* A PHONE STAYS SIGNED IN (ULM-DESIGN §17.2 point 4). 12 hours without use and
   7 days at most is right for an office computer that several people use, and
   signed everybody out of the app on their own phone every night (the audit of
   2026-12-28). A phone session ends 30 days after it was LAST USED: the end moves
   on with every use, and no day comes that ends it while it is used. People who
   manage access or the platforms' logins get 7 days, and it is asked again on
   every request (phoneIdleMinutes below, middleware.js): somebody made an Owner
   while signed in on a phone does not keep the 30. */
export const PHONE_DAYS = 30;
export const PHONE_DAYS_ADMIN = 7;
const SHORT_ROLES = new Set(['OWN', 'ACC', 'CON']);
export const phoneIdleMinutes = (grants, caps = []) => 1440
  * ((grants || []).some((g) => SHORT_ROLES.has(g.role_code)) || caps.includes('access.manage') || caps.includes('credentials.write')
    ? PHONE_DAYS_ADMIN : PHONE_DAYS);
export async function createSession(db, { userId = null, deviceId = null, kind = 'browser', ip = null, ua = null,
  mfaOk = false, stepup = false, phone = false, cfg }) {
  const token = newToken();
  const days = Number(cfg?.session_days || DEFAULTS.session_days);
  const idle = phone ? phoneIdleMinutes(await effectiveGrants(db, userId)) : Number(cfg?.idle_minutes || DEFAULTS.idle_minutes);
  const life = phone ? idle : days * 1440;
  await db.query(
    `INSERT INTO access_session (id, user_id, device_id, kind, expires_at, idle_minutes, ip, ua, mfa_ok, stepup_at, phone)
     VALUES ($1, $2, $3, $4, now() + ($5 || ' minutes')::interval, $6, $7, $8, $9, CASE WHEN $10::boolean THEN now() END, $11)`,
    [tokenHash(token), userId, deviceId, kind, String(life), idle, ip, ua ? String(ua).slice(0, 300) : null, mfaOk, stepup, phone]);
  return { token, maxAgeSeconds: life * 60 };
}
/* The live session for a token, or null. Expired by its absolute end, by
   idleness, or by revocation — each is simply "not signed in". */
export async function sessionForToken(db, token) {
  if (!token) return null;
  const { rows } = await db.query(
    `SELECT s.*, (s.last_seen_at + (s.idle_minutes || ' minutes')::interval) AS idle_until
       FROM access_session s WHERE s.id = $1`, [tokenHash(token)]);
  const s = rows[0];
  if (!s || s.revoked_at) return null;
  const now = Date.now();
  if (new Date(s.expires_at).getTime() <= now) return null;
  if (s.kind === 'browser' && new Date(s.idle_until).getTime() <= now) return null;
  return { ...s, user_id: num(s.user_id), device_id: num(s.device_id) };
}
export async function touchSession(db, id) {
  await db.query(
    `UPDATE access_session SET last_seen_at = now(),
            expires_at = CASE WHEN phone THEN now() + (idle_minutes || ' minutes')::interval ELSE expires_at END
      WHERE id = $1 AND last_seen_at < now() - interval '1 minute'`, [id]);
}
/* A phone session whose person now holds a role that keeps 7 days: shortened,
   or ended when it has already been longer than that since it was used. */
export async function holdPhoneTo(db, s, idleMinutes) {
  if (!s.phone || s.idle_minutes <= idleMinutes) return s;
  if (new Date(s.last_seen_at).getTime() + idleMinutes * 60_000 <= Date.now()) {
    await revokeSession(db, s.id, 'not used for the days this role allows');
    return null;
  }
  const { rows: [r] } = await db.query(
    `UPDATE access_session SET idle_minutes = $2::int, expires_at = LEAST(expires_at, last_seen_at + make_interval(mins => $2::int))
      WHERE id = $1 RETURNING idle_minutes, expires_at`, [s.id, idleMinutes]);
  return r ? { ...s, idle_minutes: r.idle_minutes, expires_at: r.expires_at } : s;
}
export async function patchSession(db, id, { stepup = false, mfaOk = null, viewAs, viewAsFleet = null } = {}) {
  await db.query(
    `UPDATE access_session SET
       stepup_at = CASE WHEN $2::boolean THEN now() ELSE stepup_at END,
       mfa_ok = COALESCE($3, mfa_ok),
       view_as = CASE WHEN $4::boolean THEN $5 ELSE view_as END
     WHERE id = $1`, [id, stepup, mfaOk, viewAs !== undefined, viewAs ?? null]);
  /* The one fleet of a preview (v193), apart: where that column was refused, a preview of every fleet still works. */
  if (viewAs !== undefined) {
    await db.query('UPDATE access_session SET view_as_fleet = $2 WHERE id = $1', [id, viewAsFleet])
      .catch((e) => { if (e?.code !== '42703' || viewAsFleet) throw e; });
  }
  bumpAccess();
}
export async function revokeSession(db, id, reason = 'signed out') {
  await db.query(
    `UPDATE access_session SET revoked_at = now(), revoked_reason = $2 WHERE id = $1 AND revoked_at IS NULL`, [id, reason]);
  bumpAccess();
}
export async function revokeUserSessions(db, userId, reason, { except = null } = {}) {
  const { rowCount } = await db.query(
    `UPDATE access_session SET revoked_at = now(), revoked_reason = $2
      WHERE user_id = $1 AND revoked_at IS NULL AND ($3::text IS NULL OR id <> $3)`, [userId, reason, except]);
  bumpAccess();
  return rowCount;
}
/* Only sessions that still open something: one that ended because nobody used
   it was listed as signed in until its last day. */
export async function listSessions(db, userId) {
  const { rows } = await db.query(
    `SELECT id, kind, created_at, last_seen_at, expires_at, ip, ua, view_as, phone, idle_minutes,
            LEAST(expires_at, last_seen_at + (idle_minutes || ' minutes')::interval) AS ends_at FROM access_session
      WHERE user_id = $1 AND revoked_at IS NULL AND expires_at > now()
        AND (kind <> 'browser' OR last_seen_at + (idle_minutes || ' minutes')::interval > now())
      ORDER BY last_seen_at DESC`, [userId]);
  /* The id is the token's hash; the first eight characters are enough to
     name one to revoke and reveal nothing usable. */
  return rows.map((r) => ({ ...r, id: r.id.slice(0, 12) }));
}

/* ── one-time links (invite, reset) ─────────────────────────────────── */
/* `keepOlder`: a link somebody asked for on the sign-in page. A stranger can
   ask in anybody's name, and must not be able to end the invitation that is
   already in that person's mailbox; the first one used ends the rest. */
export async function createLink(db, userId, purpose, by, hours, { rescue = false, keepOlder = false } = {}) {
  const token = newToken();
  if (!keepOlder) await endLinks(db, userId, { purpose });
  await db.query(
    `INSERT INTO access_link (token_hash, user_id, purpose, expires_at, created_by, rescue)
     VALUES ($1, $2, $3, now() + ($4 || ' hours')::interval, $5, $6)`,
    [tokenHash(token), userId, purpose, String(hours), by, rescue]);
  return token;
}
/* Links that a newer one, or a password now set, puts out of use. */
export async function endLinks(db, userId, { purpose = null, except = null } = {}) {
  await db.query(
    `UPDATE access_link SET used_at = now(), replaced_at = now()
      WHERE user_id = $1 AND used_at IS NULL AND ($2::text IS NULL OR purpose = $2) AND ($3::text IS NULL OR token_hash <> $3)`,
    [userId, purpose, except]);
}
/* WHAT IS TRUE ABOUT A LINK (the audit of 2026-12-28: an invitation tapped
   again the next day said "ask for a new one" to a person who only had to sign
   in). `state` is one of
     live       it opens the account
     used       this person has set a password with it
     replaced   a newer one was sent, or the account got its password another way
     ended      its time ran out: `expires_at`
     closed     the account is suspended or has been closed
   and null for a token we never made. All of it is told only to somebody who
   holds the token, 32 random bytes that were sent to the person: a stranger has
   nothing to ask with. */
export async function linkState(db, token) {
  const { rows } = await db.query(
    `SELECT l.*, u.email, u.name, u.status, u.password_changed_at, u.totp_enabled, m.name AS made_by_name, m.status AS made_by_status
       FROM access_link l JOIN access_user u ON u.id = l.user_id LEFT JOIN access_user m ON m.id = l.created_by
      WHERE l.token_hash = $1`, [tokenHash(token)]);
  const l = rows[0];
  if (!l) return null;
  const finished = l.status !== 'invited' && Boolean(l.password_changed_at);
  const state = l.status === 'offboarded' || l.status === 'suspended' ? 'closed'
    : l.used_at ? (l.replaced_at || !finished ? 'replaced' : 'used')
      : new Date(l.expires_at).getTime() <= Date.now() ? 'ended' : 'live';
  return { ...l, user_id: num(l.user_id), finished, state };
}
export async function linkForToken(db, token) {
  const l = await linkState(db, token);
  return l?.state === 'live' ? l : null;
}
export async function useLink(db, tokenHashValue) {
  const { rowCount } = await db.query(
    'UPDATE access_link SET used_at = now() WHERE token_hash = $1 AND used_at IS NULL', [tokenHashValue]);
  return rowCount === 1;
}

/* ── access requests ────────────────────────────────────────────────── */
export async function createRequest(db, { userId, view = '', classCode = null, classes = null, roleCode = null, reason = '' }) {
  const base = [userId, String(view).slice(0, 120), classCode, roleCode, String(reason).slice(0, 600)];
  const { rows } = await db.query(
    `INSERT INTO access_request (user_id, view, class_code, role_code, reason, classes) VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
    [...base, classes]).catch((e) => { if (e?.code !== '42703') throw e;   // a database that refused v193's column: the first class still goes
    return db.query(`INSERT INTO access_request (user_id, view, class_code, role_code, reason) VALUES ($1, $2, $3, $4, $5) RETURNING *`, base); });
  return { ...rows[0], id: num(rows[0].id), user_id: num(rows[0].user_id) };
}
export async function listRequests(db, { status = null, userId = null } = {}) {
  const { rows } = await db.query(
    `SELECT r.*, u.email, u.name FROM access_request r JOIN access_user u ON u.id = r.user_id
      WHERE ($1::text IS NULL OR r.status = $1) AND ($2::bigint IS NULL OR r.user_id = $2)
      ORDER BY r.created_at DESC LIMIT 300`, [status, userId]);
  return rows.map((r) => ({ ...r, id: num(r.id), user_id: num(r.user_id), decided_by: num(r.decided_by) }));
}
export async function decideRequest(db, id, { status, by, reason = '', grantId = null }) {
  const { rows } = await db.query(
    `UPDATE access_request SET status = $2, decided_by = $3, decided_at = now(), decision_reason = $4, grant_id = $5
      WHERE id = $1 AND status = 'open' RETURNING *`, [id, status, by, reason, grantId]);
  return rows[0] ? { ...rows[0], id: num(rows[0].id), user_id: num(rows[0].user_id) } : null;
}

/* ── devices: wall screens, and checking tools ────────────────────────
   A CHECKING TOOL (v193) reads the pages for the checking programs once
   sign-in is required (docs/ULM-DESIGN.md §17, decision 11): the Auditor
   role, reading only, an end date of at most TOOL_DAYS. It shows itself in a
   header and never by a cookie, so it cannot become a browser's sign-in. */
export const TOOL_DAYS = 90;
export async function createDevice(db, { name, roleCode = 'WALL', fleets = null, by, kind = 'screen', expiresAt = null }) {
  const token = newToken();
  if (kind === 'tool') {
    const { rows } = await db.query(
      `INSERT INTO access_device (name, role_code, fleets, token_hash, created_by, kind, expires_at) VALUES ($1, 'AUD', $2, $3, $4, 'tool', $5) RETURNING id`,
      [name, fleets && fleets.length ? fleets : null, tokenHash(token), by, expiresAt]);
    bumpAccess();
    return { id: num(rows[0].id), token };
  }
  const { rows } = await db.query(
    `INSERT INTO access_device (name, role_code, fleets, token_hash, created_by) VALUES ($1, $2, $3, $4, $5) RETURNING id`,
    [name, roleCode, fleets && fleets.length ? fleets : null, tokenHash(token), by]);
  bumpAccess();
  return { id: num(rows[0].id), token };
}
export async function deviceForToken(db, token) {
  const { rows } = await db.query(
    'SELECT * FROM access_device WHERE token_hash = $1 AND revoked_at IS NULL', [tokenHash(token)]);
  return rows[0] && deviceLives(rows[0]) ? { ...rows[0], id: num(rows[0].id) } : null;
}
export const deviceLives = (d, now = Date.now()) => !d.revoked_at && (d.expires_at == null ? d.kind !== 'tool' : new Date(d.expires_at).getTime() > now);
export async function listDevices(db) {
  const { rows } = await db.query(
    'SELECT * FROM access_device ORDER BY created_at DESC');
  return rows.map(({ token_hash: _never, ...r }) => ({ ...r, id: num(r.id), created_by: num(r.created_by), kind: r.kind || 'screen',
    ended: !r.revoked_at && !deviceLives(r) }));
}
export async function revokeDevice(db, id) {
  await db.query('UPDATE access_device SET revoked_at = now() WHERE id = $1', [id]);
  await db.query(`UPDATE access_session SET revoked_at = now(), revoked_reason = 'device revoked' WHERE device_id = $1`, [id]);
  bumpAccess();
}

/* ── the caller ─────────────────────────────────────────────────────── */
export async function accessForUser(db, userId, { viewAs = null, viewAsFleet = null } = {}) {
  const [grants, roles, fleets] = await Promise.all([effectiveGrants(db, userId), customRoles(db), allFleets(db)]);
  const access = computeAccess({ grants, roles, allFleets: fleets.map((f) => f.id), viewAs, viewAsFleet });
  /* Which of the app's own roles each of theirs was made from (shape.js withBases). */
  const held = viewAs ? [viewAs] : grants.map((g) => g.role_code);
  access.bases = Object.fromEntries(held.filter((c) => roles[c]?.basedOn).map((c) => [c, roles[c].basedOn]));
  return { grants, access };
}

/* ── the first Owner ────────────────────────────────────────────────── */
/* BOOTSTRAP_OWNER_EMAIL + BOOTSTRAP_OWNER_PASSWORD_HASH, set on the platform,
   create the first Owner the first time the API boots with no active Owner.
   Only the password's scrypt hash is in the environment, never the password.
   The account must choose its own password at first sign-in.

   UNTIL AN OWNER HAS SIGNED IN ONCE these settings can still be changed: on
   2026-12-28 the company's only Owner account had been made months before, by a
   password nobody had written down, and since "an Owner already exists" a new
   hash in the settings did nothing and said nothing. While last_login_at is
   empty for every Owner there is nobody to take an account from. From the first
   sign-in on they do nothing at all, and the log says that too: the way back is
   then rescue.js. */
export async function bootstrapOwner(db, { email = process.env.BOOTSTRAP_OWNER_EMAIL,
  hash = process.env.BOOTSTRAP_OWNER_PASSWORD_HASH, log = () => {} } = {}) {
  if (!email || !hash) return { done: false, why: 'not configured' };
  const who = signInName(email);
  if (!who || !String(hash).startsWith('scrypt$')) {
    log('the first Owner was not made: BOOTSTRAP_OWNER_EMAIL must be an e-mail address or a UAE mobile, and BOOTSTRAP_OWNER_PASSWORD_HASH the line that "node bin/access-rescue.mjs first-password" prints');
    return { done: false, why: 'malformed' };
  }
  const owners = await activeOwners(db);
  if (owners.length) {
    const { rows: [seen] } = await db.query(
      `SELECT 1 AS yes FROM access_user u JOIN access_grant g ON g.user_id = u.id
        WHERE g.role_code = 'OWN' AND u.last_login_at IS NOT NULL LIMIT 1`);
    if (seen) {
      log('BOOTSTRAP_OWNER_EMAIL and BOOTSTRAP_OWNER_PASSWORD_HASH do nothing any more: an Owner has signed in. They can be removed. An Owner who cannot get in uses the emergency code or OWNER_RESCUE');
      return { done: false, why: 'an Owner already exists' };
    }
  }
  let user = await getUserByEmail(db, email);
  if (user && user.password_hash === hash && owners.some((o) => o.id === user.id)) return { done: false, why: 'already set' };
  if (!user) {
    user = await createUser(db, { email, name: '', status: 'active', passwordHash: hash, mustChange: true });
  } else {
    await db.query(
      `UPDATE access_user SET password_hash = $2, must_change_password = true, status = 'active',
         failed_logins = 0, locked_until = NULL, password_changed_at = now() WHERE id = $1`, [user.id, hash]);
    await revokeUserSessions(db, user.id, 'first password replaced');
  }
  if (!owners.some((o) => o.id === user.id)) {
    await createGrant(db, { userId: user.id, roleCode: 'OWN', reason: 'first Owner, created at handover', by: null });
  }
  /* The address was mistyped the first time: the account made for it was never
     opened, and must not stay an Owner nobody knows. Only one this step made
     (no person gave the role). */
  const { rows: dropped } = await db.query(
    `UPDATE access_grant g SET status = 'revoked', revoked_at = now() FROM access_user u
      WHERE u.id = g.user_id AND g.role_code = 'OWN' AND g.status = 'active' AND g.granted_by IS NULL AND g.user_id <> $1
        AND u.last_login_at IS NULL AND g.reason = 'first Owner, created at handover' RETURNING g.user_id`, [user.id]);
  bumpAccess();
  await appendAudit(db, { actorLabel: 'system:bootstrap', action: 'access.bootstrap_owner',
    subjectType: 'user', subjectId: user.id, detail: { email: normEmail(email), replaced: owners.length > 0, earlier_owner_removed: dropped.map((r) => num(r.user_id)) } });
  log(owners.length ? 'the first Owner\u2019s password was replaced from the hosting settings: no Owner had signed in yet'
    : 'the first Owner was made from the hosting settings');
  return { done: true, userId: user.id, replaced: owners.length > 0 };
}


/* ── codes sent by SMS: a reset code, or the code that confirms a mobile ──
   The operator's rule (2026-09-28): one code per person per five minutes,
   and three tries at it. A code lives ten minutes. Only its HMAC is stored
   (crypto.js codeHmac), bound to the person and the purpose. */
export const CODE_EVERY_MIN = 5;
export const CODE_TRIES = 3;
export const CODE_LIFE_MIN = 10;

/** A new code, unless one was issued to this person for this purpose within
 *  the last five minutes: then {wait} — the seconds until another may be sent. */
export async function issueCode(db, { userId, purpose, phone = null, ip = null, now = new Date() }) {
  const { rows: [last] } = await db.query(
    `SELECT created_at FROM access_code WHERE user_id = $1 AND purpose = $2
      ORDER BY created_at DESC LIMIT 1`, [userId, purpose]);
  const since = last ? (now.getTime() - new Date(last.created_at).getTime()) / 1000 : Infinity;
  if (since < CODE_EVERY_MIN * 60) return { wait: Math.ceil(CODE_EVERY_MIN * 60 - since) };
  const code = newNumericCode(6);
  const { rows: [row] } = await db.query(
    `INSERT INTO access_code (user_id, purpose, code_hash, phone, expires_at, created_at, ip)
     VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
    [userId, purpose, codeHmac(code, { userId, purpose }), phone,
      new Date(now.getTime() + CODE_LIFE_MIN * 60_000).toISOString(), now.toISOString(), ip]);
  return { code, id: num(row.id) };
}

/** Try a code. The latest live code for this person and purpose is the only
 *  one that counts; every wrong try is counted, and the third kills it. */
export async function checkCode(db, { userId, purpose, code, now = new Date() }) {
  const { rows: [c] } = await db.query(
    `SELECT id, code_hash, phone, attempts, expires_at, used_at FROM access_code
      WHERE user_id = $1 AND purpose = $2 ORDER BY created_at DESC LIMIT 1`, [userId, purpose]);
  if (!c || c.used_at || new Date(c.expires_at) <= now || c.attempts >= CODE_TRIES) return { ok: false, reason: 'no_live_code' };
  /* The try is taken before the code is looked at: a hundred guesses at once each
     read "none tried yet" and six were compared (review, 2026-12-28). */
  const { rows: [u] } = await db.query('UPDATE access_code SET attempts = attempts + 1 WHERE id = $1 AND attempts < $2 AND used_at IS NULL RETURNING attempts', [c.id, CODE_TRIES]);
  if (!u) return { ok: false, reason: 'no_live_code' };
  const good = /^\d{6}$/.test(String(code || '').trim()) && safeEqual(codeHmac(code, { userId, purpose }), c.code_hash);
  if (!good) return { ok: false, reason: 'wrong', triesLeft: Math.max(0, CODE_TRIES - u.attempts) };
  /* Used exactly once: the conditional update is what stops two requests
     racing the same right code. */
  const { rowCount } = await db.query(
    'UPDATE access_code SET used_at = $2 WHERE id = $1 AND used_at IS NULL', [c.id, now.toISOString()]);
  if (!rowCount) return { ok: false, reason: 'no_live_code' };
  return { ok: true, phone: c.phone, id: num(c.id) };
}

/* A person's own mobile. Read on its own, never in USER_COLS: the Access
   pages list users to Access admins, who do not hold contact details (CT). */
export async function getPhone(db, userId) {
  const { rows: [r] } = await db.query('SELECT phone, phone_verified_at FROM access_user WHERE id = $1', [userId]);
  return { phone: r?.phone || null, verifiedAt: r?.phone_verified_at || null };
}
/* WHERE A LINK OR A CODE MAY GO: the person's own addresses and nothing else.
   The e-mail they sign in with; the mobile they confirmed themselves, or the
   one they sign in with. `any` adds a mobile somebody else typed for them when
   they were invited: an invitation may go there again, a reset may not. */
export async function ownAddresses(db, user, { any = false } = {}) {
  const ph = await getPhone(db, user.id);
  return { email: validEmail(user.email) ? user.email : null,
    phone: (ph.phone && (ph.verifiedAt || any) ? ph.phone : null) || (isMobileName(user.email) ? user.email : null) };
}
export async function setPhone(db, userId, phone) {
  await db.query(
    `UPDATE access_user SET phone = $2, phone_verified_at = CASE WHEN $2::text IS NULL THEN NULL ELSE now() END WHERE id = $1`,
    [userId, phone]);
}

/* The outbox row for a code: no text (a code is never stored), the number it
   went to, and what the gateway said. The same table the driver messages use,
   so one page answers "what did we send, to whom, and did it arrive". */
export async function recordCodeSms(db, { userId, kind, codeId, destination, result }) {
  await db.query(
    `INSERT INTO sms_outbox (kind, dedupe_key, user_id, destination, sender, status, provider_message_id, error, sent_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, CASE WHEN $6 = 'sent' THEN now() END)
     ON CONFLICT (dedupe_key) DO NOTHING`,
    [kind, `code:${userId}:${codeId}`, userId, destination, result.sender || null,
      result.ok ? 'sent' : 'failed', result.messageId || null, result.ok ? null : `${result.error}: ${result.detail || ''}`.slice(0, 300)]);
}
