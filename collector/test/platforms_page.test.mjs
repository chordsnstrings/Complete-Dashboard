/* #platforms: every count carries the channel that filed it, every column ties
   to its total, and what a channel never files is not nought.
   ───────────────────────────────────────────────────────────────────────
   Rebuilt 2026-12-25 (the audit, Platforms 0 to 12). The defect that led the
   list: "Declined the offer · only Yango 212", where all 212 were Bolt's. The
   name came from the report in the table below it and the number from somewhere
   else. The fixture has the same shape: Bolt files 212 offers nobody took, and
   the driver report is Yango's alone.

   Proved by taking each part out and watching its check fail (2026-12-25):
     · FILES_REFUSALS = ['yango']            -> "Bolt’s row carries the 212"
     · notFiled() returning null             -> "Yango never says who cancelled"
     · `hidden` always false                 -> "a withheld amount says so"
     · the total's completed read from K     -> "the total is the sum of the rows"
     · the HOTEL names taken out             -> "one vocabulary of car types"
     · whyLow's driver share weighed apart   -> "and names who to speak to"
     · oneState always false                 -> "one word for all is one line" */
import express from 'express';
import { launchChromium } from './browser.mjs';

let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? (pass++, console.log(`  ✓ ${n}`)) : (fail++, console.log(`  ✗ ${n} ${x}`)); };
const { app: mockApp } = await import('../mockapi.mjs');

const PLAT = [
  { label: 'uber', platform: null, n: 20823, revenue: 1206072.88, priced_n: 19291, priced_km: 270000, avg_km: 14.2, revenue_per_trip: 62.52, revenue_per_km: 4.46 },
  { label: 'bolt', platform: null, n: 1035, revenue: 31168.4, priced_n: 519, priced_km: 6100, avg_km: 12, revenue_per_trip: 60.05, revenue_per_km: 5.08 },
  { label: 'hotel', platform: null, n: 946, revenue: 96614, priced_n: 939, priced_km: 19600, avg_km: 20.1, revenue_per_trip: 102.89, revenue_per_km: 4.91 },
  { label: 'yango', platform: null, n: 102, revenue: 5220, priced_n: 102, priced_km: 1030, avg_km: 13.7, revenue_per_trip: 51.18, revenue_per_km: 5.06 }];
const K = (over) => ({ completed_trips: 0, bookable_trips: 0, completion_pct: null, cancelled_by_rider: 0, cancelled_by_driver: 0, declined_offers: 0,
  cancelled_unsaid: 0, other_outcome: 0, no_outcome: 0, ...over });
const PER = {
  uber: K({ trips: 20823, completed_trips: 18820, bookable_trips: 20823, completion_pct: '90.4', cancelled_by_rider: 1830, cancelled_by_driver: 171, other_outcome: 2, drivers: 103 }),
  bolt: K({ trips: 1035, completed_trips: 510, bookable_trips: 1035, completion_pct: '49.3', cancelled_by_rider: 271, cancelled_by_driver: 42, declined_offers: 212, drivers: 88 }),
  hotel: K({ trips: 946, completed_trips: 941, bookable_trips: 946, completion_pct: '99.5', other_outcome: 5, drivers: 33 }),
  yango: K({ trips: 102, completed_trips: 76, bookable_trips: 102, completion_pct: '74.5', cancelled_unsaid: 26, drivers: 8 }) };
/* The whole fleet's answer, one booking ahead of the channels': the four were
   read a moment earlier, which is what production does. */
const ALL = K({ trips: 22907, completed_trips: 20348, bookable_trips: 22907, completion_pct: '88.8', cancelled_by_rider: 2101, cancelled_by_driver: 213,
  declined_offers: 212, cancelled_unsaid: 26, other_outcome: 7, avg_km: '14.50', revenue_per_km: '4.51', telematics_journeys: 21354 });
const held = (platform, fleet_id, bookings, w, over = {}) => ({ platform, fleet_id, bookings, rows_seen: platform === 'fms' ? 199594 : bookings, window_bookings: w,
  earliest: '2025-04-05T00:00:00Z', latest: '2026-12-25T09:00:00Z', windowed: true, collection_status: 'ok', collection_error: null, collection_at: '2026-12-25T10:01:00Z', ...over });
