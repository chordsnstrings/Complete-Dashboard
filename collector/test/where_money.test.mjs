/* WHERE THE MONEY IS — the statement's arithmetic and its two routes.
   ─────────────────────────────────────────────────────────────────────
   docs/WHERE-THE-MONEY-PLAN.md, Phase 1; api/where_money_routes.js.

   What must hold, and why each is here:
   1. The Monday rule is the inverse of settlesWeek: a day's money is paid by
      the Monday after its own Mon–Sun week — the same Monday whose wire
      settlesWeek says settles that week. Two definitions of one rule drift.
   2. Uber's day is credited by the TELESCOPING opening balance, so a week of
      days sums to the next Monday's wire to the fils. REVERSION: compute it
      as closing − opening − bank and the week no longer sums to the wire
      when the closing does not chain (it does not, on production).
   3. Both sides of the check are measured, and every scenario balances:
      earned = the sum of every place, Unexplained included, with
      Unexplained itemised so its reasons add up to it.
   4. A place nobody recorded is ABSENT with its reason, never 0: hand-ins
      before any is recorded, card on a fleet-filtered answer, Bolt's
      earnings when no Bolt order arrived.
   5. The routes read the real tables: an Uber card trip and a cash trip, a
      statement, a wire — and the fleet answer and the driver answer both
      close. */
import { PGlite } from '@electric-sql/pglite';
import { applySchema } from './schema.mjs';
import { mountAll } from './mount.mjs';
import { assembleWhere, assembleDriver, payMonday, settleOf, addDays, hotelSplit, flagsOf, flagsNote } from '../api/where_money_routes.js';
import { NEVER } from '../api/cache.js';
import { settlesWeek } from '../src/sources/uber_payout.js';

let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? (pass++, console.log(`  ✓ ${n}`)) : (fail++, console.log(`  ✗ ${n} ${x}`)); };
const close = (a, b) => a != null && b != null && Math.abs(Number(a) - Number(b)) < 0.005;
const placeSum = (out) => out.places.reduce((a, p) => a + (p.value || 0), 0);

console.log('\n1. the Monday rule');
{
  let ok = true, bad = '';
  for (let i = 0; i < 28; i++) {
    const d = addDays('2026-11-30', i);
    const w = settlesWeek(payMonday(d));
    if (!(w.period_start <= d && d <= w.period_end)) { ok = false; bad = `${d} → ${payMonday(d)} ${JSON.stringify(w)}`; }
  }
  check('every day is paid by the Monday whose wire settlesWeek says covers it', ok, bad);
  check('a Monday’s own money waits for the NEXT Monday', payMonday('2026-12-07') === '2026-12-14');
  check('a Sunday’s money is paid the next day', payMonday('2026-12-13') === '2026-12-14');
  const wires = new Map([['uber|ecosine|2026-12-14', 3850], ['bolt|egari|2026-12-15', 35]]);
  check('a wire on the Monday pays the week', settleOf(wires, 'uber', 'ecosine', '2026-12-09', '2026-12-24').paid === true);
  check('a Bolt payment a day late (its ledger and register drift) still pays it',
    settleOf(wires, 'bolt', 'egari', '2026-12-09', '2026-12-24').paid === true);
  const s = settleOf(wires, 'uber', 'egari', '2026-12-09', '2026-12-13');
  check('no wire yet: owed, landing that Monday, not overdue before it', !s.paid && s.on === '2026-12-14' && !s.overdue, JSON.stringify(s));
  check('no wire after the Monday has passed: overdue', settleOf(wires, 'uber', 'egari', '2026-12-09', '2026-12-20').overdue === true);
  /* A wire is accepted up to Monday + 2, so the Tuesday is not late
     (review of 2026-12-24). REVERSION: overdue = monday < today fails this. */
  check('on the Tuesday and the Wednesday a missing payment is not yet late', settleOf(wires, 'uber', 'egari', '2026-12-09', '2026-12-15').overdue === false
    && settleOf(wires, 'uber', 'egari', '2026-12-09', '2026-12-16').overdue === false && settleOf(wires, 'uber', 'egari', '2026-12-09', '2026-12-17').overdue === true);
}

/* One clean Uber week, built so the answer is known: each day 1,000 of
   fares, Uber's fee −250, VAT −12.50, tips 10, refunds 2.50 (earned 750),
   200 of it in cash, so Uber credits the fleet 550 a day. The Monday
   opening carries last week's 300, wired that morning. */
const uberWeek = ({ dropStatement = null, closingDrift = 0 } = {}) => {
  const days = [];
  let open = 300;
  for (let i = 0; i < 7; i++) {
    const day = addDays('2026-12-07', i);
    const bank = i === 0 ? -300 : 0;
    const nextOpen = open + 550 + bank;
    days.push({ fleet: 'ecosine', day, fares: 1000, fee: -250, cash: 200,
      st: dropStatement === day ? null : { opening: open, closing: nextOpen + closingDrift, bank, tips: 10, taxes: -12.5, refunds: 2.5 },
      nextOpening: null });
    open = nextOpen;
  }
  for (let i = 0; i < 6; i++) if (days[i + 1].st) days[i].nextOpening = days[i + 1].st.opening;
  days[6].nextOpening = open;           // the next Monday's opening = the wire
  return { days, wire: open };
};

console.log('\n2. Uber: the telescoping opening balance');
{
  const { days, wire } = uberWeek({ closingDrift: 37 });
  check('the week was built to sum to its wire', wire === 3850, wire);
  const paid = assembleWhere({ from: '2026-12-07', to: '2026-12-13', today: '2026-12-24', uberDays: days,
    wireDays: new Map([['uber|ecosine|2026-12-14', wire]]) });
  const bank = paid.places.find((p) => p.key === 'bank');
  check('the whole week is in the bank, to the fils, though the closing drifts',
    close(bank.parts.find((x) => x.key === 'uber').value, 3850), JSON.stringify(bank.parts));
  check('the top line: riders paid − fee − VAT + tips + refunds', close(paid.top.earned, 5250) && close(paid.top.riders_paid, 7000), JSON.stringify(paid.top));
  check('Uber’s fee carries the VAT on it', close(paid.top.by_platform[0].fee, -1837.5), paid.top.by_platform[0].fee);
  check('with drivers: the cash they took', close(paid.places.find((p) => p.key === 'drivers').value, 1400));
  check('the check closes with nothing unexplained', close(paid.check.unexplained, 0) && close(placeSum(paid), paid.top.earned),
    JSON.stringify(paid.places.find((p) => p.key === 'unexplained')));

  const waiting = assembleWhere({ from: '2026-12-07', to: '2026-12-13', today: '2026-12-13', uberDays: days, wireDays: new Map() });
  const owed = waiting.places.find((p) => p.key === 'owed_platforms');
  check('before the Monday, the same money is owed by Uber', close(owed.parts.find((x) => x.key === 'uber').value, 3850), JSON.stringify(owed.parts));
  check('and it lands on Monday 14 Dec', owed.lands.length === 1 && owed.lands[0].on === '2026-12-14' && close(owed.lands[0].amount, 3850),
    JSON.stringify(owed.lands));
  check('still balanced', close(placeSum(waiting), waiting.top.earned));

  /* REVERSION GUARD for 2: credited from the drifting closing would put
     7 × 37 too much in the bank. */
  check('the drift is not credited', !close(bank.parts.find((x) => x.key === 'uber').value, 3850 + 7 * 37));

  const gap = uberWeek({ dropStatement: '2026-12-13' });
  const g = assembleWhere({ from: '2026-12-07', to: '2026-12-13', today: '2026-12-13', uberDays: gap.days, wireDays: new Map() });
  const gOwed = g.places.find((p) => p.key === 'owed_platforms');
  check('a day Uber has not stated yet is valued from its trips (fare + fee − cash)',
    close(gOwed.parts.find((x) => x.key === 'uber_unstated')?.value, 550), JSON.stringify(gOwed.parts));
  check('and the day before it uses its own closing', close(gOwed.parts.find((x) => x.key === 'uber').value, 3300));
  check('without the VAT, tips and refunds Uber has not stated', close(g.top.earned, 5250 - 0.5 * 0 - (-12.5 + 10 + 2.5)));
  check('still balanced', close(placeSum(g), g.top.earned));

  const wired = assembleWhere({ from: '2026-12-07', to: '2026-12-13', today: '2026-12-24', uberDays: days,
    wireDays: new Map([['uber|ecosine|2026-12-14', 3800]]),
    wireChecks: [{ fleet: 'ecosine', paid_on: '2026-12-14', amount: 3800, opening: 3850 }] });
  /* REVIEW OF WTM1, finding 2: In the bank counts what Uber CREDITED, so a
     wire that differs from Uber's balance is not a gap between the two sides —
     itemised as one it was cancelled by an equal "not traced" line. It is a
     note, and Unexplained stays what it is. */
  check('a wire that differs from Uber’s own balance is said, with the difference',
    wired.notes.some((n) => /differed from its own balance that morning by AED -50\.00/.test(n)), JSON.stringify(wired.notes));
  check('and it is not dressed as an Unexplained reason cancelled by "not traced"',
    close(wired.check.unexplained, 0) && !wired.places.find((p) => p.key === 'unexplained').reasons.length,
    JSON.stringify(wired.places.find((p) => p.key === 'unexplained')));
  /* Finding 3: a day missing from Uber's statement whose week was wired is
     in the bank, not owed. */
  const gapPaid = assembleWhere({ from: '2026-12-07', to: '2026-12-13', today: '2026-12-24', uberDays: gap.days,
    wireDays: new Map([['uber|ecosine|2026-12-14', 3850]]) });
  const gpBank = gapPaid.places.find((p) => p.key === 'bank').parts.find((x) => x.key === 'uber');
  check('a statement gap in a week Uber has wired is in the bank, valued from the trips',
    close(gpBank.value, 3850) && /valued from the trips/.test(gpBank.note || '')
    && !gapPaid.places.find((p) => p.key === 'owed_platforms').parts.some((x) => x.key === 'uber_unstated'), JSON.stringify(gpBank));
}

