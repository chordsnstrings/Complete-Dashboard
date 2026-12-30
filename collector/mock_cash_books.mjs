/* CASH HELD, RECEIVABLES, THE ADVANCE BOOK AND THE PAYROLL, MADE UP — for the
   mock server (mockapi.mjs) and the browser suites.
   ─────────────────────────────────────────────────────────────────────
   The figures are worked out by the product's own functions (holdings and
   cashHeldAnswer in api/cash_held.js, exposureOf in api/driver_accounts.js),
   so a fixture cannot add up differently from the real answer. The people are
   the mock's own sample people; the hotels are made up. */
import { holdings, cashHeldAnswer } from './api/cash_held.js';
import { exposureOf, overLimit, EXPOSURE_DAYS, CASH_DAYS } from './api/driver_accounts.js';
import { RECEIVABLE_GROUPS, NO_HOTEL_NAME } from './api/receivables.js';
import { dubaiDay } from './api/window.js';

const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const add = (d, n) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const gap = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);
const sum = (xs, k) => r2(xs.reduce((a, x) => a + (Number(x[k]) || 0), 0));
const HELD_NAMES = ['Driver A', 'Driver B', 'Driver C', 'Driver D', 'Driver E', 'Driver F', 'Driver G', 'Driver H'];

/** The one cash answer over [from, to], for eight sample drivers. */
export function mockHeld(from, to, { today = dubaiDay(Date.now()), staleDays = 3 } = {}) {
  const people = new Map(); const cardDays = new Map();
  HELD_NAMES.forEach((name, i) => {
    const id = String(9001 + i);
    const day = [add(from, Math.min(i, 5)), to].sort()[0];
    people.set(id, { name, fleet_id: i % 3 ? 'ecosine' : 'egari', platforms: new Set(i % 2 ? ['uber'] : ['bolt', 'uber']),
      days: [{ day, cash: 2400 - 210 * i, trips: 40 - 3 * i }] });
    cardDays.set(id, new Map([[day, 120 + 10 * i]]));
  });
  const list = holdings({ from, to, asOf: to < today ? to : today, people, entries: [], counts: new Map(), cardDays });
  const held = { from, to, filtered: false, people: list, unplaced_cash: 140, unvalued_trips: 2, counted: 0, earliest_count: null,
    handins_ever: false, advances_ever: false, value: r2(sum(list, 'with_driver') + 140), filtered_reason: null,
    build: { opening: null, collected: r2(sum(list, 'collected') + 140), advanced: 0, paid_by_card: sum(list, 'paid_by_card'), handed_in: 0, before_window: 0 } };
  return { held, answer: cashHeldAnswer(held, { card: { absent: null }, unmatched: 670, staleDays }) };
}

const HOTELS = [['h-palm', 'Palm Grand', 6200], ['h-marina', 'Marina Bay', 2150.5], [null, '', 9100]];
const STAFF = [['drv-0', 'Driver 1', 1860], ['drv-1', 'Driver 2', 420.25]];
const PAID = 1200;

