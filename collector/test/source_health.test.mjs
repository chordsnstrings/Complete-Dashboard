/* WHAT STATE A SOURCE IS IN, READ FROM ITS RUNS AND FROM ITS DATA.
   ══════════════════════════════════════════════════════════════════════════
   Collection health judged a source by its last run (the UI audit of
   2026-12-24): "CABMAN 0 h" for a feed whose newest position was a fortnight
   old, "the stalest feed is Bolt, 2,606 h" about three runs of a kind nobody
   makes any more, "Authentication failed" sending somebody to change an FMS
   password that works. api/public/source_health.js is the one reading of the
   runs now, for the page, for Settings and for the answer lines.

   Pure functions, made-up runs, in the shape /api/status sends.

   REVERSIONS, each run 2026-12-25 by taking the rule out:
     sourceStates() without `quiet`            -> "runs finish, nothing new
       arrives" fails: the CABMAN case;
     refusedAsTooOld() always false            -> the FMS checks fail;
     retiredRuns() returning nothing           -> the retired checks fail;
     missingDays() reading `missing_days`      -> the last section fails. */
import { sourceStates, retiredRuns, runState, refusedAsTooOld, plainError, whyLost, runName, collectionDebt,
  isTripsOrMoney, oldestData, missingDays, missingTrips, heldRows, biggestGap, newestData } from '../api/public/source_health.js';

let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? (pass++, console.log(`  ✓ ${n}`)) : (fail++, console.log(`  ✗ ${n} ${x}`)); };
const J = JSON.stringify;
const NOW = Date.parse('2026-12-25T10:00:00Z');
const run = (source, mode, more = {}) => ({ source, mode, fleet_id: 'ecosine', status: 'ok', rows_written: 10, chunks_total: 1, chunks_failed: 0,
  finished_at: '2026-12-25T09:00:00Z', last_wrote_at: '2026-12-25T09:00:00Z', failed_windows: [], windows: [], error: null, ...more });
const one = (rows, cov = null) => sourceStates(rows, cov, NOW)[0];

console.log('the state of a source');
{
  check('clean runs are OK', one([run('uber', 'incremental')]).state === 'ok');
  const cab = one([run('cabman', 'realtime', { rows_written: 0 })], { telemetry: [{ source: 'cabman', last_poll: '2026-12-11T05:55:00Z' }] });
  check('CORRECTNESS: runs finish, nothing new arrives → down, with the age of the DATA', cab.state === 'down'
    && Math.round(cab.ageH) === 340 && cab.issues[0].text === 'Its runs finish, but no new positions arrive', J([cab.state, cab.ageH, cab.issues]));
  check('…and the same runs with a position an hour ago are OK', one([run('cabman', 'realtime')], { telemetry: [{ source: 'cabman', last_poll: '2026-12-25T09:00:00Z' }] }).state === 'ok');
  check('a source with no dated data set of its own is not called quiet', one([run('flights', 'arrivals', { last_wrote_at: '2026-12-01T00:00:00Z' })]).state === 'ok');
  check('Uber’s driver states are not its trips: the newest trip decides', newestData({ trips: [{ platform: 'uber', to_ts: '2026-12-20T00:00:00Z' }],
    telemetry: [{ source: 'uber', last_poll: '2026-12-25T09:00:00Z' }] }).get('uber').at === '2026-12-20T00:00:00Z');
  const mix = one([run('yango', 'incremental'), run('yango', 'backfill', { status: 'error', error: 'timeout' })]);
  check('a full-history run that failed beside a clean hourly one is partly collected, not down', mix.state === 'part' && mix.issues[0].text === 'No connection (timeout)', J([mix.state, mix.issues]));
  check('the regular runs all failed → down', one([run('yango', 'incremental', { status: 'error', error: 'fetch failed' }), run('yango', 'backfill')]).state === 'down');
  check('every request refused and nothing stored is a failure, though filed as "partial"',
    runState(run('uber', 'timeline', { status: 'partial', chunks_total: 44, chunks_failed: 44, rows_written: 0 })) === 'down');
  const hand = one([run('ledger', 'import', { cadence: { scheduled: false }, status: 'error', window_end: '2026-10-11' })]);
  check('a source written by hand is "By hand", whatever its last import said, and says what it covers', hand.state === 'hand' && hand.covers === '2026-10-11', J([hand.state, hand.covers]));
  const two = sourceStates([run('bolt', 'incremental'), run('bolt', 'incremental', { fleet_id: 'egari', error: 'COMPANIES_NOT_ALLOWED', status: 'partial' }), run('cabman', 'realtime', { status: 'error', error: 'timeout' })], null, NOW);
  check('one row per source, the worst first, and the fleet named where only one is affected', two.map((s) => s.source).join() === 'cabman,bolt'
    && two[1].issues[0].fleets.join() === 'egari' && two[1].issues[0].text === 'Our login may not read this company', J(two.map((s) => [s.source, s.issues])));
  check('the oldest data: a source down, never one written by hand or one with nothing to report',
    oldestData(sourceStates([run('ledger', 'import', { cadence: { scheduled: false }, last_wrote_at: '2026-01-01T00:00:00Z' }), run('flights', 'arrivals', { last_wrote_at: '2026-11-01T00:00:00Z' }),
      run('cabman', 'realtime', { status: 'error', error: 'timeout', last_wrote_at: '2026-12-11T00:00:00Z' })], null, NOW))?.source === 'cabman');
}

