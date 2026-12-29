/* #tesla-control: every Tesla as it is now, and what can be done to it from
   here. #tesla-control/<plate>: one car, its buttons, and what was sent to it.
   ═════════════════════════════════════════════════════════════════════════
   The operator, 29 December 2026: "the operation needs tesla specific operation
   dashboard. They need to be able to see tesla, control from here."

   Tesla health (./carhealth.js) says what a car needs from a garage. This page
   is for the shift: is it awake, has it charge, is it locked, where is it, and
   one press to do something about it.

   WHAT IT MUST NOT DO
   · Say that something happened when nobody knows. A command ends as done, not
     done with the reason, or "nobody knows", and the third is worded apart from
     the second, because a door that may be open is not a door that stayed shut.
   · Show an old place or battery as now. Most cars sleep, so each figure has the
     age of its own reading, and "Read the car now" is the first button.
   · Offer what cannot work. A car that takes no command from us has the reason in
     place of the buttons; so does a person without the right, or not signed in.
   · Send twice. A button is shut until its command has ended, and the server
     holds one open command a car whatever this page does. */
import { seesPlaces, seesNames, input, select, read, send, ageWords as agoWords, digits } from './garage_ui.js';
import { el, esc, panel, loading, tableFrom, note, countOf, fmt, verdict, glance, glanceBand, bandTiles, foldRows, pageFoot, dtStr } from './ui.js';
import { href, currentGen, alive } from './data.js';
import { canDo, toSignIn, who } from './access.js';
import { ageHtml, batteryHtml, carText, noReading, none, spec, STATE_WORD, teslaProblem } from './tesla_bits.js';
import { ACTION, ACTIONS, GROUPS, actionWords, mostUsd } from './tesla_actions.js';

const POLL_MS = 1500;
const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });
const usd = (v, d = 2) => `US$${Number(v || 0).toFixed(d)}`;
/* The reading layer (./focus.js) folds a sentence over fifteen words into "notes".
   What a person must read before or after touching a car is never folded. */
const keep = (n) => { n.dataset.fx = 'keep'; for (const x of n.querySelectorAll('p,div,span')) x.dataset.fx = 'keep'; return n; };
const say = (t, tone) => keep(note(t, tone));
const dim = (h) => `<div class="dim">${h}</div>`;
const has = (v) => v !== null && v !== undefined;

/* ── one car, from the three answers ─────────────────────────────────────── */

/** The cars, each with what may be sent to it and the newest place we have. */
export function joinCars(fleet, control, live = []) {
  const ctl = new Map((control?.cars || []).map((c) => [c.plate || `~${c.vin_end}`, c]));
  const at = new Map((Array.isArray(live) ? live : []).filter((r) => has(r.lat) && has(r.lng)).map((r) => [r.plate, r]));
  return (fleet?.cars || []).map((c) => {
    const x = ctl.get(c.plate || `~${c.vin_end}`) || null; const seen = x?.last || null; const t = at.get(c.plate);
    const places = [seen && has(seen.lat) ? { lat: seen.lat, lng: seen.lng, name: seen.place, at: seen.place_at || seen.at, by: 'the car' } : null,
      t ? { lat: t.lat, lng: t.lng, name: t.place?.area || null, at: t.captured_at, by: 'its tracker' } : null].filter(Boolean)
      .sort((a, b) => String(b.at || '').localeCompare(String(a.at || '')));
    return { ...c, can: x?.can === true, why: x ? x.why : 'Tesla control has not met this car yet.', code: x?.code || null, seen, where: places[0] || null };
  });
}
export const isAwake = (c) => c.state === 'online';
export const isOpen = (c) => (c.open_parts || []).length > 0;
const lowNow = (c) => (c.needs || []).some((n) => n.code === 'battery_low');

const stateHtml = (c) => `<span${isAwake(c) ? ' class="th-good"' : ''}>${esc(STATE_WORD[c.state] || 'not known')}</span>`
  + (c.in_service ? dim('at Tesla for service') : c.visit?.id ? dim(esc(`at ${c.visit.garage || 'a garage'}`)) : '');
