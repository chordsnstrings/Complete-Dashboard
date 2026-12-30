/* The page's side of sign-in and access.
   ─────────────────────────────────────────────────────────────────────────
   The server decides everything (api/access/*). This module only draws what
   it decided: who is signed in, which pages will open for them, the "not shown
   to your role" blocks with the true reason, and the one place a change is
   sent with its CSRF header and re-confirmed when the server asks.

   While sign-in is not yet required ('open' mode) and nobody is signed in, the
   product behaves exactly as it always has: every page opens, nothing is
   withheld. Signed in, the page follows the person's role.

   THE SERVER ASKS TWO QUESTIONS, AND ONE PLACE ANSWERS THEM (ULM audit,
   2026-12-28). "Confirm it is you" (403 stepup) was answered in three of the
   forms and unknown to the rest: saving a login, pasting one and the whole HR
   list import ended in a code word, for the very people whose job they are.
   "Sign in" (401 signin) left the page from wherever it was met: a background
   read threw away a half-typed cash entry, and a form with a fetch of its own
   printed the word. Both are now answered under fetch() itself
   (installFetchGuard), so every request of both builds gets the same: the box
   opens once however many ask, the same request goes again with its body, its
   file and its request key, and what was typed stays on the page. */
import { CLASS, ROLE, ROLES, LEVEL_NAME, rank, withheldSentence, cannotSentence, holdersOf } from './access_model.js';
import { sendOnce, saidBy } from './data.js';

const BLANK = Object.freeze({
  loaded: false, answered: false, signedIn: false, kind: 'anonymous', mode: 'open',
  user: null, device: null, access: null, roles: [], owner: false, preview: null, fleets: [], restricted: null,
  waiting: [], owners: [],
});
export const who = { ...BLANK };

/* WHO THIS PAGE WAS DRAWN FOR. Everything on the screen, and everything typed on
   it, is theirs: a change is sent in their name or not at all. `mark` is the
   anti-forgery cookie as it was then: a sign-in in another tab changes it. */
let drawnFor = null;
let mark = '';
const keyOf = (w) => (w?.signedIn ? `${w.kind}:${w.user?.id ?? w.device?.id ?? ''}` : null);
const nameOf = (w) => w?.user?.name || w?.user?.label || w?.user?.email || w?.device?.name || 'Somebody else';
const keep = (k, v) => { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch { /* storage blocked */ } };
const kept = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
/* Two things outlive the kept figures: whether this browser ever had a session
   (so that "your session ended" is said only to somebody who had one), and
   whether signing in was required the last time the server answered (so that an
   open with no signal does not show the figures of the days when it was not). */
const HAD = 'fm.had'; const MODE = 'fm.mode';

const plainFetch = (...a) => (raw || fetch)(...a);
let asking = null;
const whoNow = () => (asking ||= (async () => {
  const r = await plainFetch('/api/auth/me', { credentials: 'same-origin', cache: 'no-store' });
  if (!r.ok) return null;
  noteUntil(r);
  return r.json();
})().catch(() => null).finally(() => { asking = null; }));

export async function loadWho() {
  const now = await whoNow();
  Object.assign(who, BLANK, now || {}, { loaded: true, answered: Boolean(now) });
  /* Only on an ANSWER. A 503 or no connection says nothing about who is
     here, and treating it as "anonymous" threw away a signed-in person's
     kept figures exactly when they were offline and needed them.
     …but not for ever: what was kept for a signed-in person is kept only as
     long as their session could still be alive. A shared browser whose last
     reader's session simply ran out, opened while the server does not answer
     (every deploy's migrations, or no signal), used to paint that reader's
     figures (security review, 2026-09-28). */
  if (now) await take(now);
  else { await forgetIfExpired(); asLastKnown(); }
  return who;
}
/* No answer, and the last person's session could still be alive: the page is drawn
   for them, by name and by role, as the server last said. It was drawn for a
   visitor: every door in the menu open, and "Sign in" beside figures that were
   theirs. Kept with the figures, and dropped with them. */
const ME = 'fleet.swr.me';
function asLastKnown() {
  let last = null;
  try { last = kept(KEPT_UNTIL) ? JSON.parse(kept(ME)) : null; } catch { /* not readable: nobody */ }
  if (!last?.signedIn || last.restricted) return;
  Object.assign(who, last, { loaded: true, answered: false });
  drawnFor = personOf(last); mark = csrf();
}
const personOf = (now) => ({ key: keyOf(now), name: nameOf(now), email: now.user?.email || '' });
/* An answer about who is here, taken as the page's own. */
async function take(now) {
  Object.assign(who, BLANK, now, { loaded: true, answered: true });
  mark = csrf();
  keep(MODE, who.mode);
  if (who.signedIn) { drawnFor = personOf(now); keep(HAD, '1'); }
  await partitionStorage();
  keep(ME, who.signedIn ? JSON.stringify(now) : null);
}
/* Until when what is kept may be shown with no answer from the server: as long
   as the session itself could live without another request. The server says it on
   every answer (x-fm-until, api/access/middleware.js), so a thirty-day session
   keeps for as long as it lasts and a one-hour one no longer. IDLE_MS stands in
   for a server that does not say. */
const KEPT_UNTIL = 'fleet.swr.until';
const IDLE_MS = 12 * 3600_000;
let until = 0;
function noteUntil(r) {
  const t = Number(r.headers?.get?.('x-fm-until'));
  if (!t || Math.abs(t - until) < 60_000) return;
  until = t; keep(KEPT_UNTIL, String(t));
}
async function forgetKept() {
  until = 0;
  try {
    for (const k of Object.keys(localStorage)) if (k.startsWith('fleet.swr') || k === 'adminToken') localStorage.removeItem(k);
  } catch { /* storage blocked */ }
  await dropWorkerCopies();
}
async function dropWorkerCopies() {
  try {
    if (typeof caches === 'undefined') return;
    await Promise.all((await caches.keys()).filter((k) => /-data(-\d+)?$/.test(k)).map((k) => caches.delete(k)));
  } catch { /* no Cache Storage */ }
}
async function forgetIfExpired() {
  const t = Number(kept(KEPT_UNTIL) || 0);
  if (t ? Date.now() > t : kept(MODE) === 'enforced') await forgetKept();
}

/* The browser keeps recent answers (swr.js, and the worker's copy) for a fast
   first paint and for no signal. Those are shaped for the person who read them,
   so when a different person, or the same person with different access, uses this
   browser, what is kept is thrown away before anything is painted from it.
   …AND WHEN SIGNING IN BECOMES REQUIRED. What was read while the app was open to
   everybody is a stranger's to see from that moment on; nothing dropped it,
   because an unsigned reader before the switch and one after it looked the same
   ("anonymous") to the check below (ULM audit, 2026-12-28). */
async function partitionStorage() {
  if (!who.signedIn && who.mode === 'enforced') { await forgetKept(); return; }
  const tag = who.signedIn
    ? `${keyOf(who)}:${JSON.stringify(who.access?.byFleet || {})}:${who.preview || ''}`
    : 'anonymous';
  try {
    if (kept('fleet.swr.who') !== tag) {
      for (const k of Object.keys(localStorage)) if (k.startsWith('fleet.swr.v')) localStorage.removeItem(k);
      /* The shared admin token the old Settings page kept here goes too: it is
         a write key, and the next person at this browser is not the one who
         typed it (security review, 2026-09-28). */
      localStorage.removeItem('adminToken');
      localStorage.setItem('fleet.swr.who', tag);
      await dropWorkerCopies();
    }
    if (!who.signedIn) localStorage.removeItem(KEPT_UNTIL);
    else if (!until) localStorage.setItem(KEPT_UNTIL, String(Date.now() + IDLE_MS));
  } catch { /* storage blocked: nothing is kept anyway */ }
}

/* May this screen be drawn? Both shells ask, once, after loadWho(). */
export function mayDraw() {
  if (who.restricted) { toSignIn('setup'); return false; }
  if (who.signedIn || (who.answered && who.mode !== 'enforced')) { openAskedFile(); return true; }
  if (who.answered) { toSignIn(whyOut()); return false; }
  /* The server did not answer. While signing in is optional, or while the last
     person's session could still be alive, the kept copy is drawn as before.
     Otherwise there is nothing this browser may show, and it says so: the
     sign-in page cannot be asked for either. */
  if (kept(MODE) !== 'enforced' || kept(KEPT_UNTIL)) return true;
  const box = document.createElement('main');
  box.className = 'access-closed access-away'; box.setAttribute('role', 'alert');
  box.innerHTML = '<h2>FleetMirror cannot be reached</h2><p>You are not signed in on this device, so nothing is shown while there is no connection. Sign in when it is back.</p><button type="button">Try again</button>';
  box.querySelector('button').onclick = () => location.reload();
  document.body.replaceChildren(box);
  return false;
}

