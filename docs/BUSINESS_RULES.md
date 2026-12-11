# Business Rules Specification

> **Phase:** Phase 0 — Product Discovery & Requirements Engineering  
> **Scope:** All mandatory rules and approved baseline policies (Q1–Q8).

---

## 1. Authentication & Account Rules

| Rule ID | Rule Statement | Expected Behavior & Clarification | Related Edge Cases |
| :--- | :--- | :--- | :--- |
| **BR-AUTH-001** | Public registration always creates a `USER` account. | Client-supplied `role` fields are ignored or rejected; `ADMIN` accounts are provisioned via seeding/configuration (Approved Q3). | EC-AUTH-09 |
| **BR-AUTH-002** | Email must be valid, unique, and password must meet minimum strength. | Email normalized (trimmed, case-insensitive uniqueness); password minimum 8 characters (Approved Q8) and stored using a strong one-way hash. | EC-AUTH-01 to EC-AUTH-04 |
| **BR-AUTH-003** | Login errors must not leak account existence. | Both "nonexistent email" and "wrong password" return the same generic `401` invalid-credentials message. | EC-AUTH-05, EC-AUTH-06 |
| **BR-AUTH-004** | Protected endpoints require a valid, non-expired token. | Missing, invalid, or expired tokens return `401 Unauthorized`. | EC-AUTH-07, EC-AUTH-08 |
| **BR-AUTH-005** | Admin actions require `ADMIN` role on the backend. | Non-admin users receive `403 Forbidden`. | EC-AUTH-09 |

---

## 2. Event Management & Discovery Rules

| Rule ID | Rule Statement | Expected Behavior & Clarification | Related Edge Cases |
| :--- | :--- | :--- | :--- |
| **BR-EVT-001** | Every event must have a unique ID and a unique event code. | Event ID is system-generated. `eventCode` is unique across all events (trimmed, case-insensitive comparison recommended to avoid `EVT-1` vs `evt-1` collisions). | EC-EVT-01 |
| **BR-EVT-002** | Duplicate event codes must be rejected on create and update. | Creating an event with an existing `eventCode` returns `409 Conflict`. Updating an event to another event's `eventCode` returns `409 Conflict`; keeping its own `eventCode` on update is allowed. | EC-EVT-01, EC-EVT-07 |
| **BR-EVT-003** | Events must have valid required information. | Required: `eventCode`, `name`, `venue`, `category`, `dateTime`, `ticketPrice` ($\ge 0$), `availableSeats` ($\ge 0$ whole number on create). Empty/whitespace-only strings are rejected (`400`). | EC-EVT-02, EC-EVT-05, EC-EVT-06 |
| **BR-EVT-004** | Events cannot be created or updated to a past date/time. | `dateTime` must be strictly in the future (`dateTime > now`) at creation and update time (Approved Q6). | EC-EVT-03 |
| **BR-EVT-005** | Available seat counts must never become negative. | Enforced by validation on create/add-seats, atomic check on booking, and persistence-level constraint (`available_seats >= 0`). | EC-EVT-04, EC-EVT-05, EC-BOOK-04 |
| **BR-EVT-006** | Event discovery shows upcoming events only (`dateTime > now`). | Past events are excluded from the public Upcoming Events dashboard, sorted soonest-first (Approved Q6). | EC-GEN-04, EC-GEN-05 |
| **BR-EVT-007** | Sold-out upcoming events (`availableSeats == 0`) remain visible in discovery. | Displayed with a "Sold Out" indicator and booking disabled (Approved Q6). | EC-EVT-04, EC-BOOK-05 |
| **BR-EVT-008** | Search & filters combine with logical `AND`; inverted ranges are rejected. | Name/venue/category use case-insensitive partial match; `minPrice > maxPrice` or `startDate > endDate` returns `400 Bad Request` (Approved Q7). | EC-GEN-04 to EC-GEN-06 |
| **BR-EVT-009** | "Update Event" edits metadata only; seat increases use "Add Seats". | Updating event metadata must not overwrite `availableSeats`. "Add Seats" atomically increments `availableSeats` by a whole number $\ge 1$ (Approved Q4). | EC-EVT-09, EC-EVT-10 |
| **BR-EVT-010** | Deleting an event with active (`CONFIRMED`) bookings is blocked. | Returns `409 Conflict`. Events with 0 active bookings may be deleted (Approved Q1). | EC-EVT-08 |

---

## 3. Booking Rules

| Rule ID | Rule Statement | Expected Behavior & Clarification | Related Edge Cases |
| :--- | :--- | :--- | :--- |
| **BR-BOOK-001** | Ticket quantity must be a whole number with a minimum of 1. | `0`, negative numbers, decimals (e.g. `1.5`), and non-numeric values are rejected with `400 Bad Request`. | EC-BOOK-01 to EC-BOOK-03 |
| **BR-BOOK-002** | Requested tickets cannot exceed available seats. | Checked atomically inside the booking transaction; if `quantity > availableSeats`, reject with `409 Conflict`. | EC-BOOK-04, EC-BOOK-05, EC-BOOK-08 |
| **BR-BOOK-003** | Invalid booking requests must not change available seats. | Any validation, authorization, timing, or seat-check failure leaves `availableSeats` and bookings unchanged. | EC-BOOK-01 to EC-BOOK-08 |
| **BR-BOOK-004** | Events that have already started cannot be booked. | If `event.dateTime <= currentTime`, reject with `409 Conflict` (or `400`). | EC-BOOK-06 |
| **BR-BOOK-005** | A successful booking reduces `availableSeats` by `quantity`. | Executed atomically so concurrent bookings for the last seats cannot oversell. | EC-BOOK-08 |
| **BR-BOOK-006** | A successful booking must store complete immutable snapshot data. | Persists: `userId`, `eventId`, `quantity`, `ticketPriceAtBooking`, `totalPrice` (`quantity * ticketPriceAtBooking`), `bookedAt` timestamp, and `status = CONFIRMED`. Later event price changes do not alter existing bookings. | EC-BOOK-10 |
| **BR-BOOK-007** | Multiple separate bookings per user per event are allowed. | Users may place additional bookings for the same event if seats remain; UI disables submit while in-flight to prevent accidental double-clicks (Approved Q2). | EC-BOOK-09 |

---

## 4. Cancellation Rules

| Rule ID | Rule Statement | Expected Behavior & Clarification | Related Edge Cases |
| :--- | :--- | :--- | :--- |
| **BR-CANC-001** | Only the booking owner can cancel a booking. | `booking.userId` must equal `currentUser.id`; otherwise return `403 Forbidden`. | EC-CANC-01 |
| **BR-CANC-002** | A booking can only be cancelled before its event starts. | If `event.dateTime <= currentTime`, reject with `409 Conflict`. | EC-CANC-03 |
| **BR-CANC-003** | Cancellation changes booking status to `CANCELLED`. | Cancelled bookings remain visible in "My Bookings" with status `CANCELLED` and Cancel action disabled. | EC-CANC-02 |
| **BR-CANC-004** | Cancellation restores the booked seats to the event. | Atomically increments `event.availableSeats` by `booking.quantity`. | EC-CANC-05 |
| **BR-CANC-005** | A booking cannot be cancelled twice. | Attempting to cancel an already `CANCELLED` booking returns `409 Conflict`. | EC-CANC-02 |
| **BR-CANC-006** | Repeated or concurrent cancellation attempts must not restore seats again. | Status transition (`CONFIRMED` $\rightarrow$ `CANCELLED`) and seat restoration occur atomically; only one concurrent request can transition from `CONFIRMED` and restore seats. | EC-CANC-02, EC-CANC-05 |
