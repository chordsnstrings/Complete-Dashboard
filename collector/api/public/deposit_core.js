/* RECORDING A CASH HANDOVER — the part the phone and the desktop must not
   disagree about.
   ─────────────────────────────────────────────────────────────────────────
   A supervisor takes cash from a driver at the car and records it; finance
   records the same thing at a desk from a bundle of receipts. Two screens, one
   event, and every rule about it lives here rather than twice.

   That is not tidiness. api/ledger_routes.js already assembles the confirming
   SENTENCE server-side for exactly this reason — so the two shells cannot
   describe one entry differently — and a validation rule copied into two
   bundles is the same defect one layer up: the phone would refuse what the
   desktop accepts, and the supervisor standing next to the car would be the
   one who found out.

   ── COMPRESSION HAPPENS HERE, IN THE BROWSER, DELIBERATELY ───────────────
   api/server.js runs on a basic-xxs instance — 512MB, and it serves every page
   in this product. Decoding a twelve-megapixel photograph there to resize it
   is how that container dies. The device that took the picture does it
   instead, which also means the bytes crossing a car-park connection are the
   compressed ones.

   The loop below re-encodes at falling quality until the result fits, rather
   than picking a quality and hoping: a JPEG's size depends on what is IN it,
   and a receipt photographed against a busy background can be three times the
   size of the same receipt on a car seat. Guessing once would refuse the
   second one with a 413 at the end of the flow, after the cash had already
   changed hands. */

import { who } from './access.js';
import { api, sendOnce, saidBy } from './data.js';
import { money } from './ui.js';

/* The route's limit is 1MB (api/ledger_routes.js). Aim under it with room for
   the multipart-free raw body to be exactly what we measured. */
export const MAX_BYTES = 900 * 1024;
export const MAX_EDGE = 1600;

