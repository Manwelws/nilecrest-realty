from decimal import Decimal
import pytest

from backend.app.db import (
    db_transaction,
    format_decimal,
    get_connection,
    row_to_dict,
    rows_to_dicts,
    serialize_row_decimals,
)


class FakeCursor:
    def __init__(self, description=None, rows=None):
        self.description = description
        self._rows = rows or []
        self.executed = []
        self.closed = False

    def execute(self, sql, params=()):
        self.executed.append((sql, params))
        return self

    def fetchall(self):
        return self._rows

    def fetchone(self):
        return self._rows[0] if self._rows else None

    def close(self):
        self.closed = True


class FakeConnection:
    def __init__(self, cursor: FakeCursor):
        self._cursor = cursor
        self.commits = 0
        self.rollbacks = 0
        self.closed = False

    def cursor(self):
        return self._cursor

    def commit(self):
        self.commits += 1

    def rollback(self):
        self.rollbacks += 1

    def close(self):
        self.closed = True


def test_get_connection_configures_xact_abort_ansi_nulls_and_quoted_identifier():
    cursor = FakeCursor()
    conn = FakeConnection(cursor)
    captured = {}

    def fake_connect(conn_str: str, autocommit: bool = False):
        captured["conn_str"] = conn_str
        captured["autocommit"] = autocommit
        return conn

    opened = get_connection(
        connect_fn=fake_connect,
        env={
            "DB_HOST": "127.0.0.1",
            "DB_PORT": "1433",
            "DB_USER": "sa",
            "DB_PASSWORD": "pw",
            "DB_NAME": "nilecrest_realty",
        },
    )

    assert opened is conn
    assert captured["autocommit"] is False
    assert "SERVER=127.0.0.1,1433" in captured["conn_str"]
    assert cursor.executed == [
        ("SET XACT_ABORT ON; SET ANSI_NULLS ON; SET QUOTED_IDENTIFIER ON;", ())
    ]
    assert conn.commits == 1
    assert cursor.closed is True


def test_get_connection_closes_connection_on_session_setup_failure(monkeypatch):
    cursor = FakeCursor()
    conn = FakeConnection(cursor)

    def fail(_sql):
        raise RuntimeError("session setup failed")

    monkeypatch.setattr(cursor, "execute", fail)
    with pytest.raises(RuntimeError, match="session setup failed"):
        get_connection(connect_fn=lambda *_args, **_kwargs: conn, env={})

    assert cursor.closed
    assert conn.closed


def test_db_transaction_commits_on_success_and_rolls_back_on_error():
    cursor = FakeCursor()
    conn = FakeConnection(cursor)

    with db_transaction(conn_factory=lambda: conn) as cur:
        cur.execute("SELECT 1")

    assert conn.commits == 1
    assert conn.rollbacks == 0
    assert conn.closed is True

    cursor2 = FakeCursor()
    conn2 = FakeConnection(cursor2)
    with pytest.raises(RuntimeError, match="boom"):
        with db_transaction(conn_factory=lambda: conn2) as cur:
            cur.execute("INSERT INTO dbo.branch VALUES ('x', 'y')")
            raise RuntimeError("boom")

    assert conn2.commits == 0
    assert conn2.rollbacks == 1
    assert conn2.closed is True


def test_db_transaction_closes_connection_when_cursor_creation_fails(monkeypatch):
    conn = FakeConnection(FakeCursor())

    def fail():
        raise RuntimeError("cursor creation failed")

    monkeypatch.setattr(conn, "cursor", fail)
    with pytest.raises(RuntimeError, match="cursor creation failed"):
        with db_transaction(conn_factory=lambda: conn):
            pytest.fail("Expected cursor creation to fail")

    assert conn.closed


def test_rows_to_dicts_maps_cursor_description_column_names():
    cursor = FakeCursor(
        description=[("property_id",), ("price",), ("view",)],
        rows=[(1, Decimal("3500000.00"), "Nile View")],
    )
    rows = rows_to_dicts(cursor)
    assert rows == [
        {"property_id": 1, "price": Decimal("3500000.00"), "view": "Nile View"}
    ]
    assert row_to_dict(cursor, (2, Decimal("120.50"), "Garden")) == {
        "property_id": 2,
        "price": Decimal("120.50"),
        "view": "Garden",
    }
    assert row_to_dict(cursor, None) is None


def test_format_decimal_and_serialize_row_decimals_preserve_fixed_scale():
    assert format_decimal(Decimal("3500000")) == "3500000.00"
    assert format_decimal(Decimal("157500.5")) == "157500.50"
    assert format_decimal(Decimal("17500.00")) == "17500.00"

    row = {
        "deal_id": 1,
        "final_price": Decimal("3500000.00"),
        "agency_commission": Decimal("157500.00"),
        "broker_commission": Decimal("17500.00"),
        "notes": "Cash",
    }
    assert serialize_row_decimals(row) == {
        "deal_id": 1,
        "final_price": "3500000.00",
        "agency_commission": "157500.00",
        "broker_commission": "17500.00",
        "notes": "Cash",
    }
