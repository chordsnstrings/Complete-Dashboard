/* WHAT IS STILL TO DO, AND WHOSE JOB IT IS: collected from every page that has
   a list of its own.
   ───────────────────────────────────────────────────────────────────────
   docs/RUN-PLAN.md, To do. Tried on a practice copy, 2026-12-28, as each role:
   86 card numbers with no driver, 586 doubtful tolls, 105 cars off the road
   with no reason and 1,776 hotel rides on no invoice each stood on their own
   page, and nothing told anybody to open it. The HR officer's phone opened on
   "Active Drivers: 0".

   NOTHING IS COUNTED HERE THAT A PAGE COUNTS. Each source asks the reading its
   own page is drawn from, so the figure on the list and the figure on the page
   it opens cannot differ. Where that reading is a function of its own, it is
   called (papersDue, rosterView, hotelBook, cashHeld, authHealth). Where it
   lives inside a page's address, the address's own handler is asked, on an app
   that serves nobody (pageReader; the cost book does the same, costHands). Only
   what is a plain count of open rows is a query here.

   ONE SOURCE THAT FAILS IS SAID AND HIDES NOTHING. Each has its own time limit,
   and all of them together have one: the ones not reached are named. "Nothing
   is waiting" is only true when every source answered, so the answer carries
   how many were asked and which did not.

   NO NAME, NO PHONE, NO AMOUNT OF ONE PERSON is in any line. The same lines go
   out by e-mail (src/todo_email.js) and are shown to every signed-in reader
   whose job they are, whatever else he may see.

   Runs in the API (api/todo_routes.js) and in the collector (the e-mails).
   Measured on the practice copy (771,853 trips, 6 GB), 2026-12-28, 31 sources,
   four at a time: 853 ms the first time, 541 ms the second. The dearest are the
   cash drivers hold (457 to 712), what is missing from a month (352 to 417) and
   the logins (169 to 227); every other is under 150. */
import * as people from './people_todo.js';
import * as hr from './hr_todo.js';
import * as leaver from './leaver_todo.js';
import * as pay from './pay_todo.js';
import * as cash from './cash_todo.js';
import * as shift from './shift_todo.js';
import { freeCars } from './shift_plan.js';
import { lateNow } from './late_own.js';
import * as desk from './desk_todo.js';
import * as cashStop from './cash_stop.js';
import * as cashTaken from './cash_taken_routes.js';
import * as cars from './cars_todo.js';
import * as upkeep from './upkeep_todo.js';
import { costRoutes } from './cost_routes.js';
import { garageRoutes } from './garage_routes.js';
import { accidentRoutes } from './accident_routes.js';
import { cardRoutes } from './card_routes.js';
import { chargingRoutes } from './charging_routes.js';
import { unbookedRoutes } from './unbooked_routes.js';
import { WAITING, COUNTED, UNDONE } from './cost_statement.js';
import { PAY_WAITS } from './supplier_book.js';
import { closedMonths, monthName } from './period_lock.js';
import { papersDue } from './papers.js';
import { rosterView } from './hr_roster.js';
import { hotelBook } from './hotel_invoices.js';
import { cashHeld } from './cash_held.js';
import { authHealth } from './auth_routes.js';
import { expiringTokens } from './alerts.js';
import { dubaiSpanSql } from './window.js';
import { ROLE } from './public/access_model.js';
import { KINDS } from './public/todo_words.js';
import { sourceStates } from './public/source_health.js';
import * as access from './access_todo.js';
import { CADENCE as BY_HAND } from '../src/sources/ledger.js';
import { dubaiIso } from '../src/util.js';

/* The eleven parts that hand in their own (docs/RUN-PLAN.md). The label is what a
   reader is told when that part does not answer. */
export const PARTS = Object.freeze([
  ['people', people, 'Joining, leave and drivers’ papers'], ['hr', hr, 'Papers of drivers and staff'], ['leaver', leaver, 'Leaving drivers'],
  ['pay', pay, 'Pay'], ['cash', cash, 'The office cash box'], ['cash-taken', cashTaken, 'Cash Operations took from drivers'], ['cash-stop', cashStop, 'Uber cash trips to block'], ['shift', shift, 'The shift plan'], ['desk', desk, 'Complaints and texts'],
  ['cars', cars, 'Cars that joined or left'], ['upkeep', upkeep, 'Service and spare parts'], ['access', access, 'Who has access'],
]);
/** Older than this, the HR export no longer says who works here. */
export const HR_DAYS = 30;
/** How far back a booking with no driver is still worth asking about. */
export const NO_DRIVER_DAYS = 30;
/** A platform login that ends within this many days. */
export const LOGIN_DAYS = 3;
export const LIMIT_MS = 4000; export const ALL_MS = 12000; const AT_ONCE = 4;

const DAY = 864e5;
const plus = (d, n) => new Date(Date.parse(`${d}T12:00:00Z`) + n * DAY).toISOString().slice(0, 10);
const between = (a, b) => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / DAY);
const N = (n) => Number(n).toLocaleString('en-US');
/** "1 car is", "3 cars are": the noun and its verb together. */
export const say = (n, one, more) => `${N(n)} ${Number(n) === 1 ? one : more}`;
const minDay = (list) => list.filter(Boolean).map((d) => (d instanceof Date ? dubaiIso(d) : String(d).slice(0, 10))).sort()[0] || null;
const dxb = (c) => `to_char(${c} AT TIME ZONE 'Asia/Dubai', 'YYYY-MM-DD')`;
const some = (list, max = 3) => { const l = [...new Set(list.filter(Boolean))]; return l.length > max ? `${l.slice(0, max - 1).join(', ')} and ${l.length - max + 1} more kinds` : l.length > 1 ? `${l.slice(0, -1).join(', ')} and ${l.at(-1)}` : l[0] || ''; };

