"""HTTP seam tests for Organization Management & Atomic Agent Offboarding."""

from __future__ import annotations

import sqlite3
from contextlib import closing

import pyodbc
import pytest
from fastapi.testclient import TestClient

from backend.app.main import create_app
from backend.tests.test_clients import (
    DEMO_HASH,
    JWT_SECRET,
    TsqlCompatConnection,
    TsqlCompatCursor,
    _auth_header,
)


class OrganizationCursor(TsqlCompatCursor):
    """Translate organization-specific T-SQL hints and SQL Server error codes for SQLite tests."""

    @property
    def rowcount(self):
        return self._inner.rowcount

    def execute(self, sql: str, params=()):
        sql = sql.replace(" WITH (UPDLOCK, HOLDLOCK)", "")
        try:
            return super().execute(sql, params)
        except sqlite3.IntegrityError as exc:
            msg = str(exc)
            if "branch.name, branch.city" in msg:
                raise pyodbc.IntegrityError(
                    "23000",
                    "[Microsoft][ODBC Driver 18 for SQL Server][SQL Server]"
                    "Violation of UNIQUE KEY constraint 'uq_branch_name_city'. (2627) (SQLExecDirectW)",
                ) from exc
            if "team.branch_id, team.name" in msg:
                raise pyodbc.IntegrityError(
                    "23000",
                    "[Microsoft][ODBC Driver 18 for SQL Server][SQL Server]"
                    "Violation of UNIQUE KEY constraint 'uq_team_branch_name'. (2627) (SQLExecDirectW)",
                ) from exc
            if "agent.email" in msg:
                raise pyodbc.IntegrityError(
                    "23000",
                    "[Microsoft][ODBC Driver 18 for SQL Server][SQL Server]"
                    "Violation of UNIQUE KEY constraint 'uq_agent_email'. (2627) (SQLExecDirectW)",
                ) from exc
            if "uq_one_active_team_lead" in msg or "agent.team_id" in msg:
                raise pyodbc.IntegrityError(
                    "23000",
                    "[Microsoft][ODBC Driver 18 for SQL Server][SQL Server]"
                    "Cannot insert duplicate key row in object 'dbo.agent' with unique index "
                    "'uq_one_active_team_lead'. (2601) (SQLExecDirectW)",
                ) from exc
            if "FOREIGN KEY constraint failed" in msg:
                raise pyodbc.IntegrityError(
                    "23000",
                    "[Microsoft][ODBC Driver 18 for SQL Server][SQL Server]"
                    'The statement conflicted with the FOREIGN KEY constraint "fk_org_parent". '
                    "(547) (SQLExecDirectW)",
                ) from exc
            if "CHECK constraint failed" in msg:
                constraint = "chk_agent_team_required" if "chk_agent_team_required" in msg else "chk_agent_role"
                raise pyodbc.IntegrityError(
                    "23000",
                    "[Microsoft][ODBC Driver 18 for SQL Server][SQL Server]"
                    f'The statement conflicted with the CHECK constraint "{constraint}". '
                    "(547) (SQLExecDirectW)",
                ) from exc
            raise


class OrganizationConnection(TsqlCompatConnection):
    def cursor(self):
        return OrganizationCursor(self._inner.cursor())


