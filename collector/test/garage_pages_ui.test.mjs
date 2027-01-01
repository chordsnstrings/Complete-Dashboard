/* OFF THE ROAD and ONE GARAGE VISIT in the browser (offroad.js,
   garagevisit.js; docs/GARAGE-PLAN.md), against mockapi.mjs and its made-up
   garage (mock_garage.mjs), desktop and the phone shell at 360 px.
     · the sentence, the questions above the table, late said in words;
     · a question's button opens the form filled in, and nothing is recorded
       until a person saves it and says who they are;
     · a visit moves by one button; its cost is the sum of its lines, VAT
       fills itself in at 5% until somebody types another figure; an invoice
       that disagrees says by how much;
     · work done again within 90 days is warned of, before and after opening;
     · a role that may not record is offered no button, and a role without
       garage costs sees the true reason and no amount;
     · nothing is wider than a 360 px phone and every control is a thumb high.
   SHOTS=<dir> writes screenshots there. */
import { app as mock } from '../mockapi.mjs';
import { launchChromium } from './browser.mjs';
import { addDays, today, localBox } from '../api/public/garage_ui.js';
import { dayStr } from '../api/public/ui.js';

let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? (pass++, console.log(`  ✓ ${n}`)) : (fail++, console.log(`  ✗ ${n} ${x}`)); };
const srv = mock.listen(0); await new Promise((r) => srv.once('listening', r));
const base = `http://127.0.0.1:${srv.address().port}`;
const SHOTS = process.env.SHOTS || null;
const api = async (p) => (await fetch(base + p)).json();

const levels = (o) => Object.fromEntries(['ID', 'CT', 'EARN', 'COND', 'ACCUSE', 'REV', 'BK', 'LOC', 'VEH', 'SYS', 'HR', 'CASH', 'GAR'].map((c) => [c, 'F']).concat(Object.entries(o || {})));
const meAs = (caps, lv = levels()) => ({
  mode: 'open', fleets: [{ id: 'ecosine', name: 'Ecosine' }, { id: 'egari', name: 'Egari' }], now: new Date().toISOString(),
  signedIn: true, kind: 'user', user: { id: 41, email: 'test.garage@example.test', name: 'Test Garage', prefs: {}, totp: false },
  restricted: null, mfaRequired: false, owner: false, preview: null, roles: ['OPS'], grants: [], teams: [],
  access: { levels: lv, levelsAny: lv, byFleet: { ecosine: lv, egari: lv }, caps, capsAny: caps, scope: ['ecosine', 'egari'], allScope: true, preview: null },
  stepupFresh: true,
});
const NOCOST = meAs(['garage.record', 'export'], levels({ GAR: '' }));
const NONAME = meAs(['garage.record'], levels({ ID: '' }));
const READER = meAs(['export'], levels({ GAR: '' }));

const browser = await launchChromium(); const errs = [];
async function open(hash, { me = null, phone = false } = {}) {
  const ctx = await browser.newContext({ viewport: phone ? { width: 360, height: 780 } : { width: 1440, height: 1000 }, ...(phone ? { isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : {}), reducedMotion: 'reduce', serviceWorkers: 'block' });
  const page = await ctx.newPage(); page.on('pageerror', (e) => errs.push(`${hash}: ${String(e).slice(0, 200)}`));
  if (me) {
    await page.route('**/api/auth/me*', (r) => r.fulfill({ json: me }));
    /* What the access manifest leaves out for a class this person lacks: the
       fields are absent, not null (api/access/manifest.json). */
    await page.route('**/api/garage/visit?*', async (r) => {
      const resp = await r.fetch(); const d = await resp.json(); const drop = (o, ks) => { for (const k of ks) if (o) delete o[k]; };
      const lv = me.access.levels;
      if (!lv.GAR) { delete d.invoices; for (const v of [d.visit, ...d.earlier]) drop(v, ['cost', 'who_pays']); d.lines.forEach((l) => drop(l, ['parts', 'labour', 'vat', 'total', 'invoice_id', 'invoice_number'])); d.events.forEach((e) => drop(e, ['who_pays'])); }
      if (!lv.ID) { for (const v of [d.visit, ...d.earlier]) drop(v, ['driver', 'driver_id', 'responsible']); d.events.forEach((e) => drop(e, ['driver'])); }
      return r.fulfill({ response: resp, json: d });
    });
  }
  await page.goto(`${base}/?ui=${phone ? 'phone' : 'desktop'}#${hash}`, { waitUntil: 'networkidle' }); await page.waitForTimeout(500);
  return { page, close: () => ctx.close() };
}
const dayAhead = (n) => addDays(today(), n);
const words = async (page, sel) => ((await page.locator(sel).first().innerText().catch(() => '')) || '').replace(/\s+/g, ' ').trim();
const settle = (page) => page.waitForTimeout(700);
const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true }); };
const box = (key) => `[data-field="${key}"] :is(input:not(.tl-i),select,textarea)`;

