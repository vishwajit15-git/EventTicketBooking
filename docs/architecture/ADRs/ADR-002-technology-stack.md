# ADR-002: Technology Stack Selection

- **Status:** Accepted
- **Date:** 2026-12-11

## Context
The assessment mandates React, HTML5, CSS3, and Tailwind CSS on the frontend, and allows Node.js (Express/NestJS), Python (Django/FastAPI), or Ruby on Rails on the backend, with persistent database storage.

## Problem
Select a cohesive, maintainable, TDD-friendly stack that supports strong typing, ACID transactions, row-level locking, and clean API documentation without unnecessary framework complexity.

## Options Considered
- **Frontend:** React + TypeScript + Vite + Tailwind CSS (vs. plain JS CRA/Webpack).
- **Backend:** Node.js + TypeScript + Express (vs. NestJS, FastAPI, Django).
- **Database & ORM:** PostgreSQL + Prisma (vs. SQLite, MongoDB, TypeORM).
- **Validation & Security:** Zod, `jsonwebtoken`, `argon2` (Argon2id), `helmet`, `cors`, `express-rate-limit`.
- **Testing & Docs:** Vitest + Supertest + React Testing Library + OpenAPI (Swagger).

## Decision
Adopt **React + TypeScript + Vite + Tailwind CSS** on the frontend, **Node.js + TypeScript + Express** on the backend, **PostgreSQL + Prisma** for persistence, **Zod + Argon2id + JWT** for validation/auth, and **Vitest + Supertest + OpenAPI** for testing and API docs.

## Reasons
- **End-to-End TypeScript:** Eliminates impedance mismatch between frontend, API contracts, and backend domain logic.
- **Express over NestJS:** Express is minimal, explicit, and avoids heavy decorator/DI-container magic while still supporting clean modular structure.
- **PostgreSQL over SQLite/MongoDB:** PostgreSQL provides production-grade ACID transactions, `SELECT ... FOR UPDATE` row locking, and `CHECK (available_seats >= 0)` constraints.
- **Prisma:** Type-safe queries, declarative schema migrations, and `$transaction` support (with `$queryRaw` available for `SELECT ... FOR UPDATE`).
- **Vitest + Supertest:** Fast unified test runner across backend unit/integration and frontend component tests.

## Advantages
- High developer velocity, strong type safety, and first-class concurrency primitives in PostgreSQL.
- Lightweight, industry-standard libraries with minimal lock-in.

## Disadvantages
- Express requires explicit wiring of middleware and error handling (mitigated by a clean app factory and central error handler).
- Prisma requires raw SQL (`$queryRaw`) for explicit `FOR UPDATE` row locks.

## Consequences
- Phase 2 will define Prisma migrations and PostgreSQL constraints.
- Local/CI testing will run against a real PostgreSQL test database for integration and concurrency tests.
