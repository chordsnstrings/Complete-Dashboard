/* #analyst, Automated findings: what the nightly check found in the bookings,
   and which of it is worth acting on.
   ──────────────────────────────────────────────────────────────────────────
   Each night a model proposes patterns. The database measures each one against
   the rest of the fleet and decides: confirmed, rejected, true but too small,
   or not measurable. All four are here, because a page that only shows what
   the model got right teaches nobody how much to trust it.

   Rebuilt 2026-12-25 to the approved mockup (the audit, Analyst 0 to 9). What
   was measured on production that day:

   1. 336 CHECKS ARE 28 FINDINGS. "228 judgements survived the check" was the
      same claims made again every night. A finding is counted once, under its
      latest check, in every tile; how many nights confirmed it is a column.
   2. FOUR OF THE CONFIRMED ONES COMPARED TRIPS WITH TRACKER JOURNEYS. Half of
      "the rest of the fleet" behind every distance was GPS tracker journeys
      of 11 km, so "Uber trips are longer than the rest" was confirmed eleven
      times and is not so among bookings. Those stand apart, with the reason,
      until a new check measures them on bookings (sql/schema_v153.sql).
   3. GOOD AND BAD IN ONE LIST. Bolt's cancellations "+452.9%" stood beside
      Uber's completions "+23.1%". Problems and strengths are two tables, with
      both rates and the difference in points or AED. A longer trip is
      neither, and has its own.
   4. THE MODEL'S ADVICE READ AS OURS. Only the number is checked. Advice is
      under "Suggested by the model, not checked", and who took it up is
      recorded for signed-in people, by the same means as #insights
      (findingowner.js, api/access/findings.js).

   No filter applies: every check covers the whole fleet (data.js NO_FILTER). */
import { empty, fmt, hbars, barChart } from './charts.js';
import { el, esc, panel, loading, tableFrom, tabBar, note, dtStr, dayStr, countOf, plural, sentence, sourceLabel, swatch, pct, money,
  glance, glanceBand, verdict, bandTiles, absenceBand, pageFoot } from './ui.js';
import { api, href, state, currentGen, alive } from './data.js';
import { dayMonth, dubaiDay } from './tz.js';
import { answer } from './answers.js';
import { who, getJson } from './access.js';
import { MEASURE, NOT_COMPARABLE, bookingsLost, chanceOf, countsOf, findingSentence, findingsWindow, foundLine, gapOf, groupOf, inUnit, sideOf } from './findingwords.js';

export const ANALYST_TABS = [
  { id: 'confirmed', label: 'Confirmed', ic: '✓' },
  { id: 'refuted', label: 'Rejected', ic: '✗' },
  { id: 'immaterial', label: 'True but too small', ic: '·' },
  { id: 'unsupported', label: 'Could not be checked', ic: '?' },
  { id: 'rules', label: 'How this is checked', ic: '❑' },
];
const DASH = '\u2014';
const keep = (n) => { n.dataset.fx = 'keep'; return n; };
const cap = (words) => keep(el('p', 'cap', esc(words)));
const off = (why, words = DASH) => `<span class="ent-off" title="${esc(why)}">${esc(words)}</span>`;
const D = (v) => dayMonth(v);

/* Ask for a check now.
   ─────────────────────────────────────────────────────────────────────────
   The check runs on the collector's nightly schedule, which is the right
   default and the wrong loop to debug in. The endpoint queues one job and
   refuses a second while one is in flight, so the button cannot be leaned on.
   No credential: see the note on POST /api/analyst/run. */
function runButton() {
  const wrap = el('div', 'toolbar');
  const b = el('button', 'btn', 'Run a check now');
  const said = el('span', 'cap');
  b.onclick = async () => {
    b.disabled = true; said.textContent = 'Asking…';
    try {
      const j = await api('/api/analyst/run', { method: 'POST', body: '{}' });
      said.textContent = j?.ok ? 'Queued. A check takes about a minute; reload the page to see it.' : (j?.detail || 'The check could not be queued.');
      /* Left disabled where a retry is the wrong move: a 409 means a check is
         already in flight, and pressing again queues nothing twice. */
      if (!j?.ok && !j?.already) b.disabled = false;
    } catch (e) { said.textContent = 'The server could not be reached.'; b.disabled = false; }
  };
  wrap.append(b, said);
  return wrap;
}

