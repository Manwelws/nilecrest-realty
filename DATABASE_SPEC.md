# Database Specification: Real Estate Brokerage Management System

> **Target Engine:** MySQL `8.0.16+` (required for enforced `CHECK` constraints, `JSON`, and indexed `VIRTUAL`/`STORED` generated columns)
> **Storage Engine & Collation:** `InnoDB`, `utf8mb4`, `utf8mb4_0900_ai_ci` (case-insensitive)
> **Status:** Locked v1.0 — Coding agents must adhere strictly to this schema and must not alter constraints, column types, or enum domains without explicit human approval.

---

## 1. Locked Architectural Decisions

1. **Primary Keys:** `BIGINT UNSIGNED NOT NULL AUTO_INCREMENT` on all tables to prevent InnoDB clustered-index fragmentation.
2. **Referential Integrity:** All foreign keys use `ON DELETE RESTRICT ON UPDATE RESTRICT`. Do not hard-delete `agent` records; offboard agents by reassigning their `client` and `property` rows and setting `agent.is_active = 0`. *(Note: `RESTRICT` is also mandatory in MySQL 8.0 when FK columns participate in `CHECK` constraints or generated columns.)*
3. **Deal Semantics (`1:1` Property Sale):** `deal` records finalized sales only. `deal.property_id` is strictly `UNIQUE`. Cancelled negotiations are handled by reverting `property.status` from `'reserved'` to `'available'` rather than deleting deals. Future resales of the same physical unit are recorded as a new `property` listing row.
4. **Commissions (Database-Enforced):** `deal.agency_commission` (`4.5%`) and `deal.broker_commission` (`0.5%`) are `GENERATED ALWAYS AS (...) STORED` columns calculated from `deal.final_price` (total `5%`). Application code must never supply values for these columns on `INSERT` or `UPDATE`.
5. **Cross-Agent Deals:** Allowed. `deal.agent_id` (closing broker) is not required to match `property.agent_id` or `client.agent_id`.
6. **Single Active Team Lead:** Enforced via a MySQL `VIRTUAL` generated column (`agent.lead_team_id`) with a `UNIQUE` index, since MySQL does not support partial unique indexes (`WHERE ...`).
7. **Primary Unit Ownership Consistency:** Enforced via triggers (`BEFORE INSERT` and `BEFORE UPDATE` on `property`) ensuring that for `category = 'primary'`, `property.owner_id` equals `project.owner_id`.
8. **Property Status Sync:** Enforced via triggers on `deal`: `BEFORE INSERT` blocks deals if the property is already `'sold'` or `'off_market'`; `AFTER INSERT` atomically updates `property.status = 'sold'`.
9. **Categorical Domains:** Implemented as `VARCHAR` + `CHECK` constraints (not MySQL `ENUM`) for clean migrations.
10. **Money & Measurements:** `DECIMAL(14, 2)` for currency fields (`price`, `final_price`, commissions) and `DECIMAL(10, 2)` for `area_sqm`. Floating-point types (`FLOAT`/`DOUBLE`) are forbidden.
11. **Operational Extensions Beyond Base ER:** The following columns are intentionally added to support production operations while keeping every base ER entity, attribute, and relationship intact: `created_at` (all tables), `agent.is_active`, `agent.password_hash`, `agent.lead_team_id` (virtual), and `owner_developer.owner_type`.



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
| `location` | `locates` | `property` | 1:N | `property.location_id` (`NOT NULL`)

 |

---

## 3. Allowed Domain Values (`CHECK` Constraints)

| Table.Column | Allowed Values | Notes |
| --- | --- | --- |
| `agent.role` | `'broker'`, `'senior_broker'`, `'team_lead'`, `'branch_manager'`, `'admin'` | Only 1 active `'team_lead'` per `team_id` |
| `owner_developer.owner_type` | `'developer'`, `'individual'` | Distinguishes real estate developers from individual resale owners |
| `client.type` | `'end_user'`, `'investor'`, `'corporate'` | Buyer profile classification |
| `property.category` | `'primary'`, `'resale'` | `'primary'` requires non-null `project_id` and `delivery_date`

 |