function mockReceivables(query) {
  const today = dubaiDay(Date.now());
  const row = (cls, id, name, owed, i) => {
    const old = [104, 41, 170, 12, 66][i];
    const oldest = add(today, -old);
    const ageing = old > 90 ? [r2(owed * 0.4), r2(owed * 0.3), r2(owed * 0.2), 0] : old > 60 ? [r2(owed / 2), 0, 0, 0] : old > 30 ? [r2(owed / 2), 0, 0, 0] : [0, 0, 0, 0];
    const last = old > 90 ? 3 : old > 60 ? 2 : old > 30 ? 1 : 0;
    ageing[last] = r2(owed - ageing.reduce((a, x) => a + x, 0));
    const got = i === 0 ? PAID : 0;
    return { settlement_class: cls, label: RECEIVABLE_GROUPS[cls].billed_to,
      counterparty: name || 'Hotel not named on the booking', named: !!name, name_absent_reason: name ? null : NO_HOTEL_NAME,
      partner_id: cls === 'on_account' ? id : null, driver_ext_id: cls === 'salary' ? id : null, driver_ids: cls === 'salary' ? [id] : [], driver_accounts: 1,
      trips: 20 + i, priced_trips: 20 + i, owing_trips: 20 + i, billed: r2(owed + got), received: got, amount: owed,
      oldest: `${oldest}T08:00:00.000Z`, newest: `${add(today, -1)}T08:00:00.000Z`, oldest_on: oldest, age_days: old, ageing };
  };
  const rows = [...HOTELS.map(([id, n, a], i) => row('on_account', id, n, a, i)), ...STAFF.map(([id, n, a], i) => row('salary', id, n, a, i + 3))]
    .sort((a, b) => (a.settlement_class < b.settlement_class ? -1 : a.settlement_class > b.settlement_class ? 1 : b.amount - a.amount));
  const dated = query.from || query.to || query.days || query.period;
  const to = query.to || today; const from = query.from || add(to, -29);
  const groups = Object.entries(RECEIVABLE_GROUPS).map(([key, g]) => {
    const mine = rows.filter((x) => x.settlement_class === key);
    const old = mine.map((x) => x.oldest_on).sort()[0];
    return { key, label: g.label, balance: sum(mine, 'amount'), bookings: sum(mine, 'owing_trips'), debtors: mine.filter((x) => x.named).length,
      unnamed: mine.some((x) => !x.named), received: key === 'on_account' ? PAID : 0, payments: key === 'on_account' ? 1 : 0,
      last_received_on: key === 'on_account' ? add(today, -20) : null, no_fare_bookings: 0, oldest_on: old, oldest_days: gap(old, today),
      ageing: [0, 1, 2, 3].map((i) => r2(mine.reduce((a, x) => a + x.ageing[i], 0))),
      new_billed: dated ? sum(mine, 'amount') / 4 : null, new_bookings: dated ? mine.length * 5 : null, new_still_owed: dated ? sum(mine, 'amount') / 4 : null };
  });
  const oldest = groups.map((g) => g.oldest_on).sort()[0];
  const L = [['0–30 days', 0, 30], ['31–60 days', 31, 60], ['61–90 days', 61, 90], ['Over 90 days', 91, null]];
  /* A debtor's bookings spread over the ages he owes in, the rest in his
     oldest, so the four ages hold the bookings of the balance as the real
     answer's do: this page read 35 + 21 + 21 + 14 under "110 bookings". */
  const tripsIn = (x, i) => { const at = [0, 1, 2, 3].filter((k) => x.ageing[k] > 0); return !at.includes(i) ? 0 : i === at.at(-1) ? x.owing_trips - 4 * (at.length - 1) : 4; };
  const zero = { ...row('salary', 'drv-2', 'Driver 3', 0, 3), amount: 0, trips: 4, priced_trips: 4, owing_trips: 0, oldest_on: null, age_days: null, ageing: [0, 0, 0, 0], billed: 0 };
  return { as_of: today, total: sum(rows, 'amount'), total_absent_reason: null, total_trips: sum(rows, 'owing_trips'), priced_trips: sum(rows, 'priced_trips') + 4,
    no_fare_trips: 0, counterparties: rows.length, oldest_on: oldest, oldest_days: gap(oldest, today), ages_over_all_time: true,
    received: { total: PAID, payments: 1, last_on: add(today, -20), list: [{ id: 1, grp: 'on_account', paid_on: add(today, -20), covers_from: add(today, -80),
      covers_to: add(today, -50), reference: 'TT-0001', entered_by: 'ahsan', payment: PAID, amount: PAID, bookings: 9 }] },
    window: dated ? { from, to, new_billed: sum(groups, 'new_billed'), new_bookings: sum(groups, 'new_bookings'), still_owed: sum(groups, 'new_still_owed') } : null,
    groups, rows, nothing_owed: [zero],
    ageing: { as_at: today, note: 'By the date of the ride. A booking leaves this list when a hotel payment recorded under Record settles it.',
      total_trips: sum(rows, 'owing_trips'), buckets: L.map(([label, a, b], i) => ({ label, from_days: a, to_days: b,
        trips: rows.reduce((s, x) => s + tripsIn(x, i), 0), counterparties: rows.filter((x) => x.ageing[i] > 0).length, amount: r2(rows.reduce((s, x) => s + x.ageing[i], 0)) })) },
    shown: rows.length, truncated: false };
}

