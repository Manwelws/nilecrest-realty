"""HTTP seam tests for the Finalized Deals ledger and atomic sale closure."""

from __future__ import annotations

import sqlite3
from contextlib import closing
from datetime import date
from decimal import Decimal, ROUND_HALF_UP

import pyodbc
import pytest
from fastapi.testclient import TestClient

from backend.app.main import create_app
from backend.tests.test_clients import (
    JWT_SECRET,
    TsqlCompatConnection,
    TsqlCompatCursor,
    _auth_header,
    brokerage_db,
)


def _calc_commission(final_price: str, rate: str) -> str:
    amount = (Decimal(str(final_price)) * Decimal(rate)).quantize(
        Decimal("0.01"), rounding=ROUND_HALF_UP
    )
    return str(amount)


class DealCursor(TsqlCompatCursor):
    def execute(self, sql: str, params=()):
        sql = sql.replace(" WITH (UPDLOCK, HOLDLOCK)", "")
        params = tuple(
            str(value) if isinstance(value, (Decimal, date)) else value
            for value in params
        )
        try:
            if sql.rstrip().endswith("SELECT CAST(SCOPE_IDENTITY() AS INT)"):
                if sql.strip() != "SELECT CAST(SCOPE_IDENTITY() AS INT)":
                    sql = sql.split("SET NOCOUNT ON;")[1].split(";")[0]
                    super().execute(sql, params)
                    params = ()
                sql = "SELECT CAST(SCOPE_IDENTITY() AS INT)"

            return super().execute(sql, params)
        except sqlite3.IntegrityError as exc:
            msg = str(exc)
            if "deal.property_id" in msg or "UNIQUE constraint failed: deal.property_id" in msg:
                raise pyodbc.IntegrityError(
                    "23000",
                    "[Microsoft][ODBC Driver 18 for SQL Server][SQL Server]"
                    "Violation of UNIQUE KEY constraint 'uq_deal_property'. (2627) (SQLExecDirectW)",
                ) from exc
            if "TRIGGER_50002" in msg:
                raise pyodbc.IntegrityError(
                    "42000",
                    "[Microsoft][ODBC Driver 18 for SQL Server][SQL Server]"
                    "Cannot create deal: property status must be available or reserved. (50002) (SQLExecDirectW)",
                ) from exc
            if "chk_deal_final_price" in msg or "CHECK constraint failed: final_price" in msg:
                raise pyodbc.IntegrityError(
                    "23000",
                    "[Microsoft][ODBC Driver 18 for SQL Server][SQL Server]"
                    'The INSERT statement conflicted with the CHECK constraint "chk_deal_final_price". '
                    "(547) (SQLExecDirectW)",
                ) from exc
            raise


class DealConnection(TsqlCompatConnection):
    def cursor(self):
        return DealCursor(self._inner.cursor())


