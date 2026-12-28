/* THE GARAGE'S PAST, LOADED ONCE: the old invoices and the team's log.
   ─────────────────────────────────────────────────────────────────────────
   docs/GARAGE-PLAN.md, its first lines and "The existing records";
   sql/schema_v170.sql says what a load is and src/garage_history.js how a file
   is read. Two files, each chosen by a person on Garage › Old records:

     the invoices   every document becomes one of 239 invoices or a copy of
                    one. Each invoice is a visit (same garage, car and day: one
                    visit), its invoice and its work lines. An old invoice is a
                    cost of the month it is dated in, like one typed today
     the log        357 jobs. A job whose car and invoice number are on a loaded
                    invoice is written on that visit; any other is a visit of
                    its own. Its amount is what somebody approved, kept beside
                    the job and counted as a cost nowhere

   THE CHECK. The person types how many invoices (or jobs) and what total there
   should be. The file is read, the rules applied, and unless both are exactly
   equal nothing is saved. The rules need three facts only a person has (which
   documents are payments, which invoice replaced which, which log rows are one
   job); a wrong answer to any of them moves the count, so it cannot pass.

   ONCE. One load of each kind stands at a time, in the database too, so the
   same invoices cannot be counted twice under another file name. An invoice
   somebody already typed for the same garage stops the load and is named.

   BACK OUT AS A WHOLE. Undoing cancels every visit, invoice and line the load
   made, with the reason, and retires the garages it added. Nothing is deleted.
   It is refused once somebody has added work to one of them by hand, and in a
   closed month, because the undoing would move that month's costs. */
import express from 'express';
import { signedInActor } from './access/actor.js';
import { SUPERVISORS } from './ledger_routes.js';
import { dubaiIso } from '../src/util.js';
import { fingerprint } from '../src/salik_statement.js';
import { readTable, proposeColumns, historyFields, readInvoices, readLog, HISTORY_KINDS, MAX_HISTORY, NO_CAR } from '../src/garage_history.js';
import { closedMonthRefusal, monthOf } from './period_lock.js';
import { sayWho } from './cost_statement.js';
import { garageDay } from './garage_sql.js';
import { settleImport, dropImport } from './garage_second.js';

const CODE = { 400: 'invalid', 404: 'not_found', 409: 'conflict' };
class Refusal extends Error { constructor(status, message, extra = {}) { super(message); this.status = status; this.extra = extra; } }
const no = (m, x) => { throw new Refusal(400, m, x); };
const missing = (m) => { throw new Refusal(404, m); };
const clash = (m, x) => { throw new Refusal(409, m, x); };
const n = (v) => (v == null ? null : Number(v));
const r2 = (v) => Math.round((Number(v) + Number.EPSILON) * 100) / 100;
const aed = (v) => `AED ${r2(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const text = (v, max = 500) => { const s = String(v ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').trim(); return s ? s.slice(0, max) : null; }; // eslint-disable-line no-control-regex
const isDay = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`)) && new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s;
const many = (k, one, more = `${one}s`) => `${Number(k).toLocaleString('en-US')} ${k === 1 ? one : more}`;
const squash = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9\u0600-\u06ff]+/g, '');
/* Noon in Dubai: the paper gives a day and no hour. */
const noon = (d) => `${d}T12:00:00+04:00`;
const body = express.raw({ type: '*/*', limit: MAX_HISTORY });

