"""Organization management (Branches, Teams, Agents) and atomic Agent offboarding."""

from __future__ import annotations

from datetime import datetime
from typing import Annotated, Any

import bcrypt
from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, EmailStr, Field, SecretStr, field_validator

from backend.app.auth import (
    AGENT_PROFILE_SELECT,
    ActiveAgent,
    AgentProfile,
    AgentRole,
)
from backend.app.db import Cursor, row_to_dict, rows_to_dicts
from backend.app.routers.common import (
    DbId,
    PathId,
    fetch_one_or_404,
    fetch_scalar_int,
    like_pattern,
    strip_non_blank,
)

router = APIRouter(prefix="/api", tags=["Organization"])
OrganizationIdFilter = Annotated[int | None, Query(ge=1, le=2_147_483_647)]
ORG_MANAGER_ROLES: frozenset[AgentRole] = frozenset({"branch_manager", "admin"})
PRIVILEGED_AGENT_ROLES: frozenset[AgentRole] = frozenset({"branch_manager", "admin"})


def require_org_manager(agent: ActiveAgent) -> AgentProfile:
    """Restrict Organization mutations and offboarding to Branch Managers and Admins."""
    if agent.role not in ORG_MANAGER_ROLES:
        raise HTTPException(
            status_code=403,
            detail="Only Branch Managers or Admins can manage Branches, Teams, and Agents.",
        )
    return agent


OrgManager = Annotated[AgentProfile, Depends(require_org_manager)]


_BRANCH_SELECT = """
    SELECT b.branch_id, b.name, b.city, b.created_at,
           (SELECT COUNT(*) FROM dbo.team AS t WHERE t.branch_id = b.branch_id)
               AS team_count
    FROM dbo.branch AS b
"""

_TEAM_SELECT = """
    SELECT t.team_id, t.branch_id, t.name, b.name AS branch_name, t.created_at,
           tl.agent_id AS lead_id, tl.full_name AS lead_name,
           (SELECT COUNT(*) FROM dbo.agent AS a
            WHERE a.team_id = t.team_id AND a.is_active = 1) AS active_agent_count
    FROM dbo.team AS t
    JOIN dbo.branch AS b ON b.branch_id = t.branch_id
    LEFT JOIN dbo.agent AS tl
        ON tl.team_id = t.team_id AND tl.role = 'team_lead' AND tl.is_active = 1
"""


