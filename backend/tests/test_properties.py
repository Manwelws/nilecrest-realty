"""HTTP seam tests for the Properties inventory."""

from __future__ import annotations

import sqlite3
from contextlib import closing
from datetime import date
from decimal import Decimal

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


class PropertyCursor(TsqlCompatCursor):
    def execute(self, sql: str, params=()):
        sql = sql.replace(" WITH (UPDLOCK, HOLDLOCK)", "")
        params = tuple(str(value) if isinstance(value, (Decimal, date)) else value for value in params)
        if sql.rstrip().endswith("SELECT CAST(SCOPE_IDENTITY() AS INT)"):
            if sql.strip() != "SELECT CAST(SCOPE_IDENTITY() AS INT)":
                sql = sql.split("SET NOCOUNT ON;")[1].split(";")[0]
                super().execute(sql, params)
                params = ()
            sql = "SELECT CAST(SCOPE_IDENTITY() AS INT)"
        return super().execute(sql, params)


class PropertyConnection(TsqlCompatConnection):
    def cursor(self):
        return PropertyCursor(self._inner.cursor())


@pytest.fixture
def property_api(brokerage_db, monkeypatch):
    monkeypatch.setenv("JWT_SECRET", JWT_SECRET)
    with closing(sqlite3.connect(brokerage_db)) as db:
        db.executescript("""
            ALTER TABLE property ADD [view] TEXT;
            ALTER TABLE property ADD last_updated TEXT NOT NULL DEFAULT '2026-02-01T00:00:00';
            CREATE TABLE owner_developer (owner_id INTEGER PRIMARY KEY, name TEXT, owner_type TEXT);
            INSERT INTO owner_developer VALUES (10, 'Nile Development', 'developer');
            INSERT INTO owner_developer VALUES (11, 'Farida Salem', 'individual');
            UPDATE property SET [view] = 'Park 50% garden' WHERE property_id = 100;
            INSERT INTO property (
                property_id, agent_id, owner_id, project_id, location_id, type, category,
                area_sqm, price, [view], finishing_level, status, delivery_date
            ) VALUES
                (102, 5, 11, NULL, 1, 'villa', 'resale', 300.5, 7500000, 'Park 500 garden', 'furnished', 'available', NULL),
                (103, 6, 11, NULL, 1, 'villa', 'resale', 299.75, 7500000, 'Park 50% garden', 'furnished', 'reserved', NULL);
        """)

    def connect():
        db = sqlite3.connect(brokerage_db, check_same_thread=False)
        db.execute("PRAGMA foreign_keys = ON")
        db.execute("ATTACH DATABASE ? AS dbo", (str(brokerage_db),))
        return PropertyConnection(db)

    with TestClient(create_app(conn_factory=connect)) as client:
        yield client


def test_inventory_combines_filters_and_paginates_with_a_stable_sort(property_api):
    headers = _auth_header(property_api, "broker.cairo@nilecrest.eg")
    filters = {
        "category": "resale",
        "type": "villa",
        "finishing_level": "furnished",
        "location_id": 1,
        "owner_id": 11,
        "min_price": "7000000.00",
        "max_price": "9000000.00",
        "min_area": "250.00",
        "max_area": "350.00",
        "sort_by": "price",
        "sort_dir": "asc",
        "limit": 1,
        "offset": 1,
    }
    response = property_api.get("/api/properties", params=filters, headers=headers)
    assert response.status_code == 200, response.text
    page = response.json()
    assert (page["total"], page["limit"], page["offset"]) == (2, 1, 1)
    item = page["items"][0]
    assert (item["property_id"], item["price"], item["area_sqm"]) == (102, "7500000.00", "300.50")
    assert (item["city"], item["area"], item["owner_name"], item["agent_name"], item["team_name"]) == (
        "Cairo", "Fifth Settlement", "Farida Salem", "Ziad Hassan", "Fifth Settlement Sales",
    )
    response = property_api.get(
        "/api/properties",
        params={"q": "PARK 50%", "sort_by": "property_id", "sort_dir": "asc"},
        headers=headers,
    )
    assert [item["property_id"] for item in response.json()["items"]] == [100, 103]
    response = property_api.get("/api/properties", params={"sort_by": "agent_name"}, headers=headers)
    assert response.status_code == 422
    response = property_api.get("/api/properties", params={"sort_dir": "sideways"}, headers=headers)
    assert response.status_code == 422


PROPERTY_INPUT = {
    "type": "villa",
    "category": "resale",
    "area_sqm": "225.50",
    "price": "987654321.49",
    "view": "Garden",
    "finishing_level": "fully_finished",
    "location_id": 1,
    "owner_id": 11,
}


def test_create_primary_resolves_project_seller_and_checks_required_fields(property_api):
    headers = _auth_header(property_api, "broker.cairo@nilecrest.eg")
    payload = PROPERTY_INPUT | {"category": "primary", "owner_id": None}
    assert property_api.post("/api/properties", json=payload, headers=headers).status_code == 422
    payload |= {"project_id": 1, "delivery_date": "2027-05-01"}
    response = property_api.post("/api/properties", json=payload, headers=headers)
    assert response.status_code == 201, response.text
    record = response.json()
    assert record["owner_id"] == 10
    assert record["project_name"] == "Villette"
    assert record["price"] == "987654321.49"
    assert record["agent_id"] == 5
    assert record["status"] == "available"
    read = property_api.get(f"/api/properties/{record['property_id']}", headers=headers)
    assert read.json() == record | {"deal": None}

    mismatch = property_api.post("/api/properties", json=payload | {"owner_id": 11}, headers=headers)
    assert mismatch.status_code == 422
    assert "project.owner_id" in mismatch.json()["detail"]


