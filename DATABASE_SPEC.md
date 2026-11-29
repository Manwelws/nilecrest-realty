# Database Specification: Real Estate Brokerage Management System

> **Target Engine:** Microsoft SQL Server `2019+` (`15.x`) / `2022+` (`16.x`) (required for `*_UTF8` collations, `ISJSON()`, `PERSISTED` computed columns, filtered unique indexes, enforced `CHECK` constraints, and `THROW`)
> **Storage & Collation:** SQL Server Database Engine (`dbo` schema, clustered B-Tree primary keys), `Latin1_General_100_CI_AS_SC_UTF8` (case-insensitive, accent-sensitive, supplementary characters, UTF-8) with `NVARCHAR` for full Unicode support
> **Status:** Locked v1.0 (SQL Server T-SQL) — Coding agents must adhere strictly to this schema and must not alter constraints, column types, or enum domains without explicit human approval.

---

## 1. Locked Architectural Decisions

1. **Primary Keys:** `INT IDENTITY(1,1)` on all tables. Monotonically increasing 4-byte clustered primary keys prevent B-Tree page-split fragmentation and keep nonclustered index row locators compact.
2. **Referential Integrity:** All foreign keys use `ON DELETE NO ACTION ON UPDATE NO ACTION` (preventing accidental cascades and multiple cascade path errors). Do not hard-delete `agent` records; offboard agents by reassigning their `client` and non-sold `property` rows and setting `agent.is_active = 0`.
3. **Deal Semantics (`1:1` Property Sale):** `deal` records finalized sales only. `deal.property_id` is strictly `UNIQUE`. Cancelled negotiations are handled by reverting `property.status` from `'reserved'` to `'available'` rather than deleting deals. Future resales of the same physical unit are recorded as a new `property` listing row.
4. **Commissions (Database-Enforced):** `deal.agency_commission` (`4.5%`) and `deal.broker_commission` (`0.5%`) are `AS CAST(ROUND(final_price * ..., 2) AS DECIMAL(14, 2)) PERSISTED` computed columns calculated from `deal.final_price` (total `5%`). Application code must never supply values for these columns on `INSERT` or `UPDATE`.
5. **Cross-Agent Deals:** Allowed. `deal.agent_id` (closing broker) is not required to match `property.agent_id` or `client.agent_id`.
6. **Single Active Team Lead (Native Filtered Unique Index):** Enforced directly via `CREATE UNIQUE NONCLUSTERED INDEX uq_one_active_team_lead ON dbo.agent (team_id) WHERE role = 'team_lead' AND is_active = 1 AND team_id IS NOT NULL;`. SQL Server natively supports filtered unique indexes, so no auxiliary column is needed.
7. **Primary Unit Ownership Consistency:** Enforced via a set-based `AFTER INSERT, UPDATE` trigger (`dbo.trg_property_primary_owner`) on `dbo.property` ensuring that for `category = 'primary'`, `property.owner_id` equals `project.owner_id`.
8. **Property Status & Timestamp Sync:** Enforced via set-based `AFTER` triggers:
   - `dbo.trg_deal_after_insert` (`AFTER INSERT` on `dbo.deal`) verifies with `WITH (UPDLOCK, HOLDLOCK)` that every inserted deal targets a property with `status IN ('available', 'reserved')` (throwing `50002` otherwise) and atomically sets `property.status = 'sold'`.
   - `dbo.trg_property_last_updated` (`AFTER UPDATE` on `dbo.property`) refreshes `property.last_updated = SYSUTCDATETIME()` (because T-SQL maintains row update timestamps via `AFTER UPDATE` triggers rather than column-level `ON UPDATE` clauses).
