/* #feeds in a real browser, against the mock.
   ─────────────────────────────────────────────────────────────────────────
   test/vehicle_feeds.test.mjs proves what the route decides. This proves the
   page says it: that the tab is in the Fleet section, that the count at the
   top is the route's count, that each feed cell is a chip in the product's own
   verdict colours WITH its word, that a red cell prints the route's reason,
   and that plates, drivers and phone numbers are links a person can use.

   The Classic screen was removed (2026-12-25), so this file reads the Arkiv
   page — the only one a browser can reach now. It used to open ?skin=classic,
   where a feed state was a toned chip (.pill.ok on --good, .pill.bad on
   --critical). Under the page contract a feed state is an outline chip and
   "not receiving" says so in the negative token (--sem-neg) as text — never
   a fill, never colour alone (api/public/feeds.js feedCell, cabChip; the
   Arkiv side is also held in test/arkiv_fleet.test.mjs #feeds). The colour
   checks below assert that, and nothing else about them changed.

   The mock's rows are synthetic (Q-prefixed plates, test names, +999
   numbers). reducedMotion because the headline tiles count up over 620 ms
   and a tile read mid-animation carries a number that was never in the data
   — see "EVERY HEADLINE NUMBER COUNTS UP" in docs/COVERAGE.md. */
import { launchChromium } from './browser.mjs';
import { app } from '../mockapi.mjs';

let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? (pass++, console.log(`  ✓ ${n}`)) : (fail++, console.log(`  ✗ ${n} ${x}`)); };

const srv = app.listen(0);
await new Promise((r) => srv.once('listening', r));
const base = `http://127.0.0.1:${srv.address().port}`;
const browser = await launchChromium();
const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce' });
const page = await ctx.newPage();
const errs = [];
page.on('pageerror', (e) => errs.push(String(e).slice(0, 200)));
await page.goto(`${base}/#feeds`, { waitUntil: 'networkidle' });
await page.waitForSelector('[data-panel="feeds"] table', { timeout: 20000 });

console.log('\nwhere it lives');
check('the page renders without an error', errs.length === 0, errs.join(' | '));
const strip = await page.$$eval('#sectabs .tabs a', (as) => as.map((a) => ({
  text: a.textContent.trim(), on: a.classList.contains('on'), href: a.getAttribute('href') })));
const me = strip.find((a) => /Seat sensor & FMS/.test(a.text));
check('it is a tab in the Fleet section, beside the other Fleet pages',
  !!me && strip.some((a) => /Vehicles/.test(a.text)) && strip.some((a) => /Live fleet/.test(a.text)),
  JSON.stringify(strip.map((a) => a.text)));
check('…and it is the one lit', !!me?.on && me.href === '#feeds', JSON.stringify(me));
const rail = await page.$eval('#nav a.on', (a) => a.getAttribute('aria-label')).catch(() => null);
check('the rail lights Fleet', rail === 'Fleet', String(rail));
/* Asserted as PRESENT-AND-HIDDEN, not as "not visible": the three controls
   exist in index.html on every page, so a missing element must fail here
   rather than pass — the negative-only form of this check passed against a
   data.js with no 'feeds' entry at all. */
const controls = await page.evaluate(() => ['#fRange', '#fPlatform', '#fFleet'].map((s) => {
  const e = document.querySelector(s);
  return { s, exists: !!e, display: e ? getComputedStyle(e).display : null };
}));
check('no date, platform or fleet control sits above a page they would not govern',
  controls.every((c) => c.exists && c.display === 'none'), JSON.stringify(controls));

console.log('\nthe count at the top');
const tile = (k) => page.$eval(`[data-kpi="${k}"] .n`, (e) => e.textContent.trim()).catch(() => null);
check('seat sensor: 2 receiving, 4 not', (await tile('seat-yes')) === '2' && (await tile('seat-no')) === '4',
  `${await tile('seat-yes')} / ${await tile('seat-no')}`);
check('FMS seat sensor: 3 receiving, 3 not', (await tile('fms-seat-yes')) === '3' && (await tile('fms-seat-no')) === '3',
  `${await tile('fms-seat-yes')} / ${await tile('fms-seat-no')}`);
