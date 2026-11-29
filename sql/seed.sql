-- ============================================================================
-- Real Estate Brokerage Management Database — Seed Dataset (NileCrest Realty)
-- Target: Microsoft SQL Server 2019+ / 2022+ (T-SQL)
-- ============================================================================

SET NOCOUNT ON;

DECLARE @demo_hash VARCHAR(255) = '$2b$12$uoxUkJlj2kg0tbaI4jeH9uzl3NawYMarVZ5c5hJCZOVHYFHbnoQwq'; -- DemoPass123!

-- ============================================================================
-- 1. BRANCHES (2)
-- ============================================================================
DECLARE @branch_cairo INT;
DECLARE @branch_zayed INT;

INSERT INTO dbo.branch (name, city) VALUES (N'New Cairo HQ', N'Cairo');
SET @branch_cairo = CAST(SCOPE_IDENTITY() AS INT);

INSERT INTO dbo.branch (name, city) VALUES (N'Sheikh Zayed Branch', N'Giza');
SET @branch_zayed = CAST(SCOPE_IDENTITY() AS INT);

-- ============================================================================
-- 2. TEAMS (3)
-- ============================================================================
DECLARE @team_fifth   INT;
DECLARE @team_capital INT;
DECLARE @team_west    INT;

INSERT INTO dbo.team (branch_id, name) VALUES (@branch_cairo, N'Fifth Settlement Sales');
SET @team_fifth = CAST(SCOPE_IDENTITY() AS INT);

INSERT INTO dbo.team (branch_id, name) VALUES (@branch_cairo, N'New Capital Desk');
SET @team_capital = CAST(SCOPE_IDENTITY() AS INT);

INSERT INTO dbo.team (branch_id, name) VALUES (@branch_zayed, N'West Cairo Luxury');
SET @team_west = CAST(SCOPE_IDENTITY() AS INT);

-- ============================================================================
-- 3. AGENTS (9 total: 8 active across all 5 roles, 1 offboarded is_active = 0)
-- ============================================================================
DECLARE @agent_admin        INT;
DECLARE @agent_manager      INT;
DECLARE @agent_lead_fifth   INT;
DECLARE @agent_lead_capital INT;
DECLARE @agent_lead_west    INT;
DECLARE @agent_senior_fifth INT;
DECLARE @agent_broker_fifth INT;
DECLARE @agent_broker_west  INT;
DECLARE @agent_inactive     INT;

INSERT INTO dbo.agent (team_id, full_name, role, email, password_hash, is_active)
VALUES (NULL, N'Karim El-Masry', 'admin', N'admin@nilecrest.eg', @demo_hash, 1);
SET @agent_admin = CAST(SCOPE_IDENTITY() AS INT);

INSERT INTO dbo.agent (team_id, full_name, role, email, password_hash, is_active)
VALUES (NULL, N'Salma Nabil', 'branch_manager', N'manager@nilecrest.eg', @demo_hash, 1);
SET @agent_manager = CAST(SCOPE_IDENTITY() AS INT);

-- 1 active team_lead per team (enforced by filtered unique index uq_one_active_team_lead)
INSERT INTO dbo.agent (team_id, full_name, role, email, password_hash, is_active)
VALUES (@team_fifth, N'Tarek Abdelrahman', 'team_lead', N'lead.cairo@nilecrest.eg', @demo_hash, 1);
SET @agent_lead_fifth = CAST(SCOPE_IDENTITY() AS INT);

INSERT INTO dbo.agent (team_id, full_name, role, email, password_hash, is_active)
VALUES (@team_capital, N'Yasmine Fouad', 'team_lead', N'lead.capital@nilecrest.eg', @demo_hash, 1);
SET @agent_lead_capital = CAST(SCOPE_IDENTITY() AS INT);

