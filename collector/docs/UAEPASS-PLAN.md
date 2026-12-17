# UAE PASS sign-in — PARKED (2026-12-17)

The operator, 2026-12-17: "I want to utilize UAE pass for everyone to log in. After that I don't think we
need the 2FA for everyone else except admin." Audited the same day, then: "UAE pass let's pin it till we get
to it." Nothing is built. This file holds the audit so the next session starts from it, not from zero.

## Where the dashboard stands (measured on production, 2026-12-17, read-only)

- **Sign-in is optional.** `ACCESS_MODE` is unset, so the mode is `open`: anyone with the address sees the
  whole dashboard.
- **Accounts:** one (the Owner, two-step on). No sign-ins in the last 30 days.
- **Off:** company single sign-on, passkeys, `ADMIN_TOKEN`.
- **Two-step policy is already "admins only".** `access_config` has no `mfa` key, so the default `'admins'`
  applies: the Owner and Access-admin roles (`api/access/middleware.js` `mfaRequired`). The operator's second
  wish is the current rule.
- **Already built and reusable:** password + TOTP, passkeys (`api/access/webauthn.js`), sessions, roles and
  grants, step-up, four-eyes, the audit log, and an OIDC client for one company issuer
  (`api/access/oidc.js`, `signin_methods.js`).
- **"Everyone logs in" also means turning sign-in from optional to required** (`ACCESS_MODE=enforced`). Every
  person who uses the dashboard needs an account and a role first. `/api/public/v1/*` and `/api/health` stay
  public (manifest `public: true`).

## What UAE PASS is

Sources: the operator's toolkit (`SDG-UAEPASS_SP_Authentication_Integration_OAuth_DP_2.0.pdf`, Jan 2020)
and docs.uaepass.ae, read 2026-12-17.

**Protocol.** OAuth 2.0 authorization code. Identity comes from userinfo, not an ID token.
- Production: `https://id.uaepass.ae/idshub/{authorize,token,userinfo,logout}`.
- Staging: `https://stg-id.uaepass.ae/idshub/…`.
- The 2020 PDF names older QA hosts (`qa-id.uaepass.ae/trustedx-…`); the current docs supersede them.

**Requests.**
- Scope: `urn:uae:digitalid:profile:general`.
- `acr_values`: `urn:safelayer:tws:policies:authentication:level:low` for the web.
- `ui_locales=en|ar`; `state` is mandatory in practice.
- Token call: client secret by HTTP Basic ONLY (never in the query or body), multipart form. Access token:
  3600 s, no refresh token.

**Not our OIDC client as-is.** No discovery document and no JWKS are documented on `idshub`; both answer 403.
The underlying `ids.uaepass.ae` publishes full OIDC (S256 PKCE, JWKS), but whether a private client gets
`openid` or PKCE through `idshub` is not documented. Plan for a small UAE PASS adapter (authorize → token →
userinfo) that ends in the existing `startSession`.

**User data.**
- Every level: `uuid`, `userType`, `mobile`, `email`, `firstnameEN`, `lastnameEN`.
- SOP2/SOP3 only: `idn` (the Emirates ID), full and Arabic names, nationality, gender.
- `acr` and `amr` (e.g. `…:methods:mobileid`). Do not key on `sub`: the samples disagree.

**Linking.**
- Store `uuid` and match on it every time.
- Automatic linking by a verified Emirates ID is allowed.
- Email and mobile must NOT be the key: users can change them.
- SOP1 (basic) accounts carry no Emirates ID. Refuse them with UAE PASS's official message (use case 1.1.1
  "existing users only", SOP2/SOP3).

**Rules they assess.**
- UI and flow:
  - official buttons and texts only, and official EN/AR error messages;
  - the user starts the login, never an automatic redirect;
  - the UAE PASS flow is separate from local login, so a password fallback may remain.
- Logout must also redirect to `/idshub/logout`.
- Security and data:
  - exact HTTPS redirect URIs;
  - the secret server-side only, kept in the environment, never in Settings (as `oidc.js` already does);
  - Emirates ID and contact details encrypted at rest;
  - never log tokens or codes.

**Two-step after UAE PASS.** A UAE PASS login is a push to the registered phone app with number matching,
and the app has a PIN. That is reasonable to treat as two-factor for non-admins, though UAE PASS never
officially calls it that. An admin's extra code or passkey after UAE PASS is allowed for private companies
only with the onboarding team's approval, declared in the use case.

**Onboarding (the long pole).**
- Private companies are eligible (trade licence); no fee per the FAQ.
- Steps:
  1. A request on the developer portal.
  2. A questionnaire, a flow diagram and mock-ups.
  3. Use-case approval.
  4. Staging credentials.
  5. A Service Provider Agreement.
  6. An assessment with video recordings of every scenario.
  7. A go-live form, then production credentials.
- No published lead time. Shared POC sandbox credentials are published on docs.uaepass.ae for building before
  approval (staging only).

**Not needed for the web:** the toolkit's Android/iOS sample apps (the in-app WebView flow) and the
digital-signature kit. The "Developer Portal Toolkit" upload was a saved HTML page, not a toolkit.

## The build, when it is picked up

1. A UAE PASS adapter: start, callback, userinfo, logout. It ends in the existing session, audit and step-up.
2. Linking: a table of `uuid` per user, automatic by Emirates ID, refuse unknown people and SOP1.
3. Emirates ID kept as a keyed hash, or encrypted, never plain.
4. The official button and messages on the sign-in pages, desktop and phone.
5. Admins: UAE PASS plus their code or passkey. Everyone else: UAE PASS alone. That means a one-line change
   to the "multi-factor session" rule in `middleware.js` identify, where a UAE PASS session satisfies MFA
   only for non-admins.
6. Break-glass: the Owner keeps password + two-step for a UAE PASS outage.
7. Accounts and roles for everyone, then `ACCESS_MODE=enforced`.
8. Tests, standing notes, deploy, verification, and the assessment videos.

## Decisions waiting on the operator

1. Who is "everyone": office staff only, or drivers too?
2. Linking: the admin enters each person's Emirates ID up front (recommended), or each person links once with
   a password?
3. Admins: UAE PASS plus a code or passkey (recommended), or UAE PASS alone?
4. People without UAE PASS (non-residents, outside accountants): keep password + two-step, or no access?
5. A company domain for the return address (recommended; possibly required) instead of `*.ondigitalocean.app`?
6. Who files the onboarding request (it needs the trade licence)?
