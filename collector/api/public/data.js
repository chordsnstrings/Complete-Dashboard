/* Shared state, fetching and routing.
   ──────────────────────────────────────────────────────────────────────────
   The dashboard is a multipage app behind a hash router. A route is
   `#<view>[/<param>[/<sub>]]` — so `#driver/7e96cb47.../territory` is a real,
   linkable address rather than a modal that vanishes on reload. */
import { dubaiDay } from './tz.js';
import { swr } from './swr.js';
import { WithheldError, noteWithheld, noteRefused, toSignIn, whyOut, gated } from './access.js';

/* Storage access is guarded, not assumed. A browser with site data blocked
   THROWS on the getter rather than returning null, and this module is also
   imported by the Node test suite where there is no localStorage at all — in
   both cases an unguarded read at module scope takes the whole app down before
   a single view renders. */
export const store = {
  get(key, fallback = '') {
    try { return localStorage.getItem(key) ?? fallback; } catch { return fallback; }
  },
  set(key, value) { try { localStorage.setItem(key, value); } catch { /* not available */ } },
};

export const state = {
  view: 'unit', param: null, sub: null,
  /* Two independent things, and keeping them apart is the point.
       `days`   a ROLLING window — how far back.
       `period` a CALENDAR span — today, this week, this month. When set it
                REPLACES `days`, because "this month" is not a number of days
                and computing one would put the label on the wrong window the
                moment the month is not 30 days long.
       `grain`  how the window is BUCKETED. Empty means the server chooses from
                the span, which is right almost always and wrong only when a
                reader wants to see the noise a weekly bar is hiding. */
  /* THIS MONTH, not the last thirty days.
     ─────────────────────────────────────────────────────────────────────
     A rolling window moves continuously, so two pages opened four minutes
     apart genuinely answer about two different spans — and the operator
     reading 12,526 on one page and 12,560 on the next has no way to know
     that is the collector working rather than the pages disagreeing. It was
     the single biggest source of "why don't these match".

     A calendar month is stable: only its last day moves, and the business
     already thinks in months. The rolling windows stay on the control for
     anyone who wants a trailing view. */
  /* And a third: `from`/`to`, an explicit range a person picked off a
     calendar. It outranks both — somebody who named two dates meant those two
     dates — and setting it clears the period, because a page cannot be headed
     "This month" while showing the 3rd to the 19th. */
  days: 30, period: 'month', from: '', to: '', grain: 'auto', platform: '', fleet: '',
  admin: store.get('adminToken'),
};

/* The periods the control offers, mirrored from api/window.js. A value not on
   this list is dropped rather than sent — the server would ignore it and fall
   through to a rolling window, and the page would then be labelled with a
   period it is not showing. */
export const PERIODS = ['today', 'yesterday', 'week', 'month', 'quarter', 'year',
  'last_week', 'last_month'];

/* A span named outright — `2026-08`, `2026-Q3`, `2026` — beside the relative
   ones, mirrored from api/window.js and pinned by test/calendar_window.test.mjs.
   "This month" is the right frame while the month is running and the wrong one
   the moment somebody wants to talk about August; and a relative name cannot
   be sent to anybody, because `period=month` opens on whatever month the
   reader opens it in. */
const MONTH_RE = /^(\d{4})-(0[1-9]|1[0-2])$/;
const QUARTER_RE = /^(\d{4})-Q([1-4])$/;
const YEAR_RE = /^(\d{4})$/;
export const isPeriod = (v) => PERIODS.includes(v)
  || MONTH_RE.test(v || '') || QUARTER_RE.test(v || '') || YEAR_RE.test(v || '');

const MONTH_NAME = ['January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December'];
export const MONTH_SHORT = MONTH_NAME.map((m) => m.slice(0, 3));
/* How each period is written for a reader. One list rather than three: the
   desktop range control, the phone's calendar sheet and every header note
   that says which window is on screen were each carrying their own copy, and
   three copies of a label list is three chances for a page to name a window
   it is not showing. */
/* Insertion order is display order — near to far, each "this" beside its
   "last" — and it is the order the desktop control has always listed. */
export const PERIOD_LABEL = {
  today: 'Today', yesterday: 'Yesterday',
  week: 'This week', last_week: 'Last week',
  month: 'This month', last_month: 'Last month',
  quarter: 'This quarter', year: 'This year',
};
/* A named span, written the way a person says it: "August 2026", not
   "2026-08". The reader asked for months with their years on them. */
export function periodLabel(p) {
  if (PERIOD_LABEL[p]) return PERIOD_LABEL[p];
  const m = MONTH_RE.exec(p || '');
  if (m) return `${MONTH_NAME[Number(m[2]) - 1]} ${m[1]}`;
  const q = QUARTER_RE.exec(p || '');
  if (q) return `Q${q[2]} ${q[1]}`;
  if (YEAR_RE.test(p || '')) return p;
  return p || '';
}

/* A date as a person reads it. Used for the ends of an explicit range, where
   the year matters as much as the day — a report headed "3 Aug – 19 Aug" is
   ambiguous the moment there is more than a year of data behind it. */
export const dayLabel = (d) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(d || ''));
  return m ? `${Number(m[3])} ${MONTH_SHORT[Number(m[2]) - 1]} ${m[1]}` : String(d || '');
};

/* The window on screen, named. An explicit range gives its two ends, a period
   is called by its name, and a rolling window says how long it is. */
export const windowLabel = () => {
  if (state.from && state.to) {
    return state.from === state.to ? dayLabel(state.from)
      : `${dayLabel(state.from)} – ${dayLabel(state.to)}`;
  }
  return state.period ? periodLabel(state.period) : `Last ${state.days} days`;
};
/* "This month, 25 Nov – 25 Dec 2026": the window by name AND by its days, from
   the dates the server says it answered over (`window` on the answer). The
   client never works out a calendar period's dates (windowParams below), so a
   page whose answer names no dates prints the name alone. */
export const windowNote = (from, to) => {
  const a = dayLabel(String(from || '').slice(0, 10)), b = dayLabel(String(to || '').slice(0, 10));
  if (!a || !b || (state.from && state.to)) return windowLabel();
  const [ay, by] = [a.slice(-4), b.slice(-4)];
  return `${windowLabel()}, ${a === b ? b : `${ay === by ? a.slice(0, -5) : a} – ${b}`}`;
};
/* `auto` is a real value the server understands, not the absence of one:
   absent means `day`, so that every caller written before the grain existed
   keeps getting the shape it already parses. */
