# Application, API & GUI Specification: Real Estate Brokerage Management System

> **Complements:** [DATABASE_SPEC.md](DATABASE_SPEC.md) (Locked v1.0) and [GLOSSARY.md](GLOSSARY.md)
> **Status:** Authoritative Application Specification — Coding agents must adhere strictly to this contract, all locked schema constraints in `DATABASE_SPEC.md`, and the domain language in `GLOSSARY.md`.

---

## 1. System Architecture & Packaging

### 1.1 Technology Stack

| Layer | Choice | Key Constraints |
| --- | --- | --- |
| **Database** | Microsoft SQL Server `2019+` (`15.x`) / `2022+` (`16.x`) (`dbo`, `Latin1_General_100_CI_AS_SC_UTF8`, `NVARCHAR`) | Schema locked in `DATABASE_SPEC.md` Section 4. Must support enforced `CHECK` constraints, `ISJSON()`, `PERSISTED` computed columns, filtered unique indexes, and T-SQL `AFTER` triggers with `THROW`. |
| **Backend API** | **FastAPI** (Python `3.11+`) + Pydantic v2 + `uvicorn` | Pure parameterized raw SQL only via **`pyodbc`** (DB-API 2.0 with `ODBC Driver 18 for SQL Server`, `?` placeholders). **NO ORM** (no SQLAlchemy, Prisma, TypeORM, or Drizzle). |
| **Authentication** | `bcrypt` password hashing + HS256 JWT Bearer tokens | Verifies `agent.is_active = 1` on login and on every authenticated request. |
| **Frontend GUI** | **React 18+ / TypeScript / Vite / Tailwind CSS** SPA | Pre-built into `frontend/dist/` and served directly by FastAPI. |
| **Demo Packaging** | Single-command launcher (`python run.py`) | Cross-platform (Windows & Linux) startup serving both `/api/*` and the static SPA on one origin/port. |

### 1.2 Raw SQL & Database Rules (Section 5 Compliance)

Every backend repository/service module **must** obey Section 5 of `DATABASE_SPEC.md`:

1. **Parameterized Raw SQL Only:** All SQL statements use `?` DB-API 2.0 qmark placeholders (`cursor.execute(sql, params)`). Never interpolate variables into SQL strings. Always bracket reserved T-SQL identifier `property.[view]` in `SELECT`, `INSERT`, and `UPDATE` statements.
2. **Explicit Connection & Transaction Control:** Open `pyodbc` connections with `autocommit=False` and immediately execute `SET XACT_ABORT ON; SET ANSI_NULLS ON; SET QUOTED_IDENTIFIER ON;` followed by `conn.commit()` in `db.py` (ensuring `PERSISTED` computed columns and filtered unique indexes never trigger error `1934`). Map `pyodbc.Row` rows to dictionaries using `cursor.description` column names in `db.py`. Because `pyodbc` with `autocommit=False` runs with ODBC implicit transactions (`@@TRANCOUNT = 1`), manage transactions strictly via DB-API `conn.commit()` and `conn.rollback()` (never issue nested `BEGIN TRANSACTION` / `COMMIT TRANSACTION` / `ROLLBACK TRANSACTION` T-SQL statements inside `autocommit=False`). Use `WITH (UPDLOCK, HOLDLOCK)` row-locking hints on lookups inside multi-step mutations (`POST /api/deals`, `POST /api/agents/{id}/offboard`).
3. **Never Write to Computed or Trigger-Managed Columns:** Never include `deal.agency_commission` or `deal.broker_commission` (`PERSISTED` computed columns) in any `INSERT` or `UPDATE` column list, and do not set `property.last_updated` manually on `UPDATE` (`dbo.trg_property_last_updated` maintains it automatically). On trigger-enabled `dbo.property` and `dbo.deal`, retrieve generated identity IDs via `SELECT CAST(SCOPE_IDENTITY() AS INT)` (never bare `INSERT ... OUTPUT INSERTED.*`, which SQL Server forbids with error `334`).
4. **Never Expose Sensitive Columns:** Exclude `agent.password_hash` from every SQL `SELECT` used for API responses and from all Pydantic response schemas.
5. **Decimal Precision:** Represent `DECIMAL(14, 2)` (`price`, `final_price`, `agency_commission`, `broker_commission`) and `DECIMAL(10, 2)` (`area_sqm`) using Python `decimal.Decimal` (never `float` in business logic) and serialize in JSON as fixed-scale decimal strings (e.g., `"3500000.00"`) so no IEEE-754 rounding drift occurs.
6. **Domain Terminology:** All API copy, validation errors, and GUI labels follow [GLOSSARY.md](GLOSSARY.md): **Branch**, **Team**, **Agent**, **Closing Agent**, **Seller**, **Project**, **Property**, **Primary Property**, **Resale Property**, **Reservation**, **Deal**, and **Client**.

### 1.3 Single-Command Packaging & Target Repository Layout

FastAPI mounts the compiled SPA static bundle (`frontend/dist/assets` at `/assets`) and serves `frontend/dist/index.html` for `/` and non-`/api` SPA client routes. This eliminates separate frontend/backend servers and CORS friction during demos on both Windows and Linux.

**Planned repository structure** *(target layout prior to code implementation)*:

```text
DBProject/
├── DATABASE_SPEC.md          # Locked v1.0 SQL Server (T-SQL) schema & rules
├── APP_SPEC.md               # This specification
├── GLOSSARY.md               # Ubiquitous domain language
├── README.md                 # Project overview & doc map
├── docs/adr/                 # Architecture Decision Records
├── sql/
│   ├── schema.sql            # Verbatim T-SQL DDL & triggers from DATABASE_SPEC.md Section 4
│   └── seed.sql              # Realistic Egyptian brokerage dataset
├── backend/
│   ├── requirements.txt      # fastapi, uvicorn, pyodbc, bcrypt, pyjwt, pydantic, python-dotenv
│   └── app/
│       ├── main.py           # FastAPI app, exception handlers, SPA static mount
│       ├── config.py         # .env settings loader
│       ├── db.py             # pyodbc connection helper (SERVER=host,port), row-to-dict mapper & transaction context manager
│       ├── errors.py         # SQL Server error -> HTTP status mapper (2627, 2601, 547, 50001, 50002)
│       ├── auth.py           # bcrypt helpers, JWT issue/verify, RBAC dependencies
│       ├── utils/phone.py    # E.164 normalization (+201...)
│       └── routers/          # auth, dashboard, properties, deals, clients, sellers, projects, locations, organization
├── frontend/
│   ├── package.json
│   ├── vite.config.ts
│   ├── tailwind.config.js
│   ├── src/                  # React + Tailwind SPA (6 sections + login)
│   └── dist/                 # Pre-built production bundle served by FastAPI
├── db_init.py                # Cross-platform SQL Server schema + seed runner (GO batch splitter)
├── run.py                    # Single-command Windows/Linux demo launcher
└── .env.example              # Environment template
```

