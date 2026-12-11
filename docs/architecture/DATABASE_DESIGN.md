# Database Design Specification

> **Phase:** Phase 2 — Database Design  
> **Engine:** PostgreSQL (via Prisma ORM, per `ADR-002`)  
> **ER Diagram:**[database-erd.mmd](diagrams/database-erd.mmd)

---

## 1. Entity Identification & Scope

The domain is modeled cleanly with **3 core tables** (`users`, `events`, `bookings`) and **2 PostgreSQL enums** (`user_role`, `booking_status`):

| Entity | Responsibility | Why Necessary | Could It Be Avoided / Simplified? |
| :--- | :--- | :--- | :--- |
| **`users`** | Stores registered `USER` accounts and seeded `ADMIN` accounts. | Required for authentication, RBAC, and booking ownership. | No. Roles are a 2-value enum (`USER`, `ADMIN`), avoiding an unnecessary `roles` lookup table. |
| **`events`** | Stores event catalog metadata, start timestamp, ticket price, and seat inventory. | Required for discovery, admin management, and atomic seat tracking. | No. `venue` and `category` remain attributes on `events` rather than separate lookup tables because there is no venue/category CRUD requirement. |
| **`bookings`** | Stores ticket reservations, immutable price snapshots, and cancellation state. | Required for booking history, ownership checks, and seat restoration. | No. |

**Deliberately Excluded Tables:** No `payments` table (out of scope), no `individual_seats` table (inventory is aggregate `available_seats`), and no `idempotency_keys` or `audit_logs` tables (not justified by Phase 0/1 requirements).

---

## 2. Schema Definition

All timestamps use **`TIMESTAMPTZ`** stored in **UTC**. All monetary values use **`NUMERIC(10, 2)`** (exact fixed-point decimal, never `FLOAT`/`DOUBLE`).

### 2.1 `users`
- **Primary Key:** `id UUID DEFAULT gen_random_uuid()`
- **Columns:** `name VARCHAR(120) NOT NULL`, `email VARCHAR(255) NOT NULL`, `password_hash TEXT NOT NULL`, `role user_role NOT NULL DEFAULT 'USER'`, `created_at TIMESTAMPTZ NOT NULL DEFAULT now()`, `updated_at TIMESTAMPTZ NOT NULL DEFAULT now()`
- **Constraints:** Functional unique index `idx_users_email_normalized` on `LOWER(BTRIM(email))` (no redundant ordinary `UNIQUE (email)` constraint), plus `CHECK` constraints `users_email_not_blank`, `users_name_not_blank`, `users_password_hash_not_blank`.
- **Update Behavior:** Initialized via `DEFAULT now()`; Prisma `@updatedAt` updates `updated_at` in UTC on ORM writes, and raw SQL `UPDATE` statements explicitly set `updated_at = NOW()`.

### 2.2 `events`
- **Primary Key:** `id UUID DEFAULT gen_random_uuid()`
- **Columns:** `event_code VARCHAR(50) NOT NULL`, `name VARCHAR(200) NOT NULL`, `description TEXT NULL`, `venue VARCHAR(200) NOT NULL`, `category VARCHAR(100) NOT NULL`, `date_time TIMESTAMPTZ NOT NULL`, `ticket_price NUMERIC(10, 2) NOT NULL`, `total_capacity INTEGER NOT NULL`, `available_seats INTEGER NOT NULL`, `created_at TIMESTAMPTZ NOT NULL DEFAULT now()`, `updated_at TIMESTAMPTZ NOT NULL DEFAULT now()`
- **Constraints:**
  - Functional unique index `idx_events_code_normalized` on `UPPER(BTRIM(event_code))` (no redundant ordinary `UNIQUE (event_code)` constraint)
  - Non-blank `CHECK` constraints: `events_event_code_not_blank`, `events_name_not_blank`, `events_venue_not_blank`, `events_category_not_blank`
  - `CHECK (ticket_price >= 0)`
  - `CHECK (total_capacity >= 0)`
  - `CHECK (available_seats >= 0)`
  - `CHECK (available_seats <= total_capacity)`
- **Update Behavior:** Initialized via `DEFAULT now()`; Prisma `@updatedAt` updates `updated_at` on ORM writes, and raw SQL `UPDATE` statements explicitly set `updated_at = NOW()`.

