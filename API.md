# PharmaAnalytics — hexagonal Node.js / Express backend

The backend now follows **hexagonal architecture** (ports and adapters). The
application rules sit in the middle; the database is a plug-in adapter. Three
adapters are included:

- **JSON file** (default, zero setup) — `server/data/pharma.json`
- **PostgreSQL** — `DATABASE_URL=postgres://...`
- **MySQL / MariaDB** — `DATABASE_URL=mysql://...`

The browser is unchanged: it still calls the same `/api/...` URLs, and the
top bar shows **API online** whenever Express answers.

---

## 1. Install & run

Node.js 22 and the npm packages are already installed on this machine.

```powershell
cd "C:\Users\MSI\Desktop\PharmaAnalytics FINAL"
npm.cmd start
```

Open **http://localhost:3000/**.

| Command | What it does |
| --- | --- |
| `npm.cmd start` | Start the API + web app (JSON adapter by default) |
| `npm.cmd run dev` | Start with auto-restart on server-file changes |
| `npm.cmd run check` | Syntax-check every server file |
| `npm.cmd test` | Run the architecture/use-case tests |

If a new terminal cannot find `npm`, use `npm.cmd` (PowerShell's execution
policy blocks `npm.ps1` here), or open a fresh terminal after the winget install.

---

## 2. Hexagonal structure

```
                 ┌──────────────────────────────────────┐
   HTTP request  │  INBOUND ADAPTER                     │
   (browser) ───►│  server/adapters/inbound/httpApi.js  │
                 └───────────────┬──────────────────────┘
                                 ▼
                 ┌──────────────────────────────────────┐
                 │  APPLICATION — use cases             │
                 │  server/application/workspaceService │
                 └───────────────┬──────────────────────┘
                                 ▼
                 ┌──────────────────────────────────────┐
                 │  OUTBOUND PORT — the contract        │
                 │  domain/ports/workspaceRepositoryPort│
                 └───────────────┬──────────────────────┘
                     ┌───────────────┼───────────────┐
                 ▼               ▼               ▼
     ┌───────────────────┐ ┌───────────────────┐ ┌───────────────────┐
     │ JSON ADAPTER      │ │ POSTGRES ADAPTER  │ │ MYSQL ADAPTER     │
     │ jsonFileRepo.js   │ │ postgresRepo.js   │ │ mysqlRepo.js      │
     └───────────────────┘ └───────────────────┘ └───────────────────┘

   server/domain/       pure rules (workspace, reporting, errors)
   server/infrastructure/ config + factory that chooses the adapter
   server/app.js        composition root: wires everything together
```

### Why this is "hexagonal"

The **domain** and **application** layers know nothing about Express, SQL,
files or `pg`. They call a **port** (an interface describing "save state",
"read session", etc.). Each database is an **adapter** implementing that port.
Switching databases means changing one environment variable — no changes to
routes, rules or the browser.

### File map

```
server/server.js                       process entry + graceful shutdown
server/app.js                          composition root
server/domain/workspace.js             pure workspace rules
server/domain/reporting.js             pure report calculations
server/domain/errors.js                status-carrying domain errors
server/domain/ports/workspaceRepositoryPort.js   the database contract
server/application/workspaceService.js           use cases
server/adapters/inbound/httpApi.js     Express REST router
server/adapters/outbound/jsonFileRepository.js   JSON implementation
server/adapters/outbound/postgresRepository.js   PostgreSQL implementation
server/adapters/outbound/mysqlRepository.js      MySQL / MariaDB implementation
server/infrastructure/config.js        environment configuration
server/infrastructure/repositoryFactory.js       adapter selection + migration
server/tests/hexagonal.test.js         tests using a fake repository
server/tests/postgresAdapter.test.js   PostgreSQL port-contract tests
server/tests/mysqlAdapter.test.js      MySQL port-contract tests
```

---

## 3. Choosing a database adapter

Configuration comes only from environment variables (see
`server/infrastructure/config.js`):

