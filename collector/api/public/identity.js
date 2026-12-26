/* #identity — "Driver records": which platform records are joined into one
   driver, on what evidence, and whether the join counts in the totals.
   ═══════════════════════════════════════════════════════════════════════════
   It started with one report: a driver with 4,461 Uber trips whose page showed
   only his 822 Bolt ones, because the two accounts carried different spellings
   of his name. The two records carry the same phone number and nothing joined
   on it. Fifty-eight people were in that state. The fix is a RULE, and a rule
   that folds two humans into one has to be readable by the person who knows
   them.

   REBUILT 2026-12-25 (MASTER-PLAN side stage; audit, 13 issues). What a reader
   met before:

     · "Records the roster proves belong to the same driver", over 543 pairs of
       which 438 rest on a name that somebody confirmed;
     · beside a pair joined in every total, the sentence written when it was
       only proposed: "Nothing here proves it either way, which is why it is
       being asked rather than applied", 60 to 90 words, 543 times;
     · "Yes — in the stored key", "person_key", "api/identity_map.js",
       "sql/schema_v53.sql";
     · 543 here, 458 on Possible duplicates, 450 in a footnote, and no sum;
     · a count of what is in the totals that was wrong: 499, where 463 are
       (api/merge_words.js says how it was measured).

   Now: the answer first; the pairs as a statement that adds up, the same one
   Possible duplicates prints; then every pair, with what was found in a few
   words and the rest one click away. Three things are still kept apart,
   because they are three different claims: what was JOINED, what a person
   REFUSED (kept and shown, never filtered away), and what the automatic rule
   CANNOT SEE — without which a list of merges reads as "the roster is now
   clean". */
import { el, esc, panel, loading, tableFrom, note, countOf, plural, entity, dateStr, chanChip, fmt,
  glance, glanceBand, bandTiles, absenceBand, pageFoot, foldRows, pill } from './ui.js';
import { hbars } from './charts.js';
import { q, href } from './data.js';
import { answer } from './answers.js';
import { mergeStatement, pairAcross } from './merge_statement.js';

const squash = (s) => String(s || '').toLowerCase().replace(/\s+/g, ' ').trim();

/* The two records of a pair. The second name is printed only where it differs:
   the point of the row is what the platforms filed, and the same name twice
   tells nobody anything. */
const records = (r) => `${chanChip(r.canonical_platform, { tone: null })} ${chanChip(r.alias_platform, { tone: null })}`
  + (squash(r.alias_name) && squash(r.alias_name) !== squash(r.canonical_name)
    ? `<br><span class="dim">also filed as</span> ${esc(r.alias_name)}` : '');

const whyOf = (r) => r.why || { type: 'Another match', short: 'Another match', found: r.evidence || '' };
const evidence = (r) => `<details class="id-ev"><summary>${esc(whyOf(r).short)}</summary><p>${esc(whyOf(r).found)}${whyOf(r).cars ? ` Same car: ${esc(whyOf(r).cars)}.` : ''}`
  + `${r.first_seen_at ? ` First found on ${esc(dateStr(r.first_seen_at))}.` : ''}</p></details>`;

/* Who said yes, and when. An automatic pair says it was automatic — the column
   read "not yet" for a pair already joined in every total, which looked like
   work waiting; a confirmation with no name says so on the row it belongs to. */
const confirmed = (r) => {
  const by = r.confirmed_at
    ? `${esc(dateStr(r.confirmed_at))} <span class="dim">(${r.confirmed_by ? `by ${esc(r.confirmed_by)}` : 'reviewer not recorded'})</span>` : '';
  if (r.automatic) return `Automatic${by ? `<br><span class="dim">also confirmed</span> ${by}` : ''}`;
  return by || '<span class="dim">no date recorded</span>';
};

