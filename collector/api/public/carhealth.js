/* #car-health: which Teslas need something, and what each one last said of
   itself. The operator, 2026-12-25: "let's plug in the data that we have at the
   moment and we can utilize these for vehicle maintenance as well", and "can we
   also predict the range from the battery?"
   ─────────────────────────────────────────────────────────────────────────
   So the page answers in this order: how many cars need something now; the
   list to act on, grouped by need, with a button to a garage where a garage
   can help; then every
   Tesla in one table with its battery, its range (ours and Tesla's), tyres,
   last warning, warranty, last service and the age of the reading.

   WHAT IT MUST NOT DO
   · Show an old reading as now. Tesla answers from the car's last contact, and
     27 of 79 were over a day old when measured, so every figure from such a
     reading carries its age beside it (./tesla_bits.js).
   · Raise 41 alarms for one thing. 41 of 52 cars carried a soft tyre warning,
     so a need many cars share is one line with its count and a list to open.
   · Go blank when Tesla stops answering. The reason and the fix stand at the
     top, and the last readings stay, each with its age. */
import { seesCosts } from './garage_ui.js';
import { el, esc, panel, loading, tableFrom, note, countOf, plural, fmt, verdict, glance, glanceBand, bandTiles,
  absenceBand, foldRows, pageFoot, dtStr } from './ui.js';
import { api, href, currentGen, alive } from './data.js';
import { canDo } from './access.js';
import { cap1, tyreWords, ageHtml, ageWords, alertHtml, batteryHtml, carHtml, carText, isOld, needLabel, none, rangeCheckWords, rangeHtml,
  serviceHtml, spec, STATE_WORD, teslaProblem, tyresHtml, warrantyHtml } from './tesla_bits.js';

/* More cars than this under one need, or a need that is only a soft tyre
   warning, is drawn shut: the count is the news and the list is there to open. */
const OPEN_UP_TO = 8;
const QUIET = new Set(['tyre_soft']);
/* A phone draws each car as a card about 400px tall, so it opens on fewer. */
const shownFirst = () => (typeof matchMedia === 'function' && matchMedia('(max-width:560px)').matches ? 6 : 20);

/* Every need of one severity, gathered under its code: most cars first, and
   inside a group the longest-standing first. */
export function groupNeeds(cars, severity) {
  const by = new Map();
  for (const c of cars) {
    for (const n of c.needs || []) {
      if (n.severity !== severity) continue;
      if (!by.has(n.code)) by.set(n.code, []);
      by.get(n.code).push({ car: c, need: n });
    }
  }
  return [...by.entries()].map(([code, rows]) => ({ code, label: needLabel(code),
    rows: rows.sort((a, b) => String(a.need.since || '9').localeCompare(String(b.need.since || '9'))) }))
    .sort((a, b) => b.rows.length - a.rows.length);
}

/* SOFT TYRES ARE A COUNT, NOT SOMETHING THE SERVER ASKS FOR: 41 of the 52 cars
   with a fresh reading carried one (api/tesla_fleet_routes.js), so it sends no
   need for them. This is the list behind that count, from the same fresh
   readings the count is taken from, softest first. */
export function softTyres(cars) {
  const rows = cars.filter((c) => c.fresh && c.tyres?.warn === 'soft').sort((a, b) => (tyreLow(a) ?? 9) - (tyreLow(b) ?? 9))
    .map((car) => ({ car, need: { code: 'tyre_soft', severity: 'soon', since: null,
      text: cap1(tyreWords(car.tyres).map((w) => w.text).join(', ')) + (tyreLow(car) == null ? '' : `, lowest ${fmt(tyreLow(car), 1)} bar`) } }));
  return rows.length ? { code: 'tyre_soft', label: needLabel('tyre_soft'), rows } : null;
}

/* What a garage cannot put right: an empty battery needs a charger and a silent
   car needs a signal, so "Send to a garage" beside either was wrong advice. */
const NOT_A_REPAIR = new Set(['battery_low', 'not_reporting', 'update_waiting']);
/* What can be done about one car, or why nothing is offered. One car can have
   only one open visit, so a car already in a garage links to that visit. */
