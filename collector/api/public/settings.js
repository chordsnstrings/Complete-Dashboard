/* ══ SETTINGS (#settings) — which credentials work, and running a collection ═
   Its own module since 2026-12-25; until then 800 lines of app.js that every
   first screen downloaded.

   THE ORDER (the UI audit of 2026-12-24): who can change this page, said at
   the top while the answer is "anybody"; how many credentials have expired;
   the ones that need a person; the paste box; the form; running a collection;
   what was run. Two faults the audit found are the reason for most of what is
   below:

     THE FORM LOST ITS NAMES. 55 of 102 rows were an unnamed box beside a chip:
     label, key and hint shared one <div>, the reading layer (focus.js) judges a
     block of more than 15 words as an explanation and folds it, and the hint
     made the block long. A person could paste a token without seeing whose it
     was. The name and the key are a real <label> now, which that layer never
     touches, and only the hint can fold, once per provider.

     THE GATE WAS A GREY LINE. With no admin token set, anybody who opens this
     page can replace a credential. That was a caption in the fourth panel.
     This page does not change who may write; it says it where it is read.

     A SIGNED-IN PERSON WAS ASKED FOR A TOKEN NOBODY GAVE THEM (ULM audit,
     2026-12-28). The token is the rule for a visitor while signing in is
     optional; the server judges a signed-in person by their role and never reads
     it. The page went on stopping every save and every run with "enter the
     admin token first" for the Connections admin and the Owner. Signed in, or
     once signing in is required, the token's panel is not drawn and nothing here
     names it; a button is drawn for whoever may press it (canDo), and the
     server's question "confirm it is you" is answered under the request
     (access.js installFetchGuard). */
import { hbars, empty, fmt } from './charts.js';
import { el, esc, panel, loading, tableFrom, note, pill, dateStr, dtStr, sourceLabel, countOf, plural,
  glance, glanceBand, bandTiles, absenceBand, pageFoot, andList } from './ui.js';
import { state, api, href, store, currentGen, alive, adminHeader, sendOnce, saidBy } from './data.js';
import { who, gated, canDo } from './access.js';
import { answer } from './answers.js';
import { collectionDebt, feedLabel, missingTrips, runName, plainError } from './source_health.js';
import { dubaiDay } from './tz.js';

/* The per-file upload, and the browser's half of the bound the route enforces.
   ─────────────────────────────────────────────────────────────────────────
   These four numbers are src/credfiles.js's MAX_FILES, MAX_CHARS,
   MAX_TOTAL_CHARS and MIN_CHARS. They are written twice because the browser
   cannot import from src/, and the copy here exists for one reason: the API
   parses a 256kb body, and an upload over that is refused by body-parser with
   a 413 that data.js renders as "the server took too long" — an invitation to
   retry that can only fail the same way. Refusing here instead names the file
   and says what to do. The server still enforces its own, so a stale copy of
   these numbers is a worse message, never a hole. */
const PASTE_MAX_FILES = 12;
const PASTE_MAX_CHARS = 64000;
const PASTE_MAX_TOTAL = 180000;
const PASTE_MIN_CHARS = 20;

/* Paste whatever the provider gave you — or drop the files you copied it into.
   ─────────────────────────────────────────────────────────────────────────
   The thirty-four boxes below this panel are the right thing to HAVE and the
   wrong thing to use: the operator arrives holding a cookie jar copied out of
   devtools, and matching it to a key by hand is a step that adds nothing and
   goes wrong quietly — this fleet is two businesses on the same providers, and
   the pairs of keys that separate them differ by a suffix.

   So this reads the paste instead, shows what it found and what each one
   answered when it was tried against its own provider, and applies only what
   passed. The dry run is not an extra click for its own sake: it is the
   difference between an operator seeing "this cookie is for the Egari org"
   before it lands and finding out from a dashboard that stopped updating.

   ── AND WHY THE FILES GO UP AS FILES ────────────────────────────────────
   The operator captures one provider at a time into one .txt each and hands
   the set over together — five at once on 2026-09-22. Reading them here and
   joining them into the textarea would be four lines of code and would throw
   away the only evidence that mattered that day: two of those files held the
   SAME Bolt token, and the single thing that revealed it was that one of them
   was called ECOSINE_BOLT.txt while the token inside carried Egari's
   fleet_owner_id. Concatenated, that is one credential, filed correctly,
   reported clean — with Ecosine still holding a token the portal refuses at
   mint time. docs/COVERAGE.md records the measurement.

   So each file is sent with its name, the name rides all the way to the
   verdict, and this panel prints what happened PER FILE as well as per key. */
