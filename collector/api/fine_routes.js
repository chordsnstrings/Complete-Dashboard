/* TRAFFIC FINES: the notice, the driver who had the car, and who pays.
   ─────────────────────────────────────────────────────────────────────────
   docs/COMPANY-SYSTEM-PLAN.md 4.3, 4.5; sql/schema_v164.sql fine_notice.

     GET  /api/fines            open, decided and withdrawn fines
     GET  /api/fines/who        who had this car at this minute, and how we know
     POST /api/fines            the notice as it came
     POST /api/fines/sheet      a whole list of them, from the police or the RTA
     POST /api/fines/driver     the driver put on it, or put right
     POST /api/fines/picture    the picture added, to one fine or a whole list
     POST /api/fines/decide     a named person says who pays, for one or for many
     POST /api/fines/withdraw   entered by mistake, or cancelled by the police

   A FINE IS ONE COST, WRITTEN ONCE, when somebody has decided. The company
   pays: a cost of the car. The driver pays: the same cost with him as its
   bearer, so none of it is the company's, and one line on his account, which
   the pay run takes off (api/pay_run_routes.js). Until then it is a thing
   missing from the month (api/cost_statement.js openFines).

   A SAVED FINE COULD NOT BE CHANGED (RUN audit C12, 2026-12-28): a wrong driver
   or a missing picture meant taking it out and typing its ten boxes again. The
   driver can be put right until somebody has decided, and the picture added at
   any time; who stood there before is kept in fine_change (sql/schema_v187.sql).
   Whoever named the driver is not the one who decides that the driver pays. */
import express from 'express';
import { dubaiIso } from '../src/util.js';
import { normPlate } from '../src/config.js';
import { garagePlatesSql } from './garage_sql.js';
import { fleetNames, costSetting, sayWho, COUNTED, UNDONE } from './cost_statement.js';
import { closedMonths, holdOpen, monthOf, monthName, nextMonth } from './period_lock.js';
import { Refusal, payForms, personOf, audit, accountLine, no, missing, clash, blank, text, reason, day, id, money, aed } from './pay_form.js';
import { whoHadCar, whoHadCars } from '../src/toll_match.js';
import { MAX_STATEMENT, fingerprint, readTable } from '../src/salik_statement.js';
import { FINE_FIELDS, proposeFines, readFineRows, carOfPlate } from '../src/fine_file.js';
import { TOLL_STEPS } from './salik_routes.js';
import { refuseOwn, notSecond } from './access/actor.js';
import { AUTHORITIES, authorityOf, knownFile } from '../src/known_files.js';
import { namedBy, payerOf, plansOn } from '../src/fine_rule.js';
import { fileOwner, takenAt } from './file_owner.js';
export { AUTHORITIES };

const SURE = { strong: 'The app is sure.', suggested: 'Likely. A person confirms it.', choose: 'More than one driver is possible. A person chooses.', nobody: 'The app cannot say.' };