const PLATFORMS = [held('uber', 'ecosine', 280584, 14600), held('uber', 'egari', 119163, 6223), held('bolt', 'ecosine', 37135, 700, { collection_status: 'partial' }),
  held('bolt', 'egari', 14660, 335), held('hotel', 'ecosine', 4377, 946), held('yango', 'ecosine', 2450, 102), held('fms', 'ecosine', 0, 0)];
const drv = (i, offered, accepted, completed, over = {}) => ({ platform: 'yango', driver_ext_id: `yan-${i}`, driver_name: `Test Driver ${i}`, period_start: '2026-12-14',
  period_end: '2026-12-20', offered, accepted, completed, cancelled_driver: 0, cancelled_client: 0, hours: 40, gross: null, cash_pct: null, commission_cost: null,
  accept_pct: offered ? (accepted / offered) * 100 : null, complete_pct: accepted ? (completed / accepted) * 100 : null, state: 'active', ...over });
const TYPES = [['uber: Electric', 8588, 460000, 8000], ['hotel: drop_off', 525, 44000, 522], ['hotel: pick_and_drop', 405, 48000, 401], ['hotel: hourly', 16, 4614, 16],
  ['yango: comfort', 102, 5220, 102], ['bolt: Bolt', 853, 24000, 425], ['bolt: Comfort', 116, 4610, 65]]
  .map(([label, n, revenue, priced_n]) => ({ label, platform: label.split(':')[0], n, revenue, priced_n, avg_km: 13, revenue_per_trip: +(revenue / priced_n).toFixed(2) }));

/* withheld: a role that may read the counts and not the amounts gets nulls and
   the priced counts (api/access/manifest.json, class REV). */
let withheld = false, states = 'active';
const hide = (rows) => (withheld ? rows.map((r) => ({ ...r, revenue: null, revenue_per_trip: null, revenue_per_km: null })) : rows);
const app = express();
app.get('/api/mix', (req, r) => r.json(req.query.by === 'platform' ? hide(PLAT) : req.query.by === 'product' ? hide(TYPES)
  : hide([{ label: 'ecosine', n: 15983, revenue: 935000, priced_n: 14500, revenue_per_trip: 64.48 }, { label: 'egari', n: 6923, revenue: 404075.28, priced_n: 6351, revenue_per_trip: 63.62 }])));
app.get('/api/kpis', (req, r) => r.json(PER[req.query.platform] || ALL));
app.get('/api/platforms', (_, r) => r.json(PLATFORMS));
app.get('/api/funnel/drivers', (_, r) => r.json({ rows: [drv(1, 12, 11, 6), drv(2, 9, 8, 4, { state: states === 'active' ? 'active' : 'suspended' }), drv(3, 0, 0, 0, { hours: 77.3 })],
  total: 3, shown: 3, truncated: false }));
app.use(express.static('api/public'));
app.use(mockApp);
const server = app.listen(0);
const base = `http://127.0.0.1:${server.address().port}`;
const browser = await launchChromium();
const errors = [];
const open = async (hash, width = 1440) => {
  const ctx = await browser.newContext({ viewport: { width, height: 1000 }, reducedMotion: 'reduce', serviceWorkers: 'block' });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(String(e.message).slice(0, 160)));
  await page.goto(`${base}/?ui=desktop#${hash}?days=30`, { waitUntil: 'load' });
  await page.waitForFunction(() => { const v = document.querySelector('#view'); return v?.querySelector('.kpis, .glance') && !/Loading/.test(v.textContent) && v.querySelector('table'); }, null, { timeout: 30000 });
  await page.waitForTimeout(500);
  return { ctx, page };
};
/* A table as {head, rows, foot} of plain text. `dash` cells keep their reason. */
const table = (page, key) => page.evaluate((k) => {
  const t = document.querySelector(`[data-panel="${k}"] table`); if (!t) return null;
  const cell = (c) => { const v = c.querySelector('.cardval') || c; const off = v.querySelector('.ent-off'); return off ? `${v.textContent.trim()}|${off.title}` : v.textContent.trim().replace(/\s+/g, ' '); };
  const line = (tr) => [...tr.cells].map(cell);
  return { head: [...t.tHead.rows[0].cells].map((c) => c.textContent.trim().replace(/[↑↓\s]+$/, '')), rows: [...t.tBodies[0].rows].map(line), foot: t.tFoot ? line(t.tFoot.rows[0]) : null };
}, key);
const text = (page, sel) => page.evaluate((s) => (document.querySelector(s)?.textContent || '').replace(/\s+/g, ' '), sel);
const n = (s) => Number(String(s).replace(/[^0-9.]/g, ''));

