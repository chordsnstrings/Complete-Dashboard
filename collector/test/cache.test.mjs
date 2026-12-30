/* ── the response cache ────────────────────────────────────────────────────
   Every /api GET answers a question about data that changes only when the
   collector writes — every thirty minutes, plus a quarter-hourly rollup. Two
   people opening the same page in the same minute ran the same aggregate
   twice. On a small managed Postgres that was most of the load, and it showed:
   the same endpoint measured 4.3s and 9.5s ten minutes apart, the difference
   being what else happened to be running.

   A cache that is merely fast is not worth having here. These tests are about
   the four ways it could be worse than no cache at all: serving an error for
   half an hour, serving one window's answer for another's, serving numbers
   from before a write, and growing until the process dies. */
import express from 'express';
import { PGlite } from '@electric-sql/pglite';
import { applySchema } from './schema.mjs';
import { responseCache } from '../api/cache.js';

const db = new PGlite();
let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? (pass++, console.log(`  ✓ ${n}`)) : (fail++, console.log(`  ✗ ${n} ${x}`)); };
await applySchema(db);

// PGlite has no pool.query signature difference that matters here.
const pool = { query: (t, p) => db.query(t, p) };

let calls = 0;
const app = express();
const cache = responseCache({ pool, ttlMs: 0 });   // re-read the version every time
app.use('/api', cache);
app.get('/api/thing', (req, res) => { calls++; res.json({ n: calls, days: req.query.days || null }); });
app.get('/api/boom', (_q, res) => { calls++; res.status(500).json({ error: 'internal' }); });
app.get('/api/live/now', (_q, res) => { calls++; res.json({ n: calls }); });
/* The two a reviewer's own click changes, rather than a collection run. */
app.get('/api/same-person', (_q, res) => { calls++; res.json({ n: calls }); });
app.get('/api/drivers/identity-links', (_q, res) => { calls++; res.json({ n: calls }); });
/* PowerDrive's wallets and their queue, answered by a click on #charging. */
app.get('/api/charging/wallets', (_q, res) => { calls++; res.json({ n: calls }); });
/* The credential banner, which a Settings save rewrites (api/save_check.js). */
app.get('/api/auth', (_q, res) => { calls++; res.json({ n: calls }); });
app.post('/api/thing', (_q, res) => { calls++; res.json({ n: calls }); });
/* One driver's day: today is live, every other day is a stored record. */
app.get('/api/driver/day', (_q, res) => { calls++; res.json({ n: calls }); });
/* Uber online by hour: today's hours read the live status feed. */
app.get('/api/online/hours', (_q, res) => { calls++; res.json({ n: calls }); });
/* Flights and airport trips: today's landings are live estimates. */
app.get('/api/online-time', (_q, res) => { calls++; res.json({ n: calls }); });
app.get('/api/airport', (_q, res) => { calls++; res.json({ n: calls }); });
/* 2026-11-25: a body outside Latin-1 (an em dash, an Arabic place name) is
   counted by its UTF-8 bytes, and serialised once. */
let stringified = 0;
app.get('/api/wide', (_q, res) => { calls++; res.json({ name: 'الرفاعة — Deira', n: calls, toJSON: undefined, get z() { stringified++; return 1; } }); });
/* Where the car was, all day: today's segments grow with every CABMAN tick. */
app.get('/api/vehicle/whereabouts', (_q, res) => { calls++; res.json({ n: calls }); });
/* Where each car spent the night: a night whose read is open is read to now. */
app.get('/api/overnight', (_q, res) => { calls++; res.json({ n: calls }); });
const server = app.listen(0);
const port = server.address().port;
// The cache re-requests stale keys on itself, so it needs the real port.
cache.setPort(port);
const get = async (p, opts) => {
  const r = await fetch(`http://127.0.0.1:${port}${p}`, opts);
  return { status: r.status, cache: r.headers.get('x-cache'),
    version: r.headers.get('x-data-version'), body: await r.json() };
};

console.log('\ncache: it caches');

const a = await get('/api/thing');
const b = await get('/api/thing');
check('the first call reaches the route', a.cache === 'miss' && a.body.n === 1);
check('the second is served from the cache, without reaching it',
  b.cache === 'hit' && b.body.n === 1, `${b.cache} n=${b.body.n}`);

console.log('\ncache: two questions are not one answer');

/* ?days=7 and ?days=90 share a path and are different questions. Keying on the
   path alone would serve a week's numbers to someone who asked for a quarter,
   which is the kind of wrong that looks entirely plausible. */
const w7 = await get('/api/thing?days=7');
const w90 = await get('/api/thing?days=90');
check('a different query string is a different entry',
  w7.body.days === '7' && w90.body.days === '90', JSON.stringify([w7.body, w90.body]));
check('and each is then cached on its own',
  (await get('/api/thing?days=7')).body.days === '7'
  && (await get('/api/thing?days=90')).body.days === '90');

console.log('\ncache: what it must never do');

/* An error cached against a data version that will not change for half an hour
   is an outage, not a slow page. */
/* Counted at the route rather than read off the body: a 500 body carries no
   marker of its own, and asserting on an absent field compares undefined with
   undefined and passes for the wrong reason. */
const beforeBoom = calls;
await get('/api/boom');
await get('/api/boom');
check('a 500 is not cached — it reaches the route again',
  calls === beforeBoom + 2, `${beforeBoom} -> ${calls}`);

const l1 = await get('/api/live/now');
const l2 = await get('/api/live/now');
check('a realtime route is never cached, however cacheable it looks',
  l1.body.n !== l2.body.n, `${l1.body.n} then ${l2.body.n}`);

/* A QUEUE A PERSON ANSWERS IS NOT A CACHEABLE READ.
   ─────────────────────────────────────────────────────────────────────────
   The cache keys on a version that advances on a collection run or a rollup,
   and a human's verdict on #same-person advances neither. Cached, the sequence
   is: the reviewer clicks "Yes — one person", the POST lands and the fold is
   real, the page re-reads within the TTL, gets the body from before the click
   and redraws the pair where it was. The click looks like it did nothing.

   Asserted on both, because they read the same verdict and the links page
   would go stale in exactly the same way. */
