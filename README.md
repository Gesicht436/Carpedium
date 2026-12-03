# Cultural Section website

Multi-page club website (vanilla HTML/CSS/JS + a small Node API) with a secured admin console.

| Page | URL | Notes |
|------|-----|-------|
| Landing | `/` | hero, live events, gallery mosaic, teams strip, news |
| About | `/about` | story timeline, values, FAQ |
| Events | `/events` → `/events/upcoming`, `/events/ongoing`, `/events/earlier` | status is automatic from dates (manual override available) |
| Gallery | `/gallery` | category filters + lightbox |
| Teams | `/teams` | teams and members (photo, role, bio, socials) |
| Code of conduct | `/code-of-conduct` | **draft text — have the club review it** |
| Join the club | `/join`, `/join?f=<id>` | Google sign-in, details check, grouped questions, autosave, review. `/form` redirects here |
| My profile | `/me` | edit details, applications, download / delete my data |
| Privacy notice | `/privacy` | plain-language notice (**draft: have the club review it**) |
| Admin | `/console` | unlinked, `noindex`; the real protection is the login, not the URL |

## Run

```
npm start        # builds src/ -> dist/ and serves on http://localhost:3000
npm run build    # build only (Vercel runs this)
npm test         # unit + HTTP tests (node:test, no dependencies)
npm run check:fold   # above-the-fold + overflow check at 4 viewports (needs Playwright)
```

Environment variables

| Name | Purpose |
|------|---------|
| `ADMIN_USER` / `ADMIN_PASSWORD` | owner login (≥ 10 chars). In production the server refuses to log in without a non-default password. Locally, if unset, a random password is printed once on first start. |
| `ADMIN_TOTP_SECRET` | optional Base32 TOTP secret to enforce 2FA on the env owner account (admins can also enable 2FA per user in `/console` → *My account*). |
| `DATABASE_URL` | Postgres (Neon). Required on Vercel; optional locally. |
| `DATA_DIR` | local file store location (default `./data`) |
| `SITE_TZ_OFFSET_MIN` | club timezone offset used for event status (default `330` = IST) |
| `PORT` | local port |
| `GOOGLE_CLIENT_ID` | OAuth Web client ID (Sign in with Google). Required for member sign-in |
| `GOOGLE_CLIENT_SECRET` | needed only for the optional "import birthday / gender / phone" button |
| `GOOGLE_ALLOWED_HD` | optional, e.g. `iitp.ac.in`: only that Google Workspace domain may sign in. Unset = any Google account (institute accounts get a badge) |
| `SITE_URL` | public origin, e.g. `https://club.example.com`. Used to build the Google redirect URI (default: the request host) |
| `CLUB_CONTACT_EMAIL` | shown on `/privacy` as the data contact |
| `MEMBER_MIN_AGE` | minimum age to join (default 18) |
| `DEV_FAKE_LOGIN` | `1` enables a fake email login for local development. Ignored in production |

## Structure

```
src/pages/**      pages (front-matter + HTML); src/partials/ header, footer, CTA
src/static/       css/ js/ img/  (copied to dist as-is)
src/console/      admin console shell (built to /console)
scripts/build.js  zero-dependency builder + CSP guard (fails on inline script/style/handlers)
lib/              app (routes), auth, store (file + Postgres), validate, events, sheets
api/index.js      Vercel function entry
server.js         local server
```

Edit the nav/footer once in `src/partials/` and every page follows.

## Member sign-in with Google

Two tiers, on purpose:

1. **Sign in** (instant, non-sensitive scopes): name, email, photo, locale, institute domain. The browser gets a one-time server nonce, Google returns an ID token, and `lib/google.js` verifies signature (RS256 + Google's JWKS), issuer, audience, expiry, nonce and verified email before a member exists. Members are keyed by Google's stable `sub` (never exposed to the browser). The photo is copied into our own store, so pages never hot-link Google.
2. **Import more** (optional button on the details step): authorization-code flow with PKCE for `user.birthday.read`, `user.gender.read`, `user.phonenumbers.read`. One People API call, then the token is discarded (no offline access). Google only returns a birthday the person has set, sometimes without the year.

Google does **not** provide roll number, branch, year or hostel; those stay as form questions. Members are a separate collection with a separate session cookie (`SameSite=Lax`, needed for the Google redirect back); a member session can never reach `/api/admin/*`, and Google never grants admin rights.

**Setup (owner, once)**
1. Google Cloud Console → new project → *APIs & Services → OAuth consent screen* (External; app name, logo, support email, authorised domain, link to `/privacy`).
2. *Credentials → Create OAuth client ID → Web application*. Authorised JavaScript origins: your site origin(s) and `http://localhost:3000`. Authorised redirect URI (tier 2 only): `<SITE_URL>/api/auth/google/callback`.
3. Set `GOOGLE_CLIENT_ID` (+ `GOOGLE_CLIENT_SECRET` for the import button) in Vercel and redeploy.
4. Basic sign-in works immediately. **The import button needs Google's sensitive-scope verification** (verified domain, public privacy policy, scope justification, demo video; can take days). Until approved, only test users you list on the consent screen can use it, and others see an "unverified app" warning. If you do not need birthdays, leave `GOOGLE_CLIENT_SECRET` unset and the button never appears.
5. Locally without credentials: `DEV_FAKE_LOGIN=1 npm start` shows a plain email form instead of Google's button.

The CSP allows only `accounts.google.com/gsi/*` for the sign-in button; `Cross-Origin-Opener-Policy` is `same-origin-allow-popups` so Google's popup can reply.

## Join flow

Not signed in → one screen with the Google button and three trust lines. Signed in → **Check your details** (filled from Google, editable) → questions grouped 3 per step on desktop and one per step on phones → **review** with edit links → explicit consent (not pre-ticked) → done. Answers autosave to the server per member, so a closed tab or a new device resumes at the same step; one submission per member, editable until the form closes. Under-18s are refused (birthday if known, otherwise a confirm box). In the form builder, each question can be set to "fill from the member's account" (name, email, phone, date of birth, gender); older forms without that setting get sensible guesses.

## Admin console (`/console`)

Permissions per user: forms, responses, connections, news, photos, events, teams, users. Owner can add editors with a subset.

- **Events** — title, category, start/end (club local time), venue, cover image, attached event photos (shown in the event modal and lightbox when visitors click the card), festival week/tier metadata for the landing schedule, optional capacity, registration form. Status is computed; "override" pins it. Run `DATABASE_URL=... node scripts/seed-carpe-diem.js` once to import the December 12–27 Carpe Diem schedule into an existing database.
- **Gallery** — upload (auto-resized), caption, category, order.
- **Teams** — create teams, add members with photo/role/bio/Instagram/LinkedIn, reorder.
- **Members** (new permission `members`) — everyone who signed in, search, profile + consent record, CSV export, delete. Responses and CSV/Sheets rows now carry `Member` and `Member email` columns.
- **Forms, responses, Sheets/Excel export, announcements, users, 2FA** — per-user TOTP 2FA under *My account* (managers with `users` permission can reset a teammate's 2FA).

## Security model

- Passwords: async scrypt, per-user salt; ≥ 10 chars, not common.
- Sessions: random 32-byte token in an `HttpOnly`, `SameSite=Strict` cookie (`__Host-` prefix on HTTPS); only its SHA-256 is stored. 30 min idle / 8 h absolute. Rotated on password change.
- CSRF: per-session token in `X-CSRF-Token` + `Origin` check on every non-GET.
- Brute force: 20 failed logins / IP and 8 / username per 15 min.
- CSP: `script-src 'self'`, no inline anything (enforced at build). Same policy in `lib/http.js` and `vercel.json` (a test keeps them equal).
- Uploads: magic-byte sniffing, size caps, served from `/photo/:id` with `nosniff`.
- CSV export neutralises spreadsheet formula injection.
- All admin permissions are enforced server-side per route.
- Members: ID tokens verified server-side with single-use nonces; separate session store and cookie; CSRF + Origin checks on every write; rate-limited sign-in, drafts and submissions; self-service export and deletion (`/me`); consent records (notice version + time) with each submission.

## Privacy / DPDP notes

India's DPDP Act 2023 and the Rules notified in November 2025 (most duties phase in around mid-2027; verify against the official text) call for a clear notice, purpose limitation, deletion once the purpose ends, and verifiable parental consent for minors. This build: shows a notice before collecting, collects only the fields the form uses (birthday/gender/phone optional), records consent per submission, offers self-service deletion, and admits adults only. Still to do by the club: review `/privacy`, set `CLUB_CONTACT_EMAIL`, decide a retention period for inactive members, and remove copies from any Google Sheet when someone asks (a deleted account cannot recall rows already pushed there).

Known limits: the Google script is allowed on every page by the CSP (limited to `accounts.google.com/gsi/client`); member lookups by email in the admin list scan all members (fine for a club, add an index if you pass a few thousand); photos live in Postgres as base64 on Vercel (fine for a club-sized gallery, move to object storage if it grows); demo teams and sample earlier events are seeded only for the local file store.

## Deploy on Vercel

1. Storage → create **Neon Postgres** and connect it (adds `DATABASE_URL`).
2. Settings → Environment Variables → set `ADMIN_USER`, `ADMIN_PASSWORD` (strong) for Production.
3. Redeploy. Tables are created on first visit; the owner account follows the env values.
