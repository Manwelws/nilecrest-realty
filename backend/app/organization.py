"""Read-only Organization lookups for active Agents."""

from datetime import datetime
from typing import Annotated

from fastapi import APIRouter, Query
from pydantic import BaseModel

from backend.app.auth import (
    AGENT_PROFILE_SELECT,
    ActiveAgent,
    AgentProfile,
    AgentRole,
)
from backend.app.db import Cursor, rows_to_dicts

router = APIRouter(prefix="/api", tags=["Organization"])
OrganizationIdFilter = Annotated[int | None, Query(ge=1, le=2_147_483_647)]


class BranchLookup(BaseModel):
    branch_id: int
    name: str
    city: str
    team_count: int
    created_at: datetime


@router.get("/branches")
def list_branches(_agent: ActiveAgent, cursor: Cursor) -> list[BranchLookup]:
    cursor.execute("""
        SELECT b.branch_id, b.name, b.city, b.created_at,
               (SELECT COUNT(*) FROM dbo.team AS t WHERE t.branch_id = b.branch_id)
                   AS team_count
        FROM dbo.branch AS b
        ORDER BY b.name ASC, b.branch_id ASC
    """)
    return [BranchLookup.model_validate(row) for row in rows_to_dicts(cursor)]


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


@router.get("/teams")
def list_teams(
    _agent: ActiveAgent,
    cursor: Cursor,
    branch_id: OrganizationIdFilter = None,
) -> list[TeamLookup]:
    cursor.execute("""
        SELECT t.team_id, t.branch_id, t.name, b.name AS branch_name, t.created_at,
               tl.agent_id AS lead_id, tl.full_name AS lead_name,
               (SELECT COUNT(*) FROM dbo.agent AS a
                WHERE a.team_id = t.team_id AND a.is_active = 1) AS active_agent_count
        FROM dbo.team AS t
        JOIN dbo.branch AS b ON b.branch_id = t.branch_id
        LEFT JOIN dbo.agent AS tl
            ON tl.team_id = t.team_id AND tl.role = 'team_lead' AND tl.is_active = 1
        WHERE (CAST(? AS INT) IS NULL OR t.branch_id = ?)
        ORDER BY b.name ASC, t.name ASC, t.team_id ASC
    """, (branch_id, branch_id))
    teams = []
    for row in rows_to_dicts(cursor):
        lead_id = row.pop("lead_id")
        lead_name = row.pop("lead_name")
        team_lead = (
            TeamLeadLookup(agent_id=lead_id, full_name=lead_name)
            if lead_id is not None else None
        )
        teams.append(TeamLookup(**row, team_lead=team_lead))
    return teams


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
    term = q.strip() if q else ""
    pattern = None
    if term:
        escaped = term.replace("~", "~~").replace("%", "~%").replace("_", "~_").replace("[", "~[")
        pattern = f"%{escaped}%"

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