console.log('Off the road, desktop');
{
  const { page, close } = await open('off-road'); const d = await api('/api/garage/off-road'); const t = d.totals;
  const body = await words(page, '#view');
  check('the sentence', body.includes(`${t.off_road} of ${t.cars} cars are not working. ${t.no_reason} have no reason.`), body.slice(0, 200));
  const order = await page.evaluate(() => { const a = document.querySelector('.g-asks'); const b = [...document.querySelectorAll('#view table')].at(-1); return Boolean(a && b && a.compareDocumentPosition(b) & 4); });
  check('the questions are above the table', order);
  check('every car off the road is a row', await page.locator('#view table tbody tr').count() === d.rows.length);
  check('a question names its car, and the garage a tracker put it at', /X10033 Standing at a garage, no visit open/.test(await words(page, '.g-asks')) && /Garage B, Workshop/.test(await words(page, '.g-asks')));
  check('late is said in words', /2 days late/.test(await words(page, '#view table')));
  check('a question is read in full, not folded', await page.evaluate(() => [...document.querySelectorAll('.g-ask:not([hidden]) .g-ask-w')].every((w) => w.offsetHeight > 30 && [...w.children].every((c) => c.offsetHeight > 0 && c.scrollWidth <= c.clientWidth + 1 || getComputedStyle(c).display === 'inline'))));
  check('a Tesla shows its battery and the age of the reading', /11%, low read 3 hours ago/.test(await words(page, '#view table')));

  /* Say why, from the row. */
  const r = d.rows.find((x) => x.why === 'no_reason' && !d.suggestions.some((s) => s.plate === x.plate && s.action.do === 'open_visit' && s.kind === 'tesla_in_service')) || d.rows.find((x) => x.why === 'no_reason');
  await page.click(`button[data-do="why"][data-plate="${r.plate}"]`);
  await page.click('.g-formrow .btn.primary'); check('nothing is sent without a reason and a name', /Choose the reason\..*Say who is recording/.test(await words(page, '.g-formrow')));
  await page.click('.g-formrow [data-code="papers"]'); await page.click('.g-formrow [data-by="hossam"]'); await page.click('.g-formrow .btn.primary'); await settle(page);
  check('the reason is saved and shown', (await api('/api/garage/off-road')).rows.find((x) => x.plate === r.plate)?.out?.reason === 'papers' && new RegExp(`${r.plate}.*Papers`, 'i').test(await words(page, '#view table')));

  /* Dismiss a question. */
  const n = await page.locator('.g-ask').count(); const c = page.locator('.g-ask').last(); const kind = await c.getAttribute('data-plate');
  await page.evaluate(() => document.querySelector('.foldbtn')?.click());
  await page.locator('.g-ask').last().getByRole('button', { name: 'Dismiss' }).click(); await page.locator('.g-ask').last().getByRole('button', { name: 'Dismiss it' }).click(); await settle(page);
  check('a dismissed question is gone', await page.locator('.g-ask').count() === n - 1, `${kind} ${n}`);
  await close();
}

console.log('Cars that have stood for months');
/* The live board of 2026-12-25: 14 cars stopped within 30 days, 34 long before.
   The practice server has none, so two of its cars are aged on the way in.
   Watched failing with the old page: one table, the oldest car on top, and the
   big figure "In a garage". */
