# AGENT.md — Cocktail Project

Stack: Node.js · Express 5 · React 19 · TypeScript 6 · Vite 8 · Vitest 5 · Playwright

---

## Stack

| Layer      | Technology              | Version |
| ---------- | ----------------------- | ------- |
| Runtime    | Node.js                 | 24 LTS  |
| Backend    | Express                 | ^5.2    |
| Frontend   | React                   | ^19     |
| Routing    | React Router            | ^7      |
| Contract   | zod                     | ^4      |
| Bundler    | Vite                    | ^8      |
| Language   | TypeScript              | ^5      |
| Testing    | Vitest                  | ^5      |
| Test UI    | React Testing Library   | ^16     |
| E2E        | Playwright (Chromium)   | ^1.63   |
| Linting    | ESLint + @e18e plugin   | ^9      |
| Formatting | Prettier                | ^3      |
| Database   | SQLite (better-sqlite3) | ^13     |

---

## Build Commands

```bash
# Root (monorepo)
pnpm install                   # install all workspaces
pnpm dev                   # start server + client (concurrent)
pnpm build                 # build all workspaces
pnpm test                  # run all tests
pnpm lint                  # lint all workspaces
pnpm typecheck             # typecheck all workspaces
pnpm format                # prettier --write .
pnpm format:check          # prettier --check . (CI gate)
pnpm knip                  # unused files, exports and dependencies
pnpm test:coverage         # tests + 80% coverage gate
pnpm verify                # format + lint + typecheck + knip + coverage
pnpm e2e                   # Playwright: builds, serves the prod bundle on :3100, drives Chromium
pnpm probe                 # read-path budget probe against the prod build (run pnpm build first)

# Server workspace
cd server
pnpm dev                   # tsx watch mode
pnpm build                 # tsc -p tsconfig.build.json -> dist/
pnpm test                  # vitest
pnpm lint                  # eslint .
pnpm typecheck             # tsc --noEmit

# Client workspace
cd client
pnpm dev                   # vite dev server
pnpm build                 # vite build to dist/
pnpm test                  # vitest
pnpm lint                  # eslint .
pnpm typecheck             # tsc --noEmit
```

---

## Conventions

- **Language**: TypeScript everywhere. `noImplicitAny`, `strict: true`, `noEmit` for type checks.
- **Imports**: absolute via `tsconfig` paths; no relative `../../` beyond 2 levels.
- **Contract**: domain types are defined once, in `@cocktail/shared`, as zod schemas with `z.infer`. Never redeclare a wire type in `server/` or `client/`.
- **Layering**: routes parse and delegate; services hold use cases and throw domain errors; stores own SQL. A route must never touch two stores directly.
- **Schema changes**: add a numbered migration. Never edit a released one, and never rely on `CREATE TABLE IF NOT EXISTS` to alter an existing table.
- **Server state**: TanStack Query, never hand-rolled fetch effects. Invalidate through `queryKeys`.
- **Filter/view state**: the URL, not `useState` — every view must be linkable.
- **Components**: arrow const with a named `interface Props` — `export const Name = ({ … }: Props) => …`. Never a `function` declaration, and never a `function` inside a component body. Class components only where React requires one (error boundaries).
- **One component per file**: a helper used by a single parent still gets its own file. A nested `const Helper = …` above the export cannot be tested or reused without exporting the parent's internals.
- **Logic out of components**: pure state transitions and validation live in a sibling `*Form.ts`; derivations live in `utils/`; cross-component behaviour lives in `hooks/`. Each gets a unit test. Event handlers that close over local state stay in the component — extracting those only threads dependencies through argument lists.
- **Tests**: Vitest + React Testing Library. `Method_Scenario_Expected` naming. AAA structure. No `.only` or `.skip` in committed code — enforced by `vitest/no-disabled-tests` and `vitest/no-focused-tests`, not by review. Every test must assert (`vitest/expect-expect`).
- **End-to-end**: Playwright specs live in `e2e/`, one user journey per file, and run against the production build with a throwaway database (`playwright.config.ts`). Select by role and label, never by CSS class, except for the `.result-count` readout. They are a CI job of their own and do not count toward Vitest coverage.
- **Commits**: Conventional Commits — `type(scope): summary`, e.g. `feat(server):`, `fix(client):`, `test(e2e):`, `docs:`, `chore:`.
- **Formatting**: Prettier + EditorConfig = law. No suppression directives.
- **Linting**: ESLint 0 warnings. `no-console` on in production code. No `any` without `// eslint-disable` + justification.
- **Coverage**: 80% is a gate, not a suggestion — CI runs `test:coverage`, so a drop below it fails the build.
- **Dead code**: `knip` gates CI. An unused export, file or dependency fails the build — delete it or use it, do not leave it lying around.
- **Async**: async/await everywhere. No `.then()` chains. No blocking sync calls in request handlers.
- **Error handling**: Express uses `next(err)` pattern. HTTP errors use `http-errors`. Validation failures go through `lib/validation.ts` so clients get `{ status, message, errors[] }` — never a raw Zod dump.
- **Env vars**: Declared in `server/src/config/env.ts` and validated at startup via `zod`. Read `env`, never `process.env`, outside that module.
- **Security**: Helmet on Express. The API is same-origin only, with no CORS; writes are checked by `sameOrigin(CLIENT_ORIGIN)`. No raw SQL — use parameterized queries if needed.
- **GDPR**: PII annotated with JSDoc `@personalData`. No PII in logs.
- **Logging**: `lib/logger.ts` only. `no-console` is enforced everywhere else.
- **Ids**: allocated through `data/ids.ts`. Never `MAX(id) + 1` — ids must not be reused after a delete.
- **Partial updates**: an absent key means "leave unchanged", an explicit `null` means "clear". Both the API schema and the client payload builders honour this.
- **Accessibility**: every interactive element keeps a visible `:focus-visible` ring; dropdowns support arrow keys, Enter and Escape; modals trap focus and restore it on close.

---

## Prohibited

- `any` type without documented justification
- `console.log` in production code (use logger)
- Hardcoded secrets, credentials, or connection strings
- `npm` of any kind (the repository is pnpm; `devEngines` refuses it), and a dependency change without the updated `pnpm-lock.yaml`
- Merging to main without passing CI
- `TODO` comments in committed code
- Magic numbers / strings — use named constants

---

## Tooling

Project-specific skills live in `.github/skills/<name>/SKILL.md` and are
committed with the code:

- `react-components` — component declaration, file-per-component, and where
  logic belongs relative to a component body.

The wider AOP agent toolkit (protocol, agents, cross-project skills) lives
outside this repository and is not required to build, test or run the project.
Everything needed is in `pnpm verify`.