| Variable | Default | Meaning |
| --- | --- | --- |
| `DB_ADAPTER` | auto | `json`, `postgres` or `mysql`. If unset, the `DATABASE_URL` scheme selects the database. |
| `DATABASE_URL` | empty | `postgres://user:pass@host:5432/db` or `mysql://user:pass@host:3306/db` |
| `DB_SCHEMA` | `public` | PostgreSQL schema that holds the `workspaces` table (not used by MySQL) |
| `PHARMA_DATA_FILE` | `server/data/pharma.json` | JSON adapter's file path |
| `PORT` | `3000` | HTTP port |
| `HOST` | `0.0.0.0` | Bind address |

### JSON adapter (default)

```powershell
npm.cmd start
```

No database server needed. Health check reports `"adapter":"json"`.

### PostgreSQL adapter (installed and running)

PostgreSQL 17 was installed with winget as the Windows service
`postgresql-x64-17`, listening on `127.0.0.1:5432`. The setup script finds it,
creates the `pharmaanalytics` database if needed, and prints the command to use:

```powershell
npm.cmd run pg:setup
#   Found installed service: postgresql-x64-17
#   $env:DATABASE_URL = 'postgres://postgres:postgres@127.0.0.1:5432/pharmaanalytics'
#   npm.cmd start
```

Then, in the terminal where you want to run the app:

```powershell
$env:DATABASE_URL = "postgres://postgres:postgres@127.0.0.1:5432/pharmaanalytics"
npm.cmd start
```

Verify:

```powershell
Invoke-RestMethod http://localhost:3000/api/health
# "adapter":"postgres"
```

