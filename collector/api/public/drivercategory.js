/* DRIVER CATEGORY — who each driver is to the company, set by a person from HR.
   ─────────────────────────────────────────────────────────────────────────
   docs/DRIVER-CATEGORY-PLAN.md §4, phase 1; FIX-STATUS DCT. The operator,
   2026-12-17: "we categorize using HR inputs by a human in a new page Driver
   Category". Company (New Driver · Commissioned Driver · Fixed Salary
   Driver), Investor, Cancelled — or Not yet set, which is shown as a state of
   its own and never defaulted.

   ── WHAT THE PAGE DOES ─────────────────────────────────────────────────
   Counts per category, each a filter (#driver-category/<key>). The five
   flags, each a filter too (#driver-category/<key>/<flag>). One table of
   people. A name opens the driver page; History opens his changes here. Tick
   rows and set them together, or press Set on one row. A save appends a dated
   row — nothing is ever overwritten — and the whole page is drawn again from
   a fresh read, so the counts and flags move with it.

   ── WHO MAY SET ────────────────────────────────────────────────────────
   A signed-in HR officer, Operations manager or Owner (cap
   drivers.categorise). Everyone else reads; the form is not drawn and the
   page says why. The server refuses a visitor even while sign-in is optional
   (api/driver_category_routes.js categoriserOf), because every row records
   who set it.

   ── WHAT A ROLE DOES NOT SEE IS SAID, NOT GUESSED ─────────────────────
   The HR officer holds no bookings (BK) and no cash (CASH); the Operations
   manager no HR rows (HR) and no cash. The gate turns those fields into null,
   and the first build drew a null last trip as "never", counted the hidden
   flags as 0 and, by hiding everyone with no last trip, left the HR officer
   a default table without the very people HR has to categorise (the review
   of 2026-12-17). Every such cell, count and scope now says "not shown to
   your role", and a role without bookings sees everyone by default.

   ── WHAT IT WILL NOT SAY ───────────────────────────────────────────────
   It does not show a balance as nought when nothing is recorded: "owes"
   reads "nothing recorded" with the reason. It does not call a cancelled
   driver "still live" on the hotel channel's word, nor on a platform row
   the latest roster read did not see. And a change dated behind a later one
   is SAVED but not in force; the page says which change still applies. */
import { el, esc, panel, note, loading, kpiRow, tableFrom, entity, pill, fmt, money, countOf, dateStr, sourceLabel, tabBar } from './ui.js';
import { api, href, currentGen, alive, personAddr } from './data.js';
import { who, canDo, post, fleetLabel, levelOf } from './access.js';
import { dubaiDay } from './tz.js';
import { investorFees } from './investor_fees.js';
import {
  CAT_KEYS, CAT_KEY_LABEL, SUB_LONG, REASON_LABEL, catKey, catMatches, catText, catBadge, shortDay,
  TIER_KEYS, TIER_KEY_LABEL, tierKey, tierBadge, monthLong,
} from './category.js';

const FLAGS = Object.freeze([
  ['drove_after', 'Drove after his last working day', 'bad', 'BK'],
  ['still_live', 'Still live on a platform or holding a car', 'bad', 'COND'],
  ['owes', 'Still owes money', 'warn', 'CASH'],
  ['not_set', 'Not yet set, and driving', 'warn', 'BK'],
  ['nearing_90', 'New Driver nearing day 91', 'plat', null],
]);
const FLAG_KEYS = FLAGS.map((f) => f[0]);
/* "owes" is a flag only when there is a debt; the other states are facts. */
const flagOn = (r, k) => (k === 'owes' ? r.flags?.owes?.state === 'owes' : Boolean(r.flags?.[k]));
const ACTIVE_DAYS = 180;
const CLASS_WORD = { BK: 'bookings', CASH: 'driver cash', HR: 'HR rows', COND: 'platform standing', VEH: 'cars' };
const todayIso = () => dubaiDay();
const daysAgo = (d) => (d ? Math.floor((Date.parse(`${todayIso()}T00:00:00Z`) - Date.parse(`${d}T00:00:00Z`)) / 864e5) : null);
const withheldCell = (cls) => `<span class="ent-off" title="${esc(CLASS_WORD[cls] || cls)} are not shown to your role">not shown</span>`;
/* A save's answer, carried across the redraw that follows it. */
let flash = null;

/** The flag chips for one row, each with its evidence in the title. */
export function flagChips(r) {
  const f = r.flags || {};
  const out = [];
  if (f.drove_after) {
    out.push(pill('drove after last day', 'bad', `${countOf(f.drove_after.days, 'day')} with a completed booking after `
      + `${shortDay(f.drove_after.last_working_day)} (${fmt(f.drove_after.trips)} trips), the last on ${shortDay(f.drove_after.last_day)}`));
  }
  if (f.still_live) {
    const bits = (f.still_live.accounts || []).map((a) => `${sourceLabel(a.platform)} account ${a.state} (roster read ${shortDay(a.seen)})`);
    if (f.still_live.car) bits.push(`car ${f.still_live.car.plate} on his account on ${shortDay(f.still_live.car.day)}`);
    out.push(pill('still live', 'bad', bits.join('; ') || 'the evidence is not shown to your role'));
  }
  if (f.owes?.state === 'owes') out.push(pill(`owes ${money(f.owes.amount)}`, 'warn', 'advances and deductions outstanding on his driver account; cash he may hold is not in this figure'));
  else if (f.owes?.state === 'credit') out.push(`<span class="dim" title="advances and deductions net in his favour">in credit ${esc(money(-f.owes.amount))}</span>`);
  else if (f.owes?.state === 'nothing_recorded') out.push(`<span class="ent-off" title="${esc(f.owes.reason || '')}">owes: nothing recorded</span>`);
  else if (f.owes?.state === 'settled') out.push('<span class="dim" title="advances and deductions net to nothing">owes nothing</span>');
  if (f.not_set) out.push(pill('not yet set', 'warn', `${fmt(r.trips_recent)} completed bookings in the last 60 days and no category`));
  if (f.nearing_90) {
    out.push(pill(f.nearing_90.days_left < 0 ? 'day 91 passed' : `day 91 in ${f.nearing_90.days_left}d`, 'plat',
      `New since ${shortDay(r.new_since)}; moved to Commissioned on ${shortDay(f.nearing_90.day91)}`));
  }
  return out.join(' ');
}

