/* A CAR'S GARAGE TAB (#vehicle/<plate>/garage), in a real browser.
   ─────────────────────────────────────────────────────────────────────────
     §1  the car's state in one word, who answers for it, its visits, cost to
         date, days off the road and repeats;
     §2  a Tesla's own words: battery, the predicted range with its likely
         span and Tesla's figure beside it, tyres, warnings, warranties, its
         service visits (one not recorded here can be recorded) and
         Supercharger sessions with the server's total;
     §3  a car that is not a Tesla shows no Tesla block and no line about it,
         and either half failing leaves the other standing;
     §4  a role without garage costs or permissions sees neither;
     §5  360px holds it. */
import { launchChromium } from './browser.mjs';
import { app } from '../mockapi.mjs';
import { stateNow } from '../api/public/vehgarage.js';

let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? (pass++, console.log(`  ✓ ${n}`)) : (fail++, console.log(`  ✗ ${n} ${x}`)); };

const srv = app.listen(0); await new Promise((r) => srv.once('listening', r));
const at = `http://127.0.0.1:${srv.address().port}`;
const browser = await launchChromium();
const role = (caps, levels) => ({ signedIn: true, kind: 'user', user: { id: 7, name: 'Test Person', email: 'test@example.test', prefs: {} }, roles: ['OPS'], grants: [], teams: [], stepupFresh: true, mode: 'open',
  fleets: [{ id: 'ecosine', name: 'Ecosine' }, { id: 'egari', name: 'Egari' }], access: { levels, levelsAny: levels, byFleet: { ecosine: levels, egari: levels }, caps, capsAny: caps, scope: ['ecosine', 'egari'], allScope: true, preview: null } });
const LV = { VEH: 'F', ID: 'F', BK: 'F', LOC: 'F', SYS: 'F' };
const open = async (plate, { me = null, width = 1440, theme = 'light', routes = {} } = {}) => {
  const ctx = await browser.newContext({ viewport: { width, height: 900 }, reducedMotion: 'reduce', serviceWorkers: 'block', colorScheme: theme });
  const page = await ctx.newPage(); const errs = []; page.on('pageerror', (e) => errs.push(String(e).slice(0, 200)));
  if (me) await page.route('**/api/auth/me*', (r) => r.fulfill({ json: me }));
  for (const [p, fn] of Object.entries(routes)) await page.route(p, fn);
  await page.goto(`${at}/?ui=desktop#vehicle/${plate}/garage`, { waitUntil: 'load' });
  /* The tab's last act is its source line, drawn once both halves answered. */
  await page.waitForFunction(() => /Garage records/.test(document.querySelector('#pageFoot')?.textContent || ''), null, { timeout: 20000 });
  await page.waitForTimeout(200);
  return { page, ctx, errs, text: async (s = '#view') => (await page.$eval(s, (v) => v.innerText).catch(() => '')).replace(/\s+/g, ' ') };
};
/* The mock's profile says Tesla for every car; this is another make. */
const notTesla = { '**/api/vehicle/profile*': async (r) => {
  const x = await r.fetch(); const j = await x.json();
  if (j.spec) { j.spec.make = 'Toyota'; j.spec.model = 'Camry'; }
  return r.fulfill({ json: j });
} };
const down = (r) => r.fulfill({ status: 500, json: { error: 'down' } });

console.log('\n§1 the car');
check('no answer about the state is not "working"', stateNow(null).word === 'Not known' && stateNow({ state: 'working' }).word === 'Working');
check('out of service with no reason on file says that', /reason not given/.test(stateNow({ state: 'out_of_service', since: '2026-12-20', out: { reason: null } }).sub));
let v = await open('X10002'); let t = await v.text('[data-panel="car-garage-now"]');
check('no error; the state, where and since when', !v.errs.length && /State In a garage Garage A, since /.test(t), v.errs.join('|') + t);
check('who answers for it, days off the road, cost to date and repeats', /Responsible Keeper A/.test(t) && /Days off the road \d+ of the last 30; \d+ this year/.test(t) && /Cost to date AED 1,449\.00/.test(t) && /Done twice 1/.test(t), t);
check('a car in a garage opens its visit; it is not sent to another', /Open the visit/.test(t) && !/Send to a garage/.test(t));
check('its visits, and the repeat with the days between', (await v.page.$$('[data-panel="car-visits"] tbody tr')).length === 2 && /37/.test(await v.text('[data-panel="car-repeats"]')));
check('our register says Tesla and Tesla does not know it: the reason', /This car is not on the Tesla account/.test(await v.text('[data-panel="car-tesla"]')));
await v.ctx.close();

