/* Who is calling, and may they have this answer?
   ─────────────────────────────────────────────────────────────────────────
   Two middlewares, mounted in api/server.js BEFORE the response cache:

     identify  cookie session, device token, the internal warmer, or nobody.
     gate      finds the route's manifest entry, decides, rewrites the fleet
               filter to the caller's scope, installs the shaper on the way
               out, checks CSRF and step-up on actions, and audits actions.

   BEFORE THE CACHE, deliberately. The cache answers a hit without reaching the
   route; a guard mounted at the route would never run for a cached answer.

   SIGN-IN MODES (access_config.mode):
     open      sign-in exists and signed-in people see their role's view; a
               visitor who has not signed in still sees what everybody saw
               before — so switching this on does not lock out the people
               using the product until the Owner has made their accounts.
     enforced  nothing under /api answers without a session except the
               sign-in routes and the health check.
   The Owner flips it in Set up → Access. */
import { fullAccess, fingerprintOf, computeAccess } from './principal.js';
import { shapeBody, needsShaping, liftLevels, liftForRoles, subjectsFor, withBases } from './shape.js';
import { lookupEntry } from './manifest.js';
import { appendAudit, changeNote } from './audit.js';
import * as svc from './service.js';
import { waitingSentence } from './waiting.js';
import { isInternal } from './internal.js';
import { NARROW_PARAM, mixedReason, onlyFleet } from './one_fleet.js';
import { safeEqual, newToken } from './crypto.js';
import { addressOf } from './address.js';
import { createHash } from 'node:crypto';
import { rank, withheldSentence, cannotSentence, maxLevel, CLASS, ROLE } from '../public/access_model.js';
import { fleetScopeReady, rlsCacheKey, enterFleetScope, validFleets } from '../../src/fleet_scope.js';

export const SID = 'fm_sid';
export const CSRF = 'fm_csrf';
export const DEV = 'fm_dev';

export function parseCookies(header) {
  const out = {};
  for (const part of String(header || '').split(';')) {
    const i = part.indexOf('=');
    if (i < 1) continue;
    const k = part.slice(0, i).trim();
    try { out[k] = decodeURIComponent(part.slice(i + 1).trim()); } catch { out[k] = part.slice(i + 1).trim(); }
  }
  return out;
}
const secureReq = (req) => req.secure || String(req.get('x-forwarded-proto') || '').startsWith('https');
export function setCookie(res, req, name, value, { maxAge = null, httpOnly = true, sameSite = 'Lax' } = {}) {
  const parts = [`${name}=${encodeURIComponent(value)}`, 'Path=/', `SameSite=${sameSite}`];
  if (httpOnly) parts.push('HttpOnly');
  if (secureReq(req)) parts.push('Secure');
  if (maxAge != null) parts.push(`Max-Age=${Math.max(0, Math.floor(maxAge))}`);
  const prev = res.getHeader('Set-Cookie');
  res.setHeader('Set-Cookie', [...(Array.isArray(prev) ? prev : prev ? [prev] : []), parts.join('; ')]);
}
export function clearCookies(res, req) {
  setCookie(res, req, SID, '', { maxAge: 0 });
  setCookie(res, req, CSRF, '', { maxAge: 0, httpOnly: false, sameSite: 'Strict' });
}
export function issueCsrf(res, req, { maxAge = 7 * 86400 } = {}) {
  const t = newToken(18);
  setCookie(res, req, CSRF, t, { httpOnly: false, sameSite: 'Strict', maxAge });
  return t;
}

const ip = addressOf;

/* Actions that must be re-confirmed within ten minutes (§5.1). */
export const STEPUP_CAPS = new Set(['tesla.open', 'tesla.switch', 'credentials.write', 'hr.import', 'access.manage', 'identity.merge', 'cash.import.commit']);
export const STEPUP_MINUTES = 10;
/* The only lists a wall screen may ask for. */
const SCREEN_LISTS = /^\/api\/target(\/|$)/;
/* Actions that only read (a CSV download is a plain link, and changes nothing). */
export const READ_CAPS = new Set(['export']);
/* …and one address at a time, `"download": true` in the manifest: a file whose
   action is not a reading one (the bank's salary file belongs to cost.record)
   but whose handler only reads. A plain link cannot carry the anti-forgery
   header, so the gate asked the accountant's own click for one and refused it:
   "Reload the page and try again" on every press (ULM audit, 2026-12-28). GET
   only, and only the header is dropped: the role, the fleets, the re-confirming
   and the record of who read it stay as they are. */
export const isDownload = (entry, method) => entry?.download === true && method === 'GET';

/* A PERSON OPENED THE ADDRESS ITSELF: a file's link, a picture in a new tab, a
   typed address. Not a request of the page's own code. Chromium, Firefox and
   Safari say it in sec-fetch-mode; a browser that does not is known by asking
   for text/html, which fetch() never does here. */
export const isNavigation = (req) => {
  if (req.method !== 'GET') return false;
  const m = req.get('sec-fetch-mode');
  return m ? m === 'navigate' : /\btext\/html\b/.test(req.get('accept') || '');
};
const escHtml = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
/* What such a person is shown instead of the answer the page's code reads: the
   same sentence, as a page. */
const saidPage = (said) => `<!doctype html><html lang="en"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>FleetMirror</title>
<style>:root{color-scheme:light dark}body{font:16px/1.55 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;max-width:34rem;margin:12vh auto;padding:0 1.25rem}
h1{font-size:1.3rem;margin:0 0 .5rem}a{color:inherit;display:inline-block;padding:.7rem 0}</style>
<h1>This could not be opened</h1><p>${escHtml(said)}</p><p><a href="/">Go to FleetMirror</a></p></html>`;
/* Classes whose answers must never be stored by a browser or a proxy (§9.2). */
export const NO_STORE = new Set(['CT', 'DOC', 'CASH', 'SAL', 'HR', 'MRG', 'PAX', 'AUDIT', 'RAW', 'CRED']);

/* A request whose statements will run under row-level security for `fleets`
   (src/fleet_scope.js). Its answer is filed in the response cache under the
   reader's own namespace — never under the address an unscoped caller
   shares, which would hand the Owner an answer computed from one fleet's rows
   — and the response says it was narrowed in the database (x-fm-rls), which
   is how a deployment can be checked from outside. */