/** The handlers of the pages this list stands on, on an app that serves nobody.
    One set for each database handle: mounting again would only repeat it. */
const readers = new WeakMap();
export function pageReader(q) {
  if (readers.has(q)) return readers.get(q);
  const map = new Map();
  const app = new Proxy({}, { get: (_t, verb) => (path, ...h) => { if (verb === 'get' && typeof path === 'string') map.set(path, h.at(-1)); } });
  for (const mount of [costRoutes, garageRoutes, accidentRoutes, cardRoutes, chargingRoutes, unbookedRoutes]) mount(app, { q, wrap: (fn) => fn, tx: async () => { throw new Error('nothing is saved from the to-do list'); } });
  const ask = (path, query = {}) => new Promise((ok, bad) => {
    let code = 200;
    const res = { set: () => res, status: (c) => { code = c; return res; }, json: (x) => (code >= 400 ? bad(new Error(x?.error || x?.detail || `answered ${code}`)) : ok(x)) };
    const fn = map.get(path); if (!fn) { bad(new Error(`${path} is not there`)); return; }
    Promise.resolve().then(() => fn({ query, params: {}, headers: {}, body: {}, get: () => undefined }, res, bad)).catch(bad);
  });
  readers.set(q, ask); return ask;
}

const PROVIDER = { uber: 'Uber', bolt: 'Bolt', yango: 'Yango', hotel: 'the hotel channel', fms: 'the FMS trackers', cabman: 'the CABMAN trackers', charging: 'charging', yourcharge: 'charging', tesla: 'Tesla' };
const FIN = ['FIN']; const SECOND = ['MGT', 'FIN', 'OWN'];
/* One list a page keeps by month: one line, and a way into each month of it. */
const byMonth = (rows) => ({ count: rows.reduce((a, r) => a + r.n, 0), oldest: minDay(rows.map((r) => r.d)), ask: rows[0] ? { month: `${rows[0].month}-01` } : null,
  split: rows.length > 1 ? rows.map((r) => ({ text: monthName(`${r.month}-01`), count: r.n, ask: { month: `${r.month}-01` } })) : null });
const secondText = (n, one, more) => `${say(n, one, more)} for a second person`;

/* Each: what a reader is told when it does not answer, and the reading. `c` is
   { q, ask, today, month (the last finished one), fleet, now }. A source gives a
   list; a line with a count of 0 is left out by clean(). */