for (const phone of [false, true]) {
  const real = await api('/api/garage/off-road'); const base = real.rows.find((r) => r.why === 'no_reason'); const D = (n) => new Date(Date.now() - n * 864e5).toISOString().slice(0, 10);
  const old = [['Y70001', 90], ['Y70002', 474]].map(([plate, days]) => ({ ...base, plate, days, since: D(days), responsible: null, tesla: null }));
  const ask = old.map((r) => ({ key: `no_reason:${r.plate}`, kind: 'no_reason', plate: r.plate, title: `No booking for ${r.days} days, no reason given`, detail: null, source: 'Bookings', at: null, place: null, action: { do: 'give_reason', prefill: {} } }));
  const aged = { ...real, rows: [...real.rows, ...old], suggestions: [...real.suggestions, ...ask, { key: 'tesla_service_alert:W90001:a:1', also: ['tesla_service_alert:W90001:b:1'], kind: 'tesla_service_alert', plate: 'W90001', title: 'Tesla asks for this car to be serviced',
      detail: 'Rear left belt fault. Service is required.', source: 'Tesla', at: null, place: null, action: { do: 'open_visit', prefill: {} } }],
    totals: { ...real.totals, off_road: real.totals.off_road + 2, no_reason: real.totals.no_reason + 2 } };
  const { page, close } = await open('overview'); if (phone) await page.setViewportSize({ width: 390, height: 844 });
  await page.route('**/api/garage/off-road*', (r) => r.fulfill({ json: aged }));
  await page.evaluate(() => { location.hash = 'off-road'; }); await settle(page); await page.waitForSelector('.g-long');
  const at = phone ? 'phone width: ' : ''; const T = await words(page, '#view');
  check(`${at}the big figure is the cars not working`, new RegExp(`Not working ${aged.totals.off_road} of ${aged.totals.cars} cars`).test(await words(page, '.kpis.glance')), await words(page, '.kpis.glance'));
  check(`${at}the sentence says how many have stood for long`, /2 of them have had no booking for more than 30 days\./.test(T));
  check(`${at}they are folded into one line that says since when`, /Show the 2 cars, the first since/.test(await words(page, '.g-long summary')) && !(await page.locator('.g-long table').isVisible()));
  const groups = await page.$$eval('.g-asks', (b) => b.map((x) => x.textContent));
  check(`${at}a working car's warning stands under its own heading, after the cars standing still`, groups.length === 2 && !/W90001/.test(groups[0]) && /W90001/.test(groups[1]) && /Working, but may need a garage/.test(T));
  check(`${at}they are not asked about at the top`, !/Y7000/.test(await words(page, '.g-asks')));
  check(`${at}and not in the list of recent stops`, !(await page.$$eval('#view table', (t) => /Y7000/.test(t[0].textContent))));
  let sent = null; await page.route('**/api/garage/suggestion', (r) => { sent = r.request().postDataJSON(); return r.fulfill({ json: { already: false } }); });
  const w = page.locator('.g-ask[data-plate="W90001"]'); await w.getByRole('button', { name: 'Dismiss' }).click(); if (await w.locator('[data-by="hossam"]').count()) await w.locator('[data-by="hossam"]').click();
  await w.getByRole('button', { name: 'Dismiss it' }).click(); await settle(page);
  check(`${at}dismissing a card answers every warning it stands for`, sent?.also?.[0] === 'tesla_service_alert:W90001:b:1', JSON.stringify(sent));
  await page.click('.g-long summary'); await page.click('.g-long button[data-plate="Y70002"][data-do="why"]');
  check(`${at}a reason can be given there`, /Why is Y70002 not working\?/.test(await words(page, '.g-long .g-formrow')));
  const seen = await page.evaluate(() => [...document.querySelectorAll('.g-long tbody tr:not(.g-formrow) td')].filter((td) => td.getClientRects().length).map((td) => td.textContent).join('|'));
  check(`${at}${phone ? 'lines about nothing are left out of the cards' : 'the wide table keeps every cell'}`, phone ? !/not in a garage|nobody yet/.test(seen) : /not in a garage/.test(seen) && /nobody yet/.test(seen), seen.slice(0, 200));
  await close();
}

