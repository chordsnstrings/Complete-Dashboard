/* "Charging accounts to match" (until 2026-12-25 "Wallets to confirm") —
   PowerDrive's review queue, ONE drawing for the two
   pages that show it.
   ─────────────────────────────────────────────────────────────────────────
   src/sources/yocharge.js links a PowerDrive customer (a charging wallet) to
   one of our drivers by itself only when the link is certain; every other
   possible match is a 'candidate' (or 'held': a fold's contradictory
   decisions, sql/schema_v114.sql) that a person confirms or refuses through
   POST /api/charging/link. Until 2026-11-04 that queue was a panel on the
   Charging page only. The operator, that day: "yes add it to the same person
   page too". On production it held 124 suggestions (101 PowerDrive accounts,
   91 drivers), and 48 of them existed because one driver has two records on
   our side — the very question the Same person page decides — so the people
   who answer one queue now find the other beside it.

   WHY A MODULE AND NOT A COPY. Two pages drawing one queue from two copies of
   this code drift the first time one of them is fixed — a fold added on one
   page, a reason worded differently, a decision posted with a different body
   — and the person deciding would be answering one question two ways. So the
   read, the drawing, the fold and the POST live here once, moved out of
   charging.js unchanged (its tests and the old skin's frozen rendering of
   #charging prove the move changed nothing), and each page says only where to
   draw it and what to read again after a decision: the Charging page its
   wallets and cars as well (a confirmation lists its wallet at once and takes
   its charges off their cars until the next run works them out again), the
   Same person page the queue alone (a PowerDrive link changes no same-person
   pair).

   NOT ON THE FIRST SCREEN, NOR THE PHONE'S. Only the two page modules import
   this, so it is fetched when one of them opens (test/lazy_pages.test.mjs),
   it is not on the phone's static import path that sw.js precaches
   (test/tokens.test.mjs §8), and nothing in it runs at load. */
import { el, esc, note, tableFrom, foldRows, plural } from './ui.js';
import { fmt } from './charts.js';
import { qAll } from './data.js';
import { post, who, toSignIn } from './access.js';

/** The queue's one read, as both pages ask for it. A failure comes back as
    { _err } for drawReview to say in words — never a rejection that leaves
    the panel on its skeleton. The route takes no window (it is a queue, not a
    span), and answers `no-store`, so nothing serves it from a cache. */
export const readReview = () => qAll('/api/charging/review').catch((e) => ({ _err: e }));

/* WHY A PAIR IS SUGGESTED, in the reader's words. The reasons are written by
   src/sources/yocharge.js for whoever maintains the matching ("no distinctive
   word in common", "held by the same-person register"), and stood in small
   grey type at the end of a sentence with two buttons after it. Each keeps its
   own number; a reason this list does not know is printed as it was sent. */