/** Re-encode an image File to a Blob that fits MAX_BYTES, or explain why not. */
export async function compress(file, { maxBytes = MAX_BYTES, maxEdge = MAX_EDGE } = {}) {
  if (!file) return { error: 'no photograph was chosen' };
  if (!/^image\//.test(file.type || '')) {
    return { error: `that file is ${file.type || 'of no stated type'}, and this takes a `
      + 'photograph — jpeg, webp or png' };
  }
  const bmp = await createImageBitmap(file).catch(() => null);
  if (!bmp) return { error: 'that file could not be read as an image' };

  const scale = Math.min(1, maxEdge / Math.max(bmp.width, bmp.height));
  const w = Math.max(1, Math.round(bmp.width * scale));
  const h = Math.max(1, Math.round(bmp.height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  canvas.getContext('2d').drawImage(bmp, 0, 0, w, h);
  bmp.close?.();

  /* Falling quality, and the steps are coarse on purpose: each one is a full
     re-encode and a phone doing eight of them on a big image is a visible
     freeze in the middle of a handover. */
  for (const quality of [0.82, 0.7, 0.58, 0.45, 0.33]) {
    // eslint-disable-next-line no-await-in-loop
    const blob = await new Promise((done) => canvas.toBlob(done, 'image/jpeg', quality));
    if (blob && blob.size <= maxBytes) {
      return { blob, bytes: blob.size, width: w, height: h, quality,
        from: file.size, type: 'image/jpeg' };
    }
  }
  return { error: 'this photograph is still too large after compressing it as far as this '
    + 'screen will go. Take it again from closer in, or with less of the room in frame.' };
}

/** "Take a photo" beside a file box, on the phone only. `capture` on the box
 *  itself opens the camera and nothing else, so a bill that came as a picture
 *  or a PDF could not be chosen; without it the camera was three taps away.
 *  One box, two ways in: this button asks for the camera, the box for a file. */
export function cameraButton(pick) {
  if (typeof document === 'undefined' || document.documentElement.dataset.ui !== 'phone') return null;
  const b = document.createElement('button');
  b.type = 'button'; b.className = 'btn dep-camera'; b.textContent = 'Take a photo';
  b.onclick = () => {
    const accept = pick.accept;
    pick.accept = 'image/*'; pick.setAttribute('capture', 'environment');
    pick.click();
    pick.removeAttribute('capture'); pick.accept = accept;
  };
  pick.before(b);
  return b;
}

/* WHICH DOOR A PICTURE GOES THROUGH (api/picture_routes.js). One store, three
   doors: cash and costs, a car, a person. A handover's signature sent through
   the cash door was refused to the people standing at the car. */
const DOOR = { cash: '/api/ledger/receipt', car: '/api/picture/car', person: '/api/picture/person',
  /* Cash Operations takes from a driver (cashtaken.js): their own pictures only. */
  taken: '/api/picture/cash' };
/* Written out one by one, so that test/endpoint_coverage.test.mjs finds each. */
const SHOW = { cash: (s) => `/api/ledger/receipt/${s}`, car: (s) => `/api/picture/car/${s}`, person: (s) => `/api/picture/person/${s}`, taken: (s) => `/api/picture/cash/${s}` };
export const pictureHref = (sha, door = 'cash') => SHOW[door](encodeURIComponent(sha));
/** Upload the compressed bytes. Returns { sha256, … } or { error }. */
export async function putReceipt(blob, by, door = 'cash') {
  let r;
  try {
    r = await sendOnce(`${DOOR[door]}?by=${encodeURIComponent(by)}`, {
      method: 'POST', headers: { 'Content-Type': blob.type || 'image/jpeg' }, body: blob,
    });
  } catch (e) { return { error: e.message, lost: true }; }
  const j = await r.json().catch(() => ({}));
  /* The sentence, never the code word: the form printed "withheld" and nothing else. */
  if (!r.ok) return { error: saidBy(j, r.status, `The picture was refused (${r.status}).`), detail: j.detail };
  return j;
}

/* THE PICTURE THAT IS KEPT IS THE ONE ON THE SCREEN (review of 2026-12-30).
   A form uploads its picture once and remembers the store's name for it. Every
   form did that with `if (!sha) sha = (await putReceipt(…)).sha256`, and the
   answer to a FIRST picture, arriving after a second one was chosen, put the
   first one's name back: the car's front was saved as the picture somebody had
   just replaced, and a signature as its first stroke, because a form that checks
   itself sends while the hand is still drawing. Measured with an upload of 0.9 s:
   wrong every time.
   `touch()` when what is on the screen changes. `send(get)` uploads what `get()`
   gives and answers with its name, and begins again when it was touched meanwhile;
   null where there is nothing to send. It throws what the store said. */
export function keepOne(put) {
  let turn = 0; let sha = null; let last = null;
  return {
    touch() { turn += 1; sha = null; last = null; },
    get sha() { return sha; },
    /** What the store said of it: that it holds the picture already, and where it is used. */
    get last() { return last; },
    async send(get) {
      for (;;) {
        if (sha) return sha;
        const at = turn; const what = await get();
        if (at !== turn) continue;
        if (!what) return null;
        const r = await put(what);
        if (at !== turn) continue;
        if (r.error) throw Object.assign(new Error(r.error), { said: r });
        last = r; sha = r.sha256; return sha;
      }
    },
  };
}

/** Preview or record an entry. `commit` false is the dry run, which is the
 *  server's default and is stated explicitly here so a reader of this file does
 *  not have to know that. */
export async function submitEntry(body, { commit = false } = {}) {
  let r;
  /* `lost`: no answer came. What was typed stays in the form, and the same
     entry sent again is written once (./data.js). */
  try {
    r = await sendOnce('/api/ledger/entry', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...body, dry_run: !commit }),
    });
  } catch (e) { return { error: e.message, lost: true, duplicate: null }; }
  const j = await r.json().catch(() => ({}));
  /* "Confirm it is you" above the company's threshold, and "sign in" when the
     session has ended, are answered under the request itself (./access.js
     installFetchGuard): the same entry goes again, once. What comes back here is
     the entry, or a sentence saying why it was not sent. */
  if (!r.ok || j.ok === false) {
    return { error: (j.refused || []).join(' ') || saidBy(j, r.status), duplicate: j.duplicate || null };
  }
  return j;
}

