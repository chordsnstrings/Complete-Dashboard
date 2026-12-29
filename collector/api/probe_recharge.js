/* GET /api/probe/charging/recharges — may we read how a wallet was recharged?
   ─────────────────────────────────────────────────────────────────────────
   The operator, 2026-12-28: "do you have the type of recharge? recharge source
   should give you data." We hold balances and charges and no top-up, so nothing
   here can say whether the office or the driver paid one (docs/COVERAGE.md,
   "How a wallet is recharged"). PowerDrive's own portal keeps it: its wallet
   history is filtered by exactly four kinds — a credit by an admin or manager,
   a debit by one, a recharge (a payment), a payment for a charge — and names
   who credited it. Whether OUR key may read that is not known, and a collector
   written against an address nobody has asked is a guess. So this asks, once,
   from the server that holds the key, and says what came back.

   GET only, through the collector's own client. The addresses are written here;
   nothing a caller sends reaches PowerDrive. The POST that shares a word with
   them (`…/payments/wallet-transaction/`, which MOVES money) is not here, and
   test/probe_recharge.test.mjs fails if it ever is.

   Out come statuses, field names, counts and totals per kind. Not a name, a
   phone, a remark, an id or a receipt: a wallet is "1", "2", "3", a remark is
   reduced to the words in SAFE_WORDS, and an error to its status and a sentence
   made of the same words. */
import { client, SOURCE } from '../src/sources/yocharge.js';
import { loadSettings, get } from '../src/settings.js';
import { pool } from '../src/db.js';
import { LINK_SQL } from './charging_routes.js';

/* The portal's own list, read from its public page code on 2026-12-28. */
export const KINDS = { CREDITED_BY_ADMIN: 'credit by an admin or manager', DEBITED_BY_ADMIN: 'debit by an admin or manager',
  RECHARGE: 'recharge (a payment)', TRANSACTION_PAYMENTS: 'payment for a charge' };
export const PATHS = { customer: '/open/v1/users/', history: '/v3/wallet-history/', payments: '/v3/payments/', totals: '/v3/wallets/gross-ledger/' };
export const WALLETS = 3;
const PAGE = 50;
/* A page is answered inside the platform's own limit or not at all: past this,
   what is left is reported as not asked. */
export const BUDGET_MS = 45_000;

const SAFE_WORDS = new Set(('a admin allowed amount an and are authentication authorized bonus by cashback charge charging credentials credit credited '
  + 'debit debited detail do does found for from fleet have hold in invalid is limit manager money not of page payment payments perform permission '
  + 'permitted promo promotional provided recharge recharged refund refunded release released request required requested session system to '
  + 'token top topup transaction transactions up user wallet were with you').split(' '));
export const safeWords = (s) => String(s ?? '').toLowerCase().split(/[^a-z]+/).filter(Boolean)
  .map((w) => (SAFE_WORDS.has(w) ? w : '…')).join(' ').replace(/…( …)+/g, '…').slice(0, 120);
const fieldsOf = (o) => (o && typeof o === 'object' && !Array.isArray(o) ? Object.keys(o).filter((k) => /^[a-z][a-z0-9_]{0,40}$/i.test(k)).sort().slice(0, 60) : null);
const num = (v) => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));
const r2 = (n) => Math.round(n * 100) / 100;
const dayOf = (v) => (v && !Number.isNaN(Date.parse(v)) ? new Date(Date.parse(v) + 4 * 3600e3).toISOString().slice(0, 10) : null);

/** One page of a wallet's history, as counts and totals. */
export function historyShape(j) {
  const rows = Array.isArray(j?.results) ? j.results : [];
  const by = new Map();
  for (const r of rows) {
    const type = ['CREDIT', 'DEBIT'].includes(String(r?.transaction_type).toUpperCase()) ? String(r.transaction_type).toUpperCase() : 'OTHER';
    const k = `${type}|${safeWords(r?.remarks)}`;
    const e = by.get(k) || { type, remark: safeWords(r?.remarks) || null, entries: 0, total: 0, named_who: 0, for_a_charge: 0 };
    e.entries += 1; e.total = r2(e.total + (num(r?.wallet_credits) ?? 0));
    if (r?.created_by && (typeof r.created_by !== 'object' || r.created_by.name)) e.named_who += 1;
    if (r?.transaction_id) e.for_a_charge += 1;
    by.set(k, e);
  }
  const days = rows.map((r) => dayOf(r?.created_at)).filter(Boolean).sort();
  return { entries_in_all: num(j?.count), read: rows.length, from: days[0] || null, to: days.at(-1) || null,
    fields: fieldsOf(rows[0]), kinds: [...by.values()].sort((a, b) => b.entries - a.entries).slice(0, 20) };
}