export const GRAINS = ['auto', 'day', 'week', 'month'];

/* Which render is the current one.
   ─────────────────────────────────────────────────────────────────────────
   A view is a sequence of awaits, and the reader can navigate through the
   middle of one. The shell empties #view and starts again; the abandoned
   render is still holding a reference to panels that are no longer on the page
   and carries on writing to them. On #unauthorized that means
   `root.insertBefore(w, g)` throwing "not a child of this node" — whose catch
   then replaces the WHOLE page with an error box, recoverable only by
   reloading. On #sources it means the abandoned render's panels appended
   beside the new ones, five panels becoming seven with two drawn twice.

   A view captures `currentGen()` before its first await and checks `alive()`
   after each one. Kept here rather than in the shell so a page module can
   import it without importing the shell back. */
let renderGen = 0;
export const newRender = () => ++renderGen;
/* ── retention: what each answer's x-fm-retention header said ─────────────
   Moved here from retention_note.js (2026-11-12) with its words unchanged:
   api() below notes every answer's header, so the capture has to be on the
   first screen, and the module that draws it (retention_note.js) no longer
   needs to be (test/lazy_pages.test.mjs). */
/* table;action;first-whole-day;bucket-minutes, comma separated. Anything
   malformed is dropped rather than printed half-understood. */
export function parseRetentionHeader(h) {
  return String(h || '').split(',').map((part) => {
    const [table, action, before, bucket] = part.trim().split(';');
    if (!table || !/^(thinned|removed)$/.test(action || '') || !/^\d{4}-\d{2}-\d{2}$/.test(before || '')) return null;
    const b = Number(bucket);
    return { table, action, before, bucket_min: Number.isFinite(b) && b > 0 ? b : null };
  }).filter(Boolean);
}

/* What this render's answers said, gathered by api(); one entry per table.
   TIED TO THE RENDER THAT ASKED (review of 2026-11-12). /api/coverage takes
   16-33 s, and a reader who leaves #coverage before it answers would have
   had its note land on whatever page they opened next: a claim about a range
   that page never read. resetRetention() starts a new generation, api()
   stamps each request with the generation it was made in, and a note from
   an older one is dropped. */
const seen = new Map();
let gen = 0;
export const retentionGen = () => gen;
export function noteRetention(header, g = gen) {
  if (g !== gen) return;
  for (const n of parseRetentionHeader(header)) {
    const had = seen.get(n.table);
    if (!had || n.before > had.before) seen.set(n.table, n);
  }
}
export const resetRetention = () => { seen.clear(); gen += 1; };
export const retentionNow = () => [...seen.values()];

export const currentGen = () => renderGen;
export const alive = (g) => g === renderGen;

/** Is somebody in the middle of a row's own form (Call, a text: ./reach.js; a
    command to a Tesla: ./tesla_quick.js)? A page that draws itself again by
    itself waits for it. A form that has done its work and only says so has no
    box or button left, and holds nothing. */
const BUSY = ':is(.rc-row, .rc-pane) :is(input, textarea, select, button), [data-hold]';
export const formOpen = () => typeof document !== 'undefined' && !!document.querySelector(BUSY);

/* Fetch, but answer from what we last knew if we have it.
   ─────────────────────────────────────────────────────────────────────────
   A page issues between five and fifteen of these and shows skeletons until
   they land. On a phone the round trips are most of the wait, and the numbers
   behind them move every half hour at most — so the reader is waiting for the
   network to re-tell them something they already have.

   With a stored answer the page paints real figures immediately and the real
   request runs behind it. When it comes back different, `data:refreshed` fires
   and the view redraws; when it comes back the same, nothing happens at all,
   which is the common case and the reason this does not flicker.

   See api/public/swr.js for what is never cached and why. */
/* A gateway timeout is not a dead end — usually it is a race we can win.
   ─────────────────────────────────────────────────────────────────────────
   The platform's gateway gives up on a slow request, but our server does not:
   it finishes the query, stores the answer in the response cache, and the next
   request for the same URL is served from memory in milliseconds. So a 502/503/
   504 on a GET is worth exactly one more try, a moment later — the retry
   usually lands on the answer the abandoned request just finished computing.

   Only for GETs without options: a POST is not safe to repeat, and this must
   never turn one collection trigger into two. */
const GATEWAY = new Set([502, 503, 504]);
/* The service worker's own "offline" answer (sw.js: a 503 stamped
   x-sw-cache: miss when the network failed and it holds no copy). The desktop
   registers the worker too since 2026-11-12 (swreg.js), and a 503 here is
   NOT a slow gateway: retrying it waits 1.2 s for the same answer, and
   failure() below would tell the reader the server "took too long" when the
   server was never reached — a false reason, which this product does not
   print. */
const swOffline = (r) => r.status === 503 && r.headers?.get?.('x-sw-cache') === 'miss';
async function fetchWithRetry(path, opts) {
  const r = await fetch(path, opts);
  if (r.ok || opts || !GATEWAY.has(r.status) || swOffline(r)) return r;
  await new Promise((res) => setTimeout(res, 1200));
  return fetch(path, opts);
}

/* What the reader is told when it fails anyway. The gateway answers with a
   full HTML error page, and printing the first 160 characters of it put
   `504 <!DOCTYPE html> <html> <head> <meta name="viewport"…` on screen where a
   sentence belonged — the reader learns nothing and cannot tell a slow query
   from a broken one. */
async function failure(r) {
  if (swOffline(r)) {
    return 'This browser is offline, or the server cannot be reached, and it has kept no copy of these '
      + 'figures to show. They load once the connection is back.';
  }
  const text = await r.text().catch(() => '');
  if (GATEWAY.has(r.status) || /^\s*<(!doctype|html)/i.test(text)) {
    return `${r.status} — the server took too long to answer. It is usually still `
      + 'computing this; try again in a moment.';
  }
  let j = null;
  try { j = JSON.parse(text); } catch { /* not JSON: the raw text below */ }
  return j && typeof j === 'object' ? saidBy(j, r.status) : `${r.status} ${text.slice(0, 160)}`;
}
/* The shared admin token, for a visitor while signing in is optional. A signed-in
   person is judged by their role, and is never asked for one (api/admin_gate.js). */
