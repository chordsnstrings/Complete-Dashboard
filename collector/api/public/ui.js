/* Shared UI primitives.
   These used to live inside app.js. They moved out when the dashboard grew
   detail pages of its own: a per-driver page needs the same panels, tables and
   modals as the overview, and copying them would have let the two drift. */
import { fmt, empty, spark } from './charts.js';
import { href, params } from './data.js';
import { TZ, TZ_LABEL, dubaiDay } from './tz.js';
import { CHANNEL_ORDER, channelKey, semanticOf } from './tokens.js';
import { fleetLabel, isFleetId } from './access.js';
/* The contract's token and the principle line live in pagemeta.js, which
   imports nothing, so the sign-in page can ask the same question without
   loading this module (see contract() there). Re-exported unchanged. */
import { contract, PRINCIPLE } from './pagemeta.js';
export { contract, PRINCIPLE };

export const $ = (s, r = document) => r.querySelector(s);
export const el = (tag, cls, html) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html != null) e.innerHTML = html;
  return e;
};
export const esc = (s) => String(s ?? '').replace(/[<>&"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c]));

/* `key` is a STABLE HANDLE, and it exists because the heading is not one.
   ─────────────────────────────────────────────────────────────────────────
   Four browser tests located their panel by matching prose against the <h3>
   — /What each channel/, /earning most per day/ — and a pass over the copy
   that renamed those headings for the readers who have to use them broke all
   four at once, reporting eight failures that described nothing wrong with
   the product. A test pinned to a sentence is a test that forbids improving
   the sentence.

   So a panel a test needs to find carries a name that is not shown to anybody
   and therefore never needs rewording. Optional: the three hundred panels
   nothing asserts on are unchanged. */
export function panel(title, cap, key) {
  const p = el('div', 'panel');
  if (key) p.dataset.panel = key;
  if (title) p.append(el('h3', null, title));
  if (cap) p.append(el('p', 'cap', cap));
  /* .pbody, not a bare div: a panel that holds more than one thing — a note,
     a KPI row and a table, say — stacked them at 0px for as long as this
     helper has existed, because a <div> is not a stack and a .panel carries
     no margins of its own. The class is the whole fix, and it is applied
     here rather than at the three hundred call sites that append to a body. */
  const body = el('div', 'pbody'); p.append(body);
  return { panel: p, body };
}
/* A skeleton, optionally saying how long it expects to be one.
   ─────────────────────────────────────────────────────────────────────────
   Every skeleton in this product looks the same, and one of them is not the
   same: /api/coverage scans the whole record — its own warmer comment calls it
   a twenty-second query, and #sources sits on that skeleton for eleven seconds
   on a warm cache. Eleven seconds of an identical grey box is indistinguishable
   from a panel that will never fill, and the render audit could not tell them
   apart either.

   So a caller that KNOWS its panel is slow can say so. Nothing else changes:
   with no message this is the same one-line skeleton it has always been. */
export const loading = (host, slow) => {
  host.innerHTML = '<div class="skel">Loading…</div>';
  /* A STRING, or nothing. Twenty-four call sites in this product write
     `[a.body, b.body, c.body].forEach(loading)`, and Array.forEach hands its
     callback (element, INDEX, array) — so every panel after the first was
     asked to declare itself slow with the message "1", "2", "3". On
     #unit?days=90&fleet=ecosine seven skeletons replaced "Loading…" with a
     bare index a second after the page opened, and bin/render-audit.mjs saw
     only that they were still skeletons. Guarding the type here rather than
     rewriting the twenty-four sites: forEach(fn) is the idiom, and a helper
     that cannot survive it is the thing that is wrong. */
  if (typeof slow !== 'string' || !slow) return;
  /* Said only if it turns out to BE slow.
     ─────────────────────────────────────────────────────────────────────
     Rendering the sentence immediately would flash a paragraph on every warm
     load — /api/coverage answers in about a second warm and twenty cold — and
     a panel that explains itself before there is anything to explain is noise.
     So the ordinary bar goes up first and the explanation replaces it after a
     beat, which is the shape #sources had already hand-rolled for its field
     inventory. Doing it here means every slow panel behaves the same way, and
     that one gets the styling its sentence needed: it was writing prose into a
     13px shimmer bar, where nobody could read it.

     Guarded on the skeleton still being the thing in the host, so a panel that
     filled in the meantime is not overwritten by its own loading state. */
  const bar = host.firstElementChild;
  setTimeout(() => {
    if (host.firstElementChild !== bar || !bar.isConnected) return;
    bar.classList.add('says');
    bar.textContent = slow;
  }, 1200);
};

/* ── ranked tables you can actually rank ──────────────────────────────────
   Every table in this product is ordered by whatever the SQL chose, and the
   column somebody wants to rank by is usually a different one: the largest
   known cash holder sat 38th on #settlement/cash behind thirty-seven rows
   reading "—", and the licence table opened on 77 placeholder dates with no
   way to get past them.

   `sortable: true` makes each header a button. Three things make it correct
   rather than merely clickable:

     - Postgres sends `numeric` over JSON as a STRING, so a `num` column is
       coerced with Number() before comparing. Sorting "9" against "10" as text
       puts 9 last.
     - Nulls go last in BOTH directions. A dash is an absence, not a small
       value, and floating them to the top of a descending sort buries the
       answer under rows that have none.
     - The sort is part of the ADDRESS. This product replaced its modals with
       pages so a finding could be sent to somebody; a table sorted into a
       finding and not linkable would reintroduce the same problem one layer
       down. Written with replaceState, so re-sorting does not re-fetch. */
const sortVal = (r, c) => {
  if (c.sortValue) return c.sortValue(r);
  const v = r[c.key];
  if (v == null || v === '') return null;
  if (c.num) { const n = Number(v); return Number.isFinite(n) ? n : null; }
  return String(v).toLowerCase();
};

function readSorts() {
  const h = location.hash.slice(1);
  const qi = h.indexOf('?');
  if (qi < 0) return new Map();
  const out = new Map();
  for (const raw of new URLSearchParams(h.slice(qi + 1)).getAll('sort')) {
    const [id, key, dir] = String(raw).split('.');
    if (id && key) out.set(id, { key, dir: dir === 'asc' ? 'asc' : 'desc' });
  }
  return out;
}

function writeSort(id, key, dir) {
  const h = location.hash.slice(1);
  const qi = h.indexOf('?');
  const path = qi >= 0 ? h.slice(0, qi) : h;
  const p = new URLSearchParams(qi >= 0 ? h.slice(qi + 1) : '');
  const keep = p.getAll('sort').filter((s) => String(s).split('.')[0] !== id);
  p.delete('sort');
  keep.forEach((s) => p.append('sort', s));
  if (key) p.append('sort', `${id}.${key}.${dir}`);
  const qs = p.toString();
  // replaceState, not assignment: a hashchange would re-render the whole view
  // and re-issue every request on the page to re-order rows already in the DOM.
  try { history.replaceState(null, '', `#${path}${qs ? '?' + qs : ''}`); }
  catch { /* a sandboxed frame refuses; the sort still applies on screen */ }
}

/* A detail page addressed with nothing to detail.
   ─────────────────────────────────────────────────────────────────────────
   #driver, #vehicle, #performer, #property and #segment each report on ONE
   thing named in the address. Reached without one — a typed URL, a stale
   bookmark, a link whose id never got filled in — they called their endpoint
   anyway and rendered whatever it complained with: "Could not load: 400 id
   required", or a bare 404. #day has always answered this in English and
   pointed somewhere useful; this makes the others do the same. */
export function noneChosen(root, thing, listView, listLabel, listParam) {
  root.innerHTML = '';
  const p = panel(`No ${thing} chosen`,
    `This page reports one ${thing} at a time and the address carries no `
    + `${thing === 'segment' ? 'plate and instant' : 'id'}.`);
  root.append(p.panel);
  p.body.append(el('p', 'cap',
    `<a class="lnk" href="${href(listView, listParam)}">${esc(listLabel)} \u2192</a>`));
  p.body.append(note(`Open one from that list, or from any ${thing} name elsewhere in the product — `
    + 'every one of them is a link that carries what this page needs.'));
  return null;
}

/* The default cell.
   ─────────────────────────────────────────────────────────────────────────
   A column declared `num: true` with no render of its own fell straight
   through to esc(), which meant 105 columns across seventeen views printed
   2547 where every other number in the product is written 2,547 — the safety
   table's event counts, the day view's minutes, the corporate room counts.

   Only integers of four digits or more are touched. A rate, a share, a
   latitude or a per-100km figure arrives fractional and keeps every digit it
   came with, and anything under a thousand is unchanged by definition, so
   this cannot alter a number that was already right. */
function plainCell(c, r) {
  const v = r[c.key];
  const n = Number(v);
  return (c.num && v != null && v !== '' && Number.isInteger(n) && Math.abs(n) >= 1000)
    ? fmt(n) : esc(v ?? '—');
}

/* ── A TABLE THAT BECOMES CARDS ON A PHONE ────────────────────────────────
   ═════════════════════════════════════════════════════════════════════════
   THE DEFECT, reported in eight words about the Payouts page — "that specific
   page should have a mobile view". It had a desktop layout shrunk to fit.
   MEASURED at 390px on production 2026-09-18:

     table                              columns   table width   window
     Uber's wire against our own figure      9        1,172px     312px
     the provider's own books, day by day   10        1,007px     312px
     every transfer, by the date it arrived  6          668px     312px

   `.tscroll` already scrolls a wide table sideways and pins the first column,
   which is the right answer for a table that is a LITTLE too wide. A 1,172px
   table in a 312px window is not a little too wide: a reader sees a quarter of
   one column set at a time and has to scroll sideways through every one of 239
   rows to read a row. The smallest type on the page measured 10.1px.

   So a caller may ask for `cards`. Nothing changes at desktop width — the same
   table, the same sort, the same scroller. Under the breakpoint in app.css the
   rows become one card each, and each cell prints its own column heading
   beside its value, because a value with no label is the thing the sideways
   scroll was already destroying.

   THE LABEL IS THE COLUMN'S OWN, carried on the cell in `data-label` and drawn
   by CSS, so a card cannot drift out of step with the heading it came from —
   a second list of labels in the stylesheet is a second thing to keep true.

   `cardLead` names the column that becomes the card's heading: the field the
   rest of the card is ABOUT, which is the same thing .tscroll pins on the
   left at desktop width. Without one the first column is used. */
/* PAIRED HEADERS (reskin STEP 3; the plan review: "People A needs a
   paired-header option in tableFrom").
   ─────────────────────────────────────────────────────────────────────────
   `pairs: [['trips', 'trips_ever'], …]` sets two columns in ONE cell, the
   second value on a line under the first, so a wide roster can fit a
   window without dropping a column. Nothing is lost: each pair's heading
   keeps BOTH labels, and on a sortable table BOTH are sort buttons with
   their own keys, so the sort in the address, nulls-last and the arrow all
   work per key exactly as for a single column. The cell carries both keys
   (data-key, data-key2), and a phone card labels it "A · B". A pair whose
   half was pruned as empty (`absent`) falls back to the half that is left.
   Opt-in: without `pairs` every table renders as it always did. */
/* ROW MARKS (SPEC §4; plan §3 Components: "NEW opt-in option rowMark(r) →
   channel draws SPEC §4's 3px gutter marker instead of a tinted row").
   ─────────────────────────────────────────────────────────────────────────
   The phone has drawn them since the redesign (m/ui.js rowMark()); the
   desktop never did, so a mixed list — #trips, a driver's trip records, the
   platform performance records — read as one channel's until the eye found
   the Channel column. HANDOFF §4.5 lists it as not built.

   `rowMark: (row) => name` names the row's channel. Under the contract the
   <tr> carries data-ch="<key>" and arkiv.css draws a 3px rule in that
   channel's identity at the row's left edge (the first cell's gutter, or the
   card's edge at a phone width) — never a tinted row, never the row's words
   in a colour (L5.6). The words stay: the Channel column is not removed.
   A name that is not one of the six marks NOTHING (tokens.js channelKey;
   L1: an unidentified row must look unidentified), and so does a row the
   caller maps to null (an unexplained journey has no booking channel).
   Under the old skin no attribute is written: the Classic DOM is frozen. */
export function tableFrom(rows, cols, { compact = false, sortable = false,
  sortId = 't', defaultSort = null, capped = null, onRow = null,
  cards = false, cardLead = null, pairs = null, rowMark = null } = {}) {
  if (!rows.length) { const d = el('div'); empty(d); return d; }
  const markOf = typeof rowMark === 'function' && contract()
    ? (r) => { let n = null; try { n = rowMark(r); } catch { /* an unmarked row */ } return channelKey(String(n ?? '')); }
    : () => null;
  const trOpen = (r) => { const k = markOf(r); return k ? `<tr data-ch="${k}">` : '<tr>'; };
  const wrap = el('div', 'tscroll');
  const t = el('table', compact ? 'compact' : null);
  /* Anything that explains the table rather than being part of it. Collected
     here and attached outside the scroller at the end. */
  const notes = [];

  /* A column that is empty in EVERY row is not a column.
     ───────────────────────────────────────────────────────────────────────
     The drivers directory carried a Rating column that was null for all 360
     people, because nothing in the collector writes driver_platform_state.
     rating — no channel reports one to this fleet. Rendered, that is three
     hundred and sixty em-dashes taking the width of a real column, and a
     reader is left to decide whether the fleet has no ratings or the page is
     broken. Neither reading is available from the dashes themselves.

     So a column may declare `absent`: the sentence to print if it turns out to
     be empty everywhere. The column is then dropped — its width goes to the
     columns that DO carry numbers — and the sentence is printed under the
     table. A column with no `absent` is kept as it is, dashes and all, because
     silently dropping a column the caller did not think about would hide a
     collection failure rather than report it. */
  const isBlank = (v) => v == null || v === '' || v === '—'
    || (Array.isArray(v) && v.length === 0);
  const filled = (c) => rows.reduce((n, r) => n + (isBlank(r[c.key]) ? 0 : 1), 0);
  const dead = cols.filter((c) => c.absent && c.key && filled(c) === 0);
  cols = cols.filter((c) => !dead.includes(c));

  /* …and a column that is MOSTLY empty says so too.
     ───────────────────────────────────────────────────────────────────────
     Between "every row" and "most rows" there is no difference to the reader:
     330 dashes under Fares out of 361 drivers looks exactly as broken as 361
     would. But the column has to stay — thirty-one people DO have a fare, and
     they are the hotel and Yango drivers, which is the finding. So the same
     `absent` sentence is printed with the count in front of it: "31 of 361
     rows carry one", and then why the rest do not.

     A quarter is the line. Above it a column reads as populated with gaps,
     which is ordinary; below it the gaps are the story. */
  const SPARSE = 0.25;
  /* Counted as the reader SEES it, not as the row carries it.
     ───────────────────────────────────────────────────────────────────────
     `filled` tests the raw value, and a numeric 0 is a value. But a money
     column renders 0 as a dash — `r.revenue ? money(r.revenue) : '—'` — so on
     production this note said "72 of 361 rows carry one" above a table showing
     31: forty-one drivers have a fare total of exactly zero. The note and the
     column it describes disagreed about the column.
     
     So a column that declares `absent` is counted by running its own renderer
     and asking whether anything came out. Only those columns pay for it, the
     renderers here are pure string builders, and the tables are capped — and
     it makes the sentence agree with the cells by construction rather than by
     both sides happening to test the same thing.
     
     Deliberately NOT used for `dead` above: that one PRUNES a column, and
     changing what counts as empty there would silently drop columns across
     every page in the product on a judgement about rendering. */
  const DASH = /^[—–-]?$/;
  const shown = (c, r) => {
    if (typeof c.render !== 'function') return !isBlank(r[c.key]);
    let out;
    try { out = c.render(r); } catch { return !isBlank(r[c.key]); }
    return !DASH.test(String(out ?? '').replace(/<[^>]*>/g, '').trim());
  };
  const visible = (c) => rows.reduce((n, r) => n + (shown(c, r) ? 1 : 0), 0);
  const sparse = cols.filter((c) => c.absent && c.key && rows.length >= 8
    && visible(c) / rows.length < SPARSE)
    .map((c) => ({ col: c, n: visible(c) }));

  const byKey = (k) => cols.find((c) => c.key === k);

  let active = sortable ? (readSorts().get(sortId) || defaultSort) : null;
  if (active && !byKey(active.key)) active = defaultSort && byKey(defaultSort.key) ? defaultSort : null;

  const order = (list) => {
    if (!active) return list;
    const c = byKey(active.key);
    if (!c) return list;
    const sign = active.dir === 'asc' ? 1 : -1;
    return [...list].sort((a, b) => {
      const x = sortVal(a, c), y = sortVal(b, c);
      if (x == null && y == null) return 0;
      if (x == null) return 1;                 // absences last, both directions
      if (y == null) return -1;
      if (x === y) return 0;
      return x > y ? sign : -sign;
    });
  };

  /* The display units: a column on its own, or a pair sharing a cell. */
  const pairOf = new Map(), second = new Set();
  (pairs || []).forEach(([a, b]) => {
    const A = byKey(a), B = byKey(b);
    if (!A || !B || A === B || [A, B].some((c) => pairOf.has(c) || second.has(c))) return;
    pairOf.set(A, B); second.add(B);
  });
  const units = cols.filter((c) => !second.has(c)).map((c) => (pairOf.has(c) ? [c, pairOf.get(c)] : [c]));
  const pairHead = ([A, B]) => {
    const on = (c) => active && active.key === c.key;
    const lit = on(A) || on(B);
    const aria = lit ? (active.dir === 'asc' ? 'ascending' : 'descending') : 'none';
    const cls = `thpair${A.num ? ' num' : ''}${sortable ? ' sortable' : ''}${lit ? ' sorted' : ''}`;
    const lab = (c) => (sortable && c.key
      ? `<button type="button" data-sk="${esc(c.key)}">${esc(c.label)}${on(c)
        ? `<i class="sarr">${active.dir === 'asc' ? '↑' : '↓'}</i>` : ''}</button>`
      : `<span>${esc(c.label)}</span>`);
    return `<th class="${cls}" data-key="${esc(A.key)}" data-key2="${esc(B.key)}" aria-sort="${aria}">`
      + `${lab(A)}${lab(B)}</th>`;
  };

  const head = () => `<thead><tr>${units.map((u) => (u.length === 2 ? pairHead(u) : u[0])).map((c) => {
    if (typeof c === 'string') return c;
    const on = active && active.key === c.key;
    const aria = on ? (active.dir === 'asc' ? 'ascending' : 'descending') : 'none';
    const cls = `${c.num ? 'num' : ''}${sortable && c.key ? ' sortable' : ''}${on ? ' sorted' : ''}`.trim();
    const mark = on ? `<i class="sarr">${active.dir === 'asc' ? '↑' : '↓'}</i>` : '';
    /* data-key on every header, sortable or not: the column's own field name.
       A heading is free to say something other than its key — the source
       panel's "Rows written" is rows_24h, and its caption explains why — and
       a tool matching a payload field to a column on the WORDS of the
       heading then attributed one endpoint's figure to another's column.
       The key is the fact; the label is the writing. */
    const dk = c.key ? ` data-key="${esc(c.key)}"` : '';
    return sortable && c.key
      ? `<th class="${cls}"${dk} aria-sort="${aria}"><button type="button" data-sk="${esc(c.key)}">`
        + `${esc(c.label)}${mark}</button></th>`
      : `<th class="${cls}"${dk} aria-sort="none">${esc(c.label)}</th>`;
  }).join('')}</tr></thead>`;

  /* Which column heads the card. Resolved once, against the columns that
     SURVIVED the empty/sparse pruning above — a lead naming a column that was
     dropped would leave every card headless, and the pruning is data-dependent
     so it cannot be checked by reading the call site. */
  const lead = cards
    ? (cols.find((c) => c.key === cardLead) || cols[0] || null)
    : null;
  const cellOf = (c, r) => (c.render ? c.render(r) : plainCell(c, r));
  const pairCell = ([A, B], r) => {
    const isLead = cards && (A === lead || B === lead);
    const inner = `<span class="tdp-a">${cellOf(A, r)}</span><span class="tdp-b">${cellOf(B, r)}</span>`;
    return `<td class="${['tdpair', A.num ? 'num' : '', (A.cellCls && A.cellCls(r)) || '',
      isLead ? 'cardlead' : ''].filter(Boolean).join(' ')}"${
      cards && !isLead ? ` data-label="${esc(`${A.label} · ${B.label}`)}"` : ''
    }>${cards && !isLead ? `<span class="cardval">${inner}</span>` : inner}</td>`;
  };
  const body = (list) => `<tbody>${list.map((r) => `${trOpen(r)}${units.map((u) => (u.length === 2
    ? pairCell(u, r) : u[0])).map((c) => (typeof c === 'string' ? c :
    /* `cellCls` lets a column give ONE cell a verdict — a completion rate below
       the threshold reads as bad in the cell rather than only in a tile far
       above the table. Returns a class name or nothing. */
    `<td class="${[c.num ? 'num' : '', (c.cellCls && c.cellCls(r)) || '',
      cards && c === lead ? 'cardlead' : ''].filter(Boolean).join(' ')}"${
      /* The heading travels WITH the cell rather than being restated in CSS,
         so a renamed column renames its own card label. Empty for the lead:
         it is the card's title and does not caption itself. */
      cards && c !== lead ? ` data-label="${esc(c.label)}"` : ''
    }>${cards && c !== lead
      /* THE VALUE GETS A REAL ELEMENT, and this one span is what lets a card
         put a label and its value on ONE LINE.
         ──────────────────────────────────────────────────────────────────
         A cell's content is whatever render() produced, and left bare in a
         flex row it is an ANONYMOUS flex item — which cannot be given
         min-width:0 and so refuses to shrink below its longest line. Measured
         at 390px: ten cells stuck out of their cards by up to 76px and the
         document went to a 419px sideways scroll. Stacking the label above the
         value avoided that and cost a line per field: cards came out 298–470px
         each and the page 26,559px on a phone, measured on production.

         A named span is a flex item like any other. It shrinks, it wraps
         inside its own track, and the field fits on one line. */
      ? `<span class="cardval">${c.render ? c.render(r) : plainCell(c, r)}</span>`
      : (c.render ? c.render(r) : plainCell(c, r))}</td>`))
    .join('')}</tr>`).join('')}</tbody>`;

  /* The caller's row-level handlers index into the array it passed, so the
     re-ordered array is written back onto the same reference rather than
     replaced — otherwise clicking row 1 of a re-sorted table opens row 1 of
     the original order. */
  const paint = () => {
    const list = order(rows.slice());
    rows.length = 0; rows.push(...list);
    t.innerHTML = head() + body(rows);
    /* Row handlers are re-bound on every paint and take the ROW, not an index
       into an array that has since been re-ordered. A table that opened the
       wrong driver after a sort would be worse than one that could not sort. */
    if (onRow) {
      t.querySelectorAll('tbody tr').forEach((tr, i) => {
        tr.style.cursor = 'pointer';
        tr.setAttribute('data-click', '');
        tr.onclick = (ev) => { if (!ev.target.closest('a')) onRow(rows[i], ev); };
      });
    }
    if (!sortable) return;
    t.querySelectorAll('thead button[data-sk]').forEach((b) => {
      b.onclick = () => {
        const k = b.dataset.sk;
        const c = byKey(k);
        active = active && active.key === k
          ? (active.dir === 'desc' ? { key: k, dir: 'asc' } : null)
          // A first click ranks the way the reader means: biggest first for a
          // number, A-Z for a name.
          : { key: k, dir: c && c.num ? 'desc' : 'asc' };
        writeSort(sortId, active?.key, active?.dir);
        paint();
        wrap.dispatchEvent(new CustomEvent('table:sorted', { bubbles: true, detail: { rows } }));
      };
    });
  };
  paint();
  wrap.append(t);
  if (dead.length || sparse.length) {
    /* One line per REASON, not per column.
       ───────────────────────────────────────────────────────────────────
       Four columns of the reconciliation table share one answer — the ledger
       does not go back that far — and printing it four times filled the
       bottom of the panel with the same sentence, which reads as four
       separate faults. Grouped by the sentence, with the columns named in
       front of it. */
    const byReason = new Map();
    const add = (label, reason, count) => {
      if (!byReason.has(reason)) byReason.set(reason, []);
      byReason.get(reason).push({ label, count });
    };
    dead.forEach((c) => add(c.label, c.absent, null));
    sparse.forEach(({ col, n }) => add(col.label, col.absent, n));

    const d = el('div', 'cap tabsent');
    d.innerHTML = [...byReason.entries()].map(([reason, cols]) => {
      const names = cols.map((c) => `<b>${esc(c.label)}</b>`).join(', ');
      /* A count belongs to one column, so it is only stated when the reason
         covers exactly one — "31 of 361 rows carry one" is meaningless spread
         across four different columns. */
      const carried = cols.length === 1 && cols[0].count != null
        ? ` — ${fmt(cols[0].count)} of ${fmt(rows.length)} rows carry one;`
        : ' —';
      return `<span>${names}${carried} ${esc(reason)}</span>`;
    }).join('');
    /* Appended to the PANEL, not to the scrolling box.
       Inside .tscroll it scrolled with the table: on a phone the reader saw a
       sentence starting halfway through — "rows carry one; the ledger only
       carries…" — with its own subject off the left edge. The note explains
       the table; it is not part of it. */
    notes.push(d);
  }
  if (sortable && capped) {
    notes.push(el('p', 'cap tsort-note',
      `Sorting re-orders the ${rows.length} rows on screen, not ${esc(capped)} — the rows that reach `
      + 'this page were chosen by the server before you got to choose the column.'));
  }
  /* The scroller holds the table; the notes sit OUTSIDE it, at panel width.
     Inside .tscroll they scrolled with the table, so on a phone the reader met
     a sentence beginning halfway through — "rows carry one; the ledger only
     carries…" — with its own subject off the left edge. A note explains the
     table; it is not part of it.

     Returned as one element either way, because two hundred call sites do
     `body.append(tableFrom(...))` and a fragment would break every one. */
  /* The scroller gets its own positioned box so the edge fades can be pinned
     over the TABLE and not over the notes underneath it. A pseudo-element on
     the scroller itself would scroll away with the content, which is exactly
     when it is needed. */
  const box = el('div', 'tsbox');
  box.append(wrap);
  const block = el('div', cards ? 'tblock tcards' : 'tblock');
  block.append(box, ...notes);
  scrollCue(box, wrap);
  return block;
}

/* A table that scrolls sideways has to say so.
   ─────────────────────────────────────────────────────────────────────────
   Measured on production, #reconcile at 1440px — a wide desktop, not a phone:
   the scroller is 1,088px and its table is 1,278, so 190px sits outside the
   panel and the last figure a reader can see is "+AED 41", cut mid-number. At
   1180px it is 449px, which is two whole columns. There was no fade, no
   shadow, no caption — nothing on screen said the table continued.

   This is the user's own report about Reconciliation ("doesn't have all data
   filled") in its second form. Pinning the identity column fixed WHICH ROW a
   figure belongs to; nothing had ever addressed whether the reader knows there
   are more figures to the right.

   Two cues, because they answer different questions. The fade says "there is
   more this way" and follows the scroll — it appears at whichever end has
   content beyond it and goes when you reach it. The caption NAMES the columns
   that start off screen, which is the part a fade cannot do: "Δ bank −
   expected" is a number somebody came to this page for, and a gradient does
   not tell them it exists.

   Both are recomputed on scroll and on resize, and both are silent when the
   table fits — which is most tables on most screens. */
function scrollCue(box, wrap) {
  const sync = () => {
    const over = wrap.scrollWidth - wrap.clientWidth;
    box.classList.toggle('cue-r', over > 2 && wrap.scrollLeft < over - 2);
    box.classList.toggle('cue-l', over > 2 && wrap.scrollLeft > 2);
  };
  wrap.addEventListener('scroll', sync, { passive: true });

  /* The caption is REMEASURED, not written once and left.
     ─────────────────────────────────────────────────────────────────────
     It used to be produced inside a single requestAnimationFrame and appended
     for good. The fade beside it was already recomputed on scroll and resize,
     so the two disagreed the moment a layout settled: on production #compare's
     By channel panel carried "Scroll the table sideways for one more column:
     Money" under a table measuring scrollWidth 660 against clientWidth 660 —
     nothing hidden, nothing to scroll, and a sentence telling the reader a
     figure they could see was out of reach. Any table can reach that state:
     a chart above it finishing its layout, a filter widening the grid, a
     window resized, a sibling panel collapsing.

     Recomputed on RESIZE but not on scroll, deliberately. The fades answer
     "is there more this way" and must follow the scroll position; the caption
     answers "which columns are not on screen", and rewriting its wording under
     the reader's finger as they drag is worse than leaving it. A scroll cannot
     change WHETHER the table overflows, only where you are within it. */
  let cue = null;
  const name = () => {
    if (!wrap.isConnected) return;
    const over = wrap.scrollWidth - wrap.clientWidth;
    /* Which columns are CUT, not which start off screen.
       ─────────────────────────────────────────────────────────────────────
       The first version tested the header's left edge, and on #reconcile at
       1440px that reported one hidden column when the screenshot plainly shows
       two: "Δ bank − expected" starts inside the panel and ends outside it, so
       the figure a reader sees is "+AED 41" — cut mid-number. A column whose
       value is clipped is a column you have to scroll for, whether or not its
       heading happens to fit. */
    const edge = wrap.getBoundingClientRect().right;
    const hidden = over > 2
      ? [...wrap.querySelectorAll('thead th')]
        .filter((th) => th.getBoundingClientRect().right > edge + 4)
        .map((th) => th.textContent.replace(/[↑↓▾▴]/g, '').trim())
        .filter(Boolean)
      : [];
    if (!hidden.length) { if (cue) { cue.remove(); cue = null; } return; }
    if (!cue) { cue = el('p', 'cap tcue'); box.parentElement?.append(cue); }
    cue.textContent = `Scroll the table sideways for ${hidden.length === 1 ? 'one more column' : `${hidden.length} more columns`}: ${hidden.join(', ')}.`;
  };

  /* ResizeObserver rather than a window resize listener: a table can start
     overflowing because a SIBLING changed — a panel gaining a chart, a filter
     narrowing the grid — with the window untouched. */
  if (typeof ResizeObserver === 'function') {
    new ResizeObserver(() => { sync(); name(); }).observe(wrap);
  }

  /* requestAnimationFrame because the element is not in the document yet at
     this point, so scrollWidth is 0 and every table would look like it fits. */
  requestAnimationFrame(() => { sync(); name(); });
}

/* There is no `drill()` any more.
   Every one of the eleven modals this app used to open has become a page with
   an address: an occupancy segment is #segment/<plate>/<started_at>, a heatmap
   cell is #slot/<dow>/<hour>, a day is #day/<date>. The modal was always the
   wrong container for this product — the things it opened are exactly the
   things somebody needs to send to somebody else, and a modal cannot be sent.

   The .modal CSS is deliberately left in app.css: it costs nothing and removing
   it is the kind of tidying that breaks a page nobody tested. */

/* A row of headline numbers. Values may carry a `sub` line and a `tone`
   (good / warn / serious / critical) that colours the number. */
/* Roughly what fits on one line of a 158px tile at the smallest size the
   clamp will go to. Past it the value wraps instead of being clipped: a figure
   cut off at the card edge is not a figure at all, and `overflow:hidden` on
   the tile means the reader does not even get an ellipsis to warn them.
   Measured against the values that overflowed — "12:00 AM – 11:57 PM" (19)
   and "+AED 37,286 · 150.9%" (20) — and against the ones the nowrap rule
   exists to protect, of which the longest is "AED 257,122" (11).

   It was 14, and the render audit found the value that sits exactly on the
   boundary: #compare's Distance tile reading "44 vs 6,454 km" — fourteen
   characters, so `> 14` was false, so no wrap, so clipped by five pixels at
   1500px with no ellipsis to say so. A threshold tuned to the character is a
   threshold that fails on the next character, and it fails INVISIBLY: the tile
   looks like a tile and the number in it is wrong.

   Twelve, because the class is not a punishment. `.long` lets a value wrap and
   drops the font a step; a value that fits still occupies one line, because
   `white-space:normal` breaks only where it must. Everything the nowrap rule
   was written for — "AED 257,122" at eleven — is still under it, and the two
   characters of margin are what stops the next boundary case from clipping. */
const KPI_ONE_LINE = 12;

/* A tile may name the SET behind its number.
   ─────────────────────────────────────────────────────────────────────────
   "33 insured and idle" is a true sentence nobody can act on: it is thirty-
   three named cars printed as a cardinality, and reaching them meant knowing
   which page listed them and how to filter it. A tile carrying `cohort` is a
   link to that list — the same rows, gathered with every other source that
   holds anything about them (see api/public/cohorts.js).

   Rendered as an <a> so it is a real destination: linkable, bookmarkable, and
   openable in a new tab, which a click handler on a div is not. */
/* ONE tile, and the only place a tile is built.
   ─────────────────────────────────────────────────────────────────────────
   There were eight more, written inline in app.js as template strings, and
   every one of them was missing the `long` measurement below — so a value over
   about twelve characters kept .kpi .n's white-space:nowrap inside a tile that
   is overflow:hidden and was simply CUT at the card edge, mid-number, with not
   even an ellipsis to say so. That defect has been found and fixed twice
   already on single tiles ("+AED 37,286 · 150.9%" on #reconcile, "0 stuck · 12
   dead" on the tracker page) and each fix repaired one copy of the markup.
   This is the copy that had to go.

   It also collapses two tone vocabularies. The inline tiles said ok / warn /
   err; kpiRow says t-good / t-warn / t-serious / t-critical, which is the
   four-step severity ramp the palette actually has. Both are accepted and both
   resolve to the ramp, so "err" now reaches --critical by the same route
   everything else does rather than through a parallel rule.

   `who` is opt-out because "Who exactly? →" is the right invitation on a tile
   that opens a cohort of PEOPLE and the wrong one on a tile that opens a
   filtered list of findings. */
const TONES = { ok: 'good', err: 'critical', good: 'good', warn: 'warn',
  serious: 'serious', critical: 'critical' };
export function kpiTile(k) {
  if (!k) return '';
  /* A GLANCE TILE IS THIS TILE (reskin STEP 3). glance() below sets `glance`
     on each item and this one function renders it, so the page contract's
     00 band cannot grow a second tile builder (test/kpi_one_tile.test.mjs).
     Everything it adds — the tile/t-* classes, a channel swatch, the reason
     in the value slot, a delta, a sparkline — is gated on that flag and
     sits on lines that already existed, so a tile built by kpiRow() renders
     byte for byte what it always did. */
  const g = k.glance === true;
  /* A figure that cannot be measured prints its REASON where the number was
     (plan §3 "Page contract": via na:'…', never a bare '—', never 0). */
  const na = g && k.na ? String(k.na) : null;
  /* Measured on the TEXT, so a value carrying markup is judged by what the
     reader actually sees rather than by the length of its span tags. */
  const plain = na ?? String(k.html ? k.html.replace(/<[^>]*>/g, '') : (k.value ?? '—'));
  const long = plain.trim().length > KPI_ONE_LINE ? ' long' : '';
  const to = k.to || (k.cohort ? href('cohort', k.cohort) : null);
  const tag = to ? 'a' : 'div';
  const attr = to ? ` href="${to}"` : '';
  const tone = TONES[k.tone] ? ` t-${TONES[k.tone]}` : '';
  /* See panel()'s `key`: a tile a test has to find needs a handle that is not
     its label, or the label can never be improved. */
  const kk = k.key ? ` data-kpi="${esc(k.key)}"` : '';
  const tile = g ? ` tile${k.hero ? ' is-hero' : ''}` : '';
  const sw = g && k.channel ? swatch(k.channel) : '';
  const value = na ? esc(na)
    : `${k.html || esc(k.value ?? '—')}${g && k.unit ? `<span class="t-u">${esc(k.unit)}</span>` : ''}`;
  return `
    <${tag} class="kpi${tile}${tone}${to ? ' clickable kpi-open' : ''}"${attr}${kk}>
      <div class="l${g ? ' t-l' : ''}">${sw}${esc(k.label)}</div>
      <div class="n${na ? '' : ' num'}${g ? ' t-v' : ''}${na ? ' t-na' : ''}${long}">${value}</div>${g ? glanceExtras(k) : ''}
      ${k.sub ? `<div class="s${g ? ' t-sub' : ''}">${esc(k.sub)}</div>` : ''}
      ${to && k.who !== false ? '<div class="kpi-who">Who exactly? →</div>' : ''}
    </${tag}>`;
}

/* The two slots a glance tile has and a kpiRow tile does not, in SPEC §1's
   order: label / value / DELTA / SPARKLINE / sub.
     delta  { value, invert, unit, of, kind, d, na } → delta() below, or a
            string of markup a caller already built with it.
     spark  an array of numbers (null = a GAP, SPEC §5) drawn by charts.js
            spark(); or a STRING, the reason there is no series — "Money in
            gets none, and its tile says why" (plan §4, #overview). */
function glanceExtras(k) {
  const d = k.delta == null ? ''
    : `<div class="t-d">${typeof k.delta === 'string' ? k.delta : delta(k.delta.value, k.delta)}</div>`;
  let sp = '';
  if (Array.isArray(k.spark)) {
    const ch = k.channel ? channelKey(k.channel) : null;
    /* `sparkTitle`: the line's own caption (api/public/history.js sparkNote —
       what it counts, over which span, how much is drawn and why the rest is
       not). The svg is aria-hidden, so without it a screen reader met a line
       with no words and a pointer met one with no explanation. */
    const cap = k.sparkTitle ? ` title="${esc(k.sparkTitle)}" role="img" aria-label="${esc(k.sparkTitle)}"` : '';
    sp = `<div class="t-s"${cap}>${spark(k.spark, { h: 30, fill: false, cls: 'tspark', dot: 'cap',
      tone: ch ? `var(--c-${ch})` : 'var(--ink)' }).outerHTML}</div>`;
  } else if (typeof k.spark === 'string' && k.spark) {
    sp = `<div class="t-s t-s-na">${esc(k.spark)}</div>`;
  }
  return d + sp;
}

/** The tiles of a row as one HTML string, for a caller that owns the host. */
export const kpiTiles = (items) => items.filter(Boolean).map(kpiTile).join('');

/* How many columns leave the fewest empty cells on the last row.
   ─────────────────────────────────────────────────────────────────────────
   The grid was `repeat(auto-fit, minmax(172px, 1fr))`, which on a 1,132px
   page is six columns whatever the tile count. The day page has eight tiles,
   so it drew six and then two, with four cells of nothing beside them — the
   single loudest thing on the page and the first thing anybody calls ugly.

   Auto-fit cannot know this: it packs as many as fit and stops. The count is
   known here, so the minimum track size becomes a SHARE of the row and
   auto-fit lands on the number we asked for — while still collapsing to fewer
   columns on a narrow screen, because the 172px floor wins there.

   Between four and six, because three columns of 370px tiles is not an
   improvement on a ragged row and seven is narrower than the figures inside
   them. Fewest orphans wins; a tie goes to the wider row, which keeps eight
   tiles at 4 + 4 and eleven at 6 + 5. */
export function kpiCols(n) {
  if (n <= 4) return Math.max(n, 1);
  let best = 6, bestGap = Infinity;
  for (let c = 4; c <= 6; c++) {
    const gap = (c - (n % c)) % c;
    if (gap < bestGap || (gap === bestGap && c > best)) { best = c; bestGap = gap; }
  }
  return best;
}

/* The same count, applied to a row somebody built with innerHTML.
   ─────────────────────────────────────────────────────────────────────────
   kpiRow() sets --kpi-n when it builds the row, which covers every caller
   that uses it. #insights does not: it writes `kh.innerHTML = […].map(kpiTile)`
   into a .kpis it made earlier, so its five tiles sat in a six-column grid
   with one empty cell. Rather than convert that call site and wait for the
   next one, the page sweeps for .kpis after every render — the same shape
   markTallTables() uses, and for the same reason: a rule that depends on how
   many children something has cannot live in the stylesheet. */
export function fitKpis(root) {
  if (!root || typeof root.querySelectorAll !== 'function') return;
  for (const k of root.querySelectorAll('.kpis')) {
    const n = k.children.length;
    if (n) k.style.setProperty('--kpi-n', String(kpiCols(n)));
  }
}

export function kpiRow(items) {
  const host = el('div', 'kpis');
  host.innerHTML = kpiTiles(items);
  /* Counted from what was RENDERED, not from `items`: kpiTiles drops the
     nulls callers pass for a tile that has nothing to say, and a column count
     derived from the list before that happens is a count of tiles that are
     not on the screen. */
  host.style.setProperty('--kpi-n', String(kpiCols(host.children.length)));
  return host;
}

/* Sub-navigation inside a detail page. Each tab is a real route, so a tab can
   be linked to, bookmarked and reloaded — the whole point of splitting the
   driver view into pages instead of stacking everything on one. */
export function tabBar(tabs, active, hrefFor) {
  const bar = el('div', 'tabs');
  tabs.forEach((t) => {
    const a = el('a', t.id === active ? 'on' : '', `${t.ic ? `<span class="ic">${t.ic}</span>` : ''}${esc(t.label)}`);
    a.href = hrefFor(t.id);
    bar.append(a);
  });
  return bar;
}

/* Every drill-down in this app used to end at a table of names that were not
   links: you could find the driver responsible for something and then have no
   way to open them. `entity` makes any cell that names a driver, a vehicle or a
   property a real address, so a finding always leads somewhere. */
export const entity = (view, id, text) => (id
  ? `<a class="ent" href="${href(view, id)}">${esc(text ?? id)}</a>`
  : `<span class="ent-off">${esc(text ?? '—')}</span>`);

/* The people who held a vehicle on the day a vehicle-level fact happened.
   ─────────────────────────────────────────────────────────────────────────
   Every table that names a plate can name them: an unauthorised journey, a
   harsh-braking count, a document expiring, a car that moved with no booking.
   A plate on its own is not actionable — somebody has to be rung.

   Takes the {name, id} pairs the endpoint returns and falls back to splitting
   the comma-joined names when only those are present, so an endpoint that has
   not been given the pairs yet still reads rather than showing a blank. Every
   name is rendered through entity(), so a handover day makes BOTH people
   openable and a person with no id degrades to plain text rather than to a
   broken link. */
export const custody = (r, { title = null, hrefFor = null } = {}) => {
  const refs = r.driver_refs || (r.drivers
    ? String(r.drivers).split(',').map((x) => ({ name: x.trim(), id: null })) : []);
  if (!refs.length) return '<span class="dim">unknown</span>';
  const names = refs.map((d) => entity('driver', d.id, d.name)).join(', ');
  return hrefFor
    ? `${names} <a class="dim" title="${esc(title || '')}" href="${hrefFor(refs[0])}">⌕</a>`
    : names;
};

/* The same custodians, as plain text, for a surface that cannot take markup.
   ─────────────────────────────────────────────────────────────────────────
   The phone's #unauthorized list read `r.driver_name`, a field /api/segments
   has never returned — it answers `drivers` (comma-joined) and `driver_refs`
   (name and id pairs), which is what the desktop column above reads. So every
   row on the phone said "no driver", including the ones naming two custodians:
   measured on production 2026-09-03, L63960 on 2 Sept was held by Roy
   Vellespen Ocdol and L45243 by two people, and the phone printed "no driver"
   against all three.

   And "no driver" was the wrong words even where the field really is null. An
   unauthorised journey is a car that MOVED with nobody accounted for; saying
   "no driver" reads as "nobody drove it", which is the opposite claim. The
   desktop's custody() prints "unknown" for that case and the column is headed
   "Driver that day" rather than "Driver", because whoever held the vehicle
   that day is not the same assertion as whoever was at the wheel. This keeps
   both: the same source fields, the same hedge, one definition. */
/* How an unexplained journey's driver was named (api/unauthorized_routes.js
   attribution tiers). Used by ./segments.js and the phone's Today. */
export const TIER_LABEL = {
  bracketed: 'Named by time',
  last_trip: 'Last Uber trip on the car',
  sole_custodian: 'Only custodian that day',
  ambiguous: 'More than one candidate',
  unknown: 'Nobody can be named',
};
/* Room for four words in a table cell, and the cell has a name beside it. */
export const TIER_SHORT = { bracketed: 'by time', last_trip: 'last trip on the car',
  sole_custodian: 'only custodian', ambiguous: 'one of several', unknown: 'nobody' };

export const custodyText = (r, { max = 1 } = {}) => {
  const refs = r?.driver_refs || (r?.drivers
    ? String(r.drivers).split(',').map((x) => ({ name: x.trim() })) : []);
  const names = refs.map((d) => d && d.name).filter(Boolean);
  if (!names.length) return 'custodian unknown';
  /* A handover day names two people and a phone row has space for one. The
     count is kept rather than dropped, because "+1" is the difference between
     one person to ring and a question about which of two. */
  const shown = names.slice(0, max).join(', ');
  return names.length > max ? `${shown} +${names.length - max}` : shown;
};

/* The custodian as of the most recent day we hold custody for, for facts that
   are not about a particular day — a document expiring next month, a car that
   has not earned all quarter. The day is shown because "held by Kashif" means
   something different if it is drawn from yesterday or from eleven weeks ago,
   and hiding that invites somebody to ring the wrong person. */
export const custodyAsOf = (ref) => (ref && ref.name
  /* Anchored at midday: a bare YYYY-MM-DD parses as UTC midnight, which renders
     as the previous day for any viewer west of Greenwich.

     The day is sliced to ten characters first, because callers hand this
     whatever the endpoint gave them and half of them send a full ISO timestamp
     — appending "T12:00:00" to "2026-04-03T00:00:00.000Z" produced an
     unparseable string, so a real custody date rendered as "as of —". */
  ? `${entity('driver', ref.id, ref.name)}<span class="dim"> as of `
    + `${ref.day ? dayStr(`${String(ref.day).slice(0, 10)}T12:00:00`) : 'an unrecorded day'}</span>`
  : '<span class="dim">nobody on record</span>');

/* `title` is optional and rarely the right answer — a fact a reader has to
   hover to find is a fact most readers never see. It is here for the case
   where the pill's TONE is the claim and the tone needs its reason: a delta
   shown grey because the provider will no longer answer about half the month
   would otherwise look like a delta nobody bothered to colour. */
export const pill = (text, tone, title = null) => `<span class="pill${tone ? ` ${tone}` : ''}"${
  title ? ` title="${esc(title)}"` : ''}>${esc(text)}</span>`;

/* THE WORD FOR MONEY COUNTED ON FARES, NOW THAT UBER'S IS NOT GROSS
   (FIX-STATUS UNS, review of 2026-12-18).
   ─────────────────────────────────────────────────────────────────────────
   api/income_sql.js chooseBasis counts an Uber channel on its fares only
   where Uber filed no statement — every window before 9 February 2026 — and
   since UNS at those fares LESS Uber's own fee on each trip (faresMoney):
   October 2025's Uber row is AED 1,279,080 on production, not the riders'
   1,705,648. The API rows say so (basis_note); four places on the pages did
   not, because they named a fare-basis figure from its basis alone: the
   Revenue page's Per km ("gross fare"), the Economics channel pill ("gross
   fare"), and the Vehicles page's money tile and fare-only scatter ("a
   rider's charge, not what the fleet kept", "a rider's fare before
   commission") — on every window of that era, over a figure that is no
   longer what the riders were charged.

   A channel row (/api/revenue, /api/economics/assets by_platform) carries
   Uber's fee as `uber_fees`, set only where it was taken off; a car row
   (/api/vehicles/directory) carries `fares_uber_fee`, the fee taken off its
   Fares figure. Any other channel's fare is still the gross a rider paid. */
export const uberNetOnFares = (r) => r?.platform === 'uber' && r?.uber_fees != null;
export const fareMoneyWord = (r) => (uberNetOnFares(r) ? 'fares less Uber\u2019s fee' : 'gross fare');
export const carFaresNetOfUberFee = (rows) => (rows || [])
  .some((r) => Number(r?.revenue) > 0 && r?.fares_uber_fee != null);
/* And the fares half of a Money in / Net earnings / Accounted tile
   (api/income_sql.js fleetIncome accounted_fares), whose Uber part is its
   fares less Uber's fee wherever accounted_fares_uber_fee is set. */
export const inFaresWord = (k) => (k?.accounted_fares_uber_fee != null
  ? 'in fares (Uber\u2019s less Uber\u2019s own fee)' : 'in fares');

/* A CHANNEL CHIP — the platform pill under the page contract.
   ─────────────────────────────────────────────────────────────────────────
   docs/UI-REDESIGN-PLAN.md §3 Components: ".pill.plat becomes a channel chip
   with a swatch, which needs the channel key: a new chanChip(key, label)".
   It never existed, so arkiv.css drew every `pill(…, 'plat')` as a neutral
   chip — "it has no channel key to paint" — and a driver on Uber and Bolt
   carried two identical grey lozenges in the header, told apart only by the
   word. HANDOFF §4.5 lists it as not built.

   chanChip(key, { label, title, tone, href }):
     · key   — the channel's name as a row carries it ('uber', 'hotel', …).
               tokens.js channelKey() resolves it; a name that is not one of
               the six (a fleet id, a fuel type) gets NO swatch rather than a
               borrowed one (SPEC L1: a mislabelled feed must look
               unidentified), and the chip is the neutral pill it always was.
     · label — the words on the chip; sourceLabel(key) when not given. Text
               stays ink: the identity sits BESIDE the word, as the swatch
               (SPEC L5.6: text never wears a channel colour).
     · title, tone, href — exactly what the caller's old pill carried, so the
               old skin's markup is unchanged byte for byte: `tone` is the
               class the old pill wore ('plat' by default; the driver
               header's account pills wear it only on the account the
               address named), and `href` makes it the <a class="pill plat">
               the HR roster draws.
   Under the old skin (contract() false) this IS that old pill — the Classic
   skin is held byte-frozen (test/arkiv_classic_frozen.test.mjs). Under the
   contract it is `pill plat chan` with the swatch first and data-ch naming
   the channel, and arkiv.css sizes the swatch for the chip. The phone gets it
   wherever it draws a desktop module (m/screens.js fallback() renders the
   driver and vehicle tabs, m/app.js PAGES the account, access and fleet-name
   pages): arkiv.css is loaded on both builds, so the token is the same. */
export const chanChip = (key, { label = null, title = null, tone = 'plat', href: to = null } = {}) => {
  const text = label ?? sourceLabel(key);
  const k = contract() ? channelKey(String(key ?? '')) : null;
  const cls = k ? 'pill plat chan' : `pill${tone ? ` ${tone}` : ''}`;
  const attrs = `${to ? ` href="${esc(to)}"` : ''}${title ? ` title="${esc(title)}"` : ''}${k ? ` data-ch="${k}"` : ''}`;
  const tag = to ? 'a' : 'span';
  return `<${tag} class="${cls}"${attrs}>${k ? swatch(key) : ''}${esc(text)}</${tag}>`;
};

/* Every time and date in this product is Dubai time, stated explicitly.
   ─────────────────────────────────────────────────────────────────────────
   The API computes its calendar keys in Asia/Dubai — local_day, local_hour,
   local_dow, the custody day, the whole demand heatmap. These formatters
   rendered in the VIEWER's zone, so the two disagreed on the same screen: for
   anyone outside the Gulf, a segment starting at 17:00 Dubai printed as 13:00
   beside an hour-of-day chart whose peak was at 17. A driver's shift read
   "03:00 – 15:00" for a day the fleet worked 07:00 – 19:00, and a booking
   after midnight Dubai landed on the previous date — the exact off-by-one the
   SQL side was fixed for.

   The fleet operates in one city. Its clock is that city's clock, wherever the
   person reading this happens to be. */
export { TZ, TZ_LABEL, dubaiDay };

const asDate = (v) => {
  if (v == null || v === '') return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d;
};
// The Dubai calendar year of an instant, and of right now.
const yearOf = (d) => d.toLocaleDateString('en-CA', { year: 'numeric', timeZone: TZ });
const thisYear = () => yearOf(new Date());

export const dateStr = (v) => {
  const d = asDate(v);
  return d ? d.toLocaleDateString(undefined,
    { day: 'numeric', month: 'short', year: 'numeric', timeZone: TZ }) : '—';
};
/* Year-aware, because this product offers a twelve-month window.
   ─────────────────────────────────────────────────────────────────────────
   "21 Oct" and "21 Aug" sat side by side with nothing to say which year, so a
   driver who last drove ten months ago read as current, a 2027 registration
   expiry read as June just gone, and the Revenue footer printed
   "Window Aug 25 – Aug 25" for a range covering an entire year. The year is
   added only when the date falls outside the current Dubai year, so the
   common case — a date inside the window you are looking at — stays short. */
export const dayStr = (v) => {
  const d = asDate(v);
  if (!d) return '—';
  // Both branches state the zone, rather than mutating one options object:
  // every formatter in this file names timeZone inside its own call, which is
  // what test/timezone.test.mjs reads to prove none is left on the viewer's
  // clock. A zone set a line earlier is invisible to that check and to a
  // reader skimming for it.
  return yearOf(d) === thisYear()
    ? d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', timeZone: TZ })
    : d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric', timeZone: TZ });
};
/* 24-hour, explicitly.
   ─────────────────────────────────────────────────────────────────────────
   Left to the viewer's locale this rendered "12:00 AM" on an en-US browser —
   eight characters where "00:00" is five, which is what overflowed the
   "First / last booking" tile on #day by 31px and clipped it. It was also the
   only 12-hour clock in the product: the demand axis, the shift bars, the
   compare page and every hour label are 24-hour, so one tile disagreed with
   every chart beside it about what time a shift started. */
export const timeStr = (v) => {
  const d = asDate(v);
  return d ? d.toLocaleTimeString('en-GB',
    { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: TZ }) : '—';
};
export const dtStr = (v) => (asDate(v) ? `${dayStr(v)} ${timeStr(v)}` : '—');

/* A source's name as a person writes it. These are database keys — `fms`,
   `cabman` — and they were rendered raw as panel HEADINGS on the two pages an
   operator opens to ask which collector is broken. */
/* A NUMBER A HANDSET WILL ACTUALLY DIAL.
   ──────────────────────────────────────────────────────────────────────────
   Five tel: links in this product handed the stored string straight to the
   href, and the stored string is not one shape. src/identity_link.js:72 records
   why: "The two channels write the same handset differently — the hotel feed
   as 971558089547 and Uber as +971558089547 — and a fleet's roster also
   carries 00971… and 0558089547 for the same line." Measured on the Online
   time page 2026-09-09, both spellings are live in the same column, three rows
   apart.

   Without the plus a phone dials it as a LOCAL number. On the one page whose
   whole purpose is that an operations person taps a row and reaches a driver,
   a third of the taps would have failed silently — the dialler opens, the call
   does not connect, and nobody reads that as a data problem.

   The country code is only assumed where the number cannot be anything else: a
   UAE national number (0 then 9 digits) or a bare 9-digit mobile starting 5.
   Anything else keeps its digits and is returned WITHOUT a plus rather than
   being guessed into +971 — a wrong country code dials a stranger. */
export const dialable = (raw) => {
  const t = String(raw ?? '').trim();
  if (!t) return null;
  const plus = t.startsWith('+');
  const d = t.replace(/\D/g, '');
  if (!d) return null;
  if (plus) return `+${d}`;
  if (d.startsWith('00')) return `+${d.slice(2)}`;
  if (d.startsWith('971')) return `+${d}`;
  if (/^0[0-9]{9}$/.test(d)) return `+971${d.slice(1)}`;
  if (/^5[0-9]{8}$/.test(d)) return `+971${d}`;
  return d;
};

export const SOURCE_LABEL = {
  uber: 'Uber', yango: 'Yango', bolt: 'Bolt', hotel: 'Hotel', fms: 'FMS telematics',
  cabman: 'CABMAN',
  /* PowerDrive's charging collector (src/sources/yocharge.js, 2026-11-03):
     its runs and its key's state arrive under the YoCharge platform's name. */
  yocharge: 'PowerDrive charging',
  /* The fleets are NOT here: they are named by the platforms (fleetLabel in
     access.js, from /api/auth/me), and sourceLabel() falls back to that. */
  /* A collector /api/status reports and this map had no entry for, so
     sourceLabel() fell through to the database key and "uber_fleet · Ecosine"
     was printed at a reader — in the Settings collection-debt sentence and in
     the #sources Source column. */
  uber_fleet: 'Uber fleet',
  /* Uber's live per-trip money feed (src/sources/uber_transactions.js,
     2026-11-12), named so its runs never reach a reader as the database key. */
  uber_transactions: 'Uber live money',
  /* Flights landing at DXB and DWC from the OpenSky Network
     (src/sources/flights.js, 2026-11-16): its arrivals and live runs. */
  opensky: 'OpenSky flights',
};
/* One threshold for "how did this go", used by every surface that judges it.
   ─────────────────────────────────────────────────────────────────────────
   The driver page's Completion TILE has judged at 95 and 85 since it was
   written; the drivers DIRECTORY prints the same measure as a bare percentage
   with no verdict at all, so a reader scanning 434 rows for the people who
   need a conversation has nothing to scan for. Two surfaces, one measure, and
   only one of them had an opinion.

   Stated once here. A rate nobody measured has no verdict — an absent figure
   must not be painted as a bad one. */
export const completionTone = (v) => (v == null || v === '' || !Number.isFinite(Number(v))
  ? null : Number(v) >= 95 ? 'good' : Number(v) >= 85 ? 'warn' : 'critical');

/* A source's own colour, as a token.
   ─────────────────────────────────────────────────────────────────────────
   Beside SOURCE_LABEL because they answer the same question about the same
   keys and drifting apart would mean a chart drawing Yango in Bolt's green.
   The values live in app.css so all three theme states resolve; this map only
   says which key takes which token.

   The token is --c-<channel>, the Arkiv name, built from tokens.js's
   CHANNEL_ORDER so the six channels are listed in one place (SPEC L5.1).
   The old skin aliases each --c-* to its own --ch-* (app.css :root), so this
   paints exactly what --ch-* painted until the skin flips, and the generated
   :root[data-skin="arkiv"] block repaints it after. Plan §3, STEP 0.

   Returns null for anything unmapped, and every caller falls through to the
   categorical palette on null — a channel nobody has assigned a colour is
   better drawn in a neutral series colour than in a guess at a brand. The
   plan had STEP 2 return '--grey' here; that would repaint the old skin, so
   STEP 2 turned the null into grey where it lands instead: charts.js byName()
   paints it --chan-none, which only arkiv.css declares (grey), falling back
   to the slot the old skin always painted. */
export const SOURCE_TOKEN = Object.freeze(Object.fromEntries([
  ...CHANNEL_ORDER.map((k) => [k, `--c-${k}`]),
  ['uber_fleet', '--c-uber'],
  ['uber_transactions', '--c-uber'],
]));
export const sourceToken = (s) => SOURCE_TOKEN[String(s || '').toLowerCase()] || null;

/* An enum value written for a person. The rule engine stores `critical`,
   `compliance`, `vehicle`; printed as a tile's value they are the largest text
   on the page and were lowercase with underscores in them. */
export const sentence = (v) => {
  const t = String(v ?? '').trim().replace(/_/g, ' ');
  return t ? t.charAt(0).toUpperCase() + t.slice(1) : '—';
};

export const sourceLabel = (s) => SOURCE_LABEL[String(s || '').toLowerCase()]
  || (isFleetId(s) ? fleetLabel(s) : String(s || '—'));

/* ── which seat-sensor provider an occupancy segment came from ─────────────
   Since the operator's rulings of 2026-09-23 a segment has one of three
   sources (occupancy_segment.source, sql/schema_v85.sql), and every page that
   shows one says which, in the operator's words. The API sends `source_label`
   beside `source`; this map is the fallback for a response cached before it
   did, and a row carrying neither says so rather than guessing a provider. */
export const SEG_SOURCES = ['cabman', 'fms_live', 'fms_trip'];
export const SEG_SOURCE_LABEL = {
  cabman: 'CABMAN DT', fms_live: 'FMS live seat count', fms_trip: 'FMS trip seat count',
};
export const segSourceLabel = (r) => r?.source_label || SEG_SOURCE_LABEL[r?.source]
  || (r?.source ? String(r.source) : 'provider not recorded');

/* Each provider's own figure on one line, for the place a combined total is
   shown. `bySource` is the API's {cabman: {...}, fms_live: {...}, fms_trip:
   {...}}; a provider that produced nothing carries a null figure and an
   `absent` reason, and prints as "no evidence" with that reason as its title —
   never as 0. Returns HTML. */
export const bySourceLine = (bySource, key = 'unauthorized', unit = '') => SEG_SOURCES
  .filter((s) => bySource && bySource[s])
  .map((s) => {
    const e = bySource[s];
    // A provider that produced nothing has no figure of ANY kind here — its
    // zero segments are an absence with a reason, not a measured nothing.
    const v = e.absent ? null : e[key];
    return v == null
      ? `<span class="ent-off" title="${esc(e.absent || 'no segment from this provider')}">`
        + `${esc(e.label || SEG_SOURCE_LABEL[s])} — no evidence</span>`
      : `${esc(e.label || SEG_SOURCE_LABEL[s])} ${fmt(v)}${unit}`;
  }).join(' · ');

/* ── what a page was built from ───────────────────────────────────────────
   Audited across production, several pages showed money and counts with
   nothing on them naming which feeds those numbers came from. On a fleet that
   is 93% one channel, that matters in both directions: a reader assumes a
   figure covers everything when it covers Uber alone, and assumes a thin
   number is a bad week when it is a channel that stopped reporting.

   So a page can state its own provenance, from the same /api/platforms the
   Data sources page reads — the bookings each channel actually contributed to
   THIS window, and any channel that contributed none. A channel that is
   configured and silent is the important half: it is the difference between
   "Yango is tiny" and "Yango has not answered since the 26th".

   `only` narrows it to the channels a page genuinely draws on — the safety
   page is telematics and nothing else, and listing Uber under it would be a
   worse lie than saying nothing. */
export function sourceLine(platforms = [], { only = null, fleet = null, note = null,
  whole = false } = {}) {
  /* /api/platforms answers the whole catalogue whatever the request carries —
     it is the collector's inventory, not a windowed aggregate — so the page's
     own channel and fleet filters have to be applied here. Without it,
     #overview?platform=hotel rendered "Built from Uber 11,724 · Hotel 877"
     under a page showing 877 hotel bookings and nothing else: the exact claim
     this line exists to stop anyone making. */
  const rows = (Array.isArray(platforms) ? platforms : [])
    .filter((r) => !only || only.includes(String(r.platform || '').toLowerCase()))
    .filter((r) => !fleet || String(r.fleet_id || '').toLowerCase() === String(fleet).toLowerCase()
      /* A provider with no fleet of its own — Bolt — belongs to whichever
         fleet is being viewed rather than to neither. */
      || !r.fleet_id);
  if (!rows.length) return null;

  /* One entry per CHANNEL, with the fleets folded in: two Uber rows are two
     businesses on one provider, and a reader counting sources should see one
     Uber, not two. */
  const byPlatform = new Map();
  for (const r of rows) {
    const key = String(r.platform || '').toLowerCase();
    const cur = byPlatform.get(key) || { n: 0, rows: 0, bad: [], fleets: 0 };
    /* A page that hides the range selector is not answering about a window,
       and quoting `window_bookings` under it would attribute its numbers to a
       span it does not use. Those pages get the whole record instead. */
    cur.n += Number((whole ? r.bookings : r.window_bookings) || 0);
    cur.rows += Number(r.rows_seen || 0);
    cur.fleets += 1;
    if (r.collection_status && r.collection_status !== 'ok') {
      /* Bolt carries no fleet_id, and the placeholder rendered as the literal
         word — "Bolt (fleet: partial)". A provider with one row says only what
         is wrong with it. */
      cur.bad.push(r.fleet_id ? `${sourceLabel(r.fleet_id)}: ${r.collection_status}`
        : String(r.collection_status));
    }
    byPlatform.set(key, cur);
  }
  const live = [...byPlatform.entries()].filter(([, v]) => v.n > 0)
    .sort((a, b) => b[1].n - a[1].n);
  /* "Contributed nothing" was wrong about the telematics feed, which
     contributes 30,176 rows and zero BOOKINGS — it watches cars move, it does
     not sell rides. Reported as silent it looked like a dead collector, which
     is the opposite of what it is. A channel with rows and no bookings is
     doing its job; a channel with neither is not. */
  const noBookings = [...byPlatform.entries()].filter(([, v]) => v.n === 0 && v.rows > 0);
  const silent = [...byPlatform.entries()].filter(([, v]) => v.n === 0 && v.rows === 0);

  const el2 = el('p', 'cap srcline');
  const parts = [];
  if (live.length) {
    parts.push(`Built from ${whole ? 'the whole record — ' : ''}` + live
      .map(([k, v]) => `${esc(sourceLabel(k))} ${fmtInt(v.n)}`).join(' · '));
  }
  if (noBookings.length) {
    parts.push(`${noBookings.map(([k, v]) => `${esc(sourceLabel(k))} ${fmtInt(v.rows)}`).join(' · ')} `
      + 'in journeys rather than bookings — these feeds watch the cars, they do not sell rides');
  }
  if (silent.length) {
    /* Named, not omitted, and named WITH its collection state. A channel with
       nothing at all is either a market this fleet does not work or a
       collector that has stopped, and the page cannot tell which — but leaving
       it out lets the reader assume the first, and separating the state into
       its own clause said "Bolt contributed nothing. Bolt (partial)." */
    parts.push(`${silent.map(([k, v]) => esc(sourceLabel(k))
      + (v.bad.length ? ` (last run ${esc(v.bad.join(', '))})` : '')).join(' and ')} `
      + `contributed nothing ${whole ? 'on record' : 'to this window'}`);
  }
  /* A channel already named as silent does not need naming again for its
     collection state — "Bolt contributed nothing to this window. Bolt
     (partial)." was two sentences about one fact. Where it is the ONLY thing
     on the line, the two are merged; otherwise the states are listed apart
     from the counts, which is where a reader looks for them. */
  const silentKeys = new Set(silent.map(([k]) => k));
  const broken = [...byPlatform.entries()].filter(([, v]) => v.bad.length);
  const brokenElsewhere = broken.filter(([k]) => !silentKeys.has(k));
  if (brokenElsewhere.length) {
    parts.push(`${brokenElsewhere.map(([k, v]) => `${esc(sourceLabel(k))} (${esc(v.bad.join(', '))})`).join('; ')}`);
  }
  el2.innerHTML = parts.join('. ') + (note ? `. ${esc(note)}` : '') + '.';
  return el2;
}

/* Digits with separators, without importing charts.js into ui.js — sourceLine
   is the only thing here that needs one. */
const fmtInt = (v) => (Number.isFinite(+v) ? (+v).toLocaleString('en-US') : '—');

/* A product tier as a person reads it.
   ─────────────────────────────────────────────────────────────────────────
   These are column HEADINGS built from whatever the channels call their
   products, and the channels do not agree on a convention: Uber sends
   "Comfort" and "Black", the hotel channel sends "drop_off" and
   "pick_and_drop". So the tier table on #vehicles read
   "Electric · UberX · Comfort · Black · pick_and_drop · drop_off" — four
   product names and two database enum values, side by side, in the header row.

   Only the raw shape is touched: a value already written for a reader keeps
   its own capitalisation, because "UberX" is not "Uberx" and re-casing it
   would be the same class of mistake in the other direction. */
export const tierLabel = (t) => {
  const s = String(t ?? '').trim();
  if (!s) return '—';
  if (!/^[a-z0-9]+(_[a-z0-9]+)+$/.test(s)) return s;      // already human, or a proper name
  return s.split('_').map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
};

/* A payment route, named the way the product names it everywhere else.
   ─────────────────────────────────────────────────────────────────────────
   The day page charted `off_platform`, `on_account` and `complimentary` as
   the database spells them, beside "card" and "cash" in lower case — six
   plain words and two enum values in the same eight-row chart. Every other
   page that shows these routes writes them out; this is that vocabulary in
   one place so the pages cannot drift apart again.

   The fold from a PROVIDER's word ("braintree", "room-charge", "posted-for-
   salary") to one of these classes happens on the server and in app.js's own
   CLASS map. This is the last step only: class to English. Anything not in
   the table falls through to tierLabel, which turns an unknown snake_case
   enum into words rather than printing it raw. */
export const PAY_ROUTE = {
  card: 'Card', wallet: 'Wallet', cash: 'Cash',
  on_account: 'On account', salary: 'Salary deduction',
  off_platform: 'Settled off-platform', adjustment: 'Adjustment',
  complimentary: 'Complimentary', unknown: 'Route not reported',
};
export const payRoute = (c) => PAY_ROUTE[String(c ?? '').trim().toLowerCase()] || tierLabel(c);

/* "yango is missing 1 days" and "1 have no record of ever being requested".
   Takes the count so the caller cannot forget to look at it. */
/* Irregular plurals the product actually uses. A caller passing an explicit
   `many` still wins; this is for the ones that reach the page through a `noun`
   option nobody thinks about at the call site — #cohort/roster-blocked offered
   to "Show the other 18 persons", because foldRows takes noun:'person' and the
   default plural is the word plus an s. */
const IRREGULAR = { person: 'people', company: 'companies', day: 'days' };
export const plural = (n, one, many) => (Math.abs(Number(n)) === 1
  ? one
  : (many ?? IRREGULAR[one] ?? `${one}s`));
export const countOf = (n, one, many) => `${fmt(n)} ${plural(n, one, many)}`;

/* A tracker fix, and the two columns that only make sense together.
   ─────────────────────────────────────────────────────────────────────────
   bin/render-audit.mjs: "Speed is empty in 33 of 40 rows" on a vehicle's
   movement tab. Measured over 2,633 fixes on one plate, FMS reports a speed
   for every Moving fix and none for any Idle or Stopped one, without a single
   exception — so the column is not sparse, it is a moving-only measurement on
   a vehicle that spends most of its time still.

   The word that says which has been in the payload all along and three of the
   four fix tables threw it away. These are shared because those three tables
   live in three modules, and a fourth copy of the sentence is a fourth chance
   for one of them to say something different about the same feed. */
export const trackerState = { label: 'State', key: 'status',
  render: (r) => (r.status
    ? `<span class="tag ${/mov/i.test(r.status) ? 'ok' : 'dim'}">${esc(r.status)}</span>`
    : '<span class="ent-off" title="this feed sends no state word with a fix">—</span>') };

export const trackerSpeed = { label: 'Speed', key: 'speed', num: true,
  /* And when EVERY fix is a stationary one the column has nothing to say at
     all, so it prunes itself and says this instead — stillNote() deliberately
     stays quiet there, because a sentence about some of the rows would be
     wrong about all of them. Without the two halves the column rendered forty
     dashes on a parked car and bin/render-audit.mjs read it as dead, which is
     what a reader would have read it as too. */
  absent: 'no fix in this table was taken while the vehicle was moving, and this tracker reports '
    + 'a speed only when it is — the State column beside it is what these fixes have to say',
  render: (r) => (r.speed != null ? `${fmt(r.speed)} km/h`
    : `<span class="ent-off" title="this tracker reports a speed only while the vehicle is moving${
      r.status ? `; this fix is ${esc(String(r.status).toLowerCase())}` : ''}">—</span>`) };

/** The sentence under such a table, or null when there is nothing to explain —
    every fix moving, or none of them. */
export const stillNote = (rows) => {
  const still = (rows || []).filter((r) => r.speed == null);
  if (!still.length || still.length === rows.length) return null;
  const words = [...new Set(still.map((r) => String(r.status || '').toLowerCase()).filter(Boolean))];
  return el('p', 'cap',
    `Speed is empty on ${fmt(still.length)} of these ${countOf(rows.length, 'fix', 'fixes')}: this `
    + 'tracker reports a speed only while the vehicle is moving'
    + (words.length ? `, and those fixes are ${words.join(' or ')}` : '')
    + '. A dash there is a stationary car, not a reading that went missing — the State column '
    + 'beside it says which.');
};

/* A list column that may arrive either way.
   Several endpoints return a set of names as a comma-joined STRING —
   `unavailable_sources: "bolt, yango"`, `channels_checked: "uber,yango,hotel"` —
   and others return a real array for the same idea. Calling .join on the
   string form throws and takes the whole view with it. */
/* "A, B and C" — never "A and B and C", which is what join(' and ') produces
   the moment a list has three items in it. A verdict that reads like a machine
   wrote it is a verdict a reader trusts less. */
export const andList = (a) => {
  const x = (a || []).filter(Boolean).map(String);
  return x.length <= 1 ? (x[0] || '')
    : `${x.slice(0, -1).join(', ')} and ${x[x.length - 1]}`;
};

export const asList = (v) => (Array.isArray(v) ? v.filter(Boolean)
  : (v == null || v === '' ? [] : String(v).split(',').map((s) => s.trim()).filter(Boolean)));

/* A trip's timestamp, as a door into the telemetry behind it: the link opens
   the vehicle's movement replay preselected to that trip's Dubai day. Every
   table that lists trips renders its time through this, so "what actually
   happened on that ride" is one click from any number that mentions it. No
   plate — a hotel booking before dispatch, an unmatched statement line — and
   it degrades to the plain timestamp rather than a link to nowhere. */
/* The day rides in href()'s own query string rather than being concatenated
   after it. Appended, an address already carrying a window came out as
   `…/movement?days=365?day=2026-08-25`: URLSearchParams reads one key `days`
   whose value is "365?day=2026-08-25", so the window silently fell back to 30
   and the `day` was never parsed at all — every trip clicked from a non-default
   window opened the newest replayable day instead of the trip's own. */
export const tripTime = (plate, at) => {
  const day = plate && at ? dubaiDay(at) : null;
  return day
    ? `<a class="lnk" href="${href('vehicle', plate, 'movement', { day })}" `
      + `title="Replay ${esc(plate)} on this day">${esc(dtStr(at))}</a>`
    : esc(dtStr(at));
};


// 7.5 → "07:30", which reads as a clock time rather than a decimal
export const hourStr = (h) => {
  const n = Number(h);
  if (h == null || h === '' || !Number.isFinite(n)) return '—';
  // Rounding minutes independently of hours produced "23:60" and "06:60".
  const total = Math.round(n * 60);
  const hh = ((Math.floor(total / 60) % 24) + 24) % 24, mm = ((total % 60) + 60) % 60;
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
};
/* ── why a column is mostly dashes, said once ──────────────────────────────
   These are the `absent` sentences for the three gaps that recur across the
   whole product. They lived in driver.js, where four tables used them, and
   nine more tables in five other files rendered the SAME columns with no
   explanation at all — a Fares column empty in 330 of 361 rows on #drivers,
   251 of 280 on #roster, 391 of 400 on a vehicle's trips.

   That column is the user's own report: "drivers are not showing fares
   either". They were not, they cannot, and nothing on the page said so —
   which reads as a broken page rather than as a fact about Uber's export.
   Shared here so the sentence is the same wherever the gap is. */
/* Rewritten for the same reason as UBER_HOURS below: the sentence outlived
   the thing it described. It used to end "so a fare exists only on the hotel
   and Yango rows", which was true of the trip export and is no longer true of
   the record. REPORT_TYPE_PAYMENTS_ORDER prices every ride, the collector
   walks it a week at a time, and Uber rows carry fares behind it.

   What is still true is narrower, and it is what a reader has to know to read
   a dash correctly: the fare is not on the trip export, it arrives from a
   second report that is still being collected, and it is GROSS — Uber's
   service fee is exactly a quarter of it, measured on 29 of 29 priced trips,
   so a fare here is not what the fleet was paid. */
export const UBER_FARE = 'Uber\'s trip export carries no fare column at all. The fares on Uber '
  + 'rows come from its separate payments report, which is collected a week at a time — so a dash '
  + 'is a week not yet collected, not a ride nobody paid for. And a fare here is the GROSS the '
  + 'rider was charged: Uber keeps a quarter of it, and what the fleet received is the payout';

/* The same fact in the short form a table cell can carry, so a tooltip that
   names its own subject — this corridor, this hour, this pickup area — does
   not carry its own hand-written half of the reason and drift from the long
   one. Fifteen cells said "Uber's export has no fare column" and stopped
   there, which reads as "and therefore never will".
   test/fare_reason_shared.test.mjs keeps a sixteenth from being written. */
export const UBER_FARE_WHY = 'Uber\u2019s trip export carries no fare column, and the fares on Uber '
  + 'rows come from its separate payments report, which is collected a week at a time';
/* Rewritten, because the old sentence outlived the thing it described.
   ─────────────────────────────────────────────────────────────────────────
   It read "no channel reports hours to this fleet", and that was true when it
   was written and false the day sql/schema_v37.sql landed: Uber's availability
   feed reports ONLINE spans, src/rollup.js folds them into Dubai days, and
   driver_day.online_min has carried them ever since. A page that prints a
   sentence the codebase has withdrawn teaches the reader to distrust the
   sentences that are still true.

   What IS still true is narrower and worth saying exactly: the hours come from
   the availability feed rather than from a figure a platform published, that
   feed is Uber's alone, and it reaches back 31 days. */
export const UBER_HOURS = 'hours here come from Uber\u2019s availability feed \u2014 the ONLINE spans it '
  + 'emits, folded into days \u2014 and not from a total any platform published: driver_performance is '
  + 'written from the earnings breakdown, which carries trips, distance and money only. Uber is the '
  + 'only channel this fleet works that publishes availability at all, and only for the last 31 days';
/* The first clause is right and the last one was wrong.
   ─────────────────────────────────────────────────────────────────────────
   Nothing fills trip.duration_s — that part holds. But "a trip's own duration
   is not something any channel reports" is contradicted by the same payload:
   ended_at is present on 85% of these rows, and requested-to-dropoff is a
   duration, just not the one the column was named for. Saying no channel
   reports it, while the page holds two timestamps that bracket it, is the
   product refusing to answer a question it can answer. */
export const NO_DURATION = 'no source fills trip.duration_s, so this is the request-to-dropoff span '
  + 'instead \u2014 which contains the drive to the rider, because neither Uber\u2019s export nor the '
  + 'hotel channel reports a pickup time. A dash means that trip carries no dropoff time either';

/* EVERY MONEY FIGURE IS PRECISE TO THE FILS — the operator's ruling of
   2026-09-23 (docs/UI-REDESIGN-PLAN.md §1, ruling 2), in both skins.
   ─────────────────────────────────────────────────────────────────────────
   This took a third argument, `d`, defaulting to 0: whole dirhams for totals,
   two decimals only where a caller asked. So one page carried three
   precisions at once — "AED 17,870" on a tile, "AED 38.40" on the rate beside
   it, and a hand-built `'AED ' + fmt(x)` that dropped the fils its own way —
   and 16 call sites passed 0 on purpose. A figure rounded to the dirham is a
   different figure: 17,869.68 printed as 17,870 is not what the platform paid.

   So the third argument is GONE, not defaulted. A caller that still passes
   `'AED', 0` (or any other count) gets two decimals regardless, because a
   whole-dirham money figure is exactly what the ruling forbids and an
   argument that can re-open it is an argument somebody will pass.
   test/money_precise.test.mjs pins money(1234, 'AED', 0) === 'AED 1,234.00'.

   Every inline money render — `'AED ' + fmt(x)`, `AED ${fmt(x, 0)}`, a chart
   whose tooltip or axis was a bare fmt() of a money series — now comes here.
   Counts, percentages and kilometres are not money and keep their own
   formatters. An absent figure is still '—', never "AED 0.00": the guard
   below is unchanged, and it is the whole reason money() is a function
   rather than a template string. */
export const fils = (v) => {
  const n = Number(v);
  if (v == null || v === '' || !Number.isFinite(n)) return '—';
  // A FIXED number of decimals: `maximumFractionDigits` alone rendered 2.70
  // as "AED 2.7", and rounding to whole dirhams rendered it "AED 3" — which
  // is a different number.
  const body = Math.abs(n).toLocaleString(undefined,
    { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  /* −0.004 rounds to "0.00", and a minus in front of a nought is a sign on
     nothing. The sign follows the PRINTED figure, not the raw one. */
  return `${n < 0 && /[1-9]/.test(body) ? '\u2212' : ''}${body}`;
};
/* `fils` is the figure alone, for the one place a money figure is printed
   without its currency: a sub-line naming the halves of a total whose value
   line already says "AED" (today.js moneyHalves). money() is fils() with the
   currency put in front of the number and behind the sign. */
export const money = (v, cur = 'AED') => {
  const f = fils(v);
  if (f === '—') return f;
  /* And the minus goes BEFORE the currency, in U+2212.
     ─────────────────────────────────────────────────────────────────────
     toLocaleString put an ASCII hyphen after the currency — "AED -600.59" —
     and the two payout tables that render negatives look right only because
     they hand-write "−" and pass Math.abs() to this function. Every other
     negative money figure in the product carried the hyphen, next to
     percentages that carry a true minus. A sign belongs to the number, and
     the number reads left to right: −AED 600.59. */
  return f[0] === '\u2212' ? `\u2212${cur} ${f.slice(1)}` : `${cur} ${f}`;
};
/* A percentage, with the same minus sign as every other number on the page.
   ─────────────────────────────────────────────────────────────────────────
   toFixed emits an ASCII hyphen, and money() emits a true minus (U+2212). The
   payout tree puts them in adjacent columns of one table — "−AED 600.59" beside
   "-1.8%" — and the hyphen is narrower and sits higher, so a negative share is
   the one number in the row a reader can scan past. One convention, applied
   where the string is built rather than at ninety call sites. */
export const pct = (v, d = 0) => (v == null || v === '' || !Number.isFinite(Number(v)) ? '—'
  : `${Number(v).toFixed(d).replace(/^-/, '\u2212')}%`);

/* A number that carries its own sign, in the house glyphs.
   ─────────────────────────────────────────────────────────────────────────
   Every hand-built "${v > 0 ? '+' : ''}${Math.round(v)}%" in this product
   emitted an ASCII hyphen for the negative case, because that is what
   Math.round and toFixed produce — so "−76%" and "-76%" appear on the same
   page depending on which line drew it. A minus that is narrower and sits
   higher than the one beside it is a minus a reader can miss, and on a page
   about which way the numbers MOVED that is the whole content.

   Plus is explicit and minus is U+2212. `unit` is appended rather than
   interpolated by the caller so a caller cannot put the sign in the wrong
   place. */
export const signed = (v, { unit = '', d = 0 } = {}) => {
  if (v == null || v === '' || !Number.isFinite(Number(v))) return '—';
  const n = Number(v);
  const body = Math.abs(n).toFixed(d);
  return `${n > 0 ? '+' : n < 0 ? '\u2212' : ''}${fmt(Number(body), d)}${unit}`;
};
/* An optional tone. Callers were already passing one — a rollup that failed
   and a rollup that is merely stale are different messages and were rendering
   identically, because the second argument was silently dropped. */
export const note = (text, tone) => el('div', `note${tone ? ' ' + tone : ''}`, esc(text));
/* ── taking the figures away ───────────────────────────────────────────────
   Everything in this product could be read and none of it could be TAKEN. No
   CSV, no download, no Content-Disposition anywhere in the API or the pages —
   so an operator who wanted last month in a spreadsheet, or an accountant
   reconciling against their own ledger, read numbers off a screen and retyped
   them. The one question this answers most often is "give me the daily trips
   for both organisations", and the answer was a manual transcription.

   The link carries the page's own window and chips, so what downloads is what
   is on screen. With NO fleet chip set that is both fleets, each row naming
   its own — which is the whole point: one file, both organisations, rather
   than two exports to stitch together in the spreadsheet.

   The row limit is checked HERE as well as on the server, off the row count
   the page already has. The server refuses an oversized export rather than
   truncating it (api/export_routes.js), and a refusal arriving as a downloaded
   file full of JSON is a worse answer than a link that says up front why it is
   not offered. */
/* Must equal MAX_ROWS in api/export_routes.js — a browser module cannot import
   a server one, so test/export_csv.test.mjs asserts the two agree. A page
   guard set below the server's refuses downloads that would have worked; set
   above it, the refusal arrives as a file full of JSON. */
export const CSV_MAX_ROWS = 400000;

/**
 * A download line for the trip export.
 * @param bookings row count for the trip grain — the same predicate the
 *   export uses, so the page can honour the server's limit without asking.
 */
export function exportRow(bookings = null) {
  const bar = el('div', 'getout');
  bar.append(el('span', 'getout-lab', 'Download'));
  const link = (grain, label, hint) => {
    const a = el('a', 'getout-a', esc(label));
    a.href = `/api/export/trips.csv?${params({ grain })}`;
    /* No value: the filename comes from the server's Content-Disposition,
       which already names the grain, the window and any chip. */
    a.setAttribute('download', '');
    a.title = hint;
    return a;
  };
  bar.append(link('day', 'daily totals',
    'One row per fleet per channel per Dubai day: bookings, completed, drivers, vehicles, km and fares.'));
  if (bookings == null || bookings <= CSV_MAX_ROWS) {
    bar.append(el('span', 'getout-sep', '·'));
    bar.append(link('trip', 'every trip',
      'One row per booking: time, driver, plate, pickup, dropoff, distance, outcome and fare.'));
  } else {
    bar.append(el('span', 'getout-sep', '·'));
    bar.append(el('span', 'getout-no',
      `every trip — ${fmt(bookings)} bookings is over the ${fmt(CSV_MAX_ROWS)}-row file limit; `
      + 'narrow the window or pick one fleet'));
  }
  bar.append(el('span', 'getout-tz', `CSV · days in ${TZ_LABEL}`));
  return bar;
}

export { fmt, empty };

/* ── the same fold, for things that are not tables ────────────────────────
   The action list is 24,270px — twenty-four laptop screens — and it is a list
   of CARDS, so foldRows cannot reach it: there is no tbody to hide rows in.
   Every argument for folding a 361-row table applies to a 200-card list, and
   more strongly, because a card is taller than a row.

   Takes the container and hides its children past `shown`. Same control, same
   remembered choice, same rule: folded, never truncated. */
export function foldChildren(host, box, { shown = 8, total = null, noun = 'item', key = null } = {}) {
  host.append(box);
  const kids = [...box.children];
  const n = total ?? kids.length;
  const hidden = Math.max(0, n - shown);
  if (!hidden || !kids.length) return;
  const K = key ? `fold:${key}` : null;
  let open = false;
  try { open = K ? localStorage.getItem(K) === 'open' : false; } catch { open = false; }
  const btn = el('button', 'foldbtn');
  const apply = () => {
    kids.forEach((c, i2) => { c.hidden = !open && i2 >= shown; });
    btn.textContent = open
      ? `Show fewer — the first ${fmt(shown)}`
      : `Show the other ${fmt(hidden)} ${plural(hidden, noun)} →`;
    btn.setAttribute('aria-expanded', String(open));
  };
  btn.addEventListener('click', () => {
    open = !open;
    try { if (K) localStorage.setItem(K, open ? 'open' : 'shut'); } catch { /* not essential */ }
    apply();
  });
  apply();
  host.append(btn);
}


/* ── the verdict band ──────────────────────────────────────────────────────
   Every page in this product opened with a title, a subtitle and then data. A
   reader had to do the interpreting themselves, on all 32 of them: the fleet
   overview showed six tiles and three charts without ever saying what it
   found, and the drivers page opened onto a 361-row table 44,000 pixels tall.
   Measured across the whole app: 275,000 pixels of scroll and 76,000 words,
   none of which states a conclusion.

   A verdict is the page's answer, computed and written as a sentence, above
   everything that supports it. It is not a caption — a caption describes the
   chart beneath it; this says what the chart MEANS, and carries the one figure
   that decides it.

   Rules it enforces, so 32 pages cannot each invent their own:
     · one sentence, present tense, about THIS window
     · the figure that decides it, rendered once and large
     · a tone that is earned — `warn`/`bad` only when something needs doing
     · an optional recommendation, which is the only bold text allowed here */
/* `cohort` names the set the claim counts, and turns the headline into a way
   of reaching it. "1 driver drove and was paid nothing" is the sentence a
   reader most wants to click, and until this it was the one thing on the page
   that led nowhere. */
export function verdict(host, { claim, figure, unit, sub, tone = null, recommend = null,
  meta = null, cohort = null }) {
  const v = el('div', `vdct${tone ? ' ' + tone : ''}`);
  const main = el('div', 'vdct-main');
  main.append(el('h2', 'vdct-claim', esc(claim)));
  if (sub) main.append(el('p', 'vdct-sub', esc(sub)));
  if (recommend) {
    const r = el('p', 'vdct-rec');
    r.innerHTML = `<b>Recommendation:</b> ${esc(recommend)}`;
    main.append(r);
  }
  if (cohort) {
    const a = el('a', 'vdct-who');
    a.href = href('cohort', cohort);
    a.textContent = 'Who exactly? →';
    main.append(a);
  }
  v.append(main);
  if (figure != null) {
    const f = el('div', 'vdct-fig');
    f.innerHTML = `<b>${esc(figure)}</b>${unit ? `<i>${esc(unit)}</i>` : ''}`;
    if (meta) f.append(el('span', 'vdct-meta', esc(meta)));
    v.append(f);
  }
  host.append(v);
  return v;
}

/* ── one bar that carries the headline ─────────────────────────────────────
   A donut of six channels where one is 92.7% is a picture of a fact nobody
   needs six colours to read. A single stacked bar, with the leader named
   INSIDE it and the rest listed beneath with what each one is worth, says the
   same thing in one line and leaves room for why it matters.

   `parts`: [{ label, value, note, cls }] — cls picks the series colour. */
export function dominantBar(host, parts, { total = null, unitLabel = '', onClick = null } = {}) {
  const sum = total ?? parts.reduce((a, p) => a + (+p.value || 0), 0);
  const wrap = el('div', 'domb');
  const bar = el('div', 'domb-bar');
  /* A SEGMENT IS A CONTROL WHEN IT DOES SOMETHING, and a real one.
     ─────────────────────────────────────────────────────────────────────
     On #platforms this bar and a donut beneath it drew the same byPlat, one
     above the other — the same fact stated twice, once well and once badly.
     The bar is the better of the two at the thing that page is about (one
     channel carries 93% of the work, and a bar shows that at a glance where a
     donut asks you to compare arc lengths), but the DONUT was the only one
     that could be clicked, so deleting the duplicate meant deleting the filter
     control. The bar's own caption even read "click a slice below" — pointing
     the reader past itself at the chart it duplicated.

     So the segment became what it was already pretending to be. A button, not
     a span with a click handler: keyboard reachable, focusable and announced,
     which a div with a listener is none of. */
  const seg = (p, i) => {
    const pct = sum ? (p.value / sum) * 100 : 0;
    /* The label rides inside the segment only when it fits. Below about a
       tenth of the width it overflows into its neighbour and reads as that
       segment's name, which is worse than no label. */
    const inside = pct >= 18
      ? `<span>${esc(p.label)}</span><b>${fmt(p.value)}</b><i>${pct.toFixed(1)}%</i>` : '';
    /* The channel's own colour when it has one, and the categorical series
       otherwise. Uber's blue and Bolt's green mean something to a reader who
       works with those apps every day; c1..c6 mean the order the rows arrived
       in.

       A CLASS, not an inline background. The label sits ON the fill, and which
       ink is legible on a brand colour differs by channel AND by theme —
       white clears 4.5:1 on Uber's blue and fails on Bolt's green, and in dark
       mode near-black wins on all six. Only the stylesheet knows which theme
       is showing, so only the stylesheet can answer that; an inline colour
       here would be one guess for both. */
    /* The class is the channel KEY, whichever name the token arrives by:
       --c-uber (SOURCE_TOKEN since STEP 0) or --ch-uber (a caller written
       before it). Stripping only --ch- turned --c-uber into `ch---c-uber`, a
       class no rule matches, and the segment lost its fill. */
    const chan = p.token ? ` ch-${p.token.replace(/^--ch?-/, '')}` : '';
    const style = ` style="width:${pct}%"`;
    const cls = `domb-seg${chan || ` ${esc(p.cls || `c${i + 1}`)}`}`;
    const title = `${p.label} · ${fmt(p.value)} · ${pct.toFixed(1)}%`;
    return onClick
      ? `<button type="button" class="${cls}"${style} title="${esc(title)}"`
        + ` data-part="${i}">${inside}</button>`
      : `<span class="${cls}"${style} title="${esc(title)}">${inside}</span>`;
  };
  const drawn = parts.filter((p) => +p.value > 0);
  bar.innerHTML = drawn.map(seg).join('');
  wrap.append(bar);
  const keys = el('div', 'domb-keys');
  const sw = (p, i) => (p.token
    ? `<i class="sw ch-${esc(p.token.replace(/^--ch?-/, ''))}"></i>`
    : `<i class="sw ${esc(p.cls || `c${i + 1}`)}"></i>`);
  /* The key is a control too. It is the only way to reach a channel whose
     segment is a two-pixel sliver — which on this fleet is most of them. */
  keys.innerHTML = parts.map((p, i) => {
    const body = `${sw(p, i)}<b>${esc(p.label)} · ${fmt(p.value)}</b>`
      + (p.note ? `<em>${esc(p.note)}</em>` : '');
    return onClick && p.key != null
      ? `<button type="button" class="domb-key" data-key="${i}">${body}</button>`
      : `<span class="domb-key">${body}</span>`;
  }).join('');
  wrap.append(keys);
  if (onClick) {
    bar.querySelectorAll('button[data-part]').forEach((b) => {
      b.addEventListener('click', () => onClick(drawn[+b.dataset.part]));
    });
    keys.querySelectorAll('button[data-key]').forEach((b) => {
      b.addEventListener('click', () => onClick(parts[+b.dataset.key]));
    });
  }
  if (unitLabel) wrap.append(el('p', 'domb-total', esc(unitLabel)));
  host.append(wrap);
  return wrap;
}

/* Turn the column headings sticky on the tables long enough to need it.
   ─────────────────────────────────────────────────────────────────────────
   `thead th` has carried `position:sticky; top:0` for as long as there have
   been tables here and it has never once engaged. The reason is a CSS rule
   nobody reads out loud: `.tscroll` sets `overflow-x:auto` for wide tables,
   and when one axis is not `visible` the other computes to `auto` too — so
   .tscroll IS the scrollport a sticky header sticks inside, not the page. With
   no height on it, that scrollport is exactly as tall as its table and never
   scrolls, so the heading sits at the top of a box that never moves while the
   PAGE carries the whole thing away. Measured with a browser on #drivers: the
   header started 892px down the viewport and ended at -939px, and
   scrollHeight === clientHeight === 1568.

   A max-height makes the box a real scrollport and the existing rule starts
   working. It is applied only to a table that is genuinely taller than the
   reader's viewport, because a nested scroll region inside a scrolling page is
   a genuine annoyance and a table that fits on screen never loses its headings
   to begin with. Measured on what is on screen, so a folded table gains it the
   moment the reader opens the long form and loses it again when they shut. */
/* Taller than the screen, not longer than a row count.
   A heading is lost at the moment the table outgrows the viewport, and that is
   a height, not a number of rows: twenty-five rows of one line each fit on a
   laptop and need nothing, while twenty-five rows carrying a wrapped sentence
   apiece do not. Measured, so the rule adjusts itself to the reader's screen
   instead of to an average one. The row floor is there because a very tall
   table of three rows is a layout to fix rather than a scrollport to add. */
const STICKY_MIN_ROWS = 12;
/* SUBSTANTIALLY taller, not marginally. At 0.9 the fifteen-row cross-platform
   panel on #drivers qualified — it is about 850px in a 900px viewport — and
   was clipped to nine rows behind a scrollbar, which is a worse read than
   losing a heading you can still find by scrolling up a screen and a half.
   The heading is worth a nested scroller when the reader would otherwise be
   without it for a long stretch, so the table has to be well over a screen. */
const STICKY_OF_VIEWPORT = 1.6;
export function markTall(scroller) {
  /* Every capability checked, because this is an enhancement ON TOP of a fold
     that has to work without it. foldRows is exercised by test/fold_rows.test
     against a DOM stub with no querySelector and no layout at all, and it is
     right that it is: what that file is about is which rows are hidden, and a
     heading that stays put is not part of that question. A fold must not fail
     because the thing decorating it could not measure anything. The behaviour
     itself is asserted in a real browser, in test/sticky_header.test.mjs. */
  if (typeof scroller?.querySelector !== 'function') return;
  const table = scroller.querySelector('table');
  if (typeof table?.querySelectorAll !== 'function') return;
  const rows = table.querySelectorAll('tbody > tr:not([hidden])').length;
  const height = Number(table.offsetHeight) || 0;
  const screen = (typeof window !== 'undefined' && window.innerHeight) || 800;
  scroller.classList?.toggle?.('tall', rows > STICKY_MIN_ROWS && height > screen * STICKY_OF_VIEWPORT);
}

/* Every table on a freshly rendered page. Called once after render, so a long
   table that has no fold at all — the platform records, the statement lines —
   gets the same headings as a folded one that has been opened. */
export function markTallTables(root) {
  root.querySelectorAll('.tscroll').forEach(markTall);
}

/* ── a table that respects the fold ────────────────────────────────────────
   The drivers table is 361 rows and 44,000 pixels; the roster 280 and 33,000.
   Nobody scrolls either. But truncating to a top ten and calling it "All
   drivers" is the lie this product spent a session removing, so the rows stay
   — folded, with the count of what is folded stated on the control that opens
   them, and the fold remembered per table so a reader who wants the long form
   gets it every time.

   `table` is already built and complete; this only decides how much of it is on
   screen at rest. The rows beyond the fold are `hidden`, so they are out of
   find-in-page while folded — every page with a table this long carries its
   own search box, and that one searches the data rather than the DOM. */
export function foldRows(host, node, { shown = 10, total, noun = 'row', key = null } = {}) {
  host.append(node);
  /* tableFrom returns a WRAPPER around the table, not the table — so reading
     `node.tBodies` found nothing, the fold returned early, and the drivers page
     stayed 44,625px with no error anywhere. The second silent no-op of this
     function: it rendered, it looked right, it did nothing. Accept either, and
     say so loudly when there is no table at all rather than returning quietly
     a third time.

     The wrapper is div.tblock > div.tsbox > div.tscroll > table today. Nothing
     here should depend on which of those it is — querySelector('table') walks
     however deep it goes. */
  const table = node?.tagName === 'TABLE' ? node : node?.querySelector?.('table');
  const trs = table?.tBodies?.[0] ? [...table.tBodies[0].rows] : [];
  if (!trs.length) {
    if (total > shown) console.warn('[foldRows] no rows found to fold', node?.className);
    return;
  }
  const hidden = Math.max(0, (total ?? trs.length) - shown);
  if (!hidden) return;
  /* Remembered, because a reader who opens the long form on every visit is
     telling you their default. Guarded: a browser with site data blocked
     throws on the getter rather than returning null. */
  const K = key ? `fold:${key}` : null;
  let open = false;
  try { open = K ? localStorage.getItem(K) === 'open' : false; } catch { open = false; }
  /* The scroll box this table lives in, so opening the long form can also turn
     on the column headings that follow the reader down it. See markTall.

     DOWN, not up. tableFrom returns div.tblock > div.tsbox > div.tscroll, so
     the scroller is a DESCENDANT of what this function is handed — closest()
     alone found nothing and the class was never applied, which is the third
     silent no-op this one function has been the site of. The comment above
     still said tableFrom returns the .tscroll itself; it has not since the
     notes and the edge fades were given their own boxes. Both directions, and
     the caller may hand over any of the three. */
  const scroller = node?.classList?.contains('tscroll')
    ? node
    : (node?.querySelector?.('.tscroll') || node?.closest?.('.tscroll') || null);
  const apply = () => {
    trs.forEach((tr, i) => { tr.hidden = !open && i >= shown; });
    btn.textContent = open
      ? `Show fewer — the first ${fmt(shown)}`
      : `Show the other ${fmt(hidden)} ${plural(hidden, noun)} →`;
    btn.setAttribute('aria-expanded', String(open));
    if (scroller) markTall(scroller);
  };
  const btn = el('button', 'foldbtn');
  btn.addEventListener('click', () => {
    open = !open;
    try { if (K) localStorage.setItem(K, open ? 'open' : 'shut'); } catch { /* not essential */ }
    apply();
  });
  apply();
  host.append(btn);
}

/* ── a person's face, or their initials ───────────────────────────────────
   The Uber supplier portal carries a photo for every driver it knows, and
   src/sources/uber_profile.js stores it on driver_compliance. Three places
   drew a person and all three drew two letters, so this is one implementation
   rather than three that drift.

   THE INITIALS STAY UNDERNEATH. The url is a remote CloudFront object that can
   404 long after the row was written — the account is closed, the object is
   aged out — and an avatar that fails to load must degrade to the thing it
   replaced rather than to an empty box. The img sits on top and removes itself
   on error, so the fallback is already painted before it is needed.

   `referrerpolicy="no-referrer"` because this fleet's own hostname has no
   business travelling to a CDN on every driver row, and `loading="lazy"`
   because a directory draws a hundred of them at once. */
export const initialsOf = (name) => String(name || '?')
  .split(' ').filter(Boolean).slice(0, 2).map((s) => s[0]).join('').toUpperCase() || '?';

/* A photograph that will not load says so, rather than disappearing.
   ─────────────────────────────────────────────────────────────────────────
   `onerror="this.remove()"` deleted the <img> and revealed the initials tile
   already painted underneath — no broken icon, no message, no layout shift. It
   degraded so cleanly that 156 photographs 403'd for two days on a page that
   looked entirely normal, and nobody could have told from the screen that
   anything was wrong. That is the same failure this product spends its time
   removing everywhere else: an absence rendered as though it were a fact.

   Two states, kept apart. A driver with no photograph on file gets initials
   and nothing else, which is true. A driver whose photograph we hold an
   address for and cannot fetch keeps the initials AND says why on hover, and
   carries a class a render audit can see — because the first case is normal
   and the second is a fault, and they looked identical. */
export function avatar(name, pictureUrl, cls = '', absentReason = null) {
  const initials = esc(initialsOf(name));
  const k = `av${cls ? ` ${cls}` : ''}`;
  /* THREE STATES. A plain tile means the record holds no photograph, which is
     the whole truth about that person. A marked tile means one exists and this
     product does not have it — either the download failed (the reason comes
     from driver_photo_miss and says what the CDN did) or the bytes are here and
     the browser could not load them (below). Drawing the first two the same
     way is a false statement about the fleet's records, made silently, which
     is the failure this dashboard exists to remove. */
  if (!pictureUrl && absentReason) {
    /* aria-label as well as title, and not only for a screen reader: a title is
       a tooltip, tooltips need hover, and the same markup is read on a touch
       screen. The mark without the words is a coloured ring meaning nothing. */
    const words = `Uber holds a photograph of this driver and this product does not: ${absentReason}`;
    return `<div class="${k} av-lost" title="${esc(words)}" aria-label="${esc(`${name} — ${words}`)}"`
      + `>${initials}</div>`;
  }
  if (!pictureUrl) return `<div class="${k}">${initials}</div>`;
  /* THE PARENT IS TAKEN BEFORE THE CHILD IS REMOVED, and that is the whole
     bug this line has carried.
     ─────────────────────────────────────────────────────────────────────
     It read `this.remove();this.parentNode.classList.add('av-lost')`.
     Element.remove() detaches the img, so `this.parentNode` is null on the
     very next statement and the handler dies with a TypeError before it can
     mark anything. The class was never added, the title was never set, and
     the ring and dot in app.css never rendered — so the desktop went on doing
     exactly what plain `onerror="this.remove()"` used to do: delete the image,
     reveal the initials underneath, and look like a perfectly normal page.
     That is the behaviour this whole change set exists to remove, and it
     survived inside the fix for it.

     Nothing surfaced it. There is no window error handler in api/public, so
     the TypeError was invisible; and the test that guards this asserted that
     the string 'av-lost' APPEARS IN THE SOURCE, which it did, in a statement
     that could never run. Found by loading the real ui.js in a headless
     browser and asking the rendered element what class it ended up with.

     The phone shell (api/public/m/ui.js) never had the bug: its handler is
     attached in JS and closes over the tile, so there is no `this` to lose. */
  return `<div class="${k} av-photo">${initials}<img src="${esc(pictureUrl)}" alt=""`
    + ' loading="lazy" referrerpolicy="no-referrer"'
    + ' onerror="var p=this.parentNode;this.remove();if(p){p.classList.add(\'av-lost\');'
    + 'p.title=\'This driver has a photograph on file and it could not be loaded.\';'
    + 'p.setAttribute(\'aria-label\',p.title);}"'
    + '></div>';
}

/* ── what a driver earned, and which record says so ───────────────────────
   Uber's trip export carries NO fare column — /api/revenue reports
   priced_bookings 0 and fare_coverage_pct 0 for it in every period — so a
   driver's `revenue` is null however much they made, and a tile that reads it
   shows a dash over a working month. The phone did exactly that: FARES — for a
   person with 48 bookings, AED 22,925 paid out and AED 27,761 of fares sitting
   in the same response it had already fetched.

   The desktop had solved this and the phone had not, which is the whole shape
   of that defect, so the choosing lives here now and both shells call it. Three
   answers in order of directness, and the third is a real dash: no fare on any
   trip AND no statement reporting one is genuinely unmeasured, and says so. */
/* A DRIVER'S MONEY, IN THREE FIGURES THAT ADD UP, AND ONE THAT DOES NOT.
   ──────────────────────────────────────────────────────────────────────────
   The operator settled what "money in" means: the day-and-week total across
   every platform — driver_day.money, the statement's net where a channel filed
   one and the fares on the bookings where it did not — and they called it the
   GROSS. They asked for the cash the driver already holds and the bank side
   beside it. The first attempt at those three did not add up, and finding out
   why is what these helpers are built on.

   WHAT THE FEEDS ACTUALLY REPORT, read from src/rollup.js and src/sources/uber.js
   rather than assumed:

     · cash is `-sum(amount) FILTER (category = 'cash_collected')`
       (src/rollup.js:816) and rollup's own comment says what it is:
       "cash_collected arrives NEGATIVE — it is money already in the driver's
       hand." That is exactly the operator's cash on hand, and it is real.

     · there is NO reported bank line. Uber's payouts subtree, fetched whole by
       the GraphQL collector, has exactly one child for this fleet: measured on
       production for 2026-08-01..09-07, `payouts` totals −1,731.19 and
       `cash_collected` totals −1,731.19. driver_statement_day HAS a `bank`
       column, but its only writer is the operator's manual workbook import
       (api/server.js:3338, source='ledger'), and every money read filters
       source='ledger' out on purpose. So the bank side is the REMAINDER, not a
       receipt, and the card has to say so.

     · gross minus fees is NOT net, and rollup says so in writing at :836:
       "The tree carries taxes, surcharges and promotions this fold
       deliberately does not name." Measured here: gross 3,587.64 − fees 896.94
       = 2,690.70 against a net of 2,742.50, 51.80 apart. Neither column is
       wrong; they are different lines of the same statement.

     · driver_payout_day.earnings — which the Money in tile used to show — IS
       a bank figure: for Uber it is netOutstanding, the amount Uber says it
       wires (src/sources/uber.js:1430), so api/public/revenue.js:194's "Paid
       into the bank" is right about it. What it is not is a figure over the
       window a reader picked: sql/schema_v23.sql:59 divides each period's
       earnings across that period's days, so a window that does not line up
       with the reporting periods holds slices of several. Measured for this
       driver over 2026-09-01..09-07: 3,021.96 against a money-in-less-cash of
       2,781.41. Leading a tile called "Money in" with it is what made this
       area confusing; naming it beside the remainder is what fixes it.

   SO THE ONE EXACT IDENTITY IS:

       money in  =  cash the driver kept  +  what the platforms settle by transfer

   with the second term defined as the first subtracted from the total, which
   is why it can be drawn without lying. Measured across the top 40 drivers of
   2026-09-01..09-07: all 40 have both a gross and a cash figure, cash is never
   negative and never exceeds gross, and it is 17.4% of the money (median 17.1%
   per driver, 5.2% to 28.7%). That 17% is the same cash share
   api/income_sql.js:135 predicted in a comment, and it is the whole of the
   20% gap this page used to show between its own two money figures.

   AND THE ONE THAT DOES NOT ADD UP is the fares tile, which is why it read as
   confusing: `revenue` is sum(trip.price) over every channel — 4,359.11 for
   the week against a money in of 3,245.50 — and most of it is the SAME money,
   priced before the platform's commission. Only the part no statement covered
   is money in. The tile says that now instead of inviting the subtraction.

   Both shells call these, so neither can drift (api/public/driver.js,
   api/public/m/screens.js); the Earnings tab's Actual earnings tile reads
   the same parts (api/public/actualearnings.js). */
export const moneyParts = (k) => {
  /* `!= null` before Number(), because Number(null) is 0 and 0 is finite —
     the trap that already put "the day-by-day record holds AED 0" one edit
     away from production. */
  const n = (v) => (v == null ? NaN : Number(v));
  const gross = n(k && k.day_money);
  const cash = n(k && k.day_cash);
  const net = n(k && k.day_stmt_net);
  const periodDays = n(k && k.day_money_period_days);
  const windowDays = n(k && k.window_days);
  const r2 = (v) => Math.round(v * 100) / 100;
  return {
    gross,
    cash,
    net,
    /* The part of the gross that came from prices on the bookings rather than
       from a statement. Derived, because driver_day stores the total and the
       statement half and not this one — and derived rather than read from
       `fares`, which is sum(trip.price) over EVERY channel including the ones
       that filed a statement, and so is not the remainder at all. */
    priced: Number.isFinite(gross) && Number.isFinite(net) ? r2(gross - net) : NaN,
    bank: Number.isFinite(gross) && Number.isFinite(cash) ? r2(gross - cash) : NaN,
    periodDays,
    windowDays,
    /* The statement and the cash inside it are filed weekly and shared evenly
       across the week's days (src/rollup.js spreads them the same way it
       spreads a payout). Measured on production over three drivers for
       2026-09-01..09-07: seven daily cash values with one or two distinct
       amounts among them, which is the signature.

       TWO different qualifications, because a window shorter than the filing
       period is not the only way to get an apportioned figure.

       `shared` — the window is finer than the period, so the figure is
       plainly a slice of one: a single day against a weekly statement.

       `spread` — the window is long enough but NOT ALIGNED to the filing
       weeks, so both ends are apportioned even though the middle is exact.
       This one was nearly missed. The window the operator has been reading,
       2026-09-01..09-07, is seven days against a seven-day statement, so the
       first clause stays silent — but Uber files Monday to Sunday and that
       week is 08-31..09-06. Measured: the cash over the ALIGNED week is AED
       529.05, which equals that week's cash_collected component to the fils,
       while the same seven days offset by one come to AED 464.09. Both are
       right about what they measure and only one of them is a week's cash.

       Alignment cannot be detected from what the endpoint returns — driver_day
       stores the grain but not the period bounds — so the honest move is to
       qualify whenever the grain is coarser than a day at all, and let the
       first clause take over when it is plainly a slice. */
    shared: Number.isFinite(periodDays) && Number.isFinite(windowDays)
      && periodDays > windowDays,
    spread: Number.isFinite(periodDays) && periodDays > 1,
  };
};

/* THE SLICE CLAUSE GOES ON EVERY CARD; THE ALIGNMENT ONE GOES ON THE FIRST.
   ─────────────────────────────────────────────────────────────────────────
   The two qualifications are not the same weight. `shared` changes what the
   number in front of you IS — a seventh of a week rather than a day — so each
   card owes it separately, whichever one the reader is looking at. `spread` is
   a property of the statement basis all three share, and printing the same
   thirty words under three cards in a row is how a caption stops being read.
   It is stated once, on the card the group leads with. */
export const grainClause = (p, what, { alignment = false } = {}) => (p.shared
  ? ` — a ${fmt(p.periodDays)}-day statement shared evenly across its days, `
    + `not ${what} ${p.windowDays === 1 ? 'on this one' : 'over these ' + fmt(p.windowDays)}`
  : alignment && p.spread
    ? ` — filed every ${fmt(p.periodDays)} days and shared evenly across them, so this is exact `
      + 'over a whole filing week and apportioned at either end of a window that does not line '
      + 'up with one'
    : '');

export function moneyInTile(k, { label = 'Net earnings' } = {}) {
  const p = moneyParts(k);
  if (!Number.isFinite(p.gross)) {
    return { label, value: '—',
      sub: 'no platform statement and no priced booking covers this window' };
  }
  /* The two halves it is made of, named — a reader who sees one number wants
     to know which feed answered. Only the halves that exist are printed: a
     driver whose every channel filed a statement has no priced part, and
     "AED 0 priced on the bookings" would be a measurement of nothing. */
  /* NOT "gross", however the operator says it, because the two halves sit on
     opposite sides of the commission and a single word for both would be
     false about one of them. The statement half is Uber's net — measured over
     the aligned week 2026-08-31..09-06, the Uber term is AED 3,139.11, which
     is a gross of 4,185.56 less its fees — while the priced half is what the
     rider was charged on channels that file no statement, before any
     commission of theirs. So each half carries which side of the commission
     it is on, and the tile never claims a single one for the total. */
  const parts = [
    Number.isFinite(p.net) && p.net
      ? `${money(p.net)} from the platform statements, after their commission` : null,
    /* An Uber trip no statement covers counts at its fare LESS Uber's own fee
       on it, from Uber's payments report (FIX-STATUS UNS, src/rollup.js), so
       "before any commission" is said of the other channels only. */
    Number.isFinite(p.priced) && p.priced > 0
      ? `${money(p.priced)} priced on the bookings themselves \u2014 an Uber trip after Uber\u2019s own fee on it, any other channel before any commission` : null,
  ].filter(Boolean);
  /* HOW MUCH OF THE WORK THIS FIGURE ACTUALLY COVERS, which the tile did not
     say and which can be most of it.
     ────────────────────────────────────────────────────────────────────────
     Measured on production 2026-09-10, one driver, one day: 17 bookings, and
     the tile read AED 183. Of those bookings NINE were Uber and carried no
     fare at all — 109 of his 131 km, 83% of the driving — because Uber files
     fares in a weekly payments report that had not landed. AED 94 of the
     remaining 138 was a single Bolt trip. At that driver's own measured Uber
     rate over the previous thirty days (3.97 AED/km across 134 priced trips)
     the missing nine were worth roughly AED 433, so the day was nearer 570
     than 183 and the tile was showing about a quarter of it.

     The sub-line named the halves honestly and still left the reader with a
     bold number that reads as the answer. A figure that covers eight of
     seventeen bookings is a FLOOR, and the house rule is that a figure which
     cannot be measured says so rather than presenting the measurable part as
     the whole. So the count comes first — it is the thing that decides how to
     read everything after it — and the word "at least" goes on the value.

     Only when bookings are genuinely missing a fare: a driver whose channels
     all filed statements has no unpriced remainder, and saying "17 of 17
     priced" on every other tile would be noise. */
  /* WHICH BOOKINGS MAKE IT A FLOOR (the operator, 2026-11-16: "fix the Money
     in 'at least' bug"). This was `trips - priced_trips`, and that counted
     two kinds of booking whose money is not missing: a ride nobody took,
     which has no fare and never will, and an Uber booking on a day Uber's
     statement covers — no fare on the trip row because Uber's export has no
     fare column, its money already INSIDE the statement's net. Measured on
     production for October: 30 unpriced of 502, 43 never completed, the
     statement on 31 of 31 days, nothing actually missing — and the tile said
     "at least … a floor rather than the total", a reason that was not true.

     /api/driver/kpis now counts the bookings whose money genuinely is not in
     this figure (`unpriced_unstated`: completed, no fare, and — for Uber — on
     a day no statement reaches), and says how many of them wait on Uber's
     weekly report. The case this floor was written for, nine Uber bookings
     before the week's report landed, is exactly that count. A response from
     before the field existed falls back to dark_bookings, the bookings on a
     channel that reports no money for them, which is a floor by construction
     and never a false one. */
  const unstated = k && k.unpriced_unstated != null ? Number(k.unpriced_unstated) : NaN;
  const unpriced = Number.isFinite(unstated) ? unstated : (Number(k && k.dark_bookings) || 0);
  const waitUber = Number.isFinite(unstated) ? Math.min(unpriced, Number(k && k.unpriced_unstated_uber) || 0) : 0;
  const elsewhere = unpriced - waitUber;
  const floorClause = unpriced
    ? `${countOf(unpriced, 'completed booking')} here ${unpriced === 1 ? 'carries' : 'carry'} no fare `
      + 'that any statement or booking reports, so this is a floor rather than the total — '
      + [waitUber ? `${fmt(waitUber)} on Uber, whose weekly payments report has not reached ${waitUber === 1 ? 'its day' : 'their days'} yet` : null,
        elsewhere ? `${fmt(elsewhere)} on a channel that sent no fare for ${elsewhere === 1 ? 'it' : 'them'}` : null]
        .filter(Boolean).join(', ')
      + '. '
    : '';
  /* A NOUGHT THE PLATFORMS PUBLISHED, SAID AS ONE.
     ─────────────────────────────────────────────────────────────────────────
     MEASURED on production for e3cd308b2b5f48e19877b924b48bbb9d over
     2026-09-01..09-16: day_money 0, day_money_days 13, day_stmt_net 0,
     day_money_period_days 7, window_days 16. So this tile rendered a bold
     AED 0 beside four money tiles correctly reading an em dash, on the tab the
     page opens on, directly under a banner saying no trip of this driver's
     falls in the window.

     The FIGURE is right and stays a number: day_money is null when nothing
     reached these dates — the branch above catches that — so a zero here means
     rows existed and summed to nought, which is Uber having filed statements
     for 13 of these 16 days with every line reading 0.00. By the house rule
     that is a report about the window and must not become an absence.

     The REASON beside it was the fault. Both halves of `parts` test their
     value for truth, so a net of nought and a priced remainder of nought both
     dropped out and the tile fell through to "what the platforms report this
     driver earned, across every channel" — a description of the tile, not a
     statement about these dates. A reader met a bold nought under a generic
     line and had no way to tell a fleet that earned nothing from a fleet
     nobody measured. The count of days the figure was taken over is the thing
     that separates them, and the endpoint has always returned it. */
  if (p.gross === 0) {
    const days = Number(k && k.day_money_days);
    const win = Number(k && k.window_days);
    return { label, value: money(0), long: true,
      sub: (Number.isFinite(days) && days > 0
        ? `every one of the ${fmt(days)} day${days === 1 ? '' : 's'} in this window that a platform `
          + 'statement or a priced booking reached reports nought'
          + (Number.isFinite(win) && win > days
            ? `, and the other ${fmt(win - days)} of the window's ${fmt(win)} were not reached at all`
            : '')
        : 'what reached these dates reports nought')
        + '. That is a figure the platforms published about this window — not one nobody took, and '
        + 'not a driver whose earnings are missing'
        + grainClause(p, 'what was earned', { alignment: true }) };
  }
  return { label, value: (unpriced ? 'at least ' : '') + money(p.gross), long: true,
    sub: floorClause
      + (parts.join(' · ')
      || 'what the platforms report this driver earned, across every channel')
      + grainClause(p, 'what was earned', { alignment: true }) };
}

export function cashOnHandTile(k) {
  const p = moneyParts(k);
  /* THE TRIP FEED KNOWS WHO HANDLED CASH EVEN WHERE NO STATEMENT SAYS HOW
     MUCH, and the difference between those two facts is the difference between
     an honest dash and a false one. Measured over 2026-09-01..09-07: 62 of 112
     people took cash on a channel that publishes no cash figure, worth at
     least AED 5,001, and 14 of them would have been shown a dash reading "no
     channel this driver works reports the cash a rider paid in hand" while the
     trip feed marked the very bookings they were paid for. */
  const cashN = Number(k && k.cash_bookings);
  const cashSeen = Number.isFinite(cashN) && cashN > 0;
  const cashVal = k && k.cash_booking_value != null ? Number(k.cash_booking_value) : NaN;
  if (!Number.isFinite(p.cash)) {
    /* Three different absences, and they are three different sentences. */
    if (!Number.isFinite(p.gross)) {
      return { label: 'Cash on hand', value: '—',
        sub: 'no platform statement and no priced booking covers this window' };
    }
    return { label: 'Cash on hand', value: '—',
      sub: cashSeen
        ? `${countOf(cashN, 'booking')} here ${cashN === 1 ? 'was' : 'were'} paid in cash`
          + (Number.isFinite(cashVal) && cashVal > 0
            ? `, ${money(cashVal)} of them priced` : '')
          + ' — but no channel this driver works files a cash figure, so how much '
          + 'they hold is not reported'
        : 'no booking here was paid in cash, and no channel this driver works '
          + 'files a cash figure either way' };
  }
  const share = Number.isFinite(p.gross) && p.gross > 0
    ? ` — ${pct((p.cash / p.gross) * 100, 1)} of net earnings` : '';
  /* Cash is a line ON A STATEMENT. Where part of the money came from prices on
     the bookings instead, no feed says whether the rider paid that in cash, and
     a card that stays silent about it is quietly claiming they did not. */
  /* AND THE PART IT CANNOT SEE. Uber files a cash line; Bolt, the hotel channel
     and Yango's trips never do — so where a driver's money also came from
     those, this figure is a floor and not a total. Said with the trip feed's
     own count where there is one, because "nothing reports the cash on AED 503"
     is weaker than "and 21 bookings elsewhere were paid in cash". */
  const blind = Number.isFinite(p.priced) && p.priced > 0
    ? `; the ${money(p.priced)} priced from the bookings files no cash figure`
      + (cashSeen ? `, though ${countOf(cashN, 'booking')} here ${cashN === 1 ? 'was' : 'were'} paid in cash` : '')
    : '';
  /* A SECOND CASH FIGURE EXISTS AND THIS CARD DOES NOT SHOW IT. day_cash is
     the statement's line and the statement is Uber's alone; Yango files its
     cash on the PAYOUT surface instead, as cash_earnings — AED 24.00 for this
     driver's week against the statement's 464.09. They are disjoint records of
     different channels and summing them would be a fifth number nobody can
     check, so the card names it rather than absorbing it. */
  const other = k && k.cash_earnings != null ? Number(k.cash_earnings) : NaN;
  const alsoCash = Number.isFinite(other) && other > 0
    ? `; a further ${money(other)} of cash is reported on the payout surface rather than a statement`
    : '';
  return { label: 'Cash on hand', value: money(p.cash), long: true,
    sub: `already in the driver's hand, out of what the platform owed them${share}${blind}${alsoCash}`
      + grainClause(p, 'what was collected') };
}

export function bankDepositTile(k) {
  const p = moneyParts(k);
  if (!Number.isFinite(p.bank)) {
    return { label: 'Bank deposit', value: '—',
      sub: Number.isFinite(p.gross)
        ? 'no channel reports the cash taken, so what is left to transfer cannot be worked out'
        : 'no platform statement and no priced booking covers this window' };
  }
  /* THE REMAINDER, AND IT SAYS SO. No feed this fleet reads reports a bank
     transfer per driver: Uber's payouts subtree carries cash_collected and
     nothing else, and driver_statement_day.bank is NULL on every one of the
     212 statement days and 234 statement drivers held over 2025-01-01..
     2026-09-08 — its only writer is the operator's own workbook import, which
     every money read excludes. Printing this as "paid" would be the exact
     defect the Money in tile carried for a year under a field called
     accounted_payouts.

     "Deposit" IS a new word in this product, deliberately. A sweep of
     api/public found four existing names for banked money — "Paid into the
     bank", "Bank payout", "Paid", "Platform payouts" — and every one of them
     labels driver_payout_day, which is the platform's reported earnings for a
     period divided across its days and NOT a transfer. Reusing one of those
     names here would hand this figure a meaning it does not have, and would
     make two different quantities share a label, which is the defect this
     whole area has been about. It is the operator's own word, and it is the
     only one in the product that means exactly this. */
  /* AND THE MEASURED FIGURE BESIDE IT, because one exists and this is not it.
     ─────────────────────────────────────────────────────────────────────────
     driver_payout_day.earnings is Uber's netOutstanding — read at
     src/sources/uber.js:1430 and described by Uber as the amount wired to the
     bank — so it IS a bank figure, not the "reported earnings" this comment
     first called it. It is still not this card's value, for two reasons that
     are both measurements rather than opinions:

       · it covers its OWN reporting periods, which do not line up with the
         window a reader picks. Measured for this driver, week 09-01..09-07:
         payout 3,021.96 against a remainder of 2,781.41, 240.55 apart;
       · the identity sql/schema_v25.sql states — payout = net − cash + tips
         + tolls — does not close even over a whole aligned week. Measured
         08-31..09-06: 3,139.11 − 529.05 + 13.00 + 8.40 = 2,631.46 against a
         measured payout of 2,806.65, 175.19 apart (6.2%).

     So the value is the remainder, which closes with the two cards beside it
     by construction, and the payout is NAMED rather than silently disagreed
     with. A reader who wants the platform's own transfer figure can see it and
     see why it differs; a reader who wants the three cards to add up can add
     them. Hiding either would be picking one of two true things. */
  /* accounted_payouts, NOT day_payout — and this is the correction that matters
     most on this page. driver_day.payout sums the per-day allocations of every
     payout row landing on any of the person's accounts, and it over-counts:
     measured across the fleet it is wrong for 2 of 91 people in the week and 5
     of 94 in August, and THE DRIVER THIS CAME IN ABOUT IS THE SINGLE WORST
     CASE IN BOTH — 3,021.96 against 2,635.62, +386.34 (14.7%), and +1,524.44
     (13.3%) in August. fleetIncome's accounted_payouts resolves the same rows
     one basis per channel and does not.

     Guarded on > 0 as well as on presence: three driver-weeks and two
     driver-months report a payout of exactly 0 rather than null, and "the
     payout report for this window says AED 0" beside a driver who earned
     thousands is an absence rendered as a figure. */
  /* reported_payouts, not accounted_payouts. api/income_sql.js now prefers a
     channel's statement net, so Uber leaves the payout-basis set entirely and
     accounted_payouts goes null for 86% of this fleet's money — a bank
     disclosure that vanishes exactly where there is most to disclose.
     reported_payouts sums the payout on EVERY row that has one, whatever basis
     that row was counted on, which is what "what reached the bank" has always
     meant. Falls back so an older response still says something. */
  const paidRaw = k && k.reported_payouts != null ? k.reported_payouts : k && k.accounted_payouts;
  const paid = paidRaw != null ? Number(paidRaw) : NaN;
  const alsoPaid = Number.isFinite(paid) && paid > 0 && Math.abs(paid - p.bank) >= 1
    ? ` The payout report for this window says ${money(paid)}, over its own reporting periods.`
    : '';
  return { label: 'Bank deposit', value: money(p.bank), long: true,
    sub: `${money(p.gross)} less the ${money(p.cash)} taken in cash — what the platforms `
      + `settle by transfer.${alsoPaid} No feed reports the transfer itself, so this is the `
      + 'remainder rather than a receipt' + grainClause(p, 'what was transferred') };
}

export function faresTile(k) {
  /* WHAT THE TRIP FEED PRICED, AND ITS RELATION TO THE MONEY BESIDE IT.
     ─────────────────────────────────────────────────────────────────────────
     This tile had three branches and three separate repairs, all of them about
     a caption describing a different measurement from the value above it. The
     operator's verdict on the result was that the fares calculation is
     confusing, and they were right for a reason none of those repairs touched:
     the tile shows AED 4,359 beside a Money in of AED 3,245 and says nothing
     that stops a reader adding them. Most of that 4,359 IS the 3,245, priced
     before the platform took its commission.

     Measured for the week 2026-09-01..09-07 on the driver this came in about:
     revenue 4,359.11 over 86 priced bookings; money in 3,245.50, of which
     2,742.50 is statement net and 503.00 is priced from bookings no statement
     covered. So 503.00 of the fares is money in and the rest is the same money
     seen from the trip side.

     The tile says that. It no longer says "not added to Money in, which counts
     each channel once and takes its payout where it has one" — a sentence
     about a basis rule that stopped being what Money in does. */
  const priced = k && k.revenue != null ? Number(k.revenue) : NaN;
  const p = moneyParts(k);
  /* THE PRE-COMMISSION CLAIM IS ONLY TRUE WHERE THE TWO FIGURES ARE ON THE
     SAME FOOTING, and on a short window they are not.
     ─────────────────────────────────────────────────────────────────────────
     "The rest is the same money, before the platform took its commission" says
     the fares are the larger, earlier version of Money in. That holds over a
     whole filing week. It is FALSE on a single day, because Money in's
     statement half is a weekly figure divided by seven — flat across the week,
     including the quiet days — while the fares are that day's actual rides.
     Measured on production for 2026-09-06: fares 415.23 against a Money in of
     448.44, the fares SMALLER than the figure they are supposed to precede, on
     36 of the 83 drivers who could show both. A caption that cannot be true of
     the numbers printed beside it is the defect this tile has already been
     fixed for three times.

     So the clause is gated on the same `shared` flag the money cards use, and
     where the two are not comparable the tile says why instead of asserting a
     relationship the arithmetic contradicts. */
  const bigger = !Number.isFinite(p.gross) || !Number.isFinite(priced) || priced >= p.gross;
  const alsoIn = p.shared
    ? ` — Net earnings beside it is a weekly statement shared across its days, so on a window `
      + 'this short the two do not line up'
    : !bigger
      ? ' — the same rides as Net earnings, measured on the trip feed instead of the statement'
      /* "of it" was true while the part no statement covered was taken at its
         fares. Since FIX-STATUS UNS an Uber trip there counts at its fare less
         Uber's own fee, so the figure is what Net earnings holds for those
         fares, not a slice of them, and the sentence says which. */
      : Number.isFinite(p.priced) && p.priced > 0
        ? ` — ${money(p.priced)} of Net earnings is money no statement covered, from these fares `
          + '(an Uber trip\u2019s less Uber\u2019s fee on it); '
          + 'the rest is the same money, before the platform took its commission'
        : ' — the same money as Net earnings, before the platform took its commission';
  if (Number.isFinite(priced) && priced > 0) {
    const on = (k.priced_trips != null && k.trips != null
      && Number(k.priced_trips) !== Number(k.trips))
      ? `priced on ${fmt(k.priced_trips)} of ${countOf(k.trips, 'booking')}`
      : 'priced on every booking here';
    return { label: 'Fares', value: money(priced), long: true, sub: on + alsoIn };
  }
  /* Uber's trip export carries no fare column, so `revenue` is null for most of
     this fleet however much they billed — and the statement's own fare line is
     the figure that exists instead. Kept, because the alternative was a dash
     over six figures of billing. */
  if (k && k.statement_fares) {
    return { label: 'Fares', value: money(k.statement_fares), long: true,
      sub: `the platform's own fare line, over ${countOf(k.statement_fare_periods, 'weekly statement')}`
        + ' — the gross the riders were charged, before the commission that '
        + 'makes it the Net earnings beside it' };
  }
  return { label: 'Fares', value: '—',
    sub: 'no trip carries a fare and no statement reports a fare line' };
}


/* ── the distance a distance was averaged over ────────────────────────────
   avg_km is kilometres per booking THAT REPORTS A DISTANCE, and the tile it
   sits under counts every booking. Measured on production 2026-09-04:
   Muhammad Khalid at days=365 has km 40,905 over 3,573 bookings — 11.4 km each
   — while avg_km reads 13.2, which is 40,905 over the 3,092 that carry a
   distance. Printed as "13.2 km a booking" that overstates by 15.5%, and the
   worst of the thirty busiest drivers (Wajid Ali Ameer Bakhsh, 21,155 km over
   2,674 bookings against 1,663 measured) overstates by 60.5%.

   The desktop driver page fixed this by naming the denominator it used, with
   the note "3,381 km over 269 trips is 12.6, and this said 14.8". The phone
   was ported without it, and so was the desktop vehicle page's own wording, so
   there were three sentences for one fact. This is the sentence.

   Both field spellings, because the two endpoints disagree: /api/driver/kpis
   carries trips_with_distance and /api/vehicle/kpis carries measured_trips. */
/* WHAT A PERCENTILE IS ALLOWED TO BE CALLED, in one place for both shells.
   ─────────────────────────────────────────────────────────────────────────
   Two false sentences came out of rendering /api/driver/standing's percentile
   straight, and both were measured on production for 2026-09-06:

     · "Days worked 1 · fleet median 1 · LOWEST IN THE FLEET", in the warn
       colour, on two of the five drivers sampled. On a one-day window almost
       everybody has days_worked 1, so nobody is BELOW anybody, so the
       percentile floors to 0 for the whole tied majority — and 0 was read as a
       rank. It is a tie. api/public/m/screens.js:947 said it; the desktop bar
       painted the same value --critical (api/public/driver.js:83).

     · "Cancellation rate 66.7% · fleet median 9.1% · LOWEST IN THE FLEET" on a
       driver who cancels seven times the median. The server inverts that
       metric so a HIGH percentile means fewer cancellations
       (api/driver_routes.js, pct('cancel', false)), so percentile 0 there is
       the WORST canceller in the fleet — and "lowest" reads as the fewest.
       The desktop carries a caption explaining the inversion; the phone
       carried the sentence with none.

   So the wording is rank-relative and direction-free — "top of the fleet",
   "bottom of the fleet", "top 24%" — which is true whichever way the metric
   was oriented, and a tie held by half the population or more is named as a
   tie rather than as a rank. `tied` comes back so a caller that paints a
   colour can decline to paint one; a tie is not an achievement and not a
   failing.

   Needs `tied` and `population` from the endpoint. Where an older response
   carries neither, the tie branch cannot fire and the phrasing degrades to
   what it always was, minus the two sentences above. */
export function standingNote(m) {
  const p = Number(m?.percentile);
  const tied = Number(m?.tied);
  const n = Number(m?.population);
  if (Number.isFinite(tied) && Number.isFinite(n) && n > 0 && tied > 1 && tied / n >= 0.5) {
    return { text: tied >= n ? 'the same as everyone measured' : 'level with most of the fleet',
      tone: null, tied: true };
  }
  if (!Number.isFinite(p)) return { text: null, tone: null, tied: false };
  return {
    text: p >= 100 ? 'top of the fleet'
      : p <= 0 ? 'bottom of the fleet'
        : p >= 50 ? `top ${100 - p}%` : `bottom ${p}%`,
    tone: p >= 75 ? 'good' : p <= 25 ? 'warn' : null,
    tied: false,
  };
}

export function avgKmSub(k, { noun = 'booking' } = {}) {
  const measured = k?.trips_with_distance ?? k?.measured_trips ?? null;
  const total = k?.trips ?? k?.bookings ?? null;
  const avg = k?.avg_km;
  if (avg == null || !Number.isFinite(Number(avg))) {
    return `no ${noun} here carries a usable distance`;
  }
  /* Only where it differs. Naming a denominator that is the same as the count
     already on the tile is noise, and the desktop is careful about that. */
  if (measured != null && total != null && Number(measured) !== Number(total)) {
    return `avg ${fmt(avg, 1)} km over the ${fmt(measured)} reporting one`;
  }
  return `avg ${fmt(avg, 1)} km a ${noun}`;
}

/* ── alerts per 100 km, and the two ways it can be a lie ──────────────────
   The server decides whether the rate exists — api/alert_coverage_sql.js is
   the statement of that rule, and it returns null with a reason for a dark
   feed, for a vehicle whose every alert is its own tracker losing power, and
   for a vehicle no telematics feed ever reached. What was left to the pages
   was PRINTING it, and four of them did it four ways: #unit/assets and
   #unit/drivers rendered fmt(0, 1) for the untracked cars, #vehicles painted
   the same 0.0 green, and only the driver Quality tab said "not measured".

   Two shapes of false zero, so both are handled here:
     - absent: an em-dash and the server's own reason, never a number, never a
       tone. A rate nobody measured must not be coloured as if it were good.
     - too small to print: Moses Bale is 1 alert over 3,029 km, which is 0.033
       per 100 km and rounds to the same "0" an untracked car printed. The
       server now keeps it non-zero (alertRate); this says so in words.

   Takes a row from any of the endpoints that publish the figure: the ledgers
   spell it alerts_per_100km, /api/alerts/by-driver spells it per_100km. */
export function alertRateFigure(r, { digits = 1 } = {}) {
  const v = r?.alerts_per_100km ?? r?.per_100km ?? null;
  const why = r?.alerts_per_100km_absent ?? r?.per_100km_absent ?? null;
  if (v == null || !Number.isFinite(Number(v))) {
    return { measured: false, value: null, text: '\u2014',
      title: why || 'Not measured. Nothing here says how far this car drove while the '
        + 'alert feed was up' };
  }
  const n = Number(v);
  const floor = 10 ** -digits;
  if (n > 0 && n < floor / 2) {
    return { measured: true, value: n, text: `<${fmt(floor, digits)}`,
      title: `${n} per 100 km — measured, and smaller than this column can print. It is not `
        + 'zero, which is what an unmeasured rate would show' };
  }
  return { measured: true, value: n, text: fmt(n, digits), title: null };
}

/* ── a tracker losing power is not a driving style ────────────────────────
   Four of the feed's five types are things a driver did; the fifth, Main Power
   Lost, is the box complaining about its own wiring. Ranked together they made
   L38439 and L39421 — 100% device fault — the two cleanest cars in the fleet,
   and the phone safety headline counts 14,961 of them as harsh driving.

   The split is the SERVER's: api/alert_coverage_sql.js owns the word list, and
   the endpoints that return per-type rows now mark each row `device` so no
   page has to guess. There is deliberately no word list here — a third copy of
   it is exactly the drift this codebase has been paying for.

   `classified` is false when not one row carries the flag, which means the
   endpoint feeding it has not been taught to send it. A page must then say the
   split is unavailable rather than print a total under a heading about harsh
   driving: the totals below count every row as driving in that case, which is
   the same safe direction the server takes for a type it has never seen. */
export function splitAlerts(rows, { count = 'n' } = {}) {
  const list = (rows || []).filter((r) => r && typeof r === 'object');
  const classified = list.some((r) => 'device' in r);
  const device = list.filter((r) => r.device === true);
  const driving = list.filter((r) => r.device !== true);
  const sum = (a) => a.reduce((x, r) => x + (Number(r[count]) || 0), 0);
  return { classified, driving, device,
    drivingN: sum(driving), deviceN: sum(device), total: sum(list) };
}

/* ══ THE PAGE CONTRACT ═════════════════════════════════════════════════════
   Reskin STEP 3 (docs/UI-REDESIGN-PLAN.md §3 "Page contract", SPEC §1): every
   page is 00 AT A GLANCE → 01 the hero chart → 02..n supporting marks → †
   what this page does not know → the footer with the principle line. These
   are the pieces a page is built from; each is opt-in, and a page that has
   not been converted keeps kpiRow and its own order.

   WHICH SKIN IS IN FORCE IS A TOKEN, NEVER THE ATTRIBUTE. STEP 2 set the
   rule for the charts (charts.js markForm(): the form is a custom property
   each skin declares) and test/arkiv_skin.test.mjs holds every module to it.
   The contract is the same kind of decision — which DOM a page builds — so
   it is asked the same way: app.css declares --pg-contract:0 for the old
   skin, arkiv.css declares 1, and a page asks contract(). No stylesheet (a
   test harness, a detached document) answers the old skin, which is what
   production draws. contract() itself is in pagemeta.js (imported at the
   head of this file and re-exported): the sign-in page asks it too. */

/* A channel's swatch, for a word that names it. SPEC L5.6: text never wears a
   channel colour; the identity sits BESIDE the word. The .sw.ch-* rules are
   app.css's, painted from --c-* in both skins. An unknown name gets no
   swatch rather than a borrowed one (L1: a mislabelled feed must look
   unidentified). */
export const swatch = (name) => {
  const k = channelKey(String(name ?? ''));
  return k ? `<i class="sw ch-${k}" aria-hidden="true"></i>` : '';
};

/* ── the delta ─────────────────────────────────────────────────────────────
   delta(value, { invert, unit, of, kind, d, na }) → markup.

   The COLOUR and the WORD follow the meaning (tokens.js semanticOf: better
   is --sem-pos, worse --sem-neg, no change --sem-neu); the GLYPH and the
   SIGN follow the arithmetic. So a fall in cancellations, where down is good
   (`invert`), is a GREEN ▼ −1.06 "better" — SPEC L3: "a measure where down
   is good gets a green down-arrow. The colour follows the meaning, never the
   arithmetic sign" — which is what the mockups draw. semanticOf's own glyph
   (▲ for every "better") is the design helper's shorthand and is not used
   for the arrow here.

   Ruling 4 (the operator, 2026-09-23): a LEVEL or a GAP may sit in the delta
   slot, always worded ("+24 against the fleet median"), never a bare arrow.
   So `kind: 'level'` or `'gap'` without `of` is a caller's mistake and
   throws where it is written, instead of printing an arrow that compares
   against nothing. A change over time says what it is against too, whenever
   the caller knows.

   Every semantic colour carries its glyph, its sign AND a screen-reader word
   (SPEC L3 "the one rule whose breach is invisible in a screenshot"). A
   value that could not be measured prints "not measured", or the caller's
   `na` — the true reason, in full ("not compared: …") — never an arrow,
   never a zero. `d` is the decimals printed, and a change
   that rounds to nothing at that precision is "no change", not a green +0.0. */
export function delta(value, { invert = false, unit = '', of = '', kind = 'change', d = 1,
  na = null } = {}) {
  if (kind !== 'change' && !of) {
    throw new TypeError(`delta(): a ${kind} in the delta slot must name what it is measured against `
      + '(ruling 4: always worded, never a bare arrow)');
  }
  const n = value == null || value === '' ? NaN : Number(value);
  if (!Number.isFinite(n)) {
    return `<span class="dlt dlt-na">${esc(na || 'not measured')}</span>`;
  }
  const r = Number(n.toFixed(d));
  const sem = semanticOf(r === 0 ? 0 : r, { invert });
  const cls = sem.word === 'better' ? 'positive' : sem.word === 'worse' ? 'negative' : 'neutral';
  const glyph = r > 0 ? '▲' : r < 0 ? '▼' : '–';
  const sign = r > 0 ? '+' : r < 0 ? '−' : '';
  const num = Math.abs(r).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
  const pc = unit === '%';
  return `<span class="dlt dlt-${cls}" title="${esc(sem.word)}">`
    + `<span class="dlt-g" aria-hidden="true">${glyph}</span>`
    + `<span class="dlt-v">${sign}${num}${pc ? '%' : ''}</span>`
    + (unit && !pc ? `<span class="dlt-u">${esc(unit)}</span>` : '')
    + (of ? `<span class="dlt-of">${esc(of)}</span>` : '')
    + `<span class="sr">${esc(sem.word)}</span></span>`;
}

/* ── the highlight, and its budget ─────────────────────────────────────────
   SPEC L4: emphasis is a FORM — a wash, a 3px rule inset to the figure's
   width, one weight step — never a louder colour, and the digits stay ink.
   MAY, one per band and at most three per page: the hero tile's value; one
   label on the hero chart (the endpoint or the extreme); the one figure in
   the absence band that sizes what is missing. MAY NOT: two in one band, an
   axis tick, inside a plot area, in a table body, on a figure that is absent.
   "A page carrying four highlights carries none."

   Enforced HERE, at run time, rather than trusted to each page: the 4th on a
   page, the 2nd in a band, anything inside an <svg> or a <tbody>, and any
   absent figure are refused, and the refusal says which rule (bin/
   render-audit.mjs checks the rendered page the same way, after the fact).
   `token` is the governing token: 'ink' (the default), 'pos' or 'neg' for a
   figure with a direction, or a channel's name for a figure that belongs to
   one channel. The figure's contents are wrapped in one inline-block
   span.hl, so the wash and the rule are the width of the figure, not of its
   tile. Returns { applied, why }. */
export const HL_BUDGET = Object.freeze({ page: 3, band: 1 });
const HL_BAND = '[data-band], .panel, .vdct, .absband, .pagefoot';
const HL_ABSENT = '.t-na, .absb-none, .dlt-na, [data-absent]';
const hlTokens = (t) => {
  if (t === 'pos') return ['--w-pos', '--sem-pos'];
  if (t === 'neg') return ['--w-neg', '--sem-neg'];
  const k = t && t !== 'ink' ? channelKey(String(t)) : null;
  return k ? [`--w-${k}`, `--c-${k}`] : ['--w-ink', '--ink'];
};
export function highlight(node, token = 'ink') {
  const no = (why) => ({ applied: false, why });
  if (!node || node.nodeType !== 1) return no('nothing to highlight');
  if (node.closest('svg')) return no('inside a plot area (SPEC L4)');
  if (node.closest('tbody')) return no('inside a table body (SPEC L4)');
  if (node.closest(HL_ABSENT) || node.querySelector(HL_ABSENT)) {
    return no('an absent figure is explained, never emphasised (SPEC L4, L5.8)');
  }
  const band = node.closest(HL_BAND);
  if (band && band.querySelector('.hl')) return no(`this band already carries its ${HL_BUDGET.band}`);
  let page = node.closest('#view, .m-fallback');
  if (!page) { page = node; while (page.parentElement) page = page.parentElement; }
  if (page.querySelectorAll('.hl').length >= HL_BUDGET.page) {
    return no(`this page already carries ${HL_BUDGET.page} — a page carrying four carries none`);
  }
  const [wash, rule] = hlTokens(token);
  const w = document.createElement('span');
  w.className = 'hl';
  w.style.setProperty('--hl-wash', `var(${wash})`);
  w.style.setProperty('--hl-rule', `var(${rule})`);
  while (node.firstChild) w.append(node.firstChild);
  node.append(w);
  return { applied: true, why: null };
}

/* ── 00 · AT A GLANCE ──────────────────────────────────────────────────────
   glance(host, tiles): the page's important numbers, never below the fold.
   Built ON kpiTile (see glanceExtras above), so .kpi, .kpi .l, .kpi .n and
   data-kpi — which a dozen tests find — are all still there, and each tile
   also carries SPEC's tile/t-l/t-v names. A six-column grid (arkiv.css), so
   4, 5 or 6 tiles share one rhythm and the HERO spans two at --d6. Exactly
   one hero: the first tile marked `hero`, or the first tile. The hero's
   value carries the page's one counted highlight in this band, in its
   channel's tokens when it belongs to one channel, else ink — unless it is
   absent, which is explained and never emphasised. */
export function glance(host, tiles) {
  const list = (tiles || []).filter(Boolean);
  let hero = list.findIndex((t) => t.hero);
  if (hero < 0) hero = 0;
  const items = list.map((t, i) => ({ ...t, glance: true, hero: i === hero }));
  host.classList.add('kpis', 'glance');
  host.dataset.band = 'glance';
  host.innerHTML = kpiTiles(items);
  const h = items[hero];
  const node = host.children[hero]?.querySelector('.n');
  if (h && node) highlight(node, h.hl || (h.channel ? h.channel : 'ink'));
  return host;
}

/* RULING 7 (plan §1): the verdict is 00's statement, and its figure is not
   repeated as a tile. Two converted pages did repeat it — #playbook's verdict
   and its "Money already earned" hero printed the same AED figure one above
   the other, and #revenue's "Accounted for" did whenever its verdict was the
   accounted total — because the verdict's figure is chosen at run time and a
   page cannot know in advance which tile it will match. So the page passes
   the figure it actually gave verdict(), and the tile printing exactly that
   is taken out of the list and handed back, for the page to keep its
   sub-line in words (nothing it said is lost). A tile that is ABSENT (`na`)
   is never matched: a reason is not a figure. No tile matches → nothing is
   dropped. */
export function notRepeated(tiles, figure) {
  const list = (tiles || []).filter(Boolean);
  const f = figure == null ? '' : String(figure).trim();
  const i = f ? list.findIndex((t) => !t.na && String(t.value ?? '').trim() === f) : -1;
  return i < 0 ? { tiles: list, dropped: null }
    : { tiles: list.filter((_, j) => j !== i), dropped: list[i] };
}

/* ── the old tile row, as a 00 band (the page phase, S7) ───────────────────
   Most pages converted in the page phase carry a kpiRow whose tiles are
   right and whose treatment is not: a tone on a level (a green or amber
   fill on a count), a bare "—" for a figure that could not be measured, and
   sometimes the verdict's own figure printed again one line below it. Each
   page was redoing the same three fixes by hand. This does them once:
     · tone is dropped — a level is not better or worse (L3);
     · a tile whose value is a bare dash (or missing) becomes ABSENT, with
       the reason the caller names for it in `reasons[label]` — never an
       invented one; with no named reason the tile's own sub-line is used,
       which on these pages is where the reason already lives;
     · notRepeated() takes out the tile printing the verdict's figure
       (ruling 7) and hands it back as `dropped`.
   Tiles carrying `html` (a pill, a composed figure) are left as they are. */
export function bandTiles(tiles, { figure = null, reasons = {} } = {}) {
  const bare = (v) => v == null || ['', '-', '—', '\u2014'].includes(String(v).trim());
  const list = (tiles || []).filter(Boolean).map((t) => {
    if (t.na || t.html) return { ...t, tone: null };
    if (bare(t.value)) {
      return { label: t.label, na: reasons[t.label] || t.sub || 'not measured in this window',
        ...(t.key ? { key: t.key } : {}), ...(t.hero ? { hero: true } : {}) };
    }
    return { ...t, tone: null };
  });
  return notRepeated(list, figure);
}

/* The 00 band's frame: the section, its numbered head, a host for the
   verdict and one for the tiles, appended to `root`. */
export function glanceBand(root, note = null) {
  const band = el('section', 'cband');
  const vHost = el('div');
  const tilesHost = el('div');
  band.append(secHead('00', 'At a glance', note), vHost, tilesHost);
  root.append(band);
  return { band, vHost, tilesHost };
}

/* ── a numbered section head ───────────────────────────────────────────────
   For a band a page builds by hand — 00 AT A GLANCE and the † absence band.
   An ordinary panel() is already numbered: arkiv.css prints 01, 02… before
   its <h3> from a CSS counter. `idx` null takes the NEXT number from that
   same counter, so an absence band after seven panels reads 08 without the
   page counting its own panels; a string ('00') is printed as it is. Named
   .sechd, not b.css's .sec-*: the live .sec is a button class (namespace,
   don't paste). */
export function secHead(idx, name, note = null) {
  const h = el('div', 'sechd');
  const t = el('div', 'sechd-t');
  const i = el('span', idx == null ? 'sechd-idx sechd-auto' : 'sechd-idx', idx == null ? '' : esc(idx));
  i.setAttribute('aria-hidden', 'true');
  t.append(i, el('h2', 'sechd-name', esc(name)));
  h.append(t);
  if (note != null && note !== '') {
    const n = el('div', 'sechd-note');
    if (note instanceof Node) n.append(note); else n.textContent = String(note);
    h.append(n);
  }
  return h;
}

/* ── † WHAT THIS PAGE DOES NOT KNOW ────────────────────────────────────────
   absenceBand(host, [{ label, fig | none, why, hl, html }]). A band of up to
   four cells (more wrap to a second row): the size of what is missing in
   Karla 600 --d5 ink-2, and the TRUE reason under it at reading size. `none`
   is the word printed where there is no figure to size the gap ("None", "Not
   recorded"). At most one highlight, on the figure that sizes the gap (`hl`),
   in ink: never a semantic hue — a missing number is not bad news, it is
   missing (SPEC L5.9). `why` is text; `html: true` lets a caller that owns
   the escaping pass markup (a link to the page that explains more). */
export function absenceBand(host, cells, { idx = null, name = '† What this page does not know',
  note = 'The true reason for each' } = {}) {
  const wrap = el('section', 'absence');
  wrap.append(secHead(idx, name, note));
  const band = el('div', 'absband');
  band.dataset.band = 'absence';
  let sized = null;
  (cells || []).filter(Boolean).forEach((c) => {
    const cell = el('div', 'absb-cell');
    cell.append(el('span', 'absb-lab', esc(c.label)));
    const hasFig = c.fig != null && c.fig !== '';
    const fig = el('div', hasFig ? 'absb-fig' : 'absb-fig absb-none',
      esc(hasFig ? c.fig : (c.none || 'None')));
    cell.append(fig);
    if (c.why) cell.append(el('p', 'absb-why', c.html ? c.why : esc(c.why)));
    band.append(cell);
    if (c.hl && hasFig && !sized) sized = fig;
  });
  wrap.append(band);
  host.append(wrap);
  if (sized) highlight(sized, 'ink');
  return wrap;
}

/* ── the footer: basis, the principle, the colophon ────────────────────────
   The principle line is the SHELL's, printed on every page with no per-page
   work: index.html carries it in <footer id="pageFoot">, after #view, inside
   #app. A view fills the two parts that are its own — the BASIS paragraph
   (what the page was built from; stampSource puts sourceLine()'s .srcline
   here under the contract) and the right-hand mono COLOPHON — and render()
   clears both on every navigation, so a page never wears the last one's.
   Passing a key as `undefined` leaves that part alone, so the view and the
   shell can each fill theirs.

   ON THE PHONE the shell footer is hidden with the rest of #app, and
   m/screens.js fallback() renders the desktop driver and vehicle tabs inside
   #m (the plan review). Called with the view's `host`, pageFoot() writes into
   the shell only when that host is inside #view; anywhere else it appends
   its own footer — the same three parts, principle included — to the end of
   the host, so the basis and the principle reach the phone too. */
function footShape(foot) {
  const text = el('div', 'pf-text');
  text.append(el('div', 'pf-basis'), el('p', 'pf-principle', esc(PRINCIPLE)));
  foot.append(text, el('div', 'pf-colophon'));
  return foot;
}
export function pageFoot({ basis, colophon } = {}, host = null) {
  if (typeof document === 'undefined') return null;
  /* A DETACHED host is a render the reader has already left. render() gives
     every page a fresh #view (freshView() in app.js replaces the node), and
     the node it replaced keeps id="view", so `host.closest('#view')` below
     matched the stale node itself and wrote the old page's colophon into
     the shell's #pageFoot, under the page the reader had moved to. Reproduced
     (reskin review, 2026-09-23): hold /api/drivers/leaderboard back on
     #overview under the Arkiv skin, open #settings, and the Settings footer
     read "This month · Dubai time · 2,043 bookings counted · AED …". A host
     that is no longer in the document has no footer to write. */
  if (host && !host.isConnected) return null;
  const shell = document.getElementById('pageFoot');
  let foot = null;
  if (shell && (!host || host.closest?.('#view'))) foot = shell;
  else if (host) {
    foot = [...host.children].find((c) => c.classList.contains('pf-inline')) || null;
    if (!foot) {
      foot = footShape(el('footer', 'pagefoot pf-inline'));
      host.append(foot);
    }
  }
  if (!foot) return null;
  if (basis !== undefined) {
    const b = foot.querySelector('.pf-basis');
    b.innerHTML = '';
    if (basis != null) b.append(basis instanceof Node ? basis : el('p', 'pf-p', esc(basis)));
  }
  if (colophon !== undefined) {
    foot.querySelector('.pf-colophon').innerHTML = (colophon == null ? [] : [].concat(colophon))
      .filter((x) => x != null && x !== '').map((x) => `<span>${esc(x)}</span>`).join('');
  }
  return foot;
}
export function clearPageFoot() {
  const f = typeof document !== 'undefined' ? document.getElementById('pageFoot') : null;
  if (!f) return;
  f.querySelectorAll('.pf-basis, .pf-colophon').forEach((n) => { n.innerHTML = ''; });
}
