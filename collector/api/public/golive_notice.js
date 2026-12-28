/* THE DAY, ON EVERY PAGE, TO SOMEBODY WHO IS NOT SIGNED IN (docs/ULM-DESIGN.md §17.3).
   ─────────────────────────────────────────────────────────────────────────
   Nobody would have known: the app would have worked at five and asked for a
   password at nine. The message and its time come with /api/auth/me, only while a day
   is set and only to a visitor, so this file is fetched only then (app.js, m/app.js)
   and costs nobody else a byte. The two ways out are the two people there are: one
   with an account, who signs in once before the day, and one with none, who leaves a
   name and how to reach them. The answer to that is the same for everybody; it never
   says whether an account exists. */
import { toSignIn } from './access.js';
import { sendOnce } from './data.js';

const make = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text) n.textContent = text; return n; };
export function noticeBand(notice, { host = document.body } = {}) {
  const old = document.getElementById('golive');
  if (!notice) { old?.remove(); return null; }
  if (old) { if (old.dataset.at === notice.at) return old; old.remove(); }
  const band = make('section', 'gl-band'); band.id = 'golive'; band.dataset.at = notice.at; band.setAttribute('aria-label', 'Signing in');
  const row = make('div', 'gl-band-in'); band.append(row);
  const inn = make('button', 'on', 'Sign in'); inn.type = 'button'; inn.onclick = () => toSignIn();
  const none = make('button', '', 'I have no account'); none.type = 'button'; none.setAttribute('aria-expanded', 'false');
  row.append(make('p', 'gl-band-t', notice.message), inn, none);
  const box = make('div', 'gl-band-in'); box.hidden = true; band.append(box);
  none.onclick = () => { box.hidden = !box.hidden; none.setAttribute('aria-expanded', String(!box.hidden)); if (!box.hidden && !box.firstChild) form(box); box.querySelector('input')?.focus(); };
  host.prepend(band);
  return band;
}
function form(box) {
  const f = make('form'); const say = make('p'); say.setAttribute('role', 'status');
  const one = (label, props) => { const l = make('label', '', label); const i = make('input'); Object.assign(i, { required: true, ...props }); l.append(i); f.append(l); return i; };
  const name = one('Your name', { autocomplete: 'name', maxLength: 80 }); const contact = one('Your e-mail address or mobile', { autocomplete: 'email', maxLength: 160 });
  const go = make('button', 'on', 'Ask for an account'); go.type = 'submit'; f.append(go, say); f.noValidate = true;
  f.onsubmit = async (e) => {
    e.preventDefault(); go.disabled = true; say.textContent = '';
    try {
      const r = await sendOnce('/api/access/ask', { method: 'POST', credentials: 'same-origin', cache: 'no-store', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: name.value, contact: contact.value }) });
      const j = await r.json().catch(() => null);
      if (r.ok) { f.replaceChildren(say); say.textContent = j?.detail || 'Thank you. The Owners have your request.'; } else say.textContent = j?.detail || 'It was not sent. Try again in a minute.';
    } catch (x) { say.textContent = x?.message || 'It was not sent. Check the connection and try again.'; } finally { go.disabled = false; }
  };
  box.append(f);
}
