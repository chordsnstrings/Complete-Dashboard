/* WHAT PAY, COSTS AND THE MONTH PUT ON THE TO DO PAGE (RUN, docs/RUN-PLAN.md).

   Each of these stood on its own page and was found only by whoever opened it:
   a pay run nobody approved, drivers in an approved run whose payment was never
   recorded, a cost or an investor's amount that is in no total until a second
   person says yes, a driver's question past the day it was promised for, and a
   finished month that is still open. One line for each, for the role that does
   it, with a count and no name and no amount: the page behind it has both, for
   the people who may see them.

   Whether a month may be closed is not worked out here. That reads the whole
   Income Statement and takes seconds; Month close says it. */
import { closedMonths, monthName } from './period_lock.js';
import { FEE_COUNTS } from './investor.js';
import { PAY_WAITS } from './supplier_book.js';
import { linesOfQuestions } from './question_line.js';

const n = (c, one, many) => `${c} ${c === 1 ? one : many}`;
const s = (c) => (c === 1 ? 's' : '');
const back = (m) => { const d = new Date(`${m}T12:00:00Z`); d.setUTCMonth(d.getUTCMonth() - 1); return d.toISOString().slice(0, 10); };
const next = (m) => { const d = new Date(`${m}T12:00:00Z`); d.setUTCMonth(d.getUTCMonth() + 1); return d.toISOString().slice(0, 10); };
const DAY = (c) => `to_char(min(${c} AT TIME ZONE 'Asia/Dubai'), 'YYYY-MM-DD')`;

