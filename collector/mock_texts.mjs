/* Texts a person writes, on the practice server: the real routes over the made-up
   fleet of mock_shift.mjs. Nothing here can send anything (see there). */
import { realOver } from './mock_shift.mjs';
export function mountTextMocks(app, { people = [] } = {}) {
  const real = realOver(people);
  app.get('/api/texts', real); app.get('/api/texts/one', real); app.post(/^\/api\/texts\//, real);
}