console.log('\n§2 a Tesla');
const plate = (await (await fetch(`${at}/api/tesla/fleet`)).json()).cars[0].plate;
const car = await (await fetch(`${at}/api/tesla/car?plate=${plate}`)).json();
v = await open(plate); t = await v.text('[data-panel="car-tesla"]'); const r = car.car.range;
check('our predicted range, called ours, with Tesla\u2019s beside it', r.basis === 'predicted' && t.includes(`Range ${r.km} km our prediction Tesla says ${r.tesla_km} km`), t);
check('the likely low to high, in the open', t.includes(`Likely between ${r.low_km} to ${r.high_km} km`), t);
check('what the prediction rests on', t.includes(`${r.km_per_pct} km over ${r.samples} drives between charges`), t);
check('the low tyre is named', /front right very low/.test(t));
check('warranties and warnings', /until \d+ \w+( \d{4})? or 80,000 km/.test(await v.text('[data-panel="car-warranties"]')) && /Pull over safely/.test(await v.text('[data-panel="car-alerts"]')));
const links = await v.page.$$eval('[data-panel="car-tesla-service"] tbody tr', (trs) => trs.map((x) => x.querySelector('td:last-child a')?.getAttribute('href')));
check('a Tesla visit we do not hold can be recorded, one we hold opens', links[0].startsWith(`#garage-visit/new/${plate}?tesla_visit_id=${car.services[0].visit_id}&s=tesla_service_visit`) && links[1] === `#garage-visit/${car.services[1].garage_visit_id}`, JSON.stringify(links));
const sc = await v.text('[data-panel="car-supercharges"]');
check('the Supercharger total is the server\u2019s; a session with no cost says so', sc.includes(`AED ${car.supercharge_total.cost}`) && /1 session with no cost given, not in the total/.test(sc) && /not given/.test(sc) && !v.errs.length, sc);
await v.ctx.close();
v = await open('T20001'); t = await v.text('[data-panel="car-tesla"]');
check('an old reading says so above its figures', /This reading is 9 days old\. The car may be different now\./.test(t), t.slice(0, 160));
await v.ctx.close();
v = await open('X10030'); t = await v.text('[data-panel="car-tesla"]');
check('a Tesla that never answered: one line, no empty figures', /has never answered us/.test(t) && !/Battery|0 km/.test(t), t);
await v.ctx.close();

console.log('\n§3 another make, and half an answer');
v = await open('X10008', { routes: notTesla }); t = await v.text();
check('not a Tesla: no Tesla block, no apology', !(await v.page.$('[data-panel="car-tesla"]')) && !/not on the Tesla account|What the car says/.test(t) && /In a garage/.test(t) && !v.errs.length, v.errs.join());
await v.ctx.close();
v = await open(plate, { routes: { '**/api/tesla/car*': down } }); t = await v.text();
check('Tesla failing leaves the garage records standing', /What Tesla says about this car could not be read/.test(t) && /State Working/.test(t), t.slice(-400));
await v.ctx.close();
v = await open(plate, { routes: { '**/api/garage/car*': down } }); t = await v.text();
check('the garage records failing leave Tesla standing', /garage records could not be read/.test(t) && /our prediction/.test(t) && !v.errs.length, v.errs.join());
await v.ctx.close();

console.log('\n§4 a role without costs or permissions');
v = await open(plate, { me: role([], { ...LV, GAR: '' }) });
const parts = []; for (const k of ['car-garage-now', 'car-visits', 'car-tesla-service']) parts.push(await v.text(`[data-panel="${k}"]`));
const all = parts.join(' ');
check('no garage cost, and it says why', !/AED|Cost to date/.test(all) && /garage costs/i.test(all), all.slice(0, 400));
check('no action is offered', !/Send to a garage|Set who|Change who|Record this visit/.test(all) && /not recorded/.test(all), all);
await v.ctx.close();

console.log('\n§5 a small phone');
v = await open(plate, { width: 360, theme: 'dark' });
const w = await v.page.evaluate(() => document.documentElement.scrollWidth);
check('360px: no sideways scroll', w <= 361 && !v.errs.length, String(w));
await v.ctx.close();

await browser.close(); srv.close();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