class BranchPayload(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    city: str = Field(min_length=1, max_length=100)

    @field_validator("name")
    @classmethod
    def _clean_name(cls, value: str) -> str:
        return strip_non_blank(value, "Branch name")

    @field_validator("city")
    @classmethod
    def _clean_city(cls, value: str) -> str:
        return strip_non_blank(value, "Branch city")


class BranchLookup(BaseModel):
    branch_id: int
    name: str
    city: str
    team_count: int
    created_at: datetime


def _fetch_branch_by_id(cursor: Any, branch_id: int) -> BranchLookup:
    return fetch_one_or_404(
        cursor,
        _BRANCH_SELECT + "WHERE b.branch_id = ?",
        (branch_id,),
        not_found_detail="Branch not found.",
        row_mapper=BranchLookup.model_validate,
    )


@router.get("/branches")
def list_branches(_agent: ActiveAgent, cursor: Cursor) -> list[BranchLookup]:
    cursor.execute(_BRANCH_SELECT + "ORDER BY b.name ASC, b.branch_id ASC")
    return [BranchLookup.model_validate(row) for row in rows_to_dicts(cursor)]


@router.post("/branches", status_code=201)
def create_branch(_manager: OrgManager, body: BranchPayload, cursor: Cursor) -> BranchLookup:
    cursor.execute(
        """
        SET NOCOUNT ON;
        INSERT INTO dbo.branch (name, city) VALUES (?, ?);
        SELECT CAST(SCOPE_IDENTITY() AS INT)
        """,
        (body.name, body.city),
    )
    branch_id = fetch_scalar_int(cursor)
    return _fetch_branch_by_id(cursor, branch_id)


@router.put("/branches/{branch_id}")
def update_branch(
    branch_id: PathId,
    _manager: OrgManager,
    body: BranchPayload,
    cursor: Cursor,
) -> BranchLookup:
    _fetch_branch_by_id(cursor, branch_id)
    cursor.execute(
        "UPDATE dbo.branch SET name = ?, city = ? WHERE branch_id = ?",
        (body.name, body.city, branch_id),
    )
    return _fetch_branch_by_id(cursor, branch_id)


class TeamPayload(BaseModel):
    branch_id: DbId
    name: str = Field(min_length=1, max_length=120)

    @field_validator("name")
    @classmethod
    def _clean_name(cls, value: str) -> str:
        return strip_non_blank(value, "Team name")


class TeamLeadLookup(BaseModel):
    agent_id: int
    full_name: str


class TeamLookup(BaseModel):
    team_id: int
    branch_id: int
    name: str
    branch_name: str
    active_agent_count: int
    team_lead: TeamLeadLookup | None
    created_at: datetime


def _row_to_team(row: dict[str, Any]) -> TeamLookup:
    lead_id = row.pop("lead_id")
    lead_name = row.pop("lead_name")
    team_lead = (
        TeamLeadLookup(agent_id=lead_id, full_name=lead_name)
        if lead_id is not None
        else None
    )
    return TeamLookup(**row, team_lead=team_lead)


def _fetch_team_by_id(cursor: Any, team_id: int) -> TeamLookup:
    return fetch_one_or_404(
        cursor,
        _TEAM_SELECT + "WHERE t.team_id = ?",
        (team_id,),
        not_found_detail="Team not found.",
        row_mapper=_row_to_team,
    )


@router.get("/teams")
def list_teams(
    _agent: ActiveAgent,
    cursor: Cursor,
    branch_id: OrganizationIdFilter = None,
) -> list[TeamLookup]:
    cursor.execute(
        _TEAM_SELECT
        + """
        WHERE (CAST(? AS INT) IS NULL OR t.branch_id = ?)
        ORDER BY b.name ASC, t.name ASC, t.team_id ASC
        """,
        (branch_id, branch_id),
    )
    return [_row_to_team(row) for row in rows_to_dicts(cursor)]


@router.post("/teams", status_code=201)
def create_team(_manager: OrgManager, body: TeamPayload, cursor: Cursor) -> TeamLookup:
    cursor.execute(
        """
        SET NOCOUNT ON;
        INSERT INTO dbo.team (branch_id, name) VALUES (?, ?);
        SELECT CAST(SCOPE_IDENTITY() AS INT)
        """,
        (body.branch_id, body.name),
    )
    team_id = fetch_scalar_int(cursor)
    return _fetch_team_by_id(cursor, team_id)


@router.put("/teams/{team_id}")
def update_team(
    team_id: PathId,
    _manager: OrgManager,
    body: TeamPayload,
    cursor: Cursor,
) -> TeamLookup:
    _fetch_team_by_id(cursor, team_id)
    cursor.execute(
        "UPDATE dbo.team SET branch_id = ?, name = ? WHERE team_id = ?",
        (body.branch_id, body.name, team_id),
    )
    return _fetch_team_by_id(cursor, team_id)


@router.get("/agents")
def list_agents(
    _agent: ActiveAgent,
    cursor: Cursor,
    is_active: bool | None = None,
    team_id: OrganizationIdFilter = None,
    branch_id: OrganizationIdFilter = None,
    role: AgentRole | None = None,
    q: Annotated[str | None, Query(max_length=255)] = None,
) -> list[AgentProfile]:
    pattern = like_pattern(q)
    cursor.execute(
        AGENT_PROFILE_SELECT + """
        WHERE (CAST(? AS BIT) IS NULL OR a.is_active = ?)
          AND (CAST(? AS INT) IS NULL OR a.team_id = ?)
          AND (CAST(? AS INT) IS NULL OR b.branch_id = ?)
          AND (CAST(? AS VARCHAR(30)) IS NULL OR a.role = ?)
          AND (CAST(? AS NVARCHAR(1024)) IS NULL
               OR a.full_name LIKE ? ESCAPE '~' OR a.email LIKE ? ESCAPE '~')
        ORDER BY a.full_name ASC, a.agent_id ASC
        """,
        (is_active, is_active, team_id, team_id, branch_id, branch_id, role, role, pattern, pattern, pattern),
    )
    return [AgentProfile.model_validate(row) for row in rows_to_dicts(cursor)]


class _AgentPayloadBase(BaseModel):
    full_name: str = Field(min_length=1, max_length=150)
    role: AgentRole
    team_id: DbId | None = None
    email: EmailStr

    @field_validator("full_name")
    @classmethod
    def _clean_full_name(cls, value: str) -> str:
        return strip_non_blank(value, "Agent full name")


class AgentCreatePayload(_AgentPayloadBase):
    password: SecretStr


class AgentUpdatePayload(_AgentPayloadBase):
    password: SecretStr | None = None
    is_active: bool | None = None


def _hash_password(password: SecretStr) -> str:
    raw = password.get_secret_value()
    if not raw.strip():
        raise HTTPException(status_code=422, detail="Password cannot be blank.")
    encoded = raw.encode("utf-8")
    if len(encoded) > 72:
        raise HTTPException(status_code=422, detail="Password must not exceed 72 bytes.")
    return bcrypt.hashpw(encoded, bcrypt.gensalt()).decode("utf-8")


def _assert_can_manage_target_role(caller: AgentProfile, target_role: str) -> None:
    if caller.role == "branch_manager" and target_role in PRIVILEGED_AGENT_ROLES:
        raise HTTPException(
            status_code=403,
            detail="Branch Managers cannot create, edit, or offboard Branch Manager or Admin accounts.",
        )


def _fetch_agent_by_id(cursor: Any, agent_id: int) -> AgentProfile:
    return fetch_one_or_404(
        cursor,
        AGENT_PROFILE_SELECT + "WHERE a.agent_id = ?",
        (agent_id,),
        not_found_detail="Agent not found.",
        row_mapper=AgentProfile.model_validate,
    )


@router.post("/agents", status_code=201)
def create_agent(
    manager: OrgManager,
    body: AgentCreatePayload,
    cursor: Cursor,
) -> AgentProfile:
    _assert_can_manage_target_role(manager, body.role)
    password_hash = _hash_password(body.password)
    cursor.execute(
        """
        SET NOCOUNT ON;
        INSERT INTO dbo.agent (team_id, full_name, role, email, password_hash, is_active)
        VALUES (?, ?, ?, ?, ?, 1);
        SELECT CAST(SCOPE_IDENTITY() AS INT)
        """,
        (body.team_id, body.full_name, body.role, str(body.email), password_hash),
    )
    agent_id = fetch_scalar_int(cursor)
    return _fetch_agent_by_id(cursor, agent_id)


@router.put("/agents/{agent_id}")
def update_agent(
    agent_id: PathId,
    manager: OrgManager,
    body: AgentUpdatePayload,
    cursor: Cursor,
) -> AgentProfile:
    if body.is_active is not None:
        raise HTTPException(
            status_code=422,
            detail="Agent active status cannot be modified via PUT; use POST /api/agents/{agent_id}/offboard.",
        )

    cursor.execute(
        "SELECT agent_id, role, is_active FROM dbo.agent WHERE agent_id = ?",
        (agent_id,),
    )
    existing = row_to_dict(cursor, cursor.fetchone())
    if existing is None:
        raise HTTPException(status_code=404, detail="Agent not found.")

    _assert_can_manage_target_role(manager, existing["role"])
    _assert_can_manage_target_role(manager, body.role)

    if body.password is not None:
        password_hash = _hash_password(body.password)
        cursor.execute(
            """
            UPDATE dbo.agent
            SET team_id = ?, full_name = ?, role = ?, email = ?, password_hash = ?
            WHERE agent_id = ?
            """,
            (body.team_id, body.full_name, body.role, str(body.email), password_hash, agent_id),
        )
    else:
        cursor.execute(
            """
            UPDATE dbo.agent
            SET team_id = ?, full_name = ?, role = ?, email = ?
            WHERE agent_id = ?
            """,
            (body.team_id, body.full_name, body.role, str(body.email), agent_id),
        )
    return _fetch_agent_by_id(cursor, agent_id)


class OffboardPreviewResponse(BaseModel):
    clients_count: int
    non_sold_properties_count: int
    sold_properties_count: int


class OffboardPayload(BaseModel):
    target_agent_id: DbId


class OffboardResponse(BaseModel):
    offboarded_agent: AgentProfile
    reassigned_clients: int
    reassigned_non_sold_properties: int


@router.get("/agents/{agent_id}/offboard-preview")
def offboard_preview(
    agent_id: PathId,
    manager: OrgManager,
    cursor: Cursor,
) -> OffboardPreviewResponse:
    cursor.execute(
        "SELECT agent_id, role FROM dbo.agent WHERE agent_id = ?",
        (agent_id,),
    )
    existing = row_to_dict(cursor, cursor.fetchone())
    if existing is None:
        raise HTTPException(status_code=404, detail="Agent not found.")
    _assert_can_manage_target_role(manager, existing["role"])

    cursor.execute("SELECT COUNT(*) FROM dbo.client WHERE agent_id = ?", (agent_id,))
    clients_count = fetch_scalar_int(cursor)
    cursor.execute(
        "SELECT COUNT(*) FROM dbo.property WHERE agent_id = ? AND status <> 'sold'",
        (agent_id,),
    )
    non_sold_properties_count = fetch_scalar_int(cursor)
    cursor.execute(
        "SELECT COUNT(*) FROM dbo.property WHERE agent_id = ? AND status = 'sold'",
        (agent_id,),
    )
    sold_properties_count = fetch_scalar_int(cursor)
    return OffboardPreviewResponse(
        clients_count=clients_count,
        non_sold_properties_count=non_sold_properties_count,
        sold_properties_count=sold_properties_count,
    )


@router.post("/agents/{agent_id}/offboard")
def offboard_agent(
    agent_id: PathId,
    manager: OrgManager,
    body: OffboardPayload,
    cursor: Cursor,
) -> OffboardResponse:
    # Lock source and target Agent rows in deterministic ID order for the DB-API transaction.
    cursor.execute(
        """
        SELECT agent_id, role, is_active
        FROM dbo.agent WITH (UPDLOCK, HOLDLOCK)
        WHERE agent_id IN (?, ?)
        ORDER BY agent_id ASC
        """,
        (agent_id, body.target_agent_id),
    )
    locked_agents = {row["agent_id"]: row for row in rows_to_dicts(cursor)}

    source = locked_agents.get(agent_id)
    if source is None:
        raise HTTPException(status_code=404, detail="Agent not found.")
    _assert_can_manage_target_role(manager, source["role"])

    target = locked_agents.get(body.target_agent_id)
    if target is None:
        raise HTTPException(status_code=404, detail="Target Agent not found.")

    if not source["is_active"]:
        raise HTTPException(status_code=409, detail="Agent is already offboarded.")
    if body.target_agent_id == agent_id:
        raise HTTPException(
            status_code=422,
            detail="Target Agent must be different from the Agent being offboarded.",
        )
    if not target["is_active"]:
        raise HTTPException(status_code=422, detail="Target Agent must be active.")

    cursor.execute(
        "UPDATE dbo.client SET agent_id = ? WHERE agent_id = ?",
        (body.target_agent_id, agent_id),
    )
    reassigned_clients = max(cursor.rowcount, 0)

    cursor.execute(
        "UPDATE dbo.property SET agent_id = ? WHERE agent_id = ? AND status <> 'sold'",
        (body.target_agent_id, agent_id),
    )
    reassigned_non_sold_properties = max(cursor.rowcount, 0)

    cursor.execute(
        "UPDATE dbo.agent SET is_active = 0 WHERE agent_id = ?",
        (agent_id,),
    )
    return OffboardResponse(
        offboarded_agent=_fetch_agent_by_id(cursor, agent_id),
        reassigned_clients=reassigned_clients,
        reassigned_non_sold_properties=reassigned_non_sold_properties,
    )
