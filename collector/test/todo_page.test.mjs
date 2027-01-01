/* THE TO DO PAGE, USED BY A PERSON'S HANDS over the practice server.
   ───────────────────────────────────────────────────────────────────────
   api/public/todo.js, mock_todo.mjs, the driver filter of api/public/trips.js
   and the app's own panel on Collection health (api/public/sources.js): a
   visitor says which job to look at and finds it kept, a line opens the list it
   counts, one list that failed is named, an address is added, changed, sent a
   test and taken off. Made-up people and addresses; the practice server sends
   nothing.

   Taken out, watched to fail, put back, 2026-12-28:
     todo.js, the store of the chosen job           → section 1, "kept"
     todo.js, `failed` not handed to todoLine()     → section 3
     todo.js, li.dataset.fx = 'keep'                → section 1, a line is folded
     trips.js, `driver` not read from the address   → section 2
     sources.js, the panel without its first line   → section 6 */
import { app as mock } from '../mockapi.mjs';
import { launchChromium, pressed } from './browser.mjs';
import { ROLES } from '../api/public/access_model.js';

let pass = 0; let fail = 0;
const check = (n, ok, x = '') => { if (ok) { pass += 1; console.log(`  ✓ ${n}`); } else { fail += 1; console.log(`  ✗ ${n} ${typeof x === 'string' ? x : JSON.stringify(x)}`); } };
const srv = mock.listen(0); await new Promise((r) => srv.once('listening', r)); const base = `http://127.0.0.1:${srv.address().port}`;
const mode = (m, o = {}) => fetch(`${base}/api/__todo`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ mode: m, ...o }) });
const browser = await launchChromium();
const open = async ({ role = null, width = 1500, theme = 'light', ui = 'desktop' } = {}) => {
  const ctx = await browser.newContext({ viewport: { width, height: 900 }, reducedMotion: 'reduce', serviceWorkers: 'block' }); await ctx.addInitScript((t) => { try { localStorage.setItem('theme', t); } catch { /* none */ } }, theme);
  const page = await ctx.newPage(); const errs = []; page.on('pageerror', (e) => errs.push(e.message));
  const r = ROLES.find((x) => x.code === role); const lv = r ? { ...r.levels } : null;
  if (r) {
    await page.route('**/api/auth/me*', (x) => x.fulfill({ json: { signedIn: true, kind: 'user', user: { id: 7, name: 'Test Person', email: 'test@example.test', prefs: {} }, roles: [role], grants: [{ role, fleets: null }], preview: null, owner: role === 'OWN', enforced: true,
      fleets: [{ id: 'ecosine', name: 'Ecosine' }, { id: 'egari', name: 'Egari' }], access: { levels: lv, levelsAny: lv, byFleet: { ecosine: lv, egari: lv }, caps: [...(r.caps || [])], capsAny: [...(r.caps || [])], scope: null } } }));
    await page.route(/\/api\/to-do(\?|$)/, async (x) => { const d = await (await x.fetch()).json(); const every = role === 'OWN'; return x.fulfill({ json: { ...d, signed_in: true, roles: [role], everybody: every, items: every ? d.items : d.items.filter((i) => i.owners.includes(role)) } }); });
  }
  const words = async (sel = '#view') => ((await page.locator(sel).first().innerText().catch(() => '')) || '').replace(/\s+/g, ' ').trim();
  /* From an empty page: the same address again would not load anything. */
  const go = async (hash) => { await page.goto('about:blank'); await page.goto(`${base}/?ui=${ui}#${hash}`, { waitUntil: 'load' }); await page.waitForLoadState('networkidle', { timeout: 5000 }).catch(() => {}); await page.waitForTimeout(400); };
  return { page, errs, words, go, close: () => ctx.close() };
};
const keys = (page, sel) => page.locator(`${sel} .td-row`).evaluateAll((l) => l.map((e) => e.dataset.key));

