/* THE GARAGE PAGE (#garage and its five tabs), in a real browser against the
   made-up garage of mock_garage.mjs.
   ─────────────────────────────────────────────────────────────────────────
     §1  a place from a pasted Google Maps link: the pin before the middle of
         the map, a short link refused with its reason, no guessing;
     §2  Visits: open first, three filters as addresses, "no cost yet" is
         never AED 0.00, a repeat and a cancelled visit are said;
     §3  Done twice, Costs (months from the page's own address, every total
         agreeing with the server's), Garages and Who is responsible, each
         with what it posts;
     §4  what a role may not see or do is not drawn: no cost anywhere without
         GAR, no button without its permission;
     §5  360px holds every tab, light and dark. */
import { launchChromium } from './browser.mjs';
import { app } from '../mockapi.mjs';
import { parseMapsLink, costHtml, warrantyAnswer } from '../api/public/garage_bits.js';
import { monthsOf } from '../api/public/garage.js';

let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? (pass++, console.log(`  ✓ ${n}`)) : (fail++, console.log(`  ✗ ${n} ${x}`)); };
const J = JSON.stringify;

console.log('\n§1 a place from a map link');
const M = (u) => { const r = parseMapsLink(u); return r.error ? 'refused' : `${r.lat},${r.lng}`; };
check('the pin wins over the middle of the map', M('https://www.google.com/maps/place/Some+Garage/@25.1000000,55.1000000,17z/data=!3m1!4b1!4m6!3m5!1s0x0:0x0!8m2!3d25.1412347!4d55.2212347!16s') === '25.141235,55.221235', M('https://www.google.com/maps/place/X/@25.1,55.1,17z/data=!3d25.1412345!4d55.2212345'));
check('the last pin of a route is the place', M('https://www.google.com/maps/dir/a/b/data=!3d25.1!4d55.1!3d25.2!4d55.2') === '25.2,55.2');
check('a searched point', M('https://www.google.com/maps/search/?api=1&query=25.1412,55.2212') === '25.1412,55.2212' && M('https://maps.google.com/?q=25.1412%2C55.2212') === '25.1412,55.2212');
check('a point in the path', M('https://www.google.com/maps/search/25.1412,+55.2212?entry=tts') === '25.1412,55.2212');
const mid = parseMapsLink('https://www.google.com/maps/@25.1412,55.2212,15z');
check('the middle of the map is used only when it is all there is, and named', mid.lat === 25.1412 && /middle of the map/.test(mid.from), J(mid));
check('two plain numbers', M(' 25.1412, 55.2212 ') === '25.1412,55.2212');
check('a short link is refused, with what to do', /Open it, then copy the long address/.test(parseMapsLink('https://maps.app.goo.gl/AbCdEf123').error || ''));
check('an address with no place in it is refused', M('https://www.google.com/maps/place/Some+Garage/') === 'refused' && M('garage 12, street 4') === 'refused' && M('') === 'refused');
check('numbers no place on earth has are refused', M('125.1, 255.1') === 'refused');
check('a place outside the UAE is taken with a warning', /outside the UAE/.test(parseMapsLink('55.2212, 25.1412').warn || '') && !parseMapsLink('25.1412, 55.2212').warn);
check('the months: three by default, the page\u2019s own when given, never backwards', J(monthsOf(null, '2026-12-25')) === J({ a: '2026-10', b: '2026-12', from: '2026-10-01', to: '2026-12-31' })
  && monthsOf('2026-02..2026-02').to === '2026-02-28' && monthsOf('2026-05..2026-03').from === '2026-03-01' && monthsOf('2026-13..x', '2026-01-04').from === '2025-11-01', J(monthsOf('2026-02..2026-02')));
check('no line entered is "no cost yet"; a free repair is AED 0.00', /no cost yet/.test(costHtml(null)) && /no cost yet/.test(costHtml({ total: null })) && /AED 0\.00/.test(costHtml({ total: 0 })));
check('an unknown warranty is not a no', /not known/.test(warrantyAnswer({ under_warranty: null })) && /No/.test(warrantyAnswer({ under_warranty: false })));