export const SOURCES = Object.freeze([
  ['cost_missing', 'What is missing from last month', async ({ ask, fleet, today, month }) => {
    const d = await ask('/api/costs/missing', { month, ...(fleet ? { fleet } : {}) }); const name = monthName(month); const out = [];
    /* What waits for a second person has its own line below, whatever its month. */
    const open = [...d.gross, ...d.operating].filter((i) => i.owner !== 'A second person' && i.kind !== 'not_finished');
    const mine = open.filter((i) => !i.by_app); const app = open.filter((i) => i.by_app);
    const due = minDay(mine.map((i) => i.due));
    const from = [...new Set(mine.map((i) => i.owner).filter((o) => o && o !== 'Finance'))];
    if (mine.length) out.push({ key: 'cost_missing', kind: due && due < today ? 'late' : due === today ? 'today' : 'waiting', count: mine.length, owners: FIN, href: ['missing'], ask: { month }, due, oldest: null,
      text: `${say(mine.length, 'cost', 'costs')} of ${name} ${mine.length === 1 ? 'is' : 'are'} not recorded: ${some(mine.map((i) => i.label))}.${from.length ? ` Ask ${some(from)} for what is theirs.` : ''}` });
    if (app.length) out.push({ key: 'cost_missing_app', kind: 'waiting', count: app.length, owners: ['CON'], href: ['sources'], due: null, oldest: null, text: `${say(app.length, 'cost', 'costs')} of ${name} that the app reads by itself ${app.length === 1 ? 'has' : 'have'} not come in: ${some(app.map((i) => i.label))}.` });
    if (d.can_close) out.push({ key: 'month_open', kind: 'waiting', count: 1, owners: FIN, href: ['month-close', month.slice(0, 7)], due: null, oldest: plus(d.month, 31).slice(0, 8) + '01', text: `Nothing is missing from ${name} any more, so the month can be closed.` });
    return out;
  }],
  ['second_costs', 'Costs, suppliers and statements that wait for a second person', async ({ q, fleet }) => {
    const rows = await q(`SELECT 'cost' AS k, count(*)::int AS n, min(${dxb('e.entered_at')}) AS d FROM cost_entry e WHERE ${WAITING('e')} AND ($1::text IS NULL OR e.fleet_id = $1)
      UNION ALL SELECT 'payment', count(*)::int, min(${dxb('p.entered_at')}) FROM supplier_payment p WHERE ${PAY_WAITS('p')}
      UNION ALL SELECT 'statement', count(*)::int, min(${dxb('i.loaded_at')}) FROM statement_import i WHERE i.kind = 'salik' AND i.status = 'waiting' AND ($1::text IS NULL OR i.fleet_id = $1)`, [fleet]);
    const of = (k) => rows.find((r) => r.k === k); const line = (k, key, href, one, more) => ({ key, kind: 'waiting', count: of(k).n, owners: SECOND, href, due: null, oldest: of(k).d, text: `${secondText(of(k).n, one, more)}. ${of(k).n === 1 ? 'It is' : 'They are'} in no total until then.` });
    return [line('cost', 'second_cost', ['record-cost'], 'cost waits', 'costs wait'), line('payment', 'second_payment', ['suppliers'], 'payment to a supplier waits', 'payments to suppliers wait'), line('statement', 'second_statement', ['salik-statement'], 'Salik statement waits', 'Salik statements wait')];
  }],
  ['second_cars', 'Car prices and sales that wait for a second person', async ({ q, fleet }) => {
    const rows = await q(`SELECT 'price' AS k, count(*)::int AS n, min(${dxb('h.entered_at')}) AS d FROM car_holding h WHERE h.needs_second AND h.approved_at IS NULL AND h.undone_at IS NULL AND ($1::text IS NULL OR h.fleet_id = $1)
      UNION ALL SELECT 'sale', count(*)::int, min(${dxb('x.entered_at')}) FROM car_end x WHERE x.needs_second AND x.approved_at IS NULL AND x.undone_at IS NULL AND ($1::text IS NULL OR x.fleet_id = $1)`, [fleet]);
    const p = rows.find((r) => r.k === 'price'); const s = rows.find((r) => r.k === 'sale');
    return [{ key: 'second_price', kind: 'waiting', count: p.n, owners: SECOND, href: ['record-car'], due: null, oldest: p.d, text: `${secondText(p.n, 'car price waits', 'car prices wait')}.` },
      { key: 'second_sale', kind: 'waiting', count: s.n, owners: SECOND, href: ['record-car'], due: null, oldest: s.d, text: `${secondText(s.n, 'car sale waits', 'car sales wait')}.` }];
  }],
  ['second_pay', 'Pay rules, contracts and final payments that wait for a second person', async ({ q }) => {
    const open = (t, by, at, more = '') => `SELECT '${t}' AS k, count(*)::int AS n, min(${dxb(`x.${at}`)}) AS d FROM ${t} x WHERE x.approved_at IS NULL AND x.refused_at IS NULL${more}`;
    const rows = await q([open('pay_rule_version', '', 'prepared_at'), open('work_rule', '', 'set_at'), open('pay_person_term', '', 'entered_at'), open('work_fact', '', 'entered_at'), open('service_payment', '', 'entered_at', ' AND x.undone_at IS NULL')].join(' UNION ALL '));
    const line = (t, key, owners, href, one, more, tail) => { const r = rows.find((x) => x.k === t); return { key, kind: 'waiting', count: r.n, owners, href, due: null, oldest: r.d, text: `${say(r.n, one, more)} ${tail}.` }; };
    return [line('pay_rule_version', 'second_pay_rules', ['OWN'], ['pay-rules', 'change'], 'change of the pay rules waits', 'changes of the pay rules wait', 'for an Owner'),
      line('work_rule', 'second_work_rules', ['OWN'], ['end-of-service', 'rules'], 'end-of-service number waits', 'end-of-service numbers wait', 'for an Owner'),
      line('pay_person_term', 'second_terms', ['MGT', 'FIN'], ['pay-rules', 'people'], 'hotel salary or advance waits', 'hotel salaries or advances wait', 'for a second person'),
      line('work_fact', 'second_contracts', ['MGT', 'FIN'], ['contracts'], 'joining date, wage or account waits', 'joining dates, wages or accounts wait', 'for a second person'),
      line('service_payment', 'second_service', ['MGT', 'FIN'], ['end-of-service', 'left'], 'final payment waits', 'final payments wait', 'for a second person')];
  }],
  ['second_month', 'Months somebody asked to close', async ({ q }) => (await q(`SELECT to_char(month, 'YYYY-MM-DD') AS month, ${dxb('asked_at')} AS d FROM period_close_ask WHERE ended_as IS NULL ORDER BY month`))
    .map((r) => ({ key: `second_month_${r.month.slice(0, 7)}`, kind: 'waiting', count: 1, owners: ['FIN', 'OWN'], href: ['month-close', r.month.slice(0, 7)], due: null, oldest: r.d, text: `${monthName(r.month)} waits for a second person to close it.` }))],
  ['second_changes', 'Merges and imports that wait for a second person', async ({ q }) => {
    const rows = await q(`SELECT kind, count(*)::int AS n, min(${dxb('prepared_at')}) AS d FROM access_proposal WHERE status = 'open' GROUP BY kind`);
    const [f] = await q(`SELECT count(*)::int AS n, min(${dxb('proposed_at')}) AS d FROM fleet_change WHERE status = 'pending'`);
    const of = (re) => { const l = rows.filter((r) => re.test(r.kind)); return { n: l.reduce((a, r) => a + r.n, 0), d: minDay(l.map((r) => r.d)) }; };
    const merge = of(/person\/merge/); const sheet = of(/import\/commit/); const other = rows.filter((r) => !/person\/merge|import\/commit/.test(r.kind)); const o = { n: other.reduce((a, r) => a + r.n, 0), d: minDay(other.map((r) => r.d)) };
    return [{ key: 'second_merge', kind: 'waiting', count: merge.n, owners: ['OWN'], href: ['approvals'], due: null, oldest: merge.d, text: `${secondText(merge.n, 'merge of two driver records waits', 'merges of driver records wait')}.` },
      { key: 'second_sheet', kind: 'waiting', count: sheet.n, owners: FIN, href: ['approvals'], due: null, oldest: sheet.d, text: `${secondText(sheet.n, 'imported cash sheet waits', 'imported cash sheets wait')}.` },
      { key: 'second_other', kind: 'waiting', count: o.n, owners: ['OWN'], href: ['approvals'], due: null, oldest: o.d, text: `${secondText(o.n, 'other change waits', 'other changes wait')}.` },
      { key: 'second_fleet', kind: 'waiting', count: f.n, owners: ['OWN'], href: ['fleet-names'], due: null, oldest: f.d, text: `${say(f.n, 'change of a fleet waits', 'changes of a fleet wait')} for an Owner.` }];
  }],
  ['shares', 'Costs a driver was asked to pay a part of', async ({ q, fleet }) => {
    /* The same rows What is missing lists for a month (api/cost_routes.js), by month. */
    const rows = await q(`SELECT to_char(e.book_from, 'YYYY-MM') AS month, count(*)::int AS n, min(${dxb('e.entered_at')}) AS d FROM cost_share s JOIN cost_entry e ON e.id = s.entry_id
       WHERE s.bearer = 'driver' AND s.decision IS NULL AND e.reverses_id IS NULL AND ${COUNTED('e')} AND NOT ${UNDONE('e')} AND ($1::text IS NULL OR e.fleet_id = $1) GROUP BY 1 ORDER BY 1`, [fleet]);
    const shut = new Set((await closedMonths(q)).map((x) => x.month.slice(0, 7)));
    const n = byMonth(rows.filter((r) => !shut.has(r.month)));
    return [{ ...n, key: 'shares', kind: 'waiting', owners: FIN, href: ['missing'], due: null, text: `${say(n.count, 'cost waits', 'costs wait')} for somebody to decide: the driver pays a part, or the company pays it all.` }];
  }],
  ['papers', 'Papers of the cars', async ({ q, fleet, today }) => {
    const d = await papersDue(q, { fleet, today }); const stop = d.cars.filter((c) => !c.may_work);
    const soon = d.cars.filter((c) => c.may_work && Object.values(c.papers).some((p) => p.state === 'soon' && !p.exception));
    const ends = (list, state, fits = () => true) => minDay(list.flatMap((c) => Object.values(c.papers).filter((p) => p.state === state && !p.exception && p.to && fits(p.to)).map((p) => p.to)));
    return [{ key: 'papers_cars_out', kind: 'late', count: stop.length, owners: ['OPS', 'SAF'], href: ['compliance'], due: null, oldest: ends(stop, 'expired', (d) => d < today), text: `${say(stop.length, 'car', 'cars')} may not work today: a paper has run out.` },
      { key: 'papers_cars_soon', kind: 'expiring', count: soon.length, owners: ['OPS', 'SAF'], href: ['compliance'], due: ends(soon, 'soon'), oldest: null, text: `${say(soon.length, 'car has', 'cars have')} a paper that runs out within ${d.warn_days} days.` }];
  }],
  ['papers_drivers', 'Papers of the drivers and HR’s own list', async ({ q, today, fleet }) => {
    const v = await rosterView(q, { today, fleet });
    if (!v.latest) return [{ key: 'hr_export_none', kind: 'late', count: 1, owners: ['HRO'], href: ['hr-roster'], due: null, oldest: null, text: 'No list of employees from HR was ever loaded, so nobody can see whose papers run out.' }];
    const on = v.people.filter((p) => p.on_list); const has = (p, ...s) => Object.values(p.documents).filter((x) => s.includes(x.status));
    const out = on.filter((p) => has(p, 'expired').length); const soon = on.filter((p) => !has(p, 'expired').length && has(p, 'd30', 'd45').length);
    const age = between(String(v.latest.export_date).slice(0, 10), today); const day = (p, ...s) => minDay(has(p, ...s).map((x) => x.expires));
    return [{ key: 'papers_drivers_out', kind: 'late', count: out.length, owners: ['HRO'], href: ['hr-roster'], due: null, oldest: minDay(out.map((p) => day(p, 'expired'))), text: `${say(out.length, 'person on HR’s list has', 'people on HR’s list have')} a paper that has run out.` },
      { key: 'papers_drivers_soon', kind: 'expiring', count: soon.length, owners: ['HRO'], href: ['hr-roster'], due: minDay(soon.map((p) => day(p, 'd30', 'd45'))), oldest: null, text: `${say(soon.length, 'person on HR’s list has', 'people on HR’s list have')} a paper that runs out within 45 days.` },
      { key: 'hr_export_old', kind: 'late', count: age > HR_DAYS ? 1 : 0, owners: ['HRO'], href: ['hr-roster'], due: plus(String(v.latest.export_date).slice(0, 10), HR_DAYS), oldest: String(v.latest.export_date).slice(0, 10), text: `HR’s list of employees is ${say(age, 'day', 'days')} old. Load a new one.` }];
  }],
  ['unauthorized', 'Unauthorized trips', async ({ ask, fleet, today }) => {
    const d = await ask('/api/unbooked/cases', fleet ? { fleet } : {}); if (!d.started) return [];
    const c = d.counts; const own = ['SAF', 'OPS']; const oldest = c.oldest_days == null ? null : plus(today, -c.oldest_days);
    const line = (key, tab, n, late, one, more, days) => ({ key, kind: late ? 'late' : 'waiting', count: n, owners: own, href: ['to-review', tab], due: null, oldest, text: `${say(n, one, more)}${late ? `, ${N(late)} of them for more than ${say(days, 'day', 'days')}` : ''}.` });
    return [line('unauthorized_review', 'review', c.review, c.review_late, 'unauthorized trip waits for a first look', 'unauthorized trips wait for a first look', d.rules.review_days),
      line('unauthorized_answer', 'waiting', c.waiting, c.waiting_late, 'unauthorized trip has no answer from the driver yet', 'unauthorized trips have no answer from the driver yet', d.rules.answer_days),
      line('unauthorized_decide', 'decide', c.decide, c.decide_late, 'answered unauthorized trip waits for a decision', 'answered unauthorized trips wait for a decision', d.rules.decide_days)];
  }],
  ['tolls', 'Doubtful Salik crossings', async ({ q, fleet }) => {
    const rows = await q(`SELECT to_char(w.crossed_day, 'YYYY-MM') AS month, count(*)::int AS n, to_char(min(w.crossed_day), 'YYYY-MM-DD') AS d FROM toll_whose w WHERE w.state = 'doubtful' AND ($1::text IS NULL OR w.fleet_id = $1) GROUP BY 1 ORDER BY 1`, [fleet]);
    const shut = new Set((await closedMonths(q)).map((x) => x.month.slice(0, 7)));
    const n = byMonth(rows.filter((r) => !shut.has(r.month)));
    return [{ ...n, key: 'tolls', kind: 'waiting', owners: FIN, href: ['salik', 'doubtful'], due: null, text: `${say(n.count, 'Salik crossing is', 'Salik crossings are')} doubtful: two drivers could have had the car. Say whose ${n.count === 1 ? 'it is' : 'they are'}.` }];
  }],
  ['fines', 'Traffic fines', async ({ q, fleet, today }) => {
    const [r] = await q(`SELECT count(*) FILTER (WHERE f.person_id IS NULL)::int AS nobody, count(*) FILTER (WHERE f.person_id IS NOT NULL)::int AS open, count(*) FILTER (WHERE f.pay_before < $2::date)::int AS late,
          min(${dxb('f.at')}) FILTER (WHERE f.person_id IS NULL) AS d1, min(${dxb('f.at')}) FILTER (WHERE f.person_id IS NOT NULL) AS d2, to_char(min(f.pay_before) FILTER (WHERE f.person_id IS NULL), 'YYYY-MM-DD') AS p1, to_char(min(f.pay_before) FILTER (WHERE f.person_id IS NOT NULL), 'YYYY-MM-DD') AS p2
        FROM fine_notice f WHERE f.withdrawn_at IS NULL AND f.decision IS NULL AND ($1::text IS NULL OR f.fleet_id = $1)`, [fleet, today]);
    const kind = (d) => (d && d < today ? 'late' : d === today ? 'today' : 'waiting');
    return [{ key: 'fines_nobody', kind: kind(r.p1), count: r.nobody, owners: FIN, href: ['fine'], due: r.p1, oldest: r.d1, text: `${say(r.nobody, 'traffic fine has', 'traffic fines have')} no driver.` },
      { key: 'fines_open', kind: kind(r.p2), count: r.open, owners: FIN, href: ['fine'], due: r.p2, oldest: r.d2, text: `${say(r.open, 'traffic fine waits', 'traffic fines wait')} for a decision: the driver or the company pays.` }];
  }],
  ['cards', 'Card payments with no driver', async ({ ask }) => {
    const { totals: t, rows } = await ask('/api/card/review');
    return [{ key: 'cards', kind: 'waiting', count: t.ids, owners: ['CLK', 'FIN'], href: ['deposits'], due: null, oldest: minDay(rows.map((r) => r.first_day)), text: `${say(t.payments, 'card payment is', 'card payments are')} on ${say(t.ids, 'Emirates ID that belongs', 'Emirates IDs that belong')} to no driver we know. Say whose ${t.ids === 1 ? 'it is' : 'they are'}, so the cash of that day is right.` }];
  }],
  ['wallets', 'Charging wallets with no driver', async ({ ask }) => {
    const d = await ask('/api/charging/review'); const n = new Set([...d.review, ...d.unplaced].map((r) => r.yc_user_id)).size;
    return [{ key: 'wallets', kind: 'waiting', count: n, owners: ['HRO', 'FIN'], href: ['charging'], href_for: { HRO: ['same-person'] }, due: null, oldest: null, text: `${say(n, 'charging wallet has', 'charging wallets have')} no driver yet, so what ${n === 1 ? 'it' : 'they'} charged is against nobody.` }];
  }],
  ['off_road', 'Cars off the road', async ({ ask, fleet, today }) => {
    const d = await ask('/api/garage/off-road', fleet ? { fleet } : {}); const own = ['OPS', 'TEC'];
    /* Late back is counted from the Garage page's own list: Off the road leaves a
       car out that made a trip while its visit was still open. */
    const none = d.rows.filter((r) => r.why === 'no_reason'); const late = (await ask('/api/garage/visits', { state: 'open', ...(fleet ? { fleet } : {}) })).rows.filter((v) => !v.voided && v.days_late > 0);
    return [{ key: 'garage_late', kind: 'late', count: late.length, owners: own, href: ['garage'], due: minDay(late.map((v) => v.expected_back)), oldest: minDay(late.map((v) => v.in_at)), text: `${say(late.length, 'car is', 'cars are')} still at a garage past the day ${late.length === 1 ? 'it was' : 'they were'} expected back.` },
      { key: 'off_road_no_reason', kind: 'waiting', count: none.length, owners: own, href: ['off-road'], due: null, oldest: minDay(none.map((r) => r.since)), text: `${say(none.length, 'car is', 'cars are')} not working and nobody has said why.` }];
  }],
  ['accidents', 'Accidents and insurers', async ({ ask, fleet, today }) => {
    const d = await ask('/api/accidents', fleet ? { fleet } : {}); const own = ['OPS', 'TEC']; const with1 = (...codes) => d.rows.filter((r) => (r.todo || []).some((t) => codes.includes(t.code)));
    const quiet = with1('answer', 'chase'); const open = with1('driver', 'report', 'paper', 'fault', 'visit', 'claim', 'send'); const ask1 = with1('ask', 'decide', 'give_back');
    const line = (key, kind, list, owners, one, more) => ({ key, kind, count: list.length, owners, href: ['accidents'], due: null, oldest: minDay(list.map((r) => r.on_day || r.in_at)), text: `${say(list.length, one, more)}.` });
    return [line('insurer_quiet', 'late', quiet, own, `insurer has not answered or paid for more than ${d.quiet_days} days`, `claims: the insurer has not answered or paid for more than ${d.quiet_days} days`),
      line('accidents_open', 'waiting', open, own, 'accident record is not complete', 'accident records are not complete'),
      line('accidents_share', 'waiting', ask1, FIN, 'accident waits for somebody to say whether the driver pays a part', 'accidents wait for somebody to say whether the driver pays a part'),
      line('accidents_none', 'waiting', d.visits_without || [], own, 'garage visit after an accident has no accident record', 'garage visits after an accident have no accident record')];
  }],
  ['questions', 'Drivers’ questions', async ({ q, today }) => {
    const [r] = await q(`SELECT count(*)::int AS n, count(*) FILTER (WHERE coalesce(p.answer_by, x.answer_by) < $1::date)::int AS late, to_char(min(coalesce(p.answer_by, x.answer_by)), 'YYYY-MM-DD') AS due, min(${dxb('x.asked_at')}) AS d
        FROM driver_question x LEFT JOIN LATERAL (SELECT answer_by FROM driver_question_pass WHERE question_id = x.id ORDER BY id DESC LIMIT 1) p ON true WHERE x.answered_at IS NULL`, [today]);
    return [{ key: 'questions', kind: r.late ? 'late' : r.due === today ? 'today' : 'waiting', count: r.n, owners: FIN, href: ['driver-questions'], due: r.due, oldest: r.d, text: `${say(r.n, 'question from a driver waits', 'questions from drivers wait')} for an answer${r.late ? `, ${N(r.late)} past ${r.late === 1 ? 'its day' : 'their day'}` : ''}.` }];
  }],
  ['hotels', 'Hotel invoices', async ({ q, today }) => {
    const b = await hotelBook(q, today); const late = b.invoices.filter((i) => i.open && i.late_days > 0); const over = b.to_make.filter((m) => m.over); const rides = over.reduce((a, m) => a + m.bookings, 0);
    return [{ key: 'hotel_late', kind: 'late', count: late.length, owners: FIN, href: ['hotel-invoices'], due: minDay(late.map((i) => i.due_on)), oldest: minDay(late.map((i) => i.invoice_day)), text: `${say(late.length, 'hotel invoice is', 'hotel invoices are')} past the day the hotel should have paid.` },
      { key: 'hotel_no_invoice', kind: 'waiting', count: rides, owners: FIN, href: ['hotel-invoices'], due: null, oldest: minDay(over.map((m) => m.month)), text: `${say(rides, 'hotel ride', 'hotel rides')} of finished months ${rides === 1 ? 'is' : 'are'} on no invoice.` },
      { key: 'hotel_changed', kind: 'waiting', count: b.changed.length, owners: FIN, href: ['hotel-invoices'], due: null, oldest: null, text: `${say(b.changed.length, 'ride', 'rides')} on a sent hotel invoice changed ${b.changed.length === 1 ? 'its' : 'their'} price after it was sent.` }];
  }],
  ['cash_late', 'Cash that drivers still hold', async ({ q, today, fleet, cash }) => {
    /* The 30 days Cash hand-in opens on, so the two say one number. */
    const { answer: a } = await (fleet || !cash ? cashHeld(q, { from: plus(today, -29), to: today, fleet, today }) : cash());
    return [{ key: 'cash_late', kind: 'late', count: a.stale.drivers, owners: ['CLK', 'FIN'], href: ['deposits'], due: null, oldest: a.oldest?.on || null, text: `${say(a.stale.drivers, 'driver has', 'drivers have')} held cash for more than ${a.stale.days} days.` }];
  }],
  ['no_driver', 'Finished bookings with no driver', async ({ q, today, fleet }) => {
    const from = plus(today, 1 - NO_DRIVER_DAYS);
    const [r] = await q(`SELECT count(*)::int AS n, min(${dxb('requested_at')}) AS d FROM trip_norm WHERE ${dubaiSpanSql('requested_at')} AND is_booking AND outcome = 'completed' AND driver_ext_id IS NULL AND coalesce(btrim(driver_name), '') = '' AND ($3::text IS NULL OR fleet_id = $3)`, [from, today, fleet]);
    return [{ key: 'no_driver', kind: 'waiting', count: r.n, owners: ['OPS', 'DSP'], href: ['trips'], ask: { from, to: today, outcome: 'completed', named: 'none' }, due: null, oldest: r.d, text: `${say(r.n, 'finished booking', 'finished bookings')} of the last ${NO_DRIVER_DAYS} days ${r.n === 1 ? 'names' : 'name'} no driver, so ${r.n === 1 ? 'its fare is' : 'their fares are'} on nobody’s pay.` }];
  }],
  ['logins', 'Platform logins about to run out', async ({ now }) => {
    const list = expiringTokens().filter((t) => t.expires_at > +now && t.expires_at - +now <= LOGIN_DAYS * DAY);
    return [{ key: 'logins', kind: 'expiring', count: list.length, owners: ['CON', 'OWN'], href: ['settings'], due: list.length ? dubaiIso(new Date(Math.min(...list.map((t) => t.expires_at)))) : null, oldest: null, text: `${say(list.length, 'platform login runs out', 'platform logins run out')} within ${LOGIN_DAYS} days: ${some(list.map((t) => t.group))}. Save a new one before then.` }];
  }],
  ['stopped', 'Platforms that stopped sending', async ({ q, now }) => {
    /* Two readings: a login the platform refuses, and Collection health's own
       (source_health.js), which also sees a source whose runs all finish while
       nothing new arrives. The first alone said nothing about trackers silent
       for sixteen days on the practice copy. The runs are /api/status's rows. */
    const [h, runs, trips, telemetry] = await Promise.all([authHealth(q),
      q(`SELECT DISTINCT ON (source, mode, fleet_id) source, mode, fleet_id, status, rows_written, window_start, window_end, finished_at, error, chunks_total, chunks_failed, detail,
            max(finished_at) FILTER (WHERE rows_written > 0) OVER (PARTITION BY source, mode, fleet_id) AS last_wrote_at FROM collection_run ORDER BY source, mode, fleet_id, finished_at DESC`),
      q(`SELECT p.platform, (SELECT max(t.requested_at) FROM trip t WHERE t.platform = p.platform) AS to_ts FROM unnest(ARRAY['uber','bolt','yango','hotel','fms']) AS p(platform)`),
      q(`SELECT s.source, (SELECT max(t.polled_at) FROM telemetry_snapshot t WHERE t.source = s.source) AS last_poll FROM unnest(ARRAY['fms','cabman']) AS s(source)`)]);
    const failed = (d) => (typeof d === 'string' ? JSON.parse(d) : d || []).filter((c) => c.error);
    const down = sourceStates(runs.map((r) => ({ ...r, detail: undefined, cadence: r.source === 'ledger' ? BY_HAND : null, failed_windows: failed(r.detail) })), { trips, telemetry }, +now).filter((x) => x.state === 'down');
    const bad = (h.rows || []).filter((r) => ['stopped', 'at-risk'].includes(r.severity)).map((r) => r.provider); const name = (k, or) => PROVIDER[k] || or || k;
    const all = [...new Set([...bad.map((k) => name(k)), ...down.map((x) => name(x.source, x.label))])];
    return [{ key: 'stopped', kind: 'late', count: all.length, owners: ['CON', 'OWN'], href: ['sources'], due: null, oldest: minDay(down.map((x) => x.lastData && dubaiIso(new Date(x.lastData)))), text: `${say(all.length, 'source brings', 'sources bring')} nothing new in: ${some(all, 5)}.` }];
  }],
]);