@pytest.fixture
def deals_api(brokerage_db, monkeypatch):
    monkeypatch.setenv("JWT_SECRET", JWT_SECRET)
    with closing(sqlite3.connect(brokerage_db)) as db:
        db.executescript("""
            ALTER TABLE property ADD [view] TEXT;
            ALTER TABLE property ADD last_updated TEXT NOT NULL DEFAULT '2026-02-01T00:00:00';
            CREATE TABLE owner_developer (owner_id INTEGER PRIMARY KEY, name TEXT, owner_type TEXT);
            INSERT INTO owner_developer VALUES (10, 'Nile Development', 'developer');
            INSERT INTO owner_developer VALUES (11, 'Farida Salem', 'individual');

            INSERT INTO property (
                property_id, agent_id, owner_id, project_id, location_id, type, category,
                area_sqm, price, [view], finishing_level, status, delivery_date
            ) VALUES
                (102, 5, 11, NULL, 1, 'villa', 'resale', '300.50', '7500000.00', 'Park', 'furnished', 'available', NULL),
                (103, 6, 11, NULL, 1, 'apartment', 'resale', '180.00', '4200000.00', 'Nile', 'fully_finished', 'reserved', NULL),
                (104, 6, 10, 1, 1, 'duplex', 'primary', '240.00', '6000000.00', 'Garden', 'semi_finished', 'sold', '2027-09-01'),
                (105, 5, 11, NULL, 1, 'studio', 'resale', '75.00', '1800000.00', 'Street', 'core_and_shell', 'off_market', NULL),
                (106, 3, 11, NULL, 1, 'penthouse', 'resale', '320.00', '9200000.00', 'Lake', 'furnished', 'sold', NULL);

            CREATE TABLE deal_new (
                deal_id INTEGER PRIMARY KEY AUTOINCREMENT,
                agent_id INTEGER NOT NULL REFERENCES agent(agent_id),
                client_id INTEGER NOT NULL REFERENCES client(client_id),
                property_id INTEGER NOT NULL UNIQUE REFERENCES property(property_id),
                deal_date TEXT NOT NULL,
                final_price NUMERIC NOT NULL CHECK (final_price > 0),
                agency_commission NUMERIC NOT NULL DEFAULT 0,
                broker_commission NUMERIC NOT NULL DEFAULT 0,
                created_at TEXT NOT NULL DEFAULT '2026-02-01T00:00:00'
            );
            INSERT INTO deal_new (
                deal_id, agent_id, client_id, property_id, deal_date, final_price, agency_commission, broker_commission, created_at
            )
            SELECT deal_id, agent_id, client_id, property_id, deal_date, final_price, agency_commission, broker_commission, created_at
            FROM deal;
            DROP TABLE deal;
            ALTER TABLE deal_new RENAME TO deal;

            INSERT INTO deal (
                deal_id, agent_id, client_id, property_id, deal_date, final_price, agency_commission, broker_commission
            ) VALUES
                (12, 6, 3, 104, '2026-02-25', '6000000.00', '270000.00', '30000.00'),
                (13, 6, 3, 106, '2026-02-26', '9200000.00', '414000.00', '46000.00');

            CREATE TRIGGER trg_deal_after_insert
            AFTER INSERT ON deal
            BEGIN
                SELECT CASE
                    WHEN NOT EXISTS (
                        SELECT 1 FROM property
                        WHERE property_id = NEW.property_id
                          AND status IN ('available', 'reserved')
                    )
                    THEN RAISE(ABORT, 'TRIGGER_50002')
                END;
                UPDATE property
                SET status = 'sold'
                WHERE property_id = NEW.property_id;
                UPDATE deal
                SET agency_commission = calc_commission(NEW.final_price, '0.045'),
                    broker_commission = calc_commission(NEW.final_price, '0.005')
                WHERE deal_id = NEW.deal_id;
            END;
        """)
        db.commit()

    def connect():
        db = sqlite3.connect(brokerage_db, check_same_thread=False)
        db.execute("PRAGMA foreign_keys = ON")
        db.create_function("calc_commission", 2, _calc_commission)
        db.execute("ATTACH DATABASE ? AS dbo", (str(brokerage_db),))
        return DealConnection(db)

    with TestClient(create_app(conn_factory=connect)) as client:
        yield client