console.log('\n3. Bolt, Yango, the hotel, the card machine, hand-ins');
{
  const base = { from: '2026-12-07', to: '2026-12-13', today: '2026-12-24',
    others: [
      { platform: 'bolt', fleet: 'egari', day: '2026-12-09', fares: 100, off: 25, cash: 40 },
      { platform: 'yango', fleet: 'ecosine', day: '2026-12-09', fares: 60, off: 13, cash: 20 },
      { platform: 'hotel', fleet: 'ecosine', day: '2026-12-09', fares: 500, off: 0, cash: 100 }],
    commission: { bolt: { measured: true, kept: 0.25 }, yango: { measured: true, kept: 0.22 } },
    hotel: { cash_supervisor: 50, card: 150, on_account: 150, salary: 50 },
    card: { on_cash: 60, on_pos: 100, unmatched: 12, card_to: '2026-12-13' },
    wireDays: new Map([['bolt|egari|2026-12-14', 35]]) };
  const o = assembleWhere(base);
  const P = Object.fromEntries(o.places.map((p) => [p.key, p]));
  check('earned: Bolt and Yango after commission, the hotel at its fares', close(o.top.earned, 75 + 47 + 500), o.top.earned);
  check('Bolt’s due (fares − commission − cash) is in the bank once its Monday payment arrives',
    close(P.bank.parts.find((x) => x.key === 'bolt').value, 35));
  check('Yango’s due is owed and said to be untracked',
    close(P.owed_platforms.parts.find((x) => x.key === 'yango').value, 27)
    && /not measured/.test(P.owed_platforms.parts.find((x) => x.key === 'yango').note));
  check('the card machine is in the bank: card on cash trips + card at the car', close(P.bank.parts.find((x) => x.key === 'card').value, 160));
  check('card on cash trips comes off what drivers hold', close(P.drivers.value, 160 - 60), P.drivers.value);
  check('hotel on account and salary postings are owed by hotels', close(P.owed_hotels.value, 200));
  check('supervisor cash is with the office, and only AT LEAST while no hand-in is recorded',
    close(P.office.value, 50) && P.office.at_least === true);
  check('hand-ins never recorded: absent with the reason, never 0',
    P.office.parts.find((x) => x.key === 'handins').value === null
    && /no hand-in has ever been recorded/.test(P.office.parts.find((x) => x.key === 'handins').absent_reason));
  check('so With drivers is at most, saying why', P.drivers.at_most && P.drivers.at_most_reasons.some((r) => /hand-in/.test(r)));
  check('card at the car not yet matched is an itemised reason', P.unexplained.reasons.some((x) => x.key === 'hotel_card' && close(x.amount, 50)),
    JSON.stringify(P.unexplained.reasons));
  check('the unmatched card payments are shown and kept out of the sum', o.not_in_sum.some((x) => x.key === 'card_unmatched' && close(x.amount, 12)));
  check('Unexplained is its reasons, to the fils', close(P.unexplained.value, P.unexplained.reasons.reduce((a, x) => a + x.amount, 0)));
  check('balanced', close(placeSum(o), o.top.earned), `${placeSum(o)} vs ${o.top.earned}`);

  /* WHAT BECAME OF EACH PLATFORM'S NET REVENUE (Revenue by platform): the
     same arithmetic, cut by platform. PROVED BY REVERTING, 2026-12-25: `other`
     put at 0 fails the first check; hotelPaid given as 0 instead of null
     fails the third. */
  const PP = Object.fromEntries(o.platform_places.map((x) => [x.platform, x]));
  check('each platform: settled + cash + owed + other is its Net Revenue', o.top.by_platform.every((b) => {
    const x = PP[b.platform]; return close((x.settled || 0) + x.cash + x.owed + x.other, b.earned); }), JSON.stringify(o.platform_places));
  check('…and its parts are the places\u2019: Bolt settled 35 and cash 40, Yango owed 27, the hotel owes 200 and 200 was paid by card or to a supervisor',
    close(PP.bolt.settled, 35) && close(PP.bolt.cash, 40) && close(PP.bolt.other, 0) && close(PP.yango.owed, 27) && close(PP.hotel.owed, 200) && close(PP.hotel.other, 200), JSON.stringify(PP));
  check('…a payment nobody files is null with its true reason, never 0', PP.yango.settled === null && /sends no record/.test(PP.yango.settled_absent_reason)
    && PP.hotel.settled === null && /no hotel payment is recorded/.test(PP.hotel.settled_absent_reason) && PP.bolt.settled_absent_reason === null);
  const dark = assembleWhere({ ...base, commission: { bolt: { measured: false }, yango: { measured: true, kept: 0.22 } } });
  const db0 = dark.platform_places.find((x) => x.platform === 'bolt');
  check('…and with Bolt\u2019s commission not measured, what it settled and owes is not either, for that reason',
    db0.settled === null && db0.owed === null && db0.other === null && db0.owed_absent_reason === dark.top.by_platform.find((b) => b.platform === 'bolt').absent_reason, JSON.stringify(db0));

  const withHand = assembleWhere({ ...base, handins: { ever: 3, amount: 30 } });
  const H = Object.fromEntries(withHand.places.map((p) => [p.key, p]));
  check('a recorded hand-in moves cash from drivers to the office', close(H.office.value, 80) && close(H.drivers.value, 70) && !H.office.at_least);
  check('still balanced', close(placeSum(withHand), withHand.top.earned));

  /* PHASE 2: a cash advance is the company's money with the driver — not
     earned — so it adds to With drivers and the check adds it to Earned. */
  const adv = assembleWhere({ ...base, handins: { ever: 3, amount: 30 }, advances: { ever: 1, amount: 500 } });
  const A = Object.fromEntries(adv.places.map((p) => [p.key, p]));
  check('a cash advance is with the driver', close(A.drivers.value, 70 + 500) && close(A.drivers.parts.find((x) => x.key === 'advanced').value, 500));
  check('and the check adds it to what was earned, so nothing is unexplained by it',
    close(placeSum(adv), adv.top.earned + 500) && close(adv.check.cash_advanced, 500), `${placeSum(adv)} vs ${adv.top.earned} + 500`);
  check('an advance never recorded is absent with the reason, not 0',
    o.places.find((p) => p.key === 'drivers').parts.find((x) => x.key === 'advanced').value === null && o.top.cash_advanced === null);

  const filtered = assembleWhere({ ...base, fleet: 'ecosine', card: { absent: 'card payments are placed on a person, not on a fleet or a platform, so they are not split here' } });
  const Fb = filtered.places.find((p) => p.key === 'bank').parts.find((x) => x.key === 'card');
  check('a fleet-filtered answer: card absent with the true reason', Fb.value === null && /placed on a person/.test(Fb.absent_reason));
  check('and With drivers is at most for it', filtered.places.find((p) => p.key === 'drivers').at_most);
  check('still balanced (the card fares are an itemised reason, not lost)', close(placeSum(filtered), filtered.top.earned));

  const onlyHotel = assembleWhere({ ...base, platform: 'hotel', card: { absent: 'card payments are placed on a person, not on a fleet or a platform, so they are not split here' } });
  const ohBank = onlyHotel.places.find((p) => p.key === 'bank');
  check('a platform whose only bank part is the card: In the bank absent with the reason, not 0 (finding 4)',
    ohBank.value === null && /placed on a person/.test(ohBank.absent_reason || ''), JSON.stringify(ohBank));
  const someBank = filtered.places.find((p) => p.key === 'bank');
  check('a fleet chip: In the bank is AT LEAST, because the card part is not split', someBank.at_least === true && someBank.value > 0);
  const sup = assembleWhere({ ...base, hotel: { cash_supervisor: 50, card_driver: 120, card_supervisor: 30, card: 150, on_account: 150, salary: 50 } });
  const supWhy = sup.places.find((p) => p.key === 'unexplained').reasons;
  check('supervisor card-machine fares get their own true reason (finding 5)',
    supWhy.some((x) => x.key === 'hotel_card_supervisor' && close(x.amount, 30) && /supervisor’s card machine/.test(x.why))
    && supWhy.some((x) => x.key === 'hotel_card' && close(x.amount, 20)), JSON.stringify(supWhy));
  check('still balanced', close(placeSum(sup), sup.top.earned));
  const handF = assembleWhere({ ...base, platform: 'bolt', handins: { ever: 2, amount: 30, absent: 'a hand-in is recorded against a person, not a fleet or a platform, so it is not split here' } });
  check('hand-ins under a filter: the TRUE reason, not "none recorded" (finding 7)',
    handF.places.find((p) => p.key === 'drivers').at_most_reasons[0].startsWith('a hand-in is recorded against a person'));
  const nob = assembleWhere({ ...base, commission: { bolt: { measured: false, kept: null }, yango: { measured: true, kept: 0.22 } } });
  check('no Bolt order for these dates: Bolt’s earnings absent with the reason',
    nob.top.by_platform.find((b) => b.platform === 'bolt').earned === null
    && /no Bolt order/.test(nob.top.by_platform.find((b) => b.platform === 'bolt').absent_reason));
  check('so nothing is totalled as if it were known', nob.top.earned === null && nob.places.find((p) => p.key === 'unexplained').value === null);

  const hs = hotelSplit([{ pt: 'cash-driver', fares: 10 }, { pt: 'cash-supervisor', fares: 5 }, { pt: 'pos-driver', fares: 7 },
    { pt: 'pos-supervisor', fares: 3 }, { pt: 'room-charge', fares: 20 }, { pt: 'posted-for-salary', fares: 4 }]);
  check('hotel payment types fall in the right classes', hs.cash === 10 && hs.cash_supervisor === 5 && hs.card === 10
    && hs.on_account === 20 && hs.salary === 4, JSON.stringify(hs));
}

