/* /signin — signing in, finishing an account, and the one-time links.
   ═════════════════════════════════════════════════════════════════════════
   collector/docs/ULM-DESIGN.md §5 and §10.1 are the design; api/access/
   routes.js is the whole server side, and decides everything. This page only
   draws what the server said, and every refusal it shows is the server's own
   `detail` sentence, placed next to the form that caused it — never a
   paraphrase that could drift from the rule that produced it.

   ONE DOCUMENT, STEPS NOT MODALS. Each thing a person can be asked to do here
   replaces the one before it in the same column:

     sign in        e-mail or UAE mobile + password  POST /api/auth/login
     code           six digits, or a recovery code   POST /api/auth/login/code
     forgot         one box: a link by e-mail, a code by text
                                                     POST /api/auth/reset/request, …/confirm
     an Owner's way back   the emergency code        POST /api/auth/rescue
     password       a first password somebody else set must be replaced
                                                     POST /api/auth/password
     two-step       a button that opens the app, a QR, the key in groups
                                                     POST /api/auth/totp/setup, …/enable
     recovery       the ten codes, shown ONCE        (from …/enable), …/recovery/kept
     invite/reset   #invite=… / #reset=…             POST /api/auth/link/check, …/accept, …/again
     first steps    your name, your mobile, the app on the phone, the address
                                                     POST /api/auth/name, …/phone, …/phone/verify
     screen         #device=…                        POST /api/auth/device

   After any sign-in the page asks /api/auth/me what is still owed — the
   session is "restricted" to the password or two-step routes until it is
   paid (api/access/middleware.js identify) — and walks the person through
   exactly that, in that order, before sending them on. A dialog would have
   been a second place for the same form, and a phone app has nowhere to
   dismiss one to.

   WHERE IT SENDS YOU. ?back= is where the reader was when the dashboard sent
   them here (access.js toSignIn). It is only ever a path on THIS origin:
   a sign-in page that forwards to any address it is given is an open
   redirect, the classic way to make a phishing link look like it starts at
   the real site. "/" then not "//" is the obvious half. The half that is not
   obvious: the URL parser treats a backslash as a slash and silently drops
   tabs and newlines, so "/\evil.example" and "/\t/evil.example" both become
   "//evil.example"; and dot segments collapse, so "/.//evil.example" parses
   to the pathname "//evil.example". safeBack() refuses those characters
   outright, asks the URL parser whether the origin survived, and then checks
   the path it is about to hand back — not only the one it was given — in
   the same two ways. It also refuses /signin (a loop) and /api/ (a JSON
   answer is not a page).

   A NEW SIGN-IN FORGETS THE LAST READER'S COPIES. The dashboard keeps what
   it read in localStorage (swr.js, 'fleet.swr.v1') and the service worker
   keeps API answers in its '…-data' cache, both so a phone in a car park can
   show the last numbers. Signing OUT clears them (access.js signOut and the
   server's Clear-Site-Data). A session that simply EXPIRED clears nothing —
   so the next person to sign in at that browser would be drawn the previous
   person's figures, from the previous person's role. localStorage is
   partitioned by access.js itself (loadWho → partitionStorage, keyed on who
   is signed in), and this page calls loadWho after every sign-in. The
   service worker's cache is keyed on the URL alone, so this page empties it
   the moment a sign-in succeeds, and waits for that before moving on.

   The house rule holds on this page too: when something cannot be known —
   /api/auth/me did not answer (or took more than twelve seconds), a QR code
   could not be drawn, this very script did not arrive (signin.html says so
   itself) — the page says so and why, and offers what still works, rather
   than drawing a guess. */
import { who, loadWho, getJson, post, signOut, ROLE } from './access.js';
/* Passkeys and single sign-on (api/public/signin_methods.js): offered only
   when /api/auth/methods says the Owner turned them on and the platform is
   ready — otherwise this page is exactly what it was. */
import { signInWithPasskey, passkeySupported, ssoRefusal } from './signin_methods.js';
/* The page contract's token and the principle line — from pagemeta.js, which
   imports nothing, so this page still loads no module of the dashboard. */
import { PRINCIPLE } from './pagemeta.js';

/* ── pure helpers (exported for test/signin_page.test.mjs) ───────────── */

