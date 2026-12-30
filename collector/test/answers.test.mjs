/* ANS — each page's answer line and Act-on strip (api/public/answers.js, the
   rules; api/public/answerline.js, the box).
   ═════════════════════════════════════════════════════════════════════════
   The second half of FOCUS (HANDOFF 0.9; docs/AUDIT.md "Verbosity"): every
   main page opens with ONE line answering its own question, computed from the
   data the page already fetched, with its basis, and up to three concrete
   actions, each a link to where the action happens. What this file holds:

   1. THE RULES, one fixture per page, the sentence pinned where the wording
      is the operator's to review (FIX-STATUS ANS) — and every ABSENT case,
      each with its TRUE reason: the server's own `why` where it sent one, the
      page's own failure sentence where the call failed, never a zero for an
      unknown (an unread figure is absent, not "AED 0.00 behind").
   2. THE GUARD: a sentence carrying NaN / undefined / null is refused and the
      answer drawn absent; a rule that throws is drawn absent with the error;
      never more than three actions.
   3. THE WIRING, read from the source: each page calls its hook where its data
      is in hand; render() empties the box on every navigation; the two modules
      on the phone's static import graph load answers.js only when used; and
      neither module can issue a request (no fetch, api, q…, import() in them).
   4. IN CHROMIUM, on mockapi's synthetic data (serviceWorkers blocked,
      Asia/Dubai): on every page with a rule (the fourteen main pages and four
      more) at 1280 under Arkiv the box sits
      between the title block and #view — never inside #view, whose first
      child the page contract pins — with a line, a basis, and at most three
      actions whose addresses are real routes; light AND dark keep every text
      in it at AA contrast against what it sits on; at 390 the box never
      widens the page and every action is at least 44px tall; an in-page action
      scrolls to its panel; a navigation clears the box. (The check that the
      Classic skin never built it went with the Classic screen, removed
      2026-12-25: no browser can reach that skin now.)

   1b. THE INDEPENDENT REVIEW (2026-11-12, FIX-STATUS ANS13–ANS20): nothing
      withheld from the reader's role, nothing from a call that failed, and
      nothing the server did not send is said as a zero, given a false
      reason, or listed under "Nothing to act on" as a check that passed —
      #drivers (bookings/licence dates withheld, the pair backlog uncounted),
      #unauthorized (revenue withheld, counts missing, the seat units),
      #compliance (either call failed — also end to end in §4), #payouts,
      #target, #month-target, #overview, #compare, #revenue; and verb
      agreement at one. §4 replays the server's withheld #drivers answer
      (null BK/DOC fields + x-fm-withheld) through the real hook.

   Revert proofs (FIX-STATUS ANS): clearAnswer() out of render() → §4
   "navigating away clears it" fails; the payouts hook out → §4 payouts fails
   and §3 fails; the BAD guard out of answerFor → §2 fails; the 44px floor out
   of arkiv.css → §4 "at 390" fails. Each file restored byte for byte. */
import { readFileSync } from 'node:fs';
import { answerFor, RULES, winPhrase, scopeWords, num } from '../api/public/answers.js';
import { ACTS_MAX } from '../api/public/answerline.js';
import { foundLine, sideOf } from '../api/public/findingwords.js';

let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? (pass++, console.log(`  ✓ ${n}`)) : (fail++, console.log(`  ✗ ${n} ${x}`)); };
const H = (...a) => `#${a.filter(Boolean).join('/')}`;
const ctx = { win: 'This month', href: H, now: new Date('2026-11-12T08:00:00Z') };
const run = (page, data, c = ctx) => answerFor(page, data, c);
const J = (x) => JSON.stringify(x);

console.log('1 · the rules, page by page — the answer, and every absent case with its true reason');

/* ── #target ── */
{
  const t = { month_name: 'November', summary: { ahead: -187059.48, under: 20, unsettled: 0, today_needs: 83481.88 },
    /* 20 days short of their plan and one over it: the page judges each day
       against the plan it was set, so the days carry both figures. */
    days: [...Array(20).fill({ state: 'past', settled: true, plan: 60000, earned: 50000 }), { state: 'past', settled: true, plan: 60000, earned: 61000 }, { state: 'today' }],
    yesterday: { verdict: 'under', diff: -4000, day: '2026-11-11', label: 'Wed 11', drove: 93, reached: 24, trips_min: 12 } };
  const h = { clock: '09:21', revenue: { ahead: -3283.99, estimate: true, this_hour: { label: '09:00–10:00', catch_up: 4948.2 } },
    trips: { ahead: -68, this_hour: { catch_up: 91 } } };
  const r = run('target', { t, h });
  check('#target: the month so far, the days under, what today asks',
    r.text === 'So far it is AED 187,059.48 behind the plan as set, with 20 of 21 days under.', r.text);
  const bare = run('target', { t: { ...t, days: [...Array(21).fill({ state: 'past' }), { state: 'today' }] }, h });
  check('…an answer with no plan per day judges none: never "0 of 21 days under"', bare.text === 'So far it is AED 187,059.48 behind the plan as set, over 21 days.', bare.text);
  check('…acts: right now, this hour, yesterday — capped at three, each to where it is done',
    r.acts.length === 3 && r.acts[0].to === 'tp-today' && /Right now AED 3,283.99 \(est\.\) and 68 trips behind today’s target pace at 09:21/.test(r.acts[0].text)
      && r.acts[1].to === 'tp-rev' && /AED 4,948.20 and 91 trips/.test(r.acts[1].text) && /69 of the 93 who drove yesterday/.test(r.acts[2].text) && r.acts[2].href === '#month-target/month/trips', J(r.acts));
  check('…states its basis', /^Basis: /.test(r.basis) && /Gross Revenue before platform commission/.test(r.basis), r.basis);
  check('#target: the call failed → absent, with the page’s own sentence',
    run('target', { t: { _err: new Error('HTTP 502') } }).absent === 'The month could not be read: HTTP 502.');
  check('#target: no target set → absent with the server’s own why',
    run('target', { t: { month_name: 'December', why: 'No target was set for December 2026.', days: [] } }).absent === 'No target was set for December 2026.');
  check('#target: the plan to date unread → absent, never "AED 0.00 behind"',
    /could not be read/.test(run('target', { t: { month_name: 'November', summary: { ahead: null }, days: [{ state: 'past' }] } }).absent || ''));
  const met = run('target', { t: { month_name: 'November', summary: { met: true, earned: 1800000, month_target: 1750000 }, days: [{ state: 'past' }] } });
  check('#target: a month already met says so, and asks for nothing', /target is met: AED 1,800,000.00 Gross Revenue against AED 1,750,000.00/.test(met.text) && !met.acts.length, J(met));
}

/* ── #overview ── */
{
  const k = { trips: 17965, cancel_pct: 4 };
  const daily = Array.from({ length: 22 }, () => ({ trips: 817 }));
  const byPlat = [{ label: 'uber', n: 16528 }, { label: 'bolt', n: 1000 }, { label: 'yango', n: 437 }];
  const cmp = { change_pct: { trips: -1.8 }, previous: { from: '2026-09-09', to: '2026-09-30' } };
  const r = run('overview', { k, daily, byPlat, cmp });
  check('#overview: bookings, a day, against the span before, the leading channel',
    /^17,965 bookings this month, 817 a complete day: 1\.8% fewer than 9–30 Sep( 2026)?\. Uber carried 92% of them \(16,528\)\.$/.test(r.text), r.text);
  const over = run('overview', { k, daily, byPlat, cmp: { ...cmp, previous: { from: '2026-08-25', to: '2026-09-30' } } });
  check('…a span over two months names both', /than 25 Aug( 2026)? – 30 Sep( 2026)?\./.test(over.text), over.text);
  check('…every channel, both fleets, in the basis', /every platform, both fleets/.test(r.basis), r.basis);
  const f = run('overview', { k, daily, byPlat, cmp: null }, { ...ctx, platform: 'uber' });
  check('…under a channel chip: no "Uber carried 100% of them", and the basis names the chip',
    !/carried/.test(f.text) && /Uber only/.test(f.basis), `${f.text} | ${f.basis}`);
  const gap = run('overview', { k, daily: [...daily.slice(2), { trips: null, uncollected: true }, { trips: null, uncollected: true }], byPlat });
  check('…uncollected days are an act, linked to the page that names the failing source',
    gap.acts.some((a) => /2 of 22 days were never collected/.test(a.text) && a.href === '#coverage'), J(gap.acts));
  check('#overview: no counts → absent', run('overview', {}).absent === 'The booking counts did not load.');
  check('#overview: a booking count that is not a number → absent, not "0 bookings"',
    /could not be read/.test(run('overview', { k: { trips: null } }).absent || ''));
  check('…and withheld from the role → said as withheld, not as unread',
    run('overview', { k: { trips: null, _withheld: { BK: 'A' } } }).absent === 'The booking count is not shown to your role.');
}

/* ── #month-target ── */
{
  const v = { month_name: 'October', summary: { month_target: 1749239.6, days_left: 10, per_day_left: 75186.01 },
    days: [{ state: 'past' }, { state: 'today' }],
    trajectory: { avg: { month_end: 1472980.67, pct: 84.2 }, recent: { days: 7, per_day: 46668.83 } },
    drivers: { rows: [{ money_on: false, trips_on: false }, { money_on: true, trips_on: false }, { money_on: false, trips_on: true }] } };
  const r = run('month-target', v);
  check('#month-target: where the month lands at this pace',
    r.text === 'October will end at about AED 1,472,980.67 Gross Revenue, 84.2% of its target. Reaching it needs 1.6 times the recent daily run-rate.', r.text);
  check('…acts: behind on money, behind on trips, what each day left must bring — each to its panel',
    r.acts.length === 3 && r.acts.every((a) => a.href === '#month-target') && r.acts[0].to === 'mt-drivers' && r.acts[2].to === 'mt-path'
      && /2 of 3 active drivers are behind their Gross Revenue target/.test(r.acts[0].text), J(r.acts));
  check('#month-target: failed → absent', run('month-target', { _err: new Error('timeout') }).absent === 'The month could not be read: timeout.');
  check('#month-target: no summary → the server’s why', run('month-target', { month_name: 'May', why: 'No target for May.' }).absent === 'No target for May.');
  check('#month-target: target withheld → said as withheld, not as missing',
    run('month-target', { month_name: 'May', summary: { month_target: null }, _withheld: { REV: 'A' } }).absent === 'The month’s target is not shown to your role.');
  check('#month-target: nothing finished → no pace to carry (absent)',
    /no pace to carry/.test(run('month-target', { month_name: 'May', summary: { month_target: 5 }, days: [{ state: 'today' }], trajectory: {} }).absent || ''));
}

/* ── #top-performers ── */
{
  const week = { monday: '2026-12-14', n: 51, span: '14–20 Dec 2026', text: 'Week 51: 14–20 Dec 2026' };
  const base = { week, money: true, top: { name: 'Test Driver One', rate: 'AED 644.62' }, perDay: 'AED 320.22', change: -30.51, prevWeek: '7–13 Dec 2026', open: [], ranked: 90, rest: 16 };
  const r = run('top-performers', base);
  check('#top-performers: who, how much, over which dates, and the fleet beside it',
    r.text === 'Test Driver One brought in the most in the week of 14–20 Dec 2026: AED 644.62 Net Revenue per day worked. The fleet average was AED 320.22, 30.5% below 7–13 Dec 2026.', r.text);
  check('…a week that has not settled is the first thing to act on', /^2 days of this week have not settled/.test(run('top-performers', { ...base, open: ['2026-12-19', '2026-12-20'] }).acts[0].text));
  check('…a settled one is not mentioned there', !r.acts.some((a) => /settled/.test(a.text)), J(r.acts));
  const work = run('top-performers', { ...base, money: false, hidden: true, top: { name: 'Test Driver One', rate: '15.3' }, perDay: '7.2', change: null });
  check('…money withheld from the role is said as that, not as a week with no fares', /money is not shown to your role/.test(work.basis) && /15\.3 bookings per day worked/.test(work.text), J(work));
  check('…no whole week → absent', run('top-performers', { none: true }).absent === 'No whole week is on record yet.');
}

