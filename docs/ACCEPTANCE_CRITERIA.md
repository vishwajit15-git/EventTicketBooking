# Acceptance Criteria (Given-When-Then)

> **Phase:** Phase 0 — Product Discovery & Requirements Engineering  
> **Purpose:** Testable behavioral specifications ready for TDD (Red-Green-Refactor) in Phase 1+.

---

## 1. Authentication & Authorization

### AC-AUTH-01: Successful user registration
- **Given:** A guest provides a valid name, unique email `alice@example.com`, and password `Password123` ($\ge 8$ chars).
- **When:** The guest submits the registration request.
- **Then:** The system creates the account with role `USER`, hashes the password, and returns `201 Created` without exposing the password hash.

### AC-AUTH-02: Registration ignores client-supplied admin role
- **Given:** A guest submits a registration request including `"role": "ADMIN"`.
- **When:** The registration request is processed.
- **Then:** The created account is assigned role `USER` (never `ADMIN`), or the request is rejected.

### AC-AUTH-03: Duplicate email registration fails
- **Given:** `alice@example.com` is already registered.
- **When:** A guest attempts to register with `Alice@example.com`.
- **Then:** The system returns `409 Conflict` and does not create a duplicate account.

### AC-AUTH-04: Successful login and invalid credentials
- **Given:** A registered user `alice@example.com` exists.
- **When:** The user submits valid credentials.
- **Then:** The system returns `200 OK` with a signed auth token and user role.
- **When:** The user submits an incorrect password or nonexistent email.
- **Then:** The system returns `401 Unauthorized` with a generic invalid-credentials message.

### AC-AUTH-05: Unauthenticated and unauthorized access protection
- **Given:** An unauthenticated guest calls a protected endpoint (e.g., book tickets or view My Bookings).
- **When:** The request is received without a valid token.
- **Then:** The backend returns `401 Unauthorized`.
- **Given:** An authenticated `USER` calls an admin endpoint (e.g., create event).
- **When:** The request is received.
- **Then:** The backend returns `403 Forbidden` and leaves the database unchanged.

---

## 2. Event Discovery

### AC-DISC-01: View upcoming events sorted soonest-first
- **Given:** Two upcoming events (in 2 days and in 5 days), one sold-out upcoming event (`availableSeats = 0`), and one past event exist.
- **When:** A guest requests upcoming events.
- **Then:** The system returns `200 OK` with the 3 upcoming events sorted soonest-first (including the sold-out event marked with `availableSeats: 0`) and excludes the past event.

### AC-DISC-02: Combined search and filtering
- **Given:** Upcoming events across different names, venues, categories, dates, and prices exist.
- **When:** A user searches by `name = "Rock"` AND `venue = "Arena"` AND `minPrice = 20` AND `maxPrice = 100`.
- **Then:** Only upcoming events matching all active criteria (case-insensitive partial match for text) are returned.

### AC-DISC-03: Invalid filter range fails
- **Given:** A user submits `minPrice = 100` and `maxPrice = 50` (or `startDate > endDate`).
- **When:** The discovery request is processed.
- **Then:** The system returns `400 Bad Request` with a clear validation error.

---

## 3. Ticket Booking

### AC-BOOK-01: Successful ticket booking
- **Given:** A registered user is authenticated, an upcoming event has `10` available seats and `ticketPrice = 50`, and the user requests `2` tickets.
- **When:** The user submits the booking request.
- **Then:**
  - The system returns `201 Created`.
  - The booking stores `quantity = 2`, `ticketPriceAtBooking = 50`, `totalPrice = 100`, `status = CONFIRMED`, and a booking timestamp.
  - The event's `availableSeats` decreases from `10` to `8`.

### AC-BOOK-02: Booking fails when requested quantity exceeds available seats
- **Given:** An upcoming event has `3` available seats.
- **When:** An authenticated user requests `4` tickets.
- **Then:** The system returns `409 Conflict` (`Insufficient available seats`), no booking is created, and `availableSeats` remains `3`.

### AC-BOOK-03: Booking fails for invalid ticket quantities
- **Given:** An authenticated user requests `0`, `-1`, or `1.5` tickets for an upcoming event with `10` seats.
- **When:** The booking request is submitted.
- **Then:** The system returns `400 Bad Request`, no booking is created, and `availableSeats` remains `10`.

### AC-BOOK-04: Booking fails for an event that has already started
- **Given:** An event's `dateTime` is in the past (`<= currentTime`) and `availableSeats = 10`.
- **When:** An authenticated user submits a booking for `1` ticket.
- **Then:** The system returns `409 Conflict` (`Event has already started`), no booking is created, and `availableSeats` remains `10`.