---

## 2. Authentication & RBAC Permission Matrix

### 2.1 Authentication Flow (`bcrypt` + JWT Bearer)

1. **Password Storage:** `agent.password_hash` stores a `bcrypt` hash (`$2b$12$...`). Password resets or agent creation hash plaintext passwords server-side with `bcrypt.hashpw` and never log or return the plaintext or hash.
2. **Login (`POST /api/auth/login`):**
   - Queries `dbo.agent` with `LEFT JOIN dbo.team` and `LEFT JOIN dbo.branch` by `email` (case-insensitive under `Latin1_General_100_CI_AS_SC_UTF8`; `LEFT JOIN` is mandatory because `admin` and `branch_manager` have `team_id = NULL`).
   - Rejects with `401 Unauthorized` if no row exists or `password_hash IS NULL` or `bcrypt.checkpw` fails.
   - Rejects with `403 Forbidden` (`"Agent account is inactive"`) if `agent.is_active = 0`.
   - Issues an HS256 JWT containing `sub` (`str(agent_id)`), `role`, `team_id`, `iat`, `exp` (default 8 hours).
3. **Request Verification:**
   - Protected routes require `Authorization: Bearer <token>`.
   - After validating JWT signature and expiration, the auth dependency queries `SELECT a.agent_id, a.team_id, t.name AS team_name, b.branch_id, b.name AS branch_name, a.full_name, a.role, a.email, a.is_active, a.created_at FROM dbo.agent AS a LEFT JOIN dbo.team AS t ON t.team_id = a.team_id LEFT JOIN dbo.branch AS b ON b.branch_id = t.branch_id WHERE a.agent_id = ?` and rejects with `401`/`403` if the Agent no longer exists or was offboarded (`is_active = 0`).

### 2.2 Documented Demo Login Credentials

`sql/seed.sql` seeds active demo Agents covering all 5 roles from `agent.role` so reviewers can test every RBAC boundary immediately. All demo accounts share the same documented demo password: **`DemoPass123!`** (stored as a valid `bcrypt` hash in `agent.password_hash`).

| Role (`agent.role`) | Demo Email | Team / Branch Assignment | Purpose in Demo |
| --- | --- | --- | --- |
| `admin` | `admin@nilecrest.eg` | `team_id = NULL` (Brokerage-wide) | Full system & organization administration |
| `branch_manager` | `manager@nilecrest.eg` | `team_id = NULL` (Brokerage-wide) | Branch/Team/Agent management, offboarding, `deal.agent_id` override |
| `team_lead` | `lead.cairo@nilecrest.eg` | Fifth Settlement Sales (New Cairo HQ) | Team oversight, client/property reassignment within team |
| `senior_broker` | `senior.cairo@nilecrest.eg` | Fifth Settlement Sales (New Cairo HQ) | Sales + managing Sellers, Projects, and Locations |
| `broker` | `broker.cairo@nilecrest.eg` | Fifth Settlement Sales (New Cairo HQ) | Individual sales, own Clients & non-sold Properties |

*(Additional seeded Brokers on multiple teams—plus one pre-offboarded `is_active = 0` Agent—are included in `sql/seed.sql` to support cross-agent Deal testing and live offboarding demos without altering the demo accounts above.)*

### 2.3 Role-Based Access Control (RBAC) Matrix

Per `DATABASE_SPEC.md`, `agent` links to `branch` exclusively through `agent.team_id -> team.branch_id`, and `branch_manager` / `admin` are the only roles permitted to have `team_id IS NULL` (`chk_agent_team_required`). Consequently, `branch_manager` and `admin` operate across all Branches and Teams, with `admin` uniquely privileged to manage `branch_manager` and `admin` Agent accounts.

| Capability / Resource | `broker` | `senior_broker` | `team_lead` | `branch_manager` | `admin` |
| --- | --- | --- | --- | --- | --- |
| **View Properties, Locations, Sellers, Projects** | All | All | All | All | All |
| **View Client Directory** | All (others read-only) | All (others read-only) | All (others outside team read-only) | All | All |
| **Create Client** | Self-assigned only | Self-assigned only | Self or own team Agents | Any active Agent | Any active Agent |
| **Edit Client (`name`, `phone`, `email`, `type`)** | Own Clients only | Own Clients only | Own + own team's Clients | All Clients | All Clients |
| **Reassign Client (`client.agent_id`)** | No | No | Own team's Clients -> active Agent in same team | Any active Agent | Any active Agent |
| **Create Property** | Self-assigned only | Self-assigned only | Self or own team Agents | Any active Agent | Any active Agent |
| **Edit / Change Status of Non-Sold Property** | Own non-sold Properties | Own non-sold Properties | Own + own team's non-sold Properties | All non-sold Properties | All non-sold Properties |
| **Edit / Change Status of Sold Property** | **Forbidden** (`409` locked) | **Forbidden** (`409` locked) | **Forbidden** (`409` locked) | **Forbidden** (`409` locked) | **Forbidden** (`409` locked) |
| **Reassign Non-Sold Property (`property.agent_id`)** | No | No | Own team's non-sold Properties -> active Agent in same team | Any active Agent | Any active Agent |
| **View Deals** | Deals where Closing Agent, Property Agent, or Client Agent = self | All Deals (read-only) | Own + own team's Deals | All Deals | All Deals |
| **Create Deal (`POST /api/deals`)** | Yes (`deal.agent_id` = self) | Yes (`deal.agent_id` = self) | Yes (`deal.agent_id` = self) | Yes (may override `deal.agent_id`) | Yes (may override `deal.agent_id`) |
| **Create / Edit Sellers, Projects, Locations** | Read-only | Yes | Yes | Yes | Yes |
| **View Branches, Teams, Agents** | Read-only (dropdowns) | Read-only (dropdowns) | Read-only (dropdowns) | Full view | Full view |
| **Create / Edit Branches & Teams** | No | No | No | Yes | Yes |
| **Create / Edit Agents (`broker`, `senior_broker`, `team_lead`)** | No | No | No | Yes | Yes |
| **Create / Edit Agents (`branch_manager`, `admin`)** | No | No | No | No | Yes |
| **Offboard Agent (`POST /api/agents/{id}/offboard`)** | No | No | No | Yes (non-admin/non-manager) | Yes (any active Agent) |
| **Dashboard Scope** | Personal Deals KPIs & own visible `recent_deals` + brokerage inventory summary (`top_closing_agents: []`) | Brokerage-wide KPIs & leaderboard | Team Deals KPIs & team leaderboard + brokerage inventory summary | Full brokerage analytics | Full brokerage analytics |

