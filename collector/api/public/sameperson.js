/* #same-person — "Possible duplicates": two records, one question, and a
   person to answer it.
   ──────────────────────────────────────────────────────────────────────────
   The operator: "names can be different it needs to be automatically merged.
   If you need human involvement create a page in people which will have
   similar name and a human will confirm or deny if they are the same people or
   not."

   A phone number or an email on two records is an identifier and joins them
   without asking. What reaches this page is the rest: the pairs whose only
   evidence is that one name sits inside the other. "Test Driver" is inside
   "Test Driver One" and equally inside "Test Driver Two"; nothing in the two
   strings says which, and a wrong answer pools two people's work and money.

   So the page's job is not to present a score. It is to put the facts that
   settle it next to each other — the platforms, the trip counts, the dates,
   the cars — and make both answers one click. A reviewer who has to go and
   look something up will not use this twice.

   REBUILT 2026-12-25 (MASTER-PLAN side stage; audit, 9 issues). The one item
   that needed somebody — a merge HR's list contradicts — was folded behind
   "1 note" in a panel that looked empty, written with record ids, a column
   value and the file name of a test. The empty queue said so behind the same
   fold. The charging accounts, which were ALL the open work that day, had no
   figure at the top. And 458 answered pairs were 458 full cards, each still
   asking "same person?". Now: what needs an answer first, HR's contradiction
   before anything; the answered pairs as a table with a search, the card one
   click away; and the same sum Driver records prints. */
import { el, esc, panel, loading, note, entity, pill, sourceLabel, tableFrom, foldRows, plural,
  dateStr, fmt, glance, glanceBand, bandTiles, absenceBand, pageFoot, countOf, chanChip } from './ui.js';
import { hbars } from './charts.js';
import { api, href } from './data.js';
import { fleetLabel, hides, withheldNow, NOT_SHOWN } from './access.js';
import { answer } from './answers.js';
import { readReview, drawReview, reviewCounts } from './charging_review.js';
import { mergeStatement, pairAcross } from './merge_statement.js';
import { joinForm, mayJoin, recordHref } from './driver_record_ui.js';
import { cardReview } from './card_review.js';

/* Each side's channel, as a channel chip (ui.js chanChip): the old skin's
   plain pill exactly (tone null), and under the page contract the channel's
   swatch beside the word — it was the one platform pill on the review pages
   still drawn without it (the ARK review, 2026-11-12). The fleets beside it
   are not channels and stay plain pills. */
const platPill = (p) => (p ? chanChip(p, { tone: null }) : '');

/* One side of the pair, as the block a reviewer reads. Deliberately identical
   for both sides: a layout that presents the survivor more prominently than
   the alias invites the reader to agree with the proposal rather than judge
   it. */
function sideBlock(s, label) {
  const d = el('div', 'sp-side');
  d.append(el('div', 'sp-cap', label));
  const nm = el('div', 'sp-name');
  nm.innerHTML = entity('driver', s.driver_ext_id, s.name || s.driver_ext_id);
  d.append(nm);
  const meta = el('div', 'sp-meta');
  meta.innerHTML = [
    platPill(s.platform),
    ...(s.fleets || []).map((f) => pill(sourceLabel(f))),
  ].join(' ');
  d.append(meta);
  const facts = el('ul', 'sp-facts');
  const li = (h) => { const x = el('li'); x.innerHTML = h; facts.append(x); };
  li(s.trips
    ? `<b>${fmt(s.trips)}</b> ${s.trips === 1 ? 'trip' : 'trips'}`
    : hides('BK') ? 'trips: not shown to your role' : '<b>no trips</b> on record');
  if (s.first_trip) li(`first ${esc(dateStr(s.first_trip))}, last ${esc(dateStr(s.last_trip))}`);
  li((s.plates || []).length
    ? `drove ${(s.plates || []).slice(0, 3).map(esc).join(', ')}`
      + ((s.plates || []).length > 3 ? ` and ${(s.plates.length - 3)} more` : '')
    : '<span class="dim">no car on record</span>');
  d.append(facts);
  return d;
}