/** One line as every reader gets it, or null when there is nothing to do.
    Anything a page could not draw is an error of the source, never a gap. */
export function clean(x, from) {
  if (!x || typeof x !== 'object') throw new Error('gave something that is not a line');
  const count = Number(x.count);
  if (!Number.isFinite(count)) throw new Error(`gave "${String(x.key)}" without a count`);
  if (count <= 0) return null;
  if (!KINDS.includes(x.kind)) throw new Error(`gave "${String(x.key)}" as neither late, for today, waiting nor running out`);
  const text = String(x.text || '').trim(); if (!x.key || text.length < 5) throw new Error('gave a line without words');
  const owners = [...new Set(x.owners || [])].filter((r) => ROLE[r]); if (!owners.length) throw new Error(`gave "${x.key}" without saying whose job it is`);
  const list = (h) => (Array.isArray(h) && h[0] ? h.slice(0, 3).map((p) => (p == null ? null : String(p))) : null);
  const day = (d) => (d instanceof Date ? dubaiIso(d) : /^\d{4}-\d{2}-\d{2}/.test(String(d || '')) ? String(d).slice(0, 10) : null);
  const split = (Array.isArray(x.split) ? x.split : []).map((p) => ({ text: String(p.text || ''), count: Number(p.count) || 0, href: list(p.href) || list(x.href), ask: p.ask || null })).filter((p) => p.text && p.count > 0);
  if (!list(x.href)) throw new Error(`gave "${x.key}" without the page it opens`);
  return { key: String(x.key), kind: x.kind, text, ...(x.note ? { note: String(x.note).slice(0, 120) } : {}), count, owners, href: list(x.href), ask: x.ask && typeof x.ask === 'object' ? x.ask : null, split: split.length > 1 ? split : null,
    href_for: x.href_for ? Object.fromEntries(Object.entries(x.href_for).filter(([r, h]) => ROLE[r] && list(h)).map(([r, h]) => [r, list(h)])) : null, due: day(x.due), oldest: day(x.oldest), from };
}

