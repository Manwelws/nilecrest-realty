"""Exercise authorization through HTTP with a database fixture."""

import sqlite3

import jwt
import pytest
from fastapi.testclient import TestClient

from backend.app.main import create_app

DEMO_PASSWORD = "DemoPass123!"
DEMO_HASH = "$2b$12$uoxUkJlj2kg0tbaI4jeH9uzl3NawYMarVZ5c5hJCZOVHYFHbnoQwq"
JWT_SECRET = "test-only-secret-for-the-authentication-suite"


@pytest.fixture
def organization_db(tmp_path):
    database = tmp_path / "organization.db"
    with sqlite3.connect(database) as conn:
        conn.executescript("""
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
            INSERT INTO branch VALUES (1, 'New Cairo HQ', 'Cairo', '2026-02-01T00:00:00');
            INSERT INTO branch VALUES (2, 'Sheikh Zayed', 'Giza', '2026-02-01T00:00:00');
            INSERT INTO team VALUES (10, 1, 'Fifth Settlement Sales', '2026-02-01T00:00:00');
            INSERT INTO team VALUES (11, 2, 'West Cairo Luxury', '2026-02-01T00:00:00');
        """)
        conn.executemany(
            """INSERT INTO agent
                 (agent_id, team_id, full_name, role, email, password_hash, is_active)
               VALUES (?, ?, ?, ?, ?, ?, ?)""",
            [
                (1, None, "Karim El-Masry", "admin", "admin@nilecrest.eg", DEMO_HASH, 1),
                (2, 10, "Ziad Hassan", "broker", "broker.cairo@nilecrest.eg", DEMO_HASH, 1),
                (3, 10, "Tarek Abdelrahman", "team_lead", "lead.cairo@nilecrest.eg", DEMO_HASH, 1),
                (4, 11, "Former Lead", "team_lead", "former@nilecrest.eg", DEMO_HASH, 0),
                (5, 11, "Farida Taha", "broker", "broker.zayed@nilecrest.eg", None, 1),
            ],
        )
    return database


@pytest.fixture
def client(organization_db, monkeypatch):
    monkeypatch.setenv("JWT_SECRET", JWT_SECRET)
    monkeypatch.setenv("JWT_ALGORITHM", "HS256")
    monkeypatch.setenv("JWT_EXPIRE_MINUTES", "480")

    def connect():
        conn = sqlite3.connect(":memory:", check_same_thread=False)
        conn.execute("ATTACH DATABASE ? AS dbo", (str(organization_db),))
        return conn

    return TestClient(create_app(conn_factory=connect))


def login(client, email, password=DEMO_PASSWORD):
    return client.post("/api/auth/login", json={"email": email, "password": password})


def test_brokerage_wide_agent_can_sign_in_and_load_their_profile(client):
    response = login(client, "ADMIN@nilecrest.eg")

    assert response.status_code == 200
    session = response.json()
    assert session["token_type"] == "bearer"
    expected_profile = {
        "agent_id": 1,
        "team_id": None,
        "team_name": None,
        "branch_id": None,
        "branch_name": None,
        "full_name": "Karim El-Masry",
        "role": "admin",
        "email": "admin@nilecrest.eg",
        "is_active": True,
        "created_at": "2026-02-01T00:00:00",
    }
    assert session["agent"] == expected_profile
    claims = jwt.decode(session["access_token"], JWT_SECRET, algorithms=["HS256"])
    assert claims["sub"] == "1"
    assert claims["role"] == "admin"
    assert claims["team_id"] is None
    assert claims["exp"] - claims["iat"] == 480 * 60

    profile = client.get(
        "/api/auth/me", headers={"Authorization": f"Bearer {session['access_token']}"}
    )
    assert profile.status_code == 200
    assert profile.json() == expected_profile


def test_broker_can_list_branches_and_their_team_counts(client):
    token = login(client, "broker.cairo@nilecrest.eg").json()["access_token"]

    response = client.get("/api/branches", headers={"Authorization": f"Bearer {token}"})

    assert response.status_code == 200
    assert [(branch["name"], branch["team_count"]) for branch in response.json()] == [
        ("New Cairo HQ", 1),
        ("Sheikh Zayed", 1),
    ]


