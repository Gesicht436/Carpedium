# Activation and editing guide (for the owner and for AI agents)

## 1. Edit contact details
`src/site.json` (email, phone, instagram, venue) feeds every page via `{{site.key}}`. Edit, then `npm run build`.
Sponsor tiers, leadership and metrics: `src/pages/sponsors.html` (search for `[Name]`, `[Add achievement]`).

## 2. Google sign-in (already implemented in lib/google.js and the join flow; only credentials are missing)
1. console.cloud.google.com -> new project -> APIs & Services -> OAuth consent screen (External; app name, logo, support email, link to /privacy).
2. Credentials -> Create OAuth client ID -> Web application. Authorised JavaScript origins: your site origin and http://localhost:3000.
3. Set env var `GOOGLE_CLIENT_ID` (Vercel -> Settings -> Environment Variables -> Production) and `SITE_URL`. Redeploy.
4. Optional: `GOOGLE_ALLOWED_HD=iitp.ac.in` restricts to institute accounts. `GOOGLE_CLIENT_SECRET` is only for the optional birthday import (needs Google verification; skip it).
5. Local test without Google: `DEV_FAKE_LOGIN=1 npm start`.

## 3. Admin
Set `ADMIN_USER` and `ADMIN_PASSWORD` (10+ chars) in the host env. Log in at `/console`, then add the other officials as users with limited permissions.

## 4. Database (Supabase) - NOT done yet
`lib/store.js` uses `@neondatabase/serverless`, which cannot talk to Supabase. To switch: `npm i pg`, replace the Neon client in `lib/store.js` with `new pg.Pool({connectionString: process.env.DATABASE_URL, ssl:{rejectUnauthorized:false}})`, use Supabase's pooled (port 6543) connection string, keep the same SQL. Until then Neon's free tier works unchanged.

## 5. Real events
Events live in the database: add them at `/console` -> Events (set start AND end times; multi-day events need an end). The landing-page schedule is still static HTML in `src/pages/index.html`.
