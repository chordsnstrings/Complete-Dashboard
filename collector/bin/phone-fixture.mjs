#!/usr/bin/env node
/* Records the phone's API answers once — the file test/phone_arkiv.test.mjs
   and test/phone_focus_motion.test.mjs replay (see test/phone_harness.mjs
   for why it is recorded rather than asked of the mock at test time).

       node mockapi.mjs &                                  # PORT=8701 for a private one
       MOCK=http://localhost:8701 node bin/phone-fixture.mjs record

   `record` walks every phone screen, with every tap the tests make, and the
   window sheet open, so an endpoint only one branch asks for is in the file
   too. The `oracle` mode — the Classic phone's DOM, held byte for byte by
   test/phone_classic.test.mjs — went with the Classic screen (2026-12-25). */
import { writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch, phonePage, SCREENS, DESKTOP_TABS } from '../test/phone_harness.mjs';

const FIX = join(dirname(fileURLToPath(import.meta.url)), '..', 'test', 'fixtures');
const [mode] = process.argv.slice(2);

if (mode === 'record') {
  const MOCK = process.env.MOCK || 'http://localhost:8099';
  /* The instant the pages' clocks are frozen at, to the second, so the file
     reads the same "today" the mock answered for. */
  const at = new Date(Math.floor(Date.now() / 1000) * 1000).toISOString();
  const answers = {};
  const answer = async (key, route) => {
    if (!answers[key]) {
      const r = await fetch(MOCK + key, { method: route.request().method(),
        headers: { accept: 'application/json' }, body: route.request().postData() || undefined });
      const type = r.headers.get('content-type') || 'application/json';
      const buf = Buffer.from(await r.arrayBuffer());
      answers[key] = /json|text/.test(type)
        ? { status: r.status, type, body: buf.toString('utf8') }
        : { status: r.status, type, b64: buf.toString('base64') };
    }
    const a = answers[key];
    await route.fulfill({ status: a.status, contentType: a.type,
      body: a.b64 ? Buffer.from(a.b64, 'base64') : a.body });
  };
  const browser = await launch();
  for (const skin of ['arkiv']) {
    const p = await phonePage(browser, { skin, answer, at });
    for (const s of [...SCREENS, ...DESKTOP_TABS.map((route) => ({ route }))]) {
      await p.open(s.route);
      const tap = skin === 'arkiv' ? (s.tapArkiv || s.tap) : s.tap;
      if (tap) { await p.page.click(tap).catch(() => {}); await p.settle(); }
    }
    /* The window sheet, which asks the span of the data for its calendar. */
    await p.open('today');
    await p.page.click('.m-head button[title="Window and channels"], .ak-ctl button').catch(() => {});
    await p.settle();
    await p.close();
  }
  await browser.close();
  const body = JSON.stringify({ at, recordedFrom: 'mockapi.mjs', answers });
  writeFileSync(join(FIX, 'phone_api.json.gz'), gzipSync(body, { level: 9 }));
  console.log(`recorded ${Object.keys(answers).length} answers at ${at} (${body.length} bytes before gzip)`);
} else {
  console.error('usage: phone-fixture.mjs record');
  process.exit(2);
}
