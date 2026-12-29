# Deploy CivicLens (free, Render)

Live deployment (Render assigned suffixed URLs because the plain service
names were already taken — always use these exact addresses):

- **Frontend (open this):** https://civiclens-frontend-sz0u.onrender.com
- **Backend API:** https://civiclens-backend-ueeo.onrender.com
  (root `/` returns "Not Found" — expected; check `/api/health` instead)

The repo contains `render.yaml`, a Render Blueprint that creates both
services and wires them to the real URLs above:

- `civiclens-backend` — FastAPI. Its build downloads the public dataset
  (cap 300/class) and trains the model, so the live API uses the trained
  classifier, not the heuristic baseline. `CORS_ORIGINS` allows the real
  frontend origin.
- `civiclens-frontend` — React/Vite static site, wired to the backend via
  `VITE_API_BASE=https://civiclens-backend-ueeo.onrender.com`.

## Steps (fresh setup)

1. Create a free account at https://render.com (sign in with GitHub).
2. Dashboard → **New** → **Blueprint**.
3. Connect the `panchalrakshit/CivicLens-Tracker` repository.
4. Render reads `render.yaml` and shows both services → **Apply**.
5. Wait for both builds. Backend build takes longer (dataset download +
   training). Frontend is quick.
6. Open the frontend URL Render shows at the top of the service page —
   do not guess the address from the service name.

If Render assigns different service URLs (name already taken), update
`VITE_API_BASE` in `render.yaml` to the real backend URL and
`CORS_ORIGINS` to the real frontend URL, push, and let both services
redeploy. After a redeploy, hard-refresh the site (Ctrl+Shift+R) — the
PWA service worker can otherwise keep showing the cached old version.

## Required environment variables (backend service)

Set these in Render → backend service → **Environment** — never commit
real values to the repo:

- `ADMIN_PASSWORD` — change from the documented demo default.
- `AUTH_SECRET` — a long random value for signing login tokens.

## Free-tier notes

- Free web services sleep after inactivity; the first request after sleep
  can take ~1 minute to wake.
- Uploads still live on the instance filesystem and reset on redeploy
  (report rows/accounts now persist in Postgres; uploaded photo files
  do not). Demo reports are seeded automatically on an empty database.
- Model accuracy caveats from `docs/MODEL_RESULTS.md` apply to the live
  deployment too.

## Persistent database (accounts survive redeploys)

The backend uses Postgres whenever `DATABASE_URL` is set
(`postgres://`/`postgresql://` URLs get the psycopg driver automatically)
and falls back to local SQLite only when it is unset (local dev/tests).
`GET /api/health` reports `"database": "postgresql"` or `"sqlite"` —
check that field to confirm which one is live.

`render.yaml` declares a Render Postgres database `civiclens-db` and
wires its connection string into the backend as `DATABASE_URL`
(`fromDatabase`). After pushing a blueprint change like this, Render may
ask you to **sync/approve the blueprint** in the dashboard
(Blueprints → CivicLens → review changes → Apply) before the database is
created and the backend redeploys with it.

### ⚠️ Render free Postgres is NOT permanent

Per Render's free-tier docs (checked Dec 2026): free Postgres is
**1 GB, one per workspace, no backups, and expires 30 days after
creation** — then a 14-day grace period to upgrade to a paid plan,
after which Render deletes the database and its data. It survives
redeploys (unlike SQLite), but do not treat it as forever storage.
Check the expiry on the database's page in the Render dashboard.

### Truly permanent free option (recommended): Neon or Supabase

1. Create a free Postgres project at neon.tech (or supabase.com).
2. Copy its connection string.
3. Render → `civiclens-backend` → **Environment** → set
   `DATABASE_URL` to that string (manual value overrides the blueprint
   wiring; if the blueprint re-syncs, remove/rename the `fromDatabase`
   entry in `render.yaml` so it does not overwrite it).
4. Redeploy the backend and confirm `/api/health` shows
   `"database": "postgresql"`.

### Switching databases does not migrate old data

Accounts/reports in the old ephemeral SQLite are **not** copied over.
After the switch, demo reports re-seed and every user (including you)
must **create their account once more** — after that it persists across
redeploys for as long as the Postgres instance itself lives.
