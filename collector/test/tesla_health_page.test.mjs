/* TESLA HEALTH (#car-health), in a real browser against made-up cars.
   ─────────────────────────────────────────────────────────────────────────
   The operator asked "can we also predict the range from the battery?"
   (2026-12-25). What must hold for that answer to be honest, and for the rest
   of the page:
     §1  the words: a prediction is called ours, Tesla's figure stands beside
         it, and where there is no prediction Tesla's figure is called Tesla's;
         a median check is worded as a median;
     §2  the page: how many cars need something now, what each needs, and a
         soft tyre warning as ONE count with a list, not one alarm a car;
     §3  a reading over 24 hours old says it is old beside every figure;
     §4  Tesla out of reach says so in one sentence, with what fixes it, and
         keeps the last readings with their age;
     §5  an action a person may not take is not offered; 360px holds it. */
import { launchChromium } from './browser.mjs';
import { app } from '../mockapi.mjs';
import { setMockTesla } from '../mock_tesla.mjs';
import * as T from '../api/public/tesla_bits.js';
import { groupNeeds, headline, softTyres } from '../api/public/carhealth.js';

let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? (pass++, console.log(`  ✓ ${n}`)) : (fail++, console.log(`  ✗ ${n} ${x}`)); };
const text = (html) => String(html).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();

console.log('\n§1 the words');
const base = { read_at: '2026-12-25T06:00:00Z', age_h: 2, fresh: true, needs: [] };
const ours = { ...base, range: { km: 212, basis: 'predicted', tesla_km: 265, km_per_pct: 3.42, samples: 14, low_km: 187, high_km: 233, why: null } };
const hers = { ...base, range: { km: 158, basis: 'tesla', tesla_km: 158, km_per_pct: null, samples: 3, low_km: null, high_km: null, why: 'Has 3 of the 5 drives between charges it needs.' } };
check('a prediction is ours, with Tesla\u2019s figure beside it', /212 km our prediction Tesla says 265 km/.test(text(T.rangeHtml(ours))), text(T.rangeHtml(ours)));
check('…and the low to high span is there to open', /187 to 233 km/.test(T.rangeHtml(ours)) && /14 drives/.test(T.rangeHtml(ours)));
check('no prediction: the figure is Tesla\u2019s and says so', /158 km Tesla\u2019s figure our prediction needs more readings/.test(text(T.rangeHtml(hers))), text(T.rangeHtml(hers)));
check('…and never called ours', !/212|our prediction (?!needs)/.test(text(T.rangeHtml(hers))));
check('a car that never answered has no range, not 0 km', text(T.rangeHtml({ read_at: null, range: { km: null, basis: null, tesla_km: null, why: 'The last reading gave no battery level.' } })) === 'never answered');
check('an answered car with no level gives the server\u2019s reason', /gave no battery level/.test(text(T.rangeHtml({ ...base, range: { km: null, basis: null, tesla_km: null, why: 'The last reading gave no battery level.' } }))));
check('a median check is worded as a median', T.rangeCheckWords({ range_check: { cars: 17, stretches: 212, median_error_pct: 6.4 } }) === 'Half of our predictions were within 6.4% of the real distance, over 212 drives.');
check('a mean check says "on average"', /was off by 6\.4% on average/.test(T.rangeCheckWords({ range_check: 6.4 })));
check('no check: nothing is claimed', T.rangeCheckWords({ range_check: null }) === null && T.rangeCheckWords({}) === null);
const old = { ...ours, age_h: 9 * 24, fresh: false };
check('an old reading is marked beside the battery, the range and the tyres', [T.batteryHtml({ ...old, battery: { level: 71, charging: true } }), T.rangeHtml(old),
  T.tyresHtml({ ...old, tyres: { fl: { bar: 2.8 }, fr: { bar: 2.6, warn: 'soft' }, rl: { bar: 2.8 }, rr: { bar: 2.8 }, warn: 'soft' } })].every((h) => /old reading, 9 days ago/.test(text(h))));
check('…and an old "charging" is past, never now', /was charging then/.test(T.batteryHtml({ ...old, battery: { level: 71, charging: true } })));
check('the low tyre is named in words', T.tyreWords({ fl: {}, fr: { warn: 'hard' }, rl: { warn: 'soft' }, rr: {} }).map((w) => w.text).join('|') === 'front right very low|rear left a little low');
const byKm = T.warrantyWords({ state: 'expired', until_day: '2028-01-29', until_km: 80000, ended_at: '2026-11-15T08:00:00Z' }, '2026-12-25');
check('a warranty over before its date ended by kilometres', byKm.ended && /ended by kilometres on 15 Nov/.test(byKm.text), byKm.text);
check('a warranty over by date does not claim kilometres', !/kilometres/.test(T.warrantyWords({ state: 'expired', until_day: '2026-01-29' }, '2026-12-25').text));
const g = groupNeeds([{ plate: 'A', needs: [{ code: 'tyre_soft', severity: 'soon', since: '2026-12-02' }, { code: 'tyre_hard', severity: 'now' }] },
  { plate: 'B', needs: [{ code: 'tyre_soft', severity: 'soon', since: '2026-12-01' }] }], 'soon');
