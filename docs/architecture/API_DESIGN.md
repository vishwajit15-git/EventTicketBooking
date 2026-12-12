# REST API Design Specification

> **Phase:** Phase 1 — System Design & Architecture  
> **Base Path:** `/api/v1`  
> **Documentation Format:** OpenAPI 3.0 spec served at `/api/docs` (in non-production or authenticated dev environments).

---

## 1. API Conventions (`ADR-003`)

- **Resource Identifiers:** UUID strings (`id`) for Users, Events, and Bookings.
- **Timestamps:** ISO-8601 UTC strings (e.g., `2027-03-15T18:30:00.000Z`).
- **Pagination:** Optional query params `page` (integer $\ge 1$, default `1`) and `limit` (integer `1..100`, default `20`). List responses use:
  ```json
  {
    "data": [],
    "meta": { "page": 1, "limit": 20, "total": 42, "totalPages": 3 }
  }
  ```
- **Filtering & Sorting (`GET /api/v1/events`):**
  - Query params: `name`, `venue`, `category` (case-insensitive partial match), `startDate`, `endDate`, `minPrice`, `maxPrice`.
  - All active filters combine with logical `AND`.
  - Default sort: `dateTime` ascending (soonest upcoming first).
- **HTTP Status Codes:**
  - `200 OK` — Successful read, update, or cancellation.
  - `201 Created` — Resource created (register, create event, book tickets).
  - `204 No Content` — Successful delete.
  - `400 Bad Request` — Schema/input validation failure (Zod) or inverted filter ranges.
  - `401 Unauthorized` — Missing, malformed, or expired JWT; invalid login credentials.
  - `403 Forbidden` — Authenticated, but lacks `ADMIN` role or does not own target booking.
  - `404 Not Found` — Target event or booking does not exist.
  - `409 Conflict` — Business state conflict (duplicate email/eventCode, insufficient seats, event started, already cancelled, event has existing bookings on delete).
  - `429 Too Many Requests` — Rate limit exceeded.
  - `500` / `503` — Unexpected server or database unavailability error.
- **Standard Error Envelope:**
  ```json
  {
    "error": {
      "code": "INSUFFICIENT_SEATS",
      "message": "Requested quantity exceeds available seats.",
      "details": [{ "field": "quantity", "message": "..." }]
    }
  }
  ```
  *(Note: Optional `requestId` correlation field is planned for observability, not yet implemented as of Phase 4.2.)*

---

## 2. Endpoint Contracts (Implementation Status)

>**Implementation Status (as of Phase 4.2):**
>- **Implemented:** `GET /api/v1/health`
>- **Planned (Phase 4.3+):** All `/auth/*`, `/events/*`, `/bookings/*`, and `/admin/*` endpoints below.

### 2.1 Authentication Endpoints
| Method & Route | Status | Purpose | Auth / Role | Request Body | Success Response | Error Responses |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `POST /api/v1/auth/register` | Planned | Register a normal user (`USER`). | Public (Guest) | `{ name, email, password }` *(rejects unexpected `role` input)* | `201 Created`: `{ user: { id, name, email, role: "USER" } }` | `400` validation error, `409` email already exists, `429` rate limit |
| `POST /api/v1/auth/login` | Planned | Authenticate user/admin and issue JWT. | Public | `{ email, password }` | `200 OK`: `{ token, user: { id, name, email, role } }` | `400` validation error, `401` invalid email or password, `429` rate limit |
| `GET /api/v1/auth/me` | Planned | Return currently authenticated user profile. | Auth (`USER` / `ADMIN`, user must still exist) | None | `200 OK`: `{ user: { id, name, email, role } }` | `401` missing/invalid/expired token or deleted user |

### 2.2 Public Event Discovery Endpoints
| Method & Route | Purpose | Auth / Role | Request / Query | Success Response | Error Responses |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `GET /api/v1/events` | List & search/filter upcoming events (`dateTime > now`). | Public | Query: `name?`, `venue?`, `category?`, `startDate?`, `endDate?`, `minPrice?`, `maxPrice?`, `page?`, `limit?` | `200 OK`: `{ data: EventDTO[], meta }` *(includes sold-out events with `availableSeats: 0`)* | `400` invalid/inverted date or price range |
| `GET /api/v1/events/:id` | Get full details of one event. | Public | Param: `id` (UUID) | `200 OK`: `{ data: EventDTO }` | `400` invalid UUID, `404` event not found |