def test_create_resale_requires_seller_and_checks_agent_and_status(property_api):
    broker = _auth_header(property_api, "broker.cairo@nilecrest.eg")
    lead = _auth_header(property_api, "lead.cairo@nilecrest.eg")
    for overrides, headers, status in [
        ({"owner_id": None}, broker, 422),
        ({"status": "sold"}, broker, 422),
        ({"agent_id": 4}, broker, 403),
        ({"agent_id": 7}, lead, 422),
        ({"agent_id": 6}, lead, 403),
        ({"agent_id": 4}, lead, 201),
    ]:
        response = property_api.post("/api/properties", json=PROPERTY_INPUT | overrides, headers=headers)
        assert response.status_code == status, response.text


def test_sold_detail_remains_visible_and_all_mutations_are_locked(property_api):
    admin = _auth_header(property_api, "admin@nilecrest.eg")
    broker = _auth_header(property_api, "broker.cairo@nilecrest.eg")
    read = property_api.get("/api/properties/100", headers=broker)
    assert read.status_code == 200, read.text
    assert read.json()["can_edit"] is False
    assert read.json()["deal"] == {
        "deal_id": 10,
        "deal_date": "2026-02-10",
        "final_price": "10000000.00",
        "closing_agent_id": 4,
        "closing_agent_name": "Mona El-Sayed",
        "client_id": 1,
        "client_name": "Omar Fathy",
    }
    assert property_api.get("/api/properties/999", headers=broker).status_code == 404
    for mutator, path, payload in [
        (property_api.put, "", PROPERTY_INPUT),
        (property_api.patch, "/status", {"status": "reserved"}),
        (property_api.patch, "/reassign", {"agent_id": 5}),
    ]:
        response = mutator(f"/api/properties/100{path}", json=payload, headers=admin)
        assert response.status_code == 409, response.text
        assert "resale" in response.json()["detail"]


def test_status_only_moves_between_adjacent_non_sold_states(property_api):
    headers = _auth_header(property_api, "broker.cairo@nilecrest.eg")
    url = "/api/properties/102/status"
    for status, code in [
        ("off_market", 422),
        ("reserved", 200),
        ("off_market", 200),
        ("available", 422),
        ("sold", 422),
        ("reserved", 200),
        ("available", 200),
        ("available", 200),
    ]:
        response = property_api.patch(url, json={"status": status}, headers=headers)
        assert response.status_code == code, response.text
        if code == 200:
            assert response.json()["status"] == status
    payload = {"status": "available"}
    assert property_api.patch("/api/properties/103/status", json=payload, headers=headers).status_code == 403
    assert property_api.patch("/api/properties/999/status", json=payload, headers=headers).status_code == 404


def test_edit_and_reassignment_use_property_and_team_scope(property_api):
    agent = _auth_header(property_api, "broker.cairo@nilecrest.eg")
    senior = _auth_header(property_api, "senior.cairo@nilecrest.eg")
    lead = _auth_header(property_api, "lead.cairo@nilecrest.eg")
    manager = _auth_header(property_api, "manager@nilecrest.eg")
    assert property_api.put("/api/properties/102", json=PROPERTY_INPUT, headers=senior).status_code == 403
    assert property_api.put("/api/properties/103", json=PROPERTY_INPUT, headers=lead).status_code == 403
    assert property_api.put("/api/properties/999", json=PROPERTY_INPUT, headers=manager).status_code == 404
    assert property_api.put(
        "/api/properties/102", json=PROPERTY_INPUT | {"status": "sold"}, headers=agent,
    ).status_code == 422
    assert property_api.put(
        "/api/properties/102", json=PROPERTY_INPUT | {"agent_id": 6}, headers=manager,
    ).status_code == 403
    edited = property_api.put("/api/properties/102", json=PROPERTY_INPUT, headers=lead)
    assert edited.status_code == 200, edited.text
    assert edited.json()["view"] == "Garden"

    for property_id, target_id, headers, status_code in [
        (102, 4, agent, 403),
        (103, 5, lead, 403),
        (102, 6, lead, 403),
        (102, 7, lead, 422),
        (102, 999, lead, 404),
        (999, 5, lead, 404),
        (102, 4, lead, 200),
        (102, 6, manager, 200),
    ]:
        response = property_api.patch(
            f"/api/properties/{property_id}/reassign", json={"agent_id": target_id}, headers=headers,
        )
        assert response.status_code == status_code, response.text
        if status_code == 200:
            assert response.json()["agent_id"] == target_id
    assert property_api.get("/api/properties/102", headers=lead).json()["can_edit"] is False


@pytest.mark.parametrize(
    ("sql_error", "message", "error_code"),
    [
        (50001, "Primary property owner_id must match project.owner_id.", "PRIMARY_OWNER_MISMATCH"),
        (547, 'The INSERT statement conflicted with the CHECK constraint "chk_property_status".', "CHECK_VIOLATION"),
    ],
)
def test_property_writes_map_sql_server_validation_errors(property_api, monkeypatch, sql_error, message, error_code):
    headers = _auth_header(property_api, "broker.cairo@nilecrest.eg")
    execute = PropertyCursor.execute

    def raise_on_insert(cursor, sql, params=()):
        if "INSERT INTO dbo.property" in sql:
            raise pyodbc.IntegrityError("23000", f"[SQL Server]{message} ({sql_error}) (SQLExecDirectW)")
        return execute(cursor, sql, params)

    monkeypatch.setattr(PropertyCursor, "execute", raise_on_insert)
    response = property_api.post("/api/properties", json=PROPERTY_INPUT, headers=headers)
    assert response.status_code == 422, response.text
    assert response.json()["error_code"] == error_code
