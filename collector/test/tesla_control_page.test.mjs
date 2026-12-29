/* TESLA CONTROL (#tesla-control), in a real browser against made-up cars.
   ─────────────────────────────────────────────────────────────────────────
   The operator, 2026-12-29: Operations "need to be able to see tesla, control
   from here". What must hold:
     §1  the words: a newer place wins, an old one has its age; "not done" and
         "nobody knows" are never the same sentence;
     §2  the list: what the shift needs, which cars take no command and why;
     §3  one car: a press sends once and says how it ended; what opens the car
         is asked about first; the buttons are shut while it works;
     §4  several cars: only what lets nobody in, each car with its own end;
     §5  who: nobody signed in, no right, and what only an Owner may do;
     §6  off: nothing is offered, and it says who turns it on;
     §7  a phone holds it, and the warnings are not folded away. */
import { launchChromium } from './browser.mjs';
import { app } from '../mockapi.mjs';
import { setMockControl } from '../mock_tesla.mjs';
import { endHtml, joinCars, readyLine } from '../api/public/teslacontrol.js';

let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? (pass++, console.log(`  ✓ ${n}`)) : (fail++, console.log(`  ✗ ${n} ${x}`)); };
const text = (h) => String(h).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();

console.log('\n§1 the words');
const F = { cars: [{ plate: 'A1', state: 'online' }, { plate: null, vin_end: '0008', state: 'online' }] };
const last = { lat: 25.1, lng: 55.1, place: 'Deira', place_at: '2026-12-29T05:00:00Z' };
const join = (o, live) => joinCars(F, { cars: [{ plate: 'A1', can: true, why: null, last: o }, { plate: null, vin_end: '0008', can: false, why: 'no plate' }] }, live)[0];
check('the newer of two places is the one shown, and says who gave it', join(last, [{ plate: 'A1', lat: 25.2, lng: 55.2, captured_at: '2026-12-29T06:00:00Z', place: { area: 'Al Quoz' } }]).where.name === 'Al Quoz' && join(last, [{ plate: 'A1', lat: 25.2, lng: 55.2, captured_at: '2026-12-26T06:00:00Z' }]).where.by === 'the car');
check('a tracker with no position is no place, and never 0, 0', join(null, [{ plate: 'A1', lat: null, lng: null, captured_at: '2026-12-29T06:00:00Z' }]).where === null);
check('a car the control answer does not know cannot be controlled', joinCars(F, null, [])[0].can === false && /not met this car/.test(joinCars(F, null, [])[0].why));
const end = (state, said) => text(endHtml({ state, said, ended_at: 'x' }));
check('not done and nobody knows are told apart', /^Not done\. The car is asleep/.test(end('not_done', 'The car is asleep.')) && /^Nobody knows\./.test(end('unknown', 'No answer came.')) && end('done', 'Locked') === 'Locked');
const C = { on: true, key: { ok: true }, spent: { usd: 0 }, limit_usd: 3, totals: { cars: 79, can: 72 } };
check('the headline says what is true now', /^72 of 79 Teslas can be controlled/.test(readyLine(C).claim) && /turned off/.test(readyLine({ ...C, on: false }).claim) && /limit is reached/.test(readyLine({ ...C, spent: { usd: 3 } }).claim) && readyLine({ ...C, key: { ok: false, why: 'W' } }).sub === 'W' && /could not be read/.test(readyLine(null).claim));

const srv = app.listen(0); await new Promise((r) => { srv.once('listening', r); }); const at = `http://127.0.0.1:${srv.address().port}`; const browser = await launchChromium();
const L = Object.fromEntries('VEH LOC ID SYS REV EARN BK DOC GAR HR CT COND SAL ACCUSE'.split(' ').map((k) => [k, 'F']));
const role = (caps, levels = L) => ({ signedIn: true, kind: 'user', mode: 'open', user: { id: 1, name: 'Test Person', email: 'person@example.com' }, roles: ['OPS'], fleets: [{ id: 'ecosine', name: 'Ecosine' }, { id: 'egari', name: 'Egari' }],
  access: { levels, levelsAny: levels, byFleet: { ecosine: levels, egari: levels }, caps, capsAny: caps, fleets: ['ecosine', 'egari'], allScope: true } });
