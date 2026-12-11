# Comprehensive Edge-Case Analysis

> **Phase:** Phase 0 — Product Discovery & Requirements Engineering  
> Every edge case specifies: **Scenario**, **Expected System Behavior**, **Succeed or Fail**, **Expected Error/Response Behavior**, and **DB State Unchanged**.

---

## 1. Authentication Edge Cases

| ID | Scenario | Expected System Behavior | Succeed / Fail | Expected Error / Response | DB State Unchanged? |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **EC-AUTH-01** | Empty or whitespace-only registration fields | Reject before DB write; highlight missing fields in UI. | **Fail** | `400 Bad Request` with field validation details. | **Yes** |
| **EC-AUTH-02** | Invalid email format (e.g., `abc@`, `no-at.com`) | Reject with email format validation error. | **Fail** | `400 Bad Request` (`"Invalid email format"`). | **Yes** |
| **EC-AUTH-03** | Duplicate email registration (including differing case like `User@test.com` vs `user@test.com`) | Normalize email to lowercase; reject duplicate. | **Fail** | `409 Conflict` (`"Email already registered"`). | **Yes** |
| **EC-AUTH-04** | Weak password (`< 8` characters) | Reject during validation. | **Fail** | `400 Bad Request` (`"Password must be at least 8 characters"`). | **Yes** |
| **EC-AUTH-05** | Incorrect password on login | Verify hash fails; return generic auth failure. | **Fail** | `401 Unauthorized` (`"Invalid email or password"`). | **Yes** |
| **EC-AUTH-06** | Login with nonexistent email | Return same generic error as EC-AUTH-05 (no user enumeration). | **Fail** | `401 Unauthorized` (`"Invalid email or password"`). | **Yes** |
| **EC-AUTH-07** | Accessing protected endpoint without `Authorization` header | Auth middleware blocks request before handler runs. | **Fail** | `401 Unauthorized`. | **Yes** |
| **EC-AUTH-08** | Expired, malformed, or tampered auth token | Token verification fails; client clears stale token and redirects to Login. | **Fail** | `401 Unauthorized`. | **Yes** |
| **EC-AUTH-09** | Normal `USER` attempting Admin action or passing `"role": "ADMIN"` on register | Registration ignores/rejects `role` and creates `USER`; Admin endpoints check `role === ADMIN` and reject `USER`. | **Fail** (for admin action) | `403 Forbidden` on admin endpoints. | **Yes** |

---

## 2. Event Management Edge Cases

| ID | Scenario | Expected System Behavior | Succeed / Fail | Expected Error / Response | DB State Unchanged? |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **EC-EVT-01** | Duplicate `eventCode` on create (case-insensitive) | Uniqueness check rejects duplicate code. | **Fail** | `409 Conflict` (`"Event code already exists"`). | **Yes** |
| **EC-EVT-02** | Missing or whitespace-only event name/venue/category/code | Validation rejects empty required fields. | **Fail** | `400 Bad Request` with field errors. | **Yes** |
| **EC-EVT-03** | Invalid or past event date/time on create or update | Reject unparseable dates and dates `<= now` (Approved Q6). | **Fail** | `400 Bad Request` (`"Event date must be in the future"`). | **Yes** |
| **EC-EVT-04** | Event created with `0` available seats | Allowed (e.g., pre-announcement); shown as "Sold Out" in discovery, booking blocked. | **Succeed** | `201 Created` with `availableSeats: 0`. | No (created) |
| **EC-EVT-05** | Negative seat count (`< 0`) or decimal seats on create | Validation rejects non-integer or negative seat count. | **Fail** | `400 Bad Request`. | **Yes** |
| **EC-EVT-06** | Negative ticket price (`< 0`) | Validation rejects negative price (`0` for free events is allowed). | **Fail** | `400 Bad Request`. | **Yes** |
| **EC-EVT-07** | Updating event with invalid info or another event's `eventCode` | Validation/uniqueness check rejects update; keeping its own `eventCode` is allowed. | **Fail** | `400 Bad Request` or `409 Conflict`. | **Yes** |
| **EC-EVT-08** | Deleting an event that already has active (`CONFIRMED`) bookings | Block deletion per Approved Q1. *(Note: if all bookings are `CANCELLED`, see Open Question OQ-02.)* | **Fail** | `409 Conflict` (`"Cannot delete event with active bookings"`). | **Yes** |
| **EC-EVT-09** | Adding seats to a deleted or nonexistent event | Lookup fails before increment. | **Fail** | `404 Not Found`. | **Yes** |
| **EC-EVT-10** | Adding `0`, negative, or decimal seats in "Add Seats" | Validation rejects `seatsToAdd < 1` or non-integer. | **Fail** | `400 Bad Request`. | **Yes** |

---

## 3. Booking Edge Cases