console.log('\n1. a visitor, and the cash desk');
const V = await open(); const { page, words, go } = V; await go('to-do');
check('before a job is chosen, everybody’s lines by job', /things are waiting for the people who work here, 5 of them late/.test(await words()) && (await page.locator('.td-job').count()) >= 6, (await words()).slice(0, 300));
await page.locator('.td-look select').selectOption('CLK'); await page.waitForTimeout(700);
check('the cash desk: three things, one late, and no other job’s', /3 things are waiting for you, 1 of them late\./.test(await words()) && (await page.locator('.td-job').count()) === 0, (await words()).slice(0, 300));
check('late first, then today, then what waits', (await keys(page, '#view')).join() === 'cash_late,count_today,cards', await keys(page, '#view'));
check('a line says since when, and who shares it', /4 drivers have held cash for more than 3 days\. the oldest is from .{3,12}, 9 days ago · shared with: Finance manager/.test(await words('[data-key="cash_late"]')), await words('[data-key="cash_late"]'));
check('no line is folded away as an explanation', (await page.locator('.td-row[data-fx="fold"], .td-row [data-fx="fold"]').count()) === 0 && (await page.locator('.td-row').first().getAttribute('data-fx')) === 'keep');
await go('to-do'); check('the choice is kept on this device', /3 things are waiting for you/.test(await words()) && (await page.locator('.td-look select').inputValue()) === 'CLK');

