"""HTTP seam tests for Clients endpoints."""

from __future__ import annotations

import re
import sqlite3

import pyodbc
import pytest
from fastapi.testclient import TestClient

from backend.app.main import create_app

DEMO_PASSWORD = "DemoPass123!"
DEMO_HASH = "$2b$12$uoxUkJlj2kg0tbaI4jeH9uzl3NawYMarVZ5c5hJCZOVHYFHbnoQwq"
JWT_SECRET = "test-only-secret-for-clients-at-least-32-bytes"

_TSQL_PAGINATION_RE = re.compile(
    r"OFFSET\s+CAST\(\?\s+AS\s+INT\)\s+ROWS\s+FETCH\s+NEXT\s+CAST\(\?\s+AS\s+INT\)\s+ROWS\s+ONLY",
    re.IGNORECASE,
)
_IDENTITY_BATCH_RE = re.compile(
    r"^\s*SET\s+NOCOUNT\s+ON\s*;\s*(.*?)\s*;\s*SELECT\s+CAST\(SCOPE_IDENTITY\(\)\s+AS\s+INT\)\s*;?\s*$",
    re.IGNORECASE | re.DOTALL,
)


class TsqlCompatCursor:
    """Translate T-SQL pagination/identity/error shapes to SQLite for HTTP seam tests."""

    def __init__(self, inner: sqlite3.Cursor) -> None:
        self._inner = inner

    @property
    def description(self):
        return self._inner.description

    def _execute_statement(self, sql: str, params=()):
        params_list = list(params)
        if _TSQL_PAGINATION_RE.search(sql):
            sql = _TSQL_PAGINATION_RE.sub("LIMIT ? OFFSET ?", sql)
            if len(params_list) >= 2:
                offset_val, limit_val = params_list[-2], params_list[-1]
                params_list[-2], params_list[-1] = limit_val, offset_val

        try:
            self._inner.execute(sql, tuple(params_list))
        except sqlite3.IntegrityError as exc:
            msg = str(exc)
            if "client.phone" in msg or "UNIQUE constraint failed: client.phone" in msg:
                raise pyodbc.IntegrityError(
                    "23000",
                    "[Microsoft][ODBC Driver 18 for SQL Server][SQL Server]"
                    "Violation of UNIQUE KEY constraint 'uq_client_phone'. (2627) (SQLExecDirectW)",
                ) from exc
            if "CHECK constraint failed" in msg:
                raise pyodbc.IntegrityError(
                    "23000",
                    "[Microsoft][ODBC Driver 18 for SQL Server][SQL Server]"
                    "The INSERT statement conflicted with the CHECK constraint "
                    '"chk_client_type". (547) (SQLExecDirectW)',
                ) from exc
            if "FOREIGN KEY constraint failed" in msg:
                raise pyodbc.IntegrityError(
                    "23000",
                    "[Microsoft][ODBC Driver 18 for SQL Server][SQL Server]"
                    'The INSERT statement conflicted with the FOREIGN KEY constraint "fk_client_agent". '
                    "(547) (SQLExecDirectW)",
                ) from exc
            raise
        return self

    def execute(self, sql: str, params=()):
        identity_match = _IDENTITY_BATCH_RE.match(sql)
        if identity_match:
            self._execute_statement(identity_match.group(1), params)
            self._inner.execute("SELECT last_insert_rowid()")
            return self
        return self._execute_statement(sql, params)

    def fetchone(self):
        return self._inner.fetchone()

    def fetchall(self):
        return self._inner.fetchall()

    def close(self):
        self._inner.close()


class TsqlCompatConnection:
    def __init__(self, inner: sqlite3.Connection) -> None:
        self._inner = inner

    def cursor(self):
        return TsqlCompatCursor(self._inner.cursor())

    def commit(self):
        self._inner.commit()

    def rollback(self):
        self._inner.rollback()

    def close(self):
        self._inner.close()


