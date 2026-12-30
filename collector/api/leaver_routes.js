/* A DRIVER WHO LEAVES: the steps, who does each, and the last money.
   ─────────────────────────────────────────────────────────────────────────
   RUN (docs/RUN-PLAN.md); findings P22, P23, Pb7; sql/schema_v183.sql.

     GET  /api/leavers              everybody who leaves or left lately, with the
                                    steps, and those nobody started a list for
     GET  /api/leavers/one          one of them: the steps with what the app sees
     GET  /api/leavers/money        the last money, line by line            GATED
     POST /api/leavers/open         start the list: the last day and why
     POST /api/leavers/step         one step is done, not needed, or open again
     POST /api/leavers/undo         the list was started by mistake
     POST /api/leavers/money/prepare   keep the figure for a second person  GATED
     POST /api/leavers/money/answer    approve it, or turn it down          GATED
     POST /api/leavers/money/paid      what the bank did                    GATED
     POST /api/leavers/money/undo      take it back, with every line it wrote GATED

   WHAT WAS WRONG. Category could say that a driver who had left still drove,
   had a live account, a car and a debt. Nothing could be ticked, nobody owned a
   step, and the car was still named after it had been handed back (tried on a
   practice copy, 2026-12-28).

   THE LAST DAY IS THE ONE ON CATEGORY. Starting the list for a driver who is not
   marked there marks him in the same save, so pay, end of service and this page
   read one day. That is a change of category, so it needs who may make one, and
   signing in.

   THE APP SAYS WHAT IT SEES, A PERSON SAYS WHAT IS DONE. A car handed back is
   read from the handover. An account is closed on the platform's own site and
   ticked here with the day; if the platform still lists it as active two days
   later, the step says so beside the tick and never unticks it.

   Money is on an address of its own: the people who bring back the car and close
   the accounts do not see pay. */
import { dubaiIso } from '../src/util.js';
import { makeNetSplit } from './net_split.js';
import { payForms, personOf, audit, accountLine, no, shut, missing, clash, blank, text, reason, day, id, aed } from './pay_form.js';
import { payGate } from './pay_gate.js';
import { validateChange, CURRENT_CTE, CANCEL_REASONS, REASON_LABEL } from '../src/driver_category.js';
import { categoriserOf } from './driver_category_routes.js';
import { closedMonthRefusal, holdOpen, monthOf, monthName } from './period_lock.js';
import { standingMonths } from './service_cost.js';
import { readWork } from '../src/pay/work.js';
import { toAed as A } from '../src/pay/engine.js';
import { addDays, prevMonth } from '../src/pay/facts.js';
import { matchTolls } from '../src/toll_match.js';
import { lastPay } from './service_routes.js';
import { lastMoney, readSaid, sealOf, writeLastMoney, undoLastMoney, refOf, payPart } from './last_money.js';
import { cashHeld } from './cash_held.js';
import { takenWaiting } from './cash_taken.js';
import { refuseOwn } from './access/actor.js';

const D = (c) => `to_char(${c}, 'YYYY-MM-DD')`;
const DXB = (c) => D(`${c} AT TIME ZONE 'Asia/Dubai'`);
/** How long a driver who left without a list is asked about. */
export const LOOK_BACK_DAYS = 60;
/** End of service and the last pay are due this many days after the last day
    (the rule of src/pay/work.js says it; this is what the steps show before
    the money is asked for). */
const PAY_WITHIN = 14;
const low = (t) => `${t[0].toLowerCase()}${t.slice(1)}`;
export const PLATFORM = Object.freeze({ uber: 'Uber', bolt: 'Bolt', yango: 'Yango' });
/** Whose step it is, and who may say it is done. */
export const STEPS = Object.freeze({
  car: { label: 'The car is handed back', owner: 'OPS', whose: 'Operations', caps: ['garage.record', 'finding.own', 'drivers.categorise'], within: 1 },
  account: { label: 'The account is closed', owner: 'HRO', whose: 'HR', caps: ['drivers.categorise'], within: 2 },
  cash: { label: 'Cash is counted and handed in', owner: 'CLK', whose: 'Cash desk', caps: ['cash.record'], within: 3 },
  papers: { label: 'Papers and company things are returned', owner: 'HRO', whose: 'HR', caps: ['drivers.categorise', 'hr.import'], within: 7 },
  pay: { label: 'The last pay', owner: 'FIN', whose: 'Finance', caps: ['cost.record'], within: PAY_WITHIN },
  service: { label: 'End of service', owner: 'FIN', whose: 'Finance', caps: ['cost.record'], within: PAY_WITHIN },
});
const mayStep = (req, step) => { const fm = req?.fm; if (fm?.kind !== 'user') return true; const c = fm.access?.caps || []; return STEPS[step].caps.some((x) => c.includes(x)); };

/** Everybody who leaves: rows with their steps. The page, the To do list and the
    driver's own page of steps read this one answer. */