> **Cross-Agent Deals Rule:** Because all logged-in active Agents can read all Properties and the full Client directory, any active Agent can close a Deal (`deal.agent_id`) for a Property listed by another Agent and/or a Client managed by another Agent (`DATABASE_SPEC.md` Section 1.5).

---

## 3. REST API Contract & SQL Server Error Mapping

### 3.1 Centralized SQL Server Error Mapping

All database exceptions raised by `pyodbc` (`pyodbc.IntegrityError`, `pyodbc.ProgrammingError`, `pyodbc.OperationalError`, `pyodbc.Error`) are intercepted by a global FastAPI exception handler. Because `pyodbc` exceptions have no integer `.errno` attribute (`exc.args[0]` is a 5-character SQLSTATE string such as `'23000'` or `'42000'`), `app/errors.py` extracts the native SQL Server error number from `exc.args[1]` (e.g., matching `r"\((\d+)\)\s*(?:\(|$)"` on `[Microsoft][ODBC Driver 18 for SQL Server][SQL Server]... (2627) (SQLExecDirectW)`) and inspects constraint/index names in the message to return a uniform JSON payload (`constraint` is `null` when not applicable):

```json
{
  "detail": "Client phone number already registered.",
  "error_code": "DUPLICATE_ENTRY",
  "sql_error": 2627,
  "constraint": "uq_client_phone"
}
```

| SQL Server Error | Condition | HTTP Status | `error_code` & User-Friendly Detail |
| --- | --- | --- | --- |
| **`2627`** | `UNIQUE` constraint / `PRIMARY KEY` violation | **`409 Conflict`** | `DUPLICATE_ENTRY` — Inspect constraint name in `exc.args[1]`: `uq_client_phone` ("Client phone number already registered"), `uq_agent_email` ("Agent email already exists"), `uq_deal_property` ("This Property already has a finalized Deal"), `uq_branch_name_city`, `uq_team_branch_name`, `uq_project_owner_name`, `uq_location_city_area`. |
| **`2601`** | Unique index violation (filtered unique index) | **`409 Conflict`** | `DUPLICATE_ENTRY` — Inspect index name in `exc.args[1]`: `uq_one_active_team_lead` ("This Team already has an active Team Lead"). |
| **`547`** | `CHECK`, `REFERENCE`, or `FOREIGN KEY` constraint conflict | **`422`**, **`409`**, or **`400`** | Inspect `exc.args[1]` text:<br>- `CHECK` constraint (`chk_*`: `chk_agent_role`, `chk_agent_team_required`, `chk_owner_type`, `chk_owner_contact_details_json`, `chk_client_type`, `chk_property_type`, `chk_property_category`, `chk_property_finishing`, `chk_property_status`, `chk_property_positive_metrics`, `chk_primary_requires_project_and_delivery`, `chk_deal_final_price`) -> `422 Unprocessable Entity` (`CHECK_VIOLATION`, `constraint` set to `chk_*` name, field-clear `detail`).<br>- `REFERENCE` constraint (parent `DELETE`/`UPDATE` blocked by `ON DELETE NO ACTION` / `ON UPDATE NO ACTION`) -> `409 Conflict` (`REFERENTIAL_CONFLICT`, "Cannot delete or modify this record because dependent records reference it.").<br>- `FOREIGN KEY` constraint (missing parent target on child `INSERT`/`UPDATE`) -> `400 Bad Request` (`INVALID_REFERENCE`, "Referenced parent record does not exist."). |
| **`50001`** | Custom trigger `THROW` in `dbo.trg_property_primary_owner` | **`422 Unprocessable Entity`** | `PRIMARY_OWNER_MISMATCH` (`constraint: null`) — "Primary property owner_id must match project.owner_id." |
| **`50002`** | Custom trigger `THROW` in `dbo.trg_deal_after_insert` | **`409 Conflict`** | `PROPERTY_NOT_SELLABLE` (`constraint: null`) — "Cannot create deal: property status must be available or reserved." |

### 3.2 Phone E.164 Normalization Contract

Before any `INSERT`, `UPDATE`, or phone-based lookup on `client.phone` (and for `owner_developer.contact_details.phone`), the service layer runs `normalize_e164_phone(raw: str) -> str`:

1. Trim whitespace and strip formatting characters (`space`, `-`, `(`, `)`, `.`).
2. Replace a leading `00` international prefix with `+` (e.g., `00201012345678` -> `+201012345678`).
3. If the value begins with `01` and consists of 11 digits (`^01\d{9}$`), prepend `+2` so `01...` defaults to `+201...` (e.g., `01012345678` -> `+201012345678`).
4. If the value begins with `201` without `+` (`^201\d{9}$`), prepend `+` (`+201...`).
5. Validate against `^\+[1-9]\d{7,14}$` (max 15 digits after `+`, fits easily within `VARCHAR(30)`).
6. If invalid, raise HTTP `422 Unprocessable Entity` (`"Phone number must be a valid E.164 number (e.g., +201012345678 or 01012345678)"`).

### 3.3 Endpoint Reference

**Standard Pagination, Sorting & Search Contract (`limit`, `offset`, `q`):**
- All paginated `GET` endpoints (`/api/properties`, `/api/deals`, `/api/clients`, `/api/sellers`, `/api/projects`, `/api/locations`) return a uniform JSON envelope:
  ```json
  { "items": [...], "total": 42, "limit": 50, "offset": 0 }
  ```
- Query bounds: `limit` defaults to `50` (`1 <= limit <= 200`; reject out-of-range with `422`), `offset` defaults to `0` (`offset >= 0`). Compute `total` with a matching `SELECT COUNT(*)` query and paginate in T-SQL using a deterministic `ORDER BY ... OFFSET CAST(? AS INT) ROWS FETCH NEXT CAST(? AS INT) ROWS ONLY`.
- `q` search matches case-insensitively (`LIKE ?` with `%term%`, escaping `%`/`_`/`[`):
  - `/api/properties`: `p.[view]`, `l.city`, `l.area`, `pr.name`, `od.name`, `a.full_name`
  - `/api/clients`: `c.name`, `c.phone`, `c.email` (if `q` matches `^01\d*$`, also match `+2` + `q` prefix so partial Egyptian phone searches work seamlessly)
  - `/api/sellers`: `od.name`, `od.contact_details`
  - `/api/projects`: `pr.name`, `od.name`
  - `/api/locations`: `l.city`, `l.area`
  - `/api/agents` (unpaginated list): `a.full_name`, `a.email`

#### A. Health & Auth