/* The four people who may record money until ULM exists. Fetched from nothing:
   the server holds the same list and refuses anything else, so this copy is a
   convenience for the picker and NOT the enforcement. If they ever disagree
   the server wins and says so in words. */
export const SUPERVISORS = ['ahsan', 'haseeb', 'hossam', 'shohaib'];

/* SIGNED IN, THE PERSON RECORDING IS THE PERSON SIGNED IN (ULM-DESIGN §5.3).
   The four names above are for a visitor while signing in is still optional;
   a signed-in person is offered only themselves, already chosen — and the
   server records the session's person whatever a form sends, so this is the
   form telling the truth rather than the enforcement. */
/* How the server names this account on a record: never the mobile one signs in with (service.js recordName). */
const accountName = () => who.user.label || who.user.email;
export const recorders = () => (who.signedIn && who.kind === 'user' ? [accountName()] : SUPERVISORS);
export const defaultRecorder = () => (who.signedIn && who.kind === 'user' ? accountName() : null);
export const recorderLabel = (s) => (who.signedIn && who.kind === 'user' && s === accountName()
  ? (who.user.name || accountName()) : `${s[0].toUpperCase()}${s.slice(1)}`);

/** AED with two decimals, always — a handover is counted in fils at the car.
 *  Since the money ruling of 2026-09-23 that is true of every page, so this is
 *  money() from ui.js rather than a second formatter with its own locale
 *  ('en-AE' here, the browser's everywhere else) and its own minus (an ASCII
 *  hyphen after the currency, "AED -600.00", where money() prints −AED 600.00).
 *  It keeps its one difference: absent is null, not '—', because every caller
 *  here supplies its own reason with `aed(x) || …`. */
export const aed = (v) => {
  const s = money(v);
  return s === '\u2014' ? null : s;
};

/** What the operator typed, as a number, or null. Accepts a comma grouping
 *  because a person entering 1,250.00 has not made a mistake. */
export const parseAmount = (s, { zero = false } = {}) => {
  const t = String(s ?? '').trim().replace(/,/g, '');
  if (!t || !/^\d+(\.\d{1,2})?$/.test(t)) return null;
  const v = Number(t);
  return Number.isFinite(v) && (v > 0 || (zero && v === 0)) ? v : null;
};

/* SIX AT A TIME.
   A hundred and twenty parallel requests against a one-vCPU database is a
   self-inflicted outage; one at a time is four minutes of somebody watching a
   spinner. Shared by every grid on these screens rather than copied into each,
   because the number is a fact about the database and not about the page. */
export const LANES = 6;
export async function pooled(items, fn) {
  const out = new Array(items.length);
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(LANES, items.length) }, async () => {
    for (;;) {
      const k = i; i += 1;
      if (k >= items.length) return;
      // eslint-disable-next-line no-await-in-loop
      out[k] = await fn(items[k], k);
    }
  }));
  return out;
}

/* A CSV a person exported from a spreadsheet, parsed where it was chosen.
   ─────────────────────────────────────────────────────────────────────────
   In the browser, deliberately: the file never leaves the machine it was
   picked on until a human has looked at what it matched, and the import
   preview then receives ROWS rather than a file it has to guess the shape of.

   Quoted fields, embedded commas, doubled quotes and CRLF are all things a
   real export contains — a split(',') parser turns "Khan, Muhammad" into two
   columns and every row after it is off by one, silently. */
