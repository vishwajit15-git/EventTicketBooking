# User Journeys

> **Phase:** Phase 0 — Product Discovery & Requirements Engineering  
> **Visual Flows:** See [user-journey.mmd](file:///d:/Projects/EventTicketBooking/docs/diagrams/user-journey.mmd), [booking-workflow.mmd](file:///d:/Projects/EventTicketBooking/docs/diagrams/booking-workflow.mmd), [cancellation-workflow.mmd](file:///d:/Projects/EventTicketBooking/docs/diagrams/cancellation-workflow.mmd), and [admin-event-workflow.mmd](file:///d:/Projects/EventTicketBooking/docs/diagrams/admin-event-workflow.mmd).

---

### Journey 1: Guest Visits the Application
- **Starting condition:** Visitor is unauthenticated and opens the application URL.
- **User action:** Loads the home/events page.
- **System response:** Renders the responsive Upcoming Events dashboard with navigation options (Events, Login, Register) and fetches upcoming events (`dateTime > now`).
- **Successful outcome:** Visitor sees upcoming events (including "Sold Out" badges where `availableSeats == 0`) sorted soonest-first.
- **Possible failure scenarios:** API/DB unreachable $\rightarrow$ displays user-friendly error banner with retry option; 0 upcoming events $\rightarrow$ displays clean empty state.

### Journey 2: Guest Registers an Account
- **Starting condition:** Visitor is on `/register`.
- **User action:** Enters name, email, password, and submits the registration form.
- **System response:** Validates fields, hashes password, creates user with role `USER` (ignoring any extra role field).
- **Successful outcome:** Account created (`201`); user is guided to log in (or logged in cleanly) and can access user features.
- **Possible failure scenarios:** Empty fields, invalid email format, password `< 8` chars (`400`), or duplicate email (`409`).

### Journey 3: Registered User Logs In
- **Starting condition:** User has a registered account and is on `/login`.
- **User action:** Enters email and password and submits.
- **System response:** Verifies credentials, issues signed expiring token + user role, and stores auth state on client.
- **Successful outcome:** Redirects to Upcoming Events (or Admin dashboard if `ADMIN`), showing authenticated navigation (e.g., My Bookings, Logout).
- **Possible failure scenarios:** Nonexistent email or incorrect password $\rightarrow$ generic `401` *"Invalid email or password"* message; empty fields $\rightarrow$ inline validation error.

### Journey 4: User Explores Upcoming Events
- **Starting condition:** Guest or authenticated user is on the Upcoming Events dashboard.
- **User action:** Scrolls and browses the event cards/list.
- **System response:** Displays event name, venue, category, date/time, ticket price, and available seats (or "Sold Out" badge).
- **Successful outcome:** User identifies events of interest; past events do not clutter the list.
- **Possible failure scenarios:** Network timeout $\rightarrow$ error message with retry.

### Journey 5: User Searches and Filters Events
- **Starting condition:** User is on the Upcoming Events dashboard.
- **User action:** Types search terms (name, venue, category) and/or sets date range and price range filters.
- **System response:** Queries backend with combined `AND` filters (case-insensitive partial match for text) and updates the displayed list.
- **Successful outcome:** Matching upcoming events are shown; clearing filters restores all upcoming events.
- **Possible failure scenarios:** Inverted date range (`startDate > endDate`) or inverted price range (`minPrice > maxPrice`) $\rightarrow$ `400` validation message; no matches $\rightarrow$ *"No upcoming events match your filters"* empty state.

### Journey 6: User Opens Event Details
- **Starting condition:** User clicks an event from the Upcoming Events list.
- **User action:** Navigates to `/events/:id`.
- **System response:** Fetches full event details (`id`, `eventCode`, `name`, `venue`, `category`, `dateTime`, `ticketPrice`, `availableSeats`).
- **Successful outcome:** User sees full details and booking form (if authenticated and seats $> 0$ and not started) or a prompt to log in (if Guest).
- **Possible failure scenarios:** Event ID does not exist (`404` *"Event not found"*).

### Journey 7: User Books Tickets
- **Starting condition:** Authenticated `USER` is on an upcoming event's detail page with `availableSeats >= 1`.
- **User action:** Enters a whole number `quantity >= 1`, sees calculated total, and clicks "Book Tickets".
- **System response:** Disables button during request; backend runs atomic transaction checking `dateTime > now` and `availableSeats >= quantity`, decrements seats, and creates `CONFIRMED` booking with price snapshot.
- **Successful outcome:** `201 Created`; seats reduced by `quantity`; user navigated to Booking Confirmation.
- **Possible failure scenarios:** Quantity `0`/negative/decimal (`400`); `quantity > availableSeats` or concurrent sell-out (`409`); event already started (`409`); expired token (`401`). DB unchanged on all failures.

### Journey 8: User Views Booking Confirmation
- **Starting condition:** User just completed Journey 7.
- **User action:** Views the confirmation screen/panel.
- **System response:** Displays booking ID, event details, quantity, `ticketPriceAtBooking`, `totalPrice`, `bookedAt`, and `CONFIRMED` status.
- **Successful outcome:** User has clear confirmation and links to "My Bookings" or "Browse More Events".
- **Possible failure scenarios:** Refreshing page after confirmation $\rightarrow$ confirmation remains accessible via `/bookings/:id/confirmation` (for owner only) or via My Bookings.

### Journey 9: User Visits My Bookings
- **Starting condition:** Authenticated `USER` clicks "My Bookings".
- **User action:** Navigates to `/my-bookings`.
- **System response:** Fetches only bookings belonging to `currentUser.id`, showing event summary, quantity, total price, status (`CONFIRMED` / `CANCELLED`), and a "Cancel" button only on eligible (`CONFIRMED` + `event.dateTime > now`) bookings.
- **Successful outcome:** User sees complete personal booking history.
- **Possible failure scenarios:** Unauthenticated access $\rightarrow$ redirected to Login (`401` on API); 0 bookings $\rightarrow$ clean empty state.

### Journey 10: User Cancels an Eligible Booking
- **Starting condition:** Authenticated `USER` is on `/my-bookings` with a `CONFIRMED` booking for an event that has not started.
- **User action:** Clicks "Cancel Booking" (and confirms if prompted).
- **System response:** Backend atomically verifies ownership, `status == CONFIRMED`, and `event.dateTime > now`; sets status to `CANCELLED` and increments event `availableSeats` by `booking.quantity`.
- **Successful outcome:** Booking status updates to `CANCELLED`, Cancel button disappears/disables, and seats are restored.
- **Possible failure scenarios:** Event started between page load and click (`409`); booking already cancelled / double-click (`409`); attempting another user's booking via API (`403`). DB unchanged on all failures.

### Journey 11: Administrator Creates an Event
- **Starting condition:** Authenticated `ADMIN` is on `/admin/events`.
- **User action:** Opens "Create Event", enters `eventCode`, `name`, `venue`, `category`, future `dateTime`, `ticketPrice >= 0`, `availableSeats >= 0`, and submits.
- **System response:** Verifies `ADMIN` role, validates fields and `eventCode` uniqueness, generates ID, persists event.
- **Successful outcome:** `201 Created`; new event appears in Admin list and Upcoming Events discovery.
- **Possible failure scenarios:** Duplicate `eventCode` (`409`); missing fields, past `dateTime`, negative price/seats (`400`); non-admin (`403`).

### Journey 12: Administrator Updates an Event
- **Starting condition:** Authenticated `ADMIN` selects an existing event to edit.
- **User action:** Modifies metadata (`eventCode`, `name`, `venue`, `category`, future `dateTime`, `ticketPrice`) and submits.
- **System response:** Verifies `ADMIN` role, validates metadata and `eventCode` uniqueness across other events, updates metadata without altering `availableSeats`.
- **Successful outcome:** `200 OK`; updated details reflected; existing bookings retain their original `ticketPriceAtBooking`.
- **Possible failure scenarios:** `eventCode` collides with another event (`409`); past `dateTime` or negative `ticketPrice` (`400`); event not found (`404`).

### Journey 13: Administrator Deletes an Event
- **Starting condition:** Authenticated `ADMIN` selects an event to delete.
- **User action:** Clicks "Delete Event" and confirms.
- **System response:** Verifies `ADMIN` role, checks if any `CONFIRMED` bookings exist for the event; deletes only if active bookings count is `0`.
- **Successful outcome:** Event removed from catalog (`200`/`204`).
- **Possible failure scenarios:** Event has $\ge 1$ active `CONFIRMED` bookings $\rightarrow$ `409 Conflict` (*"Cannot delete an event with active bookings"*); event not found (`404`).

### Journey 14: Administrator Adds More Seats to an Event
- **Starting condition:** Authenticated `ADMIN` selects an event and opens "Add Seats".
- **User action:** Enters a whole number `seatsToAdd >= 1` and submits.
- **System response:** Verifies `ADMIN` role, validates `seatsToAdd`, atomically increments `availableSeats` by `seatsToAdd`.
- **Successful outcome:** `200 OK`; `availableSeats` increased (e.g., sold-out event becomes bookable again).
- **Possible failure scenarios:** `seatsToAdd <= 0` or decimal (`400`); event deleted/not found (`404`).

### Journey 15: User Attempts an Unauthorized Action
- **Starting condition:** Guest or `USER` attempts a restricted route or API call (e.g., Guest calls `POST /bookings`, `USER` calls `POST /admin/events`, or `USER` A calls `POST /bookings/{B_id}/cancel`).
- **User action:** Navigates directly via URL or sends crafted API request.
- **System response:** Frontend redirects Guest to Login / shows Access Denied to `USER`; Backend rejects with `401 Unauthorized` (unauthenticated) or `403 Forbidden` (insufficient role / non-owner).
- **Successful outcome:** Protected data and state remain completely untouched.
- **Possible failure scenarios:** N/A (rejection *is* the expected secure outcome).
