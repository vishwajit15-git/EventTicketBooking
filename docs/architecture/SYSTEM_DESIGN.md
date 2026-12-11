# System Design Specification

> **Phase:** Phase 1 — System Design & Architecture  
> **Diagrams:** [component-diagram.mmd](file:///d:/Projects/EventTicketBooking/docs/architecture/diagrams/component-diagram.mmd), [booking-sequence.mmd](file:///d:/Projects/EventTicketBooking/docs/architecture/diagrams/booking-sequence.mmd), [cancellation-sequence.mmd](file:///d:/Projects/EventTicketBooking/docs/architecture/diagrams/cancellation-sequence.mmd)

---

## 1. System Boundaries & Components

| Component | Responsibility | Owns | Does Not Own | Dependencies | Communication | Independent Testability |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **React Frontend** | Renders UI, manages client auth state, validates forms for UX, calls REST API. | UI state, routing, `AuthContext`, Tailwind views, double-submit guard. | Authoritative business rules, seat inventory, security enforcement. | REST API Backend. | HTTPS/JSON (`Authorization: Bearer`). | Vitest + React Testing Library with mocked API client. |
| **REST API & Middleware** | HTTP routing, CORS, Helmet headers, rate limiting, Zod validation, JWT & RBAC checks. | HTTP contract, request/response mapping, `requestId` assignment. | Business logic, SQL queries. | Domain Modules, Logger, Error Handler. | HTTP/JSON in; calls Application Services. | Supertest against Express `app` instance. |
| **Auth Module** | Registration (`USER` only), login credential verification, JWT issuance. | Password hashing (Argon2id), JWT signing/verification. | User profile storage (delegates to Users), event/booking logic. | Users Module, Argon2, JWT secret. | Internal service calls. | Unit tests (mocked repo) + API integration tests. |
| **Users Module** | User persistence & lookup by ID/email; seeded Admin provisioning. | User records (`id`, `name`, `email`, `passwordHash`, `role`). | Auth token signing, bookings, events. | PostgreSQL (via Prisma). | Internal service/repository calls. | Repository integration tests against test DB. |
| **Events Module** | Event CRUD (Admin), `Add Seats`, public upcoming discovery, search/filter. | Event catalog, unique `eventCode`, `availableSeats` inventory. | Booking records, user accounts. | PostgreSQL (via Prisma), Clock. | Internal service calls & REST endpoints. | Unit tests (filter/date rules) + DB integration tests. |
| **Bookings Module** | Ticket booking, confirmation, "My Bookings", cancellation & seat restoration. | Booking records, price snapshot (`ticketPriceAtBooking`), status transitions. | User auth, event catalog metadata. | Events (row lock/seat update), PostgreSQL, Clock. | Internal service calls & REST endpoints. | Unit tests (eligibility/pricing) + concurrency DB tests. |
| **PostgreSQL Database** | Durable ACID storage, uniqueness & `CHECK` constraints, row-level locking. | Persistent tables, indexes, constraints. | Application business workflows. | None. | TCP/TLS via Prisma. | Dedicated test database with clean reset between tests. |
| **Logging & Error Handling** | Central error-to-HTTP mapping and structured request/error logging. | Error envelope formatting, redaction of secrets/tokens. | Business validation logic. | Express middleware pipeline. | Middleware error hook (`next(err)`). | Unit tests for error mapper + Supertest assertions. |

---

## 2. Example End-to-End Request Flow: Booking a Ticket

See [booking-sequence.mmd](file:///d:/Projects/EventTicketBooking/docs/architecture/diagrams/booking-sequence.mmd).

1. **React UI:** User enters `quantity = 2` on Event Details and clicks **Book Tickets**. The UI disables the button (`FR-UI-002`) and sends `POST /api/v1/bookings` with `Authorization: Bearer <jwt>` and `{ eventId, quantity: 2 }`.
2. **Auth Middleware:** Verifies JWT signature and expiry; attaches `req.user = { id, role }`. Rejects with `401` if missing/invalid.
3. **Validation Middleware (Zod):** Validates `eventId` format and that `quantity` is a finite integer $\ge 1$. Rejects `0`, `-1`, or `1.5` with `400 Bad Request` before touching the DB.
4. **Booking Service (Application Layer):** Opens a PostgreSQL `READ COMMITTED` ACID transaction (`prisma.$transaction`).
5. **Row-Level Lock & Domain Checks:**
   - Executes `SELECT ... FROM events WHERE id = $1 FOR UPDATE` to acquire a row lock on that single event.
   - If not found $\rightarrow$ throws `NotFoundError` (`404`).
   - Checks `domain.ensureEventNotStarted(event.dateTime, clock.now())` $\rightarrow$ if `<= now`, throws `ConflictError` (`409`).
   - Checks `domain.ensureSufficientSeats(event.availableSeats, quantity)` $\rightarrow$ if insufficient, throws `ConflictError` (`409`).
6. **Atomic Mutation:**
   - Decrements `availableSeats` by `2`.
   - Computes `totalPrice = domain.calculateTotalPrice(event.ticketPrice, 2)`.
   - Inserts `Booking` with `ticketPriceAtBooking: event.ticketPrice`, `totalPrice`, `bookedAt: clock.now()`, `status: 'CONFIRMED'`.
7. **Commit & Response:** Transaction commits (releasing the row lock). Controller returns `201 Created` with the Booking Confirmation DTO. UI navigates to Confirmation.

---

## 3. Booking Concurrency & Data Integrity (`ADR-005`)

### Why Read-Then-Update Fails
If two users simultaneously request `4` tickets when `5` seats remain:
- Without locking, Request A reads `5`, Request B reads `5`. Both pass `5 >= 4`. Both write `5 - 4 = 1` (lost update, 8 tickets sold for 5 seats) or decrement twice to `-3`.

### How `SELECT ... FOR UPDATE` Solves It
- Request A acquires the PostgreSQL row lock on the target `Event` row. Request B blocks for a few milliseconds until Request A commits or rolls back.
- Request A decrements `5 -> 1`, inserts its booking, and commits.
- Request B now reads the committed `availableSeats = 1`, fails `1 >= 4`, rolls back with `409 Conflict`, and leaves the database consistent.
- **Safety Net:** A database `CHECK (available_seats >= 0)` constraint guarantees negative seats are physically impossible even if a future code path has a bug.

### Cancellation Idempotency Under Concurrency
See [cancellation-sequence.mmd](file:///d:/Projects/EventTicketBooking/docs/architecture/diagrams/cancellation-sequence.mmd).
- `cancelBooking` locks the target `Booking` row (`FOR UPDATE`), verifies `booking.userId === currentUser.id` (`403`), checks `booking.status === 'CONFIRMED'` (`409` if already `CANCELLED`), checks `event.dateTime > clock.now()` (`409` if started), transitions `status` to `CANCELLED`, and increments `event.availableSeats` by `booking.quantity`.
- If two cancel requests arrive simultaneously, only the first sees `CONFIRMED`; the second sees `CANCELLED` and fails with `409` without restoring seats again.

---

## 4. Frontend Architecture

### Structure (Feature-Based)
- `src/app/`: Router setup, layout shell (Navbar, Footer), `AuthContext` provider.
- `src/features/auth/`: Login & Register pages, form validation, `useAuth` hook.
- `src/features/events/`: Upcoming Events dashboard, Search & Filter bar, Event Details page, Booking form.
- `src/features/bookings/`: Booking Confirmation view, My Bookings list, Cancel button with in-flight guard.
- `src/features/admin/`: Admin Event Management table (all events with Past badge), Create/Edit Event modal/form, Add Seats modal, Delete confirmation.
- `src/shared/`: Reusable UI primitives (Button, Badge, Alert, Modal, Spinner), typed API client (`fetch` wrapper injecting `Bearer` token and handling `401` auto-logout).

### Frontend vs. Backend Responsibilities
- **Frontend owns:** Responsive Tailwind layout, semantic HTML5 landmarks (`main`, `nav`, `form`) and `<label>` accessibility, inline form feedback, disabling buttons while requests are in-flight (`FR-UI-002`), and route guards (`ProtectedRoute`, `AdminRoute`) for smooth UX.
- **Backend owns:** All authoritative validation, price calculation, seat inventory, RBAC, and ownership checks.
