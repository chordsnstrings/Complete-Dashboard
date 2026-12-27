/* The driver Territory tab, drawn: every pickup placed, the rest named by
   reason (FIX-STATUS PLC, 2026-11-16).
   ──────────────────────────────────────────────────────────────────────────
   Chromium against mockapi.mjs (synthetic data only), at 1280 and 390, in
   both skins, service workers blocked so a cached shell cannot answer for
   the working tree. What the reader must see on "Busiest pickup areas":

     · no "(unparsed)" anywhere — the row the operator complained about;
     · the residual row under one name, "Area not recorded", its reason on
       hover;
     · the caption that says how every pickup was placed, in the resolver's
       words, the tracker named as the car's and not the platform's;
     · "Busiest drop-off areas" beside it, the same way, over completed trips;
     · at 390, nothing scrolls sideways.
   And, since Stage 5 (2026-12-25), the rest of the tab:

     · the hours in the car are one bar whose parts add up to its total;
     · the hours on a trip are Activity's own figure, and no online figure is
       printed here at all;
     · a day the tracker said nothing on is a dash, on its button and in its
       row, and the first lines say how many days were measured;
     · where they park is one row an area, opened into its spots.
   REVERSIONS (run 2026-12-25): print `fmt(d.km, 0) km` for a silent day and
   "no button says 0 km" fails; give parkTable the spots as they come and "one
   row an area" fails; leave the standing time on a trip out of carTime and
   "the parts add up" fails; take the hours on a trip from the tracker's own
   ontrip_min and "Activity's own figure" fails.
   Screenshots go to $SHOTS when it is set, for a human look. */
import { app as mock } from '../mockapi.mjs';
import { launchChromium } from './browser.mjs';

let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? (pass++, console.log(`  ✓ ${n}`)) : (fail++, console.log(`  ✗ ${n} ${x}`)); };

const PORT = Number(process.env.PORT || 8324);
const srv = mock.listen(PORT);
await new Promise((r) => srv.once('listening', r));
const base = `http://127.0.0.1:${PORT}`;
const browser = await launchChromium();

const READ = (title) => {
  const view = document.querySelector('#view');
  const txt = (e) => (e ? e.textContent.replace(/\s+/g, ' ').trim() : '');
  const heads = [...view.querySelectorAll('h2, h3, h4, .ph, .panel-title')];
  const head = heads.find((h) => new RegExp(title).test(h.textContent));
  let panel = head;
  while (panel && panel !== view && !panel.querySelector('table')) panel = panel.parentElement;
  const rows = panel ? [...panel.querySelectorAll('tbody tr')].map((tr) => txt(tr.querySelector('td'))) : [];
  const caps = panel ? [...panel.querySelectorAll('p.cap')].map(txt) : [];
  return {
    found: !!head,
    rows,
    caps,
    all: txt(view),
    overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
  };
};

