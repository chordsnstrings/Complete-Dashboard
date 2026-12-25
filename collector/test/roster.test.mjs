/* The roster, and the three ways a state can describe somebody wrongly.
   ──────────────────────────────────────────────────────────────────────────
   Four providers each report a driver's standing in their own vocabulary and
   none of them knows what the others said. Folding them is useful and it is
   also the point at which this page could start telling an operator something
   untrue about a person's employment. Every assertion below is one of those:

     - a word we do not recognise quietly bucketed as "active";
     - "has not started yet" flattened together with "has been stopped";
     - somebody called idle who is not permitted to work at all;
     - a provider's HTML reaching the page as markup rather than as a sentence.

   Plus the finding the table exists for: a car attached to somebody who is not
   allowed to drive it. */
import { PGlite } from '@electric-sql/pglite';
import { launchChromium } from './browser.mjs';
import { applySchema } from './schema.mjs';
import express from 'express';
import { normaliseState, canEarn, cleanReason, stateRow, STATES } from '../src/roster.js';
import { rosterRoutes } from '../api/roster_routes.js';

let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? (pass++, console.log(`  ✓ ${n}`)) : (fail++, console.log(`  ✗ ${n} ${x}`)); };

/* ── the vocabulary ───────────────────────────────────────────────────── */
{
  check('Uber’s prefixed enum is unwrapped',
    normaliseState('ONBOARDING_STATUS_WAITLIST') === 'waitlist'
    && normaliseState('ONBOARDING_STATUS_ACTIVE') === 'active');
  check('Bolt’s bare words map', normaliseState('suspended') === 'suspended'
    && normaliseState('deactivated') === 'deactivated');
  check('a driver who is merely offline is still active — they may take work',
    normaliseState('offline') === 'active');
  // The whole finding lives in this distinction.
  check('waiting to start and having been stopped are different states',
    normaliseState('waitlist') !== normaliseState('suspended'));
  check('an unrecognised word becomes unknown rather than being guessed',
    normaliseState('on_order') === 'unknown' && normaliseState('vacation') === 'unknown');
  check('an empty state is unknown, not active', normaliseState('') === 'unknown'
    && normaliseState(null) === 'unknown' && normaliseState(undefined) === 'unknown');
  check('unknown carries no claim about whether they can earn',
    canEarn('unknown') === null, String(canEarn('unknown')));
  check('every state that can earn is exactly the ones that should',
    Object.entries(STATES).filter(([, v]) => v.can_earn === true).map(([k]) => k).join() === 'active');
}

/* ── a reason is a sentence, not markup ───────────────────────────────── */
{
  // This is the real shape: Uber's suspension text arrives as a styled block.
  const html = '<p style="color: #ffffff; text-align:center">You can no longer take trips '
    + 'because your <b>document</b> expired.</p>';
  const out = cleanReason(html);
  check('provider HTML is reduced to its sentence', out === 'You can no longer take trips because your document expired.', out);
  check('no tag survives', !/[<>]/.test(out || ''));
  check('entities are decoded', cleanReason('A &amp; B') === 'A & B');
  check('an empty reason stays null', cleanReason('') === null && cleanReason(null) === null
    && cleanReason('<p></p>') === null);
  check('a very long reason is bounded', (cleanReason('x'.repeat(900)) || '').length <= 400);
}

/* ── the row ──────────────────────────────────────────────────────────── */
{
  const r = stateRow({ platform: 'bolt', driverExtId: 'b1', fleetId: 'ecosine',
    name: '  Aliyan Khalil ', rawState: 'suspended', reason: '<p>Document expired</p>',
    plate: 'L100', score: '78', raw: { a: 1 } });
  check('the provider’s own word is kept beside the normalised one',
    r.state === 'suspended' && r.state_raw === 'suspended');
  check('the name is trimmed', r.full_name === 'Aliyan Khalil');
  check('a numeric score arriving as a string becomes a number', r.score === 78);
  check('can_earn is derived from the state, not asserted by the caller', r.can_earn === false);
  check('a non-numeric score is null rather than NaN',
    stateRow({ platform: 'x', driverExtId: '1', score: 'n/a' }).score === null);
  check('a raw payload is bounded so one provider cannot fill the table',
    (stateRow({ platform: 'x', driverExtId: '1', raw: { big: 'y'.repeat(50000) } }).raw || '').length <= 20000);
}