export function parseCsv(text) {
  const rows = [];
  let row = []; let field = ''; let quoted = false; let i = 0;
  const s = String(text ?? '').replace(/^\uFEFF/, '');
  while (i < s.length) {
    const c = s[i];
    if (quoted) {
      if (c === '"') {
        if (s[i + 1] === '"') { field += '"'; i += 2; continue; }
        quoted = false; i += 1; continue;
      }
      field += c; i += 1; continue;
    }
    if (c === '"') { quoted = true; i += 1; continue; }
    if (c === ',') { row.push(field); field = ''; i += 1; continue; }
    if (c === '\r') { i += 1; continue; }
    if (c === '\n') { row.push(field); rows.push(row); row = []; field = ''; i += 1; continue; }
    field += c; i += 1;
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row); }
  return rows.filter((r) => r.some((v) => String(v).trim() !== ''));
}

/** Header row plus data rows, as objects keyed by a folded header name. */
export function csvObjects(text) {
  const rows = parseCsv(text);
  if (rows.length < 2) return { headers: rows[0] || [], objects: [] };
  const headers = rows[0].map((h) => String(h).trim().toLowerCase().replace(/[^a-z0-9]+/g, '_'));
  return {
    headers,
    objects: rows.slice(1).map((r) => Object.fromEntries(headers.map((h, k) => [h, r[k] ?? '']))),
  };
}

/* WHO A PICKER MAY OFFER — and why it is not the list of people who owe money.
   ─────────────────────────────────────────────────────────────────────────
   THE CLOSED LOOP THIS EXISTS TO BREAK. People on this ledger are minted
   lazily, by the first entry recorded against them (api/ledger_person.js), and
   every one of these screens originally listed drivers from
   /api/ledger/exposure — which reads `driver`. On a ledger nobody has written
   to, `driver` is empty, so the picker offered nobody, so no entry could be
   made, so nobody was ever minted. The first live read of production returned
   five zeroes and a policy that could not be judged, and none of the test
   files caught it because every one of them seeds a person before it asks.

   So the OFFER comes from /api/ledger/people, which unions the minted people
   with the roster accounts nobody has claimed yet, and the FIGURES come from
   /api/ledger/exposure, folded on afterwards. The two are different questions
   and were being answered by one endpoint that could only ever answer the
   second.

   A roster row carries person_id: null, and that is load-bearing. The write
   path takes the ACCOUNT for those and resolves it inside the same transaction
   as the entry, so the identity decision is taken once, by the resolver, with
   the merge register in hand — rather than by a page that fabricated an id.

   EXPOSURE FAILING IS NOT PEOPLE FAILING. If the figures cannot be read the
   list is still returned, with `exposure_absent_reason` set and every row's
   figures null — an operator can still record a handover, which is the whole
   point of the screen, and every number renders absent with the true reason
   rather than as a zero. */