export function safeBack(raw, origin = 'https://fleetmirror.invalid') {
  const s = String(raw ?? '');
  if (!s.startsWith('/') || s.startsWith('//')) return '/';
  if (/[\\\u0000-\u0020\u007f]/.test(s)) return '/';
  let base, u;
  try { base = new URL(origin); u = new URL(s, base); } catch { return '/'; }
  if (u.origin !== base.origin) return '/';
  if (/^\/(?:signin|api)(?:[/.?#]|$)/i.test(u.pathname)) return '/';
  /* The OUTPUT is checked too, because the parser can make a "//" that the
     input never had: dot segments collapse, so "/.//evil.example",
     "/x/..//evil.example" and "/%2e//evil.example" all have the pathname
     "//evil.example" — which location.replace() reads as another host.
     Found by reverting the guards above one at a time, 2026-09-28. */
  const out = `${u.pathname}${u.search}${u.hash}`;
  if (!out.startsWith('/') || out.startsWith('//') || out.includes('\\')) return '/';
  try { if (new URL(out, base).origin !== base.origin) return '/'; } catch { return '/'; }
  return out;
}

/* #invite=TOKEN, #reset=TOKEN, #device=TOKEN. Tokens are base64url. A link
   that went through a chat app sometimes arrives with a full stop or a
   bracket stuck to its end, so the token is the leading run of token
   characters; if that is not long enough to be one, the link is reported as
   incomplete rather than sent to the server to be refused. */
export function readLink(hash) {
  const m = /^#?(invite|reset|device)=(.*)$/s.exec(String(hash || ''));
  if (!m) return null;
  const token = (/^[A-Za-z0-9_-]*/.exec(m[2].trim()) || [''])[0];
  return { kind: m[1], token: token.length >= 16 && token.length <= 256 ? token : null };
}

/* The two-step key, in groups of four for typing. */
export const keyGroups = (secret) => String(secret || '').replace(/\s+/g, '').toUpperCase().match(/.{1,4}/g) || [];

/* What was typed in the code box: six digits, or a recovery code (ten hex
   characters, which the server wants as xxxxx-xxxxx). Spaces are what people
   type to keep their place; a missing dash is what a recovery code copied
   from a password manager's note often loses. */
export function normaliseCode(raw) {
  const s = String(raw || '').replace(/\s+/g, '').toLowerCase();
  if (/^\d{6}$/.test(s)) return { kind: 'totp', code: s };
  const r = /^([0-9a-f]{5})[-‐–]?([0-9a-f]{5})$/.exec(s);
  if (r) return { kind: 'recovery', code: `${r[1]}-${r[2]}` };
  return null;
}

/* The two checks the page can make before asking the server. The server
   makes them again, and the rest (not your email name, not one repeated
   character, not a known-weak password: api/access/crypto.js passwordProblem)
   only there, so its sentence is the one shown for those. */
export function newPasswordProblem(next, confirm) {
  if (String(next || '').length < 12) return 'Use at least 12 characters.';
  if (next !== confirm) return 'The two new passwords are not the same.';
  return null;
}

/* ?why= — the one line that says why the reader is looking at this page. */
export const WHY = Object.freeze({
  expired: 'Your session ended. Sign in again to carry on where you were.',
  signedout: 'You are signed out.',
  required: 'FleetMirror now asks everyone to sign in. Sign in to continue.',
  setup: 'Finish setting up your account to continue.',
});

/* How a sign-in name is read back to the person it belongs to: the mobile as
   it is dialled here, an e-mail as it is. */
export const nameShown = (n) => (/^\+9715\d{8}$/.test(String(n || '')) ? `0${n.slice(4, 6)} ${n.slice(6, 9)} ${n.slice(9)}` : String(n || ''));

/* What this page says about the device it is on: the app on the home screen, the
   phone screens (the same rule as index.html), or neither. A hint and no more:
   the server looks at the browser as well before it gives a phone its longer
   sign-in (api/access/address.js onPhone). */
export function onWhat(w = typeof window === 'undefined' ? null : window) {
  if (!w) return '';
  try {
    if (w.navigator?.standalone === true || w.matchMedia('(display-mode: standalone)').matches) return 'app';
    let ui = null;
    try { ui = w.localStorage.getItem('ui'); } catch { /* storage refused */ }
    if (ui === 'phone') return 'phone';
    if (ui !== 'desktop' && w.matchMedia('(pointer: coarse)').matches && Math.min(w.innerWidth, w.innerHeight) <= 600) return 'phone';
  } catch { /* an old browser: it is treated as a computer */ }
  return '';
}

export const RULES = 'At least 12 characters. Three or four ordinary words are long enough and easy to type on a phone. Do not use your e-mail name.';

/* ── the page ─────────────────────────────────────────────────────────── */
const esc = (s) => String(s ?? '').replace(/[<>&"']/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&#39;' }[c]));
const root = () => document.getElementById('signin');

const S = {
  back: '/', why: '', email: '', notice: null, ticket: null, meError: '',
  recoveryLeft: null, // a recovery code was used to sign in just now: this many are left
  welcome: '',   // 'invite' | 'reset' | 'first' | 'rescue' (a link) | 'code' (the emergency code): the first-steps screen is still owed
  acts: {},      // what each data-act button in the current step does
  methods: null, // /api/auth/methods: { passkeys, sso: { name } | null }
};

/* Every field this page draws. The hint is tied to its input with
   aria-describedby, so a screen reader reads the rule with the box. */
function field({ id, label, type = 'text', value = '', auto = '', extra = '', hint = '', show = false, readonly = false, cls = '' }) {
  return `
    <div class="si-field">
      <div class="si-lab"><label for="${id}">${esc(label)}</label>${show
        ? `<button type="button" class="si-show" data-show="${id}" aria-pressed="false" aria-label="Show ${esc(label.toLowerCase())}">Show</button>` : ''}</div>
      <input id="${id}" name="${id}" type="${type}"${type === 'password' ? ' autocapitalize="none" autocorrect="off" spellcheck="false"' : ''} value="${esc(value)}"${auto ? ` autocomplete="${auto}"` : ''}${readonly ? ' readonly' : ''}${cls ? ` class="${cls}"` : ''}${hint ? ` aria-describedby="${id}-hint"` : ''} ${extra}>
      ${hint ? `<p class="si-hint" id="${id}-hint">${hint}</p>` : ''}
    </div>`;
}
/* The sign-in name's box. type=text, because type=email refuses a mobile; the
   e-mail keyboard has the digits as well. */
const nameField = (id, value) => field({ id, label: 'E-mail or mobile', value, auto: 'username',
  extra: 'inputmode="email" autocapitalize="none" autocorrect="off" spellcheck="false" required' });
const errLine = '<p class="si-err" role="alert" hidden></p>';
const wait = (text) => `<p class="si-wait" role="status">${esc(text)}</p>`;

function paint(html, { title = 'Sign in', focus = 'input', acts = {} } = {}) {
  const box = root();
  box.innerHTML = html;
  S.acts = acts;
  document.title = `${title} · FleetMirror`;
  const target = focus === 'none' ? null
    : (focus === 'input' ? box.querySelector('input:not([readonly])') : box.querySelector(focus)) || box.querySelector('h1');
  if (target) target.focus();
  return box;
}

/* The notice line: something that just happened, else why the reader is
   here (?why=), else that /api/auth/me did not answer. Each is shown once. */
function notice() {
  let n = S.notice;
  S.notice = null;
  if (!n && S.why) n = { tone: '', text: WHY[S.why] };
  S.why = '';
  if (!n && S.meError) {
    n = { tone: 'bad', text: `Could not check whether this browser is already signed in (${S.meError}). You can still sign in below.` };
    S.meError = '';
  }
  return n ? `<p class="si-note ${n.tone || ''}" role="status">${esc(n.text)}</p>` : '';
}

/* What an error means to the reader. The server's detail when it gave one;
   a failed fetch is a connection that did not happen, and a bare status is
   a server that answered without saying why — each told as exactly that. */
function says(err) {
  if (!err) return 'Something went wrong. Try again.';
  if (err.status === undefined && err.body === undefined && err.name === 'TypeError') {
    return 'FleetMirror could not be reached. Check the connection and try again.';
  }
  const m = String(err.message || '');
  if (/^\d{3}$/.test(m)) return `The server answered ${m} without saying why. Try again in a minute.`;
  return m || 'Something went wrong. Try again.';
}
function showErr(form, text) {
  const p = form.querySelector('.si-err');
  if (!p) return;
  p.textContent = text;
  p.hidden = false;
}

/* One request at a time from a form: the button says what is happening and
   cannot be pressed twice, which on a slow phone is how a one-time code
   gets spent twice and the second attempt refused as a replay. */
async function submitting(form, label, fn) {
  const btn = form.querySelector('button[type="submit"]');
  const was = btn?.textContent;
  if (btn) { btn.disabled = true; btn.textContent = label; }
  form.setAttribute('aria-busy', 'true');
  const p = form.querySelector('.si-err');
  if (p) p.hidden = true;
  try { return await fn(); } finally {
    if (btn?.isConnected) { btn.disabled = false; btn.textContent = was; form.removeAttribute('aria-busy'); }
  }
}

function onClick(e) {
  const t = e.target instanceof Element ? e.target : null;
  const show = t?.closest('[data-show]');
  if (show) {
    const input = document.getElementById(show.dataset.show);
    if (!input) return;
    const on = input.type === 'password';
    input.type = on ? 'text' : 'password';
    show.textContent = on ? 'Hide' : 'Show';
    show.setAttribute('aria-pressed', String(on));
    return;
  }
  const act = t?.closest('[data-act]');
  /* A link opened into a new tab or window is left to the browser. */
  if (act?.tagName === 'A' && (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0)) return;
  if (act && S.acts[act.dataset.act]) {
    e.preventDefault();
    S.acts[act.dataset.act](act, e);
  }
}

/* ── who is this browser ──────────────────────────────────────────────
   access.js's `who` is the one copy; loadWho() fills it but never empties
   it, so a field from the last answer (a user, a restriction) would survive
   an answer that no longer carries it. Emptied first, every time. And
   loadWho() swallows a failure by design (the dashboard then behaves as it
   always did); this page has to be able to say it failed, and why, so a
   failed answer is asked for once more through getJson, which keeps the
   server's reason. */
const BLANK = Object.freeze({
  loaded: false, signedIn: false, kind: 'anonymous', mode: 'open', user: null, access: null, roles: [],
  owner: false, preview: null, fleets: [], restricted: null, device: null, session: null, canText: false, now: undefined,
});
function resetWho() { Object.assign(who, BLANK); }
async function refreshWho() {
  resetWho();
  S.meError = '';
  await loadWho();
  if (who.now) return true;
  try {
    Object.assign(who, await getJson('/api/auth/me'), { loaded: true });
    return Boolean(who.now);
  } catch (err) { S.meError = says(err); return false; }
}

/* Awaited, but never for more than a second: an empty cache is a nicety
   for the next reader, not a reason to hold the person at the door. */
async function forgetPreviousReader() {
  try {
    if (typeof caches === 'undefined') return;
    const gone = caches.keys()
      /* sw.js names it `${VERSION}-data-2`: /-data$/ matched nothing, so this
         deleted no cache at all (security review, 2026-09-28). */
      .then((ks) => Promise.all(ks.filter((k) => /-data(-\d+)?$/.test(k)).map((k) => caches.delete(k))));
    await Promise.race([gone, new Promise((r) => setTimeout(r, 1000))]);
  } catch { /* no Cache Storage here, or it refused: nothing kept to forget */ }
}

const onBeforeUnload = (e) => { e.preventDefault(); e.returnValue = ''; };
function guardLeaving(on) {
  if (on) window.addEventListener('beforeunload', onBeforeUnload);
  else window.removeEventListener('beforeunload', onBeforeUnload);
}
function leave(path) {
  guardLeaving(false);
  location.replace(path);
}

/* ── where the reader stands, and what to show them ─────────────────── */
function route({ done = false } = {}) {
  if (!who.now) return stepLogin();
  if (who.signedIn && who.kind === 'user') {
    if (who.restricted === 'password') return stepPassword();
    if (who.restricted === 'mfa') return who.user?.totp ? stepCodeAgain() : stepTotp();
    if (done && S.recoveryLeft != null) return stepUsedRecovery();
    if (done) return S.welcome || !who.user?.name ? stepFirst() : leave(S.back);
    S.why = '';
    return stepSignedIn();
  }
  if (who.signedIn && who.kind === 'device') { S.why = ''; return stepSignedIn(); }
  return stepLogin();
}

/* After a password or a code was accepted, or a step was finished: what,
   if anything, is still owed. */
async function afterSignIn(label = 'Signing you in…') {
  paint(wait(label), { title: 'Signing in', focus: 'none' });
  const ok = await refreshWho();
  if (!ok) {
    S.notice = { tone: 'bad', text: `Signed in, but FleetMirror did not say what comes next (${S.meError || 'no answer'}). Reload this page to carry on.` };
    S.meError = '';
    return stepLogin();
  }
  if (!who.signedIn) {
    S.notice = { tone: 'bad', text: 'You signed in, but this browser did not keep the sign-in. FleetMirror needs cookies for this site: allow them, then sign in again.' };
    return stepLogin();
  }
  return route({ done: true });
}

function signedInAs() {
  const email = who.user?.email;
  if (!email) return '';
  return `<div class="si-quiet"><p>Signed in as <b class="si-email">${esc(nameShown(email))}</b>.</p><p><button type="button" class="si-link" data-act="signout">Not you? Sign out</button></p></div>`;
}
const signOutAct = { signout: () => signOut() };

/* ── 1. sign in ─────────────────────────────────────────────────────────
   A passkey and the company's single sign-on come FIRST when they are on
   (ULM-DESIGN §10.1: the passkey is the primary way in), the password form
   under them. A passkey needs no email typed: the browser offers the
   passkeys it holds for this site. The single sign-on button is a plain
   link — the server sends the browser on to the provider and back. */
function altWays() {
  const m = S.methods || {};
  const pk = m.passkeys && passkeySupported();
  const sso = m.sso && m.sso.name;
  if (!pk && !sso) return '';
  const on = onWhat();
  const ask = new URLSearchParams({ ...(S.back && S.back !== '/' ? { back: S.back } : {}), ...(on ? { on } : {}) }).toString();
  const href = `/api/auth/sso/start${ask ? `?${ask}` : ''}`;
  return `
    <div class="si-actions si-alt">
      ${pk ? '<button class="si-btn" type="button" data-act="passkey">Continue with passkey</button>' : ''}
      ${sso ? `<a class="si-btn ghost" href="${esc(href)}" data-sso="1">Continue with ${esc(sso)}</a>` : ''}
      <p class="si-err" id="si-alt-err" role="alert" hidden></p>
    </div>
    <p class="si-or">Or with your password:</p>`;
}

/* The passkey ceremony, from a button on any step. The answer is the
   server's sentence; closing the browser's passkey sheet is said as that,
   not as an error (signin_methods.js passkeyFailure). */
async function passkeyIn(btn) {
  const err = root().querySelector('#si-alt-err');
  const was = btn.textContent;
  btn.disabled = true;
  btn.textContent = 'Waiting for your passkey…';
  if (err) err.hidden = true;
  try {
    const r = await signInWithPasskey(post, { on: onWhat() });
    if (r?.ok) { await forgetPreviousReader(); await afterSignIn(); return; }
    if (err) { err.textContent = 'The server did not confirm the sign-in. Try again.'; err.hidden = false; }
  } catch (e) {
    if (err) { err.textContent = says(e); err.hidden = false; }
  } finally {
    if (btn.isConnected) { btn.disabled = false; btn.textContent = was; }
  }
}

function stepLogin() {
  const open = Boolean(who.now) && who.mode === 'open' && !who.signedIn;
  const box = paint(`
    <p class="si-eyebrow">Sign in</p>
    <h1 tabindex="-1">Sign in to FleetMirror</h1>
    ${notice()}
    ${altWays()}
    <form class="si-form" id="si-login" novalidate>
      ${nameField('si-email', S.email)}
      ${field({ id: 'si-password', label: 'Password', type: 'password', auto: 'current-password', show: true, extra: 'required' })}
      ${errLine}
      <div class="si-actions"><button class="si-btn" type="submit">Sign in</button></div>
    </form>
    <div class="si-quiet">
      <p><button type="button" class="si-link" data-act="forgot">Forgot your password?</button></p>
      ${open ? `<p class="si-open">Signing in is optional for now. You can also <a href="${esc(S.back)}">continue without an account</a>.</p>` : ''}
      <p class="si-owner"><button type="button" class="si-link" data-act="rescue">I am an Owner and cannot get in</button></p>
    </div>`, { title: 'Sign in', focus: S.email ? '#si-password' : 'input', acts: { forgot: () => stepForgot(), rescue: () => stepRescue(), passkey: (b) => passkeyIn(b) } });

  const form = box.querySelector('form');
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const email = form.querySelector('#si-email').value.trim();
    const pw = form.querySelector('#si-password');
    if (!email || !pw.value) { showErr(form, 'Enter your e-mail or mobile, and your password.'); return; }
    S.email = email;
    submitting(form, 'Signing in…', async () => {
      try {
        const r = await post('/api/auth/login', { email, password: pw.value, on: onWhat() }, { retry: false });
        if (r?.mfa === 'code' && r.ticket) { S.ticket = r.ticket; stepCode(); return; }
        if (r?.ok) { await forgetPreviousReader(); await afterSignIn(); return; }
        showErr(form, 'The server did not confirm the sign-in. Try again.');
      } catch (err) {
        showErr(form, says(err));
        pw.select();
      }
    });
  });
}

/* ── 1a. a forgotten password ───────────────────────────────────────────
   One box. The server sends whatever can reach that person: a link to the
   e-mail they sign in with, a code by text to the mobile on their account. It
   answers the same whether or not the name has an account (api/access/routes.js
   /api/auth/reset/request), so this page cannot say "no such account" either.
   It is told only what the app can send at all (`ways`), and does not ask for a
   code when no text can ever leave. */
function stepForgot() {
  const box = paint(`
    <p class="si-eyebrow">Forgot password</p>
    <h1 tabindex="-1">Get back in</h1>
    <p class="si-lede">Write the e-mail address or mobile you sign in with. We send a link to that e-mail, or a code to the mobile on your account.</p>
    ${notice()}
    <form class="si-form" id="si-forgot" novalidate>
      ${nameField('si-femail', S.email)}
      ${errLine}
      <div class="si-actions"><button class="si-btn" type="submit">Send it</button></div>
    </form>
    <div class="si-quiet"><p><button type="button" class="si-link" data-act="back">Back to sign in</button></p></div>`,
  { title: 'Forgot password', acts: { back: () => stepLogin() } });
  const form = box.querySelector('form');
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const email = form.querySelector('#si-femail').value.trim();
    if (!email) { showErr(form, 'Enter the e-mail or mobile you sign in with.'); return; }
    S.email = email;
    submitting(form, 'Sending…', async () => {
      try {
        const r = await post('/api/auth/reset/request', { email }, { retry: false });
        S.notice = { tone: '', text: r?.detail || 'If this name has an account, a message is on its way.' };
        stepForgotCode(r?.ways || { text: true });
      } catch (err) { showErr(form, says(err)); }
    });
  });
}

function stepForgotCode(ways) {
  const again = `<div class="si-quiet"><p>Nothing after a few minutes? Look in the junk folder, or ask an Owner or an Access admin to send you a link.</p>
      <p><button type="button" class="si-link" data-act="again">Ask again</button></p>
      <p><button type="button" class="si-link" data-act="back">Back to sign in</button></p></div>`;
  const acts = { again: () => stepForgot(), back: () => stepLogin() };
  if (!ways.text) {
    paint(`
    <p class="si-eyebrow">Forgot password</p>
    <h1 tabindex="-1">Open the link in the e-mail</h1>
    ${notice()}
    <p class="si-lede">The link opens this page, and you choose a new password there. It works for one hour.</p>
    ${again}`, { title: 'Forgot password', focus: 'h1', acts });
    return;
  }
  const box = paint(`
    <p class="si-eyebrow">Forgot password</p>
    <h1 tabindex="-1">Look at your messages</h1>
    ${notice()}
    ${ways.email === false ? '' : '<p class="si-lede"><b>An e-mail?</b> Open the link in it. You are done here.</p>'}
    <p class="si-lede"><b>A text message?</b> Type its code here and choose a new password.</p>
    <form class="si-form" id="si-forgotcode" novalidate>
      ${field({ id: 'si-fcode', label: 'Code from the text message', auto: 'one-time-code',
    extra: 'inputmode="numeric" pattern="[0-9]*" maxlength="6" required', hint: 'Six digits. After three wrong tries it stops working.' })}
      ${field({ id: 'si-fpass', label: 'New password', type: 'password', auto: 'new-password', show: true,
    extra: 'required', hint: esc(RULES) })}
      ${errLine}
      <div class="si-actions"><button class="si-btn" type="submit">Save it and sign in</button></div>
    </form>
    ${again}`, { title: 'Forgot password', focus: 'h1', acts });
  const form = box.querySelector('form');
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const code = form.querySelector('#si-fcode').value.trim();
    const password = form.querySelector('#si-fpass').value;
    if (!/^\d{6}$/.test(code)) { showErr(form, 'Enter the six digits from the text message.'); return; }
    if (password.length < 12) { showErr(form, 'Use at least 12 characters for the new password.'); return; }
    submitting(form, 'Saving…', async () => {
      try { await letIn(await post('/api/auth/reset/confirm', { email: S.email, code, password, on: onWhat() }, { retry: false }), 'reset'); } catch (err) { showErr(form, says(err)); }
    });
  });
}