INSERT INTO dbo.agent (team_id, full_name, role, email, password_hash, is_active)
VALUES (@team_west, N'Omar El-Sherif', 'team_lead', N'lead.zayed@nilecrest.eg', @demo_hash, 1);
SET @agent_lead_west = CAST(SCOPE_IDENTITY() AS INT);

-- Senior broker & brokers
INSERT INTO dbo.agent (team_id, full_name, role, email, password_hash, is_active)
VALUES (@team_fifth, N'Mona El-Sayed', 'senior_broker', N'senior.cairo@nilecrest.eg', @demo_hash, 1);
SET @agent_senior_fifth = CAST(SCOPE_IDENTITY() AS INT);

INSERT INTO dbo.agent (team_id, full_name, role, email, password_hash, is_active)
VALUES (@team_fifth, N'Ziad Hassan', 'broker', N'broker.cairo@nilecrest.eg', @demo_hash, 1);
SET @agent_broker_fifth = CAST(SCOPE_IDENTITY() AS INT);

INSERT INTO dbo.agent (team_id, full_name, role, email, password_hash, is_active)
VALUES (@team_west, N'Farida Taha', 'broker', N'broker.zayed@nilecrest.eg', @demo_hash, 1);
SET @agent_broker_west = CAST(SCOPE_IDENTITY() AS INT);

-- Pre-offboarded historical broker (valid team_id per chk_agent_team_required, zero open clients/non-sold properties)
INSERT INTO dbo.agent (team_id, full_name, role, email, password_hash, is_active)
VALUES (@team_capital, N'Mostafa Adel', 'broker', N'former.broker@nilecrest.eg', @demo_hash, 0);
SET @agent_inactive = CAST(SCOPE_IDENTITY() AS INT);

-- ============================================================================
-- 4. SELLERS / OWNER_DEVELOPER (6: 4 developers, 2 individuals)
-- ============================================================================
DECLARE @owner_emaar        INT;
DECLARE @owner_sodic        INT;
DECLARE @owner_palmhills    INT;
DECLARE @owner_mountainview INT;
DECLARE @owner_ind1         INT;
DECLARE @owner_ind2         INT;

INSERT INTO dbo.owner_developer (name, owner_type, contact_details)
VALUES (
    N'Emaar Misr',
    'developer',
    N'{"phone": "+201001110001", "email": "sales@emaarmisr.eg", "address": "Uptown Cairo, Mokattam, Cairo"}'
);
SET @owner_emaar = CAST(SCOPE_IDENTITY() AS INT);

INSERT INTO dbo.owner_developer (name, owner_type, contact_details)
VALUES (
    N'SODIC',
    'developer',
    N'{"phone": "+201001110002", "email": "brokerage@sodic.eg", "address": "Km 38 Cairo-Alexandria Desert Rd, Sheikh Zayed"}'
);
SET @owner_sodic = CAST(SCOPE_IDENTITY() AS INT);

INSERT INTO dbo.owner_developer (name, owner_type, contact_details)
VALUES (
    N'Palm Hills Developments',
    'developer',
    N'{"phone": "+201001110003", "email": "partners@palmhills.eg", "address": "Smart Village, Giza"}'
);
SET @owner_palmhills = CAST(SCOPE_IDENTITY() AS INT);

INSERT INTO dbo.owner_developer (name, owner_type, contact_details)
VALUES (
    N'Mountain View',
    'developer',
    N'{"phone": "+201001110004", "email": "channels@mountainview.eg", "address": "90th Street, Fifth Settlement, New Cairo"}'
);
SET @owner_mountainview = CAST(SCOPE_IDENTITY() AS INT);

INSERT INTO dbo.owner_developer (name, owner_type, contact_details)
VALUES (
    N'Hossam El-Din Mansour',
    'individual',
    N'{"phone": "+201223344551", "email": "hossam.mansour@example.eg", "address": "14 Road 9, Maadi, Cairo"}'
);
SET @owner_ind1 = CAST(SCOPE_IDENTITY() AS INT);

