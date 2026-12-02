# NileCrest Realty — Real Estate Brokerage Management System

A full-stack Egyptian real estate brokerage management platform built around a locked **Microsoft SQL Server `2019+` / `2022+`** T-SQL relational database (`dbo` schema, `Latin1_General_100_CI_AS_SC_UTF8`, `NVARCHAR`), a **FastAPI** REST backend using pure parameterized raw SQL via **`pyodbc`** (no ORM), and a **React / TypeScript / Vite / Tailwind CSS** single-page application (SPA) served directly by FastAPI for single-command Windows and Linux demos.

---

## Core Capabilities

- **Dashboard (`/dashboard`):** Role-scoped KPIs, inventory breakdowns by status/category/city, recent finalized Deals, and Closing Agent leaderboard with optional `date_from` / `date_to` filtering (`GET /api/dashboard/summary`).
- **Properties (`/properties`):** Primary and Resale Property inventory with multi-criteria filtering, strict allowlisted sorting, automatic Developer Seller sync and mandatory `delivery_date` for Primary listings (`dbo.trg_property_primary_owner`), one-click reservation transitions (`available` ↔ `reserved` ↔ `off_market`), Agent reassignment, and irreversible `Sold — Locked` protection.
- **Deals (`/deals`):** Atomic Deal finalization inside a `pyodbc` `autocommit=False` transaction with `WITH (UPDLOCK, HOLDLOCK)` row locking and `dbo.trg_deal_after_insert`, supporting Cross-Agent Deals, `branch_manager`/`admin` Closing Agent override, live `4.5%` / `0.5%` / `5.0%` previews, and SQL Server `PERSISTED` computed commissions (`agency_commission`, `broker_commission`).
- **Clients (`/clients`):** Brokerage-wide Client directory with automatic Egyptian/E.164 phone normalization (`01...` → `+201...`), seamless `01...` prefix search, role-scoped editability (`Read-Only` badges for out-of-scope Clients), and Team/Manager reassignment.
- **Sellers, Projects & Locations (`/sellers`):** Structured Seller `contact_details` JSON management (`ISJSON` checked), Developer vs. Individual Sellers, Projects, and Locations (`senior_broker`+ write access).
- **Organization & Offboarding (`/organization`):** `branch_manager`/`admin` management of Branches, Teams (enforcing one active `team_lead` per Team via filtered unique index `uq_one_active_team_lead`), Agents (`bcrypt` + JWT Bearer auth, role hierarchy guards, `password_hash` strictly excluded), and atomic Agent offboarding transferring Clients and non-sold Properties in one transaction before deactivation.

---

## Screenshots

### Sign-In & Role-Scoped Dashboard
![Sign-in screen with Demo Credentials](docs/screenshots/login.png)

![Brokerage Dashboard](docs/screenshots/dashboard.png)

### Properties Inventory & Finalized Deals
![Properties Inventory](docs/screenshots/properties.png)

![Finalized Deals Ledger](docs/screenshots/deals.png)

### Clients Directory, Catalog & Organization
![Clients Directory](docs/screenshots/clients.png)

![Sellers, Projects & Locations](docs/screenshots/sellers.png)

![Organization & Offboarding](docs/screenshots/organization.png)

---

## Architecture

1. **Database Layer (Microsoft SQL Server `2019+` / `2022+` T-SQL):**
   - **9 core tables (`dbo` schema):** `branch`, `team`, `agent`, `owner_developer`, `project`, `location`, `client`, `property`, and `deal` with `INT IDENTITY(1,1)` keys and `ON DELETE NO ACTION ON UPDATE NO ACTION` foreign keys.
   - **Database-enforced invariants:**
     - `deal.agency_commission` (`4.5%`) and `deal.broker_commission` (`0.5%`) computed via `AS (...) PERSISTED` columns.
     - Single active `team_lead` per `team` enforced natively via filtered unique index `uq_one_active_team_lead` on `dbo.agent (team_id)` (`WHERE role = 'team_lead' AND is_active = 1 AND team_id IS NOT NULL`).
     - Cross-table integrity, timestamp sync, and status transitions enforced by `3` set-based `AFTER` triggers (`dbo.trg_property_primary_owner`, `dbo.trg_property_last_updated`, `dbo.trg_deal_after_insert`).
