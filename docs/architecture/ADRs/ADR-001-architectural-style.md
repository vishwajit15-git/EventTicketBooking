# ADR-001: Modular Monolith with Pragmatic Layered/Clean Separation

- **Status:** Accepted
- **Date:** 2026-12-11

## Context
We are building an Event Ticket Booking System with 3 primary actors (Guest, User, Admin) and 4 core capability areas (Authentication, Users, Events, Bookings). Booking tickets requires atomic seat decrements alongside booking creation.

## Problem
We need an architectural style that enforces clean separation of concerns, supports Red-Green-Refactor TDD, prevents module spaghetti, and guarantees transactional consistency without overengineering.

## Options Considered
1. **Flat Layered Architecture:** Horizontal `controllers -> services -> repositories` without domain module boundaries.
2. **Modular Monolith with Pragmatic Layered/Clean Separation:** Domain modules (`auth`, `users`, `events`, `bookings`), each separating Presentation/API, Application/Use-Case, Domain rules, and Infrastructure/Data-Access, with an injectable clock.
3. **Strict Clean / Hexagonal Architecture:** Pure entities with mandatory repository interfaces and DTO mappers for every model.
4. **Microservices:** Separate services and databases for Auth, Events, and Bookings.

## Decision
Adopt a **Modular Monolith with Pragmatic Layered/Clean Separation**.

## Reasons
- Keeps `events` and `bookings` inside a single ACID database transaction, eliminating distributed saga complexity.
- Organizes code by business capability (`auth`, `users`, `events`, `bookings`) so features remain cohesive and decoupled.
- Decouples pure domain validation and time-dependent logic (via an injectable clock) from Express/Prisma without creating excessive interface boilerplate.

## Advantages
- Simple local development, single deployment unit, and fast test execution.
- Strong transactional integrity across bookings and event seat inventory.
- Clear interview-defensible structure with low cognitive load.

## Disadvantages
- Requires team/developer discipline not to bypass module boundaries (e.g., `bookings` directly mutating `users` tables).
- All modules scale together as one process (acceptable for this domain).

## Consequences
- Backend source will be organized by domain module (`auth`, `users`, `events`, `bookings`) plus shared cross-cutting utilities (`middleware`, `errors`, `clock`, `db`).
- No message brokers, service meshes, or separate service repos are needed.