def test_list_and_get_deals_enforce_rbac_scoping_ordering_and_filters(deals_api: TestClient):
    broker = _auth_header(deals_api, "broker.cairo@nilecrest.eg")  # agent 5, team 10
    west_broker = _auth_header(deals_api, "broker.west@nilecrest.eg")  # agent 6, team 20
    lead = _auth_header(deals_api, "lead.cairo@nilecrest.eg")  # agent 3, team 10
    senior = _auth_header(deals_api, "senior.cairo@nilecrest.eg")  # agent 4, team 10
    manager = _auth_header(deals_api, "manager@nilecrest.eg")

    # Broker 5 sees deal 11 (self closing/prop/client) and deal 10 (client 1 belongs to agent 5), ordered deal_date DESC, deal_id DESC
    res_broker = deals_api.get("/api/deals", headers=broker)
    assert res_broker.status_code == 200, res_broker.text
    body = res_broker.json()
    assert body["total"] == 2
    assert [item["deal_id"] for item in body["items"]] == [11, 10]
    assert body["items"][0]["final_price"] == "5000000.00"
    assert body["items"][0]["agency_commission"] == "225000.00"
    assert body["items"][0]["broker_commission"] == "25000.00"

    # Team Lead 3 (team 10) sees deals 13 (property agent 3 in team 10), 11, 10 — not 12 (all team 20)
    res_lead = deals_api.get("/api/deals", headers=lead)
    assert res_lead.status_code == 200, res_lead.text
    assert [item["deal_id"] for item in res_lead.json()["items"]] == [13, 11, 10]

    # Senior Broker 4 and Branch Manager 2 see all 4 deals
    res_senior = deals_api.get("/api/deals", headers=senior)
    assert res_senior.status_code == 200
    assert [item["deal_id"] for item in res_senior.json()["items"]] == [13, 12, 11, 10]

    res_manager = deals_api.get(
        "/api/deals",
        params={"agent_id": 6, "date_from": "2026-02-26", "limit": 1, "offset": 0},
        headers=manager,
    )
    assert res_manager.status_code == 200
    assert res_manager.json()["total"] == 1
    assert [item["deal_id"] for item in res_manager.json()["items"]] == [13]

    # GET /api/deals/{deal_id} enforces 403/404
    assert deals_api.get("/api/deals/12", headers=broker).status_code == 403
    assert deals_api.get("/api/deals/12", headers=west_broker).status_code == 200
    assert deals_api.get("/api/deals/12", headers=lead).status_code == 403
    assert deals_api.get("/api/deals/13", headers=lead).status_code == 200
    assert deals_api.get("/api/deals/999", headers=manager).status_code == 404


def test_create_deal_is_atomic_supports_cross_agent_and_enforces_override_rbac(
    deals_api: TestClient, monkeypatch: pytest.MonkeyPatch,
):
    broker = _auth_header(deals_api, "broker.cairo@nilecrest.eg")  # agent 5
    lead = _auth_header(deals_api, "lead.cairo@nilecrest.eg")  # agent 3
    manager = _auth_header(deals_api, "manager@nilecrest.eg")  # agent 2

    executed_sql: list[str] = []
    orig_execute = DealCursor.execute

    def spy_execute(self, sql: str, params=()):
        executed_sql.append(sql)
        return orig_execute(self, sql, params)

    monkeypatch.setattr(DealCursor, "execute", spy_execute)

    # Cross-agent deal: agent 5 closes reserved property 103 (agent 6) for client 2 (agent 4)
    created = deals_api.post(
        "/api/deals",
        json={
            "property_id": 103,
            "client_id": 2,
            "deal_date": "2026-03-01",
            "final_price": "987654321.49",
        },
        headers=broker,
    )
    assert created.status_code == 201, created.text
    deal = created.json()
    assert deal["agent_id"] == 5
    assert deal["property_agent_id"] == 6
    assert deal["client_agent_id"] == 4
    assert deal["final_price"] == "987654321.49"
    assert deal["agency_commission"] == "44444444.47"
    assert deal["broker_commission"] == "4938271.61"

    assert any("FROM dbo.property WITH (UPDLOCK, HOLDLOCK)" in s for s in executed_sql)
    insert_sql = next(s for s in executed_sql if "INSERT INTO dbo.deal" in s)
    assert "agency_commission" not in insert_sql
    assert "broker_commission" not in insert_sql
    assert "SELECT CAST(SCOPE_IDENTITY() AS INT)" in insert_sql

    prop_after = deals_api.get("/api/properties/103", headers=broker)
    assert prop_after.status_code == 200
    assert prop_after.json()["status"] == "sold"

    # Non-managers cannot override agent_id; commissions in payload are rejected
    assert deals_api.post(
        "/api/deals",
        json={"property_id": 102, "client_id": 1, "deal_date": "2026-03-02", "final_price": "100.00", "agent_id": 6},
        headers=lead,
    ).status_code == 403
    assert deals_api.post(
        "/api/deals",
        json={
            "property_id": 102,
            "client_id": 1,
            "deal_date": "2026-03-02",
            "final_price": "100.00",
            "agency_commission": "4.50",
        },
        headers=broker,
    ).status_code == 422

    # Missing/inactive agent, missing property, missing client
    assert deals_api.post(
        "/api/deals",
        json={"property_id": 102, "client_id": 1, "deal_date": "2026-03-02", "final_price": "100.00", "agent_id": 999},
        headers=manager,
    ).status_code == 404
    assert deals_api.post(
        "/api/deals",
        json={"property_id": 102, "client_id": 1, "deal_date": "2026-03-02", "final_price": "100.00", "agent_id": 7},
        headers=manager,
    ).status_code == 422
    assert deals_api.post(
        "/api/deals",
        json={"property_id": 999, "client_id": 1, "deal_date": "2026-03-02", "final_price": "100.00"},
        headers=manager,
    ).status_code == 404
    assert deals_api.post(
        "/api/deals",
        json={"property_id": 102, "client_id": 999, "deal_date": "2026-03-02", "final_price": "100.00"},
        headers=manager,
    ).status_code == 404

    # Manager overrides agent_id=6 on available property 102
    override = deals_api.post(
        "/api/deals",
        json={
            "property_id": 102,
            "client_id": 1,
            "deal_date": "2026-03-02",
            "final_price": "7500000.00",
            "agent_id": 6,
        },
        headers=manager,
    )
    assert override.status_code == 201, override.text
    assert override.json()["agent_id"] == 6
    assert override.json()["agency_commission"] == "337500.00"
    assert override.json()["broker_commission"] == "37500.00"