export function doorsHtml(c) {
  if (!c.read_at) return none(noReading(c));
  const open = isOpen(c) ? `<span class="th-bad">${esc(c.open_parts.join(', '))} open</span>` : '';
  const lock = c.locked === false ? '<span class="th-bad">unlocked</span>' : c.locked === true ? 'locked' : none('lock not reported');
  return `${lock}${open ? `<div>${open}</div>` : ''}${c.fresh ? '' : dim('when it was last read')}`;
}
export function whereHtml(c) {
  if (!seesPlaces()) return none('not shown to your role');
  const w = c.where;
  if (!w) return none('not known', 'No position in the last 30 days. “Read the car now” asks it.');
  return `<a class="lnk" target="_blank" rel="noopener" href="https://www.google.com/maps?q=${Number(w.lat)},${Number(w.lng)}">${esc(w.name || 'On the map')}</a>`
    + dim(esc(`${agoWords(w.at) || 'time not given'}, from ${w.by}`));
}
const insideHtml = (c) => (has(c.inside_c) && c.fresh ? `${esc(fmt(c.inside_c))}°C` : none(c.read_at ? 'no recent reading' : 'never answered'));

/* ── a command and its end, in words ─────────────────────────────────────── */

const GOING = { waiting: 'Waiting its turn', waking: 'Waking the car, up to 45 seconds', reading: 'Reading the car', sending: 'Sending it' };
export function endHtml(r) {
  if (!r.ended_at) return `<span class="tc-going">${esc(GOING[r.state] || 'Working')}</span>`;
  const more = r.tesla_said && r.state !== 'done' ? dim(esc(`Tesla’s own words: ${r.tesla_said}`)) : '';
  if (r.state === 'done') return `<span class="th-good">${esc(r.said || 'Done')}</span>`;
  if (r.state === 'unknown') return `<span class="th-bad">Nobody knows.</span> ${esc(r.said || '')}${more}`;
  return `<span class="th-bad">Not done.</span> ${esc(r.said || '')}${more}`;
}

/* The connection dropped, the same button was pressed again minutes later, and the
   server answered with what the FIRST press did (api/once_only.js). "Locked" would
   then be about ten minutes ago, so that is what is said. */
const OLD_S = 45;
const oldAnswer = (r) => (r.answered_before_s > OLD_S ? `<p class="tc-line tc-old" data-fx="keep"><b>Nothing new was sent.</b> ${esc(`Your press ${countOf(Math.max(1, Math.round(r.answered_before_s / 60)), 'minute')} ago did reach us, and this is how it ended. Press it again to send it now.`)}</p>` : '');
/** Ask for a send's rows until each has its end. null when the page moved on or
    the wait ran out; the log below still has the end. */
async function follow(batch, gen, each) {
  for (let i = 0; i < 400; i++) {
    const d = await read(`/api/tesla/commands?batch=${encodeURIComponent(batch)}`).catch(() => null);
    if (!alive(gen)) return null;
    if (d) { each(d.commands); if (d.commands.length && d.commands.every((r) => r.ended_at)) return d.commands; }
    await wait(POLL_MS);
  }
  return null;
}

/* Why this person cannot send anything, or null. */
const personWhy = () => (!who.signedIn ? 'signin' : !canDo('tesla.control') ? 'role' : null);
function personNote() {
  const w = personWhy(); if (!w) return null;
  if (w === 'role') return say('You can look at every car here. Sending something to a car is not open to your role.', 'info');
  const n = say('You can look at every car here. To send something to a car, sign in first: each command is kept with the name of the person who sent it.', 'info');
  const b = el('button', 'btn', 'Sign in'); b.type = 'button'; b.dataset.do = 'signin'; b.onclick = () => toSignIn(); const row = el('div', 'tc-row'); row.append(b); n.append(row);
  return n;
}

