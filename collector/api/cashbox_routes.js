/* THE CASH DESK'S DAY: every hand-in at once, a receipt for each, the office
   cash box, and what waits for a second person.
   ─────────────────────────────────────────────────────────────────────────
   docs/RUN-PLAN.md, part CASH. Tried on a practice copy as the cash desk,
   Finance and Management, 2026-12-28:

     · forty drivers hand in at the end of a day and the form takes one at a
       time, each with its own picture: forty times a minute and a half. Here
       they are one list, one picture of the signed sheet, one check and one
       save. Each row becomes the ORDINARY entry, written by the same function
       the single form uses (ledgerTools.write), all or none.
     · a driver got no paper. Every hand-in has a number since schema_v184, and
       /api/cash/receipts is what the page prints from.
     · nobody knew what should be in the box (api/cash_box.js).
     · AED 50,000 left on one person's word (api/ledger_ask.js).

   CASH PAID FOR A PURCHASE IS A COST ONCE. The desk writes that it left the
   box, with the paper. It is in no cost until Finance makes it one, through the
   cost book's own function (costTools.record), or says which bill or which cost
   already in the book it is. A purchase has one such answer at a time: when the
   cost is undone or turned down, the purchase is back on Finance's list. */
import { payForms, no, missing, clash, text, reason, day, id, money, blank, r2, aed, same, personOf } from './pay_form.js';
import * as kit from './pay_form.js';
import { ledgerTools, entryRefusals } from './ledger_routes.js';
import { costTools } from './cost_routes.js';
import { answerAsk, asksOf } from './ledger_ask.js';
import { takenWaiting, takenSentence } from './cash_taken.js';
import { cashHeld, STANDING, HELD_DAYS } from './cash_held.js';
import { boxState, boxSetting, boxesOf, countsOf, MOVE_KINDS, MOVED, MOVE_WAITS } from './cash_box.js';
import { closedMonthRefusal } from './period_lock.js';
import { sayWho, COUNTED, UNDONE, fleetNames, costSetting } from './cost_statement.js';
import { payeesOf, PAID } from './supplier_book.js';
import { dubaiToday, daysBack } from '../src/card_notes.js';
import { cardMachines } from './card_machines.js';
import { refuseOwn } from './access/actor.js';

/* What the bank and the shops of the UAE give and take. */
export const PIECES = Object.freeze([1000, 500, 200, 100, 50, 20, 10, 5, 1, 0.5, 0.25]);
export const MOST_ROWS = 200;
const dubai = (t, f = 'YYYY-MM-DD') => `to_char(${t} AT TIME ZONE 'Asia/Dubai', '${f}')`;
const SENT = Symbol('entries saved'); // goes to `after` and never into an answer
const some = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const lockBox = (tq) => tq(`SELECT pg_advisory_xact_lock(hashtext('cash_box'))`);

/** The cost or the payment a purchase has become and that still stands. */
const COST_OF = (m) => `(SELECT jsonb_build_object('link', k.id, 'entry_id', k.entry_id, 'payment_id', k.payment_id, 'by', k.by_whom, 'on', ${dubai('k.at')}, 'label', c.label, 'waits', e.id IS NOT NULL AND e.needs_second AND e.approved_by IS NULL,
      'unpaid', e.id IS NOT NULL AND p.undone_by IS NOT NULL AND NOT EXISTS (SELECT 1 FROM cost_entry z WHERE z.reverses_id = e.id AND z.refused_by IS NULL))
    FROM cash_box_cost k LEFT JOIN cost_entry e ON e.id = k.entry_id LEFT JOIN cost_category c ON c.code = e.category LEFT JOIN supplier_payment p ON p.id = k.payment_id
   WHERE k.move_id = ${m}.id AND CASE WHEN k.entry_id IS NOT NULL THEN e.refused_by IS NULL AND NOT ${UNDONE('e')} ELSE p.refused_by IS NULL AND p.undone_by IS NULL END ORDER BY k.id DESC LIMIT 1)`;
/** Cash paid for something that no cost and no payment stands for yet. */
export const NO_COST_YET = (m) => `(${m}.kind = 'paid' AND ${MOVED(m)} AND (${COST_OF(m)} IS NULL OR ${COST_OF(m)} ->> 'unpaid' = 'true'))`;
const movesSql = (where, limit = 200) => `SELECT m.id, m.box, m.kind, m.amount::float AS amount, to_char(m.on_day, 'YYYY-MM-DD') AS on, m.what, m.paid_to, m.invoice_number, m.from_bank, m.receipt_sha, m.no_proof_why, m.needs_second, m.second_why, m.entered_by, ${dubai('m.entered_at')} AS entered_on,
      m.approved_by, m.refused_by, m.refused_why, m.undone_by, m.undone_why, CASE WHEN m.undone_by IS NOT NULL THEN 'undone' WHEN m.refused_by IS NOT NULL THEN CASE WHEN lower(m.refused_by) = lower(m.entered_by) THEN 'taken_back' ELSE 'refused' END WHEN ${MOVE_WAITS('m')} THEN 'waiting' ELSE 'counts' END AS state,
      CASE WHEN m.kind = 'paid' THEN ${COST_OF('m')} END AS cost, (SELECT to_char(l.booked_on, 'YYYY-MM-DD') FROM bank_match b JOIN bank_line l ON l.id = b.line_id WHERE b.kind = 'cash' AND b.target = 'b' || m.id AND b.undone_at IS NULL LIMIT 1) AS bank_on
    FROM cash_box_move m WHERE ${where} ORDER BY m.id DESC LIMIT ${limit}`;
const moveOut = (m) => ({ ...m, id: Number(m.id), kind_label: MOVE_KINDS[m.kind], cost: m.cost ? { ...m.cost, entry_id: m.cost.entry_id == null ? null : Number(m.cost.entry_id), payment_id: m.cost.payment_id == null ? null : Number(m.cost.payment_id) } : null, wants_cost: m.kind === 'paid' && m.state === 'counts' && (!m.cost || m.cost.unpaid) });

