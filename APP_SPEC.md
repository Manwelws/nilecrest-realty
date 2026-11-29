# Application, API & GUI Specification: Real Estate Brokerage Management System

> **Complements:** [DATABASE_SPEC.md](DATABASE_SPEC.md) (Locked v1.0) and [GLOSSARY.md](GLOSSARY.md)
> **Status:** Authoritative Application Specification — Coding agents must adhere strictly to this contract, all locked schema constraints in `DATABASE_SPEC.md`, and the domain language in `GLOSSARY.md`.

---

## 1. System Architecture & Packaging

### 1.1 Technology Stack

| Layer | Choice | Key Constraints |
| --- | --- | --- |
| **Database** | MySQL `8.0.16+` (`InnoDB`, `utf8mb4`, `utf8mb4_0900_ai_ci`) | Schema locked in `DATABASE_SPEC.md` Section 4. Must support enforced `CHECK` constraints, `JSON`, `VIRTUAL`/`STORED` generated columns, and triggers. |
| **Backend API** | **FastAPI** (Python `3.11+`) + Pydantic v2 + `uvicorn` | Pure parameterized raw SQL only via **PyMySQL** (or `mysql-connector-python` as an equivalent raw-SQL driver). **NO ORM** (no SQLAlchemy, Prisma, TypeORM, or Drizzle). |
| **Authentication** | `bcrypt` password hashing + HS256 JWT Bearer tokens | Verifies `agent.is_active = 1` on login and on every authenticated request. |
| **Frontend GUI** | **React 18+ / TypeScript / Vite / Tailwind CSS** SPA | Pre-built into `frontend/dist/` (or `dist/`) and served directly by FastAPI. |
| **Demo Packaging** | Single-command launcher (`python run.py`) | Cross-platform (Windows & Linux) startup serving both `/api/*` and the static SPA on one origin/port. |

### 1.2 Raw SQL & Database Rules (Section 5 Compliance)

Every backend repository/service module **must** obey Section 5 of `DATABASE_SPEC.md`:

1. **Parameterized Raw SQL Only:** All SQL statements use `%s` driver placeholders (`cursor.execute(sql, params)`). Never interpolate variables into SQL strings.
2. **Explicit Connection & Transaction Control:** Open connections with `autocommit=False` and dictionary cursors (`pymysql.cursors.DictCursor`). Read-only queries close cleanly; multi-step mutations (`POST /api/deals`, `POST /api/agents/{id}/offboard`) use explicit `START TRANSACTION` / `COMMIT` / `ROLLBACK` blocks.
3. **Never Write to Generated Columns:** Never include `deal.agency_commission`, `deal.broker_commission`, or `agent.lead_team_id` in any `INSERT` or `UPDATE` column list.
4. **Never Expose Sensitive/Internal Columns:** Exclude `agent.password_hash` and `agent.lead_team_id` from every SQL `SELECT` used for API responses and from all Pydantic response schemas.
5. **Decimal Precision:** Represent `DECIMAL(14, 2)` (`price`, `final_price`, `agency_commission`, `broker_commission`) and `DECIMAL(10, 2)` (`area_sqm`) using Python `decimal.Decimal` (never `float` in business logic) and serialize in JSON as fixed-scale decimal strings (e.g., `"3500000.00"`) so no IEEE-754 rounding drift occurs.
6. **Domain Terminology:** All API copy, validation errors, and GUI labels follow [GLOSSARY.md](GLOSSARY.md): **Branch**, **Team**, **Agent**, **Closing Agent**, **Seller**, **Project**, **Property**, **Primary Property**, **Resale Property**, **Reservation**, **Deal**, and **Client**.

### 1.3 Single-Command Packaging & Target Repository Layout

FastAPI mounts the compiled SPA static bundle (`frontend/dist/assets` at `/assets`) and serves `frontend/dist/index.html` for `/` and non-`/api` SPA client routes. This eliminates separate frontend/backend servers and CORS friction during demos on both Windows and Linux.

**Planned repository structure** *(target layout prior to code implementation)*:

