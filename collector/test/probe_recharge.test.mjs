/* GET /api/probe/charging/recharges — may our key read how a wallet was
   recharged, answered without a name and without a write.
   ─────────────────────────────────────────────────────────────────────────
   PowerDrive's answers below are planted with a driver's name, the name of the
   person who gave the credit, a phone, ids, a receipt link and the key itself;
   the whole body is searched for every one. The provider is asked through the
   collector's real client with only fetch replaced, so the method and address
   of every call are the ones that would leave the server.

   REVERSION, run 2026-12-28, each restored after: returning `remark: r.remarks`
   in historyShape fails the leak scan; putting the POST address in PATHS fails
   "only the four addresses" and "nowhere in the code"; dropping the filter_works test reports the ignored
   filter's counts as kinds; dropping `refused` asks about the other wallets after a 403. */
import { readFileSync } from 'node:fs';
const { rechargeRoutes, historyShape, safeWords, KINDS, PATHS } = await import('../api/probe_recharge.js');
let pass = 0, fail = 0;
const check = (n, ok, d = '') => { if (ok) { pass++; console.log(`  ✓ ${n}`); } else { fail++; console.log(`  ✗ ${n} ${d}`); } };

const KEY = 'PLANTED-KEY-9f3'; const TENANT = 'PLANTED-TENANT-1c';
const SECRETS = [KEY, TENANT, 'Hamza Driverson', 'Office Person', 'HAMZA', 'OFFICE', '971500000001', 'user-1', 'user-2', 'wallet-1', 'txn-77', 'receipt.pdf', 'pi_3planted', '88.25'];
const entry = (o) => ({ id: 'user-1-e', created_at: '2026-12-26T21:30:00Z', closing_balance: '88.25', created_by: null, transaction_id: null, ...o });
/* Written out here, not taken from PATHS: a fifth address, or one changed, must fail. */
const FOUR = ['/open/v1/users/', '/v3/wallet-history/', '/v3/payments/', '/v3/wallets/gross-ledger/'];
const LEDGER = [
  entry({ transaction_type: 'CREDIT', wallet_credits: 150, remarks: 'Credited by admin Office Person', created_by: { name: 'Office Person' } }),
  entry({ transaction_type: 'CREDIT', wallet_credits: 200, remarks: 'Credited by admin Office Person', created_by: { name: 'Office Person' }, created_at: '2026-12-20T08:00:00Z' }),
  entry({ transaction_type: 'CREDIT', wallet_credits: 100, remarks: 'Wallet recharge pi_3planted' }),
  entry({ transaction_type: 'DEBIT', wallet_credits: 34.71, remarks: 'Charging 971500000001', transaction_id: 'txn-77' }),
];
const COUNT = { CREDITED_BY_ADMIN: 2, DEBITED_BY_ADMIN: 0, RECHARGE: 1, TRANSACTION_PAYMENTS: 1 };
const res = (status, body) => ({ status, json: async () => body, text: async () => (typeof body === 'string' ? body : JSON.stringify(body)) });

async function call({ answer, ids = ['user-1', 'user-2'], key = KEY, now }) {
  const calls = []; let handler; let headers = {};
  rechargeRoutes({ get: (_p, h) => { handler = h; } }, { wrap: (f) => f, deps: {
    loadSettings: async () => {}, now, get: (k, d) => ({ YOCHARGE_API_KEY: key, YOCHARGE_CLIENT_ID: TENANT })[k] ?? d,
    q: async () => ids.map((yc_user_id) => ({ yc_user_id })),
    fetchImpl: async (u, o) => { const url = new URL(u); calls.push({ method: o.method, path: url.pathname, p: Object.fromEntries(url.searchParams), body: o.body, auth: o.headers.Authorization }); return answer(url); } } });
  let body = null;
  await handler({ query: { path: '/v3/transactions/1/stop-transaction/' } }, { set: (k, v) => { headers[k] = v; }, json: (b) => { body = b; return b; } });
  return { body, calls, headers };
}
const good = (url) => {
  const p = url.searchParams;
  if (url.pathname === PATHS.customer) return res(200, { results: [{ id: p.get('id'), name: 'Hamza Driverson', wallets: [{ id: 'wallet-1', type: 'PERSONAL', balance: '88.25' }] }] });
  if (url.pathname === PATHS.history) return p.get('remarks') ? res(200, { count: COUNT[p.get('remarks')], results: LEDGER.slice(0, 1) }) : res(200, { count: 4, results: LEDGER });
  if (url.pathname === PATHS.totals) return res(200, { data: { retail_wallet: { total_recharge: 88.25, recharge_this_month: 1 }, fleet_wallet: null } });
  if (url.pathname === PATHS.payments) return res(200, { count: 9000, results: [{ id: 'txn-77', status: 'PAID', user_details: { name: 'HAMZA' }, receipt: 'https://x/receipt.pdf' }] });
  return res(404, { detail: 'Not found.' });
};

