/* "By the driver" was two different acts added together.
   ──────────────────────────────────────────────────────────────────────────
   A driver who accepts a job and then ends it has left a rider standing in the
   street. A driver who lets a broadcast offer go past has not — the offer went
   to several drivers at once and somebody else took it. The page counted both
   into one number, used that number as its sort key, and put it in a headline
   tile.

   That number is not comparable between two people, because BOLT FILES AN
   OFFER AS A ROW AND UBER DOES NOT. Uber's export contains dispatched trips;
   the offers that preceded them are not in it. Measured on production over
   2026 to date, from the endpoint's own output:

     "by the driver", fleet-wide            7,032
       offers declined or left unanswered   5,307   (every one of them Bolt)
       jobs accepted and then abandoned       566
       Uber driver_cancelled                1,159

   So three quarters of it was offers. The list was headed by a Bolt-only
   driver on 440 — 433 offers he did not take, 7 jobs he dropped — ranked above
   every Uber driver who abandoned a real dispatch. The rate said the same
   thing: median cancellation rate 64% across the 53 people who only work Bolt
   against 15% across the 68 who only work Uber, which is two companies writing
   their logs differently and not a four-fold difference in behaviour.

   The fixture below is built so the two orderings DISAGREE. If the split ever
   collapses back into one number, the assertions do not merely drift — the
   wrong person is at the top of the page. */
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { applySchema } from './schema.mjs';
import { mountAll } from './mount.mjs';

const db = new PGlite();
const q = (t, p = []) => db.query(t, p).then((r) => r.rows);
let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? (pass++, console.log(`  ✓ ${n}`)) : (fail++, console.log(`  ✗ ${n} ${x}`)); };

await applySchema(db);
await q(`INSERT INTO fleet (id, name) VALUES ('ecosine','Ecosine') ON CONFLICT DO NOTHING`);

let seq = 0;
const trip = (platform, drv, status, n = 1) => Promise.all(
  Array.from({ length: n }, () => q(
    `INSERT INTO trip (platform, external_id, fleet_id, plate, driver_ext_id, driver_name,
                       requested_at, ended_at, status, distance_km)
     VALUES ($1, $2, 'ecosine', $3, $4, $5, $6, $6, $7, 9)`,
    [platform, `t${++seq}`, `L-${drv}`, drv, `Driver ${drv}`,
     '2026-08-05T12:00:00+04:00', status])));

/* BOLTY works Bolt and refuses a great many offers. He drops 2 real jobs.
   Under the old single column he is the worst driver in the fleet at 42. */
await trip('bolt', 'boltyMcBolt', 'optional_ride_driver_did_not_respond', 25);
await trip('bolt', 'boltyMcBolt', 'driver_rejected', 12);
await trip('bolt', 'boltyMcBolt', 'offer_rejected', 3);
await trip('bolt', 'boltyMcBolt', 'driver_cancelled_after_accept', 2);
await trip('bolt', 'boltyMcBolt', 'finished', 40);

/* UBERT works Uber and drops 9 jobs riders were waiting for. Under the old
   column he is well below BOLTY; he is the one an operator should ring. */
await trip('uber', 'ubertUber', 'driver_cancelled', 9);
await trip('uber', 'ubertUber', 'rider_cancelled', 4);
await trip('uber', 'ubertUber', 'completed', 60);

/* YANNIS works Yango, which files the bare word `cancelled` and never says who
   did it, and the hotel channel, which files no cancellation of its own. He is
   here so the third bucket is exercised beside the split: "nobody said who"
   must stay exactly the channel that does not say, and must not quietly absorb
   a status that does. */
await trip('yango', 'yannisYango', 'cancelled', 5);
await trip('yango', 'yannisYango', 'complete', 20);
await trip('hotel', 'yannisYango', 'completed', 8);

/* A driver nobody cancelled on and who cancelled nothing: 30 completed Uber
   trips. Off the list, but his bookings belong under the fleet's rate — the
   page printed 11.5% of 22,107 over the listed drivers alone where the fleet's
   rate was 11.1% of 22,906 (2026-12-25). */
await trip('uber', 'quietQuiet', 'completed', 30);

const { server, get } = await mountAll(db);
const body = (await get('/api/cancellations?from=2026-08-01&to=2026-08-31')).body;
const row = (id) => body.rows.find((r) => r.driver_ext_id === id);
const bolty = row('boltyMcBolt'); const ubert = row('ubertUber');

/* ── the two acts are counted apart ─────────────────────────────────────── */
check('an offer declined and a job abandoned are separate numbers',
  bolty?.declined === 40 && bolty?.dropped === 2,
  JSON.stringify([bolty?.declined, bolty?.dropped]));
check('and their union is still what "by the driver" means, so the buckets add up',
  bolty.by_driver === bolty.declined + bolty.dropped
    && bolty.cancelled === bolty.by_driver + bolty.by_rider + bolty.unattributed,
  JSON.stringify([bolty.by_driver, bolty.cancelled]));

