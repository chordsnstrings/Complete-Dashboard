/* The page phase, section "Finance" — each page under the contract.
   ═══════════════════════════════════════════════════════════════════════════
   docs/UI-REDESIGN-PLAN.md §4 (Finance), the operator's rulings (§1) and the
   house principle. For every converted page: the contract's shape under the
   skin, its figures against the answer the page itself received, and its
   absences with their true reasons. ONLY=<page> narrows a run (finance,
   receipts, payouts, reconcile, settlement, provenance).

   The Classic screen was removed (2026-12-25; index.html stamps Arkiv on
   every load and no longer reads ?skin=). Its "old skin: the old page"
   checks went with it, and test/arkiv_classic_frozen.test.mjs too. A tile
   that was held to "the old page's figure" — read off the Classic page —
   is now held to the answer that figure is drawn from, worked out the way
   the page's tile builder does (app.js financeTiles, receipts.js,
   reconcile.js, settlement.js): with no second skin to read, an Arkiv
   figure compared with a Classic one would only be compared with itself.

   Synthetic data only: the mock, and fixtures built here. */
import { harness, shape } from './arkiv_pages.mjs';

const { check, start, open, done } = harness('Arkiv page phase — Finance');
await start();
const ONLY = process.env.ONLY ? process.env.ONLY.split(',') : null;
const want = (k) => !ONLY || ONLY.includes(k);

