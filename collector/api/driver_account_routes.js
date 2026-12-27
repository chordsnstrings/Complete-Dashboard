/* GET /api/ledger/advance-book        — net owed, cash held, exposure, one row a driver
                                         (?person_id= for one of them)
   GET /api/ledger/payroll?month=      — one month's recorded pay, one row a driver
   GET /api/ledger/import/history      — every spreadsheet import, newest first
   ─────────────────────────────────────────────────────────────────────
   Reads only (api/driver_accounts.js holds the arithmetic and the reasons).
   Never cached: a supervisor saves an entry and looks for it here. */
import { advanceBook, payrollMonth } from './driver_accounts.js';
import { STANDING } from './cash_held.js';
import { makeNetSplit } from './net_split.js';
import { dubaiToday } from '../src/card_notes.js';

export function driverAccountRoutes(app, { q, wrap, F, W }) {
  const netSplit = makeNetSplit({ q, F, W });
  app.get('/api/ledger/advance-book', wrap(async (req, res) => {
    res.set('Cache-Control', 'no-store');
    const person = req.query.person_id == null || req.query.person_id === '' ? null : Number(req.query.person_id);
    if (person != null && !(Number.isSafeInteger(person) && person > 0)) return res.status(400).json({ error: 'person_id must be a person’s number' });
    res.json(await advanceBook(q, netSplit, { person }));
  }));

  app.get('/api/ledger/payroll', wrap(async (req, res) => {
    res.set('Cache-Control', 'no-store');
    const month = String(req.query.month || dubaiToday().slice(0, 7));
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return res.status(400).json({ error: 'month must be written YYYY-MM' });
    res.json(await payrollMonth(q, netSplit, { month }));
  }));

  /* An import is found by its batch. The rows still standing are counted
     apart from the rows written, because an entry can be corrected later. */
  app.get('/api/ledger/import/history', wrap(async (req, res) => {
    res.set('Cache-Control', 'no-store');
    const rows = await q(`SELECT l.import_batch AS batch, count(*)::int AS rows, count(*) FILTER (WHERE ${STANDING('l')})::int AS standing,
              count(DISTINCT l.person_id)::int AS drivers, max(l.entered_by) AS entered_by,
              to_char(min(l.entered_at) AT TIME ZONE 'Asia/Dubai', 'YYYY-MM-DD HH24:MI') AS imported_at,
              to_char(min(l.effective_on), 'YYYY-MM-DD') AS first_day, to_char(max(l.effective_on), 'YYYY-MM-DD') AS last_day,
              sum(abs(l.amount))::float AS amount, array_agg(DISTINCT t.label ORDER BY t.label) AS types
         FROM driver_ledger l JOIN ledger_type t ON t.code = l.type_code
        WHERE l.entry_source = 'import' AND l.import_batch IS NOT NULL
        GROUP BY 1 ORDER BY min(l.entered_at) DESC, 1 LIMIT 200`);
    res.json({ imports: rows, absent_reason: rows.length ? null : 'No import has been made.' });
  }));
}