export function canCategorise() {
  return who.signedIn === true && who.kind === 'user' && !who.preview && canDo('drivers.categorise');
}

/* The two tabs: who is in which category, and the tiers. */
const TABS = [{ id: 'categories', label: 'Categories' }, { id: 'tiers', label: 'Tiers' }];
/* WHAT THE TIER FIGURE IS (CAL-K5, 2026-12-17; TIERNET, 2026-12-18). The
   column was headed "Net money in" while Bolt and Yango sat in it at their
   trip prices BEFORE their commission (2.9% of November's base, 18% of one
   driver's). The operator then decided Bolt and Yango count AFTER their
   commission (src/driver_tiers.js header): Bolt's own net per booking it
   sent an order for, Yango's own fee per booking from its payment ledger,
   and otherwise the share each platform kept of the month's bookings it did
   send orders for — measured per month and sent by the route as
   `commission` {bolt, yango: {kept, bookings}}. The figure is said wherever
   it is named: the month's sentence states the month's measured shares, the
   threshold form (which serves every month) the rule. The hotel stays at its
   fares, and the sentence says its own platform fee is not taken off —
   that was not part of the decision. */
/* Each sentence says exactly what the share was measured on (the review of
   TIERNET, 2026-12-18). Bolt sent orders for 298 November 2026 bookings, but
   the share is over the 144 of them that carry a price (src/driver_tiers.js
   kept: priced, in the money); "the 144 bookings it did send orders for" was
   not true. Yango's own figure is a fee in its payment ledger, not an order,
   so the rule names both sources. And Bolt's share is said as what it is,
   1 − Σ Bolt's net / Σ price, not "what Bolt kept": a Bolt trip price is
   ride + booking fee − tip, so on tipped orders the two part (November
   2026: 30.34% against 30.36% for commission + booking fee, which rounds
   to a different figure). */
const TIER_BASIS_RULE = 'Money in is after each platform\u2019s commission: Uber after its fee; Bolt and Yango after theirs \u2014 the platform\u2019s own figure for every booking it gave one for (Bolt\u2019s order, Yango\u2019s payment ledger), otherwise less the share it kept of that month\u2019s priced bookings it did give one for; the hotel at its fares, its platform fee not taken off.';
/* A MONTH WORKED OUT BEFORE THE BASE WAS NETTED (the review of TIERNET).
   Its rows carry no commission basis, so the route's `commission` is null,
   and their figure is driver_day.money: Bolt and Yango at their trip PRICES.
   This fell through to the netted rule, so the page said "after each
   platform's commission" over gross figures. On production that is every
   November 2026 row from the deploy until the next tier pass (00:20 or 12:20
   Dubai) works the month out again. A month not yet final is last month,
   and the pass works last month out at every run. */
const tierBasisBefore = (m, final) => `Money in for ${m} was worked out before Bolt and Yango counted after their commission: Uber after its fee, Bolt and Yango at their trip prices before their commission, the hotel at its fares.${final ? '' : ' It is worked out again, after their commission, at the next run (00:20 or 12:20 Dubai).'}`;
const pctOf = (k) => `${(Number(k) * 100).toFixed(1)}%`;
/* `c` is the route's month basis; null either because the reader does not
   hold EARN (shaped away: the rule, with no figures behind it) or because
   the month was worked out before the base was netted (above). */
function tierBasis(c, month, { noEarn = false, final = false } = {}) {
  if (noEarn) return TIER_BASIS_RULE;
  if (!c) return tierBasisBefore(monthLong(month), final);
  const m = monthLong(month);
  const part = (x, have, none) => (!x || x.kept == null ? none : have(pctOf(x.kept), fmt(x.bookings)));
  const bolt = part(c.bolt,
    (p, n) => `Bolt after its commission \u2014 Bolt\u2019s own net for each booking it sent an order for (its commission and the rider\u2019s booking fee off), otherwise less the ${p} by which Bolt\u2019s own net fell short of the price on the ${n} priced ${m} bookings it did send orders for`,
    `Bolt sent no order for a priced ${m} booking, so its commission could not be measured \u2014 a driver with Bolt money it sent no order for has no tier`);
  const yango = part(c.yango,
    (p, n) => `Yango after its commission \u2014 less its own fee for each booking its payment ledger carries one for, otherwise less the ${p} Yango kept of the price of the ${n} priced ${m} bookings the ledger carries a fee for`,
    `Yango\u2019s payment ledger carries no fee for a priced ${m} booking, so its commission could not be measured \u2014 a driver with Yango money it carries no fee for has no tier`);
  return `Money in is after each platform\u2019s commission: Uber after its fee; ${bolt}; ${yango}; the hotel at its fares, its platform fee not taken off.`;
}
const tabs = (on) => tabBar(TABS, on, (id) => (id === 'tiers' ? href('driver-category', 'tiers') : href('driver-category')));

