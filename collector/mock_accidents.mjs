/* ACCIDENTS, MADE UP: every /api/accidents route the pages call, answered from
   rows in memory, for the practice server and the browser suites.
   ─────────────────────────────────────────────────────────────────────────
   Nothing here is a real car, driver, insurer or report. The answers are built
   by the server's own accidentShape() and accidentTotals()
   (api/accident_routes.js), so a claim stands where the real one would and the
   two cannot drift apart. The writes work until the process ends, with the
   refusals a page must live with: a report's colour, a claim before its money,
   never more than was agreed, a payment number once, a second person for a
   driver's part. */
import express from 'express';
import { createHash } from 'node:crypto';
import { accidentShape, accidentTotals } from './api/accident_routes.js';
import { REPORT_COLORS, ACCIDENT_FILES } from './api/public/accident_model.js';
import { dubaiDay } from './api/public/tz.js';

const RECORDERS = ['ahsan', 'haseeb', 'hossam', 'shohaib'];
const today = () => dubaiDay();
const day = (n) => dubaiDay(new Date(Date.parse(`${today()}T08:00:00Z`) + n * 864e5));
const at = (n, hm = '10:00') => new Date(`${day(n)}T${hm}:00+04:00`).toISOString();
const LIMIT = 5000;
const aed = (v) => `AED ${Number(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export function mountAccidentMocks(app) {
  let g = { visits: [], costOf: () => null, gname: () => null, carOf: (plate) => ({ plate, fleet_id: 'ecosine', make: 'Toyota', model: 'Camry' }), drivers: {} };
  let ids = 8000; const next = () => { ids += 1; return ids; };
  const row = (o) => ({ place: null, person_id: null, no_driver_why: null, police_report: null, what_happened: null, recorded_by: 'hossam', recorded_at: o.happened_at, voided_at: null, ...o });
  const rows = [
    row({ id: 1, plate: 'X10011', happened_at: at(-17, '08:20'), place: 'A road by the airport', person_id: 103, fault: 'not_at_fault', police_report: 'PR-000123', what_happened: 'Hit from behind at a red light.' }),
    row({ id: 2, plate: 'X10077', happened_at: at(-92, '22:10'), place: 'The coast road', fault: 'at_fault', person_id: 102, police_report: 'PR-000088' }),
    row({ id: 3, plate: 'X10021', happened_at: at(-2, '13:40'), fault: 'undecided', no_driver_why: 'It was parked at the office' }),
    row({ id: 4, plate: 'X10045', happened_at: at(-40, '18:05'), place: 'A car park', fault: 'at_fault', person_id: 101, police_report: 'PR-000301' }),
  ];
  const claims = [
    { id: 11, accident_id: 1, insurer: 'Insurer A', whose: 'theirs', claim_number: 'CL-9001', asked: 4800, asked_on: day(-15), agreed: 4500, agreed_on: day(-9), refused_on: null, refused_why: null },
    { id: 12, accident_id: 2, insurer: 'Insurer B', whose: 'ours', claim_number: 'CL-7003', asked: 38000, asked_on: day(-80), agreed: 36500, agreed_on: day(-50), refused_on: null, refused_why: null },
    { id: 13, accident_id: 4, insurer: 'Insurer B', whose: 'ours', claim_number: null, asked: 2600, asked_on: day(-30), agreed: null, agreed_on: null, refused_on: null, refused_why: null },
  ];
  const cash = [
    { accident_id: 1, kind: 'insurer', claim_id: 11, share_id: null, reference: 'TT-5521', id: 7101, amount: 2000, on_day: day(-3), book_day: day(-3), entered_by: 'haseeb', approved_by: null, needs_second: false, has_picture: true, no_proof_why: null, state: 'counts' },
    { accident_id: 2, kind: 'insurer', claim_id: 12, share_id: null, reference: 'TT-5410', id: 7102, amount: 36500, on_day: day(-20), book_day: day(-20), entered_by: 'haseeb', approved_by: 'ahsan', needs_second: true, has_picture: true, no_proof_why: null, state: 'counts' },
  ];
  const shares = [{ id: 21, accident_id: 4, person_id: 101, name: 'Driver 1', amount: 600, why: 'Reversed without looking', asked_by: 'hossam', asked_at: at(-20), decision: null, decided_by: null, decided_at: null, decision_why: null, ledger_entry_id: null, given_back_id: null }];
  const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
  const sha = (b) => createHash('sha256').update(b).digest('hex');
  const store = new Map([[sha(PNG), { bytes: PNG, type: 'image/png' }]]);
  const files = [{ accident_id: 1, sha256: sha(PNG), kind: 'police_report', name: 'Report.png', added_by: 'hossam', added_at: at(-16), content_type: 'image/png', byte_len: PNG.length }];
  const events = [];
  const log = (accident_id, by, what, o = {}, when = new Date().toISOString()) => events.push({ accident_id, at: when, by, what, field: null, was: null, now: null, driver: null, amounts: null, note: null, ...o });
  for (const r of rows) log(r.id, 'hossam', 'recorded', {}, r.happened_at);
  log(1, 'hossam', 'claim_opened', { field: 'insurer', now: 'Insurer A' }, at(-15)); log(1, 'haseeb', 'claim', { field: 'agreed', amounts: { was: null, now: 4500 }, note: day(-9) }, at(-9)); log(1, 'haseeb', 'received', { amounts: { was: null, now: 2000 } }, at(-3));

  /* Whose cost a line is, as api/accident_money.js companyLine: the excess is
     the company's on a repair the insurer pays. */
  const partOf = (v, ours) => { const l = (g.lines || []).filter((x) => x.visit_id === v.id && !x.voided && ours === ((v.who_pays || 'company') === 'company' || (x.work_type === 'excess' && v.who_pays !== 'driver')));
    return l.length ? Math.round(l.reduce((s, x) => s + x.parts + x.labour + x.vat, 0) * 100) / 100 : null; };
  const visitsOf = (id) => g.visits.filter((v) => v.accident_id === id && !v.voided).map((v) => ({ id: v.id, garage: g.gname(v.garage_id), work_type: v.work_type, state: v.state, in_at: v.in_at, back_at: v.back_at,
    days: Math.max(0, Math.round((Date.parse(v.back_at || new Date().toISOString()) - Date.parse(v.in_at)) / 864e5)), who_pays: v.who_pays, cost: g.costOf(v.id)?.total ?? null, cost_waits: g.waitsOf?.(v.id) ?? null, ours: partOf(v, true), theirs: partOf(v, false) }));
  const of = (list, id) => list.filter((x) => x.accident_id === id);
  const shape = (r) => { const c = g.carOf(r.plate); return accidentShape({ ...r, fleet_id: c.fleet_id, make: c.make, model: c.model, on_day: dubaiDay(r.happened_at), driver: r.person_id ? g.drivers[r.person_id] || `Driver ${r.person_id - 99}` : null },
    { visits: visitsOf(r.id), claim: of(claims, r.id).at(-1) || null, cash: of(cash, r.id), shares: of(shares, r.id), files: of(files, r.id) }); };
  const all = () => [...rows].sort((a, b) => (a.happened_at < b.happened_at ? 1 : -1)).map(shape);
  const loose = (plate = null) => g.visits.filter((v) => v.kind === 'accident' && !v.voided && !v.accident_id && (!plate || v.plate === plate));

  app.get('/api/accidents', (_, r) => { const list = all(); r.json({ day: today(), rows: list, quiet_days: 14,
    visits_without: loose().map((v) => ({ id: v.id, plate: v.plate, make: g.carOf(v.plate).make, model: g.carOf(v.plate).model, in_at: v.in_at, garage: g.gname(v.garage_id) })), totals: accidentTotals(list) }); });
  app.get('/api/accidents/one', (req, r) => {
    const x = rows.find((a) => a.id === Number(req.query.id)); if (!x) return r.status(404).json({ ok: false, error: 'not_found', detail: 'There is no such accident.' });
    return r.json({ accident: shape(x), events: of(events, x.id).map(({ accident_id, ...e }) => e),
      attachments: of(files, x.id).map(({ accident_id, ...f }) => ({ ...f, expires_on: day(1800), gone: !store.has(f.sha256) })), visits_to_join: loose(x.plate).map((v) => ({ id: v.id, in_at: v.in_at, garage: g.gname(v.garage_id) })),
      shares: of(shares, x.id).map((s) => ({ id: s.id, amount: s.amount, name: s.name, why: s.why, asked_by: s.asked_by, asked_at: s.asked_at, decision: s.decision, decided_by: s.decided_by, decided_at: s.decided_at, decision_why: s.decision_why, given_back: s.given_back_id != null })),
      second_person_above: LIMIT });
  });
  app.get('/api/accidents/attachment', (req, r) => { const f = store.get(String(req.query.sha256)); if (!f) return r.status(410).json({ error: 'gone', detail: 'This file was kept for 5 years and is gone.' }); return r.type(f.type).end(f.bytes); });

  const no = (r, detail, status = 400, more = {}) => r.status(status).json({ ok: false, error: status === 409 ? 'conflict' : 'invalid', detail, ...more });
  const json = express.json();
  const post = (path, fn) => app.post(path, json, (req, r) => {
    const b = req.body || {}; const by = String(b.by || '').toLowerCase();
    if (!RECORDERS.includes(by) && !/@/.test(by)) return no(r, 'Choose who is recording this: ahsan, haseeb, hossam, shohaib. Or sign in.');
    return fn({ ...b, by }, r, b.dry_run === true);
  });
  const find = (b, r) => { const a = rows.find((x) => x.id === Number(b.id)); if (!a) { no(r, 'There is no such accident.', 404); return null; } if (a.voided_at) { no(r, 'This accident was cancelled, so it cannot be changed. Record it again if it did happen.', 409); return null; } return a; };
  const done = (r, dry, o) => r.json({ ok: true, dry_run: dry, ...o, ...(dry ? { id: null } : {}) });
  const join = (a, visitId) => { const v = g.visits.find((x) => x.id === Number(visitId)); if (!v || v.plate !== a.plate || v.kind !== 'accident') return false; Object.assign(v, { accident_id: a.id, driver_id: a.person_id, fault: a.fault, police_report: a.police_report }); return true; };

  post('/api/accidents/record', (b, r, dry) => {
    if (!b.plate) return no(r, 'Type the car\u2019s plate.');
    if (!REPORT_COLORS.some((c) => c.code === b.fault)) return no(r, 'Say what the police report shows: red, green, or not decided yet.');
    if (!b.happened_at || Number.isNaN(Date.parse(b.happened_at))) return no(r, 'When it happened must be a date and time.');
    const same = b.police_report && rows.find((x) => !x.voided_at && x.police_report === b.police_report); if (same) return no(r, `That police report is already on the accident of ${dubaiDay(same.happened_at)} (car ${same.plate}).`, 409, { accident_id: same.id });
    if (dry) return done(r, true, {});
    const a = row({ id: next(), plate: String(b.plate).toUpperCase(), happened_at: new Date(`${b.happened_at}${/Z|[+-]\d\d:\d\d$/.test(b.happened_at) ? '' : ':00+04:00'}`).toISOString(), place: b.place || null, person_id: b.person_id ? Number(b.person_id) : null, no_driver_why: b.no_driver_why || null, fault: b.fault, police_report: b.police_report || null, what_happened: b.what_happened || null, recorded_by: b.by, recorded_at: new Date().toISOString() });
    rows.push(a); log(a.id, b.by, 'recorded'); if (b.visit_id && join(a, b.visit_id)) log(a.id, b.by, 'visit', { now: `Garage visit ${b.visit_id}` });
    return done(r, false, { id: a.id });
  });
  post('/api/accidents/update', (b, r, dry) => {
    const a = find(b, r); if (!a) return undefined; const keys = ['place', 'person_id', 'no_driver_why', 'fault', 'police_report', 'what_happened', 'happened_at'].filter((k) => k in b);
    if (dry) return done(r, true, {});
    for (const k of keys) { const v = b[k] === '' ? null : k === 'happened_at' ? new Date(`${b[k]}:00+04:00`).toISOString() : b[k]; if (v === a[k]) continue; log(a.id, b.by, 'edited', { field: k, was: k === 'person_id' ? null : a[k], now: k === 'person_id' ? null : v }); a[k] = v; }
    for (const v of g.visits) if (v.accident_id === a.id) Object.assign(v, { driver_id: a.person_id, fault: a.fault, police_report: a.police_report });
    return done(r, false, { id: a.id });
  });
  post('/api/accidents/void', (b, r, dry) => {
    const a = find(b, r); if (!a) return undefined; if (String(b.reason || '').trim().length < 3) return no(r, 'Say why, in a few words.');
    if (of(cash, a.id).some((m) => ['counts', 'waiting'].includes(m.state))) return no(r, 'Money is recorded on this accident, from the insurer. Undo that first, on What was recorded.', 409);
    if (!dry) { Object.assign(a, { voided_at: new Date().toISOString(), voided_by: b.by, void_reason: b.reason }); for (const v of g.visits) if (v.accident_id === a.id) v.accident_id = null; log(a.id, b.by, 'voided', { note: b.reason }); }
    return done(r, dry, { id: a.id });
  });
  post('/api/accidents/visit', (b, r) => { const a = find(b, r); if (!a) return undefined; if (b.leave) { const v = g.visits.find((x) => x.id === Number(b.visit_id)); if (v) v.accident_id = null; } else if (!join(a, b.visit_id)) return no(r, 'There is no such garage visit.', 404); log(a.id, b.by, 'visit', { now: `Garage visit ${b.visit_id}` }); return done(r, false, { id: a.id, visit_id: Number(b.visit_id) }); });
  post('/api/accidents/claim', (b, r, dry) => {
    const a = find(b, r); if (!a) return undefined; let c = of(claims, a.id).at(-1);
    if (!c && !String(b.insurer || '').trim()) return no(r, 'Type the insurer\u2019s name.'); if (!c && !['ours', 'theirs'].includes(b.whose)) return no(r, 'Say whose insurer it is: ours, or the other driver\u2019s.');
    if (dry) return done(r, true, {});
    if (!c) { c = { id: next(), accident_id: a.id, insurer: b.insurer, whose: b.whose, claim_number: null, asked: null, asked_on: null, agreed: null, agreed_on: null, refused_on: null, refused_why: null }; claims.push(c); log(a.id, b.by, 'claim_opened', { field: 'insurer', now: b.insurer }); }
    for (const k of ['insurer', 'whose', 'claim_number', 'refused_on', 'refused_why']) if (k in b) c[k] = b[k] || null;
    for (const k of ['asked', 'agreed']) if (k in b) { const v = b[k] === '' || b[k] == null ? null : Number(String(b[k]).replace(/,/g, '')); log(a.id, b.by, 'claim', { field: k, amounts: { was: c[k], now: v } }); c[k] = v; c[`${k}_on`] = v == null ? null : b[`${k}_on`] || today(); }
    return done(r, false, { id: a.id, claim_id: c.id });
  });
  post('/api/accidents/received', (b, r, dry) => {
    const a = find(b, r); if (!a) return undefined; const c = of(claims, a.id).at(-1);
    if (!c) return no(r, 'Open the claim first: money received belongs to a claim.'); if (c.agreed == null) return no(r, 'Type the amount the insurer agreed first. What arrives is checked against it.');
    const amount = Number(String(b.amount || '').replace(/,/g, '')); if (!(amount > 0)) return no(r, 'The amount received must be an amount in AED, like 1250.50.');
    if (!String(b.reference || '').trim()) return no(r, 'Type the transfer or cheque number. It is how the same payment is not recorded twice.');
    const live = of(cash, a.id).filter((m) => m.kind === 'insurer' && ['counts', 'waiting'].includes(m.state)); const got = live.reduce((s, m) => s + m.amount, 0);
    if (live.some((m) => m.reference === b.reference)) return no(r, `Payment ${b.reference} is already recorded on this accident.`, 409);
    if (got + amount > c.agreed + 0.004) return no(r, `The insurer agreed ${aed(c.agreed)}${got ? ` and ${aed(got)} is recorded` : ''}. ${aed(amount)} more would be over it. Change the amount agreed first if it is higher.`);
    if (!b.receipt_sha && String(b.no_proof_why || '').trim().length < 3) return no(r, 'Received from insurers needs a picture of the bill. Add one, or say in a few words why there is none.');
    const two = amount > LIMIT; const id = next();
    if (!dry) { cash.push({ accident_id: a.id, kind: 'insurer', claim_id: c.id, share_id: null, reference: b.reference, id, amount, on_day: b.on || today(), book_day: b.on || today(), entered_by: b.by, approved_by: null, needs_second: two, has_picture: Boolean(b.receipt_sha), no_proof_why: b.no_proof_why || null, state: two ? 'waiting' : 'counts' }); log(a.id, b.by, 'received', { amounts: { was: null, now: amount } }); }
    return done(r, dry, { id: a.id, cost_id: dry ? null : id, needs_second: two, checks: [{ ok: true, text: `Payment ${b.reference} is not recorded anywhere yet.` }, { ok: true, text: `${aed(got + amount)} of the ${aed(c.agreed)} agreed is then recorded.` }, { ok: !two, text: two ? `It is above ${aed(LIMIT)}, so a second person approves it.` : `It is not above ${aed(LIMIT)}, so no second person is needed.` }],
      sentence: `${aed(amount)} from ${c.insurer} lowers the cost of car ${a.plate} by the same amount, on ${b.on || today()}${two ? ', once a second person approves it' : ''}. ${c.agreed - got - amount < 0.005 ? 'The claim is then paid in full.' : `${aed(c.agreed - got - amount)} is still owed.`}` });
  });
  post('/api/accidents/share', (b, r, dry) => { const a = find(b, r); if (!a) return undefined; if (!a.person_id) return no(r, 'Say who was driving first.'); if (a.fault === 'not_at_fault') return no(r, 'The report is green: our driver was not at fault, so he pays nothing.');
    const amount = Number(b.amount); if (!(amount > 0)) return no(r, 'The driver\u2019s part must be an amount in AED, like 1250.50.'); if (String(b.why || '').trim().length < 3) return no(r, 'Say why he would pay it, in a few words.');
    const s = { id: next(), accident_id: a.id, person_id: a.person_id, name: g.drivers[a.person_id] || 'Driver', amount, why: b.why, asked_by: b.by, asked_at: new Date().toISOString(), decision: null, decided_by: null, decided_at: null, decision_why: null, ledger_entry_id: null, given_back_id: null };
    if (!dry) { shares.push(s); log(a.id, b.by, 'share_asked', { amounts: { was: null, now: amount }, note: b.why }); } return done(r, dry, { id: a.id, share_id: s.id, sentence: null }); });
  post('/api/accidents/share/decide', (b, r, dry) => { const s = shares.find((x) => x.id === Number(b.share_id)); if (!s) return no(r, 'There is no such question.', 404); if (s.decision) return no(r, 'That was already decided.', 409);
    if (!['charge', 'company'].includes(b.decision)) return no(r, 'Say whether the driver pays it or the company does.'); if (String(b.why || '').trim().length < 3) return no(r, 'Say why, in a few words.');
    const charge = b.decision === 'charge'; const a = rows.find((x) => x.id === s.accident_id);
    if (charge && b.by === s.asked_by) return no(r, 'Someone other than the person who asked decides that a driver pays.'); if (charge && !b.receipt_sha) return no(r, 'A charge to a driver needs a picture of what he signed. Add it, or let the company pay.');
    if (!dry) { Object.assign(s, { decision: b.decision, decided_by: b.by, decided_at: new Date().toISOString(), decision_why: b.why, ledger_entry_id: charge ? next() : null });
      if (charge) cash.push({ accident_id: a.id, kind: 'driver', claim_id: null, share_id: s.id, reference: null, id: next(), amount: s.amount, on_day: today(), book_day: today(), entered_by: b.by, approved_by: null, needs_second: false, has_picture: true, no_proof_why: null, state: 'counts' });
      log(a.id, b.by, 'share_decided', { now: charge ? 'The driver pays it' : 'The company pays it', note: b.why }); }
    return done(r, dry, { id: a.id, share_id: s.id, sentence: charge ? `${s.name} pays ${aed(s.amount)}: one line on his account, and the cost of car ${a.plate} falls by the same amount.` : `The company pays ${aed(s.amount)}. Nothing is written on ${s.name}\u2019s account.` }); });
  app.post('/api/accidents/attachment', express.raw({ type: ['image/*', 'application/pdf'], limit: '5mb' }), (req, r) => {
    const { accident, kind, name, by } = req.query; const a = find({ id: accident }, r); if (!a) return undefined;
    if (!RECORDERS.includes(by) && !/@/.test(String(by || ''))) return no(r, 'Choose who is recording this: ahsan, haseeb, hossam, shohaib. Or sign in.');
    if (!Buffer.isBuffer(req.body) || !req.body.length) return no(r, 'Send a photo (JPEG, PNG or WebP) or a PDF.'); if (!ACCIDENT_FILES.some((k) => k.code === kind)) return no(r, 'Say what the file is.');
    const h = sha(req.body); const type = String(req.headers['content-type'] || '').split(';')[0]; store.set(h, { bytes: req.body, type });
    if (!files.some((f) => f.accident_id === a.id && f.sha256 === h)) files.push({ accident_id: a.id, sha256: h, kind, name: name || null, added_by: by, added_at: new Date().toISOString(), content_type: type, byte_len: req.body.length });
    log(a.id, by, 'file', { now: ACCIDENT_FILES.find((k) => k.code === kind).label }); return done(r, false, { id: a.id, sha256: h, already_held: false });
  });
  /* Undoing it is the cost book's own address; a line that is not ours goes on
     to mock_costs.mjs. */
  app.post('/api/costs/reverse', json, (req, r, on) => {
    const m = cash.find((x) => x.id === Number(req.body?.id)); if (!m) return on();
    if (String(req.body.why || '').trim().length < 3) return no(r, 'Say why it is undone.');
    if (m.state !== 'counts') return no(r, m.state === 'waiting' ? 'It still waits for a second person, so it is in no total. Turn it down instead.' : 'It is already undone, or waiting for a second person to undo it.', 409);
    const dry = req.body.dry_run !== false; if (!dry) { m.state = 'undone'; const s = shares.find((x) => x.id === m.share_id); if (s) s.given_back_id = next(); }
    return r.json({ ok: true, dry_run: dry, id: dry ? null : next(), needs_second: false, sentence: `It is undone by a second line of ${aed(m.amount)}. Both stay on the list.` });
  });
  return { use(garage) { g = garage; for (const [visit, id] of [[103, 1], [94, 2]]) { const v = g.visits.find((x) => x.id === visit); if (v) Object.assign(v, { accident_id: id, driver_id: rows.find((x) => x.id === id).person_id }); } } };
}
