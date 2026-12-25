/* What a merge of two records rests on, whether it counts in the totals, and
   how the merges add up — said once, for the two pages that show them.
   ─────────────────────────────────────────────────────────────────────────
   #identity ("Driver records") and #same-person ("Possible duplicates") are
   two views of one table, driver_identity_link, and until 2026-12-25 they
   could not be reconciled by reading them: 543 pairs on one, 458 confirmed on
   the other, "450 of 450" confirmations in a footnote, and no sentence saying
   how the three meet. Three things are settled here.

   1. IS THE PAIR ONE DRIVER IN THE TOTALS? Every money and trip total groups
      by person_key, the stored column sql/schema_v53.sql builds: the merge
      register's key for an id it lists, otherwise the folded name. Two
      records are one driver in a total exactly when those two keys are equal,
      so that is what countsAsOne() asks, with personOf() — the same
      expression in JS.

      THE DEFECT IT REPLACES. The route answered "is EITHER record in the
      register?", and called that "in every total". A record can be in the
      register as part of a different pair, which joins nothing here. Measured
      on production, 2026-12-25, over the 543 pairs: 499 answered yes to the
      old question; 463 carry one key. Fifty-one of the "yes" pairs are still
      two rows in every total, and fifteen of the "no" pairs are one row
      already, because their two names fold to the same words. Checked on a
      page that groups by person_key: for the week of 16 to 22 August one such
      "yes" pair drew two rows in the cross-platform table, one trip each.

   2. WHAT WAS FOUND, in a few words. The stored `evidence` is the sentence
      written when the pair was PROPOSED, and it ends "Nothing here proves it
      either way, which is why it is being asked rather than applied". Printed
      beside a pair that has been answered and applied, it says the opposite
      of what happened. So the pages get the finding on its own: the type, a
      short form for the table cell, and one sentence.

   3. THE SUM. mergeReckoning() is the one place the counts are added, so the
      two pages cannot print two versions of it. */
import { personOf } from './identity_map.js';

/* The bases that merge without being asked. api/sameperson_routes.js exports
   the same list as CONCLUSIVE; test/merge_words.test.mjs holds them together. */
const AUTOMATIC = new Set(['shared_phone', 'shared_email']);

export const isAutomatic = (l) => AUTOMATIC.has(l.basis || 'shared_phone');

/** One driver in every money and trip total: both records carry one person key. */
export function countsAsOne(l) {
  const a = personOf(l.alias_ext_id, l.alias_name);
  const b = personOf(l.canonical_ext_id, l.canonical_name);
  return a != null && a === b;
}

const TYPES = {
  shared_phone: 'Same phone',
  shared_email: 'Same email',
  same_name: 'Same name',
  similar_name: 'Similar names',
  shared_car_name: 'Similar names and the same car',
  hr_roster: 'HR’s list',
};
export const evidenceType = (basis) => TYPES[basis || 'shared_phone'] || 'Another match';

/** { type, short, found } for one link, read from its own row; `cars` too,
    where a car in common is part of the evidence. */
export function mergeEvidence(l) {
  const basis = l.basis || 'shared_phone';
  const type = evidenceType(basis);
  const said = String(l.evidence || '');
  if (basis === 'shared_phone' || basis === 'shared_email') {
    const what = basis === 'shared_phone' ? 'phone number' : 'email address';
    return { type, short: type,
      found: `Both records carry the same ${what}${l.phone_tail ? `, ending ${l.phone_tail}` : ''}. `
        + (/changes nothing/.test(said) ? 'The names match as well.' : 'The names alone would not have joined them.') };
  }
  if (basis === 'same_name') {
    const none = /Neither record carries a phone/.test(said);
    return { type, short: none ? 'Same name · no phone on either' : type,
      found: `Both platforms file this driver under the same name.${none ? ' Neither record carries a phone number to check it with.' : ''}` };
  }
  if (basis === 'similar_name') {
    const order = said.match(/same (\d+) parts in a different order/);
    const part = said.match(/\((\d+) of (\d+)\)/);
    if (order) {
      return { type, short: `Same ${order[1]} name parts, different order`,
        found: `Both names are the same ${order[1]} parts, written in a different order.` };
    }
    if (part) {
      return { type, short: `Similar names (${part[1]} of ${part[2]} parts)`,
        found: `Every part of the shorter name is in the longer one: ${part[1]} of its ${part[2]} parts.` };
    }
    return { type, short: type, found: 'One name is contained in the other.' };
  }
  if (basis === 'shared_car_name') {
    const car = said.match(/same cars?: ([^.]+)\./);
    return { type, short: 'Similar names · same car',
      cars: car ? car[1] : null,
      found: 'One name is contained in the other, and both records drove the same car. '
        + 'They never had trips at the same time in different cars.' };
  }
  if (basis === 'hr_roster') return { type, short: type, found: 'HR’s list files both accounts under one employee.' };
  return { type, short: type, found: said };
}

