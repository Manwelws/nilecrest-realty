"""Locations endpoints for normalized City / Area pairs."""

from __future__ import annotations

from datetime import datetime
from typing import Annotated, Any

from fastapi import APIRouter, HTTPException, Path, Query
from pydantic import BaseModel, Field, field_validator

from backend.app.auth import ActiveAgent
from backend.app.db import Cursor, row_to_dict, rows_to_dicts
from backend.app.routers.common import (
    CatalogEditor,
    LimitParam,
    OffsetParam,
    PaginatedResponse,
    SearchQuery,
    fetch_scalar_int,
    like_pattern,
)

LocationIdPath = Annotated[int, Path(ge=1, le=2_147_483_647)]

router = APIRouter(prefix="/api/locations", tags=["Locations"])

_LOCATION_SELECT = """
    SELECT l.location_id, l.city, l.area, l.created_at
    FROM dbo.location AS l
"""


class LocationPayload(BaseModel):
    city: str = Field(min_length=1, max_length=100)
    area: str = Field(min_length=1, max_length=120)

    @field_validator("city", "area")
    @classmethod
    def _clean_text(cls, value: str, info) -> str:
        trimmed = value.strip()
        if not trimmed:
            raise ValueError(f"Location {info.field_name} cannot be blank")
        return trimmed


class LocationResponse(BaseModel):
    location_id: int
    city: str
    area: str
    created_at: datetime


def _fetch_location_by_id(cursor: Any, location_id: int) -> LocationResponse:
    cursor.execute(_LOCATION_SELECT + "WHERE l.location_id = ?", (location_id,))
    row = row_to_dict(cursor, cursor.fetchone())
    if row is None:
        raise HTTPException(status_code=404, detail="Location not found.")
    return LocationResponse.model_validate(row)


@router.get("")
def list_locations(
    _agent: ActiveAgent,
    cursor: Cursor,
    city: Annotated[str | None, Query(max_length=100)] = None,
    q: SearchQuery = None,
    limit: LimitParam = 50,
    offset: OffsetParam = 0,
) -> PaginatedResponse[LocationResponse]:
    city_filter = city.strip() if city else ""
    normalized_city = city_filter or None
    pattern = like_pattern(q)
    where_sql = """
        WHERE (CAST(? AS NVARCHAR(100)) IS NULL OR l.city = ?)
          AND (CAST(? AS NVARCHAR(1024)) IS NULL
               OR l.city LIKE ? ESCAPE '~'
               OR l.area LIKE ? ESCAPE '~')
    """
    filter_params = (normalized_city, normalized_city, pattern, pattern, pattern)

    cursor.execute(
        f"SELECT COUNT(*) FROM dbo.location AS l {where_sql}",
        filter_params,
    )
    total = fetch_scalar_int(cursor)

    cursor.execute(
        _LOCATION_SELECT
        + f"""
        {where_sql}
        ORDER BY l.city ASC, l.area ASC, l.location_id ASC
        OFFSET CAST(? AS INT) ROWS FETCH NEXT CAST(? AS INT) ROWS ONLY
        """,
        (*filter_params, offset, limit),
    )
    items = [LocationResponse.model_validate(row) for row in rows_to_dicts(cursor)]
    return PaginatedResponse(items=items, total=total, limit=limit, offset=offset)


@router.post("", status_code=201)
def create_location(
    _editor: CatalogEditor,
    body: LocationPayload,
    cursor: Cursor,
) -> LocationResponse:
    cursor.execute(
        "INSERT INTO dbo.location (city, area) VALUES (?, ?)",
        (body.city, body.area),
    )
    cursor.execute("SELECT CAST(SCOPE_IDENTITY() AS INT)")
    location_id = fetch_scalar_int(cursor)
    return _fetch_location_by_id(cursor, location_id)


@router.put("/{location_id}")
def update_location(
    location_id: LocationIdPath,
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
