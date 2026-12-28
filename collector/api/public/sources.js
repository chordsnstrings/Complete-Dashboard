/* ══ COLLECTION HEALTH (#sources) — is every source still being read? ════════
   Its own module since 2026-12-25; until then 600 lines of app.js. Every
   reading of the runs is source_health.js's, so this page, Missing days,
   Settings and the answer lines cannot count the same trouble differently.

   THE ORDER (the UI audit of 2026-12-24, docs/MASTER-PLAN.md side stage):
   which source is down → how far each channel's MONEY reaches, which is what a
   gap costs → one row per source, its runs underneath → what we hold of each
   data set, up to today → the date ranges that were refused, and why → the
   engineering tables, behind a button. The page used to open on 68 runs and
   end on a field census; the five sentences a manager needs were spread over
   nine panels. */
import { hbars, barChart, fmt } from './charts.js';
import { el, esc, panel, loading, tableFrom, foldRows, note, money, pct, dateStr, dtStr, dayStr, sourceLabel, countOf,
  verdict, pill, glance, glanceBand, bandTiles, absenceBand, pageFoot, sourceToken, andList } from './ui.js';
import { dubaiDay } from './tz.js';
import { api, href, currentGen, alive, MONTH_SHORT } from './data.js';
import { who } from './access.js';
import { personalField } from './field_words.js';
import { answer } from './answers.js';
import { sourceStates, retiredRuns, liveRuns, oldestData, collectionDebt, STATE_WORD, runName, runState, plainError, whyLost, WHY,
  refusedAsTooOld, missingDays, missingTrips, heldRows, biggestGap } from './source_health.js';

/* A state as a word: down in the negative colour with its "!", partly
   collected an outline chip, OK plain. Colour never says it alone. */
const stateChip = (s) => (s === 'down' ? pill(STATE_WORD.down, 'bad')
  : s === 'ok' ? `<span class="dim">${STATE_WORD.ok}</span>` : pill(STATE_WORD[s] || s));
/* One run's own result, in the same three words. */
const runChip = (r) => stateChip(runState(r) === 'down' ? 'down' : runState(r));
const agoWords = (h) => (h == null ? '—' : h < 1 ? 'under 1 h' : h < 48 ? `${fmt(h)} h` : countOf(Math.floor(h / 24), 'day'));
const issueText = (s) => s.issues.map((i) => `${i.text}${i.fleets.length ? ` (${andList(i.fleets.map(sourceLabel))})` : ''}`).join('. ');

export async function renderSources(root) {
  /* The key the stored logins and the two-step secrets are locked with was
     changed or lost: every source then fails with its own reason, and none of
     them is the true one. Told by the server only to those who can act on it
     (/api/auth/me `problems`, api/access/rescue.js keyState). */
  for (const x of who.problems || []) root.append(note(x.detail, 'err'));
  const AKB = glanceBand(root, null);
  /* The longest page in the product to load: an abandoned render must stop
     writing (data.js currentGen). */
  const gen = currentGen();
  const mo = panel('How far the money reaches, by channel', 'What a gap here means for the accounts', 'src-money');
  const st = panel('Last run of each source', 'One row per source. Open a row to see its runs.', 'src-runs');
  const cv = panel('What we hold of each data set', 'From its first day up to yesterday', 'src-held');
  const ap = panel('Does the app itself answer?', 'The collector asks it every five minutes, as a person would', 'src-app');
  root.append(ap.panel, mo.panel, st.panel, cv.panel);
  appWatch(ap.body);
  [mo.body, st.body].forEach((h) => loading(h));
  loading(AKB.tilesHost);
  /* /api/coverage counts the whole record with no date window and can take
     some seconds; a panel that says so is not mistaken for a broken one. */
  loading(cv.body, 'Reading the whole record — every trip, every alert, every position, with no date '
    + 'window at all. This is the slowest question the product asks and takes about ten seconds.');
  const today = dubaiDay();
  const [status, coverage, cal] = await Promise.all([api('/api/status'), api('/api/coverage'),
    /* The whole record, asked by dates of its own: this page has no range control. */
    api(`/api/coverage/calendar?from=2000-01-01&to=${encodeURIComponent(today)}`).catch(() => null)]);
  if (!alive(gen)) return;
  const states = sourceStates(status, coverage);
  const debt = collectionDebt(status);
  const miss = cal ? missingTrips(cal) : null;
  const oldest = oldestData(states);
  AKB.tilesHost.innerHTML = '';
  head(AKB, { states, miss, oldest });
  answer(root, 'sources', { states, miss, oldest, debt });
  moneyReach(mo.body, { status, coverage, states });
  sourceTable(st.body, status, states);
  held(cv.body, coverage, cal);
  charts(cv.panel, states, coverage);
  refused(root, status, debt);
  engineering(root, coverage, gen);
  absence(root, status, debt);
}