const OPS = role(['tesla.control', 'tesla.open']);
const open = async (hash = 'tesla-control', { me = OPS, width = 1440, ui = 'desktop' } = {}) => {
  const ctx = await browser.newContext({ viewport: { width, height: 900 }, reducedMotion: 'reduce', serviceWorkers: 'block' }); const page = await ctx.newPage(); const errs = []; const sent = [];
  page.on('pageerror', (e) => errs.push(String(e).slice(0, 200))); page.on('request', (r) => { if (r.method() === 'POST' && /\/api\/tesla\//.test(r.url())) sent.push(JSON.parse(r.postData())); });
  if (me) await page.route('**/api/auth/me*', (r) => r.fulfill({ json: me }));
  await page.goto(`${at}/?ui=${ui}#${hash}`, { waitUntil: 'load' }); await page.waitForSelector('[data-panel="tesla-sent"]', { timeout: 20000 });
  return { page, ctx, errs, sent, text: () => page.$eval('#view, #screen, main', (v) => v.innerText.replace(/\s+/g, ' ')), says: () => page.$eval('.tc-says', (v) => v.innerText.replace(/\s+/g, ' ')),
    ended: () => page.waitForFunction(() => document.querySelector('.tc-says')?.innerText && !document.querySelector('.tc-says .tc-going') && !document.querySelector('[data-act]:disabled'), null, { timeout: 15000 }) };
};
const seen = (page, sel) => page.$$eval(sel, (l) => l.filter((x) => x.checkVisibility()).map((x) => x.innerText.replace(/\s+/g, ' ').trim()));

console.log('\n§2 the list');
{
  const v = await open(); const t = await v.text(); check('it renders without an error', !v.errs.length, v.errs.join(' | '));
  check('it opens with how many can be controlled', /22 of 26 Teslas can be controlled from here/.test(t), t.slice(0, 200));
  check('each figure is of the list under it', await v.page.evaluate(() => { const n = (k) => Number(document.querySelector(`[data-kpi="${k}"] .n, [data-key="${k}"] .n`)?.innerText.match(/\d+/)?.[0]); const f = (k) => Number(document.querySelector(`[data-f="${k}"]`)?.innerText.match(/\d+/)?.[0]); return n('tesla-awake') === f('awake') && n('tesla-open') === f('open') && n('tesla-can') === 26 - f('cannot'); }));
  const why = await seen(v.page, '[data-panel="tesla-cannot"] .tc-why'); check('a car that takes no command is listed with its reason, in full', why.length === 3 && why.some((w) => /signed commands.*charging company/.test(w)) && why.some((w) => /Our key is not on this car.*X10014/.test(w)), why.join(' || '));
  await v.page.click('[data-f="cannot"]'); check('a filter shows its cars and no Control button', (await seen(v.page, '[data-panel="tesla-cars"] tbody a.btn')).length === 0 && (await seen(v.page, '[data-panel="tesla-cars"] tbody tr')).length === 4);
  await v.page.click('[data-f="all"]'); await v.page.fill('[aria-label="Find a car"]', 'driver d'); check('a driver can be looked for', (await seen(v.page, '[data-panel="tesla-cars"] tbody tr')).length === 1);
  check('the line about data sources is drawn as one, not bare against the edge', await v.page.evaluate(() => { const b = document.querySelector('#authBanner'); return !b.innerText || (b.classList.contains('authbanner') && parseFloat(getComputedStyle(b).paddingLeft) >= 12); }));
  check('an old reading says it is old', /old: 9 days/.test(await v.text())); await v.ctx.close();
}

console.log('\n§3 one car');
{
  const v = await open('tesla-control/L45235'); check('every group of buttons is drawn', (await v.page.$$('[data-act]')).length === 22);
  await v.page.click('[data-act="lock"]'); await v.page.waitForSelector('.tc-says .tc-going'); check('while it works no button can be pressed', await v.page.$$eval('[data-act]', (b) => b.every((x) => x.disabled)));
  await v.ended(); check('a press sends once, to this car, and says how it ended', v.sent.length === 1 && v.sent[0].action === 'lock' && v.sent[0].plates.join() === 'L45235' && v.sent[0].wake === true && /Lock the doors ✓? ?Locked/.test(await v.says()), JSON.stringify([v.sent, await v.says()]));
  check('and it is in the list of what was sent', /Lock the doors .*Locked/.test((await seen(v.page, '[data-panel="tesla-sent"] tbody tr'))[0]));
  await v.page.click('[data-act="unlock"]'); check('opening the car is asked about first, in full, and nothing has been sent', v.sent.length === 1 && /Anybody standing at the car can then get in\./.test((await seen(v.page, '.tc-ask'))[0] || ''), (await seen(v.page, '.tc-ask')).join());
  await v.page.click('.tc-ask .btn:not(.primary)'); check('Cancel sends nothing', v.sent.length === 1 && !(await v.page.$('.tc-ask')));
  await v.page.click('[data-act="unlock"]'); await v.page.click('[data-go="unlock"]'); await v.ended(); check('agreed: sent with the yes', v.sent.length === 2 && v.sent[1].agreed === true && /Unlocked/.test(await v.says()));
  await v.page.click('[data-act="horn"]'); await v.page.click('[data-go="horn"]'); await v.ended(); check('no answer is said to be no answer, in full', /Nobody knows\. No answer came, so nobody knows whether it happened\. Read the car before you send it again\./.test(await v.says()), await v.says());
  await v.page.click('[data-act="charge_limit"]'); await v.page.fill('.tc-ask input', '300'); await v.page.click('[data-go="charge_limit"]'); await v.page.waitForSelector('.tc-says .note'); check('a number out of range is refused in words', /from 50 to 100/.test(await v.says()), await v.says());
  await v.page.click('[data-act="charge_limit"]'); await v.page.fill('.tc-ask input', '70'); await v.page.click('[data-go="charge_limit"]'); await v.ended(); check('what is typed is what is sent', v.sent.at(-1).args.percent === '70' && /Set the charge limit: 70%/.test(await v.says()));
  await v.page.uncheck('.g-tickrow input'); await v.page.click('[data-act="flash"]'); await v.ended(); check('left unticked, a sleeping car is not woken', v.sent.at(-1).wake === false);
  check('nothing was thrown', !v.errs.length, v.errs.join()); await v.ctx.close();
  const d = await open('tesla-control/T20001'); await d.page.click('[data-act="boot"]'); await d.page.click('[data-go="boot"]'); await d.ended(); check('a car being driven: the reason, and the speed', /Not done\. The car is being driven \(64 km\/h\)\. Nothing was sent to it\./.test(await d.says()), await d.says()); await d.ctx.close();
  const n = await open('tesla-control/X10040'); check('a car that takes no command has the reason in place of buttons', !(await n.page.$('[data-act]')) && /only takes signed commands/.test((await seen(n.page, '[data-panel="tesla-do"]'))[0])); await n.ctx.close();
}

console.log('\n§4 several cars');
{
  const v = await open(); await v.page.check('[data-pick="L45235"]'); await v.page.check('[data-pick="L46174"]'); const opts = await v.page.$$eval('.tc-many select:first-of-type option', (o) => o.map((x) => x.value));
  check('only what lets nobody into a car is offered for several', opts.includes('lock') && !opts.some((o) => ['unlock', 'boot', 'start', 'windows_vent', 'horn'].includes(o)) && /2 cars chosen/.test((await seen(v.page, '.tc-many'))[0]), opts.join());
  await v.page.selectOption('.tc-many select', 'cool_on'); await v.page.click('[data-do="many"]'); await v.page.waitForFunction(() => /1 of 2 cars done\./.test(document.querySelector('.tc-out')?.innerText || ''), null, { timeout: 15000 });
  const out = (await seen(v.page, '.tc-out'))[0]; check('each car has its own end, and the sleeping one is named with its reason', /1 of 2 cars done\./.test(out) && /L46174 !? ?Not done\. The car is asleep\. Nothing was sent to it\./.test(out) && v.sent[0].wake === false && v.sent.length === 1, out);
  await v.page.waitForFunction(() => /Start the cooling/.test(document.querySelector('[data-panel="tesla-sent"]')?.innerText || ''), null, { timeout: 10000 }).catch(() => {});
  check('the answer stays while the list below is new', /Start the cooling/.test((await seen(v.page, '[data-panel="tesla-sent"]'))[0]) && /1 of 2 cars done\./.test((await seen(v.page, '.tc-out'))[0] || '')); await v.ctx.close();
}

console.log('\n§5 who');
{
  const a = await open('tesla-control', { me: null }); let t = await a.text(); check('not signed in: the cars are there, choosing and switching are not, and there is a way to sign in', /sign in first/.test(t) && !(await a.page.$('[data-pick]')) && !(await a.page.$('[data-do="on"], [data-do="off"]')) && !!(await a.page.$('[data-do="signin"]')), t.slice(0, 400)); await a.ctx.close();
  const b = await open('tesla-control/L45235', { me: null }); check('…and no button on a car', !(await b.page.$('[data-act]')) && /sign in first/.test(await b.text())); await b.ctx.close();
  const c = await open('tesla-control/L45235', { me: role([]) }); check('signed in without the right: said, and no button', !(await c.page.$('[data-act]')) && /not open to your role/.test(await c.text())); await c.ctx.close();
  const d = await open('tesla-control/L45235', { me: role(['tesla.control']) }); check('a dispatcher is not offered what opens or starts a car', !(await d.page.$('[data-act="unlock"], [data-act="boot"], [data-act="start"], [data-act="windows_vent"]')) && !!(await d.page.$('[data-act="lock"]'))); await d.ctx.close();
  const e = await open('tesla-control', { me: role(['tesla.control'], { ...L, LOC: '', ID: '' }) }); t = await e.text(); check('a role that may not see places or names is not shown them', !/google\.com\/maps/.test(await e.page.content()) && /not shown to your role/.test(t)); await e.ctx.close();
  const o = await open(); check('Operations may turn it off and not on, and has no limit to change', !!(await o.page.$('[data-do="off"]')) && !(await o.page.$('[data-do="on"]'))); await o.ctx.close();
}

console.log('\n§6 off');
{
  setMockControl({ on: false }); const v = await open(); const t = await v.text(); check('it says it is off, and who turns it on', /Control is turned off/.test(t) && /An Owner turns it on/.test(t) && !(await v.page.$('[data-pick]')), t.slice(0, 300)); await v.ctx.close();
  const c = await open('tesla-control/L45235'); check('…and a car has no button', !(await c.page.$('[data-act]')) && /turned off, so nothing can be sent/.test(await c.text())); await c.ctx.close();
  const o = await open('tesla-control', { me: role(['tesla.control', 'tesla.open', 'tesla.switch']) }); await o.page.fill('.tc-switch input', 'three'); await o.page.click('[data-do="on"]'); check('a limit that is not an amount is not sent', o.sent.length === 0 && /as an amount/.test((await seen(o.page, '.tc-switch'))[0]));
  await o.page.fill('.tc-switch input', '4.50'); await o.page.click('[data-do="on"]'); await o.page.waitForFunction(() => /Control is on/.test(document.querySelector('[data-panel="tesla-switch"]')?.innerText || '')); check('an Owner turns it on with its limit', o.sent[0].on === true && o.sent[0].limit_usd === 4.5 && /US\$4\.50/.test(await o.text())); await o.ctx.close(); setMockControl({ on: true, limit: 3 });
}

console.log('\n§7 a phone');
for (const [ui, hash] of [['desktop', 'tesla-control'], ['desktop', 'tesla-control/L45235'], ['phone', 'tesla-control'], ['phone', 'tesla-control/L45235']]) {
  const v = await open(hash, { width: 360, ui }); const m = await v.page.evaluate(() => ({ over: document.documentElement.scrollWidth - document.documentElement.clientWidth, small: [...document.querySelectorAll('[data-act], .tc-chips .chip')].filter((b) => b.getBoundingClientRect().height < 40).length }));
  check(`${ui} ${hash} at 360px: nothing sideways, buttons a finger can press`, m.over <= 0 && m.small === 0 && !v.errs.length, JSON.stringify([m, v.errs]));
  if (hash.includes('/')) { await v.page.click('[data-act="start"]'); check('…and the warning is there in full', /Whoever sits in the car can drive it away within two minutes\./.test((await seen(v.page, '.tc-ask'))[0] || '')); }
  await v.ctx.close();
}
await browser.close(); srv.close();
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