```text
DBProject/
├── DATABASE_SPEC.md          # Locked v1.0 MySQL schema & rules
├── APP_SPEC.md               # This specification
├── GLOSSARY.md               # Ubiquitous domain language
├── README.md                 # Project overview & doc map
├── docs/adr/                 # Architecture Decision Records
├── sql/
│   ├── schema.sql            # Verbatim DDL & triggers from DATABASE_SPEC.md Section 4
│   └── seed.sql              # Realistic Egyptian brokerage dataset
├── backend/
│   ├── requirements.txt      # fastapi, uvicorn, pymysql, bcrypt, pyjwt, pydantic, python-dotenv
│   └── app/
│       ├── main.py           # FastAPI app, exception handlers, SPA static mount
│       ├── config.py         # .env settings loader
│       ├── db.py             # PyMySQL connection helper & transaction context manager
│       ├── errors.py         # MySQL errno -> HTTP status mapper (1062, 1451, 1452, 3819, 1644)
│       ├── auth.py           # bcrypt helpers, JWT issue/verify, RBAC dependencies
│       ├── utils/phone.py    # E.164 normalization (+201...)
│       └── routers/          # auth, dashboard, properties, deals, clients, sellers, projects, locations, organization
├── frontend/
│   ├── package.json
│   ├── vite.config.ts
│   ├── tailwind.config.js
│   ├── src/                  # React + Tailwind SPA (6 sections + login)
│   └── dist/                 # Pre-built production bundle served by FastAPI
├── db_init.py                # Cross-platform MySQL schema + seed runner (DELIMITER $$ aware)
├── run.py                    # Single-command Windows/Linux demo launcher
└── .env.example              # Environment template
```

---

## 2. Authentication & RBAC Permission Matrix

### 2.1 Authentication Flow (`bcrypt` + JWT Bearer)

1. **Password Storage:** `agent.password_hash` stores a `bcrypt` hash (`$2b$12$...`). Password resets or agent creation hash plaintext passwords server-side with `bcrypt.hashpw` and never log or return the plaintext or hash.
2. **Login (`POST /api/auth/login`):**
   - Queries `agent` joined with `team` and `branch` by `email` (case-insensitive under `utf8mb4_0900_ai_ci`).
   - Rejects with `401 Unauthorized` if no row exists or `password_hash IS NULL` or `bcrypt.checkpw` fails.
   - Rejects with `403 Forbidden` (`"Agent account is inactive"`) if `agent.is_active = 0`.
   - Issues an HS256 JWT containing `sub` (`str(agent_id)`), `role`, `team_id`, `iat`, `exp` (default 8 hours).
3. **Request Verification:**
   - Protected routes require `Authorization: Bearer <token>`.
   - After validating JWT signature and expiration, the auth dependency queries `SELECT agent_id, team_id, full_name, role, email, is_active FROM agent WHERE agent_id = %s` and rejects with `401`/`403` if the Agent no longer exists or was offboarded (`is_active = 0`).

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
| **Dashboard Scope** | Personal KPIs + summary inventory counts | Brokerage-wide KPIs & leaderboard | Team KPIs + brokerage inventory summary | Full brokerage analytics | Full brokerage analytics |

> **Cross-Agent Deals Rule:** Because all logged-in active Agents can read all Properties and the full Client directory, any active Agent can close a Deal (`deal.agent_id`) for a Property listed by another Agent and/or a Client managed by another Agent (`DATABASE_SPEC.md` Section 1.5).

---

## 3. REST API Contract & MySQL Error Mapping

### 3.1 Centralized MySQL Error Mapping

All database exceptions raised by PyMySQL (`pymysql.err.IntegrityError`, `pymysql.err.OperationalError`, `pymysql.err.DatabaseError`) are intercepted by a global FastAPI exception handler and mapped cleanly to HTTP status codes and structured JSON errors:

```json
{
  "detail": "A client with this phone number already exists.",
  "error_code": "DUPLICATE_ENTRY",
  "mysql_errno": 1062,
  "constraint": "uq_client_phone"
}
```

