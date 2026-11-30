"""Clients directory endpoints with E.164 normalization and scoped editing."""

from __future__ import annotations

import re
from datetime import date, datetime
from decimal import Decimal
from typing import Any, Literal

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, EmailStr, Field, field_validator

from backend.app.auth import ActiveAgent, AgentProfile
from backend.app.db import DECIMAL_QUANTIZER, Cursor, row_to_dict, rows_to_dicts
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
    strip_non_blank,
    strip_optional_text,
)
from backend.app.utils.phone import normalize_e164_phone

ClientType = Literal["end_user", "investor", "corporate"]

router = APIRouter(prefix="/api/clients", tags=["Clients"])

_EGYPT_PARTIAL_PHONE_RE = re.compile(r"^01\d*$")

_CLIENT_SELECT = """
    SELECT c.client_id, c.agent_id, a.full_name AS agent_name,
           a.team_id, t.name AS team_name,
           c.name, c.phone, c.email, c.type, c.created_at
"""
_CLIENT_FROM = """
    FROM dbo.client AS c
    JOIN dbo.agent AS a ON a.agent_id = c.agent_id
    LEFT JOIN dbo.team AS t ON t.team_id = a.team_id
"""


class ClientResponse(BaseModel):
    client_id: int
    agent_id: int
    agent_name: str
    team_id: int | None
    team_name: str | None
    name: str
    phone: str
    email: str | None
    type: ClientType
    created_at: datetime
    can_edit: bool


class ClientDealSummary(BaseModel):
    deal_id: int
    deal_date: date
    property_id: int
    property_title: str
    agent_id: int
    agent_name: str
    final_price: Decimal
    agency_commission: Decimal
    broker_commission: Decimal
    created_at: datetime


class ClientDetailResponse(ClientResponse):
    recent_deals: list[ClientDealSummary]


class ClientUpdatePayload(BaseModel):
    name: str = Field(min_length=1, max_length=150)
    phone: str = Field(min_length=1, max_length=30)
    email: EmailStr | None = None
    type: ClientType

    @field_validator("name")
    @classmethod
    def _clean_name(cls, value: str) -> str:
        return strip_non_blank(value, "Client name")

    @field_validator("email", mode="before")
    @classmethod
    def _clean_email(cls, value: Any) -> Any:
        return strip_optional_text(value)


class ClientCreatePayload(ClientUpdatePayload):
    agent_id: int | None = Field(default=None, ge=1, le=2_147_483_647)


class ClientReassignPayload(BaseModel):
    agent_id: int = Field(ge=1, le=2_147_483_647)


def _can_edit_client(caller: AgentProfile, owner_agent_id: int, owner_team_id: int | None) -> bool:
    if caller.role in ("branch_manager", "admin"):
        return True
    if caller.agent_id == owner_agent_id:
        return True
    if caller.role == "team_lead" and caller.team_id is not None:
        return caller.team_id == owner_team_id
    return False


def _row_to_client(row: dict[str, Any], caller: AgentProfile) -> ClientResponse:
    return ClientResponse(
        client_id=row["client_id"],
        agent_id=row["agent_id"],
        agent_name=row["agent_name"],
        team_id=row["team_id"],
        team_name=row["team_name"],
        name=row["name"],
        phone=row["phone"],
        email=row["email"],
        type=row["type"],
        created_at=row["created_at"],
        can_edit=_can_edit_client(caller, row["agent_id"], row["team_id"]),
    )


