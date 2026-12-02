"""Projects endpoints linked to Developer Sellers."""

from __future__ import annotations

from datetime import datetime
from typing import Any

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field, field_validator

from backend.app.auth import ActiveAgent
from backend.app.db import Cursor, row_to_dict
from backend.app.routers.common import (
    CatalogEditor,
    DbId,
    LimitParam,
    OffsetParam,
    OptionalIntIdFilter,
    PaginatedResponse,
    PathId,
    SearchQuery,
    fetch_one_or_404,
    fetch_scalar_int,
    like_pattern,
    paginate_query,
    strip_non_blank,
)

router = APIRouter(prefix="/api/projects", tags=["Projects"])

_PROJECT_SELECT = "SELECT pr.project_id, pr.owner_id, od.name AS owner_name, pr.name, pr.created_at"
_PROJECT_FROM = """
    FROM dbo.project AS pr
    INNER JOIN dbo.owner_developer AS od ON od.owner_id = pr.owner_id
"""


class ProjectPayload(BaseModel):
    owner_id: DbId
    name: str = Field(min_length=1, max_length=180)

    @field_validator("name")
    @classmethod
    def _clean_name(cls, value: str) -> str:
        return strip_non_blank(value, "Project name")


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
    return fetch_one_or_404(
        cursor,
        f"{_PROJECT_SELECT} {_PROJECT_FROM} WHERE pr.project_id = ?",
        (project_id,),
        not_found_detail="Project not found.",
        row_mapper=ProjectResponse.model_validate,
    )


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
    return paginate_query(
        cursor,
        from_sql=_PROJECT_FROM,
        select_sql=_PROJECT_SELECT,
        where_sql=where_sql,
        order_by_sql="pr.name ASC, pr.project_id ASC",
        params=(owner_id, owner_id, pattern, pattern, pattern),
        limit=limit,
        offset=offset,
        row_mapper=ProjectResponse.model_validate,
    )


@router.post("", status_code=201)
def create_project(
    _editor: CatalogEditor,
    body: ProjectPayload,
    cursor: Cursor,
) -> ProjectResponse:
    _ensure_developer_if_owner_exists(cursor, body.owner_id)
    cursor.execute(
        """
        SET NOCOUNT ON;
        INSERT INTO dbo.project (owner_id, name) VALUES (?, ?);
        SELECT CAST(SCOPE_IDENTITY() AS INT)
        """,
        (body.owner_id, body.name),
    )
    project_id = fetch_scalar_int(cursor)
    return _fetch_project_by_id(cursor, project_id)


@router.put("/{project_id}")
def update_project(
    project_id: PathId,
    _editor: CatalogEditor,
    body: ProjectPayload,
    cursor: Cursor,
) -> ProjectResponse:
    # Property writes take the same Project lock before resolving a Primary Seller.
    cursor.execute(
        "SELECT project_id, owner_id FROM dbo.project WITH (UPDLOCK, HOLDLOCK) WHERE project_id = ?",
        (project_id,),
    )
    existing = row_to_dict(cursor, cursor.fetchone())
    if existing is None:
        raise HTTPException(status_code=404, detail="Project not found.")

    if existing["owner_id"] != body.owner_id:
        cursor.execute(
            "SELECT COUNT(*) FROM dbo.property WHERE project_id = ? AND category = 'primary'",
            (project_id,),
        )
        if fetch_scalar_int(cursor) > 0:
            raise HTTPException(
                status_code=409,
                detail="Cannot change Project Seller while Primary Properties reference this Project.",
            )
        _ensure_developer_if_owner_exists(cursor, body.owner_id)

    cursor.execute(
        "UPDATE dbo.project SET owner_id = ?, name = ? WHERE project_id = ?",
        (body.owner_id, body.name, project_id),
    )
    return _fetch_project_by_id(cursor, project_id)