function head(AKB, { states, miss, oldest }) {
  const of = (s) => states.filter((x) => x.state === s);
  const down = of('down'), part = of('part'), ok = of('ok'), hand = of('hand');
  const names = (l) => andList(l.map((s) => s.label));
  if (!states.length) {
    verdict(AKB.vHost, { claim: 'No source has ever been read', sub: 'The collector has not finished a run yet.' });
    return;
  }
  glance(AKB.tilesHost, bandTiles([
    /* The answer above says which and since when; the tiles are the counts. */
    { label: 'Sources down', value: fmt(down.length), hero: true, sub: down.length ? names(down) : 'every source brings new data' },
    { label: 'Partly collected', value: fmt(part.length), sub: part.length ? names(part.slice(0, 2)) + (part.length > 2 ? `, ${fmt(part.length - 2)} more` : '') : 'nothing was refused' },
    { label: 'Working normally', value: `${fmt(ok.length)} of ${fmt(states.length)}`, sub: hand.length ? `and ${names(hand)}, by hand` : 'last run landed everything' },
    miss ? { label: 'Missing trip days', value: fmt(miss.days), to: href('coverage'), who: false,
      sub: miss.by.length ? `${miss.by.slice(0, 3).map((x) => `${sourceLabel(x.source)} ${fmt(x.days)}`).join(', ')}; whole record` : 'no source has one' }
      : { label: 'Missing trip days', na: 'the day-by-day calendar did not load' },
    oldest ? { label: 'Oldest data', value: agoWords(oldest.ageH), sub: `${oldest.label}, ${dtStr(oldest.lastData)}` }
      : { label: 'Oldest data', na: 'no source has stored anything yet' },
  ]).tiles);
}

/* ── whether the app answers (src/app_watch.js) ────────────────────────────
   The rest of this page is what the app knows of the collector. This is what
   the collector knows of the app, and the line under it says whether anybody
   would hear of it: a watch that can tell nobody is not a watch. */
export const appWords = (d) => {
  const w = d?.last;
  if (!w) return { text: d?.absent_reason || 'Nobody has asked it yet.', tone: 'warn' };
  if (d.collector_quiet) return { text: `Not known: the collector last asked ${dtStr(w.asked_at)}, and it should ask every ${d.every_minutes} minutes. Look at the collector first.`, tone: 'warn' };
  if (w.ok == null) return { text: `Nobody watches it: ${w.said}.`, tone: 'warn' };
  if (w.ok) return { text: `Yes. It answered ${w.minutes < 1 ? 'less than a minute' : countOf(w.minutes, 'minute')} ago.`, tone: 'ok' };
  return { text: `No: ${w.said}. Asked ${countOf(w.fails, 'time')} since ${dtStr(w.failing_since)}.${w.fails < d.tells_after ? ` After ${d.tells_after} a warning is sent.` : ''}`, tone: 'err' };
};
async function appWatch(host) {
  loading(host); let d;
  try { d = await api('/api/app-watch', { cache: 'no-store' }); } catch (e) { host.innerHTML = ''; host.append(note(`Whether it answers could not be read: ${e.message}`, 'err')); return; }
  if (!host.isConnected) return; host.innerHTML = '';
  const t = appWords(d); const first = note(t.text, t.tone); first.dataset.fx = 'keep'; host.append(first);
  if (d.last) { const p = d.last.tell_how ? el('p', 'cap', `If it stops, a warning goes out by ${esc(d.last.tell_how)} after ${d.tells_after} questions with no answer, and one more when it is back. Then nothing for one hour: the next warning says how often it stopped in between.`) : note(`If it stops, nobody is told: ${d.last.tell_why || 'no way to tell anybody is set'}.`, 'warn'); p.dataset.fx = 'keep'; host.append(p); }
  if (d.outages.length) host.append(tableFrom(d.outages, [
    { label: 'Stopped', key: 'began_at', render: (r) => dtStr(r.began_at) },
    { label: 'Back', key: 'ended_at', render: (r) => (r.ended_at ? dtStr(r.ended_at) : 'not yet') },
    { label: 'For', key: 'minutes', render: (r) => (r.minutes < 90 ? countOf(r.minutes, 'minute') : `${fmt(Math.round(r.minutes / 6) / 10)} hours`) },
    { label: 'What was seen', key: 'said', render: (r) => `<span class="wrap">${esc(r.said || 'not written down')}</span>` },
    { label: 'Who was told', key: 'told_how', render: (r) => `<span class="wrap">${r.told_at ? `by ${esc(r.told_how)}, ${dtStr(r.told_at)}` : `nobody${r.told_error ? `: ${esc(r.told_error)}` : ''}`}</span>` },
  ], { cards: true }));
  else if (d.watched) host.append(el('p', 'cap', 'It has not stopped in the last 90 days, or since it is watched.'));
}

/* ── what each channel's record is worth to the accounts ──────────────────
   The page said how many windows were refused and never what that does to a
   figure in dirhams. Every date here is one the page has already read. */
