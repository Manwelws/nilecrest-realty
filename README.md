# Real Estate Brokerage Management System

> **Project Status:** Specification & Documentation Phase — application source code, SQL scripts, and frontend assets have **not** been implemented yet. Only specification, glossary, and architecture decision documents currently exist in this repository.

A full-stack brokerage management platform built around a locked Microsoft SQL Server `2019+` / `2022+` T-SQL relational database (`dbo` schema, `Latin1_General_100_CI_AS_SC_UTF8`, `NVARCHAR`), a FastAPI REST backend using pure parameterized raw SQL via `pyodbc` (no ORM), and a React/Vite/Tailwind CSS single-page application (SPA) served directly by FastAPI for cross-platform Windows and Linux demos.

---

## Documentation Map

| Document | Purpose |
| --- | --- |
| [DATABASE_SPEC.md](./DATABASE_SPEC.md) | Locked v1.0 Microsoft SQL Server `2019+` / `2022+` T-SQL schema (`9` tables, `CHECK` constraints, `PERSISTED` computed columns, filtered unique index, `3` triggers) and coding-agent implementation rules |
| [APP_SPEC.md](./APP_SPEC.md) | Authoritative Application, REST API, RBAC, GUI, and setup/seed specification |
| [GLOSSARY.md](./GLOSSARY.md) | Ubiquitous domain language (`Branch`, `Team`, `Team Lead`, `Agent`, `Offboarding`, `Closing Agent`, `Seller`, `Project`, `Location`, `Property`, `Primary Property`, `Resale Property`, `Reservation`, `Deal`, `Commission`, `Client`) |
| [docs/adr/](./docs/adr/) | Architecture Decision Records explaining key structural trade-offs |
| ↳ [0001-raw-sql-over-orm.md](./docs/adr/0001-raw-sql-over-orm.md) | Why pure parameterized raw SQL was chosen over SQLAlchemy, Prisma, TypeORM, or Drizzle |
| ↳ [0002-fastapi-react-spa-over-customtkinter.md](./docs/adr/0002-fastapi-react-spa-over-customtkinter.md) | Why FastAPI + pre-built React/Vite/Tailwind SPA was chosen over CustomTkinter |

---

## Target Architecture

1. **Database Layer (Microsoft SQL Server `2019+` / `2022+` T-SQL):**
   - **9 core tables (`dbo` schema):** `branch`, `team`, `agent`, `owner_developer`, `project`, `location`, `client`, `property`, and `deal` with `INT IDENTITY(1,1)` keys and `ON DELETE NO ACTION ON UPDATE NO ACTION` foreign keys.
   - **Database-enforced invariants:**
     - `deal.agency_commission` (`4.5%`) and `deal.broker_commission` (`0.5%`) computed via `AS (...) PERSISTED` columns.
     - Single active `team_lead` per `team` enforced natively via the filtered unique index `uq_one_active_team_lead` on `dbo.agent (team_id)` (`WHERE role = 'team_lead' AND is_active = 1 AND team_id IS NOT NULL`).
     - Cross-table integrity, timestamp sync, and status transitions enforced by `3` set-based `AFTER` triggers (`dbo.trg_property_primary_owner`, `dbo.trg_property_last_updated`, `dbo.trg_deal_after_insert`).
2. **Backend Layer (FastAPI + Pure Parameterized Raw SQL):**
   - Connects via `pyodbc` (`ODBC Driver 18 for SQL Server`, `?` qmark placeholders) without an ORM (see [ADR-0001](./docs/adr/0001-raw-sql-over-orm.md)).
   - Enforces explicit DB-API transactions (`autocommit=False`, `conn.commit()` / `conn.rollback()`, `SET XACT_ABORT ON`, `SET ANSI_NULLS ON`, `SET QUOTED_IDENTIFIER ON`, and `WITH (UPDLOCK, HOLDLOCK)` row locking on deal creation and atomic agent offboarding), E.164 phone normalization for clients, bcrypt + JWT authentication, and RBAC across 5 roles (`broker`, `senior_broker`, `team_lead`, `branch_manager`, `admin`).
   - Maps SQL Server error numbers (`2627`, `2601`, `547`, `50001`, `50002`) to clean HTTP responses (`409`, `400`, `422`) and excludes `agent.password_hash` from all API responses.
3. **Frontend Layer (React + Vite + Tailwind CSS):**
   - Built into a static `frontend/dist/` bundle and served directly by FastAPI (see [ADR-0002](./docs/adr/0002-fastapi-react-spa-over-customtkinter.md)), covering 6 planned workspaces: Dashboard, Properties, Deals, Clients, Sellers/Projects/Locations, and Organization & Offboarding.

---

## Planned Cross-Platform Demo Workflow

> **Note:** The files referenced in this section (`sql/schema.sql`, `sql/seed.sql`, `backend/requirements.txt`, `db_init.py`, `run.py`, `.env.example`, and the `frontend/dist/` bundle) are **planned deliverables** defined in [APP_SPEC.md](./APP_SPEC.md) and do not exist in the repository yet.

Once implemented, the repository is designed to run identically on **Windows** and **Linux** with a single runtime process:

**Prerequisites:**
- **Python `3.11+`**
- **Microsoft SQL Server `2019+` / `2022+`** (default port `1433`)
- **Microsoft ODBC Driver 18 for SQL Server** (`msodbcsql18` + `unixodbc` on Linux, or the Microsoft ODBC Driver 18 installer on Windows) required by `pyodbc`
- **Node.js `18+`** (only required when building `frontend/dist/` from source)

**Steps:**

1. **Install Python Dependencies:** Run `pip install -r backend/requirements.txt`.
2. **Configure Environment:** Copy `.env.example` to `.env` and set local SQL Server `2019+` / `2022+` credentials (default port `1433`, `ODBC Driver 18 for SQL Server`) and JWT settings.
3. **Initialize & Seed Database:** Run `python db_init.py` (or `python db_init.py --reset` to drop and recreate an existing database) to create/reset the database via `pyodbc`, execute `sql/schema.sql` (splitting standalone `GO` batch separators cleanly in Python across platforms), and load realistic brokerage data from `sql/seed.sql`.
4. **Frontend Static Bundle:** Ensure the React/Vite/Tailwind SPA is built into `frontend/dist/` (`cd frontend && npm ci && npm run build`; only Python is needed at demo runtime once `frontend/dist/` is present).
5. **Single-Command Startup:** Run `python run.py` to start FastAPI serving both `/api/*` endpoints and the pre-built SPA in any browser.
