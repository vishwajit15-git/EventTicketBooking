# Database Integrity & Business Rule Enforcement

> **Phase:** Phase 2 — Database Design  
> **Principle:** Enforce structural and numeric invariants at the database level; enforce time-dependent, role-dependent, and multi-step workflow rules in the application layer; combine both where UX/clear errors and hard guarantees are both required.

---

## 1. Enforcement Matrix

| Business Rule / Invariant | Enforcement Layer | Mechanism | Why This Distinction Exists |
| :--- | :--- | :--- | :--- |
| **Email uniqueness** (`BR-AUTH-002`) | **Both (App + DB)** | App normalizes (`trim().toLowerCase()`) + checks; DB enforces `UNIQUE INDEX idx_users_email_unique` on `LOWER(BTRIM(email))` (no redundant ordinary `UNIQUE` constraint). | App gives friendly `409`; DB prevents race conditions on simultaneous registrations regardless of case or whitespace. |
| **Event code uniqueness** (`BR-EVT-001`, `BR-EVT-002`) | **Both (App + DB)** | App normalizes (`trim().toUpperCase()`) + checks; DB enforces `UNIQUE INDEX idx_events_code_unique` on `UPPER(BTRIM(event_code))` (no redundant ordinary `UNIQUE` constraint). | App gives friendly `409`; DB prevents concurrent create/update collisions regardless of case or whitespace. |
| **Positive ticket quantity** (`BR-BOOK-001`) | **Both (App + DB)** | Zod validates integer $\ge 1$; DB enforces `CHECK (quantity >= 1)`. | App returns `400` immediately; DB blocks invalid direct writes. |
| **Nonnegative ticket price** (`BR-EVT-003`) | **Both (App + DB)** | Zod validates `>= 0`; DB enforces `CHECK (ticket_price >= 0)` & `CHECK (ticket_price_at_booking >= 0)`. | Guarantees no negative prices can ever be persisted. |
| **Nonnegative available seats & capacity bound** (`BR-EVT-005`) | **Both (App + DB)** | App locks row (`FOR UPDATE`) and checks `available_seats >= quantity`; capacity only increases via atomic `Add Seats` (no capacity reduction); DB enforces `CHECK (available_seats >= 0 AND available_seats <= total_capacity)`. | App returns `409 Insufficient Seats`; DB acts as a hard safety net against overselling or double seat restoration. |
| **Valid user & event references** (`BR-BOOK-006`) | **Database (FK)** | `user_id REFERENCES users(id) ON DELETE RESTRICT`, `event_id REFERENCES events(id) ON DELETE RESTRICT`. | Prevents orphan bookings and blocks deleting events with booking history (`OQ-01`). |
| **Valid booking status & `cancelled_at` consistency** (`BR-CANC-003`) | **Database (Enum + CHECK)** | `booking_status` enum (`CONFIRMED`, `CANCELLED`) + `CHECK ((status = 'CONFIRMED' AND cancelled_at IS NULL) OR (status = 'CANCELLED' AND cancelled_at IS NOT NULL))`. | Guarantees `status` and `cancelled_at` cannot drift out of sync. *(Note: This CHECK validates row-state consistency, not a one-way transition.)* |
| **Valid total price** (`BR-BOOK-006`) | **Both (App + DB)** | App computes `quantity * ticketPriceAtBooking`; DB enforces `CHECK (total_price = quantity * ticket_price_at_booking)`. | Prevents calculation bugs or tampered totals. |
| **Event not started on create/update/book/cancel** (`BR-EVT-004`, `BR-BOOK-004`, `BR-CANC-002`) | **Application Logic (Authoritative Clock)** | Checked against the application's injectable `clock.now()` (UTC) inside the service/transaction. | "Current time" is dynamic and must be injectable for deterministic TDD unit/integration tests; DB `CHECK` constraints cannot reference `NOW()` reliably, and passing `clock.now()` avoids app-to-DB clock drift within a request. |
| **One-way cancellation (`CONFIRMED -> CANCELLED`) & no double-restore** (`BR-CANC-005`, `BR-CANC-006`) | **Application + DB Tx** | Transaction locks booking row (`FOR UPDATE OF b`), verifies `status === 'CONFIRMED'`, transitions to `'CANCELLED'`, increments seats. | DB locks serialize concurrent requests; app enforces the one-way state transition and returns `409`. *(Optional future hardening: a PostgreSQL `BEFORE UPDATE` trigger could reject `OLD.status = 'CANCELLED' AND NEW.status = 'CONFIRMED'` at the DB level; omitted now to avoid hidden trigger logic.)* |
| **Booking ownership & Admin RBAC** (`BR-AUTH-005`, `BR-CANC-001`) | **Application Middleware / Service** | JWT role check (`ADMIN`) and `booking.userId === currentUser.id`. | Authorization is a session/identity concern, not a static table constraint. |
| **Password strength & email format** (`BR-AUTH-002`) | **Application (Zod)** | Zod validates email format and min 8 chars before Argon2id hashing. | DB only stores the resulting Argon2id hash, never the plaintext password. |
