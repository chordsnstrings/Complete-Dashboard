/* Complaints and lost property on the practice server: the real routes over the
   made-up fleet of mock_shift.mjs. */
import { realOver } from './mock_shift.mjs';
export function mountDeskMocks(app, { people = [] } = {}) {
  const real = realOver(people);
  app.get('/api/desk/complaints', real); app.get('/api/desk/complaint', real); app.get('/api/desk/people', real); app.get('/api/desk/find', real); app.post(/^\/api\/desk\//, real);
}