check('FMS data: 2 receiving, 4 not', (await tile('fms-yes')) === '2' && (await tile('fms-no')) === '4',
  `${await tile('fms-yes')} / ${await tile('fms-no')}`);
check('receiving no data at all, whether CABMAN or FMS: 2', (await tile('none-no')) === '2', String(await tile('none-no')));
const noneSub = await page.$eval('[data-kpi="none-no"] .s', (e) => e.textContent).catch(() => '');
check('…with the fleets and how many never sent anything', /1 never sent anything/.test(noneSub), noneSub);
const seatNoSub = await page.$eval('[data-kpi="seat-no"] .s', (e) => e.textContent).catch(() => '');
check('the CABMAN count says how many of its reds are the missing CABMAN account',
  /2 of them on Egari, which has no CABMAN account/.test(seatNoSub), seatNoSub);

console.log('\nthe table');
/* A chip is "neg" when it wears the negative token, "pos" the positive —
   receiving is green and not receiving red (the operator's ask for this page,
   restored on the new look 2026-12-25: "new look green for positive"). */
const rows = await page.$$eval('[data-panel="feeds"] tbody tr', (trs) => trs.map((tr) => {
  const td = [...tr.querySelectorAll('td')];
  const neg = (c) => /--sem-neg/.test(c?.querySelector('.pill')?.getAttribute('style') || '');
  const pos = (c) => /--sem-pos/.test(c?.querySelector('.pill')?.getAttribute('style') || '');
  return {
    text: td.map((c) => c.innerText.replace(/\s+/g, ' ').trim()),
    /* The plate alone: since 2026-10-06 the cell also says "no data at all"
       or "no data ever" under it, for a car no feed reaches. */
    plate: (td[0]?.innerText || '').split('\n')[0].trim(),
    mark: (td[0]?.innerText || '').split('\n').slice(1).join(' ').trim(),
    plateHref: td[0]?.querySelector('a')?.getAttribute('href') || null,
    seat: td[2]?.querySelector('.pill')?.className || '',
    fmsSeat: td[3]?.querySelector('.pill')?.className || '',
    fms: td[4]?.querySelector('.pill')?.className || '',
    neg: [neg(td[2]), neg(td[3]), neg(td[4])],
    pos: [pos(td[2]), pos(td[3]), pos(td[4])],
    drivers: [...(td[5]?.querySelectorAll('a') || [])].map((a) => a.getAttribute('href')),
    tel: [...(td[6]?.querySelectorAll('a[href^="tel:"]') || [])].map((a) => a.getAttribute('href')),
  };
}));
const by = (plate) => rows.find((r) => r.plate === plate);
check('one row per car, every car the route returned', rows.length === 6, String(rows.length));
check('the columns are the ones asked for',
  JSON.stringify(await page.$$eval('[data-panel="feeds"] thead th', (th) => th.map((t) => t.textContent.replace(/[↑↓]/g, '').trim())))
  === '["Vehicle","Fleet","Seat sensor — CABMAN","Seat sensor — FMS","FMS data","Driver","Phone"]');
/* FMS and CABMAN are two separate seat-sensor providers (the operator,
   2026-09-23): each gets its own column, and every feed cell names where its
   reading came from. */
