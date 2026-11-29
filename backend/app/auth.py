"""Agent sign-in and shared authentication for protected API routes."""

from __future__ import annotations

import os
from datetime import datetime, timedelta, timezone
from typing import Annotated, Literal

import bcrypt
import jwt
from fastapi import APIRouter, Depends, HTTPException, Response
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from pydantic import BaseModel, SecretStr

from backend.app.db import Cursor, row_to_dict

AgentRole = Literal["broker", "senior_broker", "team_lead", "branch_manager", "admin"]

AGENT_PROFILE_SELECT = """
    SELECT a.agent_id, a.team_id, t.name AS team_name, b.branch_id,
           b.name AS branch_name, a.full_name, a.role, a.email, a.is_active, a.created_at
    FROM dbo.agent AS a
    LEFT JOIN dbo.team AS t ON t.team_id = a.team_id
    LEFT JOIN dbo.branch AS b ON b.branch_id = t.branch_id
"""

# Keep the bcrypt work comparable when the email has no usable credential.
DUMMY_HASH = b"$2b$12$uoxUkJlj2kg0tbaI4jeH9uzl3NawYMarVZ5c5hJCZOVHYFHbnoQwq"
JWT_ALGORITHM = "HS256"
bearer = HTTPBearer(auto_error=False)
router = APIRouter(prefix="/api/auth", tags=["Authentication"])


class AgentProfile(BaseModel):
    agent_id: int
    team_id: int | None
    team_name: str | None
    branch_id: int | None
    branch_name: str | None
    full_name: str
    role: AgentRole
    email: str
    is_active: bool
    created_at: datetime


class LoginRequest(BaseModel):
    email: str
    password: SecretStr


class LoginResponse(BaseModel):
    access_token: str
    token_type: Literal["bearer"] = "bearer"
    agent: AgentProfile


def jwt_secret() -> str:
    secret = os.getenv("JWT_SECRET")
    if (
        not secret
        or secret == "replace-with-long-random-secret"
        or os.getenv("JWT_ALGORITHM", JWT_ALGORITHM) != JWT_ALGORITHM
    ):
        raise HTTPException(503, "Authentication is not configured.")
    return secret


def issue_token(agent: AgentProfile) -> str:
    try:
        lifetime = timedelta(minutes=int(os.getenv("JWT_EXPIRE_MINUTES", "480")))
        now = datetime.now(timezone.utc)
        expires_at = now + lifetime
    except (ValueError, OverflowError):
        raise HTTPException(503, "Authentication is not configured.") from None
    if expires_at <= now:
        raise HTTPException(503, "Authentication is not configured.")
    return jwt.encode(
        {
            "sub": str(agent.agent_id),
            "role": agent.role,
            "team_id": agent.team_id,
            "iat": now,
            "exp": expires_at,
        },
        jwt_secret(),
        algorithm=JWT_ALGORITHM,
    )


def unauthorized(detail: str) -> HTTPException:
    return HTTPException(401, detail, headers={"WWW-Authenticate": "Bearer"})


def password_matches(password: SecretStr, password_hash: str | None) -> bool:
    try:
        supplied = password.get_secret_value().encode("utf-8")
        if len(supplied) > 72:  # bcrypt cannot distinguish suffixes beyond 72 bytes.
            return False
        hashed = password_hash.encode("utf-8") if password_hash else DUMMY_HASH
        matches = bcrypt.checkpw(supplied, hashed)
    except ValueError:
        return False
    return bool(password_hash) and matches


def get_authenticated_agent_id(
    credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(bearer)],
) -> int:
    if credentials is None:
        raise unauthorized("Sign in to continue.")
    try:
        payload = jwt.decode(
            credentials.credentials,
            jwt_secret(),
            algorithms=[JWT_ALGORITHM],
            options={"require": ["sub", "iat", "exp"]},
        )
        subject = payload["sub"]
        if not isinstance(subject, str):
            raise ValueError
        agent_id = int(subject)
        if not 1 <= agent_id <= 2_147_483_647:
            raise ValueError
    except (jwt.InvalidTokenError, TypeError, ValueError):
        raise unauthorized("Invalid or expired access token.") from None

    return agent_id


def active_agent_profile(agent_id: int, cursor: Cursor) -> AgentProfile:
    cursor.execute(
        AGENT_PROFILE_SELECT + "WHERE a.agent_id = ?", (agent_id,)
    )
    row = row_to_dict(cursor, cursor.fetchone())
    if row is None:
        raise unauthorized("Agent account was not found.")
    agent = AgentProfile.model_validate(row)
    if not agent.is_active:
        raise HTTPException(403, "Agent account is inactive")
    return agent


def require_active_agent(
    agent_id: Annotated[int, Depends(get_authenticated_agent_id)], cursor: Cursor
) -> AgentProfile:
    return active_agent_profile(agent_id, cursor)


ActiveAgent = Annotated[AgentProfile, Depends(require_active_agent)]


@router.post("/login")
def login(request: LoginRequest, response: Response, cursor: Cursor) -> LoginResponse:
    cursor.execute(
        "SELECT agent_id, password_hash FROM dbo.agent WHERE email = ?",
        (request.email,),
    )
    row = row_to_dict(cursor, cursor.fetchone())
    password_hash = row["password_hash"] if row is not None else None
    if not password_matches(request.password, password_hash) or row is None:
        raise unauthorized("Invalid email or password.")

    agent = active_agent_profile(row["agent_id"], cursor)
    response.headers["Cache-Control"] = "no-store"
    return LoginResponse(access_token=issue_token(agent), agent=agent)


@router.get("/me")
def me(agent: ActiveAgent, response: Response) -> AgentProfile:
    response.headers["Cache-Control"] = "no-store"
    return agent