9. **Categorical Domains & Unicode Text:** Categorical enums are implemented as `VARCHAR` + `CHECK` constraints for clean migrations. User-facing text columns (`name`, `city`, `area`, `full_name`, `email`, `[view]`) use `NVARCHAR` for full Unicode support (Arabic and English). JSON in `owner_developer.contact_details` is stored as `NVARCHAR(MAX)` with `CHECK (ISJSON(contact_details) = 1)`.
10. **Money, Measurements & Temporal Types:** `DECIMAL(14, 2)` for currency fields (`price`, `final_price`, commissions), `DECIMAL(10, 2)` for `area_sqm`, `DATE` for calendar dates, and `DATETIME2` defaulting to `SYSUTCDATETIME()` for UTC timestamps (never use T-SQL `TIMESTAMP`, which is a binary `ROWVERSION` counter). Floating-point types (`FLOAT`/`REAL`) are forbidden.
11. **Operational Extensions Beyond Base ER:** The following columns are intentionally added to support production operations while keeping every base ER entity, attribute, and relationship intact: `created_at` (all tables), `agent.is_active` (`BIT`), `agent.password_hash`, and `owner_developer.owner_type`. (Single active team lead is enforced directly via filtered unique index `uq_one_active_team_lead`.)

---

## 2. Entity & Relationship Summary

| Parent (`1`) | Relationship | Child (`N` or `1`) | Cardinality | Foreign Key & Nullability |
| --- | --- | --- | --- | --- |
| `branch` | `has` | `team` | 1:N | `team.branch_id` (`NOT NULL`) |
| `team` | `includes` | `agent` | 1:N | `agent.team_id` (`NULL` allowed only for `branch_manager` / `admin`) |
| `agent` | `manages` | `client` | 1:N | `client.agent_id` (`NOT NULL`) |
| `agent` | `manages` | `property` | 1:N | `property.agent_id` (`NOT NULL`) |
| `agent` | `closes` | `deal` | 1:N | `deal.agent_id` (`NOT NULL`) |
| `client` | `signs` | `deal` | 1:N | `deal.client_id` (`NOT NULL`) |
| `property` | `sold in` | `deal` | 1:1 | `deal.property_id` (`NOT NULL`, `UNIQUE`) |
| `owner_developer` | `develops` | `project` | 1:N | `project.owner_id` (`NOT NULL`) |
| `owner_developer` | `owns` | `property` | 1:N | `property.owner_id` (`NOT NULL`) |
| `project` | `contains` | `property` | 1:N | `property.project_id` (`NOT NULL` if `primary`, else `NULL` allowed) |
| `location` | `locates` | `property` | 1:N | `property.location_id` (`NOT NULL`) |

---

## 3. Allowed Domain Values (`CHECK` Constraints)

| Table.Column | Allowed Values | Notes |
| --- | --- | --- |
| `agent.role` | `'broker'`, `'senior_broker'`, `'team_lead'`, `'branch_manager'`, `'admin'` | Only 1 active `'team_lead'` per `team_id` (`uq_one_active_team_lead`) |
| `agent.is_active` | `0`, `1` | Enforced natively by `BIT NOT NULL` (`1` = active, `0` = offboarded) |
| `owner_developer.owner_type` | `'developer'`, `'individual'` | Distinguishes real estate developers from individual resale owners |
| `client.type` | `'end_user'`, `'investor'`, `'corporate'` | Buyer profile classification |
| `property.category` | `'primary'`, `'resale'` | `'primary'` requires non-null `project_id` and `delivery_date` |
| `property.type` | `'apartment'`, `'villa'`, `'townhouse'`, `'twin_house'`, `'duplex'`, `'penthouse'`, `'chalet'`, `'studio'`, `'commercial'` | Standard brokerage unit types |
| `property.finishing_level` | `'core_and_shell'`, `'semi_finished'`, `'fully_finished'`, `'furnished'` | Standard finishing tiers |
| `property.status` | `'available'`, `'reserved'`, `'sold'`, `'off_market'` | Auto-transitions to `'sold'` on `deal` insert |

**`owner_developer.contact_details` JSON contract (validated via `ISJSON(contact_details) = 1`):**

```json
{
  "phone": "+201000000000",
  "email": "sales@developer.com",
  "address": "Optional office address"
}
```

---

## 4. Authoritative SQL Server T-SQL DDL (`schema.sql`)