/* The two answers, in the words every list on this page uses. */
const DECISION = { same: 'Same driver', different: 'Different drivers' };
/* When, and by whom — each said to be missing where it is, never left blank. */
const whenBy = (p) => `${p.decided_at ? `on ${dateStr(p.decided_at)}` : '(date not recorded)'}`
  + `${p.decided_by ? ` by ${p.decided_by}` : ', reviewer not recorded'}`;

/* THE TWO RECORDS THEMSELVES (RUN, 2026-12-28). "Yes" joins two accounts on the
   driver pages; the records under them, with their money and their contract,
   stay two until somebody joins them on purpose. That step existed as an
   address and on no screen. Offered where the two sides are two records and
   nobody has said they are two people; and where they are one record that
   somebody says is two people, the way to take an account off it. */
function recordsPart(p, onJoined) {
  const a = p.canonical?.person_id; const b = p.alias?.person_id; if (a == null || b == null) return null;
  const c = el('div', 'sp-records');
  if (a === b) {
    c.append(el('p', 'cap', `Both accounts are on one record, driver number ${a}.${p.verdict === 'different' ? ` If they are two drivers, <a class="lnk" href="${esc(recordHref(a))}">take the account that is not theirs off it</a>.` : ''}`));
    return c;
  }
  if (p.verdict === 'different') return null;
  c.append(el('p', 'cap', `Under the two names are two records, driver number ${a} and driver number ${b}. ${mayJoin() ? 'Joining them puts the trips, the money and the contract on one.' : 'HR or the Owner can join them.'}`));
  if (!mayJoin()) return c;
  const host = el('div'); const open = el('button', 'btn', 'Join these records'); open.type = 'button';
  open.onclick = () => { if (host.firstChild) { host.innerHTML = ''; return; } joinForm(host, { a, b, done: onJoined, cancel: () => { host.innerHTML = ''; } }); };
  c.append(open, host); return c;
}

