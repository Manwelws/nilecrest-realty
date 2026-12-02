"""HTTP seam tests for Sellers, Projects, and Locations endpoints."""

from __future__ import annotations

import json
import re
import sqlite3

import pyodbc
import pytest
from fastapi.testclient import TestClient

from backend.app.main import create_app

DEMO_PASSWORD = "DemoPass123!"
DEMO_HASH = "$2b$12$uoxUkJlj2kg0tbaI4jeH9uzl3NawYMarVZ5c5hJCZOVHYFHbnoQwq"
JWT_SECRET = "test-only-secret-for-sellers-projects-locations"

_TSQL_PAGINATION_RE = re.compile(
    r"OFFSET\s+CAST\(\?\s+AS\s+INT\)\s+ROWS\s+FETCH\s+NEXT\s+CAST\(\?\s+AS\s+INT\)\s+ROWS\s+ONLY",
    re.IGNORECASE,
)
_IDENTITY_BATCH_RE = re.compile(
    r"^\s*SET\s+NOCOUNT\s+ON\s*;\s*(.*?)\s*;\s*SELECT\s+CAST\(SCOPE_IDENTITY\(\)\s+AS\s+INT\)\s*;?\s*$",
    re.IGNORECASE | re.DOTALL,
)


def _is_json(value: str | None) -> int:
    if value is None:
        return 0
    try:
        json.loads(value)
    except (TypeError, ValueError):
        return 0
    return 1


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
            if "project.owner_id, project.name" in msg:
                raise pyodbc.IntegrityError(
                    "23000",
                    "[Microsoft][ODBC Driver 18 for SQL Server][SQL Server]"
                    "Violation of UNIQUE KEY constraint 'uq_project_owner_name'. (2627) (SQLExecDirectW)",
                ) from exc
            if "location.city, location.area" in msg:
                raise pyodbc.IntegrityError(
                    "23000",
                    "[Microsoft][ODBC Driver 18 for SQL Server][SQL Server]"
                    "Violation of UNIQUE KEY constraint 'uq_location_city_area'. (2627) (SQLExecDirectW)",
                ) from exc
            if "FOREIGN KEY constraint failed" in msg:
                raise pyodbc.IntegrityError(
                    "23000",
                    "[Microsoft][ODBC Driver 18 for SQL Server][SQL Server]"
                    'The INSERT statement conflicted with the FOREIGN KEY constraint "fk_project_owner". '
                    "(547) (SQLExecDirectW)",
                ) from exc
            raise
        return self

    def execute(self, sql: str, params=()):
        sql = sql.replace(" WITH (UPDLOCK, HOLDLOCK)", "")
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
    database = tmp_path / "brokerage.db"
    with sqlite3.connect(database) as conn:
        conn.create_function("ISJSON", 1, _is_json)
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
            CREATE TABLE owner_developer (
                owner_id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT NOT NULL COLLATE NOCASE,
                owner_type TEXT NOT NULL CHECK (owner_type IN ('developer', 'individual')),
                contact_details TEXT NOT NULL CHECK (ISJSON(contact_details) = 1),
                created_at TEXT NOT NULL DEFAULT '2026-02-01T00:00:00'
            );
            CREATE TABLE project (
                project_id INTEGER PRIMARY KEY AUTOINCREMENT,
                owner_id INTEGER NOT NULL REFERENCES owner_developer(owner_id),
                name TEXT NOT NULL COLLATE NOCASE,
                created_at TEXT NOT NULL DEFAULT '2026-02-01T00:00:00',
                UNIQUE (owner_id, name)
            );
            CREATE TABLE location (
                location_id INTEGER PRIMARY KEY AUTOINCREMENT,
                city TEXT NOT NULL COLLATE NOCASE,
                area TEXT NOT NULL COLLATE NOCASE,
                created_at TEXT NOT NULL DEFAULT '2026-02-01T00:00:00',
                UNIQUE (city, area)
            );
            CREATE TABLE property (
                property_id INTEGER PRIMARY KEY AUTOINCREMENT,
                project_id INTEGER REFERENCES project(project_id),
                owner_id INTEGER NOT NULL REFERENCES owner_developer(owner_id),
                location_id INTEGER NOT NULL REFERENCES location(location_id),
                category TEXT NOT NULL
            );

            INSERT INTO branch VALUES (1, 'New Cairo HQ', 'Cairo', '2026-02-01T00:00:00');
            INSERT INTO team VALUES (10, 1, 'Fifth Settlement Sales', '2026-02-01T00:00:00');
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
            ],
        )
        conn.executemany(
            "INSERT INTO owner_developer (owner_id, name, owner_type, contact_details) VALUES (?, ?, ?, ?)",
            [
                (
                    1,
                    "Emaar Misr",
                    "developer",
                    json.dumps({
                        "phone": "+201001110001",
                        "email": "sales@emaarmisr.eg",
                        "address": "Uptown Cairo, Mokattam, Cairo",
                    }),
                ),
                (
                    2,
                    "SODIC",
                    "developer",
                    json.dumps({
                        "phone": "+201001110002",
                        "email": "brokerage@sodic.eg",
                        "address": "Sheikh Zayed",
                    }),
                ),
                (
                    3,
                    "Hossam El-Din Mansour",
                    "individual",
                    json.dumps({
                        "phone": "+201223344551",
                        "email": "hossam.mansour@example.eg",
                        "address": "14 Road 9, Maadi, Cairo",
                    }),
                ),
            ],
        )
        conn.executemany(
            "INSERT INTO project (project_id, owner_id, name) VALUES (?, ?, ?)",
            [
                (1, 1, "Mivida"),
                (2, 1, "Marassi"),
                (3, 2, "Villette"),
            ],
        )
        conn.executemany(
            "INSERT INTO location (location_id, city, area) VALUES (?, ?, ?)",
            [
                (1, "Cairo", "Fifth Settlement"),
                (2, "Cairo", "Maadi"),
                (3, "Giza", "Sheikh Zayed"),
            ],
        )
        conn.execute(
            "INSERT INTO property (property_id, project_id, owner_id, location_id, category) VALUES (?, ?, ?, ?, ?)",
            (1, 1, 1, 1, "primary"),
        )
    return database


