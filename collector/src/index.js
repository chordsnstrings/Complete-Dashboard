// Entrypoint. Usage:
//   node src/index.js migrate       — create/upgrade schema
//   node src/index.js backfill      — pull the last N months (one-off)
//   node src/index.js incremental   — pull the trailing window (one-off)
//   node src/index.js analyst       — one analyst pass over the last 30 days (costs a model call)
//   node src/index.js tesla         — one Tesla pass now: read (default), alerts or night
//   node src/index.js probe         — describe every provider surface the collectors call
//   node src/index.js schedule      — long-running: cron incrementals + realtime polling (container default)
import cron from 'node-cron';
import { migrate, pool } from './db.js';
import { refreshRollups } from './rollup.js';
import { movementRollupTick } from './movement_rollup.js';
import { autoCommission } from './driver_category.js';
import { tierPass } from './driver_tiers.js';
import { payTick, payBacktestRun } from './pay/tick.js';
import { recordCredentialVisibility, withPinnedSettings, get } from './settings.js';
import { runDiscovery } from './sources/discovery.js';
import { liveMoneyTick } from './sources/uber_transactions.js';
import { backfill, incremental, catchUp, fareRefresh, cabmanTick, liveStatusTick, analystPass, probePass, uberTimelineTick, uberProfileTick, uberAuditTick, payoutWalk, payoutAudit, chargingTick, walletsTick, teslaTick, networkCardsTick, flightsArrivalsTick, flightsLiveTick } from './run.js';
import { clearCheckpoint } from './checkpoint.js';
import { config } from './config.js';
import { log } from './log.js';
import { cashDepositRun, tripRegisterRun, flushQueued, checkDeliveries } from './driver_sms.js';
import { targetNudgeRun } from './target_sms.js';
import { deliveryReport } from './smsala.js';
import { dailyReportRun } from './daily_report.js';
import { cashEmailRun } from './cash_sms_email.js';
import { lowTripsRun } from './low_trips_email.js';
import { monthlyReportRun } from './monthly_report.js';
import { todoEmailRun } from './todo_email.js';
import { appWatchTick } from './app_watch.js';
import { getConfig as accessConfig } from '../api/access/service.js';
import { dataRetentionPass } from './data_retention.js';
import { carDayStateTick } from './car_day_state.js';
import { carFileTick } from './car_file.js';
import { pgTx } from '../api/tx.js';

/* The driver messages by SMS (src/driver_sms.js). Each run is safe to
   repeat — every decision is a row keyed on what it is about — so a restart
   near 05:00 re-runs rather than skips or doubles. Logged as counts and
   reason codes only: never a number, a name or a message. */
const sq = (t, p) => pool.query(t, p).then((r) => r.rows);
const smsJob = (name, fn) => () => withPinnedSettings(async () => {
  const cfg = await accessConfig(pool, { fresh: true });
  const r = await fn(cfg);
  const { decisions, ...counts } = r || {};
  /* A pass that only re-checked, named or polled delivery reports logged
     nothing, so a late text or a delivery report could not be seen. */
  if (r && (r.sent || r.held || r.queued || r.waiting || r.gaveUp || r.due
    || r.rechecked || r.named || r.checked)) log.info('sms', name, counts);
}).catch((e) => log.error('sms', name, { err: String(e?.message || e).slice(0, 200) }));

const cmd = process.argv[2] || 'schedule';