function pairCard(p, onDecide) {
  const hr = p.source === 'hr_roster';
  const c = el('div', `sp-pair${p.verdict ? ` done ${p.verdict}` : ''}${hr ? ' sp-hr' : ''}`);
  /* WHERE THE PROPOSAL CAME FROM, first. A pair HR's roster groups is a
     different kind of evidence from two names that look alike — an employer
     filed these ids under one employee — and the reviewer weighs it
     differently, so the card says so before anything else. */
  if (hr) {
    const src = el('div', 'sp-meta');
    src.innerHTML = `${pill('HR’s list', 'info', 'HR files both accounts under one employee')} `
      + `<span class="dim">${esc(fleetLabel(p.employee?.fleet_id))} employee `
      + `<span class="mono">${esc(p.employee?.employee_id || '')}</span>${p.employee?.name ? ` · ${esc(p.employee.name)}` : ''}`
      + ` · ${esc(countOf((p.accounts || []).length, 'account'))} on HR’s row</span>`;
    c.append(src);
  }
  const body = el('div', 'sp-body');
  body.append(sideBlock(p.canonical, 'Record 1'));
  const mid = el('div', 'sp-mid');
  /* An answered card states its answer. It went on asking "same person?"
     under a verdict already given. */
  mid.innerHTML = `<span class="sp-q">${p.verdict ? `Answered: ${esc(DECISION[p.verdict].toLowerCase())}` : 'Same driver?'}</span>`;
  body.append(mid);
  body.append(sideBlock(p.alias, 'Record 2'));
  c.append(body);

  /* WHAT WAS FOUND, not the sentence stored when the pair was proposed. That
     one ends "Nothing here proves it either way, which is why it is being
     asked rather than applied", and stood under pairs answered months ago
     (api/merge_words.js mergeEvidence). */
  const facts = el('ul', 'sp-facts sp-why');
  facts.append(el('li', null, esc(p.why?.found || p.evidence || '')));
  if (p.plate_note) facts.append(el('li', null, esc(p.plate_note)));
  if (p.phone_tail) facts.append(el('li', null, `Both records have a phone ending ${esc(p.phone_tail)}.`));
  c.append(facts);
  /* HR's roster disagrees with this pair, or this HR proposal disagrees with
     a link already held. Said on the card being answered. */
  if (p.hr_contradiction && hr) c.append(el('div', 'sp-against', '<b>Settle the merge at the top of this page first.</b> This pair touches it.'));
  else if (p.hr_contradiction) c.append(el('div', 'sp-against', `<b>HR’s list disagrees.</b> ${esc(p.hr_contradiction)}`));

  if (p.verdict) {
    const v = el('div', 'sp-verdict');
    v.innerHTML = `<b>${p.verdict === 'same' ? 'Confirmed same driver' : 'Confirmed different drivers'}</b> ${esc(whenBy(p))}`
      + (p.verdict === 'different' && p.decided_note ? ` — ${esc(p.decided_note)}` : '');
    const undo = el('button', 'btn', 'Reopen');
    undo.type = 'button';
    undo.title = 'Undo this answer and ask again';
    undo.onclick = () => onDecide(p, 'undecided');
    v.append(undo);
    c.append(v);
    const rec = recordsPart(p, onDecide.joined); if (rec) c.append(rec);
    return c;
  }

  const row = el('div', 'sp-actions');
  /* BOTH BUTTONS PLAIN, and that is the design. An accent on "Yes" would make
     agreeing the default action on a page whose whole value is that somebody
     actually judged it — and the wrong Yes pools two people's work and money
     while the wrong No costs a second look. The labels carry the difference. */
  const same = el('button', 'btn', 'Yes — same driver');
  const diff = el('button', 'btn', 'No — different drivers');
  same.onclick = () => onDecide(p, 'same');
  diff.onclick = () => onDecide(p, 'different');
  row.append(same, diff);
  /* What each button DOES, beside the buttons. "Confirm" on its own does not
     say that the records fold on every page from the next request, nor that
     the monthly rollups keep counting them apart until the pair is promoted
     into the register — and a reviewer who does not know that cannot judge
     whether they are allowed to click it. */
  row.append(el('span', 'sp-hint', hr
    /* An HR proposal is NEVER applied — the operator's rule — so "Yes" must
       not promise a merge it will not make. */
    ? 'Yes records that you agree with HR; it merges nothing. No records that HR’s row carries somebody else’s account.'
    : 'Yes joins the two records on the driver pages at once. No keeps them apart, and the pair is not asked again.'));
  c.append(row);
  const rec = recordsPart(p, onDecide.joined); if (rec) c.append(rec);
  return c;
}

/* ── PowerDrive's "Wallets to confirm", on this page too ───────────────────
   The operator, 2026-11-04: "yes add it to the same person page too". The
   PowerDrive customers (charging wallets) src/sources/yocharge.js could not
   link to one of our drivers with certainty waited in a panel on the
   Charging page only. On production that queue held 124 suggestions (101
   PowerDrive accounts, 91 drivers), and 48 of them were there because one
   driver has two records on our side — this page's own question. The people
   who answer pairs here are the people who may answer those (identity.decide:
   the Owner, Management, HR officers — the cap POST /api/charging/link asks
   for), so both queues are now in one place.

   THE SAME QUEUE, NOT A SECOND ONE. Read, drawn, folded and decided by
   ./charging_review.js, which #charging draws with too: the same suggestions,
   the same "Same person" / "Not this person", the same absences with their
   reasons — PowerDrive not read yet, its queue not readable, nothing waiting.
   Only what is read again after a decision is this page's choice: the queue
   alone, because a PowerDrive link changes no pair above it.

   WHAT IT DECIDES is said first, in the panel's own caption, because its
   buttons share this page's words: which of OUR drivers a PowerDrive account
   belongs to — never whether two of our records are one person. A reader who
   took a "Same person" here for a fold of two of our records would be wrong
   about what they had done, and nothing else on the panel would tell them.
   FIFTEEN WORDS, AND THAT IS A RULE, NOT A STYLE: under the Arkiv skin
   focus.js cuts a panel caption longer than that to one line. The first
   render carried a 45-word caption, and Arkiv showed "…belongs to — not…",
   hiding exactly the half that says what this is NOT. The link to the
   wallets is its own short line under it, for the same reason.

   WHERE IT SITS: straight under the pairs to review, above the decisions —
   the two questions this page asks a person side by side, then the record of
   what has been answered. It has its own read, not the page's: a slow or
   failed PowerDrive answer never holds up, or blanks, the pairs. */