/* One matter under two names: the line here, and the keys of the part that says
   it from its own list. HR counts papers, those typed by hand among them; the
   line here counts people, from the export alone. The same for a driver's
   question, a fine, a card payment on nobody and a month waiting to be closed:
   seen when the nine parts were joined (2026-12-28), each stood here twice. */
const SAID_BETTER = [[/^papers_drivers_/, /^driver-papers/], [/^questions$/, /^question_/], [/^fines_nobody$/, /^fines-no-driver$/], [/^fines_open$/, /^fines-to-decide$/],
  [/^cards$/, /^cash:card/], [/^second_month_/, /^month_approve$/]];
const saidBy = (key, said) => SAID_BETTER.some(([mine, part]) => mine.test(key) && said.some((k) => part.test(k)));

/* WHAT IS TRUE FOR AN HOUR. My shift (todo.js) opens on these two, so the list
   on the page has them; the e-mail of 7:30 does not: "nine drivers are late" is
   wrong by the time it is read.
   A NOUGHT IS ONLY SAID WHERE EVERYBODY COULD BE LOOKED AT (review, 2026-12-30).
   With Uber's feed two hours behind, every driver past their start waits for it
   (api/late_own.js), the count is 0, and My shift said "nobody is past their own
   start". `unsure` throws the sentence that is true instead; the line is then
   among those that did not answer, with these words for its place. */