for (const path of ['/api/same-person', '/api/drivers/identity-links', '/api/charging/wallets']) {
  const a = await get(path);
  const b = await get(path);
  check(`${path} is never cached — a verdict must show on the next read`,
    a.body.n !== b.body.n, `${a.body.n} then ${b.body.n}`);
}
/* The same shape of failure, from the credential banner. A Settings save
   tests what it stored and rewrites the banner rows, and the page redraws the
   banner straight after — but a save is neither a collection run nor a
   rollup, so the version this cache keys on does not move, and the redraw
   was answered with the banner from before the save: the red row the
   operator had just fixed (2026-09-23, the Egari Uber cookie). */
{
  const a = await get('/api/auth');
  const b = await get('/api/auth');
  check('/api/auth is never cached — a save must show on the banner\u2019s next read',
    a.body.n !== b.body.n && a.cache !== 'hit' && b.cache !== 'hit', `${a.body.n}/${a.cache} then ${b.body.n}/${b.cache}`);
}

const before = calls;
await get('/api/thing', { method: 'POST' });
await get('/api/thing', { method: 'POST' });
check('a POST is never served from the cache', calls === before + 2, `${before} -> ${calls}`);
// And a POST must not have poisoned the GET entry.
check('and does not disturb the GET entry it shares a path with',
  (await get('/api/thing')).body.n === 1);

console.log('\ncache: a write is noticed, without making anyone wait for it');

/* The version moves whenever a collection run or any of the three rollups
   finishes — several times a quarter hour on this deployment, which is faster
   than a warm pass can refill sixty entries. Invalidating outright meant every
   request was a miss, measured in production, and the cache did nothing at all.

   So a reader holding a stale answer gets it immediately and the refresh
   happens behind them. Only a reader with no entry at all waits. */
const stableN = (await get('/api/thing')).body.n;
await db.query(
  `INSERT INTO collection_run (source, mode, status, finished_at)
   VALUES ('uber', 'incremental', 'ok', now())`);

const after = await get('/api/thing');
check('a finished collection run is noticed', after.cache === 'stale', after.cache);
check('and the reader is handed the previous answer rather than made to wait',
  after.body.n === stableN, `${stableN} -> ${after.body.n}`);

// The refresh happens behind them; give it a moment to land.
await new Promise((r) => setTimeout(r, 300));
const fresh = await get('/api/thing');
check('the refresh ran behind the reader and the entry is current afterwards',
  fresh.cache === 'hit' && fresh.body.n > stableN, `${fresh.cache} n=${fresh.body.n}`);

await db.query(
  `INSERT INTO rollup_state (name, status, finished_at) VALUES ('rollup_day','ok', now())
   ON CONFLICT (name) DO UPDATE SET finished_at = now()`);
check('a finished rollup is noticed too', (await get('/api/thing')).cache === 'stale');

/* CABMAN's realtime tick writes positions only, every five minutes, and was
   invalidating every entry each time (api/cache.js VERSION_SQL; measured on
   production 2026-09-29). It must not move the version; a collection that
   writes trips must, as above.
   REVERSION: drop `WHERE mode IS DISTINCT FROM 'realtime'` from VERSION_SQL —
   "a realtime tick does not move the version" fails (run 2026-09-29). */
await new Promise((r) => setTimeout(r, 300));
const settledRt = await get('/api/thing');
await db.query(`INSERT INTO collection_run (source, mode, status, finished_at)
                VALUES ('cabman', 'realtime', 'ok', now() + interval '1 second')`);
const rt = await get('/api/thing');
check('a realtime tick does not move the version', rt.cache === 'hit' && rt.version === settledRt.version,
  `${settledRt.cache}/${settledRt.version} -> ${rt.cache}/${rt.version}`);

/* CARD-3b (the review of 2026-11-24): a card ID link moves which driver a
   card payment is on, and so the netted ceiling and tiles, without any run —
   it must move the version, and so must an unlink.
   REVERSION: drop the card_id_link term from VERSION_SQL — both checks fail. */
await new Promise((r) => setTimeout(r, 300));
const beforeLink = await get('/api/thing');
await db.query(`INSERT INTO card_id_link (emirates_id, person_id) VALUES ('784199000000099', 1)`);
const afterLink = await get('/api/thing');
check('a card ID link moves the version', afterLink.version !== beforeLink.version, `${beforeLink.version} -> ${afterLink.version}`);
await new Promise((r) => setTimeout(r, 300));
await db.query(`DELETE FROM card_id_link WHERE emirates_id = '784199000000099'`);
const afterUnlink = await get('/api/thing');
check('…and so does an unlink', afterUnlink.version !== afterLink.version, `${afterLink.version} -> ${afterUnlink.version}`);

/* A salary, and an investor's fee, are typed by a person and no run follows:
   each moves the version, or the Income Statement keeps its old answer.
   REVERSION, 2026-12-25: with the version built from c, r and l only (as it
   was) both checks fail. Setting a category that is not Investor moves
   nothing: no figure on a cached page reads it. */
{
  await db.query(`INSERT INTO driver (id, full_name) VALUES (901, 'Test Driver One') ON CONFLICT DO NOTHING`);
  const v = async () => { await new Promise((r) => setTimeout(r, 300)); return (await get('/api/thing')).version; };
  const v0 = await v();
  await db.query(`INSERT INTO driver_ledger (person_id, person_name, resolved_from, type_code, direction, book, amount, effective_on, entered_by, note)
     VALUES (901, 'Test Driver One', 'person:901', 'salary', -1, 'pay', -100, '2026-12-01', 'ahsan', 'test')`);
  const v1 = await v();
  check('a salary entry moves the version', v1 !== v0, `${v0} -> ${v1}`);
  await db.query(`INSERT INTO driver_category_change (person_id, category, subcategory, effective_from, source, set_by) VALUES (901, 'company', 'commissioned', '2026-12-01', 'manual', 'test')`);
  const v2 = await v();
  check('a category that is not Investor does not', v2 === v1, `${v1} -> ${v2}`);
  await db.query(`INSERT INTO driver_category_change (person_id, category, effective_from, source, set_by) VALUES (901, 'investor', '2026-12-02', 'manual', 'test')`);
  const v3 = await v();
  await db.query(`INSERT INTO investor_fee (person_id, monthly_aed, starts_on, set_by) VALUES (901, 1000, '2026-12-02', 'test')`);
  const v4 = await v();
  check('marking an investor does, and so does his fee', v3 !== v2 && v4 !== v3, `${v2} -> ${v3} -> ${v4}`);
}