/* A link or a code set a password: in, or the two-step code first. The first
   steps are shown once whatever is still owed is done. */
async function letIn(r, welcome) {
  S.welcome = welcome;
  S.email = r?.email || S.email;
  if (r?.mfa === 'code' && r.ticket) {
    S.ticket = r.ticket;
    S.notice = { tone: 'good', text: 'Your new password is saved. Now the code from your authenticator app.' };
    return stepCode();
  }
  await forgetPreviousReader();
  return afterSignIn();
}

/* ── 1a-2. an Owner who cannot get in ───────────────────────────────────
   The emergency code an Owner printed (api/access/rescue.js). Every failure is
   one sentence from the server, so this page says beforehand what the code looks
   like and what happens, and what to do without one. */
function stepRescue() {
  const box = paint(`
    <p class="si-eyebrow">For an Owner</p>
    <h1 tabindex="-1">Get in with the emergency code</h1>
    <p class="si-lede">The code is on the page an Owner printed and put away: six words and four digits. It works once.</p>
    ${notice()}
    <form class="si-form" id="si-rescue" novalidate>
      ${nameField('si-rname', S.email)}
      ${field({ id: 'si-rcode', label: 'Emergency code', extra: 'autocomplete="off" autocapitalize="none" autocorrect="off" spellcheck="false" required',
    hint: 'Capitals, spaces and dashes do not matter.' })}
      ${field({ id: 'si-rnew', label: 'New password', type: 'password', auto: 'new-password', show: true, hint: esc(RULES) })}
      ${errLine}
      <div class="si-actions"><button class="si-btn" type="submit">Get in</button></div>
    </form>
    <div class="si-quiet">
      <p>Two-step sign-in is turned off and set up again right after. You are signed out everywhere else, and every Owner gets a message about it.</p>
      <p>No code? Another Owner can send you a link. If there is none, the person who runs the app’s hosting can send you one from there.</p>
      <p><button type="button" class="si-link" data-act="back">Back to sign in</button></p>
    </div>`, { title: 'For an Owner', acts: { back: () => stepLogin() } });
  const form = box.querySelector('form');
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const email = form.querySelector('#si-rname').value.trim();
    const code = form.querySelector('#si-rcode').value.trim();
    const password = form.querySelector('#si-rnew').value;
    if (!email || !code) { showErr(form, 'Enter your sign-in name and the emergency code.'); return; }
    if (password.length < 12) { showErr(form, 'Use at least 12 characters for the new password.'); return; }
    S.email = email;
    submitting(form, 'Checking…', async () => {
      try { await letIn(await post('/api/auth/rescue', { email, code, password, on: onWhat() }, { retry: false }), 'code'); } catch (err) { showErr(form, says(err)); }
    });
  });
}