@router.get("")
def list_clients(
    agent: ActiveAgent,
    cursor: Cursor,
    q: SearchQuery = None,
    phone: str | None = None,
    type: ClientType | None = None,
    agent_id: OptionalIntIdFilter = None,
    team_id: OptionalIntIdFilter = None,
    limit: LimitParam = 50,
    offset: OffsetParam = 0,
) -> PaginatedResponse[ClientResponse]:
    normalized_phone = normalize_e164_phone(phone) if phone is not None else None
    pattern = like_pattern(q)
    stripped_q = q.strip() if q else ""
    egypt_prefix_pattern = (
        f"+2{stripped_q}%"
        if stripped_q and _EGYPT_PARTIAL_PHONE_RE.match(stripped_q)
        else None
    )
    where_sql = """
        WHERE (CAST(? AS VARCHAR(30)) IS NULL OR c.phone = ?)
          AND (CAST(? AS VARCHAR(30)) IS NULL OR c.type = ?)
          AND (CAST(? AS INT) IS NULL OR c.agent_id = ?)
          AND (CAST(? AS INT) IS NULL OR a.team_id = ?)
          AND (
                CAST(? AS NVARCHAR(1024)) IS NULL
                OR c.name LIKE ? ESCAPE '~'
                OR c.phone LIKE ? ESCAPE '~'
                OR c.email LIKE ? ESCAPE '~'
                OR (CAST(? AS VARCHAR(35)) IS NOT NULL AND c.phone LIKE ? ESCAPE '~')
              )
    """
    return paginate_query(
        cursor,
        from_sql=_CLIENT_FROM,
        select_sql=_CLIENT_SELECT,
        where_sql=where_sql,
        order_by_sql="c.client_id DESC",
        params=(
            normalized_phone,
            normalized_phone,
            type,
            type,
            agent_id,
            agent_id,
            team_id,
            team_id,
            pattern,
            pattern,
            pattern,
            pattern,
            egypt_prefix_pattern,
            egypt_prefix_pattern,
        ),
        limit=limit,
        offset=offset,
        row_mapper=lambda row: _row_to_client(row, agent),
    )


def _fetch_client_by_id(cursor: Any, client_id: int, caller: AgentProfile) -> ClientResponse:
    return fetch_one_or_404(
        cursor,
        f"{_CLIENT_SELECT} {_CLIENT_FROM} WHERE c.client_id = ?",
        (client_id,),
        not_found_detail="Client not found.",
        row_mapper=lambda row: _row_to_client(row, caller),
    )


def _quantize_money(value: Any) -> Decimal:
    return Decimal(str(value)).quantize(DECIMAL_QUANTIZER)


def _format_property_title(row: dict[str, Any]) -> str:
    prop_type = str(row["property_type"]).replace("_", " ").title()
    category = str(row["property_category"]).capitalize()
    location = f"{row['property_area']}, {row['property_city']}"
    prefix = f"{row['project_name']} · " if row.get("project_name") else ""
    return f"{prefix}{prop_type} ({category}) · {location}"


@router.get("/{client_id}")
def get_client_detail(
    client_id: PathId,
    agent: ActiveAgent,
    cursor: Cursor,
) -> ClientDetailResponse:
    base = _fetch_client_by_id(cursor, client_id, agent)
    cursor.execute(
        """
        SELECT d.deal_id, d.deal_date, d.property_id,
               p.type AS property_type, p.category AS property_category, p.area_sqm,
               loc.city AS property_city, loc.area AS property_area,
               proj.name AS project_name,
               d.agent_id, a.full_name AS agent_name,
               d.final_price, d.agency_commission, d.broker_commission, d.created_at
        FROM dbo.deal AS d
        JOIN dbo.property AS p ON p.property_id = d.property_id
        JOIN dbo.location AS loc ON loc.location_id = p.location_id
        LEFT JOIN dbo.project AS proj ON proj.project_id = p.project_id
        JOIN dbo.agent AS a ON a.agent_id = d.agent_id
        WHERE d.client_id = ?
        ORDER BY d.deal_date DESC, d.deal_id DESC
        OFFSET CAST(? AS INT) ROWS FETCH NEXT CAST(? AS INT) ROWS ONLY
        """,
        (client_id, 0, 10),
    )
    deals = [
        ClientDealSummary(
            deal_id=row["deal_id"],
            deal_date=row["deal_date"],
            property_id=row["property_id"],
            property_title=_format_property_title(row),
            agent_id=row["agent_id"],
            agent_name=row["agent_name"],
            final_price=_quantize_money(row["final_price"]),
            agency_commission=_quantize_money(row["agency_commission"]),
            broker_commission=_quantize_money(row["broker_commission"]),
            created_at=row["created_at"],
        )
        for row in rows_to_dicts(cursor)
    ]
    return ClientDetailResponse(**base.model_dump(), recent_deals=deals)