console.log('\nthe channels side by side');
{
  const { ctx, page } = await open('platforms');
  const claim = await text(page, '#view .vdct');
  check('the first line answers the question: who brings the work and the money', /Uber brought 90\.9% of bookings and AED 1,206,072\.88 of Gross Revenue/.test(claim), claim.slice(0, 200));
  check('…and which channel does not finish what it takes', /Bolt completed fewer than half of its bookings/.test(claim), claim.slice(0, 260));
  const t = await table(page, 'plat-table');
  check('bookings, completion and money are columns of one table', JSON.stringify(t.head) === JSON.stringify(['Channel', 'Bookings', 'Share', 'Trips Completed', 'Completion Rate',
    'Gross Revenue', 'Revenue per Trip', 'Average trip distance (km)', 'Revenue per km']), JSON.stringify(t.head));
  const col = (i) => t.rows.reduce((a, r) => a + n(r[i]), 0);
  check('the total is the sum of the rows above it, for every column that adds', n(t.foot[1]) === col(1) && n(t.foot[3]) === col(3)
    && Math.abs(n(t.foot[5]) - col(5)) < 0.005 && n(t.foot[3]) === 20347, JSON.stringify(t.foot));
  const tiles = await page.evaluate(() => Object.fromEntries([...document.querySelectorAll('#view .cband .kpi')].map((k) => [k.querySelector('.l')?.textContent.trim(), k.textContent.replace(/\s+/g, ' ')])));
  check('the tile and the total are one figure', Object.values(tiles).some((x) => /AED 1,339,075\.28/.test(x)) && /1,339,075\.28/.test(t.foot[5]), JSON.stringify(tiles));
  check('five tiles, one row', Object.keys(tiles).length === 5, JSON.stringify(Object.keys(tiles)));
  const why = await text(page, '[data-panel="plat-done"]');
  check('a channel below the rest says where its bookings went', /525 of 1,035 bookings did not become a trip: 271 cancelled by the rider, 212 offers the driver did not take and 42 cancelled by the driver after accepting/.test(why), why.slice(0, 600));
  check('…and names who to speak to', /go through the 254 with the 88 drivers who had Bolt bookings/.test(why), why.slice(0, 800));
  check('…and a channel above the rest is not explained', !/Why Uber|Why Hotel/.test(why));
  const e = await table(page, 'plat-ends');
  const row = (l) => e.rows.find((r) => r[0] === l) || [];
  const at = (l, c) => row(l)[e.head.indexOf(c)] || '';
  check('Yango never says who cancelled: its rider and driver cells are not nought', /^—\|Yango files/.test(at('Cancelled by rider', 'Yango')) && /^—\|/.test(at('Cancelled by driver', 'Yango'))
    && /^26/.test(at('Cancelled, reason not given', 'Yango')), JSON.stringify(row('Cancelled by rider')));
  check('Uber and the hotel file no refused offer: not nought either', /^—\|Uber does not file/.test(at('Offer not taken', 'Uber')) && /^—\|the hotel channel/.test(at('Offer not taken', 'Hotel'))
    && /^212/.test(at('Offer not taken', 'Bolt')), JSON.stringify(row('Offer not taken')));
  check('each channel’s outcomes add up to its bookings', e.head.slice(1).every((h, i) => e.rows.reduce((a, r) => a + (n(String(r[i + 1]).split(/[ |]/)[0]) || 0), 0) === n(e.foot[i + 1])), JSON.stringify([e.rows, e.foot]));
  const fl = await text(page, '[data-panel="plat-fleet"]');
  check('the fleets by name, with their money', /Ecosine/.test(fl) && !/ecosine/.test(fl) && /AED 935,000\.00/.test(fl), fl.slice(0, 300));
  const abs = await text(page, '#view .absband');
  check('"all collecting" says it is about the channels, and where the rest is', /All collecting/.test(abs) && /Bolt in part/.test(abs) && /Collection health/.test(abs), abs.slice(0, 400));
  const h = await page.evaluate(() => { const d = document.querySelector('[data-panel="plat-held"] details'); return d ? { open: d.open, head: [...d.querySelectorAll('th')].map((x) => x.textContent.trim()), text: d.textContent } : null; });
  check('what is held is folded, and has no column that repeats another', h && !h.open && !h.head.some((x) => /Rows stored/.test(x)) && /199,594 tracker journeys, not bookings/.test(h.text), JSON.stringify(h?.head));
  await ctx.close();
}