console.log('\n3b. the daily check (Phase 3)');
{
  const out = { check: { unexplained: -80.5 },
    collect: { people: [{ oldest_open_day: '2026-12-18', with_driver: 1500 }, { oldest_open_day: '2026-12-23', with_driver: 300 }] },
    places: [{ key: 'owed_platforms', lands: [{ platform: 'uber', fleet: 'egari', on: '2026-12-21', amount: 900, overdue: true },
      { platform: 'bolt', fleet: 'egari', on: '2026-12-28', amount: 40, overdue: false }] }] };
  const f = flagsOf(out, { today: '2026-12-24', handinsEver: 0 });
  const k = (x) => f.find((y) => y.key === x);
  check('unexplained money is flagged, at its size', /AED 80\.50 of Net Revenue is not found in any place/.test(k('unexplained')?.text || ''), JSON.stringify(f));
  check('cash held longer than 3 days is flagged, counting only those drivers', k('stale_cash')?.count === 1 && close(k('stale_cash').amount, 1500));
  check('the operator can change the number of days', flagsOf(out, { today: '2026-12-24', staleDays: 10, handinsEver: 0 }).every((x) => x.key !== 'stale_cash'));
  check('an overdue platform payment is flagged, one not yet due is not', f.filter((x) => x.key === 'overdue').length === 1 && /Uber \(Egari\) was due/.test(k('overdue').text));
  check('until a hand-in is recorded, that is said too', !!k('no_handins'));
  const neg = flagsOf({ check: { unexplained: 0 }, collect: { people: [] }, places: [{ key: 'owed_platforms', lands: [
    { platform: 'bolt', fleet: 'ecosine', on: '2026-12-14', amount: -150, overdue: true }, { platform: 'bolt', fleet: 'egari', on: '2026-12-14', amount: 0.01, overdue: true }] }] },
  { today: '2026-12-24', handinsEver: 3 });
  check('a negative or fils-sized "due" is not a late payment', neg.length === 0, JSON.stringify(neg));
  check('every flag carries one key set (test/mockapi.test.mjs compares rows by keys)',
    new Set(f.map((x) => Object.keys(x).sort().join())).size === 1, JSON.stringify(f.map((x) => Object.keys(x))));
  check('over one day the window says it cannot see stale cash or late payments', /choose the last 4 weeks/i.test(flagsNote('2026-12-23', '2026-12-24') || ''));
  check('…and over four weeks says nothing', flagsNote('2026-11-27', '2026-12-24') === null);
  check('nothing to flag, nothing flagged', flagsOf({ check: { unexplained: 0.4 }, collect: { people: [] }, places: [] }, { today: '2026-12-24', handinsEver: 3 }).length === 0);
}

/* A save moves none of the cache's version inputs, so a cached statement
   redrew the driver still holding the cash (review of 2026-12-24). */
check('the money statements are never served from the response cache',
  ['/api/money/where', '/api/driver/money-statement'].every((r) => NEVER.some((n) => r.startsWith(n))));

