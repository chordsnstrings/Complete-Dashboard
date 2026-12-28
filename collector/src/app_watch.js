/* THE COLLECTOR ASKS WHETHER THE APP ANSWERS, every five minutes.
   ───────────────────────────────────────────────────────────────────────
   docs/RUN-PLAN.md. The two programs watched each other in one direction only.
   The API watches the collector: every source's stall clock is in it
   (api/alerts.js, "The worker's death IS seen"). The API's own watcher runs
   inside the API, and its header says so: "What it cannot see is its own death:
   if the API is down, nothing here runs." So a deploy that did not start, or a
   start that never finished, was found when somebody opened the page.

   WHAT IS ASKED is the public address people use, /api/health, and not the
   program beside this one: a wrong certificate, an address that points nowhere
   and a load balancer with nothing behind it are "down" to every person too.
   Three things count as no answer: nothing came back in ten seconds, it came back
   as anything but 200 and "ok", or it says it is still starting. It answers
   "starting" with 200 while every other address answers 503, on purpose, so that
   the platform does not roll a deploy back; a start that lasts longer than three
   questions is down for whoever is waiting for a page.

   THREE IN A ROW, THEN ONE MESSAGE. A deploy takes a minute or two and is not
   news. Told once, by the push the other alerts use (src/ntfy.js). Where the
   push is not accepted, by e-mail to the people on the to-do list who are an
   Owner or look after the logins: they are the only addresses anybody wrote down
   for this. A message nobody accepted is tried again at every question until it
   is, and once more when the app is back: "it was down from … to …" is worth
   sending even if the first message never went.

   UP AND DOWN ALL MORNING IS ONE PIECE OF NEWS, NOT TWENTY. Every stop sent two
   messages, so an app that fell over every twenty minutes rang the phone six
   times an hour, and an alarm that rings all day is switched off (review,
   2026-12-28). So after "it answers again" went out, nothing is sent for one
   hour. Is it down when that hour is over, or later, the message goes then and
   says how often it stopped in between. A stop that came and went inside the
   hour is written down on Collection health with the reason nobody was told.

   THE DATABASE MAY BE WHAT IS DOWN. So the count is kept here, in memory, and
   written down when it can be: with the database gone the push still goes.

   WHAT THIS CANNOT SEE: the collector's own platform. Both programs run on one
   account in one region; if that goes, both go. Only something outside can say
   so (docs/BACKUP-RESTORE.md, "Watching from outside"). */
import { publish as ntfyPublish } from './ntfy.js';
import { get } from './settings.js';
import { http as realHttp } from './http.js';
import { log as defaultLog } from './log.js';
import { resendSend, esc } from './daily_report.js';

export const FAILS_TO_TELL = 3;
export const QUIET_MS = 60 * 60e3;
export const QUIET_WHY = 'it was within one hour of the message that it was back';
export const NO_ADDRESS = 'the app’s own address (PUBLIC_URL) is not set for the collector, so it cannot ask';
const WAIT_MS = 10_000;

/** One question. { ok, said, http_status, ms } — never throws. */
export async function askApp(url, { fetchImpl = fetch, waitMs = WAIT_MS } = {}) {
  const t0 = Date.now(); const done = (ok, said, status = null) => ({ ok, said, http_status: status, ms: Date.now() - t0 });
  try {
    const r = await fetchImpl(`${String(url).trim().replace(/\/+$/, '')}/api/health`, { signal: AbortSignal.timeout(waitMs), redirect: 'follow', headers: { accept: 'application/json', 'cache-control': 'no-store' } });
    const b = await r.json().catch(() => null);
    if (r.status !== 200) return done(false, `it answered with the error ${r.status}`, r.status);
    if (!b || b.ok !== true) return done(false, 'something answered, and it was not the app', r.status);
    if (b.migrating) return done(false, 'it is still starting, so no page opens yet', r.status);
    return done(true, 'it answered', r.status);
  } catch (e) {
    return done(false, e?.name === 'TimeoutError' || e?.name === 'AbortError' ? `nothing came back in ${Math.round(waitMs / 1000)} seconds` : 'it could not be reached');
  }
}

const clock = (t) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Dubai', weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(t)).replace(',', '');
const lasted = (ms) => { const m = Math.max(1, Math.round(ms / 60e3)); return m < 90 ? `${m} ${m === 1 ? 'minute' : 'minutes'}` : `${Math.round(m / 6) / 10} hours`; };

