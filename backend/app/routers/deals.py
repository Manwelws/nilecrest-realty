"""Finalized Deals ledger and atomic sale closure endpoints."""

from __future__ import annotations

from datetime import date, datetime
from decimal import Decimal
from typing import Annotated, Any

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, ConfigDict, Field, field_serializer

from backend.app.auth import ActiveAgent, AgentProfile
from backend.app.db import Cursor, format_decimal, row_to_dict
from backend.app.routers.common import (
    LimitParam,
    OffsetParam,
    OptionalIntIdFilter,
    PaginatedResponse,
    PathId,
    fetch_one_or_404,
    fetch_scalar_int,
    format_property_title,
    paginate_query,
)

DbId = Annotated[int, Field(ge=1, le=2_147_483_647)]

router = APIRouter(prefix="/api/deals", tags=["Deals"])

_DEAL_SELECT = """
    SELECT d.deal_id,
           d.agent_id, ca.full_name AS agent_name,
           ca.team_id, t.name AS team_name,
           d.client_id, c.name AS client_name,
           c.agent_id AS client_agent_id, cla.full_name AS client_agent_name,
           cla.team_id AS client_team_id,
           d.property_id,
           p.type AS property_type, p.category AS property_category,
           p.area_sqm,
           l.city AS property_city, l.area AS property_area,
           pr.name AS project_name,
           p.agent_id AS property_agent_id, pa.full_name AS property_agent_name,
           pa.team_id AS property_team_id,
           d.deal_date, d.final_price, d.agency_commission, d.broker_commission,
           d.created_at
"""

_DEAL_FROM = """
    FROM dbo.deal AS d
    JOIN dbo.agent AS ca ON ca.agent_id = d.agent_id
    LEFT JOIN dbo.team AS t ON t.team_id = ca.team_id
    JOIN dbo.client AS c ON c.client_id = d.client_id
    JOIN dbo.agent AS cla ON cla.agent_id = c.agent_id
    JOIN dbo.property AS p ON p.property_id = d.property_id
    JOIN dbo.location AS l ON l.location_id = p.location_id
    LEFT JOIN dbo.project AS pr ON pr.project_id = p.project_id
    JOIN dbo.agent AS pa ON pa.agent_id = p.agent_id
"""


class DealResponse(BaseModel):
    deal_id: int
    agent_id: int
    agent_name: str
    team_id: int | None
    team_name: str | None
    client_id: int
    client_name: str
    client_agent_id: int
    client_agent_name: str
    property_id: int
    property_type: str
    property_category: str
    area_sqm: Decimal
    city: str
    area: str
    project_name: str | None
    property_title: str
    property_agent_id: int
    property_agent_name: str
    deal_date: date
    final_price: Decimal
    agency_commission: Decimal
    broker_commission: Decimal
    created_at: datetime

    @field_serializer("area_sqm", "final_price", "agency_commission", "broker_commission", when_used="json")
    def _serialize_decimal(self, value: Decimal) -> str:
        return format_decimal(value)


def _row_to_deal(row: dict[str, Any]) -> DealResponse:
    return DealResponse(
        deal_id=row["deal_id"],
        agent_id=row["agent_id"],
        agent_name=row["agent_name"],
        team_id=row["team_id"],
        team_name=row["team_name"],
        client_id=row["client_id"],
        client_name=row["client_name"],
        client_agent_id=row["client_agent_id"],
        client_agent_name=row["client_agent_name"],
        property_id=row["property_id"],
        property_type=row["property_type"],
        property_category=row["property_category"],
        area_sqm=Decimal(str(row["area_sqm"])),
        city=row["property_city"],
        area=row["property_area"],
        project_name=row["project_name"],
        property_title=format_property_title(row),
        property_agent_id=row["property_agent_id"],
        property_agent_name=row["property_agent_name"],
        deal_date=row["deal_date"],
        final_price=Decimal(str(row["final_price"])),
        agency_commission=Decimal(str(row["agency_commission"])),
        broker_commission=Decimal(str(row["broker_commission"])),
        created_at=row["created_at"],
    )


def _can_view_deal(caller: AgentProfile, row: dict[str, Any]) -> bool:
    if caller.role in ("senior_broker", "branch_manager", "admin"):
        return True
    involved_agents = (row["agent_id"], row["property_agent_id"], row["client_agent_id"])
    if caller.agent_id in involved_agents:
        return True
    if caller.role == "team_lead" and caller.team_id is not None:
        involved_teams = (row["team_id"], row["property_team_id"], row["client_team_id"])
        return caller.team_id in involved_teams
    return False


def _rbac_scope_sql(caller: AgentProfile) -> tuple[str | None, tuple[Any, ...]]:
    if caller.role in ("senior_broker", "branch_manager", "admin"):
        return None, ()
    if caller.role == "team_lead" and caller.team_id is not None:
        return (
            "(d.agent_id = ? OR p.agent_id = ? OR c.agent_id = ? "
            "OR ca.team_id = ? OR pa.team_id = ? OR cla.team_id = ?)",
            (
                caller.agent_id,
                caller.agent_id,
                caller.agent_id,
                caller.team_id,
                caller.team_id,
                caller.team_id,
            ),
        )
    return (
        "(d.agent_id = ? OR p.agent_id = ? OR c.agent_id = ?)",
        (caller.agent_id, caller.agent_id, caller.agent_id),
    )


