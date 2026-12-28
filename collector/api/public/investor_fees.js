/* INVESTOR FEES — what each investor pays the company every month.
   ──────────────────────────────────────────────────────────────────────────
   docs/MASTER-PLAN.md stage 2; api/investor_routes.js, sql/schema_v151.sql.
   An investor keeps his own fares and pays the company one fixed amount a
   month. That amount is entered here, on the page where he is marked
   Investor, by the people who may mark him. It is its own income line on the
   Income Statement.

   NOTHING IS EVER OVERWRITTEN. Another amount from a later day is a new fee
   (close the old one first with a last day); a wrong one is corrected by an
   entry that names it, and both stay on this list.

   WHILE NOBODY IS OR WAS AN INVESTOR THERE IS NO PANEL AT ALL. */
import { el, esc, panel, note, tableFrom, entity, pill, money, countOf, dayFields } from './ui.js';
import { api, personAddr } from './data.js';
import { post, hides } from './access.js';

const day = (d) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
let said = null;

/** What one entry is today, in words. */
export function feeState(f, today) {
  if (f.monthly_aed == null) return ['Marks a mistake', 'dim'];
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
  const without = now.filter((x) => x.monthly_aed == null);
  if (without.length && !hides('CASH')) p.body.append(note(`${countOf(without.length, 'investor')} with no fee in force today: ${without.map((x) => x.name).join(', ')}. The Income Statement cannot add it until it is entered.`, 'warn'));

  const rows = d.people.flatMap((x) => x.fees.map((f) => ({ ...f, person: x })));
  /* The category form's own look, on a box around this one. */
  const box = el('div', 'dcat-form');
  const form = el('form');
  box.append(form);
  const draw = (fixing = null) => {
    form.innerHTML = `
      <p class="cap" id="inf-what">${fixing ? `Correcting entry ${fixing.id} of ${esc(fixing.person.name)}: ${esc(money(fixing.monthly_aed))} a month from ${esc(day(fixing.starts_on))}. Both entries stay on record.` : 'A new fee. To change an amount later, give the old fee a last day first.'}</p>
      <div class="dcf-grid">
        <label>Investor <select name="person_id" required${fixing ? ' disabled' : ''}>${(fixing ? [fixing.person] : now).map((x) => `<option value="${x.person_id}">${esc(x.name)}</option>`).join('')}</select></label>
        <label>Monthly fee (AED) <input type="number" name="monthly_aed" min="0.01" step="0.01" required value="${fixing ? fixing.monthly_aed : ''}"></label>
        <label>First day <input type="date" name="starts_on" required value="${fixing ? fixing.starts_on : ''}"></label>
        <label>Last day <input type="date" name="ends_on" value="${fixing?.ends_on || ''}"></label>
        <label class="wide">Note <input type="text" name="note" maxlength="500" placeholder="${fixing ? 'What was wrong with it' : 'Optional'}"></label>
      </div>
      <p class="cap">Leave Last day empty while the fee still runs.</p>
      <div class="dcf-act"><button type="submit" class="btn primary">${fixing ? 'Save the correction' : 'Save the fee'}</button>
        ${fixing ? '<button type="button" class="btn" id="inf-drop">It should not be here at all</button> <button type="button" class="btn" id="inf-close">Cancel</button>' : ''}</div>
      <div id="inf-out"></div>`;
    dayFields(form);
    const f = (n) => form.elements.namedItem(n);
    const send = async (body) => {
      const out = form.querySelector('#inf-out');
      out.innerHTML = '';
      try {
        const r = await post('/api/driver-category/investor-fees', body);
        said = body.remove ? `Entry ${body.replaces_id} of ${r.name} is marked as a mistake. It counts no more.` : `Saved for ${r.name}: ${money(body.monthly_aed)} a month from ${day(body.starts_on)}.`;
        redraw();
      } catch (e) { out.append(note(e.body?.detail || e.message || String(e), 'bad')); }
    };
    form.onsubmit = (ev) => {
      ev.preventDefault();
      send({ person_id: Number(fixing ? fixing.person.person_id : f('person_id').value), monthly_aed: Number(f('monthly_aed').value),
        starts_on: f('starts_on').value, ends_on: f('ends_on').value || null, note: f('note').value.trim() || null, ...(fixing ? { replaces_id: fixing.id } : {}) });
    };
    if (fixing) {
      form.querySelector('#inf-close').onclick = () => draw();
      form.querySelector('#inf-drop').onclick = () => send({ person_id: fixing.person.person_id, remove: true, replaces_id: fixing.id, note: f('note').value.trim() || null });
    }
  };

  if (rows.length) {
    p.body.append(tableFrom(rows, [
      { label: 'Investor', key: 'name', render: (r) => entity('driver', personAddr(r.person.person_id), r.person.name) },
      { label: 'Monthly fee (AED)', key: 'monthly_aed', num: true, render: (r) => (r.monthly_aed == null ? '<span class="ent-off" title="this entry only marks another one as a mistake">—</span>' : money(r.monthly_aed).replace('AED ', '')) },
      { label: 'First day', key: 'starts_on', render: (r) => esc(day(r.starts_on)) },
      { label: 'Last day', key: 'ends_on', absent: 'no fee here has a last day yet', render: (r) => (r.ends_on ? esc(day(r.ends_on)) : 'still running') },
      { label: 'State', key: '_state', render: (r) => pill(...feeState(r, d.today)) },
      { label: 'Entry', key: 'id', render: (r) => `${r.id}${r.replaces_id ? ` <small class="dim">corrects ${r.replaces_id}</small>` : ''}<br><small class="dim">${esc(r.set_by || '')}, ${esc(day(r.set_at.slice(0, 10)))}</small>` },
      { label: 'Note', key: 'note', render: (r) => esc(r.note || '') },
      ...(editable ? [{ label: '', key: '_act', render: (r) => (r.stands && r.monthly_aed != null ? `<button type="button" class="btn" data-fee="${r.id}">Correct</button>` : '') }] : []),
    ]));
    p.body.addEventListener('click', (e) => {
      const b = e.target.closest?.('[data-fee]');
      if (b) { draw(rows.find((r) => r.id === Number(b.dataset.fee))); form.scrollIntoView({ block: 'nearest' }); }
    });
  } else p.body.append(el('p', 'cap', 'No fee has been entered yet.'));
  if (editable && (now.length || rows.length)) { p.body.append(box); draw(); }
  if (said) { p.body.append(note(said, 'ok')); said = null; }
  return p;
}
