/* The page's side of sign-in and access.
   ─────────────────────────────────────────────────────────────────────────
   The server decides everything (api/access/*). This module only draws what
   it decided: who is signed in, which pages will open for them, the "not shown
   to your role" blocks with the true reason, and the one place a change is
   sent with its CSRF header and re-confirmed when the server asks.

   While sign-in is not yet required ('open' mode) and nobody is signed in, the
   product behaves exactly as it always has: every page opens, nothing is
   withheld. Signed in, the page follows the person's role. */
import { CLASS, ROLE, ROLES, LEVEL_NAME, rank, withheldSentence, holdersOf } from './access_model.js';
import { sendOnce } from './data.js';

export const who = {
  loaded: false, signedIn: false, kind: 'anonymous', mode: 'open',
  user: null, access: null, roles: [], owner: false, preview: null, fleets: [], restricted: null,
  waiting: [], owners: [],
};

export async function loadWho() {
  let answered = false;
  try {
    const r = await fetch('/api/auth/me', { credentials: 'same-origin', cache: 'no-store' });
    if (r.ok) { Object.assign(who, await r.json(), { loaded: true }); answered = true; } else who.loaded = true;
  } catch { who.loaded = true; }
  /* Only on an ANSWER. A 503 or no connection says nothing about who is
     here, and treating it as "anonymous" threw away a signed-in person's
     kept figures exactly when they were offline and needed them.
     …but not for ever: what was kept for a signed-in person is kept only as
     long as their session could still be alive (12 hours idle). A shared
     browser whose last reader's session simply ran out, opened while the
     server does not answer (every deploy's migrations, or no signal), used to
     paint that reader's figures (security review, 2026-09-28). */
  if (answered) partitionStorage();
  else forgetIfExpired();
  return who;
}
const KEPT_UNTIL = 'fleet.swr.until';
const IDLE_MS = 12 * 3600_000;
function forgetKept() {
  try {
    for (const k of Object.keys(localStorage)) if (k.startsWith('fleet.swr') || k === 'adminToken') localStorage.removeItem(k);
  } catch { /* storage blocked */ }
  try {
    if (typeof caches !== 'undefined') {
      caches.keys().then((ks) => ks.filter((k) => /-data(-\d+)?$/.test(k)).forEach((k) => caches.delete(k))).catch(() => {});
    }
  } catch { /* no Cache Storage */ }
}
function forgetIfExpired() {
  try {
    const until = Number(localStorage.getItem(KEPT_UNTIL) || 0);
    if (until && Date.now() > until) forgetKept();
  } catch { /* storage blocked */ }
}

/* The browser keeps recent answers (swr.js) for a fast first paint. Those are
   shaped for the person who read them, so when a different person — or the
   same person with different access — uses this browser, what is kept is
   thrown away before anything is painted from it. */
function partitionStorage() {
  const tag = who.signedIn
    ? `${who.kind}:${who.user?.id ?? who.device?.id ?? ''}:${JSON.stringify(who.access?.byFleet || {})}:${who.preview || ''}`
    : 'anonymous';
  try {
    if (localStorage.getItem('fleet.swr.who') !== tag) {
      for (const k of Object.keys(localStorage)) if (k.startsWith('fleet.swr.v')) localStorage.removeItem(k);
      /* The shared admin token the old Settings page kept here goes too: it is
         a write key, and the next person at this browser is not the one who
         typed it (security review, 2026-09-28). */
      localStorage.removeItem('adminToken');
      localStorage.setItem('fleet.swr.who', tag);
    }
    if (who.signedIn) localStorage.setItem(KEPT_UNTIL, String(Date.now() + IDLE_MS));
    else localStorage.removeItem(KEPT_UNTIL);
  } catch { /* storage blocked: nothing is kept anyway */ }
}

/* Every change this page sends carries the CSRF header, including the forms
   written before sign-in existed that call fetch() directly. Same-origin only,
   and only where the caller did not set one. */