| Method & Path | Auth / RBAC | Request / Query | Response & Behavior |
| --- | --- | --- | --- |
| `GET /api/health` | Public | — | Executes `SELECT 1`; returns `200 {"status": "ok", "database": "connected"}` or `503`. |
| `POST /api/auth/login` | Public | `{"email": str, "password": str}` | Queries `dbo.agent` with `LEFT JOIN dbo.team` and `LEFT JOIN dbo.branch`, verifies `bcrypt` hash and `is_active = 1`. Returns `200 {"access_token": str, "token_type": "bearer", "agent": AgentProfile}`. Excludes `password_hash`. |
| `GET /api/auth/me` | Any active Agent | — | Returns current `AgentProfile` (`agent_id`, `team_id`, `team_name`, `branch_id`, `branch_name`, `full_name`, `role`, `email`, `is_active`, `created_at`; `team_id`/`team_name`/`branch_id`/`branch_name` are `null` for `admin`/`branch_manager`). |

#### B. Dashboard & Analytics

| Method & Path | Auth / RBAC | Request / Query | Response & Behavior |
| --- | --- | --- | --- |
| `GET /api/dashboard/summary` | Any active Agent | Optional `date_from`, `date_to` (ISO `YYYY-MM-DD`, filters `deal.deal_date` for `deals_summary`, `top_closing_agents`, and `recent_deals`) | SQL aggregations returning: `inventory_by_status` (`{"available": int, "reserved": int, "sold": int, "off_market": int}`), `inventory_by_category` (`{"primary": int, "resale": int}`), `inventory_by_city` (`[{"city": str, "count": int}]`), `deals_summary` (`{"deal_count": int, "total_final_price": DecimalStr, "total_agency_commission": DecimalStr, "total_broker_commission": DecimalStr}` using `COALESCE(SUM(...), 0)`), `active_clients_count` (`int`), `top_closing_agents` (`[{"agent_id": int, "full_name": str, "deal_count": int, "total_final_price": DecimalStr, "total_broker_commission": DecimalStr}]`), and `recent_deals` (up to 10 most recent deals). **Scoping:** `broker` receives personal visible Deals (`deal.agent_id = me OR property.agent_id = me OR client.agent_id = me`), own `active_clients_count`, brokerage inventory counts, and `top_closing_agents: []`; `team_lead` receives own + own team's Deals/Clients/leaderboard + brokerage inventory counts; `senior_broker`, `branch_manager`, and `admin` receive full brokerage KPIs & leaderboard. |

#### C. Properties (`/api/properties`)

| Method & Path | Auth / RBAC | Request / Query | Response & Behavior |
| --- | --- | --- | --- |
| `GET /api/properties` | Any active Agent | `status`, `category`, `type`, `finishing_level`, `location_id`, `project_id`, `owner_id`, `agent_id`, `team_id`, `min_price`, `max_price`, `min_area`, `max_area`, `q`, `sort_by` (`price` \| `area_sqm` \| `created_at` \| `last_updated` \| `delivery_date` \| `property_id`, default `created_at`), `sort_dir` (`asc` \| `desc`, default `desc`), `limit`, `offset` | Returns `{items, total, limit, offset}` of Properties joined with `location` (`city`, `area`), `owner_developer` (`name`, `owner_type`), `project` (`name`), `agent` (`full_name`, `team_id`), and `team` (`name`). Maps `sort_by`/`sort_dir` via a strict allowlist (tie-breaking with `p.property_id DESC`) and brackets `p.[view]`. |
| `GET /api/properties/{property_id}` | Any active Agent | — | Full Property detail plus `deal` summary (`deal_id`, `deal_date`, `final_price`, `closing_agent_id`, `closing_agent_name`, `client_id`, `client_name`) when `status = 'sold'`, and `can_edit` boolean computed for caller. Returns `404` if missing. |
| `POST /api/properties` | Any active Agent | `type`, `category`, `area_sqm`, `price`, `finishing_level`, `location_id`, `owner_id` (required if `resale`; optional if `primary`, auto-resolved from `project`), `project_id`, `delivery_date`, `view`, `status` (optional, default `'available'`, must be in `available`/`reserved`/`off_market`), `agent_id` (RBAC-checked) | If `category = 'primary'`, requires `project_id` and `delivery_date`; looks up `project.owner_id` (`400`/`404` if `project_id` does not exist)—if caller omitted `owner_id`, auto-fills `project.owner_id`; if caller supplied mismatched `owner_id`, DB trigger `dbo.trg_property_primary_owner` (or validation) rejects with `422` (`50001`). If `category = 'resale'` and `owner_id` is omitted, rejects with `422`. Rejects `status = 'sold'` (`422`) and inactive target `agent_id` (`422`). Brackets `property.[view]` in SQL and reads generated ID via `SELECT CAST(SCOPE_IDENTITY() AS INT)`. Returns `201`. |
| `PUT /api/properties/{property_id}` | Owner Agent, own `team_lead`, `branch_manager`, `admin` | Editable fields: `type`, `category`, `area_sqm`, `price`, `view`, `finishing_level`, `location_id`, `owner_id`, `project_id`, `delivery_date`, `status` (`available`/`reserved`/`off_market`) | Returns `404` if missing, `403` if outside caller RBAC scope. Checks `existing.status == 'sold'` -> rejects with `409 Conflict` (`"Sold properties are locked; create a new property listing for a resale"`). Rejects direct transition to `'sold'` (`422`). Validates `primary` `project_id -> owner_id` sync (DB trigger `dbo.trg_property_primary_owner` also enforces). Brackets `property.[view]` and omits `last_updated` (refreshed automatically by `dbo.trg_property_last_updated`). Returns `200`. |
| `PATCH /api/properties/{property_id}/status` | Owner Agent, own `team_lead`, `branch_manager`, `admin` | `{"status": "available" \| "reserved" \| "off_market"}` | Enforces `available <-> reserved <-> off_market` transitions. Rejects if missing (`404`), current status is `'sold'` (`409 Conflict`), or target status is `'sold'` (`422 Unprocessable Entity` — only `POST /api/deals` transitions a Property to `'sold'`). |
| `PATCH /api/properties/{property_id}/reassign` | `team_lead` (same team), `branch_manager`, `admin` | `{"agent_id": int}` | Rejects if property or target agent missing (`404`), `property.status == 'sold'` (`409`), target Agent inactive (`422`), or out of team scope for `team_lead` (`403`). Updates `property.agent_id`. |

#### D. Deals (`/api/deals`)