/* ── something typed here ──────────────────────────────────────────────
   A page with something typed on it is never left by itself. Not a search box
   and not a filter: those are one press to put back. */
const touched = new Set();
const FILTER = '[type=search]:not(.depform *, .m-form *), [type=range], .toolbar *, .lp-range *, .access-dialog *, .access-bar *, .inp, .m-inp, #fFleet, [data-filter]';
const FIELD = 'form *, .depform *, .m-form *, .depfield *, .depinput, .setrow *, textarea, [type=file], [type=password]';
const hasValue = (i) => (['checkbox', 'radio'].includes(i.type) ? i.checked !== i.defaultChecked
  : i.type === 'file' ? i.files?.length > 0 : i.isContentEditable ? i.textContent.trim() !== '' : i.value !== '' && i.value != null);
if (typeof document !== 'undefined' && document.addEventListener) {
  for (const ev of ['input', 'change']) {
    document.addEventListener(ev, (e) => {
      const i = e.target;
      if (i?.matches?.(FIELD) && !i.matches(FILTER)) touched.add(i);
    }, true);
  }
}
export const typedHere = () => {
  for (const i of touched) if (!i.isConnected) touched.delete(i);
  return [...touched].some(hasValue);
};

/* ── the guard: every request this page sends ─────────────────────────────
   Same-origin /api/ only. Not the driver's own page (/api/me), whose door is
   its own (api/driver_door.js), and not signing in itself, whose answers belong
   to the form that sent them. Each question is answered at most once for one
   request: a server that goes on asking is shown, not looped. */
