/* THE GARAGE SCREENS, WHERE A REVIEW FOUND THEM WRONG (2026-12-25)
   ─────────────────────────────────────────────────────────────────────────
   Each of these passed the builders' tests, because the made-up garage
   (mock_garage.mjs) answered differently from the server, or because nobody
   opened the page as somebody who holds less than everything. So they are
   walked here on the REAL routes over the real schema, behind the real
   response cache, and as a role through the server's own shaper:

     1  a save, and the next read, with the cache in front
     2  what an earlier repair's warranty is said to be: five real answers
     3  a Tesla visit too old for a question, recorded from the car's page
     4  the back time and the kilometres of a finished visit, put right
     5  what a role is not shown: said, never "none given", never a map of 0,0
     6  a Tesla that Tesla does not list is not called "not a Tesla"

   Made-up cars, people and places only. */
import { PGlite } from '@electric-sql/pglite';
import { applySchema } from './schema.mjs';
import { mountAll } from './mount.mjs';
import { app as mock } from '../mockapi.mjs';
import { launchChromium } from './browser.mjs';
import { responseCache } from '../api/cache.js';
import { shapeBody } from '../api/access/shape.js';
import { lookupEntry } from '../api/access/manifest.js';
import { ROLES } from '../api/public/access_model.js';
import { today, addDays, localBox } from '../api/public/garage_ui.js';

let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? (pass++, console.log(`  ✓ ${n}`)) : (fail++, console.log(`  ✗ ${n} ${typeof x === 'string' ? x : JSON.stringify(x)}`)); };

const pg = new PGlite(); await applySchema(pg);
const q = (t, p) => pg.query(t, p).then((r) => r.rows);
const at = (ago, hm = '10:00') => new Date(`${addDays(today(), -ago)}T${hm}:00+04:00`).toISOString();
/* Plates the made-up fleet has too, so the frame of the car's page is there. */
const [ENDED, BY_KM, OVER_KM, NONE, HELD, OLD_TESLA, UNLISTED] = [2, 3, 4, 5, 6, 7, 8].map((n) => `X100${String(n).padStart(2, '0')}`);
for (const p of [ENDED, BY_KM, OVER_KM, NONE, HELD]) await q(`INSERT INTO vehicle (plate, fleet_id, make, model, year, vin) VALUES ($1,'ecosine','Make','Model',2023,$2)`, [p, `MADEUPVIN0${p}`]); // our car list is the cars with a VIN
const VIN = 'MADEUPVIN0T000007';
await q(`INSERT INTO vehicle (plate, fleet_id, make, model, year, vin) VALUES ($1,'ecosine','Tesla','Model Y',2023,$2), ($3,'ecosine','Tesla','Model 3',2023,$4)`, [OLD_TESLA, VIN, UNLISTED, 'MADEUPVIN0T000008']);
await q(`INSERT INTO tesla_vehicle (vin, state, listed) VALUES ($1,'online',true)`, [VIN]);
await q(`INSERT INTO tesla_reading (vin, read_at, battery_level) VALUES ($1, now() - interval '2 hours', 71)`, [VIN]);
await q(`INSERT INTO tesla_service_visit (visit_id, vin, status, checked_in_at, completed_at, place, work, total, currency) VALUES ('sv-9',$1,'completed',$2,$3,'Made-up centre',$4,315,'AED')`,
  [VIN, at(120), at(118, '17:00'), JSON.stringify([{ code: 'x', description: 'Arm replaced', pay_type: 'customer' }])]);
await q(`INSERT INTO tesla_supercharge (session_id, vin, started_at, stopped_at, place, kwh, currency, cost_incl_vat) VALUES ('sc-1',$1,$2,$3,'Made-up charger',31,'AED',44.5)`, [VIN, at(9, '10:00'), at(9, '10:30')]);

const cache = responseCache({ pool: { query: (t, p) => pg.query(t, p) }, ttlMs: 30000 });
const real = await mountAll(pg, { pre: (app) => app.use('/api', cache) }); cache.setPort(real.port);
const srv = mock.listen(0); await new Promise((r) => srv.once('listening', r)); const base = `http://127.0.0.1:${srv.address().port}`; const api = `http://127.0.0.1:${real.port}`;
const post = async (p, b) => { const r = await fetch(api + p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ by: 'ahsan', ...b }) }); const j = await r.json(); if (r.status >= 400) console.log('  refused', p, JSON.stringify(j).slice(0, 200)); return j; };
const get = async (p) => (await fetch(api + p)).json();

