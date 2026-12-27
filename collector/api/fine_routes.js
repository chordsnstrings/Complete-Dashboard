/* TRAFFIC FINES: the notice, the driver who had the car, and who pays.
   ─────────────────────────────────────────────────────────────────────────
   docs/COMPANY-SYSTEM-PLAN.md 4.3, 4.5; sql/schema_v164.sql fine_notice.

     GET  /api/fines            open, decided and withdrawn fines
     GET  /api/fines/who        who had this car at this minute, and how we know
     POST /api/fines            the notice as it came
     POST /api/fines/decide     a named person says who pays
     POST /api/fines/withdraw   entered by mistake, or cancelled by the police

   A FINE IS ONE COST, WRITTEN ONCE, when somebody has decided. The company
   pays: a cost of the car. The driver pays: the same cost with him as its
   bearer, so none of it is the company's, and one line on his account, which
   the pay run takes off (api/pay_run_routes.js). Until then it is a thing
   missing from the month (api/cost_statement.js openFines). */
import { dubaiIso } from '../src/util.js';
import { normPlate } from '../src/config.js';
import { garageCarsSql } from './garage_sql.js';
import { fleetNames, costSetting, sayWho, COUNTED, UNDONE } from './cost_statement.js';
import { closedMonths, holdOpen, monthOf, monthName, nextMonth } from './period_lock.js';
import { payForms, personOf, audit, accountLine, no, missing, clash, blank, text, reason, day, id, money, aed, same } from './pay_form.js';
import { whoHadCar } from '../src/toll_match.js';
import { TOLL_STEPS } from './salik_routes.js';

export const AUTHORITIES = Object.freeze(['Dubai Police', 'RTA', 'Abu Dhabi Police', 'Sharjah Police', 'Other']);
const SURE = { strong: 'The app is sure.', suggested: 'Likely. A person confirms it.', choose: 'More than one driver is possible. A person chooses.', nobody: 'The app cannot say.' };

