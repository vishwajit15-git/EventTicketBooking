# Event Ticket Booking System — Incubyte Assessment

A full-stack Event Ticket Booking System built with **React, TypeScript, Tailwind CSS, Node.js, Express, PostgreSQL, and Prisma**, following a Modular Monolith architecture and Test-Driven Development (TDD).

---

## Project Status

- **Phase 0:** Requirements & Product Discovery — Completed (`docs/`)
- **Phase 1:** System Design & Architecture — Completed (`docs/architecture/`)
- **Phase 2:** Database Design — Completed (`docs/architecture/DATABASE_*.md`)
- **Phase 3:** Development Environment & Git Setup — In Progress

---

## Repository Structure

```text
EventTicketBooking/
├── backend/                 # Express + TypeScript + Prisma REST API
│   ├── prisma/              # Prisma schema and database migrations
│   ├── src/
│   │   ├── config/          # Zod-validated environment configuration
│   │   ├── shared/          # Cross-cutting DB client and error handling
│   │   ├── app.ts           # Express app factory
│   │   └── server.ts        # Application entrypoint
│   └── tests/               # Vitest + Supertest tests
|   └── .env.example
├── frontend/                # React + TypeScript + Vite + Tailwind CSS SPA
│   ├── src/                 # UI components and pages
│   └── tests/               # Vitest + React Testing Library tests
|   └── .env.example
├── docs/                    # Phase 0–3 specifications, ADRs, and Mermaid diagrams
├── prompts/                 # Complete exported AI conversation histories
├── eslint.config.mjs        # Shared ESLint v9 flat config
├── tsconfig.base.json       # Shared strict TypeScript compiler options
└── package.json             # npm workspaces root scripts
```

---

## Quick Start

See [Development Setup](docs/development/SETUP.md) for prerequisites,
environment variables, and PostgreSQL setup.

See [Development Workflow](docs/development/DEVELOPMENT_WORKFLOW.md)
for TDD, linting, formatting, and Git conventions.

### Common Commands

| Command               | Purpose                                                              |
| :-------------------- | :------------------------------------------------------------------- |
| `npm install`         | Install all root, backend, and frontend dependencies                 |
| `npm run dev`         | Start backend API (`:3000`) and frontend Vite (`:5173`) concurrently |
| `npm test`            | Run backend and frontend Vitest suites                               |
| `npm run lint`        | Run ESLint across all TypeScript/React files                         |
| `npm run format`      | Format code with Prettier                                            |
| `npm run typecheck`   | Run strict TypeScript type checking (`tsc --noEmit`)                 |
| `npm run build`       | Build backend (`dist/`) and frontend (`dist/`) for production        |
| `npm run db:generate` | Generate Prisma Client                                               |
| `npm run db:migrate`  | Create and apply a development database migration                    |

---

## My AI Usage

AI tools used during this project are documented with complete exported chat histories in the `prompts/` directory (organized by tool, e.g., `prompts/antigravity/`). AI-assisted Git commits include truthful `Co-authored-by` trailers.