/* A burst of readers on a just-invalidated page must not each start the same
   aggregate — that is the thundering herd the cache exists to prevent,
   arriving one moment later. */
await new Promise((r) => setTimeout(r, 300));
await db.query(`INSERT INTO collection_run (source, mode, status, finished_at)
                VALUES ('uber','incremental','ok', now())`);
const beforeHerd = calls;
await Promise.all(Array.from({ length: 8 }, () => get('/api/thing')));
await new Promise((r) => setTimeout(r, 300));
check('eight simultaneous readers cause one refresh, not eight',
  calls - beforeHerd <= 2, `${beforeHerd} -> ${calls}`);

/* Refreshes run two at a time, and every one of them runs.
   A page is a dozen keys; opening it after the version moved used to start a
   dozen background aggregates at once against an eight-connection pool
   (api/cache.js, refreshConcurrency; production 2026-09-29).
   REVERSION: set refreshConcurrency to Infinity in responseCache — "…never
   more than two at once" fails with 6 (run 2026-09-29). */
{
  let inflight = 0, most = 0, served = 0;
  app.get('/api/slow', async (req, res) => {
    inflight++; most = Math.max(most, inflight); served++;
    await new Promise((r) => setTimeout(r, 120));
    inflight--; res.json({ k: req.query.k, at: served });
  });
  for (let i = 0; i < 6; i++) await get(`/api/slow?k=${i}`);
  most = 0; served = 0;
  await db.query(`INSERT INTO collection_run (source, mode, status, finished_at)
                  VALUES ('uber', 'incremental', 'ok', now() + interval '2 seconds')`);
  const stale = await Promise.all(Array.from({ length: 6 }, (_, i) => get(`/api/slow?k=${i}`)));
  check('six readers of six stale keys are each answered at once, from the cache',
    stale.every((r) => r.cache === 'stale'), stale.map((r) => r.cache).join(','));
  for (let i = 0; i < 100 && served < 6; i++) await new Promise((r) => setTimeout(r, 30));
  await new Promise((r) => setTimeout(r, 200));
  check('refreshes run two at a time — never more than two at once', most <= 2, String(most));
  check('and every queued key is refreshed in the end', served === 6, String(served));
}

/* And a reader with NO entry still waits, because there is nothing to hand
   them — a cache that invented an answer would be a different kind of bug. */
const cold = await get('/api/thing?never-seen=1');
check('a page with no entry is served live, not from nothing', cold.cache === 'miss');

console.log('\ncache: every answer says which data it describes');

/* Two requests from one page can straddle a refresh — the headline from
   version N, the chart beside it from N+1 — and their totals then differ by
   whatever landed in between. Small, real, and invisible without this. It is
   also what turns a cross-page reconciliation check from flaky into precise:
   compare like with like, or fetch again. */
{
  const a1 = await get('/api/thing');
  check('a cached response carries the data version it describes',
    !!a1.version && a1.version !== 'boot', String(a1.version));
  const cold2 = await get('/api/thing?fresh-key=1');
  check('and so does a live one, so the two can be compared at all',
    !!cold2.version, String(cold2.version));
  check('two answers from the same version report the same version',
    (await get('/api/thing')).version === (await get('/api/thing?fresh-key=1')).version);
}

console.log('\ncache: it is bounded and observable');

for (let i = 0; i < 450; i++) await get(`/api/thing?days=${i}`);
const st = cache.stats();
check('the store stops growing at its cap rather than until the process dies',
  st.bytes <= st.bytes_cap, `${st.bytes} of ${st.bytes_cap}`);

/* Eviction, actually exercised. Against the real 64MB cap, 450 tiny bodies
   never come close and the assertion above passes without the eviction path
   ever running — which is a test reporting coverage it does not have. A cache
   with a cap of a few hundred bytes evicts on nearly every write. */
{
  // A cap small enough that nearly every write evicts. Passed in rather than
  // set through the environment, which is read once at module load and so had
  // no effect at all on a cache already constructed.
  const tiny = responseCache({ pool, ttlMs: 0, port, maxBytes: 2000 });
  const app3 = express();
  app3.use('/api', tiny);
  app3.get('/api/thing', (req, res) => res.json({ pad: 'x'.repeat(200), q: req.query.n }));
  const s3 = app3.listen(0);
  const p3 = s3.address().port;
  for (let i = 0; i < 60; i++) await (await fetch(`http://127.0.0.1:${p3}/api/thing?n=${i}`)).text();
  const a = tiny.audit();
  check('eviction actually ran, rather than the cap never being reached',
    a.entries < 60 && a.entries > 0, JSON.stringify(a));
  check('and a cache that must evict keeps its counter in step with its contents',
    a.counted === a.actual, JSON.stringify(a));
  check('and stays under the cap it was given',
    a.counted <= 2000, JSON.stringify(a));
  s3.close();
}

/* The byte counter has to stay in step with what is actually held, and the
   place it drifts is a REPLACED key — which is what every refresh does. The
   first version subtracted nothing when overwriting, so the total only ever
   rose, and the cache would have ended up evicting everything while holding
   almost nothing. Slow, silent, and indistinguishable from a cache that simply
   is not working. */
{
  const before = cache.stats().bytes;
  const sameKey = '/api/thing?accounting=1';
  await get(sameKey);
  const afterFirst = cache.stats().bytes;
  for (let i = 0; i < 20; i++) {
    await db.query(`INSERT INTO collection_run (source, mode, status, finished_at)
                    VALUES ('uber','incremental','ok', now())`);
    await get(sameKey);                       // stale: served from cache
    await new Promise((r) => setTimeout(r, 60));   // let the refresh land
  }
  const afterMany = cache.stats().bytes;
  const oneEntry = afterFirst - before;
  check('rewriting one key twenty times does not grow the byte count by twenty entries',
    afterMany - afterFirst < oneEntry * 3,
    `one entry ≈ ${oneEntry}B, twenty rewrites added ${afterMany - afterFirst}B`);
  /* Recomputed from the store rather than asserted against itself. The first
     version of this line compared the counter with a constant and could not
     fail — the same vacuous shape that let an earlier test in this suite pass
     while exercising nothing. */
  const a = cache.audit();
  check('and the counter equals the bytes actually held',
    a.counted === a.actual, JSON.stringify(a));
}
check('and the hit rate is visible, so a cache that stopped working can be seen',
  st.hit > 0 && st.miss > 0, JSON.stringify(st));