@pytest.fixture
def org_db(tmp_path):
    database = tmp_path / "org_mgmt.db"
    with closing(sqlite3.connect(database)) as db:
        db.executescript(
            """
            PRAGMA foreign_keys = ON;
            CREATE TABLE branch (
                branch_id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT NOT NULL,
                city TEXT NOT NULL,
                created_at TEXT NOT NULL DEFAULT '2026-02-01T00:00:00',
                UNIQUE (name, city)
            );
            CREATE TABLE team (
                team_id INTEGER PRIMARY KEY AUTOINCREMENT,
                branch_id INTEGER NOT NULL REFERENCES branch(branch_id),
                name TEXT NOT NULL,
                created_at TEXT NOT NULL DEFAULT '2026-02-01T00:00:00',
                UNIQUE (branch_id, name)
            );
            CREATE TABLE agent (
                agent_id INTEGER PRIMARY KEY AUTOINCREMENT,
                team_id INTEGER REFERENCES team(team_id),
                full_name TEXT NOT NULL,
                role TEXT NOT NULL CONSTRAINT chk_agent_role CHECK (role IN ('broker', 'senior_broker', 'team_lead', 'branch_manager', 'admin')),
                email TEXT NOT NULL COLLATE NOCASE UNIQUE,
                password_hash TEXT,
                is_active INTEGER NOT NULL DEFAULT 1,
                created_at TEXT NOT NULL DEFAULT '2026-02-01T00:00:00',
                CONSTRAINT chk_agent_team_required CHECK (role IN ('branch_manager', 'admin') OR team_id IS NOT NULL)
            );
            CREATE UNIQUE INDEX uq_one_active_team_lead
                ON agent (team_id)
                WHERE role = 'team_lead' AND is_active = 1 AND team_id IS NOT NULL;
            CREATE TABLE client (
                client_id INTEGER PRIMARY KEY AUTOINCREMENT,
                agent_id INTEGER NOT NULL REFERENCES agent(agent_id),
                name TEXT NOT NULL,
                phone TEXT NOT NULL UNIQUE,
                email TEXT,
                type TEXT NOT NULL,
                created_at TEXT NOT NULL DEFAULT '2026-02-01T00:00:00'
            );
            CREATE TABLE property (
                property_id INTEGER PRIMARY KEY AUTOINCREMENT,
                agent_id INTEGER NOT NULL REFERENCES agent(agent_id),
                owner_id INTEGER NOT NULL,
                project_id INTEGER,
                location_id INTEGER NOT NULL,
                type TEXT NOT NULL,
                category TEXT NOT NULL,
                area_sqm NUMERIC NOT NULL,
                price NUMERIC NOT NULL,
                [view] TEXT,
                finishing_level TEXT NOT NULL,
                status TEXT NOT NULL DEFAULT 'available',
                delivery_date TEXT,
                created_at TEXT NOT NULL DEFAULT '2026-02-01T00:00:00',
                last_updated TEXT NOT NULL DEFAULT '2026-02-01T00:00:00'
            );

            INSERT INTO branch (branch_id, name, city) VALUES
                (1, 'New Cairo HQ', 'Cairo'),
                (2, 'Sheikh Zayed', 'Giza');
            INSERT INTO team (team_id, branch_id, name) VALUES
                (10, 1, 'Fifth Settlement Sales'),
                (20, 2, 'West Cairo Luxury');
            """
        )
        db.executemany(
            """INSERT INTO agent
                 (agent_id, team_id, full_name, role, email, password_hash, is_active)
               VALUES (?, ?, ?, ?, ?, ?, ?)""",
            [
                (1, None, "Karim El-Masry", "admin", "admin@nilecrest.eg", DEMO_HASH, 1),
                (2, None, "Nadia Mansour", "branch_manager", "manager@nilecrest.eg", DEMO_HASH, 1),
                (3, 10, "Tarek Abdelrahman", "team_lead", "lead.cairo@nilecrest.eg", DEMO_HASH, 1),
                (4, 10, "Mona El-Sayed", "senior_broker", "senior.cairo@nilecrest.eg", DEMO_HASH, 1),
                (5, 10, "Ziad Hassan", "broker", "broker.cairo@nilecrest.eg", DEMO_HASH, 1),
                (6, 20, "Youssef Nabil", "broker", "broker.west@nilecrest.eg", DEMO_HASH, 1),
                (7, 10, "Former Broker", "broker", "former@nilecrest.eg", DEMO_HASH, 0),
            ],
        )
        db.commit()
    return database


@pytest.fixture
def org_api(org_db, monkeypatch):
    monkeypatch.setenv("JWT_SECRET", JWT_SECRET)

    def connect():
        db = sqlite3.connect(org_db, check_same_thread=False)
        db.execute("PRAGMA foreign_keys = ON")
        db.execute("ATTACH DATABASE ? AS dbo", (str(org_db),))
        return OrganizationConnection(db)

    with TestClient(create_app(conn_factory=connect)) as client:
        yield client


