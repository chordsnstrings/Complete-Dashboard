/* A TEXT A PERSON WRITES: /api/texts/* (api/public/sendtext.js is the page,
   sql/schema_v185.sql keeps the words and who wrote them).
   ─────────────────────────────────────────────────────────────────────────
   RUN (docs/RUN-PLAN.md, finding P25), 2026-12-28. Every text this product sent
   was one it wrote by itself. "The gate is closed, use the other road" went out
   from a private phone, and nobody could say later who had been told.

   NOTHING IS SENT FROM HERE. A save writes rows into sms_outbox and stops: the
   worker's flush (src/driver_sms.js flushQueued, every five minutes) is the one
   sender, with its quiet hours, its claim before sending and its switches. It
   runs in the collector process only and only with the SMS company's token, so a
   practice copy, a test or this API on its own cannot send. The number comes from
   the same book as the automatic texts (loadPhoneBook, phoneFor): a number two
   people share, or two numbers for one driver, is held with its reason.

   WHO. Present rights only: drivers.categorise (Operations, HR) or finding.own
   (Operations, Safety, Management), and somebody who may see contact details.
   Signing in is asked for whatever the mode: a text goes out in the company's
   name to a private phone and costs money, and the SMS log already asks for it.
   To more than 20 drivers a second person has to say yes. */
import { payForms, no, shut, missing, clash, text, reason, isDay, id as anId, blank, same, Refusal } from './pay_form.js';
import { signedInActor } from './access/actor.js';
import { getConfig } from './access/service.js';
import { peopleNames } from './people_routes.js';
import { driversOf, planned, plusDays } from './shift_plan.js';
import { smsLength, plainLetters, MAX_PARTS } from './public/sms_length.js';
import { loadPhoneBook, phoneFor, HOLD_WHY } from '../src/driver_sms.js';
import { quietUntil } from '../src/cash_receipt_sms.js';
import { dubaiIso } from '../src/util.js';
import { personFleetSql, notInFleet, NOT_THIS_FLEET } from '../src/person_fleet.js';

export const SECOND_ABOVE = 20;
const n_ = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const ymdhm = (c) => `to_char(${c} AT TIME ZONE 'Asia/Dubai', 'YYYY-MM-DD HH24:MI')`;
const LIST = `SELECT t.id::int AS id, t.message_text AS words, t.parts, t.to_kind, to_char(t.to_day, 'YYYY-MM-DD') AS to_day, t.fleet_id, t.people, t.with_number, t.written_by AS by, ${ymdhm('t.written_at')} AS at,
    t.needs_second, t.approved_by, ${ymdhm('t.approved_at')} AS approved_at, t.undone_by, ${ymdhm('t.undone_at')} AS undone_at, t.undone_why,
    count(m.id) FILTER (WHERE m.status = 'sent')::int AS sent, count(m.id) FILTER (WHERE m.status = 'queued')::int AS queued, count(m.id) FILTER (WHERE m.status = 'held')::int AS held, count(m.id) FILTER (WHERE m.status = 'failed')::int AS failed,
    count(m.id) FILTER (WHERE m.provider_status = 'Delivered')::int AS delivered, ${ymdhm('min(m.not_before) FILTER (WHERE m.status = \'queued\')')} AS waits_until
  FROM person_text t LEFT JOIN person_text_to r ON r.text_id = t.id LEFT JOIN sms_outbox m ON m.id = r.sms_id`;

/** Drivers who work for us: not left, and on our lists or seen on a booking in
    the last 30 days. "A fleet" is these, not every name on record. */
export async function working(q, { day, fleet }) {
  const [all, names] = await Promise.all([driversOf(q, day), fleet ? peopleNames(q, { fleet }) : null]); const month = plusDays(day, -30);
  const mine = names ? new Set(names.map((p) => p.person_id)) : null;
  return [...all.values()].filter((p) => !p.left_us && (!mine || mine.has(p.id)) && (['company', 'investor'].includes(p.category) || (p.last_day && p.last_day >= month)));
}