console.log('\nan amount withheld is not a fare nobody filed');
{
  withheld = true;
  const { ctx, page } = await open('platforms');
  const all = await text(page, '#view');
  check('a withheld amount says so', /amounts are not shown to your role/.test(all) && !/no booking of this channel carries a fare|no booking in these dates carries a fare/.test(all), all.slice(0, 500));
  withheld = false;
  await ctx.close();
}

console.log('\nthe offers, a row per channel');
{
  const { ctx, page } = await open('platforms/funnel');
  const t = await table(page, 'funnel-channels');
  const of = (p) => t.rows.find((r) => r[0] === p) || [];
  check('Bolt’s row carries the 212, and Yango’s never does', /^212$/.test(of('Bolt')[3]) && !of('Yango').some((c) => /212/.test(c)), JSON.stringify(t.rows));
  check('Bolt says why there is no rate', /files the offers not taken, and not how many it made/.test(of('Bolt')[4]), of('Bolt')[4]);
  check('Yango: 21 offers, 19 accepted, 2 not taken, 90.5%', of('Yango').slice(1, 5).join() === '21,19,2,90.5%', of('Yango').join());
  check('…from a named report with its dates', /Yango’s driver report, 14 Dec( 2026)? to 20 Dec( 2026)?/.test(of('Yango')[5]), of('Yango')[5]);
  check('Uber and the hotel are rows, "not filed"', /Not filed/.test(of('Uber')[5]) && /Not filed/.test(of('Hotel')[5]));
  const d = await table(page, 'funnel-drivers');
  check('one word for all is one line, not a column', !d.head.includes('State') && /All 3 drivers are active on Yango/.test(await text(page, '[data-panel="funnel-drivers"]')), JSON.stringify(d.head));
  check('the hours say whose hours', d.head.includes('Online Hours'));
  check('the three columns the report never fills are not drawn', !d.head.some((x) => /Gross|Cash|Commission/.test(x)), JSON.stringify(d.head));
  await ctx.close();
  states = 'mixed';
  const two = await open('platforms/funnel');
  check('two different words are a column', (await table(two.page, 'funnel-drivers')).head.includes('State'));
  states = 'active';
  await two.ctx.close();
}

console.log('\nthe car types');
{
  const { ctx, page } = await open('platforms/tiers');
  const t = await table(page, 'tiers-asked');
  const names = t.rows.map((r) => r[0]);
  check('one vocabulary of car types', ['Hotel · Drop-off', 'Hotel · Pick-up and drop-off', 'Hotel · By the hour', 'Yango · Comfort', 'Bolt · Standard', 'Bolt · Comfort'].every((x) => names.includes(x)), JSON.stringify(names));
  check('…with the money each brought', t.head.includes('Gross Revenue') && t.head.includes('Revenue per Trip') && /AED 460,000\.00/.test(t.rows[0].join()), JSON.stringify([t.head, t.rows[0]]));
  const all = await text(page, '#view');
  check('no car "falls short": it is a spread', !/shortfall|[Bb]ehind/.test(all), (all.match(/.{40}(shortfall|[Bb]ehind).{40}/) || [''])[0]);
  const tabs = await page.evaluate(() => [...document.querySelectorAll('#view .tabs a, #viewShow a')].map((x) => x.textContent.trim()));
  check('the tabs are named for what they show', ['Share of work', 'Car types', 'Offers accepted'].every((x) => tabs.some((y) => y.includes(x))), JSON.stringify(tabs));
  await ctx.close();
}
for (const tab of ['platforms', 'platforms/tiers', 'platforms/funnel']) {
  const { ctx, page } = await open(tab, 390);
  const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  check(`${tab} at 390: nothing scrolls sideways`, over <= 0, String(over));
  await ctx.close();
}
check('nothing thrown', errors.length === 0, errors.join(' | '));
await browser.close(); server.close();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