def test_branch_and_team_mutations_enforce_rbac_validation_and_conflicts(org_api: TestClient):
    broker_headers = _auth_header(org_api, "broker.cairo@nilecrest.eg")
    senior_headers = _auth_header(org_api, "senior.cairo@nilecrest.eg")
    lead_headers = _auth_header(org_api, "lead.cairo@nilecrest.eg")
    manager_headers = _auth_header(org_api, "manager@nilecrest.eg")
    admin_headers = _auth_header(org_api, "admin@nilecrest.eg")

    for headers in (broker_headers, senior_headers, lead_headers):
        assert org_api.post("/api/branches", json={"name": "Alex", "city": "Alexandria"}, headers=headers).status_code == 403
        assert org_api.put("/api/branches/1", json={"name": "New Cairo", "city": "Cairo"}, headers=headers).status_code == 403
        assert org_api.post("/api/teams", json={"branch_id": 1, "name": "Alpha"}, headers=headers).status_code == 403
        assert org_api.put("/api/teams/10", json={"branch_id": 1, "name": "Alpha"}, headers=headers).status_code == 403

    # Branch create & update
    created_branch = org_api.post(
        "/api/branches", json={"name": "  North Coast Desk  ", "city": "  Alexandria  "}, headers=manager_headers
    )
    assert created_branch.status_code == 201
    branch_data = created_branch.json()
    assert branch_data["name"] == "North Coast Desk"
    assert branch_data["city"] == "Alexandria"
    assert branch_data["team_count"] == 0
    branch_id = branch_data["branch_id"]

    updated_branch = org_api.put(
        f"/api/branches/{branch_id}",
        json={"name": "Smouha Branch", "city": "Alexandria"},
        headers=admin_headers,
    )
    assert updated_branch.status_code == 200
    assert updated_branch.json()["name"] == "Smouha Branch"

    assert org_api.put("/api/branches/9999", json={"name": "Missing", "city": "Cairo"}, headers=admin_headers).status_code == 404

    dup_branch = org_api.post(
        "/api/branches", json={"name": "New Cairo HQ", "city": "Cairo"}, headers=manager_headers
    )
    assert dup_branch.status_code == 409
    assert dup_branch.json()["error_code"] == "DUPLICATE_ENTRY"

    # Team create, update, missing 404, missing FK 400, duplicate 409
    created_team = org_api.post(
        "/api/teams", json={"branch_id": branch_id, "name": "  Marina Sales  "}, headers=manager_headers
    )
    assert created_team.status_code == 201
    team_data = created_team.json()
    assert team_data["branch_id"] == branch_id
    assert team_data["branch_name"] == "Smouha Branch"
    assert team_data["name"] == "Marina Sales"
    assert team_data["active_agent_count"] == 0
    assert team_data["team_lead"] is None
    team_id = team_data["team_id"]

    updated_team = org_api.put(
        f"/api/teams/{team_id}",
        json={"branch_id": 1, "name": "New Capital Desk"},
        headers=admin_headers,
    )
    assert updated_team.status_code == 200
    assert updated_team.json()["branch_name"] == "New Cairo HQ"
    assert updated_team.json()["name"] == "New Capital Desk"

    assert org_api.put("/api/teams/9999", json={"branch_id": 1, "name": "Missing"}, headers=admin_headers).status_code == 404

    bad_fk_team = org_api.post(
        "/api/teams", json={"branch_id": 9999, "name": "Ghost Team"}, headers=admin_headers
    )
    assert bad_fk_team.status_code == 400
    assert bad_fk_team.json()["error_code"] == "INVALID_REFERENCE"

    dup_team = org_api.post(
        "/api/teams", json={"branch_id": 1, "name": "Fifth Settlement Sales"}, headers=manager_headers
    )
    assert dup_team.status_code == 409
    assert dup_team.json()["error_code"] == "DUPLICATE_ENTRY"