function pastePanel(root, authBanner) {
  /* The panel KEY, so a browser test can wait for this panel rather than for
     the first `table` on the page — the shell paints one before the settings
     view has fetched anything, and an unscoped wait resolves on it. */
  const p = panel('Paste a credential, or drop its files',
    'Tried against its provider first; nothing is stored until it is accepted.', 'paste');
  root.append(p.panel);

  const ta = el('textarea');
  /* One example, not the manual (UI audit, 2026-12-24): the box held seven
     lines of instructions a reader had to clear to use it. What it accepts is
     a table under it, opened by whoever needs it. */
  ta.placeholder = 'For example: a browser’s "Copy as cURL", a cookie, or a token';
  ta.setAttribute('aria-label', 'Paste a credential');
  ta.rows = 6;
  ta.style.cssText = 'width:100%;background:var(--paper);border:1px solid var(--rule-strong);'
    + "border-radius:var(--r-sm);padding:10px 12px;font-family:'IBM Plex Mono',monospace;"
    + 'font-size:.78rem;line-height:1.5;resize:vertical;color:var(--ink)';
  p.body.append(ta);

  /* ── the drop zone ────────────────────────────────────────────────────
     `.empty` is the dashed-border box this stylesheet already defines for "a
     place where something should be". No new class is invented here: one was
     invented on this page once before and shipped as an unstyled div. */
  const staged = [];
  const drop = el('div', 'empty');
  drop.style.marginTop = '10px';
  drop.style.cursor = 'pointer';
  const DROP_IDLE = '<b>Drop credential files here</b>Several at once; keep each file’s own name.';
  drop.innerHTML = DROP_IDLE;
  p.body.append(drop, takes());

  const chips = el('div', 'chips');
  chips.style.marginTop = '10px';
  p.body.append(chips);

  const status = el('span', 'note');
  const drawChips = () => {
    chips.innerHTML = '';
    if (!staged.length) return;
    staged.forEach((f, i) => {
      const c = el('span', 'chip');
      /* The size is on the chip because a 0-byte file and a 40kb one look
         identical as a name, and "nothing was read from it" is a sentence the
         operator should be able to predict before pressing anything. */
      c.innerHTML = `${esc(f.name)} <span class="dim">${fmt(f.text.length)} ch</span> ✕`;
      c.style.cursor = 'pointer';
      c.title = 'remove this file';
      c.onclick = () => { staged.splice(i, 1); drawChips(); };
      chips.append(c);
    });
    const clear = el('span', 'chip', 'clear all');
    clear.style.cursor = 'pointer';
    clear.onclick = () => { staged.length = 0; drawChips(); };
    chips.append(clear);
  };

  /* Read the files the operator handed over, and refuse the ones that cannot
     be sent — by name, with the true reason, before anything leaves the
     browser. A file silently dropped here is indistinguishable from a file
     the server read and understood, which is the whole failure this feature
     is about. */
  const take = async (list) => {
    const refused = [];
    for (const f of [...list]) {
      if (staged.length >= PASTE_MAX_FILES) {
        refused.push(`${f.name}: more than ${PASTE_MAX_FILES} files — not sent`);
        continue;
      }
      if (staged.some((s) => s.name === f.name && s.size === f.size)) continue;
      let text = '';
      try { text = await f.text(); } catch (e) { refused.push(`${f.name}: could not be read (${e.message})`); continue; }
      if (text.trim().length < PASTE_MIN_CHARS) {
        refused.push(`${f.name}: under ${PASTE_MIN_CHARS} characters — there is nothing in it to read`);
        continue;
      }
      if (text.length > PASTE_MAX_CHARS) {
        refused.push(`${f.name}: ${fmt(text.length)} characters, and this route reads at most `
          + `${fmt(PASTE_MAX_CHARS)} in one file`);
        continue;
      }
      const total = staged.reduce((a, s) => a + s.text.length, 0);
      if (total + text.length > PASTE_MAX_TOTAL) {
        refused.push(`${f.name}: the files already staged come to ${fmt(total)} characters and `
          + `this route reads at most ${fmt(PASTE_MAX_TOTAL)} in one upload — send it in a second batch`);
        continue;
      }
      staged.push({ name: f.name, size: f.size, text });
    }
    drawChips();
    status.className = refused.length ? 'note err' : 'note';
    status.textContent = refused.length ? refused.join(' · ')
      : `${staged.length} file${staged.length === 1 ? '' : 's'} ready.`;
  };

  drop.ondragover = (e) => { e.preventDefault(); drop.style.borderColor = 'var(--accent)'; };
  drop.ondragleave = () => { drop.style.borderColor = ''; };
  drop.ondrop = (e) => {
    e.preventDefault();
    drop.style.borderColor = '';
    if (e.dataTransfer?.files?.length) take(e.dataTransfer.files);
  };

  const bar = el('div', 'btnrow');
  bar.style.marginTop = '10px';
  const fileBtn = el('label', 'btn sec');
  fileBtn.textContent = 'Choose .txt files';
  fileBtn.style.cursor = 'pointer';
  const file = el('input');
  file.type = 'file';
  /* MULTIPLE. This was a single-file picker that overwrote the textarea, so
     the operator's actual gesture — select all five, open — silently kept one
     of them and dropped four with nothing on screen to say so. */
  file.multiple = true;
  file.accept = '.txt,.json,.log,.curl,text/plain';
  file.style.display = 'none';
  file.onchange = async () => {
    if (file.files?.length) await take(file.files);
    file.value = '';
  };
  fileBtn.append(file);
  drop.onclick = () => file.click();
  const readBtn = el('button', 'btn');
  readBtn.textContent = 'Read and test';
  /* `status`, not `note`.
     ─────────────────────────────────────────────────────────────────────────
     This was `const note = el('span', 'note')`, which shadowed the imported
     note() helper for the whole of this function — so every message the paste
     page has to give threw "note is not a function" instead of rendering.
     Including the one that matters most: the confirmation after applying a
     credential. An operator pasting a working session saw the row go green,
     clicked Apply, and got a blank panel and a console error over a write that
     had actually succeeded. */
  bar.append(fileBtn, readBtn, status);
  p.body.append(bar);

  const out = el('div');
  out.style.marginTop = '14px';
  p.body.append(out);

  /* `ok`/`bad`, not `good`/`critical`.
     ─────────────────────────────────────────────────────────────────────
     pill() writes its tone straight into the class attribute, and the only
     pill tones app.css defines are .pill.ok, .pill.warn, .pill.bad and
     .pill.dim. This map named `good` and `critical` — which are kpiRow's
     tone words, not a pill's — so every verdict in this table has rendered
     as the same untoned grey since the panel shipped: "accepted", "refused"
     and "could not ask" indistinguishable at a glance, in the one column an
     operator scans. Checked against app.css rather than assumed, which is
     the rule that was broken when it was written. */
  const TONE = { pass: 'ok', fail: 'bad', unknown: 'warn' };
  const post = async (apply) => {
    const text = ta.value.trim();
    /* Files win where there are files, and the textarea is sent on its own
       otherwise — never both concatenated, which is how a name gets lost. */
    const sending = staged.length
      ? { files: staged.map((f) => ({ name: f.name, text: f.text })), apply }
      : { text, apply };
    if (!staged.length && text.length < PASTE_MIN_CHARS) {
      status.className = 'note';
      status.textContent = 'Nothing to read yet.';
      return;
    }
    readBtn.disabled = true;
    status.className = 'note';
    status.textContent = apply ? 'Applying…' : 'Reading, and asking each provider…';
    out.innerHTML = '';
    let d;
    try {
      d = await api('/api/settings/paste', {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...adminHeader() },
        body: JSON.stringify(sending),
      });
    } catch (e) {
      status.textContent = '';
      out.append(note(`Could not read that: ${e.message}`, 'err'));
      readBtn.disabled = false;
      return;
    }
    readBtn.disabled = false;
    status.textContent = '';
    out.innerHTML = '';

    /* ── what the SET said, first and loudest ──────────────────────────────
       Ahead of the table, because the two findings that cost this fleet real
       time are both about the upload as a whole rather than about any one
       row: the same token in two files, and a file whose name claims a fleet
       its contents cannot serve. A reader who only looks at the verdict
       column sees "accepted" for both of those and learns nothing. The
       server orders them worst-first; this prints them in that order. */
    for (const f of d.findings || []) {
      out.append(note(f.text, f.tone === 'err' ? 'err' : f.tone === 'warn' ? 'warn' : 'ok'));
    }
    for (const f of d.files_refused || []) {
      out.append(note(`${f.name}: ${f.reason}`, 'warn'));
    }

    /* ── per file, because "3 stored" over five files is not checkable ──── */
    const named = (d.files || []).filter((f) => f.name);
    if (named.length) {
      out.append(el('p', 'sec', 'What each file did'));
      out.append(tableFrom(named, [
        { label: 'File', key: 'name', render: (r) => `<code>${esc(r.name)}</code>` },
        { label: 'Size', key: 'chars', num: true, render: (r) => `${fmt(r.chars)} ch` },
        { label: 'Name says', key: 'declares_provider',
          render: (r) => (r.declares_provider || r.declares_fleet
            ? esc([r.declares_provider, r.declares_fleet].filter(Boolean).join(' · '))
            : '<span class="dim">nothing</span>') },
        { label: 'Read from it', key: 'read', num: true,
          render: (r) => (r.read
            ? `${fmt(r.read)}`
            /* ABSENT WITH A REASON, not a zero. A file that yielded nothing
               has a finding above saying so in words; this cell must not read
               as a measured quantity of zero credentials. */
            : '<span class="ent-off">nothing recognised</span>') },
        { label: 'Stored', key: '_s',
          render: (r) => (r.stored.length
            ? r.stored.map((k) => `<code>${esc(k)}</code>`).join('<br>')
            : '<span class="dim">—</span>') },
        { label: 'Refused, and why', key: '_r',
          render: (r) => (r.refused.length
            ? r.refused.map((x) => `${x.key ? `<code>${esc(x.key)}</code> — ` : ''}${esc(x.reason || '')}`).join('<br>')
            : r.untested.length
              ? r.untested.map((x) => `${x.key ? `<code>${esc(x.key)}</code> — ` : ''}${esc(x.reason || '')}`).join('<br>')
              : '<span class="dim">—</span>') },
        { label: 'Same bytes as', key: '_a',
          render: (r) => (r.also_in.length
            ? `<span class="pill bad">${esc(r.also_in.join(', '))}</span>`
            : '<span class="dim">—</span>') },
      ]));
    }

    if (!d.proposals.length) {
      out.append(note('Nothing in that upload looked like a credential this dashboard stores.', 'warn'));
      return;
    }
    out.append(el('p', 'sec', 'What each credential was, and what its provider said'));
    out.append(tableFrom(d.proposals, [
      { label: 'Provider', key: 'provider' },
      /* Which file it came out of — plural, because two files holding
         identical bytes are folded into one row and both names belong on it.
         Absent rather than blank for the textarea, which has no name. */
      { label: 'From', key: 'file',
        render: (r) => (r.files?.length
          ? r.files.map((f) => `<code>${esc(f)}</code>`).join('<br>')
          : '<span class="dim">the paste box</span>') },
      /* One credential usually means one key. An Uber OAuth application means
         three — the client id, its secret, and the organisation the grant
         revealed it is registered under — and showing only the first would
         hide the two that make it work. */
      { label: 'Goes to', key: 'key',
        render: (r) => (r.keys?.length
          ? r.keys.map((k) => `<code>${esc(k)}</code>`).join('<br>')
          : r.key ? `<code>${esc(r.key)}</code>`
            : '<span class="ent-off">could not be named</span>') },
      { label: 'Fleet', key: 'fleet',
        render: (r) => esc(r.fleet || '—')
          + (r.account ? `<span class="dim"> · ${esc(r.account)}</span>` : '') },
      { label: 'Read from', key: 'source',
        render: (r) => (r.source !== 'recognised'
          ? `<span title="a model's guess, tested like any other">the model · ${esc(r.confidence || '')}</span>`
          /* An OAuth pair is the one credential that carries no identity of
             its own: the provider is asked which organisation it reaches, and
             THAT names the fleet. Worth distinguishing from a credential that
             said so itself. */
          : r.keys?.length ? 'the provider, when asked'
            : 'the credential itself') },
      { label: 'Provider says', key: 'verdict',
        render: (r) => pill(r.verdict === 'pass' ? 'accepted'
          : r.verdict === 'unknown' ? 'could not ask' : 'refused', TONE[r.verdict] || null) },
      { label: 'Expires', key: 'expires_at', render: (r) => (r.expires_at ? dtStr(r.expires_at) : '—') },
      { label: 'Detail', key: 'detail', render: (r) => esc(r.detail || r.why || '') },
    ]));

    const good = d.proposals.filter((r) => r.verdict === 'pass');
    if (d.applied?.length) {
      out.append(note(`Stored ${d.applied.join(', ')}. The banner above now shows what each provider `
        + 'said when they were saved, and the collector uses them from its next run — no redeploy.', 'ok'));
      /* Redrawn now, from the verdicts the save just recorded. Nothing else on
         this page re-reads the banner after an Apply, so without this it went
         on showing the credential the paste had just replaced as stopped. */
      authBanner();
      /* Saved on the operator's word with nothing confirming it works. Said
         here as well as in the row, because the green confirmation above is
         what a reader stops at. */
      const untested = d.proposals.filter((r) => r.saved_untested).map((r) => r.key);
      if (untested.length) {
        out.append(note(`${untested.join(', ')} ${untested.length === 1 ? 'was' : 'were'} saved `
          + 'because you named the key, not because a provider confirmed it — there is no live '
          + 'check for it here. It will be tested by the next collector run.', 'warn'));
      }
    } else if (good.length) {
      const go = el('button', 'btn');
      go.textContent = `Apply the ${good.length} the provider accepted`;
      go.style.marginTop = '12px';
      go.onclick = () => post(true);
      out.append(go);
      if (good.length < d.proposals.length) {
        out.append(note(`${d.proposals.length - good.length} will not be applied — a credential the `
          + 'provider refused would replace one that works.', 'warn'));
      }
    } else {
      out.append(note('None of these were accepted, so nothing has been changed.', 'err'));
    }
    if (d.unread) {
      out.append(note(`${d.unread} block${d.unread > 1 ? 's' : ''} could not be identified at all.`, 'warn'));
    }
  };
  readBtn.onclick = () => post(false);
}
/* What the paste box understands, for whoever is not sure. */
function takes() {
  const d = el('details', 'set-takes');
  d.append(el('summary', null, 'What it accepts'));
  const ul = el('ul'); d.append(ul);
  [['A cookie or a token', 'as copied from the browser’s developer tools'],
    ['A whole "Copy as cURL"', 'the Windows form too; only the credential inside it is kept'],
    ['An Uber application', 'its two lines, the id and the secret, in either order'],
    ['Several at once', 'a blank line between them, or one file each'],
    ['File names', 'they are read: ECOSINE_BOLT.txt holding Egari’s token is caught'],
  ].forEach(([what, how]) => ul.append(el('li', null, `<b>${esc(what)}</b>: ${esc(how)}`)));
  return d;
}