/* offer_rejected was not on the driver list at all and fell through to
   "nobody said who" — a status that names the actor in the word itself. */
check('offer_rejected is the driver declining, not an unattributable cancellation',
  bolty.unattributed === 0 && bolty.declined === 40, JSON.stringify(bolty.unattributed));

/* ── the ranking ────────────────────────────────────────────────────────── */
check('the driver who abandoned accepted jobs is listed above the one who refused offers',
  body.rows[0].driver_ext_id === 'ubertUber',
  body.rows.map((r) => `${r.driver_ext_id}:${r.dropped}/${r.declined}`).join(' '));
check('…even though the old single column would have put him second',
  ubert.by_driver < bolty.by_driver && ubert.dropped > bolty.dropped,
  `by_driver ${ubert.by_driver} vs ${bolty.by_driver}, dropped ${ubert.dropped} vs ${bolty.dropped}`);

/* ── a rate that can be compared between the two ────────────────────────── */
check('the comparable denominator excludes offers that never became a dispatch',
  bolty.accepted === bolty.bookings - bolty.declined && bolty.accepted === 42,
  `${bolty.accepted} of ${bolty.bookings}`);
check('and an Uber driver, who has no offer rows, keeps every booking in it',
  ubert.accepted === ubert.bookings && ubert.declined === 0, String(ubert.accepted));

/* ── a blank must say why it is blank ───────────────────────────────────── */
check('a driver on a channel that files offers is marked as such',
  bolty.on_offer_channel === true, String(bolty.on_offer_channel));
check('and one whose channels never file them is NOT, so a blank is not read as a clean record',
  ubert.on_offer_channel === false, String(ubert.on_offer_channel));

/* ── the totals a reader sees ───────────────────────────────────────────── */
check('the response totals both halves as well as the union',
  body.totals.dropped === 11 && body.totals.declined === 40
    && body.totals.by_driver === 51,
  JSON.stringify(body.totals));
check('and names which channels file an offer at all, rather than the page guessing',
  Array.isArray(body.offer_channels) && body.offer_channels.includes('bolt')
    && body.offer_channel_drivers === 1,
  JSON.stringify([body.offer_channels, body.offer_channel_drivers]));

/* ── the whole fleet under the rate, and the chips ────────────────────────
   Revert proofs (2026-12-25): `WHERE b.cancelled > 0` back in the SQL → the
   three checks on `all` and the group rate fail; the two chip clauses out of
   the route's `where` → both chip checks fail. */
{
  const A = body.all || {};
  const every = 40 + 2 + 40 + 9 + 4 + 60 + 5 + 20 + 8 + 30;
  check('`all` counts every driver with a booking, the one with no cancellation included',
    A.drivers === 4 && A.bookings === every && A.cancelled === body.totals.cancelled, JSON.stringify(A));
  check('…who is not on the list', !body.rows.some((r) => r.driver_ext_id === 'quietQuiet'));
  check('the driver cancellation rate: cancelled after accepting over accepted, one decimal',
    A.accepted === every - 40 && A.dropped === 11 && A.rate_pct === Math.round((11 / (every - 40)) * 1000) / 10, JSON.stringify(A));
  const kp = (await get('/api/kpis?from=2026-08-01&to=2026-08-31')).body;
  const k = kp.kpis || kp;
  check('the cancellation rate is the one /api/kpis prints', Number(k.cancel_pct) === A.cancel_pct, `${k.cancel_pct} vs ${A.cancel_pct}`);
  const off = body.off_offer_channel || {}, on = body.on_offer_channel || {};
  check('the two groups divide by every driver in them, and add up to the fleet',
    off.accepted === 9 + 4 + 60 + 5 + 20 + 8 + 30 && on.accepted === 42 && off.accepted + on.accepted === A.accepted
      && off.rate_pct === Math.round((9 / off.accepted) * 1000) / 10, JSON.stringify([on, off]));
  const y = (await get('/api/cancellations?from=2026-08-01&to=2026-08-31&platform=yango')).body;
  check('the platform chip narrows the rows, the totals and the fleet figures',
    y.totals.cancelled === 5 && y.rows.length === 1 && y.all.bookings === 25 && y.platform === 'yango', JSON.stringify([y.totals, y.all]));
  /* Review of 2026-12-25: five cancellations, none with a party named, and the
     route answered rate_pct 0, which the page printed as "0.0%". */
  check('…with every cancellation unattributed, the driver cancellation rate is null, never 0%',
    y.totals.unattributed === y.totals.cancelled && y.all.rate_pct === null && y.off_offer_channel.rate_pct === null && y.all.cancel_pct === 20, JSON.stringify(y.all));
  const e = (await get('/api/cancellations?from=2026-08-01&to=2026-08-31&fleet=egari')).body;
  check('and so does the fleet chip: no booking in that fleet is nothing to divide by, not 0%',
    e.rows.length === 0 && e.all.bookings === 0 && e.all.rate_pct === null && e.all.cancel_pct === null, JSON.stringify(e.all));
}