export function garageAction(c, { may = canDo('garage.record'), need = null } = {}) {
  if (c.visit?.id) return `<a class="lnk" href="${href('garage-visit', c.visit.id)}">At ${esc(c.visit.garage || 'a garage')}</a>`;
  if (!c.plate) return none('no plate yet', 'A visit is recorded against a plate, and this car has none here yet.');
  if (!may || (NOT_A_REPAIR.has(need) && !c.in_service)) return '';
  /* Tesla already has it: the visit happened, and only our record is missing. */
  return `<a class="btn" href="${href('garage-visit', 'new', c.plate)}">${c.in_service ? 'Record the visit' : 'Send to a garage'}</a>`;
}

/* How old the FACT is, and it is the reading's age, not today's: a tyre warning
   from a car silent for nine days is nine days old at least. */
const factAge = ({ car, need }) => {
  if (isOld(car)) return `<span class="th-old">reading is ${esc(ageWords(car.age_h) || 'over a day')} old</span>`;
  if (need.since) return `since ${esc(dtStr(need.since))}`;
  return car.read_at ? `read ${esc(ageWords(car.age_h) || '')} ago` : 'no reading yet';
};

function needList(rows) {
  /* Rows, not <li>: the fold layer (focus.js) reads a list item over fifteen
     words as an explanation and hid the car, its fact and its button. The fact
     itself is kept for the same reason: a car with three very low tyres names
     them in sixteen words, and on the first real reading that one line, the
     worst car on the page, was the one printed blank. */
  const list = el('div', 'th-needs');
  list.setAttribute('role', 'list');
  list.innerHTML = rows.map((x) => `<div class="th-need" role="listitem"><div class="th-n-car">${x.car.plate ? carHtml(x.car) : esc(carText(x.car))}`
    + `<div class="dim">${esc([spec(x.car), x.car.driver].filter(Boolean).join(', '))}</div></div>`
    + `<div class="th-n-what" data-fx="keep">${esc(x.need.text)}</div><div class="th-n-age dim">${factAge(x)}</div>`
    + `<div class="th-n-act">${garageAction(x.car, { need: x.need.code })}</div></div>`).join('');
  return list;
}

function drawNeeds(root, cars, severity, title, nothing, more = null) {
  const groups = [more, ...groupNeeds(cars, severity).filter((g) => !more || g.code !== more.code)].filter(Boolean);
  const p = panel(title, null, `tesla-${severity}`);
  root.append(p.panel);
  if (!groups.length) { p.body.append(el('p', 'cap', esc(nothing))); return groups; }
  for (const g of groups) {
    const n = countOf(g.rows.length, 'car');
    const shut = QUIET.has(g.code) || g.rows.length > OPEN_UP_TO;
    const box = el(shut ? 'details' : 'div', 'th-group');
    box.dataset.need = g.code;
    box.append(el(shut ? 'summary' : 'h4', 'th-group-h', `${esc(g.label)} <span class="dim">${esc(n)}</span>`));
    box.append(needList(g.rows));
    p.body.append(box);
  }
  return groups;
}

const worst = (c) => ((c.needs || []).some((n) => n.severity === 'now') ? 2 : (c.needs || []).length ? 1 : 0);

