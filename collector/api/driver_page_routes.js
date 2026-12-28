/* THE OFFICE'S SIDE OF THE DRIVERS' PAGE: turning it on, who may use it, the
   languages, and the questions drivers ask.
   ─────────────────────────────────────────────────────────────────────────
   docs/MASTER-PLAN.md Stage 6; sql/schema_v174.sql. The rules of who may sign in
   are api/driver_page.js; what a driver reads is api/me_routes.js.

     GET  /api/driver-page             open or not, and the languages. Names nobody
     GET  /api/driver-page/people      every driver: may he use it, can he sign
                                       in, and if not what is in the way      GATED
     POST /api/driver-page/setting     an Owner who is signed in turns it on or off
     POST /api/driver-page/person      put drivers on the list, or take them off
     POST /api/driver-page/language    a named person confirms the words, or
                                       takes a language off again
     GET  /api/driver-questions        what drivers say is wrong              GATED
     POST /api/driver-questions/answer answer one, once
     POST /api/driver-questions/pass   give it to somebody else

   GATED: api/pay_gate.js, as every page that shows a driver beside his pay.

   AN ANSWER CHANGES NO FIGURE. A wrong toll is moved on Salik, a wrong
   deduction is undone on the driver's account, a missing charge is matched on
   Charging: each by a named person, on its own page, with its own check. An
   answer that did it by itself would be a second way to change pay, open to
   whoever answers questions. */
import { signedInActor } from './access/actor.js';
import { payForms, personOf, audit, no, shut, missing, clash, blank, text, reason, id } from './pay_form.js';
import { SUPERVISORS } from './ledger_routes.js';
import { sayWho } from './cost_statement.js';
import { LINK_SQL } from './charging_routes.js';
import { dubaiIso } from '../src/util.js';
import { maskPhone } from '../src/smsala.js';
import { HELD, languages, mayUse, othersNamed, pageOpen, pageSetting, whoBook, wordsNow } from './driver_page.js';
import { LANGS } from './public/driver_words.js';
import { linesOfQuestions } from './question_line.js';

