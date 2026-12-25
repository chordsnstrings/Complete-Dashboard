/* The page phase, section "People" — each page under the contract.
   ═══════════════════════════════════════════════════════════════════════════
   docs/UI-REDESIGN-PLAN.md §4 (People — drivers, People — the rest), the
   operator's rulings (§1) and the house principle. For every converted page:
   the contract's shape under the skin, its figures against the answers the
   page itself received, and its absences with their true reasons. ONLY=<page>
   narrows a run. (The checks that the old skin still built the old page —
   among them three "(frozen)" ones that held defects the Arkiv page fixes —
   went with the Classic screen, removed 2026-12-25, and
   test/arkiv_classic_frozen.test.mjs with them.)

   Synthetic data only: the mock, and fixtures built here. */
import { harness, shape } from './arkiv_pages.mjs';

const { check, start, open, done } = harness('Arkiv page phase — People');
await start();
const ONLY = process.env.ONLY ? process.env.ONLY.split(',') : null;
const want = (k) => !ONLY || ONLY.includes(k);

const txtOf = (page, sel) => page.evaluate((s) => {
  const n = document.querySelector(s);
  return n ? n.textContent.replace(/\s+/g, ' ').trim() : '';
}, sel);
const toned = (page) => page.evaluate(() => [...document.querySelectorAll('#view .kpis.glance > .kpi')]
  .filter((t) => /\bt-(good|warn|critical|serious|bad)\b/.test(t.className)).map((t) => t.className));