check('every seat-sensor and FMS cell names its provider',
  rows.every((r) => /from CABMAN DT/.test(r.text[2]) && /from FMS \(InfoTrack\), seat count/.test(r.text[3])
    && /from FMS \(InfoTrack\), live/.test(r.text[4])), JSON.stringify(rows.map((r) => r.text.slice(2, 5))));
{
  const r = by('Q10001');
  check('receiving is an outline chip in the positive colour (green), in no negative colour, AND says "receiving"',
    [r?.seat, r?.fmsSeat, r?.fms].every((c) => c === 'pill') && r.neg.every((x) => !x) && r.pos.every(Boolean)
    && /^receiving/i.test(r.text[2]) && /^receiving/i.test(r.text[3]) && /^receiving/i.test(r.text[4]),
    JSON.stringify(r));
  check('…with when it was last received',
    /last reading/.test(r?.text[2]) && /last reading/.test(r?.text[3]) && /last reading/.test(r?.text[4]));
  check('the plate opens the vehicle page', /^#vehicle\/Q10001(\?|$)/.test(r?.plateHref || ''), String(r?.plateHref));
  check('the driver opens the driver page', /^#driver\/drv-5(\?|$)/.test(r?.drivers?.[0] || ''), JSON.stringify(r?.drivers));
  check('the phone is a number a handset will dial', r?.tel?.[0] === 'tel:+9995550101', JSON.stringify(r?.tel));
  check('…and the driver cell says the name came from Uber’s assignment',
    /Test Driver Alpha/.test(r?.text[5]) && /assigned to this car in Uber/.test(r?.text[5]), r?.text[5]);
}
{
  const r = by('Q10003');
  check('not receiving is in the negative colour AND says "not receiving"',
    r?.neg.every(Boolean) && r.pos.every((x) => !x)
    && /not receiving/i.test(r.text[2]) && /not receiving/i.test(r.text[3]) && /not receiving/i.test(r.text[4]),
    JSON.stringify(r));
  check('…and why, where the time cannot say it', /no CABMAN seat-sensor reading on record for this car/.test(r?.text[2])
    && /no FMS seat-count reading on record for this car/.test(r?.text[3]), JSON.stringify(r?.text.slice(2, 4)));
  check('a car nobody is known to drive says so in both driver columns',
    /no driver known/.test(r?.text[5]) && /no driver known/.test(r?.text[6]), JSON.stringify(r?.text));
}
{
  const r = by('Q20001');
  check('an Egari car is red on CABMAN with the true reason: CABMAN, not the seat sensor',
    r?.neg[0] && /no CABMAN account for Egari/.test(r?.text[2])
    && !/no seat-sensor account/.test(r?.text[2]), r?.text[2]);
  check('…while its FMS seat sensor, which Egari does have, is receiving on its own readings, in no negative colour',
    !r?.neg[1] && r?.pos[1] && !r?.pos[0] && /^receiving/i.test(r?.text[3]), r?.text[3]);
  check('…and nothing in that cell reads as a fault in the car', !/device|broken|fault/i.test(r?.text[2] || ''));
  check('two assigned drivers are both named and both openable', r?.drivers?.length === 2, JSON.stringify(r?.drivers));
  check('…each phone told apart by its owner\u2019s name, and the missing one said to be missing',
    /Test Driver Echo: \+9995550201/.test(r?.text[6])
    && /Test Driver Foxtrot: no phone on file/.test(r?.text[6]), r?.text[6]);
}
{
  const r = by('Q10002');
  check('a silent feed shows when it was last heard from', /last reading/.test(r?.text[2]), r?.text[2]);
  check('a custody driver says which day they drove it', /drove it most on/.test(r?.text[5]), r?.text[5]);
}
check('the cars missing a feed come first, as the route ordered them',
  rows[0]?.plate === 'Q10003' && rows[rows.length - 1]?.plate === 'Q10001',
  rows.map((r) => r.plate).join(','));
/* The operator, 2026-10-06: "it should also show a number of vehicle which
   is not receiving any data whether fms or cabman" — "put it in both". */
check('a car no feed reaches says so under its plate: "no data ever" if it never sent anything, else "no data at all"',
  by('Q10003')?.mark === 'no data ever' && by('Q10002')?.mark === 'no data at all'
  && rows.filter((r) => r.mark).length === 2, rows.map((r) => `${r.plate}:${r.mark}`).join(','));

console.log('\nthe colours are the product’s verdict colours');
/* Resolved through a probe, so the comparison is between the colours a reader
   sees and not between two spellings of one token. */
const colours = await page.evaluate(() => {
  const root = getComputedStyle(document.documentElement);
  const probe = document.createElement('span');
  document.body.append(probe);
  const resolve = (v) => { probe.style.color = v; return getComputedStyle(probe).color; };
  const chips = [...document.querySelectorAll('[data-panel="feeds"] tbody .pill')];
  const ok = chips.find((c) => c.textContent.trim() === 'receiving');
  const bad = chips.find((c) => c.textContent.trim() === 'not receiving');
  return {
    ok: ok && getComputedStyle(ok).color, bad: bad && getComputedStyle(bad).color,
    neg: resolve(root.getPropertyValue('--sem-neg').trim()),
    pos: resolve(root.getPropertyValue('--sem-pos').trim()),
  };
});
check('"not receiving" is --sem-neg', !!colours.bad && colours.bad === colours.neg, JSON.stringify(colours));
check('"receiving" is --sem-pos, green, as the operator asked', !!colours.ok && colours.ok === colours.pos && colours.ok !== colours.neg, JSON.stringify(colours));

console.log('\nthe rules, one line each');
/* textContent, not innerText: on the Arkiv page the rules line is folded
   (data-fx="fold") behind the page's note toggle, and folded is not absent —
   innerText skips what is not displayed. */
const body = await page.evaluate(() => document.getElementById('view').textContent);
for (const [k, re] of [
  ['active on Uber', /Active on Uber: Uber’s own vehicle list marks the car ACTIVE/],
  ['the CABMAN seat-sensor source', /Seat sensor — CABMAN: CABMAN DT's seat sensor, sampled every 5 minutes\. It holds an account for Ecosine only\./],
  ['the FMS seat-sensor source', /Seat sensor — FMS: the seat count FMS reports live \(every 2 minutes\) or on each trip \(every 30 minutes\), whichever is newer, for Ecosine and Egari\./],
  ['FMS', /FMS data: InfoTrack's live telematics, with an account for Ecosine and Egari\./],
  ['the window', /Receiving: a reading in the last 24 hours\./],
  ['the matching', /Matched by: the plate/],
  ['the driver and phone', /Driver: whoever Uber assigns to the car/],
]) check(`states ${k}`, re.test(body));
/* Those lines ARE the page's provenance. The shell stamps a count of
   bookings under any page without one; only the CABMAN table reads bookings,
   and its own line says so. */
check('and no generic bookings provenance is stamped under them',
  !/Built from/.test(body) && (await page.$$('#view .srcline')).length === 1, body.slice(-300));
check('the CABMAN table’s reading of bookings is named among them',
  /CABMAN table: CABMAN’s own readings for the cars on its list, held against the completed bookings on each car/.test(body));

/* ── the CABMAN table (2026-10-20) ─────────────────────────────────────────
   The mock runs the route's own cabmanSeat() over a synthetic week with one
   car per verdict (mockapi.mjs), so what this reads is what the route says. */
console.log('\nthe CABMAN table — the seat against the car’s movement and bookings');
const want = await (await fetch(`${base}/api/vehicles/feeds/cabman`)).json();
const cab = await page.evaluate(() => {
  const pn = document.querySelector('[data-panel="feeds-cabman"]');
  return {
    title: pn?.querySelector('.ph, h2, h3')?.textContent.trim() || '',
    heads: [...(pn?.querySelectorAll('thead th') || [])].map((t) => t.textContent.trim()),
    rows: [...(pn?.querySelectorAll('tbody tr') || [])].map((tr) => ({
      plate: tr.querySelector('td')?.textContent.trim().slice(0, 6),
      chips: [...tr.querySelectorAll('.pill')].map((x) => [x.textContent.trim(), x.getAttribute('style') || '']),
      text: tr.innerText,
    })),
    text: pn?.innerText || '',
  };
});
check('a panel of its own, under the table above, named for what it holds', /CABMAN — seat sensor and movement, last 7 days/.test(cab.title) || /CABMAN — seat sensor and movement, last 7 days/.test(cab.text),
  cab.title);
check('six columns: the car, its unit, its movement, its seat, the seat against bookings, and what it shows',
  JSON.stringify(cab.heads.map((h) => h.replace(/\s+/g, ' '))) === JSON.stringify(['Vehicle', 'CABMAN unit', 'Movement, 7 days', 'Seat sensor', 'Seat against bookings', 'What it shows']),
  JSON.stringify(cab.heads));
check('a row per car on CABMAN’s list, in the route’s order: the cars to look at first',
  JSON.stringify(cab.rows.map((x) => x.plate)) === JSON.stringify(want.rows.map((x) => x.plate)), JSON.stringify(cab.rows.map((x) => x.plate)));
const chipOf = (plate) => (cab.rows.find((x) => x.plate === plate)?.chips || []).map((c) => c[0]);
/* The CABMAN verdicts follow the same contract: a bad verdict is an outline
   chip in --sem-neg, a good one ("pad working", a unit "receiving") in
   --sem-pos (2026-12-25), a neutral one ("too few to judge") in neither. */
check('every verdict carries its word, and the bad ones the verdict red: unit silent, not moving with the car, reads nobody, misses passengers',
  chipOf('Q10006').includes('unit silent') && chipOf('Q20001').includes('not moving with the car')
  && chipOf('Q10002').includes('pad reads nobody') && chipOf('Q10003').includes('pad misses passengers')
  && chipOf('Q10001').includes('pad working')
  && cab.rows.find((x) => x.plate === 'Q10002').chips.some(([w, c]) => w === 'pad reads nobody' && /--sem-neg/.test(c))
  && cab.rows.find((x) => x.plate === 'Q10001').chips.some(([w, c]) => w === 'pad working' && !/--sem-neg/.test(c) && /--sem-pos/.test(c))
  && cab.rows.find((x) => x.plate === 'Q10001').chips.some(([w, c]) => w === 'receiving' && /--sem-pos/.test(c))
  && cab.rows.find((x) => x.plate === 'Q10005').chips.some(([w, c]) => w === 'too few to judge' && !/--sem-(pos|neg)/.test(c)),
  JSON.stringify(cab.rows.map((x) => [x.plate, x.chips])));
const rowOf = (plate) => cab.rows.find((x) => x.plate === plate)?.text || '';
check('a working pad: the seat occupied during 40 of 40 bookings, with the kilometres it drove and the share with a passenger',
  /occupied during 40 of 40 bookings \(100%\)/.test(rowOf('Q10001')) && /30 km/.test(rowOf('Q10001'))
  && /30 km with the seat occupied \(100% of km\)/.test(rowOf('Q10001')), rowOf('Q10001'));
check('a pad reading nobody says so in the route’s words', /never read occupied during any of 40 bookings — the pad is not reporting passengers/i.test(rowOf('Q10002')),
  rowOf('Q10002'));
check('a silent unit names its last reading and the bookings the car did without it',
  /not receiving/i.test(rowOf('Q10006')) && /last reading/.test(rowOf('Q10006')) && /while the car completed 5 bookings in the last 7 days/.test(rowOf('Q10006')),
  rowOf('Q10006'));
check('a unit that never moved says "did not move", not a distance', /did not move/.test(rowOf('Q20001')), rowOf('Q20001'));
check('under the table: the plates CABMAN stopped listing, counted, and whether any was ours',
  /Not in the table: 3 plates CABMAN has stopped listing/.test(cab.text) && /Not one of them ever had a booking with either fleet/.test(cab.text),
  cab.text.slice(-900));
check('and the rules it judges by: movement on CABMAN’s own readings, the trip flag no second witness, the booking span, the thresholds',
  /Movement: CABMAN’s own readings that carry a position, never another tracker’s/.test(cab.text) && /Engaged, is the same pad’s state/.test(cab.text)
  && /2 minutes before the booking was requested — never before the previous booking’s drop-off — to 2 minutes after drop-off/.test(cab.text)
  && /working at 80% or more/.test(cab.text) && /2 km and 10 minutes or more/.test(cab.text) && /covering 70% of it/.test(cab.text)
  && /its seat is judged from its start to its close — at least about 2 minutes a km/.test(cab.text) && /never judged for standing still/.test(cab.text) && /A day is 24 hours counted back from now/.test(cab.text),
  cab.text.slice(-900));
check('a unit that said nothing through its bookings is a red verdict of its own, not "nothing to check against"',
  chipOf('Q10009').includes('not reporting during bookings') && /4 bookings in 7 days and no seat reading fell inside any of them/.test(rowOf('Q10009')),
  rowOf('Q10009'));
check('the headline names both totals: the bookings completed and those with a seat reading inside',
  /of \d+ completed bookings, \d+ had a seat reading inside, and the seat read occupied during \d+ of those/.test(cab.text), cab.text.slice(0, 400));
check('still no page error with both tables drawn', errs.length === 0, errs.join(' | '));

await browser.close();
srv.close();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