/* ── 1b. the second step ─────────────────────────────────────────────── */
function stepCode({ recovery = false } = {}) {
  const box = paint(`
    <p class="si-eyebrow">Two-step sign-in</p>
    <h1 tabindex="-1">Enter your code</h1>
    <p class="si-lede">Signing in as <b class="si-email">${esc(nameShown(S.email))}</b>.</p>
    ${notice()}
    <form class="si-form" id="si-codeform" novalidate>
      ${field({ id: 'si-code', label: recovery ? 'Recovery code' : 'Code', auto: 'one-time-code', cls: 'code',
    extra: recovery ? 'inputmode="text" autocapitalize="none" autocorrect="off" spellcheck="false" maxlength="16"'
      : 'inputmode="numeric" maxlength="16"',
    hint: recovery ? 'One of the ten codes you kept, for example 1a2b3-c4d5e. Each works once.'
      : 'The six digits your authenticator app shows for FleetMirror. You cannot open the app? Use a recovery code.' })}
      ${errLine}
      <div class="si-actions"><button class="si-btn" type="submit">Continue</button></div>
    </form>
    <div class="si-quiet">
      <p><button type="button" class="si-link" data-act="toggle">${recovery ? 'Use the code from your app instead' : 'Use a recovery code instead'}</button></p>
      <p><button type="button" class="si-link" data-act="restart">Start again</button></p>
    </div>`, {
    title: 'Enter your code',
    acts: {
      toggle: () => stepCode({ recovery: !recovery }),
      restart: () => { S.ticket = null; stepLogin(); },
    },
  });

  const form = box.querySelector('form');
  const input = form.querySelector('#si-code');
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const n = normaliseCode(input.value);
    if (!n) { showErr(form, 'Enter the six digits from your app, or a recovery code of ten letters and digits.'); return; }
    submitting(form, 'Checking…', async () => {
      try {
        const r = await post('/api/auth/login/code', { ticket: S.ticket, code: n.code, on: onWhat() }, { retry: false });
        if (r?.ok) { S.ticket = null; S.recoveryLeft = r.recoveryLeft; await forgetPreviousReader(); await afterSignIn(); return; }
        showErr(form, 'The server did not confirm the code. Try again.');
      } catch (err) {
        /* The ticket is gone (five minutes, or five wrong codes): the
           password has to be given again, so say why on the first step. */
        if (['expired', 'slow_down'].includes(err.body?.error)) {
          S.ticket = null;
          S.notice = { tone: 'bad', text: says(err) };
          stepLogin();
          return;
        }
        showErr(form, says(err));
        input.select();
      }
    });
  });
}

/* ── 1c. the code still owed after single sign-on ──────────────────────
   The provider signed the person in but did not say it used a second
   factor, and this person has two-step on: the code, exactly as after a
   password. The ticket is an HttpOnly cookie the return trip left
   (/api/auth/sso/callback), never in the address, so this form sends only
   the code. */
function stepSsoCode({ recovery = false } = {}) {
  const box = paint(`
    <p class="si-eyebrow">Two-step sign-in</p>
    <h1 tabindex="-1">Enter your code</h1>
    <p class="si-lede">${esc(S.methods?.sso?.name || 'Your company\u2019s sign-in')} signed you in. Your account also asks for the code from your authenticator app.</p>
    ${notice()}
    <form class="si-form" id="si-ssocode" novalidate>
      ${field({ id: 'si-scode', label: recovery ? 'Recovery code' : 'Code', auto: 'one-time-code', cls: 'code',
    extra: recovery ? 'inputmode="text" autocapitalize="none" autocorrect="off" spellcheck="false" maxlength="16"' : 'inputmode="numeric" maxlength="16"',
    hint: recovery ? 'One of the ten codes you kept, for example 1a2b3-c4d5e. Each works once.'
      : 'The six digits your authenticator app shows for FleetMirror. You cannot open the app? Use a recovery code.' })}
      ${errLine}
      <div class="si-actions"><button class="si-btn" type="submit">Continue</button></div>
    </form>
    <div class="si-quiet">
      <p><button type="button" class="si-link" data-act="toggle">${recovery ? 'Use the code from your app instead' : 'Use a recovery code instead'}</button></p>
      <p><button type="button" class="si-link" data-act="restart">Start again</button></p>
    </div>`, {
    title: 'Enter your code',
    acts: { toggle: () => stepSsoCode({ recovery: !recovery }), restart: () => stepLogin() },
  });
  const form = box.querySelector('form');
  const input = form.querySelector('#si-scode');
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const n = normaliseCode(input.value);
    if (!n) { showErr(form, 'Enter the six digits from your app, or a recovery code of ten letters and digits.'); return; }
    submitting(form, 'Checking…', async () => {
      try {
        const r = await post('/api/auth/sso/code', { code: n.code }, { retry: false });
        if (r?.ok) { S.recoveryLeft = r.recoveryLeft; await forgetPreviousReader(); await afterSignIn(); return; }
        showErr(form, 'The server did not confirm the code. Try again.');
      } catch (err) {
        if (['expired', 'slow_down'].includes(err.body?.error)) { S.notice = { tone: 'bad', text: says(err) }; stepLogin(); return; }
        showErr(form, says(err));
        input.select();
      }
    });
  });
}

/* A session whose person has two-step on but which never gave a code (one
   that predates the code being turned on, where the server did not end it).
   Only a fresh sign-in can prove the second factor, so end this one. */
async function stepCodeAgain() {
  S.email = who.user?.email || S.email;
  try { await post('/api/auth/logout', {}, { retry: false }); } catch { /* ended either way */ }
  resetWho();
  await refreshWho();
  S.notice = { tone: '', text: 'Sign in again and enter the code from your authenticator app.' };
  stepLogin();
}

