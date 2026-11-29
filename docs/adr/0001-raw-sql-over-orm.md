---
status: accepted
---

# Use Pure Parameterized Raw SQL Instead of an ORM

`DATABASE_SPEC.md` relies on Microsoft SQL Server `2019+` / `2022+` T-SQL features—three set-based `AFTER` triggers (`dbo.trg_property_primary_owner`, `dbo.trg_property_last_updated`, `dbo.trg_deal_after_insert`), `CHECK` constraints (including `ISJSON(contact_details) = 1`), `PERSISTED` computed commission columns (`deal.agency_commission`, `deal.broker_commission`), a filtered unique index (`uq_one_active_team_lead`), `SELECT CAST(SCOPE_IDENTITY() AS INT)` identity retrieval on trigger-enabled tables, and explicit `WITH (UPDLOCK, HOLDLOCK)` row locking—while Section 5 warns that ORM auto-differs often drop or mis-generate triggers, `PERSISTED` computed columns, and filtered unique indexes. We chose pure parameterized raw SQL via `pyodbc` (`ODBC Driver 18 for SQL Server`) executing the authoritative schema directly, rather than adopting SQLAlchemy, Prisma, TypeORM, or Drizzle.

## Considered Options

- **Pure parameterized raw SQL (`pyodbc` + `ODBC Driver 18 for SQL Server`):** Gives full control over DB-API transactions (`autocommit=False`, `conn.commit()` / `conn.rollback()`, `SET XACT_ABORT ON`, `SET ANSI_NULLS ON`, `SET QUOTED_IDENTIFIER ON`), explicit `WITH (UPDLOCK, HOLDLOCK)` row locking, `SELECT CAST(SCOPE_IDENTITY() AS INT)` on trigger-enabled tables, exact `INSERT`/`UPDATE` column lists that omit `PERSISTED` computed columns and trigger-managed `property.last_updated`, bracketed `[view]` references, and direct SQL Server error number mapping (`2627`, `2601`, `547`, `50001`, `50002`).
- **SQLAlchemy / Prisma / TypeORM / Drizzle:** Rejected because ORM migration diffing tools mishandle `GO`-batched T-SQL triggers, `PERSISTED` computed columns, and filtered unique indexes, and ORM models risk emitting bare `OUTPUT INSERTED.*` (forbidden on trigger-enabled SQL Server tables), writing to computed columns, or obscuring transaction boundaries.

## Consequences

- `DATABASE_SPEC.md` Section 4 (`schema.sql`) remains the single source of truth for T-SQL DDL with no ORM model layer or migration diffing to keep synchronized.
- Data-access functions must always bind `?` parameters rather than interpolating strings, manage transaction boundaries explicitly, bracket `property.[view]`, and exclude `agent.password_hash` from API payloads.
