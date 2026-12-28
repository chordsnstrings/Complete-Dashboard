/* THE DRIVERS' OWN PAGE FOR THE PRACTICE SERVER: the real door and the real
   routes (api/driver_door.js, me_routes.js, driver_page_routes.js) over the
   made-up fleet of mock_pay.mjs.
   ─────────────────────────────────────────────────────────────────────────
   NO TEXT CAN LEAVE FROM HERE. The door is handed `send` below, which keeps the
   text in a list and nothing else; the real sender is not imported. The code is
   always 246810, so a person trying the page needs no phone.

   To try it: open /me, type 050 000 0001 (the first made-up driver) and the
   code 246810. The numbers run from 0001 to 0026. 0009 is also on the record of
   0008's driver, 0011 is on no record, and only the first twelve are on the
   list: each of those gets the same answer as everybody, and no code. */
import { driverDoor } from './api/driver_door.js';
import { meRoutes } from './api/me_routes.js';
import { driverPageRoutes } from './api/driver_page_routes.js';
import { log } from './src/log.js';

export const CODE = '246810';
const plus = (d, n) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
export const phoneOf = (i) => `050${String(i + 1).padStart(7, '0')}`;

export async function seedDriverPage(q, P, { today }) {
  const J = JSON.stringify(P.map((p) => ({ ...p, phone: p.i === 10 ? null : phoneOf(p.i === 8 ? 7 : p.i), platform: p.plan === 'hotel' ? 'hotel' : 'uber' })));
  const set = `jsonb_to_recordset($1::jsonb) AS x(id bigint, name text, ext text, i int, fleet text, plan text, phone text, platform text)`;
  await q(`INSERT INTO driver_compliance (platform, driver_ext_id, fleet_id, full_name, phone) SELECT 'uber', x.ext, x.fleet, x.name, x.phone FROM ${set} WHERE x.platform = 'uber' AND x.phone IS NOT NULL ON CONFLICT DO NOTHING`, [J]);
  const [up] = await q(`INSERT INTO hr_roster_upload (sha256, export_date, export_date_from, byte_len, rows_read, uploaded_by, summary) VALUES ($1, $2::date, 'entered', 1, $3, 'practice', '{}'::jsonb) RETURNING id`, ['f'.repeat(64), plus(today, -6), P.length]);
  await q(`INSERT INTO hr_roster_row (upload_id, fleet_id, employee_id, full_name, phone, passport_expires, emirates_id_expires, licence_expires, visa_expires, rta_permit_expires, match_basis, matched_accounts)
      SELECT $2::bigint, x.fleet, 'E' || x.i, x.name, x.phone, $3::date + 200 + x.i * 9, $3::date + 40 + x.i * 5, $3::date - 3 + x.i * 11, $3::date + 40 + x.i * 5, CASE WHEN x.i % 4 = 1 THEN NULL ELSE $3::date + 12 + x.i * 8 END, 'platform_id',
             jsonb_build_array(jsonb_build_object('platform', x.platform, 'ext_id', x.ext, 'via', x.platform || '_id', 'fleet_id', x.fleet, 'name', x.name)) FROM ${set} WHERE x.i <> 11`, [J, up.id, today]);
  await q(`INSERT INTO driver_page_setting (open, audience, answers_by, answer_days, why, set_by) VALUES (true, 'listed', 'ahsan', 3, 'Practice server', 'practice')`);
  await q(`INSERT INTO driver_page_person (person_id, allowed, set_by) SELECT x.id, true, 'practice' FROM ${set} WHERE x.i < 12`, [J]);
  /* A few questions, so the queue has one of each: late, open and answered. */
  const month = `${today.slice(0, 7)}-01`;
  const ask = (p, about, key, label, amount, reason, note, days) => q(`INSERT INTO driver_question (person_id, about, month, line_key, line_label, line_day, amount, reason, note, assigned_to, answer_by, asked_at) VALUES ($1, $2, CASE WHEN $2 IN ('pay', 'trip', 'charging', 'toll') THEN $3::date END, $4, $5, NULL, $6::numeric, $7, $8, 'ahsan', $9::date, ($9::date - 3)::timestamptz) RETURNING id::int AS id`, [p.id, about, month, key, label, amount, reason, note, plus(today, days)]);
  const co = P.filter((p) => p.plan === 'company');
  await ask(co[1], 'pay', 'charging', 'Less charging', -512.5, 'not_mine', 'I was on leave for two days and there is a charge on one of them.', -2);
  /* The line of the account it is about, so the office can undo it from the question. */
  const [line] = await q(`SELECT id::text AS id FROM driver_ledger_standing WHERE person_id = $1 AND type_code = 'damage' ORDER BY id LIMIT 1`, [co[2].id]);
  await ask(co[2], 'account', line?.id || 'practice', 'Damage / excess', 2600, 'amount', 'We agreed on half of the damage with my supervisor.', 2);
  const [d] = await ask(co[0], 'pay', 'recovered', 'Plus recovered trips', null, 'missing', 'I handed in one airport trip and it is not here.', 1);
  await q(`UPDATE driver_question SET outcome = 'will_correct', answer = 'You are right. The money for that trip was received and is entered this week.', answered_by = 'ahsan', answered_at = now() WHERE id = $1`, [d.id]);
}

export function mountDriverPage(app, { pg, q, tx, wrap, newCode = () => CODE, send = null, access = null }) {
  const sent = [];
  const fake = send || (async (m) => { sent.push(m); return { ok: true, messageId: `practice-${sent.length}`, sender: 'PRACTICE' }; });
  const door = driverDoor({ db: { query: (t, p) => pg.query(t, p) }, tx, send: fake, log, newCode });
  if (access) { app.use(access.identify); app.use(door.stand); app.use(access.gate); } else app.use(door.stand);
  app.use(door.page);
  meRoutes(app, { q, wrap, tx });
  driverPageRoutes(app, { q, wrap, tx });
  return { door, sent };
}