export async function renderDriverCategory(root, param = null, sub = null) {
  if (param === 'tiers') return renderTiers(root, sub);
  const gen = currentGen();
  root.append(tabs('categories'));
  const want = CAT_KEYS.includes(param) ? param : 'all';
  const wantFlag = FLAG_KEYS.includes(sub) ? sub : null;
  const tilesP = panel('Who is in which category', 'Set by a person from HR\u2019s information. Click a count to show only those people.', 'dcat-counts');
  const flagsP = panel('Flags', 'What needs a person\u2019s attention. Click one to show only those people.', 'dcat-flags');
  const editP = panel('Set a category', null, 'dcat-edit');
  const histP = panel('History', null, 'dcat-history');
  histP.panel.hidden = true;
  const tblP = panel('People', null, 'dcat-people');
  root.append(tilesP.panel, flagsP.panel, editP.panel, histP.panel, tblP.panel);
  loading(tilesP.body); loading(tblP.body);

  let data;
  try { data = await api(`/api/driver-category?_=${Date.now()}`); } catch (e) {
    if (!alive(gen)) return;
    tilesP.body.innerHTML = ''; tblP.body.innerHTML = '';
    tilesP.body.append(note(`The categories could not be read: ${e.message || e}`, 'bad'));
    flagsP.panel.remove(); editP.panel.remove();
    return;
  }
  if (!alive(gen)) return;
  const rows = data.rows || [];
  const rules = data.rules || {};
  const byId = new Map(rows.map((r) => [r.person_id, r]));
  /* What this reader's role does not see: from the answer's own _withheld,
     and from the role's levels (a class with nothing to hide in this answer
     is still not the reader's). */
  const wh = data._withheld || {};
  /* The route says what this reader sees on it (data.sees): the HR officer
     sees bookings and driver cash HERE though his role holds neither
     elsewhere. Failing that, the role's own levels. */
  const hidden = (cls) => Boolean(cls) && (cls in wh
    || (data.sees && cls in data.sees ? data.sees[cls] !== true : levelOf(cls) !== 'F'));
  const noBK = hidden('BK');
  const picked = new Set();
  const state = { term: '', everyone: noBK, tierK: '' };
  const inScope = (r) => state.everyone || r.category || (r.last_trip && daysAgo(r.last_trip) <= ACTIVE_DAYS);

  /* ── the counts ───────────────────────────────────────────────────── */
  const cnt = (k) => rows.filter((r) => catMatches(r, k)).length;
  tilesP.body.innerHTML = '';
  tilesP.body.append(kpiRow([
    { label: 'Company', value: fmt(cnt('company')), key: 'company', to: href('driver-category', 'company', wantFlag),
      sub: `${fmt(cnt('company.new'))} new · ${fmt(cnt('company.commissioned'))} commissioned · ${fmt(cnt('company.fixed_salary'))} fixed salary` },
    { label: 'Investor', value: fmt(cnt('investor')), key: 'investor', to: href('driver-category', 'investor', wantFlag) },
    { label: 'Cancelled', value: fmt(cnt('cancelled')), key: 'cancelled', to: href('driver-category', 'cancelled', wantFlag) },
    { label: 'Not yet set', value: fmt(cnt('unset')), key: 'unset', tone: cnt('unset') ? 'warn' : null,
      to: href('driver-category', 'unset', wantFlag),
      sub: noBK ? 'who of them is driving is not shown to your role (bookings)'
        : `${fmt(rows.filter((r) => !r.category && r.last_trip && daysAgo(r.last_trip) <= ACTIVE_DAYS).length)} of them drove in the last ${ACTIVE_DAYS} days` },
  ]));
  tilesP.body.append(el('p', 'cap', `Every person record is here: ${countOf(rows.length, 'person', 'people')}. `
    + `Showing ${want === 'all' ? 'every category' : esc(CAT_KEY_LABEL[want])}${wantFlag ? `, flagged \u201c${esc(FLAGS.find((f) => f[0] === wantFlag)[1].toLowerCase())}\u201d` : ''}. `
    + `<a href="${href('driver-category')}">Show all</a>`));
  const notShown = ['BK', 'CASH', 'HR', 'COND'].filter(hidden);
  if (notShown.length) {
    tilesP.body.append(note(`Your role does not see ${notShown.map((c) => CLASS_WORD[c]).join(', ')}, so the cells and flags built on them `
      + 'say \u201cnot shown\u201d rather than a value. The Owner can change what a role sees on the Access page.'));
  }

  /* ── the flags ────────────────────────────────────────────────────── */
  flagsP.body.innerHTML = '';
  const fl = el('div', 'dcat-flagrow');
  fl.innerHTML = FLAGS.map(([k, label, tone, cls]) => {
    if (hidden(cls)) {
      return `<span class="pill dim" data-flag="${k}" title="${esc(CLASS_WORD[cls])} are not shown to your role">${esc(label)} \u00b7 not shown</span>`;
    }
    const n = rows.filter((r) => flagOn(r, k)).length;
    const on = wantFlag === k;
    return `<a class="pill ${n ? tone : 'dim'}${on ? ' on' : ''}" data-flag="${k}" href="${on ? href('driver-category', want === 'all' ? null : want) : href('driver-category', want === 'all' ? 'all' : want, k)}">${esc(label)} \u00b7 ${fmt(n)}</a>`;
  }).join(' ');
  flagsP.body.append(fl);
  flagsP.body.append(el('p', 'cap', [
    'The first three judge a cancellation \u2014 the one in force, or one dated ahead.',
    esc(data.notes?.still_live || ''), esc(data.notes?.owes || ''),
    `Not yet set counts people with a completed booking in the last ${fmt(rules.not_set_days || 60)} days.`,
    `A New Driver moves to Commissioned on day ${fmt((rules.new_days || 90) + 1)} counted from his \u201cNew since\u201d date, by the daily job; he is flagged ${fmt(rules.nearing_days || 14)} days before.`,
  ].filter(Boolean).join(' ')));

  /* ── the editor ───────────────────────────────────────────────────── */
  const editable = canCategorise();
  editP.body.innerHTML = '';
  if (!editable) {
    editP.body.append(note(who.signedIn
      ? 'Your role reads categories but does not set them. The HR officer, the Operations manager and the Owner set them.'
      : 'Sign in to set a category: every change records who made it. The HR officer, the Operations manager and the Owner set them.'));
  } else {
    const f = el('form', 'dcat-form');
    f.innerHTML = `
      <p class="cap" id="dcf-who">Tick people in the table, or press <b>Set</b> on one row.</p>
      <div class="dcf-grid">
        <label>Category <select name="category" required>
          <option value="">Choose…</option><option value="company">Company</option>
          <option value="investor">Investor</option><option value="cancelled">Cancelled</option></select></label>
        <label data-for="company">Subcategory <select name="subcategory">
          ${Object.entries(SUB_LONG).map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join('')}</select></label>
        <label>Effective from <input type="date" name="effective_from"></label>
        <label data-for="new">New since <input type="date" name="new_since"></label>
        <label data-for="cancelled">Last working day <input type="date" name="last_working_day"></label>
        <label data-for="cancelled">Cancellation date <input type="date" name="cancelled_on"></label>
        <label data-for="cancelled">Reason <select name="cancel_reason">
          ${Object.entries(REASON_LABEL).map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join('')}</select></label>
        <label class="wide">Note <input type="text" name="note" maxlength="500" placeholder="Optional; required when the reason is Other"></label>
      </div>
      <p class="cap" id="dcf-hint"></p>
      <div class="dcf-act"><button type="submit" class="btn primary">Save</button> <button type="button" class="btn" id="dcf-clear">Clear the selection</button></div>
      <div id="dcf-out"></div>`;
    editP.body.append(f);
    const $f = (n) => f.elements.namedItem(n);
    const sync = () => {
      const c = $f('category').value;
      const isNew = c === 'company' && $f('subcategory').value === 'new';
      f.querySelectorAll('[data-for]').forEach((l) => { l.hidden = l.dataset.for === 'new' ? !isNew : l.dataset.for !== c; });
      const n = picked.size;
      f.querySelector('#dcf-who').innerHTML = n
        ? `Setting <b>${countOf(n, 'person', 'people')}</b>: ${[...picked].slice(0, 6).map((id) => esc(byId.get(id)?.name || `p${id}`)).join(', ')}${n > 6 ? ', \u2026' : ''}.`
        : 'Tick people in the table, or press <b>Set</b> on one row.';
      f.querySelector('#dcf-hint').textContent = c === 'cancelled'
        ? 'A cancellation takes effect on its cancellation date unless you give another date.'
        : isNew
          ? `A tier needs the category to cover a whole month, so date it from when he actually started. Day ${(rules.new_days || 90) + 1} is New since + ${rules.new_days || 90} days. Left empty: his current start if he is already a New Driver, otherwise the effective date. A start already ${rules.new_days || 90} days gone is moved to Commissioned at the next daily run.`
          : 'Left empty, the effective date is today. A change dated before a later one is kept, but the later one still applies.'
            + (c === 'company' || c === 'investor'
              ? ' A tier needs the category to cover a whole month: for last month\u2019s tier, date it from when he actually started.' : '');
      f.querySelector('button[type=submit]').disabled = !n;
    };
    f.oninput = sync;
    f.querySelector('#dcf-clear').onclick = () => { picked.clear(); drawTable(); sync(); };
    f.onsubmit = async (ev) => {
      ev.preventDefault();
      const out = f.querySelector('#dcf-out');
      const c = $f('category').value;
      const body = { person_ids: [...picked], category: c, effective_from: $f('effective_from').value || null, note: $f('note').value || null };
      if (c === 'company') body.subcategory = $f('subcategory').value;
      if (c === 'company' && body.subcategory === 'new' && $f('new_since').value) body.new_since = $f('new_since').value;
      if (c === 'cancelled') Object.assign(body, { last_working_day: $f('last_working_day').value || null, cancelled_on: $f('cancelled_on').value || null, cancel_reason: $f('cancel_reason').value });
      out.innerHTML = '';
      try {
        const r = await post('/api/driver-category', body);
        const said = [`Saved for ${countOf(r.written, 'person', 'people')}.`];
        if (r.unchanged?.length) said.push(`${countOf(r.unchanged.length, 'person', 'people')} already had exactly this, so nothing was added for them.`);
        for (const s of r.shadowed || []) {
          said.push(`${byId.get(s.person_id)?.name || `p${s.person_id}`}: kept, but a later change still applies today \u2014 ${catText(s.current)} from ${shortDay(s.current.since)}.`);
        }
        for (const m of r.will_move || []) {
          said.push(`${byId.get(m.person_id)?.name || `p${m.person_id}`}: New since ${shortDay(m.new_since)}, so day 91 (${shortDay(m.day91)}) has passed \u2014 he will be moved to Commissioned at the next daily run.`);
        }
        /* Drawn again from a fresh read, so the counts, the flags and the
           table all show the save; the answer rides across the redraw. */
        flash = { text: said.join(' '), tone: r.shadowed?.length || r.will_move?.length ? 'warn' : 'ok' };
        if (alive(gen)) window.dispatchEvent(new HashChangeEvent('hashchange'));
      } catch (e) { out.append(note(e.body?.detail || e.message || String(e), 'bad')); }
    };
    editP.sync = sync;
    editP.fill = (r) => {
      $f('category').value = r.category || '';
      if (r.subcategory) $f('subcategory').value = r.subcategory;
      $f('effective_from').value = '';
      $f('new_since').value = r.new_since || '';
      $f('last_working_day').value = r.last_working_day || '';
      $f('cancelled_on').value = r.cancelled_on || '';
      if (r.cancel_reason) $f('cancel_reason').value = r.cancel_reason;
      $f('note').value = '';
      sync();
      editP.panel.scrollIntoView({ block: 'nearest' });
    };
    sync();
    if (flash) { f.querySelector('#dcf-out').append(note(flash.text, flash.tone)); flash = null; }
  }

  /* ── one person's history ─────────────────────────────────────────── */
  /* Each click is numbered: an answer for an earlier click that lands after a
     later one is dropped, or A's history would sit under B's name (the
     review of 2026-12-17). */
  let histSeq = 0;
  const openHistory = async (id) => {
    const mine = ++histSeq;
    histP.panel.hidden = false;
    histP.body.innerHTML = ''; loading(histP.body);
    histP.panel.querySelector('h3').textContent = `History \u2014 ${byId.get(id)?.name || `p${id}`}`;
    try {
      const h = await api(`/api/driver-category/${id}/history?_=${Date.now()}`);
      if (!alive(gen) || mine !== histSeq) return;
      histP.body.innerHTML = '';
      histP.body.append(el('p', 'cap', `Now: ${catBadge(h.current || {}, { next: h.next })} `
        + `${h.day91 ? `\u00b7 New since ${esc(shortDay(h.new_since))}, day 91 ${esc(shortDay(h.day91))} ` : ''}`
        + `\u00b7 ${entity('driver', personAddr(id), 'open the driver page')}`));
      if (!h.rows.length) { histP.body.append(note('No category has ever been set for this person.')); return; }
      histP.body.append(tableFrom(h.rows, [
        { label: 'Set', key: 'set_at', render: (x) => `${dateStr(x.set_at)} <small class="dim">${esc(x.set_by || '')}</small>` },
        { label: 'Category', key: 'category', render: (x) => catBadge(x) + (x.is_current ? ' <small>in force</small>' : x.is_next ? ' <small>dated ahead</small>' : '') },
        { label: 'Effective from', key: 'effective_from', render: (x) => esc(`${shortDay(x.effective_from)} ${String(x.effective_from).slice(0, 4)}`) },
        { label: 'New since', key: 'new_since', render: (x) => esc(x.new_since ? `${shortDay(x.new_since)} ${String(x.new_since).slice(0, 4)}` : '') },
        { label: 'Source', key: 'source', render: (x) => (x.source === 'auto_90_day' ? 'the 90-day rule' : 'by hand') },
        { label: 'Note', key: 'note', render: (x) => esc(x.note || '') },
      ]));
    } catch (e) {
      if (!alive(gen) || mine !== histSeq) return;
      histP.body.innerHTML = ''; histP.body.append(note(`The history could not be read: ${e.message || e}`, 'bad'));
    }
  };

  /* ── the table ────────────────────────────────────────────────────── */
  const bar = el('div', 'toolbar');
  bar.innerHTML = `<input id="dcq" type="search" placeholder="Search by name${hidden('HR') ? '' : ', HR ID'} or platform\u2026">
    <label class="cap"><input type="checkbox" id="dcall"${state.everyone ? ' checked' : ''}${noBK ? ' disabled' : ''}> everyone, not only people who drove in the last ${ACTIVE_DAYS} days or have a category${noBK ? ' (who drove is not shown to your role, so everyone is shown)' : ''}</label>
    <select id="dctier" aria-label="Tier"><option value="">Every tier</option>${TIER_KEYS.map((k) => `<option value="${k}">${esc(TIER_KEY_LABEL[k])}</option>`).join('')}</select>
    <span class="cap" id="dcn"></span>`;
  tblP.panel.insertBefore(bar, tblP.body);
  const tierMonth = rows.find((r) => r.tier)?.tier?.month || null;
  const cols = [
    ...(editable ? [{ label: '', key: '_pick', render: (r) => `<input type="checkbox" data-pick="${r.person_id}"${picked.has(r.person_id) ? ' checked' : ''} aria-label="choose ${esc(r.name || '')}">` }] : []),
    { label: 'Driver', key: 'name', render: (r) => entity('driver', personAddr(r.person_id), r.name || `p${r.person_id}`) },
    { label: 'Fleet', key: 'fleet_id', render: (r) => (r.fleet_id ? esc(fleetLabel(r.fleet_id)) : '<span class="ent-off" title="no day of work and no platform account names a fleet">\u2014</span>') },
    { label: 'HR ID', key: 'hr_employee_ids', render: (r) => (hidden('HR') ? withheldCell('HR')
      : r.hr_employee_ids?.length ? esc(r.hr_employee_ids.join(', '))
        : '<span class="ent-off" title="none of his accounts is on the latest HR export">\u2014</span>') },
    { label: 'Platforms', key: 'platforms', render: (r) => (r.platforms || []).map((p) => pill(sourceLabel(p), 'plat')).join('') },
    { label: 'Last trip', key: 'last_trip', render: (r) => (noBK ? withheldCell('BK')
      : r.last_trip ? `${shortDay(r.last_trip)} <small class="dim">${fmt(daysAgo(r.last_trip))}d ago</small>` : '<span class="ent-off">never</span>') },
    /* Since and who set it ride under the badge: two columns of their own
       pushed the Set button off a 1440-pixel screen. */
    { label: 'Category', key: '_cat', sortValue: (r) => CAT_KEYS.indexOf(catKey(r)),
      render: (r) => catBadge(r) + (r.category
        ? `<br><small class="dim">since ${esc(shortDay(r.since))} \u00b7 ${r.source === 'auto_90_day' ? 'the 90-day rule' : esc(r.set_by || 'unknown')}</small>` : '') },
    /* Last month's tier: provisional until the 5th, then final. */
    { label: tierMonth ? `Tier, ${monthLong(tierMonth)}` : 'Tier', key: '_tier', sortValue: (r) => ['A', 'B', 'C'].indexOf(r.tier?.tier ?? 'none'),
      render: (r) => tierBadge(r.tier) },
    { label: 'Flags', key: '_flags', sortValue: (r) => FLAG_KEYS.filter((k) => flagOn(r, k)).length, render: flagChips },
    { label: '', key: '_act', render: (r) => `<button type="button" class="btn" data-hist="${r.person_id}">History</button>`
      + (editable ? ` <button type="button" class="btn" data-set="${r.person_id}">Set</button>` : '') },
  ];
  const listNow = () => rows.filter((r) => (wantFlag || want !== 'all' ? true : inScope(r))
    && catMatches(r, want === 'all' ? null : want) && (!wantFlag || flagOn(r, wantFlag))
    && (!state.tierK || (r.tier && tierKey(r.tier) === state.tierK))
    && (!state.term || `${r.name || ''} ${hidden('HR') ? '' : (r.hr_employee_ids || []).join(' ')} ${(r.platforms || []).join(' ')}`.toLowerCase().includes(state.term)));
  function drawTable() {
    const list = listNow();
    bar.querySelector('#dcn').textContent = `${countOf(list.length, 'person', 'people')} shown`;
    tblP.body.innerHTML = '';
    if (!list.length) { tblP.body.append(note(state.term ? `Nobody here matches \u201c${state.term}\u201d.` : 'Nobody is in this view.')); return; }
    tblP.body.append(tableFrom(list, cols, { sortable: true, sortId: 'dcat', defaultSort: { key: '_flags', dir: 'desc' } }));
  }
  tblP.body.addEventListener('change', (e) => {
    const id = Number(e.target?.dataset?.pick);
    if (!id) return;
    if (e.target.checked) picked.add(id); else picked.delete(id);
    editP.sync?.();
  });
  tblP.body.addEventListener('click', (e) => {
    const h = e.target.closest?.('[data-hist]');
    if (h) { e.preventDefault(); openHistory(Number(h.dataset.hist)); return; }
    const s = e.target.closest?.('[data-set]');
    if (s && editP.fill) { const id = Number(s.dataset.set); picked.clear(); picked.add(id); drawTable(); editP.fill(byId.get(id) || {}); }
  });
  bar.querySelector('#dcq').oninput = (e) => { state.term = e.target.value.trim().toLowerCase(); drawTable(); };
  bar.querySelector('#dcall').onchange = (e) => { state.everyone = e.target.checked; drawTable(); };
  bar.querySelector('#dctier').onchange = (e) => { state.tierK = e.target.value; drawTable(); };
  drawTable();
  /* Only when somebody is or was an investor (investor_fees.js). Marking one
     redraws this page, so the panel appears with the category that needs it. */
  await investorFees(editP.panel, { editable, live: () => alive(gen), redraw: () => { if (alive(gen)) window.dispatchEvent(new HashChangeEvent('hashchange')); } });
}