const vfig = (page) => txtOf(page, '#view .cband .vdct-fig > b');
const ORDER = ['uber', 'bolt', 'yango', 'hotel', 'cabman', 'fms'];
const aedOf = (n) => `${Number(n) < 0 ? '−' : ''}AED ${Math.abs(Number(n)).toLocaleString('en-US',
  { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/* ══ #drivers ═════════════════════════════════════════════════════════════ */
if (want('drivers')) {
  console.log('\n#drivers');
  /* The Classic screen was removed (2026-12-25): the old skin's page is no
     longer reachable (index.html stamps Arkiv on every load), so its check
     went with it. */
  {
    const { ctx, page, answer } = await open('arkiv', 'drivers');
    const s = await shape(page);
    const R = answer('/api/drivers/directory') || [];
    const S = answer('/api/money/split/drivers');
    const n = (v) => (+v).toLocaleString('en-US');
    const active = R.filter((r) => r.active_in_window).length;
    const idle = R.filter((r) => !r.active_in_window && r.ever_driven).length;
    const never = R.filter((r) => !r.ever_driven).length;
    check('the tiles count the directory\'s own rows: Drove, On the books, Idle, Never driven',
      s.values.Drove === n(active) && s.values['On the books'] === n(R.length) && s.values.Idle === n(idle) && s.values['Never driven'] === n(never), JSON.stringify([s.values, R.length]));
    check('…and the Net Revenue tile is what the split places on drivers', s.values['Net Revenue of the drivers'] === aedOf(S.placed), JSON.stringify([s.values, S.placed]));
    check('no tile wears a tone, none prints a bare dash', (await toned(page)).length === 0 && !s.bare.length);
    /* ALL DRIVERS + NOT PLACED = THE FLEET, on the page (MASTER-PLAN stage 2,
       "Done when"). Read off the rendered statement, in fils. */
    const st = await page.evaluate(() => [...document.querySelectorAll('[data-panel="drivers-money"] tr')].map((r) => [...r.children].map((c) => c.textContent.trim())));
    const fils = (t) => Math.round(Number(String(t).replace(/[^\d.−-]/g, '').replace('−', '-')) * 100);
    const line = (name) => fils(st.find((r) => r[0] === name)?.[1]);
    check('the statement: the drivers plus "Not placed on any driver" make the fleet\'s Net Revenue', line('Net Revenue of the drivers') + line('Not placed on any driver') === line('Net Revenue')
      && line('Net Revenue') === Math.round(S.fleet.net_revenue * 100), JSON.stringify(st));
    check('…and Gross Revenue, commission, tips and tolls make the drivers\' figure',
      line('Gross Revenue') + line('Less Platform Commission') + line('Plus Tips') + line('Plus Tolls (Salik)') === line('Net Revenue of the drivers'), JSON.stringify(st));
    const t = await page.evaluate(() => {
      const p = document.querySelector('[data-panel="drivers-list"]');
      const heads = [...p.querySelectorAll('thead th')].map((x) => x.textContent.replace(/[▲▼↑↓\s]+$/, '').trim());
      const at = heads.indexOf('Net Revenue (AED)');
      return { heads, rows: [...p.querySelectorAll('tbody tr')].map((r) => ({ name: r.querySelector('.who')?.textContent.trim(), net: r.children[at]?.textContent.trim(), comp: r.children[4]?.textContent.trim() })),
        foot: [...p.querySelectorAll('tfoot td, tfoot th')].map((x) => x.textContent.trim())[at], before: document.querySelector('#view .toolbar #dq')?.closest('.toolbar')?.nextElementSibling?.dataset.panel };
    });
    check('the table: ten columns, each one figure under one name, the search box directly above it', t.heads.length === 10 && t.before === 'drivers-list'
      && !t.heads.some((h) => /^(Money|Paid|Fares|Standing)$/.test(h)), JSON.stringify(t.heads));
    const nets = t.rows.map((r) => r.net).filter((x) => x !== '—');
    check('…ranked on Net Revenue, and its total row is the same figure as the statement', nets.length > 1 && nets.every((x, i) => i === 0 || fils(nets[i - 1]) >= fils(x))
      && fils(t.foot) === line('Net Revenue of the drivers') && nets.reduce((a, x) => a + fils(x), 0) === fils(t.foot), JSON.stringify([nets, t.foot]));
    check('…a completion below the target says the target, in words', t.rows.some((r) => /^9\d% \(target 95%\)$/.test(r.comp)), JSON.stringify(t.rows.map((r) => r.comp)));
    const L = await page.evaluate(() => document.querySelector('#pageAnswer')?.textContent || '');
    check('a licence date in the past is "on file", never "cannot legally drive"', /licence on file has expired/i.test(L) && !/legally/i.test(JSON.stringify(s)), L.slice(0, 300));
    const cross = await page.evaluate(() => [...document.querySelectorAll('[data-panel="drivers-cross"] thead th')].map((x) => x.textContent.trim()));
    const CH = { 'Uber trips': 'uber', 'Bolt trips': 'bolt', 'Yango trips': 'yango', 'Hotel trips': 'hotel' };
    const ch = cross.map((h) => CH[h.replace(/[▲▼↑↓\s]+$/, '')]).filter(Boolean);
    check('more than one platform: the columns say "trips" and stand in the fixed channel order', ch.length > 1 && ch.every((k, i) => i === 0 || ORDER.indexOf(ch[i - 1]) < ORDER.indexOf(k)), JSON.stringify(cross));
    const ab = Object.fromEntries(s.abs.map((a) => [a.label, a]));
    const noDate = R.filter((r) => !r.licence_expires).length;
    check('† the licence-date gap is counted from the rows', s.abs.length === 3
      && (noDate ? ab['Licence date']?.fig === `${n(noDate)} of ${n(R.length)}` : ab['Licence date']?.none), JSON.stringify(s.abs.map((a) => [a.label, a.fig])));
    /* THE SAME DRIVERS AND THE SAME FIGURE as the ranking, for one window. */
    const ledger = await (await fetch(`${new URL(page.url()).origin}/api/economics/drivers`)).json();
    const by = new Map((ledger.rows || []).map((r) => [r.driver_name, r.money]));
    check('each driver\'s Net Revenue here is the figure the ranking ranks on, under the same name',
      t.rows.filter((r) => r.net !== '—').every((r) => by.has(r.name) && Math.round(by.get(r.name) * 100) === fils(r.net)), JSON.stringify(t.rows.slice(0, 3)));
    await page.click('#dmore'); await page.waitForTimeout(200);
    const wide = await page.evaluate(() => [...document.querySelectorAll('[data-panel="drivers-list"] thead th')].map((x) => x.textContent.replace(/[▲▼↑↓\s]+$/, '').trim()));
    check('More columns adds the rest, each with its own name', wide.length > 18 && ['Main car', 'Days worked', 'Accounts held', 'Settled by platform (AED)', 'Rating'].every((h) => wide.includes(h)), JSON.stringify(wide));
    const chipRows = await page.evaluate(() => [...document.querySelectorAll('#view tr')].map((tr) =>
      [...tr.querySelectorAll('.pchip')].map((c) => c.querySelector('.sw')?.className.match(/ch-(\w+)/)?.[1] || '')).filter((a) => a.length > 1));
    const anyChip = await page.evaluate(() => document.querySelectorAll('#view td .pchip .sw').length);
    check('accounts held: a swatch and an ink label, in the fixed channel order', anyChip > 0
      && chipRows.every((a) => a.every((k, i) => i === 0 || ORDER.indexOf(a[i - 1]) <= ORDER.indexOf(k))), JSON.stringify(chipRows.slice(0, 3)));
    check('the colophon names the window and the roster', /on the books/.test(s.colophon), s.colophon);
    await ctx.close();
  }
  {
    const { ctx, page } = await open('arkiv', 'drivers', { width: 390 });
    check('#drivers at 390: nothing scrolls sideways (the roster scrolls inside its own frame)', (await shape(page)).overflowX <= 0);
    await ctx.close();
  }
}

/* ══ #driver/overview ═════════════════════════════════════════════════════ */
if (want('driver-overview')) {
  console.log('\n#driver/overview');
  /* The Classic screen was removed (2026-12-25): the old skin's page is no
     longer reachable (index.html stamps Arkiv on every load), so its check
     went with it. */
  {
    const { ctx, page, answer } = await open('arkiv', 'driver/drv-0');
    const s = await shape(page);
    const k = answer('/api/driver/kpis');
    const st = answer('/api/driver/standing');
    const tm = (st.metrics || []).find((m) => m.key === 'trips');
    check('00: Trips the hero, the working tiles first, the money on the second row — every old tile kept',
      s.hero === 'Trips' && s.labels.slice(0, 6).join('|') === 'Trips|Days worked|Hours online|Utilisation|Completion|Typical start'
      && ['Net earnings', 'Cash on hand', 'Bank deposit', 'Fares'].every((l) => s.labels.includes(l)), JSON.stringify(s.labels));
    const d = await txtOf(page, '#view .kpis.glance .is-hero .t-d');
    const gap = Number(k.trips) - Number(tm.median);
    check('the hero\'s gap is its OWN figure against the standing\'s fleet median, worded (ruling 4)',
      s.values.Trips === (+k.trips).toLocaleString('en-US') && d.includes(`against the fleet median of ${tm.median}`)
      && d.includes(`${gap > 0 ? '+' : '−'}${Math.abs(gap)}`), d);
    check('no tile wears a tone', (await toned(page)).length === 0);
    const pb = await page.evaluate(() => {
      const probe = document.createElement('i'); probe.style.color = 'var(--ink)'; document.body.append(probe);
      const ink = getComputedStyle(probe).color; probe.remove();
      return { ink, fills: [...document.querySelectorAll('#view .pbar .pb-track i')].map((i) => getComputedStyle(i).backgroundColor),
        lines: [...document.querySelectorAll('#view .pbar .pb-f')].map((x) => x.textContent) };
    });
    check('the rank bars in ink — a semantic colour is never an area — with each row\'s value against the median on it',
      pb.fills.length > 0 && pb.fills.filter((f) => f !== pb.ink).length <= (st.metrics || []).filter((m) => m.tied > 1).length
      && pb.lines.length === pb.fills.length && pb.lines.every((l) => /fleet median/.test(l)), JSON.stringify(pb).slice(0, 300));
    const ab = Object.fromEntries(s.abs.map((a) => [a.label, a]));
    check('† a fare on every booking, counted from the kpis', ab['A fare on every booking']?.fig === `${(+k.priced_trips).toLocaleString('en-US')} of ${(+k.trips).toLocaleString('en-US')}`,
      JSON.stringify(ab['A fare on every booking']));
    await ctx.close();
  }
  {
    const { ctx, page } = await open('arkiv', 'driver/drv-0', { width: 390 });
    check('#driver/overview at 390: nothing scrolls sideways', (await shape(page)).overflowX <= 0);
    await ctx.close();
  }
}

/* ══ #driver/activity ═════════════════════════════════════════════════════ */
if (want('driver-activity')) {
  console.log('\n#driver/activity');
  /* The Classic screen was removed (2026-12-25): the old skin's page is no
     longer reachable (index.html stamps Arkiv on every load), so its check
     went with it. */
  const capOf = (page) => page.evaluate(() => [...document.querySelectorAll('#view .panel')].find((p) => /How the day was spent/.test(p.querySelector('h3')?.textContent || ''))
    ?.querySelectorAll('p.cap') ? [...[...document.querySelectorAll('#view .panel')].find((p) => /How the day was spent/.test(p.querySelector('h3')?.textContent || '')).querySelectorAll('p.cap')].map((c) => c.textContent).join(' ') : '');
  {
    const { ctx, page } = await open('arkiv', 'driver/drv-0/activity');
    const s = await shape(page);
    const cap = await capOf(page);
    const m = /: ([\d,.]+) h on job, ([\d,.]+) h waiting/.exec(cap) || [];
    check('00: on job and waiting are the ribbon caption\'s own figures, over the same days', s.values['On job'] === `${m[1]} h`
      && s.values['Waiting between jobs'] === `${m[2]} h`, JSON.stringify([s.values['On job'], s.values['Waiting between jobs'], m.slice(1)]));
    check('no availability on these days: the online tiles ABSENT with the true reason, never 0 h', /only Uber publishes it/.test(s.na.Online || '')
      && /only Uber publishes it/.test(s.na['Online, not dispatched'] || ''), JSON.stringify(s.na));
    check('† four cells and the colophon', s.abs.length === 4 && /activity/.test(s.colophon), JSON.stringify(s.abs.map((a) => a.label)));
    await ctx.close();
  }
  {
    /* Availability on every drawn day (synthetic spans), so the hero has a
       figure: it must be the caption's "of which N h … not dispatched". */
    const withOnline = (q, real) => ({ ...real, days: (real.days || []).map((d) => (d.first_min == null ? d
      : { ...d, online: [{ s: Math.max(0, d.first_min - 45), e: Math.min(1440, (d.first_min || 0) + (d.span_min || 0) + 30) }] })) });
    const { ctx, page } = await open('arkiv', 'driver/drv-0/activity', { fixtures: { '/api/driver/shift': withOnline } });
    const s = await shape(page);
    const cap = await capOf(page);
    const m = /([\d,.]+) h online, of which ([\d,.]+) h \((\d+)%\)/.exec(cap) || [];
    check('with availability: online, not dispatched is the hero, and is the caption\'s own idle figure', s.hero === 'Online, not dispatched'
      && s.values['Online, not dispatched'] === `${m[2]} h` && s.values.Online === `${m[1]} h`
      && (s.subs['Online, not dispatched'] || '').startsWith(`${m[3]}% of the time online`), JSON.stringify([s.values, m.slice(1)]));
    await ctx.close();
  }
  {
    const { ctx, page } = await open('arkiv', 'driver/drv-0/activity', { width: 390 });
    check('#driver/activity at 390: nothing scrolls sideways', (await shape(page)).overflowX <= 0);
    await ctx.close();
  }
}

/* ══ #driver/day ══════════════════════════════════════════════════════════ */
if (want('driver-day')) {
  console.log('\n#driver/day');
  const H = 'driver/drv-0/day?on=2026-09-20';
  /* The Classic screen was removed (2026-12-25): the old skin's page is no
     longer reachable (index.html stamps Arkiv on every load), so its check
     went with it. */
  {
    const { ctx, page, answer } = await open('arkiv', H);
    const s = await shape(page);
    const claim = await txtOf(page, '#view .cband .vdct-claim');
    const f = await vfig(page);
    check('00: the headline is the statement, carrying someone the hero — the same figure the claim opens with',
      s.vdctIn00 && s.hero === 'Carrying someone' && claim.startsWith(`${s.values['Carrying someone']} carrying someone`), JSON.stringify([claim, s.values]));
    check('ruling 7: the share in the statement is not repeated as a tile', !Object.values(s.values).includes(f), f);
    const k = answer('/api/driver/kpis', (q) => !!q.from);
    const d = await txtOf(page, '#view .kpis.glance .kpi:nth-child(3) .t-d');
    const per = k && +k.days_worked ? (+k.trips / +k.days_worked) : null;
    /* The page prints the month's rate through fmt(), which drops a trailing
       ".0" — 261 trips over 26 days prints "against 10", not "10.0" — so the
       figure is read back as a number and held to the endpoint's within a
       rounding step, never matched as a fixed-decimal string (that check
       failed on the evening suite whenever the month's rate landed on a
       whole number). */
    const against = (d.match(/against\s+([\d,]+(?:\.\d+)?)/) || [])[1];
    check('trips set against the driver\'s own calendar month — one request, from/to the month holding the day',
      !!k && per != null && d.includes(`a working day this month`) && against != null
        && Math.abs(Number(against.replace(/,/g, '')) - per) <= 0.05, JSON.stringify([d, against, k && [k.trips, k.days_worked]]));
    const D = answer('/api/driver/day');
    const areas = await page.evaluate(() => [...document.querySelectorAll('[data-panel="dday-areas"] .hb .k')].map((x) => x.textContent.trim()));
    const want = [...new Set((D.fixes || []).map((x) => x.area).filter(Boolean))];
    check('where the tracker saw the car: one bar per named area, a fix with none never drawn as a place',
      (D.fixes || []).length ? areas.length === Math.min(12, want.length) : true, JSON.stringify([areas, want]));
    check('† four cells, the colophon names the day', s.abs.length === 4 && /20 Sep(?!t)/.test(s.colophon), JSON.stringify([s.abs.map((a) => a.label), s.colophon]));
    await ctx.close();
  }
  {
    /* Fixes with areas (synthetic): two in one area, one in another, one
       with none and no speed — the bars name two places, the caption counts
       the one with no area, and the speed cell counts the stationary fix. */
    const fx = [{ m: 400, lat: 25.2, lng: 55.3, speed: 30, area: 'Area One' }, { m: 410, lat: 25.2, lng: 55.3, speed: 10, area: 'Area One' },
      { m: 420, lat: 25.3, lng: 55.4, speed: 5, area: 'Area Two' }, { m: 430, lat: 25.3, lng: 55.4, speed: null, area: null }];
    const { ctx, page } = await open('arkiv', H, { fixtures: { '/api/driver/day': (q, real) => ({ ...real, fixes: fx }) } });
    const s = await shape(page);
    const r = await page.evaluate(() => { const p = document.querySelector('[data-panel="dday-areas"]');
      return { bars: [...p.querySelectorAll('.hb')].map((h) => [h.querySelector('.k').textContent.trim(), h.querySelector('.v').textContent.trim()]), cap: [...p.querySelectorAll('p.cap')].pop()?.textContent || '' }; });
    check('areas ranked, the fix with no area counted in words and not drawn', JSON.stringify(r.bars) === JSON.stringify([['Area One', '2'], ['Area Two', '1']])
      && /1 carry no area/.test(r.cap), JSON.stringify(r));
    const ab = Object.fromEntries(s.abs.map((a) => [a.label, a]));
    check('† a speed on a fix: the stationary one, of all four', ab['A speed on a fix']?.fig === '1 of 4', JSON.stringify(ab['A speed on a fix']));
    await ctx.close();
  }
  {
    const { ctx, page } = await open('arkiv', H, { width: 390 });
    check('#driver/day at 390: nothing scrolls sideways', (await shape(page)).overflowX <= 0);
    await ctx.close();
  }
}

/* ══ #driver/territory ════════════════════════════════════════════════════ */
if (want('driver-territory')) {
  console.log('\n#driver/territory');
  const marks = (page) => page.evaluate(() => {
    /* 2026-11-24: the granular view — "Where they move and park". */
    const p = [...document.querySelectorAll('#view .panel')].find((x) => /Where they move and park/.test(x.querySelector('h3')?.textContent || ''));
    const paths = p ? [...p.querySelectorAll('path.leaflet-interactive')] : [];
    return { sub: p?.querySelector('p.cap, .sub')?.textContent || p?.textContent.slice(0, 200) || '',
      still: paths.filter((x) => x.classList.contains('terr-still')).map((x) => ({ fill: x.getAttribute('fill'), dash: x.getAttribute('stroke-dasharray') })),
      /* A route line has no fill by nature, and the one with the seat
         unreported is dashed: it is a line, not a ring (class terr-route). */
      hollowDashed: paths.filter((x) => !x.classList.contains('terr-route') && x.getAttribute('fill') === 'none' && x.getAttribute('stroke-dasharray')).length };
  });
  /* The Classic screen was removed (2026-12-25): the old skin's page is no
     longer reachable (index.html stamps Arkiv on every load), so its check
     went with it. */
  {
    const { ctx, page, answer } = await open('arkiv', 'driver/drv-0/territory');
    const m = await marks(page);
    /* Over all days the map opens on the places they park — one filled mark
       per spot the granular answer names. */
    const T = answer('/api/driver/movement/track');
    check('a place the car sat still is MEASURED: a filled mark, never the hollow ring kept for "not measured"',
      m.still.length === (T.parking || []).length && m.still.length > 0 && m.still.every((x) => x.fill && x.fill !== 'none' && !x.dash)
      && m.hollowDashed === 0, JSON.stringify(m).slice(0, 300));
    check('…and the subtitle says what the map shows: the car\'s own route and every stop', /own route and every stop/.test(m.sub) && !/Hollow/.test(m.sub), m.sub.slice(0, 160));
    const key = await page.evaluate(() => { const i = document.querySelector('#view .legend .terr-still-key'); return i ? getComputedStyle(i).borderStyle + ' ' + getComputedStyle(i).backgroundColor : null; });
    check('…and so does the key under the map: a filled grey swatch, not the dashed ring', !!key && !/dashed/.test(key) && !/rgba\(0, 0, 0, 0\)/.test(key), String(key));
    const s = await shape(page);
    check('the areas table and the distance bars kept; the colophon names the clusters', /Busiest pickup areas/.test(s.heads.join('|'))
      && /Trip distance mix/.test(s.heads.join('|')) && /pickup cluster/.test(s.colophon), JSON.stringify([s.heads, s.colophon]));
    await ctx.close();
  }
  {
    const { ctx, page } = await open('arkiv', 'driver/drv-0/territory', { width: 390 });
    check('#driver/territory at 390: nothing scrolls sideways', (await shape(page)).overflowX <= 0);
    await ctx.close();
  }
}

/* ══ #driver/earnings ═════════════════════════════════════════════════════ */
if (want('driver-earnings')) {
  console.log('\n#driver/earnings');
  /* AT A GLANCE IN THREE ROWS THAT ADD UP (FIX-STATUS WTM1b, the operator's
     D6). Until 2026-12-24 this held nine tiles — Gross revenue the hero,
     Net earnings after Bank collection, Cash trips (including POS), POS
     payments and Cash in hand in a row — from four records that did not
     sum to one another. The money rows are now /api/driver/money-statement,
     the Money tab's own answer; the work row keeps its readers.
     REVERSION: restore the old EARN_TILES block in api/public/driver.js and
     every check in this block but the panels, the ring and the 390 fails. */
  const OLD = ['Gross revenue', 'Bank collection', 'Net earnings', 'Cash trips (including POS)', 'POS payments', 'Cash in hand'];
  /* Tips and Tolls apart (the operator, 2026-12-24); the work row's tip
     tile is the Tip rate, so no label repeats on the page. */
  const ROW1 = ['Gross Revenue', 'Platform Commission', 'Tips', 'Tolls (Salik)', 'Net Revenue'];
  const ROW2 = ['Trips', 'Average fare', 'Tip rate', 'Revenue per km'];
  const ROW3 = ['Paid to the bank by platforms', 'Cash collected by the driver', 'Not paid yet by platforms', 'Where it is now'];
  const rows = (page) => page.evaluate(() => {
    const t = (n) => (n ? n.textContent.replace(/\s+/g, ' ').trim() : '');
    return { heads: [...document.querySelectorAll('#view h4.earn-row')].map(t),
      rows: [...document.querySelectorAll('#view .kpis')].slice(0, 3).map((k) => [...k.querySelectorAll(':scope > .kpi')].map((x) => ({
        l: t(x.querySelector('.l')), v: t(x.querySelector('.n')), s: t(x.querySelector('.s')), na: !!x.querySelector('.t-na'),
        hero: x.classList.contains('is-hero'), hl: !!x.querySelector('.hl'), href: x.getAttribute('href'),
        inBand: !!x.closest('.cband') }))),
      check: document.querySelector('#view .earn-check')?.innerHTML || '',
      checkShown: (() => { const c = document.querySelector('#view .earn-check'); return !!c && c.getClientRects().length > 0 && getComputedStyle(c).display !== 'none'; })() };
  });
  const S_OF = (answer) => answer('/api/driver/money-statement');
  /* The Classic screen was removed (2026-12-25): the old skin's page is no
     longer reachable (index.html stamps Arkiv on every load), so its check
     went with it. */
  let earnedHere = null;
  {
    const { ctx, page, answer } = await open('arkiv', 'driver/drv-0/earnings');
    const s = await shape(page);
    const S = S_OF(answer);
    const k = answer('/api/driver/kpis');
    const sumOf = (f) => S.by_platform.reduce((a, r) => a + (r[f] || 0), 0);
    /* "at least" exactly when a line is not read or is read in part (here:
       today's Uber day, which has no daily statement yet). */
    const partial = S.by_platform.some((r) => r.tips === null || r.tips_tolls_at_least_reason);
    earnedHere = s.values['Net Revenue'];
    check('the tab asked for the money statement by the profile\u2019s person', !!S && answer('/api/driver/money-statement') && S.person_id === 401, JSON.stringify(S && S.person_id));
    check('00: one glance band, five tiles, Earned the hero, untoned, one highlight', s.glanceBands === 1 && s.glance === 5 && s.hero === 'Net Revenue'
      && JSON.stringify(s.labels) === JSON.stringify(ROW1) && (await toned(page)).length === 0
      && (await page.evaluate(() => document.querySelectorAll('#view .cband .hl').length)) === 1, JSON.stringify([s.glanceBands, s.labels, s.hero]));
    check('00: the statement\u2019s own figures — riders paid, every platform\u2019s fee, tips and tolls, Earned',
      s.values['Gross Revenue'] === aedOf(sumOf('riders_paid')) && s.values['Platform Commission'] === aedOf(sumOf('fee'))
      && s.values.Tips === `${partial ? 'at least ' : ''}${aedOf(sumOf('tips'))}` && s.values['Tolls (Salik)'] === `${partial ? 'at least ' : ''}${aedOf(sumOf('tolls'))}`
      && s.values['Net Revenue'] === aedOf(S.earned), JSON.stringify(s.values));
    const num = (v) => Number(String(v).replace(/[^\d.\u2212]/g, '').replace('\u2212', '-'));
    check('…which add up: riders paid + fees + tips and tolls = Earned',
      Math.abs(num(s.values['Gross Revenue']) + num(s.values['Platform Commission']) + num(s.values.Tips) + num(s.values['Tolls (Salik)']) - num(s.values['Net Revenue'])) < 0.015, JSON.stringify(s.values));
    const R = await rows(page);
    const [, work, reach] = R.rows;
    check('the other two rows are plain rows in the same 00 band: no hero, no highlight',
      [work, reach].every((x) => x.every((y) => y.inBand && !y.hero && !y.hl)) && R.heads.join('|') === 'What they earned|How they worked|How the earnings reached the fleet',
      JSON.stringify(R.rows.map((x) => x.map((y) => [y.l, y.inBand, y.hero, y.hl]))));
    check('how they worked: trips, average fare, tips, revenue per km, from the kpis as before',
      JSON.stringify(work.map((x) => x.l)) === JSON.stringify(ROW2) && work[0].v === Number(k.trips).toLocaleString('en-US')
      && work[1].v === aedOf(k.avg_fare), JSON.stringify(work.map((x) => [x.l, x.v])));
    const P = S.places;
    check('how it reached the fleet: the platforms\u2019 transfers, the cash collected, what is not paid yet — and a door to the Money tab',
      JSON.stringify(reach.map((x) => x.l)) === JSON.stringify(ROW3)
      && reach[0].v === aedOf(P.bank.parts.uber + P.bank.parts.bolt) && reach[1].v === aedOf(P.driver.collected)
      && reach[2].v === aedOf(P.owed_platforms.value) && /^#driver\/[^/]+\/money/.test(reach[3].href || ''), JSON.stringify(reach.map((x) => [x.l, x.v, x.href])));
    const figs = [...R.check.matchAll(/<b class="num">([^<]+)<\/b>/g)].map((m) => num(m[1]));
    const total = figs.pop();
    check('the check line is on the face and closes on Earned', R.checkShown && total === num(s.values['Net Revenue'])
      && Math.abs(figs.reduce((a, b) => a + b, 0) - total) < 0.015, R.check.replace(/<[^>]+>/g, ''));
    check('…and none of the old tiles is left', !s.labels.concat(R.rows.flat().map((x) => x.l)).some((l) => OLD.includes(l)));
    const mix = answer('/api/driver/mix');
    const bar = await page.evaluate(() => { const p = [...document.querySelectorAll('#view .panel')].find((x) => /How riders paid/.test(x.querySelector('h3')?.textContent || ''));
      const segs = p ? [...p.querySelectorAll('svg rect[data-share], svg rect')].map((r) => r.getAttribute('fill') || r.style.fill) : [];
      return { ring: !!p?.querySelector('svg.donut'), segs, txt: p?.textContent || '' }; });
    check('how riders paid: one 100% bar in an achromatic ramp — payment types are not channels', !bar.ring
      && (mix.payment || []).slice(0, 3).every((x) => bar.txt.includes(x.label)) && !bar.segs.some((f) => /--c-/.test(f || '')), JSON.stringify(bar.segs.slice(0, 6)));
    /* "Where the money went" since 2026-12-17 (FIX-STATUS EBD): the
       per-platform account, between the glance and the pay. */
    check('every panel kept, the colophon set', s.heads.join('|') === 'At a glance|Where the money went|What made up the pay|How riders paid|Revenue by day|What each platform paid'
      && /earnings/.test(s.colophon), JSON.stringify(s.heads));
    await ctx.close();
  }
  {
    /* ONE EARNED, TWO TABS: the Money tab's statement prints the same figure
       (the reason the tile reads the route instead of driver_day.money). */
    const { ctx, page } = await open('arkiv', 'driver/drv-0/money');
    const cap = await page.evaluate(() => [...document.querySelectorAll('#view p.cap')].map((p) => p.textContent.replace(/\s+/g, ' ')).find((t) => /^Net Revenue /.test(t)) || '');
    check('Net Revenue here is the Money tab\u2019s Net Revenue', !!earnedHere && cap.startsWith(`Net Revenue ${earnedHere} over`), JSON.stringify([earnedHere, cap.slice(0, 80)]));
    await ctx.close();
  }
  {
    const { ctx, page } = await open('arkiv', 'driver/drv-0/earnings', { width: 390 });
    check('#driver/earnings at 390: nothing scrolls sideways', (await shape(page)).overflowX <= 0);
    await ctx.close();
  }
  {
    /* NOT PLACED ON A PERSON: the statement is over a person's accounts, so
       there is none — every money tile ABSENT with that reason in the value
       slot, never AED 0.00. REVERSION: drop the person_id test at the top of
       statementState (api/public/earnglance.js). */
    const { ctx, page, answer } = await open('arkiv', 'driver/drv-0/earnings', { fixtures: {
      '/api/driver/profile': (_q, real) => ({ ...real, person_id: null, person_ids: [] }) } });
    const s = await shape(page);
    const R = await rows(page);
    const money = R.rows.flat().filter((x) => ROW1.includes(x.l) || (ROW3.includes(x.l) && x.l !== 'Where it is now'));
    check('not placed on a person: every money tile absent, saying so', money.length === 8 && money.every((x) => x.na && /not placed on a person yet/.test(x.v))
      && /^this account is not placed on a person yet, so it has no money statement/.test(s.na['Net Revenue'] || ''), JSON.stringify(money.map((x) => [x.l, x.v.slice(0, 60)])));
    check('…the statement was not even asked for, and no check line is drawn', !answer('/api/driver/money-statement') && !R.check);
    await ctx.close();
  }
  {
    /* NOTHING ON THE STATEMENT: no line at all. The route answers earned 0
       (the sum of an empty list); the tile is ABSENT with the true reason.
       REVERSION: let statementState treat an empty by_platform as a figure. */
    const { ctx, page } = await open('arkiv', 'driver/drv-0/earnings', { fixtures: {
      '/api/driver/money-statement': (_q, real) => ({ ...real, by_platform: [], earned: 0 }) } });
    const s = await shape(page);
    check('no line on the statement: Earned absent with the true reason, not nought',
      /^not one of their \d[\d,]* bookings in this window carries an amount/.test(s.na['Net Revenue'] || '') && !/AED 0/.test(s.values['Net Revenue'] || ''),
      JSON.stringify([s.na['Net Revenue'], s.values['Net Revenue']]));
    await ctx.close();
  }
}

/* ══ #driver/quality ══════════════════════════════════════════════════════ */
if (want('driver-quality')) {
  console.log('\n#driver/quality');
  /* The Classic screen was removed (2026-12-25): the old skin's page is no
     longer reachable (index.html stamps Arkiv on every load), so its check
     went with it. */
  {
    const { ctx, page, answer } = await open('arkiv', 'driver/drv-0/quality');
    const s = await shape(page);
    const k = answer('/api/driver/kpis');
    const qy = answer('/api/driver/quality');
    const deltas = await page.evaluate(() => Object.fromEntries([...document.querySelectorAll('#view .kpis.glance > .kpi')]
      .map((t) => [t.querySelector('.l').textContent.trim(), { d: t.querySelector('.t-d')?.textContent.replace(/\s+/g, ' ').trim() || '',
        cls: t.querySelector('.t-d .dlt')?.className || '' }])));
    const gap = +(Number(k.completion_pct) - 95).toFixed(1);
    check('completion the hero, its gap to 95% worded with glyph and sign', s.hero === 'Completion'
      && deltas.Completion.d.includes('to 95%, the house threshold') && deltas.Completion.d.includes(`${gap > 0 ? '+' : gap < 0 ? '−' : ''}${Math.abs(gap).toFixed(1)}`),
      JSON.stringify(deltas.Completion));
    check('the alert rate against the fleet median, where lower is better', !qy.fleet_alerts_per_100km
      || (/against the fleet median/.test(deltas['Per 100 km'].d) && /dlt-(positive|negative|neutral)/.test(deltas['Per 100 km'].cls)), JSON.stringify(deltas['Per 100 km']));
    check('no tile wears a tone', (await toned(page)).length === 0);
    const bars = await page.evaluate(() => { const p = [...document.querySelectorAll('#view .panel')].find((x) => /Non-completed trips/.test(x.querySelector('h3')?.textContent || ''));
      return p ? [...p.querySelectorAll('.hb')].map((h) => ({ k: h.querySelector('.k')?.textContent.trim(), bg: h.querySelector('.fill')?.style.background || '' })) : []; });
    check('non-completed bars in the colour of the channel each names', bars.length > 0 && bars.every((b) => {
      const pl = (b.k.split(' · ')[1] || '').toLowerCase();
      return pl ? b.bg.includes(`--c-${pl}`) : true; }), JSON.stringify(bars.slice(0, 4)));
    await ctx.close();
  }
  {
    /* A window the alert feed was dark for: the rate is ABSENT with the
       tile's own reason, never "not measured" printed as a figure. */
    const dark = (q, real) => ({ ...real, alerts_per_100km: null, per_100km: null,
      alerts_per_100km_absent: 'the alert feed was down for every day of this window' });
    const { ctx, page } = await open('arkiv', 'driver/drv-0/quality', { fixtures: { '/api/driver/quality': dark } });
    const s = await shape(page);
    check('an unmeasured alert rate is ABSENT with the server\'s own reason, not a value reading "not measured"',
      s.na['Per 100 km'] === 'the alert feed was down for every day of this window', JSON.stringify([s.values['Per 100 km'], s.na]));
    await ctx.close();
  }
  {
    const { ctx, page } = await open('arkiv', 'driver/drv-0/quality', { width: 390 });
    check('#driver/quality at 390: nothing scrolls sideways', (await shape(page)).overflowX <= 0);
    await ctx.close();
  }
}

/* ══ #driver/record ═══════════════════════════════════════════════════════ */
if (want('driver-record')) {
  console.log('\n#driver/record');
  /* The Classic screen was removed (2026-12-25): the old skin's page is no
     longer reachable (index.html stamps Arkiv on every load), so its check
     went with it. */
  {
    const { ctx, page } = await open('arkiv', 'driver/drv-0/record');
    const s = await shape(page);
    const f = await vfig(page);
    const order = await page.evaluate(() => { const v = document.querySelector('#view .stack') || document.querySelector('#view');
      const tabs = [...document.querySelectorAll('#view .tabs')].pop(); const band = document.querySelector('#view .cband');
      return tabs && band ? !!(tabs.compareDocumentPosition(band) & Node.DOCUMENT_POSITION_FOLLOWING) : false; });
    check('the grain switch stays first; the verdict is the 00 statement', order && s.vdctIn00, String(order));
    check('ruling 7: no tile repeats the verdict\'s figure, and the rest of the positions are kept',
      !Object.values(s.values).includes(f) && ['Position on jobs', 'Gross revenue', 'Position on value', 'Active days', 'Jobs a day'].every((l) => l in s.values || l in s.na),
      JSON.stringify([f, s.values]));
    check('no tile toned, none a bare dash; every chart and the period table kept', (await toned(page)).length === 0 && !s.bare.length
      && ['Jobs done, week by week', 'Gross revenue, week by week', 'Where they stood, week by week', 'Every period on record', 'How to read this'].every((h) => s.heads.includes(h)),
      JSON.stringify(s.heads));
    await ctx.close();
  }
  {
    const { ctx, page } = await open('arkiv', 'driver/drv-0/record?grain=month');
    const s = await shape(page);
    check('month by month: the band and the colophon say the grain', /month by month/.test(s.colophon) && s.vdctIn00, s.colophon);
    await ctx.close();
  }
  {
    const { ctx, page } = await open('arkiv', 'driver/drv-0/record', { width: 390 });
    check('#driver/record at 390: nothing scrolls sideways', (await shape(page)).overflowX <= 0);
    await ctx.close();
  }
}

/* ══ #driver/money ════════════════════════════════════════════════════════ */
if (want('driver-money')) {
  console.log('\n#driver/money');
  /* The Classic screen was removed (2026-12-25): the old skin's page is no
     longer reachable (index.html stamps Arkiv on every load), so its check
     went with it. */
  {
    const { ctx, page, answer } = await open('arkiv', 'driver/U-TARIQ/money');
    const s = await shape(page);
    const ex = answer('/api/ledger/exposure');
    const p = (ex.people || [])[0];
    /* driver-money-window was the retired Over panel (2026-12-24, WTM2a):
       its flows are the money statement's now, checked on drv-0 below. */
    const inPanels = await page.evaluate(() => ['driver-money'].map((k) => !!document.querySelector(`[data-panel="${k}"] .kpis.glance`)));
    check('restyle only: each tile row stays in the panel it sits in, drawn as glance tiles', inPanels.every(Boolean), JSON.stringify(inPanels));
    check('the positions are the ledger\'s own figures', s.values['Owed in total'] === aedOf(p.owes.total)
      && s.values['Advances outstanding'] === aedOf(p.owes.advance), JSON.stringify(s.values));
    check('no tile toned, none a bare dash', (await toned(page)).length === 0 && !s.bare.length);
    await ctx.close();
  }
  {
    const { ctx, page } = await open('arkiv', 'driver/drv-0/money');
    const s = await shape(page);
    /* The flows moved from the retired Over panel into the money statement
       (WTM2a): its tiles are glance tiles inside their panel, with no bare
       dash — a place not measured prints its reason in the value slot. */
    const where = await page.evaluate(() => !!document.querySelector('[data-panel="driver-money-where"] .kpis.glance'));
    check('the money statement’s places are glance tiles in their panel, none a bare dash', where && !s.bare.length,
      JSON.stringify({ where, bare: s.bare }));
    check('every path sets the colophon, the no-record one included', /positions as of today/.test(s.colophon), s.colophon);
    await ctx.close();
  }
  {
    /* Books nobody has written in: the advance and deduction tiles are
       ABSENT with the server's books_absent_reason — their sub-lines say what
       the figure means, which is not why it is missing. And a tile row in a
       panel has no hero and no highlight. */
    const why = 'nothing has ever been recorded against this person on the advance or deduction books';
    const noBooks = (q, real) => ({ ...real, people: (real.people || []).map((x) => ({ ...x,
      owes: { ...x.owes, advance: null, deduction: null, books_recorded: false, books_absent_reason: why } })) });
    const { ctx, page } = await open('arkiv', 'driver/U-TARIQ/money', { fixtures: { '/api/ledger/exposure': noBooks } });
    const s = await shape(page);
    check('advances and deductions ABSENT with the books\' true reason, not their definitions', s.na['Advances outstanding'] === why
      && s.na.Deductions === why, JSON.stringify(s.na));
    const heroes = await page.evaluate(() => document.querySelectorAll('#view [data-panel^="driver-money"] .is-hero, #view [data-panel^="driver-money"] .hl').length);
    check('a tile row inside a panel has no hero and no highlight', heroes === 0, String(heroes));
    await ctx.close();
  }
  {
    const { ctx, page } = await open('arkiv', 'driver/U-TARIQ/money', { width: 390 });
    check('#driver/money at 390: nothing scrolls sideways', (await shape(page)).overflowX <= 0);
    await ctx.close();
  }
}

/* ══ #driver/trips ════════════════════════════════════════════════════════ */
if (want('driver-trips')) {
  console.log('\n#driver/trips');
  const pills = (page) => page.evaluate(() => {
    const t = [...document.querySelectorAll('#view table')].find((x) => /Status/.test(x.querySelector('thead')?.textContent || ''));
    const i = t ? [...t.querySelectorAll('thead th')].findIndex((th) => /^Status/.test(th.textContent.trim())) : -1;
    return t && i >= 0 ? [...t.querySelectorAll('tbody tr')].map((tr) => tr.children[i]?.querySelector('.pill')?.className || '').filter(Boolean) : [];
  });
  /* The Classic screen was removed (2026-12-25): the old skin's page is no
     longer reachable (index.html stamps Arkiv on every load), so its check
     went with it. */
  {
    const { ctx, page } = await open('arkiv', 'driver/drv-0/trips');
    const p = await pills(page);
    const s = await shape(page);
    check('an outcome is not better or worse: every booking\'s status an ink pill (a journey nobody booked keeps its flag)',
      p.length > 0 && p.every((c) => !/\b(ok|warn)\b/.test(c)), JSON.stringify(p.slice(0, 6)));
    check('the table, its paging and its journeys kept; the colophon counts the bookings', /Trip records/.test(s.heads.join('|')) && /booking/.test(s.colophon), s.colophon);
    await ctx.close();
  }
  {
    const { ctx, page } = await open('arkiv', 'driver/drv-0/trips', { width: 390 });
    check('#driver/trips at 390: nothing scrolls sideways', (await shape(page)).overflowX <= 0);
    await ctx.close();
  }
}

/* ══ #driver/unauthorized ═════════════════════════════════════════════════ */
if (want('driver-unauthorized')) {
  console.log('\n#driver/unauthorized');
  /* The window nobody watched: no seat-occupancy evidence at all. */
  const blind = (q, real) => ({ ...real, coverage: { ...(real.coverage || {}), days_with_data: 0 },
    attributed: { ...(real.attributed || {}), total: 0, rows: [], by_tier: {} },
    also_a_candidate: { ...(real.also_a_candidate || {}), total: 0, rows: [] } });
  /* The Classic screen was removed (2026-12-25): the old skin's page is no
     longer reachable (index.html stamps Arkiv on every load), so its check
     went with it. */
  {
    const { ctx, page, answer } = await open('arkiv', 'driver/drv-0/unauthorized');
    const s = await shape(page);
    const U = answer('/api/driver/unauthorized');
    const first = await page.evaluate(() => { const b = document.querySelector('#view .cband'); const p = [...document.querySelectorAll('#view .panel')][0];
      return !!(b && p && (b.compareDocumentPosition(p) & Node.DOCUMENT_POSITION_FOLLOWING)); });
    check('00 above the panel, the tiles the endpoint\'s own counts, untoned', first && s.values['Named beside'] === (+U.attributed.total).toLocaleString('en-US')
      && (await toned(page)).length === 0, JSON.stringify(s.values));
    await ctx.close();
  }
  {
    const { ctx, page } = await open('arkiv', 'driver/drv-0/unauthorized', { fixtures: { '/api/driver/unauthorized': blind } });
    const s = await shape(page);
    const why = /nothing was looked at/;
    check('THE TRUTH FIX: nothing was looked at, so every tile is ABSENT with that reason — never five zeros and "AED 0 … AED 0"',
      s.glance === 7 && Object.keys(s.na).length === 7 && Object.values(s.na).every((n) => why.test(n))
      && !(await txtOf(page, '#view .cband')).includes('AED 0'), JSON.stringify(s.na).slice(0, 200));
    await ctx.close();
  }
  {
    const { ctx, page } = await open('arkiv', 'driver/drv-0/unauthorized', { fixtures: { '/api/driver/unauthorized': [] } });
    check('an unreadable answer keeps its own note and draws no band at all', !(await page.$('#view .cband'))
      && /cannot read/.test(await txtOf(page, '#view')));
    await ctx.close();
  }
  {
    const { ctx, page } = await open('arkiv', 'driver/drv-0/unauthorized', { width: 390 });
    check('#driver/unauthorized at 390: nothing scrolls sideways', (await shape(page)).overflowX <= 0);
    await ctx.close();
  }
}

/* ══ #online-time ═════════════════════════════════════════════════════════ */
if (want('online-time')) {
  console.log('\n#online-time');
  /* The Classic screen was removed (2026-12-25): the old skin's page is no
     longer reachable (index.html stamps Arkiv on every load), so its check
     went with it. */
  {
    const { ctx, page, answer } = await open('arkiv', 'online-time');
    const s = await shape(page);
    const d = answer('/api/online-time');
    const t = d.totals;
    check('00: late the hero, the four verdict tiles with their counts, the wait to a first job beside them',
      s.hero === 'Late' && s.values.Late === (+t.late).toLocaleString('en-US') && s.values['On time'] === (+t.on_time).toLocaleString('en-US')
      && s.labels.join('|') === 'Late|On time|Cannot be judged|Drove|Wait to a first job', JSON.stringify(s.values));
    const order = await page.evaluate(() => { const b = document.querySelector('#view .cband'); const p = [...document.querySelectorAll('#view .panel')][0];
      return { bandFirst: !!(b && p && (b.compareDocumentPosition(p) & Node.DOCUMENT_POSITION_FOLLOWING)), pickers: !!p?.querySelector('input[type=date]') && !!p?.querySelector('input[type=time]') }; });
    check('the band leads; the day and start pickers stay in the page panel (the review\'s correction)', order.bandFirst && order.pickers, JSON.stringify(order));
    const cells = await page.evaluate(() => { const t = [...document.querySelectorAll('#view table')].find((x) => /Online/.test(x.querySelector('thead')?.textContent || ''));
      return t ? { pink: t.querySelectorAll('tbody .tag.bad').length, gaps: [...t.querySelectorAll('tbody .dlt')].map((x) => x.textContent.replace(/\s+/g, ' ')) } : null; });
    const late = (d.rows || []).filter((r) => r.late && r.online_local).length;
    check('a late start is a worded gap with glyph and sign, never a pink pill', cells && cells.pink === 0
      && cells.gaps.length === late && cells.gaps.every((g) => /late/.test(g)), JSON.stringify(cells));
    const ch = await page.evaluate(() => [...document.querySelectorAll('#view table tbody td .pchip .sw')].map((x) => x.className.match(/ch-(\w+)/)?.[1]));
    check('portals as swatch chips', ch.length > 0, String(ch.length));
    const waitTxt = await txtOf(page, '[data-panel="ot-wait"]');
    check('§ online to a first job, from the same rows; nobody with no booking yet drawn as a wait', /came online and then took a booking/.test(waitTxt), waitTxt.slice(-200));
    check('† four cells and the colophon naming the day and the start', s.abs.length === 4 && /start \d\d:\d\d/.test(s.colophon), JSON.stringify([s.abs.map((a) => a.label), s.colophon]));
    await ctx.close();
  }
  {
    /* Two late starters (synthetic): each Online cell is its time and a
       worded gap — "▲ +84 min late" — and no row carries the pink pill. */
    let n = 0;
    const lateF = (q, real) => ({ ...real, rows: (real.rows || []).map((r) => (r.online_local && n < 2
      ? (n += 1, { ...r, late: true, minutes_late: n === 1 ? 84 : 12 }) : r)) });
    const { ctx, page } = await open('arkiv', 'online-time', { fixtures: { '/api/online-time': lateF } });
    const cells = await page.evaluate(() => { const t = [...document.querySelectorAll('#view table')].find((x) => /Online/.test(x.querySelector('thead')?.textContent || ''));
      return t ? { pink: t.querySelectorAll('tbody .tag.bad').length, gaps: [...t.querySelectorAll('tbody .dlt')].map((x) => x.textContent.replace(/\s+/g, '')) } : null; });
    check('late starters: the gap in words with glyph and sign (+84 min late), no pink pill', cells && cells.pink === 0
      && cells.gaps.length >= 1 && cells.gaps.every((g) => /late/.test(g)) && cells.gaps.some((g) => /▲\+84min.*late/.test(g)), JSON.stringify(cells));
    await ctx.close();
  }
  {
    /* No readable start: the verdict tiles are ABSENT with the endpoint's
       own sentence, never two bold zeros (onlinetime.js keeps the old
       expressions the old test pins). */
    const noStart = (q, real) => ({ ...real, expected_start: null, start_why: 'no expected start could be read from the request' });
    const { ctx, page } = await open('arkiv', 'online-time', { fixtures: { '/api/online-time': noStart } });
    const s = await shape(page);
    check('no start time: Late and On time ABSENT with the endpoint\'s own reason', s.na.Late === 'no expected start could be read from the request'
      && s.na['On time'] === 'no expected start could be read from the request', JSON.stringify(s.na));
    await ctx.close();
  }
  {
    const { ctx, page } = await open('arkiv', 'online-time', { width: 390 });
    check('#online-time at 390: nothing scrolls sideways', (await shape(page)).overflowX <= 0);
    await ctx.close();
  }
}

/* ══ #performer ═══════════════════════════════════════════════════════════ */
if (want('performer')) {
  console.log('\n#performer');
  /* The Classic screen was removed (2026-12-25): the old skin's page is no
     longer reachable (index.html stamps Arkiv on every load), so its check
     went with it. */
  {
    const unrec = (q, real) => ({ ...real, areas: [...(real.areas || []), { area: '(unrecorded)', picked_up: 7 }] });
    const { ctx, page, answer } = await open('arkiv', 'performer/drv-0', { fixtures: { '/api/performer': unrec } });
    const s = await shape(page);
    const p = answer('/api/performer');
    const E = answer('/api/economics/drivers');
    const me = (E.rows || []).find((r) => r.driver_ext_id === 'drv-0' || (r.ids || []).includes('drv-0'));
    const earners = (E.rows || []).filter((r) => Number(r.money) > 0);
    check('00: the week\'s money the hero, from the economics row the ranking reads', s.hero === 'Net Revenue' && !!me && s.values['Net Revenue'] === aedOf(me.money), JSON.stringify([s.values, me?.money]));
    const d = await txtOf(page, '#view .kpis.glance .is-hero .t-d');
    check('…set against the mean of everybody who earned that week, worded', d.includes(`the average of the ${earners.length} who brought in revenue`), d);
    check('the five live tiles kept with their figures, the three rates beside them', s.values.Bookings === (+p.bookings).toLocaleString('en-US')
      && ['Days worked', 'Carrying someone', 'Of time on the road', 'Waiting between jobs', 'Net Revenue per day worked', 'Net Revenue per hour online', 'Net Revenue per trip'].every((l) => l in s.values || l in s.na),
      JSON.stringify(Object.keys(s.values)));
    const t = await page.evaluate(() => { const panel = [...document.querySelectorAll('#view .panel')].find((x) => /day by day/.test(x.querySelector('h3')?.textContent || ''));
      return panel ? [...panel.querySelectorAll('thead th')].map((th) => th.textContent.trim()) : []; });
    check('the day-by-day table keeps its eleven columns and gains Fares', t.length === 12 && /^Fares/.test(t[11]), JSON.stringify(t));
    const areas = await page.evaluate(() => { const panel = [...document.querySelectorAll('#view .panel')].find((x) => /Where they picked up/.test(x.querySelector('h3')?.textContent || ''));
      return { bars: [...panel.querySelectorAll('.hb .k')].map((k) => k.textContent.trim()), cap: panel.textContent }; });
    const unrecN = (p.areas || []).filter((a) => /unrecorded/i.test(a.area)).reduce((x, a) => x + a.picked_up, 0);
    check('"(unrecorded)" is not drawn as a place; the caption counts it', !areas.bars.some((b) => /unrecorded/i.test(b))
      && areas.cap.includes(`${unrecN} pickups carry no recorded address`), JSON.stringify([areas.bars, unrecN]));
    check('the week as a chart above the table; † four cells', /The week, as carrying and waiting/.test(s.heads.join('|')) && s.abs.length === 4, JSON.stringify(s.heads));
    await ctx.close();
  }
  {
    const { ctx, page } = await open('arkiv', 'performer/drv-0', { width: 390 });
    check('#performer at 390: nothing scrolls sideways', (await shape(page)).overflowX <= 0);
    await ctx.close();
  }
}

/* ══ #cohort ══════════════════════════════════════════════════════════════ */
if (want('cohort')) {
  console.log('\n#cohort');
  /* The Classic screen was removed (2026-12-25): the old skin's page is no
     longer reachable (index.html stamps Arkiv on every load), so its check
     went with it. */
  {
    const { ctx, page, answer } = await open('arkiv', 'cohort/unit-licence-due');
    const s = await shape(page);
    const E = answer('/api/economics/drivers');
    const rows = (E.rows || []).filter((r) => r.licence_days_left != null && r.licence_days_left < 30);
    const lapsed = rows.filter((r) => r.licence_days_left < 0).length;
    const due = rows.filter((r) => r.licence_days_left >= 0).length;
    check('THE TRUTH FIX: lapsed and due are two tiles over the same predicate', s.values['Already lapsed'] === String(lapsed)
      && s.values['Due within 30 days'] === String(due) && !('Licences due' in s.values), JSON.stringify(s.values));
    const claim = await txtOf(page, '#view .cband .vdct-claim');
    check('…and a set with a lapsed member says "licence expired or expiring"', lapsed ? /licence expired or expiring/.test(claim) : true, claim);
    const f = await vfig(page);
    /* The People tile IS the verdict's count and folds into it. "Already
       lapsed" can equal it — when every member has lapsed — and is a
       different fact, which is the point of the truth fix. */
    check('ruling 7: the count the verdict states is not a tile of its own', !['People', 'Person'].some((l) => l in s.values)
      && Object.entries(s.values).filter(([, v]) => v === f).every(([l]) => l === 'Already lapsed' || l === 'Due within 30 days'), JSON.stringify([f, s.values]));
    const ch = await page.evaluate(() => [...document.querySelectorAll('[data-panel="cohort-chan"] .hb .k')].map((k) => k.textContent.trim()));
    check('which channels carry them, by member', ch.length > 0, JSON.stringify(ch));
    const ans = await page.evaluate(() => [...document.querySelectorAll('[data-panel="cohort-answered"] .hb')].map((h) => h.querySelector('.v')?.textContent.trim()));
    check('what every other system could answer: N of M per system, off the cards\' own join', ans.length === 8 && ans.every((v) => new RegExp(`of ${rows.length}$`).test(v)), JSON.stringify(ans));
    check('the full list and the member cards kept; † and colophon', s.heads.includes('The full list') && s.heads.includes('What each system holds')
      && s.abs.length >= 1 && /from Revenue per car and driver/.test(s.colophon), JSON.stringify([s.heads, s.colophon]));
    await ctx.close();
  }
  {
    const { ctx, page } = await open('arkiv', 'cohort/roster-blocked');
    const s = await shape(page);
    check('another set converts too: band, no tone, no bare dash', s.vdctIn00 && (await toned(page)).length === 0 && !s.bare.length, JSON.stringify(s.values));
    await ctx.close();
  }
  {
    const { ctx, page } = await open('arkiv', 'cohort/unit-licence-due', { width: 390 });
    check('#cohort at 390: nothing scrolls sideways', (await shape(page)).overflowX <= 0);
    await ctx.close();
  }
}

/* ══ #cancellations ═══════════════════════════════════════════════════════ */
if (want('cancellations')) {
  console.log('\n#cancellations');
  /* The Classic screen was removed (2026-12-25): the old skin's page is no
     longer reachable (index.html stamps Arkiv on every load), so its check
     went with it. */
  {
    const { ctx, page, answer } = await open('arkiv', 'cancellations');
    const s = await shape(page);
    const d = answer('/api/cancellations');
    const t = d.totals || {};
    const R = d.rows || [];
    const n = (v) => (+v || 0).toLocaleString('en-US');
    check('00: five tiles off the totals, Dropped a job the hero', s.glance === 5 && s.hero === 'Dropped a job'
      && s.values.Cancellations === n(t.cancelled) && s.values['Dropped a job'] === n(t.dropped)
      && s.values['Offers not taken'] === n(t.declined) && s.values['By the rider'] === n(t.by_rider)
      && s.values['Nobody said who'] === n(t.unattributed), JSON.stringify([s.hero, s.values, t]));
    const bk = R.reduce((a, r) => a + (+r.bookings || 0), 0);
    const pc = ((+t.cancelled / bk) * 100).toFixed(1);
    check('the plan\'s sub-lines: the share of the bookings these drivers took, and who called none off',
      s.subs.Cancellations === `${pc}% of the ${n(bk)} bookings these ${R.length} driver${R.length === 1 ? '' : 's'} took`
      && /called none off themselves|every driver here called at least one off/.test(s.subs['Dropped a job']), JSON.stringify(s.subs));
    check('no tile wears a tone, none prints a bare dash', (await toned(page)).length === 0 && !s.bare.length);
    const H = s.heads;
    check('order: 00 → who called it off | what a driver cancellation was → the table → by rank → by group → †',
      H[0] === 'At a glance' && H[1] === 'Who called it off' && H[2] === 'What a driver cancellation was'
      && H[3] === 'Cancellations by driver' && H[4] === 'Cancellations per driver, by rank'
      && H[5] === 'Dropped after accepting, by who works Bolt' && /^† /.test(H[6]), JSON.stringify(H));
    const who = await page.evaluate(() => [...document.querySelectorAll('[data-panel="canc-who"] .hb')].map((h) => ({
      k: h.querySelector('.k').textContent.trim(), v: h.querySelector('.v').textContent.trim(),
      c: h.querySelector('.fill').getAttribute('style') })));
    const up = [...new Set(R.flatMap((r) => r.unattributed_platforms || []))];
    const nb = who.find((w) => /^Nobody said who/.test(w.k));
    check('who called it off: four bars off the totals; the rider ink, the driver grey, nobody-said-who in its one channel\'s colour',
      who.length === 4 && who[0].v === n(t.by_rider) && who[1].v === n(t.dropped) && who[2].v === n(t.declined)
      && nb?.v === n(t.unattributed) && /--ink\)/.test(who[0].c) && /--grey\)/.test(who[1].c)
      && (up.length === 1 ? nb.c.includes(`--c-${up[0]})`) : /--ink\)/.test(nb.c)), JSON.stringify([who, up]));
    const comp = await page.evaluate(() => ({ fills: [...document.querySelectorAll('[data-panel="canc-what"] svg rect[data-fade]')].map((r) => r.getAttribute('fill')),
      cap: [...document.querySelectorAll('[data-panel="canc-what"] p.cap')].pop()?.textContent || '' }));
    const sum = (k) => R.reduce((a, r) => a + (+r[k] || 0), 0);
    check('what a driver cancellation was: one bar cut by the channel whose status word it is, the counts beneath',
      comp.fills.includes('var(--c-bolt)') && comp.cap.includes(`Bolt offers declined or unanswered ${n(t.declined)}`)
      && (sum('driver_cancelled_uber') ? comp.cap.includes(`Uber jobs cancelled after accepting ${n(sum('driver_cancelled_uber'))}`) : true),
      JSON.stringify(comp));
    const tbl = await page.evaluate(() => {
      const p = [...document.querySelectorAll('#view .panel')].find((x) => x.querySelector('h3')?.textContent === 'Cancellations by driver');
      const th = p ? [...p.querySelectorAll('thead th')].length : 0;
      const col = p ? [...p.querySelectorAll('thead th')].findIndex((x) => /Dropped a job/.test(x.textContent)) : -1;
      return { th, tel: p ? p.querySelectorAll('a[href^="tel:"]').length : 0, pills: p ? p.querySelectorAll('td .pill.err, td .pill.warn').length : -1,
        first: p && col >= 0 ? p.querySelector(`tbody tr td:nth-child(${col + 1})`)?.textContent.trim() : null };
    });
    const maxDrop = Math.max(0, ...R.map((r) => +r.dropped || 0));
    check('the table: ten columns, tel: links, dropped descending, and the counts ink — no red or amber fill',
      tbl.th === 10 && tbl.tel > 0 && tbl.pills === 0 && tbl.first === (maxDrop ? n(maxDrop) : '—'), JSON.stringify([tbl, maxDrop]));
    const rank = await page.evaluate(() => [...document.querySelectorAll('[data-panel="canc-rank"] p.cap')].pop()?.textContent || '');
    const cs = R.map((r) => +r.cancelled || 0).sort((a, b) => b - a);
    check('by rank: the most and the median named', rank.includes(`the most cancelled ${n(cs[0])}`), rank);
    const grp = await page.evaluate(() => [...document.querySelectorAll('[data-panel="canc-group"] .hb')].map((h) => [h.querySelector('.k').textContent.trim(), h.querySelector('.v').textContent.trim()]));
    const g = (on) => { const x = R.filter((r) => !!r.on_offer_channel === on); const acc = x.reduce((a, r) => a + (+r.accepted || 0), 0);
      return acc ? `${((x.reduce((a, r) => a + (+r.dropped || 0), 0) / acc) * 100).toFixed(1)}%` : null; };
    check('by group: dropped over accepted, the one basis both groups share', (g(true) == null || grp.some(([k, v]) => /^Work Bolt/.test(k) && v === g(true)))
      && (g(false) == null || grp.some(([k, v]) => /^Do not/.test(k) && v === g(false))), JSON.stringify([grp, g(true), g(false)]));
    const ab = Object.fromEntries(s.abs.map((a) => [a.label, a]));
    const noRating = R.filter((r) => r.rating == null).length;
    check('†: the API\'s unattributed sentence, the offers note, and the unrated drivers counted — the notes moved, text unchanged',
      s.abs.length === 3 && (!d.unattributed_why || ab['Who cancelled, on some channels']?.why === d.unattributed_why)
      && (!t.declined || /are shown apart from dropped jobs rather than added to them/.test(ab['Offers on the other channels']?.why || ''))
      && (noRating ? ab['A rating']?.fig === `${noRating} of ${R.length}` : ab['A rating']?.none), JSON.stringify(s.abs.map((a) => [a.label, a.fig])));
    const loose = await page.evaluate(() => [...document.querySelectorAll('#view .panel .note')].map((x) => x.textContent.slice(0, 60)));
    check('the notes are not also printed under the table', !loose.some((x) => /are offers a driver declined/.test(x)), JSON.stringify(loose));
    check('the colophon names the window and the count', new RegExp(`${n(t.cancelled)} cancellations`).test(s.colophon), s.colophon);
    await ctx.close();
  }
  {
    const { ctx, page } = await open('arkiv', 'cancellations', { width: 390 });
    check('#cancellations at 390: nothing scrolls sideways', (await shape(page)).overflowX <= 0);
    await ctx.close();
  }
}

/* ══ #roster and its four tabs ════════════════════════════════════════════ */
if (want('roster')) {
  console.log('\n#roster');
  const panelBy = (page, title) => page.evaluate((t) => {
    const p = [...document.querySelectorAll('#view .panel')].find((x) => (x.querySelector('h3')?.textContent || '').startsWith(t));
    return p ? { text: p.textContent.replace(/\s+/g, ' '), bars: [...p.querySelectorAll('.hb')].map((h) => [h.querySelector('.k').textContent.trim(), h.querySelector('.v').textContent.trim(), h.querySelector('.fill').getAttribute('style')]),
      segs: [...p.querySelectorAll('svg rect[data-fade]')].map((r) => ({ fill: r.getAttribute('fill'), click: r.style.cursor === 'pointer' })),
      caps: [...p.querySelectorAll('p.cap')].map((c) => c.textContent) } : null;
  }, title);
  /* The Classic screen was removed (2026-12-25): the old skin's page is no
     longer reachable (index.html stamps Arkiv on every load), so its check
     went with it. */
  {
    const { ctx, page, answer } = await open('arkiv', 'roster');
    const s = await shape(page);
    const d = answer('/api/roster');
    const t = d.totals || {};
    const P = d.people || [];
    const n = (v) => (+v || 0).toLocaleString('en-US');
    const notEarning = (t.idle_this_window || 0) + (t.never_started || 0);
    const pct = t.people ? Math.round((notEarning / t.people) * 100) : 0;
    const figLabel = t.blocked ? 'Stopped everywhere' : pct >= 40 ? null : 'Drove in this window';
    check('00: the verdict in the band; ruling 7 folds the tile the verdict IS, by name, and keeps every other',
      s.vdctIn00 && (!figLabel || !(figLabel in s.values)) && s.values['People on the books'] === n(t.people)
      && s.values['Able to earn, earning nothing'] === n(t.idle_this_window) && s.values['Recruited, never driven'] === n(t.never_started)
      && (figLabel === 'Drove in this window' || s.values['Drove in this window'] === n(t.working)), JSON.stringify([figLabel, s.values]));
    check('every cohort link kept on the tiles that had one', (!t.idle_this_window || /roster-idle/.test(s.hrefs['Able to earn, earning nothing'] || ''))
      && (!t.never_started || /roster-never-started/.test(s.hrefs['Recruited, never driven'] || '')), JSON.stringify(s.hrefs));
    check('no tile wears a tone, none prints a bare dash', (await toned(page)).length === 0 && !s.bare.length);
    const st = await panelBy(page, 'What everyone is doing');
    check('the standings: one 100% bar, no ring, every segment but the fold still opening its people', s.rings === 0 && st.segs.length > 0
      && st.segs.filter((x) => !/--grey/.test(x.fill)).every((x) => x.click), JSON.stringify(st.segs));
    const cap = st.caps.find((x) => /Every segment opens the people behind it/.test(x)) || '';
    const parts = cap.replace(/\. Every segment.*$/, '').split(' · ').map((x) => +(x.match(/([\d,]+)$/)?.[1] || 'NaN').toString().replace(/,/g, ''));
    check('…with the count of each standing beneath it, summing to everyone on the books', parts.length === new Set(P.map((x) => x.category)).size
      && parts.reduce((a, x) => a + x, 0) === P.length, JSON.stringify([cap, parts]));
    const rec = await panelBy(page, 'When each person last took a booking');
    const B = [[0, 1], [1, 7], [7, 30], [30, 90], [90, 180], [180, Infinity]];
    const dated = P.filter((r) => r.days_since_last_trip != null && r.last_ever);
    const bins = B.map(([lo, hi]) => String(dated.filter((r) => r.days_since_last_trip >= lo && r.days_since_last_trip < hi).length));
    check('recency (new): six bins off people[].days_since_last_trip; never-driven counted in words, never drawn as a gap',
      rec && JSON.stringify(rec.bars.map((b) => b[1])) === JSON.stringify(bins)
      && (!P.some((r) => r.lifetime_trips === 0) || /never took one/.test(rec.caps.join(' '))), JSON.stringify([rec?.bars, bins]));
    const plat = await panelBy(page, 'How many platforms each person works');
    check('platforms per person in the job token', plat.bars.length > 0 && plat.bars.every((b) => /--mk-fill/.test(b[2])), JSON.stringify(plat.bars));
    const tbl = await page.evaluate(() => {
      const p = document.querySelector('[data-panel="roster-table"]');
      const td = p?.querySelector('tbody td:first-child');
      return { toned: p ? p.querySelectorAll('td .pill.warn, td .pill.err, td .pill.bad, td .pill.ok').length : -1,
        chips: p ? p.querySelectorAll('td .pill').length : 0, minW: td ? parseFloat(getComputedStyle(td).minWidth) : 0,
        cols: p ? p.querySelectorAll('thead th').length : 0 };
    });
    check('the table kept, its standings ink chips, the Driver column given a floor', tbl.chips > 0 && tbl.toned === 0 && tbl.minW > 100 && tbl.cols >= 10, JSON.stringify(tbl));
    const ab = Object.fromEntries(s.abs.map((a) => [a.label, a]));
    const noReason = P.filter((r) => !r.reason).length;
    check('†: the reasonless rows counted, the company-account flag absent with its true reason, the caveat moved',
      (noReason ? ab['A reason for the standing']?.fig === `${noReason} of ${P.length}` : ab['A reason for the standing']?.none)
      && /nothing on \/api\/roster marks one/.test(ab['Rows that are not people']?.why || '') && ab['What the roster cannot say']?.why === d.caveat,
      JSON.stringify(s.abs.map((a) => [a.label, a.fig])));
    check('the colophon names the window and the roster', new RegExp(`${n(t.people)} on the books`).test(s.colophon), s.colophon);
    await ctx.close();
  }
  {
    const { ctx, page, answer } = await open('arkiv', 'roster/pipeline');
    const P = (answer('/api/roster').people || []).filter((x) => ['in_pipeline', 'never_started', 'unclassified', 'activity_unknown'].includes(x.category));
    const pp = await panelBy(page, 'Which of the four it is');
    const s = await shape(page);
    check('pipeline: the four states as one 100% bar, and the table', pp && pp.segs.length > 0 && s.heads.some((h) => /^Not yet earning — /.test(h)), JSON.stringify([pp?.segs, s.heads]));
    const noReason = P.filter((r) => !r.reason).length;
    check('pipeline †: the rows with no reason counted', s.abs.find((a) => a.label === 'A reason for the standing')?.fig === (noReason ? `${noReason} of ${P.length}` : 'Every one has one'), JSON.stringify(s.abs));
    await ctx.close();
  }
  {
    const { ctx, page, answer } = await open('arkiv', 'roster/idle');
    const P = (answer('/api/roster').people || []).filter((x) => x.category === 'idle_this_window' && x.days_since_last_trip != null)
      .sort((a, b) => b.days_since_last_trip - a.days_since_last_trip).slice(0, 12);
    const dp = await panelBy(page, 'Dormant longest');
    const s = await shape(page);
    check('idle: dormant longest, the oldest last booking first, ink bars', dp && JSON.stringify(dp.bars.map((b) => b[1])) === JSON.stringify(P.map((r) => `${r.days_since_last_trip} days`))
      && dp.bars.every((b) => /--mk-fill/.test(b[2])), JSON.stringify([dp?.bars, P.map((r) => r.days_since_last_trip)]));
    const loose = await page.evaluate(() => [...document.querySelectorAll('#view > * .note, #view .stack > .note')].map((x) => x.textContent));
    check('idle: the widen-the-range note moved into †, not also printed loose', /Widen the range above/.test(s.abs.find((a) => a.label === 'Why they took nothing')?.why || '')
      && !loose.some((x) => /Widen the range above/.test(x)), JSON.stringify(loose));
    await ctx.close();
  }
  {
    const { ctx, page, answer } = await open('arkiv', 'roster/blocked');
    const P = (answer('/api/roster').people || []).filter((x) => x.category === 'blocked');
    const holding = P.filter((x) => x.holding_vehicle_while_blocked);
    const r = await page.evaluate(() => {
      const cell = [...document.querySelectorAll('#view .absb-cell')].find((c) => /Holding a car while stopped/.test(c.textContent));
      return { cell: !!cell, links: cell ? cell.querySelectorAll('a[href*="vehicle"]').length : 0, fig: cell?.querySelector('.absb-fig')?.textContent.trim(),
        loose: [...document.querySelectorAll('#view .note')].some((n) => /still (has|have) a vehicle attached/.test(n.textContent)) };
    });
    check('blocked: the holding-a-car note in †, its plates still linked, not also loose', !holding.length
      || (r.cell && r.links > 0 && r.fig === `${holding.length} of ${P.length}` && !r.loose), JSON.stringify(r));
    await ctx.close();
  }
  {
    const { ctx, page, answer } = await open('arkiv', 'roster/states');
    const d = answer('/api/roster/states');
    const s = await shape(page);
    const plats = [...new Set((d.by_state || []).map((r) => r.platform))];
    const mult = await page.evaluate(() => [...document.querySelectorAll('[data-panel="roster-multiples"] .grid > div')].map((b) => ({
      name: b.querySelector('p.cap')?.textContent.trim(), fills: [...new Set([...b.querySelectorAll('.fill')].map((f) => f.getAttribute('style').match(/var\((--[\w-]+)\)/)?.[1]))],
      labels: [...b.querySelectorAll('.hb .k')].map((k) => k.textContent.trim()) })));
    check('states: one small multiple per channel on /api/roster/states, each in its own channel colour, "with a car" on every bar',
      mult.length === plats.length && mult.every((m) => m.fills.length === 1 && m.labels.every((l) => /with a car$/.test(l))), JSON.stringify(mult));
    check('states: tiles in the band, untoned; the raw-word table kept', s.glance >= 4 && (await toned(page)).length === 0
      && s.heads.some((h) => /^What each provider says/.test(h)), JSON.stringify(s.heads));
    await ctx.close();
  }
  for (const r of ['roster', 'roster/states']) {
    const { ctx, page } = await open('arkiv', r, { width: 390 });
    check(`#${r} at 390: nothing scrolls sideways`, (await shape(page)).overflowX <= 0);
    await ctx.close();
  }
}