/* ── what survives when the cache is full ─────────────────────────────────
   Production on 2026-09-06 reported 2,781 entries holding 66,851,649 bytes of
   a 67,108,864 cap: 99.6% full, evicting on nearly every write, against hit 73
   and miss 9,205. A full cache is not the bug — a 64MB bound on a 512MB box is
   the point of the bound. What decides whether a full cache is worth having is
   WHICH entry it drops, and the eviction loop walks a Map from the front, so
   it drops the oldest WRITE. Nothing about being read entered into it, and the
   landing page's two heaviest answers are written by the warm sweep the moment
   a collection lands and read by a person some minutes later — behind every
   window anyone tried in between.

   This holds the cache to least-recently-READ. It is written to bite: with the
   touch removed from the hit path the final assertion fails, because under
   insertion order the entry read three times is precisely the one evicted. */
{
  const PAD = 'x'.repeat(200);
  /* Sized from the real body rather than guessed, so the capacity is exactly
     five however the serialiser pads it. A guessed cap that happens to hold six
     makes every assertion below pass without eviction ever running. */
  const ENTRY = JSON.stringify({ pad: PAD, n: '0' }).length;
  const lru = responseCache({ pool, ttlMs: 0, maxBytes: ENTRY * 5 + 10 });
  const app4 = express();
  app4.use('/api', lru);
  app4.get('/api/thing', (req, res) => res.json({ pad: PAD, n: String(req.query.n) }));
  const s4 = app4.listen(0);
  const p4 = s4.address().port;
  lru.setPort(p4);
  const g4 = async (n) => {
    const r = await fetch(`http://127.0.0.1:${p4}/api/thing?n=${n}`);
    await r.text();
    return r.headers.get('x-cache');
  };

  for (let i = 0; i < 5; i++) await g4(i);          // fills it exactly
  check('five entries fill the cache to its cap and no further',
    lru.stats().entries === 5, JSON.stringify(lru.audit()));

  // Read the OLDEST entry, three times. Under insertion order this changes
  // nothing at all; under read order it becomes the youngest.
  const reads = [await g4(0), await g4(0), await g4(0)];
  check('re-reading an entry that is still current is a hit, not a rewrite',
    reads.every((c) => c === 'hit'), reads.join(','));

  await g4(5);                                      // one write, one eviction
  check('a full cache still holds exactly its capacity after another write',
    lru.stats().entries === 5, JSON.stringify(lru.audit()));

  /* The assertion this whole block exists for. n=0 was written first and read
     last; n=1 was written second and never read again. Exactly one of them
     survived the write above, and which one is the policy. */
  check('the entry that was read is the one still held',
    await g4(0) === 'hit', 'n=0 was evicted despite being the most recently read');
  check('and the entry nobody came back to is the one dropped',
    await g4(1) === 'miss', 'n=1 survived, so nothing was actually evicted');

  const a4 = lru.audit();
  check('and the byte counter still equals what is held',
    a4.counted === a4.actual, JSON.stringify(a4));
  s4.close();
}

/* Disabled means disabled — this is the lever for diagnosing a page that looks
   stale, and a lever that does not move is worse than none. */