console.log('\n4. one driver');
{
  const out = assembleDriver({ from: '2026-12-08', to: '2026-12-09', today: '2026-12-24',
    uberDays: [{ fleet: 'ecosine', day: '2026-12-08', fares: 150, fee: -37.5, cash: 50, tips: 0, salik: 0, payout: 62.5, payout_rows: 1 },
      { fleet: 'ecosine', day: '2026-12-09', fares: 80, fee: -20, cash: 0, tips: 0, salik: 0, payout: 0, payout_rows: 0 }],
    card: { on_cash: 20, on_pos: 0, days: [{ day: '2026-12-08', on_cash: 20 }] },
    handins: { ever: 0, amount: 0, byDay: new Map() },
    wireDays: new Map([['uber|ecosine|2026-12-14', 1000]]),
    cashDays: [{ day: '2026-12-08', trips: 1, cash: 50 }] });
  check('their share of Uber’s Monday wire is their daily payout, and a day with no payout row in a wired week is paid, valued from the trips',
    close(out.places.bank.parts.uber, 122.5) && out.places.bank.unstated_paid_days === 1 && /share/.test(out.places.bank.uber_share_note));
  const unwired = assembleDriver({ from: '2026-12-08', to: '2026-12-09', today: '2026-12-10',
    uberDays: [{ fleet: 'ecosine', day: '2026-12-09', fares: 80, fee: -20, cash: 0, tips: 0, salik: 0, payout: 0, payout_rows: 0 }],
    card: { absent: 'no Emirates ID is known for this driver, so no card payment can be placed on them' }, wireDays: new Map(), cashDays: [] });
  check('before its Monday, the same day is owed', close(unwired.places.owed_platforms.uber_unstated, 60));
  check('card not known: In the bank is AT LEAST, with the reason (finding 4)', unwired.places.bank.at_least === true
    && /Emirates ID/.test(unwired.places.bank.at_least_reason || ''));
  const nobolt = assembleDriver({ from: '2026-12-08', to: '2026-12-09', today: '2026-12-24',
    others: [{ platform: 'bolt', fleet: 'egari', day: '2026-12-08', fares: 100, off: 0, cash: 10 }],
    commission: { bolt: { measured: false }, yango: { measured: true } }, wireDays: new Map(), cashDays: [] });
  check('Bolt unmeasured: owed and unexplained are absent WITH that reason, not "nothing waiting" (finding 6)',
    nobolt.places.owed_platforms.value === null && /not measured/.test(nobolt.places.owed_platforms.absent_reason || '')
    && nobolt.places.unexplained.value === null && /not measured/.test(nobolt.places.unexplained.absent_reason || ''));
  /* Finding 10: card is booked on its fare's own day, so a later day's card
     never covers an earlier day's cash. */
  const fifo = assembleDriver({ from: '2026-12-07', to: '2026-12-08', today: '2026-12-24',
    uberDays: [], card: { on_cash: 50, on_pos: 0, days: [{ day: '2026-12-08', on_cash: 50 }] },
    cashDays: [{ day: '2026-12-07', trips: 1, cash: 50 }, { day: '2026-12-08', trips: 1, cash: 50 }], wireDays: new Map() });
  check('the oldest open day is the day whose own cash is uncovered', fifo.places.driver.oldest_open_day === '2026-12-07',
    fifo.places.driver.oldest_open_day);
  check('cash with them: collected less what card paid', close(out.places.driver.value, 30) && out.places.driver.oldest_open_day === '2026-12-08');
  check('cash day by day runs to what they hold', out.days.length === 1 && close(out.days[0].with_driver, 30) && out.days[0].handed_in === null,
    JSON.stringify(out.days));
  check('balanced', close(out.check.unexplained, 0), JSON.stringify(out.check));
}

console.log('\n4b. tips and tolls flow into Earned and into what the platform owes');
{
  const base = { from: '2026-12-08', to: '2026-12-08', today: '2026-12-20', uberDays: [],
    others: [{ platform: 'yango', fleet: 'ecosine', day: '2026-12-08', fares: 60, off: 15, cash: 0 },
      { platform: 'bolt', fleet: 'egari', day: '2026-12-08', fares: 100, off: 30, cash: 0 }],
    commission: { bolt: { measured: true }, yango: { measured: true } }, wireDays: new Map([['bolt|egari|2026-12-14', 79]]) };
  const tt = { rows: [{ platform: 'yango', fleet: 'ecosine', day: '2026-12-08', tips: 3, tolls: 4.5 }, { platform: 'bolt', fleet: 'egari', day: '2026-12-08', tips: 5, tolls: 4 }],
    bolt: { priced: 1, in_feed: 1 }, yango: { held: true } };
  const a = assembleDriver({ ...base, tipsTolls: tt });
  const y = a.by_platform.find((b) => b.platform === 'yango');
  const b = a.by_platform.find((x) => x.platform === 'bolt');
  check('Yango: Earned = riders paid − commission + tips + tolls', close(y?.earned, 60 - 15 + 7.5) && close(y?.tips, 3) && close(y?.tolls, 4.5), JSON.stringify(y));
  check('Bolt: the tips and tolls ride the Monday wire into the bank', close(b?.earned, 79) && close(a.places.bank.parts.bolt, 79), JSON.stringify([b, a.places.bank.parts]));
  check('Yango’s owed carries its tips and tolls (it sends no record of paying)', close(a.places.owed_platforms.value, 52.5), a.places.owed_platforms.value);
  check('…and the statement closes to the fils', close(a.check.unexplained, 0), JSON.stringify(a.check));
  const none = assembleDriver({ ...base, tipsTolls: { rows: [], bolt: { priced: 1, in_feed: 0 }, yango: { held: false } } });
  check('nothing read: both lines absent with their reasons, Earned without them, still closing',
    none.by_platform.every((x) => x.tips === null && x.tips_tolls_absent_reason) && close(none.check.unexplained, 0), JSON.stringify(none.by_platform));
}