/* ── 2a. a password somebody else set ────────────────────────────────── */
function stepPassword() {
  const email = who.user?.email || '';
  const first = Boolean(who.user?.mustChangePassword);
  const box = paint(`
    <p class="si-eyebrow">${first ? 'First sign-in' : 'New password'}</p>
    <h1 tabindex="-1">Choose your own password</h1>
    <p class="si-lede">${first ? 'You signed in with a password somebody else set.' : 'This account needs a new password.'} Choose one only you know before you continue.</p>
    ${notice()}
    <form class="si-form" id="si-pwform" novalidate>
      ${field({ id: 'si-account', label: 'Account', value: email, auto: 'username', readonly: true })}
      ${field({ id: 'si-current', label: 'Current password', type: 'password', auto: 'current-password', show: true })}
      ${field({ id: 'si-new', label: 'New password', type: 'password', auto: 'new-password', show: true, hint: esc(RULES) })}
      ${field({ id: 'si-confirm', label: 'New password again', type: 'password', auto: 'new-password', show: true })}
      ${errLine}
      <div class="si-actions"><button class="si-btn" type="submit">Save password</button></div>
    </form>
    ${signedInAs()}`, { title: 'Choose your password', acts: signOutAct });

  const form = box.querySelector('form');
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const current = form.querySelector('#si-current').value;
    const next = form.querySelector('#si-new').value;
    const confirm = form.querySelector('#si-confirm').value;
    if (!current) { showErr(form, 'Enter your current password, the one you just signed in with.'); return; }
    const problem = newPasswordProblem(next, confirm);
    if (problem) { showErr(form, problem); return; }
    submitting(form, 'Saving…', async () => {
      try {
        await post('/api/auth/password', { current, next }, { retry: false });
        if (first) S.welcome = 'first';
        S.notice = { tone: 'good', text: 'Your new password is saved.' };
        await afterSignIn('Saving…');
      } catch (err) { showErr(form, says(err)); }
    });
  });
}

/* ── 2b. two-step set-up ──────────────────────────────────────────────
   The key reaches the phone three ways, because the reader is on one of two
   devices and does not know which way their app wants it: a QR code for a
   laptop screen, the otpauth: link for the phone itself (a phone cannot scan
   its own screen; tapping the link hands the key to the authenticator), and
   the key typed in groups of four for everything else. The QR is drawn HERE,
   from the vendored generator (vendor/qrcode.js) — never by a QR web service,
   which would be handing the second factor to a third party. */
async function drawQr(text) {
  const { default: qrcode } = await import('/vendor/qrcode.js');
  const q = qrcode(0, 'M');
  q.addData(text);
  q.make();
  /* margin = four modules: the quiet zone the standard asks for, inside the
     SVG's own white ground, so the code scans whatever the page colour is. */
  return q.createSvgTag({ cellSize: 4, margin: 16, scalable: true });
}

/* A passkey counts as two-step on its own (ULM-DESIGN §5.1; middleware.js
   identify): a person held here after a PASSWORD sign-in, whose account has a
   passkey, need not set up an app at all. The page cannot know before sign-in
   whether this account has one, so it says "if" — and the way there is to
   end this password session and sign in with the passkey. */
const passkeyInstead = () => (S.methods?.passkeys && passkeySupported()
  ? `<div class="si-quiet"><p>A passkey counts as two-step sign-in by itself. If this account has one,
      <button type="button" class="si-link" data-act="usepasskey">sign out and use your passkey instead</button>.</p></div>` : '');
async function usePasskeyInstead() {
  try { await post('/api/auth/logout', {}, { retry: false }); } catch { /* ended either way */ }
  await refreshWho();
  S.notice = { tone: '', text: 'Choose “Continue with passkey” to sign in with your passkey.' };
  stepLogin();
}

const totpHead = (move) => `
    <p class="si-eyebrow">Two-step sign-in</p>
    <h1 tabindex="-1">${move ? 'Move two-step sign-in to another phone' : 'Set up two-step sign-in'}</h1>
    <p class="si-lede">${move ? 'Your old phone keeps working for sign-in until the new one has shown its first code here.'
    : 'Your role needs a second step when you sign in: a six-digit code from an app on your phone. Google Authenticator, Microsoft Authenticator and Apple Passwords all work.'}</p>`;

/* ON ONE PHONE this step is left and come back to: the button opens the
   authenticator, and the browser may load the page again on return. The server
   gives the same key for half an hour (totp/setup), so the key just saved in the
   app stays the right one; "Start with a new key" is the way to throw it away. */
async function stepTotp({ fresh = false, move = false } = {}) {
  /* The notice (say, "your new password is saved") is taken once and drawn
     on both paints of this step, the wait and the finished one. */
  const note = notice();
  const HEAD = totpHead(move);
  paint(`${HEAD}${note}${wait('Getting your key…')}`, { title: 'Set up two-step sign-in', focus: 'h1' });
  let setup;
  try {
    setup = await post('/api/auth/totp/setup', { ...(fresh ? { fresh: true } : {}), ...(move ? { move: true } : {}) }, { retry: false });
  } catch (err) {
    if (err.body?.error === 'already') { await afterSignIn(); return; }
    paint(`${HEAD}<p class="si-note bad" role="status">${esc(says(err))}</p>
      <div class="si-actions"><button type="button" class="si-btn" data-act="retry">Try again</button></div>${signedInAs()}`,
    { title: 'Set up two-step sign-in', focus: 'h1', acts: { ...signOutAct, retry: () => stepTotp({ move }) } });
    return;
  }
  let qr = '';
  let qrWhy = '';
  try { qr = await drawQr(setup.uri); } catch (err) {
    qrWhy = `The QR code could not be drawn on this device (${String(err?.message || err).slice(0, 120)}). Type the key below into your app instead.`;
  }
  const groups = keyGroups(setup.secret);
  const coarse = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
  const qrBox = qr ? `<div class="si-qr" id="si-qr" role="img" aria-label="QR code that adds FleetMirror to an authenticator app">${qr}</div>`
    : `<p class="si-note bad" role="status">${esc(qrWhy)}</p>`;
  const keyBox = `
        <p class="si-key" id="si-secret">${groups.map((g) => `<span>${esc(g)}</span>`).join(' ')}</p>
        <div class="si-row">
          <button type="button" class="si-btn ghost" data-act="copykey">Copy key</button>
          <span class="si-status" role="status"></span>
        </div>`;
  /* On a phone the button is the way in, so it is first and filled; the picture
     is for another phone, so it is folded away. On a laptop the picture is the
     way in and the link usually opens nothing. */
  const box = paint(`${HEAD}${note}
    ${setup.same && !fresh ? '<p class="si-note" role="status">This is the same key as before. If FleetMirror is already in your app, go straight to the code.</p>' : ''}
    <ol class="si-steps">
      <li>
        <span class="si-label">Add FleetMirror to your app</span>
        ${coarse ? `<a class="si-btn" id="si-otpauth" href="${esc(setup.uri)}" rel="noreferrer">Open my authenticator app</a>
        <p class="si-or">Save FleetMirror there, then come back to this page. Nothing opened? Install an authenticator app first, or copy the key into it:</p>${keyBox}
        <details class="si-more"><summary>The app is on another phone</summary><p class="si-or">Scan this code with that phone:</p>${qrBox}</details>`
    : `<p class="si-or">Scan this code with the app on your phone:</p>${qrBox}
        <p class="si-or">Or type this key into the app (time-based, six digits):</p>${keyBox}
        <p class="si-or"><a class="si-link" id="si-otpauth" href="${esc(setup.uri)}" rel="noreferrer">Open an authenticator on this computer</a></p>`}
      </li>
      <li>
        <span class="si-label">Enter the code the app shows</span>
        <form class="si-form" id="si-totpform" novalidate>
          ${field({ id: 'si-totp', label: 'Six-digit code', auto: 'one-time-code', cls: 'code', extra: 'inputmode="numeric" maxlength="7"' })}
          ${errLine}
          <div class="si-actions"><button class="si-btn" type="submit">Turn on two-step sign-in</button></div>
        </form>
      </li>
    </ol>
    <div class="si-quiet"><p>This key stays the same for 30 minutes.</p><p><button type="button" class="si-link" data-act="fresh">Start with a new key</button></p></div>
    ${move ? '<div class="si-quiet"><p><button type="button" class="si-link" data-act="later">Not now</button></p></div>' : passkeyInstead()}
    ${signedInAs()}`, {
    title: 'Set up two-step sign-in',
    focus: 'h1',
    acts: {
      ...signOutAct,
      copykey: (btn) => copy(groups.join(''), btn.parentElement.querySelector('.si-status'), 'Key copied.'),
      usepasskey: () => usePasskeyInstead(),
      fresh: () => { S.notice = { tone: '', text: 'This is a new key. Remove the older FleetMirror from your authenticator app: its codes do not work.' }; stepTotp({ fresh: true, move }); },
      later: () => route({ done: true }),
    },
  });

  const form = box.querySelector('form');
  const input = form.querySelector('#si-totp');
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const code = input.value.replace(/\s+/g, '');
    if (!/^\d{6}$/.test(code)) { showErr(form, 'Enter the six digits the app shows now.'); return; }
    submitting(form, 'Checking…', async () => {
      try {
        const r = await post('/api/auth/totp/enable', { code }, { retry: false });
        if (Array.isArray(r?.recoveryCodes) && r.recoveryCodes.length) { stepRecovery(r.recoveryCodes); return; }
        /* On, but no codes came back: say so rather than pretend. */
        S.notice = { tone: 'bad', text: 'Two-step sign-in is on, but no recovery codes came back. Make new ones on your account page.' };
        await afterSignIn();
      } catch (err) { showErr(form, says(err)); input.select(); }
    });
  });
}

