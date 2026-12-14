/* REACHING THE PER-CAR CHARGING — from the phone and from the pages a day
   starts on (CCD, 2026-12-14).
   ═══════════════════════════════════════════════════════════
   The operator asked how people would reach "charging sessions per car per
   day" once it was built, and chose: the phone's car screen, a phone screen
   for #charging (it showed "built for a bigger screen"), and shortcuts from
   the daily pages. What must hold, against the mock:
     · desktop #charging opens with a link down to the grid, and the link
       lands on it (both skins);
     · desktop Fleet activity (the redesign) carries yesterday's charging,
       the figures being the route's own for that one day, with a link on;
     · the car list (the redesign) carries each car's PowerDrive charges in
       the window — the count /api/charging/sessions gives that car, a dash
       with its reason for a car with none, never 0 — and the old skin's
       table is unchanged;
     · the PHONE build: #charging is a screen (yesterday and today so far,
       the cars charged, the cars that worked with no charge, the charges on
       no car), not the fallback; the car screen lists the car's days; Today
       and More link to it; the old skin's phone is unchanged.
   Synthetic plates and names only (mockapi.mjs). */
import { harness, settle } from './arkiv_pages.mjs';
import { launchChromium } from './browser.mjs';

const { check, start, open, done, errors } = harness('Reaching the per-car charging');
await start();

/* ── desktop ────────────────────────────────────────────────────────────── */
for (const skin of ['arkiv', 'classic']) {
  console.log(`\n#charging — the way down to the grid — ${skin}`);
  const { ctx, page } = await open(skin, 'charging');
  const link = await page.$('a[data-jump="charging-car-days"]');
  check('the page opens with a link to every car\'s charging, day by day', !!link
    && /Every car.s charging, day by day/.test(await link.textContent()));
  await link?.click();
  await page.waitForTimeout(900);
  const top = await page.evaluate(() => document.querySelector('[data-panel="charging-car-days"]')?.getBoundingClientRect().top);
  check('…and it lands on the grid', top != null && top >= -5 && top < 400, String(top));
  await ctx.close();
}
/* REVERSION (run 2026-12-14): the jump link's prepend removed -> both
   checks fail in both skins. */