export async function loadPeople({ from = null, to = null, live = [] } = {}) {
  const qs = [from && `from=${from}`, to && `to=${to}`].filter(Boolean).join('&');
  const [dir, ex] = await Promise.all([
    api('/api/ledger/people', ...live).catch(() => null),
    api(`/api/ledger/exposure${qs ? `?${qs}` : ''}`, ...live).catch(() => null),
  ]);
  if (!dir) {
    return { ok: false, people: [], known: 0, unmapped: 0,
      error: 'the list of drivers could not be read, so there is nobody to record against' };
  }

  const fig = new Map();
  for (const p of ex?.people || []) if (p.person_id != null) fig.set(Number(p.person_id), p);

  const exposureAbsentReason = ex ? null
    : 'the exposure figures could not be read. Recording is unaffected — what is missing is '
      + 'the balance beside each name, not the ability to enter one.';

  /* THE EXPOSURE ROW SUPPLIES THE FIGURES; THE OFFER ROW SUPPLIES THE IDENTITY.
     Spread in that order, deliberately. Exposure computes a dozen fields — the
     earned denominator and why it is missing, the cash basis, the verdict in
     words — and naming them one at a time here is a list that silently goes
     stale the next time one is added, which is how #salary came to render a
     blank Generated column. So exposure goes in wholesale and the offer row
     overwrites the four fields that decide WHO this is; those must come from
     the list that also holds people exposure has never heard of. */
  const people = (dir.people || []).map((p) => {
    const f = (p.person_id != null ? fig.get(Number(p.person_id)) : null) || {};
    return {
      ...f,
      ...p,
      /* ext_id: exposure picks the account it could link; the offer row's is
         the account it was listed under. Either opens the right driver, and
         exposure's is the one already proven against test/interlinking. */
      ext_id: f.ext_id || p.ext_id || null,
      exposure_pct: f.exposure_pct ?? null,
      exposure_absent_reason: f.exposure_absent_reason || exposureAbsentReason
        || (p.person_id == null
          ? 'nothing has ever been recorded against this driver, so there is no balance to '
            + 'show. They are listed because they are on the roster and can be recorded against.'
          : null),
      /* A roster row genuinely has no figures. Null rather than absent, so a
         render that reaches for one gets the dash and its reason rather than
         undefined. */
      owes: f.owes || null,
      earned: f.earned ?? null,
      earned_absent_reason: f.earned_absent_reason
        || (p.person_id == null
          ? 'this driver has no ledger record yet, so nothing has been attributed to them'
          : null),
      /* From the offer list, always: exposure cannot know the cash rule of
         somebody it has never seen, and a stale one here decides what the
         deposit screen asks of a driver. */
      cash_rule: p.cash_rule ?? null,
      accounts: p.accounts,
      /* WHAT "ON THE LEDGER" MEANS NOW.
         ───────────────────────────────────────────────────────────────
         It used to mean "the picker minted this person", because the picker
         offered raw platform ACCOUNTS beside minted people — two classes of
         row, and choosing the wrong class for the same man gave him two
         balances. src/persons.js ended that: every row the picker offers is a
         person on the spine, so the old distinction is gone and the field
         would now be true for everybody.

         The question a page still needs answered is a different one: has
         anything been RECORDED against them. That is what decides whether
         they have a balance to show, whether they belong in the register on
         #advances, and whether the entry form should warn that this is their
         first. It is exactly "does exposure have a row for them", so it is
         computed from that rather than taken from the offer list. */
      on_the_ledger: f.owes != null || f.exposure_pct != null,
      person_id: p.person_id,
      name: p.name,
      platform: p.platform,
    };
  });

  return {
    ok: true, people,
    known: dir.known, unmapped: dir.unmapped, note: dir.note,
    policy: ex?.policy || null,
    policy_absent_reason: ex?.policy_absent_reason || null,
    exposure_ok: ex != null,
    exposure_absent_reason: exposureAbsentReason,
  };
}

/** The fields a write must send to address this person. A minted person is
 *  addressed by id; an unclaimed roster row by the ACCOUNT, which the server
 *  resolves. Never both, and never a name — api/import_routes.js refuses a
 *  name at the boundary for the same reason.
 *
 *  THE SAME RULE AS `personRef` IN api/ledger_person.js, and deliberately a
 *  copy: this file ships to a browser and that one imports the merge register,
 *  which must not. test/ledger_ui.test.mjs asserts the two agree, because a
 *  rule that exists twice is a rule that drifts. */
export function personRef(p) {
  if (!p) return null;
  return p.person_id != null
    ? { person_id: p.person_id }
    : { platform: p.platform, ext_id: p.ext_id };
}

/** How a picker labels somebody, including whether they are new to the ledger.
 *  Said rather than implied: an operator choosing a name that has never been
 *  recorded against should know that before the money moves, not after. */
export function personLabel(p) {
  if (!p) return '';
  return p.on_the_ledger ? p.name : `${p.name} (first entry)`;
}