### 2.3 Booking & Cancellation Endpoints
| Method & Route | Purpose | Auth / Role | Request | Success Response | Error Responses |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `POST /api/v1/bookings` | Book tickets for an upcoming event. | Auth (`USER` / `ADMIN`) | `{ eventId, quantity }` (`quantity` integer `1..1,000,000`, `.strict()`) | `201 Created`: `{ data: BookingDTO }` *(includes `ticketPriceAtBooking`, `totalPrice`, `bookedAt`, `cancelledAt: null`, `canCancel`, nested `event` summary)* | `400 VALIDATION_ERROR`, `401 UNAUTHORIZED`, `404 NOT_FOUND`, `409 EVENT_ALREADY_STARTED` / `INSUFFICIENT_SEATS` / `BOOKING_TOTAL_EXCEEDED` |
| `GET /api/v1/bookings` | List authenticated user's own bookings (`bookedAt DESC, id DESC`, includes past & cancelled). | Auth (`USER` / `ADMIN`, scoped to `currentUser.id`) | Query: `page?` (default `1`), `limit?` (default `20`, max `100`, `.strict()`) | `200 OK`: `{ data: BookingDTO[], meta: { page, limit, total, totalPages } }` | `400 VALIDATION_ERROR`, `401 UNAUTHORIZED` |
| `GET /api/v1/bookings/:id` | Get single booking (confirmation/detail view). | Auth + **Owner only** (`USER` / `ADMIN`, no cross-user override) | Param: `id` (UUID) | `200 OK`: `{ data: BookingDTO }` | `400 VALIDATION_ERROR`, `401 UNAUTHORIZED`, `403 FORBIDDEN`, `404 NOT_FOUND` |
| `POST /api/v1/bookings/:id/cancel` | Cancel own eligible booking & restore seats. | Auth + **Owner only** (`USER` / `ADMIN`, no cross-user override) | Param: `id` (UUID) | `200 OK`: `{ data: BookingDTO }` (`status: "CANCELLED"`, `canCancel: false`) | `400 VALIDATION_ERROR`, `401 UNAUTHORIZED`, `403 FORBIDDEN`, `404 NOT_FOUND`, `409 BOOKING_ALREADY_CANCELLED` / `EVENT_ALREADY_STARTED` |

### 2.4 Administrator Event Management Endpoints
| Method & Route | Purpose | Auth / Role | Request | Success Response | Error Responses |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `GET /api/v1/admin/events` | List all events (upcoming + past) for Admin Console (`OQ-03`). | Auth + **`ADMIN`** | Query: `page?`, `limit?` | `200 OK`: `{ data: AdminEventDTO[], meta }` | `401`, `403` non-admin |
| `POST /api/v1/admin/events` | Create a new upcoming event. | Auth + **`ADMIN`** | `{ eventCode, name, venue, category, dateTime, ticketPrice, availableSeats }` | `201 Created`: `{ data: EventDTO }` | `400` invalid fields/past date/negative numbers, `401`, `403`, `409` duplicate `eventCode` |
| `PUT /api/v1/admin/events/:id` | Update event metadata (never overwrites `availableSeats`). | Auth + **`ADMIN`** | `{ eventCode, name, venue, category, dateTime, ticketPrice }` | `200 OK`: `{ data: EventDTO }` | `400` invalid fields/past date, `401`, `403`, `404` not found, `409` duplicate `eventCode` |
| `POST /api/v1/admin/events/:id/seats` | Atomically add seats (`seatsToAdd >= 1` integer). | Auth + **`ADMIN`** | `{ seatsToAdd }` | `200 OK`: `{ data: EventDTO }` | `400` non-integer or $\le 0$, `401`, `403`, `404` not found |
| `DELETE /api/v1/admin/events/:id` | Delete event (only if 0 bookings exist per `OQ-01`). | Auth + **`ADMIN`** | Param: `id` | `204 No Content` | `401`, `403`, `404` not found, `409` event has existing bookings |

### 2.5 Health Check
| Method & Route | Purpose | Auth | Success Response | Error Responses |
| :--- | :--- | :--- | :--- | :--- |
| `GET /api/v1/health` | Verify API and DB connectivity. | Public | `200 OK`: `{ status: "ok", db: "connected" }` | `503 Service Unavailable` |