### 2.3 `bookings`
- **Primary Key:** `id UUID DEFAULT gen_random_uuid()`
- **Foreign Keys:**
  - `user_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT`
  - `event_id UUID NOT NULL REFERENCES events(id) ON DELETE RESTRICT`
- **Columns:** `quantity INTEGER NOT NULL`, `ticket_price_at_booking NUMERIC(10, 2) NOT NULL`, `total_price NUMERIC(10, 2) NOT NULL`, `status booking_status NOT NULL DEFAULT 'CONFIRMED'`, `booked_at TIMESTAMPTZ NOT NULL DEFAULT now()`, `cancelled_at TIMESTAMPTZ NULL`, `updated_at TIMESTAMPTZ NOT NULL DEFAULT now()`
- **Constraints:**
  - `CHECK (quantity >= 1)`
  - `CHECK (ticket_price_at_booking >= 0)`
  - `CHECK (total_price >= 0)`
  - `CHECK (total_price = quantity * ticket_price_at_booking)`
  - `CHECK ((status = 'CONFIRMED' AND cancelled_at IS NULL) OR (status = 'CANCELLED' AND cancelled_at IS NOT NULL))` *(ensures status/timestamp consistency; one-way `CONFIRMED -> CANCELLED` transition is enforced in the application transaction).*
- **Update Behavior:** Initialized via `DEFAULT now()`; Prisma `@updatedAt` updates `updated_at` on ORM writes, and raw SQL `UPDATE` statements explicitly set `updated_at = NOW()`.

---

## 3. Relationships, Normalization & Deliberate Denormalization

- **Cardinality:** `users (1) -> (0..N) bookings` and `events (1) -> (0..N) bookings`.
- **Foreign Key Behavior (`ON DELETE RESTRICT`):** Aligns with `OQ-01`—PostgreSQL blocks deleting an event (or user) that has *any* booking history (`CONFIRMED` or `CANCELLED`), protecting "My Bookings" integrity.
- **Normalization (3NF Baseline):** Users, Events, and Bookings have zero transitive dependencies on non-key attributes.
- **Deliberate Denormalization (Price Snapshots & Capacity):**
  1. `bookings.ticket_price_at_booking` duplicates `events.ticket_price` at booking time intentionally so future Admin price updates never mutate historical bookings (`BR-BOOK-006`).
  2. `bookings.total_price` stores `quantity * ticket_price_at_booking` explicitly for fast reads and auditability, enforced via `CHECK (total_price = quantity * ticket_price_at_booking)`.
  3. `events.available_seats` is stored alongside `total_capacity` rather than computed via `SUM(bookings.quantity)` on every read, enabling O(1) discovery queries and `SELECT ... FOR UPDATE` row locking.
- **Event Capacity Modification Policy (`Q4`):** Capacity reduction is not supported. On event creation, `total_capacity` and `available_seats` are initialized to the same value. Capacity can only **increase** via the atomic **Add Additional Seats** operation (`total_capacity = total_capacity + seatsToAdd` and `available_seats = available_seats + seatsToAdd`), keeping both columns consistent and preserving `0 <= available_seats <= total_capacity`.
- **Event Date/Time Updates with Existing Bookings:** Administrators may update an event's `date_time` to another strictly future timestamp (`date_time > clock.now()`). Concurrent `bookTickets` and `cancelBooking` transactions evaluate `event.date_time > clock.now()` against the committed row inside their PostgreSQL `READ COMMITTED` transaction—no extra database triggers or cross-endpoint locking are needed.

---

## 4. Booking Concurrency, Time Consistency & Overselling Prevention (`ADR-005`)

