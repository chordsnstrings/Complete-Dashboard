/* WHAT A MERGE RESTS ON, WHETHER IT COUNTS, AND HOW THE MERGES ADD UP.
   ══════════════════════════════════════════════════════════════════════════
   Driver records said "499 of 543 pairs are in every total". It asked whether
   EITHER record is in the merge register; a record can be there as part of a
   different pair, which joins nothing here. By the key the totals really group
   on, 463 of the 543 are one driver and 80 are two (production, 2026-12-25;
   api/merge_words.js). Held down here:

     1. countsAsOne() is the person key of both records, equal — not presence
        in the register;
     2. the finding is said without the sentence that was written while the
        pair was still a question;
     3. the sum adds up, and HR's answers are beside it, not in it;
     4. a merge HR's list disagrees with is said in names, HR numbers and dates:
        no account id, no column value, no file name.

   REVERSIONS, each run 2026-12-25 by putting the old behaviour back:
     countsAsOne() as "either record is in the register"  -> the two checks on
       a record listed in another pair, and on two names that fold, fail;
     mergeEvidence() returning the stored sentence        -> "no applied pair
       still says it is being asked" fails;
     mergeReckoning() counting HR's pairs into `merged`   -> the sum fails;
     plainContradiction() quoting `why` instead of `said` -> the last section
       fails on a test's file name. */
import { countsAsOne, mergeEvidence, mergeReckoning, isAutomatic, MERGE_NOTES } from '../api/merge_words.js';
import { CONCLUSIVE } from '../api/sameperson_routes.js';
import { MERGES, REFUSED, foldName } from '../api/identity_map.js';
import { contradictionsOf, pairKey, saidDay } from '../api/hr_roster.js';

let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? (pass++, console.log(`  ✓ ${n}`)) : (fail++, console.log(`  ✗ ${n} ${x}`)); };
const J = JSON.stringify;

console.log('one driver in the totals: the same key on both records');
{
  const m = MERGES[0];
  const listed = m.merge.id || m.merge.ids[0];
  const l = (a, an, c, cn) => ({ alias_ext_id: a, alias_name: an, canonical_ext_id: c, canonical_name: cn });
  check('a pair the register joins counts as one', countsAsOne(l(listed, 'x', m.keep.id, m.keep.name)));
  check('…whatever spelling the link carries for the listed record', countsAsOne(l(listed, 'Another Spelling', m.keep.id, m.keep.name)));
  check('a record listed in ANOTHER pair does not make this pair one',
    !countsAsOne(l(listed, 'Test Driver One', 'made-up-1', 'Test Driver One Example')));
  check('two unlisted records whose names fold to the same words count as one',
    countsAsOne(l('made-up-2', 'TEST  DRIVER two', 'made-up-3', 'Test Driver Two')) && foldName('TEST  DRIVER two') === 'test driver two');
  check('two unlisted records with different names do not', !countsAsOne(l('made-up-4', 'Test Driver', 'made-up-5', 'Test Driver Three')));
  check('two records with no name are not one driver', !countsAsOne(l('made-up-6', null, 'made-up-7', null)));
}