/* ══ #top-performers and #low-performers ══════════════════════════════════ */
if (want('performers')) {
  console.log('\n#top-performers, #low-performers');
  {
    const { ctx, page, answers } = await open('arkiv', 'top-performers');
    await page.waitForFunction(() => document.querySelector('#view .cband .dlt-of'), null, { timeout: 15000 }).catch(() => {});
    const s = await shape(page);
    const asked = answers.filter((a) => a.path === '/api/economics/drivers');
    check('#top: every read of the ledger is answered in Net Revenue', asked.length > 0 && asked.every((a) => a.body.basis === 'net_revenue'), JSON.stringify(asked.map((a) => a.query)));
    const d = asked[0].body;
    const rows = (d.rows || []).filter((r) => (r.days_worked || 0) > 0);
    const ranked = rows.filter((r) => r.days_worked >= 4 && r.bookings >= 15 && r.aed_per_day_worked != null).sort((x, y) => y.aed_per_day_worked - x.aed_per_day_worked);
    const n = (v) => (+v || 0).toLocaleString('en-US');
    check('#top: the hero is the best driver’s Net Revenue per day worked, as the ledger gives it',
      s.hero === 'Best: Net Revenue per day worked' && s.values[s.hero] === aedOf(ranked[0].aed_per_day_worked), JSON.stringify([s.hero, s.values]));
    check('#top: who is ranked, who worked all seven days, and the hours online that Uber does send', s.values['Drivers ranked'] === `${n(ranked.length)} of ${n(rows.length)}`
      && s.values['Worked all 7 days'] === `${n(rows.filter((r) => r.days_worked >= 7).length)} of ${n(rows.length)}`
      && s.values['Hours online (Uber)'] === `${n(d.totals.measured_hours_online)} h` && s.values['Net Revenue per hour online'] === aedOf(d.totals.aed_per_measured_hour), JSON.stringify(s.values));
    check('#top: no tone, no bare dash; an absent tile says why in words', (await toned(page)).length === 0 && !s.bare.length
      && Object.values(s.na).every((w) => w.length > 20), JSON.stringify(s.na));
    const dl = await page.evaluate(() => [...document.querySelectorAll('#view .cband .kpi')].filter((k) => k.querySelector('.dlt-of'))
      .map((k) => [k.querySelector('.l')?.textContent.trim(), k.querySelector('.dlt').className]));
    check('#top: the week before arrives as a worded change; a count of people is never red or "worse"', dl.some(([l]) => l === 'Drivers ranked')
      && dl.every(([l, c]) => /^Fleet average/.test(l) || /dlt-neutral/.test(c)), JSON.stringify(dl));
    const hero = await page.evaluate(() => [...document.querySelectorAll('[data-panel="perf-hero"] .hb')].map((h) => [h.querySelector('.k').textContent.trim(), h.querySelector('.fill').getAttribute('style')]));
    check('#top: the top twelve as bars in rank order, all in one color', hero.length === Math.min(12, ranked.length) && hero.every(([k, c], i) => k === ranked[i].driver_name && c.includes('--mk-fill)')), JSON.stringify(hero.slice(0, 4)));
    const T = await page.evaluate(() => { const p = document.querySelector('[data-panel="perf-list"]'); const h = [...p.querySelectorAll('thead th')].map((x) => x.textContent.replace(/[▲▼↑↓\s]+$/, '').trim());
      return { h, names: [...p.querySelectorAll('tbody tr .who')].map((x) => x.textContent.trim()), body: document.querySelector('#view').textContent }; });
    check('#top: ten columns, one money; no payout/fare/both tag and no "Net earnings" anywhere', T.h.length === 10 && T.h.filter((x) => /AED/.test(x)).length === 3
      && !/Net earnings|payout|Standing/.test(T.body), JSON.stringify(T.h));
    /* The ranking, the people under it and what is on nobody make the fleet. */
    const cap = await txtOf(page, '[data-panel="perf-out"] p.cap:last-of-type');
    const nums = [...cap.matchAll(/−?AED [\d,.]+\d/g)].map((m) => Number(m[0].replace(/[^\d.−]/g, '').replace('−', '-')));
    check('#top: ranked + not ranked + not placed = the fleet’s Net Revenue, written out', nums.length >= 4 && Math.abs(nums.slice(0, -1).reduce((x, y) => x + y, 0) - nums.at(-1)) < 0.015
      && nums.at(-1) === d.totals.fleet_net_revenue, cap);
    check('#top: the page says whether the week has settled', /Every day of this week has settled|not settled|not known/.test(await txtOf(page, '#view .cband')), '');
    await ctx.close();
  }
  /* #low-performers, rebuilt (2026-10-19): everyone below their share of the
     target, read against the answer the page received. */
  {
    const { ctx, page, answer } = await open('arkiv', 'low-performers');
    await page.waitForFunction(() => document.querySelector('#view [data-grid]'), null, { timeout: 15000 }).catch(() => {});
    const d = answer('/api/lowperf');
    /* Closed until asked for (2026-12-25): 109 drivers by 23 days was most of
       the page's height. A print opens it by itself and closes it after. */
    const gridOf = () => page.evaluate(() => document.querySelectorAll('#view .lp-grid').length);
    const closed = await gridOf();
    await page.evaluate(() => window.dispatchEvent(new Event('beforeprint')));
    const printing = await gridOf();
    await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
    check('#low: the day grid is closed until asked for; a print opens it and closes it again', closed === 0 && printing === 1 && await gridOf() === 0, JSON.stringify([closed, printing]));
    await page.click('#view [data-grid="1"]');
    await page.waitForFunction(() => document.querySelector('#view .lp-grid'), null, { timeout: 5000 }).catch(() => {});
    const r = await page.evaluate(() => {
      const box = document.querySelector('#view .lp-page');
      const cells = [...(box?.querySelectorAll('.tg-cell') || [])].map((c) => [c.querySelector('.tg-l')?.textContent.trim(), c.querySelector('.tg-v')?.textContent.trim()]);
      return {
        boxed: !!box && !document.querySelector('#view').classList.contains('lp-page'),
        head: box?.querySelector('.cband .sechd-name')?.textContent.trim(),
        cells,
        bands: [...document.querySelectorAll('#view .lp-t tr.lp-band th')].map((t) => t.textContent.trim()),
        rows: document.querySelectorAll('#view .lp-t tbody tr[data-pk]').length,
        /* A row is a cell per day of the period, then its two averages (LPG,
           2026-10-19) — counted apart, or the averages read as two more days. */
        grid: [...document.querySelectorAll('#view .lp-grid tbody tr')].map((tr) => [tr.querySelectorAll('td:not(.lp-avg)').length, tr.querySelectorAll('td.lp-avg').length]),
        off: document.querySelectorAll('#view .lp-grid td.lp-c-off').length,
        print: !!document.getElementById('lp-print'),
      };
    });
    const rows = d?.rows || [];
    check('#low: the page sits in its own stack, never a class left on #view for the next page to inherit', r.boxed, JSON.stringify(r.boxed));
    check('#low: 00 names its basis; its first cell is N of the population the server measured',
      r.head === 'Gross Revenue against Gross Revenue target' && r.cells[0]?.[1] === `${rows.length} of ${d.totals.population}`, JSON.stringify([r.head, r.cells[0]]));
    check('#low: four cells', r.cells.length === 4, JSON.stringify(r.cells.map((c) => c[0])));
    check('#low: every person below target listed once, grouped by how far below', r.rows === rows.length
      && r.bands.length === new Set(rows.map((x) => x.band)).size, JSON.stringify([r.rows, rows.length, r.bands]));
    check('#low: the grid has a row per person, a cell per day of the period and its two averages', r.grid.length === rows.length
      && r.grid.every(([n, a]) => n === d.days.length && a === 2), JSON.stringify([r.grid.length, d.days.length, r.grid[0]]));
    check('#low: a day active and not driven reads "off" — as many as the answer has', r.off
      === rows.reduce((a, x) => a + x.days.filter((c) => c.share != null && !c.trips && !c.fares).length, 0), String(r.off));
    check('#low: a landscape print rule while the page is open', r.print);
    await ctx.close();
  }
  /* The figure each list is ranked on is on the screen at 390 px, not cut off
     at its edge. Proved by taking the narrow rules for .lp-t out of app.css
     (the share of target ends at 446 px), and by putting Per
     day back behind Days in economics.js (482 and 410). */
  for (const [r, cell] of [['low-performers', '.lp-t tbody tr[data-pk] td b'], ['unit', '[data-key="aed_per_earning_day"]'], ['unit', '[data-key="aed_per_day_worked"]'],
    ['vehicles', '[data-panel="veh-list"] [data-key="net_revenue"]'], ['unit/assets', '.wide-list [data-key="money"]'], ['unit/drivers', '.wide-list [data-key="money"]']]) {
    const { ctx, page } = await open('arkiv', r, { width: 390 });
    await page.waitForSelector(cell, { timeout: 15000 }).catch(() => {});
    const at = await page.evaluate((c) => [...document.querySelectorAll(c)].map((e) => Math.round(e.getBoundingClientRect().right)), cell);
    check(`#${r} at 390: the figure the list is ranked on is on the screen (${cell})`, at.length > 0 && at.every((x) => x > 0 && x <= 390), at.join(', '));
    await ctx.close();
  }
  /* A PLATFORM WHOSE COMMISSION IS NOT MEASURED. The four pages on Net Revenue
     said "A car brings in AED 0.00 on a day it earns", "AED 0.00 of 0 cars" and
     "No car had a paid trip" beside fares, because a sum over nothing is nought.
     No figure of Net Revenue is on them now, and the reason is, once per place.
     Proved by putting economics.js, vehicles.js, drivers.js and topearners.js
     back as they were: all six checks fail, on "AED 0.00" or on a reason that
     is not the true one ("the split did not load"). */
  {
    const WHY = 'no Bolt order was received for any of these dates, so what Bolt kept cannot be measured';
    const none = { net_revenue: null, net_revenue_absent_reason: WHY, bookings: 0, trips: 0, parts: [] };
    const ledgerOf = (b) => ({ ...b, rows: b.rows.map((r) => ({ ...r, money: null, money_absent_reason: r.gross_revenue > 0 ? WHY : r.money_absent_reason, aed_per_day_worked: null, aed_per_earning_day: null, aed_per_km: null, aed_per_trip: null, aed_per_measured_hour: null, forgone_at_own_rate: null })),
      by_platform: b.by_platform.map((p) => ({ ...p, net_revenue: null, money: null, aed_per_km: null, absent_reason: WHY })),
      totals: { ...b.totals, money: null, money_absent_reason: WHY, fleet_net_revenue: null, fleet_net_revenue_absent_reason: WHY, not_placed: none, aed_per_day_worked: null, aed_per_earning_day: null, aed_per_km: null, aed_per_trip: null, aed_per_measured_hour: null, measured_money: null, forgone_at_own_rate: null } });
    const splitOf = (b) => ({ ...b, fleet: { net_revenue: null, absent_reason: WHY }, placed: null, not_placed: none, by_platform: b.by_platform.map((p) => ({ ...p, net_revenue: null, absent_reason: WHY })),
      rows: b.rows.map((r) => ({ ...r, net_revenue: null, net_revenue_absent_reason: WHY })) });
    const fixtures = { '/api/economics/assets': (_, b) => ledgerOf(b), '/api/economics/drivers': (_, b) => ledgerOf(b), '/api/money/split/cars': (_, b) => splitOf(b), '/api/money/split/drivers': (_, b) => splitOf(b) };
    for (const r of ['unit', 'unit/assets', 'unit/drivers', 'vehicles', 'drivers', 'top-performers']) {
      const { ctx, page } = await open('arkiv', r, { fixtures });
      const t = await page.evaluate(() => document.querySelector('#view').innerText);
      const claims = t.split('\n').filter((l) => /AED 0\.00|NaN|No car (had|has|earned)|Nobody had a paid|No driver has both|no trip carries a distance|no fare is on record|the split did not load/i.test(l) && !/tracked distance|discount/i.test(l));
      check(`#${r} with one platform not measured: the reason, never a nought and never another reason`, t.toLowerCase().includes(WHY.slice(0, 40).toLowerCase()) && claims.length === 0, claims.slice(0, 4).join(' | ') || t.slice(0, 200));
      await ctx.close();
    }
  }
  /* The driver's name in the two full lists: it stood on three lines and more
     at 1500 px, because every heading beside it took one. Proved by taking the
     .wide-list rules out of app.css. */
  for (const r of ['unit/assets', 'unit/drivers']) {
    const { ctx, page } = await open('arkiv', r, { width: 1500 });
    const h = await page.evaluate(() => [...document.querySelectorAll('.wide-list tbody .wl-name a')].map((a) => [a.getClientRects().length, a.textContent.length]));
    check(`#${r} at 1500: a driver's name is on one line, two when it is long`, h.length > 0 && h.every(([n, len]) => n <= (len > 17 ? 2 : 1)), JSON.stringify(h.filter(([n]) => n > 1).slice(0, 6)));
    await ctx.close();
  }
  for (const r of ['top-performers', 'low-performers', 'watchlist/1']) {
    const { ctx, page } = await open('arkiv', r, { width: 390 });
    check(`#${r} at 390: nothing scrolls sideways`, (await shape(page)).overflowX <= 0);
    await ctx.close();
  }
}