function moneyReach(host, { status, coverage, states }) {
  host.innerHTML = '';
  const c = coverage || {};
  const trips = Object.fromEntries((c.trips || []).map((r) => [r.platform, r]));
  const earn = Object.fromEntries((c.earnings || []).map((r) => [r.platform, r]));
  const priced = Object.fromEntries((c.priced || []).map((r) => [r.platform, r.to_ts]));
  const gap = Object.fromEntries((c.earnings_gaps || []).map((r) => [r.platform, r]));
  const run = (src) => liveRuns(status).filter((r) => r.source === src);
  const newest = (rows, k) => rows.map((r) => r[k]).filter(Boolean).sort().pop() || null;
  const by = Object.fromEntries(states.map((s) => [s.source, s]));
  const rows = [];
  const add = (r) => rows.push(r);
  if (trips.uber || earn.uber) add({ what: 'Uber', trips: trips.uber?.to_ts, from: 'Uber’s earnings statements',
    to: earn.uber?.to_day_settled || earn.uber?.to_day, day: true,
    means: gap.uber ? `No statement before ${dateStr(gap.uber.earnings_from)}: ${fmt(gap.uber.bookings_before)} earlier bookings have none`
      : 'Every booking on record is inside the statements’ dates' });
  if (trips.bolt) add({ what: 'Bolt', trips: trips.bolt.to_ts, from: 'The price on each order', to: priced.bolt,
    means: ['Bolt sends no earnings statement', issueText(by.bolt || { issues: [] })].filter(Boolean).join('. ') });
  if (trips.yango) {
    const e = earn.yango?.to_day_settled || earn.yango?.to_day || null;
    add({ what: 'Yango', trips: trips.yango.to_ts, from: 'Yango’s ledger', to: c.ledger?.[0]?.latest,
      means: e ? `The weekly driver summary has carried no amount since ${dateStr(e)}` : 'No weekly driver summary is on record' });
  }
  if (trips.hotel) add({ what: 'Hotel', trips: trips.hotel.to_ts, from: 'The amount booked', to: priced.hotel,
    means: 'What a hotel has paid is recorded by hand' });
  const led = run('ledger');
  if (led.length) add({ what: sourceLabel('ledger'), trips: null, from: 'The office’s workbook', to: newest(led, 'window_end'), day: true,
    means: `Last imported ${dateStr(newest(led, 'finished_at'))}; nothing schedules it` });
  const cards = run('network_cards'); const mail = run('ni_reports');
  if (cards.length || mail.length) {
    const m = newest(mail, 'last_wrote_at');
    /* The last PAYMENT, not the last read: every run reads the sheet whole,
       so "money up to" said just now even over a sheet nobody had added a day
       to (the review of 2026-12-25). */
    add({ what: 'Card machines', trips: null, from: 'The sheet and the bank’s emails', to: c.cards?.to_day || null, day: true,
      means: !mail.length ? 'No bank email has been read' : m ? `Last bank email read ${dtStr(m)}` : 'No bank email has brought a payment yet' });
  }
  if (!rows.length) { host.append(note('No channel has a booking or an amount on record yet.')); return; }
  const cell = (v, day) => (v ? (day ? dateStr(v) : dtStr(v)) : '—');
  host.append(tableFrom(rows, [
    { label: 'Channel', key: 'what', render: (r) => `<b>${esc(r.what)}</b>` },
    { label: 'Bookings up to', key: 'trips', render: (r) => cell(r.trips) },
    { label: 'Money comes from', key: 'from' },
    { label: 'Money up to', key: 'to', render: (r) => cell(r.to, r.day) },
    { label: 'What it means', key: 'means', render: (r) => `<span class="wrap">${esc(r.means)}</span>` },
  ], { cards: true }));
}

/* ── one row per source; its runs open underneath ──────────────────────────
   68 rows of source × fleet × kind of run, in three spellings of one status
   ("ok", "PARTIAL", "ERROR"), is a log. The question is which SOURCE is in
   trouble, so a source is one row wearing its worst state, and the log is one
   press away for whoever is fixing it. */