| MySQL `errno` | Condition | HTTP Status | Error Handling & User-Friendly Detail |
| --- | --- | --- | --- |
| **`1062`** | `ER_DUP_ENTRY` (`UNIQUE` key violation) | **`409 Conflict`** | Inspect constraint name in MySQL error message: `uq_client_phone` ("Client phone number already registered"), `uq_agent_email` ("Agent email already exists"), `uq_deal_property` ("This Property already has a finalized Deal"), `uq_one_active_team_lead` ("This Team already has an active Team Lead"), `uq_branch_name_city`, `uq_team_branch_name`, `uq_project_owner_name`, `uq_location_city_area`. |
| **`1451`** | `ER_ROW_IS_REFERENCED_2` (`ON DELETE RESTRICT` parent delete/update blocked) | **`409 Conflict`** | "Cannot delete or modify this record because dependent records reference it." |
| **`1452`** | `ER_NO_REFERENCED_ROW_2` (missing FK target on insert/update) | **`400 Bad Request`** | "Referenced parent record does not exist." |
| **`3819`** | `ER_CHECK_CONSTRAINT_VIOLATED` | **`422 Unprocessable Entity`** | Map constraint name (`chk_agent_role`, `chk_agent_team_required`, `chk_agent_is_active`, `chk_owner_type`, `chk_client_type`, `chk_property_type`, `chk_property_category`, `chk_property_finishing`, `chk_property_status`, `chk_property_positive_metrics`, `chk_primary_requires_project_and_delivery`, `chk_deal_final_price`) to a field-clear message. |
| **`1644`** | `ER_SIGNAL_EXCEPTION` (`SQLSTATE '45000'` trigger `SIGNAL`) | **`422 Unprocessable Entity`** or **`409 Conflict`** | `trg_property_before_insert` / `trg_property_before_update` ("Primary property owner_id must match project.owner_id") -> **`422 Unprocessable Entity`**. `trg_deal_before_insert` ("Cannot create deal: property status must be available or reserved") -> **`409 Conflict`**. |

### 3.2 Phone E.164 Normalization Contract

Before any `INSERT`, `UPDATE`, or phone-based lookup on `client.phone` (and for `owner_developer.contact_details.phone`), the service layer runs `normalize_e164_phone(raw: str) -> str`:

1. Trim whitespace and strip formatting characters (`space`, `-`, `(`, `)`, `.`).
2. Replace a leading `00` international prefix with `+` (e.g., `00201012345678` -> `+201012345678`).
3. If the value begins with `01` and consists of 11 digits (`^01\d{9}$`), prepend `+2` so `01...` defaults to `+201...` (e.g., `01012345678` -> `+201012345678`).
4. If the value begins with `201` without `+` (`^201\d{9}$`), prepend `+` (`+201...`).
5. Validate against `^\+[1-9]\d{7,14}$` (max 15 digits after `+`, fits easily within `VARCHAR(30)`).
6. If invalid, raise HTTP `422 Unprocessable Entity` (`"Phone number must be a valid E.164 number (e.g., +201012345678 or 01012345678)"`).

### 3.3 Endpoint Reference

#### A. Health & Auth

| Method & Path | Auth / RBAC | Request / Query | Response & Behavior |
| --- | --- | --- | --- |
| `GET /api/health` | Public | — | Executes `SELECT 1`; returns `200 {"status": "ok", "database": "connected"}` or `503`. |
| `POST /api/auth/login` | Public | `{"email": str, "password": str}` | Verifies `bcrypt` hash and `is_active = 1`. Returns `200 {"access_token": str, "token_type": "bearer", "agent": AgentProfile}`. Excludes `password_hash` and `lead_team_id`. |
| `GET /api/auth/me` | Any active Agent | — | Returns current `AgentProfile` (`agent_id`, `team_id`, `team_name`, `branch_id`, `branch_name`, `full_name`, `role`, `email`, `is_active`, `created_at`). |

#### B. Dashboard & Analytics

| Method & Path | Auth / RBAC | Request / Query | Response & Behavior |
| --- | --- | --- | --- |
| `GET /api/dashboard/summary` | Any active Agent | Optional `date_from`, `date_to` | SQL aggregations (`COUNT`, `SUM`, `AVG`) returning: `inventory_by_status` (`available`, `reserved`, `sold`, `off_market`), `inventory_by_category` (`primary`, `resale`), `inventory_by_city`, `deals_summary` (`deal_count`, `total_final_price`, `total_agency_commission`, `total_broker_commission`), `active_clients_count`, `top_closing_agents` (for `senior_broker`+ / scoped appropriately for `broker`/`team_lead`), and `recent_deals`. |

#### C. Properties (`/api/properties`)

