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
     · the DOCTYPE refusal: "a file with its own rules" fails.
   SECTION 5 is the review of the same day. Against the reader as it was, 14 of
   its 17 checks fail: the three that pass say what must stay as it was. */
import { formatOf, readMt940, readCamt053, openTable, readTableStatement, amountOf, accountPrint, accountLast4, sameAccount } from '../src/bank_statement.js';
import { Workbook } from '../src/xlsx_write.js';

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

console.log('\n5. what the review found (2026-12-25)');
{
  const table = (rows) => openTable(buf(rows)); const read = (t, more, opening, closing) => readTableStatement(t.rows, { ...t.map, ...more }, { opening: F(opening), closing: F(closing) });
  const odd = table('Txn Dt,Memo,Money\n03/04/2026,A,10.00\n05/04/2026,B,20.00\n'); const cols = { date: 0, words: 1, amount: 2 };
  check('a date column with a name of its own: the order of the day and the month is asked, not taken as day first', odd.order_known === false && odd.map.order === null && /day first or month first/.test(read(odd, cols, 0, 30).refused || ''), odd.map);
  const known = table('Txn Dt,Memo,Money\n03/04/2026,A,10.00\n04/25/2026,B,20.00\n'); check('\u2026and is known when a date in it can be only one of the two', known.order_known === true && known.map.order === 'mdy' && read(known, cols, 0, 30).lines?.[0].day === '2026-03-04', known.map);
  check('a comma that parts no thousands is not dropped: 1234,50 is refused and not read as 123,450.00', ['1234,50', '1,23', '12,3456', '1.234,50'].every((v) => amountOf(v) === null) && amountOf('1,23,456.00') === 12345600 && amountOf('1,234,567.80') === 123456780, ['1234,50', '1,23'].map(amountOf));
  check('Arabic digits, with their own point and comma', amountOf('\u0661\u066c\u0662\u0663\u0664\u066b\u0665\u0660') === 123450 && amountOf('(\u06f5\u06f0\u06f0)') === -50000, amountOf('\u0661\u066c\u0662\u0663\u0664\u066b\u0665\u0660'));
  check('the true minus sign, a mark for the writing direction, a sign before the currency', amountOf('\u2212500.00') === -50000 && amountOf('\u200e-500.00') === -50000 && amountOf('-AED 500.00') === -50000 && amountOf('AED -500.00') === -50000, [amountOf('\u2212500.00'), amountOf('-AED 500.00')]);
  const ar = table('Date,Description,Amount\n\u0661\u0665/\u0661\u0661/\u0662\u0660\u0662\u0666,A,\u0661\u0660\u066b\u0660\u0660\n'); check('\u2026and a date in Arabic digits', ar.map.order === 'dmy' && ar.order_known && read(ar, {}, 0, 10).lines?.[0].day === '2026-11-15', read(ar, {}, 0, 10));
  const back = read(table('Date,Description,Debit,Credit\n13/11/2026,UBER,,500.00\n14/11/2026,UBER TAKEN BACK,,-500.00\n15/11/2026,FEE,20.00,\n16/11/2026,FEE GIVEN BACK,-20.00,\n'), {}, 100, 100);
  check('a minus in the money-in column took money out, and one in the money-out column gave it back', !back.refused && back.lines.map((l) => l.fils).join() === '50000,-50000,-2000,2000', back.refused || back.lines);
  const neg = read(table('Date,Description,Debit,Credit\n13/11/2026,RENT,-500.00,\n14/11/2026,UBER,,100.00\n'), {}, 500, 100); check('a bank that prints every withdrawal with a minus means money out', !neg.refused && neg.lines[0].fils === -50000, neg.refused || neg.lines);
  const book = (rows) => { const wb = new Workbook(); const s = wb.sheet('Statement', { widths: [20, 20, 20] }); s.header(['Date', 'Description', 'Amount'], ['text', 'text', 'money']); for (const [d, kind, w, a] of rows) s.push([[d, kind], [w, 'text'], [a, 'money']]); return openTable(wb.toBuffer()); };
  const half = book([['2026-03-11', 'date', 'A', 10], ['13/11/2026', 'text', 'B', 20]]); check('a workbook where Excel changed some of the dates and left others as text is refused', /real dates and some are text/.test(read(half, { ...cols, order: 'dmy' }, 0, 30).refused || ''), read(half, { ...cols, order: 'dmy' }, 0, 30));
  const whole = book([['2026-11-03', 'date', 'A', 10], ['2026-11-13', 'date', 'B', 20]]); check('\u2026and one with real dates only is read, and asks nothing', whole.order_known === true && read(whole, {}, 0, 30).lines?.[0].day === '2026-11-03', whole.map);
  const nil = readMt940(buf(':20:X\n:25:1234567890\n:60F:C261031AED100,00\n:61:261101C30,00NTRFA\n:86:UBER\n:61:261101C0,00NMSC\n:86:RATE NOTICE\n:62F:C261101AED130,00\n'));
  check('an MT940 line of nought is left out, and its text does not go to the line above', !nil.refused && nil.lines.length === 1 && nil.lines[0].words === 'UBER', nil.refused || nil.lines);
  const span = (a, b) => readCamt053(buf(camt(ntry('500.50', 'CRDT', '2026-11-03') + ntry('200.00', 'DBIT', '2026-11-04')).replace(/<FrDtTm>[^<]*<\/FrDtTm><ToDtTm>[^<]*<\/ToDtTm>/, `<FrDtTm>${a}</FrDtTm><ToDtTm>${b}</ToDtTm>`)));
  const mid = span('2026-11-01T00:00:00', '2026-12-01T00:00:00'); check('a camt.053 period that ends at midnight ends the day before', mid.from === '2026-11-01' && mid.to === '2026-11-30', [mid.from, mid.to]);
  const utc = span('2026-10-31T20:00:00Z', '2026-11-30T19:59:59Z'); const lazy = span('2026-11-01T00:00:00Z', '2026-11-30T23:59:59Z'); check('\u2026a time in another zone is Dubai\u2019s day, and the edge of a day is the day it says', utc.from === '2026-11-01' && utc.to === '2026-11-30' && lazy.from === '2026-11-01' && lazy.to === '2026-11-30', [utc.from, utc.to, lazy.from, lazy.to]);
  const iban = 'AE000000000000000001234'; const same = (v, typed = iban) => sameAccount(v, accountPrint(typed), accountLast4(typed));
  check('the account number inside an IBAN, with the bank\u2019s code or the currency round it, is the same account', same(iban) === 'number' && same(`BANKAEAD/${iban}`) === 'number' && same(`${iban}AED`) === 'number' && same('AE000331011234567801000', '1011234567801000') === 'number', [same(`BANKAEAD/${iban}`), same(`${iban}AED`)]);
  check('\u2026written in a way that cannot be compared, only the last four agree, and a person looks', same('777701234') === 'last4', same('777701234')); check('another account is another account', same('AE999999999999999999999') === null && same('777709999') === null);
  const top = table(`Statement for,${iban.slice(0, 4)} ${iban.slice(4)}\nDate,Description,Amount\n13/11/2026,A,10.00\n`); check('an IBAN printed above the columns of a CSV is read', top.account === iban && table('Date,Description,Amount\n13/11/2026,A,10.00\n').account === null, top.account);
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
