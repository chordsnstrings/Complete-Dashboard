/* TESLA CONTROL: the one file that can reach a car.
   ═════════════════════════════════════════════════════════════════════════
   The operator, 29 December 2026: "the operation needs tesla specific operation
   dashboard. They need to be able to see tesla, control from here."

   The collector (src/sources/tesla.js) stays what it was: free reads, no way to
   touch a car. Everything that costs money or moves something is here, behind
   one network function that builds its address from the table below and nothing
   else. A command not in the table cannot be sent by mistake
   (test/tesla_control.test.mjs tries).

   WHAT WAS MEASURED FIRST (docs/COVERAGE.md "Tesla: commands"). Tesla gives our
   application the right to send commands (vehicle_cmds, vehicle_charging_cmds).
   Our key is on 72 of 79 cars. 5 cars take only signed commands, and the signing
   key belongs to the charging company, so those cannot be controlled from here.

   THE RULES THIS FILE HOLDS
   1. NEVER SENT TWICE. No command is tried again by itself. No answer means
      nobody knows whether it happened, and it is said so ("unknown"), because a
      door that may be open must not read as a door that is shut.
   2. PARKED MEANS PARKED NOW. What lets somebody into a car, or starts it, is
      sent only after a live read of the same car, seconds before, says it is in
      Park and not moving. No read, no command; nor on a read that is old by the
      car's own clock, or that waited here too long before the command could go.
      What could hurt or trouble somebody inside is not sent while the car says
      somebody is in it, nor when it does not say.
   3. EVERY DOLLAR IS COUNTED BEFORE IT IS SPENT, against the month's limit. Tesla
      bills commands, live reads and wake-ups, the allowance is shared with the
      charging company, and going over it suspends the application for both.
   4. THE SWITCH IS READ AGAIN BEFORE EVERY REQUEST THAT COSTS, so turning control
      off also stops what is still waiting.
   5. NO VIN, NO TOKEN AND NO PLACE IN A LOG LINE. */
import { get } from './settings.js';
import { teslaBase } from './auth/tesla.js';
import { PARTS, readingOf } from './sources/tesla.js';
import { ACTION, PRICE } from '../api/public/tesla_actions.js';
import { log as defaultLog } from './log.js';

const VIN = /^[A-HJ-NPR-Z0-9]{17}$/;
const TIMEOUT_MS = 25_000;
export const WAKE_WAIT_MS = 45_000;
const WAKE_STEP_MS = 3_000;
/* A command that has not ended after this long is not going to: the app was
   restarted under it. */
export const LOST_AFTER_MIN = 4;
/* How old the car's own answer may be, and how long it may wait here before the
   command that rests on it leaves (a busy database can hold a step for minutes). */
export const ANSWER_OLD_MS = 120_000;
export const HOLD_MS = 20_000;
const MILE = 1.609344;

/* ── what is sent ─────────────────────────────────────────────────────── */

/* Tesla's own command name and body for each of ours. Tesla: `driver_temp` is in
   degrees Celsius; `offset_sec` counts from now; closing the windows wants to
   know where the sender stands, so the car's own place is given. */
const SEND = Object.freeze({
  flash: () => ['flash_lights'], horn: () => ['honk_horn'], lock: () => ['door_lock'], unlock: () => ['door_unlock'],
  windows_close: (a, s) => ['window_control', { command: 'close', lat: s?.lat ?? 0, lon: s?.lng ?? 0 }],
  windows_vent: (a, s) => ['window_control', { command: 'vent', lat: s?.lat ?? 0, lon: s?.lng ?? 0 }],
  boot: () => ['actuate_trunk', { which_trunk: 'rear' }],
  cool_on: () => ['auto_conditioning_start'], cool_off: () => ['auto_conditioning_stop'],
  temp: (a) => ['set_temps', { driver_temp: a.c, passenger_temp: a.c }],
  charge_start: () => ['charge_start'], charge_stop: () => ['charge_stop'], charge_limit: (a) => ['set_charge_limit', { percent: a.percent }],
  port_open: () => ['charge_port_door_open'],
  place: (a, s, now) => ['navigation_request', { type: 'share_ext_content_raw', locale: 'en-US', timestamp_ms: String(now),
    value: { 'android.intent.ACTION': 'android.intent.action.SEND', 'android.intent.TYPE': 'text/plain', 'android.intent.extra.TEXT': a.text } }],
  start: () => ['remote_start_drive'],
  sentry_on: () => ['set_sentry_mode', { on: true }], sentry_off: () => ['set_sentry_mode', { on: false }],
  update: (a) => ['schedule_software_update', { offset_sec: Number(a.in_hours) * 3600 }], update_cancel: () => ['cancel_software_update'],
});
/* `read` and `wake` are requests of their own and send no command. */
export const COMMANDS = Object.freeze([...new Set(Object.keys(SEND).map((k) => SEND[k]({ c: 22, percent: 80, text: 'x', in_hours: '0' }, null, 0)[0]))]);