export async function todoItems(q, { today, fleet = null }) {
  const out = []; const last = back(`${today.slice(0, 7)}-01`);
  const put = (key, kind, text, count, owners, href, { due = null, oldest = null } = {}) => { if (count) out.push({ key, kind, text, count, owners, href, due, oldest }); };

  /* The pay run. A run is for the company, so it is not cut by fleet. */
  const runs = await q(`SELECT r.id, to_char(r.month, 'YYYY-MM-DD') AS month, r.approved_by IS NOT NULL AS approved, to_char(r.prepared_at AT TIME ZONE 'Asia/Dubai', 'YYYY-MM-DD') AS prepared, to_char(r.approved_at AT TIME ZONE 'Asia/Dubai', 'YYYY-MM-DD') AS on_day,
        count(p.id) FILTER (WHERE p.salary_entry_id IS NOT NULL AND p.paid_entry_id IS NULL AND p.transfer > 0)::int AS unpaid,
        count(p.id) FILTER (WHERE p.state = 'waiting' AND NOT p.left_out AND NOT EXISTS (SELECT 1 FROM pay_nothing_due z WHERE z.person_id = p.person_id AND z.month = r.month AND z.undone_at IS NULL)
          AND NOT EXISTS (SELECT 1 FROM driver_ledger_standing l WHERE l.person_id = p.person_id AND l.type_code = 'salary' AND l.effective_on BETWEEN r.month AND (r.month + interval '1 month - 1 day')::date))::int AS stuck
      FROM pay_run r LEFT JOIN pay_run_person p ON p.run_id = r.id WHERE r.dropped_by IS NULL AND r.month >= $1::date GROUP BY r.id ORDER BY r.id`, [back(back(last))]);
  const at = (r) => ['pay-run', r.month];
  for (const r of runs) {
    if (!r.approved) { put(`pay_run_approve_${r.month}`, 'waiting', `A pay run of ${monthName(r.month)} waits for a second person.`, 1, ['MGT'], at(r), { oldest: r.prepared }); continue; }
    put(`pay_run_unpaid_${r.id}`, 'waiting', `${n(r.unpaid, 'driver', 'drivers')} of the ${monthName(r.month)} pay run ${r.unpaid === 1 ? 'has' : 'have'} no payment recorded.`, r.unpaid, ['FIN'], at(r), { oldest: r.on_day });
  }
  /* One line for a month, from its last run: a driver who waited in two runs is one driver. */
  const byMonth = new Map(runs.filter((r) => r.approved).map((r) => [r.month, r]));
  for (const r of byMonth.values()) if (!runs.some((x) => x.month === r.month && !x.approved)) put(`pay_run_stuck_${r.month}`, 'waiting', `${n(r.stuck, 'driver', 'drivers')} left out of the ${monthName(r.month)} pay run still wait${s(r.stuck)} for a reason to be cleared.`, r.stuck, ['FIN'], at(r), { oldest: r.on_day });
  /* Only where the approved rules pay that month, and nobody was paid for it another way. */
  if (!runs.some((r) => r.month === last)) {
    const [v] = await q(`SELECT rules->>'first_paid_month' AS first FROM pay_rule_version WHERE approved_at IS NOT NULL AND refused_at IS NULL AND effective_month <= $1::date ORDER BY effective_month DESC, id DESC LIMIT 1`, [last]);
    const [paid] = v?.first && v.first <= last ? await q(`SELECT 1 AS x FROM driver_ledger_standing WHERE type_code = 'salary' AND effective_on BETWEEN $1::date AND ($1::date + interval '1 month - 1 day')::date LIMIT 1`, [last]) : [true];
    put(`pay_run_prepare_${last}`, 'waiting', `The pay run of ${monthName(last)} is not prepared yet.`, paid ? 0 : 1, ['FIN'], ['pay-run', last], { oldest: next(last) });
  }

  /* What is in no total until a second person says yes. */
  const wait = async (key, sql, text, href, params = []) => { const [r] = await q(sql, params); put(key, 'waiting', text(r.c), r.c, ['MGT'], href, { oldest: r.oldest }); };
  await wait('cost_approve', `SELECT count(*)::int AS c, ${DAY('entered_at')} AS oldest FROM cost_entry WHERE needs_second AND approved_by IS NULL AND refused_by IS NULL AND ($1::text IS NULL OR fleet_id = $1)`, (c) => `${n(c, 'cost waits', 'costs wait')} for a second person, and ${c === 1 ? 'is' : 'are'} in no total until then.`, ['record-cost'], [fleet]);
  await wait('supplier_approve', `SELECT count(*)::int AS c, ${DAY('p.entered_at')} AS oldest FROM supplier_payment p WHERE ${PAY_WAITS('p')}`, (c) => `${n(c, 'supplier payment waits', 'supplier payments wait')} for a second person.`, ['suppliers']);
  await wait('investor_approve', `SELECT count(*)::int AS c, ${DAY('set_at')} AS oldest FROM investor_fee WHERE refused_by IS NULL AND NOT (${FEE_COUNTS})`, (c) => `${n(c, 'investor amount waits', 'investor amounts wait')} for a second person.`, ['driver-category']);
  await wait('service_approve', `SELECT count(*)::int AS c, ${DAY('entered_at')} AS oldest FROM service_payment WHERE approved_by IS NULL AND refused_by IS NULL AND undone_by IS NULL AND last_money_id IS NULL`, (c) => `${n(c, 'end of service payment waits', 'end of service payments wait')} for a second person.`, ['end-of-service']);
  await wait('contract_approve', `SELECT count(*)::int AS c, ${DAY('entered_at')} AS oldest FROM pay_person_term WHERE approved_by IS NULL AND refused_by IS NULL`, (c) => `${n(c, 'driver’s pay term waits', 'drivers’ pay terms wait')} for a second person.`, ['contracts']);
  await wait('rules_approve', `SELECT count(*)::int AS c, ${DAY('prepared_at')} AS oldest FROM pay_rule_version WHERE approved_by IS NULL AND refused_by IS NULL`, (c) => `${n(c, 'change', 'changes')} to the pay rules ${c === 1 ? 'waits' : 'wait'} for a second person.`, ['pay-rules']);

  /* Drivers' questions, by the day the driver was told: of the last person it was
     passed on to. */
  const [d] = await q(`SELECT count(*) FILTER (WHERE by_day < $1::date)::int AS late, count(*) FILTER (WHERE by_day >= $1::date)::int AS open, to_char(min(by_day), 'YYYY-MM-DD') AS first, to_char(min(by_day) FILTER (WHERE by_day >= $1::date), 'YYYY-MM-DD') AS next
      FROM (SELECT coalesce((SELECT p.answer_by FROM driver_question_pass p WHERE p.question_id = x.id ORDER BY p.id DESC LIMIT 1), x.answer_by) AS by_day FROM driver_question x WHERE x.answered_at IS NULL) y`, [today]);
  put('question_late', 'late', `${n(d.late, 'driver’s question is', 'drivers’ questions are')} past the day the driver was given.`, d.late, ['FIN'], ['driver-questions'], { due: d.first, oldest: d.first });
  put('question_open', 'waiting', `${n(d.open, 'driver’s question waits', 'drivers’ questions wait')} for an answer.`, d.open, ['FIN'], ['driver-questions'], { due: d.next, oldest: d.next });
  const said = await q(`SELECT id::int AS id, person_id::int AS person_id, about, line_key, to_char(month, 'YYYY-MM-DD') AS month, to_char(answered_at AT TIME ZONE 'Asia/Dubai', 'YYYY-MM-DD') AS on_day FROM driver_question WHERE outcome = 'will_correct' ORDER BY id DESC LIMIT 200`);
  const lines = said.length ? await linesOfQuestions(q, said) : new Map();
  const still = said.filter((r) => { const l = lines.get(r.id)?.line; return l && !l.corrected_by; });
  put('question_correct', 'late', `${n(still.length, 'driver was', 'drivers were')} told a line would be corrected, and it still stands.`, still.length, ['FIN'], ['driver-questions'], { oldest: still.map((r) => r.on_day).sort()[0] || null });

  /* The month. Before the first close ever, only the month that just ended. */
  const [ask] = await q(`SELECT to_char(month, 'YYYY-MM-DD') AS month, to_char(asked_at AT TIME ZONE 'Asia/Dubai', 'YYYY-MM-DD') AS on_day FROM period_close_ask WHERE ended_at IS NULL ORDER BY month LIMIT 1`);
  if (ask) put('month_approve', 'waiting', `${monthName(ask.month)} waits for a second person to close it.`, 1, ['FIN', 'OWN'], ['month-close', ask.month], { oldest: ask.on_day });
  const shut = (await closedMonths(q)).map((c) => c.month).sort(); const open = []; for (let m = shut.length ? next(shut.at(-1)) : last; m <= last; m = next(m)) if (!shut.includes(m) && m !== ask?.month) open.push(m);
  put('month_open', 'waiting', open.length === 1 ? `${monthName(open[0])} is over and not closed yet.` : `${open.length} months are over and not closed yet, the first is ${monthName(open[0] || last)}.`, open.length, ['FIN'], ['month-close', open[0] || null], { oldest: open[0] ? next(open[0]) : null });
  return out;
}