const unsure = (words) => { throw Object.assign(new Error(words), { say: words }); };
export const NOW = Object.freeze([
  ['late_now', 'Drivers late against their own start', async ({ q, fleet, now }) => {
    const d = await lateNow(q, { fleet, now }); const quiet = d.rows.filter((r) => !r.called).length;
    if (!d.count && d.waiting) unsure(`${say(d.waiting, 'driver', 'drivers')} past their start cannot be judged yet`);
    if (!d.count && !d.known) unsure('no driver\u2019s start time is known today');
    return [{ key: 'late_now', kind: 'late', count: d.count, owners: ['OPS', 'DSP'], href: ['online-time'], due: null, oldest: null, note: `${quiet ? `${N(quiet)} nobody has called yet` : 'all of them were called'}${d.waiting ? `, ${N(d.waiting)} more cannot be judged yet` : ''}`,
      text: `${say(d.count, 'driver is', 'drivers are')} past their own start and not seen yet${quiet ? `, and nobody has called ${quiet === d.count ? (d.count === 1 ? 'them' : 'any of them') : `${N(quiet)} of them`}` : ''}.${d.waiting ? ` ${say(d.waiting, 'more', 'more')} past their start cannot be judged yet.` : ''}` }];
  }],
  ['free_cars', 'Cars free now', async ({ q, fleet, today, now }) => {
    const d = await freeCars(q, { fleet, today, now }); if (d.behind) unsure(`not known: Uber\u2019s bookings are read up to ${d.behind}`);
    return [{ key: 'free_cars', kind: 'waiting', count: d.count, owners: ['OPS', 'DSP'], href: ['shift-plan'], ask: { cars: d.plan ? 'free' : 'idle' }, due: null, oldest: null, note: d.plan ? 'can go out, nobody on the plan today' : 'can go out, no driver since yesterday began',
      text: d.plan ? `${say(d.count, 'car', 'cars')} can go out today and ${d.count === 1 ? 'has' : 'have'} nobody on the plan.` : `${say(d.count, 'car', 'cars')} can go out and had no driver since yesterday began.` }];
  }],
]);

