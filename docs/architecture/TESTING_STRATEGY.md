# TDD & Testing Strategy

> **Phase:** Phase 1 — System Design & Architecture  
> **Methodology:** Red-Green-Refactor for every feature and bug fix.

---

## 1. Red-Green-Refactor Workflow

1. **Red:** Write a failing test derived directly from a Phase 0 Acceptance Criterion (`AC-*`) or Edge Case (`EC-*`).
2. **Green:** Implement the minimum clean code required to pass the test.
3. **Refactor:** Eliminate duplication, clarify naming, and preserve layer boundaries.
4. **Re-verify:** Re-run the affected unit and integration suites.

---

## 2. Testing Pyramid & Boundaries

| Test Category | What It Tests | Tools | Mocks vs. Real DB |
| :--- | :--- | :--- | :--- |
| **Domain / Business Logic Unit Tests** | Quantity validation (`>= 1` integer), price snapshot math (`ticketPrice * qty`), event-started check (`dateTime <= clock.now()`), filter range validation (`minPrice > maxPrice`). | **Vitest** | **No DB, no Express.** Uses pure functions and an injected fake `Clock`. |
| **Application / Use-Case Tests** | Orchestration logic in Auth, Event, and Booking services (e.g., error mapping, role hardcoding). | **Vitest** | Mocked repositories/hasher where fast feedback is needed; transaction logic tested against real DB below. |
| **API Integration Tests** | Full HTTP contract: routing, Zod `400` responses, `401`/`403` auth boundaries, `404`/`409` conflicts, pagination, JSON error envelope. | **Vitest + Supertest** | **Real PostgreSQL test database** (reset/truncated between tests). |
| **Database & Concurrency Integration Tests** | `SELECT ... FOR UPDATE` row locking under parallel requests (`Promise.all`), `CHECK (available_seats >= 0)`, duplicate `eventCode` / `email` constraints, double-cancellation idempotency. | **Vitest + Prisma** | **Real PostgreSQL test database** (SQLite/mocks cannot accurately verify Postgres row locks). |
| **Security Tests** | Unauthenticated access (`401`), `USER` calling `ADMIN` endpoints (`403`), cancelling another user's booking (`403`), passing `"role": "ADMIN"` on register, generic login failure message, no `passwordHash` in responses. | **Vitest + Supertest** | **Real PostgreSQL test database**. |
| **Frontend Component Tests** | Form validation UX, Sold Out / Past badges, Search/Filter interactions, AuthContext route guards, double-submit button disabling (`FR-UI-002`), accessible labels. | **Vitest + React Testing Library** | **Mocked API client** (tests UI behavior independently of backend). |
| **End-to-End (E2E) Tests** | Critical user journeys (Register $\rightarrow$ Login $\rightarrow$ Search $\rightarrow$ Book $\rightarrow$ Confirmation $\rightarrow$ Cancel; Admin Create $\rightarrow$ Add Seats). | **Playwright** *(or full-stack integration)* | **Real Frontend + Real Backend + Real PostgreSQL test DB**. |