| Method & Path | Auth / RBAC | Request / Query | Response & Behavior |
| --- | --- | --- | --- |
| `GET /api/properties` | Any active Agent | `status`, `category`, `type`, `finishing_level`, `location_id`, `project_id`, `owner_id`, `agent_id`, `team_id`, `min_price`, `max_price`, `min_area`, `max_area`, `q`, `limit`, `offset` | Returns paginated Properties joined with `location` (`city`, `area`), `owner_developer` (`name`, `owner_type`), `project` (`name`), `agent` (`full_name`, `team_id`), and `team` (`name`). |
| `GET /api/properties/{property_id}` | Any active Agent | — | Full Property detail plus `deal` summary (`deal_id`, `deal_date`, `final_price`, `closing_agent_id`, `closing_agent_name`, `client_id`, `client_name`) when `status = 'sold'`, and `can_edit` boolean computed for caller. |
| `POST /api/properties` | Any active Agent | `type`, `category`, `area_sqm`, `price`, `finishing_level`, `location_id`, `owner_id` (optional if `primary`, auto-resolved from `project`), `project_id`, `delivery_date`, `view`, `status` (optional, default `'available'`, must be in `available`/`reserved`/`off_market`), `agent_id` (RBAC-checked) | If `category = 'primary'`, requires `project_id` and `delivery_date`; looks up `project.owner_id`—if caller omitted `owner_id`, auto-fills `project.owner_id`; if caller supplied mismatched `owner_id`, DB trigger `trg_property_before_insert` (or validation) rejects with `422`. Rejects `status = 'sold'` on create (`422`). Returns `201`. |
| `PUT /api/properties/{property_id}` | Owner Agent, own `team_lead`, `branch_manager`, `admin` | Editable fields: `type`, `category`, `area_sqm`, `price`, `view`, `finishing_level`, `location_id`, `owner_id`, `project_id`, `delivery_date`, `status` (`available`/`reserved`/`off_market`) | Checks `existing.status == 'sold'` -> rejects with `409 Conflict` (`"Sold properties are locked; create a new property listing for a resale"`). Rejects direct transition to `'sold'` (`422`). Validates `primary` `project_id -> owner_id` sync (DB trigger `trg_property_before_update` also enforces). Returns `200`. |
| `PATCH /api/properties/{property_id}/status` | Owner Agent, own `team_lead`, `branch_manager`, `admin` | `{"status": "available" \| "reserved" \| "off_market"}` | Enforces `available <-> reserved <-> off_market` transitions. Rejects if current status is `'sold'` (`409 Conflict`) or target status is `'sold'` (`422 Unprocessable Entity` — only `POST /api/deals` transitions a Property to `'sold'`). |
| `PATCH /api/properties/{property_id}/reassign` | `team_lead` (same team), `branch_manager`, `admin` | `{"agent_id": int}` | Rejects if `property.status == 'sold'` (`409`), target Agent inactive (`422`), or out of team scope for `team_lead` (`403`). Updates `property.agent_id`. |

#### D. Deals (`/api/deals`)

| Method & Path | Auth / RBAC | Request / Query | Response & Behavior |
| --- | --- | --- | --- |
| `GET /api/deals` | Scoped by role (see Section 2.3) | `agent_id`, `client_id`, `property_id`, `date_from`, `date_to`, `limit`, `offset` | Returns Deals joined with `property`, `location`, `client`, and Closing Agent (`agent.full_name`), including DB-generated `agency_commission` and `broker_commission`. |
| `GET /api/deals/{deal_id}` | Scoped by role (see Section 2.3) | — | Full Deal detail with DB-generated commissions. Returns `403` if outside caller's scope, `404` if missing. |
| `POST /api/deals` | Any active Agent (`agent_id` override only for `branch_manager`/`admin`) | `{"property_id": int, "client_id": int, "deal_date": "YYYY-MM-DD", "final_price": decimal, "agent_id"?: int}` | **Never accepts `agency_commission` or `broker_commission`.** If non-manager/non-admin supplies `agent_id != current_agent.agent_id`, return `403 Forbidden`. **Explicit Transaction:** `START TRANSACTION` -> verify target Closing Agent `is_active = 1` -> `SELECT property_id, status FROM property WHERE property_id = %s FOR UPDATE` -> `INSERT INTO deal (agent_id, client_id, property_id, deal_date, final_price)` (DB triggers verify `available`/`reserved` and atomically set `property.status = 'sold'`; `GENERATED ALWAYS AS (...) STORED` computes `agency_commission` 4.5% and `broker_commission` 0.5%) -> `SELECT` full inserted Deal row -> `COMMIT`. Returns `201 Created`. Maps `1062` (`uq_deal_property`) -> `409`, `1644` -> `409`, `3819` (`chk_deal_final_price`) -> `422`. |