function markScoped(req, res, fleets) {
  const list = validFleets(fleets);
  req.fmRls = list;
  req.fmCacheKey = rlsCacheKey(list, req.fmCacheKey || req.originalUrl);
  res.set('x-fm-rls', list.join(',') || 'none');
}

/* Opens the scope for a marked request. Mounted AFTER the response cache
   (api/server.js), so the cache's own statements — the data version, the
   target salt — run unscoped and stay the same for every caller, and a hit
   (already computed under the same scope, in the reader's namespace) never
   reaches it. The scope closes when the response ends. */
export function rlsScope(req, res, next) {
  if (!req.fmRls) return next();
  return enterFleetScope(req.fmRls, res, next);
}


/* Whose answer this is, for the two copies a browser keeps (see gate()). */
const scopeOf = (fm) => `${fm.kind === 'user' ? `u${fm.user.id}` : `d${fm.device?.id}`}.${fingerprintOf(fm.access)}`;
const liveUntil = (s) => {
  if (!s) return null;
  const idle = Date.now() + (Number(s.idle_minutes) || svc.DEFAULTS.idle_minutes) * 60_000;
  const end = s.expires_at ? new Date(s.expires_at).getTime() : NaN;
  return Math.round(Number.isFinite(end) ? Math.min(idle, end) : idle);
};
/* Back to the file after signing in. The sign-in page rightly refuses to send
   anybody to an /api/ address, so the app is opened and it opens the file
   (api/public/access.js askedFile, which has its own short list of them). */
const signInAddress = (req, why) => {
  const q = new URLSearchParams({ back: `/?${new URLSearchParams({ file: req.originalUrl })}` });
  if (why) q.set('why', why);
  return `/signin?${q}`;
};