{
  console.log('\nFleet activity — yesterday\'s charging (the redesign)');
  const { ctx, page, answer } = await open('arkiv', 'overview');
  await page.waitForSelector('[data-panel="ov-charging"] .kpi', { timeout: 20000 }).catch(() => {});
  const a = answer('/api/charging/car-days');
  const t = await page.evaluate(() => (document.querySelector('[data-panel="ov-charging"]')?.textContent || '').replace(/\s+/g, ' '));
  const go = await page.$eval('[data-panel="ov-charging"] a', (e) => e.getAttribute('href')).catch(() => null);
  check('the panel reads one day — yesterday — from the Charging page\'s own route', a && a.from === a.to && a.days.length === 1,
    JSON.stringify(a && [a.from, a.to]));
  check('…its figures are that answer\'s: cars charged, worked with no PowerDrive charge, charges on no car',
    a && new RegExp(`Cars charged, ${a.from}\\s*${a.totals.cars_charged}`).test(t)
    && new RegExp(`Worked, no PowerDrive charge\\s*${a.totals.cars_worked_never_charged}`).test(t)
    && new RegExp(`On no car\\s*${a.totals.off_car}`).test(t), t.slice(0, 500));
  check('…and it links to the grid', /^#charging(\?|$)/.test(go || ''), String(go));
  await ctx.close();
}
/* Found on production 2026-12-14, the day 61 wallets were confirmed: "On no
   car 15" said "6 by a customer linked to none of our drivers" — the other
   9 (1 no trip, 8 waiting to be put on cars) were not said. Every reason,
   each with its count, so they add up to the figure. */
{
  const { ctx, page } = await open('arkiv', 'overview', { fixtures: {
    '/api/charging/car-days': (_q, real) => ({ ...real, totals: { ...real.totals, off_car: 15, off_car_reasons: { no_link: 6, no_trip: 1, not_yet: 8 } } }) } });
  await page.waitForSelector('[data-panel="ov-charging"] .kpi', { timeout: 20000 }).catch(() => {});
  const t = await page.evaluate(() => (document.querySelector('[data-panel="ov-charging"]')?.textContent || '').replace(/\s+/g, ' '));
  check('…the charges on no car give every reason with its count, so they add up',
    /On no car\s*15\s*6 by a customer linked to none of our drivers, 1 by a driver who drove no car within 12 hours, 8 not yet worked out/.test(t), t.slice(-300));
  await ctx.close();
}

for (const skin of ['arkiv', 'classic']) {
  console.log(`\n#vehicles — PowerDrive charges per car — ${skin}`);
  const { ctx, page, answer } = await open(skin, 'vehicles');
  await page.waitForSelector('table th', { timeout: 20000 }).catch(() => {});
  const g = await page.evaluate(() => {
    /* The directory: the table with a Make & model column (the page has others with a Plate column). */
    const t = [...document.querySelectorAll('table')].find((x) => [...x.querySelectorAll('thead th')].some((h) => /^Make & model/i.test(h.textContent.trim())));
    if (!t) return null;
    const ths = [...t.querySelectorAll('thead th')].map((h) => h.textContent.trim());
    const at = ths.findIndex((h) => /PowerDrive charges/i.test(h));
    const rows = [...t.querySelectorAll('tbody tr')].map((tr) => {
      const td = tr.querySelectorAll('td');
      return { plate: td[0]?.textContent.trim(), cell: at < 0 ? null : td[at]?.textContent.trim(), title: at < 0 ? null : td[at]?.querySelector('[title]')?.getAttribute('title') || '' };
    });
    return { at, rows };
  });
  if (skin === 'classic') {
    check('the old skin\'s car list is unchanged: no charging column', g && g.at === -1, JSON.stringify(g?.at));
  } else {
    const s = answer('/api/charging/sessions');
    const by = new Map((s?.vehicles || []).map((v) => [v.plate, v.charges]));
    const charged = g?.rows.filter((r) => by.has(r.plate)) || [];
    const none = g?.rows.filter((r) => r.plate && !by.has(r.plate)) || [];
    check('a car PowerDrive charged shows its count in the window, as /api/charging/sessions gives it',
      g && g.at > 0 && charged.length > 0 && charged.every((r) => r.cell === String(by.get(r.plate))), JSON.stringify(charged.slice(0, 3)));
    check('…a car with none reads a dash with why — never 0', none.length > 0
      && none.every((r) => r.cell === '—' && /no PowerDrive charge put on this car/.test(r.title)), JSON.stringify(none.slice(0, 2)));
  }
  await ctx.close();
}
/* REVERSION (run 2026-12-14): the column rendering 0 for a car with none ->
   the dash check fails. */

/* ── the phone build ────────────────────────────────────────────────────── */
const { app } = await import('../mockapi.mjs');
const srv = app.listen(0);
await new Promise((r) => srv.once('listening', r));
const PB = `http://127.0.0.1:${srv.address().port}`;
const browser = await launchChromium();
const phone = async (route, skin = 'arkiv', override = null) => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true,
    serviceWorkers: 'block', reducedMotion: 'reduce', timezoneId: 'Asia/Dubai', locale: 'en-GB' });
  const page = await ctx.newPage();
  if (override) {
    await page.route((u) => new URL(u).pathname === '/api/charging/car-days', async (r) => {
      const real = await (await r.fetch()).json();
      await r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(override(real)) });
    });
  }
  page.on('pageerror', (e) => errors.push(`phone ${route}: ${String(e.message).slice(0, 200)}`));
  const answers = [];
  page.on('response', async (r) => {
    const u = new URL(r.url());
    if (u.pathname.startsWith('/api/')) { try { answers.push({ path: u.pathname, query: Object.fromEntries(u.searchParams), body: await r.json() }); } catch { /* not JSON */ } }
  });
  await page.goto(`${PB}/?ui=phone&skin=${skin}#${route}`, { waitUntil: 'domcontentloaded' });
  await settle(page);
  await page.waitForTimeout(1200);
  /* textContent: the phone sets section heads in capitals and folds long
     captions under ⓘ (m/focus-m.js) — in the page, one tap away. */
  const text = await page.evaluate(() => document.body.textContent.replace(/\s+/g, ' '));
  return { ctx, page, text, answers };
};

