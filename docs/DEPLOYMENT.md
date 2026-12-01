# Deploying PathWise on AletCloud

Production runs on AletCloud app hosting under **pathwise-et.com**. The Render
copy (`render.yaml`) stays as a fallback until this deployment has been
verified; both build from the `main` branch of `abdi-kumsa/pathwise`.

## What runs where

| Piece | AletCloud resource | Source | Public address |
|---|---|---|---|
| React frontend | app `pathwise-web` (Dockerfile, nginx) | `frontend/Dockerfile` on `main` | https://pathwise-et.com (and www) |
| FastAPI backend | app `pathwise-backend` (Dockerfile, project `pathwise-api`) | repo root `Dockerfile` on `main` | https://api.pathwise-et.com |
| PostgreSQL | managed database `pathwise-db` | AletCloud-managed, private | not public |
| DNS | domain `pathwise-et.com` | AletCloud zone editor | — |

The frontend and the database live in the hosting project `pathwise`; the API
has its own project, `pathwise-api`, because apps that share a project share
one domain routed by path, and the API is served on its own hostname instead.
TLS certificates are issued and renewed by the platform.

The API was created through the MCP with the framework hint `PYTHON`; the
repository Dockerfile then takes precedence over stack detection. An app
created with no hint is treated as a static site and never builds the
Dockerfile.

The frontend builds from `frontend/Dockerfile` (node build stage, then
nginx-unprivileged on `$PORT` with the SPA fallback and the security
headers). It cannot use the platform's plain static build: once the API
Dockerfile existed at the repository root, every redeploy of the frontend app
picked that file up instead and the build was discarded at verification.
An app's own `Dockerfile` under its root directory wins over the root one.

`frontend/vite.config.js` pins `NODE_ENV=production` for `vite build`. The
build host exports `NODE_ENV=development`, which Vite honours, and the first
build shipped React's development bundle. Do not set `NODE_ENV` on the app
instead: `npm ci` then skips devDependencies and the build fails.

On first start against an empty database the log shows `Startup seed failed:
No module named 'load_to_db'`. That seed fills the four leftover US tables
from `data/*.csv`, which the image does not ship; nothing on the Ethiopia
request path reads them, so the message is expected.

The backend image is built from the repository root so that `ml/`,
`data/ethiopia/` and `docs/spec/` sit beside `backend/`, which is how the
services resolve them. The frontend build reads `frontend/.env.production`
for the API origin.

## Domain and DNS

pathwise-et.com is registered at AletCloud, so its zone is edited in the
AletCloud console (Domains → pathwise-et.com → DNS) or with the MCP DNS tools
[`getDnsRecords`, `addDnsRecord`, `updateDnsRecord`]. The hosting edge is
**196.190.212.130**; every hosted app resolves to it and the edge routes by
hostname.

| Host | Type | Value | Purpose |
|---|---|---|---|
| `@` | A | 196.190.212.130 | frontend (written at registration) |
| `www` | CNAME | pathwise-et.com | frontend |
| `api` | A | 196.190.212.130 | API (added 1 Dec 2026) |

The registrar rejects TTLs under 7200 seconds. Each app has its custom
hostname set in its settings (console → app → Domains) [`configureAppDomain`];
that step does not write DNS records. Certificates are issued by Let's
Encrypt once the record resolves (re-checked every ten minutes) and renewed
automatically. HTTP is redirected to HTTPS at the edge.

## Secrets

Set as environment variables on `pathwise-backend` only. None of them are in git.

| Variable | Where it comes from |
|---|---|
| `DATABASE_URL`, `DB_*`, `PG*` | injected by AletCloud when the database is connected to the app |
| `JWT_SECRET` | generated once (`python -c "import secrets; print(secrets.token_urlsafe(48))"`) |
| `DEMO_PASSWORD` | generated once; seeds the five demo accounts on an empty users table |
| `ENV=production`, `TRUST_PROXY=1`, `FRONTEND_URL`, `JWT_EXPIRE_MINUTES` | plain configuration |

A local copy for the operator lives in `.env.production.local`, which
`.gitignore` excludes. Rotating `DEMO_PASSWORD` later does not change accounts
that already exist; reset those from the admin console.

## Everyday operations

Everything below can be done in the AletCloud console (App hosting →
project `pathwise`) or through the AletCloud MCP tools from Claude Code in
this folder. The MCP tool names are given in brackets.

**Deploy.** Merge to `main`. With GitHub authorised in the AletCloud console
(App hosting → Connect GitHub, once per account) every push to `main` rebuilds
and releases both apps; the old version keeps serving until the new one passes
its health check. Until GitHub is authorised, pushes do not trigger builds and
each deploy is a manual *Redeploy*.
To force a rebuild without a commit: console → app → *Redeploy*
[`redeployApp`].

**Restart without rebuilding.** Console → app → *Restart* [`restartApp`].
Environment-variable changes take effect on the next restart or deploy.

**Logs.** Console → app → *Logs* (live stream or snapshot) [`appLogs`,
default 100 lines]. Database logs: console → database → *Logs*
[`databaseLogs`]. Build logs stream in the console while a build runs.

**Check health.**

```powershell
curl.exe -s https://api.pathwise-et.com/health
```

Expected: `{"status":"ok","models":{},"legacy_us_models":false}`.

**Change configuration.** Console → app → *Environment*. With the MCP tools
read the current set first [`getAppEnv`] and write back the complete merged
map [`setAppEnv`]: the set call replaces every variable. Then restart.

## Slow first requests

The Ethiopia forecasts are fitted in memory and cached (`ml/_memo.py`). On
the Pro plan's half CPU a cold fit takes 30 to 60 seconds, so the API warms
the cache at start-up and a background loop refreshes entries every 15
minutes before they expire (`_forecast_warm_loop` in `backend/main.py`). The
log line `Forecast memo warm in N s` appears once after a deploy; `Forecast
memo refresh: {...}` appears when the loop recomputed something. If users
see "The server took too long to respond" on a dashboard, check that line
is present and that the app has not restarted (an out-of-memory restart
shows as repeated start-up lines); moving the app up one plan doubles the
CPU and memory.

## Roll back

AletCloud keeps a deployment history per app but has no one-click rollback,
so a rollback is a redeploy of a known-good commit:

1. Find the last good commit: `git log --oneline main`.
2. Revert on `main` and push; the push redeploys automatically:

   ```powershell
   git revert --no-edit <bad-commit>; git push origin main
   ```

   For several commits, `git revert --no-edit <good>..<bad>`.
3. Watch the build in the console and confirm `/health` and the sign-in page.

The database is not rolled back by this. Paid database plans take a daily
backup (7-day retention by default); console → database → *Backups* restores
one, which **replaces** the current contents, so take a manual backup first.

## Scaling and cost

Apps and the database are billed by the minute against a monthly price and
draw from the one wallet (console → Billing) [`getBalance`, `getUsage`]. If
the API runs out of memory (restarts in the logs, 502s under load), move
`pathwise-backend` up one plan in the console; the database resizes the same way
and keeps its host and credentials.

## Local production rehearsal

```powershell
docker build -t pathwise-api .
docker run --rm -p 8010:8000 --env-file .env.production.local -e PORT=8000 pathwise-api
```

This does not touch the `docker compose` stack used for development.