export async function readLeavers(q, { today, person = null }) {
  const people = await q(`WITH t AS (SELECT $1::date AS today), ${CURRENT_CTE},
      mine AS (SELECT DISTINCT ON (l.person_id) l.* FROM leaver l WHERE l.undone_at IS NULL ORDER BY l.person_id, l.id DESC)
    SELECT d.id::int AS person_id, d.full_name AS name, m.id::int AS leaver_id, ${D('m.last_day')} AS opened_day, m.why, m.note, m.opened_by, ${DXB('m.opened_at')} AS opened_on,
           ${D('canc.last_working_day')} AS last_day, cur.category, cur.cancel_reason, cur.note AS category_note, ${D('cur.cancelled_on')} AS cancelled_on, canc.person_id IS NOT NULL AS cancelled
      FROM driver d CROSS JOIN t LEFT JOIN canc ON canc.person_id = d.id LEFT JOIN cur ON cur.person_id = d.id LEFT JOIN mine m ON m.person_id = d.id
     WHERE ($2::bigint IS NULL OR d.id = $2) AND (m.id IS NOT NULL OR (canc.last_working_day IS NOT NULL AND ($2::bigint IS NOT NULL OR canc.last_working_day >= t.today - ${LOOK_BACK_DAYS})))
     ORDER BY coalesce(canc.last_working_day, m.last_day) DESC NULLS LAST, d.full_name`, [today, person]);
  if (!people.length) return [];
  const ids = people.map((p) => p.person_id); const lids = people.map((p) => p.leaver_id).filter(Boolean);
  const [accounts, cars, said, moneys, service, nets, fleets] = await Promise.all([
    q(`WITH latest AS (SELECT platform, max(observed_at) AS at FROM driver_platform_state WHERE platform IN ('uber', 'bolt', 'yango') GROUP BY 1)
       SELECT a.driver_id::int AS person_id, a.platform, a.external_id, s.state, ${DXB('s.observed_at')} AS seen, (s.state = 'active' AND s.observed_at > l.at - interval '2 days') AS live, ${DXB('l.at')} AS read_on
         FROM driver_platform_id a LEFT JOIN driver_platform_state s ON s.platform = a.platform AND s.driver_ext_id = a.external_id LEFT JOIN latest l ON l.platform = a.platform
        WHERE a.driver_id = ANY($1::bigint[]) AND a.detached_at IS NULL AND a.platform IN ('uber', 'bolt', 'yango') ORDER BY a.platform, a.external_id`, [ids]),
    /* The last handover of each car these drivers ever had: out while it names him. */
    q(`SELECT DISTINCT ON (h.car_id) h.id::int AS id, h.car_id::int AS car_id, h.plate, h.to_person::int AS to_person, h.from_person::int AS from_person, ${DXB('h.at')} AS day FROM car_handover h
        WHERE h.undone_at IS NULL AND h.car_id IN (SELECT car_id FROM car_handover WHERE (to_person = ANY($1::bigint[]) OR from_person = ANY($1::bigint[])) AND undone_at IS NULL) ORDER BY h.car_id, h.at DESC, h.id DESC`, [ids]),
    q(`SELECT DISTINCT ON (leaver_id, step, ref) leaver_id::int AS leaver_id, step, ref, state, ${D('on_day')} AS on_day, why, said_by, ${DXB('said_at')} AS said_on FROM leaver_step WHERE leaver_id = ANY($1::bigint[]) ORDER BY leaver_id, step, ref, id DESC`, [lids]),
    q(`SELECT DISTINCT ON (leaver_id) id::int AS id, leaver_id::int AS leaver_id, transfer::float AS transfer, still_owed::float AS still_owed, prepared_by, ${DXB('prepared_at')} AS prepared_on, approved_by, ${DXB('approved_at')} AS approved_on, ${D('paid_on')} AS paid_on, paid_ref, (worked_out->'said'->>'service_later') IS NOT NULL AS service_later
         FROM last_money WHERE leaver_id = ANY($1::bigint[]) AND refused_by IS NULL AND undone_by IS NULL ORDER BY leaver_id, id DESC`, [lids]),
    q(`SELECT DISTINCT ON (person_id) person_id::int AS person_id, ${D('last_day')} AS last_day, ${D('paid_on')} AS paid_on, approved_by FROM service_payment WHERE person_id = ANY($1::bigint[]) AND refused_by IS NULL AND undone_by IS NULL ORDER BY person_id, id DESC`, [ids]),
    q(`SELECT a.driver_id::int AS person_id, ${D('max(dd.day)')} AS last_trip FROM driver_platform_id a JOIN driver_day dd ON dd.driver_ext_id = a.external_id AND dd.completed > 0 WHERE a.driver_id = ANY($1::bigint[]) AND a.detached_at IS NULL AND dd.day <= $2::date GROUP BY 1`, [ids, today]),
    q(`SELECT DISTINCT ON (a.driver_id) a.driver_id::int AS person_id, dd.fleet_id, a.external_id FROM driver_platform_id a JOIN driver_day dd ON dd.driver_ext_id = a.external_id WHERE a.driver_id = ANY($1::bigint[]) AND a.detached_at IS NULL AND dd.fleet_id IS NOT NULL ORDER BY a.driver_id, dd.day DESC`, [ids]),
  ]);
  const by = (rows, k) => { const m = new Map(); for (const r of rows) m.set(r[k], [...(m.get(r[k]) || []), r]); return m; };
  const accOf = by(accounts, 'person_id'); const saidOf = new Map(said.map((s) => [`${s.leaver_id}|${s.step}|${s.ref}`, s])); const monOf = new Map(moneys.map((m) => [m.leaver_id, m])); const svcOf = new Map(service.map((s) => [s.person_id, s]));
  const tripOf = new Map(nets.map((n) => [n.person_id, n.last_trip])); const fleetOf = new Map(fleets.map((f) => [f.person_id, f]));
  return people.map((p) => {
    const last_day = p.last_day || p.opened_day; const m = monOf.get(p.leaver_id) || null; const svc = svcOf.get(p.person_id) || null; const backAgain = !!p.leaver_id && !p.cancelled;
    const out = cars.filter((c) => c.to_person === p.person_id); const given = cars.filter((c) => c.from_person === p.person_id && c.day >= addDays(last_day, -14));
    const steps = [];
    const step = (key, ref, label, auto, extra = {}) => {
      const s = saidOf.get(`${p.leaver_id}|${key}|${ref}`) || null; const x = STEPS[key];
      const state = s && s.state !== 'open' ? s.state : auto?.state || 'open';
      steps.push({ key, ref, label: label || x.label, whose: x.whose, owner: x.owner, state, on: s && s.state !== 'open' ? s.on_day || s.said_on : auto?.on || null, why: s && s.state !== 'done' ? s.why : s?.why || null, by: s && s.state !== 'open' ? s.said_by : auto?.state ? auto.by || null : null,
        read: !(s && s.state !== 'open') && !!auto?.state, due: addDays(last_day, x.within), late: state === 'open' && addDays(last_day, x.within) < today, sees: null, ...extra });
    };
    step('car', '', null, !out.length && given.length ? { state: 'done', on: given[0].day, by: 'the handover' } : null,
      { plate: out[0]?.plate || given[0]?.plate || null, handover: out[0]?.id || given[0]?.id || null, sees: out.length ? `${out.map((c) => c.plate).join(', ')} ${out.length === 1 ? 'was' : 'were'} given to this driver on ${out[0].day}, and no handover says it came back` : given.length ? `${given[0].plate} was handed back on ${given[0].day}` : 'No handover names this driver', still: out.length > 0 });
    for (const a of accOf.get(p.person_id) || []) {
      const s = saidOf.get(`${p.leaver_id}|account|${a.platform}:${a.external_id}`);
      step('account', `${a.platform}:${a.external_id}`, `The ${PLATFORM[a.platform]} account is closed`, null, { platform: a.platform, live: a.live === true,
        sees: a.state == null ? `${PLATFORM[a.platform]} has never listed the state of this account` : a.live ? `${PLATFORM[a.platform]} still lists it as active, read on ${a.seen}` : a.state === 'active' ? `Not on ${PLATFORM[a.platform]}\u2019s list since ${a.seen}` : `${PLATFORM[a.platform]} lists it as ${String(a.state).replace(/_/g, ' ')}, read on ${a.seen}`,
        still: a.live === true && s?.state === 'done' && s.on_day < a.seen });
    }
    step('cash', '', null, null); step('papers', '', null, null);
    const paid = m && m.approved_by && (m.paid_on || m.transfer === 0);
    step('pay', '', null, paid ? { state: 'done', on: m.paid_on || m.approved_on, by: m.approved_by } : null, { sees: !m ? null : paid ? 'In the last money' : m.approved_by ? 'Approved, and the payment is not recorded yet' : 'The last money waits for a second person' });
    step('service', '', null, svc?.approved_by && svc.last_day >= last_day ? { state: 'done', on: svc.paid_on, by: svc.approved_by } : null, { sees: svc && !svc.approved_by ? 'Recorded on End of service, and waits for a second person' : m?.service_later && paid ? 'Left for later in the last money. Pay it on End of service' : null });
    const open = steps.filter((s) => s.state === 'open'); const f = fleetOf.get(p.person_id);
    const last_trip = tripOf.get(p.person_id) || null;
    return { person_id: p.person_id, name: p.name || `driver ${p.person_id}`, ext_id: f?.external_id || (accOf.get(p.person_id) || [])[0]?.external_id || null, fleet_id: f?.fleet_id || null, leaver_id: p.leaver_id, last_day, why: p.why || p.cancel_reason, why_label: REASON_LABEL[p.why || p.cancel_reason] || p.why || p.cancel_reason, note: p.note || p.category_note || null, opened_by: p.opened_by, opened_on: p.opened_on,
      state: backAgain ? 'back' : !p.leaver_id ? 'not_started' : last_day > today ? (open.length ? 'leaving' : 'finished') : open.length ? 'open' : 'finished', last_trip, drove_after: !!last_trip && last_trip > last_day,
      steps, open: open.length, of: steps.length, late: open.filter((s) => s.late).length,
      money: m ? { id: m.id, state: m.paid_on ? 'paid' : m.approved_by ? (m.transfer === 0 ? 'paid' : 'approved') : 'waiting', prepared_on: m.prepared_on } : null };
  });
}