{
  console.log('\nphone — #charging is a screen');
  const { ctx, page, text, answers } = await phone('charging');
  const a = [...answers].reverse().find((x) => x.path === '/api/charging/car-days')?.body;
  const yday = a?.days?.[0];
  const cars = (a?.rows || []).filter((r) => r.day === yday);
  check('not "built for a bigger screen": the screen reads yesterday and today from the route', !/Built for a bigger screen/i.test(text)
    && a && a.days.length === 2, text.slice(0, 300));
  check('…yesterday first: how many cars charged, and each charged car a row that opens the car',
    new RegExp(`${cars.length} cars? charged at PowerDrive`).test(text)
    && (await page.$$eval('.m-row[href^="#vehicle/"]', (x) => x.length)) >= cars.length, text.slice(0, 400));
  check('…the cars that worked with no PowerDrive charge, and why one may be missing', /Worked, no PowerDrive charge/.test(text)
    && /charged elsewhere, or by a driver whose wallet is not linked/.test(text), text.slice(0, 600));
  await page.click('.m-seg button[data-id="today"]');
  await page.waitForTimeout(400);
  const t2 = await page.evaluate(() => document.body.textContent.replace(/\s+/g, ' '));
  check('…and today so far, one tap away', /Today so far — PowerDrive is read every three hours/.test(t2), t2.slice(0, 300));
  const w = await page.evaluate(() => document.documentElement.scrollWidth);
  check('…at 390px the screen does not slide sideways', w <= 391, String(w));
  const bar = await page.evaluate(() => document.querySelector('.ak-ctl-win')?.textContent || '');
  check('…and the bar names the window it reads — yesterday and today, not the month', /^Yesterday and today/.test(bar), bar);
  /* REVERSION (run 2026-12-14): PHONE_FIXED_WINDOW left out -> this check
     fails (the bar reads "This month"). */
  await ctx.close();
}
{
  const { ctx, text } = await phone('charging', 'arkiv', (real) => ({ ...real,
    off_car: real.off_car.map((o, i) => (i === 0 ? { ...o, charges: 15, no_link: 6, no_trip: 1, not_yet: 8 } : o)) }));
  check('phone: the charges on no car give every reason with its count, so they add up',
    /On no car\s*15\s*6 by unlinked customers, 1 by a driver with no trip, 8 not yet worked out/.test(text), text.slice(0, 700));
  await ctx.close();
}
/* REVERSION (run 2026-12-14): the reasons without not_yet -> both "add
   up" checks fail (8 charges unsaid). */
/* REVERSION (run 2026-12-14): `charging` left out of the screen table ->
   the first check fails (the fallback draws). */

{
  console.log('\nphone — the car screen lists its charging days');
  const { ctx, text, answers } = await phone('vehicle/L45235');
  const a = [...answers].reverse().find((x) => x.path === '/api/charging/car-days' && x.query.plate === 'L45235')?.body;
  check('the car screen asks for this car\'s days and lists them under Charging', a && /Charging/.test(text)
    && (!a.rows.length || /charges?/.test(text)) && (!a.worked_only.length || /no PowerDrive charge on record/.test(text)), text.slice(-600));
  await ctx.close();
}

{
  console.log('\nphone — Today and More lead to it (the redesign); the old skin is unchanged');
  const t = await phone('today');
  const a = [...t.answers].reverse().find((x) => x.path === '/api/charging/car-days')?.body;
  check('Today: a Charging row with yesterday\'s figures, opening the screen',
    a && new RegExp(`yesterday: ${a.totals.cars_charged} cars? charged, ${a.totals.cars_worked_never_charged} worked with no PowerDrive charge`).test(t.text)
    && (await t.page.$$eval('a.m-row[href^="#charging"]', (x) => x.length)) === 1, t.text.slice(-500));
  await t.ctx.close();
  const m = await phone('more');
  check('More: Charging under Operate', (await m.page.$$eval('a.m-row[href^="#charging"]', (x) => x.length)) === 1, m.text.slice(0, 400));
  await m.ctx.close();
  const c = await phone('today', 'classic');
  check('the old skin\'s phone Today has no new row, and asks nothing new', !(await c.page.$('a.m-row[href^="#charging"]'))
    && !c.answers.some((x) => x.path === '/api/charging/car-days'), '');
  await c.ctx.close();
}

await browser.close();
srv.close();
await done();