function sourceTable(host, status, states) {
  host.innerHTML = '';
  if (!states.length) { host.append(note('No collector run is on record.')); return; }
  const wrap = tableFrom(states, [
    { label: 'Source', key: 'label', render: (r) => `<button type="button" class="lnk src-open" aria-expanded="false" data-src="${esc(r.source)}"`
      + ` title="show its ${esc(countOf(r.runs.length, 'run'))}">${esc(r.label)}</button>` },
    { label: 'State', key: 'state', render: (r) => stateChip(r.state) },
    { label: 'Newest data', key: 'lastData', render: (r) => (r.lastData
      ? `${dtStr(r.lastData)}${r.ageH >= 48 && r.state !== 'hand' ? ` <span class="dim">${agoWords(r.ageH)} ago</span>` : ''}`
      : '<span class="ent-off" title="no run of it on record has stored anything">none yet</span>') },
    { label: 'Last tried', key: 'lastTry', render: (r) => dtStr(r.lastTry) },
    { label: 'What is wrong', key: '_i', render: (r) => (r.issues.length
      ? `<span class="wrap" title="${esc(r.issues.map((i) => i.raw).join(' · ').slice(0, 600))}">${esc(issueText(r))}</span>`
      : r.state === 'hand' ? `<span class="wrap" title="${esc(r.hand || '')}">Nothing schedules it${
        r.covers ? `: the last import covers days up to ${dateStr(r.covers)}` : ''}</span>` : '<span class="dim">nothing</span>') },
  ], { sortable: true, sortId: 'srcstate', cards: true });
  host.append(wrap);
  /* Delegated: a sort redraws the rows, and an open one closes with them. */
  host.addEventListener('click', (e) => {
    const b = e.target.closest?.('.src-open');
    if (!b) return;
    const tr = b.closest('tr'); const under = tr.nextElementSibling;
    if (under?.classList.contains('src-under')) { under.remove(); b.setAttribute('aria-expanded', 'false'); return; }
    const s = states.find((x) => x.source === b.dataset.src);
    if (!s) return;
    const row = el('tr', 'src-under'); const td = el('td'); td.colSpan = tr.children.length;
    td.append(runTable(s.runs)); row.append(td); tr.after(row);
    b.setAttribute('aria-expanded', 'true');
  });
  const old = retiredRuns(status);
  if (old.length) {
    /* Named, not dropped: a run that stopped being made is a fact somebody may
       want to check, and it is not a source that stopped. */
    const by = new Map();
    old.forEach((r) => { const k = `${sourceLabel(r.source)}, ${runName(r.mode).toLowerCase()}`;
      by.set(k, [by.get(k), r.finished_at].filter(Boolean).sort().pop()); });
    host.append(el('p', 'cap', `No longer run, so not counted: ${[...by.entries()].map(([k, at]) => `${esc(k)} (last ${esc(dateStr(at))})`).join('; ')}.`));
  }
}
function runTable(runs) {
  return tableFrom(runs, [
    { label: 'Run', key: 'mode', render: (r) => esc(runName(r.mode)) },
    { label: 'Fleet', key: 'fleet_id', render: (r) => (r.fleet_id ? esc(sourceLabel(r.fleet_id)) : '<span class="dim">both</span>') },
    { label: 'Result', key: 'status', render: runChip },
    { label: 'Rows stored', key: 'rows_written', num: true, render: (r) => fmt(r.rows_written) },
    { label: 'Date ranges', key: 'chunks_total', num: true, render: (r) => (r.chunks_total == null ? '—'
      : `${fmt(r.chunks_total - (r.chunks_failed || 0))} of ${fmt(r.chunks_total)}`) },
    { label: 'Finished', key: 'finished_at', render: (r) => dtStr(r.finished_at) },
    { label: 'What came back', key: 'error', render: (r) => {
      const p = plainError(r.error);
      if (p) return `<span class="wrap">${esc(p.text)}<br><code class="dim">${esc(p.raw.slice(0, 220))}${p.raw.length > 220 ? '…' : ''}</code></span>`;
      if (r.chunks_failed) return `<span class="wrap">${countOf(r.chunks_failed, 'date range')} refused: ${esc(whyLost(r.failed_windows?.[0], r))}</span>`;
      return '<span class="dim">everything</span>';
    } },
  ], { compact: true });
}

/* ── what is held of each data set ─────────────────────────────────────────
   A row count between two dates says nothing about the days in between, and a
   count that stops at the newest row says nothing about the days since
   (api/coverage_gaps.js: CABMAN read "113 of 113, missing none" a fortnight
   after its last position). So every daily set is counted to yesterday. */
function held(host, coverage, cal) {
  host.innerHTML = '';
  const rows = heldRows(coverage, cal);
  if (!rows.length) { host.append(note('Nothing has been stored yet.')); return; }
  const priced = rows.filter((r) => r.value != null);
  host.append(tableFrom(rows, [
    { label: 'Dataset', key: 'what' },
    { label: 'Rows', key: 'n', num: true, render: (r) => fmt(r.n) },
    ...(priced.length ? [{ label: 'Value', key: 'value', num: true,
      render: (r) => (r.value == null ? '<span class="ent-off" title="this data set carries no money">—</span>' : money(r.value)) }] : []),
    { label: 'From', key: 'from', render: (r) => dateStr(r.from) },
    /* A payout week runs to the following Sunday, so the store can hold days
       that have not happened; they are named, not printed as the latest. */
    { label: 'Latest', key: 'to', render: (r) => (!r.to ? '—' : (r.day ? dateStr(r.to) : dtStr(r.to))
      + (r.accrual_days ? `<span class="dim" title="a payout week still open: the money is building up, not collected"> + ${
        fmt(r.accrual_days)} accrued to ${esc(dateStr(r.accrual_to))}</span>` : '')) },
    { label: 'Days with data', key: '_d', render: (r) => (!r.cal ? '—' : r.cal.event_driven ? fmt(r.cal.days_with_data)
      : `${fmt(r.cal.days_with_data)} of ${fmt(r.cal.days_with_data + missingDays(r.cal))}`) },
    { label: 'Missing', key: '_m', num: true, sortValue: (r) => missingDays(r.cal), render: (r) => (!r.cal ? '—'
      : r.cal.event_driven ? '<span class="ent-off" title="entries arrive when money moves: a day with none is a quiet day">not a daily feed</span>'
        : !missingDays(r.cal) ? 'none'
          : r.src ? `<a class="lnk" href="${href('coverage', null, null, { days: 365, at: `src-${r.src}` })}">${countOf(missingDays(r.cal), 'day')}</a>`
            : countOf(missingDays(r.cal), 'day')) },
    { label: 'Longest gap', key: '_g', render: (r) => {
      const g = r.cal?.event_driven ? null : biggestGap(r.cal);
      return g ? `${dateStr(g.from)} → ${dateStr(g.to)} <small class="dim">${countOf(g.days, 'day')}${g.open ? ', still open' : ''}</small>` : '—';
    } },
  ], { sortable: true, sortId: 'covrows', cards: true,
    foot: { label: 'All records', n: fmt(rows.reduce((a, r) => a + (+r.n || 0), 0)) } }));
  if (priced.length && priced.length < rows.length) {
    host.append(el('p', 'cap', `Only ${andList(priced.map((r) => esc(r.what)))} ${priced.length === 1 ? 'carries' : 'carry'} an amount.`));
  }
  const holed = rows.filter((r) => missingDays(r.cal));
  if (holed.length) {
    const h = el('p', 'note');
    h.innerHTML = `<a class="lnk" href="${href('coverage', null, null, { days: 365 })}">Missing days</a> draws each one, day by day.`;
    host.append(h);
  }
}

