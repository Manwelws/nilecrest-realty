"""FastAPI application entrypoint for NileCrest Realty."""

from __future__ import annotations

import json
from contextlib import closing
from datetime import date, datetime
from decimal import Decimal
from pathlib import Path
from typing import Any, Callable, Sequence

import pyodbc
from dotenv import load_dotenv
from fastapi import APIRouter, FastAPI, HTTPException
from fastapi.encoders import ENCODERS_BY_TYPE
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles

from backend.app.auth import router as auth_router
from backend.app.db import format_decimal, get_connection
from backend.app.errors import register_exception_handlers
from backend.app.organization import router as organization_router
from backend.app.routers.clients import router as clients_router
from backend.app.routers.dashboard import router as dashboard_router
from backend.app.routers.deals import router as deals_router
from backend.app.routers.locations import router as locations_router
from backend.app.routers.projects import router as projects_router
from backend.app.routers.properties import router as properties_router
from backend.app.routers.sellers import router as sellers_router

ENCODERS_BY_TYPE[Decimal] = format_decimal

ROOT_DIR = Path(__file__).resolve().parents[2]
DEFAULT_FRONTEND_DIST_DIR = ROOT_DIR / "frontend" / "dist"


def _json_default(obj: Any) -> Any:
    if isinstance(obj, Decimal):
        return format_decimal(obj)
    if isinstance(obj, (date, datetime)):
        return obj.isoformat()
    raise TypeError(f"Object of type {type(obj).__name__} is not JSON serializable")


class DecimalJSONResponse(JSONResponse):
    """JSONResponse that serializes Decimal values as fixed-scale strings."""

    def render(self, content: Any) -> bytes:
        return json.dumps(
            content,
            ensure_ascii=False,
            allow_nan=False,
            separators=(",", ":"),
            default=_json_default,
        ).encode("utf-8")


def create_app(
    *,
    conn_factory: Callable[[], Any] = get_connection,
    frontend_dist_dir: Path = DEFAULT_FRONTEND_DIST_DIR,
    default_response_class: type[JSONResponse] = DecimalJSONResponse,
    routers: Sequence[APIRouter] = (),
) -> FastAPI:
    """Create and configure the NileCrest Realty FastAPI application."""
    app = FastAPI(
        title="NileCrest Realty API",
        version="1.0.0",
        default_response_class=default_response_class,
    )
    load_dotenv(ROOT_DIR / ".env")
    app.state.conn_factory = conn_factory
    register_exception_handlers(app)
    app.include_router(auth_router)
    app.include_router(dashboard_router)
    app.include_router(organization_router)
    app.include_router(sellers_router)
    app.include_router(projects_router)
    app.include_router(locations_router)
    app.include_router(clients_router)
    app.include_router(properties_router)
    app.include_router(deals_router)

    for router in routers:
        app.include_router(router)

    @app.get("/api/health")
    def health_check() -> JSONResponse:
        try:
            with closing(conn_factory()) as conn, closing(conn.cursor()) as cursor:
                cursor.execute("SELECT 1")
                cursor.fetchone()
        except (pyodbc.Error, OSError):
            return JSONResponse(
                status_code=503,
                content={"detail": "SQL Server connection unavailable"},
            )
        return JSONResponse(
            status_code=200,
            content={"status": "ok", "database": "connected"},
        )

    assets_dir = frontend_dist_dir / "assets"
    if assets_dir.is_dir():
        app.mount("/assets", StaticFiles(directory=assets_dir), name="assets")

    index_file = frontend_dist_dir / "index.html"

    @app.get("/", include_in_schema=False)
    def serve_spa_root() -> FileResponse:
        if not index_file.is_file():
            raise HTTPException(
                status_code=404,
                detail="Frontend build not found. Run cd frontend, pnpm install --frozen-lockfile, and pnpm run build.",
            )
        return FileResponse(index_file)

    @app.get("/{full_path:path}", include_in_schema=False)
    def serve_spa_fallback(full_path: str) -> FileResponse:
        if full_path == "api" or full_path.startswith("api/"):
            raise HTTPException(status_code=404, detail="Not Found")
        if not index_file.is_file():
            raise HTTPException(
                status_code=404,
                detail="Frontend build not found. Run cd frontend, pnpm install --frozen-lockfile, and pnpm run build.",
            )
        return FileResponse(index_file)

    return app


app = create_app()
