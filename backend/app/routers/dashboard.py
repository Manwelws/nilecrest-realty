"""Role-scoped Brokerage Dashboard and SQL analytics endpoints."""

from __future__ import annotations

from datetime import date
from decimal import Decimal
from typing import Any

from fastapi import APIRouter
from pydantic import BaseModel, field_serializer

from backend.app.auth import ActiveAgent
from backend.app.db import Cursor, format_decimal, row_to_dict, rows_to_dicts
from backend.app.routers.common import fetch_scalar_int
from backend.app.routers.deals import (
    DEAL_FROM,
    DEAL_SELECT,
    DealResponse,
    deal_rbac_scope_sql,
    row_to_deal,
)

router = APIRouter(prefix="/api/dashboard", tags=["Dashboard"])

_RECENT_DEALS_LIMIT = 10
_LEADERBOARD_LIMIT = 10


def _to_decimal(value: Any) -> Decimal:
    return value if isinstance(value, Decimal) else Decimal(str(value))


class InventoryByStatus(BaseModel):
    available: int
    reserved: int
    sold: int
    off_market: int


class InventoryByCategory(BaseModel):
    primary: int
    resale: int


class InventoryByCityItem(BaseModel):
    city: str
    count: int


class DealsSummary(BaseModel):
    deal_count: int
    total_final_price: Decimal
    total_agency_commission: Decimal
    total_broker_commission: Decimal

    @field_serializer(
        "total_final_price",
        "total_agency_commission",
        "total_broker_commission",
        when_used="json",
    )
    def _serialize_decimal(self, value: Decimal) -> str:
        return format_decimal(value)


class TopClosingAgentItem(BaseModel):
    agent_id: int
    full_name: str
    deal_count: int
    total_final_price: Decimal
    total_broker_commission: Decimal

    @field_serializer("total_final_price", "total_broker_commission", when_used="json")
    def _serialize_decimal(self, value: Decimal) -> str:
        return format_decimal(value)


class DashboardSummaryResponse(BaseModel):
    inventory_by_status: InventoryByStatus
    inventory_by_category: InventoryByCategory
    inventory_by_city: list[InventoryByCityItem]
    deals_summary: DealsSummary
    active_clients_count: int
    top_closing_agents: list[TopClosingAgentItem]
    recent_deals: list[DealResponse]


def _fetch_inventory(
    cursor: Any,
) -> tuple[InventoryByStatus, InventoryByCategory, list[InventoryByCityItem]]:
    cursor.execute(
        """
        SELECT COALESCE(SUM(CASE WHEN status = 'available' THEN 1 ELSE 0 END), 0) AS available_count,
               COALESCE(SUM(CASE WHEN status = 'reserved' THEN 1 ELSE 0 END), 0) AS reserved_count,
               COALESCE(SUM(CASE WHEN status = 'sold' THEN 1 ELSE 0 END), 0) AS sold_count,
               COALESCE(SUM(CASE WHEN status = 'off_market' THEN 1 ELSE 0 END), 0) AS off_market_count,
               COALESCE(SUM(CASE WHEN category = 'primary' THEN 1 ELSE 0 END), 0) AS primary_count,
               COALESCE(SUM(CASE WHEN category = 'resale' THEN 1 ELSE 0 END), 0) AS resale_count
        FROM dbo.property
        """
    )
    counts = row_to_dict(cursor, cursor.fetchone()) or {}
    by_status = InventoryByStatus(
        available=int(counts.get("available_count", 0)),
        reserved=int(counts.get("reserved_count", 0)),
        sold=int(counts.get("sold_count", 0)),
        off_market=int(counts.get("off_market_count", 0)),
    )
    by_category = InventoryByCategory(
        primary=int(counts.get("primary_count", 0)),
        resale=int(counts.get("resale_count", 0)),
    )

    cursor.execute(
        """
        SELECT l.city, COUNT(*) AS city_count
        FROM dbo.property AS p
        JOIN dbo.location AS l ON l.location_id = p.location_id
        GROUP BY l.city
        ORDER BY city_count DESC, l.city ASC
        """
    )
    by_city = [
        InventoryByCityItem(city=row["city"], count=int(row["city_count"]))
        for row in rows_to_dicts(cursor)
    ]
    return by_status, by_category, by_city