const browser = await launchChromium();
const open = async (role = null) => {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce', serviceWorkers: 'block' }); const page = await ctx.newPage(); const errs = []; page.on('pageerror', (e) => errs.push(String(e).slice(0, 200)));
  const r = ROLES.find((x) => x.code === role); const lv = r ? { ...r.levels } : null;
  if (r) await page.route('**/api/auth/me*', (x) => x.fulfill({ json: { signedIn: true, kind: 'user', user: { id: 7, name: 'Test Person', email: 'test@example.test', prefs: {} }, roles: [role], grants: [], teams: [], stepupFresh: true, mode: 'required',
    fleets: [{ id: 'ecosine', name: 'Ecosine' }, { id: 'egari', name: 'Egari' }], access: { levels: lv, levelsAny: lv, byFleet: { ecosine: lv, egari: lv }, caps: [...r.caps], capsAny: [...r.caps], scope: ['ecosine', 'egari'], allScope: true, preview: null } } }));
  await page.route(/\/api\/(garage|tesla)\//, async (x) => {
    const u = new URL(x.request().url()); const resp = await x.fetch({ url: `${api}${u.pathname}${u.search}` });
    if (!r || x.request().method() !== 'GET') return x.fulfill({ response: resp });
    return x.fulfill({ response: resp, json: shapeBody(await resp.json(), lookupEntry('GET', u.pathname), lv).body });
  });
  const words = async (sel = '#view') => ((await page.locator(sel).first().innerText().catch(() => '')) || '').replace(/\s+/g, ' ').trim();
  return { page, errs, words, go: async (hash) => { await page.goto(`${base}/?ui=desktop#${hash}`, { waitUntil: 'networkidle' }); await page.waitForTimeout(500); }, close: () => ctx.close() };
};
const box = (k) => `[data-field="${k}"] :is(input:not(.tl-i),select,textarea)`;

console.log('§1 a save and the next read');
const g = await post('/api/garage/garage', { name: 'Garage A', kind: 'mechanical', contact_name: 'Contact One', contact_phone: '+971500000001', places: [{ label: 'The yard', lat: 25.2, lng: 55.3, radius_m: 150 }] });
const first = await get('/api/garage/visits?state=open'); const road = await get('/api/garage/off-road'); await get('/api/tesla/fleet');
const past = async (plate, { line = {}, out = null, hm = '17:00' } = {}) => {
  const v = await post('/api/garage/visit', { plate, kind: 'maintenance', work_type: 'brakes', garage_id: g.id, in_at: at(81), back_at: at(80, hm), km_in: out == null ? undefined : out - 10 });
  if (out != null) await post('/api/garage/visit/update', { id: v.id, km_out: out });
  await post('/api/garage/line', { visit_id: v.id, work_type: 'brakes', description: 'Pads', parts: 100, labour: 50, vat: 7.5, ...line }); return v.id;
};
const again = async (plate, km) => (await post('/api/garage/visit', { plate, kind: 'maintenance', work_type: 'brakes', garage_id: g.id, in_at: at(1), km_in: km })).id;
const firstEnded = await past(ENDED, { line: { warranty_months: 1 } }); const ended = await again(ENDED);
const after = await get('/api/garage/visits?state=open'); const road2 = await get('/api/garage/off-road');
check('a visit just opened is on the list the next read brings, not the list from before the save', !first.rows.length && after.rows.some((r) => Number(r.id) === Number(ended)), { before: first.rows.length, after: after.rows.length });
check('…and on Off the road', !road.rows.some((r) => r.visit) && road2.rows.some((r) => r.plate === ENDED && Number(r.visit?.id) === Number(ended)));
await q(`INSERT INTO tesla_alert (vin, name, at, text) VALUES ($1,'MADE_1',$2,'Made-up fault/Service is required')`, [VIN, at(1)]);
check('a warning that landed since is on Tesla’s next answer', JSON.stringify(await get('/api/tesla/fleet')).includes('Made-up fault'));

console.log('§2 what the first repair still promises');
await past(BY_KM, { line: { warranty_km: 5000 }, out: 10000 }); const byKm = await again(BY_KM, 12000);
await past(OVER_KM, { line: { warranty_km: 5000 }, out: 10000 }); const over = await again(OVER_KM, 20000);
await past(NONE); const none = await again(NONE);
await past(HELD, { line: { warranty_months: 3 } }); const held = await again(HELD);
{
  const v = await open(); const said = async (id) => { await v.go(`garage-visit/${id}`); return v.words('[data-warn="repeat"]'); };
  const answer = async (id) => (await get(`/api/garage/visit?id=${id}`)).visit.repeat_of;
  let t = await said(ended); const a = await answer(ended);
  check('the server leaves the days out of an ended promise, so the page must not read them as "none"', a.warranty_left_days === null && a.under_warranty === false, a);
  check('an ended warranty is said to have ended', /same work was done 79 days before, at Garage A\. Its warranty had ended when the car came in\./.test(t), t);
  t = await said(byKm); check('one held by kilometers is asked for', /still under warranty when the car came in, by kilometers\. Ask them to do it free\./.test(t), t);
  t = await said(over); check('one past its kilometres has ended', /Its warranty had ended/.test(t), t);
  t = await said(none); check('none written down is not called ended', /Nothing here says it is still under warranty\. Ask the garage before paying\./.test(t), t);
  t = await said(held); check('one held by months names the days', /still under warranty when the car came in, with \d+ days? left\. Ask them to do it free\./.test(t), t);
  await v.go('garage/repeats'); t = await v.words();
  check('Work that came back says the same of each', (t.match(/Yes, ask the garage/g) || []).length === 2 && /not known/.test(t), t.slice(0, 900));
  check('nothing was thrown', !v.errs.length, v.errs.join(' | ')); await v.close();
}

