"""Shared router helpers for pagination, LIKE escaping, validation, and RBAC checks."""

from __future__ import annotations

from collections.abc import Callable
from typing import Annotated, Any, Generic, TypeVar

from fastapi import Depends, HTTPException, Path, Query
from pydantic import BaseModel, Field

from backend.app.auth import ActiveAgent, AgentProfile, AgentRole
from backend.app.db import row_to_dict, rows_to_dicts

T = TypeVar("T")

DbId = Annotated[int, Field(ge=1, le=2_147_483_647)]
PathId = Annotated[int, Path(ge=1, le=2_147_483_647)]
OptionalIntIdFilter = Annotated[int | None, Query(ge=1, le=2_147_483_647)]
SearchQuery = Annotated[str | None, Query(max_length=255)]
LimitParam = Annotated[int, Query(ge=1, le=200)]
OffsetParam = Annotated[int, Query(ge=0)]

CATALOG_EDITOR_ROLES: frozenset[AgentRole] = frozenset(
    {"senior_broker", "team_lead", "branch_manager", "admin"}
)


class PaginatedResponse(BaseModel, Generic[T]):
    """Standardized pagination envelope for collection GET endpoints."""

    items: list[T]
    total: int
    limit: int
    offset: int


def like_pattern(q: str | None) -> str | None:
    """Build an escaped SQL LIKE pattern ('%term%') using '~' as the ESCAPE char."""
    term = q.strip() if q else ""
    if not term:
        return None
    escaped = (
        term.replace("~", "~~")
        .replace("%", "~%")
        .replace("_", "~_")
        .replace("[", "~[")
    )
    return f"%{escaped}%"


def require_catalog_editor(agent: ActiveAgent) -> AgentProfile:
    """Restrict catalog writes (Sellers, Projects, Locations) to Senior Broker+ roles."""
    if agent.role not in CATALOG_EDITOR_ROLES:
        raise HTTPException(
            status_code=403,
            detail="Only Senior Brokers, Team Leads, Branch Managers, or Admins can manage Sellers, Projects, and Locations.",
        )
    return agent


CatalogEditor = Annotated[AgentProfile, Depends(require_catalog_editor)]


def strip_non_blank(value: str, label: str) -> str:
    """Trim surrounding whitespace and reject blank strings."""
    trimmed = value.strip()
    if not trimmed:
        raise ValueError(f"{label} cannot be blank")
    return trimmed


def strip_optional_text(value: Any) -> Any:
    """Trim optional text fields, converting whitespace-only strings to None."""
    if value is None or not isinstance(value, str):
        return value
    return value.strip() or None


def fetch_scalar_int(cursor: Any) -> int:
    """Read a single integer scalar from the current cursor result."""
    row = cursor.fetchone()
    if row is None or row[0] is None:
        raise HTTPException(status_code=500, detail="Unexpected empty database scalar result.")
    return int(row[0])


def format_property_title(row: dict[str, Any]) -> str:
    """Format a concise human-readable Property title from joined property/location/project columns."""
    prop_type = str(row["property_type"]).replace("_", " ").title()
    category = str(row["property_category"]).capitalize()
    location = f"{row['property_area']}, {row['property_city']}"
    prefix = f"{row['project_name']} · " if row.get("project_name") else ""
    return f"{prefix}{prop_type} ({category}) · {location}"


def fetch_one_or_404(
    cursor: Any,
    sql: str,
    params: tuple[Any, ...],
    *,
    not_found_detail: str,
    row_mapper: Callable[[dict[str, Any]], T],
) -> T:
    """Execute a single-row query or raise 404 when no row is returned."""
    cursor.execute(sql, params)
    row = row_to_dict(cursor, cursor.fetchone())
    if row is None:
        raise HTTPException(status_code=404, detail=not_found_detail)
    return row_mapper(row)


def paginate_query(
    cursor: Any,
    *,
    from_sql: str,
    select_sql: str,
    where_sql: str,
    order_by_sql: str,
    params: tuple[Any, ...],
    limit: int,
    offset: int,
    row_mapper: Callable[[dict[str, Any]], T],
) -> PaginatedResponse[T]:
    """Execute COUNT(*) and OFFSET/FETCH queries and wrap results in PaginatedResponse."""
    cursor.execute(f"SELECT COUNT(*) {from_sql} {where_sql}", params)
    total = fetch_scalar_int(cursor)

    cursor.execute(
        f"""
        {select_sql}
        {from_sql}
        {where_sql}
        ORDER BY {order_by_sql}
        OFFSET CAST(? AS INT) ROWS FETCH NEXT CAST(? AS INT) ROWS ONLY
        """,
        (*params, offset, limit),
    )
    items = [row_mapper(row) for row in rows_to_dicts(cursor)]
    return PaginatedResponse(items=items, total=total, limit=limit, offset=offset)