export const OUTCOMES = Object.freeze({ stands: 'The line is right', will_correct: 'He is right, and it will be corrected', corrected: 'He is right, and it is corrected' });
const plus = (day, n) => new Date(Date.parse(`${day}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const who = (v, ask) => { const s = text(v, 'The name', 80); if (!s || s.length < 2) no(ask); return s.toLowerCase() === s || !SUPERVISORS.includes(s.toLowerCase()) ? s : s.toLowerCase(); };
const DXB = (col) => `to_char(${col} AT TIME ZONE 'Asia/Dubai', 'YYYY-MM-DD')`;

export function driverPageRoutes(app, { q, wrap, tx }) {
  const { read, gated, write } = payForms({ q, wrap, tx });
  const today = () => dubaiIso();

  app.get('/api/driver-page', read(async (req) => {
    const [p, langs, [n]] = [await pageOpen(q, req), await languages(q), await q(`SELECT (SELECT count(*)::int FROM (SELECT DISTINCT ON (person_id) allowed FROM driver_page_person ORDER BY person_id, id DESC) x WHERE allowed) AS listed,
        (SELECT count(DISTINCT person_id)::int FROM driver_session WHERE ended_at IS NULL AND expires_at > now()) AS signed_in, (SELECT count(*)::int FROM driver_question WHERE answered_at IS NULL) AS questions_open`)];
    return { open: p.open, why_not: p.why, setting: p.setting, gate_shown: p.gate.shown, languages: langs, ...n, supervisors: SUPERVISORS, may_switch: !!signedInActor(req) && !!req.fm?.access?.caps?.includes('cost.policy') };
  }));

  /* Whoever turns it on should be able to see, first, whom it would work for. */
  app.get('/api/driver-page/people', gated(async () => {
    const [w, people, wallets, live] = [await whoBook(q), await q(`SELECT d.id::text AS id, d.full_name AS name, min(a.external_id) AS ext_id, (SELECT category FROM driver_category_change c WHERE c.person_id = d.id AND c.effective_from <= $1::date ORDER BY c.effective_from DESC, c.set_at DESC, c.id DESC LIMIT 1) AS category
          FROM driver d JOIN driver_platform_id a ON a.driver_id = d.id AND a.detached_at IS NULL WHERE EXISTS (SELECT 1 FROM driver_category_change c WHERE c.person_id = d.id) OR EXISTS (SELECT 1 FROM pay_estimate_day e WHERE e.person_id = d.id) GROUP BY d.id ORDER BY d.full_name, d.id`, [today()]),
      new Set((await q(`WITH link AS (${LINK_SQL}) SELECT DISTINCT person_id::text AS p FROM link`)).map((r) => r.p)),
      new Map((await q(`SELECT person_id::text AS p, count(*)::int AS n, ${DXB('max(last_seen_at)')} AS seen FROM driver_session WHERE ended_at IS NULL AND expires_at > now() GROUP BY 1`)).map((r) => [r.p, r]))];
    const everyone = { ...w, setting: { ...w.setting, audience: 'everyone' } };
    return { audience: w.setting.audience, people: people.map((p) => { const m = mayUse(everyone, p.id); const s = live.get(p.id);
      return { person_id: Number(p.id), name: p.name, ext_id: p.ext_id, category: p.category, listed: w.listed.has(p.id), can: !m.hold, why_not: m.hold ? HELD[m.hold] : null, number: maskPhone(m.phone), wallet: wallets.has(p.id), phones: s?.n || 0, last_seen: s?.seen || null }; }) };
  }));

  app.post('/api/driver-page/setting', write(async (tq, b, by, { ip, req }) => {
    if (!signedInActor(req) || !req.fm?.access?.caps?.includes('cost.policy')) shut('Only an Owner who is signed in can turn this on or off.');
    if (typeof b.open !== 'boolean') no('Say whether the page is on or off.');
    const old = await pageSetting(tq); const audience = b.audience === 'everyone' ? 'everyone' : 'listed'; const why = reason(b.why);
    const answers = blank(b.answers_by) ? old.answers_by : who(b.answers_by, 'Say who answers.');
    if (b.open && !answers) no('Name the person who answers when a driver says a line is wrong. He is told that name.');
    const days = blank(b.answer_days) ? old.answer_days : Number(b.answer_days);
    if (!Number.isInteger(days) || days < 1 || days > 14) no('The days to answer in must be from 1 to 14.');
    if (b.open && audience === 'listed') {
      const [n] = await tq(`SELECT count(*)::int AS n FROM (SELECT DISTINCT ON (person_id) allowed FROM driver_page_person ORDER BY person_id, id DESC) x WHERE allowed`);
      if (!n.n) no('Nobody is on the list yet, so nobody could sign in. Put the first drivers on it.');
    }
    await tq(`INSERT INTO driver_page_setting (open, audience, answers_by, answer_days, why, set_by) VALUES ($1, $2, $3, $4, $5, $6)`, [b.open, audience, answers, days, why, by]);
    let out = 0;
    if (!b.open) out = (await tq(`UPDATE driver_session SET ended_at = now(), ended_why = 'page_closed' WHERE ended_at IS NULL RETURNING id`)).length;
    /* From every driver to the ones on the list: the others are out now, as a
       driver taken off the list is, not when their phones are next looked at. */
    else if (audience === 'listed') await tq(`UPDATE driver_session s SET ended_at = now(), ended_why = 'not_listed' WHERE ended_at IS NULL AND NOT coalesce((SELECT allowed FROM driver_page_person p WHERE p.person_id = s.person_id ORDER BY id DESC LIMIT 1), false)`);
    await audit(tq, { by, ip, action: 'driver_page', why, payload: { open: b.open, audience, answers_by: answers, answer_days: days } });
    const p = await pageOpen(tq, req);
    return { open: p.open, sentence: !b.open ? `The drivers\u2019 page is off.${out ? ` ${out === 1 ? '1 phone was' : `${out} phones were`} signed out.` : ''}`
      : p.open ? `The drivers\u2019 page is on for ${audience === 'everyone' ? 'every driver whose number is his alone' : 'the drivers on the list'}. ${sayWho(answers)} answers within ${days === 1 ? '1 day' : `${days} days`}.` : `It is set to on, and stays closed for now. ${p.why}` };
  }));

  app.post('/api/driver-page/person', write(async (tq, b, by, { ip }) => {
    if (typeof b.allowed !== 'boolean') no('Say whether to put him on the list or take him off.');
    const ids = Array.isArray(b.person_ids) ? [...new Set(b.person_ids.map((x) => id(x, 'That driver')))] : [];
    if (!ids.length) no('Choose at least one driver.'); if (ids.length > 200) no('Choose 200 drivers at the most at one time.');
    const w = await whoBook(tq); const all = { ...w, setting: { ...w.setting, audience: 'everyone' } }; const names = []; const stuck = [];
    for (const x of ids) {
      const p = await personOf(tq, x);
      if (w.listed.has(String(p.id)) === b.allowed) continue;
      await tq(`INSERT INTO driver_page_person (person_id, allowed, set_by) VALUES ($1, $2, $3)`, [p.id, b.allowed, by]);
      names.push(p.name); if (b.allowed && mayUse(all, p.id).hold) stuck.push(p.name);
      if (!b.allowed && w.setting.audience === 'listed') await tq(`UPDATE driver_session SET ended_at = now(), ended_why = 'not_listed' WHERE person_id = $1 AND ended_at IS NULL`, [p.id]);
    }
    if (!names.length) clash(b.allowed ? 'They are on the list already.' : 'They are not on the list.');
    await audit(tq, { by, ip, action: 'driver_page', why: b.allowed ? 'put on the list' : 'taken off the list', payload: { person_ids: ids, allowed: b.allowed } });
    const n = names.length === 1 ? names[0] : `${names.length} drivers`;
    return { changed: names.length, sentence: b.allowed ? `${n} may use the page when it is on.${stuck.length ? ` ${stuck.length === 1 ? `${stuck[0]} cannot` : `${stuck.length} of them cannot`} sign in yet: the list says why.` : ''}` : `${n} may no longer use the page, and ${names.length === 1 ? 'his phone is' : 'their phones are'} signed out.` };
  }, { gate: true }));

  app.post('/api/driver-page/language', write(async (tq, b, by, { ip }) => {
    const l = LANGS.find((x) => x.code === b.lang && x.code !== 'en'); if (!l) no('Choose Arabic or Urdu.');
    if (typeof b.shown !== 'boolean') no('Say whether drivers may see it.');
    const now = (await languages(tq)).find((x) => x.code === l.code);
    if (!b.shown) {
      if (!now.shown) clash(`${l.english} is not shown.`);
      await tq(`INSERT INTO driver_page_language (lang, shown, checked_by, why, set_by) VALUES ($1, false, $2, $3, $4)`, [l.code, now.checked_by, reason(b.why, 'Say why it is taken off.'), by]);
      await audit(tq, { by, ip, action: 'driver_page', why: `${l.english} taken off`, payload: { lang: l.code } });
      return { sentence: `${l.english} is no longer offered. Drivers who used it see English.` };
    }
    const checked = who(b.checked_by, `Name the person who read the ${l.english} words.`);
    if (b.read_all !== true) no(`Confirm that ${sayWho(checked)} reads ${l.english} and has read every word on the list.`);
    if (now.shown && !now.stale.length) clash(`${l.english} was already confirmed, by ${sayWho(now.checked_by)} on ${now.on}.`);
    await tq(`INSERT INTO driver_page_language (lang, shown, checked_by, words, set_by) VALUES ($1, true, $2, $3::jsonb, $4)`, [l.code, checked, JSON.stringify(wordsNow(l.code)), by]);
    await audit(tq, { by, ip, action: 'driver_page', why: `${l.english} words read by ${checked}`, payload: { lang: l.code } });
    return { sentence: `${l.english} is offered to drivers. ${sayWho(checked)} is on record as the person who read it. A word changed later is shown in English until somebody reads it again.` };
  }, { gate: true }));

  /* ── the questions ─────────────────────────────────────────────────── */
  const LAST = `LEFT JOIN LATERAL (SELECT to_name, answer_by, why, passed_by FROM driver_question_pass WHERE question_id = x.id ORDER BY id DESC LIMIT 1) p ON true`;
  app.get('/api/driver-questions', gated(async () => {
    const rows = await q(`SELECT x.id::int AS id, x.person_id::int AS person_id, d.full_name AS name, (SELECT min(a.external_id) FROM driver_platform_id a WHERE a.driver_id = x.person_id AND a.detached_at IS NULL) AS ext_id, x.about, x.line_key, to_char(x.month, 'YYYY-MM-DD') AS month, x.line_label, to_char(x.line_day, 'YYYY-MM-DD') AS line_day, x.amount::float AS amount,
          x.reason, x.note, x.lang, ${DXB('x.asked_at')} AS asked_on, coalesce(p.to_name, x.assigned_to) AS with, to_char(coalesce(p.answer_by, x.answer_by), 'YYYY-MM-DD') AS answer_by, p.why AS passed_why, p.passed_by, x.outcome, x.answer, x.answered_by, ${DXB('x.answered_at')} AS answered_on, ${DXB('x.seen_at')} AS seen_on
        FROM driver_question x JOIN driver d ON d.id = x.person_id ${LAST} ORDER BY x.answered_at IS NOT NULL, coalesce(p.answer_by, x.answer_by), x.id DESC LIMIT 500`);
    const now = today(); const lines = await linesOfQuestions(q, rows);
    const out = rows.map(({ line_key, ...r }) => ({ ...r, ...lines.get(r.id), with: sayWho(r.with), answered_by: r.answered_by ? sayWho(r.answered_by) : null, passed_by: r.passed_by ? sayWho(r.passed_by) : null, state: r.outcome ? 'answered' : r.answer_by < now ? 'late' : 'open' }));
    const open = out.filter((r) => r.state !== 'answered');
    return { today: now, rows: out, outcomes: Object.entries(OUTCOMES).map(([code, label]) => ({ code, label })), supervisors: SUPERVISORS, totals: { open: open.length, late: open.filter((r) => r.state === 'late').length, answered: out.length - open.length, to_correct: out.filter((r) => r.outcome === 'will_correct' && r.line && !r.line.corrected_by).length, drivers: new Set(open.map((r) => r.person_id)).size } };
  }));
  const openOne = async (tq, v) => { const [x] = await tq(`SELECT x.id::text AS id, x.person_id::int AS person_id, x.about, x.line_key, x.line_label, x.answered_at, x.answered_by, d.full_name AS name, coalesce((SELECT to_name FROM driver_question_pass WHERE question_id = x.id ORDER BY id DESC LIMIT 1), x.assigned_to) AS with FROM driver_question x JOIN driver d ON d.id = x.person_id WHERE x.id = $1::bigint FOR UPDATE OF x`, [id(v, 'That question')]);
    if (!x) missing('There is no such question.'); if (x.answered_at) clash(`${sayWho(x.answered_by)} already answered it.`); return x; };
  app.post('/api/driver-questions/answer', write(async (tq, b, by, { ip }) => {
    const x = await openOne(tq, b.id);
    if (!Object.hasOwn(OUTCOMES, b.outcome)) no('Say whether the line is right or he is.');
    const words = text(b.answer, 'The answer', 600); if (!words || words.length < 5) no('Write the answer he will read, in a sentence or two.');
    /* "It is corrected" is a statement about the account: true, or not said. */
    const { line } = (await linesOfQuestions(tq, [x])).get(x.id); const fixed = !!line?.corrected_by;
    if (b.outcome === 'corrected' && line && !fixed) clash(`Entry ${line.entry_id} still stands on ${x.name}\u2019s account. Undo it first, or answer that it will be corrected.`);
    const named = await othersNamed(tq, x.person_id, words); if (named.length) no('The answer names another driver. He reads this on his own phone: say it without the name.');
    await tq(`UPDATE driver_question SET outcome = $2, answer = $3, answered_by = $4, answered_at = now() WHERE id = $1::bigint`, [x.id, b.outcome, words, by]);
    await audit(tq, { by, ip, action: 'driver_question', person: x.person_id, why: words, payload: { id: Number(x.id), outcome: b.outcome } });
    return { id: Number(x.id), sentence: `${x.name} sees the answer the next time he opens his page.${fixed ? ` Entry ${line.entry_id} was corrected on ${line.corrected_on}.` : b.outcome === 'will_correct' ? ' Nothing is corrected by this answer: correct the line where that money is kept.' : ' No figure was changed by this answer.'}` };
  }, { gate: true }));
  app.post('/api/driver-questions/pass', write(async (tq, b, by, { ip }) => {
    const x = await openOne(tq, b.id); const to = who(b.to, 'Say who answers it instead.');
    if (sayWho(to).toLowerCase() === sayWho(x.with).toLowerCase()) no(`It is with ${sayWho(x.with)} already.`);
    const setting = await pageSetting(tq); const why = reason(b.why, 'Say why, in a few words.'); const until = plus(today(), setting.answer_days);
    await tq(`INSERT INTO driver_question_pass (question_id, to_name, answer_by, why, passed_by) VALUES ($1::bigint, $2, $3::date, $4, $5)`, [x.id, to, until, why, by]);
    await audit(tq, { by, ip, action: 'driver_question', person: x.person_id, why, payload: { id: Number(x.id), to } });
    return { id: Number(x.id), sentence: `${sayWho(to)} answers it by ${until}. ${x.name} is told the new name and day.` };
  }, { gate: true }));
}