/* The fields an action asks for. Returns () => args, or nothing to fill in. */
function argFields(host, a) {
  const got = {};
  for (const f of a.args || []) {
    if (f.type === 'choice') got[f.key] = select(host, f.label, f.options.map(([code, label]) => ({ code, label })), { value: f.value });
    else got[f.key] = input(host, f.unit ? `${f.label}, ${f.unit}` : f.label, f.type === 'number' ? { type: 'number', value: f.value, min: String(f.min), max: String(f.max), mode: 'numeric' } : { value: f.value, wide: true });
    if (f.step) got[f.key].step = String(f.step);
  }
  return () => Object.fromEntries(Object.entries(got).map(([k, i]) => [k, i.value]));
}

/* ── the switch and the month ────────────────────────────────────────────── */

/* The page's own words for whether anything can be sent now. */
export function readyLine(c) {
  if (!c) return { claim: 'Whether cars can be controlled could not be read', sub: null, tone: 'warn' };
  const cars = `${fmt(c.totals.can)} of ${countOf(c.totals.cars, 'Tesla')}`;
  if (!c.on) return { claim: 'Control is turned off', sub: `Nothing is sent to any car. ${cars} would take a command.`, tone: null };
  if (!c.key.ok) return { claim: 'Nothing can be sent now', sub: c.key.why, tone: 'warn' };
  if (c.spent.usd >= c.limit_usd) return { claim: 'This month’s limit is reached', sub: `${usd(c.spent.usd)} of ${usd(c.limit_usd)} used. An Owner can raise it below.`, tone: 'warn' };
  return { claim: `${cars} can be controlled from here`, sub: null, tone: null };
}
function drawSwitch(root, c, again) {
  const p = panel('On or off', null, 'tesla-switch'); root.append(p.panel);
  const by = c.changed_by ? ` by ${c.changed_by}${c.changed_at ? `, ${dtStr(c.changed_at)}` : ''}` : '';
  p.body.append(keep(el('p', 'tc-line', `<b>${c.on ? 'Control is on' : 'Control is off'}</b>${esc(by)}. ${esc(`${usd(c.spent.usd)} of ${usd(c.limit_usd)} used this month: ${countOf(c.spent.commands, 'command')}, ${countOf(c.spent.wakes, 'wake-up')}, ${countOf(c.spent.reads, 'reading')}.`)}`)));
  p.body.append(el('p', 'cap', 'Tesla charges about US$0.001 for a command, US$0.002 for a reading and US$0.02 to wake a car. The charging company uses the same account, so nothing is sent past the limit.'));
  if (!who.signedIn) return;
  const form = el('div', 'depform tc-switch'); p.body.append(form); const says = el('div'); says.setAttribute('role', 'status');
  const go = async (b, body) => {
    b.disabled = true; says.innerHTML = ''; const r = await send('/api/tesla/control', body); if (!form.isConnected) return; b.disabled = false;
    if (r.error) { says.append(say(r.error, 'err')); return; } await again();
  };
  const row = el('div', 'depactions');
  if (canDo('tesla.switch')) { /* The limit alone never touches the switch: somebody may have turned it off since. */
    const lim = input(form, 'Most to spend in a month, US dollars', { value: Number(c.limit_usd).toFixed(2), mode: 'decimal' });
    const b = el('button', 'btn primary', c.on ? 'Save the limit' : 'Turn control on'); b.type = 'button'; b.dataset.do = 'on';
    b.onclick = () => { const v = digits(lim.value); if (v === null) { says.innerHTML = ''; says.append(say('Type the limit as an amount, for example 3.00.', 'warn')); return; } go(b, c.on ? { limit_usd: v } : { on: true, limit_usd: v }); };
    row.append(b);
  } else if (!c.on) p.body.append(el('p', 'cap', 'An Owner turns it on.'));
  if (c.on && canDo('tesla.control')) { const b = el('button', 'btn', 'Turn control off'); b.type = 'button'; b.dataset.do = 'off'; b.onclick = () => go(b, { on: false }); row.append(b); }
  if (row.children.length) form.append(says, row);
}

/* ── what was sent ───────────────────────────────────────────────────────── */

