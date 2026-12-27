/* THE SALARY BANK FILE, and what the bank answered.
   ─────────────────────────────────────────────────────────────────────────
   docs/MASTER-PLAN.md Stage 10; sql/schema_v179.sql bank_file. What a line of the
   file looks like is src/pay/bank_layout.js and is nowhere else.

     GET  /api/pay/bank-file?run=      who is in it, what stops it, every file
                                       made and what the bank said  BANK GATE
     POST /api/pay/bank-file           make one
     GET  /api/pay/bank-file/text?id=  the file itself, to give the bank
     POST /api/pay/bank-file/answers   what the bank answered, typed or loaded

   FROM AN APPROVED RUN ONLY, AND ALL OR NOTHING. A file without one man is a man
   who is not paid and nobody told: so a missing number, a wrong check digit or
   an amount below zero stops the whole file and names everybody it is about.
   The two ways out are to put his papers right, or to record his pay as paid
   another way first (cash, by hand), which is when he is no longer in the file.

   IT COMES TO THE PAY RUN TO THE FILS. What is in the file, what was already
   recorded as paid and what the bank already accepted make the run's transfer:
   the page shows the sum and the file is refused when it does not come out.

   NOBODY IS PAID TWICE BY A SECOND FILE. It asks for a reason, it never holds a
   driver the bank accepted, and while the bank has not answered for one of its
   drivers in ANY file before, it asks whether that one was sent. It looked at
   the last file only: a file for the rejected in between, and whoever was still
   unanswered in the first went into the third with no question. For the same
   reason a line the bank accepted counts whichever file it was in: the answer to
   file 1 can come after file 2 was made (both found 2026-12-27).

   THE FILE LEAVES ONLY BY THE DOWNLOAD. Its text holds whole accounts, so it is
   sealed, no answer to a save holds one (api/once_only.js keeps those), and no
   refusal repeats a number. */
import crypto from 'node:crypto';
import { dubaiIso } from '../src/util.js';
import { payForms, audit, no, missing, clash, blank, text, reason, day, id, aed, LONG_NUMBER } from './pay_form.js';
import { bankGate } from './pay_gate.js';
import { monthEnd, monthName } from './period_lock.js';
import { seal, unseal } from './access/crypto.js';
import { GUIDE, writeFile, readAnswers, LINES } from '../src/pay/bank_layout.js';
import { ibanProblem, routeProblem, workerProblem } from '../src/pay/iban.js';
import { readWork } from '../src/pay/work.js';
import { leaveInMonth, between } from '../src/pay/service.js';
import { toFils, toAed as A } from '../src/pay/engine.js';

const drivers = (n) => `${n} ${n === 1 ? 'driver' : 'drivers'}`;
const cap = (s) => `${s[0].toUpperCase()}${s.slice(1)}`;
export const MAX_LIST = 200_000;