@pytest.fixture
def client(brokerage_db, monkeypatch):
    monkeypatch.setenv("JWT_SECRET", JWT_SECRET)
    monkeypatch.setenv("JWT_ALGORITHM", "HS256")
    monkeypatch.setenv("JWT_EXPIRE_MINUTES", "480")

    def connect():
        conn = sqlite3.connect(":memory:", check_same_thread=False)
        conn.create_function("ISJSON", 1, _is_json)
        conn.execute("PRAGMA foreign_keys = ON")
        conn.execute("ATTACH DATABASE ? AS dbo", (str(brokerage_db),))
        return TsqlCompatConnection(conn)

    return TestClient(create_app(conn_factory=connect))


def auth_headers(client: TestClient, email: str) -> dict[str, str]:
    resp = client.post("/api/auth/login", json={"email": email, "password": DEMO_PASSWORD})
    assert resp.status_code == 200
    return {"Authorization": f"Bearer {resp.json()['access_token']}"}


def test_sellers_list_supports_search_filter_and_pagination(client: TestClient):
    headers = auth_headers(client, "broker.cairo@nilecrest.eg")

    resp = client.get("/api/sellers", headers=headers)
    assert resp.status_code == 200
    body = resp.json()
    assert body["total"] == 3
    assert body["limit"] == 50
    assert body["offset"] == 0
    assert [s["name"] for s in body["items"]] == [
        "Emaar Misr",
        "Hossam El-Din Mansour",
        "SODIC",
    ]
    assert body["items"][0]["contact_details"] == {
        "phone": "+201001110001",
        "email": "sales@emaarmisr.eg",
        "address": "Uptown Cairo, Mokattam, Cairo",
    }

    filtered = client.get(
        "/api/sellers",
        params={"owner_type": "developer", "q": "emaar"},
        headers=headers,
    )
    assert filtered.status_code == 200
    assert filtered.json()["total"] == 1
    assert [s["owner_id"] for s in filtered.json()["items"]] == [1]

    paged = client.get(
        "/api/sellers",
        params={"limit": 1, "offset": 1},
        headers=headers,
    )
    assert paged.status_code == 200
    assert paged.json()["total"] == 3
    assert paged.json()["limit"] == 1
    assert paged.json()["offset"] == 1
    assert [s["name"] for s in paged.json()["items"]] == ["Hossam El-Din Mansour"]

    assert client.get("/api/sellers", params={"limit": 0}, headers=headers).status_code == 422
    assert client.get("/api/sellers", params={"limit": 201}, headers=headers).status_code == 422
    assert client.get("/api/sellers", params={"offset": -1}, headers=headers).status_code == 422