function charts(after, states, coverage) {
  const g = el('div', 'grid g2'); after.after(g);
  const a = panel('How old the newest data is', 'Hours since each source last stored something', 'src-age');
  const b = panel('Rows on record, by source', 'All records of every kind, not trips alone', 'src-rows');
  g.append(a.panel, b.panel);
  /* The newest DATA, with the last attempt beside it: "0 h" for a feed that is
     refused every five minutes was the age of the refusal. */
  const ages = states.filter((s) => s.lastData && s.state !== 'hand').map((s) => ({ label: s.label, n: Math.round(s.ageH * 10) / 10, state: s.state, tried: s.lastTry }))
    .sort((x, y) => y.n - x.n);
  const a1 = el('div'); a.body.append(a1);
  if (ages.length) {
    hbars(a1, ages, { signed: false, colorFor: () => '--mk-fill', valueFmt: (v) => (v < 48 ? `${fmt(v, 1)} h` : countOf(Math.floor(v / 24), 'day')) });
    /* hbars prints a zero as a bare count: "0" stood under "0.7 h". */
    [...a1.querySelectorAll('.hb')].forEach((row, i) => { const v = row.querySelector('.v'); if (v && ages[i]?.n === 0) v.textContent = 'just now'; });
    /* On one axis an import from August flattened every live feed to nothing. */
    const byHand = states.filter((s) => s.lastData && s.state === 'hand');
    if (byHand.length) a.body.append(el('p', 'cap', `Not drawn, because it is imported by hand: ${esc(andList(byHand.map((s) => `${s.label}, last ${dateStr(s.lastData)}`)))}.`));
    const never = states.filter((s) => !s.lastData);
    if (never.length) a.body.append(el('p', 'cap', `Nothing stored on record yet: ${andList(never.map((s) => esc(s.label)))}.`));
  } else a1.append(note('No source has stored anything yet.'));
  const rows = heldRows(coverage, null).map((r) => ({ label: r.what, n: +r.n || 0 })).filter((r) => r.n > 0).sort((x, y) => y.n - x.n);
  const b1 = el('div'); b.body.append(b1);
  if (rows.length) hbars(b1, rows.slice(0, 14), { signed: false, colorFor: () => '--mk-fill' });
  else b1.append(note('The record holds no rows yet.'));
}

/* ── the date ranges a provider refused ────────────────────────────────────
   One row is one REQUEST. The same days are asked for again by every kind of
   run, so the rows are not a count of missing days — that is Missing days'
   figure, and this panel links to it. */
const canFetch = (h) => (h.never
  ? '<span class="pill" title="the provider does not serve dates this old: no re-run brings them back">No, too old</span>'
  : h.early ? '<span class="ent-off" title="the range runs past the moment the run finished: those days had not happened yet">Not due yet</span>'
    : pill('Yes, by a re-run'));
