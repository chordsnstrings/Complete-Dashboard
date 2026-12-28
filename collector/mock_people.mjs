/* THE DRIVERS HR WRITES DOWN, MADE UP — every /api/people address, the driver
   sheet and the joining of two records, for the practice server (mockapi.mjs)
   and the browser suite (test/driver_sheet_pages.test.mjs).
   ────────────────────────────────────────────────────────────────────────
   THE REAL ROUTES, over the made-up company of mock_pay.mjs: Contracts, Leave
   and pay read the same database, so a sheet approved here is seen there, as on
   the real server. An answer written by hand could not do that, and would have
   to know every rule of the sheet. Built the first time an address is asked for
   and never by a suite that does not (practiceDoor in mock_pay.mjs). */
import { practiceDoor } from './mock_pay.mjs';

export function mountPeopleMocks(app) {
  const real = practiceDoor;
  /* Named one by one: test/mockapi.test.mjs reads these lines. */
  app.get('/api/people/added', real); app.get('/api/people/one', real); app.get('/api/people/sheet', real); app.get('/api/export/driver-sheet.xlsx', real); app.get('/api/person/merge', real);
  app.post('/api/people/driver', real); app.post('/api/people/phone', real); app.post('/api/people/fleet', real); app.post('/api/people/fleet/undo', real); app.post('/api/people/account', real); app.post('/api/people/account/answer', real);
  app.post('/api/people/sheet', real); app.post('/api/people/sheet/answer', real); app.post('/api/person/merge', real);
}