/* ── end to end ───────────────────────────────────────────────────────── */
const db = new PGlite();
const q = (t, p = []) => db.query(t, p).then((r) => r.rows);
await applySchema(db);

const put = (o) => q(
  `INSERT INTO driver_platform_state (platform,driver_ext_id,fleet_id,full_name,state,state_raw,
     state_reason,plate,score,can_earn,observed_at)
   VALUES ($1,$2,'ecosine',$3,$4,$5,$6,$7,$8,$9,now())`,
  [o.platform, o.id, o.name, o.state, o.raw ?? o.state, o.reason ?? null, o.plate ?? null,
   o.score ?? null, o.canEarn]);

// One person, two platform accounts, both active — and a doubled surname on one
// of them, which is how this fleet's data actually arrives.
await put({ platform: 'uber', id: 'u1', name: 'Asad Khan', state: 'active', canEarn: true, plate: 'L100' });
await put({ platform: 'bolt', id: 'b1', name: 'Asad Khan Khan', state: 'active', canEarn: true, plate: 'L100' });
// Active everywhere, took nothing this window.
await put({ platform: 'uber', id: 'u2', name: 'Idle Person', state: 'active', canEarn: true, plate: 'L101' });
// Waitlisted: has never driven, and must NOT be called idle.
await put({ platform: 'uber', id: 'u3', name: 'Waiting Person', state: 'waitlist',
  raw: 'ONBOARDING_STATUS_WAITLIST', canEarn: false });
// Suspended, still holding a car.
await put({ platform: 'bolt', id: 'b2', name: 'Stopped Person', state: 'suspended',
  reason: 'Document expired', plate: 'L102', score: 41, canEarn: false });
// A word we do not recognise.
await put({ platform: 'yango', id: 'y1', name: 'Mystery Person', state: 'unknown',
  raw: 'on_order', canEarn: null });

const trip = (name, day, price) => q(
  `INSERT INTO trip (platform,external_id,fleet_id,plate,driver_name,requested_at,status,price,distance_km)
   VALUES ('uber',$1,'ecosine','L100',$2,$3,'completed',$4,12)`,
  [`t-${name}-${day}-${Math.random()}`, name, `2026-08-${String(day).padStart(2, '0')}T10:00:00+04:00`, price]);
for (let i = 1; i <= 20; i++) await trip('Asad Khan', i, null);
// Idle Person drove months ago and not in the window.
await trip('Idle Person', 1, null);
await q(`UPDATE trip SET requested_at = '2026-05-01T10:00:00+04:00' WHERE driver_name = 'Idle Person'`);
// Stopped Person drove before being stopped.
for (let i = 1; i <= 4; i++) await trip('Stopped Person', i, null);
await q(`UPDATE trip SET requested_at = '2026-06-01T10:00:00+04:00' WHERE driver_name = 'Stopped Person'`);

/* Asad's Uber week as the statement files it: a fare line with its own
   components hanging beneath it, and the earnings the fleet was actually paid
   out of that same fare. None of his TRIPS carry a price — Uber's export has
   no fare column — which is the state that left this page's Fares column
   empty for 298 of 335 people on production. If the children were counted the
   fare would read 1,600; if the payout were added it would read 1,540. */
await q(`INSERT INTO driver_earnings_component
           (platform, driver_ext_id, fleet_id, period_start, period_end, category, parent, amount, currency, driver_name)
         VALUES ('uber','u1','ecosine','2026-08-10','2026-08-16','fare','your_earnings',900,'AED','Asad Khan'),
                ('uber','u1','ecosine','2026-08-10','2026-08-16','little_fare','fare',700,'AED','Asad Khan'),
                ('uber','u1','ecosine','2026-08-10','2026-08-16','your_earnings',NULL,640,'AED','Asad Khan'),
                ('uber','u1','ecosine','2026-08-10','2026-08-16','service_fee','your_earnings',-260,'AED','Asad Khan')`);

