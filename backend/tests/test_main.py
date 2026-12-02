from decimal import Decimal
import pyodbc
from fastapi import APIRouter
from fastapi.testclient import TestClient

from backend.app.main import DecimalJSONResponse, create_app


class FakeCursor:
    def __init__(self, scalar=1, error=None):
        self._scalar = scalar
        self._error = error
        self.executed = []

    def execute(self, sql, params=()):
        self.executed.append((sql, params))
        if self._error is not None:
            raise self._error
        return self

    def fetchone(self):
        return (self._scalar,)

    def close(self):
        pass


class FakeConnection:
    def __init__(self, cursor):
        self._cursor = cursor
        self.closed = False

    def cursor(self):
        return self._cursor

    def commit(self):
        pass

    def rollback(self):
        pass

    def close(self):
        self.closed = True


def test_health_endpoint_returns_200_when_select_1_succeeds():
    cursor = FakeCursor(scalar=1)
    app = create_app(conn_factory=lambda: FakeConnection(cursor))
    client = TestClient(app)

    response = client.get("/api/health")
    assert response.status_code == 200
    assert response.json() == {"status": "ok", "database": "connected"}
    assert cursor.executed == [("SELECT 1", ())]


def test_health_endpoint_returns_503_when_database_unavailable():
    def failing_conn():
        raise pyodbc.OperationalError("08001", "Cannot connect to SQL Server")

    app = create_app(conn_factory=failing_conn)
    client = TestClient(app)

    response = client.get("/api/health")
    assert response.status_code == 503
    assert response.json() == {"detail": "SQL Server connection unavailable"}


def test_health_endpoint_closes_connection_when_cursor_creation_fails(monkeypatch):
    conn = FakeConnection(FakeCursor())

    def failing_cursor():
        raise pyodbc.OperationalError("08001", "Cannot open a cursor")

    monkeypatch.setattr(conn, "cursor", failing_cursor)
    app = create_app(conn_factory=lambda: conn)
    response = TestClient(app).get("/api/health")

    assert response.status_code == 503
    assert conn.closed


def test_global_pyodbc_error_handler_maps_sql_errors_to_json():
    router = APIRouter()

    @router.get("/api/_test_sql_error")
    def trigger_sql_error():
        raise pyodbc.IntegrityError(
            "23000",
            "[Microsoft][ODBC Driver 18 for SQL Server][SQL Server]"
            "Violation of UNIQUE KEY constraint 'uq_client_phone'. (2627) (SQLExecDirectW)",
        )

    app = create_app(conn_factory=lambda: FakeConnection(FakeCursor()), routers=[router])
    client = TestClient(app)
    response = client.get("/api/_test_sql_error")
    assert response.status_code == 409
    assert response.json() == {
        "detail": "Client phone number already registered.",
        "error_code": "DUPLICATE_ENTRY",
        "sql_error": 2627,
        "constraint": "uq_client_phone",
    }


def test_decimal_json_response_serializes_decimal_as_fixed_scale_string():
    router = APIRouter()

    @router.get("/api/_test_decimal")
    def decimal_route():
        return {
            "price": Decimal("3500000"),
            "area_sqm": Decimal("185.5"),
            "commission": Decimal("157500.00"),
        }

    app = create_app(
        conn_factory=lambda: FakeConnection(FakeCursor()),
        default_response_class=DecimalJSONResponse,
        routers=[router],
    )
    client = TestClient(app)
    response = client.get("/api/_test_decimal")
    assert response.status_code == 200
    assert response.json() == {
        "price": "3500000.00",
        "area_sqm": "185.50",
        "commission": "157500.00",
    }


def test_spa_serving_returns_index_html_and_404_for_unknown_api(tmp_path):
    dist_dir = tmp_path / "dist"
    assets_dir = dist_dir / "assets"
    assets_dir.mkdir(parents=True)
    (dist_dir / "index.html").write_text("<html><body>NileCrest SPA</body></html>", encoding="utf-8")
    (assets_dir / "app.js").write_text("console.log('ok');", encoding="utf-8")

    app = create_app(
        conn_factory=lambda: FakeConnection(FakeCursor()),
        frontend_dist_dir=dist_dir,
    )
    client = TestClient(app)

    root_resp = client.get("/")
    assert root_resp.status_code == 200
    assert "NileCrest SPA" in root_resp.text

    spa_resp = client.get("/properties")
    assert spa_resp.status_code == 200
    assert "NileCrest SPA" in spa_resp.text

    asset_resp = client.get("/assets/app.js")
    assert asset_resp.status_code == 200
    assert "console.log('ok');" in asset_resp.text

    api_404 = client.get("/api/nonexistent")
    assert api_404.status_code == 404
