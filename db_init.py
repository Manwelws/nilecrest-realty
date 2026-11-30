"""Cross-platform Microsoft SQL Server schema & seed bootstrap for NileCrest Realty."""

from __future__ import annotations

import argparse
import os
import re
import sys
from contextlib import closing
from pathlib import Path
from typing import Any, Callable, Mapping

import pyodbc
from dotenv import load_dotenv

ROOT_DIR = Path(__file__).resolve().parent
DEFAULT_SCHEMA_PATH = ROOT_DIR / "sql" / "schema.sql"
DEFAULT_SEED_PATH = ROOT_DIR / "sql" / "seed.sql"

DB_NAME_PATTERN = re.compile(r"^[A-Za-z_][A-Za-z0-9_]*$")
GO_LINE_PATTERN = re.compile(r"^\s*GO\s*(?:--.*)?$", re.IGNORECASE)
BOOTSTRAP_COMPLETE_PROPERTY = "NileCrestBootstrapComplete"

SEEDED_TABLES = (
    "branch",
    "team",
    "agent",
    "owner_developer",
    "project",
    "location",
    "client",
    "property",
    "deal",
)


def validate_db_name(db_name: str) -> str:
    """Validate that DB_NAME is a safe SQL Server identifier."""
    if not DB_NAME_PATTERN.match(db_name):
        raise ValueError(
            f"Invalid database name {db_name!r}: must match ^[A-Za-z_][A-Za-z0-9_]*$"
        )
    return db_name


def _has_executable_sql(batch: str) -> bool:
    """Return True if a SQL batch contains at least one non-empty, non-comment line."""
    for line in batch.splitlines():
        stripped = line.strip()
        if stripped and not stripped.startswith("--"):
            return True
    return False


def split_go_batches(sql_text: str) -> list[str]:
    """Split a T-SQL script on standalone GO lines and drop empty/comment-only batches."""
    batches: list[str] = []
    current_lines: list[str] = []

    for line in sql_text.splitlines():
        if GO_LINE_PATTERN.match(line):
            batch = "\n".join(current_lines).strip()
            if batch and _has_executable_sql(batch):
                batches.append(batch)
            current_lines = []
        else:
            current_lines.append(line)

    trailing = "\n".join(current_lines).strip()
    if trailing and _has_executable_sql(trailing):
        batches.append(trailing)

    return batches


def build_connection_string(
    *,
    host: str,
    port: str,
    user: str,
    password: str,
    database: str,
    driver: str = "ODBC Driver 18 for SQL Server",
    encrypt: str = "yes",
    trust_server_certificate: str = "yes",
) -> str:
    """Build a pyodbc connection string using ODBC comma-port syntax."""
    return (
        f"DRIVER={{{driver}}};"
        f"SERVER={host},{port};"
        f"DATABASE={database};"
        f"UID={user};"
        f"PWD={password};"
        f"Encrypt={encrypt};"
        f"TrustServerCertificate={trust_server_certificate};"
    )


def _execute_sql_file(cursor: Any, file_path: Path) -> int:
    """Execute all GO-delimited batches from a SQL file."""
    sql_text = file_path.read_text(encoding="utf-8")
    batches = split_go_batches(sql_text)
    for batch in batches:
        cursor.execute(batch)
    return len(batches)


def _mark_bootstrap_complete(cursor: Any) -> None:
    cursor.execute(
        "EXEC sys.sp_addextendedproperty @name = ?, @value = 1",
        (BOOTSTRAP_COMPLETE_PROPERTY,),
    )


