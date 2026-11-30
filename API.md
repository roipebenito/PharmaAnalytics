# PharmaAnalytics — Express + Supabase backend

The backend is a plain **Node.js / Express API backed directly by Supabase**.
There are no ports, adapters or swappable stores: `server/db.js` calls the
Supabase client, `server/api.js` defines the routes, and `server/reports.js`
calculates reports.

The browser still calls the same `/api/...` URLs and keeps an offline
`localStorage` cache. The top bar shows **API online** only when Express and
Supabase are both reachable.

---

## 1. Set up Supabase

1. Create a project at <https://supabase.com/dashboard>.
2. Open **SQL Editor** in that project and run [`supabase/schema.sql`](supabase/schema.sql):
   ```sql
   create table if not exists public.workspaces (
     name text primary key,
     state jsonb,
     session jsonb,
     state_updated_at text,
     session_updated_at text
   );
   grant usage on schema public to service_role;
   grant select, insert, update, delete on public.workspaces to service_role;
   alter table public.workspaces enable row level security;
   ```
   The `grant` lines are required. Without them a valid `service_role` key still
   gets `permission denied for table workspaces`.
3. Copy `.env.example` to `.env` and fill in your project values:
   ```powershell
   Copy-Item .env.example .env
   ```
   ```dotenv
   SUPABASE_URL=https://YOUR-PROJECT.supabase.co
   SUPABASE_SERVICE_ROLE_KEY=YOUR-SERVICE-ROLE-KEY
   PORT=3000
   ```
   Find both values in **Project Settings → API**. Keep the service role key on
   the server only; never put it in browser code.

4. Start the app:
   ```powershell
   cd "C:\Users\MSI\Desktop\PharmaAnalytics FINAL"
   npm.cmd install
   npm.cmd start
   ```
   Open **http://localhost:3000/**.

| Command | What it does |
| --- | --- |
| `npm.cmd start` | Start the Express API + web app |
| `npm.cmd run dev` | Same, with auto-restart when server files change |
| `npm.cmd run db:check` | Verify URL, key, table grants and visible workspaces |
| `npm.cmd run migrate` | Copy the old `server/data/pharma.json` workspaces into Supabase |
| `npm.cmd run merge:devices` | Merge old `mine:<device-id>` rows into the shared `mine` row |
| `npm.cmd run check` | Syntax-check the server files |
| `npm.cmd test` | Run the Supabase-layer tests with a fake client |

Use `npm.cmd`, not `npm.ps1` — PowerShell blocks the `npm.ps1` launcher here.

---

## 2. Configuration

| Variable | Required | Meaning |
| --- | --- | --- |
| `SUPABASE_URL` | yes | `https://YOUR-PROJECT.supabase.co` |
| `SUPABASE_SERVICE_ROLE_KEY` | yes (recommended) | Server-only key that bypasses Row Level Security |
| `SUPABASE_ANON_KEY` | alternative | Only if you add RLS policies that allow the anon key to read/write |
| `PORT` | no, default `3000` | HTTP port |
| `HOST` | no, default `0.0.0.0` | Bind address |

`loadConfig()` reads real environment variables first, then a local `.env`
file. The `.env` file is ignored by Git.

---

## 3. Database

One table holds whole workspace snapshots:

```sql
create table public.workspaces (
  name text primary key,
  state jsonb,
  session jsonb,
  state_updated_at text,
  session_updated_at text
);
```

Timestamps are ISO strings so timezone settings cannot change what the API
returns. `state` and `session` are JSONB snapshots. Row Level Security stays
on with no policies; the service role key is used only by Express.

### Workspace names

| Name | Who uses it |
| --- | --- |
| `mine` | **My data** — the real shared workspace used by every employee/creator and device |
| `demo` | The shared sample workspace — every device sees the same showcase data |
| `mine:<24-char-device-id>` | Old per-device workspaces from the previous design; no longer written by the app |

