/* THE SIGN-IN BOX, on the page somebody is working on, and the bar that offers it.
   ═══════════════════════════════════════════════════════════════════════════
   A session that ended under a half-typed cash entry sent the clerk to the
   sign-in page, and the entry was gone when they came back (ULM audit,
   2026-12-28). access.js opens this box instead: the page stays where it is, and
   the change that was refused goes again once the same person is back.

   LOADED WHEN IT IS NEEDED, not with the page: every first screen loads
   access.js, and most of them never sign anybody in (test/lazy_pages.test.mjs
   counts the modules).

   IT IS THE SIGN-IN PAGE'S OWN DOORS, not a second set of rules: the same
   addresses, the same sentences, nothing said about whether an account exists.
   What the box cannot do (a forgotten password, the company's sign-in, an
   account that is not set up) opens the sign-in page in a tab beside it, and "I
   have signed in there" asks the server again. */
const h = (html) => { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; };
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const HEAD = {
  expired: 'You are signed out',
  required: 'FleetMirror now asks everyone to sign in',
  '': 'Sign in to go on',
};

/** Asks the person to sign in. Resolves with the server's answer about who is
 *  signed in now, or null when they pressed Cancel. `post` and `whoNow` are
 *  access.js's own. */
export function askSignIn({ why = '', email = '', name = '', sending = false, whoNow, post }) {
  return new Promise((resolve) => {
    const dlg = h('<dialog class="access-dialog access-signin"></dialog>');
    document.body.append(dlg);
    let busy = false;
    const end = (v) => { if (dlg.open) dlg.close(); dlg.remove(); resolve(v); };
    dlg.addEventListener('cancel', (e) => { e.preventDefault(); if (!busy) end(null); });
    const signInPage = (reason) => `/signin?${new URLSearchParams({ back: '/', ...(reason ? { why: reason } : {}) })}`;

    /* Signed in, or so the form says: the server is asked who it is, never the
       form. An account with a step still to do is not in yet. */
    const inside = async (say) => {
      const now = await whoNow();
      if (now?.signedIn && !now.restricted) { end(now); return; }
      if (now?.signedIn) { step(setup); return; }
      say(now ? 'Nobody is signed in on this browser yet.' : 'The server did not answer. Try again in a moment.');
    };
    const step = (draw) => { dlg.replaceChildren(); draw(); dlg.querySelector('[autofocus]')?.focus(); };
    const form = (html, onSubmit, acts = {}) => {
      const f = h(`<form method="dialog" novalidate><h3>${esc(HEAD[why] || HEAD[''])}</h3>${html}
        <p class="ac-msg" role="alert"></p>
        <div class="ac-row"><button type="submit" class="ac-go">${esc(onSubmit.label)}</button><button type="button" class="ghost" data-act="cancel">Cancel</button></div>${acts.foot || ''}</form>`);
      dlg.append(f);
      const say = (t) => { f.querySelector('.ac-msg').textContent = t; };
      const run = async (fn) => {
        if (busy) return; busy = true;
        const b = f.querySelector('.ac-go'); const was = b.textContent; b.disabled = true; b.textContent = 'One moment…'; say('');
        try { await fn(say); } catch (e) { say(e.message); } finally { busy = false; if (b.isConnected) { b.disabled = false; b.textContent = was; } }
      };
      f.addEventListener('submit', (e) => { e.preventDefault(); run(onSubmit.run); });
      f.addEventListener('click', (e) => {
        const act = e.target.closest('[data-act]')?.dataset.act;
        if (act === 'cancel') end(null); else if (act && acts[act]) run(acts[act]);
      });
      return { f, say };
    };

    let first = '';
    function login() {
      const { f, say } = form(`<p>${name ? `This page was opened by ${esc(name)}. ` : ''}What you typed is still here${sending ? ', and it is sent when you have signed in' : ''}.</p>
        <label for="ac-who">Email or mobile number</label>
        <input id="ac-who" name="username" autocomplete="username" autocapitalize="none" autocorrect="off" spellcheck="false" value="${esc(email)}"${email ? '' : ' autofocus'}>
        <label for="ac-pw">Password</label>
        <input id="ac-pw" name="password" type="password" autocomplete="current-password"${email ? ' autofocus' : ''}>`,
      { label: 'Sign in',
        run: async (tell) => {
          const id = f.querySelector('#ac-who').value.trim(); const pw = f.querySelector('#ac-pw');
          if (!id || !pw.value) { tell('Type your email or mobile number, and your password.'); return; }
          email = id;
          let r;
          try { r = await post('/api/auth/login', { email: id, password: pw.value }, { retry: false }); } catch (e) { pw.select(); throw e; }
          if (r?.mfa === 'code' && r.ticket) { step(() => code(r.ticket)); return; }
          await inside(tell);
        } },
      { passkey: async (tell) => { const { signInWithPasskey } = await import('./signin_methods.js'); await signInWithPasskey(post); await inside(tell); },
        checked: inside,
        foot: `<div class="ac-more"><button type="button" class="ghost" data-act="passkey" hidden>Use a passkey</button>
          <p>Forgot your password, or sign in another way? <a href="${signInPage('')}" target="_blank" rel="noopener">Open the sign-in page</a> beside this one, sign in there, and come back.</p>
          <button type="button" class="ghost" data-act="checked">I have signed in there</button>
          <p>No account yet? Ask the Owner to invite you.</p></div>` });
      if (first) { say(first); first = ''; }
      import('./signin_methods.js').then(async (m) => {
        const x = await fetch('/api/auth/methods', { credentials: 'same-origin', cache: 'no-store' });
        const r = x.ok ? await x.json() : null; const b = f.querySelector('[data-act="passkey"]');
        if (b && r?.passkeys && m.passkeySupported()) b.hidden = false;
      }).catch(() => { /* the password still works */ });
    }
    function code(ticket) {
      const { f } = form(`<p>Type the six digits from your authenticator app, or one of your recovery codes.</p>
        <label for="ac-code">Code</label>
        <input id="ac-code" autocomplete="one-time-code" autocapitalize="none" autocorrect="off" spellcheck="false" maxlength="16" autofocus>`,
      { label: 'Go on',
        run: async (tell) => {
          const i = f.querySelector('#ac-code');
          const v = i.value.toLowerCase().replace(/[^0-9a-f]/g, '').replace(/^([0-9a-f]{5})([0-9a-f]{5})$/, '$1-$2');
          if (!/^(\d{6}|[0-9a-f]{5}-[0-9a-f]{5})$/.test(v)) { tell('Type the six digits from your app, or a recovery code (ten letters and digits).'); return; }
          try { await post('/api/auth/login/code', { ticket, code: v }, { retry: false }); } catch (e) {
            /* The password's answer has run out (five minutes, or five wrong codes). */
            if (['expired', 'slow_down'].includes(e.body?.error)) { first = e.message; busy = false; step(login); return; }
            i.select(); throw e;
          }
          await inside(tell);
        } });
    }
    function setup() {
      form(`<p>You are signed in, and your account needs one more step before you can work.</p>
        <p><a href="${signInPage('setup')}" target="_blank" rel="noopener">Finish setting up your account</a>, then come back here.</p>`,
      { label: 'I have finished', run: inside });
    }
    login();
    dlg.showModal?.() ?? dlg.setAttribute('open', '');
    dlg.querySelector('[autofocus]')?.focus();
  });
}

/* One line above the page while nobody is signed in and something is typed on it. */
let shown = null;
export function showBar({ text, button, go }) {
  hideBar();
  shown = h(`<div class="access-bar" role="alert"><span>${esc(text)}</span><button type="button">${esc(button)}</button></div>`);
  const b = shown.querySelector('button');
  b.addEventListener('click', async () => { b.disabled = true; try { await go(); } finally { b.disabled = false; } });
  document.body.prepend(shown);
}
export function hideBar() { shown?.remove(); shown = null; }