/* TODAY'S DAY OF ONE DRIVER IS NEVER CACHED (2026-10-13). It carries Uber's
   live status and the car's position to the minute; a cached copy froze
   "online … now" for a driver who had since gone offline (the independent
   review of the day page). Any other day is a stored record and caches. */
{
  const DUBAI = new Date(Date.now() + 4 * 3600_000);
  const todayIso = `${DUBAI.getUTCFullYear()}-${String(DUBAI.getUTCMonth() + 1).padStart(2, '0')}-${String(DUBAI.getUTCDate()).padStart(2, '0')}`;
  const t1 = await get(`/api/driver/day?id=x&day=${todayIso}`);
  const t2 = await get(`/api/driver/day?id=x&day=${todayIso}`);
  check("today's day of a driver reaches the route every time", t2.body.n === t1.body.n + 1 && t2.cache !== 'hit', JSON.stringify([t1, t2]));
  const p1 = await get('/api/driver/day?id=x&day=2026-01-15');
  const p2 = await get('/api/driver/day?id=x&day=2026-01-15');
  check('…and a past day is still served from the cache', p2.body.n === p1.body.n && p2.cache === 'hit', JSON.stringify([p1, p2]));
  /* Uber online by hour (2026-10-14): today's hours past the timeline's last
     run come from the live feed every two minutes, and a missing ?day= is
     today; a past day is the stored record. */
  const h1 = await get(`/api/online/hours?day=${todayIso}`);
  const h2 = await get(`/api/online/hours?day=${todayIso}`);
  const n1 = await get('/api/online/hours');
  const n2 = await get('/api/online/hours');
  check("today's online-by-hour reaches the route every time, asked by date or by default",
    h2.body.n === h1.body.n + 1 && h2.cache !== 'hit' && n2.body.n === n1.body.n + 1 && n2.cache !== 'hit', JSON.stringify([h1, h2, n1, n2]));
  const o1 = await get('/api/online/hours?day=2026-10-01');
  const o2 = await get('/api/online/hours?day=2026-10-01');
  check('…and a past day of it is served from the cache', o2.body.n === o1.body.n && o2.cache === 'hit', JSON.stringify([o1, o2]));
  /* Late starts (OPS, 2026-12-30): a call written down moves no version, so a
     kept copy showed a driver just rung as not rung yet. REVERSION: drop the
     /api/online-time clause from neverToday — the first check fails. */
  const lt1 = await get(`/api/online-time?day=${todayIso}&only=own`);
  const lt2 = await get(`/api/online-time?day=${todayIso}&only=own`);
  check("today's late list reaches the route every time", lt2.body.n === lt1.body.n + 1 && lt2.cache !== 'hit', JSON.stringify([lt1, lt2]));
  const lo1 = await get('/api/online-time?day=2026-10-01&start=06:00');
  const lo2 = await get('/api/online-time?day=2026-10-01&start=06:00');
  check('…and a past day of it is served from the cache', lo2.body.n === lo1.body.n && lo2.cache === 'hit', JSON.stringify([lo1, lo2]));
  /* Flights landing and airport trips (review of 2026-11-16, FIX-STATUS
     FLT-R6): today's landings are live estimates written by a 'realtime'
     tick that moves no version. REVERSION: drop the /api/airport clause from
     neverToday — the first check fails (the second call is a hit). */
  const a1 = await get(`/api/airport?day=${todayIso}&airport=OMDB&days=28`);
  const a2 = await get(`/api/airport?day=${todayIso}&airport=OMDB&days=28`);
  const d1 = await get('/api/airport?airport=both');
  const d2 = await get('/api/airport?airport=both');
  check("today's airport page reaches the route every time, asked by date or by default",
    a2.body.n === a1.body.n + 1 && a2.cache !== 'hit' && d2.body.n === d1.body.n + 1 && d2.cache !== 'hit', JSON.stringify([a1, a2, d1, d2]));
  const y1 = await get('/api/airport?day=2026-10-01&airport=OMDB&days=28');
  const y2 = await get('/api/airport?day=2026-10-01&airport=OMDB&days=28');
  check('…and a past day of it is served from the cache', y2.body.n === y1.body.n && y2.cache === 'hit', JSON.stringify([y1, y2]));
  /* Where the car was, all day (WHR, 2026-11-16): today's segments grow with
     every five-minute CABMAN tick, which moves no version; a week reaching
     today is today. REVERSION: drop the /api/vehicle/whereabouts clause from
     neverToday — the first check fails (the second call is a hit). */
  const w1 = await get(`/api/vehicle/whereabouts?plate=L1&day=${todayIso}`);
  const w2 = await get(`/api/vehicle/whereabouts?plate=L1&day=${todayIso}`);
  const wd1 = await get('/api/vehicle/whereabouts?plate=L1');
  const wd2 = await get('/api/vehicle/whereabouts?plate=L1');
  const ww1 = await get(`/api/vehicle/whereabouts?plate=L1&from=2026-01-01&to=${todayIso}`);
  const ww2 = await get(`/api/vehicle/whereabouts?plate=L1&from=2026-01-01&to=${todayIso}`);
  check("today's whereabouts reach the route every time — by date, by default, and in a week that ends today",
    w2.body.n === w1.body.n + 1 && w2.cache !== 'hit' && wd2.body.n === wd1.body.n + 1 && wd2.cache !== 'hit'
    && ww2.body.n === ww1.body.n + 1 && ww2.cache !== 'hit', JSON.stringify([w1, w2, wd1, wd2, ww1, ww2]));
  const wp1 = await get('/api/vehicle/whereabouts?plate=L1&day=2026-10-01');
  const wp2 = await get('/api/vehicle/whereabouts?plate=L1&day=2026-10-01');
  check('…and a past day of them is served from the cache', wp2.body.n === wp1.body.n && wp2.cache === 'hit', JSON.stringify([wp1, wp2]));
  /* Where each car spent the night (OVN, 2026-11-16): a night whose read
     (to 12:00 Dubai on D+1; its window is 00:00–05:00) has not ended is read
     to now, and CABMAN's five-minute tick moves no version. Tonight (night =
     today) has not begun, so its read ends after now whatever the hour; a
     range ending tonight likewise. Last night by default is open until 12:00
     Dubai — not 05:00 (review OVN9: from 05:00 to noon "no fix since 22:30"
     turns into "parked, inferred" on the next tick).
     REVERSION: drop the /api/overnight clause from neverToday — the first
     check fails (the second call is a hit). Close it at the window's end
     (endMs) — the 05:00–12:00 case in test/overnight_logic §10 fails. */
  const on1 = await get(`/api/overnight?night=${todayIso}`);
  const on2 = await get(`/api/overnight?night=${todayIso}`);
  const or1 = await get(`/api/overnight?plates=L1&from=2026-10-01&to=${todayIso}`);
  const or2 = await get(`/api/overnight?plates=L1&from=2026-10-01&to=${todayIso}`);
  check('a night whose window has not closed reaches the route every time — by ?night and as a range’s end',
    on2.body.n === on1.body.n + 1 && on2.cache !== 'hit' && or2.body.n === or1.body.n + 1 && or2.cache !== 'hit',
    JSON.stringify([on1, on2, or1, or2]));
  const od1 = await get('/api/overnight');
  const od2 = await get('/api/overnight');
  const openNow = DUBAI.getUTCHours() < 12;
  check(`last night by default is ${openNow ? 'still read (before 12:00 Dubai): never cached' : 'closed (after 12:00 Dubai): cached'}`,
    openNow ? (od2.body.n === od1.body.n + 1 && od2.cache !== 'hit') : (od2.body.n === od1.body.n && od2.cache === 'hit'),
    JSON.stringify([od1, od2]));
  const op1 = await get('/api/overnight?night=2026-10-01');
  const op2 = await get('/api/overnight?night=2026-10-01');
  check('…and a closed night is served from the cache', op2.body.n === op1.body.n && op2.cache === 'hit', JSON.stringify([op1, op2]));
}

console.log('\ncache: the low performers — keyed on the target as well as the data');