const LIVE = '/vehicle_data?endpoints=charge_state%3Bclimate_state%3Bdrive_state%3Bvehicle_state%3Blocation_data';
/* Every address this file may ask for, and what each costs. */
const ASK = Object.freeze({
  state: { method: 'GET', path: () => '', price: 0 },
  read: { method: 'GET', path: () => LIVE, price: PRICE.read },
  wake: { method: 'POST', path: () => '/wake_up', price: PRICE.wake },
  command: { method: 'POST', path: (name) => (COMMANDS.includes(name) ? `/command/${name}` : null), price: PRICE.command },
});
/* Tesla bills an answer below 500, except these (its billing page). Silence is
   counted as billed: a limit must never be passed by guessing low. */
export const billed = (status) => status === 0 || (status < 500 && ![301, 302, 401, 403, 404, 429].includes(status));

/** One request to one car. Never repeated, never redirected, never thrown:
    { status, body } and status 0 when no answer came. */
export async function askCar(kind, vin, { token, base = teslaBase(), fetchImpl = fetch, name = null, body = null, timeoutMs = TIMEOUT_MS }) {
  const a = ASK[kind]; const tail = a?.path(name);
  if (!a || tail == null || !VIN.test(String(vin))) throw new Error('not something this program may ask of a car');
  const ctl = new AbortController(); const timer = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const r = await fetchImpl(`${base}/api/1/vehicles/${vin}${tail}`, { method: a.method, redirect: 'error', signal: ctl.signal,
      headers: { authorization: `Bearer ${token}`, accept: 'application/json', 'user-agent': 'fleet-dashboard/1.0', ...(a.method === 'POST' ? { 'content-type': 'application/json' } : {}) },
      ...(a.method === 'POST' ? { body: JSON.stringify(body || {}) } : {}) });
    let j = null; try { j = JSON.parse(await r.text()); } catch { /* its status says enough */ }
    return { status: r.status, body: j };
  } catch { return { status: 0, body: null }; } finally { clearTimeout(timer); }
}

/* ── the key for commands ─────────────────────────────────────────────── */

/* ITS OWN KEY, NOT THE COLLECTOR'S. The GitHub job "Tesla token" brings two: one
   that can only read, for the collector, and this one. So a fault anywhere else
   in the product holds nothing that could open a car. */
export function commandKey(now = Date.now()) {
  const token = String(get('TESLA_COMMAND_TOKEN', '') || ''); const until = Number(get('TESLA_COMMAND_EXPIRES', 0)) || 0;
  if (!token) return { token: null, why: 'No key for commands is saved yet. The GitHub job “Tesla token” saves one every 4 hours.' };
  if (until < now + 60_000) return { token: null, why: 'The key for commands has run out. The GitHub job “Tesla token” saves a new one every 4 hours. If this stays longer, run that job by hand.' };
  return { token, until, why: null };
}
/** The rights written inside a Tesla token, or [] when it cannot be read. */
export function rightsOf(token) {
  try { const c = JSON.parse(Buffer.from(String(token).split('.')[1], 'base64url').toString('utf8')); return Array.isArray(c.scp) ? c.scp.map(String) : []; } catch { return []; }
}

/* ── what the car said ────────────────────────────────────────────────── */

const num = (v) => (v == null || v === '' || typeof v === 'boolean' || !Number.isFinite(Number(v)) ? null : Number(v));
const yes = (v) => (typeof v === 'boolean' ? v : null);
/** A live answer, as the page shows it. Its position is kept for 30 days with
    the command that asked for it, and nowhere else. */
