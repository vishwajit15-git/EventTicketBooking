# Open Questions & Decision Log

> **Phase:** Phase 0 — Product Discovery & Requirements Engineering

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

## 2. Remaining Open Questions (For Your Review Before / During Phase 1)

### OQ-01: Deleting an event that has *only* `CANCELLED` bookings
- **Context:** Under Q1, we block deletion when active (`CONFIRMED`) bookings exist. What if an event had 1 booking that was later `CANCELLED`, leaving 0 active bookings?
- **Options:**
  - **Option A (Recommended):** Keep `CANCELLED` booking history intact by either **blocking deletion if *any* bookings (confirmed or cancelled) exist** OR **soft-deleting** the event if cancelled bookings reference it.
  - **Option B:** Allow hard-delete if 0 `CONFIRMED` bookings exist (which would cascade-delete or null out historical `CANCELLED` booking rows).
- **Trade-off:** Option A preserves user history in "My Bookings"; Option B is simpler if you only check `CONFIRMED` bookings.

### OQ-02: Proposed Performance Target in `REQUIREMENTS.md`
- **Context:** `REQUIREMENTS.md` proposes `< 500 ms` p95 API response time under normal assessment load (50 concurrent users) marked as `[Proposed — requires approval]`.
- **Decision needed:** Approve this baseline target or adjust/remove it before Phase 1.

### OQ-03: Admin visibility of past events in the Admin Console
- **Context:** Public discovery hides past events (`dateTime <= now`). Should the Admin Event Management table show *all* events (upcoming + past, with past events labeled) or *upcoming only*?
- **Options:**
  - **Option A (Recommended):** Show all events in the Admin Console (with a "Past" badge and Edit/Add-Seats disabled or clearly marked) so admins have full catalog visibility.
  - **Option B:** Show upcoming events only.