function refused(root, status, debt) {
  const p = panel('Date ranges refused', 'What the provider said to each request, in plain words', 'src-why'); root.append(p.panel);
  const day = (v) => String(v || '').slice(0, 10);
  const holes = liveRuns(status).flatMap((r) => (r.failed_windows || []).map((w) => {
    const never = /outside retention/i.test(String(w.error || '')) || refusedAsTooOld(w, r);
    return { source: r.source, mode: r.mode, fleet: r.fleet_id, ...w, why: whyLost(w, r), never,
      early: !never && r.finished_at && day(w.to) > day(r.finished_at) };
  }));
  if (!holes.length) { p.body.append(note('No date range was refused on the last run of any source.')); return; }
  const tot = [
    ['Can be fetched by a re-run', holes.filter((h) => !h.never && !h.early).length, debt.days],
    ['Too old: the provider no longer serves them', debt.unservable, debt.unservableDays],
    ...(debt.invented ? [['Not due yet when they were asked for', debt.invented, null]] : []),
  ];
  p.body.append(tableFrom(tot.map(([what, n, days]) => ({ what, n, days })), [
    { label: 'Refused ranges', key: 'what' }, { label: 'Requests', key: 'n', num: true, render: (r) => fmt(r.n) },
    { label: 'Different days', key: 'days', num: true, render: (r) => (r.days == null ? '—' : fmt(r.days)) }],
  { compact: true, foot: { label: 'All', n: fmt(holes.length) } }));
  if (debt.days) {
    const parts = [debt.coreDays ? `${countOf(debt.coreDays, 'day')} of trips or money` : 'none of them trips or money',
      debt.otherDays ? `${countOf(debt.otherDays, 'day')} of other data` : null].filter(Boolean).join(', ');
    const t = el('p', 'note');
    t.innerHTML = `Refused when asked for: ${esc(parts)}. Some may already be held from another run. ${debt.coreDays
      ? `<a class="lnk" href="${href('settings')}">Re-collect from Settings</a>` : 'No figure on a money page depends on them'}.`;
    p.body.append(t);
  }
  const g = el('div', 'grid g2'); p.body.append(g);
  const a = el('div'); const b = el('div'); g.append(a, b);
  a.append(el('h4', 'sub', 'By what the provider said'));
  const count = (k) => { const m = new Map(); holes.forEach((h) => m.set(k(h), (m.get(k(h)) || 0) + 1)); return [...m.entries()].sort((x, y) => y[1] - x[1]); };
  const a1 = el('div'); a.append(a1);
  hbars(a1, count((h) => h.why).map(([label, n]) => ({ label, n })), { signed: false, color: '--mk-fill' });
  if (holes.some((h) => h.why === WHY[2][0])) {
    a.append(el('p', 'cap', `A refused login is fixed in <a class="lnk" href="${href('settings')}">Settings</a>.`));
  }
  b.append(el('h4', 'sub', 'By source'));
  const provs = count((h) => h.source);
  const b1 = el('div'); b.append(b1);
  hbars(b1, provs.map(([src, n]) => ({ label: sourceLabel(src), n, src })), { signed: false, colorFor: (x) => sourceToken(x.src) || '--mk-fill' });
  const w = el('div'); w.dataset.panel = 'src-when'; p.body.append(w);
  w.append(el('h4', 'sub', 'By the month the range starts in'));
  const months = [...new Set(holes.map((h) => String(h.from).slice(0, 7)))].sort();
  const at = provs.map(([src]) => months.map((m) => holes.filter((h) => h.source === src && String(h.from).slice(0, 7) === m).length));
  /* A whole multiple of THREE: the axis is four marks with three steps between
     them (charts.js yTicks). A multiple of four put the marks at 0, 1.33, 2.67
     and 4 and printed them as 0, 1, 3 and 4, so one refused request ended below
     the line marked 1. */
  const top = 3 * Math.ceil(Math.max(1, ...at.flat()) / 3);
  const gg = el('div', 'grid g3'); w.append(gg);
  provs.forEach(([src, n], i) => {
    const box = el('div'); gg.append(box);
    box.append(el('p', 'cap', `<b>${esc(sourceLabel(src))}</b> · ${fmt(n)}`));
    const c = el('div'); box.append(c);
    barChart(c, months.map((m, j) => ({ m: `${MONTH_SHORT[+m.slice(5, 7) - 1]} ${m.slice(0, 4)}`, n: at[i][j] })),
      { x: 'm', y: 'n', label: 'refused requests', color: sourceToken(src) || '--mk-fill', max: top });
  });
  const t = el('div'); p.body.append(t);
  foldRows(t, tableFrom(holes, [
    { label: 'Source', key: 'source', render: (r) => esc(sourceLabel(r.source)) },
    { label: 'Fleet', key: 'fleet', absent: 'these runs cover the whole account rather than one fleet', render: (r) => (r.fleet ? esc(sourceLabel(r.fleet)) : '—') },
    { label: 'Can it be fetched?', key: 'never', render: canFetch },
    { label: 'Run', key: 'mode', render: (r) => esc(runName(r.mode)) },
    { label: 'From', key: 'from', render: (r) => dateStr(r.from) },
    { label: 'To', key: 'to', render: (r) => dateStr(r.to) },
    { label: 'Why', key: 'why', render: (h) => `<span class="wrap" title="${esc(String(h.error))}">${esc(h.why.replace(/^./, (x) => x.toUpperCase()))}</span>` },
  ], { sortable: true, sortId: 'holes', cards: true }), { shown: 10, total: holes.length, noun: 'request', key: 'src-holes' });
}

/* ── the engineering tables, behind a button ───────────────────────────────
   How the pages are built and what a raw record looks like: nothing here
   changes what a manager does, and the last one is the heaviest read on the
   page, so none of it is fetched until somebody asks. */
function engineering(root, coverage, gen) {
  const p = panel('For the administrator', 'Summary tables, coordinates and the raw fields each source sends', 'src-admin');
  root.append(p.panel);
  const b = el('button', 'btn sec', 'Show the engineering tables'); b.type = 'button'; b.setAttribute('aria-expanded', 'false');
  const host = el('div'); host.hidden = true;
  const row = el('div', 'btnrow'); row.append(b); p.body.append(row, host);
  let drawn = false;
  b.onclick = () => {
    host.hidden = !host.hidden;
    b.setAttribute('aria-expanded', String(!host.hidden));
    b.textContent = host.hidden ? 'Show the engineering tables' : 'Hide the engineering tables';
    if (!drawn) { drawn = true; summaries(host, gen); coordinates(host, coverage); rawFields(host, gen); }
  };
}
/* Four pages read tables rebuilt after every collection instead of counting
   the whole history on each visit. Their age is shown because a stale figure
   served instantly looks exactly like a fresh one. */