/* ── the file ──────────────────────────────────────────────────────── */
export function readHistory(kind, bytes, b, today) {
  const table = readTable(bytes, { sheet: b.sheet || null });
  if (table.refused) no(table.refused);
  const guess = proposeColumns(kind, table.rows);
  const file = { name: text(String(b.name || '').split(/[\\/]/).pop(), 200) || 'file', sheet: table.sheet, sheets: table.sheets, rows: table.rows.length, fields: historyFields(kind), guess };
  const map = b.map ? { ...guess, ...b.map, columns: { ...guess.columns, ...(b.map.columns || {}) } } : null;
  /* Work lines sit on a sheet of their own, if the workbook has one. */
  let lines = null;
  if (kind === 'invoices' && b.lines?.sheet) {
    const t = readTable(bytes, { sheet: b.lines.sheet });
    if (t.refused || t.sheet !== b.lines.sheet) no('That sheet of work lines is not in the file.');
    const g = proposeColumns('lines', t.rows); lines = { sheet: t.sheet, rows: t.rows, map: { ...g, ...b.lines, columns: { ...g.columns, ...(b.lines.columns || {}) } } };
    file.lines = { sheet: t.sheet, rows: t.rows.length, fields: historyFields('lines'), guess: g };
  }
  if (!map) return { file };
  const got = kind === 'invoices'
    ? readInvoices(table.rows, map, { today, payments: b.payments, replaced: b.replaced, lineRows: lines?.rows || null, lineMap: lines?.map || null })
    : readLog(table.rows, map, { today, same: b.same });
  if (got.refused) no(got.refused, { step: 'columns', file });
  return { file, map, lines, got, says: reading(kind, got) };
}
function reading(kind, got) {
  const days = got.kept.map((k) => k.day).filter(Boolean).sort(); const months = new Map();
  for (const k of got.kept) { const m = k.day ? monthOf(k.day) : null; const x = months.get(m) || { month: m, count: 0, total: 0 }; x.count += 1; x.total = r2(x.total + Number((kind === 'invoices' ? k.total : k.amount) || 0)); months.set(m, x); }
  const garages = new Map(); for (const k of got.kept) { const g = squash(k.garage); if (!garages.has(g)) garages.set(g, { name: k.garage || 'No garage named', count: 0 }); garages.get(g).count += 1; }
  return { documents: got.documents, kept: got.kept.length, total: got.total, left_out: got.left_out.map((l) => ({ ...l, refs: l.refs.slice(0, 40) })), from: days[0] || null, to: days[days.length - 1] || null,
    undated: got.kept.filter((k) => !k.day).length, unread_days: [...new Set(got.kept.map((k) => k.unread_day).filter(Boolean))].slice(0, 12), no_car: got.kept.filter((k) => !k.plate).length,
    by_month: [...months.values()].sort((a, b) => String(a.month || '').localeCompare(String(b.month || ''))), garages: [...garages.values()].sort((a, b) => b.count - a.count),
    ...(kind === 'invoices' ? { itemised: got.itemised, whole: got.whole, lines_read: got.lines_read } : { alike: got.alike, look: got.look, no_amount: got.no_amount }) };
}

/* The count and the total a person typed, against what was read, and the day
   for a paper that has none. Refused in words that say how far apart they are. */
