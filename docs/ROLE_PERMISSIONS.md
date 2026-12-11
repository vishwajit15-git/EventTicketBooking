# Role & Permissions Specification

> **Phase:** Phase 0 — Product Discovery & Requirements Engineering  
> **Principle:** Frontend UI hiding/disabling is purely for usability. **Every permission and ownership check MUST be enforced on the backend API.**

---

## 1. Actor Definitions

### 1.1 Guest (Unauthenticated Visitor)
- **Can View:** Upcoming events list, search/filter results, individual event details, Registration page, Login page.
- **Can Perform:** Register a new normal user account (`USER`), log in with existing credentials.
- **Cannot Perform:** Book tickets, view "My Bookings", cancel bookings, or perform any Admin event management action.
- **Accessible Pages:** `/`, `/events`, `/events/:id`, `/register`, `/login`.
- **Unauthorized Attempt Behavior:**
  - Frontend: Redirects to `/login` when navigating to protected routes (`/my-bookings`, `/admin/*`) or clicking "Book Tickets".
  - Backend: Returns `401 Unauthorized` on any protected endpoint.

### 1.2 Registered User (`USER`)
- **Can View:** All Guest views, plus booking confirmation screen and "My Bookings" (own bookings only).
- **Can Perform:** Book tickets for upcoming events with available seats, view own bookings, cancel own eligible (`CONFIRMED`, pre-start) bookings, log out.
- **Cannot Perform:** View or cancel another user's bookings; create, update, delete, or add seats to events; assign/escalate own role.
- **Accessible Pages:** All Guest pages + `/my-bookings`, `/bookings/:id/confirmation`.
- **Unauthorized Attempt Behavior:**
  - Attempting to cancel/view another user's booking $\rightarrow$ Backend returns `403 Forbidden` (database unchanged).
  - Attempting any Admin endpoint $\rightarrow$ Backend returns `403 Forbidden` (database unchanged).

### 1.3 Administrator (`ADMIN`)
- **Can View:** All Guest discovery views + Admin Event Management dashboard/forms.
- **Can Perform:** Create events, update event metadata, add additional seats to events, delete events that have 0 active (`CONFIRMED`) bookings, log out.
- **Cannot Perform:** Delete an event that has active (`CONFIRMED`) bookings (`409 Conflict`); book/cancel on behalf of another user as an admin override. *(Note: Admin accounts are provisioned via seeding/configuration, not public registration.)*
- **Accessible Pages:** All Guest pages + `/admin/events` (and create/edit modals or sub-routes).
- **Unauthorized Attempt Behavior:**
  - Unauthenticated request to admin route $\rightarrow$ `401 Unauthorized`.
  - Authenticated `USER` request to admin route $\rightarrow$ `403 Forbidden`.

---

## 2. Role-Permission Matrix

| Capability / Action | Guest | Registered User (`USER`) | Administrator (`ADMIN`) | Backend Enforcement Required? |
| :--- | :---: | :---: | :---: | :--- |
| View upcoming events | Yes | Yes | Yes | Public read endpoint (filters past events) |
| Search & filter events | Yes | Yes | Yes | Public read endpoint (validates ranges) |
| View event details | Yes | Yes | Yes | Public read endpoint |
| Register account (as `USER`) | Yes | N/A | N/A | Public endpoint; **must ignore/reject client-supplied `role`** |
| Log in | Yes | Yes | Yes | Public endpoint; verifies password hash |
| Book tickets | **No (401)** | **Yes** | Optional / User-flow* | **Yes** — Requires valid token |
| View own booking confirmation | **No (401)** | **Yes (Owner)** | Optional / Owner* | **Yes** — Valid token + `booking.userId == currentUser.id` |
| View "My Bookings" | **No (401)** | **Yes (Own only)** | Optional / Own* | **Yes** — Scoped strictly to `currentUser.id` |
| Cancel own eligible booking | **No (401)** | **Yes (Owner)** | Optional / Owner* | **Yes** — Valid token + ownership check (`403` if not owner) |
| Cancel another user's booking | **No (401)** | **No (403)** | **No (403)** | **Yes** — Strict ownership check |
| Create event | **No (401)** | **No (403)** | **Yes** | **Yes** — Requires `ADMIN` role |
| Update event metadata | **No (401)** | **No (403)** | **Yes** | **Yes** — Requires `ADMIN` role |
| Add additional seats to event | **No (401)** | **No (403)** | **Yes** | **Yes** — Requires `ADMIN` role |
| Delete event (0 active bookings) | **No (401)** | **No (403)** | **Yes** | **Yes** — Requires `ADMIN` role + active-booking check |

*\*Note: If an Admin is authenticated with a valid user identity, standard user-scoped endpoints still enforce `booking.userId == currentUser.id`, though Admin workflows focus on Event Management.*

---

## 3. Backend Authorization Expectations

1. **Deny by Default:** Every endpoint other than registration, login, and public event discovery (`GET /events`, `GET /events/:id`) must require a valid authentication token.
2. **Role Verification:** Admin endpoints must verify `currentUser.role === 'ADMIN'` from the verified token/user record—never from request body parameters, query strings, or custom client headers.
3. **Resource Ownership Verification:** Booking read/cancel endpoints must verify `booking.userId === currentUser.id` and return `403 Forbidden` if a different user's booking ID is requested.
4. **Role Escalation Prevention:** Public registration (`POST /auth/register`) must hardcode `role = 'USER'` on the server regardless of payload.
5. **Consistent Status Codes:**
   - `401 Unauthorized`: Missing, malformed, or expired authentication token.
   - `403 Forbidden`: Valid token, but insufficient role or non-owner of the target resource.

See [actor-use-cases.mmd](file:///d:/Projects/EventTicketBooking/docs/diagrams/actor-use-cases.mmd).