check('needs are grouped by what is needed, longest first', g.length === 1 && g[0].rows.map((x) => x.car.plate).join('') === 'BA');
const S = (plate, bar, fresh = true, warn = 'soft') => ({ plate, fresh, needs: [], tyres: { fl: { bar, warn }, fr: { bar: 2.9 }, rl: { bar: 2.9 }, rr: { bar: 2.9 }, warn } });
const sg = softTyres([S('A', 2.7), S('B', 2.6), S('C', 2.5, false), S('D', 2.1, true, 'hard')]);
check('the soft tyre list is the fresh ones the count is of, softest first', sg.rows.map((x) => x.car.plate).join('') === 'BA' && sg.rows[0].need.text === 'Front left a little low, lowest 2.6 bar' && softTyres([S('C', 2.5, false)]) === null, JSON.stringify(sg.rows.map((x) => x.need.text)));
check('a silent fleet is not a healthy one', /4 cars gave no reading/.test(headline({ cars: [{ needs: [], fresh: true }], totals: { stale: 3, never_answered: 1 } }).sub));

const srv = app.listen(0); await new Promise((r) => srv.once('listening', r));
const at = `http://127.0.0.1:${srv.address().port}`;
const browser = await launchChromium();
const open = async ({ me = null, width = 1440, theme = 'light' } = {}) => {
  const ctx = await browser.newContext({ viewport: { width, height: 900 }, reducedMotion: 'reduce', serviceWorkers: 'block', colorScheme: theme });
  const page = await ctx.newPage(); const errs = []; page.on('pageerror', (e) => errs.push(String(e).slice(0, 200)));
  if (me) await page.route('**/api/auth/me*', (r) => r.fulfill({ json: me }));
  await page.goto(`${at}/?ui=desktop#car-health`, { waitUntil: 'load' });
  await page.waitForFunction(() => /Every Tesla|has been read yet|lists no car/.test(document.querySelector('#view')?.innerText || ''), null, { timeout: 20000 });
  return { page, ctx, errs, text: () => page.$eval('#view', (v) => v.innerText) };
};
const role = (caps, levels) => ({ signedIn: true, user: { id: 'u1', name: 'Test Person', email: 'test@example.com' }, access: { levels, levelsAny: levels, byFleet: { ecosine: levels, egari: levels }, caps, capsAny: caps, fleets: ['ecosine', 'egari'] } });