export function fineRoutes(app, { q, wrap, tx }) {
  const { fleetOf, read, write } = payForms({ q, wrap, tx, unique: { fine_notice_uq: 'That fine number is already recorded.' } });
  const carOf = async (tq, v, fleet) => {
    const plate = normPlate(String(v || '')); if (!plate) no('Type the car\u2019s plate.');
    const [c] = await tq(`SELECT plate, fleet_id FROM (${garageCarsSql}) c WHERE plate = $1 AND ($2::text IS NULL OR fleet_id = $2)`, [plate, fleet]);
    if (!c) missing(`${plate} is not on our car list${fleet ? ' for your fleet' : ''}. Check the plate.`); return c;
  };
  const moment = (d, t) => { const on = day(d, 'The date of the fine'); const hm = String(t || '').trim(); if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(hm)) no('Type the time of the fine, like 14:22. The driver is found by the minute.'); return { on, hm, at: `${on}T${hm}:00+04:00` }; };
  const had = async (tq, plate, at) => { const w = await whoHadCar(tq, { plate, at }); return { ...w, step_label: TOLL_STEPS[w.step] || null, sure: SURE[w.strength], candidates: (w.candidates || []).filter((c) => c.person_id).map((c) => ({ person_id: Number(c.person_id), name: c.name })) }; };

  app.get('/api/fines/who', read(async (req) => {
    const c = await carOf(q, req.query.plate, fleetOf(req)); const m = moment(req.query.day, req.query.time);
    if (Date.parse(m.at) > Date.now()) no('That moment has not come yet. Check the date and the time.');
    return { plate: c.plate, fleet_id: c.fleet_id, day: m.on, time: m.hm, ...(await had(q, c.plate, m.at)) };
  }));

  app.get('/api/fines', read(async (req) => {
    const fleet = fleetOf(req); const nameOf = await fleetNames(q); const today = dubaiIso();
    const rows = await q(`SELECT f.id::int AS id, f.authority, f.number, f.fleet_id, f.plate, to_char(f.at AT TIME ZONE 'Asia/Dubai', 'YYYY-MM-DD HH24:MI') AS at, f.reason, f.amount::float AS amount, to_char(f.pay_before, 'YYYY-MM-DD') AS pay_before, (f.receipt_sha IS NOT NULL) AS has_proof, f.no_proof_why,
          f.person_id::int AS person_id, d.full_name AS name, (SELECT min(x.external_id) FROM driver_platform_id x WHERE x.driver_id = f.person_id AND x.detached_at IS NULL) AS ext_id, f.step, f.strength, f.how, f.person_why, f.entered_by, to_char(f.entered_at AT TIME ZONE 'Asia/Dubai', 'YYYY-MM-DD') AS entered_on,
          f.decision, f.decided_by, to_char(f.decided_at AT TIME ZONE 'Asia/Dubai', 'YYYY-MM-DD') AS decided_on, f.decision_why, f.cost_entry_id::int AS cost_entry_id, f.withdrawn_by, f.withdrawn_why,
          (e.id IS NOT NULL AND (e.refused_by IS NOT NULL OR ${UNDONE('e')})) AS cost_undone FROM fine_notice f LEFT JOIN driver d ON d.id = f.person_id LEFT JOIN cost_entry e ON e.id = f.cost_entry_id
         WHERE ($1::text IS NULL OR f.fleet_id = $1) ORDER BY f.decision IS NOT NULL OR f.withdrawn_at IS NOT NULL, f.pay_before NULLS LAST, f.at DESC LIMIT 500`, [fleet]);
    const out = rows.map((r) => ({ ...r, fleet_name: nameOf(r.fleet_id), step_label: TOLL_STEPS[r.step] || null, state: r.withdrawn_by ? 'withdrawn' : r.cost_undone ? 'undone' : r.decision === 'driver' ? 'driver pays' : r.decision === 'company' ? 'company pays' : 'open',
      late: !r.withdrawn_by && !r.decision && r.pay_before && r.pay_before < today }));
    const open = out.filter((r) => r.state === 'open'); const sum = (l) => Math.round(l.reduce((a, r) => a + r.amount, 0) * 100) / 100;
    return { today, rows: out, authorities: AUTHORITIES, totals: { open: open.length, open_amount: sum(open), late: open.filter((r) => r.late).length, driver: sum(out.filter((r) => r.state === 'driver pays')), company: sum(out.filter((r) => r.state === 'company pays')) } };
  }));

  app.post('/api/fines', write(async (tq, b, by, { dry, fleet, ip }) => {
    const authority = AUTHORITIES.includes(b.authority) ? b.authority : no('Choose who gave the fine.');
    const number = text(b.number, 'The fine number', 60); if (!number || !/[A-Za-z0-9]/.test(number)) no('Type the fine number: the same fine can then only be recorded once.');
    const c = await carOf(tq, b.plate, fleet); const m = moment(b.day, b.time); if (Date.parse(m.at) > Date.now()) no('That moment has not come yet. Check the date and the time.');
    const amount = money(b.amount, 'The fine'); const why = reason(b.reason, 'Say what the fine is for, as it is written on it.');
    const before = blank(b.pay_before) ? null : day(b.pay_before, 'The day to pay before'); if (before && before < m.on) no('The day to pay before is earlier than the fine itself.');
    const sha = blank(b.receipt_sha) ? null : String(b.receipt_sha).trim(); const none = text(b.no_proof_why, 'The reason there is no picture');
    if (!sha && (!none || none.length < 3)) no('Add a picture of the notice, or say in a few words why there is none. A driver can only be charged with the picture.');
    if (sha) {
      const [r] = await tq(`SELECT 1 AS x FROM driver_ledger_receipt WHERE sha256 = $1`, [sha]); if (!r) no('The picture did not arrive. Add it again.');
      const years = Number((await costSetting(tq, 'proof_years', dubaiIso()))?.value) || 7;
      if (!dry) await tq(`UPDATE driver_ledger_receipt SET expires_on = greatest(expires_on, ((now() AT TIME ZONE 'Asia/Dubai')::date + make_interval(years => $2::int))::date) WHERE sha256 = $1`, [sha, years]);
    }
    await tq(`SELECT pg_advisory_xact_lock(hashtext('fine_notice'))`);
    const [dup] = await tq(`SELECT entered_by, to_char(entered_at AT TIME ZONE 'Asia/Dubai', 'YYYY-MM-DD') AS on FROM fine_notice WHERE withdrawn_at IS NULL AND regexp_replace(lower(number), '[^a-z0-9]', '', 'g') = regexp_replace(lower($1), '[^a-z0-9]', '', 'g')`, [number]);
    if (dup) clash(`Fine ${number} is already recorded, by ${sayWho(dup.entered_by)} on ${dup.on}.`);
    /* The same fine typed in the cost book before this page existed. */
    const [book] = await tq(`SELECT e.id, e.entered_by FROM cost_entry e WHERE e.category = 'traffic_fine' AND e.plate = $1 AND e.bill_date BETWEEN $2::date - 1 AND $2::date + 1 AND e.gross = $3::numeric AND e.reverses_id IS NULL AND e.refused_by IS NULL AND NOT ${UNDONE('e')}
        AND NOT EXISTS (SELECT 1 FROM fine_notice f WHERE f.cost_entry_id = e.id) LIMIT 1`, [c.plate, m.on, amount]);
    if (book && b.another !== true) clash(`A traffic fine of ${aed(amount)} on ${c.plate} for that day is already in the cost book, entered by ${sayWho(book.entered_by)}. If this is another fine, say so and save again.`, { needs: 'another' });
    const w = await had(tq, c.plate, m.at); const who = blank(b.person_id) ? null : await personOf(tq, b.person_id);
    const chosen = who?.id ?? (w.strength === 'strong' ? Number(w.person_id) : null); const differs = who && Number(w.person_id) !== who.id;
    const said = text(b.person_why, 'How you know'); if (differs && (!said || said.length < 3)) no(`${w.person_id ? `The bookings say ${w.name}` : 'The bookings do not name a driver'}. Say how you know it was ${who.name}.`);
    const [row] = await tq(`INSERT INTO fine_notice (authority, number, fleet_id, plate, at, reason, amount, pay_before, receipt_sha, no_proof_why, person_id, step, strength, how, person_why, entered_by, entered_ip)
        VALUES ($1, $2, $3, $4, $5::timestamptz, $6, $7::numeric, $8::date, $9, $10, $11, $12, $13, $14, $15, $16, $17) RETURNING id`, [authority, number, c.fleet_id, c.plate, m.at, why, amount, before, sha, sha ? null : none, chosen, w.step, w.strength, w.how, differs ? said : null, by, ip]);
    await audit(tq, { by, ip, action: 'fine', person: chosen, why, payload: { number, plate: c.plate, amount, step: w.step } });
    const name = who?.name || (chosen ? w.name : null);
    return { id: dry ? null : Number(row.id), who: w, person_id: chosen, name, checks: [{ ok: !!chosen, text: chosen ? `${name} had the car: ${differs ? said : w.how}` : `Nobody is named yet. ${w.how}` }, { ok: !!sha, text: sha ? 'The picture of the notice is kept with it.' : 'There is no picture, so no driver can be charged for it.' }, { ok: false, text: 'It is no cost and no charge until a named person decides who pays.' }],
      sentence: `Fine ${number}, ${aed(amount)}, on ${c.plate} at ${m.hm} on ${m.on}.${name ? ` ${name} had the car.` : ' Nobody is named as the driver yet.'}` };
  }));

  app.post('/api/fines/decide', write(async (tq, b, by, { dry, fleet, ip }) => {
    await tq(`SELECT pg_advisory_xact_lock(hashtext('cost_book'))`);
    const [f] = await tq(`SELECT f.*, f.amount::float AS amount, to_char(f.at AT TIME ZONE 'Asia/Dubai', 'YYYY-MM-DD') AS on FROM fine_notice f WHERE f.id = $1::bigint AND ($2::text IS NULL OR f.fleet_id = $2) FOR UPDATE`, [id(b.id, 'That fine'), fleet]);
    if (!f) missing('There is no such fine.'); if (f.withdrawn_by) clash('That fine was taken out.'); if (f.decision) clash(`${sayWho(f.decided_by)} already decided it.`);
    const driver = b.decision === 'driver'; if (!driver && b.decision !== 'company') no('Say who pays: the driver, or the company.');
    const why = reason(b.why); let p = null;
    const limit = Number((await costSetting(tq, 'second_person_above', f.on))?.value) || 0;
    if (driver) {
      if (!f.person_id) no('No driver is named on this fine. Take it out and record it again with the driver, or let the company pay.');
      p = await personOf(tq, f.person_id);
      if (same(by, f.entered_by)) no('Someone other than the person who recorded the fine decides that a driver pays.');
      if (!f.receipt_sha) no('A charge to a driver needs the picture of the notice, and this fine has none. Take it out and record it again with the picture, or let the company pay.');
    } else if (same(by, f.entered_by) && f.amount > limit) no(`It is above ${aed(limit)}, so a second person decides it.`);
    /* A closed month takes nothing more: the fine goes into the first open one
       and says which month it belongs to, as every late cost does. */
    const shut = (await holdOpen(tq)).filter((x) => x.month === monthOf(f.on)); let book = f.on; let late = null;
    if (shut.length) { const closed = new Set((await closedMonths(tq)).map((x) => x.month)); let x = nextMonth(monthOf(f.on)); while (closed.has(x)) x = nextMonth(x); book = x; late = monthOf(f.on); }
    const needs = driver || f.amount > limit; const second = !same(by, f.entered_by);
    const [e] = await tq(`INSERT INTO cost_entry (category, belongs_to, fleet_id, plate, bill_date, service_from, service_to, book_from, book_to, late_for, net, vat, gross, invoice_number, description, receipt_sha, no_proof_why, needs_second, second_why, entered_by, entered_ip)
        VALUES ('traffic_fine', 'car', $1, $2, $3::date, $3::date, $3::date, $4::date, $4::date, $5::date, $6::numeric, 0, $6::numeric, $7, $8, $9, $10, $11, $12, $13, $14) RETURNING id`,
    [f.fleet_id, f.plate, f.on, book, late, f.amount, f.number, `${f.authority}: ${f.reason}`, f.receipt_sha, f.no_proof_why, needs, driver ? 'A driver pays it.' : needs ? `It is above ${aed(limit)}.` : 'Decided on Fines.', f.entered_by, f.entered_ip]);
    await tq(`INSERT INTO cost_share (entry_id, fleet_id, bearer, amount, person_id, reason, decision, decided_by, decided_at, decision_why) VALUES ($1, $2, $3, $4::numeric, $5, $6, $7, $8, now(), $9)`,
      [e.id, f.fleet_id, driver ? 'driver' : 'company', f.amount, p?.id ?? null, driver ? f.how : null, driver ? 'charge' : 'company', by, why]);
    if (needs && second) await tq(`UPDATE cost_entry SET approved_by = $2, approved_at = now() WHERE id = $1`, [e.id, by]);
    let line = null;
    if (driver) {
      line = await accountLine(tq, { person: p, type: 'traffic_fine', amount: f.amount, on: dubaiIso(), by, ip, note: `Traffic fine ${f.number} on ${f.plate}, ${f.on}: ${why}`, ref: `cost:${e.id}`, sha: f.receipt_sha });
      await tq(`UPDATE cost_share SET ledger_entry_id = $2 WHERE entry_id = $1`, [e.id, line]);
    }
    await tq(`UPDATE fine_notice SET decision = $2, decided_by = $3, decided_at = now(), decision_why = $4, cost_entry_id = $5 WHERE id = $1`, [f.id, b.decision, by, why, e.id]);
    await audit(tq, { by, ip, action: 'fine', person: p?.id ?? null, why, payload: { id: Number(f.id), decision: b.decision, amount: f.amount, cost: Number(e.id) } });
    return { id: Number(f.id), cost_entry_id: dry ? null : Number(e.id), ledger_entry_id: dry ? null : line,
      sentence: driver ? `${p.name} pays ${aed(f.amount)}. It is one line on his account and no cost of the company. It comes off his pay with the next pay run, inside the limits.` : `The company pays ${aed(f.amount)}. It is a cost of ${f.plate}${late ? `, in ${monthName(monthOf(book))} because ${monthName(late)} is closed` : ` in ${monthName(monthOf(book))}`}.` };
  }));

  app.post('/api/fines/withdraw', write(async (tq, b, by, { fleet, ip }) => {
    const [f] = await tq(`SELECT f.*, (e.id IS NOT NULL AND NOT (e.refused_by IS NOT NULL OR ${UNDONE('e')}) AND ${COUNTED('e')}) AS counts FROM fine_notice f LEFT JOIN cost_entry e ON e.id = f.cost_entry_id WHERE f.id = $1::bigint AND ($2::text IS NULL OR f.fleet_id = $2) FOR UPDATE OF f`, [id(b.id, 'That fine'), fleet]);
    if (!f) missing('There is no such fine.'); if (f.withdrawn_by) clash('That fine was already taken out.');
    if (f.counts) clash(`It was decided and is cost ${f.cost_entry_id} in the cost book. Undo that cost first: a driver who was charged gets it back.`);
    const why = reason(b.why, 'Say why it is taken out.');
    await tq(`UPDATE fine_notice SET withdrawn_by = $2, withdrawn_at = now(), withdrawn_why = $3 WHERE id = $1`, [f.id, by, why]);
    await audit(tq, { by, ip, action: 'fine', person: f.person_id ? Number(f.person_id) : null, why, payload: { id: Number(f.id), withdrawn: true } });
    return { id: Number(f.id), sentence: `Fine ${f.number} is taken out. It stays on the list, crossed out, and its number can be recorded again.` };
  }));
}