export const adminHeader = () => (!gated() && state.admin ? { 'x-admin-token': state.admin } : {});
/* WHAT THE SERVER SAID, IN ITS OWN SENTENCE. A refusal is { error, detail }: `detail`
   is for the person, `error` is a code word for the page's code. This printed both
   ("403 stepup: Confirm it is you"), and forms with a fetch of their own printed the
   word alone ("not_allowed"). The older routes put their sentence in `error`; a
   sentence has a space in it and a code word has none. `internal` comes with the
   reference the log was written under. */
const isWords = (s) => typeof s === 'string' && /\S\s+\S/.test(s);
export function saidBy(j, status, none = '') {
  if (isWords(j?.detail)) return isWords(j.error) ? `${j.error.replace(/\.$/, '')}: ${j.detail}` : j.detail;
  if (isWords(j?.error)) return j.error;
  if (typeof j?.detail === 'string' && j.detail) return j.detail;
  if (j?.ref) return `The server had a fault, and nothing is known to be changed. Quote ${j.ref} when you report it.`;
  return none || `The server refused this and gave no reason${status ? ` (${status})` : ''}.`;
}

/* IN FLIGHT. How many of the page's own requests are still out, said on
   <html> as data-busy so the Arkiv motion layer can run its hairline along
   the top of the window while they are (motion.css §6). Counted here because
   this is the one door every page request goes through, and only when that
   layer is on (index.html stamps data-motion): with it off, nothing about
   the document changes. The quiet requests — the shell's today strip — are
   the shell's, not the page's, and are not counted. */
let inFlight = 0;
const busy = (d) => {
  inFlight += d;
  if (typeof document !== 'undefined' && document.documentElement.dataset.motion === 'on') {
    document.documentElement.toggleAttribute('data-busy', inFlight > 0);
  }
};

export const api = async (path, opts) => {
  const method = (opts?.method || 'GET').toUpperCase();
  const held = method === 'GET' && !opts ? swr.get(path) : null;
  /* The render this request belongs to (retention_note.js): a retention note
     that arrives after the reader has moved to another page is dropped
     there, not printed on a page that never read that range. */
  const rgen = retentionGen();

  const counted = !opts?.quiet;
  if (counted) busy(1);
  const live = (async () => {
    const r = await fetchWithRetry(path, opts);
    /* What the server left out of this answer for this reader's role —
       gathered so the page can say so once, at the top (access.js). */
    /* `quiet`: chrome that is not the page (the desktop's today strip) keeps
       its refusals out of the page's "not shown to your role" line. */
    if (!opts?.quiet) noteWithheld(r.headers.get('x-fm-withheld'));
    /* And what the data-retention pass has thinned out of the range this
       answer read — said once at the top too (retention_note.js). */
    const retention = r.headers.get('x-fm-retention');
    if (!opts?.quiet) noteRetention(retention, rgen);
    if (!r.ok) {
      /* Signed out, or not shown to this role: both are answers with a true
         reason, not failures, and each is told as what it is. */
      if (r.status === 401 || r.status === 403) {
        let j = null;
        try { j = await r.clone().json(); } catch { /* not json */ }
        /* Only what the guard passed on (access.js installFetchGuard): a visitor
           who never signed in, on something that needs a name. */
        if (j?.error === 'signin') { toSignIn(whyOut()); }
        if (j?.error === 'restricted') { toSignIn('setup'); }
        /* 'no_access' (api/access/middleware.js gate, PKY9): an account that
           holds no role at all. Before it had its own code it was sent
           'withheld' or 'fleet_scope'; off this list it became "Could not
           load this view" and broke every unlessWithheld() panel (review,
           2026-11-12). */
        if (r.status === 403 && j && ['withheld', 'fleet_scope', 'bad_fleet', 'undeclared', 'not_allowed',
          'preview', 'no_action', 'no_access'].includes(j.error)) { noteRefused(path); throw new WithheldError(j, r.status); }
      }
      /* The number goes beside the sentence, for a page that treats "there is no such
         thing" (404) apart from a failed read. It was the first word of the sentence. */
      throw Object.assign(new Error(await failure(r)), { status: r.status });
    }
    const body = await r.json();
    /* An answer the server marked no-store (contact details, documents, cash,
       HR, passengers…) is never written to this browser's storage. */
    const storable = !/no-store/i.test(r.headers.get('cache-control') || '');
    if (method === 'GET' && !opts && storable) {
      /* The retention note is kept WITH the answer it came on: a page
         painted from this copy must say what this copy's answer said. */
      const { changed } = swr.put(path, body, retention, r.headers.get('x-fm-withheld'));
      /* Only when it moved. Redrawing a page that is already correct costs the
         reader their scroll position and their place in a table, which is
         worse than the wait being saved. */
      if (changed && held) {
        window.dispatchEvent(new CustomEvent('data:refreshed', { detail: { path } }));
      }
    }
    return body;
  })();
  /* Settled either way. A second handler, so the rejection still reaches
     whoever awaits `live`, and is not left unhandled by this one. */
  if (counted) live.then(() => busy(-1), () => busy(-1));

  if (held) {
    /* The request is still running; it must not become an unhandled rejection
       just because nobody is awaiting it. A failed refresh leaves the reader
       with the figures they already had, which is the right outcome. */
    live.catch(() => {});
    /* Painted from this browser's copy, before (often long before: /api/
       coverage takes 16-33 s) the live answer and its header arrive. The
       first draft noted only live headers, so the second visit to a thinned
       range rendered without its note and never redrew (the body had not
       changed) — a smaller number shown as complete. The copy carries the
       note its answer had. */
    if (!opts?.quiet) { noteRetention(held.ret, rgen); noteWithheld(held.wh); }
    return held.body;
  }
  return live;
};

/* The window every view shares, expressed as DUBAI dates so the server can
   widen the `to` bound to the end of that day.

   This took the UTC day from the viewer's clock. At 02:00 in Dubai the UTC day
   is still yesterday, so "last 30 days" ended a day early and dropped the shift
   in progress — on the one page an operator opens at 2am to see what is
   happening now. West of Greenwich it went the other way and asked for a day
   that has not started in Dubai. The fleet's calendar is Dubai's; the browser's
   location is not part of the question. */