function chargingQueue(onRead) {
  const p = panel('Charging accounts (PowerDrive) to match',
    'Which of our drivers owns a PowerDrive account — not whether two records are one person.', 'sp-charging-review');
  p.body.append(el('p', 'cap', `Who pays for the charging. The accounts are on <a class="lnk" href="${href('charging')}">Charging</a>.`));
  const host = el('div');
  p.body.append(host);
  loading(host);
  const read = async () => { const w = await readReview(); onRead(w); drawReview(host, w, read); };
  read();
  return p.panel;
}

/* ── A merge HR's list disagrees with ─────────────────────────────────────
   First on the page when there is one. It is said in names and facts
   (api/hr_roster.js plainContradiction), with the two answers beside it.
   SPLIT and KEEP go through the same door as every other answer here. Not
   every contradiction can be settled here, and one that cannot says where it
   can: a pair joined on a phone, or by an admin in the merge register, is not
   this page's to undo; and a row of HR's own list is HR's to correct. */
const NAME_BASES = new Set(['same_name', 'similar_name', 'shared_car_name']);
function contradictions(d, onDecide) {
  const all = d.hr_contradictions || [];
  if (!all.length) return null;
  const merges = all.filter((x) => x.link);
  const rows = all.filter((x) => !x.link);
  const p = panel(merges.length ? `Review first: ${plural(merges.length, 'a merge', `${fmt(merges.length)} merges`)} HR disagrees with` : 'Rows of HR’s list that look wrong',
    merges.length ? 'Either the merge is wrong or HR’s list is. Somebody who knows them decides.' : 'HR’s own list has to be corrected; nothing here is merged by it', 'sp-hr-contra');
  const one = (x) => {
    const c = el('div', 'sp-pair sp-contra');
    c.append(el('div', 'sp-name', esc(x.title || 'HR’s list disagrees with a merge')));
    const ul = el('ul', 'sp-facts');
    (x.facts || []).forEach((f) => ul.append(el('li', null, esc(f))));
    c.append(ul);
    const row = el('div', 'sp-actions');
    if (x.link?.source === 'link' && NAME_BASES.has(x.link.basis)) {
      const split = el('button', 'btn', 'Split into two drivers');
      const keep = el('button', 'btn', 'Keep merged');
      split.type = 'button'; keep.type = 'button';
      split.onclick = () => onDecide({ alias_ext_id: x.link.alias_ext_id }, 'different');
      keep.onclick = () => onDecide({ alias_ext_id: x.link.alias_ext_id }, 'same');
      row.append(split, keep, el('span', 'sp-hint', 'Keep records your answer; the pair stays listed here until HR’s list agrees.'));
    } else {
      row.append(el('span', 'sp-hint', x.link
        ? 'This merge was not made on this page, so it cannot be split here: ask an admin.'
        : `Correct the row in HR’s system, then upload the list again on <a class="lnk" href="${href('hr-roster')}">HR documents</a>.`));
    }
    c.append(row);
    return c;
  };
  merges.forEach((x) => p.body.append(one(x)));
  if (rows.length && merges.length) p.body.append(el('div', 'sp-cap', 'Rows of HR’s list that look wrong'));
  rows.forEach((x) => p.body.append(one(x)));
  return p.panel;
}