console.log('§3 a Tesla visit older than the questions reach');
{
  const v = await open(); await v.go(`vehicle/${OLD_TESLA}/garage`);
  check('there is no question about it', !(await get('/api/garage/off-road')).suggestions.some((s) => s.plate === OLD_TESLA && s.kind === 'tesla_service_visit'));
  await v.page.locator('#view a', { hasText: 'Record this visit' }).first().click(); await v.page.waitForTimeout(900);
  const got = await v.page.evaluate(([i, b, r]) => [i, b, r].map((s) => document.querySelector(s)?.value ?? null), [box('in_at'), box('back_at'), box('reason')]);
  check('the form is filled in from Tesla’s own visit', got[0] === localBox(at(120)) && got[1] === localBox(at(118, '17:00')) && /Made-up centre: Arm replaced/.test(got[2] || ''), got);
  check('and says so, never that it was answered', /Filled in from Tesla.s own visit at Made-up centre/.test(await v.words()) && !/answered already/.test(await v.words()), (await v.words()).match(/.{0,60}(Filled|answered|could not be read).{0,160}/g));
  await v.page.selectOption(box('work_type'), 'suspension'); await v.page.click('[data-by="hossam"]'); await v.page.click('#view .depactions .btn.primary'); await v.page.waitForTimeout(900);
  const [r] = await q(`SELECT id, state, in_at, back_at, tesla_visit_id FROM garage_visit WHERE plate = $1`, [OLD_TESLA]);
  check('saved, it is Tesla’s visit, over, on Tesla’s days', r?.tesla_visit_id === 'sv-9' && r.state === 'back' && new Date(r.in_at).toISOString() === at(120) && new Date(r.back_at).toISOString() === at(118, '17:00'), r);
  await v.go(`garage-visit/new/${OLD_TESLA}?tesla_visit_id=sv-9`); check('asked again, it links to the visit', /already recorded\. Open it/.test(await v.words()), (await v.words()).slice(0, 300));
  await v.go(`garage-visit/new/${OLD_TESLA}?tesla_visit_id=gone`); check('one that cannot be read is not pretended', /could not be read here/.test(await v.words()));
  check('nothing was thrown', !v.errs.length, v.errs.join(' | ')); await v.close();
}

console.log('§4 a finished visit put right');
{
  const v = await open(); await v.go(`garage-visit/${firstEnded}`); await v.page.click('[data-open="edit"]'); await v.page.waitForTimeout(500);
  await v.page.fill(box('back_at'), localBox(at(79, '12:00'))); await v.page.fill(box('km_out'), '45210'); await v.page.click('#view .g-under:not(:empty) [data-by="hossam"]').catch(() => null);
  await v.page.click('#view .g-under:not(:empty) .depactions .btn.primary'); await v.page.waitForTimeout(900);
  const [r] = await q('SELECT state, back_at, km_out::float8 AS km FROM garage_visit WHERE id = $1', [firstEnded]);
  check('the day it was back and its kilometres are corrected', r.state === 'back' && new Date(r.back_at).toISOString() === at(79, '12:00') && r.km === 45210, r);
  const t = await v.words(); check('and the page says both changes in words', /after 2 days at Garage A/.test(t) && /45,?210/.test(t) && !/back_at|km_out/.test(t), t.slice(0, 200) + t.slice(-500));
  await q(`UPDATE garage_visit SET in_at = $2 WHERE id = $1`, [firstEnded, at(79, '08:00')]); await v.go('garage'); await v.go(`garage-visit/${firstEnded}`); const s = await v.words();
  check('in and out on one day: no "0 days", and a finished one never says today', /the same day it went in/.test(s) && !/\b0 days\b|\bToday\b/.test(s), s.slice(0, 400)); await v.close();
}