/* INCLUSIVE of both ends, so "last 7 days" is seven days and not eight.
   `dubaiDay(now - days * 864e5)` counts back `days` whole days from today and
   then includes today as well — an eight-day range under a label saying seven.
   api/window.js returns exactly `n` days for the same `?days=n`, so the UI and
   a hand-typed URL disagreed about the same window: at days=7 the UI asked for
   2026-08-18 → 2026-08-25 and /api/revenue answered `window_days 8`, rendering
   "8 of 8 days"; /api/kpis?days=7 fetched directly returned 2,876 trips where
   the UI's own "Last 7 days" returned 3,325. Every rate in the product was
   over one more day than it said. */
export function windowDates() {
  const now = Date.now();
  return [dubaiDay(new Date(now - (state.days - 1) * 864e5)), dubaiDay(new Date(now))];
}

/* The window a request should carry.
   ─────────────────────────────────────────────────────────────────────────
   With a calendar period selected the client does NOT compute the dates. It
   sends `period=month` and lets api/window.js resolve it, for the same reason
   the Dubai-day helper above exists: the boundaries of "this month" depend on
   a calendar, and two implementations of a calendar drift. The server already
   has one, it is tested, and it is the one the reconciliation uses.

   Without a period this is unchanged — explicit from/to, as every call site
   has always sent. */
function windowParams() {
  /* Three kinds of window, in order of how specific the reader was being.
     Two dates off a calendar beat a named span, and a named span beats a
     rolling count — and exactly one of them is ever sent, so a route never has
     to apply a precedence rule the page cannot see. */
  if (state.from && state.to) return { from: state.from, to: state.to };
  if (state.period) return { period: state.period };
  const [from, to] = windowDates();
  return { from, to };
}
/* An absent value must be ABSENT, not the four-letter word "undefined".
   ─────────────────────────────────────────────────────────────────────────
   URLSearchParams stringifies everything it is handed, so `{ fleet: undefined }`
   went over the wire as `fleet=undefined` — and a route that reads
   `req.query.fleet || null` sees a non-empty string and filters on a fleet by
   that name. Nothing matches, and the page renders a perfectly healthy-looking
   empty state.

   #compare shipped with exactly this: `fleet: state.fleet || undefined`, three
   panels reading "No booking on either day" over a database holding 293
   bookings that day. It is the worst class of front-end bug — no error, no
   warning, a page that looks like an answer.

   Dropped here, once, rather than at each of the two hundred call sites. */
const clean = (o = {}) => Object.fromEntries(
  Object.entries(o).filter(([, v]) => v != null && v !== ''));

export function params(extra = {}) {
  const p = new URLSearchParams({ ...windowParams(), ...clean(extra) });
  if (state.grain) p.set('grain', state.grain);
  if (state.platform) p.set('platform', state.platform);
  if (state.fleet) p.set('fleet', state.fleet);
  return p.toString();
}
export const q = (path, extra) => api(`${path}?${params(extra)}`);

// Same window, but without the platform/fleet filters — detail pages answer
// "everything about this person", and silently hiding half their work because
// a platform filter is set elsewhere would be a lie.
export function unfiltered(extra = {}) {
  const p = new URLSearchParams({ ...windowParams(), ...clean(extra) });
  if (state.grain) p.set('grain', state.grain);
  return p.toString();
}
export const qAll = (path, extra) => api(`${path}?${unfiltered(extra)}`);

/* The channel chips WITHOUT the window — for pages whose subject is the whole
   record but which are still one fleet's or one channel's.
   ─────────────────────────────────────────────────────────────────────────
   #causes is the case that needed it. Its three endpoints are whole-record by
   construction: a monthly trend, change detection across that trend, and the
   events bounded to the months actually observed. So the date range does not
   apply and the page is on NO_RANGE. But /api/trend/monthly and /api/breaks
   both bind fleet and platform — the server comments say so, having been fixed
   for exactly this — and the page was calling them through bare api(), sending
   neither. The chips were on screen, the server was ready to honour them, and
   choosing "egari" changed nothing on the page whose whole job is explaining
   why the numbers moved. */
export function channels(extra = {}) {
  const p = new URLSearchParams(clean(extra));
  if (state.platform) p.set('platform', state.platform);
  if (state.fleet) p.set('fleet', state.fleet);
  return p.toString();
}
export const qChan = (path, extra) => {
  const qs = channels(extra);
  return api(qs ? `${path}?${qs}` : path);
};

/* ── routing ───────────────────────────────────────────────────────────── */
/* `#<view>[/<param>[/<sub>]][?days=&platform=&fleet=]`.
   The window and the platform/fleet filters used to live only in `state`, so
   every link anyone sent was a link to the DEFAULT window on that page. Someone
   would narrow to Bolt over 90 days, find the thing, paste the URL, and the
   person opening it saw all platforms over 30 days and no reason to think
   otherwise. A filter that changes what a page says has to be part of the
   page's address. */
const DEFAULTS = { days: 30, period: 'month', from: '', to: '', grain: 'auto', platform: '', fleet: '' };

/* Which controls a view actually offers. Declared here rather than in the
   shell, because href() has to agree with it: an address that carries a filter
   the destination page hides is a filter nobody can see, change or undo, and
   `#capacity?fleet=egari` was exactly that — a page whose numbers are supposed
   to be filtered by a control that is not on screen.

   NO_FILTER hides all three. NO_RANGE hides only the window (reconciliation is
   whole months by construction, but a fleet's money is still its own).
   NO_PLATFORM_FLEET hides the two channel controls: every detail page answers
   "everything about this person / car / property" through qAll(), so a chip
   reading "egari" above a card reading ECOSINE described nothing. `coverage`
   is here because /api/coverage and /api/coverage/calendar ignore both — it
   comes off this list the day they stop ignoring them. */
/* #compare carries its own two days in the address, so a range chip on it is
   a control that changes nothing — and one that would quietly ride along into
   every link leaving the page. The channel filter stays: comparing two days
   for one fleet, or one platform, is the second question anybody asks. */