export function statedAgrees(kind, b, says, today, back) {
  const K = HISTORY_KINDS[kind];
  const count = Number(String(b.stated_count ?? '').replace(/,/g, '')); const stated = Number(String(b.stated_total ?? '').replace(/,/g, '').trim() || NaN);
  if (!Number.isInteger(count) || count < 1) no(`Type how many ${K.noun}s there should be.`, back);
  if (!Number.isFinite(stated) || stated < 0) no('Type the total they should come to, in AED.', back);
  const off = [count !== says.kept ? `The file comes to ${many(says.kept, K.noun)} and you typed ${count.toLocaleString('en-US')}` : null,
    r2(stated) !== says.total ? `${count !== says.kept ? 'it' : 'The file'} comes to ${aed(says.total)} and you typed ${aed(stated)}, ${aed(Math.abs(stated - says.total))} apart` : null].filter(Boolean);
  if (off.length) no(`${off.join('; ')}. Nothing is saved until both are the same.`, { ...back, step: 'read', differs: true });
  let undatedDay = null;
  if (says.undated) {
    undatedDay = String(b.undated_day || '');
    if (!isDay(undatedDay) || undatedDay > today) no(`${many(says.undated, K.noun)} ${says.undated === 1 ? 'has' : 'have'} no date. Say which day to put ${says.undated === 1 ? 'it' : 'them'} on; each is marked "day not known".`, { ...back, step: 'read', ask_day: true });
  }
  return { count, stated: r2(stated), undatedDay };
}
/** What a load does, in words, for the check and for the save. */
export function loadSays(kind, says, made, undatedDay, garagesAdded) {
  const K = HISTORY_KINDS[kind];
  const { alike = [], waits = null, ...counts } = made;
  return { made: { ...counts, garages: garagesAdded }, alike,
    checks: [{ ok: true, text: `${many(says.kept, K.noun)} and ${aed(says.total)}, as you typed.` },
      { ok: true, text: `${many(says.documents - says.kept, K.unit)} of ${says.documents.toLocaleString('en-US')} left out, each by a rule shown above.` },
      ...(says.undated ? [{ ok: false, text: `${many(says.undated, K.noun)} with no date ${says.undated === 1 ? 'is' : 'are'} put on ${undatedDay} and marked "day not known".` }] : []),
      ...(says.no_car ? [{ ok: false, text: `${many(says.no_car, K.noun)} ${says.no_car === 1 ? 'names' : 'name'} no single car, so ${says.no_car === 1 ? 'it belongs' : 'they belong'} to no car and to no fleet.` }] : []),
      ...(alike.length ? [{ ok: false, text: `${many(alike.length, 'invoice')} ${alike.length === 1 ? 'looks' : 'look'} like work somebody already typed: the same car and the same amount within a month. ${alike.slice(0, 5).map((a) => `${a.ref}, ${a.plate}, ${aed(a.total)}, is on visit ${a.visit_id}`).join('; ')}${alike.length > 5 ? ` and ${alike.length - 5} more` : ''}. If it is the same work, cancel what was typed first, or it counts twice.` }] : []),
      ...(waits ? [{ ok: false, text: `${many(waits.bills, 'bill')} of them, ${aed(waits.total)}, ${waits.bills === 1 ? 'is' : 'are'} above the limit for one person, so ${waits.bills === 1 ? 'it waits' : 'they wait'} for a second person and ${waits.bills === 1 ? 'counts' : 'count'} in no month until then.` }] : []),
      ...(garagesAdded ? [{ ok: false, text: `${many(garagesAdded, 'garage')} not on the list ${garagesAdded === 1 ? 'is' : 'are'} added. Check for the same garage spelled two ways.` }] : [])],
    sentence: kind === 'invoices'
      ? `${many(says.kept, 'invoice')} become ${many(made.visits, 'garage visit')}, marked as history. Each is a cost of the month it is dated in, so the Income Statement${says.from ? ` from ${says.from} to ${says.to}` : ''} goes up by ${aed(says.total)} of cost in all${waits ? `, ${aed(waits.total)} of it once a second person approves` : ''}.`
      : `${many(says.kept, 'job')}: ${made.joined} written on the visit of ${made.joined === 1 ? 'its' : 'their'} invoice, ${made.visits} as visits of their own, all marked as history. Their amounts are what was approved, not costs, so no cost changes.` };
}