let raw = null;
const DOOR = /^\/api\/(me|auth\/(me|login|link|reset|logout|sso|device|methods|stepup|passkey\/(login|stepup)))(\/|$)/;
const answerOf = (status, error, detail) => new Response(JSON.stringify({ error, detail }),
  { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
const NOT_SENT = 'What you typed is still here.';
export function installFetchGuard() {
  if (raw || typeof window === 'undefined' || !window.fetch) return;
  raw = window.fetch.bind(window);
  window.fetch = (input, init = {}) => {
    let call = null;
    try {
      const isReq = typeof Request !== 'undefined' && input instanceof Request;
      const url = new URL(isReq ? input.url : input, location.href);
      /* Every same-origin API call, GETs included: a few GETs act (a probe
         spends provider quota), and the server asks those for the header too. A
         custom header on a same-origin request costs nothing and triggers no
         preflight. */
      if (url.origin === location.origin && url.pathname.startsWith('/api/')) {
        call = { path: url.pathname, isReq, method: String(init?.method || (isReq ? input.method : 'GET')).toUpperCase() };
      }
    } catch { /* leave the request exactly as it was */ }
    return call ? send(input, init || {}, call) : raw(input, init);
  };
  fileLinks();
  watchDoor();
}
async function send(input, init, { path, isReq, method }) {
  const change = !['GET', 'HEAD', 'OPTIONS'].includes(method);
  const own = new Headers(init.headers || (isReq ? input.headers : undefined));
  const askable = !DOOR.test(path);
  const did = {};
  /* A request object's body can be read once: each send gets a copy. FormData,
     files and strings can be sent again as they are. */
  const go = async () => {
    const h = new Headers(own);
    /* The cookie's value now, not the one the caller read before the sign-in
       that has just changed it. */
    if (csrf()) h.set('x-fm-csrf', csrf());
    const r = await raw(isReq ? input.clone() : input, { ...init, headers: h, credentials: init.credentials || 'same-origin' });
    noteUntil(r);
    return r;
  };
  /* Somebody may have signed in or out in another tab since this page was drawn:
     the cookie has changed. A change waits for the answer to who is here now. */
  if (change && askable && drawnFor && csrf() !== mark && location.pathname !== '/signin') {
    const o = await signedOut(null, change);
    if (o.answer) return o.answer;
  }
  for (;;) {
    const r = await go();
    if (path === '/api/auth/logout' && r.ok) keep(HAD, null);
    if ((r.status !== 401 && r.status !== 403) || !askable) return r;
    let error = null; let detail = null;
    try { ({ error, detail } = await r.clone().json()); } catch { return r; }
    if (did[error]) return r;
    did[error] = true;
    if (error === 'csrf') { await whoNow(); if (csrf()) continue; return r; }
    if (error === 'stepup') {
      const said = await confirmOnce(detail);
      if (said === 'yes') continue;
      if (said === 'no') return answerOf(403, 'not_confirmed', `Not ${change ? 'sent' : 'opened'}: you did not confirm it is you.${change ? ` ${NOT_SENT}` : ''}`);
      error = 'signin'; did.signin = true;           // the session ended while the box was open
    }
    if (error === 'signin' && location.pathname !== '/signin') {
      const o = await signedOut(r, change);
      if (o.answer) return o.answer;
      continue;
    }
    if (error === 'restricted' && location.pathname !== '/signin') {
      if (typedHere()) { bar('setup'); return answerOf(403, 'setup_first', `${detail || 'Finish setting up your account first.'} ${NOT_SENT}`); }
      return leaving('setup', r);
    }
    return r;
  }
}
/* One box for everybody who asks at the same moment. */
let confirming = null;
const confirmOnce = (detail) => (confirming ||= confirmIdentity(detail)
  .then(() => 'yes', (e) => (e?.signedOut ? 'out' : 'no')).finally(() => { confirming = null; }));

/* The page is being left for the sign-in page: the answer is held back a moment,
   so that no panel paints a failure on the way out. */
let left = false;
async function leaving(why, r) {
  if (!left) { left = true; toSignIn(why); }
  await new Promise((ok) => { setTimeout(ok, 4000); });
  return r || answerOf(401, 'signed_out', 'You are signed out. Sign in to go on.');
}
const otherPerson = (now) => `${nameOf(now)} is signed in now. This page was opened by ${drawnFor.name}, so nothing was sent. Reload the page to go on as ${nameOf(now)}.`;
/* 401: is nobody here, or somebody else? Asked again before anything is said. */
async function signedOut(r, change) {
  const now = await whoNow();
  /* No answer: whose name a change would go under is not known, so it waits. */
  if (!now) return r ? { answer: r } : { answer: answerOf(503, 'unavailable', `${change ? 'Not sent: ' : ''}FleetMirror could not check who is signed in. ${change ? `${NOT_SENT} ` : ''}Try again.`) };
  if (now.signedIn) return adopt(now);
  /* A visitor who never signed in, while signing in is optional: the answer is
     the form's own, as it always was. */
  if (now.mode !== 'enforced' && !drawnFor) return r ? { answer: r } : {};
  keep(MODE, now.mode);
  const why = whyOut(now.mode);
  if (!change) {
    if (typedHere()) { bar(why); return { answer: answerOf(401, 'signed_out', 'You are signed out. Sign in to go on.') }; }
    return { answer: await leaving(why, null) };
  }
  const box = await boxModule();
  if (!box) return { answer: answerOf(401, 'signed_out', `Not sent: you are not signed in. ${NOT_SENT} Sign in on another tab, then press the button again.`) };
  const said = await askOnce(why, true);
  if (said) return adopt(said);
  bar(why);
  return { answer: answerOf(401, 'signed_out', `Not sent: you are not signed in. ${NOT_SENT}`) };
}
/* Somebody is signed in: the person this page is about, the first one on it, or
   another one. */
async function adopt(now) {
  if (drawnFor && keyOf(now) !== drawnFor.key) {
    boxModule().then((m) => m?.showBar({ text: `${nameOf(now)} is signed in now. This page was opened by ${drawnFor.name}. Nothing can be sent from it.`, button: 'Reload the page', go: () => location.reload() }));
    return { answer: answerOf(409, 'other_person', otherPerson(now)) };
  }
  /* A page drawn for a visitor shows every door open; once this form is sent, the
     next page is drawn for the person who signed in. */
  if (!drawnFor) addEventListener('hashchange', () => location.reload(), { once: true });
  await take(now);
  boxModule().then((m) => m?.hideBar());
  return {};
}
let boxLoad = null;
const boxModule = () => (boxLoad ||= import('./signin_box.js').catch(() => { boxLoad = null; return null; }));
let askingIn = null;
const askOnce = (why, sending = false) => (askingIn ||= boxModule()
  .then((m) => m.askSignIn({ why, sending, email: drawnFor?.email || '', name: drawnFor?.name || '', whoNow, post }))
  .finally(() => { askingIn = null; }));
const BAR = {
  expired: 'You are signed out. Sign in to go on. What you typed stays here.',
  required: 'FleetMirror now asks everyone to sign in. Sign in to go on. What you typed stays here.',
  '': 'Sign in to go on. What you typed stays here.',
};
async function bar(why) {
  const m = await boxModule();
  if (!m) return;
  if (why === 'setup') { m.showBar({ text: 'Your account is not set up yet. What you typed stays here.', button: 'Finish setting up', go: () => window.open(signInUrl('setup'), '_blank', 'noopener') }); return; }
  m.showBar({ text: BAR[why] || BAR[''], button: 'Sign in', go: async () => { const now = await askOnce(why); if (now) await adopt(now); } });
}
/* THE MOMENT SIGNING IN BECOMES REQUIRED, and the end of a session, on a page
   that asks for nothing by itself. A list somebody opened before the switch
   stayed on the screen, readable to anybody, until it was pressed. So a visible
   page asks once a minute, and when it is looked at again: only while it was
   drawn for a visitor, or when its person's session can have ended. */
function watchDoor() {
  let at = Date.now();
  const look = async () => {
    if (document.visibilityState === 'hidden' || !who.answered || location.pathname === '/signin' || Date.now() - at < 55_000) return;
    if (drawnFor && Date.now() < until) return;
    at = Date.now();
    const now = await whoNow();
    if (!now) return;
    if (now.signedIn) { if (drawnFor && keyOf(now) !== drawnFor.key) await adopt(now); return; }
    if (now.mode === 'enforced' || drawnFor) await signedOut(null, false);
  };
  setInterval(look, 60_000);
  document.addEventListener('visibilitychange', look);
}

/* ── a link to a file ─────────────────────────────────────────────────────
   A receipt, a workbook, the bank's file: plain links, followed by the browser
   and not by this code. One that opens in a new tab goes: the server takes a
   signed-out reader to the sign-in page and back (api/access/middleware.js). One
   that saves a file or replaces this page is asked about first: a browser would
   save the sign-in page under the file's name, or leave a half-typed form. */
const FILE = /^\/api\/(export\/[\w.-]+|ledger\/receipt\/[0-9a-f]+|picture\/(car|person)\/[0-9a-f]+|(garage|accidents)\/attachment|agent\/file\/[^/]+\/[^/]+|pay\/bank-file\/text|access\/report\/preview)$/;
/* Files the server may ask a confirmation for: fetched, so that it can. */
const ASKED = /^\/api\/pay\/bank-file\/text$/;
function fileLinks() {
  document.addEventListener('click', async (e) => {
    const a = e.target.closest?.('a[href^="/api/"]');
    if (!a || e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    if (a.dataset.go) { delete a.dataset.go; return; }
    const path = new URL(a.href).pathname;
    const fetched = ASKED.test(path);
    if (!fetched && (a.target === '_blank' || (!drawnFor && who.mode !== 'enforced'))) return;
    e.preventDefault();
    if (fetched) { try { await saveFile(a.href, a.getAttribute('download')); } catch (err) { say(err.message); } return; }
    const now = await whoNow();
    if (now && (!now.signedIn || (drawnFor && keyOf(now) !== drawnFor.key)) && (now.mode === 'enforced' || drawnFor)) {
      const o = await signedOut(null, true);
      if (o.answer) { say(now.signedIn ? otherPerson(now) : 'The file was not opened: you are not signed in.'); return; }
    }
    a.dataset.go = '1'; a.click();
  });
}
async function saveFile(url, name) {
  const r = await fetch(url, { credentials: 'same-origin', cache: 'no-store' });
  if (!r.ok) { let j = null; try { j = await r.json(); } catch { /* not json */ } throw new Error(saidBy(j, r.status)); }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(await r.blob());
  a.download = /filename="([^"]+)"/.exec(r.headers.get('content-disposition') || '')?.[1] || name || 'file';
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
}
/* One sentence in a box, for a press that has no place of its own to answer in. */
function say(text) {
  const d = document.createElement('dialog');
  d.className = 'access-dialog';
  d.innerHTML = '<form method="dialog"><p role="alert"></p><div class="ac-row"><button type="submit">Close</button></div></form>';
  d.querySelector('p').textContent = text;
  d.addEventListener('close', () => d.remove());
  document.body.append(d); d.showModal?.() ?? d.setAttribute('open', '');
}
/* Back from the sign-in page to the file whose link had brought the reader there. */
function openAskedFile() {
  const file = new URLSearchParams(location.search).get('file');
  if (!file) return;
  history.replaceState(history.state, '', `${location.pathname}${location.hash}`);
  try {
    const u = new URL(file, location.origin);
    if (u.origin === location.origin && FILE.test(u.pathname)) setTimeout(() => location.assign(`${u.pathname}${u.search}`), 0);
  } catch { /* not an address */ }
}

/* Is the page following a role right now? Not for an anonymous visitor while
   sign-in is optional — they get the product as it always was. */
export const gated = () => who.signedIn === true;

export const csrf = () => {
  const m = document.cookie.match(/(?:^|;\s*)fm_csrf=([^;]+)/);
  return m ? decodeURIComponent(m[1]) : '';
};
export const csrfHeaders = () => (csrf() ? { 'x-fm-csrf': csrf() } : {});

/* ── where a signed-out reader goes ───────────────────────────────────── */
/* The reason is the true one. "Your session ended" was said to every visitor who
   met a page that needs a name, and to the whole office on the day signing in
   became required: people who never had an account (ULM audit, 2026-12-28). */
export const whyOut = (mode = who.mode) => (drawnFor || kept(HAD) ? 'expired' : mode === 'enforced' ? 'required' : '');
const signInUrl = (reason) => {
  /* From the sign-in page itself, keep where the reader was going. */
  const back = location.pathname === '/signin'
    ? (new URLSearchParams(location.search).get('back') || '/')
    : `${location.pathname}${location.search}${location.hash}`;
  const q = new URLSearchParams({ back });
  if (reason) q.set('why', reason);
  return `/signin?${q}`;
};
export function toSignIn(reason = '') { location.assign(signInUrl(reason)); }

/* ── withheld answers ─────────────────────────────────────────────────── */
/* A panel whose answer is not shown to this role, on a page that is: the
   page draws the rest, and the withheld banner at its top (from the refusal's
   x-fm-withheld) says what was left out and why. Any other failure still
   fails. */
export const unlessWithheld = (p, fallback) => Promise.resolve(p).catch((e) => {
  if (e instanceof WithheldError || e?.name === 'WithheldError') return typeof fallback === 'function' ? fallback(e) : fallback;
  throw e;
});
export class WithheldError extends Error {
  constructor(body, status) {
    super(body?.detail || 'Not shown to your role.');
    this.name = 'WithheldError';
    this.withheld = body || {};
    this.status = status;
  }
}
/* What this render's answers left out, gathered by api() from the
   x-fm-withheld header, and shown once at the top of the page. */
const seen = new Map();
export function noteWithheld(header) {
  for (const c of String(header || '').split(',').map((s) => s.trim()).filter(Boolean)) {
    if (c === 'FLEET') continue;
    if (!seen.has(c)) seen.set(c, levelOf(c));
  }
}
export const resetWithheld = () => { seen.clear(); refused.clear(); };
/* A READ THE ROLE MAY NOT MAKE DID NOT FAIL. Pages wrote "did not load" and
   "could not be read" over an address the server refused on purpose, so Finance
   read that the waits "did not load" and would call somebody (sweep of
   2026-12-28). data.js notes the address; a page asks with its own words. */
const refused = new Set();
export const noteRefused = (path) => { refused.add(String(path || '').split('?')[0]); };
export const unread = (path, words, instead = NOT_SHOWN) => (refused.has(path) ? instead : words);
export const withheldNow = () => [...seen.entries()];

/* A HIDDEN FIGURE IS NEVER A NOUGHT (docs/RUN-PLAN.md, ROLES, 2026-12-28).
   ─────────────────────────────────────────────────────────────────────────
   WHAT WAS WRONG. A withheld value reaches the page as null (api/access/
   shape.js), and null added up is 0. On the practice copy the Dispatcher read
   "Trips completed 0" in a month of 14,730, HR read "No driver took a booking"
   and the Technician "No car has both revenue and a booked distance": about 40
   pages, each with the reason that is right for the Owner and false for them.

   WHY IT IS DECIDED BY THE NAME. One idea has one name on every page (./terms.js),
   so the name of a figure says which class of data it is: Gross Revenue is
   revenue wherever it stands. So the tile, the table, the note, the empty chart
   (./ui.js, ./charts.js, m/ui.js) ask here before they print a nought or a
   reason, and the pages themselves need not.

   TWO THINGS KEEP IT TRUE. It speaks only where an answer of THIS page said it
   left that class out (`seen`, from the server's own header), so a role that is
   given the class on one page by a rule of its own keeps its real noughts there.
   And it replaces a nought or a missing value only: a figure the server did send
   is always printed. */
const FIGURE = [
  [['CASH', 'COST'], /\bcash (held|in hand|handed|on hand|balance|hand-in)|\badvances?\b|\bwallets?\b|\bcharging cost|powerdrive charge/i],
  [['REV', 'EARN'], /\brevenue\b|\bfares?\b|\bpriced\b|\ba price\b|\bcommission\b|\btips?\b|\btolls?\b|\bearn(ed|s|ings?|er|ers)?\b|\bmoney\b|\bpaid trip|\bAED\b/i],
  [['SAL'], /\bdriver pay\b|\bsalar(y|ies)\b|\bshare of the base\b/i],
  [['PAY'], /\bpayouts?\b|\bsettlements?\b|\bpaid out\b/i],
  [['COST', 'GAR'], /\bcosts?\b|\bcar profit\b|\bgross profit\b/i],
  [['BK', 'COND'], /\bcomplet(ed|ion)\b/i],
  [['COND'], /\bcancel|\bratings?\b|\baccept|\bdeclin|\balerts?\b|\bharsh\b/i],
  [['BK'], /\bbookings?\b|\bbooked\b|\bpeople who worked\b|\btrips?\b|\bjobs?\b|\bdrove\b|\bdriven\b|\bactive drivers?\b|\btook a booking\b|\bworked\b/i],
  [['LOC'], /\bpick-?ups?\b|\bdrop-?offs?\b|\bareas?\b|\broutes?\b/i],
];
export const NOT_SHOWN = 'not shown to your role';
/** The class that keeps the figure named here from this reader on this page, or null. */
export function hiddenIn(name) {
  if (!gated() || !seen.size) return null;
  const t = String(name ?? '');
  for (const [classes, words] of FIGURE) {
    if (!words.test(t)) continue;
    const c = classes.find((k) => seen.has(k) && rank(seen.get(k)) < rank('M'));
    if (c) return c;
  }
  return null;
}
/** Is this class kept from the reader on this page? The first of them that is, or
    null: for a page whose own arithmetic would count hidden values as none. */
export const hides = (...classes) => (gated()
  ? classes.find((k) => seen.has(k) && rank(seen.get(k)) < rank('M')) || null : null);
/** The words for a name that did not come. One kept from the reader is not a
    person without a name: the Analyst read "null, 1,112 km" for a driver on
    Driving safety and "(unnamed)" down the whole of Cancellations (2026-12-28). */
export const nameless = (plain = '(unnamed)', ...classes) => (hides(...(classes.length ? classes : ['ID', 'ACCUSE'])) ? 'name not shown to your role' : plain);
/* A value that says "none": a dash, a word, or a nought with its unit. */
const NONE = /^(|[\u2014\u2013-]|n\/a|none( reported)?|nobody|null|(no|not) [a-z]+( [a-z]+)?( yet)?|(AED\s*)?[+\u2212-]?0([.,]0+)?\s*(%|h|km|min|trips?|bookings?|drivers?|cars?|days?)?|(0|\u2014) of [\d,.]+.*|.* of 0)$/i;
export const isNought = (v) => v == null || NONE.test(String(v).replace(/<[^>]*>/g, '').trim());
/* A sentence that opens by saying there is none. A longer one is an
   explanation, and is the page's own to get right. */
const SAYS_NONE = /^\W*(no|none|nobody|not one|not a single|nothing|never|0|AED 0(\.0+)?|of 0)\b|\b(no fare (reported|is on record)|reports? (a|no) fare|carries (a|no) fare)\b/i;
const REFUSED_READ = /(?:not be (?:read|drawn|loaded)|not (?:load|answer))\b[^:]*: (Not shown to your role\b[^]*?)(?: Nothing is counted for them\.)?$/i;
/** The same words, or the true ones where the reader's role hides what they are about. */
export function trueWhy(text, { full = false } = {}) {
  const t = String(text ?? '');
  /* "These could not be read: Not shown to your role: vehicles." A refusal is not a failed read, and only its own words are true. */
  const no = REFUSED_READ.exec(t);
  if (no) return full ? no[1].replace(/\.+$/, '.') : NOT_SHOWN;
  if (!t || t.length > 220 || !SAYS_NONE.test(t)) return text;
  const c = hiddenIn(t);
  return !c ? text : full ? withheldSentence(c, { level: seen.get(c) }) : NOT_SHOWN;
}

/* ── levels and pages ─────────────────────────────────────────────────── */
export function levelOf(cls, { any = true } = {}) {
  if (!gated()) return 'F';
  const a = who.access || {};
  return (any ? a.levelsAny?.[cls] : a.levels?.[cls]) || '';
}
export const canDo = (cap) => !gated() || (who.access?.capsAny || []).includes(cap);

/** Is a file about this class theirs to take? Asked before its button is drawn. */
export const mayExport = (cls) => !gated() || rank(levelOf(cls)) >= rank('M');

/* The class each page is ABOUT (collector/docs/ULM-DESIGN.md §7.1, Appendix
   B). A page opens when the reader holds its subject at any level on at least
   one of their fleets; everything else on it follows their levels. */
export const VIEW_SUBJECT = Object.freeze({
  action: 'ID', advance: 'CASH', advances: 'CASH', analyst: 'REV', 'analyst/rules': 'ID', cancellations: 'ID', capacity: 'BK',
  causes: 'BK', charging: 'CASH', cohort: 'ID', 'cohort/settlement-cash': 'CASH', compare: 'BK', compliance: 'ID',
  corporate: 'REV', 'corporate/approach': 'LOC', 'corporate/guests': 'PAX', corridors: 'LOC', coverage: 'SYS',
  day: 'BK', demand: 'BK', deposits: 'CASH', where: 'CASH', income: 'REV', driver: 'ID', 'driver/earnings': 'EARN', 'driver/money': 'CASH',
  /* A driver's and a vehicle's tabs are each about what their own routes are
     about (api/access/manifest.json): Quality is conduct, Territory is
     places, Trips is bookings, Unauthorized trips names a likely driver. */
  'driver/territory': 'LOC', 'driver/quality': 'COND', 'driver/trips': 'BK', 'driver/unauthorized': 'ACCUSE', 'driver/pay': 'SAL',
  'vehicle/compliance': 'VEH', 'vehicle/garage': 'VEH', 'off-road': 'VEH', garage: 'VEH', 'garage/costs': 'GAR', 'garage-visit': 'VEH', accidents: 'VEH', accident: 'VEH', 'car-health': 'VEH', 'tesla-control': 'VEH', drivers: 'ID', feeds: 'VEH', finance: 'REV', forecast: 'BK', 'hr-roster': 'HR', 'driver-category': 'ID', 'driver-category/tiers': 'SYS', identity: 'MRG',
  'hotel-payment': 'PAY', 'import-sheet': 'CASH', insights: 'ID', live: 'LOC', 'low-performers': 'EARN', map: 'LOC', messages: 'CT', notfound: 'SYS',
  /* RUN (docs/RUN-PLAN.md): the pages added so that the company runs here alone. */
  'to-do': 'SYS', 'shift-plan': 'ID', 'cash-day': 'CASH', 'cash-box': 'CASH', 'driver-sheet': 'HR',
  /* One driver's record, without a wage on it: whoever may set a category. */
  'driver-sheet/add': 'ID', 'driver-sheet/one': 'ID', 'add-car': 'VEH', leavers: 'ID', 'driver-notes': 'HR', 'send-text': 'CT', 'service-due': 'VEH', parts: 'VEH', complaints: 'ID', 'cash-stop': 'ID', 'cash-taken': 'ID', 'office-staff': 'HR',
  'online-time': 'ID', 'online-hours': 'BK', opening: 'CASH', 'record-cost': 'COST', 'record-car': 'COST', 'profit-car': 'REV', 'cars-sold': 'REV', 'hotel-invoices': 'REV', 'hotel-invoice': 'REV', 'make-invoice': 'REV', 'vehicle-costs': 'COST', 'cost-types': 'COST', handover: 'VEH', 'monthly-totals': 'COST', 'salik-statement': 'COST', missing: 'COST', suppliers: 'COST', 'bank-match': 'COST', 'month-close': 'COST', 'driver-pay': 'SAL', 'pay-run': 'SAL', 'pay-rules': 'SAL', leave: 'HR', salik: 'COST', 'salik/doubtful': 'COST', fine: 'COST', 'profit-driver': 'COST', optimise: 'LOC', overview: 'BK', payouts: 'PAY', performance: 'ID', 'driver-questions': 'SAL', contracts: 'HR', 'end-of-service': 'SAL',
  performer: 'ID', platforms: 'BK', 'platforms/funnel': 'COND', 'platforms/tiers': 'BK', playbook: 'REV',
  policy: 'CASH', property: 'REV', 'property/drivers': 'ID', 'property/guests': 'PAX', provenance: 'REV',
  providers: 'SYS', receipts: 'PAY', reconcile: 'PAY', retention: 'BK', revenue: 'REV', roster: 'ID',
  'roster/states': 'SYS', safety: 'COND', 'safety/events': 'VEH', 'safety/vehicles': 'VEH', salary: 'SAL',
  /* The first page, the month's target hour by hour (2026-10-02): about
     revenue; its trip counts follow the reader's BK level. */
  target: 'REV',
  /* The Month target page (2026-10-08): the month's days against the target
     and each driver against their share — revenue first; names follow ID,
     a driver's gross EARN, trips BK, each said in words where withheld. */
  'month-target': 'REV',
  'same-person': 'MRG', segment: 'COND', segments: 'COND', settings: 'CRED', settlement: 'REV',
  'settlement/cash': 'CASH', 'settlement/receivables': 'PAY', slot: 'BK', sources: 'SYS', supply: 'BK',
  'top-performers': 'ID', trip: 'BK',
  /* Low performers and its watch lists (2026-10-19): each driver's fares
     against their share of the target — earnings, so EARN; names follow ID. */
  watchlist: 'EARN', trips: 'BK', unauthorized: 'COND', unit: 'REV', 'unit/assets': 'VEH',
  'unit/drivers': 'ID', vehicle: 'VEH', 'vehicle/drivers': 'ID', 'vehicle/earnings': 'REV',
  /* An unauthorized trip followed as a case (2026-12-25): the list is
     about conduct, as #unauthorized is; the month is money received; taking it
     is the cash desk's. Each page's subject is its route's own subject
     (api/access/manifest.json). */
  'to-review': 'COND', 'money-recovered': 'REV', 'recovered-trip': 'CASH',
  'vehicle/movement': 'LOC', 'vehicle/safety': 'COND', 'vehicle/trips': 'BK', vehicles: 'VEH',
  /* Flights landing and the fleet's airport trips (2026-11-16): bookings
     counted by hour — /api/airport answers totals only, no names. */
  airport: 'BK',
  /* The account and access pages decide for themselves. */
  account: null, access: null, approvals: null, 'fleet-names': null,
});
export const PHONE_SUBJECT = Object.freeze({
  today: 'REV', overview: 'REV', money: 'REV', finance: 'REV', unit: 'REV', settlement: 'REV', revenue: 'REV',
  people: 'ID', drivers: 'ID', 'online-time': 'ID', fleet: 'VEH', vehicles: 'VEH', vehicle: 'VEH', driver: 'ID',
  live: 'LOC', safety: 'VEH', unauthorized: 'COND', sources: 'SYS', trips: 'BK', more: null, payouts: 'PAY',
  'low-performers': 'EARN', watchlist: 'EARN',
  corporate: 'REV', analyst: 'REV', optimise: 'LOC', credentials: 'CRED', deposits: 'CASH', where: 'CASH', account: null,
});
const VEHICLE_COHORT = /^(vehicles|safety|unit-(idle-documented|moved-unpaid|still))/;
export function subjectOf(view, sub = '', param = '', { phone = false } = {}) {
  const map = phone ? PHONE_SUBJECT : VIEW_SUBJECT;
  if (view === 'cohort') {
    const p = String(param || '');
    if (/^settlement-cash/.test(p)) return 'CASH';
    /* safety-drivers ranks PEOPLE by harsh events: conduct, not vehicles.
       retention-* is read from /api/retention: bookings per person. */
    if (/^safety-drivers/.test(p)) return 'COND';
    if (/^retention/.test(p)) return 'BK';
    return VEHICLE_COHORT.test(p) ? 'VEH' : 'ID';
  }
  /* `#driver/<id>/money` puts the tab in `sub`; `#platforms/tiers` and
     `#settlement/cash` put it in `param`. Either may name the page. */
  if (sub && `${view}/${sub}` in map) return map[`${view}/${sub}`];
  if (param && `${view}/${param}` in map) return map[`${view}/${param}`];
  if (view in map) return map[view];
  /* A desktop page opened on the phone (the fallback) is about what it is
     about on the desktop. */
  if (phone) return subjectOf(view, sub, param);
  return 'SYS';
}
/* Pages that are an ACTION rather than a class of data: open to whoever
   holds the action. #access manages people, so it opens for the Owner and an
   Access admin; everyone else is told so, and it is not in their menu. */
export const VIEW_CAP = Object.freeze({ access: 'access.manage', 'make-invoice': 'cost.record',
  /* Operations' own page (OPS, 2026-12-30): Accounts answers on Cash hand-in. */
  'cash-taken': 'cash.take' });
export const VIEW_CAP_WHY = Object.freeze({
  'make-invoice': cannotSentence(['cost.record']), 'cash-taken': cannotSentence(['cash.take']),
  access: 'Deciding who can see what is for the Owner and Access admins. Ask one of them if you need a change.',
});
/* ANOTHER DOOR FOR ONE ROLE (RUN, 2026-12-28), as `subjectFor` is for the
   address behind the page (api/access/manifest.json): { page: { role: class } }.
   A driver's joining date and basic wage are HR's to type and Finance's to pay
   by: Finance held the approval and was shown a closed page. */
export const VIEW_FOR = Object.freeze({ contracts: { FIN: 'SAL' }, 'driver-sheet': { FIN: 'SAL' }, retention: { HRO: 'HR' }, 'driver-notes': { OPS: 'COND' },
  /* Operations records a fine and says who had the car; who pays is Finance's. */
  fine: { OPS: 'VEH' } });
/* PAGES BUILT FROM TOTALS. A role may hold a class only as totals (level A:
   the Dispatcher's conduct and passengers, the Technician's bookings, a wall
   screen's places and vehicles). A page opens on A only when every route
   behind its subject answers an aggregate — measured from the routes each
   page calls (bin/access-sweep.mjs report) against their grain in
   api/access/manifest.json, 2026-09-28. Every other page is a list or a
   record, which the server refuses at A; offering it in the menu and then
   refusing it is the defect this closes. */
export const VIEW_AGGREGATE = Object.freeze(new Set(['capacity', 'causes', 'demand', 'forecast', 'optimise',
  'overview', 'platforms', 'platforms/tiers', 'supply', 'corridors', 'corporate/approach', 'analyst', 'corporate', 'finance',
  'provenance', 'revenue', 'settlement', 'receipts', 'reconcile', 'airport']));
export const PHONE_AGGREGATE = Object.freeze(new Set(['today', 'overview', 'money', 'finance', 'settlement',
  'revenue', 'corporate', 'analyst', 'optimise']));
function viewKey(view, sub, param, phone) {
  const map = phone ? PHONE_SUBJECT : VIEW_SUBJECT;
  if (sub && `${view}/${sub}` in map) return `${view}/${sub}`;
  if (param && `${view}/${param}` in map) return `${view}/${param}`;
  return view;
}
/* THE LIST A PAGE IS BUILT ON, where that is not the page's subject.
   ─────────────────────────────────────────────────────────────────────────
   #playbook is about revenue, and it is built on /api/playbook, a list of
   bookings; #unit on /api/economics/assets, a list of vehicles. A reader who
   holds the subject but sees that list only as totals — the wall screen:
   revenue in full, bookings and vehicles as totals — was offered the page by
   the menu and then refused it by the server, whole (sweep, 2026-09-28). The
   menu now asks what the server will ask. Measured against the manifest's
   subject and grain for the route each page loads first. */
/* More of them, each measured as an empty or an all-nought page (2026-12-28):
   Profit per car crashed on its cost columns for Operations and the Analyst;
   Revenue per car and per driver called every car "Moved, no revenue" to four
   roles that are not shown revenue; Week on week and Top earners were a list of
   blanks for whoever sees bookings only as totals; Cancellations was refused. A
   page may need two classes. */
export const VIEW_LIST_NEEDS = Object.freeze({ playbook: 'BK', unit: ['VEH', 'REV'], 'unit/assets': ['VEH', 'REV'], 'unit/drivers': ['EARN', 'REV', 'BK'],
  'corporate/leakage': 'BK', 'platforms/tiers': 'VEH', 'profit-car': 'COST', 'cars-sold': 'COST', cancellations: 'COND',
  performance: ['COND', 'BK'], 'top-performers': 'BK', corridors: 'BK',
  /* Where the money is opens on the company's Net Revenue: the Cash desk counts drivers' cash, on its own pages. */
  where: 'PAY' });
/* A page of two halves, worth opening for either: with neither there is nothing on it
   (the Cash desk had Papers due in its menu and read "not shown" all the way down). */
export const VIEW_EITHER = Object.freeze({ compliance: ['DOC', 'VEH'] });
const neither = (view) => (VIEW_EITHER[view] || []).length > 0 && VIEW_EITHER[view].every((c) => rank(levelOf(c)) < rank('M'));
/* The tab comes as `param` from the address (parseHash: view/param/sub —
   `#platforms/tiers` is view platforms, param tiers), or as `sub` from a
   caller naming it; with neither, the page's own default tab. */
const listNeed = (view, sub, param, phone) => {
  if (phone) return null;
  const tab = sub || param;
  /* The first of them this reader does not hold, else the first. */
  const need = [].concat(VIEW_LIST_NEEDS[tab ? `${view}/${tab}` : view] || []);
  return need.find((c) => rank(levelOf(c)) < rank('M')) || need[0] || null;
};
/* The class that keeps a page closed to this reader: its subject, or the list
   it is built on — so the closed page names the true one. */
export function closingClass(view, sub = '', param = '', opts = {}) {
  const need = listNeed(view, sub, param, opts.phone);
  if (need && rank(levelOf(need)) < rank('M')) return need;
  if (neither(view)) return VIEW_EITHER[view][0];
  return subjectOf(view, sub, param, opts);
}
/* What a wall screen shows (api/access/middleware.js, SCREEN_LISTS). */
const SCREEN_VIEWS = new Set(['target', 'overview']);
export function canOpenView(view, sub = '', param = '', opts = {}) {
  if (!gated()) return true;
  if (VIEW_CAP[view]) return (who.access?.capsAny || []).includes(VIEW_CAP[view]);
  const s = subjectOf(view, sub, param, opts);
  if (s === null) return true;
  if (who.kind === 'device' && !who.device?.tool) return SCREEN_VIEWS.has(view);
  if ((who.preview ? [who.preview] : who.roles || []).flatMap((r) => [r, who.bases?.[r]]).some((r) => VIEW_FOR[view]?.[r] && rank(levelOf(VIEW_FOR[view][r])) >= rank('M'))) return true;
  const need = listNeed(view, sub, param, opts.phone);
  if (need && rank(levelOf(need)) < rank('M')) return false;
  if (neither(view)) return false;
  const key = viewKey(view, sub, param, opts.phone);
  const totals = (opts.phone ? PHONE_AGGREGATE : VIEW_AGGREGATE).has(key);
  return rank(levelOf(s)) >= (totals ? rank('A') : rank('M'));
}

/* THE FIRST PAGE AFTER SIGN-IN, for the roles whose work is one list.
   ─────────────────────────────────────────────────────────────────────────
   2026-12-28, tried as each role: Today is about revenue, which these four are
   not shown, so each of them landed on To do, or on the phone on whatever tab
   came next, and had to find the page the day is worked from. A technician opens
   the cars that are off the road, a dispatcher who has not started, Safety the
   trips waiting for an answer, HR what runs out. The Operations manager opens
   My shift, the top of To do (myshift.js; 2026-12-30): it was a page about
   revenue and the slowest of the twenty-nine that were timed. Somebody who also holds another
   role opens where that role does, as before. Null: as before. */
export const FIRST_PAGE = Object.freeze({ OPS: 'to-do', TEC: 'off-road', DSP: 'online-time', SAF: 'to-review', HRO: 'to-do' });
export function roleHome() {
  const mine = (who.preview ? [who.preview] : who.roles) || [];
  if (!gated() || !mine.length || !mine.every((r) => FIRST_PAGE[r])) return null;
  return mine.map((r) => FIRST_PAGE[r]).find((v) => canOpenView(v)) || null;
}
/** May this reader finish the job a button starts (menu.js JOBS)? */
export const mayJob = (j) => (!j.cap || [].concat(j.cap).some(canDo)) && (!j.cls || !gated() || rank(levelOf(j.cls)) >= rank('M'));

/* THE FIRST PAGE: the first one of the menu that is ABOUT something this
   reader may see. Your account, Approvals and the like open for everybody and
   say nothing about access, so a person with no role yet is sent to Your
   account, which says what waits and who can help (2026-12-28: they landed on
   a closed Overview). */
export const opensForRole = (view, opts = {}) => canOpenView(view, '', '', opts)
  && (!gated() || Boolean(VIEW_CAP[view]) || subjectOf(view, '', '', opts) !== null);
export const firstPage = (views) => (views.find((v) => opensForRole(v.id)) || { id: 'account' }).id;

/* THE PREVIEW BAND, the same on the desktop and the phone: whose eyes these
   are, that nothing can be changed, and the way out. It used to name the
   Owner's own role on the desktop and was missing on the phone. */
export function previewBand() {
  if (!who.preview) return null;
  const box = document.createElement('div');
  box.className = 'access-preview'; box.id = 'previewBand';
  const text = document.createElement('span');
  text.textContent = `You see what ${roleLabel(who.preview)} sees${who.previewFleet ? ` in ${fleetLabel(who.previewFleet)}` : ''}. Nothing can be changed.`;
  const end = document.createElement('button');
  end.type = 'button'; end.textContent = 'End';
  end.setAttribute('aria-label', 'End the preview');
  end.onclick = async () => {
    end.disabled = true;
    try { await post('/api/auth/preview', { role: null }); location.reload(); } catch (e) { text.textContent = e.message; end.disabled = false; }
  };
  box.append(text, ' ', end);
  return box;
}

/* ── the closed page, and asking for access ───────────────────────────── */
/* THE ASK BOX, in place wherever something is not shown. It sends the page
   and everything that page left out, so whoever decides reads one request,
   not a sentence to guess from. */
let asks = 0;
export function askForm({ view = '', classes = [], label = 'Ask for access: say briefly why you need it' } = {}) {
  const id = `ac-reason-${++asks}`;
  const form = document.createElement('form');
  form.className = 'ac-ask';
  form.innerHTML = `<label for="${id}">${esc(label)}</label>
      <textarea id="${id}" rows="3" maxlength="600" required></textarea>
      <div class="ac-row"><button type="submit">Send request</button><span class="ac-msg" role="status"></span></div>`;
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const msg = form.querySelector('.ac-msg'); const btn = form.querySelector('button');
    btn.disabled = true;
    try {
      const r = await post('/api/auth/request', { view, class: classes[0] || null, classes, reason: form.querySelector('textarea').value.trim() });
      msg.textContent = r?.already ? 'You asked for this already. It is still waiting for an answer.'
        : 'Sent. An Owner or an Access admin decides. The answer comes on your account page.';
    } catch (err) { msg.textContent = err.message; btn.disabled = false; }
  });
  return form;
}
const esc = (s) => String(s ?? '').replace(/[<>&"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c]));

export function closedBlock({ cls, view = '', title = 'This page is not open to your role', detail = null } = {}) {
  const box = document.createElement('section');
  box.className = 'access-closed';
  const c = CLASS[cls];
  /* A role that is given but waits, or starts later: said here, or the reader asks for what they already
     have (api/access/waiting.js). With nothing else to their name there is nothing to ask for either. */
  const later = who.preview ? null : who.waiting_says; const only = Boolean(later) && !who.roles?.length;
  /* Never the reader's own role: a list needs more than totals, so a technician
     read that the technician can open the page in front of them, closed. And a
     page closed because the role may not DO the thing names who may do it, and
     not who reads the class it is about (2026-12-28). */
  const mine = who.preview ? [ROLE[who.preview]?.name] : roleNames();
  const holders = cls ? holdersOf(cls, levelOf(cls) === 'A' ? 'M' : 'A').filter((n) => n !== 'Owner' && !mine.includes(n)) : [];
  box.innerHTML = `
    <p class="ac-eyebrow">${only ? 'Not open yet' : 'Not shown to your role'}</p>
    <h2>${esc(title)}</h2>
    <p class="ac-why">${only ? esc(later) : esc(detail || (cls ? withheldSentence(cls, { level: levelOf(cls) === 'A' ? 'A' : '' }) : 'Your role does not include this.'))}</p>
    ${c && !detail ? `<p class="ac-who">This page is about <b>${esc(c.plain)}</b>. ${holders.length ? `${esc(holders.join(', '))} and the Owner` : 'The Owner'} can open it.</p>` : ''}
    ${who.preview ? `<p class="ac-who">You are previewing the <b>${esc(roleLabel(who.preview))}</b> role.</p>` : ''}
    ${later && !only ? `<p class="ac-who">${esc(later)} <a href="#account">See your account</a></p>` : ''}`;
  if (who.signedIn && who.kind === 'user' && !who.preview && !only) box.append(askForm({ view, classes: cls ? [cls] : [] }));
  return box;
}

/* One line at the top of a page that opened with parts left out. */
export function withheldBanner() {
  const rows = withheldNow();
  if (!gated() || !rows.length) return null;
  const hidden = rows.filter(([, l]) => l === '').map(([c]) => CLASS[c]?.plain).filter(Boolean);
  const masked = rows.filter(([, l]) => l === 'M').map(([c]) => CLASS[c]?.plain).filter(Boolean);
  const totals = rows.filter(([, l]) => l === 'A').map(([c]) => CLASS[c]?.plain).filter(Boolean);
  if (!hidden.length && !masked.length && !totals.length) return null;
  const el = document.createElement('div');
  el.className = 'access-withheld';
  const parts = [];
  if (hidden.length) parts.push(`<b>Not shown to your role:</b> ${esc(hidden.join(', '))}`);
  if (masked.length) parts.push(`<b>Masked:</b> ${esc(masked.join(', '))} (last characters only)`);
  if (totals.length) parts.push(`<b>Totals only:</b> ${esc(totals.join(', '))}`);
  el.innerHTML = `${parts.join(' · ')}. Where a value is left out on this page, this is why.`;
  if (who.kind === 'user' && !who.preview) {
    /* The box opens here, under the notice, and carries the page and
       everything it left out (it was a link to the account page, which has no
       box to ask with). */
    const codes = rows.filter(([c, l]) => CLASS[c] && l === (hidden.length ? '' : l)).map(([c]) => c);
    const ask = document.createElement('button');
    ask.type = 'button'; ask.className = 'ac-link'; ask.textContent = 'Ask for access';
    ask.setAttribute('aria-expanded', 'false');
    const form = askForm({ view: location.hash.slice(1), classes: codes,
      label: `Ask to see ${(hidden.length ? hidden : [...masked, ...totals]).join(', ')}: say briefly why you need it` });
    form.hidden = true;
    ask.onclick = () => { form.hidden = !form.hidden; ask.setAttribute('aria-expanded', String(!form.hidden)); if (!form.hidden) form.querySelector('textarea').focus(); };
    el.append(' ', ask, form);
  }
  /* Masked values can be shown in full for ten minutes, with a reason — the
     server records who, what and why (ULM-DESIGN §6.2). */
  const maskedCodes = rows.filter(([, l]) => l === 'M').map(([c]) => c);
  if (maskedCodes.length && who.kind === 'user' && !who.preview) {
    const form = document.createElement('form');
    form.className = 'ac-reveal';
    form.innerHTML = `<label for="ac-reveal-why">Show the masked values in full for ten minutes — why?</label>
      <input id="ac-reveal-why" maxlength="200" required> <button type="submit">Show in full</button> <span class="ac-msg" role="status"></span>`;
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const why = form.querySelector('input').value.trim();
      try {
        for (const c of maskedCodes) await post('/api/auth/reveal', { class: c, reason: why, view: location.hash.slice(1) });
        location.reload();
      } catch (err) { form.querySelector('.ac-msg').textContent = err.message; }
    });
    el.append(form);
  }
  return el;
}