INSERT INTO dbo.owner_developer (name, owner_type, contact_details)
VALUES (
    N'Nadia Abdel-Aziz',
    'individual',
    N'{"phone": "+201112233442", "email": "nadia.aziz@example.eg", "address": "Beverly Hills Compound, Sheikh Zayed"}'
);
SET @owner_ind2 = CAST(SCOPE_IDENTITY() AS INT);

-- ============================================================================
-- 5. PROJECTS (5)
-- ============================================================================
DECLARE @proj_mivida   INT;
DECLARE @proj_marassi  INT;
DECLARE @proj_villette INT;
DECLARE @proj_badya    INT;
DECLARE @proj_icity    INT;

INSERT INTO dbo.project (owner_id, name) VALUES (@owner_emaar, N'Mivida');
SET @proj_mivida = CAST(SCOPE_IDENTITY() AS INT);

INSERT INTO dbo.project (owner_id, name) VALUES (@owner_emaar, N'Marassi');
SET @proj_marassi = CAST(SCOPE_IDENTITY() AS INT);

INSERT INTO dbo.project (owner_id, name) VALUES (@owner_sodic, N'Villette');
SET @proj_villette = CAST(SCOPE_IDENTITY() AS INT);

INSERT INTO dbo.project (owner_id, name) VALUES (@owner_palmhills, N'Badya');
SET @proj_badya = CAST(SCOPE_IDENTITY() AS INT);

INSERT INTO dbo.project (owner_id, name) VALUES (@owner_mountainview, N'iCity New Cairo');
SET @proj_icity = CAST(SCOPE_IDENTITY() AS INT);

-- ============================================================================
-- 6. LOCATIONS (6)
-- ============================================================================
DECLARE @loc_fifth      INT;
DECLARE @loc_capital    INT;
DECLARE @loc_maadi      INT;
DECLARE @loc_zayed      INT;
DECLARE @loc_october    INT;
DECLARE @loc_northcoast INT;

INSERT INTO dbo.location (city, area) VALUES (N'Cairo', N'New Cairo - Fifth Settlement');
SET @loc_fifth = CAST(SCOPE_IDENTITY() AS INT);

INSERT INTO dbo.location (city, area) VALUES (N'Cairo', N'New Administrative Capital - R7');
SET @loc_capital = CAST(SCOPE_IDENTITY() AS INT);

INSERT INTO dbo.location (city, area) VALUES (N'Cairo', N'Maadi - Degla');
SET @loc_maadi = CAST(SCOPE_IDENTITY() AS INT);

INSERT INTO dbo.location (city, area) VALUES (N'Giza', N'Sheikh Zayed - Beverly Hills');
SET @loc_zayed = CAST(SCOPE_IDENTITY() AS INT);

INSERT INTO dbo.location (city, area) VALUES (N'Giza', N'6th of October - Palm Hills');
SET @loc_october = CAST(SCOPE_IDENTITY() AS INT);

INSERT INTO dbo.location (city, area) VALUES (N'Matrouh', N'North Coast - Sidi Abdelrahman');
SET @loc_northcoast = CAST(SCOPE_IDENTITY() AS INT);

-- ============================================================================
-- 7. CLIENTS (10)
-- ============================================================================
DECLARE @client_1  INT;
DECLARE @client_2  INT;
DECLARE @client_3  INT;
DECLARE @client_4  INT;
DECLARE @client_5  INT;
DECLARE @client_6  INT;
DECLARE @client_7  INT;
DECLARE @client_8  INT;
DECLARE @client_9  INT;
DECLARE @client_10 INT;

INSERT INTO dbo.client (agent_id, name, phone, email, type)
VALUES (@agent_broker_fifth, N'Ahmed Mahmoud', '+201005550101', N'ahmed.mahmoud@client.eg', 'end_user');
SET @client_1 = CAST(SCOPE_IDENTITY() AS INT);

