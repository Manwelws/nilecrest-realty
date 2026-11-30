"""Projects endpoints linked to Developer Sellers."""

from __future__ import annotations

from datetime import datetime
from typing import Annotated, Any

from fastapi import APIRouter, HTTPException, Path
from pydantic import BaseModel, Field, field_validator

from backend.app.auth import ActiveAgent
from backend.app.db import Cursor, row_to_dict, rows_to_dicts
from backend.app.routers.common import (
    CatalogEditor,
    LimitParam,
    OffsetParam,
    OptionalIntIdFilter,
    PaginatedResponse,
    SearchQuery,
    fetch_scalar_int,
    like_pattern,
)

ProjectIdPath = Annotated[int, Path(ge=1, le=2_147_483_647)]

router = APIRouter(prefix="/api/projects", tags=["Projects"])

_PROJECT_SELECT = """
    SELECT pr.project_id, pr.owner_id, od.name AS owner_name, pr.name, pr.created_at
    FROM dbo.project AS pr
    INNER JOIN dbo.owner_developer AS od ON od.owner_id = pr.owner_id
"""


class ProjectPayload(BaseModel):
    owner_id: int = Field(ge=1, le=2_147_483_647)
    name: str = Field(min_length=1, max_length=180)

    @field_validator("name")
    @classmethod
    def _clean_name(cls, value: str) -> str:
        trimmed = value.strip()
        if not trimmed:
            raise ValueError("Project name cannot be blank")
        return trimmed


class ProjectResponse(BaseModel):
    project_id: int
    owner_id: int
    owner_name: str
    name: str
    created_at: datetime


def _ensure_developer_if_owner_exists(cursor: Any, owner_id: int) -> None:
    cursor.execute(
        "SELECT owner_type FROM dbo.owner_developer WHERE owner_id = ?",
        (owner_id,),
    )
    owner = row_to_dict(cursor, cursor.fetchone())
    if owner is not None and owner["owner_type"] != "developer":
        raise HTTPException(
            status_code=422,
            detail="Projects can only be linked to a developer Seller.",
        )


def _fetch_project_by_id(cursor: Any, project_id: int) -> ProjectResponse:
    cursor.execute(_PROJECT_SELECT + "WHERE pr.project_id = ?", (project_id,))
    row = row_to_dict(cursor, cursor.fetchone())
    if row is None:
        raise HTTPException(status_code=404, detail="Project not found.")
    return ProjectResponse.model_validate(row)


@router.get("")
def list_projects(
    _agent: ActiveAgent,
    cursor: Cursor,
    owner_id: OptionalIntIdFilter = None,
    q: SearchQuery = None,
    limit: LimitParam = 50,
    offset: OffsetParam = 0,
) -> PaginatedResponse[ProjectResponse]:
    pattern = like_pattern(q)
    where_sql = """
        WHERE (CAST(? AS INT) IS NULL OR pr.owner_id = ?)
          AND (CAST(? AS NVARCHAR(1024)) IS NULL
               OR pr.name LIKE ? ESCAPE '~'
               OR od.name LIKE ? ESCAPE '~')
    """
    filter_params = (owner_id, owner_id, pattern, pattern, pattern)

    cursor.execute(
        f"""
        SELECT COUNT(*)
        FROM dbo.project AS pr
        INNER JOIN dbo.owner_developer AS od ON od.owner_id = pr.owner_id
        {where_sql}
        """,
        filter_params,
    )
    total = fetch_scalar_int(cursor)

    cursor.execute(
        _PROJECT_SELECT
        + f"""
        {where_sql}
        ORDER BY pr.name ASC, pr.project_id ASC
        OFFSET CAST(? AS INT) ROWS FETCH NEXT CAST(? AS INT) ROWS ONLY
        """,
        (*filter_params, offset, limit),
    )
    items = [ProjectResponse.model_validate(row) for row in rows_to_dicts(cursor)]
    return PaginatedResponse(items=items, total=total, limit=limit, offset=offset)


@router.post("", status_code=201)
def create_project(
    _editor: CatalogEditor,
    body: ProjectPayload,
    cursor: Cursor,
) -> ProjectResponse:
    _ensure_developer_if_owner_exists(cursor, body.owner_id)
    cursor.execute(
        "INSERT INTO dbo.project (owner_id, name) VALUES (?, ?)",
        (body.owner_id, body.name),
    )
    cursor.execute("SELECT CAST(SCOPE_IDENTITY() AS INT)")
    project_id = fetch_scalar_int(cursor)
    return _fetch_project_by_id(cursor, project_id)


@router.put("/{project_id}")
def update_project(
    project_id: ProjectIdPath,
    _editor: CatalogEditor,
    body: ProjectPayload,
    cursor: Cursor,
) -> ProjectResponse:
    cursor.execute(
        "SELECT project_id, owner_id FROM dbo.project WHERE project_id = ?",
        (project_id,),
    )
    existing = row_to_dict(cursor, cursor.fetchone())
    if existing is None:
        raise HTTPException(status_code=404, detail="Project not found.")

    if existing["owner_id"] != body.owner_id:
        cursor.execute(
            "SELECT COUNT(*) FROM dbo.property WHERE project_id = ?",
            (project_id,),
        )
        if fetch_scalar_int(cursor) > 0:
            raise HTTPException(
                status_code=409,
                detail="Cannot change Project Seller while Properties reference this Project.",
            )
        _ensure_developer_if_owner_exists(cursor, body.owner_id)

    cursor.execute(
        "UPDATE dbo.project SET owner_id = ?, name = ? WHERE project_id = ?",
        (body.owner_id, body.name, project_id),
    )
    return _fetch_project_by_id(cursor, project_id)
