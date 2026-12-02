import pyodbc
import pytest

from backend.app.errors import extract_sql_error_number, parse_sql_error


def _make_pyodbc_error(sqlstate: str, message: str, cls=pyodbc.IntegrityError):
    return cls(sqlstate, message)


def test_extract_sql_error_number_from_odbc_18_message():
    msg = (
        "[Microsoft][ODBC Driver 18 for SQL Server][SQL Server]"
        "Violation of UNIQUE KEY constraint 'uq_client_phone'. "
        "Cannot insert duplicate key in object 'dbo.client'. (2627) (SQLExecDirectW)"
    )
    assert extract_sql_error_number(msg) == 2627

    msg_throw = (
        "[Microsoft][ODBC Driver 18 for SQL Server][SQL Server]"
        "Primary property owner_id must match project.owner_id. (50001) (SQLExecDirectW)"
    )
    assert extract_sql_error_number(msg_throw) == 50001


@pytest.mark.parametrize(
    ("constraint", "expected_detail_substr"),
    [
        ("uq_client_phone", "phone"),
        ("uq_agent_email", "email"),
        ("uq_deal_property", "Deal"),
        ("uq_branch_name_city", "Branch"),
        ("uq_team_branch_name", "Team"),
        ("uq_project_owner_name", "Project"),
        ("uq_location_city_area", "Location"),
    ],
)
def test_parse_2627_unique_constraint_maps_to_409(constraint: str, expected_detail_substr: str):
    exc = _make_pyodbc_error(
        "23000",
        f"[Microsoft][ODBC Driver 18 for SQL Server][SQL Server]"
        f"Violation of UNIQUE KEY constraint '{constraint}'. (2627) (SQLExecDirectW)",
    )
    status_code, payload = parse_sql_error(exc)
    assert status_code == 409
    assert payload["error_code"] == "DUPLICATE_ENTRY"
    assert payload["sql_error"] == 2627
    assert payload["constraint"] == constraint
    assert expected_detail_substr.lower() in payload["detail"].lower()


def test_parse_2601_filtered_unique_index_maps_to_409():
    exc = _make_pyodbc_error(
        "23000",
        "[Microsoft][ODBC Driver 18 for SQL Server][SQL Server]"
        "Cannot insert duplicate key row in object 'dbo.agent' with unique index "
        "'uq_one_active_team_lead'. (2601) (SQLExecDirectW)",
    )
    status_code, payload = parse_sql_error(exc)
    assert status_code == 409
    assert payload == {
        "detail": "This Team already has an active Team Lead.",
        "error_code": "DUPLICATE_ENTRY",
        "sql_error": 2601,
        "constraint": "uq_one_active_team_lead",
    }


def test_parse_547_check_constraint_maps_to_422():
    exc = _make_pyodbc_error(
        "23000",
        "[Microsoft][ODBC Driver 18 for SQL Server][SQL Server]"
        'The INSERT statement conflicted with the CHECK constraint "chk_deal_final_price". '
        "(547) (SQLExecDirectW)",
    )
    status_code, payload = parse_sql_error(exc)
    assert status_code == 422
    assert payload["error_code"] == "CHECK_VIOLATION"
    assert payload["sql_error"] == 547
    assert payload["constraint"] == "chk_deal_final_price"


def test_parse_547_chk_property_positive_metrics_message():
    exc = _make_pyodbc_error(
        "23000",
        "[Microsoft][ODBC Driver 18 for SQL Server][SQL Server]"
        'The INSERT statement conflicted with the CHECK constraint "chk_property_positive_metrics". '
        "(547) (SQLExecDirectW)",
    )
    status_code, payload = parse_sql_error(exc)
    assert status_code == 422
    assert payload == {
        "detail": "Property price and area_sqm must be greater than zero.",
        "error_code": "CHECK_VIOLATION",
        "sql_error": 547,
        "constraint": "chk_property_positive_metrics",
    }


def test_parse_547_reference_constraint_maps_to_409():
    exc = _make_pyodbc_error(
        "23000",
        "[Microsoft][ODBC Driver 18 for SQL Server][SQL Server]"
        'The DELETE statement conflicted with the REFERENCE constraint "fk_project_owner". '
        "(547) (SQLExecDirectW)",
    )
    status_code, payload = parse_sql_error(exc)
    assert status_code == 409
    assert payload["error_code"] == "REFERENTIAL_CONFLICT"
    assert payload["sql_error"] == 547
    assert payload["constraint"] == "fk_project_owner"


def test_parse_547_foreign_key_constraint_maps_to_400():
    exc = _make_pyodbc_error(
        "23000",
        "[Microsoft][ODBC Driver 18 for SQL Server][SQL Server]"
        'The INSERT statement conflicted with the FOREIGN KEY constraint "fk_property_location". '
        "(547) (SQLExecDirectW)",
    )
    status_code, payload = parse_sql_error(exc)
    assert status_code == 400
    assert payload["error_code"] == "INVALID_REFERENCE"
    assert payload["sql_error"] == 547
    assert payload["constraint"] == "fk_property_location"


def test_parse_50001_primary_owner_mismatch_maps_to_422():
    exc = _make_pyodbc_error(
        "42000",
        "[Microsoft][ODBC Driver 18 for SQL Server][SQL Server]"
        "Primary property owner_id must match project.owner_id. (50001) (SQLExecDirectW)",
        cls=pyodbc.ProgrammingError,
    )
    status_code, payload = parse_sql_error(exc)
    assert status_code == 422
    assert payload == {
        "detail": "Primary property owner_id must match project.owner_id.",
        "error_code": "PRIMARY_OWNER_MISMATCH",
        "sql_error": 50001,
        "constraint": None,
    }


def test_parse_50002_property_not_sellable_maps_to_409():
    exc = _make_pyodbc_error(
        "42000",
        "[Microsoft][ODBC Driver 18 for SQL Server][SQL Server]"
        "Cannot create deal: property status must be available or reserved. (50002) (SQLExecDirectW)",
        cls=pyodbc.ProgrammingError,
    )
    status_code, payload = parse_sql_error(exc)
    assert status_code == 409
    assert payload == {
        "detail": "Cannot create deal: property status must be available or reserved.",
        "error_code": "PROPERTY_NOT_SELLABLE",
        "sql_error": 50002,
        "constraint": None,
    }