export const NO_RANGE = ['reconcile', 'compare',
  /* #causes is thirteen months of trend, the breaks detected across them, and
     the events bounded to the months actually observed. Not one of its three
     endpoints takes a window, so the selector above it was a control that
     changed nothing — and worse, rode along into every link leaving the page.
     Its channel chips stay: a fleet's trend is its own, and the server binds
     both fleet and platform on two of the three. */
  'causes',
  /* All three performer pages are a fixed Monday-to-Sunday week, chosen by the
     page and named in its caption. A range chip above them changes nothing and
     reads as though it does — and worse, rides along into every link leaving
     the page. */
  'top-performers', 'performer',
  /* #payouts is the register of every transfer that ever reached the bank, and
     a transfer is a SPARSE event — 91 dates across twenty-one months. Under
     the shell's default window the page rendered "AED 319,015 · 6 transfers on
     2 dates" over a register holding 217 transfers and AED 3.46m, next to its
     own tile reading "The record starts 23 Dec 2024". Both figures were
     correct; together they were unreadable, and the operator's report of it
     was four words long: "it doesn't show it. why?"

     The route was never the problem — asked with no window it already answered
     all 217, measured on production the same day. It was params() below,
     putting `period=month` on a page whose subject is every payment ever made.
     So the window comes off here, which is both halves of the fix: q() can no
     longer send one, and the selector can no longer ride along into a link
     leaving the page.

     The channel chips stay and mean more here than almost anywhere: Ecosine
     and Egari bank separately, and "which of my two companies was this wire
     for" is the second question anybody asks of a transfer. */
  'payouts'];
/* #charging keeps its RANGE and loses the channel chips. Unlike a balance,
   "what has this fleet advanced for charging" is genuinely a question about a
   span of dates, so the window governs the page and the page says so. But
   /api/ledger/entries takes no platform and no fleet — an advance is recorded
   against a person, not against a channel — so those two chips would govern
   nothing above it and would ride along into every driver link leaving it. */
export const NO_PLATFORM_FLEET = ['driver', 'vehicle', 'property', 'coverage', 'charging'];
/* #map is a live position feed with its own plate-and-day picker, and #segment
   is one occupancy segment addressed by plate and instant. /api/live takes no
   parameters at all, /api/map/days takes a plate, /api/segment takes a plate
   and a timestamp — so all three controls above these two pages governed
   nothing on them. */
/* #online-time carries its OWN day picker and its own expected-start time, and
   /api/online-time takes those two and nothing else. It is Uber-only by
   construction — an Uber online event is the only thing any provider here
   reports — so a platform chip above it governs nothing either. Left off this
   list it rendered under "This month · All platforms · Both fleets", three
   controls that changed nothing on a page whose subject is ONE day, and that
   rode along into every link leaving it.

   The fleet chip is the one of the three that COULD mean something:
   driver_platform_state.fleet_id is populated, so an Ecosine-only call list is
   answerable. It is deliberately not offered yet — the page was asked for as
   "ALL drivers that we have data for", and a fleet chip that silently halves
   the call list is a worse first version than no chip. Split it when somebody
   asks for one fleet's list, and move this id to NO_RANGE at the same time. */
export const NO_FILTER = ['settings', 'live', 'sources', 'day', 'providers', 'action', 'insights',
  /* The target is the month's and today's, both fleets, every channel. The
     Month target page is the same month, so the same: its month is its own
     address (#month-target/2026-09), never the range above it. */
  'target', 'month-target',
  /* Low performers carries its own period, hotel switch and fleet in its
     address (#low-performers/FROM..TO/HOTEL.FLEET), and a watch list its own
     two spans: the shell's range, grouping and channel chips would govern
     nothing on either (./lowperf.js). */
  'low-performers', 'watchlist',
  /* RUN, 2026-12-28: the shift plan is one day or one week, chosen on the page;
     a text is written now; a complaint is open or closed, never of a window. */
  'shift-plan', 'send-text', 'complaints',
  /* And seven of the same day's pages that stood under "This month · All platforms ·
     Both fleets" and read none of the three. */
  'cash-day', 'cash-box', 'driver-sheet', 'add-car', 'leavers', 'service-due', 'parts',
  /* Who holds too much cash today, over every platform (CASHSTOP, 2026-12-29). */
  'cash-stop', 'cash-taken',
  /* #performance is one Monday-to-Sunday week or one month, chosen by its own
     chips. It stood under "Last 30 days · All platforms · Both fleets", and
     none of the three changed a figure on it (2026-12-25). */
  'performance',
  /* Sign-in and access pages: about people and settings, never a window. */
  'account', 'access', 'fleet-names', 'approvals',
  'online-time', 'online-hours',
  /* #airport carries its own day, airport and window (./airport.js), and the
     landings are the same for both fleets and every channel. */
  'airport',
  /* #same-person is the whole queue of unsettled pairs, and /api/same-person
     takes no window, no platform and no fleet: a pair is a pair whenever
     either record drove. All three controls would govern nothing, and would
     ride along into every driver link leaving the page — sending a reviewer
     who clicked a name into a driver page narrowed to a month that has
     nothing to do with why they clicked. #identity is the pairs already
     joined, from a route that takes none of the three either: until
     2026-12-25 it showed the controls and ignored them. */
  'same-person', 'identity',
  /* #driver-category is every person record and their category today: no
     window, no fleet chip, no channel. A category is a fact on a date, not a
     figure over a range. */
  'driver-category',
  /* The garage pages and Tesla health are about cars as they stand now, and
     Garage › Costs chooses its own months on the page. */
  'off-road', 'garage', 'garage-visit', 'accidents', 'accident', 'car-health', 'tesla-control',
  /* The cases of unauthorized trips are a list of what waits now; the money
     page chooses its month, and both choose their fleet, on the page. */
  'to-review', 'money-recovered', 'recovered-trip',
  /* #deposits records one handover at a time and lists who is carrying cash.
     Neither is a windowed question: a cash position is a POSITION, and a fleet
     or channel chip would narrow the worklist while the form beside it wrote
     against a person regardless — the two halves of one screen governed by
     different scopes. The controls come OFF rather than being ignored, because
     an ignored chip still rides into every link leaving the page. The payouts
     register is the precedent and the measurement: it read "6 transfers on 2
     dates" over a record of 217 under the shell's default month. */
  'deposits',
  /* #advances is the same argument as #deposits: an exposure figure is a
     POSITION against a person, and the form beside the list writes against a
     person regardless of any chip above it. */
  'advances', 'advance',
  /* #hotel-payment records one payment and shows the balance as of today. */
  'hotel-payment',
  /* #salary is a month, chosen on the page itself. */
  'salary',
  /* #opening states a POSITION as of a date on the page itself. */
  'opening',
  /* The cost forms and What is missing choose their own month on the page. */
  'monthly-totals', 'salik-statement', 'record-cost', 'missing',
  /* Company money: a balance of today, and a month chosen on the page. */
  'suppliers', 'bank-match', 'month-close', 'cost-types',
  /* Hotel invoices: a balance of today, and each invoice has its own month. */
  'hotel-invoices', 'hotel-invoice', 'make-invoice',
  /* The car file is each car as it stands today, and the rules by their date. */
  'record-car',
  /* The pay pages, Salik, fines and leave: a month, chosen on the page. */
  'driver-pay', 'pay-run', 'pay-rules', 'leave', 'contracts', 'end-of-service', 'salik', 'fine', 'profit-driver', 'driver-questions',
  /* Every note about a driver, and the people of the office as they are today:
     neither address reads a date, a platform or a fleet. */
  'driver-notes', 'office-staff',
  /* #import-sheet is a file and a review queue; no window governs either. */
  'import-sheet',
  /* #policy is a stored, effective-dated figure and the history of it. A
     window above it would govern nothing — a line is in force from its own
     date, not over the toolbar's — and worse, would ride along into every link
     leaving the page. */
  'policy',
  /* #trip is ONE booking addressed by the provider's own id. /api/trip takes a
     platform and an id and nothing else — a range, a channel or a fleet
     control above it would govern nothing, and would ride along into every
     link leaving the page. */
  /* #analyst (2026-12-25): each nightly check covers the whole fleet, every
     channel, over its own last 30 days. The chips narrowed nothing (a chosen
     fleet emptied the page: no check is made for one fleet) and the range
     chose which nights' checks to list, not what they measured. */
  'analyst',
  'compliance', 'forecast', 'retention', 'capacity', 'segment', 'trip',
  /* #feeds is every car Uber lists as active NOW, judged on readings in the
     last day. /api/vehicles/feeds takes no window, no platform (it is Uber's
     list by construction) and no fleet — the table carries the fleet as a
     column — so all three controls would govern nothing and ride along into
     every vehicle and driver link leaving the page. */
  'feeds',
  /* #hr-roster is HR's latest export, whole: /api/hr-roster takes no window,
     no platform and no fleet, and the table carries its own fleet choice. The
     bar above it changed nothing and named "Both fleets" a second time. */
  'hr-roster',
  /* #messages has its own days (Last 7 days, Last 30 days, Everything, from
     and to): /api/sms/log reads none of the bar's window, platform or fleet. */
  'messages',
  /* #to-do is what waits now, in every fleet the reader may see. */
  'to-do'];