export async function runRecharges({ q, ycGet, now = () => Date.now(), wallets = WALLETS }) {
  const t0 = now(); const out = { asked: [], wallets: [], verdict: null };
  let refused = false;
  const ask = async (name, path, params) => {
    if (refused) return null;
    if (now() - t0 > BUDGET_MS) { out.asked.push({ what: name, status: null, why: 'not asked: out of time' }); return null; }
    try { const j = await ycGet(path, params); out.asked.push({ what: name, status: 200 }); return j; } catch (e) {
      let said = null; try { said = JSON.parse(e.detail).detail; } catch { /* a page, not an answer */ }
      out.asked.push({ what: name, status: e.status || null, why: e.status ? safeWords(said) || null : 'no answer in time' });
      /* A key refused once is refused for every wallet: do not knock again. */
      return null;
    }
  };
  /* Our own drivers' wallets, the ones charging most in the last fortnight. */
  const mine = await q(`WITH link AS (${LINK_SQL})
    SELECT u.yc_user_id FROM charging_user u JOIN link l ON l.yc_user_id = u.yc_user_id
      JOIN charging_session s ON s.yc_user_id = u.yc_user_id AND s.kwh > 0 AND s.started_at > now() - interval '14 days'
     WHERE NOT u.using_fleet_wallet GROUP BY 1 ORDER BY count(*) DESC, 1 LIMIT $1`, [wallets]);
  for (const [i, w] of mine.entries()) {
    const n = i + 1; const id = String(w.yc_user_id);
    const c = await ask(`wallet ${n}: the customer`, PATHS.customer, { role: 'END_USER', id });
    const u = (Array.isArray(c?.results) ? c.results : []).find((x) => String(x?.id) === id);
    const wallet = u?.wallets?.[0]?.id ?? null;
    const h = await ask(`wallet ${n}: its history`, PATHS.history, { user_id: id, wallet_id: wallet, page: 1, page_size: PAGE });
    const row = { wallet: n, wallet_fields: fieldsOf(u?.wallets?.[0]), history: h ? historyShape(h) : null, by_kind: null, totals_fields: null };
    if (h) {
      row.by_kind = {};
      for (const kind of Object.keys(KINDS)) {
        const k = await ask(`wallet ${n}: ${KINDS[kind]}`, PATHS.history, { user_id: id, wallet_id: wallet, remarks: kind, page: 1, page_size: 1 });
        row.by_kind[kind] = k ? num(k.count) : null;
      }
      const counts = Object.values(row.by_kind);
      /* A filter the server does not know is ignored, not refused: every kind
         then answers the whole history, and none of the counts means a thing. */
      const all = row.history.entries_in_all;
      row.filter_works = counts.some((x) => x == null) || all == null ? null : !(all > 0 && counts.every((x) => x === all));
      if (row.filter_works === false) row.by_kind = null;
    }
    const g = await ask(`wallet ${n}: its totals`, PATHS.totals, { user_id: id });
    if (g) { const d = g.data ?? g; row.totals_fields = { top: fieldsOf(d), own_wallet: fieldsOf(d?.retail_wallet), fleet_wallet: fieldsOf(d?.fleet_wallet) }; }
    out.wallets.push(row);
    /* The first wallet's history AND totals both refused: the key may not. */
    const st = (what) => out.asked.find((a) => a.what === `wallet 1: ${what}`)?.status;
    if (i === 0 && [401, 403].includes(st('its history')) && [401, 403].includes(st('its totals'))) refused = true;
  }
  refused = false;
  const p = await ask('the recharge payments, everybody\u2019s', PATHS.payments, { type: 'WALLET_RECHARGE', page: 1, page_size: 1 });
  out.payments = p ? { count: num(p.count), fields: fieldsOf(p.results?.[0]) } : null;
  const read = out.wallets.some((w) => w.history);
  out.verdict = !mine.length ? 'No wallet of ours has charged in the last 14 days, so no history was asked for.'
    : read ? 'Our key can read the wallet history: every top-up can be collected, with its kind.'
      : out.payments ? 'Our key can read the recharge payments but not the wallet history.'
        : 'Our key was not given the wallet history or the recharge payments. The statuses above say why.';
  return out;
}

export function rechargeRoutes(app, { wrap, deps = {} }) {
  app.get('/api/probe/charging/recharges', wrap(async (_req, res) => {
    res.set('Cache-Control', 'private, no-store');
    await (deps.loadSettings || loadSettings)();
    const g = deps.get || get; const key = g('YOCHARGE_API_KEY', ''); const clientId = g('YOCHARGE_CLIENT_ID', '');
    if (!key || !clientId) return res.json({ verdict: 'PowerDrive is not connected here: its key or client id is not saved in Settings.', asked: [], wallets: [], payments: null });
    const ycGet = client({ host: g('YOCHARGE_HOST', 'https://api.mena.yocharge.com'), key, clientId, timeoutMs: 12_000,
      fetchImpl: deps.fetchImpl || fetch, sleep: deps.sleep || (() => Promise.resolve()) });
    const q = deps.q || ((t, p) => pool.query(t, p).then((r) => r.rows));
    return res.json({ provider: SOURCE, ...(await runRecharges({ q, ycGet, now: deps.now })) });
  }));
}
