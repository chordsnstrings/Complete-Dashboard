/* WHAT EACH CAR MADE, AND THAT THE CARS ADD UP TO THE COMPANY.
   ─────────────────────────────────────────────────────────────────────────
   docs/MASTER-PLAN.md Stage 7; docs/COMPANY-SYSTEM-PLAN.md 7.2 and 7.4;
   mockups new-car-file and new-profit-car, 2026-12-25.

   WHAT WAS WRONG. The car page held its charging cost in one panel and its
   fares in another and never took one from the other, and no page said what a
   car had made. The audit of 2026-12-25 put it as "the charging cost the page
   holds is never set against revenue, so there is no car P&L".

   THE STATEMENT OF ONE CAR
       Net Revenue            the fleet's own figure, split (api/net_split.js)
       less Charging          the sessions PowerDrive put on the car, with VAT
       less Salik             its crossings on the statement
       less Driver pay        the share of what its drivers were paid
     = Car Gross Profit
       less Lease, Loss of value, Insurance, Registration, Garage, Other
       less Card machine fees
     = Car Profit             before the driver employment and office costs,
                              which are never spread over cars

   NOTHING IS WORKED OUT A SECOND WAY. The company's lines come from
   costStatement and incomeStatement, the two functions the Income Statement
   itself is made of, and each car's part is read with the same SQL they add up
   (bookByPlateSql, garageByPlateSql, carOwnCosts). So for every line

       every car + plates not on the car list + not placed on any car
         = the company's line

   to the fils; whatever is left over has a line of its own that says why.

   EACH LINE OF A CAR IS ONE OF THREE THINGS, the rule of the Income Statement:
   a figure; a figure that is incomplete, with what is missing; or absent, with
   the reason. Car Gross Profit and Car Profit appear only when every line
   above them is complete. A car that charged nothing because nobody has read
   PowerDrive for those days is not a car that charged nothing.

   A CAR IS NOT A PLATE. Everything is joined by plate and day (src/car_file.js
   carOn), so a car that changed plate in the month has one statement, and a
   plate that moved to another car leaves each car its own days.

   GARAGE COSTS come from the garage's own lines and never also from the cost
   book, which refuses those kinds.

   NO PLATFORM FILTER. A cost belongs to a car, not to one platform, so this
   statement is always about every platform. A fleet filter chooses cars. */
import { dubaiToday } from '../src/card_notes.js';
import { ON_PERSON } from '../src/card_holder.js';
import { outsideFleetScope } from '../src/fleet_scope.js';
import { readCars } from '../src/car_file.js';
import { makeNetSplit, netOf, fils, aedOf, toFils, shareFils, LINES } from './net_split.js';
import { costStatement, monthSlices, bookByPlateSql, garageByPlateSql, payByPerson, sayWho } from './cost_statement.js';
import { carOwnCosts, HELD } from './car_cost.js';
import { incomeStatement, estimateAccepted, recoveredLine } from './where_money_routes.js';
import { investorBlock } from './investor.js';
import { monthName } from './period_lock.js';