const srv = app.listen(0); await new Promise((r) => srv.once('listening', r));
const at = `http://127.0.0.1:${srv.address().port}`;
const browser = await launchChromium();
const role = (caps, levels) => ({ signedIn: true, kind: 'user', user: { id: 7, name: 'Test Person', email: 'test@example.test', prefs: {} }, roles: ['OPS'], grants: [], teams: [], stepupFresh: true, mode: 'open',
  fleets: [{ id: 'ecosine', name: 'Ecosine' }, { id: 'egari', name: 'Egari' }], access: { levels, levelsAny: levels, byFleet: { ecosine: levels, egari: levels }, caps, capsAny: caps, scope: ['ecosine', 'egari'], allScope: true, preview: null } });
const open = async (hash, { me = null, width = 1440, theme = 'light', until = '[data-panel]' } = {}) => {
  const ctx = await browser.newContext({ viewport: { width, height: 900 }, reducedMotion: 'reduce', serviceWorkers: 'block', colorScheme: theme });
  const page = await ctx.newPage(); const errs = []; const sent = []; page.on('pageerror', (e) => errs.push(String(e).slice(0, 200)));
  page.on('request', (r) => { if (r.method() === 'POST' && /\/api\/garage\//.test(r.url())) sent.push({ path: new URL(r.url()).pathname, body: r.postDataJSON() }); });
  if (me) await page.route('**/api/auth/me*', (r) => r.fulfill({ json: me }));
  await page.goto(`${at}/?ui=desktop#${hash}`, { waitUntil: 'load' });
  await page.waitForSelector(`#view ${until}`, { timeout: 20000 });
  await page.waitForFunction(() => !document.querySelector('#view .loading, #view .skeleton'), null, { timeout: 15000 }).catch(() => {});
  await page.waitForTimeout(250);
  return { page, ctx, errs, sent, text: async (s = '#view') => (await page.$eval(s, (v) => v.innerText)).replace(/\s+/g, ' ') };
};
const api = async (p) => (await fetch(`${at}${p}`)).json();
const aed = (n) => `AED ${Number(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

console.log('\n§2 visits');
let v = await open('garage', { until: '[data-panel="garage-visits"] table' }); let t = await v.text();
const opened = await api('/api/garage/visits?state=open');
check('no error, and the open visits come first', !v.errs.length && new RegExp(`${opened.rows.length} cars in a garage now`).test(t), v.errs.join('|'));
check('every open visit is a row that opens it', (await v.page.$$eval('[data-panel="garage-visits"] tbody a[href^="#garage-visit/"]', (a) => new Set(a.map((x) => x.getAttribute('href'))).size)) >= opened.rows.length);
check('the filters are addresses', J(await v.page.$$eval('.gr-bar .chip', (a) => a.map((x) => x.getAttribute('href')))) === J(['#garage', '#garage/visits/closed', '#garage/visits/history', '#garage/visits/all']));
check('New visit is offered', await v.page.$eval('.gr-bar a.btn', (a) => a.getAttribute('href')) === '#garage-visit/new');
check('late, repeated and not costed are all said in words', /2 days late/.test(t) && /same work 37 days before/.test(t) && /no cost yet/.test(t) && !/AED 0\.00/.test(t));
check('a garage nobody chose is said, not blank', /Garage not decided yet/.test(t));
await v.ctx.close();
v = await open('garage/visits/all', { until: '[data-panel="garage-visits"] table' }); t = await v.text();
check('a cancelled visit stays, with its reason, and is not counted', /cancelled Opened on the wrong car\./.test(t) && /1 cancelled, not counted/.test(t));
await v.ctx.close();

console.log('\n§3 done twice, costs, garages, people');
v = await open('garage/repeats', { until: '[data-panel="garage-repeats"] table' }); t = await v.text();
check('both visits of a repeat are linked, with the days between', /37/.test(t) && (await v.page.$$eval('[data-panel="garage-repeats"] tbody tr:first-child a[href^="#garage-visit/"]', (a) => a.length)) === 2);
check('whether the first garage still owes it is said', /Yes, ask the garage/.test(t) && /not known/.test(t));
await v.ctx.close();

v = await open('garage/costs', { until: '[data-panel="garage-by-month"] table' }); t = await v.text();
const mm = monthsOf(null); const c = await api(`/api/garage/costs?from=${mm.from}&to=${mm.to}`);
const cents = (rows) => Math.round(rows.reduce((s, r) => s + Number(r.total || 0), 0) * 100);
check('the total is the server\u2019s, to the fils', t.includes(aed(c.total)) && (await v.page.$eval('[data-kpi="garage-total"]', (e) => e.innerText)).includes(aed(c.total)), aed(c.total));
const feet = await v.page.$$eval('[data-panel^="garage-by-"] tfoot', (f) => f.map((x) => x.innerText.replace(/\s+/g, ' ').trim()));
check('all five tables end in that same total', feet.length === 5 && feet.every((f) => f.endsWith(aed(c.total))) && ['by_car', 'by_type', 'by_garage', 'by_payer', 'by_month'].every((k) => cents(c[k]) === Math.round(c.total * 100)), J(feet));
check('how many visits have no cost yet, and what that means', new RegExp(`No cost yet ${c.without_cost} so the total is not complete`).test(t), t.slice(0, 500));
await v.page.click('.gr-bar .chip:first-child'); await v.page.waitForFunction(() => /costs\/\d{4}-\d{2}\.\./.test(location.hash)); await v.page.waitForSelector('[data-panel="garage-costs"] .kpi');
check('the months are in the address', await v.page.evaluate(() => location.hash) === `#garage/costs/${mm.b}..${mm.b}` && !v.errs.length, await v.page.evaluate(() => location.hash));
await v.ctx.close();

v = await open('garage/garages', { until: '[data-panel="garage-list"] table' });
check('a retired garage is kept apart', await v.page.$$eval('[data-panel="garage-list"] details .pill', (p) => p.map((x) => x.textContent).join()) === 'retired');
await v.page.click('.gr-bar .btn.primary');
const save = () => v.page.click('[data-panel="garage-form"] .depactions .btn.primary');
await save(); t = await v.text('[data-panel="garage-form"]');
check('an empty form is refused in words, and nothing is sent', /Give the garage a name\. Say what it does\. Say who is recording this\./.test(t) && !v.sent.length, t);
await v.page.fill('[data-field="name"] input', 'Garage Test'); await v.page.selectOption('[data-field="kind"] select', { index: 1 });
await v.page.click('[data-panel="garage-form"] [data-by="hossam"]');
await v.page.fill('[data-k="link"]', 'https://maps.app.goo.gl/AbCdEf123');
await v.page.waitForTimeout(400);
check('a short link says why it cannot be read, in sight', /does not carry the place/.test(await v.text('.gr-place-say')) && await v.page.$eval('.gr-place-say', (x) => !!x.closest('.gr-place') && x.checkVisibility() && x.getBoundingClientRect().height > 8));
await v.page.fill('[data-k="link"]', 'https://www.google.com/maps/place/X/@25.10,55.10,17z/data=!3d25.1412!4d55.2212');
check('a pasted link fills the place', await v.page.inputValue('[data-k="lat"]') === '25.1412' && await v.page.inputValue('[data-k="lng"]') === '55.2212' && /Read from the pin/.test(await v.text('.gr-place-say')));
await save(); await v.page.waitForFunction(() => /Garage Test is on the list/.test(document.querySelector('#view').innerText), null, { timeout: 8000 });
const put = v.sent.at(-1);
check('it posts the garage, its place and who recorded it', put?.path === '/api/garage/garage' && put.body.name === 'Garage Test' && put.body.by === 'hossam' && put.body.retire === undefined && J(put.body.places) === J([{ label: null, lat: 25.1412, lng: 55.2212, radius_m: 150 }]), J(put));
check('…and the list shows it at once', /Garage Test/.test(await v.text('[data-panel="garage-list"]')));
/* A garage with a car in it cannot be retired, here or on the server. */
const press = (name, sel) => v.page.evaluate(([n, q]) => [...document.querySelectorAll('[data-panel="garage-list"] tbody tr')].find((r) => r.innerText.includes(n) || r.textContent.includes(n)).querySelector(q).click(), [name, sel]);
const says = (re) => v.page.waitForFunction((x) => new RegExp(x).test(document.querySelector('#view').innerText), re, { timeout: 8000 });
await press('Garage A', '[data-edit]'); const before = v.sent.length;
await v.page.click('text=Retire this garage'); t = await v.text('.gr-ask');
check('retiring asks first', /It leaves the list; its visits stay/.test(t) && v.sent.length === before, t);
await v.page.click('.gr-ask .btn.primary'); await says('still there');
check('a garage with cars in it is kept, and the page says why', /2 cars are still there\. Close or move those visits first\./.test(await v.text()), (await v.text()).slice(0, 400));
await press('Garage Test', '[data-edit]'); await v.page.click('text=Retire this garage');
await v.page.click('.gr-ask .btn.primary'); await says(' is retired\\.');
const held = async () => (await api('/api/garage/garages')).rows.find((x) => x.name === 'Garage Test');
const gone = v.sent.at(-1).body; const kept = await held();
check('\u2026and sends only that, so nothing else can be blanked', J(Object.keys(gone).sort()) === J(['by', 'id', 'retire']) && gone.retire === true && !!kept.retired_at && kept.places.length === 1, J([gone, kept]));
await v.page.click('[data-panel="garage-list"] details summary'); await press('Garage Test', '[data-back]');
await v.page.click('[data-panel="garage-form"] .depactions .btn.primary'); await says('is back on the list\\.');
const again = await held();
check('a retired garage can be used again, as it was', again.retired_at === null && again.places.length === 1 && !v.errs.length, J(again));
await v.ctx.close();

v = await open('garage/people', { until: '[data-panel="garage-people"] table' });
const shown = () => v.page.$$eval('[data-panel="garage-people"] tbody tr', (r) => r.map((x) => x.innerText.replace(/\s+/g, ' ')));
check('it opens on the cars with nobody', (await shown()).every((r) => /nobody yet/.test(r)));
await v.page.click('[data-panel="garage-people"] tbody tr:nth-child(1) input'); await v.page.click('[data-panel="garage-people"] tbody tr:nth-child(2) input');
const two = (await shown()).slice(0, 2).map((r) => r.match(/[A-Z]\d+/)[0]);
check('the button says how many cars it will change', /Save for 2 cars/.test(await v.text('[data-panel="garage-assign"]')));
await v.page.selectOption('[data-field="person"] select', { label: 'Keeper B' }); await v.page.click('[data-panel="garage-assign"] [data-by="ahsan"]');
await v.page.click('[data-panel="garage-assign"] .depactions .btn.primary');
await v.page.waitForFunction(() => /Keeper B is now responsible for 2 cars/.test(document.querySelector('#view').innerText), null, { timeout: 8000 });
const who = v.sent.at(-1);
check('one request carries both cars, the person and the first day', who.path === '/api/garage/person' && J([...who.body.plates].sort()) === J([...two].sort()) && who.body.person === 'Keeper B' && who.body.user_id === 902 && /^\d{4}-\d{2}-\d{2}$/.test(who.body.from_day) && who.body.by === 'ahsan', J(who));
check('…and the server holds it', (await api('/api/garage/people')).rows.filter((r) => two.includes(r.plate)).every((r) => r.person === 'Keeper B') && !v.errs.length);
await v.ctx.close();
v = await open('garage/people/X10051', { until: '[data-panel="garage-people"] table' });
check('from a car\u2019s page that car is already ticked', /1 car: X10051/.test(await v.text('.gr-chosen')));
/* The phone shell hands the third part of the address over instead of leaving
   it in state.sub; the page has to read it there too. */
const handed = await v.page.evaluate(async () => {
  const { renderGarage } = await import('/garage.js'); const box = document.createElement('div'); document.body.append(box);
  box.innerHTML = '<i class="wait"></i>'; await renderGarage(box, 'people', 'X10052'); const wait = box.querySelectorAll('.wait').length; const cars = [...box.querySelectorAll('input[data-plate]:checked')].map((x) => x.dataset.plate).join();
  await renderGarage(box, 'costs', '2026-01..2026-02');
  const m = [...box.querySelectorAll('.gr-months select')].map((x) => x.value).join(); box.remove(); return { cars, m, wait };
});
check('a car or the months handed over by the phone shell are used', handed.cars === 'X10052' && handed.m === '2026-01,2026-02', JSON.stringify(handed));
check('\u2026and what the shell left in the box while waiting is cleared', handed.wait === 0);
await v.ctx.close();

console.log('\n§4 roles');
const noGar = role(['garage.record'], { VEH: 'F', ID: 'F', GAR: '' });
for (const [hash, until] of [['garage', '[data-panel="garage-visits"] table'], ['garage/repeats', '[data-panel="garage-repeats"] table'], ['garage/garages', '[data-panel="garage-list"] table']]) {
  v = await open(hash, { me: noGar, until }); t = await v.text();
  check(`#${hash} without garage costs: no amount, no cost column, and it says so`, !/AED|no cost yet|\bCost\b/.test(t) && /garage costs/i.test(t), (t.match(/.{40}(AED|no cost yet|\bCost\b).{20}/) || [t.slice(0, 200)])[0]);
  if (hash === 'garage/garages') check('…and no way to change the list without that permission', !/Add a garage|Edit/.test(t));
  await v.ctx.close();
}
v = await open('garage/costs', { me: noGar, until: '.access-closed' }); t = await v.text();
check('#garage/costs without garage costs is closed, with who to ask', !/AED/.test(t) && /not open to your role|not shown to your role|garage costs/i.test(t), t.slice(0, 200));
await v.ctx.close();
v = await open('garage/people', { me: role([], { VEH: 'F', ID: 'F', GAR: '' }), until: '[data-panel="garage-people"] table' });
check('without garage.assign nothing can be ticked or set', (await v.page.$$('[data-panel="garage-assign"], [data-plate], [data-tick]')).length === 0);
await v.ctx.close();
v = await open('garage', { me: role([], { VEH: 'F', ID: 'F', GAR: 'F' }), until: '[data-panel="garage-visits"] table' });
check('without garage.record "New visit" is not offered', !/New visit/.test(await v.text()));
await v.ctx.close();

console.log('\n§5 a small phone');
for (const [hash, theme] of [['garage', 'light'], ['garage/repeats', 'dark'], ['garage/costs', 'light'], ['garage/garages', 'dark'], ['garage/people', 'light']]) {
  v = await open(hash, { width: 360, theme, until: '[data-panel^="garage-"] table' });
  const w = await v.page.evaluate(() => document.documentElement.scrollWidth);
  check(`#${hash} at 360px, ${theme}: no sideways scroll`, w <= 361 && !v.errs.length, `${w} ${v.errs.join()}`);
  if (hash === 'garage/garages') { await v.page.click('.gr-bar .btn.primary'); const f = await v.page.evaluate(() => document.documentElement.scrollWidth);
    check('…and the form fits too', f <= 361, String(f)); await v.page.screenshot({ path: process.env.SHOT || '/dev/null', fullPage: true }).catch(() => {}); }
  await v.ctx.close();
}

await browser.close(); srv.close();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