*(Deals are finalized and irreversible per `DATABASE_SPEC.md` Section 1.3 and `GLOSSARY.md`; no `DELETE /api/deals/{id}` endpoint exists.)*

#### E. Clients (`/api/clients`)

| Method & Path | Auth / RBAC | Request / Query | Response & Behavior |
| --- | --- | --- | --- |
| `GET /api/clients` | Any active Agent | `q`, `phone` (normalized via E.164 before `WHERE`), `type`, `agent_id`, `team_id`, `limit`, `offset` | Returns brokerage-wide Client directory with `agent_name`, `team_id`, `team_name`, and `can_edit` boolean for the caller. |
| `GET /api/clients/{client_id}` | Any active Agent | — | Returns single Client with `can_edit` flag and recent Deals summary. |
| `POST /api/clients` | Any active Agent | `{"name": str, "phone": str, "email"?: str, "type": "end_user" \| "investor" \| "corporate", "agent_id"?: int}` | Normalizes `phone` to E.164 (`01...` -> `+201...`) before insert. Enforces `agent_id` RBAC (self for `broker`/`senior_broker`, own team for `team_lead`, any active Agent for `branch_manager`/`admin`). Maps `1062` (`uq_client_phone`) -> `409 Conflict`. Returns `201`. |
| `PUT /api/clients/{client_id}` | Owner Agent, own `team_lead`, `branch_manager`, `admin` | `{"name": str, "phone": str, "email"?: str, "type": ...}` | Normalizes `phone` to E.164 before update. Maps `1062` (`uq_client_phone`) -> `409 Conflict`. Returns `200`. |
| `PATCH /api/clients/{client_id}/reassign` | `team_lead` (same team), `branch_manager`, `admin` | `{"agent_id": int}` | Verifies target Agent `is_active = 1` (and in same team for `team_lead`). Updates `client.agent_id`. |

#### F. Sellers (`owner_developer`), Projects (`project`), Locations (`location`)

| Method & Path | Auth / RBAC | Request / Query | Response & Behavior |
| --- | --- | --- | --- |
| `GET /api/sellers` | Any active Agent | `owner_type` (`developer` \| `individual`), `q`, `limit`, `offset` | Returns `owner_id`, `name`, `owner_type`, parsed `contact_details` (`{phone, email, address?}`), `created_at`. |
| `POST /api/sellers` | `senior_broker`, `team_lead`, `branch_manager`, `admin` | `{"name": str, "owner_type": "developer" \| "individual", "contact_details": {"phone": str, "email": EmailStr, "address"?: str}}` | Normalizes `contact_details.phone` to E.164, validates email, serializes `contact_details` JSON into `owner_developer.contact_details`. Returns `201`. |
| `PUT /api/sellers/{owner_id}` | `senior_broker`, `team_lead`, `branch_manager`, `admin` | Same as `POST /api/sellers` | Updates Seller row with structured `contact_details` JSON. Returns `200`. |
| `GET /api/projects` | Any active Agent | `owner_id`, `q`, `limit`, `offset` | Returns `project_id`, `owner_id`, `owner_name`, `name`, `created_at`. |
| `POST /api/projects` | `senior_broker`, `team_lead`, `branch_manager`, `admin` | `{"owner_id": int, "name": str}` | Inserts into `project`; maps `1062` (`uq_project_owner_name`) -> `409`, `1452` -> `400`. Returns `201`. |
| `PUT /api/projects/{project_id}` | `senior_broker`, `team_lead`, `branch_manager`, `admin` | `{"owner_id": int, "name": str}` | If Primary Properties reference this `project_id` and `owner_id` changes, rejects with `409 Conflict` (or updates atomically within transaction only if no Properties conflict) to preserve `trg_property_before_update` invariant. |
| `GET /api/locations` | Any active Agent | `city`, `q`, `limit`, `offset` | Returns `location_id`, `city`, `area`, `created_at`. |
| `POST /api/locations` | `senior_broker`, `team_lead`, `branch_manager`, `admin` | `{"city": str, "area": str}` | Inserts into `location`; maps `1062` (`uq_location_city_area`) -> `409 Conflict`. Returns `201`. |
| `PUT /api/locations/{location_id}` | `senior_broker`, `team_lead`, `branch_manager`, `admin` | `{"city": str, "area": str}` | Updates `location`; maps `1062` -> `409 Conflict`. |