/* Three different nothings, each said: the last check could not reach the
   model; no model is set up, so none can run; a check ran and nothing of this
   kind came out of it. "Has not run yet" is a delay somebody waits out, and
   production once sat in the first while the page said the third. */
function emptyStates(host, d, tab) {
  const links = (words) => { const p = el('p', 'cap'); p.innerHTML = words; host.append(keep(p)); };
  if (d.last_pass && d.last_pass.outcome === 'failed') {
    host.append(note(`The last check, ${dtStr(d.last_pass.finished_at)}, could not reach the model: ${d.last_pass.error || 'no reason was recorded'}. `
      + 'Nothing new appears until that is fixed.', 'warn'));
    links(`<a class="lnk" href="${href('sources')}">Collection health</a> shows what the collector can reach. `
      + `<a class="lnk" href="${href('insights')}">Needs action</a> holds the findings of fixed rules, which need no model.`);
    return;
  }
  const n = countsOf(d) || {};
  if (d.configured === false || d.last_pass?.outcome === 'no_model'
    || (!d.runs && !d.last_pass && !d.model && !(n.confirmed || n.refuted || n.immaterial || n.unsupported))) {
    host.append(note('No model is set up for these checks, so none can run. This page stays empty until one is.', 'warn'));
    links(`The key is set on the server. <a class="lnk" href="${href('settings')}">Settings</a> lists what the collector holds. `
      + `<a class="lnk" href="${href('insights')}">Needs action</a> holds the findings of fixed rules, which need no model.`);
    return;
  }
  const NONE = { confirmed: 'No finding is confirmed at its latest check.', refuted: 'The data rejected none of the model\u2019s claims in the last 30 nights.',
    immaterial: 'No finding was true but too small in the last 30 nights.', unsupported: 'Every claim the model made in the last 30 nights could be checked.' };
  /* Kept open: a plain note is folded behind "1 note", and this one IS the tab. */
  host.append(keep(note(d.runs ? NONE[tab] : 'No check has run in the last 30 nights.')));
  if (d.last_pass) {
    host.append(cap(`Last check ${dtStr(d.last_pass.finished_at)}: ${countOf(d.last_pass.proposed, 'claim')} made, ${fmt(d.last_pass.confirmed)} confirmed`
      + `${d.last_pass.dropped ? `, ${fmt(d.last_pass.dropped)} not usable` : ''}.`));
  }
  if (!d.runs) host.append(runButton());
}

/* The key a finding is taken and closed under (api/access/findings.js). */
const ownerKey = (f) => ({ code: `analyst:${f.metric}:${f.direction}`, entity_type: String(f.dimension ?? ''), entity_id: String(f.segment ?? '') });
const sameKey = (o, f) => { const k = ownerKey(f); return o.code === k.code && o.entity_type === k.entity_type && o.entity_id === k.entity_id; };

/* One finding in full, folded: what the model said, why, how sure, on how many
   nights, and the identifiers an audit asks for. */