console.log('1. THE KEY MAY READ IT');
{
  const { body, calls, headers } = await call({ answer: good });
  check('the verdict says every top-up can be collected with its kind', /can read the wallet history/.test(body.verdict), body.verdict);
  check('each kind is counted by PowerDrive\u2019s own filter', JSON.stringify(body.wallets[0].by_kind) === JSON.stringify(COUNT) && body.wallets[0].filter_works === true, JSON.stringify(body.wallets[0]));
  const k = body.wallets[0].history.kinds.find((x) => x.remark?.startsWith('credited by admin'));
  check('two office credits are one kind: 2 entries, 350 in all, both naming who gave it', k?.entries === 2 && k.total === 350 && k.named_who === 2, JSON.stringify(k));
  check('a charge says it was for a charge', body.wallets[0].history.kinds.some((x) => x.type === 'DEBIT' && x.for_a_charge === 1));
  check('the days are Dubai\u2019s: 21:30 UTC on the 26th is the 27th', body.wallets[0].history.to === '2026-12-27' && body.wallets[0].history.from === '2026-12-20', JSON.stringify(body.wallets[0].history));
  check('the payments answer is a count and field names', body.payments.count === 9000 && body.payments.fields.includes('receipt'));
  const text = JSON.stringify(body);
  const leaked = SECRETS.filter((x) => text.toLowerCase().includes(x.toLowerCase()));
  check('no name, phone, id, receipt, balance or credential in the body', leaked.length === 0, leaked.join(', '));
  check('every call is a GET with no body', calls.length > 0 && calls.every((c) => c.method === 'GET' && c.body === undefined));
  check('only the four addresses are asked, whatever the caller sends', calls.every((c) => FOUR.includes(c.path)), [...new Set(calls.map((c) => c.path))].join(' '));
  check('the four kinds are the portal\u2019s own words', Object.keys(KINDS).every((x) => calls.some((c) => c.p.remarks === x)));
  check('the answer is never cached', headers['Cache-Control'] === 'private, no-store');
}

console.log('2. THE KEY MAY NOT');
{
  const { body, calls } = await call({ answer: (u) => (u.pathname === PATHS.customer ? good(u) : res(403, { detail: 'You do not have permission to perform this action, Hamza Driverson.' })) });
  check('the verdict says the key was not given it', /was not given/.test(body.verdict), body.verdict);
  check('a refused key stops asking about the other wallets', calls.filter((c) => c.path !== PATHS.payments).length === 3, `${calls.length} calls`);
  check('the refusal is told in safe words', body.asked.some((a) => a.status === 403 && a.why === 'you do not have permission to perform …'), JSON.stringify(body.asked));
  check('no history is null, not an empty one', body.wallets[0].history === null && body.wallets[0].by_kind === null);
}
{
  const { body } = await call({ answer: (u) => (u.pathname === PATHS.payments || u.pathname === PATHS.customer ? good(u) : res(404, '<html>Office Person</html>')) });
  check('payments readable and history not: said as exactly that', /recharge payments but not the wallet history/.test(body.verdict), body.verdict);
  check('a web page is not quoted', !JSON.stringify(body).includes('Office'));
}

console.log('3. WHAT COULD LIE');
{
  const { body } = await call({ answer: (u) => (u.pathname === PATHS.history ? res(200, { count: 4, results: LEDGER }) : good(u)) });
  check('a filter PowerDrive ignores is found out, and its counts are withheld', body.wallets[0].filter_works === false && body.wallets[0].by_kind === null, JSON.stringify(body.wallets[0].by_kind));
}
{
  let t = 0; const { body, calls } = await call({ answer: good, now: () => (t += 20_000) });
  check('out of time: what is left is reported as not asked', body.asked.some((a) => a.why === 'not asked: out of time') && calls.length < 6, String(calls.length));
}
{
  const { body, calls } = await call({ answer: good, ids: [] });
  check('no wallet of ours: said, and no history asked', /No wallet of ours/.test(body.verdict) && calls.every((c) => c.path === PATHS.payments), body.verdict);
}
{
  const { body, calls } = await call({ answer: good, key: '' });
  check('no key saved: said, and nothing is asked', /not connected/.test(body.verdict) && calls.length === 0);
}
check('an empty history is zero entries, no fields', historyShape({ count: 0, results: [] }).read === 0 && historyShape({ count: 0, results: [] }).fields === null);
check('unknown words in a remark become a dot', safeWords('Recharge by Mr. Someone 0501234567') === 'recharge by …', safeWords('Recharge by Mr. Someone 0501234567'));
{
  const src = readFileSync(new URL('../api/probe_recharge.js', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  check('the address that moves money is nowhere in the code', !/wallet-transaction|remote-action|stop-transaction|method:\s*'(POST|PUT|PATCH|DELETE)'/.test(src));
  check('the route is mounted with the other checks', /rechargeRoutes\(app, \{ wrap \}\)/.test(readFileSync(new URL('../api/probe.js', import.meta.url), 'utf8')));
}
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