/* ── where a value is kept, in words ───────────────────────────────────────
   The chips read SETTINGS, ENVIRONMENT, DEFAULT, ON COLLECTOR and UNSET: the
   names of the places the code looks. What a person needs is whether they can
   change it here. */
const KEPT = {
  settings: ['Saved here', 'saved on this page, encrypted'],
  environment: ['Server setting', 'set on the server: changing it needs a redeploy, or save a value here to replace it'],
  default: ['Built-in default', 'nobody has set it: the value that comes with the program is used'],
  elsewhere: ['Held by the collector', 'not readable from here; the collector, which is what uses it, has it'],
};
const isSet = (d) => d.configured || (d.seen_by || []).length > 0;
export const keptChip = (d) => {
  if (!isSet(d)) {
    return d.optional ? `<span class="ent-off" title="${esc(d.optional)}">Not set, optional</span>` : pill('Not set', null, 'nothing holds this one');
  }
  const [word, why] = KEPT[d.configured && d.source !== 'elsewhere' ? d.source : 'elsewhere'] || [d.source, null];
  return pill(word, null, why);
};
/* ── how long it lasts ─────────────────────────────────────────────────── */
const daysAgo = (e) => (e.expires_at ? Math.floor((Date.now() - Date.parse(e.expires_at)) / 864e5) : null);
const expiredWords = (e) => { const n = daysAgo(e); return n == null ? 'Expired' : n < 1 ? 'Expired today' : `Expired ${countOf(n, 'day')} ago`; };
const leftWords = (x) => (x < 1 ? `${countOf(Math.max(0, Math.round(x * 24)), 'hour')} left` : `${countOf(Math.floor(x), 'day')} left`);
/* Three weights: dead in the negative colour with its "!", a week or less in
   bold ink, the rest grey. 2.2 days left was the DIMMEST word on the page once,
   because the line was drawn at two days. */