console.log('A question opens a filled-in visit');
{
  const { page, close } = await open('off-road'); const s = (await api('/api/garage/off-road')).suggestions.find((x) => x.kind === 'tesla_in_service'); const before = (await api('/api/garage/visits?state=open')).rows.length;
  await page.locator(`.g-ask[data-plate="${s.plate}"][data-kind="tesla_in_service"] a.btn.primary`).click(); await settle(page);
  check('the car is filled in, and where it came from is said', await page.inputValue(box('plate')) === s.plate && /Filled in from Tesla/.test(await words(page, '#view')));
  check('nothing was recorded by opening the form', (await api('/api/garage/visits?state=open')).rows.length === before);
  await page.selectOption(box('work_type'), 'electrical').catch(async () => page.selectOption(box('work_type'), { index: 1 }));
  await page.click('#view .depactions .btn.primary'); check('it asks who is recording', /Say who is recording this/.test(await words(page, '.depverdict')));
  check('an accident asks for more, maintenance does not', !(await page.locator(box('fault')).count()) && !(await page.locator('.g-acc').isVisible()));
  const sent = page.waitForRequest((r) => r.method() === 'POST' && r.url().endsWith('/api/garage/visit'));
  await page.click('[data-by="hossam"]'); await page.click('#view .depactions .btn.primary'); const body = (await sent).postDataJSON(); await page.waitForURL(/#garage-visit\/\d+/); await settle(page);
  check('what is sent names the car, the question and who recorded it', body.plate === s.plate && body.suggestion_key === s.key && body.by === 'hossam' && body.driver_id === undefined, JSON.stringify(body));
  check('saving opens the visit', /At Garage C since \d+ \w+( \d{4})? for battery and electrical/.test(await words(page, '#view')), await words(page, '#view'));
  check('maintenance starts in repair, and no step is ticked that was not recorded', await page.locator('.g-steps li').count() === 4 && await page.locator('.g-steps li.done').count() === 0);
  check('and the question is answered', !(await api('/api/garage/off-road')).suggestions.some((x) => x.key === s.key));
  check('its Tesla warning is read in full, not folded', /Last warning \S+ \S+/.test(await words(page, '#view')) && !/Last warning Warranty/.test(await words(page, '#view')));
  await shot(page, 'visit-new');
  await page.goto(`${base}/?ui=desktop#garage-visit/new/${s.plate}?s=${encodeURIComponent(s.key)}`); await settle(page);
  check('an answered question says so', /has been answered already/.test(await words(page, '#view'))); check('a second open visit is warned of', /already has an open visit/.test(await words(page, '.g-known')));
  await close();
}

console.log('It is back');
{
  const { page, close } = await open('off-road'); const s = (await api('/api/garage/off-road')).suggestions.find((x) => x.action.do === 'close_visit');
  await page.locator(`.g-ask[data-plate="${s.plate}"][data-kind="${s.kind}"] a.btn.primary`).click(); await settle(page);
  check('the form for the day it came back is open', await page.locator(box('back_at')).isVisible());
  check('at the time of the ride that said so', await page.inputValue(box('back_at')) === localBox(s.action.prefill.back_at), await page.inputValue(box('back_at')));
  await page.fill(box('km_out'), '91500'); await page.click('.g-next-under [data-by="haseeb"]'); await page.click('.g-next-under .depactions .btn.primary'); await settle(page);
  check('the visit is closed', /Back on the road since/.test(await words(page, '#view'))); check('it left the list', !(await api('/api/garage/off-road')).rows.some((r) => r.plate === s.plate));
  check('the address no longer asks for the form', !/do=/.test(page.url()));
  await close();
}

console.log('A visit: steps, lines, VAT, the invoice');
{
  const { page, close } = await open('garage-visit/101');
  check('the same work within 90 days is warned of, with the warranty', /same work was done 37 days before, at Garage A\. It was still under warranty when the car came in, with \d+ days left\. Ask them to do it free/.test(await words(page, '[data-warn="repeat"]')), await words(page, '[data-warn="repeat"]'));
  check('the range is ours, with Tesla\u2019s beside it', /Range \d+ km our prediction Tesla says \d+ km/.test(await words(page, '#view')));
  await page.click('[data-open="line"]'); await page.fill(box('description'), 'Brake fluid'); await page.fill(box('parts'), '99.99');
  check('VAT fills in at 5%', await page.inputValue(box('vat')) === '5.00' && /Total with VAT AED 104\.99/.test(await words(page, '.g-total')));
  await page.fill(box('labour'), '100'); check('and follows the labour', await page.inputValue(box('vat')) === '10.00');
  await page.fill(box('vat'), '7'); await page.fill(box('labour'), '50'); check('a typed VAT stays', await page.inputValue(box('vat')) === '7');
  await page.fill(box('vat'), ''); await page.fill(box('labour'), '0.01'); check('cleared, 5% comes back', await page.inputValue(box('vat')) === '5.00');
  await page.fill(box('labour'), ''); const was = (await api('/api/garage/visit?id=101')).visit.cost.total;
  await page.click('.g-under [data-by="hossam"]'); await page.click('.g-under .depactions .btn.primary'); await settle(page);
  /* The bill passes the limit with this line, so a second person answers first (api/garage_second.js). */
  check('above the limit it waits, and is not in the cost yet', (await api('/api/garage/visit?id=101')).visit.cost.total === was && /AED 104\.99 .*waits for a second person/.test(await words(page, '#view')), (await words(page, '#view')).slice(0, 500));
  for (const g of (await api('/api/costs/entries')).garage.filter((x) => x.visit_id === 101)) await fetch(`${base}/api/costs/approve`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ garage_second_id: g.id, answer: 'approve', by: 'haseeb', dry_run: false }) });
  await page.evaluate(() => dispatchEvent(new Event('hashchange'))); await settle(page); await page.waitForTimeout(500);
  const now = (await api('/api/garage/visit?id=101')).visit.cost.total;
  check('the cost is the sum of the lines', Math.abs(now - was - 104.99) < 0.001 && (await words(page, '#view')).includes(`AED ${now.toLocaleString('en-US', { minimumFractionDigits: 2 })}`), `${was} ${now}`);
  await page.locator('[data-cancel]').first().click(); await page.click('.g-formrow .btn.primary'); check('a line is not cancelled without a reason', /Write why/.test(await words(page, '.g-formrow')));
  await page.fill(`.g-formrow ${box('reason')}`, 'Typed twice'); await page.click('.g-formrow .btn.primary'); await settle(page);
  check('a cancelled line stays on the page with its reason', /Typed twice/.test(await page.locator('.g-more').first().textContent()));
  await page.click('[data-open="step-ready"]'); await settle(page);
  check('one press moves it on, once the page knows who', /^● Ready to collect/.test(await words(page, '.g-steps li.now')));
  await page.click('[data-open="due"]'); await page.fill(box('expected_back'), dayAhead(15)); await page.fill(box('note'), 'The part is late'); await page.click('.g-next-under .btn.primary'); await settle(page);
  check('a moved date keeps the old one', (await words(page, '#view')).includes(`→ ${dayStr(dayAhead(15))}`) && /Note The part is late/.test(await words(page, '#view')) && /moved once/.test(await words(page, '#view')));
  await page.click('[data-open="file"]'); await page.click('[data-code="other"], .g-under [data-code]:last-of-type'); await page.setInputFiles('.depfile', { name: 'paper.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 made up') }); await settle(page);
  await page.click('.g-under .depactions .btn.primary'); await settle(page); check('a PDF is added', /paper\.pdf/.test(await words(page, '.g-files')));
  await page.goto(`${base}/?ui=desktop#garage-visit/102`); await settle(page);
  check('an invoice that disagrees says by how much', /AED 42\.00 more than the lines/.test(await words(page, '[data-invoice="B-1001"]')));
  await page.goto(`${base}/?ui=desktop#garage-visit/99999`); await settle(page); check('a visit that does not exist says so', /no garage visit with this number/.test(await words(page, '#view')));
  await close();
}

