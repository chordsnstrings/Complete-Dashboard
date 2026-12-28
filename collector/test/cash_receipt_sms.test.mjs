/* THE SMS RECEIPT FOR A CASH HAND-IN (src/cash_receipt_sms.js; D5, off by
   default; docs/WHERE-THE-MONEY-PLAN.md Phase 2).
   1. Off unless switched on: nothing is queued, whatever is recorded.
      REVERSION: default it 'on' in queueCashReceipt and the first check fails.
   2. On: one receipt per entry, to the number the other driver texts use, in
      the words the admin page quotes; a second call for the same entry adds
      nothing (dedupe on the entry id).
   3. A driver with no number is HELD with that reason, never guessed.
   4. The five-minute flush re-checks the switch: a receipt queued before the
      switch went off is held, not sent.
   5. The ledger write route calls the hook after a SAVED entry only — a dry
      run, which is rolled back, sends nobody a receipt for money not taken. */
import { PGlite } from '@electric-sql/pglite';
import express from 'express';
import { applySchema } from './schema.mjs';
import { mountAll } from './mount.mjs';
import { queueCashReceipt, receiptText } from '../src/cash_receipt_sms.js';
import { flushQueued } from '../src/driver_sms.js';
import { ledgerWriteRoutes } from '../api/ledger_routes.js';

let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? (pass++, console.log(`  ✓ ${n}`)) : (fail++, console.log(`  ✗ ${n} ${x}`)); };

const db = new PGlite();
await applySchema(db);
const q = (t, p = []) => db.query(t, p).then((r) => r.rows);
await q(`INSERT INTO driver (id, full_name) VALUES (1, 'Receipt Driver'), (2, 'No Number')`);
await q(`INSERT INTO driver_platform_id (platform, external_id, driver_id, basis) VALUES ('uber', 'U-R', 1, 'human'), ('uber', 'U-N', 2, 'human')`);
await q(`INSERT INTO driver_compliance (platform, driver_ext_id, phone) VALUES ('uber', 'U-R', '+971501234567')`).catch(async () => {
  /* The table's other columns, if any are required, are filled by its own
     defaults on the real schema; the insert above is the one the phone book
     reads (src/driver_sms.js loadPhoneBook). */
});
/* A fixed noon in Dubai: the receipt waits for 07:00 at night (quietUntil),
   so a test using the real clock fails whenever it runs after 22:00 Dubai. */
const NOON = new Date('2026-12-24T08:00:00Z');
const entry = (id, person_id = 1, type = 'cash_deposit') => ({ id, person_id, type, magnitude: 1500, effective_on: '2026-12-24' });
const rows = () => q(`SELECT kind, dedupe_key, person_id::int AS person_id, destination, message_text, status, hold_reason FROM sms_outbox ORDER BY id`);

console.log('\n1. off unless switched on');
{
  const r = await queueCashReceipt({ q, cfg: {}, entry: entry(11), now: NOON });
  check('no switch set: nothing queued', r.off === true && (await rows()).length === 0, JSON.stringify(r));
  const r2 = await queueCashReceipt({ q, cfg: { sms_receipt: 'off' }, entry: entry(11), now: NOON });
  check('switched off: nothing queued', r2.off === true && (await rows()).length === 0);
}

console.log('\n2. on: one receipt per entry');
{
  const r = await queueCashReceipt({ q, cfg: { sms_receipt: 'on' }, entry: entry(12), now: NOON });
  const [m] = await rows();
  check('queued to the driver’s number', r.status === 'queued' && m?.kind === 'cash_receipt' && m.destination === '971501234567', JSON.stringify([r, m]));
  check('in the words the admin page quotes', m?.message_text === receiptText(1500, '2026-12-24')
    && /^FleetMirror: we received AED 1,500\.00 of cash from you on 24 Dec\. Thank you\.$/.test(m?.message_text || ''), m?.message_text);
  const again = await queueCashReceipt({ q, cfg: { sms_receipt: 'on' }, entry: entry(12), now: NOON });
  check('the same entry twice queues one receipt', again.duplicate === true && (await rows()).length === 1);
  const other = await queueCashReceipt({ q, cfg: { sms_receipt: 'on' }, entry: entry(13, 1, 'cash_advance'), now: NOON });
  check('only a hand-in gets a receipt', other.skipped === true && (await rows()).length === 1);
}

