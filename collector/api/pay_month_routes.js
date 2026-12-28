/* NOTHING IS DUE THIS MONTH: said for one driver or for many at once.
   ─────────────────────────────────────────────────────────────────────────
   RUN (docs/RUN-PLAN.md), finding M20; sql/schema_v190.sql, pay_nothing_due.

     GET  /api/pay/nothing-due?month=   who drove in the month and has no pay
                                        recorded, and who was said to be due
                                        nothing
     POST /api/pay/nothing-due          { month, people: [person ids], why }
     POST /api/pay/nothing-due/undo     { ids, why }

   WHAT WAS WRONG. A month closes when pay is in for every driver who completed a
   booking. Fourteen drivers marked Cancelled and ten without a category had a trip
   or two in November on a practice copy, nothing was owed to them, a salary of 0
   is refused ("must be a positive magnitude") and the check could not be left.
   The month could not be closed without typing pay that was not paid.

   WHAT THIS SAYS is that nothing is due, by a named person, with the reason. It is
   no line on anybody's account and no figure. The cost book stops waiting for
   them (api/cost_statement.js payEntries), the pay run leaves them out, and the
   last money of a driver who left takes it as the answer for that month. Who drove
   is the rule of the cost book itself, DROVE_SQL, so the names here are the count
   there.

   No pay is on these addresses, so they are not behind the pay switch
   (api/pay_gate.js): a month can be closed before pay by driver is shown. */
import { dubaiIso } from '../src/util.js';
import { payForms, audit, no, missing, clash, blank, reason, aMonth, id } from './pay_form.js';
import { DROVE_SQL, PAID_SQL } from './cost_statement.js';
import { investorDays, INVESTOR_CHANGES } from './investor.js';
import { closedMonthRefusal, holdOpen, monthOf, monthEnd, monthName } from './period_lock.js';
import { prevMonth } from '../src/pay/facts.js';
import { CURRENT_CTE, CATEGORY_LABEL, SUBCATEGORY_LABEL } from '../src/driver_category.js';

const people = (n) => `${n} ${n === 1 ? 'driver' : 'drivers'}`;
const D = (c) => `to_char(${c}, 'YYYY-MM-DD')`;

/** Who drove in the month, is no investor, has no pay recorded, and nobody said
    that nothing is due. `person_id` is null for an account nobody is matched to:
    it can only be matched, on Same person. */
export async function unpaidOf(q, { month, today }) {
  const to = monthEnd(month) < today ? monthEnd(month) : today; const investors = investorDays(await q(INVESTOR_CHANGES, [to])).everyDay(month, to);
  return q(`WITH t AS (SELECT $4::date AS today), ${CURRENT_CTE}, drove AS (${DROVE_SQL}), paid AS (${PAID_SQL})
    SELECT CASE WHEN d.who LIKE 'a:%' THEN NULL ELSE d.who::bigint::int END AS person_id, coalesce(dr.full_name, 'An account nobody is matched to') AS name, d.trips, ${D('d.last_trip')} AS last_trip, cur.category, cur.subcategory,
           (SELECT external_id FROM driver_platform_id p WHERE p.driver_id::text = d.who AND p.detached_at IS NULL ORDER BY p.platform = 'uber' DESC LIMIT 1) AS ext_id
      FROM drove d LEFT JOIN driver dr ON dr.id::text = d.who LEFT JOIN cur ON cur.person_id::text = d.who
     WHERE d.who NOT IN (SELECT who FROM paid) AND d.who NOT IN (SELECT person_id::text FROM pay_nothing_due WHERE month = $1::date AND undone_at IS NULL)
     ORDER BY d.trips, name`, [month, to, investors, today]);
}