export async function renderIdentity(root) {
  root.innerHTML = '';
  loading(root);
  const d = await q('/api/drivers/identity-links').catch(() => null);
  root.innerHTML = '';
  if (!d) {
    answer(root, 'identity', {});
    root.append(note('The merged records could not be read just now, so nothing is shown. Load the page again.', 'err'));
    return;
  }
  const links = d.links || [];
  const rec = d.reconcile || {};
  const cov = d.coverage || {};
  answer(root, 'identity', { rec, hr: d.hr_disagrees, links: links.length });
  tiles(root, d, rec, cov);

  if (!links.length) {
    /* Two guesses joined by "or" stood here, over a tile counting 434 accounts
       already read. Which of the two it is, the answer says. */
    const read = +cov.accounts > 0;
    const p = panel('No two records are joined', read ? `${plural(+cov.accounts, 'One account was', `${fmt(+cov.accounts)} accounts were`)} read, and none matches another` : 'No platform account has been read yet');
    p.body.append(el('p', 'cap', 'Records join on a shared phone number, or on a name a person confirms.'));
    root.append(p.panel);
  } else {
    const st = mergeStatement(rec);
    if (st) {
      const p = panel(`How the ${fmt(links.length)} merged pairs break down`, 'What joined them, and whether the totals count each pair as one driver', 'id-basis');
      p.body.append(st);
      root.append(p.panel);
    }
    pairTable(root, links);
    across(root, links);
  }
  refused(root, d.rejected || []);
  absences(root, d, links);
  const more = el('p', 'cap');
  more.innerHTML = `The drivers these join are on <a class="lnk" href="${href('drivers')}">Drivers</a>; `
    + `their documents are on <a class="lnk" href="${href('compliance')}">Papers due</a>.`;
  root.append(more);
}

function tiles(root, d, rec, cov) {
  const band = glanceBand(root, null);
  const n = (d.links || []).length;
  const refusedN = (d.rejected || []).length;
  const held = (v) => (v == null ? { value: null, na: 'the server did not say which pairs the totals join' } : { value: fmt(v) });
  glance(band.tilesHost, bandTiles([
    { key: 'id-merged', label: 'Merged pairs of records', value: fmt(n), hero: true,
      sub: `${fmt(rec.automatic ?? 0)} automatic, ${fmt(rec.on_names ?? 0)} confirmed on a name` },
    { key: 'id-totals', label: 'One driver in every total', ...held(rec.in_totals), sub: `of ${fmt(n)}; money and trips` },
    { key: 'id-pages', label: 'Driver pages only', ...held(rec.driver_pages_only), sub: rec.driver_pages_only ? 'the totals still count two drivers' : 'none' },
    { key: 'id-accounts', label: 'Platform accounts', value: fmt(cov.accounts ?? 0), sub: 'with trips, or listed by a platform' },
    { key: 'id-phone', label: 'With a phone number', value: fmt(cov.with_phone ?? 0), sub: 'can be matched automatically' },
    { key: 'id-nophone', label: 'Without a phone number', value: fmt(cov.without_phone ?? 0), sub: 'Bolt files none, for example' },
    refusedN ? { key: 'id-refused', label: 'Ruled two drivers', value: fmt(refusedN), sub: 'never joined again' } : null,
  ].filter(Boolean)).tiles);
}

/* Every pair, with a search and four ways to narrow it. Each way is somebody's
   list: what an admin still has to apply, what nobody has looked at, and what
   carries no reviewer. */