console.log('\nwhat was found, without the question it was found with');
const asked = 'Nothing here proves it either way, which is why it is being asked rather than applied.';
const STORED = {
  shared_phone: { phone_tail: '0000', evidence: 'uber filed “A” and bolt filed “B” against the same phone number, ending 0000 — the names do not fold together, so nothing else could have joined them' },
  shared_email: { evidence: 'uber filed “A” and bolt filed “B” against the same email address' },
  same_name: { evidence: `uber and bolt both file this driver as “A”. ${asked} Neither record carries a phone number, so there is no identifier either way.` },
  similar_name: { evidence: `Every part of the shorter name appears in the longer one (3 of 4), which is what one person filed twice usually looks like. ${asked}` },
  shared_car_name: { evidence: 'one name is every word of the other plus more. Both accounts have driven the same car: T00001. Neither the name nor the car is proof on its own.' },
  hr_roster: { evidence: 'HR files both under one employee' },
};
{
  const said = Object.entries(STORED).map(([basis, r]) => [basis, mergeEvidence({ basis, ...r })]);
  check('every way two records are joined has a type, a short form and a finding', said.every(([, w]) => w.type && w.short && w.found), J(said));
  check('no applied pair still says it is being asked', said.every(([, w]) => !/asked rather than|either way|proves it/.test(w.found)), J(said));
  check('no short form is longer than a table cell', said.every(([, w]) => w.short.split(' ').length <= 7), J(said.map(([, w]) => w.short)));
  const by = Object.fromEntries(said);
  check('the parts of a similar name are counted as they were measured', by.similar_name.short === 'Similar names (3 of 4 parts)', by.similar_name.short);
  const order = mergeEvidence({ basis: 'similar_name', evidence: 'Both names are built from the same 4 parts in a different order — in fact they are the same name' });
  check('…and the same parts in another order is said as that', order.short === 'Same 4 name parts, different order', order.short);
  check('a car in common is named', by.shared_car_name.cars === 'T00001', J(by.shared_car_name));
  check('no phone on either record is said', /no phone on either/.test(by.same_name.short), by.same_name.short);
  check('a pair the names already join says so', /names match as well/.test(mergeEvidence({ basis: 'shared_phone',
    evidence: '… — the names also fold together, so this link changes nothing' }).found));
}

console.log('\nthe sum');
{
  const mk = (basis, i, same, more = {}) => ({ basis, alias_ext_id: `a${basis}${i}`, canonical_ext_id: `c${basis}${i}`,
    alias_name: 'Test Driver', canonical_name: same ? 'Test Driver' : 'Test Driver Example', confirmed_at: null, ...more });
  const at = { confirmed_at: '2026-09-21T08:00:00Z' };
  const links = [mk('shared_phone', 1, true), mk('shared_phone', 2, false, at), mk('similar_name', 1, false, at), mk('same_name', 1, true, at), mk('same_name', 2, true, at)];
  const r = mergeReckoning(links, { hr: { same: 7 } });
  check('automatic and names make all the pairs, and HR’s answers are not among them',
    r.merged === 5 && r.automatic === 2 && r.on_names === 3 && r.automatic + r.on_names === r.merged, J(r));
  check('counted as one, and not, make all the pairs', r.in_totals === 3 && r.driver_pages_only === 2, J(r));
  check('what Possible duplicates counts is the names plus HR’s pairs', r.confirmed_same === 10 && r.hr_same === 7, J(r));
  check('an automatic pair nobody has looked at is counted', r.automatic_unseen === 1, String(r.automatic_unseen));
  check('the lines add up to the total, the automatic ones first', r.by_basis.reduce((a, b) => a + b.pairs, 0) === 5
    && r.by_basis.reduce((a, b) => a + b.in_totals, 0) === 3 && r.by_basis[0].automatic, J(r.by_basis));
  const no = mergeReckoning(links, { hr: null });
  check('HR’s list not read is null, not nought', no.hr_same === null && no.confirmed_same === null, J(no));
  check('the automatic ones are the ones the review page never asks about', CONCLUSIVE.every((basis) => isAutomatic({ basis }))
    && !['same_name', 'similar_name', 'shared_car_name'].some((basis) => isAutomatic({ basis })));
}

console.log('\nin the reader’s words');
const CODE = /person_key|\.js\b|\.mjs\b|\.sql\b|schema|rollup|same_name|similar_name|spine|#same-person|canonical|alias/i;
check('the notes under the merges name no file and no column', Object.values(MERGE_NOTES).every((t) => !CODE.test(t)), J(MERGE_NOTES));
/* A reason over fifteen words is cut to its first line on the page (focus.js).
   REVERSION (run 2026-12-25): the older notes put back -> fails. */