/* ── #drivers ── */
{
  const r = run('drivers', { total: 330, active: 115, idle: 139, never: 76, completed: 3200, net: 121000.5, expired: 144, expiredDrove: 40,
    shared: { n: 61, date: '1 Jan 2026' }, notFilled: 151, pendingPairs: 47 });
  check('#drivers: who drove, what they brought in, who is idle, who never drove',
    r.text === '115 of 330 drivers drove this month and brought in 3,200 completed trips and AED 121,000.50 Net Revenue. 139 are idle and 76 have never driven.', r.text);
  check('…acts: Compliance, the HR roster, the pairs awaiting review',
    J(r.acts.map((a) => a.href)) === J(['#compliance', '#hr-roster', '#same-person']), J(r.acts));
  /* It read "144 drivers cannot legally drive". The file may be what is out of
     date: 40 of them drove, and 61 share one date. */
  check('…a licence reads as expired ON FILE, with how many of them drove and the date many share — never "cannot legally drive"',
    r.acts[0].text === 'The licence on file has expired for 144 drivers, and 40 of them drove. 61 share one date, 1 Jan 2026: check the register first'
      && !/legally/.test(J(r)), r.acts[0].text);
  check('…the basis in plain words', r.basis === 'Basis: each row is one person. Two platform accounts are joined only after a manager confirmed they are the same person. A licence date is HR\u2019s first, then a platform\u2019s.', r.basis);
  const noMoney = run('drivers', { total: 330, active: 115, idle: 139, never: 76, completed: 3200, net: null });
  check('…money that could not be measured is left out of the line, not said as zero',
    /brought in 3,200 completed trips\. 139/.test(noMoney.text) && !/AED/.test(noMoney.text), noMoney.text);
  check('…nobody has a category yet → it is on the list to do', run('drivers', { total: 330, active: 1, unset: 330 }).acts.some((a) => a.href === '#driver-category'));
  check('#drivers: no directory → absent', run('drivers', {}).absent === 'The list of drivers did not load.');
  check('#drivers: an empty directory → absent with why, not "0 drivers"', /no driver on the list/.test(run('drivers', { total: 0 }).absent || ''));
  const clean = run('drivers', { total: 3, active: 3, idle: 0, never: 0 });
  check('…nothing fired → "none" says what was checked', !clean.acts.length && /^Nothing to act on: /.test(clean.none), J(clean));
}

/* ── #vehicles (counted with the cohorts the page's tiles use) ── */
{
  const rows = [
    { vin: 'A', trips: 5, last_fix: 1 }, { vin: 'B', trips: 0, telematics_journeys: 2, last_fix: 1 },
    { vin: 'C', trips: 0, telematics_journeys: 0, cab_days_moved: 0, last_fix: 1, stale: true, fix_age_min: 2000 }, { vin: 'D', trips: 3, doc_days_left: 5, last_fix: 1 },
    { vin: null, trips: 9 },
  ];
  const r = run('vehicles', { rows });
  check('#vehicles: earning of cars, moved without a booking, did not move',
    r.text === '2 of 4 cars took a booking this month; 1 moved without one and 1 did not move at all.', r.text);
  check('…acts go to the cohort lists, the same predicates as the tiles',
    J(r.acts.map((a) => a.href)) === J(['#cohort/vehicles-moved-no-booking', '#cohort/vehicles-still', '#cohort/vehicles-stale']), J(r.acts));
  check('#vehicles: not loaded → absent', run('vehicles', {}).absent === 'The car directory did not load.');
  check('#vehicles: plates but no VIN → absent with the count of plates', /None of the 1 plate/.test(run('vehicles', { rows: [{ vin: null }] }).absent || ''));
}

/* ── #unauthorized ── */
{
  const sum = { totals: { segments: 16881, unauthorized: 699, unauth_km: 10591, needs_a_human: 221, unverifiable: 106 }, value: { forgone_aed: 48612.69 } };
  const r = run('unauthorized', { sum, vehicles: 83, stuck: 12, dead: 9 });
  check('#unauthorized: journeys with no booking, km, revenue forgone',
    r.text === '699 of 16,881 journeys examined this month had no booking behind them: 10,591 km, an estimated AED 48,612.69 of lost revenue.', r.text);
  check('…acts: the unverifiable journeys (the list of exactly those), the ranked cars, the seat sensors',
    r.acts.length === 3 && /^106 journeys could not be compared with every booking; each says why/.test(r.acts[0].text) && r.acts[0].href === '#segments/verdict/unverifiable'
      && r.acts[2].to === 'Seat sensor health', J(r.acts));
  const nov = run('unauthorized', { sum: { totals: { segments: 10, unauthorized: 3, unauth_km: 20 }, value: { forgone_aed: null, basis: 'No fare rate is set.' } } });
  check('…no rate → revenue forgone named as not valued, with the server’s reason — never AED 0.00',
    /lost revenue is not estimated: No fare rate is set\.$/.test(nov.text) && !/AED 0\.00/.test(nov.text), nov.text);
  check('#unauthorized: no journey examined → absent', /No seat sensor recorded a journey this month/.test(run('unauthorized', { sum: { totals: { segments: 0 } } }).absent || ''));
  check('#unauthorized: no summary → absent', run('unauthorized', {}).absent === 'The unauthorized-trip summary did not load.');
}

/* ── #payouts ── (rewritten 2026-12-25: the line leads with the page's own
   period, from the sums payouts.js prints, and never says "the bank") */
{
  const d = { coverage: [{ platform: 'uber', publishes_payouts: true }, { platform: 'yango', publishes_payouts: false }] };
  const v = { ok: true, n: 16, total: 769039.91, words: 'in the last 30 days', record: 385, uncheckable: 295, missing: 394,
    latest: { on: '2026-12-21', delta: 423.4, delta_pct: 0.28 }, wide: [{ paid_on: '2026-02-16', delta_pct: 80.35 }, { paid_on: '2026-02-16', delta_pct: 84.78 }] };
  const r = run('payouts', { d, v });
  check('#payouts: what the platforms report for the period, and the latest checked payout',
    r.text === 'The platforms report 16 settlements in the last 30 days, AED 769,039.91; the latest checked Uber payout, 21 Dec 2026, is AED 423.40 above Uber’s payout report (0.28%).', r.text);
  check('…acts: the settlements far off, those that cannot be checked and the statement days (three is the cap)',
    r.acts.length === 3 && /^2 settlements .*the furthest 84.8% on 16 Feb 2026/.test(r.acts[0].text) && r.acts[0].to === 'payout-diff'
    && /^295 settlements cannot be checked/.test(r.acts[1].text) && /^394 Uber statement days not collected/.test(r.acts[2].text), J(r.acts));
  check('…and the platform that publishes none, when there is room', /Yango publishes no payout to the company: its money/.test(run('payouts', { d, v: { ...v, wide: [], missing: 0 } }).acts[1]?.text || ''));
  /* Since Stage 9 a person can load a bank statement (Bank match). The sentence
     follows what is loaded; until then the bank is claimed for nothing. */
  check('…and nothing claims the bank was read', !/reached the bank|bank transfer/i.test(J(r)) && /No bank statement has been loaded/.test(r.basis), r.basis);
  check('…and with a statement loaded it says that only matched lines count', /for matched lines only/.test(run('payouts', { d: { ...d, bank_statements: 1 }, v }).basis));
  check('…a failed comparison is said, never a checked payout invented',
    /did not load, so none is checked/.test(run('payouts', { d, v: { ...v, ok: false, latest: null, uncheckable: null, wide: [] } }).text));
  check('#payouts: no register → absent', run('payouts', {}).absent === 'The settlements did not load.');
  check('…none in the period, some on record: both said',
    run('payouts', { d, v: { ...v, n: 0, total: 0, words: 'in Jan 2025', record: 5 } }).text === 'No platform reports a settlement in Jan 2025; 5 settlements are on record.');
  const empty = { ok: true, n: 0, total: 0, words: 'in the last 30 days', record: 0, wide: [], uncheckable: 0, missing: null, latest: null };
  check('…an empty register is about collection', run('payouts', { d: { coverage: [] }, v: empty }).text === 'No settlement has been collected from any platform yet.');
  check('…and under a chip, nothing on record for THAT chip — never "none from any platform"',
    run('payouts', { d: { coverage: [] }, v: empty }, { ...ctx, platform: 'yango' }).text === 'No settlement is on record for Yango only, both fleets.');
}

/* ── #low-performers ── */
{
  const v = { from: '2026-10-01', to: '2026-10-21', counted_days: 21, hotel: 'hide',
    totals: { population: 106, below_target: 100000, below_gross: 70200, no_cause: 9, hidden_hotel_only: 17 },
    rows: [{ band: 'lt50', trend: { verdict: 'slipping' } }, { band: 'lt80', trend: { verdict: 'steady' } }] };
  const r = run('low-performers', { v, hotelWord: 'Hotel-only drivers not counted', span: '1–21 Oct 2026' });
  check('#low-performers: how many are below, who is not counted, how much short and at what share',
    r.text === '2 of 106 drivers are below their Gross Revenue target over 1–21 Oct 2026 (17 hotel-only drivers not counted). Together they are AED 29,800.00 short, at 70.2% of target.', r.text);
  check('…the basis names the span, the fleets and the hotel setting the page is on',
    r.basis === 'Basis: each driver’s Gross Revenue, before commission, against their own Gross Revenue target, 21 days counted, both fleets; hotel-only drivers not counted.', r.basis);
  check('…acts: under half, slipped, no measured cause — each to its panel',
    J(r.acts.map((a) => a.to)) === J(['lp-list', 'lp-weeks', 'lp-why']), J(r.acts));
  check('#low-performers: failed → absent', run('low-performers', { v: { _err: new Error('HTTP 504') } }).absent === 'The list could not be read: HTTP 504.');
  check('#low-performers: the server’s why', run('low-performers', { v: { why: 'No target is set for this period.' } }).absent === 'No target is set for this period.');
}

/* ── #performance (2026-12-25) ── */
{
  const base = { name: { text: 'Week 51: 14–20 Dec 2026', span: '14–20 Dec 2026' }, grain: 'week', running: false, last: true, prev: '7–13 Dec 2026', drivers: 108, trips: 4145, gross: 260222.79,
    tripsChange: -24.7, grossChange: -31.9, moved: '1 driver is well below their normal; none is above.', down: 1, up: 0, complete: true, beforeComplete: true };
  const p = run('performance', base);
  check('#performance: the week by its dates, the fall in trips and in Gross Revenue, and who is off their normal',
    p.text === '108 drivers completed 4,145 trips in the last complete week, 14–20 Dec 2026: 24.7% fewer trips and 31.9% less Gross Revenue than in 7–13 Dec 2026. 1 driver is well below their normal; none is above.', p.text);
  check('…it leads to them', J(p.acts.map((a) => a.to)) === J(['perf-movers']), J(p.acts));
  const late = run('performance', { ...base, complete: false });
  check('…a week that is not fully collected says so first', late.acts[0].to === 'perf-collected' && /not fully collected/.test(late.acts[0].text), J(late.acts));
  const before = run('performance', { ...base, down: 0, beforeComplete: false });
  check('…and so does a hole in the week it is compared with', J(before.acts.map((a) => a.to)) === J(['perf-collected']) && /week before is not fully collected/.test(before.acts[0].text), J(before.acts));
  const run2 = run('performance', { ...base, running: true, soFar: '4 of 7 days', last: false, prev: null, tripsChange: null, grossChange: null, moved: null, down: 0 });
  check('…a running week is not compared, and claims no check it did not make', run2.text === '108 drivers completed 4,145 trips so far in 14–20 Dec 2026 (4 of 7 days).' && !run2.none && !run2.acts.length, J(run2));
  check('…nothing to act on only where the collection is known', !!run('performance', { ...base, down: 0 }).none && !run('performance', { ...base, down: 0, complete: null }).none);
  check('…nobody worked → absent, with the period', run('performance', { none: true, name: base.name }).absent === 'Nobody accepted a booking in 14–20 Dec 2026.');
}