/* ── reading about people and access ──────────────────────────────────
   Never through data.js's api(): that keeps a copy in localStorage for
   stale-while-revalidate, and these answers are about people and must not
   outlive the session that read them. */
export async function getJson(path) {
  const r = await fetch(path, { credentials: 'same-origin', cache: 'no-store' });
  let j = null;
  try { j = await r.json(); } catch { /* not json */ }
  if (r.status === 401 && j?.error === 'signin') { toSignIn(whyOut()); throw new Error('You are signed out.'); }
  if (!r.ok) {
    const e = r.status === 403 && j?.error === 'withheld' ? new WithheldError(j, r.status) : new Error(saidBy(j, r.status));
    e.status = r.status; e.body = j;
    throw e;
  }
  return j;
}

/* ── sending a change ─────────────────────────────────────────────────── */
export async function post(path, body = {}, { method = 'POST', retry = true } = {}) {
  /* sendOnce: a dropped connection is said in words, and the same change sent
     again is never written twice (./data.js). Signing in is not a record: it
     goes as it always did, with its own words for a server out of reach, and
     no answer of it is kept for a second send. */
  const r = await (path.startsWith('/api/auth/') ? fetch : sendOnce)(path, {
    method, credentials: 'same-origin', cache: 'no-store',
    headers: { 'content-type': 'application/json', ...csrfHeaders() },
    body: JSON.stringify(body ?? {}),
  });
  let j = null;
  try { j = await r.json(); } catch { /* not json */ }
  /* On a page without the guard (the sign-in page), the question is answered here. */
  if (!raw && r.status === 403 && j?.error === 'stepup' && retry) {
    await confirmIdentity(j.detail);
    return post(path, body, { method, retry: false });
  }
  if (r.status === 401 && j?.error === 'signin') {
    /* …not from inside the confirming box: what it interrupted is still typed on the
       page, and the guard asks for the sign-in there. */
    if (!/\/stepup(\/|$)/.test(path)) toSignIn(whyOut());
    const e = new Error('You are signed out.'); e.status = 401; e.body = j; e.signedOut = true; throw e;
  }
  if (!r.ok) {
    const e = new Error(saidBy(j, r.status));
    e.status = r.status; e.body = j;
    throw e;
  }
  /* The answer to an earlier send of the same change (data.js sendOnce), and how
     old it is: only a page whose change ages (a car's doors) needs to say so. */
  if (j && r.headers.get('x-request-answered') === 'before') j.answered_before_s = Number(r.headers.get('x-request-age')) || 0;
  return j;
}

