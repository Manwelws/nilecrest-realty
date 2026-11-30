"""Tests for E.164 phone normalization utility."""

import pytest
from fastapi import HTTPException

from backend.app.utils.phone import normalize_e164_phone


@pytest.mark.parametrize(
    ("raw", "expected"),
    [
        ("01012345678", "+201012345678"),
        ("  010-1234-5678 ", "+201012345678"),
        ("(011) 2233.4455", "+201122334455"),
        ("00201012345678", "+201012345678"),
        ("201012345678", "+201012345678"),
        ("+20 122 334 4551", "+201223344551"),
        ("+44 20 7946 0958", "+442079460958"),
    ],
)
def test_normalize_e164_phone_accepts_and_normalizes_valid_numbers(raw: str, expected: str):
    assert normalize_e164_phone(raw) == expected


@pytest.mark.parametrize(
    "raw",
    [
        "",
        "   ",
        "12345",
        "+0123456789",
        "0101234567",  # 10 digits
        "010123456789",  # 12 digits
        "+1234567890123456",  # 16 digits
        "0101234abcd",
    ],
)
def test_normalize_e164_phone_rejects_invalid_numbers_with_422(raw: str):
    with pytest.raises(HTTPException) as exc_info:
        normalize_e164_phone(raw)

    assert exc_info.value.status_code == 422
    assert (
        exc_info.value.detail
        == "Phone number must be a valid E.164 number (e.g., +201012345678 or 01012345678)"
    )
