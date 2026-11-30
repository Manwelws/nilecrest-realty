"""Property inventory and reservation workflows."""

from __future__ import annotations

from datetime import date, datetime
from decimal import Decimal
from typing import Annotated, Any, Literal

from fastapi import APIRouter, HTTPException, Query
from pydantic import BaseModel, Field, field_serializer

from backend.app.auth import ActiveAgent, AgentProfile
from backend.app.db import Cursor, format_decimal, row_to_dict
from backend.app.routers.common import (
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
)

PropertyType = Literal[
    "apartment", "villa", "townhouse", "twin_house", "duplex", "penthouse",
    "chalet", "studio", "commercial",
]
PropertyCategory = Literal["primary", "resale"]
FinishingLevel = Literal["core_and_shell", "semi_finished", "fully_finished", "furnished"]
PropertyStatus = Literal["available", "reserved", "off_market", "sold"]
SortColumn = Literal["price", "area_sqm", "created_at", "last_updated", "delivery_date", "property_id"]
SortDirection = Literal["asc", "desc"]
PriceFilter = Annotated[Decimal | None, Query(ge=0, max_digits=14, decimal_places=2)]
AreaFilter = Annotated[Decimal | None, Query(ge=0, max_digits=10, decimal_places=2)]
DbId = Annotated[int, Field(ge=1, le=2_147_483_647)]

router = APIRouter(prefix="/api/properties", tags=["Properties"])

_MANAGER_ROLES = {"branch_manager", "admin"}
_PROPERTY_SELECT = """
    SELECT p.property_id, p.type, p.category, p.area_sqm, p.price, p.[view],
           p.finishing_level, p.status, p.delivery_date, p.last_updated, p.created_at,
           p.location_id, l.city, l.area,
           p.owner_id, od.name AS owner_name, od.owner_type,
           p.project_id, pr.name AS project_name,
           p.agent_id, a.full_name AS agent_name, a.team_id, t.name AS team_name
"""
_PROPERTY_FROM = """
    FROM dbo.property AS p
    JOIN dbo.location AS l ON l.location_id = p.location_id
    JOIN dbo.owner_developer AS od ON od.owner_id = p.owner_id
    LEFT JOIN dbo.project AS pr ON pr.project_id = p.project_id
    JOIN dbo.agent AS a ON a.agent_id = p.agent_id
    LEFT JOIN dbo.team AS t ON t.team_id = a.team_id
"""
_SEARCH_PREDICATE = """(
    p.[view] LIKE ? ESCAPE '~' OR l.city LIKE ? ESCAPE '~'
    OR l.area LIKE ? ESCAPE '~' OR pr.name LIKE ? ESCAPE '~'
    OR od.name LIKE ? ESCAPE '~' OR a.full_name LIKE ? ESCAPE '~'
)"""
_SORT_COLUMNS: dict[SortColumn, str] = {
    "price": "p.price",
    "area_sqm": "p.area_sqm",
    "created_at": "p.created_at",
    "last_updated": "p.last_updated",
    "delivery_date": "p.delivery_date",
    "property_id": "p.property_id",
}
_SORT_DIRECTIONS: dict[SortDirection, str] = {"asc": "ASC", "desc": "DESC"}


class PropertyResponse(BaseModel):
    property_id: int
    type: PropertyType
    category: PropertyCategory
    area_sqm: Decimal
    price: Decimal
    view: str | None
    finishing_level: FinishingLevel
    status: PropertyStatus
    delivery_date: date | None
    last_updated: datetime
    created_at: datetime
    location_id: int
    city: str
    area: str
    owner_id: int
    owner_name: str
    owner_type: Literal["developer", "individual"]
    project_id: int | None
    project_name: str | None
    agent_id: int
    agent_name: str
    team_id: int | None
    team_name: str | None
    can_edit: bool

    @field_serializer("area_sqm", "price", when_used="json")
    def _serialize_decimal(self, value: Decimal) -> str:
        return format_decimal(value)


class PropertyDealSummary(BaseModel):
    deal_id: int
    deal_date: date
    final_price: Decimal
    closing_agent_id: int
    closing_agent_name: str
    client_id: int
    client_name: str

    @field_serializer("final_price", when_used="json")
    def _serialize_price(self, value: Decimal) -> str:
        return format_decimal(value)