#### G. Organization (`branch`, `team`, `agent`) & Atomic Offboarding

**Serialization Rule:** All `agent` responses return `{agent_id, team_id, team_name, branch_id, branch_name, full_name, role, email, is_active, created_at}` and **strictly omit `password_hash` and `lead_team_id`**.

| Method & Path | Auth / RBAC | Request / Query | Response & Behavior |
| --- | --- | --- | --- |
| `GET /api/branches` | Any active Agent | — | Lists all Branches with team counts. |
| `POST /api/branches` / `PUT /api/branches/{branch_id}` | `branch_manager`, `admin` | `{"name": str, "city": str}` | Maps `1062` (`uq_branch_name_city`) -> `409 Conflict`. |
| `GET /api/teams` | Any active Agent | `branch_id` | Lists Teams with `branch_name`, `active_agent_count`, and current active `team_lead` (`agent_id`, `full_name`) if assigned. |
| `POST /api/teams` / `PUT /api/teams/{team_id}` | `branch_manager`, `admin` | `{"branch_id": int, "name": str}` | Maps `1062` (`uq_team_branch_name`) -> `409`, `1452` -> `400`. |
| `GET /api/agents` | Any active Agent | `is_active`, `team_id`, `branch_id`, `role`, `q` | Lists Agents (excluding `password_hash` and `lead_team_id`). |
| `POST /api/agents` | `branch_manager`, `admin` | `{"full_name": str, "role": str, "team_id": int \| null, "email": EmailStr, "password": str}` | `branch_manager` cannot assign `role` in `('branch_manager', 'admin')` (`403`). Hashes `password` with `bcrypt`. Maps `1062` (`uq_agent_email`, `uq_one_active_team_lead`) -> `409 Conflict`, `3819` (`chk_agent_team_required`, `chk_agent_role`) -> `422`. |
| `PUT /api/agents/{agent_id}` | `branch_manager`, `admin` | `{"full_name": str, "role": str, "team_id": int \| null, "email": EmailStr, "password"?: str}` | Cannot deactivate via `PUT` (must use `/offboard`). `branch_manager` cannot edit `branch_manager`/`admin` accounts or promote to those roles (`403`). Maps `1062` (`uq_agent_email`, `uq_one_active_team_lead`) -> `409`. |
| `GET /api/agents/{agent_id}/offboard-preview` | `branch_manager`, `admin` | — | Returns `{clients_count, non_sold_properties_count, sold_properties_count}` so the GUI can display an accurate impact summary before confirmation. |
| `POST /api/agents/{agent_id}/offboard` | `branch_manager`, `admin` | `{"target_agent_id": int}` | **Explicit Atomic Transaction:** `START TRANSACTION` -> lock source & target Agents (`FOR UPDATE`) -> verify source `is_active = 1`, target `is_active = 1`, `target_agent_id != agent_id` -> `UPDATE client SET agent_id = %s WHERE agent_id = %s` -> `UPDATE property SET agent_id = %s WHERE agent_id = %s AND status <> 'sold'` -> `UPDATE agent SET is_active = 0 WHERE agent_id = %s` (virtual `lead_team_id` automatically becomes `NULL`) -> `COMMIT`. Returns `200 {"offboarded_agent": AgentProfile, "reassigned_clients": int, "reassigned_non_sold_properties": int}`. |

---

## 4. GUI Specification (React + Tailwind SPA)

### 4.1 Global Shell, Login & Feedback Standards