```sql
-- ============================================================================
-- Real Estate Brokerage Management Database
-- Target: Microsoft SQL Server 2019+ / 2022+ (T-SQL)
-- Recommended DB Collation: Latin1_General_100_CI_AS_SC_UTF8
-- ============================================================================

SET ANSI_NULLS ON;
SET QUOTED_IDENTIFIER ON;
SET ANSI_PADDING ON;
SET ANSI_WARNINGS ON;
SET CONCAT_NULL_YIELDS_NULL ON;
SET ARITHABORT ON;
SET NUMERIC_ROUNDABORT OFF;
GO

-- 1. BRANCH
CREATE TABLE dbo.branch (
    branch_id   INT             IDENTITY(1,1) NOT NULL,
    name        NVARCHAR(120)   NOT NULL,
    city        NVARCHAR(100)   NOT NULL,
    created_at  DATETIME2       NOT NULL CONSTRAINT df_branch_created_at DEFAULT SYSUTCDATETIME(),
    CONSTRAINT pk_branch PRIMARY KEY CLUSTERED (branch_id),
    CONSTRAINT uq_branch_name_city UNIQUE NONCLUSTERED (name, city)
);
GO

-- 2. TEAM
CREATE TABLE dbo.team (
    team_id     INT             IDENTITY(1,1) NOT NULL,
    branch_id   INT             NOT NULL,
    name        NVARCHAR(120)   NOT NULL,
    created_at  DATETIME2       NOT NULL CONSTRAINT df_team_created_at DEFAULT SYSUTCDATETIME(),
    CONSTRAINT pk_team PRIMARY KEY CLUSTERED (team_id),
    CONSTRAINT uq_team_branch_name UNIQUE NONCLUSTERED (branch_id, name),
    CONSTRAINT fk_team_branch
        FOREIGN KEY (branch_id) REFERENCES dbo.branch (branch_id)
        ON DELETE NO ACTION ON UPDATE NO ACTION
);
GO

-- 3. AGENT
CREATE TABLE dbo.agent (
    agent_id      INT             IDENTITY(1,1) NOT NULL,
    team_id       INT             NULL,
    full_name     NVARCHAR(150)   NOT NULL,
    role          VARCHAR(30)     NOT NULL,
    email         NVARCHAR(255)   NOT NULL,
    password_hash VARCHAR(255)    NULL,
    is_active     BIT             NOT NULL CONSTRAINT df_agent_is_active DEFAULT 1,
    created_at    DATETIME2       NOT NULL CONSTRAINT df_agent_created_at DEFAULT SYSUTCDATETIME(),
    CONSTRAINT pk_agent PRIMARY KEY CLUSTERED (agent_id),
    CONSTRAINT uq_agent_email UNIQUE NONCLUSTERED (email),
    CONSTRAINT fk_agent_team
        FOREIGN KEY (team_id) REFERENCES dbo.team (team_id)
        ON DELETE NO ACTION ON UPDATE NO ACTION,
    CONSTRAINT chk_agent_role
        CHECK (role IN ('broker', 'senior_broker', 'team_lead', 'branch_manager', 'admin')),
    CONSTRAINT chk_agent_team_required
        CHECK (role IN ('branch_manager', 'admin') OR team_id IS NOT NULL)
);
GO

-- Native filtered unique index: max 1 active team_lead per team
CREATE UNIQUE NONCLUSTERED INDEX uq_one_active_team_lead
    ON dbo.agent (team_id)
    WHERE role = 'team_lead' AND is_active = 1 AND team_id IS NOT NULL;
GO

CREATE NONCLUSTERED INDEX idx_agent_team_active
    ON dbo.agent (team_id, is_active);
GO

-- 4. OWNER_DEVELOPER
CREATE TABLE dbo.owner_developer (
    owner_id        INT             IDENTITY(1,1) NOT NULL,
    name            NVARCHAR(180)   NOT NULL,
    owner_type      VARCHAR(20)     NOT NULL CONSTRAINT df_owner_type DEFAULT 'developer',
    contact_details NVARCHAR(MAX)   NOT NULL,
    created_at      DATETIME2       NOT NULL CONSTRAINT df_owner_created_at DEFAULT SYSUTCDATETIME(),
    CONSTRAINT pk_owner_developer PRIMARY KEY CLUSTERED (owner_id),
    CONSTRAINT chk_owner_type
        CHECK (owner_type IN ('developer', 'individual')),
    CONSTRAINT chk_owner_contact_details_json
        CHECK (ISJSON(contact_details) = 1)
);
GO

CREATE NONCLUSTERED INDEX idx_owner_type
    ON dbo.owner_developer (owner_type);
GO

-- 5. PROJECT
CREATE TABLE dbo.project (
    project_id  INT             IDENTITY(1,1) NOT NULL,
    owner_id    INT             NOT NULL,
    name        NVARCHAR(180)   NOT NULL,
    created_at  DATETIME2       NOT NULL CONSTRAINT df_project_created_at DEFAULT SYSUTCDATETIME(),
    CONSTRAINT pk_project PRIMARY KEY CLUSTERED (project_id),
    CONSTRAINT uq_project_owner_name UNIQUE NONCLUSTERED (owner_id, name),
    CONSTRAINT fk_project_owner
        FOREIGN KEY (owner_id) REFERENCES dbo.owner_developer (owner_id)
        ON DELETE NO ACTION ON UPDATE NO ACTION
);
GO

-- 6. LOCATION
CREATE TABLE dbo.location (
    location_id INT             IDENTITY(1,1) NOT NULL,
    city        NVARCHAR(100)   NOT NULL,
    area        NVARCHAR(120)   NOT NULL,
    created_at  DATETIME2       NOT NULL CONSTRAINT df_location_created_at DEFAULT SYSUTCDATETIME(),
    CONSTRAINT pk_location PRIMARY KEY CLUSTERED (location_id),
    -- Case-insensitive uniqueness guaranteed by CI database collation
    CONSTRAINT uq_location_city_area UNIQUE NONCLUSTERED (city, area)
);
GO

-- 7. CLIENT
CREATE TABLE dbo.client (
    client_id   INT             IDENTITY(1,1) NOT NULL,
    agent_id    INT             NOT NULL,
    name        NVARCHAR(150)   NOT NULL,
    phone       VARCHAR(30)     NOT NULL,
    email       NVARCHAR(255)   NULL,
    type        VARCHAR(30)     NOT NULL,
    created_at  DATETIME2       NOT NULL CONSTRAINT df_client_created_at DEFAULT SYSUTCDATETIME(),
    CONSTRAINT pk_client PRIMARY KEY CLUSTERED (client_id),
    CONSTRAINT uq_client_phone UNIQUE NONCLUSTERED (phone),
    CONSTRAINT fk_client_agent
        FOREIGN KEY (agent_id) REFERENCES dbo.agent (agent_id)
        ON DELETE NO ACTION ON UPDATE NO ACTION,
    CONSTRAINT chk_client_type
        CHECK (type IN ('end_user', 'investor', 'corporate'))
);
GO

CREATE NONCLUSTERED INDEX idx_client_agent
    ON dbo.client (agent_id);
GO

-- 8. PROPERTY
CREATE TABLE dbo.property (
    property_id     INT             IDENTITY(1,1) NOT NULL,
    agent_id        INT             NOT NULL,
    owner_id        INT             NOT NULL,
    project_id      INT             NULL,
    location_id     INT             NOT NULL,
    type            VARCHAR(30)     NOT NULL,
    category        VARCHAR(20)     NOT NULL,
    area_sqm        DECIMAL(10, 2)  NOT NULL,
    price           DECIMAL(14, 2)  NOT NULL,
    [view]          NVARCHAR(100)   NULL,
    finishing_level VARCHAR(30)     NOT NULL,
    status          VARCHAR(20)     NOT NULL CONSTRAINT df_property_status DEFAULT 'available',
    delivery_date   DATE            NULL,
    last_updated    DATETIME2       NOT NULL CONSTRAINT df_property_last_updated DEFAULT SYSUTCDATETIME(),
    created_at      DATETIME2       NOT NULL CONSTRAINT df_property_created_at DEFAULT SYSUTCDATETIME(),
    CONSTRAINT pk_property PRIMARY KEY CLUSTERED (property_id),
    CONSTRAINT fk_property_agent
        FOREIGN KEY (agent_id) REFERENCES dbo.agent (agent_id)
        ON DELETE NO ACTION ON UPDATE NO ACTION,
    CONSTRAINT fk_property_owner
        FOREIGN KEY (owner_id) REFERENCES dbo.owner_developer (owner_id)
        ON DELETE NO ACTION ON UPDATE NO ACTION,
    CONSTRAINT fk_property_project
        FOREIGN KEY (project_id) REFERENCES dbo.project (project_id)
        ON DELETE NO ACTION ON UPDATE NO ACTION,
    CONSTRAINT fk_property_location
        FOREIGN KEY (location_id) REFERENCES dbo.location (location_id)
        ON DELETE NO ACTION ON UPDATE NO ACTION,
    CONSTRAINT chk_property_type
        CHECK (type IN (
            'apartment', 'villa', 'townhouse', 'twin_house',
            'duplex', 'penthouse', 'chalet', 'studio', 'commercial'
        )),
    CONSTRAINT chk_property_category
        CHECK (category IN ('primary', 'resale')),
    CONSTRAINT chk_property_finishing
        CHECK (finishing_level IN ('core_and_shell', 'semi_finished', 'fully_finished', 'furnished')),
    CONSTRAINT chk_property_status
        CHECK (status IN ('available', 'reserved', 'sold', 'off_market')),
    CONSTRAINT chk_property_positive_metrics
        CHECK (area_sqm > 0 AND price > 0),
    CONSTRAINT chk_primary_requires_project_and_delivery
        CHECK (category <> 'primary' OR (project_id IS NOT NULL AND delivery_date IS NOT NULL))
);
GO

CREATE NONCLUSTERED INDEX idx_property_agent
    ON dbo.property (agent_id);
GO

CREATE NONCLUSTERED INDEX idx_property_owner
    ON dbo.property (owner_id);
GO

CREATE NONCLUSTERED INDEX idx_property_project
    ON dbo.property (project_id);
GO

CREATE NONCLUSTERED INDEX idx_property_location_status
    ON dbo.property (location_id, status);
GO

CREATE NONCLUSTERED INDEX idx_property_filter
    ON dbo.property (status, category, type, price);
GO

-- 9. DEAL
CREATE TABLE dbo.deal (
    deal_id           INT             IDENTITY(1,1) NOT NULL,
    agent_id          INT             NOT NULL,
    client_id         INT             NOT NULL,
    property_id       INT             NOT NULL,
    deal_date         DATE            NOT NULL,
    final_price       DECIMAL(14, 2)  NOT NULL,
    agency_commission AS CAST(ROUND(final_price * 0.045, 2) AS DECIMAL(14, 2)) PERSISTED,
    broker_commission AS CAST(ROUND(final_price * 0.005, 2) AS DECIMAL(14, 2)) PERSISTED,
    created_at        DATETIME2       NOT NULL CONSTRAINT df_deal_created_at DEFAULT SYSUTCDATETIME(),
    CONSTRAINT pk_deal PRIMARY KEY CLUSTERED (deal_id),
    CONSTRAINT uq_deal_property UNIQUE NONCLUSTERED (property_id),
    CONSTRAINT fk_deal_agent
        FOREIGN KEY (agent_id) REFERENCES dbo.agent (agent_id)
        ON DELETE NO ACTION ON UPDATE NO ACTION,
    CONSTRAINT fk_deal_client
        FOREIGN KEY (client_id) REFERENCES dbo.client (client_id)
        ON DELETE NO ACTION ON UPDATE NO ACTION,
    CONSTRAINT fk_deal_property
        FOREIGN KEY (property_id) REFERENCES dbo.property (property_id)
        ON DELETE NO ACTION ON UPDATE NO ACTION,
    CONSTRAINT chk_deal_final_price
        CHECK (final_price > 0)
);
GO

CREATE NONCLUSTERED INDEX idx_deal_agent_date
    ON dbo.deal (agent_id, deal_date);
GO

CREATE NONCLUSTERED INDEX idx_deal_client
    ON dbo.deal (client_id);
GO

-- ============================================================================
-- TRIGGERS (Set-based T-SQL: Cross-table integrity & status synchronization)
-- Note: Each CREATE TRIGGER must be the first statement in its batch (GO).
--       Split on standalone GO lines when executing via pyodbc/db_init.py.
-- ============================================================================

-- Enforce: Primary property owner_id must match its project's owner_id
CREATE TRIGGER dbo.trg_property_primary_owner
ON dbo.property
AFTER INSERT, UPDATE
AS
BEGIN
    SET NOCOUNT ON;

    IF NOT EXISTS (SELECT 1 FROM inserted)
        RETURN;

    IF NOT (UPDATE(category) OR UPDATE(project_id) OR UPDATE(owner_id))
        RETURN;

    IF EXISTS (
        SELECT 1
        FROM inserted AS i
        LEFT JOIN dbo.project AS p
            ON p.project_id = i.project_id
        WHERE i.category = 'primary'
          AND (p.owner_id IS NULL OR p.owner_id <> i.owner_id)
    )
    BEGIN
        THROW 50001, 'Primary property owner_id must match project.owner_id.', 1;
    END;
END;
GO

-- Sync: Automatically refresh property.last_updated on UPDATE
CREATE TRIGGER dbo.trg_property_last_updated
ON dbo.property
AFTER UPDATE
AS
BEGIN
    SET NOCOUNT ON;

    IF NOT EXISTS (SELECT 1 FROM inserted)
        RETURN;

    IF TRIGGER_NESTLEVEL(@@PROCID) > 1
        RETURN;

    UPDATE p
    SET p.last_updated = SYSUTCDATETIME()
    FROM dbo.property AS p
    INNER JOIN inserted AS i
        ON p.property_id = i.property_id;
END;
GO

-- Enforce & Sync: Deal requires available/reserved property and marks it sold
CREATE TRIGGER dbo.trg_deal_after_insert
ON dbo.deal
AFTER INSERT
AS
BEGIN
    SET NOCOUNT ON;

    IF NOT EXISTS (SELECT 1 FROM inserted)
        RETURN;

    IF EXISTS (
        SELECT 1
        FROM inserted AS i
        INNER JOIN dbo.property AS p WITH (UPDLOCK, HOLDLOCK)
            ON p.property_id = i.property_id
        WHERE p.status NOT IN ('available', 'reserved')
    )
    BEGIN
        THROW 50002, 'Cannot create deal: property status must be available or reserved.', 1;
    END;

    UPDATE p
    SET p.status = 'sold'
    FROM dbo.property AS p
    INNER JOIN inserted AS i
        ON p.property_id = i.property_id;
END;
GO
```