console.log('What a role may do and see');
{
  let { page, close } = await open('garage-visit/102', { me: NOCOST }); let t = await words(page, '#view');
  check('the work and its warranty are still shown', /Relay, on order.*none written down/.test(t));
  check('no amount without garage costs', !/AED/.test(t), t.match(/.{30}AED.{20}/)?.[0]); check('and the reason is said', /not (shown|open) to your role/i.test(t));
  check('the steps are still offered', await page.locator('[data-open="step-repair"]').count() === 1); check('no cost form is', await page.locator('[data-open="line"],[data-open="invoice"],[data-cancel]').count() === 0);
  check('signed in, nobody is asked for a name', await page.evaluate(async () => { document.querySelector('[data-open="due"]').click(); return !document.querySelector('[data-by]'); })); await close();
  ({ page, close } = await open('garage-visit/103', { me: NONAME })); t = await words(page, '#view');
  check('a name that is withheld is not called missing', (t.match(/Responsible not shown to your role/g) || []).length === 2 && /Driver not shown to your role/.test(t) && !/nobody named/.test(t), t.match(/Responsible.{40}/)?.[0]); check('nor is a police report offered', !(await page.locator('.g-file:has-text("Police report")').count()) && /1 file not shown to your role/.test(t)); await close();
  ({ page, close } = await open('garage-visit/102', { me: READER })); check('a reader is offered nothing to press', await page.locator('[data-open]').count() === 0); await close();
  ({ page, close } = await open('off-road', { me: READER })); check('nor on the list', await page.locator('[data-do], .g-ask-a button, #view a[href*="garage-visit/new"]').count() === 0); await close();
  /* Signed in, a file goes with the same header every other change does. */
  ({ page, close } = await open('garage-visit/103', { me: NOCOST })); await page.evaluate(() => { document.cookie = 'fm_csrf=made-up; path=/'; });
  await page.click('[data-open="file"]'); await page.click('.g-under [data-code="photo"]'); await page.setInputFiles('.depfile', { name: 'p.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 made up two') }); await settle(page);
  const up = page.waitForRequest((r) => r.method() === 'POST' && r.url().includes('/api/garage/attachment')); await page.click('.g-under .depactions .btn.primary'); check('a file is sent with the sign-in header', (await up).headers()['x-fm-csrf'] === 'made-up', JSON.stringify((await up).headers()).slice(0, 200)); await close();
  ({ page, close } = await open('garage-visit/new/X10060', { me: READER })); check('nor a form', await page.locator('#view .depform').count() === 0 && /not open one/.test(await words(page, '#view'))); await close();
}