export async function renderSamePerson(root) {
  root.innerHTML = '';
  const band = glanceBand(root, null);
  const said = el('div', 'sp-said'); said.setAttribute('role', 'status');
  const top = el('div', 'sp-flow');
  root.append(said, top);
  const queue = panel('Pairs to review', 'The two names are alike, and nothing else says whether that is one driver', 'sp-pending');
  root.append(queue.panel);
  loading(queue.body);

  let d = null;
  let review = null;               // null until PowerDrive's queue has answered
  const head = () => { if (d) glanceTiles(root, band, d, review); };
  root.append(chargingQueue((w) => { review = w || {}; head(); }));
  const done = panel('Decisions so far', 'Every answer given, newest first', 'sp-done');
  root.append(done.panel);
  loading(done.body);
  const tail = el('div', 'sp-flow');
  root.append(tail);
  /* Whose a card payment is, is the same question: who is this person. HR may
     answer it and never opens a cash page (RUN, M3). */
  const cards = panel('Card payments with no driver', 'An Emirates ID or a card machine that nobody’s name is on yet.', 'sp-cards');
  root.append(cards.panel); loading(cards.body); cardReview(cards.body);

  const onDecide = async (p, verdict) => {
    let r;
    try {
      r = await api('/api/same-person/decide', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        /* An HR proposal is addressed by its own id; the merge table's key
           would name a different record. */
        body: JSON.stringify(p.proposal_id != null
          ? { proposal_id: p.proposal_id, verdict } : { alias_ext_id: p.alias_ext_id, verdict }),
      });
    } catch (e) {
      said.innerHTML = '';
      said.append(note(`That answer was not saved: ${String(e && e.message ? e.message : e)}`, 'err'));
      return;
    }
    /* WHAT THE ANSWER DID, printed. The route has always said it — joined at
       once, or not because one record carries money, or still one in the
       totals — and no page showed it. */
    said.textContent = r?.effect || 'Recorded.';
    await draw(true);
  };
  onDecide.joined = async (o) => { said.textContent = o.sentence; await draw(true); said.scrollIntoView({ block: 'nearest' }); };

  const draw = async (fresh = false) => {
    /* Past the browser's own copy after an answer: that copy is the list from
       before it. */
    try { d = await (fresh ? api('/api/same-person', {}) : api('/api/same-person')); } catch (e) {
      /* No heading over nothing: the pairs did not load, so the panels that
         would list them go, and the charging accounts, which did, stay. */
      top.innerHTML = ''; [band.band, queue.panel, done.panel].forEach((x) => x.remove());
      answer(root, 'same-person', {});
      top.append(note(`The pairs could not be read: ${String(e && e.message ? e.message : e)}`, 'err'));
      return;
    }
    head();
    top.innerHTML = '';
    const contra = contradictions(d, onDecide);
    if (contra) top.append(contra);

    queue.body.innerHTML = '';
    if (!d.pending.length) queue.body.append(el('p', 'cap', 'Nothing to review: every name pair has been answered.'));
    else d.pending.forEach((p) => queue.body.append(pairCard(p, onDecide)));
    if (/could not be read/.test(d.hr_note || '')) queue.body.append(note(d.hr_note, 'err'));
    else if (d.pending.some((p) => p.source === 'hr_roster')) queue.body.append(el('ul', 'sp-facts', `<li>${esc(d.hr_note)}</li>`));

    decisions(done.body, d, onDecide);
    tail.innerHTML = '';
    samePersonTail(tail, d);
  };
  await draw();
}

