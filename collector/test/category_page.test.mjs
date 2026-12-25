/* The Category page's own sums and words, without a browser.
   ─────────────────────────────────────────────────────────────────────────
   Stage 2, 2026-12-25 (the audit's #driver-category, 10 issues). Three counts
   of "not yet set" stood side by side (323, 146, 126), a money column had no
   total and printed AED 0.00 for people who never drove, one reason was
   printed 323 times, and nothing said in which order categories, thresholds
   and tiers are made. The functions below decide those; the screen is in
   test/driver_category_ui.test.mjs.

   WHAT WAS TAKEN OUT TO PROVE IT, one at a time, each put back:
     · workOf() keeping the company's own accounts     → "left off" fails
     · setUpSteps() calling an unread step To do       → "not known" fails
     · baseOf() adding rows whose figure is not known  → "to the fil" fails
     · idle() always false                             → "did not drive" fails
     · reasonsOf() counting drivers who have a tier    → "adds up" fails
     · hrNumbers() returning every id                  → "clock" fails */
let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? (pass++, console.log(`  ✓ ${n}`)) : (fail++, console.log(`  ✗ ${n} ${x}`)); };
const J = JSON.stringify;
globalThis.location ??= { hash: '', href: 'http://x/', search: '' };
const P = await import('../api/public/drivercategory.js');
const C = await import('../api/public/category.js');

console.log('\none working list');
const person = (id, trips, not_set, extra = {}) => ({ person_id: id, trips_recent: trips, flags: { not_set }, company_account: false, ...extra });
const rows = [person(1, 40, true), person(2, 12, false, { category: 'investor' }), person(3, 0, false), person(4, 7, true), person(5, 0, false, { company_account: true })];
const w = P.workOf(rows);
check('who drove in 60 days, who of them is done, and who is not: the two add up', w.recent === 3 && w.todo === 2 && w.done === 1 && w.done + w.todo === w.recent, J(w));
check('the company’s own account is left off, and counted as that', w.people.length === 4 && w.company === 1 && !w.people.some((r) => r.person_id === 5));

console.log('\nthe order things are made in');
const s = P.setUpSteps({ work: w, sets: 0, month: '2026-11', tiered: 0 });
check('three steps, each with how far it is', J(s.map((x) => [x.done, x.how])) === J([[false, '1 of 3 done'], [false, 'none in force for November 2026'], [false, 'nobody has a tier for November 2026 yet']]), J(s));
check('a step this reader cannot judge is not known, never "to do"', P.setUpSteps({ work: w, noBK: true, sets: 1, month: '2026-11', tiered: 2 })[0].done === null
  && P.setUpSteps({ work: null, sets: null, month: '2026-11', tiered: null }).every((x) => x.done === null));
check('once all three are done the checklist is gone', P.setUpSteps({ work: { ...w, todo: 0, done: 3 }, sets: 2, month: '2026-11', tiered: 3 }).length === 0);

console.log('\nthe tier base');
const t = (o) => ({ days_driven: 20, tier: null, reason: 'not_set', reason_text: 'no category on the month’s last day', ...o });
const T = [t({ revenue: 100.1, money_gross: 120.2, bolt_off: 15.05, yango_off: 5.05, tier: 'C', reason: null }), t({ revenue: 200.2, money_gross: 200.2, bolt_off: null, yango_off: null }),
  t({ revenue: 0, money_gross: 0, days_driven: 0 }), t({ revenue: null, money_gross: null, days_driven: null }),
  t({ revenue: null, money_gross: 5000, reason: 'commission_unmeasured', reason_text: 'x' }), t({ revenue: 11.51, money_gross: 11.51, days_driven: 0 })];
const b = P.baseOf(T, { bolt: { kept: 0.3 }, yango: { kept: 0.2 } });
check('what it was, what came off, what is left: the lines meet the total to the fil', b.drivers === 3 && Math.round((b.gross - b.bolt - b.yango) * 100) === Math.round(b.total * 100) && b.total === 311.81, J(b));
check('…the driver whose commission is not known is counted apart, not added at nothing', b.unknown === 1);
check('…the middle and the highest of the drivers who have one', b.median === 100.1 && b.highest === 200.2, J(b));
check('a month worked out before commission came off has a total and no lines', (() => { const x = P.baseOf([t({ revenue: 10, money_gross: null })], null); return x.total === 10 && x.gross === undefined; })());
check('no day and no money is "did not drive"; money with no driven day is still money', P.idle(T[2]) && P.idle(T[3]) && !P.idle(T[5]) && !P.idle(T[4]), J(T.map(P.idle)));
const g = P.reasonsOf(T);
check('the reasons for no tier are grouped, most first, and add up to the people with none', J(g.map((x) => [x.key, x.n])) === J([['not_set', 4], ['commission_unmeasured', 1]]) && g.reduce((a, x) => a + x.n, 0) === T.filter((r) => !r.tier).length, J(g));

console.log('\nthe words');
check('an HR number is one HR gave: thirteen digits after EMP- is the clock', J(P.hrNumbers({ hr_employee_ids: ['EMP-1765000000000', 'D042', 'EMP-12'] })) === J(['D042', 'EMP-12']));
check('every category says what it means and how the driver is paid', ['company.new', 'company.commissioned', 'company.fixed_salary', 'investor', 'cancelled', 'unset'].every((k) => /^[A-Z].*\.$/.test(C.CAT_MEANS[k] || '')));
check('a person with no category is "Not yet categorized" wherever a category is said', C.catText({}) === 'Not yet categorized' && C.CAT_KEY_LABEL.unset === 'Not yet categorized');
check('the badge carries the meaning on hover', /title="[^"]*Hotel drivers, on a basic salary/.test(C.catBadge({ category: 'company', subcategory: 'fixed_salary', since: '2026-12-01' })), C.catBadge({ category: 'company', subcategory: 'fixed_salary', since: '2026-12-01' }));

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