export function accessLayer({ db, log = { info() {}, warn() {}, error() {} }, lookup = lookupEntry }) {
  /* Resolved callers, per session, for a short while — recomputed at once
     when any grant, team, role, person or session changes. */
  const cache = new Map();
  const TTL = 30_000;
  /* Reveals (ULM-DESIGN §6.2): a masked class shown in full for ten minutes,
     for one session, after a reason and a fresh re-confirmation. In memory on
     purpose — a restart ends every reveal, which is the safe direction. */
  const reveals = new Map();
  const revealed = (sid, cls) => {
    const r = reveals.get(sid);
    return Boolean(r && r[cls] && r[cls] > Date.now());
  };

  async function resolveSession(token) {
    const key = `s:${token}`;
    const hit = cache.get(key);
    if (hit && hit.version === svc.currentAccessVersion() && Date.now() - hit.at < TTL) return hit.value;
    /* The count BEFORE the reads, not after them. A session ended (or a role
       taken away) while these reads were running was kept under the count of
       after the change, so it looked fresh: the person who had just been signed
       out went on being answered for up to 30 seconds. Seen on 2026-12-29 as one
       failing check in signin_client_browser on a busy machine. Kept under the
       older count, the next request reads again. */
    const version = svc.currentAccessVersion();
    const s = await svc.sessionForToken(db, token);
    let value = null;
    if (s && s.kind === 'browser' && s.user_id) {
      const user = await svc.getUser(db, s.user_id);
      if (user && user.status === 'active') {
        let viewAs = s.view_as || null;
        const { grants, access: own } = await svc.accessForUser(db, user.id);
        /* Only an Owner may preview, and only a role that exists: a built-in
           one or one the company made. */
        if (viewAs && !(own.caps.includes('access.manage') && grants.some((g) => g.role_code === 'OWN') && (await svc.roleByCode(db, viewAs)))) viewAs = null;
        const access = viewAs ? (await svc.accessForUser(db, user.id, { viewAs, viewAsFleet: s.view_as_fleet || null })).access : own;
        /* A phone's thirty days are seven for the people who manage (service.js
           phoneIdleMinutes): asked here, because a role can be given to somebody
           who is already signed in. */
        const held = s.phone ? await svc.holdPhoneTo(db, s, svc.phoneIdleMinutes(grants, own.capsAny || own.caps)) : s;
        if (held) value = { kind: 'user', session: held, user, grants, access, owner: grants.some((g) => g.role_code === 'OWN') };
      }
    } else if (s && s.kind === 'device' && s.device_id) {
      value = await resolveDeviceById(s.device_id, s);
    }
    cache.set(key, { value, version, at: Date.now() });
    if (cache.size > 5000) cache.delete(cache.keys().next().value);
    return value;
  }
  async function resolveDeviceById(id, session = null) {
    const { rows } = await db.query('SELECT * FROM access_device WHERE id = $1 AND revoked_at IS NULL', [id]);
    const d = rows[0];
    if (!d || !svc.deviceLives(d)) return null;
    const fleets = (await svc.allFleets(db)).map((f) => f.id);
    const access = computeAccess({ grants: [{ role_code: d.role_code, fleets: d.fleets }], allFleets: fleets });
    return { kind: 'device', session, device: { id: Number(d.id), name: d.name, role: d.role_code, ...(d.kind === 'tool' ? { tool: true, expires_at: d.expires_at } : {}) }, access };
  }

  async function identify(req, res, next) {
    /* Only the API needs to know who is asking. Pages, scripts and styles are
       the same for everybody and carry no data; the page asks /api/auth/me. */
    if (!req.path.startsWith('/api/')) return next();
    try {
      const cfg = await svc.getConfig(db);
      const base = { mode: cfg.mode, cfg };
      if (isInternal(req)) {
        req.fm = { ...base, kind: 'system', access: fullAccess((await svc.allFleets(db)).map((f) => f.id)) };
        return next();
      }
      const cookies = parseCookies(req.headers.cookie);
      req.fmCookies = cookies;
      const token = cookies[SID];
      if (token) {
        const who = await resolveSession(token);
        if (who) {
          req.fm = { ...base, ...who };
          const s = who.session;
          if (s) {
            /* A role that must use two-step and has no code set up is held
               to setting one up — unless THIS session was opened by a
               multi-factor method: a user-verified passkey, or a single
               sign-on whose provider said it used more than one factor
               (api/access/signin_methods.js sets mfa_ok and auth_method only
               then). ULM-DESIGN §5.1: "a passkey counts as MFA". Every
               session from before v121 has auth_method NULL and is judged
               exactly as before. */
            const multiFactorSession = s.mfa_ok && (s.auth_method === 'passkey' || s.auth_method === 'sso');
            const needMfa = who.kind === 'user' && mfaRequired(cfg, who) && !who.user.totp_enabled && !multiFactorSession;
            req.fm.restricted = who.kind === 'user' && who.user.must_change_password ? 'password'
              : needMfa ? 'mfa' : (who.kind === 'user' && who.user.totp_enabled && !s.mfa_ok ? 'mfa' : null);
            svc.touchSession(db, s.id).catch(() => {});
          }
          return next();
        }
        /* A cookie for a session that has ended: drop it, so the page stops
           presenting it and the reader is simply signed out. */
        clearCookies(res, req);
      }
      const devTok = cookies[DEV] || (String(req.get('authorization') || '').startsWith('Bearer fmd_')
        ? String(req.get('authorization')).slice('Bearer fmd_'.length) : null);
      if (devTok) {
        const d = await svc.deviceForToken(db, devTok);
        /* A checking tool shows itself in the header only: put in a cookie it
           would be a browser signed in as an Auditor. And it only reads. */
        if (d?.kind === 'tool' && cookies[DEV]) { req.fm = { ...base, kind: 'anonymous' }; return next(); }
        if (d?.kind === 'tool' && !['GET', 'HEAD'].includes(req.method)) {
          return refuse(res, 403, { error: 'read_only', detail: 'A checking tool only reads. It cannot change anything.' });
        }
        if (d) {
          const who = await resolveDeviceById(d.id);
          if (who) {
            db.query('UPDATE access_device SET last_seen_at = now() WHERE id = $1', [d.id]).catch(() => {});
            req.fm = { ...base, ...who };
            return next();
          }
        }
      }
      req.fm = { ...base, kind: 'anonymous' };
      return next();
    } catch (e) {
      /* CLOSED, AND SAID TRULY. A caller we could not identify gets nothing —
         but until 2026-12-28 that was a 401, as if they had never signed in:
         two seconds without the database sent every open screen to the sign-in
         page saying "your session ended", while sign-in was not even required.
         Nobody's session ended. So: 503, try again, and the cookie stays. The
         sign-in routes answer the same, for the same reason. */
      log.error('access', 'identify failed', { err: String(e).slice(0, 200) });
      req.fm = { mode: 'enforced', kind: 'anonymous', broken: true };
      res.set('Cache-Control', 'no-store');
      res.set('Retry-After', '5');
      return res.status(503).json({ error: 'try_again',
        detail: 'The app could not reach its records just now, so it did not answer. Nothing was changed. Try again in a minute.' });
    }
  }

  function mfaRequired(cfg, who) {
    if (cfg.mfa === 'none') return false;
    const roles = (who.grants || []).map((g) => g.role_code);
    if (cfg.mfa === 'admins') return roles.includes('OWN') || roles.includes('ACC');
    if (cfg.mfa === 'writers') return (who.access?.capsAny || []).length > 0;
    return false;
  }

  const refuse = (res, status, body) => {
    res.set('Cache-Control', 'no-store');
    if (body.class) res.set('x-fm-withheld', body.class);
    return res.status(status).json(body);
  };
  const withheldBody = (cls, level, extra = {}) => ({
    error: 'withheld', class: cls, level: level || '',
    detail: cls && CLASS[cls] ? withheldSentence(cls, { level }) : (extra.detail || 'Not shown to your role.'),
    ...extra,
  });

  /* The fleets this request is about, and the levels that follow. */
  function judge(req, entry, access) {
    const all = access.allFleets;
    const scope = access.scope;
    let targets = all;
    let rewrite = null;
    let narrow = null;
    let filterRows = null;
    if (entry.fleet === 'param') {
      /* fleetFrom 'body': the handler acts on req.body.fleet and never reads
         ?fleet= (POST /api/finance/payouts/verify), so that is what is judged.
         Judging the query let a one-fleet Finance manager verify — spending
         the other fleet's report quota, reading its wires — by naming it in
         the body (security review, 2026-09-28). */
      const fromBody = entry.fleetFrom === 'body';
      const asked = String((fromBody ? req.body?.fleet : req.query.fleet) || '');
      if (asked) {
        if (!all.includes(asked)) return { refuse: withheldBody(null, '', { error: 'bad_fleet', detail: `There is no fleet called ${asked}.` }) };
        if (!scope.includes(asked)) return { refuse: withheldBody(null, '', { error: 'fleet_scope', detail: 'That fleet is outside your access.' }) };
        targets = [asked];
      } else if (!access.allScope) {
        if (scope.length === 1) { targets = [scope[0]]; rewrite = scope[0]; }
        else return { refuse: withheldBody(null, '', { error: 'fleet_scope', detail: 'Choose one of your fleets: this page cannot combine only some of them.' }) };
      }
    } else if (entry.fleet === 'rows') {
      targets = scope.length ? scope : all;
      if (!access.allScope) filterRows = scope;
    } else if (entry.fleet === 'global') {
      targets = scope.length ? scope : all;
    } else if (entry.fleet === 'narrow' && !access.allScope) {
      /* 'narrow': a route that mixes every fleet for an unrestricted reader
         and whose handler can answer for ONE fleet in every row, total and
         count (api/access/one_fleet.js). A reader holding one fleet gets that
         fleet's answer; the gate writes it into `_fmfleet` and `fleet` below.
         Asking for a fleet outside the scope is refused with that reason, as
         on a 'param' route. An unrestricted reader never reaches this branch:
         for them the route is judged exactly as 'mixed' was — levels over
         every fleet, no rewrite — so nothing changes for them. */
      const asked = String(req.query.fleet || '');
      if (asked && !all.includes(asked)) return { refuse: withheldBody(null, '', { error: 'bad_fleet', detail: `There is no fleet called ${asked}.` }) };
      if (asked && !scope.includes(asked)) return { refuse: withheldBody(null, '', { error: 'fleet_scope', detail: 'That fleet is outside your access.' }) };
      /* A reader holding some but not all of three or more fleets CAN choose
         one: the fleet they ask for is narrowed to (review, 2026-11-12). The
         refusal below said "choose one of your fleets" and then refused the
         choice too — a reason that was not the true one. Only a reader who
         names none of them is refused. */
      if (!asked && scope.length > 1) {
        return { refuse: withheldBody(null, '', { error: 'fleet_scope',
          detail: 'Choose one of your fleets: this page can be narrowed to one fleet, not to some of them.' }) };
      }
      targets = asked ? [asked] : scope.slice(0, 1);
      if (targets.length) {
        narrow = targets[0];
        /* FAIL CLOSED. The handlers read the fleet back through onlyFleet(),
           which accepts a plain id and nothing else; a fleet id it would not
           accept would come back as null — "every fleet, as before" — while
           the gate believed the answer narrowed. Refused here instead, so
           the gate and the handler can never disagree about it. */
        if (onlyFleet({ query: { [NARROW_PARAM]: narrow } }) !== narrow) {
          return { refuse: withheldBody(null, '', { error: 'fleet_scope',
            detail: 'This page is narrowed to one fleet by the fleet\'s id, and this fleet\'s id is not one it can '
              + 'narrow by — so it is refused rather than shown with every fleet\'s records.' }) };
        }
        if ((entry.fleetRows || []).length) filterRows = targets;
      }
    } else if (!access.allScope) {
      /* 'mixed': the answer combines every fleet's records and carries no
         fleet on its rows to filter by (a person's page, a car's page). A
         reader limited to some fleets is refused — with THAT reason. Before,
         the levels were taken over every fleet, the other fleet's '' won, and
         the refusal said "not shown to your role: driver identity" to an
         Operations manager who plainly holds driver identity for their own
         fleet: a reason that was not the true one. */
      /* …and the reason is the route's own (api/access/one_fleet.js): "this
         combines the records of every fleet" was false of, say, the revenue
         target, which is one figure set for the company. */
      return { refuse: withheldBody(null, '', { error: 'fleet_scope', detail: mixedReason(entry) }) };
    }
    const combine = entry.fleet === 'global' ? 'max' : 'min';
    const levels = access.levelsOver(targets, combine === 'max'
      ? (a, b) => (rank(a) >= rank(b) ? a : b) : (a, b) => (rank(a) <= rank(b) ? a : b));
    return { targets, rewrite, narrow, filterRows, levels };
  }

  async function gate(req, res, next) {
    const fm = req.fm || { kind: 'anonymous', mode: 'enforced' };
    const path = req.path;
    /* ONE SPELLING OF /api. Express matches routes case-insensitively, so
       /API/driver/profile reaches the same handler as /api/driver/profile —
       and this gate, like identify(), only looked at paths starting with a
       lower-case /api/. Measured in test/access_core on 2026-09-28: with
       sign-in required, an anonymous GET /API/t/people was served the whole
       unshaped answer, and a Dispatcher read a cash page by writing it in
       capitals. Any other spelling of the prefix is refused outright. */
    if (/^\/api(\/|$)/i.test(path) && !path.startsWith('/api/')) {
      return refuse(res, 404, { error: 'not_found', detail: 'No such address.' });
    }
    /* …and no trailing slash. Express answers '/api/kpis/' as '/api/kpis',
       while the manifest (rightly) knows only one spelling of each route; two
       spellings are two chances for the gate and the router to disagree. */
    if (path.length > 5 && path.endsWith('/')) {
      return refuse(res, 404, { error: 'not_found', detail: 'No such address.' });
    }
    if (!path.startsWith('/api/')) return next();
    if (path === '/api/health') return next();
    const entry = lookup(req.method, path);
    /* NEVER A PAGE OF COMPUTER TEXT. A receipt's link opened in the morning,
       after the night ended the session, showed {"error":"signin",…} on a white
       page, with no way on. Somebody who opened an address with the browser is
       now told in a sentence, and a signed-out one is taken to the sign-in page
       and back (below). Not for a visitor while sign-in is optional: for them
       nothing here changed. The shaper wraps res.json later and calls this one
       last, so the sentence is the one it would have sent. */
    const opened = isNavigation(req) && (fm.kind !== 'anonymous' || fm.mode === 'enforced');
    if (opened) {
      const asJson = res.json.bind(res);
      res.json = (body) => (res.statusCode >= 400 && body && typeof body === 'object'
        ? res.type('html').send(saidPage(typeof body.detail === 'string' && body.detail ? body.detail
          : / /.test(body.error || '') ? body.error : 'It is not available right now. Go back and try again.'))
        : asJson(body));
    }
    /* Every answer to a signed-in reader says whose it is — the sign-in and
       Access routes and the health checks too, not only the data routes. The
       phone's worker empties its offline copy whenever the scope changes, and
       an /api/auth/me with no scope read as "anonymous": every page load
       emptied a signed-in person's offline figures and started again. */
    /* THE PERSON, not only what they may see. The mark was the fingerprint of the
       levels alone, so two people with the same role shared one offline copy: the
       second accountant at a computer was shown what the first had read (ULM
       audit, 2026-12-28). And UNTIL WHEN: how long this session can still live
       without another request, so that the browser can keep this person's
       figures for exactly that long with no signal, whatever length the session
       was given (page: access.js, worker: sw.js). A signed-out reader where
       signing in is required is marked too: what was kept while the app was open
       to everybody is dropped on the first answer. */
    if ((fm.kind === 'user' || fm.kind === 'device') && fm.access) {
      res.set('x-fm-scope', scopeOf(fm));
      const until = liveUntil(fm.session);
      if (until) res.set('x-fm-until', String(until));
    } else if (fm.kind === 'anonymous' && fm.mode === 'enforced' && !fm.broken) res.set('x-fm-scope', 'signed-out');
    if (entry?.public && !['GET', 'HEAD', 'OPTIONS'].includes(req.method)) publicNote(req, res, entry);
    if (entry?.self) return next();                 // /api/auth/*, /api/access/*: the handler decides
    if (fm.kind === 'system') {
      /* The response cache refreshing a narrowed reader's stale answer
         (api/cache.js pump) names the reader's fleets in x-fm-rls, so the
         refresh recomputes under the same row-level security the reader's
         own request did and files it under the same key. Honoured only here,
         for the process itself (internal token + loopback, identify()); the
         system's own warming and refreshing carry no such header and take
         today's path. */
      const asked = req.get('x-fm-rls');
      if (asked != null && fleetScopeReady()) {
        try { markScoped(req, res, String(asked).split(',').filter(Boolean)); } catch { /* not fleet ids: unscoped */ }
      }
      return next();
    }

    if (fm.kind === 'anonymous') {
      if (fm.mode === 'open' && !fm.broken) {
        if (!entry) log.warn('access', 'undeclared route served in open mode', { m: req.method, path });
        /* No shaper here, deliberately: a visitor while sign-in is optional
           gets exactly what visitors got before sign-in existed, including
           the operator's 2026-09-23 decision to show HR's numbers on the
           driver page (api/driver_routes.js). What keeps the platform-filed
           documents from them is the route's own stripIdentity() and the
           shared cache never holding a caller-specific answer
           (VARIES_BY_CALLER in server.js; isAdmin() false for the system). */
        return next();                              // exactly what anonymous visitors always saw
      }
      if (entry?.public) return next();
      if (opened) return res.redirect(302, signInAddress(req, req.fmCookies?.[SID] ? 'expired' : 'required'));
      return refuse(res, 401, { error: 'signin', detail: 'Sign in to see this.' });
    }
    if (fm.restricted) {
      if (opened) return res.redirect(302, signInAddress(req, 'setup'));
      return refuse(res, 403, { error: 'restricted', need: fm.restricted,
        detail: fm.restricted === 'password' ? 'Choose a new password before continuing.'
          : 'Set up two-step sign-in before continuing.' });
    }
    if (!entry) {
      log.warn('access', 'undeclared route refused', { m: req.method, path });
      return refuse(res, 403, { error: 'undeclared', detail: 'This address is not open to signed-in roles yet.' });
    }
    if (entry.public) return next();
    /* AN ACCOUNT THAT HOLDS NOTHING AT ALL is told exactly that. Single
       sign-on with provisioning on (api/access/signin_methods.js) makes such
       accounts on purpose — a verified company address gets an account with
       no role until an Access admin gives it one — and so does a person whose
       every grant ended. Every route below refused them already; but each
       fleet rule answered with its own reason ("choose one of your fleets",
       "your access covers only some of them"), and none was the true one. */
    if (fm.kind === 'user' && !(fm.access?.scope || []).length) {
      /* A role that is given and waits, or starts tomorrow, is the true reason
         (waiting.js): "ask for a role" sent people to ask for what they had. */
      const later = await waitingSentence(db, fm.user.id).catch(() => null);
      return refuse(res, 403, { error: 'no_access', ...(later ? { waiting: later.list } : {}),
        detail: later?.detail || 'Your account has no access to anything yet. Ask the Owner or an Access admin to give you a role.' });
    }

    const access = fm.access;
    const j = judge(req, entry, access);
    if (j.refuse) return refuse(res, 403, j.refuse);
    const L = { ...j.levels };
    /* Before the reveal, not after (the review of AG-17, 2026-11-23): a
       reveal is recorded per class, so revealing driver cash must not also
       show contact details unrecorded. A lifted class that is Masked is
       revealed, if at all, as itself (api/access/shape.js liftLevels: raise
       only, to the subject only, never above ID, on this route only). */
    liftLevels(L, entry);
    /* …and a lift for one role (shape.js liftForRoles): the roles this reader
       holds, or the one an Owner is previewing. */
    const roleCodes = fm.kind !== 'user' ? []
      : withBases(fm.access?.preview ? [fm.access.preview] : (fm.grants || []).map((g) => g.role_code), fm.access?.bases);
    liftForRoles(L, entry, roleCodes);
    /* What this reader sees on this route, lifts included, for a handler
       that must tell its page (api/driver_category_routes.js `sees`). */
    req.fmLevels = L;
    let usedReveal = false;
    if (fm.kind === 'user' && fm.session) {
      for (const c of Object.keys(L)) if (L[c] === 'M' && revealed(fm.session.id, c)) { L[c] = 'F'; usedReveal = true; }
    }
    const isWrite = !['GET', 'HEAD', 'OPTIONS'].includes(req.method);

    /* A WALL SCREEN SHOWS TOTALS (ULM audit, 2026-12-28). Its role holds revenue
       in full, so its link, which lives a year, opened every hotel's invoices
       and the profit of each car. A screen reads totals and the day's target;
       a list or one record is a person's to open. A checking tool is not a
       screen: it holds a named role until its last day. */
    if (fm.kind === 'device' && !fm.device?.tool && ['list', 'record'].includes(entry.grain) && !SCREEN_LISTS.test(req.path)) {
      return refuse(res, 403, { error: 'withheld', class: entry.subject, reason: 'A wall screen shows totals only. Sign in on a computer to open this.' });
    }

    /* The subject: what the route is about. */
    /* …or, for a role the entry names, the class it names (shape.js subjectsFor). */
    const sl = subjectsFor(entry, roleCodes).reduce((a, c) => maxLevel(a, L[c] || ''), '');
    if (!sl) return refuse(res, 403, withheldBody(entry.subject, ''));
    if (sl === 'A' && (entry.grain === 'record' || entry.grain === 'list')) {
      return refuse(res, 403, withheldBody(entry.subject, 'A'));
    }
    /* Classes that cannot be separated from this answer. */
    for (const c of entry.whole || []) {
      const l = L[c] || '';
      if (!l || (l === 'A' && entry.grain !== 'aggregate')) return refuse(res, 403, withheldBody(c, l));
    }
    /* Actions. Four-eyes routes (a cash sheet's commit, a merge) take one of
       two actions: PROPOSE (store it, answer 202) or COMMIT a stored proposal
       by its id — never rows the committer sends (ULM-DESIGN §8). */
    const four = fm.kind === 'user' && entry.fourEyes ? entry.fourEyes : null;
    const isDry = Boolean(four && four.dryRunField && req.body?.[four.dryRunField] !== false);
    const committing = Boolean(four && !isDry && req.body?.proposal != null);
    if (entry.cap || isWrite) {
      if (access.preview) return refuse(res, 403, { error: 'preview', detail: 'You are previewing a role, which is read-only.' });
      /* One route, several actions, told apart by the body — /api/settings/
         trigger queues a backfill, an incremental run or the analyst, and each
         is its own permission (a backfill spends provider quota). */
      const byBody = entry.capBy ? (entry.capBy.map[String(req.body?.[entry.capBy.field] ?? '')] || entry.capBy.default) : null;
      const cap = four ? (committing ? four.commit : four.propose) : (byBody || entry.cap);
      if (!cap) return refuse(res, 403, { error: 'no_action', detail: 'This change is not open to signed-in roles yet.' });
      /* OVER WHICH FLEETS the action must be held. A 'param' action acts on
         the fleet named (in the query, or — fleetFrom 'body' — in the body,
         judged the same way). Every other action is company-wide ('global':
         the lending line, the calendar), or touches whatever fleets its rows
         name ('rows': an import), or cannot say ('mixed'): those need the
         action on EVERY fleet. Judging them over the caller's own scope let a
         one-fleet Finance manager move the whole company's lending line and
         import the other fleet's statement rows (security review,
         2026-09-28). */
      const capTargets = entry.fleet === 'param' ? j.targets : access.allFleets;
      /* `anyFleet` (29 December 2026): the bodies that only make things safer, and
         so need the action on ONE of the reader's fleets. Turning Tesla control
         off stops every fleet's cars, and the page shows the button to whoever may
         send a command; a one-fleet Operations manager pressed it and was refused. */
      const anyFleet = byBody && entry.capBy.anyFleet?.includes(String(req.body?.[entry.capBy.field]));
      /* `capAny` (RUN, 2026-12-28): other actions that open the same change. A
         card payment with no driver may be answered by whoever decides who is
         the same person AND by the cash desk, whose cash it is. */
      const wanted = four || byBody ? [cap] : [cap, ...(entry.capAny || [])];
      const holds = (fleets) => access.capsOver(fleets).some((c) => wanted.includes(c));
      if (anyFleet ? !access.scope.some((f) => holds([f])) : !holds(capTargets)) {
        return refuse(res, 403, { error: 'not_allowed', cap,
          detail: cannotSentence(wanted, { everyFleet: capTargets === access.allFleets && !access.allScope }) });
      }
      if (fm.kind === 'user' && !READ_CAPS.has(cap)) {
        /* CSRF: a change must carry the token from the cookie in a header — a
           page on another site can make the browser send the cookie, but
           cannot read it to copy it into the header. A download (READ_CAPS) is
           a plain link and changes nothing, so it is exempt. */
        const want = req.fmCookies?.[CSRF];
        if (!isDownload(entry, req.method) && (!want || !safeEqual(req.get('x-fm-csrf') || '', want))) {
          return refuse(res, 403, { error: 'csrf', detail: 'Reload the page and try again.' });
        }
        const stale = () => Date.now() - (fm.session?.stepup_at ? new Date(fm.session.stepup_at).getTime() : 0)
          > STEPUP_MINUTES * 60_000;
        if ((STEPUP_CAPS.has(cap) || entry.stepup) && stale()) {
          return refuse(res, 403, { error: 'stepup', detail: 'Confirm it is you to continue.' });
        }
        /* A LARGE CASH ENTRY IS RE-CONFIRMED.
           ───────────────────────────────────────────────────────────────────
           The Access settings page promised it ("a single cash entry above
           this many AED asks the person recording it to confirm it is them")
           and ULM-DESIGN §5.1 requires it, and nothing read the setting: an
           unattended signed-in cash desk could record a million (security
           review, 2026-09-28). Only the recording itself — dry_run false —
           asks; a preview changes nothing. */
        /* A hotel payment too (review of 2026-12-24): the same cap, and an
           AED 273,000 settlement is the largest single entry the desk makes. */
        if (cap === 'cash.record' && ['/api/ledger/entry', '/api/money/hotel-payment', '/api/cash/day', '/api/cash/box/move', '/api/unbooked/money', '/api/cash/taken/answer'].includes(req.path) && req.body?.dry_run === false) {
          const limit = Number((await svc.getConfig(db)).cash_stepup_aed);
          /* The list of one day is one save: the whole of it is the amount. So is
             cash Operations took, several rows accepted at once: the total is
             sent, and the route refuses one that is not the sum of the rows. */
          const amount = req.path === '/api/cash/day' ? (Array.isArray(req.body?.rows) ? req.body.rows : []).reduce((a, r) => a + Math.abs(Number(String(r?.amount ?? '').replace(/,/g, '')) || 0), 0) : Math.abs(Number(String((req.path === '/api/cash/taken/answer' ? req.body?.total : req.body?.amount) ?? '').replace(/,/g, '')));
          if (Number.isFinite(limit) && limit >= 0 && Number.isFinite(amount) && amount > limit && stale()) {
            return refuse(res, 403, { error: 'stepup', limit,
              detail: `An entry above AED ${limit.toLocaleString('en-US')} needs you to confirm it is you first.` });
          }
        }
      }
    }

    if (four && !isDry) {
      if (!committing) return propose(req, res, entry, fm);
      const ok = await takeProposal(req, res, entry, fm, L);
      if (!ok) return undefined;
    }

    /* The fleet filter, narrowed to the caller's scope. The cache key follows
       the rewritten filter, never the address typed. */
    if (j.rewrite) {
      req.query.fleet = j.rewrite;
      /* The key is the address WITH the fleet written in, so the cache's own
         background refresh — which fetches the key as a URL — recomputes
         exactly this answer. */
      const u = new URL(req.originalUrl, 'http://local');
      u.searchParams.set('fleet', j.rewrite);
      req.fmCacheKey = `${u.pathname}${u.search}`;
    }
    /* A 'narrow' route, for a one-fleet reader: the whole answer is that
       fleet's. `_fmfleet` is the parameter the handler narrows every query
       by; `fleet` is written too, so the queries that already followed the
       fleet chip follow it as well. Both go into the cache key, so the
       cache's background refresh (which fetches the key as a URL, as the
       system) recomputes this same narrowed answer, and a cached answer is
       only ever served under a key that names its fleet. Whatever the caller
       typed into either is overwritten — asking for another fleet was
       refused above. */
    if (j.narrow) {
      req.query.fleet = j.narrow;
      req.query[NARROW_PARAM] = j.narrow;
      const u = new URL(req.fmCacheKey || req.originalUrl, 'http://local');
      u.searchParams.set('fleet', j.narrow);
      u.searchParams.set(NARROW_PARAM, j.narrow);
      req.fmCacheKey = `${u.pathname}${u.search}`;
    }
    /* A SEARCH IS A QUESTION ABOUT EVERY COLUMN IT MATCHES. /api/trips/list
       ?q= matches the plate, the driver's name and both addresses. The shaper
       nulls the addresses for a role without places (Finance), but the rows
       that came back still answer "which trips went to this building" — the
       search is an oracle for exactly what was withheld. So the gate names the
       classes the caller holds in full in `_fmsearch`, and the handler matches
       only those columns. It is a query parameter, not a request property, so
       the cache keys on it and the cache's own background refresh (which
       fetches the key as a URL, as the system) recomputes the SAME narrowed
       answer. A caller can only narrow it: the gate overwrites it with the
       intersection of what was asked and what is held. */
    if (entry.search && String(req.query[entry.search.param] || '').trim()) {
      const held = entry.search.classes.filter((c) => L[c] === 'F');
      if (held.length < entry.search.classes.length) {
        const asked = String(req.query._fmsearch || '').split(',').filter(Boolean);
        const allowed = asked.length ? held.filter((c) => asked.includes(c)) : held;
        req.query._fmsearch = allowed.join(',') || 'none';
        const u = new URL(req.fmCacheKey || req.originalUrl, 'http://local');
        u.searchParams.set('_fmsearch', req.query._fmsearch);
        req.fmCacheKey = `${u.pathname}${u.search}`;
      }
    }
    /* ROW-LEVEL SECURITY UNDER THE FLEET FILTER (src/fleet_scope.js,
       sql/schema_v124.sql). A reader whose grants cover some fleets but not
       all, reading a 'param' route — the class where the filter above was
       just rewritten to the reader's fleet and the handler is trusted to put
       it on every statement. From here the database holds it too: each
       statement the handler sends runs as `fleet_request` with app.fleets
       set to the judged fleet, so one that forgot the filter still cannot
       read the other fleet.

       'param' only, deliberately, and only reads. A 'rows' answer is
       computed over every fleet and trimmed by the shaper, and some of its
       per-row figures need the company: /api/lowperf splits the company's
       target over the drivers active that day, and inside one fleet's scope
       that count fell (5 to 3 on the fixture's first day,
       test/rls_routes.test.mjs section 2) — every driver's share of the
       plan would have grown by the same factor. 'global' answers are the
       company's by definition; 'mixed' ones are refused above. A write is
       never narrowed (src/fleet_scope.js says why) — and neither is an
       ACTION that happens to be a GET: the provider probes (cap
       collector.probe) spend quota and record what the provider said
       (src/auth_state.js noteCredential), and src/sources/bolt.js would
       save a successor refresh token (setSetting) if the portal ever handed
       one back. In a read-only scope those writes would be lost — the last
       one for everybody, as a dead credential. A download ('export', READ_CAPS)
       only reads, and is narrowed.

       Applied after the search narrowing, which parses fmCacheKey as a URL;
       the scoped key is not one (rlsCacheKey). */
    if (fleetScopeReady() && !access.allScope && entry.fleet === 'param'
        && (req.method === 'GET' || req.method === 'HEAD')
        && (!entry.cap || READ_CAPS.has(entry.cap) || isDownload(entry, req.method))) {
      /* A fleet id SET LOCAL cannot carry (src/fleet_scope.js validFleets)
         is refused there, never escaped. This gate is an async Express 4
         middleware, where a throw is a request that hangs; so such a reader
         keeps the API's own filter — today's path — and the log says why. */
      try {
        markScoped(req, res, j.targets);
      } catch (e) {
        log.warn('access', 'row-level security not applied to this request', { path, err: String(e.message || e).slice(0, 160) });
      }
    }
    req.fm.levels = L;
    req.fm.entry = entry;
    req.fm.targets = j.targets;

    if (usedReveal || (entry.carries || []).some((c) => NO_STORE.has(c))) {
      res.set('Cache-Control', 'no-store, private');
      /* …and a handler cannot loosen it afterwards: a route that sets its own
         Cache-Control (the receipt image set a year) keeps no-store. */
      const setHeader = res.setHeader.bind(res);
      res.setHeader = (name, value) => (String(name).toLowerCase() === 'cache-control'
        ? setHeader(name, 'no-store, private') : setHeader(name, value));
    }

    installShaper(req, res, entry, L, j.filterRows, roleCodes);
    if (isWrite || entry.cap || entry.auditRead) auditOnFinish(req, res, entry, fm, isWrite);
    return next();
  }

  /* ── four-eyes ────────────────────────────────────────────────────── */
  const stableJson = (v) => (v == null || typeof v !== 'object' ? JSON.stringify(v ?? null)
    : Array.isArray(v) ? `[${v.map(stableJson).join(',')}]`
      : `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${stableJson(v[k])}`).join(',')}}`);
  const hashOf = (v) => createHash('sha256').update(stableJson(v)).digest('hex');

  async function propose(req, res, entry, fm) {
    const payload = { ...(req.body || {}) };
    delete payload.proposal;
    if (entry.fourEyes.dryRunField) payload[entry.fourEyes.dryRunField] = false;
    const summary = String(entry.fourEyes.summary?.(payload) || `${req.method} ${req.path}`).slice(0, 300);
    const { rows } = await db.query(
      `INSERT INTO access_proposal (kind, summary, payload, payload_hash, prepared_by)
       VALUES ($1, $2, $3, $4, $5) RETURNING id`,
      [`${req.method} ${req.path}`, summary, JSON.stringify(payload), hashOf(payload), fm.user.id]);
    const id = Number(rows[0].id);
    await appendAudit(db, { actorId: fm.user.id, actorLabel: svc.recordName(fm.user), action: `propose:${entry.fourEyes.commit}`,
      subjectType: 'proposal', subjectId: id, detail: { route: `${req.method} ${req.path}`, summary }, ip: ip(req), ua: req.get('user-agent') });
    res.set('Cache-Control', 'no-store');
    return res.status(202).json({ ok: true, proposal: id, status: 'awaiting',
      detail: 'Saved for a second person to commit. Anyone else who may commit it will find it under Approvals; nothing has changed yet.' });
  }

  /* Swaps the request for the stored proposal, after every check. */
  /* Proposals being committed right now, in this process. Two commits of one
     proposal arriving together both saw status 'open' and both ran the
     handler (security review, 2026-09-28): the status only moves when the
     first finishes. The API runs as one process, so a claim here closes that
     window; it is released when the response ends either way. */
  const committingNow = new Set();
  async function takeProposal(req, res, entry, fm, L) {
    const id = Number(req.body.proposal);
    if (committingNow.has(id)) { refuse(res, 409, { error: 'in_progress', detail: 'This proposal is being committed right now.' }); return false; }
    const { rows } = await db.query('SELECT * FROM access_proposal WHERE id = $1', [id]);
    const p = rows[0];
    if (!p || p.kind !== `${req.method} ${req.path}`) { refuse(res, 404, { error: 'not_found', detail: 'No such proposal for this action.' }); return false; }
    if (p.status !== 'open') { refuse(res, 409, { error: 'decided', detail: `This proposal was already ${p.status}.` }); return false; }
    if (Number(p.prepared_by) === Number(fm.user.id)) {
      refuse(res, 403, { error: 'four_eyes', detail: 'Someone other than the person who prepared this must commit it.' }); return false;
    }
    if (hashOf(p.payload) !== p.payload_hash) {
      refuse(res, 409, { error: 'tampered', detail: 'The stored proposal no longer matches what was prepared. It cannot be committed.' }); return false;
    }
    for (const c of entry.fourEyes.commitNeeds || []) {
      if ((L[c] || '') !== 'F') { refuse(res, 403, { error: 'withheld', class: c, detail: `Committing this needs ${CLASS[c]?.plain || c}, which your role does not hold.` }); return false; }
    }
    req.body = { ...p.payload };
    committingNow.add(id);
    res.on('close', () => committingNow.delete(id));
    res.on('finish', () => {
      committingNow.delete(id);
      const ok = res.statusCode < 300;
      db.query(`UPDATE access_proposal SET status = $2, decided_by = $3, decided_at = now(), result = $4 WHERE id = $1 AND status = 'open'`,
        [id, ok ? 'committed' : 'failed', fm.user.id, JSON.stringify({ status: res.statusCode })])
        .catch((e) => log.error('access', 'proposal update failed', { err: String(e).slice(0, 200) }));
    });
    return true;
  }

  function installShaper(req, res, entry, L, filterRows, roles) {
    if (!needsShaping(entry, L, { fleets: filterRows })) return;
    const origJson = res.json.bind(res);
    const origSend = res.send.bind(res);
    const shapeAndSend = (obj) => {
      const { body, withheld } = shapeBody(obj, entry, L, { fleets: filterRows, lookup, roles });
      const keys = Object.keys(withheld);
      if (keys.length) res.set('x-fm-withheld', keys.join(','));
      res.fmShaped = true;
      return origJson(body);
    };
    res.json = (obj) => {
      if (res.fmShaped || res.statusCode >= 400) return origJson(obj);
      /* Shape a copy: the response cache may hold this very object. */
      let copy;
      try { copy = JSON.parse(JSON.stringify(obj)); } catch { return origJson(obj); }
      return shapeAndSend(copy);
    };
    res.send = (b) => {
      /* A Buffer is shaped like a string (2026-11-25, AUD-1): the response
         cache now stores and sends UTF-8 bytes, on a miss and on every hit,
         and this hook took only strings — so a one-fleet or phone-less reader
         was sent the company-wide, unredacted answer. rls_gate and access_core
         caught it in CI before it reached production. */
      if (Buffer.isBuffer(b)) b = b.toString('utf8');
      if (res.fmShaped || res.statusCode >= 400 || typeof b !== 'string') return origSend(b);
      const type = String(res.get('content-type') || '');
      if (!type.includes('json')) return origSend(b);
      let obj;
      try { obj = JSON.parse(b); } catch { return origSend(b); }
      return shapeAndSend(obj);
    };
  }

  /* A change made through an address whose caller has no account here (the
     driver's own question, Tesla's token job) leaves a row too, when its
     handler says what it did: `by` names who. Everything else those addresses
     answer (a wrong code, a list) leaves none, as before. */
  function publicNote(req, res, entry) {
    res.on('finish', () => {
      const n = res.locals?.audit;
      if (!n?.action || res.statusCode >= 400) return;
      appendAudit(db, { actorLabel: n.by || 'public', action: n.action || `act:${req.method}`, subjectType: 'route',
        subjectId: `${req.method} ${req.path}`, detail: { status: res.statusCode, ...changeNote(n, entry) },
        ip: ip(req), ua: req.get('user-agent'),
      }).catch((e) => log.error('access', 'audit append failed', { err: String(e).slice(0, 200) }));
    });
  }

  function auditOnFinish(req, res, entry, fm, isWrite) {
    const started = Date.now();
    res.on('finish', () => {
      if (!isWrite && res.statusCode >= 400) return;
      const actor = fm.kind === 'user' ? fm.user : null;
      appendAudit(db, {
        actorId: actor?.id ?? null,
        actorLabel: actor ? svc.recordName(actor) : fm.kind === 'device' ? `device:${fm.device?.name}` : fm.kind,
        action: isWrite || entry.cap ? `act:${entry.cap || req.method}` : `read:${req.path}`,
        subjectType: 'route',
        subjectId: `${req.method} ${req.path}`,
        detail: { status: res.statusCode, ms: Date.now() - started,
          query: Object.keys(req.query || {}), preview: fm.access?.preview || null,
          fleets: fm.targets || null, ...(res.statusCode < 400 ? changeNote(res.locals?.audit, entry) : {}) },
        ip: ip(req), ua: req.get('user-agent'),
      }).catch((e) => log.error('access', 'audit append failed', { err: String(e).slice(0, 200) }));
    });
  }

  /* For routes that decide what to include themselves (the document columns
     on the driver page, the settings values, export addresses): the level
     this caller holds for `cls` on this request. Anonymous callers are
     answered by the legacy admin-token rule in api/admin_gate.js instead. */
  const levelOf = (req, cls) => {
    const fm = req.fm;
    if (!fm || fm.kind === 'anonymous') return null;
    if (fm.kind === 'system') return 'F';
    return fm.levels?.[cls] ?? fm.access?.levels?.[cls] ?? '';
  };

  return { identify, gate, levelOf, resolveSession, mfaRequired, cache, reveals, rlsScope };
}