export function payMonthRoutes(app, { q, wrap, tx }) {
  const { read, write } = payForms({ q, wrap, tx, unique: { pay_nothing_due_uq: 'That was already said for one of these drivers.' } });
  const today = () => dubaiIso();
  const saidOf = (tq, month) => tq(`SELECT n.id::int AS id, n.person_id::int AS person_id, d.full_name AS name, n.why, n.said_by AS by, to_char(n.said_at AT TIME ZONE 'Asia/Dubai', 'YYYY-MM-DD') AS on FROM pay_nothing_due n JOIN driver d ON d.id = n.person_id WHERE n.month = $1::date AND n.undone_at IS NULL ORDER BY d.full_name`, [month]);

  app.get('/api/pay/nothing-due', read(async (req) => {
    const now = today(); const month = blank(req.query.month) ? prevMonth(monthOf(now)) : aMonth(req.query.month);
    return { month, month_name: monthName(month), today: now, over: monthEnd(month) < now, closed: await closedMonthRefusal(q, [month]), people: (await unpaidOf(q, { month, today: now })).map((p) => ({ ...p, category_label: p.category ? SUBCATEGORY_LABEL[p.subcategory] || CATEGORY_LABEL[p.category] : null })), said: await saidOf(q, month) };
  }));

  app.post('/api/pay/nothing-due', write(async (tq, b, by, { ip, fleet }) => {
    if (fleet) no('A month is closed for the whole company. Choose every fleet.');
    const month = aMonth(b.month); const now = today(); if (month > now) no(`${monthName(month)} has not started.`);
    const ids = [...new Set((Array.isArray(b.people) ? b.people : []).map((x) => Number(id(x, 'That driver'))))]; if (!ids.length) no('Choose at least one driver.');
    const why = reason(b.why, 'Say why nothing is due. It is kept with your name.');
    await holdOpen(tq); const shut = await closedMonthRefusal(tq, [month]); if (shut) clash(shut);
    const names = new Map((await tq(`SELECT id::int AS id, full_name AS name FROM driver WHERE id = ANY($1::bigint[])`, [ids])).map((r) => [r.id, r.name])); if (names.size !== ids.length) missing('One of them is not a driver we know.');
    const [have] = await tq(`SELECT d.full_name AS name FROM driver_ledger_standing l JOIN driver d ON d.id = l.person_id WHERE l.type_code = 'salary' AND l.person_id = ANY($1::bigint[]) AND l.effective_on BETWEEN $2::date AND $3::date LIMIT 1`, [ids, month, monthEnd(month)]);
    if (have) clash(`${have.name} has pay recorded for ${monthName(month)}. Undo that first if it is wrong.`);
    const [said] = (await saidOf(tq, month)).filter((s) => ids.includes(s.person_id)); if (said) clash(`Somebody already said that nothing is due to ${said.name}.`);
    await tq(`INSERT INTO pay_nothing_due (month, person_id, why, said_by) SELECT $1::date, x, $3, $4 FROM unnest($2::bigint[]) AS x`, [month, ids, why, by]);
    await audit(tq, { by, ip, action: 'pay_nothing_due', why, payload: { month, people: ids } });
    const left = await unpaidOf(tq, { month, today: now });
    return { month, drivers: ids.length, left: left.length, sentence: `Nothing is due to ${ids.length === 1 ? names.get(ids[0]) : people(ids.length)} for ${monthName(month)}. ${left.length ? `${people(left.length)} who drove ${left.length === 1 ? 'has' : 'have'} no pay recorded yet.` : 'Pay is now in, or not due, for everybody who drove.'}` };
  }));

  app.post('/api/pay/nothing-due/undo', write(async (tq, b, by, { ip }) => {
    const ids = [...new Set((Array.isArray(b.ids) ? b.ids : [b.id]).map((x) => Number(id(x, 'That line'))))]; const why = reason(b.why, 'Say why it is taken back.');
    const rows = await tq(`SELECT n.id, ${D('n.month')} AS month, d.full_name AS name FROM pay_nothing_due n JOIN driver d ON d.id = n.person_id WHERE n.id = ANY($1::bigint[]) AND n.undone_at IS NULL FOR UPDATE OF n`, [ids]); if (rows.length !== ids.length || !rows.length) missing('One of them was already taken back.');
    await holdOpen(tq); const shut = await closedMonthRefusal(tq, [...new Set(rows.map((r) => r.month))]); if (shut) clash(shut);
    await tq(`UPDATE pay_nothing_due SET undone_by = $2, undone_at = now(), undone_why = $3 WHERE id = ANY($1::bigint[])`, [ids, by, why]);
    await audit(tq, { by, ip, action: 'pay_nothing_due', why, payload: { undone: ids } });
    return { drivers: rows.length, sentence: `Taken back for ${rows.length === 1 ? rows[0].name : people(rows.length)}. Their pay for ${monthName(rows[0].month)} is asked for again.` };
  }));
}
