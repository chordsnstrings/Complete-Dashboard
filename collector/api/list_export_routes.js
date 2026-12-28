/* POST /api/export/list.xlsx: the rows on the screen as a workbook, for the
   seven lists people work from. What it is and why the page sends its own rows
   is at the top of api/list_workbook.js. A POST because the rows travel in it;
   it records nothing, so it asks for the reader's right to download (`export`)
   and for no fresh sign-in. The body may be larger than any other: 5,000 rows. */
import express from 'express';
import { buildListWorkbook } from './list_workbook.js';
import { exportStamp, stampWorkbook } from './access/watermark.js';

export const LIST_BODY = '4mb';
export const listBody = () => express.json({ limit: LIST_BODY });

export function listExportRoutes(app, { wrap, log = null }) {
  app.post('/api/export/list.xlsx', wrap(async (req, res) => {
    res.set('Cache-Control', 'private, no-store');
    let made;
    try { made = buildListWorkbook(req.body || {}); } catch (e) {
      if (e.status !== 400) throw e;
      return res.status(400).json({ error: 'bad_list', detail: e.message });
    }
    stampWorkbook(made.wb, exportStamp(req), { what: made.title, asked: { list: req.body.list } });
    const buf = made.wb.toBuffer();
    res.setHeader('content-type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('content-disposition', `attachment; filename="${made.name}"`);
    res.setHeader('content-length', String(buf.length));
    res.setHeader('x-export-rows', String(made.rows));
    log?.info?.('api', 'list workbook', { list: req.body.list, rows: made.rows, bytes: buf.length });
    return res.end(buf);
  }));
}
