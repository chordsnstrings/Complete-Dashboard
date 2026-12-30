/* THE GARAGE, MADE UP — every /api/garage route the pages call, answered from
   rows in memory, for the mock server (mockapi.mjs) and the browser suites.
   ─────────────────────────────────────────────────────────────────────────
   Nothing here is a real car, driver, garage or bill. The plates start at
   X10001, the people are "Driver 3" and "Keeper A". The POSTs work: a visit
   opened on the page is listed, moved, given lines and a bill, and voided,
   until the process ends — so a form can be proved by what the page shows
   next, not only by what it sent.

   The rules a page must live with are kept here too, because a mock that
   accepts everything teaches a page nothing: one open visit a car, a fault on
   every accident and on nothing else, a reason on every cancelled row, a bill
   number once per garage, and a name on every entry while nobody is signed in
   (api/ledger_routes.js SUPERVISORS). A refusal is { error, detail }, the
   detail written for the person who pressed the button.

   Every figure is derived from the rows (a cost is the sum of its lines, a
   day count is Dubai days), so two routes cannot disagree about one visit. */
import express from 'express';
import { createHash } from 'node:crypto';
import { WORK_TYPE, VISIT_STATE, REPEAT_DAYS, GARAGE_KINDS, OUT_REASONS, ATTACHMENT_KINDS } from './api/public/garage_model.js';
import { dubaiDay } from './api/public/tz.js';

const RECORDERS = ['ahsan', 'haseeb', 'hossam', 'shohaib'];
const DAY = 864e5;
const today = () => dubaiDay();
const day = (n) => dubaiDay(new Date(Date.parse(`${today()}T08:00:00Z`) + n * DAY));
const at = (n, hm = '10:00') => new Date(`${day(n)}T${hm}:00+04:00`).toISOString();
const daysFrom = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / DAY);
const r2 = (n) => Math.round(n * 100) / 100;
const plate = (n) => `X${10000 + n}`;
/* A one-pixel PNG and the smallest PDF a reader opens: files with bytes. */
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const PDF = Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n');
const sha = (b) => createHash('sha256').update(b).digest('hex');

