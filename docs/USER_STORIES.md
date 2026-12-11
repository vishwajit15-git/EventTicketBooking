# User Stories

> **Phase:** Phase 0 — Product Discovery & Requirements Engineering  
> **Grouped by:** Actor & Feature Area

---

## 1. Guest Stories (Authentication & Discovery)

### Authentication
- **US-AUTH-01 — Register Account**  
  *As a* Guest, *I want to* register with my name, email, and password, *so that* I can create a normal user account and book event tickets. *(Priority: Must Have)*
- **US-AUTH-02 — Log In**  
  *As a* Registered User or Administrator, *I want to* log in with my email and password, *so that* I can access protected features appropriate to my role. *(Priority: Must Have)*

### Event Discovery
- **US-DISC-01 — View Upcoming Events**  
  *As a* Guest or User, *I want to* view a list of upcoming events sorted by soonest date, *so that* I can see what events are available to attend. *(Priority: Must Have)*
- **US-DISC-02 — Search Events**  
  *As a* Guest or User, *I want to* search upcoming events by name, venue, or category, *so that* I can quickly find events of interest. *(Priority: Must Have)*
- **US-DISC-03 — Filter Events by Date and Price Range**  
  *As a* Guest or User, *I want to* filter upcoming events by date range and price range, *so that* I can narrow down events that fit my schedule and budget. *(Priority: Must Have)*
- **US-DISC-04 — View Event Details**  
  *As a* Guest or User, *I want to* open an event's detail view showing its code, venue, category, date/time, ticket price, and available seats, *so that* I can decide whether to book tickets. *(Priority: Must Have)*

---

## 2. Registered User Stories (Booking & Cancellation)

### Session
- **US-AUTH-03 — Log Out**  
  *As an* Authenticated User or Administrator, *I want to* log out of my session, *so that* my account cannot be accessed by someone else using my browser. *(Priority: Must Have)*

### Ticket Booking
- **US-BOOK-01 — Book Event Tickets**  
  *As a* Registered User, *I want to* select an upcoming event and book a whole number of tickets ($\ge 1$), *so that* my seats are reserved and confirmed. *(Priority: Must Have)*
- **US-BOOK-02 — View Booking Confirmation**  
  *As a* Registered User, *I want to* see a booking confirmation with my ticket count, unit price, total price, timestamp, and status immediately after booking, *so that* I have a record of my reservation. *(Priority: Must Have)*
- **US-BOOK-03 — View My Bookings**  
  *As a* Registered User, *I want to* view a "My Bookings" page listing all my past, active, and cancelled bookings, *so that* I can track my reservations. *(Priority: Must Have)*

### Booking Cancellation
- **US-CANC-01 — Cancel Eligible Booking**  
  *As a* Registered User, *I want to* cancel one of my confirmed bookings before the event starts, *so that* I can release the seats and see the booking marked as cancelled. *(Priority: Must Have)*

---

## 3. Administrator Stories (Event Management)

- **US-ADMIN-01 — Create Event**  
  *As an* Administrator, *I want to* create a new upcoming event with a unique event code, details, price, and initial available seats, *so that* users can discover and book it. *(Priority: Must Have)*
- **US-ADMIN-02 — Update Event Details**  
  *As an* Administrator, *I want to* update an existing event's metadata (name, venue, category, date/time, price, or unique code), *so that* event information stays accurate without accidentally overwriting seat counts. *(Priority: Must Have)*
- **US-ADMIN-03 — Add Additional Seats**  
  *As an* Administrator, *I want to* add additional seats to an existing event, *so that* more users can book when venue capacity expands. *(Priority: Must Have)*
- **US-ADMIN-04 — Delete Event**  
  *As an* Administrator, *I want to* delete an event that has no active bookings, *so that* I can remove cancelled or mistakenly created events safely. *(Priority: Must Have)*
