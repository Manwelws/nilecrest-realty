"""E.164 phone number normalization helper."""

from __future__ import annotations

import re

from fastapi import HTTPException

_FORMAT_CHARS_RE = re.compile(r"[\s\-().]+")
_EGYPT_LOCAL_RE = re.compile(r"^01[0-9]{9}$")
_EGYPT_NO_PLUS_RE = re.compile(r"^201[0-9]{9}$")
_E164_RE = re.compile(r"^\+[1-9][0-9]{7,14}$")

INVALID_PHONE_DETAIL = (
    "Phone number must be a valid E.164 number (e.g., +201012345678 or 01012345678)"
)


def normalize_e164_phone(raw: str) -> str:
    """Normalize a phone string into E.164 format or raise HTTP 422."""
    cleaned = _FORMAT_CHARS_RE.sub("", raw.strip())
    if cleaned.startswith("00"):
        cleaned = "+" + cleaned[2:]
    elif _EGYPT_LOCAL_RE.match(cleaned):
        cleaned = "+2" + cleaned
    elif _EGYPT_NO_PLUS_RE.match(cleaned):
        cleaned = "+" + cleaned

    if not _E164_RE.match(cleaned):
        raise HTTPException(status_code=422, detail=INVALID_PHONE_DETAIL)

    return cleaned