const expiryChip = (d) => {
  const e = d.expiry;
  if (!e) return '';
  if (e.expired) return ` <span title="${esc(dtStr(e.expires_at))}">${pill(expiredWords(e), 'bad')}</span>`;
  const left = leftWords(e.days_left);
  return ` <span title="expires ${esc(dtStr(e.expires_at))}">${e.days_left <= 7 ? `<b>${left}</b>` : `<span class="dim">${left}</span>`}</span>`;
};
const months = (defs) => { const v = +(defs.find((d) => d.key === 'BACKFILL_MONTHS')?.value); return Number.isFinite(v) && v > 0 ? v : null; };
const provider = (d) => d.group.replace(/ \(ecosine\.ae\)$/, ' (Ecosine)');

export async function renderSettings(root, { render, authBanner }) {
  const gen = currentGen();
  const AKB = glanceBand(root, null);
  const act = panel('Needs a person', 'Expired, or about to', 'set-act');
  const leftP = panel('Days left on each credential that expires', 'No bar: already expired, or under a day left', 'set-left');
  root.append(act.panel, leftP.panel);
  loading(AKB.tilesHost); loading(act.body); loading(leftP.body);
  if (canDo('credentials.write')) pastePanel(root, authBanner);
  adminPanel(root, AKB, gen);
  const credP = panel('Credentials', canDo('credentials.write') ? 'Stored encrypted. Leave a box blank to keep its current value.' : 'Stored encrypted. Your role can see which are set, and cannot change them.', 'credentials');
  root.append(credP.panel); loading(credP.body);
  const defs = await api('/api/settings');
  if (!alive(gen)) return;
  band(AKB, defs);
  needsPerson(act, defs);
  daysLeft(leftP.body, defs);
  answer(root, 'settings', { defs });
  const wrap = form(credP.body, defs);
  const jp = panel('Run history', 'Runs started by hand, and what became of each.', 'set-runs');
  const jobs = () => jobsTable(jp.body, gen);
  collect(credP.body, { defs, wrap, jobs, render, gen });
  if (gated() && canDo('credentials.write')) teslaLink(root);
  root.append(jp.panel);
  /* Data clean-up, from retention_note.js. Its place is held so the panels
     keep their order; a failed load says so there rather than leaving a gap. */
  const retHold = el('div'); root.append(retHold);
  import('./retention_note.js')
    .then(({ retentionPanel }) => retHold.replaceWith(retentionPanel({ panel, tableFrom, loading, empty, pill, dtStr, api })))
    .catch(() => retHold.replaceWith(panel('Data clean-up',
      'This panel’s code could not be loaded, so nothing is shown here; reload the page to try again.').panel));
  jobs();
  const absHost = el('div'); root.append(absHost);
  absenceBand(absHost, [
    { label: 'Whether a set credential is accepted', fig: null, none: 'Not known here',
      why: 'Only the collector’s next run proves it; Collection health shows what came back.' },
    /* Not "a cookie": Uber's web session is a cookie and does carry its date,
       and stood in the list above this sentence. */
    { label: 'When the other credentials expire', fig: null, none: 'Not readable',
      why: 'Most cookies and API keys carry no date; only a refusal shows it.' },
  ]);
  pageFoot({ colophon: ['credentials and runs started by hand', countOf(defs.length, 'key')] }, root);
}

/* ── who can change this page ──────────────────────────────────────────────
   api/admin_gate.js runs the write gate OPEN when ADMIN_TOKEN is not set, and
   /api/admin-mode is the server saying which state it is in. The warning is the
   server's own answer; nothing here opens or closes anything. */