export const hidesRange = (v) => NO_FILTER.includes(v) || NO_RANGE.includes(v);
export const hidesChannel = (v) => NO_FILTER.includes(v) || NO_PLATFORM_FLEET.includes(v);
/* THE LIST OF HANDOVERS TAKES THE DATES; the form (#handover/new) and one
   handover (#handover/12) live at the same address and take nothing. The bar
   stood over the form all the same, saying "This month, all channels, both
   fleets", and choosing other dates there drew the page again and emptied a
   form filled in beside the car (review, 2026-12-26). Asked where a page is
   drawn and not in hidesRange(): a link back to the list keeps its dates. */
export const oneRecord = (v) => v === 'handover' && v === state.view && Boolean(state.param);

/* `extra` is merged into the SAME query string rather than concatenated after
   it. Appending "?day=…" to an href that already carried "?days=365" produced
   `#vehicle/L27045/movement?days=365?day=2026-08-25` — URLSearchParams reads
   one key `days` whose value is "365?day=2026-08-25", so the window silently
   reset to 30 and the day was never seen at all. */
export function filterQuery(view = state.view, extra = null, over = null) {
  const s = { days: state.days, period: state.period, from: state.from, to: state.to,
    grain: state.grain, platform: state.platform, fleet: state.fleet, ...(over || {}) };
  const p = new URLSearchParams();
  /* A period and a rolling window are alternatives, never both: sending both
     would leave which one won up to the server's precedence rules, and a link
     is supposed to say exactly what the reader was looking at. */
  if (!hidesRange(view)) {
    if (s.from && s.to) { p.set('from', s.from); p.set('to', s.to); }
    else if (s.period) p.set('period', s.period);
    else if (s.days !== DEFAULTS.days) p.set('days', String(s.days));
    if (s.grain && s.grain !== DEFAULTS.grain) p.set('grain', s.grain);
  }
  if (!hidesChannel(view)) {
    if (s.platform) p.set('platform', s.platform);
    if (s.fleet) p.set('fleet', s.fleet);
  }
  for (const [k, v] of Object.entries(extra || {})) {
    if (v != null && v !== '') p.set(k, String(v));
  }
  const qs = p.toString();
  return qs ? '?' + qs : '';
}

export const href = (view, param, sub, extra) =>
  '#' + [view, param, sub].filter(Boolean).map(encodeURIComponent).join('/') + filterQuery(view, extra);

/* An address that carries a DIFFERENT filter from the one currently set.
   A donut slice knows which platform it is; the click threw that away and
   opened the unfiltered page, so every slice of the ring led to the same
   place. This builds the link the slice deserves without a handler, so it can
   be middle-clicked, opened in a tab and hovered for its destination. */
export const hrefFilter = (view, patch = {}, param = null, sub = null) =>
  '#' + [view, param, sub].filter(Boolean).map(encodeURIComponent).join('/')
  + filterQuery(view, null, patch);

/* A calendar day — shape AND validity, the same round trip through Date that
   api/window.js does on the way in. Shape alone accepts `2026-13-99`, which is
   month thirteen and day ninety-nine: the server rejects it and falls back to
   its open window, so the page would quietly show every trip ever collected
   under a title naming two days in August. Shared by the range ends and by
   `day=`, which used to spell the shape check twice between them. */