export function bankFileRoutes(app, { q, wrap, tx }) {
  const { fleetOf, gated, write: save } = payForms({ q, wrap, tx });
  const write = (fn) => save(async (tq, b, by, o) => {
    if (o.fleet) no('The bank file is for the whole company, as the pay run is. Choose every fleet.');
    await tq(`SELECT pg_advisory_xact_lock(hashtext('pay_run'))`);
    return fn(tq, b, by, o);
  }, { gate: bankGate });
  const open = (fn) => gated(fn, bankGate);

  const filesOf = async (rq, run) => {
    const files = await rq(`SELECT f.id::int AS id, f.file_no, f.who, f.why, f.layout, f.people, f.total::float AS total, f.made_by, to_char(f.made_at AT TIME ZONE 'Asia/Dubai', 'YYYY-MM-DD HH24:MI') AS made_at FROM bank_file f WHERE f.run_id = $1 ORDER BY f.file_no`, [run]);
    const people = await rq(`SELECT x.id::int AS id, x.file_id::int AS file_id, x.run_person_id::int AS run_person_id, x.person_id::int AS person_id, p.name, x.fixed::float AS fixed, x.variable::float AS variable, x.unpaid_days, x.last4, to_char(p.paid_on, 'YYYY-MM-DD') AS paid_on, a.answer, a.why AS answer_why, to_char(a.answered_on, 'YYYY-MM-DD') AS answered_on, a.how, a.entered_by
        FROM bank_file_person x JOIN bank_file f ON f.id = x.file_id JOIN pay_run_person p ON p.id = x.run_person_id LEFT JOIN LATERAL (SELECT * FROM bank_answer b WHERE b.file_person_id = x.id ORDER BY b.id DESC LIMIT 1) a ON true WHERE f.run_id = $1 ORDER BY p.name, x.id`, [run]);
    return nextStep(files.map((f) => ({ ...f, lines: people.filter((p) => p.file_id === f.id).map(({ file_id, ...p }) => ({ ...p, amount: A(toFils(p.fixed) + toFils(p.variable)) })) })));
  };
  /* WHAT IS LEFT TO DO about a line the bank sent back, read by the page and by
     the sentence that answers. One rule, because two gave two instructions: the
     box said "undo his line" and under it "make another file", and it said both
     of a man rejected in file 1 whom file 2 had paid (2026-12-27). A man some
     file paid, or who is in a later file, needs nothing for this one. Recorded as
     paid, no other file can hold him: his line is undone. Else, another file. */
  const nextStep = (files) => { const word = bankSaid(files); const last = new Map(files.flatMap((f) => f.lines.map((l) => [l.run_person_id, f.file_no])));
    for (const f of files) for (const l of f.lines) l.next = l.answer !== 'rejected' || word.get(l.run_person_id).answer === 'accepted' || last.get(l.run_person_id) !== f.file_no ? null : l.paid_on ? 'undo' : 'another_file'; return files; };
  /* The last word of the bank on each driver of a run, over every file. A line it
     accepted is money he has, so no later file takes that back; a line without an
     answer may have been. */
  const bankSaid = (files) => { const m = new Map(); for (const f of files) for (const l of f.lines) { const was = m.get(l.run_person_id); const open = [...(was?.open || []), ...(l.answer ? [] : [f.file_no])]; m.set(l.run_person_id, was?.answer === 'accepted' ? { ...was, open } : { answer: l.answer, why: l.answer_why, on: l.answered_on, file_no: f.file_no, open }); } return m; };
  const runRow = async (rq, v) => { const [r] = await rq(`SELECT id::int AS id, to_char(month, 'YYYY-MM-DD') AS month, approved_by, dropped_by, prepared_by FROM pay_run WHERE id = $1::bigint`, [id(v, 'That run')]); if (!r) missing('There is no such pay run.'); return r; };

  /* Everybody the run still has to pay, as the file wants him. `who`: everybody
     the bank has not accepted, or only those it rejected. */
  const draftOf = async (rq, run, files, who = 'everybody') => {
    const end = monthEnd(run.month); const said = bankSaid(files);
    const rows = await rq(`SELECT p.id::int AS id, p.person_id::int AS person_id, p.name, p.plan, p.transfer::text AS transfer, p.result, (p.paid_on IS NOT NULL) AS paid FROM pay_run_person p JOIN driver_ledger_standing s ON s.id = p.salary_entry_id WHERE p.run_id = $1 AND p.transfer <> 0 ORDER BY p.name, p.id`, [run.id]);
    /* The run's own total, added up by the database and not from these rows: it
       is what the file's lines are held against. */
    const [whole] = await rq(`SELECT coalesce(sum(p.transfer), 0)::text AS t FROM pay_run_person p JOIN driver_ledger_standing s ON s.id = p.salary_entry_id WHERE p.run_id = $1`, [run.id]);
    const sum = (list) => list.reduce((a, r) => a + toFils(r.transfer), 0); const paid = rows.filter((r) => r.paid); const rest = rows.filter((r) => !r.paid);
    const accepted = rest.filter((r) => said.get(r.id)?.answer === 'accepted'); const left = rest.filter((r) => said.get(r.id)?.answer !== 'accepted');
    const go = who === 'rejected' ? left.filter((r) => said.get(r.id)?.answer === 'rejected') : left; const later = left.filter((r) => !go.includes(r));
    const work = go.length ? await readWork(rq, { on: end, also: go.map((r) => r.person_id) }) : null; const by = new Map((work?.people || []).map((p) => [p.person_id, p]));
    const facts = work ? new Map((await rq(`SELECT id::int AS id, sealed FROM work_fact WHERE id = ANY($1::bigint[])`, [go.flatMap((r) => [by.get(r.person_id)?.worker_no?.id, by.get(r.person_id)?.bank?.id]).filter(Boolean)])).map((f) => [f.id, f.sealed])) : new Map();
    const read = (f) => { if (!f) return { v: null }; try { return { v: unseal(facts.get(f.id)) }; } catch { return { v: null, broken: true }; } };
    const people = go.map((r) => {
      const p = by.get(r.person_id); const no1 = read(p?.worker_no); const acc = read(p?.bank); const wrong = [];
      if (no1.broken || acc.broken) wrong.push('What is on file for him cannot be opened. Type it again on Contracts');
      else {
        const w = workerProblem(no1.v); if (w) wrong.push(no1.v ? cap(w) : 'His worker number is not on file');
        const i = ibanProblem(acc.v); if (i) wrong.push(acc.v ? cap(i) : 'His bank account is not on file');
        const c = acc.v ? routeProblem(p.bank.route_code) : null; if (c) wrong.push(cap(c));
      }
      const e = r.result?.employed; const from = e?.from > run.month ? e.from : run.month; const to = e?.to && e.to < end ? e.to : end; const pay = toFils(r.transfer);
      const salary = r.plan === 'hotel' ? Math.max(0, (r.result?.salary || 0) + (r.result?.leave || 0)) : 0; const fixed = Math.min(salary, Math.max(0, pay));
      const away = p ? leaveInMonth({ joined: p.joined, absences: p.absences, from, to, rules: work.rules }) : { unpaid: 0 };
      return { key: r.id, person_id: r.person_id, name: r.name, plan: r.plan, amount: pay, wrong, worker_no: no1.v, account: acc.v, route_code: p?.bank?.route_code || null, last4: p?.bank?.last4 || null, worker_last4: p?.worker_no?.last4 || null, fact_ids: [p?.worker_no?.id, p?.bank?.id].filter(Boolean),
        from, to, days: between(from, to), fixed, variable: pay - fixed, unpaid_days: Math.round(away.unpaid) };
    });
    return { month: run.month, end, people, sums: { run: toFils(whole.t), file: sum(go), paid: sum(paid), accepted: sum(accepted), later: sum(later), paid_drivers: paid.length, accepted_drivers: accepted.length, later_drivers: later.length }, said };
  };
  const companyNow = async (rq) => (await rq(`SELECT id::int AS id, employer_no, route_code, reference FROM bank_file_company WHERE approved_by IS NOT NULL ORDER BY id DESC LIMIT 1`))[0] || null;
  /* The layout's own check, without keeping anything. */
  const tryFile = (d, company, at) => writeFile({ people: d.people, company: company || {}, month: d.month, made_on: at.day, made_at: at.time, expect: d.sums.run - d.sums.paid - d.sums.accepted - d.sums.later });
  const clock = async (rq) => { const [t] = await rq(`SELECT to_char(now() AT TIME ZONE 'Asia/Dubai', 'YYYY-MM-DD') AS day, to_char(now() AT TIME ZONE 'Asia/Dubai', 'HH24MI') AS time`); return t; };
  /* A stop names the driver and the reason, never the number. */
  const stops = (out) => (out.refused || []).map((r) => ({ run_person_id: Number.isInteger(r.key) ? r.key : null, name: r.name, company: r.key === 'company', wrong: r.wrong }));

  /* ── what the page reads ───────────────────────────────────────────── */
  app.get('/api/pay/bank-file', open(async (req) => {
    if (fleetOf(req)) no('The bank file is for the whole company, as the pay run is. Choose every fleet.');
    const run = await runRow(q, req.query.run); const files = await filesOf(q, run.id); const company = await companyNow(q);
    const base = { today: dubaiIso(), run: { id: run.id, month: run.month, month_name: monthName(run.month), approved: !!run.approved_by }, guide: { name: GUIDE.name, dated: GUIDE.dated, year: GUIDE.year, read_on: GUIDE.read_on, url: GUIDE.url }, layout: { person: LINES.person.map((f) => f.label), company: LINES.company.map((f) => f.label) },
      company: company ? { employer_no: company.employer_no, route_code: company.route_code, reference: company.reference } : null, files };
    if (!run.approved_by) return { ...base, people: [], stops: [], sums: null, why_not: run.dropped_by ? 'This run was put aside.' : 'This run is not approved yet. The file is made from an approved run only.' };
    const d = await draftOf(q, run, files); const out = d.people.length ? tryFile(d, company, await clock(q)) : { refused: [] }; const s = d.sums;
    return { ...base, people: d.people.map((p) => ({ run_person_id: p.key, person_id: p.person_id, name: p.name, amount: A(p.amount), fixed: A(p.fixed), variable: A(p.variable), days: p.days, unpaid_days: p.unpaid_days, worker_no: p.worker_last4, bank_account: p.last4, said: d.said.get(p.key) || null })),
      stops: stops(out), sums: { ...s, run: A(s.run), file: A(s.file), paid: A(s.paid), accepted: A(s.accepted), later: A(s.later) }, rejected: d.people.filter((p) => d.said.get(p.key)?.answer === 'rejected').length, unanswered: files.length ? files.at(-1).lines.filter((l) => !l.answer).length : 0,
      why_not: d.people.length ? null : s.accepted_drivers || s.paid_drivers ? 'Nobody in this run is left to pay.' : 'Nobody in this run has anything to transfer.' };
  }));

  /* ── make it ───────────────────────────────────────────────────────── */
  app.post('/api/pay/bank-file', write(async (tq, b, by, { dry, ip }) => {
    const run = await runRow(tq, b.run_id); if (!run.approved_by) no('Only an approved pay run makes a bank file.');
    const files = await filesOf(tq, run.id); const who = b.who === 'rejected' ? 'rejected' : 'everybody'; const last = files.at(-1) || null;
    if (!last && who === 'rejected') no('There is no file of this run yet, so the bank has rejected nobody.');
    const why = last ? reason(b.why, `File ${last.file_no} of this run was made by ${last.made_by} on ${last.made_at}. Say why another one is needed.`) : null; if (why && LONG_NUMBER.test(why)) no('The reason holds a long number. Leave account and worker numbers out of it: it is shown whole.');
    const d = await draftOf(tq, run, files, who);
    if (!d.people.length) no(who === 'rejected' ? 'The bank has rejected nobody who is still to be paid.' : 'Nobody in this run is left to pay.');
    const quiet = d.people.filter((p) => d.said.get(p.key)?.open.length); const out1 = [...new Set(quiet.flatMap((p) => d.said.get(p.key).open))].sort((x, y) => x - y);
    if (quiet.length && b.not_sent !== true) clash(`The bank\u2019s answer for ${drivers(quiet.length)} in ${out1.length === 1 ? 'file' : 'files'} ${out1.join(' and ')} is not recorded. If ${out1.length === 1 ? 'that file was' : 'they were'} sent, ${quiet.length === 1 ? 'he is' : 'they are'} paid twice.`, { ask_not_sent: true });
    const company = await companyNow(tq); const at = await clock(tq); const out = tryFile(d, company, at);
    if (out.refused) { const list = stops(out); const n = list.filter((x) => x.run_person_id).length; no(`No file was made. ${n ? `${drivers(n)} ${n === 1 ? 'stops' : 'stop'} it` : 'The company\u2019s own line stops it'}${n && list.some((x) => x.company) ? ', and so does the company\u2019s own line' : ''}. Nobody is left out to make the rest go through.`, { stops: list }); }
    const no2 = (last?.file_no || 0) + 1;
    const [f] = await tq(`INSERT INTO bank_file (run_id, file_no, company_id, layout, who, why, people, total, sealed, sha256, made_by) VALUES ($1, $2, $3, $4, $5, $6, $7, $8::numeric, $9, $10, $11) RETURNING id`,
      [run.id, no2, company.id, GUIDE.id, who, why, out.people, A(out.total), seal(out.text), crypto.createHash('sha256').update(out.text).digest('hex'), by]);
    await tq(`INSERT INTO bank_file_person (file_id, run_person_id, person_id, fact_ids, fixed, variable, unpaid_days, last4) SELECT $2::bigint, x.run_person_id, x.person_id, ARRAY(SELECT jsonb_array_elements_text(x.facts)::bigint), x.fixed, x.variable, x.unpaid_days, x.last4
        FROM jsonb_to_recordset($1::jsonb) AS x(run_person_id bigint, person_id bigint, facts jsonb, fixed numeric, variable numeric, unpaid_days int, last4 text)`,
    [JSON.stringify(d.people.map((p) => ({ run_person_id: p.key, person_id: p.person_id, facts: p.fact_ids, fixed: A(p.fixed), variable: A(p.variable), unpaid_days: p.unpaid_days, last4: p.last4 }))), f.id]);
    await audit(tq, { by, ip, action: 'bank_file', why: why || `file 1 of ${monthName(run.month)}`, payload: { run: run.id, file_no: no2, people: out.people, total: A(out.total), ...(quiet.length ? { said_not_sent: out1 } : {}) } });
    const s = d.sums; const rest = [[s.paid, s.paid_drivers, 'already recorded as paid'], [s.accepted, s.accepted_drivers, 'already accepted by the bank'], [s.later, s.later_drivers, 'not in this file']].filter(([x]) => x);
    return { id: dry ? null : Number(f.id), file_no: no2, people: out.people, total: A(out.total), run_total: A(s.run),
      sentence: `File ${no2} of ${monthName(run.month)}: ${drivers(out.people)} and ${aed(A(out.total))}.${rest.length ? ` The pay run is ${aed(A(s.run))}: ${rest.map(([x, n, w]) => `${aed(A(x))} for ${drivers(n)} is ${w}`).join(', ')}.` : ' That is the whole pay run, to the fils.'} Making it pays nobody: the bank does, once you give it the file.` };
  }));

  /* ── the file itself ───────────────────────────────────────────────── */
  app.get('/api/pay/bank-file/text', wrap(async (req, res) => {
    res.set('Cache-Control', 'no-store');
    const g = await bankGate(q, req); if (!g.shown) return res.status(403).json({ error: 'closed', detail: `${g.why} ${g.opens_when}` });
    const [f] = /^\d{1,15}$/.test(String(req.query.id || '')) ? await q(`SELECT f.sealed, f.file_no, f.sha256, to_char(r.month, 'YYYY-MM') AS m FROM bank_file f JOIN pay_run r ON r.id = f.run_id WHERE f.id = $1::bigint`, [req.query.id]) : [];
    if (!f) return res.status(404).json({ error: 'not_found', detail: 'There is no such file.' });
    let body = null; try { body = unseal(f.sealed); } catch { body = null; }
    if (body == null || crypto.createHash('sha256').update(body).digest('hex') !== f.sha256) return res.status(409).json({ error: 'conflict', detail: 'The file that was kept cannot be opened. Make another one, and say so as the reason.' });
    res.set('Content-Type', 'text/csv; charset=utf-8'); res.set('Content-Disposition', `attachment; filename="salary-file-${f.m}-${f.file_no}.csv"`);
    return res.send(body);
  }));

  /* ── what the bank said ────────────────────────────────────────────── */
  app.post('/api/pay/bank-file/answers', write(async (tq, b, by, { ip }) => {
    const [f] = await tq(`SELECT f.id::int AS id, f.file_no, f.run_id, to_char(f.made_at AT TIME ZONE 'Asia/Dubai', 'YYYY-MM-DD') AS made, to_char(r.month, 'YYYY-MM-DD') AS month FROM bank_file f JOIN pay_run r ON r.id = f.run_id WHERE f.id = $1::bigint FOR UPDATE OF f`, [id(b.file_id, 'That file')]); if (!f) missing('There is no such file.');
    const on = day(b.answered_on, 'The day the bank answered'); if (on > dubaiIso()) no('That day has not come yet.'); if (on < f.made) no(`The file was made on ${f.made}, so the bank answered on that day or after it.`);
    const lines = (await filesOf(tq, f.run_id)).find((x) => x.id === f.id).lines; const loaded = !blank(b.list); let rows;
    if (loaded) {
      if (String(b.list).length > MAX_LIST) no('That list is too long.');
      const find = new Map(); const sealed = await tq(`SELECT x.id::int AS line, w.sealed FROM bank_file_person x JOIN work_fact w ON w.id = ANY(x.fact_ids) WHERE x.file_id = $1`, [f.id]);
      for (const s of sealed) { try { find.set(unseal(s.sealed), s.line); } catch { /* a number that cannot be opened matches nobody, and the list says so */ } }
      const read = readAnswers(b.list, (v) => find.get(v) || null); if (read.error) no(read.error);
      rows = read.rows.map((r) => ({ id: r.who, answer: r.answer, why: r.why }));
    } else {
      const given = Array.isArray(b.rows) ? b.rows : []; const mine = new Set(lines.map((l) => l.id));
      /* "Everybody" is everybody nobody has answered for. It took the rejected ones
         too, so "one was rejected" and then "the rest went through" wiped the
         rejection, and a driver the bank did not pay read as paid (seen in the
         browser test, 2026-12-25). To change one of those, name him. */
      rows = b.all_accepted === true ? lines.filter((l) => !l.answer).map((l) => ({ id: l.id, answer: 'accepted', why: null })) : given.map((r) => ({ id: Number(r?.id), answer: r?.answer, why: text(r?.why, 'The reason', 300) }));
      if (!rows.length) no(b.all_accepted === true ? 'Every driver in it has an answer already. To change one, choose him.' : 'Say what the bank answered for at least one driver.');
      if (rows.some((r) => !mine.has(r.id))) no('One of those drivers is not in that file.'); if (new Set(rows.map((r) => r.id)).size !== rows.length) no('The same driver is there twice.');
      for (const r of rows) { if (!['accepted', 'rejected'].includes(r.answer)) no('Say accepted or rejected for each driver.'); if (r.answer === 'rejected' && (!r.why || r.why.length < 3)) no('Say why the bank rejected him, as the bank wrote it.'); if (r.answer === 'accepted') r.why = null; }
    }
    if (rows.some((r) => r.why && LONG_NUMBER.test(r.why))) no('A reason holds a long number. Leave account and worker numbers out of it: a reason is shown whole.');
    await tq(`INSERT INTO bank_answer (file_person_id, answer, why, answered_on, how, entered_by) SELECT x.id, x.answer, x.why, $2::date, $3, $4 FROM jsonb_to_recordset($1::jsonb) AS x(id bigint, answer text, why text)`, [JSON.stringify(rows), on, loaded ? 'loaded' : 'typed', by]);
    const nameOf = new Map(lines.map((l) => [l.id, l])); const bad = rows.filter((r) => r.answer === 'rejected'); const good = rows.length - bad.length; const now = new Map(lines.map((l) => [l.id, l.answer])); for (const r of rows) now.set(r.id, r.answer); const quiet = [...now.values()].filter((v) => !v).length;
    /* Recorded as paid before the bank answered, and then sent back: he has no
       money and no other file can hold him, so the answer says what to do. */
    const after = new Map((await filesOf(tq, f.run_id)).find((x) => x.id === f.id).lines.map((l) => [l.id, l.next])); const again = bad.filter((r) => after.get(r.id) === 'undo').map((r) => nameOf.get(r.id).name); const retry = bad.some((r) => after.get(r.id) === 'another_file');
    await audit(tq, { by, ip, action: 'bank_file', why: `the bank answered file ${f.file_no} of ${monthName(f.month)}`, payload: { file: f.id, accepted: good, rejected: bad.length, how: loaded ? 'loaded' : 'typed' } });
    return { file_no: f.file_no, accepted: good, rejected: bad.length, not_answered: quiet, rejects: bad.map((r) => ({ name: nameOf.get(r.id).name, amount: nameOf.get(r.id).amount, why: r.why })),
      sentence: `File ${f.file_no} of ${monthName(f.month)}: the bank accepted ${drivers(good)}${bad.length ? ` and rejected ${drivers(bad.length)}` : ''}.${quiet ? ` ${drivers(quiet)} in it ${quiet === 1 ? 'has' : 'have'} no answer yet.` : ''}${retry ? ' Put right what the bank said on Contracts, then make another file for them.' : ''}${again.length ? ` ${again.join(', ')} ${again.length === 1 ? 'is' : 'are'} recorded as paid on Pay run. Undo ${again.length === 1 ? 'his line' : 'their lines'} there, and ${again.length === 1 ? 'he comes' : 'they come'} in the next run of the month.` : ''}` };
  }));
}