export function seenOf(r, now = Date.now()) {
  const c = r?.charge_state || {}; const k = r?.climate_state || {}; const d = r?.drive_state || {}; const v = r?.vehicle_state || {};
  const t = [c.timestamp, v.timestamp, d.timestamp, k.timestamp].map(num).find((x) => x !== null && x > 1.4e12);
  const known = Object.keys(PARTS).filter((p) => num(v[p]) !== null); const miles = num(c.battery_range);
  const lat = num(d.latitude); const lng = num(d.longitude); const real = lat !== null && lng !== null && !(Math.abs(lat) < 1 && Math.abs(lng) < 1);
  const mph = num(d.speed); const odo = num(v.odometer);
  const win = ['fd_window', 'fp_window', 'rd_window', 'rp_window'].map((w) => num(v[w])).filter((x) => x !== null);
  return {
    /* A car's own clock can run ahead of ours: then our time is the honest one. */
    at: new Date(t !== undefined && t <= now ? t : now).toISOString(), gear: typeof d.shift_state === 'string' ? d.shift_state : null, kmh: mph === null ? null : Math.round(mph * MILE),
    lat: real ? lat : null, lng: real ? lng : null, place_at: real && num(d.gps_as_of) ? new Date(num(d.gps_as_of) * 1000).toISOString() : null,
    battery: num(c.battery_level), range_km: miles === null ? null : Math.round(miles * MILE), charging: c.charging_state || null, limit: num(c.charge_limit_soc),
    boot_open: num(v.rt) === null ? null : num(v.rt) !== 0,
    locked: yes(v.locked), sentry: yes(v.sentry_mode), in_seat: yes(v.is_user_present), open_parts: known.length ? known.filter((p) => num(v[p]) !== 0).map((p) => PARTS[p]) : null, windows_open: win.length ? win.some((x) => x !== 0) : null,
    inside_c: num(k.inside_temp), cooling: yes(k.is_climate_on), km: odo === null ? null : Math.round(odo * MILE),
  };
}
/* In Park, or with no gear at all, which is how a car that is switched off
   answers; and not rolling. An answer that carries no drive_state is not one. */
export const isParked = (r) => {
  const d = r?.drive_state; if (!d || !('shift_state' in d)) return null;
  return (d.shift_state == null || d.shift_state === 'P') && !(num(d.speed) > 0);
};
/* The answer's own age, by the car's clock. No time on it is too old. */
export const isOld = (r, now) => { const t = num(r?.drive_state?.timestamp); return t === null || now - t > ANSWER_OLD_MS; };
/* Does the car itself now show what was asked? null where it cannot tell. */
const SHOWS = {
  lock: (s) => s.locked, unlock: (s) => (s.locked === null ? null : !s.locked), windows_close: (s) => (s.windows_open === null ? null : !s.windows_open), windows_vent: (s) => s.windows_open,
  boot: (s) => s.boot_open, charge_limit: (s, a) => (s.limit === null ? null : s.limit === Number(a?.percent)), cool_on: (s) => s.cooling, cool_off: (s) => (s.cooling === null ? null : !s.cooling),
  charge_start: (s) => (s.charging ? ['Charging', 'Starting'].includes(s.charging) : null), charge_stop: (s) => (s.charging ? !['Charging', 'Starting'].includes(s.charging) : null),
  sentry_on: (s) => s.sentry, sentry_off: (s) => (s.sentry === null ? null : !s.sentry),
};

/* ── Tesla's answers, in words ────────────────────────────────────────── */

/* Its reasons for not doing it, where they mean something to the person. The
   first rows are not failures: the car already is as asked. Each of those counts
   for its own commands and no other: "is_charging" after "Stop charging" means it
   did NOT stop, and "requested" is in plenty of refusals. Whatever is not on the
   list is said as "the car did not do it", with Tesla's own words beside it. */