def test_create_seller_enforces_rbac_normalizes_phone_and_validates_email(client: TestClient):
    broker_headers = auth_headers(client, "broker.cairo@nilecrest.eg")
    forbidden = client.post(
        "/api/sellers",
        json={
            "name": "Palm Hills",
            "owner_type": "developer",
            "contact_details": {"phone": "01012345678", "email": "sales@palmhills.eg"},
        },
        headers=broker_headers,
    )
    assert forbidden.status_code == 403

    senior_headers = auth_headers(client, "senior.cairo@nilecrest.eg")
    created = client.post(
        "/api/sellers",
        json={
            "name": "  Palm Hills Developments  ",
            "owner_type": "developer",
            "contact_details": {
                "phone": "010-1234-5678",
                "email": "partners@palmhills.eg",
                "address": "  Smart Village, Giza  ",
            },
        },
        headers=senior_headers,
    )
    assert created.status_code == 201
    seller = created.json()
    assert seller["name"] == "Palm Hills Developments"
    assert seller["owner_type"] == "developer"
    assert seller["contact_details"] == {
        "phone": "+201012345678",
        "email": "partners@palmhills.eg",
        "address": "Smart Village, Giza",
    }

    bad_phone = client.post(
        "/api/sellers",
        json={
            "name": "Bad Phone Seller",
            "owner_type": "individual",
            "contact_details": {"phone": "123", "email": "bad@example.eg"},
        },
        headers=senior_headers,
    )
    assert bad_phone.status_code == 422

    bad_email = client.post(
        "/api/sellers",
        json={
            "name": "Bad Email Seller",
            "owner_type": "individual",
            "contact_details": {"phone": "01012345678", "email": "not-an-email"},
        },
        headers=senior_headers,
    )
    assert bad_email.status_code == 422

    bad_owner_type = client.post(
        "/api/sellers",
        json={
            "name": "Invalid Type Seller",
            "owner_type": "corporate",
            "contact_details": {"phone": "01012345678", "email": "corp@example.eg"},
        },
        headers=senior_headers,
    )
    assert bad_owner_type.status_code == 422


def test_update_seller_blocks_developer_to_individual_when_projects_exist(client: TestClient):
    broker_headers = auth_headers(client, "broker.cairo@nilecrest.eg")
    assert (
        client.put(
            "/api/sellers/1",
            json={
                "name": "Emaar Misr",
                "owner_type": "developer",
                "contact_details": {"phone": "+201001110001", "email": "sales@emaarmisr.eg"},
            },
            headers=broker_headers,
        ).status_code
        == 403
    )

    lead_headers = auth_headers(client, "lead.cairo@nilecrest.eg")
    assert (
        client.put(
            "/api/sellers/999",
            json={
                "name": "Missing",
                "owner_type": "individual",
                "contact_details": {"phone": "+201001110001", "email": "a@b.eg"},
            },
            headers=lead_headers,
        ).status_code
        == 404
    )

    conflict = client.put(
        "/api/sellers/1",
        json={
            "name": "Emaar Misr",
            "owner_type": "individual",
            "contact_details": {"phone": "+201001110001", "email": "sales@emaarmisr.eg"},
        },
        headers=lead_headers,
    )
    assert conflict.status_code == 409
    assert "project" in conflict.json()["detail"].lower()

    updated = client.put(
        "/api/sellers/3",
        json={
            "name": "Hossam Mansour",
            "owner_type": "individual",
            "contact_details": {"phone": "01223344551", "email": "hossam@example.eg", "address": ""},
        },
        headers=lead_headers,
    )
    assert updated.status_code == 200
    assert updated.json()["name"] == "Hossam Mansour"
    assert updated.json()["contact_details"] == {
        "phone": "+201223344551",
        "email": "hossam@example.eg",
        "address": None,
    }


