"""HTTP seam tests for the role-scoped Brokerage Dashboard endpoint."""

from __future__ import annotations

import sqlite3
from contextlib import closing
from datetime import date
from decimal import Decimal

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


class DashboardCursor(TsqlCompatCursor):
    def execute(self, sql: str, params=()):
        params = tuple(
            str(value) if isinstance(value, (Decimal, date)) else value
            for value in params
        )
        return super().execute(sql, params)


class DashboardConnection(TsqlCompatConnection):
    def cursor(self):
        return DashboardCursor(self._inner.cursor())


@pytest.fixture
def dashboard_api(brokerage_db, monkeypatch):
    monkeypatch.setenv("JWT_SECRET", JWT_SECRET)
    with closing(sqlite3.connect(brokerage_db)) as db:
        db.executescript("""
            ALTER TABLE property ADD [view] TEXT;
            ALTER TABLE property ADD last_updated TEXT NOT NULL DEFAULT '2026-02-01T00:00:00';
            CREATE TABLE owner_developer (owner_id INTEGER PRIMARY KEY, name TEXT, owner_type TEXT);
            INSERT INTO owner_developer VALUES (10, 'Nile Development', 'developer');
            INSERT INTO owner_developer VALUES (11, 'Farida Salem', 'individual');

            INSERT INTO location (location_id, city, area) VALUES
                (2, 'Giza', 'Sheikh Zayed'),
                (3, 'Alexandria', 'San Stefano');

            INSERT INTO client (client_id, agent_id, name, phone, email, type) VALUES
                (4, 3, 'Heba Nabil', '+201055556666', 'heba@example.eg', 'end_user'),
                (5, 6, 'Delta Group', '+201077778888', 'delta@example.eg', 'corporate');

            INSERT INTO property (
                property_id, agent_id, owner_id, project_id, location_id, type, category,
                area_sqm, price, [view], finishing_level, status, delivery_date
            ) VALUES
                (102, 5, 11, NULL, 2, 'villa', 'resale', '300.50', '7500000.00', 'Park', 'furnished', 'available', NULL),
                (103, 6, 11, NULL, 2, 'apartment', 'resale', '180.00', '4200000.00', 'Nile', 'fully_finished', 'reserved', NULL),
                (104, 6, 10, 1, 2, 'duplex', 'primary', '240.00', '6000000.00', 'Garden', 'semi_finished', 'sold', '2027-09-01'),
                (105, 5, 11, NULL, 3, 'studio', 'resale', '75.00', '1800000.00', 'Sea', 'core_and_shell', 'off_market', NULL),
                (106, 3, 11, NULL, 1, 'penthouse', 'resale', '320.00', '9200000.00', 'Lake', 'furnished', 'sold', NULL);

            -- Existing deals from brokerage_db:
            -- deal 10: agent 4 (team 10), client 1 (agent 5, team 10), property 100 (agent 4, team 10), 2026-02-10, 10000000.00 / 450000.00 / 50000.00
            -- deal 11: agent 5 (team 10), client 1 (agent 5, team 10), property 101 (agent 5, team 10), 2026-02-20, 5000000.00 / 225000.00 / 25000.00
            INSERT INTO deal (
                deal_id, agent_id, client_id, property_id, deal_date, final_price, agency_commission, broker_commission
            ) VALUES
                (12, 6, 3, 104, '2026-02-25', '6000000.00', '270000.00', '30000.00'),
                (13, 6, 3, 106, '2026-02-26', '9200000.00', '414000.00', '46000.00');
        """)
        db.commit()

    def connect():
        db = sqlite3.connect(brokerage_db, check_same_thread=False)
        db.execute("PRAGMA foreign_keys = ON")
        db.execute("ATTACH DATABASE ? AS dbo", (str(brokerage_db),))
        return DashboardConnection(db)

    with TestClient(create_app(conn_factory=connect)) as client:
        yield client