const CHARGE = ['charge_start', 'charge_stop', 'charge_limit', 'port_open'];
const REASON = [
  [/already[_ ]set/i, 'It was like that already.', ['charge_limit', 'temp']], [/already[_ ]closed/i, 'They were closed already.', ['windows_close']],
  [/already[_ ]open/i, 'It was open already.', ['windows_vent', 'port_open']],
  [/^(is_charging|requested)$/i, 'It is charging already.', ['charge_start']], [/^not_charging$/i, 'It was not charging.', ['charge_stop']],
  [/complete/i, 'The battery is already at its limit.', null, CHARGE], [/disconnected/i, 'No cable is in the car.', null, CHARGE], [/no_power/i, 'The charger gives no power.', null, CHARGE],
  [/keyless|remote_start/i, 'Driving without a key is not turned on in the car.'], [/not_supported|unsupported/i, 'This car cannot do that.'],
  [/car_wash/i, 'The car is in car wash mode.'], [/not[_ ](in[_ ])?park|in[_ ]gear|driving/i, 'The car is not parked.'],
  [/buses|offline|asleep|unavailable/i, 'The car did not answer Tesla.'], [/user_present/i, 'Somebody is in the car.'],
];
const short = (v) => (typeof v === 'string' && v.trim() ? v.replace(/[^\x20-\x7e]/g, ' ').replace(/[A-HJ-NPR-Z0-9]{17}/g, 'this car').trim().slice(0, 160) : null);
/** { state, said, tesla_said, signed } for one answer to a command. */
export function verdictOf(action, status, body) {
  const r = body?.response; const err = short(body?.error) || short(body?.error_description); const why = short(r?.reason);
  if (status >= 200 && status < 300 && r?.result === true) return { state: 'done', said: ACTION[action].done, tesla_said: why };
  if (status >= 200 && status < 300 && r?.result === false) {
    const hit = REASON.find(([re, , done, only]) => re.test(why || '') && (!done || done.includes(action)) && (!only || only.includes(action)));
    return hit ? { state: hit[2] ? 'done' : 'not_done', said: hit[1], tesla_said: why } : { state: 'not_done', said: 'The car did not do it.', tesla_said: why };
  }
  const no = (said) => ({ state: 'not_done', said, tesla_said: err });
  if (status === 403 && /protocol|signed/i.test(err || '')) return { ...no('This car only takes signed commands, and we do not hold the signing key.'), signed: true };
  if (status === 401) return no('Tesla refused our key. Nothing was sent to the car.');
  if (status === 403) return no('Tesla does not let us send this to this car.');
  if (status === 402) return no('Tesla’s allowance is used up, or payment is due. Nothing was sent to the car.');
  if (status === 404) return no('Tesla does not know this car on our account.');
  /* The car was awake seconds before. Only Tesla's own word that it could not be
     reached says the command did not arrive. */
  if (status === 408 && /offline|asleep|unavailable/i.test(err || '')) return no('The car did not answer Tesla. It may be asleep or without a signal.');
  if (status === 429) return no('Tesla says we asked too often. Wait a minute and try again.');
  /* Any other answer that is not a refusal (a "yes" that cannot be read, a wait
     that ran out) leaves it open whether the car did it. */
  if (status >= 400 && status < 500 && status !== 408) return no(`Tesla refused it (HTTP ${status}).`);
  return { state: 'unknown', said: 'No answer came, so nobody knows whether it happened. Read the car before you send it again.', tesla_said: err };
}

/* ── one command, from waiting to its end ─────────────────────────────── */

const MONTH = `date_trunc('month', now() AT TIME ZONE 'UTC')::date`;
const thisMonth = (col) => `CASE WHEN spent_month = ${MONTH} THEN ${col} ELSE 0 END`;
/** What this month has cost so far, in US dollars, as Tesla's prices add up. The
    company's figure, whoever asks: one account pays for every fleet's cars. */
export const spentSql = `SELECT ${thisMonth('spent_usd')}::float8 AS usd, ${thisMonth('spent_commands')} AS commands, ${thisMonth('spent_wakes')} AS wakes, ${thisMonth('spent_reads')} AS reads FROM tesla_control`;

class End extends Error { constructor(v) { super(v.said); this.v = v; } }
const notDone = (said, more = {}) => new End({ state: 'not_done', said, ...more });