INSERT INTO dbo.client (agent_id, name, phone, email, type)
VALUES (@agent_senior_fifth, N'Dina El-Kady', '+201005550102', N'dina.elkady@client.eg', 'investor');
SET @client_2 = CAST(SCOPE_IDENTITY() AS INT);

INSERT INTO dbo.client (agent_id, name, phone, email, type)
VALUES (@agent_broker_west, N'Delta Ventures LLC', '+201005550103', N'acquisitions@deltaventures.eg', 'corporate');
SET @client_3 = CAST(SCOPE_IDENTITY() AS INT);

INSERT INTO dbo.client (agent_id, name, phone, email, type)
VALUES (@agent_lead_fifth, N'Sherif Zaki', '+201005550104', N'sherif.zaki@client.eg', 'end_user');
SET @client_4 = CAST(SCOPE_IDENTITY() AS INT);

INSERT INTO dbo.client (agent_id, name, phone, email, type)
VALUES (@agent_lead_capital, N'Heba Soliman', '+201005550105', N'heba.soliman@client.eg', 'investor');
SET @client_5 = CAST(SCOPE_IDENTITY() AS INT);

INSERT INTO dbo.client (agent_id, name, phone, email, type)
VALUES (@agent_broker_fifth, N'Nile Tech Holdings', '+201005550106', N'realestate@niletech.eg', 'corporate');
SET @client_6 = CAST(SCOPE_IDENTITY() AS INT);

INSERT INTO dbo.client (agent_id, name, phone, email, type)
VALUES (@agent_broker_west, N'Rami Gerges', '+201005550107', N'rami.gerges@client.eg', 'end_user');
SET @client_7 = CAST(SCOPE_IDENTITY() AS INT);

INSERT INTO dbo.client (agent_id, name, phone, email, type)
VALUES (@agent_lead_west, N'Laila Kamel', '+201005550108', N'laila.kamel@client.eg', 'investor');
SET @client_8 = CAST(SCOPE_IDENTITY() AS INT);

INSERT INTO dbo.client (agent_id, name, phone, email, type)
VALUES (@agent_senior_fifth, N'Khaled Ibrahim', '+201005550109', NULL, 'end_user');
SET @client_9 = CAST(SCOPE_IDENTITY() AS INT);

INSERT INTO dbo.client (agent_id, name, phone, email, type)
VALUES (@agent_lead_capital, N'Mariam Youssef', '+201005550110', N'mariam.youssef@client.eg', 'investor');
SET @client_10 = CAST(SCOPE_IDENTITY() AS INT);

-- ============================================================================
-- 8. PROPERTIES (14: primary & resale, covering all unit types & finishing tiers)
--    4 available/reserved properties below are closed by Deal inserts in step 9.
-- ============================================================================
DECLARE @prop_1  INT;
DECLARE @prop_2  INT;
DECLARE @prop_3  INT;
DECLARE @prop_4  INT;
DECLARE @prop_5  INT;
DECLARE @prop_6  INT;
DECLARE @prop_7  INT;
DECLARE @prop_8  INT;
DECLARE @prop_9  INT;
DECLARE @prop_10 INT;
DECLARE @prop_11 INT;
DECLARE @prop_12 INT;
DECLARE @prop_13 INT;
DECLARE @prop_14 INT;

-- #1 (will be sold via Deal 1)
INSERT INTO dbo.property (agent_id, owner_id, project_id, location_id, type, category, area_sqm, price, [view], finishing_level, status, delivery_date)
VALUES (@agent_broker_fifth, @owner_emaar, @proj_mivida, @loc_fifth, 'apartment', 'primary', 165.00, 8250000.00, N'Central Park', 'fully_finished', 'available', '2027-06-30');
SET @prop_1 = CAST(SCOPE_IDENTITY() AS INT);