function logTable(rows, { car = true } = {}) {
  return tableFrom(rows, [
    { label: 'When', key: 'at', render: (r) => esc(dtStr(r.at)) },
    ...(car ? [{ label: 'Car', key: 'plate', render: (r) => (r.plate ? `<a class="ent" href="${href('tesla-control', r.plate)}">${esc(r.plate)}</a>` : none('no plate')) }] : []),
    { label: 'What', key: 'words', render: (r) => esc(r.words) + (r.sent_place ? dim(esc(r.sent_place)) : '') },
    { label: 'What happened', key: 'state', render: endHtml },
    { label: 'Sent by', key: 'by', render: (r) => (r.by && seesNames() ? esc(r.by) : none(who.signedIn ? 'not shown to your role' : 'sign in to see')) },
    { label: 'Cost', key: 'cost_usd', num: true, render: (r) => esc(usd(r.cost_usd, 3)) },
  ], { sortable: car, sortId: 'tesla-sent', cards: true, cardLead: car ? 'plate' : 'at' });
}

/* ── the list ────────────────────────────────────────────────────────────── */

const FILTERS = [
  ['all', 'All', () => true], ['awake', 'Awake', isAwake], ['charging', 'Charging', (c) => c.fresh && c.battery?.charging],
  ['low', 'Battery low', lowNow], ['open', 'Unlocked or open', (c) => c.fresh && (c.locked === false || isOpen(c))], ['cannot', 'Cannot be controlled', (c) => !c.can],
];
let chosen = 'all';
const first = () => (typeof matchMedia === 'function' && matchMedia('(max-width:560px)').matches ? 6 : 20);

function drawCars(root, cars, ctl, gen, again) {
  const may = !personWhy() && ctl?.on; const picked = new Set();
  const p = panel(`Every Tesla: ${fmt(cars.length)}`, null, 'tesla-cars'); root.append(p.panel);
  const bar = el('div', 'gr-bar tc-bar'); const chips = el('div', 'tc-chips'); chips.setAttribute('role', 'group'); chips.setAttribute('aria-label', 'Which cars');
  const find = el('input'); find.type = 'search'; find.placeholder = 'Find a plate, model or driver'; find.setAttribute('aria-label', 'Find a car');
  bar.append(chips, find); const many = el('div', 'tc-many'); const box = el('div'); p.body.append(bar, many, box);
  const shown = () => {
    const t = find.value.trim().toLowerCase(); const f = FILTERS.find(([k]) => k === chosen)[2];
    return cars.filter((c) => f(c) && (!t || [c.plate, c.vin_end, c.model, c.year, c.driver].join(' ').toLowerCase().includes(t)));
  };
  const drawMany = () => {
    if (!may) return; const n = picked.size;
    many.hidden = !n; if (!n) { many.innerHTML = ''; return; }
    if (!many.firstChild) manyForm(many, { picked, gen, again, clear: () => { picked.clear(); draw(); } });
    many.querySelector('[data-n]').textContent = `${countOf(n, 'car')} chosen`;
  };
  const draw = () => {
    const list = shown();
    chips.innerHTML = FILTERS.map(([k, label, f]) => { const n = cars.filter(f).length; return n || k === 'all' || k === chosen ? `<button type="button" class="chip${k === chosen ? ' on' : ''}" data-f="${k}" aria-pressed="${k === chosen}">${esc(label)} ${fmt(n)}</button>` : ''; }).join('');
    box.innerHTML = '';
    if (!list.length) box.append(el('p', 'cap', 'No Tesla matches that.'));
    else foldRows(box, tableFrom(list, [
      { label: 'Car', key: 'plate', sortValue: (c) => c.plate || `~${c.vin_end || ''}`, render: (c) => (may && c.can ? `<label class="gr-tick"><input type="checkbox" data-pick="${esc(c.plate)}"${picked.has(c.plate) ? ' checked' : ''} aria-label="Choose ${esc(c.plate)}"></label> ` : '')
        + (c.plate ? `<a class="ent" href="${href('tesla-control', c.plate)}">${esc(c.plate)}</a>` : `<span class="ent-off">${esc(carText(c))}</span>`) + dim(esc(spec(c))) + (c.driver ? dim(esc(c.driver)) : '') },
      { label: 'Now', key: 'state', sortValue: (c) => ({ online: 0, asleep: 1 })[c.state] ?? 2, render: stateHtml },
      { label: 'Battery', key: 'battery', sortValue: (c) => c.battery?.level ?? null, render: batteryHtml },
      { label: 'Doors', key: 'locked', sortValue: (c) => (c.locked === false || isOpen(c) ? 0 : c.locked ? 1 : null), render: doorsHtml },
      { label: 'Inside', key: 'inside_c', sortValue: (c) => (c.fresh ? c.inside_c ?? null : null), render: insideHtml },
      { label: 'Last seen at', key: 'where', sortValue: (c) => c.where?.at || null, render: whereHtml },
      { label: 'Reading', key: 'age_h', sortValue: (c) => (c.read_at ? Number(c.age_h) : null), render: ageHtml },
      { label: '', key: 'go', sortValue: null, render: (c) => (c.can ? `<a class="btn" href="${href('tesla-control', c.plate)}">Control</a>` : none('no commands', c.why)) },
    ], { sortable: true, sortId: 'tesla-control', cards: true, cardLead: 'plate' }), { shown: find.value.trim() ? list.length : first(), total: list.length, noun: 'car', key: 'tesla-control' });
    drawMany();
  };
  chips.onclick = (e) => { const b = e.target.closest('[data-f]'); if (!b) return; chosen = b.dataset.f; draw(); chips.querySelector(`[data-f="${chosen}"]`)?.focus(); };
  find.oninput = draw;
  box.addEventListener('change', (e) => { const i = e.target.closest('[data-pick]'); if (!i) return; if (i.checked) picked.add(i.dataset.pick); else picked.delete(i.dataset.pick); drawMany(); });
  if (!FILTERS.some(([k, , f]) => k === chosen && cars.some(f))) chosen = 'all';
  draw();
}