def test_agent_create_and_update_enforce_hierarchy_bcrypt_deactivation_guard_and_constraints(
    org_api: TestClient,
):
    broker_headers = _auth_header(org_api, "broker.cairo@nilecrest.eg")
    manager_headers = _auth_header(org_api, "manager@nilecrest.eg")
    admin_headers = _auth_header(org_api, "admin@nilecrest.eg")

    # Non-management roles cannot create or edit agents
    assert (
        org_api.post(
            "/api/agents",
            json={
                "full_name": "Unauthorized",
                "role": "broker",
                "team_id": 10,
                "email": "unauth@nilecrest.eg",
                "password": "Password123!",
            },
            headers=broker_headers,
        ).status_code
        == 403
    )

    # branch_manager cannot create branch_manager or admin, nor edit/promote them
    for privileged_role in ("branch_manager", "admin"):
        res = org_api.post(
            "/api/agents",
            json={
                "full_name": "Privileged",
                "role": privileged_role,
                "team_id": None,
                "email": f"{privileged_role}.new@nilecrest.eg",
                "password": "Password123!",
            },
            headers=manager_headers,
        )
        assert res.status_code == 403

    assert (
        org_api.put(
            "/api/agents/1",
            json={
                "full_name": "Admin Edited",
                "role": "admin",
                "team_id": None,
                "email": "admin@nilecrest.eg",
            },
            headers=manager_headers,
        ).status_code
        == 403
    )
    assert (
        org_api.put(
            "/api/agents/5",
            json={
                "full_name": "Ziad Promoted",
                "role": "branch_manager",
                "team_id": None,
                "email": "broker.cairo@nilecrest.eg",
            },
            headers=manager_headers,
        ).status_code
        == 403
    )

    # Create broker as branch_manager -> bcrypt hashes password and response omits password_hash
    created = org_api.post(
        "/api/agents",
        json={
            "full_name": "Salma Adel",
            "role": "broker",
            "team_id": 20,
            "email": "salma@nilecrest.eg",
            "password": "InitialPass123!",
        },
        headers=manager_headers,
    )
    assert created.status_code == 201
    created_data = created.json()
    assert "password_hash" not in created_data
    assert created_data["team_id"] == 20
    assert created_data["team_name"] == "West Cairo Luxury"
    assert created_data["branch_name"] == "Sheikh Zayed"
    assert created_data["is_active"] is True
    salma_id = created_data["agent_id"]

    # Login works with newly hashed password
    login_res = org_api.post(
        "/api/auth/login",
        json={"email": "salma@nilecrest.eg", "password": "InitialPass123!"},
    )
    assert login_res.status_code == 200

    # Update without password keeps existing password; update with password resets it
    updated_no_pw = org_api.put(
        f"/api/agents/{salma_id}",
        json={
            "full_name": "Salma Adel Senior",
            "role": "senior_broker",
            "team_id": 20,
            "email": "salma@nilecrest.eg",
        },
        headers=manager_headers,
    )
    assert updated_no_pw.status_code == 200
    assert "password_hash" not in updated_no_pw.json()
    assert updated_no_pw.json()["role"] == "senior_broker"
    assert (
        org_api.post(
            "/api/auth/login",
            json={"email": "salma@nilecrest.eg", "password": "InitialPass123!"},
        ).status_code
        == 200
    )

    updated_with_pw = org_api.put(
        f"/api/agents/{salma_id}",
        json={
            "full_name": "Salma Adel Lead",
            "role": "team_lead",
            "team_id": 20,
            "email": "salma@nilecrest.eg",
            "password": "ResetPass456!",
        },
        headers=manager_headers,
    )
    assert updated_with_pw.status_code == 200
    assert (
        org_api.post(
            "/api/auth/login",
            json={"email": "salma@nilecrest.eg", "password": "InitialPass123!"},
        ).status_code
        == 401
    )
    assert (
        org_api.post(
            "/api/auth/login",
            json={"email": "salma@nilecrest.eg", "password": "ResetPass456!"},
        ).status_code
        == 200
    )

    # Single active team_lead conflict (2601 -> 409)
    second_lead = org_api.post(
        "/api/agents",
        json={
            "full_name": "Another Lead",
            "role": "team_lead",
            "team_id": 10,
            "email": "lead2.cairo@nilecrest.eg",
            "password": "Password123!",
        },
        headers=manager_headers,
    )
    assert second_lead.status_code == 409
    assert second_lead.json()["error_code"] == "DUPLICATE_ENTRY"
    assert second_lead.json()["constraint"] == "uq_one_active_team_lead"

    # Duplicate email conflict (2627 -> 409)
    dup_email = org_api.post(
        "/api/agents",
        json={
            "full_name": "Duplicate Email",
            "role": "broker",
            "team_id": 10,
            "email": "SALMA@nilecrest.eg",
            "password": "Password123!",
        },
        headers=manager_headers,
    )
    assert dup_email.status_code == 409
    assert dup_email.json()["constraint"] == "uq_agent_email"

    # PUT cannot deactivate an agent (must use /offboard)
    deactivate_via_put = org_api.put(
        f"/api/agents/{salma_id}",
        json={
            "full_name": "Salma Adel Lead",
            "role": "team_lead",
            "team_id": 20,
            "email": "salma@nilecrest.eg",
            "is_active": False,
        },
        headers=admin_headers,
    )
    assert deactivate_via_put.status_code == 422

    # chk_agent_team_required (547 -> 422) & fk_agent_team (547 -> 400) & missing PUT (404)
    missing_team = org_api.post(
        "/api/agents",
        json={
            "full_name": "No Team Broker",
            "role": "broker",
            "team_id": None,
            "email": "noteam@nilecrest.eg",
            "password": "Password123!",
        },
        headers=admin_headers,
    )
    assert missing_team.status_code == 422

    bad_team_fk = org_api.post(
        "/api/agents",
        json={
            "full_name": "Ghost Team Broker",
            "role": "broker",
            "team_id": 9999,
            "email": "ghostteam@nilecrest.eg",
            "password": "Password123!",
        },
        headers=admin_headers,
    )
    assert bad_team_fk.status_code == 400
    assert bad_team_fk.json()["error_code"] == "INVALID_REFERENCE"

    assert (
        org_api.put(
            "/api/agents/9999",
            json={
                "full_name": "Missing",
                "role": "broker",
                "team_id": 10,
                "email": "missing@nilecrest.eg",
            },
            headers=admin_headers,
        ).status_code
        == 404
    )

    # Admin can create branch_manager with team_id=None
    new_mgr = org_api.post(
        "/api/agents",
        json={
            "full_name": "Heba Sami",
            "role": "branch_manager",
            "team_id": None,
            "email": "heba.mgr@nilecrest.eg",
            "password": "ManagerPass123!",
        },
        headers=admin_headers,
    )
    assert new_mgr.status_code == 201
    assert new_mgr.json()["team_id"] is None
    assert "password_hash" not in new_mgr.json()