const WHY = [
  [/^this person matches (\d+) PowerDrive customers$/, 'Our driver matches $1 PowerDrive customers'],
  [/^this mobile belongs to (\d+) of our records$/, 'This mobile is on $1 of our records'],
  [/^(\d+) PowerDrive customers share this mobile$/, '$1 PowerDrive customers have this mobile'],
  [/^the mobile matches but the names do not agree.*$/, 'The mobile matches; the names share no word'],
  [/^this person[’']s accounts are held by the same-person register$/, 'One of our driver’s own records is still being settled'],
  [/^in our fleet group at PowerDrive; the name matches, nothing else does$/, 'Only the name matches; the customer is in our fleet group'],
];
export const whySuggested = (reason) => {
  const r = String(reason || '').trim();
  const hit = WHY.find(([re]) => re.test(r));
  return hit ? r.replace(hit[0], hit[1]) : r ? r.charAt(0).toUpperCase() + r.slice(1) : 'No reason recorded';
};

/** What the queue holds, for a tile and for the first line: accounts, not
    rows. One PowerDrive customer can be suggested to several of our drivers —
    on production 51 suggestions were 43 customers — and it is the customer
    that needs an owner. Null when there is no queue to count. */
export const reviewCounts = (w) => (!w || w._err || w.why || !Array.isArray(w.review) ? null
  : { suggestions: w.review.length, accounts: new Set(w.review.map((r) => r.yc_user_id)).size, unplaced: (w.unplaced || []).length });

/** Draw the queue `w` (GET /api/charging/review, or { _err }) into `host`.
    `again` is awaited after a decision is saved: it must read the queue again
    and call this once more, with whatever else the page wants redrawn.
    A TABLE SINCE 2026-12-25 (audit): account, our driver, why, answer. It was
    a list of sentences, and to compare two suggestions for one customer the
    reader had to find the names inside them. */
export function drawReview(host, w, again) {
  host.innerHTML = '';
  if (w?._err) { host.append(note(`The queue could not be read: ${w._err.message}`, 'bad')); return; }
  if (!w || w.why || !Array.isArray(w.review)) { host.append(el('p', 'cap', esc(w?.why || 'Nothing to match until PowerDrive has been read.'))); return; }
  if (!w.review.length && !w.unplaced.length) { host.append(el('p', 'cap', 'Nothing waiting: every PowerDrive customer is matched, refused, or not one of ours.')); return; }
  if (w.review.length) {
    const box = el('div', 'pd-review');
    const at = new Map(w.review.map((r, i) => [r, i]));
    const tbl = tableFrom(w.review, [
      { label: 'PowerDrive account', key: 'yc_name', render: (r) => `<b>${esc(r.yc_name || 'Unnamed customer')}</b>`
        + `${r.yc_phone || r.yc_fleet_group ? `<br><span class="dim">${esc([r.yc_phone, r.yc_fleet_group && `group ${r.yc_fleet_group}`].filter(Boolean).join(' · '))}</span>` : ''}` },
      { label: 'Our driver', key: 'our_name', render: (r) => esc(r.our_name || `Driver record ${r.person_id}`) },
      { label: 'Why suggested', key: 'reason', render: (r) => `${r.tier === 'held' ? '<b>On hold</b>: ' : ''}${esc(whySuggested(r.reason))}` },
      { label: 'Answer', key: 'person_id', cls: 'pd-ans', render: (r) => (!who.signedIn ? '<button type="button" class="btn sm" data-signin>Sign in to answer</button>' : `<button type="button" class="btn sm" data-i="${at.get(r)}" data-d="confirm">Same driver</button> `
        + `<button type="button" class="btn sm ghost" data-i="${at.get(r)}" data-d="refuse">Not this driver</button> <span class="cap" role="status"></span>`) },
    ], { cards: true, cardLead: 'yc_name' });
    foldRows(box, tbl, { shown: 10, total: w.review.length, noun: 'suggestion', key: 'pd-review' });
    /* One listener on the box: a fold or a card layout moves the rows about,
       and a button wired by itself would be left behind. */
    box.addEventListener('click', async (e) => {
      if (e.target.closest('button[data-signin]')) { toSignIn(); return; }
      const b = e.target.closest('button[data-d]');
      if (!b) return;
      const r = w.review[Number(b.dataset.i)];
      const cell = b.parentElement;
      const msg = cell.querySelector('.cap');
      const both = [...cell.querySelectorAll('button')];
      both.forEach((x) => { x.disabled = true; }); msg.textContent = 'Saving…';
      try { await post('/api/charging/link', { yc_user_id: r.yc_user_id, person_id: Number(r.person_id), decision: b.dataset.d }); await again(); }
      catch (err) { msg.textContent = err.message; both.forEach((x) => { x.disabled = false; }); }
    });
    host.append(box);
  }
  if (w.unplaced.length) {
    const d = el('details', 'pd-unplaced');
    const n = w.unplaced.length;
    d.innerHTML = `<summary class="cap">${esc(`${fmt(n)} more PowerDrive ${plural(n, 'customer', 'customers')} in our fleet groups ${plural(n, 'matches', 'match')} no driver`)}</summary>`
      + `<p class="cap">${plural(n, 'It matches', 'They match')} none of our drivers by mobile, email or name: a driver who has left, or one registered with a number we do not hold. `
      + `${w.unplaced.map((u) => `${esc(u.yc_name || 'unnamed')} <span class="dim">${esc(u.yc_phone || '')}`
        + `${u.yc_fleet_group ? ` · ${esc(u.yc_fleet_group)}` : ''}${u.stranded ? ' · an earlier answer named a driver record since removed' : ''}</span>`).join(' · ')}</p>`;
    host.append(d);
  }
  const ul = el('ul', 'sp-facts');
  ul.append(el('li', null, '“Same driver” says the PowerDrive customer is that driver.'),
    el('li', null, '“Not this driver” stops the pair being suggested again.'),
    el('li', null, 'Answering needs a signed-in Owner, Management, Finance manager or HR officer.'));
  host.append(ul);
}