/* One action for the cars that are ticked. Only what lets nobody in. */
function manyForm(host, { picked, gen, again, clear }) {
  const acts = ACTIONS.filter((a) => a.many && canDo(a.cap));
  const form = el('div', 'depform'); host.append(form);
  form.append(el('p', 'tc-line', '<b data-n></b>'));
  const what = select(form, 'What to do', acts.map((a) => ({ code: a.code, label: a.label })), { value: acts[0].code }); const fields = el('div', 'tc-args'); form.append(fields);
  const w = el('label', 'g-tickrow', `<input type="checkbox"><span>Wake the ones that are asleep<span class="dim">About US$0.02 a car. Left unticked, a sleeping car is passed over.</span></span>`); form.append(keep(w));
  const says = el('div'); says.setAttribute('role', 'status'); const row = el('div', 'depactions');
  const go = el('button', 'btn primary', 'Send'); go.type = 'button'; go.dataset.do = 'many'; const no = el('button', 'btn', 'Clear the choice'); no.type = 'button'; no.onclick = clear; row.append(go, no); form.append(says, row);
  let args; let agreed = false;
  const pick = () => { fields.innerHTML = ''; const a = ACTION[what.value]; args = argFields(fields, a); if (a.note) fields.append(el('p', 'cap', esc(a.note))); if (a.ask) fields.append(say(a.ask, 'warn')); agreed = !!a.ask; go.textContent = a.label; };
  what.onchange = pick; pick();
  go.onclick = async () => {
    /* What was sent, in the words of the send: the list above may be changed while
       the cars are still answering. */
    says.innerHTML = ''; go.disabled = true; const n = picked.size; const code = what.value; const given = args(); const words = actionWords(code, given);
    const r = await send('/api/tesla/commands', { action: code, plates: [...picked], args: given, wake: w.querySelector('input').checked, agreed });
    if (!alive(gen) || !form.isConnected) return;
    if (r.error) { go.disabled = false; says.append(say(r.error, 'err')); return; }
    const out = el('div', 'tc-out'); says.append(out);
    const draw = (rows) => {
      const done = rows.filter((x) => x.state === 'done').length; const bad = rows.filter((x) => x.ended_at && x.state !== 'done'); const left = rows.filter((x) => !x.ended_at).length;
      out.innerHTML = `${oldAnswer(r)}<p class="tc-line"><b>${esc(words)}</b>: ${esc(`${fmt(done)} of ${countOf(n, 'car')} done${left ? `, ${fmt(left)} still going` : ''}.`)}</p>`
        + [...bad.map((x) => `<div class="tc-bad" data-fx="keep"><b>${esc(x.plate)}</b> ${endHtml(x)}</div>`), ...(r.left_out || []).map((x) => `<div class="tc-bad" data-fx="keep"><b>${esc(x.plate)}</b> ${esc(x.why)}</div>`)].join('');
    };
    draw(r.commands); const ended = await follow(r.batch, gen, draw); if (!alive(gen)) return;
    go.disabled = false; if (ended) await again({ keep: true });
  };
}

