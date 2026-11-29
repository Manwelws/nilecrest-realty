"""Centralized Microsoft SQL Server pyodbc error parser and FastAPI exception handler."""

from __future__ import annotations

import re
from typing import Any

import pyodbc
from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse

SQL_ERROR_PATTERN = re.compile(r"\((\d+)\)\s*(?:\(|$)")
CONSTRAINT_NAME_PATTERN = re.compile(
    r"(?:constraint|index)\s+['\"]([^'\"]+)['\"]", re.IGNORECASE
)
CHECK_NAME_PATTERN = re.compile(r"\b(chk_[a-z0-9_]+)\b", re.IGNORECASE)

UNIQUE_CONSTRAINT_MESSAGES: dict[str, str] = {
    "uq_client_phone": "Client phone number already registered.",
    "uq_agent_email": "Agent email already exists.",
    "uq_deal_property": "This Property already has a finalized Deal.",
    "uq_branch_name_city": "A Branch with this name and city already exists.",
    "uq_team_branch_name": "A Team with this name already exists in this Branch.",
    "uq_project_owner_name": "A Project with this name already exists for this Seller.",
    "uq_location_city_area": "A Location with this city and area already exists.",
    "uq_one_active_team_lead": "This Team already has an active Team Lead.",
}

CHECK_CONSTRAINT_MESSAGES: dict[str, str] = {
    "chk_agent_role": "Agent role must be one of broker, senior_broker, team_lead, branch_manager, or admin.",
    "chk_agent_team_required": "Agents with role broker, senior_broker, or team_lead must belong to a Team.",
    "chk_owner_type": "Seller type must be developer or individual.",
    "chk_owner_contact_details_json": "Seller contact_details must be valid JSON.",
    "chk_client_type": "Client type must be end_user, investor, or corporate.",
    "chk_property_type": "Invalid Property type.",
    "chk_property_category": "Property category must be primary or resale.",
    "chk_property_finishing": "Invalid Property finishing level.",
    "chk_property_status": "Property status must be available, reserved, sold, or off_market.",
    "chk_property_positive_metrics": "Property price, area_sqm, bedrooms, and bathrooms must be valid positive/non-negative values.",
    "chk_primary_requires_project_and_delivery": "Primary Properties require both project_id and delivery_date.",
    "chk_deal_final_price": "Deal final_price must be greater than zero.",
}


def extract_sql_error_number(message: str) -> int | None:
    """Extract the native SQL Server error number from a pyodbc error message."""
    matches = SQL_ERROR_PATTERN.findall(message)
    if not matches:
        return None
    return int(matches[0])


def _extract_constraint_name(message: str) -> str | None:
    match = CONSTRAINT_NAME_PATTERN.search(message)
    if match:
        return match.group(1)
    chk_match = CHECK_NAME_PATTERN.search(message)
    if chk_match:
        return chk_match.group(1)
    return None


def _error_payload(
    detail: str,
    error_code: str,
    sql_error: int | None,
    constraint: str | None = None,
) -> dict[str, Any]:
    return {
        "detail": detail,
        "error_code": error_code,
        "sql_error": sql_error,
        "constraint": constraint,
    }


def parse_sql_error(exc: Exception) -> tuple[int, dict[str, Any]]:
    """Map a pyodbc exception to an HTTP status code and standardized JSON body."""
    message = str(exc.args[1]) if len(exc.args) > 1 else str(exc)
    sql_error = extract_sql_error_number(message)
    constraint = _extract_constraint_name(message)

    if sql_error in (2627, 2601):
        detail = UNIQUE_CONSTRAINT_MESSAGES.get(
            constraint or "",
            "A record with these unique values already exists.",
        )
        return 409, _error_payload(detail, "DUPLICATE_ENTRY", sql_error, constraint)

    if sql_error == 547:
        if "CHECK constraint" in message or (constraint and constraint.startswith("chk_")):
            detail = CHECK_CONSTRAINT_MESSAGES.get(
                constraint or "",
                "Input failed a database validation rule.",
            )
            return 422, _error_payload(detail, "CHECK_VIOLATION", 547, constraint)

        if "REFERENCE constraint" in message:
            return 409, _error_payload(
                "Cannot delete or modify this record because dependent records reference it.",
                "REFERENTIAL_CONFLICT",
                547,
                constraint,
            )

        if "FOREIGN KEY constraint" in message:
            return 400, _error_payload(
                "Referenced parent record does not exist.",
                "INVALID_REFERENCE",
                547,
                constraint,
            )

    if sql_error == 50001:
        return 422, _error_payload(
            "Primary property owner_id must match project.owner_id.",
            "PRIMARY_OWNER_MISMATCH",
            50001,
            None,
        )

    if sql_error == 50002:
        return 409, _error_payload(
            "Cannot create deal: property status must be available or reserved.",
            "PROPERTY_NOT_SELLABLE",
            50002,
            None,
        )

    return 500, _error_payload(
        "A database error occurred.",
        "DATABASE_ERROR",
        sql_error,
        constraint,
    )


def register_exception_handlers(app: FastAPI) -> None:
    """Register the global pyodbc.Error exception handler on the FastAPI app."""

    @app.exception_handler(RequestValidationError)
    async def handle_request_validation(
        _request: Request, exc: RequestValidationError
    ) -> JSONResponse:
        # Rejected request bodies can contain secrets such as login passwords.
        detail = [
            {key: error[key] for key in ("loc", "msg", "type")}
            for error in exc.errors()
        ]
        return JSONResponse(status_code=422, content={"detail": detail})

    @app.exception_handler(pyodbc.Error)
    async def handle_pyodbc_error(_request: Request, exc: pyodbc.Error) -> JSONResponse:
        status_code, payload = parse_sql_error(exc)
        return JSONResponse(status_code=status_code, content=payload)
