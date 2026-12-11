# ADR-003: REST API Design Conventions

- **Status:** Accepted
- **Date:** 2026-12-11

## Context
The frontend React SPA and external/automated API tests communicate with the backend over HTTP/JSON.

## Problem
Without consistent URL, status code, pagination, and error formatting conventions, frontend error handling and API tests become brittle and inconsistent.

## Options Considered
1. **Versioned REST (`/api/v1/...`) with standardized JSON envelope, pagination metadata, and structured error format.**
2. **Unversioned endpoints returning raw arrays and ad-hoc error strings.**

## Decision
Adopt **versioned REST (`/api/v1/...`)**, standardized error responses (`{ error: { code, message, details?, requestId? } }`), and paginated list responses (`{ data, meta: { page, limit, total, totalPages } }`) on collection endpoints (`GET /api/v1/events`, `GET /api/v1/bookings/my`).

## Reasons
- Consistent error structure allows a single frontend API client and central backend error middleware to handle validation, auth, and conflict errors uniformly.
- Optional `page` (default `1`) and `limit` (default `20`, max `100`) prevents unbounded list payloads while remaining simple.

## Advantages
- Predictable HTTP status codes (`200`, `201`, `204`, `400`, `401`, `403`, `404`, `409`, `429`, `500`, `503`).
- Easy to document in OpenAPI and assert in Supertest.

## Disadvantages
- Slightly more wrapper structure on list responses (`data` + `meta`) than a bare array.

## Consequences
- All Phase 1 API contracts and Phase 3+ implementations must conform to this envelope and status-code mapping.
