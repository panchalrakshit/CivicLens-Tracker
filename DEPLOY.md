# Deploy CivicLens (free, Render)

The repo contains `render.yaml`, a Render Blueprint that creates both services:

- `civiclens-backend` — FastAPI. Its build downloads the public dataset
  (cap 300/class) and trains the model, so the live API uses the trained
  classifier, not the heuristic baseline.
- `civiclens-frontend` — React/Vite static site, wired to the backend via
  `VITE_API_BASE`.

## Steps

1. Create a free account at https://render.com (sign in with GitHub).
2. Dashboard → **New** → **Blueprint**.
3. Connect the `panchalrakshit/CivicLens-Tracker` repository.
4. Render reads `render.yaml` and shows both services → **Apply**.
5. Wait for both builds. Backend build takes longer (dataset download +
   training). Frontend is quick.
6. Open `https://civiclens-frontend.onrender.com`.

If Render assigns different service names/URLs (name already taken), update:
- `VITE_API_BASE` on the frontend service to the backend URL, then redeploy
  the frontend.
- `CORS_ORIGINS` on the backend service to the frontend URL, then redeploy
  the backend.

## Free-tier notes

- Free web services sleep after inactivity; the first request after sleep
  can take ~1 minute to wake.
- SQLite and uploads live on the instance filesystem and reset on redeploy.
  Demo reports are seeded automatically. For permanent data, attach a
  Render persistent disk or move to Postgres.
- Model accuracy caveats from `docs/MODEL_RESULTS.md` apply to the live
  deployment too.