function detailOf(f) {
  const box = el('details', 'fold an-one');
  box.dataset.id = f.id;
  const u = (v) => inUnit(f, v) ?? 'not measured';
  /* A rejected claim read on its own must not read as true. */
  box.append(el('summary', null, esc(`${{ refuted: 'Claimed, and wrong: ', unsupported: 'Claimed, not checked: ' }[f.verdict] || ''}${findingSentence(f)}`)));
  const rows = [
    ['The model\u2019s words', f.claim],
    ['Measured over', `${dayStr(f.window_start)} to ${dayStr(f.window_end)}`],
    ['This group', `${u(f.measured_value)} over ${countOf(f.segment_n, 'booking')}`],
    ['Rest of the fleet', `${u(f.baseline_value)} over ${countOf(f.baseline_n, f.not_comparable === 'tracker_in_rest' ? 'booking and tracker journey' : 'booking', f.not_comparable === 'tracker_in_rest' ? 'bookings and tracker journeys' : 'bookings')}`],
    ['Could this be chance?', chanceOf(f.p_value)],
    f.nights_confirmed ? [`Confirmed on ${countOf(f.nights_confirmed, 'night')}`, f.nights_confirmed > 1
      ? `${D(f.first_confirmed)} to ${D(f.last_confirmed)}, between ${u(f.measured_min)} and ${u(f.measured_max)}` : D(f.last_confirmed)] : null,
    f.claimed_value != null && f.measured_value != null && Math.abs(f.claimed_value - f.measured_value) > 1
      ? ['What the model expected', `${u(f.claimed_value)}; measured ${u(f.measured_value)}`] : null,
    f.why ? ['Why the model raised it', f.why] : null,
    f.action && f.verdict === 'confirmed' ? ['Suggested by the model, not checked', f.action] : null,
    ['For an audit', [`check of ${dtStr(f.created_at)}`, f.run_id, f.model, f.p_value != null ? `p ${Number(f.p_value) < 0.001 ? '< 0.001' : `= ${Number(f.p_value).toFixed(3)}`}, two-sided` : null].filter(Boolean).join(' · ')],
  ].filter(Boolean);
  const dl = el('dl', 'acx-dl');
  rows.forEach(([k, v]) => dl.append(el('dt', null, esc(k)), el('dd', null, esc(v))));
  box.append(dl);
  /* Who took it up: the #insights panel, asked for when the finding opens. */
  if (f.verdict === 'confirmed' && !f.not_comparable) {
    const slot = el('div'); box.append(slot);
    box.addEventListener('toggle', () => {
      if (!box.open || slot.childElementCount) return;
      import('./findingowner.js').then((m) => slot.replaceChildren(m.ownerPanel(ownerKey(f)))).catch(() => {});
    });
  }
  return box;
}

const COL = {
  finding: { label: 'Finding', key: '_s', render: (f) => `<button type="button" class="an-open" data-id="${esc(f.id)}">${esc(findingSentence(f))}</button>` },
  group: { label: 'This group', key: 'measured_value', num: true, render: (f) => inUnit(f, f.measured_value) ?? off('the group has no figure for this measure') },
  rest: { label: 'Rest of the fleet', key: 'baseline_value', num: true, render: (f) => inUnit(f, f.baseline_value) ?? off('the rest has no figure for this measure') },
  gap: { label: 'Difference', key: 'effect', num: true, render: (f) => { const g = gapOf(f); return g == null ? off('one side was not measured') : g; } },
  n: { label: 'Bookings in the group', key: 'segment_n', num: true, render: (f) => fmt(f.segment_n) },
};
const checkedCol = (label, field, lastNight) => ({ label, key: field, render: (f) => {
  if (!f[field]) return DASH;
  const day = dubaiDay(new Date(f[field])), old = lastNight ? Math.round((Date.parse(lastNight) - Date.parse(day)) / 864e5) : 0;
  return `<span style="white-space:nowrap">${esc(D(f[field]))}${old > 0 ? ` <span class="dim" title="The model has not raised it again since">${esc(`${countOf(old, 'night')} ago`)}</span>` : ''}</span>`;
} });