@pytest.fixture
def brokerage_db(tmp_path):
    database = tmp_path / "clients.db"
    with sqlite3.connect(database) as conn:
        conn.executescript("""
            PRAGMA foreign_keys = ON;
            CREATE TABLE branch (
                branch_id INTEGER PRIMARY KEY, name TEXT, city TEXT, created_at TEXT
            );
            CREATE TABLE team (
                team_id INTEGER PRIMARY KEY, branch_id INTEGER, name TEXT, created_at TEXT
            );
            CREATE TABLE agent (
                agent_id INTEGER PRIMARY KEY, team_id INTEGER, full_name TEXT, role TEXT,
                email TEXT COLLATE NOCASE, password_hash TEXT, is_active INTEGER,
                created_at TEXT DEFAULT '2026-02-01T00:00:00'
            );
            CREATE TABLE client (
                client_id INTEGER PRIMARY KEY AUTOINCREMENT,
                agent_id INTEGER NOT NULL REFERENCES agent(agent_id),
                name TEXT NOT NULL COLLATE NOCASE,
                phone TEXT NOT NULL UNIQUE,
                email TEXT COLLATE NOCASE,
                type TEXT NOT NULL CHECK (type IN ('end_user', 'investor', 'corporate')),
                created_at TEXT NOT NULL DEFAULT '2026-02-01T00:00:00'
            );
            CREATE TABLE project (
                project_id INTEGER PRIMARY KEY AUTOINCREMENT,
                owner_id INTEGER NOT NULL,
                name TEXT NOT NULL,
                created_at TEXT NOT NULL DEFAULT '2026-02-01T00:00:00'
            );
            CREATE TABLE location (
                location_id INTEGER PRIMARY KEY AUTOINCREMENT,
                city TEXT NOT NULL,
                area TEXT NOT NULL,
                created_at TEXT NOT NULL DEFAULT '2026-02-01T00:00:00'
            );
            CREATE TABLE property (
                property_id INTEGER PRIMARY KEY AUTOINCREMENT,
                agent_id INTEGER NOT NULL REFERENCES agent(agent_id),
                owner_id INTEGER NOT NULL,
                project_id INTEGER REFERENCES project(project_id),
                location_id INTEGER NOT NULL REFERENCES location(location_id),
                type TEXT NOT NULL,
                category TEXT NOT NULL,
                area_sqm NUMERIC NOT NULL,
                price NUMERIC NOT NULL,
                finishing_level TEXT NOT NULL,
                status TEXT NOT NULL DEFAULT 'available',
                delivery_date TEXT,
                created_at TEXT NOT NULL DEFAULT '2026-02-01T00:00:00'
            );
            CREATE TABLE deal (
                deal_id INTEGER PRIMARY KEY AUTOINCREMENT,
                agent_id INTEGER NOT NULL REFERENCES agent(agent_id),
                client_id INTEGER NOT NULL REFERENCES client(client_id),
                property_id INTEGER NOT NULL REFERENCES property(property_id),
                deal_date TEXT NOT NULL,
                final_price NUMERIC NOT NULL,
                agency_commission NUMERIC NOT NULL,
                broker_commission NUMERIC NOT NULL,
                created_at TEXT NOT NULL DEFAULT '2026-02-01T00:00:00'
            );

            INSERT INTO branch VALUES (1, 'New Cairo HQ', 'Cairo', '2026-02-01T00:00:00');
            INSERT INTO branch VALUES (2, 'Sheikh Zayed Branch', 'Giza', '2026-02-01T00:00:00');
            INSERT INTO team VALUES (10, 1, 'Fifth Settlement Sales', '2026-02-01T00:00:00');
            INSERT INTO team VALUES (20, 2, 'West Cairo Sales', '2026-02-01T00:00:00');
        """)
        conn.executemany(
            """INSERT INTO agent
                 (agent_id, team_id, full_name, role, email, password_hash, is_active)
               VALUES (?, ?, ?, ?, ?, ?, ?)""",
            [
                (1, None, "Karim El-Masry", "admin", "admin@nilecrest.eg", DEMO_HASH, 1),
                (2, None, "Salma Mansour", "branch_manager", "manager@nilecrest.eg", DEMO_HASH, 1),
                (3, 10, "Tarek Abdelrahman", "team_lead", "lead.cairo@nilecrest.eg", DEMO_HASH, 1),
                (4, 10, "Mona El-Sayed", "senior_broker", "senior.cairo@nilecrest.eg", DEMO_HASH, 1),
                (5, 10, "Ziad Hassan", "broker", "broker.cairo@nilecrest.eg", DEMO_HASH, 1),
                (6, 20, "Nourhan Adel", "broker", "broker.west@nilecrest.eg", DEMO_HASH, 1),
                (7, 10, "Former Broker", "broker", "inactive@nilecrest.eg", DEMO_HASH, 0),
            ],
        )
        conn.executemany(
            "INSERT INTO client (client_id, agent_id, name, phone, email, type) VALUES (?, ?, ?, ?, ?, ?)",
            [
                (1, 5, "Omar Fathy", "+201012345678", "omar@example.eg", "end_user"),
                (2, 4, "Dina Khalil", "+201122334455", "dina@invest.eg", "investor"),
                (3, 6, "Misr Holdings", "+201299887766", "corp@misrholdings.eg", "corporate"),
            ],
        )
        conn.executemany(
            "INSERT INTO project (project_id, owner_id, name) VALUES (?, ?, ?)",
            [
                (1, 10, "Villette"),
            ],
        )
        conn.executemany(
            "INSERT INTO location (location_id, city, area) VALUES (?, ?, ?)",
            [
                (1, "Cairo", "Fifth Settlement"),
            ],
        )
        conn.executemany(
            """INSERT INTO property
                 (property_id, agent_id, owner_id, project_id, location_id, type, category, area_sqm, price, finishing_level, status, delivery_date)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
            [
                (100, 4, 10, None, 1, "villa", "resale", "350.00", "10000000.00", "fully_finished", "sold", None),
                (101, 5, 10, 1, 1, "twin_house", "primary", "260.00", "5000000.00", "semi_finished", "sold", "2027-06-01"),
            ],
        )
        conn.executemany(
            """INSERT INTO deal
                 (deal_id, agent_id, client_id, property_id, deal_date, final_price, agency_commission, broker_commission)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?)""",
            [
                (10, 4, 1, 100, "2026-02-10", "10000000.00", "450000.00", "50000.00"),
                (11, 5, 1, 101, "2026-02-20", "5000000.00", "225000.00", "25000.00"),
            ],
        )
        conn.commit()
    return database


@pytest.fixture
def client(brokerage_db, monkeypatch):
    monkeypatch.setenv("JWT_SECRET", JWT_SECRET)

    def connect():
        raw = sqlite3.connect(brokerage_db, check_same_thread=False)
        raw.execute("PRAGMA foreign_keys = ON")
        raw.execute("ATTACH DATABASE ? AS dbo", (str(brokerage_db),))
        return TsqlCompatConnection(raw)

    app = create_app(conn_factory=connect)
    with TestClient(app) as test_client:
        yield test_client


def _auth_header(test_client: TestClient, email: str) -> dict[str, str]:
    response = test_client.post(
        "/api/auth/login",
        json={"email": email, "password": DEMO_PASSWORD},
    )
    assert response.status_code == 200, response.text
    token = response.json()["access_token"]
    return {"Authorization": f"Bearer {token}"}


def test_list_clients_returns_paginated_envelope_with_can_edit(client: TestClient):
    headers = _auth_header(client, "broker.cairo@nilecrest.eg")
    response = client.get("/api/clients", headers=headers)
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["total"] == 3
    assert [item["client_id"] for item in body["items"]] == [3, 2, 1]
    by_id = {item["client_id"]: item for item in body["items"]}
    assert by_id[1]["can_edit"] is True
    assert by_id[1]["agent_name"] == "Ziad Hassan"
    assert by_id[1]["team_id"] == 10
    assert by_id[1]["team_name"] == "Fifth Settlement Sales"
    assert by_id[2]["can_edit"] is False
    assert by_id[3]["can_edit"] is False


def test_list_clients_filters_search_and_phone_lookup(client: TestClient):
    headers = _auth_header(client, "lead.cairo@nilecrest.eg")

    # team_lead can_edit: own team (1, 2) True, other team (3) False
    all_res = client.get("/api/clients", headers=headers)
    assert all_res.status_code == 200
    by_id = {item["client_id"]: item for item in all_res.json()["items"]}
    assert by_id[1]["can_edit"] is True
    assert by_id[2]["can_edit"] is True
    assert by_id[3]["can_edit"] is False

    # Partial Egyptian local phone search (0101 -> +20101%)
    partial_phone = client.get("/api/clients", params={"q": "0101"}, headers=headers)
    assert partial_phone.status_code == 200
    assert [item["client_id"] for item in partial_phone.json()["items"]] == [1]

    # Partial email / name search
    email_search = client.get("/api/clients", params={"q": "invest.eg"}, headers=headers)
    assert email_search.status_code == 200
    assert [item["client_id"] for item in email_search.json()["items"]] == [2]

    # Exact phone lookup with local format normalized to E.164
    exact_phone = client.get("/api/clients", params={"phone": "01122334455"}, headers=headers)
    assert exact_phone.status_code == 200
    assert [item["client_id"] for item in exact_phone.json()["items"]] == [2]

    # Invalid exact phone format -> 422
    bad_phone = client.get("/api/clients", params={"phone": "not-a-phone"}, headers=headers)
    assert bad_phone.status_code == 422

    # Whitespace-only phone query param -> 422
    blank_phone = client.get("/api/clients", params={"phone": " "}, headers=headers)
    assert blank_phone.status_code == 422

    # Type & team_id filters
    corp = client.get("/api/clients", params={"type": "corporate", "team_id": 20}, headers=headers)
    assert corp.status_code == 200
    assert [item["client_id"] for item in corp.json()["items"]] == [3]


def test_get_client_detail_returns_recent_deals_and_404_when_missing(client: TestClient):
    headers = _auth_header(client, "senior.cairo@nilecrest.eg")

    res = client.get("/api/clients/1", headers=headers)
    assert res.status_code == 200, res.text
    detail = res.json()
    assert detail["client_id"] == 1
    assert detail["can_edit"] is False
    assert [d["deal_id"] for d in detail["recent_deals"]] == [11, 10]
    assert detail["recent_deals"][0]["property_title"] == "Villette · Twin House (Primary) · Fifth Settlement, Cairo"
    assert detail["recent_deals"][1]["property_title"] == "Villa (Resale) · Fifth Settlement, Cairo"
    assert detail["recent_deals"][0]["final_price"] == "5000000.00"

    missing = client.get("/api/clients/9999", headers=headers)
    assert missing.status_code == 404


def test_create_client_normalizes_phone_enforces_rbac_and_maps_duplicate_409(client: TestClient):
    broker_headers = _auth_header(client, "broker.cairo@nilecrest.eg")
    lead_headers = _auth_header(client, "lead.cairo@nilecrest.eg")
    admin_headers = _auth_header(client, "admin@nilecrest.eg")

    # Broker creates for self with local 01... phone -> normalized to +201...
    created = client.post(
        "/api/clients",
        headers=broker_headers,
        json={"name": "Sara Nabil", "phone": "010 5555 6666", "email": "", "type": "end_user"},
    )
    assert created.status_code == 201, created.text
    assert created.json()["phone"] == "+201055556666"
    assert created.json()["email"] is None
    assert created.json()["agent_id"] == 5

    # Duplicate phone -> 409 Conflict
    dup = client.post(
        "/api/clients",
        headers=broker_headers,
        json={"name": "Dup Sara", "phone": "+201055556666", "type": "investor"},
    )
    assert dup.status_code == 409
    assert "phone" in dup.json()["detail"].lower()

    # Invalid phone -> 422
    invalid = client.post(
        "/api/clients",
        headers=broker_headers,
        json={"name": "Bad Phone", "phone": "123", "type": "end_user"},
    )
    assert invalid.status_code == 422

    # Broker cannot create for another agent -> 403
    forbidden = client.post(
        "/api/clients",
        headers=broker_headers,
        json={"name": "Other Agent", "phone": "01055557777", "type": "end_user", "agent_id": 4},
    )
    assert forbidden.status_code == 403

    # Team lead can create for own team agent (4), forbidden for other team (6), 422 for inactive (7)
    lead_ok = client.post(
        "/api/clients",
        headers=lead_headers,
        json={"name": "Team Client", "phone": "01055558888", "type": "investor", "agent_id": 4},
    )
    assert lead_ok.status_code == 201
    assert lead_ok.json()["agent_id"] == 4

    lead_other_team = client.post(
        "/api/clients",
        headers=lead_headers,
        json={"name": "West Client", "phone": "01055559999", "type": "investor", "agent_id": 6},
    )
    assert lead_other_team.status_code == 403

    lead_inactive = client.post(
        "/api/clients",
        headers=lead_headers,
        json={"name": "Inactive Target", "phone": "01055550000", "type": "investor", "agent_id": 7},
    )
    assert lead_inactive.status_code == 422

    # Admin can create for any active agent (6)
    admin_ok = client.post(
        "/api/clients",
        headers=admin_headers,
        json={"name": "Admin Assigned", "phone": "01055551111", "type": "corporate", "agent_id": 6},
    )
    assert admin_ok.status_code == 201
    assert admin_ok.json()["agent_id"] == 6


def test_update_client_scoped_permissions_e164_and_conflict(client: TestClient):
    broker_headers = _auth_header(client, "broker.cairo@nilecrest.eg")
    lead_headers = _auth_header(client, "lead.cairo@nilecrest.eg")

    # Broker cannot edit senior_broker's client (2) -> 403
    forbidden = client.put(
        "/api/clients/2",
        headers=broker_headers,
        json={"name": "Hacked", "phone": "01122334455", "type": "investor"},
    )
    assert forbidden.status_code == 403

    # Missing client -> 404
    missing = client.put(
        "/api/clients/9999",
        headers=lead_headers,
        json={"name": "Ghost", "phone": "01122334499", "type": "end_user"},
    )
    assert missing.status_code == 404

    # Team lead cannot edit other team's client (3) -> 403
    other_team = client.put(
        "/api/clients/3",
        headers=lead_headers,
        json={"name": "Other", "phone": "01299887766", "type": "corporate"},
    )
    assert other_team.status_code == 403

    # Team lead can edit own team's client (1) and duplicate phone -> 409
    dup = client.put(
        "/api/clients/1",
        headers=lead_headers,
        json={"name": "Omar Fathy", "phone": "01122334455", "type": "end_user"},
    )
    assert dup.status_code == 409

    ok = client.put(
        "/api/clients/1",
        headers=lead_headers,
        json={"name": "Omar Fathy Updated", "phone": "01099998888", "email": "omar2@example.eg", "type": "investor"},
    )
    assert ok.status_code == 200, ok.text
    assert ok.json()["phone"] == "+201099998888"
    assert ok.json()["type"] == "investor"


def test_reassign_client_enforces_roles_active_target_and_team_scope(client: TestClient):
    broker_headers = _auth_header(client, "broker.cairo@nilecrest.eg")
    lead_headers = _auth_header(client, "lead.cairo@nilecrest.eg")
    manager_headers = _auth_header(client, "manager@nilecrest.eg")

    # Broker / Senior Broker forbidden -> 403
    assert client.patch("/api/clients/1/reassign", headers=broker_headers, json={"agent_id": 4}).status_code == 403

    # Missing client -> 404
    assert client.patch("/api/clients/9999/reassign", headers=manager_headers, json={"agent_id": 4}).status_code == 404

    # Missing target agent -> 404
    assert client.patch("/api/clients/1/reassign", headers=manager_headers, json={"agent_id": 9999}).status_code == 404

    # Inactive target agent -> 422
    assert client.patch("/api/clients/1/reassign", headers=manager_headers, json={"agent_id": 7}).status_code == 422

    # Team lead cannot reassign client from another team (3) -> 403
    assert client.patch("/api/clients/3/reassign", headers=lead_headers, json={"agent_id": 4}).status_code == 403

    # Team lead cannot reassign own-team client (1) to agent in another team (6) -> 403
    assert client.patch("/api/clients/1/reassign", headers=lead_headers, json={"agent_id": 6}).status_code == 403

    # Team lead can reassign own-team client (1) to active own-team agent (4) -> 200
    reassigned = client.patch("/api/clients/1/reassign", headers=lead_headers, json={"agent_id": 4})
    assert reassigned.status_code == 200, reassigned.text
    assert reassigned.json()["agent_id"] == 4
    assert reassigned.json()["agent_name"] == "Mona El-Sayed"

    # Branch manager can reassign across teams -> 200
    cross = client.patch("/api/clients/1/reassign", headers=manager_headers, json={"agent_id": 6})
    assert cross.status_code == 200, cross.text
    assert cross.json()["agent_id"] == 6
    assert cross.json()["team_id"] == 20