const isDay = (v) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(v || ''));
  if (!m) return false;
  const [y, mo, d] = m.slice(1).map(Number);
  if (mo < 1 || mo > 12 || d < 1) return false;
  /* Day zero of the NEXT month is the last day of this one, which gets
     February right in a leap year without a table of lengths. Checked by
     arithmetic rather than by round-tripping through toISOString, so no clock
     and no timezone are involved in deciding whether a date is a date. */
  return d <= new Date(Date.UTC(y, mo, 0)).getUTCDate();
};

export function parseHash(h = location.hash.slice(1)) {
  const qi = h.indexOf('?');
  const path = qi >= 0 ? h.slice(0, qi) : h;
  const search = new URLSearchParams(qi >= 0 ? h.slice(qi + 1) : '');
  let [view, param, sub] = path.split('/').map((s) => (s ? decodeURIComponent(s) : null));
  /* #map and #map/replay/<plate>?day= were their own page until 2026-12-25,
     and the replay was the link people sent each other. They open the same
     thing on Fleet right now (rightnow.js), on the desktop and the phone. */
  if (view === 'map') [view, param, sub] = ['live', param === 'replay' ? 'day' : 'map', param === 'replay' ? sub : null];
  return {
    view: view || null, param: param || null, sub: sub || null,
    // Only values the app actually offers. A hand-edited `days=9999` would
    // otherwise widen every query on the page silently.
    days: [7, 30, 90, 180, 365].includes(+search.get('days')) ? +search.get('days') : null,
    /* Same rule as `days`: only values the app offers. A hand-edited period or
       grain the server does not know would be ignored there and leave the
       control showing something the page is not doing. */
    /* Four states, not two: an explicit range (`from`+`to`), a period named
       in the address — relative (`month`) or outright (`2026-08`) — a rolling
       window (`days=` with neither), and none of them, which means the
       default. Each of the three that ARE named clears the other two, so a
       link says exactly one thing about which days it shows. */
    from: isDay(search.get('from')) ? search.get('from') : null,
    to: isDay(search.get('to')) ? search.get('to') : null,
    period: isPeriod(search.get('period') || '') ? search.get('period')
      : ((search.get('days') || search.get('from')) ? '' : null),
    grain: GRAINS.includes(search.get('grain') || '') ? search.get('grain') : null,
    platform: search.get('platform') || null,
    fleet: search.get('fleet') || null,
    /* A single day, validated the same way: every trip row deep-links to the
       vehicle's replay OF THAT DAY, and the movement page reads this to
       preselect it. A malformed value is null, and the page falls back to the
       newest replayable day exactly as if no day had been asked for. */
    day: isDay(search.get('day')) ? search.get('day') : null,
    /* Where #compare cuts both days. 'full' is the reader deliberately asking
       for a partial today against a whole yesterday; anything else means the
       like-for-like default, which is the current Dubai minute. */
    cut: search.get('cut') === 'full' ? 'full' : null,
  };
}
/* The address is the authority — on every shell, not just the desktop one.
   ─────────────────────────────────────────────────────────────────────────
   The desktop router has always read the window and the channel filters out
   of the hash and written them into state. The phone router read `view`,
   `param` and `sub` and stopped, so every window and filter in a URL was
   silently dropped on a phone: `#trips?days=7` opened the DEFAULT month.

   Measured on the same address, same build, one browser:
     desktop  /api/trips/list?from=2026-08-26&to=2026-09-01&limit=100
     phone    /api/trips/list?period=month&limit=40

   So a seven-day link shared with somebody who opened it on their phone
   showed them the month, with nothing on screen saying so — the two shells
   disagreeing about what the same URL means, which is the failure this
   codebase spends its life removing.

   One function, called by both, so they cannot drift again. */
export function applyWindow(r = parseHash()) {
  /* A link with no filter in it means the DEFAULTS, not "whatever the last
     page happened to be showing" — otherwise a plain link silently carries a
     365-day window into a page whose caption claims 30. */
  state.days = r.days ?? DEFAULTS.days;
  state.period = r.period ?? DEFAULTS.period;
  /* Both ends or neither: half a range is not a window, and leaving one set
     would silently pair a picked date with today. */
  state.from = (r.from && r.to) ? r.from : '';
  state.to = (r.from && r.to) ? r.to : '';
  if (state.from) state.period = '';
  state.grain = r.grain ?? DEFAULTS.grain;
  state.platform = r.platform ?? '';
  state.fleet = r.fleet ?? '';
  return r;
}

export function navigate(view, param, sub) {
  const next = href(view, param, sub);
  if (location.hash === next) return false;
  location.hash = next; return true;
}

/* THE PERSON IS THE ADDRESS, AND THE ACCOUNT IS ONLY A WAY IN.
   ═════════════════════════════════════════════════════════════════════════
   Every driver page in this product was addressed by a PROVIDER ACCOUNT id —
   `#driver/64686123-8389-4a9e-82f1-0287e936239b`, an Uber UUID. The page it
   opens is a PERSON: src/persons.js folds the accounts of one human onto one
   driver row, and api/driver_routes.js answers every panel over all of them.
   So the identity a reader saw, bookmarked and pasted into a message was an
   account that happens to fold the others in.

   Measured on production 2026-09-21: 810 platform accounts over ~349 people.
   Which of a person's accounts is the one in the URL is decided by whichever
   record the reader happened to click — and when a merge is reviewed, undone
   or re-keyed, the account that represents them changes. The person id never
   does; driver_ledger.person_id already keys money on it.

   So `#driver/p412` is the canonical address and `#driver/<ext_id>` is a way
   in that still works: the page resolves the account to its person, renders
   the same page, and rewrites the address to the canonical form so what the
   reader copies is the stable one.

   `p` is a prefix rather than a second path slot because the router's three
   slots are already view/param/sub and the sub is the tab (see renderDriver's
   note on `day` carrying its date in the query string for the same reason).
   A provider id cannot collide with it: Uber issues UUIDs, Yango and Bolt
   issue digits-only ids, the hotel channel issues 24-character ObjectIds, and
   the synthesised keys this codebase mints are spelled `name:<fold>`. `p412`
   is none of those shapes. */
