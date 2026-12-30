/* The page phase, section "Money" — the ledger pages under the contract.
   ═══════════════════════════════════════════════════════════════════════════
   #import-sheet, #opening, #salary, #advances, #charging, #policy and
   #deposits. Rebuilt in Stage 3 (2026-12-25), #charging excepted: the forms are under
   Record and the reports under Finance. The plan keeps every form, grid and
   register where the operator works it; the contract adds a 00 band, charts
   drawn from what the page already fetched, and a † band. Each page is
   checked for the contract's shape, its figures against the answer the page
   itself received, and its absences with their true reasons. (The checks
   that the old skin still built the old page went with the Classic screen,
   removed 2026-12-25, and test/arkiv_classic_frozen.test.mjs with them.)

   Its own file, not test/arkiv_money.test.mjs, so a revert proof on one
   ledger page runs this and not every Money page. ONLY=<page> narrows it.

   Synthetic data only: the mock, and fixtures built here. */
import { harness, shape } from './arkiv_pages.mjs';

const { check, start, open, done } = harness('Arkiv page phase — the ledger pages');
await start();
const ONLY = process.env.ONLY ? process.env.ONLY.split(',') : null;
const want = (k) => !ONLY || ONLY.includes(k);

/* money() as the pages print it: two decimals, separators, always. */
const aed = (n) => `${Number(n) < 0 ? '−' : ''}AED ${Math.abs(Number(n)).toLocaleString('en-US',
  { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const txt = (page, sel) => page.evaluate((s) => document.querySelector(s)?.textContent.replace(/\s+/g, ' ').trim() || '', sel);

/* A panel's table: its heads, its rows as text, its total row. */
const tableOf = (page, key) => page.evaluate((k) => {
  const p = document.querySelector(`[data-panel="${k}"]`);
  const at = (q) => [...(p?.querySelectorAll(q) || [])].map((c) => c.textContent.replace(/[↑↓]/g, '').replace(/\s+/g, ' ').trim());
  return { heads: at('thead th'), foot: at('tfoot tr > *'), rows: [...(p?.querySelectorAll('tbody tr') || [])].map((r) => [...r.children].map((c) => c.textContent.replace(/\s+/g, ' ').trim())) };
}, key);
const readable = (iso) => { const [y, m, d] = iso.split('-').map(Number); return `${d} ${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][m - 1]} ${y}`; };

/* ══ #import-sheet ═══════════════════════════════════════════════════════ */
if (want('import-sheet')) {
  console.log('\n#import-sheet');
  const { ctx, page } = await open('arkiv', 'import-sheet');
  const idle = await txt(page, '[data-panel="import-review"] .import-idle');
  check('the empty step 2 says why it is empty', /^The rows appear here when a file is chosen/.test(idle), idle);
  await page.setInputFiles('[data-panel="import"] input[type="file"]',
    { name: 'sheet.csv', mimeType: 'text/csv', buffer: Buffer.from('name,type,amount,date\nNadia Omar Hassan,salik,120.00,2026-09-01\n') });
  await page.waitForTimeout(1200);
  check('…and the line goes the moment a file is chosen', !(await page.$('[data-panel="import-review"] .import-idle')));
  await ctx.close();
  /* The Classic screen was removed (2026-12-25): its old-skin check went
     with it — no browser can reach that page now. */
}

/* ══ #opening ════════════════════════════════════════════════════════════ */
const dubaiToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dubai' }).format(new Date());
const daysBetween = (a, b) => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 864e5);
if (want('opening')) {
  console.log('\n#opening');
  const { ctx, page, answer } = await open('arkiv', 'opening');
  const s = await shape(page);
  const ppl = answer('/api/ledger/people').people.filter((p) => p.name);
  const ex = answer('/api/ledger/exposure').people;
  const held = answer('/api/money/cash-held');
  const n = ppl.length;
  const stated = ex.filter((p) => p.owes?.cash_basis?.opening_on).length;
  const first = ex.map((p) => p.owes?.cash_taken_from).filter(Boolean).sort()[0];
  const gap = await page.evaluate(() => document.querySelector('[data-panel="opening"]').getBoundingClientRect().top
    - document.querySelector('#view .cband').getBoundingClientRect().bottom);
  check('00 leads and the form follows it directly', s.heads[0] === 'At a glance' && gap < 40, `${s.heads[0]} ${gap}`);
  check('Drivers to count is the hero: everyone the form offers, less those with a count', s.hero === 'Drivers to count'
    && s.values[s.hero] === String(n - stated), JSON.stringify(s.values));
  check('cash held is the one answer, over the last 30 days, and the lifetime figure is only an upper limit with its first day',
    s.values['Cash held by drivers'].includes(aed(held.value)) && s.values['Cash fares on record since'] === readable(first), JSON.stringify([s.values, first]));
  check('with every driver who took cash already counted, the upper limit tile is ABSENT and says so',
    /no uncounted driver has a cash fare on record/.test(s.na['Upper limit of cash held (all dates)'] || ''), JSON.stringify(s.na));
  const tariq = ex.find((p) => p.owes?.cash_taken != null);
  const t = await tableOf(page, 'opening-grid');
  const row = t.rows.find((r) => r[0].startsWith(ppl.find((p) => p.person_id === tariq.person_id).name));
  check('the list says each driver’s last count, his cash now, his upper limit and since when',
    row[t.heads.indexOf('Upper limit (all dates)')].includes(aed(tariq.owes.cash_taken)) && row[t.heads.indexOf('Cash fares since')] === readable(tariq.owes.cash_taken_from)
      && row[t.heads.indexOf('Last count')].includes(readable(tariq.owes.cash_basis.opening_on)), JSON.stringify([t.heads, row]));
  const fold = await txt(page, 'details.opening-none summary');
  check('drivers with no cash fare on record are folded, and counted', new RegExp(`^${n - t.rows.length} drivers? with no cash fare on record$`).test(fold), `${fold} ${t.rows.length}`);
  check('the † band says how many are not counted, and why that matters', s.abs[0].label === 'Drivers not counted' && s.abs[0].fig === `${n - stated} of ${n}`
    && /No platform reports cash handed back/.test(s.abs[0].why), JSON.stringify(s.abs));
  check('no sideways scroll at 1440', s.overflowX <= 0, String(s.overflowX));
  await ctx.close();
}

/* ══ #salary ═════════════════════════════════════════════════════════════ */
if (want('salary')) {
  console.log('\n#salary');
  /* On 2026-12-25 this page set a whole record of earnings beside a month's
     salary: two spans in one row. Both are the month's now, from one answer. */
  const { ctx, page, answer } = await open('arkiv', 'salary');
  const s = await shape(page);
  const d = answer('/api/ledger/payroll');
  const n = d.rows.length;
  check('00 leads; the drivers paid this month are the hero, over everyone listed', s.heads[0] === 'At a glance' && s.hero === 'Drivers paid'
    && s.values['Drivers paid'] === `${d.summary.recorded} of ${n}`, JSON.stringify(s.values));
  check('Net Revenue is the same month’s, said to be so and up to which day', s.values['Net Revenue, same month'] === aed(d.summary.net_revenue)
    && (d.month_over || s.subs['Net Revenue, same month'].includes(`to ${readable(d.to)}`)), JSON.stringify([s.values, s.subs]));
  check('the salary share is over the drivers who have both, and says how many', s.values['Salary share of Net Revenue'] === `${d.summary.salary_pct.toFixed(1)}%`
    && s.subs['Salary share of Net Revenue'].includes(`over ${d.summary.salary_pct_over} driver`), JSON.stringify(s.subs));
  const t = await tableOf(page, 'salary-grid');
  check('the grid: category, last trip, Net Revenue and last month’s salary beside this month’s, with a total row',
    ['Category', 'Last trip', 'Net Revenue, this month', 'Last month’s salary', 'Salary, AED', 'Share of Net Revenue'].every((h) => t.heads.includes(h))
      && t.rows.length === n && t.foot[t.heads.indexOf('Net Revenue, this month')] === aed(d.summary.net_revenue), JSON.stringify([t.heads, t.foot]));
  const none = d.rows.filter((r) => !r.net_revenue).length;
  check('the † band: no salary yet, no Net Revenue, and what a salary should be is Not worked out', s.abs.length === 3
    && s.abs[0].fig === String(n - d.summary.recorded) && s.abs[1].fig === String(none) && s.abs[2].fig === 'Not worked out', JSON.stringify(s.abs));
  check('who is left off the list is counted, with the reason', !(d.not_listed.no_trip || d.not_listed.cancelled)
    || /Not listed: .*(no trip since|cancelled)/.test(await txt(page, '[data-panel="salary-grid"]')), JSON.stringify(d.not_listed));
  check('no sideways scroll at 1440', s.overflowX <= 0, String(s.overflowX));
  await ctx.close();
}

/* ══ #advances ═══════════════════════════════════════════════════════════ */
if (want('advances')) {
  console.log('\n#advances');
  const { ctx, page, answer } = await open('arkiv', 'advances');
  const s = await shape(page);
  const d = answer('/api/ledger/advance-book');
  check('the order: 00, what each driver owes, everything recorded, † — no form',
    JSON.stringify(s.heads) === JSON.stringify(['At a glance', 'What each driver owes', 'Everything recorded', '† What this page does not know']), JSON.stringify(s.heads));
  check('the hero is the drivers with an advance; cash held is a tile that opens its own page, not the headline',
    s.hero === 'Drivers with an advance' && s.values[s.hero] === String(d.summary.recorded) && s.hrefs['Cash held by drivers']?.startsWith('#settlement/cash')
      && s.values['Cash held by drivers'].includes(aed(d.cash.value)), JSON.stringify([s.values, s.hrefs]));
  check('the advance limit is a tile that opens its page, its figure the one in force', s.hrefs['Advance limit'] === '#policy'
    && s.values['Advance limit'] === `${d.limit.pct}%`, JSON.stringify(s.hrefs));
  check('how many can be checked against it, of how many', s.values['Drivers that can be checked'] === `${d.summary.measured} of ${d.rows.length}`, JSON.stringify(s.values));
  const t = await tableOf(page, 'advances');
  const ex = d.rows.find((r) => r.exposure_pct != null && r.net_owed != null);
  const row = t.rows.find((r) => r[0].startsWith(ex.name));
  check('exposure is the server’s, and is (net owed + cash held) over 90 days of Net Revenue', row[t.heads.indexOf('Exposure')] === `${ex.exposure_pct.toFixed(1).replace(/\.0$/, '')}%`
    && Math.abs((ex.net_owed + ex.cash_held) / ex.net_revenue * 100 - ex.exposure_pct) < 0.06, JSON.stringify([row, ex]));
  check('the † band: nothing recorded is not owing nothing', s.abs[0].label === 'Drivers with nothing recorded'
    && s.abs[0].fig === String(d.rows.length - d.summary.recorded) && /not the same as owing nothing/.test(s.abs[0].why), JSON.stringify(s.abs));
  check('no sideways scroll at 1440', s.overflowX <= 0, String(s.overflowX));
  await ctx.close();
  /* Production on 2026-12-25: no limit, and no advance ever recorded. */
  const nl = await open('arkiv', 'advances', { fixtures: { '/api/ledger/advance-book': (_q, real) => ({ ...real, limit: null,
    rows: real.rows.map((r) => ({ ...r, advances: null, deductions: null, repayments: null, net_owed: null, status: 'no_limit' })),
    summary: { ...real.summary, recorded: 0, entries: 0, net_owed: null, net_owed_absent_reason: 'nothing has been recorded', advances: null, deductions: null, repayments: null, over: 0 } }) } });
  const ns = await shape(nl.page);
  const nt = await tableOf(nl.page, 'advances');
  check('no limit saved: Not set, with the one management described as proposed, and nobody called over it',
    ns.values['Advance limit'] === 'Not set' && /Proposed: 35% \(not saved\)/.test(ns.subs['Advance limit']) && /no limit is set/.test(ns.na['Drivers over the limit'] || ''), JSON.stringify([ns.values, ns.subs, ns.na]));
  check('nothing recorded: what drivers owe is not known, never AED 0.00, and the four empty columns are not drawn',
    /No advance recorded for any driver/.test(await txt(nl.page, '.cband .vdct')) && !/AED 0\.00/.test(await txt(nl.page, '.cband'))
      && !nt.heads.includes('Net owed') && !nt.heads.includes('Repayments'), JSON.stringify(nt.heads));
  await nl.ctx.close();
}

/* ══ #charging ═══════════════════════════════════════════════════════════ */
if (want('charging')) {
  console.log('\n#charging');
  /* REBUILT 2026-12-25 (UI audit, charging 1–12): the page leads with what the
     charging cost, not with a register nobody has ever written in; it holds no
     form; and the wallets waiting for a person are a count and a link. The old
     section pinned "Advanced over …" as the hero, the "Both sides of this
     reconciliation" bars and four cells about a token. */
  const { ctx, page, answer } = await open('arkiv', 'charging');
  const s = await shape(page);
  const reg = answer('/api/ledger/entries'), pd = answer('/api/charging/sessions'), w = answer('/api/charging/wallets');
  check('the order: 00, whose cost, yesterday, by car, day by day, wallets, advances, †',
    JSON.stringify(s.heads) === JSON.stringify(['At a glance', 'Whose cost it is', 'Charging yesterday', 'Cost by car', 'Every car, day by day',
      'PowerDrive wallets', 'Charging advances to drivers', '† What this page does not know']), JSON.stringify(s.heads));
  check('the hero is the charging cost, the sessions route\'s own total', s.hero === 'Charging cost' && s.values[s.hero] === aed(pd.totals.cost), JSON.stringify([s.hero, s.values[s.hero]]));
  check('…with the energy, the price of a kWh and the cars', /kWh$/.test(s.values.Energy) && s.values['Cost per kWh'] === aed(Math.round(pd.totals.cost / pd.totals.kwh * 100) / 100)
    && s.values['Cars charged'] === String(pd.vehicles.length), JSON.stringify(s.values));
  const cost = await txt(page, '[data-panel="charging-cost"]');
  check('who paid is not split, and the page says so beside the whole amount, "at most" as the Income Statement has it',
    /Paid by the company\s*—\s*not split/.test(cost) && /Paid by drivers from their own wallets\s*—\s*not split/.test(cost)
    && cost.includes(`at most ${aed(pd.totals.cost)}`), cost.slice(0, 500));
  const adv = await txt(page, '[data-panel="charging-advances"]');
  check('the charging advances are the register\'s own total, over the dates it ANSWERED: here all time',
    reg.from == null && reg.to == null && adv.includes(aed(reg.totals.advance)) && /all time, typed by hand/.test(adv), adv.slice(0, 300));
  check('no form and no matching queue on a report: a link to each',
    await page.evaluate(() => !document.querySelector('#view .depform, #view form, #view [data-panel="charging-review"]')
      && !!document.querySelector('[data-panel="charging-advances"] a[href^="#advance"]') && !!document.querySelector('[data-panel="charging-wallets"] a[href^="#same-person"]')));
  const wal = await txt(page, '[data-panel="charging-wallets"]');
  check('…and the count of wallets waiting is the wallets route\'s', new RegExp(`Wallet matches to confirm\\s*${w.totals.review + w.totals.unplaced}`).test(wal), wal.slice(0, 500));
  check('the † band says what is missing in plain words: no address, no script, no token', s.abs.length === 4
    && JSON.stringify(s.abs.map((x) => x.label)) === JSON.stringify(['Who paid for each session', 'Charging on other networks', 'Advances matched to sessions', 'Idle hours at charging sites'])
    && !/\/api\/|\.mjs|HTML 403|OAuth|egress|token/i.test(s.abs.map((x) => x.why).join(' ')), JSON.stringify(s.abs));
  await ctx.close();
  /* PowerDrive not read yet, and a register with no row in its dates. */
  const unread = 'PowerDrive has not been read yet — the charging collector runs every six hours once its key and client id are set (Settings → Charging).';
  const e = await open('arkiv', 'charging', { fixtures: { '/api/ledger/entries': (_q, real) => ({ ...real, from: '2026-09-01',
    to: '2026-09-24', entries: [], by_person: [], totals: { ...real.totals, rows: 0, advance: null } }),
  '/api/charging/sessions': (_q, real) => ({ ...real, customers: 0, why: unread }),
  '/api/charging/car-days': (_q, real) => ({ ...real, customers: 0, why: unread }),
  '/api/charging/wallets': (_q, real) => ({ ...real, customers: 0, why: unread }) } });
  const none = await txt(e.page, '[data-panel="charging-advances"]');
  check('an empty register is one sentence over the dates it answered: no record, not AED 0',
    /No charging advance is recorded, 1 Sep 2026 to 24 Sep 2026/.test(none) && /no record, not zero/.test(none) && !/AED 0\.00/.test(none), none);
  const parts = await Promise.all(['.cband', '[data-panel="charging-cost"]', '[data-panel="charging-cars"]', '[data-panel="charging-car-days"]', '[data-panel="charging-wallets"]'].map((x) => txt(e.page, x)));
  check('PowerDrive unread: every panel gives the route\'s reason and no amount', parts.every((t) => t.includes('has not been read yet') && !/AED [0-9]/.test(t)), JSON.stringify(parts.map((x) => x.slice(0, 120))));
  await e.ctx.close();
  /* The Classic screen was removed (2026-12-25): its old-skin check went
     with it — no browser can reach that page now. */
}

/* ══ #policy ═════════════════════════════════════════════════════════════ */
if (want('policy')) {
  console.log('\n#policy');
  const { ctx, page, answer } = await open('arkiv', 'policy');
  const s = await shape(page);
  const d = answer('/api/ledger/policy');
  const b = answer('/api/ledger/advance-book');
  check('00 leads; then the form, the history and what the limit needs', JSON.stringify(s.heads) === JSON.stringify(['At a glance',
    'Change the limit', 'Limit history', 'What the limit needs to work']), JSON.stringify(s.heads));
  check('the hero: the drivers this limit covers, the same drivers Advances lists', s.hero === 'Drivers covered' && s.values[s.hero] === String(b.rows.length)
    && s.values['Drivers that can be checked'] === `${b.summary.measured} of ${b.rows.length}`, JSON.stringify(s.values));
  check('how often it has changed, and who is over it, from the two reads', s.values['Limit changes recorded'] === String(d.history.length)
    && s.values['Drivers over the limit'] === String(b.summary.over), JSON.stringify(s.values));
  check('the limit box has "%" after it', await page.evaluate(() => !!document.querySelector('[data-panel="policy-form"] .ak-pct input') && document.querySelector('.ak-pct-u')?.textContent) === '%');
  const t = await tableOf(page, 'policy-needs');
  check('what a limit needs: itself, Net Revenue, an opening count, entries — each of everyone', t.rows.length === 4
    && t.rows[1][1] === `${b.summary.measured} of ${b.rows.length} drivers` && t.rows[3][1] === `${b.summary.recorded} of ${b.rows.length} drivers`, JSON.stringify(t.rows));
  await ctx.close();
}

/* ══ #deposits ═══════════════════════════════════════════════════════════ */
if (want('deposits')) {
  console.log('\n#deposits');
  const { ctx, page, answer } = await open('arkiv', 'deposits');
  await page.getByText('Cash taken by Operations, waits for you').first().waitFor({ timeout: 20000 }).catch(() => {}); /* read after the page: absent once in a full run, 2026-12-30 */
  const s = await shape(page);
  const ex = answer('/api/ledger/exposure').people;
  const hand = answer('/api/ledger/entries', (q) => q.type_code === 'cash_deposit');
  const held = answer('/api/money/cash-held');
  const carriers = ex.filter((p) => p.owes?.cash_taken != null);
  /* What Operations took and Accounts has to accept is first (OPS, 2026-12-30). */
  check('the order: 00, what waits for Accounts, the form, who to collect from, the hand-ins, †', JSON.stringify(s.heads) === JSON.stringify(['At a glance', 'Cash taken by Operations, waits for you', 'Record a hand-in',
    'Who to collect from', 'Hand-ins recorded', 'Card payments with no driver', '† What this page does not know']), JSON.stringify(s.heads));
  /* AED 4,073,079.44 of cash fares since 2024 led this page, beside AED
     168,782.23 on Where the money is: two answers to one question. */
  check('the verdict is the one answer to cash held; the lifetime figure is only a tile that says it is not a balance',
    (await txt(page, '.cband .vdct')).includes(aed(held.value)) && s.values['Upper limit of cash held (all dates)'] === aed(carriers.reduce((a, p) => a + p.owes.cash_taken, 0))
      && /^since .*, not a balance$/.test(s.subs['Upper limit of cash held (all dates)']), JSON.stringify([s.values, s.subs]));
  check('what has been held too long is the hero', s.hero === `Held over ${held.stale.days} days` && s.values[s.hero] === aed(held.stale.amount), JSON.stringify(s.values));
  check('hand-ins recorded, from the register\'s own count', s.values['Hand-ins recorded'] === String(hand.totals.rows), s.values['Hand-ins recorded']);
  check('the † band: cash from before the first day is Not known, and cash on nobody’s name is counted', s.abs[0].none
    && s.abs[1].fig === aed(held.unplaced_cash), JSON.stringify(s.abs));
  await ctx.close();
}

await done();
