# Open Questions & Decision Log

> **Last Updated:** Phase 1 — System Design & Architecture

---

## 1. Approved Baseline Decisions (Phase 0)

| ID | Topic | Approved Decision |
| :--- | :--- | :--- |
| **Q1** | Delete event with active bookings | **Block deletion** if any active (`CONFIRMED`) bookings exist (`409 Conflict`). |
| **Q2** | Multiple bookings per user per event | **Allowed**; UI disables submit button while request is in-flight to prevent accidental double-clicks. |
| **Q3** | Admin account provisioning | Public registration always creates `USER`; `ADMIN` account(s) are **seeded/configured** on the backend. |
| **Q4** | Updating `availableSeats` | **"Update Event"** edits metadata only; seat increases go exclusively through **"Add Additional Seats"**. |
| **Q5** | Guest access scope | Guests can browse, search/filter, and view event details; login required to book or view My Bookings. |
| **Q6** | Sold-out & past events | Show sold-out upcoming events (`0` seats) with "Sold Out" badge; exclude past events from discovery; reject creating/updating events to past dates. |
| **Q7** | Search & filter semantics | Case-insensitive partial match for text; logical `AND` across filters; ascending date sort; reject inverted ranges (`400`). |
| **Q8** | Password & token lifecycle | Minimum 8-character password with strong hashing; stateless expiring token; client-side logout. |

---

## 2. Resolved Phase 0 Carry-Overs (Approved in Phase 1)

| ID | Topic | Approved Resolution |
| :--- | :--- | :--- |
| **OQ-01** | Deleting an event with *only* `CANCELLED` bookings | **Block deletion if *any* bookings (confirmed or cancelled) exist** (`409 Conflict`), preserving user history in "My Bookings". |
| **OQ-02** | Proposed Performance Target | **Approved:** `< 500 ms` p95 API response time under normal assessment load (50 concurrent users). |
| **OQ-03** | Admin visibility of past events | **Approved:** Admin Console (`GET /api/v1/admin/events`) returns all events (upcoming + past, labeled "Past"), while public discovery hides past events. |

---

## 3. Open Questions for Phase 2 (Database & Schema Design)

*None blocking Phase 1 completion. Phase 2 will finalize exact column types, indexes, and Prisma schema constraints.*