function drawTable(host, cars) {
  const box = el('div');
  const draw = (list, all) => {
    box.innerHTML = '';
    if (!list.length) { box.append(el('p', 'cap', 'No Tesla matches that.')); return; }
    foldRows(box, tableFrom([...list], [
      { label: 'Car', key: 'plate', sortValue: (c) => c.plate || `~${c.vin_end || ''}`,
        render: (c) => `${carHtml(c)}${c.plate ? '' : `<div class="dim">VIN ends ${esc(c.vin_end || 'unknown')}</div>`}`
          + `<div class="dim th-spec">${esc(spec(c))}</div>${c.driver ? `<div class="dim">${esc(c.driver)}</div>` : ''}`
          + (c.visit?.id ? `<div><a class="lnk" href="${href('garage-visit', c.visit.id)}">at ${esc(c.visit.garage || 'a garage')}</a></div>`
            : c.in_service ? '<div class="th-soft">at Tesla for service</div>' : '') },
      { label: 'Battery', key: 'battery', sortValue: (c) => c.battery?.level ?? null, render: batteryHtml },
      { label: 'Range', key: 'range', sortValue: (c) => c.range?.km ?? c.range?.tesla_km ?? null, render: rangeHtml },
      { label: 'Tyres, bar', key: 'tyres', sortValue: (c) => tyreLow(c), render: tyresHtml },
      { label: 'Last warning', key: 'last_alert', sortValue: (c) => c.last_alert?.at || null, render: alertHtml },
      { label: 'Warranty', key: 'warranty', sortValue: (c) => c.warranty?.basic?.until_day || null, render: (c) => warrantyHtml(c, { km: false }) },
      { label: 'Last service', key: 'last_service', sortValue: (c) => c.last_service?.completed_at || c.last_service?.at || null,
        render: (c) => serviceHtml(c, { gar: seesCosts() }) },
      { label: 'Reading', key: 'age_h', sortValue: (c) => (c.read_at ? Number(c.age_h) : null),
        render: (c) => ageHtml(c) + (c.state && c.state !== 'online' ? `<div class="dim">${esc(STATE_WORD[c.state] || c.state)}</div>` : '') },
    ], { sortable: true, sortId: 'tesla', cards: true, cardLead: 'plate' }),
    { shown: all ? list.length : shownFirst(), total: list.length, noun: 'car', key: 'tesla-cars' });
  };
  if (cars.length > shownFirst()) {
    const bar = el('div', 'toolbar', '<input type="search" aria-label="Find a car" placeholder="Find a plate, model or driver">');
    bar.querySelector('input').oninput = (e) => {
      const t = e.target.value.trim().toLowerCase();
      draw(t ? cars.filter((c) => [c.plate, c.vin_end, c.model, c.year, c.driver].join(' ').toLowerCase().includes(t)) : cars, Boolean(t));
    };
    host.append(bar);
  }
  host.append(box);
  draw(cars, false);
}
const tyreLow = (c) => {
  const v = ['fl', 'fr', 'rl', 'rr'].map((k) => c.tyres?.[k]?.bar).filter((x) => x != null).map(Number);
  return v.length ? Math.min(...v) : null;
};

/* The sentence at the top: how many need something now, and how many cars that
   cannot speak for, because a car silent for a week may need something too. */
export function headline(d) {
  const cars = d.cars || [];
  const now = cars.filter((c) => (c.needs || []).some((n) => n.severity === 'now')).length;
  const t = d.totals || {};
  const quiet = (t.stale ?? cars.filter(isOld).length) + (t.never_answered ?? cars.filter((c) => !c.read_at).length);
  return {
    now,
    /* The server calls nothing "now" on an old reading, so with every reading
       old an empty list is not good news and must not read as it. */
    claim: cars.length && !cars.some((c) => c.fresh) ? 'No reading is new enough to say what is needed now'
      : now ? `${countOf(now, 'Tesla')} ${plural(now, 'needs', 'need')} something now` : 'No Tesla is asking for anything now',
    sub: quiet ? `${countOf(quiet, 'car')} gave no reading in the last day, so ${plural(quiet, 'it', 'they')} may need something${cars.some((c) => c.fresh) ? ' too' : ''}.`
      : 'Every car gave a reading in the last day.',
  };
}