/** Send one row of tesla_command. Resolves when the row has its end. */
export async function runCommand(row, { q, token, base, fetchImpl = fetch, sleep = (ms) => new Promise((r) => { setTimeout(r, ms); }), now = () => Date.now(), log = defaultLog, many = false, timeoutMs } = {}) {
  const { id, vin, action } = row; const a = ACTION[action]; const args = row.args || {}; let sent = false; let seen = null; let readAt = null;
  const step = (state) => q(`UPDATE tesla_command SET state = $2 WHERE id = $1 AND ended_at IS NULL`, [id, state]);
  /* The price is written down before the request leaves, and taken back when
     Tesla's answer is one it does not bill. The switch, the limit and the price are
     one update of one row, so two cars at once cannot both take the last cent. */
  const giveBack = async (price) => {
    await q(`UPDATE tesla_command SET cost_usd = greatest(0, cost_usd - $2::numeric) WHERE id = $1`, [id, price]);
    await q(`UPDATE tesla_control SET spent_usd = greatest(0, spent_usd - $1::numeric) WHERE spent_month = ${MONTH}`, [price]);
  };
  const ask = async (kind, o = {}) => {
    const { price } = ASK[kind]; const col = { read: 'reads', wake: 'wakes', command: 'commands' }[kind];
    if (price) {
      const [ok] = await q(`WITH paid AS (UPDATE tesla_control SET spent_usd = ${thisMonth('spent_usd')} + $2::numeric,
              ${['commands', 'wakes', 'reads'].map((c) => `spent_${c} = ${thisMonth(`spent_${c}`)}${c === col ? ' + 1' : ''}`).join(', ')}, spent_month = ${MONTH}
            WHERE is_on AND ${thisMonth('spent_usd')} + $2::numeric <= limit_usd AND EXISTS (SELECT 1 FROM tesla_command WHERE id = $1 AND ended_at IS NULL) RETURNING 1)
          UPDATE tesla_command SET cost_usd = cost_usd + $2::numeric, ${col} = ${col} + 1${kind === 'command' ? ', sent_at = now()' : ''}
          WHERE id = $1 AND ended_at IS NULL AND EXISTS (SELECT 1 FROM paid) RETURNING id`, [id, price]);
      if (!ok) {
        const [c] = await q('SELECT is_on FROM tesla_control'); const [mine] = await q('SELECT ended_at FROM tesla_command WHERE id = $1', [id]);
        throw notDone(mine?.ended_at ? 'It was already closed.' : !c?.is_on ? 'Control was turned off before this was sent. Nothing was sent to the car.' : 'This month’s limit for Tesla is reached. Nothing was sent to the car.');
      }
    }
    if (kind === 'command') {
      if (a.parked && (readAt === null || now() - readAt > HOLD_MS)) { await giveBack(price); throw notDone('It took too long here after the car was read, so it is not known to be parked still. Nothing was sent to it. Try again.'); }
      sent = true;
    }
    const r = await askCar(kind, vin, { token, base, fetchImpl, timeoutMs, ...o });
    if (price && !billed(r.status)) await giveBack(price);
    return r;
  };
  const read = async () => {
    readAt = null; const r = await ask('read'); const came = now();
    if (r.status !== 200 || !r.body?.response) return { status: r.status, body: null };
    seen = seenOf(r.body.response, now());
    await q(`UPDATE tesla_command SET seen = $2::jsonb WHERE id = $1`, [id, JSON.stringify(seen)]);
    /* The same answer the collector would have met half an hour later. */
    const reading = readingOf(vin, r.body.response, now());
    if (reading) {
      const k = Object.keys(reading);
      await q(`INSERT INTO tesla_reading (${k.join(', ')}, fetched_at) VALUES (${k.map((_, i) => `$${i + 1}`).join(', ')}, now()) ON CONFLICT (vin, read_at) DO NOTHING`, k.map((x) => reading[x])).catch(() => {});
    }
    readAt = came;
    return { status: 200, body: r.body.response };
  };
  const online = async () => { const r = await ask('state'); return r.status === 200 ? String(r.body?.response?.state || '') : { status: r.status }; };
  const awake = async () => {
    let st = await online();
    if (typeof st === 'object') throw new End({ ...verdictOf(action, st.status || 408, null), state: 'not_done', said: st.status === 401 ? 'Tesla refused our key. Nothing was sent to the car.' : 'Tesla did not say whether the car is awake. Nothing was sent to the car.' });
    if (st === 'online') return false;
    if (!row.may_wake && action !== 'wake') throw notDone(`The car is ${st === 'asleep' ? 'asleep' : 'offline'}. Nothing was sent to it.`);
    await step('waking'); const w = await ask('wake');
    if (w.status === 429) throw notDone('Tesla says we woke this car too often. Wait a minute and try again.');
    if (w.status >= 400 && w.status !== 408) throw notDone('Tesla did not wake the car. Nothing was sent to it.');
    for (const end = now() + WAKE_WAIT_MS; now() < end;) {
      await sleep(WAKE_STEP_MS); st = await online(); if (st === 'online') return true;
    }
    throw notDone(`The car did not wake in ${WAKE_WAIT_MS / 1000} seconds. It may have no signal. Nothing was sent to it.`);
  };

  let end;
  try {
    if (!a || !token) throw notDone('There is no key for commands. Nothing was sent to the car.');
    await awake();
    if (action === 'wake') end = { state: 'done', said: a.done };
    else if (action === 'read') {
      await step('reading'); const r = await read();
      end = r.body ? { state: 'done', said: a.done } : { state: 'not_done', said: r.status === 408 ? 'The car did not answer Tesla. It may be asleep or without a signal.' : 'The car could not be read.', http_status: r.status || null };
    } else {
      if (a.parked) {
        await step('reading'); const r = await read(); const p = r.body ? isParked(r.body) : null;
        if (p === null) throw notDone('The car could not be read first, so it is not known to be parked. Nothing was sent to it.', { http_status: r.status || null });
        if (!p) throw notDone(`The car is being driven${seen?.kmh ? ` (${seen.kmh} km/h)` : ''}. Nothing was sent to it.`);
        if (isOld(r.body, now())) throw notDone('The car’s last word is too old to know that it is parked now. Nothing was sent to it. Try again in a minute.');
        if (a.empty && seen.in_seat !== false) throw notDone(seen.in_seat ? 'Somebody is in the car. Nothing was sent to it.' : 'The car did not say whether somebody is in it. Nothing was sent to it.');
        /* Tesla's one command opens a shut boot and shuts an open one. */
        if (action === 'boot' && seen.boot_open === null) throw notDone('The car did not say whether its boot is shut. Nothing was sent, because the same command would shut an open one.');
        if (action === 'boot' && seen.boot_open) throw notDone('The boot is already open. Nothing was sent, because the same command would shut it.');
      }
      await step('sending');
      const [name, body] = SEND[action](args, seen, now());
      const r = await ask('command', { name, body });
      end = { ...verdictOf(action, r.status, r.body), http_status: r.status || null };
      if (end.signed) await q('UPDATE tesla_car_access SET signed_only = true WHERE vin = $1', [vin]);
      if (end.state === 'done' && a.shows && !many) {
        await step('reading'); await sleep(2500);
        const ok = await read().then((x) => (x.body ? SHOWS[action]?.(seen, args) ?? null : null)).catch(() => null);
        if (ok === false) end.said = `Tesla accepted it, but the car did not show it yet. Read the car again in a moment.`;
      }
    }
  } catch (e) {
    /* Our own fault after the command left is not "nothing happened". */
    end = e instanceof End ? e.v : { state: sent ? 'unknown' : 'not_done', said: sent ? 'Something failed after it was sent, so nobody knows whether it happened. Read the car before you send it again.' : 'Something failed here. Nothing was sent to the car.' };
    if (!(e instanceof End)) log.error('tesla-control', 'a command failed here', { id: String(id), err: String(e?.message || e).slice(0, 160) });
  }
  await q(`UPDATE tesla_command SET state = $2, said = $3, tesla_said = $4, http_status = $5, ended_at = now() WHERE id = $1 AND ended_at IS NULL`, [id, end.state, end.said, end.tesla_said || null, end.http_status || null]);
  log.info('tesla-control', action, { id: String(id), state: end.state, http: end.http_status || null });
  return end;
}