async function renderList(root, gen) {
  const band = glanceBand(root); loading(band.tilesHost); const rest = el('div', 'tc-rest'); root.append(rest);
  const draw = async ({ keep = false } = {}) => {
    const [d, ctl, live, sent] = await Promise.all([read('/api/tesla/fleet'), read('/api/tesla/control').catch(() => null), read('/api/live').catch(() => []), read('/api/tesla/commands').catch(() => null)]);
    if (!alive(gen)) return;
    /* After a send to several cars the answer stays on the screen: only the log is new. */
    if (keep) { const h = rest.querySelector('[data-panel="tesla-sent"]'); if (h && sent) h.replaceWith(sentPanel(sent.commands)); return; }
    const cars = joinCars(d, ctl, live); const bad = teslaProblem(d); band.vHost.innerHTML = ''; band.tilesHost.innerHTML = ''; rest.innerHTML = '';
    const l = readyLine(ctl); verdict(band.vHost, l);
    const fresh = cars.filter((c) => c.fresh); const of = `of ${fmt(cars.length)}`; const F = (f) => (fresh.length ? fmt(fresh.filter(f).length) : null);
    glance(band.tilesHost, bandTiles([
      { label: 'Awake now', key: 'tesla-awake', value: d.read_at || cars.some(isAwake) ? fmt(cars.filter(isAwake).length) : null, hero: true, unit: of, sub: 'they answer at once' },
      { label: 'Charging', key: 'tesla-charging', value: F((c) => c.battery?.charging), sub: 'read in the last day' },
      { label: 'Battery low', key: 'tesla-battery', value: F(lowNow), sub: 'and not charging' },
      { label: 'Unlocked or open', key: 'tesla-open', value: F((c) => c.locked === false || isOpen(c)), sub: 'when last read' },
      { label: 'Can be controlled', key: 'tesla-can', value: ctl?.checked_at ? fmt(ctl.totals.can) : null, sub: of },
    ], { reasons: { 'Awake now': 'Tesla has not listed the cars yet', Charging: 'No reading from the last day', 'Battery low': 'No reading from the last day', 'Unlocked or open': 'No reading from the last day', 'Can be controlled': 'Tesla has not said yet which cars take a command from us' } }).tiles);
    if (bad) { const n = note(bad.text, 'warn'); n.dataset.tesla = d.status; rest.append(n); }
    const pn = personNote(); if (pn) rest.append(pn);
    if (!cars.length) { if (!bad) rest.append(note('Tesla lists no car for us.', 'warn')); return; }
    /* Off, the way to turn it on is the first thing here; on, it is the last. */
    if (ctl && !ctl.on) drawSwitch(rest, ctl, () => draw());
    drawCars(rest, cars, ctl, gen, draw);
    rest.append(sentPanel(sent?.commands));
    const off = (ctl?.cars || []).filter((c) => !c.can);
    if (off.length) {
      const p = panel(`Cannot be controlled: ${fmt(off.length)}`, null, 'tesla-cannot'); const by = new Map();
      for (const c of off) { if (!by.has(c.why)) by.set(c.why, []); by.get(c.why).push(c); }
      p.body.innerHTML = [...by].map(([why, l2]) => `<div class="tc-why"><p class="tc-line" data-fx="keep"><b>${esc(countOf(l2.length, 'car'))}</b>: ${esc(why)}</p><p class="cap" data-fx="keep">${l2.map((c) => esc(c.plate || `VIN ending ${c.vin_end}`)).join(', ')}</p></div>`).join('');
      rest.append(p.panel);
    }
    if (ctl?.on) drawSwitch(rest, ctl, () => draw());
    pageFoot({ basis: 'What each Tesla last said of itself, and the commands sent from this page. A reading has the car’s own time.',
      colophon: [countOf(cars.length, 'Tesla'), ctl?.checked_at ? `which cars take a command: asked ${dtStr(ctl.checked_at)}` : 'which cars take a command: not asked yet'] }, rest);
  };
  await draw();
}
const sentPanel = (rows) => {
  const p = panel('What was sent', null, 'tesla-sent');
  if (!rows) p.body.append(note('What was sent could not be read.', 'warn'));
  else if (!rows.length) p.body.append(el('p', 'cap', 'Nothing has been sent to a car from here yet.'));
  else foldRows(p.body, logTable(rows), { shown: 10, total: rows.length, noun: 'command', key: 'tesla-sent' });
  return p.panel;
};