const PERSON_ADDR = /^p(\d+)$/;
/** The canonical address slot for a person id: 412 -> 'p412'. */
export const personAddr = (personId) => `p${personId}`;
/** The person id an address slot names, or null when it names an account. */
export const personIdOf = (param) => {
  const m = PERSON_ADDR.exec(String(param ?? ''));
  return m ? Number(m[1]) : null;
};

/* Swap the ENTITY out of the current address and leave everything else exactly
   as it is — the tab in the third slot, and the whole query string.
   ─────────────────────────────────────────────────────────────────────────
   Rebuilding the address through href() would have dropped `?on=2026-08-25`,
   which is how #driver/<id>/day carries the day it is replaying: filterQuery()
   writes the window and the channel chips and knows nothing about the extra
   keys a view puts there. A rewrite that silently changed which day is on
   screen would be a worse defect than the one this fixes.

   history.replaceState rather than `location.hash =`, deliberately. Assigning
   the hash fires `hashchange`, which re-runs applyRoute() and re-renders the
   page the caller is in the middle of drawing — a second full round of
   requests for a page that is already correct — and pushes a history entry, so
   the back button would step through the account address the reader was never
   meant to keep. replaceState does neither. Some shells (a file:// document,
   a sandboxed frame) throw on it; there the hash assignment is the honest
   fallback, and a redundant render is better than an address that lies. */
export function rewriteParam(param) {
  const h = location.hash.slice(1);
  const qi = h.indexOf('?');
  const path = qi >= 0 ? h.slice(0, qi) : h;
  const search = qi >= 0 ? h.slice(qi) : '';
  const parts = path.split('/');
  // Nothing in the second slot is nothing to rewrite — a bare `#driver`.
  if (parts.length < 2 || !parts[1]) return false;
  if (parts[1] === encodeURIComponent(param) || parts[1] === param) return false;
  parts[1] = encodeURIComponent(param);
  const next = `#${parts.join('/')}${search}`;
  state.param = param;
  try { history.replaceState(history.state, '', next); }
  catch { location.hash = next; }
  return true;
}
/* Change a filter without leaving the page — and write it into the address, so
   the back button undoes it and the URL still describes what is on screen. */
export function setFilter(patch) {
  Object.assign(state, patch);
  const { view, param, sub } = state;
  location.hash = href(view, param, sub);
}

/* SENDING A CHANGE FROM A PHONE WITH A BAD SIGNAL.
   ─────────────────────────────────────────────────────────────────────────
   Every form in the product sends through here, on both shells. Two things
   went wrong at a car with one bar of signal, and both are ends of one thing:

   1. The connection dropped and the form said "Failed to fetch". It did not
      say whether anything was saved, nor that what was typed is still there.
   2. So the button was pressed again, and the change could be written twice.

   A change now carries a random key (x-request-key). The same change to the
   same address sent again after a lost answer carries the SAME key, and the
   server answers it with what the first one did (api/once_only.js). A second
   tap while the first is on its way does not send at all: it gets the first
   one's answer. Any answer from the server, yes or no, ends the key, so a
   second genuine entry typed later is a new one. */
const waiting = new Map();   // the same change, still unanswered → its promise
const unsure = new Map();    // the same change, answer lost → the key it was sent with
const HOLD = 60;             // changes remembered; far more than one person loses

const newKey = () => {
  try { return crypto.randomUUID(); } catch { /* http, or an old browser */ }
  const b = new Uint8Array(16);
  crypto.getRandomValues(b);
  return [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
};
/* What makes two sends the same change: the address, the method and the words
   sent. A picture is told by its bytes' size and kind and by the object. */
const files = new WeakMap(); let fileNo = 0;
const bodyKey = (b) => {
  if (b == null || typeof b === 'string') return b || '';
  if (typeof b === 'object') { if (!files.has(b)) files.set(b, ++fileNo); return `file ${files.get(b)}`; }
  return String(b);
};

/** What a person reads when no answer came. It says what is true in both
 *  cases (sent and lost, or never sent) without claiming to know which. */
export const LOST = 'The connection dropped before the answer came. What you typed is still here. '
  + 'Press the button again when you have a signal: it is not saved twice.';
export const OFFLINE = 'This phone has no connection, so nothing was sent. What you typed is still here. '
  + 'Press the button again when you have a signal.';
export class LostAnswer extends Error {
  constructor(message) { super(message); this.name = 'LostAnswer'; this.lost = true; }
}

/** fetch() for a change. Resolves with a Response of its own for every caller;
 *  throws LostAnswer, with words for the screen, where no answer came. */
export async function sendOnce(path, opts = {}) {
  const id = `${opts.method || 'POST'} ${path} ${bodyKey(opts.body)}`;
  const same = waiting.get(id);
  if (same) return (await same).clone();
  const again = unsure.has(id);
  const key = unsure.get(id) || newKey();
  if (!again && typeof navigator !== 'undefined' && navigator.onLine === false) throw new LostAnswer(OFFLINE);
  const going = fetch(path, { ...opts, method: opts.method || 'POST', headers: { ...(opts.headers || {}), 'x-request-key': key } });
  waiting.set(id, going);
  try {
    const r = await going;
    unsure.delete(id);
    return r.clone();
  } catch {
    unsure.set(id, key);
    if (unsure.size > HOLD) unsure.delete(unsure.keys().next().value);
    throw new LostAnswer(LOST);
  } finally { waiting.delete(id); }
}

/* THE PLATES THE TRACKER HAS STOPPED LISTING, said where they stopped
   counting (FIXLIST C18, wired 2026-11-12).
   /api/live leaves out the CABMAN fixes of every plate the collector's roster
   has set aside — 132 of 177 CABMAN plates on production that morning, frozen
   at a last fix days old, 29 of them counted as Moving. The route is a bare
   array (the access manifest shapes it by path), so the sentence comes from
   GET /api/fleet/roster beside it, in the server's own words. Nothing is
   printed when the roster was read and set nothing aside; the server's
   sentence when it set plates aside or cannot yet say; and the failure,
   named, when it could not be asked — never silence that reads as "none". */
export function rosterSentence(r) {
  if (!r) return null;
  if (r.failed) return `Whether any tracker plate was set aside could not be read: ${r.failed}`;
  if (r.known && !r.n) return null;
  return r.reason || null;
}
export const rosterRead = () => api('/api/fleet/roster').catch((e) => ({ failed: String(e?.message || e) }));
