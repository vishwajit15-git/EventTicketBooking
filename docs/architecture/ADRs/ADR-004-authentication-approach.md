# ADR-004: Authentication & Authorization Approach

- **Status:** Accepted
- **Date:** 2026-12-11

## Context
The system requires registration, login, token-based stateless authentication, protected endpoints, and role-based access (`USER`, `ADMIN`).

## Problem
Choose a password hashing algorithm, token format, and client-to-server transport that balance security, statelessness, and implementation simplicity.

## Options Considered
1. **Stateless JWT via `Authorization: Bearer <token>` + Argon2id password hashing.**
2. **JWT in `HttpOnly; SameSite=Lax` Cookie + CSRF protection.**
3. **Server-side stateful sessions stored in DB/Redis.**

## Decision
Use **Argon2id** for password hashing and **stateless HS256 JWTs** (**1-hour** expiry, validating signature, `iss`, `aud`, `exp`, and payload claims) transmitted via the **`Authorization: Bearer <token>`** header. Sensitive authorization checks verify that the authenticated user still exists and do not rely on stale role claims. Authorization (`ADMIN` role and `booking.userId === currentUser.id` ownership) is strictly enforced by backend middleware/services.

## Reasons
- Argon2id is the modern OWASP-recommended memory-hard password hashing standard.
- Stateless Bearer JWTs avoid server-side session storage, work cleanly across SPA dev/prod origins, and are straightforward to test with Supertest and OpenAPI.
- Keeping logout client-side (clearing token) satisfies Phase 0 Q8 without overengineering refresh-token rotation or revocation tables.

## Advantages
- Zero session DB lookups per request; horizontally scalable.
- Clean separation between Authentication (`401`) and Authorization (`403`).

## Disadvantages
- Tokens cannot be individually revoked before expiry without adding a blocklist (acceptable for 24h expiry in this scope).
- Client-side token storage requires strict XSS hygiene (React escaping + Helmet CSP + no `dangerouslySetInnerHTML`).

## Consequences
- `POST /api/v1/auth/register` hardcodes `role = 'USER'`.
- Admin accounts are seeded/configured on the backend.