function adminPanel(root, AKB, gen) {
  if (gated() || who.mode === 'enforced') {
    /* What is still true for a signed-in reader while signing in is optional: the
       server says whether a visitor can write here, and it is said. */
    if (who.mode === 'enforced') return;
    api('/api/admin-mode').then((m) => {
      if (!alive(gen) || !m?.open) return;
      const w = el('p', 'note err'); w.id = 'gateOpen'; w.setAttribute('role', 'alert');
      w.innerHTML = '<b>Anyone can change these logins:</b> signing in is still optional. This ends when signing in is required.';
      AKB.vHost.append(w);
    }).catch(() => { /* the page says nothing it was not told */ });
    return;
  }
  const auth = panel('Admin access', null, 'adminmode'); root.append(auth.panel);
  api('/api/admin-mode').then((m) => {
    if (!alive(gen)) return;
    if (m?.open) {
      const w = el('p', 'note err'); w.id = 'gateOpen'; w.setAttribute('role', 'alert');
      w.innerHTML = '<b>Anyone can change credentials:</b> no admin token is set. <a class="lnk" href="#" data-to="adminmode">How to set one</a>';
      w.querySelector('a').onclick = (e) => { e.preventDefault(); auth.panel.scrollIntoView({ block: 'start' }); };
      AKB.vHost.append(w);
      auth.body.prepend(tableFrom([
        { k: 'Now', v: 'OPEN: a save or a run needs no token' },
        { k: 'To close it', v: 'Set ADMIN_TOKEN on the API service in DigitalOcean, then redeploy' },
        { k: 'After that', v: 'Type the same token below, once in each browser' },
      ], [{ label: 'Write protection', key: 'k' }, { label: 'What it means', key: 'v' }], { compact: true }));
    } else {
      auth.body.prepend(el('p', 'cap', 'Changes require the admin token. Type it here once; this browser keeps it.'));
    }
  }).catch(() => {
    auth.body.prepend(el('p', 'cap', 'Whether this server requires an admin token could not be read just now.'));
  });
  const tokRow = el('div', 'btnrow');
  tokRow.innerHTML = `<input id="admTok" type="password" aria-label="admin token" placeholder="admin token" style="flex:1;min-width:220px;background:var(--paper);border:1px solid var(--rule-strong);border-radius:3px;padding:8px 10px;font-family:'IBM Plex Mono';font-size:.8rem" value="${esc(state.admin)}">
    <button class="btn sec" id="saveTok">Remember</button><span class="note" id="tokNote"></span>`;
  auth.body.append(tokRow);
  tokRow.querySelector('#saveTok').onclick = () => {
    state.admin = tokRow.querySelector('#admTok').value.trim();
    store.set('adminToken', state.admin);
    tokRow.querySelector('#tokNote').className = 'note ok';
    tokRow.querySelector('#tokNote').textContent = 'saved in this browser';
  };
}

/* What a PERSON has to renew. Left out, and named under the chart instead: a
   key that may stay empty (src/settings.js MAY_BE_EMPTY), which nobody needs
   to replace when it lapses, and one a job renews (RENEWS_ITSELF) until the
   day it does lapse. Act on said "Renew Bolt: Fleet-portal refresh token"
   while the table said "Nothing" of the same key. */
const dead = (defs) => defs.filter((d) => d.expiry?.expired && !d.optional);
const lapsing = (defs) => defs.filter((d) => d.expiry && !d.expiry.expired && !d.optional && !d.renews && d.expiry.days_left != null)
  .sort((a, b) => a.expiry.days_left - b.expiry.days_left);
function band(AKB, defs) {
  AKB.tilesHost.innerHTML = '';
  const expired = dead(defs);
  const spare = defs.filter((d) => d.expiry?.expired && d.optional).length;
  const live = lapsing(defs);
  const unset = defs.filter((d) => !isSet(d));
  const needed = unset.filter((d) => !d.optional);
  const env = defs.filter((d) => d.source === 'environment' || d.source === 'elsewhere');
  glance(AKB.tilesHost, bandTiles([
    { label: 'Expired credentials', value: fmt(expired.length), hero: true,
      sub: expired.length ? andList([...new Set(expired.map((d) => provider(d)))]) : spare ? `${fmt(spare)} ${plural(spare, 'has', 'have')} lapsed and ${plural(spare, 'is', 'are')} not needed` : 'none has passed its date' },
    live.length
      ? { label: 'Expires soonest', value: leftWords(live[0].expiry.days_left), sub: `${provider(live[0])}: ${live[0].label}` }
      : { label: 'Expires soonest', na: 'no credential in force carries a date' },
    /* Of the eight "not set" on 2026-12-24 every one may stay empty; a tile
       that counts them asks somebody to go looking for nothing. The server
       says which may (src/settings.js MAY_BE_EMPTY). */
    { label: 'Required credentials missing', value: fmt(needed.length),
      sub: needed.length ? andList(needed.slice(0, 2).map((d) => `${provider(d)}: ${d.label}`)) : `${fmt(unset.length)} more are optional` },
    { label: 'Credentials set', value: `${fmt(defs.length - unset.length)} of ${fmt(defs.length)}`, sub: 'here, on the server, or built in' },
    { label: 'Set on the server', value: fmt(env.length), sub: 'changed there, with a redeploy' },
  ]).tiles);
}
/* One line per credential somebody has to renew, with where to get the new
   one: its hint, which is otherwise folded inside the form. */
