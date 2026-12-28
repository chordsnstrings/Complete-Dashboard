/* SPARE PARTS: what lies on the shelf, what came in, what went into a car.
   ─────────────────────────────────────────────────────────────────────────
   docs/RUN-PLAN.md, cars and upkeep; sql/schema_v188.sql part, part_move; the
   page is api/public/parts.js. A box of brake pads could be recorded only as
   the cost of one car, and nobody knew what was left of it.

   WHEN A PART IS A COST. Read before this was built: a supplier's bill is a
   cost of the days it is for the moment it is in the cost book
   (api/cost_statement.js bookSql), and a work line on a garage visit is a cost
   of its car the moment it is written (garageSql). Both would count the same
   brake pads twice. So:

     A PART COSTS ON THE DAY IT IS USED, NOT WHEN IT IS BOUGHT.

   The bill is in the cost book as "Spare parts for the shelf": it is owed to
   its supplier, waits for a second person above the limit and carries its VAT,
   and it is on no line of the Income Statement. Using a part writes a work line
   on the garage visit, and that line is the car's cost, on the car's own
   statement, Vehicle costs and the Income Statement, as any garage line is.

   THE PRICE of a part used is the average of what is on the shelf at that
   moment, net and VAT apart, and the last piece takes what is left of the sum,
   so no fils is lost or made. A count that finds fewer writes the difference
   off as "Spare parts missing or broken", a vehicle cost of no one car. Parts
   that lay there before this list began are counted in and carry no price: they
   were paid for before.

   A PART WHOSE BILL STILL WAITS for a second person lies on the shelf and cannot
   be used: the car would carry the price of a bill nobody approved, and still
   carry it once the bill was turned down (review of 2026-12-28). So what waits
   is counted apart (`waits`), the average is of the rest, and a bill turned down
   takes its parts off the shelf (dropWithIt in api/cost_routes.js).

   Nothing is edited. A thing taken back leaves its row with the reason; what was
   bought cannot be taken back once some of it was used or counted. A work line
   crossed out on the visit puts its part back by itself (putBack). */
import { no, missing, clash, text, reason, isDay, day, id, blank, aed, r2, costTools } from './cost_routes.js';
import { COUNTED, WAITING, UNDONE, sayWho } from './cost_statement.js';
import { closedMonthRefusal, holdOpen } from './period_lock.js';
import { carListSql } from '../src/car_file.js';
import { DUE_WORK } from './upkeep_service.js';
import { WORK_TYPE } from './public/garage_model.js';
import { dubaiIso } from '../src/util.js';

export const STOCK = 'parts_stock'; export const LOST = 'parts_lost';
const ymd = (c) => `to_char(${c}, 'YYYY-MM-DD')`; const LOOK_BACK = 45;
const many = (n) => (Math.round(Number(n) * 100) / 100).toLocaleString('en-US'); const some = (n, one, more = `${one}s`) => `${many(n)} ${Number(n) === 1 ? one : more}`;

/* a function: cost_statement.js imports this file, so WAITING is not there yet as it loads */
const partsSql = () => `SELECT p.id::int AS id, p.name, p.number, p.fits, p.place, p.keep_at_least::float AS keep_at_least, p.work_type, p.retired_by, ${ymd(`(p.retired_at AT TIME ZONE 'Asia/Dubai')`)} AS retired_on,
      coalesce(m.qty, 0)::float AS on_shelf, coalesce(m.net, 0)::float AS net, coalesce(m.vat, 0)::float AS vat, m.moves::int AS moves, ${ymd('m.counted_on')} AS counted_on, ${ymd('m.bought_on')} AS bought_on, m.used_90::float AS used_90, coalesce(m.waits, 0)::float AS waits, coalesce(m.waits_net, 0)::float AS waits_net, coalesce(m.waits_vat, 0)::float AS waits_vat
    FROM part p LEFT JOIN LATERAL (SELECT sum(x.qty) AS qty, sum(x.net) AS net, sum(x.vat) AS vat, count(*) AS moves, max(x.on_day) FILTER (WHERE x.kind = 'counted') AS counted_on, max(x.on_day) FILTER (WHERE x.kind = 'bought') AS bought_on,
        -sum(x.qty) FILTER (WHERE x.kind = 'used' AND x.on_day > (now() AT TIME ZONE 'Asia/Dubai')::date - 90) AS used_90,
        sum(x.qty) FILTER (WHERE w.id IS NOT NULL) AS waits, sum(x.net) FILTER (WHERE w.id IS NOT NULL) AS waits_net, sum(x.vat) FILTER (WHERE w.id IS NOT NULL) AS waits_vat
      FROM part_move x LEFT JOIN cost_entry w ON w.id = x.cost_entry_id AND ${WAITING('w')} WHERE x.part_id = p.id AND x.undone_at IS NULL) m ON true`;