| `property.type` | `'apartment'`, `'villa'`, `'townhouse'`, `'twin_house'`, `'duplex'`, `'penthouse'`, `'chalet'`, `'studio'`, `'commercial'` | Standard brokerage unit types |
| `property.finishing_level` | `'core_and_shell'`, `'semi_finished'`, `'fully_finished'`, `'furnished'` | Standard finishing tiers |
| `property.status` | `'available'`, `'reserved'`, `'sold'`, `'off_market'` | Auto-transitions to `'sold'` on `deal` insert |

**`owner_developer.contact_details` JSON contract:**

```json
{
  "phone": "+201000000000",
  "email": "sales@developer.com",
  "address": "Optional office address"
}

```

---

## 4. Authoritative MySQL 8.0+ DDL (`schema.sql`)

```sql
-- ============================================================================
-- Real Estate Brokerage Management Database
-- Target: MySQL 8.0.16+ (InnoDB / utf8mb4_0900_ai_ci)
-- ============================================================================

SET NAMES utf8mb4;
SET time_zone = '+00:00';

-- 1. BRANCH
CREATE TABLE branch (
    branch_id   BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    name        VARCHAR(120)    NOT NULL,
    city        VARCHAR(100)    NOT NULL,
    created_at  TIMESTAMP       NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (branch_id),
    UNIQUE KEY uq_branch_name_city (name, city)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- 2. TEAM
CREATE TABLE team (
    team_id     BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    branch_id   BIGINT UNSIGNED NOT NULL,
    name        VARCHAR(120)    NOT NULL,
    created_at  TIMESTAMP       NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (team_id),
    UNIQUE KEY uq_team_branch_name (branch_id, name),
    CONSTRAINT fk_team_branch
        FOREIGN KEY (branch_id) REFERENCES branch (branch_id)
        ON DELETE RESTRICT ON UPDATE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- 3. AGENT
CREATE TABLE agent (
    agent_id      BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    team_id       BIGINT UNSIGNED NULL,
    full_name     VARCHAR(150)    NOT NULL,
    role          VARCHAR(30)     NOT NULL,
    email         VARCHAR(255)    NOT NULL,
    password_hash VARCHAR(255)    NULL,
    is_active     TINYINT(1)      NOT NULL DEFAULT 1,
    -- MySQL workaround for partial unique index: max 1 active team_lead per team
    lead_team_id  BIGINT UNSIGNED GENERATED ALWAYS AS (
                      IF(role = 'team_lead' AND is_active = 1, team_id, NULL)
                  ) VIRTUAL,
    created_at    TIMESTAMP       NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (agent_id),
    UNIQUE KEY uq_agent_email (email),
    UNIQUE KEY uq_one_active_team_lead (lead_team_id),
    KEY idx_agent_team_active (team_id, is_active),
    CONSTRAINT fk_agent_team
        FOREIGN KEY (team_id) REFERENCES team (team_id)
        ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT chk_agent_role
        CHECK (role IN ('broker', 'senior_broker', 'team_lead', 'branch_manager', 'admin')),
    CONSTRAINT chk_agent_team_required
        CHECK (role IN ('branch_manager', 'admin') OR team_id IS NOT NULL),
    CONSTRAINT chk_agent_is_active
        CHECK (is_active IN (0, 1))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- 4. OWNER_DEVELOPER
CREATE TABLE owner_developer (
    owner_id        BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    name            VARCHAR(180)    NOT NULL,
    owner_type      VARCHAR(20)     NOT NULL DEFAULT 'developer',
    contact_details JSON            NOT NULL,
    created_at      TIMESTAMP       NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (owner_id),
    KEY idx_owner_type (owner_type),
    CONSTRAINT chk_owner_type
        CHECK (owner_type IN ('developer', 'individual'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- 5. PROJECT
CREATE TABLE project (
    project_id  BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    owner_id    BIGINT UNSIGNED NOT NULL,
    name        VARCHAR(180)    NOT NULL,
    created_at  TIMESTAMP       NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (project_id),
    UNIQUE KEY uq_project_owner_name (owner_id, name),
    CONSTRAINT fk_project_owner
        FOREIGN KEY (owner_id) REFERENCES owner_developer (owner_id)
        ON DELETE RESTRICT ON UPDATE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- 6. LOCATION
CREATE TABLE location (
    location_id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    city        VARCHAR(100)    NOT NULL,
    area        VARCHAR(120)    NOT NULL,
    created_at  TIMESTAMP       NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (location_id),
    -- Case-insensitive uniqueness guaranteed by utf8mb4_0900_ai_ci
    UNIQUE KEY uq_location_city_area (city, area)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- 7. CLIENT
CREATE TABLE client (
    client_id   BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    agent_id    BIGINT UNSIGNED NOT NULL,
    name        VARCHAR(150)    NOT NULL,
    phone       VARCHAR(30)     NOT NULL,
    email       VARCHAR(255)    NULL,
    type        VARCHAR(30)     NOT NULL,
    created_at  TIMESTAMP       NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (client_id),
    UNIQUE KEY uq_client_phone (phone),
    KEY idx_client_agent (agent_id),
    CONSTRAINT fk_client_agent
        FOREIGN KEY (agent_id) REFERENCES agent (agent_id)
        ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT chk_client_type
        CHECK (type IN ('end_user', 'investor', 'corporate'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- 8. PROPERTY
CREATE TABLE property (
    property_id     BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    agent_id        BIGINT UNSIGNED NOT NULL,
    owner_id        BIGINT UNSIGNED NOT NULL,
    project_id      BIGINT UNSIGNED NULL,
    location_id     BIGINT UNSIGNED NOT NULL,
    type            VARCHAR(30)     NOT NULL,
    category        VARCHAR(20)     NOT NULL,
    area_sqm        DECIMAL(10, 2)  NOT NULL,
    price           DECIMAL(14, 2)  NOT NULL,
    view            VARCHAR(100)    NULL,
    finishing_level VARCHAR(30)     NOT NULL,
    status          VARCHAR(20)     NOT NULL DEFAULT 'available',
    delivery_date   DATE            NULL,
    last_updated    TIMESTAMP       NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    created_at      TIMESTAMP       NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (property_id),
    KEY idx_property_agent (agent_id),
    KEY idx_property_owner (owner_id),
    KEY idx_property_project (project_id),
    KEY idx_property_location_status (location_id, status),
    KEY idx_property_filter (status, category, type, price),
    CONSTRAINT fk_property_agent
        FOREIGN KEY (agent_id) REFERENCES agent (agent_id)
        ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT fk_property_owner
        FOREIGN KEY (owner_id) REFERENCES owner_developer (owner_id)
        ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT fk_property_project
        FOREIGN KEY (project_id) REFERENCES project (project_id)
        ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT fk_property_location
        FOREIGN KEY (location_id) REFERENCES location (location_id)
        ON DELETE RESTRICT ON UPDATE RESTRICT,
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
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- 9. DEAL
CREATE TABLE deal (
    deal_id           BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    agent_id          BIGINT UNSIGNED NOT NULL,
    client_id         BIGINT UNSIGNED NOT NULL,
    property_id       BIGINT UNSIGNED NOT NULL,
    deal_date         DATE            NOT NULL,
    final_price       DECIMAL(14, 2)  NOT NULL,
    agency_commission DECIMAL(14, 2)  GENERATED ALWAYS AS (ROUND(final_price * 0.045, 2)) STORED,
    broker_commission DECIMAL(14, 2)  GENERATED ALWAYS AS (ROUND(final_price * 0.005, 2)) STORED,
    created_at        TIMESTAMP       NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (deal_id),
    UNIQUE KEY uq_deal_property (property_id),
    KEY idx_deal_agent_date (agent_id, deal_date),
    KEY idx_deal_client (client_id),
    CONSTRAINT fk_deal_agent
        FOREIGN KEY (agent_id) REFERENCES agent (agent_id)
        ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT fk_deal_client
        FOREIGN KEY (client_id) REFERENCES client (client_id)
        ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT fk_deal_property
        FOREIGN KEY (property_id) REFERENCES property (property_id)
        ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT chk_deal_final_price
        CHECK (final_price > 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- ============================================================================
-- TRIGGERS (Cross-table integrity & status synchronization)
-- Note: Remove DELIMITER commands if executing through an ORM/migration runner
--       that executes statements individually.
-- ============================================================================

DELIMITER $$

-- Enforce: Primary property owner_id must match its project's owner_id
CREATE TRIGGER trg_property_before_insert
BEFORE INSERT ON property
FOR EACH ROW
BEGIN
    DECLARE v_project_owner BIGINT UNSIGNED;
    IF NEW.category = 'primary' THEN
        SELECT owner_id INTO v_project_owner
        FROM project
        WHERE project_id = NEW.project_id;

        IF v_project_owner IS NULL OR v_project_owner <> NEW.owner_id THEN
            SIGNAL SQLSTATE '45000'
                SET MESSAGE_TEXT = 'Primary property owner_id must match project.owner_id';
        END IF;
    END IF;
END$$

CREATE TRIGGER trg_property_before_update
BEFORE UPDATE ON property
FOR EACH ROW
BEGIN
    DECLARE v_project_owner BIGINT UNSIGNED;
    IF NEW.category = 'primary' THEN
        SELECT owner_id INTO v_project_owner
        FROM project
        WHERE project_id = NEW.project_id;

        IF v_project_owner IS NULL OR v_project_owner <> NEW.owner_id THEN
            SIGNAL SQLSTATE '45000'
                SET MESSAGE_TEXT = 'Primary property owner_id must match project.owner_id';
        END IF;
    END IF;
END$$

-- Enforce: Deal can only be created for an available or reserved property
CREATE TRIGGER trg_deal_before_insert
BEFORE INSERT ON deal
FOR EACH ROW
BEGIN
    DECLARE v_status VARCHAR(20);
    SELECT status INTO v_status
    FROM property
    WHERE property_id = NEW.property_id
    FOR UPDATE;

    IF v_status NOT IN ('available', 'reserved') THEN
        SIGNAL SQLSTATE '45000'
            SET MESSAGE_TEXT = 'Cannot create deal: property status must be available or reserved';
    END IF;
END$$

-- Sync: Automatically mark property as sold when deal is inserted
CREATE TRIGGER trg_deal_after_insert
AFTER INSERT ON deal
FOR EACH ROW
BEGIN
    UPDATE property
    SET status = 'sold'
    WHERE property_id = NEW.property_id;
END$$

DELIMITER ;

```