console.log('\n§2 the page');
let v = await open(); let t = await v.text();
check('it renders without an error', !v.errs.length, v.errs.join(' | '));
check('it opens with how many need something now', /2 Teslas need something now/.test(t), t.slice(0, 300));
const need = (code) => v.page.$eval(`[data-need="${code}"]`, (n) => ({ tag: n.tagName, open: n.open ?? null, n: n.querySelectorAll('.th-need').length, seen: [...n.querySelectorAll('.th-need')].filter((x) => x.checkVisibility()).length, head: n.querySelector('.th-group-h').innerText }));
const soft = await need('tyre_soft'); const hard = await need('tyre_hard');
check('soft tyres are one count with a list to open', soft.tag === 'DETAILS' && soft.open === false && soft.n > 10 && soft.n === (await (await fetch(`${at}/api/tesla/fleet`)).json()).totals.tyre_soft && soft.seen === 0 && new RegExp(`${soft.n} cars`).test(soft.head), JSON.stringify(soft));
check('a hard tyre is drawn open, with its car', hard.seen === 1, JSON.stringify(hard));
const btn = await v.page.$eval('[data-need="tyre_hard"] a.btn', (a) => ({ href: a.getAttribute('href'), text: a.innerText }));
check('it can be sent to a garage from here', /^#garage-visit\/new\/[A-Z]\d+$/.test(btn.href), JSON.stringify(btn));
check('a car Tesla already has asks for the visit to be recorded', /Record the visit/.test(await v.page.$eval('[data-need="in_service"] a.btn', (a) => a.innerText)));
check('every row of a need stays whole: nothing folds the button away', await v.page.$$eval('.th-need', (rows) => rows.filter((r) => r.checkVisibility()).every((r) => { const act = r.querySelector('.th-n-act'); return (!act.textContent.trim() || act.getBoundingClientRect().height > 20) && r.scrollHeight <= r.clientHeight + 2; })));
/* An empty battery needs a charger, not a garage; a car a garage already has
   keeps its link, whatever the need. */
const lows = await v.page.$$eval('[data-need="battery_low"] .th-n-act, [data-need="not_reporting"] .th-n-act', (x) => x.map((a) => a.innerText.trim()));
check('a car that only needs charging, or a signal, is not offered a garage', lows.length > 0 && !lows.some((x) => /Send to a garage/.test(x)), JSON.stringify(lows));
const row = (p) => v.page.$$eval('[data-panel="tesla-cars"] tbody tr', (trs, q) => trs.find((r) => r.innerText.includes(q))?.innerText.replace(/\s+/g, ' '), p);
check('a car already in a garage links to its visit', /at Garage C/.test(await row('X10018')), await row('X10018'));
check('a car with no plate says so and shows only the end of its VIN', /No plate yet VIN ends 0008/.test(await row('0008')) && !/[A-HJ-NPR-Z0-9]{17}/.test(t));
check('how good the prediction is stands over the table', /Half of our predictions were within 6\.4%/.test(t));

/* The worst car on the first real page had its line printed blank: three tyres
   named in one sentence is over fifteen words, and the fold layer took it for
   an explanation. Watched failing without data-fx="keep". */
{
  const x = await browser.newContext({ viewport: { width: 1440, height: 900 }, serviceWorkers: 'block' }); const p = await x.newPage();
  await p.route('**/api/tesla/fleet*', async (r) => { const resp = await r.fetch(); const d = await resp.json(); const n = d.cars.flatMap((c) => c.needs).find((c) => c.code === 'tyre_hard');
    n.text = 'Tyre pressure very low: front right 2.0 bar, rear left 1.5 bar, rear right 1.9 bar, front left 1.8 bar'; return r.fulfill({ response: resp, json: d }); });
  await p.goto(`${at}/?ui=desktop#car-health`, { waitUntil: 'load' }); await p.waitForSelector('[data-need="tyre_hard"] .th-n-what', { state: 'attached' }); await p.waitForTimeout(600);
  check('a car with four very low tyres says so in full', await p.$eval('[data-need="tyre_hard"] .th-n-what', (n) => n.checkVisibility() && /front left 1\.8 bar/.test(n.innerText)));
  await x.close();
}

console.log('\n§3 old readings');
const stale = await row('T20001');
check('the silent car says old beside each of its figures', (stale.match(/old reading, 9 days ago/g) || []).length === 3 && /old: 9 days/.test(stale), stale);
check('the car that never answered shows no 0%, no 0 km and no 0 bar', !/\b0(\.0)?( ?km|%)/.test(await row('X10030') || 'missing 0%'), await row('X10030'));
await v.ctx.close();

console.log('\n§4 Tesla out of reach');
for (const [st, say] of [['no_token', /Tesla is not being read.*GitHub job .Tesla token. saves a new one every 4 hours.*run that job by hand.*last readings, from/], ['refused', /Tesla refused our key.*GitHub job .Tesla token./], ['error', /Tesla could not be read at the last try.*last readings, from.*503/], ['never', /No Tesla has been read yet/]]) {
  setMockTesla(st); v = await open(); t = (await v.text()).replace(/\s+/g, ' ');
  check(`${st}: one sentence, with what fixes it`, say.test(t) && !v.errs.length, t.slice(0, 260));
  if (st !== 'never') check(`${st}: old readings are not called "nothing to do"`, /No reading is new enough to say what is needed now/.test(t) && !/need something now|Nothing to do now|No Tesla is asking/.test(t), t.slice(0, 200));
  if (st !== 'never') check(`${st}: no count of low tyres or batteries is claimed, not even 0`, /Tyre very low \S? ?No reading from the last day/.test(t) && /Battery low \S? ?No reading from the last day/.test(t), t.slice(300, 700));
  if (st !== 'never') check(`${st}: the last readings stay, and none is called fresh`, /Every Tesla: 26/.test(t) && /old reading, 4 days ago/.test(t) && !/our prediction Tesla says \d+ km (?!old)/.test(t));
  else check('never: no tile claims a count of cars', !/Reading from the last day/.test(t));
  await v.ctx.close();
}
setMockTesla(null);

console.log('\n§5 who may act, and a small phone');
v = await open({ me: role([], { VEH: 'F', ID: 'F' }) }); t = await v.text();
check('without the permission no button is offered', !/Send to a garage|Record the visit/.test(t) && /need something now/.test(t));
check('…and without garage costs no service cost is shown', !/AED 1,260\.50/.test(t));
await v.ctx.close();
v = await open({ width: 360, theme: 'dark' });
check('360px: no sideways scroll, no error', !v.errs.length && await v.page.evaluate(() => document.documentElement.scrollWidth <= 361), String(await v.page.evaluate(() => document.documentElement.scrollWidth)));
const wait = await v.page.evaluate(async () => {
  const { renderCarHealth } = await import('/carhealth.js'); const box = document.createElement('div'); document.body.append(box);
  box.innerHTML = '<i class="wait"></i>'; await renderCarHealth(box);
  const n = [box.querySelectorAll('.wait').length, box.querySelectorAll('[data-panel]').length]; box.remove(); return n;
});
check('what the phone shell left in the box while waiting is cleared', wait[0] === 0 && wait[1] > 2, String(wait));
await v.ctx.close();

await browser.close(); srv.close();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
