# Database Indexing Strategy

> **Phase:** Phase 2 — Database Design  
> **Principle:** Index only queries that actually run in Phase 0/1 requirements. Avoid indexing every column to keep write amplification and storage overhead low.

---

## 1. Recommended Indexes

| Table | Index Name | Definition | Query That Benefits | Why Useful & Cost / Trade-off |
| :--- | :--- | :--- | :--- | :--- |
| **`users`** | `idx_users_email_normalized` | `CREATE UNIQUE INDEX idx_users_email_normalized ON users (LOWER(BTRIM(email)));` | Login & duplicate-email check on register. | O(log N) case- and whitespace-insensitive lookup + enforces uniqueness without a redundant ordinary `UNIQUE` constraint. Low write cost. |
| **`events`** | `idx_events_code_normalized` | `CREATE UNIQUE INDEX idx_events_code_normalized ON events (UPPER(BTRIM(event_code)));` | Admin create/update uniqueness check. | Enforces case- and whitespace-insensitive `event_code` uniqueness without a redundant ordinary `UNIQUE` constraint. Low write cost. |
| **`events`** | `idx_events_date_time` | `CREATE INDEX idx_events_date_time ON events (date_time);` | `GET /api/v1/events` (`WHERE date_time > $now ORDER BY date_time ASC`) & date-range filter. | Directly serves the default Upcoming Events dashboard query and date-range scans in `date_time` order without sorting the whole table. |
| **`events`** | `idx_events_price_date` *(Provisional)* | `CREATE INDEX idx_events_price_date ON events (ticket_price, date_time);` *(Deferred — Provisional)* | Exact-price + date queries only; **limited for price-range queries**. | **Limitation:** Because `ticket_price` is queried as a range (`minPrice <= ticket_price <= maxPrice`), a B-tree on `(ticket_price, date_time)` cannot preserve `date_time` ordering across multiple price values, so PostgreSQL still sorts by `date_time`. Keep `idx_events_date_time` as primary; only add `idx_events_price_date` if `EXPLAIN ANALYZE` on real data proves a benefit. |
| **`events`** | `idx_events_text_trgm` *(Optional if catalog grows)* | GIN trigram (`pg_trgm`) on `name`, `venue`, `category` — *defer unless dataset exceeds a few thousand rows*. | `ILIKE '%term%'` partial-match search on name, venue, category. | Standard B-tree indexes do not accelerate leading-wildcard `%term%` `ILIKE`. For assessment scale, sequential/date-filtered scan on upcoming events is fast; `pg_trgm` is documented as a clean scale-up option without overengineering now. |
| **`bookings`** | `idx_bookings_user_booked_at` | `CREATE INDEX idx_bookings_user_booked_at ON bookings (user_id, booked_at DESC);` | `GET /api/v1/bookings/my` (`WHERE user_id = $1 ORDER BY booked_at DESC`). | Composite index serves "My Bookings" in index order with zero extra sort. |
| **`bookings`** | `idx_bookings_event_id` | `CREATE INDEX idx_bookings_event_id ON bookings (event_id);` | Admin `DELETE /api/v1/admin/events/:id` check (`EXISTS` booking for `event_id`). | Prevents full table scan on `bookings` when checking if an event can be deleted. |

---

## 2. Indexes Deliberately Avoided
- No index on `users.role` or `bookings.status` alone (very low cardinality: 2 enum values).
- No index on `users.name` or `events.description` (no user-search requirement; `description` is not a filter field).