console.log('A phone, 360 px');
{
  const fits = (page) => page.evaluate(() => { const w = document.documentElement.clientWidth; const wide = [...document.querySelectorAll('.m-fallback *')].filter((n) => { const r = n.getBoundingClientRect(); return r.width && r.right > w + 1 && !n.closest('.tscroll') && getComputedStyle(n).position !== 'absolute'; }); return wide.length ? `${wide[0].tagName}.${wide[0].className}` : ''; });
  const small = (page) => page.evaluate(() => [...document.querySelectorAll('.m-fallback :is(.btn,.depinput,.depchip)')].filter((n) => { const r = n.getBoundingClientRect(); return r.height && r.height < 43.5; }).map((n) => `${n.textContent.trim() || n.type} ${n.getBoundingClientRect().height}`).join(', '));
  const f = await open('fleet', { phone: true }); check('the Fleet tab opens with the sentence', /Off the road \d+ of \d+ cars are not working/.test(await words(f.page, 'body')));
  await f.page.locator('a[href^="#off-road"], [data-to^="#off-road"], :text("Off the road")').first().click(); await settle(f.page); check('and leads to the page', /#off-road/.test(f.page.url())); await f.close();
  for (const [name, hash, act] of [['the list', 'off-road', null], ['a visit', 'garage-visit/102', async (p) => { await p.click('[data-open="line"]'); }], ['the accident form', 'garage-visit/new/X10061', async (p) => { await p.click('[data-code="accident"]'); }]]) {
    const { page, close } = await open(hash, { phone: true }); if (act) { await act(page); await page.waitForTimeout(300); }
    const w = await fits(page); check(`${name} is not wider than the phone`, !w, w); const s = await small(page); check(`${name}: every control is 44 px high`, !s, s); await shot(page, `phone-${hash.replace(/\W/g, '-')}`);
    if (hash.includes('new')) check('the accident asks fault, police report, insurer and driver', (await Promise.all(['fault', 'police_report', 'insurer', 'driver_id'].map((k) => page.locator(`[data-field="${k}"]`).isVisible()))).every(Boolean)); await close();
  }
}
check('nothing was thrown', errs.length === 0, errs.join(' | '));
await browser.close(); srv.close();
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