def test_dashboard_summary_requires_auth_and_returns_brokerage_aggregations_for_management(
    dashboard_api: TestClient,
):
    assert dashboard_api.get("/api/dashboard/summary").status_code == 401

    for email in ("admin@nilecrest.eg", "manager@nilecrest.eg", "senior.cairo@nilecrest.eg"):
        headers = _auth_header(dashboard_api, email)
        res = dashboard_api.get("/api/dashboard/summary", headers=headers)
        assert res.status_code == 200, res.text
        data = res.json()

        assert data["inventory_by_status"] == {
            "available": 1,
            "reserved": 1,
            "sold": 4,
            "off_market": 1,
        }
        assert data["inventory_by_category"] == {
            "primary": 2,
            "resale": 5,
        }
        assert data["inventory_by_city"] == [
            {"city": "Cairo", "count": 3},
            {"city": "Giza", "count": 3},
            {"city": "Alexandria", "count": 1},
        ]
        assert data["deals_summary"] == {
            "deal_count": 4,
            "total_final_price": "30200000.00",
            "total_agency_commission": "1359000.00",
            "total_broker_commission": "151000.00",
        }
        assert data["active_clients_count"] == 5
        assert [d["deal_id"] for d in data["recent_deals"]] == [13, 12, 11, 10]
        assert data["recent_deals"][0]["final_price"] == "9200000.00"
        assert data["top_closing_agents"] == [
            {
                "agent_id": 6,
                "full_name": "Nourhan Adel",
                "deal_count": 2,
                "total_final_price": "15200000.00",
                "total_broker_commission": "76000.00",
            },
            {
                "agent_id": 4,
                "full_name": "Mona El-Sayed",
                "deal_count": 1,
                "total_final_price": "10000000.00",
                "total_broker_commission": "50000.00",
            },
            {
                "agent_id": 5,
                "full_name": "Ziad Hassan",
                "deal_count": 1,
                "total_final_price": "5000000.00",
                "total_broker_commission": "25000.00",
            },
        ]


def test_dashboard_summary_scopes_broker_and_team_lead_analytics(dashboard_api: TestClient):
    cairo_broker = dashboard_api.get(
        "/api/dashboard/summary",
        headers=_auth_header(dashboard_api, "broker.cairo@nilecrest.eg"),
    )
    assert cairo_broker.status_code == 200, cairo_broker.text
    cb = cairo_broker.json()
    assert cb["inventory_by_status"] == {"available": 1, "reserved": 1, "sold": 4, "off_market": 1}
    assert cb["inventory_by_category"] == {"primary": 2, "resale": 5}
    assert cb["deals_summary"] == {
        "deal_count": 2,
        "total_final_price": "15000000.00",
        "total_agency_commission": "675000.00",
        "total_broker_commission": "75000.00",
    }
    assert cb["active_clients_count"] == 1
    assert [d["deal_id"] for d in cb["recent_deals"]] == [11, 10]
    assert cb["top_closing_agents"] == []

    west_broker = dashboard_api.get(
        "/api/dashboard/summary",
        headers=_auth_header(dashboard_api, "broker.west@nilecrest.eg"),
    )
    assert west_broker.status_code == 200
    wb = west_broker.json()
    assert wb["deals_summary"] == {
        "deal_count": 2,
        "total_final_price": "15200000.00",
        "total_agency_commission": "684000.00",
        "total_broker_commission": "76000.00",
    }
    assert wb["active_clients_count"] == 2
    assert [d["deal_id"] for d in wb["recent_deals"]] == [13, 12]
    assert wb["top_closing_agents"] == []

    lead = dashboard_api.get(
        "/api/dashboard/summary",
        headers=_auth_header(dashboard_api, "lead.cairo@nilecrest.eg"),
    )
    assert lead.status_code == 200, lead.text
    tl = lead.json()
    assert tl["inventory_by_status"] == {"available": 1, "reserved": 1, "sold": 4, "off_market": 1}
    assert tl["deals_summary"] == {
        "deal_count": 3,
        "total_final_price": "24200000.00",
        "total_agency_commission": "1089000.00",
        "total_broker_commission": "121000.00",
    }
    assert tl["active_clients_count"] == 3
    assert [d["deal_id"] for d in tl["recent_deals"]] == [13, 11, 10]
    assert tl["top_closing_agents"] == [
        {
            "agent_id": 4,
            "full_name": "Mona El-Sayed",
            "deal_count": 1,
            "total_final_price": "10000000.00",
            "total_broker_commission": "50000.00",
        },
        {
            "agent_id": 5,
            "full_name": "Ziad Hassan",
            "deal_count": 1,
            "total_final_price": "5000000.00",
            "total_broker_commission": "25000.00",
        },
    ]


