# Development Environment Setup

> **Diagram:** [Development Environment](../architecture/diagrams/dev-environment.mmd) | [Application Startup](../architecture/diagrams/app-startup-flow.mmd)

---

## 1. Prerequisites

- **Node.js:** v22+ (verified on v24.13.1) and **npm** v10+
- **PostgreSQL:** v15+ running locally (or via Docker)
- **Git:** v2.40+

---

## 2. Installation

From the repository root:

```bash
npm install
```

This installs dependencies for the root tooling (`eslint`, `prettier`, `typescript`, `concurrently`) as well as the `backend` and `frontend` npm workspaces.

---

## 3. Environment Configuration

1. Create the backend environment file:
   ```bash
   cp backend/.env.example backend/.env
   ```
   On Windows PowerShell:
   ```powershell
   Copy-Item backend/.env.example backend/.env
   ```

2. Update `DATABASE_URL` with your local PostgreSQL credentials and database name:
   ```env
   DATABASE_URL=postgresql://postgres:your_password@localhost:5432/event_booking_dev?schema=public
   ```

3. Set `JWT_SECRET` to a cryptographically random string of at least 32 characters.

4. Configure `CORS_ORIGIN` to match the frontend development origin.

5. Never commit `.env` files or real credentials. The backend environment file is excluded through `.gitignore`.

The backend validates environment variables using Zod during startup and exits with a clear error if configuration is invalid.

For frontend environment variables, create `frontend/.env` when needed. Vite exposes only variables prefixed with `VITE_` to browser code. Never put secrets in frontend environment variables.
---

## 4. Database Setup & Migrations


1. Ensure PostgreSQL is running and the target database (e.g., `event_booking_dev`) exists.
2. Generate Prisma Client:
   ```bash
   npm run db:generate
   ```
3. Apply migrations:
   ```bash
   npm run db:migrate
   ```
   *(For CI/production, use `npm run db:migrate:deploy`.)*

See [Database Migration Workflow](../architecture/diagrams/db-migration-workflow.mmd).

---

## 5. Running the Application

- **Both Backend & Frontend:**
  ```bash
  npm run dev
  ```
- **Backend only (`http://localhost:3000`):**
  ```bash
  npm run dev:backend
  ```
- **Frontend only (`http://localhost:5173`):**
  ```bash
  npm run dev:frontend
  ```
- **Health Check:** `GET http://localhost:3000/api/v1/health` returns `200 OK` (`{ "status": "ok", "db": "connected" }`) when PostgreSQL is reachable, or `503 Service Unavailable` otherwise.

## 6.SQL Commands

```sql
-- Create a database for development
CREATE DATABASE event_booking_dev;

```