- **Login Screen & Demo Hints:** Clean centered authentication card (`email`, `password`). Includes a **Demo Credentials** panel listing the 5 seeded demo roles (`admin`, `branch_manager`, `team_lead`, `senior_broker`, `broker`) with email, role badge, and a one-click **Fill** button (using `DemoPass123!`) for instant role switching during evaluation.
- **Navigation Shell:** Persistent left sidebar + top header displaying the signed-in Agent's `full_name`, `role` badge, `Team` / `Branch` context, and Sign Out button. Sidebar exposes the **6 core sections** (with Organization & Offboarding marked read-only/hidden for non-management roles as appropriate).
- **Conflict & Validation Banners:** Every API error (`400`, `403`, `409`, `422`) renders in a prominent, dismissible inline/top banner showing the human-readable `detail` message (e.g., duplicate client phone, duplicate active Team Lead, sold-property lock, primary owner mismatch) rather than raw technical errors or silent failures.

### 4.2 The 6 GUI Sections

1. **Dashboard:**
   - Top KPI cards: Available Properties, Reserved Properties, Sold Properties, Total Deal Volume (`EGP`), Total Agency Commission (`4.5%`), Total Broker Commission (`0.5%`), and Active Clients.
   - Inventory breakdown by City/Area and Category (`primary` vs `resale`).
   - Recent finalized Deals table and Closing Agent leaderboard (scoped per RBAC).
2. **Properties:**
   - Multi-criteria filter bar (`status`, `category`, `type`, `finishing_level`, `location`, `project`, min/max price & area, search text) and sortable Property ledger.
   - **Create / Edit Property Modal:**
     - **Primary Property Auto-Sync & Mandatory Delivery Date:** Switching `category` to `primary` marks `project_id` and `delivery_date` as mandatory (`*`). Selecting a `Project` automatically populates `owner_id` to that Project's Developer Seller (`project.owner_id`) and locks the Seller field to keep primary ownership consistent with `trg_property_before_insert`/`trg_property_before_update`. Switching `category` to `resale` clears the Project requirement and unlocks Seller selection (`developer` or `individual`).
     - **Sold-Property Status Lock:** Properties with `status = 'sold'` display a locked status badge (`Sold — Locked`), disable all edit and status-transition actions, and show an informational notice explaining that a future resale requires creating a new Property listing.
     - Non-sold Properties owned by the Agent (or Team for `team_lead`, or any for `branch_manager`/`admin`) provide one-click status transitions (`available` <-> `reserved` <-> `off_market`) and Reassign Agent controls (`team_lead`+).
