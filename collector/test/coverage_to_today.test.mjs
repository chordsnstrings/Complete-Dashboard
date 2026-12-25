/* DAYS WITH NOTHING ON THEM, COUNTED TO YESTERDAY — AND WHY EACH IS EMPTY.
   ══════════════════════════════════════════════════════════════════════════
   Measured on production, 2026-12-25:

     · CABMAN's last position arrived on 11 December and Missing days read
       "113 of 113 days, missing none" a fortnight later: a gap was counted only
       between two rows, so a feed that STOPS never missed a day;
     · the page said a request had failed for 22 of 25 missing trip days and
       three were never asked for. None of it was true (dayAnswer's comment in
       api/coverage_gaps.js has each case);
     · Yango's earnings read "latest 11 Oct" and "last 20 Dec" on one row: the
       second counted weekly rows that carry no amount;
     · /api/status gave the age of the last RUN, which is 0 hours for a source
       refused every hour.

   REVERSIONS, each run 2026-12-25 by taking the change out:
     spanGaps() without `through`                    -> the tail checks fail;
     dayAnswer() letting any failure win             -> "a later clean answer"
       fails;
     dayAnswer() without the per-fleet reading       -> "one fleet's answer"
       fails;
     `AND earnings IS NOT NULL` out of /api/coverage -> the earnings check
       fails;
     last_wrote_at read from the last run            -> the status check
       fails. */
import { PGlite } from '@electric-sql/pglite';
import { applySchema } from './schema.mjs';
import { mountAll } from './mount.mjs';
import { spanGaps, lastWholeDay, dayAnswer } from '../api/coverage_gaps.js';

let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? (pass++, console.log(`  ✓ ${n}`)) : (fail++, console.log(`  ✗ ${n} ${x}`)); };
const J = JSON.stringify;

console.log('the tail of a feed that stopped');
{
  const days = ['2026-12-08', '2026-12-09', '2026-12-11'].map((day) => ({ day, rows: 5 }));
  const g = spanGaps(days, '2026-12-24');
  check('a hole inside stays the hole inside', g.missing_days === 1 && g.gaps.length === 1 && g.gaps[0].from === '2026-12-10', J(g));
  check('CORRECTNESS: the days since the last row are missing too', g.days_since_last === 13 && g.missing_to_date === 14, J(g));
  check('…with their dates', J(g.open_gap) === J({ from: '2026-12-12', to: '2026-12-24', days: 13 }), J(g.open_gap));
  const now = spanGaps(days, '2026-12-11');
  check('a feed with yesterday’s row on it has no tail', now.days_since_last === 0 && now.open_gap === null && now.missing_to_date === 1, J(now));
  check('a feed that never wrote is not said to have stopped', spanGaps([], '2026-12-24').missing_to_date === 0);
  check('not asked about a day: the answer is the inside one, as it was', !('missing_to_date' in spanGaps(days)));
  check('a feed is held to yesterday, or to the end of the window if that is earlier',
    lastWholeDay('2026-12-25') === '2026-12-24' && lastWholeDay('2026-12-25', '2026-12-10') === '2026-12-10' && lastWholeDay('2026-12-25', '2026-12-31') === '2026-12-24');
}

console.log('\nwhy a day is empty');
{
  const at = (fleet, from, to, failed, when) => ({ fleet, from, to, failed, at: when });
  const D = '2026-10-10';
  check('no run on record covers it → never requested', dayAnswer(D, []) === 'unrequested' && dayAnswer(D, [at(null, '2026-11-01', '2026-11-30', false, '2026-12-01')]) === 'unrequested');
  check('asked and nothing came → answered', dayAnswer(D, [at(null, '2026-10-01', '2026-10-31', false, '2026-11-01')]) === 'answered');
  check('a later clean answer outranks an old failure', dayAnswer(D, [at(null, '2026-10-01', '2026-10-31', true, '2026-11-01'), at(null, '2024-01-01', '2026-12-20', false, '2026-12-21')]) === 'answered');
  check('…and a later failure outranks an old answer', dayAnswer(D, [at(null, '2026-10-01', '2026-10-31', false, '2026-11-01'), at(null, '2026-10-01', '2026-10-31', true, '2026-12-21')]) === 'failed');
  check('one fleet’s answer says nothing about the other’s', dayAnswer(D, [at('ecosine', '2026-10-01', '2026-10-31', false, '2026-11-01'), at('egari', '2026-10-01', '2026-10-31', true, '2026-11-01')]) === 'failed'
    && dayAnswer(D, [at('ecosine', '2026-10-01', '2026-10-31', false, '2026-11-01'), at('egari', '2026-11-01', '2026-11-30', false, '2026-12-01')]) === 'unrequested');
  check('a clean answer given before the day was over is no answer', dayAnswer(D, [at(null, '2026-10-01', '2026-10-10', false, '2026-10-10T09:00:00Z')]) === 'unrequested');
}

