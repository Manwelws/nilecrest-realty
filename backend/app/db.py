"""SQL Server pyodbc connection management, row mapping, and Decimal helpers."""

from __future__ import annotations

import os
from contextlib import closing, contextmanager
from decimal import Decimal, ROUND_HALF_UP
from pathlib import Path
from typing import Annotated, Any, Callable, Iterator, Mapping

import pyodbc
from dotenv import load_dotenv
from fastapi import Depends, Request

ROOT_DIR = Path(__file__).resolve().parents[2]
DECIMAL_QUANTIZER = Decimal("0.01")


def _load_env(env: Mapping[str, str] | None = None) -> Mapping[str, str]:
    if env is not None:
        return env
    load_dotenv(ROOT_DIR / ".env")
    return os.environ


def build_odbc_connection_string(env: Mapping[str, str] | None = None) -> str:
    """Build a pyodbc connection string for Microsoft SQL Server."""
    source = _load_env(env)
    host = source.get("DB_HOST", "127.0.0.1")
    port = source.get("DB_PORT", "1433")
    user = source.get("DB_USER", "sa")
    password = source.get("DB_PASSWORD", "")
    database = source.get("DB_NAME", "nilecrest_realty")
    driver = source.get("DB_DRIVER", "ODBC Driver 18 for SQL Server")
    encrypt = source.get("DB_ENCRYPT", "yes")
    trust_cert = source.get("DB_TRUST_SERVER_CERTIFICATE", "yes")
    return (
        f"DRIVER={{{driver}}};"
        f"SERVER={host},{port};"
        f"DATABASE={database};"
        f"UID={user};"
        f"PWD={password};"
        f"Encrypt={encrypt};"
        f"TrustServerCertificate={trust_cert};"
    )


def get_connection(
    *,
    connect_fn: Callable[..., Any] = pyodbc.connect,
    env: Mapping[str, str] | None = None,
) -> Any:
    """Open a pyodbc connection with autocommit=False and required T-SQL session flags."""
    conn_str = build_odbc_connection_string(env)
    conn = connect_fn(conn_str, autocommit=False)
    try:
        with closing(conn.cursor()) as cursor:
            cursor.execute(
                "SET XACT_ABORT ON; SET ANSI_NULLS ON; SET QUOTED_IDENTIFIER ON;"
            )
            conn.commit()
    except Exception:
        conn.close()
        raise
    return conn


@contextmanager
def db_transaction(
    conn_factory: Callable[[], Any] = get_connection,
) -> Iterator[Any]:
    """Yield a cursor inside a DB-API transaction; commit on success or rollback on error."""
    with closing(conn_factory()) as conn, closing(conn.cursor()) as cursor:
        try:
            yield cursor
            conn.commit()
        except Exception:
            conn.rollback()
            raise


def get_db_cursor(request: Request) -> Iterator[Any]:
    """Use one database transaction for the authenticated request."""
    with db_transaction(request.app.state.conn_factory) as cursor:
        yield cursor


Cursor = Annotated[Any, Depends(get_db_cursor, scope="function")]


def row_to_dict(cursor: Any, row: Any) -> dict[str, Any] | None:
    """Map a single pyodbc Row to a dictionary using cursor.description."""
    if row is None:
        return None
    columns = [col[0] for col in cursor.description]
    return dict(zip(columns, row))


def rows_to_dicts(cursor: Any) -> list[dict[str, Any]]:
    """Map all rows from a pyodbc cursor to a list of dictionaries."""
    columns = [col[0] for col in cursor.description]
    return [dict(zip(columns, row)) for row in cursor.fetchall()]


def format_decimal(value: Decimal | int | str) -> str:
    """Format a Decimal value as a fixed-scale 2-decimal-place string."""
    dec = value if isinstance(value, Decimal) else Decimal(str(value))
    return str(dec.quantize(DECIMAL_QUANTIZER, rounding=ROUND_HALF_UP))


def serialize_row_decimals(row: dict[str, Any]) -> dict[str, Any]:
    """Convert any Decimal values in a row dict into fixed-scale strings."""
    return {
        key: format_decimal(val) if isinstance(val, Decimal) else val
        for key, val in row.items()
    }