const BODY = express.raw({ type: ['text/csv', 'application/vnd.ms-excel', 'application/octet-stream', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'], limit: MAX_STATEMENT });
const some = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const bare = (v) => String(v || '').toLowerCase().replace(/[^a-z0-9]/g, '');
/* The picture of a fine: the one it was recorded with, or the one added since. */
/* A FINE THAT LEFT THE LIST WAS PAID (the operator, 2026-12-29). `seen` is the
   last list of its traffic file that holds it, `gone` the first one after that,
   which no longer does. Worked out from every list each time, so an old list
   loaded late puts itself right. */
const KEY = (c) => `regexp_replace(lower(${c}), '[^a-z0-9]', '', 'g')`;
const ON_LISTS = `LEFT JOIN LATERAL (SELECT ls.file_no, ls.taken_at, ln.payable FROM fine_seen ln JOIN fine_sheet ls ON ls.id = ln.sheet_id WHERE ln.fine_key = ${KEY('f.number')} ORDER BY ls.taken_at DESC, ls.id DESC LIMIT 1) seen ON true
         LEFT JOIN LATERAL (SELECT min(lg.taken_at) AS at FROM fine_sheet lg WHERE lg.file_no = seen.file_no AND lg.taken_at > seen.taken_at) gone ON true`;
const PICTURE = `coalesce(f.receipt_sha, (SELECT x.receipt_sha FROM fine_change x WHERE x.fine_id = f.id AND x.kind = 'picture' ORDER BY x.id DESC LIMIT 1))`;

export function fineRoutes(app, { q, wrap, tx }) {
  const { fleetOf, read, write } = payForms({ q, wrap, tx, unique: { fine_notice_uq: 'That fine number is already recorded.' } });
  const carOf = async (tq, v, fleet) => {
    const plate = normPlate(String(v || '')); if (!plate) no('Type the car\u2019s plate.');
    const [c] = await tq(`SELECT plate, fleet_id FROM (${garagePlatesSql}) c WHERE plate = $1 AND ($2::text IS NULL OR fleet_id = $2)`, [plate, fleet]);
    if (!c) missing(`${plate} is not on our car list${fleet ? ' for your fleet' : ''}. Check the plate.`); return c;
  };
  const moment = (d, t) => { const on = day(d, 'The date of the fine'); const hm = String(t || '').trim(); if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(hm)) no('Type the time of the fine, like 14:22. The driver is found by the minute.'); return { on, hm, at: `${on}T${hm}:00+04:00` }; };
  const words = (w) => ({ ...w, step_label: TOLL_STEPS[w.step] || null, sure: SURE[w.strength], candidates: (w.candidates || []).filter((c) => c.person_id).map((c) => ({ person_id: Number(c.person_id), name: c.name })) });
  const had = async (tq, plate, at) => words(await whoHadCar(tq, { plate, at }));
  /* A picture that arrived, and is kept as long as a proof is. */
  const pictured = async (tq, v, dry) => {
    const sha = blank(v) ? null : String(v).trim(); if (!sha) return null;
    const [r] = await tq(`SELECT 1 AS x FROM driver_ledger_receipt WHERE sha256 = $1`, [sha]); if (!r) no('The picture did not arrive. Add it again.');
    const years = Number((await costSetting(tq, 'proof_years', dubaiIso()))?.value) || 7;
    if (!dry) await tq(`UPDATE driver_ledger_receipt SET expires_on = greatest(expires_on, ((now() AT TIME ZONE 'Asia/Dubai')::date + make_interval(years => $2::int))::date) WHERE sha256 = $1`, [sha, years]);
    return sha;
  };
  /* What is recorded already: every number, and the fines typed in the cost book
     before this page existed. Read once for one fine and once for a whole list. */
  const known = async (tq) => {
    await tq(`SELECT pg_advisory_xact_lock(hashtext('fine_notice'))`);
    const rows = await tq(`SELECT number, entered_by, to_char(entered_at AT TIME ZONE 'Asia/Dubai', 'YYYY-MM-DD') AS on FROM fine_notice WHERE withdrawn_at IS NULL`);
    const book = await tq(`SELECT e.id, e.entered_by, e.plate, to_char(e.bill_date, 'YYYY-MM-DD') AS on, e.gross::float AS gross FROM cost_entry e WHERE e.category = 'traffic_fine' AND e.reverses_id IS NULL AND e.refused_by IS NULL AND NOT ${UNDONE('e')}
        AND NOT EXISTS (SELECT 1 FROM fine_notice f WHERE f.cost_entry_id = e.id)`);
    /* WHAT A PERSON TOOK OUT, NO LIST BRINGS BACK. A fine the police cancelled was
       charged again by the next list that still held it (2026-12-29). A fine is
       taken out for one of two reasons, cancelled or typed wrong, and only the
       second should come again. So:
         · one off the traffic department's own file stays out, whatever a later
           file says of it. Of the same authority: two of them can use one number;
         · one typed by hand, or off a list whose columns a person chose, stays
           out while the list says the same of it: car, minute and amount, and
           between two such lists the reason too. A list that says something else
           puts a mistake right, and its fine is recorded.
       The reason is not asked where one side is the department's own file: it
       gives the English half of the words, and the same fine off a chosen column
       has both, so it came back; nor the authority where car, minute and amount
       agree, because a person picks it for a whole list (2026-12-29).
       Whatever stays out is named, so that one that is owed is recorded by hand. */
    const gone = new Map();
    for (const r of await tq(`SELECT f.number, f.authority, f.plate, (extract(epoch FROM f.at) * 1000)::bigint AS at, f.amount::float AS amount, f.reason, f.sheet_id IS NOT NULL AS off_list, coalesce(s.file_no IS NOT NULL, false) AS official, f.withdrawn_by AS by, f.withdrawn_why AS why, to_char(f.withdrawn_at AT TIME ZONE 'Asia/Dubai', 'YYYY-MM-DD') AS on
        FROM fine_notice f LEFT JOIN fine_sheet s ON s.id = f.sheet_id WHERE f.withdrawn_at IS NOT NULL ORDER BY f.withdrawn_at`)) gone.set(bare(r.number), [...(gone.get(bare(r.number)) || []), r]);
    const out = (l) => (gone.get(bare(l.number)) || []).filter((x) => (x.official && x.authority === l.authority)
      || (x.plate === l.plate && Number(x.at) === Date.parse(l.at) && Math.abs(x.amount - l.amount) < 0.005 && (!x.off_list || x.official || l.official || x.reason === l.reason))).at(-1) || null;
    return { byNumber: new Map(rows.map((r) => [bare(r.number), r])), out, book };
  };
  const staysOut = (l, x) => `${l.number} (${sayWho(x.by)}, ${x.on}: ${x.why})`;
  const staysLine = (stays) => (stays.length ? [{ ok: true, text: `${some(stays.length, 'fine')} taken out before ${stays.length === 1 ? 'stays' : 'stay'} out: ${stays.slice(0, 5).join('; ')}${stays.length > 5 ? `; and ${stays.length - 5} more` : ''}. If one is owed after all, record it by itself.` }] : []);
  const inBook = (k, plate, on, amount) => k.book.find((e) => e.plate === plate && Math.abs(Date.parse(e.on) - Date.parse(on)) <= 864e5 && Math.abs(e.gross - amount) < 0.005);
  /** Whose fine it is: the driver a person chose, or the one the app is sure of. */
  const driverOf = async (tq, w, chosen, why) => {
    const who = blank(chosen) ? null : await personOf(tq, chosen); const differs = !!who && Number(w.person_id) !== who.id;
    const said = text(why, 'How you know'); if (differs && (!said || said.length < 3)) no(`${w.person_id ? `The bookings say ${w.name}` : 'The bookings do not name a driver'}. Say how you know it was ${who.name}.`);
    /* The only driver of that day is named too: the operator's rule says "on that
       day" (src/fine_rule.js). The second person sees how it is known. */
    const person = who?.id ?? namedBy(w);
    return { person, name: who?.name || (person ? w.name : null), how: differs ? said : w.how, said: differs ? said : null };
  };
  const insert = async (tq, f, by, ip) => {
    const [row] = await tq(`INSERT INTO fine_notice (authority, number, fleet_id, plate, at, reason, amount, pay_before, receipt_sha, no_proof_why, person_id, step, strength, how, person_why, entered_by, entered_ip, sheet_id)
        VALUES ($1, $2, $3, $4, $5::timestamptz, $6, $7::numeric, $8::date, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18) RETURNING id`, [f.authority, f.number, f.car.fleet_id, f.car.plate, f.at, f.why, f.amount, f.before, f.sha, f.sha ? null : f.none, f.d.person, f.w.step, f.w.strength, f.w.how, f.d.said, by, ip, f.sheet ?? null]);
    await audit(tq, { by, ip, action: 'fine', person: f.d.person, why: f.why, payload: { number: f.number, plate: f.car.plate, amount: f.amount, step: f.w.step } });
    return Number(row.id);
  };

  app.get('/api/fines/who', read(async (req) => {
    const c = await carOf(q, req.query.plate, fleetOf(req)); const m = moment(req.query.day, req.query.time);
    if (Date.parse(m.at) > Date.now()) no('That moment has not come yet. Check the date and the time.');
    return { plate: c.plate, fleet_id: c.fleet_id, day: m.on, time: m.hm, ...(await had(q, c.plate, m.at)) };
  }));

  app.get('/api/fines', read(async (req) => {
    const fleet = fleetOf(req); const nameOf = await fleetNames(q); const today = dubaiIso();
    /* ?person= : the fines of one driver, for the driver's own page. */
    const one = blank(req.query.person) ? null : String(req.query.person); if (one != null && !/^\d{1,15}$/.test(one)) no('That driver is not one we know.');
    const rows = await q(`SELECT f.id::int AS id, f.authority, f.number, f.fleet_id, f.plate, to_char(f.at AT TIME ZONE 'Asia/Dubai', 'YYYY-MM-DD HH24:MI') AS at, f.reason, f.amount::float AS amount, to_char(f.pay_before, 'YYYY-MM-DD') AS pay_before, (${PICTURE} IS NOT NULL) AS has_proof, ${PICTURE} AS picture, f.no_proof_why, f.sheet_id::int AS sheet_id, s.file_name AS sheet_name,
          f.person_id::int AS person_id, d.full_name AS name, (SELECT min(x.external_id) FROM driver_platform_id x WHERE x.driver_id = f.person_id AND x.detached_at IS NULL) AS ext_id, f.step, f.strength, f.how, f.person_why, f.entered_by, to_char(f.entered_at AT TIME ZONE 'Asia/Dubai', 'YYYY-MM-DD') AS entered_on,
          f.decision, f.decided_by, to_char(f.decided_at AT TIME ZONE 'Asia/Dubai', 'YYYY-MM-DD') AS decided_on, f.decision_why, f.cost_entry_id::int AS cost_entry_id, f.withdrawn_by, f.withdrawn_why,
          (e.id IS NOT NULL AND (e.refused_by IS NOT NULL OR ${UNDONE('e')})) AS cost_undone,
          (s.file_no IS NOT NULL) AS listed, seen.payable, to_char(seen.taken_at AT TIME ZONE 'Asia/Dubai', 'YYYY-MM-DD') AS last_seen, to_char(gone.at AT TIME ZONE 'Asia/Dubai', 'YYYY-MM-DD') AS paid_by_day,
          (SELECT json_build_object('was', o.full_name, 'why', x.why, 'by', x.by_whom, 'on', to_char(x.at AT TIME ZONE 'Asia/Dubai', 'YYYY-MM-DD')) FROM fine_change x LEFT JOIN driver o ON o.id = x.was_person_id WHERE x.fine_id = f.id AND x.kind = 'driver' ORDER BY x.id DESC LIMIT 1) AS changed
         FROM fine_notice f LEFT JOIN fine_sheet s ON s.id = f.sheet_id LEFT JOIN driver d ON d.id = f.person_id LEFT JOIN cost_entry e ON e.id = f.cost_entry_id
         ${ON_LISTS}
         WHERE ($1::text IS NULL OR f.fleet_id = $1) AND ($2::bigint IS NULL OR f.person_id = $2) ORDER BY f.decision IS NOT NULL OR f.withdrawn_at IS NOT NULL, f.person_id IS NOT NULL, f.pay_before NULLS LAST, f.at DESC LIMIT 1001`, [fleet, one]);
    const plans = await plansOn(q, rows.map((r) => ({ person_id: r.person_id, day: r.at.slice(0, 10) }))); const rule = (r, i) => { const p = payerOf({ reason: r.reason, plan: plans[i] }); return { rule: p.pays, rule_why: p.why, tint: p.tint }; };
    const out = rows.slice(0, 1000).map((r, i) => ({ ...r, ...rule(r, i), fleet_name: nameOf(r.fleet_id), step_label: TOLL_STEPS[r.step] || null, state: r.withdrawn_by ? 'withdrawn' : r.cost_undone ? 'undone' : r.decision === 'driver' ? 'driver pays' : r.decision === 'company' ? 'company pays' : 'open',
      late: !r.withdrawn_by && !r.decision && r.pay_before && r.pay_before < today }));
    const open = out.filter((r) => r.state === 'open'); const sum = (l) => Math.round(l.reduce((a, r) => a + r.amount, 0) * 100) / 100;
    return { today, rows: out, truncated: rows.length > 1000, authorities: AUTHORITIES, columns: FINE_FIELDS.map(({ key, label, need }) => ({ key, label, need })), totals: { open: open.length, no_driver: open.filter((r) => !r.person_id).length, no_picture: open.filter((r) => !r.has_proof).length, open_amount: sum(open), late: open.filter((r) => r.late).length, driver: sum(out.filter((r) => r.state === 'driver pays')), company: sum(out.filter((r) => r.state === 'company pays')) } };
  }));

  app.post('/api/fines', write(async (tq, b, by, { dry, fleet, ip }) => {
    const authority = AUTHORITIES.includes(b.authority) ? b.authority : no('Choose who gave the fine.');
    const number = text(b.number, 'The fine number', 60); if (!number || !/[A-Za-z0-9]/.test(number)) no('Type the fine number: the same fine can then only be recorded once.');
    const c = await carOf(tq, b.plate, fleet); const m = moment(b.day, b.time); if (Date.parse(m.at) > Date.now()) no('That moment has not come yet. Check the date and the time.');
    const amount = money(b.amount, 'The fine'); const why = reason(b.reason, 'Say what the fine is for, as it is written on it.');
    const before = blank(b.pay_before) ? null : day(b.pay_before, 'The day to pay before'); if (before && before < m.on) no('The day to pay before is earlier than the fine itself.');
    const sha = await pictured(tq, b.receipt_sha, dry); const none = text(b.no_proof_why, 'The reason there is no picture');
    if (!sha && (!none || none.length < 3)) no('Add a picture of the notice, or say in a few words why there is none. A driver can only be charged with the picture.');
    const k = await known(tq); const dup = k.byNumber.get(bare(number)); if (dup) clash(`Fine ${number} is already recorded, by ${sayWho(dup.entered_by)} on ${dup.on}.`);
    const book = inBook(k, c.plate, m.on, amount);
    if (book && b.another !== true) clash(`A traffic fine of ${aed(amount)} on ${c.plate} for that day is already in the cost book, entered by ${sayWho(book.entered_by)}. If this is another fine, say so and save again.`, { needs: 'another' });
    const w = await had(tq, c.plate, m.at); const d = await driverOf(tq, w, b.person_id, b.person_why);
    const row = await insert(tq, { authority, number, car: c, at: m.at, why, amount, before, sha, none, w, d }, by, ip);
    return { id: dry ? null : row, who: w, person_id: d.person, name: d.name, checks: [{ ok: !!d.person, text: d.person ? `${d.name} had the car: ${d.how}` : `Nobody is named yet. ${w.how}` }, { ok: !!sha, text: sha ? 'The picture of the notice is kept with it.' : 'There is no picture, so no driver can be charged for it.' }, { ok: false, text: 'It is no cost and no charge until a named person decides who pays.' }],
      sentence: `Fine ${number}, ${aed(amount)}, on ${c.plate} at ${m.hm} on ${m.on}.${d.name ? ` ${d.name} had the car.` : ' Nobody is named as the driver yet.'}` };
  }));

  /* THE TRAFFIC DEPARTMENT'S OWN LIST (src/known_files.js). The company, the
     fines and the total come from the file; the driver from the bookings; who
     pays from the operator's rule. The person loading it types nothing. The
     file itself is kept as the proof of every fine on it. Nothing is charged
     here: a second person says yes to the rule, for all of them at once.

     EVERY LINE IS KEPT, the ones recorded before too (fine_seen): that is how a
     fine that left the list is known to be paid. The time of the download
     orders the lists. When it cannot be read off the file, or puts the lists in
     an order in which a fine is gone and then back, a person says the day. */
  const loadList = async (tq, { K, b, by, ip, dry, fleet, name, bytes, rows: size }) => {
    if (K.kind !== 'fines') no('This is a Salik report, not a list of fines. Load it with the Salik statements.', { kind: 'salik' });
    if (K.refused) no(K.refused);
    const file = { name, rows: size }; const sha = fingerprint(bytes); const k = await known(tq);
    /* A company is remembered once a fine of its own came with the number. A list
       of cars we do not have was given to the wrong company by hand, and from
       then on every right list was refused (found 2026-12-29). */
    const [before] = await tq(`SELECT s.fleet_id FROM fine_sheet s WHERE s.file_no = $1 AND EXISTS (SELECT 1 FROM fine_notice n WHERE n.sheet_id = s.id AND n.fleet_id = s.fleet_id) ORDER BY s.id DESC LIMIT 1`, [K.file_no]);
    const own = await fileOwner(tq, { what: 'Traffic file', number: K.file_no, plates: K.plates, was: before?.fleet_id || null, chosen: b.fleet_id, fleet, no });
    const head = { step: 'done', kind: 'fines', known: true, file, fleet_id: own.fleet, fleet_name: own.name, file_no: K.file_no, reading: { lines: K.lines.length, total: K.total, to_pay: K.to_pay, first: K.first, last: K.last } };
    const [held] = await tq(`SELECT id::text AS id, loaded_by, to_char(loaded_at AT TIME ZONE 'Asia/Dubai', 'YYYY-MM-DD') AS on FROM fine_sheet WHERE file_sha = $1 AND file_no IS NOT NULL LIMIT 1`, [sha]);
    /* The same file again is worth reading while a line of it is not recorded:
       the car may be on the list now. */
    const atOf = (l) => `${l.day}T${l.time}:00+04:00`;
    if (held && K.lines.every((l) => k.byNumber.has(bare(l.number)) || k.out({ ...l, at: atOf(l), official: true }))) return { ...head, sheet_id: null, nothing: true, rows: [], refused: [], repeated: K.lines.length, left: { fines: 0, total: 0 }, checks: [], sentence: `${own.name}: nothing new. ${sayWho(held.loaded_by)} loaded this same file on ${held.on}.` };
    const taken = held ? null : takenAt(b.taken_at, K.last); if (!held && !taken) no('Say when this list was downloaded: its file does not tell.', { needs: 'taken_at' });
    const broken = async () => Number((await tq(`WITH s AS (SELECT id, row_number() OVER (ORDER BY taken_at, id) AS n FROM fine_sheet WHERE file_no = $1),
        f AS (SELECT l.fine_key, min(s.n) AS a, max(s.n) AS z, count(*) AS c FROM fine_seen l JOIN s ON s.id = l.sheet_id GROUP BY 1) SELECT count(*)::int AS n FROM f WHERE z - a + 1 > c`, [K.file_no]))[0].n);
    const gaps = await broken();
    const paidNow = async () => new Set((await tq(`SELECT DISTINCT ON (l.fine_key) l.fine_key AS key, EXISTS (SELECT 1 FROM fine_sheet g WHERE g.file_no = $1 AND g.taken_at > s.taken_at) AS paid FROM fine_seen l JOIN fine_sheet s ON s.id = l.sheet_id WHERE s.file_no = $1 ORDER BY l.fine_key, s.taken_at DESC, s.id DESC`, [K.file_no])).filter((x) => x.paid).map((x) => x.key));
    const paidBefore = await paidNow();

    const cars = own.cars.filter((c) => c.fleet_id === own.fleet); const has = new Set(cars.map((c) => c.plate)); const any = new Map(own.cars.map((c) => [c.plate, c])); const go = []; const refused = []; const stays = []; let repeated = 0;
    for (const l of K.lines) {
      if (k.byNumber.has(bare(l.number))) { repeated += 1; continue; }
      const x = k.out({ ...l, at: atOf(l), official: true }); if (x) { stays.push(staysOut(l, x)); continue; }
      const say = (why) => refused.push({ row: l.row, number: l.number, plate: l.plate, amount: l.amount, why });
      const car = has.has(l.plate) ? { plate: l.plate, fleet_id: own.fleet } : any.get(l.plate); if (!car) { say(`${l.plate} is not on our car list. Add the car, then load this file again`); continue; }
      if (fleet && car.fleet_id !== fleet) { say(`${l.plate} is the other company\u2019s car, which you do not see. Somebody who sees both companies loads this file`); continue; }
      const at = atOf(l); if (Date.parse(at) > Date.now()) { say(`${l.day} ${l.time} has not come yet`); continue; }
      const twin = inBook(k, l.plate, l.day, l.amount); if (twin) { say(`a traffic fine of ${aed(l.amount)} on ${l.plate} for that day is already in the cost book, entered by ${sayWho(twin.entered_by)}. If this is another fine, record it by itself`); continue; }
      go.push({ ...l, car, at });
    }
    const years = Number((await costSetting(tq, 'proof_years', dubaiIso()))?.value) || 7;
    await tq(`INSERT INTO driver_ledger_receipt AS r (sha256, bytes, content_type, byte_len, uploaded_by, uploaded_ip, expires_on) VALUES ($1, $2, 'application/vnd.ms-excel', $3, $4, $5, ((now() AT TIME ZONE 'Asia/Dubai')::date + make_interval(years => $6::int))::date)
        ON CONFLICT (sha256) DO UPDATE SET expires_on = greatest(r.expires_on, EXCLUDED.expires_on)`, [sha, bytes, bytes.length, by, ip, years]);
    const [sheet] = held ? [{ id: held.id }] : await tq(`INSERT INTO fine_sheet (fleet_id, file_name, file_sha, receipt_sha, rows_read, rows_saved, refused, loaded_by, file_no, taken_at, printed_total, printed_count) VALUES ($1, $2, $3, $3, $4, $5, $6::jsonb, $7, $8, $9::timestamptz, $10::numeric, $11) RETURNING id`,
      [own.fleet, name, sha, K.lines.length, go.length, JSON.stringify(refused.map(({ row, why }) => ({ row, why }))), by, K.file_no, taken, K.printed, K.lines.length]);
    if (!held) await tq(`INSERT INTO fine_seen (sheet_id, fine_key, payable, amount, source) SELECT $1, x.k, x.p, x.a, x.s FROM unnest($2::text[], $3::boolean[], $4::numeric[], $5::text[]) AS x(k, p, a, s) ON CONFLICT DO NOTHING`,
      [sheet.id, K.lines.map((l) => bare(l.number)), K.lines.map((l) => l.payable), K.lines.map((l) => l.amount), K.lines.map((l) => l.source || null)]);
    if ((await broken()) > gaps && b.taken_sure !== true) no('This list and the ones before do not follow each other: a fine is gone on one and back on the next. Say when this list was downloaded.', { needs: 'taken_at', taken_at: taken });
    const gone = [...(await paidNow())].filter((x) => !paidBefore.has(x)); const [g] = gone.length ? await tq(`SELECT count(*)::int AS n, coalesce(sum(a), 0)::float AS total FROM (SELECT DISTINCT ON (fine_key) amount AS a FROM fine_seen WHERE fine_key = ANY($1::text[]) ORDER BY fine_key, sheet_id DESC) x`, [gone]) : [{ n: 0, total: 0 }];

    const had2 = await whoHadCars(tq, go.map((l) => ({ plate: l.car.plate, at: l.at }))); const plans = await plansOn(tq, go.map((l, i) => ({ person_id: namedBy(had2[i]), day: l.day }))); const rows = [];
    for (const [i, l] of go.entries()) {
      const w = words(had2[i]); const d = await driverOf(tq, w, null, null); const p = payerOf({ reason: l.reason, plan: plans[i] });
      const fid = await insert(tq, { authority: l.authority, number: l.number, car: l.car, at: l.at, why: l.reason, amount: l.amount, before: null, sha, none: null, w, d, sheet: sheet.id }, by, ip);
      rows.push({ id: dry ? null : fid, row: l.row, number: l.number, authority: l.authority, plate: l.car.plate, at: `${l.day} ${l.time}`, reason: l.reason, amount: l.amount, person_id: d.person, name: d.name, how: w.how, step_label: w.step_label, strength: w.strength, pays: p.pays === 'driver' && !d.person ? 'to name' : p.pays, rule_why: p.why });
    }
    const sum = (x) => Math.round(x.reduce((a, r) => a + r.amount, 0) * 100) / 100; const of = (v) => { const x = rows.filter((r) => r.pays === v); return { fines: x.length, total: sum(x) }; };
    const drv = of('driver'); const co = of('company'); const open = of('to name');
    return { ...head, sheet_id: dry ? null : Number(sheet.id), taken_at: taken, rows, refused, repeated, left: { fines: g.n, total: g.total }, driver: drv, company: co, unsure: open, total: sum(rows), checks: [
      K.agrees === false ? { ok: false, text: `The list says ${aed(K.printed)} to pay and its fines come to ${aed(K.to_pay)}. Every fine was read; the difference is in how the total is made up.` } : { ok: true, text: `Its ${some(K.lines.length, 'fine')} add up to the total printed on it, ${aed(K.to_pay)}.` }, ...own.lines,
      ...(repeated ? [{ ok: true, text: `${some(repeated, 'fine')} ${repeated === 1 ? 'was' : 'were'} recorded already and ${repeated === 1 ? 'is' : 'are'} not recorded twice.` }] : []),
      ...staysLine(stays),
      ...(g.n ? [{ ok: true, text: `${some(g.n, 'fine')} of ${aed(g.total)} left the list since the one before: paid.` }] : []),
      ...(refused.length ? [{ ok: false, text: `${some(refused.length, 'fine is', 'fines are')} not recorded, ${refused.length === 1 ? 'with its' : 'each with its'} reason.` }] : []),
      ...(open.fines ? [{ ok: false, text: `${some(open.fines, 'new fine has', 'new fines have')} no driver yet: a person names the driver on the list.` }] : []),
      ...(rows.length ? [{ ok: false, text: 'Nothing is charged until a second person approves.' }] : [])],
    sentence: `${own.name}: ${rows.length ? `${some(rows.length, 'new fine')}, ${aed(sum(rows))}. By the rule drivers pay ${drv.fines} and the company ${co.fines}${open.fines ? `; ${open.fines} ${open.fines === 1 ? 'has' : 'have'} no driver yet` : ''}.` : 'no new fine.'}` };
  };

  /* ── a whole list ──
     Three answers from one address, as the list of all cars has
     (api/car_routes.js): the columns to confirm; what each row would become, the
     ones nobody is named on first; and the save. A row that cannot go in is
     named with its reason and the others do. `drivers` holds what a person
     chose in the check, by row. */
  app.post('/api/fines/sheet', BODY, (req, res, next) => { let b; try { b = JSON.parse(String(req.query.about || '{}')); } catch { b = {}; } req.bytes = Buffer.isBuffer(req.body) ? req.body : null; req.body = b; next(); }, write(async (tq, b, by, { dry, fleet, ip, req }) => {
    const bytes = req.bytes; if (!bytes?.length) no('The file arrived empty. Choose a CSV or an Excel file.');
    const name = text(String(b.name || '').split(/[\\/]/).pop(), 'The file name', 200) || 'fines';
    const table = readTable(bytes, { sheet: b.sheet || null }); if (table.refused) no(table.refused.replace('Download the statement as', 'Save the list as'));
    const K = knownFile(table.rows); if (K) return loadList(tq, { K, b, by, ip, dry, fleet, name, bytes, rows: table.rows.length });
    const guess = proposeFines(table.rows); const file = { name, sheet: table.sheet, sheets: table.sheets, rows: table.rows.slice(guess.header + 1).filter((r) => r.some((c) => c != null && String(c).trim() !== '')).length, guess };
    if (!b.map) return { step: 'columns', file };
    const map = { ...guess, ...b.map, columns: { ...guess.columns, ...(b.map.columns || {}) } };
    const got = readFineRows(table.rows, map); if (got.refused) no(got.refused, { file, step: 'columns' });
    const given = AUTHORITIES.includes(b.authority) ? b.authority : null; const from = (v) => authorityOf(v) || given;
    if (!given && map.columns.authority == null) no('Choose who gave these fines.', { file, step: 'columns' });
    const none = text(b.no_proof_why, 'The reason there is no picture'); const sha = await pictured(tq, b.receipt_sha, dry);
    if (!dry && !sha && (!none || none.length < 3)) no('Add one picture or PDF of the list, or say in a few words why there is none. A driver can only be charged with it.');
    const cars = await tq(`SELECT plate, fleet_id FROM (${garagePlatesSql}) c WHERE ($1::text IS NULL OR fleet_id = $1)`, [fleet]); const k = await known(tq);
    const refused = []; const same2 = []; const stays = []; const go = []; const seen = new Map();
    for (const r of got.rows) {
      const say = (why) => refused.push({ row: r.row, number: r.number || null, plate: r.plate || null, why });
      if (r.bad.length) { say(r.bad.join('; ')); continue; }
      if (seen.has(bare(r.number))) { say(`fine ${r.number} is also on row ${seen.get(bare(r.number))}`); continue; } seen.set(bare(r.number), r.row);
      const have = k.byNumber.get(bare(r.number)); if (have) { same2.push({ row: r.row, number: r.number, by: sayWho(have.entered_by), on: have.on }); continue; }
      const c = carOfPlate(r.plate, cars); if (!c.car) { say(`${c.why}${fleet ? ' for your fleet' : ''}`); continue; }
      const at = `${r.day}T${r.time}:00+04:00`; if (Date.parse(at) > Date.now()) { say(`${r.day} ${r.time} has not come yet`); continue; }
      const x = k.out({ ...r, plate: c.car.plate, at, authority: from(r.authority) }); if (x) { stays.push(staysOut(r, x)); continue; }
      const twin = inBook(k, c.car.plate, r.day, r.amount); if (twin) { say(`a traffic fine of ${aed(r.amount)} on ${c.car.plate} for that day is already in the cost book, entered by ${sayWho(twin.entered_by)}. If this is another fine, record it by itself`); continue; }
      const authority = from(r.authority); if (!authority) { say('it does not say who gave it'); continue; }
      go.push({ ...r, car: c.car, note: c.note, at, authority });
    }
    const had2 = await whoHadCars(tq, go.map((r) => ({ plate: r.car.plate, at: r.at }))); const rows = []; const chosen = b.drivers && typeof b.drivers === 'object' ? b.drivers : {};
    let sheet = null;
    if (go.length) [sheet] = await tq(`INSERT INTO fine_sheet (fleet_id, file_name, file_sha, receipt_sha, no_proof_why, rows_read, rows_saved, refused, loaded_by) VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9) RETURNING id`, [[...new Set(go.map((r) => r.car.fleet_id))].length === 1 ? go[0].car.fleet_id : null, name, fingerprint(bytes), sha, sha ? null : none || 'not said yet', got.rows.length, go.length, JSON.stringify(refused.slice(0, 500)), by]);
    for (const [i, r] of go.entries()) {
      const w = words(had2[i]); const pick = chosen[r.row] || {}; let d;
      try { d = await driverOf(tq, w, pick.person_id, pick.why); } catch (e) { if (e instanceof Refusal) no(`Row ${r.row}: ${e.message}`, { row: r.row }); throw e; }
      const fid = await insert(tq, { authority: r.authority, number: r.number, car: r.car, at: r.at, why: r.reason, amount: r.amount, before: r.pay_before, sha, none: none || 'not said yet', w, d, sheet: sheet.id }, by, ip);
      rows.push({ id: dry ? null : fid, row: r.row, number: r.number, authority: r.authority, plate: r.car.plate, fleet_id: r.car.fleet_id, note: r.note, at: `${r.day} ${r.time}`, reason: r.reason, amount: r.amount, pay_before: r.pay_before, person_id: d.person, name: d.name, how: d.how, step_label: w.step_label, sure: w.sure, strength: w.strength, suggested: w.person_id ? { person_id: Number(w.person_id), name: w.name } : null, candidates: w.candidates });
    }
    if (!dry && !rows.length) clash(stays.length ? `Nothing was saved: ${same2.length ? `${some(same2.length, 'fine')} on it ${same2.length === 1 ? 'is' : 'are'} recorded already. ` : ''}${staysLine(stays)[0].text}` : same2.length ? `Every fine on it that can be read is recorded already: ${same2.length}. Nothing was saved.` : 'No row of it can be saved. The reasons are beside each row.', { refused, same: same2 });
    rows.sort((x, y) => (x.person_id ? 1 : 0) - (y.person_id ? 1 : 0) || x.row - y.row);
    const open = rows.filter((r) => !r.person_id).length; const total = Math.round(rows.reduce((a, r) => a + r.amount, 0) * 100) / 100;
    return { step: 'read', file, map, sheet_id: dry ? null : sheet ? Number(sheet.id) : null, read: got.rows.length, rows, same: same2, refused, unsure: open, total, checks: [
      { ok: !refused.length, text: refused.length ? `${some(refused.length, 'row is', 'rows are')} refused, each with its reason below. The other rows ${dry ? 'would go' : 'went'} in.` : 'Every row was understood.' },
      ...(same2.length ? [{ ok: true, text: `${some(same2.length, 'fine')} on it ${same2.length === 1 ? 'is' : 'are'} recorded already and ${same2.length === 1 ? 'is' : 'are'} not recorded twice.` }] : []), ...staysLine(stays),
      { ok: !open, text: open ? `${some(open, 'fine has', 'fines have')} no driver yet: ${open === 1 ? 'it stands' : 'they stand'} first. Choose now, or later on the list.` : 'Every fine has a driver.' },
      { ok: !!sha, text: sha ? 'One picture is kept for the whole list.' : 'There is no picture of the list yet, so no driver can be charged.' },
      { ok: false, text: 'None of it is a cost or a charge until a second person decides who pays.' }],
    sentence: `${some(rows.length, 'fine')}, ${aed(total)}, ${dry ? 'would be' : rows.length === 1 ? 'is' : 'are'} recorded from ${name}. ${rows.length - open} with a driver, ${open} without, ${same2.length} already recorded, ${refused.length} refused.` };
  }));

  const openFine = async (tq, v, fleet) => {
    const [f] = await tq(`SELECT f.*, f.amount::float AS amount, ${PICTURE} AS picture, to_char(f.at AT TIME ZONE 'Asia/Dubai', 'YYYY-MM-DD') AS on, to_char(f.at AT TIME ZONE 'Asia/Dubai', 'HH24:MI') AS hm FROM fine_notice f WHERE f.id = $1::bigint AND ($2::text IS NULL OR f.fleet_id = $2) FOR UPDATE`, [id(v, 'That fine'), fleet]);
    if (!f) missing('There is no such fine.'); if (f.withdrawn_by) clash(`Fine ${f.number} was taken out.`); return f;
  };
  app.post('/api/fines/driver', write(async (tq, b, by, { fleet, ip }) => {
    const f = await openFine(tq, b.id, fleet); if (f.decision) clash(`${sayWho(f.decided_by)} already decided who pays fine ${f.number}. Undo that cost first, then take the fine out and record it with the right driver.`);
    const p = await personOf(tq, b.person_id); if (Number(f.person_id) === p.id) clash(`${p.name} is already named on it.`);
    const why = reason(b.why, 'Say how you know who had the car.'); const [old] = f.person_id ? await tq(`SELECT full_name AS name FROM driver WHERE id = $1`, [f.person_id]) : [];
    await tq(`INSERT INTO fine_change (fine_id, fleet_id, kind, person_id, was_person_id, why, by_whom) VALUES ($1, $2, 'driver', $3, $4, $5, $6)`, [f.id, f.fleet_id, p.id, f.person_id, why, by]);
    await tq(`UPDATE fine_notice SET person_id = $2 WHERE id = $1`, [f.id, p.id]);
    await audit(tq, { by, ip, action: 'fine', person: p.id, why, payload: { id: Number(f.id), driver: true, was: f.person_id ? Number(f.person_id) : null } });
    return { id: Number(f.id), checks: [{ ok: true, text: `The bookings said: ${f.how}.` }, { ok: false, text: `Whoever names the driver does not decide that the driver pays: somebody else does.` }], sentence: `${p.name} is named on fine ${f.number}, ${f.plate} at ${f.hm} on ${f.on}${old ? `, and no longer ${old.name}` : ''}.` };
  }));

  app.post('/api/fines/picture', write(async (tq, b, by, { dry, fleet, ip }) => {
    const sha = await pictured(tq, b.receipt_sha, dry); if (!sha) no('Add the picture or the PDF.');
    const ids = blank(b.sheet_id) ? [id(b.id, 'That fine')] : (await tq(`SELECT f.id::text AS id FROM fine_notice f WHERE f.sheet_id = $1::bigint AND f.withdrawn_at IS NULL AND ($2::text IS NULL OR f.fleet_id = $2) AND ${PICTURE} IS NULL ORDER BY f.id`, [id(b.sheet_id, 'That list'), fleet])).map((r) => r.id);
    if (!ids.length) clash('Every fine of that list has a picture already.');
    const done = [];
    for (const x of ids) {
      const f = await openFine(tq, x, fleet); if (f.picture) clash(`Fine ${f.number} has a picture already. A wrong one is put right by taking the fine out and recording it again.`);
      await tq(`INSERT INTO fine_change (fine_id, fleet_id, kind, receipt_sha, why, by_whom) VALUES ($1, $2, 'picture', $3, $4, $5)`, [f.id, f.fleet_id, sha, text(b.why, 'The note'), by]); done.push(f.number);
    }
    await audit(tq, { by, ip, action: 'fine', why: 'a picture was added', payload: { fines: done.length, first: done[0], receipt: sha } });
    return { fines: done.length, sentence: done.length === 1 ? `The picture is kept with fine ${done[0]}. A driver can now be charged for it.` : `The picture is kept with ${done.length} fines of that list. A driver can now be charged for them.` };
  }));

  const decide = async (tq, b, by, { dry, fleet, ip }) => {
    const f = await openFine(tq, b.id, fleet); if (f.decision) clash(`${sayWho(f.decided_by)} already decided it.`);
    /* What was looked at is what is decided: `people` is the driver each fine
       showed, and another one may have been named in the meantime. */
    const shown = b.people && typeof b.people === 'object' ? b.people[String(f.id)] : undefined;
    if (shown !== undefined && Number(shown || 0) !== Number(f.person_id || 0)) clash(`Another driver was named on fine ${f.number} since you looked. Look at it again.`);
    f.receipt_sha = f.picture; if (f.receipt_sha) f.no_proof_why = null;
    const [put] = await tq(`SELECT by_whom, why FROM fine_change WHERE fine_id = $1 AND kind = 'driver' ORDER BY id DESC LIMIT 1`, [f.id]); const how = put ? `${sayWho(put.by_whom)} named the driver: ${put.why}` : f.person_why || f.how;
    let rule = null;
    if (b.decision === 'rule') { const [plan] = await plansOn(tq, [{ person_id: f.person_id, day: f.on }]); rule = payerOf({ reason: f.reason, plan }); }
    const says = rule ? rule.pays : b.decision; const driver = says === 'driver'; if (!driver && says !== 'company') no('Say who pays: the driver, or the company.');
    const why = rule && blank(b.why) ? rule.why : reason(b.why); let p = null;
    const limit = Number((await costSetting(tq, 'second_person_above', f.on))?.value) || 0;
    if (driver) {
      if (!f.person_id) no('No driver is named on this fine. Name the driver first, or let the company pay.');
      p = await personOf(tq, f.person_id);
      refuseOwn(no, by, f.entered_by, 'Someone other than the person who recorded the fine decides that a driver pays.'); if (put) refuseOwn(no, by, put.by_whom, 'Someone other than the person who named the driver decides that the driver pays.');
      if (!f.receipt_sha) no('A charge to a driver needs the picture of the notice, and this fine has none. Add the picture first, or let the company pay.');
      /* A fine typed straight on his account before there were files is the same
         money: the file would have charged him a second time. */
      const [typed] = b.another === true ? [] : await tq(`SELECT to_char(l.effective_on, 'YYYY-MM-DD') AS on, l.entered_by FROM driver_ledger_standing l WHERE l.person_id = $1 AND l.type_code = 'traffic_fine' AND l.amount = $2::numeric AND l.effective_on >= $3::date
          AND NOT EXISTS (SELECT 1 FROM cost_share c JOIN fine_notice n ON n.cost_entry_id = c.entry_id WHERE c.ledger_entry_id = l.id) ORDER BY l.effective_on LIMIT 1`, [p.id, f.amount, f.on]);
      if (typed) clash(`A traffic fine of ${aed(f.amount)} was already typed on ${p.name}\u2019s account on ${typed.on}, by ${sayWho(typed.entered_by)}. It may be this one. If it is another fine, decide this one by itself and say so.`, { needs: 'another' });
    } else if (f.sheet_id || f.amount > limit) refuseOwn(no, by, f.entered_by, f.sheet_id ? 'Someone other than the person who loaded the list decides who pays.' : `It is above ${aed(limit)}, so a second person decides it.`);
    /* A closed month takes nothing more: the fine goes into the first open one
       and says which month it belongs to, as every late cost does. */
    const shut = (await holdOpen(tq)).filter((x) => x.month === monthOf(f.on)); let book = f.on; let late = null;
    if (shut.length) { const closed = new Set((await closedMonths(tq)).map((x) => x.month)); let x = nextMonth(monthOf(f.on)); while (closed.has(x)) x = nextMonth(x); book = x; late = monthOf(f.on); }
    const needs = driver || f.amount > limit; const second = !notSecond(by, f.entered_by, 'own');
    const [e] = await tq(`INSERT INTO cost_entry (category, belongs_to, fleet_id, plate, bill_date, service_from, service_to, book_from, book_to, late_for, net, vat, gross, invoice_number, description, receipt_sha, no_proof_why, needs_second, second_why, entered_by, entered_ip)
        VALUES ('traffic_fine', 'car', $1, $2, $3::date, $3::date, $3::date, $4::date, $4::date, $5::date, $6::numeric, 0, $6::numeric, $7, $8, $9, $10, $11, $12, $13, $14) RETURNING id`,
    [f.fleet_id, f.plate, f.on, book, late, f.amount, f.number, `${f.authority}: ${f.reason}`, f.receipt_sha, f.no_proof_why, needs, driver ? 'A driver pays it.' : needs ? `It is above ${aed(limit)}.` : 'Decided on Fines.', f.entered_by, f.entered_ip]);
    await tq(`INSERT INTO cost_share (entry_id, fleet_id, bearer, amount, person_id, reason, decision, decided_by, decided_at, decision_why) VALUES ($1, $2, $3, $4::numeric, $5, $6, $7, $8, now(), $9)`,
      [e.id, f.fleet_id, driver ? 'driver' : 'company', f.amount, p?.id ?? null, driver ? how : null, driver ? 'charge' : 'company', by, why]);
    if (needs && second) await tq(`UPDATE cost_entry SET approved_by = $2, approved_at = now() WHERE id = $1`, [e.id, by]);
    let line = null;
    if (driver) {
      line = await accountLine(tq, { person: p, type: 'traffic_fine', amount: f.amount, on: dubaiIso(), by, ip, note: `Traffic fine ${f.number} on ${f.plate}, ${f.on}: ${why}`, ref: `cost:${e.id}`, sha: f.receipt_sha });
      await tq(`UPDATE cost_share SET ledger_entry_id = $2 WHERE entry_id = $1`, [e.id, line]);
    }
    await tq(`UPDATE fine_notice SET decision = $2, decided_by = $3, decided_at = now(), decision_why = $4, cost_entry_id = $5 WHERE id = $1`, [f.id, says, by, why, e.id]);
    await audit(tq, { by, ip, action: 'fine', person: p?.id ?? null, why, payload: { id: Number(f.id), decision: says, rule: !!rule, amount: f.amount, cost: Number(e.id) } });
    return { id: Number(f.id), cost_entry_id: dry ? null : Number(e.id), ledger_entry_id: dry ? null : line,
      sentence: driver ? `${p.name} pays ${aed(f.amount)}. It is one line on his account and no cost of the company. It comes off his pay with the next pay run, inside the limits.` : `The company pays ${aed(f.amount)}. It is a cost of ${f.plate}${late ? `, in ${monthName(monthOf(book))} because ${monthName(late)} is closed` : ` in ${monthName(monthOf(book))}`}.`, amount: f.amount, number: f.number, pays: says };
  };
  /* ONE OR MANY. `ids` are the fines ticked on the list, decided one way with one
     reason by one second person. Each is its own cost and its own line on a
     driver's account; one that cannot be decided is left with its reason, and
     the others go through. */
  app.post('/api/fines/decide', write(async (tq, b, by, ctx) => {
    await tq(`SELECT pg_advisory_xact_lock(hashtext('cost_book'))`);
    if (!Array.isArray(b.ids)) return decide(tq, b, by, ctx);
    const ids = [...new Set(b.ids.map((x) => id(x, 'That fine')))]; if (!ids.length) no('Tick the fines first.'); if (ids.length > 500) no('Decide at most 500 fines at once.');
    if (!['driver', 'company', 'rule'].includes(b.decision)) no('Say who pays: the driver, or the company.'); if (b.decision !== 'rule') reason(b.why);
    const done = []; const left = []; const number = new Map((await tq(`SELECT id::text AS id, number, plate FROM fine_notice WHERE id = ANY($1::bigint[]) AND ($2::text IS NULL OR fleet_id = $2)`, [ids, ctx.fleet])).map((r) => [r.id, r]));
    for (const x of ids) {
      await tq('SAVEPOINT one_fine');
      try { done.push(await decide(tq, { ...b, id: x }, by, ctx)); await tq('RELEASE SAVEPOINT one_fine'); } catch (e) {
        if (!(e instanceof Refusal) && e?.code !== 'P0001') throw e;
        await tq('ROLLBACK TO SAVEPOINT one_fine'); await tq('RELEASE SAVEPOINT one_fine'); left.push({ id: Number(x), number: number.get(x)?.number || null, plate: number.get(x)?.plate || null, why: e.message });
      }
    }
    if (!done.length) clash(`None of them can be decided so. ${left[0].why}`, { left });
    const total = Math.round(done.reduce((a, r) => a + r.amount, 0) * 100) / 100; const onDrivers = done.filter((x) => x.pays === 'driver'); const cents = (l) => Math.round(l.reduce((a, r) => a + r.amount, 0) * 100) / 100;
    return { done, left, total, driver: { fines: onDrivers.length, total: cents(onDrivers) }, company: { fines: done.length - onDrivers.length, total: Math.round((total - cents(onDrivers)) * 100) / 100 }, checks: left.map((l) => ({ ok: false, text: `Fine ${l.number || l.id}${l.plate ? `, ${l.plate}` : ''} stays open: ${l.why}` })),
      sentence: `${some(done.length, 'fine')}, ${aed(total)}, ${ctx.dry ? 'would be' : done.length === 1 ? 'is' : 'are'} decided: ${b.decision === 'rule' ? `drivers pay ${some(onDrivers.length, 'fine')}, ${aed(cents(onDrivers))}, and the company ${some(done.length - onDrivers.length, 'fine')}, ${aed(total - cents(onDrivers))}` : b.decision === 'driver' ? 'the driver named on each one pays' : 'the company pays'}.${left.length ? ` ${some(left.length, 'stays', 'stay')} open, with the reason.` : ''}` };
  }));

  app.post('/api/fines/withdraw', write(async (tq, b, by, { fleet, ip }) => {
    const [f] = await tq(`SELECT f.*, (e.id IS NOT NULL AND NOT (e.refused_by IS NOT NULL OR ${UNDONE('e')}) AND ${COUNTED('e')}) AS counts, EXISTS (SELECT 1 FROM fine_sheet s WHERE s.id = f.sheet_id AND s.file_no IS NOT NULL) AS official FROM fine_notice f LEFT JOIN cost_entry e ON e.id = f.cost_entry_id WHERE f.id = $1::bigint AND ($2::text IS NULL OR f.fleet_id = $2) FOR UPDATE OF f`, [id(b.id, 'That fine'), fleet]);
    if (!f) missing('There is no such fine.'); if (f.withdrawn_by) clash('That fine was already taken out.');
    if (f.counts) clash(`It was decided and is cost ${f.cost_entry_id} in the cost book. Undo that cost first: a driver who was charged gets it back.`);
    const why = reason(b.why, 'Say why it is taken out.');
    await tq(`UPDATE fine_notice SET withdrawn_by = $2, withdrawn_at = now(), withdrawn_why = $3 WHERE id = $1`, [f.id, by, why]);
    await audit(tq, { by, ip, action: 'fine', person: f.person_id ? Number(f.person_id) : null, why, payload: { id: Number(f.id), withdrawn: true } });
    return { id: Number(f.id), sentence: `Fine ${f.number} is taken out. It stays on the list, crossed out. ${f.official ? 'A list that still holds it does not bring it back.' : 'A list that says the same of it does not bring it back; one with another car, time or amount does.'} If it is owed after all, record it by itself.` };
  }));
}