const partShape = ({ net, vat, moves, used_90, waits_net: _n, waits_vat: _v, ...p }) => ({ ...p, work: WORK_TYPE[p.work_type]?.label || p.work_type, moves: moves || 0, used_90: used_90 || 0, worth: r2(net + vat), each: p.on_shelf > 0 ? r2((net + vat) / p.on_shelf) : null, low: !p.retired_by && p.on_shelf < p.keep_at_least, buy: !p.retired_by && p.on_shelf < p.keep_at_least ? r2(p.keep_at_least - p.on_shelf) : 0 });

/** What may be used or counted off now, and what it cost: all but the pieces whose bill waits. */
const freeOf = (p) => ({ qty: r2(p.on_shelf - p.waits), net: r2(p.net - p.waits_net), vat: r2(p.vat - p.waits_vat) });
const billWaits = (p, then) => `${some(p.waits, 'piece')} of ${p.name} came with a bill that still waits for a second person. Management or the Owner answers it first, on Cost or supplier bill, ${then}.`;

/** What a count wrote off, less what one found, between two days: a vehicle
    cost of no one car (api/cost_statement.js). */
export async function partsLost(q, { from, to, fleet = null }) {
  if (fleet) return { value: 0, vat: 0, entries: 0 }; // the shelf is the whole company's
  const [r] = await q(`SELECT coalesce(-sum(net + vat), 0)::float AS value, coalesce(-sum(vat), 0)::float AS vat, count(*) FILTER (WHERE net + vat <> 0)::int AS entries FROM part_move WHERE kind = 'counted' AND undone_at IS NULL AND on_day BETWEEN $1::date AND $2::date`, [from, to]); return r;
}
/** Parts of these work lines go back on the shelf, at what they left it for. */
export async function putBack(tq, lines, by, why) {
  if (!lines.length) return [];
  return tq(`UPDATE part_move m SET undone_by = $2, undone_at = clock_timestamp(), undone_why = $3 FROM part p WHERE p.id = m.part_id AND m.line_id = ANY($1::bigint[]) AND m.undone_at IS NULL RETURNING p.name, m.qty::float AS qty`, [lines, by, why]);
}