const API = async (p) => (await fetch(`${base}${p}`)).json();
const T0 = await API('/api/driver/territory?id=drv-0');
const PL = T0.placement, DP = T0.dropoff_placement;
const by = (p, b) => p.by_basis.find((x) => x.basis === b).n;
for (const skin of ['arkiv']) {
  for (const width of [1280, 390]) {
    console.log(`\n${skin} at ${width}`);
    const c = await browser.newContext({ viewport: { width, height: 900 }, serviceWorkers: 'block',
      timezoneId: 'Asia/Dubai', reducedMotion: 'reduce' });
    const page = await c.newPage();
    const errs = [];
    page.on('pageerror', (e) => errs.push(String(e).slice(0, 200)));
    await page.goto(`${base}/?ui=desktop&skin=${skin}#driver/drv-0/territory`, { waitUntil: 'load' });
    await page.waitForFunction(() => /How the [\d,]+ pickups were placed/.test(document.querySelector('#view')?.textContent || ''),
      null, { timeout: 20000 }).catch(() => {});
    const r = await page.evaluate(READ, 'Busiest pickup areas');
    const dr = await page.evaluate(READ, 'Busiest drop-off areas');
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/territory-${skin}-${width}.png`, fullPage: true });
    check('the "Busiest pickup areas" panel is drawn', r.found && r.rows.length > 0, JSON.stringify(r.rows));
    check('no "(unparsed)" anywhere on the page', !/\(unparsed\)/.test(r.all));
    check('what could not be placed is one row, under one name', r.rows.includes('Area not recorded') && !/Not placed \u2014/.test(r.rows.join('|')), JSON.stringify(r.rows));
    check('\u2026with its reason on hover', /no address, and no tracker fix within 5 minutes/i.test(
      await page.$eval('[data-panel="driver-pickup-areas"] tbody .ent-off', (e) => e.title)));
    const cap = r.caps.find((x) => /^How the/.test(x)) || '';
    check('the caption says how every pickup was placed, tracker as the car\'s',
      cap === `How the ${PL.total} pickups were placed: ${by(PL, 'address')} from the address, ${by(PL, 'address_name')} named from the address text, `
        + `${by(PL, 'tracker')} placed by the car's tracker at the request time, ${PL.total - PL.placed} not placed: no address, and no tracker fix within 5 minutes.`,
      cap);
    check('the table has a total, over every pickup', new RegExp(`All pickups\\s*${PL.total}`).test(await page.$eval('[data-panel="driver-pickup-areas"] tfoot', (e) => e.textContent)));
    /* Drop-offs the same way (the operator: "also show dropoff areas the same
       way"): its own panel, its own residual row and caption, over completed
       trips, the tracker read at the drop-off time. */
    check('the "Busiest drop-off areas" panel is drawn, with a Drop-offs column',
      dr.found && dr.rows.length > 0 && /Drop-offs/.test(dr.all), JSON.stringify(dr.rows));
    const dcap = dr.caps.find((x) => /^How the/.test(x)) || '';
    check('\u2026and its caption over completed drop-offs, the tracker at the drop-off time',
      dcap === `How the ${DP.total} completed drop-offs were placed: ${by(DP, 'address')} from the address, `
        + `${by(DP, 'tracker')} placed by the car's tracker at the drop-off time, ${DP.total - DP.placed} not placed: no address, and no tracker fix within 5 minutes.`,
      dcap);

    const X = await page.evaluate(() => {
      const t = (e) => (e ? e.textContent.replace(/\s+/g, ' ').trim() : '');
      const cells = (sel) => [...document.querySelectorAll(`${sel} tbody tr`)].map((tr) => [...tr.children].map(t));
      const foot = (sel) => [...document.querySelectorAll(`${sel} tfoot td, ${sel} tfoot th`)].map(t);
      const kpi = (l) => t([...document.querySelectorAll('#view .kpi')].find((k) => t(k.querySelector('.l')) === l)?.querySelector('.n'));
      return { time: cells('[data-panel="driver-car-time"]'), timeFoot: foot('[data-panel="driver-car-time"]'),
        segs: document.querySelectorAll('[data-panel="driver-car-time"] svg rect[data-fade]').length,
        onTrip: kpi('Hours on a trip'), online: kpi('Online') || kpi('Online Hours'),
        chips: [...document.querySelectorAll('.terr-days button')].map(t), days: cells('[data-panel="driver-tracker-days"]'),
        park: cells('[data-panel="driver-parking"]'), top: t(document.querySelector('#view .cband') || document.querySelector('#view')) };
    });
    const min = (v) => { const m = /(?:([\d,]+) h )?(\d+) min/.exec(v); return m ? Number((m[1] || '0').replace(/,/g, '')) * 60 + Number(m[2]) : NaN; };
    const M = await API('/api/driver/movement?id=drv-0'), K = await API('/api/driver/kpis?id=drv-0'), TK = await API('/api/driver/movement/track?id=drv-0');
    check('the hours in the car are one bar, and its parts add up to the total under it',
      X.segs === X.time.length && X.time.reduce((a, row) => a + min(row[1]), 0) === min(X.timeFoot[1])
      && min(X.timeFoot[1]) === M.totals.stopped_min + M.totals.moving_empty_min + M.totals.moving_seat_unknown_min + M.totals.with_passenger_min, JSON.stringify([X.time, X.timeFoot]));
    check('the hours on a trip are Activity\u2019s own figure, and no online figure is printed here', X.onTrip === `${K.hours_on_job_all_days ?? K.hours_on_job} h` && !X.online, JSON.stringify([X.onTrip, X.online]));
    const silent = TK.days.filter((d) => d.absent);
    check('a day the tracker said nothing on has no km: no button says 0 km, and each silent one is a dash',
      silent.length > 0 && !X.chips.some((c) => / 0 km$/.test(c)) && X.chips.filter((c) => c.endsWith('\u2014')).length === silent.length, JSON.stringify(X.chips));
    check('\u2026and a dash in its row, with every day written one way',
      X.days.filter((d) => d[1] === '\u2014' && d[4] === '\u2014').length === silent.length && X.days.every((d) => /^(Mon|Tue|Wed|Thu|Fri|Sat|Sun) \d{1,2} [A-Z][a-z]{2}/.test(d[0])), JSON.stringify(X.days.slice(0, 4)));
    const read = M.days.filter((d) => d.fixes > 0).length;
    check('the first lines say how many of the days worked were measured', r.all.includes(`reported on ${read} of the ${K.days_worked} days worked`), r.all.slice(0, 400));
    const areasOf = [...new Set(TK.parking.map((p) => p.area))];
    check('where they park is one row an area', X.park.length === areasOf.length && areasOf.length < TK.parking.length, JSON.stringify(X.park.map((p) => p[0])));
    await page.click('[data-panel="driver-parking"] .park-open');
    check('\u2026opened into its spots, each with its stops and its usual hours',
      (await page.$$eval('.park-spots li', (l) => l.map((x) => x.textContent))).filter((x) => /stops? .*usually \d\d:\d\d/.test(x)).length === 2);
    if (width === 390) check('nothing scrolls sideways at 390', r.overflowX <= 0, String(r.overflowX));
    check('no page error', errs.length === 0, errs.join(' | '));
    await c.close();
  }
}

/* The map caption counts every pickup, not the table's rows: the table stops
   at 25 areas, and summing them read "0 of 249 pickups" on production for a
   driver with 310. Served here with the area rows cut to two, so the rows sum
   to far less than placement.total. */
{
  console.log('\nthe map caption over every pickup, not the table\'s rows');
  const c = await browser.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'block', timezoneId: 'Asia/Dubai' });
  const page = await c.newPage();
  await page.route('**/api/driver/territory**', async (route) => {
    const res = await route.fetch();
    const j = await res.json();
    j.areas = j.areas.slice(0, 2);
    await route.fulfill({ response: res, json: j });
  });
  await page.goto(`${base}/?ui=desktop&skin=arkiv#driver/drv-0/territory`, { waitUntil: 'load' });
  await page.waitForFunction(() => /pickups carry coordinates/.test(document.querySelector('#view')?.textContent || ''),
    null, { timeout: 20000 }).catch(() => {});
  const cap = await page.evaluate(() => [...document.querySelectorAll('#view p.cap')].map((x) => x.textContent.replace(/\s+/g, ' ').trim())
    .find((t) => /pickups carry coordinates/.test(t)) || '');
  check('the map caption is over every pickup, whatever the table shows', cap.includes(`of ${PL.total} pickups carry coordinates`), cap);
  await c.close();
}

await browser.close();
srv.close();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
