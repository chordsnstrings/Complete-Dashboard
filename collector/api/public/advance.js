/* RECORD › ADVANCE OR DEDUCTION — the one form for what a driver owes the
   fleet, or has paid back.
   ─────────────────────────────────────────────────────────────────────
   The nine kinds stood in one row of chips on 2026-12-25: money handed to a
   driver, tolls and fines he owes, what he pays back, and a write-off, with
   nothing to say which way each one moves his balance. They are two groups
   here, each named by what it does. The server applies the sign
   (sql/schema_v78.sql ledger_type.direction); this page only says it.

   The report — who owes what, and how that stands against the limit — is
   Finance › Advances (./advances.js). It links here; it has no form.
   Address: #advance/p<person>/<amount> opens on a driver. */
import { el, panel, note, loading, money, dateStr } from './ui.js';
import { api, state, personIdOf, currentGen, alive } from './data.js';
import { entryForm } from './entry_form.js';
import { loadPeople } from './deposit_core.js';
import { plainDays } from './cost_ui.js';
import { entriesTable } from './record_parts.js';
import { formLine, formLink } from './money_parts.js';
import { waitingPanel } from './cashwait.js';

const ADDS = 'Adds to what the driver owes (+)';
const CUTS = 'Reduces what the driver owes (−)';
/* `needs_proof: false` mirrors the registry: a photo is asked for where money
   or goods changed hands, not where the entry records a decision or a figure
   read off a statement. The server decides on its own copy. */
const CASH = ['cash', 'Cash from the office']; const BANK = ['bank', 'Bank transfer'];
export const KINDS = [
  { code: 'cash_advance', grp: ADDS, label: 'Cash advance', hint: 'Cash given to the driver.', ways: [CASH, BANK, ['cash_in_hand', 'Kept from the cash the driver holds']], way: 'cash' },
  { code: 'salary_advance', grp: ADDS, label: 'Salary advance', hint: 'Part of a coming salary, paid early.', ways: [CASH, BANK] },
  { code: 'charging_advance', grp: ADDS, label: 'Charging advance', hint: 'Charging the fleet paid for the driver.', ways: [CASH, BANK, ['third_party', 'On the charging account']] },
  { code: 'salik', grp: ADDS, label: 'Salik / tolls', needs_proof: false, hint: 'Tolls he owes, read off a statement.' },
  { code: 'traffic_fine', grp: ADDS, label: 'Traffic fine', needs_proof: false, hint: 'A fine that is his to pay.' },
  { code: 'damage', grp: ADDS, label: 'Damage / insurance excess', needs_proof: false, hint: 'His share of a repair or an insurance claim.' },
  { code: 'repayment', grp: CUTS, label: 'Repayment', hint: 'Money the driver pays back.', ways: [['cash', 'Cash to the office'], BANK] },
  { code: 'refund', grp: CUTS, label: 'Refund to driver', hint: 'Money the fleet gives back to the driver.', ways: [CASH, BANK] },
  { code: 'writeoff', grp: CUTS, label: 'Write-off (bad debt)', needs_proof: false, hint: 'An amount the fleet will not collect.' },
];

export async function renderAdvance(root) {
  root.innerHTML = '';
  const gen = currentGen();
  const form = panel('Record an advance or deduction', 'One entry each time. Give the amount as a plain number.', 'advance-form');
  const done = panel('Recorded lately', 'The newest twenty entries.', 'advance-lately');
  const waits = el('div');
  root.append(form.panel, waits, done.panel);
  loading(form.body); loading(done.body);

  const waiting = () => waitingPanel(waits, { done: async (o) => { await Promise.all([waiting(), lately()]); if (o?.sentence) { const n = note(plainDays(o.sentence), 'ok'); n.dataset.fx = 'keep'; waits.prepend(n); } } });
  const lately = async () => {
    const reg = await api('/api/ledger/entries').catch(() => null);
    if (!alive(gen)) return;
    done.body.innerHTML = '';
    if (!reg?.entries) { done.body.append(note('The entries could not be read.', 'bad')); return; }
    const codes = new Set(KINDS.map((k) => k.code));
    const rows = reg.entries.filter((e) => codes.has(e.type_code)).slice(0, 20);
    done.body.append(rows.length ? entriesTable(rows, { sortId: 'lately' })
      : note('No advance or deduction has been recorded for any driver yet.'));
    const to = formLink('advances', 'See what every driver owes');
    if (to) done.body.append(formLine(to));
  };
  const [folk, book] = await Promise.all([loadPeople(), api('/api/ledger/advance-book').catch(() => null)]);
  if (!alive(gen)) return;
  form.body.innerHTML = '';
  if (!folk.ok) form.body.append(note(folk.error, 'bad'));
  else {
    const rows = new Map((book?.rows || []).map((r) => [String(r.person_id), r]));
    const people = (folk.people || []).filter((p) => p.name);
    const person_id = personIdOf(state.param);
    if (!people.length) form.body.append(note('No driver is on record yet, so there is nobody to record against.', 'warn'));
    else {
      entryForm(form.body, { types: KINDS, people, onSaved: () => Promise.all([waiting(), lately()]),
        preset: person_id ? { person_id, amount: Number(state.sub) || null } : null,
        about: (p) => aboutDriver(rows.get(String(p.person_id)), book) });
    }
  }
  await Promise.all([waiting(), lately()]);
}

/* What the desk needs before it lends: what he owes, and where that puts him.
   Every figure is the advance book's own (api/driver_accounts.js). */
function aboutDriver(r, book) {
  if (!book) return 'What he owes now could not be read.';
  if (!r) return 'Nothing is recorded against him, and he had no trip in the last 90 days.';
  const owes = r.entries ? `He owes ${money(r.net_owed)}${r.last_entry_on ? `, last entry ${dateStr(r.last_entry_on)}` : ''}.` : 'Nothing is recorded against him yet.';
  const x = r.exposure_pct == null ? `His exposure is not known: ${r.exposure_absent_reason}.` : `His exposure is ${r.exposure_pct}%.`;
  const lim = book.limit ? ` The advance limit is ${book.limit.pct}%${r.status === 'over' ? ', and he is over it' : ''}.` : ' No advance limit is set.';
  return `${owes} ${x}${lim}`;
}
export const aboutText = aboutDriver;