export async function renderAnalyst(root) {
  const gen = currentGen();
  const tab = ANALYST_TABS.some((t) => t.id === state.param) ? state.param : 'confirmed';
  root.innerHTML = '';
  root.append(tabBar(ANALYST_TABS, tab, (id) => href('analyst', id === 'confirmed' ? null : id)));
  const host = el('div', 'stack'); root.append(host);
  loading(host);
  const w = new URLSearchParams({ ...findingsWindow(), view: 'claims', verdict: tab === 'rules' ? 'confirmed' : tab });
  const [d, rules, owned] = await Promise.all([
    api(`/api/analyst/findings?${w}`),
    api('/api/analyst/rules').catch(() => null),
    /* Who is on a finding is recorded for signed-in people and shown to them;
       a visitor's page does not ask. */
    who.signedIn && who.kind === 'user' ? getJson('/api/access/findings').catch(() => null) : Promise.resolve(null),
  ]);
  if (!alive(gen)) return;
  host.innerHTML = '';
  const all = d.claims || [];
  let n = countsOf(d) || {};
  answer(root, 'analyst', { ...d, found: foundLine(d), problems: all.filter((f) => f.verdict === 'confirmed' && !f.not_comparable && sideOf(f) === 'problem').length });
  if (tab === 'rules') { howItIsChecked(host, root, d, rules, gen); return; }
  const mixed = all.filter((f) => f.not_comparable), like = all.filter((f) => !f.not_comparable);
  /* Problems first, then the strengths, the widest gap first: the tables' order. */
  const SIDE = { problem: 0, strength: 1, other: 2 };
  const mine = like.filter((f) => f.verdict === tab).sort((a, b) => SIDE[sideOf(a)] - SIDE[sideOf(b)]
    || String(a.unit).localeCompare(String(b.unit)) || Math.abs(b.effect) - Math.abs(a.effect));
  const lastNight = d.last_run ? dubaiDay(new Date(d.last_run)) : null;
  const W = findingsWindow();

  /* ── the first line and the counts, each in distinct findings ─────────── */
  const { vHost, tilesHost } = glanceBand(host, `Nightly checks, ${D(`${W.from}T12:00:00Z`)} to ${D(`${W.to}T12:00:00Z`)}, both fleets, every channel`);
  const ok = like.filter((f) => f.verdict === 'confirmed'), problems = ok.filter((f) => sideOf(f) === 'problem');
  /* The widest gap among the rates: points compare with points. */
  const worst = problems.filter((f) => f.unit === '%').reduce((a, f) => (!a || Math.abs(f.effect) > Math.abs(a.effect) ? f : a), null);
  if (tab === 'confirmed' && all.length) {
    /* The answer line above already says how many (answers.js), so this one
       says which matters most. */
    const sub = [];
    const apart = mixed.filter((f) => f.verdict === 'confirmed').length;
    if (apart) sub.push(`${countOf(apart, 'more claim', 'more claims')} ${apart === 1 ? 'is' : 'are'} not counted: ${apart === 1 ? 'it sets' : 'they set'} bookings beside something that is not a booking.`);
    const v = verdict(vHost, { claim: worst ? `The widest gap: ${groupOf(worst)} ${MEASURE[worst.metric][worst.direction]}, ${inUnit(worst, worst.measured_value)} against ${inUnit(worst, worst.baseline_value)}.`
      : ok.length ? 'None of the confirmed findings is a problem.' : 'No finding is confirmed.', sub: sub.join(' ') || null });
    const s = v.querySelector('.vdct-sub'); if (s) keep(s);
  }
  const acted = owned?.findings ? owned.findings.filter((o) => o.state !== 'open' && ok.some((f) => sameKey(o, f))) : null;
  const T = (id, label, value, sub) => ({ label, value: value == null ? null : fmt(value), hero: id === tab, sub, who: false, to: id === tab || !id ? null : href('analyst', id === 'confirmed' ? null : id) });
  /* No night has run: nought findings would be a result nobody has. */
  const none = !all.length && !(d.nights ?? d.runs);
  if (none) n = {};
  const { tiles } = bandTiles([
    T('confirmed', 'Findings confirmed', n.confirmed, `${fmt(problems.length)} ${plural(problems.length, 'problem')}, over ${countOf(d.nights ?? d.runs, 'night')}`),
    T('refuted', 'Findings rejected', n.refuted, 'the data says otherwise'),
    T('immaterial', 'True but too small to matter', n.immaterial, null),
    T('unsupported', 'Could not be checked', n.unsupported, null),
    { label: 'Findings acted on', value: acted ? fmt(acted.length) : null, sub: acted ? 'taken or closed by a person' : null },
  ], { reasons: { ...(none ? Object.fromEntries(['Findings confirmed', 'Findings rejected', 'True but too small to matter', 'Could not be checked'].map((k) => [k, 'no check has run in these dates'])) : {}), 'Findings acted on': who.signedIn && who.kind === 'user' ? 'who is on a finding is not shown to your role' : 'recorded for signed-in people, and shown to them' } });
  glance(tilesHost, tiles);

  const open = (id) => { const x = host.querySelector(`details[data-id="${CSS.escape(String(id))}"]`); if (x) { x.open = true; x.scrollIntoView({ block: 'center', behavior: 'smooth' }); x.querySelector('summary').focus({ preventScroll: true }); } };
  host.addEventListener('click', (e) => { const b = e.target.closest('.an-open'); if (b) open(b.dataset.id); });
  const list = (title, sub, key, rows, cols, words = []) => {
    const p = panel(title, sub, key); host.append(p.panel);
    p.body.append(tableFrom(rows, cols, { compact: true, cards: true, cardLead: '_s' }));
    words.filter(Boolean).forEach((x) => p.body.append(cap(x)));
  };

  if (!mine.length) emptyStates(host, d, tab);
  else if (tab === 'confirmed') await confirmed(list, mine, lastNight, gen, owned?.findings || null);
  else if (tab === 'refuted') {
    list('Claims the data rejects', 'They stay on this page: how often the model is wrong is worth knowing', 'an-off', mine, [
      { ...COL.finding, label: 'What the model claimed' }, COL.group, COL.rest, COL.gap, COL.n,
      { label: 'The model expected', key: 'claimed_value', num: true, absent: 'the model gave no figure', render: (f) => inUnit(f, f.claimed_value) ?? off('it gave no figure') },
      checkedCol('Last checked', 'created_at', lastNight)]);
  } else if (tab === 'immaterial') {
    const m = rules?.materiality || null;
    const small = (f) => {
      if (!m) return off('the rules did not load');
      const rel = Math.abs(Number(f.effect_pct)), abs = m.minAbsEffect?.[f.unit];
      if (Number(f.segment_n) < m.minSegmentN) return `Under ${fmt(m.minSegmentN)} bookings in the group`;
      if (f.p_value != null && Number(f.p_value) >= m.maxP) return 'The difference could be chance';
      if (abs != null && Math.abs(Number(f.effect)) < abs) return `Under ${f.unit === 'AED' ? money(abs) : f.unit === '%' ? `${fmt(abs)} points` : `${fmt(abs, 1)} ${f.unit}`}`;
      return `${pct(rel, 0)} of the rest; ${pct(m.minRelEffect * 100, 0)} is needed`;
    };
    list('True, but too small to matter', null, 'an-small', mine, [COL.finding, COL.group, COL.rest, COL.gap, COL.n,
      { label: 'Why it is too small', key: '_w', render: small }, checkedCol('Last checked', 'created_at', lastNight),
      { label: 'Confirmed before', key: 'last_confirmed', absent: 'none of these was ever confirmed', render: (f) => (f.last_confirmed ? D(f.last_confirmed) : 'never') }]);
  } else {
    list('Claims that could not be checked', null, 'an-un', mine, [{ ...COL.finding, label: 'What the model claimed' },
      { label: 'Why', key: 'verdict_reason', render: (f) => esc(f.segment_n === 0 || f.segment_n == null ? 'No booking in the group carries this figure' : f.baseline_n === 0 ? 'No other booking carries this figure' : 'The measurement did not run') },
      checkedCol('Last checked', 'created_at', lastNight)]);
  }

  /* ── each finding in full ──────────────────────────────────────────────── */
  if (mine.length) {
    const p = panel('Each finding in full', tab === 'confirmed' ? 'The model\u2019s words, its suggestion, and who is on it' : 'The model\u2019s words, and the check behind them', 'an-cards');
    mine.forEach((f) => p.body.append(detailOf(f)));
    host.append(p.panel);
  }
  const left = mixed.filter((f) => f.verdict === tab);
  if (left.length) {
    const p = panel('Not comparable, so not counted', 'These set bookings beside something that is not a booking', 'an-mixed');
    p.body.append(tableFrom(left, [{ label: 'What the model claimed', key: '_s', render: (f) => esc(findingSentence(f)) }, COL.group, COL.rest,
      { label: 'Why it is left out', key: 'not_comparable', render: (f) => esc(NOT_COMPARABLE[f.not_comparable] || '') }, checkedCol('Last checked', 'created_at', lastNight)],
    { compact: true, cards: true, cardLead: '_s' }));
    host.append(p.panel);
  }

  const absHost = el('div'); host.append(absHost);
  absenceBand(absHost, [
    { label: 'Whether a suggestion is right', fig: null, none: 'Not checked', why: 'The data confirms the number, never the model\u2019s advice.' },
    { label: 'Why a group differs', fig: null, none: 'Not measured', why: 'A check compares two groups. It does not look for the reason.' },
    { label: 'Whether acting on one helped', fig: null, none: 'Not recorded', why: 'Who took a finding is recorded. What changed because of it is not.' },
    { label: 'One fleet on its own', fig: null, none: 'Not checked', why: 'Each check covers Ecosine and Egari together.' },
  ]);
  pageFoot({ colophon: [countOf(all.length, 'finding'), countOf(d.nights ?? d.runs, 'nightly check'), d.last_run ? `last check ${dtStr(d.last_run)}` : null] }, root);
}

