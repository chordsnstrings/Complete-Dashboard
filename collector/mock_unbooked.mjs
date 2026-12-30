/* UNAUTHORIZED TRIPS AS CASES, MADE UP — every /api/unbooked route, answered
   from rows in memory, for the practice server (mockapi.mjs) and the browser
   suites.
   ─────────────────────────────────────────────────────────────────────────
   No real car, driver, place or amount. The POSTs work until the process ends,
   so a form is proved by what the page shows next. A list row is made by the
   server's own caseRow() from a row of the same columns, so the practice
   answer cannot have another shape. The refusals a page must live with are
   kept: nobody named, a driver who said "not me", more money than was agreed,
   the same person agreeing and writing off. */
import { caseRow, waitOf } from './api/unbooked_sql.js';
import { RULES, RULE, checkRule, rulesOn, moneyOf, stepOf, OPEN_STATUSES, WAYS, WAY_LABEL, REFUSED_LABEL, ANSWER_LABEL, PLACE_LABEL } from './api/public/unbooked_model.js';
import { dubaiDay } from './api/public/tz.js';

const DAY = 864e5;
const PEOPLE = ['ahsan', 'haseeb', 'hossam', 'shohaib'];
const today = () => dubaiDay();
const day = (n) => dubaiDay(new Date(Date.parse(`${today()}T08:00:00Z`) + n * DAY));
const at = (n, hm = '10:00') => new Date(`${day(n)}T${hm}:00+04:00`).toISOString();
const aed = (v) => `AED ${Number(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export function mountUnbookedMocks(app) {
  /* The rules, with a start day that has passed: a practice list with nothing
     in it proves nothing. The real one starts on 1 January 2027. */
  const ruleRows = [{ id: 1, code: 'start_day', value: day(-60), from_day: day(-60), set_by: 'shohaib', set_at: at(-60), note: 'Practice server' }];
  const rules = () => rulesOn(ruleRows, today());
  const drivers = Object.fromEntries(Array.from({ length: 9 }, (_, i) => [101 + i, `Driver ${i + 1}`]));
  const areas = ['Area One', 'Area Two', 'Area Three', 'Area Four', 'Area Five'];
  let ids = 700; const next = () => { ids += 1; return ids; };
  const events = []; const money = [];
  const ev = (case_id, when, by_whom, what, to_status = null, note = null, detail = {}) => events.push({ id: next(), case_id, at: when, by_whom, what, from_status: null, to_status, note, detail });
  const cases = [];
  const make = (o) => {
    const i = cases.length; const n = i + 1; const start = at(o.ago, o.hm || '14:10'); const min = 20 + (i % 5) * 7; const km = 9 + (i % 7) * 3.4;
    const who = o.who === null ? null : o.who || 101 + (i % 6);
    const c = {
      id: 400 + n, plate: `X${20000 + n}`, fleet_id: n % 4 ? 'ecosine' : 'egari', started_at: start, ended_at: new Date(Date.parse(start) + min * 6e4).toISOString(),
      grade: o.grade || 'strong', status: o.status || 'found', opened_at: o.opened || new Date(Date.parse(start) + 3 * 36e5).toISOString(),
      reviewed_at: null, reviewed_by: null, asked_at: null, asked_by: null, asked_how: null, answered_at: null, answer: null, answer_note: null, blocked: false,
      decided_at: null, decided_by: null, agreed_aed: null, agreed_way: null, refused_why: null, booking_platform: null, booking_id: null, booking_found_at: null,
      choose_one: false, chosen_at: null, chosen_by: null, est_low: Math.round(km * 3.1), est_high: Math.round(km * 4.9), est_basis: i % 3 === 2 ? 'same_distance' : 'same_trip', est_bookings: 12 + i,
      person_id: who, person_name: who ? drivers[who] : null, person_how: who ? 'evidence' : null, ...o.set,
      evidence: { source: 'fms_live', sources: o.grade === 'possible' ? ['fms_trip'] : i % 2 ? ['fms_live'] : ['fms_live', 'fms_trip'], km: Math.round(km * 10) / 10, minutes: min, top_speed: 84, readings: 14, passengers: 1,
        start: { lat: 25.1, lng: 55.2, area: areas[i % 5] }, end: { lat: 25.2, lng: 55.3, area: areas[(i + 2) % 5] },
        nearest: { platform: 'uber', booking: `b-${n}`, minutes: who ? 41 : 48 + i }, driver: { tier: who ? 'bracketed' : 'unknown', name: who ? drivers[who] : null, on_record: Boolean(who), candidates: [], before_min: 41, after_min: 66 },
        failed: o.grade === 'possible' ? [who ? 'no_seat' : 'no_driver'] : [], two_trackers: false, platforms: ['uber', 'bolt'], not_collected: [] },
    };
    if (c.est_basis && o.noEst) Object.assign(c, { est_low: null, est_high: null, est_basis: null, est_bookings: null });
    cases.push(c); ev(c.id, c.opened_at, 'the app', 'opened', 'found', null, { grade: c.grade });
    return c;
  };
  const asked = (c, ago, by = 'hossam') => { Object.assign(c, { status: 'asked', reviewed_at: at(ago, '09:00'), reviewed_by: by, asked_at: at(ago, '09:30'), asked_by: by, asked_how: 'person' }); ev(c.id, c.asked_at, by, 'asked', 'asked', null, { how: 'person' }); return c; };
  const answered = (c, ago, answer = 'paid', note = null) => { Object.assign(c, { status: 'answered', answered_at: at(ago, '11:00'), answer, answer_note: note, blocked: answer === 'not_me' }); ev(c.id, c.answered_at, 'hossam', 'answered', 'answered', note, { answer }); return c; };
  const agreed = (c, ago, amount, way = 'cash', by = 'hossam') => { Object.assign(c, { status: 'confirmed', agreed_aed: amount, agreed_way: way, decided_at: at(ago, '12:00'), decided_by: by }); ev(c.id, c.decided_at, by, 'agreed', 'confirmed', null, { amount, way }); return c; };
  const refused = (c, ago, why, note = null) => { Object.assign(c, { status: 'refused', refused_why: why, decided_at: at(ago, '12:00'), decided_by: 'haseeb' }); ev(c.id, c.decided_at, 'haseeb', 'refused', 'refused', note, { why }); return c; };
  const pay = (c, ago, amount, o = {}) => { const m = { id: next(), case_id: c.id, kind: 'received', amount, way: 'cash', received_on: day(ago), receipt_no: `R-${ids}`, proof_sha: 'c'.repeat(64), bank_ref: null, note: null, by_whom: 'ahsan', at: at(ago, '16:00'), reverses_id: null, ...o }; money.push(m); ev(c.id, m.at, m.by_whom, m.kind, 'confirmed', m.note, { amount, way: m.way, day: m.received_on }); return c; };

  make({ ago: -1 }); make({ ago: -1, hm: '21:40' }); make({ ago: -2, grade: 'possible' }); make({ ago: -2, grade: 'possible', who: null }); make({ ago: -4, noEst: true });
  asked(make({ ago: -5 }), -4); asked(make({ ago: -2 }), -1);
  answered(asked(make({ ago: -6 }), -5), -4, 'paid', 'Took seventy in cash'); answered(asked(make({ ago: -5 }), -4), -3, 'not_me');
  agreed(answered(asked(make({ ago: -8 }), -7), -6), -5, 70);
  pay(agreed(answered(asked(make({ ago: -9 }), -8), -7), -7, 95), -6, 40);
  pay(agreed(answered(asked(make({ ago: -11 }), -10), -9), -9, 110), -8, 110);
  pay(agreed(answered(asked(make({ ago: -12 }), -11), -10), -10, 60), -9, 60, { way: 'bank', bank_ref: 'REF-20', proof_sha: null });
  pay(agreed(answered(asked(make({ ago: -14 }), -13), -12), -12, 80), -3, 80, { kind: 'written_off', way: null, receipt_no: null, proof_sha: null, note: 'He left the company', by_whom: 'shohaib' });
  refused(answered(asked(make({ ago: -10 }), -9), -8, 'not_paid'), -8, 'company'); refused(answered(asked(make({ ago: -7 }), -6), -6, 'not_paid'), -5, 'sensor_fault');
  { const c = make({ ago: -9 }); Object.assign(c, { status: 'explained', booking_platform: 'bolt', booking_id: 'b-900', booking_found_at: at(-8), decided_at: at(-8), decided_by: 'the app' }); ev(c.id, at(-8), 'the app', 'explained', 'explained', null, { platform: 'bolt', booking: 'b-900' }); }
  { const c = pay(agreed(answered(asked(make({ ago: -13 }), -12), -11), -11, 65), -10, 65); Object.assign(c, { choose_one: true, booking_platform: 'uber', booking_id: 'b-901', booking_found_at: at(-2) }); ev(c.id, at(-2), 'the app', 'choose_one', 'confirmed', null, { platform: 'uber', booking: 'b-901' }); }
  const aside = [['short', 21], ['near_booking', 17], ['known_place', 9], ['several_drivers', 6], ['several_tests', 5]].map(([why, n]) => ({ why, n }));
  let holds = [{ plate: 'X20031', held_from: at(-6), answers: 3 }];
  const places = [{ id: 'g11', kind: 'garage', name: 'Garage A, Main yard', lat: 25.1301, lng: 55.2301, radius_m: 150 }, { id: 'p1', kind: 'yard', name: 'Yard A', lat: 25.1502, lng: 55.2502, radius_m: 200 }];

  const sum = (id, kind) => money.filter((m) => m.case_id === id && m.kind === kind).reduce((a, m) => a + Math.round(m.amount * 100), 0) / 100;
  const full = (c) => ({ ...c, received: sum(c.id, 'received'), written_off: sum(c.id, 'written_off') });
  const row = (c) => caseRow(full(c), rules());
  const mine = (req, c) => !req.query.fleet || c.fleet_id === req.query.fleet;
  const refuse = (r, status, detail, x = {}) => r.status(status).json({ ok: false, error: { 400: 'invalid', 404: 'not_found', 409: 'conflict' }[status], detail, ...x });
  const SHOW = { review: (c) => ['found', 'reviewed'].includes(c.status), waiting: (c) => c.status === 'asked', decide: (c) => c.status === 'answered' || c.choose_one,
    agreed: (c) => c.status === 'confirmed', closed: (c) => ['refused', 'explained'].includes(c.status), all: () => true };

  app.get('/api/unbooked/cases', (req, r) => {
    const show = SHOW[req.query.show] ? req.query.show : 'review'; const R = rules(); const now = Date.now();
    const set = cases.filter((c) => mine(req, c)); const open = set.filter((c) => OPEN_STATUSES.includes(c.status));
    const of = (...s) => open.filter((c) => s.includes(c.status)); const late = (l) => l.filter((c) => waitOf(c, R, now)?.late).length;
    const list = set.filter(SHOW[show]).sort((a, b) => (['agreed', 'closed', 'all'].includes(show) ? b.started_at.localeCompare(a.started_at) : (b.grade === 'strong') - (a.grade === 'strong') || a.opened_at.localeCompare(b.opened_at)));
    r.json({ show, rows: list.map(row), shown: list.length, truncated: false,
      counts: { open: open.length, oldest_days: open.length ? Math.max(...open.map((c) => Math.floor((now - Date.parse(c.opened_at)) / DAY))) : null,
        review: of('found', 'reviewed').length, review_new: of('found').length, review_late: late(of('found', 'reviewed')), waiting: of('asked').length, waiting_late: late(of('asked')),
        decide: of('answered').length, decide_late: late(of('answered')), choose_one: set.filter((c) => c.choose_one).length,
        to_receive: set.filter((c) => c.status === 'confirmed' && !c.choose_one).map(row).filter((c) => c.still > 0).length },
      sensor_holds: holds, rules: R, start_day: R.start_day, started: R.start_day <= today() });
  });
  app.get('/api/unbooked/case', (req, r) => {
    const c = cases.find((x) => String(x.id) === String(req.query.id) && mine(req, x));
    if (!c) return r.status(404).json({ error: 'not_found', detail: 'There is no such case.' });
    const b = row(c);
    return r.json({ ...b, step: stepOf(c, b.still), evidence: c.evidence, reviewed_at: c.reviewed_at, reviewed_by: c.reviewed_by, asked_by: c.asked_by, answered_at: c.answered_at,
      answer_note: c.answer_note, decided_by: c.decided_by, agreed_way: c.agreed_way, person_how: c.person_how, verdict_now: null, booking_now: null,
      events: events.filter((e) => e.case_id === c.id).sort((a, z) => a.at.localeCompare(z.at)),
      money: money.filter((m) => m.case_id === c.id).map((m) => ({ ...m, undone: money.some((u) => u.reverses_id === m.id) })), rules: rules() });
  });
  app.get('/api/unbooked/to-receive', (req, r) => r.json({ rows: cases.filter((c) => c.status === 'confirmed' && !c.choose_one && mine(req, c)).map((c) => { const b = row(c);
    return { case_id: c.id, driver: b.driver, driver_id: b.driver_id, plate: c.plate, trip_at: c.started_at, agreed: b.agreed, agreed_way: c.agreed_way, agreed_on: c.decided_at, agreed_by: c.decided_by, received: b.received, written_off: b.written_off, still: b.still }; })
    .filter((c) => c.still > 0), second_person_aed: rules().second_person_aed }));

  const post = (path, fn) => app.post(path, (req, r) => { const b = req.body || {};
    if (!PEOPLE.includes(String(b.by || '').toLowerCase())) return refuse(r, 400, `Choose who is recording this: ${PEOPLE.join(', ')}. Or sign in.`);
    return fn(b, r, req); });
  post('/api/unbooked/case/step', (b, r) => {
    const c = cases.find((x) => x.id === Number(b.case_id)); if (!c) return refuse(r, 404, 'There is no such case.');
    const now = new Date().toISOString(); const by = b.by; const say = (what, s, extra = {}) => { ev(c.id, now, by, what, c.status, b.note || null, extra); return r.json({ ok: true, case_id: c.id, status: c.status, blocked: c.blocked, say: s }); };
    if (b.step === 'look') { Object.assign(c, { status: 'reviewed', reviewed_at: now, reviewed_by: by }); return say('reviewed', 'Marked as looked at.'); }
    if (b.step === 'name') { if (!b.note) return refuse(r, 400, 'Say how you know it was this driver.');
      Object.assign(c, { person_id: Number(b.person_id), person_name: b.person_name || drivers[b.person_id] || 'Driver', person_how: 'person', blocked: false, status: 'reviewed', reviewed_at: now, reviewed_by: by, asked_at: null, answered_at: null, answer: null, answer_note: null }); return say('named', 'The driver is named. He has not been asked yet.'); }
    if (b.step === 'ask') { if (c.blocked) return refuse(r, 409, 'The driver said it was not him. A person must name the driver before anybody is asked again.');
      if (c.person_id == null) return refuse(r, 409, 'No driver is named on this case. Name one first.');
      if (c.status === 'found' && c.grade !== 'strong') return refuse(r, 409, 'One test failed on this trip, so somebody must look at it before the driver is asked.');
      Object.assign(c, { status: 'asked', asked_at: now, asked_by: by, asked_how: 'person', answer: null, answer_note: null, answered_at: null }); return say('asked', `Recorded that you asked him. He has ${rules().answer_days} days to answer.`, { how: 'person' }); }
    if (b.step === 'answer') { if (!ANSWER_LABEL[b.answer]) return refuse(r, 400, 'Choose what he said.');
      Object.assign(c, { status: 'answered', answered_at: now, answer: b.answer, answer_note: b.note || null, blocked: b.answer === 'not_me' }); return say('answered', c.blocked ? 'Everything about this trip has stopped until a person has looked at who was driving.' : 'His answer is recorded.', { answer: b.answer }); }
    if (b.step === 'agree') { if (c.status !== 'answered' || c.blocked) return refuse(r, 409, 'Record his answer first.');
      const n = Number(String(b.amount).replace(/,/g, '')); if (!(n > 0)) return refuse(r, 400, 'The amount must be an amount in AED above nought, like 70.00.'); if (!WAY_LABEL[b.way]) return refuse(r, 400, 'Choose how it will be paid.');
      Object.assign(c, { status: 'confirmed', agreed_aed: n, agreed_way: b.way, decided_at: now, decided_by: by }); return say('agreed', `${aed(n)} is agreed. It counts when the money arrives, not before.`, { amount: n, way: b.way }); }
    if (b.step === 'refuse') { if (!REFUSED_LABEL[b.why]) return refuse(r, 400, 'Choose why it was not a paid trip.'); if (b.why === 'other' && !b.note) return refuse(r, 400, 'Say what it was, in a few words.');
      Object.assign(c, { status: 'refused', refused_why: b.why, blocked: false, decided_at: now, decided_by: by }); return say('refused', 'Closed. A trip that was not a paid one leaves no mark against the driver.', { why: b.why }); }
    if (b.step === 'reopen') { if (!b.note) return refuse(r, 400, 'Say why it is opened again.'); if (c.decided_by === by) return refuse(r, 409, 'You closed this one, so somebody else must open it again.');
      Object.assign(c, { status: 'reviewed', refused_why: null, agreed_aed: null, agreed_way: null, decided_at: null, decided_by: null }); return say('reopened', 'Open again. It is back in the list to review.'); }
    if (b.step === 'choose') { if (!b.note) return refuse(r, 400, 'Say how you know.');
      if (b.keep === 'booking' && sum(c.id, 'received') + sum(c.id, 'written_off') > 0) return refuse(r, 409, `${aed(sum(c.id, 'received'))} is recorded on this case. Undo that entry first, then choose the booking: the fare must not be in our figures twice.`);
      Object.assign(c, b.keep === 'booking' ? { status: 'explained', choose_one: false, agreed_aed: null } : { choose_one: false, chosen_at: now, chosen_by: by });
      return say(b.keep === 'booking' ? 'kept_booking' : 'kept_trip', b.keep === 'booking' ? 'Closed. The booking’s fare is already in our figures, and nothing is added for this trip.' : 'The booking is another trip. The money of this one counts again.'); }
    return refuse(r, 400, 'That is not a step this page knows.');
  });
  const monthSum = (m) => money.filter((x) => x.kind === 'received' && x.received_on.slice(0, 7) === m && !cases.find((c) => c.id === x.case_id)?.choose_one).reduce((a, x) => a + Math.round(x.amount * 100), 0) / 100;
  post('/api/unbooked/money', (b, r) => {
    const c = cases.find((x) => x.id === Number(b.case_id)); if (!c) return refuse(r, 404, 'There is no such case.');
    const dry = b.dry_run !== false; const kind = b.kind === 'written_off' ? 'written_off' : 'received'; const cur = row(c); const n = Number(String(b.amount ?? '').replace(/,/g, ''));
    if (c.choose_one || c.status !== 'confirmed') return refuse(r, 409, 'No amount is agreed for this trip, so no money can be recorded on it.');
    if (!(n > 0)) return refuse(r, 400, 'The amount must be an amount in AED above nought, like 70.00.');
    if (n > cur.still) return refuse(r, 409, `Only ${aed(cur.still)} is still to come on this trip.`);
    const on = kind === 'received' ? String(b.received_on || '') : today();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(on)) return refuse(r, 400, 'The day it was received must be a real date.'); if (on > today()) return refuse(r, 400, 'The day cannot be in the future.');
    if (kind === 'written_off' && !b.note) return refuse(r, 400, 'Say why this money will not come.');
    if (kind === 'written_off' && c.decided_by === b.by) return refuse(r, 409, 'You agreed the amount, so somebody else must write it off.');
    const w = WAYS.find((x) => x.code === b.way); if (kind === 'received' && !w) return refuse(r, 400, 'Choose how the money came.');
    if (kind === 'received' && w.proof === 'photo' && !b.proof_sha) return refuse(r, 400, 'Add a photo of the receipt.'); if (kind === 'received' && w.proof === 'bank' && !b.bank_ref) return refuse(r, 400, 'Enter the bank or card reference, so the money can be found on the statement.');
    const before = monthSum(on.slice(0, 7));
    const m = { id: next(), case_id: c.id, kind, amount: n, way: w?.code || null, received_on: on, receipt_no: b.receipt_no || null, proof_sha: b.proof_sha || null, bank_ref: b.bank_ref || null, note: b.note || null, by_whom: b.by, at: new Date().toISOString(), reverses_id: null };
    if (!dry) { money.push(m); ev(c.id, m.at, b.by, kind, c.status, m.note, { amount: n, way: m.way, day: on }); }
    const after = moneyOf(c.agreed_aed, [{ kind: 'received', amount: cur.received }, { kind: 'written_off', amount: cur.written_off }, { kind, amount: n }]);
    return r.json({ ok: true, ...(dry ? { dry_run: true } : {}), id: dry ? null : m.id, case_id: c.id, kind, amount: n, received_on: on, ...after,
      effect: kind === 'received' ? { month: on.slice(0, 7), recovered_before: before, recovered_after: Math.round((before + n) * 100) / 100, share_base_added: rules().share_found === 'on' ? n : 0, share_rule: rules().share_found, cash_in_hand: 'no_change' } : null,
      say: `${aed(n)} ${kind === 'received' ? 'received' : 'written off'}. ${after.still > 0 ? `${aed(after.still)} is still to come.` : 'Nothing more is to come on this trip.'}` });
  });
  post('/api/unbooked/money/undo', (b, r) => {
    const m = money.find((x) => x.id === Number(b.money_id)); if (!m) return refuse(r, 404, 'There is no such entry.'); if (!b.note) return refuse(r, 400, 'Say what was wrong with it.');
    if (m.reverses_id || money.some((x) => x.reverses_id === m.id)) return refuse(r, 409, 'That entry is already undone.');
    const c = cases.find((x) => x.id === m.case_id);
    if (b.dry_run === false) { const u = { ...m, id: next(), amount: -m.amount, reverses_id: m.id, note: b.note, by_whom: b.by, at: new Date().toISOString() }; money.push(u); ev(c.id, u.at, b.by, 'undone', c.status, b.note, { amount: m.amount, kind: m.kind }); }
    const cur = row(c); return r.json({ ok: true, ...(b.dry_run === false ? {} : { dry_run: true }), id: null, case_id: c.id, day: m.received_on, agreed: cur.agreed, received: cur.received, written_off: cur.written_off, still: cur.still, say: `${aed(m.amount)} is undone. Both lines stay on the case.` });
  });

  app.get('/api/unbooked/month', (req, r) => {
    const mth = /^\d{4}-\d{2}$/.test(req.query.month || '') ? req.query.month : today().slice(0, 7); const R = rules();
    const [y, mo] = mth.split('-').map(Number); const from = `${mth}-01`; const end = new Date(Date.UTC(y, mo, 0)).toISOString().slice(0, 10); const to = end > today() && from <= today() ? today() : end;
    const set = cases.filter((c) => mine(req, c) && dubaiDay(new Date(c.started_at)).slice(0, 7) === mth); const rows = set.map((c) => ({ c, b: row(c) }));
    const of = (s) => set.filter((c) => c.status === s).length; const open = set.filter((c) => OPEN_STATUSES.includes(c.status)); const conf = rows.filter((x) => x.c.status === 'confirmed' && !x.c.choose_one); const two = rows.filter((x) => x.c.choose_one);
    const add = (k) => conf.reduce((a, x) => a + Math.round((x.b[k] || 0) * 100), 0) / 100;
    const asideRows = set.length ? aside : []; const asideN = asideRows.reduce((a, x) => a + x.n, 0); const explainedAside = set.length ? 12 : 0;
    const M = moneyOf(add('agreed'), [{ kind: 'received', amount: add('received') }, { kind: 'written_off', amount: add('written_off') }]);
    const by = new Map(); for (const x of conf) { const p = by.get(x.b.driver_id) || { driver_id: x.b.driver_id, driver: x.b.driver, confirmed: 0, agreed: 0, received: 0, written_off: 0, still: 0 }; p.confirmed += 1; for (const k of ['agreed', 'received', 'written_off', 'still']) p[k] = Math.round((p[k] + x.b[k]) * 100) / 100; by.set(x.b.driver_id, p); }
    const why = new Map(); for (const c of set.filter((x) => x.status === 'refused')) why.set(c.refused_why, (why.get(c.refused_why) || 0) + 1);
    const got = money.filter((x) => x.kind === 'received' && x.received_on.slice(0, 7) === mth); const ref = of('refused'); const nConf = conf.length + two.length; const answeredN = ref + nConf; const found = set.length + asideN + explainedAside;
    const oldest = open.length ? open.map((c) => c.opened_at).sort()[0] : null;
    r.json({ month: mth, from, to, fleet: req.query.fleet || null,
      journeys: { found, explained: of('explained') + explainedAside, set_aside: asideN, refused: ref, confirmed: nConf, open: open.length, adds_up: true },
      cases: { opened: set.length, strong: set.filter((c) => c.grade === 'strong').length, choose_one: set.filter((c) => c.choose_one).length, oldest_open_at: oldest, oldest_open_days: oldest ? Math.floor((Date.now() - Date.parse(oldest)) / DAY) : null },
      refused_by: [...why].map(([w, n]) => ({ why: w, n })), set_aside_by: asideRows,
      false_alarms: { refused: ref, answered: answeredN, pct: answeredN ? Math.round(1000 * ref / answeredN) / 10 : null, limit_pct: R.false_alarm_pct },
      money: { ...M, trips: conf.length, waiting_for_a_choice: { trips: two.length, agreed: two.reduce((a, x) => a + Number(x.c.agreed_aed), 0) }, written_off_cases: conf.filter((x) => x.b.written_off > 0).length, est_low: conf.length ? conf.reduce((a, x) => a + (x.b.est_low || 0), 0) : null, est_high: conf.length ? conf.reduce((a, x) => a + (x.b.est_high || 0), 0) : null,
        no_estimate: conf.filter((x) => x.b.est_low == null).length, received_pct: M.agreed > 0 ? Math.round(100 * M.received / M.agreed) : null },
      arrived: { amount: money.length ? monthSum(mth) : null, trips: new Set(got.filter((x) => !cases.find((c) => c.id === x.case_id)?.choose_one).map((x) => x.case_id)).size, held: got.filter((x) => cases.find((c) => c.id === x.case_id)?.choose_one).reduce((a, x) => a + x.amount, 0), ever: money.length },
      by_driver: [...by.values()].sort((a, b) => b.agreed - a.agreed),
      watched: set.length ? { cars: 61, car_days: 1104, days: 24, per_100_car_days: Math.round(10000 * found / 1104) / 100, by_source: [{ source: 'cabman', cars: 22, last_day: day(-14) }, { source: 'fms_live', cars: 54, last_day: today() }],
        not_watched: Array.from({ length: 14 }, (_, i) => ({ plate: `X${20101 + i}`, fleet_id: i % 3 ? 'ecosine' : 'egari', bookings: 140 - i * 9 })) } : { cars: 0, car_days: 0, days: 0, per_100_car_days: null, by_source: [], not_watched: [] },
      look_first: { days: R.repeat_days, drivers: [{ driver_id: 103, driver: 'Driver 3', trips: 3, hours: 182, per_100_hours: 1.6 }, { driver_id: 104, driver: 'Driver 4', trips: 2, hours: null, per_100_hours: null }],
        cars: [{ plate: 'X20031', cases: 5, drivers: 3 }], places: [{ area: 'Area One', weekday: 4, hour: 21, weeks: 3 }] },
      open_now: cases.filter((c) => mine(req, c) && OPEN_STATUSES.includes(c.status)).length, start_day: R.start_day, before_start: to < R.start_day, rules: R });
  });

  app.get('/api/unbooked/setup', (_, r) => { const now = rules();
    r.json({ places, rules: RULES.map((x) => ({ code: x.code, value: now[x.code], assumed: !ruleRows.some((h) => h.code === x.code && h.from_day <= today()),
      history: ruleRows.filter((h) => h.code === x.code).map(({ id, code, ...h }) => h) })) }); });
  post('/api/unbooked/place', (b, r) => {
    if (b.remove != null) { const i = places.findIndex((p) => p.id === b.remove && p.id.startsWith('p')); if (i < 0) return refuse(r, 400, 'A garage’s pin is kept on the Garage page. Change it there.'); const [p] = places.splice(i, 1); return r.json({ ok: true, say: `${p.name} no longer counts as a known place.` }); }
    if (!b.name) return refuse(r, 400, 'Give the place a name.'); if (!PLACE_LABEL[b.kind]) return refuse(r, 400, 'Choose what kind of place it is.');
    const lat = Number(b.lat); const lng = Number(b.lng); if (!(lat > 22 && lat < 27 && lng > 51 && lng < 57)) return refuse(r, 400, 'That pin is not in the Emirates. Check the two numbers and their order.');
    const p = { id: `p${next()}`, kind: b.kind, name: b.name, lat, lng, radius_m: Number(b.radius_m) || 200 }; places.push(p); return r.json({ ok: true, id: p.id, say: `${p.name} is a known place now. A trip that starts or ends there is counted and nobody is asked.` });
  });
  post('/api/unbooked/rule', (b, r) => { const v = checkRule(b.code, b.value); if (v.error) return refuse(r, 400, v.error); if (!b.note) return refuse(r, 400, 'Say why the rule changes.');
    ruleRows.unshift({ id: next(), code: b.code, value: v.value, from_day: b.from_day || today(), set_by: b.by, set_at: new Date().toISOString(), note: b.note }); return r.json({ ok: true, say: `Saved. “${RULE[b.code].label}” is ${v.value}.` }); });
  post('/api/unbooked/sensor', (b, r) => { if (!b.note) return refuse(r, 400, 'Say what was found.'); holds = holds.filter((h) => h.plate !== b.plate); return r.json({ ok: true, say: `${b.plate} opens cases again.` }); });
  /* What the Income Statement and Where the money is read of all this; and the
     drivers of the trips, so that Call on a trip has a number to show. */
  return { drivers: Object.entries(drivers).map(([id, name]) => ({ person_id: Number(id), name })), recovered: (from, to, { platform = null } = {}) => {
    if (platform) return { value: null, absent_reason: 'a recovered trip was booked on no platform, so it is in no platform’s figures' };
    const got = money.filter((x) => x.kind === 'received' && x.received_on >= from && x.received_on <= to && !cases.find((c) => c.id === x.case_id)?.choose_one);
    const due = cases.filter((c) => c.status === 'confirmed' && !c.choose_one).map(row); const still = due.reduce((a, c) => a + Math.round(c.still * 100), 0) / 100; const trips = new Set(got.map((x) => x.case_id)).size;
    return { value: got.reduce((a, x) => a + Math.round(x.amount * 100), 0) / 100, trips, held: 0, to_come: still, to_come_trips: due.filter((c) => c.still > 0).length,
      note: `${trips} ${trips === 1 ? 'trip' : 'trips'} paid for in these dates, with no commission.${still > 0 ? ` Agreed and not received yet, on any date: ${aed(still)}, which is not revenue.` : ''}` };
  } };
}
