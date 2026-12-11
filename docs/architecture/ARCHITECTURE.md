# Software Architecture Specification

> **Phase:** Phase 1 — System Design & Architecture  
> **Source of Truth:** Approved Phase 0 Requirements & Baseline Decisions (`Q1`–`Q8`)  
> **Diagrams:** [system-architecture.mmd](file:///d:/Projects/EventTicketBooking/docs/architecture/diagrams/system-architecture.mmd), [backend-layers.mmd](file:///d:/Projects/EventTicketBooking/docs/architecture/diagrams/backend-layers.mmd), [deployment-overview.mmd](file:///d:/Projects/EventTicketBooking/docs/architecture/diagrams/deployment-overview.mmd)

---

## 1. Phase 0 to Phase 1 Handoff Summary

Phase 0 defined all functional requirements (`FR-AUTH-*`, `FR-EVENT-*`, `FR-BOOK-*`, `FR-CANCEL-*`, `FR-ADMIN-*`, `FR-UI-*`), non-functional requirements, role-permission boundaries (`Guest`, `USER`, `ADMIN`), 15 user journeys, edge cases, and testable Given-When-Then acceptance criteria.

All Phase 0 carry-over questions (`OQ-01`, `OQ-02`, `OQ-03`) and Phase 1 architectural decisions (`ADR-001` through `ADR-005`) have been reviewed and approved.

---

## 2. Architectural Style Comparison & Selection

| Architectural Style | How It Works | Advantages | Disadvantages | Complexity | Testing Implications | Maintainability | Suitability |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Layered Architecture** | Horizontal layers (`Controllers` $\rightarrow$ `Services` $\rightarrow$ `Repositories`). | Fast to scaffold; minimal boilerplate. | Can tangle across features; services often couple directly to ORM/DB types. | Low | Easy integration tests; harder pure unit tests if DB/HTTP leak into services. | Moderate | Good, but lacks feature/module boundaries. |
| **Modular Monolith (Pragmatic Clean/Layered)** | Single deployable organized by domain modules (`auth`, `users`, `events`, `bookings`), each with Presentation, Application, Domain, and Infrastructure layers. | Cohesive domain boundaries, single-DB ACID transactions, zero distributed overhead, easy TDD. | Requires discipline to respect module boundaries. | Low–Medium | Pure domain rules unit-tested fast; API/DB integration tested against one test DB. | **High** | **Selected (ADR-001)** |
| **Strict Clean / Hexagonal** | Pure domain entities surrounded by mandatory port interfaces and adapter implementations. | Maximum framework/DB isolation. | Heavy boilerplate (mappers & interfaces for every repository) for a 3-entity domain. | High | Requires maintaining mock/in-memory ports. | High at large scale; overengineered here. | Overkill |
| **Microservices** | Separate deployable services and databases for Auth, Events, and Bookings. | Independent scaling/deployment. | Breaks single-DB ACID transactions (booking + seat decrement requires Sagas), adds network latency & ops overhead. | Very High | Complex contract & distributed integration testing. | Poor for assessment scope. | **Not Justified** |

---

## 3. Backend Modular & Layered Structure

The backend is organized into **4 domain modules** (`auth`, `users`, `events`, `bookings`) plus shared cross-cutting infrastructure (`errors`, `middleware`, `clock`, `db`, `logger`).

Each module follows 4 pragmatic layers (see [backend-layers.mmd](file:///d:/Projects/EventTicketBooking/docs/architecture/diagrams/backend-layers.mmd)):

1. **Presentation / API Layer (`*.routes.ts`, `*.controller.ts`, `*.schema.ts`):**
   - Owns HTTP routing, Zod request validation, extracting `currentUser` from auth middleware, and mapping application outputs to HTTP status codes/JSON.
   - **Must NOT** contain business rules or direct Prisma queries.
2. **Application / Use-Case Layer (`*.service.ts`):**
   - Owns use-case orchestration, ACID transaction boundaries (`$transaction`), calling domain rules, and coordinating repositories/clock.
   - **Must NOT** import Express `Request`/`Response` objects.
3. **Domain / Business Logic Layer (`*.domain.ts` / `domain/`):**
   - Owns pure business invariants: quantity validation, price snapshot calculation (`ticketPriceAtBooking * quantity`), booking/cancellation eligibility (`dateTime > now`), and typed Domain Errors (`ValidationError`, `ConflictError`, `ForbiddenError`, `NotFoundError`).
   - **Must have ZERO imports from Express or Prisma.**
4. **Infrastructure / Data-Access Layer (`*.repository.ts`, `db/`, `security/`):**
   - Owns Prisma queries, `SELECT ... FOR UPDATE` row locks, Argon2id hashing, and JWT signing/verification.
   - Translates persistence constraint errors (e.g., unique `eventCode` or `email` violation) into clean application/domain errors.

### Dependency Rules
- `Presentation` $\rightarrow$ `Application` $\rightarrow$ `Domain`
- `Application` $\rightarrow$ `Infrastructure` (Repositories / Security / Clock)
- `Domain` $\rightarrow$ *(no outward dependencies)*
- Cross-module communication goes through a module's Application Service or read-only query helper—never by reaching into another module's internal tables arbitrarily.

---

## 4. Approved Technology Stack (`ADR-002`)

| Layer | Choice | Why Suitable | Alternatives Considered | Limitations / Notes |
| :--- | :--- | :--- | :--- | :--- |
| **Frontend** | **React + TypeScript + Vite + Tailwind CSS** | Assessment-mandated React & Tailwind; TypeScript catches API DTO mismatches at compile time; Vite provides fast builds & HMR. | Plain JS + CRA | SPA requires backend CORS & static hosting config. |
| **Backend** | **Node.js + TypeScript + Express** | Minimal, explicit, zero decorator/DI-container magic; shares TypeScript ecosystem with frontend. | NestJS, FastAPI, Rails | Requires explicit wiring of middleware & error handler. |
| **Database** | **PostgreSQL** | True ACID transactions, `SELECT ... FOR UPDATE` row locks, `CHECK (available_seats >= 0)`, indexed search. | SQLite, MongoDB | Requires running a Postgres instance locally/in Docker for dev & tests. |
| **Data Access** | **Prisma** | Type-safe schema & migrations, clean `$transaction` API, `$queryRaw` escape hatch for `FOR UPDATE`. | TypeORM, Knex, raw `pg` | Explicit `FOR UPDATE` uses `$queryRaw` inside `$transaction`. |
| **Validation** | **Zod** | Runtime schema validation + inferred TypeScript types from one definition. | Joi, class-validator | — |
| **Security** | **Argon2id (`argon2`) + JWT (`jsonwebtoken`) + `helmet` + `cors` + `express-rate-limit`** | OWASP-recommended memory-hard password hashing; stateless signed tokens; standard HTTP hardening. | bcrypt, stateful sessions | Stateless JWTs cannot be individually revoked before 24h expiry. |
| **Testing & Docs** | **Vitest + Supertest + React Testing Library + OpenAPI (Swagger)** | Fast unified TS test runner across backend & frontend; real HTTP assertions; interactive API docs. | Jest | — |

---

## 5. Architecture Decision Records Index

- [ADR-001: Architectural Style](file:///d:/Projects/EventTicketBooking/docs/architecture/ADRs/ADR-001-architectural-style.md) — **Accepted**
- [ADR-002: Technology Stack Selection](file:///d:/Projects/EventTicketBooking/docs/architecture/ADRs/ADR-002-technology-stack.md) — **Accepted**
- [ADR-003: REST API Design Conventions](file:///d:/Projects/EventTicketBooking/docs/architecture/ADRs/ADR-003-api-design-conventions.md) — **Accepted**
- [ADR-004: Authentication & Authorization Approach](file:///d:/Projects/EventTicketBooking/docs/architecture/ADRs/ADR-004-authentication-approach.md) — **Accepted**
- [ADR-005: Booking & Cancellation Concurrency Strategy](file:///d:/Projects/EventTicketBooking/docs/architecture/ADRs/ADR-005-booking-concurrency.md) — **Accepted**