export function textRoutes(app, { q, wrap, tx }) {
  /* The switch in Access, Settings, read through the same reading as the sender's. */
  const config = (tq) => getConfig({ query: async (t, p) => ({ rows: await tq(t, p) }) });
  const { fleetOf, read, write } = payForms({ q, wrap, tx });
  const signed = (req) => { const who = signedInActor(req); if (!who) throw new Refusal(403, 'Sign in to send a text. It goes to private phones in the company’s name, so it is kept with the name of the person who wrote it.', { needs_sign_in: true }); return who; };

  /* Who a text would go to, with a number or with the reason there is none. */
  async function whoGets(tq, b, fleet) {
    const today = dubaiIso(); const kind = String(b.to || ''); let ids = []; let day = null;
    if (kind === 'one') { if (blank(b.person_id)) no('Choose the driver.'); ids = [Number(anId(b.person_id, 'That driver'))]; }
    else if (kind === 'list') { ids = [...new Set((Array.isArray(b.people) ? b.people : []).map((x) => Number(anId(x, 'One of the drivers'))))]; if (!ids.length) no('Choose at least one driver.'); if (ids.length > 500) no('Choose at most 500 drivers.'); }
    else if (kind === 'planned') { day = blank(b.day) ? plusDays(today, 1) : String(b.day); if (!isDay(day) || day < today) no('Choose today or a later day.'); ids = [...new Set((await planned(tq, day, day, fleet)).map((r) => r.person_id))]; if (!ids.length) missing('Nobody is on the shift plan of that day yet.'); }
    else if (kind === 'fleet') { ids = (await working(tq, { day: today, fleet })).map((p) => p.id); if (!ids.length) missing('No working driver is on record there.'); }
    else no('Say who the text is for.');
    /* Chosen by number, so asked: the two kinds above are lists of the fleet already. */
    if (kind === 'one' || kind === 'list') { const other = await notInFleet(tq, ids, today, fleet); if (other.length) no(ids.length === 1 ? NOT_THIS_FLEET : `${n_(other.length, 'of these drivers does', 'of these drivers do')} not drive for this fleet. Take ${other.length === 1 ? 'that one' : 'them'} off the list.`); }
    const [people, book, fleets] = await Promise.all([driversOf(tq, today), loadPhoneBook(tq),
      tq(`SELECT d.id::int AS id, ${personFleetSql('d.id', '$2')} AS fleet_id FROM driver d WHERE d.id = ANY($1::bigint[])`, [ids, today])]);
    const inFleet = new Map(fleets.map((f) => [f.id, f.fleet_id]));
    const all = ids.map((id) => { const p = people.get(id); if (!p) missing('One of the drivers is not on our records any more.'); const f = phoneFor(book, id); return { person_id: id, name: p.name, left_us: p.left_us, fleet_id: inFleet.get(id) || null, phone: f.phone || null, hold: f.phone ? null : f.hold }; }).sort((x, y) => x.name.localeCompare(y.name));
    return { kind, day, all };
  }

  /* The rows the worker sends from, or a held row with the reason, so the SMS
     log answers "why did this driver get nothing?" for these texts too. */
  async function queue(tq, t, all) {
    const wait = quietUntil(new Date());
    for (const p of all) {
      const [m] = await tq(`INSERT INTO sms_outbox (kind, dedupe_key, person_id, fleet_id, destination, message_text, status, hold_reason, not_before, detail)
          VALUES ('person_text', $1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb) RETURNING id`, [`person_text:${t.id}:${p.person_id}`, p.person_id, p.fleet_id, p.phone, t.words, p.phone ? 'queued' : 'held', p.hold, p.phone ? wait : null, JSON.stringify({ text_id: t.id, written_by: t.by })]);
      const [had] = await tq(`UPDATE person_text_to SET sms_id = $3 WHERE id = (SELECT min(id) FROM person_text_to WHERE text_id = $1 AND person_id = $2) RETURNING id`, [t.id, p.person_id, m.id]);
      if (!had) await tq(`INSERT INTO person_text_to (text_id, person_id, sms_id) VALUES ($1, $2, $3)`, [t.id, p.person_id, m.id]);
    }
    return wait;
  }
  const goes = (wait, n) => (wait ? `${n === 1 ? 'It goes' : 'They go'} out from 07:00: no text is sent between 22:00 and 07:00.` : `${n === 1 ? 'It goes' : 'They go'} out within five minutes.`);

  /* What texts have cost lately, so a price is only ever one the SMS company
     gave. It gives no currency and gives it after the text. */
  const lately = async (tq) => { const [c] = await tq(`SELECT count(*)::int AS n, avg(cost)::float AS each FROM sms_outbox WHERE cost > 0 AND created_at > now() - interval '30 days'`);
    return c.n ? { each: Math.round(c.each * 1e4) / 1e4, of: c.n, why: `The SMS company says the price after each text and gives no currency. The last ${n_(c.n, 'text')} came to ${Math.round(c.each * 1e4) / 1e4} each on average.` } : { each: null, of: 0, why: 'The price is not known before sending. The SMS company gives it after each text, and it has given none in the last 30 days.' }; };

  app.get('/api/texts', read(async (req) => {
    const fleet = fleetOf(req);
    const rows = await q(`${LIST} WHERE ($1::text IS NULL OR t.fleet_id = $1) AND t.written_at > now() - interval '90 days' GROUP BY t.id ORDER BY t.id DESC LIMIT 200`, [fleet]);
    const cfg = await config(q);
    return { rows, waiting: rows.filter((r) => r.needs_second && !r.approved_at && !r.undone_at).length, second_above: SECOND_ABOVE, max_parts: MAX_PARTS, cost: await lately(q), switched_off: cfg.sms_person === 'off' };
  }));

  app.get('/api/texts/one', read(async (req) => {
    const id = anId(req.query.id, 'That text'); const fleet = fleetOf(req);
    const [t] = await q(`${LIST} WHERE t.id = $1::bigint AND ($2::text IS NULL OR t.fleet_id = $2) GROUP BY t.id`, [id, fleet]); if (!t) missing('There is no such text.');
    /* Two records joined since are one driver, on one line. */
    const to = await q(`SELECT r.person_id::int AS person_id, coalesce(d.full_name, 'driver ' || r.person_id) AS name, m.status, m.hold_reason, m.provider_status, ${ymdhm('m.sent_at')} AS sent_at FROM (SELECT DISTINCT ON (person_id) person_id, sms_id FROM person_text_to WHERE text_id = $1::bigint ORDER BY person_id, sms_id NULLS LAST, id) r LEFT JOIN driver d ON d.id = r.person_id LEFT JOIN sms_outbox m ON m.id = r.sms_id ORDER BY 2`, [id]);
    return { ...t, to: to.map(({ hold_reason: h, ...r }) => ({ ...r, why: h ? HOLD_WHY[h] || h : null })) };
  }));

  app.post('/api/texts/send', write(async (tq, b, by0, { dry, fleet, req }) => {
    const by = dry ? by0 : signed(req); const cfg = await config(tq); if (cfg.sms_person === 'off') clash('Texts written by a person are switched off in Access, Settings.');
    const words = plainLetters(text(b.words, 'The text', 2000) || '').trim(); if (words.length < 3) no('Write the text.');
    const len = smsLength(words); if (len.parts > MAX_PARTS) no(`The text is ${len.parts} parts long. Keep it to ${MAX_PARTS} (${len.longest} letters).`);
    const { kind, day, all } = await whoGets(tq, b, fleet); const get = all.filter((p) => p.phone); const none = all.filter((p) => !p.phone);
    if (!get.length) clash(all.length === 1 ? `No text can go to ${all[0].name}. ${HOLD_WHY[all[0].hold] || ''}`.trim() : `None of the ${all.length} drivers has a mobile number we can use.${new Set(all.map((p) => p.hold)).size === 1 ? ` ${HOLD_WHY[all[0].hold] || ''}` : ''}`, { no_number: none.map((p) => ({ person_id: p.person_id, name: p.name, why: HOLD_WHY[p.hold] || p.hold })) });
    /* The same words to one of the same drivers in the last day: a button
       pressed twice, or two people who had the same idea. */
    const [dup] = await tq(`SELECT t.written_by AS by, ${ymdhm('t.written_at')} AS at, count(*)::int AS n FROM person_text t JOIN person_text_to r ON r.text_id = t.id WHERE t.undone_at IS NULL AND t.message_text = $1 AND t.written_at > now() - interval '24 hours' AND r.person_id = ANY($2::bigint[]) GROUP BY t.id ORDER BY t.id DESC LIMIT 1`, [words, all.map((p) => p.person_id)]);
    if (dup && b.again !== true) clash(`The same text went to ${n_(dup.n, 'of these drivers', 'of these drivers')} already: ${dup.by}, ${dup.at}.`, { same_text: true });
    const second = get.length > SECOND_ABOVE;
    const [t] = await tq(`INSERT INTO person_text (message_text, parts, to_kind, to_day, fleet_id, people, with_number, written_by, needs_second) VALUES ($1, $2, $3, $4::date, $5, $6, $7, $8, $9) RETURNING id::int AS id`, [words, len.parts, kind, day, fleet || (all.every((p) => p.fleet_id && p.fleet_id === all[0].fleet_id) ? all[0].fleet_id : null), all.length, get.length, by, second]);
    let wait = quietUntil(new Date());
    if (second) await tq(`INSERT INTO person_text_to (text_id, person_id) SELECT $1, x FROM unnest($2::bigint[]) x`, [t.id, all.map((p) => p.person_id)]);
    else wait = await queue(tq, { id: t.id, words, by }, all);
    return { id: t.id, words, length: len, people: all.length, gets: get.length, needs_second: second, second_above: SECOND_ABOVE, parts_in_all: len.parts * get.length, cost: await lately(tq),
      names: get.slice(0, 500).map((p) => ({ person_id: p.person_id, name: p.name, left_us: p.left_us })), no_number: none.map((p) => ({ person_id: p.person_id, name: p.name, why: HOLD_WHY[p.hold] || p.hold })),
      when: second ? `It waits for a second person: it goes to more than ${SECOND_ABOVE} drivers.` : goes(wait, get.length), can_send: !!signedInActor(req),
      sentence: second ? `The text to ${n_(get.length, 'driver')} waits for a second person.` : `The text to ${get.length === 1 ? get[0].name : n_(get.length, 'driver')} is on its way. ${goes(wait, get.length)}` };
  }));

  app.post('/api/texts/approve', write(async (tq, b, by0, { dry, fleet, req }) => {
    const by = dry ? by0 : signed(req); const id = anId(b.id, 'That text');
    const [t] = await tq(`SELECT id::int AS id, message_text AS words, written_by AS by, needs_second, approved_at, undone_at, to_kind, to_char(to_day, 'YYYY-MM-DD') AS to_day FROM person_text WHERE id = $1::bigint AND ($2::text IS NULL OR fleet_id = $2) FOR UPDATE`, [id, fleet]);
    if (!t) missing('There is no such text.'); if (t.undone_at) clash('That text was stopped.'); if (t.approved_at || !t.needs_second) clash('That text does not wait for anybody.');
    if (same(t.by, by)) shut('You wrote it, so another person has to say yes.');
    /* A TEXT CAN WAIT FOR DAYS, AND WHAT IT WAS FOR MOVES ON (review,
       2026-12-28). "Be at the gate at 05:00" to everybody planned on Friday was
       approved on Sunday; a driver who had left in between was texted; and two
       records joined in between stood on it twice, which broke the whole answer.
       So: refused once the planned day is over, left out and named who has left,
       and one text for one person. */
    const today = dubaiIso(); if (t.to_kind === 'planned' && t.to_day && t.to_day < today) clash(`It is for the drivers planned on ${t.to_day}, and that day is over. Stop it, and write a new one if it still holds.`);
    /* The numbers are read again now: one that changed since is the new one. */
    const [book, people, who] = await Promise.all([loadPhoneBook(tq), tq(`SELECT r.person_id::int AS person_id, d.full_name AS name, ${personFleetSql('d.id', '$2')} AS fleet_id FROM (SELECT person_id, min(id) AS id FROM person_text_to WHERE text_id = $1 GROUP BY person_id) r JOIN driver d ON d.id = r.person_id ORDER BY r.id`, [id, today]), driversOf(tq, today)]);
    const all = people.map((p) => { const gone = Boolean(who.get(p.person_id)?.left_us); const f = gone ? { hold: 'has_left' } : phoneFor(book, p.person_id); return { ...p, gone, phone: f.phone || null, hold: f.phone ? null : f.hold }; }); const n = all.filter((p) => p.phone).length;
    const gone = all.filter((p) => p.gone).map((p) => p.name); if (!n) clash(`Nobody would get it: ${gone.length === all.length ? 'every driver it was for has left us' : 'none of the drivers has a mobile number we can use now'}. Stop it.`);
    await tq(`UPDATE person_text SET approved_by = $2, approved_at = now() WHERE id = $1`, [id, by]);
    const wait = await queue(tq, { id: t.id, words: t.words, by: t.by }, all);
    return { id: t.id, gets: n, left_out: gone, sentence: `Approved: the text goes to ${n_(n, 'driver')}. ${goes(wait, n)}${gone.length ? ` Left out, because ${gone.length === 1 ? 'the driver has' : 'they have'} left us: ${gone.slice(0, 10).join(', ')}${gone.length > 10 ? ` and ${gone.length - 10} more` : ''}.` : ''}` };
  }));

  /* Stopped while it waits, for a second person or for the morning. What has
     gone out cannot be called back, and the answer says how many that was. */
  app.post('/api/texts/stop', write(async (tq, b, by0, { dry, fleet, req }) => {
    const by = dry ? by0 : signed(req); const id = anId(b.id, 'That text'); const why = reason(b.why);
    const [t] = await tq(`SELECT undone_at, needs_second, approved_at FROM person_text WHERE id = $1::bigint AND ($2::text IS NULL OR fleet_id = $2) FOR UPDATE`, [id, fleet]); if (!t) missing('There is no such text.'); if (t.undone_at) clash('That text was stopped already.');
    const held = await tq(`UPDATE sms_outbox SET status = 'held', hold_reason = 'stopped_by_person' WHERE status = 'queued' AND id IN (SELECT sms_id FROM person_text_to WHERE text_id = $1::bigint) RETURNING id`, [id]);
    if (!held.length && (!t.needs_second || t.approved_at)) clash('It has gone out already, so it cannot be stopped.');
    const [g] = await tq(`SELECT count(*)::int AS n FROM sms_outbox WHERE status = 'sent' AND id IN (SELECT sms_id FROM person_text_to WHERE text_id = $1::bigint)`, [id]);
    await tq(`UPDATE person_text SET undone_by = $2, undone_at = now(), undone_why = $3 WHERE id = $1::bigint`, [id, by, why]);
    return { stopped: held.length, gone: g.n, sentence: g.n ? `Stopped for ${n_(held.length, 'driver')}. ${n_(g.n, 'driver')} had it already.` : 'Stopped. Nobody got it.' };
  }));
}