def test_team_lookup_filters_by_branch_and_ignores_inactive_team_leads(client):
    token = login(client, "broker.cairo@nilecrest.eg").json()["access_token"]
    headers = {"Authorization": f"Bearer {token}"}

    response = client.get("/api/teams", headers=headers)
    assert response.status_code == 200
    assert [
        (team["name"], team["branch_name"], team["active_agent_count"], team["team_lead"])
        for team in response.json()
    ] == [
        ("Fifth Settlement Sales", "New Cairo HQ", 2, {"agent_id": 3, "full_name": "Tarek Abdelrahman"}),
        ("West Cairo Luxury", "Sheikh Zayed", 1, None),
    ]

    filtered = client.get("/api/teams", params={"branch_id": 2}, headers=headers)
    assert filtered.status_code == 200
    assert [team["team_id"] for team in filtered.json()] == [11]


def test_agent_lookup_filters_and_omits_credentials(client):
    token = login(client, "broker.cairo@nilecrest.eg").json()["access_token"]
    headers = {"Authorization": f"Bearer {token}"}

    response = client.get("/api/agents", headers=headers)
    assert response.status_code == 200
    assert [agent["agent_id"] for agent in response.json()] == [5, 4, 1, 3, 2]
    assert all("password_hash" not in agent for agent in response.json())

    for filters, expected_ids in [
        ({"is_active": False}, [4]),
        ({"team_id": 10}, [3, 2]),
        ({"branch_id": 1}, [3, 2]),
        ({"role": "admin"}, [1]),
        ({"q": "TAREK"}, [3]),
        ({"q": "BROKER."}, [5, 2]),
        ({"q": "%_["}, []),
        ({"q": "cairo", "team_id": 10, "branch_id": 1, "role": "broker", "is_active": True}, [2]),
    ]:
        filtered = client.get("/api/agents", params=filters, headers=headers)
        assert filtered.status_code == 200
        assert [agent["agent_id"] for agent in filtered.json()] == expected_ids


@pytest.mark.parametrize(
    ("email", "password"),
    [
        ("missing@nilecrest.eg", DEMO_PASSWORD),
        ("admin@nilecrest.eg", "incorrect"),
        ("admin@nilecrest.eg", "e" * 73),
        ("broker.zayed@nilecrest.eg", DEMO_PASSWORD),
    ],
)
def test_invalid_credentials_return_401(client, email, password):
    response = login(client, email, password)

    assert response.status_code == 401
    assert response.json() == {"detail": "Invalid email or password."}


def test_invalid_login_input_does_not_echo_password(client):
    password = "secret submitted in the wrong format"
    response = client.post(
        "/api/auth/login", json={"email": "admin@nilecrest.eg", "password": [password]}
    )

    assert response.status_code == 422
    assert password not in response.text
    assert "password" in response.text


def test_inactive_agent_cannot_sign_in(client):
    response = login(client, "former@nilecrest.eg")

    assert response.status_code == 403
    assert response.json() == {"detail": "Agent account is inactive"}


@pytest.mark.parametrize("path", ["/api/auth/me", "/api/branches", "/api/teams", "/api/agents"])
def test_protected_endpoints_require_a_bearer_token_even_without_a_database(path):
    def unavailable():
        raise AssertionError("A database connection was opened without a token")

    response = TestClient(create_app(conn_factory=unavailable)).get(path)

    assert response.status_code == 401
    assert response.headers["WWW-Authenticate"] == "Bearer"


def test_existing_token_stops_working_after_agent_is_offboarded(client, organization_db):
    token = login(client, "broker.cairo@nilecrest.eg").json()["access_token"]
    headers = {"Authorization": f"Bearer {token}"}
    with sqlite3.connect(organization_db) as conn:
        conn.execute("UPDATE agent SET is_active = 0 WHERE agent_id = ?", (2,))

    for path in ("/api/auth/me", "/api/branches", "/api/teams", "/api/agents"):
        response = client.get(path, headers=headers)
        assert response.status_code == 403
        assert response.json() == {"detail": "Agent account is inactive"}


def test_expired_token_is_rejected(client):
    token = jwt.encode(
        {"sub": "1", "iat": 100, "exp": 200}, JWT_SECRET, algorithm="HS256"
    )

    response = client.get("/api/auth/me", headers={"Authorization": f"Bearer {token}"})

    assert response.status_code == 401