/* ── #driver-category (2026-12-25) ── */
{
  const base = { tab: 'categories', days: 60, hidden: false, recent: 126, todo: 126, people: 321, unset: 321, sets: 0, month: 'November 2026', tiered: 0, driving: 0, live: 0, owes: 0 };
  const k = run('driver-category', base);
  check('#driver-category: nobody set → how many need one, and why it matters',
    k.text === 'Nobody has a category yet: 126 drivers who drove in the last 60 days need one before any tier can be worked out.', k.text);
  check('…the two things to do, in their order', J(k.acts.map((a) => a.text)) === J(['Set a category for 126 drivers', 'Add tier thresholds: none is in force for November 2026']), J(k.acts));
  const later = run('driver-category', { ...base, todo: 1, recent: 7, unset: 2, sets: 2, driving: 1 });
  check('…some set → how many are left, and a cancelled driver who still drives', later.text === '1 of 7 drivers who drove in the last 60 days still needs a category.'
    && later.acts.some((a) => a.text === '1 cancelled driver still drives: stop their accounts'), J(later));
  const hid = run('driver-category', { ...base, hidden: true, driving: null, owes: null, unset: 100 });
  check('…a role without bookings is told so, and no count of drivers is made up', /not shown to your role/.test(hid.text) && !/126/.test(hid.text.replace('321', '')), hid.text);
  const all = run('driver-category', { ...base, todo: 0, sets: 2, driving: null });
  check('…nothing to act on names only the checks made', all.none === 'Nothing to act on: every driver has a category, none has a live account or car, none has a recorded debt.', J(all));
  const t = { tab: 'tiers', month: 'November 2026', A: 0, B: 0, C: 0, no: 321, people: 321, unset: 321, oneReason: 'no category on the month’s last day', sets: 0, todo: 126, days: 60, final: true, finalOn: '5 Dec 2026' };
  const none = run('driver-category', t);
  check('…tiers: nobody has one, and both reasons; "final" is not said of a month with no tier', none.text === 'Nobody has a tier for November 2026: no category is set and no threshold is in force.' && !/Final since/.test(none.basis), J(none));
  const some = run('driver-category', { ...t, A: 2, B: 1, C: 1, no: 4, sets: 2, unset: 2, todo: 0 });
  check('…tiers: how many in each, and how many in none', some.text === 'November 2026: 2 drivers in Tier A, 1 in Tier B and 1 in Tier C. 4 have no tier.' && /Final since 5 Dec 2026/.test(some.basis), J(some));
  check('…tiers a role may not see are absent with that reason', /does not see drivers/.test(run('driver-category', { tab: 'tiers', month: 'November 2026', withheld: true }).absent || ''));
}

/* ── #compare ── */
{
  const p = { cut_minutes: 480, cut_label: '08:00', totals: { a: { bookings: 69 }, b: { bookings: 82 } },
    stopped: [1, 2, 3], collectors: [{ last_ok: '2026-11-10T00:00:00Z' }, { last_ok: '2026-11-12T07:00:00Z' }] };
  const short = [{ source: 'bolt', last_ok: '2026-11-10T00:00:00Z' }];
  const r = run('compare', { p, a: '2026-11-12', b: '2026-11-11', short });
  check('#compare: cut at the same minute, the two counts, the change',
    /^To 08:00 Dubai, .+ has 69 bookings against 82 on .+: 13 fewer, −15\.9%\.$/.test(r.text), r.text);
  check('…acts: who has not driven yet, the stale source — both to their panels',
    r.acts.length === 2 && r.acts[0].to === 'cmp-roster' && /3 people drove/.test(r.acts[0].text) && r.acts[1].to === 'cmp-fresh', J(r.acts));
  /* "4 sources last succeeded over a day ago" stood under a header saying "8
     of 17 data sources need attention", and three of the four bring nothing to
     either day. REVERSION: count p.collectors again and both checks fail. */
  check('…the late source is named with its date, never counted against the header\'s count',
    /^Bolt has had no complete run since 10 Nov( 2026)?: bookings may be missing here$/.test(r.acts[1].text), r.acts[1].text);
  const calm = run('compare', { p: { ...p, stopped: [] }, a: '2026-11-12', b: '2026-11-11', short: [] });
  check('…a late source these days do not use is nothing to act on', calm.acts.length === 0
    && /every source these figures come from finished a run in the last day/.test(calm.none || ''), J(calm));
  const two = run('compare', { p, a: '2026-11-12', b: '2026-11-11', short: [{ source: 'bolt' }, { source: 'yango' }] });
  check('…two late sources: both named, in the plural', /^Bolt and Yango have had no complete run in a day:/.test(two.acts[1].text), two.acts[1].text);
  const zero = run('compare', { p: { cut_minutes: 1440, totals: { a: { bookings: 5 }, b: { bookings: 0 } } }, a: '2026-11-12', b: '2026-11-11' });
  check('…against a day of none: no percentage invented', /a change against none is not a percentage/.test(zero.text), zero.text);
  check('#compare: not loaded → absent', run('compare', {}).absent === 'The comparison did not load.');
}

/* ── #supply ── */
{
  /* Rewritten with the page (side stage, 2026-12-25): the line leads on the
     share ON A TRIP and says whose online time it is; an act says what to do
     and what it is worth. REVERSION (run that day, answers.js of baff321 back):
     the first three checks fail, the basis check, and the one that every act
     finds its panel on the page. */
  const bal = { covered: true, totals: { online_h: 20000, on_job_h: 5000, idle_h: 15000, idle_pct: 75, jobs_per_online_h: 0.81 },
    cells: [{ dow: 2, h: 3, online_h: 10, jobs_per_online_h: 0.14, occurrences: 2 }, { dow: 4, h: 15, online_h: 50, jobs_per_online_h: 1.2, occurrences: 4 },
      { dow: 3, h: 4, online_h: 2, jobs_per_online_h: 0.01, occurrences: 4 }] };
  const W = (area, waits, median_wait_min, waiting_h) => ({ area, waits, median_wait_min, waiting_h });
  const r = run('supply', { bal, areas: { areas: [W('(unrecorded)', 900, 90, 900), W('Marina', 400, 21, 300), W('Deira', 200, 42, 200)] } });
  check('#supply: the share of online time on a trip, on Uber, and the idle hours',
    r.text === 'This month, drivers online on Uber were on a trip for 25.0% of their online hours. 15,000 of 20,000 hours were idle.', r.text);
  check('…the weakest hour is an act: where from, where to, and its size (an hour with two drivers in it is not one)',
    /^Move drivers from Tuesday 03:00 \(0\.14 bookings per online hour\) to Thursday 15:00 \(1\.20\)\. At the average of 0\.81, that one hour is worth about 13 more bookings/.test(r.acts[0]?.text || ''), J(r.acts));
  check('…the longest median wait among the areas with the most waiting is the second, and the unnamed area is no place to check',
    /^Check the waits in Deira: half are longer than 42 minutes \(200 waits\)/.test(r.acts[1]?.text || '') && r.acts[2]?.href?.startsWith('#optimise'), J(r.acts));
  for (const [why, want] of [['no-feed', /no availability feed/], ['not-yet', /in the future/], ['no-span', /no shift closes/], [undefined, /last 31 days/]]) {
    check(`#supply: not covered (${why || 'outside the window'}) → absent with that reason`, want.test(run('supply', { bal: { covered: false, uncovered: { reason: why } } }).absent || ''));
  }
  check('#supply: no idle split → absent, not "0%"', /no idle split/.test(run('supply', { bal: { covered: true, totals: { online_h: 5, idle_h: null } } }).absent || ''));
  /* CAL-T3 review (2026-12-17): the job half is the feed's own channels, so
     the basis names them and no longer says "every channel" of them.
     REVERSION: the job_platforms branch removed -> "…the jobs they completed,
     in the window (every channel, both fleets)." and both checks fail. */
  const jb = run('supply', { bal: { ...bal, job_platforms: ['uber'] } }).basis || '';
  check('#supply: the basis names the channel the job half is counted over, not "every channel"',
    /bookings on Uber — the platform that reports online time/.test(jb) && !/every channel/.test(jb), jb);
  const jbf = run('supply', { bal: { ...bal, job_platforms: ['uber'] } }, { ...ctx, fleet: 'egari' }).basis || '';
  check('…and keeps the fleet chip\'s scope', /\(Egari only\)/.test(jbf), jbf);
}

/* ── #live ──
   Rewritten 2026-12-25 with the page (S7B): the sentence is live_model.js's own
   count, so the line and the tiles cannot differ (they read 26 and 27 cars
   moving), and an Uber status is never a tracker that is silent.
   REVERSION (run that day): lede() counting every speed above 3 km/h, not only
   the fresh ones -> "3 are moving" and the first check fails; feedsDown left
   out of the silent count -> the 21 cars of a feed that is down are 21 phone
   calls, and the "not the cars" check fails. */
{
  const { carsOf, countsOf, feedsDown } = await import('../api/public/live_model.js');
  const car = (i, source, age, speed, seat = null, more = {}) => ({ plate: `T${i}`, position: { source, lat: 25.1, lng: 55.2, at: null, age_min: age },
    tracker: { source, status: 'Active', at: null, age_min: age, checked_min: 2, lock: true, speed, seat_occupied: seat }, platform_status: null, ...more });
  const say = (rows, c = ctx) => { const cars = carsOf(rows); return run('live', { k: countsOf(cars), down: feedsDown(cars) }, c); };
  const uberOnly = { plate: 'T9', position: null, tracker: null, platform_status: { source: 'uber', status: 'ONTRIP', at: null, age_min: 1 } };
  const rows = [car(1, 'fms', 2, 40, true), car(2, 'fms', 3, 0, false), car(3, 'fms', 45, 60), car(4, 'fms', 9000, 40), uberOnly];
  const r = say(rows);
  check('#live: who reported, who is moving now, and passengers of the cars with a seat reading',
    r.text === '2 of 5 cars reported in the last 30 minutes: 1 is moving, and 1 of the 2 with a seat sensor has a passenger.', r.text);
  check('…acts: the silent, the stale, the cars only Uber reports', r.acts.length === 3 && /^1 car whose tracker has been silent for over a day/.test(r.acts[0].text)
    && /^1 car whose tracker is late \(30 minutes or more\)/.test(r.acts[1].text) && /^1 car with Uber’s status only and no tracker/.test(r.acts[2].text), J(r.acts));
  const d = say([car(1, 'fms', 2, 40), car(2, 'cabman', 20000, 0), car(3, 'cabman', 20500, 0)]);
  check('…a feed silent in every car is one thing to do, and it is not the cars', d.acts.length === 1 && /^CABMAN sent nothing from any of its 2 cars for 14 days: ask the provider, not the cars$/.test(d.acts[0].text), J(d.acts));
  check('#live: nobody reporting is said, with no "0 are moving"', say([car(1, 'fms', 9000, 40)]).text === '0 of 1 cars reported in the last 30 minutes.', say([car(1, 'fms', 9000, 40)]).text);
  check('#live: failed → absent with the page’s sentence', run('live', { err: new Error('HTTP 503') }).absent === 'The live feed could not be read: HTTP 503.');
  check('#live: no car reports → absent', /No feed reports any car/.test(say([]).absent || ''));
}

