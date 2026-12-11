# Error Handling & Observability Specification

> **Phase:** Phase 1 — System Design & Architecture

---

## 1. Error Taxonomy & HTTP Mapping

All operational errors extend a base `AppError(statusCode, code, message, details?)` class mapped by a single Express central error-handling middleware:

| Error Type | HTTP Status | Error `code` Example | Cause |
| :--- | :---: | :--- | :--- |
| `ValidationError` | `400` | `VALIDATION_ERROR` | Zod schema failure, non-integer quantity, inverted date/price range. |
| `UnauthorizedError` | `401` | `UNAUTHORIZED` | Missing/invalid/expired JWT, or invalid login credentials. |
| `ForbiddenError` | `403` | `FORBIDDEN` | Non-admin accessing `/admin/*`, or non-owner accessing/cancelling booking. |
| `NotFoundError` | `404` | `NOT_FOUND` | Event or booking ID does not exist. |
| `ConflictError` | `409` | `INSUFFICIENT_SEATS`, `EVENT_STARTED`, `DUPLICATE_EVENT_CODE`, `EMAIL_EXISTS`, `ALREADY_CANCELLED`, `EVENT_HAS_BOOKINGS` | Business state or uniqueness conflict. |
| `RateLimitError` | `429` | `RATE_LIMIT_EXCEEDED` | Too many requests from client IP. |
| `DatabaseUnavailableError` | `503` | `SERVICE_UNAVAILABLE` | PostgreSQL connection failure / timeout. |
| Unexpected / Unhandled | `500` | `INTERNAL_SERVER_ERROR` | Uncaught bug; logs full stack internally, returns generic message externally. |

---

## 2. Standard Error Response Structure

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Request validation failed.",
    "details": [
      { "field": "quantity", "message": "Expected integer >= 1" }
    ],
    "requestId": "9f8c2a1e-..."
  }
}
```

- **No Stack Traces in Production:** `details` only includes safe field-level validation messages; stack traces and SQL queries are never sent to clients.
- **Database Error Translation:** Persistence-layer unique constraint violations (`P2002` in Prisma) are caught in repositories and translated to `ConflictError` (`409`).

---

## 3. Logging, Request Tracing & Health Checks

- **Request Correlation ID:** Lightweight middleware assigns a UUID `requestId` to every incoming request (reusing `X-Request-Id` if provided, otherwise generating one) and attaches it to logs and error responses.
- **Structured JSON Logging:** Log `{ timestamp, level, requestId, method, path, statusCode, durationMs, userId? }` for requests and structured error objects for `5xx` / operational failures.
- **Strict Redaction:** Never log `password`, `passwordHash`, `Authorization` headers, raw JWTs, or `JWT_SECRET`.
- **Health Check (`GET /api/v1/health`):** Executes a lightweight `SELECT 1` against PostgreSQL. Returns `200 OK` when healthy or `503 Service Unavailable` if the database is unreachable.
