# ADR-005: Booking & Cancellation Concurrency Strategy

- **Status:** Accepted
- **Date:** 2026-12-11

## Context
Phase 0 requires that `available_seats` never becomes negative, bookings cannot succeed after an event starts, and cancelling a booking restores seats **at most once** even under simultaneous requests.

## Problem
Ordinary read-then-update logic (`SELECT` $\rightarrow$ validate in JS $\rightarrow$ `UPDATE`) suffers from lost updates and race conditions when two users simultaneously book the last available seats or two cancel requests race.

## Options Considered
1. **Pessimistic Row-Level Locking (`SELECT ... FOR UPDATE`) inside a PostgreSQL ACID transaction** (+ DB `CHECK (available_seats >= 0)`).
2. **Atomic Conditional `UPDATE` (`WHERE available_seats >= qty`)** followed by diagnostic `SELECT` on 0 rows.
3. **Optimistic Locking (`version` column + retry loop).**
4. **External distributed lock (Redis/Redlock).**

## Decision
Use **PostgreSQL ACID transactions with Pessimistic Row-Level Locking (`SELECT ... FOR UPDATE`)**, backed by a database-level **`CHECK (available_seats >= 0)`** constraint.

## Reasons
- Locking the single target `Event` row (on booking) or `Booking` + `Event` row (on cancellation) serializes competing writes for that specific event/booking without blocking unrelated events.
- Allows exact, unambiguous error responses (`404 Not Found` vs. `409 Event Already Started` vs. `409 Insufficient Seats` vs. `409 Already Cancelled`) in a single flow without retry loops.
- Eliminates external infrastructure like Redis.

## Advantages
- Strongest correctness guarantee against overselling and double seat restoration.
- Simple, deterministic behavior under concurrency tests.

## Disadvantages
- Brief row-level lock contention if many users book the *exact same* event at the exact same millisecond (negligible for this workload; lock duration is a few milliseconds).

## Consequences
- Booking and cancellation services own transaction boundaries via Prisma `$transaction` + `$queryRaw` `FOR UPDATE`.
- Integration tests will explicitly fire concurrent `Promise.all` booking and cancellation requests to verify zero overselling and zero double-restoration.