/* ── #safety ── the page had no line until 2026-12-25: it opened on three
   statements that had nothing to do with each other (audit, safety #1). */
{
  const { safetyOf } = await import('../api/public/safety_model.js');
  const drv = (name, n, km, dev = 0) => ({ driver_name: name, driver_ext_id: name, alerts: n + dev, driving_alerts: n, device_alerts: dev, alert_km: km, booked_km: km * 2, per_100km: km ? (n * 100) / km : null });
  const data = { byType: [{ alert_type: 'Sharp Turn', n: 700, device: false }, { alert_type: 'Harsh Brake', n: 300, device: false }, { alert_type: 'Main Power Lost', n: 50, device: true }],
    byVeh: { rows: [], totals: { vehicles: 7 } }, byDrv: { rows: [drv('Test Driver One', 600, 400), drv('Test Driver Two', 300, 600, 50), drv('Test Driver Three', 90, 60), { driver_name: '(unattributed)', driving_alerts: 10 }], totals: { drivers: 3, unattributed: 10 } },
    fleet: { alerts_per_100km: 61.2, alert_km: 1634, tracked_vehicles: 9 }, limits: { rate_floor_km: 200, coach_above: 100 } };
  const S = safetyOf(data); const r = run('safety', { S });
  check('#safety: the fleet’s rate, how many rated drivers are above the line, and the type that is most of it',
    r.text === 'The fleet raised 61.2 driving alerts per 100 km this month. 1 rated driver runs above 100, and sharp turns make up 70% of all alerts.', r.text);
  check('…a driver under the floor is not rated, so he is neither coached nor counted (90 alerts over 60 km)', S.rated.length === 2 && S.unrated === 1 && S.coach[0].driver_name === 'Test Driver One', J([S.rated.length, S.unrated]));
  check('…acts: coach, ask FMS about the one type, and the alerts nobody is on record for', r.acts.length === 3 && /^Coach the 1 driver above 100/.test(r.acts[0].text)
    && /^Ask FMS where it sets the line for sharp turns: 70%/.test(r.acts[1].text) && /^10 alerts have no driver on record/.test(r.acts[2].text), J(r.acts));
  check('…the tracker’s own faults are in no share (700 of 1,000, not of 1,050)', Math.round(S.topShare) === 70 && S.faultN === 50);
  const none = run('safety', { S: safetyOf({ ...data, fleet: { alerts_per_100km: null, alerts_per_100km_absent: 'the alert feed covered none of the days in this window' } }) });
  check('#safety: no rate → the count, and the server’s own reason', /^The fleet raised 1,000 driving alerts this month, and no rate can be given: the alert feed covered none/.test(none.text || ''), J(none));
  check('#safety: failed → absent; no alert → absent, not "0 per 100 km"', run('safety', { err: new Error('HTTP 503') }).absent === 'The driving alerts could not be read: HTTP 503.'
    && /No driving alert is on record/.test(run('safety', { S: safetyOf({}) }).absent || ''));
}

