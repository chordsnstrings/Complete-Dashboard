/* The bank statement reader (src/bank_statement.js): four formats, one rule.
   Every file here is made up by the published rules of its format. NO REAL FILE
   FROM A BANK HAS BEEN SEEN: this proves the reader against the standard and not
   against any bank.

   PROVED BY TAKING IT OUT (run 2026-12-25), each put back after:
     · settle() answering without its sum: the four "does not add up" checks fail;
     · RC read as a credit: "a reversed credit takes money out" fails;
     · the year of a line taken from its value date only as written, with no look
       at the years beside it: "31 December" fails;
     · pending camt lines read as booked: "a pending line is left out" fails;
     · the DOCTYPE refusal: "a file with its own rules" fails. */
import { formatOf, readMt940, readCamt053, openTable, readTableStatement, amountOf, accountPrint, accountLast4 } from '../src/bank_statement.js';

let pass = 0; let fail = 0;
const check = (name, ok, got) => { if (ok) { pass += 1; console.log(`  ✓ ${name}`); } else { fail += 1; console.log(`  ✗ ${name}  got: ${JSON.stringify(got)?.slice(0, 400)}`); } };
const buf = (s) => Buffer.from(s, 'utf8');
const F = (n) => Math.round(n * 100);

console.log('\n1. MT940');
const mt = (body, close = 'C261102AED1300,50') => `{1:F01TESTAEADXXXX0000000000}{2:O940}{4:\r\n:20:STMT1\r\n:25:AE000000000000000001234\r\n:28C:1/1\r\n:60F:C261031AED1000,00\r\n${body}\r\n:62F:${close}\r\n:64:${close}\r\n-}`;
{
  const ok = readMt940(buf(mt(':61:2611011101C500,5NTRFREF1//BANK1\r\n:86:UBER BV\r\n PAYMENT WEEK 44\r\n:61:2611021102D200,NMSCRENT//B2\r\n:86:RENT NOVEMBER')));
  check('format known from its first fields', formatOf(buf(mt(''))).format === 'mt940');
  check('two lines, one in and one out', ok.lines?.length === 2 && ok.lines[0].fils === F(500.5) && ok.lines[1].fils === -F(200), ok);
  check('it opens, moves and closes', ok.opening === F(1000) && ok.closing === F(1300.5) && ok.in === F(500.5) && ok.out === F(200) && !ok.refused);
  check('the days: from the day after the opening balance to the closing one', ok.from === '2026-11-01' && ok.to === '2026-11-02', [ok.from, ok.to]);
  check('the text of a line is its whole :86:, and the bank\u2019s own reference is kept', ok.lines[0].words === 'UBER BV PAYMENT WEEK 44' && ok.lines[0].reference === 'BANK1', ok.lines[0]);
  const bad = readMt940(buf(mt(':61:2611011101C500,5NTRFREF1\r\n:86:X', 'C261102AED1500,00')));
  check('one that does not add up is refused, and says by how much', /does not add up/.test(bad.refused || '') && /AED 0\.50 too much/.test(bad.refused || ''), bad.refused);
  const rc = readMt940(buf(mt(':61:2611011101C500,5NTRFA\r\n:86:X\r\n:61:2611021102RC200,NTRFA\r\n:86:TAKEN BACK')));
  check('a reversed credit takes money out', rc.lines?.[1].fils === -F(200) && !rc.refused, rc.refused || rc.lines);
  const y = readMt940(buf(':20:X\n:25:1234567890\n:60F:C261230AED100,00\n:61:2701011231C10,00NTRFA\n:86:X\n:62F:C270101AED110,00\n'));
  check('a line booked on 31 December on a January statement belongs to December', y.lines?.[0].day === '2026-12-31' && y.lines[0].value === '2027-01-01', y);
  const two = (o) => readMt940(buf(`:20:A\n:25:1234567890\n:60F:C261031AED100,00\n:61:261101C10,00NTRFA\n:86:X\n:62F:C261101AED110,00\n:20:B\n:25:1234567890\n:60F:C261101AED${o}\n:61:261102C5,00NTRFA\n:86:Y\n:62F:C261102AED${o === '110,00' ? '115,00' : '125,00'}\n`));
  check('two days in one file are one statement', two('110,00').lines?.length === 2 && two('110,00').closing === F(115) && two('110,00').lines[1].line_no === 2, two('110,00'));
  check('…and are refused when one between them is missing', /One between them is missing/.test(two('120,00').refused || ''), two('120,00'));
  check('another currency is refused', /in USD/.test(readMt940(buf(mt('').replaceAll('AED', 'USD'))).refused || ''));
  check('an overdraft is below nought', readMt940(buf(':20:X\n:25:1234567890\n:60F:D261031AED100,00\n:61:261101C30,00NTRFA\n:86:X\n:62F:D261101AED70,00\n')).closing === -F(70));
}

