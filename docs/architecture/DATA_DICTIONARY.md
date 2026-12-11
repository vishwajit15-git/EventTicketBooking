# Data Dictionary

> **Phase:** Phase 2 — Database Design  
> **Conventions:** `snake_case` table/column names in PostgreSQL; UTC `TIMESTAMPTZ` for all timestamps; `NUMERIC(10, 2)` for all monetary values.

---

## 1. Enums

| Enum Name | Values | Description |
| :--- | :--- | :--- |
| **`user_role`** | `'USER'`, `'ADMIN'` | Access role for authenticated accounts. Public registration always assigns `'USER'`. |
| **`booking_status`** | `'CONFIRMED'`, `'CANCELLED'` | Lifecycle state of a ticket booking. Transitions one-way from `'CONFIRMED'` $\rightarrow$ `'CANCELLED'`. |

---

## 2. Table: `users`

| Column | Data Type | Nullable | Default | Constraints / Notes |
| :--- | :--- | :---: | :--- | :--- |
| `id` | `UUID` | No | `gen_random_uuid()` | Primary Key. |
| `name` | `VARCHAR(120)` | No | — | Display name (non-empty after trim). |
| `email` | `VARCHAR(255)` | No | — | App-normalized (`trim().toLowerCase()`); Unique via functional index `idx_users_email_normalized` on `LOWER(BTRIM(email))`; `CHECK (LENGTH(BTRIM(email)) > 0)`. |
| `password_hash` | `TEXT` | No | — | Argon2id salted hash; never exposed in API DTOs. |
| `role` | `user_role` | No | `'USER'` | Role enum (`USER` or `ADMIN`). |
| `created_at` | `TIMESTAMPTZ` | No | `now()` | UTC account creation timestamp. |
| `updated_at` | `TIMESTAMPTZ` | No | `now()` | UTC last-updated timestamp (`DEFAULT now()`; updated via Prisma `@updatedAt` or explicit `NOW()` in raw SQL). |

---

## 3. Table: `events`

| Column | Data Type | Nullable | Default | Constraints / Notes |
| :--- | :--- | :---: | :--- | :--- |
| `id` | `UUID` | No | `gen_random_uuid()` | Primary Key. |
| `event_code` | `VARCHAR(50)` | No | — | App-normalized (`trim().toUpperCase()`); Unique via functional index `idx_events_code_normalized` on `UPPER(BTRIM(event_code))`; `CHECK (LENGTH(BTRIM(event_code)) > 0)`. |
| `name` | `VARCHAR(200)` | No | — | Event title. |
| `description` | `TEXT` | Yes | `NULL` | Optional event description. |
| `venue` | `VARCHAR(200)` | No | — | Event location/venue. |
| `category` | `VARCHAR(100)` | No | — | Event category (e.g., Concert, Tech, Sports). |
| `date_time` | `TIMESTAMPTZ` | No | — | UTC start date and time. |
| `ticket_price` | `NUMERIC(10, 2)` | No | — | Exact fixed-point price ($\ge 0.00$). |
| `total_capacity` | `INTEGER` | No | — | Total seats allocated ($\ge 0$). Incremented alongside `available_seats` on `Add Seats`. |
| `available_seats` | `INTEGER` | No | — | Remaining bookable seats (`0 <= available_seats <= total_capacity`). |
| `created_at` | `TIMESTAMPTZ` | No | `now()` | UTC creation timestamp. |
| `updated_at` | `TIMESTAMPTZ` | No | `now()` | UTC last-updated timestamp (`DEFAULT now()`; updated via Prisma `@updatedAt` or explicit `NOW()` in raw SQL). |

---

## 4. Table: `bookings`

| Column | Data Type | Nullable | Default | Constraints / Notes |
| :--- | :--- | :---: | :--- | :--- |
| `id` | `UUID` | No | `gen_random_uuid()` | Primary Key. |
| `user_id` | `UUID` | No | — | Foreign Key $\rightarrow$ `users.id` (`ON DELETE RESTRICT`). |
| `event_id` | `UUID` | No | — | Foreign Key $\rightarrow$ `events.id` (`ON DELETE RESTRICT`). |
| `quantity` | `INTEGER` | No | — | Whole-number ticket count ($\ge 1$). |
| `ticket_price_at_booking` | `NUMERIC(10, 2)` | No | — | Immutable snapshot of `events.ticket_price` at booking time ($\ge 0.00$). |
| `total_price` | `NUMERIC(10, 2)` | No | — | Exact total (`quantity * ticket_price_at_booking`). |
| `status` | `booking_status` | No | `'CONFIRMED'` | `'CONFIRMED'` or `'CANCELLED'`. |
| `booked_at` | `TIMESTAMPTZ` | No | `now()` | UTC booking timestamp. |
| `cancelled_at` | `TIMESTAMPTZ` | Yes | `NULL` | UTC cancellation timestamp (`NULL` while `CONFIRMED`, non-null when `CANCELLED`). |
| `updated_at` | `TIMESTAMPTZ` | No | `now()` | UTC last-updated timestamp (`DEFAULT now()`; updated via Prisma `@updatedAt` or explicit `NOW()` in raw SQL). |