console.log('\nruns nobody makes any more');
{
  const old = run('bolt', 'incremental', { fleet_id: null, finished_at: '2026-09-08T00:00:00Z', status: 'error', error: 'x' });
  const now = run('bolt', 'incremental');
  check('a run with no fleet, made per fleet since, is retired', retiredRuns([old, now]).length === 1 && one([old, now]).state === 'ok', J(retiredRuns([old, now]).length));
  const tl = run('uber_fleet', 'timeline', { finished_at: '2026-09-11T00:00:00Z', status: 'error' });
  check('a kind of run that stopped for every fleet while the source goes on is retired', retiredRuns([tl, run('uber_fleet', 'roster')]).includes(tl));
  const lone = run('hotel', 'incremental', { fleet_id: 'egari', finished_at: '2026-11-01T00:00:00Z' });
  check('one fleet that stopped alone is NOT: it stays and shows', !retiredRuns([lone, run('hotel', 'incremental')]).length);
  check('nor is a source written by hand', !retiredRuns([run('ledger', 'import', { cadence: { scheduled: false }, finished_at: '2026-01-01T00:00:00Z' }), run('ledger', 'sheet')]).length);
}

console.log('\nrefused because the dates are too old, which is not a bad login');
{
  const w = (from, to, more = {}) => ({ from, to, kind: 'alerts', ...more });
  const r = run('fms', 'backfill', { status: 'partial', chunks_total: 4, chunks_failed: 2,
    failed_windows: [w('2026-09-01', '2026-09-11', { error: 'Authentication failed' }), w('2026-09-11', '2026-09-21', { error: 'Authentication failed' })],
    windows: [w('2026-09-22', '2026-10-01', { ok: true, rows: 40 }), { from: '2024-01-01', to: '2024-01-08', kind: 'trips', ok: true, rows: 900 }] });
  check('a login refusal on every date before the ones that came back is the dates, not the login', r.failed_windows.every((x) => refusedAsTooOld(x, r)) && runState(r) === 'ok', runState(r));
  check('…and is said so', whyLost(r.failed_windows[0], r) === 'older than the provider serves', whyLost(r.failed_windows[0], r));
  check('…another kind of request coming back proves nothing about this one', !refusedAsTooOld(r.failed_windows[0], { ...r, windows: r.windows.slice(1) }));
  const late = { ...r, failed_windows: [...r.failed_windows, w('2026-12-01', '2026-12-10', { error: 'Authentication failed' })] };
  check('a refusal AFTER a range that came back is a login that has died', !refusedAsTooOld(late.failed_windows[0], late) && runState(late) === 'part');
  const d = collectionDebt([r]);
  check('days nobody will serve again are not owed', d.days === 0 && d.unservable === 2 && d.unservableDays === 21, J([d.days, d.unservable, d.unservableDays]));
}