export function mountGarageMocks(app) {
  /* ── the cars ─────────────────────────────────────────────────────────── */
  const TOTAL = 139;
  const TESLAS = new Set([2, 14, 18, 30, 40]);
  const cars = Array.from({ length: TOTAL }, (_, i) => {
    const n = i + 1; const tesla = TESLAS.has(n);
    return { plate: plate(n), fleet_id: n % 3 ? 'ecosine' : 'egari', make: tesla ? 'Tesla' : n % 2 ? 'Lexus' : 'Toyota',
      model: tesla ? (n % 4 ? 'Model Y' : 'Model 3') : n % 2 ? 'ES 300h' : 'Camry', year: 2021 + (n % 4) };
  });
  const car = (p) => cars.find((c) => c.plate === p) || { plate: p, fleet_id: 'ecosine', make: 'Toyota', model: 'Camry', year: 2022 };
  const carOf = (p) => { const { year, ...c } = car(p); return c; };
  const owners = cars.map((c, i) => (i % 5 === 4 ? null : { plate: c.plate, person: i % 2 ? 'Keeper A' : 'Keeper B', user_id: i % 2 ? 901 : 902, from_day: day(-120), set_by: 'hossam' })).filter(Boolean);
  const responsible = (p) => owners.filter((o) => o.plate === p).at(-1)?.person ?? null;
  const drivers = { 101: 'Driver 1', 102: 'Driver 2', 103: 'Driver 3' };

  /* ── the garages ──────────────────────────────────────────────────────── */
  let ids = 5000; const next = () => { ids += 1; return ids; };
  const garages = [
    { id: 1, name: 'Garage A', kind: 'general', contact_name: 'Front desk', contact_phone: '+971500000001', notes: null, retired_at: null,
      places: [{ id: 11, label: 'Main yard', lat: 25.1301, lng: 55.2301, radius_m: 150 }, { id: 12, label: 'Second yard', lat: 25.1402, lng: 55.2402, radius_m: 120 }] },
    { id: 2, name: 'Garage B', kind: 'body', contact_name: null, contact_phone: null, notes: 'Asks for a photo of the damage first.', retired_at: null,
      places: [{ id: 13, label: null, lat: 25.2203, lng: 55.3503, radius_m: 150 }] },
    { id: 3, name: 'Garage C', kind: 'electric', contact_name: 'Front desk', contact_phone: '+971500000003', notes: null, retired_at: null, places: [] },
    { id: 4, name: 'Old garage', kind: 'tyres', contact_name: null, contact_phone: null, notes: null, retired_at: at(-200), places: [] },
  ];
  const gname = (id) => garages.find((g) => g.id === Number(id))?.name ?? null;

  /* ── visits, lines, invoices, files, changes ──────────────────────────── */
  const visit = (o) => ({ garage_id: null, reason: null, expected_back: null, back_at: null, driver_id: null, fault: null, police_report: null, insurer: null,
    surveyed_on: null, approved_on: null, who_pays: null, km_in: null, km_in_from: null, km_out: null, km_out_from: null, tesla_visit_id: null, opened_by: 'hossam', voided: null, accident_id: null, history: null, ...o, opened_at: o.opened_at || o.in_at });
  const visits = [
    visit({ id: 101, plate: plate(2), kind: 'maintenance', work_type: 'brakes', reason: 'Noise from the front when braking.', garage_id: 1, state: 'repair', in_at: at(-3, '11:30'), expected_back: day(1), km_in: 84210, km_in_from: 'tracker', who_pays: 'company' }),
    visit({ id: 102, plate: plate(8), kind: 'maintenance', work_type: 'electrical', garage_id: 2, state: 'parts', in_at: at(-11, '09:15'), expected_back: day(-2), reason: 'The main battery relay is on order.', km_in: 121880, km_in_from: 'typed' }),
    visit({ id: 103, plate: plate(11), kind: 'accident', work_type: 'body', garage_id: 1, state: 'repair', in_at: at(-16, '16:40'), expected_back: day(10), driver_id: 103, fault: 'not_at_fault', police_report: 'PR-000123', insurer: 'Insurer A', surveyed_on: day(-14), who_pays: 'insurer', reason: 'Rear bumper and boot lid.' }),
    visit({ id: 104, plate: plate(18), kind: 'maintenance', work_type: 'service', garage_id: 3, state: 'ready', in_at: at(-1, '10:05'), expected_back: day(0) }),
    visit({ id: 105, plate: plate(30), kind: 'maintenance', work_type: 'ac', state: 'waiting', in_at: at(-2, '08:20'), reason: 'Blows warm air.' }),
    visit({ id: 90, plate: plate(2), kind: 'maintenance', work_type: 'brakes', garage_id: 1, state: 'back', in_at: at(-41, '10:00'), expected_back: day(-40), back_at: at(-40, '17:00'), km_in: 80102, km_in_from: 'typed', km_out: 80110, km_out_from: 'typed', who_pays: 'company' }),
    visit({ id: 91, plate: plate(40), kind: 'maintenance', work_type: 'tyres', garage_id: 1, state: 'back', in_at: at(-20, '12:00'), back_at: at(-18, '12:00') }),
    visit({ id: 92, plate: plate(40), kind: 'maintenance', work_type: 'tyres', garage_id: 2, state: 'back', in_at: at(-64, '12:00'), back_at: at(-62, '12:00') }),
    visit({ id: 93, plate: plate(51), kind: 'maintenance', work_type: 'suspension', garage_id: 3, state: 'back', in_at: at(-35, '12:00'), back_at: at(-31, '12:00') }),
    visit({ id: 94, plate: plate(77), kind: 'accident', work_type: 'body', garage_id: 2, state: 'written_off', in_at: at(-90, '12:00'), back_at: null, fault: 'at_fault', police_report: 'PR-000088', insurer: 'Insurer A' }),
    visit({ id: 95, plate: plate(60), kind: 'maintenance', work_type: 'glass', garage_id: 1, state: 'repair', in_at: at(-9, '12:00'), voided: { at: at(-9, '12:20'), by: 'hossam', reason: 'Opened on the wrong car.' } }),
  ];
  const line = (id, visit_id, work_type, description, quantity, parts, labour, o = {}) => ({ id, visit_id, work_type, description, quantity, parts, labour, vat: r2((parts + labour) * 0.05),
    warranty_months: null, warranty_km: null, invoice_id: null, added_by: 'hossam', added_at: at(-2, '12:00'), waits: false, from_shelf: false, voided: null, ...o });
  const lines = [
    line(201, 101, 'brakes', 'Front brake pads', 1, 280, 0), line(202, 101, 'brakes', 'Brake discs', 2, 640, 0), line(203, 101, 'brakes', 'Labour', 1, 0, 120),
    line(204, 101, 'brakes', 'Brake fluid', 1, 45, 0, { voided: { at: at(-1, '09:00'), by: 'hossam', reason: 'Not used in the end.' } }),
    line(210, 102, 'electrical', 'Relay, on order', 1, 380, 80, { invoice_id: 301 }),
    line(220, 90, 'brakes', 'Front brake pads', 1, 280, 60, { warranty_months: 3, warranty_km: 5000, invoice_id: 302, added_at: at(-40) }),
    line(221, 91, 'tyres', 'Two front tyres', 2, 720.5, 40, { invoice_id: 303, added_at: at(-18) }), line(222, 92, 'tyres', 'Two front tyres', 2, 690, 40, { added_at: at(-62) }),
    line(223, 93, 'suspension', 'Lower arm, left', 1, 540, 150, { added_at: at(-31) }),
  ];
  const invoices = [
    { id: 301, visit_id: 102, garage_id: 2, number: 'B-1001', invoice_date: day(-3), total_incl: 525, voided: null },
    { id: 302, visit_id: 90, garage_id: 1, number: 'A-0420', invoice_date: day(-40), total_incl: 357, voided: null },
    { id: 303, visit_id: 91, garage_id: 1, number: 'A-0477', invoice_date: day(-18), total_incl: null, voided: null },
  ];
  const files = new Map([[sha(PNG), { bytes: PNG, type: 'image/png' }], [sha(PDF), { bytes: PDF, type: 'application/pdf' }]]);
  const attached = [
    { visit_id: 103, sha256: sha(PNG), kind: 'photo', name: 'Rear bumper.png', content_type: 'image/png', byte_len: PNG.length, added_by: 'hossam', added_at: at(-16, '17:00'), expires_on: day(1809) },
    { visit_id: 103, sha256: sha(PDF), kind: 'police_report', name: 'Police report.pdf', content_type: 'application/pdf', byte_len: PDF.length, added_by: 'hossam', added_at: at(-16, '17:02'), expires_on: day(1809) },
    { visit_id: 90, sha256: 'f'.repeat(64), kind: 'invoice', name: 'A-0420.pdf', content_type: 'application/pdf', byte_len: 48211, added_by: 'hossam', added_at: at(-40), expires_on: day(-1) },
  ];
  const events = [];
  const log = (visit_id, by, what, o = {}, when = new Date().toISOString()) => events.push({ visit_id, at: when, by, what, field: null, was: null, now: null, note: null, ...o });
  for (const v of visits) {
    log(v.id, v.opened_by, 'opened', { now: v.id === 101 || v.id === 102 ? 'waiting' : v.state }, v.in_at);
    if (v.voided) log(v.id, v.voided.by, 'voided', { note: v.voided.reason }, v.voided.at);
  }
  log(101, 'hossam', 'state', { field: 'state', was: 'waiting', now: 'repair' }, at(-3, '14:10'));
  log(102, 'hossam', 'state', { field: 'state', was: 'waiting', now: 'repair' }, at(-10, '09:30'));
  log(102, 'hossam', 'expected_back', { field: 'expected_back', was: day(-7), now: day(-5) }, at(-8, '10:00')); log(102, 'hossam', 'note', { note: 'The garage was full.' }, at(-8, '10:00'));
  log(102, 'haseeb', 'state', { field: 'state', was: 'repair', now: 'parts' }, at(-6, '10:00'));
  log(102, 'haseeb', 'expected_back', { field: 'expected_back', was: day(-5), now: day(-2) }, at(-6, '10:02')); log(102, 'haseeb', 'note', { note: 'The part is late.' }, at(-6, '10:02'));

  /* ── out of service, and the answered suggestions ─────────────────────── */
  const outs = [
    { id: 401, plate: plate(5), from_day: day(-5), to_day: null, reason: 'no_driver', note: null, set_by: 'haseeb' },
    { id: 402, plate: plate(26), from_day: day(-2), to_day: null, reason: 'for_sale', note: 'Returned to the lessor this week.', set_by: 'haseeb' },
  ];
  const idle = [plate(14), plate(33)];
  const answered = new Set();
  const teslaServices = [{ visit_id: 'TS-77', plate: plate(40), at: at(-30, '09:00'), completed_at: at(-29, '15:00'), place: 'Tesla service centre', status: 'completed' }];

  /* ── the shapes ───────────────────────────────────────────────────────── */
  const isOpen = (v) => !v.voided && !v.back_at && v.state !== 'written_off';
  const linesOf = (id) => lines.filter((l) => l.visit_id === id && !l.voided && !l.waits);
  /* A bill above the limit waits for a second person (api/garage_second.js):
     lines typed here are held against it, the made-up ones were there before. */
  const seconds = []; const limit = () => 1000; const size = (l) => l.reduce((s, x) => s + x.parts + x.labour + x.vat, 0); const fresh = new Set();
  const settle = (id, by) => {
    let says = null; const live = lines.filter((l) => l.visit_id === id && !l.voided && !l.from_shelf);
    for (const g of seconds.filter((x) => x.visit_id === id && x.open)) g.keep = false;
    for (const inv of new Set(live.map((l) => l.invoice_id))) {
      const bill = live.filter((l) => l.invoice_id === inv); const open = bill.filter((l) => fresh.has(l.id) && (!l.second || l.waits)); if (!open.length) continue;
      const all = r2(Math.max(size(bill), invoices.find((i) => i.id === inv)?.total_incl || 0)); const wait = all > limit(); let g = null;
      if (wait) { g = seconds.find((x) => x.open && x.visit_id === id && x.invoice_id === inv); if (!g) { g = { id: next(), visit_id: id, invoice_id: inv, open: true }; seconds.push(g); } Object.assign(g, { keep: true, by, on: today(), why: `The bill is ${money(all)}, above ${money(limit())}.` }); says = `${g.why} It waits for a second person and is not in the car\u2019s cost until then.`; }
      for (const l of open) { l.waits = wait; l.second = g?.id ?? null; }
    }
    for (const g of seconds.filter((x) => x.visit_id === id && x.open && !x.keep)) g.open = false;
    return says;
  };
  const money = (n) => `AED ${Number(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const waitsOf = (id) => { const l = lines.filter((x) => x.visit_id === id && !x.voided && x.waits); return l.length ? r2(size(l)) : null; };
  /** What waits, for the cost book's one list (mock_costs.mjs), and its answer. */
  const garageWaiting = () => seconds.filter((g) => g.open).map((g) => { const v = visits.find((x) => x.id === g.visit_id); const l = lines.filter((x) => x.second === g.id && x.waits && !x.voided); const i = invoices.find((x) => x.id === g.invoice_id); const d = i?.invoice_date || dubaiDay(v.in_at);
    return { id: g.id, visit_id: v.id, import_id: null, second_why: g.why, asked_by: g.by, entered_on: g.on, file_name: null, gross: r2(size(l)), vat: r2(l.reduce((s, x) => s + x.vat, 0)), lines: l.length, bills: i ? 1 : 0, typed_by: [...new Set(l.map((x) => x.added_by))], a: d, b: d, plate: v.plate, fleet_id: carOf(v.plate).fleet_id, garage: gname(v.garage_id), invoice_number: i?.number ?? null, reason: v.reason, who_pays: v.who_pays || 'company', label: 'Garage bill', entered_by: g.by, description: [gname(v.garage_id), v.reason].filter(Boolean).join(': ') || 'Garage visit' }; });
  const answerGarage = (b) => {
    const w = garageWaiting().find((x) => x.id === Number(b.garage_second_id)); if (!w) return { status: 409, detail: 'That garage bill was already answered, or no longer waits.' }; const g = seconds.find((x) => x.id === w.id); const mine = lines.filter((x) => x.second === g.id && x.waits && !x.voided);
    if (b.answer !== 'approve') { if (String(b.why || '').trim().length < 3) return { status: 400, detail: 'Say why it is turned down.' }; if (b.dry_run === false) { g.open = false; for (const l of mine) { l.waits = false; l.voided = { at: new Date().toISOString(), by: b.by, reason: `Turned down by ${b.by}: ${b.why}` }; } log(g.visit_id, b.by, 'note', { note: `The bill was turned down: ${b.why}` }); } return { sentence: `The garage bill of ${money(w.gross)} for ${w.plate} is turned down and is in no total. The lines stay on the visit, crossed out.` }; }
    if ([...w.typed_by, w.asked_by].includes(b.by)) return { status: 400, detail: 'A second person must approve it: you typed it, or a part of it, yourself.' };
    if (b.dry_run === false) { g.open = false; for (const l of mine) l.waits = false; log(g.visit_id, b.by, 'note', { note: 'A second person approved the bill.' }); } return { sentence: `Approved: the garage bill of ${money(w.gross)} for ${w.plate}, typed by ${w.asked_by}. It is in the car\u2019s cost now.` };
  };
  const costOf = (id) => {
    const l = linesOf(id); if (!l.length) return null;
    const net = r2(l.reduce((s, x) => s + x.parts + x.labour, 0)); const vat = r2(l.reduce((s, x) => s + x.vat, 0));
    return { net, vat, total: r2(net + vat), lines: l.length };
  };
  /* As api/garage_sql.js garageWarranty: held, ended or not known, and the days
     only for a promise in months that still held. A finished one answered 0 days
     here until 2026-12-25, where the server answers null, and the page read that
     null as "no warranty was written down" on the live site alone. */
  const warrantyOf = (prev, v) => {
    const lines = linesOf(prev.id).filter((l) => l.work_type === v.work_type && (l.warranty_months || l.warranty_km)); let held = false; let unknown = !lines.length; let left = null;
    for (const l of lines) {
      const days = l.warranty_months ? l.warranty_months * 30 - daysFrom(dubaiDay(prev.back_at || prev.in_at), dubaiDay(v.in_at)) : null;
      const from = prev.km_out ?? prev.km_in; const byKm = !l.warranty_km ? null : from == null || v.km_in == null ? undefined : v.km_in - from <= l.warranty_km;
      if ((days != null && days < 0) || byKm === false) continue;
      if (byKm === undefined) { unknown = true; continue; }
      held = true; if (days != null) left = Math.max(left ?? 0, days);
    }
    return { under_warranty: held ? true : unknown ? null : false, warranty_left_days: held ? left : null };
  };
  const repeatOf = (v) => {
    const inDay = dubaiDay(v.in_at);
    const prev = visits.filter((p) => p.id !== v.id && !p.voided && p.plate === v.plate && p.work_type === v.work_type && p.in_at < v.in_at)
      .map((p) => ({ p, ago: daysFrom(dubaiDay(p.back_at || p.in_at), inDay) })).filter((x) => x.ago <= REPEAT_DAYS).sort((a, b) => a.ago - b.ago)[0];
    return prev ? { visit_id: prev.p.id, days_ago: prev.ago, garage: gname(prev.p.garage_id), work_type: prev.p.work_type, ...warrantyOf(prev.p, v) } : null;
  };
  const shape = (v, { cost = true } = {}) => {
    const c = carOf(v.plate); const end = v.back_at ? dubaiDay(v.back_at) : today();
    const late = isOpen(v) && v.expected_back ? Math.max(0, daysFrom(v.expected_back, today())) : 0;
    const { garage_id, ...rest } = v;
    return { ...c, ...rest, garage_id, garage: gname(garage_id), days: v.history && v.back_at === v.in_at ? null : Math.max(0, daysFrom(dubaiDay(v.in_at), end)), days_late: late,
      driver: v.driver_id ? drivers[v.driver_id] || `Driver ${v.driver_id - 99}` : null, responsible: responsible(v.plate), ...(cost ? { cost: costOf(v.id) } : {}), cost_waits: waitsOf(v.id), repeat_of: repeatOf(v) };
  };
  const openVisit = (p) => visits.find((v) => v.plate === p && isOpen(v)) || null;
  const outOf = (p) => outs.find((o) => o.plate === p && !o.to_day) || null;
  const tyre = (bar, warn = null) => ({ bar, warn });
  /* The full Tesla shape, as /api/tesla/fleet gives it, for the visit page. */
  const teslaOf = (p) => {
    const c = car(p); if (c.make !== 'Tesla') return null;
    const n = Number(p.slice(1)) - 10000; const old = n === 30; const level = n === 14 ? 11 : 64;
    return { ...c, vin_end: `00${n}`.slice(-4).padStart(4, '0'), driver: null, driver_id: null, state: old ? 'offline' : 'asleep', in_service: n === 14, in_service_since: n === 14 ? at(-2, '18:00') : null,
      read_at: old ? at(-6, '07:40') : new Date(Date.now() - 3.1 * 36e5).toISOString(), age_h: old ? 146 : 3.1, fresh: !old,
      battery: { level, limit: 80, range_km: Math.round(level * 4.6), charging_state: 'Disconnected', charging: false },
      range: n === 30 ? { km: null, basis: null, tesla_km: null, km_per_pct: null, samples: 0, low_km: null, high_km: null, why: 'The last reading is six days old.' }
        : { km: Math.round(level * 3.9), basis: 'predicted', tesla_km: Math.round(level * 4.6), km_per_pct: 3.9, samples: 23, low_km: Math.round(level * 3.5), high_km: Math.round(level * 4.3), why: null },
      tyres: { fl: tyre(2.9), fr: tyre(2.9), rl: tyre(2.85), rr: tyre(n === 14 ? 1.9 : 2.8, n === 14 ? 'hard' : 'soft'), warn: n === 14 ? 'hard' : 'soft' },
      open_parts: [], software: '2026.38.9', update: null, alerts_24h: n === 14 ? 2 : 0, last_alert: n === 14 ? { at: at(-1, '21:14'), text: 'Tyre pressure very low. Pull over safely and check for a flat tyre.' } : null,
      warranty: { basic: { state: 'active', until_day: day(420), until_km: 80000, ended_at: null }, battery: { state: 'active', until_day: day(1880), until_km: 192000, ended_at: null } },
      last_service: null, needs: n === 14 ? [{ code: 'tyre_hard', text: 'A tyre is far below its pressure.', severity: 'now', since: at(-1, '21:14') }] : [], visit: null };
  };

  /* ── what needs an answer ─────────────────────────────────────────────── */
  const suggestions = () => [
    { key: `tesla_in_service:${plate(14)}:${day(-2)}`, kind: 'tesla_in_service', plate: plate(14), title: 'Tesla says this car is in service',
      detail: 'No garage visit is open.', source: 'Tesla', at: at(-2, '18:00'),
      action: { do: 'open_visit', prefill: { plate: plate(14), kind: 'maintenance', work_type: 'tyres', reason: 'Tesla says the car is in service.', in_at: at(-2, '18:00'), garage_id: 3 } }, live: () => !openVisit(plate(14)) },
    { key: `visit_but_working:${plate(18)}:v104:${today()}`, kind: 'visit_but_working', plate: plate(18), title: 'Visit open, but the car is working',
      detail: 'First ride after going in: 21:10 yesterday.', source: 'Bookings', at: at(0, '08:40'), action: { do: 'close_visit', prefill: { plate: plate(18), visit_id: 104, back_at: at(-1, '21:10') } }, live: () => isOpen(visits.find((v) => v.id === 104)) },
    { key: `at_garage:${plate(33)}:2`, kind: 'at_garage', plate: plate(33), title: 'Standing at a garage, no visit open', place: { garage_id: 2, garage: 'Garage B', label: 'Workshop' },
      detail: 'There since yesterday morning.', source: 'Tracker', at: at(-1, '07:10'),
      action: { do: 'open_visit', prefill: { plate: plate(33), kind: 'maintenance', garage_id: 2, in_at: at(-1, '07:10') } }, live: () => !openVisit(plate(33)) },
    { key: `overdue_back:${plate(8)}:v102:${day(-2)}`, kind: 'overdue_back', plate: plate(8), title: 'Expected back two days ago, still out',
      detail: '2 days late. Set a new date, or mark it back.', source: 'Garage', at: at(-2, '23:59'), action: { do: 'look', prefill: { plate: plate(8), visit_id: 102 } }, live: () => isOpen(visits.find((v) => v.id === 102)) },
    { key: `no_reason:${plate(33)}:${day(-2)}`, kind: 'no_reason', plate: plate(33), title: 'No booking for 2 days, no reason given',
      detail: 'The last booking was two days ago.', source: 'Bookings', at: at(-2, '19:05'), action: { do: 'give_reason', prefill: { plate: plate(33) } }, live: () => !openVisit(plate(33)) && !outOf(plate(33)) },
    { key: `tesla_service_visit:${plate(40)}:TS-77`, kind: 'tesla_service_visit', plate: plate(40), title: 'Tesla serviced this car; no visit here',
      detail: 'Tesla service centre, one day.', source: 'Tesla', at: teslaServices[0].at,
      action: { do: 'open_visit', prefill: { plate: plate(40), kind: 'maintenance', work_type: 'diagnostics', in_at: teslaServices[0].at, back_at: teslaServices[0].completed_at, tesla_visit_id: 'TS-77' } }, live: () => !visits.some((v) => v.tesla_visit_id === 'TS-77' && !v.voided) },
    { key: `done_twice:${plate(40)}:tyres:v91`, kind: 'done_twice', plate: plate(40), title: 'Tyres again within 42 days',
      detail: 'Garage B, then Garage A.', source: 'Garage', at: at(-20), action: { do: 'look', prefill: { plate: plate(40), visit_id: 91 } }, live: () => true },
    /* One card for two warnings of one car (api/garage_suggest.js onePerCar). */
    { key: `tesla_service_alert:${plate(40)}:MADE_b2:${day(-1)}`, also: [`tesla_service_alert:${plate(40)}:MADE_b1:${day(-1)}`], kind: 'tesla_service_alert', plate: plate(40), title: 'Tesla asks for this car to be serviced',
      detail: 'Rear left belt fault. Service is required. And 1 more: Rear right belt fault. Service is required.', source: 'Tesla', at: at(-1, '09:30'),
      action: { do: 'open_visit', prefill: { plate: plate(40), kind: 'maintenance', work_type: 'diagnostics', reason: 'Rear left belt fault. Service is required.' } }, live: () => !openVisit(plate(40)) },
  ].filter((s) => !answered.has(s.key) && s.live()).map(({ live, ...s }) => s);

  const offRoad = () => {
    const row = (p, why, since, o = {}) => ({ ...carOf(p), why, visit: null, out: null, days_late: 0, since, days: Math.max(0, daysFrom(since, today())),
      since_at_least: false,
      /* Idle from the day after the last booking (api/garage_sql.js garageStanding). */
      last_booking_at: at(daysFrom(today(), since) - 1, '19:05'), last_driver: 'Driver 2', last_driver_id: 102, last_seen_at: new Date(Date.now() - 12 * 6e4).toISOString(), tracker: 'reporting', responsible: responsible(p),
      tesla: ((t) => (t ? { read_at: t.read_at, state: t.state, in_service: t.in_service, battery: t.battery.level, tyres_warn: t.tyres.warn } : null))(teslaOf(p)), ...o });
    const rows = [
      ...idle.filter((p) => !openVisit(p) && !outOf(p)).map((p, i) => row(p, 'no_reason', day(i ? -2 : -3), i ? { tracker: 'silent', last_seen_at: at(-2, '20:00') } : {})),
      ...visits.filter(isOpen).map((v) => row(v.plate, 'garage', dubaiDay(v.in_at), { visit: shape(v, { cost: false }), days_late: shape(v).days_late })),
      ...outs.filter((o) => !o.to_day && !openVisit(o.plate)).map((o) => row(o.plate, 'out_of_service', o.from_day, { out: { id: o.id, reason: o.reason, note: o.note, from_day: o.from_day, expected_back: o.expected_back ?? null }, days_late: o.expected_back && o.expected_back < today() ? daysFrom(o.expected_back, today()) : 0, ...(o.reason === 'for_sale' ? { tracker: 'none', last_seen_at: null } : {}) })),
    ];
    const count = (w) => rows.filter((r) => r.why === w).length;
    return { as_of: new Date().toISOString(), day: today(), totals: { cars: TOTAL, working: TOTAL - rows.length, off_road: rows.length, in_garage: count('garage'),
      late: rows.filter((r) => r.days_late > 0).length, out_of_service: count('out_of_service'), no_reason: count('no_reason'), dark: 2 }, rows, suggestions: suggestions() };
  };
  const repeats = (win = REPEAT_DAYS) => visits.filter((v) => !v.voided).map((v) => ({ v, r: repeatOf(v) })).filter((x) => x.r && x.r.days_ago <= win).map(({ v, r }) => {
    const p = visits.find((x) => x.id === r.visit_id); const end = (x) => ({ visit_id: x.id, at: x.in_at, garage: gname(x.garage_id), cost: costOf(x.id)?.total ?? null });
    return { ...carOf(v.plate), work_type: v.work_type, times: 2, first: end(p), again: end(v), days_between: r.days_ago, same_garage: p.garage_id === v.garage_id, under_warranty: r.under_warranty };
  });
  const sumCost = (list) => { const c = list.map((v) => costOf(v.id)).filter(Boolean); return c.length ? { net: r2(c.reduce((s, x) => s + x.net, 0)), vat: r2(c.reduce((s, x) => s + x.vat, 0)), total: r2(c.reduce((s, x) => s + x.total, 0)) } : null; };

  /* ── reading ──────────────────────────────────────────────────────────── */
  app.get('/api/garage/off-road', (_, r) => r.json(offRoad()));
  app.get('/api/export/off-road.xlsx', (_, r) => r.set({ 'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'Content-Disposition': 'attachment; filename="off-the-road.xlsx"' }).send(Buffer.from('mock')));
  app.get('/api/garage/visits', (req, r) => {
    const { state = 'all', plate: p, from, to } = req.query;
    const rows = visits.filter((v) => (state === 'open' ? isOpen(v) : state === 'closed' ? !v.voided && !v.history && !isOpen(v) : state === 'history' ? !v.voided && v.history : true) /* a cancelled one is under all only */ && (!p || v.plate === p)
      && (!from || dubaiDay(v.in_at) >= from) && (!to || dubaiDay(v.in_at) <= to)).sort((a, b) => (a.in_at < b.in_at ? 1 : -1)).map((v) => shape(v));
    const live = rows.filter((v) => !v.voided);
    r.json({ rows, totals: { open: live.filter(isOpen).length, closed: live.filter((v) => !isOpen(v)).length, late: live.filter((v) => v.days_late > 0).length, cost: sumCost(live)?.total ?? null } });
  });
  app.get('/api/garage/visit', (req, r) => {
    const v = visits.find((x) => x.id === Number(req.query.id));
    if (!v) return r.status(404).json({ error: 'not_found', detail: 'There is no visit with this number.' });
    const inv = (l) => invoices.find((i) => i.id === l.invoice_id);
    return r.json({ visit: shape(v),
      lines: lines.filter((l) => l.visit_id === v.id).map(({ visit_id, second, ...l }) => ({ ...l, total: r2(l.parts + l.labour + l.vat), invoice_number: inv(l)?.number ?? null })),
      invoices: invoices.filter((i) => i.visit_id === v.id).map((i) => {
        const on = lines.filter((l) => l.invoice_id === i.id && !l.voided); const lt = on.length ? r2(on.reduce((s, l) => s + l.parts + l.labour + l.vat, 0)) : null;
        return { id: i.id, number: i.number, garage: gname(i.garage_id), invoice_date: i.invoice_date, total_incl: i.total_incl, lines_total: lt, difference: i.total_incl == null || lt == null ? null : r2(i.total_incl - lt), voided: i.voided };
      }),
      events: events.filter((e) => e.visit_id === v.id).map((e, i) => [e, i]).sort(([a, i], [b, j]) => (a.at === b.at ? i - j : a.at < b.at ? -1 : 1)).map(([{ visit_id, ...e }]) => ({ who_pays: null, driver: null, ...e, ...(['who_pays', 'driver_id'].includes(e.field) ? { was: null, now: null, [e.field === 'who_pays' ? 'who_pays' : 'driver']: { was: e.was, now: e.now } } : {}) })),
      attachments: attached.filter((a) => a.visit_id === v.id).map(({ visit_id, ...a }) => ({ ...a, gone: !files.has(a.sha256) })),
      earlier: visits.filter((x) => x.plate === v.plate && x.id !== v.id && !x.voided && x.in_at < v.in_at).sort((a, b) => (a.in_at < b.in_at ? 1 : -1)).map((x) => shape(x)),
      tesla: teslaOf(v.plate) });
  });
  app.get('/api/garage/attachment', (req, r) => {
    const a = attached.find((x) => x.visit_id === Number(req.query.visit) && x.sha256 === req.query.sha256); const f = a && files.get(a.sha256);
    if (!f) return r.status(404).json({ error: 'not_found', detail: 'This file is no longer kept.' });
    return r.type(f.type).send(f.bytes);
  });
  app.get('/api/garage/garages', (_, r) => r.json({ rows: garages.map((g) => {
    const mine = visits.filter((v) => v.garage_id === g.id && !v.voided); const done = mine.filter((v) => v.back_at).map((v) => shape(v).days).sort((a, b) => a - b);
    return { ...g, open_visits: mine.filter(isOpen).length, visits: mine.length, median_days: done.length ? done[Math.floor(done.length / 2)] : null, cost: sumCost(mine)?.total ?? null,
      came_back: mine.length ? repeats().filter((x) => x.first.garage === g.name).length : null };
  }) }));
  app.get('/api/garage/people', (_, r) => r.json({ rows: cars.map((c) => {
    const { year, ...rest } = c; const o = owners.filter((x) => x.plate === c.plate).at(-1);
    return { ...rest, person: o?.person ?? null, user_id: o?.user_id ?? null, from_day: o?.from_day ?? null, set_by: o?.set_by ?? null };
  }), people: [{ user_id: 901, name: 'Keeper A' }, { user_id: 902, name: 'Keeper B' }] }));
  app.get('/api/garage/repeats', (req, r) => { const days = Number(req.query.days) || REPEAT_DAYS; r.json({ days, rows: repeats(days) }); });
  app.get('/api/garage/costs', (req, r) => {
    const from = req.query.from || day(-90); const to = req.query.to || today();
    const list = visits.filter((v) => !v.voided && dubaiDay(v.in_at) >= from && dubaiDay(v.in_at) <= to);
    const group = (keyOf, rows = list) => [...rows.reduce((m, v) => m.set(keyOf(v), [...(m.get(keyOf(v)) || []), v]), new Map())];
    const ls = list.flatMap((v) => linesOf(v.id)); const all = sumCost(list); const amount = (l) => l.parts + l.labour + l.vat;
    r.json({ from, to, total: all?.total ?? null, vat: all?.vat ?? null, visits: list.length,
      by_car: group((v) => v.plate).map(([p, vs]) => ({ plate: p, visits: vs.length, days_off: vs.every((v) => shape(v).days == null) ? null : vs.reduce((s, v) => s + (shape(v).days || 0), 0), ...(sumCost(vs) || { net: null, vat: null, total: null }) })),
      by_type: group((l) => l.work_type, ls).map(([w, x]) => ({ work_type: w, lines: x.length, total: r2(x.reduce((s, l) => s + amount(l), 0)) })),
      by_garage: group((v) => v.garage_id).map(([g, vs]) => ({ garage_id: g, garage: gname(g), visits: vs.length, total: sumCost(vs)?.total ?? null })),
      by_payer: group((v) => v.who_pays).map(([w, vs]) => ({ who_pays: w, total: sumCost(vs)?.total ?? null })),
      by_month: group((v) => dubaiDay(v.in_at).slice(0, 7)).map(([m, vs]) => ({ month: m, total: sumCost(vs)?.total ?? null })).sort((a, b) => (a.month < b.month ? -1 : 1)),
      without_cost: list.filter((v) => !costOf(v.id) && waitsOf(v.id) == null).length, waits: ((w) => ({ visits: w.length, total: w.length ? r2(w.reduce((a, b) => a + b, 0)) : null }))(list.map((v) => waitsOf(v.id)).filter((x) => x != null)) });
  });
  app.get('/api/garage/car', (req, r) => {
    const p = String(req.query.plate || ''); const mine = visits.filter((v) => v.plate === p).sort((a, b) => (a.in_at < b.in_at ? 1 : -1)); const live = mine.filter((v) => !v.voided);
    const v = openVisit(p); const o = outOf(p); const state = v ? 'garage' : o ? 'out_of_service' : idle.includes(p) ? 'no_reason' : 'working';
    r.json({ plate: p, now: { state, since: v ? dubaiDay(v.in_at) : o ? o.from_day : state === 'no_reason' ? day(idle.indexOf(p) ? -2 : -3) : null, since_at_least: false, visit: v ? shape(v) : null, out: o ? { id: o.id, reason: o.reason, note: o.note, from_day: o.from_day, expected_back: o.expected_back ?? null } : null },
      responsible: responsible(p), visits: mine.map((x) => shape(x)), cost: sumCost(live), days_off_30: live.filter((x) => daysFrom(dubaiDay(x.in_at), today()) <= 30).reduce((s, x) => s + shape(x).days, 0),
      days_off_year: live.reduce((s, x) => s + shape(x).days, 0), days_off_why: null, repeats: repeats().filter((x) => x.plate === p) });
  });

  /* ── recording ────────────────────────────────────────────────────────── */
  const no = (r, detail, status = 400) => r.status(status).json({ error: status === 409 ? 'conflict' : 'invalid', detail });
  const json = express.json();
  const post = (path, fn) => app.post(path, json, (req, r) => {
    const b = req.body || {};
    if (!RECORDERS.includes(b.by) && !/@/.test(String(b.by || ''))) return no(r, 'Say who is recording this.');
    return fn(b, r);
  });
  const isDay = (d) => /^\d{4}-\d{2}-\d{2}$/.test(String(d || ''));
  const findVisit = (id, r) => { const v = visits.find((x) => x.id === Number(id)); if (!v) no(r, 'There is no visit with this number.', 404); else if (v.voided) no(r, 'This visit was cancelled and cannot be changed.', 409); return v && !v.voided ? v : null; };
  const voidRow = (row, b, r) => { if (!row) { no(r, 'There is nothing with this number.', 404); return false; } if (row.voided) { no(r, 'This was already cancelled.', 409); return false; }
    if (!String(b.reason || '').trim()) { no(r, 'Write why it is cancelled.'); return false; } row.voided = { at: new Date().toISOString(), by: b.by, reason: b.reason.trim() }; return true; };

  post('/api/garage/visit', (b, r) => {
    if (!b.plate) return no(r, 'Choose the car.');
    if (!['maintenance', 'accident'].includes(b.kind)) return no(r, 'Say whether it is maintenance or an accident.');
    if (!WORK_TYPE[b.work_type]) return no(r, 'Choose the main work.');
    if (b.kind === 'accident' && !b.fault) return no(r, 'An accident needs an answer about fault, even "not decided yet".');
    if (!b.in_at || Number.isNaN(Date.parse(b.in_at))) return no(r, 'Say when the car came in.');
    const open = openVisit(b.plate); if (open) return no(r, `${b.plate} already has an open visit.`, 409);
    const v = visit({ id: next(), plate: b.plate, kind: b.kind, work_type: b.work_type, reason: b.reason || null, garage_id: b.garage_id ? Number(b.garage_id) : null, state: b.back_at ? 'back' : b.kind === 'accident' ? 'waiting' : 'repair', in_at: new Date(b.in_at).toISOString(), back_at: b.back_at ? new Date(b.back_at).toISOString() : null,
      expected_back: b.expected_back || null, driver_id: b.driver_id || null, fault: b.kind === 'accident' ? b.fault : null, police_report: b.kind === 'accident' ? b.police_report || null : null, insurer: b.kind === 'accident' ? b.insurer || null : null,
      who_pays: b.who_pays || null, km_in: b.km_in ?? null, km_in_from: b.km_in != null ? 'typed' : null, tesla_visit_id: b.tesla_visit_id || null, opened_by: b.by, opened_at: new Date().toISOString() });
    visits.push(v); log(v.id, b.by, 'opened', { field: 'state', now: v.state });
    if (b.suggestion_key) answered.add(b.suggestion_key);
    return r.json({ ok: true, id: v.id });
  });
  const EDITABLE = ['garage_id', 'reason', 'work_type', 'driver_id', 'fault', 'police_report', 'insurer', 'surveyed_on', 'approved_on', 'who_pays', 'km_in', 'km_out'];
  post('/api/garage/visit/update', (b, r) => {
    const v = findVisit(b.id, r); if (!v) return undefined;
    if (b.state !== undefined && !VISIT_STATE[b.state]) return no(r, 'That is not a step a visit can be in.');
    if (b.expected_back && !isDay(b.expected_back)) return no(r, 'The day expected back is not a date.');
    if (b.back_at && Date.parse(b.back_at) < Date.parse(v.in_at)) return no(r, 'The car cannot be back before it came in.');
    const note = String(b.note || '').trim() || null;
    if (b.expected_back !== undefined && (b.expected_back || null) !== v.expected_back) { log(v.id, b.by, 'expected_back', { field: 'expected_back', was: v.expected_back, now: b.expected_back || null }); v.expected_back = b.expected_back || null; }
    for (const f of EDITABLE) if (b[f] !== undefined && (b[f] === '' ? null : b[f]) !== v[f]) {
      const say = (x) => (x == null || x === '' ? null : f === 'garage_id' ? gname(x) : String(x));
      const val = b[f] === '' ? null : f === 'garage_id' && b[f] != null ? Number(b[f]) : b[f];
      log(v.id, b.by, 'edited', { field: f, was: say(v[f]), now: say(val) }); v[f] = val; if (f === 'km_in' || f === 'km_out') v[`${f}_from`] = val == null ? null : 'typed';
    }
    if (b.state !== undefined && b.state !== v.state) {
      log(v.id, b.by, 'state', { field: 'state', was: v.state, now: b.state }); v.state = b.state;
      v.back_at = b.state === 'back' ? new Date(b.back_at || Date.now()).toISOString() : null;
    }
    else if (v.state === 'back' && b.back_at && Date.parse(b.back_at) !== Date.parse(v.back_at)) { log(v.id, b.by, 'edited', { field: 'back_at', was: v.back_at, now: new Date(b.back_at).toISOString() }); v.back_at = new Date(b.back_at).toISOString(); }
    if (note) log(v.id, b.by, 'note', { note });
    return r.json({ ok: true, visit: shape(v) });
  });
  post('/api/garage/visit/void', (b, r) => { const v = visits.find((x) => x.id === Number(b.id)); if (!voidRow(v, b, r)) return undefined; log(v.id, b.by, 'voided', { note: v.voided.reason }); return r.json({ ok: true }); });
  post('/api/garage/line', (b, r) => {
    const v = findVisit(b.visit_id, r); if (!v) return undefined;
    if (!WORK_TYPE[b.work_type]) return no(r, 'Choose the work.');
    const nums = ['parts', 'labour', 'vat'].map((k) => Number(b[k] || 0));
    if (b.parts == null && b.labour == null) return no(r, 'Type the parts or the labour. Type 0 if it was free.');
    if (nums.some((n) => !(n >= 0)) || !(Number(b.quantity || 1) > 0)) return no(r, 'Amounts are digits, never below zero.');
    const l = line(next(), v.id, b.work_type, b.description || null, Number(b.quantity || 1), nums[0], nums[1], { vat: nums[2], warranty_months: b.warranty_months ?? null, warranty_km: b.warranty_km ?? null, invoice_id: b.invoice_id ? Number(b.invoice_id) : null, added_by: b.by, added_at: new Date().toISOString() });
    lines.push(l); fresh.add(l.id); log(v.id, b.by, 'line', { now: WORK_TYPE[l.work_type].label }); return r.json({ ok: true, id: l.id, waits: settle(v.id, b.by) });
  });
  post('/api/garage/line/void', (b, r) => { const l = lines.find((x) => x.id === Number(b.id)); if (!voidRow(l, b, r)) return undefined; log(l.visit_id, b.by, 'voided', { field: 'line', was: WORK_TYPE[l.work_type].label, note: l.voided.reason }); settle(l.visit_id, b.by); return r.json({ ok: true }); });
  post('/api/garage/invoice', (b, r) => {
    const v = findVisit(b.visit_id, r); if (!v) return undefined;
    if (!v.garage_id) return no(r, 'Name the garage first: an invoice belongs to a garage.');
    const number = String(b.number || '').trim(); if (!number) return no(r, 'Give the invoice number.');
    if (invoices.some((i) => !i.voided && i.garage_id === v.garage_id && i.number.toLowerCase() === number.toLowerCase())) return no(r, `${gname(v.garage_id)} already has an invoice ${number}.`, 409);
    const i = { id: next(), visit_id: v.id, garage_id: v.garage_id, number, invoice_date: b.invoice_date || null, total_incl: b.total_incl ?? null, voided: null };
    invoices.push(i); log(v.id, b.by, 'invoice'); return r.json({ ok: true, id: i.id });
  });
  post('/api/garage/invoice/void', (b, r) => { const i = invoices.find((x) => x.id === Number(b.id)); if (!voidRow(i, b, r)) return undefined; for (const l of lines) if (l.invoice_id === i.id) l.invoice_id = null; log(i.visit_id, b.by, 'voided', { field: 'invoice', note: i.voided.reason }); settle(i.visit_id, b.by); return r.json({ ok: true }); });
  app.post('/api/garage/attachment', express.raw({ type: ['image/*', 'application/pdf'], limit: '5mb' }), (req, r) => {
    const { visit: id, kind, name, by } = req.query; const type = String(req.headers['content-type'] || '').split(';')[0];
    if (!RECORDERS.includes(by) && !/@/.test(String(by || ''))) return no(r, 'Say who is recording this.');
    const v = findVisit(id, r); if (!v) return undefined;
    if (!['image/jpeg', 'image/webp', 'image/png', 'application/pdf'].includes(type) || !Buffer.isBuffer(req.body) || !req.body.length) return no(r, 'Send a photo or a PDF.');
    if (!ATTACHMENT_KINDS.some((k) => k.code === kind)) return no(r, 'Say what the file is.');
    const h = sha(req.body); files.set(h, { bytes: req.body, type });
    if (!attached.some((a) => a.visit_id === v.id && a.sha256 === h)) attached.push({ visit_id: v.id, sha256: h, kind, name: name || null, content_type: type, byte_len: req.body.length, added_by: by, added_at: new Date().toISOString(), expires_on: day(1826) });
    log(v.id, by, 'attachment', { now: name || kind }); return r.json({ ok: true, sha256: h });
  });
  post('/api/garage/garage', (b, r) => {
    const g = b.id ? garages.find((x) => x.id === Number(b.id)) : null; if (b.id && !g) return no(r, 'There is no garage with this number.', 404);
    if (b.retire) { if (!g) return no(r, 'Choose the garage.'); const there = visits.filter((v) => isOpen(v) && v.garage_id === g.id).length;
      if (there) return no(r, `${there} ${there === 1 ? 'car is' : 'cars are'} still there. Close or move ${there === 1 ? 'that visit' : 'those visits'} first.`, 409);
      g.retired_at = new Date().toISOString(); return r.json({ ok: true, id: g.id }); }
    const name = String(b.name || g?.name || '').trim(); if (!name) return no(r, 'Give the garage a name.');
    if (!GARAGE_KINDS.some((k) => k.code === (b.kind || g?.kind))) return no(r, 'Say what kind of garage it is.');
    if (garages.some((x) => x !== g && !x.retired_at && x.name.toLowerCase() === name.toLowerCase())) return no(r, `${name} is already on the list.`, 409);
    const row = g || { id: next(), retired_at: null, places: [] };
    Object.assign(row, { name, kind: b.kind || row.kind, ...Object.fromEntries(['contact_name', 'contact_phone', 'notes'].map((k) => [k, (k in b ? b[k] : row[k]) ?? null])) });
    if (b.retire === false) row.retired_at = null;
    if (Array.isArray(b.places)) row.places = b.places.map((p) => ({ id: p.id || next(), label: p.label || null, lat: Number(p.lat), lng: Number(p.lng), radius_m: Number(p.radius_m) || 150 }));
    if (!g) garages.push(row); return r.json({ ok: true, id: row.id });
  });
  post('/api/garage/person', (b, r) => { const list = b.plates?.length ? b.plates : [b.plate].filter(Boolean); if (!list.length) return no(r, 'Choose the car.');
    for (const p of list) owners.push({ plate: p, person: b.person || null, user_id: b.user_id ?? null, from_day: b.from_day || today(), set_by: b.by }); return r.json({ ok: true, written: list.length }); });
  const putOut = (p, b) => {
    if (!OUT_REASONS.some((o) => o.code === b.reason)) return [400, 'Choose why the car is not working.'];
    if (b.reason === 'other' && !String(b.note || '').trim()) return [400, 'Say what the reason is in the note.'];
    if (b.expected_back && b.expected_back < today()) return [400, 'The day it is expected back is over. Choose today or a later day.'];
    const o = outOf(p); if (o && o.reason === b.reason && b.expected_back) { o.expected_back = b.expected_back; return [200, 'day']; }
    if (o && b.instead === true) { o.reason = b.reason; o.note = b.note || null; o.set_by = b.by; return [200, 'changed']; }
    if (o) return [409, `${p} is already out of service since ${o.from_day}.`];
    outs.push({ id: next(), plate: p, from_day: b.from_day || today(), to_day: null, reason: b.reason, note: b.note || null, set_by: b.by, expected_back: b.expected_back || null }); return [200, 'out'];
  };
  post('/api/garage/out', (b, r) => {
    if (!Array.isArray(b.plates)) { if (!b.plate) return no(r, 'Choose the car.'); const [st, say] = putOut(b.plate, b); return st === 200 ? r.json({ ok: true }) : no(r, say, st); }
    if (!b.plates.length) return no(r, 'Tick the cars first.'); const done = []; const left = []; let dated = 0;
    for (const p of [...new Set(b.plates)].sort()) { const [st, say] = putOut(p, b); if (st === 400) return no(r, say); if (st === 200) { done.push(p); if (say === 'day') dated += 1; } else left.push({ plate: p, why: say }); }
    if (!done.length) return r.status(409).json({ error: 'conflict', detail: `Nothing was changed. ${left[0].why}`, left }); const cars1 = (n) => `${n} car${n === 1 ? '' : 's'}`; const out = done.length - dated;
    return r.json({ ok: true, done, left, sentence: `${[out ? `${cars1(out)} out of service: ${OUT_REASONS.find((o) => o.code === b.reason).label}` : null, dated ? `${cars1(dated)} already out for that reason, with the new day` : null].filter(Boolean).join('. ')}.${left.length ? ` ${cars1(left.length)} left as ${left.length === 1 ? 'it was' : 'they were'}.` : ''}` });
  });
  post('/api/garage/out/end', (b, r) => { const o = outOf(b.plate); if (!o) return no(r, `${b.plate} is not marked out of service.`, 404); const to = b.to_day || day(-1);
    if (to < o.from_day) return no(r, 'The last day cannot be before the first.'); o.to_day = to; return r.json({ ok: true }); });
  post('/api/garage/suggestion', (b, r) => { if (!b.key) return no(r, 'Which question is this an answer to?'); if (!['done', 'dismissed'].includes(b.answer)) return no(r, 'An answer is done or dismissed.'); [b.key, ...(b.also || [])].forEach((k) => answered.add(k)); return r.json({ ok: true }); });
  /* For the accidents (mock_accidents.mjs): one set of visits and costs. */
  return { visits, costOf, gname, carOf, drivers, garages, invoices, lines, events, base: visit, next, waitsOf, garageWaiting, answerGarage, settle, fresh, line };
}
