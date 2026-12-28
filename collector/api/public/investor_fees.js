/* INVESTOR FEES — what each investor pays the company every month.
   ──────────────────────────────────────────────────────────────────────────
   docs/MASTER-PLAN.md stage 2; api/investor_routes.js, sql/schema_v151.sql.
   An investor keeps their own fares and pays the company one fixed amount a
   month. It is its own income line on the Income Statement.

   FINANCE ENTERS IT, ANOTHER PERSON APPROVES IT (RUN, findings M14 and Mb3).
   Whoever marked a driver Investor used to enter the amount too, so Operations
   and HR, who are not shown it, could change it and Finance could not. The form
   is offered to nobody who is not shown the amount; everybody else reads who
   enters it. An amount that waits says so, and the one before it stays in force.

   NOTHING IS EVER OVERWRITTEN. Another amount from a later day is a new fee
   (close the old one first with a last day); a wrong one is corrected by an
   entry that names it, and both stay on this list.

   WHILE NOBODY IS OR WAS AN INVESTOR THERE IS NO PANEL AT ALL. */
import { el, esc, panel, note, tableFrom, entity, pill, money, countOf } from './ui.js';
import { api, personAddr } from './data.js';
import { who, canDo, levelOf, hides } from './access.js';
import { input, select, digits } from './garage_ui.js';
import { checkLine, reasonForm, sendCost, mustRead, plainDays, whoName } from './cost_ui.js';
import { openUnder } from './recordcost.js';

const day = (d) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
let said = null;

/** What one entry is today, in words. */
export function feeState(f, today) {
  if (f.refused_by) return ['Turned down', 'dim'];
  if (f.waits) return ['Waits for a second person', 'warn'];
  if (f.mistake) return ['Marks a mistake', 'dim'];
  if (f.replaced_by) return [`Corrected by entry ${f.replaced_by}`, 'dim'];
  if (f.starts_on > today) return ['Starts later', 'warn'];
  if (f.ends_on && f.ends_on < today) return ['Ended', 'dim'];
  return ['In force', 'ok'];
}