function needsPerson(p, defs) {
  const rows = [...dead(defs), ...lapsing(defs).filter((d) => d.expiry.days_left <= 7)];
  p.body.innerHTML = '';
  if (!rows.length) { p.panel.remove(); return; }
  p.body.append(tableFrom(rows, [
    { label: 'Provider', key: 'group', render: (d) => esc(provider(d)) },
    { label: 'Credential', key: 'label', render: (d) => `<a class="lnk" href="#" data-k="${esc(d.key)}">${esc(d.label)}</a>` },
    { label: 'State', key: '_s', render: (d) => (expiryChip(d) || '—') },
    { label: 'What to do', key: 'hint', render: (d) => `<span class="wrap">${esc(d.hint || 'Paste a new one below')}</span>` },
  ], { cards: true }));
  p.body.addEventListener('click', (e) => {
    const a = e.target.closest?.('a[data-k]'); if (!a) return;
    e.preventDefault();
    const box = document.getElementById(`set-${a.dataset.k}`);
    box?.scrollIntoView({ block: 'center' }); box?.focus({ preventScroll: true });
  });
}
function daysLeft(host, defs) {
  host.innerHTML = '';
  const withExp = defs.filter((d) => d.expiry);
  if (!withExp.length) { host.append(note('No credential here carries an expiry this page can read.')); return; }
  const b = el('div'); host.append(b);
  const rows = [...withExp].sort((x, y) => (x.expiry.expired ? -1e9 : x.expiry.days_left) - (y.expiry.expired ? -1e9 : y.expiry.days_left))
    .map((d) => ({ label: `${provider(d)}: ${d.label}`, n: d.expiry.expired ? 0 : Math.max(0, +d.expiry.days_left || 0), e: d.expiry }));
  hbars(b, rows, { signed: false, color: '--mk-fill', valueFmt: (v) => leftWords(v) });
  /* An expired key has no days left: no bar, and in the value slot how long
     ago it died. hbars prints a zero as a count, so the slot is rewritten here
     rather than teaching the shared chart a special case. */
  [...b.querySelectorAll('.hb')].forEach((row, i) => {
    const v = row.querySelector('.v');
    if (rows[i]?.n === 0 && v) v.textContent = rows[i].e.expired ? expiredWords(rows[i].e) : leftWords(0);
  });
  host.append(el('p', 'cap', `${countOf(withExp.length, 'credential')} ${plural(withExp.length, 'carries', 'carry')} a date; the rest have none to read.`));
  const name = (d) => `${provider(d)}: ${d.label}`;
  const said = (l, words) => { if (l.length) host.append(el('p', 'cap', `<span title="${esc(l.map((d) => d.optional || d.renews).join('; '))}">${words}: ${esc(andList(l.map(name)))}.</span>`)); };
  said(withExp.filter((d) => d.expiry.expired && d.optional), 'Lapsed and not needed');
  said(withExp.filter((d) => !d.expiry.expired && d.renews), 'Renewed by a job, not by hand');
}

/* ── the form ──────────────────────────────────────────────────────────────
   A provider is a card that CONTAINS its rows (app.css .setgroup is a card).
   It is a <section> so that the reading layer folds the hints inside each
   provider under that provider's own "notes" button; one button at the foot of
   the page used to hold all 105. */
function form(host, defs) {
  host.innerHTML = '';
  const wrap = el('div', 'setgrid'); host.append(wrap);
  let grp = null; let groupEl = null;
  defs.forEach((d) => {
    if (d.group !== grp) {
      grp = d.group;
      groupEl = el('section', 'setgroup');
      groupEl.append(el('h4', 'setgroup-h', esc(provider(d))));
      wrap.append(groupEl);
    }
    const row = el('div', 'setrow');
    const id = `set-${d.key}`;
    /* A destination (UBER_TOKEN_URL, AGENT_BASE_URL…) is read-only here, with
       the server's own sentence: the save routes refuse it and get() ignores
       a stored copy (src/settings.js ENV_ONLY_KEYS, system audit 2026-11-12).
       No data-k, so the save below never collects it.
       `data-orig` is what the box was PRE-FILLED with, so the save can tell an
       edit from a value this page wrote there itself: without it, Save on an
       untouched page posted eleven server settings into the database. */
    const box = d.env_only
      ? `<input id="${esc(id)}" readonly aria-readonly="true" value="${esc(d.value)}" title="${esc(d.env_only_reason || '')}">`
      : `<input id="${esc(id)}" data-k="${esc(d.key)}" data-orig="${d.secret ? '' : esc(d.value)}" type="${d.secret ? 'password' : 'text'}" autocomplete="off" placeholder="${d.configured ? esc(d.value) : 'not set'}" ${d.secret ? '' : `value="${esc(d.value)}"`}>`;
    /* The name and the key in a <label>, which no reading layer folds; each
       hint a paragraph of its own under it. */
    row.innerHTML = `<div class="lab"><label for="${esc(id)}">${esc(d.label)}<small>${esc(d.key)}</small></label>${
      d.hint ? `<p class="labhint">${esc(d.hint)}</p>` : ''}${
      d.env_only ? `<p class="labhint">${esc(d.env_only_reason || '')}</p>` : ''}</div>
      <div>${box}</div>
      <div>${keptChip(d)}${expiryChip(d)}</div>`;
    (groupEl || wrap).append(row);
  });
  return wrap;
}

