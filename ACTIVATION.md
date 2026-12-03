# Activation and editing guide (for the owner and for AI agents)

## 1. Edit contact & leadership details
`src/site.json` (`email`, `phone`, `instagram`, `leadLinkedin`, `venue`) feeds every page via `{{site.key}}`. Edit `leadLinkedin` to update Roshan's LinkedIn profile URL across the homepage and footer at once, then run `npm run build`.

## 2. Google sign-in (already implemented in lib/google.js and the join flow; only credentials are missing)
1. console.cloud.google.com -> new project -> APIs & Services -> OAuth consent screen (External; app name, logo, support email, link to /privacy).
2. Credentials -> Create OAuth client ID -> Web application. Authorised JavaScript origins: your site origin and http://localhost:3000.
3. Set env var `GOOGLE_CLIENT_ID` (Vercel -> Settings -> Environment Variables -> Production) and `SITE_URL`. Redeploy.
4. Optional: `GOOGLE_ALLOWED_HD=iitp.ac.in` restricts to institute accounts. `GOOGLE_CLIENT_SECRET` is only for the optional birthday import (needs Google verification; skip it).
5. Local test without Google: `DEV_FAKE_LOGIN=1 npm start`.

## 3. Admin & 2FA
Set `ADMIN_USER` and `ADMIN_PASSWORD` (10+ chars) in the host env. Log in at `/console`, enable 2FA under **My account** (or set `ADMIN_TOTP_SECRET` in env for the owner), and add the other officials as users with limited permissions instead of sharing the owner login.

## 4. Database (Supabase) - NOT done yet
`lib/store.js` uses `@neondatabase/serverless`, which cannot talk to Supabase. To switch: `npm i pg`, replace the Neon client in `lib/store.js` with `new pg.Pool({connectionString: process.env.DATABASE_URL, ssl:{rejectUnauthorized:false}})`, use Supabase's pooled (port 6543) connection string, keep the same SQL. Until then Neon's free tier works unchanged.

## 5. Real events & event photos
Events live in the database (`/api/events`) and feed both the landing-page Week 1 / Week 2 schedule tabs and `/events/*`:
- Fresh databases seed the Dec 12–27 Carpe Diem lineup automatically. For an already-initialized production Postgres database, run `DATABASE_URL=... node scripts/seed-carpe-diem.js` once (idempotent; add `--force` only if you want to overwrite existing entries with defaults).
- Adjust exact clock times, venues, registration forms, and attach highlight photos (especially on earlier events) at `/console` -> **Events**.