| Method & Path | Auth / RBAC | Request / Query | Response & Behavior |
| --- | --- | --- | --- |
| `GET /api/deals` | Scoped by role (see Section 2.3) | `agent_id`, `client_id`, `property_id`, `date_from`, `date_to`, `limit`, `offset` | Returns `{items, total, limit, offset}` ordered by `d.deal_date DESC, d.deal_id DESC`, joined with `property`, `location`, `client`, and Closing Agent (`agent.full_name`), including DB-generated `agency_commission` and `broker_commission`. RBAC scoping `WHERE` clause is always combined (`AND`) with query filters. |
| `GET /api/deals/{deal_id}` | Scoped by role (see Section 2.3) | — | Full Deal detail with DB-generated commissions. Returns `403` if outside caller's scope, `404` if missing. |
| `POST /api/deals` | Any active Agent (`agent_id` override only for `branch_manager`/`admin`) | `{"property_id": int, "client_id": int, "deal_date": "YYYY-MM-DD", "final_price": decimal, "agent_id"?: int}` | **Never accepts `agency_commission` or `broker_commission`.** If non-manager/non-admin supplies `agent_id != current_agent.agent_id`, return `403 Forbidden`. **Single DB-API Transaction (`autocommit=False`, `conn.commit()`/`conn.rollback()`, `SET XACT_ABORT ON`):** verify target Closing Agent exists (`404` if missing) and `is_active = 1` (`422` if inactive) -> `SELECT property_id, status FROM dbo.property WITH (UPDLOCK, HOLDLOCK) WHERE property_id = ?` (`404` if missing) -> verify `client_id` exists (`404` if missing) -> `INSERT INTO dbo.deal (agent_id, client_id, property_id, deal_date, final_price)` followed by `SELECT CAST(SCOPE_IDENTITY() AS INT)` (DB trigger `dbo.trg_deal_after_insert` verifies `available`/`reserved` with `UPDLOCK, HOLDLOCK` and atomically sets `property.status = 'sold'`; `PERSISTED` computed columns calculate `agency_commission` 4.5% and `broker_commission` 0.5%) -> `SELECT` full inserted Deal row -> `conn.commit()`. Returns `201 Created`. Maps `2627` (`uq_deal_property`) -> `409`, `50002` (`trg_deal_after_insert`) -> `409`, `547` (`chk_deal_final_price`) -> `422`. |

*(Deals are finalized and irreversible per `DATABASE_SPEC.md` Section 1.3 and `GLOSSARY.md`; no `DELETE /api/deals/{id}` endpoint exists.)*

#### E. Clients (`/api/clients`)

| Method & Path | Auth / RBAC | Request / Query | Response & Behavior |
| --- | --- | --- | --- |
| `GET /api/clients` | Any active Agent | `q`, `phone` (exact normalized E.164 lookup via `normalize_e164_phone`; invalid format -> `422`), `type`, `agent_id`, `team_id`, `limit`, `offset` | Returns `{items, total, limit, offset}` ordered by `c.client_id DESC`, with `agent_name`, `team_id`, `team_name`, and `can_edit` boolean for the caller. Use `q` for partial name/phone/email search. |
| `GET /api/clients/{client_id}` | Any active Agent | — | Returns single Client with `can_edit` flag and recent Deals summary (`404` if missing). |
| `POST /api/clients` | Any active Agent | `{"name": str, "phone": str, "email"?: str, "type": "end_user" \| "investor" \| "corporate", "agent_id"?: int}` | Normalizes `phone` to E.164 (`01...` -> `+201...`) before insert. Enforces `agent_id` RBAC (self for `broker`/`senior_broker`, own team for `team_lead`, any active Agent for `branch_manager`/`admin`; inactive target -> `422`). Maps `2627` (`uq_client_phone`) -> `409 Conflict`. Returns `201`. |
| `PUT /api/clients/{client_id}` | Owner Agent, own `team_lead`, `branch_manager`, `admin` | `{"name": str, "phone": str, "email"?: str, "type": ...}` | Normalizes `phone` to E.164 before update. Maps `2627` (`uq_client_phone`) -> `409 Conflict`. Returns `200` (`404` if missing, `403` if forbidden). |
| `PATCH /api/clients/{client_id}/reassign` | `team_lead` (same team), `branch_manager`, `admin` | `{"agent_id": int}` | Verifies client & target Agent exist (`404`), target Agent `is_active = 1` (`422`), and both source/target in same team for `team_lead` (`403`). Updates `client.agent_id`. |

#### F. Sellers (`owner_developer`), Projects (`project`), Locations (`location`)

| Method & Path | Auth / RBAC | Request / Query | Response & Behavior |
| --- | --- | --- | --- |
| `GET /api/sellers` | Any active Agent | `owner_type` (`developer` \| `individual`), `q`, `limit`, `offset` | Returns `{items, total, limit, offset}` ordered by `od.name ASC, od.owner_id ASC`, with `owner_id`, `name`, `owner_type`, parsed `contact_details` (`{phone, email, address?}`), `created_at`. |
| `POST /api/sellers` | `senior_broker`, `team_lead`, `branch_manager`, `admin` | `{"name": str, "owner_type": "developer" \| "individual", "contact_details": {"phone": str, "email": EmailStr, "address"?: str}}` | Normalizes `contact_details.phone` to E.164, validates email, serializes `contact_details` JSON into `owner_developer.contact_details` (`NVARCHAR(MAX)` validated by `chk_owner_contact_details_json`). Returns `201`. |
| `PUT /api/sellers/{owner_id}` | `senior_broker`, `team_lead`, `branch_manager`, `admin` | Same as `POST /api/sellers` | Returns `404` if missing. If changing `owner_type` from `'developer'` to `'individual'` while `dbo.project` rows reference this `owner_id`, rejects with `409 Conflict`. Updates Seller row with structured `contact_details` JSON (`ISJSON` checked). Returns `200`. |
| `GET /api/projects` | Any active Agent | `owner_id`, `q`, `limit`, `offset` | Returns `{items, total, limit, offset}` ordered by `pr.name ASC, pr.project_id ASC`, with `project_id`, `owner_id`, `owner_name`, `name`, `created_at`. |
| `POST /api/projects` | `senior_broker`, `team_lead`, `branch_manager`, `admin` | `{"owner_id": int, "name": str}` | Inserts into `project`; maps `2627` (`uq_project_owner_name`) -> `409`, `547` (`FOREIGN KEY`) -> `400`. Returns `201`. |
| `PUT /api/projects/{project_id}` | `senior_broker`, `team_lead`, `branch_manager`, `admin` | `{"owner_id": int, "name": str}` | Returns `404` if missing. If Primary Properties reference this `project_id` and `owner_id` changes, rejects with `409 Conflict` (preserving `dbo.trg_property_primary_owner` invariant). |
| `GET /api/locations` | Any active Agent | `city`, `q`, `limit`, `offset` | Returns `{items, total, limit, offset}` ordered by `l.city ASC, l.area ASC, l.location_id ASC`, with `location_id`, `city`, `area`, `created_at`. |
| `POST /api/locations` | `senior_broker`, `team_lead`, `branch_manager`, `admin` | `{"city": str, "area": str}` | Inserts into `location`; maps `2627` (`uq_location_city_area`) -> `409 Conflict`. Returns `201`. |
| `PUT /api/locations/{location_id}` | `senior_broker`, `team_lead`, `branch_manager`, `admin` | `{"city": str, "area": str}` | Updates `location` (`404` if missing); maps `2627` -> `409 Conflict`. |