def test_projects_list_filter_create_and_update_invariants(client: TestClient):
    broker_headers = auth_headers(client, "broker.cairo@nilecrest.eg")
    listed = client.get("/api/projects", headers=broker_headers)
    assert listed.status_code == 200
    assert listed.json()["total"] == 3
    assert [
        (p["name"], p["owner_name"]) for p in listed.json()["items"]
    ] == [
        ("Marassi", "Emaar Misr"),
        ("Mivida", "Emaar Misr"),
        ("Villette", "SODIC"),
    ]

    by_owner = client.get(
        "/api/projects",
        params={"owner_id": 1, "q": "miv"},
        headers=broker_headers,
    )
    assert by_owner.status_code == 200
    assert by_owner.json()["total"] == 1
    assert by_owner.json()["items"][0]["project_id"] == 1

    assert (
        client.post(
            "/api/projects",
            json={"owner_id": 1, "name": "Belle Vie"},
            headers=broker_headers,
        ).status_code
        == 403
    )

    senior_headers = auth_headers(client, "senior.cairo@nilecrest.eg")
    created = client.post(
        "/api/projects",
        json={"owner_id": 2, "name": "  Eastown  "},
        headers=senior_headers,
    )
    assert created.status_code == 201
    assert created.json()["name"] == "Eastown"
    assert created.json()["owner_name"] == "SODIC"

    dup = client.post(
        "/api/projects",
        json={"owner_id": 1, "name": "mivida"},
        headers=senior_headers,
    )
    assert dup.status_code == 409
    assert dup.json()["error_code"] == "DUPLICATE_ENTRY"
    assert dup.json()["constraint"] == "uq_project_owner_name"

    bad_fk = client.post(
        "/api/projects",
        json={"owner_id": 9999, "name": "Ghost Project"},
        headers=senior_headers,
    )
    assert bad_fk.status_code == 400
    assert bad_fk.json()["error_code"] == "INVALID_REFERENCE"

    assert (
        client.put(
            "/api/projects/999",
            json={"owner_id": 1, "name": "Missing"},
            headers=senior_headers,
        ).status_code
        == 404
    )

    # Project 1 (Mivida, owner_id=1) is referenced by Primary Property 1 -> changing owner_id returns 409
    owner_change_conflict = client.put(
        "/api/projects/1",
        json={"owner_id": 2, "name": "Mivida"},
        headers=senior_headers,
    )
    assert owner_change_conflict.status_code == 409
    assert (
        owner_change_conflict.json()["detail"]
        == "Cannot change Project Seller while Primary Properties reference this Project."
    )

    # Renaming Project 1 while keeping same owner_id=1 succeeds
    renamed = client.put(
        "/api/projects/1",
        json={"owner_id": 1, "name": "Mivida Gardens"},
        headers=senior_headers,
    )
    assert renamed.status_code == 200
    assert renamed.json()["name"] == "Mivida Gardens"

    # Project 2 (Marassi) has no referencing properties -> changing owner_id succeeds
    reassigned = client.put(
        "/api/projects/2",
        json={"owner_id": 2, "name": "Marassi North"},
        headers=senior_headers,
    )
    assert reassigned.status_code == 200
    assert reassigned.json()["owner_id"] == 2
    assert reassigned.json()["owner_name"] == "SODIC"


def test_locations_list_filter_create_update_and_duplicate_conflict(client: TestClient):
    broker_headers = auth_headers(client, "broker.cairo@nilecrest.eg")
    listed = client.get("/api/locations", headers=broker_headers)
    assert listed.status_code == 200
    assert listed.json()["total"] == 3
    assert [
        (loc["city"], loc["area"]) for loc in listed.json()["items"]
    ] == [
        ("Cairo", "Fifth Settlement"),
        ("Cairo", "Maadi"),
        ("Giza", "Sheikh Zayed"),
    ]

    by_city = client.get(
        "/api/locations",
        params={"city": "cairo", "q": "maa"},
        headers=broker_headers,
    )
    assert by_city.status_code == 200
    assert by_city.json()["total"] == 1
    assert by_city.json()["items"][0]["location_id"] == 2

    assert (
        client.post(
            "/api/locations",
            json={"city": "Cairo", "area": "Zamalek"},
            headers=broker_headers,
        ).status_code
        == 403
    )

    admin_headers = auth_headers(client, "admin@nilecrest.eg")
    created = client.post(
        "/api/locations",
        json={"city": "  Cairo  ", "area": "  Zamalek  "},
        headers=admin_headers,
    )
    assert created.status_code == 201
    assert created.json()["city"] == "Cairo"
    assert created.json()["area"] == "Zamalek"

    dup = client.post(
        "/api/locations",
        json={"city": "cairo", "area": "maadi"},
        headers=admin_headers,
    )
    assert dup.status_code == 409
    assert dup.json()["error_code"] == "DUPLICATE_ENTRY"
    assert dup.json()["constraint"] == "uq_location_city_area"

    assert (
        client.put(
            "/api/locations/999",
            json={"city": "Cairo", "area": "Heliopolis"},
            headers=admin_headers,
        ).status_code
        == 404
    )

    updated = client.put(
        f"/api/locations/{created.json()['location_id']}",
        json={"city": "Cairo", "area": "Zamalek Island"},
        headers=admin_headers,
    )
    assert updated.status_code == 200
    assert updated.json()["area"] == "Zamalek Island"

    dup_update = client.put(
        f"/api/locations/{created.json()['location_id']}",
        json={"city": "Cairo", "area": "Maadi"},
        headers=admin_headers,
    )
    assert dup_update.status_code == 409
    assert dup_update.json()["constraint"] == "uq_location_city_area"


