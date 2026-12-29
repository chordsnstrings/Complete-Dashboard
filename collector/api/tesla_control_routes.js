/* TESLA CONTROL, the addresses: what may be sent, sending it, and what was sent.
   ═════════════════════════════════════════════════════════════════════════
     GET  /api/tesla/control    the switch, the month's limit and use, and for
                                each car whether it takes a command from us
     POST /api/tesla/control    turn it on or off, set the month's limit
     GET  /api/tesla/commands   what was sent: newest first, one car's, one send's
     POST /api/tesla/commands   send one action to one car or to several

   WHO. Signing in is asked for whatever the sign-in mode, as for a text to a
   driver (api/text_routes.js): while signing in is optional, anybody who has the
   address of this app can open these pages, and none of them may open a car. The
   rights are `tesla.control`, and `tesla.open` for what lets somebody into a car
   or lets it drive (api/public/tesla_actions.js says which). Turning control on
   is the Owner's, and asks them to confirm it is them; anybody who may send a
   command may turn it off.

   A SEND ANSWERS AT ONCE AND WORKS ON. Waking a car takes up to 45 seconds. The
   rows are written, the answer goes back, and the page asks for the rows until
   each has its end. The work itself is src/tesla_control.js. Rows a restart left
   open are ended by the server's own minute (api/server.js), not by a page: a
   one-fleet reader's page may not write. */
import { randomUUID } from 'node:crypto';
import { signedInActor } from './access/actor.js';
import { PLATE_BY_VIN } from './tesla_range.js';
import { placeAt } from './place_sql.js';
import { ACTION, actionPlace, argsOf, actionWords } from './public/tesla_actions.js';
import { closeLost, commandKey, runBatch, spentSql } from '../src/tesla_control.js';
import { loadSettings } from '../src/settings.js';
import { log } from '../src/log.js';

const iso = (v) => (v == null ? null : new Date(v).toISOString());
const plateOf = (v) => String(v || '').toUpperCase().replace(/[\s-]+/g, '');
/* The fleet as it was asked for, whatever it looks like: null means every fleet,
   so a fleet that is not one must match nothing and never fall back to null. Until
   29 December 2026 a fleet with a hyphen in its id did, and its people were handed
   every fleet's cars. */
export const fleetAsked = (req) => { const f = String(req.query.fleet ?? '').trim(); return f && f !== 'all' ? f : null; };
export const MOST_CARS = 100;

/* Why a car takes no command from us, or null. One rule for the page and for the
   send. */
export function whyNot(c) {
  if (!c.plate) return { code: 'no_plate', why: 'It has no plate here yet, so it cannot be chosen.' };
  if (!c.checked_at) return { code: 'not_checked', why: 'Tesla has not said yet whether it takes commands from us. It is asked once a day.' };
  if (c.signed_only) return { code: 'signed', why: 'It only takes signed commands, and the signing key is with the charging company.' };
  if (!c.key_on_car) return { code: 'no_key', why: 'Our key is not on this car. Somebody with the car has to add it from the Tesla app.' };
  return null;
}
const CARS = `SELECT t.vin, t.state, p.plate, coalesce(v.fleet_id, vp.fleet_id) AS fleet_id, a.key_on_car, a.signed_only, a.checked_at
    FROM tesla_vehicle t LEFT JOIN (${PLATE_BY_VIN}) p ON p.vin = upper(btrim(t.vin))
    LEFT JOIN vehicle v ON v.plate = p.plate LEFT JOIN vehicle_plate vp ON vp.plate = p.plate
    LEFT JOIN tesla_car_access a ON a.vin = t.vin WHERE t.listed AND ($1::text IS NULL OR coalesce(v.fleet_id, vp.fleet_id) = $1)`;

/* A row as the page reads it. The car's own words travel under `seen`, with the
   name of the place; the VIN never does. */
const said = (r, withNames = true) => ({
  id: Number(r.id), batch: r.batch, plate: r.plate, fleet_id: r.fleet_id, action: r.action, words: actionWords(r.action, r.args), sent_place: actionPlace(r.action, r.args), by: withNames ? r.asked_by : null, at: iso(r.asked_at),
  state: r.state, said: r.said, tesla_said: r.tesla_said, ended_at: iso(r.ended_at), cost_usd: Number(r.cost_usd), seen: r.seen ? { ...r.seen, place: r.place?.area || null } : null,
});
const ROWS = `SELECT c.*, CASE WHEN c.seen->>'lat' IS NOT NULL THEN ${placeAt("(c.seen->>'lat')::float8", "(c.seen->>'lng')::float8")} END AS place FROM tesla_command c`;