export const downMessage = ({ began, said, fails, url, between = 0, backAt = null }) => ({ title: 'The dashboard does not answer', priority: 5, tags: ['rotating_light'], click: url || null,
  message: `It was asked ${fails} times since ${clock(began)} (Dubai) and ${said}.${between && backAt ? `\nIt also stopped ${between === 1 ? 'once' : `${between} times`} between ${clock(backAt)}, when we said it was back, and now.` : ''}\nNobody can open a page or record anything. The collector still runs and data still comes in.\nLook at the last deployment on DigitalOcean first.` });
export const backMessage = ({ began, ended, url, told }) => ({ title: 'The dashboard answers again', priority: 3, tags: ['white_check_mark'], click: url || null,
  message: `It was down from ${clock(began)} to ${clock(ended)} (Dubai), ${lasted(ended - began)}.${told ? '' : ' The message that it was down could not be sent at the time.'}` });

/* The addresses written down for this and nobody else's: To do, by e-mail. */
const keepers = (q) => q(`SELECT address FROM todo_email WHERE ended_at IS NULL AND roles && ARRAY['OWN', 'CON', 'ACC'] ORDER BY id`).then((r) => r.map((x) => x.address));

/** Push first; the e-mail only where the push did not go. { how, error } */
async function tell(m, { q, publish, http, idem }) {
  const p = await publish(m).catch((e) => ({ ok: false, error: String(e?.message || e) })); if (p.ok) return { how: 'push', error: null };
  if (/NTFY_TOPIC/.test(p.error)) p.error = 'no push topic is set for the collector';
  const key = get('RESEND_API_KEY', ''); const to = key ? await keepers(q).catch(() => []) : [];
  if (!to.length) return { how: null, error: `${p.error}; ${key ? 'and nobody on the to-do e-mails is an Owner or looks after the logins' : 'and no key for sending e-mail is set'}` };
  const bad = []; let sent = 0;
  for (const a of to) {
    const r = await resendSend({ http, key, from: get('REPORT_FROM', 'Ecosine Fleet <reports@ecosine.ae>'), to: a, subject: m.title, text: `${m.message}${m.click ? `\n\n${m.click}` : ''}`,
      html: `<p style="font:16px/1.5 sans-serif">${esc(m.message).replace(/\n/g, '<br>')}${m.click ? `<br><br><a href="${esc(m.click)}">Open the dashboard</a>` : ''}</p>`, idem: `${idem}/${a}` }).catch((e) => ({ ok: false, error: String(e?.message || e).slice(0, 160) }));
    if (r.ok) sent += 1; else bad.push(r.error);
  }
  return sent ? { how: 'e-mail', error: null } : { how: null, error: `${p.error}; e-mail: ${bad[0]}` };
}
/* Who would hear it if it stopped now, said on Collection health before it does. */
async function couldTell(q) {
  if (String(get('NTFY_TOPIC', '') || '').trim()) return { how: 'push', why: null };
  if (!get('RESEND_API_KEY', '')) return { how: null, why: 'no push topic and no key for sending e-mail are set for the collector (Settings)' };
  return (await keepers(q)).length ? { how: 'e-mail', why: null } : { how: null, why: 'no push topic is set for the collector (Settings), and nobody who gets the to-do e-mails is an Owner or looks after the logins' };
}

/* backAt: when "it answers again" last went out. between: the stops since then
   that nobody was told of. */
export const newState = () => ({ loaded: false, fails: 0, began: null, told: false, outage: null, tries: 0, backAt: null, between: 0 });
const mine = newState();