-- #2 (will be sold via Deal 2 — Cross-Agent Deal)
INSERT INTO dbo.property (agent_id, owner_id, project_id, location_id, type, category, area_sqm, price, [view], finishing_level, status, delivery_date)
VALUES (@agent_senior_fifth, @owner_sodic, @proj_villette, @loc_fifth, 'townhouse', 'primary', 260.00, 14500000.00, N'Pocket Garden', 'core_and_shell', 'reserved', '2027-12-31');
SET @prop_2 = CAST(SCOPE_IDENTITY() AS INT);

-- #3 (will be sold via Deal 3 — Resale)
INSERT INTO dbo.property (agent_id, owner_id, project_id, location_id, type, category, area_sqm, price, [view], finishing_level, status, delivery_date)
VALUES (@agent_broker_west, @owner_ind2, NULL, @loc_zayed, 'villa', 'resale', 420.00, 26000000.00, N'Golf Course', 'fully_finished', 'available', NULL);
SET @prop_3 = CAST(SCOPE_IDENTITY() AS INT);

-- #4 (will be sold via Deal 4 — Cross-Agent Deal)
INSERT INTO dbo.property (agent_id, owner_id, project_id, location_id, type, category, area_sqm, price, [view], finishing_level, status, delivery_date)
VALUES (@agent_lead_capital, @owner_emaar, @proj_marassi, @loc_northcoast, 'chalet', 'primary', 135.00, 11800000.00, N'Lagoon & Sea', 'furnished', 'reserved', '2026-09-30');
SET @prop_4 = CAST(SCOPE_IDENTITY() AS INT);

-- #5 (available)
INSERT INTO dbo.property (agent_id, owner_id, project_id, location_id, type, category, area_sqm, price, [view], finishing_level, status, delivery_date)
VALUES (@agent_broker_fifth, @owner_mountainview, @proj_icity, @loc_fifth, 'duplex', 'primary', 235.00, 10900000.00, N'Clubhouse Lagoon', 'semi_finished', 'available', '2028-03-31');
SET @prop_5 = CAST(SCOPE_IDENTITY() AS INT);

-- #6 (available)
INSERT INTO dbo.property (agent_id, owner_id, project_id, location_id, type, category, area_sqm, price, [view], finishing_level, status, delivery_date)
VALUES (@agent_senior_fifth, @owner_palmhills, @proj_badya, @loc_october, 'twin_house', 'primary', 285.00, 13400000.00, N'Green Spine', 'core_and_shell', 'available', '2028-06-30');
SET @prop_6 = CAST(SCOPE_IDENTITY() AS INT);

-- #7 (available)
INSERT INTO dbo.property (agent_id, owner_id, project_id, location_id, type, category, area_sqm, price, [view], finishing_level, status, delivery_date)
VALUES (@agent_lead_fifth, @owner_emaar, @proj_mivida, @loc_fifth, 'penthouse', 'primary', 290.00, 17800000.00, N'Lake View', 'fully_finished', 'available', '2027-09-30');
SET @prop_7 = CAST(SCOPE_IDENTITY() AS INT);

-- #8 (available - resale)
INSERT INTO dbo.property (agent_id, owner_id, project_id, location_id, type, category, area_sqm, price, [view], finishing_level, status, delivery_date)
VALUES (@agent_broker_fifth, @owner_ind1, NULL, @loc_maadi, 'apartment', 'resale', 180.00, 6750000.00, N'Tree-lined Street', 'furnished', 'available', NULL);
SET @prop_8 = CAST(SCOPE_IDENTITY() AS INT);

-- #9 (available)
INSERT INTO dbo.property (agent_id, owner_id, project_id, location_id, type, category, area_sqm, price, [view], finishing_level, status, delivery_date)
VALUES (@agent_lead_capital, @owner_sodic, @proj_villette, @loc_capital, 'studio', 'primary', 68.00, 3450000.00, N'Plaza Courtyard', 'fully_finished', 'available', '2027-10-31');
SET @prop_9 = CAST(SCOPE_IDENTITY() AS INT);