/* money() as the pages print it: two decimals, separators, always. */
const aed = (n) => `${Number(n) < 0 ? '−' : ''}AED ${Math.abs(Number(n)).toLocaleString('en-US',
  { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const txtOf = (page, sel) => page.evaluate((s) => {
  const n = document.querySelector(s);
  return n ? n.textContent.replace(/\s+/g, ' ').trim() : '';
}, sel);
const toned = (page) => page.evaluate(() => [...document.querySelectorAll('#view .kpis.glance > .kpi')]
  .filter((t) => /\bt-(good|warn|critical|serious|bad)\b/.test(t.className)).map((t) => t.className));
/* A plain tile row (kpiRow) as label → value, optionally inside one panel. */
const rowTiles = (page, sel) => page.evaluate((s) => Object.fromEntries([...document.querySelectorAll(s)]
  .map((t) => [t.querySelector('.l')?.textContent.replace(/\s+/g, ' ').trim(),
    t.querySelector('.n')?.textContent.replace(/\s+/g, ' ').trim()])), sel);
const deltaOf = (page, label) => page.evaluate((l) => {
  const t = [...document.querySelectorAll('#view .kpis.glance > .kpi')]
    .find((k) => k.querySelector('.l')?.textContent.trim() === l);
  return t ? (t.querySelector('.t-d')?.textContent.replace(/\s+/g, ' ').trim() || '') : null;
}, label);
const dubaiToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dubai' }).format(new Date());

/* ══ #finance ═════════════════════════════════════════════════════════════
   REWRITTEN 2026-12-25 with the page (api/public/finance.js), which is built
   around the Income Statement now. The checks on "Mixed-basis revenue", the
   "Fares" tile that held three of four platforms, and "Bank collection" (what
   Uber reported paying plus card payments, added) went with those figures: the
   audit of 2026-12-24 proved each wrong (finance 1, 2 and 6). */
if (want('finance')) {
  console.log('\n#finance');
  const HEADS = ['At a glance', 'Income Statement', 'Cash position', 'From Gross Revenue to Net Revenue, by platform', 'Net Revenue by day',
    'Uber’s statement, from fare to payout', 'Payout per Uber report, by day', 'Revenue by product', 'Tips by driver',
    'Yango’s ledger: credits and debits', '† What this page does not know'];
  const rowOf = (page, key, label) => page.evaluate(([k, l]) => {
    const tr = [...document.querySelectorAll(`[data-panel="${k}"] table.stmt tr`)].find((r) => (r.querySelector('th,td')?.textContent || '').trim() === l);
    return tr ? [...tr.children].map((c) => c.textContent.replace(/\s+/g, ' ').trim()) : null;
  }, [key, label]);
  {
    const { ctx, page, answer, answers } = await open('arkiv', 'finance');
    const s = await shape(page);
    const K = answer('/api/kpis'), T = answer('/api/earnings/tips');
    const W = answer('/api/money/where');
    /* The strip at the top asks the same address for its own fourteen days. */
    const I = answers.find((a) => a.path === '/api/finance/income-statement' && a.body.from === W.from && a.body.to === W.to)?.body;
    check('the sections, in order: the statement, the cash position, platforms, days, Uber’s lines, payouts, products, tips, entries, †',
      JSON.stringify(s.heads) === JSON.stringify(HEADS), JSON.stringify(s.heads));
    check('00 leads and the verdict is its statement (ruling 7)', s.first === 'cband' && s.vdctIn00, s.first);
    check('the hero is Net Revenue at the Income Statement’s figure, and Gross Revenue beside it',
      s.hero === 'Net Revenue' && s.values['Net Revenue'] === aed(I.net_revenue) && s.values['Gross Revenue'] === aed(I.gross_revenue),
      JSON.stringify([s.hero, s.values, I.net_revenue]));
    check('no figure is called mixed-basis, a bank collection or money in the bank', !/mixed-basis|bank collection|in the bank|reached the bank/i
      .test(await page.evaluate(() => document.querySelector('#view').textContent)));
    check('no form is on the page (Record owns every form)', await page.evaluate(() => !document.querySelector('#view form, #view input:not([type=search]), #view textarea')));
    check('no tile wears a tone and none prints a bare dash', (await toned(page)).length === 0 && s.bare.length === 0, JSON.stringify([await toned(page), s.bare]));
    const nr = await rowOf(page, 'fin-statement', 'Net Revenue'), gp = await rowOf(page, 'fin-statement', 'Gross Profit');
    check('01 holds the Net Revenue line at the same figure, and Gross Profit with its value or its reason',
      nr?.[1] === aed(I.net_revenue) && (I.gross_profit?.value == null ? gp?.[1] === '—' && /not measured/.test(gp?.[2] || '') : gp?.[1] === aed(I.gross_profit.value)), JSON.stringify([nr, gp]));
    const bank = await rowOf(page, 'fin-cash', 'Bank statement');
    check('02 says no bank statement is read', bank?.[1] === '—' && /not read by FleetMirror/.test(bank?.[2] || ''), JSON.stringify(bank));
    const places = await Promise.all((W?.places || []).map(async (p) => [p, await rowOf(page, 'fin-cash', p.label)]));
    const ex = (v) => (v == null ? null : aed(v));
    check('…and every place of Where the money is, at that answer’s figures', places.length === 6
      && places.every(([p, r]) => r && (p.value == null ? r[1] === '—' : r[1].endsWith(ex(p.value)))), JSON.stringify(places.map(([p, r]) => [p.label, p.value, r?.[1]])));
    check('…that add up to its Net Revenue', Math.abs((W?.places || []).reduce((a, p) => a + (+p.value || 0), 0) - W?.top?.earned) < 0.05);
    const foot = await page.evaluate(() => [...document.querySelectorAll('[data-panel="fin-platforms"] tfoot tr:last-child > *')].map((c) => c.textContent.trim()));
    check('03 ends in a total row at Gross and Net Revenue', foot[0] === 'Total' && foot.includes(aed(I.gross_revenue)) && foot.includes(aed(I.net_revenue)), JSON.stringify(foot));
    const marks = await page.evaluate(() => [...document.querySelectorAll('[data-panel="fin-money"] svg [data-rise]')].map((m) => m.getAttribute('fill') || ''));
    const days = (I.by_day || []).filter((d) => d.net_revenue != null);
    check('04: a bar for each day that has a Net Revenue, and the days Uber has not filed hatched',
      marks.length === days.length && marks.every((f, i) => /^url\(/.test(f) === Boolean(days[i].uber_awaiting)),
      JSON.stringify({ n: marks.length, days: days.length, hatched: marks.filter((f) => /^url/.test(f)).length, awaiting: days.filter((d) => d.uber_awaiting).length }));
    check('…with the hatch said in words', /estimate: Uber has not filed this day/.test(await txtOf(page, '[data-panel="fin-money"]')), await txtOf(page, '[data-panel="fin-money"]'));
    const tierTiles = await rowTiles(page, '[data-panel="fin-tiers"] .kpis .kpi');
    check('07 is headed by Revenue per Trip and Revenue per km, at the kpis answer’s figures',
      tierTiles['Revenue per Trip'] === aed(K.avg_fare) && tierTiles['Revenue per km'] === aed(K.revenue_per_km), JSON.stringify([tierTiles, K.avg_fare, K.revenue_per_km]));
    const prods = await page.evaluate(() => [...document.querySelectorAll('[data-panel="fin-tiers"] tbody tr td:first-child')].map((c) => c.textContent.trim()));
    check('…and no provider code for a product', prods.length > 1 && prods.every((p) => !/^(uber|bolt|yango|hotel): /.test(p)), JSON.stringify(prods));
    const tipFoot = await txtOf(page, '[data-panel="fin-tips"] tfoot tr:last-child');
    const tipList = Array.isArray(T) ? T : (T?.rows || []);
    const tipTotal = T?.totals?.tips != null ? +T.totals.tips : tipList.reduce((a, r) => a + (+r.tips || 0), 0);
    check('08 ends in a row for all drivers, at the tips answer’s total', tipTotal > 0 && tipFoot.includes(aed(tipTotal)), JSON.stringify([tipFoot, tipTotal]));
    check('the colophon names the Net Revenue', s.colophon.includes(`${aed(I.net_revenue)} Net Revenue`), JSON.stringify([s.colophon, I.net_revenue]));
    const uber = await txtOf(page, '[data-panel="fin-components"]');
    check('05 names a line with no amount instead of printing nought for it', !/AED 0\.00/.test(uber) && /no amount/i.test(uber), uber.slice(0, 500));
    await ctx.close();
  }
  {
    /* The income statement did not answer: nothing is drawn at nought. */
    const { ctx, page } = await open('arkiv', 'finance', { fixtures: { '/api/finance/income-statement': null } });
    const text = await page.evaluate(() => document.querySelector('#view').textContent);
    check('no statement: the page says it could not be read, and prints no AED 0.00 as Net Revenue', /could not be read|did not load/.test(text)
      && !/Net RevenueAED 0\.00/.test(text), text.slice(0, 400));
    await ctx.close();
  }
  {
    const { ctx, page } = await open('arkiv', 'finance', { fixtures: { '/api/money/where': null } });
    const text = await txtOf(page, '[data-panel="fin-cash"]');
    check('no answer for the places: the cash position says so', /could not be read|did not load/.test(text), text);
    await ctx.close();
  }
  {
    const { ctx, page } = await open('arkiv', 'finance', { width: 390 });
    const s = await shape(page);
    check('at 390 nothing scrolls sideways', s.overflowX <= 0, String(s.overflowX));
    await ctx.close();
  }
}

/* ══ #receipts ════════════════════════════════════════════════════════════ */
if (want('receipts')) {
  console.log('\n#receipts');
  const HEADS = ['At a glance', 'How many documents claim each day', 'How many of each day’s claims a later filing displaces',
    'What each kind is worth', 'What a later filing displaced, by kind', 'The grain each was filed at', 'Which surface filed them',
    'By month, as the providers booked it', 'Every filing, newest first', '† What this page does not know'];
  /* The Classic screen was removed (2026-12-25): its four tiles and
     nine-column register are no longer reachable; the figures below that
     were held to it are held to the receipts answer. */
  const dayList = (a, b) => { const o = []; for (let t = Date.parse(`${a}T12:00:00Z`), e = Date.parse(`${b}T12:00:00Z`); t <= e; t += 864e5) o.push(new Date(t).toISOString().slice(0, 10)); return o; };
  {
    const { ctx, page, answer } = await open('arkiv', 'receipts');
    const s = await shape(page);
    const R = answer('/api/finance/receipts');
    const rows = R.rows, live = rows.filter((r) => !r.superseded), sup = rows.filter((r) => r.superseded);
    const sum = (rs, k = 'amount') => rs.reduce((a, r) => a + (+r[k] || 0), 0);
    check('the section order is the plan\'s: 00, per day, displaced, by kind, grain | surface, by month, the register, †',
      JSON.stringify(s.heads) === JSON.stringify(HEADS), JSON.stringify(s.heads));
    check('Filings on record is the hero and counts every row the register answered',
      s.hero === 'Filings on record' && s.values['Filings on record'] === String(rows.length), JSON.stringify(s.values));
    check('Credited, net of re-filings is KEPT — the live filings\' sum — and says it is not a total across kinds (review correction)',
      s.values['Credited, net of re-filings'] === aed(sum(live))
      && /not a total across kinds/.test(s.subs['Credited, net of re-filings']), JSON.stringify([s.values, aed(sum(live))]));
    check('Set aside as re-filed is the superseded rows plus the overlapped parts of the rest',
      s.values['Set aside as re-filed'] === aed(sum(sup) + sum(live, 'superseded_amount')), s.values['Set aside as re-filed']);
    check('Provider rows inside is the sum of rows_seen', s.values['Provider rows inside'] === sum(rows, 'rows_seen').toLocaleString('en-US'), s.values['Provider rows inside']);
    const days = new Set(rows.filter((r) => r.period_start && r.period_end)
      .flatMap((r) => dayList(String(r.period_start).slice(0, 10), String(r.period_end).slice(0, 10))));
    check('Days claimed is the union of every filing\'s days', s.values['Days claimed'] === days.size.toLocaleString('en-US'), `${s.values['Days claimed']} vs ${days.size}`);
    const daily = live.filter((r) => r.is_daily).length;
    check('Filed for a single date counts the live filings filed for one day', daily > 0
      && s.values['Filed for a single date'] === daily.toLocaleString('en-US'), `${s.values['Filed for a single date']} vs ${daily}`);
    check('no tile wears a tone', (await toned(page)).length === 0, JSON.stringify(await toned(page)));
    check('no tile prints a bare dash', s.bare.length === 0, JSON.stringify(s.bare));
    const tags = await page.evaluate(() => [...document.querySelectorAll('[data-panel="rcpt-register"] .tag')].map((t) => t.className));
    check('the register\'s tags are neutral (Superseded a grey outline, never amber; Counted never green)',
      tags.length && tags.every((c) => /^tag( dim)?$/.test(c)), JSON.stringify([...new Set(tags)]));
    const fees = await page.evaluate(() => [...document.querySelectorAll('[data-panel="rcpt-register"] td')]
      .filter((td) => /^−AED/.test(td.textContent.trim())).map((td) => td.innerHTML));
    check('fees are ink with a minus, not red', fees.length > 0 && fees.every((h) => !/critical/.test(h)), JSON.stringify(fees));
    const hasFirst = await page.evaluate(() => [...document.querySelectorAll('[data-panel="rcpt-register"] th')].some((th) => /First seen/.test(th.textContent)));
    const stamps = new Set(rows.map((r) => r.first_seen).filter(Boolean));
    check('with more than one arrival stamp, the First seen column stays', stamps.size > 1 ? hasFirst : !hasFirst, String(stamps.size));
    const kinds = await page.evaluate(() => [...document.querySelectorAll('[data-panel="rcpt-kinds"] .hb')].map((h) => [h.querySelector('.k')?.textContent.trim(), h.querySelector('.v')?.textContent.trim()]));
    const want3 = [...new Set(rows.map((r) => r.kind))].map((k) => [k.replace(/_/g, ' '), aed(sum(live.filter((r) => r.kind === k)))]);
    check('03: one bar per kind, each its own sum after the overlap rule — never one total',
      JSON.stringify(kinds) === JSON.stringify(want3), JSON.stringify([kinds, want3]));
    const ab = Object.fromEntries(s.abs.map((a) => [a.label, a]));
    check('† a total across kinds is absent, and says why', ab['A total across kinds']?.none && /counts money more than once/.test(ab['A total across kinds'].why), JSON.stringify(ab['A total across kinds']));
    await ctx.close();
  }
  {
    /* Every row one stamp — the register's last rebuild (production's case). */
    const oneStamp = (_q, real) => ({ ...real, rows: real.rows.map((r) => ({ ...r, first_seen: '2026-09-23T06:07:00Z', last_seen: '2026-09-23T06:07:00Z' })) });
    const { ctx, page } = await open('arkiv', 'receipts', { fixtures: { '/api/finance/receipts': oneStamp } });
    const s = await shape(page);
    const r = await page.evaluate(() => ({
      th: [...document.querySelectorAll('[data-panel="rcpt-register"] th')].map((t) => t.textContent.trim()),
      cap: [...document.querySelectorAll('[data-panel="rcpt-register"] .cap')].map((c) => c.textContent).join(' ') }));
    check('one stamp on every row: "When each one arrived" is ABSENT with that reason, not the rebuild\'s time',
      /one stamp on all \d+ — it is the last rebuild of the register, not when each document reached us/.test(s.na['When each one arrived'] || ''), JSON.stringify(s.na));
    check('…the First seen column is dropped and the reason printed under the register',
      !r.th.some((t) => /First seen/.test(t)) && /No "first seen" column: all \d+ rows carry one stamp/.test(r.cap), JSON.stringify(r));
    const ab = s.abs.find((a) => a.label === 'When each document arrived');
    check('…and † says the arrival of each document is not held, and is highlighted', ab?.none && s.hl >= 1 && /last rebuild/.test(ab.why), JSON.stringify(ab));
    await ctx.close();
  }
  {
    /* A filing whose period runs past today: its days to come are hatched. */
    const ahead = (_q, real) => {
      const t = new Date(Date.now() + 3 * 864e5).toISOString().slice(0, 10);
      return { ...real, rows: real.rows.map((r, i) => (i === 0 ? { ...r, period_end: t, is_daily: false } : r)) };
    };
    const { ctx, page } = await open('arkiv', 'receipts', { fixtures: { '/api/finance/receipts': ahead } });
    const fills = await page.evaluate(() => [...document.querySelectorAll('[data-panel="rcpt-claims"] svg [data-rise]')].map((m) => m.getAttribute('fill') || ''));
    const hatched = fills.filter((f) => /^url\(/.test(f)).length;
    check('01: the days after today that a filing already claims are hatched, and only those',
      hatched >= 3 && hatched <= 4 && /^url\(/.test(fills[fills.length - 1]) && !/^url\(/.test(fills[0]), JSON.stringify({ n: fills.length, hatched }));
    await ctx.close();
  }
  {
    const { ctx, page } = await open('arkiv', 'receipts', { width: 390 });
    check('at 390 nothing scrolls sideways', (await shape(page)).overflowX <= 0);
    await ctx.close();
  }
}

/* ══ #payouts ═════════════════════════════════════════════════════════════ */
if (want('payouts')) {
  console.log('\n#payouts');
  const HEADS = ['At a glance', 'Every Uber transfer, and our own figure beside it', 'The difference, per transfer',
    'Each wire against our own figure', 'Month by month', 'What we have not asked Uber about', 'Uber, by month', 'Bolt, by month',
    'Every transfer, by the date it arrived', 'Every transfer date, by channel',
    'What each platform publishes about its own transfers', 'The provider’s own books, day by day', '† What this page does not know'];
  /* The Classic screen was removed (2026-12-25). The paths the old page
     fetched were read off it to prove the new one adds none; they are pinned
     here as the Classic page fetched them on the last commit that had it
     (measured on the baseline checkout, 2026-12-25): the shell's own reads
     and the page's two payloads. The strip's Net Revenue is the Income
     Statement's for today since the same day, so that read joined them. */
  const classicApi = ['/api/agent/state', '/api/auth', '/api/auth/me', '/api/day', '/api/finance/income-statement', '/api/finance/payouts',
    '/api/finance/payouts/reconcile', '/api/kpis', '/api/platforms', '/api/status'];
  {
    const { ctx, page, answer, answers } = await open('arkiv', 'payouts');
    const s = await shape(page);
    const D = answer('/api/finance/payouts'), R = answer('/api/finance/payouts/reconcile');
    const amt = (v) => Math.abs(+v || 0);
    const total = D.payouts.reduce((a, r) => a + amt(r.amount), 0);
    check('no fetch the old page does not make (the review: every tile reads the two payloads already loaded)',
      JSON.stringify([...new Set(answers.map((a) => a.path))].sort()) === JSON.stringify(classicApi), JSON.stringify([...new Set(answers.map((a) => a.path))].sort()));
    check('the section order is the plan\'s, with per-date bars for each channel kept (the review\'s correction)',
      JSON.stringify(s.heads) === JSON.stringify(HEADS), JSON.stringify(s.heads));
    check('Transferred to the bank is the hero, the register\'s sum',
      s.hero === 'Transferred to the bank' && s.values['Transferred to the bank'] === aed(total), JSON.stringify(s.values));
    const byCh = new Map();
    D.payouts.forEach((r) => byCh.set(r.platform, (byCh.get(r.platform) || 0) + amt(r.amount)));
    const sub = s.subs['Transferred to the bank'];
    check('…its sub splits it per channel, and keeps the weekday finding and where the record starts',
      [...byCh.values()].every((v) => sub.includes(aed(v))) && /the record starts/.test(sub)
      && (new Set(D.payouts.map((r) => new Date(`${String(r.paid_on).slice(0, 10)}T12:00:00Z`).getUTCDay())).size !== 1
        || /every one of them a/.test(sub)), sub);
    const T = R.totals;
    check('Can be checked against ours is the reconciliation\'s comparable rows of its rows',
      s.values['Can be checked against ours'] === `${T.comparable_rows} of ${T.rows}`, s.values['Can be checked against ours']);
    check('The difference over those is the signed total difference', s.values['The difference over those']
      === `${+T.delta > 0 ? '+' : +T.delta < 0 ? '−' : ''}${aed(Math.abs(+T.delta))}`, s.values['The difference over those']);
    const cmp = R.rows.filter((r) => r.delta != null).sort((a, b) => (a.paid_on < b.paid_on ? 1 : -1));
    check('The latest wire is the newest comparable transfer', s.values['The latest wire'] === aed(Math.abs(+cmp[0].wire)), s.values['The latest wire']);
    const silent = D.coverage.filter((c) => !c.publishes_payouts);
    const silentLabel = Object.keys(s.na).find((l) => /no transfer published/.test(l));
    check('a channel that publishes no transfer is an ABSENT tile with the provider\'s own reason (not an amber "2 of 3")',
      silent.length ? !!silentLabel && s.na[silentLabel] === String(silent[0].absent).split(/(?<=\.)\s/)[0] : !silentLabel, JSON.stringify(s.na));
    check('no tile wears a tone', (await toned(page)).length === 0, JSON.stringify(await toned(page)));
    const pills = await page.evaluate(() => [...document.querySelectorAll('#view .pill.ok, #view .pill.warn, #view .pill.bad')]
      .filter((p) => !p.closest('[data-panel="payout-reconcile"]')).map((p) => p.textContent.trim()));
    check('the basis, ledger and publishes pills are neutral chips', pills.length === 0, JSON.stringify(pills));
    const dates = await page.evaluate(() => {
      const p = [...document.querySelectorAll('#view .panel')].find((x) => x.querySelector('h3')?.textContent.trim() === 'Every transfer date, by channel');
      return p ? { charts: p.querySelectorAll('.chartscroll svg').length, phone: !!p.querySelector('.cap.phone-only') } : null;
    });
    check('every channel keeps its own per-date bars inside .chartscroll, with the phone-only caption',
      dates && dates.charts === byCh.size && dates.phone, JSON.stringify(dates));
    const diffs = await page.evaluate(() => [...document.querySelectorAll('[data-panel="payout-diff"] .hb .v')].map((v) => v.textContent.trim()));
    const wantD = R.rows.filter((r) => r.delta != null).sort((a, b) => (a.paid_on < b.paid_on ? 1 : -1)).slice(0, 20)
      .map((r) => `${+r.delta < 0 ? '−' : ''}${aed(Math.abs(+r.delta))}`);
    check('02: one bar per comparable transfer, newest first, each the signed difference (one sign, never "−+")',
      JSON.stringify(diffs) === JSON.stringify(wantD), JSON.stringify([diffs, wantD]));
    const ab = Object.fromEntries(s.abs.map((a) => [a.label, a]));
    const unasked = (R.unchecked || []).reduce((a, u) => a + (+u.count || 0), 0);
    check('† the transfers we can check, and the days Uber was never asked about, from the reconciliation',
      ab['Transfers we can check']?.fig === `${T.comparable_rows} of ${T.rows}` && ab['Days Uber was never asked about']?.fig === String(unasked),
      JSON.stringify([ab['Transfers we can check'], ab['Days Uber was never asked about']]));
    await ctx.close();
  }
  {
    /* Nothing can be compared: the two tiles built on the comparison say why. */
    const none = (_q, real) => ({ ...real, totals: { ...real.totals, comparable_rows: 0, delta: null },
      rows: real.rows.map((r) => ({ ...r, delta: null, delta_pct: null })) });
    const { ctx, page } = await open('arkiv', 'payouts', { fixtures: { '/api/finance/payouts/reconcile': none } });
    const s = await shape(page);
    check('nothing comparable: the difference and the latest wire are ABSENT with that reason, never AED 0.00',
      /no transfer names a period we hold driver-day rows for/.test(s.na['The difference over those'] || '')
      && /no transfer can be checked against our own figure yet/.test(s.na['The latest wire'] || ''), JSON.stringify(s.na));
    await ctx.close();
  }
  {
    const { ctx, page } = await open('arkiv', 'payouts', { width: 390 });
    check('at 390 nothing scrolls sideways', (await shape(page)).overflowX <= 0);
    await ctx.close();
  }
}

/* ══ #reconcile and #reconcile/<month> ═══════════════════════════════════
   REWRITTEN 2026-12-25: the page is Payout check, in the order Expected,
   Paid, Variance, and every month that cannot be checked is counted once. */
if (want('reconcile')) {
  console.log('\n#reconcile');
  const HEAD = (m) => ['At a glance', `${m}: expected against paid`, 'Month by month', 'Expected and paid, month by month', 'Is the variance closing?',
    'What is held for each month', 'Platform statements, by pay period', '† What this page does not know'];
  const ML = (m) => { const [y, mm] = String(m).split('-'); return `${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][+mm - 1]} ${y}`; };
  const plus = (n) => `${n > 0 ? '+' : ''}${aed(n)}`;
  const comparable = (r) => r.delta != null && r.delta_pct != null && !r.statement_partial && !r.period_cut;
  const tableOf = (page, key) => page.evaluate((k) => { const t = document.querySelector(`[data-panel="${k}"] table:not(.stmt)`);
    const tx = (x) => x.textContent.replace(/\s+/g, ' ').trim();
    return { heads: [...t.querySelectorAll('thead th')].map(tx), rows: [...t.querySelectorAll('tbody tr')].map((r) => [...r.children].map(tx)), foot: [...t.querySelectorAll('tfoot tr:last-child > *')].map(tx) }; }, key);
  {
    const { ctx, page, answer } = await open('arkiv', 'reconcile');
    const s = await shape(page);
    const D = answer('/api/reconcile'), t = D.totals;
    const cmp = D.rows.filter(comparable), last = cmp[cmp.length - 1];
    check('the sections, in order', JSON.stringify(s.heads) === JSON.stringify(HEAD(ML(last.m))), JSON.stringify(s.heads));
    const v = await txtOf(page, '#view .cband .vdct');
    check('the first line: how many months can be checked, and the variance over exactly those', s.vdctIn00 && v.includes(`${cmp.length} months of ${D.rows.length} can be checked`)
      && v.includes(plus(t.delta)) && v.includes(`${ML(cmp[0].m)} to ${ML(last.m)}`), v);
    check('the mock holds a month with both sides that is not checked (so the rule is exercised)', D.rows.some((r) => r.delta != null && !comparable(r)));
    check('the hero is the variance of the newest month that can be checked', s.hero === `Payout variance, ${ML(last.m)}` && s.values[s.hero] === plus(last.delta), JSON.stringify([s.hero, s.values]));
    check('expected and paid are the endpoint’s own halves of that variance', s.values['Expected payout'] === aed(t.expected_covered) && s.values['Payout per Uber report'] === aed(t.bank_covered), JSON.stringify(s.values));
    check('driver-days are those of the checked months alone', s.values['Driver-days compared'] === cmp.reduce((a, r) => a + r.matched_pairs, 0).toLocaleString('en-US'), s.values['Driver-days compared']);
    const left = `${D.rows.length - cmp.length} of ${D.rows.length}`;
    const ab = Object.fromEntries(s.abs.map((a) => [a.label, a]));
    check('ONE count of the months that cannot be checked, on the tile and in the † band', s.values['Months that cannot be checked'] === left && ab['Months that cannot be checked']?.fig === left, JSON.stringify([s.values, ab]));
    check('Trips is not a tile here, and nothing is called a bank payout', !('Trips' in s.values) && !/bank (paid|payout)|banked|wired/i.test(await txtOf(page, '#view')));
    check('no tile wears a tone', (await toned(page)).length === 0, JSON.stringify(await toned(page)));
    const T1 = await tableOf(page, 'recon-table');
    check('the table reads Month, Expected, Paid, Variance, Variance %, Status', JSON.stringify(T1.heads) === JSON.stringify(['Month', 'Expected payout', 'Payout per Uber report', 'Payout variance', 'Variance %', 'Status']), JSON.stringify(T1.heads));
    const partial = D.rows.find((r) => r.statement_partial);
    const pr = T1.rows.find((r) => r[0] === ML(partial.m));
    check('a month whose statement is not whole shows a dash and the reason, never a small number', pr && pr.slice(1, 5).every((c) => c === '—') && /^Not checkable: /.test(pr[5]), JSON.stringify(pr));
    check('…and the foot is the checked months, at the endpoint’s totals', T1.foot.includes(aed(t.expected_covered)) && T1.foot.includes(aed(t.bank_covered)) && T1.foot.includes(plus(t.delta)), JSON.stringify(T1.foot));
    const st = await page.evaluate(() => [...document.querySelectorAll('[data-panel="recon-statement"] table.stmt tr')].map((r) => [...r.children].map((x) => x.textContent.trim())));
    const num = (x) => Number(String(x).split(' (')[0].replace('−', '-').replace(/[^\d.-]/g, ''));
    const L = (l) => st.find((r) => r[0] === l) || [];
    check('the statement goes from fares to Expected Payout to the variance', num(L('Expected payout')[1]) === last.expected_payout && num(L('Payout variance')[1]) === last.delta, JSON.stringify(st));
    const items = ['Refunds and adjustments Uber paid back', 'VAT on Uber’s fee', 'Not explained'].map((l) => num(L(l)[1]));
    check('…and what the variance is made of adds up to it', Math.abs(items.reduce((a, b) => a + b, 0) - last.delta) < 0.01, JSON.stringify(items));
    check('…and it says no bank statement is read', L('Bank statement')[1] === '—' && /not read by FleetMirror/.test(L('Bank statement')[2]), JSON.stringify(L('Bank statement')));
    const marks = await page.evaluate(() => [...document.querySelectorAll('[data-panel="recon-pair"] svg [data-rise]')].map((m) => m.getAttribute('fill') || ''));
    const both = D.rows.filter((r) => r.bank_covered != null && r.expected_covered != null);
    check('the chart draws only months with both sides, and hatches those that cannot be checked', marks.length === both.length && marks.every((f, i) => /^url\(/.test(f) === !comparable(both[i])), JSON.stringify([marks.length, both.length]));
    check('…with the † explained beside it', /† not checkable:/.test(await txtOf(page, '[data-panel="recon-pair"]')));
    check('the trend has one bar per checked month', await page.evaluate(() => document.querySelectorAll('[data-panel="recon-trend"] .hb').length) === cmp.length);
    const H = await tableOf(page, 'recon-held');
    check('nothing held is dropped: every month’s fares, tips, Salik, cash and payout, with the totals', H.rows.length === D.rows.length && H.foot.includes(aed(t.ontrip_net)) && H.foot.includes(aed(t.bank_payout)) && H.foot.includes(aed(t.expected_payout))
      && H.foot.includes(Number(t.trips).toLocaleString('en-US')), JSON.stringify(H.foot));
    check('† the statement horizon is the endpoint’s own', ab['How far back Uber’s statement goes']?.fig === `${D.statement_horizon.days} days`, JSON.stringify(ab));
    check('no date is a database date and no fleet is in lower case', !/\d{4}-\d{2}-\d{2}|\b(ecosine|egari)\b/.test(await txtOf(page, '#view')));
    await ctx.close();
  }
  {
    const { ctx, page, answer } = await open('arkiv', 'reconcile/2026-08');
    const s = await shape(page);
    const D = answer('/api/reconcile');
    check('#reconcile/<month>: the same page by day, with no month trend', s.heads[0] === 'At a glance' && s.heads.includes('Day by day') && !s.heads.includes('Is the variance closing?')
      && s.heads.includes('What is held for each day'), JSON.stringify(s.heads));
    check('…its tiles name days as days, not database keys', !Object.keys(s.values).some((l) => /\d{4}-\d{2}-\d{2}/.test(l)), JSON.stringify(Object.keys(s.values)));
    const runs = (() => { let e = 0; const same = (a, b) => a != null && b != null && +a === +b;
      for (let i = 1; i < D.rows.length; i++) if (same(D.rows[i].expected_payout, D.rows[i - 1].expected_payout) || same(D.rows[i].bank_payout, D.rows[i - 1].bank_payout)) e++; return e; })();
    const cap = await txtOf(page, '[data-panel="recon-pair"]');
    check('…and a week’s report cut into days says so', runs ? /one weekly report cut into days/.test(cap) : !/cut into days/.test(cap), `${runs} ${cap.slice(-200)}`);
    await ctx.close();
  }
  {
    const none = (_q, real) => ({ ...real, rows: real.rows.map((r) => ({ ...r, delta: null, delta_pct: null })),
      totals: { ...real.totals, delta: null, delta_pct: null, expected_covered: null, bank_covered: null, reconciled_rows: 0, matched_pairs: 0 } });
    const { ctx, page } = await open('arkiv', 'reconcile', { fixtures: { '/api/reconcile': none } });
    const s = await shape(page);
    check('nothing comparable: every tile is ABSENT with the reason, never a nought', ['Payout variance', 'Expected payout', 'Payout per Uber report', 'Driver-days compared']
      .every((l) => /no month here can be checked/.test(s.na[l] || '')), JSON.stringify(s.na));
    check('…and the first line says nothing can be checked', /Nothing here can be checked/.test(await txtOf(page, '#view .cband .vdct')));
    await ctx.close();
  }
  {
    const { ctx, page } = await open('arkiv', 'reconcile', { width: 390 });
    check('at 390 nothing scrolls sideways', (await shape(page)).overflowX <= 0);
    await ctx.close();
  }
}

/* ══ #settlement, #settlement/cash, #settlement/receivables ══════════════ */
if (want('settlement')) {
  console.log('\n#settlement');
  /* The Classic screen was removed (2026-12-25): its route tile and toned
     class cards are no longer reachable; the tiles below are held to the
     settlement answer's classes instead. */
  {
    const { ctx, page, answer } = await open('arkiv', 'settlement');
    const s = await shape(page);
    const M = answer('/api/settlement/mix');
    const total = M.classes.reduce((a, c) => a + c.trips, 0);
    check('mix: 00, the ranked bars, † — the tab bar kept above it', JSON.stringify(s.heads) === JSON.stringify(['At a glance',
      'Every booking, by how it was paid', '† What this page does not know']) && /tabs/.test(s.first), JSON.stringify([s.first, s.heads]));
    check('…the verdict is 00\'s statement, and "still to collect" is not repeated as a tile (ruling 7)', s.vdctIn00
      && !s.labels.some((l) => /still to collect/i.test(l)), JSON.stringify(s.labels));
    const line = await txtOf(page, '#view .cband > p.cap');
    check('…the route count folds into the band\'s opening line', line.startsWith(`${total.toLocaleString('en-US')} bookings with a settlement route`), line);
    /* Each a share of the bookings with a route, worked out as settlement.js
       does: card+wallet, cash, on account+salary, off-platform, and the
       remainder of every class none of those names (each only if present;
       a cash share of none is a measured 0.0%). */
    const share = (cls) => M.classes.filter((c) => cls(c.settlement_class)).reduce((a, c) => a + c.trips, 0);
    const p1 = (n) => `${(n / total * 100).toFixed(1)}%`;
    const NAMED = ['card', 'wallet', 'cash', 'on_account', 'salary', 'off_platform'];
    const offN = share((c) => c === 'off_platform'), restN = share((c) => !NAMED.includes(c));
    const mixWant = { 'Settled at the ride': p1(share((c) => ['card', 'wallet'].includes(c))), 'Paid in cash': p1(share((c) => c === 'cash')),
      'Settled after the ride': p1(share((c) => ['on_account', 'salary'].includes(c))),
      ...(M.classes.some((c) => c.settlement_class === 'off_platform') ? { 'Settled off-platform': p1(offN) } : {}),
      ...(restN ? { 'Everything else': p1(restN) } : {}) };
    check('…the other tiles are the old ones, each the answer\'s share, Settled at the ride leading',
      s.hero === 'Settled at the ride' && JSON.stringify(s.labels) === JSON.stringify(Object.keys(mixWant))
      && s.labels.every((l) => s.values[l] === mixWant[l]), JSON.stringify([s.values, mixWant]));
    check('…and none keeps a tone', (await toned(page)).length === 0, JSON.stringify(await toned(page)));
    const bars = await page.evaluate(() => [...document.querySelectorAll('#view .panel .hbars .hb')].map((h) => ({
      k: h.querySelector('.k')?.textContent.trim(), fill: h.querySelector('.fill')?.style.background || '', p: h.querySelector('.hb-p')?.textContent.trim() })));
    const byLabel = Object.fromEntries(M.classes.map((c) => [c.label, c]));
    check('01: one ranked bar per class, card and wallet ink, every other route grey, each with its share',
      bars.length === M.classes.length && bars.every((b, i) => (i === 0 || byLabel[bars[i - 1].k].trips >= byLabel[b.k].trips)
        && (['card', 'wallet'].includes(byLabel[b.k].settlement_class) ? /--ink/.test(b.fill) : /--grey/.test(b.fill))
        && b.p === `${(byLabel[b.k].trips / total * 100).toFixed(1)}%`), JSON.stringify(bars));
    const cards = await page.evaluate(() => [...document.querySelectorAll('#view .cards .card')].map((c) => ({ cls: c.className, href: c.getAttribute('href') })));
    check('the class cards stay, untoned, and keep their links', cards.length === M.classes.length && cards.every((c) => /\bt-flat\b/.test(c.cls))
      && cards.some((c) => c.href?.startsWith('#settlement/cash')), JSON.stringify(cards));
    const ab = Object.fromEntries(s.abs.map((a) => [a.label, a]));
    check('† bookings with no route count the answer\'s unlabelled bookings; "not reported" is not zero',
      ab['Bookings with no route']?.fig === String(M.unlabelled_trips) && /Not zero/.test(ab['Revenue "not reported"']?.fig || ''), JSON.stringify(s.abs.map((a) => a.fig)));
    await ctx.close();
  }
  {
    const noCash = (_q, real) => ({ ...real, classes: real.classes.filter((c) => c.settlement_class !== 'cash') });
    const { ctx, page } = await open('arkiv', 'settlement', { fixtures: { '/api/settlement/mix': noCash } });
    const s = await shape(page);
    check('mix with no cash booking: Paid in cash is a measured 0.0% that says so, never a bare dash',
      s.values['Paid in cash'] === '0.0%' && /no booking in this window was paid in cash/.test(s.subs['Paid in cash']) && !s.bare.length, JSON.stringify([s.values, s.bare]));
    await ctx.close();
  }

  {
    const { ctx, page, answer } = await open('arkiv', 'settlement/cash');
    const s = await shape(page);
    const C = answer('/api/settlement/cash-exposure'), V = answer('/api/revenue'), L = answer('/api/ledger/entries');
    const known = +C.total_cash_value_known || 0;
    const reported = (+V.totals.cash || 0) + (+V.totals.statement_cash || 0);
    check('cash: 00, the two readings, the table, † — in that order', JSON.stringify(s.heads.map((h) => h.replace(/ — .*/, ''))) === JSON.stringify(['At a glance',
      'Two readings of the same cash, driver by driver', 'Who is holding it', '† What this page does not know']), JSON.stringify(s.heads));
    check('…Value we can see is the verdict\'s figure and is not repeated (ruling 7); the platforms\' figure leads',
      !('Value we can see' in s.values) && s.hero === 'Cash the platforms report' && s.values['Cash the platforms report'] === aed(reported), JSON.stringify(s.values));
    const word = reported > known ? 'the larger of the two' : reported < known ? 'the smaller of the two' : 'the same figure';
    check('…and its comparative is computed from the two numbers (the plan\'s finding: it always said "larger")',
      s.subs['Cash the platforms report'].includes(word), s.subs['Cash the platforms report']);
    check('Cash trips (completed) and Drivers holding cash keep the old figures and the cohort link', s.values['Cash trips (completed)'] === C.total_cash_trips.toLocaleString('en-US')
      && s.hrefs['Drivers holding cash']?.startsWith('#cohort/settlement-cash'), JSON.stringify([s.values, s.hrefs]));
    const dots = await page.evaluate(() => document.querySelectorAll('[data-panel="cash-scatter"] svg circle').length);
    const both = C.drivers.filter((r) => r.cash_value != null && r.statement_cash != null).length;
    const sc = await txtOf(page, '[data-panel="cash-scatter"]');
    check('01: one dot per row that carries both readings, and the rows with one are counted', dots === both
      && sc.includes(`${both} of ${C.drivers.length} rows carry both readings`), `${dots} vs ${both}: ${sc.slice(-160)}`);
    const tbl = await page.evaluate(() => [...document.querySelectorAll('#view th')].map((t) => t.textContent.replace(/[↓↑\s]+$/g, '').trim()));
    check('the table keeps its eight columns', ['Driver', 'Cash trips', 'Value known', 'Coverage', 'Statement cash', 'Channels', 'Vehicles', 'Last cash trip']
      .every((h) => tbl.includes(h)), JSON.stringify(tbl));
    const ab = Object.fromEntries(s.abs.map((a) => [a.label, a]));
    check('† Cash banked is absent, and says what the hand-in record holds from its own answer',
      ab['Cash banked']?.none && ab['Cash banked'].why.includes(`holds ${L.totals.rows} ${L.totals.rows === 1 ? 'entry' : 'entries'}`), JSON.stringify(ab['Cash banked']));
    check('† the supervisor exclusion and the statement filed by name are said', !!ab['Collected by a supervisor'] && !!ab['Statement cash, by name'], JSON.stringify(Object.keys(ab)));
    await ctx.close();
  }
  {
    /* The platforms report LESS than the fares show — production's case. */
    const small = (_q, real) => ({ ...real, totals: { ...real.totals, cash: 1000, statement_cash: 0 } });
    const { ctx, page } = await open('arkiv', 'settlement/cash', { fixtures: { '/api/revenue': small } });
    const s = await shape(page);
    check('cash: a platforms\' figure smaller than the fares is called the smaller of the two',
      /the smaller of the two/.test(s.subs['Cash the platforms report'] || ''), s.subs['Cash the platforms report']);
    await ctx.close();
  }

  {
    const { ctx, page, answer } = await open('arkiv', 'settlement/receivables');
    const s = await shape(page);
    const R = answer('/api/settlement/receivables');
    check('receivables: 00, the ageing bars, the table, †', JSON.stringify(s.heads.map((h) => h.replace(/ — .*/, ''))) === JSON.stringify(['At a glance',
      'How old the unpaid work is', 'Who owes it', '† What this page does not know']), JSON.stringify(s.heads));
    check('Outstanding leads with the answer\'s total', s.hero === 'Outstanding' && s.values.Outstanding === aed(R.total), JSON.stringify(s.values));
    const bars = await page.evaluate(() => [...document.querySelectorAll('[data-panel="recv-ageing"] .hb')].map((h) => [h.querySelector('.k')?.textContent.trim(), h.querySelector('.v')?.textContent.trim()]));
    const wantB = R.ageing.buckets.map((b) => [`${b.label} · ${b.trips} ${b.trips === 1 ? 'booking' : 'bookings'}, ${b.counterparties} ${b.counterparties === 1 ? 'counterparty' : 'counterparties'}`,
      +b.amount ? aed(b.amount) : 'nothing outstanding']);
    check('01: one bar per age, every column of the old table in its label, an empty bucket "nothing outstanding"',
      JSON.stringify(bars) === JSON.stringify(wantB), JSON.stringify([bars, wantB]));
    const nf = s.na['Bookings with no fare'] || s.values['Bookings with no fare'];
    const diff = R.total_trips - R.priced_trips;
    check('Bookings with no fare is the difference when it is one, and ABSENT with the reason when the answer contradicts itself',
      diff >= 0 ? nf === String(diff) : /counts more priced bookings than bookings/.test(nf), `${nf} (${diff})`);
    await ctx.close();
  }
  {
    const fine = (_q, real) => ({ ...real, total_trips: 84, priced_trips: 81 });
    const { ctx, page } = await open('arkiv', 'settlement/receivables', { fixtures: { '/api/settlement/receivables': fine } });
    const s = await shape(page);
    check('receivables: three of 84 unpriced reads 3', s.values['Bookings with no fare'] === '3', JSON.stringify(s.values));
    await ctx.close();
  }
  for (const r of ['settlement', 'settlement/cash', 'settlement/receivables']) {
    const { ctx, page } = await open('arkiv', r, { width: 390 });
    check(`${r} at 390: nothing scrolls sideways`, (await shape(page)).overflowX <= 0);
    await ctx.close();
  }
}

/* ══ #provenance ══════════════════════════════════════════════════════════ */
if (want('provenance')) {
  console.log('\n#provenance');
  /* The Classic screen was removed (2026-12-25): its three tiles and toned
     yes/no tags are no longer reachable, so that check went with it. */
  {
    const { ctx, page, answer } = await open('arkiv', 'provenance');
    const s = await shape(page);
    const D = answer('/api/money/sources'), V = answer('/api/revenue');
    check('the section order is the plan\'s: 00, every call, the restating share, the two tables, the names, †',
      JSON.stringify(s.heads.map((h) => h.replace(/ — .*/, ''))) === JSON.stringify(['At a glance', 'Every call that returned money',
        'How much of each call restates', 'Every call that returned money in this window', 'Held out of the headline',
        'The provider’s own names for the money', '† What this page does not know']), JSON.stringify(s.heads));
    check('the headline figure is the hero — /api/revenue\'s accounted, with each channel\'s basis named',
      s.hero === 'The headline figure' && s.values['The headline figure'] === aed(V.totals.accounted)
      && V.platforms.every((p) => s.subs['The headline figure'].includes(p.basis === 'none' ? 'on nothing' : `on its ${p.basis.replace(/_/g, ' ')}`)),
      `${s.values['The headline figure']} ${s.subs['The headline figure']}`);
    const seen = D.rows.reduce((a, r) => a + r.rows_seen, 0), rest = D.rows.reduce((a, r) => a + (r.restated_rows || 0), 0);
    check('Calls returning money, Figures sent and Figures that restate are sums over the answer\'s rows',
      s.values['Calls returning money'] === String(new Set(D.rows.map((r) => r.source)).size)
      && s.values['Figures the providers sent'] === seen.toLocaleString('en-US')
      && s.values['Figures that restate'] === `${(rest / seen * 100).toFixed(1)}%`, JSON.stringify(s.values));
    const ans = new Set(D.rows.map((r) => r.platform));
    const known = new Set([...V.platforms.map((p) => p.platform), ...ans]);
    check('Channels answering is counted from the rows against the channels the headline lists — never fixed text',
      s.values['Channels answering'] === `${ans.size} of ${known.size}`, s.values['Channels answering']);
    check('no tile wears a tone, none prints a bare dash', (await toned(page)).length === 0 && !s.bare.length);
    const calls = await page.evaluate(() => [...document.querySelectorAll('[data-panel="prov-calls"] .hb')].map((h) => /--ink/.test(h.querySelector('.fill')?.style.background || '')));
    const inTable = await page.evaluate(() => {
      const p = [...document.querySelectorAll('#view .panel')].find((x) => x.querySelector('h3')?.textContent.trim() === 'Every call that returned money in this window');
      return [...p.querySelectorAll('tbody tr')].filter((tr) => /counted/.test(tr.lastElementChild?.textContent || '')).length;
    });
    const legend = await txtOf(page, '[data-panel="prov-calls"] .legend');
    check('01: one bar per call, in the headline ink exactly where the table says counted, and the legend says so',
      calls.length === D.rows.length && calls.filter(Boolean).length === inTable && /in the headline/.test(legend) && !/deducted/.test(legend),
      JSON.stringify({ calls: calls.length, ink: calls.filter(Boolean).length, inTable, legend }));
    const restBars = await page.evaluate(() => document.querySelectorAll('[data-panel="prov-restate"] .hb').length);
    check('02: one bar per call', restBars === D.rows.length, `${restBars}`);
    const tags = await page.evaluate(() => [...document.querySelectorAll('#view .tag')].map((t) => t.className).filter((c) => /\b(ok|bad|warn)\b/.test(c)));
    check('the tables\' yes/no, per-day and counted tags are neutral — a "no" is not worse', tags.length === 0, JSON.stringify(tags));
    const names = await page.evaluate(() => ({ bars: document.querySelectorAll('.panel .hbars .hb').length,
      fold: document.querySelector('details.prov-fold')?.querySelectorAll('tbody tr').length ?? null }));
    const cats = await page.evaluate(() => [...document.querySelectorAll('#view .panel')].find((x) => /own names/.test(x.querySelector('h3')?.textContent || ''))
      ?.querySelectorAll('.hbars .hb').length);
    check('04: the largest named lines (up to twelve) as bars, and the whole table folded under them',
      cats === Math.min(12, D.categories.length) && names.fold === D.categories.length, JSON.stringify({ cats, fold: names.fold }));
    const ab = Object.fromEntries(s.abs.map((a) => [a.label, a]));
    check('† a total of the calls is not footed, in the endpoint\'s own (previously unrendered) words',
      ab[`A total of the ${D.rows.length} calls`]?.none && ab[`A total of the ${D.rows.length} calls`].why === D.caveats.restatements, JSON.stringify(ab));
    const silent = V.platforms.map((p) => p.platform).filter((p) => !ans.has(p));
    check('† the channels that returned no money are counted, not assumed', silent.length
      ? ab['Channels that returned no money']?.why.includes('no call returned money') : ab['Channels that returned no money']?.fig === 'None', JSON.stringify(ab['Channels that returned no money']));
    await ctx.close();
  }
  {
    /* A channel whose headline basis no listed call carries (production:
       Uber on its statement, no statement-kind call in the list). */
    const hotelPayout = (_q, real) => ({ ...real, platforms: real.platforms.map((p) => (p.platform === 'hotel' ? { ...p, basis: 'payout' } : p)) });
    const { ctx, page } = await open('arkiv', 'provenance', { fixtures: { '/api/revenue': hotelPayout } });
    const s = await shape(page);
    check('the headline\'s sub never claims to be built from the calls alone: a basis no call carries is named',
      /Hotel’s payout( and [^·]*)? match(es)? no call listed here/.test(s.subs['The headline figure'] || '') && !/built from/.test(s.subs['The headline figure']),
      s.subs['The headline figure']);
    await ctx.close();
  }
  {
    const noRev = () => ({ totals: {}, platforms: [] });
    const { ctx, page } = await open('arkiv', 'provenance', { fixtures: { '/api/revenue': noRev } });
    const s = await shape(page);
    check('no headline answer: the hero is ABSENT with that reason, not a dash',
      /did not answer|not known here/.test(s.na['The headline figure'] || ''), JSON.stringify(s.na));
    await ctx.close();
  }
  {
    const { ctx, page } = await open('arkiv', 'provenance', { width: 390 });
    check('at 390 nothing scrolls sideways', (await shape(page)).overflowX <= 0);
    await ctx.close();
  }
}

await done();