const SUMMARY_NAME = { cash_fare_day: 'Cash fares by day', coverage_day: 'Rows by day', driver_day: 'Drivers by day',
  driver_first_online: 'First time online', driver_lifetime: 'Drivers, whole record', driver_online_hour: 'Online Hours',
  driver_payout_day: 'Statements by day', driver_statement_day: 'Statement money by day', money_event: 'Money movements',
  rollup_day: 'Trips by day', rollup_month: 'Trips by month', rollup_week: 'Trips by week', rollup_person_month: 'Drivers by month',
  vehicle_driver_day: 'Cars and drivers by day' };
async function summaries(host, gen) {
  host.append(el('h4', 'sub', 'Summary tables (internal)'));
  const box = el('div'); host.append(box); loading(box);
  const [rollups, cache] = await Promise.all([api('/api/rollups').catch(() => null), api('/api/cache-stats').catch(() => null)]);
  if (!alive(gen)) return;
  box.innerHTML = '';
  if (!rollups?.length) {
    box.append(note(rollups ? 'No summary has been built yet: the pages that read them count the trips directly, correctly but slowly.'
      : 'The list of summary tables did not load.'));
  } else {
    box.append(tableFrom(rollups, [
      { label: 'Table', key: 'name', render: (r) => `<span title="${esc(r.name)}">${esc(SUMMARY_NAME[r.name] || String(r.name).replace(/^rollup_/, '').replace(/_/g, ' '))}</span>` },
      { label: 'State', key: 'status', render: (r) => (r.status === 'ok' ? '<span class="dim">OK</span>' : pill('Failed', 'bad', r.error || null)) },
      { label: 'Age', key: 'age_min', num: true, render: (r) => (r.age_min == null ? '—'
        : r.age_min < 60 ? `${fmt(r.age_min)} min ago` : `${fmt(Math.round(r.age_min / 60))} h ago`) },
      { label: 'Rows', key: 'rows_written', num: true },
      { label: 'Took', key: 'duration_ms', num: true, render: (r) => (r.duration_ms == null ? '—' : `${fmt(Math.round(r.duration_ms / 100) / 10, 1)} s`) },
      { label: 'Covers', key: 'covers_from', render: (r) => (r.covers_from ? `${dateStr(r.covers_from)} → ${dateStr(r.covers_to)}`
        + (r.covers_days != null ? `<span class="dim"> · ${countOf(r.covers_days, 'day')}</span>` : '') : '—') },
    ], { compact: true, sortable: true, sortId: 'rollups' }));
    const stale = rollups.filter((r) => r.age_min != null && r.age_min > 45);
    if (stale.length) box.append(note(`${countOf(stale.length, 'table')} not rebuilt in over 45 minutes; the schedule is every 15.`, 'warn'));
  }
  if (cache) {
    const served = cache.hit + (cache.stale || 0); const total = served + cache.miss;
    box.append(tableFrom([
      { k: 'Page requests answered from memory', v: `${fmt(served)} of ${fmt(total)}${total ? ` (${pct(Math.round((served / total) * 100))})` : ''}` },
      { k: 'Of those, from the collection before', v: fmt(cache.stale || 0) },
      { k: 'Live requests, never answered from memory', v: fmt(cache.skip || 0) },
      { k: 'Answers held', v: `${fmt(cache.entries)}${cache.bytes != null ? `, ${fmt(Math.round(cache.bytes / 1048576))} of ${fmt(Math.round(cache.bytes_cap / 1048576))} MB` : ''}` },
    ], [{ label: 'Memory', key: 'k' }, { label: 'Now', key: 'v', num: true }], { compact: true }));
  }
}
/* Which feeds carry a coordinate: the demand map reads areas out of address
   text, and only these feeds could be placed on it exactly. */
function coordinates(host, coverage) {
  const geo = (Array.isArray(coverage?.geo) ? coverage.geo : []).filter((g) => g.n > 0);
  if (!geo.length) return;
  host.append(el('h4', 'sub', 'Coordinates on the record'));
  const name = (g) => { const [kind, src] = g.dataset.split(':'); return `${sourceLabel(src)} ${kind === 'timeline' ? 'driver states' : 'trips'}`; };
  host.append(tableFrom(geo, [
    { label: 'Feed', key: 'dataset', render: (g) => esc(name(g)) },
    { label: 'Rows', key: 'n', num: true, render: (r) => fmt(r.n) },
    { label: 'With a start coordinate', key: 'pickup_pct', num: true, render: (r) => `${r.pickup_pct}%<span class="dim"> ${fmt(r.with_pickup)}</span>` },
    { label: 'With an end coordinate', key: 'dropoff_pct', num: true, render: (r) => `${r.dropoff_pct}%<span class="dim"> ${fmt(r.with_dropoff)}</span>` },
  ], { sortable: true, sortId: 'geocov' }));
  /* Each source once: driver states and trips both name Uber. */
  const none = [...new Set(geo.filter((g) => g.pickup_pct === 0).map((g) => sourceLabel(g.dataset.split(':')[1] || g.dataset)))];
  host.append(el('p', 'cap', none.length
    ? `${esc(andList(none))} ${none.length === 1 ? 'sends' : 'send'} addresses as text, with no coordinate.` : 'Every feed carries a coordinate.'));
}
/* What a provider's own record holds. Examples only where the field is a
   short list of kinds: field_words.js, the rule Provider fields uses too. */