3. **Deals:**
   - Finalized Deals ledger showing Deal Date, Property, Client, Closing Agent, Final Price, DB-stored Agency Commission (`4.5%`), and DB-stored Broker Commission (`0.5%`).
   - **Record Finalized Deal Modal:**
     - Property selector filtered to `available` and `reserved` Properties only.
     - Client selector across the full brokerage Client directory (enabling Cross-Agent Deals, displaying each Client's assigned Agent for clarity).
     - **Live 4.5% / 0.5% Commission Preview:** As `final_price` is entered, a highlighted summary box displays live previews of `Agency Commission (4.5%)`, `Broker Commission (0.5%)`, and `Total Commission (5.0%)`, clearly labeled *"Preview — calculated and stored authoritatively by MySQL on save"*. The frontend never submits commission fields in the `POST /api/deals` payload.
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
   - **Agents Directory:** Create/edit Agents with role selector (`branch_manager` restricted from `branch_manager`/`admin` roles), Team selector (disabled/optional only for `branch_manager`/`admin`, required otherwise), email, password/reset password, and active/inactive badge. Never displays `password_hash` or `lead_team_id`.
   - **Atomic Agent Offboarding Modal:** Selecting **Offboard Agent** on an active Agent fetches `/api/agents/{id}/offboard-preview`, displays the exact count of Clients and non-sold Properties to be transferred (noting sold Properties remain on historical record), requires picking an active **Target Agent**, and executes the atomic offboarding transaction on confirmation.

---

## 5. Database Setup & Seed Plan

### 5.1 `sql/schema.sql`

- Must contain the **exact verbatim SQL DDL and triggers** from `DATABASE_SPEC.md` Section 4 (`branch`, `team`, `agent`, `owner_developer`, `project`, `location`, `client`, `property`, `deal`, plus `trg_property_before_insert`, `trg_property_before_update`, `trg_deal_before_insert`, `trg_deal_after_insert` wrapped in `DELIMITER $$` ... `DELIMITER ;`).
- Do **not** embed `CREATE DATABASE` or `USE` inside `sql/schema.sql` so it stays 100% verbatim to `DATABASE_SPEC.md`; database creation and selection are handled by `db_init.py`.

### 5.2 `sql/seed.sql`

A realistic Egyptian real estate brokerage dataset (**NileCrest Realty**) satisfying every `CHECK` constraint, `UNIQUE` key, FK, generated column, and trigger:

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
   - 1 historical inactive `broker` (`is_active = 0`) with zero open Clients/non-sold Properties
   - All seeded active accounts use a valid `bcrypt` hash of `DemoPass123!`, and never write `lead_team_id`.
4. **Sellers (`owner_developer`, 6):**
   - 4 `developer` Sellers (e.g., `Emaar Misr`, `SODIC`, `Palm Hills Developments`, `Mountain View`)
   - 2 `individual` Sellers for Resale Properties
   - All with valid `contact_details` JSON `{"phone": "+201...", "email": "...", "address": "..."}`.
5. **Projects (5):**
   - Named developments linked to their respective `developer` Sellers (e.g., `Mivida`, `Marassi`, `Villette`, `Badya`, `iCity New Cairo`).
6. **Locations (6):**
   - `(Cairo, New Cairo - Fifth Settlement)`, `(Cairo, New Administrative Capital - R7)`, `(Cairo, Maadi - Degla)`, `(Giza, Sheikh Zayed - Beverly Hills)`, `(Giza, 6th of October - Palm Hills)`, `(Matrouh, North Coast - Sidi Abdelrahman)`.
7. **Clients (10):**
   - Mix of `end_user`, `investor`, and `corporate` with unique E.164 `+201...` phone numbers assigned across active Agents.
8. **Properties (14):**
   - Mix of `primary` (valid `project_id`, matching `project.owner_id`, non-null `delivery_date`) and `resale` (individual Seller, `project_id = NULL`).
   - Diverse `type` (`apartment`, `villa`, `townhouse`, `twin_house`, `duplex`, `penthouse`, `chalet`, `studio`, `commercial`) and `finishing_level` values.
   - Initial seeded statuses: `available`, `reserved`, and `off_market`; 4 of those Properties are then closed via `deal` inserts so `trg_deal_after_insert` transitions them to `sold`.
9. **Deals (4):**
   - Inserted after `property` without specifying `agency_commission` or `broker_commission` (computed by MySQL `GENERATED ALWAYS AS ... STORED`).
   - Includes at least one **Cross-Agent Deal** (`deal.agent_id <> property.agent_id` and/or `deal.agent_id <> client.agent_id`) to demonstrate Section 1.5 of `DATABASE_SPEC.md`.

### 5.3 Cross-Platform `db_init.py`, `run.py`, and `.env.example`

- **`db_init.py`:**
  - Pure Python script (no external `mysql` CLI subprocess dependency, ensuring identical behavior on Windows and Linux).
  - Connects using `PyMySQL` from `.env` (`DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME`).
  - Supports `--reset` (executes `DROP DATABASE IF EXISTS` + `CREATE DATABASE ... CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci`) or initializes cleanly when missing.
  - Implements a state-machine SQL parser that handles `DELIMITER $$` and `DELIMITER ;` directives, strips `--` line comments, and executes `CREATE TRIGGER ... BEGIN ... END` blocks as single statements.
  - Executes `sql/schema.sql` followed by `sql/seed.sql` inside clean commits and reports table row counts upon completion.
- **`run.py`:**
  - Single-command demo launcher (`python run.py`) for Windows and Linux.
  - Loads `.env`, verifies `frontend/dist/index.html` exists (exiting with build instructions if missing), optionally runs `db_init.py` when passed `--init-db`, checks DB connectivity, and starts `uvicorn backend.app.main:app --host <APP_HOST> --port <APP_PORT>`.
- **`.env.example`:**
  ```dotenv
  DB_HOST=127.0.0.1
  DB_PORT=3306
  DB_USER=root
  DB_PASSWORD=change_me
  DB_NAME=real_estate_brokerage
  JWT_SECRET=replace-with-long-random-secret
  JWT_ALGORITHM=HS256
  JWT_EXPIRE_MINUTES=480
  APP_HOST=127.0.0.1
  APP_PORT=8000
  ```