const some = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const list = (a) => (a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}`);
const uniq = (a) => [...new Set(a)];

/** The lines below Car Gross Profit, and the kinds of cost each one holds.
    `other` takes every kind on the company's Vehicle costs line that is not
    named here, so a kind added later is on a line and never lost. */
export const CAR_COSTS = Object.freeze([
  { key: 'lease', label: 'Lease or rental', of: ['car_lease'] },
  { key: 'depreciation', label: 'Loss of value', of: ['car_depreciation'] },
  { key: 'insurance', label: 'Insurance', of: ['car_insurance'] },
  { key: 'registration', label: 'Registration and inspection', of: ['car_registration'] },
  { key: 'garage', label: 'Servicing, repairs and tyres', of: ['car_service', 'car_repair', 'car_tyres', 'insurance_excess'] },
  { key: 'other', label: 'Cleaning, parking, fines and other', of: null },
]);
const keyOfKind = (code) => CAR_COSTS.find((c) => c.of?.includes(code))?.key || 'other';

/* DRIVER PAY ON A CAR (COMPANY-SYSTEM-PLAN 7.2): a driver's pay for a month is
   shared by the days he had each car in it, a day in two cars being half a day
   on each. The pay is what is RECORDED on Monthly payroll or by an approved pay
   run, the same entries the Income Statement's line is the sum of
   (api/cost_statement.js payByPerson), so the cars add up to that line and an
   estimate is never in a profit.

   Three months say something else than a figure, and each says which it is:
     · the pay was typed as one total for a fleet: no car's part is known
     · a driver of the car has no pay in: the line names how many
     · PAY BY DRIVER IS CLOSED (api/pay_gate.js). A car one person drove all
       month carries his salary, and its plate and his name are on one page, so
       a car's share is pay by driver under another name.

   `days()` is who had which car and when: { had: month → who → car key → days,
   drove: month → who → Set(car key) }, the second only for completed bookings
   that are the company's. A plate not on our list has a key of its own, so a
   driver's days in it are not charged to the cars we do know. */
export const PAY_SHUT = 'pay by driver is not shown until signing in is required, and the pay on a car one person drove is that person\u2019s salary';
export async function payOnCars(q, { slices, company, days, gate = null }) {
  const out = { byCar: new Map(), loose: { fils: 0, drivers: 0 }, missing: [], absent: null };
  if (company?.value == null) return { ...out, absent: company?.absent_reason || 'no driver pay is recorded for these dates' };
  const parts = company.parts || []; const every = company.basis === 'one entry a driver';
  const byEntry = slices.filter((s) => every || parts.some((p) => p.month === s.month && p.basis === 'one entry a driver'));
  out.missing = [...parts.filter((p) => p.basis === 'one total').map((p) => ({ kind: 'one_total', month: p.month, fleet_id: p.fleet_id, text: `driver pay for ${monthName(p.month)} is one total for the whole fleet, so no car\u2019s part of it is known` })),
    ...(company.missing || []).filter((m) => m.kind !== 'drivers')];
  if (!byEntry.length) return out;
  if (gate && !gate.shown) return { ...out, absent: PAY_SHUT };
  const [paid, { had, drove }] = await Promise.all([outsideFleetScope(() => payByPerson(q, byEntry)), days()]);
  for (const x of paid) {
    const w = had.get(x.month)?.get(`p:${x.person_id}`); const amount = fils(x.amount);
    if (!amount) continue;
    if (!w) { out.loose.fils += amount; out.loose.drivers += 1; continue; }
    const keys = [...w.keys()]; shareFils(amount, [...w.values()]).forEach((f, i) => {
      const c = out.byCar.get(keys[i]) || { fils: 0, who: new Set() }; c.fils += f; c.who.add(x.person_id); out.byCar.set(keys[i], c);
    });
  }
  for (const s of byEntry) {
    /* A driver somebody said nothing is due to is in, as on the company's line
       (api/cost_statement.js): his cars waited for a pay that does not exist. */
    const nil = (await q(`SELECT person_id::text AS p FROM pay_nothing_due WHERE month = $1::date AND undone_at IS NULL`, [s.month])).map((x) => ({ person_id: x.p }));
    const has = new Set([...paid.filter((x) => x.month === s.month), ...nil].map((x) => `p:${x.person_id}`)); const cars = new Map();
    for (const [who, on] of drove.get(s.month) || []) for (const k of on) { const c = cars.get(k) || { all: 0, short: 0 }; c.all += 1; if (!has.has(who)) c.short += 1; cars.set(k, c); }
    for (const [car, c] of cars) if (c.short) out.missing.push({ kind: 'drivers', category: 'payroll_total', month: s.month, car, text: c.all === 1 ? `pay for ${monthName(s.month)} is not in for the driver who drove it` : `pay for ${monthName(s.month)} is in for ${c.all - c.short} of the ${c.all} drivers who drove it` });
  }
  return out;
}

/* The bank's fee on a card payment goes on the cars its driver drove that day,
   by the fares each one took: the rule a driver's own tips already follow
   (api/net_split.js). The driver is the one the machine's sheet names by
   Emirates ID, or the one who had the machine that day (src/card_holder.js).
   A payment nobody is named on, and one by a driver with no trip
   that day, is on no car. */
const feesSql = `SELECT DISTINCT ON (t.merchant_no, t.bank_ref) to_char(coalesce(cp.txn_day, t.txn_day), 'YYYY-MM-DD') AS day, ${ON_PERSON('cp')}::text AS person_id,
       (-coalesce(t.msf, 0) - coalesce(t.vat, 0))::float AS fee /* the bank prints it as what it takes off: minus */
     FROM ni_card_txn t JOIN ni_report r ON r.id = t.report_id
     LEFT JOIN card_payment cp ON cp.bank_ref = t.bank_ref AND cp.terminal_id = t.terminal_id AND cp.amount = t.amount
     LEFT JOIN card_id_person m ON m.emirates_id = cp.emirates_id
    WHERE r.status = 'ok' AND t.report_day BETWEEN $1::date AND $2::date AND ($3::text IS NULL OR r.fleet_id = $3)
    ORDER BY t.merchant_no, t.bank_ref, t.report_id DESC`;

/* A line's name inside a sentence: small letters, but Salik keeps its capital. */
const low = (s) => (/^Salik\b/.test(s) ? s : s.charAt(0).toLowerCase() + s.slice(1));
/* A gap of the company's, said about one car. The company's text counts cars
   ("127 of 139 cars have no insurance"); a car's own is about itself. */
const OWN_TEXT = {
  not_said: () => 'how the car is held is not recorded',
  no_price: () => 'its price is not recorded, so the value it lost is not known',
  price_waits: () => 'its price waits for a second person',
  no_rule: () => 'no rule is set for how long a car lasts and what it sells for',
  no_contract: (m) => `it is leased, and no contract covers every day of ${m}`,
  lease_due: (m) => `a lease payment for ${m} is not in the cost book`,
  cover: (m, label) => `${low(label)} for ${m} is not in the cost book`,
};

export function makeCarStatement({ q, F, W, netSplit = makeNetSplit({ q, F, W }) }) {
  /** Every car's statement for [from, to], the company's beside it. `gate` is
      api/pay_gate.js's answer for this reader. */
  return async function carStatement({ from, to, fleet = null, today = dubaiToday(), gate = null }) {
    const [{ cars, carOn }, split, costs, investors, recovered, labels] = await Promise.all([
      readCars(q), netSplit([from, to, null, fleet]), costStatement(q, { from, to, fleet, today }),
      investorBlock(q, netSplit, [from, to, null, fleet], today), recoveredLine(q, { from, to, fleet }),
      q(`SELECT code, label, line FROM cost_category`),
    ]);
    const labelOf = new Map(labels.map((l) => [l.code, l.label]));
    const onCarLine = new Set(labels.filter((l) => l.line === 'vehicle').map((l) => l.code));
    const otherKinds = [...onCarLine].filter((c) => keyOfKind(c) === 'other');
    const slices = monthSlices(costs.from, costs.to);
    const companyLine = new Map([...costs.cost_of_revenue, ...costs.operating_costs].map((l) => [l.key, l]));
    /* A charging session carries a plate and no fleet, so with a fleet chosen
       the company's line is absent. Which days were read is one answer for
       everybody, so it is asked for the company, and holds no fleet's figure. */
    const wide = !fleet ? companyLine : new Map((await outsideFleetScope(() => costStatement(q, { from, to, today }))).cost_of_revenue.map((l) => [l.key, l]));
    const charging = wide.get('charging');

    /* ── the rows ── */
    const K = (c) => (c.id != null ? `c${c.id}` : `v${c.vin}`);
    const blank = () => ({ net: 0, rev: Object.fromEntries(LINES.map((k) => [k, 0])), kept: 0, bookings: 0, trips: 0, km: 0, days: new Set(), byDay: new Map(), unmeasured: null, cost: new Map(), entries: new Map(), sessions: 0, kwh: 0, no_cost: 0, crossings: 0, cards: 0 });
    const rows = new Map(cars.map((c) => [K(c), { car: c, ...blank() }]));
    const strangers = new Map(); const nowhere = blank();
    const at = (plate, day) => {
      if (!plate) return nowhere;
      const c = carOn(plate, day);
      if (c) return rows.get(K(c));
      if (!strangers.has(plate)) strangers.set(plate, { plate, ...blank() });
      return strangers.get(plate);
    };
    const add = (r, key, f, n = 1) => { r.cost.set(key, (r.cost.get(key) || 0) + f); r.entries.set(key, (r.entries.get(key) || 0) + n); };

    /* ── Net Revenue ── */
    const fares = new Map();
    for (const a of split.atoms) {
      const r = at(a.plate, a.day); const who = a.acct ? split.keyOf(a.acct, a.person_key) : null;
      r.bookings += a.bookings; r.trips += a.trips; r.km += Number(a.km) || 0;
      if (a.bookings) r.days.add(a.day);
      if (split.unmeasured.has(a.platform)) { if (a.gross) r.unmeasured = split.unmeasured.get(a.platform); continue; }
      if (who && a.gross && a.plate) { const k = `${who}|${a.day}`; fares.set(k, [...(fares.get(k) || []), { r, gross: a.gross }]); }
      /* What an investor's fares come to is his (api/investor.js), on his car
         or on ours: on the car's days and trips, and in none of its money. */
      if (investors && who?.startsWith('p:') && investors.on(who.slice(2), a.day)) { r.kept += netOf(a); continue; }
      for (const k of LINES) r.rev[k] += a[k];
      r.net += netOf(a);
      const d = r.byDay.get(a.day) || { gross: 0, net: 0, bookings: 0 }; d.gross += a.gross; d.net += netOf(a); d.bookings += a.bookings; r.byDay.set(a.day, d);
    }

    /* ── the costs that name a plate ── */
    const [sessions, crossings, book, garage, fees, own] = await Promise.all([
      outsideFleetScope(() => q(`SELECT plate, to_char((started_at AT TIME ZONE 'Asia/Dubai')::date, 'YYYY-MM-DD') AS day, sum(cost_incl_vat)::float AS cost, sum(kwh)::float AS kwh,
             count(*)::int AS n, count(*) FILTER (WHERE cost_incl_vat IS NULL)::int AS no_cost FROM charging_session
          WHERE kwh > 0 AND started_at >= ($1::date::timestamp AT TIME ZONE 'Asia/Dubai') AND started_at < (($2::date + 1)::timestamp AT TIME ZONE 'Asia/Dubai') GROUP BY 1, 2 ORDER BY 1, 2`, [costs.from, costs.to])),
      q(`SELECT t.plate, t.fleet_id, to_char(t.crossed_day, 'YYYY-MM-DD') AS day, sum(t.amount)::float AS amount, count(*)::int AS n FROM toll_crossing t JOIN statement_import i ON i.id = t.import_id AND i.status = 'ok'
          WHERE t.live AND t.crossed_day BETWEEN $1::date AND $2::date AND ($3::text IS NULL OR t.fleet_id = $3) GROUP BY 1, 2, 3`, [costs.from, costs.to, fleet]),
      q(bookByPlateSql, [costs.from, costs.to, fleet]), q(garageByPlateSql, [costs.from, costs.to, fleet]), q(feesSql, [costs.from, costs.to, fleet]),
      carOwnCosts(q, { from: costs.from, to: costs.to, slices, fleet, today }),
    ]);
    const charge = toFils(sessions.map((s) => s.cost));
    sessions.forEach((s, i) => {
      const r = at(s.plate, s.day);
      /* With a fleet chosen, the other fleet's sessions are not this answer's. */
      if (fleet && (r === nowhere || r.car?.fleet_id !== fleet)) return;
      add(r, 'charging', charge[i], s.n); r.sessions += s.n; r.kwh += Number(s.kwh) || 0; r.no_cost += s.no_cost;
    });
    /* A crossing counts where the statement is what the company's line was made
       of; where a typed total answered the month, no crossing is in it. */
    const byStatement = new Set((companyLine.get('salik_paid').parts || []).filter((p) => p.basis === 'statement').map((p) => `${p.month}|${p.fleet_id}`));
    for (const c of crossings) {
      if (!byStatement.has(`${c.day.slice(0, 7)}-01|${c.fleet_id}`)) continue;
      const r = at(c.plate, c.day); add(r, 'salik_paid', fils(c.amount), c.n); r.crossings += c.n;
    }
    for (const b of book) if (onCarLine.has(b.category)) add(at(b.plate, b.day), keyOfKind(b.category), fils(b.value), b.entries);
    for (const g of garage) add(at(g.plate, g.day), 'garage', fils(g.value), g.entries);
    for (const [id, v] of own.byCar) if (v) { const r = rows.get(`c${id}`); if (r) add(r, 'depreciation', v); }
    const feeF = toFils(fees.map((f) => f.fee));
    fees.forEach((f, i) => {
      if (!feeF[i]) return;
      const l = f.person_id ? fares.get(`p:${f.person_id}|${f.day}`) : null;
      const parts = l?.length ? shareFils(feeF[i], l.map((x) => x.gross)) : null;
      if (!parts) { add(nowhere, 'card_fees', feeF[i]); return; }
      parts.forEach((x, j) => { if (x) add(l[j].r, 'card_fees', x, 0); }); l[0].r.cards += 1;
    });

    /* ── driver pay ── */
    /* With a fleet chosen his days in the other fleet's cars still take their
       part: a salary is one, and half of it is not this fleet's to carry. */
    const carKey = (plate, day) => { const c = carOn(plate, day); return c ? K(c) : `x:${plate}`; };
    const days = async () => {
      const { atoms, keyOf } = fleet ? await outsideFleetScope(() => netSplit([costs.from, costs.to, null, null])) : split;
      const on = new Map(); const had = new Map(); const drove = new Map(); const into = (m, key, make) => { if (!m.has(key)) m.set(key, make()); return m.get(key); };
      for (const a of atoms) {
        const who = a.acct ? keyOf(a.acct, a.person_key) : null; if (!who || !a.plate || !a.bookings) continue;
        const key = carKey(a.plate, a.day); const month = `${a.day.slice(0, 7)}-01`;
        into(on, `${month}|${a.day}|${who}`, () => new Set()).add(key);
        if (a.trips && !(who.startsWith('p:') && investors?.on(who.slice(2), a.day))) into(into(drove, month, () => new Map()), who, () => new Set()).add(key);
      }
      for (const [k, keys] of on) { const [month, , ...w] = k.split('|'); const m = into(into(had, month, () => new Map()), w.join('|'), () => new Map()); for (const key of keys) m.set(key, (m.get(key) || 0) + 1 / keys.size); }
      return { had, drove };
    };
    const pay = await payOnCars(q, { slices, company: wide.get('driver_pay'), days, gate });
    for (const [k, p] of pay.byCar) { const r = k.startsWith('x:') ? strangers.get(k.slice(2)) : rows.get(k); if (r) add(r, 'driver_pay', p.fils, p.who.size); }
    if (pay.loose.fils) add(nowhere, 'driver_pay', pay.loose.fils, pay.loose.drivers);

    /* ── what is missing, for one car ── */
    const gaps = (lineKey, r, kinds = null) => {
      const L = lineKey === 'charging' ? charging : companyLine.get(lineKey); const out = [];
      for (const m of L.missing || []) {
        if (m.kind === 'not_closed') continue;
        if (kinds && !kinds.includes(m.category)) continue;
        const month = monthName(m.month);
        if (m.plates) { if (m.plates.some((p, i) => (m.car_ids?.[i] != null ? m.car_ids[i] === r.car.id : r.car.plates.some((x) => x.plate === p)))) out.push({ month: m.month, category: m.category, kind: m.why || m.kind, text: OWN_TEXT[m.why || 'cover'](month, labelOf.get(m.category) || '') }); continue; }
        if (m.plate && carOn(m.plate, m.day || m.month) !== r.car) continue;
        if (!m.plate && m.fleet_id && m.fleet_id !== r.car.fleet_id) continue;
        /* A bill for the whole fleet that waits is the company's to wait for. */
        if (!m.plate && m.kind === 'second_person' && ['vehicle', 'fees'].includes(lineKey)) continue;
        out.push({ month: m.month, category: m.category, kind: m.kind, text: m.text });
      }
      /* A bill that is in and waits is one thing missing, not two. */
      const waits = new Set(out.filter((m) => m.kind === 'second_person').map((m) => `${m.category}|${m.month}`));
      return out.filter((m) => !(['car_insurance', 'car_registration', 'lease_due'].includes(m.kind === 'cars' ? m.category : m.kind) && waits.has(`${m.category}|${m.month}`)));
    };
    const open = slices.filter((s) => !costs.months.find((m) => m.month === s.month)?.closed).map((s) => monthName(s.month));
    const openText = `${list(open)} ${open.length === 1 ? 'is' : 'are'} not closed, so a bill can still be missing`;
    const lineOf = (key, label, v, { missing = [], note = '', nothing = null, late = false } = {}) => {
      const n = missing.length; const has = v != null && (v !== 0 || !n);
      if (!has) return { key, label, value: null, state: 'absent', missing, absent_reason: missing.map((m) => m.text).join('; ') || nothing || 'not measured for these dates', note };
      if (late && open.length && !n) return { key, label, value: aedOf(v), state: v === 0 ? 'absent' : 'incomplete', missing: [{ kind: 'not_closed', text: openText }], ...(v === 0 ? { value: null, absent_reason: `${nothing}, and ${openText}` } : {}), state_text: v === 0 ? undefined : `so far: ${openText}`, note };
      return { key, label, value: aedOf(v), state: n ? 'incomplete' : 'complete', missing, state_text: n ? `incomplete, ${n} missing: ${missing.map((m) => m.text).join('; ')}` : 'complete', note };
    };
    /* A car no charge was ever read for burns petrol, or is not ours to charge:
       it is not asked for a day nobody read. */
    const everCharged = new Set((await outsideFleetScope(() => q(`SELECT DISTINCT plate FROM charging_session WHERE plate IS NOT NULL AND kwh > 0`))).map((x) => x.plate));

    const profitOf = (key, label, parts) => {
      const short = parts.filter((l) => l.state !== 'complete');
      if (short.length) return { key, label, value: null, state: 'absent', missing: short.map((l) => ({ kind: 'line', line: l.key, text: l.label })), absent_reason: `not worked out while ${list(short.map((l) => low(l.label)))} ${short.length === 1 ? 'is' : 'are'} not complete` };
      return { key, label, value: aedOf(parts.reduce((a, l) => a + fils(l.value), 0)), state: 'complete', missing: [], note: '' };
    };
    const setAsideFor = (c, of) => (costs.set_aside || []).filter((a) => of?.includes(a.category) && (!a.fleet_id || a.fleet_id === c.fleet_id) && (!a.plate || c.plates.some((p) => p.plate === a.plate)) && slices.some((s) => s.month === a.month))
      .map((a) => `${monthName(a.month)}, \u201c${a.why}\u201d (${sayWho(a.by)})`);
    const statementOf = (r) => {
      const c = r.car; const held = (own.held.get(c.id) || []).filter((h) => h.from <= costs.to && (!h.to || h.to >= costs.from));
      const kinds = uniq(held.map((h) => h.held_as)); const v = (k) => -(r.cost.get(k) || 0);
      const net = r.unmeasured ? { key: 'net', label: 'Net Revenue', value: null, state: 'absent', missing: [], absent_reason: r.unmeasured, note: '' }
        : split.fleet.fils == null && !r.bookings ? { key: 'net', label: 'Net Revenue', value: null, state: 'absent', missing: [], absent_reason: split.fleet.absent_reason, note: '' }
          : { key: 'net', label: 'Net Revenue', value: aedOf(r.net), state: 'complete', missing: [], note: `${some(r.bookings, 'booking')} on ${some(r.days.size, 'day')}${r.kept ? `. AED ${aedOf(r.kept).toLocaleString('en-US', { minimumFractionDigits: 2 })} more on this car is an investor driver\u2019s own` : ''}` };
      const never = !r.sessions && !c.plates.some((p) => everCharged.has(p.plate));
      const chargeMissing = never ? [] : [...gaps('charging', r).filter((m) => m.kind !== 'no_cost'), ...(r.no_cost ? [{ kind: 'no_cost', text: `${some(r.no_cost, 'charge')} on this car ${r.no_cost === 1 ? 'carries' : 'carry'} no cost yet` }] : [])];
      const chargeL = never ? { key: 'charging', label: 'Charging cost', value: 0, state: 'complete', missing: [], note: 'No charge has ever been read for this car.' }
        : charging.state === 'absent' && !charging.missing.length ? { key: 'charging', label: 'Charging cost', value: null, state: 'absent', missing: [], absent_reason: charging.absent_reason, note: '' }
          : lineOf('charging', 'Charging cost', v('charging'), { missing: chargeMissing, note: r.sessions ? `${some(r.sessions, 'charge')}, ${Math.round(r.kwh)} kWh, VAT included` : 'No charge in these dates.' });
      const salik = companyLine.get('salik_paid'); const typed = (salik.parts || []).filter((p) => p.basis === 'one total' && p.fleet_id === c.fleet_id);
      const salikMissing = [...gaps('salik_paid', r), ...typed.map((p) => ({ kind: 'one_total', month: p.month, text: `Salik for ${monthName(p.month)} is one total for the whole fleet, so no car\u2019s part of it is known` }))];
      const salikL = !salik.parts?.length && !salikMissing.length ? { key: 'salik_paid', label: 'Salik paid', value: salik.state === 'complete' ? 0 : null, state: salik.state === 'complete' ? 'complete' : 'absent', missing: [], absent_reason: salik.state === 'complete' ? undefined : salik.absent_reason, note: '' }
        : lineOf('salik_paid', 'Salik paid', v('salik_paid'), { missing: salikMissing, note: r.crossings ? `${some(r.crossings, 'crossing')} on the Salik statement` : 'No crossing on the Salik statement.' });
      const payMissing = pay.missing.filter((m) => (m.car ? m.car === K(c) : !m.fleet_id || m.fleet_id === c.fleet_id));
      const payL = pay.absent ? { key: 'driver_pay', label: 'Its share of driver pay', value: null, state: 'absent', missing: [], absent_reason: pay.absent, note: '' }
        : lineOf('driver_pay', 'Its share of driver pay', v('driver_pay'), { missing: payMissing, note: r.trips ? 'By the days each driver had it.' : 'Nobody drove it in these dates.' });
      const gross = profitOf('gross_profit', 'Car Gross Profit', [net, chargeL, salikL, payL]);
      const costLines = CAR_COSTS.map(({ key, label, of }) => {
        const m = gaps('vehicle', r, of || otherKinds);
        if (key === 'lease' && !m.length && !r.entries.get('lease') && held.length) return lineOf(key, label, 0, { note: kinds.includes('leased') ? '' : `The car is ${kinds.map((k) => ({ owned: 'owned', financed: 'bought with a loan', investor: 'an investor\u2019s' })[k]).filter(Boolean).join(', then ')}.` });
        if (key === 'lease' && !held.length) return lineOf(key, label, r.entries.get('lease') ? v('lease') : null, { missing: [{ kind: 'not_said', text: OWN_TEXT.not_said() }] });
        if (key === 'depreciation' && own.unknown.has(c.id) && !m.length) {
          const l = own.unknown.get(c.id).map(monthName);
          return lineOf(key, label, v(key) || null, { missing: [{ kind: 'not_in_books', text: `${list(l)} ${l.length === 1 ? 'was' : 'were'} closed before how this car is held and its price were recorded, so ${l.length === 1 ? 'its' : 'their'} books hold no loss of value for it` }] });
        }
        if (key === 'depreciation' && held.length && !m.length) {
          const none = kinds.every((k) => ['leased', 'investor'].includes(k));
          return lineOf(key, label, v(key), { note: none ? `The car is ${kinds.includes('leased') ? 'leased' : 'an investor\u2019s'}, so the company loses no value on it.` : 'Price less resale value, in equal parts over its days.' });
        }
        /* Nought with a reason: a named person said this car needs no such bill
           that month, or closed the month with none recorded. */
        const why = setAsideFor(c, of); const none = !r.entries.get(key) && !m.length;
        return lineOf(key, label, m.length && !r.entries.get(key) ? null : v(key), { missing: m, late: ['garage', 'other'].includes(key), nothing: key === 'garage' ? 'no garage cost is recorded for these dates' : key === 'other' ? 'no other cost is recorded for these dates' : null,
          note: r.entries.get(key) ? some(r.entries.get(key), key === 'garage' ? 'garage line' : 'entry', key === 'garage' ? 'garage lines' : 'entries') : none && why.length ? `Set aside: ${why.join('; ')}.` : none && !open.length ? 'Nothing is recorded, and the month is closed.' : '' });
      });
      const feeL = lineOf('card_fees', 'Card machine fees', r.entries.get('card_fees') != null || r.cards ? v('card_fees') : companyFee.value == null ? null : 0, { missing: gaps('fees', r, ['card_fees']), nothing: companyFee.absent,
        note: 'The bank\u2019s fee on its drivers\u2019 card payments, on the cars they drove that day.' });
      const lines = [net, chargeL, salikL, payL, gross, ...costLines, feeL];
      const profit = profitOf('profit', 'Car Profit', [net, chargeL, salikL, payL, ...costLines, feeL]);
      const known = [chargeL, salikL, payL, ...costLines, feeL].filter((l) => l.value != null);
      return { lines: [...lines, profit],
        /* What can be said while something is missing, named for what it is. */
        so_far: profit.value != null || net.value == null ? null : { value: aedOf(fils(net.value) + known.reduce((a, l) => a + fils(l.value), 0)), less: known.filter((l) => l.value !== 0).map((l) => l.label), missing: [chargeL, salikL, payL, ...costLines, feeL].filter((l) => l.state !== 'complete').map((l) => l.label) } };
    };
    const vehicle = companyLine.get('vehicle'); const feesL = companyLine.get('fees');
    const cardPart = (feesL.parts || []).find((p) => p.category === 'card_fees');
    const companyFee = { value: cardPart ? cardPart.value : null, absent: feesL.absent_reason || 'no card-machine report from the bank covers these dates' };

    const out = [];
    for (const r of rows.values()) {
      const c = r.car;
      if (fleet && c.fleet_id !== fleet) continue;
      const gone = c.end && c.end.on < costs.from;
      if (gone && !r.bookings && !r.cost.size) continue;
      const h = (own.held.get(c.id) || []).filter((x) => x.from <= costs.to).at(-1) || null;
      out.push({ key: K(c), id: c.id, plate: c.plate, plates: c.plates.map((p) => p.plate), fleet_id: c.fleet_id, name: c.name, held_as: h ? h.held_as : null, held_name: h ? HELD[h.held_as] : null, end: c.end ? { kind: c.end.kind, on: c.end.on } : null,
        bookings: r.bookings, trips: r.trips, days: r.days.size, km: Math.round(r.km), revenue: Object.fromEntries(LINES.map((k) => [k, aedOf(r.rev[k])])), kept_by_investors: aedOf(r.kept),
        /* The statement's first line on its own: a role that reads revenue and
           no cost is sent no `lines`, and still has to read what the car made. */
        net_revenue: r.unmeasured || (split.fleet.fils == null && !r.bookings) ? null : aedOf(r.net),
        by_day: [...r.byDay.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([day, d]) => ({ day, gross: aedOf(d.gross), net: aedOf(d.net), bookings: d.bookings })), ...statementOf(r) });
    }

    /* ── the company's line beside each, and what is on no car ── */
    const named = (ls) => Object.fromEntries(ls.map((l) => [l.key, l]));
    const income = incomeStatement(split.fleet.top, named(costs.cost_of_revenue), { from, to, fleet, ops: costs.operating_costs, investors, recovered, accepted: await estimateAccepted(q, split.fleet.top) });
    const part = (key) => { const f = (vehicle.parts || []).filter((p) => keyOfKind(p.category) === key); return f.length ? aedOf(f.reduce((a, p) => a + fils(p.value), 0)) : vehicle.state === 'complete' ? 0 : null; };
    const COLS = [
      { key: 'net', label: 'Net Revenue', company: income.net_revenue, of: (r) => r.net },
      { key: 'charging', label: 'Charging cost', company: fleet ? null : charging.value, of: (r) => -(r.cost.get('charging') || 0) },
      { key: 'salik_paid', label: 'Salik paid', company: companyLine.get('salik_paid').value, of: (r) => -(r.cost.get('salik_paid') || 0) },
      { key: 'driver_pay', label: 'Driver pay', company: companyLine.get('driver_pay').value, of: (r) => -(r.cost.get('driver_pay') || 0) },
      ...CAR_COSTS.map((c) => ({ key: c.key, label: c.label, company: part(c.key), of: (r) => -(r.cost.get(c.key) || 0) })),
      { key: 'card_fees', label: 'Card machine fees', company: companyFee.value, of: (r) => -(r.cost.get('card_fees') || 0) },
    ];
    const shown = [...rows.values()].filter((r) => !fleet || r.car.fleet_id === fleet);
    const other = [...strangers.values()]; const hidden = [...rows.values()].filter((r) => fleet && r.car.fleet_id !== fleet);
    const sum = (l, f) => l.reduce((a, r) => a + f(r), 0);
    const columns = COLS.map((c) => {
      const onCars = sum(shown, c.of); const onOther = sum(other, c.of); const total = c.company == null ? null : fils(c.company);
      const none = total == null ? null : total - onCars - onOther; const why = [];
      if (total != null && none !== 0) {
        const loose = c.of(nowhere); const elsewhere = sum(hidden, c.of);
        if (c.key === 'net') {
          for (const p of split.cars.not_placed.parts) if (p.fils) why.push({ aed: aedOf(p.fils), why: p.why });
        } else if (c.key === 'salik_paid') {
          const typedSum = (companyLine.get('salik_paid').parts || []).filter((p) => p.basis === 'one total').reduce((a, p) => a + fils(p.value), 0);
          if (typedSum) why.push({ aed: aedOf(typedSum), why: 'one total for a whole fleet, typed: it names no car' });
          if (loose) why.push({ aed: aedOf(loose), why: `${some(nowhere.crossings, 'crossing')} on the statement with no plate` });
        } else if (c.key === 'driver_pay') {
          const typedSum = (wide.get('driver_pay').parts || []).filter((p) => p.basis === 'one total' && (!fleet || p.fleet_id === fleet)).reduce((a, p) => a + fils(p.value), 0);
          if (typedSum) why.push({ aed: aedOf(typedSum), why: 'one total for a whole fleet, typed: it names no car' });
          if (loose) why.push({ aed: aedOf(loose), why: `${some(nowhere.entries.get('driver_pay'), 'salary', 'salaries')} of people who drove no car in these dates` });
          if (pay.absent && none !== typedSum) why.push({ aed: aedOf(none - typedSum), why: pay.absent });
        }
        else if (c.key === 'charging' && loose) why.push({ aed: aedOf(loose), why: `${some(nowhere.sessions, 'charge')} that could be put on no car` });
        else if (c.key === 'card_fees' && loose) why.push({ aed: aedOf(loose), why: 'card payments with no driver on them, or by a driver with no trip that day' });
        else if (loose) why.push({ aed: aedOf(loose), why: 'recorded for a whole fleet, not for one car' });
        if (elsewhere) why.push({ aed: aedOf(elsewhere), why: 'on cars of the other fleet' });
        const said = why.reduce((a, w) => a + fils(w.aed), 0);
        if (said !== none) why.push({ aed: aedOf(none - said), why: Math.abs(none - said) <= 5 ? 'rounding to the fils' : 'not explained: tell the people who look after this app' });
      }
      /* A line the company holds nothing for is not nought on the cars either:
         "AED 0.00" for the insurance of a fleet nobody recorded is a claim. */
      const unknown = c.company == null && onCars === 0 && !(fleet && c.key === 'charging');
      const carsOwn = fleet && c.company == null && (c.key === 'charging' || (c.key === 'driver_pay' && pay.byCar.size > 0));
      return { key: c.key, label: c.label, cars: unknown ? null : aedOf(onCars), other_plates: aedOf(onOther), not_placed: aedOf(none), why, company: c.company ?? null,
        absent_reason: c.company != null ? null : c.key === 'net' ? income.net_revenue_absent_reason : carsOwn ? `${c.key === 'charging' ? 'charging is placed on a car' : 'pay is recorded for a person'}, not on a fleet, so the total here is the cars\u2019 own` : (c.key === 'card_fees' ? companyFee.absent : (companyLine.get(['salik_paid', 'driver_pay'].includes(c.key) ? c.key : 'vehicle').absent_reason)) || 'nothing is recorded for these dates' };
    });
    const missingLine = (l) => l && l.state !== 'complete';
    return { from: costs.from, to: costs.to, fleet, today, whole_months: costs.whole_months, months: costs.months,
      cars: out.sort((a, b) => (b.lines[0].value ?? -Infinity) - (a.lines[0].value ?? -Infinity) || (a.plate < b.plate ? -1 : 1)), columns,
      other_plates: other.filter((r) => r.bookings || r.cost.size).map((r) => ({ plate: r.plate, bookings: r.bookings, net: aedOf(r.net) })).sort((a, b) => b.net - a.net),
      rules: { depreciation_years: own.rules.on('depreciation_years', today)?.value ?? null, depreciation_resale_pct: own.rules.on('depreciation_resale_pct', today)?.value ?? null },
      /* How the cars reach the Income Statement: its own lines, its own
         figures (incomeStatement in api/where_money_routes.js). */
      income: { net_revenue: income.net_revenue, net_revenue_open: income.net_revenue_open, investor_fees: income.investors?.fees ?? null, recovered: income.recovered_trips,
        gross_profit: income.gross_profit, operating_profit: income.operating_profit,
        lines: [...costs.cost_of_revenue.map((l) => ({ ...l, after: false })), ...costs.operating_costs.map((l) => ({ ...l, after: true }))].map((l) => ({ key: l.key, after: l.after, value: l.value, state: l.state, state_text: l.state_text, absent_reason: l.absent_reason ?? null })),
        incomplete: [...costs.cost_of_revenue, ...costs.operating_costs].filter(missingLine).map((l) => l.key) },
    };
  };
}
