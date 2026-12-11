# Database Migration & Seed Strategy

> **Phase:** Phase 2 — Database Design  
> **Tooling:** Prisma Migrate (`ADR-002`)

---

## 1. Schema Versioning & Migration Conventions

- **Tool:** `prisma/schema.prisma` is the single source of truth for tables, enums, relations, and `@updatedAt` / `DEFAULT now()` timestamps, supplemented by custom SQL in migration files for PostgreSQL `CHECK` constraints and functional unique indexes (`idx_users_email_unique` on `LOWER(BTRIM(email))`, `idx_events_code_unique` on `UPPER(BTRIM(event_code))` — omitting redundant ordinary `@unique` constraints on those two columns).
- **Migration Naming:** Timestamped, descriptive snake_case names generated via `prisma migrate dev --name <purpose>`:
  - Example: `20261211000001_init_users_events_bookings`
  - Example: `20261211000002_add_check_constraints_and_functional_indexes`
- **Commit Policy:** Every migration folder (`prisma/migrations/*`) is committed to Git so dev, test, and production schemas remain identical.

---

## 2. Forward Migrations, Rollbacks & Safe Changes

- **Forward-Only in Production:** Deployments run `prisma migrate deploy` (never `migrate dev` or `db push` in production).
- **Rollback Considerations:**
  - Prisma Migrate does not auto-generate down-migrations. For destructive or risky changes, follow an **expand-and-contract** pattern (add nullable column $\rightarrow$ backfill $\rightarrow$ switch app code $\rightarrow$ drop old column in a later migration).
  - Pre-migration database snapshots (`pg_dump` / managed snapshot) provide point-in-time recovery.
- **Safe Schema Rules:** Never drop columns or tighten `NOT NULL` constraints on populated tables without a default or backfill step.

---

## 3. Development Seed Data

- **Idempotent Seed Script (`prisma/seed.ts`):**
  - **Functional-Index-Compatible Idempotency:** Because uniqueness on `users.email` (`LOWER(BTRIM(email))`) and `events.event_code` (`UPPER(BTRIM(event_code))`) is enforced via PostgreSQL functional unique indexes rather than ordinary `@unique` constraints, Prisma Client's `upsert()` cannot target those expression indexes as unique selectors. Instead, the seed script normalizes inputs (`trim().toLowerCase()` for email; `trim().toUpperCase()` for `event_code`) and performs `findFirst()` (case-insensitive / normalized lookup) followed by `update()` or `create()` with unique-conflict (`P2002`) handling (or parameterized SQL `INSERT ... ON CONFLICT` targeting the functional index expression).
  - **Admin Account (`Q3`):** Seeds 1 default `ADMIN` user using credentials from environment variables (`ADMIN_SEED_EMAIL`, `ADMIN_SEED_PASSWORD`, hashed with Argon2id)—never hardcoded production secrets.
  - **Sample Data (Dev only):** Optionally seeds 1 sample `USER` and a few upcoming events across categories/prices for manual UI exploration.

---

## 4. Test Database Isolation (`TESTING_STRATEGY.md`)

- **Dedicated Test Database:** Automated API, DB, and concurrency tests run against an isolated PostgreSQL database configured via `DATABASE_URL` in `.env.test` (never the development DB).
- **Schema Sync:** Test runner applies migrations (`prisma migrate deploy`) once before the test suite starts.
- **Per-Test Isolation:** Between tests, truncate tables (`TRUNCATE bookings, events, users RESTART IDENTITY CASCADE`) rather than wrapping tests in outer transactions—because **concurrency tests (`Promise.all`) require real committed transactions across multiple connections** to exercise `SELECT ... FOR UPDATE` accurately.