/* Copying: the Clipboard API where the page is allowed it (https, or
   localhost), else a selection and the old command; and if both are refused,
   the text stays on screen, selected, with a line saying to copy it by hand. */
async function copy(text, status, done) {
  const say = (t) => { if (status) status.textContent = t; };
  try {
    await navigator.clipboard.writeText(text);
    say(done);
    return;
  } catch { /* fall through */ }
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.setAttribute('readonly', '');
  ta.style.cssText = 'position:fixed;top:0;left:0;width:1px;height:1px;opacity:0';
  document.body.append(ta);
  ta.select();
  let ok = false;
  try { ok = document.execCommand('copy'); } catch { ok = false; }
  ta.remove();
  say(ok ? done : 'This browser would not copy. Select the text and copy it by hand.');
}

/* ── 2c. the recovery codes, once ───────────────────────────────────────
   Kept in one of three ways, then said to be kept: the server notes the day
   (recovery/kept), and the account page asks again when nobody said it. */
function stepRecovery(codes) {
  const email = nameShown(who.user?.email || S.email);
  const text = `FleetMirror recovery codes for ${email}\nUse one instead of the code from your app when you do not have your phone. Each works once.\n\n${codes.join('\n')}\n`;
  guardLeaving(true);
  paint(`
    <p class="si-eyebrow">Two-step sign-in is on</p>
    <h1 tabindex="-1">Keep your recovery codes</h1>
    <p class="si-save"><b>Keep these now.</b> They are shown once. Nobody can show them to you again, but you can make new ones on your account page.</p>
    <p class="si-lede">When you lose your phone, one of these lets you in instead of the app’s code. Print them, or save them in a password manager. Do not keep them only on the phone that has the app.</p>
    <div class="si-print">
      <p class="si-printhead">FleetMirror recovery codes for ${esc(email)}. Each works once.</p>
      <ol class="si-codes" id="si-codes" aria-label="Recovery codes">${codes.map((c, i) => `<li data-n="${i + 1}.">${esc(c)}</li>`).join('')}</ol>
    </div>
    <div class="si-row">
      <button type="button" class="si-btn ghost" data-act="printcodes">Print</button>
      <button type="button" class="si-btn ghost" data-act="savecodes">Save as a file</button>
      <button type="button" class="si-btn ghost" data-act="copycodes">Copy</button>
    </div>
    <p class="si-status" role="status"></p>
    <div class="si-actions" style="margin-top:22px"><button type="button" class="si-btn" data-act="saved">I have kept them</button></div>`, {
    title: 'Keep your recovery codes',
    focus: 'h1',
    acts: {
      copycodes: () => copy(text, root().querySelector('.si-status'), 'Copied. Paste them somewhere safe now.'),
      printcodes: () => window.print(),
      savecodes: () => {
        const a = document.createElement('a');
        a.href = URL.createObjectURL(new Blob([text], { type: 'text/plain' }));
        a.download = 'fleetmirror-recovery-codes.txt';
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
        root().querySelector('.si-status').textContent = 'Saved with your downloads. Move the file to a safe place.';
      },
      saved: async () => {
        guardLeaving(false);
        try { await post('/api/auth/recovery/kept', {}, { retry: false }); } catch { /* the account page asks again */ }
        afterSignIn('Opening FleetMirror…');
      },
    },
  });
}

/* Signed in with a recovery code: usually the phone is gone, and that is the
   moment to say how two-step moves to another one. The sign-in just now counts as
   "confirm it is you", so nothing more is asked. */
function stepUsedRecovery() {
  const left = Number(S.recoveryLeft);
  S.recoveryLeft = null;
  paint(`
    <p class="si-eyebrow">Two-step sign-in</p>
    <h1 tabindex="-1">You used a recovery code</h1>
    <p class="si-lede">${left ? `You have ${left} left. That one does not work again.` : 'That was the last one. Make new ones on your account page, or set up two-step again now.'}</p>
    <p class="si-lede">Is your old phone lost or replaced? Set up two-step sign-in on the phone you have now.</p>
    <div class="si-actions">
      <button type="button" class="si-btn" data-act="move">Set up my new phone</button>
      <button type="button" class="si-btn ghost" data-act="go">Not now, open FleetMirror</button>
    </div>`, { title: 'You used a recovery code', focus: 'h1', acts: { move: () => stepTotp({ move: true }), go: () => route({ done: true }) } });
}

/* ── the first steps ──────────────────────────────────────────────────────
   ONE short screen after a link or a code (docs/ULM-DESIGN.md section 17), once
   everything owed is done: the name when the account has none (the first Owner is
   made without one), the mobile, the app on the phone, and the address to use
   tomorrow. A link is opened from a message, and the next day the person has
   neither the address nor the app. "Open FleetMirror" is always there: nothing on
   this screen holds anybody back. */
const DAYS = (min) => Math.round(Number(min) / 1440);
function stayLine() {
  const s = who.session;
  if (!s?.idle_minutes) return '';
  if (s.phone) return `This phone stays signed in for ${DAYS(s.idle_minutes)} days after you last use it.`;
  /* The two lengths are the server's (service.js phone sessions): the short one
     for whoever can change people or passwords. */
  const short = who.owner || (who.access?.capsAny || []).some((c) => c === 'access.manage' || c === 'credentials.write');
  return `This computer signs you out after ${Math.round(s.idle_minutes / 60)} hours without use. A phone stays signed in for ${short ? 7 : 30} days after you last use it.`;
}
function appLines(on) {
  const ua = navigator.userAgent || '';
  if (on === 'app') return '<p class="si-or">You are using the app from your home screen already.</p>';
  if (/iPhone|iPod|iPad/.test(ua)) {
    return `<p class="si-or">Tap <b>Share</b> in Safari, then <b>Add to Home Screen</b>. Open FleetMirror from there and sign in once more: the iPhone keeps the app’s sign-in apart from Safari’s.</p>`;
  }
  if (/Android/.test(ua)) return '<p class="si-or">Open the browser’s menu (three dots), then <b>Add to Home screen</b> or <b>Install app</b>.</p>';
  return `<p class="si-or">On your phone, open <b class="si-email">${esc(location.host)}</b> and sign in. Then add it to the home screen from the browser’s menu.</p>`;
}
async function stepFirst() {
  /* An Owner is asked to make the emergency code only while none is kept: after
     an ordinary "forgot password" the paper in the safe still works. */
  const code = who.owner && !who.preview ? await getJson('/api/auth/emergency-code').catch(() => null) : null;
  const why = S.welcome;
  S.welcome = '';
  const u = who.user || {};
  const on = onWhat();
  const needName = !u.name;
  /* A mobile account has its mobile already; without a text service there is no
     code to confirm one with. */
  const askMobile = who.canText && !u.phone && u.signsInWith !== 'mobile' && !who.preview;
  const head = why === 'rescue' || why === 'code' ? 'You are back in' : why === 'reset' ? 'Your new password is saved' : u.name ? `Welcome, ${u.name}` : 'Welcome to FleetMirror';
  const lab = (t) => `<span class="si-label">${esc(t)}</span>`;
  const items = [];
  if (needName) {
    items.push(`<li>${lab('Your name')}
        <form class="si-form" id="si-nameform" novalidate>
          ${field({ id: 'si-name', label: 'As people in the company know you', auto: 'name', extra: 'maxlength="120" autocapitalize="words"' })}
          ${errLine}
          <div class="si-row"><button class="si-btn ghost" type="submit">Save my name</button></div>
        </form></li>`);
  }
  if (askMobile) {
    items.push(`<li>${lab('Save your mobile')}<div id="si-mobile"></div></li>`);
  }
  items.push(`<li>${lab('FleetMirror on your phone')}${appLines(on)}</li>`);
  items.push(`<li>${lab('Tomorrow')}<p class="si-or">Open <b class="si-email">${esc(location.host)}</b> and sign in with <b class="si-email">${esc(nameShown(u.email))}</b>. ${esc(stayLine())}</p></li>`);
  const box = paint(`
    <p class="si-eyebrow">You are signed in</p>
    <h1 tabindex="-1">${esc(head)}</h1>
    ${notice()}
    ${code && !code.live ? `<p class="si-save"><b>You are an Owner.</b> ${why === 'code' ? 'The emergency code is used up. Make a new one' : 'Make an emergency code'} on your account page and print it: with it you get back in when your phone or password is lost.</p>
    <p class="si-quietlink"><a class="si-link" href="/#account" data-act="account">Make the emergency code now</a></p>` : `<p class="si-lede">${items.length > 2 ? 'A few things' : 'Two things to know'} before you start.</p>`}
    <ol class="si-steps">${items.join('')}</ol>
    <div class="si-actions" style="margin-top:22px"><a class="si-btn" href="${esc(S.back)}" data-act="go">Open FleetMirror</a></div>`,
  { title: 'Welcome', focus: 'h1', acts: { go: () => leave(S.back), account: () => leave('/#account') } });

  const nf = box.querySelector('#si-nameform');
  nf?.addEventListener('submit', (e) => {
    e.preventDefault();
    const name = nf.querySelector('#si-name').value.trim();
    if (!name) { showErr(nf, 'Write your name first.'); return; }
    submitting(nf, 'Saving…', async () => {
      try {
        const r = await post('/api/auth/name', { name }, { retry: false });
        who.user.name = r.name;
        nf.replaceWith(Object.assign(document.createElement('p'), { className: 'si-or', textContent: `Saved: ${r.name}.` }));
      } catch (err) { showErr(nf, says(err)); }
    });
  });
  const mob = box.querySelector('#si-mobile');
  if (mob) askMobileIn(mob);
}
/* The number, then the code from the text message, then the line that says it is
   saved. "Later" folds it away; the account page has the same thing. */