-- #10 (available)
INSERT INTO dbo.property (agent_id, owner_id, project_id, location_id, type, category, area_sqm, price, [view], finishing_level, status, delivery_date)
VALUES (@agent_broker_west, @owner_palmhills, @proj_badya, @loc_october, 'commercial', 'primary', 145.00, 16200000.00, N'Main Boulevard', 'core_and_shell', 'available', '2027-05-31');
SET @prop_10 = CAST(SCOPE_IDENTITY() AS INT);

-- #11 (available - resale)
INSERT INTO dbo.property (agent_id, owner_id, project_id, location_id, type, category, area_sqm, price, [view], finishing_level, status, delivery_date)
VALUES (@agent_lead_west, @owner_ind2, NULL, @loc_zayed, 'duplex', 'resale', 240.00, 11200000.00, N'Garden Corner', 'semi_finished', 'available', NULL);
SET @prop_11 = CAST(SCOPE_IDENTITY() AS INT);

-- #12 (reserved)
INSERT INTO dbo.property (agent_id, owner_id, project_id, location_id, type, category, area_sqm, price, [view], finishing_level, status, delivery_date)
VALUES (@agent_senior_fifth, @owner_mountainview, @proj_icity, @loc_fifth, 'villa', 'primary', 360.00, 24500000.00, N'Waterfront', 'semi_finished', 'reserved', '2028-12-31');
SET @prop_12 = CAST(SCOPE_IDENTITY() AS INT);

-- #13 (off_market)
INSERT INTO dbo.property (agent_id, owner_id, project_id, location_id, type, category, area_sqm, price, [view], finishing_level, status, delivery_date)
VALUES (@agent_broker_west, @owner_emaar, @proj_marassi, @loc_northcoast, 'chalet', 'primary', 155.00, 14900000.00, N'Marina Promenade', 'furnished', 'off_market', '2027-07-31');
SET @prop_13 = CAST(SCOPE_IDENTITY() AS INT);

-- #14 (off_market - resale)
INSERT INTO dbo.property (agent_id, owner_id, project_id, location_id, type, category, area_sqm, price, [view], finishing_level, status, delivery_date)
VALUES (@agent_lead_fifth, @owner_ind1, NULL, @loc_maadi, 'commercial', 'resale', 210.00, 15500000.00, NULL, 'semi_finished', 'off_market', NULL);
SET @prop_14 = CAST(SCOPE_IDENTITY() AS INT);

-- ============================================================================
-- 9. DEALS (4)
--    agency_commission (4.5%) and broker_commission (0.5%) are PERSISTED
--    computed columns; dbo.trg_deal_after_insert transitions properties #1-#4 to 'sold'.
-- ============================================================================

-- Deal 1: Same-agent closing (Ziad Hassan closes his own listing & client)
INSERT INTO dbo.deal (agent_id, client_id, property_id, deal_date, final_price)
VALUES (@agent_broker_fifth, @client_1, @prop_1, '2026-02-14', 8100000.00);

-- Deal 2: Cross-agent closing (Ziad Hassan closes Mona El-Sayed's property for Dina El-Kady)
INSERT INTO dbo.deal (agent_id, client_id, property_id, deal_date, final_price)
VALUES (@agent_broker_fifth, @client_2, @prop_2, '2026-03-05', 14250000.00);

-- Deal 3: Resale closing (Farida Taha closes resale villa for Delta Ventures LLC)
INSERT INTO dbo.deal (agent_id, client_id, property_id, deal_date, final_price)
VALUES (@agent_broker_west, @client_3, @prop_3, '2026-03-19', 25500000.00);

-- Deal 4: Cross-agent closing (Mona El-Sayed closes Yasmine Fouad's Marassi chalet for Rami Gerges)
INSERT INTO dbo.deal (agent_id, client_id, property_id, deal_date, final_price)
VALUES (@agent_senior_fifth, @client_7, @prop_4, '2026-04-02', 11600000.00);
GO
