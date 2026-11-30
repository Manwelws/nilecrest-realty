"""Shared router helpers for pagination, LIKE escaping, and RBAC checks."""

from __future__ import annotations

from typing import Annotated, Any, Generic, TypeVar

from fastapi import Depends, HTTPException, Query
from pydantic import BaseModel

from backend.app.auth import ActiveAgent, AgentProfile, AgentRole

T = TypeVar("T")

PositiveIntId = Annotated[int, Query(ge=1, le=2_147_483_647)]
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


def fetch_scalar_int(cursor: Any) -> int:
    """Read a single integer scalar from the current cursor result."""
    row = cursor.fetchone()
    if row is None or row[0] is None:
        raise HTTPException(status_code=500, detail="Unexpected empty database scalar result.")
    return int(row[0])