#### G. Organization (`branch`, `team`, `agent`) & Atomic Offboarding

**Serialization Rule:** All `agent` responses return `{agent_id, team_id, team_name, branch_id, branch_name, full_name, role, email, is_active, created_at}` and **strictly omit `password_hash`**.

| Method & Path | Auth / RBAC | Request / Query | Response & Behavior |
| --- | --- | --- | --- |
| `GET /api/branches` | Any active Agent | — | Lists all Branches (ordered by `name ASC`) with team counts. |
| `POST /api/branches` / `PUT /api/branches/{branch_id}` | `branch_manager`, `admin` | `{"name": str, "city": str}` | Returns `404` if missing on `PUT`. Maps `2627` (`uq_branch_name_city`) -> `409 Conflict`. |
| `GET /api/teams` | Any active Agent | `branch_id` | Lists Teams (ordered by `branch_name ASC, name ASC`) with `branch_name`, `active_agent_count`, and current active `team_lead` (`agent_id`, `full_name`) if assigned. |
| `POST /api/teams` / `PUT /api/teams/{team_id}` | `branch_manager`, `admin` | `{"branch_id": int, "name": str}` | Returns `404` if missing on `PUT`. Maps `2627` (`uq_team_branch_name`) -> `409`, `547` (`FOREIGN KEY`) -> `400`. |
| `GET /api/agents` | Any active Agent | `is_active`, `team_id`, `branch_id`, `role`, `q` | Lists Agents ordered by `full_name ASC, agent_id ASC` (`LEFT JOIN dbo.team` / `dbo.branch`, excluding `password_hash`). |
| `POST /api/agents` | `branch_manager`, `admin` | `{"full_name": str, "role": str, "team_id": int \| null, "email": EmailStr, "password": str}` | `branch_manager` cannot assign `role` in `('branch_manager', 'admin')` (`403`). Hashes `password` with `bcrypt`. Maps `2627` (`uq_agent_email`) and `2601` (`uq_one_active_team_lead`) -> `409 Conflict`, `547` (`chk_agent_team_required`, `chk_agent_role`) -> `422`, `547` (`FOREIGN KEY`) -> `400`. |
| `PUT /api/agents/{agent_id}` | `branch_manager`, `admin` | `{"full_name": str, "role": str, "team_id": int \| null, "email": EmailStr, "password"?: str}` | Returns `404` if missing. Cannot deactivate via `PUT` (must use `/offboard`). `branch_manager` cannot edit `branch_manager`/`admin` accounts or promote to those roles (`403`). Maps `2627` (`uq_agent_email`) and `2601` (`uq_one_active_team_lead`) -> `409`, `547` (`chk_agent_team_required`, `chk_agent_role`) -> `422`, `547` (`FOREIGN KEY`) -> `400`. |
| `GET /api/agents/{agent_id}/offboard-preview` | `branch_manager`, `admin` | — | Returns `404` if missing; `branch_manager` inspecting `branch_manager`/`admin` returns `403`. Returns `{clients_count, non_sold_properties_count, sold_properties_count}` so the GUI can display an accurate impact summary before confirmation. |
| `POST /api/agents/{agent_id}/offboard` | `branch_manager`, `admin` | `{"target_agent_id": int}` | **Single DB-API Transaction (`autocommit=False`, `conn.commit()`/`conn.rollback()`, `SET XACT_ABORT ON`):** lock source & target Agents in deterministic order (`SELECT agent_id, role, is_active FROM dbo.agent WITH (UPDLOCK, HOLDLOCK) WHERE agent_id IN (?, ?) ORDER BY agent_id ASC`) -> verify both exist (`404`), `branch_manager` cannot offboard `branch_manager`/`admin` (`403`), source `is_active = 1` (`409` if already offboarded), `target_agent_id != agent_id` (`422`), target `is_active = 1` (`422`) -> `UPDATE dbo.client SET agent_id = ? WHERE agent_id = ?` -> `UPDATE dbo.property SET agent_id = ? WHERE agent_id = ? AND status <> 'sold'` -> `UPDATE dbo.agent SET is_active = 0 WHERE agent_id = ?` (automatically removes the agent from filtered unique index `uq_one_active_team_lead` if they were a `team_lead`) -> `conn.commit()`. Returns `200 {"offboarded_agent": AgentProfile, "reassigned_clients": int, "reassigned_non_sold_properties": int}`. |

---

## 4. GUI Specification (React + Tailwind SPA)

### 4.1 Global Shell, Routes, UI States & Accessibility Standards

- **Client-Side SPA Routes:**
  - `/login` — Public login screen (authenticated visitors redirect to `/dashboard`).
  - `/` -> redirects to `/dashboard` (unauthenticated visitors across all protected routes redirect to `/login`).
  - `/dashboard` (Dashboard), `/properties` (Properties), `/deals` (Deals), `/clients` (Clients), `/sellers` (Sellers, Projects & Locations), `/organization` (Organization & Offboarding — hidden/guarded for non-management roles). Unknown routes render a clean Not Found view inside the shell with a link back to `/dashboard`.
- **Login Screen & Demo Hints:** Clean centered authentication card (`email`, `password`). Includes a **Demo Credentials** panel listing the 5 seeded demo roles (`admin`, `branch_manager`, `team_lead`, `senior_broker`, `broker`) with email, role badge, and a one-click **Fill** button (using `DemoPass123!`) for instant role switching during evaluation.
- **Navigation Shell:** Persistent left sidebar on desktop (`md:`+) that collapses into a toggleable drawer on mobile/tablet (`< md`) + top header displaying the signed-in Agent's `full_name`, `role` badge, `Team` / `Branch` context (`"Brokerage-wide"` when `team_id` is `null`), and Sign Out button. Sidebar exposes the **6 core sections** (with Organization & Offboarding marked read-only/hidden for non-management roles as appropriate).
- **UI Feedback, Loading & Empty States:**
  - **Conflict & Validation Banners:** Every API error (`400`, `403`, `409`, `422`) renders in a prominent, dismissible inline/top banner showing the human-readable `detail` message (e.g., duplicate client phone, duplicate active Team Lead, sold-property lock, primary owner mismatch) rather than raw technical errors or silent failures.
  - **Success Toasts & Loading/Empty States:** Mutations show non-blocking confirmation toasts on success; async views display loading skeletons/spinners (disabling submit buttons while in flight); filtered tables render clear empty states with a one-click "Clear filters" reset when zero rows match.
- **Responsive & Accessibility Baseline:** Wrap all data tables in `overflow-x-auto` containers; pair every form input with a `<label htmlFor>` element; support `Escape` key dismissal and focus containment on modals; provide `aria-label` on icon-only controls and visible focus rings (`focus-visible:outline`).