/* ══ THE TIERS TAB (FIX-STATUS TIER) ═════════════════════════════════════
   #driver-category/tiers[/YYYY-MM]. The threshold sets in force for the
   month shown, adding one (or stopping a group's own), the month's tiers with
   each reason, and the override. Writes need a signed-in holder of
   tiers.configure (the Owner, the Access admin); everyone else reads. */
export const canConfigureTiers = () => who.signedIn === true && who.kind === 'user' && !who.preview && canDo('tiers.configure');
const groupLabel = (s) => [s.fleet_id ? fleetLabel(s.fleet_id) : 'Every fleet',
  s.category ? (s.category === 'company' ? (s.subcategory ? `Company \u00b7 ${SUB_LONG[s.subcategory]}` : 'Company') : 'Investor') : 'every tiered driver']
  .join(' \u00b7 ');
const shiftMonth = (m, n) => {
  const [y, mo] = m.split('-').map(Number);
  return new Date(Date.UTC(y, mo - 1 + n, 1)).toISOString().slice(0, 7);
};
let tierFlash = null;

export async function renderTiers(root, monthParam = null) {
  const gen = currentGen();
  root.append(tabs('tiers'));
  const setsP = panel('Thresholds', null, 'tier-sets');
  const addP = panel('Add a threshold set', null, 'tier-add');
  const ovP = panel('Override a tier', null, 'tier-override');
  const monthP = panel('Tiers', null, 'tier-month');
  root.append(setsP.panel, addP.panel, ovP.panel, monthP.panel);
  loading(setsP.body); loading(monthP.body);
  const asked = /^\d{4}-\d{2}$/.test(String(monthParam || '')) ? monthParam : null;
  const [th, tm] = await Promise.all([
    api(`/api/driver-category/thresholds?${asked ? `month=${asked}&` : ''}_=${Date.now()}`).catch((e) => ({ _err: e })),
    api(`/api/driver-category/tiers?${asked ? `month=${asked}&` : ''}_=${Date.now()}`).catch((e) => ({ _err: e })),
  ]);
  if (!alive(gen)) return;
  /* The month shown: the address's, else last month — worked out here when
     neither read answered, so a failed read is still said, not thrown. */
  const month = asked || th.last_month || tm.month || shiftMonth(dubaiDay().slice(0, 7), -1);
  const editable = canConfigureTiers();
  /* A save's answer rides across the redraw, to the panel it belongs to —
     and only while this render is still the page. */
  const redraw = (text, tone, where) => {
    if (!alive(gen)) return;
    tierFlash = { text, tone, where };
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  };
  /* One click, one write: a button is off while its POST is out. */
  const once = async (btn, fn) => {
    if (btn.disabled) return;
    btn.disabled = true;
    try { await fn(); } finally { btn.disabled = false; }
  };

  /* ── the sets in force ─────────────────────────────────────────────── */
  setsP.body.innerHTML = '';
  if (th._err) setsP.body.append(note(`The thresholds could not be read: ${th._err.message || th._err}`, 'bad'));
  else {
    setsP.panel.querySelector('h3').textContent = `Thresholds in force for ${monthLong(month)}`;
    setsP.body.append(el('p', 'cap', esc(th.rule || '')));
    const live = th.in_force?.[month] || [];
    if (!live.length) {
      setsP.body.append(note(`No threshold set is in force for ${monthLong(month)}, so nobody has a tier for it: each driver reads `
        + '\u201cno threshold set matches his group yet\u201d. Add one below and the month is worked out at once.', 'warn'));
    } else {
      setsP.body.append(tableFrom(live, [
        { label: 'Group', key: 'category', render: (x) => esc(groupLabel(x)) },
        { label: 'A from', key: 'a_from', num: true, render: (x) => esc(money(x.a_from)) },
        { label: 'B from', key: 'b_from', num: true, render: (x) => esc(money(x.b_from)) },
        { label: 'Since', key: 'effective_month', render: (x) => esc(monthLong(x.effective_month)) },
        { label: 'Set by', key: 'set_by', render: (x) => `${esc(x.set_by || '')}${x.note ? ` <small class="dim">${esc(x.note)}</small>` : ''}` },
        ...(editable ? [{ label: '', key: '_stop', render: (x) => `<button type="button" class="btn" data-stop="${x.id}">Stop this group\u2019s own set</button>` }] : []),
      ]));
      setsP.body.addEventListener('click', async (e) => {
        const b = e.target.closest?.('[data-stop]');
        if (!b) return;
        const x = live.find((s) => String(s.id) === b.dataset.stop);
        await once(b, async () => {
          try {
            await post('/api/driver-category/thresholds', { effective_month: month, fleet_id: x.fleet_id, category: x.category,
              subcategory: x.subcategory, retire: true, note: 'Stopped from the Tiers tab' });
            redraw(`From ${monthLong(month)}, ${groupLabel(x)} uses the next broader set.`, 'ok', 'sets');
          } catch (err) { setsP.body.append(note(err.body?.detail || err.message || String(err), 'bad')); }
        });
      });
    }
    const older = (th.all || []).length;
    if (older) setsP.body.append(el('p', 'cap', `${countOf(older, 'set has', 'sets have')} been added in all; every one is kept.`));
  }

  /* ── adding a set ──────────────────────────────────────────────────── */
  addP.body.innerHTML = '';
  if (!editable) {
    addP.body.append(note(who.signedIn ? 'Your role reads the thresholds but does not set them. The Owner and the Access admin set them; only the Owner overrides a tier.'
      : 'Sign in to set thresholds: every set records who added it. The Owner and the Access admin set them.'));
  } else {
    const f = el('form', 'dcat-form');
    f.innerHTML = `<div class="dcf-grid">
        <label>From the month <input type="month" name="effective_month" value="${esc(month)}" required></label>
        <label>Fleet <select name="fleet_id"><option value="">Every fleet</option>${(th.fleets || []).map((x) => `<option value="${esc(x)}">${esc(fleetLabel(x))}</option>`).join('')}</select></label>
        <label>Category <select name="category"><option value="">Every tiered driver</option><option value="company">Company</option><option value="investor">Investor</option></select></label>
        <label data-for="company">Subcategory <select name="subcategory"><option value="">Every subcategory</option>${Object.entries(SUB_LONG).map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join('')}</select></label>
        <label>A from (AED) <input type="number" name="a_from" min="0" step="1" required></label>
        <label>B from (AED) <input type="number" name="b_from" min="0" step="1" required></label>
        <label class="wide">Note <input type="text" name="note" maxlength="500"></label>
      </div>
      <p class="cap">A is last month\u2019s money in at or above \u201cA from\u201d, B at or above \u201cB from\u201d, otherwise C. ${TIER_BASIS_RULE} The set applies from its month on; earlier months keep the set they were judged by.</p>
      <div class="dcf-act"><button type="submit" class="btn primary">Add the set</button></div><div id="tsf-out"></div>`;
    addP.body.append(f);
    const $f = (n) => f.elements.namedItem(n);
    const sync = () => { f.querySelector('[data-for="company"]').hidden = $f('category').value !== 'company'; };
    f.oninput = sync; sync();
    f.onsubmit = async (ev) => {
      ev.preventDefault();
      const body = { effective_month: $f('effective_month').value, fleet_id: $f('fleet_id').value || null, category: $f('category').value || null,
        subcategory: $f('category').value === 'company' ? ($f('subcategory').value || null) : null,
        a_from: $f('a_from').value, b_from: $f('b_from').value, note: $f('note').value || null };
      await once(f.querySelector('button[type=submit]'), async () => {
        try {
          const r = await post('/api/driver-category/thresholds', body);
          redraw(`Added for ${groupLabel(r.set)} from ${monthLong(r.set.effective_month)}.`
            + (r.recomputed?.length ? ` Worked out again: ${r.recomputed.map((x) => monthLong(x.month)).join(', ')}.` : ''), 'ok', 'add');
        } catch (e) { f.querySelector('#tsf-out').append(note(e.body?.detail || e.message || String(e), 'bad')); }
      });
    };
  }
  const flashFor = (where) => {
    if (!tierFlash || tierFlash.where !== where) return null;
    const n = note(tierFlash.text, tierFlash.tone); tierFlash = null; return n;
  };
  { const n = flashFor('add') || flashFor('sets'); if (n) (editable ? addP.body : setsP.body).append(n); }

  /* ── the month's tiers ─────────────────────────────────────────────── */
  monthP.panel.querySelector('h3').textContent = `Tiers for ${monthLong(month)}`;
  monthP.body.innerHTML = '';
  /* Back no further than the first month ever worked out. */
  const first = tm.first_month || null;
  const back = first && shiftMonth(month, -1) >= first;
  const fwd = shiftMonth(month, 1) <= (th.last_month || month);
  const nav = el('p', 'cap', [
    back ? `<a href="${href('driver-category', 'tiers', shiftMonth(month, -1))}">\u2039 ${esc(monthLong(shiftMonth(month, -1)))}</a>` : '',
    fwd ? `<a href="${href('driver-category', 'tiers', shiftMonth(month, 1))}">${esc(monthLong(shiftMonth(month, 1)))} \u203a</a>` : '',
  ].filter(Boolean).join(' \u00b7 '));
  monthP.body.append(nav);
  if (tm._err) {
    monthP.body.append(note(tm._err.name === 'WithheldError'
      ? 'Your role does not see drivers, so the month\u2019s tiers are not shown here. The thresholds above are.'
      : `The tiers could not be read: ${tm._err.message || tm._err}`, tm._err.name === 'WithheldError' ? null : 'bad'));
    ovP.panel.remove();
    return;
  }
  if (!tm.worked_out) { monthP.body.append(note(tm.not_worked_out || 'Not worked out yet.')); ovP.panel.remove(); return; }
  const today = dubaiDay();
  /* Counted here, from the rows this reader was given. */
  const cnt = (t) => tm.rows.filter((r) => (t ? r.tier === t : !r.tier)).length;
  monthP.body.append(kpiRow([
    { label: 'Tier A', value: fmt(cnt('A')), key: 'tA' }, { label: 'Tier B', value: fmt(cnt('B')), key: 'tB' },
    { label: 'Tier C', value: fmt(cnt('C')), key: 'tC' },
    { label: 'No tier', value: fmt(cnt(null)), key: 'tnone', sub: 'each with its reason below' },
  ]));
  monthP.body.append(el('p', 'cap', today >= tm.final_from
    ? `Final since ${esc(shortDay(tm.final_from))}: a tier given then never changes. A driver with no tier is judged again when HR sets his category or a threshold set is added.`
    : `Provisional until ${esc(shortDay(tm.final_from))}: worked out again at every run until then, because the month\u2019s last statements can still arrive.`));
  const noEarn = levelOf('EARN') !== 'F';
  monthP.body.append(el('p', 'cap', esc(tierBasis(tm.commission, month, { noEarn, final: today >= tm.final_from }))));
  const tstate = { term: '', k: '' };
  const tbar = el('div', 'toolbar');
  tbar.innerHTML = `<input id="tq" type="search" placeholder="Search by name\u2026">
    <select id="tk" aria-label="Tier"><option value="">Every tier</option>${TIER_KEYS.map((k) => `<option value="${k}">${esc(TIER_KEY_LABEL[k])}</option>`).join('')}</select>
    <span class="cap" id="tn"></span>`;
  monthP.body.append(tbar);
  const host = el('div'); monthP.body.append(host);
  const cols = [
    { label: 'Driver', key: 'name', render: (r) => entity('driver', personAddr(r.person_id), r.name || `p${r.person_id}`) },
    { label: 'Fleet', key: 'fleet_id', render: (r) => (r.fleet_id ? esc(fleetLabel(r.fleet_id)) : '\u2014') },
    { label: 'Group', key: 'category', render: (r) => esc(r.category ? catText({ category: r.category, subcategory: r.subcategory }) : 'Not yet set') },
    { label: 'Money in', key: 'revenue', num: true, render: (r) => (noEarn ? withheldCell('EARN')
      /* Not "see Why": an earlier reason (not set, not the whole month, a day
         short of money) is what Why gives when one applies, so the cell says
         its own reason (the review of TIERNET). */
      : r.revenue == null ? `<span class="ent-off" title="${esc(r.money_gross == null ? 'no money on file for the month'
        : `not known after commission: ${tm.reasons?.commission_unmeasured || 'the platform\u2019s commission on part of it could not be measured'}`)}">\u2014</span>`
        : (r.bolt_off != null || r.yango_off != null)
          /* What came OFF, not "what Bolt kept" (the review of TIERNET): a Bolt
             trip price is ride + booking fee − tip (all 64 tipped orders
             held), so price less Bolt's own net understates Bolt's take by
             the tip on a tipped order (November 2026: 7 orders, AED 82). The
             figure after is Bolt's own net either way. */
          ? `<span title="${esc([`${money(r.money_gross)} before commission`, r.bolt_off != null ? `${money(r.bolt_off)} off for Bolt` : '',
            r.yango_off != null ? `${money(r.yango_off)} off for Yango` : ''].filter(Boolean).join(' \u00b7 '))}">${esc(money(r.revenue))}</span>`
          : esc(money(r.revenue))) },
    { label: 'Tier', key: 'tier', sortValue: (r) => ['A', 'B', 'C'].indexOf(r.tier ?? 'none'), render: (r) => tierBadge(r) },
    { label: 'Why', key: 'reason_text', render: (r) => (r.tier
      ? (r.threshold && !noEarn ? `<small class="dim">A from ${esc(money(r.threshold.a_from))}, B from ${esc(money(r.threshold.b_from))}</small>` : '')
        + (r.overridden ? `<br><small>${esc(r.override_reason || '')}</small>` : '')
      : esc(r.reason_text || '')) },
    ...(editable ? [{ label: '', key: '_ov', render: (r) => `<button type="button" class="btn" data-ov="${r.person_id}">Override</button>` }] : []),
  ];
  const drawT = () => {
    const list = tm.rows.filter((r) => (!tstate.k || tierKey(r) === tstate.k)
      && (!tstate.term || String(r.name || '').toLowerCase().includes(tstate.term)));
    tbar.querySelector('#tn').textContent = `${countOf(list.length, 'person', 'people')} shown`;
    host.innerHTML = '';
    if (!list.length) { host.append(note('Nobody is in this view.')); return; }
    host.append(tableFrom(list, cols, { sortable: true, sortId: 'tiers', defaultSort: { key: 'tier', dir: 'asc' } }));
  };
  tbar.querySelector('#tq').oninput = (e) => { tstate.term = e.target.value.trim().toLowerCase(); drawT(); };
  tbar.querySelector('#tk').onchange = (e) => { tstate.k = e.target.value; drawT(); };
  drawT();

  /* ── the override ──────────────────────────────────────────────────── */
  ovP.body.innerHTML = '';
  if (!editable) { ovP.panel.remove(); return; }
  const of = el('form', 'dcat-form');
  of.innerHTML = `<p class="cap" id="ovw">Press <b>Override</b> on a row.</p>
    <div class="dcf-grid">
      <label>Tier <select name="tier"><option value="A">Tier A</option><option value="B">Tier B</option><option value="C">Tier C</option><option value="">Clear the override</option></select></label>
      <label class="wide">Reason <input type="text" name="reason" maxlength="500" required placeholder="Required: why this tier and not the computed one"></label>
    </div>
    <div class="dcf-act"><button type="submit" class="btn primary" disabled>Save the override</button></div><div id="ovo"></div>`;
  ovP.body.append(of);
  let target = null;
  host.addEventListener('click', (e) => {
    const b = e.target.closest?.('[data-ov]');
    if (!b) return;
    target = tm.rows.find((r) => String(r.person_id) === b.dataset.ov) || null;
    of.querySelector('#ovw').innerHTML = target
      ? `Overriding <b>${esc(target.name || `p${target.person_id}`)}</b> for ${esc(monthLong(month))}: computed ${target.computed ? `Tier ${esc(target.computed)}` : 'no tier'}${target.overridden ? `, now ${esc(`Tier ${target.tier}`)} by override` : ''}.`
      : 'Press <b>Override</b> on a row.';
    of.querySelector('button[type=submit]').disabled = !target;
    ovP.panel.scrollIntoView({ block: 'nearest' });
  });
  { const n = flashFor('override'); if (n) of.querySelector('#ovo').append(n); }
  of.onsubmit = async (ev) => {
    ev.preventDefault();
    if (!target) return;
    await once(of.querySelector('button[type=submit]'), async () => {
      try {
        const r = await post('/api/driver-category/tier-override', { person_id: target.person_id, month,
          tier: of.elements.namedItem('tier').value || null, reason: of.elements.namedItem('reason').value });
        redraw(`${target.name || `p${target.person_id}`}: ${r.tier?.overridden ? `Tier ${r.tier.tier} by override` : 'back to the computed tier'} for ${monthLong(month)}.`, 'ok', 'override');
      } catch (e) { of.querySelector('#ovo').append(note(e.body?.detail || e.message || String(e), 'bad')); }
    });
  };
}
