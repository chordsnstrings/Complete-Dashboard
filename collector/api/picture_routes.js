/* PICTURES THAT BELONG TO A CAR OR TO A PERSON, not to cash.
   ─────────────────────────────────────────────────────────────────────────
   RUN (docs/RUN-PLAN.md), 2026-12-28. One store holds every proof
   (driver_ledger_receipt, schema_v78: the bytes under their own fingerprint,
   twelve months). Its one address, POST /api/ledger/receipt, is the cash desk's:
   it asks for the right to record cash. A handover's photographs and signatures,
   and the picture of a renewed card, went through it too, so Operations and the
   Technician, who are the people standing at the car, were refused with the one
   word "withheld" and could not save the form at all.

   Same store, same rule, two more doors. The door decides who may send and who
   may look:
     car     whoever may record at the car (garage.record), or set a paper aside
             (finding.own, which Safety holds); read by whoever sees cars
     person  whoever may write an HR fact (drivers.categorise) or a note about a
             driver (finding.own, api/hr_routes.js); read by HR. A supervisor reads
             the paper of a note at /api/driver-notes/picture/ and no other one
     cash    whoever takes cash from a driver for Accounts to accept (cash.take,
             api/cash_taken_routes.js): the signed paper of it. Read back by the
             person who took that cash, and by nobody else here; Accounts reads
             it at the cash desk's own address

   A picture is given back only when a record of that kind points at it, so this
   door never opens a bank slip or a photograph of somebody holding money. */
import express from 'express';
import { createHash } from 'node:crypto';
import { signedInActor } from './access/actor.js';
import { SUPERVISORS } from './ledger_routes.js';
import { fileTypeOf } from './garage_routes.js';

export const PICTURE_TYPES = Object.freeze(['image/jpeg', 'image/webp', 'image/png', 'application/pdf']);
const body = express.raw({ type: PICTURE_TYPES, limit: '4mb' });

/* Every column that may point at a picture, by door. A new kind of record that
   takes a picture adds its line here; test/names_and_pictures.test.mjs tries the car's. */
export const POINTS_AT = Object.freeze({
  car: [
    'SELECT 1 FROM car_handover WHERE from_signed = $1 OR to_signed = $1',
    'SELECT 1 FROM car_handover h, jsonb_each_text(h.photos) p WHERE p.value = $1',
    'SELECT 1 FROM car_handover_mark WHERE photo_sha = $1',
    'SELECT 1 FROM car_paper WHERE receipt_sha = $1',
    'SELECT 1 FROM fine_notice WHERE receipt_sha = $1',
    'SELECT 1 FROM fine_change WHERE receipt_sha = $1',
    /* A bill for spare parts: Operations and the Technician send it. */
    `SELECT 1 FROM cost_entry WHERE receipt_sha = $1 AND category = 'parts_stock'`,
  ],
  person: [
    'SELECT 1 FROM person_paper WHERE receipt_sha = $1',
    'SELECT 1 FROM driver_note WHERE receipt_sha = $1 OR signed_sha = $1',
  ],
  cash: [
    `SELECT 1 FROM ledger_ask WHERE receipt_sha = $1 AND type_code = 'cash_deposit' AND ($2::text IS NULL OR lower(entered_by) = lower($2))`,
  ],
});
const DOORS = Object.keys(POINTS_AT);

export function pictureRoutes(app, { q, wrap }) {
  const door = (kind) => {
    const save = wrap(async (req, res) => {
      res.set('Cache-Control', 'no-store');
      const signed = signedInActor(req);
      const by = signed || String(req.query.by || '').trim().toLowerCase();
      if (!signed && !SUPERVISORS.includes(by)) return res.status(400).json({ error: 'Say who is sending this picture: choose your name in the form.' });
      const type = String(req.get('content-type') || '').split(';')[0].trim().toLowerCase();
      const bytes = Buffer.isBuffer(req.body) && req.body.length ? req.body : null;
      if (!PICTURE_TYPES.includes(type)) return res.status(415).json({ error: 'Send a photo (JPEG, PNG or WebP) or a PDF.' });
      if (!bytes) return res.status(400).json({ error: 'The picture arrived empty. Choose it again.' });
      if (fileTypeOf(bytes) !== type) return res.status(415).json({ error: 'That file is not what its name says. Send a photo or a PDF.' });
      const sha = createHash('sha256').update(bytes).digest('hex');
      /* The same bytes are kept once, and the twelve months start again. */
      const [row] = await q(
        `INSERT INTO driver_ledger_receipt AS r (sha256, bytes, content_type, byte_len, uploaded_by, uploaded_ip, expires_on)
         VALUES ($1,$2,$3,$4,$5,$6, ((now() AT TIME ZONE 'Asia/Dubai')::date + interval '12 months')::date)
         ON CONFLICT (sha256) DO UPDATE SET expires_on = greatest(r.expires_on, EXCLUDED.expires_on)
         RETURNING to_char(expires_on, 'YYYY-MM-DD') AS expires_on, (xmax <> 0) AS held`, [sha, bytes, type, bytes.length, by, req.ip || null]);
      return res.json({ ok: true, sha256: sha, byte_len: bytes.length, content_type: type, expires_on: row.expires_on, already_held: row.held });
    });
    const show = wrap(async (req, res) => {
      res.set('Cache-Control', 'private, no-store');
      res.set('X-Content-Type-Options', 'nosniff');
      const sha = String(req.params.sha || '').toLowerCase();
      if (!/^[0-9a-f]{64}$/.test(sha)) return res.status(400).json({ error: 'That is not one of our pictures.' });
      const points = POINTS_AT[kind].length ? await q(`SELECT 1 AS yes WHERE ${POINTS_AT[kind].map((s) => `EXISTS (${s})`).join(' OR ')}`, kind === 'cash' ? [sha, signedInActor(req)] : [sha]) : [];
      if (!points.length) return res.status(404).json({ error: 'No record here points at that picture.' });
      const [f] = await q(`SELECT bytes, content_type, to_char(expires_on, 'YYYY-MM-DD') AS expires_on, expires_on < (now() AT TIME ZONE 'Asia/Dubai')::date AS gone FROM driver_ledger_receipt WHERE sha256 = $1`, [sha]);
      if (!f) return res.status(404).json({ error: 'That picture is no longer kept. The record it belonged to stays.' });
      if (f.gone) return res.status(410).json({ error: `That picture was kept until ${f.expires_on}. The record it belonged to stays.`, expires_on: f.expires_on });
      res.set('Content-Type', f.content_type);
      res.set('Content-Security-Policy', "default-src 'none'; sandbox");
      if (f.content_type === 'application/pdf') res.set('Content-Disposition', 'attachment; filename="paper.pdf"');
      /* A list of fines as it was downloaded (sql/schema_v195.sql). */
      if (f.content_type === 'application/vnd.ms-excel') res.set('Content-Disposition', 'attachment; filename="fines.xls"');
      return res.end(Buffer.from(f.bytes));
    });
    return { save, show };
  };
  const car = door('car'); const person = door('person'); const cash = door('cash');
  app.post('/api/picture/car', body, car.save);
  app.get('/api/picture/car/:sha', car.show);
  app.post('/api/picture/person', body, person.save);
  app.get('/api/picture/person/:sha', person.show);
  app.post('/api/picture/cash', body, cash.save);
  app.get('/api/picture/cash/:sha', cash.show);
}
export { DOORS };