2. **Backend Layer (FastAPI + Pure Parameterized Raw SQL):**
   - Connects via `pyodbc` (`ODBC Driver 18 for SQL Server`, `?` qmark placeholders) without an ORM (see [ADR-0001](./docs/adr/0001-raw-sql-over-orm.md)).
   - Enforces explicit DB-API transactions (`autocommit=False`, `conn.commit()` / `conn.rollback()`, `SET XACT_ABORT ON`, `SET ANSI_NULLS ON`, `SET QUOTED_IDENTIFIER ON`, and `WITH (UPDLOCK, HOLDLOCK)` row locking on Deal creation and atomic Agent offboarding), single-batch `INSERT` + `SELECT CAST(SCOPE_IDENTITY() AS INT)`, and `Decimal` fixed-scale JSON serialization.
   - Maps SQL Server errors (`2627`, `2601`, `547`, `50001`, `50002`) to clean HTTP responses (`409`, `400`, `422`).
3. **Frontend Layer (React 18 + TypeScript + Vite + Tailwind CSS):**
   - Compiled into `frontend/dist/` and served directly by FastAPI on the same origin/port (see [ADR-0002](./docs/adr/0002-fastapi-react-spa-over-customtkinter.md)).

---

## Quick Start (Windows & Linux)

### Prerequisites
- **Python `3.11+`**
- **Microsoft SQL Server `2019+` / `2022+`** (default port `1433`)
- **Microsoft ODBC Driver 18 for SQL Server** (`msodbcsql18` + `unixodbc` on Linux, or the Microsoft ODBC Driver 18 installer on Windows) required by `pyodbc`
- **Node.js `18+` and pnpm** (required to build `frontend/dist/` from source)

### Setup & Run

1. **Install Python dependencies:**
   ```bash
   pip install -r backend/requirements.txt
   ```
2. **Configure environment:**
   Copy `.env.example` to `.env`, set your SQL Server credentials (`DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME`), and replace `JWT_SECRET` with a strong random secret.
3. **Initialize & seed SQL Server:**
   ```bash
   python db_init.py
   # Or drop & recreate cleanly:
   python db_init.py --reset
   ```
4. **Build the frontend static bundle:**
   ```bash
   cd frontend && pnpm install --frozen-lockfile && pnpm run build && cd ..
   ```
5. **Start the application:**
   ```bash
   python run.py
   ```
   FastAPI serves both `/api/*` and the pre-built SPA at `http://127.0.0.1:8000` by default.

### Demo Login Accounts

`sql/seed.sql` seeds active accounts across all 5 RBAC roles (all sharing password **`DemoPass123!`**; the `/login` page also provides one-click **Fill** buttons):

| Role | Email | Scope |
| --- | --- | --- |
| `admin` | `admin@nilecrest.eg` | Brokerage-wide |
| `branch_manager` | `manager@nilecrest.eg` | Brokerage-wide |
| `team_lead` | `lead.cairo@nilecrest.eg` | Fifth Settlement Sales (New Cairo HQ) |
| `senior_broker` | `senior.cairo@nilecrest.eg` | Fifth Settlement Sales (New Cairo HQ) |
| `broker` | `broker.cairo@nilecrest.eg` | Fifth Settlement Sales (New Cairo HQ) |

---

## Running Tests

- **Backend (108 pytest HTTP/DB seam & bootstrap tests):**
  ```bash
  python -m pytest -q backend/tests
  ```
- **Frontend (35 Vitest + React Testing Library tests & TypeScript typecheck):**
  ```bash
  cd frontend && pnpm test && pnpm run typecheck
  ```

---

## Documentation Map

| Document | Purpose |
| --- | --- |
| [DATABASE_SPEC.md](./DATABASE_SPEC.md) | Locked v1.0 Microsoft SQL Server `2019+` / `2022+` T-SQL schema (`9` tables, `CHECK` constraints, `PERSISTED` computed columns, filtered unique index, `3` triggers) and coding rules |
| [APP_SPEC.md](./APP_SPEC.md) | Authoritative Application, REST API, RBAC, GUI, and setup/seed specification |
| [GLOSSARY.md](./GLOSSARY.md) | Ubiquitous domain language (`Branch`, `Team`, `Team Lead`, `Agent`, `Offboarding`, `Closing Agent`, `Seller`, `Project`, `Location`, `Property`, `Primary Property`, `Resale Property`, `Reservation`, `Deal`, `Commission`, `Client`) |
| [docs/adr/](./docs/adr/) | Architecture Decision Records ([0001-raw-sql-over-orm.md](./docs/adr/0001-raw-sql-over-orm.md), [0002-fastapi-react-spa-over-customtkinter.md](./docs/adr/0002-fastapi-react-spa-over-customtkinter.md)) |