class PropertyDetailResponse(PropertyResponse):
    deal: PropertyDealSummary | None


def _own_team(agent: AgentProfile, team_id: int | None) -> bool:
    return agent.role == "team_lead" and agent.team_id is not None and agent.team_id == team_id


def _can_edit(agent: AgentProfile, owner_agent_id: int, team_id: int | None) -> bool:
    return (
        agent.role in _MANAGER_ROLES
        or agent.agent_id == owner_agent_id
        or _own_team(agent, team_id)
    )


def _property_response(row: dict[str, Any], agent: AgentProfile) -> PropertyResponse:
    return PropertyResponse(
        **row,
        can_edit=row["status"] != "sold" and _can_edit(agent, row["agent_id"], row["team_id"]),
    )


@router.get("")
def list_properties(
    agent: ActiveAgent,
    cursor: Cursor,
    status: PropertyStatus | None = None,
    category: PropertyCategory | None = None,
    type: PropertyType | None = None,
    finishing_level: FinishingLevel | None = None,
    location_id: OptionalIntIdFilter = None,
    project_id: OptionalIntIdFilter = None,
    owner_id: OptionalIntIdFilter = None,
    agent_id: OptionalIntIdFilter = None,
    team_id: OptionalIntIdFilter = None,
    min_price: PriceFilter = None,
    max_price: PriceFilter = None,
    min_area: AreaFilter = None,
    max_area: AreaFilter = None,
    q: SearchQuery = None,
    sort_by: SortColumn = "created_at",
    sort_dir: SortDirection = "desc",
    limit: LimitParam = 50,
    offset: OffsetParam = 0,
) -> PaginatedResponse[PropertyResponse]:
    predicates = (
        ("p.status = ?", status),
        ("p.category = ?", category),
        ("p.type = ?", type),
        ("p.finishing_level = ?", finishing_level),
        ("p.location_id = ?", location_id),
        ("p.project_id = ?", project_id),
        ("p.owner_id = ?", owner_id),
        ("p.agent_id = ?", agent_id),
        ("a.team_id = ?", team_id),
        ("p.price >= ?", min_price),
        ("p.price <= ?", max_price),
        ("p.area_sqm >= ?", min_area),
        ("p.area_sqm <= ?", max_area),
    )
    conditions: list[str] = []
    params: list[Any] = []
    for predicate, value in predicates:
        if value is not None:
            conditions.append(predicate)
            params.append(value)
    pattern = like_pattern(q)
    if pattern is not None:
        conditions.append(_SEARCH_PREDICATE)
        params.extend([pattern] * 6)

    order_by = f"{_SORT_COLUMNS[sort_by]} {_SORT_DIRECTIONS[sort_dir]}"
    if sort_by != "property_id":
        order_by += ", p.property_id DESC"
    return paginate_query(
        cursor,
        from_sql=_PROPERTY_FROM,
        select_sql=_PROPERTY_SELECT,
        where_sql="WHERE " + " AND ".join(conditions) if conditions else "",
        order_by_sql=order_by,
        params=tuple(params),
        limit=limit,
        offset=offset,
        row_mapper=lambda row: _property_response(row, agent),
    )


def _fetch_property(cursor: Any, property_id: int, agent: AgentProfile) -> PropertyResponse:
    return fetch_one_or_404(
        cursor,
        f"{_PROPERTY_SELECT} {_PROPERTY_FROM} WHERE p.property_id = ?",
        (property_id,),
        not_found_detail="Property not found.",
        row_mapper=lambda row: _property_response(row, agent),
    )


@router.get("/{property_id}")
def get_property(
    property_id: PathId, agent: ActiveAgent, cursor: Cursor,
) -> PropertyDetailResponse:
    property_record = _fetch_property(cursor, property_id, agent)
    deal = None
    if property_record.status == "sold":
        cursor.execute(
            """
            SELECT d.deal_id, d.deal_date, d.final_price,
                   a.agent_id AS closing_agent_id, a.full_name AS closing_agent_name,
                   c.client_id, c.name AS client_name
            FROM dbo.deal AS d
            JOIN dbo.agent AS a ON a.agent_id = d.agent_id
            JOIN dbo.client AS c ON c.client_id = d.client_id
            WHERE d.property_id = ?
            """,
            (property_id,),
        )
        row = row_to_dict(cursor, cursor.fetchone())
        if row is not None:
            deal = PropertyDealSummary.model_validate(row)
    return PropertyDetailResponse(**property_record.model_dump(), deal=deal)


