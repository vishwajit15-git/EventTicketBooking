# Development Workflow & Conventions

> **Diagrams:** [Testing Workflow](../architecture/diagrams/testing-workflow.mmd) | [Database Migration Workflow](../architecture/diagrams/db-migration-workflow.mmd)

---

## 1. TDD Workflow (Red-Green-Refactor)

Apply Red-Green-Refactor to business logic, API behavior, and meaningful bug fixes. For configuration, documentation, and purely presentational changes, use appropriate validation and focused tests where necessary.

1. **Red:** Write a failing Vitest test derived from a Phase 0 Acceptance Criterion (`AC-*`) or Edge Case (`EC-*`).
2. **Green:** Write the minimum clean code to make the test pass.
3. **Refactor:** Remove duplication, clarify naming, and verify layer boundaries.
4. **Verify:** Run `npm test`, `npm run lint`, and `npm run typecheck`.

### Test Commands
- Run all tests: `npm test`
- Backend watch mode: `npm run test:watch`
- Backend only: `npm run test:backend`
- Frontend only: `npm run test:frontend`

---

## 2. Linting, Formatting & Type Checking

- **Lint:** `npm run lint` (ESLint v9 strict TypeScript + React Hooks rules)
- **Format:** `npm run format` (Prettier) / `npm run format:check`
- **Typecheck:** `npm run typecheck` (`tsc --noEmit` with strict mode enabled)
- **Production Build:** `npm run build`

---

## 3. Git Commit Conventions

Use **Conventional Commits** with small, focused commits:

- `feat:` — New feature
- `fix:` — Bug fix
- `test:` — Adding or updating tests
- `refactor:` — Code restructuring without behavior change
- `docs:` — Documentation updates
- `chore:` — Tooling, config, dependency updates
- `ci:` — CI/CD workflow changes

For AI-assisted commits, include a truthful Co-authored-by trailer identifying the AI assistant/tool according to the assessment requirements. Preserve the complete, unedited AI conversation histories under prompts/, redacting only permitted sensitive information.
