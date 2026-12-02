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
