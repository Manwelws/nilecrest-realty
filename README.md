# Real Estate Brokerage Management System

> **Project Status:** Specification & Documentation Phase — application source code, SQL scripts, and frontend assets have **not** been implemented yet. Only specification, glossary, and architecture decision documents currently exist in this repository.

A full-stack brokerage management platform built around a locked MySQL `8.0.16+` relational database (`InnoDB`, `utf8mb4_0900_ai_ci`), a FastAPI REST backend using pure parameterized raw SQL (no ORM), and a React/Vite/Tailwind CSS single-page application (SPA) served directly by FastAPI for cross-platform Windows and Linux demos.

---

## Documentation Map

| Document | Purpose |
| --- | --- |
| [DATABASE_SPEC.md](./DATABASE_SPEC.md) | Locked v1.0 MySQL `8.0.16+` schema (`9` tables, `CHECK` constraints, `GENERATED ALWAYS AS` columns, `4` triggers) and coding-agent implementation rules |
| [APP_SPEC.md](./APP_SPEC.md) | Authoritative Application, REST API, RBAC, GUI, and setup/seed specification |
| [GLOSSARY.md](./GLOSSARY.md) | Ubiquitous domain language (`Branch`, `Team`, `Agent`, `Closing Agent`, `Seller`, `Project`, `Property`, `Primary Property`, `Resale Property`, `Reservation`, `Deal`, `Client`) |
| [docs/adr/](./docs/adr/) | Architecture Decision Records explaining key structural trade-offs |
| ↳ [0001-raw-sql-over-orm.md](./docs/adr/0001-raw-sql-over-orm.md) | Why pure parameterized raw SQL was chosen over SQLAlchemy, Prisma, or TypeORM |
| ↳ [0002-fastapi-react-spa-over-customtkinter.md](./docs/adr/0002-fastapi-react-spa-over-customtkinter.md) | Why FastAPI + pre-built React/Vite/Tailwind SPA was chosen over CustomTkinter |

---

## Target Architecture

1. **Database Layer (MySQL `8.0.16+`):**
   - **9 core tables:** `branch`, `team`, `agent`, `owner_developer`, `project`, `location`, `client`, `property`, and `deal` with `ON DELETE RESTRICT ON UPDATE RESTRICT` foreign keys.
   - **Database-enforced invariants:**
     - `deal.agency_commission` (`4.5%`) and `deal.broker_commission` (`0.5%`) computed via `GENERATED ALWAYS AS (...) STORED`.
     - Single active `team_lead` per `team` enforced via the `agent.lead_team_id` `VIRTUAL` generated column and `UNIQUE` index.
     - Cross-table integrity and status transitions enforced by `4` triggers (`trg_property_before_insert`, `trg_property_before_update`, `trg_deal_before_insert`, `trg_deal_after_insert`).
2. **Backend Layer (FastAPI + Pure Parameterized Raw SQL):**
   - Connects via a lightweight MySQL driver (`PyMySQL` or `mysql-connector-python`) without an ORM (see [ADR-0001](./docs/adr/0001-raw-sql-over-orm.md)).
   - Enforces explicit transactions (`FOR UPDATE` locking on deal creation and atomic agent offboarding), E.164 phone normalization for clients, bcrypt + JWT authentication, and RBAC across 5 roles (`broker`, `senior_broker`, `team_lead`, `branch_manager`, `admin`).
   - Maps MySQL error codes (`1062`, `1451`, `1452`, `3819`, `1644`) to clean HTTP responses (`409`, `400`, `422`) and excludes `agent.password_hash` and `agent.lead_team_id` from all API responses.
3. **Frontend Layer (React + Vite + Tailwind CSS):**
   - Built into a static `dist/` bundle and served directly by FastAPI (see [ADR-0002](./docs/adr/0002-fastapi-react-spa-over-customtkinter.md)), covering 6 planned workspaces: Dashboard, Properties, Deals, Clients, Sellers/Projects/Locations, and Organization & Offboarding.

---

## Planned Cross-Platform Demo Workflow

> **Note:** The files referenced in this section (`sql/schema.sql`, `sql/seed.sql`, `db_init.py`, `run.py`, `.env.example`, and the frontend `dist/` bundle) are **planned deliverables** defined in [APP_SPEC.md](./APP_SPEC.md) and do not exist in the repository yet.

Once implemented, the repository is designed to run identically on **Windows** and **Linux** with a single runtime process:

1. **Configure Environment:** Copy `.env.example` to `.env` and set local MySQL `8.0.16+` credentials and JWT settings.
2. **Initialize & Seed Database:** Run `python db_init.py` to execute `sql/schema.sql` (parsing `DELIMITER $$` trigger blocks cleanly in Python across platforms) and load realistic brokerage data from `sql/seed.sql`.
3. **Frontend Static Bundle:** Ensure the React/Vite/Tailwind SPA is built into `dist/` (only Python is needed at demo runtime once `dist/` is present).
4. **Single-Command Startup:** Run `python run.py` to start FastAPI serving both `/api/*` endpoints and the pre-built SPA in any browser.
