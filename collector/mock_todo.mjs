/* TO DO, MADE UP: the list, who gets it by e-mail and whether the app answers,
   for the practice server and the browser suites (test/todo_page.test.mjs).
   ───────────────────────────────────────────────────────────────────────
   No line, person or address here is real and nothing is sent: "send a test"
   writes down that it would have been. The writes work until the process ends,
   with the refusals a page must live with. What a suite needs to see is asked
   with `x-todo` (a header no browser sends by itself) or /api/__todo:
     empty     every list answered and nothing waits
     broken    one list did not answer
     closed    a visitor without the admin key
     down      the app did not answer the collector */
import express from 'express';
import { dubaiDay } from './api/public/tz.js';
import { ROLES } from './api/public/access_model.js';

const day = (n) => dubaiDay(new Date(Date.parse(`${dubaiDay()}T08:00:00Z`) + n * 864e5));
const JOBS = ROLES.filter((r) => !r.device).map((r) => ({ code: r.code, name: r.name }));
const month = (n) => { const d = new Date(`${day(0).slice(0, 7)}-15T12:00:00Z`); d.setUTCMonth(d.getUTCMonth() + n); return d.toISOString().slice(0, 7); };
const word = (m) => new Date(`${m}-15T12:00:00Z`).toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });

export function mountTodoMocks(app) {
  const it = (key, kind, text, count, owners, href, o = {}) => ({ key, kind, text, count, owners, href, ask: null, split: null, href_for: null, due: null, oldest: null, ...o });
  const [m1, m2] = [month(-1), month(-2)];
  const ITEMS = [
    it('cost_missing', 'late', `2 costs of ${word(m1)} are not recorded: Rent and Insurance.`, 2, ['FIN'], ['missing'], { ask: { month: `${m1}-01` }, due: day(-6) }),
    it('cash_late', 'late', '4 drivers have held cash for more than 3 days.', 4, ['CLK', 'FIN'], ['deposits'], { oldest: day(-9) }),
    it('papers_cars_out', 'late', '1 car may not work today: a paper has run out.', 1, ['OPS'], ['documents'], { oldest: day(-3) }),
    it('late_now', 'late', '4 drivers are past their own start and not seen yet, and nobody has called 3 of them.', 4, ['OPS', 'DSP'], ['online-time'], { note: '3 nobody has called yet' }),
    it('free_cars', 'waiting', '5 cars can go out and had no driver since yesterday began.', 5, ['OPS', 'DSP'], ['shift-plan'], { ask: { cars: 'idle' }, note: 'can go out, no driver since yesterday began' }),
    it('off_road_no_reason', 'waiting', '9 cars are not working and nobody has said why.', 9, ['OPS', 'TEC'], ['off-road'], { oldest: day(-20) }),
    it('desk-late', 'late', '1 complaint is late.', 1, ['OPS', 'DSP', 'SAF'], ['complaints'], { due: day(-2), oldest: day(-2) }), it('desk-today', 'today', '2 complaints have to be done today.', 2, ['OPS', 'DSP', 'SAF'], ['complaints'], { due: day(0) }),
    it('count_today', 'today', 'The cash box has not been counted today.', 1, ['CLK'], ['deposits'], { due: day(0) }),
    it('cards', 'waiting', '12 card payments are on 2 Emirates IDs that belong to no driver.', 12, ['FIN', 'CLK'], ['card-payments'], { oldest: day(-30) }),
    it('tolls', 'waiting', '7 Salik crossings are doubtful: nobody has said who drove.', 7, ['FIN'], ['salik', 'doubtful'], { oldest: day(-50),
      split: [{ text: word(m1), count: 5, href: ['salik', 'doubtful'], ask: { month: `${m1}-01` } }, { text: word(m2), count: 2, href: ['salik', 'doubtful'], ask: { month: `${m2}-01` } }] }),
    it('no_driver', 'waiting', '3 finished bookings of the last 30 days name no driver.', 3, ['DSP', 'OPS'], ['trips'], { ask: { from: day(-29), to: day(0), outcome: 'completed', named: 'none' }, oldest: day(-12) }),
    it('second_changes', 'waiting', '1 change waits for a second person.', 1, ['OWN', 'MGT'], ['approvals'], { oldest: day(-1) }),
    it('papers_drivers_soon', 'expiring', '2 drivers have a paper that runs out in the next 30 days.', 2, ['HRO'], ['documents'], { due: day(12) }),
  ];
  let mode = ''; let ids = 40; const by = (b) => String(b.by || '').trim();
  let list = [{ id: 1, address: 'desk@example.test', person: 'Test Clerk One', roles: ['CLK'], send_when: 'morning', added_by: 'hossam', added_on: day(-20), last: { day: day(-1), at: `${day(-1)} 07:31`, status: 'sent', test: false, error: null, items: 3, late: 1 } }];
  const gone = []; const of = (req) => String(req.get('x-todo') || mode); const json = express.json();
  app.post('/api/__todo', json, (req, r) => { mode = String(req.body?.mode || ''); if (req.body?.reset) list = []; r.json({ mode }); });

  app.get('/api/to-do', (req, r) => { const m = of(req);
    r.json({ day: day(0), signed_in: false, roles: [], everybody: true, asked: 31, failed: m === 'broken' ? [{ key: 'hotels', label: 'Hotel invoices' }] : [], items: ['empty', 'broken'].includes(m) ? [] : ITEMS, jobs: JOBS }); });
  app.get('/api/to-do/emails', (req, r) => { const may = of(req) !== 'closed';
    r.json({ today: day(0), may_change: may, count: list.length, you: null, most: 30, list: may ? list : list.map((x) => ({ ...x, address: `${x.address[0]}\u2022\u2022\u2022@${x.address.split('@')[1]}` })), gone: may ? gone : [], works_today: true, why_not: null, ready: true, ready_why: null, jobs: JOBS, supervisors: ['ahsan', 'haseeb', 'hossam', 'shohaib'] }); });
  const no = (r, status, detail) => r.status(status).json({ error: status === 409 ? 'conflict' : status === 404 ? 'not_found' : 'invalid', detail });
  const names = (l) => l.map((c) => JOBS.find((j) => j.code === c)?.name).join(', ');
  app.post('/api/to-do/email', json, (req, r) => { const b = req.body || {}; const address = String(b.address || '').trim().toLowerCase(); const was = b.replaces ? list.find((x) => x.id === Number(b.replaces)) : null;
    if (!by(b)) return no(r, 400, 'Say who is recording this.'); if (!/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/.test(address)) return no(r, 400, 'That is not an e-mail address.');
    const dup = list.find((x) => x.address === address && x !== was); if (dup) return no(r, 409, `${address} is on the list already, as ${dup.person}. Change that line.`);
    const sentence = `${b.person} (${address}) gets the lines of ${names(b.roles)} ${b.send_when === 'morning' ? 'every working morning at about 7:30' : 'at about 7:30, only on a working day when one of them is late'}.`;
    if (b.dry_run === false) { ids += 1; if (was) { list = list.filter((x) => x !== was); gone.unshift({ address: was.address, person: was.person, ended_by: by(b), ended_on: day(0), ended_why: 'changed' }); }
      list.push({ id: ids, address, person: b.person, roles: b.roles, send_when: b.send_when, added_by: by(b), added_on: day(0), last: null }); }
    return r.json({ ok: true, dry_run: b.dry_run !== false, id: ids, sentence }); });
  app.post('/api/to-do/email/end', json, (req, r) => { const b = req.body || {}; const x = list.find((e) => e.id === Number(b.id)); if (!x) return no(r, 404, 'That address is not on the list any more. Load the page again.');
    if (String(b.why || '').trim().length < 3) return no(r, 400, 'Say why, in a few words.');
    if (b.dry_run === false) { list = list.filter((e) => e !== x); gone.unshift({ address: x.address, person: x.person, ended_by: by(b), ended_on: day(0), ended_why: b.why }); }
    return r.json({ ok: true, dry_run: b.dry_run !== false, id: x.id, sentence: `${x.person} (${x.address}) gets no more to-do e-mails.` }); });
  app.post('/api/to-do/email/test', json, (req, r) => { const b = req.body || {}; const x = list.find((e) => e.id === Number(b.id)); if (!x) return no(r, 404, 'That address is not on the list any more.');
    const l = ITEMS.filter((i) => i.owners.some((o) => x.roles.includes(o))); const subject = `Test: To do: ${l.length} things`; const counts = { items: l.length, late: l.filter((i) => i.kind === 'late').length, not_read: 0 };
    if (b.dry_run === false) x.last = { day: day(0), at: `${day(0)} 09:00`, status: 'sent', test: true, error: null, items: counts.items, late: counts.late };
    return r.json({ ok: true, dry_run: b.dry_run !== false, id: x.id, subject, counts, sentence: b.dry_run === false ? `Sent to ${x.address}: “${subject}”. Look in the spam folder if it is not there in a few minutes.` : `This would go to ${x.address} now: “${subject}”.` }); });

  app.get('/api/app-watch', (req, r) => { const down = of(req) === 'down'; const now = new Date(); const ago = (min) => new Date(+now - min * 60e3).toISOString();
    r.json({ every_minutes: 5, tells_after: 3, watched: true, collector_quiet: false, absent_reason: null,
      last: { asked_at: ago(2), ok: !down, said: down ? 'it answered with the error 503' : 'it answered', http_status: down ? 503 : 200, ms: 140, fails: down ? 4 : 0, failing_since: down ? ago(17) : null, last_ok_at: down ? ago(22) : ago(2), tell_how: 'push', tell_why: null, minutes: 2 },
      outages: [...(down ? [{ id: 2, began_at: ago(17), ended_at: null, said: 'it answered with the error 503', told_at: ago(7), told_how: 'push', told_error: null, back_told_at: null, minutes: 17 }] : []),
        { id: 1, began_at: ago(60 * 24 * 9), ended_at: ago(60 * 24 * 9 - 25), said: 'nothing came back in 10 seconds', told_at: ago(60 * 24 * 9 - 10), told_how: 'push', told_error: null, back_told_at: ago(60 * 24 * 9 - 25), minutes: 25 }] }); });
}