### AC-BOOK-05: Concurrent booking of last available seats prevents overselling
- **Given:** An upcoming event has `2` available seats.
- **When:** User A and User B simultaneously submit requests for `2` tickets each.
- **Then:** Exactly one request succeeds (`201 Created`, `availableSeats` becomes `0`) and the other fails (`409 Conflict`); `availableSeats` never becomes negative.

### AC-BOOK-06: Price change after booking does not alter existing booking
- **Given:** User A booked `2` tickets when `ticketPrice` was `50` (`totalPrice = 100`).
- **When:** An Admin updates the event's `ticketPrice` to `75`.
- **Then:** User A's existing booking in "My Bookings" still shows `ticketPriceAtBooking = 50` and `totalPrice = 100`.

### AC-BOOK-07: View My Bookings returns only the authenticated user's bookings
- **Given:** User A has 2 bookings and User B has 1 booking.
- **When:** User A requests My Bookings.
- **Then:** The system returns `200 OK` containing only User A's 2 bookings.

---

## 4. Booking Cancellation

### AC-CANC-01: Successful booking cancellation restores seats
- **Given:** User A owns a `CONFIRMED` booking of `3` tickets for an upcoming event that currently has `5` available seats.
- **When:** User A cancels the booking before the event starts.
- **Then:** The system returns `200 OK`, the booking status becomes `CANCELLED`, and the event's `availableSeats` increases from `5` to `8`.

### AC-CANC-02: Cancelling another user's booking is forbidden
- **Given:** User A owns booking `B1` and User B is authenticated.
- **When:** User B attempts to cancel booking `B1`.
- **Then:** The system returns `403 Forbidden`, `B1` remains `CONFIRMED`, and `availableSeats` is unchanged.

### AC-CANC-03: Cancelling an already cancelled booking fails without restoring seats again
- **Given:** Booking `B1` for `3` tickets already has status `CANCELLED`, and the event has `8` available seats.
- **When:** User A attempts to cancel `B1` again.
- **Then:** The system returns `409 Conflict` (`Booking is already cancelled`), and `availableSeats` remains `8`.

### AC-CANC-04: Cancelling after event has started fails
- **Given:** User A owns a `CONFIRMED` booking for an event whose `dateTime <= currentTime`.
- **When:** User A attempts to cancel the booking.
- **Then:** The system returns `409 Conflict` (`Cannot cancel after event has started`), booking remains `CONFIRMED`, and seats are unchanged.

---

## 5. Administrator Event Management

### AC-ADMIN-01: Admin creates an event with unique code
- **Given:** An authenticated `ADMIN` submits valid event details with unique `eventCode = "TECH-2027"`, future `dateTime`, `ticketPrice = 25`, `availableSeats = 100`.
- **When:** The create request is submitted.
- **Then:** The system returns `201 Created` with a generated unique ID and the persisted event.

### AC-ADMIN-02: Duplicate event code is rejected on create and update
- **Given:** Event E1 has `eventCode = "TECH-2027"` and Event E2 has `eventCode = "MUSIC-2027"`.
- **When:** An Admin creates a new event with `"TECH-2027"` OR updates E2 to `"TECH-2027"`.
- **Then:** The system returns `409 Conflict` and leaves existing events unchanged.

### AC-ADMIN-03: Update event metadata does not overwrite available seats
- **Given:** Event E1 has `availableSeats = 42` and `name = "Old Name"`.
- **When:** An Admin updates E1's name to `"New Name"` and `ticketPrice` to `60`.
- **Then:** The system returns `200 OK`, E1's name and price update, and `availableSeats` remains `42`.

### AC-ADMIN-04: Admin adds additional seats
- **Given:** Event E1 has `availableSeats = 0` (Sold Out).
- **When:** An Admin submits "Add Seats" with `seatsToAdd = 25`.
- **Then:** The system returns `200 OK` and `availableSeats` becomes `25`.
- **When:** An Admin submits "Add Seats" with `0` or `-5` or `2.5`.
- **Then:** The system returns `400 Bad Request` and `availableSeats` is unchanged.

### AC-ADMIN-05: Admin delete event succeeds when no active bookings exist, and fails otherwise
- **Given:** Event E1 has `0` `CONFIRMED` bookings, and Event E2 has `1` `CONFIRMED` booking.
- **When:** An Admin deletes E1.
- **Then:** E1 is deleted (`200`/`204`).
- **When:** An Admin attempts to delete E2.
- **Then:** The system returns `409 Conflict` (`Cannot delete event with active bookings`) and E2 remains intact.