function askMobileIn(host) {
  const later = () => { host.innerHTML = '<p class="si-or">You can save it any day on your account page.</p>'; };
  host.innerHTML = `
    <form class="si-form" id="si-mobform" novalidate>
      ${field({ id: 'si-mob', label: 'UAE mobile', type: 'tel', auto: 'tel', extra: 'inputmode="tel" placeholder="050 123 4567"', hint: 'If you forget your password, we text a code to it. We text a code now to check the number.' })}
      ${errLine}
      <div class="si-row"><button class="si-btn ghost" type="submit">Text me a code</button><button type="button" class="si-link" data-later="1">Later</button></div>
    </form>`;
  host.querySelector('[data-later]').addEventListener('click', later);
  const f = host.querySelector('form');
  f.addEventListener('submit', (e) => {
    e.preventDefault();
    const phone = f.querySelector('#si-mob').value.trim();
    if (!phone) { showErr(f, 'Enter your mobile number, or choose Later.'); return; }
    submitting(f, 'Sending…', async () => {
      let sent;
      try { sent = await post('/api/auth/phone', { phone }); } catch (err) { showErr(f, says(err)); return; }
      host.innerHTML = `
        <form class="si-form" id="si-mobcode" novalidate>
          <p class="si-or">${esc(sent?.detail || 'A code is on its way.')}</p>
          ${field({ id: 'si-mcode', label: 'Code from the text message', auto: 'one-time-code', extra: 'inputmode="numeric" maxlength="6"' })}
          ${errLine}
          <div class="si-row"><button class="si-btn ghost" type="submit">Save this mobile</button><button type="button" class="si-link" data-later="1">Later</button></div>
        </form>`;
      host.querySelector('[data-later]').addEventListener('click', later);
      const c = host.querySelector('form');
      c.querySelector('input').focus();
      c.addEventListener('submit', (ev) => {
        ev.preventDefault();
        submitting(c, 'Checking…', async () => {
          try {
            await post('/api/auth/phone/verify', { code: c.querySelector('#si-mcode').value.trim() }, { retry: false });
            host.innerHTML = '<p class="si-or">Saved. A code can go there when you forget your password.</p>';
          } catch (err) { showErr(c, says(err)); }
        });
      });
    });
  });
}

/* ── signed in already ────────────────────────────────────────────────── */
function stepSignedIn() {
  if (who.kind === 'device') {
    paint(`
      <p class="si-eyebrow">Screen</p>
      <h1 tabindex="-1">This screen is signed in</h1>
      ${notice()}
      <p class="si-who">This screen is signed in as <b>${esc(who.device?.name || 'a screen')}</b>. It shows only what that screen is allowed to see.</p>
      <div class="si-actions"><a class="si-btn" href="${esc(S.back)}" data-act="continue">Continue</a></div>
      <div class="si-quiet">
        <p>To stop this screen, the Owner or an Access admin revokes it on the Access page.</p>
        <p><button type="button" class="si-link" data-act="person">Sign in as a person on this browser</button></p>
      </div>`,
    /* A person's session outranks the screen's (middleware.js identify reads
       fm_sid before fm_dev), so a person can sign in here without removing
       the screen, and the screen comes back when they sign out. */
    { title: 'Signed in', focus: 'h1', acts: { continue: () => leave(S.back), person: () => stepLogin() } });
    return;
  }
  const u = who.user || {};
  const roles = (who.roles || []).map((r) => ROLE[r]?.name || r);
  paint(`
    <p class="si-eyebrow">Signed in</p>
    <h1 tabindex="-1">You are signed in</h1>
    ${notice()}
    <p class="si-who">Signed in as <b class="si-email">${esc(nameShown(u.email))}</b>${u.name ? ` (${esc(u.name)})` : ''}.${roles.length
    ? `<span class="si-roles">${esc(roles.join(' · '))}</span>` : ''}</p>
    <div class="si-actions">
      <a class="si-btn" href="${esc(S.back)}" data-act="continue">Continue</a>
      <button type="button" class="si-btn ghost" data-act="signout">Sign out</button>
    </div>`, { title: 'Signed in', focus: 'h1', acts: { ...signOutAct, continue: () => leave(S.back) } });
}

/* ── the one-time links ───────────────────────────────────────────────── */
function stepBadLink(text, { title = 'This link cannot be used', email = '', token = null, tone = 'bad' } = {}) {
  if (email) S.email = email;
  paint(`
    <p class="si-eyebrow">Link</p>
    <h1 tabindex="-1">${esc(title)}</h1>
    <p class="si-note ${tone}" role="status">${esc(text)}</p>
    ${token ? '<p class="si-lede">A new one goes to the e-mail or mobile of the account, and nowhere else.</p>' : ''}
    <div class="si-actions">
      ${token ? '<button type="button" class="si-btn" data-act="again">Send me a new one</button>' : ''}
      <button type="button" class="si-btn${token ? ' ghost' : ''}" data-act="tologin">Go to sign in</button>
    </div>`,
  { title: 'Link', focus: 'h1', acts: {
    tologin: () => route(),
    again: async (btn) => {
      btn.disabled = true;
      let say; let ok = true;
      try { say = (await post('/api/auth/link/again', { token }, { retry: false }))?.detail; } catch (err) { say = says(err); ok = false; }
      stepBadLink(say, { title: ok ? 'Look at your messages' : title, email, tone: ok ? '' : 'bad' });
    },
  } });
}
/* What the server says is true about a link that does not open (service.js
   linkState). A used one is not an error to somebody who only has to sign in:
   they are taken to the form with their name filled in. */
function linkProblem(err, token) {
  const b = err.body || {};
  if (b.error === 'used') {
    if (who.signedIn && who.kind === 'user' && who.user?.email === b.email) {
      S.notice = { tone: '', text: 'You have used this link already, and you are signed in.' };
      return stepSignedIn();
    }
    S.email = b.email || S.email;
    S.notice = { tone: '', text: says(err) };
    return stepLogin();
  }
  const title = { ended: b.purpose === 'invite' ? 'This invitation has ended' : 'This link has ended', replaced: 'There is a newer link',
    closed: 'This account is closed' }[b.error];
  return stepBadLink(says(err), { ...(title ? { title } : {}), email: b.email, token: b.again ? token : null });
}

function openLink(link) {
  if (!link.token) {
    return stepBadLink('This link is incomplete. Open it again from the message you were sent, making sure the whole link is used.');
  }
  return link.kind === 'device' ? stepDevice(link.token) : stepLink(link.token);
}

/* The account under the link is whatever the SERVER says the link is for —
   an invite re-sent to somebody who never finished is issued as an invite
   whatever the address said — so the page follows `purpose`, not the word
   in the fragment. */