/* Re-confirming who you are before a sensitive change: the password, or the
   two-step code when it is on. A dialog because it interrupts a change in
   progress and returns to it — the change itself is on its page.
   A PASSKEY too, when passkeys are on and the person has one
   (/api/auth/methods `mine`): "Use a passkey" beside the box. An account
   single sign-on opened has no password, and without a code the box cannot
   work at all — then the passkey is the only way offered, or the dialog says
   there is none, rather than asking for a password that does not exist.
   The passkey helper is IMPORTED WHEN PRESSED, not with this file: every
   page and the phone's offline shell load access.js, and sw.js precaches
   every module the phone reaches statically (test/tokens.test.mjs). */
export function confirmIdentity(asked = '') {
  return new Promise((resolve, reject) => {
    const dlg = document.createElement('dialog');
    dlg.className = 'access-dialog';
    const code = Boolean(who.user?.totp);
    dlg.innerHTML = `
      <form method="dialog">
        <h3>Confirm it is you</h3>
        <p>${/AED/.test(asked) ? `${asked.replace(/[<>&"]/g, '')} ` : ''}Type ${code ? 'the code from your authenticator app' : 'your password again'}. This is asked again after ten minutes.</p>
        <label for="ac-stepup">${code ? 'Six-digit code' : 'Password'}</label>
        <input id="ac-stepup" ${code ? 'inputmode="numeric" autocomplete="one-time-code" maxlength="11"' : 'type="password" autocomplete="current-password"'} required>
        <p class="ac-msg" role="status"></p>
        <div class="ac-row"><button type="submit" value="ok">Confirm</button><button type="button" class="ghost ac-passkey" value="passkey" hidden>Use a passkey</button><button type="button" class="ghost" value="cancel">Cancel</button></div>
      </form>`;
    document.body.append(dlg);
    const input = dlg.querySelector('input');
    const msg = dlg.querySelector('.ac-msg');
    /* The Esc key too: closed that way, the promise never settled and the button
       that had asked stayed on "Saving…" for good. */
    const cancel = () => { dlg.close(); dlg.remove(); reject(new Error('You did not confirm it is you, so nothing was changed.')); };
    dlg.querySelector('button[value="cancel"]').addEventListener('click', cancel);
    dlg.addEventListener('cancel', (e) => { e.preventDefault(); cancel(); });
    const pk = dlg.querySelector('.ac-passkey');
    pk.addEventListener('click', async () => {
      pk.disabled = true;
      try {
        const { stepUpWithPasskey } = await import('./signin_methods.js');
        await stepUpWithPasskey(post);
        dlg.close(); dlg.remove(); resolve();
      } catch (err) { if (err.signedOut) { dlg.close(); dlg.remove(); reject(err); return; } msg.textContent = err.message; } finally { pk.disabled = false; }
    });
    getJson('/api/auth/methods').then((m) => {
      const mine = m?.mine;
      const noBox = mine && !mine.password && !mine.totp;
      if (m?.passkeys && mine?.passkeys > 0) pk.hidden = false;
      if (!noBox) return;
      for (const n of dlg.querySelectorAll('label, input, button[type="submit"]')) n.hidden = true;
      dlg.querySelector('p').textContent = pk.hidden
        /* Not "add a passkey": adding one needs this very confirmation
           (review, 2026-11-12). Two-step is the way in for such an account. */
        ? 'Your account has no password or two-step code to confirm with, and no passkey that can be used. Turn on two-step sign-in on your account page first.'
        : 'Use your passkey to go on.';
    }).catch(() => { /* the box still works for a password or a code */ });
    dlg.querySelector('form').addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        await post('/api/auth/stepup', code ? { code: input.value } : { password: input.value }, { retry: false });
        dlg.close(); dlg.remove(); resolve();
      } catch (err) { if (err.signedOut) { dlg.close(); dlg.remove(); reject(err); return; } msg.textContent = err.message; input.select(); }
    });
    dlg.showModal?.() ?? dlg.setAttribute('open', '');
    input.focus();
  });
}

/* How this browser looks: phone or desktop, light or dark, the notes, motion. The
   server empties the browser at sign-out so that nothing read stays behind; these
   say nothing about anybody and are put back, or somebody who had chosen the phone
   screens was asked to choose again each morning (2026-12-28). */
const LOOKS = ['ui', 'theme', 'fleet.zen', 'fleet.focus', 'fleet.motion'];
export async function signOut() {
  const look = LOOKS.map((k) => { try { return [k, localStorage.getItem(k)]; } catch { return [k, null]; } });
  try { await post('/api/auth/logout', {}, { retry: false }); } catch { /* signed out either way */ }
  keep(HAD, null);
  await forgetKept();
  for (const [k, v] of look) if (v != null) keep(k, v);
  location.assign('/signin?why=signedout');
}

/* A role by the name people gave it: a built-in one, or one the company made
   (its code, C_…, is never shown). */
export const roleLabel = (code) => ROLE[code]?.name || (who.grants || []).find((g) => g.role === code)?.name
  || (code === who.preview && who.previewName) || 'a role your company made';
export const roleNames = () => (who.roles || []).map(roleLabel);

/* ── the fleets, by the names the platforms give them ─────────────────────
   The operator's ruling (2026-09-26): a fleet is called what the platforms
   call it — the brand, the common part of those names — never a name typed
   into the product. The server derives it (src/fleet_names.js) and keeps it
   in fleet.name; /api/auth/me hands every page the list. The pages used to
   print "Ecosine" and "Egari" from a dozen literals.

   Before /api/auth/me has answered (or where a test serves no such route),
   the fleets' own ids stand in, capitalised — the ids are the database's,
   never invented. */
const FALLBACK_FLEET_IDS = ['ecosine', 'egari'];
const cap1 = (s) => (s ? s[0].toUpperCase() + s.slice(1) : '');
/* A fleet's name is text a platform account holder typed, and the pages
   write it into HTML in a few dozen places (sourceLabel alone reaches ~40,
   not all of them through esc()). The security review of 2026-09-28 found
   four such sinks unescaped; those now escape, and this is the second
   lock: the characters that open a tag or leave a double-quoted attribute
   are not part of any brand name, so they are dropped here, once, before
   any page sees the name. "&" stays: "Smith & Sons" is a real name, and a
   stray ampersand in innerHTML renders as itself. */
const plainName = (s) => String(s).replace(/[<>"`\u0000-\u001f\u007f]/g, '').trim();
export const fleetList = () => (who.fleets?.length
  ? who.fleets.map((f) => ({ id: f.id, name: (f.name && plainName(f.name)) || cap1(f.id) }))
  : FALLBACK_FLEET_IDS.map((id) => ({ id, name: cap1(id) })));
export const isFleetId = (id) => fleetList().some((f) => f.id === String(id || '').toLowerCase());
export const fleetLabel = (id) => fleetList().find((f) => f.id === String(id || '').toLowerCase())?.name || cap1(String(id || ''));
/* "Ecosine & Egari"; "Both fleets" while there are two, "Every fleet" after. */
export const fleetNames = (sep = ' & ') => fleetList().map((f) => f.name).join(sep);
/* A reader whose access covers one fleet read "Both fleets" over that fleet's
   rows alone, and so did an Owner previewing a role for one (2026-12-28). */
export const allFleetsLabel = () => {
  const mine = gated() ? who.access?.scope || [] : [];
  return mine.length === 1 ? `${fleetLabel(mine[0])} only` : fleetList().length === 2 ? 'Both fleets' : 'Every fleet';
};
/** A line of small facts, "0 trips · AED 0.00 · last seen today", without the
    ones that are noughts only because the role is not shown them. */
export function trueLine(text) {
  if (typeof text !== 'string' || !gated() || !seen.size) return text;
  const kept = text.split(' \u00b7 ').filter((t) => !(NOUGHT_FACT.test(t.trim()) && hiddenIn(t)));
  return kept.length ? trueWhy(kept.join(' \u00b7 ')) : NOT_SHOWN;
}
const NOUGHT_FACT = /^(no|none|nobody|never|0|AED 0(\.0+)?|0 of [\d,]+)\b[^.]{0,40}$/i;
/** A tile as this reader may read it: a nought, a dash or a reason that stands
    where the server hid the figure becomes the true reason, and the line under
    it (written about a figure that is not there) goes with it. `needs` names the
    class where the label does not. */
export function trueTile(k) {
  if (!k || !gated() || !seen.size) return k;
  const c = k.needs ? (seen.has(k.needs) && rank(seen.get(k.needs)) < rank('M') ? k.needs : null) : hiddenIn(k.label);
  if (!c && typeof k.na === 'string') return { ...k, na: trueWhy(k.na) };
  if (!c || !(k.na || isNought(k.html || k.value))) return k;
  return { ...k, value: null, html: null, na: NOT_SHOWN, notShown: true, sub: null, delta: null, spark: null, tone: null, unit: null, cohort: null };
}
/** The columns of a table this reader is not shown: named as something hidden,
    and with nothing but dashes and noughts in every row. */
export function hiddenColumns(cols, rows, textOf) {
  if (!gated() || !seen.size) return [];
  /* "Cancelled, today" is a true nought where "Cancelled, yesterday" beside it has figures (Two days compared, the Dispatcher). */
  const stem = (c) => String(c.label || '').split(',')[0]; const empty = (c) => rows.every((r) => isNought(textOf(c, r)) || (c.key in r && r[c.key] == null));
  const read = new Set(cols.slice(1).filter((c) => /,/.test(c.label || '') && !empty(c)).map(stem));
  return cols.slice(1).filter((c) => !(/,/.test(c.label || '') && read.has(stem(c)))).filter((c) => c.label && hiddenIn(c.label) && rows.every((r) => isNought(textOf(c, r)) || (c.key in r && r[c.key] == null)));
}

export { CLASS, ROLE, ROLES, LEVEL_NAME, rank };