/** What the advance book and the payroll say about the mock's own people. */
export function mockAdvanceBook(people, limit) {
  const today = dubaiDay(Date.now());
  const cash = mockHeld(add(today, -(CASH_DAYS - 1)), today);
  const rows = people.map((p, i) => {
    const has = i < 2;
    const held = cash.held.people[i] || null;
    const row = { person_id: p.person_id, name: p.name, ext_id: p.ext_id, link_platform: p.platform, fleet_id: i % 2 ? 'egari' : 'ecosine',
      last_trip: add(today, -i), category: 'company', subcategory: i % 2 ? 'commissioned' : 'fixed_salary', same_name: 0,
      entries: has ? 3 - i : 0, last_entry_on: has ? add(today, -10 * (i + 1)) : null,
      advances: has ? 2740 - 2560 * i : null, deductions: has ? 300 * i : null, repayments: has ? 1000 - 1000 * i : null, written_off: has ? 0 : null,
      net_owed: has ? (i ? 480 : 1740) : null,
      cash_held: held ? held.with_driver : 0, fares_held: held ? held.with_driver : 0, holding_since: held?.oldest_open_day || null, days_held: held?.days_held ?? null,
      cash_start: held ? { on: held.start_on, basis: held.start_basis } : null, last_hand_in: null,
      net_revenue: i === 4 ? null : 21400 - 3300 * i, net_revenue_absent_reason: i === 4 ? 'no completed trip in these dates' : null, earning_days: i === 4 ? 0 : 61 - i };
    const x = exposureOf(row);
    return { ...row, exposure_pct: x.pct, exposure_absent_reason: x.absent_reason,
      status: !limit ? 'no_limit' : x.pct == null ? 'not_measured' : x.pct > limit.pct ? 'over' : 'within' };
  });
  const rec = rows.filter((r) => r.entries);
  return { as_of: today, period: { from: add(today, -(EXPOSURE_DAYS - 1)), to: today, days: EXPOSURE_DAYS },
    limit, limit_absent_reason: limit ? null : 'Not set yet, so nobody is judged against it', rows, not_listed: 3,
    summary: { recorded: rec.length, entries: sum(rec, 'entries'), net_owed: rec.length ? sum(rec, 'net_owed') : null,
      net_owed_absent_reason: rec.length ? null : 'No advance or deduction has been recorded for any driver yet',
      advances: sum(rec, 'advances'), deductions: sum(rec, 'deductions'), repayments: sum(rec, 'repayments'), written_off: 0,
      measured: rows.filter((r) => r.exposure_pct != null).length, over: limit ? overLimit(rows, limit.pct).length : null },
    cash: { ...cash.answer, listed: sum(rows, 'cash_held') } };
}

function mockPayroll(people, month) {
  const today = dubaiDay(Date.now());
  const m = /^\d{4}-\d{2}$/.test(String(month || '')) ? month : today.slice(0, 7);
  const from = `${m}-01`;
  const end = add(new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5, 7)), 1)).toISOString().slice(0, 10), -1);
  const last = add(from, -1).slice(0, 7);
  const rows = people.map((p, i) => {
    const paid = i === 0 ? 3500 : null; const rev = i === 4 ? null : 9100 - 1300 * i;
    return { person_id: p.person_id, name: p.name, ext_id: p.ext_id, link_platform: p.platform, fleet_id: i % 2 ? 'egari' : 'ecosine',
      last_trip: add(today, -i), category: 'company', subcategory: i % 2 ? 'commissioned' : 'fixed_salary', same_name: 0,
      salary: paid, salary_entries: paid ? 1 : 0, entered_by: paid ? 'ahsan' : null, entered_on: paid ? add(from, 1) : null, last_salary: i < 2 ? 3400 : null,
      net_revenue: rev, net_revenue_absent_reason: rev == null ? 'no completed trip in this month' : null, salary_pct: paid ? r2(paid / rev * 100) : null };
  });
  const paid = rows.filter((r) => r.salary != null);
  return { month: m, from, to: end < today ? end : today, month_over: end <= today, last_month: last, rows,
    not_listed: { cancelled: 2, no_trip_since: `${last}-01`, no_trip: 11 },
    summary: { recorded: paid.length, total: paid.length ? sum(paid, 'salary') : null, last_recorded: 2, last_total: 6800, net_revenue: sum(rows, 'net_revenue'),
      salary_pct: paid.length ? r2(sum(paid, 'salary') / sum(paid, 'net_revenue') * 100) : null, salary_pct_over: paid.length, ever: 3, first_month: last } };
}

