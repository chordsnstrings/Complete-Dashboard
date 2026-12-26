/* Week on week says what it found in plain words, and only what it measured.
   ─────────────────────────────────────────────────────────────────────────
   Stage 2, 2026-12-25 (the audit's #performance, 13 issues). The page printed
   "−7.2σ · one-in-twenty bar 3.5σ" beside a driver's name, "Difference" and
   "Expected" that did not subtract to each other, and nothing at all about
   whether a week that fell by a quarter had been collected. The words now
   come from the functions below, which take the server's answer and nothing
   else, so they are tested here without a browser. The screen itself is in
   test/arkiv_people.test.mjs (ONLY=performance) and the arithmetic behind the
   gap in test/performance_record.test.mjs.

   WHAT WAS TAKEN OUT TO PROVE IT, one at a time, each put back:
     · rarity() without its 1,000 ceiling              → "rarer than" fails
     · collectedLine() without the running branch      → "so far" fails
     · collectedLine() answering Yes on complete null  → "not known" fails
     · hoursOf() adding up the days it has             → "a day missing" fails
     · outliers() by revenue instead of distance       → "furthest" fails
     · noticeOf() counting the running week            → "finished" fails */
let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? (pass++, console.log(`  ✓ ${n}`)) : (fail++, console.log(`  ✗ ${n} ${x}`)); };
const J = JSON.stringify;
globalThis.location ??= { hash: '', href: 'http://x/', search: '' };
const P = await import('../api/public/performance.js');

console.log('\nthe period has a name and its dates');
check('a week: its number and its days, one way of writing it', J(P.periodName('2026-12-14', 'week')) === J({ text: 'Week 51: 14–20 Dec 2026', span: '14–20 Dec 2026' }), J(P.periodName('2026-12-14', 'week')));
check('a month: the whole word', P.periodName('2026-11-01', 'month').text === 'November 2026');

console.log('\nhow unusual, in words');
check('one in 20, one in 300: rounded to one figure', P.rarity(21.3, 'week') === 'about 1 week in 20' && P.rarity(287, 'month') === 'about 1 month in 300', J([P.rarity(21.3, 'week'), P.rarity(287, 'month')]));
check('beyond a thousand it says "rarer than", never a figure four weeks cannot support', P.rarity(147213, 'week') === 'rarer than 1 week in 1,000', P.rarity(147213, 'week'));
check('not measured is not a word', P.rarity(null, 'week') === null);

console.log('\nwho moved');
const mv = (...d) => ({ movement: { tested: 9 }, movers: d.map((direction) => ({ direction })) });
check('one below, none above', P.movedPhrase(mv('down')) === '1 driver is well below their normal; none is above.');
check('some of each', P.movedPhrase(mv('down', 'down', 'up')) === '2 drivers are well below their normal and 1 is well above.', P.movedPhrase(mv('down', 'down', 'up')));
check('nobody', P.movedPhrase(mv()) === 'Nobody is outside their normal range.');
check('nobody COULD be compared → no sentence, not "nobody"', P.movedPhrase({ movement: { tested: 0 }, movers: [] }) === null);

console.log('\nis it fully collected');
const ch = (name, missing = []) => ({ name, missing });
const full = { complete: true, days: 7, settled: 7, priced_pct: 99.8, channels: [ch('Uber · Ecosine'), ch('Yango · Egari')] };
check('a finished week, every day in', P.collectedLine(full, 'week') === 'Yes. Every platform delivered all 7 days, and the fares are in.');
check('a running week answers so far, and for the days that ended', P.collectedLine({ ...full, days: 4 }, 'week', true) === 'Yes, so far: every platform delivered the 4 days that ended, and the fares are in.', P.collectedLine({ ...full, days: 4 }, 'week', true));
const hole = { complete: false, days: 7, settled: 5, priced_pct: 91.2, channels: [ch('Uber · Ecosine'), ch('Yango · Egari', ['2026-12-16', '2026-12-17'])] };
check('a hole names the platform, the days left open and the fares', P.collectedLine(hole, 'week') === 'No: 2 of 7 days can still change. Yango, Egari has not delivered every day; 91.2% of trips carry a fare.', P.collectedLine(hole, 'week'));
check('no channel on record is "not known", never yes', /is not known/.test(P.collectedLine({ complete: null, days: 7, settled: 0, priced_pct: null, channels: [] }, 'week')));
check('a week of which no day has ended says that', P.collectedLine({ complete: null, days: 0, settled: 0, channels: [] }, 'week') === 'No day of this week has ended yet.');
const table = P.collectedRows({ grain: 'week', collected: hole, collected_before: { ...full, channels: [ch('Uber · Ecosine')] } }, { now: { h: 6318.6 }, before: { why: 'the timeline was not read' } });
check('one line a platform, then the fares, then the hours', J(table.map((r) => r.what)) === J(['Uber, Ecosine', 'Yango, Egari', 'Trips that carry a fare', 'Hours drivers were online (Uber)']), J(table.map((r) => r.what)));
check('a missing day is named by its date', /^No: 16 Dec 2026, 17 Dec 2026 missing$/.test(table[1].now.text) && table[1].now.bad === true, J(table[1]));
check('a platform that was not there before is absent with that reason, not "No"', table[1].before.why === 'this platform was not collecting then' && !table[1].before.text, J(table[1].before));
check('no earlier period → every cell of it absent, with the reason', P.collectedRows({ grain: 'month', collected: full, collected_before: null }, null).slice(0, 3).every((r) => r.before.why === 'no earlier month is on record'));

console.log('\nthe hours online');
const days = ['14', '15', '16', '17', '18', '19', '20'].map((d) => ({ day: `2026-12-${d}`, total_h: 900.1, complete: true }));
check('every day in → the sum of the days, and only of this week', P.hoursOf([{ day: '2026-12-13', total_h: 5000, complete: true }, ...days], '2026-12-14', '2026-12-20').h === 6300.7, J(P.hoursOf(days, '2026-12-14', '2026-12-20')));
const short = P.hoursOf(days.map((x, i) => (i === 3 ? { ...x, total_h: null, complete: false, absent_why: 'not read yet' } : x)), '2026-12-14', '2026-12-20');
check('a day missing → no total, and the reason', short.h === undefined && short.why === 'Uber’s timeline is missing 1 day of it: not read yet', J(short));

console.log('\nthe picture');
const dots = [{ n: 'a', completed: 100, value: 6000 }, { n: 'b', completed: 20, value: 2400 }, { n: 'c', completed: 50, value: 3050 }, { n: 'd', completed: 80, value: 3000 }];
check('the names go on the dots furthest from the fleet’s average line', J(P.outliers(dots, 60, 2).map((r) => r.n)) === J(['d', 'b']), J(P.outliers(dots, 60, 2).map((r) => r.n)));
const wk = (period, jobs_median, complete = true) => ({ period, jobs_median, complete });
const run = [wk('2026-11-30', 52), wk('2026-12-07', 55.5), wk('2026-12-14', 39), wk('2026-12-21', 11, false)];
check('the trend names where this week stands among FINISHED weeks', P.noticeOf(run, '2026-12-14', 'week') === '14–20 Dec: 39 trips for the median driver, the lowest of 3 finished weeks.', P.noticeOf(run, '2026-12-14', 'week'));
check('…and says nothing about a week still running', P.noticeOf(run, '2026-12-21', 'week') === null);
check('…a half keeps its half', /55\.5 trips for the median driver, the highest/.test(P.noticeOf(run, '2026-12-07', 'week')));

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
