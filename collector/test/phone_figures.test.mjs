/* A FIGURE ON THE PHONE IS THE DESKTOP PAGE'S OWN FIGURE.
   ─────────────────────────────────────────────────────────────────────────
   The audit of 2026-12-24 found the two builds giving two answers to one
   question on the same morning: the phone's Money led with "Net earnings
   AED 951,000" (kpis.accounted, some platforms before their commission and
   Uber after it) where the desktop's Income Statement said Net Revenue; a
   driver's card said "Cash on hand: not reported" where his Money tab said
   AED 9,568.99; the Drivers list ranked by a figure no desktop page prints;
   the settlements screen led with the smallest payment of the day.

   Here both builds are opened over ONE set of answers: every read is answered
   once and then replayed to whoever asks again, so a figure can only agree if
   both pages read the same address for the same dates and do the same sum. A
   screen that reads another address, or adds up for itself, comes out
   different (the practice data has a different number behind each address).

   PROVED by taking the change out: with any other figure behind Net Revenue on
   Today's month card that line fails, and with the last single settlement back
   at the top of Settlements received (AED 2,490.95 for AED 113,670.61) that
   one does. */
import { launchChromium } from './browser.mjs';
import { app } from '../mockapi.mjs';

let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? (pass++, console.log(`  \u2713 ${n}`)) : (fail++, console.log(`  \u2717 ${n} ${String(x).slice(0, 500)}`)); };

const srv = app.listen(0); await new Promise((r) => srv.once('listening', r));
const base = `http://127.0.0.1:${srv.address().port}`;
const browser = await launchChromium();

/* One answer an address, for both builds. */
const answers = new Map();
const shell = async (ui) => {
  const ctx = await browser.newContext(ui === 'phone'
    ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'block', reducedMotion: 'reduce' }
    : { viewport: { width: 1500, height: 1000 }, serviceWorkers: 'block', reducedMotion: 'reduce' });
  await ctx.route('**/api/**', async (route) => {
    const u = new URL(route.request().url());
    if (route.request().method() !== 'GET' || !u.pathname.startsWith('/api/')) return route.continue();
    u.searchParams.delete('_'); u.searchParams.sort();
    const k = u.pathname + u.search;
    if (!answers.has(k)) answers.set(k, (async () => { const r = await fetch(base + k);
      return { status: r.status, contentType: r.headers.get('content-type') || 'application/json', body: Buffer.from(await r.arrayBuffer()) }; })());
    return route.fulfill(await answers.get(k));
  });
  const page = await ctx.newPage();
  page.errs = [];
  page.on('pageerror', (e) => page.errs.push(e.message));
  let open = 0, last = Date.now();
  page.on('request', () => { open += 1; last = Date.now(); });
  const done = () => { open -= 1; last = Date.now(); };
  page.on('requestfinished', done); page.on('requestfailed', done);
  await page.goto(`${base}/?ui=${ui}`, { waitUntil: 'load' });
  page.show = async (hash) => {
    await page.evaluate((h) => { location.hash = h; }, `#${hash}`);
    const t = Date.now(); last = Date.now();
    while (Date.now() - t < 20000 && (open > 0 || Date.now() - last < 500)) await page.waitForTimeout(50);
    await page.waitForFunction(() => !document.querySelector('.m-deck .m-skel, .m-deck .skel, #view .skel'), null, { timeout: 12000 }).catch(() => {});
  };
  return page;
};
const phone = await shell('phone');
const desk = await shell('desktop');

/* The value a tile prints under its name, on either build. */
const tile = (page, label) => page.evaluate((want) => {
  const root = document.querySelector('.m-deck') || document.querySelector('#view') || document.body;
  for (const t of root.querySelectorAll('.m-stat, .kpi, .tn-f, .tp-strip *')) {
    const parts = t.innerText.split('\n').map((s) => s.trim()).filter(Boolean);
    const i = parts.findIndex((s) => s.toLowerCase() === want.toLowerCase());
    if (i >= 0 && parts[i + 1]) return parts[i + 1];
  }
  return null;
}, label);
/* The row of a phone list, and the cell of a desktop table, by the name in it. */
const phoneRow = (page, name) => page.evaluate((want) => {
  const r = [...document.querySelectorAll('.m-deck .m-row')].find((x) => x.querySelector('.k b')?.textContent.trim().startsWith(want));
  return r ? { value: r.querySelector('.v b')?.textContent.trim() || r.querySelector('.v')?.textContent.trim(), note: r.querySelector('.v span')?.textContent.trim() || '', sub: r.querySelector('.k span')?.textContent.trim() || '' } : null;
}, name);
const cell = (page, panel, name, col) => page.evaluate(([p, want, c]) => {
  for (const t of document.querySelectorAll(p ? `[data-panel="${p}"] table` : 'table')) {
    const heads = [...(t.tHead?.rows[0]?.cells || [])].map((h) => h.innerText.replace(/[\u2191\u2193]/g, '').trim());
    const i = heads.findIndex((h) => h.toLowerCase().startsWith(c.toLowerCase()));
    const tr = [...t.tBodies].flatMap((b) => [...b.rows]).find((r) => [...r.cells].some((x) => x.innerText.replace(/\s+/g, ' ').trim().includes(want)));
    if (i >= 0 && tr) return tr.cells[i]?.innerText.replace(/\s+/g, ' ').trim() ?? null;
  }
  return null;
}, [panel, name, col]);
const num = (s) => { const m = String(s ?? '').replace(/\u2212/g, '-').match(/-?[\d,]+(\.\d+)?/); return m ? Number(m[0].replace(/,/g, '')) : null; };
const same = (what, p, d) => check(`${what}: ${p}`, num(p) != null && num(p) === num(d), `the desktop says ${d}`);
const text = (page) => page.evaluate(() => (document.querySelector('.m-deck') || document.querySelector('#view')).innerText);