let guarded = false;
export function installFetchGuard() {
  if (guarded || typeof window === 'undefined' || !window.fetch) return;
  guarded = true;
  const orig = window.fetch.bind(window);
  window.fetch = (input, init = {}) => {
    try {
      const method = String(init?.method || (input instanceof Request ? input.method : 'GET')).toUpperCase();
      const url = new URL(typeof input === 'string' ? input : input.url, location.href);
      /* Every same-origin API call, GETs included: a few GETs act (a probe
         spends provider quota, the Tesla link writes OAuth state), and the
         server asks those for the header too. A custom header on a same-origin
         request costs nothing and triggers no preflight. */
      const apiCall = url.origin === location.origin && url.pathname.startsWith('/api/');
      if (apiCall && csrf()) {
        const h = new Headers(init.headers || (input instanceof Request ? input.headers : undefined));
        if (!h.has('x-fm-csrf')) h.set('x-fm-csrf', csrf());
        init = { ...init, headers: h, credentials: init.credentials || 'same-origin' };
      }
    } catch { /* leave the request exactly as it was */ }
    return orig(input, init);
  };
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
export function toSignIn(reason = '') {
  /* From the sign-in page itself, keep where the reader was going. */
  const back = location.pathname === '/signin'
    ? (new URLSearchParams(location.search).get('back') || '/')
    : `${location.pathname}${location.hash}`;
  const q = new URLSearchParams({ back });
  if (reason) q.set('why', reason);
  location.assign(`/signin?${q}`);
}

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
export const resetWithheld = () => seen.clear();
export const withheldNow = () => [...seen.entries()];

/* ── levels and pages ─────────────────────────────────────────────────── */
export function levelOf(cls, { any = true } = {}) {
  if (!gated()) return 'F';
  const a = who.access || {};
  return (any ? a.levelsAny?.[cls] : a.levels?.[cls]) || '';
}
export const canDo = (cap) => !gated() || (who.access?.capsAny || []).includes(cap);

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
  'driver/territory': 'LOC', 'driver/quality': 'COND', 'driver/trips': 'BK', 'driver/unauthorized': 'ACCUSE', 'driver/pay': 'PAY',
  'vehicle/compliance': 'VEH', 'vehicle/garage': 'VEH', 'off-road': 'VEH', garage: 'VEH', 'garage/costs': 'GAR', 'garage-visit': 'VEH', accidents: 'VEH', accident: 'VEH', 'car-health': 'VEH', drivers: 'ID', feeds: 'VEH', finance: 'REV', forecast: 'BK', 'hr-roster': 'HR', 'driver-category': 'ID', 'driver-category/tiers': 'SYS', identity: 'MRG',
  'hotel-payment': 'PAY', 'import-sheet': 'CASH', insights: 'ID', live: 'LOC', 'low-performers': 'EARN', map: 'LOC', messages: 'CT', notfound: 'SYS',
  /* RUN (docs/RUN-PLAN.md): the pages added so that the company runs here alone. */
  'to-do': 'SYS', 'shift-plan': 'ID', 'cash-day': 'CASH', 'cash-box': 'CASH', 'driver-sheet': 'HR', 'add-car': 'VEH', leavers: 'ID', 'driver-notes': 'COND', 'send-text': 'CT', 'service-due': 'VEH', parts: 'VEH', complaints: 'ID', 'office-staff': 'HR',
  'online-time': 'ID', 'online-hours': 'BK', opening: 'CASH', 'record-cost': 'COST', 'record-car': 'COST', 'profit-car': 'REV', 'cars-sold': 'REV', 'hotel-invoices': 'REV', 'hotel-invoice': 'REV', 'make-invoice': 'REV', 'vehicle-costs': 'COST', 'cost-types': 'COST', handover: 'VEH', 'monthly-totals': 'COST', 'salik-statement': 'COST', missing: 'COST', suppliers: 'COST', 'bank-match': 'COST', 'month-close': 'COST', 'driver-pay': 'PAY', 'pay-run': 'PAY', 'pay-rules': 'PAY', leave: 'HR', salik: 'COST', 'salik/doubtful': 'LOC', fine: 'COST', 'profit-driver': 'COST', optimise: 'BK', overview: 'BK', payouts: 'PAY', performance: 'ID', 'driver-questions': 'PAY', contracts: 'HR', 'end-of-service': 'PAY',
  performer: 'ID', platforms: 'BK', 'platforms/funnel': 'COND', 'platforms/tiers': 'BK', playbook: 'REV',
  policy: 'CASH', property: 'REV', 'property/drivers': 'ID', 'property/guests': 'PAX', provenance: 'REV',
  providers: 'SYS', receipts: 'PAY', reconcile: 'PAY', retention: 'BK', revenue: 'REV', roster: 'ID',
  'roster/states': 'SYS', safety: 'COND', 'safety/events': 'VEH', 'safety/vehicles': 'VEH', salary: 'CASH',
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
export const VIEW_CAP = Object.freeze({ access: 'access.manage' });
export const VIEW_CAP_WHY = Object.freeze({
  access: 'Deciding who can see what is for the Owner and Access admins. Ask one of them if you need a change.',
});
/* ANOTHER DOOR FOR ONE ROLE (RUN, 2026-12-28), as `subjectFor` is for the
   address behind the page (api/access/manifest.json): { page: { role: class } }.
   A driver's joining date and basic wage are HR's to type and Finance's to pay
   by: Finance held the approval and was shown a closed page. */
export const VIEW_FOR = Object.freeze({ contracts: { FIN: 'PAY' }, 'driver-sheet': { FIN: 'PAY' } });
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
export const VIEW_LIST_NEEDS = Object.freeze({ playbook: 'BK', unit: 'VEH', 'corporate/leakage': 'BK', 'platforms/tiers': 'VEH' });
/* The tab comes as `param` from the address (parseHash: view/param/sub —
   `#platforms/tiers` is view platforms, param tiers), or as `sub` from a
   caller naming it; with neither, the page's own default tab. */
const listNeed = (view, sub, param, phone) => {
  if (phone) return null;
  const tab = sub || param;
  return VIEW_LIST_NEEDS[tab ? `${view}/${tab}` : view] || null;
};
/* The class that keeps a page closed to this reader: its subject, or the list
   it is built on — so the closed page names the true one. */
export function closingClass(view, sub = '', param = '', opts = {}) {
  const need = listNeed(view, sub, param, opts.phone);
  if (need && rank(levelOf(need)) < rank('M')) return need;
  return subjectOf(view, sub, param, opts);
}
export function canOpenView(view, sub = '', param = '', opts = {}) {
  if (!gated()) return true;
  if (VIEW_CAP[view]) return (who.access?.capsAny || []).includes(VIEW_CAP[view]);
  const s = subjectOf(view, sub, param, opts);
  if (s === null) return true;
  if ((who.preview ? [who.preview] : who.roles || []).some((r) => VIEW_FOR[view]?.[r] && rank(levelOf(VIEW_FOR[view][r])) >= rank('M'))) return true;
  const need = listNeed(view, sub, param, opts.phone);
  if (need && rank(levelOf(need)) < rank('M')) return false;
  const key = viewKey(view, sub, param, opts.phone);
  const totals = (opts.phone ? PHONE_AGGREGATE : VIEW_AGGREGATE).has(key);
  return rank(levelOf(s)) >= (totals ? rank('A') : rank('M'));
}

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
  const holders = cls ? holdersOf(cls).filter((n) => n !== 'Owner') : [];
  box.innerHTML = `
    <p class="ac-eyebrow">Not shown to your role</p>
    <h2>${esc(title)}</h2>
    <p class="ac-why">${esc(detail || (cls ? withheldSentence(cls, { level: levelOf(cls) === 'A' ? 'A' : '' }) : 'Your role does not include this.'))}</p>
    ${c ? `<p class="ac-who">This page is about <b>${esc(c.plain)}</b>. ${holders.length ? `${esc(holders.join(', '))} and the Owner` : 'The Owner'} can open it.</p>` : ''}
    ${who.preview ? `<p class="ac-who">You are previewing the <b>${esc(roleLabel(who.preview))}</b> role.</p>` : ''}
    ${who.waiting?.length && !who.preview ? '<p class="ac-who">A role was given to you and does not work yet. <a href="#account">See what it waits for</a></p>' : ''}`;
  if (who.signedIn && who.kind === 'user' && !who.preview) box.append(askForm({ view, classes: cls ? [cls] : [] }));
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
  if (r.status === 401 && j?.error === 'signin') { toSignIn('expired'); throw new Error('Signed out.'); }
  if (!r.ok) {
    const e = r.status === 403 && j?.error === 'withheld' ? new WithheldError(j, r.status) : new Error(j?.detail || `${r.status}`);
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
  if (r.status === 403 && j?.error === 'stepup' && retry) {
    await confirmIdentity();
    return post(path, body, { method, retry: false });
  }
  if (r.status === 401 && j?.error === 'signin') { toSignIn('expired'); throw new Error('Signed out.'); }
  if (!r.ok) {
    const e = new Error(j?.detail || j?.error || `${r.status}`);
    e.status = r.status; e.body = j;
    throw e;
  }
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
export function confirmIdentity() {
  return new Promise((resolve, reject) => {
    const dlg = document.createElement('dialog');
    dlg.className = 'access-dialog';
    const code = Boolean(who.user?.totp);
    dlg.innerHTML = `
      <form method="dialog">
        <h3>Confirm it is you</h3>
        <p>This change needs you to re-confirm${code ? ' with the code from your authenticator app' : ' your password'}.</p>
        <label for="ac-stepup">${code ? 'Six-digit code' : 'Password'}</label>
        <input id="ac-stepup" ${code ? 'inputmode="numeric" autocomplete="one-time-code" maxlength="11"' : 'type="password" autocomplete="current-password"'} required>
        <p class="ac-msg" role="status"></p>
        <div class="ac-row"><button type="submit" value="ok">Confirm</button><button type="button" class="ghost ac-passkey" value="passkey" hidden>Use a passkey</button><button type="button" class="ghost" value="cancel">Cancel</button></div>
      </form>`;
    document.body.append(dlg);
    const input = dlg.querySelector('input');
    const msg = dlg.querySelector('.ac-msg');
    dlg.querySelector('button[value="cancel"]').addEventListener('click', () => { dlg.close(); dlg.remove(); reject(new Error('Not confirmed.')); });
    const pk = dlg.querySelector('.ac-passkey');
    pk.addEventListener('click', async () => {
      pk.disabled = true;
      try {
        const { stepUpWithPasskey } = await import('./signin_methods.js');
        await stepUpWithPasskey(post);
        dlg.close(); dlg.remove(); resolve();
      } catch (err) { msg.textContent = err.message; } finally { pk.disabled = false; }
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
        : 'This change needs you to re-confirm with your passkey.';
    }).catch(() => { /* the box still works for a password or a code */ });
    dlg.querySelector('form').addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        await post('/api/auth/stepup', code ? { code: input.value } : { password: input.value }, { retry: false });
        dlg.close(); dlg.remove(); resolve();
      } catch (err) { msg.textContent = err.message; input.select(); }
    });
    dlg.showModal?.() ?? dlg.setAttribute('open', '');
    input.focus();
  });
}

export async function signOut() {
  try { await post('/api/auth/logout', {}, { retry: false }); } catch { /* signed out either way */ }
  forgetKept();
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
export { CLASS, ROLE, ROLES, LEVEL_NAME, rank };
