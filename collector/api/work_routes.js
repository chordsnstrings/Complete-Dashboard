/* CONTRACTS, THE RULES OF LEAVE AND END OF SERVICE, AND LEAVE DAYS LEFT.
   ─────────────────────────────────────────────────────────────────────────
   docs/MASTER-PLAN.md Stage 10; sql/schema_v179.sql; the sums are
   src/pay/service.js and the reading is src/pay/work.js. End of service in
   money is api/service_routes.js, the bank's file api/bank_file_routes.js.

     GET  /api/pay/contracts            what is on file for each driver and what
                                        is missing                       GATED
     POST /api/pay/contract             one fact of his: joining date, basic
                                        wage, leave he had left, worker number,
                                        bank account
     POST /api/pay/contract/company     the company's own line in the bank file
     POST /api/pay/contract/answer      a second person approves it or not, one
                                        line or all the ticked ones at once
     GET  /api/pay/work-rules           the law's numbers, dated, with where each
                                        was read. Names nobody
     POST /api/pay/work-rules/propose   another number from a day
     POST /api/pay/work-rules/answer    a second person
     POST /api/pay/work-rules/confirm   the company's adviser confirmed them
     GET  /api/pay/leave/days           days earned, taken and left      GATED

   A NUMBER OF HIS IS NEVER REPEATED. An account and a worker number arrive
   once, are sealed (api/access/crypto.js) and leave as their last four: not in
   the answer, not in a refusal, not in the audit trail, not in a log. A note
   that holds one is refused, because a note is shown whole. */
import { dubaiIso } from '../src/util.js';
import { fleetNames } from './cost_statement.js';
import { payForms, personOf, audit, no, missing, clash, blank, text, reason, day, id, money, aed, same, LONG_NUMBER } from './pay_form.js';
import { bankGate, BANK_WHY, BANK_WHEN } from './pay_gate.js';
import { seal, codeHmac } from './access/crypto.js';
import { ruleVersions } from '../src/pay/facts.js';
import { versionFor, CHOICES, choiceOf } from '../src/pay/rules.js';
import { readWork, workRules, needWords, RULE_WORDS } from '../src/pay/work.js';
import { leaveOn, NEEDS } from '../src/pay/service.js';
import { tidyNumber, ibanProblem, routeProblem, workerProblem, sameBank, lastFour } from '../src/pay/iban.js';
import { toAed } from '../src/pay/engine.js';
import { refuseOwn } from './access/actor.js';
import { COMPLETED_SQL } from './income_sql.js';

export const FACTS = Object.freeze({
  joined: 'The day he joined', basic_wage: 'Basic wage a month', leave_left: 'Leave days he had left on a day', unpaid_before: 'Days without pay before leave was recorded here', worker_no: 'Worker number', bank_account: 'Bank account',
});
const NUMBERS = ['worker_no', 'bank_account'];
/* The same number typed for two people is seen by this and by nothing else. */
export const printOf = (kind, v) => codeHmac(tidyNumber(v), { userId: 0, purpose: `work:${kind}` });
const noNumbers = (note) => { if (note && LONG_NUMBER.test(note)) no('The note holds a long number. Type a number in its own box only: a note is shown whole to everybody who can open the page.'); return note; };
const lower1 = (s) => s[0].toLowerCase() + s.slice(1);
const plain = (n) => Number(n).toLocaleString('en-US', { maximumFractionDigits: 2 });