export function partRoutes(app, { q, read, write, oneAtATime, fleetOf }) {
  const lockPart = async (tq, v, { retiredOk = false } = {}) => {
    const n = id(v, 'That part'); await tq(`SELECT id FROM part WHERE id = $1::bigint FOR UPDATE`, [n]); const [p] = await tq(`${partsSql()} WHERE p.id = $1::bigint`, [n]);
    if (!p) missing('That part is not on the list.'); if (p.retired_by && !retiredOk) clash(`${p.name} was taken off the list.`); return p;
  };
  const howMany = (v, what, zero = false) => { const s = String(v ?? '').trim().replace(/,/g, ''); if (!/^\d{1,6}(\.\d{1,2})?$/.test(s) || (!zero && !(Number(s) > 0))) no(`${what} is a number${zero ? '' : ' above 0'}, for example 4.`); return Number(s); };
  const cash = (v, what) => { const s = String(v ?? '').trim().replace(/,/g, ''); if (!/^\d{1,8}(\.\d{1,2})?$/.test(s)) no(`${what} is digits, with at most two decimals.`); return Number(s); };
  const openDay = async (tq, d) => { await holdOpen(tq); const shut = await closedMonthRefusal(tq, [d]); if (shut) clash(shut); };
  const rowsOf = (b, what) => { const all = (Array.isArray(b.rows) ? b.rows : []).filter((r) => r && typeof r === 'object'); if (all.some((r) => blank(r.part_id) && ['qty', 'net', 'vat', 'counted'].some((k) => !blank(r[k])))) no('Choose the part on every line you filled in.'); const l = all.filter((r) => !blank(r.part_id)); if (!l.length) no(what); if (l.length > 60) no('That is more than 60 lines. Save it in two steps.'); if (new Set(l.map((r) => String(r.part_id))).size < l.length) no('One part is on it twice. Put both amounts on one line.'); return l; };
  const label = (p) => [p.name, p.number ? `(${p.number})` : null].filter(Boolean).join(' ');

  app.get('/api/upkeep/parts', read(async (req) => {
    const fleet = fleetOf(req); const today = dubaiIso();
    const [parts, moves, visits, bills, suppliers] = await Promise.all([q(`${partsSql()} ORDER BY p.retired_at NULLS FIRST, lower(p.name), p.id`),
      q(`SELECT m.id::int AS id, m.part_id::int AS part_id, p.name, p.number, m.kind, ${ymd('m.on_day')} AS on_day, m.qty::float AS qty, (m.net + m.vat)::float AS worth, m.counted::float AS counted, m.cost_entry_id::int AS cost_entry_id, m.visit_id::int AS visit_id, v.plate, m.why, m.entered_by, ${ymd(`(m.entered_at AT TIME ZONE 'Asia/Dubai')`)} AS entered_on, m.undone_by, m.undone_why,
            (m.undone_at IS NULL AND (m.kind = 'used' OR NOT EXISTS (SELECT 1 FROM part_move y WHERE y.part_id = m.part_id AND y.undone_at IS NULL AND y.id > m.id AND y.kind <> 'bought'))) AS may_undo
           FROM part_move m JOIN part p ON p.id = m.part_id LEFT JOIN garage_visit v ON v.id = m.visit_id LEFT JOIN (${carListSql}) c ON c.plate = v.plate WHERE $1::text IS NULL OR m.visit_id IS NULL OR c.fleet_id = $1 ORDER BY m.id DESC LIMIT 201`, [fleet]),
      q(`SELECT v.id::int AS id, v.plate, g.name AS garage, v.work_type, v.state, ${ymd(`(v.in_at AT TIME ZONE 'Asia/Dubai')`)} AS in_day, (v.back_at IS NULL AND v.state <> 'written_off') AS open FROM garage_visit v LEFT JOIN garage g ON g.id = v.garage_id JOIN (${carListSql}) c ON c.plate = v.plate
          WHERE v.voided_at IS NULL AND v.import_id IS NULL AND ($1::text IS NULL OR c.fleet_id = $1) AND (v.back_at IS NULL OR v.back_at > now() - interval '${LOOK_BACK} days') ORDER BY (v.back_at IS NULL) DESC, v.in_at DESC LIMIT 200`, [fleet]),
      q(`SELECT e.id::int AS id, s.name AS supplier, e.invoice_number, ${ymd('e.bill_date')} AS bill_date, e.net::float AS net, e.vat::float AS vat, e.gross::float AS gross, e.description, e.entered_by, ${ymd(`(e.entered_at AT TIME ZONE 'Asia/Dubai')`)} AS entered_on,
            CASE WHEN e.refused_by IS NOT NULL THEN 'turned down' WHEN ${UNDONE('e')} THEN 'undone' WHEN ${WAITING('e')} THEN 'waiting' WHEN ${COUNTED('e')} THEN 'counts' END AS state, coalesce(m.net, 0)::float AS on_net, coalesce(m.lines, 0)::int AS lines
           FROM cost_entry e LEFT JOIN supplier s ON s.id = e.supplier_id LEFT JOIN LATERAL (SELECT sum(x.net) AS net, count(*) AS lines FROM part_move x WHERE x.cost_entry_id = e.id AND x.undone_at IS NULL) m ON true
          WHERE e.category = '${STOCK}' AND e.reverses_id IS NULL AND ($1::text IS NULL OR e.fleet_id = $1) ORDER BY e.id DESC LIMIT 101`, [fleet]),
      q(`SELECT id::int AS id, name FROM supplier WHERE retired_at IS NULL AND kind IN ('garage', 'other') ORDER BY lower(name)`)]);
    const list = parts.map(partShape); const live = list.filter((p) => !p.retired_by);
    return { today, parts: list, moves: moves.slice(0, 200), visits, bills: bills.slice(0, 100).map(({ on_net: on, ...b }) => ({ ...b, left: r2(Math.max(0, (b.net ?? b.gross) - on)) })), suppliers, works: DUE_WORK.map(({ code, label: l }) => ({ code, label: l })), truncated: moves.length > 200 || bills.length > 100,
      totals: { parts: live.length, worth: r2(live.reduce((s, p) => s + p.worth, 0)), to_buy: live.filter((p) => p.low).length, no_price: live.filter((p) => p.on_shelf > 0 && p.worth === 0).length } };
  }));

  /* ── what a part is ─────────────────────────────────────────────────── */
  app.post('/api/upkeep/part', write(async (tq, b, by, { dry }) => {
    await oneAtATime(tq); const old = blank(b.id) ? null : await lockPart(tq, b.id, { retiredOk: true });
    if (b.retire === true) { if (!old) no('Choose the part.'); if (old.retired_by) clash(`${old.name} is off the list already.`); if (old.on_shelf > 0) clash(`${some(old.on_shelf, 'piece')} of ${old.name} still ${old.on_shelf === 1 ? 'lies' : 'lie'} there. Count the shelf first.`); await tq(`UPDATE part SET retired_by = $2, retired_at = now() WHERE id = $1`, [old.id, by]); return { id: old.id, sentence: `${old.name} is off the list. What was done with it stays.` }; }
    const name = text(b.name ?? old?.name, 'The name', 120); if (!name || name.length < 2) no('Type the name of the part.'); const work = DUE_WORK.find((w) => w.code === String(b.work_type ?? old?.work_type ?? '')); if (!work) no('Choose the kind of work it is used for.');
    const has = (k) => Object.prototype.hasOwnProperty.call(b, k); const own = (k, what, max) => (has(k) ? text(b[k], what, max) : old?.[k] ?? null); const number = own('number', 'The number', 60); const keep = blank(b.keep_at_least) ? (has('keep_at_least') || !old ? 0 : old.keep_at_least) : howMany(b.keep_at_least, 'The lowest amount to keep', true);
    const [twin] = await tq(`SELECT name, number FROM part WHERE retired_at IS NULL AND id IS DISTINCT FROM $1::bigint AND (($2::text IS NOT NULL AND lower(regexp_replace(number, '[^A-Za-z0-9]', '', 'g')) = lower(regexp_replace($2, '[^A-Za-z0-9]', '', 'g'))) OR ($2::text IS NULL AND number IS NULL AND lower(name) = lower($3))) LIMIT 1`, [old?.id ?? null, number, name]);
    if (twin) clash(`${label(twin)} is on the list already.`);
    const v = [name, number, own('fits', 'What it fits', 200), own('place', 'Where it lies', 120), String(keep), work.code, by];
    const [r] = old ? await tq(`UPDATE part SET name = $1, number = $2, fits = $3, place = $4, keep_at_least = $5::numeric, work_type = $6, changed_by = $7, changed_at = now(), retired_by = NULL, retired_at = NULL WHERE id = $8 RETURNING id::int AS id`, [...v, old.id]) : await tq(`INSERT INTO part (name, number, fits, place, keep_at_least, work_type, added_by) VALUES ($1,$2,$3,$4,$5::numeric,$6,$7) RETURNING id::int AS id`, v);
    return { id: dry && !old ? null : r.id, sentence: `${label({ name, number })} ${old ? 'is changed' : 'is on the list'}.${keep ? ` You are told when fewer than ${many(keep)} are left.` : ''}` };
  }));

  /* ── parts that came in, on a supplier's bill ───────────────────────── */
  app.post('/api/upkeep/parts/bought', write(async (tq, b, by, ctx) => {
    await oneAtATime(tq); const today = dubaiIso(); const rows = rowsOf(b, 'Put at least one part on it.'); const on = blank(b.on_day) ? today : day(b.on_day, 'The day they came in'); if (on > today) no('The day they came in is in the future.');
    const list = []; for (const r of rows) { const p = await lockPart(tq, r.part_id); list.push({ p, qty: howMany(r.qty, `How many of ${p.name}`), net: cash(r.net, `What ${p.name} cost before VAT`), vat: blank(r.vat) ? null : cash(r.vat, `The VAT of ${p.name}`) }); }
    for (const l of list) if (l.vat == null) no(`Type the VAT of ${l.p.name} as the bill prints it. Type 0 if it shows none.`);
    const net = r2(list.reduce((s, l) => s + l.net, 0)); const vat = r2(list.reduce((s, l) => s + l.vat, 0)); let entry = null; let bill = null; const words = list.map((l) => `${many(l.qty)} ${l.p.name}`).join(', ').slice(0, 300);
    if (!blank(b.entry_id)) {
      const [e] = await tq(`SELECT e.id, e.net::float AS net, e.gross::float AS gross, e.refused_by, ${UNDONE('e')} AS undone, s.name AS supplier, e.fleet_id, coalesce((SELECT sum(x.net) FROM part_move x WHERE x.cost_entry_id = e.id AND x.undone_at IS NULL), 0)::float AS on_net FROM cost_entry e LEFT JOIN supplier s ON s.id = e.supplier_id WHERE e.id = $1::bigint AND e.category = '${STOCK}' AND e.reverses_id IS NULL FOR UPDATE OF e`, [id(b.entry_id, 'That bill')]);
      if (!e || (ctx.fleet && e.fleet_id !== ctx.fleet)) missing('That bill is not among the bills for spare parts.'); if (e.refused_by || e.undone) clash('That bill was turned down or undone, so nothing can be put on it.');
      const left = r2((e.net ?? e.gross) - e.on_net); if (net > left + 0.005) no(`These parts cost ${aed(net)} before VAT, and only ${aed(Math.max(0, left))} of that bill has no part yet.`); entry = Number(e.id);
    } else {
      const x = b.bill && typeof b.bill === 'object' ? b.bill : null; if (!x || (blank(x.supplier_id) && blank(x.supplier?.name))) no('Choose the bill they came with, or type it: its supplier, number, date and total.');
      const total = cash(x.total, 'The total of the bill'); if (Math.abs(total - (net + vat)) > 0.005) no(`The bill is ${aed(total)} and its parts come to ${aed(r2(net + vat))} with VAT. They must be the same. If something else is on it, such as delivery, add it to the price of a part.`);
      bill = await costTools.record(tq, { category: STOCK, belongs_to: ctx.fleet ? 'fleet' : 'office', fleet_id: ctx.fleet, bill_date: blank(x.bill_date) ? on : x.bill_date, net: net.toFixed(2), vat: vat.toFixed(2), supplier_id: x.supplier_id, supplier: x.supplier ? { ...x.supplier, kind: x.supplier.kind || 'other' } : null, invoice_number: x.invoice_number, description: `Spare parts: ${words}`, receipt_sha: x.receipt_sha, no_proof_why: x.no_proof_why, late: b.late === true, allow_duplicate: b.allow_duplicate === true }, by, ctx); entry = bill.id;
    }
    for (const l of list) await tq(`INSERT INTO part_move (part_id, kind, on_day, qty, net, vat, cost_entry_id, entered_by) VALUES ($1,'bought',$2::date,$3::numeric,$4::numeric,$5::numeric,$6::bigint,$7)`, [l.p.id, on, String(l.qty), String(l.net), String(l.vat), entry, by]);
    return { entry_id: entry, needs_second: bill?.needs_second ?? false, checks: bill?.checks || [], lines: list.map((l) => ({ name: l.p.name, qty: l.qty, was: l.p.on_shelf, now: r2(l.p.on_shelf + l.qty), worth: r2(l.net + l.vat) })),
      sentence: `${words} ${list.length === 1 && list[0].qty === 1 ? 'is' : 'are'} on the shelf, ${aed(r2(net + vat))} with VAT. It is a cost of a car on the day it is used.${bill?.needs_second ? ' The bill waits for a second person.' : ''}` };
  }));

  /* ── parts that went into a car ─────────────────────────────────────── */
  app.post('/api/upkeep/parts/used', write(async (tq, b, by, { fleet }) => {
    await oneAtATime(tq); const today = dubaiIso(); const rows = rowsOf(b, 'Choose at least one part.');
    const [v] = await tq(`SELECT v.id, v.plate, v.voided_at, ${ymd(`(v.in_at AT TIME ZONE 'Asia/Dubai')`)} AS in_day, c.fleet_id FROM garage_visit v LEFT JOIN (${carListSql}) c ON c.plate = v.plate WHERE v.id = $1::bigint FOR UPDATE OF v`, [id(b.visit_id, 'That garage visit')]);
    if (!v || (fleet && v.fleet_id !== fleet)) missing('There is no such garage visit. A part goes into a car on a visit: open one first.'); if (v.voided_at) clash('That visit was cancelled.');
    await openDay(tq, v.in_day); const out = []; let sum = 0;
    for (const r of rows) {
      const p = await lockPart(tq, r.part_id); const n = howMany(r.qty, `How many of ${p.name}`); if (n > p.on_shelf) clash(`Only ${some(p.on_shelf, 'piece')} of ${p.name} ${p.on_shelf === 1 ? 'is' : 'are'} on the shelf by this list. Count the shelf if there are more.`);
      const f = freeOf(p); if (n > f.qty) clash(`${billWaits(p, 'then they can be used')}${f.qty > 0 ? ` ${some(f.qty, 'piece')} can be used now.` : ''}`);
      const net = r2(f.net * n / f.qty); const vat = r2(f.vat * n / f.qty);
      const [l] = await tq(`INSERT INTO garage_line (visit_id, work_type, description, quantity, parts, labour, vat, added_by, from_shelf) VALUES ($1,$2,$3,$4::numeric,$5::numeric,0,$6::numeric,$7,true) RETURNING id`, [v.id, p.work_type, `${label(p)}, from our shelf`, String(n), String(net), String(vat), by]);
      await tq(`INSERT INTO garage_visit_event (visit_id, by_whom, what, now_is) VALUES ($1,$2,'line',$3)`, [v.id, by, WORK_TYPE[p.work_type]?.label || null]);
      await tq(`INSERT INTO part_move (part_id, kind, on_day, qty, net, vat, visit_id, line_id, entered_by) VALUES ($1,'used',$2::date,$3::numeric,$4::numeric,$5::numeric,$6,$7,$8)`, [p.id, today, String(-n), String(-net), String(-vat), v.id, l.id, by]);
      sum = r2(sum + net + vat); out.push({ name: p.name, qty: n, was: p.on_shelf, now: r2(p.on_shelf - n), worth: r2(net + vat), low: r2(p.on_shelf - n) < p.keep_at_least });
    }
    const low = out.filter((x) => x.low); return { visit_id: Number(v.id), plate: v.plate, lines: out, sum, sentence: `${out.map((x) => `${many(x.qty)} ${x.name}`).join(', ')} for ${v.plate}: ${sum ? `${aed(sum)} with VAT is on the garage visit and in the car’s cost` : 'with no price, because it was paid before this list'}.${low.length ? ` To buy: ${low.map((x) => `${x.name}, ${some(x.now, 'left', 'left')}`).join('; ')}.` : ''}` };
  }));

  /* ── a count ────────────────────────────────────────────────────────── */
  app.post('/api/upkeep/parts/count', write(async (tq, b, by, { fleet }) => {
    if (fleet) no('The shelf is the whole company’s. Your access covers one fleet.'); await oneAtATime(tq); const today = dubaiIso(); const rows = rowsOf(b, 'Type what you found of at least one part.').filter((r) => !blank(r.counted)); if (!rows.length) no('Type what you found of at least one part.');
    await openDay(tq, today); const out = []; let sum = 0;
    for (const r of rows) {
      const p = await lockPart(tq, r.part_id); const n = howMany(r.counted, `What you found of ${p.name}`, true); const diff = r2(n - p.on_shelf); const first = !p.moves; const why = text(r.why, 'The reason', 300);
      if (diff && !first && (why || '').length < 3) no(`${p.name}: ${many(n)} found, ${many(p.on_shelf)} on the list. Say why, in a few words.`);
      const f = freeOf(p); if (n < p.waits) clash(billWaits(p, 'then they can be counted off'));
      const part = diff && f.qty > 0 ? (n === p.waits ? [-f.net, -f.vat] : [r2(f.net * diff / f.qty), r2(f.vat * diff / f.qty)]) : [0, 0];
      await tq(`INSERT INTO part_move (part_id, kind, on_day, qty, net, vat, counted, why, entered_by) VALUES ($1,'counted',$2::date,$3::numeric,$4::numeric,$5::numeric,$6::numeric,$7,$8)`, [p.id, today, String(diff), String(part[0]), String(part[1]), String(n), why || (first ? 'The first count' : 'As on the list'), by]);
      sum = r2(sum + part[0] + part[1]); out.push({ name: p.name, was: p.on_shelf, now: n, diff, worth: r2(part[0] + part[1]), first });
    }
    const off = out.filter((x) => x.diff && !x.first); return { lines: out, sum, sentence: `${some(out.length, 'part')} counted. ${off.length ? `${off.map((x) => `${x.name}: ${many(Math.abs(x.diff))} ${x.diff < 0 ? 'missing' : 'more'}`).join('; ')}.${sum < 0 ? ` ${aed(-sum)} is written off as a vehicle cost of no one car.` : sum > 0 ? ` ${aed(sum)} comes off the vehicle costs.` : ''}` : out.some((x) => x.first) ? 'What was there before this list has no price: it was paid before.' : 'Nothing is missing.'}` };
  }));

  /* ── taken back ─────────────────────────────────────────────────────── */
  app.post('/api/upkeep/parts/undo', write(async (tq, b, by, { fleet }) => {
    await oneAtATime(tq); const [m] = await tq(`SELECT m.*, ${ymd('m.on_day')} AS day, p.name, l.voided_at AS line_gone, ${ymd(`(v.in_at AT TIME ZONE 'Asia/Dubai')`)} AS in_day, v.plate, c.fleet_id FROM part_move m JOIN part p ON p.id = m.part_id LEFT JOIN garage_line l ON l.id = m.line_id LEFT JOIN garage_visit v ON v.id = m.visit_id LEFT JOIN (${carListSql}) c ON c.plate = v.plate WHERE m.id = $1::bigint FOR UPDATE OF m`, [id(b.id, 'That line')]);
    if (!m || (fleet && m.kind === 'used' && m.fleet_id !== fleet)) missing('There is no such line.'); if (m.undone_at) clash('It was already taken back.'); const why = reason(b.why, 'Say why it is taken back.');
    if (m.kind === 'used') {
      await openDay(tq, m.in_day); await tq(`UPDATE garage_line SET voided_at = now(), voided_by = $2, void_reason = $3 WHERE id = $1 AND voided_at IS NULL`, [m.line_id, by, why]); await tq(`INSERT INTO garage_visit_event (visit_id, by_whom, what, field, was, note) VALUES ($1,$2,'voided','line',$3,$4)`, [m.visit_id, by, m.name, why]);
      await putBack(tq, [m.line_id], by, why); return { id: Number(m.id), sentence: `${some(-m.qty, 'piece')} of ${m.name} ${Number(m.qty) === -1 ? 'is' : 'are'} back on the shelf, and out of the cost of ${m.plate}.` };
    }
    const [later] = await tq(`SELECT kind, entered_by, ${ymd('on_day')} AS day FROM part_move WHERE part_id = $1 AND id > $2 AND undone_at IS NULL AND kind <> 'bought' ORDER BY id LIMIT 1`, [m.part_id, m.id]);
    if (later) clash(`${m.name} was ${later.kind === 'used' ? 'used' : 'counted'} on ${later.day} by ${sayWho(later.entered_by)}, after this. Take that back first.`); if (m.kind === 'counted') await openDay(tq, m.day);
    await tq(`UPDATE part_move SET undone_by = $2, undone_at = clock_timestamp(), undone_why = $3 WHERE id = $1`, [m.id, by, why]);
    return { id: Number(m.id), sentence: m.kind === 'bought' ? `${some(m.qty, 'piece')} of ${m.name} ${Number(m.qty) === 1 ? 'is' : 'are'} off the shelf again. The bill stays in the cost book, with ${aed(Number(m.net))} of it on no part.` : `The count of ${m.name} is taken back.` };
  }));
}