/* ── one car ─────────────────────────────────────────────────────────────── */

/* The car's own word on whether somebody is in it, with its age. */
const seatHtml = (c) => (c.seen && typeof c.seen.in_seat === 'boolean' ? `${c.seen.in_seat ? '<span class="th-bad">Somebody is in it</span>' : 'Nobody noticed'}${dim(esc(agoWords(c.seen.at) || ''))}` : none('not known', '“Read the car now” asks it.'));
const FACTS = [
  ['Now', stateHtml], ['Battery', batteryHtml], ['Doors', doorsHtml], ['Inside', insideHtml], ['In the car', seatHtml], ['Last seen at', whereHtml], ['Reading', ageHtml],
];

async function renderCar(root, plate, gen) {
  const box = el('div', 'tc-rest'); root.append(box); loading(box);
  let car = null; let ctl = null; let facts = null; let sent = null;
  const get = async () => {
    const [d, c, live, s] = await Promise.all([read('/api/tesla/fleet'), read('/api/tesla/control').catch(() => null), read('/api/live').catch(() => []), read(`/api/tesla/commands?plate=${encodeURIComponent(plate)}`).catch(() => null)]);
    if (!alive(gen)) return false;
    ctl = c; car = joinCars(d, c, live).find((x) => x.plate === plate) || null; sent = s?.commands || null; return true;
  };
  const drawFacts = () => { facts.innerHTML = FACTS.map(([l, f]) => `<div class="tc-fact"><div class="tc-l">${esc(l)}</div><div class="tc-v">${f(car)}</div></div>`).join(''); };
  const drawSent = () => {
    const p = panel('What was sent to this car', null, 'tesla-sent');
    if (!sent?.length) p.body.append(el('p', 'cap', sent ? 'Nothing yet.' : 'It could not be read.')); else foldRows(p.body, logTable(sent, { car: false }), { shown: 8, total: sent.length, noun: 'command', key: 'tesla-sent' });
    const old = box.querySelector('[data-panel="tesla-sent"]'); if (old) old.replaceWith(p.panel); else box.append(p.panel);
  };
  if (!await get()) return;
  box.innerHTML = '';
  const back = el('p', 'tc-back', `<a class="lnk" href="${href('tesla-control')}">All Teslas</a>`); box.append(back);
  if (!car) { box.append(note(`${plate} is not a Tesla on our account.`, 'warn')); return; }
  const head = panel(car.plate, null, 'tesla-car'); box.append(head.panel);
  head.body.append(el('p', 'tc-line', `${esc([spec(car), car.driver || 'no driver known'].join(', '))}.${car.plate ? ` <a class="lnk" href="${href('vehicle', car.plate)}">Open the car’s own page</a>` : ''}`));
  facts = el('div', 'tc-facts'); facts.dataset.fx = 'keep'; head.body.append(facts); drawFacts();

  const p = panel('Control', null, 'tesla-do'); box.append(p.panel);
  const stop = !ctl ? 'Whether this car can be controlled could not be read. Open the page again.' : !car.can ? car.why : !ctl.on ? 'Control is turned off, so nothing can be sent. An Owner turns it on under “All Teslas”.' : !ctl.key.ok ? ctl.key.why : null;
  const pn = personNote();
  if (stop) p.body.append(say(stop, 'warn'));
  if (pn) p.body.append(pn);
  if (stop || pn) { drawSent(); return; }

  const wake = el('label', 'g-tickrow', `<input type="checkbox" checked><span>If it is asleep, wake it first<span class="dim">It takes up to 45 seconds and costs about US$0.02.</span></span>`); keep(wake);
  const says = el('div', 'tc-says'); says.setAttribute('role', 'status'); const btns = []; let busy = false;
  p.body.append(says, wake);
  const lock = (on) => { busy = on; for (const b of btns) b.disabled = on; };
  const fire = async (a, args, form) => {
    if (busy) return; lock(true); if (form) form.remove();
    const words = actionWords(a.code, args); says.innerHTML = `<p class="tc-line"><b>${esc(words)}</b> <span class="tc-going">Sending it</span></p>`; says.scrollIntoView?.({ block: 'nearest' });
    const r = await send('/api/tesla/commands', { action: a.code, plates: [car.plate], args, wake: wake.querySelector('input').checked, agreed: !!a.ask });
    if (!alive(gen)) return;
    if (r.error) { says.innerHTML = ''; says.append(say(r.error, 'err')); lock(false); return; }
    const show = (rows) => { says.innerHTML = oldAnswer(r) + rows.map((x) => `<p class="tc-line" data-fx="keep"><b>${esc(x.words)}</b> ${endHtml(x)}</p>`).join(''); };
    show(r.commands); const ended = await follow(r.batch, gen, show); if (!alive(gen)) return;
    if (!ended) says.append(say('It is taking longer than it should. Its end will be in the list below.', 'warn'));
    lock(false); if (await get() && car) { drawFacts(); drawSent(); }
  };
  for (const [g, title] of GROUPS) {
    const acts = ACTIONS.filter((a) => a.group === g && canDo(a.cap)); if (!acts.length) continue;
    const sec = el('div', 'tc-group'); sec.dataset.group = g; sec.append(el('h4', 'tc-h', esc(title))); const row = el('div', 'tc-btns'); sec.append(row); p.body.append(sec);
    for (const a of acts) {
      const b = el('button', 'btn', esc(a.label)); b.type = 'button'; b.dataset.act = a.code; if (a.note) b.title = a.note; btns.push(b); row.append(b);
      b.onclick = () => {
        const was = p.body.querySelector('.tc-ask'); const same = was?.dataset.act === a.code; was?.remove(); if (same) return;
        if (!a.args && !a.ask) { fire(a, {}); return; }
        const f = el('div', 'gr-ask tc-ask'); f.dataset.act = a.code; f.append(keep(el('p', 'tc-line', `<b>${esc(a.label)}: ${esc(car.plate)}.</b>${a.ask ? ` ${esc(a.ask)}` : ''}`)));
        const fields = el('div', 'tc-args'); f.append(fields); const args = argFields(fields, a); if (a.note && !a.ask) f.append(el('p', 'cap', esc(a.note)));
        const go = el('button', 'btn primary', esc(a.label)); go.type = 'button'; go.dataset.go = a.code; go.onclick = () => fire(a, args(), f);
        const no = el('button', 'btn', 'Cancel'); no.type = 'button'; no.onclick = () => { f.remove(); b.focus(); }; const acts2 = el('div', 'tc-row'); acts2.append(go, no); f.append(acts2);
        sec.append(f); (f.querySelector('input,select') || go).focus();
      };
    }
  }
  p.body.append(el('p', 'cap', `Most commands cost less than one US cent, and at most ${usd(mostUsd('unlock', { wake: true }), 3)} with a wake-up. What opens the car or starts it is sent only while it is parked, and asks you to confirm it is you.`));
  drawSent();
}

export async function renderTeslaControl(root, param = null) {
  const gen = currentGen(); root.innerHTML = '';
  if (param) await renderCar(root, String(param).toUpperCase(), gen); else await renderList(root, gen);
}