`npm.cmd run pg:start` / `npm.cmd run pg:stop` control the server. On another
machine with a standard PostgreSQL install, set `DATABASE_URL` to your own
connection string (with your password) and run `pg:setup` once to create the
database. If no service exists, `pg:setup` can also use the official portable
binaries zip under `%LOCALAPPDATA%\PharmaAnalytics` (download it first; see the
script's `$Zip` parameter) — that path uses `trust` auth bound to `127.0.0.1` and
should never be exposed to a network.

`init()` creates this table automatically:

```sql
CREATE TABLE IF NOT EXISTS public.workspaces (
  name TEXT PRIMARY KEY,                  -- 'mine' or 'demo'
  state JSONB,
  session JSONB,
  state_updated_at TIMESTAMPTZ,
  session_updated_at TIMESTAMPTZ
);
```

When Postgres starts for the first time, the factory copies any existing
workspaces from `pharma.json` into the table, so saved data is not lost. The app
behaves exactly the same; only the storage behind the port changed.

To force JSON again, unset the variable or set `DB_ADAPTER=json`.

### MySQL / MariaDB adapter

The `mysql2` driver is installed. On this machine a MySQL-compatible server is
available through XAMPP (MariaDB 10.4) on **port 3307** with user `root` and no
password. Start it if needed, create the database once, then start the app:

```powershell
# Start the XAMPP server (skip if already listening on 3307)
Start-Process 'C:\xampp\mysql\bin\mysqld.exe' `
  -ArgumentList '--defaults-file=C:\xampp\mysql\bin\my.ini','--port=3307','--console' `
  -WorkingDirectory 'C:\xampp\mysql\bin' -WindowStyle Hidden

# Create the database once
& 'C:\xampp\mysql\bin\mysql.exe' -h 127.0.0.1 -P 3307 -u root `
  -e "CREATE DATABASE IF NOT EXISTS pharmaanalytics CHARACTER SET utf8mb4;"

$env:DATABASE_URL = "mysql://root@127.0.0.1:3307/pharmaanalytics"
npm.cmd start
```

Verify with `Invoke-RestMethod http://localhost:3000/api/health` — it should
report `"adapter":"mysql"`.

`init()` creates this table automatically:

```sql
CREATE TABLE IF NOT EXISTS workspaces (
  name VARCHAR(32) PRIMARY KEY,        -- 'mine' or 'demo'
  state JSON,
  session JSON,
  state_updated_at VARCHAR(40),        -- ISO timestamp strings
  session_updated_at VARCHAR(40)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
```

The first start copies existing `pharma.json` workspaces into MySQL, exactly as
with PostgreSQL. For a standard MySQL server, use your own URL, e.g.
`mysql://app:secret@localhost:3306/pharmaanalytics`. A MySQL 8 service
(`MySQL80`) is also installed on this machine at port 3306, but its `root`
password is not known here — supply it in `DATABASE_URL` if you want to use
that server.

---

## 4. Endpoints

Base URL: `http://localhost:3000/api`. All responses are JSON;
errors are `{"ok":false,"error":"..."}`.

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/health` | Liveness + active adapter name |
| GET | `/workspaces` | Both workspaces: sizes, timestamps, whether they have data |
| GET | `/workspaces/:workspace/state` | Full state (`null` if never saved) |
| PUT | `/workspaces/:workspace/state` | Replace state — body `{"state":{...}}` |
| GET | `/workspaces/:workspace/session` | Signed-in user |
| PUT | `/workspaces/:workspace/session` | Save session — body `{"session":{...}}` |
| DELETE | `/workspaces/:workspace/session` | Clear session (sign out) |
| GET | `/workspaces/:workspace/meta` | Record counts without the full snapshot |
| GET | `/workspaces/:workspace/collections/:name` | One array: `products`, `sales`, `accounts`, `requests`, `stock-requests`, `product-requests`, `daily-sales`, `deliveries`, `shares` |
| GET | `/workspaces/:workspace/reports/sales?period=month&value=2026-11` | Day/month/year/all report |
| GET | `/workspaces/:workspace/reports/analytics?range=week` | Sales, cost, profit per day |
| DELETE | `/workspaces/:workspace?confirm=yes` | Reset one workspace |

`:workspace` is `mine` or `demo`. Example calls are in the earlier API guide
section; the URLs and bodies did not change in the hexagonal refactor.

---

## 5. Browser integration (unchanged)

1. `src/data/data.js` checks `/api/health`, then loads state and session via
   the API and caches them in `localStorage`.
2. Every write from `business.js` ends in `saveState()` / `saveSession()`, which
   cache locally and `PUT` to the API.
3. Offline (`file://` or server down) uses the cache and retries on reconnect.
4. The top bar badge shows **API online** or **Local only**.

---

## 6. Tests

```
npm.cmd test
```

The 11 tests prove that the application service works against a **fake in-memory
repository** implementing the port, and that both SQL adapters obey the same
contract using fake `pg` / `mysql2` pools — no live database is needed.
That is the main benefit of the hexagonal design: the use cases are testing
business behaviour, not infrastructure.

---

## 7. Troubleshooting

| Symptom | Fix |
| --- | --- |
| `node` / `npm` not found | Open a new terminal after winget changed `PATH`, or use `npm.cmd` |
| `npm.ps1 cannot be loaded` | Use `npm.cmd`; PowerShell blocks the `.ps1` launcher here |
| Port 3000 in use | `$env:PORT=8080; npm.cmd start` |
| Health says `json` but you want a database | Set `$env:DATABASE_URL` to a `postgres://` or `mysql://` URL, then start |
| Postgres connection refused | Run `npm.cmd run pg:start` and check port 5432 in `DATABASE_URL` |
| MySQL connection refused (port 3307) | Start the XAMPP `mysqld.exe` shown in section 3 |
| `password authentication failed` | Fix the credentials in `DATABASE_URL` (Postgres here: `postgres:postgres`; XAMPP: `root` with no password) |
| Wrong adapter selected | Check `DB_ADAPTER` isn't overriding `DATABASE_URL`; health reports the active one |
| Data looks old | Reload the page; boot prefetches from the active adapter |
| Badge says **Local only** | Start `npm.cmd start` and reload |

### Security note

Passwords remain in plain JSON / JSONB / MySQL JSON columns and role checks
still happen in the browser. This is a local demo/school project structure. A production system
needs hashed passwords, token login and server-side authorisation in the
application layer.