/* ── the confirmed tab ─────────────────────────────────────────────────── */
async function confirmed(list, ok, lastNight, gen, owned) {
  const W = findingsWindow(), when = checkedCol('Last confirmed', 'last_confirmed', lastNight);
  const nights = { label: 'Nights confirmed', key: 'nights_confirmed', num: true, render: (f) => fmt(f.nights_confirmed) };
  const by = (side) => ok.filter((f) => sideOf(f) === side);
  const bad = by('problem'), good = by('strength'), rest = by('other');
  if (bad.length) {
    /* What the lost bookings would have brought, at what a booking of the same
       channel brings: /api/kpis answers Gross Revenue over the bookings with a
       fare, the product's own Revenue per Trip. Bolt's for Bolt; the whole
       fleet's for a group that is not one channel. An estimate, and named. */
    const chans = [...new Set(bad.filter((f) => bookingsLost(f) != null).map((f) => (f.dimension === 'platform' ? f.segment : '')))];
    const rate = new Map(await Promise.all(chans.map(async (c) => {
      const k = await api(`/api/kpis?${new URLSearchParams({ ...W, ...(c ? { platform: c } : {}) })}`).catch(() => null);
      return [c, k];
    })));
    if (!alive(gen)) return;
    const perTrip = (f) => { const k = rate.get(f.dimension === 'platform' ? f.segment : ''); return k?.avg_fare == null ? null : Number(k.avg_fare); };
    const stake = (f) => {
      const lost = bookingsLost(f), p = lost == null ? null : perTrip(f);
      if (lost == null) return off(f.metric === 'avg_fare' ? 'the bookings were made; each brought less' : 'no booking is lost by it');
      return p == null ? off('Revenue per Trip is not available, or not shown to your role') : `<span title="${esc(`${fmt(lost)} bookings at ${money(p)} Revenue per Trip`)}">${money(lost * p)}</span>`;
    };
    const twice = new Map();
    bad.filter((f) => bookingsLost(f) != null).forEach((f) => twice.set(groupOf(f), (twice.get(groupOf(f)) || 0) + 1));
    const both = [...twice].filter(([, k]) => k > 1).map(([g]) => g);
    list('Problems confirmed', 'Where a group of bookings does worse than the rest of the fleet', 'an-problems', bad, [COL.finding, COL.group, COL.rest, COL.gap, COL.n,
      { label: 'Bookings lost (est.)', key: '_l', num: true, render: (f) => { const l = bookingsLost(f); return l == null ? off('no booking is lost by it') : fmt(l); } },
      { label: 'Gross Revenue at stake (est.)', key: '_g', num: true, render: stake }, nights, when],
    ['Bookings lost: how many more would have been completed at the rest of the fleet\u2019s rate.',
      'Gross Revenue at stake: those bookings at Revenue per Trip, the channel\u2019s own where the group is a channel.',
      both.length ? `${both.join(' and ')}: cancelled and not completed are nearly the same bookings, so do not add the two rows.` : null]);
  }
  if (good.length) list('Strengths confirmed', 'Where a group of bookings does better than the rest of the fleet', 'an-strengths', good, [COL.finding, COL.group, COL.rest, COL.gap, COL.n, nights, when]);
  if (rest.length) list('Other differences', 'Neither good nor bad on their own', 'an-other', rest, [COL.finding, COL.group, COL.rest, COL.gap, COL.n, nights, when]);
  /* Who is on each, and how it ended (finding_owner). No due date is asked for
     when a finding is taken, so none is shown. */
  const on = (f) => {
    const o = (owned || []).find((x) => sameKey(x, f));
    return !o || o.state === 'open' ? 'nobody yet' : o.state === 'closed' ? `Closed: ${o.outcome_text || 'done'}` : o.owner?.name || 'taken';
  };
  const said = [...bad, ...good, ...rest].filter((f) => f.action).map((f) => ({ ...f, _on: owned ? on(f) : null }));
  if (said.length) {
    list('Suggested by the model, not checked', 'The numbers are checked; the advice is not', 'an-advice', said, [
      { ...COL.finding, render: (f) => esc(findingSentence(f)) }, { label: 'Suggestion', key: 'action', render: (f) => esc(f.action) },
      { label: 'Who is on it', key: '_on', absent: 'who is on each is recorded for signed-in people, and shown to them', render: (f) => esc(f._on) }]);
  }
}