export function workRoutes(app, { q, wrap, tx }) {
  const { read, gated, write } = payForms({ q, wrap, tx });
  const today = () => dubaiIso();
  const valueOf = (f) => (f.kind === 'joined' ? f.day : f.kind === 'basic_wage' ? `${aed(f.amount)} a month, from ${f.day}` : f.kind === 'leave_left' ? `${plain(f.amount)} days left at the end of ${f.day}` : f.kind === 'unpaid_before' ? `${plain(f.amount)} days, up to ${f.day}`
    : `ends in ${f.last4}${f.route_code ? `, bank code ${f.route_code}` : ''}`);
  const shown = (f, name) => ({ id: f.id, person_id: Number(f.person_id), name, kind: f.kind, label: FACTS[f.kind], value: valueOf(f), note: f.note, entered_by: f.entered_by, entered_on: f.entered_on, approved_by: f.approved_by, approved_on: f.approved_on, refused_by: f.refused_by, refused_why: f.refused_why, state: f.refused_by ? 'turned down' : f.approved_by ? 'agreed' : 'waiting' });
  const companyRows = async (rq) => (await rq(`SELECT id::int AS id, employer_no, route_code, reference, note, entered_by, to_char(entered_at AT TIME ZONE 'Asia/Dubai', 'YYYY-MM-DD') AS entered_on, approved_by, refused_by, refused_why FROM bank_file_company ORDER BY id DESC`)).map((r) => ({ ...r, state: r.refused_by ? 'turned down' : r.approved_by ? 'agreed' : 'waiting' }));

  /* ── what is on file ───────────────────────────────────────────────── */
  app.get('/api/pay/contracts', gated(async (req) => {
    const now = today(); const bank = await bankGate(q, req); const nameOf = await fleetNames(q); const w = await readWork(q, { on: now });
    const need = (p) => p.missing.filter((c) => (!p.left || !NUMBERS.includes(c)) && (bank.shown || !NUMBERS.includes(c)));
    const people = w.people.map((p) => ({ person_id: p.person_id, name: p.name, ext_id: p.ext_id, fleet_name: p.fleet_id ? nameOf(p.fleet_id) : null, hotel: p.hotel, left: p.left, joined: p.joined, basic_wage: p.basic ? toAed(p.basic.fils) : null, basic_from: p.basic?.from || null, basic_since: p.basic?.since || null,
      leave_left: p.opening, needs_leave_left: !!p.joined && p.joined < w.rules.record_from, unpaid_before: p.before, worker_no: bank.shown && p.worker_no ? p.worker_no.last4 : null, bank_account: bank.shown && p.bank ? { last4: p.bank.last4, route_code: p.bank.route_code } : null,
      missing: need(p), missing_words: needWords(need(p), p), paid_to: p.came_back ? p.paid_to : null, waiting: p.waiting.filter((f) => bank.shown || !NUMBERS.includes(f.kind)).length }));
    const waiting = w.people.flatMap((p) => p.waiting.filter((f) => bank.shown || !NUMBERS.includes(f.kind)).map((f) => ({ ...shown(f, p.name), ext_id: p.ext_id })));
    const one = blank(req.query.person) ? null : w.people.find((p) => String(p.person_id) === String(req.query.person));
    const company = bank.shown ? await companyRows(q) : [];
    const [sheet] = await q(`SELECT id::int AS id, rows_held AS drivers, entered_by, to_char(entered_at AT TIME ZONE 'Asia/Dubai', 'YYYY-MM-DD') AS entered_on FROM driver_sheet WHERE approved_by IS NULL AND refused_by IS NULL`);
    return { today: now, sheet_waiting: sheet || null, record_from: w.rules.record_from, people, waiting, kinds: Object.entries(FACTS).map(([code, label]) => ({ code, label, number: NUMBERS.includes(code) })), bank_shown: bank.shown, bank_why: bank.shown ? null : BANK_WHY, bank_when: bank.shown ? null : BANK_WHEN,
      history: one ? one.history.filter((f) => bank.shown || !NUMBERS.includes(f.kind)).map((f) => shown(f, one.name)) : null,
      company: company.find((c) => c.state === 'agreed') || null, company_waiting: company.filter((c) => c.state === 'waiting') };
  }));

  /* ── one fact of one driver ────────────────────────────────────────── */
  const lockWork = (tq, person) => tq(`SELECT pg_advisory_xact_lock(hashtext('work:' || $1::text))`, [person]);
  app.post('/api/pay/contract', write(async (tq, b, by, { dry, ip, req }) => {
    const p = await personOf(tq, b.person_id); if (!Object.hasOwn(FACTS, b.kind)) no('Choose what you are recording.');
    const kind = b.kind; const now = today(); const label = FACTS[kind];
    if (NUMBERS.includes(kind)) { const g = await bankGate(tq, req); if (!g.shown) no(`${g.why} ${g.opens_when}`); }
    const note = noNumbers(reason(b.note, 'Say where it is written, such as his contract or his labor card.'));
    await lockWork(tq, p.id);
    const w = await readWork(tq, { on: now, also: [p.id] }); const me = w.people.find((x) => x.person_id === p.id); const checks = [];
    const row = { from: null, amount: null, sealed: null, last4: null, print: null, route: null };
    if (NUMBERS.includes(kind)) {
      row.from = now;
      const wrong = kind === 'worker_no' ? workerProblem(b.number) : ibanProblem(b.number) || routeProblem(b.route_code);
      if (wrong) no(`${wrong[0].toUpperCase()}${wrong.slice(1)}. Nothing was kept.`);
      row.sealed = seal(tidyNumber(b.number)); row.last4 = lastFour(b.number); row.print = printOf(kind, b.number); row.route = kind === 'bank_account' ? tidyNumber(b.route_code) : null;
      const [other] = await tq(`SELECT d.full_name AS name FROM work_fact f JOIN driver d ON d.id = f.person_id WHERE f.kind = $1 AND f.print = $2 AND f.person_id <> $3 AND f.refused_by IS NULL
          AND f.id = (SELECT max(x.id) FROM work_fact x WHERE x.person_id = f.person_id AND x.kind = f.kind AND x.refused_by IS NULL) LIMIT 1`, [kind, row.print, p.id]);
      if (other && kind === 'worker_no') clash(`That worker number is already ${other.name}\u2019s. One of the two is wrong.`);
      if (other && b.same_account !== true) clash(`That account is already ${other.name}\u2019s. Two drivers paid into one account is rare, and it is how a wage goes to the wrong man.`, { same_account: true });
      if (kind === 'bank_account') {
        checks.push({ ok: true, text: 'The account\u2019s check digits are right.' });
        checks.push(sameBank(row.route, b.number) ? { ok: true, text: 'The bank code and the account are of the same bank.' } : { ok: false, text: 'The bank code is of another bank than the account. That can be right for a payroll card.' });
      } else checks.push({ ok: true, text: 'No other driver has this number.' });
      const have = kind === 'worker_no' ? me.worker_no : me.bank; const [old] = have ? await tq(`SELECT print, route_code FROM work_fact WHERE id = $1`, [have.id]) : [];
      if (old && old.print === row.print && (old.route_code || null) === row.route) clash('That is what is on file already.');
    } else {
      row.from = day(b.from_day, kind === 'joined' ? 'The day he joined' : 'The day');
      if (kind !== 'basic_wage' && row.from > now) no('That day has not come yet.');
      if (row.from < '1990-01-01') no('That day is too long ago. Check the year.');
      if (kind === 'joined') {
        if (me.joined === row.from) clash('That is what is on file already.');
        if (me.paid_to && row.from <= me.paid_to) no(`He was paid his end of service up to ${me.paid_to}. ${me.came_back ? 'Type the day he came back, which is after it.' : 'A joining date before that would count those years again. Undo the payment first if it is wrong.'}`);
        /* A later joining date takes away what had built up, with nobody paid:
           right for a mistake, wrong for a man who left and came back. */
        if (me.joined && row.from > me.joined) checks.push({ ok: false, text: `Everything he earned from ${me.joined} to ${row.from} stops counting. That is right when the first day was typed wrong. If he left and came back, record what he was paid first, on End of service.` });
        const [t] = await tq(`SELECT to_char(min((t.requested_at AT TIME ZONE 'Asia/Dubai')::date), 'YYYY-MM-DD') AS first FROM trip t JOIN driver_platform_id x ON x.platform = t.platform AND x.external_id = t.driver_ext_id AND x.detached_at IS NULL WHERE x.driver_id = $1 AND ${COMPLETED_SQL('t.status')} AND t.platform <> 'fms'`, [p.id]);
        checks.push(!t.first ? { ok: true, text: 'We hold no trip of his to compare it with.' } : t.first < row.from ? { ok: false, text: `He completed a trip on ${t.first}, before that day.` } : { ok: true, text: `His first trip we hold is on ${t.first}, not before it.` });
      } else if (kind === 'basic_wage') {
        if (me.hotel) no(`${p.name} is on the hotel plan. His basic wage is his basic salary on Pay rules, and it is not typed twice.`);
        row.amount = money(b.amount, 'The basic wage'); if (row.amount > 100000) no('That is more than AED 100,000 a month. Check the amount.');
        checks.push({ ok: true, text: `A day of it is ${aed(row.amount / w.rules.month_days)}, a ${w.rules.month_days === 30 ? 'thirtieth' : `part in ${w.rules.month_days}`} of the month.` });
      } else {
        if (!me.joined) no('Record the day he joined first.'); if (row.from < me.joined) no(`He joined on ${me.joined}. Choose a day after it.`);
        if (me.joined >= w.rules.record_from) no(`He joined after leave was first recorded here (${w.rules.record_from}), so the app counts it by itself.`);
        const s = String(b.amount ?? '').trim(); if (!/^\d{1,4}(\.\d{1,2})?$/.test(s)) no('Type the days as a number, like 12 or 12.5. 0 is an answer.');
        row.amount = Number(s); if (kind === 'unpaid_before' && row.amount > (Date.parse(row.from) - Date.parse(me.joined)) / 864e5 + 1) no('That is more days than he had been with us.');
        const [n] = await tq(`SELECT count(*)::int AS n FROM person_absence WHERE person_id = $1 AND undone_at IS NULL AND from_day <= $2::date`, [p.id, row.from]);
        if (n.n) checks.push({ ok: false, text: `${n.n} ${n.n === 1 ? 'line' : 'lines'} of leave recorded here ${n.n === 1 ? 'starts' : 'start'} on or before that day. The days up to it are taken as already in this number.` });
      }
    }
    const [wait] = await tq(`SELECT id FROM work_fact WHERE person_id = $1 AND kind = $2 AND approved_by IS NULL AND refused_by IS NULL`, [p.id, kind]); if (wait) clash('One of these already waits for a second person. Answer that one first.');
    const [r] = await tq(`INSERT INTO work_fact (person_id, kind, from_day, amount, sealed, last4, print, route_code, note, entered_by) VALUES ($1, $2, $3::date, $4::numeric, $5, $6, $7, $8, $9, $10) RETURNING id`, [p.id, kind, row.from, row.amount, row.sealed, row.last4, row.print, row.route, note, by]);
    await audit(tq, { by, ip, action: 'contract', person: p.id, why: note, payload: { kind, from: row.from, amount: row.amount } });
    return { id: dry ? null : Number(r.id), checks, sentence: `${p.name}: ${lower1(label)}, ${valueOf({ kind, day: row.from, amount: row.amount, last4: row.last4, route_code: row.route })}. It counts once a second person approves it.` };
  }, { gate: true }));

  app.post('/api/pay/contract/company', write(async (tq, b, by, { dry, ip }) => {
    const employer = tidyNumber(b.employer_no); if (!/^[0-9A-Z]{13,35}$/.test(employer)) no('The employer number has between 13 and 35 digits or letters.');
    const wrong = routeProblem(b.route_code); if (wrong) no(`${wrong[0].toUpperCase()}${wrong.slice(1)}.`);
    const reference = text(b.reference, 'The reference', 35); if (reference && /[,"]/.test(reference)) no('The reference cannot hold a comma or a quote: it would split the line.');
    const note = noNumbers(reason(b.note, 'Say where it is written, such as the establishment card.'));
    await tq(`SELECT pg_advisory_xact_lock(hashtext('bank_file_company'))`);
    const [w] = await tq(`SELECT id FROM bank_file_company WHERE approved_by IS NULL AND refused_by IS NULL`); if (w) clash('One of these already waits for a second person. Answer that one first.');
    const [r] = await tq(`INSERT INTO bank_file_company (employer_no, route_code, reference, note, entered_by) VALUES ($1, $2, $3, $4, $5) RETURNING id`, [employer, tidyNumber(b.route_code), reference, note, by]);
    await audit(tq, { by, ip, action: 'contract', why: note, payload: { kind: 'company' } });
    return { id: dry ? null : Number(r.id), sentence: `The company\u2019s line: employer number ${employer}, bank code ${tidyNumber(b.route_code)}${reference ? `, reference "${reference}"` : ', no reference'}. It counts once a second person approves it.` };
  }, { gate: bankGate }));

  /* MANY AT ONCE (2026-12-28). 315 contracts of nine facts were 2,800 answers,
     one at a time. `ids` is the lines an approver ticked: one transaction, every
     line under the approver's name, and all of it or none. A line entered by the
     approver, or answered meanwhile by somebody else, stops the whole and is
     named, because an approval that quietly skips one is believed to be whole. */
  const MANY = 500;
  const answerMany = async (tq, b, by, { ip, req }) => {
    const ids = [...new Set(b.ids.map((x) => id(x, 'One of the lines')))]; if (!ids.length) no('Tick the lines first.'); if (ids.length > MANY) no(`That is more than ${MANY} lines. Do them in two goes.`);
    const rows = await tq(`SELECT f.id::text AS id, f.entered_by, f.approved_by, f.refused_by, d.full_name AS name, f.kind, f.person_id::int AS person_id, f.note FROM work_fact f JOIN driver d ON d.id = f.person_id WHERE f.id = ANY($1::bigint[]) ORDER BY f.id FOR UPDATE OF f`, [ids]);
    if (rows.length !== ids.length) missing('One of those lines is not here any more. Load the page again.');
    const done = rows.filter((r) => r.approved_by || r.refused_by); if (done.length) clash(`${done.length === 1 ? 'One was' : `${done.length} were`} already answered: ${done[0].name}, ${lower1(FACTS[done[0].kind])}. Load the page again.`);
    if (rows.some((r) => NUMBERS.includes(r.kind))) { const g = await bankGate(tq, req); if (!g.shown) no(`${g.why} ${g.opens_when}`); }
    const people = new Set(rows.map((r) => r.person_id)).size; const many = `${rows.length} ${rows.length === 1 ? 'line' : 'lines'} of ${people} ${people === 1 ? 'driver' : 'drivers'}`;
    if (b.answer === 'refuse') { await tq(`UPDATE work_fact SET refused_by = $2, refused_at = now(), refused_why = $3 WHERE id = ANY($1::bigint[])`, [ids, by, noNumbers(reason(b.why, 'Say why they are turned down.'))]); return { ids: ids.map(Number), sentence: `Turned down: ${many}. Nothing changes for them.` }; }
    if (b.answer !== 'approve') no('Say whether you approve them or not.');
    for (const r of rows) if (!same(by, r.entered_by)) refuseOwn(no, by, r.entered_by); const own = rows.filter((r) => same(by, r.entered_by)); if (own.length) no(`A second person must approve what you entered yourself. ${own.length === 1 ? 'One of these is yours' : `${own.length} of these are yours`}: ${own[0].name}, ${lower1(FACTS[own[0].kind])}. Take ${own.length === 1 ? 'it' : 'them'} out and send the rest.`);
    await tq(`UPDATE work_fact SET approved_by = $2, approved_at = now() WHERE id = ANY($1::bigint[])`, [ids, by]);
    for (const r of rows) await audit(tq, { by, ip, action: 'contract', person: r.person_id, why: r.note, payload: { kind: r.kind, answer: 'approved', with: rows.length } });
    return { ids: ids.map(Number), sentence: `Approved: ${many}. They count from now on.` };
  };
  app.post('/api/pay/contract/answer', write(async (tq, b, by, { ip, req }) => {
    if (Array.isArray(b.ids)) return answerMany(tq, b, by, { ip, req });
    const company = !blank(b.company_id); const table = company ? 'bank_file_company' : 'work_fact';
    const [t] = company ? await tq(`SELECT id, entered_by, approved_by, refused_by, 'the company' AS name, 'company' AS kind, note FROM bank_file_company WHERE id = $1::bigint FOR UPDATE`, [id(b.company_id, 'That line')])
      : await tq(`SELECT f.id, f.entered_by, f.approved_by, f.refused_by, d.full_name AS name, f.kind, f.person_id, f.note FROM work_fact f JOIN driver d ON d.id = f.person_id WHERE f.id = $1::bigint FOR UPDATE OF f`, [id(b.id, 'That line')]);
    if (!t) missing('There is no such line.'); if (t.approved_by || t.refused_by) clash('That was already answered.');
    if (company || NUMBERS.includes(t.kind)) { const g = await bankGate(tq, req); if (!g.shown) no(`${g.why} ${g.opens_when}`); }
    if (b.answer === 'refuse') { await tq(`UPDATE ${table} SET refused_by = $2, refused_at = now(), refused_why = $3 WHERE id = $1`, [t.id, by, noNumbers(reason(b.why, 'Say why it is turned down.'))]); return { id: Number(t.id), sentence: `Turned down. Nothing changes for ${t.name}.` }; }
    if (b.answer !== 'approve') no('Say whether you approve it or not.');
    refuseOwn(no, by, t.entered_by, 'A second person must approve it: you entered it yourself.');
    await tq(`UPDATE ${table} SET approved_by = $2, approved_at = now() WHERE id = $1`, [t.id, by]);
    await audit(tq, { by, ip, action: 'contract', person: company ? null : Number(t.person_id), why: t.note, payload: { kind: t.kind, answer: 'approved' } });
    return { id: Number(t.id), sentence: `Approved. It counts for ${t.name} from now on.` };
  }, { gate: true }));

  /* ── the law's numbers ─────────────────────────────────────────────── */
  app.get('/api/pay/work-rules', read(async () => {
    const now = today(); const w = await workRules(q, now); const force = new Set(w.standing.map((r) => r.id)); const v = versionFor(await ruleVersions(q), `${now.slice(0, 7)}-01`);
    const row = (r) => ({ ...r, label: RULE_WORDS[r.code][0], unit: RULE_WORDS[r.code][1], shown: r.day || plain(r.value), in_force: force.has(r.id) });
    return { today: now, rules: w.standing.map(row), earlier: w.rows.filter((r) => !force.has(r.id)).map(row), confirmed: w.confirmed,
      open: ['leave_pay', 'unpaid_day'].map((k) => ({ key: k, label: CHOICES[k].label, ask: CHOICES[k].ask, now: CHOICES[k].of[v ? choiceOf(v.rules, k) : 'not_decided'], decided: !!v && choiceOf(v.rules, k) !== 'not_decided' })) };
  }));
  app.post('/api/pay/work-rules/propose', write(async (tq, b, by, { dry }) => {
    if (!Object.hasOwn(RULE_WORDS, b.code)) no('Choose the rule.'); const from = day(b.effective_from, 'The day it starts'); const source = noNumbers(reason(b.source, 'Say where the new number is written.')); const isDay = b.code === 'record_from';
    const s = String(b.value ?? '').trim(); if (!isDay && !/^\d{1,4}(\.\d{1,2})?$/.test(s)) no('Type a number, like 30.'); const value = isDay ? null : Number(s); const on = isDay ? day(b.value, 'The day') : null;
    if (!isDay && value === 0 && ['year_days', 'month_days', 'service_first_years'].includes(b.code)) no('That one cannot be 0.');
    const [w] = await tq(`SELECT id FROM work_rule WHERE code = $1 AND approved_by IS NULL AND refused_by IS NULL`, [b.code]); if (w) clash('A change of that rule already waits for a second person.');
    const [r] = await tq(`INSERT INTO work_rule (code, value, day, effective_from, source, set_by) VALUES ($1, $2::numeric, $3::date, $4::date, $5, $6) RETURNING id`, [b.code, value, on, from, source, by]);
    return { id: dry ? null : Number(r.id), sentence: `${RULE_WORDS[b.code][0]}: ${on || plain(value)} ${RULE_WORDS[b.code][1]}, from ${from}. It counts once a second person approves it, and the company\u2019s adviser is asked to confirm the rules again.` };
  }));
  app.post('/api/pay/work-rules/answer', write(async (tq, b, by) => {
    const [t] = await tq(`SELECT id, code, set_by, approved_by, refused_by FROM work_rule WHERE id = $1::bigint FOR UPDATE`, [id(b.id, 'That rule')]); if (!t) missing('There is no such rule.'); if (t.approved_by || t.refused_by) clash('That was already answered.');
    if (b.answer === 'refuse') { await tq(`UPDATE work_rule SET refused_by = $2, refused_at = now(), refused_why = $3 WHERE id = $1`, [t.id, by, reason(b.why, 'Say why it is turned down.')]); return { id: Number(t.id), sentence: 'Turned down. The rule stays as it was.' }; }
    if (b.answer !== 'approve') no('Say whether you approve it or not.'); refuseOwn(no, by, t.set_by, 'A second person must approve it: you entered it yourself.');
    await tq(`UPDATE work_rule SET approved_by = $2, approved_at = now() WHERE id = $1`, [t.id, by]); return { id: Number(t.id), sentence: `Approved: ${lower1(RULE_WORDS[t.code][0])}.` };
  }));
  app.post('/api/pay/work-rules/confirm', write(async (tq, b, by, { dry }) => {
    const adviser = text(b.adviser, 'The name', 120); if (!adviser) no('Say who confirmed them: the adviser or his firm.'); const on = day(b.confirmed_on, 'The day'); if (on > today()) no('That day has not come yet.');
    const note = noNumbers(reason(b.note, 'Say where his answer is kept.')); const [top] = await tq(`SELECT max(id) AS id FROM work_rule WHERE approved_by IS NOT NULL`);
    const [r] = await tq(`INSERT INTO work_rule_confirm (up_to, adviser, confirmed_on, note, entered_by) VALUES ($1, $2, $3::date, $4, $5) RETURNING id`, [top.id, adviser, on, note, by]);
    return { id: dry ? null : Number(r.id), sentence: `${adviser} confirmed the rules on ${on}. A rule changed after today asks for it again.` };
  }));

  /* ── the days each driver has left ─────────────────────────────────── */
  app.get('/api/pay/leave/days', gated(async () => {
    const now = today(); const nameOf = await fleetNames(q); const w = await readWork(q, { on: now }); const v = versionFor(await ruleVersions(q), `${now.slice(0, 7)}-01`);
    const rows = w.people.filter((p) => !p.left).map((p) => {
      const l = leaveOn({ joined: p.joined, absences: p.absences, on: now, opening: p.opening, before: p.before, rules: w.rules });
      return { person_id: p.person_id, name: p.name, ext_id: p.ext_id, fleet_name: p.fleet_id ? nameOf(p.fleet_id) : null, joined: p.joined, opening: p.opening, missing: l.missing, missing_words: l.missing.length ? needWords(l.missing, p) : null, counted_from: l.from || null,
        earned: l.missing.length ? null : l.earned, taken: l.missing.length ? null : l.taken, left: l.missing.length ? null : l.left, booked: l.missing.length ? null : l.booked, unpaid: l.missing.length ? null : l.unpaid, sick: l.missing.length ? null : l.sick, first_on: l.first_on || null, over_carry: l.over_carry === true };
    });
    const known = rows.filter((r) => !r.missing.length); const sum = (k) => Math.round(known.reduce((a, r) => a + r[k], 0) * 10) / 10;
    return { today: now, record_from: w.rules.record_from, rows, totals: { people: rows.length, known: known.length, earned: sum('earned'), taken: sum('taken'), left: sum('left'), unpaid: sum('unpaid') }, rules: { year_days: w.rules.leave_year_days, month_days: w.rules.leave_month_days, first_months: w.rules.leave_first_months, carry: w.rules.leave_carry_days }, confirmed: w.confirmed,
      pay: { label: CHOICES.leave_pay.label, now: CHOICES.leave_pay.of[v ? choiceOf(v.rules, 'leave_pay') : 'not_decided'], decided: !!v && choiceOf(v.rules, 'leave_pay') !== 'not_decided', ask: CHOICES.leave_pay.ask }, unpaid: { label: CHOICES.unpaid_day.label, now: CHOICES.unpaid_day.of[v ? choiceOf(v.rules, 'unpaid_day') : 'not_decided'], decided: !!v && choiceOf(v.rules, 'unpaid_day') !== 'not_decided', ask: CHOICES.unpaid_day.ask }, needs: NEEDS };
  }));
}