console.log('\nwhat is still owed, trips and money apart from the rest');
{
  const f = (from, to, error, more = {}) => ({ from, to, error, ...more });
  const d = collectionDebt([
    run('uber_fleet', 'backfill', { status: 'partial', failed_windows: [f('2026-10-01', '2026-10-10', 'refused: recommendations 500')] }),
    run('bolt', 'backfill', { status: 'partial', failed_windows: [f('2026-10-01', '2026-10-03', 'timeout'), f('2026-10-02', '2026-10-04', 'timeout')] })]);
  check('days are days: overlapping ranges are not counted twice', d.groups.find((g) => g.source === 'bolt').days === 4, J(d.groups));
  check('Uber’s recommendations are neither trips nor money', d.coreDays === 4 && d.otherDays === 10 && d.days === 14, J([d.coreDays, d.otherDays]));
  check('FMS trips are trips; FMS safety alerts are not', isTripsOrMoney({ source: 'fms', kind: 'trips' }) && !isTripsOrMoney({ source: 'fms', kind: 'alerts' }));
}

console.log('\nin a phrase');
{
  check('an error nobody has classed keeps its own first words', plainError('Something new and strange')?.text === 'Something new and strange');
  check('…and no error is no phrase', plainError('') === null && plainError(null) === null);
  check('the collector’s own line is kept for whoever has to fix it', plainError('HTTP 429 too many')?.raw === 'HTTP 429 too many' && /paused us/.test(plainError('HTTP 429 too many').text));
  check('a kind of run is named by what it does', runName('catchup') === 'Last 30 days' && runName('backfill') === 'Full history' && runName('backfill:payout') === 'Full history: payouts' && runName('brand_new') === 'Brand new', runName('brand_new'));
}

console.log('\ndays with nothing on them: one definition, up to yesterday');
{
  const cab = { source: 'cabman', missing_days: 0, missing_to_date: 13, days_since_last: 13, gaps: [], open_gap: { from: '2026-12-12', to: '2026-12-24', days: 13 } };
  check('CORRECTNESS: a feed that stopped is missing every day since', missingDays(cab) === 13, String(missingDays(cab)));
  check('…a server that does not send it yet: the inside count', missingDays({ missing_days: 4 }) === 4);
  check('…a feed that comes only when something happens misses no day', missingDays({ ...cab, event_driven: true }) === 0);
  const t = missingTrips({ sources: [{ source: 'yango', missing_to_date: 23 }, { source: 'uber', missing_to_date: 0 }, { source: 'fms', missing_to_date: 2 }] });
  check('the trip days, whose they are, largest first', t.days === 25 && t.by.map((x) => x.source).join() === 'yango,fms' && t.sources === 3, J(t));
  check('the longest gap can be the open one', biggestGap({ gaps: [{ days: 2 }], open_gap: cab.open_gap })?.open === true && biggestGap(null) === null);
  const rows = heldRows({ trips: [{ platform: 'uber', n: 9 }], earnings: [{ platform: 'yango', n: 5, from_day: '2025-01-01', to_day: '2026-12-20', to_day_settled: '2026-10-11' }], telemetry: [{ source: 'cabman', n: 7, from_ts: '2024-04-01T00:00:00Z', collected_from: '2026-08-21T00:00:00Z' }] },
    { sources: [{ source: 'uber', missing_to_date: 0 }] });
  check('every data set a row: earnings to the last day with an amount, a feed from the day we began asking', rows.length === 3
    && rows[1].to === '2026-10-11' && rows[2].from === '2026-08-21T00:00:00Z' && rows[0].cal && rows[1].cal === null, J(rows));
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