def test_offboard_preview_and_atomic_offboarding_commit_and_rollback(org_db, org_api: TestClient, monkeypatch):
    with closing(sqlite3.connect(org_db)) as db:
        db.executescript(
            """
            INSERT INTO client (client_id, agent_id, name, phone, email, type) VALUES
                (101, 3, 'Client One', '+201000000101', 'c1@example.eg', 'end_user'),
                (102, 3, 'Client Two', '+201000000102', 'c2@example.eg', 'investor');
            INSERT INTO property (
                property_id, agent_id, owner_id, project_id, location_id, type, category,
                area_sqm, price, [view], finishing_level, status, delivery_date
            ) VALUES
                (201, 3, 1, NULL, 1, 'apartment', 'resale', '140.00', '3500000.00', 'Garden', 'fully_finished', 'available', NULL),
                (202, 3, 1, NULL, 1, 'villa', 'resale', '300.00', '8500000.00', 'Pool', 'furnished', 'reserved', NULL),
                (203, 3, 1, NULL, 1, 'duplex', 'resale', '220.00', '6000000.00', 'Park', 'semi_finished', 'sold', NULL);
            """
        )
        db.commit()

    broker_headers = _auth_header(org_api, "broker.cairo@nilecrest.eg")
    manager_headers = _auth_header(org_api, "manager@nilecrest.eg")
    admin_headers = _auth_header(org_api, "admin@nilecrest.eg")

    # Preview RBAC & 404
    assert org_api.get("/api/agents/3/offboard-preview", headers=broker_headers).status_code == 403
    assert org_api.get("/api/agents/1/offboard-preview", headers=manager_headers).status_code == 403
    assert org_api.get("/api/agents/9999/offboard-preview", headers=manager_headers).status_code == 404

    preview = org_api.get("/api/agents/3/offboard-preview", headers=manager_headers)
    assert preview.status_code == 200
    assert preview.json() == {
        "clients_count": 2,
        "non_sold_properties_count": 2,
        "sold_properties_count": 1,
    }

    # Offboard validation guards
    assert org_api.post("/api/agents/3/offboard", json={"target_agent_id": 5}, headers=broker_headers).status_code == 403
    assert org_api.post("/api/agents/1/offboard", json={"target_agent_id": 5}, headers=manager_headers).status_code == 403
    assert org_api.post("/api/agents/9999/offboard", json={"target_agent_id": 5}, headers=manager_headers).status_code == 404
    assert org_api.post("/api/agents/3/offboard", json={"target_agent_id": 9999}, headers=manager_headers).status_code == 404
    assert org_api.post("/api/agents/7/offboard", json={"target_agent_id": 5}, headers=manager_headers).status_code == 409
    assert org_api.post("/api/agents/3/offboard", json={"target_agent_id": 3}, headers=manager_headers).status_code == 422
    assert org_api.post("/api/agents/3/offboard", json={"target_agent_id": 7}, headers=manager_headers).status_code == 422

    # Simulate mid-transaction failure during property update -> must rollback client reassignment
    monkeypatch.setenv("JWT_SECRET", JWT_SECRET)
    executed_sql: list[str] = []
    rollbacks = 0

    class FailingPropertyCursor(OrganizationCursor):
        def execute(self, sql: str, params=()):
            executed_sql.append(sql)
            if "UPDATE dbo.property" in sql:
                raise pyodbc.OperationalError("HY000", "Simulated connection drop mid-offboard")
            return super().execute(sql, params)

    class FailingConnection(OrganizationConnection):
        def cursor(self):
            return FailingPropertyCursor(self._inner.cursor())

        def rollback(self):
            nonlocal rollbacks
            rollbacks += 1
            super().rollback()

    def failing_connect():
        db = sqlite3.connect(org_db, check_same_thread=False)
        db.execute("PRAGMA foreign_keys = ON")
        db.execute("ATTACH DATABASE ? AS dbo", (str(org_db),))
        return FailingConnection(db)

    failing_client = TestClient(create_app(conn_factory=failing_connect), raise_server_exceptions=False)
    failed_res = failing_client.post(
        "/api/agents/3/offboard", json={"target_agent_id": 5}, headers=manager_headers
    )
    assert failed_res.status_code == 500
    assert rollbacks == 1
    assert any("WITH (UPDLOCK, HOLDLOCK)" in s and "ORDER BY agent_id ASC" in s for s in executed_sql)

    with closing(sqlite3.connect(org_db)) as db:
        assert db.execute("SELECT COUNT(*) FROM client WHERE agent_id = 3").fetchone()[0] == 2
        assert db.execute("SELECT COUNT(*) FROM property WHERE agent_id = 3").fetchone()[0] == 3
        assert db.execute("SELECT is_active FROM agent WHERE agent_id = 3").fetchone()[0] == 1

    # Successful atomic offboard of active team_lead (agent 3 -> target agent 5)
    offboard_res = org_api.post(
        "/api/agents/3/offboard", json={"target_agent_id": 5}, headers=manager_headers
    )
    assert offboard_res.status_code == 200
    payload = offboard_res.json()
    assert payload["reassigned_clients"] == 2
    assert payload["reassigned_non_sold_properties"] == 2
    assert payload["offboarded_agent"]["agent_id"] == 3
    assert payload["offboarded_agent"]["is_active"] is False
    assert "password_hash" not in payload["offboarded_agent"]

    with closing(sqlite3.connect(org_db)) as db:
        assert db.execute("SELECT COUNT(*) FROM client WHERE agent_id = 5").fetchone()[0] == 2
        assert db.execute("SELECT COUNT(*) FROM property WHERE agent_id = 5").fetchone()[0] == 2
        # Sold property remains with offboarded agent 3
        assert db.execute("SELECT agent_id, status FROM property WHERE property_id = 203").fetchone() == (3, "sold")

    # Offboarded team_lead freed the filtered unique index slot so a new team_lead can be assigned to team 10
    new_lead = org_api.post(
        "/api/agents",
        json={
            "full_name": "Replacement Lead",
            "role": "team_lead",
            "team_id": 10,
            "email": "newlead.cairo@nilecrest.eg",
            "password": "Password123!",
        },
        headers=admin_headers,
    )
    assert new_lead.status_code == 201