def test_create_deal_maps_sql_errors_and_rolls_back_on_failure(
    deals_api: TestClient, monkeypatch: pytest.MonkeyPatch,
):
    broker = _auth_header(deals_api, "broker.cairo@nilecrest.eg")

    # 2627 uq_deal_property on already-sold property 100 -> 409 Conflict
    dup = deals_api.post(
        "/api/deals",
        json={"property_id": 100, "client_id": 1, "deal_date": "2026-03-03", "final_price": "1000000.00"},
        headers=broker,
    )
    assert dup.status_code == 409, dup.text
    assert dup.json()["error_code"] == "DUPLICATE_ENTRY"
    assert dup.json()["constraint"] == "uq_deal_property"

    # 50002 trg_deal_after_insert on off_market property 105 -> 409 Conflict
    off_market = deals_api.post(
        "/api/deals",
        json={"property_id": 105, "client_id": 1, "deal_date": "2026-03-03", "final_price": "1000000.00"},
        headers=broker,
    )
    assert off_market.status_code == 409, off_market.text
    assert off_market.json()["error_code"] == "PROPERTY_NOT_SELLABLE"

    # Non-positive final_price rejected by request validation -> 422
    assert deals_api.post(
        "/api/deals",
        json={"property_id": 102, "client_id": 1, "deal_date": "2026-03-03", "final_price": "0.00"},
        headers=broker,
    ).status_code == 422

    # 547 chk_deal_final_price from SQL Server -> 422 CHECK_VIOLATION and property stays available
    orig_execute = DealCursor.execute

    def raise_chk_on_insert(self, sql: str, params=()):
        if "INSERT INTO dbo.deal" in sql:
            raise pyodbc.IntegrityError(
                "23000",
                '[Microsoft][ODBC Driver 18 for SQL Server][SQL Server]'
                'The INSERT statement conflicted with the CHECK constraint "chk_deal_final_price". (547) (SQLExecDirectW)',
            )
        return orig_execute(self, sql, params)

    with monkeypatch.context() as mp:
        mp.setattr(DealCursor, "execute", raise_chk_on_insert)
        chk = deals_api.post(
            "/api/deals",
            json={"property_id": 102, "client_id": 1, "deal_date": "2026-03-03", "final_price": "1000000.00"},
            headers=broker,
        )
    assert chk.status_code == 422, chk.text
    assert chk.json()["error_code"] == "CHECK_VIOLATION"
    assert chk.json()["constraint"] == "chk_deal_final_price"

    assert deals_api.get("/api/properties/102", headers=broker).json()["status"] == "available"