/* ── #sources ──
   Rewritten 2026-12-25 with the page: "19 failed / 21 more", and "the stalest
   feed, Bolt, 2,606 h" about a feed that had stored data that morning. The
   rule now reads one state per source (source_health.js). REVERSION (run that
   day): the `part` clause dropped -> the first check fails. */
{
  const st = (label, state, more = {}) => ({ label, state, issues: [], lastData: null, ...more });
  const rows = [st('CABMAN', 'down', { lastData: '2026-12-11T05:55:00Z', issues: [{ text: 'No position since 11 Dec 2026' }] }), st('Bolt', 'part'), st('Uber', 'ok')];
  const r = run('sources', { states: rows, miss: { days: 25 }, debt: { coreDays: 12 } });
  check('#sources: what is down and since when, how many are partly collected, the trip days missing',
    /^1 source is down: CABMAN \(nothing new since 11 Dec( 2026)?,? 09:55\), and 1 is partly collected\. 25 trip days are missing from the whole record\.$/.test(r.text), r.text);
  check('…acts: the source that is down, the trips or money still to fetch, the missing days',
    r.acts.length === 3 && r.acts[0].to === 'src-runs' && /^CABMAN: no position since/.test(r.acts[0].text) && /#settings/.test(r.acts[1].href) && /#coverage/.test(r.acts[2].href), J(r.acts));
  check('#sources: no run on record → absent; the status not read → absent, differently', run('sources', { states: [] }).absent === 'No source has been read yet: no run is on record.'
    && run('sources', {}).absent === 'The collectors’ status did not load.');
  const clean = run('sources', { states: [st('Uber', 'ok')], miss: { days: 0 }, debt: { coreDays: 0 } });
  const half = run('sources', { states: [st('Uber', 'ok')], miss: null, debt: { coreDays: 0 } });
  check('…the calendar not read: no word about missing days', !/trip day/.test(half.none), J(half));
  check('…all well: says so, and nothing to act on', clean.text === 'No source is down. No trip day is missing.' && clean.acts.length === 0 && /every source is being read/.test(clean.none), J(clean));
}

/* ── #settings ──
   REVERSION (run 2026-12-25): `!d.optional` dropped from `missing` -> the
   check on the optional key fails: that was "8 keys not set" on a page where
   none was needed. */
{
  const d = (label, more = {}) => ({ group: 'Uber (Ecosine)', label, configured: true, ...more });
  const r = run('settings', { defs: [d('Session', { expiry: { expired: true } }), d('Token', { expiry: { days_left: 3 } }), d('Key', { configured: false }), d('Second key', { configured: false, optional: true })] });
  check('#settings: expired, about to, and missing — an optional one is not missing',
    r.text === '1 credential has expired and 1 more expires within a week. 1 required credential is missing.', r.text);
  check('…acts: renew, renew before it lapses, find', r.acts.length === 3 && /^Renew Uber: Session/.test(r.acts[0].text) && r.acts[0].to === 'set-act' && r.acts[2].to === 'credentials', J(r.acts));
  const ok = run('settings', { defs: [d('Token', { expiry: { days_left: 40 } }), d('Second key', { configured: false, optional: true })] });
  check('…all well', ok.text === 'No credential has expired. None that is needed is missing.' && !ok.acts.length, J(ok));
  const two = run('settings', { defs: [d('Old key', { expiry: { expired: true }, optional: 'each fleet has its own' }), d('Token', { expiry: { days_left: 0.2 }, renews: 'by a job' })] });
  check('…a spare key that lapsed and a token a job renews are nobody’s work', two.text === 'No credential in use has expired. None that is needed is missing.' && !two.acts.length && /or renews itself/.test(two.none), J(two));
  check('#settings: the list not read → absent', /did not load/.test(run('settings', {}).absent || ''));
}

/* ── #coverage ──
   REVERSION (run 2026-12-25): the `gap` clause dropped -> the first check
   fails. */
{
  const miss = { days: 25, by: [{ source: 'yango', days: 23 }, { source: 'fms', days: 2 }] };
  const ver = { measured_months: 32, trips_uber_has_that_we_never_stored: 0 };
  const money = [{ platform: 'uber', bookings_before: 236078, earnings_from: '2026-02-06' }];
  const r = run('coverage', { miss, ver, money, rows: [{ what: 'CABMAN positions', cal: { days_since_last: 13 } }], sources: [] });
  check('#coverage: the days missing and whose, Uber’s own list, the bookings no statement covers',
    r.text === '25 trip days are missing from the whole record (Yango 23, FMS telematics 2), and no Uber trip is missing in 32 monthly reports checked. 236,078 Uber bookings before 6 Feb 2026 have no statement behind them.', r.text);
  check('…acts: the data set that stopped, and the money figure not to rest on', r.acts.length === 2 && r.acts[0].to === 'cov-datasets' && /CABMAN positions: nothing for 13 days/.test(r.acts[0].text) && r.acts[1].to === 'cov-money', J(r.acts));
  const lost = run('coverage', { miss: { days: 0, by: [] }, ver: { ...ver, trips_uber_has_that_we_never_stored: 4 } });
  check('…a trip Uber lists and we do not hold comes first', /^No trip day is missing from the record, and 4 trips Uber lists are not in our data\.$/.test(lost.text) && /^4 trips Uber still serves/.test(lost.acts[0].text), J(lost));
  const unread = run('coverage', { miss: { days: 3, by: [{ source: 'yango', days: 3 }] }, ver: null, rows: [] });
  check('…nothing to act on: Uber’s check and the data sets, not read, are not said to be whole', !/Uber lists|every daily data set/.test(unread.none) && /no missing day is a request that failed/.test(unread.none), J(unread));
  check('#coverage: the calendar not read → absent', /did not load/.test(run('coverage', {}).absent || ''));
}

/* ── #providers ──
   REVERSION (run 2026-12-25): a refused endpoint counted among those that
   responded with data -> the first check fails. */
{
  const s = (provider, outcome, more = {}) => ({ provider, outcome, ...more });
  const asked = [s('uber', 'data'), s('hotel', 'empty'), s('bolt', 'refused', { fleet: 'ecosine', said: 'Our login does not cover this company' }), s('bolt', 'refused', { said: 'Not found' }), s('cabman', 'unreachable')];
  const money = [{ provider: 'bolt', field: 'Cancellation fee', state: 'no' }, { provider: 'bolt', field: 'Tip', state: 'page' }];
  const r = run('providers', { asked, money, unset: [{ provider: 'tesla' }], last: '2026-12-25T01:10:00Z' });
  check('#providers: what responded with data, and the money on no page',
    /^1 of 5 endpoints responded with data on the last check \(25 Dec( 2026)?,? 05:10\), and 1 answered with nothing\. Of the money they send, only Bolt’s cancellation fee is on no page\.$/.test(r.text), r.text);
  check('…acts: the one that cannot be reached, the login to widen, the other refusal', r.acts.length === 3 && /^CABMAN cannot be reached/.test(r.acts[0].text)
    && /^Ask Bolt to add Ecosine to our login/.test(r.acts[1].text) && r.acts[2].to === 'prov-refused', J(r.acts));
  /* What the page says when there is nothing to act on claims only what was
     read (the review of 2026-12-25). REVERSION (run that day): each old
     sentence put back -> its check fails. */
  const quiet = run('providers', { asked: [s('uber', 'data'), s('tesla', 'not_asked')], money: [], unset: [], last: '2026-12-25T01:10:00Z' });
  check('…nothing to act on: an endpoint nobody asked did not respond', /no endpoint asked refused/.test(quiet.none) && !/every/.test(quiet.none), quiet.none);
  check('#providers: never checked → absent with why', /No provider has been checked yet/.test(run('providers', { asked: [] }).absent || ''));
}

/* ── #identity and #same-person ──
   REVERSION (run 2026-12-25): #identity's action on HR's disagreement dropped
   -> the check on its acts fails. How the pairs are counted is the server's:
   test/merge_words.test.mjs. */
{
  const rec = { merged: 543, in_totals: 463, driver_pages_only: 80, automatic_unseen: 93 };
  const r = run('identity', { rec, hr: 1, links: 543 });
  check('#identity: how many are merged, how many count as one in the totals',
    r.text === '543 pairs of records are merged into single drivers; 463 count as one driver in every money and trip total, and 80 only on the driver pages.', r.text);
  check('…acts: the admin’s list, HR’s disagreement on its own page, the automatic ones', r.acts.length === 3 && r.acts[0].to === 'id-links'
    && /#same-person/.test(r.acts[1].href) && /disagrees with 1 merge: settle it$/.test(r.acts[1].text) && /^93 automatic merges/.test(r.acts[2].text), J(r.acts));
  const all = run('identity', { rec: { merged: 2, in_totals: 2, driver_pages_only: 0, automatic_unseen: 0 }, links: 2 });
  check('…all in the totals: said, and nothing to act on', /every one counts as one driver/.test(all.text) && !all.acts.length, J(all));
  const nohr = run('identity', { rec: { merged: 2, in_totals: 2, driver_pages_only: 0, automatic_unseen: 0 }, hr: null, links: 2 });
  check('…with no list from HR, not said to agree', /HR’s list was not there/.test(nohr.none) && /disagrees with none/.test(run('identity', { rec, hr: 0, links: 543 }).none), nohr.none);
  check('#identity: not read → absent', /did not load/.test(run('identity', {}).absent || ''));
  const p = run('same-person', { pending: 0, hr: 1, charging: { accounts: 43 } });
  check('#same-person: an empty queue still says what is open',
    p.text === 'No pair of records is waiting for an answer, but HR’s list disagrees with 1 existing merge: review that one first. 43 charging accounts still need an owner.', p.text);
  check('…acts: HR’s merge, then the accounts', p.acts.length === 2 && p.acts[0].to === 'sp-hr-contra' && p.acts[1].to === 'sp-charging-review', J(p.acts));
  const q3 = run('same-person', { pending: 3, hr: 0, charging: null });
  check('…pairs waiting; a charging queue not read is not counted as none', q3.text === '3 pairs of records wait for an answer.' && q3.acts.length === 1, J(q3));
  const idle = (charging) => run('same-person', { pending: 0, hr: 0, charging }).none;
  check('…and nothing is said of a charging queue not read', !/charging/.test(idle(null)) && /no charging account has a suggested driver/.test(idle({ accounts: 0 })), idle(null));
  check('#same-person: not read → absent', /did not load/.test(run('same-person', {}).absent || ''));
}

/* ── #analyst ── */
{
  /* 83 nightly checks are not 83 findings: the line counts each finding once,
     at its latest check (the route's `distinct`; the audit, Analyst 0). */
  const f = (metric, direction, more = {}) => ({ dimension: 'platform', segment: 'bolt', metric, direction, verdict: 'confirmed', ...more });
  const claims = [f('cancel_pct', 'higher'), f('completion_pct', 'higher'), f('avg_km', 'higher'), f('cancel_pct', 'higher', { segment: 'x', not_comparable: 'tracker_in_rest' })];
  const r = run('analyst', { confirmed: 83, refuted: 45, immaterial: 80, unsupported: 3, runs: 18, nights: 17, model: 'glm',
    distinct: { confirmed: 3, refuted: 1, immaterial: 4, unsupported: 0, not_comparable: 1 },
    problems: claims.filter((x) => !x.not_comparable && sideOf(x) === 'problem').length, found: foundLine({ distinct: { confirmed: 3 } }) });
  check('#analyst: distinct findings, not nightly checks', r.text === '3 findings are confirmed by the data. 1 was rejected and 4 are true but too small to matter.', r.text);
  check('…the act is the problems alone: a strength and a longer trip are not', r.acts.length === 1 && r.acts[0].text === '1 confirmed problem to review', J(r.acts));
  const failed = run('analyst', { confirmed: 0, refuted: 0, immaterial: 0, unsupported: 0, runs: 0,
    last_pass: { outcome: 'failed', finished_at: '2026-11-12T03:10:00Z', error: 'Token Plan usage limit reached' } });
  check('#analyst: the last pass failed → absent with the model’s own error, not "has not run yet"',
    /could not reach the model .*Token Plan usage limit reached\. Nothing has been checked since\./.test(failed.absent || '') && !/has not run/.test(failed.absent), failed.absent);
  check('#analyst: no model configured → that reason', /No model is set up/.test(run('analyst', { configured: false }).absent || ''));
  check('#analyst: never run → that reason', /No nightly check has run yet/.test(run('analyst', {}).absent || ''));
}

/* ── #cancellations (2026-12-25): the rate is the drivers' own, and a call
   that failed is not "nobody cancelled" ── */
{
  const d = { totals: { cancelled: 2552, by_rider: 2103, dropped: 211, declined: 212, unattributed: 26 },
    all: { bookings: 22906, with_outcome: 22906, accepted: 22694, cancel_pct: 11.1, rate_pct: 0.9 }, rows: [{ dropped: 9 }, { dropped: 5 }, { dropped: 4 }] };
  const r = run('cancellations', { d });
  check('#cancellations: how many of all bookings, how much of it the riders, and the drivers\' own rate',
    r.text === '2,552 of 22,906 bookings (11.1%) were cancelled this month. Riders cancelled 82% of them. Drivers cancelled 211 after accepting, 0.9% of the bookings they accepted.', r.text);
  check('…acts: only the drivers with five or more of their own', r.acts.length === 1 && /^2 drivers each cancelled 5 or more/.test(r.acts[0].text), J(r.acts));
  check('#cancellations: a failed call is absent with its reason, never "nobody cancelled"', /could not be read: timeout/.test(run('cancellations', { err: new Error('timeout') }).absent || ''));
  check('#cancellations: no booking on record is absent, not a clean fleet', /No booking is on record/.test(run('cancellations', { d: { totals: { cancelled: 0 }, all: { bookings: 0 } } }).absent || ''));
}

/* ── beyond the main pages: #roster, #retention, #revenue, #compliance ── */
{
  const roster = { totals: { people: 280, working: 115, idle_this_window: 60, never_started: 76, blocked: 24 },
    people: [{ category: 'blocked', holding_vehicle_while_blocked: true }, { category: 'idle_this_window' }] };
  const r = run('roster', roster);
  check('#roster: on the books, drove, idle, never started, blocked and how many of those hold a car',
    r.text === '280 drivers on the books. 115 drove this month, 60 are idle, 76 never started and 24 are blocked on every platform (1 still holds a car).', r.text);
  check('#roster: the people waiting to start and the ones nobody can place are counted, so the parts add up',
    run('roster', { totals: { people: 10, working: 4, idle_this_window: 1, never_started: 2, in_pipeline: 1, blocked: 0, unclassified: 1, activity_unknown: 1 }, people: [] }).text
      === '10 drivers on the books. 4 drove this month, 1 is idle, 2 never started, 1 is onboarding or refused and the status of 2 is not known.');
  check('…acts open the cohort lists the tiles open, the car held while stopped first',
    J(r.acts.map((a) => a.href)) === J(['#cohort/roster-blocked-holding', '#cohort/roster-blocked', '#cohort/roster-idle']), J(r.acts));
  check('#roster: not loaded → absent', run('roster', {}).absent === 'The list of drivers did not load.');
  check('#roster: nobody → absent, not "0 people"', /Nobody is on any platform/.test(run('roster', { totals: { people: 0 } }).absent || ''));

  const ret = { ok: true, last_complete_month: '2026-10', flow: [{ active: 120, joined: 9, returning: 2, left: 14, net: -3 }],
    stopped_last_month: [1, 2, 3], started_last_month: [1] };
  const t = run('retention', ret);
  check('#retention: active, then new, returning and left in the page\'s own three words',
    t.text === 'In October 2026 the fleet had 120 active drivers, 3 fewer than the month before: 11 came in (9 new, 2 returning) and 14 left.', t.text);
  check('#retention: a record that may be a driver already counted sends the reader to Same person',
    run('retention', { ...ret, started_last_month: [{ possible_duplicate_of: { name: 'Test Driver Two' } }] }).acts.some((a) => a.href === '#same-person' && /^1 record may be/.test(a.text)));
  check('…acts: who stopped, who started → their cohorts', J(t.acts.map((a) => a.href)) === J(['#cohort/retention-stopped', '#cohort/retention-started']));
  check('#retention: not enough history → the server’s reason', run('retention', { ok: false, reason: 'Two months of history are needed.' }).absent === 'Two months of history are needed.');

  /* #revenue reads Net Revenue from the Income Statement (2026-12-25); the
     page hands the rule its three answers and the totals it prints. PROVED BY
     REVERTING: the rule put back on totals.accounted fails the first check. */
  const plat = (platform, more = {}) => ({ platform, gross_revenue: 100, net_revenue: 80, ...more });
  const rev = { totals: { accounted: 774811.08, bookings: 17965 }, sums: { net: 806606.94, settled: 469000, owed: 152665.5 },
    income: { net_revenue: 806606.94, by_platform: [plat('uber'), plat('yango'), plat('bolt')] },
    where: { flags: [], platform_places: [{ platform: 'hotel', owed: 0 }] }, silent_platforms: [],
    platforms: [{ platform: 'uber', bookings: 16000, fares: 1 }, { platform: 'yango', bookings: 965, fares: 1 }, { platform: 'bolt', bookings: 1000, fares: 5 }] };
  const v = run('revenue', rev);
  check('#revenue: Net Revenue, how many platforms, how much is settled and still owed',
    v.text === 'Net Revenue is AED 806,606.94 from 3 platforms this month: AED 469,000.00 is settled and AED 152,665.50 is still owed.', v.text);
  check('…with nothing missing the box says what was checked', !v.acts.length && /its commission is measured, and no payment is late/.test(v.none || ''), J(v));
  const gaps = run('revenue', { ...rev, silent_platforms: [{ platform: 'bolt' }],
    platforms: [{ platform: 'uber', bookings: 16000, fares: 1 }, { platform: 'yango', bookings: 965 }],
    income: { ...rev.income, by_platform: [plat('uber'), plat('yango', { net_revenue: null })] },
    where: { flags: [{ key: 'overdue', text: 'Uber has not paid ecosine AED 5.00, due 21 Dec 2026' }, { key: 'unexplained', text: 'no' }], platform_places: [{ platform: 'hotel', owed: 33750 }] } });
  check('…acts are the real gaps: a platform with no money, a commission not measured, a late payment, a silent platform, the hotels',
    /^Yango: 965 bookings with no fare and no statement/.test(gaps.acts[0]?.text || '') && /^Yango: the commission is not measured/.test(gaps.acts[1]?.text || '')
      && gaps.acts.some((a) => /^Uber has not paid/.test(a.text) && a.href === '#where') && !gaps.acts.some((a) => a.text === 'no'), J(gaps.acts));
  const hotel = run('revenue', { ...rev, where: { flags: [], platform_places: [{ platform: 'hotel', owed: 33750 }] } });
  check('…hotels owing is one, and opens where a payment is recorded', hotel.acts[0]?.text === 'Hotels owe AED 33,750.00 for these dates. Record a payment when one arrives' && hotel.acts[0].href === '#where', J(hotel.acts));
  check('#revenue: settled and owed not shown to the reader → the sentence stops at Net Revenue',
    run('revenue', { ...rev, where: null, sums: { net: 806606.94 } }).text === 'Net Revenue is AED 806,606.94 from 3 platforms this month.');
  check('#revenue: not measured → absent with the Income Statement\'s reason, never AED 0.00',
    run('revenue', { ...rev, sums: { net: null, net_why: 'no Bolt order was received' } }).absent === 'Net Revenue this month is not measured: no Bolt order was received.');
  check('#revenue: the Income Statement not read → absent with why', /^Net Revenue is not shown: the Income Statement could not be read/.test(run('revenue', { ...rev, income: null, sums: { net: null, net_why: 'the Income Statement could not be read: HTTP 502' } }).absent || ''));

  const hr = { latest: { export_date: '2026-09-23' }, age: 93, stale_after: 30, counts: { people: 143, expired: 60, due: 34, docs_expired: 62, docs_expired_since: 46 },
    totals: { matched: { none: 9 }, expiring: { rta_permit: { expired: 52 }, licence: { expired: 6 }, visa: { expired: 4 }, passport: { expired: 0 } } } };
  const h = run('hr-roster', hr);
  check('#hr-roster: how many, which documents, and that a renewal since the export would not show',
    h.text === 'By the dates on HR’s export of 23 Sep 2026, 60 of 143 drivers hold an expired document: 52 RTA driver permits, 6 licences and 4 visas. 46 of the 62 documents expired after that export, so a renewal would not show here.', h.text);
  check('…acts: a new export first when this one is old, then who, then the unlinked', J(h.acts.map((a) => a.href)) === J(['#hr-roster', '#hr-roster/expired', '#hr-roster/unlinked']), J(h.acts));
  check('…a recent export asks for no upload; no export is absent, not zero', !/upload/.test(J(run('hr-roster', { ...hr, age: 5 }).acts)) && /No HR export has been uploaded/.test(run('hr-roster', { latest: null }).absent || ''));
  /* #messages: the server's counts over the chosen days, never a reading of
     the rows that fitted the page. */
  const sms = { range: { from: '2026-12-19', to: '2026-12-25' }, counts: { sent: 210, delivered: 198, held: 31, queued: 0, failed: 2, interrupted: 0 },
    held_by: [{ kind: 'cash_deposit', hold_reason: 'number_shared', n: 9, why: 'This mobile is also on another record.' },
      { kind: 'trip_register', hold_reason: 'no_phone', n: 22, why: 'No mobile is on file. Ask HR.' }], stopped: [{ day: '2026-12-20', waiting: false }, { day: '2026-12-25', waiting: true }] };
  const sm = run('messages', sms);
  check('messages: the days, sent, delivered, failed, held, and the commonest reason’s first sentence',
    sm.text === 'From 19 Dec 2026 to 25 Dec 2026, 210 texts went to drivers; 198 are confirmed delivered. 2 failed and 31 were held back. The most common reason (22): no mobile is on file.', J(sm.text));
  check('…a run still waiting is not a day with no reminder; rejected and shared numbers are acted on',
    sm.acts.length === 3 && /^2 texts rejected/.test(sm.acts[0].text) && /^9 texts held back because the number is on two/.test(sm.acts[1].text) && /^1 day with no cash reminder sent/.test(sm.acts[2].text), J(sm.acts));
  check('…nothing decided is a sentence, and a log that did not load is absent, not zero',
    /no text to a driver was sent or held back/.test(run('messages', { ...sms, counts: { sent: 0, delivered: 0, held: 0, queued: 0, failed: 0 }, held_by: [], stopped: [] }).text)
      && /did not load/.test(run('messages', null).absent || ''));

  /* REWRITTEN 2026-12-25 with the page (Papers due, papersdue.js). The line
     added cars' papers and drivers' licences by document; it now says who and
     what cannot legally work, and who of them worked this week.
     REVERSION (run): with `drove` read from dExpired the first check fails. */
  const c = run('compliance', { carsStopped: 3, carsWorked: 2, carsSoon: 1, drove: 5, dExpired: 57, dSoon: 4, byPerson: true, dNoDate: 0, pConflict: 2 });
  check('#compliance: which cars cannot work and which of them did, and who drove this week on an expired licence',
    c.text === '3 cars cannot legally work today, and 2 of them worked this week; 5 drivers drove this week with an expired licence. 1 car and 4 drivers have a paper that runs out soon.', c.text);
  check('…acts to the lists: stop the drivers first, then the cars, then the records that disagree', /^Stop 5 drivers who drove this week/.test(c.acts[0].text) && c.acts[1].to === 'Cars past their date' && /2 drivers have records that disagree/.test(c.acts[2].text), J(c.acts));
  check('…nobody who is expired drove: said as such, never as a lapsed licence at the wheel',
    /57 drivers have an expired licence and none drove this week/.test(run('compliance', { carsStopped: 0, drove: 0, dExpired: 57, byPerson: true }).text || ''));
  check('…when the records could not be joined to drivers, the words say licence RECORDS, not drivers',
    /5 licence records drove this week|5 licence records have an expired licence/.test(run('compliance', { carsStopped: 0, drove: 0, dExpired: 5, byPerson: false }).text || ''));
  check('#compliance: not loaded → absent', run('compliance', {}).absent === 'The papers did not load.');
}

console.log('\n1b · the independent review (2026-11-12): nothing withheld, failed or unsent is said as a zero or as checked');
{
  /* #drivers for a reader without bookings (Cash desk, HR officer; a Fleet
     technician holds them as totals only): the server nulls active_in_window
     and ever_driven, the page's filters count 0 drove / everyone "never",
     and the first version printed exactly that. */
  const noBK = run('drivers', { total: 330, active: 0, idle: 0, never: 330, expired: 0, notFilled: 0, pendingPairs: null },
    { ...ctx, withheld: [['BK', ''], ['DOC', '']] });
  check('#drivers, bookings withheld: who drove is said to be withheld — never "0 drove … 330 never have"',
    noBK.text === '330 drivers on the books; who drove this month is not shown to your role.' && !/\b0 drove|never have/.test(noBK.text), noBK.text);
  check('…licence dates withheld: no licence is judged, and the basis says why', !noBK.acts.length
    && /Licence dates are not shown to your role, so no licence is judged here\.$/.test(noBK.basis), J(noBK));
  check('…and with nothing checkable there is no "Nothing to act on" at all', noBK.none == null, J(noBK.none));
  /* The date can be HR's since 2026-12-30, so HR's list withheld alone is enough. */
  const noHR = run('drivers', { total: 5, active: 5, idle: 0, never: 0, expired: 0, notFilled: 0, pendingPairs: 0 }, { ...ctx, withheld: new Map([['HR', '']]) });
  check('…HR’s list withheld alone: no licence is judged, and none is called in order',
    /Licence dates are not shown to your role/.test(noHR.basis) && !/licence/.test(noHR.none || ''), J(noHR));
  const masked = run('drivers', { total: 5, active: 5, idle: 0, never: 0, expired: 0, notFilled: 0, pendingPairs: 0 },
    { ...ctx, withheld: new Map([['DOC', 'M']]) });
  check('#drivers, licence dates MASKED (DOC:M, days left arrive as "•••"): "no licence has expired" is not claimed',
    masked.none === 'Nothing to act on: no pair of records awaits review.' && !/licence/.test(masked.text), J(masked));
  const unknownPairs = run('drivers', { total: 3, active: 3, idle: 0, never: 0, expired: 0, notFilled: 0, pendingPairs: null });
  check('#drivers: the pair backlog not (yet) counted — refused below MRG, failed, or in flight — is not "no pair awaits review"',
    unknownPairs.none === 'Nothing to act on: no licence on file has expired and every driver has a licence date.', unknownPairs.none);
  const zeroPairs = run('drivers', { total: 3, active: 3, idle: 0, never: 0, expired: 0, notFilled: 0, pendingPairs: 0 });
  check('…a COUNTED zero is', /and no pair of records awaits review\.$/.test(zeroPairs.none || ''), zeroPairs.none);
  check('…one pair "awaits", not "await"', /^1 pair of records awaits review/.test(run('drivers', { total: 3, active: 3, pendingPairs: 1 }).acts[0]?.text || ''));

  /* #unauthorized for an HR officer or Safety reader: COND opens the page,
     REV is not held, so value.forgone_aed AND value.basis arrive null. */
  const hidden = run('unauthorized', { sum: { totals: { segments: 10, unauthorized: 3, unauth_km: 20 },
    value: { forgone_aed: null, aed_per_km: null, basis: null }, _withheld: { REV: '' } } });
  check('#unauthorized, revenue withheld: "not shown to your role" — not the server’s no-rate reason borrowed as a fallback',
    /; the estimated lost revenue is not shown to your role\.$/.test(hidden.text) && !/no rate/.test(hidden.text), hidden.text);
  check('#unauthorized: a summary with no `segments` count is not "no journey was examined"',
    /does not say how many journeys were examined/.test(run('unauthorized', { sum: { totals: { unauthorized: 23 } } }).absent || ''));
  check('…nor one with no `unauthorized` count "none found without a booking"',
    /does not say how many journeys had no booking/.test(run('unauthorized', { sum: { totals: { segments: 50 } } }).absent || ''));
  check('…one waiting journey "waits"', /; 1 still waits on a person\.$/.test(run('unauthorized', { sum: { totals: { segments: 9, unauthorized: 0, needs_a_human: 1 } } }).text || ''));
  /* Both counts are SENSORS now (2026-12-25): one kind nearly always reads a
     passenger, the other never does. */
  const seat = run('unauthorized', { sum: { totals: { segments: 9, unauthorized: 1 } }, stuck: 23, dead: 1 }).acts.find((a) => a.to === 'Seat sensor health');
  check('#unauthorized: the seat action names both faults in words',
    seat?.text === '23 seat sensors almost always say “passenger” and 1 never does; every count on this page depends on them', seat?.text);

  /* #payouts: the comparison failed, so nothing is checked — and the first
     version printed "Nothing to act on: every transfer is checked" under it. */
  const PD = { coverage: [{ platform: 'uber', publishes_payouts: true }] };
  const PV = { ok: true, n: 1, total: 10, words: 'in the last 30 days', record: 1, uncheckable: 0, missing: 0, wide: [], latest: { on: '2026-10-19', delta: 1, delta_pct: 0.1 } };
  const pf = run('payouts', { d: PD, v: { ...PV, ok: false, uncheckable: null, missing: null, latest: null } });
  check('#payouts, comparison failed: the strip never says "every settlement is checked"',
    /none is checked/.test(pf.text) && !/every settlement is checked|none is 5%/.test(pf.none || ''), J(pf));
  const pc = run('payouts', { d: PD, v: PV });
  check('…and says it when every check was made', pc.none === 'Nothing to act on: every settlement is checked, none is 5% or more from Uber’s payout report and every platform publishes its payouts.', pc.none);
  check('…two silent platforms: "their money", not "its"', /Yango and Bolt publish no payout to the company: their money/.test(run('payouts', { d: {
    coverage: [{ platform: 'yango', publishes_payouts: false }, { platform: 'bolt', publishes_payouts: false }] }, v: PV }).acts[0]?.text || ''));

  /* #target: the hours failed, yesterday unsettled — neither is "fine". */
  const tf = run('target', { t: { month_name: 'November', summary: { ahead: 500, under: 0, unsettled: 1, today_needs: 100 },
    days: [{ state: 'past' }, { state: 'today' }], yesterday: { verdict: 'unsettled', day: '2026-11-11' } }, h: { _err: new Error('HTTP 502') } });
  check('#target, hours failed and yesterday unsettled: no "today is not behind", no "yesterday met its target"',
    !tf.acts.length && tf.none == null, J(tf));
  const tok = run('target', { t: { month_name: 'November', summary: { ahead: 500, under: 0, today_needs: 100 },
    days: [{ state: 'past' }, { state: 'today' }], yesterday: { verdict: 'over', day: '2026-11-11' } }, h: { clock: '09:00', revenue: { ahead: 10 } } });
  check('…both checked and fine: said', tok.none === 'Nothing to act on: today is not behind its target pace.', tok.none);

  /* #month-target: no driver list yet; a reader without EARN (the wall
     screen) — money_on null on every row counts nobody behind. */
  const base = { month_name: 'May', summary: { month_target: 100, days_left: 5, per_day_left: 10 }, days: [{ state: 'past' }, { state: 'today' }],
    trajectory: { avg: { month_end: 120, pct: 120 }, recent: { days: 3, per_day: 50 } } };
  check('#month-target, drivers not measured yet (drivers.why): no "no active driver is behind"',
    run('month-target', { ...base, drivers: { why: 'No day of the month has settled yet.' } }).none === 'Nothing to act on: the recent days carry the month to its target.');
  const wall = run('month-target', { ...base, drivers: { rows: [{ money_on: null, trips_on: false }] }, _withheld: { EARN: '' } });
  check('…money flags withheld: no money count, and no "nobody is behind"',
    !wall.acts.some((a) => /money target/.test(a.text)) && !/no active driver/.test(wall.none || ''), J(wall));
  check('…one driver behind "is", not "are"', /^1 of 2 active drivers is behind their Gross Revenue target/.test(run('month-target',
    { ...base, drivers: { rows: [{ money_on: false, trips_on: true }, { money_on: true, trips_on: true }] } }).acts[0]?.text || ''));

  /* #compliance: the page catches each call into an empty answer; a failed
     call is not a record with nothing in it. */
  const both = run('compliance', { carsStopped: 0, dExpired: 0, drove: 0, byPerson: false, vErr: new Error('HTTP 500'), dErr: new Error('HTTP 502') });
  check('#compliance, both calls failed → absent with the reason, never "every car can legally work"',
    both.absent === 'Neither the cars\u2019 papers nor the driver licences could be read: HTTP 502.', J(both));
  const half = run('compliance', { carsStopped: 2, carsWorked: 0, drove: 0, dExpired: 0, byPerson: true, dErr: new Error('timeout') });
  check('…the driver half failed: the cars are said, the driver half named unread, nothing claimed about it',
    half.text === '2 cars cannot legally work today. The driver licences could not be read (timeout), so no driver is counted here.' && half.none == null, J(half));
  check('…the cars\' half failed and no licence is expired: says so of licences only',
    /^No driver licence has expired\. The cars\u2019 papers could not be read \(HTTP 500\), so no car is counted here\.$/.test(
      run('compliance', { carsStopped: 0, drove: 0, dExpired: 0, byPerson: true, vErr: new Error('HTTP 500') }).text || ''));
  check('…one record "has", one car "has"', /^1 licence record has no licence date we can check/.test(run('compliance', { carsStopped: 0, drove: 0, dExpired: 0, dNoDate: 1 }).acts[0]?.text || '')
    && /1 car has a paper that runs out soon\.$/.test(run('compliance', { carsStopped: 1, carsSoon: 1, drove: 0, dExpired: 0 }).text || ''));

  /* #revenue for the wall screen: bookings as totals only → null here. */
  const rw = run('revenue', { totals: { bookings: null }, sums: { net: 5000 }, income: { by_platform: [{ platform: 'uber', net_revenue: 5000 }] }, where: {},
    platforms: [{ platform: 'uber', bookings: null }], _withheld: { BK: 'A' } });
  check('#revenue, bookings withheld: the money is said, no platform is judged by its bookings, and the box does not say all is well',
    rw.text === 'Net Revenue is AED 5,000.00 from 1 platform this month.' && !rw.acts.length && rw.none == null, J(rw));

  /* #overview / #compare: a share or a list the server did not send is not
     a check that passed. */
  check('#overview: no cancellation share sent → no "fewer than 15% failed"',
    run('overview', { k: { trips: 10, cancel_pct: null }, daily: [{ trips: 10 }], byPlat: [] }).none === 'Nothing to act on: every day was collected with no source silent.');
  check('#compare: no collector list → no "every source collected in the last day"',
    run('compare', { p: { cut_minutes: 1440, totals: { a: { bookings: 5 }, b: { bookings: 5 } } }, a: '2026-11-12', b: '2026-11-11' }).none
      === 'Nothing to act on: nobody who drove the day before is missing.');
  /* "every tracker is reporting" was said of 26 cars that have no tracker. */
  const fine = (fix) => run('vehicles', { rows: fix.map((f, i) => ({ vin: `V${i}`, trips: 3, last_fix: f, fix_age_min: f ? 5 : null })) }).none;
  check('#vehicles: a car with no tracker is not a tracker that is reporting', /every tracker is reporting/.test(fine(['x', 'x'])) && /no tracker is silent \(1 car has none\)/.test(fine(['x', null]))
    && /no car has a tracker reading to check/.test(fine([null, null])), J([fine(['x', null]), fine([null, null])]));
  check('#vehicles: one still car — "find it"', /did not move at all — find it$/.test(run('vehicles', { rows: [{ vin: 'A', trips: 0 }] }).acts[0]?.text || ''));
}

console.log('\n2 · the guard: no NaN on screen, a throwing rule is said, three actions at most');
{
  const saved = RULES.target;
  RULES.target = () => ({ text: `${NaN} bookings`, acts: [] });
  check('a sentence carrying NaN is refused and drawn absent', /figure it needs is missing/.test(run('target', {}).absent || ''), J(run('target', {})));
  RULES.target = () => ({ text: 'fine', acts: [{ text: 'undefined trips', href: '#x' }] });
  check('…and so is an action carrying undefined', /figure it needs is missing/.test(run('target', {}).absent || ''));
  RULES.target = () => { throw new Error('boom'); };
  check('a rule that throws is drawn absent with the error', run('target', {}).absent === 'The answer could not be worked out from this page’s data: boom.');
  RULES.target = () => ({ text: 'x', acts: [1, 2, 3, 4, 5].map((i) => ({ text: `a${i}`, href: '#x' })) });
  check(`never more than ${ACTS_MAX} actions`, run('target', {}).acts.length === 3 && ACTS_MAX === 3);
  RULES.target = saved;
  const unread = run('month-target', { month_name: 'May', summary: { month_target: 5, days_left: 0, earned: null, over: 1, days_gone: 3 }, days: [{ state: 'past' }] });
  check('a figure the sentence needs and the data lacks is refused — never a dash in a sentence ("— earned")',
    unread.absent === 'The answer could not be worded: a figure it needs is missing from this page’s data.', J(unread));
  const noPct = run('payouts', { d: { coverage: [] }, v: { ok: true, n: 1, total: 10, words: 'in the last 30 days', record: 1, uncheckable: 0, wide: [], latest: { on: '2026-10-19', delta: 5, delta_pct: null } } });
  check('…and a share the server did not send is left out, not printed as 0.00%', !/0\.00%|\(\)/.test(noPct.text) && /above Uber’s payout report\.$/.test(noPct.text), noPct.text);
  check('a page with no rule draws nothing (null)', answerFor('notfound', {}) === null);
  check('winPhrase: headings become phrases', J(['This month', 'Last 30 days', 'August 2026', 'Yesterday', 'Last week', '14 Dec 2026 – 20 Dec 2026'].map(winPhrase))
    === J(['this month', 'in the last 30 days', 'in August 2026', 'yesterday', 'last week', 'from 14 Dec 2026 to 20 Dec 2026']));
  check('scopeWords names the chips', scopeWords({}) === 'every platform, both fleets' && /^Bolt only/.test(scopeWords({ platform: 'bolt' })));
  check('num: "" and null are not zero', num('') === null && num(null) === null && num('0') === 0);
}

console.log('\n3 · the wiring, read from the source');
const PUB = new URL('../api/public/', import.meta.url);
const src = (f) => readFileSync(new URL(f, PUB), 'utf8');
const HOOKS = { 'overview.js': ['overview'], 'vehicles.js': ['vehicles'], 'unauthorized.js': ['unauthorized'], 'papersdue.js': ['compliance'], 'rightnow.js': ['live'], 'safety.js': ['safety'], 'drivers.js': ['drivers'],
  'targetmonth.js': ['month-target'], 'payouts.js': ['payouts'], 'compare.js': ['compare'], 'supply.js': ['supply'],
  'providers.js': ['providers'], 'sources.js': ['sources'], 'settings.js': ['settings'], 'coverage.js': ['coverage'],
  'identity.js': ['identity'], 'sameperson.js': ['same-person'], 'analyst.js': ['analyst'], 'targetpage.js': ['target'], 'lowperf.js': ['low-performers'],
  'topearners.js': ['top-performers'], 'performance.js': ['performance'], 'drivercategory.js': ['driver-category'],
  'cancellations.js': ['cancellations'], 'roster.js': ['roster'], 'retention.js': ['retention'], 'revenue.js': ['revenue'], 'hrroster.js': ['hr-roster'], 'messages.js': ['messages'] };
for (const [file, keys] of Object.entries(HOOKS)) {
  const s = src(file);
  for (const k of keys) check(`${file} calls the hook for '${k}'`, s.includes(`answer(root, '${k}'`) || s.includes(`answer(outer, '${k}'`));
}
check('every rule is hooked by some page, and every hook names a rule',
  J(Object.values(HOOKS).flat().sort()) === J(Object.keys(RULES).sort()), J(Object.keys(RULES)));
const appjs = src('app.js');
const renderBody = appjs.slice(appjs.indexOf('async function render() {'), appjs.indexOf('/* ── every page says what it was built from'));
check('render() empties the box on every navigation, beside clearPageFoot', /clearPageFoot\(\);[\s\S]{0,400}clearAnswer\(\);/.test(renderBody));
/* app.js loads the answer line on demand and clears the box by id itself —
   lowperf.js and targetpage.js load answers.js on their own, so app.js's
   loader may never have run (integration, 2026-11-12). The id it removes must
   be the one answerline.js mounts. */
check('app.js clears the very box answerline.js mounts (ANSWER_HOST is HOST_ID)',
  (/const ANSWER_HOST = '([^']+)'/.exec(appjs) || [])[1] === (/const HOST_ID = '([^']+)'/.exec(src('answerline.js')) || [])[1]
    && /const clearAnswer = \(\) => document\.getElementById\(ANSWER_HOST\)\?\.remove\(\);/.test(appjs));
for (const f of ['targetpage.js', 'lowperf.js']) {
  const s = src(f);
  check(`${f} (on the phone's static graph) loads answers.js only when used`,
    /import\('\.\/answers\.js'\)/.test(s) && !/^\s*import\s[^;]*from\s+'\.\/answers\.js'/m.test(s));
}
for (const f of ['answers.js', 'answerline.js']) {
  const s = src(f).replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
  check(`${f} cannot issue a request (no fetch, api, q, qAll, qChan, import())`,
    !/\b(fetch|api|qAll|qChan)\(|\bq\(|\bimport\(/.test(s), (s.match(/\b(fetch|api|qAll|qChan)\(|\bq\(|\bimport\(/) || [])[0]);
  check(`${f} reads the skin as a token, never the attribute`, !/dataset\.skin|data-skin/.test(s));
}
/* The review's wiring (2026-11-12): what a rule needs in order NOT to claim
   what it never saw. */
const answersJs = src('answers.js').replace(/\/\*[\s\S]*?\*\//g, '');
check('answer() hands every rule what this render withheld (access.js withheldNow → ctx.withheld)',
  /import \{ withheldNow \} from '\.\/access\.js'/.test(answersJs) && /withheld: withheldNow\(\)/.test(answersJs));
const driverJs = src('drivers.js');
check('drivers.js hands the rule the pair backlog only as a COUNTED number (null until /api/same-person answers one), and redraws on any count',
  /let pairs = null;/.test(driverJs) && /pendingPairs: pairs,/.test(driverJs)
    && /c\.pending == null \|\| !Number\.isFinite\(Number\(c\.pending\)\)\) return;\s*pairs = Number\(c\.pending\); say\(\);/.test(driverJs));
const papersJs = src('papersdue.js');
check('Papers due keeps each call’s failure and hands it to the rule (vErr, dErr)',
  /_err: e/.test(papersJs) && /vErr: due\._err \|\| null, dErr: drv\._err \|\| null/.test(papersJs));
const ark = src('arkiv.css');
check('arkiv.css styles the box under the skin only', /:root\[data-skin="arkiv"\] #pageAnswer\{/.test(ark) && !/^#pageAnswer|^\.ans-/m.test(ark));

console.log('\n4 · in Chromium, on mockapi');
const { app: mock } = await import('../mockapi.mjs');
const { launchChromium } = await import('./browser.mjs');
const srv = mock.listen(0);
await new Promise((r) => srv.once('listening', r));
const base = `http://127.0.0.1:${srv.address().port}`;
const browser = await launchChromium();
const { CLASSES } = await import('../api/public/access_model.js');
const EVERY = Object.fromEntries(CLASSES.map((c) => [c.code, 'F']));
const OWNER = { signedIn: true, kind: 'user', mode: 'open', loaded: true, user: { id: 1, email: 'owner@example.test', name: 'Test Owner' }, owner: true,
  preview: null, restricted: null, roles: ['OWN'], fleets: [{ id: 'ecosine', name: 'Ecosine' }, { id: 'egari', name: 'Egari' }],
  access: { levels: EVERY, levelsAny: EVERY, caps: [], capsAny: [], byFleet: {}, scope: ['ecosine', 'egari'], allFleets: ['ecosine', 'egari'] } };
const open = async (route, { width = 1280, theme = 'light' } = {}) => {
  const c = await browser.newContext({ viewport: { width, height: 900 }, serviceWorkers: 'block', timezoneId: 'Asia/Dubai', colorScheme: theme });
  const page = await c.newPage();
  const errs = []; page.on('pageerror', (e) => errs.push(String(e).slice(0, 200)));
  /* #messages opens only for someone signed in: a made-up Owner. */
  if (route === 'messages') await page.route((u) => new URL(u).pathname === '/api/auth/me', (x) => x.fulfill({ status: 200, contentType: 'application/json', body: J(OWNER) }));
  await page.goto(`${base}/?ui=desktop#${route}`, { waitUntil: 'load' });
  await page.waitForLoadState('networkidle', { timeout: 25000 }).catch(() => {});
  await page.waitForFunction(() => document.getElementById('pageAnswer') || document.querySelector('#view .empty'), null, { timeout: 8000 }).catch(() => {});
  await page.waitForTimeout(400);
  return { c, page, errs };
};
/* In the page: the box, where it sits, and the contrast of every text in it
   against the colour it actually sits on (WCAG relative luminance). */
const READ = async () => {
  const { findTarget } = await import('/answerline.js');
  const a = document.getElementById('pageAnswer');
  const v = document.getElementById('view');
  const rgb = (s) => (s.match(/[\d.]+/g) || []).map(Number);
  const lum = ([r, g, b]) => { const f = (c) => { c /= 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
  const ground = (e) => { for (let n = e; n; n = n.parentElement) { const c = rgb(getComputedStyle(n).backgroundColor); if (c.length === 3 || (c.length === 4 && c[3] > 0.5)) return c.slice(0, 3); } return [255, 255, 255]; };
  const ratio = (e) => { const L1 = lum(rgb(getComputedStyle(e).color).slice(0, 3)), L2 = lum(ground(e)); return (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05); };
  const texts = a ? [...a.querySelectorAll('.ans-line, .ans-na-l, .ans-basis, .ans-act-t, .ans-act-x, .ans-act-go, .ans-act-n')] : [];
  return {
    present: !!a, between: !!a && a.nextElementSibling === v && Boolean(document.querySelector('.topbar')?.compareDocumentPosition(a) & Node.DOCUMENT_POSITION_FOLLOWING),
    insideView: !!v.querySelector('#pageAnswer, .ans'),
    line: a?.querySelector('.ans-line')?.textContent || '', absent: !!a?.querySelector('[data-absent]'),
    basis: a?.querySelector('.ans-basis')?.textContent || '',
    acts: [...(a?.querySelectorAll('.ans-act-i') || [])].map((x) => ({ href: x.getAttribute('href'), to: x.dataset.to || null,
      found: x.dataset.to ? !!findTarget(v, x.dataset.to) : null, h: x.getBoundingClientRect().height })),
    minRatio: texts.length ? Math.min(...texts.map(ratio)) : null,
    wash: a?.querySelector('.ans-act') ? getComputedStyle(a.querySelector('.ans-act')).backgroundColor : null,
    overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    boxOverflow: a ? a.scrollWidth - a.clientWidth : 0,
  };
};
const ROUTES = Object.keys(RULES);
const VIEWS = /^#(target|overview|month-target|drivers|vehicles|unauthorized|payouts|low-performers|compare|supply|optimise|live|safety|feeds|sources|providers|analyst|day|cohort|segments|coverage|compliance|hr-roster|same-person|platforms|settings|reconcile|roster|retention|revenue|cancellations|messages|driver|identity|where|income|top-performers|performance|driver-category)\b/;
for (const r of ROUTES) {
  const o = await open(r);
  const x = await o.page.evaluate(READ);
  check(`${r}: the box sits between the title block and #view, never inside it`, x.present && x.between && !x.insideView, J(x));
  check(`${r}: a line (${x.absent ? 'absent, with its reason' : 'answered'}) and its basis; ${x.acts.length} action(s), each a real route`,
    x.line.length > 20 && (x.absent || /^Basis: /.test(x.basis)) && x.acts.length <= 3 && x.acts.every((a) => VIEWS.test(a.href || '')),
    J({ line: x.line, basis: x.basis, acts: x.acts }));
  check(`${r}: every in-page action finds its panel on the page`, x.acts.every((a) => a.found !== false), J(x.acts));
  check(`${r}: AA contrast for every text in it, light (${x.minRatio?.toFixed(2)})`, x.minRatio == null || x.minRatio >= 4.5, String(x.minRatio));
  check(`${r}: nothing thrown`, !o.errs.length, o.errs.join(' | '));
  await o.c.close();
}
{
  const o = await open('payouts', { theme: 'dark' });
  const x = await o.page.evaluate(READ);
  const l = await open('payouts');
  const y = await l.page.evaluate(READ);
  check(`dark: AA contrast for every text in the box (${x.minRatio?.toFixed(2)}), on its own wash`, x.minRatio >= 4.5 && x.wash && x.wash !== y.wash, `${x.minRatio} ${x.wash} vs ${y.wash}`);
  await o.c.close(); await l.c.close();
}
for (const r of ['drivers', 'payouts', 'low-performers']) {
  const o = await open(r, { width: 390 });
  const x = await o.page.evaluate(READ);
  check(`${r} at 390: the box never widens the page, and every action is at least 44px tall`,
    x.present && x.overflow <= 0 && x.boxOverflow <= 0 && x.acts.length > 0 && x.acts.every((a) => a.h >= 44), J({ overflow: x.overflow, box: x.boxOverflow, acts: x.acts }));
  if (r === 'drivers') {
    /* A ONE-LINE action, which the real pages' long sentences never are at
       this width (they wrap to two lines, 50px, whatever the floor): drawn
       through the component itself, so it is the 44px rule being measured
       and not the length of a sentence. */
    const h = await o.page.evaluate(async () => {
      const { mountAnswer } = await import('/answerline.js');
      const box = mountAnswer(document.getElementById('view'), { page: 'probe', text: 'A short answer.', basis: 'Basis: a probe.',
        acts: [{ text: 'Short', href: '#settings' }] });
      return box ? box.querySelector('.ans-act-i').getBoundingClientRect().height : null;
    });
    check(`…and a one-line action at 390 is still a 44px target (${h}px)`, h >= 44, String(h));
  }
  await o.c.close();
}
{
  const o = await open('low-performers');
  const link = await o.page.$('#pageAnswer .ans-act-i[data-to="lp-list"]');
  if (link) await link.click();
  await o.page.waitForTimeout(1200);           // a smooth scroll, then the ring is still on (1.8 s)
  const hit = await o.page.evaluate(() => ({ marked: !!document.querySelector('[data-panel="lp-list"].ans-target'), hash: location.hash,
    top: Math.round(document.querySelector('[data-panel="lp-list"]')?.getBoundingClientRect().top ?? 9999),
    end: Math.ceil(window.scrollY + window.innerHeight) >= document.documentElement.scrollHeight - 2,
    focused: document.activeElement?.dataset?.panel || null }));
  check('an in-page action scrolls to its panel, marks it and moves focus to it, without leaving the page',
    !!link && hit.marked && hit.hash === '#low-performers' && (hit.top < 120 || hit.end) && hit.focused === 'lp-list', J(hit));
  await o.page.evaluate(() => { location.hash = '#zzz-not-a-page'; });
  await o.page.waitForTimeout(1500);
  check('navigating away clears it: an address that is no page, so has no rule, shows no answer', await o.page.evaluate(() => !document.getElementById('pageAnswer')));
  await o.c.close();
}
{
  /* ULM-DESIGN §7 rule 6: a link to a page the role does not open is plain
     text. app.js markShutLinks() reads #view only; the box is above it. */
  const o = await open('drivers');
  const shut = await o.page.evaluate(async () => {
    const acc = await import('/access.js');
    const { mountAnswer } = await import('/answerline.js');
    /* Two different sentences: the same answer twice keeps the box it has
       (mountAnswer's minute-redraw rule), and this asks for a fresh one. */
    const probe = (text) => mountAnswer(document.getElementById('view'), { page: 'probe', text, basis: 'Basis: a probe.',
      acts: [{ text: 'Who may see what', href: '#access' }] }).querySelector('.ans-act-i').classList.contains('access-shut');
    const was = { signedIn: acc.who.signedIn, access: acc.who.access };
    const open = probe('Signed out.');
    acc.who.signedIn = true; acc.who.access = { ...(acc.who.access || {}), capsAny: [] };
    const closed = probe('Signed in, without access.manage.');
    acc.who.signedIn = was.signedIn; acc.who.access = was.access;
    return { open, closed };
  });
  check('an action to a page the role does not open is drawn as plain text, as inside #view', !shut.open && shut.closed, J(shut));
  await o.c.close();
}
{
  /* The review's two page-side fixes, end to end through the real hooks.
     #compliance with both of its calls failing: the page draws its empty
     fallback, and the answer must not read it as "nothing has lapsed". */
  const c = await browser.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'block', timezoneId: 'Asia/Dubai' });
  const page = await c.newPage();
  await page.route(/\/api\/(compliance\/drivers|cars\/papers)/, (r) => r.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"boom"}' }));
  await page.goto(`${base}/?ui=desktop&skin=arkiv#compliance`, { waitUntil: 'load' });
  await page.waitForFunction(() => document.getElementById('pageAnswer'), null, { timeout: 15000 }).catch(() => {});
  const x = await page.evaluate(() => ({ line: document.querySelector('#pageAnswer .ans-line')?.textContent || '',
    absent: !!document.querySelector('#pageAnswer [data-absent]'), none: document.querySelector('#pageAnswer .ans-act-n')?.textContent || null }));
  check('#compliance in Chromium, both calls failing: "Not answered" with the reason, never "every car can legally work"',
    x.absent && /Neither the cars\u2019 papers nor the driver licences could be read/.test(x.line) && !/can legally work/.test(x.line) && !x.none, J(x));
  await c.close();
}
{
  /* #drivers for a reader without bookings or licence dates, as the server
     sends it (api/access/shape.js): the BK and DOC fields null on every row,
     x-fm-withheld naming the classes, and the pair backlog refused. */
  const c = await browser.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'block', timezoneId: 'Asia/Dubai' });
  const page = await c.newPage();
  const BK = ['trips', 'completed', 'bookable', 'days', 'km', 'priced_trips', 'first_trip', 'last_trip', 'last_ever', 'lifetime_trips',
    'platform_lifetime_trips', 'active_in_window', 'ever_driven', 'identity_from_history'];
  const DOC = ['licence_expires', 'licence_days_left', 'licence_placeholder', 'licence_no'];
  await page.route(/\/api\/drivers\/directory/, async (r) => {
    const res = await r.fetch();
    const rows = (await res.json()).map((x) => ({ ...x, ...Object.fromEntries([...BK, ...DOC].map((k) => [k, null])) }));
    await r.fulfill({ status: 200, contentType: 'application/json', headers: { 'x-fm-withheld': 'BK,DOC' }, body: JSON.stringify(rows) });
  });
  await page.route(/\/api\/same-person/, (r) => r.fulfill({ status: 403, contentType: 'application/json',
    headers: { 'x-fm-withheld': 'MRG' }, body: '{"error":"withheld","class":"MRG","detail":"Not shown to your role."}' }));
  await page.goto(`${base}/?ui=desktop&skin=arkiv#drivers`, { waitUntil: 'load' });
  await page.waitForFunction(() => document.getElementById('pageAnswer'), null, { timeout: 15000 }).catch(() => {});
  await page.waitForTimeout(800);
  const x = await page.evaluate(() => ({ line: document.querySelector('#pageAnswer .ans-line')?.textContent || '',
    basis: document.querySelector('#pageAnswer .ans-basis')?.textContent || '',
    none: document.querySelector('#pageAnswer .ans-act-n')?.textContent || null,
    acts: [...document.querySelectorAll('#pageAnswer .ans-act-i')].map((a) => a.textContent) }));
  check('#drivers in Chromium, bookings and licence dates withheld: "who drove … is not shown to your role" — never "0 drove"',
    /on the books; who drove .* is not shown to your role\./.test(x.line) && !/\b0 drove|never have/.test(x.line), J(x));
  check('…no licence judged, no pair claimed: no action and no "Nothing to act on"', !x.acts.length && !x.none
    && /licence dates are not shown to your role/i.test(x.basis), J(x));
  await c.close();
}
/* The Classic screen was removed (2026-12-25): index.html stamps the Arkiv
   skin on every load and no longer reads ?skin=, so "the Classic skin never
   builds the box" has no page left to be asserted on. */

await browser.close();
srv.close();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
