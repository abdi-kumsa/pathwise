# Deploying PathWise on AletCloud

Production runs on AletCloud app hosting under **pathwise-et.com**. The Render
copy (`render.yaml`) stays as a fallback until this deployment has been
verified; both build from the `main` branch of `abdi-kumsa/pathwise`.

## What runs where

| Piece | AletCloud resource | Source | Public address |
|---|---|---|---|
| React frontend | app `pathwise-web` (static, Vite) | `frontend/` on `main` | https://pathwise-et.com (and www) |
| FastAPI backend | app `pathwise-api` (Dockerfile) | repo root `Dockerfile` on `main` | https://api.pathwise-et.com |
| PostgreSQL | managed database `pathwise-db` | AletCloud-managed, private | not public |
| DNS | domain `pathwise-et.com` | AletCloud zone editor | — |

All three live in the hosting project `pathwise`. TLS certificates are issued
and renewed by the platform.

The backend image is built from the repository root so that `ml/`,
`data/ethiopia/` and `docs/spec/` sit beside `backend/`, which is how the
services resolve them. The frontend build reads `frontend/.env.production`
for the API origin; the same variable set on the app overrides it.

## Secrets

Set as environment variables on `pathwise-api` only. None of them are in git.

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

**Deploy.** Merge to `main`. Every push to `main` rebuilds and releases both
apps; the old version keeps serving until the new one passes its health check.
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
`pathwise-api` up one plan in the console; the database resizes the same way
and keeps its host and credentials.

## Local production rehearsal

```powershell
docker build -t pathwise-api .
docker run --rm -p 8010:8000 --env-file .env.production.local -e PORT=8000 pathwise-api
```

This does not touch the `docker compose` stack used for development.