/* /api/lowperf sat on NEVER because the Owner's target save, the trips-a-day
   setting and a month's learned weights all move it without moving the
   version — and so every open was a 6-7 s aggregate (production 2026-10-20).
   It is cached now under a key salted with those three tables and the Dubai
   day (api/cache.js SALTED). What must hold: it IS cached; a save of any of
   the three, or a new day, is answered fresh on the very next read and never
   from before it; the data moving underneath is stale-while-revalidate like
   every other page; the watch lists stay uncached; and a salt that cannot be
   read caches nothing.
   REVERSION (each run 2026-10-20): '/api/lowperf' back on NEVER — "…is
   served from the cache" fails; the salt left out of the key — the three
   save checks and the new-day check fail, each answered 'hit' with the body
   from before; dropping `dayOf()` from the salt — only the new-day check
   fails; '/api/lowperf/' taken off NEVER — the watch-list check fails. */
{
  let day = '2026-10-20';
  let saltBroken = false;
  const pool3 = { query: (t, p) => (saltBroken && t.includes('FROM revenue_target')
    ? Promise.reject(new Error('down')) : db.query(t, p)) };
  let n = 0;
  const app3 = express();
  const c3 = responseCache({ pool: pool3, ttlMs: 0, dayOf: () => day });
  app3.use('/api', c3);
  app3.get('/api/lowperf', (req, res) => { n++; res.json({ n, hotel: req.query.hotel || null }); });
  app3.get('/api/lowperf/watch', (_q, res) => { n++; res.json({ n }); });
  app3.get('/api/lowperf/watch/:id', (_q, res) => { n++; res.json({ n }); });
  const s3 = app3.listen(0);
  c3.setPort(s3.address().port);
  const get3 = async (p) => {
    const r = await fetch(`http://127.0.0.1:${s3.address().port}${p}`);
    return { cache: r.headers.get('x-cache'), body: await r.json() };
  };
  const L = '/api/lowperf?hotel=hide';

  const a1 = await get3(L);
  const a2 = await get3(L);
  check('the low performers list is cached: the second open is served from the cache',
    a1.cache === 'miss' && a2.cache === 'hit' && a2.body.n === a1.body.n, JSON.stringify([a1, a2]));
  check('…and one period is not another\u2019s answer',
    (await get3('/api/lowperf?hotel=show')).cache === 'miss');

  const saves = [
    ['the Owner\u2019s target save', `INSERT INTO revenue_target (month, gross_target, cars, rate, set_day)
      VALUES ('2026-10-01', 100000, 10, 300, '2026-10-20')`],
    ['the trips-a-day setting', `INSERT INTO access_config (key, value, updated_at) VALUES ('trips_target', '9', now())
      ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`],
    ['a month\u2019s learned weights', `INSERT INTO target_weights (month, from_day, basis)
      VALUES ('2026-11-01', '2026-11-01', '{}')`],
    /* The class rates (sql/schema_v111.sql, 2026-10-29) move every share on
       the page as a month save does. REVERSION (run 2026-10-29): rows[0].k
       left out of the salt's hash — this check fails, answered 'hit' with
       the body from before the save. */
    ['the Owner\u2019s class rates', `INSERT INTO class_target (set_day, other_rate) VALUES ('2026-10-20', 500)`],
    /* A car off the road is not one of the day's cars (api/off_road.js).
       REVERSION (run 2026-12-25): the two lines out of TARGET_SALT_SQL - all
       four fail, answered 'hit' from before the car went in. */
    ['a car put in a garage', `WITH v AS (INSERT INTO garage_visit (plate, kind, work_type, state, in_at, opened_by) VALUES ('T10001', 'maintenance', 'tyres', 'repair', now(), 'ahsan') RETURNING id)
      INSERT INTO garage_visit_event (visit_id, by_whom, what, field, now_is) SELECT id, 'ahsan', 'opened', 'state', 'repair' FROM v`],
    ['the car marked back', `INSERT INTO garage_visit_event (visit_id, by_whom, what, field, was, now_is) SELECT id, 'ahsan', 'state', 'state', 'repair', 'back' FROM garage_visit`],
    ['a car put out of service', `INSERT INTO car_out_of_service (plate, from_day, reason, set_by) VALUES ('T10002', '2026-10-20', 'papers', 'ahsan')`],
    ['the car back in service', `UPDATE car_out_of_service SET to_day = '2026-10-20', ended_by = 'ahsan', ended_at = now()`],
  ];
  for (const [what, sql] of saves) {
    const before = (await get3(L)).body.n;
    await db.query(sql);
    const r = await get3(L);
    check(`${what} is answered fresh on the very next read — never from before it`,
      r.cache === 'miss' && r.body.n > before, `${before} -> ${JSON.stringify(r)}`);
    check('…and then held again', (await get3(L)).cache === 'hit');
  }

  const beforeDay = (await get3(L)).body.n;
  day = '2026-10-21';
  const nd = await get3(L);
  check('a new Dubai day is a new key: "the month so far, to yesterday" moved at midnight',
    nd.cache === 'miss' && nd.body.n > beforeDay, JSON.stringify(nd));

  /* The data moving is the version, as for every page: the reader is handed
     the previous answer at once and the refresh — which requests the key as
     a URL, salt fragment and all — lands under the same key behind them. */
  const held = (await get3(L)).body.n;
  await db.query(`INSERT INTO collection_run (source, mode, status, finished_at)
                  VALUES ('uber', 'incremental', 'ok', now() + interval '3 seconds')`);
  const st = await get3(L);
  check('a collection run under it is stale-while-revalidate, as for every other page',
    st.cache === 'stale' && st.body.n === held, JSON.stringify(st));
  for (let i = 0; i < 50 && n === held; i++) await new Promise((r) => setTimeout(r, 20));
  await new Promise((r) => setTimeout(r, 50));
  const rf = await get3(L);
  check('…and the refresh behind the reader lands under the key the next reader asks for',
    rf.cache === 'hit' && rf.body.n > held, JSON.stringify(rf));

  for (const w of ['/api/lowperf/watch', '/api/lowperf/watch/7']) {
    const x = await get3(w);
    const y = await get3(w);
    check(`${w} is never cached — a list changes on a click`,
      y.body.n === x.body.n + 1 && x.cache !== 'hit' && y.cache !== 'hit', JSON.stringify([x, y]));
  }

  saltBroken = true;
  const b1 = await get3(L);
  const b2 = await get3(L);
  check('a target that cannot be read caches nothing: the list is answered live',
    b2.body.n === b1.body.n + 1 && b1.cache !== 'hit' && b2.cache !== 'hit', JSON.stringify([b1, b2]));
  saltBroken = false;
  s3.close();
}