/* ── saving, and running a collection ─────────────────────────────────────── */
function collect(host, { defs, wrap, jobs, render, gen }) {
  const owed = el('div'); host.append(owed);
  outstanding(owed, gen);
  const n = months(defs);
  const actions = el('div', 'btnrow'); actions.style.marginTop = '16px';
  actions.innerHTML = `<button class="btn" id="saveAll">Save credentials</button>
    <button class="btn sec" id="runInc">Collect latest now</button>
    <button class="btn sec" id="runBack">Re-collect full history${n ? ` (${fmt(n)} months)` : ''}</button>
    <button class="btn sec" id="runProbe">Check every provider</button>
    <button class="btn sec" id="runAnalyst">Run the analyst</button>
    <button class="btn sec" id="runFares">Fetch Uber fares (last 2 days)</button>
    <button class="btn sec" id="runCharging">Read PowerDrive charging now</button>
    <button class="btn sec" id="runTesla">Read Tesla now</button>
    <span class="note" id="setNote"></span>`;
  /* Each button for whoever may press it (api/access/manifest.json `capBy`). */
  const NEEDS = { saveAll: 'credentials.write', runBack: 'collector.backfill', runProbe: 'collector.probe', runAnalyst: 'analyst.run' };
  for (const b of [...actions.querySelectorAll('button')]) if (!canDo(NEEDS[b.id] || 'collector.run')) b.hidden = true;
  host.append(actions);
  const says = actions.querySelector('#setNote');
  const post = async (path, body, method = 'POST') => {
    if (!gated() && !state.admin) { says.className = 'note err'; says.textContent = 'enter the admin token first'; return null; }
    says.className = 'note'; says.textContent = 'Sending…';
    try {
      const r = await sendOnce(path, { method,
        headers: { 'content-type': 'application/json', ...adminHeader() }, body: JSON.stringify(body) });
      const j = await r.json().catch(() => ({}));
      // A refused duplicate is not an error to hide — it is the answer.
      if (r.status === 409) { says.className = 'note warn'; says.textContent = saidBy(j, r.status, 'already queued'); return null; }
      if (!r.ok) throw new Error(saidBy(j, r.status));
      says.className = 'note ok'; return j;
    } catch (e) { says.className = 'note err'; says.textContent = String(e.message); return null; }
  };
  actions.querySelector('#saveAll').onclick = async () => {
    const payload = {};
    // Only what somebody actually typed. See data-orig above.
    wrap.querySelectorAll('input[data-k]').forEach((i) => {
      const v = i.value.trim();
      if (v && v !== (i.dataset.orig || '')) payload[i.dataset.k] = v;
    });
    if (!Object.keys(payload).length) { says.className = 'note'; says.textContent = 'nothing changed'; return; }
    const j = await post('/api/settings', payload, 'PUT');
    if (j) { says.textContent = `saved ${countOf(j.updated.length, 'setting')}`; render(); }
  };
  const RUN = {
    runInc: ['incremental', 'Latest days queued: the collector starts it within about 20 seconds'],
    runBack: ['backfill', `Full history queued: ${n ? `up to ${fmt(n)} months, ` : ''}and it takes some hours`],
    runProbe: ['probe', 'Check queued: it asks every provider what it answers with'],
    runAnalyst: ['analyst', 'Analyst queued: it costs one model call'],
    /* PowerDrive's customers, wallets and sessions (src/sources/yocharge.js),
       outside its six-hourly schedule — the first read after its key and
       client id are saved, above all. */
    runCharging: ['charging', 'PowerDrive read queued: every customer and wallet, then the sessions; about twenty minutes'],
    /* Every Tesla's last reading, warnings, warranties and service visits
       (src/sources/tesla.js): the first read after the token job has run. */
    runTesla: ['tesla', 'Tesla read queued: readings, warnings, warranties and service visits. No car is woken'],
  };
  /* Its own route, with no admin token (the operator, 2026-10-07): see
     POST /api/uber/fares/run in api/server.js. */
  actions.querySelector('#runFares').onclick = async () => {
    const j = await post('/api/uber/fares/run', {});
    if (j) { says.textContent = `Uber fares queued: yesterday and the day before, asked again; prices land in about 10 minutes (run ${j.job_id})`; jobs(); }
  };
  Object.entries(RUN).forEach(([id, [mode, msg]]) => {
    actions.querySelector('#' + id).onclick = async () => {
      const j = await post('/api/settings/trigger', { mode });
      if (j) { says.textContent = `${msg} (run ${j.job_id})`; jobs(); }
    };
  });
}
/* THE LINK A TESLA ACCOUNT HOLDER OPENS. It was an address nobody could reach: no
   page made it, and typed into the browser it was refused (it changes something,
   and an address bar sends no anti-forgery header). Made here, copied, and sent to
   whoever holds the account, who is often not the person at this screen. */
