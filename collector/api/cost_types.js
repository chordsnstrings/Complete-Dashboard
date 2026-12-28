/* THE KINDS OF COST THE BOOKS KNOW, AND WHAT THE CARS COST.
   ─────────────────────────────────────────────────────────────────────────
   docs/MASTER-PLAN.md section 4: Records and set-up, Cost types; Finance,
   Vehicle costs. Both were in the approved menu and in no stage's list, and were
   found missing when stages 5 to 9 were joined (2026-12-25).

   A TYPE SAYS WHERE A COST GOES. Its line on the Income Statement is chosen once,
   when it is added, and never after: moving a type would move every month it was
   ever used in, the closed ones too. What can change is what a form asks and who
   is asked: the name, the note, who looks after it, the day it is due, a picture,
   VAT, the second person, and whether it is still offered.

   A TYPE THE APP FILLS ITSELF (charging, card fees, the garage's invoices, the
   monthly totals, and the kinds the car file and the fines page write) keeps its
   name and its rules, because a page is built on each. Who looks after it and
   when it is due are still a person's to say.

   VEHICLE COSTS is one line of the Income Statement taken apart: by type, by
   month and by car. It is the statement's own answer (operatingLines) and the
   same rows Profit per car places on the cars, so the three always agree. */
import { bookByPlateSql, garageByPlateSql, operatingLine, WAITING } from './cost_statement.js';
import { carOwnCosts } from './car_cost.js';
import { readCars } from '../src/car_file.js';
import { monthEnd, monthName } from './period_lock.js';
import { partsLost, LOST } from './upkeep_parts.js';
import { T } from './public/terms.js';

export const TYPE_LINES = Object.freeze({ charging: T.CHARGING_COST, driver_pay: T.DRIVER_PAY, salik_paid: T.SALIK_PAID, vehicle: T.CAR_COSTS, employment: T.EMPLOYMENT_COSTS, fees: T.FEE_COSTS, office: T.OFFICE_COSTS, car_sales: T.CAR_SALES,
  /* On no line: a part is a cost when it is used (sql/schema_v188.sql). */ stock: 'On no line until used' });
/* What each line's costs can belong to; the first is the usual one. */
export const BELONGS = Object.freeze({ vehicle: '{car,fleet}', employment: '{person,fleet}', fees: '{fleet,office}', office: '{office}' });
export const COMES = Object.freeze({ as_it_happens: 'as it happens', monthly: 'every month', cover: 'for a period, like a policy' });
/* Kinds another page writes by name (car file, fines, accidents, Suppliers). */
const BUILT_ON = Object.freeze(['car_lease', 'car_insurance', 'car_registration', 'traffic_fine', 'car_other', 'office_staff', 'car_sale_cost']);
export const isFixed = (t) => t.source !== 'manual' || BUILT_ON.includes(t.code);
const yes = (v) => v === true || v === 'true' || v === 1;
const fils = (v) => Math.round((Number(v) || 0) * 100);