| ID | Scenario | Expected System Behavior | Succeed / Fail | Expected Error / Response | DB State Unchanged? |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **EC-BOOK-01** | Booking `0` tickets | Validation rejects quantity `< 1`. | **Fail** | `400 Bad Request`. | **Yes** |
| **EC-BOOK-02** | Booking negative tickets (e.g., `-2`) | Validation rejects quantity `< 1`. | **Fail** | `400 Bad Request`. | **Yes** |
| **EC-BOOK-03** | Booking decimal ticket quantity (e.g., `1.5`) | Validation rejects non-integer quantity. | **Fail** | `400 Bad Request`. | **Yes** |
| **EC-BOOK-04** | Booking more tickets than `availableSeats` | Atomic check fails (`quantity > availableSeats`). | **Fail** | `409 Conflict` (`"Insufficient available seats"`). | **Yes** |
| **EC-BOOK-05** | Booking a sold-out event (`availableSeats == 0`) | UI disables Book button; backend rejects with insufficient seats. | **Fail** | `409 Conflict` (`"Insufficient available seats"`). | **Yes** |
| **EC-BOOK-06** | Booking an event that has already started (`dateTime <= now`) | Backend rejects booking after checking current time. | **Fail** | `409 Conflict` (`"Event has already started"`). | **Yes** |
| **EC-BOOK-07** | Booking a nonexistent event ID | Lookup fails. | **Fail** | `404 Not Found`. | **Yes** |
| **EC-BOOK-08** | Two users attempt to book the last available seats simultaneously | Atomic DB transaction/lock serializes seat decrement: first succeeds, second sees insufficient seats and fails. `availableSeats` never `< 0`. | **1 Succeeds, 1 Fails** | Winner: `201 Created`; Loser: `409 Conflict`. | Loser leaves DB unchanged |
| **EC-BOOK-09** | User submits the same booking request repeatedly (double-click / intentional second booking) | UI disables button while in-flight to prevent accidental double-click. Separate sequential requests are allowed per Approved Q2 if seats remain. | **Succeed** (if seats remain & sequential) | `201 Created` per valid request. | No (created) |
| **EC-BOOK-10** | Event `ticketPrice` changes after an existing booking | Existing booking retains `ticketPriceAtBooking` and `totalPrice` recorded at booking time; new bookings use the updated price. | **Succeed** | Existing booking unchanged; new booking uses new price. | Existing booking unchanged |

---

## 4. Cancellation Edge Cases

| ID | Scenario | Expected System Behavior | Succeed / Fail | Expected Error / Response | DB State Unchanged? |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **EC-CANC-01** | Cancelling someone else's booking | Ownership check (`booking.userId != currentUser.id`) rejects request. | **Fail** | `403 Forbidden`. | **Yes** |
| **EC-CANC-02** | Cancelling an already `CANCELLED` booking | Status check rejects repeated cancellation; seats are NOT restored again. | **Fail** | `409 Conflict` (`"Booking is already cancelled"`). | **Yes** |
| **EC-CANC-03** | Cancelling after the event has started (`dateTime <= now`) | Time check rejects cancellation. | **Fail** | `409 Conflict` (`"Cannot cancel after event has started"`). | **Yes** |
| **EC-CANC-04** | Cancelling a nonexistent booking ID | Lookup fails. | **Fail** | `404 Not Found`. | **Yes** |
| **EC-CANC-05** | Two cancellation requests for the same booking arrive simultaneously | Atomic transaction transitions `CONFIRMED` $\rightarrow$ `CANCELLED` once: first succeeds and restores seats once; second sees `CANCELLED` and fails without restoring seats again. | **1 Succeeds, 1 Fails** | Winner: `200 OK`; Loser: `409 Conflict`. | Loser leaves DB unchanged |

---

## 5. General Application Behavior & Additional Edge Cases

| ID | Scenario | Expected System Behavior | Succeed / Fail | Expected Error / Response | DB State Unchanged? |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **EC-GEN-01** | Database unavailable | Backend catches persistence failure, logs error, returns structured 500/503 JSON; UI shows friendly retry message. | **Fail** | `503 Service Unavailable` or `500 Internal Server Error`. | **Yes** |
| **EC-GEN-02** | Network failure during UI action | UI catches network error, re-enables action button, shows retryable error banner without corrupting local state. | **Fail** | Client network error state. | **Yes** |
| **EC-GEN-03** | Malformed JSON or wrong data types in request body | Request parser/validator rejects payload cleanly. | **Fail** | `400 Bad Request`. | **Yes** |
| **EC-GEN-04** | Empty search results | Returns empty array; UI renders *"No upcoming events match your search"* with a "Clear Filters" action. | **Succeed** | `200 OK` with `[]`. | **Yes** |
| **EC-GEN-05** | Search with no filters | Returns all upcoming events (`dateTime > now`) sorted soonest-first. | **Succeed** | `200 OK` with upcoming list. | **Yes** |
| **EC-GEN-06** | Invalid date range (`startDate > endDate`) or price range (`minPrice > maxPrice` or negative price) | Validation rejects inverted/negative filter ranges (Approved Q7). | **Fail** | `400 Bad Request`. | **Yes** |
| **EC-GEN-07** | User refreshes a protected page (`/my-bookings` or `/admin/events`) | Client restores auth state from stored token (if valid/unexpired) and re-fetches data; if token missing/expired, redirects to `/login`. | **Succeed** (if valid token) | `200 OK` or redirect to `/login`. | **Yes** |
| **EC-GEN-08** | User logs out while on a protected page | Client clears token and auth state and immediately redirects to `/login` or `/events`. | **Succeed** | Redirect to public/login route. | **Yes** |
| **EC-GEN-09** | Concurrent Admin "Update Event" and User "Book Tickets" | Because "Update Event" does not overwrite `availableSeats` (Approved Q4), concurrent booking's seat decrement is never clobbered by an admin metadata edit. | **Both Succeed** | Metadata updated + seats decremented accurately. | Consistent |
| **EC-GEN-10** | Timezone consistency across client and server | Server stores and compares event `dateTime` in UTC (ISO-8601); UI displays in user's local timezone with clear formatting. | **Succeed** | Consistent start-time enforcement. | **Yes** |
