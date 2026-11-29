import pytest

from db_init import (
    build_connection_string,
    init_database,
    split_go_batches,
    validate_db_name,
)


def test_validate_db_name_accepts_valid_identifiers():
    assert validate_db_name("nilecrest_realty") == "nilecrest_realty"
    assert validate_db_name("_RealEstate_2026") == "_RealEstate_2026"


@pytest.mark.parametrize(
    "bad_name",
    ["", "123db", "db-name", "db; DROP TABLE x;", "db]name", "db name"],
)
def test_validate_db_name_rejects_unsafe_identifiers(bad_name: str):
    with pytest.raises(ValueError, match="Invalid database name"):
        validate_db_name(bad_name)


def test_split_go_batches_handles_standalone_go_and_comments():
    sql = """
    -- Leading comment only
    GO
    CREATE TABLE dbo.a (id INT);
    go -- trailing comment
      GO  
    -- Just a comment batch
    CREATE TRIGGER dbo.t ON dbo.a AFTER INSERT AS
    BEGIN
        SELECT 'GO' AS literal_go;
        -- GO inside comment is not standalone
    END;
    GO
    """
    batches = split_go_batches(sql)
    assert len(batches) == 2
    assert "CREATE TABLE dbo.a (id INT);" in batches[0]
    assert "SELECT 'GO' AS literal_go;" in batches[1]
    assert "CREATE TRIGGER dbo.t" in batches[1]


def test_build_connection_string_uses_comma_port_and_odbc_18():
    conn_str = build_connection_string(
        host="127.0.0.1",
        port="1433",
        user="sa",
        password="secret",
        database="nilecrest_realty",
        driver="ODBC Driver 18 for SQL Server",
        encrypt="yes",
        trust_server_certificate="yes",
    )
    assert "DRIVER={ODBC Driver 18 for SQL Server}" in conn_str
    assert "SERVER=127.0.0.1,1433" in conn_str
    assert "DATABASE=nilecrest_realty" in conn_str
    assert "UID=sa" in conn_str
    assert "PWD=secret" in conn_str
    assert "Encrypt=yes" in conn_str
    assert "TrustServerCertificate=yes" in conn_str


class FakeCursor:
    def __init__(self, scalar_results=None, row_results=None):
        self.executed = []
        self._scalar_results = list(scalar_results or [])
        self._row_results = list(row_results or [])

    def execute(self, sql, params=()):
        self.executed.append((sql, params))
        return self

    def fetchone(self):
        if self._scalar_results:
            return (self._scalar_results.pop(0),)
        return None

    def fetchall(self):
        if self._row_results:
            return self._row_results.pop(0)
        return []

    def close(self):
        pass


class FakeConnection:
    def __init__(self, cursor: FakeCursor):
        self._cursor = cursor
        self.commits = 0
        self.closed = False

    def cursor(self):
        return self._cursor

    def commit(self):
        self.commits += 1

    def close(self):
        self.closed = True


def test_init_database_skips_schema_and_seed_when_already_initialized(tmp_path):
    schema_file = tmp_path / "schema.sql"
    seed_file = tmp_path / "seed.sql"
    schema_file.write_text("CREATE TABLE dbo.branch (id INT);\nGO\n", encoding="utf-8")
    seed_file.write_text("INSERT INTO dbo.branch VALUES (1);\nGO\n", encoding="utf-8")

    # master: DB_ID(?) returns 5 (already exists)
    master_cursor = FakeCursor(scalar_results=[5])
    master_conn = FakeConnection(master_cursor)
    # target: OBJECT_ID('dbo.branch', 'U') returns 101 (already initialized)
    target_cursor = FakeCursor(scalar_results=[101])
    target_conn = FakeConnection(target_cursor)

    calls = []

    def fake_connect(conn_str: str, autocommit: bool = False):
        calls.append((conn_str, autocommit))
        if "DATABASE=master" in conn_str:
            return master_conn
        return target_conn

    result = init_database(
        reset=False,
        schema_path=schema_file,
        seed_path=seed_file,
        connect_fn=fake_connect,
        env={
            "DB_HOST": "127.0.0.1",
            "DB_PORT": "1433",
            "DB_USER": "sa",
            "DB_PASSWORD": "pw",
            "DB_NAME": "nilecrest_realty",
        },
    )

    assert result["status"] == "skipped"
    assert calls[0][1] is True  # master autocommit=True
    assert calls[1][1] is False  # target autocommit=False
    assert target_conn.commits == 1  # SET XACT_ABORT ON ... commit
    executed_sql = "\n".join(sql for sql, _ in target_cursor.executed)
    assert "CREATE TABLE dbo.branch" not in executed_sql
    assert "INSERT INTO dbo.branch" not in executed_sql


def test_init_database_reset_drops_creates_and_runs_batches(tmp_path):
    schema_file = tmp_path / "schema.sql"
    seed_file = tmp_path / "seed.sql"
    schema_file.write_text(
        "CREATE TABLE dbo.branch (id INT);\nGO\nCREATE TABLE dbo.team (id INT);\nGO\n",
        encoding="utf-8",
    )
    seed_file.write_text("INSERT INTO dbo.branch VALUES (1);\nGO\n", encoding="utf-8")

    master_cursor = FakeCursor(scalar_results=[5])  # DB_ID(?) exists
    master_conn = FakeConnection(master_cursor)
    target_cursor = FakeCursor(scalar_results=[1, 1, 0, 0, 0, 0, 0, 0, 0])
    target_conn = FakeConnection(target_cursor)

    def fake_connect(conn_str: str, autocommit: bool = False):
        if "DATABASE=master" in conn_str:
            return master_conn
        return target_conn

    result = init_database(
        reset=True,
        schema_path=schema_file,
        seed_path=seed_file,
        connect_fn=fake_connect,
        env={
            "DB_HOST": "127.0.0.1",
            "DB_PORT": "1433",
            "DB_USER": "sa",
            "DB_PASSWORD": "pw",
            "DB_NAME": "nilecrest_realty",
        },
    )

    assert result["status"] == "initialized"
    master_sql = "\n".join(sql for sql, _ in master_cursor.executed)
    assert "DROP DATABASE [nilecrest_realty]" in master_sql
    assert "CREATE DATABASE [nilecrest_realty] COLLATE Latin1_General_100_CI_AS_SC_UTF8" in master_sql

    target_sql = [sql for sql, _ in target_cursor.executed]
    assert any("SET XACT_ABORT ON" in s and "SET QUOTED_IDENTIFIER ON" in s for s in target_sql)
    assert any("CREATE TABLE dbo.branch" in s for s in target_sql)
    assert any("CREATE TABLE dbo.team" in s for s in target_sql)
    assert any("INSERT INTO dbo.branch" in s for s in target_sql)
    assert target_conn.commits >= 3  # session settings + schema + seed
