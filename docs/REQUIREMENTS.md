# System Requirements Specification — Event Ticket Booking System

> **Phase:** Phase 0 — Product Discovery & Requirements Engineering  
> **Status:** Draft for Review (Aligned with Approved Baseline Decisions Q1–Q8)

---

## 1. Project Overview

The **Event Ticket Booking System** is a full-stack web application enabling users to discover upcoming events, book tickets with real-time seat inventory guarantees, manage their bookings, and cancel eligible bookings, while providing administrators with tools to manage the event catalog.

The system is designed with a focus on **correctness under concurrency, strict backend-enforced security, clean separation of concerns, and test-driven development (TDD)**.

See [system-context.mmd](file:///d:/Projects/EventTicketBooking/docs/diagrams/system-context.mmd) for the high-level system context.

---

## 2. Scope

### 2.1 In Scope (Mandatory Assessment Capabilities)
- **User Authentication & RBAC:** Registration (normal user), login, token-based stateless authentication, protected endpoints, role-based access (`USER`, `ADMIN`).
- **Event Management (Admin):** Create, update metadata, delete (when no active bookings exist), and add additional seats to events.
- **Event Discovery (Public & Authenticated):** View upcoming events, search by name/venue/category, filter by date range and price range, view event details.
- **Ticket Booking (Authenticated User):** Select event and whole-number ticket quantity ($\ge 1$), atomic seat decrement, price snapshot at booking time, booking confirmation, and "My Bookings" history.
- **Booking Cancellation (Booking Owner):** Cancel eligible confirmed bookings before event start time, transition status to `CANCELLED`, and atomically restore seats.
- **Frontend UI:** Responsive React, HTML5, CSS3, and Tailwind CSS application covering all user and admin flows.

### 2.2 Out of Scope (Deferred / Optional)
- Payment gateway integration (Stripe, PayPal, etc.) — bookings are confirmed directly.
- Individual seat-map / row-and-seat selection (inventory uses aggregate `available_seats`).
- Email/SMS notifications, PDF/QR ticket generation, promo codes, or waitlists.
- Self-service password reset or email verification flows.
- Refresh-token rotation or server-side token revocation blocklists (unless elevated in future phases).

---

## 3. Actors Summary

- **Guest:** Unauthenticated visitor. Can browse/search upcoming events, view event details, register, and log in.
- **Registered User (`USER`):** Authenticated customer. Inherits Guest discovery capabilities plus booking tickets, viewing "My Bookings", and cancelling own eligible bookings.
- **Administrator (`ADMIN`):** Authenticated privileged operator. Inherits discovery capabilities and manages events (create, update, delete, add seats).

For the full permission matrix and backend authorization rules, see [ROLE_PERMISSIONS.md](file:///d:/Projects/EventTicketBooking/docs/ROLE_PERMISSIONS.md).

---

## 4. Functional Requirements

> **Priority Legend:**  
> - **Must Have:** Mandatory assessment requirement.  
> - **Should Have:** Important quality/UX requirement supporting mandatory flows.  
> - **Could Have:** Optional enhancement; do not implement unless explicitly approved.

### 4.1 Authentication & Authorization

| ID | Title | Description | Actor | Preconditions | Expected Behavior | Success Condition | Failure Condition | Related Rules | Priority |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **FR-AUTH-001** | User Registration | Allow a guest to create a normal user account. | Guest | User provides name/email/password; email not already registered. | Validate inputs, hash password, assign `USER` role (ignoring any client-supplied role), persist user. | Account created (`201 Created`); user can log in. | Missing/invalid fields, weak password (`< 8` chars), or duplicate email (`400`/`409`). | BR-AUTH-001, BR-AUTH-002 | Must Have |
| **FR-AUTH-002** | User Login | Authenticate an existing user or admin and issue an auth token. | Guest (User/Admin) | Account exists with matching password. | Verify credentials against stored password hash; issue signed expiring token containing user ID and role. | Valid token and user profile/role returned (`200 OK`). | Unknown email or wrong password returns generic invalid-credentials error (`401`). | BR-AUTH-003 | Must Have |
| **FR-AUTH-003** | Token Validation & Protected Endpoints | Protect authenticated endpoints with bearer token verification. | Registered User, Admin | Client sends request to protected endpoint. | Backend verifies token signature and expiry before executing handler. | Request proceeds with authenticated user context. | Missing, malformed, or expired token rejected (`401 Unauthorized`). | BR-AUTH-004 | Must Have |
| **FR-AUTH-004** | Role-Based Access Control (RBAC) | Restrict admin operations to `ADMIN` role on the backend. | Registered User, Admin | Valid token present. | Backend checks `role === ADMIN` on all admin endpoints. | Admin request proceeds; non-admin rejected. | `USER` attempting admin endpoint receives `403 Forbidden`. | BR-AUTH-005 | Must Have |
| **FR-AUTH-005** | Logout | Allow authenticated user/admin to end their session. | Registered User, Admin | User is logged in on client. | Client clears stored token and resets auth state, redirecting to public/login view. | Protected UI routes no longer accessible without re-login. | N/A (client-side state clear). | BR-AUTH-004 | Must Have |

### 4.2 Event Discovery (Public & Authenticated)

| ID | Title | Description | Actor | Preconditions | Expected Behavior | Success Condition | Failure Condition | Related Rules | Priority |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **FR-EVENT-001** | View Upcoming Events | List upcoming events sorted by soonest start date/time ascending. | Guest, User, Admin | None. | Query events where `dateTime > now`; include sold-out upcoming events (`availableSeats == 0`) marked as Sold Out. | `200 OK` with list of upcoming events (empty list if none). | Database/system error (`500`). | BR-EVT-006, BR-EVT-007 | Must Have |
| **FR-EVENT-002** | Search & Filter Events | Filter upcoming events by name, venue, category, date range, and price range. | Guest, User, Admin | None. | Apply case-insensitive partial match for text fields; combine all active filters with logical `AND`; validate ranges. | `200 OK` with matching upcoming events. | Inverted range (`minPrice > maxPrice` or `startDate > endDate`) or negative price returns `400 Bad Request`. | BR-EVT-008 | Must Have |
| **FR-EVENT-003** | View Event Details | Display full details of a specific event. | Guest, User, Admin | Event ID exists. | Return event ID, code, name, venue, category, date/time, price, available seats. | `200 OK` with event details. | Nonexistent event ID returns `404 Not Found`. | BR-EVT-001 | Must Have |

### 4.3 Ticket Booking

| ID | Title | Description | Actor | Preconditions | Expected Behavior | Success Condition | Failure Condition | Related Rules | Priority |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **FR-BOOK-001** | Book Tickets | Book a whole-number quantity of tickets for an upcoming event. | Registered User | User authenticated; event exists and has not started; `availableSeats >= quantity`. | Validate `quantity` (integer $\ge 1$); within an atomic transaction, verify event not started and sufficient seats, decrement `availableSeats`, create booking with price snapshot, total price, timestamp, and `CONFIRMED` status. | `201 Created` with booking confirmation; seats reduced by `quantity`. | Unauthenticated (`401`), invalid quantity (`400`), event not found (`404`), event started (`409`/`400`), insufficient seats (`409`). DB unchanged on failure. | BR-BOOK-001 through BR-BOOK-007 | Must Have |
| **FR-BOOK-002** | View Booking Confirmation | Display confirmation details immediately after a successful booking. | Registered User | Booking just created by user. | Show booking ID, event name/code/venue/date, quantity, unit price at booking, total price, booking timestamp, and status. | Confirmation rendered clearly in UI. | N/A. | BR-BOOK-006 | Must Have |
| **FR-BOOK-003** | View My Bookings | List all bookings belonging to the authenticated user. | Registered User | User authenticated. | Return only bookings where `booking.userId == currentUser.id`, including past and cancelled bookings, with event summary and eligibility for cancellation. | `200 OK` with user's bookings (empty list if none). | Unauthenticated (`401`). | BR-BOOK-006 | Must Have |

### 4.4 Booking Cancellation

| ID | Title | Description | Actor | Preconditions | Expected Behavior | Success Condition | Failure Condition | Related Rules | Priority |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **FR-CANCEL-001** | Cancel Eligible Booking | Cancel a confirmed booking before the event starts and restore seats. | Registered User | User authenticated; user owns booking; booking status is `CONFIRMED`; event has not started. | Within an atomic transaction, verify ownership, status, and event start time; set status to `CANCELLED`; increment event `availableSeats` by `booking.quantity`. | `200 OK` with updated `CANCELLED` booking; seats restored once. | Unauthenticated (`401`), not found (`404`), not owner (`403`), already cancelled (`409`), event already started (`409`). DB unchanged on failure. | BR-CANC-001 through BR-CANC-006 | Must Have |

### 4.5 Administrator Event Management

| ID | Title | Description | Actor | Preconditions | Expected Behavior | Success Condition | Failure Condition | Related Rules | Priority |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **FR-ADMIN-001** | Create Event | Create a new upcoming event. | Administrator | Authenticated as `ADMIN`. | Validate required fields, unique `eventCode`, future `dateTime`, `ticketPrice >= 0`, `availableSeats >= 0`. Generate unique event ID and persist. | `201 Created` with created event. | Unauthorized (`401`/`403`), invalid fields/past date/negative numbers (`400`), duplicate `eventCode` (`409`). | BR-EVT-001 through BR-EVT-005 | Must Have |
| **FR-ADMIN-002** | Update Event Metadata | Update an existing event's details (excluding direct seat count overwrite). | Administrator | Authenticated as `ADMIN`; event exists. | Validate metadata fields, future `dateTime`, `ticketPrice >= 0`, and uniqueness of `eventCode` across other events. Do not overwrite `availableSeats`. | `200 OK` with updated event. | Unauthorized (`401`/`403`), not found (`404`), invalid fields/past date (`400`), duplicate `eventCode` (`409`). | BR-EVT-001 through BR-EVT-005, BR-EVT-009 | Must Have |
| **FR-ADMIN-003** | Add Additional Seats | Atomically increase `availableSeats` for an existing event. | Administrator | Authenticated as `ADMIN`; event exists. | Validate `seatsToAdd` is a whole number $\ge 1$; atomically increment `availableSeats` by `seatsToAdd`. | `200 OK` with updated seat count. | Unauthorized (`401`/`403`), not found (`404`), non-integer or $\le 0$ seats (`400`). | BR-EVT-005, BR-EVT-009 | Must Have |
| **FR-ADMIN-004** | Delete Event | Remove an event that has no active bookings. | Administrator | Authenticated as `ADMIN`; event exists; 0 `CONFIRMED` bookings exist for event. | Check active bookings count; if 0, delete event; if $> 0$, reject deletion. | `200 OK` / `204 No Content`. | Unauthorized (`401`/`403`), not found (`404`), active bookings exist (`409 Conflict`). | BR-EVT-010 | Must Have |

### 4.6 Frontend & Optional Enhancements

| ID | Title | Description | Actor | Preconditions | Expected Behavior | Success Condition | Failure Condition | Related Rules | Priority |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **FR-UI-001** | Responsive Web UI | Provide responsive screens in React, HTML5, CSS3, and Tailwind CSS for all flows. | All | Supported modern browser. | Render Register, Login, Upcoming Events + Search/Filter, Event Details/Booking, Confirmation, My Bookings, and Admin Event Management cleanly on mobile and desktop. | Usable layout without horizontal overflow or broken controls. | N/A. | — | Must Have |
| **FR-UI-002** | Double-Submit Guard | Prevent accidental duplicate booking or cancellation requests on double-click. | Registered User | User submits Book or Cancel action. | Disable action button and show loading state until API response completes. | Single request sent per user action. | N/A. | BR-BOOK-007, BR-CANC-006 | Should Have |
| **FR-OPT-001** | Idempotency Key Support | Optional `Idempotency-Key` header on booking requests for network retries. | Registered User | Client sends retry with same key. | Server returns original booking response instead of creating a duplicate booking. | Safe network retries. | N/A. | — | Could Have |

---

## 5. Non-Functional Requirements

| Area | Why It Matters | Expected Quality | How We Will Verify |
| :--- | :--- | :--- | :--- |
| **Security** | Protects user accounts, prevents privilege escalation, and enforces booking ownership. | Passwords hashed with a strong salted one-way algorithm; stateless signed tokens with expiry; all RBAC and ownership checks enforced on backend; no sensitive data (password hashes, secrets) in API responses or logs. | Automated API security tests (401/403 checks), code review, negative auth test suite. |
| **Data Integrity** | Prevents overselling seats, negative inventory, and double seat restoration. | Seat decrements (booking), increments (add seats), and restorations (cancellation) execute inside atomic database transactions/locks; `available_seats >= 0` enforced at persistence layer. | Concurrent booking/cancellation integration tests; unit tests for boundary values. |
| **Reliability** | Failed requests or partial errors must never corrupt seat counts or leave orphan states. | All mutating operations are all-or-nothing; unhandled errors return structured JSON error responses without crashing the server. | Integration tests simulating failures mid-operation; error-handling tests. |
| **Performance** | Event browsing and booking must feel responsive for users. | *[Proposed — requires approval]* Standard API reads/writes complete in $< 500\text{ ms}$ p95 under normal assessment load (e.g., 50 concurrent users); event queries use indexed filtering rather than full-table client filtering. | API timing assertions in integration tests; query plan inspection. |
| **Scalability** | Architecture should not block horizontal scaling if traffic grows. | Stateless backend API (no in-memory session state); atomic persistence-level seat locking rather than single-process memory locks. | Architecture review confirming statelessness. |
| **Maintainability** | Assessment evaluates real software engineering, clean code, and separation of concerns. | Clear layering (routes/controllers $\rightarrow$ services/domain logic $\rightarrow$ repositories/data access); small single-purpose functions; consistent linting and formatting. | Code review, static analysis/linter checks. |
| **Testability** | Required for Red-Green-Refactor TDD workflow. | Business rules decoupled from HTTP/framework plumbing; injectable clock/time source for deterministic testing of "event already started" rules. | Unit, API integration, and frontend component test suites running in CI/local with high coverage of business rules. |
| **Usability** | Users must easily discover events, understand Sold Out / Past states, and recover from errors. | Clear validation messages inline; loading/disabled states during async calls; empty-state messaging when no events/bookings match. | Manual & automated UI/component tests across mobile and desktop viewports. |
| **Accessibility** | Ensures keyboard and screen-reader users can navigate and book tickets. | Semantic HTML5 landmarks (`main`, `nav`, `form`), associated `<label>` elements, keyboard-navigable controls, sufficient color contrast in Tailwind classes. | Automated accessibility lint/checks (e.g., jsx-a11y / axe) and keyboard navigation check. |
| **Observability** | Enables debugging booking/auth failures without exposing secrets. | Structured request/error logging with correlation/request context; never log passwords or raw auth tokens. | Log inspection during integration test runs. |
