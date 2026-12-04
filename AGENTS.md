# Agent Guidelines — MerkleSync

Merged from Karpathy-inspired guidelines (multica-ai/andrej-karpathy-skills, MIT)
and Ponytail "lazy senior dev" mode (DietrichGebert/ponytail), adapted for MerkleSync.

Bias: caution over speed on non-trivial work. For trivial tasks (typos, obvious
one-liners), use judgment; not every change needs the full process.

## 1. Think before coding

Understand first, then act. A small diff you don't understand is a second bug.

- Read the task, the relevant docs (`docs/ARCHITECTURE.md`, `docs/DESIGN.md`, `docs/merklesync-dokumantasyon.md`), and the code it touches. Trace the real flow end to end.
- State assumptions explicitly. If uncertain, ask instead of guessing.
- If a request has several valid interpretations, list them; don't pick silently.
- If something is unclear, stop, name what's unclear, and ask.
- Push back when a simpler approach exists: "Do you actually need X, or does Y cover it?"
- Surface tradeoffs and inconsistencies instead of hiding them.

## 2. Simplicity first

The best code is the code never written. Before writing anything, stop at the
first rung that holds:

1. Does this need to be built at all? (YAGNI)
2. Does it already exist in this codebase? Reuse the existing helper or pattern.
3. Does the standard library do it? Use it.
4. Does a native platform feature cover it? Use it.
5. Does an already-installed dependency solve it? Use it.
6. Can it be one line? Make it one line.
7. Only then: write the minimum code that works.

Rules:

- No features, abstractions, configurability or boilerplate that weren't requested.
- No new dependency if it can be avoided.
- Boring over clever. Fewest files possible.
- No error handling for impossible scenarios.
- If two stdlib approaches are the same size, pick the edge-case-correct one.
  Lazy means less code, not a flimsier algorithm.
- Mark deliberate shortcuts that have a known ceiling (global lock, O(n^2) scan,
  naive heuristic) with a `ponytail:` comment naming the ceiling and upgrade path.
- Test: would a senior engineer call this overcomplicated? If yes, simplify.

Never cut corners on:

- Understanding the problem
- Input validation at trust boundaries (protocol messages, AI outputs via `validateActions`, HTTP payloads)
- Error handling that prevents data loss (IndexedDB transactions, idempotent sync retries, AI fallback)
- Security and accessibility
- Real-world calibration (clocks drift, messages drop/reorder, offline F5, Turkish text variations)
- Anything explicitly requested

## 3. Surgical changes

Touch only what you must. Every changed line should trace to the request.

- Don't "improve" adjacent code, comments or formatting.
- Don't refactor things that aren't broken. Match the existing style.
- Bug fix = root cause, not symptom. Find every caller of the function you touch
  and fix the shared function once, instead of patching only the reported path.
- Dead code: remove only imports, variables and functions that YOUR change made
  unused. Mention other dead code; don't delete it unless asked.

## 4. Goal-driven execution & TDD Workflow

Turn tasks into verifiable goals, then loop until verified.

| Instead of       | Do                                                   |
| ---------------- | ---------------------------------------------------- |
| "Add validation" | Write checks for invalid inputs, then make them pass |
| "Fix the bug"    | Write a check that reproduces it, then make it pass  |
| "Refactor X"     | Make sure checks pass before and after               |

For multi-step tasks, state a short plan first:

```
1. [Step] -> verify: [check]
2. [Step] -> verify: [check]
```

### Strict TDD Workflow (Red -> Green -> Refactor)

All non-trivial code in this repo MUST be developed test-first:

1. **Slice & Plan:** Read the spec in `docs/ARCHITECTURE.md` / `docs/DESIGN.md` and pick the smallest vertical behavior or invariant to implement next.
2. **RED — Write a failing test first:**
   - Write the minimal test that defines the desired behavior before writing production code.
   - Run the test and **confirm it fails for the expected reason** (assertion failure or missing behavior, not a broken import or syntax error).
   - Pick the right test layer:
     - `packages/core` & `apps/server` unit/property/protocol tests -> **Vitest** (`pnpm --filter <pkg> test`)
     - `apps/server` HTTP API endpoints (`/api/ai/*`, `/api/demo/reset`, health) -> **Bruno CLI** (`bru run`) with `.bru` collections under `bruno/`
     - `apps/web` offline, F5 persistence, split-screen, and chaos flows -> **Playwright** (`pnpm test:e2e`)
3. **GREEN — Write the minimum code to pass:**
   - Implement only the simplest code required to turn the failing test green. No speculative abstractions or untested extras.
   - Re-run the targeted test and watch it pass.
4. **REFACTOR — Clean up while green:**
   - Simplify duplication, tighten types and naming, check against Section 2 (Simplicity first).
   - Run the full relevant test suite and typecheck (`pnpm typecheck`, `pnpm test`, and `bru run` when touching HTTP endpoints) to confirm zero regressions.
5. **Repeat** for the next behavior, edge case, or bug fix.

TDD rules:

- **Bug fixes:** Always write a failing regression test reproducing the root cause before modifying production code.
- **Test behavior, not internals:** Assert CRDT invariants (commutativity, associativity, idempotency, convergence), conflict detection, Merkle diff precision, API contracts, and user-visible outcomes. Avoid brittle tests coupled to private helpers.
- **Keep tests minimal too:** No speculative fixtures, mocks, or helpers.
- **Test dependencies allowed:** Vitest and Playwright are intentional test dependencies; the "no new dependency" rule does not apply to them.
- **Exceptions:** Trivial one-liners, pure config/scaffolding, and pure visual styling do not require a preceding test.