const app = express();
const wrap = (fn) => (req, res) => Promise.resolve(fn(req, res)).catch((e) => res.status(500).json({ error: String(e) }));
const range = (req) => [req.query.from || '2000-01-01', req.query.to || '2100-01-01',
  req.query.platform || null, req.query.fleet || null];
rosterRoutes(app, { q, wrap, range });
const server = app.listen(0);
const port = server.address().port;
const get = async (p) => (await fetch(`http://127.0.0.1:${port}${p}`)).json();

const d = await get('/api/roster?from=2026-08-01&to=2026-08-31');
const by = Object.fromEntries(d.people.map((p) => [p.name, p]));
const person = (frag) => d.people.find((p) => (p.name || '').includes(frag));

check('two platform accounts for one person fold into one row',
  d.people.filter((p) => (p.name || '').startsWith('Asad')).length === 1,
  JSON.stringify(d.people.map((p) => p.name)));
check('the fold says how many accounts it combined',
  person('Asad').accounts === 2, String(person('Asad')?.accounts));
check('a doubled surname does not create a second person',
  person('Asad').platforms.sort().join() === 'bolt,uber');
check('someone who drove in the window is working',
  person('Asad').category === 'working' && person('Asad').trips === 20,
  `${person('Asad')?.category} ${person('Asad')?.trips}`);

check('someone able to earn who took nothing this window is idle',
  by['Idle Person'].category === 'idle_this_window', by['Idle Person']?.category);
check('and their last trip is dated so a reader can judge how long',
  by['Idle Person'].days_since_last_trip > 0, String(by['Idle Person']?.days_since_last_trip));

// The distinction the whole table exists for.
check('somebody not permitted to work is NOT called idle',
  by['Waiting Person'].category === 'in_pipeline', by['Waiting Person']?.category);
check('a waitlisted driver with no trips is not called "never driven" either',
  by['Waiting Person'].category !== 'never_started');
check('the totals count the pipeline separately from the idle',
  d.totals.in_pipeline === 1 && d.totals.idle_this_window === 1,
  JSON.stringify(d.totals));
// A state nobody could classify asserts nothing about employment. Filing that
// person under "not yet able to earn" would be inventing a fact.
check('an unclassifiable standing is its own category, not the pipeline',
  by['Mystery Person'].category === 'unclassified' && d.totals.unclassified === 1,
  `${by['Mystery Person']?.category} / ${d.totals.unclassified}`);

check('a stopped driver is categorised as stopped',
  by['Stopped Person'].category === 'blocked', by['Stopped Person']?.category);

/* ── but a trip that HAPPENED outranks a claim about an account ───────────
   The rung above is right that our trip table may not cover somebody's
   platform. The reverse also happens, and did: two people carrying a rejected
   Yango application and a waitlisted Bolt one had 50 and 23 completed trips in
   the window, and were filed under "not yet able to earn" — which also made
   the page's "Drove in this window" tile read 89 where 91 people had trips. */
await put({ platform: 'yango', id: 'y9', name: 'Rejected But Driving', state: 'rejected',
  plate: 'L109', canEarn: false });
for (let i = 1; i <= 5; i++) await trip('Rejected But Driving', i, null);
{
  const d3 = await get('/api/roster?from=2026-08-01&to=2026-08-31');
  const b3 = Object.fromEntries(d3.people.map((p) => [p.name, p]));
  check('somebody a provider rejected who nonetheless drove is working, not pipeline',
    b3['Rejected But Driving'].category === 'working',
    `${b3['Rejected But Driving']?.category} with ${b3['Rejected But Driving']?.trips} trips`);
  check('and the working total equals the number of people with trips in the window',
    d3.totals.working === d3.people.filter((x) => (x.trips || 0) > 0).length,
    `${d3.totals.working} working vs ${d3.people.filter((x) => (x.trips || 0) > 0).length} with trips`);
  check('a waitlisted driver with no trips is still in the pipeline',
    b3['Waiting Person'].category === 'in_pipeline', b3['Waiting Person']?.category);
}