console.log('\nToday and Money');
{
  await phone.show('today'); await desk.show('target');
  same('Today, Gross Revenue (est.) = #target', await tile(phone, 'Gross Revenue (est.)'), await tile(desk, 'Gross Revenue today (est.)'));
  /* The pace rises with the clock (a day's target over its minutes), and the two
     shells are read one after the other: on a busy machine a second or two lay
     between them and the same sum read AED 1.04 apart. A minute of the day's
     target is some AED 40; a wrong figure is not that close. */
  {
    const p = await tile(phone, 'Below target pace by') || await tile(phone, 'Above target pace by');
    const d = await tile(desk, 'Against target pace');
    check(`Today, against target pace = #target: ${p}`, num(p) != null && num(d) != null && Math.abs(Math.abs(num(p)) - Math.abs(num(d))) <= 40, `the desktop says ${d}`);
  }
  const net = await tile(phone, 'Net Revenue');
  const gross = await tile(phone, 'Gross Revenue');
  const dayText = await text(phone);
  await phone.show('money'); await desk.show('income');
  const m = await text(phone);
  const dn = await tile(desk, 'Net Revenue'), dg = await tile(desk, 'Gross Revenue');
  check(`Money leads with the Income Statement\u2019s Net Revenue: ${dn}`, m.slice(0, 700).includes(dn) && /Net Revenue/.test(m.slice(0, 700)), m.slice(0, 300));
  same('Today\u2019s month card, Net Revenue = #income', net, dn);
  same('\u2026and Gross Revenue = #income', gross, dg);
  check('neither says "Net earnings"', !/net earnings/i.test(m) && !/net earnings/i.test(dayText));
  await desk.show('where');
  const cash = await tile(desk, 'Cash held by Drivers');
  check(`Money, Cash held by Drivers = #where: ${cash}`, m.includes(String(cash).replace(/^at (most|least) /, '')), (m.match(/Cash held by Drivers[\s\S]{0,60}/) || [''])[0]);
}

console.log('\nDrivers and Cars');
{
  await phone.show('people'); await desk.show('drivers');
  const names = await phone.$$eval('.m-deck .m-row .k b', (bs) => bs.slice(0, 4).map((b) => b.textContent.trim()));
  for (const name of names.slice(0, 3)) {
    await phone.show('people');
    same(`Drivers, Gross Revenue of ${name.split(' ')[0]} = #drivers`, (await phoneRow(phone, name))?.value, await cell(desk, 'drivers-list', name, 'Gross Revenue'));
  }
  await phone.click('.m-seg button[data-id="net"]').catch(() => {});
  await phone.waitForTimeout(200);
  same('\u2026and Net Revenue', (await phoneRow(phone, names[0]))?.value, await cell(desk, 'drivers-list', names[0], 'Net Revenue (AED)'));
  await phone.show('fleet'); await desk.show('vehicles');
  const plates = await phone.$$eval('.m-deck .m-row .k b', (bs) => bs.slice(0, 3).map((b) => b.textContent.trim()));
  for (const plate of plates) same(`Cars, Gross Revenue of ${plate} = #vehicles`, (await phoneRow(phone, plate))?.value, await cell(desk, 'veh-list', plate, 'Gross Revenue'));
  await phone.show(`vehicle/${plates[0]}`);
  same(`the car\u2019s card, Gross Revenue = #vehicles`, await tile(phone, 'Gross Revenue'), await cell(desk, 'veh-list', plates[0], 'Gross Revenue'));
  same('\u2026Net Revenue', await tile(phone, 'Net Revenue'), await cell(desk, 'veh-list', plates[0], 'Net Revenue'));
  same('\u2026and Charging cost', await tile(phone, 'Charging cost'), await cell(desk, 'veh-list', plates[0], 'Charging cost'));
}

console.log('\nOne driver, by the desktop\u2019s own address');
{
  await phone.show('driver/p401'); await desk.show('driver/p401');
  const body = await text(phone);
  check('the person\u2019s address opens his card', !/Nothing in the record matches/.test(body) && /Gross Revenue/i.test(body), body.slice(0, 160));
  same('his Gross Revenue = his Money tab', await tile(phone, 'Gross Revenue'), await tile(desk, 'Gross Revenue'));
  same('the cash he holds', await tile(phone, 'Cash held by driver'), await tile(desk, 'Cash held by driver'));
  /* His Net Revenue is the page's answer on Overview, and a tile on Money. */
  await desk.show('driver/p401/money');
  same('his Net Revenue', await tile(phone, 'Net Revenue'), await tile(desk, 'Net Revenue'));
}