### 4.2 The 6 GUI Sections

1. **Dashboard:**
   - Top KPI cards: Available Properties, Reserved Properties, Sold Properties, Total Deal Volume (`EGP`), Total Agency Commission (`4.5%`), Total Broker Commission (`0.5%`), and Active Clients.
   - Inventory breakdown by City/Area and Category (`primary` vs `resale`).
   - Recent finalized Deals table and Closing Agent leaderboard (scoped per RBAC).
2. **Properties:**
   - Multi-criteria filter bar (`status`, `category`, `type`, `finishing_level`, `location`, `project`, min/max price & area, search text) and sortable Property ledger.
   - **Create / Edit Property Modal:**
     - **Primary Property Auto-Sync & Mandatory Delivery Date:** Switching `category` to `primary` marks `project_id` and `delivery_date` as mandatory (`*`). Selecting a `Project` automatically populates `owner_id` to that Project's Developer Seller (`project.owner_id`) and locks the Seller field to keep primary ownership consistent with `dbo.trg_property_primary_owner`. Switching `category` to `resale` clears the Project requirement and unlocks Seller selection (`developer` or `individual`).
     - **Sold-Property Status Lock:** Properties with `status = 'sold'` display a locked status badge (`Sold — Locked`), disable all edit and status-transition actions, and show an informational notice explaining that a future resale requires creating a new Property listing.
     - Non-sold Properties owned by the Agent (or Team for `team_lead`, or any for `branch_manager`/`admin`) provide one-click status transitions (`available` <-> `reserved` <-> `off_market`) and Reassign Agent controls (`team_lead`+).
