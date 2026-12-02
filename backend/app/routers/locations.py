"""Locations endpoints for normalized City / Area pairs."""

from __future__ import annotations

from datetime import datetime
from typing import Annotated, Any

from fastapi import APIRouter, HTTPException, Query
from pydantic import BaseModel, Field, field_validator

from backend.app.auth import ActiveAgent
from backend.app.db import Cursor
from backend.app.routers.common import (
    CatalogEditor,
    LimitParam,
    OffsetParam,
    PaginatedResponse,
    PathId,
    SearchQuery,
    fetch_one_or_404,
    fetch_scalar_int,
    like_pattern,
    paginate_query,
    strip_non_blank,
    strip_optional_text,
)

router = APIRouter(prefix="/api/locations", tags=["Locations"])

_LOCATION_SELECT = "SELECT l.location_id, l.city, l.area, l.created_at"
_LOCATION_FROM = "FROM dbo.location AS l"


class LocationPayload(BaseModel):
    city: str = Field(min_length=1, max_length=100)
    area: str = Field(min_length=1, max_length=120)

    @field_validator("city", "area")
    @classmethod
    def _clean_text(cls, value: str, info) -> str:
        return strip_non_blank(value, f"Location {info.field_name}")


class LocationResponse(BaseModel):
    location_id: int
    city: str
    area: str
    created_at: datetime


def _fetch_location_by_id(cursor: Any, location_id: int) -> LocationResponse:
    return fetch_one_or_404(
        cursor,
        f"{_LOCATION_SELECT} {_LOCATION_FROM} WHERE l.location_id = ?",
        (location_id,),
        not_found_detail="Location not found.",
        row_mapper=LocationResponse.model_validate,
    )


@router.get("")
def list_locations(
    _agent: ActiveAgent,
    cursor: Cursor,
    city: Annotated[str | None, Query(max_length=100)] = None,
    q: SearchQuery = None,
    limit: LimitParam = 50,
    offset: OffsetParam = 0,
) -> PaginatedResponse[LocationResponse]:
    normalized_city = strip_optional_text(city)
    pattern = like_pattern(q)
    where_sql = """
        WHERE (CAST(? AS NVARCHAR(100)) IS NULL OR l.city = ?)
          AND (CAST(? AS NVARCHAR(1024)) IS NULL
               OR l.city LIKE ? ESCAPE '~'
               OR l.area LIKE ? ESCAPE '~')
    """
    return paginate_query(
        cursor,
        from_sql=_LOCATION_FROM,
        select_sql=_LOCATION_SELECT,
        where_sql=where_sql,
        order_by_sql="l.city ASC, l.area ASC, l.location_id ASC",
        params=(normalized_city, normalized_city, pattern, pattern, pattern),
        limit=limit,
        offset=offset,
        row_mapper=LocationResponse.model_validate,
    )


@router.post("", status_code=201)
def create_location(
    _editor: CatalogEditor,
    body: LocationPayload,
    cursor: Cursor,
) -> LocationResponse:
    cursor.execute(
        """
        SET NOCOUNT ON;
        INSERT INTO dbo.location (city, area) VALUES (?, ?);
        SELECT CAST(SCOPE_IDENTITY() AS INT)
        """,
        (body.city, body.area),
    )
    location_id = fetch_scalar_int(cursor)
    return _fetch_location_by_id(cursor, location_id)


@router.put("/{location_id}")
def update_location(
    location_id: PathId,
    _editor: CatalogEditor,
    body: LocationPayload,
    cursor: Cursor,
) -> LocationResponse:
    cursor.execute(
        "SELECT location_id FROM dbo.location WHERE location_id = ?",
        (location_id,),
    )
    if cursor.fetchone() is None:
        raise HTTPException(status_code=404, detail="Location not found.")

    cursor.execute(
        "UPDATE dbo.location SET city = ?, area = ? WHERE location_id = ?",
        (body.city, body.area, location_id),
    )
    return _fetch_location_by_id(cursor, location_id)