console.log('\n2. camt.053');
const ntry = (amt, dir, day, more = '', sts = '<Sts>BOOK</Sts>') => `<Ntry><Amt Ccy="AED">${amt}</Amt><CdtDbtInd>${dir}</CdtDbtInd>${sts}<BookgDt><Dt>${day}</Dt></BookgDt><ValDt><Dt>${day}</Dt></ValDt><AcctSvcrRef>R${amt}</AcctSvcrRef>${more}</Ntry>`;
const camt = (n, close = '1300.50', extra = '') => `<?xml version="1.0" encoding="UTF-8"?>\n${extra}<Document xmlns="urn:iso:std:iso:20022:tech:xsd:camt.053.001.02"><BkToCstmrStmt><GrpHdr><MsgId>1</MsgId></GrpHdr><Stmt><Id>1</Id><FrToDt><FrDtTm>2026-11-01T00:00:00</FrDtTm><ToDtTm>2026-11-30T23:59:59</ToDtTm></FrToDt><Acct><Id><IBAN>AE000000000000000001234</IBAN></Id></Acct>
<Bal><Tp><CdOrPrtry><Cd>OPBD</Cd></CdOrPrtry></Tp><Amt Ccy="AED">1000.00</Amt><CdtDbtInd>CRDT</CdtDbtInd><Dt><Dt>2026-11-01</Dt></Dt></Bal><Bal><Tp><CdOrPrtry><Cd>CLBD</Cd></CdOrPrtry></Tp><Amt Ccy="AED">${close}</Amt><CdtDbtInd>CRDT</CdtDbtInd><Dt><Dt>2026-11-30</Dt></Dt></Bal>${n}</Stmt></BkToCstmrStmt></Document>`;
{
  const who = '<NtryDtls><TxDtls><RltdPties><Dbtr><Nm>UBER B.V. &amp; CO</Nm></Dbtr></RltdPties><RmtInf><Ustrd>WEEK 44</Ustrd></RmtInf></TxDtls></NtryDtls>';
  const ok = readCamt053(buf(camt(ntry('500.50', 'CRDT', '2026-11-03', who) + ntry('200.00', 'DBIT', '2026-11-04') + ntry('75.00', 'CRDT', '2026-11-30', '', '<Sts><Cd>PDNG</Cd></Sts>'))));
  check('format known', formatOf(buf(camt(''))).format === 'camt053');
  check('in and out, with who paid and what for', ok.lines?.length === 2 && ok.lines[0].fils === F(500.5) && ok.lines[1].fils === -F(200) && ok.lines[0].words === 'UBER B.V. & CO \u00b7 WEEK 44', ok);
  check('a pending line is left out and counted', ok.pending === 1 && !ok.refused, ok);
  check('the days are the statement\u2019s own', ok.from === '2026-11-01' && ok.to === '2026-11-30');
  check('one that does not add up is refused', /does not add up/.test(readCamt053(buf(camt(ntry('500.50', 'CRDT', '2026-11-03')))).refused || ''));
  const doc = readCamt053(buf(camt(ntry('300.50', 'CRDT', '2026-11-03'), '1300.50', '<!DOCTYPE x [<!ENTITY a "b">]>')));
  check('a file with its own rules in it is not opened', /DOCTYPE/.test(doc.refused || ''), doc);
  check('a cut-off file is refused', /not whole/.test(readCamt053(buf(camt('').slice(0, -30))).refused || ''));
  check('a report of the day is not a statement', /camt\.052/.test(formatOf(buf('<?xml version="1.0"?><Document xmlns="urn:iso:std:iso:20022:tech:xsd:camt.052.001.02"/>')).refused || ''));
}