export function mountCashBookMocks(app, { people, limit }) {
  app.get('/api/money/cash-held', (req, r) => {
    const today = dubaiDay(Date.now());
    const to = req.query.to && req.query.to < today ? req.query.to : today;
    const from = req.query.from || add(to, -29);
    const { held, answer } = mockHeld(from, to, { today, staleDays: Number(req.query.stale_days) || 3 });
    const rows = held.people.map((x, i) => ({ ...x, statement_cash: i === 3 ? null : r2(x.collected * 0.9),
      plates: i ? ['L10001'] : ['L10001', 'L10002'], last_cash_trip: `${x.oldest_open_day || to}T12:00:00.000Z`, no_amount: i === 1 ? 2 : 0, taken: null }));
    r.json({ ...answer, note: null, trips: { total: sum(rows, 'cash_trips'), no_amount: 2, no_amount_by: { uber: 2 } },
      statement_cash: sum(rows, 'statement_cash'), statement_drivers: 7, running_week: [],
      with_supervisors: { amount: 840, trips: 6 }, people: rows });
  });
  app.get('/api/settlement/receivables', (req, r) => r.json(mockReceivables(req.query)));
  /* ?person_id= is one driver's row, whatever is recorded, with the build of
     his own cash and his own reasons (api/driver_accounts.js). */
  app.get('/api/ledger/advance-book', (req, r) => {
    const d = mockAdvanceBook(people, limit); const id = Number(req.query.person_id) || null;
    if (!id) return r.json(d);
    const rows = d.rows.filter((x) => x.person_id === id)
      .map((x) => ({ ...x, cash_build: { opening: null, collected: x.cash_held, advanced: 0, paid_by_card: 0, handed_in: 0, from_before: 0 } }));
    /* The driver whose money statement mockapi.mjs answers (p401): the same
       cash, so his two panels say one thing. */
    if (id === 401 && !rows.length) {
      /* Counted from the same days as statementOf (mockapi.mjs): this month to
         today. A typed 3,265 was right on the 25th only. */
      const n = Number(String(d.as_of).slice(8, 10)); const collected = 120 * n + 60 * Math.ceil(n / 3); const card = 25 * n;
      const held = collected + 500 - card - 150;
      const net = 30100; const row = { person_id: 401, name: 'Ahmed Tarig Mohamed', entries: 0, advances: null, deductions: null, repayments: null, written_off: null, net_owed: null,
        cash_held: held, fares_held: held - 500, holding_since: add(d.as_of, -24), days_held: 24, cash_start: { on: add(d.as_of, -29), basis: 'window' }, last_hand_in: null,
        net_revenue: net, net_revenue_absent_reason: null, earning_days: 26, cash_build: { opening: null, collected, advanced: 500, paid_by_card: card, handed_in: 150, from_before: 0 } };
      rows.push({ ...row, exposure_pct: exposureOf(row).pct, exposure_absent_reason: null, status: limit ? 'within' : 'no_limit' });
    }
    return r.json({ ...d, rows, cash: { ...d.cash, value: rows[0]?.cash_held || 0, holders: rows[0]?.cash_held ? 1 : 0, listed: sum(rows, 'cash_held') } });
  });
  app.get('/api/ledger/payroll', (req, r) => r.json(mockPayroll(people, req.query.month)));
  app.get('/api/ledger/import/history', (_, r) => {
    const today = dubaiDay(Date.now());
    r.json({ imports: [{ batch: 'b-0001', rows: 12, standing: 12, drivers: 12, entered_by: 'ahsan', imported_at: `${add(today, -9)}T07:30:00.000Z`,
      first_day: add(today, -40), last_day: add(today, -40), amount: 18250.75, types: ['cash_opening', 'opening_balance'] }], absent_reason: null });
  });
}