function rawFields(host, gen) {
  host.append(el('h4', 'sub', 'What each source actually sends'));
  const bar = el('div', 'toolbar');
  bar.innerHTML = `<select id="rawSrc" class="btn" aria-label="source">
      <option value="uber">Uber trips</option><option value="fms">FMS trips</option>
      <option value="hotel">Hotel trips</option><option value="yango">Yango trips</option>
      <option value="bolt">Bolt trips</option><option value="">All platforms</option>
    </select>
    <label class="cap" for="rawWin">over</label>
    <select id="rawWin" class="btn">
      <option value="30">the last 30 days</option>
      <option value="90">the last 90 days</option>
      <option value="365" selected>the last 12 months</option>
      <option value="0">the whole record</option>
    </select>`;
  const box = el('div'); host.append(bar, box);
  const draw = async () => {
    const platform = bar.querySelector('#rawSrc').value; const days = +bar.querySelector('#rawWin').value;
    loading(box, 'Reading the field inventory — this one is a scan over every stored record '
      + 'in the window, so it is the slowest panel here.');
    const to = dubaiDay(); const from = days ? dubaiDay(new Date(Date.now() - (days - 1) * 864e5)) : '2000-01-01';
    try {
      const d = await api(`/api/schema/raw-fields?${new URLSearchParams({ from, to, ...(platform ? { platform } : {}) })}`);
      if (!alive(gen)) return;
      box.innerHTML = '';
      const who = platform ? sourceLabel(platform) : 'any platform';
      if (!d.fields?.length) {
        box.append(note(`No stored record from ${who} between ${dateStr(from)} and ${dateStr(to)}. Try a longer period.`));
        return;
      }
      box.append(tableFrom(d.fields, [
        { label: 'Field', key: 'key' },
        { label: 'Filled', key: 'fill_pct', num: true, render: (r) => pct(r.fill_pct) },
        { label: 'Different values', key: 'distinct_values', num: true, render: (r) => fmt(r.distinct_values) },
        { label: 'Kept', key: 'already_a_column', render: (r) => (r.already_a_column ? pill('Stored', null) : pill('Raw record only', null)) },
        ...(d.fields.some((f) => f.mapped_to) ? [{ label: 'Stored as', key: 'mapped_to',
          render: (r) => (r.mapped_to ? `<code>${esc(String(r.mapped_to))}</code>` : '<span class="ent-off">not stored</span>') }] : []),
        { label: 'Examples', key: '_e', render: (r) => (personalField(r.key) || +r.distinct_values > 60
          ? '<span class="ent-off" title="a name, a number or an id: one person’s or one trip’s, so no example is shown">not shown</span>'
          : esc((r.examples || []).slice(0, 3).join(' · '))) },
      ], { sortable: true, sortId: 'rawf' }));
      const unkept = d.fields.filter((f) => !f.already_a_column).length;
      box.append(el('p', 'cap', `${fmt(d.rows_with_raw)} stored records between ${dateStr(from)} and ${dateStr(to)}, ${fmt(d.sampled)} sampled. `
        + `${fmt(unkept)} of ${fmt(d.fields.length)} fields are in the raw record only. Fields are matched by name, so one stored under `
        + 'another name can be listed here and already be kept.'));
    } catch (e) {
      if (!alive(gen)) return;
      box.innerHTML = ''; box.append(note(`Could not read the field inventory: ${e.message}`));
    }
  };
  bar.querySelector('#rawSrc').onchange = draw; bar.querySelector('#rawWin').onchange = draw;
  draw();
}

function absence(root, status, debt) {
  const h = el('div'); root.append(h);
  absenceBand(h, [
    { label: 'What a provider holds and never sent', fig: null, none: 'Not reported',
      why: 'No provider says how many rows it holds; only Uber can be checked.' },
    { label: 'Days no provider will serve again', hl: !!debt.unservableDays, fig: debt.unservableDays ? countOf(debt.unservableDays, 'day') : null, none: 'None',
      why: debt.unservableDays ? `Refused as too old, ${dayStr(debt.unservableFrom)} to ${dayStr(debt.unservableTo)}. Some were collected before they expired.`
        : 'No refused range is too old for its provider.' },
    { label: 'Why a provider refused', fig: null, none: 'Its own words',
      why: 'Each reason is read from the provider’s own sentence; none sends a code to count.' },
  ]);
  pageFoot({ colophon: ['collector runs and the whole record', countOf(liveRuns(status).length, 'run')] }, root);
}