class PropertyWritePayload(BaseModel):
    type: PropertyType
    category: PropertyCategory
    area_sqm: Decimal = Field(gt=0, max_digits=10, decimal_places=2)
    price: Decimal = Field(gt=0, max_digits=14, decimal_places=2)
    view: str | None = Field(default=None, max_length=100)
    finishing_level: FinishingLevel
    location_id: DbId
    owner_id: DbId | None = None
    project_id: DbId | None = None
    delivery_date: date | None = None
    status: PropertyStatus | None = None
    agent_id: DbId | None = None


class PropertyStatusPayload(BaseModel):
    status: PropertyStatus


class PropertyReassignPayload(BaseModel):
    agent_id: DbId


_STATUS_TRANSITIONS: dict[PropertyStatus, frozenset[PropertyStatus]] = {
    "available": frozenset({"reserved"}),
    "reserved": frozenset({"available", "off_market"}),
    "off_market": frozenset({"reserved"}),
    "sold": frozenset(),
}


def _validate_status(status: PropertyStatus, current: PropertyStatus | None = None) -> None:
    if status == "sold":
        raise HTTPException(status_code=422, detail="Only a finalized Deal can mark a Property as sold.")
    if current is not None and status != current and status not in _STATUS_TRANSITIONS[current]:
        raise HTTPException(
            status_code=422,
            detail="Move the Property through Reserved between Available and Off Market.",
        )


def _resolve_seller(cursor: Any, body: PropertyWritePayload) -> int:
    if body.category == "resale":
        if body.owner_id is None:
            raise HTTPException(status_code=422, detail="Resale Properties require a Seller.")
        return body.owner_id

    if body.project_id is None or body.delivery_date is None:
        raise HTTPException(status_code=422, detail="Primary Properties require a Project and delivery date.")
    cursor.execute(
        "SELECT owner_id FROM dbo.project WITH (UPDLOCK, HOLDLOCK) WHERE project_id = ?",
        (body.project_id,),
    )
    project = cursor.fetchone()
    if project is None:
        raise HTTPException(status_code=404, detail="Project not found.")
    project_owner_id = int(project[0])
    if body.owner_id is not None and body.owner_id != project_owner_id:
        raise HTTPException(status_code=422, detail="Primary property owner_id must match project.owner_id.")
    return project_owner_id


def _write_values(
    body: PropertyWritePayload,
    seller_id: int,
    status: PropertyStatus,
) -> tuple[Any, ...]:
    return (
        body.type, body.category, body.area_sqm, body.price, body.view,
        body.finishing_level, body.location_id, seller_id, body.project_id,
        body.delivery_date, status,
    )


def _lock_target_agent(cursor: Any, agent_id: int) -> dict[str, Any] | None:
    cursor.execute(
        """
        SELECT team_id, is_active
        FROM dbo.agent WITH (UPDLOCK, HOLDLOCK)
        WHERE agent_id = ?
        """,
        (agent_id,),
    )
    return row_to_dict(cursor, cursor.fetchone())


def _validate_target(agent: AgentProfile, target: dict[str, Any] | None) -> None:
    if target is None:
        raise HTTPException(status_code=404, detail="Target Agent not found.")
    if agent.role == "team_lead" and not _own_team(agent, target["team_id"]):
        raise HTTPException(status_code=403, detail="Team Leads can only assign Properties within their own Team.")
    if not target["is_active"]:
        raise HTTPException(status_code=422, detail="Select an active Agent for this Property.")


class PropertyMutationState(BaseModel):
    agent_id: int
    team_id: int | None
    status: PropertyStatus


def _lock_property(cursor: Any, property_id: int) -> PropertyMutationState:
    # Hold the lock until commit so no Deal can finalize the Property between validation and UPDATE.
    existing = fetch_one_or_404(
        cursor,
        """
        SELECT p.agent_id, a.team_id, p.status
        FROM dbo.property AS p WITH (UPDLOCK, HOLDLOCK)
        JOIN dbo.agent AS a ON a.agent_id = p.agent_id
        WHERE p.property_id = ?
        """,
        (property_id,),
        not_found_detail="Property not found.",
        row_mapper=PropertyMutationState.model_validate,
    )
    if existing.status == "sold":
        raise HTTPException(
            status_code=409,
            detail="Sold properties are locked; create a new property listing for a resale.",
        )
    return existing