/* THE INCOME STATEMENT is keyed on the cost book too (docs/MASTER-PLAN.md
   Stage 3): the person who saves the month's pay opens it next, and an answer
   kept from before the save would still say the pay is missing. And nothing
   under /api/costs/ is ever kept.
   Settlements received is keyed on the bank's lines (Stage 9): whoever matches a
   line looks there next for "the bank has it".
   REVERSION (run 2026-12-25): the income-statement taken out of SALTED - each
   of the changes below fails, answered 'hit' from before it; '/api/costs/'
   taken off NEVER - the last check fails. */
{
  let n = 0; const app4 = express(); const c4 = responseCache({ pool: db, ttlMs: 0, dayOf: () => '2026-10-21' });
  app4.use('/api', c4); app4.get(['/api/finance/income-statement', '/api/finance/payouts', '/api/costs/missing', '/api/accidents', '/api/accidents/one', '/api/cars/file', '/api/cars/handovers', '/api/settlement/receivables', '/api/hotel-invoices', '/api/hotel-invoices/one', '/api/cars/sales'], (_q, res) => { n += 1; res.json({ n }); });
  const s4 = app4.listen(0); c4.setPort(s4.address().port);
  const get4 = async (p) => { const r = await fetch(`http://127.0.0.1:${s4.address().port}${p}`); return { cache: r.headers.get('x-cache'), body: await r.json() }; };
  const I = '/api/finance/income-statement?from=2026-11-01&to=2026-11-30';
  const i1 = await get4(I); const i2 = await get4(I);
  check('the Income Statement is cached', i1.cache === 'miss' && i2.cache === 'hit' && i2.body.n === i1.body.n, JSON.stringify([i1, i2]));
  const entry = `INSERT INTO cost_entry (category, belongs_to, fleet_id, bill_date, service_from, service_to, book_from, book_to, net, vat, gross, people, description, needs_second, second_why, entered_by)
    VALUES ('payroll_total', 'fleet', 'egari', '2026-11-30', '2026-11-01', '2026-11-30', '2026-11-01', '2026-11-30', 100, 0, 100, 2, 'Driver pay', true, 'always', 'haseeb')`;
  const changes = [
    ['a cost entered', `WITH e AS (${entry} RETURNING id) INSERT INTO cost_share (entry_id, fleet_id, bearer, amount) SELECT id, 'egari', 'company', 100 FROM e`],
    ['a cost approved', `UPDATE cost_entry SET approved_by = 'ahsan', approved_at = now()`],
    ['a gap set aside', `INSERT INTO expected_exception (category, month, why, set_by) VALUES ('office_rent', '2026-11-01', 'Paid by the landlord', 'ahsan')`],
    ['a gap put back', `UPDATE expected_exception SET undone_at = now(), undone_by = 'ahsan', undone_why = 'It was not'`],
    ['a month closed', `INSERT INTO period_lock_event (month, action, by_whom, set_aside) VALUES ('2026-11-01', 'closed', 'hossam', 0)`],
    ['a setting changed', `INSERT INTO cost_setting (key, value, effective_from, set_by, why) VALUES ('salik_accounts', 2, '2026-11-01', 'hossam', 'Two accounts')`],
    ['a Salik statement loaded', `INSERT INTO statement_import (kind, fleet_id, account, covers_from, covers_to, file_name, file_sha256, file_bytes, column_map, stated_total, read_total, lines, lines_kept, lines_repeated, status, loaded_by)
      VALUES ('salik', 'egari', 'T-1', '2026-11-01', '2026-11-30', 'test.csv', repeat('a', 64), '\\x00', '{}', 4, 4, 1, 1, 0, 'ok', 'haseeb')`],
    /* The car file (docs/MASTER-PLAN.md Stage 7). REVERSION (run 2026-12-25):
       the five car_ lines out of COST_SALT_SQL - each of the six fails. */
    ['a price of a car', `WITH c AS (INSERT INTO car (vin, fleet_id) VALUES ('MADEUPVINCACHE1', 'egari') RETURNING id) INSERT INTO car_holding (car_id, fleet_id, held_as, from_day, price, needs_second, entered_by) SELECT id, 'egari', 'owned', '2026-01-01', 60000, true, 'haseeb' FROM c`],
    ['a price approved', `UPDATE car_holding SET approved_by = 'ahsan', approved_at = now()`],
    ['a contract', `WITH c AS (INSERT INTO car_contract (car_id, fleet_id, kind, signed_on, ends_on, total, entered_by) SELECT id, 'egari', 'loan', '2026-01-01', '2026-12-31', 12000, 'haseeb' FROM car RETURNING id) INSERT INTO car_instalment (contract_id, fleet_id, n, due_on, covers_from, covers_to, amount) SELECT id, 'egari', 1, '2026-01-01', '2026-01-01', '2026-12-31', 12000 FROM c`],
    ['a plate', `INSERT INTO car_plate (car_id, plate, fleet_id, source, entered_by) SELECT id, 'T10001', 'egari', 'typed', 'haseeb' FROM car`],
    ['a sale', `INSERT INTO car_end (car_id, fleet_id, kind, on_day, price, entered_by) SELECT id, 'egari', 'sold', '2026-11-20', 40000, 'haseeb' FROM car`],
    ['the years a car is kept', `INSERT INTO car_setting (key, value, effective_from, set_by, why) VALUES ('depreciation_years', 5, '2026-01-01', 'hossam', 'Made up')`],
    ['a Salik statement taken out', `UPDATE statement_import SET status = 'withdrawn', ended_by = 'haseeb', ended_at = now(), why = 'Wrong file'`],
    ['a monthly office line', `INSERT INTO overhead (category, label, starts_on, entered_by) VALUES ('office_rent', 'Test rent', '2026-11-01', 'haseeb')`],
    ['a line set aside for a month', `INSERT INTO overhead_skip (overhead_id, month, why, set_by) SELECT id, '2026-11-01', 'Free month', 'haseeb' FROM overhead`],
    ['a line that ended', `UPDATE overhead SET ends_on = '2026-11-01', ended_by = 'haseeb', ended_at = now(), ended_why = 'Moved out'`],
    /* Stage 5. REVERSION (run 2026-12-25): the `ts` and `fi` lines out of
       COST_SALT_SQL - these three fail. */
    ['a toll taken from pay', `INSERT INTO driver_ledger (person_id, person_name, resolved_from, type_code, direction, book, amount, effective_on, entered_by, note) SELECT 901, 'Test Driver One', 'test', code, direction, book, 12 * direction, '2026-11-30', 'haseeb', 'made up' FROM ledger_type WHERE code = 'salik'`],
    ['a fine typed', `INSERT INTO fine_notice (authority, number, fleet_id, plate, at, reason, amount, step, strength, how, entered_by) VALUES ('Test Police', 'F-1', 'egari', 'T10001', '2026-11-10 10:00+04', 'made up', 600, 5, 'nobody', 'nobody had it', 'haseeb')`],
    ['a fine decided', `UPDATE fine_notice SET decision = 'company', decided_by = 'ahsan', decided_at = now()`],
    ['a car sold', `WITH c AS (INSERT INTO car (vin) VALUES ('MADEUPVIN1') RETURNING id) INSERT INTO car_end (car_id, kind, on_day, price, to_whom, needs_second, no_proof_why, entered_by) SELECT id, 'sold', '2026-11-09', 1000, 'Test Buyer', true, 'made up', 'haseeb' FROM c`],
    ['the sale approved', `UPDATE car_end SET approved_by = 'ahsan', approved_at = now()`],
    ['a sale taken back', `UPDATE car_end SET undone_by = 'ahsan', undone_at = now(), undone_why = 'made up'`],
  ];
  for (const [what, sql] of changes) {
    const was = (await get4(I)).body.n; await db.query(sql); const r = await get4(I);
    check(`${what} is on the statement on the very next read`, r.cache === 'miss' && r.body.n > was, `${was} -> ${JSON.stringify(r)}`);
  }
  const P = '/api/finance/payouts?days=30'; const p1 = await get4(P); const p2b = await get4(P);
  check('Settlements received is cached', p1.cache === 'miss' && p2b.cache === 'hit', JSON.stringify([p1, p2b]));
  await db.query(`INSERT INTO bank_account (id, name, bank, starts_on, added_by) OVERRIDING SYSTEM VALUE VALUES (9, 'Test account', 'Sample Bank', '2026-11-01', 'haseeb')`);
  for (const [what, sql] of [['a bank statement loaded', `WITH s AS (INSERT INTO bank_statement (account_id, format, file_name, file_sha256, file_bytes, covers_from, covers_to, opening, closing, money_in, money_out, lines, status, loaded_by)
        VALUES (9, 'mt940', 'test.sta', repeat('b', 64), '\\x00', '2026-11-01', '2026-11-30', 0, 5, 5, 0, 1, 'ok', 'haseeb') RETURNING id) INSERT INTO bank_line (statement_id, account_id, line_no, booked_on, amount, words) SELECT id, 9, 1, '2026-11-02', 5, 'made up' FROM s`],
    ['a line matched', `INSERT INTO bank_match (line_id, kind, target, said_amount, said_on, words, how, by_whom) SELECT id, 'payout', 'uber:egari:1', 5, '2026-11-02', 'made up', 'person', 'haseeb' FROM bank_line`]]) {
    const was = (await get4(P)).body.n; await db.query(sql); const r = await get4(P); check(`${what} is on Settlements received on the very next read`, r.cache === 'miss' && r.body.n > was, JSON.stringify(r));
  }
  /* One balance on two pages (Stage 10): Hotels owed is kept, and a payment
     moves it; Hotel invoices and the cars sold are never kept. REVERSION (run
     2026-12-27): receivables out of SALTED - the payment's check fails;
     '/api/hotel-invoices' and '/api/cars/' off NEVER - their checks fail;
     car_end out of COST_SALT_SQL - the three changes of a sale above fail. */
  const R = '/api/settlement/receivables'; const o1 = await get4(R); const o2 = await get4(R); check('Hotels owed is cached', o1.cache === 'miss' && o2.cache === 'hit', JSON.stringify([o1, o2]));
  await db.query(`INSERT INTO hotel_payment (settlement_class, covers_from, covers_to, paid_on, amount, bookings, entered_by) VALUES ('on_account', '2026-11-01', '2026-11-01', '2026-11-02', 100, 1, 'ahsan')`); const o3 = await get4(R);
  check('a hotel payment is on Hotels owed on the very next read', o3.cache === 'miss' && o3.body.n > o2.body.n, JSON.stringify(o3));
  for (const U of ['/api/hotel-invoices', '/api/hotel-invoices/one?id=1', '/api/cars/sales?from=2026-11-01&to=2026-11-30']) { const a = await get4(U); const b = await get4(U); check(`${U.split('?')[0]} is never kept`, b.body.n === a.body.n + 1 && b.cache !== 'hit', JSON.stringify([a, b])); }
  const m1 = await get4('/api/costs/missing'); const m2 = await get4('/api/costs/missing');
  check('nothing under /api/costs/ is kept', m2.body.n === m1.body.n + 1 && m2.cache !== 'hit', JSON.stringify([m1, m2]));
  /* REVERSION (run 2026-12-25): '/api/accidents' taken off NEVER - both fail. */
  for (const p of ['/api/accidents', '/api/accidents/one']) { const a = await get4(p); const b = await get4(p); check(`${p} is read again after every save`, b.body.n === a.body.n + 1 && b.cache !== 'hit', JSON.stringify([a, b])); }
  /* REVERSION (run 2026-12-25): '/api/cars/' taken off NEVER - fails. */
  for (const p of ['/api/cars/file', '/api/cars/handovers']) { const a = await get4(p); const b = await get4(p); check(`${p} is read again after every save`, b.body.n === a.body.n + 1 && b.cache !== 'hit', JSON.stringify([a, b])); }
  s4.close();
}