@router.get("")
def list_deals(
    agent: ActiveAgent,
    cursor: Cursor,
    agent_id: OptionalIntIdFilter = None,
    client_id: OptionalIntIdFilter = None,
    property_id: OptionalIntIdFilter = None,
    date_from: date | None = None,
    date_to: date | None = None,
    limit: LimitParam = 50,
    offset: OffsetParam = 0,
) -> PaginatedResponse[DealResponse]:
    conditions: list[str] = []
    params: list[Any] = []

    scope_sql, scope_params = _rbac_scope_sql(agent)
    if scope_sql is not None:
        conditions.append(scope_sql)
        params.extend(scope_params)

    filters = (
        ("d.agent_id = ?", agent_id),
        ("d.client_id = ?", client_id),
        ("d.property_id = ?", property_id),
        ("d.deal_date >= ?", date_from),
        ("d.deal_date <= ?", date_to),
    )
    for predicate, value in filters:
        if value is not None:
            conditions.append(predicate)
            params.append(value)

    where_sql = "WHERE " + " AND ".join(conditions) if conditions else ""
    return paginate_query(
        cursor,
        from_sql=_DEAL_FROM,
        select_sql=_DEAL_SELECT,
        where_sql=where_sql,
        order_by_sql="d.deal_date DESC, d.deal_id DESC",
        params=tuple(params),
        limit=limit,
        offset=offset,
        row_mapper=_row_to_deal,
    )


class DealCreatePayload(BaseModel):
    model_config = ConfigDict(extra="forbid")

    property_id: DbId
    client_id: DbId
    deal_date: date
    final_price: Decimal = Field(gt=0, max_digits=14, decimal_places=2)
    agent_id: DbId | None = None


@router.get("/{deal_id}")
def get_deal(deal_id: PathId, agent: ActiveAgent, cursor: Cursor) -> DealResponse:
    def map_and_authorize(row: dict[str, Any]) -> DealResponse:
        if not _can_view_deal(agent, row):
            raise HTTPException(
                status_code=403,
                detail="You do not have permission to view this Deal.",
            )
        return _row_to_deal(row)

    return fetch_one_or_404(
        cursor,
        f"{_DEAL_SELECT} {_DEAL_FROM} WHERE d.deal_id = ?",
        (deal_id,),
        not_found_detail="Deal not found.",
        row_mapper=map_and_authorize,
    )


@router.post("", status_code=201)
def create_deal(agent: ActiveAgent, body: DealCreatePayload, cursor: Cursor) -> DealResponse:
    closing_agent_id = body.agent_id if body.agent_id is not None else agent.agent_id
    if closing_agent_id != agent.agent_id and agent.role not in ("branch_manager", "admin"):
        raise HTTPException(
            status_code=403,
            detail="Only Branch Managers or Admins can record a Deal for another Closing Agent.",
        )

    cursor.execute(
        "SELECT agent_id, is_active FROM dbo.agent WHERE agent_id = ?",
        (closing_agent_id,),
    )
    target_agent = row_to_dict(cursor, cursor.fetchone())
    if target_agent is None:
        raise HTTPException(status_code=404, detail="Closing Agent not found.")
    if not target_agent["is_active"]:
        raise HTTPException(status_code=422, detail="Cannot assign Deal to an inactive Agent.")

    # Hold UPDLOCK, HOLDLOCK until commit so concurrent sales serialize cleanly with trg_deal_after_insert.
    cursor.execute(
        "SELECT property_id, status FROM dbo.property WITH (UPDLOCK, HOLDLOCK) WHERE property_id = ?",
        (body.property_id,),
    )
    if cursor.fetchone() is None:
        raise HTTPException(status_code=404, detail="Property not found.")

    cursor.execute("SELECT client_id FROM dbo.client WHERE client_id = ?", (body.client_id,))
    if cursor.fetchone() is None:
        raise HTTPException(status_code=404, detail="Client not found.")

    # Never write PERSISTED computed columns (agency_commission / broker_commission).
    cursor.execute(
        """
        SET NOCOUNT ON;
        INSERT INTO dbo.deal (agent_id, client_id, property_id, deal_date, final_price)
        VALUES (?, ?, ?, ?, ?);
        SELECT CAST(SCOPE_IDENTITY() AS INT)
        """,
        (closing_agent_id, body.client_id, body.property_id, body.deal_date, body.final_price),
    )
    deal_id = fetch_scalar_int(cursor)
    return fetch_one_or_404(
        cursor,
        f"{_DEAL_SELECT} {_DEAL_FROM} WHERE d.deal_id = ?",
        (deal_id,),
        not_found_detail="Deal not found.",
        row_mapper=_row_to_deal,
    )
