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
| `demo` | The shared sample workspace — every device sees the same demo data |
| `mine` | The old shared record, kept for reference |
| `mine:<24-char-device-id>` | One private **My data** workspace per browser profile |

The browser generates a random 24-character ID and saves it in `localStorage`
under `pharma_device_id`. Laptop A and laptop B therefore get different
workspaces and different saved logins. Clearing site data generates a new ID.

Inspect the table in the Supabase **Table Editor** or SQL Editor:

```sql
select name,
       jsonb_array_length(state -> 'accounts') as accounts,
       session is not null as signed_in
from public.workspaces
order by name;
```

### Migrating the old `mine` workspace

The old JSON store (`server/data/pharma.json`) contains a shared `mine`
workspace. The browser now uses a private `mine:<device-id>` workspace, so
copying the row into Supabase alone is not enough.

1. Run the updated `supabase/schema.sql` once in the SQL Editor. The `grant`
   lines are required.
2. Run `npm.cmd run migrate`. It uploads the old `mine` and `demo` snapshots to
   Supabase.
3. Open the app in the browser profile you want to migrate. If that profile has
   no saved `My data` yet, the app copies Supabase `mine` into its own
   `mine:<device-id>` workspace automatically.

If the profile already has a workspace and you want the old `mine` instead, use
a fresh browser profile (or clear site data for `http://localhost:3000`), which
creates a new device ID and triggers the adoption. Do not clear site data if
you still have unsaved offline changes you want to keep.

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

`:name` may be `demo`, `mine`, or `mine:<device-id>`.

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
4. On the next successful health check, the cached state and session are pushed
   BEFORE the server copy is read back. That is what prevents newly added
   accounts from being overwritten by an older snapshot.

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
3. **Device separation.** Accounts added in **My data** on one laptop are
   private to that laptop by design. Only **Demo data** is shared.

With Supabase, the server is reachable from anywhere, but the same rules still
apply if the browser is offline.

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
| Accounts do not appear on another laptop | Expected for **My data**; use **Demo data** if you want a shared sample |
| Accounts still missing after reconnect | Run the `pharma_sync_needed` console command above and reload |
| Data looks old | Reload; boot prefetches from Supabase |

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
- `localhost:3000` and your Render domain are different origins, so each has a
  separate browser `pharma_device_id` and separate `My data` cache. The
  Supabase legacy `mine` row is adopted on a fresh browser profile.
- The Render free plan sleeps after inactivity, so the first request after a
  sleep can take a few seconds.
- Verify with `GET https://YOUR-APP.onrender.com/api/health`, or run
  `npm run db:check` in the Render Shell.

Security note: passwords are still stored as plain JSON in Supabase and role
checks happen in the browser. This is suitable for a local demo or school
project, not production.