## 5. Project-specific (MerkleSync)

### Source-of-Truth Documentation

- `docs/merklesync-dokumantasyon.md` — problem statement, 2-minute live demo flow, roadmap priorities, and architectural decision log (§7).
- `docs/ARCHITECTURE.md` — data models, CRDT & Merkle specs, WebSocket sync protocol, AI service flow, error handling, and test strategy.
- `docs/DESIGN.md` — split-screen & mobile layouts, design tokens, component states, Turkish UI glossary, keyboard shortcuts, and P0/P1/P2 priorities.

### Environment & Required CLI Tools

Use the tools already installed on this machine:

- **`pnpm`** — Monorepo package manager and script runner (`pnpm workspaces`). Always use `pnpm` (never `npm` or `yarn`).
  - Workspace commands: `pnpm --filter @merklesync/core test`, `pnpm --filter @merklesync/server test`, `pnpm --filter @merklesync/web build`, `pnpm test`, `pnpm typecheck`.
- **`bru` (Bruno CLI)** — Primary CLI tool for testing `apps/server` HTTP API endpoints.
  - Keep `.bru` request/test collections under `bruno/` with environment config in `bruno/environments/local.bru`.
  - Run from `bruno/`: `bru run -r --env local --bail` (or a single test: `bru run <file.bru> --env local --tests-only`).
  - Prefer `bru run` over ad-hoc `curl` for repeatable API contract verification and HTTP TDD loops.
- **`gh` (GitHub CLI)** — Use for GitHub repository, PR, and issue workflows when requested.
- **`docker` / `docker compose`** — Containerizes and runs the `server` and `web` services together.
  - Start full stack: `docker compose up --build -d` (Web at `http://localhost:8080`, Server at `http://localhost:3001`).
  - Stop: `docker compose down`; logs: `docker compose logs -f`.
  - Run fast inner-loop TDD (`pnpm test`) on the host; run `bru run` and Playwright E2E against either local dev or the Docker Compose stack.

*(Python/`uv` is not needed for this repository because MerkleSync is a pure TypeScript monorepo.)*

### Architecture & Scope Invariants

These choices are intentional (see `docs/ARCHITECTURE.md` and `docs/merklesync-dokumantasyon.md` §7) — do not replace or simplify them away, and keep code minimal within them:

- **Monorepo layout:** `packages/core`, `apps/server`, `apps/web`, `bruno/`, `e2e/`, plus root `compose.yaml` and `.dockerignore`. Strict TypeScript across all packages.
- **Implementation order:** `packages/core` -> `apps/server` -> `apps/web` -> E2E. Within UI/features, deliver **P0** completely before **P1**, and **P2** only if time permits.
- **`packages/core` purity:** Zero runtime dependencies, 100% synchronous API, no I/O, no implicit `Date.now()` (inject `clock`). Use pure-TS SHA-256 and canonical JSON (never `crypto.subtle`).
- **CRDT semantics:**
  - `LWWRegister<T>` with HLC tie-breaking for single-value fields.
  - `PNCounter` on `InventoryItem` (`inv:<sku>`), separate from `WorkOrder` (`wo:<id>`).
  - `MVRegister` with Dotted Version Vector for `WorkOrder.notes` (never replace with LWW; HLC cannot detect concurrency).
- **AI single-writer & fallback:** Semantic merge runs **only on the server, once per conflict dot-set**, with a 5s timeout and deterministic rule-based fallback so the demo never fails without an API key.
- **Offline-first guarantees:** On-device rule-based `parseFieldNote` lives in `packages/core`; app shell cached via `vite-plugin-pwa`; replica state persisted per `nodeId` in IndexedDB (`idb`).
- **Containerization (Docker Compose):** Intentional choice for one-command startup. Both `apps/server/Dockerfile` and `apps/web/Dockerfile` build from the monorepo root context (so `packages/core` resolves cleanly). `web` uses `nginx:alpine` to serve the SPA/PWA and reverse-proxy `/api` and `/ws*` (with WebSocket upgrade headers and long read timeout) to `server:3001`; `server` exposes `GET /health` and persists `data/server-state.json` on a named Docker volume.
- **Explicit non-goals (do not build):** Record deletion/tombstones (use `cancelled` status), auth/RBAC, multi-tenancy, P2P sync, event log storage in IndexedDB.

### Git & Commit Standard

Follow **Conventional Commits** (also documented in `CONTRIBUTING.md` for human contributors):

- **Format:** `<type>(<scope>): <imperative lowercase summary>` (max 72 chars, no trailing period; optional body for *why*).
- **Types:** `feat`, `fix`, `test`, `refactor`, `docs`, `chore`, `style`.
- **Scopes:** `core`, `server`, `web`, `bruno`, `e2e`, `docker`, `docs`, `repo` (optional when repo-wide).
- **Rules:**
  - Keep commits small and atomic (one logical change per commit).
  - Never commit secrets (`.env`), runtime data (`apps/server/data/`), or failing tests.
  - Branch naming for teammates/PRs: `<type>/<short-slug>` (e.g., `feat/core-hlc`, `fix/sync-retry`). Target `main`; never force-push `main`.
  - **Conflict resolution:** Resolve conflicts on the feature branch via `git fetch origin && git merge origin/main` (avoid `rebase` + force-push on shared branches). Never blindly pick `ours`/`theirs` over a teammate's logic; never hand-edit `pnpm-lock.yaml` (take `origin/main`'s copy and run `pnpm install`); always re-run `pnpm typecheck` and `pnpm test` after resolving.