@pytest.mark.parametrize("path", ["/api/sellers", "/api/projects", "/api/locations"])
def test_catalog_endpoints_require_authentication(client: TestClient, path: str):
    assert client.get(path).status_code == 401


def test_update_project_owner_guard_only_blocks_primary_properties(client: TestClient, brokerage_db):
    with sqlite3.connect(brokerage_db) as conn:
        conn.execute(
            "INSERT INTO property (property_id, project_id, owner_id, location_id, category) VALUES (?, ?, ?, ?, ?)",
            (2, 3, 2, 1, "resale"),
        )

    senior_headers = auth_headers(client, "senior.cairo@nilecrest.eg")

    # Project 1 has a Primary Property -> changing owner_id is rejected with 409
    primary_conflict = client.put(
        "/api/projects/1",
        json={"owner_id": 2, "name": "Mivida"},
        headers=senior_headers,
    )
    assert primary_conflict.status_code == 409
    assert (
        primary_conflict.json()["detail"]
        == "Cannot change Project Seller while Primary Properties reference this Project."
    )

    # Project 3 only has a Resale Property -> changing owner_id is allowed
    resale_allowed = client.put(
        "/api/projects/3",
        json={"owner_id": 1, "name": "Villette"},
        headers=senior_headers,
    )
    assert resale_allowed.status_code == 200
    assert resale_allowed.json()["owner_id"] == 1
    assert resale_allowed.json()["owner_name"] == "Emaar Misr"


def test_branch_manager_can_create_and_update_sellers_projects_and_locations(client: TestClient):
    manager_headers = auth_headers(client, "manager@nilecrest.eg")

    created_seller = client.post(
        "/api/sellers",
        json={
            "name": "Mountain View",
            "owner_type": "developer",
            "contact_details": {"phone": "01055667788", "email": "sales@mountainview.eg"},
        },
        headers=manager_headers,
    )
    assert created_seller.status_code == 201
    seller_id = created_seller.json()["owner_id"]

    updated_seller = client.put(
        f"/api/sellers/{seller_id}",
        json={
            "name": "Mountain View Egypt",
            "owner_type": "developer",
            "contact_details": {"phone": "01055667788", "email": "partners@mountainview.eg"},
        },
        headers=manager_headers,
    )
    assert updated_seller.status_code == 200
    assert updated_seller.json()["name"] == "Mountain View Egypt"

    created_project = client.post(
        "/api/projects",
        json={"owner_id": seller_id, "name": "iCity"},
        headers=manager_headers,
    )
    assert created_project.status_code == 201
    project_id = created_project.json()["project_id"]

    updated_project = client.put(
        f"/api/projects/{project_id}",
        json={"owner_id": seller_id, "name": "iCity New Cairo"},
        headers=manager_headers,
    )
    assert updated_project.status_code == 200
    assert updated_project.json()["name"] == "iCity New Cairo"

    created_location = client.post(
        "/api/locations",
        json={"city": "Alexandria", "area": "Smouha"},
        headers=manager_headers,
    )
    assert created_location.status_code == 201
    location_id = created_location.json()["location_id"]

    updated_location = client.put(
        f"/api/locations/{location_id}",
        json={"city": "Alexandria", "area": "Kafr Abdo"},
        headers=manager_headers,
    )
    assert updated_location.status_code == 200
    assert updated_location.json()["area"] == "Kafr Abdo"