console.log('\n2. a line opens the list it counts');
await page.locator('.td-look select').selectOption('DSP'); await page.waitForTimeout(700);
const to = await page.locator('[data-key="no_driver"] a').getAttribute('href'); check('the address carries what is counted', /^#trips\?/.test(to) && /named=none/.test(to) && /outcome=completed/.test(to), to);
await page.locator('[data-key="no_driver"] a').click(); await page.waitForLoadState('networkidle'); await page.waitForTimeout(900);
check('Every booking opens on them', (await page.locator('#view select').evaluateAll((l) => l.map((s) => s.value))).includes('none'), await page.locator('#view select').evaluateAll((l) => l.map((s) => s.value)));
check('…and lists no booking that names a driver', !/Ahmed Tariq|Nora Said|Roy Ocdol|Khalid Gul/.test(await words()) && (await page.locator('#view tbody tr').count()) > 0, (await words()).slice(0, 500));
await go('to-do'); await page.locator('.td-look select').selectOption('FIN'); await page.waitForTimeout(700);
check('a list kept by month has a link for each', (await page.locator('[data-key="tolls"] .td-split a').count()) === 2 && /month=\d{4}-\d{2}-01/.test(await page.locator('[data-key="tolls"] .td-split a').first().getAttribute('href')));

console.log('\n2b. my shift');
await go('to-do'); await page.locator('.td-look select').selectOption('OPS'); await page.waitForTimeout(900); const tile = (k) => words(`.ms-tile[data-key="${k}"]`);
check('Operations opens on the shift: six numbers, late first', (await page.locator('.ms-tile').evaluateAll((l) => l.map((e) => e.dataset.key))).join() === 'late,free,idle,trips,complaints,block' && /^My shift/.test(await words('[data-panel="my-shift"], #my-shift, .panel:has(.ms-grid)')), await words('.ms-grid'));
check('a number says what stands under it', /^4 Late and not seen 3 nobody has called yet$/.test(await tile('late')) && /^3 Complaints due 1 late, 2 for today$/.test(await tile('complaints')) && /^9 Cars standing, no reason given the oldest since /.test(await tile('idle')), [await tile('late'), await tile('complaints'), await tile('idle')]);
check('nothing waiting is said, not left out', /^0 Trips to ask about no unauthorized trip waits$/.test(await tile('trips')), await tile('trips'));
check('each opens the list it counts', (await page.locator('.ms-tile[data-key="free"]').getAttribute('href')) === '#shift-plan?cars=idle' && (await page.locator('.ms-tile[data-key="late"]').getAttribute('href')) === '#online-time');
check('what the numbers say is not said again below', !(await keys(page, '#view')).some((k) => ['late_now', 'free_cars', 'off_road_no_reason', 'desk-late', 'desk-today'].includes(k)) && (await keys(page, '#view')).includes('no_driver'), await keys(page, '#view'));
check('the note of the shift before is on top, with what became of it', /From the shift before Two cars wait for tires/.test(await words('.ms-before')) && /3 drivers are late and not seen 4 now\./.test(await words('.ms-then')), await words('.ms-before'));
const nameIt = async (sel) => { const c = page.locator(`${sel} [data-by]`).first(); if (await c.count()) await c.click(); };
await nameIt('.ms-acts'); await page.getByRole('button', { name: 'I have read it' }).click(); await page.waitForTimeout(1200);
check('read: off the top, kept below with who read it', !(await page.locator('.ms-before .ms-note').count()) && /Notes of the last 30 days \(1\)/.test(await words('.panel:has(.ms-grid)')), await words('.panel:has(.ms-grid)'));
await page.getByRole('button', { name: 'End my shift' }).click(); check('the end of the shift lists what is still open', /4 drivers are past their own start/.test(await words('.ms-end')) && /3 finished bookings/.test(await words('.ms-end')), await words('.ms-end'));
{ /* To do stands open all day: what the next shift is handed is the list of the moment the form is opened. */
  const old = await page.context().newPage(); await old.goto(`${base}/#to-do`); await old.locator('.td-look select').selectOption('OPS'); await old.waitForSelector('.ms-grid'); await old.waitForTimeout(600); const txt = async (s) => (await old.locator(s).innerText()).replace(/\s+/g, ' ');
  const end = async () => { await old.getByRole('button', { name: 'End my shift' }).click(); await old.waitForTimeout(700); }; let dead = false;
  await old.route('**/api/to-do?*', (x) => (dead ? x.abort() : x.continue())); await old.route('**/api/to-do', async (x) => { if (dead) return x.abort(); const r = await x.fetch(); const j = await r.json(); j.items = j.items.filter((i) => i.key !== 'late_now'); j.items.push({ ...j.items[0], key: 'late_now', kind: 'late', count: 1, owners: ['OPS', 'DSP'], text: '1 driver is past their own start and not seen yet.' }); return x.fulfill({ response: r, json: j }); });
  await end(); check('three drivers came since the page was opened: the form says one, not four', /1 driver is past their own start/.test(await txt('.ms-end')) && !/4 drivers/.test(await txt('.ms-end')), await txt('.ms-end'));
  await old.locator('.ms-end').getByRole('button', { name: 'Cancel' }).click(); dead = true; await end(); check('it cannot be read again: the page\u2019s own list, and from when that is', /The list could not be read again\. This is what was open at \d\d:\d\d/.test(await txt('.ms-end')) && /4 drivers/.test(await txt('.ms-end')), await txt('.ms-end')); await old.close(); }
await nameIt('.ms-end'); await page.locator('.ms-end textarea').fill('The parking key is with the guard. L10101 waits for a tire.'); await page.locator('.ms-end').getByRole('button', { name: 'Leave the note' }).click(); await page.waitForTimeout(1500);
check('the note is left for the next shift with the open lines', /The note is kept with \d+ open lines/.test(await words('.panel:has(.ms-grid)')) && /The parking key is with the guard\. L10101/.test(await words('.ms-before')) && /4 drivers are past their own start and not seen yet, and nobody has called 3 of them\. The same now\./.test(await words('.ms-then')), await words('.ms-before'));
await page.locator('.ms-tile[data-key="free"]').click(); await page.locator('.sp-cars .chip').first().waitFor(); await page.waitForTimeout(300); // the plan itself, not a number of milliseconds: a busy machine draws it later
check('the free cars open on the plan, on the same cars', await page.locator('.chip.on', { hasText: 'Free since yesterday' }).count() === 1, await words('.sp-cars .chips'));
await go('to-do'); await page.locator('.td-look select').selectOption('DSP'); await page.waitForTimeout(700); check('the Dispatcher: the four that are theirs', (await page.locator('.ms-tile').evaluateAll((l) => l.map((e) => e.dataset.key))).join() === 'late,free,complaints,block', await words('.ms-grid'));
await page.locator('.td-look select').selectOption('CLK'); await page.waitForTimeout(700); check('the cash desk has no shift to run', (await page.locator('.ms-tile').count()) === 0);
{ const { shiftTiles, sinceNote } = await import('../api/public/myshift.js'); const t = shiftTiles({ items: [], failed: [{ key: 'late_now' }] }, ['OPS']);
  check('a list that did not answer is not a nought', t[0].count === null && t[0].state === 'unread' && t[1].count === 0, t.slice(0, 2));
  const u = shiftTiles({ items: [], failed: [{ key: 'late_now', say: '4 drivers past their start cannot be judged yet' }] }, ['OPS'])[0];
  check('nor is one that cannot be sure: a dash, with why', u.count === null && u.state === 'unread' && u.sub === '4 drivers past their start cannot be judged yet', u);
  check('what was open and is gone is done; what this reader cannot see is left open', sinceNote([{ key: 'a', text: 'x', count: 2 }], {})[0].now === 0 && sinceNote([{ key: 'a', text: 'x', count: 2 }], {}, () => false)[0].now === null && sinceNote([{ key: 'a', text: 'x', count: 2 }], { failed: [{}] })[0].now === null); }

console.log('\n3. nothing, and not known');
await page.locator('.td-look select').selectOption('CLK'); await mode('empty'); await go('to-do'); check('nothing waits: said in those words', /Nothing is waiting for you\./.test(await words()), (await words()).slice(0, 300));
await mode('broken'); await go('to-do'); const b = await words(); check('one list that did not answer: named, and “nothing” is not claimed', /Nothing is waiting for you in what could be read\./.test(b) && /One list could not be read, so something may be missing here: Hotel invoices\./.test(b) && !/Nothing is waiting for you\./.test(b), b.slice(0, 400)); await mode('');

console.log('\n4. signed in');
const O = await open({ role: 'OWN' }); await O.go('to-do');
check('the Owner: his own first, then everybody’s by job', /1 thing is waiting for you\./.test(await O.words()) && (await O.page.locator('.panel').evaluateAll((l) => l.map((p) => p.dataset.panel))).join() === 'todo-waiting,todo-jobs,todo-emails', await O.page.locator('.panel').evaluateAll((l) => l.map((p) => p.dataset.panel)));
check('…and no question which job is his', (await O.page.locator('.td-look').count()) === 0);
await O.page.locator('.td-job[data-job="CLK"] summary').click(); check('a job opens to its lines', (await keys(O.page, '.td-job[data-job="CLK"]')).join() === 'cash_late,count_today,cards');
await O.go('to-do/CLK'); check('one job by its address, and the way back', /3 things are waiting for the Cash desk/.test(await O.words()) && /Back to yours/.test(await O.words()), (await O.words()).slice(0, 300)); await O.close();
const H = await open({ role: 'HRO' }); await H.go('to-do'); check('HR: one paper line, and what runs out has its day', (await keys(H.page, '#view')).join() === 'papers_drivers_soon' && /in 12 days/.test(await H.words('[data-key="papers_drivers_soon"]')), await H.words('[data-key="papers_drivers_soon"]')); await H.close();

console.log('\n5. who gets it by e-mail');
await go('to-do'); const P = '[data-panel="todo-emails"]'; const f = (k) => page.locator(`${P} .g-form [data-field="${k}"] :is(input:not(.tl-i),select)`).first(); const press = (t) => pressed(page.locator(`${P} button`, { hasText: t }).first());
check('who gets it, and when', /1 person gets this at about 7:30 on working days/.test(await words(P)) && /sent, 3 things/.test(await words(P)), await words(P));
await press('Add a person'); await press('Check it'); await page.waitForTimeout(200); check('what is missing is said together', /Say whose address it is\. Write the e-mail address\. Choose at least one job\. Choose when it is sent\. Say who is recording this\./.test(await words(P)), (await words(P)).slice(-400));
await f('person').fill('Test Person Two'); await f('address').fill('two@example.test'); await page.locator(`${P} [data-field="jobs"] [data-code="OPS"]`).click(); await page.locator(`${P} [data-field="jobs"] [data-code="DSP"]`).click(); await page.locator(`${P} [data-field="when"] [data-code="late"]`).click(); await page.locator(`${P} [data-by="ahsan"]`).click();
await press('Check it'); await page.waitForTimeout(400); check('checked before it is saved', /gets the lines of Operations manager, Dispatcher at about 7:30, only on a working day when one of them is late/.test(await words(P)) && (await page.locator(`${P} tbody tr`).count()) === 1, (await words(P)).slice(-500));
await page.locator(`${P} [data-field="jobs"] [data-code="SAF"]`).click(); check('a job changed after the check asks for the check again', await page.locator(`${P} .depactions button`, { hasText: /^Save$/ }).isHidden());
await page.locator(`${P} [data-field="jobs"] [data-code="SAF"]`).click(); await press('Check it'); await page.waitForTimeout(400); await press('Save'); await page.waitForTimeout(700);
check('saved, and on the list', (await page.locator(`${P} tbody tr`).count()) === 2 && /two@example\.test\) gets the lines of/.test(await words(P)), await words(P));
const second = page.locator(`${P} tbody tr`, { hasText: 'two@example.test' });
await second.locator('button', { hasText: 'Change' }).click(); check('changing starts from what is there', (await f('address').inputValue()) === 'two@example.test' && (await page.locator(`${P} [data-field="jobs"] .on`).count()) === 2);
await page.locator(`${P} [data-field="when"] [data-code="morning"]`).click(); await press('Check it'); await page.waitForTimeout(400); await press('Save'); await page.waitForTimeout(700); check('…and replaces it, keeping the old line under the list', (await page.locator(`${P} tbody tr`).count()) === 2 && /Taken off or changed \(1\)/.test(await words(P)), await words(P));
await second.locator('button', { hasText: 'Send a test' }).click(); await press('Show what would be sent'); await page.waitForTimeout(400); check('a test is shown before it goes', /This would go to two@example\.test now/.test(await words(P))); await press('Send it now'); await page.waitForTimeout(700); check('…and is written beside the address', /a test, /.test(await second.innerText()), await second.innerText());
await second.locator('button', { hasText: 'Take off' }).click(); await page.locator(`${P} [data-field="why"] input`).fill('left the company'); await page.locator(`${P} .g-form .depactions button`, { hasText: 'Take off' }).click(); await page.waitForTimeout(700); check('taken off with a reason', (await page.locator(`${P} tbody tr`).count()) === 1 && /gets no more to-do e-mails/.test(await words(P)), await words(P));
await mode('closed'); await go('to-do'); const c = await words(P); check('without the admin key: no whole address, no button, and where the key goes', /d•••@example\.test/.test(c) && !/desk@/.test(c) && (await page.locator(`${P} button.btn`).count()) === 0 && /admin key is needed/.test(c), c); await mode('');

