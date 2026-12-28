/* The practice server's half of the go-live addresses a VISITOR meets: the line of
   the staff guide, and "I have no account". The Access pages themselves are signed in
   and are practised on the real routes (test/golive_world.mjs). */
export function mountGoliveMocks(app) {
  app.get('/api/access/guide', (_q, r) => r.json({ call: 'Call the office: 04 000 0000' }));
  app.post('/api/access/ask', (q, r) => (String(q.body?.name || '').trim().length < 2 ? r.status(400).json({ error: 'name', detail: 'Write your name.' })
    : !String(q.body?.contact || '').trim() ? r.status(400).json({ error: 'contact', detail: 'Write your e-mail address, or a UAE mobile like 050 123 4567.' })
      : r.json({ ok: true, detail: 'Thank you. The Owners have your request and will send you a link.' })));
}