async function stepLink(token) {
  paint(wait('Checking your link…'), { title: 'Link', focus: 'none' });
  let l;
  try { l = await post('/api/auth/link/check', { token }, { retry: false }); } catch (err) { linkProblem(err, token); return; }
  const invite = l.purpose === 'invite';
  /* This browser may already be signed in as somebody else — the person who
     sent the invite, testing it. Setting the password here ends nothing of
     theirs by itself, but the next step signs the NEW person in on this
     browser, so say so before, not after. */
  const other = who.signedIn && who.kind === 'user' && who.user?.email && who.user.email.toLowerCase() !== String(l.email).toLowerCase()
    ? who.user.email : null;
  const box = paint(`
    <p class="si-eyebrow">${invite ? 'New account' : l.rescue ? 'For an Owner' : 'New password'}</p>
    <h1 tabindex="-1">${invite ? 'Set up your FleetMirror account' : 'Choose a new password'}</h1>
    <p class="si-lede">${invite
    ? 'You have been invited to FleetMirror. Write your name as colleagues know you, and choose a password.'
    : l.rescue ? 'Two-step sign-in is turned off and set up again right after. You are signed out everywhere else, and every Owner gets a message about it.'
      : 'You are signed out everywhere else when you save it.'}</p>
    ${other ? `<p class="si-note" role="status">This browser is signed in as ${esc(nameShown(other))}. When you finish here, that person is signed out on this browser.</p>` : ''}
    <form class="si-form" id="si-linkform" novalidate>
      ${field({ id: 'si-account', label: 'You sign in with', value: l.email, auto: 'username', readonly: true })}
      ${invite ? field({ id: 'si-name', label: 'Your name', value: l.name || '', auto: 'name', extra: 'maxlength="120" autocapitalize="words"' }) : ''}
      ${field({ id: 'si-new', label: 'New password', type: 'password', auto: 'new-password', show: true, hint: esc(RULES) })}
      ${field({ id: 'si-confirm', label: 'New password again', type: 'password', auto: 'new-password', show: true })}
      ${errLine}
      <div class="si-actions"><button class="si-btn" type="submit">${invite ? 'Create my account' : 'Save it and sign in'}</button></div>
    </form>`, { title: invite ? 'Set up your account' : 'Choose a new password' });

  const form = box.querySelector('form');
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const name = invite ? form.querySelector('#si-name').value.trim() : '';
    const password = form.querySelector('#si-new').value;
    const problem = newPasswordProblem(password, form.querySelector('#si-confirm').value);
    if (problem) { showErr(form, problem); return; }
    submitting(form, 'Saving…', async () => {
      /* The server ends the session this browser held until now and opens the new
         one in the same answer; nothing is signed out from here. */
      try { await letIn(await post('/api/auth/link/accept', { token, name, password, on: onWhat() }, { retry: false }), invite ? 'invite' : l.rescue ? 'rescue' : 'reset'); } catch (err) {
        if (['used', 'ended', 'replaced', 'closed', 'bad_link'].includes(err.body?.error)) { linkProblem(err, token); return; }
        showErr(form, says(err));
      }
    });
  });
}

/* A wall screen. Its token becomes a cookie (fm_dev), but a PERSON's session
   on the same browser outranks it (middleware.js identify reads fm_sid
   first) — so "this screen is signed in" would be untrue while somebody is.
   Asked, never done silently. */
function stepDevice(token) {
  if (who.signedIn && who.kind === 'user') {
    paint(`
      <p class="si-eyebrow">Screen</p>
      <h1 tabindex="-1">Make this browser a screen?</h1>
      <p class="si-lede">This is a link for a wall screen. This browser is signed in as <b class="si-email">${esc(nameShown(who.user?.email))}</b>, and while it is, it shows what that person sees, not what the screen may show.</p>
      <div class="si-actions">
        <button type="button" class="si-btn" data-act="go">Sign out and make this browser the screen</button>
        <button type="button" class="si-btn ghost" data-act="cancel">Cancel</button>
      </div>`, {
      title: 'Screen',
      focus: 'h1',
      acts: {
        go: async () => {
          try { await post('/api/auth/logout', {}, { retry: false }); } catch { /* ended either way */ }
          await refreshWho();
          doDevice(token);
        },
        cancel: () => route(),
      },
    });
    return;
  }
  doDevice(token);
}
async function doDevice(token) {
  paint(wait('Signing this screen in…'), { title: 'Screen', focus: 'none' });
  let r;
  try { r = await post('/api/auth/device', { token }, { retry: false }); } catch (err) { stepBadLink(says(err)); return; }
  await forgetPreviousReader();
  await refreshWho();
  paint(`
    <p class="si-eyebrow">Screen</p>
    <h1 tabindex="-1">This screen is signed in</h1>
    <p class="si-who">This screen is signed in as <b>${esc(r?.name || who.device?.name || 'a screen')}</b>. It shows only what that screen is allowed to see.</p>
    <div class="si-actions"><a class="si-btn" href="/" data-act="continue">Continue</a></div>`,
  { title: 'Screen signed in', focus: 'h1', acts: { continue: () => leave('/') } });
}

/* The link out of the fragment: normally already taken by the inline script
   in signin.html before anything loaded; here for a link pasted into an
   open /signin tab (hashchange), and as the fallback if that script did not
   run. */
function takeLink() {
  let l = null;
  if (typeof window !== 'undefined' && window.FM_SIGNIN_LINK) {
    const { kind, token } = window.FM_SIGNIN_LINK;
    delete window.FM_SIGNIN_LINK;
    l = readLink(`#${kind}=${token}`);
  }
  const h = readLink(location.hash);
  if (h) {
    try { history.replaceState(history.state, '', `${location.pathname}${location.search}`); } catch { location.hash = ''; }
    l = h;
  }
  return l;
}

/* ── the page contract (HANDOFF §4.5) ─────────────────────────────────────
   This page asked nothing and printed none of the contract. It has no figure
   — no 00 band, no hero, nothing to be absent — so what the contract owes it
   is the footer every page carries: the BASIS (what this page rests on: the
   line it always printed, that every sign-in is recorded), the house
   PRINCIPLE verbatim, and the COLOPHON. Built only when the token says so;
   without it (a stylesheet that did not arrive) the old one-line footer
   stands. */
export function contractFoot(doc = document) {
  const foot = doc.querySelector('.si-foot');
  if (!foot || foot.classList.contains('pagefoot')) return false;
  const basis = (foot.textContent || '').trim() || 'Every sign-in is recorded in the audit log';
  foot.classList.add('pagefoot');
  foot.replaceChildren();
  const text = doc.createElement('div');
  text.className = 'pf-text';
  const b = doc.createElement('p');
  b.className = 'pf-p';
  b.textContent = `${basis}.`;
  const p = doc.createElement('p');
  p.className = 'pf-principle';
  p.textContent = PRINCIPLE;
  text.append(b, p);
  const col = doc.createElement('div');
  col.className = 'pf-colophon';
  for (const w of ['FleetMirror', 'Sign-in']) {
    const s = doc.createElement('span');
    s.textContent = w;
    col.append(s);
  }
  foot.append(text, col);
  return true;
}

export async function start() {
  contractFoot();
  const q = new URLSearchParams(location.search);
  S.back = safeBack(q.get('back'), location.origin);
  const why = q.get('why') || '';
  S.why = Object.prototype.hasOwnProperty.call(WHY, why) ? why : '';
  /* ?sso= is where the single sign-on return trip lands: done, code (two-step
     owed), or a refusal's CODE — looked up here, never a sentence from the
     address (signin_methods.js says why). Taken out of the address at once,
     so a reload does not replay it. */
  const sso = (q.get('sso') || '').replace(/[^a-z_]/g, '').slice(0, 40);
  if (q.has('sso')) {
    try { history.replaceState(history.state, '', `${location.pathname}${S.back !== '/' ? `?back=${encodeURIComponent(S.back)}` : ''}`); } catch { /* the address keeps it */ }
  }
  const methods = getJson('/api/auth/methods').then((m) => { S.methods = m; }).catch(() => { S.methods = null; });
  root().dataset.ready = '1';
  root().addEventListener('click', onClick);
  window.addEventListener('hashchange', () => {
    const l = takeLink();
    if (l) openLink(l);
  });
  const link = takeLink();
  /* A /api/auth/me that never answers (a database too busy to take the
     query) would leave "Checking…" on screen for as long as the browser
     waits. Twelve seconds, then the form, saying why. */
  const answered = await Promise.race([refreshWho().then(() => true), new Promise((r) => { setTimeout(() => r(false), 12_000); })]);
  if (!answered) S.meError = 'no answer after 12 seconds';
  await Promise.race([methods, new Promise((r) => { setTimeout(r, 3000); })]);
  if (link) return openLink(link);
  if (sso === 'done') { await forgetPreviousReader(); return afterSignIn(); }
  if (sso === 'code') return stepSsoCode();
  if (sso) S.notice = { tone: 'bad', text: ssoRefusal(sso) };
  return route();
}

if (typeof document !== 'undefined' && document.getElementById('signin')) start();