export function garageHistoryRoutes(app, { q, wrap, tx }) {
  const answer = (res, e) => {
    if (e instanceof Refusal) return res.status(e.status).json({ ok: false, error: CODE[e.status], detail: e.message, ...e.extra });
    if (e?.code === '23505' && String(e.constraint || e.message).includes('garage_import_one_uq')) return res.status(409).json({ ok: false, error: 'conflict', detail: 'These records were loaded a moment ago. Open the page again.' });
    if (e?.code === '23505') return res.status(409).json({ ok: false, error: 'conflict', detail: 'One of these invoices was typed a moment ago. Check it again.' });
    throw e;
  };
  const actor = (req, by) => {
    const signed = signedInActor(req);
    if (signed) return signed;
    const name = String(by ?? '').trim().toLowerCase();
    if (!SUPERVISORS.includes(name)) no(`Choose who is recording this: ${SUPERVISORS.join(', ')}. Or sign in.`);
    return name;
  };
  const run = async (req, res, b, fn) => {
    res.set('Cache-Control', 'no-store');
    /* A check unless the person said save. */
    const dry = b.dry_run !== false;
    try {
      const by = actor(req, b.by);
      const f = String(req.query.fleet ?? '').trim();
      if (f && f !== 'all' && f !== 'undefined') no('The old records are of both fleets, so somebody who looks after both loads them.');
      return res.json({ ok: true, dry_run: dry, ...(await tx((tq) => fn(tq, by, dry), { rollback: dry })) });
    } catch (e) { return answer(res, e); }
  };
  const D = (c) => `to_char(${c}, 'YYYY-MM-DD')`;
  const loads = async (qq) => (await qq(`SELECT i.id, i.kind, i.file_name, i.documents, i.kept, i.total::float AS total, i.left_out, i.loaded_by, ${D(`i.loaded_at AT TIME ZONE 'Asia/Dubai'`)} AS loaded_on,
        i.undone_by, ${D(`i.undone_at AT TIME ZONE 'Asia/Dubai'`)} AS undone_on, i.undone_why, i.column_map->'facts' AS facts,
        (SELECT count(*)::int FROM garage_visit v WHERE v.import_id = i.id AND v.voided_at IS NULL) AS visits,
        (SELECT count(*)::int FROM garage_visit v WHERE v.log_import_id = i.id AND v.import_id <> i.id AND v.voided_at IS NULL) AS joined
      FROM garage_import i ORDER BY i.loaded_at DESC, i.id DESC`)).map((r) => ({ ...r, id: Number(r.id), label: HISTORY_KINDS[r.kind].label,
    facts: r.facts || {}, left_out: (r.left_out || []).map(({ rule, label, count, amount }) => ({ rule, label, count, amount })) }));

  app.get('/api/garage/history', wrap(async (req, res) => {
    res.set('Cache-Control', 'no-store');
    const rows = await loads(q);
    return res.json({ loads: rows, standing: { invoices: rows.find((r) => r.kind === 'invoices' && !r.undone_on)?.id ?? null, log: rows.find((r) => r.kind === 'log' && !r.undone_on)?.id ?? null } });
  }));

  /* ── the garages the file names ───────────────────────────────────────
     Matched to the list by name; one that is not on it is added, and retired
     again if the load is undone. */
  const garagesFor = async (tq, names, by, file) => {
    const have = new Map((await tq(`SELECT id, name, retired_at FROM garage ORDER BY retired_at IS NOT NULL DESC, id`)).map((g) => [squash(g.name), Number(g.id)]));
    const made = []; const of = new Map();
    for (const name of names) {
      const k = squash(name); if (!k || of.has(k)) continue;
      if (!have.has(k)) { const [g] = await tq(`INSERT INTO garage (name, kind, notes, created_by) VALUES ($1, 'general', $2, $3) RETURNING id`, [text(name, 120), `Added from the old records in "${file}". Say what kind of garage it is.`, by]); have.set(k, Number(g.id)); made.push(Number(g.id)); }
      of.set(k, have.get(k));
    }
    return { of: (name) => of.get(squash(name)) ?? null, made };
  };

  app.post('/api/garage/history', body, wrap((req, res) => {
    let b; try { b = JSON.parse(String(req.query.about || '{}')) || {}; } catch { b = {}; }
    return run(req, res, b, async (tq, by, dry) => {
      const kind = HISTORY_KINDS[b.kind] ? b.kind : no('Say whether the file is the old invoices or the team\u2019s log.');
      const K = HISTORY_KINDS[kind]; const bytes = Buffer.isBuffer(req.body) ? req.body : null;
      if (!bytes?.length) no('The file arrived empty. Choose an Excel file or a CSV.');
      await tq(`SELECT pg_advisory_xact_lock(hashtext('garage_import'))`);
      const standing = await tq(`SELECT id, kind, file_name, loaded_by, ${D(`loaded_at AT TIME ZONE 'Asia/Dubai'`)} AS on FROM garage_import WHERE undone_at IS NULL`);
      const held = standing.find((s) => s.kind === kind);
      if (held) clash(`${K.label} were already loaded: "${held.file_name}", by ${sayWho(held.loaded_by)} on ${held.on}. They are loaded once. Undo that load first if it was wrong.`, { loaded: Number(held.id) });
      const other = standing.find((s) => s.kind !== kind);
      if (kind === 'invoices' && other) clash('The team\u2019s log is loaded and the old invoices are not. The log is joined to the invoices, so undo the log, load the invoices, then load the log.');
      if (kind === 'log' && !other && b.no_invoices !== true) clash('Load the old invoices first. A job in the log is joined to its invoice by the car and the invoice number.', { ask_no_invoices: true });

      const today = dubaiIso();
      const { file, map, lines, got, says } = readHistory(kind, bytes, b, today);
      if (!map) return { step: 'columns', file };
      if (b.step === 'read') return { step: 'read', file, reading: says };
      const back = { file, reading: says };

      const { count, stated, undatedDay } = statedAgrees(kind, b, says, today, back);
      const dayOf = (k) => k.day || undatedDay;
      const kept = got.kept;
      if (kind === 'invoices') {
        for (const m of [...new Set(kept.map((k) => monthOf(dayOf(k))))].sort()) { const shut = await closedMonthRefusal(tq, [m]); if (shut) clash(shut, back); }
      }
      const G = await garagesFor(tq, kept.map((k) => k.garage), by, file.name);
      const facts = { sheet: file.sheet, header: map.header, columns: map.columns, order: map.order || 'dmy', lines: lines ? { sheet: lines.sheet, header: lines.map.header, columns: lines.map.columns } : null,
        facts: { undated: says.undated, undated_day: undatedDay, no_car: says.no_car, garages_added: G.made.length, from: says.from, to: says.to, payments: b.payments || [], replaced: b.replaced || [], same: b.same || [],
          itemised: says.itemised?.invoices ?? null, whole: says.whole?.invoices ?? null, no_amount: says.no_amount ?? null }, garages: G.made };
      const [imp] = await tq(`INSERT INTO garage_import (kind, file_name, file_sha256, column_map, documents, kept, total, stated_count, stated_total, left_out, loaded_by)
          VALUES ($1,$2,$3,$4::jsonb,$5,$6,$7::numeric,$8,$9::numeric,$10::jsonb,$11) RETURNING id`,
      [kind, file.name, fingerprint(bytes), JSON.stringify(facts), got.documents, says.kept, says.total, count, stated, JSON.stringify(got.left_out), by]);
      const id = Number(imp.id);
      const made = kind === 'invoices' ? await writeInvoices(tq, { id, by, kept, G, dayOf }) : await writeLog(tq, { id, by, kept, G, dayOf });
      return { step: 'saved', id: dry ? null : id, ...back, ...loadSays(kind, says, made, undatedDay, G.made.length) };
    });
  }));

  const visitRow = (tq, v) => tq(`INSERT INTO garage_visit (plate, kind, work_type, reason, garage_id, state, in_at, back_at, opened_by, import_id, import_ref, history_undated, log_import_id, log_ref, log_amount)
      VALUES ($1,'maintenance',$2,$3,$4::bigint,'back',$5::timestamptz,$6::timestamptz,$7,$8::bigint,$9,$10,$11::bigint,$12,$13::numeric) RETURNING id`,
  [v.plate || NO_CAR, v.work_type, text(v.reason, 600), v.garage_id, v.in_at, v.back_at || v.in_at, v.by, v.import_id, text(v.ref, 200), v.undated, v.log_import_id ?? null, v.log_ref ?? null, v.log_amount ?? null]).then(([r]) => Number(r.id));
  const opened = (tq, visit, by, say) => tq(`INSERT INTO garage_visit_event (visit_id, by_whom, what, field, now_is, note) VALUES ($1,$2,'opened','state','back',$3)`, [visit, by, say]);

  async function writeInvoices(tq, { id, by, kept, G, dayOf }) {
    /* Somebody may have typed one of them since the garage pages opened. */
    const typed = new Map((await tq(`SELECT i.garage_id, lower(btrim(i.number)) AS number, i.visit_id FROM garage_invoice i JOIN garage_visit v ON v.id = i.visit_id WHERE i.voided_at IS NULL AND v.voided_at IS NULL`)).map((r) => [`${r.garage_id}|${squash(r.number)}`, Number(r.visit_id)]));
    const twice = kept.filter((k) => squash(k.number) && typed.has(`${G.of(k.garage)}|${squash(k.number)}`));
    if (twice.length) clash(`${many(twice.length, 'invoice')} ${twice.length === 1 ? 'is' : 'are'} already typed on a garage visit: ${twice.slice(0, 5).map((k) => `${k.number} of ${k.garage}`).join(', ')}. Cancel what was typed, or leave the file as it is and say so to whoever typed it.`, { visit_id: typed.get(`${G.of(twice[0].garage)}|${squash(twice[0].number)}`) });
    /* The number finds only an invoice typed WITH its number, under the same
       garage. Typed with no invoice, or under the garage's other spelling, the
       same repair went in twice and nothing said so (the review of 2026-12-25).
       The same car and amount within a month is not proof, so it is shown to
       the person before the save and does not stop it. */
    const by_ = new Map();
    for (const r of await tq(`SELECT v.id, v.plate, ${D(`coalesce(max(i.invoice_date), ${garageDay('max(v.in_at)')})`)} AS day, sum(l.parts + l.labour + l.vat)::float AS total FROM garage_line l JOIN garage_visit v ON v.id = l.visit_id LEFT JOIN garage_invoice i ON i.id = l.invoice_id
        WHERE l.voided_at IS NULL AND v.voided_at IS NULL AND v.import_id IS NULL GROUP BY v.id, v.plate, GROUPING SETS ((l.invoice_id), ()) HAVING sum(l.parts + l.labour + l.vat) > 0`)) {
      const key = `${r.plate}|${Math.round(r.total * 100)}`; if (!by_.has(key)) by_.set(key, []); by_.get(key).push(r);
    }
    const alike = [];
    for (const k of kept) {
      const t = k.plate && (by_.get(`${k.plate}|${Math.round(k.total * 100)}`) || []).find((r) => !k.day || Math.abs(Date.parse(r.day) - Date.parse(k.day)) <= 31 * 864e5);
      if (t) alike.push({ ref: k.ref, plate: k.plate, total: k.total, visit_id: Number(t.id), day: t.day });
    }
    /* The same garage, car and day is one visit with more than one bill. */
    const visits = new Map(); let lines = 0; const used = new Set();
    for (const k of kept) { const key = k.plate && k.day ? `${squash(k.garage)}|${k.plate}|${k.day}` : `alone|${k.ref}`; if (!visits.has(key)) visits.set(key, []); visits.get(key).push(k); }
    for (const list of visits.values()) {
      const byWork = new Map(); for (const k of list) for (const l of k.lines) byWork.set(l.work_type, (byWork.get(l.work_type) || 0) + l.parts + l.vat);
      const main = [...byWork].sort((a, b) => (a[0] === 'not_named') - (b[0] === 'not_named') || b[1] - a[1])[0]?.[0] || 'not_named';
      const k = list[0]; const refs = list.map((x) => x.ref).join(', ');
      const v = await visitRow(tq, { plate: k.plate, work_type: main, reason: [...new Set([k.plate ? null : k.car_words && `Cars as written: ${k.car_words}`, ...list.map((x) => x.words)].filter(Boolean))].join('. ') || null, garage_id: G.of(k.garage), in_at: noon(dayOf(k)), by, import_id: id, ref: refs, undated: !k.day });
      await opened(tq, v, by, `History, from the old invoices: ${refs}.${k.day ? '' : ' The paper has no date.'}`);
      for (const x of list) {
        /* The list allows one number a garage. A number used twice, or none,
           carries the document's own name so that both can stand. */
        let number = text(x.number, 100) || `no number (${x.ref})`; const u = `${G.of(x.garage)}|${number.toLowerCase()}`; if (used.has(u)) number = `${number} (${x.ref})`; used.add(`${G.of(x.garage)}|${number.toLowerCase()}`);
        const [i] = await tq(`INSERT INTO garage_invoice (visit_id, garage_id, number, invoice_date, total_incl, added_by) VALUES ($1,$2,$3,$4::date,$5::numeric,$6) RETURNING id`, [v, G.of(x.garage), number, x.day, x.total, by]);
        await tq(`INSERT INTO garage_line (visit_id, invoice_id, work_type, description, quantity, parts, labour, vat, added_by)
            SELECT $1, $2, y.w, y.d, 1, y.p, 0, y.v, $3 FROM unnest($4::text[], $5::text[], $6::numeric[], $7::numeric[]) AS y(w, d, p, v)`,
        [v, i.id, by, x.lines.map((l) => l.work_type), x.lines.map((l) => text(l.words, 300)), x.lines.map((l) => l.parts), x.lines.map((l) => l.vat)]);
        lines += x.lines.length;
      }
    }
    /* What is in the books is what was stated, or none of it is. */
    const [sum] = await tq(`SELECT coalesce(sum(l.parts + l.labour + l.vat), 0)::float AS total, count(DISTINCT l.invoice_id)::int AS invoices FROM garage_line l JOIN garage_visit v ON v.id = l.visit_id WHERE v.import_id = $1`, [id]);
    const want = r2(kept.reduce((s, k) => s + k.total, 0));
    if (r2(sum.total) !== want || sum.invoices !== kept.length) throw new Error(`the history load wrote ${sum.invoices} invoices and ${sum.total}, not ${kept.length} and ${want}`);
    const waits = await settleImport(tq, id, by, dubaiIso());
    return { waits, visits: visits.size, invoices: kept.length, lines, joined: 0, alike };
  }

  async function writeLog(tq, { id, by, kept, G, dayOf }) {
    const inv = await tq(`SELECT v.id, v.plate, i.number FROM garage_invoice i JOIN garage_visit v ON v.id = i.visit_id WHERE v.import_id IS NOT NULL AND v.voided_at IS NULL AND i.voided_at IS NULL ORDER BY v.id`);
    const at = new Map(inv.map((x) => [`${x.plate}|${squash(x.number)}`, Number(x.id)])); const sums = new Map(); let joined = 0; let visits = 0;
    for (const j of kept) {
      const v = j.plate && squash(j.number) ? at.get(`${j.plate}|${squash(j.number)}`) : null;
      if (v) {
        const s = sums.get(v) || { amount: null, refs: [] }; s.refs.push(j.ref); if (j.amount != null) s.amount = r2((s.amount || 0) + j.amount); sums.set(v, s); joined += 1;
        await tq(`INSERT INTO garage_visit_event (visit_id, by_whom, what, note) VALUES ($1,$2,'note',$3)`, [v, by, `The team\u2019s log has it too, ${j.ref}${j.words ? `: ${text(j.words, 300)}` : ''}.`]);
        continue;
      }
      const day = dayOf(j);
      const made = await visitRow(tq, { plate: j.plate, work_type: j.work_type, reason: [j.plate ? null : `Car as written: ${j.car_words}`, j.words].filter(Boolean).join('. ') || null, garage_id: G.of(j.garage), in_at: noon(day), back_at: j.out ? noon(j.out) : null, by,
        import_id: id, ref: j.ref, undated: !j.day, log_import_id: id, log_ref: j.ref, log_amount: j.amount });
      await opened(tq, made, by, `History, from the team\u2019s log: ${j.ref}.${j.day ? '' : ' It gives no day.'}`); visits += 1;
    }
    for (const [v, s] of sums) await tq(`UPDATE garage_visit SET log_import_id = $2, log_ref = $3, log_amount = $4::numeric WHERE id = $1`, [v, id, s.refs.join(', '), s.amount]);
    return { visits, joined, invoices: 0, lines: 0 };
  }

  /* ── taking a load back ────────────────────────────────────────────── */
  app.post('/api/garage/history/undo', wrap((req, res) => {
    const b = req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body) ? req.body : {};
    return run(req, res, b, async (tq, by, dry) => {
      const key = String(b.id ?? ''); if (!/^\d{1,15}$/.test(key)) no('Say which load.');
      const say = text(b.why, 500); if (!say || say.length < 3) no('Say why it is undone, in a few words.');
      await tq(`SELECT pg_advisory_xact_lock(hashtext('garage_import'))`);
      const [i] = await tq(`SELECT *, total::float AS total FROM garage_import WHERE id = $1::bigint FOR UPDATE`, [key]);
      if (!i) missing('There is no such load.');
      if (i.undone_at) clash('That load was already undone.');
      const K = HISTORY_KINDS[i.kind];
      if (i.kind === 'invoices' && (await tq(`SELECT 1 FROM garage_import WHERE kind = 'log' AND undone_at IS NULL`)).length) clash('Undo the team\u2019s log first: some of its jobs are written on these invoices.');
      const months = await tq(`SELECT DISTINCT ${D(`date_trunc('month', coalesce(n.invoice_date, ${garageDay('v.in_at')}))`)} AS m FROM garage_visit v JOIN garage_invoice n ON n.visit_id = v.id
          WHERE v.import_id = $1 AND v.voided_at IS NULL AND n.voided_at IS NULL ORDER BY 1`, [i.id]);
      for (const { m } of months) { const shut = await closedMonthRefusal(tq, [m]); if (shut) clash(shut.replace('nothing dated in it can be added', 'these invoices cannot be taken out of it')); }
      /* Every row of a load was written in one moment; anything later was
         added by hand, and would go with it. The moment is read in the
         database, never sent back to it: the driver gives JavaScript a time in
         milliseconds and a row holds microseconds, so every load looked added
         to and none could be undone (test/garage_pg.test.mjs). */
      const hand = await tq(`SELECT DISTINCT v.id FROM garage_visit v JOIN garage_import i ON i.id = v.import_id WHERE v.import_id = $1 AND v.voided_at IS NULL AND (EXISTS (SELECT 1 FROM garage_line l WHERE l.visit_id = v.id AND l.voided_at IS NULL AND l.added_at <> i.loaded_at)
          OR EXISTS (SELECT 1 FROM garage_invoice n WHERE n.visit_id = v.id AND n.voided_at IS NULL AND n.added_at <> i.loaded_at) OR v.accident_id IS NOT NULL) ORDER BY v.id`, [i.id]);
      if (hand.length) clash(`Work was added by hand to ${many(hand.length, 'of these visits', 'of these visits')} since (visit ${hand.slice(0, 5).map((h) => h.id).join(', ')}). Cancel what was added first, or it would be lost with the load.`, { visit_id: Number(hand[0].id) });
      const reason = `The load of "${i.file_name}" was undone: ${say}`;
      const gone = await tq(`UPDATE garage_visit SET voided_at = now(), voided_by = $2, void_reason = $3 WHERE import_id = $1 AND voided_at IS NULL RETURNING id`, [i.id, by, reason]);
      const ids = gone.map((g) => g.id); await dropImport(tq, i.id);
      await tq(`UPDATE garage_line SET voided_at = now(), voided_by = $2, void_reason = $3 WHERE visit_id = ANY($1::bigint[]) AND voided_at IS NULL`, [ids, by, reason]);
      await tq(`UPDATE garage_invoice SET voided_at = now(), voided_by = $2, void_reason = $3 WHERE visit_id = ANY($1::bigint[]) AND voided_at IS NULL`, [ids, by, reason]);
      await tq(`INSERT INTO garage_visit_event (visit_id, by_whom, what, note) SELECT x, $2, 'voided', $3 FROM unnest($1::bigint[]) x`, [ids, by, reason]);
      const joined = await tq(`UPDATE garage_visit SET log_import_id = NULL, log_ref = NULL, log_amount = NULL WHERE log_import_id = $1 AND import_id <> $1 RETURNING id`, [i.id]);
      await tq(`INSERT INTO garage_visit_event (visit_id, by_whom, what, note) SELECT x, $2, 'note', $3 FROM unnest($1::bigint[]) x`, [joined.map((g) => g.id), by, reason]);
      await tq(`UPDATE garage g SET retired_at = now(), retired_by = $2 WHERE g.id = ANY($1::bigint[]) AND g.retired_at IS NULL
          AND NOT EXISTS (SELECT 1 FROM garage_visit v WHERE v.garage_id = g.id AND v.voided_at IS NULL)`, [(i.column_map?.garages || []).map(Number), by]);
      await tq(`UPDATE garage_import SET undone_by = $2, undone_at = now(), undone_why = $3 WHERE id = $1`, [i.id, by, say]);
      return { id: dry ? null : Number(i.id), visits: ids.length, sentence: i.kind === 'invoices' ? `${many(i.kept, K.noun)} and ${aed(i.total)} come out of the garage costs and the Income Statement. The visits stay, cancelled, with your reason.`
        : `${many(i.kept, K.noun)} come off the garage pages. No cost changes. The visits stay, cancelled, with your reason.` };
    });
  }));
}