/* ── a provider's assertion outranks an inference from our own tables ─────
   Live, this reported `blocked: 0` on the same screen as "31 holding a vehicle
   while blocked": 31 suspended and deactivated Bolt drivers had a lifetime
   trip count of zero — not because they had never driven, but because the
   trip table holds no Bolt rows at all — and a zero lifetime was being read
   first, filing them as "still waiting to start". */
await put({ platform: 'bolt', id: 'b3', name: 'Suspended NoTrips', state: 'suspended',
  reason: 'Licence expired', plate: 'L103', canEarn: false });
await put({ platform: 'bolt', id: 'b4', name: 'Bolt Only Active', state: 'active',
  plate: 'L104', canEarn: true });
{
  const d2 = await get('/api/roster?from=2026-08-01&to=2026-08-31');
  const b = Object.fromEntries(d2.people.map((p) => [p.name, p]));
  check('a suspended driver we hold no trips for is stopped, not "waiting to start"',
    b['Suspended NoTrips'].category === 'blocked', b['Suspended NoTrips']?.category);
  check('and the blocked total agrees with the vehicles-held-while-blocked total',
    d2.totals.blocked >= d2.totals.holding_vehicle_while_blocked,
    `${d2.totals.blocked} blocked vs ${d2.totals.holding_vehicle_while_blocked} holding`);
  check('an active driver on a platform with no trip history is not called "never driven"',
    b['Bolt Only Active'].category === 'activity_unknown', b['Bolt Only Active']?.category);
  check('their lifetime output is marked unobserved rather than zero',
    b['Bolt Only Active'].activity_known === false);
  check('the response names which platforms have trip history at all',
    Array.isArray(d2.platforms_with_trips) && d2.platforms_with_trips.includes('uber')
    && !d2.platforms_with_trips.includes('bolt'), JSON.stringify(d2.platforms_with_trips));
  check('the caveat says bookings on the other platforms are not collected, not zero',
    /reads "bookings not collected", not zero/.test(d2.caveat), d2.caveat);
  check('a driver on a platform we DO collect is still judged normally',
    b['Idle Person'].category === 'idle_this_window');
}
check('a car attached to somebody who cannot drive it is flagged',
  by['Stopped Person'].holding_vehicle_while_blocked === true
  && d.totals.holding_vehicle_while_blocked === 1);
check('an active driver holding a car is not flagged',
  by['Idle Person'].holding_vehicle_while_blocked === false);
check('the reason the provider gave is carried through',
  /Document expired/.test(by['Stopped Person'].reason || ''));

check('a state nobody could classify makes no claim about earning',
  by['Mystery Person'].can_earn_anywhere === null || by['Mystery Person'].can_earn_anywhere === false,
  String(by['Mystery Person']?.can_earn_anywhere));
check('the response says accounts with one name are one person, so it can be checked',
  /accounts with the same name are counted as one person/.test(d.caveat), d.caveat);

const st = await get('/api/roster/states');
check('the provider’s own word is reported alongside the normalised one',
  st.by_state.some((r) => r.state_raw === 'ONBOARDING_STATUS_WAITLIST' && r.state === 'waitlist'),
  JSON.stringify(st.by_state));
// A provider that sends a word we cannot map is a mapping we could add; a
// provider that sends no state at all is nothing to map. Reported together,
// fourteen live Yango drivers looked like a classification failure when the
// endpoint simply does not return a status.
check('a word we could not map is listed as one',
  st.unrecognised_words.length === 1 && st.unrecognised_words[0].word === 'on_order',
  JSON.stringify(st.unrecognised_words));
check('a provider that sends no state at all is reported separately',
  Array.isArray(st.no_state_reported), JSON.stringify(st.no_state_reported));
check('how stale the roster is, is reported',
  st.oldest_observation != null && st.newest_observation != null);
check('a state row counts how many of its people hold a vehicle',
  st.by_state.every((r) => r.with_vehicle <= r.n));

/* Filtering by platform must narrow the roster, not silently ignore the filter. */
const uberOnly = await get('/api/roster?from=2026-08-01&to=2026-08-31&platform=uber');
check('a platform filter narrows the roster',
  uberOnly.people.length < d.people.length
  && uberOnly.people.every((p) => p.platforms.every((x) => x === 'uber')),
  `${uberOnly.people.length} vs ${d.people.length}`);