3. **Deals:**
   - Finalized Deals ledger showing Deal Date, Property, Client, Closing Agent, Final Price, DB-stored Agency Commission (`4.5%`), and DB-stored Broker Commission (`0.5%`).
   - **Record Finalized Deal Modal:**
     - Property selector filtered to `available` and `reserved` Properties only.
     - Client selector across the full brokerage Client directory (enabling Cross-Agent Deals, displaying each Client's assigned Agent for clarity).
     - **Live 4.5% / 0.5% Commission Preview:** As `final_price` is entered, a highlighted summary box displays live previews of `Agency Commission (4.5%)`, `Broker Commission (0.5%)`, and `Total Commission (5.0%)`, clearly labeled *"Preview — calculated and stored authoritatively by SQL Server on save"*. The frontend never submits commission fields in the `POST /api/deals` payload.
     - **Closing Agent (`deal.agent_id`) Override:** Displayed as an editable Agent selector exclusively for `branch_manager` and `admin`; shown as read-only (defaulted to self) for `broker`, `senior_broker`, and `team_lead`.
     - Explicit confirmation callout: *"Finalizing a Deal is irreversible and will atomically mark the Property as Sold."*
4. **Clients:**
   - Searchable brokerage Client directory with quick filter chips (`All Clients`, `My Clients`, `Type: end_user / investor / corporate`). Searching by phone supports both `01...` and `+201...` formats seamlessly.
   - Other Agents' Clients display a **Read-Only** badge (unless caller is their `team_lead`, `branch_manager`, or `admin`).
   - Create / Edit Client Modal with live E.164 hint (`"Local Egyptian numbers starting with 01... automatically normalize to +201..."`), plus `409 Conflict` banner if phone already exists.
   - Reassign Client modal for `team_lead` (within team) and `branch_manager`/`admin`.
5. **Sellers, Projects & Locations:**
   - Three tabbed views (`Sellers`, `Projects`, `Locations`), readable by all active Agents with Create/Edit actions enabled for `senior_broker`, `team_lead`, `branch_manager`, and `admin`.
   - **Structured `contact_details` Inputs (Sellers Tab):** Dedicated fields for **Seller Name**, **Seller Type** (`developer` | `individual`), **Phone** (E.164 normalized), **Email**, and **Address** (optional) — never exposing raw JSON editing to the operator.
   - **Projects Tab:** Project Name linked to Developer Seller dropdown (`owner_developer`).
   - **Locations Tab:** City and Area pairs with `409 Conflict` duplicate feedback.
6. **Organization & Offboarding:**
   - Management workspace (`branch_manager`, `admin`) organized into **Branches & Teams** and **Agents & Offboarding**.
   - **Branches & Teams:** Create/edit Branches (`name`, `city`) and Teams (`branch_id`, `name`), displaying each Team's active Team Lead (if any) and surfacing clear `409` banners when attempting to assign a second active `team_lead` to a Team.
   - **Agents Directory:** Create/edit Agents with role selector (`branch_manager` restricted from `branch_manager`/`admin` roles), Team selector (disabled/optional only for `branch_manager`/`admin`, required otherwise), email, password/reset password, and active/inactive badge. Never displays `password_hash`.
   - **Atomic Agent Offboarding Modal:** Selecting **Offboard Agent** on an active Agent fetches `/api/agents/{id}/offboard-preview`, displays the exact count of Clients and non-sold Properties to be transferred (noting sold Properties remain on historical record), requires picking an active **Target Agent**, and executes the atomic offboarding transaction on confirmation.

---

## 5. Database Setup & Seed Plan

### 5.1 `sql/schema.sql`

- Must contain the **exact verbatim T-SQL DDL and triggers** from `DATABASE_SPEC.md` Section 4 (`dbo.branch`, `dbo.team`, `dbo.agent`, `dbo.owner_developer`, `dbo.project`, `dbo.location`, `dbo.client`, `dbo.property`, `dbo.deal`, filtered/nonclustered indexes, plus `dbo.trg_property_primary_owner`, `dbo.trg_property_last_updated`, and `dbo.trg_deal_after_insert`, separated by standalone `GO` batch lines).
- Do **not** embed `CREATE DATABASE` or `USE` inside `sql/schema.sql` so it stays 100% verbatim to `DATABASE_SPEC.md`; database creation and selection are handled by `db_init.py`.

### 5.2 `sql/seed.sql`

A realistic Egyptian real estate brokerage dataset (**NileCrest Realty**) satisfying every `CHECK` constraint, `UNIQUE` constraint/index, FK, `PERSISTED` computed column, and T-SQL trigger. Begin with `SET NOCOUNT ON;`, use `N'...'` prefixes for `NVARCHAR` string literals, and resolve foreign keys via T-SQL variables (`SCOPE_IDENTITY()`) or deterministic `SELECT` lookups (rather than fragile hardcoded IDs):

1. **Branches (2):**
   - `New Cairo HQ` (`Cairo`)
   - `Sheikh Zayed Branch` (`Giza`)
2. **Teams (3):**
   - `Fifth Settlement Sales` (Branch: `New Cairo HQ`)
   - `New Capital Desk` (Branch: `New Cairo HQ`)
   - `West Cairo Luxury` (Branch: `Sheikh Zayed Branch`)
3. **Agents (9 total — 8 active, 1 already offboarded `is_active = 0`):**
   - `admin@nilecrest.eg` (`admin`, `team_id = NULL`, `is_active = 1`)
   - `manager@nilecrest.eg` (`branch_manager`, `team_id = NULL`, `is_active = 1`)
   - 3 `team_lead` Agents (1 active per Team — demonstrating `uq_one_active_team_lead`)
   - `senior_broker` and `broker` Agents across the 3 Teams (including `senior.cairo@nilecrest.eg` and `broker.cairo@nilecrest.eg`)
   - 1 historical inactive `broker` (`is_active = 0`, valid non-null `team_id` per `chk_agent_team_required`) with zero open Clients/non-sold Properties
   - All seeded accounts (including the inactive broker so reviewers can test `403 "Agent account is inactive"` on login) use a valid `bcrypt` hash of `DemoPass123!`.
4. **Sellers (`owner_developer`, 6):**
   - 4 `developer` Sellers (e.g., `Emaar Misr`, `SODIC`, `Palm Hills Developments`, `Mountain View`)
   - 2 `individual` Sellers for Resale Properties
   - All with valid `contact_details` JSON `{"phone": "+201...", "email": "...", "address": "..."}` stored in `NVARCHAR(MAX)` (satisfying `ISJSON(contact_details) = 1`).
5. **Projects (5):**
   - Named developments linked to their respective `developer` Sellers (e.g., `Mivida`, `Marassi`, `Villette`, `Badya`, `iCity New Cairo`).
6. **Locations (6):**
   - `(Cairo, New Cairo - Fifth Settlement)`, `(Cairo, New Administrative Capital - R7)`, `(Cairo, Maadi - Degla)`, `(Giza, Sheikh Zayed - Beverly Hills)`, `(Giza, 6th of October - Palm Hills)`, `(Matrouh, North Coast - Sidi Abdelrahman)`.
7. **Clients (10):**
   - Mix of `end_user`, `investor`, and `corporate` with unique E.164 `+201...` phone numbers assigned across active Agents.
8. **Properties (14):**
   - Mix of `primary` (valid `project_id`, matching `project.owner_id`, non-null `delivery_date`) and `resale` (individual Seller, `project_id = NULL`).
   - Diverse `type` (`apartment`, `villa`, `townhouse`, `twin_house`, `duplex`, `penthouse`, `chalet`, `studio`, `commercial`) and `finishing_level` values (bracketing `property.[view]` in `INSERT` column lists).
   - Initial seeded statuses: `available`, `reserved`, and `off_market`; 4 of the `available`/`reserved` Properties (never `off_market`) are then closed via `deal` inserts so `dbo.trg_deal_after_insert` transitions them to `sold` (leaving a mix of `available`, `reserved`, `off_market`, and `sold` properties).
9. **Deals (4):**
   - Inserted after `property` without specifying `agency_commission` or `broker_commission` (calculated automatically by SQL Server `PERSISTED` computed columns).
   - Includes at least one **Cross-Agent Deal** (`deal.agent_id <> property.agent_id` and/or `deal.agent_id <> client.agent_id`) to demonstrate Section 1.5 of `DATABASE_SPEC.md`.

### 5.3 Cross-Platform `db_init.py`, `run.py`, and `.env.example`

- **Prerequisites.** Python `3.11+`, Microsoft **ODBC Driver 18 for SQL Server** (`msodbcsql18` + `unixodbc` on Linux, or Windows ODBC Driver 18 installer), and **Node.js `18+`** with **pnpm**. Build the static SPA into `frontend/dist/` with `cd frontend && pnpm install --frozen-lockfile && pnpm run build`.
- **`db_init.py`:**
  - Pure Python script (no external `sqlcmd` CLI subprocess dependency, ensuring identical behavior on Windows and Linux).
  - Connects using `pyodbc` from `.env` (`DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME`, `DB_DRIVER`, `DB_ENCRYPT`, `DB_TRUST_SERVER_CERTIFICATE`) using `SERVER={DB_HOST},{DB_PORT}` (comma-separated port per ODBC convention), validating `DB_NAME` as a safe identifier (`^[A-Za-z_][A-Za-z0-9_]*$`).
  - Connects first to `master` with `autocommit=True` to handle database creation/reset idempotently:
    - With `--reset`: if `DB_ID(?) IS NOT NULL`, executes `ALTER DATABASE [<DB_NAME>] SET SINGLE_USER WITH ROLLBACK IMMEDIATE; DROP DATABASE [<DB_NAME>];` then executes `CREATE DATABASE [<DB_NAME>] COLLATE Latin1_General_100_CI_AS_SC_UTF8;`.
    - Without `--reset`: if `DB_ID(?) IS NULL`, executes `CREATE DATABASE [<DB_NAME>] COLLATE Latin1_General_100_CI_AS_SC_UTF8;`.
  - Reconnects to `DB_NAME` with `autocommit=False`, executes `SET XACT_ABORT ON; SET ANSI_NULLS ON; SET QUOTED_IDENTIFIER ON;` followed by `conn.commit()`.
  - Checks `OBJECT_ID('dbo.branch', 'U')` for the schema and the `NileCrestBootstrapComplete` database extended property for completed seeding. For databases initialized before this property was added, records completion if any of the nine tables already contains rows. An empty legacy schema can resume from the seed step. An initialized database prints a message and exits `0`.
  - Splits `sql/schema.sql` and `sql/seed.sql` on standalone `GO` batch separator lines (`^\s*GO\s*(?:--.*)?$`, case-insensitive) and skips empty/comment-only batches. Applies any needed schema batches, the seed batches, and the completion property in one transaction. On failure, rolls back the transaction so a subsequent run can retry. Reports table row counts on success.
- **`run.py`:**
  - Single-command demo launcher (`python run.py`) for Windows and Linux.
  - Loads `.env`, verifies `frontend/dist/index.html` exists (exiting with build instructions if missing), optionally runs idempotent `db_init.py` when passed `--init-db`, checks SQL Server connectivity via `pyodbc`, and starts `uvicorn backend.app.main:app --host <APP_HOST> --port <APP_PORT>`.
- **`.env.example`:**
  ```dotenv
  DB_HOST=127.0.0.1
  DB_PORT=1433
  DB_USER=sa
  DB_PASSWORD=change_me
  DB_NAME=real_estate_brokerage
  DB_DRIVER=ODBC Driver 18 for SQL Server
  DB_ENCRYPT=yes
  DB_TRUST_SERVER_CERTIFICATE=yes
  JWT_SECRET=replace-with-long-random-secret
  JWT_ALGORITHM=HS256
  JWT_EXPIRE_MINUTES=480
  APP_HOST=127.0.0.1
  APP_PORT=8000
  ```