/* ── how this is checked ───────────────────────────────────────────────── */
async function howItIsChecked(host, root, d, r, gen) {
  if (!r) { empty(host, 'The rules did not load.'); return; }
  const m = r.materiality;
  const { vHost, tilesHost } = glanceBand(host, 'The same rules every night');
  const v = verdict(vHost, { claim: 'A model proposes; the database decides.',
    sub: 'Each night the model picks a group of bookings and a measure from fixed lists. The database compares that group with every other booking of the same 30 days.' });
  const s = v.querySelector('.vdct-sub'); if (s) keep(s);
  const { tiles } = bandTiles([
    { label: 'Fewest bookings in a group', value: fmt(m.minSegmentN), hero: true, sub: 'fewer could differ by chance' },
    { label: 'Smallest difference, rates', value: `${fmt(m.minAbsEffect['%'])} points` },
    { label: 'Smallest difference, Revenue per Trip', value: money(m.minAbsEffect.AED), sub: `and at least ${pct(m.minRelEffect * 100, 0)}` },
    { label: 'Could it be chance?', value: `under 1 in ${fmt(Math.round(1 / m.maxP))}`, sub: 'or it is not confirmed' },
    { label: 'Checks in the last 30 nights', value: fmt(d.nights ?? d.runs), sub: d.last_run ? `last ${dtStr(d.last_run)}` : null },
  ], {});
  glance(tilesHost, tiles);

  const what = panel('What can be measured', 'A claim about anything else cannot be checked, so it is never shown', 'an-metrics');
  host.append(what.panel);
  what.body.append(tableFrom(r.metrics.map((x) => ({ ...x, name: MEASURE[x.metric]?.name || sentence(x.label) })), [
    { label: 'Measure', key: 'name' },
    { label: 'Compared as', key: 'kind', render: (x) => (x.kind === 'rate' ? 'a share of bookings' : 'an average') },
    { label: 'In', key: 'unit', render: (x) => ({ '%': 'percent', AED: 'AED', km: 'km', min: 'minutes' }[x.unit] || esc(x.unit)) },
    { label: 'Smallest difference that counts', key: '_m', num: true, render: (x) => { const a = m.minAbsEffect[x.unit]; return a == null ? DASH : x.unit === '%' ? `${fmt(a)} points` : `${x.unit === 'AED' ? money(a) : `${fmt(a, 1)} ${esc(x.unit)}`} and ${pct(m.minRelEffect * 100, 0)}`; } },
  ], { compact: true }));
  const GROUP = { platform: 'platform', fleet: 'fleet', settlement: 'how it was paid', tier: 'Uber type', daypart: 'part of the day', weekday: 'weekday', hour: 'hour',
    property: 'hotel or company', zone: 'pickup area', booking_type: 'booking type', vehicle: 'car', driver: 'driver' };
  what.body.append(cap(`Groups that can be compared, one at a time: ${r.dimensions.map((x) => GROUP[x] || x.replace(/_/g, ' ')).join(', ')}.`));

  /* Counts of the model's own output: no decision rests on them, so they are
     here and not on the first tab. */
  const claims = d.claims || [];
  if (claims.length) {
    const g = el('div', 'grid g2'); host.append(g);
    const nightP = panel('Findings by the night last checked', null, 'an-runs'), cutP = panel('Findings by group', null, 'an-cuts');
    g.append(nightP.panel, cutP.panel);
    const per = new Map();
    claims.forEach((f) => { const k = dubaiDay(new Date(f.created_at)); per.set(k, (per.get(k) || 0) + 1); });
    barChart(nightP.body, [...per].sort().map(([day, k]) => ({ day: D(`${day}T12:00:00Z`), k })), { x: 'day', y: 'k', color: '--ink', label: 'findings', aria: 'Findings by the night they were last checked' });
    nightP.body.append(cap('A finding far to the left has not been raised by the model since.'));
    const cut = new Map();
    claims.forEach((f) => cut.set(f.dimension, (cut.get(f.dimension) || 0) + 1));
    hbars(cutP.body, [...cut].sort((a, b) => b[1] - a[1]).map(([k, c]) => ({ label: sentence(GROUP[k] || k), n: c })), { signed: false });
  }

  const pick = panel('What the model could pick from', 'Over the last 30 days: every group with enough bookings, and where each measure exists', 'an-pick');
  host.append(pick.panel);
  loading(pick.body);
  const brief = await api(`/api/analyst/brief?${new URLSearchParams(findingsWindow())}`).catch(() => null);
  if (!alive(gen)) return;
  pick.body.innerHTML = '';
  const cand = brief?.candidates || {}, cov = brief?.metric_coverage || {};
  if (!brief) empty(pick.body, 'What the model was shown did not load.');
  else if (!Object.keys(cand).length) empty(pick.body, 'No booking falls in the last 30 days.');
  else {
    pick.body.append(tableFrom(Object.entries(cov).map(([metric, x]) => ({ metric, rows: x.rows, plats: x.platforms || [] })), [
      { label: 'Measure', key: 'metric', render: (x) => esc(MEASURE[x.metric]?.name || sentence(x.metric.replace(/_/g, ' '))) },
      { label: 'Bookings that carry it', key: 'rows', num: true, render: (x) => fmt(x.rows) },
      { label: 'Platforms that carry it', key: 'plats', render: (x) => x.plats.map((pl) => `<span class="chn">${swatch(pl)}${esc(sourceLabel(pl))}</span>`).join(' ')
        + (x.plats.length === 1 ? ' <span class="dim">only one, so it cannot be compared by platform</span>' : '') },
    ], { compact: true }));
    for (const [dim, rows] of Object.entries(cand)) {
      const f = el('details', 'fold');
      f.append(el('summary', null, esc(`${sentence(GROUP[dim] || dim)}: ${countOf(rows.length, 'group')}`)),
        tableFrom(rows, [{ label: 'Group', key: 'segment', render: (x) => esc(groupOf({ dimension: dim, segment: x.segment })) }, { label: 'Bookings', key: 'n', num: true, render: (x) => fmt(x.n) }], { compact: true }));
      pick.body.append(f);
    }
  }
  const audit = el('details', 'fold');
  audit.append(el('summary', null, 'For an audit: the exact definitions'), tableFrom(r.metrics, [
    { label: 'Measure', key: 'label', render: (x) => esc(MEASURE[x.metric]?.name || x.label) },
    { label: 'Name in the database', key: 'metric', render: (x) => `<code>${esc(x.metric)}</code>` },
    { label: 'Counted over', key: 'defined_over', render: (x) => `<code>${esc(x.defined_over)}</code>` }], { compact: true }),
  cap(`${d.model ? `Model ${d.model}. ` : ''}Rates use a two-proportion test and averages a Welch test, both two-sided.`));
  host.append(audit, runButton());
  pageFoot({ colophon: [countOf(r.metrics.length, 'measure'), countOf(r.dimensions.length, 'way of grouping', 'ways of grouping')] }, root);
}