The browser no longer generates a `pharma_device_id`. Both workspaces are
shared through Supabase, so a new account or product created by `roi.creator`
appears on every device within a few seconds. The signed-in account is still
stored per browser (`pharma_user` / `pharma_demo_user`), so different people can
be signed in as different roles at the same time.

Inspect the table in the Supabase **Table Editor** or SQL Editor:

```sql
select name,
       jsonb_array_length(state -> 'accounts') as accounts,
       jsonb_array_length(state -> 'products') as products,
       state_updated_at
from public.workspaces
order by name;
```

### Migrating the old `mine` workspace

The old JSON store (`server/data/pharma.json`) contains the shared `mine`
snapshot. `mine` is now the live workspace directly.

1. Run the updated `supabase/schema.sql` once in the SQL Editor. The `grant`
   lines are required.
2. Run `npm.cmd run migrate`. It uploads the old `mine` and `demo` snapshots to
   Supabase.
3. If you created data in an old `mine:<device-id>` workspace, run
   `npm.cmd run merge:devices` once. It adds any accounts/products/sales from
   those rows into the shared `mine` row without deleting duplicates.

---

## 4. Files

```
server/server.js               process entry + graceful shutdown
server/app.js                  Express app, static files, error handler
server/config.js               environment/.env configuration
server/db.js                   Supabase client + workspace queries
server/api.js                  REST routes
server/reports.js              sales/analytics selectors
server/tests/database.test.js  Supabase-layer tests with a fake client
supabase/schema.sql            table to run once in the SQL Editor
.env.example                   credential template
server/data/pharma.json        old JSON file, no longer used by the app
```

---

## 5. Endpoints

