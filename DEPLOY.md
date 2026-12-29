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
- SQLite and uploads live on the instance filesystem and reset on
  redeploy. Demo reports are seeded automatically. For permanent data,
  attach a Render persistent disk or move to Postgres.
- Model accuracy caveats from `docs/MODEL_RESULTS.md` apply to the live
  deployment too.