export function teslaControlRoutes(app, { q, wrap, run = runBatch, key = commandKey, runOpts = {} }) {
  const no = (res, status, error, detail, more = {}) => res.status(status).json({ ok: false, error, detail, ...more });
  const signIn = (res) => no(res, 403, 'not_open', 'Sign in first. What is sent to a car is kept with the name of the person who sent it.', { needs_sign_in: true });

  app.get('/api/tesla/control', wrap(async (req, res) => {
    res.set('Cache-Control', 'private, no-store');
    const fleet = fleetAsked(req); const named = !!signedInActor(req); await loadSettings();
    const [[c], [spent], cars, last] = await Promise.all([q('SELECT * FROM tesla_control'), q(spentSql), q(CARS, [fleet]),
      /* The last time each car was read for a command, for the place it was at. */
      q(`SELECT DISTINCT ON (x.vin) x.* FROM (${ROWS} WHERE c.seen->>'lat' IS NOT NULL AND c.asked_at > now() - interval '30 days' AND ($1::text IS NULL OR c.fleet_id = $1)) x ORDER BY x.vin, x.asked_at DESC`, [fleet])]);
    const k = key(); const seen = new Map(last.map((r) => [r.vin, said(r).seen]));
    const list = cars.map((x) => { const w = whyNot(x); return { plate: x.plate || null, vin_end: x.vin.slice(-4), fleet_id: x.fleet_id || null, can: !w, code: w?.code || null, why: w?.why || null, last: seen.get(x.vin) || null }; });
    const times = cars.map((x) => iso(x.checked_at)).filter(Boolean).sort();
    return res.json({ on: c?.is_on === true, limit_usd: Number(c?.limit_usd ?? 0), changed_by: (named && c?.changed_by) || null, changed_at: iso(c?.changed_at),
      key: { ok: !!k.token, why: k.why }, spent: { usd: spent.usd, commands: spent.commands, wakes: spent.wakes, reads: spent.reads },
      checked_at: times[0] || null, cars: list, totals: { cars: list.length, can: list.filter((x) => x.can).length } });
  }));

  app.post('/api/tesla/control', wrap(async (req, res) => {
    res.set('Cache-Control', 'no-store');
    const by = signedInActor(req); if (!by) return signIn(res);
    const b = req.body || {}; const [was] = await q('SELECT is_on, limit_usd FROM tesla_control');
    /* The limit alone leaves the switch as it is NOW. "Save the limit" on a page
       opened an hour ago turned control back on after somebody had turned it off. */
    const limitOnly = b.on === undefined && b.limit_usd !== undefined;
    if (typeof b.on !== 'boolean' && !limitOnly) return no(res, 400, 'invalid', 'Say whether control is on or off.');
    const limit = b.limit_usd === undefined ? Number(was.limit_usd) : Number(b.limit_usd);
    if (!Number.isFinite(limit) || limit < 0 || limit > 100 || (b.limit_usd !== undefined && !/^\d{1,3}(\.\d{1,2})?$/.test(String(b.limit_usd).trim()))) return no(res, 400, 'invalid', 'The month’s limit is an amount in US dollars from 0 to 100.');
    /* Turning it off never carries another change with it: that right is wider. */
    if (b.on === false && b.limit_usd !== undefined && limit !== Number(was.limit_usd)) return no(res, 400, 'invalid', 'Turn it off, or change the limit: one at a time.');
    const [is] = await q('UPDATE tesla_control SET is_on = coalesce($1::boolean, is_on), limit_usd = $2, changed_by = $3, changed_at = now() RETURNING is_on', [limitOnly ? null : b.on, limit, by]);
    const what = limitOnly ? ['tesla.limit', `month’s limit US$${limit.toFixed(2)}`] : b.on ? ['tesla.control_on', 'on'] : ['tesla.control_off', 'off'];
    res.locals.audit = { action: what[0], about: { type: 'setting', name: what[1] }, before: { on: was.is_on, limit_usd: Number(was.limit_usd) }, after: { on: is.is_on, limit_usd: limit } };
    return res.json({ ok: true, on: is.is_on, limit_usd: limit });
  }));

  app.get('/api/tesla/commands', wrap(async (req, res) => {
    res.set('Cache-Control', 'private, no-store');
    const plate = plateOf(req.query.plate) || null; const batch = /^[0-9a-f-]{36}$/.test(String(req.query.batch || '')) ? String(req.query.batch) : null;
    const rows = await q(`${ROWS} WHERE ($1::text IS NULL OR c.fleet_id = $1) AND ($2::text IS NULL OR c.plate = $2) AND ($3::text IS NULL OR c.batch = $3) ORDER BY c.asked_at DESC, c.id DESC LIMIT 200`, [fleetAsked(req), plate, batch]);
    /* While signing in is optional anybody with the address reads this page: they
       are not told which of our people sent what. */
    const named = !!signedInActor(req); return res.json({ commands: rows.map((r) => said(r, named)) });
  }));

  app.post('/api/tesla/commands', wrap(async (req, res) => {
    res.set('Cache-Control', 'no-store');
    const by = signedInActor(req); if (!by) return signIn(res);
    const b = req.body && typeof req.body === 'object' ? req.body : {}; const a = Object.hasOwn(ACTION, String(b.action)) ? ACTION[b.action] : null;
    if (!a) return no(res, 400, 'invalid', 'That is not something that can be sent from here.');
    const plates = [...new Set((Array.isArray(b.plates) ? b.plates : []).map(plateOf).filter(Boolean))];
    if (!plates.length) return no(res, 400, 'invalid', 'Choose a car.');
    if (plates.length > MOST_CARS) return no(res, 400, 'invalid', `Choose at most ${MOST_CARS} cars at a time.`);
    if (plates.length > 1 && !a.many) return no(res, 400, 'invalid', `“${a.label}” is sent to one car at a time.`);
    if (a.ask && b.agreed !== true) return no(res, 409, 'conflict', a.ask, { needs_yes: true });
    const args = argsOf(a.code, b.args); if (args.error) return no(res, 400, 'invalid', args.error);

    const known = new Map((await q(CARS, [fleetAsked(req)])).filter((x) => x.plate).map((x) => [x.plate, x]));
    const strange = plates.filter((p) => !known.has(p));
    if (strange.length) return no(res, 404, 'not_found', `${strange.slice(0, 5).join(', ')}: not a Tesla you can choose here.`);
    await loadSettings(); const [c] = await q('SELECT is_on, limit_usd FROM tesla_control'); const k = key();
    if (!c?.is_on) return no(res, 409, 'conflict', 'Control is turned off. An Owner turns it on, on this page.');
    if (!k.token) return no(res, 409, 'conflict', k.why);
    await closeLost(q);
    const shut = plates.map((p) => ({ plate: p, why: whyNot(known.get(p))?.why })).filter((x) => x.why);
    if (shut.length === plates.length) return no(res, 409, 'conflict', shut.length === 1 ? shut[0].why : 'None of these cars takes a command from us.', { left_out: shut });

    const batch = randomUUID(); const rows = []; const left = [...shut];
    for (const p of plates) {
      const car = known.get(p); if (whyNot(car)) continue;
      const [r] = await q(`INSERT INTO tesla_command (batch, vin, plate, fleet_id, action, args, may_wake, asked_by) VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7, $8)
          ON CONFLICT (vin) WHERE ended_at IS NULL DO NOTHING RETURNING *`, [batch, car.vin, p, car.fleet_id, a.code, JSON.stringify(args.args), b.wake === true || a.code === 'wake', by]);
      if (r) rows.push(r); else left.push({ plate: p, why: 'Another command is still being sent to this car.' });
    }
    if (!rows.length) return no(res, 409, 'conflict', left[0].why, { left_out: left });
    res.locals.audit = { action: 'tesla.command', about: { type: 'vehicle', name: rows.length === 1 ? rows[0].plate : `${rows.length} Teslas` }, after: { sent: actionWords(a.code, args.args), cars: rows.map((r) => r.plate) } };
    res.status(202).json({ ok: true, batch, commands: rows.map((r) => said(r)), left_out: left });
    /* After the answer. runBatch never rejects; the catch is for a fault in it. */
    void run(rows, { q, token: k.token, ...runOpts }).catch((e) => log.error('tesla-control', 'a send stopped', { err: String(e?.message || e).slice(0, 160) }));
    return undefined;
  }));
}