console.log('\n5. the routes, on the real tables');
{
  const db = new PGlite();
  await applySchema(db);
  const q = (t, p = []) => db.query(t, p).then((r) => r.rows);
  const { get, port } = await mountAll(db);
  const post = async (path, body) => {
    const r = await fetch(`http://127.0.0.1:${port}${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    const t = await r.text();
    try { return { status: r.status, body: JSON.parse(t) }; } catch { return { status: r.status, body: null, raw: t.slice(0, 160) }; }
  };
  await q(`INSERT INTO driver (id, full_name) VALUES (1, 'Sample Driver')`);
  await q(`INSERT INTO driver_platform_id (platform, external_id, driver_id, basis) VALUES ('uber', 'U-1', 1, 'human')`);
  const trip = (ext, price, fee, pay, cash = null) => q(
    `INSERT INTO trip (platform, fleet_id, external_id, driver_ext_id, driver_name, plate, requested_at, ended_at, status, price, payment_type, currency, raw)
     VALUES ('uber', 'ecosine', $1, 'U-1', 'Sample Driver', 'L1', '2026-12-08T10:00:00+04', '2026-12-08T10:20:00+04', 'completed', $2, $3, 'AED', $4::jsonb)`,
    [ext, price, pay, JSON.stringify({ uber_payments: { service_fee: fee, ...(cash != null ? { cash_collected: -cash } : {}) } })]);
  await trip('u-card', 100, -25, 'card');
  await trip('u-cash', 50, -12.5, 'cash', 50);
  await q(`INSERT INTO platform_account_day (platform, fleet_id, day, basis, opening_balance, closing_balance, bank_transferred, cash_collected, tips, taxes, refunds_expenses)
           VALUES ('uber', 'ecosine', '2026-12-08', 'statement', 0, 60.62, 0, -50, 0, -1.88, 0),
                  ('uber', 'ecosine', '2026-12-09', 'statement', 60.62, 60.62, 0, 0, 0, 0, 0)`);
  await q(`INSERT INTO platform_payout (platform, fleet_id, payout_ext_id, paid_on, amount, currency, period_start, period_end, method, source)
           VALUES ('uber', 'ecosine', 'ecosine:2026-12-14', '2026-12-14', 60.62, 'AED', '2026-12-07', '2026-12-13', 'bank', 'test')`);
  await q(`INSERT INTO driver_payout_day (platform, fleet_id, driver_ext_id, driver_name, day, period_start, period_end, period_days, earnings)
           VALUES ('uber', 'ecosine', 'U-1', 'Sample Driver', '2026-12-08', '2026-12-08', '2026-12-08', 1, 62.5)`);

  const w = (await get('/api/money/where?from=2026-12-08&to=2026-12-08')).body;
  const P = Object.fromEntries((w.places || []).map((p) => [p.key, p]));
  check('the fleet route answers', Array.isArray(w.places) && w.places.length === 6, JSON.stringify(w).slice(0, 300));
  check('riders paid and Uber’s fee read off the trips', close(w.top?.riders_paid, 150) && close(w.top?.by_platform?.[0]?.fee_parts?.service_fee, -37.5),
    JSON.stringify(w.top));
  check('earned: after the fee and the VAT on it', close(w.top?.earned, 110.62), w.top?.earned);
  check('the day is in the bank by Uber’s statement and the Monday wire', close(P.bank?.parts?.find((x) => x.key === 'uber')?.value, 60.62),
    JSON.stringify(P.bank?.parts));
  check('the cash trip is with the driver', close(P.drivers?.value, 50));
  check('the card machine is absent with the reason (the sheet was never read)', P.bank.parts.find((x) => x.key === 'card').value === null
    && /never been read/.test(P.bank.parts.find((x) => x.key === 'card').absent_reason), JSON.stringify(P.bank.parts));
  check('no hand-in recorded: absent with the reason', P.office.value === null && /no hand-in has ever been recorded/.test(P.office.absent_reason || ''));
  check('balanced', close(w.check?.unexplained, 0), JSON.stringify(w.check));
  check('the collect list names the driver, what they hold and since when',
    w.collect?.people?.length === 1 && close(w.collect.people[0].with_driver, 50) && w.collect.people[0].oldest_open_day === '2026-12-08',
    JSON.stringify(w.collect));
  /* THE INCOME STATEMENT (REV1): its Net Revenue IS Where the money is's
     figure — one function, so to the fils — and each cost line is a value or
     absent with the true reason.
     REVERSION: compute the top line a second way in the route and the first
     check fails the day the two drift; drop the salik line's reason and the
     Gross Profit check fails. */
  const is0 = (await get('/api/finance/income-statement?from=2026-12-08&to=2026-12-08')).body;
  check('Income Statement: Net Revenue is Where the money is’s figure, to the fils', is0.net_revenue != null && close(is0.net_revenue, w.top.earned)
    && close(is0.gross_revenue, w.top.riders_paid), JSON.stringify([is0.net_revenue, w.top.earned]));
  check('…by platform, with the same lines', is0.by_platform.length === w.top.by_platform.length
    && is0.by_platform.every((b, i) => close(b.net_revenue, w.top.by_platform[i].earned)), JSON.stringify(is0.by_platform).slice(0, 300));
  const L = (x, k) => x.cost_of_revenue.lines.find((l) => l.key === k);
  check('charging: absent while PowerDrive has sent nothing, with that reason', L(is0, 'charging').value === null && /no charging session/.test(L(is0, 'charging').absent_reason), JSON.stringify(L(is0, 'charging')));
  check('driver pay: absent while no salary is recorded, with that reason', L(is0, 'driver_pay').value === null && /no salary has ever been recorded/.test(L(is0, 'driver_pay').absent_reason));
  check('Salik paid: absent, not recorded in FleetMirror', L(is0, 'salik_paid').value === null && /not recorded in FleetMirror/.test(L(is0, 'salik_paid').absent_reason));
  check('Gross Profit: absent, naming every cost that is not measured — never Net Revenue passed off as profit',
    is0.gross_profit.value === null && /charging cost, driver pay and the Salik the fleet pays are not measured/.test(is0.gross_profit.absent_reason), JSON.stringify(is0.gross_profit));
  await q(`INSERT INTO charging_session (id, yc_user_id, started_at, kwh, cost_excl_vat, cost_incl_vat) VALUES
             ('cs-1', 'u1', '2026-12-08T09:00:00+04', 40, 20, 21), ('cs-2', 'u1', '2026-12-08T15:00:00+04', 0, 5, 5.25)`);
  const is1 = (await get('/api/finance/income-statement?from=2026-12-08&to=2026-12-08&_=1')).body;
  /* RD1 (the operator, 2026-12-25): "charging costs should include VAT and
     VAT gets paid to the govt" — the cost is the inclusive amount, the VAT
     part named beside it. REVERSION: value back to cost_excl_vat → fails. */
  check('charging: the sessions that delivered energy, INCLUDING VAT, as a cost, "at most" (not split by who paid)',
    close(L(is1, 'charging').value, -21) && close(L(is1, 'charging').excl_vat, -20) && close(L(is1, 'charging').vat, -1)
    && L(is1, 'charging').at_most === true
    && /not split by who paid/.test(L(is1, 'charging').note) && /including VAT/.test(L(is1, 'charging').note)
    && /AED 1\.00 VAT, paid to the government/.test(L(is1, 'charging').note), JSON.stringify(L(is1, 'charging')));
  check('…and the measured subtotal: Net Revenue after charging cost (with its VAT), "at least"', close(is1.after_charging?.value, is1.net_revenue - 21) && is1.after_charging.at_least,
    JSON.stringify(is1.after_charging));
  /* ONE SALARY IS NOT THE PAYROLL (2026-12-25). A second driver completes a
     booking the same day; only the first is paid. REVERSION: drop
     `incomplete` from readCostOfRevenue and the first two checks fail — the
     one salary reads as the day's whole driver pay. */
  await q(`INSERT INTO driver (id, full_name) VALUES (88, 'Unpaid Sample')`);
  await q(`INSERT INTO driver_platform_id (platform, external_id, driver_id, basis) VALUES ('yango', 'Y-88', 88, 'human')`);
  await q(`INSERT INTO trip (platform, external_id, fleet_id, driver_ext_id, driver_name, requested_at, status, payment_type)
           VALUES ('yango', 'y-unpaid', 'egari', 'Y-88', 'Unpaid Sample', '2026-12-08T10:00:00+04', 'completed', 'card')`);
  /* The pay is for that one day, written on it: a salary with no days of its
     own is for its month, and a day of it is not a figure (cost_statement.js
     payEntries, test/cost_book_review.test.mjs). */
  const pay = (person, name, amount) => q(`INSERT INTO driver_ledger (person_id, person_name, resolved_from, type_code, direction, book, amount, effective_on, period_start, period_end, entered_by, note)
     VALUES ($1, $2, 'human:ahsan', 'salary', -1, 'pay', $3, '2026-12-08', '2026-12-08', '2026-12-08', 'ahsan', 'salary for the test')`, [person, name, -amount]);
  await pay(1, 'Sample Driver', 300);
  const part = (await get('/api/finance/income-statement?from=2026-12-08&to=2026-12-08&_=2')).body;
  const dp = L(part, 'driver_pay');
  check('driver pay with one salary in and another driver unpaid: "at least", saying whose is missing by count',
    close(dp.value, -300) && dp.incomplete === true && dp.at_least === true && dp.recorded_for >= 1 && dp.drivers > dp.recorded_for
      && dp.note.includes(`pay is in for ${dp.recorded_for} of the ${dp.drivers} drivers who completed a booking`), JSON.stringify(dp));
  check('…and it still counts as missing for Gross Profit', part.gross_profit.value === null && part.cost_of_revenue.partial === true
    && /driver pay and the Salik the fleet pays are not fully measured/.test(part.gross_profit.absent_reason), JSON.stringify(part.gross_profit));
  const unpaid = await q(`SELECT DISTINCT p.driver_id AS id, d.full_name AS name FROM trip t JOIN driver_platform_id p ON p.platform = t.platform AND p.external_id = t.driver_ext_id
     JOIN driver d ON d.id = p.driver_id WHERE t.status = 'completed' AND p.driver_id <> 1
       AND t.requested_at >= '2026-12-08T00:00:00+04' AND t.requested_at < '2026-12-09T00:00:00+04'`);
  for (const u of unpaid) await pay(u.id, u.name, 100);
  const full = (await get('/api/finance/income-statement?from=2026-12-08&to=2026-12-08&_=3')).body;
  const fp = L(full, 'driver_pay');
  check('…every placed driver paid: only accounts placed on nobody are left to tick off',
    close(fp.value, -300 - 100 * unpaid.length) && fp.recorded_for === 1 + unpaid.length, JSON.stringify(fp));
  await q(`DELETE FROM trip WHERE external_id = 'y-unpaid'`);
  const isF = (await get('/api/finance/income-statement?from=2026-12-08&to=2026-12-08&fleet=ecosine')).body;
  check('a fleet filter: charging absent with the reason (sessions are placed on cars, not fleets)', L(isF, 'charging').value === null && /not yet on a fleet/.test(L(isF, 'charging').absent_reason));
  await q(`DELETE FROM charging_session`);

  const ff = (await get('/api/money/where?from=2026-12-08&to=2026-12-08&fleet=ecosine')).body;
  check('a fleet chip: the card is absent because it is placed on a person',
    /placed on a person/.test(ff.places?.find((p) => p.key === 'bank')?.parts?.find((x) => x.key === 'card')?.absent_reason || ''));

  /* REVIEW OF WTM1, finding 1: one person, Uber in ecosine (their busiest
     account that day) and Bolt in egari. The tiers' CTEs land the person-day's
     commission on the busiest account; this statement must put Bolt's
     commission on the Bolt trip's own fleet. REVERSION: key it on `cmo`'s
     owner account and egari's Bolt shows no commission. */
  await q(`INSERT INTO driver (id, full_name) VALUES (2, 'Twin Fleet')`);
  await q(`INSERT INTO driver_platform_id (platform, external_id, driver_id, basis) VALUES ('uber', 'U-2', 2, 'human'), ('bolt', 'B-2', 2, 'human')`);
  for (let i = 0; i < 3; i++) {
    await q(`INSERT INTO trip (platform, fleet_id, external_id, driver_ext_id, driver_name, plate, requested_at, ended_at, status, price, payment_type, currency, raw)
             VALUES ('uber', 'ecosine', $1, 'U-2', 'Twin Fleet', 'L3', $2::timestamptz, $2::timestamptz + interval '15 minutes', 'completed', 30, 'card', 'AED', '{"uber_payments":{"service_fee":-7.5}}'::jsonb)`,
    [`u2-${i}`, `2026-12-08T0${i + 1}:00:00+04`]);
  }
  await q(`INSERT INTO trip (platform, fleet_id, external_id, driver_ext_id, driver_name, plate, requested_at, ended_at, status, price, payment_type, currency)
           VALUES ('bolt', 'egari', 'b2-1', 'B-2', 'Twin Fleet', 'L4', '2026-12-08T09:00:00+04', '2026-12-08T09:20:00+04', 'completed', 100, 'in_app', 'AED')`);
  await q(`INSERT INTO bolt_fi_order (fleet_id, order_reference, created_at, status, ride_price, commission, net_earnings, disposition, trip_external_id, raw)
           VALUES ('egari', 'ord-b2-1', now(), 'finished', 95, 30, 70, 'enriched', 'b2-1', '{}'::jsonb)`);
  const eg = (await get('/api/money/where?from=2026-12-08&to=2026-12-08&fleet=egari')).body;
  const egBolt = (eg.top?.by_platform || []).find((b) => b.platform === 'bolt');
  check('Bolt’s commission lands on the Bolt trip’s fleet, not on the busiest account’s', close(egBolt?.fee, -30) && close(egBolt?.earned, 70),
    JSON.stringify(eg.top?.by_platform));
  const ec = (await get('/api/money/where?from=2026-12-08&to=2026-12-08&fleet=ecosine')).body;
  check('and the other fleet carries none of it', !(ec.top?.by_platform || []).some((b) => b.platform === 'bolt'), JSON.stringify(ec.top?.by_platform));
  const twin = (await get('/api/driver/money-statement?person=2&from=2026-12-08&to=2026-12-08')).body;
  const twinBolt = (twin.by_platform || []).find((b) => b.platform === 'bolt');
  check('the person’s own statement takes the same commission off', close(twinBolt?.fee, -30), JSON.stringify(twin.by_platform));

  /* TIPS AND TOLLS, EACH ITS OWN LINE, ON EVERY PLATFORM THAT FILES THEM
     (the operator, 2026-12-24). Bolt: the order's own tip and toll_fee,
     outside the price, credited to Bolt's balance — so they add to Earned
     and to what Bolt pays, and the check still closes.
     REVERSION: drop the Bolt tips query and the line reads 0 tips; drop
     addTipsTolls and the check stops closing by AED 9. */
  await q(`UPDATE trip SET raw = '{"fleet_integration":{"kind":"enriched"}}'::jsonb WHERE external_id = 'b2-1'`);
  await q(`UPDATE bolt_fi_order SET raw = '{"order_price":{"ride_price":95,"tip":5,"toll_fee":4}}'::jsonb WHERE order_reference = 'ord-b2-1'`);
  const tt = (await get('/api/driver/money-statement?person=2&from=2026-12-08&to=2026-12-08')).body;
  const ttBolt = (tt.by_platform || []).find((b) => b.platform === 'bolt');
  check('Bolt: tips and tolls are two lines, read off the order', close(ttBolt?.tips, 5) && close(ttBolt?.tolls, 4), JSON.stringify(ttBolt));
  check('…they are part of Earned', close(ttBolt?.earned, 70 + 9), ttBolt?.earned);
  check('…and the statement still balances', close(tt.check?.unexplained, twin.check?.unexplained), `${twin.check?.unexplained} → ${tt.check?.unexplained}`);
  const ttUber = (tt.by_platform || []).find((b) => b.platform === 'uber');
  check('Uber: tips and tolls apart too (here noughts the statement measured, or at least with the reason)',
    ttUber && 'tips' in ttUber && 'tolls' in ttUber && (ttUber.tips_tolls_at_least_reason == null || /daily statement/.test(ttUber.tips_tolls_at_least_reason)), JSON.stringify(ttUber));
  const egTT = (await get('/api/money/where?from=2026-12-08&to=2026-12-08&fleet=egari')).body;
  const egTTBolt = (egTT.top?.by_platform || []).find((b) => b.platform === 'bolt');
  check('the fleet page carries the same Bolt tips and tolls, and balances', close(egTTBolt?.tips, 5) && close(egTTBolt?.tolls, 4)
    && close(egTT.check?.unexplained, eg.check?.unexplained), JSON.stringify([egTTBolt, egTT.check]));
  /* A Bolt trip not in Bolt's order feed (Ecosine's orders are refused to
     this client): its tip and toll are not read, and the line says so. */
  await q(`INSERT INTO trip (platform, fleet_id, external_id, driver_ext_id, driver_name, plate, requested_at, ended_at, status, price, payment_type, currency)
           VALUES ('bolt', 'ecosine', 'b2-2', 'B-2', 'Twin Fleet', 'L4', '2026-12-08T11:00:00+04', '2026-12-08T11:20:00+04', 'completed', 40, 'in_app', 'AED')`);
  const tt2 = (await get('/api/driver/money-statement?person=2&from=2026-12-08&to=2026-12-08')).body;
  const tt2Bolt = (tt2.by_platform || []).find((b) => b.platform === 'bolt');
  check('a Bolt trip outside the order feed makes tips and tolls "at least", with how many and why',
    close(tt2Bolt?.tips, 5) && /1 of 2 Bolt trips are not among the orders Bolt sends us/.test(tt2Bolt?.tips_tolls_at_least_reason || ''), JSON.stringify(tt2Bolt));
  await q(`DELETE FROM trip WHERE external_id = 'b2-2'`);
  /* Yango: the ledger's tip and card_toll_road, per driver profile. */
  await q(`INSERT INTO driver (id, full_name) VALUES (3, 'Yango Driver')`);
  await q(`INSERT INTO driver_platform_id (platform, external_id, driver_id, basis) VALUES ('yango', 'Y-3', 3, 'human')`);
  await q(`INSERT INTO trip (platform, fleet_id, external_id, driver_ext_id, driver_name, plate, requested_at, ended_at, status, price, payment_type, currency)
           VALUES ('yango', 'ecosine', 'y3-1', 'Y-3', 'Yango Driver', 'L6', '2026-12-08T13:00:00+04', '2026-12-08T13:20:00+04', 'completed', 60, 'card', 'AED')`);
  const y0 = (await get('/api/driver/money-statement?person=3&from=2026-12-08&to=2026-12-08')).body;
  const y0Line = (y0.by_platform || []).find((b) => b.platform === 'yango');
  check('Yango with no ledger collected for the dates: tips and tolls absent, with the reason, not AED 0.00',
    y0Line && y0Line.tips === null && y0Line.tolls === null && /Yango’s ledger/.test(y0Line.tips_tolls_absent_reason || ''), JSON.stringify(y0Line));
  await q(`INSERT INTO ledger_entry (platform, external_id, fleet_id, driver_ext_id, event_at, category, amount)
           VALUES ('yango', 'yt-1', 'ecosine', 'Y-3', '2026-12-08T13:30:00+04', 'tip', 3),
                  ('yango', 'yt-2', 'ecosine', 'Y-3', '2026-12-08T13:30:00+04', 'card_toll_road', 4.5),
                  ('yango', 'yt-3', 'ecosine', 'Y-OTHER', '2026-12-08T14:00:00+04', 'tip', 99)`);
  const y1 = (await get('/api/driver/money-statement?person=3&from=2026-12-08&to=2026-12-08')).body;
  const y1Line = (y1.by_platform || []).find((b) => b.platform === 'yango');
  check('Yango: this driver’s tips and card tolls from the ledger, another driver’s left out', close(y1Line?.tips, 3) && close(y1Line?.tolls, 4.5),
    JSON.stringify(y1Line));
  check('…measured even where Yango’s commission is not (Earned then absent with that reason, never a guess)',
    y1Line?.earned === null && /not measured/.test(y1Line?.absent_reason || ''), JSON.stringify(y1Line));
  await q(`DELETE FROM ledger_entry WHERE platform = 'yango'`);
  await q(`DELETE FROM trip WHERE external_id = 'y3-1'`);
  await q(`UPDATE bolt_fi_order SET raw = '{}'::jsonb WHERE order_reference = 'ord-b2-1'`);

  const wl0 = (await get('/api/money/where?from=2026-12-08&to=2026-12-08')).body;
  await q(`INSERT INTO driver_ledger (person_id, person_name, resolved_from, type_code, direction, book, amount, effective_on, entered_by, note, receipt_sha)
           VALUES (1, 'Sample Driver', 'human:ahsan', 'cash_advance', 1, 'advance', 500, '2026-12-08', 'ahsan', 'n', NULL),
                  (1, 'Sample Driver', 'human:ahsan', 'cash_deposit', -1, 'cash', -150, '2026-12-08', 'ahsan', 'n', NULL)`);
  const withLedger = (await get('/api/driver/money-statement?person=1&from=2026-12-08&to=2026-12-08')).body;
  check('the driver statement: cash collected + advanced − handed in = with the driver (the operator’s cash-taken rule)',
    close(withLedger.places?.driver?.value, 50 + 500 - 150) && close(withLedger.places?.office?.handed_in, 150)
    && close(withLedger.cash_advanced, 500), JSON.stringify(withLedger.places?.driver));
  /* This made-up payout is the fares less the fee and the cash, with no VAT in
     it; his share of the VAT Uber filed for the fleet that day is 1.17, and it
     is the whole of what is left. */
  const VAT = 1.17;
  check('and it still balances, the advance added to what was earned: only the VAT this payout leaves out is over', close(withLedger.check?.unexplained, -VAT)
    && close(withLedger.places.unexplained.reasons.reduce((a, r) => a + r.amount, 0), -VAT), JSON.stringify(withLedger.check));
  check('cash day by day carries the advance and the hand-in on their day',
    close(withLedger.days?.[0]?.advanced, 500) && close(withLedger.days?.[0]?.handed_in, 150) && close(withLedger.days?.[0]?.with_driver, 400),
    JSON.stringify(withLedger.days));
  const wl = (await get('/api/money/where?from=2026-12-08&to=2026-12-08')).body;
  const wlD = wl.places.find((p) => p.key === 'drivers');
  check('the fleet: the same advance and hand-in move With drivers and With the office',
    close(wlD.value, 50 + 500 - 150) && close(wl.places.find((p) => p.key === 'office').value, 150), JSON.stringify(wlD));
  check('and recording them leaves Unexplained exactly where it was', close(wl.check?.unexplained, wl0.check?.unexplained),
    `${wl0.check?.unexplained} → ${wl.check?.unexplained}`);
  /* A REPAYMENT nets the advance (review of 2026-12-24): money given back is
     not with the driver, and must not be asked for again.
     REVERSION: sum cash_advance alone and these fail. */
  await q(`INSERT INTO driver_ledger (person_id, person_name, resolved_from, type_code, direction, book, amount, settles_via, effective_on, entered_by, note, receipt_sha)
           VALUES (1, 'Sample Driver', 'human:ahsan', 'repayment', -1, 'advance', -200, 'cash', '2026-12-08', 'ahsan', 'n', NULL)`);
  const rp = (await get('/api/driver/money-statement?person=1&from=2026-12-08&to=2026-12-08')).body;
  const rpW = (await get('/api/money/where?from=2026-12-08&to=2026-12-08')).body;
  const rpC = (rpW.collect?.people || []).find((x) => x.person_id === '1');
  check('a repayment comes off what the driver holds, on the Money tab, the fleet page and the cash list',
    close(rp.places?.driver?.value, 50 + 500 - 150 - 200) && close(rpW.places.find((x) => x.key === 'drivers').value, 50 + 500 - 150 - 200)
    && close(rpC?.with_driver, 200), JSON.stringify([rp.places?.driver?.value, rpC]));
  check('…and both still balance', close(rp.check?.unexplained, -VAT) && close(rpW.check?.unexplained, wl0.check?.unexplained));
  /* CASH HE KEPT AS AN ADVANCE was earned and is on his advance now: it leaves
     Cash held and the check line says so (review of 2026-12-28).
     REVERSION: drop `- kept` from either unexplained and this fails. */
  await q(`INSERT INTO driver_ledger (person_id, person_name, resolved_from, type_code, direction, book, amount, settles_via, effective_on, entered_by, note, receipt_sha)
           VALUES (1, 'Sample Driver', 'human:ahsan', 'cash_advance', 1, 'advance', 40, 'cash_in_hand', '2026-12-08', 'ahsan', 'n', NULL)`);
  const kp = (await get('/api/driver/money-statement?person=1&from=2026-12-08&to=2026-12-08')).body;
  const kpW = (await get('/api/money/where?from=2026-12-08&to=2026-12-08')).body;
  check('cash kept as an advance leaves Cash held, and both statements still balance',
    close(kp.places?.driver?.value, 50 + 500 - 150 - 200 - 40) && close(kpW.places.find((x) => x.key === 'drivers').value, 50 + 500 - 150 - 200 - 40)
    && close(kp.check?.unexplained, -VAT) && close(kpW.check?.unexplained, wl0.check?.unexplained) && kpW.check.kept_as_advance === 40, JSON.stringify([kp.places?.driver, kp.check, kpW.check]));
  /* A person holding ONLY an advance is on the cash list, from its day. */
  await q(`INSERT INTO driver (id, full_name) VALUES (77, 'Advance Only')`);
  await q(`INSERT INTO driver_ledger (person_id, person_name, resolved_from, type_code, direction, book, amount, effective_on, entered_by, note, receipt_sha)
           VALUES (77, 'Advance Only', 'human:ahsan', 'cash_advance', 1, 'advance', 300, '2026-12-08', 'ahsan', 'n', NULL)`);
  const ao = ((await get('/api/money/where?from=2026-12-08&to=2026-12-08')).body.collect?.people || []).find((x) => x.person_id === '77');
  check('a driver holding only an advance is on the cash list, from the advance’s day', close(ao?.with_driver, 300) && ao?.oldest_open_day === '2026-12-08', JSON.stringify(ao));
  await q(`DELETE FROM driver_ledger WHERE person_id IN (1, 77)`);

  /* PHASE 2 — A HOTEL PAYMENT, recorded against the bookings it settles
     (sql/schema_v147.sql). Two bookings charged to a room. */
  for (const [ext, price] of [['h-1', 100], ['h-2', 50]]) {
    await q(`INSERT INTO trip (platform, fleet_id, external_id, driver_ext_id, driver_name, plate, requested_at, ended_at, status, price, payment_type, currency)
             VALUES ('hotel', 'ecosine', $1, 'H-1', 'Hotel Driver', 'L5', '2026-12-08T12:00:00+04', '2026-12-08T12:30:00+04', 'completed', $2, 'room-charge', 'AED')`, [ext, price]);
  }
  const owedOf = (w) => w.places.find((p) => p.key === 'owed_hotels').value;
  const h0 = (await get('/api/money/where?from=2026-12-08&to=2026-12-08')).body;
  check('two room-charge bookings are owed by hotels', close(owedOf(h0), 150), owedOf(h0));
  const h0Hotel = (h0.top?.by_platform || []).find((b) => b.platform === 'hotel');
  check('the hotel line: tips and tolls absent with the reason (its trip report has no such field), never AED 0.00',
    h0Hotel && h0Hotel.tips === null && h0Hotel.tolls === null && /no tip or toll field/.test(h0Hotel.tips_tolls_absent_reason || ''), JSON.stringify(h0Hotel));
  const recvBefore = (await get('/api/settlement/receivables?from=2026-12-08&to=2026-12-08')).body;
  check('…and Settlement › Receivables counts them outstanding before the payment', recvBefore.total_trips === 2, JSON.stringify(recvBefore).slice(0, 300));
  const hp = (body) => post('/api/money/hotel-payment', { settlement_class: 'on_account', covers_from: '2026-12-08', covers_to: '2026-12-08',
    paid_on: '2026-12-20', entered_by: 'ahsan', reference: 'INV-1', ...body });
  const wrong = await hp({ amount: 140 });
  check('a payment that does not match its bookings is refused, with both figures', wrong.status === 422
    && /come to AED 150\.00, and the payment says AED 140\.00/.test(JSON.stringify(wrong.body)), JSON.stringify(wrong.body));
  const dry = await hp({ amount: 150 });
  check('the dry run says what would happen', dry.status === 200 && dry.body.dry_run === true && /Would record a hotel payment of AED 150\.00/.test(dry.body.sentence),
    JSON.stringify(dry.body));
  check('…and records nothing', close(owedOf((await get('/api/money/where?from=2026-12-08&to=2026-12-08')).body), 150));
  const done = await hp({ amount: 150, dry_run: false });
  check('the save records it', done.status === 200 && done.body.dry_run === false && Number(done.body.id) > 0, JSON.stringify(done.body));
  const h1 = (await get('/api/money/where?from=2026-12-08&to=2026-12-08')).body;
  check('paid bookings leave Owed by hotels', close(owedOf(h1), 0), owedOf(h1));
  check('…and count In the bank as Hotel payments', close(h1.places.find((p) => p.key === 'bank').parts.find((x) => x.key === 'hotels')?.value, 150));
  check('…and the check is where it was', close(h1.check.unexplained, h0.check.unexplained), `${h0.check.unexplained} → ${h1.check.unexplained}`);
  const again = await hp({ amount: 150, dry_run: false });
  check('the same bookings cannot be settled twice', again.status === 422 && /nothing for this payment to settle/.test(JSON.stringify(again.body)));
  const recvAfter = (await get('/api/settlement/receivables?from=2026-12-08&to=2026-12-08')).body;
  check('Settlement › Receivables no longer counts the paid bookings outstanding', recvAfter.total_trips === 0
    && !/Nothing in this data records a receivable being settled/.test(JSON.stringify(recvAfter)), JSON.stringify(recvAfter).slice(0, 300));
  const badDay = await hp({ covers_to: '2026-02-30' });
  check('a date that is not on the calendar is refused, not a 500', badDay.status === 422 && /covers_to must be a real/.test(JSON.stringify(badDay.body)), JSON.stringify(badDay.body));
  const noAmt = await hp({ covers_from: '2026-12-01', dry_run: false });
  check('saving without the amount the check showed is refused', noAmt.status === 422 && /needs the amount/.test(JSON.stringify(noAmt.body)), JSON.stringify(noAmt.body));
  const nobody = await hp({ entered_by: 'stranger' });
  check('a recorder the ledger does not know is refused', nobody.status === 422 && /not one of the people who may record money/.test(JSON.stringify(nobody.body)));

  const d = (await get('/api/driver/money-statement?person=1&from=2026-12-08&to=2026-12-08')).body;
  check('the driver route answers over the person’s accounts', d.person_id === 1 && d.accounts?.length === 1, JSON.stringify(d).slice(0, 300));
  /* 2026-12-25: 112.50 until then, the fares less the fee alone. The Drivers
     page took his share of the VAT off and said 111.33 (test/net_split.test.mjs). */
  check('their Net Revenue: fares less Uber’s fee and his share of the VAT on it', close(d.earned, 112.5 - VAT)
    && close(d.by_platform[0].fee_parts.vat_on_fee, -VAT) && close(d.by_platform[0].fee_parts.service_fee, -37.5), JSON.stringify(d.by_platform));
  check('their share of the wire: Uber’s daily payout for them', close(d.places?.bank?.parts?.uber, 62.5), JSON.stringify(d.places?.bank));
  check('and balanced, but for that VAT', close(d.check?.unexplained, -VAT), JSON.stringify(d.check));
  const none = (await get('/api/driver/money-statement?person=99&from=2026-12-08&to=2026-12-08')).body;
  check('a person with no account: absent with the reason, not an empty statement', /no account is held/.test(none.absent_reason || ''));
  const byAcct = (await get('/api/driver/money-statement?id=U-1&from=2026-12-08&to=2026-12-08')).body;
  check('addressed by an account, like every driver route', byAcct.person_id === 1 && close(byAcct.earned, 112.5 - VAT), JSON.stringify(byAcct).slice(0, 160));
  check('or by a person address', (await get('/api/driver/money-statement?id=p1&from=2026-12-08&to=2026-12-08')).body.person_id === 1);
  await q(`INSERT INTO trip (platform, fleet_id, external_id, driver_ext_id, driver_name, plate, requested_at, ended_at, status, price, payment_type, currency)
           VALUES ('uber', 'ecosine', 'u-loose', 'U-LOOSE', 'Loose Account', 'L2', '2026-12-08T11:00:00+04', '2026-12-08T11:20:00+04', 'completed', 40, 'card', 'AED')`);
  const loose = await get('/api/driver/money-statement?id=U-LOOSE&from=2026-12-08&to=2026-12-08');
  check('an account with trips but on no person: answered, with the reason', loose.status === 200 && /not placed on a person yet/.test(loose.body.absent_reason || ''), JSON.stringify(loose.body));
  check('an id nothing has seen is refused, not answered with zeros', (await get('/api/driver/money-statement?id=no-such-person')).status === 404);
  const bad = await get('/api/driver/money-statement?person=abc');
  check('a malformed person is refused, not widened to everyone', bad.status === 400);
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
