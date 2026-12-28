/* THE CAR FILE: what a car is, whose it is, what it costs and what it needs.
   ─────────────────────────────────────────────────────────────────────────
   docs/MASTER-PLAN.md Stage 7; docs/COMPANY-SYSTEM-PLAN.md 2.2, 4.4, 6, 7.4;
   sql/schema_v167.sql and v168 hold the tables and the rules the database
   keeps. Mockups: new-car-file, new-handover, new-papers-due, new-profit-car.

   EVERY WRITE keeps the cost book's rules, by calling the cost book's own
   functions for them (costHands in api/cost_routes.js): a check by default,
   one name, one transaction, a picture or the reason there is none, a second
   person for a price above the limit, nothing edited and nothing deleted.

   NO SECOND STORE OF MONEY. A premium, a registration fee and a lease payment
   are costs, so they go into the cost book (recordCost) with the days they
   cover. Here are only the things that are not a bill: how a car is held and
   its price, the contract and what falls due under it, the papers and the day
   each runs out, its plates, and the day it left.

   A CLOSED MONTH. The cost book refuses a bill dated in one. A car's price is
   not dated in a month: it says what every month before and after lost, and
   the list of all cars will be loaded long after some months are closed. So a
   closed month reads the car file as it stood when it was closed
   (api/car_cost.js), and the answer to a save says so.

   Who may write: how it is held, contracts and the list of all cars belong
   with recording costs; papers, plates and handovers with the garage's record;
   an exception with following up a finding (api/access/manifest.json). */
import express from 'express';
import { costHands, Refusal, no, missing, clash, text, reason, day, money, id, blank, aed, addDays, r2 } from './cost_routes.js';
import { readCars, syncCars, plateOn } from '../src/car_file.js';
import { readTable, fingerprint, MAX_STATEMENT } from '../src/salik_statement.js';
import { SHEET_FIELDS, proposeColumns, readCarRows } from '../src/car_sheet.js';
import { Workbook } from '../src/xlsx_write.js';
import { normPlate } from '../src/config.js';
import { dubaiIso } from '../src/util.js';
import { holdOpen, closedMonths, monthEnd, monthName, nextMonth } from './period_lock.js';
import { HELD, carSettings, holdings, lossOf, worthOn, lostIn, leaseSql } from './car_cost.js';
import { soldIn, bookWorth, saleLocked, SALE_COST } from './car_sales.js';
import { costStatement, bookByPlateSql } from './cost_statement.js';
import { makeCarStatement } from './car_statement.js';
import { payGate } from './pay_gate.js';
import { papersDue, licenceExceptions, PAPERS } from './papers.js';
import { COUNTED, UNDONE } from './cost_statement.js';
import { WORK_TYPE } from './public/garage_model.js';
import { handoverRoutes, handoversOf } from './car_handover.js';
import { stampWorkbook, exportStamp } from './access/watermark.js';
import { addCar, vinOf } from './car_add.js';
import { refuseOwn } from './access/actor.js';