const app2 = express();
app2.use('/api', responseCache({ pool, enabled: false }));
let n2 = 0;
app2.get('/api/thing', (_q, res) => { n2++; res.json({ n: n2 }); });
const s2 = app2.listen(0);
const p2 = s2.address().port;
await fetch(`http://127.0.0.1:${p2}/api/thing`);
await fetch(`http://127.0.0.1:${p2}/api/thing`);
check('disabled, every request reaches the route', n2 === 2, String(n2));
s2.close();

{
  cache.clear();
  stringified = 0;
  const w = await get('/api/wide');
  const want = Buffer.byteLength(JSON.stringify({ name: 'الرفاعة — Deira', n: w.body.n, z: 1 }), 'utf8');
  const a = cache.audit();
  check('a body outside Latin-1 is counted by its UTF-8 bytes, not by characters', w.cache === 'miss' && w.body.name === 'الرفاعة — Deira'
    && a.counted === want && a.actual === want && want > JSON.stringify({ name: 'الرفاعة — Deira', n: w.body.n, z: 1 }).length,
    JSON.stringify({ a, want }));
  check('…and a miss serialises the body once, not once to store and again to send', stringified === 1, `stringified ${stringified} times`);
  const h = await get('/api/wide');
  check('…and the stored bytes are what a hit sends', h.cache === 'hit' && h.body.name === 'الرفاعة — Deira' && h.body.z === 1);
}

server.close();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
