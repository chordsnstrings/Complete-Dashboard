/* Sign-in, the account page, and Set up → Access — the HTTP surface.
   ─────────────────────────────────────────────────────────────────────────
   /api/auth/*    the caller about themselves: sign in, out, password,
                  two-step, sessions, look, preview, requests.
   /api/access/*  managing other people: users, grants, teams, roles,
                  requests, reviews, devices, the audit log, sign-in mode.
   Both prefixes are declared `self` in the manifest: these handlers make
   their own decisions, because what they decide IS access.

   Every change here is audited, and every rule of §6.4 is enforced here, not
   in the page: the ceiling (nobody confers more than they hold), the second
   Owner for sensitive grants, and nobody approving their own request. */
import * as svc from './service.js';
import { appendAudit, verifyChain } from './audit.js';
import { covers, computeAccess } from './principal.js';
import { FOUR_EYES } from './manifest.js';
import {
  verifyPassword, passwordProblem, newTotpSecret, verifyTotp, whyNotTotp, otpauthUri, seal, unseal,
  newRecoveryCodes, tokenHash, safeEqual, newToken,
} from './crypto.js';
import { secondStep, WRONG } from './second_step.js';
import { addressOf, onPhone } from './address.js';
import { sendLink, waysToSend } from './send_link.js';
import { rescueState, newEmergencyCode, useEmergencyCode, openByRescueLink, tellOwners, keyState } from './rescue.js';
import { SID, CSRF, DEV, setCookie, clearCookies, issueCsrf } from './middleware.js';
import {
  ROLES, ROLE, CLASSES, CLASS_CODES, CAPS, CAP_CODES, roleIsSensitive,
} from '../public/access_model.js';
import { sendSms, uaeMobile, maskPhone } from '../../src/smsala.js';
import { get } from '../../src/settings.js';
/* Passkeys and single sign-on (api/access/signin_methods.js): their switches
   are company settings below, and taking them off a person is an account
   action below, so both keep this file's Owner, step-up, ceiling and audit
   rules instead of a second copy of them. */
import { signinMethodChanges, removePasskeys, unlinkSso, otherWayIn, usablePasskeys } from './signin_methods.js';
/* ULM Phase 4 (2026-11-12): reviews as a cycle, dormant suspension, finding
   ownership — each its own module, mounted below. */
import { reviewRoutes, reviewSweep, reviewsWaiting, dormantSweep, markReinstated, inactiveDetail } from './reviews.js';
import { http as realHttp } from '../../src/http.js';
import { LISTS, listMembers, addToList, removeFromList, takeOffLists } from '../../src/email_lists.js';
import { openJoins, decideJoin, askJoin, approveJoin, declineJoin, dropJoins, dueJoins } from './team_joins.js';
import { findingRoutes } from './findings.js';
import { appSends, textParts, goliveRoutes, waysIn, switchMode, issueLink, peopleState, planNotice, RESCUE } from './golive_routes.js';
import { context, decide, save, inTx } from './invite.js';
import { waitingSentence } from './waiting.js';
import { wholeCompany } from '../public/golive_words.js';

const MIN_REASON = 3;

/* `smsSend` is the gateway (src/smsala.js sendSms); a test passes a fake. */
/* `reportHttp` is how the daily report reaches the model and Resend; a test
   passes a fake so nothing is sent. Undefined means the real one. */
