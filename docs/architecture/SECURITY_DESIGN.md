# Security Architecture Specification

> **Phase:** Phase 1 — System Design & Architecture  
> **Diagram:** [auth-sequence.mmd](file:///d:/Projects/EventTicketBooking/docs/architecture/diagrams/auth-sequence.mmd)

---

## 1. Authentication vs. Authorization

- **Authentication (AuthN — `401 Unauthorized`):** Verifies *who* the caller is (via `email` + `password` on login, or a valid, non-expired JWT signature on protected routes).
- **Authorization (AuthZ — `403 Forbidden`):** Verifies *what* the authenticated caller is allowed to do:
  - **Role-Based Access Control (RBAC):** `req.user.role === 'ADMIN'` required for `/api/v1/admin/*`.
  - **Resource Ownership:** `booking.userId === req.user.id` required for viewing or cancelling a booking.
- **Core Principle:** Frontend route guards and hidden buttons are UX conveniences only. Every security boundary is enforced on the backend.

---

## 2. Security Controls by Area

| Control Area | Design Decision |
| :--- | :--- |
| **Password Hashing** | **Argon2id** (`argon2` library) with per-password random salt. Plaintext passwords are never stored or logged. |
| **Token Handling** | Stateless JWT signed with HS256 using a strong `JWT_SECRET` from environment variables; 24-hour expiry (`exp`). Claims minimal (`sub: userId`, `role`). |
| **Client Token Storage** | Sent via `Authorization: Bearer <token>`. Stored in React `AuthContext` + `localStorage` for refresh persistence (`ADR-004`). Mitigates XSS via React's default output escaping, Helmet CSP headers, and prohibiting `dangerouslySetInnerHTML`. *(Trade-off vs `HttpOnly` cookie: avoids CSRF complexity across dev origins; requires strict XSS hygiene.)* |
| **Privilege Escalation Prevention** | `POST /api/v1/auth/register` hardcodes `role = 'USER'` on the server and ignores/rejects any client-supplied `role` field. `ADMIN` accounts are seeded/configured only. |
| **Input Validation** | Every request body, query string, and route param is validated at the API boundary using **Zod** schemas before reaching services. |
| **SQL Injection Prevention** | All queries use **Prisma** parameterized queries or tagged-template `$queryRaw` (`SELECT ... FOR UPDATE WHERE id = ${eventId}`), never string concatenation. |
| **CORS** | Explicit `cors({ origin: ALLOWED_ORIGINS })` allowlist configured via environment variables (no wildcard `*` in production). |
| **Security Headers** | `helmet()` middleware enabled on Express (sets `X-Content-Type-Options`, `X-Frame-Options`, `Content-Security-Policy`, etc.). |
| **Rate Limiting** | `express-rate-limit` applied globally, with stricter limits on `/api/v1/auth/login` and `/api/v1/auth/register` to mitigate brute-force attacks. |
| **Secret Management** | `DATABASE_URL`, `JWT_SECRET`, and `ADMIN_SEED_PASSWORD` loaded from environment variables (`.env` gitignored; `.env.example` committed with placeholders). Startup fails fast if `JWT_SECRET` is missing. |
| **Sensitive Data & Error Disclosure** | API responses use explicit DTOs (never returning `passwordHash`). Login failures always return generic `"Invalid email or password"`. Production `500` errors never leak stack traces or SQL details. |