const ymd = (c) => `to_char(${c}, 'YYYY-MM-DD')`;
const span = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 864e5);
const SHEET_BODY = express.raw({ type: ['text/csv', 'application/vnd.ms-excel', 'application/octet-stream', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'], limit: MAX_STATEMENT });
const some = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const PAPER_KINDS = [...Object.keys(PAPERS), 'other'];
const ENDS = Object.freeze({ sold: 'Sold', returned: 'Given back', written_off: 'Written off' });
const SETTINGS = Object.freeze({
  paper_warn_days: { label: 'Days before the date a paper is on the list', min: 1, max: 180, whole: true, say: (v) => some(v, 'day') },
  depreciation_years: { label: 'Years a car is kept', min: 1, max: 20, say: (v) => some(v, 'year') },
  depreciation_resale_pct: { label: 'What a car sells for after that, as a part of its price', min: 0, max: 90, say: (v) => `${v}%` },
});
/* A month later, on the same day or the last one there is. */
export const monthsOn = (d, n) => {
  const [y, m, dd] = d.split('-').map(Number); const t = new Date(Date.UTC(y, m - 1 + n, 1));
  const last = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate();
  return `${t.getUTCFullYear()}-${String(t.getUTCMonth() + 1).padStart(2, '0')}-${String(Math.min(dd, last)).padStart(2, '0')}`;
};

export function carRoutes(app, { q, wrap, F, W, range, tx }) {
  const hands = costHands({ q, wrap, tx });
  const { read, write, run, proof, second, supplierOf, oneAtATime } = hands;
  const statement = makeCarStatement({ q, F, W });
  const fleetOf = (req) => { const f = req.query.fleet; return typeof f === 'string' && f.trim() ? f.trim() : null; };

  /* The car a plate means, inside a write: the list is brought up to date
     first, so a form never meets a car it does not know. */
  const carFor = async (tq, plate, fleet, { left = false } = {}) => {
    const p = normPlate(String(plate || ''));
    if (!p) no('Type the car\u2019s plate.');
    const { carNamed } = await readCars(tq); const c = carNamed(p);
    if (!c || c.id == null || (fleet && c.fleet_id !== fleet)) missing(`${p} is not on our car list${fleet ? ' for your fleet' : ''}. Check the plate.`);
    if (c.end && !left) clash(`${c.plate} left us on ${c.end.on} (${ENDS[c.end.kind].toLowerCase()}). Take that back first if it is wrong.`);
    return c;
  };
  const start = async (tq) => { await oneAtATime(tq); await holdOpen(tq); await syncCars(tq); };
  const shutNote = async (tq, from) => { const l = (await closedMonths(tq)).filter((m) => monthEnd(m.month) >= from); return l.length ? [{ ok: false, text: `${l.length === 1 ? `${monthName(l[0].month)} is closed and keeps its figures` : `${l.length} closed months keep their figures`}. This counts from the first open month.` }] : []; };

  /* ── how a car is held, and what it cost ── */
  const addHolding = async (tq, c, b, by, { dry, sheet = null }) => {
    const held = String(b.held_as || '');
    if (!HELD[held]) no('Say how the car is held: owned, financed, leased or an investor\u2019s.');
    const mine = ['owned', 'financed'].includes(held); const today = dubaiIso();
    const from = day(b.from_day, 'The day we got the car');
    if (from > today) no('The day we got the car is in the future.');
    const price = blank(b.price) ? null : money(b.price, 'The price');
    if (!mine && (price != null || !blank(b.life_years) || !blank(b.resale))) no(`A car that is ${held === 'leased' ? 'leased' : 'an investor\u2019s'} has no price of ours. Leave the price, the years and the resale value empty.`);
    const years = blank(b.life_years) ? null : Number(b.life_years);
    if (years != null && !(years >= 1 && years <= 20)) no('The years we keep the car must be between 1 and 20.');
    const resale = blank(b.resale) ? null : money(b.resale, 'What it will sell for', { zero: true });
    if (resale != null && price != null && resale > price) no('It cannot sell for more than it cost.');
    if (resale != null && price == null) no('Type the price too: what it loses is the price less what it sells for.');
    const owner = text(b.owner, 'The owner', 120);
    if (held === 'investor' && !owner) no('Type the investor\u2019s name.');
    const now = (await holdings(tq)).get(c.id) || []; const same = now.find((h) => h.from === from) || null;
    if (same && same.held_as === held && same.price === price && same.life_years === years && same.resale === resale && (same.owner || null) === owner) return { same: true, text: `${c.plate} is already recorded as ${HELD[held].toLowerCase()} since ${from}${price ? ` for ${aed(price)}` : ''}.` };
    const need = price == null ? { needs: false, why: null } : await second(tq, { second_person: 'above_limit' }, price, today);
    const pic = sheet ? { sha: null, why: sheet.why } : await proof(tq, { needs_proof: mine && price != null, label: 'The price of a car' }, b, dry);
    const [row] = await tq(`INSERT INTO car_holding (car_id, fleet_id, held_as, owner, from_day, price, life_years, resale, receipt_sha, no_proof_why, note, sheet_id, needs_second, second_why, entered_by)
        VALUES ($1,$2,$3,$4,$5::date,$6::numeric,$7::numeric,$8::numeric,$9,$10,$11,$12,$13,$14,$15) RETURNING id::int AS id`,
    [c.id, c.fleet_id, held, owner, from, price, years, resale, pic.sha, pic.why, text(b.note, 'The note'), sheet?.id ?? null, need.needs, need.why, by]);
    const rules = await carSettings(tq); const h = (await holdings(tq)).get(c.id).find((x) => x.id === row.id); const x = lossOf({ ...h, waiting: false }, rules);
    return { id: row.id, plate: c.plate, held_as: held, price, needs_second: need.needs, replaces: same, loss: x && !x.missing ? { a_month: r2(x.base / 100 / (x.days / 30.4375)), resale: x.resale, years: x.years, until: x.life_to } : null,
      loss_missing: x?.missing || null, checks: [
        ...(same ? [{ ok: false, text: `It takes the place of what was typed for the same day: ${same.name.toLowerCase()}${same.price ? `, ${aed(same.price)}` : ''}.` }] : [{ ok: true, text: 'Nothing else is recorded for that day.' }]),
        ...(need.why ? [{ ok: !need.needs, text: need.why }] : []), ...(pic.why && !sheet ? [{ ok: false, text: `No picture: ${pic.why}` }] : []),
        ...(x?.missing === 'no_rule' ? [{ ok: false, text: 'No rule is set yet for how long a car is kept and what it sells for, so the value it loses cannot be worked out. Set it on this page.' }] : []),
        ...(x?.missing === 'no_price' ? [{ ok: false, text: 'Without the price, the value it loses is not known and the car shows no profit.' }] : []),
        ...await shutNote(tq, from)] };
  };
  app.post('/api/cars/holding', write(async (tq, b, by, { dry, fleet }) => {
    await start(tq);
    /* A car can be sold before anybody typed what it cost, and then the sale
       waits for that. So a car that was SOLD still takes its price while it has
       none; every other car that left takes nothing. */
    const c = await carFor(tq, b.plate, fleet, { left: true });
    if (c.end) {
      const h = ((await holdings(tq)).get(c.id) || []).filter((x) => x.from <= c.end.on).at(-1);
      if (c.end.kind !== 'sold' || (h && (h.price != null || !['owned', 'financed'].includes(h.held_as)))) await carFor(tq, b.plate, fleet);
      if (day(b.from_day, 'The first day') > c.end.on) no(`${c.plate} was sold on ${c.end.on}, before that day. Check the date.`);
    }
    const r = await addHolding(tq, c, b, by, { dry });
    if (r.same) clash(r.text);
    return { ...r, id: dry ? null : r.id, sentence: `${c.plate} is ${HELD[r.held_as].toLowerCase()} since ${b.from_day}${r.price ? `, price ${aed(r.price)}` : ''}.${r.loss ? ` It loses about ${aed(r.loss.a_month)} a month until ${r.loss.until}, down to ${aed(r.loss.resale)}${r.needs_second ? ', once a second person approves the price' : ''}.` : ''}` };
  }));

  /* ── a lease or a loan, with its payments ── */
  const addContract = async (tq, c, b, by, { dry, sheet = null }) => {
    const kind = String(b.kind || ''); if (!['lease', 'loan'].includes(kind)) no('Say whether it is a lease or a loan.');
    const total = money(b.total, 'The contract total');
    const first = day(b.first_due, 'The date of the first monthly payment'); const signed = blank(b.signed_on) ? first : day(b.signed_on, 'The date it was signed');
    if (signed > first) no('It was signed after its first payment. Check the two dates.');
    if (!/^\d{1,3}$/.test(String(b.count ?? '').trim()) || Number(b.count) < 1 || Number(b.count) > 120) no('Type how many monthly payments there are, from 1 to 120.');
    const n = Number(b.count); const monthly = money(b.monthly, 'The monthly payment');
    const deposit = blank(b.deposit) ? null : money(b.deposit, 'What was paid at signing'); const lastPay = blank(b.last_payment) ? monthly : money(b.last_payment, 'The last payment');
    const borrowed = kind === 'loan' && !blank(b.borrowed) ? money(b.borrowed, 'The amount borrowed') : null;
    if (borrowed != null && borrowed > total) no('The amount borrowed is more than everything that is paid back. Check the two.');
    const ends = addDays(monthsOn(first, n), -1);
    const plan = [...(deposit ? [{ n: 0, due: signed, a: first, z: ends, amount: deposit }] : []),
      ...Array.from({ length: n }, (_, i) => ({ n: i + 1, due: monthsOn(first, i), a: monthsOn(first, i), z: addDays(monthsOn(first, i + 1), -1), amount: i === n - 1 ? lastPay : monthly }))];
    const sum = r2(plan.reduce((a, p) => a + p.amount, 0));
    if (sum !== total) {
      const right = r2(lastPay + total - sum);
      no(`The payments come to ${aed(sum)} and the contract says ${aed(total)}: ${aed(Math.abs(total - sum))} apart.${right > 0 ? ` If the last payment is different, it would be ${aed(right)}.` : ''}`, { payments: sum, apart: r2(total - sum), last_payment: right > 0 ? right : null });
    }
    const supplier = await supplierOf(tq, blank(b.supplier_id) && b.supplier ? { supplier: { kind: kind === 'lease' ? 'lease' : 'bank', ...b.supplier } } : b, by);
    if (!supplier) no(kind === 'lease' ? 'Choose the company it is leased from.' : 'Choose the bank.');
    const number = text(b.number, 'The contract number', 60);
    const live = await tq(`SELECT id::int AS id, number, ${ymd('signed_on')} AS signed, ${ymd('ends_on')} AS ends, total::float AS total FROM car_contract WHERE car_id = $1 AND kind = $2 AND undone_at IS NULL`, [c.id, kind]);
    const hit = live.find((x) => x.signed <= ends && x.ends >= signed);
    if (hit && hit.total === total && (hit.number || null) === number) return { same: true, text: `That contract on ${c.plate} is already recorded.` };
    if (hit) clash(`${c.plate} already has a ${kind} from ${hit.signed} to ${hit.ends} for ${aed(hit.total)}. Take it back first if it is wrong.`);
    const pic = sheet ? { sha: null, why: sheet.why } : await proof(tq, { needs_proof: true, label: 'A contract' }, b, dry);
    const [row] = await tq(`INSERT INTO car_contract (car_id, fleet_id, kind, supplier_id, number, signed_on, ends_on, total, borrowed, receipt_sha, no_proof_why, note, sheet_id, entered_by)
        VALUES ($1,$2,$3,$4,$5,$6::date,$7::date,$8::numeric,$9::numeric,$10,$11,$12,$13,$14) RETURNING id::int AS id`,
    [c.id, c.fleet_id, kind, supplier.id, number, signed, ends, total, borrowed, pic.sha, pic.why, text(b.note, 'The note'), sheet?.id ?? null, by]);
    await tq(`INSERT INTO car_instalment (contract_id, fleet_id, n, due_on, covers_from, covers_to, amount) SELECT $1, $2, x.n, x.d::date, x.a::date, x.z::date, x.m
        FROM unnest($3::int[], $4::text[], $5::text[], $6::text[], $7::numeric[]) AS x(n, d, a, z, m)`, [row.id, c.fleet_id, plan.map((p) => p.n), plan.map((p) => p.due), plan.map((p) => p.a), plan.map((p) => p.z), plan.map((p) => p.amount)]);
    const held = ((await holdings(tq)).get(c.id) || []).at(-1); const want = kind === 'lease' ? 'leased' : 'financed'; const today = dubaiIso(); const past = plan.filter((p) => p.a <= today).length;
    return { id: row.id, plate: c.plate, total, ends, plan, supplier: supplier.name, checks: [{ ok: true, text: `The ${some(plan.length, 'payment')} add up to the contract, ${aed(total)}.` },
      ...(held?.held_as === want ? [] : [{ ok: false, text: held ? `The car file says ${c.plate} is ${held.name.toLowerCase()}, not ${want}. Change that too.` : `Nobody has said yet how ${c.plate} is held. Record that too.` }]),
      ...(pic.why && !sheet ? [{ ok: false, text: `No picture: ${pic.why}` }] : []),
      { ok: true, text: kind === 'lease' ? `A contract is a plan, not a cost. ${past ? `${some(past, 'payment has', 'payments have')} started: each one is recorded as a cost from the car\u2019s page.` : 'Each payment is recorded as a cost when it falls due.'}` : 'The payments pay back the loan and are not a cost of the car. The value it loses is.' }] };
  };
  app.post('/api/cars/contract', write(async (tq, b, by, { dry, fleet }) => {
    await start(tq);
    const c = await carFor(tq, b.plate, fleet); const r = await addContract(tq, c, b, by, { dry }); if (r.same) clash(r.text);
    return { ...r, id: dry ? null : r.id, sentence: `${b.kind === 'lease' ? 'Lease' : 'Loan'} on ${c.plate} with ${r.supplier}: ${aed(r.total)} in ${some(r.plan.length, 'payment')}, until ${r.ends}.` };
  }));

  /* ── a paper and the day it runs out ── */
  const addPaper = async (tq, c, b, by, { dry, sheet = null }) => {
    const kind = String(b.kind || ''); if (!PAPER_KINDS.includes(kind)) no('Choose which paper it is.');
    const to = day(b.valid_to, 'The last day it is valid'); const from = blank(b.valid_from) ? null : day(b.valid_from, 'The first day it is valid');
    if (from && from > to) no('The last day it is valid is before the first.');
    if (span(dubaiIso(), to) > 3660) no('That is more than ten years from now. Check the date.');
    const note = text(b.note, 'The note', 200); if (kind === 'other' && !note) no('Say which paper it is.');
    const number = text(b.number, 'The number', 60); const issuer = text(b.issuer, 'Who issued it', 120);
    const [same] = await tq(`SELECT id::int AS id, entered_by FROM car_paper WHERE car_id = $1 AND kind = $2 AND valid_to = $3::date AND undone_at IS NULL AND ($2 <> 'other' OR note = $4) LIMIT 1`, [c.id, kind, to, note]);
    const label = kind === 'other' ? note : PAPERS[kind];
    if (same) return { same: true, text: `${label} until ${to} is already recorded for ${c.plate}.` };
    const [later] = await tq(`SELECT ${ymd('max(valid_to)')} AS d FROM car_paper WHERE car_id = $1 AND kind = $2 AND undone_at IS NULL AND ($2 <> 'other' OR note = $3)`, [c.id, kind, note]);
    const pic = sheet ? { sha: null, why: sheet.why } : await proof(tq, { needs_proof: true, label }, b, dry);
    const [row] = await tq(`INSERT INTO car_paper (car_id, fleet_id, kind, number, issuer, valid_from, valid_to, receipt_sha, no_proof_why, note, sheet_id, entered_by)
        VALUES ($1,$2,$3,$4,$5,$6::date,$7::date,$8,$9,$10,$11,$12) RETURNING id::int AS id`, [c.id, c.fleet_id, kind, number, issuer, from, to, pic.sha, pic.why, note, sheet?.id ?? null, by]);
    const left = span(dubaiIso(), to);
    return { id: row.id, plate: c.plate, label, to, checks: [{ ok: left >= 0, text: left >= 0 ? `It is valid for ${some(left, 'more day')}.` : `It ran out ${some(-left, 'day')} ago, so the car is on the list of papers that have run out.` },
      ...(later?.d && later.d > to ? [{ ok: false, text: `A later one is recorded, until ${later.d}. That one still decides.` }] : []),
      ...(pic.why && !sheet ? [{ ok: false, text: `No picture: ${pic.why}` }] : []),
      ...(['insurance', 'registration'].includes(kind) && !sheet ? [{ ok: true, text: `What it cost is recorded on Record a cost, once, with the days it covers.` }] : [])] };
  };
  app.post('/api/cars/paper', write(async (tq, b, by, { dry, fleet }) => {
    await start(tq);
    const c = await carFor(tq, b.plate, fleet); const r = await addPaper(tq, c, b, by, { dry }); if (r.same) clash(r.text);
    return { ...r, id: dry ? null : r.id, sentence: `${r.label} for ${c.plate} is valid until ${r.to}.` };
  }));

  /* ── a named exception: why this may work all the same, and until when ── */
  app.post('/api/cars/exception', write(async (tq, b, by, { fleet }) => {
    await start(tq);
    const until = day(b.until_day, 'The last day of the exception'); const today = dubaiIso(); const why = reason(b.why, 'Say why this is all right for now. It is kept with your name.');
    if (until < today) no('The last day of the exception has passed.');
    if (span(today, until) > 90) no('An exception lasts at most 90 days. It can be given again.');
    const driver = !blank(b.person_id); const kind = driver ? 'licence' : String(b.kind || '');
    if (!driver && !PAPERS[kind]) no('Choose which paper the exception is for.');
    const c = driver ? null : await carFor(tq, b.plate, fleet);
    const [p] = driver ? await tq(`SELECT id::int AS id, full_name AS name FROM driver WHERE id = $1::bigint`, [id(b.person_id, 'That driver')]) : [null];
    if (driver && !p) missing('That driver is not on our records.');
    const [same] = await tq(`SELECT id::int AS id, ${ymd('until_day')} AS until, set_by FROM paper_exception WHERE undone_at IS NULL AND kind = $1 AND car_id IS NOT DISTINCT FROM $2::bigint AND person_id IS NOT DISTINCT FROM $3::bigint AND until_day >= $4::date ORDER BY until_day DESC LIMIT 1`, [kind, c?.id ?? null, p?.id ?? null, today]);
    if (same && same.until >= until) clash(`An exception is already there until ${same.until}, set by ${same.set_by}.`);
    await tq(`INSERT INTO paper_exception (subject, car_id, person_id, fleet_id, kind, until_day, why, set_by) VALUES ($1,$2,$3,$4,$5,$6::date,$7,$8)`, [driver ? 'driver' : 'car', c?.id ?? null, p?.id ?? null, c?.fleet_id ?? null, kind, until, why, by]);
    return { sentence: `${driver ? `${p.name}\u2019s licence` : `${PAPERS[kind]} of ${c.plate}`} is set aside until ${until}: ${why}. It comes back on the list the day after.` };
  }));

  /* ── the car has a new plate ── */
  app.post('/api/cars/plate', write(async (tq, b, by, { fleet }) => {
    await start(tq);
    const c = await carFor(tq, b.plate, fleet); const now = normPlate(String(b.new_plate || '')); const from = day(b.from_day, 'The first day on the new plate');
    if (!now) no('Type the new plate.');
    if (!/^[A-Z0-9]{2,12}$/.test(now)) no('A plate is letters and digits, like A12345.');
    if (now === c.plate) no('That is the plate it already carries.');
    if (from > dubaiIso()) no('The first day on the new plate is in the future.');
    const why = reason(b.why, 'Say why the plate changed, in a few words.');
    const cur = c.plates.find((p) => !p.to) || c.plates.at(-1);
    if (cur.from && from <= cur.from) no(`${c.plate} is on the car only since ${cur.from}. The new plate must start after that.`);
    if (cur.to && from <= cur.to) no(`${c.plate} was on the car until ${cur.to}. The new plate must start after that.`);
    if (!cur.to) await tq(`UPDATE car_plate SET to_day = $2::date WHERE id = $1`, [cur.id, addDays(from, -1)]);
    await tq(`INSERT INTO car_plate (car_id, plate, fleet_id, from_day, source, why, entered_by) VALUES ($1,$2,$3,$4::date,'typed',$5,$6)`, [c.id, now, c.fleet_id, from, why, by]);
    /* The company's figures of a closed month stay. Which car a booking or a
       bill of that month sits on is read from the plates, so it does move, and
       shutNote's "keeps its figures" would have been half true (review,
       2026-12-25). */
    const shut = (await closedMonths(tq)).filter((m) => monthEnd(m.month) >= from).map((m) => monthName(m.month));
    const checks = shut.length ? [{ ok: false, text: `${shut.length === 1 ? `${shut[0]} is closed` : `${shut.length} closed months are after that day`}. The company\u2019s figures do not change, but what is on ${now} and on ${c.plate} in ${shut.length === 1 ? 'it' : 'them'} is put on this car.` }] : [];
    return { plate: now, checks, sentence: `The car carries ${now} from ${from}. Before that it was ${c.plate}. Its history, costs and papers are one car\u2019s.` };
  }));

  /* ── the car leaves us ──
     A SALE (docs/MASTER-PLAN.md Stage 10) says who bought it, and its price
     above the limit waits for a second person: until then the car is gone and
     what the sale won or lost is not known. A mistake is corrected, never
     deleted: `corrects` names the row that is wrong, which is taken back with
     the reason in the same moment the right one is written. */
  app.post('/api/cars/end', write(async (tq, b, by, { dry, fleet }) => {
    await start(tq);
    const fixes = blank(b.corrects) ? null : Number(id(b.corrects, 'That row'));
    const c = await carFor(tq, b.plate, fleet, { left: fixes != null }); const was = fixes == null ? null : c.end;
    if (fixes != null && was?.id !== fixes) missing(`That is not how ${c.plate} left us any more. Open the page again.`);
    const kind = String(b.kind || ''); if (!ENDS[kind]) no('Say whether it was sold, given back or written off.');
    const on = day(b.on_day, 'The day it left'); if (on > dubaiIso()) no('The day it left is in the future.');
    const price = kind === 'sold' ? money(b.price, 'What it sold for') : null; if (kind !== 'sold' && !blank(b.price)) no('Only a sale has a price.');
    const whom = text(b.to_whom, 'Who has it now', 120); if (kind === 'sold' && !whom) no('Type who bought it.');
    const why = kind === 'sold' ? text(b.why, 'The note') : reason(b.why);
    if (was) {
      const fix = reason(b.fix_why, 'Say what was wrong. It is kept with your name.');
      const shut = was.kind === 'sold' ? await saleLocked(tq, was) : null; if (shut) clash(shut);
      if (was.kind === kind && was.on === on && was.price === price && (was.to_whom || null) === whom && (was.why || null) === (why || null)) clash('Nothing is different from what is recorded.');
      await tq(`UPDATE car_end SET undone_by = $2, undone_at = clock_timestamp(), undone_why = $3 WHERE id = $1`, [was.id, by, `Corrected: ${fix}`]);
    }
    const held = (await holdings(tq)).get(c.id) || []; const h = held.filter((x) => x.from <= on).at(-1) || null;
    if (h && kind === 'sold' && ['leased', 'investor'].includes(h.held_as)) no(`${c.plate} is ${h.held_as === 'leased' ? 'leased' : 'an investor\u2019s'}, so it is given back and not sold.`);
    if (held.some((x) => x.from > on)) no('It is recorded as ours from a later day than that. Check the dates.');
    const [t] = await tq(`SELECT count(*)::int AS n, ${ymd(`(max(requested_at) AT TIME ZONE 'Asia/Dubai')::date`)} AS last FROM trip_norm WHERE plate = ANY($1::text[]) AND is_booking AND requested_at >= (($2::date + 1)::timestamp AT TIME ZONE 'Asia/Dubai')`, [c.plates.map((p) => p.plate), on]);
    const need = price == null ? { needs: false, why: null } : await second(tq, { second_person: 'above_limit' }, price, dubaiIso());
    const pic = was && blank(b.receipt_sha) && blank(b.no_proof_why) && kind === 'sold' && was.kind === 'sold' ? { sha: was.receipt_sha, why: was.no_proof_why } : await proof(tq, { needs_proof: kind === 'sold', label: 'A sale' }, b, dry);
    const [row] = await tq(`INSERT INTO car_end (car_id, fleet_id, kind, on_day, price, to_whom, receipt_sha, no_proof_why, why, needs_second, second_why, corrects_id, entered_by) VALUES ($1,$2,$3,$4::date,$5::numeric,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING id::int AS id`,
      [c.id, c.fleet_id, kind, on, price, whom, pic.sha, pic.why, why, need.needs, need.needs ? need.why : null, was?.id ?? null, by]);
    const s = kind === 'sold' ? (await soldIn(tq, { from: '2000-01-01', to: '2100-01-01' })).find((x) => x.id === row.id) : null;
    const w = s ? { worth: s.worth, missing: s.worth == null } : bookWorth(c, held, await carSettings(tq), on, on); const worth = w.worth == null ? null : w.worth / 100;
    const [bills] = await tq(`SELECT coalesce(sum(value), 0)::float AS v FROM (${bookByPlateSql}) x WHERE x.category = '${SALE_COST}' AND x.plate = ANY($4::text[])`, ['2000-01-01', '2100-01-01', null, c.plates.map((p) => p.plate)]);
    const gain = worth == null || price == null ? null : r2(price - worth); const month = s ? monthName(s.month) : null;
    /* A year's premium does not stop with the car. "It costs nothing after that
       day" was printed over a car whose insurance went on being spread, day by
       day, on the months after the sale (review, 2026-12-25). */
    const past = await tq(`SELECT k.label, e.gross::float AS gross, ${ymd('e.service_to')} AS to FROM cost_entry e JOIN cost_category k ON k.code = e.category
        WHERE e.plate = ANY($1::text[]) AND e.service_to > $2::date AND e.service_from <= $2::date AND e.reverses_id IS NULL AND ${COUNTED('e')} AND NOT ${UNDONE('e')} ORDER BY e.service_to DESC, e.id LIMIT 6`, [c.plates.map((p) => p.plate), on]);
    const checks = [t.n ? { ok: false, text: `${some(t.n, 'booking is', 'bookings are')} on this plate after ${on}, the last on ${t.last}. Check the day.` } : { ok: true, text: 'No booking is on its plate after that day.' },
      ...(s && worth == null ? [{ ok: false, text: `${((t) => t.charAt(0).toUpperCase() + t.slice(1))(String(s.worth_why || s.missing_text))}. Until it is, what the sale won or lost is not known either.` }] : []),
      ...(!s && worth ? [{ ok: false, text: `In the books it is still worth ${aed(worth)}. ${kind === 'written_off' ? 'What an insurer pays for it is recorded nowhere yet, so that amount is on no line of the Income Statement.' : 'That amount is on no line of the Income Statement.'}` }] : []),
      ...past.map((x) => ({ ok: false, text: `${x.label} of ${aed(x.gross)} covers days until ${x.to}, and those after ${on} still count as a cost. If money comes back, undo that bill and record what was kept.` })),
      ...(need.why ? [{ ok: !need.needs, text: need.why }] : []),
      ...(pic.why ? [{ ok: false, text: `No picture: ${pic.why}` }] : []), ...(s?.late ? [{ ok: false, text: `${monthName(on.slice(0, 7) + '-01')} is closed and keeps its figures, so this counts in ${month}. ${monthName(on.slice(0, 7) + '-01')} already holds what the car lost in value to its end.` }] : s ? [] : await shutNote(tq, on))];
    const said = gain == null ? '' : ` That is a ${gain < 0 ? 'loss' : 'gain'} of ${aed(Math.abs(gain))} against the ${aed(worth)} it was worth in the books on ${s.worth_day}, before what it cost to sell.`;
    return { id: dry ? null : row.id, worth, worth_day: s?.worth_day ?? on, price, gain, costs: r2(bills?.v), month: s?.month ?? null, needs_second: need.needs, checks,
      sentence: `${was ? 'Corrected. ' : ''}${c.plate}: ${ENDS[kind].toLowerCase()} on ${on}${price == null ? '' : ` to ${whom} for ${aed(price)}`}.${said}${need.needs ? ' It counts when a second person approves the price.' : ''} From the day after it loses no value, is asked for no bill and is on no list of cars to use.${past.length ? ` ${past.length === 1 ? 'One bill' : `${past.length} bills`} already recorded ${past.length === 1 ? 'runs' : 'run'} past that day and still ${past.length === 1 ? 'counts' : 'count'}.` : ''}` };
  }));

  /* ── the rules the page works by ── */
  app.post('/api/cars/setting', write(async (tq, b, by, { fleet }) => {
    const key = String(b.key || ''); const S = SETTINGS[key]; if (!S) no('That setting is not one we know.');
    if (fleet) no('This is one setting for the whole company. Your access covers one fleet.');
    const s = String(b.value ?? '').trim(); if (!/^\d{1,3}(\.\d{1,2})?$/.test(s)) no('Type a number.');
    const v = Number(s); if (v < S.min || v > S.max || (S.whole && !Number.isInteger(v))) no(`Type a ${S.whole ? 'whole ' : ''}number from ${S.min} to ${S.max}.`);
    const from = blank(b.effective_from) ? dubaiIso() : day(b.effective_from, 'The day it starts'); const why = reason(b.why);
    const shut = (await holdOpen(tq)).filter((c) => monthEnd(c.month) >= from); const first = !(await carSettings(tq)).of(key).length;
    /* The first rule there is may start at any day: a closed month reads the
       rules as they stood when it was closed. A later one that starts inside a
       closed month would say something about it that is not true. */
    if (shut.length && !first) clash(`${monthName(shut.at(-1).month)} is closed. Start it on ${nextMonth(shut.at(-1).month)} or later.`);
    const was = (await carSettings(tq)).on(key, from);
    await tq(`INSERT INTO car_setting (key, value, effective_from, set_by, why) VALUES ($1,$2::numeric,$3::date,$4,$5)`, [key, v, from, by, why]);
    return { key, value: v, sentence: `${S.label}: ${was ? `from ${S.say(was.value)} to ` : ''}${S.say(v)}, from ${from}.${key === 'paper_warn_days' ? '' : first ? ' It is the first rule, so every car we already have follows it.' : ' It is for cars we get from that day. The cars already here keep the rule they started with.'}` };
  }));

  /* ── the second person, and taking a row back ── */
  app.post('/api/cars/approve', write(async (tq, b, by, { fleet, ip }) => {
    await start(tq);
    if (!blank(b.sheet_id)) {
      const [s] = await tq(`SELECT id::int AS id, file_name, loaded_by, cost_ids FROM car_sheet WHERE id = $1::bigint AND ($2::text IS NULL OR fleet_id = $2)`, [id(b.sheet_id, 'That list'), fleet]); if (!s) missing('There is no such list.');
      refuseOwn(no, by, s.loaded_by, 'A second person must approve it: you loaded it yourself.');
      const rows = await tq(`UPDATE car_holding SET approved_by = $2, approved_at = clock_timestamp() WHERE sheet_id = $1 AND needs_second AND approved_at IS NULL AND undone_at IS NULL RETURNING id`, [s.id, by]);
      let costs = 0;
      const wait = s.cost_ids.length ? await tq(`SELECT e.id::int AS id FROM cost_entry e WHERE e.id = ANY($1::bigint[]) AND e.needs_second AND e.approved_by IS NULL AND e.refused_by IS NULL ORDER BY e.id`, [s.cost_ids]) : [];
      for (const w of wait) { await hands.answerCost(tq, { id: w.id, answer: 'approve' }, by, { fleet, ip }); costs += 1; }
      if (!rows.length && !costs) clash('Nothing on that list waits any more.');
      return { sentence: `Approved: ${some(rows.length, 'car price')} and ${some(costs, 'premium')} from "${s.file_name}".` };
    }
    if (!blank(b.end_id)) {
      const [e] = await tq(`SELECT e.id::int AS id, e.price::float AS price, e.entered_by, e.needs_second, e.approved_by, e.undone_at FROM car_end e WHERE e.id = $1::bigint AND ($2::text IS NULL OR e.fleet_id = $2) FOR UPDATE`, [id(b.end_id, 'That sale'), fleet]);
      if (!e || e.undone_at) missing('There is no such sale.'); if (!e.needs_second || e.approved_by) clash('That sale does not wait for anybody.');
      refuseOwn(no, by, e.entered_by, 'A second person must approve it: you entered it yourself.');
      await tq(`UPDATE car_end SET approved_by = $2, approved_at = clock_timestamp() WHERE id = $1`, [e.id, by]);
      return { sentence: `Approved: the sale for ${aed(e.price)}. What it won or lost counts from now.` };
    }
    const [h] = await tq(`SELECT h.id::int AS id, h.car_id::int AS car_id, h.price::float AS price, h.entered_by, h.needs_second, h.approved_by, h.undone_at FROM car_holding h WHERE h.id = $1::bigint AND ($2::text IS NULL OR h.fleet_id = $2) FOR UPDATE`, [id(b.id, 'That price'), fleet]);
    if (!h || h.undone_at) missing('There is no such price.'); if (!h.needs_second || h.approved_by) clash('That price does not wait for anybody.');
    refuseOwn(no, by, h.entered_by, 'A second person must approve it: you entered it yourself.');
    await tq(`UPDATE car_holding SET approved_by = $2, approved_at = clock_timestamp() WHERE id = $1`, [h.id, by]);
    return { sentence: `Approved: the price of ${aed(h.price)}. The value the car loses counts from now.` };
  }));
  const UNDO = { holding: ['car_holding', 'The ownership'], contract: ['car_contract', 'The contract'], paper: ['car_paper', 'The paper'], exception: ['paper_exception', 'The exception'], end: ['car_end', 'The day it left'], plate: ['car_plate', 'The plate'], handover: ['car_handover', 'The handover'] };
  app.post('/api/cars/undo', write(async (tq, b, by, { fleet }) => {
    await start(tq);
    const U = UNDO[String(b.what || '')]; if (!U) no('Say what is taken back.'); const why = reason(b.why, 'Say why it is taken back. It is kept with your name.');
    const [r] = await tq(`SELECT * FROM ${U[0]} WHERE id = $1::bigint AND ($2::text IS NULL OR fleet_id = $2) FOR UPDATE`, [id(b.id, 'That row'), fleet]);
    if (!r) missing('There is no such row.'); if (r.undone_at) clash(`It was already taken back by ${r.undone_by}.`);
    if (b.what === 'end' && r.kind === 'sold') { const e = (await readCars(tq)).cars.find((x) => x.end?.id === Number(r.id))?.end; const shut = e ? await saleLocked(tq, e) : null; if (shut) clash(shut); }
    if (b.what === 'plate') {
      if (r.source !== 'typed') no('That plate came from the vehicle records. Type the right plate and day instead.');
      const [first] = await tq(`SELECT 1 AS yes FROM car_added WHERE car_plate_id = $1 AND undone_at IS NULL`, [r.id]);
      if (first) no('The car was added with that plate. If the plate was typed wrong, take the car back on Add a car and add it again. If it has a new plate, record the new one.');
      const [before] = await tq(`SELECT id::int AS id FROM car_plate WHERE car_id = $1 AND undone_at IS NULL AND to_day = $2::date - 1`, [r.car_id, r.from_day]);
      await tq(`UPDATE car_plate SET undone_by = $2, undone_at = clock_timestamp(), undone_why = $3 WHERE id = $1`, [r.id, by, why]);
      if (before) {
        /* A last day is written once, so the plate it had before comes back as a new row. */
        const [o] = await tq(`UPDATE car_plate SET undone_by = $2, undone_at = clock_timestamp(), undone_why = $3 WHERE id = $1 RETURNING plate, fleet_id, from_day, source`, [before.id, by, 'Its last day was taken back.']);
        await tq(`INSERT INTO car_plate (car_id, plate, fleet_id, from_day, source, why, entered_by) VALUES ($1,$2,$3,$4,$5,$6,$7)`, [r.car_id, o.plate, o.fleet_id, o.from_day, o.source, 'The change of plate was taken back.', by]);
      }
    } else await tq(`UPDATE ${U[0]} SET undone_by = $2, undone_at = clock_timestamp(), undone_why = $3 WHERE id = $1`, [r.id, by, why]);
    return { sentence: `${U[1]} is taken back: ${why}. It stays on the car\u2019s history with your name.` };
  }));

  /* ── one spreadsheet of all cars ── */
  app.post('/api/cars/sheet', SHEET_BODY, wrap((req, res) => {
    let b; try { b = JSON.parse(String(req.query.about || '{}')); } catch { b = {}; }
    return run(req, res, b, async (tq, _b, by, { dry, fleet, ip }) => {
      const bytes = Buffer.isBuffer(req.body) ? req.body : null; if (!bytes?.length) no('The file arrived empty. Choose a CSV or an Excel file.');
      const name = text(String(b.name || '').split(/[\\/]/).pop(), 'The file name', 200) || 'cars';
      const table = readTable(bytes, { sheet: b.sheet || null }); if (table.refused) no(table.refused.replace('Download the statement as', 'Save the list as'));
      const guess = proposeColumns(table.rows); const file = { name, sheet: table.sheet, sheets: table.sheets, rows: table.rows.slice(guess.header + 1).filter((r) => r.some((c) => c != null && String(c).trim() !== '')).length, guess };
      if (!b.map) return { step: 'columns', file };
      const map = { ...guess, ...b.map, columns: { ...guess.columns, ...(b.map.columns || {}) } };
      const got = readCarRows(table.rows, map); if (got.refused) no(got.refused, { file, step: 'columns' });
      await start(tq);
      const sha = fingerprint(bytes); const [held] = await tq(`SELECT file_name, loaded_by, ${ymd(`(loaded_at AT TIME ZONE 'Asia/Dubai')`)} AS on FROM car_sheet WHERE file_sha = $1 ORDER BY id DESC LIMIT 1`, [sha]);
      const [{ id: sheetId }] = await tq(`SELECT nextval(pg_get_serial_sequence('car_sheet', 'id'))::int AS id`);
      const saved = []; const same = []; const refused = []; const made = []; const seen = new Map(); let worth = 0; const fresh = []; const otherVin = [];
      for (const r of got.rows) {
        const say = (why) => refused.push({ row: r.row, plate: r.plate || null, why });
        if (r.bad.length) { say(r.bad.join('; ')); continue; }
        if (seen.has(r.plate)) { say(`${r.plate} is also on row ${seen.get(r.plate)}`); continue; }
        seen.set(r.plate, r.row);
        const why = `From the list of all cars, ${name}, row ${r.row}`; const opt = { dry, sheet: { id: sheetId, why } }; const did = []; const mine = []; let kept = 0; let price = 0;
        await tq('SAVEPOINT car_row');
        try {
          /* A plate we do not have, with a VIN beside it, is a new car. */
          const have = r.vin || r.make || r.model ? (await readCars(tq)).carNamed(r.plate) : true;
          if (!have || have.end) { if (!r.vin) no(`${r.plate} is not on our car list. To add it, fill in the VIN, make, model, year, fleet and first day`); await addCar(tq, r, by, { fleet, sheet: why }); did.push('new car'); fresh.push(r.plate); }
          else if (r.vin && have !== true && vinOf(r.vin) !== have.vin) otherVin.push(r.plate);
          const c = await carFor(tq, r.plate, fleet);
          const put = (x, what) => { if (x.same) kept += 1; else did.push(what); return x; };
          if (r.held_as) {
            if (!r.from_day) no('there is no day we got the car');
            const x = put(await addHolding(tq, c, r, by, opt), HELD[r.held_as].toLowerCase()); if (!x.same) { price = r.price || 0; if (x.needs_second) mine.push({ waits: true, price: true }); }
          } else if (r.price || r.from_day) no('it says what the car cost or since when, and not how it is held');
          if (r.registration_to) put(await addPaper(tq, c, { kind: 'registration', valid_to: r.registration_to, number: r.registration_no }, by, opt), 'registration');
          if (r.permit_to) put(await addPaper(tq, c, { kind: 'rta_permit', valid_to: r.permit_to }, by, opt), 'RTA permit');
          if (r.insurance_to) put(await addPaper(tq, c, { kind: 'insurance', valid_from: r.insurance_from, valid_to: r.insurance_to, number: r.policy_no, issuer: r.insurer }, by, opt), 'insurance');
          if (r.contract_total) {
            if (!['leased', 'financed'].includes(r.held_as || '')) no('it has a contract, and is not leased or financed');
            put(await addContract(tq, c, { kind: r.held_as === 'leased' ? 'lease' : 'loan', total: r.contract_total, borrowed: r.held_as === 'financed' ? r.contract_borrowed : null, deposit: r.contract_deposit, monthly: r.contract_monthly, count: r.contract_count, first_due: r.contract_first, number: r.contract_no,
              supplier: { name: r.contract_with } }, by, opt), 'contract');
          }
          if (r.premium) {
            if (!r.insurance_from || !r.insurance_to) no('it has a premium and not the first and last day it covers');
            if (r.premium_vat == null) no('it has a premium and no VAT. Type 0 if the bill shows none');
            const [there] = await tq(`SELECT e.id FROM cost_entry e WHERE e.category = 'car_insurance' AND e.plate = ANY($1::text[]) AND e.service_from = $2::date AND e.service_to = $3::date AND e.reverses_id IS NULL AND e.refused_by IS NULL AND e.gross = $4::numeric
                AND NOT EXISTS (SELECT 1 FROM cost_entry x WHERE x.reverses_id = e.id AND x.refused_by IS NULL) LIMIT 1`, [c.plates.map((p) => p.plate), r.insurance_from, r.insurance_to, r2(r.premium + r.premium_vat)]);
            if (there) kept += 1;
            else {
              const x = await hands.recordCost(tq, { category: 'car_insurance', belongs_to: 'car', plate: plateOn(c, r.insurance_from), bill_date: r.insurance_from < dubaiIso() ? r.insurance_from : dubaiIso(), service_from: r.insurance_from, service_to: r.insurance_to, net: r.premium, vat: r.premium_vat,
                supplier: r.insurer ? { name: r.insurer, kind: 'insurer' } : null, invoice_number: null, description: `Insurance${r.policy_no ? `, policy ${r.policy_no}` : ''}`, no_proof_why: why, late: true, allow_duplicate: true }, by, { dry: false, fleet, ip });
              mine.push({ id: x.id, waits: x.needs_second, gross: x.gross }); did.push('premium');
            }
          }
          await tq('SET CONSTRAINTS ALL IMMEDIATE'); await tq('SET CONSTRAINTS ALL DEFERRED');
          await tq('RELEASE SAVEPOINT car_row');
          made.push(...mine); worth += price;
          if (did.length) saved.push({ row: r.row, plate: c.plate, what: did, same: kept }); else if (kept) same.push({ row: r.row, plate: c.plate }); else say('nothing beside the plate is filled in');
        } catch (e) {
          if (!(e instanceof Refusal) && e?.code !== 'P0001') throw e;
          await tq('ROLLBACK TO SAVEPOINT car_row'); await tq('RELEASE SAVEPOINT car_row');
          if (fresh.at(-1) === r.plate) fresh.pop();
          say(e.message.replace(/\.$/, ''));
        }
      }
      const costs = made.filter((c) => c.id != null);
      if (saved.length) await tq(`INSERT INTO car_sheet (id, fleet_id, file_name, file_sha, rows_read, rows_saved, rows_same, rows_refused, refused, cost_ids, loaded_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,$10::jsonb,$11)`,
        [sheetId, fleet, name, sha, got.rows.length, saved.length, same.length, refused.length, JSON.stringify(refused.slice(0, 500)), JSON.stringify(costs.map((c) => c.id)), by]);
      const { cars } = await readCars(tq, { fleet }); const on = new Set(got.rows.map((r) => r.plate)); const absent = cars.filter((c) => !c.end && !c.plates.some((p) => on.has(p.plate))).map((c) => c.plate);
      const waits = made.filter((c) => c.waits).length; const premiums = r2(costs.reduce((a, c) => a + c.gross, 0));
      return { step: 'read', file, map, read: got.rows.length, saved, same, refused, absent, fresh, checks: [
        { ok: !refused.length, text: refused.length ? `${some(refused.length, 'row is', 'rows are')} refused, each with its reason below. The other rows ${dry ? 'would go' : 'went'} in.` : 'Every row was understood.' },
        { ok: !absent.length, text: absent.length ? `${some(absent.length, 'car')} of ours ${absent.length === 1 ? 'is' : 'are'} not on this list.` : 'Every car of ours is on the list.' },
        ...(fresh.length ? [{ ok: true, text: `${some(fresh.length, 'new car')} ${dry ? 'would be' : fresh.length === 1 ? 'was' : 'were'} added to our car list: ${fresh.slice(0, 8).join(', ')}${fresh.length > 8 ? ` and ${fresh.length - 8} more` : ''}.` }] : []),
        ...(otherVin.length ? [{ ok: false, text: `${some(otherVin.length, 'row has', 'rows have')} another VIN than the one we hold for that plate, and it was not used: ${otherVin.slice(0, 8).join(', ')}.` }] : []),
        ...(held ? [{ ok: false, text: `This same file was loaded before by ${held.loaded_by} on ${held.on}. Rows that are already in change nothing.` }] : []),
        ...(waits ? [{ ok: false, text: `${some(waits, 'amount')} above the limit ${waits === 1 ? 'waits' : 'wait'} for a second person. One answer covers the whole list.` }] : []),
        ...(costs.length ? [{ ok: true, text: `${some(costs.length, 'premium')}, ${aed(premiums)} with VAT, ${dry ? 'would go' : 'went'} into the cost book, spread over the days covered.` }] : [])],
      sentence: `${fresh.length ? `${some(fresh.length, 'new car')} added. ` : ''}${some(saved.length, 'car')} ${dry ? 'would be' : saved.length === 1 ? 'was' : 'were'} updated, ${same.length} already the same, ${refused.length} refused, of ${some(got.rows.length, 'row')}.${worth ? ` Prices come to ${aed(worth)}.` : ''}` };
    });
  }));

  /* ── reads ── */
  app.get('/api/cars/form', read(async (req) => {
    const fleet = fleetOf(req); const today = dubaiIso();
    const [{ cars }, rules, held, suppliers, sheets, papers, contracts] = await Promise.all([readCars(q, { fleet }), carSettings(q), holdings(q), q(`SELECT id::int AS id, name, kind FROM supplier WHERE retired_at IS NULL ORDER BY lower(name)`),
      q(`SELECT id::int AS id, file_name, rows_read, rows_saved, rows_same, rows_refused, refused, loaded_by, ${ymd(`(loaded_at AT TIME ZONE 'Asia/Dubai')`)} AS loaded_on,
             (SELECT count(*)::int FROM car_holding h WHERE h.sheet_id = s.id AND h.needs_second AND h.approved_at IS NULL AND h.undone_at IS NULL)
               + (SELECT count(*)::int FROM cost_entry e WHERE e.id IN (SELECT value::text::bigint FROM jsonb_array_elements(s.cost_ids)) AND e.needs_second AND e.approved_by IS NULL AND e.refused_by IS NULL) AS waiting
           FROM car_sheet s WHERE ($1::text IS NULL OR fleet_id = $1) ORDER BY id DESC LIMIT 20`, [fleet]),
      q(`SELECT car_id::int AS car_id, count(*)::int AS n FROM car_paper WHERE undone_at IS NULL GROUP BY 1`), q(`SELECT car_id::int AS car_id, count(*)::int AS n FROM car_contract WHERE undone_at IS NULL GROUP BY 1`)]);
    const np = new Map(papers.map((x) => [x.car_id, x.n])); const nc = new Map(contracts.map((x) => [x.car_id, x.n]));
    const rows = cars.map((c) => { const h = (held.get(c.id) || []).at(-1) || null; const x = h ? lossOf(h, rules) : null;
      return { plate: c.plate, fleet_id: c.fleet_id, name: c.name, left: c.end ? c.end.on : null, end: c.end ? { id: c.end.id, kind: c.end.kind, on: c.end.on, price: c.end.price, to_whom: c.end.to_whom, why: c.end.why, waiting: c.end.waiting, second_why: c.end.second_why, by: c.end.by } : null, held_as: h?.held_as ?? null, held_name: h?.name ?? null, since: h?.from ?? null, price: h?.price ?? null, holding_id: h?.id ?? null, waiting: !!h?.waiting, entered_by: h?.entered_by ?? null, second_why: h?.waiting ? h.second_why : null, sheet_id: h?.sheet_id ?? null, papers: np.get(c.id) || 0, contracts: nc.get(c.id) || 0, missing: !h ? 'not_said' : h.held_as === 'leased' && !nc.get(c.id) ? 'no_contract' : x?.missing || null }; });
    const set = Object.entries(SETTINGS).map(([key, S]) => ({ key, label: S.label, min: S.min, max: S.max, unit: key === 'depreciation_resale_pct' ? '%' : key === 'paper_warn_days' ? 'days' : 'years', now: rules.on(key, today, { first: true }), all: rules.of(key).map((r) => ({ value: r.value, since: r.since, set_by: r.set_by, why: r.why })) }));
    return { today, cars: rows, suppliers, settings: set, held: Object.entries(HELD).map(([code, label]) => ({ code, label })), papers: [...Object.entries(PAPERS).map(([code, label]) => ({ code, label })), { code: 'other', label: 'Another paper' }], ends: Object.entries(ENDS).map(([code, label]) => ({ code, label })),
      columns: SHEET_FIELDS.map(({ key, label, note }) => ({ key, label, note, need: key === 'plate' })), sheets };
  }));

  /* ── the cars sold, and what each won or lost ──
     The rows are api/car_sales.js's and the total is the Income Statement's own
     line for the same dates (api/cost_statement.js), so the page and the
     statement cannot give two answers. */
  app.get('/api/cars/sales', read(async (req) => {
    const fleet = fleetOf(req); const [a, z] = range(req); const st = await costStatement(q, { from: a, to: z, fleet }); const { from, to } = st;
    const line = st.operating_costs.find((l) => l.key === 'car_sales') || null; const all = { from: '2000-01-01', to: '2100-01-01', fleet };
    const [{ cars }, ever, bills, held, rules, back] = await Promise.all([readCars(q, { fleet }), soldIn(q, all), q(`SELECT x.plate, sum(x.value)::float AS value, sum(x.entries)::int AS n FROM (${bookByPlateSql}) x WHERE x.category = '${SALE_COST}' GROUP BY 1 ORDER BY 1`, [from, to, fleet]), holdings(q), carSettings(q),
      q(`SELECT e.id::int AS id, e.car_id::int AS car_id, e.kind, ${ymd('e.on_day')} AS on, e.price::float AS price, e.to_whom AS buyer, e.entered_by, ${ymd(`(e.undone_at AT TIME ZONE 'Asia/Dubai')`)} AS taken_on, e.undone_by AS taken_by, e.undone_why AS why, EXISTS (SELECT 1 FROM car_end n WHERE n.corrects_id = e.id) AS corrected
           FROM car_end e WHERE e.undone_at IS NOT NULL AND ($1::text IS NULL OR e.fleet_id = $1) ORDER BY e.undone_at DESC, e.id DESC LIMIT 200`, [fleet])]);
    const inIt = new Set((await soldIn(q, { from, to, fleet })).map((s) => s.id)); const billed = new Map(bills.map((b) => [b.plate, Number(b.value)]));
    const rows = ever.filter((s) => inIt.has(s.id)).map((s) => { let costs = 0; for (const p of s.plates) { costs += Math.round((billed.get(p) || 0) * 100); billed.delete(p); }
      const { plates: _p, car_id: _c, worth, gain, price, ...x } = s; return { ...x, month_name: monthName(s.month), price: price / 100, worth: worth == null ? null : worth / 100, costs: costs / 100, gain: gain == null ? null : (gain - costs) / 100 }; });
    const nameOf = new Map(cars.map((c) => [c.id, c.plate]));
    return { today: dubaiIso(), from, to, fleet, whole_months: st.whole_months, sales: rows,
      other_costs: [...billed].filter(([, v]) => v).map(([plate, value]) => ({ plate, value: r2(value) })),
      line: line ? { value: line.value, state: line.state, state_text: line.state_text, absent_reason: line.absent_reason ?? null, note: line.note, aside: line.set_aside } : null,
      waiting: ever.filter((s) => s.waiting).map((s) => ({ id: s.id, plate: s.plate, on: s.on, price: s.price / 100, by: s.by, why: s.second_why })), ever: ever.length,
      left: cars.filter((c) => c.end && c.end.kind !== 'sold' && c.end.on >= from && c.end.on <= to).map((c) => { const w = bookWorth(c, held.get(c.id), rules, c.end.on, c.end.on); return { id: c.end.id, plate: c.plate, name: c.name, fleet_id: c.fleet_id, kind: c.end.kind, label: ENDS[c.end.kind], on: c.end.on, why: c.end.why, to_whom: c.end.to_whom, by: c.end.by, worth: w.worth == null ? null : w.worth / 100, not_ours: !!w.none }; }),
      taken_back: back.map(({ car_id, ...r }) => ({ ...r, label: ENDS[r.kind], plate: nameOf.get(car_id) || null })) };
  }));

  app.get('/api/cars/papers', read(async (req) => {
    const [due, licences] = await Promise.all([papersDue(q, { fleet: fleetOf(req) }), licenceExceptions(q)]);
    return { ...due, licence_exceptions: licences };
  }));

  app.get('/api/cars/profit', read(async (req) => {
    const [from, to] = range(req); const r = await statement({ from, to, fleet: fleetOf(req), gate: await payGate(q, req) });
    /* The day-by-day of each car is the car page's; 139 of them here is a
       megabyte nobody draws. */
    return { ...r, cars: r.cars.map(({ by_day: _d, ...c }) => c) };
  }));

  /* A plate our car list has never had (an old plate on an old booking) has a
     page of its own and no file. `soft` answers that as a fact, so the page can
     say it; the workbook, which would be empty, still refuses. */
  const fileOf = async (plate, fleet, soft = false) => {
    const { cars, carNamed } = await readCars(q, { fleet }); const c = carNamed(normPlate(String(plate || '')) || '');
    if (soft && (!c || !cars.includes(c))) return { today: dubaiIso(), plate: normPlate(String(plate || '')) || '', known: false, fleet_id: null, name: null, plates: [], holdings: [], now: null, contracts: [], papers: null, warn_days: null, end: null, handovers: [], history: [], history_total: 0, first_booking: null, last_booking: null };
    if (!c || !cars.includes(c)) missing(`${normPlate(String(plate || '')) || 'That plate'} is not on our car list${fleet ? ' for your fleet' : ''}.`);
    const today = dubaiIso(); const none = c.id == null; const cid = none ? 0 : c.id;
    const [rules, allHeld, contracts, inst, leases, papers, visits, handovers, taken, first, spent] = await Promise.all([carSettings(q), holdings(q),
      q(`SELECT c.id::int AS id, c.kind, c.number, s.name AS supplier, c.supplier_id::int AS supplier_id, ${ymd('c.signed_on')} AS signed_on, ${ymd('c.ends_on')} AS ends_on, c.total::float AS total, c.borrowed::float AS borrowed, c.receipt_sha, c.no_proof_why, c.note, c.entered_by, ${ymd(`(c.entered_at AT TIME ZONE 'Asia/Dubai')`)} AS entered_on
           FROM car_contract c LEFT JOIN supplier s ON s.id = c.supplier_id WHERE c.car_id = $1 AND c.undone_at IS NULL ORDER BY c.signed_on`, [cid]),
      q(`SELECT i.id::int AS id, i.contract_id::int AS contract_id, i.n, ${ymd('i.due_on')} AS due_on, ${ymd('i.covers_from')} AS covers_from, ${ymd('i.covers_to')} AS covers_to, i.amount::float AS amount FROM car_instalment i JOIN car_contract c ON c.id = i.contract_id WHERE c.car_id = $1 AND c.undone_at IS NULL ORDER BY i.contract_id, i.n`, [cid]),
      q(`SELECT * FROM (${leaseSql}) x WHERE car_id = $3`, ['2000-01-01', '2100-01-01', cid]),
      papersDue(q, { fleet, plate: c.plate }),
      q(`SELECT v.id::int AS id, v.plate, v.kind, v.reason, v.work_type, v.state, ${ymd(`(v.in_at AT TIME ZONE 'Asia/Dubai')`)} AS in_on, ${ymd(`(v.back_at AT TIME ZONE 'Asia/Dubai')`)} AS back_on, g.name AS garage FROM garage_visit v LEFT JOIN garage g ON g.id = v.garage_id
          WHERE v.plate = ANY($1::text[]) AND v.voided_at IS NULL ORDER BY v.in_at DESC LIMIT 200`, [c.plates.map((p) => p.plate)]),
      handoversOf(q, { cars: [cid] }),
      q(`SELECT 'holding' AS what, ${ymd(`(undone_at AT TIME ZONE 'Asia/Dubai')`)} AS day, undone_by AS by, undone_why AS why FROM car_holding WHERE car_id = $1 AND undone_at IS NOT NULL
         UNION ALL SELECT 'contract', ${ymd(`(undone_at AT TIME ZONE 'Asia/Dubai')`)}, undone_by, undone_why FROM car_contract WHERE car_id = $1 AND undone_at IS NOT NULL
         UNION ALL SELECT 'paper', ${ymd(`(undone_at AT TIME ZONE 'Asia/Dubai')`)}, undone_by, undone_why FROM car_paper WHERE car_id = $1 AND undone_at IS NOT NULL
         UNION ALL SELECT 'end', ${ymd(`(undone_at AT TIME ZONE 'Asia/Dubai')`)}, undone_by, undone_why FROM car_end WHERE car_id = $1 AND undone_at IS NOT NULL
         UNION ALL SELECT 'plate', ${ymd(`(undone_at AT TIME ZONE 'Asia/Dubai')`)}, undone_by, undone_why FROM car_plate WHERE car_id = $1 AND undone_at IS NOT NULL AND source = 'typed'`, [cid]),
      q(`SELECT ${ymd(`(min(requested_at) AT TIME ZONE 'Asia/Dubai')::date`)} AS first, ${ymd(`(max(requested_at) AT TIME ZONE 'Asia/Dubai')::date`)} AS last FROM trip_norm WHERE plate = ANY($1::text[]) AND is_booking`, [c.plates.map((p) => p.plate)]),
      q(`SELECT e.id::int AS id, k.label, e.category, ${ymd('e.bill_date')} AS day, e.gross::float AS gross, s.name AS supplier, (e.needs_second AND e.approved_by IS NULL) AS waiting FROM cost_entry e JOIN cost_category k ON k.code = e.category LEFT JOIN supplier s ON s.id = e.supplier_id
          WHERE e.plate = ANY($1::text[]) AND e.reverses_id IS NULL AND e.refused_by IS NULL AND NOT EXISTS (SELECT 1 FROM cost_entry x WHERE x.reverses_id = e.id AND x.refused_by IS NULL AND (NOT x.needs_second OR x.approved_by IS NOT NULL)) ORDER BY e.bill_date DESC, e.id DESC LIMIT 200`, [c.plates.map((p) => p.plate)])]);
    const held = (allHeld.get(c.id) || []).map((h) => { const x = lossOf(h, rules, c.end?.on || null); const day0 = c.end?.on || today;
      return { id: h.id, held_as: h.held_as, name: h.name, owner: h.owner, from: h.from, to: h.to, price: h.price, life_years: h.life_years, resale: h.resale, receipt_sha: h.receipt_sha, no_proof_why: h.no_proof_why, note: h.note, waiting: h.waiting, second_why: h.waiting ? h.second_why : null, approved_by: h.approved_by, entered_by: h.entered_by, entered_on: h.entered_on, missing: x?.missing || null,
        loss: x && !x.missing ? { years: x.years, resale: x.resale, until: x.life_to, own_rule: x.own_rule, a_month: r2(x.base / 100 / (x.days / 30.4375)), so_far: lostIn(x, x.from, day0) / 100, worth: worthOn(x, day0) / 100, on: day0 } : null }; });
    const answered = new Map(leases.map((l) => [l.id, l]));
    const deals = contracts.map((k) => { const list = inst.filter((i) => i.contract_id === k.id).map((i) => { const l = answered.get(i.id); return { ...i, plate: plateOn(c, i.covers_from), state: k.kind === 'loan' ? (i.due_on <= today ? 'fell_due' : 'to_come') : l?.cost_id ? (l.waiting ? 'waiting' : 'recorded') : i.covers_from <= today || i.due_on <= today ? 'due' : 'to_come', cost_id: l?.cost_id ?? null, differs: l?.cost_id && l.cost_whole && r2(l.cost_gross) !== r2(i.amount) ? r2(l.cost_gross) : null }; });
      const sum = (f) => r2(list.filter(f).reduce((a, i) => a + i.amount, 0)); const next = list.find((i) => ['due', 'to_come'].includes(i.state)) || null; const m = list.filter((i) => i.n > 0);
      return { ...k, instalments: list, monthly: m.length ? m[0].amount : null, count: m.length, recorded: k.kind === 'lease' ? sum((i) => i.state === 'recorded') : null, fallen_due: sum((i) => i.due_on <= today), left: sum((i) => i.due_on > today), finance_charge: k.kind === 'loan' && k.borrowed != null ? r2(k.total - k.borrowed) : null, next }; });
    const H = [];
    /* The amount on its own, never inside the words: a technician read what a car cost in its history, where the rules of access could not see it (2026-12-28). */
    const put = (d, what, more = '', kind = '', link = null, amount = null) => { if (d) H.push({ day: d, what, more, kind, link, amount }); };
    if (first[0]?.first) put(first[0].first, 'First booking', '', 'booking');
    for (const h of held) put(h.from, `${h.name}${h.owner ? `: ${h.owner}` : ''}`, '', 'holding', null, h.price || null);
    for (const p of c.plates) if (p.from && c.plates.length > 1) put(p.from, `Plate ${p.plate}`, p.why || '', 'plate');
    for (const k of deals) put(k.signed_on, `${k.kind === 'lease' ? 'Lease' : 'Loan'} with ${k.supplier || 'a company that is not named'}`, `until ${k.ends_on}`, 'contract', null, k.total);
    for (const p of papers.cars[0] ? [...Object.values(papers.cars[0].papers).flatMap((x) => x.all), ...papers.cars[0].others] : []) if (p.source === 'typed') put(p.typed_on, `${p.name} recorded`, `valid until ${p.to}`, 'paper');
    for (const v of visits) put(v.in_on, `Garage: ${(WORK_TYPE[v.work_type]?.label || v.kind).toLowerCase()}`, `${v.garage || 'garage not named'}${v.back_on ? `, back ${v.back_on}` : ', not back yet'}`, 'garage', `#garage/${v.id}`);
    for (const h of handovers) put(h.day, h.sentence, h.place || '', 'handover', `#handover/${h.id}`);
    for (const e of spent) put(e.day, e.label, `${e.supplier || ''}${e.waiting ? `${e.supplier ? ', ' : ''}waits for a second person` : ''}`, 'cost', null, e.gross);
    for (const t of taken) put(t.day, `Taken back: ${UNDO[t.what][1].toLowerCase()}`, `${t.why} (${t.by})`, 'undone');
    if (c.end) put(c.end.on, ENDS[c.end.kind], c.end.to_whom ? `to ${c.end.to_whom}` : '', 'end', null, c.end.price ?? null);
    H.sort((a, b) => b.day.localeCompare(a.day));
    const lastHeld = held.at(-1);
    return { today, plate: c.plate, known: !none, fleet_id: c.fleet_id, name: c.name, make: c.make, model: c.model, year: c.year, plates: c.plates, holdings: held, now: lastHeld || null, contracts: deals, papers: papers.cars[0] || null, warn_days: papers.warn_days,
      end: c.end ? { ...c.end, label: ENDS[c.end.kind], worth: lastHeld?.loss?.worth ?? null } : null, handovers: handovers.slice(0, 20), history: H.slice(0, 300), history_total: H.length, first_booking: first[0]?.first || null, last_booking: first[0]?.last || null };
  };
  app.get('/api/cars/file', read(async (req) => fileOf(req.query.plate, fleetOf(req), true)));
  const oneCar = async (req) => {
    const fleet = fleetOf(req); const [from, to] = range(req); const { cars, carNamed } = await readCars(q, { fleet }); const c = carNamed(normPlate(String(req.query.plate || '')) || '');
    if (!c || !cars.includes(c)) return { from, to, car: null, absent_reason: 'this plate is not on our list of cars, so it has no statement' };
    const r = await statement({ from, to, fleet: null, gate: await payGate(q, req) }); const mine = r.cars.find((x) => x.key === (c.id != null ? `c${c.id}` : `v${c.vin}`));
    return { from: r.from, to: r.to, whole_months: r.whole_months, months: r.months, rules: r.rules, car: mine || null, absent_reason: mine ? null : `${c.plate} was not ours in these dates` };
  };
  app.get('/api/cars/statement', read(oneCar));

  /* ── files ── */
  const TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  const sendBook = (req, res, wb, name, what) => { if (what) stampWorkbook(wb, exportStamp(req), { what, asked: req.query }); const buf = wb.toBuffer(); res.set('Cache-Control', 'private, no-store'); res.setHeader('content-type', TYPE); res.setHeader('content-disposition', `attachment; filename="${name}"`); res.setHeader('content-length', String(buf.length)); return res.end(buf); };
  app.get('/api/export/car-sheet.xlsx', wrap(async (req, res) => {
    const wb = new Workbook(); const s = wb.sheet('Cars', { widths: SHEET_FIELDS.map((f) => Math.max(14, f.label.length + 2)) });
    s.header(SHEET_FIELDS.map((f) => f.label), SHEET_FIELDS.map((f) => (f.kind === 'day' ? 'date' : ['money', 'zero'].includes(f.kind) ? 'money' : 'text')));
    /* Our own plates, ready to fill in: a list typed by hand is where a plate goes wrong. */
    for (const c of (await readCars(q, { fleet: fleetOf(req) })).cars) if (!c.end) s.row([c.plate]);
    const n = wb.sheet('How to fill it in', { widths: [34, 26, 80] }); n.header(['Column', 'An example', 'What to write'], ['text', 'text', 'text']);
    for (const f of SHEET_FIELDS) n.row([f.label, f.eg === '' ? '' : String(f.eg), f.note || '']);
    return sendBook(req, res, wb, 'cars-template.xlsx', null);
  }));
  app.get('/api/export/car-file.xlsx', wrap(async (req, res) => {
    let file; let st;
    try { file = await fileOf(req.query.plate, fleetOf(req)); st = await oneCar(req); } catch (e) { if (e instanceof Refusal) return res.status(e.status).json({ ok: false, error: 'not_found', detail: e.message }); throw e; }
    const wb = new Workbook(); const a = wb.sheet('Car', { widths: [30, 60] });
    a.text(`Car ${file.plate}`, 'title'); a.pair('What it is', file.name || 'not recorded'); a.pair('Ownership', file.now ? `${file.now.name}${file.now.owner ? `: ${file.now.owner}` : ''}, since ${file.now.from}` : 'not recorded'); a.pair('Price', file.now?.price ?? 'not recorded', file.now?.price != null ? 'money' : 'wrap');
    a.pair('Value in the books', file.now?.loss?.worth ?? 'not known', file.now?.loss ? 'money' : 'wrap'); for (const p of file.plates) a.pair('Plate', `${p.plate}${p.from ? `, from ${p.from}` : ''}${p.to ? ` to ${p.to}` : ''}`); if (file.end) a.pair(file.end.label, `${file.end.on}${file.end.price != null ? `, ${aed(file.end.price)}` : ''}`);
    const b = wb.sheet('Statement', { widths: [34, 18, 80] }); b.text(`${st.from} to ${st.to}, every platform`); b.header(['Line', 'AED', 'Note'], ['text', 'money', 'text']);
    for (const l of st.car?.lines || []) b.row([l.label, l.value, l.absent_reason || l.state_text || l.note || '']); if (!st.car) b.row(['No statement', null, st.absent_reason]);
    const p = wb.sheet('Papers', { widths: [22, 14, 16, 60] }); p.header(['Paper', 'Valid until', 'Days left', 'Where that comes from'], ['text', 'date', 'text', 'text']);
    for (const x of Object.values(file.papers?.papers || {})) p.row([x.label, x.to, x.days_left == null ? '' : String(x.days_left), x.detail || x.by || '']);
    const k = wb.sheet('Payments', { widths: [12, 30, 12, 14, 14, 14, 16] }); k.header(['Contract', 'With', 'Payment', 'Due', 'From', 'To', 'AED'], ['text', 'text', 'text', 'date', 'date', 'date', 'money']);
    for (const d of file.contracts) for (const i of d.instalments) k.row([d.kind === 'lease' ? 'Lease' : 'Loan', d.supplier, i.n === 0 ? 'At signing' : String(i.n), i.due_on, i.covers_from, i.covers_to, i.amount]);
    const h = wb.sheet('History', { widths: [14, 60, 60, 16] }); h.header(['Date', 'What happened', 'More', 'AED'], ['date', 'text', 'text', 'money']); for (const x of file.history) h.row([x.day, x.what, x.more, x.amount]);
    return sendBook(req, res, wb, `car-${file.plate}.xlsx`, `The whole file of car ${file.plate}`);
  }));

  handoverRoutes(app, { q, wrap, hands, carFor, start, fleetOf });
}