function teslaLink(root) {
  const p = panel('Tesla sign-in', 'For the person whose Tesla account owns the cars. It asks for reading only: no command can be sent to a car.', 'tesla-link');
  const go = el('button', 'btn sec', 'Make a Tesla sign-in link'); go.type = 'button';
  const row = el('div', 'btnrow'); row.append(go);
  const out = el('div', 'stack'); out.setAttribute('role', 'status');
  p.body.append(row, out); root.append(p.panel);
  go.onclick = async () => {
    go.disabled = true; out.innerHTML = '';
    try {
      const r = await sendOnce('/api/tesla/connect', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(saidBy(j, r.status));
      const box = el('input', 'depinput'); box.readOnly = true; box.value = j.url; box.setAttribute('aria-label', 'Tesla sign-in link'); box.onfocus = () => box.select();
      const copy = el('button', 'btn', 'Copy the link'); copy.type = 'button';
      copy.onclick = async () => { try { await navigator.clipboard.writeText(j.url); copy.textContent = 'Copied'; } catch { box.focus(); copy.textContent = 'Press copy on your keyboard'; } };
      const b = el('div', 'btnrow'); b.append(copy);
      const n = note(`It works once, for ${countOf(j.expires_in_min, 'minute')}. A new link ends this one. Send it only to the person who holds the Tesla account.`);
      n.dataset.fx = 'keep';                         // read before the link is sent, so never folded behind "1 note"
      out.append(box, b, n);
      go.textContent = 'Make a new link';
    } catch (e) { out.append(note(e.message, 'err')); }
    go.disabled = false;
  };
}

/* What a full re-collection would bring back, in one line each. This was a
   paragraph that opened "2,774 days of collection are outstanding", a figure
   that was mostly Uber's recommendations (source_health.js collectionDebt);
   Collection health has the detail, Missing days the days. */
async function outstanding(host, gen) {
  const [status, cal] = await Promise.all([api('/api/status').catch(() => null),
    /* `{}`: never from this browser's copy. A page painted from a copy redraws
       itself when the live answer differs (data.js api()), and a redraw of THIS
       page empties the box somebody is pasting a token into. */
    api(`/api/coverage/calendar?from=2000-01-01&to=${encodeURIComponent(dubaiDay())}`, {}).catch(() => null)]);
  if (!alive(gen)) return;
  if (cal) {
    const m = missingTrips(cal);
    host.append(line(m.days ? `${countOf(m.days, 'trip day')} ${plural(m.days, 'is', 'are')} missing from the whole record.` : 'No trip day is missing from the record.',
      'coverage', 'Missing days'));
  }
  if (!status) return;
  const debt = collectionDebt(status);
  if (debt.coreDays) {
    const g = debt.groups.filter((x) => x.coreDays);
    host.append(line(`${countOf(debt.coreDays, 'day')} of trips or money refused when asked for (some may already be held from another run): ${
      andList(g.slice(0, 3).map((x) => `${feedLabel(x.source, x.fleet)} ${fmt(x.coreDays)}`))}.`, 'sources', 'Collection health'));
  } else if (!debt.days) host.append(el('p', 'cap', 'No refused date range is left to ask for again.'));
}
const line = (text, to, name) => { const p = el('p', 'cap'); p.innerHTML = `${esc(text)} <a class="lnk" href="${href(to)}">${esc(name)}</a>`; return p; };

/* ── what was asked for by hand, and what became of it ─────────────────────── */
const RESULT = { done: 'Done', failed: 'Failed', running: 'Running', queued: 'Waiting', abandoned: 'Abandoned' };
const WHO = { unauthenticated: 'Nobody signed in', 'analyst-run': 'The Analyst page' };
async function jobsTable(host, gen) {
  loading(host);
  let d;
  try { d = await api('/api/settings/jobs'); } catch (e) {
    host.innerHTML = ''; host.append(el('div', 'note err', esc(`Could not load: ${e.message}`))); return;
  }
  if (!alive(gen)) return;
  host.innerHTML = '';
  if (!d.jobs.length) { empty(host, 'Nothing has been requested by hand'); return; }
  const mins = (ms) => Math.round(ms / 60000);
  host.append(tableFrom(d.jobs, [
    /* What the run WAS leads: the first column is the one that stays pinned on
       a phone. Its number has a column of its own; "62analyst" was the number
       and the name in one cell. */
    { label: 'Run', key: 'mode', render: (r) => esc(runName(r.mode)) },
    { label: 'Run number', key: 'id', num: true, sortValue: (r) => +r.id, render: (r) => esc(String(r.id)) },
    { label: 'Result', key: 'status', render: (r) => pill(RESULT[r.status] || r.status, r.status === 'failed' ? 'bad' : null) },
    { label: 'Asked by', key: 'requested_by', render: (r) => (r.requested_by ? esc(WHO[r.requested_by] || r.requested_by)
      : '<span class="ent-off">not recorded</span>') },
    { label: 'Asked for', key: 'requested_at', render: (r) => dtStr(r.requested_at) },
    /* '—' here means "not recorded", not "never". The requeue clears
       started_at on rows it marks failed — see the Waited cell below. */
    { label: 'Started', key: 'started_at', render: (r) => (r.started_at ? dtStr(r.started_at)
      : `<span class="ent-off" title="${r.status === 'queued' ? 'the collector has not taken it yet' : 'no start time was kept for this run'}">—</span>`) },
    { label: 'Waited', key: '_w', num: true, sortValue: (r) => (r.started_at && r.requested_at
      ? (Date.parse(r.started_at) - Date.parse(r.requested_at)) / 60000 : null), render: (r) => waited(r, mins) },
    { label: 'Took', key: 'seconds', num: true, render: (r) => (r.seconds != null
      ? (r.seconds > 90 ? `${Math.round(r.seconds / 60)} min` : `${r.seconds} s`)
      : r.running_seconds != null ? `<span class="dim">${Math.round(r.running_seconds / 60)} min so far</span>` : '—') },
    /* Which source a long run is on: FMS alone takes four and a half hours,
       and "running" all afternoon looked exactly like a stuck run. */
    { label: 'Progress', key: 'progress', absent: 'none of these runs records its steps', render: (r) => {
      const p = r.progress;
      if (!p?.current) return p?.total ? `<span class="dim">all ${fmt(p.total)} sources done</span>` : '—';
      const st = p.step;
      return `${esc(sourceLabel(p.current))} <span class="dim">(source ${fmt(p.done + 1)} of ${fmt(p.total)})</span>`
        + (st?.window ? `<br><span class="dim">${esc(String(st.window).split('..').map((d) => dateStr(d)).join(' to '))}, range ${fmt(st.index + 1)} of ${fmt(st.of)}${
          st.rows_so_far ? `, ${fmt(st.rows_so_far)} rows so far` : ''}</span>` : '');
    } },
    { label: 'Times restarted', key: 'attempts', num: true, sortValue: (r) => Math.max(0, (+r.attempts || 0) - 1),
      render: (r) => (r.attempts > 1 ? `<b>${fmt(r.attempts - 1)}</b>` : '<span class="dim">0</span>') },
    { label: 'What went wrong', key: 'error', absent: 'these runs finished without an error, so nothing is listed under what went wrong',
      render: (r) => (r.error ? `<span class="note err" title="${esc(String(r.error))}">${esc(plainError(r.error).text)}</span>` : '—') },
  ], { sortable: true, sortId: 'jobs', cards: true, defaultSort: { key: 'id', dir: 'desc' },
    /* The server sends the 40 newest. Sorting re-orders those and does not
       reach the rest, and the table says so. */
    capped: d.truncated ? `all ${fmt(d.total)} runs on record` : null }));
  if (d.truncated) host.append(el('p', 'cap', `The ${fmt(d.shown)} newest of ${fmt(d.total)} runs.`));
  const live = d.jobs.find((j) => j.status === 'running');
  if (live) {
    const rem = (live.progress?.remaining || []).map(sourceLabel);
    host.append(note((live.progress?.current ? `Collecting ${sourceLabel(live.progress.current)} now${rem.length ? `, then ${andList(rem)}` : ', the last one'}.`
      : 'A run is in progress.') + ' One runs at a time.'));
    if (live.attempts > 1) host.append(note(`Restarted ${countOf(live.attempts - 1, 'time')}: each restart begins again.`, 'warn'));
  }
}
/* How long it sat before anything picked it up. One run waited seven hours and
   its row said "done" with no hint that the answer was that old. */
function waited(r, mins) {
  if (!r.requested_at) return '—';
  if (!r.started_at) {
    if (r.status === 'queued') return `<span class="dim">${fmt(mins(Date.now() - Date.parse(r.requested_at)))} min so far</span>`;
    /* A missing start time is not proof that nothing ran: the requeue clears
       it. Where the row carries evidence of a run, the wait is unknown; only a
       row with none gets to claim it never started. */
    const ran = (+r.attempts || 0) > 1 || r.progress?.current || (+r.progress?.done || 0) > 0
      || (+r.progress?.steps || 0) > 0 || (+r.progress?.step?.rows_so_far || 0) > 0
      || r.seconds != null || r.running_seconds != null || r.finished_at;
    return ran ? '<span class="ent-off" title="it ran, but its start time was cleared when it was given up">not recorded</span>'
      : '<span class="ent-off" title="nothing on this row shows the collector ever took it">never started</span>';
  }
  const m = mins(Date.parse(r.started_at) - Date.parse(r.requested_at));
  return m >= 60 ? `<b>${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')} min</b>` : `${fmt(m)} min`;
}