---

## 5. Coding Agent Implementation Rules

When generating backend models, ORM schemas, API routes, seed scripts, or tests against this database, agents **MUST** follow these rules:

* **Do NOT write to generated columns:** Never include `deal.agency_commission`, `deal.broker_commission`, or `agent.lead_team_id` in `INSERT` or `UPDATE` statements. Treat them as read-only fields in ORM models and DTOs.
* **Do NOT expose `agent.lead_team_id` or `agent.password_hash`:** Exclude both columns from all API serialization schemas.
* **Wrap deal creation in a transaction:** Even with DB triggers active, execute deal creation inside an explicit database transaction (`START TRANSACTION` / `COMMIT`) so locking (`FOR UPDATE`) and status transitions remain atomic.
* **Map MySQL errors to clean HTTP status codes:**
* `1062` (Duplicate Entry — e.g., `uq_client_phone`, `uq_agent_email`, `uq_deal_property`, `uq_one_active_team_lead`) → `409 Conflict`
* `1451` / `1452` (Foreign Key Constraint Failure) → `400 Bad Request` or `409 Conflict`
* `3819` (`CHECK` Constraint Violation) → `422 Unprocessable Entity`
* `1644` (`SQLSTATE '45000'` custom trigger error) → `422 Unprocessable Entity` or `409 Conflict`


* **Normalize `client.phone` before write:** Always normalize phone numbers to E.164 format (e.g., `+2010xxxxxxxx`) in the service layer before inserting or querying so `uq_client_phone` cannot be bypassed by formatting differences (`010...` vs `+2010...`).
* **Offboarding workflow:** Implement agent deactivation as a single transaction: reassign all `client` and non-sold `property` rows to a target active `agent_id`, then `UPDATE agent SET is_active = 0 WHERE agent_id = ?`.
* **ORM compatibility note:** If using Prisma, SQLAlchemy, TypeORM, or Drizzle, use raw SQL migrations for `CHECK` constraints, `GENERATED ALWAYS AS` columns, and `TRIGGER` definitions rather than relying on ORM auto-differs, which often drop or mis-generate MySQL triggers and virtual columns.