/* ── two columns that were structurally empty ──────────────────────────── */
const asad = d.people.find((x) => /Asad/.test(x.name || ''));
check('the roster found the person with two accounts', !!asad, String(d.people.length));

/* array_agg(DISTINCT <array>) builds a TWO-dimensional array, and subscripting
   one with a single index returns NULL in Postgres — not the first row, not an
   error. So this column was null for every person on the roster, on every
   window, and the page that returns it so a filtered view can say which fleet
   put a row there had nothing to say. 335 of 335 on production. */
check('the fleet a person actually worked for is reported',
  Array.isArray(asad?.fleets_worked) && asad.fleets_worked.includes('ecosine'),
  JSON.stringify(asad?.fleets_worked));
check('…and it is a list of fleets, not a list of lists',
  (asad?.fleets_worked || []).every((x) => typeof x === 'string'),
  JSON.stringify(asad?.fleets_worked));

/* The Fares column. None of his trips carries a price, and the statement says
   the fare was 900 — the assertions are on the arithmetic, because the two
   ways to get this wrong both produce a plausible number. */
check('none of this person’s trips reports a fare', asad?.revenue == null, String(asad?.revenue));
check('the statement’s fare line is read', Number(asad?.statement_fares) === 900,
  String(asad?.statement_fares));
check('…the components of the fare are not added to it',
  Number(asad?.statement_fares) !== 1600, String(asad?.statement_fares));
check('…and neither is the payout that came out of it',
  Number(asad?.statement_fares) !== 1540, String(asad?.statement_fares));
check('…and it is not folded into the trip revenue',
  asad?.revenue == null, String(asad?.revenue));
check('somebody with no statement has none of it',
  d.people.filter((x) => !/Asad/.test(x.name || '')).every((x) => !x.statement_fares),
  JSON.stringify(d.people.filter((x) => x.statement_fares).map((x) => x.name)));

/* ── zero where we looked, null where we could not ────────────────────────
   The `ever` CTE only produces a row for somebody who HAS a trip, so Trips
   ever, First drove and Last drove arrived null for everybody with none — and
   the page printed "—" for 75 people it had just labelled NEVER DRIVEN, on the
   strength of `lifetime === 0`. The category asserted the person had taken no
   trip; the column beside it said we did not know. */
const waiting = d.people.find((x) => /Waiting Person/.test(x.name || ''));
const mystery = d.people.find((x) => /Mystery Person/.test(x.name || ''));
check('somebody on a platform we DO collect, with no trip, reports zero',
  waiting && waiting.lifetime_trips === 0, JSON.stringify([waiting?.name, waiting?.lifetime_trips]));
check('…and the category that says so agrees with the column',
  waiting?.category === 'in_pipeline' || waiting?.category === 'never_started',
  String(waiting?.category));
/* And the other direction, which is the reason this is not simply
   `coalesce(count(*), 0)` in the SQL: Mystery Person is on Yango alone and
   this fixture holds no Yango trip, so "no trips" would be a claim about a
   feed we do not have rather than about the person. */
check('somebody whose only platform we collect nothing for stays unknown',
  mystery && mystery.lifetime_trips == null,
  JSON.stringify([mystery?.name, mystery?.platforms, mystery?.lifetime_trips]));
check('…and is categorised as unobserved rather than as never having driven',
  mystery?.category === 'activity_unknown' || mystery?.category === 'unclassified',
  String(mystery?.category));