/** The panel, put after `anchor`. `redraw` runs after a save. */
export async function investorFees(anchor, { editable, live, redraw }) {
  let d;
  try { d = await api(`/api/driver-category/investor-fees?_=${Date.now()}`); } catch (e) {
    if (!live() || e.status !== 403) return null;
    d = { today: null, people: null };
  }
  if (!live() || (d.people && !d.people.length)) return null;
  const p = panel('Investor fees', 'What each investor pays the company every month. They keep their own fares.', 'dcat-investor-fees');
  anchor.after(p.panel);
  if (!d.people) { p.body.append(note('Investor fees are not shown to your role.')); return p; }
  const now = d.people.filter((x) => x.is_investor);
  const without = now.filter((x) => !x.has_fee);
  if (without.length && !hides('CASH')) p.body.append(note(`${countOf(without.length, 'investor')} with no fee in force today: ${without.map((x) => x.name).join(', ')}. The Income Statement cannot add it until it is entered.`, 'warn'));

  const rows = d.people.flatMap((x) => x.fees.map((f) => ({ ...f, person: x })));
  /* Shown the amount, signed in, and holding the right: the server asks the same three. */
  const sees = who.signedIn && levelOf('CASH') === 'F'; const mayEnter = sees && canDo('cost.record'); const mayAnswer = sees && canDo('cost.approve');
  const P0 = '/api/driver-category/investor-fees'; const done = (o) => { said = o.sentence; redraw(); };
  const show = (box, o) => box.append(note(plainDays(o.sentence)));
  const box = el('div', 'depform g-form inf-form');
  const draw = (fixing = null) => {
    box.innerHTML = ''; box.append(el('p', 'g-formhead', fixing ? `Correct entry ${fixing.id} of ${esc(fixing.person.name)}: ${esc(money(fixing.monthly_aed))} a month from ${esc(day(fixing.starts_on))}` : 'Enter a monthly fee'));
    if (!fixing) box.append(el('p', 'cap', 'To change an amount from a later day, first give the old fee a last day.'));
    const g = el('div', 'g-grid'); box.append(g);
    const man = fixing ? null : select(g, 'Investor', now.map((x) => ({ code: String(x.person_id), label: x.name })), { value: String((without[0] || now[0])?.person_id ?? ''), key: 'inf-who' });
    const aed = input(g, 'Monthly fee (AED)', { mode: 'decimal', value: fixing ? String(fixing.monthly_aed) : '', key: 'inf-aed' });
    const from = input(g, 'First day', { type: 'date', value: fixing ? fixing.starts_on : '', key: 'inf-from' });
    const to = input(g, 'Last day', { type: 'date', value: fixing?.ends_on || '', key: 'inf-to', hint: 'Leave it empty while the fee still runs.' });
    const why = input(g, fixing ? 'What was wrong with it' : 'Note', { key: 'inf-note' });
    checkLine(box, { check: 'See what it does', save: fixing ? 'Save the correction' : 'Save the fee', cancel: fixing ? () => draw() : null,
      missing: () => [digits(aed.value) == null || !(Number(digits(aed.value)) > 0) ? 'Type the monthly fee.' : null, from.value ? null : 'Choose the first day.', fixing && why.value.trim().length < 3 ? 'Say what was wrong with it.' : null].filter(Boolean),
      ask: (m) => sendCost(P0, { ...m, person_id: Number(fixing ? fixing.person.person_id : man.value), monthly_aed: Number(digits(aed.value)), starts_on: from.value, ends_on: to.value || null, note: why.value.trim() || null, ...(fixing ? { replaces_id: fixing.id } : {}) }), show, done });
  };
  const act = (r) => (r.waits ? (mayAnswer ? `<div class="g-acts"><button type="button" class="btn g-act primary" data-do="approve" data-id="${r.id}">Approve</button><button type="button" class="btn g-act" data-do="refuse" data-id="${r.id}">Turn it down</button></div>` : '<span class="g-none">waits for a second person</span>')
    : r.stands && !r.mistake && mayEnter ? `<div class="g-acts"><button type="button" class="btn g-act" data-do="fix" data-id="${r.id}">Correct</button><button type="button" class="btn g-act" data-do="drop" data-id="${r.id}">It is a mistake</button></div>` : '<span class="g-none">nothing to do</span>');

  if (rows.length) {
    const t = tableFrom(rows, [
      { label: 'Investor', key: 'name', render: (r) => entity('driver', personAddr(r.person.person_id), r.person.name) },
      { label: 'Monthly fee (AED)', key: 'monthly_aed', num: true, render: (r) => (r.monthly_aed == null && !r.mistake ? '<span class="g-none">not shown to your role</span>' : r.mistake ? '<span class="ent-off" title="this entry only marks another one as a mistake">—</span>' : money(r.monthly_aed).replace('AED ', '')) },
      { label: 'First day', key: 'starts_on', render: (r) => esc(day(r.starts_on)) },
      { label: 'Last day', key: 'ends_on', absent: 'no fee here has a last day yet', render: (r) => (r.ends_on ? esc(day(r.ends_on)) : 'still running') },
      { label: 'State', key: '_state', render: (r) => pill(...feeState(r, d.today)) },
      { label: 'Entry', key: 'id', render: (r) => `${r.id}${r.replaces_id ? ` <small class="dim">corrects ${r.replaces_id}</small>` : ''}<br><small class="dim">${esc(whoName(r.set_by) || '')}, ${esc(day(r.set_at.slice(0, 10)))}</small>${r.approved_by ? `<br><small class="dim">approved by ${esc(whoName(r.approved_by))}, ${esc(day(r.approved_on))}</small>` : ''}` },
      { label: 'Note', key: 'note', render: (r) => esc([r.note, r.refused_by ? `${whoName(r.refused_by)} turned it down: ${r.refused_why}` : null].filter(Boolean).join('. ')) },
      ...(mayEnter || mayAnswer ? [{ label: 'Action', key: '_act', render: act }] : []),
    ], { cards: true, cardLead: 'name' });
    t.addEventListener('click', (e) => {
      const b = e.target.closest?.('button[data-do]'); if (!b) return; const r = rows.find((x) => String(x.id) === b.dataset.id);
      if (b.dataset.do === 'fix') { draw(r); box.scrollIntoView({ block: 'nearest' }); return; }
      openUnder(t, b, (host, cancel) => {
        if (b.dataset.do === 'approve') { const f = el('div', 'depform g-form'); host.append(f); f.append(el('p', 'g-formhead', esc(r.monthly_aed == null ? `Entry ${r.replaces_id} of ${r.person.name} stops counting?` : `${r.person.name} pays ${money(r.monthly_aed)} a month from ${day(r.starts_on)}${r.ends_on ? ` to ${day(r.ends_on)}` : ''}?`))); checkLine(f, { check: 'See what it does', save: 'Approve', cancel, ask: (m) => sendCost('/api/driver-category/investor-fees/answer', { ...m, id: r.id, answer: 'approve' }), show, done }); return; }
        const no = b.dataset.do === 'refuse';
        reasonForm(host, { title: no ? `Turn down ${r.monthly_aed == null ? 'taking an entry out' : money(r.monthly_aed)} for ${r.person.name}` : `Entry ${r.id} of ${r.person.name} should not be here at all`, hint: no ? 'Nothing changes. The entry stays on this list.' : 'It stops counting once a second person approves it.', save: no ? 'Turn it down' : 'Mark it as a mistake', cancel, done,
          send: (x) => (no ? sendCost('/api/driver-category/investor-fees/answer', { ...x, id: r.id, answer: 'refuse' }) : sendCost(P0, { by: x.by, dry_run: false, person_id: r.person.person_id, remove: true, replaces_id: r.id, note: x.why })) });
      });
    });
    p.body.append(t);
  } else p.body.append(el('p', 'cap', 'No fee has been entered yet.'));
  if (mayEnter && (now.length || rows.length)) { p.body.append(box); draw(); }
  else if (editable) p.body.append(mustRead('Finance enters these amounts, and a second person approves each one.'));
  if (said) { p.body.append(note(plainDays(said), 'ok')); said = null; }
  return p;
}