export function costTypes(app, kit) {
  const { q, read, write, no, missing, clash, text, reason, blank, oneAtATime, today, costSetting } = kit;

  app.get('/api/costs/types', read(async () => {
    const [types, used, changes, limit] = await Promise.all([
      q(`SELECT code, label, coalesce(line, 'stock') AS line, source, source_note, belongs_to, cadence, expected_for, driver_share, second_person, needs_proof, has_vat, owner, due_day, active, note, added_by,
             to_char(added_at AT TIME ZONE 'Asia/Dubai', 'YYYY-MM-DD') AS added_on FROM cost_category ORDER BY sort, code`),
      q(`SELECT category, count(*) FILTER (WHERE reverses_id IS NULL)::int AS entries, to_char(max(bill_date), 'YYYY-MM-DD') AS last_on FROM cost_entry GROUP BY 1`),
      q(`SELECT id, category, what, was, now_is, why, by_whom, to_char(at AT TIME ZONE 'Asia/Dubai', 'YYYY-MM-DD') AS on_day FROM cost_type_change ORDER BY id DESC LIMIT 200`),
      costSetting(q, 'second_person_above', today()),
    ]);
    const of = new Map(used.map((u) => [u.category, u]));
    return { types: types.map((t) => ({ ...t, line_label: TYPE_LINES[t.line], comes: COMES[t.cadence] || (t.cadence === 'daily' ? 'every day' : t.cadence), fixed: isFixed(t), entries: of.get(t.code)?.entries || 0, last_on: of.get(t.code)?.last_on || null })),
      lines: Object.keys(BELONGS).map((code) => ({ code, label: TYPE_LINES[code] })), comes: Object.entries(COMES).map(([code, label]) => ({ code, label })),
      owners: [...new Set(types.map((t) => t.owner))].filter((o) => !/^Collected/.test(o)).sort(), second_person_above: limit?.value ?? null,
      changes: changes.map((c) => ({ ...c, id: Number(c.id), label: types.find((t) => t.code === c.category)?.label || c.category })) };
  }));

  app.post('/api/costs/type', write(async (tq, b, by, { fleet }) => {
    if (fleet) no('The cost types are one list for the whole company. Your access covers one fleet.');
    await oneAtATime(tq);
    const why = reason(b.why);
    const note = (id, what, was, now) => tq(`INSERT INTO cost_type_change (category, what, was, now_is, why, by_whom) VALUES ($1, $2, $3, $4, $5, $6)`, [id, what, was, now, why, by]);
    const label = text(b.label, 'The name', 80);
    const due = blank(b.due_day) ? null : String(b.due_day).trim();
    if (due != null && !(/^\d{1,2}$/.test(due) && Number(due) >= 1 && Number(due) <= 28)) no('Type the day of the next month it is due, from 1 to 28.');
    if (!blank(b.second_person) && !['above_limit', 'always'].includes(b.second_person)) no('Say when a second person is needed.');
    if (!blank(b.cadence) && !COMES[b.cadence]) no('Say how often it comes.');
    if (label) {
      const [same] = await tq(`SELECT code, label, active FROM cost_category WHERE lower(label) = lower($1) AND code <> $2`, [label, String(b.code || '')]);
      if (same) clash(`"${same.label}" is already a cost type${same.active ? '' : ', out of use. Put it back in use instead'}.`);
    }

    if (blank(b.code)) {
      if (!label || label.length < 3) no('Give it a name.');
      if (!BELONGS[b.line]) no('Choose its line on the Income Statement.');
      const slug = `${b.line}_${label.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 40) || 'type'}`;
      const [n] = await tq(`SELECT count(*)::int AS n FROM cost_category WHERE code = $1 OR code LIKE $2`, [slug, `${slug.replace(/_/g, '\\_')}\\_%`]);
      const code = n.n ? `${slug}_${n.n + 1}` : slug;
      await tq(`INSERT INTO cost_category (code, label, line, source, belongs_to, cadence, expected_for, driver_share, second_person, needs_proof, has_vat, owner, due_day, active, sort, note, added_by, added_at)
          SELECT $1, $2, $3, 'manual', $4::text[], $5, 'none', 'never', $6, $7, $8, $9, $10, true, 1 + max(sort) FILTER (WHERE line = $3), $11, $12, now() FROM cost_category`,
      [code, label, b.line, BELONGS[b.line], b.cadence || 'as_it_happens', b.second_person || 'above_limit', b.needs_proof == null || yes(b.needs_proof), b.has_vat == null || yes(b.has_vat),
        text(b.owner, 'Who looks after it', 60) || 'Finance', due || 5, text(b.note, 'The note', 200), by]);
      await note(code, 'added', null, label);
      return { code, sentence: `${label} is a cost type now, on the ${TYPE_LINES[b.line]} line. It is offered on Cost or supplier bill.` };
    }

    const [t] = await tq(`SELECT *, coalesce(line, 'stock') AS line FROM cost_category WHERE code = $1 FOR UPDATE`, [String(b.code)]);
    if (!t) missing('There is no such cost type.');
    if (!blank(b.line) && b.line !== t.line) no(`${t.label} stays on the ${TYPE_LINES[t.line]} line. Moving it would change every month it was ever used in, the closed ones too. Add a new type on the other line instead.`);
    const want = { ...(label ? { label } : {}), ...(b.note === undefined ? {} : { note: text(b.note, 'The note', 200) }), ...(blank(b.owner) ? {} : { owner: text(b.owner, 'Who looks after it', 60) }), ...(due == null ? {} : { due_day: Number(due) }),
      ...(b.needs_proof == null ? {} : { needs_proof: yes(b.needs_proof) }), ...(b.has_vat == null ? {} : { has_vat: yes(b.has_vat) }), ...(blank(b.second_person) ? {} : { second_person: b.second_person }), ...(blank(b.cadence) ? {} : { cadence: b.cadence }),
      ...(b.active == null ? {} : { active: yes(b.active) }) };
    const moved = Object.entries(want).filter(([k, v]) => v !== t[k]);
    if (!moved.length) no('Nothing is different from what it says now.');
    const held = isFixed(t) ? moved.filter(([k]) => !['note', 'owner', 'due_day'].includes(k)) : [];
    if (held.length) no(`${t.label} is filled by another page of this app, so its name and rules stay as they are. You can change who looks after it, the day it is due and the note.`);
    if (want.active === false) {
      const [open] = await tq(`SELECT count(*)::int AS n FROM cost_entry e WHERE e.category = $1 AND ${WAITING('e')}`, [t.code]);
      if (open.n) clash(`${open.n === 1 ? 'One cost' : `${open.n} costs`} of this type ${open.n === 1 ? 'waits' : 'wait'} for a second person. Answer ${open.n === 1 ? 'it' : 'them'} first.`);
      const [run] = await tq(`SELECT label FROM overhead WHERE category = $1 AND (ends_on IS NULL OR ends_on >= date_trunc('month', $2::date)) ORDER BY id LIMIT 1`, [t.code, today()]);
      if (run) clash(`"${run.label}" is still expected every month under this type. End that line on Suppliers first.`);
    }
    for (const [k, v] of moved) {
      await tq(`UPDATE cost_category SET ${k} = $2 WHERE code = $1`, [t.code, v]);
      await note(t.code, k, t[k] == null ? null : String(t[k]), v == null ? null : String(v));
    }
    const name = want.label || t.label;
    return { code: t.code, sentence: want.active === false ? `${name} is out of use. It is no longer offered, and every cost already recorded under it still counts.` : want.active === true ? `${name} is in use again.` : `${name} is changed. Costs already recorded stay as they are.` };
  }));

  /* GET /api/costs/vehicle?from=&to=&fleet= */
  app.get('/api/costs/vehicle', read(async (req) => {
    const now = today(); const isDay = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ''));
    const from = isDay(req.query.from) ? req.query.from : `${now.slice(0, 7)}-01`; const to = isDay(req.query.to) ? req.query.to : now;
    const fleet = kit.fleetOf(req);
    const { line, from: a, to: z, slices, closed } = await operatingLine(q, 'vehicle', { from, to, fleet, today: now });
    const [book, garage, own, { cars, carOn }, labels] = await Promise.all([
      q(bookByPlateSql, [a, z, fleet]), q(garageByPlateSql, [a, z, fleet]), carOwnCosts(q, { from: a, to: z, slices, fleet, today: now }), readCars(q),
      q(`SELECT code, label, sort FROM cost_category WHERE line = 'vehicle' ORDER BY sort`),
    ]);
    const kinds = new Map(labels.map((l) => [l.code, l])); const rows = new Map();
    const put = (key, about, code, f, n) => {
      if (!f && !n) return;
      const r = rows.get(key) || { ...about, fils: 0, entries: 0, kinds: new Map() }; r.fils += f; r.entries += n; r.kinds.set(code, (r.kinds.get(code) || 0) + f); rows.set(key, r);
    };
    const place = (plate, day, code, f, n) => {
      if (!plate) { put('none', { plate: null, ours: false }, code, f, n); return; }
      const c = carOn(plate, day); if (c) put(c.id != null ? `c${c.id}` : `v${c.vin}`, { plate: c.plate, ours: true, name: c.name || null }, code, f, n); else put(`x${plate}`, { plate, ours: false }, code, f, n);
    };
    for (const b of book) if (kinds.has(b.category)) place(b.plate, b.day, b.category, fils(b.value), b.entries);
    for (const g of garage) place(g.plate, g.day, g.category, fils(g.value), g.entries);
    const shelf = await partsLost(q, { from: a, to: z, fleet }); if (shelf.entries) put('none', { plate: null, ours: false }, LOST, fils(shelf.value), shelf.entries);
    for (const [id, v] of own.byCar) { const c = cars.find((x) => x.id === id); if (c && v) put(`c${id}`, { plate: c.plate, ours: true, name: c.name || null }, 'car_depreciation', v, 1); }
    const list = [...rows.values()].map(({ fils: f, kinds: k, ...r }) => ({ ...r, value: f / 100, parts: [...k].map(([code, x]) => ({ code, label: kinds.get(code)?.label || code, value: x / 100 })).sort((x, y) => y.value - x.value) })).sort((x, y) => y.value - x.value);
    const months = [];
    if (slices.length > 1) for (const s of slices) { const m = await operatingLine(q, 'vehicle', { from: s.from, to: s.to, fleet, today: now }); months.push({ month: s.month, name: monthName(s.month), whole: s.from === s.month && s.to === monthEnd(s.month), closed: closed.has(s.month), value: m.line.value == null ? null : -m.line.value, state: m.line.state, absent_reason: m.line.absent_reason ?? null, parts: (m.line.parts || []).map((p) => ({ code: p.category, label: p.label, value: -p.value })) }); }
    return { from: a, to: z, fleet, months: slices.map((s) => ({ month: s.month, closed: closed.has(s.month) })), value: line.value == null ? null : -line.value, state: line.state, state_text: line.state_text ?? null, absent_reason: line.absent_reason ?? null,
      missing: line.missing || [], others: line.others || 0, undecided: line.undecided || 0, types: (line.parts || []).map((p) => ({ code: p.category, label: p.label, value: -p.value, entries: p.entries, source: p.source })).sort((x, y) => y.value - x.value),
      by_month: months, cars: list.filter((r) => r.plate), no_car: list.find((r) => !r.plate) || null, fleet_cars: cars.filter((c) => !fleet || c.fleet_id === fleet).length };
  }));
}