---

## 5. Coding Agent Implementation Rules

When generating backend queries, API routes, seed scripts, or tests against this database, agents **MUST** follow these rules:

* **Do NOT write to computed or trigger-managed columns:** Never include `deal.agency_commission` or `deal.broker_commission` in `INSERT` or `UPDATE` statements. Do not set `property.last_updated` manually on `UPDATE` (`trg_property_last_updated` maintains it automatically).
* **Do NOT expose `agent.password_hash`:** Exclude `password_hash` from all `SELECT` projections returned by API endpoints and from all serialization schemas.
* **Bracket reserved identifier `[view]`:** In T-SQL, `VIEW` is a reserved keyword. Always reference `property.[view]` with square brackets in `SELECT`, `INSERT`, and `UPDATE` statements.
* **Retrieving generated `IDENTITY` IDs on tables with triggers:** Because `dbo.property` and `dbo.deal` have enabled `AFTER` triggers, SQL Server forbids bare `INSERT ... OUTPUT INSERTED.*` (error `334`). Use `SELECT CAST(SCOPE_IDENTITY() AS INT)` (or `OUTPUT INSERTED.<pk> INTO @tbl`) immediately after `INSERT` in the same scope, then `SELECT` the persisted row.
* **Wrap deal creation and offboarding in explicit transactions with locking hints:** Open `pyodbc` connections with `autocommit=False` and execute `SET XACT_ABORT ON; SET ANSI_NULLS ON; SET QUOTED_IDENTIFIER ON;` on connection setup (plus `ARITHABORT ON` and `NUMERIC_ROUNDABORT OFF` if running via legacy CLI clients). Manage transaction boundaries strictly via DB-API `conn.commit()` / `conn.rollback()`—do **not** mix raw `BEGIN TRANSACTION` / `COMMIT TRANSACTION` SQL strings inside `autocommit=False` (because `autocommit=False` starts an implicit transaction and raw `COMMIT TRANSACTION` only decrements `@@TRANCOUNT` instead of committing). Reserve `BEGIN TRANSACTION` / `COMMIT TRANSACTION` / `ROLLBACK TRANSACTION` for standalone T-SQL scripts. Inside transactions, use `WITH (UPDLOCK, HOLDLOCK)` on row lookups:
  ```sql
  SELECT property_id, status
  FROM dbo.property WITH (UPDLOCK, HOLDLOCK)
  WHERE property_id = ?;
  ```
