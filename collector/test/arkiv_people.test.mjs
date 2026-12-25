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
    const p = [...document.querySelectorAll('#view .panel')].find((x) => /where they drive and park/.test(x.querySelector('h3')?.textContent || ''));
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
    check('…and the subtitle says what the map shows: the car\'s own route', /own route in order/.test(m.sub) && !/Hollow/.test(m.sub), m.sub.slice(0, 160));
    const key = await page.evaluate(() => { const i = document.querySelector('#view .legend .terr-still-key'); return i ? getComputedStyle(i).borderStyle + ' ' + getComputedStyle(i).backgroundColor : null; });
    check('…and so does the key under the map: a filled grey swatch, not the dashed ring', !!key && !/dashed/.test(key) && !/rgba\(0, 0, 0, 0\)/.test(key), String(key));
    const s = await shape(page);
    check('the areas table and the distance bars kept; the colophon names the clusters', /Busiest pickup areas/.test(s.heads.join('|'))
      && /Trip distance/.test(s.heads.join('|')) && /pickup cluster/.test(s.colophon), JSON.stringify([s.heads, s.colophon]));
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
  const ROW3 = ['Settled by platforms', 'Cash collected by the driver', 'Not paid yet by platforms', 'Where it is now'];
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
    const said = await page.evaluate(() => Object.fromEntries([...document.querySelectorAll('#view .kpis.glance > .kpi')]
      .map((t) => [t.querySelector('.l').textContent.trim(), t.textContent.replace(/\s+/g, ' ').trim()])));
    /* "+5.0 pts to 95%, the house threshold" read as "towards 95%" (the UI
       audit, driver-quality 2). REVERSION: print the gap with its sign alone
       and the first check fails. */
    const gap = +(Number(k.completion_pct) - 95).toFixed(1);
    check('the Completion Rate leads, and says how far above or below the 95% target it is', s.hero === 'Completion Rate'
      && said['Completion Rate'].includes(gap === 0 ? 'on the 95% target' : `${Math.abs(gap)} ${Math.abs(gap) === 1 ? 'point' : 'points'} ${gap > 0 ? 'above' : 'below'} the 95% target`)
      && !/house threshold|normalised/.test(Object.values(said).join(' ')), JSON.stringify(said));
    check('the harsh-event rate stands beside the fleet\u2019s own', !qy.fleet_alerts_per_100km
      || said['Harsh events per 100 km'].includes(`fleet ${qy.fleet_alerts_per_100km}`), JSON.stringify(said['Harsh events per 100 km']));
    check('no tile wears a tone', (await toned(page)).length === 0);
    const t = await page.evaluate(() => { const x = (e) => e.textContent.replace(/\s+/g, ' ').trim();
      const p = document.querySelector('[data-panel="driver-not-completed"]');
      return { rows: [...p.querySelectorAll('tbody tr')].map((r) => [...r.children].map(x)), foot: [...p.querySelectorAll('tfoot td, tfoot th')].map(x), chips: p.querySelectorAll('tbody .chan, tbody [class*="ch-"]').length }; });
    check('why bookings did not complete: a plain reason, its platform, and a total equal to the bookings not completed',
      t.rows.length > 0 && t.rows.every((r) => !/_/.test(r[0])) && t.chips > 0 && Number(t.foot[2]) === k.not_completed && t.rows.reduce((a, r) => a + Number(r[2]), 0) === k.not_completed, JSON.stringify([t, k.not_completed]));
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
      !('Harsh events per 100 km' in s.values) && s.abs.some((a) => /Harsh events per 100 km/.test(a.label) && /alert feed was down for every day of this window/i.test(a.why)), JSON.stringify([s.values, s.abs]));
    await ctx.close();
  }
  {
    /* A FALSE ZERO (driver-quality 1): the tracker recorded no journey of
       their cars, so "0 harsh events" was printed for driving nobody watched.
       REVERSION: drop the telematics_journeys test and the 0 comes back. */
    const { ctx, page } = await open('arkiv', 'driver/drv-0/quality', { fixtures: { '/api/driver/quality': (q, real) => ({ ...real, cancels: [],
      cancel_daily: real.cancel_daily.map((d) => ({ ...d, cancelled: 0 })), alerts: [], telematics_journeys: 0, alerts_per_100km: null, alerts_per_100km_absent: null }) } });
    const s = await shape(page);
    check('no journey on the tracker: the harsh events and their rate are both absent, with that reason, and no 0',
      !('Harsh events' in s.values) && !('Harsh events per 100 km' in s.values) && s.abs.some((a) => /^Harsh events, Harsh events per 100 km$/.test(a.label) && /recorded no journey/.test(a.why)), JSON.stringify([s.values, s.abs]));
    const panels = await page.evaluate(() => [...document.querySelectorAll('#view .panel h3')].map((h) => h.textContent.trim()));
    check('nothing to show takes one line, not three panels', panels.length === 0 && /No booking was cancelled, declined or missed on any of the \d+ days worked\./.test(await page.textContent('#view')), JSON.stringify(panels));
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
    const { ctx, page, answer } = await open('arkiv', 'driver/drv-0/record');
    const s = await shape(page);
    const order = await page.evaluate(() => { const tabs = [...document.querySelectorAll('#view .tabs')].pop(); const band = document.querySelector('#view .cband');
      return tabs && band ? !!(tabs.compareDocumentPosition(band) & Node.DOCUMENT_POSITION_FOLLOWING) : false; });
    check('the week or month switch stays first; the verdict is the statement', order && s.vdctIn00, String(order));
    const R = answer('/api/performance/driver');
    const p = R.periods.find((x) => x.period === R.latest_complete), v = p.judgement.verdict;
    const all = (await page.textContent('#view')).replace(/\s+/g, ' ');
    /* The bar says "This month" and the tab reads whole weeks (driver-record
       2). REVERSION: drop the line under the headline and this fails. */
    check('the heading names the days it is about, and says the dates chosen above do not reach this tab',
      /Last whole week: \d+ (?:[A-Z][a-z]{2} )?\u2013 \d+ [A-Z][a-z]{2} \d{4}/.test(all) && new RegExp(`always shows the last ${R.periods.length} weeks, not .This month.`).test(all), all.slice(0, 900));
    check('the first line is the change in trips, against a usual, with its verdict in words',
      all.includes(`${p.completed} trips against a usual ${Math.round(v.own_usual)} (${v.split.total > 0 ? '+' : '\u2212'}${Math.round(Math.abs(v.split.total))}), ${v.changed ? (v.direction === 'up' ? 'more' : 'less') + ' than' : 'inside'} their normal swing`), all.slice(0, 900));
    /* "96th of 108 \u00b7 9th percentile \u00b7 level with 2 others" (driver-record 3). */
    check('a rank is said once: the share they did better than, and the place behind it', /^(Better than \d+%|Best of \d+|Lowest of \d+)$/.test(s.values['Trips rank'])
      && !/percentile/.test(all), JSON.stringify(s.values));
    check('every figure is kept, under its one name', ['Trips Completed', 'Trips rank', 'Gross Revenue', 'Gross Revenue rank', 'Trips per day'].every((l) => l in s.values)
      && !/Jobs|Value position|w\/c/.test(all), JSON.stringify(s.values));
    const T = await page.evaluate(() => { const t = document.querySelector('[data-panel="driver-record-table"]'); const x = (e) => e.textContent.replace(/\s+/g, ' ').trim();
      return { heads: [...t.querySelectorAll('thead th')].map(x), rows: [...t.querySelectorAll('tbody tr')].map((r) => [...r.children].map((c) => [x(c), c.querySelector('.ent-off')?.title || ''])), foot: [...t.querySelectorAll('tfoot td, tfoot th')].map(x) }; });
    check('the table has a row a week, no blank cell without its reason on hover, and a total', T.rows.length === R.periods.length
      && T.rows.every((r) => r.every(([t, why]) => t !== '' && (t !== '\u2014' || why.length > 5))) && Number(T.foot[1]) === R.periods.reduce((a, x) => a + x.completed, 0), JSON.stringify([T.heads, T.rows[0], T.foot]));
    check('no tile toned, none a bare dash; every chart kept', (await toned(page)).length === 0 && !s.bare.length
      && ['Trips, week by week', 'Gross Revenue, week by week', 'Rank, week by week'].every((h) => s.heads.includes(h)), JSON.stringify(s.heads));
    await ctx.close();
  }
  {
    /* "0 of 6 completed trips priced" beside AED 1,199.99 (driver-record 1):
       a missing count was read as nought. With a count, a part is said as a
       part; with every trip priced, nothing is said against the money. And a
       Completion Rate no week can give is no column, with its reason. */
    const part = (q, real) => ({ ...real, periods: real.periods.map((p) => ({ ...p, rates: { ...p.rates, completion: null },
      ...(p.period === real.latest_complete ? { completed: 6, priced_completed: 4, value: 1199.99 } : {}) })) });
    const { ctx, page } = await open('arkiv', 'driver/drv-0/record', { fixtures: { '/api/performance/driver': part } });
    const all = (await page.textContent('#view')).replace(/\s+/g, ' ');
    check('Gross Revenue says how many of the trips carry a fare, from the answer\u2019s own count', /4 of 6 trips with a fare so far/.test(all) && !/0 of 6/.test(all), all.slice(0, 700));
    check('a rate no week can give is no column, and the table says why', !(await page.$$eval('[data-panel="driver-record-table"] thead th', (h) => h.map((x) => x.textContent))).some((h) => /Completion/.test(h))
      && /No Completion Rate: it needs \d+ bookings taken in one week/.test(all));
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
    const p = (answer('/api/ledger/advance-book').rows || [])[0];
    /* driver-money-window was the retired Over panel (2026-12-24, WTM2a):
       its flows are the money statement's now, checked on drv-0 below. */
    const inPanels = await page.evaluate(() => ['driver-money'].map((k) => !!document.querySelector(`[data-panel="${k}"] .kpis.glance`)));
    check('restyle only: each tile row stays in the panel it sits in, drawn as glance tiles', inPanels.every(Boolean), JSON.stringify(inPanels));
    check('the positions are his row of the advance book, the one Advances & deductions prints', s.values['Net owed'] === aedOf(p.net_owed)
      && s.values['Cash held'].endsWith(aedOf(p.cash_held)) && s.values.Exposure === `${p.exposure_pct}%`, JSON.stringify(s.values));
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
    /* Books nobody has written in: Net owed is ABSENT and says that nothing
       is recorded, never AED 0.00. And a tile row in a panel has no hero and
       no highlight. */
    const noBooks = (q, real) => ({ ...real, rows: (real.rows || []).map((x) => ({ ...x, entries: 0, advances: null, deductions: null, repayments: null, written_off: null, net_owed: null })) });
    const { ctx, page } = await open('arkiv', 'driver/U-TARIQ/money', { fixtures: { '/api/ledger/advance-book': noBooks } });
    const s = await shape(page);
    check('what he owes is ABSENT with the true reason when nothing is recorded', /No advance or deduction is recorded for him/.test(s.na['Net owed'] || ''), JSON.stringify(s.na));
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
  const read = (page) => page.evaluate(() => { const x = (e) => e.textContent.replace(/\s+/g, ' ').trim(); const p = document.querySelector('[data-panel="driver-trips"]');
    return { heads: [...p.querySelectorAll('thead th')].map((h) => x(h).replace(/\W+$/, '').replace(/ \(min$/, ' (min)')), foot: [...p.querySelectorAll('tfoot tr:first-child > *')].map(x),
      rows: [...p.querySelectorAll('tbody tr')].map((r) => [...r.children].map((c) => [x(c), c.querySelector('[title]')?.title || ''])), count: x(p.querySelector('.toolbar .cap')),
      un: x(document.querySelector('[data-panel="driver-trips-unauth"]')), to: document.querySelector('[data-panel="driver-trips-unauth"] a.lnk')?.getAttribute('href') || '' }; });
  /* The Classic screen was removed (2026-12-25): the old skin's page is no
     longer reachable (index.html stamps Arkiv on every load), so its check
     went with it.

     REBUILT IN STAGE 5 (the UI audit, driver-trips 1 to 6). REVERSIONS, each
     run and seen to fail: print r.payment_type raw ("no code is on the
     screen"); print r.pickup_addr ("an area, with its whole address on
     hover"); foot from the rows drawn instead of the driver's totals ("the
     total row is the whole of the dates"). */
  {
    const { ctx, page, answer } = await open('arkiv', 'driver/drv-0/trips');
    const s = await shape(page), T = await read(page), K = answer('/api/driver/kpis'), R = answer('/api/driver/trips');
    const cell = (r, h) => r[T.heads.indexOf(h)];
    check('the columns, in plain words: what is paid by, what is revenue, and what the minutes run from',
      JSON.stringify(T.heads) === JSON.stringify(['Requested', 'Platform', 'Car', 'From', 'To', 'Km', 'Request to drop-off (min)', 'Service', 'Paid by', 'Outcome', 'Gross Revenue']), JSON.stringify(T.heads));
    check('no code is on the screen: every outcome and payment is a word, and the code is on hover',
      T.rows.length > 50 && !T.rows.some((r) => r.some(([t]) => /_|braintree|\bcompleted\b|\bUberX\b/.test(t))) && T.rows.some((r) => cell(r, 'Paid by')[0] === 'Card in the app' && /braintree/.test(cell(r, 'Paid by')[1])),
      JSON.stringify(T.rows[0]));
    check('an area, with its whole address on hover', T.rows.every((r) => !/ - /.test(cell(r, 'From')[0]) && / - Dubai - /.test(cell(r, 'From')[1])), JSON.stringify(cell(T.rows[0], 'From')));
    check('the total row is the whole of the dates, not the rows drawn', R.total > T.rows.length && T.foot[0] === 'All these dates' && T.foot.includes(`${R.total} bookings`)
      && T.foot.includes(`${K.completed} completed`) && T.foot.at(-1) === aedOf(K.revenue), JSON.stringify([R.total, T.rows.length, T.foot]));
    check('…and is the same as the tiles above it', s.values['Trips Completed'] === String(K.completed) && s.values['Gross Revenue'] === aedOf(K.revenue), JSON.stringify(s.values));
    check('a ride waiting for Uber\'s fare says which day\'s money it is part of, and is never given a share',
      T.rows.some((r) => /^part of AED [\d,.]+ paid that day$/.test(cell(r, 'Gross Revenue')[0]) && /not split between the trips/.test(cell(r, 'Gross Revenue')[1])));
    const u = answer('/api/driver/unauthorized');
    check('a ride nobody booked is not a row here: one line, with the count and the way to its own tab', T.rows.length === R.rows.length && T.un.includes(`${u.attributed.total} rides with a passenger and no booking`)
      && /\/unauthorized/.test(T.to), T.un);
    check('the colophon counts the bookings', /272 booking|\d+ booking/.test(s.colophon), s.colophon);
    /* A search over a part of the bookings would answer "none" falsely, so the
       rest is read first. REVERSION: drop the `while` in drivertrips.js. */
    const old = R.total - 1;
    await page.fill('[data-panel="driver-trips"] input[type="search"]', `t-0-0`);
    await page.waitForFunction(() => /found/.test(document.querySelector('[data-panel="driver-trips"] .toolbar .cap').textContent), null, { timeout: 15000 });
    const F = await read(page);
    check('a search reads every booking of the dates, the ones not loaded yet too', F.rows.length === 1 && F.count === '1 booking found' && F.foot[0] === 'This search', JSON.stringify([old, F.count, F.foot]));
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
    check('00 above the panel, the tiles the endpoint\'s own counts, untoned', first && s.values['Journeys linked to this driver'] === (+U.attributed.total).toLocaleString('en-US')
      && (await toned(page)).length === 0, JSON.stringify(s.values));
    /* 2026-12-25 (Stage 4, the audit's eight issues). REVERSIONS, run the same
       day in api/public/driver_unauthorized.js, each failed as named, then put
       back: `rides` made to list each ride twice → "one row for one ride";
       oneName() answering its text unchanged → "one name". */
    const st = await page.evaluate(() => [...document.querySelectorAll('[data-panel="du-link"] table.stmt tr')].map((r) => [r.children[0].textContent.trim(), +r.children[1].textContent.replace(/,/g, '')]));
    const total = st.findIndex((r) => r[0] === 'Journeys linked to this driver');
    check('how the driver was linked: a line for each rule, and they add up to the count; the shared journeys stand under it, outside the sum', total === 3
      && st.slice(0, 3).reduce((a, r) => a + r[1], 0) === st[total][1] && st[total][1] === +U.attributed.total && st[4][1] === +U.also_a_candidate.total, JSON.stringify(st));
    const list = await page.evaluate(() => { const p = document.querySelector('[data-panel="du-list"]');
      return { n: p.querySelectorAll('tbody tr').length, open: p.querySelectorAll('tbody details[open]').length, full: p.querySelectorAll('tbody details').length }; });
    const rides = U.attributed.rows.filter((r) => r.counts_once !== false).length;
    check('one row for one ride, each with its evidence in a line and the check in full folded under it', list.n === rides && list.full === rides && list.open === 0, JSON.stringify([list, rides]));
    const said = await txtOf(page, '#view');
    check('none of the matcher\'s own words is on the page', !/\b(segments?|rung|ladder|sensor_suspect|bracketed|custodian|forgone)\b/i.test(said), (said.match(/.{30}\b(segments?|rung|ladder|sensor_suspect|bracketed|custodian|forgone)\b.{30}/i) || [])[0]);
    await ctx.close();
  }
  {
    /* The trip a link rests on spelled the driver's name another way
       (synthetic): the page about one person has one name on it. */
    const short = (q, real) => ({ ...real, attributed: { ...real.attributed, rows: real.attributed.rows.map((r, i) => (i ? r : { ...r,
      attribution_last_uber_driver: { ...(r.attribution_last_uber_driver || {}), id: real.driver.ids[0], name: 'Test D. Short' },
      attribution_evidence: 'The last Uber trip on this car before the journey was driven by Test D. Short, 12 min earlier.' })) } });
    const { ctx, page } = await open('arkiv', 'driver/drv-0/unauthorized', { fixtures: { '/api/driver/unauthorized': short } });
    const said = await page.evaluate(() => document.querySelector('[data-panel="du-list"]').textContent);
    check('one name for one person, also inside the sentence quoted from the record', !/Test D\. Short/.test(said) && /was driven by [^,]+, 12 min earlier/.test(said), said.slice(0, 200));
    await ctx.close();
  }
  {
    const { ctx, page } = await open('arkiv', 'driver/drv-0/unauthorized', { fixtures: { '/api/driver/unauthorized': blind } });
    const s = await shape(page);
    const why = /so nothing was looked at$/;
    check('THE TRUTH FIX: nothing was looked at, so every tile is ABSENT with that reason — never five zeros and "AED 0 … AED 0"',
      s.glance === 5 && Object.keys(s.na).length === 5 && Object.values(s.na).every((n) => why.test(n))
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

/* ══ #online-hours ════════════════════════════════════════════════════════
   The side stage's page (2026-12-25). Its server half is
   test/online_hours.test.mjs. REVERSION (run that day, with onlinehours.js of
   baff321 back): 17 of the 19 here fail; the two that stay are the sideways
   scroll at 390 and "no page error". */
if (want('online-hours')) {
  console.log('\n#online-hours');
  const h1 = (v) => (+v).toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const hh = (h) => `${String(h).padStart(2, '0')}:00–${String((h + 1) % 24).padStart(2, '0')}:00`;
  /* One day half in the live feed: 741.1 hours of which 529.9 are confirmed,
     the audit's own pair, whatever the clock says when this runs. */
  const people = [['Test Driver One', 0], ['Test Driver Two', 1], [null, 2]].map(([name, i]) => ({ driver_ext_id: `acc-${i}`, name, fleet_id: 'ecosine',
    minutes: Array.from({ length: 24 }, (_, h) => (h >= 8 + i && h < 18 ? 60 : 0)), live: Array.from({ length: 24 }, (_, h) => h >= 16 && h < 18),
    total_min: (10 - i) * 60, first_hour: 8 + i, last_hour: 17, first_at: i === 2 ? null : `2026-12-24T0${8 + i - 4}:12:00+00:00`, last_at: '2026-12-24T13:55:00Z', online_now: i === 0, on_trip_min: 90 }));
  const hours = Array.from({ length: 24 }, (_, h) => {
    if (h >= 18) return { hour: h, state: 'future', drivers: null, online_h: null, live_h: 0, avg_online: null, measured_min: 0, confirmed_h: null, trips: null, on_trip_h: null };
    const live = h >= 16, n = h < 8 ? 0 : h === 17 ? 79 : 40 + h;
    return { hour: h, state: h === 16 ? 'recorded+live' : live ? 'live' : 'recorded', drivers: n, online_h: n * 0.9, live_h: live ? n * 0.5 : 0, avg_online: n * 0.9, measured_min: 60,
      confirmed_h: h < 17 ? n * 0.4 : null, trips: h < 17 ? 9 : null, on_trip_h: h < 17 ? n * 0.1 : null };
  });
  const day = (_q, real) => ({ ...real, hours, drivers: people, absent_why: null, confirmed_to: '2026-12-24T12:18:00Z', timeline_to: '2026-12-24T12:18:00Z',
    totals: { drivers: 84, online_h: 741.1, confirmed_h: 529.9, provisional_h: 211.2, trips: 153, on_trip_h: 180.2, utilization_pct: 34, peak_hour: 17, peak_drivers: 79 } });
  const { ctx, page, answer } = await open('arkiv', 'online-hours', { fixtures: { '/api/online/hours': day } });
  await page.waitForFunction(() => document.querySelector('.oh-range tbody tr'), null, { timeout: 15000 }).catch(() => {});
  const s = await shape(page);
  const R = answer('/api/online/hours/range');
  const claim = await txtOf(page, '#view .cband .vdct-claim');
  check('the first line answers: how many came online, the peak and when, the hours so far',
    /84 Uber accounts came online\. The peak was 79 at 17:00–18:00, with 741\.1 hours online so far/.test(claim), claim);
  check('one figure with its split: 529.9 confirmed + 211.2 provisional', s.values['Online Hours'] === '741.1 h'
    && s.subs['Online Hours'] === '529.9 confirmed + 211.2 provisional', JSON.stringify(s.subs));
  check('a peak that rests on the live feed says it is provisional', s.values['Peak hour'] === '17:00–18:00' && /79 accounts online, provisional/.test(s.subs['Peak hour']), s.subs['Peak hour']);
  check('the hero counts accounts and says so', s.hero === 'Uber accounts online' && /two accounts counts twice/.test(s.subs[s.hero]), JSON.stringify([s.hero, s.subs[s.hero]]));
  check('Utilization is over the confirmed hours', s.values.Utilization === '34%' && s.subs.Utilization.startsWith('180.2 of 529.9 confirmed hours'), s.subs.Utilization);
  const ch = await txtOf(page, '[data-panel="oh-chart"]');
  check('the chart says what solid and hatched mean, and what its axis is', /solid: confirmed by Uber/.test(ch) && /hatched: provisional, from the live feed/.test(ch) && /Up the side: accounts online/.test(ch), ch.slice(0, 200));
  const T = await page.evaluate(() => { const t = document.querySelector('[data-panel="oh-hours"] table'); const x = (n) => n.innerText.replace(/\s+/g, ' ').trim();
    return { heads: [...t.querySelectorAll('thead th')].map((h) => x(h).replace(/ ?[↑↓]$/, '')), rows: [...t.querySelectorAll('tbody tr')].map((r) => [...r.cells].map(x)), foot: [...t.querySelectorAll('tfoot tr > *')].map(x) }; });
  check('each hour: one column of hours, the trips and the time on them, and its source in a reader\'s words', JSON.stringify(T.heads)
    === JSON.stringify(['Hour', 'Uber accounts online', 'Online Hours (h)', 'Trips completed', 'Hours on a trip (h)', 'Utilization', 'Source']), JSON.stringify(T.heads));
  check('…Confirmed, Mixed, Provisional', T.rows[8][6] === 'Confirmed' && T.rows[16][6] === 'Mixed' && T.rows[17][6] === 'Provisional', JSON.stringify([T.rows[8], T.rows[16], T.rows[17]]));
  check('…a provisional hour has no trips and no Utilization, not a zero', T.rows[17].slice(3, 6).every((x) => x === '—'), JSON.stringify(T.rows[17]));
  check('…and the last row is the day', T.foot[2] === '741.1' && T.foot[3] === '153' && T.foot[5] === '34%', JSON.stringify(T.foot));
  const P = await page.evaluate(() => [...document.querySelectorAll('.oh-grid tbody tr')].map((r) => [...r.cells].slice(0, 5).map((c) => c.innerText.trim())));
  check('every account: first and last online to the minute, time on a trip, "online now" for the ones who are',
    JSON.stringify(P[0]) === JSON.stringify(['Test Driver One', '10.0', '1.5', '08:12', 'online now']) && P[1][3] === '09:12' && P[1][4] === '17:55', JSON.stringify(P));
  check('…and the hour alone where the minute is not held', P[2][0] === 'unnamed account' && P[2][3] === '10:00', JSON.stringify(P[2]));
  const keys = await page.evaluate(() => [...document.querySelectorAll('#view .hm-key')].map((k) => k.textContent.replace(/\s+/g, ' ').trim()));
  const max = Math.max(...R.days.flatMap((x) => x.drivers || [0]));
  check('both grids say what a shade is worth', keys.length === 2 && /^0 ?60 min ?online in the hour$/.test(keys[0]) && new RegExp(`^0 ?${max} ?accounts online in the hour$`).test(keys[1]), JSON.stringify(keys));
  const D = await page.evaluate(() => ({ heads: [...document.querySelectorAll('.oh-range thead th')].slice(0, 3).map((x) => x.innerText.trim()),
    first: [...document.querySelector('.oh-range tbody tr').cells].slice(0, 3).map((x) => x.innerText.trim()),
    foot: [...document.querySelectorAll('.oh-range tfoot tr')].map((r) => [...r.cells].slice(0, 3).map((x) => x.innerText.replace(/\s+/g, ' ').trim())) }));
  const whole = R.days.filter((x) => x.drivers && x.complete), week = whole.slice(-7), mean = (f) => h1(week.reduce((a, x) => a + f(x), 0) / week.length);
  check('the days: units in the headings, and an unfinished day says how far it is confirmed', JSON.stringify(D.heads) === JSON.stringify(['Day', 'Peak drivers online', 'Online Hours (h)'])
    && /confirmed to \d\d:\d\d$/.test(D.first[2]), JSON.stringify(D));
  check('…and an average week', JSON.stringify(D.foot[0]) === JSON.stringify(['Average, last 7 whole days', mean((x) => x.peak), mean((x) => x.total_h)]), JSON.stringify(D.foot));
  const txt = await txtOf(page, '#view');
  check('no "timeline", no "driver-hours", no "live feed" as a source', !/driver-hours|timeline \+ live|Timeline reached|Online at once/i.test(txt), (txt.match(/.{20}(driver-hours|Timeline reached|Online at once).{20}/i) || [])[0]);
  const ab = Object.fromEntries(s.abs.map((a) => [a.label, a]));
  check('† confirmed up to when, and the platforms that never say', !!ab['Confirmed up to']?.fig && !!ab['Online on the other platforms']?.none, JSON.stringify(s.abs));
  await ctx.close();
  const ph = await open('arkiv', 'online-hours', { width: 390, fixtures: { '/api/online/hours': day } });
  check('#online-hours at 390: nothing scrolls sideways', (await shape(ph.page)).overflowX <= 0);
  await ph.ctx.close();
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
    const n0 = (v) => (+v).toLocaleString('en-US');
    const mins = d.rows.filter((r) => r.online_local && r.worked_first_local).map((r) => {
      const [a, b] = [r.online_local, r.worked_first_local].map((x) => +x.slice(0, 2) * 60 + +x.slice(3)); return b - a; }).filter((x) => x >= 0).sort((a, b) => a - b);
    const med = mins.length % 2 ? mins[(mins.length - 1) / 2] : (mins[mins.length / 2 - 1] + mins[mins.length / 2]) / 2;
    const words = (m) => { const x = Math.round(m); return x >= 60 ? `${Math.floor(x / 60)} h${x % 60 ? ` ${x % 60} min` : ''}` : `${x} min`; };
    /* The side stage, 2026-12-25. REVERSION (run that day, with onlinetime.js
       of baff321 back): the first three checks fail and the block stops at the
       fourth, whose table is not on the old page. */
    check('00: who came online after the start is the hero; the other four beside it, nothing called late',
      s.hero === 'Came online after 06:00' && s.values[s.hero] === n0(t.late) && s.values['Started on time'] === n0(t.on_time)
      && s.values['Not judged'] === n0(t.unjudged) && s.values['Took a booking today'] === n0(t.worked) && s.values['Median wait to first booking'] === words(med)
      && s.labels.length === 5, JSON.stringify(s.values));
    check('…every sub-line whole: none is cut', Object.values(s.subs).every((x) => !/…/.test(x)) && s.subs['Not judged'] === 'each reason is counted below'
      && s.subs['Took a booking today'] === `of ${n0(t.people - t.cannot_earn)} who could work`, JSON.stringify(s.subs));
    const claim = await txtOf(page, '#view .cband .vdct-claim');
    check('the first line answers the page\'s question', claim.startsWith(`${t.late ? `${n0(t.late)} driver${t.late === 1 ? '' : 's'}` : 'No driver'} came online after 06:00 today, ${n0(t.on_time)} started on time and ${n0(t.unjudged)} cannot be judged. The median wait for a first booking was ${words(med)}`), claim);
    const G = await page.evaluate(() => { const p = document.querySelector('[data-panel="ot-groups"]'); const x = (n) => n.innerText.replace(/\s+/g, ' ').trim();
      return { rows: [...p.querySelectorAll('tbody tr')].map((r) => [...r.cells].map(x)), foot: [...p.querySelectorAll('tfoot tr > *')].map(x), txt: x(p) }; });
    const num = (x) => Number(String(x).replace(/,/g, ''));
    check('one table holds every driver once, and adds up to the drivers with an Uber account',
      G.rows.reduce((a, r) => a + num(r[1]), 0) === t.people && num(G.foot[1]) === t.people, JSON.stringify(G));
    check('…each reason for not judging is its own line', Object.entries(t.unjudged_by_basis).filter(([, v]) => v > 0).length === G.rows.filter((r) => /^Not judged: /.test(r[0])).length
      && G.rows.some((r) => r[0] === 'Not judged: not allowed to work' && num(r[1]) === t.cannot_earn), JSON.stringify(G.rows));
    check('…and the headcount says how the tiles\' three sets of people meet',
      G.txt.includes(`${n0(t.people)} with an Uber account → ${n0(t.people - t.cannot_earn)} who could work → ${n0(t.worked)} took a booking today`), G.txt.slice(-300));
    const order = await page.evaluate(() => { const b = document.querySelector('#view .cband'); const p = [...document.querySelectorAll('#view .panel')][0];
      return { bandFirst: !!(b && p && (b.compareDocumentPosition(p) & Node.DOCUMENT_POSITION_FOLLOWING)), pickers: !!p?.querySelector('input[type=date]') && !!p?.querySelector('input[type=time]') }; });
    check('the band leads; the day and start pickers stay in the page panel (the review\'s correction)', order.bandFirst && order.pickers, JSON.stringify(order));
    const cells = await page.evaluate(() => { const t = document.querySelector('[data-panel="ot-list"] table');
      return { pink: t.querySelectorAll('tbody .tag.bad').length, arrows: t.querySelectorAll('tbody .dlt').length, gaps: [...t.querySelectorAll('tbody .ot-after')].map((x) => x.textContent.trim()),
        heads: [...t.querySelectorAll('thead th')].map((x) => x.innerText.replace(/\s*[↑↓]$/, '').trim()), txt: t.innerText }; });
    const after = (d.rows || []).filter((r) => r.late).sort((a, b) => b.online_minute - a.online_minute).map((r) => words(r.minutes_late));
    check('how long after the start, in hours and in words: no arrow, no "late", no "worse"', cells.pink === 0 && cells.arrows === 0
      && JSON.stringify(cells.gaps) === JSON.stringify(after) && !/late|worse/i.test(cells.txt), JSON.stringify([cells.gaps, after]));
    check('the columns in a reader\'s words', JSON.stringify(cells.heads) === JSON.stringify(['Driver', 'Came online', 'After 06:00', 'First booking', 'Phone', 'Car', 'Area when they came online', 'Platform accounts']), JSON.stringify(cells.heads));
    check('a car nobody saw the driver in says (probable), and the note under the table says what that is',
      d.rows.some((r) => /not a car/.test(r.plate_basis || '')) && /\(probable\)/.test(cells.txt) && !/ \?(\s|$)/m.test(cells.txt), cells.txt.slice(0, 300));
    const live = answer('/api/status/fleet').totals;
    const liveTxt = await txtOf(page, '#view .lstat');
    check('the live line reads as a sentence, with the share on a trip', liveTxt.includes(`Online now ${live.working} · on a trip ${live.ontrip} (${Math.round((live.ontrip / live.working) * 100)}%) · waiting ${live.online} · offline ${live.offline}`), liveTxt);
    check('the line under the hero says what it counts', /^came online after 06:00, last 14 days$/.test(await txtOf(page, '#view .is-hero .t-s-cap')));
    const ch = await page.evaluate(() => [...document.querySelectorAll('#view table tbody td .pchip .sw')].map((x) => x.className.match(/ch-(\w+)/)?.[1]));
    check('platform accounts as swatch chips', ch.length > 0, String(ch.length));
    const waitTxt = await txtOf(page, '[data-panel="ot-wait"]');
    const waiting = d.rows.filter((r) => r.online_local && !r.worked_first_local).length;
    check('§ the wait: its total, and the ones online with no booking yet beside it', waitTxt.includes(`Total ${mins.length} · online with no booking yet ${waiting}`), waitTxt.slice(-200));
    const C = await page.evaluate(() => { const p = document.querySelector('[data-panel="ot-chan"]'); return { heads: [...p.querySelectorAll('thead th')].map((x) => x.innerText.trim()), foot: [...p.querySelectorAll('tfoot tr > *')].map((x) => x.innerText.trim()) }; });
    check('§ by channel: the two counts named, and the last line is the tile\'s own figure',
      JSON.stringify(C) === JSON.stringify({ heads: ['Channel', 'Drivers with an account', 'Took a booking today'], foot: ['Any channel, each driver once', String(d.rows.filter((r) => r.portals.length).length), n0(t.worked)] }), JSON.stringify(C));
    check('† four cells and the colophon naming the day and the start', s.abs.length === 4 && /start \d\d:\d\d/.test(s.colophon), JSON.stringify([s.abs.map((a) => a.label), s.colophon]));
    await ctx.close();
  }
  {
    /* Two starters after the time (synthetic), one of them the audit's own
       751 minutes, on a past day: hours in words, and the day named. */
    let n = 0;
    const lateF = (q, real) => ({ ...real, rows: (real.rows || []).map((r) => (n < 2
      ? (n += 1, { ...r, online_local: n === 1 ? '18:31' : '06:12', online_minute: n === 1 ? 1111 : 372, online_basis: 'reported', late: true, minutes_late: n === 1 ? 751 : 12 }) : r)) });
    const { ctx, page } = await open('arkiv', 'online-time', { fixtures: { '/api/online-time': lateF } });
    const gaps = await page.evaluate(() => [...document.querySelectorAll('[data-panel="ot-list"] .ot-after')].map((x) => x.textContent));
    check('751 minutes reads "12 h 31 min"', gaps.includes('12 h 31 min') && gaps.includes('12 min'), JSON.stringify(gaps));
    n = 9;
    await page.evaluate(() => { const i = document.querySelector('#view input[type=date]'); i.value = '2026-12-20'; i.dispatchEvent(new Event('change')); });
    await page.waitForFunction(() => /20 Dec/.test(document.querySelector('.cband .vdct-claim')?.textContent || ''), null, { timeout: 15000 }).catch(() => {});
    const past = await txtOf(page, '#view');
    check('a past day is named, never "today", and has no live line', /took a booking on 20 Dec/i.test(past) && !/booking today|after 06:00 today/i.test(past) && !/Online now/.test(past), past.slice(0, 500));
    await ctx.close();
  }
  {
    /* No readable start: the verdict tiles are ABSENT with the endpoint's
       own sentence, never two bold zeros (onlinetime.js keeps the old
       expressions the old test pins). */
    const noStart = (q, real) => ({ ...real, expected_start: null, start_why: 'no expected start could be read from the request' });
    const { ctx, page } = await open('arkiv', 'online-time', { fixtures: { '/api/online-time': noStart } });
    const s = await shape(page);
    check('no start time: both verdict tiles ABSENT with the endpoint\'s own reason', s.na['Came online after the start time'] === 'no expected start could be read from the request'
      && s.na['Started on time'] === 'no expected start could be read from the request', JSON.stringify(s.na));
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
  /* Rebuilt 2026-12-25 (side stage, audit issues 1–10). Revert proofs: the
     hero back to the count → "the driver cancellation rate leads" fails; the
     denominators back to the listed drivers → the same check and the group
     table fail (the mock holds two drivers who cancelled nothing); Yango's
     part back in the bar → "only what drivers did" fails; Phone back in the
     list → the table check fails. */
  {
    const { ctx, page, answer } = await open('arkiv', 'cancellations');
    const s = await shape(page);
    const d = answer('/api/cancellations');
    const t = d.totals || {}, A = d.all || {};
    const R = d.rows || [];
    const n = (v) => (+v || 0).toLocaleString('en-US');
    const p1 = (v) => `${Number(v).toFixed(1)}%`;
    const T = { rate: 'Driver cancellation rate', all: 'Cancelled bookings', rider: 'Rider cancelled', drop: 'Driver cancelled after accepting', off: 'Offers declined or missed (Bolt only)', un: 'Party not reported (Yango)' };
    check('00: the driver cancellation rate leads, over every driver\'s accepted bookings; then the five counts',
      s.glance === 6 && s.hero === T.rate && s.values[T.rate] === p1(A.rate_pct) && s.values[T.all] === n(t.cancelled)
      && s.values[T.rider] === n(t.by_rider) && s.values[T.drop] === n(t.dropped)
      && s.values[T.off] === n(t.declined) && s.values[T.un] === n(t.unattributed), JSON.stringify([s.hero, s.values, A]));
    check('the sub-lines: the rate split Bolt and others, and the share of ALL the bookings in the window',
      s.subs[T.rate] === `Bolt drivers ${p1(d.on_offer_channel.rate_pct)} · others ${p1(d.off_offer_channel.rate_pct)}`
      && s.subs[T.all] === `${p1(A.cancel_pct)} of ${n(A.with_outcome)} bookings`, JSON.stringify(s.subs));
    check('no tile wears a tone, none prints a bare dash', (await toned(page)).length === 0 && !s.bare.length);
    const H = s.heads;
    check('order: 00 → who cancelled | what the drivers did → the drivers → the rate by driver → Bolt and others → not measured',
      JSON.stringify(H.slice(0, 7)) === JSON.stringify(['At a glance', 'Who cancelled', 'What the drivers did', 'Drivers with a cancelled booking',
        'Driver cancellation rate by driver', 'Driver cancellation rate: Bolt and non-Bolt drivers', 'Not measured']), JSON.stringify(H));
    const ans = await txtOf(page, '#pageAnswer .ans-line');
    check('the first line answers it: how many were cancelled, by riders, by drivers',
      ans.startsWith(`${n(t.cancelled)} of ${n(A.with_outcome)} bookings (${p1(A.cancel_pct)}) were cancelled`) && ans.includes(`Drivers cancelled ${n(t.dropped)} after accepting, ${p1(A.rate_pct)}`), ans);
    const tableOf = (key) => page.evaluate((k) => {
      const x = document.querySelector(`[data-panel="${k}"] table`);
      const cells = (tr) => [...tr.cells].map((c) => c.textContent.replace(/\s+/g, ' ').trim());
      return x ? { head: cells(x.tHead.rows[0]).map((h) => h.replace(/[↑↓]/g, '').trim()), body: [...x.tBodies[0].rows].map(cells), foot: x.tFoot ? [...x.tFoot.rows].map(cells) : [] } : null;
    }, key);
    const who = await tableOf('canc-who');
    check('who cancelled: four lines that add up to the total under them',
      who.body.length === 4 && who.body.reduce((a, r) => a + Number(r[1].replace(/,/g, '')), 0) === Number(t.cancelled)
      && who.foot[0].join('|') === `Total cancelled|${n(t.cancelled)}|100%`, JSON.stringify(who));
    const comp = await page.evaluate(() => [...document.querySelectorAll('[data-panel="canc-what"] .legend span')].map((x) => x.textContent));
    const sum = (k) => R.reduce((a, r) => a + (+r[k] || 0), 0);
    check('what the drivers did: only what drivers did, each part named with its count',
      comp.some((x) => x.startsWith(`Offers declined or missed on Bolt: ${n(t.declined)}`)) && comp.some((x) => x.startsWith(`Cancelled after accepting, Uber: ${n(sum('driver_cancelled_uber'))}`))
      && !comp.some((x) => /Yango|not reported|Nobody/i.test(x)), JSON.stringify(comp));
    const list = await tableOf('canc-drivers');
    const col = (h) => list.head.indexOf(h);
    check('the drivers: the rate beside the count, no rating and no phone in the list, the fewest own cancellations last',
      ['Driver', 'Bookings', T.drop, T.rate, T.off, T.rider, 'All cancellations, rider included', 'Main car'].every((h) => col(h) >= 0)
      && col('Phone') < 0 && col('Rating') < 0 && list.body[0][col(T.drop)] === n(Math.max(...R.map((r) => r.dropped))), JSON.stringify([list.head, list.body[0]]));
    const noBolt = R.find((r) => !r.on_offer_channel), two = R.find((r) => (r.plates || []).length === 2);
    const rowOf = (r) => list.body.find((b) => b[0] === r.driver_name);
    check('a driver with no Bolt booking reads "n/a: no Bolt", never 0; two cars read "the main one (+1)"',
      rowOf(noBolt)[col(T.off)] === 'n/a: no Bolt' && rowOf(two)[col('Main car')] === `${two.main_plate} (+1)`, JSON.stringify([rowOf(noBolt), rowOf(two)]));
    check('two total rows: the drivers listed, then every driver with a booking',
      list.foot.length === 2 && list.foot[0][0] === `These ${R.length} drivers` && list.foot[1][0] === `All ${A.drivers} drivers with a booking`
      && list.foot[1][col('Bookings')] === n(A.bookings) && list.foot[1][col(T.rate)] === p1(A.rate_pct), JSON.stringify(list.foot));
    await page.click('[data-panel="canc-drivers"] .btnrow button:nth-child(2)');
    const call = await tableOf('canc-drivers');
    const tel = await page.evaluate(() => document.querySelectorAll('[data-panel="canc-drivers"] a[href^="tel:"]').length);
    check('the phone list is its own view, with tel: links', call.head.includes('Phone') && !call.head.includes(T.rider) && tel > 0, JSON.stringify([call.head, tel]));
    const bars = await page.evaluate(() => ({ k: [...document.querySelectorAll('[data-panel="canc-rate"] .hb')].map((h) => [h.querySelector('.k').textContent.trim(), h.querySelector('.v').textContent.replace(/\s+/g, ' ').trim()]),
      key: [...document.querySelectorAll('[data-panel="canc-rate"] .lg-i')].map((x) => x.textContent), marks: document.querySelectorAll('[data-panel="canc-rate"] .fleetmark').length }));
    const want2 = R.filter((r) => r.dropped >= 2).sort((a, b) => b.dropped / b.accepted - a.dropped / a.accepted);
    check('the rate by driver: named, highest rate first, with the fleet\'s line labelled',
      bars.k.length === want2.length && bars.k[0][0] === want2[0].driver_name && bars.k[0][1] === `${p1((want2[0].dropped / want2[0].accepted) * 100)} ${want2[0].dropped} of ${want2[0].accepted}`
      && bars.marks === want2.length && bars.key.includes(`The whole fleet: ${p1(A.rate_pct)}`), JSON.stringify(bars));
    const grp = await tableOf('canc-group');
    check('Bolt and others: each over its own accepted bookings, the fleet under them',
      grp.body[0].slice(-1)[0] === p1(d.on_offer_channel.rate_pct) && grp.body[1].slice(-1)[0] === p1(d.off_offer_channel.rate_pct) && grp.foot[0].slice(-1)[0] === p1(A.rate_pct), JSON.stringify(grp));
    check('not measured: one sentence each', s.abs.length === 2 && s.abs.every((a) => (a.why.match(/\./g) || []).length === 1), JSON.stringify(s.abs));
    check('the colophon names the window and the count', new RegExp(`${n(t.cancelled)} cancelled bookings`).test(s.colophon), s.colophon);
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
     went with it.
     The side stage of the same day rewrote this page (api/public/roster.js):
     one line per person, one name per status, the headcount as an addition,
     the last bookings adding up to it. PROVED by taking out: the "Never" row
     of lastBookingRows() — "every driver is in one row" fails; the headcount
     panel — two checks fail; STATUS.idle_this_window put back to "No trip this
     window" — "one name per status" fails. */
  const table = (page, key) => page.evaluate((k) => {
    const p = document.querySelector(`[data-panel="${k}"]`); if (!p) return null;
    const cells = (sel) => [...p.querySelectorAll(sel)].map((tr) => [...tr.children].map((c) => c.textContent.replace(/\s+/g, ' ').trim()));
    return { title: p.querySelector('h3')?.textContent || '', head: (cells('thead tr')[0] || []).map((h) => h.replace(/[↑↓]/g, '').trim()), body: cells('tbody tr'), foot: cells('tfoot tr'),
      text: p.textContent.replace(/\s+/g, ' '), links: [...p.querySelectorAll('a')].map((x) => x.getAttribute('href')),
      dup: p.querySelectorAll('[data-dup]').length, pills: [...p.querySelectorAll('td .pill')].map((x) => x.textContent.trim()), toned: p.querySelectorAll('td .pill.warn, td .pill.err, td .pill.bad, td .pill.ok').length };
  }, key);
  const n = (v) => (+v || 0).toLocaleString('en-US');
  /* Words the audit found on this page and no reader knows. */
  const JARGON = /\bfold(ed)?\b|standing|spans providers|depreciat|licence and a slot|provider|\/api\/|this window|\bchannel/i;
  {
    const { ctx, page, answer } = await open('arkiv', 'roster');
    const s = await shape(page);
    const d = answer('/api/roster');
    const t = d.totals || {};
    const P = d.people || [];
    check('00: the verdict in the band, every tile kept beside it and named as the audit names it', s.vdctIn00
      && s.values['Drivers on the books'] === n(t.people) && s.values['Drove in these dates'] === n(t.working)
      && s.values['Idle: allowed to work, no booking'] === n(t.idle_this_window) && s.values['Never driven'] === n(t.never_started)
      && s.values['Onboarding or refused'] === n(t.in_pipeline) && s.values['Blocked on every platform'] === n(t.blocked), JSON.stringify(s.values));
    check('every cohort link kept on the tiles that had one', (!t.idle_this_window || /roster-idle/.test(s.hrefs['Idle: allowed to work, no booking'] || ''))
      && (!t.never_started || /roster-never-started/.test(s.hrefs['Never driven'] || '')) && (!t.holding_vehicle_while_blocked || /roster-blocked-holding/.test(s.hrefs['Blocked but holding a car'] || '')), JSON.stringify(s.hrefs));
    check('no tile wears a tone, none prints a bare dash', (await toned(page)).length === 0 && !s.bare.length);
    const hc = await table(page, 'roster-headcount');
    check('the headcount is an addition: records, less second records, plus those on no list, is the Drivers page',
      hc && hc.body.length === 5 && hc.body[0][1] === n(t.records) && hc.body[1][1] === `−${n(t.records - t.people)}` && hc.body[2][1] === n(t.people)
      && hc.body[3][1] === n(t.off_roster) && hc.body[4][1] === n(t.people + t.off_roster), JSON.stringify(hc?.body));
    check('…and the possible duplicates are counted there with a link to review them', /Possible duplicate records, to review|shares a name with somebody who has/.test(hc?.text || '')
      && (!/to review/.test(hc.text) || hc.links.some((h) => /same-person/.test(h))), hc?.text);
    const st = await panelBy(page, 'Status of every driver');
    check('the statuses: one bar, no ring, every part opening its drivers', s.rings === 0 && st.segs.length > 0
      && st.segs.filter((x) => !/--grey/.test(x.fill)).every((x) => x.click), JSON.stringify(st.segs));
    const cats = [...new Set(P.map((x) => x.category))];
    const NAMES = { working: 'Working', idle_this_window: 'Idle', never_started: 'Never driven', in_pipeline: 'Onboarding or refused', blocked: 'Blocked' };
    check('…with its count written beside each name: one name per status', cats.every((c) => st.text.includes(`${NAMES[c]} ${n(P.filter((x) => x.category === c).length)}`)), st.text);
    const rec = await table(page, 'roster-recency');
    const B = [[0, 1], [1, 7], [7, 30], [30, 90], [90, 180], [180, Infinity]];
    const dated = P.filter((r) => r.days_since_last_trip != null && r.last_ever);
    const bins = B.map(([lo, hi]) => n(dated.filter((r) => r.days_since_last_trip >= lo && r.days_since_last_trip < hi).length));
    check('days since last booking: six steps of days, off people[].days_since_last_trip', rec && JSON.stringify(rec.body.slice(0, 6).map((r) => r[1])) === JSON.stringify(bins), JSON.stringify([rec?.body, bins]));
    check('…and every driver is in one row: the rows add up to the headcount', rec.body.reduce((a, r) => a + +r[1].replace(/,/g, ''), 0) === P.length && rec.foot[0][1] === n(P.length)
      && /^Never/.test(rec.body[6][0]), JSON.stringify(rec.body));
    const plat = await table(page, 'roster-platforms');
    check('platforms each driver has an account on, adding up to the headcount', plat.body.reduce((a, r) => a + +r[1].replace(/,/g, ''), 0) === P.length, JSON.stringify(plat.body));
    const tbl = await table(page, 'roster-table');
    check('the table: the audit\'s column names, no old one', ['Driver', 'Status', 'Platform status', 'Accounts held', 'Bookings', 'Trips completed', 'Gross Revenue', 'Settled by platform', 'Last booking', 'Bolt driver score (0–100)', 'Last seen on a platform roster', 'Platform’s reason'].every((h) => tbl.head.includes(h))
      && !tbl.head.some((h) => /Standing|Reported as|Roster seen|Fares|Paid|Possibly/.test(h)), JSON.stringify(tbl.head));
    check('…its statuses plain chips, and a total row that adds the column', tbl.pills.length > 0 && tbl.toned === 0
      && tbl.foot[0][tbl.head.indexOf('Bookings')] === n(P.reduce((a, r) => a + (r.trips || 0), 0)) && tbl.foot[0][0] === `Total, ${n(P.length)} drivers`, JSON.stringify(tbl.foot));
    const ab = Object.fromEntries(s.abs.map((a) => [a.label, a]));
    const noReason = P.filter((r) => !r.reason).length;
    check('not measured: the drivers with no reason counted, company accounts and Net Revenue said to be missing with the reason',
      ab['Platform’s reason for a status']?.fig === (noReason ? `${noReason} of ${P.length}` : 'Every driver has one') && /No platform marks one/.test(ab['Company accounts']?.why || '')
      && /before commission/.test(ab['Net Revenue per driver']?.why || '') && /same name, or confirmed on Possible duplicates/.test(ab['Who is one person']?.why || ''), JSON.stringify(s.abs));
    const words = await page.evaluate(() => document.querySelector('#view').textContent);
    check('no word on the page that only this codebase knows', !JARGON.test(words), (words.match(JARGON) || [])[0]);
    check('the colophon names the window and the roster', new RegExp(`${n(t.people)} on the books`).test(s.colophon), s.colophon);
    await ctx.close();
  }
  {
    const { ctx, page, answer } = await open('arkiv', 'roster/pipeline');
    const P = (answer('/api/roster').people || []).filter((x) => ['in_pipeline', 'never_started', 'unclassified', 'activity_unknown'].includes(x.category));
    const pp = await panelBy(page, 'Why they are not working');
    const s = await shape(page);
    check('pipeline: the statuses as one bar, and the table', pp && pp.segs.length > 0 && s.heads.some((h) => h === `Never driven and onboarding: ${P.length} driver${P.length === 1 ? '' : 's'}`), JSON.stringify([pp?.segs, s.heads]));
    const tbl = await table(page, 'roster-table');
    check('pipeline: a column nobody here has a value for is not drawn', P.some((r) => r.payout != null) || !tbl.head.includes('Settled by platform'), JSON.stringify(tbl.head));
    const noReason = P.filter((r) => !r.reason).length;
    check('pipeline: the drivers with no reason counted', s.abs.find((a) => a.label === 'Platform’s reason for a status')?.fig === (noReason ? `${noReason} of ${P.length}` : 'Every driver has one'), JSON.stringify(s.abs));
    await ctx.close();
  }
  {
    const { ctx, page, answer } = await open('arkiv', 'roster/idle');
    const P = (answer('/api/roster').people || []).filter((x) => x.category === 'idle_this_window' && x.days_since_last_trip != null)
      .sort((a, b) => b.days_since_last_trip - a.days_since_last_trip).slice(0, 12);
    const dp = await panelBy(page, 'Idle for longest');
    const s = await shape(page);
    check('idle: idle for longest, the oldest last booking first, ink bars', dp && JSON.stringify(dp.bars.map((b) => b[1])) === JSON.stringify(P.map((r) => `${r.days_since_last_trip} days`))
      && dp.bars.every((b) => /--mk-fill/.test(b[2])), JSON.stringify([dp?.bars, P.map((r) => r.days_since_last_trip)]));
    const loose = await page.evaluate(() => [...document.querySelectorAll('#view > * .note, #view .stack > .note')].map((x) => x.textContent));
    check('idle: "widen the dates" said once, in the band', /Widen the dates first/.test(s.abs.find((a) => a.label === 'Why they took no booking')?.why || '')
      && !loose.some((x) => /Widen the dates/.test(x)), JSON.stringify(loose));
    await ctx.close();
  }
  {
    const { ctx, page, answer } = await open('arkiv', 'roster/blocked');
    const P = (answer('/api/roster').people || []).filter((x) => x.category === 'blocked');
    const holding = P.filter((x) => x.holding_vehicle_while_blocked);
    const r = await page.evaluate(() => {
      const cell = [...document.querySelectorAll('#view .absb-cell')].find((c) => /Blocked but holding a car/.test(c.textContent));
      return { cell: !!cell, links: cell ? cell.querySelectorAll('a[href*="vehicle"]').length : 0, fig: cell?.querySelector('.absb-fig')?.textContent.trim(), why: cell?.textContent || '',
        loose: [...document.querySelectorAll('#view .note')].some((x) => /still (has|have) a car/.test(x.textContent)) };
    });
    check('blocked: who holds a car, the plates linked, said once', !holding.length
      || (r.cell && r.links > 0 && r.fig === `${holding.length} of ${P.length}` && !r.loose), JSON.stringify(r));
    check('blocked: no cost is claimed that is not recorded', !holding.length || (/at what cost, is not recorded/.test(r.why) && !/depreciat/.test(r.why)), r.why);
    await ctx.close();
  }
  {
    const { ctx, page, answer } = await open('arkiv', 'roster/states');
    const d = answer('/api/roster/states');
    const s = await shape(page);
    const plats = [...new Set((d.by_state || []).map((r) => r.platform))];
    const mult = await page.evaluate(() => [...document.querySelectorAll('[data-panel="roster-multiples"] .grid > div')].map((b) => ({
      name: b.querySelector('h4')?.textContent.trim(), fills: [...new Set([...b.querySelectorAll('.fill')].map((f) => f.getAttribute('style').match(/var\((--[\w-]+)\)/)?.[1]))],
      labels: [...b.querySelectorAll('.hb .k')].map((k) => k.textContent.trim()) })));
    check('states: one small chart per platform on /api/roster/states, each in its own color and under its name, "with a car" on every bar',
      mult.length === plats.length && mult.every((m) => m.name && m.fills.length === 1 && m.labels.every((l) => /with a car$/.test(l))), JSON.stringify(mult));
    const words = await page.evaluate(() => document.querySelector('#view').textContent);
    check('states: tiles in the band, untoned; the table of platform words kept, in plain words', s.glance >= 4 && (await toned(page)).length === 0
      && s.heads.some((h) => /^What each platform says/.test(h)) && !JARGON.test(words), JSON.stringify([s.heads, (words.match(JARGON) || [])[0]]));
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
  const MON = (iso) => new Date(`${iso}-01T12:00:00Z`).toLocaleDateString('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' })
    .replace('Sept ', 'Sep ');   // en-GB spells one month with four letters; the page never does
  /* The Classic screen was removed (2026-12-25): the old skin's page is no
     longer reachable (index.html stamps Arkiv on every load), so its check
     went with it. */
  /* Rewritten by the side stage of the same day (api/public/retention.js): one
     addition, three words. PROVED by taking out: the bridge's leavers line —
     "adds up" fails; the opening month's exclusion from the chart — "starts
     after the opening month" fails; defaultSort back to oldest first —
     "newest month first" fails. */
  {
    const { ctx, page, answer } = await open('arkiv', 'retention');
    const s = await shape(page);
    const d = answer('/api/retention');
    const F = d.flow || [];
    const last = F.at(-1) || {}, prev = F.at(-2);
    const n = (v) => (+v || 0).toLocaleString('en-US');
    const sg = (v) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${n(Math.abs(v))}`;
    const M = MON(d.last_complete_month), P = MON(prev.m);
    const tbl = (key) => page.evaluate((k) => { const p = document.querySelector(`[data-panel="${k}"]`); if (!p) return null;
      const rows = (q) => [...p.querySelectorAll(q)].map((tr) => [...tr.children].map((c) => c.textContent.replace(/\s+/g, ' ').trim()));
      return { title: p.querySelector('h3')?.textContent, head: rows('thead tr').map((h) => h.map((x) => x.replace(/[↑↓]/g, '').trim())), body: rows('tbody tr'), foot: rows('tfoot tr'),
        dlt: p.querySelectorAll('td .dlt').length, dup: p.querySelectorAll('[data-dup]').length, text: p.textContent.replace(/\s+/g, ' '), links: [...p.querySelectorAll('a')].map((x) => x.getAttribute('href')) }; }, key);
    const vt = await txtOf(page, '#view .cband .vdct');
    check('00: how many came in and left, its month written as a month, never 2026-11', s.vdctIn00 && vt.includes(`${n(last.joined + last.returning)} driver`) && !/\b\d{4}-\d{2}\b/.test(vt), vt.slice(0, 200));
    const band = await txtOf(page, '#view .cband');
    check('the header names the months counted and the one that is not', band.includes(`Months ${MON(F[0].m)} – ${M} · ${MON(d.current_month_excluded)} in progress, not counted`), band.slice(0, 160));
    const L = `Active drivers (${M})`;
    const real = d.cohorts.filter((c) => !c.is_left_censored);
    const rec = real.reduce((x, c) => x + c.size, 0), kept = real.reduce((x, c) => x + c.still_active, 0);
    check('the tiles: active, new, returning and leavers, off flow[]', s.hero === L && s.values[L] === n(last.active) && s.values['New drivers'] === n(last.joined)
      && s.values['Returning drivers'] === n(last.returning) && s.values.Leavers === n(last.left), JSON.stringify(s.values));
    check('…the leaver rate over the month before, and retention since a named month', s.values['Monthly leaver rate'] === `${((last.left / prev.active) * 100).toFixed(1)}%`
      && s.values[`New-driver retention since ${MON(real[0].cohort)}`] === `${Math.round((kept / rec) * 100)}%`, JSON.stringify(s.values));
    check('no tile wears a tone, none prints a bare dash', (await toned(page)).length === 0 && !s.bare.length);
    const br = await tbl('ret-bridge');
    const v = br.body.map((x) => +x[1].replace(/[(),]/g, ''));
    check('the bridge adds up: active before + new + returning − leavers = active now', br.body.length === 5 && v[0] === prev.active && v[4] === last.active && v[0] + v[1] + v[2] - v[3] === v[4], JSON.stringify(br.body));
    const gone = await tbl('ret-leavers'), fresh = await tbl('ret-new');
    check('leavers and new drivers: the lists hold as many as the bridge says, with totals', gone.title === `Leavers, ${M}` && fresh.title === `New drivers, ${M}`
      && gone.body.length === last.left && fresh.body.length === last.joined && gone.foot[0][1] === n(d.stopped_last_month.reduce((x, r) => x + r.lifetime_bookings, 0)), JSON.stringify([gone.body.length, gone.foot, fresh.body.length]));
    check('…the platforms are named, not explained away', gone.head[0].includes('Platforms') && gone.body.every((r) => /Uber|Bolt|Yango|Hotel/.test(r.at(-1))) && !/rollup|has not run/.test(gone.text), JSON.stringify(gone.body[0]));
    const dups = d.stopped_last_month.filter((r) => r.possible_duplicate_of).length;
    check('…a possible second record is marked under the name, counted, and linked to Same person', gone.dup === dups && (!dups || (gone.text.includes(`${dups} of these`) && gone.links.includes('#same-person') || gone.links.some((h) => /same-person/.test(h)))), JSON.stringify([gone.dup, dups, gone.links]));
    const flow = await page.evaluate(() => { const p = document.querySelector('[data-panel="ret-flow"]');
      return { fills: Object.fromEntries([...p.querySelectorAll('svg rect[data-move]')].map((x) => [x.dataset.move, x.getAttribute('fill')])),
        legend: [...p.querySelectorAll('.legend span')].map((x) => x.textContent.trim()),
        x: [...p.querySelectorAll('svg text[text-anchor="middle"]')].filter((t) => /\d{4}$/.test(t.textContent)).map((t) => { const b = t.getBoundingClientRect(); return [t.textContent, b.left, b.right]; }) }; });
    check('the chart: three colors, each named with where it sits', new Set(Object.values(flow.fills)).size === 3 && JSON.stringify(flow.legend) === JSON.stringify(['New (above the line)', 'Returning (above the line)', 'Leavers (below the line)']), JSON.stringify(flow));
    check('…starts after the opening month, ends on the last one, and no two month labels touch', !flow.x.some((l) => l[0] === MON(F[0].m)) && flow.x.at(-1)[0] === M
      && flow.x.every((l, i) => !i || l[1] >= flow.x[i - 1][2]), JSON.stringify(flow.x));
    const mt = await tbl('ret-flow');
    check('the monthly table: newest month first, plain counts with no better or worse', mt.body[0][0] === M && mt.body.at(-1)[0] === `${MON(F[0].m)} opening headcount` && mt.dlt === 0
      && mt.body[0].slice(1).join() === [n(last.active), n(last.joined), n(last.returning), n(last.left), `${((last.left / prev.active) * 100).toFixed(1)}%`, sg(last.net)].join(), JSON.stringify(mt.body[0]));
    check('…the opening month is not hiring: no New, and out of the total', mt.body.at(-1)[2] === '—' && mt.foot[0][2] === n(F.slice(1).reduce((x, f) => x + f.joined, 0)), JSON.stringify([mt.body.at(-1), mt.foot]));
    const co = await tbl('ret-cohorts');
    check('the intake grid: months after first booking, 1 on, and how many are still active', co.head[0].includes('Months after first booking') && co.head[0].includes(`Still active in ${M}`) && co.head[1][0] === '1'
      && co.body[1][2].startsWith(n(d.cohorts[1].still_active)), JSON.stringify([co.head, co.body[1]]));
    const grid = await page.evaluate(() => [...document.querySelectorAll('#view td.num[style]')].map((x) => x.getAttribute('style')).filter((x) => /color-mix/.test(x)));
    check('…its shading in ink, its exact % kept', grid.length > 0 && grid.every((g) => /--ink/.test(g)), JSON.stringify(grid.slice(0, 2)));
    check('how it is counted is said once, under the grid', co.text.includes(`How this is counted: ${d.caveat.slice(0, 60)}`));
    const ab = Object.fromEntries(s.abs.map((a) => [a.label, a]));
    check('not known: why anybody left, the month in progress, the tenure that is not finished', /No platform says why/.test(ab['Reason for leaving']?.why || '')
      && ab['The month in progress']?.fig === MON(d.current_month_excluded) && ab['Tenure of drivers still active']?.fig === `${d.tenure.median_months_so_far_stayers}+ months`, JSON.stringify(s.abs));
    const words = await page.evaluate(() => document.querySelector('#view').textContent);
    check('no word on the page that only this codebase knows', !/rollup|\bchannel|genuinely|driver-months|\bearning\b|\bstopped\b|\barrived\b/i.test(words), (words.match(/rollup|\bchannel|genuinely|driver-months|\bearning\b|\bstopped\b|\barrived\b/i) || [])[0]);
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
    /* Rewritten by the side stage (2026-12-25). "Anything expiring in 90 days"
       counted 60 people whose document had already lapsed: two tiles now, and
       the parts add back up to the old figure. */
    const on = v.people.filter((p) => p.on_list);
    const any = (f) => on.filter((p) => Object.values(p.documents).some(f)).length;
    const X = (d) => d.status === 'expired', D = (d) => /^d\d/.test(d.status);
    const both = on.filter((p) => Object.values(p.documents).some(X) && Object.values(p.documents).some(D)).length;
    const E = 'People with an expired document', U = 'People with a document due within 90 days';
    check('00: expired and due are two counts of people, the expired one the hero, and add up to the old one', s.hero === E && s.values[E] === n(any(X)) && s.values[U] === n(any(D))
      && any(X) + any(D) - both === t.anything_expiring, JSON.stringify(s.values));
    check('…who is on the export, who is linked and who is not', Object.entries(s.values).some(([k, x]) => /^Drivers on HR’s export \(/.test(k) && x === n(t.on_list))
      && s.values['Linked to a platform account'] === n(t.matched.platform_id + t.matched.phone) && s.values['Not linked to any platform account'] === n(t.matched.none)
      && s.values['Removed by a later export'] === n(t.off_list), JSON.stringify(s.values));
    const asOf = await txtOf(page, '#view [data-hr="as-of"]');
    check('the age of HR’s dates is the first thing under the answer', /^HR data as of \d+ \w+ \d{4}, 1 day old\.$/.test(asOf), asOf);
    const ex = await page.evaluate(() => { const p = document.querySelector('[data-panel="hr-expiry"]'); return { foot: [...p.querySelectorAll('tfoot td')].map((x) => x.textContent.trim()), text: p.textContent, cmp: p.querySelector('[data-hr="compliance"]')?.textContent, to: p.querySelector('[data-hr="compliance"] a')?.getAttribute('href') }; });
    check('the documents table is totalled, says who has no date, and why Compliance counts more', ex.foot[0] === 'All documents' && ex.foot.at(-1) === n(t.on_list * 5)
      && ex.text.includes(`no visa date for ${t.expiring.visa.missing} people`) && /adds platform dates for drivers without an HR date/.test(ex.cmp) && /#compliance/.test(ex.to), JSON.stringify(ex));
    check('no tile wears a tone, none prints a bare dash', (await toned(page)).length === 0 && !s.bare.length);
    const cells = await page.evaluate(() => ({ tags: document.querySelectorAll('[data-hr="roster-table"] td .tag.ok, [data-hr="roster-table"] td .tag.warn, [data-hr="roster-table"] td .tag.err').length,
      neg: [...document.querySelectorAll('[data-hr="roster-table"] td span[style*="--sem-neg"]')].map((x) => x.textContent) }));
    const anyExp = (v.people || []).some((p) => Object.values(p.documents || {}).some((d) => d.status === 'expired'));
    check('the roster\'s statuses are words — expired in the negative colour, no coloured tags', cells.tags === 0
      && (!anyExp || (cells.neg.length > 0 && cells.neg.every((x) => /expired/i.test(x)))), JSON.stringify(cells));
    check('the table, its filters, the import form and the history kept', s.heads.includes('Drivers, soonest expiry first') && s.heads.includes('Upload a new HR export')
      && s.heads.includes('Upload history') && !!(await page.$('#view .filters select')), JSON.stringify(s.heads));
    const ab = Object.fromEntries(s.abs.map((a) => [a.label, a]));
    const DOCK = Object.keys(t.expiring || {});
    const missing = DOCK.reduce((a, k) => a + (+(t.expiring[k] || {}).missing || 0), 0);
    check('†: numbers held and never shown; the dateless documents counted; the unmatched people counted',
      ab['Document numbers']?.none && (missing ? ab['A date HR did not file']?.fig === `${n(missing)} documents` : ab['A date HR did not file']?.none)
      && (t.matched.none ? ab['Drivers not linked to any platform account']?.fig === `${t.matched.none} ${t.matched.none === 1 ? 'person' : 'people'}` : true),
      JSON.stringify(s.abs.map((a) => [a.label, a.fig])));
    await ctx.close();
  }
  {
    /* An old export: 40 days, one permit that lapsed before it and one after.
       Only the first contradicts HR's good label. */
    const day = (k) => new Date(Date.now() + k * 864e5).toISOString().slice(0, 10);
    const old = (q, real) => ({ ...real, uploads: real.uploads.slice(0, 1), latest: { ...real.latest, export_date: day(-40) }, totals: { ...real.totals, off_list: 0 },
      people: real.people.filter((p) => p.on_list).map((p, i) => (i > 1 ? p : { ...p, hr_compliance_status: 'compliant', soonest: { document: 'rta_permit', days_left: i ? -10 : -60, status: 'expired' },
        documents: { ...p.documents, licence: { ...p.documents.licence, expires: day(900), days_left: 900, status: 'ok' }, passport: { ...p.documents.passport, expires: day(900), days_left: 900, status: 'ok', expires_from_export: null },
          rta_permit: { ...p.documents.rta_permit, expires: day(i ? -10 : -60), days_left: i ? -10 : -60, status: 'expired' } } })) });
    const { ctx, page } = await open('arkiv', 'hr-roster', { fixtures: { '/api/hr-roster': old } });
    const s = await shape(page);
    const o = await page.evaluate(() => ({ warn: !!document.querySelector('[data-hr="as-of"].warn'), asOf: document.querySelector('[data-hr="as-of"]')?.textContent, ans: document.querySelector('#view').parentElement.textContent,
      contra: document.querySelectorAll('[data-hr="roster-table"] [data-contra]').length, table: document.querySelector('[data-hr="roster-table"]').textContent, bar: [...document.querySelectorAll('[data-panel="hr-roster"] .filters button')].map((b) => b.dataset.filter) }));
    check('an export over 30 days old warns, and asks for a new one first', o.warn && /40 days old\. Upload the latest export/.test(o.asOf) && /HR’s export is 40 days old: upload the latest one first/.test(o.ans), JSON.stringify(o.asOf));
    check('a document that lapsed after the export is not a contradiction, and says so', o.contra === 1 && /in date that day, expired since/.test(o.table) && /after the export/.test(o.table), JSON.stringify([o.contra]));
    check('one export has nothing to be compared with: "removed" is absent with that reason, and its button and column are gone',
      s.na['Removed by a later export'] === 'Only one export uploaded' && !o.bar.includes('removed') && !/In latest export/.test(o.table), JSON.stringify([s.na, o.bar]));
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

/* ══ #identity ════════════════════════════════════════════════════════════
   Rebuilt 2026-12-25 (identity.js says why). REVERSIONS, each run that day by
   putting the old behaviour back and watching the named check fail:
     the row's evidence printing the stored sentence  -> "no row still says it is
       being asked" fails;
     the statement counting `promoted` instead of the person key
       (api/merge_words.js)                           -> covered by
       test/merge_words.test.mjs, which has no browser;
     an automatic pair's Confirmed column reading "no date recorded"
                                                      -> "an automatic pair says
       it was automatic" fails;
     'identity' taken out of NO_FILTER (data.js)      -> "no control is offered
       that the page ignores" fails. */
if (want('identity')) {
  console.log('\n#identity');
  /* Name pairs beside the mock's phone ones, in the shape and proportion
     production carries (438 of 543), and enough of them to fold. */
  const { countsAsOne, isAutomatic, mergeEvidence, mergeReckoning } = await import('../api/merge_words.js');
  const nameLinks = (q, real) => {
    const links = [...(real.links || []), ...Array.from({ length: 15 }, (_, i) => {
      const basis = ['similar_name', 'same_name', 'shared_car_name', 'similar_name', 'shared_email'][i % 5];
      const l = { alias_ext_id: `syn-a-${i}`, alias_platform: ['bolt', 'hotel', 'yango', 'uber', 'uber'][i % 5], alias_name: basis === 'same_name' ? `Synthetic Person ${i}` : `Synthetic ${i}`,
        canonical_ext_id: `syn-c-${i}`, canonical_platform: 'uber', canonical_name: `Synthetic Person ${i}`, canonical_key: `synthetic person ${i}`,
        basis, evidence: 'Every part of the shorter name appears in the longer one (2 of 3). Nothing here proves it either way, which is why it is being asked rather than applied.',
        phone_tail: null, first_seen_at: '2026-09-11T09:00:00.000Z', last_seen_at: '2026-09-11T09:00:00.000Z',
        confirmed_at: basis === 'shared_email' ? null : '2026-09-20T10:00:00.000Z', confirmed_by: null, promoted: false };
      return { ...l, in_totals: countsAsOne(l), automatic: isAutomatic(l), why: mergeEvidence(l) };
    })];
    return { ...real, links, reconcile: mergeReckoning(links, { hr: { same: 4 } }) };
  };
  const n = (v) => (+v || 0).toLocaleString('en-US');
  {
    const { ctx, page, answer } = await open('arkiv', 'identity', { fixtures: { '/api/drivers/identity-links': nameLinks } });
    const s = await shape(page);
    const d = answer('/api/drivers/identity-links');
    const L = d.links, R = d.reconcile;
    const ok = L.filter((r) => r.in_totals).length;
    check('00: the merged pairs the hero, and how many the totals count as one driver', s.hero === 'Merged pairs of records'
      && s.values['Merged pairs of records'] === n(L.length) && s.values['One driver in every total'] === n(ok)
      && s.values['Driver pages only'] === n(L.length - ok) && ok > 0 && ok < L.length, JSON.stringify(s.values));
    check('…the accounts with and without a phone', s.values['Platform accounts'] === n(d.coverage.accounts)
      && s.values['With a phone number'] === n(d.coverage.with_phone) && s.values['Without a phone number'] === n(d.coverage.without_phone), JSON.stringify(s.values));
    const lede = await page.evaluate(() => document.querySelector('.ans')?.textContent.replace(/\s+/g, ' ') || '');
    check('the first line says how many are merged, how many count, and who has to act', lede.includes(`${n(L.length)} pairs of records are merged into single drivers`)
      && lede.includes(`${n(ok)} count as one driver`) && /ask an admin to add them/.test(lede), lede.slice(0, 400));
    const st = await page.evaluate(() => { const p = document.querySelector('[data-panel="id-basis"]');
      const row = (tr) => [...tr.children].map((c) => c.textContent.trim());
      return { rows: [...p.querySelectorAll('tbody tr')].map(row), foot: [...p.querySelectorAll('tfoot tr')].map(row)[0], text: p.textContent }; });
    const num = (x) => +String(x).replace(/[^\d]/g, '');
    const lines = st.rows.filter((r) => !/^All pairs joined on a name/.test(r[0]));
    check('01 the statement adds up: the lines make the total, and each line is counted as one or not', num(st.foot[1]) === L.length
      && lines.reduce((a, r) => a + num(r[1]), 0) === L.length && st.rows.every((r) => num(r[1]) === num(r[2]) + num(r[3]))
      && lines.length === R.by_basis.length, JSON.stringify(st));
    check('…with the names as a subtotal, and how Possible duplicates’ count meets it', st.rows.some((r) => /^All pairs joined on a name/.test(r[0]) && num(r[1]) === R.on_names)
      && st.text.includes(`Possible duplicates counts ${n(R.confirmed_same)} confirmed: these ${n(R.on_names)}, and 4 from HR’s list.`), st.text.slice(-300));
    const table = () => page.evaluate(() => { const p = document.querySelector('[data-panel="id-links"]');
      return { on: p.querySelector('.chip.on')?.textContent, shown: [...p.querySelectorAll('tbody tr')].filter((t) => !t.hidden).length,
        rows: [...p.querySelectorAll('tbody tr')].map((tr) => ({ ev: tr.children[2].querySelector('summary')?.textContent, more: tr.children[2].querySelector('p')?.textContent,
          tot: tr.children[3].textContent.trim(), conf: tr.children[4].textContent.replace(/\s+/g, ' ').trim(), rec: tr.children[1].textContent.trim() })),
        foot: p.querySelector('tfoot')?.textContent.replace(/\s+/g, ' ').trim() }; });
    const t = await table();
    check('the pairs, folded at twelve, every one built, with a total row', t.rows.length === L.length && t.shown === 12 && t.foot.includes(`${L.length} pairs`) && t.foot.includes(`${ok} yes`), JSON.stringify([t.rows.length, t.shown, t.foot]));
    check('CORRECTNESS: no row still says it is being asked; each says what was found in a few words, the rest one click away',
      t.rows.every((r) => r.ev && r.ev.split(' ').length <= 8 && r.more && !/asked rather|either way/.test(r.ev + r.more)), JSON.stringify(t.rows.slice(0, 5)));
    check('CORRECTNESS: a pair the totals still count apart says "Driver pages only", and only such a pair', t.rows.filter((r) => /Driver pages only/i.test(r.tot)).length === L.length - ok
      && t.rows.filter((r) => r.tot === 'Yes').length === ok, JSON.stringify(t.rows.map((r) => r.tot)));
    check('an automatic pair says it was automatic, never "not yet"', t.rows.filter((r) => /^Automatic/.test(r.conf)).length === R.automatic && !t.rows.some((r) => /not yet/.test(r.conf)), JSON.stringify(t.rows.map((r) => r.conf)));
    check('a confirmation with no name says so on its own row', t.rows.filter((r) => /reviewer not recorded/.test(r.conf)).length === L.filter((r) => r.confirmed_at && !r.confirmed_by).length);
    await page.click('[data-panel="id-links"] .chip[data-v="pages"]');
    const t2 = await table();
    check('"Driver pages only" narrows the table to the admin’s list', t2.rows.length === L.length - ok && t2.rows.every((r) => /Driver pages only/i.test(r.tot)) && /Driver pages only/.test(t2.on), JSON.stringify([t2.on, t2.rows.length]));
    await page.click('[data-panel="id-links"] .chip[data-v="all"]');
    await page.fill('[data-panel="id-links"] input[type="search"]', 'synthetic person 3');
    const t3 = await table();
    check('the search finds one driver', t3.rows.length === 1, String(t3.rows.length));
    const pairs = await page.evaluate(() => [...document.querySelectorAll('[data-panel="id-pairs"] .hb')].map((h) => [h.querySelector('.k').textContent.trim(), +h.querySelector('.v').textContent.replace(/[^\d]/g, '')]));
    check('the platforms the pairs join: every pair once, and two accounts on one platform said as that', pairs.reduce((a, [, v]) => a + v, 0) === L.length
      && pairs.some(([k]) => k === 'Two Uber accounts, one driver'), JSON.stringify(pairs));
    check('what a person refused is kept', s.heads.includes('Ruled two drivers'), JSON.stringify(s.heads));
    const ab = Object.fromEntries(s.abs.map((a) => [a.label, a]));
    const conf = L.filter((r) => r.confirmed_at); const anon = conf.filter((r) => !r.confirmed_by).length;
    check('†: the confirmations with no name counted; what it cannot see and where a merge counts, there', ab['Who confirmed a pair']?.fig === `${anon} of ${conf.length}`
      && ab['What the automatic match can see']?.why === d.reach_note && ab['Where a merge counts']?.why === d.applies_note, JSON.stringify(s.abs.map((a) => [a.label, a.fig])));
    const words = await page.evaluate(() => document.querySelector('#view').textContent);
    check('no code name reaches the reader', !/person_key|identity_map|schema_v|stored key|rollup|same_name|similar_name/.test(words), (words.match(/person_key|identity_map|schema_v|stored key|rollup|same_name|similar_name/) || [])[0]);
    check('no control is offered that the page ignores', await page.evaluate(() => ![...document.querySelectorAll('.seg button, [data-range], #fPlatform, #fFleet, .tb-range')].some((x) => x.offsetParent !== null)));
    check('no tile wears a tone, none prints a bare dash', (await toned(page)).length === 0 && !s.bare.length);
    await ctx.close();
  }
  {
    const { ctx, page } = await open('arkiv', 'identity', { width: 390 });
    check('#identity at 390: nothing scrolls sideways', (await shape(page)).overflowX <= 0);
    await ctx.close();
  }
}

/* ══ #same-person ═════════════════════════════════════════════════════════
   Rebuilt 2026-12-25 (sameperson.js says why). REVERSIONS, each run that day:
     .sp-pair taken out of focus.js's keep list  -> "the merge HR disagrees with
       is read without opening anything" fails: that is the defect the audit
       found, a panel that looked empty;
     the contradictions appended after the queue -> the order check fails;
     the empty queue's sentence as a note()      -> "an empty queue says so on
       its face" fails;
     the effect of an answer not printed         -> "what the answer did is
       printed" fails. */
if (want('same-person')) {
  console.log('\n#same-person');
  /* Twenty synthetic answered pairs beside the mock's, so the fold, the search
     and the filter have something to narrow. */
  const many = (q, real) => {
    const base = (real.decided || [])[0] || (real.pending || [])[0];
    const extra = Array.from({ length: 20 }, (_, i) => ({ ...base, alias_ext_id: `syn-sp-${i}`, proposal_id: undefined,
      verdict: i % 4 === 0 ? 'different' : 'same', decided_by: i === 1 ? 'Test Reviewer' : null, decided_note: i % 4 === 0 ? 'synthetic: two people' : null,
      decided_at: i === 4 ? null : `2026-10-${String(i + 1).padStart(2, '0')}T08:00:00.000Z`,
      alias: { ...(base?.alias || {}), driver_ext_id: `syn-${i}`, name: `Synthetic Alias ${i}`, trips: 10 + i, platform: 'bolt' }, canonical: { ...(base?.canonical || {}), trips: 5, platform: 'uber' } }));
    return { ...real, decided: [...(real.decided || []), ...extra] };
  };
  const n = (v) => (+v || 0).toLocaleString('en-US');
  {
    const { ctx, page, answer } = await open('arkiv', 'same-person', { fixtures: { '/api/same-person': many } });
    const s = await shape(page);
    const d = answer('/api/same-person');
    const c = answer('/api/charging/review');
    const same = d.decided.filter((p) => p.verdict === 'same').length;
    const merges = d.hr_contradictions.filter((x) => x.link).length;
    check('00: what HR disagrees with first, then the pairs, the charging accounts and the two answers', s.hero === 'Merges HR disagrees with'
      && s.values['Merges HR disagrees with'] === n(merges) && s.values['Pairs to review'] === n(d.pending.length)
      && s.values['Charging accounts to match'] === n(new Set(c.review.map((r) => r.yc_user_id)).size)
      && s.values['Confirmed same driver'] === n(same) && s.values['Confirmed different drivers'] === n(d.decided.length - same), JSON.stringify(s.values));
    const lede = await page.evaluate(() => document.querySelector('.ans')?.textContent.replace(/\s+/g, ' ') || '');
    check('the first line says how many wait, and what to settle first', lede.includes(`${n(d.pending.length)} pairs of records wait for an answer`) && /HR’s list disagrees with 1 existing merge/.test(lede), lede.slice(0, 300));
    const at = ['Review first: a merge HR disagrees with', 'Pairs to review', 'Charging accounts (PowerDrive) to match', 'Decisions so far', 'How these answers become merged records'].map((h) => s.heads.indexOf(h));
    /* PowerDrive's queue sits between the pairs and the decisions since
       2026-11-04 (the operator: "yes add it to the same person page too").
       test/charging_views.test.mjs checks the panel itself. */
    check('in order: HR’s disagreement, the pairs, the charging accounts, the decisions, the sum', at.every((x, i) => x > 0 && (!i || x > at[i - 1])), JSON.stringify(s.heads));
    const contra = await page.evaluate(() => { const p = document.querySelector('[data-panel="sp-hr-contra"]');
      return { seen: p.innerText, all: p.textContent, buttons: [...p.querySelectorAll('.sp-actions button')].map((b) => b.textContent) }; });
    const x = d.hr_contradictions[0];
    check('the merge HR disagrees with is read without opening anything: who, why, and both answers', contra.seen.includes(x.title) && x.facts.length >= 2 && x.facts.every((f) => contra.seen.includes(f))
      && contra.buttons.join('|') === 'Split into two drivers|Keep merged', JSON.stringify([contra.seen, x.facts]));
    check('…with no account id, column value or file name', !/drv-\d|_name|\.test\.|[0-9a-f]{8}…/.test(contra.all), contra.all);
    const cards = await page.evaluate(() => [...document.querySelectorAll('#view .sp-pair:not(.done):not(.sp-contra)')].map((k) => [...k.querySelectorAll('.sp-actions button')].map((b) => b.textContent)));
    check('every pair waiting keeps both answers', cards.length === d.pending.length && cards.every((b) => b[0] === 'Yes — same driver' && b[1] === 'No — different drivers'), JSON.stringify(cards));
    const table = () => page.evaluate(() => { const p = document.querySelector('[data-panel="sp-done"]'); const trs = [...p.querySelectorAll('tbody tr:not(.sp-open)')];
      return { shown: trs.filter((r) => !r.hidden).length, foot: p.querySelector('tfoot')?.textContent.replace(/\s+/g, ' ').trim(),
        rows: trs.map((tr) => [...tr.children].map((td) => td.textContent.replace(/\s+/g, ' ').trim())) }; });
    const t = await table();
    check('the decisions: a table folded at twelve, newest first, a missing date said and never sorted first', t.rows.length === d.decided.length && t.shown === 12
      && t.rows[0][3] === '20 Oct 2026' && t.rows[t.rows.length - 1][3] === 'not recorded', JSON.stringify(t.rows.map((r) => r[3])));
    check('…each with its answer, date and reviewer, and a total row', t.rows.every((r) => /^(Same driver|Different drivers)/.test(r[2]) && r[4]) && t.rows.some((r) => r[4] === 'Test Reviewer')
      && t.foot.includes(`${d.decided.length} pairs`) && t.foot.includes(`${same} same, ${d.decided.length - same} different`), t.foot);
    await page.click('[data-panel="sp-done"] tbody tr button[aria-expanded]');
    const card = await page.evaluate(() => ({ t: document.querySelector('.sp-open .sp-pair')?.innerText || '', q: document.querySelector('.sp-open .sp-q')?.textContent, b: [...document.querySelectorAll('.sp-open .sp-verdict button')].map((x2) => x2.textContent) }));
    check('a row opens its card: the answer, not the question, and Reopen', card.q === 'Answered: same driver' && card.b.join() === 'Reopen' && !/same person\?|same driver\?/i.test(card.t), JSON.stringify(card));
    await page.click('[data-panel="sp-done"] tbody tr button[aria-expanded]');
    check('…and closes it', await page.evaluate(() => !document.querySelector('.sp-open')));
    await page.click('[data-panel="sp-done"] .chip[data-v="different"]');
    const t2 = await table();
    check('"Different drivers" leaves only those', t2.rows.length === d.decided.length - same && t2.rows.every((r) => /^Different drivers/.test(r[2])), JSON.stringify(t2.rows.map((r) => r[2])));
    await page.click('[data-panel="sp-done"] .chip[data-v="all"]');
    await page.fill('[data-panel="sp-done"] input[type="search"]', 'test reviewer');
    check('the search finds a reviewer', (await table()).rows.length === 1);
    const pairs = await page.evaluate(() => [...document.querySelectorAll('[data-panel="sp-pairs"] .hb .v')].reduce((a2, v) => a2 + +v.textContent.replace(/[^\d]/g, ''), 0));
    check('the platforms of the answered pairs: every one once', pairs === d.decided.length, String(pairs));
    const ab = Object.fromEntries(s.abs.map((k) => [k.label, k]));
    const anon = d.decided.filter((p) => !p.decided_by).length;
    check('†: the answers with no reviewer counted; what never appears here, there', ab['Who gave each answer']?.fig === `${n(anon)} of ${n(d.decided.length)}`
      && ab['What never appears here']?.why === d.why && ab['A pair ruled out by its trips']?.why === d.refuted_note, JSON.stringify(s.abs.map((k) => [k.label, k.fig])));
    /* An answer is sent for exactly the pair on the card, and what it did is
       printed. The route is answered here: the mock is shared with every
       other section and must not be left changed. */
    const sent = [];
    await page.route('**/api/same-person/decide', async (route) => { sent.push(route.request().postDataJSON());
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, effect: 'Recorded: two drivers. Synthetic effect.' }) }); });
    await page.click('[data-panel="sp-hr-contra"] .sp-actions button:first-child');
    await page.waitForFunction(() => /Synthetic effect/.test(document.querySelector('.sp-said')?.innerText || ''), null, { timeout: 5000 }).catch(() => {});
    check('Split sends that merge and "different"; what the answer did is printed', sent.length === 1 && sent[0].alias_ext_id === x.link.alias_ext_id && sent[0].verdict === 'different'
      && /Synthetic effect/.test(await page.evaluate(() => document.querySelector('.sp-said')?.innerText || '')), JSON.stringify(sent));
    await ctx.close();
  }
  {
    /* The state production is in: nothing waiting, one merge HR disputes. */
    const { ctx, page } = await open('arkiv', 'same-person', { fixtures: { '/api/same-person': (q, real) => ({ ...real, pending: [], hr_contradictions: [], hr_roster: null, hr_note: 'No HR list has been uploaded, so HR proposes nothing yet.' }) } });
    const s = await shape(page);
    const q = await page.evaluate(() => document.querySelector('[data-panel="sp-pending"]').innerText);
    check('an empty queue says so on its face', /Nothing to review: every name pair has been answered\./.test(q), q);
    check('no HR list: absent with that reason, never 0, and no empty panel for it', s.values['Merges HR disagrees with'] === 'no HR list has been uploaded'
      && !s.heads.some((h) => /HR disagrees/.test(h)), JSON.stringify([s.values, s.na]));
    await ctx.close();
  }
  {
    const { ctx, page } = await open('arkiv', 'same-person', { width: 390 });
    check('#same-person at 390: nothing scrolls sideways', (await shape(page)).overflowX <= 0);
    await ctx.close();
  }
}

await done();