function pairTable(root, links) {
  const p = panel('Merged pairs', 'Each pair of records, what joined them, and who confirmed it', 'id-links');
  root.append(p.panel);
  const LISTS = [
    ['all', 'All', () => true],
    ['pages', 'Driver pages only', (r) => r.in_totals === false],
    ['auto', 'Automatic, seen by nobody', (r) => r.automatic && !r.confirmed_at],
    ['anon', 'Reviewer not recorded', (r) => r.confirmed_at && !r.confirmed_by],
  ].map(([k, label, is]) => ({ k, label, is, n: links.filter(is).length })).filter((x) => x.k === 'all' || x.n);
  let list = 'all';
  let text = '';
  const chips = el('div', 'chips');
  LISTS.forEach((l) => {
    const b = el('button', 'chip', `${l.label} ${fmt(l.n)}`);
    b.type = 'button'; b.dataset.v = l.k;
    b.onclick = () => { list = l.k; draw(); };
    chips.append(b);
  });
  const bar = el('div', 'toolbar', '<input type="search" aria-label="Find a driver" placeholder="Find a name or a platform">');
  bar.querySelector('input').oninput = (e) => { text = squash(e.target.value); draw(); };
  const box = el('div');
  p.body.append(chips, bar, box);
  const COLS = [
    { label: 'Driver', key: 'canonical_name', render: (r) => entity('driver', r.canonical_ext_id, r.canonical_name || 'Open driver') },
    { label: 'Records joined', key: 'alias_name', sortValue: (r) => pairAcross(r.canonical_platform, r.alias_platform), render: records },
    { label: 'Evidence', key: 'basis', sortValue: (r) => whyOf(r).short, render: evidence },
    { label: 'One driver in the totals?', key: 'in_totals', sortValue: (r) => (r.in_totals ? 1 : 0),
      render: (r) => (r.in_totals ? 'Yes' : pill('Driver pages only', 'warn', 'The money and trip totals count these two records as two drivers until an admin adds the pair')) },
    { label: 'Confirmed', key: 'confirmed_at', render: confirmed },
  ];
  function draw() {
    chips.querySelectorAll('.chip').forEach((b) => { b.classList.toggle('on', b.dataset.v === list); b.setAttribute('aria-pressed', String(b.dataset.v === list)); });
    const is = LISTS.find((l) => l.k === list).is;
    const rows = links.filter(is).filter((r) => !text
      || squash([r.canonical_name, r.alias_name, pairAcross(r.canonical_platform, r.alias_platform)].join(' ')).includes(text));
    box.innerHTML = '';
    if (!rows.length) { box.append(note('No merged pair matches.')); return; }
    const inT = rows.filter((r) => r.in_totals).length;
    foldRows(box, tableFrom(rows, COLS, { sortable: true, sortId: 'idlink', cards: true, cardLead: 'canonical_name',
      foot: { canonical_name: `<b>${esc(countOf(rows.length, 'pair'))}</b>`, in_totals: `<b>${fmt(inT)} yes</b>, ${fmt(rows.length - inT)} no` } }),
    { shown: 12, total: rows.length, noun: 'pair', key: 'id-links' });
  }
  draw();
}

function across(root, links) {
  const p = panel('Which platforms the pairs join', 'Merged pairs by the platforms of their two records', 'id-pairs');
  root.append(p.panel);
  const by = new Map();
  links.forEach((r) => { const k = pairAcross(r.canonical_platform, r.alias_platform); by.set(k, (by.get(k) || 0) + 1); });
  const box = el('div'); p.body.append(box);
  hbars(box, [...by.entries()].sort((a, b) => b[1] - a[1]).map(([label, n]) => ({ label, n })), { signed: false, color: '--mk-fill' });
}

function refused(root, rejected) {
  if (!rejected.length) return;
  const p = panel('Ruled two drivers', 'Pairs that were proposed and somebody refused; they are never joined again', 'id-refused');
  p.body.append(tableFrom(rejected, [
    { label: 'Driver', key: 'canonical_name', render: (r) => entity('driver', r.canonical_ext_id, r.canonical_name || 'Open driver') },
    { label: 'The two records', key: 'alias_name', render: records },
    { label: 'Why not', key: 'rejected_reason', render: (r) => (r.rejected_reason ? esc(r.rejected_reason) : '<span class="dim">no reason recorded</span>') },
    { label: 'Evidence', key: 'basis', sortValue: (r) => whyOf(r).short, render: evidence },
    { label: 'Refused', key: 'rejected_at', sortValue: (r) => r.rejected_at || null,
      render: (r) => (r.rejected_at ? esc(dateStr(r.rejected_at)) : '<span class="dim">date not recorded</span>') },
  ], { sortable: true, sortId: 'idrej', cards: true, cardLead: 'canonical_name' }));
  root.append(p.panel);
}

function absences(root, d, links) {
  const done = links.filter((r) => r.confirmed_at);
  const anon = done.filter((r) => !r.confirmed_by).length;
  const host = el('div'); root.append(host);
  absenceBand(host, [
    { label: 'Who confirmed a pair', hl: anon > 0, fig: anon ? `${fmt(anon)} of ${fmt(done.length)}` : null,
      none: done.length ? 'Every one named' : 'None confirmed',
      why: anon ? `${plural(anon, 'It was', 'They were')} made by somebody not signed in, so no name was recorded.`
        : done.length ? 'Every confirmation names who made it.' : 'Nobody has confirmed a pair yet.' },
    { label: 'What the automatic match can see', fig: null, none: 'Phone numbers', why: d.reach_note || 'It sees only accounts that carry a phone number.' },
    { label: 'Where a merge counts', fig: null, none: 'Driver pages first', why: d.applies_note || 'A merge joins the driver pages at once, and the totals after an admin applies it.' },
  ]);
  pageFoot({ colophon: ['merged records', `${fmt(links.length)} pairs`] }, root);
}