export function accessRoutes(app, { db, layer, wrap, log = { info() {}, warn() {}, error() {} }, smsSend = sendSms, reportHttp, rescue = RESCUE }) {
  const audit = (req, action, subjectType, subjectId, detail = {}) => appendAudit(db, {
    actorId: req.fm?.user?.id ?? null,
    actorLabel: svc.recordName(req.fm?.user) || req.fm?.kind || 'anonymous',
    action, subjectType, subjectId, detail, ip: addressOf(req), ua: req.get('user-agent'),
  }).catch((e) => log.error('access', 'audit failed', { err: String(e).slice(0, 200) }));

  const noStore = (res) => res.set('Cache-Control', 'no-store');
  const fail = (res, status, error, detail, extra = {}) => { noStore(res); return res.status(status).json({ error, detail, ...extra }); };
  const signedIn = (req) => req.fm?.kind === 'user' && req.fm.user;
  const csrfOk = (req) => {
    const want = req.fmCookies?.[CSRF];
    return Boolean(want) && safeEqual(req.get('x-fm-csrf') || '', want);
  };
  /* The signed-in person, for their own account routes. `allowRestricted`:
     the password and two-step routes must work while the session is
     restricted to exactly those. */
  const me = (req, res, { allowRestricted = false, write = false } = {}) => {
    /* A wall screen IS signed in — as a screen. "Sign in first" sent it to
       the sign-in page from Approvals (sweep, 2026-09-28), stranding the
       display. It is told the true reason instead. */
    if (req.fm?.kind === 'device') { fail(res, 403, 'not_allowed', 'This is a screen, not a person: it has no account, approvals or access to manage.'); return null; }
    if (!signedIn(req)) { fail(res, 401, 'signin', 'Sign in first.'); return null; }
    if (req.fm.restricted && !allowRestricted) { fail(res, 403, 'restricted', 'Finish setting up your account first.', { need: req.fm.restricted }); return null; }
    if (write && !csrfOk(req)) { fail(res, 403, 'csrf', 'Reload the page and try again.'); return null; }
    return req.fm;
  };
  const stepupFresh = (fm, minutes = 10) => fm.session?.stepup_at
    && Date.now() - new Date(fm.session.stepup_at).getTime() < minutes * 60_000;
  /* A manager of access: holds access.manage, is not previewing, has
     re-confirmed recently for anything that changes a grant. */
  const manager = (req, res, { write = false, stepup = false } = {}) => {
    const fm = me(req, res, { write });
    if (!fm) return null;
    if (fm.access.preview) { fail(res, 403, 'preview', 'You are previewing a role, which is read-only.'); return null; }
    if (!fm.access.caps.includes('access.manage')) { fail(res, 403, 'not_allowed', 'Only the Owner and Access admins manage access.'); return null; }
    if (stepup && !stepupFresh(fm)) { fail(res, 403, 'stepup', 'Confirm it is you to continue.'); return null; }
    return fm;
  };
  const isOwner = (fm) => (fm.grants || []).some((g) => g.role_code === 'OWN');

  /* ── the limits of signing in ─────────────────────────────────────────
     ONLY WHAT IS WRONG IS COUNTED (2026-12-28). Every attempt was: 30 sign-ins
     and 40 link calls in fifteen minutes for a whole office behind one address,
     so on the first morning the 31st person was refused with the right password
     and the 21st could not open their invitation. A right answer costs nothing
     now, and a wrong one counts against:

       the name typed AND the address it came from    5     one guesser at one account
       the name, from anywhere                        50    a spread-out attack
       the address, over every name                   60    one guesser at many accounts
       a link we never made, per address              40    (32 random bytes are not guessed; this bounds the asking)
       a wrong two-step code, per person              10
       the emergency code, per address                5 an hour

     The address is the one the platform passes on (address.js), not req.ip,
     which behind Cloudflare may be a proxy thousands of people share.

     KEYED ON THE NAME TYPED, whether or not it has an account (security review,
     2026-09-28). The first rule locked the ACCOUNT after five wrong passwords and
     said so: any visitor could learn which names have accounts, and anybody who
     knew the Owner's address could keep them locked out. Now a stranger's
     failures slow the stranger, and every one of these answers is one sentence.

     In memory, for one copy of the API. A second copy would count for itself
     (deploy/app-spec.redacted.yaml says so beside instance_count). */
  const QUARTER = 15 * 60_000;
  const tries = new Map();
  const failures = (key) => { const t = tries.get(key); return t && Date.now() - t.at <= t.window ? t.n : 0; };
  const failed = (key, window = QUARTER) => {
    const n = failures(key);
    if (n) tries.get(key).n += 1; else tries.set(key, { n: 1, at: Date.now(), window });
    if (tries.size > 10000) tries.delete(tries.keys().next().value);
  };
  /* A new password by a link or a code: what was typed wrong before it is
     forgotten, from every address. The person had just proved who they are and
     was still told "wait fifteen minutes" with the right password. */
  const forgive = (name, userId) => {
    const n = svc.normEmail(name);
    for (const k of tries.keys()) if (k === `failem:${n}` || k === `code:${userId}` || k.startsWith(`fail:${n}|`)) tries.delete(k);
  };
  /* Asked for rather than answered wrong, so there is no failure to count: the
     same for a name we know and one we do not, or the count itself would tell. */
  const asked = (key, max) => { failed(key); return failures(key) > max; };

  /* Two-step tickets: a password (or a link, or a code) was right, a two-step code is still owed. */
  const tickets = new Map();
  const owesCode = (user, extra = {}) => {
    const ticket = newToken(24);
    tickets.set(ticket, { userId: user.id, exp: Date.now() + 5 * 60_000, tries: 0, ...extra });
    if (tickets.size > 5000) tickets.delete(tickets.keys().next().value);
    return ticket;
  };

  const startSession = async (req, res, user, { mfaOk = false, stepup = false } = {}) => {
    const cfg = await svc.getConfig(db);
    const phone = onPhone(req);
    /* One browser, one session: the one this browser held until now is over, not
       left behind on the account page as another place that is signed in. */
    const before = req.fmCookies?.[SID] ? await svc.sessionForToken(db, req.fmCookies[SID]) : null;
    if (before) await svc.revokeSession(db, before.id, 'signed in again in the same browser');
    const { token, maxAgeSeconds } = await svc.createSession(db, {
      userId: user.id, ip: addressOf(req), ua: req.get('user-agent'), mfaOk, stepup, phone, cfg });
    setCookie(res, req, SID, token, { maxAge: maxAgeSeconds });
    issueCsrf(res, req, { maxAge: phone ? maxAgeSeconds : undefined });
    await svc.recordSuccess(db, user.id);
  };
  /* After a link or a code by text: in, or the two-step code first. A person who
     has just chosen the password on this screen could give it again, so for an
     account without two-step this also counts as "confirm it is you". */
  const straightIn = async (req, res, userId, how) => {
    const user = await svc.getUser(db, userId);
    if (user.totp_enabled) return res.json({ ok: true, email: user.email, mfa: 'code', ticket: owesCode(user) });
    await startSession(req, res, user, { stepup: true });
    await audit(req, 'auth.login', 'user', user.id, { after: how });
    return res.json({ ok: true, email: user.email, signedIn: true });
  };

  /* Can this server send at all? The same for every name, so it may be said. A
     test hands in its own sender. */
  const canSend = () => {
    const w = waysToSend({ email: 'person@example.com', phone: '0500000000' });
    return { email: w.email || Boolean(reportHttp), text: w.text || smsSend !== sendSms, codes: smsSend !== sendSms || Boolean(get('SMSALA_API_TOKEN', '')) };
  };
  /* A link the person asked for themselves (forgot, or "send me a new one"), to
     their own address only. At most one in five minutes and six a day, since a
     stranger can ask in anybody's name; and it never ends a link already sent. */
  const sendOwn = async (req, user, { forWhat }) => {
    if (!['active', 'invited'].includes(user.status)) return;
    const invited = user.status === 'invited';
    const purpose = invited ? 'invite' : 'reset';
    const to = await svc.ownAddresses(db, user);
    const can = canSend();
    const via = can.email && to.email ? 'email' : invited && can.text && to.phone ? 'text' : null;
    if (!via) return;
    const { rows: [n] } = await db.query(
      `SELECT count(*) FILTER (WHERE sent_at > now() - interval '5 minutes')::int AS just, count(*)::int AS day FROM access_link_send
        WHERE user_id = $1 AND sent_by IS NULL AND purpose <> 'rescue' AND sent_at > now() - interval '24 hours'`, [user.id]);
    if (n.just >= 1 || n.day >= 6) { await audit(req, 'auth.link_throttled', 'user', user.id, { why: forWhat }); return; }
    const hours = invited ? 7 * 24 : 1;
    const token = await svc.createLink(db, user.id, purpose, null, hours, { keepOlder: true });
    const r = await sendLink(db, { user, phone: to.phone, purpose, token, hours, via: [via], mailHttp: reportHttp, smsSend });
    await audit(req, 'auth.link_sent', 'user', user.id, { purpose, why: forWhat, by: via, left: (r.email || r.text) === 'sent' });
  };

  /* ── who am I ─────────────────────────────────────────────────────── */
  app.get('/api/auth/me', wrap(async (req, res) => {
    noStore(res);
    const fm = req.fm || { kind: 'anonymous', mode: 'open' };
    const fleets = await svc.allFleets(db);
    const phone = fm.kind === 'user' && fm.session?.phone;
    const life = phone ? fm.session.idle_minutes * 60 : undefined;
    /* A phone's cookies live as long as its session, which moves on with every
       use: written again each time the app opens. */
    if (phone && req.fmCookies?.[SID]) setCookie(res, req, SID, req.fmCookies[SID], { maxAge: life });
    if (!req.fmCookies?.[CSRF]) issueCsrf(res, req, { maxAge: life });
    else if (phone) setCookie(res, req, CSRF, req.fmCookies[CSRF], { httpOnly: false, sameSite: 'Strict', maxAge: life });
    const base = { mode: fm.mode, fleets, now: new Date().toISOString(), canText: canSend().codes };
    /* The day from which everybody must sign in, for whoever is not signed in
       (golive_routes.js): every page shows it until then. */
    if (fm.kind === 'anonymous') return res.json({ ...base, signedIn: false, kind: 'anonymous', notice: fm.mode === 'enforced' ? null : await planNotice(db) });
    if (fm.kind === 'device') {
      return res.json({ ...base, signedIn: true, kind: 'device', device: fm.device,
        access: summary(fm.access), roles: [fm.device.role] });
    }
    if (fm.kind !== 'user') return res.json({ ...base, signedIn: false, kind: fm.kind });
    const u = fm.user;
    const teams = await svc.teamsOf(db, u.id);
    const cfg = fm.cfg || await svc.getConfig(db);
    /* Each grant's role by its NAME as well as its code: a company's own
       role (C_…) is in no table the page carries, and the account page said
       "your company's own role C_…" instead of what the Owner called it. */
    const custom = (fm.grants || []).some((g) => !ROLE[g.role_code]) ? await svc.customRoles(db) : {};
    const roleName = (code) => ROLE[code]?.name || custom[code]?.name || code;
    /* Their own mobile, masked even to themselves: the page only needs to say
       which number a reset code would go to, and this answer is cached by
       the browser like any other. */
    const ph = await svc.getPhone(db, u.id);
    const { rows: [rc] } = u.totp_enabled ? await db.query(
      `SELECT cardinality(recovery_codes) AS left_over, to_jsonb(access_user) ->> 'codes_kept_at' AS kept_at FROM access_user WHERE id = $1`, [u.id]) : { rows: [null] };
    /* What was given and does not work yet, and who the Owners are: the first
       page of somebody who can open nothing says both (./waiting.js). */
    const owners = await svc.activeOwners(db);
    const later = await waitingSentence(db, u.id, { owners });
    const pv = fm.access.preview ? await svc.roleByCode(db, fm.access.preview) : null;
    return res.json({
      ...base, signedIn: true, kind: 'user',
      /* How long this one stays signed in, in the server's own figures: the
         account page says it, and nothing else on the page may guess it. */
      session: { phone: Boolean(phone), idle_minutes: fm.session?.idle_minutes ?? null, ends_at: phone ? null : fm.session?.expires_at ?? null },
      ...(managesSetup(fm) ? { problems: await problems() } : {}),
      user: { id: u.id, email: u.email, name: u.name, prefs: u.prefs || {}, totp: u.totp_enabled,
        /* `signsInWith` and `label`: an account may sign in with a mobile, and
           a page that names a person must not print it (service.js). */
        signsInWith: svc.isMobileName(u.email) ? 'mobile' : 'email', label: svc.recordName(u),
        recovery: rc ? { left: Number(rc.left_over ?? 0), kept: Boolean(rc.kept_at) } : null,
        mustChangePassword: u.must_change_password, lastLoginAt: u.last_login_at,
        phone: ph.phone && ph.verifiedAt ? { masked: maskPhone(ph.phone), confirmedAt: ph.verifiedAt } : null },
      restricted: fm.restricted || null,
      mfaRequired: layer.mfaRequired(cfg, fm),
      owner: isOwner(fm),
      preview: fm.access.preview, previewName: pv?.name || null, previewFleet: fm.access.previewFleet || null,
      ...(isOwner(fm) ? { companyRoles: Object.values(await svc.customRoles(db)).map((r) => ({ code: r.code, name: r.name, description: r.desc || '' })) } : {}),
      owners: owners.filter((o) => o.id !== u.id).map((o) => o.name || o.email),
      roles: [...new Set((fm.grants || []).map((g) => g.role_code))],
      bases: fm.access.bases || {},
      grants: (fm.grants || []).map((g) => ({ id: g.id, role: g.role_code, name: roleName(g.role_code), fleets: g.fleets, expires_at: g.expires_at,
        via: g.team_id ? 'team' : 'direct', team_id: g.team_id })),
      waiting: later?.list || [], waiting_says: later?.detail || null,
      teams,
      access: summary(fm.access),
      stepupFresh: Boolean(stepupFresh(fm)),
    });
  }));
  /* What is wrong with signing in or with the stored logins, for the people who
     can do something about it (Collection health shows it). Looked at once a
     minute at most. */
  const managesSetup = (fm) => ['access.manage', 'credentials.write', 'credentials.test'].some((c) => (fm.access.capsAny || fm.access.caps || []).includes(c));
  let looked = { at: 0, list: [] };
  const problems = async () => {
    if (Date.now() - looked.at > 60_000) {
      const k = await keyState(db).catch((e) => { log.warn('access', 'the key could not be checked', { err: String(e).slice(0, 160) }); return null; });
      looked = { at: Date.now(), list: k && !k.ok ? [{ code: 'settings_key', detail: k.detail }] : [] };
    }
    return looked.list;
  };
  const summary = (a) => ({
    levels: a.levels, levelsAny: a.levelsAny, byFleet: a.byFleet, caps: a.caps, capsAny: a.capsAny,
    scope: a.scope, allScope: a.allScope, preview: a.preview,
  });

  /* ── sign in ──────────────────────────────────────────────────────── */
  const slowDown = (res, what = 'attempts from here') => fail(res, 429, 'slow_down', `Too many ${what}. Wait fifteen minutes and try again.`);
  app.post('/api/auth/login', wrap(async (req, res) => {
    noStore(res);
    const email = svc.normEmail(req.body?.email);
    const password = String(req.body?.password || '');
    const at = addressOf(req);
    const pair = `fail:${email}|${at}`;
    /* True for the throttle and for a closed account alike, so it tells nobody which it is. */
    const slow = () => slowDown(res, 'wrong passwords. To get in now, use "Forgot your password?"');
    if (failures(`ip:${at}`) >= 60 || failures(pair) >= 5 || failures(`failem:${email}`) >= 50) return slow();
    const user = email ? await svc.getUserByEmail(db, email) : null;
    const generic = () => fail(res, 401, 'bad_credentials', 'That name and password do not match an account.');
    const wrong = () => { failed(pair); failed(`failem:${email}`); failed(`ip:${at}`); };
    if (!user || !user.password_hash) {
      /* Same work as a real check, so the answer's timing does not say
         whether the address has an account. */
      verifyPassword(password, 'scrypt$14$8$1$AAAAAAAAAAAAAAAAAAAAAA==$AAAA');
      wrong();
      await audit(req, 'auth.login_failed', 'email', null, { email, why: 'no account' });
      return generic();
    }
    if (user.locked_until && new Date(user.locked_until).getTime() > Date.now()) {
      /* Closed after fifty failures from anywhere: the same work and the
         same answer as the throttle, so it says nothing an unknown address
         would not. */
      verifyPassword(password, user.password_hash);
      return slow();
    }
    if (!verifyPassword(password, user.password_hash)) {
      wrong();
      const r = await svc.recordFailure(db, user.id);
      await audit(req, 'auth.login_failed', 'user', user.id, { failures: r?.failed_logins });
      return generic();
    }
    if (user.status !== 'active') {
      await audit(req, 'auth.login_refused', 'user', user.id, { status: user.status });
      /* Why, since when, and the way back — for an account the dormancy
         sweep suspended (api/access/reviews.js inactiveDetail). Reached only
         after the right password, so only the holder is told. */
      return fail(res, 403, 'inactive', await inactiveDetail(db, user));
    }
    if (user.totp_enabled) return res.json({ ok: false, mfa: 'code', ticket: owesCode(user, { password }) });
    tries.delete(pair);
    await startSession(req, res, user);
    await svc.recordSuccess(db, user.id, password, user.password_hash);
    await audit(req, 'auth.login', 'user', user.id, {});
    return res.json({ ok: true, mustChangePassword: user.must_change_password });
  }));

  app.post('/api/auth/login/code', wrap(async (req, res) => {
    noStore(res);
    const t = tickets.get(String(req.body?.ticket || ''));
    if (!t || t.exp < Date.now()) return fail(res, 401, 'expired', 'That sign-in took too long. Start again.');
    t.tries += 1;
    if (t.tries > 5) { tickets.delete(req.body.ticket); return fail(res, 429, 'slow_down', 'Too many wrong codes. Start again.'); }
    const u = await svc.getUserSecrets(db, t.userId);
    /* The second factor is counted too (security review, 2026-09-28): a
       wrong code used to cost nothing but the ticket's own five tries, and a
       new ticket was one password away — about 7,200 guesses a day against a
       six-digit code, none of them recorded against the account. */
    if (!u || u.status !== 'active' || failures(`code:${t.userId}`) >= 10
      || (u.locked_until && new Date(u.locked_until).getTime() > Date.now())) {
      tickets.delete(req.body.ticket);
      return slowDown(res, 'wrong codes');
    }
    const c = await secondStep(db, u, req.body?.code);
    if (!c.ok) {
      /* A code already used is not a guess, and a key that is gone is not theirs:
         neither counts against the person (second_step.js). */
      if (c.why === 'wrong') { failed(`code:${t.userId}`); await svc.recordFailure(db, u.id); }
      await audit(req, 'auth.code_failed', 'user', u.id, { why: c.why });
      return fail(res, c.why === 'key' ? 503 : 401, c.why === 'key' ? 'key_changed' : c.why === 'used' ? 'used_code' : 'bad_code', c.detail);
    }
    if (c.by === 'recovery') await audit(req, 'auth.recovery_code_used', 'user', u.id, { left: c.left });
    tickets.delete(req.body.ticket);
    const user = await svc.getUserByEmail(db, u.email);
    forgive(user.email, user.id);
    /* The code just typed is the same proof "confirm it is you" asks for, so it
       holds for the next ten minutes: a second one was asked for at the first
       button that needed it. */
    await startSession(req, res, user, { mfaOk: true, stepup: true });
    await svc.recordSuccess(db, user.id, t.password, user.password_hash);
    await audit(req, 'auth.login', 'user', user.id, { mfa: true });
    return res.json({ ok: true, mustChangePassword: user.must_change_password, ...(c.by === 'recovery' ? { recoveryLeft: c.left } : {}) });
  }));

  app.post('/api/auth/logout', wrap(async (req, res) => {
    noStore(res);
    const token = req.fmCookies?.[SID];
    /* The CSRF header, like every other change: another site could post here
       and sign a person out, wiping the site's storage (security review,
       2026-09-28). A request with neither a session nor the header — a
       cross-site form, no cookie sent — is answered and changes nothing. */
    const csrf = req.fmCookies?.[CSRF];
    const csrfOk = Boolean(csrf) && safeEqual(req.get('x-fm-csrf') || '', csrf);
    if ((token || req.fmCookies?.[DEV]) && !csrfOk) return fail(res, 403, 'csrf', 'Reload the page and try again.');
    if (!token && !req.fmCookies?.[DEV] && !csrfOk) return res.json({ ok: true });
    if (token) {
      const s = await svc.sessionForToken(db, token);
      if (s) {
        await svc.revokeSession(db, s.id, 'signed out');
        await audit(req, 'auth.logout', 'user', s.user_id, {});
      }
    }
    clearCookies(res, req);
    /* A wall screen signed in by its device link, with no person signed in
       over it, signs ITSELF out: its cookie goes too. (A person signed in on
       a screen's browser signs only themself out; the screen stays.) */
    if (!token && req.fmCookies?.[DEV]) setCookie(res, req, DEV, '', { maxAge: 0 });
    /* Empties this browser's HTTP cache and storage for the site, so nothing
       the person read stays behind for the next person at this machine. */
    res.set('Clear-Site-Data', '"cache", "storage"');
    return res.json({ ok: true });
  }));

  /* ── one-time links: first password, reset ───────────────────────────
     A link that does not open says which of five true things it is (service.js
     linkState), to whoever holds the token it was made with. */
  const dubaiDay = (t) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Dubai', day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(t));
  const linkRefusal = async (req, res, l) => {
    if (!l) {
      failed(`link:${addressOf(req)}`);
      return fail(res, 404, 'bad_link', 'FleetMirror does not know this link. It may have been cut when it was copied: open it from the message it came in.');
    }
    const invite = l.purpose === 'invite';
    const who = { purpose: l.purpose, email: l.email, name: l.name };
    const how = svc.isMobileName(l.email) ? 'mobile number' : 'e-mail';
    if (l.state === 'closed') {
      return fail(res, 410, 'closed', l.status === 'suspended' ? 'This account is suspended. Ask an Owner or an Access admin.' : 'This account has been closed. Ask an Owner if you still need it.');
    }
    if (l.state === 'used' || (invite && l.finished)) {
      return fail(res, 410, 'used', invite ? `You have already set up this account. Sign in with your ${how} and the password you chose.`
        : 'This link has done its work: a new password was set with it. Sign in with that password.', who);
    }
    const to = await svc.ownAddresses(db, { id: l.user_id, email: l.email });
    const can = canSend();
    const again = Boolean((can.email && to.email) || (l.status === 'invited' && can.text && to.phone));
    if (l.state === 'replaced') {
      return fail(res, 410, 'replaced', l.finished ? 'This link is over: the password was set another way since. Sign in with it.'
        : 'A newer link was sent to you after this one. Open the newest message.', { ...who, again: again && !l.finished });
    }
    const ask = l.made_by_status === 'active' && l.made_by_name ? l.made_by_name : 'an Owner or an Access admin';
    return fail(res, 410, 'ended', `This ${invite ? 'invitation' : 'link'} ended on ${dubaiDay(l.expires_at)}. ${again ? `Have a new one sent to you, or ask ${ask}` : `Ask ${ask} for a new one`}.`,
      { ...who, ended_at: l.expires_at, ask, again });
  };
  const tooManyLinks = (req) => failures(`link:${addressOf(req)}`) >= 40;
  app.post('/api/auth/link/check', wrap(async (req, res) => {
    noStore(res);
    if (tooManyLinks(req)) return slowDown(res, 'links that are not ours');
    const l = await svc.linkState(db, String(req.body?.token || ''));
    if (l?.state !== 'live') return linkRefusal(req, res, l);
    return res.json({ ok: true, purpose: l.purpose, email: l.email, name: l.name, rescue: Boolean(l.rescue) });
  }));
  app.post('/api/auth/link/accept', wrap(async (req, res) => {
    noStore(res);
    if (tooManyLinks(req)) return slowDown(res, 'links that are not ours');
    const token = String(req.body?.token || '');
    const l = await svc.linkState(db, token);
    if (l?.state !== 'live') return linkRefusal(req, res, l);
    const password = String(req.body?.password || '');
    const problem = passwordProblem(password, { email: l.email });
    if (problem) return fail(res, 400, 'weak_password', problem);
    if (!(await svc.useLink(db, tokenHash(token)))) return linkRefusal(req, res, await svc.linkState(db, token));
    const name = svc.cleanName(req.body?.name);
    if (name && l.purpose === 'invite') await svc.updateUser(db, l.user_id, { name });
    /* The one-hour link of the hosting settings (rescue.js) also turns two-step
       off, for an active Owner and nobody else; the role then asks for it again. */
    const rescue = l.rescue && (await svc.activeOwners(db)).some((o) => o.id === l.user_id) && await openByRescueLink(db, { userId: l.user_id, password });
    if (!rescue) await svc.setPassword(db, l.user_id, password);
    forgive(l.email, l.user_id);
    await svc.revokeUserSessions(db, l.user_id, `password set by ${l.purpose} link`);
    await audit(req, rescue ? 'auth.owner_rescued' : `auth.${l.purpose}_accepted`, 'user', l.user_id, rescue ? { by: 'link from the hosting settings' } : {});
    layer.cache.clear();
    if (rescue) told(req, l.user_id, 'a one-hour link from the hosting settings');
    return straightIn(req, res, l.user_id, `${l.purpose} link`);
  }));
  /* "Send me a new one", from a link that ended. It goes to the person's own
     address, and the answer is one sentence whatever the token was. */
  app.post('/api/auth/link/again', wrap(async (req, res) => {
    noStore(res);
    if (tooManyLinks(req)) return slowDown(res, 'links that are not ours');
    const token = String(req.body?.token || '');
    res.json({ ok: true, detail: 'If a new link can be sent, it is on its way to the e-mail or mobile of that account. It can take a few minutes. Look in the junk folder too.' });
    try {
      const l = await svc.linkState(db, token);
      if (!l) { failed(`link:${addressOf(req)}`); return; }
      if (l.state === 'ended' || l.state === 'replaced') await sendOwn(req, await svc.getUser(db, l.user_id), { forWhat: 'asked again from an ended link' });
    } catch (e) { log.error('access', 'a new link was not sent', { err: String(e?.message || e).slice(0, 200) }); }
  }));

  /* ── a forgotten password ─────────────────────────────────────────────
     ONE BOX (2026-12-28): the sign-in name. What follows is whatever can reach
     that person: a link to the e-mail they sign in with, and a code by text to
     the mobile they confirmed or sign in with. Until now it was the text alone,
     and on the first day nobody has confirmed a mobile, so it worked for nobody.

     The operator's rule for the text (2026-09-28): not a new password — a code,
     one per person per five minutes, three tries. Link and code reset the
     PASSWORD only: two-step sign-in is still asked, so a stolen SIM or an open
     mailbox alone does not open an Owner's account. An invited person who lost
     their invitation gets a new one the same way.

     The answer never says whether the name has an account, and it is given
     BEFORE any lookup or send, so the time it takes says nothing either. A
     cross-site form can make a browser ask; the most that costs is one message
     to that person in five minutes. */
  const RESET_SENT = 'If this name has an account, a message is on its way: a link by e-mail, or a code by text to the mobile saved on the account. '
    + 'It can take a few minutes. Look in the junk folder too. A new one can be sent every five minutes.';
  const BAD_CODE = 'That code is not right, or it has ended. After three wrong tries a code stops '
    + 'working — ask for a new one.';
  app.post('/api/auth/reset/request', wrap(async (req, res) => {
    noStore(res);
    if (asked(`reset:${addressOf(req)}`, 40)) return slowDown(res, 'requests from here');
    const can = canSend();
    if (!can.email && !can.codes) {
      return fail(res, 503, 'cannot_send', 'FleetMirror cannot send e-mails or texts yet, so it cannot help you here. Ask an Owner or an Access admin for a link.');
    }
    const name = String(req.body?.email || '').trim();
    res.json({ ok: true, detail: RESET_SENT, ways: { email: can.email, text: can.codes } });
    /* After the answer: nothing below changes what the caller sees. */
    try {
      const user = name ? await svc.getUserByEmail(db, name) : null;
      if (!user || !['active', 'invited'].includes(user.status)) return;
      await sendOwn(req, user, { forWhat: 'forgot the password' });
      if (user.status !== 'active' || !can.codes) return;
      const { phone } = await svc.ownAddresses(db, user);
      if (!phone) { await audit(req, 'auth.reset_code_no_phone', 'user', user.id, {}); return; }
      const c = await svc.issueCode(db, { userId: user.id, purpose: 'reset', ip: addressOf(req) });
      if (c.wait) { await audit(req, 'auth.reset_code_throttled', 'user', user.id, { wait_s: c.wait }); return; }
      const r = await smsSend({ to: phone, type: 'otp', ref: `fm-reset-${c.id}`,
        text: `Your FleetMirror reset code is ${c.code}. It expires in 10 minutes. Do not share it.` });
      await svc.recordCodeSms(db, { userId: user.id, kind: 'reset_code', codeId: c.id, destination: uaeMobile(phone), result: r });
      await audit(req, r.ok ? 'auth.reset_code_sent' : 'auth.reset_code_failed', 'user', user.id,
        { to: maskPhone(phone), ...(r.ok ? {} : { error: r.error }) });
    } catch (e) { log.error('access', 'reset', { err: String(e?.message || e).slice(0, 200) }); }
  }));

  app.post('/api/auth/reset/confirm', wrap(async (req, res) => {
    noStore(res);
    const at = `resetc:${addressOf(req)}`;
    if (failures(at) >= 20) return slowDown(res, 'wrong codes');
    const email = String(req.body?.email || '').trim();
    const password = String(req.body?.password || '');
    /* The password is judged first, so a weak one does not spend a try. */
    const problem = passwordProblem(password, { email });
    if (problem) return fail(res, 400, 'weak_password', problem);
    const user = email ? await svc.getUserByEmail(db, email) : null;
    if (!user || user.status !== 'active') { failed(at); return fail(res, 400, 'bad_code', BAD_CODE); }
    const c = await svc.checkCode(db, { userId: user.id, purpose: 'reset', code: req.body?.code });
    if (!c.ok) {
      failed(at);
      await audit(req, 'auth.reset_code_wrong', 'user', user.id, { reason: c.reason });
      return fail(res, 400, 'bad_code', BAD_CODE);
    }
    await svc.setPassword(db, user.id, password);
    forgive(user.email, user.id);
    await svc.revokeUserSessions(db, user.id, 'password reset by SMS code');
    await audit(req, 'auth.password_reset_by_code', 'user', user.id, {});
    layer.cache.clear();
    return straightIn(req, res, user.id, 'code by text');
  }));

  /* ── the way back for an Owner (rescue.js) ────────────────────────────
     At /signin, "I am an Owner and cannot get in": the sign-in name, the
     emergency code and a new password. Five wrong tries an hour from one
     address. ONE ANSWER FOR EVERY FAILURE: an unknown name, somebody who is not
     an Owner, a wrong, used or replaced code, and no code ever made. The new
     password is judged first; what is wrong with a password tells nothing about
     an account. */
  const RESCUE_NO = 'That did not work. Check the sign-in name of the Owner and the code on the printed page. Only the newest code works, and each works once.';
  const told = (req, userId, how) => svc.getUser(db, userId)
    .then((who) => tellOwners(db, { who, how, mailHttp: reportHttp, smsSend, log }))
    .then((n) => audit(req, 'auth.owners_told', 'user', userId, n))
    .catch((e) => log.error('access', 'the Owners were not told', { err: String(e?.message || e).slice(0, 200) }));
  app.post('/api/auth/rescue', wrap(async (req, res) => {
    noStore(res);
    const key = `rescue:${addressOf(req)}`;
    if (failures(key) >= 5) return fail(res, 429, 'slow_down', 'Too many attempts from here. Wait an hour and try again.');
    const name = String(req.body?.email || '').trim();
    const password = String(req.body?.password || '');
    const problem = passwordProblem(password, { email: name });
    if (problem) return fail(res, 400, 'weak_password', problem);
    const r = await useEmergencyCode(db, { name, code: req.body?.code, password });
    if (!r.ok) {
      failed(key, 60 * 60_000);
      await audit(req, 'auth.rescue_failed', 'user', r.userId, {});
      return fail(res, 401, 'rescue_refused', RESCUE_NO);
    }
    forgive(r.user.email, r.user.id);
    layer.cache.clear();
    await audit(req, 'auth.owner_rescued', 'user', r.user.id, { by: 'emergency code', code_number: r.codeId });
    told(req, r.user.id, 'the emergency code');
    await startSession(req, res, r.user);
    await audit(req, 'auth.login', 'user', r.user.id, { after: 'emergency code' });
    return res.json({ ok: true, email: r.user.email, signedIn: true });
  }));
  /* Making one: an Owner, who has just confirmed who they are. The code is in
     this one answer and nowhere else. */
  app.get('/api/auth/emergency-code', wrap(async (req, res) => {
    const fm = me(req, res);
    if (!fm) return undefined;
    noStore(res);
    if (!isOwner(fm)) return fail(res, 403, 'not_allowed', 'Only an Owner has an emergency code.');
    const s = await rescueState(db);
    return res.json({ made_at: s.code_made_at, live: s.code, hosting: s.platform });
  }));
  app.post('/api/auth/emergency-code', wrap(async (req, res) => {
    const fm = me(req, res, { write: true });
    if (!fm) return undefined;
    noStore(res);
    if (!isOwner(fm)) return fail(res, 403, 'not_allowed', 'Only an Owner can make an emergency code.');
    if (fm.access.preview) return fail(res, 403, 'preview', 'You are previewing a role, which is read-only.');
    if (!stepupFresh(fm)) return fail(res, 403, 'stepup', 'Confirm it is you to continue.');
    const { code } = await newEmergencyCode(db, { by: fm.user.id });
    await audit(req, 'auth.emergency_code_made', 'user', fm.user.id, {});
    return res.json({ ok: true, code, made_at: new Date().toISOString() });
  }));

  /* ── my mobile: the only place a reset code can go ─────────────────────
     Setting it needs a fresh re-confirmation (the password or the two-step
     code): the mobile becomes a way into the account, so a borrowed session
     must not be able to point it somewhere else. It only counts once a code
     sent to it has been typed back. */
  app.post('/api/auth/phone', wrap(async (req, res) => {
    const fm = me(req, res, { write: true });
    if (!fm) return undefined;
    if (!stepupFresh(fm)) return fail(res, 403, 'stepup', 'Confirm it is you to continue.');
    const phone = uaeMobile(req.body?.phone);
    if (!phone) return fail(res, 400, 'bad_phone', 'Enter a UAE mobile number, like 050 123 4567.');
    /* "Try again in five minutes" is untrue where nothing can ever leave. */
    if (!canSend().codes) return fail(res, 503, 'cannot_send', 'FleetMirror cannot send text messages yet, so a mobile cannot be checked.');
    const c = await svc.issueCode(db, { userId: fm.user.id, purpose: 'phone', phone, ip: addressOf(req) });
    if (c.wait) return fail(res, 429, 'wait', `A code was sent less than five minutes ago. Try again in ${Math.ceil(c.wait / 60)} minute(s).`, { wait_s: c.wait });
    const r = await smsSend({ to: phone, type: 'otp', ref: `fm-phone-${c.id}`,
      text: `Your FleetMirror code is ${c.code}. It confirms this mobile for your account and expires in 10 minutes.` });
    await svc.recordCodeSms(db, { userId: fm.user.id, kind: 'phone_code', codeId: c.id, destination: phone, result: r });
    await audit(req, r.ok ? 'auth.phone_code_sent' : 'auth.phone_code_failed', 'user', fm.user.id,
      { to: maskPhone(phone), ...(r.ok ? {} : { error: r.error }) });
    if (!r.ok) return fail(res, 502, 'sms_failed', 'The text message could not be sent. Try again in five minutes.');
    return res.json({ ok: true, sentTo: maskPhone(phone), detail: `A code is on its way to ${maskPhone(phone)}.` });
  }));
  app.post('/api/auth/phone/verify', wrap(async (req, res) => {
    const fm = me(req, res, { write: true });
    if (!fm) return undefined;
    const c = await svc.checkCode(db, { userId: fm.user.id, purpose: 'phone', code: req.body?.code });
    if (!c.ok) {
      await audit(req, 'auth.phone_code_wrong', 'user', fm.user.id, { reason: c.reason });
      return fail(res, 400, 'bad_code', BAD_CODE);
    }
    await svc.setPhone(db, fm.user.id, c.phone);
    await audit(req, 'auth.phone_confirmed', 'user', fm.user.id, { phone: maskPhone(c.phone) });
    return res.json({ ok: true, phone: maskPhone(c.phone), detail: 'Your mobile is confirmed. A reset code can now be sent to it.' });
  }));
  app.post('/api/auth/phone/remove', wrap(async (req, res) => {
    const fm = me(req, res, { write: true });
    if (!fm) return undefined;
    if (!stepupFresh(fm)) return fail(res, 403, 'stepup', 'Confirm it is you to continue.');
    await svc.setPhone(db, fm.user.id, null);
    await audit(req, 'auth.phone_removed', 'user', fm.user.id, {});
    return res.json({ ok: true });
  }));

  /* ── my account ───────────────────────────────────────────────────── */
  /* My own name. The first Owner had none, and their page told them to ask the
     Owner for one. Recorded with the name before it; what is already written in
     the records does not change (service.js recordName). */
  app.post('/api/auth/name', wrap(async (req, res) => {
    const fm = me(req, res, { allowRestricted: true, write: true });
    if (!fm) return undefined;
    noStore(res);
    const name = svc.cleanName(req.body?.name);
    if (!name) return fail(res, 400, 'bad_name', 'Write your name in letters, as people in the company know you.');
    await svc.updateUser(db, fm.user.id, { name });
    layer.cache.clear();
    await audit(req, 'auth.name_changed', 'user', fm.user.id, { from: fm.user.name || null, to: name });
    return res.json({ ok: true, name });
  }));

  app.post('/api/auth/password', wrap(async (req, res) => {
    const fm = me(req, res, { allowRestricted: true, write: true });
    if (!fm) return undefined;
    const u = await svc.getUserSecrets(db, fm.user.id);
    /* An account opened by single sign-on has no password here, and "your
       current password is not right" would not be the reason. */
    if (!u.password_hash) return fail(res, 409, 'no_password', 'This account has no password here: it signs in with single sign-on or a passkey.');
    /* Counted with "confirm it is you": both ask an open session for the password. */
    const mine = `step:${fm.user.id}`;
    if (failures(mine) >= 10) return slowDown(res, 'wrong tries');
    if (!verifyPassword(String(req.body?.current || ''), u.password_hash)) {
      failed(mine);
      await audit(req, 'auth.password_change_failed', 'user', fm.user.id, {});
      return fail(res, 401, 'bad_credentials', 'Your current password is not right.');
    }
    const next = String(req.body?.next || '');
    const problem = passwordProblem(next, { email: fm.user.email });
    if (problem) return fail(res, 400, 'weak_password', problem);
    if (verifyPassword(next, u.password_hash)) return fail(res, 400, 'same_password', 'Choose a password you have not used here.');
    await svc.setPassword(db, fm.user.id, next);
    await svc.revokeUserSessions(db, fm.user.id, 'password changed', { except: fm.session.id });
    layer.cache.clear();
    await audit(req, 'auth.password_changed', 'user', fm.user.id, {});
    return res.json({ ok: true });
  }));

  app.post('/api/auth/stepup', wrap(async (req, res) => {
    const fm = me(req, res, { write: true });
    if (!fm) return undefined;
    const mine = `step:${fm.user.id}`;
    if (failures(mine) >= 10) return slowDown(res, 'wrong tries');
    const u = await svc.getUserSecrets(db, fm.user.id);
    let ok = false; let why = null;
    /* With two-step on, re-confirming takes a code — the password alone is
       the one factor somebody at an unlocked machine may already have. */
    if (u.totp_enabled) {
      const c = await secondStep(db, u, req.body?.code, { recovery: false });
      ok = c.ok; why = c;
    } else if (!u.password_hash) {
      /* No code and no password (an account single sign-on opened): neither
         can confirm it, and "that password is not right" would not be why.
         What CAN confirm it is said exactly (review, 2026-11-12): the person's
         passkey if they have one that works; otherwise two-step, first —
         adding a passkey needs this very confirmation, so "use your passkey"
         to somebody with none pointed at a door that does not open. */
      const keys = await usablePasskeys(db, fm.user.id, { cfg: await svc.getConfig(db) });
      return fail(res, 409, 'no_method', keys
        ? 'Your account has no password or two-step code to confirm with: confirm with your passkey (“Use a passkey”).'
        : 'Your account has no password or two-step code to confirm with, and no passkey that can be used. '
          + 'Turn on two-step sign-in on your account page first.');
    } else if (req.body?.password) {
      ok = verifyPassword(String(req.body.password), u.password_hash);
    }
    if (!ok) {
      if (!why || why.why === 'wrong') failed(mine);
      await audit(req, 'auth.stepup_failed', 'user', fm.user.id, why ? { why: why.why } : {});
      if (why?.why === 'key') return fail(res, 503, 'key_changed', why.detail);
      return fail(res, 401, why?.why === 'used' ? 'used_code' : 'bad_credentials', why ? why.detail : 'That password is not right.');
    }
    tries.delete(mine);
    await svc.patchSession(db, fm.session.id, { stepup: true });
    layer.cache.clear();
    await audit(req, 'auth.stepup', 'user', fm.user.id, {});
    return res.json({ ok: true });
  }));

  /* ── two-step: the key that waits, the first code, the ten codes ───────
     THE KEY THAT WAITS IS KEPT FOR HALF AN HOUR (totp_next_*, v191). Every
     opening of this step made a new key. On one phone that never ends: the
     button opens the authenticator, coming back loads the page again, and the
     code from the key just saved is wrong for the new one. The same key is given
     again now, until its first code, half an hour, or "Start with a new key".

     It waits beside the key in use, not in its place, so two-step can move to a
     new phone: an account that has it on may set up the next key after "confirm
     it is you" (a sign-in with a recovery code counts, which is what a person
     with a lost phone has), and the old key opens the account until the new one
     has shown its first code. */
  const KEY_WAITS_MIN = 30;
  /* TURNING IT ON IS CONFIRMED TOO (review, 2026-12-28). A new key and its code
     count as "it is you", so whoever sat down at an unlocked computer could add their
     own phone and then approve a pay run, with no password asked. Not asked again
     straight after a sign-in that cannot go on without two-step. An account with no
     password (single sign-on) has nothing to confirm with, so its sign-in must be
     a new one. The sentence, or null when it may go on. */
  const totpNeeds = (res, fm, u) => (stepupFresh(fm) || (fm.restricted === 'mfa' && !u.totp_enabled) ? null
    : u.password_hash || u.totp_enabled ? fail(res, 403, 'stepup', 'Confirm it is you to continue.')
      : Date.now() - new Date(fm.session.created_at).getTime() < 10 * 60_000 ? null
        : fail(res, 409, 'sign_in_again', 'This account has no password to confirm with. Sign out, sign in again and set up two-step within ten minutes.'));
  app.post('/api/auth/totp/setup', wrap(async (req, res) => {
    const fm = me(req, res, { allowRestricted: true, write: true });
    if (!fm) return undefined;
    noStore(res);
    const u = await svc.getUserSecrets(db, fm.user.id);
    if (u.totp_enabled) {
      if (req.body?.move !== true) return fail(res, 409, 'already', 'Two-step sign-in is already on.');
    }
    { const no = totpNeeds(res, fm, u); if (no) return no; }
    const waiting = u.totp_next_secret && Date.now() - new Date(u.totp_next_at).getTime() < KEY_WAITS_MIN * 60_000 ? unseal(u.totp_next_secret) : null;
    const secret = waiting && req.body?.fresh !== true ? waiting : newTotpSecret();
    if (secret !== waiting) await db.query('UPDATE access_user SET totp_next_secret = $2, totp_next_at = now() WHERE id = $1', [fm.user.id, seal(secret)]);
    return res.json({ secret, uri: otpauthUri(secret, fm.user.email), same: secret === waiting });
  }));
  app.post('/api/auth/totp/enable', wrap(async (req, res) => {
    const fm = me(req, res, { allowRestricted: true, write: true });
    if (!fm) return undefined;
    noStore(res);
    const u = await svc.getUserSecrets(db, fm.user.id);
    const secret = u.totp_next_secret ? unseal(u.totp_next_secret) : null;
    /* Never over itself (security review, 2026-09-28): the code a person had
       just signed in with, replayed here within its 90 seconds, granted step-up,
       replaced the recovery codes and signed the person out everywhere else. A
       key that waits is another key, and with two-step on it takes a fresh
       confirmation as well. */
    if (u.totp_enabled && !secret) return fail(res, 409, 'already', 'Two-step sign-in is already on.');
    { const no = totpNeeds(res, fm, u); if (no) return no; }
    if (!secret) return fail(res, 409, 'no_key', 'There is no key waiting for a code. Start again to get one.');
    const step = verifyTotp(secret, req.body?.code);
    if (step == null) {
      const w = whyNotTotp(secret, req.body?.code, { clock: true });
      return fail(res, 400, 'bad_code', w.why === 'clock'
        ? `That code belongs to another minute: the clock of your phone is about ${w.minutes} ${w.minutes === 1 ? 'minute' : 'minutes'} ${w.ahead ? 'ahead' : 'behind'}. Set the phone to keep the time by itself, then type the code it shows then.`
        : WRONG);
    }
    const codes = newRecoveryCodes();
    await db.query(
      `UPDATE access_user SET totp_enabled = true, totp_secret = totp_next_secret, totp_last_step = $2, recovery_codes = $3,
              totp_next_secret = NULL, totp_next_at = NULL, codes_kept_at = NULL WHERE id = $1`,
      [fm.user.id, step, codes.map((c) => tokenHash(c))]);
    await svc.patchSession(db, fm.session.id, { mfaOk: true, stepup: true });
    await svc.revokeUserSessions(db, fm.user.id, u.totp_enabled ? 'two-step sign-in moved to another phone' : 'two-step sign-in turned on', { except: fm.session.id });
    layer.cache.clear();
    svc.bumpAccess();
    await audit(req, u.totp_enabled ? 'auth.totp_moved' : 'auth.totp_enabled', 'user', fm.user.id, {});
    return res.json({ ok: true, recoveryCodes: codes });
  }));
  /* "I have kept them": said by the person, kept with its day. Until then the
     page asks again at the next sign-in. */
  app.post('/api/auth/recovery/kept', wrap(async (req, res) => {
    const fm = me(req, res, { write: true });
    if (!fm) return undefined;
    if (!fm.user.totp_enabled) return fail(res, 409, 'no_codes', 'There are no recovery codes: two-step sign-in is off.');
    await db.query('UPDATE access_user SET codes_kept_at = now() WHERE id = $1', [fm.user.id]);
    await audit(req, 'auth.recovery_codes_kept', 'user', fm.user.id, {});
    return res.json({ ok: true });
  }));
  app.post('/api/auth/recovery/new', wrap(async (req, res) => {
    const fm = me(req, res, { write: true });
    if (!fm) return undefined;
    noStore(res);
    if (!fm.user.totp_enabled) return fail(res, 409, 'no_codes', 'Turn on two-step sign-in first: the codes come with it.');
    if (!stepupFresh(fm)) return fail(res, 403, 'stepup', 'Confirm it is you to continue.');
    const codes = newRecoveryCodes();
    await db.query('UPDATE access_user SET recovery_codes = $2, codes_kept_at = NULL WHERE id = $1', [fm.user.id, codes.map((c) => tokenHash(c))]);
    await audit(req, 'auth.recovery_codes_made', 'user', fm.user.id, {});
    return res.json({ ok: true, recoveryCodes: codes });
  }));
  app.post('/api/auth/totp/disable', wrap(async (req, res) => {
    const fm = me(req, res, { write: true });
    if (!fm) return undefined;
    const cfg = await svc.getConfig(db);
    if (layer.mfaRequired(cfg, fm)) return fail(res, 403, 'required', 'Two-step sign-in is required for your role.');
    if (!stepupFresh(fm)) return fail(res, 403, 'stepup', 'Confirm it is you to continue.');
    await svc.clearTwoStep(db, fm.user.id);
    await audit(req, 'auth.totp_disabled', 'user', fm.user.id, {});
    return res.json({ ok: true });
  }));

  app.get('/api/auth/sessions', wrap(async (req, res) => {
    const fm = me(req, res);
    if (!fm) return undefined;
    noStore(res);
    const rows = await svc.listSessions(db, fm.user.id);
    return res.json({ current: fm.session.id.slice(0, 12), sessions: rows });
  }));
  app.post('/api/auth/sessions/revoke', wrap(async (req, res) => {
    const fm = me(req, res, { write: true });
    if (!fm) return undefined;
    const prefix = String(req.body?.id || '');
    if (req.body?.all === true) {
      const n = await svc.revokeUserSessions(db, fm.user.id, 'signed out everywhere', { except: fm.session.id });
      await audit(req, 'auth.sessions_revoked', 'user', fm.user.id, { n });
      return res.json({ ok: true, revoked: n });
    }
    if (!/^[0-9a-f]{12}$/.test(prefix)) return fail(res, 400, 'bad_request', 'Which session?');
    const { rowCount } = await db.query(
      `UPDATE access_session SET revoked_at = now(), revoked_reason = 'signed out from account page'
        WHERE user_id = $1 AND left(id, 12) = $2 AND revoked_at IS NULL`, [fm.user.id, prefix]);
    svc.bumpAccess();
    await audit(req, 'auth.session_revoked', 'user', fm.user.id, {});
    return res.json({ ok: true, revoked: rowCount });
  }));

  app.post('/api/auth/prefs', wrap(async (req, res) => {
    const fm = me(req, res, { write: true });
    if (!fm) return undefined;
    const look = req.body?.look;
    const prefs = { ...(fm.user.prefs || {}) };
    /* The look is no longer a choice (Classic removed, 2026-12-25): a stored
       one is dropped, and a request to set one changes nothing. */
    void look;
    delete prefs.look;
    await svc.updateUser(db, fm.user.id, { prefs });
    layer.cache.clear();
    return res.json({ ok: true, prefs });
  }));

  /* The Owner previewing a role: read-only, audited, on this session only. */
  app.post('/api/auth/preview', wrap(async (req, res) => {
    const fm = me(req, res, { write: true });
    if (!fm) return undefined;
    if (!isOwner(fm)) return fail(res, 403, 'not_allowed', 'Only the Owner can preview a role.');
    const role = req.body?.role || null;
    const fleet = role && req.body?.fleet ? String(req.body.fleet) : null;
    const r = role ? await svc.roleByCode(db, role) : null;
    if (role && (!r || role === 'OWN')) return fail(res, 400, 'bad_role', 'Choose a role from the list.');
    if (fleet && !(await svc.allFleets(db)).some((f) => f.id === fleet)) return fail(res, 400, 'bad_fleet', 'Choose a fleet from the list.');
    await svc.patchSession(db, fm.session.id, { viewAs: role, viewAsFleet: fleet });
    layer.cache.clear();
    await audit(req, role ? 'access.preview_started' : 'access.preview_ended', 'role', role, role ? { name: r.name, fleet } : {});
    return res.json({ ok: true, preview: role, fleet });
  }));

  /* Showing a masked class in full, for ten minutes, on this session only —
     with a reason, after re-confirming, and recorded (ULM-DESIGN §6.2). Only
     a class the role holds MASKED can be revealed: reveal is not a way round
     a class the role does not hold at all. */
  app.post('/api/auth/reveal', wrap(async (req, res) => {
    const fm = me(req, res, { write: true });
    if (!fm) return undefined;
    if (fm.access.preview) return fail(res, 403, 'preview', 'You are previewing a role, which is read-only.');
    const cls = String(req.body?.class || '');
    if (!CLASS_CODES.includes(cls) || fm.access.levelsAny?.[cls] !== 'M') {
      return fail(res, 403, 'not_allowed', 'Only something your role sees masked can be shown in full.');
    }
    const reason = String(req.body?.reason || '').trim();
    if (reason.length < MIN_REASON) return fail(res, 400, 'reason', 'Say why you need to see it in full.');
    if (!stepupFresh(fm)) return fail(res, 403, 'stepup', 'Confirm it is you to continue.');
    const until = Date.now() + 10 * 60_000;
    const cur = layer.reveals.get(fm.session.id) || {};
    cur[cls] = until;
    layer.reveals.set(fm.session.id, cur);
    if (layer.reveals.size > 5000) layer.reveals.delete(layer.reveals.keys().next().value);
    await audit(req, 'access.reveal', 'class', cls, { reason, view: String(req.body?.view || '').slice(0, 120), minutes: 10 });
    return res.json({ ok: true, class: cls, until: new Date(until).toISOString() });
  }));

  /* Asking for access from a page that said "not shown to your role". */
  app.post('/api/auth/request', wrap(async (req, res) => {
    const fm = me(req, res, { write: true });
    if (!fm) return undefined;
    const reason = String(req.body?.reason || '').trim();
    if (reason.length < MIN_REASON) return fail(res, 400, 'reason', 'Say briefly why you need it.');
    /* A page can leave several things out; the first one stays `class`, as before. */
    const classes = [...new Set([req.body?.class, ...(Array.isArray(req.body?.classes) ? req.body.classes : [])])].filter((c) => CLASS_CODES.includes(c));
    const cls = classes[0] || null;
    const role = ROLE[req.body?.role] || null;
    const open = await svc.listRequests(db, { status: 'open', userId: fm.user.id });
    if (open.length >= 10) return fail(res, 429, 'too_many', 'You already have ten open requests.');
    /* Pressed twice for the same page and the same things: the one request, not two. */
    const view = String(req.body?.view || '').slice(0, 120);
    const same = open.find((o) => o.view === view && [...(o.classes || (o.class_code ? [o.class_code] : []))].sort().join() === [...classes].sort().join());
    if (same) return res.json({ ok: true, id: same.id, already: true });
    const r = await svc.createRequest(db, { userId: fm.user.id, view, classCode: cls, classes: classes.length ? classes : null,
      roleCode: role?.code || null, reason });
    await audit(req, 'access.requested', 'request', r.id, { view: r.view, class: cls, classes, role: role?.code });
    return res.json({ ok: true, id: r.id });
  }));
  app.get('/api/auth/requests', wrap(async (req, res) => {
    const fm = me(req, res);
    if (!fm) return undefined;
    noStore(res);
    return res.json({ requests: await svc.listRequests(db, { userId: fm.user.id }) });
  }));

  /* A wall display signs in with its device token once; the token becomes a
     cookie so the screen survives a reload. */
  app.post('/api/auth/device', wrap(async (req, res) => {
    noStore(res);
    const at = `dev:${addressOf(req)}`;
    if (failures(at) >= 20) return slowDown(res);
    const d = await svc.deviceForToken(db, String(req.body?.token || ''));
    if (!d || d.kind === 'tool') { failed(at); return fail(res, 401, 'bad_device', 'This screen link is not valid. Ask the Owner for a new one.'); }
    setCookie(res, req, DEV, String(req.body.token), { maxAge: 365 * 86400 });
    await appendAudit(db, { actorLabel: `device:${d.name}`, action: 'auth.device_signed_in', subjectType: 'device', subjectId: d.id, detail: {}, ip: addressOf(req) });
    return res.json({ ok: true, name: d.name });
  }));

  /* ═════════════════ managing access ═════════════════ */

  app.get('/api/access/overview', wrap(async (req, res) => {
    const fm = manager(req, res);
    if (!fm) return undefined;
    noStore(res);
    const [users, teams, grants, custom, requests, devices, cfg, owners, fleets, state] = await Promise.all([
      svc.listUsers(db), svc.listTeams(db), svc.listGrants(db, {}), svc.customRoles(db),
      svc.listRequests(db, { status: 'open' }), svc.listDevices(db), svc.getConfig(db, { fresh: true }),
      svc.activeOwners(db), svc.allFleets(db), peopleState(db, { owner: isOwner(fm) })]);
    /* When each role would start if this reader gave it now, so the form can say
       "starts at once" or "waits for …" before anything is pressed. */
    const starts = {};
    const ctx = { owners, cfg, custom, all: fm.access.allFleets };
    for (const r of [...ROLES, ...Object.values(custom)]) if (!r.device) starts[r.code] = await grantDecision(fm, r, null, { ctx });
    /* What waits in the reviews, for the count on the first page and the tab. */
    const reviews = await reviewsWaiting(db, { actor: { id: fm.user.id, owner: isOwner(fm), manager: true } });
    return res.json({
      users: users.map((u) => ({ ...u, ...state[u.id] })), starts, ways: appSends({ mailHttp: reportHttp, smsSend }), text_parts: textParts(), teams, grants, requests, devices, reviews, joins: await openJoins(db), owners: owners.map((o) => o.id), fleets,
      roles: [...ROLES.map((r) => ({ ...r, builtin: true })), ...Object.values(custom)],
      classes: CLASSES, caps: CAPS,
      config: { mode: cfg.mode, mfa: cfg.mfa, cash_stepup_aed: cfg.cash_stepup_aed, sms_cash: cfg.sms_cash, sms_trip: cfg.sms_trip, sms_target: cfg.sms_target, sms_receipt: cfg.sms_receipt || 'off', sms_person: cfg.sms_person || 'on',
        low_trips_min: cfg.low_trips_min,
        idle_minutes: cfg.idle_minutes, session_days: cfg.session_days,
        single_owner_delay_hours: cfg.single_owner_delay_hours },
      me: { id: fm.user.id, owner: isOwner(fm), levels: fm.access.levels, caps: fm.access.caps, scope: fm.access.scope },
    });
  }));

  /* The ceiling and the second-Owner rule, in one place: one invitation, a list of
     a hundred, a grant and an answered request all ask here. Returns
     { status, effectiveAt, hours, waitsFor, why } or { refuse }.

     AN ACCESS ADMIN HOLDS NO BUSINESS RECORD, so under the ceiling alone they could
     give nobody but another Access admin anything at all: "You cannot give access you
     do not hold yourself", for a Dispatcher (measured, 2026-12-28). Decided in §17.2
     point 7: an ordinary role — one that opens none of the sensitive records and no
     right over access or logins (access_model.js roleIsSensitive) — starts at once
     from them; a sensitive one is prepared and an Owner approves it; the Owner role is
     an Owner's to give. The Owners are told of every role an Access admin gives
     (golive_routes.js tellOwners). For an Owner the ceiling stands as it was.

     `ctx` (invite.js context) spares a list of people the same three reads each. */
  async function grantDecision(fm, role, fleets, { targetUserId = null, ctx = null } = {}) {
    if (!role) return { refuse: 'Choose a role.' };
    if (role.device) return { refuse: 'That role is for a screen, not a person. Add it under Screens.' };
    const owner = isOwner(fm);
    if (!owner && role.code === 'OWN') return { refuse: 'Only an Owner can make somebody an Owner.' };
    if (owner && !covers({ levels: fm.access.levels, caps: fm.access.caps }, role)) return { refuse: 'You cannot give access you do not hold yourself.' };
    const all = fm.access.allFleets;
    const want = fleets && fleets.length ? fleets : all;
    if (want.some((f) => !all.includes(f))) return { refuse: 'Unknown fleet.' };
    if (want.some((f) => !fm.access.scope.includes(f))) return { refuse: 'You can only give access to your own fleets.' };
    /* Their pages count every fleet together and stay shut to a reader of one: a
       cashier of one fleet could open nothing they were hired for (§17.2 point 12). */
    if (want.length < all.length && wholeCompany(role)) return { refuse: `The ${role.name} role always covers every fleet: its pages count all fleets together and stay closed to a person of one.` };
    if (targetUserId != null && Number(targetUserId) === Number(fm.user.id)) {
      return { refuse: 'You cannot give access to yourself. Ask another Owner or Access admin.' };
    }
    if (!roleIsSensitive(role)) return { status: 'active' };
    const owners = ctx?.owners || await svc.activeOwners(db);
    const cfg = ctx?.cfg || await svc.getConfig(db, { fresh: true });
    const others = owners.filter((o) => o.id !== fm.user.id).map((o) => o.name || o.email);
    if (!owner) return { status: 'pending', waitsFor: others, why: 'This role needs an Owner to approve it.' };
    /* While sign-in is optional anybody opens every page without an account, so
       waiting protects nothing, and it stopped the first Owner from inviting the
       cash desk before the day (§17.2 point 6). The other Owners are told. */
    if (cfg.mode !== 'enforced') return { status: 'active' };
    if (owners.length > 1) return { status: 'pending', waitsFor: others, why: 'This role needs a second Owner to approve it.' };
    /* The only Owner: once sign-in is required, the grant waits (§6.4). */
    const hours = Number(cfg.single_owner_delay_hours ?? 24);
    if (hours > 0) {
      return { status: 'active', hours, effectiveAt: new Date(Date.now() + hours * 3600_000).toISOString(),
        why: `There is only one Owner, so this role takes effect in ${hours} hours. Add a second Owner to approve grants at once.` };
    }
    return { status: 'active' };
  }

  const parseFleets = (v) => (Array.isArray(v) ? v.map(String).filter(Boolean) : null);
  const parseExpiry = (v) => {
    if (!v) return null;
    const d = new Date(v);
    return Number.isNaN(d.getTime()) || d.getTime() <= Date.now() ? 'bad' : d.toISOString();
  };

  app.post('/api/access/users', wrap(async (req, res) => {
    const fm = manager(req, res, { write: true, stepup: true });
    if (!fm) return undefined;
    /* The rules, the account and the roles: invite.js, the same for a list. */
    const teamIds = Array.isArray(req.body?.teams) ? req.body.teams.map(Number).filter(Boolean) : [];
    const reason = String(req.body?.reason || '').trim();
    const grants = (Array.isArray(req.body?.grants) ? req.body.grants : []).map((g) => ({ role: g.role, fleets: parseFleets(g.fleets), expires_at: g.expires_at }));
    const who = await decide(db, fm, { n: 1, name: req.body?.name, email: req.body?.email, mobile: req.body?.mobile, grants },
      { grantDecision, parseExpiry, ctx: await context(db, fm), reason });
    if (who.problems.length) {
      return fail(res, who.codes[0] === 'exists' ? 409 : who.codes[0] === 'refused' ? 403 : 400, who.codes[0], who.problems.join(' '));
    }
    /* …and every team's roles, by the same rules: being in a team gives a person its
       roles, so an invitation into the Finance team is held like the role itself
       (2026-12-28: it was checked by nothing, neither the ceiling nor a second Owner). */
    const joins = [];
    for (const t of await svc.listTeams(db)) {
      if (!teamIds.includes(t.id)) continue;
      const d = await decideJoin(db, { teamId: t.id, decide: (role, fleets) => grantDecision(fm, role, fleets) });
      if (d.refuse) return fail(res, 403, 'refused', `${t.name}: ${d.refuse}`);
      joins.push({ team: t, d });
    }
    if (joins.length !== new Set(teamIds).size) return fail(res, 404, 'not_found', 'There is no such team.');
    const waits = (d) => d.status === 'pending' || Boolean(d.effectiveAt);
    const user = await inTx(db, async (c) => {
      const u = await save(c, who, { by: fm.user.id, reason, teams: joins.filter((j) => !waits(j.d)).map((j) => j.team.id) });
      for (const { team, d } of joins) if (waits(d)) await askJoin(c, { teamId: team.id, userId: u.id, by: fm.user.id, effectiveAt: d.effectiveAt || null });
      return u;
    });
    layer.cache.clear();
    await audit(req, 'access.user_invited', 'user', user.id, {
      grants: who.grants.map((x) => ({ role: x.role.code, fleets: x.fleets, status: x.d.status, expires: x.exp })),
      teams: joins.map((j) => j.team.id), reason });
    const l = await issueLink(db, { fm, owner: isOwner(fm), target: user, via: req.body?.send ?? req.body?.via ?? null, mailHttp: reportHttp, smsSend });
    return res.json({ ok: true, user, link: l.link || null, sent: l.sent || null, detail: l.refuse || null, expiresInDays: 7,
      notes: [...who.grants.filter((x) => x.d.why).map((x) => `${x.role.name}: ${x.d.why}`), ...joins.filter((j) => j.d.why).map((j) => `${j.team.name}: ${j.d.why}`)] });
  }));

  /* Suspending or offboarding may remove an Owner: one at a time (service.js). */
  const personAction = async (req, res) => {
    const fm = manager(req, res, { write: true, stepup: true });
    if (!fm) return undefined;
    const id = Number(req.params.id);
    const target = await svc.getUser(db, id);
    if (!target) return fail(res, 404, 'not_found', 'No such person.');
    const action = String(req.body?.action || '');
    const reason = String(req.body?.reason || '').trim();
    if (id === fm.user.id && ['suspend', 'offboard'].includes(action)) {
      return fail(res, 403, 'self', 'You cannot suspend or offboard yourself.');
    }
    /* The last Owner cannot be removed. */
    const owners = await svc.activeOwners(db);
    const targetIsOwner = owners.some((o) => o.id === id);
    if (targetIsOwner && !isOwner(fm)) return fail(res, 403, 'not_allowed', 'Only an Owner can change another Owner.');
    if (targetIsOwner && owners.length === 1 && ['suspend', 'offboard'].includes(action)) {
      return fail(res, 403, 'last_owner', 'This is the only Owner. Make someone else an Owner first.');
    }
    /* THE CEILING, FOR ACCOUNTS AS WELL AS GRANTS.
       ─────────────────────────────────────────────────────────────────────
       An Access admin cannot GIVE access they do not hold (grantDecision).
       They could still TAKE it: a password-reset link for a Finance manager
       comes back in this response, a two-step reset clears the second
       factor, and the account is theirs — with CASH and the commit action,
       and every act recorded under the victim's name (security review,
       2026-09-28). So an action on an account is held to the same ceiling as
       a grant: the manager must hold everything the person holds or is
       waiting for (a pending grant is access the account will have). An
       Owner holds everything and passes. Suspending and signing out are
       exempt: they only take access away, and are how a compromised
       account is stopped by whoever notices first.

       A LINK THAT CANNOT BE TAKEN IS NOT HELD TO THE CEILING (2026-12-28). For
       an Access admin the link goes to the person's own address and the answer
       never carries it, so there is nothing to collect, and a forgotten
       password no longer waits for the one Owner. Except for the people who
       manage access: an Owner's or an Access admin's account, held or waiting,
       is an Owner's to open again (issueLink, golive_routes.js, §17.2 point 7).
       Clearing two-step stays under the ceiling. */
    if (!isOwner(fm) && !['suspend', 'signout', 'reset'].includes(action)) {
      const theirs = computeAccess({ grants: await svc.heldOrWaiting(db, id), roles: await svc.customRoles(db),
        allFleets: fm.access.allFleets });
      if (action === 'reset') {
        if (theirs.capsAny.includes('access.manage')) return fail(res, 403, 'ceiling', 'Only an Owner can send a link to an Owner or an Access admin. For your own account use "Forgot your password?" on the sign-in page.');
      } else if (!covers({ levels: fm.access.levels, caps: fm.access.caps }, { levels: theirs.levelsAny, caps: theirs.capsAny })) {
        return fail(res, 403, 'ceiling', 'This person holds access you do not hold yourself, so only an Owner can do that.');
      }
    }
    let offLists = null; // the e-mail lists a stopped person was taken off (src/email_lists.js)
    if (action === 'rename') {
      await svc.updateUser(db, id, { name: svc.cleanName(req.body?.name) });
    } else if (action === 'suspend') {
      if (reason.length < MIN_REASON) return fail(res, 400, 'reason', 'Say why.');
      await svc.updateUser(db, id, { status: 'suspended', suspended_reason: reason });
      await svc.revokeUserSessions(db, id, 'suspended');
      offLists = await takeOffLists(reportQ, target.email, fm.user.email);
    } else if (action === 'reinstate') {
      /* Back to active if they had finished setting up: a password, or — for
         an account single sign-on opened, which has none — a link or a
         passkey still in place (review, 2026-11-12: it went back to
         'invited', and then nothing could open it). Offboarding removes
         both, so a rehire still starts from an invitation. */
      const done = Boolean(target.password_changed_at) || await otherWayIn(db, id);
      await svc.updateUser(db, id, { status: done ? 'active' : 'invited', suspended_reason: null });
      /* …and restarts the 60-day clock: without this the hourly dormancy
         sweep suspended a reinstated person again within the hour (REV). */
      await markReinstated(db, id);
    } else if (action === 'offboard') {
      if (reason.length < MIN_REASON) return fail(res, 400, 'reason', 'Say why.');
      await svc.updateUser(db, id, { status: 'offboarded', offboarded_at: new Date().toISOString(), suspended_reason: reason });
      await svc.revokeUserSessions(db, id, 'offboarded');
      for (const g of await svc.listGrants(db, { userId: id })) await svc.endGrant(db, g.id, fm.user.id);
      for (const t of await svc.teamsOf(db, id)) await svc.setMember(db, t.id, id, false);
      await dropJoins(db, { userId: id, by: fm.user.id });
      await svc.endLinks(db, id);
      /* Every way in goes, not only the sessions: a rehire starts afresh. */
      await removePasskeys(db, id);
      await unlinkSso(db, id);
      offLists = await takeOffLists(reportQ, target.email, fm.user.email);
    } else if (action === 'reset') {
      const l = await issueLink(db, { fm, owner: isOwner(fm), target, via: req.body?.send ?? req.body?.via ?? null, mailHttp: reportHttp, smsSend });
      if (l.refuse) return fail(res, l.status, l.error, l.refuse);
      await audit(req, 'access.link_issued', 'user', id, { purpose: l.purpose, email: l.sent.email, text: l.sent.text });
      noStore(res);
      return res.json({ ok: true, ...(l.link ? { link: l.link } : {}), sent: l.sent, hours: l.hours });
    } else if (action === 'signout') {
      const n = await svc.revokeUserSessions(db, id, `signed out by ${svc.recordName(fm.user)}`);
      await audit(req, 'access.sessions_revoked', 'user', id, { n });
      return res.json({ ok: true, revoked: n });
    } else if (action === 'reset_mfa') {
      await svc.clearTwoStep(db, id);
      await svc.revokeUserSessions(db, id, 'two-step reset by admin');
    } else if (action === 'remove_passkeys') {
      /* A lost or stolen phone: its passkeys and the sessions they opened. */
      await removePasskeys(db, id);
      await svc.revokeUserSessions(db, id, 'passkeys removed by admin');
    } else if (action === 'unlink_sso') {
      /* The provider's ACCOUNT is no longer this person's (handed to somebody
         else, or replaced by a new one for them): the link goes, and so does
         every session, since a sign-on may have opened one. NOT for a mailbox
         given to somebody else: the link is what refuses the address's new
         holder, and once it is gone the next verified sign-on for the address
         links afresh to this account — offboard instead (review, 2026-11-12;
         signin_methods_admin.js says so on the page). */
      await unlinkSso(db, id);
      await svc.revokeUserSessions(db, id, 'single sign-on unlinked by admin');
    } else {
      return fail(res, 400, 'bad_action', 'Unknown action.');
    }
    layer.cache.clear();
    await audit(req, `access.user_${action}`, 'user', id, { reason, lists: offLists?.length ? offLists : undefined });
    return res.json({ ok: true, user: await svc.getUser(db, id),
      ...(offLists?.length ? { off_lists: offLists, note: `Their address was taken off these e-mail lists: ${offLists.join(', ')}.` } : {}) });
  };
  app.post('/api/access/users/:id', wrap((req, res) => (['suspend', 'offboard'].includes(String(req.body?.action || ''))
    ? svc.ownersOneAtATime(() => personAction(req, res)) : personAction(req, res))));

  app.post('/api/access/grants', wrap(async (req, res) => {
    const fm = manager(req, res, { write: true, stepup: true });
    if (!fm) return undefined;
    const userId = req.body?.userId ? Number(req.body.userId) : null;
    const teamId = req.body?.teamId ? Number(req.body.teamId) : null;
    if (!userId === !teamId) return fail(res, 400, 'bad_request', 'Give the grant to a person or a team.');
    if (userId && !(await svc.getUser(db, userId))) return fail(res, 404, 'not_found', 'No such person.');
    const role = await svc.roleByCode(db, req.body?.role);
    const fleets = parseFleets(req.body?.fleets);
    const exp = parseExpiry(req.body?.expires_at);
    if (exp === 'bad') return fail(res, 400, 'bad_expiry', 'An end date must be in the future.');
    if (role?.timeboxed && !exp) return fail(res, 400, 'needs_expiry', 'The Auditor role must have an end date.');
    { const no = svc.ownerRule(role, { expires: exp, team: teamId }); if (no) return fail(res, 400, 'owner_role', no); }
    /* Why, for a role that opens sensitive records. For a Dispatcher the role says it. */
    const reason = String(req.body?.reason || '').trim();
    if (role && roleIsSensitive(role) && reason.length < MIN_REASON) return fail(res, 400, 'reason', `Say briefly why: the ${role.name} role opens sensitive records.`);
    /* A grant to a team the grantor is in is a grant to themselves. */
    if (teamId) {
      const teams = await svc.listTeams(db);
      const t = teams.find((x) => x.id === teamId);
      if (!t) return fail(res, 404, 'not_found', 'No such team.');
      if (t.members.includes(fm.user.id)) return fail(res, 403, 'refused', 'You are in this team, so this would give access to yourself.');
    }
    const d = await grantDecision(fm, role, fleets, { targetUserId: userId });
    if (d.refuse) return fail(res, 403, 'refused', d.refuse);
    const g = await svc.createGrant(db, { userId, teamId, roleCode: role.code, fleets, expiresAt: exp,
      effectiveAt: d.effectiveAt || null, status: d.status, reason, by: fm.user.id });
    layer.cache.clear();
    await audit(req, 'access.grant_created', userId ? 'user' : 'team', userId || teamId,
      { grant: g.id, role: role.code, fleets, expires: exp, status: d.status, reason });
    return res.json({ ok: true, grant: g, note: d.why || null });
  }));

  /* One role approved by an Owner who did not ask for it: → null, or why not. */
  const approveOne = async (req, fm, id, teams) => {
    const g = await svc.getGrant(db, id);
    if (!g || g.status !== 'pending') return { status: 404, error: 'not_found', why: 'Nothing waiting to approve.' };
    if (g.granted_by === fm.user.id) return { status: 403, error: 'self', why: 'Someone other than the person who asked must approve it.' };
    if (g.user_id === fm.user.id) return { status: 403, error: 'self', why: 'You cannot approve access for yourself.' };
    if (g.team_id && teams.find((x) => x.id === g.team_id)?.members.includes(fm.user.id)) return { status: 403, error: 'self', why: 'You are in this team.' };
    const out = await svc.approveGrant(db, g.id, fm.user.id);
    if (!out) return { status: 404, error: 'not_found', why: 'Nothing waiting to approve.' };
    await audit(req, 'access.grant_approved', 'grant', g.id, { role: g.role_code, user: g.user_id, team: g.team_id });
    return { grant: out };
  };
  app.post('/api/access/grants/:id/approve', wrap(async (req, res) => {
    const fm = manager(req, res, { write: true, stepup: true });
    if (!fm) return undefined;
    if (!isOwner(fm)) return fail(res, 403, 'not_allowed', 'Only an Owner approves these.');
    const r = await approveOne(req, fm, Number(req.params.id), await svc.listTeams(db));
    if (r.why) return fail(res, r.status, r.error, r.why);
    layer.cache.clear();
    return res.json({ ok: true, grant: r.grant });
  }));
  /* The list, unticked where the Owner was not sure: each one by the rule above, so
     a line they may not approve is refused by name and the others still go in. */
  app.post('/api/access/grants/approve', wrap(async (req, res) => {
    const fm = manager(req, res, { write: true, stepup: true });
    if (!fm) return undefined;
    if (!isOwner(fm)) return fail(res, 403, 'not_allowed', 'Only an Owner approves these.');
    const ids = [...new Set((Array.isArray(req.body?.ids) ? req.body.ids : []).map(Number).filter(Boolean))].slice(0, 200);
    if (!ids.length) return fail(res, 400, 'nobody', 'Choose at least one.');
    const teams = await svc.listTeams(db); const approved = []; const refused = [];
    for (const id of ids) { const r = await approveOne(req, fm, id, teams); if (r.why) refused.push({ id, why: r.why }); else approved.push(id); }
    layer.cache.clear();
    return res.json({ ok: true, approved, refused });
  }));
  app.post('/api/access/grants/:id/revoke', wrap((req, res) => svc.ownersOneAtATime(async () => {
    const fm = manager(req, res, { write: true, stepup: true });
    if (!fm) return undefined;
    const g = await svc.getGrant(db, Number(req.params.id));
    if (!g) return fail(res, 404, 'not_found', 'No such grant.');
    if (g.role_code === 'OWN') {
      if (!isOwner(fm)) return fail(res, 403, 'not_allowed', 'Only an Owner can remove an Owner.');
      const owners = await svc.activeOwners(db);
      if (g.status === 'active' && owners.length <= 1 && owners.some((o) => o.id === g.user_id)) {
        return fail(res, 403, 'last_owner', 'This is the only Owner. Make someone else an Owner first.');
      }
    }
    const out = await svc.endGrant(db, g.id, fm.user.id, g.status === 'pending' ? 'declined' : 'revoked');
    layer.cache.clear();
    await audit(req, 'access.grant_revoked', 'grant', g.id, { role: g.role_code, user: g.user_id, team: g.team_id, was: g.status, reason: req.body?.reason || '' });
    return res.json({ ok: true, grant: out });
  })));

  app.post('/api/access/teams', wrap(async (req, res) => {
    const fm = manager(req, res, { write: true });
    if (!fm) return undefined;
    const name = String(req.body?.name || '').trim();
    if (name.length < 2) return fail(res, 400, 'bad_name', 'Name the team.');
    try {
      const t = await svc.createTeam(db, { name, description: req.body?.description || '', leadUserId: req.body?.lead || null, by: fm.user.id });
      await audit(req, 'access.team_created', 'team', t.id, { name });
      return res.json({ ok: true, team: t });
    } catch (e) {
      if (/unique/i.test(String(e))) return fail(res, 409, 'exists', 'A team with that name exists.');
      throw e;
    }
  }));
  app.post('/api/access/teams/:id', wrap(async (req, res) => {
    const fm = manager(req, res, { write: true, stepup: Boolean(req.body?.member) });
    if (!fm) return undefined;
    const id = Number(req.params.id);
    const team = (await svc.listTeams(db)).find((t) => t.id === id);
    if (!team) return fail(res, 404, 'not_found', 'No such team.');
    if (req.body?.member) {
      const uid = Number(req.body.member.userId);
      if (!(Number.isInteger(uid) && uid > 0)) return fail(res, 400, 'bad_person', 'Choose a person.');
      if (uid === fm.user.id && req.body.member.on) return fail(res, 403, 'self', 'You cannot add yourself to a team.');
      /* Adding someone to a team gives them the team's grants: the ceiling
         and the second Owner apply exactly as if each grant were given
         directly (./team_joins.js). */
      if (req.body.member.on && !team.members.includes(uid)) {
        const person = await svc.getUser(db, uid);
        if (!person || person.status === 'offboarded') return fail(res, 404, 'not_found', 'No such person.');
        const d = await decideJoin(db, { teamId: id, decide: (role, fleets) => grantDecision(fm, role, fleets, { targetUserId: uid }) });
        if (d.refuse) return fail(res, 403, 'refused', /you do not hold/.test(d.refuse) ? 'This team gives access you do not hold yourself.' : d.refuse);
        if (d.status === 'pending' || d.effectiveAt) {
          const join = await askJoin(db, { teamId: id, userId: uid, by: fm.user.id, effectiveAt: d.effectiveAt || null });
          if (join) await audit(req, 'access.team_join_asked', 'team', id, { user: uid, join, effective_at: d.effectiveAt || null });
          return res.json({ ok: true, waiting: true, effective_at: d.effectiveAt || null,
            note: d.why?.replace('This role needs', 'This team gives a sensitive role, so it needs').replace('so this role takes effect', 'so this place in the team starts') || null });
        }
      }
      if (!req.body.member.on) await dropJoins(db, { userId: uid, teamId: id, by: fm.user.id });
      await svc.setMember(db, id, uid, Boolean(req.body.member.on), fm.user.id);
      await audit(req, req.body.member.on ? 'access.team_member_added' : 'access.team_member_removed', 'team', id, { user: uid });
    } else {
      await svc.updateTeam(db, id, { name: req.body?.name, description: req.body?.description,
        leadUserId: req.body?.lead === undefined ? undefined : (req.body.lead ? Number(req.body.lead) : null),
        archived: req.body?.archived === true });
      const lead = req.body?.lead === undefined ? team.lead_user_id : Number(req.body.lead) || null;
      await audit(req, 'access.team_updated', 'team', id, { archived: req.body?.archived === true || undefined,
        before: { name: team.name, lead: team.lead_user_id }, after: { name: req.body?.name || team.name, lead } });
    }
    layer.cache.clear();
    return res.json({ ok: true });
  }));

  /* A place in a team that waits: another Owner's yes or no. */
  app.post('/api/access/joins/:id', wrap(async (req, res) => {
    const fm = manager(req, res, { write: true, stepup: Boolean(req.body?.approve) });
    if (!fm) return undefined;
    const j = (await openJoins(db)).find((x) => x.id === Number(req.params.id));
    if (!j) return fail(res, 404, 'not_found', 'Nothing waits under that number.');
    if (!req.body?.approve) {
      if (!isOwner(fm) && j.asked_by !== fm.user.id) return fail(res, 403, 'not_allowed', 'Only an Owner, or the person who asked, can take this back.');
      await declineJoin(db, j.id, fm.user.id);
      await audit(req, 'access.team_join_declined', 'team', j.team_id, { user: j.user_id, join: j.id });
      return res.json({ ok: true });
    }
    if (!isOwner(fm)) return fail(res, 403, 'not_allowed', 'Only an Owner approves these.');
    if (j.status !== 'pending') return fail(res, 409, 'waiting', 'This starts by itself when its time comes.');
    if (j.asked_by === fm.user.id) return fail(res, 403, 'self', 'Someone other than the person who asked must approve it.');
    if (j.user_id === fm.user.id) return fail(res, 403, 'self', 'You cannot approve access for yourself.');
    await approveJoin(db, j.id, fm.user.id);
    layer.cache.clear();
    await audit(req, 'access.team_member_added', 'team', j.team_id, { user: j.user_id, join: j.id, asked_by: j.asked_by });
    return res.json({ ok: true });
  }));

  app.post('/api/access/roles', wrap(async (req, res) => {
    const fm = manager(req, res, { write: true, stepup: true });
    if (!fm) return undefined;
    const name = String(req.body?.name || '').trim();
    if (name.length < 2) return fail(res, 400, 'bad_name', 'Name the role.');
    const levels = Object.fromEntries(Object.entries(req.body?.levels || {})
      .filter(([c, l]) => CLASS_CODES.includes(c) && ['F', 'M', 'A'].includes(l)));
    const caps = (req.body?.caps || []).filter((c) => CAP_CODES.includes(c));
    if (!covers({ levels: fm.access.levels, caps: fm.access.caps }, { levels, caps })) {
      return fail(res, 403, 'refused', 'A role you make cannot hold more than you do.');
    }
    const code = `C_${name.toUpperCase().replace(/[^A-Z0-9]+/g, '_').slice(0, 20)}_${newToken(3).replace(/[^A-Za-z0-9]/g, '').slice(0, 4).toUpperCase()}`;
    await svc.createRole(db, { code, name, description: req.body?.description || '', basedOn: req.body?.basedOn || null, levels, caps, by: fm.user.id });
    await audit(req, 'access.role_created', 'role', code, { name, levels, caps });
    return res.json({ ok: true, code });
  }));

  app.get('/api/access/requests', wrap(async (req, res) => {
    const fm = manager(req, res);
    if (!fm) return undefined;
    noStore(res);
    return res.json({ requests: await svc.listRequests(db, { status: req.query.status || null }) });
  }));
  app.post('/api/access/requests/:id', wrap(async (req, res) => {
    const fm = manager(req, res, { write: true, stepup: Boolean(req.body?.approve) });
    if (!fm) return undefined;
    const id = Number(req.params.id);
    const r = (await svc.listRequests(db, { status: 'open' })).find((x) => x.id === id);
    if (!r) return fail(res, 404, 'not_found', 'No open request with that number.');
    if (r.user_id === fm.user.id) return fail(res, 403, 'self', 'Someone else must decide your own request.');
    const reason = String(req.body?.reason || '').trim();
    if (!req.body?.approve) {
      await svc.decideRequest(db, id, { status: 'declined', by: fm.user.id, reason });
      await audit(req, 'access.request_declined', 'request', id, { user: r.user_id, reason });
      return res.json({ ok: true });
    }
    const role = await svc.roleByCode(db, req.body?.role);
    const exp = parseExpiry(req.body?.expires_at);
    if (exp === 'bad') return fail(res, 400, 'bad_expiry', 'An end date must be in the future.');
    if (role?.timeboxed && !exp) return fail(res, 400, 'needs_expiry', `The ${role.name} role must have an end date.`);
    { const no = svc.ownerRule(role, { expires: exp }); if (no) return fail(res, 400, 'owner_role', no); }
    const d = await grantDecision(fm, role, parseFleets(req.body?.fleets), { targetUserId: r.user_id });
    if (d.refuse) return fail(res, 403, 'refused', d.refuse);
    const g = await svc.createGrant(db, { userId: r.user_id, roleCode: role.code, fleets: parseFleets(req.body?.fleets),
      expiresAt: exp, effectiveAt: d.effectiveAt || null, status: d.status, reason: `request #${id}: ${reason || r.reason}`, by: fm.user.id });
    await svc.decideRequest(db, id, { status: 'approved', by: fm.user.id, reason, grantId: g.id });
    layer.cache.clear();
    await audit(req, 'access.request_approved', 'request', id, { user: r.user_id, grant: g.id, role: role.code, expires: exp });
    return res.json({ ok: true, grant: g, note: d.why || null });
  }));

  app.get('/api/access/audit', wrap(async (req, res) => {
    const fm = me(req, res);
    if (!fm) return undefined;
    if (!fm.access.levels.AUDIT) return fail(res, 403, 'withheld', 'Not shown to your role: the audit log. The Owner, Access admins and Auditors can see it.', { class: 'AUDIT' });
    noStore(res);
    const limit = Math.min(500, Math.max(10, Number(req.query.limit) || 200));
    const before = Number(req.query.before) || null;
    const { rows } = await db.query(
      `SELECT id, at, actor_id, actor_label, action, subject_type, subject_id, detail, ip
         FROM access_audit WHERE ($1::bigint IS NULL OR id < $1)
          AND ($2::text IS NULL OR action LIKE $2 || '%')
          AND ($3::bigint IS NULL OR actor_id = $3)
        ORDER BY id DESC LIMIT $4`,
      [before, req.query.action || null, req.query.actor ? Number(req.query.actor) : null, limit]);
    /* §12.2: the log is answered by the reader's own levels like any other
       page. Who did what is theirs to read; what a value was before and after,
       and which driver it was about, only where their role shows that class. */
    const lv = fm.access.levels;
    const forReader = (d) => {
      if (!d || typeof d !== 'object') return d;
      const out = { ...d };
      if (d.cls && lv[d.cls] !== 'F' && (d.before || d.after)) Object.assign(out, { before: null, after: null, withheld: true });
      if (d.about?.type === 'driver' && !lv.ID) out.about = { type: 'driver' };
      return out;
    };
    return res.json({ rows: rows.map((r) => ({ ...r, id: Number(r.id), actor_id: r.actor_id == null ? null : Number(r.actor_id), detail: forReader(r.detail) })) });
  }));
  app.get('/api/access/audit/verify', wrap(async (req, res) => {
    const fm = me(req, res);
    if (!fm) return undefined;
    if (!fm.access.levels.AUDIT) return fail(res, 403, 'withheld', 'Not shown to your role.', { class: 'AUDIT' });
    noStore(res);
    return res.json(await verifyChain(db));
  }));

  /* A checking tool: the Auditor role is a sensitive one, so only an Owner
     makes one, and its end date is at most ninety days away (service.js). */
  async function makeTool(req, res, fm, { name, fleets }) {
    if (!isOwner(fm)) return fail(res, 403, 'not_allowed', 'Only an Owner makes one: it reads nearly everything.');
    if (fleets && fleets.some((f) => !fm.access.allFleets.includes(f))) return fail(res, 400, 'bad_fleet', 'Choose a fleet from the list.');
    const exp = parseExpiry(req.body?.expires_at);
    if (!exp) return fail(res, 400, 'needs_expiry', 'Choose the last day it works.');
    /* One day more than ninety from now: the last day is typed as a day and ends at midnight. */
    if (exp === 'bad' || new Date(exp).getTime() > Date.now() + (svc.TOOL_DAYS + 1) * 864e5) {
      return fail(res, 400, 'bad_expiry', `The last day must be within ${svc.TOOL_DAYS} days from now.`);
    }
    const d = await svc.createDevice(db, { name, fleets, by: fm.user.id, kind: 'tool', expiresAt: exp });
    await audit(req, 'access.device_created', 'device', d.id, { name, kind: 'tool', expires: exp });
    return res.json({ ok: true, id: d.id, key: `fmd_${d.token}`, expires_at: exp });
  }

  app.post('/api/access/devices', wrap(async (req, res) => {
    const fm = manager(req, res, { write: true, stepup: true });
    if (!fm) return undefined;
    const name = String(req.body?.name || '').trim();
    if (name.length < 2) return fail(res, 400, 'bad_name', 'Name the screen, e.g. "Office wall".');
    /* A screen's link is a session: whoever makes one can open it. A wall
       screen shows revenue in full, so an Access admin — who holds none —
       could read it through a screen they made themselves (review,
       2026-09-28). The ceiling, as for any grant: the maker must hold what
       the screen shows, over the fleets it shows. */
    const fleets = parseFleets(req.body?.fleets);
    if (req.body?.kind === 'tool') return makeTool(req, res, fm, { name, fleets });
    const wall = await svc.roleByCode(db, 'WALL');
    if (!covers({ levels: fm.access.levels, caps: fm.access.caps }, wall || {})
      || (fleets || fm.access.allFleets).some((f) => !fm.access.scope.includes(f))) {
      return fail(res, 403, 'refused', 'A wall screen shows figures you do not hold yourself, so only someone who holds them can add one.');
    }
    const d = await svc.createDevice(db, { name, fleets, by: fm.user.id });
    await audit(req, 'access.device_created', 'device', d.id, { name });
    return res.json({ ok: true, id: d.id, link: `/signin#device=${d.token}` });
  }));
  app.post('/api/access/devices/:id/revoke', wrap(async (req, res) => {
    const fm = manager(req, res, { write: true });
    if (!fm) return undefined;
    const dev = (await svc.listDevices(db)).find((x) => x.id === Number(req.params.id));
    if (!dev) return fail(res, 404, 'not_found', 'It is not on the list.');
    await svc.revokeDevice(db, dev.id);
    layer.cache.clear();
    await audit(req, 'access.device_revoked', 'device', dev.id, { name: dev.name, kind: dev.kind });
    return res.json({ ok: true });
  }));

  goliveRoutes(app, { db, layer, wrap, log, audit, fail, noStore, me, manager, isOwner, grantDecision, parseFleets, parseExpiry,
    smsSend, mailHttp: reportHttp, rescue });
  /* The sign-in mode and the other company-wide settings: the Owner only,
     re-confirmed. Requiring sign-in is refused, with the reasons, while no Owner is
     sure to get back in (golive_routes.js waysIn, §17.2 point 1): until 2026-12-28
     this comment said so and nothing checked it. Making it optional again is one
     press for any Owner, whatever the state of anything else. */
  app.post('/api/access/config', wrap(async (req, res) => {
    const fm = manager(req, res, { write: true, stepup: true });
    if (!fm) return undefined;
    if (!isOwner(fm)) return fail(res, 403, 'not_allowed', 'Only the Owner changes these.');
    const changes = {};
    if (req.body?.mode !== undefined) {
      if (!['open', 'enforced'].includes(req.body.mode)) return fail(res, 400, 'bad_mode', 'Choose open or required.');
      changes.mode = req.body.mode;
      const was = (await svc.getConfig(db, { fresh: true })).mode;
      if (changes.mode === 'open' && process.env.ACCESS_MODE === 'enforced') {
        return fail(res, 409, 'pinned', 'The hosting settings keep sign-in required. Take ACCESS_MODE out there first.');
      }
      if (changes.mode === 'enforced' && was !== 'enforced') {
        const w = await waysIn(db, { rescue });
        if (!w.can) return fail(res, 409, 'not_ready', w.reasons.join(' '), { reasons: w.reasons });
      }
      if (changes.mode === was) delete changes.mode;
    }
    if (req.body?.mfa !== undefined) {
      if (!['admins', 'writers', 'none'].includes(req.body.mfa)) return fail(res, 400, 'bad_mfa', 'Unknown two-step policy.');
      if (req.body.mfa !== 'none' && !fm.user.totp_enabled) {
        return fail(res, 409, 'mfa_first', 'Turn on two-step sign-in for yourself first, or you would be asked for it straight away.');
      }
      changes.mfa = req.body.mfa;
    }
    if (req.body?.cash_stepup_aed !== undefined) {
      const n = Number(req.body.cash_stepup_aed);
      if (!Number.isFinite(n) || n < 0) return fail(res, 400, 'bad_amount', 'Enter an amount in AED.');
      changes.cash_stepup_aed = n;
    }
    if (req.body?.single_owner_delay_hours !== undefined) {
      const n = Number(req.body.single_owner_delay_hours);
      if (!Number.isFinite(n) || n < 0 || n > 168) return fail(res, 400, 'bad_hours', 'Enter 0 to 168 hours.');
      changes.single_owner_delay_hours = n;
    }
    /* The minimum trips a day below which an active driver is in the 08:00
       email (src/low_trips_email.js). A whole number, 1 to 100. */
    if (req.body?.low_trips_min !== undefined) {
      const n = Number(req.body.low_trips_min);
      if (!Number.isInteger(n) || n < 1 || n > 100) return fail(res, 400, 'bad_trips', 'Enter a whole number of trips, 1 to 100.');
      changes.low_trips_min = n;
    }
    /* The two driver messages by SMS (src/driver_sms.js): on or off, each.
       Off stops new messages AND the ones waiting for 07:00. */
    for (const k of ['sms_cash', 'sms_trip', 'sms_receipt', 'sms_person', 'public_drivers']) {
      if (req.body?.[k] === undefined) continue;
      if (!['on', 'off'].includes(req.body[k])) return fail(res, 400, 'bad_switch', 'Choose on or off.');
      changes[k] = req.body[k];
    }
    /* The goal texts (src/target_sms.js) have a third state: a dry run that
       decides and records every message and sends none. */
    if (req.body?.sms_target !== undefined) {
      if (!['on', 'dry', 'off'].includes(req.body.sms_target)) return fail(res, 400, 'bad_switch', 'Choose on, dry run or off.');
      changes.sms_target = req.body.sms_target;
    }
    /* Passkeys and single sign-on, and the domains it accepts: refused with
       the true reason while the platform is not ready for them. */
    const sm = signinMethodChanges(req.body, { cfg: await svc.getConfig(db, { fresh: true }) });
    if (sm.error) return fail(res, sm.error === 'not_ready' ? 409 : 400, sm.error, sm.detail);
    Object.assign(changes, sm.changes);
    const was = await svc.getConfig(db, { fresh: true });
    for (const [k, v] of Object.entries(changes)) if (k !== 'mode') await svc.setConfig(db, k, v, fm.user.id);
    if (changes.mode) await switchMode(db, changes.mode, { by: fm.user.id });
    await svc.getConfig(db, { fresh: true });
    layer.cache.clear();
    await audit(req, 'access.config_changed', 'config', null, { before: Object.fromEntries(Object.keys(changes).map((k) => [k, was[k] ?? null])), after: changes });
    return res.json({ ok: true, config: await svc.getConfig(db, { fresh: true }) });
  }));

  /* ── the monthly revenue target (api/revenue_target.js) ─────────────────
     The operator, 2026-10-02: "Every month, the admin will set a specific
     revenue target … when setting it the admin panel will show yesterday's
     active cars which earned money." The Owner sets it, re-confirmed, like
     the company settings above. Every save is a new row and an audit entry,
     never an edit, so what each day was asked is kept: a later save re-spreads
     only the days left. The read is any Access manager's; the panel shows who
     saved each figure, which the public /api/target does not carry. */
  const tq = (t, p) => db.query(t, p).then((r) => r.rows);
  app.get('/api/access/target', wrap(async (req, res) => {
    const fm = manager(req, res);
    if (!fm) return undefined;
    noStore(res);
    const rt = await import('../revenue_target.js');
    const cur = await rt.monthTarget(tq, {});
    const next = rt.monthOf(rt.addDays(cur.last, 1));
    const nextSaves = (await rt.targetRows(tq, next)).map((r) => ({
      gross: Number(r.gross_target), cars: Number(r.cars), rate: Number(r.rate), set_day: r.set_day,
      set_at: new Date(r.set_at).toISOString(), by: r.set_by_label || null, weighted: r.weights != null }));
    /* What a save made now would do, so the panel can say it before Save:
       the cars it is shared over, and — when an earlier day already has a
       target — what the days already gone were planned at, which a new
       figure leaves as it is. */
    const earlierToday = cur.saves.some((x) => x.set_day < cur.today);
    /* The weekday weights a save made now would share by (learned from the
       8 whole weeks before today, api/target_weights.js), and their sum over
       the days it would spread across — so the panel's "AED a car on an
       average day" before Save is the figure Save stores. */
    const tw = await import('../target_weights.js');
    const lw = await tw.learnWeights(tq, cur.today);
    const wsum = (a, b) => { let n = 0; for (let d = a; d <= b; d = rt.addDays(d, 1)) n += lw.ok ? lw.fares[tw.dowOf(d)] : 1; return n; };
    const nextFirst = `${next}-01`;
    const weights = { ok: lw.ok, fares: lw.fares, line: tw.weightsLine(lw.fares), basis: lw.basis };
    /* ── the class rates (sql/schema_v111.sql) ──────────────────────────
       What the class panel prints and pre-fills: every class on the
       register with the cars it counts today and what it usually earns a
       car a day, and the figures in force today — a class save's own, or
       under one rate for every car that rate in every box. A save made
       without touching a box asks the days left what they were asked when
       the month save in force shares by the month's frozen weekday weights
       (October's re-shape of 11 Oct does); a month save made after the 1st
       carries weights learned on its own day, and the class save shares by
       the month's, so a weekday can move by a few percent. The
       weekday weights class rates share each month by are the month's own,
       frozen on its 1st (computeMonth); next month's are learned from the
       weeks before it until its 1st freezes them. */
    const ed = await rt.classEditor(tq, { today: cur.today });
    const [mwNow, mwNext] = await Promise.all([tw.monthWeights(tq, cur.month), tw.monthWeights(tq, next)]);
    const fw = (mw) => (Array.isArray(mw?.fares) && mw.fares.length === 7 ? mw.fares.map(Number) : (lw.ok ? lw.fares : null));
    const wNow = fw(mwNow);
    const wNext = fw(mwNext);
    const wsumBy = (w, a, b) => { let n = 0; for (let d = a; d <= b; d = rt.addDays(d, 1)) n += w ? w[tw.dowOf(d)] : 1; return n; };
    const t = cur.target;
    const classSaves = (await rt.classRows(tq, cur.today)).map(rt.normClassRow);
    const classes = {
      ...ed,
      in_force: t ? { kind: t.kind, other_rate: t.kind === 'class' ? t.other_rate : t.rate,
        rates: t.kind === 'class' ? t.rates : null, flat_rate: t.kind === 'class' ? null : t.rate } : null,
      preview: {
        today: cur.today,
        /* What today's weekday asks of an average day, and the weights of
           the days from today to the month's end and of next month. */
        today_weight: wNow ? wNow[tw.dowOf(cur.today)] : 1,
        weight_sum_left: Math.round(wsumBy(wNow, cur.today, cur.last) * 1e4) / 1e4,
        weight_sum_gone: Math.round(wsumBy(wNow, cur.first, rt.addDays(cur.today, -1)) * 1e4) / 1e4,
        weight_sum_next: Math.round(wsumBy(wNext, nextFirst, rt.addDays(nextFirst, rt.daysIn(next) - 1)) * 1e4) / 1e4,
        weights: wNow, weights_line: tw.weightsLine(wNow),
        /* What the days already gone were planned at — they keep it — or
           null when no save from an EARLIER day covers them: today's saves
           are replaced by a new one (the same-day rule), anchor and all, so
           a first save today plans the days gone too. The month box's own
           rule (earlierToday above), with a class save carried in from an
           earlier month counting as an earlier day's. */
        past_plan: earlierToday && cur.summary && cur.summary.days_gone ? cur.summary.planned : null,
        days_gone: cur.summary ? cur.summary.days_gone : cur.days.filter((d) => d.state === 'past').length,
      },
      saves: classSaves.slice().reverse().slice(0, 30).map((x) => ({ set_day: x.set_day, set_at: x.set_at, by: x.set_by_label || null,
        rates: x.rates.map(({ label, rate }) => ({ label, rate })), other_rate: x.other, cars: x.cars_at_set })),
    };
    return res.json({
      classes,
      today: cur.today, trips_min: cur.trips_min, context: cur.context,
      current: { month: cur.month, month_name: cur.month_name, days_in_month: cur.days_in_month,
        target: cur.target, summary: cur.summary, why: cur.why,
        saves: cur.saves.filter((x) => x.kind !== 'class').map((x) => ({ gross: x.gross, cars: x.cars, rate: x.rate, set_day: x.set_day,
          set_at: x.set_at, by: x.set_by_label || null, weighted: !!x.weights })),
        preview: { cars: cur.context.cars_7_days,
          days_left: cur.summary ? cur.summary.days_left : cur.days.filter((d) => d.state !== 'past').length,
          past_plan: earlierToday ? cur.summary.planned : null,
          /* With no earlier save the whole month is shared at once. */
          weight_sum: Math.round(wsum(earlierToday ? cur.today : cur.first, cur.last) * 1e4) / 1e4, weights } },
      next: { month: next, month_name: rt.monthName(next), days_in_month: rt.daysIn(next), saves: nextSaves,
        preview: { cars: cur.context.cars_7_days, days_left: rt.daysIn(next), past_plan: null,
          weight_sum: Math.round(wsum(nextFirst, rt.addDays(nextFirst, rt.daysIn(next) - 1)) * 1e4) / 1e4, weights } },
    });
  }));
  app.post('/api/access/target', wrap(async (req, res) => {
    /* The true reason first: "Only the Owner and Access admins manage access"
       answered a manager who asked about the target (2026-12-28). */
    if (req.fm?.kind === 'user' && !isOwner(req.fm)) return fail(res, 403, 'not_allowed', 'Only the Owner sets the revenue target.');
    const fm = manager(req, res, { write: true, stepup: true });
    if (!fm) return undefined;
    const rt = await import('../revenue_target.js');
    const r = await rt.saveTarget(tq, { month: String(req.body?.month || ''), gross: req.body?.gross,
      by: fm.user.id, byLabel: svc.recordName(fm.user) || '' });
    if (r.error) return fail(res, r.status || 400, r.error, r.detail);
    await audit(req, 'target.set', 'revenue_target', r.row.id,
      { month: r.month, gross: r.row.gross, cars: r.row.cars, rate: r.row.rate, past_plan: r.row.past_plan });
    const now = await rt.monthTarget(tq, { month: r.month });
    return res.json({ ok: true, saved: { ...r.row, set_by_label: undefined },
      month: r.month, month_name: now.month_name, summary: now.summary });
  }));

  /* The class rates: AED a car on an average day for each make + model +
     year, and for every other car (api/revenue_target.js saveClassTarget).
     The Owner's, re-confirmed, exactly as the month target: a new row and an
     audit entry, never an edit. */
  app.post('/api/access/target/classes', wrap(async (req, res) => {
    /* The true reason first: "Only the Owner and Access admins manage access"
       answered a manager who asked about the target (2026-12-28). */
    if (req.fm?.kind === 'user' && !isOwner(req.fm)) return fail(res, 403, 'not_allowed', 'Only the Owner sets the revenue target.');
    const fm = manager(req, res, { write: true, stepup: true });
    if (!fm) return undefined;
    const rt = await import('../revenue_target.js');
    const r = await rt.saveClassTarget(tq, { rates: req.body?.rates, other: req.body?.other,
      by: fm.user.id, byLabel: svc.recordName(fm.user) || '' });
    if (r.error) return fail(res, r.status || 400, r.error, r.detail);
    await audit(req, 'target.class_set', 'class_target', r.row.id,
      { set_day: r.row.set_day, rates: r.row.rates.map(({ label, rate }) => ({ label, rate })), other_rate: r.row.other,
        cars: r.row.cars_at_set });
    const now = await rt.monthTarget(tq, {});
    return res.json({ ok: true, saved: { set_day: r.row.set_day, set_at: r.row.set_at,
      rates: r.row.rates.map(({ make, model, year, label, rate }) => ({ make, model, year, label, rate })),
      other_rate: r.row.other, cars: r.row.cars_at_set },
    month: now.month, month_name: now.month_name, summary: now.summary });
  }));

  /* Reviews: once a quarter each team's lead keeps or removes each grant. */
  /* ── the 07:00 daily report email: who gets it ─────────────────────────
     The operator, 2026-09-29: "admin should be able to add more emails if
     they want after signing in". The Owner and Access admins (access.manage)
     keep the list; every change is audited. The list starts from
     REPORT_RECIPIENTS, once (src/daily_report.js recipients). */
  const reportQ = (t, p) => db.query(t, p).then((r) => r.rows);
  app.get('/api/access/report', wrap(async (req, res) => {
    const fm = manager(req, res);
    if (!fm) return undefined;
    noStore(res);
    const { recipients: live } = await import('../../src/daily_report.js');
    await live(reportQ);   // seeds the list the first time it is read, as the run would
    const list = await reportQ(
      `SELECT id, email, added_by, added_at FROM report_recipient WHERE removed_at IS NULL ORDER BY added_at, id`);
    const runs = await reportQ(
      `SELECT r.business_day::text AS day, r.status, r.detail->'note'->>'outcome' AS commentary,
              r.detail->'note'->>'why' AS commentary_why, r.updated_at,
              (SELECT count(*)::int FROM report_send s WHERE s.business_day = r.business_day AND s.status = 'sent') AS sent,
              (SELECT count(*)::int FROM report_send s WHERE s.business_day = r.business_day AND s.status = 'failed') AS failed,
              (SELECT max(error) FROM report_send s WHERE s.business_day = r.business_day AND s.status = 'failed') AS error,
              r.detail->>'why' AS why
         FROM report_run r ORDER BY r.business_day DESC LIMIT 14`);
    const lists = [];
    for (const [key, l] of Object.entries(LISTS)) lists.push({ key, name: l.name, members: await listMembers(reportQ, key) });
    return res.json({ recipients: list.map((r) => ({ ...r, id: Number(r.id) })), runs, lists,
      schedule: 'Every day at 07:00 Dubai, for the day before; retried every 15 minutes until 09:45 for anyone it has not reached.' });
  }));
  app.post('/api/access/report/recipients', wrap(async (req, res) => {
    const fm = manager(req, res, { write: true });
    if (!fm) return undefined;
    const { EMAIL } = await import('../../src/daily_report.js');
    const email = String(req.body?.email || '').trim().toLowerCase();
    if (!EMAIL.test(email) || email.length > 254) return fail(res, 400, 'bad_email', 'That is not an email address.');
    const { rows } = await db.query(
      `INSERT INTO report_recipient (email, added_by) VALUES ($1, $2) ON CONFLICT DO NOTHING RETURNING id`,
      [email, svc.recordName(fm.user)]);
    if (!rows.length) return fail(res, 409, 'already', `${email} already gets the report.`);
    await audit(req, 'report.recipient_added', 'report_recipient', Number(rows[0].id), { email });
    noStore(res);
    return res.json({ ok: true, id: Number(rows[0].id), email });
  }));
  app.post('/api/access/report/recipients/:id/remove', wrap(async (req, res) => {
    const fm = manager(req, res, { write: true });
    if (!fm) return undefined;
    const { rows } = await db.query(
      `UPDATE report_recipient SET removed_at = now(), removed_by = $2
        WHERE id = $1 AND removed_at IS NULL RETURNING email`, [Number(req.params.id) || 0, svc.recordName(fm.user)]);
    if (!rows.length) return fail(res, 404, 'not_found', 'That address is not on the list.');
    await audit(req, 'report.recipient_removed', 'report_recipient', Number(req.params.id), { email: rows[0].email });
    noStore(res);
    return res.json({ ok: true, email: rows[0].email });
  }));
  /* The three other lists (src/email_lists.js): an Owner's to change. The cash
     e-mail carries drivers' names, mobiles and cash, which an Access admin may
     not read, so they may not put an address on it either. */
  app.post('/api/access/report/lists/:list', wrap(async (req, res) => {
    const fm = manager(req, res, { write: true });
    if (!fm) return undefined;
    if (!isOwner(fm)) return fail(res, 403, 'not_allowed', 'Only an Owner changes this list.');
    const l = Object.hasOwn(LISTS, req.params.list) ? LISTS[req.params.list] : null;
    if (!l) return fail(res, 404, 'not_found', 'There is no such list.');
    const email = String(req.body?.email || '').trim().toLowerCase();
    if (!svc.validEmail(email)) return fail(res, 400, 'bad_email', 'That is not an email address.');
    const u = await svc.getUserByEmail(db, email);
    if (['suspended', 'offboarded'].includes(u?.status)) return fail(res, 409, 'stopped', 'That person\'s account is stopped, so they get no company e-mails.');
    const id = await addToList(reportQ, req.params.list, email, fm.user.email);
    if (!id) return fail(res, 409, 'already', `${email} is already on this list.`);
    await audit(req, 'report.recipient_added', 'email_list', id, { email, list: l.name });
    noStore(res);
    return res.json({ ok: true, id, email });
  }));
  app.post('/api/access/report/lists/:list/:id/remove', wrap(async (req, res) => {
    const fm = manager(req, res, { write: true });
    if (!fm) return undefined;
    if (!isOwner(fm)) return fail(res, 403, 'not_allowed', 'Only an Owner changes this list.');
    const l = Object.hasOwn(LISTS, req.params.list) ? LISTS[req.params.list] : null;
    const email = l && await removeFromList(reportQ, req.params.list, Number(req.params.id) || 0, fm.user.email);
    if (!email) return fail(res, 404, 'not_found', 'That address is not on the list.');
    await audit(req, 'report.recipient_removed', 'email_list', Number(req.params.id), { email, list: l.name });
    noStore(res);
    return res.json({ ok: true, email });
  }));
  /* "Send me yesterday's report now": the real email, composed exactly as
     07:00 composes it (the model's summary and actions included), sent to
     the signed-in admin's own address only — nobody else on the list. The
     way to see the report before the morning, and to prove the sending path
     after a change. Audited. */
  app.post('/api/access/report/send-me', wrap(async (req, res) => {
    const fm = manager(req, res, { write: true });
    if (!fm) return undefined;
    const { dailyReportRun } = await import('../../src/daily_report.js');
    const r = await dailyReportRun({ q: reportQ, only: fm.user.email, force: true,
      ...(reportHttp ? { http: reportHttp } : {}) });
    await audit(req, 'report.sent_to_self', 'report', null, { day: r.day, sent: r.sent, failed: r.failed });
    noStore(res);
    if (!r.sent) {
      const [row] = await reportQ(`SELECT error FROM report_send WHERE business_day = $1::date AND recipient = $2`,
        [r.day, fm.user.email]).catch(() => []);
      return fail(res, 502, 'not_sent', `Not sent: ${row?.error || r.why || 'the sender did not say why'}.`);
    }
    return res.json({ ok: true, day: r.day, to: fm.user.email, analysis: r.commentary });
  }));

  /* The email as it would be sent for a day, drawn now from the same figures
     and findings, with the findings' own actions in place of the model's
     (GLM 5.2 writes those only at send time, in the collector, which holds
     the model key) and without sending anything. */
  app.get('/api/access/report/preview', wrap(async (req, res) => {
    const fm = manager(req, res);
    if (!fm) return undefined;
    const { reportFacts, renderEmail, yesterdayDubai, ruleAnalysis } = await import('../../src/daily_report.js');
    const { reportFindings } = await import('../../src/report_findings.js');
    const day = /^\d{4}-\d{2}-\d{2}$/.test(String(req.query.day || '')) ? String(req.query.day) : yesterdayDubai();
    const facts = await reportFacts(reportQ, day);
    const report = await reportFindings(reportQ, day, { facts });
    const { html } = renderEmail(facts, ruleAnalysis(report, 'this is a preview; GLM 5.2 writes the summary and orders the actions when the email is sent'),
      { report });
    noStore(res);
    return res.type('html').send(html);
  }));

  /* ── reviews (ULM §11.3) and who is on a finding (§8 finding.own) ─────
     Reviews were three routes here over one row per team per quarter; they
     are now a cycle — every grant and team place, each with its reviewer and
     a state, opened by the schedule or an admin, closed with unattested
     access ending 14 days later (api/access/reviews.js, sql/schema_v122.sql).
     Both modules decide exactly as these routes do, with these helpers. */
  const helpers = { me, manager, fail, audit, noStore, isOwner, stepupFresh };
  reviewRoutes(app, { db, layer, wrap, h: helpers });
  findingRoutes(app, { db, wrap, h: helpers });

  /* ── four-eyes proposals (api/access/middleware.js propose/takeProposal) ── */
  /* A stored proposal is the payload of a route that combines every fleet
     ('mixed'): cash rows with names, fleets and amounts; two people to merge.
     So it is judged as that route is — the action held on EVERY fleet
     (access.caps), and each class it carries in full on every fleet
     (access.levels) — never on any one fleet, which showed a one-fleet cash
     desk the other fleet's rows (security review, 2026-09-28). The preparer
     always sees their own. */
  const proposalVisible = (fm, p) => {
    const f = FOUR_EYES[p.kind];
    if (!f) return false;
    if (Number(p.prepared_by) === fm.user.id) return true;
    const caps = fm.access.caps || [];
    if (!(caps.includes(f.propose) || caps.includes(f.commit))) return false;
    return (f.commitNeeds || []).every((c) => (fm.access.levels?.[c] || '') === 'F');
  };
  app.get('/api/access/proposals', wrap(async (req, res) => {
    const fm = me(req, res);
    if (!fm) return undefined;
    noStore(res);
    const { rows } = await db.query(
      `SELECT p.id, p.kind, p.summary, p.payload, p.prepared_by, p.prepared_at, p.status, p.decided_by, p.decided_at, p.result,
              u.email AS prepared_email, u.name AS prepared_name, d.email AS decided_email
         FROM access_proposal p LEFT JOIN access_user u ON u.id = p.prepared_by LEFT JOIN access_user d ON d.id = p.decided_by
        WHERE p.status = 'open' OR p.prepared_at > now() - interval '30 days'
        ORDER BY p.prepared_at DESC LIMIT 200`);
    const out = rows.filter((p) => proposalVisible(fm, p)).map((p) => {
      const f = FOUR_EYES[p.kind];
      return { ...p, id: Number(p.id), view: f?.view || null, prepared_by: Number(p.prepared_by), decided_by: p.decided_by == null ? null : Number(p.decided_by),
        canCommit: p.status === 'open' && Number(p.prepared_by) !== fm.user.id && (fm.access.caps || []).includes(f.commit),
        mine: Number(p.prepared_by) === fm.user.id };
    });
    return res.json({ proposals: out });
  }));
  app.post('/api/access/proposals/:id/decline', wrap(async (req, res) => {
    const fm = me(req, res, { write: true });
    if (!fm) return undefined;
    if (fm.access.preview) return fail(res, 403, 'preview', 'You are previewing a role, which is read-only.');
    const id = Number(req.params.id);
    const { rows } = await db.query('SELECT * FROM access_proposal WHERE id = $1', [id]);
    const p = rows[0];
    if (!p || p.status !== 'open') return fail(res, 404, 'not_found', 'No open proposal with that number.');
    const f = FOUR_EYES[p.kind];
    const mine = Number(p.prepared_by) === fm.user.id;
    if (!mine && !(fm.access.capsAny || []).includes(f?.commit)) return fail(res, 403, 'not_allowed', 'Only the preparer or someone who may commit it can decline it.');
    const reason = String(req.body?.reason || '').trim();
    if (reason.length < MIN_REASON) return fail(res, 400, 'reason', 'Say why.');
    await db.query(`UPDATE access_proposal SET status = 'declined', decided_by = $2, decided_at = now(), result = $3 WHERE id = $1 AND status = 'open'`,
      [id, fm.user.id, JSON.stringify({ reason, withdrawn: mine })]);
    await audit(req, mine ? 'proposal.withdrawn' : 'proposal.declined', 'proposal', id, { reason });
    return res.json({ ok: true });
  }));
}