console.log('§5 what a role is not shown');
for (const [code, sees] of [['FIN', { place: false }], ['TEC', { phone: false }]]) {
  const v = await open(code); await v.go('garage/garages'); const t = await v.words('[data-panel="garage-list"]');
  const links = await v.page.$$eval('[data-panel="garage-list"] a[href]', (x) => x.map((a) => a.getAttribute('href')));
  check(`${code}: no link to a place on earth nobody chose`, !links.some((h) => /query=(0,0|null|NaN)/.test(h)), links);
  if (sees.place === false) check(`${code}: the place is named, and why there is no map`, /The yard not shown to your role/.test(t), t.slice(0, 400));
  if (sees.phone === false) check(`${code}: the phone is withheld, not missing`, /phone not shown to your role/.test(t) && !/none given/.test(t) && !links.some((h) => /^tel:/.test(h)), t.slice(0, 400));
  await v.go(`vehicle/${OLD_TESLA}/garage`); const s = await v.words();
  if (sees.place === false) check(`${code}: where it charged is withheld, not "not given"`, /Supercharger sessions When Where.{0,60}not shown to your role/.test(s), s.match(/.{0,80}(Supercharger sessions|not given).{0,200}/g));
  check(`${code}: nothing was thrown`, !v.errs.length, v.errs.join(' | ')); await v.close();
}

console.log('§6 a Tesla that Tesla does not list');
{
  const v = await open(); await v.go('off-road'); const row = await v.page.$$eval('#view table tbody tr', (r, p) => r.find((x) => x.textContent.includes(p))?.textContent.replace(/\s+/g, ' ') || null, UNLISTED);
  check('it is a Tesla with no reading, not another make', /no reading from Tesla/.test(row || '') && !/not a Tesla/.test(row || ''), row || 'no row'); await v.close();
}

console.log('§6b an old reading is never said as now');
{
  await q(`INSERT INTO tesla_vehicle (vin, state, listed) VALUES ('MADEUPVIN0T000008','offline',true)`);
  await q(`INSERT INTO tesla_reading (vin, read_at, battery_level, usable_battery_level, battery_range_km, charging_state, charge_limit) VALUES ('MADEUPVIN0T000008', now() - interval '146 hours', 41, 40, 170, 'Charging', 80)`);
  const { id } = await post('/api/garage/visit', { plate: UNLISTED, kind: 'maintenance', work_type: 'electrical', garage_id: g.id, in_at: at(1) });
  const v = await open(); await v.go(`garage-visit/${id}`); const t = await v.words('[data-panel="garage-tesla"]');
  check('a visit says how old the car’s reading is, and what it was doing then', /This reading is 6 days old\. The car may be different now\./.test(t) && /was charging then/.test(t) && !/\bnow\b(?!\.)/i.test(t), t.slice(0, 500));
  check('…and Off the road too', /41%.*an old reading/.test(await (async () => { await v.go('off-road'); return v.words(); })())); await v.close();
}

console.log('§7 a mark beside every wrong word, and a finger’s width to press');
{
  /* The rule bin/render-audit.mjs calls semantic-no-glyph: red and green are
     for a figure against a target, with an arrow. A state is words and a mark. */
  const v = await open(); const seen = [];
  for (const h of ['off-road', 'garage/repeats', `garage-visit/${ended}`, 'car-health']) { await v.go(h);
    seen.push(...await v.page.evaluate(() => { const c = document.createElement('i'); document.body.append(c); const of = (t) => { c.style.color = `var(${t})`; return getComputedStyle(c).color; }; const red = [of('--sem-neg'), of('--sem-pos'), of('--critical'), of('--good')];
      const r = [...document.querySelectorAll('#view .g-bad, #view .th-bad, #view .th-good, #view .g-good, #view .th-w-hard')].filter((x) => x.checkVisibility()).map((x) => ({ t: x.textContent.slice(0, 40), red: red.includes(getComputedStyle(x).color), mark: /[!\u2713]/.test(getComputedStyle(x, '::before').content) })); c.remove(); return r; })); }
  check('no wrong word is said by its colour alone', seen.length >= 3 && seen.every((x) => x.mark && !x.red), JSON.stringify(seen.slice(0, 6)));
  await v.page.setViewportSize({ width: 390, height: 844 }); await v.go('garage/garages'); await v.page.click('.gr-bar .btn.primary'); await v.page.waitForTimeout(300);
  const small = await v.page.$$eval('[data-panel="garage-form"] button', (b) => b.filter((x) => x.checkVisibility() && x.getBoundingClientRect().height < 44).map((x) => x.innerText));
  check('every button of the garage form is 44 px high on a phone', !small.length, small.join(', ')); await v.close();
}
await browser.close(); srv.close(); await real.close?.();
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
