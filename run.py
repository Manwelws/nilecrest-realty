"""Single-command cross-platform launcher for NileCrest Realty."""

from __future__ import annotations

import argparse
import os
import sys
from pathlib import Path
from typing import Any, Callable, Mapping

import pyodbc
import uvicorn
from dotenv import load_dotenv

from backend.app.db import get_connection
from db_init import init_database

ROOT_DIR = Path(__file__).resolve().parent
DEFAULT_DIST_INDEX = ROOT_DIR / "frontend" / "dist" / "index.html"


def verify_frontend_dist(dist_index_path: Path = DEFAULT_DIST_INDEX) -> Path:
    """Ensure the pre-built frontend SPA exists before starting the server."""
    if not dist_index_path.is_file():
        raise FileNotFoundError(
            f"Missing pre-built frontend at {dist_index_path}. "
            "Build it with cd frontend && pnpm install --frozen-lockfile && pnpm run build"
        )
    return dist_index_path


def _check_db_connectivity(conn_factory: Callable[[], Any]) -> None:
    conn = conn_factory()
    cursor = conn.cursor()
    try:
        cursor.execute("SELECT 1")
        cursor.fetchone()
    finally:
        cursor.close()
        conn.close()


def main(
    argv: list[str] | None = None,
    *,
    dist_index_path: Path = DEFAULT_DIST_INDEX,
    init_db_fn: Callable[..., dict[str, Any]] = init_database,
    conn_factory: Callable[[], Any] = get_connection,
    uvicorn_run_fn: Callable[..., Any] = uvicorn.run,
    env: Mapping[str, str] | None = None,
) -> int:
    """Validate frontend build, optionally initialize DB, verify SQL Server, and launch uvicorn."""
    parser = argparse.ArgumentParser(
        description="Launch NileCrest Realty FastAPI + React SPA server."
    )
    parser.add_argument(
        "--init-db",
        action="store_true",
        help="Run idempotent database initialization before starting the server.",
    )
    args = parser.parse_args(argv)

    if env is None:
        load_dotenv(ROOT_DIR / ".env")
        source_env: Mapping[str, str] = os.environ
    else:
        source_env = env

    try:
        verify_frontend_dist(dist_index_path)
    except FileNotFoundError as exc:
        print(str(exc), file=sys.stderr)
        return 1

    if args.init_db:
        result = init_db_fn(reset=False)
        if result.get("status") == "skipped":
            print(result.get("message", "Database already initialized."))
        else:
            print(f"Database '{result.get('database', '')}' initialized.")

    try:
        _check_db_connectivity(conn_factory)
        print("SQL Server connectivity check passed (SELECT 1).")
    except (pyodbc.Error, OSError) as exc:
        print(
            f"Warning: SQL Server connectivity check failed ({exc}). "
            "Starting server anyway; /api/health will report 503 until SQL Server is reachable.",
            file=sys.stderr,
        )

    host = source_env.get("APP_HOST", "127.0.0.1")
    port = int(source_env.get("APP_PORT", "8000"))
    uvicorn_run_fn("backend.app.main:app", host=host, port=port)
    return 0


if __name__ == "__main__":
    sys.exit(main())