/* The API's hourly housekeeping (api/server.js). Three things:
     · dormant accounts suspended — no sign-in for 60 days (§11.2), counted
       from the latest of the last sign-in, the account's creation, its last
       reinstatement and a password set from a link, and never the last
       active Owner (api/access/reviews.js dormantSweep; each one audited);
     · grants whose end date passed marked ended (they already confer
       nothing; this stops the Access page listing them as current);
     · the review cycle: the schedule's review opened once sign-in is
       required, reviews past their due date closed, and access nobody
       attested ended 14 days after the close (reviewSweep). */
export async function housekeeping(db, { log = { info() {} }, now = new Date(), mail = false } = {}) {
  /* A failed dormancy pass is logged and does not stop the other two. */
  const dormant = await dormantSweep(db, { now }).catch((e) => {
    log.warn?.('access', 'dormancy sweep failed', { err: String(e).slice(0, 160) });
    return [];
  });
  const ended = await db.query(
    `UPDATE access_grant SET status = 'revoked', revoked_at = now()
      WHERE status = 'active' AND expires_at IS NOT NULL AND expires_at <= now() RETURNING id`);
  if (dormant.length || ended.rowCount) {
    svc.bumpAccess();
    await appendAudit(db, { actorLabel: 'system:housekeeping', action: 'access.housekeeping', subjectType: 'system',
      detail: { suspended: dormant, grants_ended: ended.rows.map((r) => Number(r.id)) } });
    log.info('access', 'housekeeping', { suspended: dormant.length, grants_ended: ended.rowCount });
  }
  /* A place in a team the only Owner gave, whose delay is over. */
  for (const j of await dueJoins(db, { now })) {
    await appendAudit(db, { actorLabel: 'system:housekeeping', action: 'access.team_member_added', subjectType: 'team', subjectId: j.team_id,
      detail: { user: j.user_id, join: j.id, asked_by: j.asked_by } });
  }
  return { suspended: dormant, grants_ended: ended.rows.map((r) => Number(r.id)), reviews: await reviewSweep(db, { now, log, mailHttp: mail === true ? realHttp : mail || null }) };
}