/* The order the statement prints in: what joins by itself first. */
const ORDER = ['shared_phone', 'shared_email', 'same_name', 'similar_name', 'shared_car_name'];

/** How the merges add up.
    `links` are the applied ones (api/identity_links.js `rows`: automatic, or
    confirmed by a person); `hr` is what was answered about HR's own pairs —
    recorded, never merged by an answer — or null when HR's list could not be
    read, which is not the same as none. */
export function mergeReckoning(links, { hr = null } = {}) {
  const by = new Map();
  const add = (o, l) => { o.pairs += 1; if (countsAsOne(l)) o.in_totals += 1; };
  const all = { pairs: 0, in_totals: 0 };
  for (const l of links) {
    const k = l.basis || 'shared_phone';
    if (!by.has(k)) by.set(k, { basis: k, type: evidenceType(k), automatic: isAutomatic(l), pairs: 0, in_totals: 0 });
    add(by.get(k), l);
    add(all, l);
  }
  const rank = (k) => (ORDER.indexOf(k) < 0 ? ORDER.length : ORDER.indexOf(k));
  const auto = links.filter(isAutomatic);
  const named = links.filter((l) => !isAutomatic(l));
  return {
    merged: all.pairs,
    in_totals: all.in_totals,
    driver_pages_only: all.pairs - all.in_totals,
    automatic: auto.length,
    automatic_unseen: auto.filter((l) => !l.confirmed_at).length,
    on_names: named.length,
    hr_same: hr ? hr.same : null,
    /* What Possible duplicates counts as confirmed: names, plus HR's pairs. */
    confirmed_same: hr ? named.length + hr.same : null,
    by_basis: [...by.values()].sort((a, b) => rank(a.basis) - rank(b.basis)),
  };
}

/* What the merges page says under its figures, in the reader's words. Here and
   not in the route so the practice server prints the same sentences. */
export const MERGE_NOTES = Object.freeze({
  basis_note: 'Two records join by themselves when the same phone number is on two different '
    + 'platforms. A number on three records joins nobody, and neither does one that is on two '
    + 'records of one platform: both point to a shared handset, not to one person.',
  precedence_note: 'A person\u2019s answer wins over the rule both ways. A pair somebody refused '
    + 'is never joined again, and a pair somebody confirmed is kept.',
  reach_note: 'Only a record with a phone number can join by itself. Bolt files no phone numbers, '
    + 'so a Bolt record joins only on a name that a person confirms.',
  /* Said without file names since 2026-12-25: the page printed "person_key",
     "api/identity_map.js" and "sql/schema_v53.sql" to its reader. What an
     admin does about it is in docs/COVERAGE.md and CLAUDE.md: the pair goes
     into the register, bin/gen-schema-v53.mjs rebuilds the stored key. */
  applies_note: 'A merge joins the driver pages and the Drivers list at once. Money and trip '
    + 'totals group drivers by a key that is stored with every trip, and a merge changes that '
    + 'key only after an admin adds the pair to the merge register. Until then the totals '
    + 'count the two records as two drivers. Undoing a pair that is already in the register '
    + 'also needs an admin.',
});