@router.get("/summary")
def get_dashboard_summary(
    agent: ActiveAgent,
    cursor: Cursor,
    date_from: date | None = None,
    date_to: date | None = None,
) -> DashboardSummaryResponse:
    by_status, by_category, by_city = _fetch_inventory(cursor)

    # Scoped Deals WHERE clause for deals_summary and recent_deals
    deal_conditions: list[str] = []
    deal_params: list[Any] = []
    scope_sql, scope_params = deal_rbac_scope_sql(agent)
    if scope_sql is not None:
        deal_conditions.append(scope_sql)
        deal_params.extend(scope_params)
    if date_from is not None:
        deal_conditions.append("d.deal_date >= ?")
        deal_params.append(date_from)
    if date_to is not None:
        deal_conditions.append("d.deal_date <= ?")
        deal_params.append(date_to)
    deal_where_sql = "WHERE " + " AND ".join(deal_conditions) if deal_conditions else ""

    cursor.execute(
        f"""
        SELECT COUNT(*) AS deal_count,
               COALESCE(SUM(d.final_price), 0) AS total_final_price,
               COALESCE(SUM(d.agency_commission), 0) AS total_agency_commission,
               COALESCE(SUM(d.broker_commission), 0) AS total_broker_commission
        {DEAL_FROM}
        {deal_where_sql}
        """,
        tuple(deal_params),
    )
    summary_row = row_to_dict(cursor, cursor.fetchone()) or {}
    deals_summary = DealsSummary(
        deal_count=int(summary_row.get("deal_count", 0)),
        total_final_price=_to_decimal(summary_row.get("total_final_price", 0)),
        total_agency_commission=_to_decimal(summary_row.get("total_agency_commission", 0)),
        total_broker_commission=_to_decimal(summary_row.get("total_broker_commission", 0)),
    )

    cursor.execute(
        f"""
        {DEAL_SELECT}
        {DEAL_FROM}
        {deal_where_sql}
        ORDER BY d.deal_date DESC, d.deal_id DESC
        OFFSET CAST(? AS INT) ROWS FETCH NEXT CAST(? AS INT) ROWS ONLY
        """,
        (*deal_params, 0, _RECENT_DEALS_LIMIT),
    )
    recent_deals = [row_to_deal(row) for row in rows_to_dicts(cursor)]

    # Scoped active Clients count
    if agent.role == "broker":
        cursor.execute(
            "SELECT COUNT(*) FROM dbo.client AS c WHERE c.agent_id = ?",
            (agent.agent_id,),
        )
    elif agent.role == "team_lead" and agent.team_id is not None:
        cursor.execute(
            """
            SELECT COUNT(*)
            FROM dbo.client AS c
            JOIN dbo.agent AS a ON a.agent_id = c.agent_id
            WHERE a.team_id = ?
            """,
            (agent.team_id,),
        )
    else:
        cursor.execute("SELECT COUNT(*) FROM dbo.client")
    active_clients_count = fetch_scalar_int(cursor)

    # Scoped Closing Agent leaderboard
    if agent.role == "broker":
        top_closing_agents: list[TopClosingAgentItem] = []
    else:
        lb_conditions: list[str] = []
        lb_params: list[Any] = []
        if agent.role == "team_lead" and agent.team_id is not None:
            lb_conditions.append("ca.team_id = ?")
            lb_params.append(agent.team_id)
        if date_from is not None:
            lb_conditions.append("d.deal_date >= ?")
            lb_params.append(date_from)
        if date_to is not None:
            lb_conditions.append("d.deal_date <= ?")
            lb_params.append(date_to)
        lb_where_sql = "WHERE " + " AND ".join(lb_conditions) if lb_conditions else ""
        cursor.execute(
            f"""
            SELECT ca.agent_id,
                   ca.full_name,
                   COUNT(*) AS deal_count,
                   COALESCE(SUM(d.final_price), 0) AS total_final_price,
                   COALESCE(SUM(d.broker_commission), 0) AS total_broker_commission
            FROM dbo.deal AS d
            JOIN dbo.agent AS ca ON ca.agent_id = d.agent_id
            {lb_where_sql}
            GROUP BY ca.agent_id, ca.full_name
            ORDER BY total_final_price DESC, deal_count DESC, ca.full_name ASC, ca.agent_id ASC
            OFFSET CAST(? AS INT) ROWS FETCH NEXT CAST(? AS INT) ROWS ONLY
            """,
            (*lb_params, 0, _LEADERBOARD_LIMIT),
        )
        top_closing_agents = [
            TopClosingAgentItem(
                agent_id=int(row["agent_id"]),
                full_name=row["full_name"],
                deal_count=int(row["deal_count"]),
                total_final_price=_to_decimal(row["total_final_price"]),
                total_broker_commission=_to_decimal(row["total_broker_commission"]),
            )
            for row in rows_to_dicts(cursor)
        ]

    return DashboardSummaryResponse(
        inventory_by_status=by_status,
        inventory_by_category=by_category,
        inventory_by_city=by_city,
        deals_summary=deals_summary,
        active_clients_count=active_clients_count,
        top_closing_agents=top_closing_agents,
        recent_deals=recent_deals,
    )