console.log('\nCash to collect');
{
  await phone.show('deposits'); await desk.show('deposits');
  const rows = await phone.$$eval('.m-deck .m-collect', (bs) => bs.map((b) => [b.querySelector('.k b').textContent.trim(), b.querySelector('.v b')?.textContent.trim() || b.querySelector('.v').textContent.trim()]));
  check('the drivers to collect from are the first thing on the screen', rows.length > 0 && await phone.evaluate(() => {
    const c = document.querySelector('.m-collect'), f = document.querySelector('.m-form'); return !!(c && f && (c.compareDocumentPosition(f) & Node.DOCUMENT_POSITION_FOLLOWING)); }), String(rows.length));
  for (const [name, v] of rows.slice(0, 3)) same(`${name} holds, = Record \u203a Cash hand-in`, v, await cell(desk, 'deposit-list', name, 'Still held'));
}

console.log('\nSettlements received');
{
  await phone.show('payouts'); await desk.show('payouts');
  const p = await text(phone);
  const days = await desk.evaluate(() => { const t = document.querySelector('[data-panel="payout-rows"] table');
    const n = (s) => Number(String(s).replace(/[^\d.-]/g, '')); const rows = [...t.tBodies[0].rows].map((r) => [r.cells[0].innerText.split('\u00b7')[0].trim(), n(r.cells[3].innerText)]);
    const on = rows[0][0]; return { on, sum: Math.round(rows.filter((r) => r[0] === on).reduce((a, r) => a + r[1], 0) * 100) / 100, n: rows.filter((r) => r[0] === on).length }; });
  const lede = await phone.$eval('.m-deck .m-lede', (e) => e.innerText);
  check(`it leads with the whole last payout day (${days.on}, ${days.n} settlements): ${days.sum}`, num(lede) === days.sum, lede.slice(0, 200));
  const all = await tile(desk, 'On record, all time');
  check(`the whole record is a line under the months: ${all}`, p.includes(all) && await tile(phone, 'On record, all time') == null, p.slice(0, 600));
  /* The desktop\u2019s month table and the phone\u2019s two month tiles read one list. */
  const month = await desk.evaluate(() => { const r = document.querySelector('[data-panel="payout-monthly"] table')?.tBodies[0].rows[0]; return r ? r.innerText.replace(/\s+/g, ' ') : ''; });
  check('the comparison says Received and Expected, and the desktop\u2019s difference is on the row', /expected AED/.test(p) && /difference \+AED 217\.57/.test(p) && month.includes('+217.57'), month);
  check('"wire" and "ours" are gone', !/\bwire|\bours\b/i.test(p), (p.match(/.{20}\bwire.{20}|.{20}\bours\b.{20}/i) || [''])[0]);
}

console.log('\nCharging, and Late starts');
{
  await phone.show('charging');
  const lede = await phone.$eval('.m-deck .m-lede', (e) => e.innerText);
  const y = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dubai' }).format(new Date(Date.now() - 864e5));
  const s = await (async () => { for (const [k, v] of answers) if (k.startsWith('/api/charging/sessions') && k.includes(`from=${y}`) && k.includes(`to=${y}`)) return JSON.parse((await v).body.toString()); return null; })();
  check(`it leads with yesterday\u2019s Charging cost, the desktop\u2019s own read: ${s?.totals?.cost}`, /Charging cost yesterday/.test(lede) && s && num(lede.split(':')[1]) === s.totals.cost, lede.slice(0, 200));
  await desk.show('charging');
  const first = await phone.evaluate(() => { const r = document.querySelector('.m-deck a.m-row[href^="#vehicle"]'); return [r.querySelector('.k b').textContent.trim(), r.querySelector('.v b').textContent.trim()]; });
  const d = await desk.evaluate(([plate, day]) => { const t = [...document.querySelectorAll('[data-panel="charging-car-days"] table')].find((x) => /AED/.test(x.tHead?.innerText || ''));
    const r = [...(t?.tBodies[0].rows || [])].find((x) => x.innerText.includes(plate) && x.innerText.includes(day)); return r ? r.cells[[...t.tHead.rows[0].cells].findIndex((c) => c.innerText.trim() === 'AED')].innerText : null; },
  [first[0], `${+y.slice(8)} ${new Date(`${y}T12:00:00Z`).toLocaleString('en-US', { month: 'short', timeZone: 'UTC' })}`]);
  same(`each car has its AED: ${first[0]} = the desktop\u2019s day list`, first[1], d);
  await phone.show('online-time/all'); await desk.show('online-time/all');
  for (const label of ['Started on time', 'Not judged', 'Took a booking today']) same(`Late starts, ${label} = the full page`, await tile(phone, label), await tile(desk, label));
}
check('nothing was thrown on either build', !phone.errs.length && !desk.errs.length, [...phone.errs, ...desk.errs].join(' | '));

await browser.close();
srv.close();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