def init_database(
    *,
    reset: bool = False,
    schema_path: Path = DEFAULT_SCHEMA_PATH,
    seed_path: Path = DEFAULT_SEED_PATH,
    connect_fn: Callable[..., Any] = pyodbc.connect,
    env: Mapping[str, str] | None = None,
) -> dict[str, Any]:
    """Create/reset the target SQL Server database and apply schema + seed idempotently."""
    if env is None:
        load_dotenv(ROOT_DIR / ".env")
        source_env: Mapping[str, str] = os.environ
    else:
        source_env = env

    host = source_env.get("DB_HOST", "127.0.0.1")
    port = source_env.get("DB_PORT", "1433")
    user = source_env.get("DB_USER", "sa")
    password = source_env.get("DB_PASSWORD", "")
    db_name = validate_db_name(source_env.get("DB_NAME", "nilecrest_realty"))
    driver = source_env.get("DB_DRIVER", "ODBC Driver 18 for SQL Server")
    encrypt = source_env.get("DB_ENCRYPT", "yes")
    trust_cert = source_env.get("DB_TRUST_SERVER_CERTIFICATE", "yes")

    master_conn_str = build_connection_string(
        host=host,
        port=port,
        user=user,
        password=password,
        database="master",
        driver=driver,
        encrypt=encrypt,
        trust_server_certificate=trust_cert,
    )

    with closing(connect_fn(master_conn_str, autocommit=True)) as master_conn, closing(
        master_conn.cursor()
    ) as master_cursor:
        master_cursor.execute("SELECT DB_ID(?)", (db_name,))
        row = master_cursor.fetchone()
        exists = row is not None and row[0] is not None

        if reset:
            if exists:
                master_cursor.execute(
                    f"ALTER DATABASE [{db_name}] SET SINGLE_USER WITH ROLLBACK IMMEDIATE; "
                    f"DROP DATABASE [{db_name}];"
                )
            master_cursor.execute(
                f"CREATE DATABASE [{db_name}] COLLATE Latin1_General_100_CI_AS_SC_UTF8;"
            )
        elif not exists:
            master_cursor.execute(
                f"CREATE DATABASE [{db_name}] COLLATE Latin1_General_100_CI_AS_SC_UTF8;"
            )

    target_conn_str = build_connection_string(
        host=host,
        port=port,
        user=user,
        password=password,
        database=db_name,
        driver=driver,
        encrypt=encrypt,
        trust_server_certificate=trust_cert,
    )

    with closing(connect_fn(target_conn_str, autocommit=False)) as target_conn, closing(
        target_conn.cursor()
    ) as target_cursor:
        target_cursor.execute(
            "SET XACT_ABORT ON; SET ANSI_NULLS ON; SET QUOTED_IDENTIFIER ON;"
        )
        target_conn.commit()

        try:
            target_cursor.execute(
                "SELECT OBJECT_ID('dbo.branch', 'U'), "
                "(SELECT 1 FROM sys.extended_properties WHERE class = 0 AND name = ?)",
                (BOOTSTRAP_COMPLETE_PROPERTY,),
            )
            branch_id, complete = target_cursor.fetchone()
            if branch_id is not None:
                # Legacy bootstrap committed all seed rows together. Keep any
                # populated legacy database and seed only an empty schema.
                if not complete and any(
                    target_cursor.execute(f"SELECT TOP (1) 1 FROM dbo.{table}").fetchone()
                    is not None
                    for table in SEEDED_TABLES
                ):
                    _mark_bootstrap_complete(target_cursor)
                    complete = True

                if complete:
                    target_conn.commit()
                    return {
                        "status": "skipped",
                        "database": db_name,
                        "message": "Database already initialized; pass --reset to recreate",
                    }

            schema_batches = (
                _execute_sql_file(target_cursor, schema_path) if branch_id is None else 0
            )
            seed_batches = _execute_sql_file(target_cursor, seed_path)
            _mark_bootstrap_complete(target_cursor)

            counts: dict[str, int] = {}
            for table in SEEDED_TABLES:
                target_cursor.execute(f"SELECT COUNT(*) FROM dbo.{table}")
                counts[table] = int(target_cursor.fetchone()[0])
            target_conn.commit()
        except Exception:
            target_conn.rollback()
            raise

        return {
            "status": "initialized",
            "database": db_name,
            "schema_batches": schema_batches,
            "seed_batches": seed_batches,
            "counts": counts,
        }


def main(argv: list[str] | None = None) -> int:
    """CLI entrypoint for database initialization."""
    parser = argparse.ArgumentParser(
        description="Initialize or reset the NileCrest Realty SQL Server database."
    )
    parser.add_argument(
        "--reset",
        action="store_true",
        help="Drop and recreate the target database before applying schema and seed.",
    )
    args = parser.parse_args(argv)

    result = init_database(reset=args.reset)
    if result["status"] == "skipped":
        print(result["message"])
    else:
        print(
            f"Initialized database '{result['database']}' "
            f"({result['schema_batches']} schema batches, {result['seed_batches']} seed batches)."
        )
        for table, count in result["counts"].items():
            print(f"  dbo.{table}: {count} rows")
    return 0


if __name__ == "__main__":
    sys.exit(main())