export async function renderCarHealth(root) {
  const gen = currentGen();
  root.innerHTML = ''; // the phone shell leaves its waiting blocks in here
  const band = glanceBand(root);
  /* What is wrong with the reading itself stands above everything it colours,
     and takes no room when nothing is. */
  const top = el('div'); const say = (...x) => { if (!top.isConnected) band.band.before(top); top.append(...x); };
  loading(band.tilesHost);
  const d = await api('/api/tesla/fleet');
  if (!alive(gen)) return;
  const cars = [...(d.cars || [])].sort((a, b) => worst(b) - worst(a) || String(a.plate || '~').localeCompare(String(b.plate || '~')));
  const t = d.totals || {};

  const bad = teslaProblem(d);
  if (bad) {
    const n = note(bad.text, 'warn'); n.dataset.tesla = d.status;
    say(n);
    /* What Tesla answered, where it says more than the sentence above does. */
    if (bad.why && (d.status === 'refused' || d.status === 'error')) say(el('p', 'cap', esc(bad.why)));
  }
  if (!cars.length) {
    if (!bad) say(note('Tesla lists no car for us.', 'warn'));
    band.band.remove();
    return;
  }

  const h = headline(d);
  band.tilesHost.innerHTML = '';
  if (d.read_at) band.band.querySelector('.sechd').append(el('div', 'sechd-note', esc(`Tesla last read ${dtStr(d.read_at)}`)));
  verdict(band.vHost, { claim: h.claim, sub: h.sub, tone: h.now ? 'warn' : null });
  const of = `of ${fmt(cars.length)}`;
  const { tiles } = bandTiles([
    { label: 'Reading from the last day', key: 'tesla-fresh', value: fmt(t.fresh), hero: true, unit: of,
      sub: [t.stale ? `${fmt(t.stale)} older` : null, t.never_answered ? `${fmt(t.never_answered)} never answered` : null].filter(Boolean).join(', ') || 'every car' },
    /* Tyres and battery are counted on fresh readings only, so with none of
       those there is no count, and 0 would read as good news. */
    { label: 'Tyre very low', key: 'tesla-tyre-hard', value: t.fresh ? fmt(t.tyre_hard) : null, sub: t.tyre_soft ? `${fmt(t.tyre_soft)} more a little low` : 'none a little low' },
    { label: 'Battery low', key: 'tesla-battery', value: t.fresh ? fmt(t.battery_low) : null, sub: 'and not charging' },
    { label: 'At Tesla for service', key: 'tesla-service', value: fmt(t.in_service), sub: 'as Tesla marks them' },
    { label: 'Warranty ended', key: 'tesla-warranty', value: fmt(t.no_warranty), sub: 'by date or by kilometers' },
  ], { reasons: { 'Tyre very low': 'No reading from the last day', 'Battery low': 'No reading from the last day', 'Warranty ended': 'Tesla has not given warranties yet' } });
  glance(band.tilesHost, tiles);

  drawNeeds(root, cars, 'now', 'Do now', cars.some((c) => c.fresh) ? 'Nothing to do now, going by today\u2019s readings.' : 'Every reading is over a day old, so nothing here can be called now.');
  drawNeeds(root, cars, 'soon', 'Soon', 'Nothing coming up.', softTyres(cars));

  const check = rangeCheckWords(d);
  const all = panel(`Every Tesla: ${fmt(cars.length)}`, 'Range is our prediction where there are enough readings, with Tesla\u2019s beside it.', 'tesla-cars');
  root.append(all.panel);
  /* What can be done to a car from here has its own page (teslacontrol.js). */
  all.body.append(el('p', 'vg-line', `<a class="lnk" href="${href('tesla-control')}">Control the cars</a>`));
  if (check) all.body.append(el('p', 'cap th-check', esc(check)));
  drawTable(all.body, cars);

  const waiting = cars.filter((c) => c.range && c.range.basis !== 'predicted').length;
  const never = t.never_answered ?? cars.filter((c) => !c.read_at).length;
  const noPlate = d.unmatched ?? cars.filter((c) => !c.plate).length;
  const gaps = [
    never ? { label: 'Never answered', fig: countOf(never, 'car'), why: 'Tesla has no reading of them for us. We never wake a car to ask.' } : null,
    noPlate ? { label: 'No plate yet', fig: countOf(noPlate, 'car'), why: 'Their VIN matches no car in our register, so no visit can be recorded.' } : null,
    waiting ? { label: 'No prediction yet', fig: countOf(waiting, 'car'), why: 'Too few of their own drives between charges yet, so the range shown is Tesla\u2019s.' } : null,
    check ? null : { label: 'How good our prediction is', none: 'Not checked yet', why: 'It is checked against what each car did next, once there are enough readings.' },
  ].filter(Boolean);
  if (gaps.length) { const a = el('div'); root.append(a); absenceBand(a, gaps); }
  pageFoot({ basis: 'Tesla\u2019s own record of our cars, read without waking them. Each reading has the car\u2019s own time.',
    colophon: [countOf(cars.length, 'Tesla'), d.read_at ? `read ${dtStr(d.read_at)}` : 'not read yet'] }, root);
}
