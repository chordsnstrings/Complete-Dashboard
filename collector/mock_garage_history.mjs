/* THE GARAGE'S OLD RECORDS, MADE UP: /api/garage/history for the practice
   server and the browser suites. A file is really read here, by the server's
   own reader and with its own refusals (api/garage_history_routes.js), so the
   made-up sheets the suites send behave as a real one would. What is kept is in
   memory, until the process ends. */
import express from 'express';
import { readHistory, statedAgrees, loadSays } from './api/garage_history_routes.js';
import { HISTORY_KINDS, NO_CAR } from './src/garage_history.js';
import { dubaiDay } from './api/public/tz.js';

const squash = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '');
export function mountGarageHistoryMocks(app, G) {
  const today = () => dubaiDay(); let ids = 60; const loads = []; const madeBy = new Map();
  const shape = ({ garages, ...l }) => ({ ...l, visits: G.visits.filter((v) => madeBy.get(v.id) === l.id && !v.voided).length });
  const live = (kind) => loads.find((l) => l.kind === kind && !l.undone_on);
  app.get('/api/garage/history', (_, r) => r.json({ loads: [...loads].reverse().map(shape), standing: { invoices: live('invoices')?.id ?? null, log: live('log')?.id ?? null } }));
  const answer = (r, e) => { if (!e.status) throw e; return r.status(e.status).json({ ok: false, error: 'invalid', detail: e.message, ...e.extra }); };
  const no = (r, detail, x = {}) => r.status(409).json({ ok: false, error: 'conflict', detail, ...x });
  const garageOf = (name, made) => { let g = G.garages.find((x) => squash(x.name) === squash(name)); if (!g) { g = { id: G.next(), name, kind: 'general', contact_name: null, contact_phone: null, notes: 'Added from the old records.', retired_at: null, places: [] }; made.push(g); G.garages.push(g); } return g.id; };
  app.post('/api/garage/history', express.raw({ type: '*/*', limit: '4mb' }), (req, r) => {
    let b; try { b = JSON.parse(String(req.query.about || '{}')); } catch { b = {}; }
    const K = HISTORY_KINDS[b.kind]; if (!K) return r.status(400).json({ ok: false, error: 'invalid', detail: 'Say whether the file is the old invoices or the team\u2019s log.' });
    if (live(b.kind)) return no(r, `${K.label} were already loaded. They are loaded once. Undo that load first if it was wrong.`);
    if (b.kind === 'log' && !live('invoices') && b.no_invoices !== true) return no(r, 'Load the old invoices first. A job in the log is joined to its invoice by the car and the invoice number.', { ask_no_invoices: true });
    try {
      const { file, got, says } = readHistory(b.kind, req.body, b, today());
      if (!says) return r.json({ ok: true, dry_run: true, step: 'columns', file });
      if (b.step === 'read') return r.json({ ok: true, dry_run: true, step: 'read', file, reading: says });
      const { undatedDay } = statedAgrees(b.kind, b, says, today(), { file, reading: says });
      const fresh = []; const added = []; const id = loads.length + ids; let lines = 0; let joined = 0;
      const put = (v) => { const x = G.base({ id: G.next(), kind: 'maintenance', state: 'back', in_at: `${v.day}T08:00:00.000Z`, back_at: `${v.day}T08:00:00.000Z`, opened_by: b.by, ...v.o }); fresh.push(x); return x; };
      for (const k of got.kept) {
        const day = k.day || undatedDay; const reason = k.words || null; const gid = k.garage ? garageOf(k.garage, added) : null;
        if (b.kind === 'log') {
          const inv = k.number && G.invoices.find((i) => !i.voided && squash(i.number) === squash(k.number) && G.visits.some((v) => v.id === i.visit_id && v.plate === k.plate && v.history));
          if (inv) { joined += 1; if (b.dry_run === false) Object.assign(G.visits.find((v) => v.id === inv.visit_id).history, { log_ref: k.ref, log_amount: k.amount }); continue; }
          put({ day, o: { plate: k.plate || NO_CAR, work_type: k.work_type, reason, garage_id: gid, history: { ref: k.ref, undated: !k.day, log_ref: k.ref, log_amount: k.amount } } }); continue;
        }
        const v = put({ day, o: { plate: k.plate || NO_CAR, work_type: k.lines[0].work_type, reason, garage_id: gid, history: { ref: k.ref, undated: !k.day, log_ref: null, log_amount: null } } }); lines += k.lines.length;
        if (b.dry_run === false) { const i = { id: G.next(), visit_id: v.id, garage_id: gid, number: k.number || `no number (${k.ref})`, invoice_date: k.day, total_incl: k.total, voided: null }; G.invoices.push(i);
          for (const l of k.lines) G.lines.push({ ...G.lines[0], id: G.next(), visit_id: v.id, invoice_id: i.id, work_type: l.work_type, description: l.words, quantity: 1, parts: l.parts, labour: 0, vat: l.vat, warranty_months: null, warranty_km: null, voided: null, added_by: b.by, added_at: new Date().toISOString() }); }
      }
      const made = { visits: fresh.length, joined, invoices: b.kind === 'invoices' ? got.kept.length : 0, lines };
      const out = { step: 'saved', id: null, file, reading: says, ...loadSays(b.kind, says, made, undatedDay, added.length) };
      if (b.dry_run !== false) { for (const g of added) G.garages.splice(G.garages.indexOf(g), 1); return r.json({ ok: true, dry_run: true, ...out }); }
      G.visits.push(...fresh); for (const v of fresh) { madeBy.set(v.id, id); G.events.push({ visit_id: v.id, at: new Date().toISOString(), by: b.by, what: 'opened', field: 'state', was: null, now: 'back', note: `History, from ${b.kind === 'log' ? 'the team\u2019s log' : 'the old invoices'}: ${v.history.ref}.` }); }
      loads.push({ id, kind: b.kind, file_name: file.name, documents: says.documents, kept: says.kept, total: says.total, left_out: says.left_out.map(({ refs, ...l }) => l), loaded_by: b.by, loaded_on: today(), undone_by: null, undone_on: null, undone_why: null,
        facts: { undated: says.undated, undated_day: undatedDay, no_car: says.no_car, garages_added: added.length, from: says.from, to: says.to, payments: b.payments || [], replaced: b.replaced || [], same: b.same || [], itemised: says.itemised?.invoices ?? null, whole: says.whole?.invoices ?? null, no_amount: says.no_amount ?? null },
        label: K.label, joined, garages: added });
      return r.json({ ok: true, dry_run: false, ...out, id });
    } catch (e) { return answer(r, e); }
  });
  app.post('/api/garage/history/undo', (req, r) => {
    const b = req.body || {}; const l = loads.find((x) => x.id === Number(b.id)); if (!l) return r.status(404).json({ ok: false, error: 'not_found', detail: 'There is no such load.' });
    if (l.undone_on) return no(r, 'That load was already undone.');
    if (l.kind === 'invoices' && live('log')) return no(r, 'Undo the team\u2019s log first: some of its jobs are written on these invoices.');
    if (String(b.why || '').trim().length < 3) return r.status(400).json({ ok: false, error: 'invalid', detail: 'Say why it is undone, in a few words.' });
    const mine = G.visits.filter((v) => madeBy.get(v.id) === l.id && !v.voided); const sentence = `${l.kept} ${HISTORY_KINDS[l.kind].noun}s come out. The visits stay, cancelled, with your reason.`;
    if (b.dry_run !== false) return r.json({ ok: true, dry_run: true, id: null, visits: mine.length, sentence });
    for (const v of mine) { v.voided = { at: new Date().toISOString(), by: b.by, reason: `The load of "${l.file_name}" was undone: ${b.why}` }; for (const x of [...G.lines, ...G.invoices]) if (x.visit_id === v.id) x.voided = v.voided; }
    for (const g of l.garages) g.retired_at = new Date().toISOString();
    Object.assign(l, { undone_by: b.by, undone_on: today(), undone_why: String(b.why).trim() });
    return r.json({ ok: true, dry_run: false, id: l.id, visits: mine.length, sentence });
  });
}