function glanceTiles(root, band, d, review) {
  const merges = d.hr_roster ? (d.hr_contradictions || []).filter((x) => x.link).length : null;
  const n = (v) => d.decided.filter((p) => p.verdict === v).length;
  const c = reviewCounts(review);
  /* Of the pairs the tile counts, not of every answer: "1 answer names no
     reviewer" stood under Confirmed same driver when it was a different one. */
  const anon = d.decided.filter((p) => p.verdict === 'same' && !p.decided_by).length;
  answer(root, 'same-person', { pending: d.pending.length, hr: merges, charging: c });
  band.tilesHost.innerHTML = '';
  glance(band.tilesHost, bandTiles([
    { key: 'sp-hr', label: 'Merges HR disagrees with', hero: !!merges,
      ...(merges == null ? { value: null, na: withheldNow().some(([c]) => c === 'HR') ? NOT_SHOWN : /could not be read/.test(d.hr_note || '') ? 'HR’s list could not be read just now' : 'no HR list has been uploaded' } : { value: fmt(merges) }),
      sub: merges == null ? null : merges ? 'review first' : 'HR’s list agrees with every merge' },
    { key: 'sp-pending', label: 'Pairs to review', value: fmt(d.pending.length), hero: !merges, sub: d.pending.length ? 'only a person can settle them' : 'nothing waiting' },
    { key: 'sp-charging', label: 'Charging accounts to match', ...(c ? { value: fmt(c.accounts) }
      : { value: null, na: review == null ? 'still being read' : review._err ? 'the PowerDrive queue could not be read' : 'PowerDrive has not been read yet' }),
      sub: c ? `${countOf(c.suggestions, 'suggestion')}; ${fmt(c.unplaced)} more match no driver` : null },
    { key: 'sp-same', label: 'Confirmed same driver', value: fmt(n('same')), sub: anon ? `${countOf(anon, 'answer')} ${plural(anon, 'names', 'name')} no reviewer` : n('same') ? 'each with its reviewer' : 'none yet' },
    { key: 'sp-diff', label: 'Confirmed different drivers', value: fmt(n('different')), sub: n('different') ? 'never proposed again' : 'none yet' },
  ]).tiles);
}

/* The answered pairs: a table to look somebody up in, the card one click away.
   ─────────────────────────────────────────────────────────────────────────
   458 cards were 458 screens of the same shape; the page was 111,110 px tall.
   Newest first — each answer carries its date since the first version, and
   only the answer "different drivers" was missing one (sql/schema_v156.sql).
   A row opens its card under itself, with Reopen on it. */
let spFilter = 'all';
const recCell = (s) => `${entity('driver', s.driver_ext_id, s.name || 'No name on the record')}<br>${platPill(s.platform)} `
  + `<span class="dim">${s.trips ? countOf(s.trips, 'trip') : hides('BK') ? '' : 'no trips'}</span>`;