/* ── the page must not put them back together ───────────────────────────── */
{
  const page = readFileSync('api/public/cancellations.js', 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  check('the table has a column for each act, not one for their sum',
    /key: 'dropped'/.test(page) && /key: 'declined'/.test(page)
      && !/key: 'by_driver'/.test(page));
  check('the headline tiles are split the same way',
    /label: NAME\.dropped, value: fmt\(t\.dropped\)/.test(page) && /label: NAME\.declined, value: fmt\(t\.declined\)/.test(page)
      && !/label: 'By the driver'/.test(page));
  /* The tile and the column must carry the SAME words. They did not for one
     render — the header was shortened to fit a 1440px table and the tile above
     it still read "Turned down an offer", so the page named one quantity two
     ways a few centimetres apart. */
  const tile = (page.match(/\{ label: ([\w.]+), value: fmt\(t\.declined\)/) || [])[1];
  const col = (page.match(/\{ label: ([\w.]+), key: 'declined'/) || [])[1];
  check('and the tile and the column call it the same thing', tile === col && !!tile,
    `tile "${tile}" vs column "${col}"`);
  /* The cell text is deliberately terse — it is in every row of a ten-column
     table — so the assertion is that the cell BRANCHES on whether the driver is
     even on an offer-filing channel and carries a reason, not that it contains
     one particular sentence. An em-dash here would let a reader conclude that a
     named Uber driver refused nothing, which is a claim the data cannot make. */
  check('an absent offer count renders a reason rather than an em-dash',
    /on_offer_channel/.test(page) && /n\/a: no Bolt</.test(page)
      && /title="Only Bolt reports the offers/.test(page));
  /* A client-side defaultSort RE-SORTS the rows the server ordered, so the two
     have to name the same column or the SQL ORDER BY does nothing to what a
     reader sees. This shipped mismatched for one render: the endpoint ordered
     by dropped and the table re-sorted by cancelled, header marker and all. */
  const sql = readFileSync('api/cancellation_sql.js', 'utf8');
  const orderBy = (sql.match(/ORDER BY b\.(\w+) DESC/) || [])[1];
  const sortKey = (page.match(/defaultSort: \{ key: '(\w+)'/) || [])[1];
  check('the table opens on the same column the endpoint ordered by',
    orderBy === 'dropped' && sortKey === orderBy, `SQL ${orderBy} vs page ${sortKey}`);
}

/* ── the third bucket stays the channel that really cannot say ──────────── */
{
  const y = row('yannisYango');
  check('Yango\'s bare "cancelled" is still unattributable, not folded into either half',
    y.unattributed === 5 && y.dropped === 0 && y.declined === 0 && y.by_driver === 0,
    JSON.stringify([y.unattributed, y.dropped, y.declined]));
  check('and the reason names Yango, not every channel the driver works',
    (y.unattributed_platforms || []).join() === 'yango',
    JSON.stringify(y.unattributed_platforms));
  check('a driver on no offer-filing channel is marked so even when other channels are mixed in',
    y.on_offer_channel === false && (y.platforms || []).length === 2,
    JSON.stringify([y.on_offer_channel, y.platforms]));
  check('their accepted count is every booking, there being no offer rows to remove',
    y.accepted === y.bookings && y.bookings === 33, `${y.accepted} of ${y.bookings}`);
  /* The whole page must still balance once a third channel is in it. */
  const t = body.totals;
  check('fleet-wide, the two halves and the two other buckets account for every cancellation',
    t.dropped + t.declined + t.by_rider + t.unattributed === t.cancelled
      && t.dropped + t.declined === t.by_driver,
    JSON.stringify(t));
}

/* ── an "absent" sentence must be true at any fill level ─────────────────
   ui.js prints a column's `absent` sentence in TWO situations: when the column
   is entirely empty, and — with "n of N rows carry one" in front of it — when
   fewer than a quarter of the rows have a value. A sentence written for the
   first case is false in the second. Production rendered

     Nobody said who — 2 of 102 rows carry one;
     Every cancellation in this window came from a channel that names who did it.

   directly under a tile reading 6. Phrased as what a BLANK is rather than as
   how many there are, the sentence holds either way. Asserted for this page
   only: the product has 67 more of these and most are written the first way,
   which is a sweep of its own and not this change. */
{
  const page = readFileSync('api/public/cancellations.js', 'utf8');
  const sentences = [...page.matchAll(/absent: '([^']+)'/g)].map((m) => m[1]);
  check('this page declares an absent sentence for every column that can be blank',
    sentences.length === 3, String(sentences.length));
  const universal = sentences.filter((x) => !/^A blank here is/.test(x));
  check('and each says what a blank MEANS, not that there are none',
    universal.length === 0, universal.join(' | '));
}

server.close();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