/* One hand-in as it is printed. */
const receiptSql = (where) => `SELECT r.no, l.id AS entry_id, to_char(l.effective_on, 'YYYY-MM-DD') AS on, l.person_id, coalesce(d.full_name, l.person_name) AS name, abs(l.amount)::float AS amount, l.settles_via, l.note, l.entered_by, ${dubai('l.entered_at', 'YYYY-MM-DD HH24:MI')} AS typed, l.receipt_sha,
      x.entered_by AS taken_back_by, x.note AS taken_back_why, (SELECT s.fleet_id FROM driver_platform_id i JOIN driver_platform_state s ON s.platform = i.platform AND s.driver_ext_id = i.external_id WHERE i.driver_id = l.person_id AND s.fleet_id IS NOT NULL GROUP BY 1 ORDER BY count(*) DESC, 1 LIMIT 1) AS fleet_id
    FROM cash_receipt r JOIN driver_ledger l ON l.id = r.entry_id LEFT JOIN driver d ON d.id = l.person_id LEFT JOIN LATERAL (SELECT c.entered_by, c.note FROM driver_ledger c WHERE c.reverses_id = l.id ORDER BY c.id LIMIT 1) x ON true WHERE ${where} ORDER BY r.no`;

export function cashboxRoutes(app, { q, wrap, tx }) {
  const { read, write } = payForms({ q, wrap, tx, unique: { ledger_ask_entry_uq: 'That was approved a moment ago.' } });
  /* The text a hand-in may send (off, D5) goes after the save, as the single
     form's does. */
  const committed = (out) => { for (const e of out[SENT] || []) Promise.resolve().then(() => ledgerTools.committed?.(e)).catch(() => {}); };
  cardMachines(app, { q, read, write });
  const receiptsOf = async (rq, where, p) => { const nameOf = await fleetNames(rq); return (await rq(receiptSql(where), p)).map((r) => ({ ...r, no: Number(r.no), entry_id: Number(r.entry_id), person_id: Number(r.person_id), fleet_name: r.fleet_id ? nameOf(r.fleet_id) : null })); };

  /* ── the cash of one day ───────────────────────────────────────────── */
  /* What everybody holds, and who has handed in that day already. The held
     figure is the one figure of the product (api/cash_held.js), so it is "at
     most" here too. */
  const dayOf = async (rq, on) => {
    const [{ held, answer }, done] = [await cashHeld(rq, { from: daysBack(on, HELD_DAYS - 1), to: on }), await receiptsOf(rq, `l.effective_on = $1::date AND l.type_code = 'cash_deposit' AND ${STANDING('l')}`, [on])];
    /* What came to the desk. A hand-in paid into the bank and the cash a last
       money kept back are hand-ins on the account too and never were in the box
       (api/cash_box.js leaves both out), so the day's total does as well. */
    const desk = (d) => (d.settles_via || 'cash') === 'cash';
    return { people: held.people, answer, all: done, done: done.filter(desk), elsewhere: done.filter((d) => !desk(d)) };
  };
  app.get('/api/cash/day', read(async (req) => {
    const today = dubaiToday(); const on = blank(req.query.day) ? today : day(req.query.day, 'The day'); if (on > today) no('That day has not come yet.');
    const { people, answer, done, elsewhere } = await dayOf(q, on); const taken = await takenWaiting(q); const nameOf = await fleetNames(q); const gave = new Map(); for (const d of done) gave.set(d.person_id, [...(gave.get(d.person_id) || []), d]);
    const rows = people.filter((p) => p.with_driver > 0 || gave.has(Number(p.person_id))).map((p) => ({ person_id: Number(p.person_id), name: p.name, fleet: p.fleet_id ? nameOf(p.fleet_id) : null, holds: r2(Math.max(p.with_driver, 0)), since: p.oldest_open_day || null, days: p.days_held ?? null, counted: p.start_basis === 'count' && p.start_on === on, handed_in: r2((gave.get(Number(p.person_id)) || []).reduce((a, x) => a + x.amount, 0)) }));
    for (const [pid, list] of gave) if (!rows.some((r) => r.person_id === pid)) rows.push({ person_id: pid, name: list[0].name, fleet: list[0].fleet_name, holds: 0, since: null, days: null, counted: false, handed_in: r2(list.reduce((a, x) => a + x.amount, 0)) });
    rows.sort((a, b) => String(a.name || '\uffff').localeCompare(String(b.name || '\uffff')));
    /* Beside the amount to type, not in it: Accounts accepts it on Cash hand-in. */
    for (const r of rows) r.taken = taken.get(r.person_id) || null;
    const shut = await closedMonthRefusal(q, [on]);
    return { day: on, today, holds_day: on, rows, done, holds: r2(rows.reduce((a, r) => a + r.holds, 0)), handed_in: r2(done.reduce((a, d) => a + d.amount, 0)), elsewhere: { count: elsewhere.length, amount: r2(elsewhere.reduce((a, d) => a + d.amount, 0)) }, at_most: Boolean(answer?.at_most), most: MOST_ROWS, closed: shut || null };
  }));

  app.post('/api/cash/day', write(async (tq, b, by, { dry, ip }) => {
    const on = day(b.day, 'The day the cash was handed in'); if (on > dubaiToday()) no('That day has not come yet.');
    const shut = await closedMonthRefusal(tq, [on]); if (shut) clash(shut);
    const want = (Array.isArray(b.rows) ? b.rows : []).filter((r) => r && !blank(r.amount)); if (!want.length) no('Type an amount beside at least one driver.');
    if (want.length > MOST_ROWS) no(`That is more than ${MOST_ROWS} drivers at once. Save them in two parts.`);
    const note = text(b.note, 'The note', 300); const sha = blank(b.receipt_sha) ? null : String(b.receipt_sha).trim();
    if (!sha) no('Add the picture of the signed sheet.', { needs: 'picture' });
    const [pic] = await tq(`SELECT 1 AS x FROM driver_ledger_receipt WHERE sha256 = $1`, [sha]); if (!pic) no('The picture did not arrive. Add it again.');
    const seen = new Set(); const rows = [];
    for (const r of want) {
      const p = await personOf(tq, r.person_id); if (seen.has(p.id)) no(`${p.name} is there twice. Type one amount.`); seen.add(p.id);
      rows.push({ ...p, amount: money(r.amount, `The amount of ${p.name}`) });
    }
    /* Everybody's account is held first, in one fixed order. Two people who
       save two lists at once then wait for each other in turn. Taken one by one
       in the order of the lists they could each wait for the other for good. */
    await tq(`SELECT pg_advisory_xact_lock(k) FROM (SELECT DISTINCT hashtext('driver_ledger:' || p) AS k FROM unnest($1::text[]) AS p ORDER BY 1) x`, [rows.map((r) => String(r.id))]);
    const { people, all: done, done: desk } = await dayOf(tq, on); const holds = new Map(people.map((p) => [Number(p.person_id), r2(Math.max(p.with_driver, 0))]));
    const sure = new Set((Array.isArray(b.sure) ? b.sure : []).map(Number)); const doubts = []; const taken = await takenWaiting(tq);
    for (const r of rows) {
      const has = holds.get(r.id) || 0; const before = done.filter((d) => d.person_id === r.id); const why = [];
      if (before.length) why.push(`${aed(before.reduce((a, d) => a + d.amount, 0))} is already recorded for that day, by ${sayWho(before[0].entered_by)}`);
      if (r.amount > has + 0.005) why.push(has > 0 ? `it is ${aed(r.amount - has)} more than the ${aed(has)} this driver holds at most` : 'this driver holds no cash from the last 30 days that we know of');
      if (taken.has(r.id)) why.push(`${takenSentence(taken.get(r.id))}. If this is that cash, accept it on Cash hand-in and leave this row empty`);
      if (why.length) doubts.push({ person_id: r.id, name: r.name, amount: r.amount, holds: has, why: `${why.join(', and ')}.`, sure: sure.has(r.id) });
    }
    const open = doubts.filter((d) => !d.sure); const total = r2(rows.reduce((a, r) => a + r.amount, 0));
    if (!dry && open.length) clash(`${open.length === 1 ? 'One row needs' : `${open.length} rows need`} a second look. Say that ${open.length === 1 ? 'it is' : 'they are'} right, or change the amount.`, { doubts });
    const saved = []; const bad = [];
    for (const r of rows) {
      const body = { person_id: r.id, person_name: r.name, type_code: 'cash_deposit', amount: r.amount, effective_on: on, settles_via: 'cash', receipt_sha: sha, allow_duplicate: true,
        note: note || `On the list of ${on}, ${some(rows.length, 'driver')}` };
      const wrong = entryRefusals(body); const out = wrong.length ? { refused: wrong } : await ledgerTools.write(tq, body, { by, ip, dryRun: false });
      if (out.refused) bad.push({ person_id: r.id, name: r.name, why: out.refused.join(' ') }); else saved.push(out);
    }
    if (bad.length) no(`Nothing is saved. ${bad.slice(0, 5).map((x) => `${x.name}: ${x.why}`).join(' ')}${bad.length > 5 ? ` And ${bad.length - 5} more.` : ''}`, { bad });
    return { [SENT]: saved.map((s) => s.entry), day: on, count: rows.length, total, doubts, ready: !open.length, before: r2(desk.reduce((a, d) => a + d.amount, 0)),
      entries: dry ? [] : saved.map((s) => ({ id: Number(s.entry.id), person_id: Number(s.entry.person_id), receipt_no: s.entry.receipt_no, amount: s.entry.magnitude })),
      sentence: `${some(rows.length, 'driver')} handed in ${aed(total)} on ${on}. ${dry ? `${rows.length === 1 ? 'It' : 'Each'} gets an entry and a receipt with its own number.` : `Receipts ${saved[0].entry.receipt_no} to ${saved.at(-1).entry.receipt_no}.`}${(await boxState(tq)).boxes.some((x) => x.count?.counted_on === on) ? ' The cash box was counted that day already. If the count came after this cash, say so on Office cash box.' : ''}` };
  }, { after: committed }));

  app.get('/api/cash/receipts', read(async (req) => {
    if (!blank(req.query.entry)) { const rows = await receiptsOf(q, 'l.id = $1::bigint', [id(req.query.entry, 'That entry')]); if (!rows.length) missing('That entry has no receipt: only cash a driver handed in has one.'); return { day: rows[0].on, receipts: rows }; }
    const on = day(req.query.day, 'The day');
    return { day: on, receipts: await receiptsOf(q, `l.effective_on = $1::date AND ${STANDING('l')}`, [on]) };
  }));

  /* ── what waits for a second person ────────────────────────────────── */
  app.get('/api/cash/waiting', read(async () => {
    const all = await asksOf(q); const limit = await costSetting(q, 'second_person_above', dubaiToday());
    return { limit: limit ? Number(limit.value) : 0, waiting: all.filter((a) => a.state === 'waiting'), answered: all.filter((a) => a.state !== 'waiting').slice(0, 20), box_waiting: (await q(`SELECT count(*)::int AS n FROM cash_box_move m WHERE ${MOVE_WAITS('m')}`))[0].n };
  }));
  const moveFor = async (tq, v) => {
    const [m] = await tq(`SELECT m.*, m.amount::float AS size, to_char(m.on_day, 'YYYY-MM-DD') AS on, ${MOVE_WAITS('m')} AS waits FROM cash_box_move m WHERE m.id = $1::bigint FOR UPDATE`, [id(v, 'That line')]);
    if (!m) missing('There is no such line.'); if (m.undone_by) clash('That line was already taken back.'); if (m.refused_by) clash(`${sayWho(m.refused_by)} already answered it: ${m.refused_why}`);
    return m;
  };
  const answerMove = async (tq, b, by, answer) => {
    await lockBox(tq); const m = await moveFor(tq, b.id); if (!m.waits) clash('That line does not wait for anybody.'); const mine = same(by, m.entered_by); const what = `${aed(m.size)} paid out for ${m.what}`;
    if (answer === 'approve') {
      refuseOwn(no, by, m.entered_by, 'A second person must approve it: you typed it yourself.');
      const shut = await closedMonthRefusal(tq, [m.on]); if (shut) clash(shut);
      await tq(`UPDATE cash_box_move SET approved_by = $2, approved_at = now() WHERE id = $1`, [m.id, by]);
      return { id: Number(m.id), sentence: `Approved: ${what}. It comes out of the box now, and it waits for Finance to put it in the cost book.` };
    }
    if (answer === 'withdraw' && !mine) no('Only the person who typed it can take it back. Turn it down instead.');
    if (answer === 'refuse' && mine) no('You typed it yourself. Take it back instead.');
    await tq(`UPDATE cash_box_move SET refused_by = $2, refused_at = now(), refused_why = $3 WHERE id = $1`, [m.id, by, reason(b.why, answer === 'refuse' ? 'Say why it is turned down.' : 'Say why it is taken back.')]);
    return { id: Number(m.id), sentence: `${answer === 'refuse' ? 'Turned down' : 'Taken back'}: ${what}. The box does not change.` };
  };
  const answerOf = (allowed) => async (tq, b, by, { dry, ip }) => {
    const answer = allowed.length === 1 ? allowed[0] : String(b.answer || ''); if (!allowed.includes(answer)) no('Say whether you approve it or not.');
    if (b.what === 'move') return answerMove(tq, b, by, answer);
    if (b.what !== 'ask') no('Say what you answer.');
    const out = await answerAsk(tq, { id: id(b.id, 'That request'), answer, why: b.why }, by, { ip, dry, write: ledgerTools.write, kit });
    return { [SENT]: out.entry ? [out.entry] : [], id: out.id, sentence: out.sentence, entry_id: dry ? null : out.entry ? Number(out.entry.id) : null };
  };
  app.post('/api/cash/answer', write(answerOf(['approve', 'refuse']), { after: committed }));
  app.post('/api/cash/withdraw', write(answerOf(['withdraw'])));

  /* ── the office cash box ───────────────────────────────────────────── */
  app.get('/api/cash/box', read(async () => {
    const st = await boxState(q); const today = dubaiToday(); const limit = await costSetting(q, 'second_person_above', today);
    const moves = (await q(movesSql(`m.on_day >= $1::date - 60 OR ${MOVE_WAITS('m')} OR ${NO_COST_YET('m')}`), [today])).map(moveOut); const counts = await countsOf(q, st.setting); const newest = new Map(); for (const c of counts) if (!newest.has(c.box)) newest.set(c.box, c.id);
    return { today, setting: { per_fleet: st.setting.per_fleet, why: st.setting.why, set_by: st.setting.set_by, set_on: st.setting.set_on }, limit: limit ? Number(limit.value) : 0, pieces: PIECES,
      boxes: st.boxes.map((x) => ({ box: x.box, name: x.name, should_hold: x.should_hold, why: x.count ? null : 'the box was never counted, so nobody can say what is in it', came_in: x.came_in, went_out: x.went_out, lines: x.lines, settled: x.settled,
        count: x.count ? { id: x.count.id, on: x.count.counted_on, at: x.count.entered_on, total: x.count.total, by: x.count.counted_by } : null, counted_today: x.count?.counted_on === today })),
      no_box: st.no_box, moves, counts: counts.map(({ recent, entered_at: _at, ...c }) => ({ ...c, name: st.boxes.find((x) => x.box === c.box)?.name || c.box, last: newest.get(c.box) === c.id })),
      wants_cost: moves.filter((m) => m.wants_cost).length, waiting: moves.filter((m) => m.state === 'waiting').length };
  }));
  const boxFor = async (tq, v) => { const boxes = await boxesOf(tq, await boxSetting(tq)); const x = boxes.length === 1 && blank(v) ? boxes[0] : boxes.find((y) => y.box === String(v || '')); if (!x) no('Choose the box.'); return x; };

  app.post('/api/cash/box/move', write(async (tq, b, by, { dry, ip }) => {
    await lockBox(tq); const x = await boxFor(tq, b.box); const kind = String(b.kind || ''); if (!MOVE_KINDS[kind]) no('Say what happened to the cash.');
    const today = dubaiToday(); const on = day(b.on_day, 'The day'); if (on > today) no('That day has not come yet.'); const shut = await closedMonthRefusal(tq, [on]); if (shut) clash(shut);
    const amount = money(b.amount, 'The amount'); const fromBank = kind === 'put_in' && b.from_bank === true;
    const what = text(b.what, 'What it was for', 200) || (kind === 'to_bank' ? 'Cash taken to the bank' : fromBank ? 'Cash taken out of the bank' : null); if (!what || what.length < 3) no(kind === 'paid' ? 'Say what was bought or paid, in a few words.' : 'Say where the money came from, in a few words.');
    const paidTo = kind === 'paid' ? text(b.paid_to, 'The name', 120) : null; const invoice = kind === 'paid' ? text(b.invoice_number, 'The invoice number', 60) : null;
    const state = (await boxState(tq)).boxes.find((y) => y.box === x.box); const out = kind !== 'put_in'; const checks = [];
    const [twin] = await tq(`SELECT m.id, m.entered_by, m.what FROM cash_box_move m WHERE m.box = $1 AND m.kind = $2 AND m.amount = $3::numeric AND m.on_day = $4::date AND m.undone_by IS NULL AND m.refused_by IS NULL ORDER BY m.id DESC LIMIT 1`, [x.box, kind, amount, on]);
    if (twin && b.allow_duplicate !== true) clash(`${aed(amount)} is already written down once for ${on}: ${twin.what}, typed by ${sayWho(twin.entered_by)}. Is this a second, real one?`, { ask_duplicate: true });
    /* A bill of a shop paid from the box and typed twice: as cash here and as
       a cost there. The number is asked for so that it can be found. */
    if (invoice) { const [had] = await tq(`SELECT e.id, s.name FROM cost_entry e LEFT JOIN supplier s ON s.id = e.supplier_id WHERE lower(e.invoice_number) = lower($1) AND e.gross = $2::numeric AND e.reverses_id IS NULL AND e.refused_by IS NULL AND NOT ${UNDONE('e')} LIMIT 1`, [invoice, amount]);
      if (had) checks.push({ ok: false, text: `Bill ${invoice} of ${aed(amount)} is already in the cost book. Finance says that this cash paid it, so that it counts once.` }); }
    /* The limit is of a day here too (api/ledger_ask.js): what the same shop was
       paid that day, or the same person wrote down, and nobody else approved. */
    const day1 = kind === 'paid' ? (await tq(`SELECT coalesce(sum(m.amount) FILTER (WHERE $3::text IS NOT NULL AND lower(btrim(m.paid_to)) = lower($3)), 0)::float AS shop, coalesce(sum(m.amount) FILTER (WHERE lower(m.entered_by) = lower($2)), 0)::float AS mine
        FROM cash_box_move m WHERE m.kind = 'paid' AND m.on_day = $1::date AND m.undone_by IS NULL AND m.refused_by IS NULL AND m.approved_by IS NULL`, [on, by, paidTo]))[0] : null;
    const before1 = day1 ? Math.max(day1.shop, day1.mine) : 0;
    const need = kind === 'paid' ? await costTools.second(tq, { second_person: 'above_limit' }, r2(amount + before1), on) : { needs: false, why: 'Only cash paid out needs a second person.' };
    if (need.needs && amount <= need.limit) need.why = `With the ${aed(before1)} ${day1.shop >= day1.mine ? `already paid to ${paidTo} for that day` : 'you already wrote down for that day'} it comes to ${aed(r2(amount + before1))}, above ${aed(need.limit)}.`;
    const holds = state.should_hold; const settled = state.count && on < state.count.counted_on;
    if (out && holds != null && !settled && amount > holds + 0.005 && b.more_ok !== true) clash(`The box should hold ${aed(holds)}, and this is ${aed(amount)}. Is it right?`, { ask_more: true });
    const pic = await costTools.proof(tq, { label: 'Cash paid out', needs_proof: kind === 'paid' }, b, dry);
    if (pic.used) checks.push({ ok: false, text: `The same picture is already on ${some(pic.used, 'other entry', 'other entries')}.` });
    if (kind === 'paid') checks.push({ ok: !need.needs, text: need.needs ? `${need.why} It waits for a second person, and the money stays in the box until then.` : need.why }, { ok: true, text: 'It is in no cost yet. Finance puts it in the cost book from here.' });
    if (kind === 'to_bank' || fromBank) checks.push({ ok: true, text: 'The bank\u2019s own line is matched to it on Bank match when the statement comes.' });
    if (state.count && on === state.count.counted_on) checks.push({ ok: false, text: `The box was counted that day already. If the count came after this, say so on the line, under In and out since the last count.` });
    if (settled) checks.push({ ok: false, text: `The box was counted on ${state.count.counted_on}, after this day. The count already has it, so what should be in the box does not change.` });
    const [row] = await tq(`INSERT INTO cash_box_move (box, kind, amount, on_day, what, paid_to, invoice_number, from_bank, receipt_sha, no_proof_why, needs_second, second_why, entered_by, entered_ip) VALUES ($1,$2,$3::numeric,$4::date,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) RETURNING id`,
      [x.box, kind, amount, on, what, paidTo, invoice, fromBank, pic.sha, pic.why, need.needs, need.why, by, ip]);
    const after = holds == null || settled || need.needs ? holds : r2(holds + (out ? -amount : amount));
    return { id: dry ? null : Number(row.id), box: x.box, needs_second: need.needs, before: holds, after, checks,
      sentence: `${MOVE_KINDS[kind]}: ${aed(amount)} on ${on}, ${what}${paidTo ? `, to ${paidTo}` : ''}. ${need.needs ? 'It waits for a second person.' : holds == null ? 'The box was never counted, so what should be in it is not known.' : `The box should hold ${aed(after)}${after === holds ? ', as before' : `. It was ${aed(holds)}`}.`}` };
  }));

  app.post('/api/cash/box/count', write(async (tq, b, by, { dry, ip }) => {
    await lockBox(tq); const x = await boxFor(tq, b.box);
    if (!blank(b.line)) { // no count: whether a line of that day was in the last one
      const s = (await boxState(tq)).boxes.find((y) => y.box === x.box); const l = [...s.lines, ...s.settled].find((y) => y.key === String(b.line)); const was = b.was_in === true;
      if (!s.count || !l || l.on !== s.count.counted_on) clash('That line is not of the day of the last count. Load the page again.'); if (s.settled.includes(l) === was) clash('That is what the box says already.');
      await tq(`INSERT INTO cash_box_seen (count_id, key, was_in, by_whom) VALUES ($1, $2, $3, $4)`, [s.count.id, l.key, was, by]); const now = r2(s.should_hold + (was ? -l.amount : l.amount));
      return { id: s.count.id, sentence: `The count of ${s.count.counted_on} came ${was ? 'after' : 'before'} this: ${l.what.toLowerCase()}, ${aed(Math.abs(l.amount))}. The box should hold ${aed(now)}. It was ${aed(s.should_hold)}.` };
    } const given = b.pieces && typeof b.pieces === 'object' ? b.pieces : {}; const pieces = {}; let fils = 0;
    for (const p of PIECES) { const s = String(given[p] ?? '').trim(); if (!s) continue; if (!/^\d{1,6}$/.test(s)) no(`How many of AED ${p} must be a whole number.`); if (Number(s)) { pieces[p] = Number(s); fils += Math.round(p * 100) * Number(s); } }
    if (Object.keys(given).some((k) => !PIECES.includes(Number(k)))) no('One of the notes is not one we know.');
    if (!fils && b.empty !== true) clash('No note and no coin is typed. Is the box empty?', { ask_empty: true });
    const who = text(b.counted_by, 'The name', 80); if (!who) no('Say who counted the box.');
    const s = (await boxState(tq)).boxes.find((y) => y.box === x.box); const total = r2(fils / 100); const expected = s.should_hold; const diff = expected == null ? null : r2(total - expected);
    const [w] = await tq(`SELECT count(*)::int AS n FROM cash_box_move m WHERE m.box = $1 AND ${MOVE_WAITS('m')}`, [x.box]);
    const said = `${x.name} holds ${aed(total)}. ${expected == null ? 'It is the first count, so there is nothing to compare it with.' : diff === 0 ? 'That is what it should hold.' : `It should hold ${aed(expected)}: ${aed(Math.abs(diff))} ${diff > 0 ? 'more' : 'less'}.`}`;
    if (diff && (blank(b.why) || String(b.why).trim().length < 3)) clash(`${said} Say why, as far as you know.`, { ask_why: true, total, expected, difference: diff });
    const [row] = await tq(`INSERT INTO cash_box_count (box, counted_on, pieces, total, expected, came_in, went_out, difference, why, counted_by, recent, entered_by, entered_ip) VALUES ($1, $2::date, $3::jsonb, $4::numeric, $5::numeric, $6::numeric, $7::numeric, $8::numeric, $9, $10, $11::text[], $12, $13) RETURNING id`,
      [x.box, dubaiToday(), JSON.stringify(pieces), total, expected, expected == null ? null : s.came_in, expected == null ? null : s.went_out, diff, diff ? text(b.why, 'The reason') : null, who, s.recent, by, ip]);
    return { id: dry ? null : Number(row.id), total, expected, difference: diff, checks: [...(expected == null ? [] : [{ ok: diff === 0, text: diff === 0 ? 'The count is what the box should hold.' : `${aed(Math.abs(diff))} ${diff > 0 ? 'more' : 'less'} than it should hold. The reason is kept with it.` }]), ...(w.n ? [{ ok: false, text: `${some(w.n, 'payment')} out of this box ${w.n === 1 ? 'waits' : 'wait'} for a second person. That money should still be in the box.` }] : [])], sentence: said };
  }));

  app.post('/api/cash/box/undo', write(async (tq, b, by) => {
    await lockBox(tq);
    if (b.what === 'count') {
      const [c] = await tq(`SELECT id, box, total::float AS total, to_char(counted_on, 'YYYY-MM-DD') AS on, undone_by FROM cash_box_count WHERE id = $1::bigint FOR UPDATE`, [id(b.id, 'That count')]); if (!c) missing('There is no such count.'); if (c.undone_by) clash('That count was already taken back.');
      const [later] = await tq(`SELECT 1 AS x FROM cash_box_count WHERE box = $1 AND id > $2 AND undone_by IS NULL`, [c.box, c.id]); if (later) clash('The box was counted again after it. Only the last count can be taken back.');
      await tq(`UPDATE cash_box_count SET undone_by = $2, undone_at = now(), undone_why = $3 WHERE id = $1`, [c.id, by, reason(b.why, 'Say why the count is taken back.')]);
      return { id: Number(c.id), sentence: `The count of ${c.on}, ${aed(c.total)}, is taken back. What the box should hold starts from the count before it.` };
    }
    const m = await moveFor(tq, b.id); if (m.waits) clash('That line waits for a second person. Take it back there.');
    const [made] = await tq(movesSql('m.id = $1::bigint'), [m.id]);
    if (made.cost) clash(`Finance has it ${made.cost.entry_id ? `in the cost book as cost ${made.cost.entry_id}` : `as payment ${made.cost.payment_id}`}. That is undone first, here on the same line.`);
    if (made.bank_on) clash(`The bank shows it on ${made.bank_on}. Undo that match first, on Bank match.`);
    const shut = await closedMonthRefusal(tq, [m.on]); if (shut) clash(shut);
    const before = (await boxState(tq)).boxes.find((y) => y.box === m.box)?.should_hold ?? null;
    await tq(`UPDATE cash_box_move SET undone_by = $2, undone_at = now(), undone_why = $3 WHERE id = $1`, [m.id, by, reason(b.why, 'Say why it is taken back.')]);
    const after = (await boxState(tq)).boxes.find((y) => y.box === m.box)?.should_hold ?? null;
    return { id: Number(m.id), sentence: `${MOVE_KINDS[m.kind]}, ${aed(m.size)} on ${m.on}, is taken back. ${before == null ? 'The box was never counted, so what should be in it is not known.' : before === after ? 'The box was counted after it, so what it should hold does not change. If the money came back, write it down as money put in.' : `The box should hold ${aed(after)}. It was ${aed(before)}.`}` };
  }));

  app.post('/api/cash/box/setting', write(async (tq, b, by) => {
    await lockBox(tq); const now = await boxSetting(tq); const want = b.per_fleet === true || b.per_fleet === 'true'; if (want === now.per_fleet) clash(want ? 'Each fleet already has its own box.' : 'There is one box already.');
    const w = reason(b.why, 'Say why it changes.'); const open = await tq(`SELECT 1 AS x FROM cash_box_move m WHERE ${MOVE_WAITS('m')} LIMIT 1`); if (open.length) clash('A payment out of the box waits for a second person. It is answered first.');
    await tq(`INSERT INTO cash_box_setting (per_fleet, why, set_by) VALUES ($1, $2, $3)`, [want, w, by]);
    return { sentence: `${want ? 'Each fleet has its own cash box from now on' : 'There is one cash box for the company from now on'}. Count ${want ? 'each of them' : 'it'} once: until then nobody can say what should be in ${want ? 'them' : 'it'}. The old counts stay on the list.` };
  }));

  /* ── from cash paid out to a cost ──────────────────────────────────── */
  const purchase = async (rq, v, lock = false) => {
    const [m] = (await rq(`${movesSql('m.id = $1::bigint')}`, [id(v, 'That purchase')])).map(moveOut); if (!m || m.kind !== 'paid') missing('There is no such purchase.');
    if (lock) { if (m.state === 'waiting') clash('It waits for a second person first.'); if (m.state !== 'counts') clash('That line was taken back.'); if (m.cost && !m.cost.unpaid) clash(`It is already ${m.cost.entry_id ? `cost ${m.cost.entry_id}` : `payment ${m.cost.payment_id}`}.`); }
    return m;
  };
  /* What this cash may already be: a bill of a supplier that is still open, a
     payment in cash typed on Suppliers, a cost of the same amount. */
  const mayBe = async (rq, m) => {
    const { bills } = await payeesOf(rq, dubaiToday());
    return { bills: bills.filter((x) => x.left > 0 && r2(x.left - (x.paying || 0)) >= m.amount).map((x) => ({ key: x.key, payee: x.payee, supplier: x.supplier, number: x.number, day: x.bill_date, left: x.left, waits: x.state === 'waiting' })).sort((a, b) => Math.abs(a.left - m.amount) - Math.abs(b.left - m.amount)).slice(0, 60),
      payments: (await rq(`SELECT p.id, to_char(p.paid_on, 'YYYY-MM-DD') AS on, coalesce(s.name, g.name) AS supplier, p.amount::float AS amount FROM supplier_payment p LEFT JOIN supplier s ON s.id = p.supplier_id LEFT JOIN garage g ON g.id = p.garage_id
          WHERE p.way = 'cash' AND p.amount = $1::numeric AND ${PAID('p')} AND NOT EXISTS (SELECT 1 FROM cash_box_cost k WHERE k.payment_id = p.id) AND abs(p.paid_on - $2::date) <= 31 ORDER BY abs(p.paid_on - $2::date), p.id LIMIT 10`, [m.amount, m.on])).map((p) => ({ ...p, id: Number(p.id) })),
      costs: (await rq(`SELECT e.id, to_char(e.bill_date, 'YYYY-MM-DD') AS on, c.label, e.description, e.gross::float AS amount FROM cost_entry e JOIN cost_category c ON c.code = e.category
          WHERE e.gross = $1::numeric AND e.supplier_id IS NULL AND e.reverses_id IS NULL AND ${COUNTED('e')} AND NOT ${UNDONE('e')} AND e.category NOT IN ('payroll_total', 'office_staff') AND NOT EXISTS (SELECT 1 FROM cash_box_cost k WHERE k.entry_id = e.id)
            AND NOT EXISTS (SELECT 1 FROM bank_match b WHERE b.kind = 'cost' AND b.target = e.id::text AND b.undone_at IS NULL) AND abs(e.bill_date - $2::date) <= 31 ORDER BY abs(e.bill_date - $2::date), e.id LIMIT 10`, [m.amount, m.on])).map((c) => ({ ...c, id: Number(c.id) })) };
  };
  app.get('/api/cash/box/purchase', read(async (req) => { const m = await purchase(q, req.query.id); return { purchase: m, ...(m.wants_cost ? await mayBe(q, m) : { bills: [], payments: [], costs: [] }) }; }));

  const payFromBox = async (tq, { payee, amount, on, note, sha, by, ip, part }) => {
    /* As on Suppliers: a payment is not dated in a month that is closed. */
    const shut = await closedMonthRefusal(tq, [on]); if (shut) clash(shut);
    const [sid, gid] = payee[0] === 's' ? [payee.slice(1), null] : [null, payee.slice(1)];
    const [p] = await tq(`INSERT INTO supplier_payment (supplier_id, garage_id, paid_on, amount, way, reference, note, receipt_sha, needs_second, second_why, entered_by, entered_ip) VALUES ($1::bigint,$2::bigint,$3::date,$4::numeric,'cash','office cash box',$5,$6,false,'A second person is asked at the cash box.',$7,$8) RETURNING id`, [sid, gid, on, amount, note, sha, by, ip]);
    await tq(`INSERT INTO supplier_payment_part (payment_id, entry_id, garage_invoice_id, amount) VALUES ($1, $2::bigint, $3::bigint, $4::numeric)`, [p.id, part[0] === 'c' ? part.slice(1) : null, part[0] === 'g' ? part.slice(1) : null, amount]);
    return Number(p.id);
  };
  app.post('/api/cash/box/cost', write(async (tq, b, by, { dry, ip }) => {
    await costTools.oneAtATime(tq); await lockBox(tq); const m = await purchase(tq, b.id, true); const how = String(b.how || 'new');
    /* The cost stands and only its payment was undone: the cash pays that bill
       again, and is no second cost. */
    if (m.cost && (how !== 'bill' || String(b.bill) !== `c${m.cost.entry_id}`)) clash(`It is cost ${m.cost.entry_id} already, and that bill is open again. Choose the bill.`);
    const link = async (entry, payment) => tq(`INSERT INTO cash_box_cost (move_id, entry_id, payment_id, by_whom) VALUES ($1, $2, $3, $4)`, [m.id, entry, payment, by]);
    if (how === 'new') {
      const vat = blank(b.vat) ? no('Type the VAT printed on the bill. Type 0 if it shows none.') : money(b.vat, 'The VAT', { zero: true }); const net = r2(m.amount - vat); if (net <= 0) no('The VAT is more than the amount paid.');
      /* The cost book's own function, with the cash desk's paper and day. */
      const c = await costTools.record(tq, { ...b, id: undefined, bill_date: m.on, service_from: b.service_from || null, service_to: b.service_to || null, net: String(net), vat: String(vat), description: text(b.description, 'What it was for') || m.what, invoice_number: b.invoice_number ?? m.invoice_number, receipt_sha: m.receipt_sha, no_proof_why: m.no_proof_why }, by, { dry: false, fleet: null, ip });
      const [e] = await tq(`SELECT id, supplier_id FROM cost_entry WHERE id = $1`, [c.id]);
      const pay = e.supplier_id ? await payFromBox(tq, { payee: `s${e.supplier_id}`, amount: m.amount, on: m.on, note: m.what, sha: m.receipt_sha, by, ip, part: `c${e.id}` }) : null;
      await link(e.id, pay);
      return { id: dry ? null : Number(e.id), entry_id: dry ? null : Number(e.id), payment_id: dry ? null : pay, needs_second: c.needs_second, effect: c.effect, label: c.label, for: c.for, checks: [...c.checks, ...(pay ? [{ ok: true, text: 'The bill is written down as paid in cash from the box, so nothing is owed for it.' }] : [])], sentence: `${c.sentence} The cash that left the box is this cost, and counts once.` };
    }
    const can = await mayBe(tq, m);
    if (how === 'bill') {
      const x = can.bills.find((y) => y.key === String(b.bill || '')); if (!x) clash('That bill is not open any more, or has less left than was paid. Load the page again.');
      if (x.waits) clash(`Bill ${x.number || x.key} still waits for a second person. It is approved first, then this cash pays it.`);
      const pay = await payFromBox(tq, { payee: x.payee, amount: m.amount, on: m.on, note: m.what, sha: m.receipt_sha, by, ip, part: x.key }); await link(m.cost ? m.cost.entry_id : null, pay);
      return { id: dry ? null : pay, payment_id: dry ? null : pay, checks: [{ ok: true, text: `The bill is a cost already, so ${aed(m.amount)} adds no cost.` }], sentence: `The cash paid bill ${x.number || x.key} of ${x.supplier}. ${aed(r2(x.left - m.amount))} of it is left to pay.` };
    }
    if (how === 'payment') { const x = can.payments.find((y) => y.id === Number(b.payment_id)); if (!x) clash('That payment is not there any more. Load the page again.'); await link(null, x.id); return { id: dry ? null : x.id, payment_id: x.id, checks: [{ ok: true, text: 'It was in the box twice, once from here and once from Suppliers. It counts once now.' }], sentence: `The cash is payment ${x.id} to ${x.supplier}, which was already recorded.` }; }
    if (how === 'cost') { const x = can.costs.find((y) => y.id === Number(b.entry_id)); if (!x) clash('That cost is not there any more. Load the page again.'); await link(x.id, null); return { id: dry ? null : x.id, entry_id: x.id, checks: [{ ok: true, text: 'No cost is added.' }], sentence: `The cash is cost ${x.id}, ${x.label.toLowerCase()} of ${x.on}, which was already recorded.` }; }
    return no('Say what this cash was: a new cost, a bill, or something already recorded.');
  }));
  /* What Finance said is taken back in one step too: the payment, then the
     cost by the cost book's own second line. */
  app.post('/api/cash/box/cost/undo', write(async (tq, b, by, { dry, ip }) => {
    await costTools.oneAtATime(tq); await lockBox(tq); const m = await purchase(tq, b.id); if (!m.cost) clash('Finance has not put it in the cost book.'); const why = reason(b.why, 'Say why it is undone.');
    const [k] = await tq(`SELECT id, entry_id, payment_id, (SELECT p.reference = 'office cash box' FROM supplier_payment p WHERE p.id = payment_id) AS ours, (SELECT e.receipt_sha IS NOT DISTINCT FROM $2 AND e.bill_date = $3::date AND e.entered_at = c.at FROM cost_entry e WHERE e.id = entry_id) AS made FROM cash_box_cost c WHERE id = $1`, [m.cost.link, m.receipt_sha, m.on]);
    if (!k.ours && !k.made) clash(`It was recorded by itself, not from here. Undo ${k.entry_id ? `cost ${k.entry_id} in the cost book` : `payment ${k.payment_id} on Suppliers`}.`);
    if (k.payment_id && k.ours) { const shut = await closedMonthRefusal(tq, [m.on]); if (shut) clash(shut); await tq(`UPDATE supplier_payment SET undone_by = $2, undone_at = now(), undone_why = $3 WHERE id = $1`, [k.payment_id, by, why]); }
    let said = 'The payment is undone and the bill is open again.'; let need = false;
    if (k.entry_id) {
      const waits = m.cost.waits;
      const r = waits ? await costTools.answer(tq, { id: k.entry_id, answer: 'refuse', why }, by, { fleet: null, ip }) : await costTools.reverse(tq, { id: k.entry_id, why }, by, { dry, fleet: null, ip });
      need = Boolean(r.needs_second); said = r.sentence;
    }
    return { id: m.id, needs_second: need, sentence: `${said} The cash that left the box waits for Finance again${need ? ' once a second person approves that' : ''}.` };
  }));
}