console.log('\n6. whether the app answers, on Collection health');
await go('sources'); let a = await words('[data-panel="src-app"]'); check('it does: when, and who would hear', /Yes\. It answered 2 minutes ago\./.test(a) && /by push after 3 questions with no answer/.test(a), a);
check('…and the last time it did not', /25 minutes/.test(a) && /nothing came back in 10 seconds/.test(a), a);
await mode('down'); await go('sources'); a = await words('[data-panel="src-app"]'); check('it does not: since when, and who was told', /No: it answered with the error 503\. Asked 4 times since/.test(a) && /not yet/.test(a), a); await mode('');

console.log('\n7. every width, both themes, and the phone');
const look = (p) => p.evaluate(() => { const v = document.querySelector('#view') || document.body; const small = []; const thin = [];
  for (const e of v.querySelectorAll('.td-list *, .td-look *, [data-panel^="todo"] *')) { const r = e.getBoundingClientRect(); if (!r.width || !r.height) continue; if (e.closest('.td-row, .td-gone') && [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()) && parseFloat(getComputedStyle(e).fontSize) < 12) small.push(`${e.className}:${e.textContent.trim().slice(0, 20)}`); if (innerWidth < 500 && e.matches('button,a.btn,.td-split a,select,input:not([type=checkbox]),summary') && r.height < 43.5) thin.push(`${e.className} ${Math.round(r.height)}`); }
  return { wide: document.documentElement.scrollWidth - innerWidth, small, thin }; });
for (const [width, theme, ui] of [[1500, 'dark', 'desktop'], [820, 'light', 'desktop'], [390, 'light', 'desktop'], [390, 'dark', 'phone']]) {
  const W = await open({ width, theme, ui }); await W.go('to-do'); await W.page.locator('.td-look select').selectOption('FIN').catch(() => {}); await W.page.waitForTimeout(700); await W.page.locator(`${P} button`, { hasText: 'Add a person' }).first().click().catch(() => {}); await W.page.waitForTimeout(200);
  const m = await look(W.page); check(`${width} ${theme} ${ui}: nothing wider than the screen, nothing under 12 px, no control a thumb cannot press`, m.wide <= 0 && !m.small.length && !m.thin.length && (await W.page.locator('.td-row').count()) > 0 && !W.errs.length, { ...m, rows: await W.page.locator('.td-row').count(), errs: W.errs }); await W.close();
}
check('no page threw', V.errs.length === 0, V.errs);
await browser.close(); srv.close(); console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