/* ── "not yet" is a claim about somebody's first day ────────────────────
   in_pipeline means no platform this person holds permits work TODAY, which
   is a different sentence for somebody who has never driven than for somebody
   who has. On production 14 of the 20 people in that category had driven
   before — one of them 2,779 times, last on May 30 — under a pill reading
   "NOT YET ABLE TO EARN" and a tile reading "Still waiting to start". */
{
  /* The label function itself, run in a browser because roster.js imports
     modules that read `location` — the same reason test/query_params.test.mjs
     runs data.js there. Asserting the FUNCTION rather than the source text:
     a grep for "Cannot earn now" passes whether or not anything calls it. */
  const web = express();
  web.use(express.static('api/public'));
  const ws = web.listen(0);
  const browser = await launchChromium();
  const pg = await browser.newPage();
  await pg.goto(`http://127.0.0.1:${ws.address().port}/index.html`, { waitUntil: 'domcontentloaded' });
  const label = (row) => pg.evaluate(async (r) =>
    (await import('/roster.js')).categoryLabel(r), row);

  /* The words changed on 2026-12-25 (side stage: "Not yet able to earn" read
     as a promise of a first day), the distinction did not: "Onboarding" only
     where a platform says so AND they have never driven. */
  check('somebody a platform is still taking on, who has never driven, is onboarding',
    await label({ category: 'in_pipeline', lifetime_trips: 0, states: ['waitlist'] }) === 'Onboarding'
      && await label({ category: 'in_pipeline', lifetime_trips: 0, states: ['onboarding', 'rejected'] }) === 'Onboarding');
  const returning = await label({ category: 'in_pipeline', lifetime_trips: 2779, states: ['waitlist'] });
  check('…and somebody with 2,779 trips behind them is not',
    !/yet|onboarding/i.test(returning), returning);
  check('…they are described as not allowed to work, which is what the category means',
    returning === 'Not allowed to work', returning);
  check('…and nobody a platform refused is called onboarding',
    await label({ category: 'in_pipeline', lifetime_trips: 0, states: ['rejected'] }) === 'Not allowed to work');
  check('every other category is unchanged by the switch',
    await label({ category: 'never_started', lifetime_trips: 0 }) === 'Never driven'
    && await label({ category: 'working', lifetime_trips: 900 }) === 'Working'
    && await label({ category: 'blocked', lifetime_trips: 0 }) === 'Blocked');
  check('a category nobody defined falls back to its own name rather than blank',
    await label({ category: 'made_up', lifetime_trips: 0 }) === 'made_up');

  await browser.close();
  ws.close();
}

check('a person who HAS driven keeps their real count',
  (d.people.find((x) => /Asad/.test(x.name || '')) || {}).lifetime_trips === 20,
  String((d.people.find((x) => /Asad/.test(x.name || '')) || {}).lifetime_trips));

/* ── one pass over the window, still two answers ──────────────────────────
   The window used to be scanned twice: once unfiltered, to learn which fleets
   a person actually drove for, and once filtered, for their work. Over a
   365-day window that is the whole trip table twice and /api/roster answered
   in 25 seconds — a cost api/warm.js pays on a schedule whether anybody opens
   the page or not.

   The two now come off one scan, with the fleet filter moved onto the
   aggregates. Which means the filter has to stop reaching exactly where it
   stopped before: membership is decided over ALL of a person's rows, the work
   columns count only the rows the filter admits, and a person with no work for
   the filtered fleet must still read as zero trips rather than vanish. */
{
  await q(`INSERT INTO trip (platform,external_id,fleet_id,plate,driver_name,requested_at,status,price,distance_km)
           VALUES ('uber','t-two-fleet-1','egari','L200','Asad Khan','2026-08-05T10:00:00+04:00','completed',80,9),
                  ('uber','t-two-fleet-2','egari','L200','Asad Khan','2026-08-06T10:00:00+04:00','completed',60,7)`);
  const W2 = 'from=2026-08-01&to=2026-08-31';
  const all = await get(`/api/roster?${W2}`);
  const eco = await get(`/api/roster?${W2}&fleet=ecosine`);
  const ega = await get(`/api/roster?${W2}&fleet=egari`);
  const asad = (r) => (r.people || []).find((x) => /Asad/.test(x.name || ''));

  check('a person who drove for both fleets is listed under either',
    !!asad(eco) && !!asad(ega), JSON.stringify([!!asad(eco), !!asad(ega)]));
  check('…and both fleets are named on the row, whichever filter is on',
    ['ecosine', 'egari'].every((f) => (asad(ega)?.fleets_worked || []).includes(f)),
    JSON.stringify(asad(ega)?.fleets_worked));
  /* The whole point of the filter: 20 Ecosine trips and 2 Egari ones. */
  check('the work columns count only the filtered fleet',
    asad(eco)?.trips === 20 && asad(ega)?.trips === 2,
    JSON.stringify([asad(eco)?.trips, asad(ega)?.trips]));
  check('…and unfiltered counts both', asad(all)?.trips === 22, String(asad(all)?.trips));
  check('the money follows the same filter',
    asad(ega)?.revenue === 140 && asad(eco)?.revenue == null,
    JSON.stringify([asad(ega)?.revenue, asad(eco)?.revenue]));
  /* Somebody an Egari credential describes who took no work at all in the
     window: still a row, still zero, never a missing person — the state a LEFT
     JOIN used to produce and an aggregate FILTER has to reproduce. The fleet
     of last resort is what puts them on this list, which is the branch of the
     HAVING that reads fleets_worked IS NULL. */
  await q(`INSERT INTO driver_platform_state (platform,driver_ext_id,fleet_id,full_name,state,
             state_raw,can_earn,observed_at)
           VALUES ('uber','e9','egari','Egari Newcomer','active','active',true,now())`);
  const ega2 = await get(`/api/roster?${W2}&fleet=egari`);
  const newcomer = (ega2.people || []).find((x) => /Egari Newcomer/.test(x.name || ''));
  check('a person with no work at all is a row of zeros under their credential fleet',
    newcomer && newcomer.trips === 0 && newcomer.revenue == null
      && newcomer.fleets_worked == null,
    JSON.stringify(newcomer && [newcomer.trips, newcomer.revenue, newcomer.fleets_worked]));
  check('…and the response still says which claim put them there',
    /credential/.test(ega.fleet_basis || ''), String(ega.fleet_basis));
}