/* ══ #performance, by week and by month ═══════════════════════════════════ */
if (want('performance')) {
  console.log('\n#performance');
  /* The Classic screen was removed (2026-12-25): the old skin's page is no
     longer reachable (index.html stamps Arkiv on every load), so its check
     went with it. */
  for (const hash of ['performance', 'performance?grain=month']) {
    const month = /month/.test(hash);
    const { ctx, page, answer } = await open('arkiv', hash);
    const s = await shape(page);
    const d = answer('/api/performance/fleet');
    const S = d.summary || {};
    const n = (v) => (+v || 0).toLocaleString('en-US');
    const order = await page.evaluate(() => { const kids = [...document.querySelector('#view').children];
      return { tabs: kids.findIndex((k) => k.querySelector('.tabs, .tabbar, [role="tablist"]') || /tab/.test(k.className)), band: kids.findIndex((k) => k.classList.contains('cband')),
        chips: kids.findIndex((k) => k.querySelector('.chips')) }; });
    check(`#${hash}: the grain tabs and the period chips first, in the chrome, then 00`, order.tabs >= 0 && order.tabs < order.band
      && order.chips > order.tabs && order.chips < order.band, JSON.stringify(order));
    /* 2026-12-25, Stage 2. The verdict block became the answer line; the
       sigma tile ("The bar") and the "Changed" count became one tile that
       says how many are below and above their own normal range. */
    const head = await page.evaluate(() => ({ answer: document.querySelector('#pageAnswer')?.textContent || '', note: document.querySelector('#view .cband .sechd-note')?.textContent || '',
      text: document.querySelector('#view').textContent, controls: [...document.querySelectorAll('.controls select, .controls button, #rangeBtn, [data-range]')].filter((x) => x.offsetParent).map((x) => x.textContent.trim()) }));
    const L = month ? 'month' : 'week';
    check(`#${hash}: the period is named with its dates, and no window control stands over it`, new RegExp(`last complete ${L}`).test(head.note)
      && (month ? /^[A-Z][a-z]+ \d{4}/ : /^Week \d+: .*\d{4}/).test(head.note) && !head.controls.some((c) => /This month|Last \d+ days|Group charts|platforms|Both fleets/.test(c)), JSON.stringify([head.note, head.controls]));
    check(`#${hash}: the answer names the drivers, the trips and who is off their normal`, head.answer.includes(`${n(S.drivers)} drivers completed ${n(S.completed)} trips in the last complete ${L}`)
      && (d.movers.length ? /(below|above) their normal/ : /Nobody is outside/).test(head.answer), head.answer);
    check(`#${hash}: no jobs, no sigma, no "usual", no "middle driver"`, !/\bjobs?\b|σ|vs usual|middle driver|one-in-twenty/i.test(head.text), (head.text.match(/.{20}(\bjobs?\b|σ|vs usual|middle driver|one-in-twenty).{20}/i) || [''])[0]);
    const up = d.movers.filter((m) => m.direction === 'up').length;
    check(`#${hash}: the tiles off the summary`, s.hero === 'Trips completed' && s.values['Trips completed'] === n(S.completed) && s.values['Active drivers'] === n(S.drivers)
      && s.values['Outside their normal range'] === `${d.movers.length - up} below · ${up} above`
      && (S.value == null ? 'Gross Revenue' in s.na : s.values['Gross Revenue'] === aedOf(S.value) && s.values['Gross Revenue per trip'] === aedOf(S.value / S.value_trips)), JSON.stringify([s.hero, s.values]));
    check(`#${hash}: no tone, no bare dash`, (await toned(page)).length === 0 && !s.bare.length);
    const at = d.periods.findIndex((x) => x.period === d.period);
    const prev = d.period_complete && at > 0 ? [...d.periods.slice(0, at)].reverse().find((x) => x.complete) : null;
    const dl = await page.evaluate(() => [...document.querySelectorAll('#view .cband .kpi')].filter((k) => k.querySelector('.dlt'))
      .map((k) => [k.querySelector('.l')?.textContent.trim(), k.querySelector('.dlt-v')?.textContent.trim()]));
    const chg = prev ? (S.completed - prev.completed) / prev.completed * 100 : 0;
    const want = prev ? `${chg > 0 ? '+' : chg < 0 ? '−' : ''}${Math.abs(chg).toFixed(1)}%` : null;
    check(`#${hash}: a complete period carries its change on the last complete one; the running one none`,
      prev ? dl.some(([l, v]) => l === 'Trips completed' && v === want) : dl.length === 0, JSON.stringify([dl, want, d.period_complete]));
    const dots = await page.evaluate(() => document.querySelectorAll('[data-panel="perf-scatter"] svg circle.sc-dot').length);
    check(`#${hash}: every placeable driver a dot, trips against Gross Revenue`, dots === (d.rows || []).filter((r) => r.value_rankable && r.value != null && r.completed != null).length, String(dots));
    const extra = await page.evaluate(() => ({ line: document.querySelectorAll('[data-panel="perf-scatter"] .sc-ref').length, names: [...document.querySelectorAll('[data-panel="perf-scatter"] .sc-name')].map((x) => x.textContent) }));
    check(`#${hash}: the fleet's average line, and the outliers named beside their dots`, extra.line === 1 && extra.names.length > 0 && extra.names.every((x) => d.rows.some((r) => r.driver_name === x)), JSON.stringify(extra));
    const rowsOf = (key) => page.evaluate((k) => { const t = document.querySelectorAll(`[data-panel="${k}"] table`); const x = t[t.length - 1]; if (!x) return null;
      /* The cell's own figure: its small second line and the words for a
         screen reader are not part of it. */
      const cells = (tr) => [...tr.children].map((c) => { const y = c.cloneNode(true); y.querySelectorAll('.csub, .sr').forEach((z) => z.remove()); return y.textContent.replace(/\s+/g, ' ').trim(); });
      return { head: cells(x.querySelector('thead tr')), rows: [...x.querySelectorAll('tbody tr')].map(cells), foot: x.querySelector('tfoot tr') ? cells(x.querySelector('tfoot tr')) : null }; }, key);
    const mt = await rowsOf('perf-movers');
    const whole = (t) => { const m = /^[▲▼–]?\s*([+−]?)([\d,]+)/.exec(t); return m ? (m[1] === '−' ? -1 : 1) * +m[2].replace(/,/g, '') : NaN; };
    check(`#${hash}: every row outside its range adds up on the screen: this ${L} − normal = gap = days + trips per day`, !d.movers.length || (mt && mt.rows.length > 0
      && mt.rows.every(([, now, normal, gap, days, pace]) => whole(now) - whole(normal) === whole(gap) && whole(days) + whole(pace) === whole(gap))), JSON.stringify(mt));
    const vt = await rowsOf('perf-value');
    const first = d.rows.filter((r) => r.value_rankable).sort((a, b) => b.value - a.value)[0];
    const two = (v) => (+v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    check(`#${hash}: the Gross Revenue ranking measures its last column in AED, off the server`, vt && vt.head.at(-1).startsWith('Gross Revenue vs normal (AED)') && vt.head[4].startsWith('Rank on trips')
      && vt.rows[0].at(-1) === `${first.value_gap > 0 ? '+' : first.value_gap < 0 ? '−' : ''}${two(Math.abs(first.value_gap))}` && vt.foot[1] === two(S.value), JSON.stringify([vt?.head, vt?.rows[0], vt?.foot]));
    const ct = await rowsOf('perf-collected');
    check(`#${hash}: whether every platform delivered every day, for this ${L} and the one before`, ct && ct.rows.length === d.collected.channels.length + 2
      && ct.rows.every((x) => x[0] === 'Hours drivers were online (Uber)' || /^(Yes|\d|No)/.test(x[1])) && ct.rows.some((x) => /^Yango, Egari$/.test(x[0]) && /^No: .* missing$/.test(x[2])), JSON.stringify(ct));
    const cells = await page.evaluate(() => ({ amber: document.querySelectorAll('#view td span.good, #view td span.warn').length,
      signed: [...document.querySelectorAll('#view td .dlt .dlt-v')].map((x) => x.textContent) }));
    const moverDown = (d.movers || []).some((m) => Math.round(m.split?.total ?? 0) < 0);
    check(`#${hash}: differences signed — a glyph and a minus, never amber`, cells.amber === 0
      && (!(d.movers || []).length || cells.signed.length > 0) && (!moverDown || cells.signed.some((v) => v.startsWith('−'))), JSON.stringify(cells));
    const tr = await page.evaluate(() => { const p = [...document.querySelectorAll('#view .panel')].find((x) => /^The fleet, /.test(x.querySelector('h3')?.textContent || ''));
      return { svgs: p ? p.querySelectorAll('svg').length : 0, h4: p ? [...p.querySelectorAll('h4')].map((h) => h.textContent) : [] }; });
    check(`#${hash}: the trend, and active drivers as their own chart`, tr.svgs >= 2 && JSON.stringify(tr.h4) === JSON.stringify(['Median trips per driver', 'Active drivers']), JSON.stringify(tr));
    const ab = Object.fromEntries(s.abs.map((a) => [a.label, a]));
    const R = d.rows || [];
    const dropped = R.reduce((a, r) => a + (+r.dropped || 0), 0);
    const limbo = S.accepted - S.completed - dropped;
    check(`#${hash}: †: no usual, accepted-then-neither, and rates under the gate — counted from the rows`,
      (limbo > 0 ? ab['Cancelled by the rider or not reported']?.fig === n(limbo) : true)
      && ab[`Completion rate, under ${d.rate_gates?.show ?? 30} bookings`] != null
      && (R.filter((r) => r.rates?.absent).length ? ab[`Completion rate, under ${d.rate_gates?.show ?? 30} bookings`].fig === `${R.filter((r) => r.rates?.absent).length} of ${R.length}` : true),
      JSON.stringify(s.abs.map((a) => [a.label, a.fig])));
    check(`#${hash}: the legend stands in the open, three lines, not behind a note`, await page.evaluate(() => [...document.querySelectorAll('[data-panel="perf-movers"] p.cap')].filter((x) => x.offsetParent && x.getClientRects().length).length >= 4), 'fewer than four visible lines');
    await ctx.close();
  }
  {
    /* A period nobody worked: the `?? 0` noughts become absences with the
       true reason. */
    const empty = (q, real) => ({ ...real, summary: null, movers: [], rows: [], movement: { ...real.movement, tested: 0, untested: 0 } });
    const { ctx, page } = await open('arkiv', 'performance', { fixtures: { '/api/performance/fleet': empty } });
    const s = await shape(page);
    check('a period nobody worked: the counts ABSENT with the reason, and so is who is off their normal — never 0',
      ['Active drivers', 'Trips completed', 'Median trips per day worked'].every((l) => /^nobody accepted a booking in /.test(s.na[l] || ''))
      && /enough earlier weeks/.test(s.na['Outside their normal range'] || '') && !['Active drivers', 'Trips completed', 'Median trips per day worked', 'Outside their normal range'].some((l) => /^0/.test(s.values[l] || '')),
      JSON.stringify([s.values, s.na]));
    await ctx.close();
  }
  {
    const { ctx, page } = await open('arkiv', 'performance', { width: 390 });
    check('#performance at 390: nothing scrolls sideways', (await shape(page)).overflowX <= 0);
    await ctx.close();
  }
}

/* ══ #retention ═══════════════════════════════════════════════════════════ */
if (want('retention')) {
  console.log('\n#retention');
  const MON = (iso) => new Date(`${iso}-01T12:00:00Z`).toLocaleDateString('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' });
  /* The Classic screen was removed (2026-12-25): the old skin's page is no
     longer reachable (index.html stamps Arkiv on every load), so its check
     went with it. */
  {
    const { ctx, page, answer } = await open('arkiv', 'retention');
    const s = await shape(page);
    const d = answer('/api/retention');
    const F = d.flow || [];
    const last = F[F.length - 1] || {};
    const prev = F[F.length - 2] || null;
    const n = (v) => (+v || 0).toLocaleString('en-US');
    const vt = await txtOf(page, '#view .cband .vdct');
    check('00: the verdict in the band, its month written as a month, never the raw ISO', s.vdctIn00 && !/\b\d{4}-\d{2}\b/.test(vt), vt.slice(0, 160));
    const earnL = `Earning in ${MON(d.last_complete_month)}`;
    check('the tiles: Earning the hero, off flow[]; stopped and started off the lists', s.hero === earnL && s.values[earnL] === n(last.active)
      && s.values['Stopped that month'] === n(d.stopped_last_month.length) && s.values['Started that month'] === n(d.started_last_month.length), JSON.stringify([s.hero, s.values]));
    const peak = F.reduce((a, f) => ((+f.active || 0) > (+a.active || 0) ? f : a), F[0]);
    check('Earning names its peak (new)', peak.m === last.m ? /peak of the record/.test(s.subs[earnL]) : s.subs[earnL] === `against the peak of ${n(peak.active)} in ${MON(peak.m)}`, s.subs[earnL]);
    const dl = await page.evaluate(() => Object.fromEntries([...document.querySelectorAll('#view .cband .kpi')].filter((k) => k.querySelector('.dlt'))
      .map((k) => [k.querySelector('.l')?.textContent.trim(), [k.querySelector('.dlt-v')?.textContent.trim(), k.querySelector('.dlt').className]])));
    const sg = (v) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${n(Math.abs(v))}`;
    const dStop = prev ? d.stopped_last_month.length - (+prev.left || 0) : null;
    check('deltas against the month before (new): Earning by the net, Stopped with more read as worse', (last.net == null || dl[earnL]?.[0] === sg(+last.net))
      && (dStop == null || (dl['Stopped that month']?.[0] === sg(dStop) && (dStop <= 0 || /negative/.test(dl['Stopped that month'][1])))), JSON.stringify([dl, dStop]));
    check('no tile wears a tone, none prints a bare dash', (await toned(page)).length === 0 && !s.bare.length);
    check('order: 00 → headcount → joining and leaving → cohorts → stopped / started → †', s.heads[1] === 'Drivers earning, month by month'
      && s.heads[2] === 'Drivers joining and leaving each month' && /^How long each month/.test(s.heads[3]) && /^Stopped in /.test(s.heads[4]) && /^† /.test(s.heads.at(-1)), JSON.stringify(s.heads));
    const flow = await page.evaluate(() => { const p = [...document.querySelectorAll('#view .panel')].find((x) => x.querySelector('h3')?.textContent === 'Drivers joining and leaving each month');
      return { dashed: p ? p.querySelectorAll('svg path[stroke-dasharray]').length : -1, fills: p ? [...new Set([...p.querySelectorAll('svg rect[data-rise]')].map((r) => r.getAttribute('fill')))] : [],
        pills: p ? p.querySelectorAll('td .pill').length : -1, dlt: p ? p.querySelectorAll('td .dlt').length : 0, fold: !!p?.querySelector('.fold, [data-fold], details') }; });
    check('the flow: no headcount line on a second scale, achromatic fills, New/Stopped signed words — never pills', flow.dashed === 0
      && flow.fills.every((f) => /--ink|--grey/.test(f)) && flow.pills === 0 && flow.dlt > 0, JSON.stringify(flow));
    const hc = await page.evaluate(() => [...document.querySelectorAll('[data-panel="ret-headcount"] p.cap')].pop()?.textContent || '');
    const lo = F.reduce((a, f) => ((+f.active || 0) < (+a.active || 0) ? f : a), F[0]);
    check('the headcount its own chart, the peak and the low named', hc === `The peak was ${n(peak.active)} in ${MON(peak.m)}; the low ${n(lo.active)} in ${MON(lo.m)}.`, hc);
    const grid = await page.evaluate(() => [...document.querySelectorAll('#view td.num[style]')].map((t) => t.getAttribute('style')).filter((x) => /color-mix/.test(x)));
    check('the cohort grid in the achromatic ramp, its exact % kept', grid.length > 0 && grid.every((g) => /--ink/.test(g) && !/--b400/.test(g)), JSON.stringify(grid.slice(0, 2)));
    const ab = Object.fromEntries(s.abs.map((a) => [a.label, a]));
    const ids = d.stopped_last_month.map((r) => r.driver_ext_id).filter(Boolean);
    const dup = ids.length - new Set(ids).size;
    check('†: why anybody left (true reason, not the definition of active), leavers listed twice counted, the excluded month, tenure',
      /No feed this product reads files a reason/.test(ab['Why anybody left']?.why || '') && !/counts as active/.test(ab['Why anybody left']?.why || '')
      && (dup ? ab['Leavers listed twice'].fig === `${dup} of ${ids.length}` : ab['Leavers listed twice']?.none)
      && (!d.current_month_excluded || ab['The month in progress']?.fig === MON(d.current_month_excluded)), JSON.stringify(s.abs.map((a) => [a.label, a.fig])));
    const caveat = await page.evaluate(() => [...document.querySelectorAll('#view .panel')].find((x) => /^How long each month/.test(x.querySelector('h3')?.textContent || ''))?.textContent || '');
    check('the definition of active stays under the cohort grid', caveat.includes(d.caveat.slice(0, 60)));
    await ctx.close();
  }
  {
    const { ctx, page } = await open('arkiv', 'retention', { width: 390 });
    check('#retention at 390: nothing scrolls sideways', (await shape(page)).overflowX <= 0);
    await ctx.close();
  }
}

/* ══ #compliance ══════════════════════════════════════════════════════════ */
if (want('compliance')) {
  console.log('\n#compliance');
  /* The Classic screen was removed (2026-12-25): the old skin's page is no
     longer reachable (index.html stamps Arkiv on every load), so its check
     went with it. */
  {
    const { ctx, page, answer } = await open('arkiv', 'compliance');
    const s = await shape(page);
    const V = answer('/api/compliance/vehicles');
    const D = answer('/api/compliance/drivers');
    const P = D.people || [];
    const pt = D.people_totals || {};
    const dt = D.totals || {};
    const n = (v) => (+v || 0).toLocaleString('en-US');
    check('00: the verdict in the band; the record-level tiles are not tiles', s.vdctIn00
      && !('Licence dates that are a default' in s.values) && !('No licence date on file' in s.values), JSON.stringify(s.values));
    const f = await vfig(page);
    const vExp = (V.totals || {}).expired ?? 0;
    const dExp = pt.expired ?? 0;
    const folded = vExp || dExp ? (!vExp ? 'Drivers who cannot legally work' : !dExp ? 'Vehicle docs expired' : null) : null;
    check('ruling 7 by name: the tile the verdict IS folds into it; the rest stay', (!folded || !(folded in s.values))
      && (folded === 'Vehicle docs expired' || s.values['Vehicle docs expired'] === n(vExp))
      && (folded === 'Drivers who cannot legally work' || !P.length || s.values['Drivers who cannot legally work'] === n(dExp)), JSON.stringify([f, folded, s.values]));
    check('the hero is never a nought at display size', s.values[s.hero] !== '0', JSON.stringify([s.hero, s.values[s.hero]]));
    check('no tile wears a tone, none prints a bare dash', (await toned(page)).length === 0 && !s.bare.length);
    const ab = Object.fromEntries(s.abs.map((a) => [a.label, a]));
    const rec = (k) => (k === 1 ? '1 record' : `${n(k)} records`);
    check('†: the default dates and the dateless records sized, in records; the basis and withheld-number notes moved there',
      (D.placeholder_rows ? ab['Licence dates that are a default']?.fig === rec(D.placeholder_rows) : ab['Licence dates that are a default']?.none)
      && (dt.no_date_at_all ? ab['No licence date on file']?.fig === rec(dt.no_date_at_all) : ab['No licence date on file']?.none)
      && (!D.person_basis_note || ab['Who is a person']?.why === D.person_basis_note), JSON.stringify(s.abs.map((a) => [a.label, a.fig])));
    const loose = await page.evaluate(() => [...document.querySelectorAll('#view > .note')].map((x) => x.textContent.slice(0, 50)));
    check('those notes are not also printed loose above the tables', !D.person_basis_note || !loose.some((x) => D.person_basis_note.startsWith(x.slice(0, 40))), JSON.stringify(loose));
    const cells = await page.evaluate(() => ({ tags: document.querySelectorAll('#view td .tag.err, #view td .tag.warn, #view td .tag.ok').length,
      expired: [...document.querySelectorAll('#view td span[style*="--sem-neg"]')].map((x) => x.textContent).slice(0, 3) }));
    const anyExp = P.some((x) => x.licence_status !== 'unknown' && +x.days_left < 0) || (V.rows || []).some((r) => +r.days_left < 0);
    check('Due and State as words: "expired · −N d" in the negative colour, no coloured tags', cells.tags === 0
      && (!anyExp || cells.expired.every((t) => /^expired( · −[\d,]+ d)?$/.test(t)) && cells.expired.length > 0), JSON.stringify(cells));
    const exp = P.filter((x) => x.licence_status !== 'unknown' && +x.days_left < 0);
    const eb = await page.evaluate(() => [...document.querySelectorAll('[data-panel="compl-expired"] .hb .v')].map((v) => +v.textContent.replace(/,/g, '')));
    check('01 (new): the expired people by when each last drove — every one of them in a bar', !exp.length || eb.reduce((a, x) => a + x, 0) === exp.length, JSON.stringify([eb, exp.length]));
    const ch = await page.evaluate(() => [...document.querySelectorAll('[data-panel="compl-chan"] tbody tr')].map((tr) => [...tr.children].map((td) => td.textContent.trim())));
    const recs = P.reduce((a, x) => a + (x.accounts || []).length, 0);
    check('02 (new): licence records by channel — dated, the default, none — summing to every record listed', ch.length > 0
      && ch.reduce((a, r) => a + +r[1].replace(/,/g, ''), 0) === recs && ch.every((r) => +r[2] + +r[3] + +r[4] === +r[1]), JSON.stringify(ch));
    const ok = P.filter((x) => x.licence_status !== 'unknown' && x.days_left != null).length;
    const db = await page.evaluate(() => [...document.querySelectorAll('[data-panel="compl-dates"] .hb .v')].map((v) => +v.textContent.replace(/,/g, '')));
    check('03 (new): the checkable dates, past and future — every checkable person once', db.reduce((a, x) => a + x, 0) === ok, JSON.stringify([db, ok]));
    const order = s.heads.indexOf('Driver licences, by person') >= 0 ? s.heads.indexOf('Driver licences, by person') : s.heads.indexOf('Driver licences, by record');
    check('order: the driver table, then the papers by month (new), then the vehicle table', order > 0
      && s.heads.indexOf('Vehicle papers, by the month they run out') === order + 1 && s.heads.indexOf('Vehicle documents') === order + 2, JSON.stringify(s.heads));
    const handles = await page.evaluate(() => ({ drv: !!document.querySelector('[data-panel="compliance-people"]') }));
    check('the data-panel handle kept', handles.drv);
    await ctx.close();
  }
  {
    const { ctx, page } = await open('arkiv', 'compliance', { width: 390 });
    check('#compliance at 390: nothing scrolls sideways', (await shape(page)).overflowX <= 0);
    await ctx.close();
  }
}

/* ══ #hr-roster ═══════════════════════════════════════════════════════════ */
if (want('hr-roster')) {
  console.log('\n#hr-roster');
  /* The Classic screen was removed (2026-12-25): the old skin's page is no
     longer reachable (index.html stamps Arkiv on every load), so its check
     went with it. */
  {
    const { ctx, page, answer } = await open('arkiv', 'hr-roster');
    const s = await shape(page);
    const v = answer('/api/hr-roster');
    const t = v.totals || {};
    const n = (x) => (+x || 0).toLocaleString('en-US');
    check('00: the four figures in the band, anything expiring the hero, off the totals', s.glance === 4 && s.hero === 'Anything expiring in 90 days'
      && s.values['On HR’s list'] === n(t.on_list) && s.values['Anything expiring in 90 days'] === n(t.anything_expiring)
      && s.values['Matched to a platform account'] === n(t.matched.platform_id + t.matched.phone) && s.values['Off the HR list'] === n(t.off_list), JSON.stringify(s.values));
    check('no tile wears a tone, none prints a bare dash', (await toned(page)).length === 0 && !s.bare.length);
    const cells = await page.evaluate(() => ({ tags: document.querySelectorAll('[data-hr="roster-table"] td .tag.ok, [data-hr="roster-table"] td .tag.warn, [data-hr="roster-table"] td .tag.err').length,
      neg: [...document.querySelectorAll('[data-hr="roster-table"] td span[style*="--sem-neg"]')].map((x) => x.textContent) }));
    const anyExp = (v.people || []).some((p) => Object.values(p.documents || {}).some((d) => d.status === 'expired'));
    check('the roster\'s statuses are words — expired in the negative colour, no coloured tags', cells.tags === 0
      && (!anyExp || (cells.neg.length > 0 && cells.neg.every((x) => x === 'expired'))), JSON.stringify(cells));
    check('the table, its filters, the import form and the history kept', s.heads.includes('The roster') && s.heads.includes('Bring in an HR export')
      && s.heads.includes('Upload history') && !!(await page.$('#view .filters select')), JSON.stringify(s.heads));
    const ab = Object.fromEntries(s.abs.map((a) => [a.label, a]));
    const DOCK = Object.keys(t.expiring || {});
    const missing = DOCK.reduce((a, k) => a + (+(t.expiring[k] || {}).missing || 0), 0);
    check('†: numbers held and never shown; the dateless documents counted; the unmatched people counted',
      ab['Document numbers']?.none && (missing ? ab['A date HR did not file']?.fig === `${n(missing)} documents` : ab['A date HR did not file']?.none)
      && (t.matched.none ? ab['People HR lists and no platform holds']?.fig === `${t.matched.none} ${t.matched.none === 1 ? 'person' : 'people'}` : true),
      JSON.stringify(s.abs.map((a) => [a.label, a.fig])));
    await ctx.close();
  }
  {
    /* Nothing uploaded: ABSENT with the API's reason, and no empty 00 band. */
    const none = { latest: null, people: [], uploads: [], absent_reason: 'No HR roster has been uploaded yet.' };
    const { ctx, page } = await open('arkiv', 'hr-roster', { fixtures: { '/api/hr-roster': none } });
    const r = await page.evaluate(() => ({ band: !!document.querySelector('#view .cband'), note: document.querySelector('#view .note')?.textContent || '' }));
    check('nothing uploaded: the reason, and no empty band', !r.band && /No HR roster has been uploaded yet/.test(r.note), JSON.stringify(r));
    await ctx.close();
  }
  {
    const { ctx, page } = await open('arkiv', 'hr-roster', { width: 390 });
    check('#hr-roster at 390: nothing scrolls sideways', (await shape(page)).overflowX <= 0);
    await ctx.close();
  }
}

/* ══ #identity ════════════════════════════════════════════════════════════ */
if (want('identity')) {
  console.log('\n#identity');
  /* Synthetic name-basis links beside the mock's phone ones — the shape
     production carries (365 of 433 on a name) and the mock does not. */
  const nameLinks = (q, real) => ({ ...real, links: [...(real.links || []),
    ...['similar_name', 'same_name', 'shared_car_name', 'similar_name', 'shared_email'].map((b, i) => ({
      alias_ext_id: `syn-a-${i}`, alias_platform: ['bolt', 'hotel', 'yango', 'bolt', 'uber'][i], alias_name: `Synthetic Alias ${i}`,
      canonical_ext_id: `syn-c-${i}`, canonical_platform: 'uber', canonical_name: `Synthetic Person ${i}`, canonical_key: `synthetic person ${i}`,
      basis: b, evidence: `synthetic ${b} evidence`, phone_tail: null, first_seen_at: `2026-09-1${i}T09:00:00.000Z`,
      last_seen_at: `2026-09-1${i}T09:00:00.000Z`, confirmed_at: i < 2 ? '2026-09-20T10:00:00.000Z' : null, confirmed_by: null, promoted: i === 0 })) ] });
  /* The Classic screen was removed (2026-12-25): the old skin's page is no
     longer reachable (index.html stamps Arkiv on every load), so its check
     went with it. */
  {
    const { ctx, page, answer } = await open('arkiv', 'identity', { fixtures: { '/api/drivers/identity-links': nameLinks } });
    const s = await shape(page);
    const d = answer('/api/drivers/identity-links');
    const L = d.links || [];
    const names = L.filter((r) => /name/.test(r.basis || '')).length;
    const n = (v) => (+v || 0).toLocaleString('en-US');
    check('00: Records joined the hero, the joins split by basis (shared_email included)', s.hero === 'Records joined' && s.values['Records joined'] === n(L.length)
      && s.values['Joined on a shared phone'] === n(L.filter((r) => (r.basis || 'shared_phone') === 'shared_phone').length)
      && s.values['Joined on a name'] === n(names) && s.values['Joined on an email'] === n(L.filter((r) => r.basis === 'shared_email').length), JSON.stringify(s.values));
    check('the Records joined sub-line stops calling every link a pair no name could reach', s.subs['Records joined'] === `${n(L.length - names)} on a number or an address, ${n(names)} on a name`, s.subs['Records joined']);
    const rows = await page.evaluate(() => { const p = [...document.querySelectorAll('#view .panel')].find((x) => / joined as one person$/.test(x.querySelector('h3')?.textContent || ''));
      const th = p ? [...p.querySelectorAll('thead th')].map((x) => x.textContent.replace(/[▲▼↑↓]/g, '').trim()) : [];
      return p ? [...p.querySelectorAll('tbody tr')].map((tr) => ({ by: tr.children[th.indexOf('Joined by')]?.textContent.trim(), could: tr.children[th.indexOf('Could the names have done it?')]?.textContent.trim() })) : []; });
    const nameRows = rows.filter((r) => !/^phone ···/.test(r.by));
    check('CORRECTNESS: a name-basis link says what joined it and "Yes — the name is the evidence"; no empty phone tail anywhere',
      rows.length > 0 && !rows.some((r) => r.by === 'phone ···') && nameRows.filter((r) => /name/.test(r.by)).every((r) => r.could === 'Yes — the name is the evidence')
      && nameRows.some((r) => r.by === 'a shared email' && r.could === 'No'), JSON.stringify(rows));
    const sub = await txtOf(page, '#view .panel p.cap');
    check('the table\'s subtitle names what the rows rest on, not "the same phone number"', !/same phone number/.test(await page.evaluate(() => [...document.querySelectorAll('#view .panel')].find((x) => / joined as one person$/.test(x.querySelector('h3')?.textContent || ''))?.querySelector('p.cap')?.textContent || '')), sub);
    const basis = await page.evaluate(() => [...document.querySelectorAll('[data-panel="id-basis"] .hb')].map((h) => [h.querySelector('.k').textContent.trim(), h.querySelector('.v').textContent.trim()]));
    check('01 what joined them: one bar per basis, with how many are in every total', basis.length === new Set(L.map((r) => r.basis || 'shared_phone')).size
      && basis.every(([, v]) => / in every total$/.test(v)), JSON.stringify(basis));
    const pairs = await page.evaluate(() => [...document.querySelectorAll('[data-panel="id-pairs"] .hb .v')].reduce((a, v) => a + +v.textContent.replace(/[^\d]/g, ''), 0));
    check('02 the channel pairs: every link once', pairs === L.length, String(pairs));
    const found = await page.evaluate(() => !!document.querySelector('[data-panel="id-found"] svg'));
    check('03 when each link was first found', found);
    const fold = await page.evaluate(() => ({ fold: !!document.querySelector('[data-fold="id-links"], [data-key="id-links"]') || /Show the other/i.test(document.querySelector('#view').textContent) }));
    check('the pair table kept (folded at twelve), the Overruled table kept', s.heads.includes('Overruled by a person') && (L.length <= 12 || fold.fold), JSON.stringify([s.heads, fold]));
    const ab = Object.fromEntries(s.abs.map((a) => [a.label, a]));
    const conf = L.filter((r) => r.confirmed_at); const anon = conf.filter((r) => !r.confirmed_by).length;
    check('†: the confirmations with no name counted; the reach and applies notes moved there', (anon ? ab['A name on a confirmation']?.fig === `${anon} of ${conf.length}` : !!ab['A name on a confirmation']?.none)
      && ab['What the rule can see']?.why === d.reach_note && ab['Where a link applies']?.why === d.applies_note, JSON.stringify(s.abs.map((a) => [a.label, a.fig])));
    check('no tile wears a tone, none prints a bare dash', (await toned(page)).length === 0 && !s.bare.length);
    await ctx.close();
  }
  {
    const { ctx, page } = await open('arkiv', 'identity', { width: 390 });
    check('#identity at 390: nothing scrolls sideways', (await shape(page)).overflowX <= 0);
    await ctx.close();
  }
}

/* ══ #same-person ═════════════════════════════════════════════════════════ */
if (want('same-person')) {
  console.log('\n#same-person');
  /* Twenty synthetic answered pairs beside the mock's, so the fold and the
     verdict filter have something to fold. */
  const many = (q, real) => {
    const base = (real.decided || [])[0] || (real.pending || [])[0];
    const extra = Array.from({ length: 20 }, (_, i) => ({ ...base, alias_ext_id: `syn-sp-${i}`, proposal_id: undefined,
      verdict: i % 4 === 0 ? 'different' : 'same', decided_by: null, decided_note: i % 4 === 0 ? 'synthetic: two people' : null,
      alias: { ...(base?.alias || {}), trips: 10 + i, platform: 'bolt' }, canonical: { ...(base?.canonical || {}), trips: 5, platform: 'uber' } }));
    return { ...real, decided: [...(real.decided || []), ...extra] };
  };
  /* The Classic screen was removed (2026-12-25): the old skin's page is no
     longer reachable (index.html stamps Arkiv on every load), so its check
     went with it. */
  {
    const { ctx, page, answer } = await open('arkiv', 'same-person', { fixtures: { '/api/same-person': many } });
    const s = await shape(page);
    const d = answer('/api/same-person');
    const same = d.decided.filter((p) => p.verdict === 'same');
    /* Each record once: the synthetic pairs reuse one canonical record, so a
       pair-by-pair sum would count it twenty times. */
    const recs = new Map();
    same.forEach((p) => [p.alias, p.canonical].forEach((x) => { if (x?.driver_ext_id != null) recs.set(`${x.platform}|${x.driver_ext_id}`, +x.trips || 0); }));
    const folded = [...recs.values()].reduce((a, x) => a + x, 0);
    const n = (v) => (+v || 0).toLocaleString('en-US');
    check('00: waiting the hero; confirmed, ruled, and the trips on the records the "same" verdicts join, each record once (new)', s.hero === 'Waiting for you'
      && s.values['Waiting for you'] === n(d.pending.length) && s.values['Confirmed one person'] === n(same.length)
      && s.values['Trips on the records they join'] === n(folded), JSON.stringify([s.values, folded]));
    const q = s.heads.indexOf('Waiting for an answer'); const a = s.heads.indexOf('Already answered');
    /* PowerDrive's "Wallets to confirm" sits between the two since 2026-11-04
       (the operator: "yes add it to the same person page too") — the two
       questions this page asks side by side, then what has been answered;
       sameperson.js powerDriveQueue says why. The pairs waiting still lead.
       test/charging_views.test.mjs checks the panel itself.
       REVERSION (run 2026-11-04): the panel not appended -> this check
       fails. */
    check('the queue in full, first; then PowerDrive’s wallets to confirm; then the answered',
      q > 0 && s.heads[q + 1] === 'PowerDrive wallets to confirm' && a === q + 2, JSON.stringify(s.heads));
    const cards = await page.evaluate(() => ({ pending: [...document.querySelectorAll('#view .sp-pair:not(.done)')].map((c) => [...c.querySelectorAll('.sp-actions button')].map((b) => b.textContent)),
      done: [...document.querySelectorAll('#view .sp-pair.done')].map((c) => ({ hidden: c.hidden, undo: !!c.querySelector('.sp-verdict button'), word: c.querySelector('.sp-verdict b')?.textContent,
        bg: getComputedStyle(c).backgroundColor, op: getComputedStyle(c).opacity })) }));
    check('every pending card keeps both buttons, their wording unchanged', cards.pending.length === d.pending.length
      && cards.pending.every((b) => b[0] === 'Yes — one person' && b[1] === 'No — two people'), JSON.stringify(cards.pending));
    const shown = cards.done.filter((c) => !c.hidden).length;
    check('the answered folded to twelve, every card still built with Put back in the queue', cards.done.length === d.decided.length && shown === 12
      && cards.done.every((c) => c.undo), JSON.stringify([cards.done.length, shown]));
    check('a verdict is said in words, not a faded or tinted card', cards.done.every((c) => /^(Confirmed one person|Ruled two people)$/.test(c.word) && c.op === '1'
      && (c.bg === 'rgba(0, 0, 0, 0)' || c.bg === 'transparent')), JSON.stringify(cards.done.slice(0, 2)));
    await page.evaluate(() => [...document.querySelectorAll('#view .chips a')].find((x) => x.dataset.v === 'different')?.click());
    const filt = await page.evaluate(() => [...document.querySelectorAll('#view .sp-pair.done')].map((c) => c.querySelector('.sp-verdict b')?.textContent));
    check('the verdict filter: "Two people" leaves only the ruled-apart', filt.length === d.decided.filter((p) => p.verdict === 'different').length
      && filt.every((w) => w === 'Ruled two people'), JSON.stringify(filt));
    const pairs = await page.evaluate(() => [...document.querySelectorAll('[data-panel="sp-pairs"] .hb .v')].reduce((a2, v) => a2 + +v.textContent.replace(/[^\d]/g, ''), 0));
    check('the channel pairs of the answered: every decided pair once', pairs === d.decided.length, String(pairs));
    const ab = Object.fromEntries(s.abs.map((x) => [x.label, x]));
    const anon = d.decided.filter((p) => !p.decided_by).length;
    check('†: verdicts with no reviewer counted; the why and refuted notes moved there, not printed loose',
      ab['Who gave each verdict']?.fig === `${n(anon)} of ${n(d.decided.length)}` && ab['Why a pair waits for a person']?.why === d.why
      && ab['A pair ruled two people']?.why === d.refuted_note, JSON.stringify(s.abs.map((x) => [x.label, x.fig])));
    const loose = await page.evaluate((w) => [...document.querySelectorAll('#view .note')].some((x) => x.textContent.trim() === w), d.why);
    check('…and the why note is not also printed loose above the queue', !loose);
    await ctx.close();
  }
  {
    const { ctx, page } = await open('arkiv', 'same-person', { width: 390 });
    check('#same-person at 390: nothing scrolls sideways', (await shape(page)).overflowX <= 0);
    await ctx.close();
  }
}

await done();