def _validate_target_agent(
    cursor: Any,
    caller: AgentProfile,
    target_agent_id: int,
    *,
    action: str,
) -> int:
    row = fetch_one_or_404(
        cursor,
        "SELECT agent_id, team_id, is_active FROM dbo.agent WHERE agent_id = ?",
        (target_agent_id,),
        not_found_detail="Target Agent not found.",
        row_mapper=lambda r: r,
    )
    resolved_id = int(row["agent_id"])
    target_team_id = row["team_id"]
    target_is_active = bool(row["is_active"])

    if caller.role == "team_lead" and (caller.team_id is None or target_team_id != caller.team_id):
        raise HTTPException(
            status_code=403,
            detail=f"Team Leads can only {action} Clients within their own team.",
        )
    if not target_is_active:
        raise HTTPException(
            status_code=422,
            detail=f"Cannot {action} Client to an inactive Agent.",
        )
    return resolved_id


@router.post("", status_code=201)
def create_client(
    agent: ActiveAgent,
    body: ClientCreatePayload,
    cursor: Cursor,
) -> ClientResponse:
    normalized_phone = normalize_e164_phone(body.phone)
    target_agent_id = body.agent_id if body.agent_id is not None else agent.agent_id

    if agent.role in ("broker", "senior_broker"):
        if target_agent_id != agent.agent_id:
            raise HTTPException(
                status_code=403,
                detail="Brokers and Senior Brokers can only create Clients assigned to themselves.",
            )
    else:
        target_agent_id = _validate_target_agent(cursor, agent, target_agent_id, action="assign")

    cursor.execute(
        """
        INSERT INTO dbo.client (agent_id, name, phone, email, type)
        VALUES (?, ?, ?, ?, ?)
        """,
        (target_agent_id, body.name, normalized_phone, str(body.email) if body.email else None, body.type),
    )
    cursor.execute("SELECT CAST(SCOPE_IDENTITY() AS INT)")
    client_id = fetch_scalar_int(cursor)
    return _fetch_client_by_id(cursor, client_id, agent)


@router.put("/{client_id}")
def update_client(
    client_id: PathId,
    agent: ActiveAgent,
    body: ClientUpdatePayload,
    cursor: Cursor,
) -> ClientResponse:
    existing = _fetch_client_by_id(cursor, client_id, agent)
    if not existing.can_edit:
        raise HTTPException(
            status_code=403,
            detail="You do not have permission to edit this Client.",
        )

    normalized_phone = normalize_e164_phone(body.phone)
    cursor.execute(
        """
        UPDATE dbo.client
        SET name = ?, phone = ?, email = ?, type = ?
        WHERE client_id = ?
        """,
        (body.name, normalized_phone, str(body.email) if body.email else None, body.type, client_id),
    )
    return _fetch_client_by_id(cursor, client_id, agent)


@router.patch("/{client_id}/reassign")
def reassign_client(
    client_id: PathId,
    agent: ActiveAgent,
    body: ClientReassignPayload,
    cursor: Cursor,
) -> ClientResponse:
    if agent.role in ("broker", "senior_broker"):
        raise HTTPException(
            status_code=403,
            detail="Only Team Leads, Branch Managers, or Admins can reassign Clients.",
        )

    existing = _fetch_client_by_id(cursor, client_id, agent)

    if agent.role == "team_lead" and (agent.team_id is None or existing.team_id != agent.team_id):
        raise HTTPException(
            status_code=403,
            detail="Team Leads can only reassign Clients within their own team.",
        )

    target_agent_id = _validate_target_agent(cursor, agent, body.agent_id, action="reassign")

    cursor.execute(
        "UPDATE dbo.client SET agent_id = ? WHERE client_id = ?",
        (target_agent_id, client_id),
    )
    return _fetch_client_by_id(cursor, client_id, agent)
