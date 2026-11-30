"""Sellers (owner_developer) endpoints with structured contact_details JSON."""

from __future__ import annotations

import json
from datetime import datetime
from typing import Annotated, Any, Literal

from fastapi import APIRouter, HTTPException, Path
from pydantic import BaseModel, EmailStr, Field, field_validator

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
from backend.app.utils.phone import normalize_e164_phone

SellerType = Literal["developer", "individual"]
SellerIdPath = Annotated[int, Path(ge=1, le=2_147_483_647)]

router = APIRouter(prefix="/api/sellers", tags=["Sellers"])

_SELLER_SELECT = """
    SELECT od.owner_id, od.name, od.owner_type, od.contact_details, od.created_at
    FROM dbo.owner_developer AS od
"""


class ContactDetails(BaseModel):
    phone: str
    email: EmailStr
    address: str | None = None

    @field_validator("address", mode="before")
    @classmethod
    def _clean_address(cls, value: Any) -> str | None:
        if value is None:
            return None
        if not isinstance(value, str):
            return value
        trimmed = value.strip()
        return trimmed or None


class SellerPayload(BaseModel):
    name: str = Field(min_length=1, max_length=180)
    owner_type: SellerType
    contact_details: ContactDetails

    @field_validator("name")
    @classmethod
    def _clean_name(cls, value: str) -> str:
        trimmed = value.strip()
        if not trimmed:
            raise ValueError("Seller name cannot be blank")
        return trimmed


class SellerResponse(BaseModel):
    owner_id: int
    name: str
    owner_type: SellerType
    contact_details: ContactDetails
    created_at: datetime


def _row_to_seller(row: dict[str, Any]) -> SellerResponse:
    raw_contact = row["contact_details"]
    parsed = json.loads(raw_contact) if isinstance(raw_contact, str) else raw_contact
    return SellerResponse(
        owner_id=row["owner_id"],
        name=row["name"],
        owner_type=row["owner_type"],
        contact_details=ContactDetails.model_validate(parsed),
        created_at=row["created_at"],
    )


def _serialize_contact_details(contact: ContactDetails) -> str:
    normalized_phone = normalize_e164_phone(contact.phone)
    payload: dict[str, str] = {
        "phone": normalized_phone,
        "email": str(contact.email),
    }
    if contact.address is not None:
        payload["address"] = contact.address
    return json.dumps(payload, ensure_ascii=False)


def _fetch_seller_by_id(cursor: Any, owner_id: int) -> SellerResponse:
    cursor.execute(_SELLER_SELECT + "WHERE od.owner_id = ?", (owner_id,))
    row = row_to_dict(cursor, cursor.fetchone())
    if row is None:
        raise HTTPException(status_code=404, detail="Seller not found.")
    return _row_to_seller(row)


@router.get("")
def list_sellers(
    _agent: ActiveAgent,
    cursor: Cursor,
    owner_type: SellerType | None = None,
    q: SearchQuery = None,
    limit: LimitParam = 50,
    offset: OffsetParam = 0,
) -> PaginatedResponse[SellerResponse]:
    pattern = like_pattern(q)
    where_sql = """
        WHERE (CAST(? AS VARCHAR(20)) IS NULL OR od.owner_type = ?)
          AND (CAST(? AS NVARCHAR(1024)) IS NULL
               OR od.name LIKE ? ESCAPE '~'
               OR od.contact_details LIKE ? ESCAPE '~')
    """
    filter_params = (owner_type, owner_type, pattern, pattern, pattern)

    cursor.execute(
        f"SELECT COUNT(*) FROM dbo.owner_developer AS od {where_sql}",
        filter_params,
    )
    total = fetch_scalar_int(cursor)

    cursor.execute(
        _SELLER_SELECT
        + f"""
        {where_sql}
        ORDER BY od.name ASC, od.owner_id ASC
        OFFSET CAST(? AS INT) ROWS FETCH NEXT CAST(? AS INT) ROWS ONLY
        """,
        (*filter_params, offset, limit),
    )
    items = [_row_to_seller(row) for row in rows_to_dicts(cursor)]
    return PaginatedResponse(items=items, total=total, limit=limit, offset=offset)


@router.post("", status_code=201)
def create_seller(
    _editor: CatalogEditor,
    body: SellerPayload,
    cursor: Cursor,
) -> SellerResponse:
    contact_json = _serialize_contact_details(body.contact_details)
    cursor.execute(
        """
        INSERT INTO dbo.owner_developer (name, owner_type, contact_details)
        VALUES (?, ?, ?)
        """,
        (body.name, body.owner_type, contact_json),
    )
    cursor.execute("SELECT CAST(SCOPE_IDENTITY() AS INT)")
    owner_id = fetch_scalar_int(cursor)
    return _fetch_seller_by_id(cursor, owner_id)


@router.put("/{owner_id}")
def update_seller(
    owner_id: SellerIdPath,
    _editor: CatalogEditor,
    body: SellerPayload,
    cursor: Cursor,
) -> SellerResponse:
    cursor.execute(
        "SELECT owner_id, owner_type FROM dbo.owner_developer WHERE owner_id = ?",
        (owner_id,),
    )
    existing = row_to_dict(cursor, cursor.fetchone())
    if existing is None:
        raise HTTPException(status_code=404, detail="Seller not found.")

    if existing["owner_type"] == "developer" and body.owner_type == "individual":
        cursor.execute(
            "SELECT COUNT(*) FROM dbo.project WHERE owner_id = ?",
            (owner_id,),
        )
        if fetch_scalar_int(cursor) > 0:
            raise HTTPException(
                status_code=409,
                detail="Cannot change Seller type from developer to individual while Projects reference this Seller.",
            )

    contact_json = _serialize_contact_details(body.contact_details)
    cursor.execute(
        """
        UPDATE dbo.owner_developer
        SET name = ?, owner_type = ?, contact_details = ?
        WHERE owner_id = ?
        """,
        (body.name, body.owner_type, contact_json, owner_id),
    )
    return _fetch_seller_by_id(cursor, owner_id)