def _require_property_edit(agent: AgentProfile, existing: PropertyMutationState) -> None:
    if not _can_edit(agent, existing.agent_id, existing.team_id):
        raise HTTPException(status_code=403, detail="You do not have permission to edit this Property.")


@router.post("", status_code=201)
def create_property(agent: ActiveAgent, body: PropertyWritePayload, cursor: Cursor) -> PropertyResponse:
    status = body.status or "available"
    _validate_status(status)
    target_agent_id = body.agent_id if body.agent_id is not None else agent.agent_id
    if agent.role in ("broker", "senior_broker") and agent.agent_id != target_agent_id:
        raise HTTPException(status_code=403, detail="Brokers and Senior Brokers can only create Properties assigned to themselves.")
    _validate_target(agent, _lock_target_agent(cursor, target_agent_id))
    seller_id = _resolve_seller(cursor, body)

    # SCOPE_IDENTITY must execute in the same SQL Server batch as the INSERT.
    cursor.execute(
        """
        SET NOCOUNT ON;
        INSERT INTO dbo.property (
            type, category, area_sqm, price, [view], finishing_level, location_id,
            owner_id, project_id, delivery_date, status, agent_id
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);
        SELECT CAST(SCOPE_IDENTITY() AS INT)
        """,
        (*_write_values(body, seller_id, status), target_agent_id),
    )
    return _fetch_property(cursor, fetch_scalar_int(cursor), agent)


@router.put("/{property_id}")
def update_property(
    property_id: PathId, agent: ActiveAgent, body: PropertyWritePayload, cursor: Cursor,
) -> PropertyResponse:
    target = _lock_target_agent(cursor, body.agent_id) if body.agent_id is not None else None
    existing = _lock_property(cursor, property_id)
    _require_property_edit(agent, existing)
    if body.agent_id is not None:
        if body.agent_id != existing.agent_id:
            raise HTTPException(status_code=403, detail="Use the Property reassignment action to change its Agent.")
        _validate_target(agent, target)

    status = body.status or existing.status
    _validate_status(status, existing.status)
    seller_id = _resolve_seller(cursor, body)
    cursor.execute(
        """
        UPDATE dbo.property
        SET type = ?, category = ?, area_sqm = ?, price = ?, [view] = ?,
            finishing_level = ?, location_id = ?, owner_id = ?, project_id = ?,
            delivery_date = ?, status = ?
        WHERE property_id = ?
        """,
        (*_write_values(body, seller_id, status), property_id),
    )
    return _fetch_property(cursor, property_id, agent)


@router.patch("/{property_id}/status")
def change_property_status(
    property_id: PathId, agent: ActiveAgent, body: PropertyStatusPayload, cursor: Cursor,
) -> PropertyResponse:
    existing = _lock_property(cursor, property_id)
    _require_property_edit(agent, existing)
    _validate_status(body.status, existing.status)
    if body.status != existing.status:
        cursor.execute(
            "UPDATE dbo.property SET status = ? WHERE property_id = ?",
            (body.status, property_id),
        )
    return _fetch_property(cursor, property_id, agent)


@router.patch("/{property_id}/reassign")
def reassign_property(
    property_id: PathId, agent: ActiveAgent, body: PropertyReassignPayload, cursor: Cursor,
) -> PropertyResponse:
    can_reassign = agent.role in _MANAGER_ROLES or agent.role == "team_lead"
    target = _lock_target_agent(cursor, body.agent_id) if can_reassign else None
    existing = _lock_property(cursor, property_id)
    if agent.role not in _MANAGER_ROLES and not _own_team(agent, existing.team_id):
        raise HTTPException(
            status_code=403,
            detail="Only Team Leads for this Team, Branch Managers, and Admins can reassign this Property.",
        )
    _validate_target(agent, target)
    if existing.agent_id != body.agent_id:
        cursor.execute(
            "UPDATE dbo.property SET agent_id = ? WHERE property_id = ?",
            (body.agent_id, property_id),
        )
    return _fetch_property(cursor, property_id, agent)