* **Map SQL Server error numbers to clean HTTP status codes:**
  * `2627` (Unique constraint / PK violation — e.g., `uq_client_phone`, `uq_agent_email`, `uq_deal_property`, `uq_branch_name_city`, `uq_team_branch_name`, `uq_project_owner_name`, `uq_location_city_area`) → `409 Conflict`
  * `2601` (Unique index violation — specifically raised by filtered unique index `uq_one_active_team_lead`) → `409 Conflict`
  * `547` (`FOREIGN KEY`, `REFERENCE`, or `CHECK` constraint conflict — inspect the error message for `chk_*` vs `REFERENCE` vs `FOREIGN KEY`):
    * `CHECK` constraint (`chk_*`) → `422 Unprocessable Entity`
    * `REFERENCE` constraint (parent `DELETE`/`UPDATE` blocked by `NO ACTION`) → `409 Conflict`
    * `FOREIGN KEY` constraint (missing parent target on child `INSERT`/`UPDATE`) → `400 Bad Request`
  * `50001` (`THROW` in `trg_property_primary_owner`: primary property `owner_id` mismatch) → `422 Unprocessable Entity`
  * `50002` (`THROW` in `trg_deal_after_insert`: property status is not `'available'` or `'reserved'`) → `409 Conflict`
* **Normalize `client.phone` before write:** Always normalize phone numbers to E.164 format (e.g., `+2010xxxxxxxx`) in the service layer before inserting or querying so `uq_client_phone` cannot be bypassed by formatting differences (`010...` vs `+2010...`).
* **Offboarding workflow:** Implement agent deactivation as a single transaction: lock source and target `dbo.agent` rows with `WITH (UPDLOCK, HOLDLOCK)`, reassign all `dbo.client` and non-sold `dbo.property` rows to the target active `agent_id`, then `UPDATE dbo.agent SET is_active = 0 WHERE agent_id = ?` (which automatically removes the agent from `uq_one_active_team_lead` if they were a `team_lead`).
* **Driver & ORM compatibility note:** The backend uses pure parameterized raw SQL (`pyodbc` with `ODBC Driver 18 for SQL Server` and `?` placeholders). If any external tool or ORM (such as Prisma, SQLAlchemy, TypeORM, or Drizzle) is used for migrations, use raw T-SQL migration scripts for `CHECK` constraints, `PERSISTED` computed columns, filtered unique indexes, and `TRIGGER` definitions rather than relying on ORM auto-differs.