console.log('\n3. CSV and Excel');
{
  const csv = (rows) => buf(`Sample Bank,,,,,\nAccount,AE000000000000000001234,,,,\n\nTransaction Date,Value Date,Description,Debit,Credit,Balance\n${rows}`);
  const good = '02/11/2026,02/11/2026,"UBER BV, WEEK 44",,"500.50","1,500.50"\n14/11/2026,14/11/2026,RENT,"200.00",,"1,300.50"\n,,Closing balance,,,"1,300.50"\n';
  const t = openTable(csv(good));
  check('the row with the names is found below the bank\u2019s own rows, and the columns are guessed', t.map?.header === 3 && t.map.date === 0 && t.map.value === 1 && t.map.words === 2 && t.map.out === 3 && t.map.in === 4 && t.map.balance === 5, t.map);
  check('day first is known, because the file has a day above 12', t.map.order === 'dmy' && t.order_known === true);
  check('the two balances are offered from the balance column', t.suggested?.opening === F(1000) && t.suggested?.closing === F(1300.5), t.suggested);
  const read = (tt, more = {}, b = {}) => readTableStatement(tt.rows, { ...tt.map, ...more }, { opening: F(1000), closing: F(1300.5), ...b });
  const r = read(t); check('read: two lines and one row of the bank\u2019s own', r.lines?.length === 2 && r.skipped === 1 && r.in === F(500.5) && r.out === F(200) && r.from === '2026-11-02', r);
  check('a closing balance that is not the bank\u2019s is refused', /does not add up/.test(read(t, {}, { closing: F(1300) }).refused || ''));
  check('no balances typed: it is not read', /Type the opening/.test(read(t, {}, { closing: null }).refused || ''));
  const hole = openTable(csv('02/11/2026,02/11/2026,A,,500.50,"1,500.50"\n14/11/2026,14/11/2026,B,200.00,,"1,250.50"\n'));
  check('a line missing in the middle is seen in the balance column, with its row', /does not follow at row 6/.test(read(hole, {}, { closing: F(1250.5) }).refused || ''), read(hole, {}, { closing: F(1250.5) }));
  const down = openTable(csv('14/11/2026,14/11/2026,RENT,200.00,,"1,300.50"\n02/11/2026,02/11/2026,UBER,,500.50,"1,500.50"\n'));
  const d = read(down); check('newest first is turned round', d.lines?.[0].day === '2026-11-02' && d.lines[0].line_no === 1, d);
  const vague = openTable(buf('Date,Description,Amount\n02/11/2026,UBER,300.50\n'));
  check('02/11 can be read two ways, so a person must say', vague.map.order === null && vague.order_known === false && /day first or month first/.test(read(vague).refused || ''), vague.map);
  check('…and then it is what they said', read(vague, { order: 'mdy' }).lines?.[0].day === '2026-02-11' && read(vague, { order: 'dmy' }).lines?.[0].day === '2026-11-02');
  check('a word where an amount should be refuses the whole file, with its row', /row 2: the amount is not a number/.test(read(openTable(buf('Date,Description,Amount\n22/11/2026,UBER,lots\n'))).refused || ''));
  check('no amount column chosen: it asks', /Choose the column with the amount/.test(read(t, { in: null, out: null }).refused || ''));
  check('one column chosen twice is refused', /chosen twice/.test(read(t, { reference: 2 }).refused || ''));
  check('amounts as banks write them', [['1,234.50', 123450], ['(1,234.50)', -123450], ['1,234.50-', -123450], ['1,234.50 DR', -123450], ['1,234.50 CR', 123450], ['AED 5', 500], ['', 0], ['-', 0], ['x', null], [12.5, 1250]].every(([a, b]) => amountOf(a) === b));
}

console.log('\n4. the account');
check('an account is known by a one-way print and its last four', accountPrint('AE00 0000 0000 0000 0001 234') === accountPrint('ae000000000000000001234') && accountLast4('AE00 0000 0000 0000 0001 234') === '1234' && accountPrint('123') === null);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
