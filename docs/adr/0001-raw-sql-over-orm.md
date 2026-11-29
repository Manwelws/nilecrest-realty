---
status: accepted
---

# Use Pure Parameterized Raw SQL Instead of an ORM

`DATABASE_SPEC.md` relies on MySQL 8.0.16+ features—four `BEFORE`/`AFTER` triggers, `CHECK` constraints, `GENERATED ALWAYS AS (...) STORED` commission columns (`deal.agency_commission`, `deal.broker_commission`), a `VIRTUAL` generated column (`agent.lead_team_id`), and explicit `FOR UPDATE` row locking—while Section 5 warns that ORM auto-differs often drop or mis-generate triggers and virtual columns. We chose pure parameterized raw SQL via a lightweight MySQL driver (`PyMySQL` or `mysql-connector-python`) executing the authoritative schema directly, rather than adopting SQLAlchemy, Prisma, or TypeORM.

## Considered Options

- **Pure parameterized raw SQL (`PyMySQL` / `mysql-connector-python`):** Gives full control over `START TRANSACTION` / `COMMIT` / `ROLLBACK`, explicit `SELECT ... FOR UPDATE`, exact `INSERT`/`UPDATE` column lists that omit generated columns, and direct MySQL error code mapping (`1062`, `1451`, `1452`, `3819`, `1644`).
- **SQLAlchemy / Prisma / TypeORM:** Rejected because ORM migration diffing tools mishandle MySQL `DELIMITER $$` triggers, `VIRTUAL` generated columns, and partial-unique workarounds, and ORM models risk writing to generated columns or obscuring transaction boundaries.

## Consequences

- `DATABASE_SPEC.md` Section 4 (`schema.sql`) remains the single source of truth for DDL with no ORM model layer or migration diffing to keep synchronized.
- Data-access functions must always bind parameters rather than interpolating strings, manage transaction boundaries explicitly, and exclude `agent.password_hash` and `agent.lead_team_id` from API payloads.