console.log('\nwhat the routes send');
{
  const db = new PGlite();
  await applySchema(db);
  const q = (t, p = []) => db.query(t, p).then((r) => r.rows);
  const { port, server } = await mountAll(db);
  const get = async (p) => (await fetch(`http://127.0.0.1:${port}${p}`)).json();
  const dubai = (back) => new Date(Date.now() + 4 * 36e5 - back * 864e5).toISOString().slice(0, 10);

  /* A made-up feed whose last position came six days ago, and Yango statements
     of which the newest carries no amount. */
  for (const b of [8, 7, 6]) {
    await q(`INSERT INTO telemetry_snapshot (source, plate, fleet_id, captured_at, polled_at) VALUES ('cabman', 'T00001', 'ecosine', $1, $1)`, [`${dubai(b)}T08:00:00Z`]);
  }
  for (const [b, amount] of [[20, 100], [19, 90], [5, null]]) {
    await q(`INSERT INTO driver_payout_day (platform, fleet_id, driver_ext_id, day, period_start, period_end, earnings) VALUES ('yango', 'ecosine', 'made-up-1', $1::date, $1::date, $1::date, $2)`, [dubai(b), amount]);
  }
  const runs = [['2026-12-20T00:00:00Z', 40, 'ok'], ['2026-12-25T00:00:00Z', 0, 'error']];
  for (const [when, rows, status] of runs) {
    await q(`INSERT INTO collection_run (source, fleet_id, mode, started_at, finished_at, status, rows_written) VALUES ('cabman', 'ecosine', 'realtime', $1, $1, $2, $3)`, [when, status, rows]);
  }
  /* A card payment three days ago, in a sheet read again this minute. */
  await q(`INSERT INTO card_import (id, rows_read, rows_kept, status) VALUES (1, 2, 2, 'ok')`);
  for (const [n, b, fleet] of [[1, 9, 'egari'], [2, 3, 'ecosine']]) {
    await q(`INSERT INTO card_payment (import_id, row_no, txn_day, fleet_id, terminal_id, amount) VALUES (1, $1, $2::date, $3, 'T-1', 10)`, [n, dubai(b), fleet]);
  }
  const cov = await get('/api/coverage');
  /* REVERSION (run 2026-12-25): the card query dropped from the route -> the
     next check fails. */
  check('/api/coverage: the day of the newest card payment, by fleet, and none for a channel', cov.cards?.to_day === dubai(3)
    && (await get('/api/coverage?fleet=egari')).cards?.to_day === dubai(9) && (await get('/api/coverage?platform=uber')).cards?.to_day == null, J(cov.cards));
  const dc = cov.dataset_calendar || {};
  check('/api/coverage: a feed that stopped is missing every whole day since', dc['telemetry:cabman']?.missing_to_date === 5 && dc['telemetry:cabman']?.open_gap?.to === dubai(1), J(dc['telemetry:cabman']));
  check('/api/coverage: a statement with no amount on it is not a day of earnings', dc['earnings:yango']?.last_day === dubai(19) && dc['earnings:yango']?.days_with_data === 2, J(dc['earnings:yango']));
  const st = await get('/api/status');
  const row = (Array.isArray(st) ? st : st.rows || []).find((r) => r.source === 'cabman');
  check('/api/status: when a source last STORED something, beside when it last ran', row && new Date(row.finished_at).toISOString() === '2026-12-25T00:00:00.000Z'
    && row.last_wrote_at && new Date(row.last_wrote_at).toISOString() === '2026-12-20T00:00:00.000Z', J(row && [row.finished_at, row.last_wrote_at]));
  server?.close?.();
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