const limited = (work, ms) => new Promise((ok, bad) => {
  const t = setTimeout(() => bad(Object.assign(new Error('did not answer in time'), { slow: true })), ms);
  work.then((v) => { clearTimeout(t); ok(v); }, (e) => { clearTimeout(t); bad(e); });
});

/** Everything to do. { day, items, failed: [{ key, label, why, say }], asked, ms }.
    `why` is for the log; a reader is given the label. `say` stands on a line that
    answered and could not be sure: the reader's words for its place. */
export async function collectTodo(q, { now = new Date(), today = dubaiIso(now), fleet = null, sources = SOURCES, parts = PARTS, live = false, limitMs = LIMIT_MS, allMs = ALL_MS, times = null } = {}) {
  const t0 = Date.now(); const thisMonth = `${today.slice(0, 7)}-01`; const month = `${plus(thisMonth, -1).slice(0, 7)}-01`;
  /* The cash of the whole company, read once for the two lines that need it. */
  let held = null; const cash = () => (held = held || cashHeld(q, { from: plus(today, -29), to: today, today }));
  const c = { q, today, month, fleet, now, cash, get ask() { return pageReader(q); } };
  const jobs = [...parts.map(([key, m, label]) => ({ key, label, part: true, run: () => m.todoItems(q, { today, month: thisMonth, fleet, cash }) })), ...[...sources, ...(live ? NOW : [])].map(([key, label, run]) => ({ key, label, run: () => run(c) }))];
  const got = new Map(); const failed = []; let next = 0;
  const worker = async () => {
    for (;;) {
      const i = next; next += 1; if (i >= jobs.length) return; const j = jobs[i]; const left = allMs - (Date.now() - t0); const t = Date.now();
      if (left <= 0) { failed.push({ key: j.key, label: j.label, why: 'the list took too long before this was asked' }); continue; }
      try { got.set(j, (await limited(Promise.resolve().then(j.run), Math.min(limitMs, left)) || []).map((x) => clean(x, j.key)).filter(Boolean)); } catch (e) { failed.push({ key: j.key, label: j.label, why: String(e?.message || e).slice(0, 200), ...(e?.say ? { say: String(e.say) } : {}) }); }
      times?.push([j.key, Date.now() - t]);
    }
  };
  await Promise.all(Array.from({ length: AT_ONCE }, worker));
  /* A part that keeps its own list says it better than the general line here.
     The parts come first, and a line with the same key, or the same list opened
     for the same reason with the same count, is said once. */
  const said = jobs.filter((j) => j.part).flatMap((j) => got.get(j) || []).map((x) => x.key); const items = []; const seen = new Set(); const at = (x) => `${x.kind}|${x.href.join('/')}|${x.count}`;
  for (const j of jobs) for (const x of got.get(j) || []) {
    if (seen.has(x.key) || (!j.part && (seen.has(at(x)) || saidBy(x.key, said)))) continue;
    items.push(x); seen.add(x.key); if (j.part) seen.add(at(x));
  }
  items.sort((a, b) => KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind) || String(a.due || '9').localeCompare(String(b.due || '9')) || String(a.oldest || '9').localeCompare(String(b.oldest || '9')) || b.count - a.count);
  return { day: today, items, failed: failed.sort((a, b) => a.label.localeCompare(b.label)), asked: jobs.length, ms: Date.now() - t0 };
}

/** The lines that are these roles' job. The Owner's own come first on the page;
    the page shows him everybody else's too, by role. */
export const forRoles = (items, roles) => items.filter((x) => x.owners.some((r) => roles.includes(r)));
