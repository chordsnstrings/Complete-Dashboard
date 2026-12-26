/* The two made-up sheets of the garage's past, for garage_history.test.mjs and
   garage_history_page.test.mjs. The shape is docs/GARAGE-PLAN.md's; no plate,
   garage, number or amount is a real one. */
import { Workbook } from '../src/xlsx_write.js';

/* ── the made-up audit workbook ───────────────────────────────────────── */
export const DOCS = [
  ['Document ID', 'Vendor', 'Invoice No', 'Invoice Date', 'Plate', 'Description', 'Total incl VAT'],
  ['R0001', 'Made Up Garage', 'INV-1', '2026-03-02', 'T10001', 'Front brake pads', 105],
  ['R0002', 'MADE UP GARAGE ', 'INV 1', '02/03/2026', 'T 10001', 'Front brake pads', 105],
  ['R0003', 'Made Up Garage', '', '', 'T10001', 'brake pads', 105],
  ['R0004', 'Made Up Garage', 'CHQ-9', '2026-03-20', '', 'Cheque cover page', 900],
  ['R0005', 'Second Garage LLC', 'S-50', '2026-04-05', 'T10002', 'Bumper repair', 500],
  ['R0006', 'Second Garage LLC', 'S-50R', '2026-04-06', 'T10002', 'Bumper repair and paint', 520],
  ['R0007', 'Made Up Garage', 'INV-7', '2026-03-02', 'T10001', 'Tyres', 200],
  ['R0008', 'Second Garage LLC', 'S-8', '2026-04-10', 'T10002', 'A/C gas filling', 333.33],
  ['R0009', 'Second Garage LLC', 'S-9', '2026-04-11', 'T10001 and T10002', 'Tyres for two cars', 1000],
  ['R0010', 'Third Garage', 'X-1', '', 'T10002', 'Something else', 77.7],
  ['R0011', 'Second Garage LLC', 'S-8', '2026-05-01', 'T10001', 'Wheel alignment', 50],
  ['', '', '', '', '', 'Grand total', 3896.03],
];
export const LINES = [['Document ID', 'Item', 'Net amount'],
  ['R0001', 'Front brake pads', 60], ['R0001', 'Labour', 40],
  ['R0007', 'Tyre 225', 160], ['R0007', 'Balancing', 40],
  ['R0008', 'A/C gas', 100], ['R0011', 'Alignment', 49.9]];
export const book = async (sheets) => { const wb = new Workbook(); for (const [name, rows] of sheets) { const s = wb.sheet(name); for (const r of rows) s.row(r); } return Buffer.from(await wb.toBuffer()); };
export const csv = (rows) => Buffer.from(rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n'));

/* ── the made-up log ──────────────────────────────────────────────────── */
export const LOG = [
  ['Plate', 'Model', 'Garage', 'Entry Date', 'Work Description', 'Cost AED', 'After Discount', 'Invoice No', 'Exit Date'],
  ['T10001', 'M', 'Made Up Garage', '02/03/2026', 'Break pads', '105', '', 'INV-1', ''],
  ['T10002', 'M', 'Second Garage LLC', '13/04/2026', 'A/C compressor', '700', '650', '', '15/04/2026'],
  ['T10002', 'M', 'Second Garage LLC', '14/04/2026', 'A/C compressor and gas', '650', '', '', ''],
  ['', '', '', '', '', '', '', '', ''],
  ['', '', '', '', 'APRIL TOTAL', '1455', '', '', ''],
  ['T10001', 'M', 'Made Up Garage', 'before nov 2025', 'Tyre change', '300', '', '', ''],
  ['T10001', 'M', 'Third Garage', 'before nov 2025', 'Depot to the yard', '', '', '', ''],
  ['T10003', 'M', 'Made Up Garage', '20/04/2026', 'Oil and filter', '90', '', '', ''],
  ['T10003', 'M', 'Made Up Garage', '21/04/2026', 'Washer pump', '90', '', '', ''],
];