def test_dashboard_summary_filters_by_date_handles_empty_ranges_and_caps_recent_deals(
    dashboard_api: TestClient, brokerage_db
):
    manager = _auth_header(dashboard_api, "manager@nilecrest.eg")

    # Filter to 2026-02-20..2026-02-25 -> deals 11 and 12 only
    ranged = dashboard_api.get(
        "/api/dashboard/summary",
        params={"date_from": "2026-02-20", "date_to": "2026-02-25"},
        headers=manager,
    )
    assert ranged.status_code == 200, ranged.text
    ranged_data = ranged.json()
    assert ranged_data["deals_summary"] == {
        "deal_count": 2,
        "total_final_price": "11000000.00",
        "total_agency_commission": "495000.00",
        "total_broker_commission": "55000.00",
    }
    assert [d["deal_id"] for d in ranged_data["recent_deals"]] == [12, 11]
    assert ranged_data["top_closing_agents"] == [
        {
            "agent_id": 6,
            "full_name": "Nourhan Adel",
            "deal_count": 1,
            "total_final_price": "6000000.00",
            "total_broker_commission": "30000.00",
        },
        {
            "agent_id": 5,
            "full_name": "Ziad Hassan",
            "deal_count": 1,
            "total_final_price": "5000000.00",
            "total_broker_commission": "25000.00",
        },
    ]
    # Inventory and active clients are NOT filtered by date range
    assert ranged_data["inventory_by_status"]["sold"] == 4
    assert ranged_data["active_clients_count"] == 5

    # Empty date range returns COALESCE zeros and empty lists without error
    empty = dashboard_api.get(
        "/api/dashboard/summary",
        params={"date_from": "2099-01-01", "date_to": "2099-12-31"},
        headers=manager,
    )
    assert empty.status_code == 200, empty.text
    empty_data = empty.json()
    assert empty_data["deals_summary"] == {
        "deal_count": 0,
        "total_final_price": "0.00",
        "total_agency_commission": "0.00",
        "total_broker_commission": "0.00",
    }
    assert empty_data["recent_deals"] == []
    assert empty_data["top_closing_agents"] == []
    assert empty_data["inventory_by_status"]["available"] == 1
    assert empty_data["active_clients_count"] == 5

    # Invalid ISO date -> 422
    assert (
        dashboard_api.get(
            "/api/dashboard/summary",
            params={"date_from": "not-a-date"},
            headers=manager,
        ).status_code
        == 422
    )

    # Seed >10 deals to confirm recent_deals caps at 10
    with closing(sqlite3.connect(brokerage_db)) as db:
        for idx in range(201, 210):
            db.execute(
                """INSERT INTO property (
                       property_id, agent_id, owner_id, project_id, location_id, type, category,
                       area_sqm, price, [view], finishing_level, status, delivery_date
                   ) VALUES (?, 5, 11, NULL, 1, 'apartment', 'resale', '120.00', '2000000.00', 'Park', 'furnished', 'sold', NULL)""",
                (idx,),
            )
            db.execute(
                """INSERT INTO deal (
                       deal_id, agent_id, client_id, property_id, deal_date, final_price, agency_commission, broker_commission
                   ) VALUES (?, 5, 1, ?, ?, '2000000.00', '90000.00', '10000.00')""",
                (idx, idx, f"2026-03-{idx - 190:02d}"),
            )
        db.commit()

    capped = dashboard_api.get("/api/dashboard/summary", headers=manager)
    assert capped.status_code == 200
    capped_data = capped.json()
    assert capped_data["deals_summary"]["deal_count"] == 13
    assert len(capped_data["recent_deals"]) == 10
    assert capped_data["recent_deals"][0]["deal_id"] == 209
    assert capped_data["recent_deals"][-1]["deal_id"] == 13