/* ── the population is the people, not the accounts ──────────────────────
   `s` was driver_platform_state alone and the whole query hangs off FROM s, so
   somebody who took bookings in the window but has no standing row on any
   platform was not on the roster at all.

   Measured on production over 2026-08-01..08-31: /api/kpis counted 119 drivers
   and this page listed 116, while /api/drivers/directory — whose population
   comes from trips — held 395 people against the roster's 338.

   Those three are not a rounding difference, and they are not a random three.
   Uber drops a driver from the supplier roster when the account is
   deactivated, so the credential feed goes quiet on exactly the people whose
   last week of work is worth reading — and the page built to find people who
   are not earning was blind to the one shape it most needed to show. */
console.log('\na driver with trips and no account is still on the roster');
{
  await trip('Ghost Driver', 12, 88);
  await trip('Ghost Driver', 13, 92);
  const r = await get('/api/roster?from=2026-08-01&to=2026-08-31');
  const ghost = (r.people || []).find((x) => /Ghost Driver/i.test(x.name || ''));
  check('somebody the providers no longer describe is not missing from the roster',
    !!ghost, JSON.stringify((r.people || []).map((x) => x.name).slice(0, 8)));
  check('…and their work is theirs, not zeros',
    ghost && ghost.trips === 2 && Number(ghost.revenue) === 180,
    JSON.stringify(ghost && [ghost.trips, ghost.revenue]));
  check('…while the account count stays a count of ACCOUNTS, which they have none of',
    ghost && ghost.accounts === 0, JSON.stringify(ghost && ghost.accounts));
  check('…and nothing is claimed about a state no platform reported',
    ghost && Array.isArray(ghost.states) && ghost.states.length === 0
      && ghost.can_earn_anywhere == null && ghost.stopped_everywhere == null,
    JSON.stringify(ghost && [ghost.states, ghost.can_earn_anywhere, ghost.stopped_everywhere]));
  /* And the person is not counted twice: somebody WITH an account who also
     drove must still be one row, or the fix trades a missing driver for a
     duplicated one. */
  const asad = (r.people || []).filter((x) => /Asad Khan/i.test(x.name || ''));
  check('a driver who has both an account and trips is still exactly one row',
    asad.length === 1, JSON.stringify(asad.map((x) => [x.name, x.accounts, x.trips])));
  check('…and still carries their account', asad[0]?.accounts >= 1,
    JSON.stringify(asad[0] && asad[0].accounts));
}

server.close();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