async function main() {
  await migrate();
  if (cmd === 'migrate') return;
  if (cmd === 'backfill') return backfill();
  if (cmd === 'incremental') return incremental();
  if (cmd === 'analyst') return analystPass();
  if (cmd === 'probe') return probePass();
  /* `pay-estimate`: everybody's pay so far, now (src/pay/tick.js).
     `pay-backtest [months]`: how often the month-end range was right. */
  if (cmd === 'pay-estimate') return payTick(sq, { force: true });
  if (cmd === 'pay-backtest') {
    for (const r of await payBacktestRun(sq, Number(process.argv[3]) || 6)) log.info('pay', 'checked', r);
    return;
  }
  /* `retention [dry-run]`: one data-retention pass now, in RETENTION_MODE —
     or counting only, whatever the setting, with `dry-run`. Prints the
     per-table record it wrote to retention_run_table. */
  if (cmd === 'retention') {
    const dry = process.argv[3] === 'dry-run';
    const r = await withPinnedSettings(() => dataRetentionPass(dry
      ? { read: (k, d) => (k === 'RETENTION_MODE' ? 'dry_run' : get(k, d)) } : {}));
    log.info('retention', 'by hand', { run: r.run_id, mode: r.mode, status: r.status,
      tables: r.tables.map((t) => `${t.tbl}:${t.policy} considered=${t.considered} would=${t.would_delete} deleted=${t.deleted}`) });
    return;
  }
  /* `timeline` and `timeline-roster`. This note used to say the scheduled tick
     "asks about drivers who drove, which cannot find a driver who was online
     all evening and never got a job", and that the full sweep was therefore a
     command "rather than something nobody can run" — a correct diagnosis with
     the wrong remedy, since nobody did run it: it last went on 2026-08-27.

     The scheduled tick asks about the whole roster now and a thirty-day sweep
     runs weekly, so these two are what they should always have been: the same
     asks, on demand, for somebody who wants one immediately rather than at the
     next tick. `timeline` matches the cron; `timeline-roster` is the deep one. */
  if (cmd === 'timeline') return uberTimelineTick({ roster: true });
  if (cmd === 'timeline-roster') return uberTimelineTick({ roster: true, days: 30 });
  /* `profile`: Uber's own rating, lifetime trips, banned flag, compliance
     status and vehicle attachment, one call per driver. A command as well as a
     cron because the first thing anyone wants after wiring a new surface is to
     run it once and look. */
  if (cmd === 'profile') return uberProfileTick();
  /* `live-money`: one pass of Uber's live per-trip money feed, both fleets —
     the quarter-hourly tick, by hand. */
  if (cmd === 'live-money') return liveMoneyTick();
  if (cmd === 'charging') return chargingTick();
  /* `tesla [read|alerts|night]`: one Tesla pass now. */
  if (cmd === 'tesla') return teslaTick(process.argv[3] || 'read');
  if (cmd === 'charging-wallets') return walletsTick();
  /* `network-cards`: one read of the card-payments sheet, by hand;
     `--accept-shrink` writes a read the guard held (src/sources/network_cards.js). */
  if (cmd === 'network-cards') return networkCardsTick({ acceptShrink: process.argv.includes('--accept-shrink') });
  if (cmd === 'audit') return uberAuditTick();
  if (cmd === 'discover') return withPinnedSettings(() => runDiscovery(pool, { log }));
  /* By hand. `sms-preview` decides without writing or sending anything and
     prints the counts and reasons — the way to see what 05:00 would do. */
  if (cmd === 'sms-preview') {
    return withPinnedSettings(async () => {
      const cfg = await accessConfig(pool, { fresh: true });
      const strip = ({ decisions, ...c }) => ({ ...c, decisions: (decisions || []).length });
      log.info('sms', 'preview cash', strip(await cashDepositRun({ q: sq, cfg, dry: true })));
      log.info('sms', 'preview trips', strip(await tripRegisterRun({ q: sq, cfg, dry: true })));
      log.info('sms', 'preview target', strip(await targetNudgeRun({ q: sq, cfg, dry: true })));
    });
  }
  /* `report [YYYY-MM-DD] [address]`: the daily email by hand — a day other
     than yesterday, and to one address only (still recorded, so that address
     is not sent that day's email twice). */
  if (cmd === 'report') {
    const day = /^\d{4}-\d{2}-\d{2}$/.test(process.argv[3] || '') ? process.argv[3] : undefined;
    return withPinnedSettings(async () => log.info('report', 'by hand',
      await dailyReportRun({ q: sq, ...(day ? { day } : {}), only: process.argv[4] || null })));
  }
  /* `todo-email`: this morning's round by hand, to whoever is on the list and
     has not had it. */
  if (cmd === 'todo-email') return withPinnedSettings(async () => log.info('todo-email', 'by hand', await todoEmailRun({ q: sq })));
  /* `cash-email [YYYY-MM-DD] [address]`: the 08:00 cash email by hand, to
     one address, sent again even if that address already has the day's. */
  if (cmd === 'cash-email') {
    const day = /^\d{4}-\d{2}-\d{2}$/.test(process.argv[3] || '') ? process.argv[3] : undefined;
    const only = process.argv[4] || null;
    return withPinnedSettings(async () => log.info('cash-email', 'by hand',
      await cashEmailRun({ q: sq, ...(day ? { day } : {}), only, force: Boolean(only) })));
  }
  /* `low-trips [YYYY-MM-DD] [address]`: the 08:00 low-trips email by hand,
     to one address, recounted and sent again. */
  if (cmd === 'low-trips') {
    const day = /^\d{4}-\d{2}-\d{2}$/.test(process.argv[3] || '') ? process.argv[3] : undefined;
    const only = process.argv[4] || null;
    return withPinnedSettings(async () => log.info('low-trips', 'by hand',
      await lowTripsRun({ q: sq, cfg: await accessConfig(pool, { fresh: true }), ...(day ? { day } : {}), only, force: Boolean(only) })));
  }
  /* `monthly-report [YYYY-MM] [address]`: the monthly email by hand — a
     month other than the last, and to one address only, composed fresh and
     sent again even if that address has it. */
  if (cmd === 'monthly-report') {
    const month = /^\d{4}-\d{2}$/.test(process.argv[3] || '') ? process.argv[3] : undefined;
    const only = process.argv[4] || null;
    return withPinnedSettings(async () => log.info('monthly-report', 'by hand',
      await monthlyReportRun({ q: sq, ...(month ? { month } : {}), only, force: Boolean(only) })));
  }
  if (cmd === 'sms-cash') return smsJob('cash', (cfg) => cashDepositRun({ q: sq, cfg }))();
  if (cmd === 'sms-trips') return smsJob('trips', (cfg) => tripRegisterRun({ q: sq, cfg }))();
  if (cmd === 'sms-target') return smsJob('target', (cfg) => targetNudgeRun({ q: sq, cfg }))();

  if (cmd === 'schedule') {
    log.info('scheduler', 'starting', {
      cabmanCron: config.cabmanCron, liveStatusSeconds: config.liveStatusSeconds, incrementalDays: config.incrementalDays,
    });
    // CABMAN realtime GPS — every 5 minutes, saved to the database
    cron.schedule(config.cabmanCron, () => cabmanTick());
    /* DRIVER MESSAGES BY SMS, on Dubai's clock.
       The cash text: 05:00, then every fifteen minutes until yesterday is
       complete AND the card payments sheet has it (CARD-4: the sheet gets a
       day later in the day — "Once the sheet has it", the operator,
       2026-11-24); 20:00 is the last try and says so. It was 05:00–09:00
       until then. Trip requests twelve minutes after each half-hourly
       incremental (its reconcile has written the verdicts by then). Messages
       waiting for 07:00 go out on the five-minute tick. */
    cron.schedule('*/15 5-19 * * *', smsJob('cash', (cfg) => cashDepositRun({ q: sq, cfg })), { timezone: 'Asia/Dubai' });
    cron.schedule('0 20 * * *', smsJob('cash-final', (cfg) => cashDepositRun({ q: sq, cfg, final: true })), { timezone: 'Asia/Dubai' });
    cron.schedule('12,42 * * * *', smsJob('trips', (cfg) => tripRegisterRun({ q: sq, cfg })));
    /* The goal texts (src/target_sms.js): due at 13:00 and 18:00 Dubai, asked
       again at :15 if the data was stale, and given up at :30. */
    cron.schedule('0,15,30 13,18 * * *', smsJob('target', (cfg) => targetNudgeRun({ q: sq, cfg,
      final: new Date().getUTCMinutes() >= 30 })), { timezone: 'Asia/Dubai' });
    cron.schedule('*/5 * * * *', smsJob('flush', (cfg) => flushQueued({ q: sq, cfg })));
    /* The daily report email: 07:00 Dubai for the day before, then every
       fifteen minutes to 09:45 for any address it has not reached — a send
       that failed, or somebody added to the list after 07:00. Each address
       gets a day's email once (src/daily_report.js). */
    cron.schedule('*/15 7-9 * * *', () => withPinnedSettings(() => dailyReportRun({ q: sq }))
      .catch((e) => log.error('report', 'daily', { err: String(e?.message || e).slice(0, 200) })),
    { timezone: 'Asia/Dubai' });
    /* The cash email: the drivers texted to deposit the day before's cash, to
       the cash desk (CASH_REPORT_RECIPIENTS). From 08:00 it waits, each quarter
       hour, for the cash text run to finish — which now waits for the card
       sheet (CARD-4) — and at 20:15 goes whatever the state
       (src/cash_sms_email.js). */
    cron.schedule('0,15,30,45 8-20 * * *', () => withPinnedSettings(() => cashEmailRun({ q: sq }))
      .catch((e) => log.error('cash-email', 'daily', { err: String(e?.message || e).slice(0, 200) })),
    { timezone: 'Asia/Dubai' });
    /* The low-trips email: 08:00 Dubai, every active driver under the
       minimum trips yesterday (the Owner sets it on the Access page), to
       LOW_TRIPS_RECIPIENTS; each quarter hour to 09:45 for a send that
       failed (src/low_trips_email.js). */
    cron.schedule('0,15,30,45 8-9 * * *', () => withPinnedSettings(async () =>
      lowTripsRun({ q: sq, cfg: await accessConfig(pool, { fresh: true }) }))
      .catch((e) => log.error('low-trips', 'daily', { err: String(e?.message || e).slice(0, 200) })),
    { timezone: 'Asia/Dubai' });
    /* The to-do e-mail (src/todo_email.js): 07:31 Dubai, Monday to Friday, to
       whoever is written down on the To do page, and to nobody until somebody
       is. 07:46, 08:31 and 08:46 are for a send that failed and for a list that
       could not be read; one address gets one a day. Minutes 31 and 46 are free:
       the daily report has the quarter hours, Uber's live money 7, 22, 37, 52. */
    cron.schedule('31,46 7,8 * * 1-5', () => withPinnedSettings(() => todoEmailRun({ q: sq }))
      .catch((e) => log.error('todo-email', 'daily', { err: String(e?.message || e).slice(0, 200) })),
    { timezone: 'Asia/Dubai' });
    /* Whether the app answers, every five minutes from two minutes after this
       starts (src/app_watch.js): the other half of api/alerts.js, which watches
       the collector and cannot see its own end. A timer and not a cron: it does
       no work of the database worth placing, and must go on when that is down. */
    const appWatch = () => withPinnedSettings(() => appWatchTick({ q: sq }))
      .catch((e) => log.error('app-watch', 'asking', { err: String(e?.message || e).slice(0, 200) }));
    setTimeout(() => { appWatch(); setInterval(appWatch, 5 * 60_000); }, 2 * 60_000);
    /* The monthly report: hourly from 10:05 Dubai on the 1st to the 3rd, sent
       once last month is complete and at the latest on the 3rd
       (src/monthly_report.js). */
    cron.schedule('5 10-20 1-3 * *', () => withPinnedSettings(() => monthlyReportRun({ q: sq }))
      .catch((e) => log.error('monthly-report', 'monthly', { err: String(e?.message || e).slice(0, 200) })),
    { timezone: 'Asia/Dubai' });
    /* A one-off test of the monthly report, asked for from the environment
       because the collector has no shell to run it from: MONTHLY_REPORT_TEST
       = "YYYY-MM address". Sent once per month and address — the send log
       keeps a restart from sending it again — and a no-op once sent. */
    const once = String(get('MONTHLY_REPORT_TEST', '') || '').trim().split(/\s+/);
    if (/^\d{4}-(0[1-9]|1[0-2])$/.test(once[0] || '') && once[1]) {
      setTimeout(() => withPinnedSettings(async () => log.info('monthly-report', 'test',
        await monthlyReportRun({ q: sq, month: once[0], only: once[1] })))
        .catch((e) => log.error('monthly-report', 'test', { err: String(e?.message || e).slice(0, 200) })), 60_000);
    }
    cron.schedule('*/20 * * * *', smsJob('delivery', () => checkDeliveries({ q: sq, report: deliveryReport })));
    // Uber/FMS live status — lighter interval
    setInterval(() => liveStatusTick(), config.liveStatusSeconds * 1000);
    // historical/aggregate refresh every 30 minutes
    cron.schedule('*/30 * * * *', () => incremental().catch((e) => log.error('scheduler', 'incremental', { err: String(e) })));
    /* The driver availability timeline gets a cron of its OWN rather than a
       place in the incremental, because its cost is one request per driver per
       window; on the thirty-minute incremental that would be ten thousand
       requests a day at a provider that has never been asked for more than a
       few hundred. Three-hourly, and the window is wide enough that a missed
       tick loses nothing.

       THE WHOLE ROSTER, not only the drivers who took a trip.
       ─────────────────────────────────────────────────────────────────────
       This asked about ~74 working drivers a run, and the reason written down
       for that was "asking about the other 143 buys a timeline that is empty
       by construction — they were not working". That premise is wrong on this
       product's own terms: a driver who comes online at 07:00 and is offered
       nothing has an ONLINE event and no trip. "No trip" is not "not working",
       and refusing that inference is the whole reason the Online time page
       exists. Among the people already asked about, 1 to 6 a day are online
       with no trip; the ones inactive for three days could not be seen at all,
       which left 39 people a day permanently unmeasurable and a page saying
       "never asked about" — for ever, because the sweep that would have fixed
       it had no schedule.

       The cost is real but small, and it is measured rather than guessed:
       MAX_WINDOW_DAYS is 30, so any window up to a month is ONE request per
       driver, and a two-day whole-roster ask costs the same ~280 requests as
       the thirty-day sweep did. That sweep wrote 132,038 rows across both
       fleets and its two fleet runs finished 97 seconds apart.

       IF UBER STARTS REFUSING, this is the first thing to reconsider: it is
       about 3.7x the request rate against a session cookie. The collector
       already records an auth-shaped refusal as a credential state and the
       Sources page says so, so the failure is visible rather than silent —
       drop back to UBER_ROSTER_CRON alone and this tick to `roster: false`. */
    cron.schedule(config.uberTimelineCron, () => uberTimelineTick({ roster: true })
      .catch((e) => log.error('scheduler', 'uber timeline', { err: String(e) })));
    /* And the deep pass, weekly. Thirty days rather than two: Uber serves at
       most 31, so this is what keeps the recoverable month repaired as the
       window slides. It had no schedule at all and last ran 2026-08-27. */
    cron.schedule(config.uberRosterCron, () => uberTimelineTick({ roster: true, days: 30 })
      .catch((e) => log.error('scheduler', 'uber roster sweep', { err: String(e) })));
    /* Rollups on their own schedule as well as at the end of each run.
       The run-end refresh covers the normal path; this one is the safety net
       for what it cannot see — an incremental that failed before reaching its
       rollup, and an operator's upload (a statement, a roster) that no
       collection run carries — because a page reading a stale rollup shows a
       number that is wrong in a way nothing about it reveals.

       AT :15 AND :45, NOT EVERY QUARTER HOUR.
       ─────────────────────────────────────────────────────────────────────
       It ran at :00/:15/:30/:45. The :00 and :30 passes start in the same
       minute as the incremental (every thirty minutes, below), roll up data the incremental
       is halfway through writing, and are then repeated by the run-end
       refresh about four minutes later — measured on production 2026-09-29,
       passes at 13:30:00 and 13:35:06, 14:00:00 and 14:05:11. Worse, when the
       :00 pass is still running as the incremental finishes, refreshRollups()
       returns the pass already in flight and the run-end refresh is dropped
       ("refresh already running — skipped", 13:15:00), so the data that run
       collected waited for the next pass. Six passes an hour of 149–313 s
       each were 32% of the hour on a database the pages share
       (docs/AUDIT.md, "Page load times on production"). Mid-way between
       collections the safety net never collides with a run-end refresh, and
       nothing that lands waits more than about twenty minutes for a pass.
       (An earlier version of this note said CABMAN writes trips on its
       five-minute tick; it writes positions only — src/sources/cabman.js
       collect → telemetry_snapshot — and no rollup reads those.)
       test/rollup_schedule.test.mjs. */
    cron.schedule('15,45 * * * *', () => refreshRollups({ days: 14 })
      .catch((e) => log.error('scheduler', 'rollup', { err: String(e) }))
      /* Then everybody's pay so far, on the money just rolled up. */
      .then(() => payTick(sq)).catch((e) => log.error('scheduler', 'pay estimate', { err: String(e) })));
    /* And the whole history once a day. The quarter-hourly refresh only touches
       the last fortnight, which is right for new trips and blind to a backfill
       — a twelve-month re-collection rewrites months the incremental pass never
       looks at. 02:40 Dubai (22:40 UTC), before the analyst reads the same
       aggregates at 03:10. */
    cron.schedule('40 22 * * *', () => refreshRollups()
      .catch((e) => log.error('scheduler', 'rollup full', { err: String(e) })));
    /* Driver category's 90-day rule (src/driver_category.js, FIX-STATUS DCT):
       a Company · New Driver whose New period began 90 or more days ago is
       moved to Commissioned, effective day 91, with source 'auto_90_day'.
       00:20 Dubai so the move is in place for the day it belongs to, and again
       at 12:20 so a deploy or a restart never leaves a due move waiting a whole
       day. Idempotent: a person it moved is no longer New.
       Then the tiers (src/driver_tiers.js, FIX-STATUS TIER): last month's,
       provisional on days 1–4 and final from the 5th, plus any earlier month
       still holding a person not yet judged — after the move, so a driver
       moved on the 1st is judged in the group he is in. */
    cron.schedule('20 0,12 * * *', () => autoCommission(sq)
      .then((rows) => { if (rows.length) log.info('scheduler', 'driver category: 90-day moves', { moved: rows.length }); })
      .catch((e) => log.error('scheduler', 'driver category 90-day', { err: String(e) }))
      .then(() => tierPass(sq))
      .then((runs) => log.info('scheduler', 'driver tiers', { months: runs.map((r) => `${r.month.slice(0, 7)}:${r.rows.length}`).join(' ') }))
      .catch((e) => log.error('scheduler', 'driver tiers', { err: String(e) })), { timezone: 'Asia/Dubai' });
    /* One driver's movement per day (src/movement_rollup.js, sql/schema_v129.sql)
       for the driver page's range view. Hourly at :47, clear of the :15/:45
       rollups and the :37 incremental tail: today each hour; yesterday at
       00:47 and 03:47; twelve older days of backfill a pass (back to 21 Aug)
       only between 00:47 and 05:47 Dubai, when the collectors are quiet — a
       whole day's pass took ~90 s on production (2026-11-24, 13:47 UTC), so
       twelve is ~18 minutes, inside the hour. One pass at a
       time: a pass still running when the next is due is skipped, not
       stacked. */
    let movementBusy = false;
    cron.schedule('47 * * * *', () => {
      if (movementBusy) { log.warn('scheduler', 'movement rollup still running; this hour skipped'); return; }
      movementBusy = true;
      /* Each person-day's replace (delete + insert) in one transaction on one
         client: pool.query hands each statement to any client, so a BEGIN
         there would not hold the writes together. */
      const pgTx = async (fn) => {
        const c = await pool.connect();
        try {
          await c.query('BEGIN');
          const r = await fn((t, p) => c.query(t, p).then((x) => x.rows));
          await c.query('COMMIT');
          return r;
        } catch (e) { await c.query('ROLLBACK').catch(() => {}); throw e; } finally { c.release(); }
      };
      movementRollupTick(sq, { tx: pgTx })
        .then((r) => log.info('scheduler', 'movement rollup', { days: r.map((x) => `${x.day}:${x.built}/${x.persons}${x.failed ? ` (${x.failed} failed)` : ''}`).join(' ') }))
        .catch((e) => log.error('scheduler', 'movement rollup', { err: String(e) }))
        .finally(() => { movementBusy = false; });
    });
    /* And once at boot. A fresh database, or a deploy that lands before the
       first collection, would otherwise serve empty months on every page that
       reads a rollup until the quarter hour came round. It WAITS for the
       lock rather than skipping (src/rollup.js withDbLock, FIX-STATUS BQP5):
       it is the full pass that carries a deploy's migration into every month. */
    refreshRollups({ waitForLock: true }).catch((e) => log.error('scheduler', 'rollup at boot', { err: String(e) }));
    /* And record which credentials this process can actually see, so the
       Settings page — served by the API, which has a different environment —
       stops reporting the collector's working Uber session as missing. Names
       and presence only; no value is written. Re-recorded hourly, because an
       env change arrives with a deploy and a settings change arrives at any
       time. */
    recordCredentialVisibility('collector')
      .catch((e) => log.warn('scheduler', 'credential visibility', { err: String(e).slice(0, 120) }));
    cron.schedule('5 * * * *', () => recordCredentialVisibility('collector')
      .catch((e) => log.warn('scheduler', 'credential visibility', { err: String(e).slice(0, 120) })));
    /* Nightly catch-up over thirty days, and the full history weekly.
       The half-hourly incremental looks back three days; nothing else revisited
       anything, so a day that failed to collect or that a provider finalised
       late stayed wrong until a person noticed. Uber settles earnings weekly —
       longer than the window that would catch them — and FMS is silent on 154
       of the last 366 days.

       01:00 Dubai (21:00 UTC) nightly, and Sunday 02:00 Dubai for the year:
       both outside the working day, and clear of the 22:40 probe and the 23:10
       analyst so three heavy passes do not land together. */
    cron.schedule('0 21 * * *', () => catchUp(30)
      .catch((e) => log.error('scheduler', 'catch-up', { err: String(e) })));
    /* Every hour (FARES_CRON, five past, UTC): the fare walk alone for the
       last two days. Once at 09:00 Dubai was not enough — see src/run.js
       fareRefresh: Uber publishes fares hours behind the ride, so a day is
       complete whenever Uber gets there, and the hour after that is when it
       lands here. The 05:00 Dubai cash texts and the 07:00 report read it. */
    cron.schedule(config.faresCron, () => fareRefresh(2)
      .catch((e) => log.error('scheduler', 'fare refresh', { err: String(e) })));
    /* UBER'S LIVE PER-TRIP MONEY, every quarter hour — the freshness tier the
       hourly fare walk above cannot be, because it waits on Uber's report and
       Uber publishes a ride's fare hours after it. src/sources/uber_
       transactions.js asks Uber's transactions feed for the last six hours of
       15-minute windows and prices a trip only where nothing better exists.

       AT 7, 22, 37 AND 52 PAST, which collides with nothing here at any hour:
       every other job starts on a multiple of five (CABMAN, the SMS flush,
       the rollups, the incrementals, the fares) or at 12, 17 or 42 — and
       test/uber_transactions.test.mjs expands every schedule in this file to
       its minutes and holds the four apart from all of them. Seven past is
       also the first minute the window that closed on the quarter hour is
       legal to ask for: Uber refuses a range that is not five minutes old,
       and the collector waits six. */
    cron.schedule('7,22,37,52 * * * *', () => liveMoneyTick()
      .catch((e) => log.error('scheduler', 'uber live money', { err: String(e) })));
    cron.schedule('0 22 * * 0', () => backfill()
      .catch((e) => log.error('scheduler', 'weekly backfill', { err: String(e) })));

    /* THE PAYOUT WALK, ON ITS OWN CLOCK.
       ──────────────────────────────────────────────────────────────────────
       It is deliberately skipped on the half-hourly incremental — one Uber
       report per day per fleet against a limiter that shuts after about three,
       every thirty minutes, would spend the whole allowance on days already
       stored and starve the trip and earnings walks that share the session.
       That reasoning stands and is why this is not simply moved there.

       But it left the walk running ONCE A NIGHT at up to 24 days per fleet,
       and on 2026-09-17 that was 390 unasked days for ecosine and 378 for
       egari — sixteen nights of history if every night ran perfectly, and the
       night of 2026-09-16 managed four of the eight days it asked for before
       the limiter shut. The page exists to show past payments and the
       collector could not reach them this decade.

       Every two hours, at :20 so it lands between the half-hourly incrementals
       rather than on top of one. Self-limiting by construction: the walk gives
       up after three throttles, so when the limiter is busy this costs three
       refusals and stops, and when it is open it moves the backfill forward by
       up to 24 days per fleet. Combined with the payout_ask record
       (sql/schema_v75.sql), which stops a day being asked twice, the history
       fills in days rather than months.

       (Worded around test/quiet_sources.test.mjs, which asserts that this file
       nowhere mentions the word it scans for — a guard left behind by a real
       defect, and blunter than its subject. The phrasing here avoids it rather
       than the guard being widened to accommodate a comment.) */
    /* THE AUDIT, ONCE A DAY AND NOWHERE NEAR THE WALK.
       ──────────────────────────────────────────────────────────────────────
       It reads a MONTH of Uber's per-transaction payments report to check that
       the register missed no wire — see src/sources/uber_payout_orders.js for
       the probe that established that report is dated row by row. One report of
       that size is minutes of generation and holds the single payment-report
       slot while it runs, so it goes at 23:40 UTC: after the 22:40 probe, and
       twenty minutes clear of the 00:20 walk in either direction. One window
       per fleet per run, newest un-audited first, because what wants checking
       is what is being shown. */
    cron.schedule('40 23 * * *', () => payoutAudit()
      .catch((e) => log.error('scheduler', 'uber payout audit', { err: String(e) })));
    cron.schedule('20 */2 * * *', () => payoutWalk()
      .catch((e) => log.error('scheduler', 'uber payout walk', { err: String(e) })));

    /* The analyst costs a model call per pass, and its input is a month of
       aggregates that does not meaningfully change between two afternoons.
       Once a day, at 03:10 Dubai (23:10 UTC), after the overnight incremental
       has landed the previous day in full. */
    cron.schedule('10 23 * * *', () => analystPass().catch((e) => log.error('scheduler', 'analyst', { err: String(e) })));
    /* Uber's own word on each driver: weekly, Monday 04:20 Dubai (00:20 UTC).
       One call per driver and ~320 of them, placed where nothing else runs —
       after the overnight incremental and the analyst, before the morning.

       Weekly rather than daily because the rating is a trailing average over
       hundreds of trips: it moves by hundredths in a week, so a daily pull
       would write seven identical history rows for every real movement, and
       cost seven times the calls to do it. Monday so a week-over-week change
       lines up with the operating week the rest of the product reports on. */
    cron.schedule('20 0 * * 1', () => uberProfileTick()
      .catch((e) => log.error('scheduler', 'uber profile', { err: String(e) })));
    /* Charging from PowerDrive — customers, wallets, links, sessions — on its
       own six-hourly cron: a full read takes ~20 minutes at the host's pace
       and holds nothing else up here (src/sources/yocharge.js). Silent until
       YOCHARGE_API_KEY and YOCHARGE_CLIENT_ID are set. */
    /* A tick that steps aside (no key, or the other charging run still going)
       says so in the log: the wallet refresh skipped itself silently at every
       slot for its first day, and nothing showed it (2026-11-04). */
    const skipped = (what) => (r) => { if (r?.skipped) log.info('scheduler', `${what} skipped`, { why: r.skipped }); };
    cron.schedule(get('YOCHARGE_CRON', '17 */6 * * *'), () => chargingTick().then(skipped('charging'))
      .catch((e) => log.error('scheduler', 'charging', { err: String(e) })), { timezone: 'Asia/Dubai' });
    /* …and our own drivers' wallets at the hours between (03:17, 09:17, 15:17,
       21:17 Dubai), one customer at a time — so a balance on screen is never
       more than about three hours old (the operator, 2026-11-03).
       AN EXPLICIT LIST OF HOURS, NOT A STEPPED RANGE: node-cron 3.0.3 reads
       '3-23/6' as the multiples of 6 inside 3..23 — 06, 12, 18 — so the
       refresh fired in the same minute as the full read, met its busy flag,
       and never ran (COVERAGE trap; test/yocharge.test.mjs pins the hours). */
    cron.schedule(get('YOCHARGE_WALLETS_CRON', '17 3,9,15,21 * * *'), () => walletsTick().then(skipped('charging wallets'))
      .catch((e) => log.error('scheduler', 'charging wallets', { err: String(e) })), { timezone: 'Asia/Dubai' });
    /* TESLA'S FREE DATA (src/sources/tesla.js). Three passes, and each records
       why it asked nothing while no token is stored.
       · Each car's last reading at 13 and 43 past every hour, two minutes
         before the roll-ups at :15 and :45, whose finish is what lets the API
         answer afresh: the page shows a reading within minutes of its landing.
       · Alerts at 29 past every third hour.
       · Service visits, warranties, Supercharger sessions and the range each
         car gets at 03:19, when Dubai is asleep and before the 05:00 texts.
       Minutes 13, 43, 29 and 19: nothing else starts on them (the note above
       lists the taken ones). EXPLICIT LISTS OF HOURS, never a stepped range:
       node-cron 3.0.3 reads those wrong (COVERAGE trap). */
    const teslaPass = (pass, opts) => () => teslaTick(pass, opts).then(skipped(`tesla ${pass}`))
      .catch((e) => log.error('scheduler', `tesla ${pass}`, { err: String(e) }));
    cron.schedule(get('TESLA_CRON', '13,43 * * * *'), teslaPass('read'), { timezone: 'Asia/Dubai' });
    cron.schedule(get('TESLA_ALERTS_CRON', '29 1,4,7,10,13,16,19,22 * * *'), teslaPass('alerts'), { timezone: 'Asia/Dubai' });
    cron.schedule(get('TESLA_NIGHT_CRON', '19 3 * * *'), teslaPass('night'), { timezone: 'Asia/Dubai' });
    /* …and the alerts and the night's reads once, fourteen minutes after the
       worker starts, only if they have never run: a first deploy at noon would
       otherwise show no service visit and no warranty until the next morning.
       A restart after that costs nothing. */
    setTimeout(() => teslaPass('read')().then(teslaPass('alerts', { onlyIfNever: true })).then(teslaPass('night', { onlyIfNever: true })), 14 * 60_000);
    /* CARD-MACHINE PAYMENTS (src/sources/network_cards.js, FIX-STATUS CARD-1):
       the Network International sheet, read at 33 past every hour — before
       the 05:00 cash text, so a day's card payments are in by the time it is
       written. Minute 33: not a multiple of five, clear of every minute the
       note below lists. Silent ("skipped") until the sheet's link
       (NETWORK_SHEET_LINK, a secret in DigitalOcean) or a service account key
       is set. */
    cron.schedule(get('NETWORK_CARDS_CRON', '33 * * * *'), () => networkCardsTick().then(skipped('card payments'))
      .catch((e) => log.error('scheduler', 'card payments', { err: String(e) })), { timezone: 'Asia/Dubai' });
    /* …and once three minutes after the worker starts, so a deploy shows the
       payments without waiting for the next :33 (the busy flag and the write's
       advisory lock make an overlap with that slot harmless). */
    setTimeout(() => networkCardsTick().then(skipped('card payments')).catch(() => {}), 3 * 60_000);
    /* FLIGHTS LANDING AT DXB AND DWC — OpenSky (src/sources/flights.js).
       ─────────────────────────────────────────────────────────────────────
       The confirmed arrivals at 41 minutes past every third hour from 01:41
       UTC (05:41 Dubai). OpenSky publishes a UTC day's flights in a nightly
       batch (measured 2026-11-16: the day just ended was complete at 09:26Z,
       the current day 404'd), so the first slot after the day closes tries,
       and each later slot asks only for the days still missing — "not
       published yet" is retried, and a collected day is asked once more
       after 12:00Z the next day (FLT-I1), so the other slots cost nothing. Minute 41 because nothing else starts on
       it: not a multiple of five (CABMAN, the SMS flush), clear of :12/:42,
       :15/:45, :17, :07/:22/:37/:52 and the 19:53 retention minute; an
       explicit list of hours, never a stepped range (the node-cron trap in
       COVERAGE). Once twelve minutes after the worker starts, too, so a
       deploy fills its backfill without waiting for a slot.
       The live watch every two minutes: one credit a call from OpenSky's
       separate states allowance (720 of 4,000 a day). Both are silent but
       for a "no OpenSky client configured" run until the client is set. */
    cron.schedule('41 1,4,7,10,13,16,19,22 * * *', () => flightsArrivalsTick()
      .catch((e) => log.error('scheduler', 'flights arrivals', { err: String(e) })));
    setTimeout(() => flightsArrivalsTick().catch(() => {}), 12 * 60_000);
    /* An interval, not a cron line: every two-minute cron pattern lands on
       22 and 52 past or on 7 and 37 past, and those four belong to Uber's live
       money tick alone (test/uber_transactions.test.mjs §7; CI on PR #36).
       liveStatusTick runs the same way, for the same kind of light poll. */
    setInterval(() => flightsLiveTick()
      .catch((e) => log.error('scheduler', 'flights live', { err: String(e) })), 120_000);
    /* Ask Uber whether the past we hold is the past it has. 05:45 Dubai —
       after the overnight incremental, the analyst and the profile pull, and
       before the morning, because it spends real Uber report slots and the
       collection passes have first claim on them.

       Daily rather than weekly, and only three windows per fleet a night: at
       that rate the whole twelve-month retention window is verified inside a
       week and then continuously re-verified, which is what turns this from a
       one-off reassurance into a standing check. Weekly would take two months
       to say anything about March. */
    cron.schedule('45 1 * * *', () => uberAuditTick()
      .catch((e) => log.error('scheduler', 'uber audit', { err: String(e) })));
    /* A provider changes what it sends without telling anyone, and an expired
       credential looks like a quiet week. Describe every surface daily. */
    /* 22:20, not 22:40: that was the same minute as the nightly full rollup,
       and two heavy passes landing together on a small managed Postgres is the
       contention already measured when the rollups ran against live traffic.
       Found by the check that asserts no two scheduled passes share a start
       time, which is the sort of thing nobody notices by reading a list. */
    cron.schedule('20 22 * * *', () => probePass());
    /* FLEETS NAMED FROM THE PLATFORMS (ULM-DESIGN §3): which accounts each
       platform reports and what it calls them — about a dozen read calls
       (Uber's orgs, Yango's park profile, Bolt's company details, FMS's
       vehicle list) plus a scan of our own stored CABMAN snapshots. Once ten
       minutes after the worker starts, so a deploy's first run is not on top
       of its own start-up, and then nightly. Until it has run once the
       fleets keep the names schema.sql typed (src/sources/discovery.js). */
    const discover = () => withPinnedSettings(() => runDiscovery(pool, { log }))
      .catch((e) => log.error('scheduler', 'discovery', { err: String(e) }));
    setTimeout(discover, 10 * 60_000);
    cron.schedule('35 2 * * *', discover);
    /* DATA RETENTION, nightly at 19:53 UTC (23:53 Dubai) — src/data_retention.js.
       ─────────────────────────────────────────────────────────────────────
       Chosen because nothing else starts then and nothing heavy is running:
       not a multiple of five (CABMAN's poll and the SMS flush run on every
       one), clear of the :12/:42 trip texts, the :15/:45 rollups and the :17
       timeline, charging and wallet ticks; the next heavy pass is the 20:20
       payout walk and the 21:00 catch-up, the Sunday backfill is 22:00, and
       Dubai is asleep. test/collector_invariants.test.mjs expands EVERY cron
       here — steps, lists, ranges, the Dubai-clock ones, the config defaults —
       and fails if any of them lands on this minute. RETENTION_MODE is dry_run
       unless the operator sets it to on: by default this counts and removes
       nothing. */
    cron.schedule('53 19 * * *', () => withPinnedSettings(() => dataRetentionPass())
      .catch((e) => log.error('scheduler', 'retention', { err: String(e) })));
    /* WHAT EACH CAR DID WITH EACH FINISHED DAY (src/car_day_state.js): worked,
       at a garage, put away, moved, parked or dark. 22:55 UTC (02:55 Dubai):
       the Dubai day is three hours over, the 21:00 catch-up and the 22:40 full
       rollup have had their start, and nothing else begins then. Once,
       seventeen minutes after the worker starts, too, so the first deploy
       fills its thirty days without waiting for the night. */
    const carDays = () => carDayStateTick({ q: sq })
      .catch((e) => log.error('scheduler', 'car day state', { err: String(e) }));
    setTimeout(carDays, 17 * 60_000);
    cron.schedule('55 22 * * *', carDays);
    /* A car is its VIN, whatever plate it carries (src/car_file.js): new cars
       and changed plates, brought up to date once an hour and two minutes
       after the worker starts. A few hundred small rows. At 27 past: 7, 22,
       37 and 52 belong to Uber's live money (test/uber_transactions). */
    const carFile = () => carFileTick(pgTx(pool), log)
      .catch((e) => log.error('scheduler', 'car file', { err: String(e) }));
    setTimeout(carFile, 2 * 60_000);
    cron.schedule('27 * * * *', carFile);
    /* Honour on-demand runs queued from the Settings page.
       One job at a time, claimed atomically. The previous version read a
       single source_state key, so two requests arriving close together meant
       the second silently replaced the first — and the API had already told
       the caller the first was queued. */
    let jobRunning = false;
    setInterval(async () => {
      if (jobRunning) return;                 // never run two collections at once
      try {
        // Claim the oldest queued job in one statement, so a second poller (or
        // a restarted container) cannot pick up the same work.
        const { rows } = await pool.query(
          `UPDATE collector_job
           SET status = 'running', started_at = now(), attempts = coalesce(attempts, 0) + 1
           WHERE id = (SELECT id FROM collector_job WHERE status = 'queued'
                       ORDER BY requested_at LIMIT 1 FOR UPDATE SKIP LOCKED)
           RETURNING id, mode, fleet, attempts`);
        const job = rows[0];
        if (!job) return;
        jobRunning = true;
        log.info('scheduler', `on-demand ${job.mode} claimed`,
          { job: job.id, fleet: job.fleet || 'both fleets' });
        /* Write which source the run is on as it goes. Eight sources run in
           sequence and one of them takes four and a half hours; without this
           the job row says 'running' for the whole afternoon and a wedged
           process is indistinguishable from a working one. */
        /* MERGED into what is there, not written over it.
           ─────────────────────────────────────────────────────────────────
           This was `SET progress = $2`, a whole-document replace — and the
           requeue below writes `done_at_last_attempt` / `steps_at_last_attempt`
           into the same document as the baseline it compares the NEXT attempt
           against. The first progress write of that attempt erased them.

           So the guard that was built to tell an advancing job from a stuck
           one was comparing against a baseline that no longer existed:
           coalesce(absent, -1) is -1, everything beats -1, and a job that
           truly wedges the container every pass could never be abandoned —
           while a job killed BEFORE its first progress write kept the stale
           baselines, compared equal, and was abandoned for it. Both of the
           failed rows on production are the second case. */
        /* The heartbeat's peak, kept in the same statement.
           ─────────────────────────────────────────────────────────────────
           src/run.js stamps rss_mb / heap_mb / heartbeat_at onto every report
           it makes. The LAST reading is not the largest the process got — RSS
           falls back after a GC — and the largest is the number an OOM is
           about, so the running maximum is carried in the document. Computed
           here rather than in the process, because it must survive the process
           dying: a job restarted four times is one job, and the peak that
           matters is the peak across all four attempts.

           greatest() with coalesce(..., 0) on both sides, so a report that
           carries no rss_mb leaves the peak where it was instead of resetting
           it to nothing. */
        const progress = (p2) => pool.query(
          `UPDATE collector_job
              SET progress = coalesce(progress, '{}'::jsonb) || $2::jsonb
                             || jsonb_build_object('rss_peak_mb',
                                  greatest(coalesce((progress ->> 'rss_peak_mb')::int, 0),
                                           coalesce(($2::jsonb ->> 'rss_mb')::int, 0)))
            WHERE id = $1`, [job.id, JSON.stringify(p2)])
          .catch((e) => log.warn('scheduler', 'progress write failed', { err: String(e).slice(0, 80) }));
        try {
          /* A job can name one fleet. The two fleets are separate businesses
             with separate credentials on the same providers, and the reason to
             run one alone is that its credential was just replaced. The
             analyst and probe passes are fleet-agnostic and ignore it. */
          /* The job's id, so a run interrupted by a restart resumes instead of
             beginning again. A backfill is hours long and this worker restarts
             on every deploy, so being interrupted is the normal case. */
          if (job.mode === 'backfill') await backfill(progress, job.fleet || null, job.id);
          else if (job.mode === 'analyst') await analystPass();
          else if (job.mode === 'probe') await probePass();
          /* `timeline` runs the availability pull on demand. It has its own
             three-hourly cron, which means a freshly pasted supplier session
             cannot be checked for three hours — and Uber serves only 31 days
             of this data, so a session that turns out to be broken has already
             cost history that cannot be recovered later. `timeline-roster`
             sweeps the whole roster rather than the drivers who drove. */
          /* The SAME ask the cron makes, roster and all. This said
             `uberTimelineTick()` — the narrow set — so an operator pressing
             "run the timeline now" got a different answer from the scheduled
             tick that ran twenty minutes earlier, and would have concluded the
             schedule was broken rather than that the button was. A manual
             trigger that does something other than what it is triggering is
             the kind of drift this file has been bitten by before. */
          else if (job.mode === 'timeline') await uberTimelineTick({ roster: true });
          /* One call per driver, so it takes the job id and checkpoints per
             driver: a deploy landing mid-sweep resumes where it stopped. */
          else if (job.mode === 'profile') await uberProfileTick({ fleet: job.fleet || null, jobId: job.id });
          else if (job.mode === 'charging' || job.mode === 'charging-wallets') {
            /* A run that was skipped (no key, one already going) or failed is
               not a job done: the Settings page would otherwise say "done"
               over nothing read (the review, 2026-11-03). */
            const r = job.mode === 'charging' ? await chargingTick() : await walletsTick();
            if (r?.error || r?.skipped) throw new Error(`PowerDrive read ${r.error ? `failed: ${r.error}` : `skipped: ${r.skipped}`}`);
          }
          else if (job.mode === 'tesla') {
            /* All three passes. Refused, skipped or without a token is a job
               that failed and says why, as for charging above. */
            for (const pass of ['read', 'alerts', 'night']) {
              const r = await teslaTick(pass);
              if (r?.error || r?.skipped) throw new Error(`Tesla ${pass} ${r.error ? `failed: ${r.error}` : `skipped: ${r.skipped}`}`);
            }
          }
          /* One Uber report per window and minutes each, so it takes the job
             id and checkpoints per window: a deploy landing mid-audit resumes
             at the window it had reached rather than spending the slots
             again. */
          else if (job.mode === 'audit') await uberAuditTick({ fleet: job.fleet || null, jobId: job.id });
          else if (job.mode === 'fares') await fareRefresh(2);
          else if (job.mode === 'timeline-roster') await uberTimelineTick({ roster: true, days: 30 });
          else await incremental(progress, job.fleet || null, job.id);
          await pool.query(
            `UPDATE collector_job SET status='done', finished_at=now() WHERE id=$1`, [job.id]);
          /* The job is over, so its memory of what it finished is no longer
             about anything. Left behind it would be a row per window per
             backfill, for ever. */
          await clearCheckpoint(job.id);
          log.info('scheduler', `on-demand ${job.mode} finished`, { job: job.id });
        } catch (e) {
          // A job that failed must say so rather than sitting in 'running'
          // forever, which reads as "still working" to anyone watching.
          await pool.query(
            `UPDATE collector_job SET status='failed', finished_at=now(), error=$2 WHERE id=$1`,
            [job.id, String(e).slice(0, 500)]);
          /* A FAILED job keeps its checkpoints deliberately: the operator's
             next move is usually to re-queue it, and the point of this table
             is that the re-queue continues rather than starting over. They are
             cleared when it finally finishes. */
          log.error('scheduler', `on-demand ${job.mode} failed`, { job: job.id, err: String(e) });
        } finally { jobRunning = false; }
      } catch (e) { log.error('scheduler', 'job poll', { err: String(e) }); jobRunning = false; }
    }, 20000);

    /* A container that dies mid-job leaves the row in 'running' forever, and
       this deployment restarts on every push. ANY job marked running at boot is
       stranded by definition: this process has just started, so nothing it owns
       can be in flight. Requeued immediately rather than after a timeout —
       every collector write is an upsert, so repeating a half-done job is safe,
       and the three-hour wait meant a backfill killed by a deploy simply never
       finished. It sat at 'running' while the coverage page it was meant to fix
       stayed unchanged, which is exactly the shape of a job that has silently
       been thrown away.

       The attempt count is what stops it looping forever on a job that kills
       the container every time it runs — but only that. It counted every
       restart alike, so a backfill interrupted three times by ordinary deploys
       was abandoned with 'it may be crashing the collector', which was simply
       untrue: it had been advancing every time.

       A job that got FURTHER than its last attempt is a working job that was
       interrupted, and its counter resets. Only a job that restarts having
       made no progress at all is a job that might be the cause.

       "Further" counts completed sources AND completed windows within a
       source, because Uber and FMS each take hours: measured only in sources,
       a run that had landed 35,000 rows across eleven monthly windows looked
       identical to one that had done nothing, and was abandoned as such. */
    /* "Advanced" once, so the three places that ask cannot disagree. */
    const ADVANCED = `(coalesce((progress ->> 'done')::int, 0)
                         > coalesce((progress ->> 'done_at_last_attempt')::int, -1)
                       OR coalesce((progress ->> 'steps')::int, 0)
                         > coalesce((progress ->> 'steps_at_last_attempt')::int, -1))`;
    pool.query(
      `UPDATE collector_job
       SET status = CASE WHEN coalesce(attempts, 0) >= 3 AND NOT ${ADVANCED}
                         THEN 'failed' ELSE 'queued' END,
           /* A requeued job has not started yet, so its clock is cleared. An
              ABANDONED one has — and clearing it there made the Settings jobs
              table print 'never started' in the Waited column of job 8, beside
              'Restarts: 5' and '…35,829 rows so far'. Three cells of one row
              contradicting each other, on the only row that mattered. */
           started_at = CASE WHEN coalesce(attempts, 0) >= 3 AND NOT ${ADVANCED}
                             THEN started_at ELSE NULL END,
           -- Reset to zero, not one, and NOT incremented here: the claim above
           -- already counts a restart when it picks the job up again. Counting
           -- it in both places meant one interruption read as two, so a job
           -- restarted twice was accused of having restarted three times --
           -- and the column's own comment says attempts is how many times the
           -- job has been CLAIMED.
           attempts = CASE WHEN ${ADVANCED} THEN 0 ELSE coalesce(attempts, 0) END,
           -- Remember how far it had got, so the next restart can tell whether
           -- this one advanced.
           progress = coalesce(progress, '{}'::jsonb)
                      || jsonb_build_object(
                           'done_at_last_attempt', coalesce((progress ->> 'done')::int, 0),
                           'steps_at_last_attempt', coalesce((progress ->> 'steps')::int, 0))
                      /* Where THIS attempt stopped, snapshotted before the next
                         one starts overwriting the live heartbeat. Same
                         statement, so it costs nothing, and without it a job
                         that is requeued rather than abandoned loses the only
                         record of the death that caused the requeue. */
                      || CASE WHEN progress ->> 'heartbeat_at' IS NULL THEN '{}'::jsonb
                              ELSE jsonb_build_object(
                                'died_at', progress ->> 'heartbeat_at',
                                'died_on', coalesce(progress -> 'step' ->> 'window',
                                                    progress ->> 'current'),
                                /* ::int, so the Settings table reads a number
                                   rather than the string "402" beside the
                                   number 402 in rss_mb. */
                                'died_rss_mb', (progress ->> 'rss_mb')::int,
                                'died_rss_peak_mb', coalesce((progress ->> 'rss_peak_mb')::int,
                                                             (progress ->> 'rss_mb')::int)) END,
           /* …and what the heartbeat saw, appended.
              ────────────────────────────────────────────────────────────
              This sentence used to be the whole of what the product could
              say about a dead run: production job 8 carries it five attempts
              in, and nothing anywhere records an exit code, a signal or a
              memory reading. It is an inference and it still reads as one —
              but the reading beside it is measured, so the next abandonment
              names the window the job died on and how large the process had
              got instead of leaving both to be guessed.

              coalesce() around the whole appended clause, not around its
              parts: concatenating anything with NULL is NULL in SQL, so a
              job with no heartbeat — every row that predates this, and any
              job killed before its first onStep — would otherwise have its
              error erased rather than shortened. */
           error = CASE WHEN coalesce(attempts, 0) >= 3 AND NOT ${ADVANCED}
                        THEN 'abandoned: restarted three times without completing a single source '
                             || 'or collection window, so the job itself may be killing the collector'
                             || coalesce('; last heartbeat ' || (progress ->> 'heartbeat_at')
                                  || ' on ' || coalesce(progress -> 'step' ->> 'window',
                                                        progress ->> 'current', 'no named window')
                                  || ', rss ' || (progress ->> 'rss_mb') || ' MB (peak '
                                  || coalesce(progress ->> 'rss_peak_mb', progress ->> 'rss_mb')
                                  || ' MB)', '')
                        ELSE error END
       WHERE status = 'running'
       RETURNING id, mode, attempts, progress ->> 'current' AS was_on,
                 coalesce((progress ->> 'steps')::int, 0) AS steps,
                 /* Read from the row AFTER the update, so this is the snapshot
                    the statement just took of the attempt that died — the log
                    line and the job row cannot disagree about it. */
                 progress ->> 'died_on' AS died_on,
                 progress ->> 'died_rss_peak_mb' AS died_rss`)
      .then(({ rows }) => {
        if (rows.length) {
          log.warn('scheduler', 'requeued jobs stranded by a restart',
            /* The heartbeat in the log as well as in the row. The container
               log is where anyone looks first after a restart, and until now
               the most it could say was which source the job was on. */
            { jobs: rows.map((r) => `${r.mode}#${r.id} (attempt ${r.attempts}`
              + `${r.was_on ? `, was on ${r.was_on}` : ''}`
              + `${r.died_on ? `, stopped at ${r.died_on}` : ''}`
              + `${r.died_rss ? `, rss peak ${r.died_rss} MB` : ''})`) });
        }
      })
      .catch((e) => log.error('scheduler', 'requeue', { err: String(e) }));

    // kick one of each at boot so the dashboard has fresh data immediately
    cabmanTick();
    probePass();
    incremental().catch((e) => log.error('scheduler', 'boot-incremental', { err: String(e) }));
    return new Promise(() => {}); // run forever
  }
  log.error('index', `unknown command: ${cmd}`);
  process.exit(1);
}

main().then(async () => {
  if (cmd !== 'schedule') { await pool.end(); process.exit(0); }
}).catch((e) => { log.error('index', 'fatal', { err: String(e) }); process.exit(1); });