function decisions(host, d, onDecide) {
  host.innerHTML = '';
  if (!d.decided.length) { host.append(el('p', 'cap', 'No pair has been answered yet.')); return; }
  const n = (v) => d.decided.filter((p) => p.verdict === v).length;
  const all = [...d.decided].sort((a, b) => String(b.decided_at || '').localeCompare(String(a.decided_at || '')));
  let text = '';
  const chips = el('div', 'chips');
  [['all', `All ${fmt(all.length)}`], ['same', `Same driver ${fmt(n('same'))}`], ['different', `Different drivers ${fmt(n('different'))}`]].forEach(([v, label]) => {
    const b = el('button', 'chip', label);
    b.type = 'button'; b.dataset.v = v;
    b.onclick = () => { spFilter = v; draw(); };
    chips.append(b);
  });
  const bar = el('div', 'toolbar', '<input type="search" aria-label="Find a pair" placeholder="Find a name, a platform or a reviewer">');
  bar.querySelector('input').oninput = (e) => { text = e.target.value.trim().toLowerCase(); draw(); };
  const box = el('div');
  host.append(chips, bar, box);
  const open = (p, ev) => {
    if (ev.target.closest('.sp-open')) return;
    const tr = ev.target.closest('tr');
    const was = tr.nextElementSibling?.classList.contains('sp-open') ? tr.nextElementSibling : null;
    const btn = tr.querySelector('button[aria-expanded]');
    if (was) { was.remove(); btn?.setAttribute('aria-expanded', 'false'); return; }
    const row = el('tr', 'sp-open');
    const cell = el('td'); cell.colSpan = tr.cells.length;
    cell.append(pairCard(p, onDecide));
    row.append(cell); tr.after(row);
    btn?.setAttribute('aria-expanded', 'true');
  };
  function draw() {
    chips.querySelectorAll('.chip').forEach((b) => { b.classList.toggle('on', b.dataset.v === spFilter); b.setAttribute('aria-pressed', String(b.dataset.v === spFilter)); });
    const rows = all.filter((p) => spFilter === 'all' || p.verdict === spFilter).filter((p) => !text
      || [p.canonical?.name, p.alias?.name, sourceLabel(p.canonical?.platform), sourceLabel(p.alias?.platform), p.decided_by].join(' ').toLowerCase().includes(text));
    box.innerHTML = '';
    if (!rows.length) { box.append(el('p', 'cap', 'No answered pair matches.')); return; }
    const same = rows.filter((p) => p.verdict === 'same').length;
    foldRows(box, tableFrom(rows, [
      { label: 'Record 1', key: 'canonical', sortValue: (p) => p.canonical?.name || null, render: (p) => recCell(p.canonical || {}) },
      { label: 'Record 2', key: 'alias', sortValue: (p) => p.alias?.name || null, render: (p) => recCell(p.alias || {}) },
      { label: 'Decision', key: 'verdict', render: (p) => `${DECISION[p.verdict]}${p.source === 'hr_roster' ? '<br><span class="dim">from HR’s list; recorded only</span>' : ''}` },
      { label: 'When', key: 'decided_at', render: (p) => (p.decided_at ? esc(dateStr(p.decided_at)) : '<span class="dim">not recorded</span>') },
      { label: 'By', key: 'decided_by', render: (p) => (p.decided_by ? esc(p.decided_by) : '<span class="dim">not recorded</span>') },
      { label: 'Details', key: 'why', sortValue: (p) => p.why?.short || null, render: (p) => `<button type="button" class="btn sm ghost" aria-expanded="false">${esc(p.why?.short || 'Show')}</button>` },
    ], { sortable: true, sortId: 'spdone', cards: true, cardLead: 'canonical', onRow: open,
      foot: { canonical: `<b>${esc(countOf(rows.length, 'pair'))}</b>`, verdict: `<b>${fmt(same)} same, ${fmt(rows.length - same)} different</b>` } }),
    { shown: 12, total: rows.length, noun: 'answered pair', key: 'sp-done' });
  }
  draw();
}

function samePersonTail(root, d) {
  const st = mergeStatement(d.reconcile);
  if (st) {
    const p = panel('How these answers become merged records', 'The same sum as on Driver records', 'sp-sum');
    p.body.append(st, el('p', 'cap', `Every merged pair is listed on <a class="lnk" href="${href('identity')}">Driver records</a>.`));
    root.append(p.panel);
  }
  if (d.decided.length) {
    const p = panel('Which platforms the answered pairs join', 'Answered pairs by the platforms of their two records', 'sp-pairs');
    root.append(p.panel);
    const by = new Map();
    d.decided.forEach((x) => { const k = pairAcross(x.canonical?.platform, x.alias?.platform, false); by.set(k, (by.get(k) || 0) + 1); });
    const box = el('div'); p.body.append(box);
    hbars(box, [...by.entries()].sort((a, b) => b[1] - a[1]).map(([label, n]) => ({ label, n })), { signed: false, color: '--mk-fill' });
  }
  const anon = d.decided.filter((x) => !x.decided_by).length;
  const host = el('div'); root.append(host);
  absenceBand(host, [
    { label: 'Who gave each answer', hl: anon > 0, fig: anon ? `${fmt(anon)} of ${fmt(d.decided.length)}` : null,
      none: d.decided.length ? 'Every one named' : 'None given',
      why: anon ? `${plural(anon, 'It was', 'They were')} given by somebody not signed in, so no name was recorded.`
        : d.decided.length ? 'Every answer names who gave it.' : 'No pair has been answered yet.' },
    { label: 'What never appears here', fig: null, none: 'Certain matches', why: d.why || '' },
    { label: 'A pair ruled out by its trips', fig: null, none: 'Never asked', why: d.refuted_note || '' },
  ]);
  pageFoot({ colophon: ['the review queue', `${fmt(d.pending.length)} waiting`] }, root);
}