export function leaverRoutes(app, { q, wrap, tx, F, W }) {
  const { read, gated, write } = payForms({ q, wrap, tx, unique: { leaver_once_uq: 'The list for that last day is started already.', last_money_waiting_uq: 'A last money for this driver already waits for a second person. Turn it down first.' } });
  const today = () => dubaiIso(); const net = (tq) => makeNetSplit({ q: tq, F, W });
  const signedAs = (req) => (req?.fm?.kind === 'user' ? String(req.fm.user?.email || '').toLowerCase() : null);
  const one = async (tq, v, now) => { const pid = Number(id(v, 'That driver')); const [r] = await readLeavers(tq, { today: now, person: pid }); if (!r) missing('This driver is not marked as leaving.'); return r; };

  app.get('/api/leavers', read(async (req) => {
    const now = today(); const rows = await readLeavers(q, { today: now }); const fleet = blank(req.query.fleet) ? null : String(req.query.fleet).trim();
    return { today: now, look_back: LOOK_BACK_DAYS, rows: fleet ? rows.filter((r) => r.fleet_id === fleet) : rows, reasons: CANCEL_REASONS.map((code) => ({ code, label: REASON_LABEL[code] })), signed_in: !!signedAs(req) };
  }));

  app.get('/api/leavers/one', read(async (req) => {
    const now = today(); const r = await one(q, req.query.person, now);
    const c = (await cashHeld(q, { from: addDays(now, -29), to: now, today: now, person: r.person_id })).held.people.find((x) => Number(x.person_id) === r.person_id) || null;
    const said = r.leaver_id ? await q(`SELECT step, ref, state, ${D('on_day')} AS on_day, why, said_by, ${DXB('said_at')} AS said_on FROM leaver_step WHERE leaver_id = $1 ORDER BY id DESC LIMIT 100`, [r.leaver_id]) : [];
    return { today: now, ...r, cash_held: c ? c.fares_held : 0, cash_since: c?.start_basis === 'count' ? c.start_on : null, cash_taken: (await takenWaiting(q, { person: r.person_id })).get(r.person_id) || null, may: Object.fromEntries(Object.keys(STEPS).map((k) => [k, mayStep(req, k)])), history: said, gate: (await payGate(q, req)).shown };
  }));

  /* ── the list ──────────────────────────────────────────────────────── */
  app.post('/api/leavers/open', write(async (tq, b, by, { ip, req }) => {
    const p = await personOf(tq, b.person_id); const now = today(); const [have] = await readLeavers(tq, { today: now, person: p.id });
    if (have?.leaver_id && have.state !== 'back') clash(`The list for ${p.name} is started already, with ${have.last_day} as the last day.`);
    const marked = have && have.state !== 'back' ? have.last_day : null; const note = text(b.note, 'The note');
    if (marked && !blank(b.last_day) && b.last_day !== marked) no(`Category says the last day is ${marked}. Correct it there, and this list follows.`);
    const last = marked || day(b.last_day, 'The last day'); const why = marked && blank(b.why) ? have.why : String(b.why || '');
    if (!CANCEL_REASONS.includes(why)) no('Say why the driver leaves.');
    let wrote = '';
    if (!marked) {
      /* The one place a leaving is written, so pay and end of service read the
         same day: a change of category, by who may make one. */
      const who = categoriserOf(req); if (who.status) shut(who.status === 401 ? 'This also marks the driver as Cancelled on Category, and every change there records who made it. Sign in first.' : 'This also marks the driver as Cancelled on Category. HR, the Operations manager or the Owner can do that.');
      const v = validateChange({ person_id: p.id, category: 'cancelled', last_working_day: last, cancelled_on: blank(b.cancelled_on) ? last : b.cancelled_on, cancel_reason: why, effective_from: addDays(last, 1), note }, now); if (v.error) no(v.error);
      const [later] = await tq(`SELECT ${D('effective_from')} AS on FROM driver_category_change WHERE person_id = $1 AND effective_from > $2::date AND category <> 'cancelled' ORDER BY effective_from LIMIT 1`, [p.id, last]);
      if (later) no(`Category has another change for ${p.name} from ${later.on}, after that last day. Look at Category first.`);
      const r = v.row; await tq(`INSERT INTO driver_category_change (person_id, category, subcategory, effective_from, last_working_day, cancelled_on, cancel_reason, new_since, note, source, set_by) VALUES ($1, $2, $3, $4::date, $5::date, $6::date, $7, $8::date, $9, 'manual', $10)`, [p.id, r.category, r.subcategory, r.effective_from, r.last_working_day, r.cancelled_on, r.cancel_reason, r.new_since, r.note, who.by || by]);
      wrote = ` Category marks the driver as Cancelled from ${r.effective_from}.`;
    }
    const [row] = await tq(`INSERT INTO leaver (person_id, last_day, why, note, opened_by) VALUES ($1, $2::date, $3, $4, $5) RETURNING id::int AS id`, [p.id, last, why, note, by]);
    await audit(tq, { by, ip, action: 'leaver', person: p.id, why, payload: { id: row.id, last_day: last } });
    const [r] = await readLeavers(tq, { today: now, person: p.id });
    return { id: row.id, person_id: p.id, steps: r.steps.map((s) => ({ label: s.label, whose: s.whose, sees: s.sees, state: s.state })), sentence: `${p.name} leaves on ${last}: ${REASON_LABEL[why].toLowerCase()}. ${r.of} steps, ${r.open} of them open.${wrote}` };
  }));

  app.post('/api/leavers/step', write(async (tq, b, by, { ip, req }) => {
    const now = today(); const r = await one(tq, b.person_id, now); if (!r.leaver_id) clash('Start the list for this driver first.');
    const key = String(b.step || ''); if (!STEPS[key]) no('Say which step.'); const ref = blank(b.ref) ? '' : String(b.ref);
    const s = r.steps.find((x) => x.key === key && x.ref === ref); if (!s) no('That step is not on this driver\u2019s list.');
    if (!mayStep(req, key)) shut(`${STEPS[key].label}: that is for ${STEPS[key].whose} to say.`);
    if (!['done', 'not_needed', 'open'].includes(b.state)) no('Say whether the step is done, not needed, or open again.');
    /* The money's own steps close themselves when it is paid. */
    if (['pay', 'service'].includes(key) && b.state === 'done') no(key === 'pay' ? 'This step is done when the last money is approved and paid. If it was paid another way, say that it is not needed, and how.' : 'This step is done when end of service is approved, in the last money or on End of service. If it was paid another way, say that it is not needed, and how.');
    if (s.state === b.state) clash(`That step is ${b.state === 'done' ? 'done' : b.state === 'open' ? 'open' : 'marked as not needed'} already.`);
    if (b.state === 'open' && s.read) clash('The app reads this step from another page. Correct it there.');
    const on = b.state === 'done' ? day(blank(b.on) ? now : b.on, 'The day it was done') : null; if (on && on > now) no('That day is in the future.');
    const why = b.state === 'done' ? text(b.why, 'The note') : reason(b.why, b.state === 'open' ? 'Say why it is open again.' : 'Say why it is not needed.');
    await tq(`INSERT INTO leaver_step (leaver_id, step, ref, state, on_day, why, said_by) VALUES ($1, $2, $3, $4, $5::date, $6, $7)`, [r.leaver_id, key, ref, b.state, on, why, by]);
    await audit(tq, { by, ip, action: 'leaver', person: r.person_id, why: why || s.label, payload: { step: key, ref, state: b.state, on } });
    const [after] = await readLeavers(tq, { today: now, person: r.person_id });
    const warn = b.state === 'done' && ((key === 'car' && s.still) || (key === 'account' && s.live)) ? ` The app still sees something: ${s.sees}.` : '';
    return { person_id: r.person_id, open: after.open, sentence: `${r.name}: ${low(s.label)}, ${b.state === 'done' ? `done on ${on}` : b.state === 'open' ? 'open again' : 'not needed'}.${warn} ${after.open ? `${after.open} of ${after.of} steps are still open.` : 'Every step is closed.'}` };
  }));

  app.post('/api/leavers/undo', write(async (tq, b, by, { ip }) => {
    const now = today(); const r = await one(tq, b.person_id, now); if (!r.leaver_id) clash('No list is started for this driver.'); if (r.money) clash('The last money is prepared or paid. Take that back first.');
    const why = reason(b.why, 'Say why the list is taken back.');
    await tq(`UPDATE leaver SET undone_by = $2, undone_at = now(), undone_why = $3 WHERE id = $1`, [r.leaver_id, by, why]); await audit(tq, { by, ip, action: 'leaver', person: r.person_id, why, payload: { id: r.leaver_id, undone: true } });
    return { person_id: r.person_id, sentence: `The list for ${r.name} is taken back.${r.state === 'back' ? '' : ' Category still marks the driver as Cancelled: if the driver stays, set the category there.'}` };
  }));

  /* ── the last money ────────────────────────────────────────────────── */
  const work = async (tq, r, now, said) => {
    const w = await readWork(tq, { on: now < r.last_day ? r.last_day : now, also: [r.person_id] }); const me = w.people.find((x) => x.person_id === r.person_id);
    const [paid] = await tq(`SELECT ${D('paid_on')} AS on, approved_by FROM service_payment WHERE person_id = $1 AND refused_by IS NULL AND undone_by IS NULL AND last_day >= $2::date AND last_money_id IS NULL ORDER BY id DESC LIMIT 1`, [r.person_id, me?.joined || r.last_day]);
    const service = me ? lastPay({ ...me, left: me.left || r.last_day }, w.rules) : { missing: ['joined', 'basic_wage'] };
    const x = await lastMoney(tq, { person: r.person_id, name: r.name, last_day: r.last_day, today: now, netSplit: net(tq), service, service_paid: paid?.on || null, said });
    return { ...x, joined: me?.joined || null, basic: me?.basic ? me.basic.fils : null, pay_by: addDays(r.last_day, w.rules.pay_within_days) };
  };
  const inAed = (x) => ({ lines: x.lines.map(({ fils, app: was, ...l }) => ({ ...l, amount: A(fils), app: was == null ? null : A(was) })), blocks: x.blocks, known: x.known, net: A(x.net), why_not: x.why_not, owed: A(x.owed), off: A(x.off_total), kept: A(x.kept), transfer: A(x.transfer), still_owed: A(x.still_owed), cash_app: A(x.cash_app), joined: x.joined ?? null, basic: A(x.basic ?? null), pay_by: x.pay_by ?? null });
  const kept = (m) => m && ({ id: Number(m.id), state: m.undone_by ? 'taken back' : m.refused_by ? 'turned down' : !m.approved_by ? 'waiting' : m.paid_on || Number(m.transfer) === 0 ? 'paid' : 'approved', prepared_by: m.prepared_by, prepared_on: m.prepared_on, approved_by: m.approved_by, approved_on: m.approved_on, refused_by: m.refused_by, refused_why: m.refused_why, paid_on: m.paid_on, paid_ref: m.paid_ref, paid_by: m.paid_by, undone_by: m.undone_by, undone_why: m.undone_why, known_why: m.known_why, said: m.worked_out.said || {}, ...inAed(m.worked_out) });
  const moneyRows = (tq, lid) => tq(`SELECT m.*, ${DXB('m.prepared_at')} AS prepared_on, ${DXB('m.approved_at')} AS approved_on, ${D('m.paid_on')} AS paid_on FROM last_money m WHERE leaver_id = $1 ORDER BY id DESC`, [lid]);

  app.get('/api/leavers/money', gated(async (req) => {
    const now = today(); const r = await one(q, req.query.person, now); const rows = r.leaver_id ? await moneyRows(q, r.leaver_id) : [];
    const live = rows.find((m) => !m.refused_by && !m.undone_by) || null;
    /* A money that was approved is shown as it was approved. Anything else is
       worked out now, so the page never shows a figure that has moved. */
    const x = live?.approved_by ? null : await work(q, r, now, live?.worked_out.said || {});
    const moved = live && !live.approved_by && sealOf(x) !== sealOf(live.worked_out);
    return { today: now, person_id: r.person_id, name: r.name, last_day: r.last_day, now: x ? inAed(x) : null, current: kept(live), moved, before: rows.filter((m) => m !== live).map(kept), over: r.last_day <= now };
  }));

  const gate = (fn) => write(async (tq, b, by, o) => { if (o.fleet) no('The last money is one figure for the whole company. Choose every fleet.'); await tq(`SELECT pg_advisory_xact_lock(hashtext('pay_run'))`); await tq(`SELECT pg_advisory_xact_lock(hashtext('end_of_service'))`); return fn(tq, b, by, o); }, { gate: true });
  const summary = (x) => (x.transfer ? `${aed(A(x.transfer))} is to be paid to ${x.name}.` : x.still_owed ? `Nothing is paid out: ${x.name} still owes ${aed(A(x.still_owed))} after everything due is kept back, and it stays on the account.` : `Nothing is left to pay either way.`);

  app.post('/api/leavers/money/prepare', gate(async (tq, b, by, { ip }) => {
    const now = today(); const r = await one(tq, b.person_id, now); if (!r.leaver_id) clash('Start the list for this driver first.'); if (r.state === 'back') clash('Category says this driver is with the company again.');
    const said = readSaid(b, { last_day: r.last_day, today: now });
    const [have] = (await moneyRows(tq, r.leaver_id)).filter((m) => !m.refused_by && !m.undone_by);
    if (have) clash(have.approved_by ? 'The last money of this driver is approved already. Take it back first if it is wrong.' : 'A last money for this driver already waits for a second person. Turn it down first.');
    await matchTolls(tq, { since: prevMonth(monthOf(r.last_day)), person: r.person_id }); // as things stand now, like a pay run
    const x = await work(tq, r, now, said);
    if (x.blocks.length) no(`The last money is not complete. ${x.blocks[0].text}. ${x.blocks[0].whose}${x.blocks[0].key === 'service' ? ', or leave end of service for later and say why' : x.blocks[0].key === 'cash_taken' || x.blocks[0].whose.startsWith('Finance: type') ? '' : ', or type the pay that was agreed'}.`, { blocks: x.blocks });
    const kw = x.known.length ? reason(b.known_why, `${x.known[0].text}. Nobody here can clear that. Say why the driver is paid on what is known.`) : null;
    if (!x.owed && !x.off_total) no('Nothing is due and nothing is owed, so there is no last money to approve. Mark the two money steps as not needed, with the reason.');
    const [row] = await tq(`INSERT INTO last_money (leaver_id, person_id, last_day, worked_out, pay, service_amount, leave_days, leave_amount, tolls, deductions, advance, cash, kept, transfer, still_owed, known_why, prepared_by) VALUES ($1, $2, $3::date, $4::jsonb, $5::numeric, $6::numeric, $7::numeric, $8::numeric, $9::numeric, $10::numeric, $11::numeric, $12::numeric, $13::numeric, $14::numeric, $15::numeric, $16, $17) RETURNING id::int AS id`,
      [r.leaver_id, r.person_id, r.last_day, JSON.stringify(x), A(x.pay), A(x.service), Math.max(0, x.leave_days), A(x.leave), A(x.off.tolls), A(x.off.deductions.reduce((a, d) => a + d.take, 0)), A(x.off.advance), A(x.off.cash), A(x.kept), A(x.transfer), A(x.still_owed), kw, by]);
    await audit(tq, { by, ip, action: 'last_money', person: r.person_id, why: kw || 'prepared', payload: { id: row.id, transfer: A(x.transfer), kept: A(x.kept) } });
    return { id: row.id, ...inAed(x), checks: [now <= x.pay_by ? { ok: true, text: `Within the days the law gives: it is due by ${x.pay_by}.` } : { ok: false, text: `It was due by ${x.pay_by}.` }], sentence: `${summary(x)}${x.kept ? ` ${aed(A(x.kept))} is kept back for what the driver owes.` : ''} Nothing is written on the account until a second person approves it.` };
  }));

  const rowOf = async (tq, v) => { const [m] = await tq(`SELECT m.*, ${D('m.paid_on')} AS paid_on, d.full_name AS name FROM last_money m JOIN driver d ON d.id = m.person_id WHERE m.id = $1::bigint FOR UPDATE OF m`, [id(v, 'That last money')]); if (!m) missing('There is no such last money.'); if (m.undone_by) clash('That was already taken back.'); if (m.refused_by) clash('That was already turned down.'); return m; };
  const serviceOpen = async (tq, on) => { const c = (await standingMonths(tq)).find((m) => m.month === monthOf(on)); if (c) clash(`End of service for ${monthName(monthOf(on))} is recorded in the cost book already. Undo that month on End of service first, then record it again.`); };
  /* The end of service inside the last money is one row of End of service's own
     list, approved by the same second person: one record of what was paid. */
  const payService = async (tq, m, x, on, ref) => {
    if (!x.lines.some((l) => l.key === 'service' && l.state === 'known')) return;
    await serviceOpen(tq, on); const off = x.kept - Math.min(x.kept, payPart(x));
    await tq(`INSERT INTO service_payment (person_id, last_day, service_amount, leave_days, leave_amount, taken_off, taken_off_why, paid, paid_on, bank_ref, worked_out, entered_by, approved_by, approved_at, last_money_id) VALUES ($1, $2::date, $3::numeric, $4::numeric, $5::numeric, $6::numeric, $7, $8::numeric, $9::date, $10, $11::jsonb, $12, $13, now(), $14)`,
      [m.person_id, x.last_day, A(x.service), x.leave_days, A(x.leave), A(off), off ? 'What the driver owed, line by line in the last money' : null, A(x.service + x.leave - off), on, ref, JSON.stringify({ joined: x.joined, basic: A(x.basic) }), m.prepared_by, m.approved_by, m.id]);
  };

  app.post('/api/leavers/money/answer', gate(async (tq, b, by, { ip }) => {
    const m = await rowOf(tq, b.id); if (m.approved_by) clash('That was already approved.'); const now = today(); const person = { id: Number(m.person_id), name: m.name };
    if (b.answer === 'refuse') { const why = reason(b.why, 'Say why it is turned down.'); await tq(`UPDATE last_money SET refused_by = $2, refused_at = now(), refused_why = $3 WHERE id = $1`, [m.id, by, why]); await audit(tq, { by, ip, action: 'last_money', person: person.id, why, payload: { id: Number(m.id), answer: 'refused' } }); return { id: Number(m.id), sentence: 'Turned down. Nothing was written. It can be worked out again.' }; }
    if (b.answer !== 'approve') no('Say whether you approve it or not.'); refuseOwn(no, by, m.prepared_by, 'A second person must approve it: you prepared it yourself.');
    const r = await one(tq, m.person_id, now); const x = await work(tq, r, now, m.worked_out.said || {});
    if (sealOf(x) !== sealOf(m.worked_out)) clash(`The figures of ${m.name} moved since this was prepared. Turn it down and prepare it again.`);
    const w = await writeLastMoney(tq, { id: m.id, x, person, today: now, by, ip });
    await tq(`UPDATE last_money SET approved_by = $2, approved_at = now() WHERE id = $1`, [m.id, by]);
    /* A month it was paid without the tolls of: no later pay takes them, so a person says whose they are. */
    if (x.months.some((i) => i.took === false)) await matchTolls(tq, { since: x.months[0].month, person: person.id });
    if (!x.transfer) await payService(tq, { ...m, approved_by: by }, x, now, 'Kept back for what the driver owed. Nothing was transferred');
    await audit(tq, { by, ip, action: 'last_money', person: person.id, why: 'approved', payload: { id: Number(m.id), transfer: A(x.transfer), kept: A(x.kept), from_pay: A(w.from_pay) } });
    return { id: Number(m.id), sentence: `Approved. ${x.kept ? `${aed(A(x.kept))} is written off the account as kept back. ` : ''}${summary(x)}${x.transfer ? ' Record the payment here when the bank has made it.' : ''}` };
  }));

  app.post('/api/leavers/money/paid', gate(async (tq, b, by, { ip }) => {
    const m = await rowOf(tq, b.id); if (!m.approved_by) no('A second person approves it first.'); if (m.paid_on) clash(`The payment is recorded already, on ${m.paid_on}.`); const x = m.worked_out; if (!x.transfer) clash('Nothing was to be paid out.');
    const on = day(b.paid_on, 'The day it was paid'); const now = today(); if (on > now) no('That day is in the future. Record the payment on the day it is made.'); if (on < x.last_day) no(`The driver left on ${x.last_day}. This is paid on that day or after it.`);
    const ref = text(b.ref, 'The bank reference', 120); if (!ref) no('Type the bank\u2019s reference, or how it was paid, so it can be found again.');
    await holdOpen(tq); const closed = await closedMonthRefusal(tq, [on]); if (closed) clash(closed);
    const fromPay = payPart(x) - Math.min(x.kept, payPart(x));
    if (fromPay > 0) await accountLine(tq, { person: { id: Number(m.person_id), name: m.name }, type: 'pay_out', amount: A(fromPay), on, by, ip, note: `Last money, bank reference ${ref}`, ref: refOf(m.id), settles: 'bank' });
    await payService(tq, m, x, on, ref);
    await tq(`UPDATE last_money SET paid_on = $2::date, paid_ref = $3, paid_by = $4 WHERE id = $1`, [m.id, on, ref, by]);
    await audit(tq, { by, ip, action: 'last_money', person: Number(m.person_id), why: ref, payload: { id: Number(m.id), paid: A(x.transfer), on } });
    return { id: Number(m.id), sentence: `${aed(A(x.transfer))} was paid to ${m.name} on ${on}, reference ${ref}.` };
  }));

  app.post('/api/leavers/money/undo', gate(async (tq, b, by, { ip }) => {
    const m = await rowOf(tq, b.id); const why = reason(b.why, 'Say what was wrong. It is kept beside it.'); let n = 0;
    if (m.approved_by) {
      const lines = await undoLastMoney(tq, { id: m.id, person: m.person_id, by, ip, why }); n = lines.length;
      const [s] = await tq(`SELECT id, ${D('paid_on')} AS on FROM service_payment WHERE last_money_id = $1 AND undone_by IS NULL FOR UPDATE`, [m.id]);
      if (s) { await serviceOpen(tq, s.on); await holdOpen(tq); const closed = await closedMonthRefusal(tq, [s.on]); if (closed) clash(closed); await tq(`UPDATE service_payment SET undone_by = $2, undone_at = now(), undone_why = $3 WHERE id = $1`, [s.id, by, why]); }
    }
    await tq(`UPDATE last_money SET undone_by = $2, undone_at = now(), undone_why = $3 WHERE id = $1`, [m.id, by, why]);
    await audit(tq, { by, ip, action: 'last_money', person: Number(m.person_id), why, payload: { id: Number(m.id), undone: true, lines: n } });
    return { id: Number(m.id), sentence: `${m.name}\u2019s last money is taken back${n ? `, with the ${n} lines it wrote on the account. What the driver owed stands again` : ''}.${m.paid_on ? ' Money that already reached the driver has to be recorded again with the next one.' : ''}` };
  }));
}