- **Isolation Level:** PostgreSQL default `READ COMMITTED` paired with explicit row-level locking (`SELECT ... FOR UPDATE`).
- **Transaction Boundaries:** Both booking and cancellation execute inside a single ACID transaction (`prisma.$transaction`). Any thrown error rolls back automatically, leaving all tables unchanged.
- **Authoritative Clock:** All business-rule time comparisons (`date_time > $clock_now` for create, update, discovery, booking, and cancellation) use the application's injectable `Clock` (`clock.now()` in UTC) passed as a query/check parameter. Audit timestamps (`created_at`, `updated_at`, `booked_at`) use database `NOW()` / Prisma `@updatedAt` under NTP-synchronized UTC hosts. This guarantees deterministic TDD testing without clock drift between app and DB during a single request.
- **Concurrency Guarantees Verified:**
  - Event row locks (`FOR UPDATE` on `events`) serialize concurrent bookings for the same event, preventing overselling.
  - Booking row locks (`FOR UPDATE OF b` on `bookings`) serialize concurrent cancellations for the same booking, ensuring seat restoration happens at most once.
  - `CHECK (available_seats >= 0)` and `CHECK (available_seats <= total_capacity)` act as database-level hard stops.
  - Deadlock safety: Booking locks `events` only; Cancellation locks `bookings` first and then updates `events`, so no circular lock dependency exists.

### Conceptual SQL — Concurrent Ticket Booking
```sql
BEGIN;

-- 1. Acquire exclusive row lock on the target event (serializes concurrent bookings for this event)
SELECT id, date_time, ticket_price, available_seats
FROM events
WHERE id = $1
FOR UPDATE;

-- Application checks (using authoritative $clock_now):
--   if row missing -> ROLLBACK -> 404 Not Found
--   if date_time <= $clock_now -> ROLLBACK -> 409 Event Already Started
--   if available_seats < $quantity -> ROLLBACK -> 409 Insufficient Seats

-- 2. Atomically decrement available_seats (guarded by CHECK available_seats >= 0)
UPDATE events
SET available_seats = available_seats - $quantity,
    updated_at = NOW()
WHERE id = $1;

-- 3. Insert immutable booking snapshot
INSERT INTO bookings (
  id, user_id, event_id, quantity,
  ticket_price_at_booking, total_price, status, booked_at, updated_at
) VALUES (
  gen_random_uuid(), $user_id, $1, $quantity,
  $ticket_price, ($quantity * $ticket_price), 'CONFIRMED', $clock_now, NOW()
);

COMMIT;
```

### Conceptual SQL — Concurrent Cancellation & Seat Restoration
```sql
BEGIN;

-- 1. Lock the booking row (prevents duplicate/concurrent cancellation) and read event start time
SELECT b.id, b.user_id, b.event_id, b.quantity, b.status, e.date_time
FROM bookings b
JOIN events e ON e.id = b.event_id
WHERE b.id = $booking_id
FOR UPDATE OF b;

-- Application checks (using authoritative $clock_now):
--   if missing -> ROLLBACK -> 404 Not Found
--   if b.user_id <> $current_user_id -> ROLLBACK -> 403 Forbidden
--   if b.status <> 'CONFIRMED' -> ROLLBACK -> 409 Already Cancelled
--   if e.date_time <= $clock_now -> ROLLBACK -> 409 Event Already Started

-- 2. Transition status to CANCELLED (enforced one-way in app transaction; only possible once)
UPDATE bookings
SET status = 'CANCELLED',
    cancelled_at = $clock_now,
    updated_at = NOW()
WHERE id = $booking_id;

-- 3. Restore seats exactly once (guarded by CHECK available_seats <= total_capacity)
UPDATE events
SET available_seats = available_seats + $quantity,
    updated_at = NOW()
WHERE id = $event_id;

COMMIT;
```

---

## 5. Database Security (Aligned with `SECURITY_DESIGN.md`)

- **Least-Privilege DB Access:** Application connects with a dedicated non-superuser PostgreSQL role granted `SELECT, INSERT, UPDATE, DELETE` on application tables only (migrations run with a separate owner/migration role in CI/deployment if separated, or dedicated app DB).
- **Password Hash Storage:** Only Argon2id hashes (`password_hash`) are stored; DTOs never project `password_hash`.
- **SQL Injection Prevention:** All queries use Prisma parameterized APIs or tagged-template `$queryRaw` bindings—never string interpolation.
- **Credential & Secret Management:** `DATABASE_URL` lives exclusively in `.env` (gitignored); `.env.example` holds non-secret placeholders.
- **Backup Considerations:** Standard PostgreSQL `pg_dump` / managed point-in-time recovery (PITR) for production deployments.