check('…and each fits in fifteen words, so all of it is read', [MERGE_NOTES.reach_note, MERGE_NOTES.applies_note].every((t) => t.split(/\s+/).length <= 15), J(MERGE_NOTES));
{
  /* The shape the real list found: Y is HR's first employee's, joined to the
     second's A; the first's own B and A are a pair ruled two people. */
  const refused = new Map([[pairKey('acct-A-0000001', 'acct-B-0000001'), { source: 'register', why: '77 simultaneous trips. Pinned by test/roster_twin.test.mjs too.', said: 'the two Uber accounts had 77 trips at the same time in two different cars' }],
    [pairKey('acct-Y-0000001', 'acct-A-0000001'), { source: 'register', why: 'RULED BY THE OPERATOR', said: 'the operator ruled on 8 Oct 2026 that HR is right' }]]);
  const edge = { a: 'acct-Y-0000001', a_platform: 'yango', b: 'acct-A-0000001', b_platform: 'uber', source: 'link', basis: 'same_name',
    confirmed: true, confirmed_at: '2026-11-20T09:00:00Z', confirmed_by: null, applied: true };
  const matched = [
    { fleet_id: 'ecosine', employee_id: 'T01', full_name: 'Test Driver One', accounts: [{ platform: 'uber', ext_id: 'acct-B-0000001', via: 'uber_id' }, { platform: 'yango', ext_id: 'acct-Y-0000001', via: 'yango_id' }] },
    { fleet_id: 'ecosine', employee_id: 'T02', full_name: 'Test Driver Two', accounts: [{ platform: 'uber', ext_id: 'acct-A-0000001', via: 'uber_id' }] },
  ];
  const ctx = { edges: [edge], refused, same: () => false, rep: (x) => x };
  const [c] = contradictionsOf(matched, ctx);
  const text = [c.title, ...c.facts].join(' ');
  check('it names both people by HR’s own numbers', /Test Driver One \(Ecosine T01\) and Test Driver Two \(Ecosine T02\) are merged as one driver, but HR lists them as two employees/.test(c.title), c.title);
  check('…says what joined them, when, and that nobody is named', /the same name, confirmed on 20 Nov 2026 by somebody whose name was not recorded/.test(text), text);
  check('…why they are two people', /77 trips at the same time in two different cars/.test(text), text);
  check('…and that it was already ruled', /already ruled two drivers here: the operator ruled on 8 Oct 2026/.test(text), text);
  const all = [text,
    ...contradictionsOf(matched, { ...ctx, edges: [{ ...edge, basis: 'shared_phone', confirmed: false }], refused: new Map() }).flatMap((x) => [x.title, ...x.facts]),
    ...contradictionsOf([{ ...matched[0], accounts: [...matched[0].accounts, { platform: 'uber', ext_id: 'acct-A-0000001', via: 'uber_id' }] }], { ...ctx, edges: [] }).flatMap((x) => [x.title, ...x.facts]),
    ...contradictionsOf([matched[0]], ctx).flatMap((x) => [x.title, ...x.facts]),
    ...contradictionsOf([matched[1], { ...matched[1], employee_id: 'T03' }], { ...ctx, edges: [] }).flatMap((x) => [x.title, ...x.facts])];
  check('every kind of contradiction is said without an account id, a column value or a file name', all.length > 8
    && all.every((t) => t && !/acct-|undefined|null/.test(t) && !CODE.test(t)), J(all));
  check('every pair the register refuses has the words a page prints', REFUSED.every((r) => r.said && !CODE.test(r.said)), J(REFUSED.map((r) => r.said)));
  check('a date is written the way the pages write it', saidDay('2026-09-12T21:00:00Z') === '13 Sep 2026' && saidDay('2026-09-23') === '23 Sep 2026' && saidDay('x') === null, saidDay('2026-09-12T21:00:00Z'));
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