/** One round. Everything that reaches outside is handed in, so no test can. */
export async function appWatchTick({ q, now = Date.now(), url = get('PUBLIC_URL', ''), fetchImpl = fetch, publish = ntfyPublish, http = realHttp, state = mine, log = defaultLog } = {}) {
  const keep = (text, args) => q(text, args).catch((e) => { log.warn('app-watch', 'could not write it down', { err: String(e?.message || e).slice(0, 120) }); return []; });
  /* A collector that restarted in the middle of an outage carries on with it. */
  if (!state.loaded) {
    try {
      const [w] = await q('SELECT fails, failing_since, asked_at FROM app_watch'); const [o] = await q('SELECT id::int AS id, began_at, told_at FROM app_outage WHERE ended_at IS NULL');
      /* Two failures of last week are not the first two of today. */
      if (w && !state.fails && now - +new Date(w.asked_at) < 20 * 60e3) { state.fails = w.fails; state.began = w.failing_since ? +new Date(w.failing_since) : null; }
      if (o) { state.outage = o.id; state.told = Boolean(o.told_at); state.began = +new Date(o.began_at); state.fails = Math.max(state.fails, FAILS_TO_TELL); }
      const [b] = await q(`SELECT max(back_told_at) AS at, (SELECT count(*)::int FROM app_outage o WHERE o.ended_at IS NOT NULL AND o.told_at IS NULL AND o.began_at >= (SELECT max(back_told_at) FROM app_outage)) AS n FROM app_outage`);
      if (b?.at && !(state.backAt > +new Date(b.at))) { state.backAt = +new Date(b.at); state.between = Math.max(state.between, b.n); }
      state.loaded = true;
    } catch { /* asked again next time; the count goes on in memory */ }
  }
  const could = await couldTell(q).catch(() => ({ how: null, why: 'the database did not answer' }));
  const at = new Date(now).toISOString();
  const save = (r) => keep(`INSERT INTO app_watch (one, asked_at, ok, said, http_status, ms, fails, failing_since, last_ok_at, tell_how, tell_why) VALUES (true, $1, $2, $3, $4, $5, $6, $7, CASE WHEN $2 THEN $1::timestamptz END, $8, $9)
      ON CONFLICT (one) DO UPDATE SET asked_at = EXCLUDED.asked_at, ok = EXCLUDED.ok, said = EXCLUDED.said, http_status = EXCLUDED.http_status, ms = EXCLUDED.ms, fails = EXCLUDED.fails,
        failing_since = EXCLUDED.failing_since, last_ok_at = coalesce(EXCLUDED.last_ok_at, app_watch.last_ok_at), tell_how = EXCLUDED.tell_how, tell_why = EXCLUDED.tell_why`,
  [at, r.ok, r.said, r.http_status, r.ms, state.fails, state.began ? new Date(state.began).toISOString() : null, could.how, could.why]);
  if (!String(url || '').trim()) { await save({ ok: null, said: NO_ADDRESS, http_status: null, ms: null }); return { asked: false, why: NO_ADDRESS }; }

  const r = await askApp(url, { fetchImpl }); const out = { asked: true, ok: r.ok, said: r.said, told: null };
  const quiet = state.backAt != null && now - state.backAt < QUIET_MS;
  if (r.ok) {
    const { began, told, outage, fails } = state; const wasDown = fails >= FAILS_TO_TELL;
    if (wasDown) {
      /* Nobody was told that it stopped, because of the hour: nobody is told
         that it is back either. It is counted, and said with the next one. */
      const s = quiet && !told ? { how: null, error: null } : await tell(backMessage({ began, ended: now, url, told }), { q, publish, http, idem: `app-back/${began}` });
      if (s.how) { state.backAt = now; state.between = 0; } else if (!told) state.between += 1;
      out.told = s.how ? 'back' : null; out.error = s.error;
      if (outage) await keep('UPDATE app_outage SET ended_at = $2, back_told_at = $3, back_told_how = $4 WHERE id = $1', [outage, at, s.how ? at : null, s.how]);
      else await keep('INSERT INTO app_outage (began_at, found_at, ended_at, said, told_at, told_how, back_told_at, back_told_how) VALUES ($1, $1, $2, $3, $4, $5, $6, $7)', [new Date(began).toISOString(), at, 'the database did not answer either while it was down', told ? at : null, told ? 'push' : null, s.how ? at : null, s.how]);
      log.info('app-watch', 'the app answers again', { down_minutes: Math.round((now - began) / 60e3), told: s.how });
    }
    Object.assign(state, { fails: 0, began: null, told: false, outage: null, tries: 0 });
    await save(r); return out;
  }
  state.fails += 1; state.began ??= now;
  if (state.fails >= FAILS_TO_TELL) {
    if (!state.outage) { const [o] = await keep('INSERT INTO app_outage (began_at, said) VALUES ($1, $2) RETURNING id::int AS id', [new Date(state.began).toISOString(), r.said]); state.outage = o?.id ?? null; }
    if (!state.told && quiet) {
      out.quiet = true; if (state.outage) await keep('UPDATE app_outage SET told_error = $2 WHERE id = $1 AND told_error IS NULL', [state.outage, QUIET_WHY]);
    } else if (!state.told) {
      const s = await tell(downMessage({ began: state.began, said: r.said, fails: state.fails, url, between: state.between, backAt: state.backAt }), { q, publish, http, idem: `app-down/${state.began}` });
      state.told = Boolean(s.how); out.told = s.how ? 'down' : null; out.error = s.error;
      if (state.outage) await keep('UPDATE app_outage SET told_at = $2, told_how = $3, told_error = $4 WHERE id = $1', [state.outage, s.how ? at : null, s.how, s.error ? String(s.error).slice(0, 300) : null]);
      log.error('app-watch', 'the app does not answer', { said: r.said, fails: state.fails, told: s.how, error: s.error });
    }
  }
  await save(r); return out;
}
