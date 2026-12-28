/* THE COST BOOK, MADE UP — every /api/costs route the pages call, answered
   from rows in memory, for the mock server (mockapi.mjs) and the browser
   suites (test/cost_pages.test.mjs).
   ─────────────────────────────────────────────────────────────────────────
   Nothing here is a real cost, supplier, car or person. The POSTs work: a cost
   saved on the page is listed, approved, undone; a total closes a gap; a month
   closes (mock_company.mjs) — until the process ends. The rules a page must live with are kept,
   because a mock that accepts everything teaches a page nothing: a dry run
   changes nothing, the person who entered a cost cannot approve it, the same
   bill is refused, a likely second one is asked about, a closed month offers
   the next one, and a file that does not add up to its own total is refused.
   The kinds of cost are read from the migration itself, and a Salik file goes
   through the real reader, so neither can drift from the product's. */
import express from 'express';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { dubaiDay } from './api/public/tz.js';
import { readTable, proposeMap, readCrossings, fingerprint, FIELDS } from './src/salik_statement.js';
import { monthOf, monthName, nextMonth, monthEnd } from './api/period_lock.js';
import { SUPPLIER_KINDS } from './api/cost_routes.js';
import { sayWho } from './api/cost_statement.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const r2 = (n) => Math.round(n * 100) / 100;
const aed = (n) => `AED ${Number(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const RECORDERS = ['ahsan', 'haseeb', 'hossam', 'shohaib'];
const FLEETS = [{ id: 'ecosine', name: 'Ecosine' }, { id: 'egari', name: 'Egari' }];
const nameOf = (f) => FLEETS.find((x) => x.id === f)?.name || f;
const plus = (d, n) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);

/* The registry's rows, out of the migrations that make them. */
export const costTypes = () => [...typesIn('schema_v157.sql'), ...typesIn('schema_v167.sql'), ...typesIn('schema_v177.sql')];
function typesIn(file) {
  const sql = readFileSync(join(HERE, 'sql', file), 'utf8');
  const block = /INSERT INTO cost_category \(([^)]+)\) VALUES([\s\S]*?)ON CONFLICT/.exec(sql);
  const cols = block[1].split(',').map((c) => c.trim());
  return [...block[2].matchAll(/^\s*\((.*)\),?\s*$/gm)].map((m) => {
    const vals = [...m[1].matchAll(/'((?:[^']|'')*)'|NULL|true|false|\d+/g)].map((v) => (v[1] != null ? v[1].replace(/''/g, "'") : v[0] === 'NULL' ? null : v[0] === 'true' ? true : v[0] === 'false' ? false : Number(v[0])));
    const o = Object.fromEntries(cols.map((c, i) => [c, vals[i]]));
    return { ...o, belongs_to: o.belongs_to.slice(1, -1).split(','), may_type: o.source === 'manual' };
  });
}

export function mountCostMocks(app) {
  const now = dubaiDay(); const THIS = monthOf(now); const M = monthOf(plus(THIS, -1)); const OLD = monthOf(plus(M, -1));
  const types = costTypes(); const T = (c) => types.find((t) => t.code === c);
  const cars = Array.from({ length: 12 }, (_, i) => ({ plate: `X${10001 + i}`, fleet_id: i % 3 ? 'ecosine' : 'egari', make: i % 2 ? 'Lexus' : 'Tesla', model: i % 2 ? 'ES 300h' : 'Model Y' }));
  const people = new Map([[1, 'Driver 1'], [2, 'Driver 2'], [3, 'Driver 3']]);
  let ids = 40; const next = () => { ids += 1; return ids; };
  const suppliers = [{ id: 1, name: 'Insurer A', kind: 'insurer', trn: '100000000000001' }, { id: 2, name: 'Landlord B', kind: 'landlord', trn: null }];
  const settings = [{ key: 'second_person_above', fleet_id: null, value: 1000 }, { key: 'proof_years', fleet_id: null, value: 7 }, { key: 'salik_accounts', fleet_id: null, value: 1 }]
    .map((s) => ({ ...s, since: '2026-01-01', set_by: 'starting value', why: 'A starting value. The Owner has not confirmed it.' }));
  const limit = () => settings.find((s) => s.key === 'second_person_above').value;
  const row = (e) => { const t = T(e.category); const net = e.net ?? e.gross; const own = e.shares || [{ bearer: 'company', amount: e.gross }];
    return { id: e.id ?? next(), label: t.label, line: t.line, belongs_to: 'fleet', fleet_id: null, plate: null, person_id: null, person_name: null, service_from: e.bill_date, service_to: e.bill_date, late_for: null, vat: e.gross === net ? 0 : r2(e.gross - net), people: null,
      supplier: null, invoice_number: null, receipt_sha: null, no_proof_why: null, reverses_id: null, reversal_why: null, undone_by_id: null, entered_by: 'haseeb', entered_on: now, approved_by: null, approved_on: null, refused_by: null, refused_why: null, second_why: '', ...e, net,
      shares: own.map((s) => ({ id: s.id ?? next(), person_id: null, name: null, reason: null, decision: null, decided_by: null, decision_why: null, ledger_entry_id: null, ...s })) }; };
  const entries = [
    row({ id: 11, category: 'car_insurance', state: 'waiting', belongs_to: 'car', plate: 'X10004', fleet_id: 'egari', bill_date: plus(M, 3), service_from: M, service_to: plus(M, 364), net: 4000, gross: 4200, supplier: 'Insurer A', invoice_number: 'POL-104', description: 'Yearly policy', second_why: 'Above AED 1,000.00', no_proof_why: 'The policy is on paper at the office' }),
    row({ id: 12, category: 'traffic_fine', state: 'counts', belongs_to: 'car', plate: 'X10005', fleet_id: 'ecosine', bill_date: plus(M, 9), gross: 600, description: 'Speeding, 41 to 50 km/h over', entered_by: 'ahsan', no_proof_why: 'Seen on the police site',
      shares: [{ id: 21, bearer: 'driver', amount: 600, person_id: 1, name: 'Driver 1', reason: 'He had the car that day' }] }),
    row({ id: 13, category: 'office_rent', state: 'counts', belongs_to: 'office', bill_date: plus(M, 1), service_from: M, service_to: monthEnd(M), net: 9000, gross: 9450, supplier: 'Landlord B', invoice_number: 'R-11', description: 'Office rent', approved_by: 'hossam', approved_on: now }),
    row({ id: 14, category: 'car_parking', state: 'undone', belongs_to: 'fleet', fleet_id: 'ecosine', bill_date: plus(M, 12), net: 200, gross: 210, description: 'Parking cards', undone_by_id: 15 }),
    row({ id: 15, category: 'car_parking', state: 'undoes another', belongs_to: 'fleet', fleet_id: 'ecosine', bill_date: plus(M, 12), net: -200, gross: -210, description: 'Undoes cost 14', reverses_id: 14, reversal_why: 'Typed twice' }),
    row({ id: 16, category: 'payroll_total', state: 'waiting', fleet_id: 'egari', bill_date: monthEnd(M), service_from: M, service_to: monthEnd(M), gross: 81200, people: 41, description: `Driver pay for Egari, ${monthName(M)}`, second_why: 'Driver pay always needs a second person' }),
  ];
  const statements = [{ id: 31, fleet_id: 'egari', account: 'SALIK-0002', covers_from: OLD, covers_to: monthEnd(OLD), file_name: 'salik-made-up.csv', stated_total: 5120, read_total: 5120, lines: 1280, lines_kept: 1280, lines_repeated: 0, status: 'ok', why: null, loaded_by: 'haseeb', loaded_on: now, approved_by: 'ahsan', ended_by: null, sha: 'none' }];
  const aside = [{ id: 35, category: 'car_registration', month: M, fleet_id: null, plate: 'X10009', why: 'Sold in the first week', by: 'ahsan', on: now }];
  const locks = [];
  /* What is expected every month (mock_company.mjs shows and changes them). */
  const overheads = [{ id: 71, category: 'office_rent', label: 'Office rent', supplier: 'Landlord B', amount: 9450, starts_on: OLD, ends_on: null, by: 'haseeb' }, { id: 72, category: 'office_software', label: 'Dispatch software', supplier: null, amount: 1260, starts_on: OLD, ends_on: null, by: 'haseeb' }];
  const expects = (o, m) => o.starts_on <= m && (!o.ends_on || o.ends_on >= m);
  const covered = { car_insurance: new Set(cars.map((c) => c.plate).filter((p) => !['X10004', 'X10011'].includes(p))), car_registration: new Set(cars.map((c) => c.plate).filter((p) => !['X10002', 'X10009', 'X10010'].includes(p))) };

  const closedNow = () => { const at = new Map(); for (const l of locks) at.set(l.month, l); return [...at.values()].filter((l) => l.action === 'closed'); };
  const live = (e) => ['counts', 'waiting'].includes(e.state);
  const has = (c, m, f = null) => entries.find((e) => e.category === c && live(e) && e.service_from <= monthEnd(m) && e.service_to >= m && (f == null || e.fleet_id === f));
  const st = (m, f) => statements.find((s) => s.fleet_id === f && s.status === 'ok' && s.covers_from <= m && s.covers_to >= monthEnd(m));
  const setAside = (c, m, f, p) => aside.some((a) => a.category === c && a.month === m && (a.fleet_id == null || a.fleet_id === f) && (a.plate == null || a.plate === p));
  const due = (c, m) => `${nextMonth(m).slice(0, 8)}${String(T(c)?.due_day || 5).padStart(2, '0')}`;

  /* What a month still needs, from the rows above. */
  const missingOf = (m) => {
    const items = []; const add = (c, o) => { const t = T(c); const second = o.kind === 'second_person'; const cor = ['charging', 'driver_pay', 'salik_paid'].includes(t.line);
      items.push({ profit: cor ? 'gross' : 'operating', line: t.line, why: null, category: c, label: t.label, month: m, fleet_id: null, fleet_name: o.fleet_id ? nameOf(o.fleet_id) : null, plate: null, count: 1, of: null, plates: null, entry_id: null, overhead_id: null, name: null, supplier: null, supplier_id: null, have: second ? 'Entered, not approved' : 'Nothing recorded', owner: second ? 'A second person' : t.owner,
        due: o.kind === 'not_finished' ? null : due(c, m), by_app: ['charging', 'card_fees'].includes(c), record: second ? 'record-cost' : t.source === 'total' ? 'monthly-totals' : t.source === 'feed' ? null : 'record-cost', may_set_aside: !second && o.kind !== 'not_finished', ...o }); };
    if (monthEnd(m) >= now) add('charging', { kind: 'not_finished', text: `${monthName(m)} is not over yet`, have: 'the days so far' });
    for (const c of ['payroll_total', 'salik_total']) for (const f of FLEETS) {
      if (setAside(c, m, f.id) || (c === 'salik_total' && st(m, f.id))) continue;
      const e = has(c, m, f.id); const word = c === 'payroll_total' ? 'driver pay' : 'Salik';
      if (!e) add(c, { kind: 'none', fleet_id: f.id, text: `${word} for ${f.name}, ${monthName(m)}, is not in` });
      else if (e.state === 'waiting') add(c, { kind: 'second_person', fleet_id: f.id, entry_id: e.id, text: `${word} for ${f.name}, ${monthName(m)}, ${aed(e.gross)}, waits for a second person` });
    }
    for (const c of ['car_insurance', 'car_registration']) {
      const gone = cars.map((x) => x.plate).filter((p) => !covered[c].has(p) && !setAside(c, m, cars.find((x) => x.plate === p).fleet_id, p) && !entries.some((e) => e.category === c && e.plate === p && e.state === 'counts'));
      if (gone.length) add(c, { kind: 'cars', count: gone.length, of: cars.length, plates: gone, have: `${cars.length - gone.length} of ${cars.length} cars`, text: `${gone.length} of ${cars.length} cars ${gone.length === 1 ? 'has' : 'have'} no ${T(c).label.toLowerCase()} covering ${monthName(m)}` });
    }
    /* A car nobody has said how we hold (docs/MASTER-PLAN.md Stage 7). */
    if (!setAside('car_depreciation', m, cars.find((x) => x.plate === 'X10003')?.fleet_id, 'X10003')) add('car_depreciation', { kind: 'cars', why: 'not_said', count: 1, of: cars.length, plates: ['X10003'], have: `${cars.length - 1} of ${cars.length} cars`, record: 'record-car', text: `1 of ${cars.length} cars has nothing recorded about how it is held in ${monthName(m)}` });
    for (const e of entries) if (e.state === 'waiting' && e.line !== 'driver_pay' && e.line !== 'salik_paid' && e.service_from <= monthEnd(m) && e.service_to >= m) add(e.category, { kind: 'second_person', entry_id: e.id, fleet_id: e.fleet_id, plate: e.plate, text: `${e.label} of ${aed(e.gross)}, entered by ${sayWho(e.entered_by)}, waits for a second person` });
    for (const c of ['office_rent', 'office_staff', 'office_telecom']) if (!overheads.some((o) => o.category === c && expects(o, m)) && !setAside(c, m) && !has(c, m)) add(c, { kind: 'none', text: `${T(c).label} for ${monthName(m)} is not in` });
    for (const o of overheads) if (expects(o, m) && !aside.some((a) => a.overhead_id === o.id && a.month === m) && !entries.some((e) => live(e) && e.service_from <= monthEnd(m) && e.service_to >= m && (e.overhead_id === o.id || (o.supplier && e.category === o.category && e.supplier === o.supplier)))) add(o.category, { kind: 'overhead', overhead_id: o.id, name: o.label, supplier: o.supplier, supplier_id: suppliers.find((x) => x.name === o.supplier)?.id || null, text: `${o.label} for ${monthName(m)} is not in` });
    for (const s of statements) if (s.status === 'waiting' && s.covers_from <= monthEnd(m) && s.covers_to >= m) add('salik_total', { kind: 'statement_second', label: 'Salik statement', fleet_id: s.fleet_id, statement_id: s.id, have: 'Loaded, not approved', owner: 'A second person', record: 'salik-statement', may_set_aside: false, text: `Salik statement "${s.file_name}" of ${aed(s.read_total)}, loaded by ${s.loaded_by}, waits for a second person` });
    return items;
  };
  const lineOf = (key, m, items = missingOf(m)) => {
    const gaps = items.filter((i) => i.line === key).map(({ kind, category, month, fleet_id, count, of, text }) => ({ kind, category, month, fleet_id, count, of, text }));
    const isCor = ['charging', 'driver_pay', 'salik_paid'].includes(key); const shut = closedNow().some((c) => c.month === m);
    if (!isCor && !shut) gaps.push({ kind: 'not_closed', category: null, month: m, fleet_id: null, count: 1, of: null, text: `${monthName(m)} is not closed, so a bill can still be missing` });
    const own = (e) => (e.shares || []).filter((s) => s.bearer === 'company' || (s.bearer === 'driver' && s.decision !== 'charge')).reduce((a, s) => a + s.amount, 0);
    const inIt = entries.filter((e) => e.line === key && ['counts', 'undone', 'undoes another'].includes(e.state) && e.service_from <= monthEnd(m) && e.service_to >= m);
    let v = inIt.reduce((a, e) => a + own(e), 0); if (key === 'charging') v = 19341.58; if (key === 'fees') v += 1204.35;
    if (key === 'salik_paid') for (const f of FLEETS) v += st(m, f.id)?.stated_total || 0;
    const some = v || !gaps.length; const state = some ? (gaps.length ? 'incomplete' : 'complete') : 'absent';
    const absent = gaps.filter((g) => g.kind !== 'not_closed').map((g) => g.text).join('; ') || `no ${key === 'office' ? 'office cost' : 'cost'} is recorded for these dates`;
    return { key, value: some ? r2(-v) : null, state, state_text: state === 'complete' ? 'complete' : state === 'absent' ? absent : `incomplete, ${gaps.length} missing`, at_most: key === 'charging' && state === 'complete', absent_reason: some ? null : absent, ...(some && gaps.length ? { incomplete: true, at_least: true } : {}), missing: gaps, missing_count: gaps.length,
      note: key === 'fees' ? 'Card machine fees AED 1,204.35' : inIt.map((e) => `${e.label} ${aed(e.gross)}`).slice(0, 4).join(', ') };
  };
  const entriesFor = (from, to) => entries.filter((e) => e.state === 'waiting' || (e.service_from <= to && e.service_to >= from)).sort((a, b) => b.id - a.id);

  /* The garage bills that wait stand in the same list (mock_garage.mjs, joined in mockapi.mjs). */
  let garage = { garageWaiting: () => [], answerGarage: () => ({ status: 409, detail: 'That garage bill was already answered, or no longer waits.' }) };
  /* ── reads ─────────────────────────────────────────────────────────── */
  const setting = (k) => { const s = settings.filter((x) => x.key === k && !x.fleet_id).at(-1); return { value: s.value, since: s.since, set_by: s.set_by, why: s.why }; };
  app.get('/api/costs/form', (_, r) => r.json({ today: now, types: types.filter((t) => t.active !== false).map(({ code, label, line, source, source_note, belongs_to, cadence, expected_for, driver_share, second_person, needs_proof, has_vat, owner, note, may_type }) => ({ code, label, line, source, source_note, belongs_to, cadence, expected_for, driver_share, second_person, needs_proof, has_vat, owner, note, may_type })),
    suppliers: suppliers.filter((s) => !s.retired), supplier_kinds: SUPPLIER_KINDS.map(([code, label]) => ({ code, label })), cars, fleets: FLEETS, closed_months: closedNow().map((c) => c.month),
    settings: { second_person_above: setting('second_person_above'), proof_years: setting('proof_years'), salik_accounts: setting('salik_accounts') }, salik_columns: FIELDS.map(({ key, label, need }) => ({ key, label, need })) }));
  app.get('/api/costs/who-had', (req, r) => {
    const plate = String(req.query.plate || '').toUpperCase(); const car = cars.find((c) => c.plate === plate);
    if (!car) return r.status(404).json({ error: 'not_found', detail: `${plate || 'That plate'} is not on our car list. Check the plate.` });
    const one = plate === 'X10005'; const drivers = one ? [{ person_id: 1, name: 'Driver 1', bookings: 9, first: '08:10', last: '19:42' }] : [];
    return r.json({ plate, day: req.query.day, drivers, suggestion: one ? 1 : null, why: one ? 'Only one driver took bookings on this car that day.' : 'No booking on this car that day, so the bookings do not say who had it.' });
  });
  app.get('/api/costs/entries', (req, r) => {
    const from = req.query.month || req.query.from || THIS; const to = req.query.month ? monthEnd(from) : req.query.to || now; const list = entriesFor(from, to); const s = statements.filter((x) => x.status === 'waiting' || (x.covers_from <= to && x.covers_to >= from)).map(({ sha, ...x }) => x);
    r.json({ from, to, truncated: false, entries: list.map((e) => ({ ...e, fleet_name: e.fleet_id ? nameOf(e.fleet_id) : null, company_part: e.gross })), waiting: list.filter((e) => e.state === 'waiting').length + s.filter((x) => x.status === 'waiting').length + garage.garageWaiting().length, garage: garage.garageWaiting().map((g) => ({ ...g, fleet_name: nameOf(g.fleet_id) })),
      to_decide: list.filter((e) => e.state === 'counts' && e.shares.some((x) => x.bearer === 'driver' && !x.decision)).length, statements: s });
  });
  app.get('/api/costs/missing', (req, r) => {
    const month = req.query.month || M; if (month > THIS) return r.status(400).json({ error: 'refused', detail: 'That month has not started.' });
    const items = missingOf(month); const shut = closedNow().find((c) => c.month === month) || null; const blocking = items.filter((i) => i.kind !== 'not_finished'); const finished = monthEnd(month) < now;
    const months = []; for (let x = THIS, k = 0; k < 14; k += 1) { months.push(x); x = monthOf(plus(x, -1)); }
    return r.json({ month, month_name: monthName(month), finished, today: now, months: months.map((x) => ({ month: x, name: monthName(x), closed: closedNow().some((c) => c.month === x) })), gross: items.filter((i) => i.profit === 'gross'), operating: items.filter((i) => i.profit === 'operating'),
      oldest_due: items.map((i) => i.due).filter(Boolean).sort()[0] || null, lines: ['charging', 'driver_pay', 'salik_paid', 'vehicle', 'employment', 'fees', 'office'].map((k) => lineOf(k, month, items)).map(({ key, value, state, state_text, missing_count, at_most }) => ({ key, value, state, state_text, missing_count, at_most })),
      set_aside: aside.filter((a) => a.month === month).map((a) => ({ ...a, fleet_name: a.fleet_id ? nameOf(a.fleet_id) : null })), to_decide: entries.filter((e) => e.state === 'counts' && e.service_from <= monthEnd(month) && e.service_to >= month).flatMap((e) => e.shares.filter((s) => s.bearer === 'driver' && !s.decision).map((s) => ({ id: s.id, amount: s.amount, reason: s.reason, person_id: s.person_id, name: s.name, entry_id: e.id, label: e.label, plate: e.plate, bill_date: e.bill_date, entered_by: e.entered_by, has_proof: Boolean(e.receipt_sha) }))),
      closed: shut ? { month, by: shut.by, on: now } : null, history: locks.filter((l) => l.month === month).map((l) => ({ ...l })).reverse(), can_close: finished && !shut && !blocking.length,
      close_why: shut ? `${monthName(month)} is closed.` : !finished ? `${monthName(month)} is not over yet.` : blocking.length ? `${blocking.length} ${blocking.length === 1 ? 'thing is' : 'things are'} still missing. Record each one, or set it aside with a reason.` : 'Nothing is missing here. Two people close the month, on Month close.',
      settings: settings.filter((s, i) => !settings.slice(i + 1).some((x) => x.key === s.key && x.fleet_id === s.fleet_id)), fleets: FLEETS });
  });

  /* ── writes ────────────────────────────────────────────────────────── */
  const no = (r, detail, more = {}) => r.status(more.status || 400).json({ ok: false, error: 'refused', detail, ...more });
  const J = express.json(); const say = (r, dry, o) => r.json({ ok: true, dry_run: dry, ...o });
  const post = (path, fn) => app.post(`/api/costs/${path}`, J, (req, r) => { const b = req.body || {}; const by = String(b.by || '').toLowerCase(); if (!RECORDERS.includes(by)) return no(r, 'Say who is recording this.'); return fn(r, b, by, b.dry_run !== false); });
  const num = (v) => { const s = String(v ?? '').replace(/,/g, '').trim(); return /^\d+(\.\d{1,2})?$/.test(s) ? Number(s) : null; };
  post('entry', (r, b, by, dry) => {
    const t = T(b.category); if (!t) return no(r, 'Choose what it is.');
    if (!t.may_type) return no(r, `${t.label} is recorded on the garage visit, with the garage\u2019s invoice. Typed here as well, it would count twice.`, { record_at: t.source === 'garage' ? 'garage' : 'monthly-totals' });
    const net = num(b.net); const vat = t.has_vat ? num(b.vat) : 0; if (!net) return no(r, 'Type the amount.'); if (vat == null) return no(r, 'Type the VAT printed on the bill. Type 0 if it shows none.');
    const gross = r2(net + vat); const car = b.belongs_to === 'car' ? cars.find((c) => c.plate === String(b.plate || '').toUpperCase()) : null; if (b.belongs_to === 'car' && !car) return no(r, `${b.plate || 'That plate'} is not on our car list. Check the plate.`);
    const sup = b.supplier_id ? suppliers.find((s) => s.id === Number(b.supplier_id)) : b.supplier?.name ? { id: next(), ...b.supplier } : null; const inv = b.invoice_number || null;
    const same = sup && inv && entries.find((e) => e.supplier === sup.name && e.invoice_number === inv && live(e)); if (same) return no(r, `Bill ${inv} from ${sup.name} is already recorded: ${aed(same.gross)}, entered by ${sayWho(same.entered_by)} on ${same.entered_on} (cost ${same.id}).`, { status: 409, duplicate_of: same.id });
    const fleet = car?.fleet_id || b.fleet_id || null; const who = car?.plate || people.get(Number(b.person_id)) || (fleet ? nameOf(fleet) : 'the office');
    const twin = entries.find((e) => e.gross === gross && e.bill_date === b.bill_date && e.plate === (car?.plate || null) && live(e)); if (twin && !b.allow_duplicate) return no(r, `${aed(gross)} for ${who} on ${b.bill_date} is already recorded once: ${twin.label}, entered by ${sayWho(twin.entered_by)} (cost ${twin.id}). Is this a second, real bill?`, { status: 409, duplicate_of: twin.id, ask_duplicate: true });
    const parts = (b.shares || []).map((s) => ({ ...s, amount: num(s.amount), person_id: s.person_id ? Number(s.person_id) : null, name: s.person_id ? people.get(Number(s.person_id)) || 'Driver' : null })); const total = r2(parts.reduce((a, s) => a + (s.amount || 0), 0));
    if (parts.length && total !== gross) return no(r, `The parts come to ${aed(total)} and the bill is ${aed(gross)}. They must be the same.`);
    const from = b.service_from || b.bill_date; const to = b.service_to || from; const shut = closedNow().find((c) => c.month >= monthOf(from) && c.month <= monthOf(to));
    if (shut && !b.late) return no(r, `${monthName(shut.month)} is closed. This bill can go into ${monthName(nextMonth(shut.month))}, marked as belonging to ${monthName(shut.month)}.`, { status: 409, late_offer: true, closed_month: shut.month, open_month: nextMonth(shut.month) });
    const book = shut ? nextMonth(shut.month) : from; const month = monthOf(book); const need = t.second_person === 'always' || gross > limit(); const why = need ? `${gross > limit() ? `Above ${aed(limit())}` : 'This kind of cost'}: a second person must approve it before it counts.` : `Up to ${aed(limit())}: no second person is needed.`;
    const last = shut ? book : to; const days = Math.round((Date.parse(last) - Date.parse(book)) / 864e5) + 1; const inMonth = Math.round((Date.parse(last < monthEnd(month) ? last : monthEnd(month)) - Date.parse(book)) / 864e5) + 1; const added = r2(gross * inMonth / days); const before = r2(entries.filter((e) => e.category === t.code && e.state === 'counts' && monthOf(e.service_from) === month).reduce((a, e) => a + e.gross, 0));
    const shares = parts.length ? parts : [{ bearer: 'company', amount: gross }];
    if (!dry) { if (sup && !suppliers.includes(sup)) suppliers.push(sup); entries.push(row({ category: t.code, state: need ? 'waiting' : 'counts', belongs_to: b.belongs_to, plate: car?.plate || null, fleet_id: fleet, person_id: b.person_id ? Number(b.person_id) : null, person_name: people.get(Number(b.person_id)) || null, bill_date: b.bill_date, service_from: book, service_to: last, late_for: shut?.month || null, net, gross, supplier: sup?.name || null, invoice_number: inv, description: b.description, due_on: b.due_on || null, overhead_id: b.overhead_id ? Number(b.overhead_id) : null, receipt_sha: b.receipt_sha || null, no_proof_why: b.no_proof_why || null, entered_by: by, second_why: why, shares })); }
    return say(r, dry, { id: dry ? null : ids, category: t.code, label: t.label, for: who, fleet_id: fleet, net, vat, gross, needs_second: need, shares, effect: { month, before, after: r2(before + added), added, spread: book !== last },
      checks: [{ ok: !twin, text: twin ? `A second cost of ${aed(gross)} for ${who} on ${b.bill_date}. You said it is a real one.` : `No other cost of this amount for ${who} that day.` }, { ok: !need, text: why }, ...(b.receipt_sha ? [] : [{ ok: false, text: `No picture of the bill: ${b.no_proof_why || 'not said'}` }]), ...(shut ? [{ ok: false, text: `${monthName(shut.month)} is closed, so it goes into ${monthName(book)}, marked as belonging to ${monthName(shut.month)}.` }] : [])],
      sentence: `${aed(gross)} with VAT for ${who}: ${t.label.toLowerCase()}, bill of ${b.bill_date}. ${t.label} for ${monthName(month)} goes from ${aed(before)} to ${aed(before + added)}${need ? ', once a second person approves it' : ''}.` });
  });
  post('monthly', (r, b, by, dry) => {
    const month = b.month; if (monthEnd(month) >= now) return no(r, `${monthName(month)} is not over yet, so its total is not known.`); if (closedNow().some((c) => c.month === month)) return no(r, `${monthName(month)} is closed.`, { status: 409 });
    const saved = [];
    for (const x of b.items || []) { const t = T(x.category); const gross = num(x.amount); const pay = t.code === 'payroll_total'; const label = `${pay ? 'Driver pay' : 'Salik'} for ${nameOf(x.fleet_id)}, ${monthName(month)}`; const same = has(t.code, month, x.fleet_id);
      if (same) return no(r, `${label} is already in: ${aed(same.gross)}, entered by ${sayWho(same.entered_by)}. Undo that one first if it is wrong.`, { status: 409, duplicate_of: same.id });
      if (!gross) return no(r, `${label}: that is not an amount.`); if (pay && !Number(x.people)) return no(r, `${label}: type how many people the total covers.`);
      const need = pay || gross > limit(); saved.push({ id: dry ? null : next(), category: t.code, fleet_id: x.fleet_id, for: nameOf(x.fleet_id), amount: gross, people: pay ? Number(x.people) : null, needs_second: need, checks: [{ ok: true, text: `No other total is in for ${nameOf(x.fleet_id)} and ${monthName(month)}.` }, { ok: !need, text: need ? (pay ? 'Driver pay always needs a second person.' : `Above ${aed(limit())}: a second person must approve it before it counts.`) : 'No second person is needed.' }],
        sentence: `${label}: ${aed(gross)}${pay ? ` for ${x.people} people` : ''}${need ? '. It counts once a second person approves it.' : '.'}` }); }
    const rows = saved.map((s) => row({ ...(s.id ? { id: s.id } : { id: -1 }), category: s.category, state: s.needs_second ? 'waiting' : 'counts', fleet_id: s.fleet_id, bill_date: monthEnd(month), service_from: month, service_to: monthEnd(month), gross: s.amount, people: s.people, description: s.sentence.split(':')[0], entered_by: by }));
    entries.push(...rows); const cost = ['charging', 'driver_pay', 'salik_paid'].map((k) => lineOf(k, month)).map(({ key, value, state, state_text, note, absent_reason }) => ({ key, value, state, state_text, note, absent_reason })); if (dry) entries.splice(entries.length - rows.length, rows.length);
    return say(r, dry, { month, saved, cost_of_revenue: cost, sentence: saved.map((s) => s.sentence).join(' ') });
  });
  post('approve', (r, b, by) => {
    if (b.garage_second_id) { const a = garage.answerGarage({ ...b, by }); return a.detail ? no(r, a.detail, a.status) : say(r, b.dry_run !== false, { sentence: a.sentence }); }
    const e = b.statement_id ? statements.find((s) => s.id === Number(b.statement_id)) : entries.find((x) => x.id === Number(b.id)); if (!e) return no(r, 'There is no such cost.', { status: 404 });
    const mine = e.entered_by || e.loaded_by; if ((e.state || e.status) !== 'waiting') return no(r, 'It does not wait for anybody.', { status: 409 });
    if (b.answer === 'approve') { if (mine === by) return no(r, `${by} entered it, so somebody else must approve it.`); if (e.status) { e.status = 'ok'; e.approved_by = by; } else { e.state = 'counts'; e.approved_by = by; e.approved_on = now; } } else { if (String(b.why || '').trim().length < 3) return no(r, 'Say why, in a few words.'); if (e.status) { e.status = 'refused'; e.why = b.why; } else { e.state = 'turned down'; e.refused_by = by; e.refused_why = b.why; } }
    return say(r, false, { id: e.id, sentence: b.answer === 'approve' ? `${e.label || e.file_name} is approved by ${by}. It counts from now.` : `${e.label || e.file_name} is turned down. It is in no total.` });
  });
  post('reverse', (r, b, by, dry) => { const e = entries.find((x) => x.id === Number(b.id)); if (!e || e.state !== 'counts') return no(r, 'It cannot be undone.', { status: 409 }); if (String(b.why || '').trim().length < 3) return no(r, 'Say why, in a few words.');
    if (!dry) { const u = row({ ...e, id: next(), state: 'undoes another', net: -e.net, vat: -e.vat, gross: -e.gross, reverses_id: e.id, reversal_why: b.why, entered_by: by, description: `Undoes cost ${e.id}`, shares: e.shares.map((s) => ({ ...s, id: next(), amount: -s.amount })) }); e.state = 'undone'; e.undone_by_id = u.id; entries.push(u); } return say(r, dry, { id: e.id, sentence: `${e.label} of ${aed(e.gross)} is undone. Both lines stay on the list.` }); });
  post('decide', (r, b, by, dry) => { const e = entries.find((x) => x.shares.some((s) => s.id === Number(b.share_id))); const s = e?.shares.find((x) => x.id === Number(b.share_id)); if (!s || s.decision) return no(r, 'That was already decided.', { status: 409 }); if (String(b.why || '').trim().length < 3) return no(r, 'Say why, in a few words.');
    if (!dry) Object.assign(s, { decision: b.decision, decided_by: by, decision_why: b.why }); return say(r, dry, { id: s.id, sentence: b.decision === 'charge' ? `${s.name} pays ${aed(s.amount)}. One line is on his account.` : `The company pays the ${aed(s.amount)}. Nothing is on his account.` }); });
  post('supplier/retire', (r, b, by) => { const s = suppliers.find((x) => x.id === Number(b.id)); if (!s) return no(r, 'That supplier is not on the list.', { status: 404 }); s.retired = by; return say(r, false, { id: s.id, sentence: `${s.name} is off the list. Its bills stay as they are.` }); });
  post('set-aside', (r, b, by) => { if (String(b.why || '').trim().length < 3) return no(r, 'Say why, in a few words.'); if (b.undo) { const i = aside.findIndex((a) => String(a.id) === String(b.undo)); if (i < 0) return no(r, 'There is no such line.', { status: 404 }); aside.splice(i, 1); return say(r, false, { sentence: 'It is on the list of what is missing again.' }); }
    const o = b.overhead_id ? overheads.find((x) => x.id === Number(b.overhead_id)) : null; if (o) { aside.push({ id: `o${next()}`, category: o.category, overhead_id: o.id, name: o.label, month: b.month, fleet_id: null, plate: null, why: b.why, by, on: now }); return say(r, false, { id: ids, sentence: `${o.label} for ${monthName(b.month)} is set aside: ${b.why}` }); }
    const t = T(b.category); aside.push({ id: next(), category: t.code, month: b.month, fleet_id: b.fleet_id || cars.find((x) => x.plate === b.plate)?.fleet_id || null, plate: b.plate || null, why: b.why, by, on: now }); return say(r, false, { id: ids, sentence: `${t.label} for ${monthName(b.month)}${b.plate ? `, car ${b.plate},` : ''} is set aside: ${b.why}` }); });
  post('setting', (r, b, by) => { const v = num(b.value); if (v == null) return no(r, 'Type a number.'); settings.push({ key: b.key, fleet_id: b.fleet_id || null, value: v, since: now, set_by: by, why: b.why }); return say(r, false, { key: b.key, value: v, sentence: `It is ${v} from ${now}.` }); });
  post('salik/withdraw', (r, b) => { const s = statements.find((x) => x.id === Number(b.id)); if (!s) return no(r, 'There is no such statement.', { status: 404 }); s.status = 'withdrawn'; s.why = b.why; return say(r, false, { id: s.id, sentence: `"${s.file_name}" is taken out. Its crossings are in no total, and it can be loaded again.` }); });
  app.post('/api/costs/salik', express.raw({ type: '*/*', limit: '4mb' }), (req, r) => {
    let b = {}; try { b = JSON.parse(String(req.query.about || '{}')); } catch { /* an unreadable question is an empty one */ } const by = String(b.by || '').toLowerCase(); const dry = b.dry_run !== false; const bytes = Buffer.isBuffer(req.body) ? req.body : null;
    if (!RECORDERS.includes(by)) return no(r, 'Say who is recording this.'); if (!bytes?.length) return no(r, 'The file arrived empty. Choose a CSV or an Excel file.');
    const table = readTable(bytes, { sheet: b.sheet || null }); if (table.refused) return no(r, table.refused); const sha = fingerprint(bytes); const held = statements.find((s) => s.sha === sha && ['ok', 'waiting'].includes(s.status));
    if (held) return no(r, `This same file was loaded before: "${held.file_name}", by ${held.loaded_by} on ${held.loaded_on}.`, { status: 409, duplicate_of: held.id });
    const guess = proposeMap(table.rows); const file = { name: b.name || 'statement', sheet: table.sheet, sheets: table.sheets, rows: table.rows.length, guess }; if (!b.map) return say(r, dry, { step: 'columns', file });
    const map = { ...guess, ...b.map, columns: { ...guess.columns, ...(b.map.columns || {}) } }; const got = readCrossings(table.rows, map); if (got.refused) return no(r, got.refused, { file, step: 'columns' });
    const reading = { lines: got.lines.length, read_total: got.read_total, from: got.from, to: got.to, left_out: got.left_out, order: map.order }; if (b.step === 'read') return say(r, dry, { step: 'read', file, reading });
    const stated = num(b.stated_total); if (stated !== got.read_total) return no(r, `The ${got.lines.length} lines come to ${aed(got.read_total)} and the statement says ${aed(stated)}: ${aed(Math.abs(got.read_total - stated))} apart. It is used for nothing.`, { file, reading, step: 'total' });
    const need = stated > limit(); if (!dry) statements.unshift({ id: next(), fleet_id: b.fleet_id, account: b.account, covers_from: b.covers_from, covers_to: b.covers_to, file_name: file.name, stated_total: stated, read_total: stated, lines: got.lines.length, lines_kept: got.lines.length, lines_repeated: 0, status: need ? 'waiting' : 'ok', why: null, loaded_by: by, loaded_on: now, approved_by: null, ended_by: null, sha });
    return say(r, dry, { step: 'done', id: dry ? null : ids, file, reading, kept: got.lines.length, repeated: 0, needs_second: need, checks: [{ ok: true, text: `Every line adds up to the statement\u2019s own total, ${aed(stated)}.` }, { ok: true, text: 'None of the crossings was in before.' }, { ok: !need, text: need ? `Above ${aed(limit())}: a second person must approve it before it counts.` : 'No second person is needed.' }],
      sentence: `${got.lines.length} crossings for ${nameOf(b.fleet_id)}, ${b.covers_from} to ${b.covers_to}, ${aed(stated)}.${need ? ' It counts once a second person approves it.' : ''}` });
  });

  /* The lines of the Income Statement for the same made-up month. */
  return { use(g) { garage = g; }, book: { now, THIS, M, entries, suppliers, aside, locks, overheads, types, typeOf: T, closedNow, missingOf, limit, next, RECORDERS, FLEETS }, lines: (month) => ({ cor: ['charging', 'driver_pay', 'salik_paid'].map((k) => lineOf(k, month)), ops: ['vehicle', 'employment', 'fees', 'office'].map((k) => lineOf(k, month)) }) };
}
