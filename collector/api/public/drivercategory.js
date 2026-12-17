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
import { el, esc, panel, note, loading, kpiRow, tableFrom, entity, pill, fmt, money, countOf, dateStr, sourceLabel } from './ui.js';
import { api, href, currentGen, alive, personAddr } from './data.js';
import { who, canDo, post, fleetLabel, levelOf } from './access.js';
import { dubaiDay } from './tz.js';
import {
  CAT_KEYS, CAT_KEY_LABEL, SUB_LONG, REASON_LABEL, catKey, catMatches, catText, catBadge, shortDay,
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

export async function renderDriverCategory(root, param = null, sub = null) {
  const gen = currentGen();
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
  const hidden = (cls) => Boolean(cls) && (cls in wh || levelOf(cls) !== 'F');
  const noBK = hidden('BK');
  const picked = new Set();
  const state = { term: '', everyone: noBK };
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
          ? `Day ${(rules.new_days || 90) + 1} is New since + ${rules.new_days || 90} days. Left empty: his current start if he is already a New Driver, otherwise the effective date. A start already ${rules.new_days || 90} days gone is moved to Commissioned at the next daily run.`
          : 'Left empty, the effective date is today. A change dated before a later one is kept, but the later one still applies.';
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
    <span class="cap" id="dcn"></span>`;
  tblP.panel.insertBefore(bar, tblP.body);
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
    { label: 'Flags', key: '_flags', sortValue: (r) => FLAG_KEYS.filter((k) => flagOn(r, k)).length, render: flagChips },
    { label: '', key: '_act', render: (r) => `<button type="button" class="btn" data-hist="${r.person_id}">History</button>`
      + (editable ? ` <button type="button" class="btn" data-set="${r.person_id}">Set</button>` : '') },
  ];
  const listNow = () => rows.filter((r) => (wantFlag || want !== 'all' ? true : inScope(r))
    && catMatches(r, want === 'all' ? null : want) && (!wantFlag || flagOn(r, wantFlag))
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
  drawTable();
}
