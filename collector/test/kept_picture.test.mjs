/* THE PICTURE THAT IS KEPT IS THE ONE ON THE SCREEN (review of 2026-12-30).
   ─────────────────────────────────────────────────────────────────────────
   Every form uploaded with `if (!sha) sha = (await putReceipt(…)).sha256`. The
   answer to a first picture, arriving after a second was chosen, put the first
   one's name back; a signature on a form that checks itself was kept as its first
   stroke. api/public/deposit_core.js keepOne() is the one place that is decided.

   Proved by reverting (each alone, then put back):
     deposit_core.js keepOne(), the second `at !== turn` out  → 1, 2 and 3 fail
     deposit_core.js keepOne(), touch() without `turn += 1`   → 1, 2 and 3 fail
     handover.js, Clear without its event                     → section 3 fails
     entry_form.js, `mine !== turn` after submitEntry out      → section 4 fails

   Run: node test/kept_picture.test.mjs */
import { readFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { launchChromium } from './browser.mjs';
import { app } from '../mockapi.mjs';

let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? (pass++, console.log(`  ✓ ${n}`)) : (fail++, console.log(`  ✗ ${n} ${typeof x === 'string' ? x : JSON.stringify(x)?.slice(0, 400)}`)); };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

console.log('1. one upload, asked for while the picture changes');
{
  globalThis.location = globalThis.location || { origin: 'http://localhost', hash: '', search: '' }; globalThis.localStorage = globalThis.localStorage || { getItem: () => null, setItem() {} };
  const src = readFileSync(new URL('../api/public/deposit_core.js', import.meta.url), 'utf8'); const at = src.indexOf('export function keepOne'); const body = src.slice(at, src.indexOf('\n}\n', at) + 3);
  const { keepOne } = await import(`data:text/javascript,${encodeURIComponent(body)}`);
  const sent = []; const kept = keepOne(async (b) => { sent.push(b); await wait(b === 'first' ? 80 : 10); return b === 'bad' ? { error: 'It was refused.' } : { sha256: `sha-${b}` }; });
  let now = 'first'; const get = async () => now;
  const a = kept.send(get); await wait(20); now = 'second'; kept.touch(); const b = kept.send(get);
  check('the answer to the first picture does not come back after the second was chosen', (await b) === 'sha-second' && (await a) === 'sha-second' && kept.sha === 'sha-second', [await a, await b, kept.sha]);
  const n = sent.length; check('the same picture is sent once', (await kept.send(get)) === 'sha-second' && sent.length === n, sent);
  kept.touch(); now = null; check('nothing chosen: nothing sent', (await kept.send(get)) === null && sent.length === n && kept.sha === null);
  now = 'bad'; kept.touch(); check('what the store refused is said, and nothing is kept', (await kept.send(get).catch((e) => e.message)) === 'It was refused.' && kept.sha === null);
  const files = [...readdirSync(new URL('../api/public/', import.meta.url)).filter((f) => f.endsWith('.js')), 'm/screens.js'].map((f) => [f, readFileSync(new URL(`../api/public/${f}`, import.meta.url), 'utf8')]);
  const loose = files.filter(([f]) => f !== 'deposit_core.js').flatMap(([f, s]) => s.split('\n').filter((l) => /putReceipt\(/.test(l) && !/keepOne\(\(\w+\) => putReceipt\(/.test(l)).map((l) => `${f}: ${l.trim().slice(0, 80)}`));
  check('no form uploads a picture another way', loose.length === 0 && files.filter(([, s]) => /keepOne\(\(/.test(s)).length === 5, loose);
}

const DELAY = 700; const srv = app.listen(0); await new Promise((r) => srv.once('listening', r)); const base = `http://127.0.0.1:${srv.address().port}`;
const browser = await launchChromium();
const open = async (hash, door) => { const p = await browser.newPage({ viewport: { width: 1280, height: 1000 }, serviceWorkers: 'block' }); const ups = new Map(); const asked = [];
  await p.route(door, async (r) => { if (r.request().method() !== 'POST') return r.continue(); const b = r.request().postDataBuffer(); const sha = createHash('sha256').update(b).digest('hex'); ups.set(sha, b); await wait(ups.size === 1 ? DELAY : 60); return r.fulfill({ json: { ok: true, sha256: sha, byte_len: b.length, content_type: 'image/jpeg' } }).catch(() => {}); });
  p.on('request', (r) => { if (r.method() === 'POST' && /\/api\/(cars\/handover|ledger\/entry)/.test(r.url())) asked.push(JSON.parse(r.postData())); });
  await p.goto(`${base}/?ui=desktop#${hash}`, { waitUntil: 'networkidle' }); return { p, ups, asked }; };
const picture = async (p, color) => Buffer.from(await p.evaluate((x) => { const e = document.createElement('canvas'); e.width = 300; e.height = 200; const g = e.getContext('2d'); g.fillStyle = x; g.fillRect(0, 0, 300, 200); return e.toDataURL('image/png').split(',')[1]; }, color), 'base64');
const fillCar = async (p) => { const pick = async (k, i) => { await p.waitForFunction(([a, n]) => document.querySelector(`#view [data-field="${a}"] select`)?.options.length > n, [k, i]); await p.locator(`#view [data-field="${k}"] select`).first().selectOption({ index: i }, { force: true }); };
  await pick('plate', 1); await wait(400); await pick('from', 0).catch(() => {}); await pick('to', 2); const who = p.locator('#view [data-by]').first(); if (await who.count()) await who.click(); };

console.log('2. a photo of the car, replaced while the first one is on its way');
{
  const { p, ups, asked } = await open('handover/new', '**/api/picture/car*'); await fillCar(p); await p.locator('#view [data-field="unsigned"] input').fill('They were in a hurry');
  const file = p.locator('#view [data-field="photo-front"] input[type=file]'); await file.setInputFiles({ name: 'a.png', mimeType: 'image/png', buffer: await picture(p, 'red') });
  await p.waitForFunction(() => true); for (let i = 0; i < 40 && !ups.size; i += 1) await wait(100); await file.setInputFiles({ name: 'b.png', mimeType: 'image/png', buffer: await picture(p, 'green') }); await wait(DELAY + 1600);
  const last = [...ups.keys()].at(-1); check('two pictures went up, and the form holds the second', ups.size === 2 && asked.at(-1)?.photos?.front === last, [ups.size, asked.map((x) => x.photos)]);
  await p.close();
}

console.log('3. a signature drawn in more than one stroke');
{
  const { p, ups, asked } = await open('handover/new', '**/api/picture/car*'); await fillCar(p); await p.locator('#view [data-field="unsigned"] input').fill('The first driver has left');
  /* The box is left first: leaving it clears a check too, and hid that Clear did not. */ await p.locator('#view [data-field="unsigned"] input').blur();
  const c = p.locator('#view [data-field="sign-to"] canvas'); await c.scrollIntoViewIfNeeded(); const b = await c.boundingBox();
  const stroke = async (x0, ms) => { await p.mouse.move(b.x + x0, b.y + 20); await p.mouse.down(); for (let i = 1; i <= 8; i += 1) { await p.mouse.move(b.x + x0 + i * 6, b.y + 20 + i * 9); await wait(ms / 8); } await p.mouse.up(); };
  await stroke(20, 150); for (let i = 0; i < 40 && !ups.size; i += 1) await wait(100); await stroke(110, 300); await stroke(200, 150); await wait(DELAY + 1600);
  const onScreen = createHash('sha256').update(Buffer.from(await p.evaluate(async () => { const x = document.querySelector('#view [data-field="sign-to"] canvas'); return [...new Uint8Array(await (await new Promise((r) => x.toBlob(r, 'image/jpeg', 0.85))).arrayBuffer())]; }))).digest('hex');
  check('the whole signature is kept, not its first stroke', asked.at(-1)?.to_signed === onScreen && ups.size > 1, [asked.at(-1)?.to_signed?.slice(0, 8), onScreen.slice(0, 8), ups.size]);
  const save = p.locator('#view .depactions button', { hasText: /Save the handover/ }); const read = p.locator('#view .depactions button', { hasText: 'I have read it' }); if (await read.isVisible()) await read.click(); const could = await save.isVisible();
  await p.locator('#view [data-field="sign-to"] button', { hasText: 'Clear' }).click(); check('a signature wiped away takes the open Save with it', could && !(await save.isVisible()), could);
  await wait(1500); check('and is not sent any more', asked.at(-1)?.to_signed == null, asked.at(-1)?.to_signed);
  await p.close();
}

console.log('4. cash handed in: an answer to what the form held before');
{
  const { p } = await open('deposits', '**/api/ledger/receipt*'); const f = p.locator('#view .depform').filter({ has: p.locator('.depamount') }).first();
  let held = null; await p.route('**/api/ledger/entry*', async (r) => { const b = JSON.parse(r.request().postData()); held = b; await wait(500); return r.fulfill({ json: { ok: true, dry_run: true, sentence: `AED ${b.amount} for the driver`, entry: { id: null, magnitude: b.amount }, balances: {} } }).catch(() => {}); });
  const name = await p.evaluate(() => document.querySelector('#view .depform datalist')?.options[0]?.value || null); const by = f.locator('.depchip').first(); if (await by.count()) await by.click();
  await f.locator('input[type=search]').first().fill(name || ''); await f.locator('input.depamount').fill('100'); await f.locator('input[type=file]').first().setInputFiles({ name: 'a.png', mimeType: 'image/png', buffer: await picture(p, 'red') }); await f.locator('input[placeholder="What it was for"]').fill('Cash of one week'); await wait(900);
  const look = p.locator('#view .depactions button', { hasText: 'Preview' }).first(); const save = p.locator('#view .depactions button', { hasText: /^Save/ }).first(); await look.click(); for (let i = 0; i < 40 && !held; i += 1) await wait(50);
  await f.locator('input.depamount').fill('1000'); await wait(900); check('Save stays closed: the answer was for AED 100, the form says 1000', held?.amount === 100 && await save.isDisabled(), held);
  held = null; await look.click(); await wait(1200); check('and opens for the answer to what the form holds', held?.amount === 1000 && await save.isEnabled(), held);
  await p.close();
}

await browser.close(); srv.close(); console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