console.log('\n2b. never for money nobody handed in, never at night');
{
  const noon = NOON;   // 12:00 Dubai
  const v = await queueCashReceipt({ q, cfg: { sms_receipt: 'on' }, entry: { ...entry(21), entry_source: 'verification' }, now: noon });
  check('a verification entry (proving the form on production) gets no receipt', v.skipped === true && v.why === 'verification', JSON.stringify(v));
  const old = await queueCashReceipt({ q, cfg: { sms_receipt: 'on' }, entry: { ...entry(22), effective_on: '2026-12-01' }, now: noon });
  check('a back-entry of an old hand-in gets no receipt', old.skipped === true && old.why === 'back_entry', JSON.stringify(old));
  await queueCashReceipt({ q, cfg: { sms_receipt: 'on' }, entry: entry(23), now: new Date('2026-12-24T19:30:00Z') });   // 23:30 Dubai
  const [night] = await q(`SELECT not_before FROM sms_outbox WHERE dedupe_key = 'cash_receipt:23'`);
  check('recorded at 23:30 Dubai, it waits for 07:00', new Date(night?.not_before).toISOString() === '2026-12-25T03:00:00.000Z', JSON.stringify(night));
  await queueCashReceipt({ q, cfg: { sms_receipt: 'on' }, entry: entry(24), now: noon });
  const [day] = await q(`SELECT not_before FROM sms_outbox WHERE dedupe_key = 'cash_receipt:24'`);
  check('recorded at noon, it goes at once', day && day.not_before === null, JSON.stringify(day));
  await q(`DELETE FROM sms_outbox WHERE dedupe_key IN ('cash_receipt:23', 'cash_receipt:24')`);
}

console.log('\n3. no number: held, with the reason');
{
  const r = await queueCashReceipt({ q, cfg: { sms_receipt: 'on' }, entry: entry(14, 2), now: NOON });
  const m = (await rows()).find((x) => x.dedupe_key === 'cash_receipt:14');
  check('held, not guessed', r.status === 'held' && m?.status === 'held' && m.destination === null && !!m.hold_reason, JSON.stringify(m));
}

console.log('\n4. the flush re-checks the switch');
{
  const sent = [];
  const send = async (x) => { sent.push(x); return { ok: true, messageId: 'm1' }; };
  const off = await flushQueued({ q, now: NOON, send, cfg: { sms_receipt: 'off' } });
  const m = (await rows()).find((x) => x.dedupe_key === 'cash_receipt:12');
  check('switched off since it was queued: held, nothing sent', sent.length === 0 && m.status === 'held' && m.hold_reason === 'switched_off', JSON.stringify([off, m]));
  await q(`INSERT INTO sms_outbox (kind, dedupe_key, person_id, destination, message_text, status) VALUES ('cash_receipt', 'cash_receipt:15', 1, '+971501234567', 'x', 'queued')`);
  await flushQueued({ q, now: NOON, send, cfg: { sms_receipt: 'on' } });
  check('switched on: sent', sent.length === 1 && sent[0].to === '+971501234567');
}

console.log('\n5. the ledger hook fires after a saved entry only');
{
  const db2 = new PGlite();
  await applySchema(db2);
  const { deps } = await mountAll(db2);
  const q2 = (t, p = []) => db2.query(t, p).then((r) => r.rows);
  await q2(`INSERT INTO driver (id, full_name) VALUES (1, 'Hook Driver')`);
  const fired = [];
  const app = express();
  app.use(express.json());
  ledgerWriteRoutes(app, { wrap: deps.wrap, tx: deps.tx, onCommitted: async (e) => { fired.push(e); } });
  const srv = app.listen(0);
  await new Promise((r) => srv.once('listening', r));
  const post = (body) => fetch(`http://127.0.0.1:${srv.address().port}/api/ledger/entry`, { method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ person_id: 1, type_code: 'salik', amount: 10, effective_on: '2026-12-24', entered_by: 'ahsan', note: 'Salik for a test trip on the twenty-fourth.', ...body }) }).then((r) => r.json());
  const dry = await post({});
  await new Promise((r) => setTimeout(r, 50));
  check('a dry run calls nobody', dry.ok === true && dry.dry_run === true && fired.length === 0, JSON.stringify(dry).slice(0, 200));
  const saved = await post({ dry_run: false });
  await new Promise((r) => setTimeout(r, 50));
  check('a saved entry calls the hook once, with the entry', saved.ok === true && fired.length === 1 && fired[0].id === saved.entry?.id,
    JSON.stringify([saved.ok, fired.length]));
  srv.close();
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