/* The rows this process is working through. Seventy cars, three at a time, can
   wait longer than a lost row is given, and they are not lost. */
const HELD = new Set();
/** Several rows, at most three cars at a time. Never rejects. */
export async function runBatch(rows, opts) {
  let i = 0; const many = rows.length > 1; for (const r of rows) HELD.add(String(r.id));
  const worker = async () => { while (i < rows.length) { const r = rows[i]; i += 1; try { await runCommand(r, { ...opts, many }); } catch (e) { (opts.log || defaultLog).error('tesla-control', 'a row did not end', { err: String(e?.message || e).slice(0, 160) }); } finally { HELD.delete(String(r.id)); } } };
  await Promise.all(Array.from({ length: Math.min(3, rows.length) }, worker));
}

/** Rows a restart left open. A command that had left is unknown, one that had
    not is not done. Also clears what a car said, its place with it, after 30 days. */
export async function closeLost(q) {
  await q(`UPDATE tesla_command SET ended_at = now(), state = CASE WHEN sent_at IS NULL THEN 'not_done' ELSE 'unknown' END,
        said = CASE WHEN sent_at IS NULL THEN 'The app restarted before it was sent. Nothing was sent to the car.' ELSE 'The app restarted while it was being sent, so nobody knows whether it happened. Read the car before you send it again.' END
      WHERE ended_at IS NULL AND asked_at < now() - interval '${LOST_AFTER_MIN} minutes' AND NOT id = ANY($1::bigint[])`, [[...HELD]]);
  await q(`UPDATE tesla_command SET seen = NULL WHERE seen IS NOT NULL AND asked_at < now() - interval '30 days'`);
}