All responses are JSON with `{"ok":true, ...}`.

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/api/health` | `{ok, version, adapter:"supabase", uptimeSeconds}` |
| `GET` | `/api/workspaces` | List stored workspaces and sizes |
| `GET` | `/api/workspaces/:name/state` | Read a snapshot |
| `PUT` | `/api/workspaces/:name/state` | Save a snapshot: `{state:{...}}` |
| `GET` | `/api/workspaces/:name/session` | Read the saved login |
| `PUT` | `/api/workspaces/:name/session` | Save the login: `{session:{...}}` |
| `DELETE` | `/api/workspaces/:name/session` | Sign out on the server |
| `GET` | `/api/workspaces/:name/meta` | Record counts and timestamps |
| `GET` | `/api/workspaces/:name/collections/:name` | One array from the snapshot |
| `GET` | `/api/workspaces/:name/reports/sales?period=month&value=2026-11` | Sales report |
| `GET` | `/api/workspaces/:name/reports/analytics?range=month` | Analytics report |
| `DELETE` | `/api/workspaces/:name?confirm=yes` | Reset one workspace |

`:name` is normally `mine` (real data) or `demo` (showcase). Old `mine:<device-id>` names are still accepted by the API for one-off migration/reset.

Collection names for `/collections/:name` include `stock-adjustments`, which holds the permanent audit trail of manual stock changes (who, role, email, before/after and note). `PUT /state` preserves stored `stockLogs` records even when an older client sends a snapshot without them, so one owner cannot erase another owner's deletion history by saving stale data.

Example:

```powershell
$id = (Invoke-RestMethod http://localhost:3000/api/workspaces).workspaces[0].name
Invoke-RestMethod "http://localhost:3000/api/workspaces/$id/meta"
```

---

## 6. Offline behavior

`src/data/data.js` is the only front-end file that talks to the API.

1. On boot it checks `/api/health`; if online it first pushes any **pending
   offline changes**, then fills the local cache from Supabase.
2. Every save writes `localStorage` first, then `PUT`s to Supabase. A failed
   `PUT` sets the persistent flag `pharma_sync_needed`.
3. If Supabase is down, the app still works from the cache and shows **Local only**.
4. On the next successful health check, the cached **state** is pushed BEFORE
   the server copy is read back. That is what prevents newly added accounts
   from being overwritten by an older snapshot.
5. While a workspace is open, the browser polls its `/state` endpoint every
   **3 seconds**. If `updatedAt` changed on another device, the app merges that
   snapshot and re-renders. This is near-real-time; no page reload is needed.
   Polling pauses while a form field is focused or the tab is hidden, then
   catches up when you return.
6. The signed-in user is **per browser** (`pharma_user` / `pharma_demo_user`).
   It is not pushed to the shared workspace, so one device signing in as Staff
   cannot change the Owner already signed in on another device.

If you want to force the browser to re-upload its current cache, run this in the
browser console and reload:

```js
localStorage.setItem('pharma_sync_needed', '1'); location.reload();
```

---

## 7. Why accounts sometimes appeared not to save

Three things could make accounts look lost:

1. **The database was not running.** The badge showed **Local only**, so the
   account existed only in that browser's cache.
2. **The old offline conflict.** When the database came back, an older server
   snapshot could replace the newer cached one. The persistent
   `pharma_sync_needed` flag fixes that.
3. **Old device workspaces.** Before this build, accounts added in **My data**
   lived in `mine:<device-id>`. Run `npm.cmd run merge:devices` once to copy
   those records into the shared `mine` row.

With Supabase, the server is reachable from anywhere. If the browser is offline,
the cache is used until the connection returns.

---

## 8. Troubleshooting

| Symptom | Fix |
| --- | --- |
| `Set SUPABASE_URL...` on start | Fill `.env` from `.env.example` |
| `permission denied for table workspaces` | Re-run the updated `supabase/schema.sql`; it grants `service_role` table access |
| `Supabase select failed` | Run `supabase/schema.sql` in the SQL Editor |
| `Supabase upsert failed` with 401/403 | Use the service role key, or add RLS policies for the anon key |
| `npm.cmd run migrate` says permission denied | Same grant fix, then run `npm.cmd run migrate` again |
| Health says version 1.x or 2.x | An old server is running — stop it and run `npm.cmd start` again |
| Port 3000 in use | `$env:PORT=8080; npm.cmd start` |
| Accounts do not appear on another device | Check that the badge says **API online** and both devices chose **My data**; old records may need `npm.cmd run merge:devices` |
| Accounts still missing after reconnect | Run the `pharma_sync_needed` console command above and reload |
| Data looks old | Wait up to 3 seconds; an open workspace polls Supabase automatically. Reload also prefetches. |

## 9. Deploy to Render

Deploy this as a **Web Service**, not a Static Site. The Express server must run
because the Supabase service role key stays on the server.

Using the included [`render.yaml`](render.yaml):

1. Commit and push these changes first. They are not committed yet.
2. In Render, choose **New → Blueprint** and select the repository.
3. Fill `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` when prompted. Do not paste
   the service role key into `render.yaml`.
4. Render uses these settings from the blueprint:
   ```text
   Build Command:  npm ci
   Start Command:  npm start
   Health Check:   /api/health
   ```
5. Open the rendered URL and confirm the badge says **API online**.

Manual setup works too: create a **Web Service**, runtime **Node**, then set the
same build/start commands, `/api/health` as the health check path, and the two
Supabase environment variables in the Render dashboard. Do not set `PORT`
manually — Render provides it.

Notes:

- `.env` is local-only. Render reads environment variables from the dashboard.
- Only browser assets are public. Requests for `/server/...`, `/supabase/...`,
  `/package.json` and `/.env` return `404`.
- `localhost:3000` and your Render domain only have separate localStorage
  caches; both read and write the same Supabase `mine` and `demo` rows.
- Every device polling the same workspace stays in sync. Sign-ins stay local
  to each browser, so two roles can be active on two devices.
- The Render free plan sleeps after inactivity, so the first request after a
  sleep can take a few seconds.
- Verify with `GET https://YOUR-APP.onrender.com/api/health`. On the free plan
  use the Deploy Log for startup errors; Render Shell/SSH is only available on
  paid services. `npm run db:check` is for your local machine.

Security note: passwords are still stored as plain JSON in Supabase and role
checks happen in the browser. This is suitable for a local demo or school
project, not production.
