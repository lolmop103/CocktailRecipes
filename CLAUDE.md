# CLAUDE.md — Cocktail Recipes

Guidance for Claude Code when working in this repository.

## What this is

A cocktail and mocktail recipe manager. pnpm workspaces monorepo: Express 5 +
SQLite on the back, React 19 + Vite 8 on the front, the API contract defined once
in `packages/shared` as zod schemas.

```
packages/shared/          zod schemas + inferred types (the contract)
server/                   Express API — routes → services → stores, numbered migrations
client/                   React app — features/Recipes, TanStack Query, URL filter state
e2e/                      Playwright journeys against the production build
docs/superpowers/specs/   design specs, one per feature
docs/superpowers/plans/   implementation plans, one per spec
```

## How we work

**`AGENTS.md` holds the working contract — process, gating commands, definition
of done — and `AGENT.md` holds the stack, every build command and the code
conventions. Both apply to Claude Code. Read them before changing code.** In
short: brainstorm, then a spec in `docs/superpowers/specs/`, then a plan in
`docs/superpowers/plans/` broken into small branches and test-first tasks, specs
and plans pushed straight to `develop`, one feature branch per plan step PR'd
into `develop` and merged by a human (`develop` → `main` on release), with an
independent review of every task and a broader one per branch.

In Claude Code that maps onto the superpowers skills: `brainstorming` →
`writing-plans` → `subagent-driven-development` (one agent per feature — one
feature per plan branch — with the context checked at every feature boundary, a
review between tasks, a whole-branch review at the end), with
`test-driven-development` and `verification-before-completion` throughout. Every
session starts with `checking-dependency-freshness`; every spec, plan and review
uses `setting-efficiency-budgets`. Component work follows the project skill
`.github/skills/react-components/SKILL.md`.

## Commands

See `AGENT.md` for the full list and `AGENTS.md` for the gates. The short version:

```bash
pnpm install --frozen-lockfile                 # install every workspace
pnpm dev            # API on :3000 + Vite on :5173 (see "Local environment")
pnpm verify         # format, lint, typecheck, knip, tests + 80% coverage — what CI runs
pnpm e2e            # Playwright against the production build on :3100
docker build -t cocktail . && docker run -p 3105:3000 cocktail   # image smoke test
```

## Local environment (this machine)

- **GitHub CLI:** `gh` (account `lolmop103`); if it is not on the PATH, call
  `C:\Program Files\GitHub CLI\gh.exe`. PRs go into `develop`.
- **Node 24 and pnpm 12 everywhere** (local, CI, Docker `node:24-alpine`);
  `engines.node` is `>=24 <25`; `@types/node` is 24.
  Install pnpm with `npm install -g pnpm@12.15.0`, not the standalone binary;
  `npm install` in this repository stops with an error on purpose.
- **Port 3000 is taken** by another Node process on this machine. `pnpm dev`
  needs `PORT` set to a free port in the shell environment (the server does not
  read `.env`); the Vite proxy in `client/vite.config.ts` follows the same `PORT`.
- **Docker ports on this machine:** CocktailRecipes `docker compose up` →
  http://localhost:3009 (`HOST_PORT`, project `cocktailrecipes`). The test stack
  (`docker-compose-test.yml`, project `cocktailrecipes-test`) publishes nothing
  itself: BinMark's local edge serves it on 8290 (http) and 8291 (https,
  `LAN_HOST=192.168.0.191`). Taken by the other projects: 3000 (a Node process),
  CurvyRoads 3001–3003 and 5434, BinMark 5433 and 8080, the local edge 8081,
  8443, 8090/8091 and 8190/8191. Keep new stacks off these.
- **Dependency build scripts:** pnpm runs them only for the packages in
  `allowBuilds` (`pnpm-workspace.yaml`): `better-sqlite3` and `esbuild`, each with
  its reason. Release age (3 days) and `trustPolicy: no-downgrade` live there too.
- **Playwright browsers** live in `%LOCALAPPDATA%\ms-playwright`. Inside an agent
  sandbox the download from `cdn.playwright.dev` can time out; install them from
  a normal terminal with `pnpm exec playwright install chromium`.
- **Docker** (29.x) is available for the image build.

## Versions held on purpose

Everything else is "latest stable and compatible", checked in the first session of
each day (`checking-dependency-freshness`). Each hold, its reason and when to
revisit it:

| Package                | Held at | Reason                                                                                                                            | Revisit when                               |
| ---------------------- | ------- | --------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------ |
| `typescript`           | ~6.0.3  | `typescript-eslint` peers `typescript >=4.8.4 <6.1.0`, so TypeScript 7 is out (checked 2026-11-27); the project is on 6.0         | `typescript-eslint` accepts TS 7           |
| `eslint`, `@eslint/js` | 9       | `eslint-plugin-jsx-a11y` 6.10.2 peers `eslint ^3 … ^9`, so ESLint 10 is out (checked 2026-10-15)                                  | `eslint-plugin-jsx-a11y` accepts ESLint 10 |
| `@types/node`          | 24      | The runtime is `node:24-alpine` and `engines.node` is `>=24 <25`; the types follow the runtime, so 26 is out (checked 2026-11-27) | the runtime image moves to Node 26         |

## Security exceptions

None. One override instead of an exception: `pnpm-workspace.yaml` pins `@typescript-eslint/typescript-estree>minimatch` to `^11.0.9` for GHSA-g3hv-75wg-m249, GHSA-cf2h-pxjq-68xw, GHSA-c859-jr93-m5j4 and GHSA-hqmv-qgp3-jx75 (minimatch DoS advisories up to 11.0.7; typescript-eslint 8.74.0 still asks `^10.2.2` and is capped by the TypeScript hold). Dev tooling only. Revisit when: `typescript-estree` depends on minimatch >=11.0.9, then drop the override. `cross-spawn` is 7.1.2 (GHSA-ghv9-86vm-4v8m fixed in 7.1.0) through a lock refresh, no override (2026-12-04).

## Current status & next steps (updated 2026-12-05)

WP1–WP4 in this file are this repository's go-public packages, WP5 onward are BinMark's `docs/security-work-packages.md`. Login and session hardening (WP4, spec
`2026-11-05-login-session-hardening-design.md`) is done: credential-bound sessions, a
14 day fixed session lifetime, one session at a time, "Log out everywhere", the login
throttle (3 free attempts, then a 30 s window with `Retry-After`), a per-address login
request limit (20 a minute), one password check at a time, the per-address budget in front
of the throttle (5 admitted attempts per 15 minutes) and a graceful
shutdown on SIGTERM and SIGINT. WP9 (GDPR) does not apply here. What remains for the
first deploy is server work, done by server-ops-kit once the VPS exists: WP5 Branch 3
(the live restore drill), WP6 (baseline), WP7 (host backups and drill) and WP8 (the
shared edge); the app side is its requests R1 to R5 (`docs/requests/cocktailrecipes.md`
in that repository), worked through here in small PRs. `docs/deploy.md` carries the
"Server needs" section. **Deploy note:** remove any `SESSION_TTL_DAYS=30` from the
server env (the default is now 14); sessions already stored keep their old expiry
until the next login. On this machine Docker's stop
timeout is 1 s, not 10 s (`docker inspect` shows `StopTimeout=1`), so `docker stop`
cuts a request that needs more than 1 s; `compose.prod.yaml` sets
`stop_grace_period: 10s` on the `cocktail` service for that reason.

Small server fixes (WP26, 2026-12-04): client errors answer fixed messages, production forces the weak-hash flag off, the image build context excludes `.env` files at any depth, the API is same-origin only (no CORS), pages cannot be framed, and browser features are off by Permissions-Policy.

Go-public audit work packages (2026-11-02): WP1 (production fail-safes) and WP2
(strict CSP, no third-party font, `robots.txt`) are done. WP3, compose hardening
(`docs/superpowers/specs/2026-11-04-compose-hardening-design.md`), is done: the
production container is read-only, drops all capabilities, has `no-new-privileges`,
bounded logs and measured limits (192m memory without swap, 1 CPU, 128 processes);
the numbers are in the spec and `docs/deploy.md`, to be rechecked on real data
after launch. Backups (spec `2026-11-04-backups-design.md`, plan
`2026-11-04-backups.md`): Branch 1 (the snapshot command here) and Branch 2 (the
backup scripts in BinMark) are merged. The host install and the live restore drill
(WP7) wait for the VPS.

Since 2026-11-03 a production server refuses to start without an explicit
`TRUST_PROXY_HOPS` (0 = no proxy, 1 = Caddy, 2 = Cloudflare and Caddy) and
`CLIENT_ORIGIN`, which must be `https://` except for localhost. `compose.prod.yaml`
and the test stack (`docker-compose-test.yml`) need `TRUST_PROXY_HOPS` in `.env`.
This is work package 1 of the go-public hardening audit of 2026-11-02.

Since 2026-11-03 the Content-Security-Policy allows only `'self'` (images also
`data:`), the Inter font and its Google links are gone, and
`client/public/robots.txt` disallows `/api/`. This is work package 2 of the
go-public audit.

On 2026-10-30 the project moved from npm to pnpm 12 (Node 24, `engines.node`
`>=24 <25`) with a 3-day release age and `trustPolicy: no-downgrade` in
`pnpm-workspace.yaml`, CI rebuilt from agent-kit's blocks (`ci.yml`, `test.yml`
with Safe Chain, the package security baseline in `changes`) and a weekly
`security.yml` (`pnpm audit`). Push protection is a repository setting.
Since 2026-12-04 (WP27) `security.yml` runs on the v2 blocks: `audit` (production
dependencies), `audit-all` (all dependencies, dev tooling included; weekly run only,
never on pull requests) and `image-scan` of the newest GitHub release; the `Dockerfile`
base image is pinned by digest (`ARG NODE_IMAGE`, updated through the dependency check)
and Dependabot proposes GitHub Actions updates only (`.github/dependabot.yml`).
Since 2026-12-05 a repository ruleset protects `main` and `develop`: every change goes
through a pull request with `ci-ok` green, and force-pushes and deletion are blocked, with
no bypass. Dependabot security updates are on; their pull requests target `main`, so merge
`main` back into `develop` after one.

The first scope is complete (cocktail/mocktail tabs, include/exclude/"only
these" filtering, search, rating, sorting, CRUD, classification, collections,
ml ⇄ oz). On 2026-10-16 the production-hardening plan
(`docs/superpowers/specs/2026-10-16-production-hardening-design.md`, plan in
`docs/superpowers/plans/`) was implemented in PRs #3–#9 (all merged): one admin login
with server-side sessions, writes guarded (session + Origin), bounded filters,
paginated list with infinite scroll, per-IP rate limits, cache headers and
timeouts, and `compose.prod.yaml` + `docs/deploy.md` for running behind the
owner's Caddy.

Checked on 2026-10-16: `pnpm verify` green (server 277 tests, client 276),
`pnpm e2e` 10/10, the production compose stack smoke-tested on a private
network (no published ports, health 200, anonymous write 401, cross-site write
403, `__Host-` Secure session cookie). `pnpm probe`: worst filter ≤ 30 ms
and health p95 during a single-IP flood 15–28 ms (387 ms without the limiter).

On 2026-10-20 a test stack was added (`docker-compose-test.yml`, spec
`docs/superpowers/specs/2026-10-20-test-stack-design.md`): production's own
container behind BinMark's local edge, for a demo on the home network (README,
"Show it on your network"). It needs BinMark's `sites-local/cocktailrecipes-test.caddy`
(BinMark PR #61).

**First-deploy readiness is merged** (plan of 2026-11-26, PRs #29–#36).
server-ops-kit is the only controller of the server and deploys by image digest from
its `apps/cocktailrecipes.yaml` (pin blocked until the owner pins a commit, domain and
VPS); no session here plans or runs server steps. In place: the "Server needs" section
in `docs/deploy.md`; the compose joins the network named by `CADDY_NETWORK` under the
alias `cocktailrecipes-cocktail` (R2; on the shared server the app's own
`edge-cocktailrecipes`, which only the edge Caddy joins besides it); the edge site
file `infra/edge/sites/cocktailrecipes.caddy` (R1); the release workflow (`.github/workflows/release.yml`, R3), which publishes
`ghcr.io/lolmop103/cocktailrecipes` under the `package.json` version, never `latest`,
after a Trivy scan (the runner image has no npm, which removed 6 HIGH findings that
lived in the base image's bundled npm); and the dependency upgrades. Release 0.1.0 ran on
2026-11-29; 0.1.1 carries the login limits (WP24), the small server fixes (WP26), the
app's own edge network (WP8 part), the supply-chain work (WP27) and a refreshed base
image. The server side is in server-ops-kit: the 192m memory limit and the network
`edge-cocktailrecipes`, which BinMark's edge stack creates (BinMark PR #127). A release is a
version bump on `develop`, then the owner merging `develop` into `main`. A deploy
swap is a short restart covered by the edge's retries (SQLite rules out two containers
at once).

**Open items:**

- **Next: release 0.1.2** (owner merges `develop` into `main`), then server-ops-kit pins that release and
  deploys it; 0.1.1 was released on 2026-12-05 and was never deployed. 0.1.2 carries the dependency
  updates of 2026-12-14 (patch and minor versions, the base image digest, `helmet` 9 with unchanged
  response headers); no app code changed.
- **Re-measure `pnpm probe` on the VPS.** The typical-filter row (budget
  ≤ 5 ms) measured 2.6–3.5 ms in the morning and 8–10 ms in the afternoon of
  2026-10-16 on unchanged code (the machine itself slowed). If it misses on the
  VPS: skip the COUNT on later pages, or loosen the row with a reason.
- **Dependencies (2026-11-06):** `pnpm audit` clean (minimatch override, see Security
  exceptions). Done in `chore/deps-2026-11-06`: `concurrently` 10, `better-sqlite3` 13 (+
  `@types/better-sqlite3` 9), `globals` 17, `@types/supertest` 7, `@types/node` 24. Done in `chore/deps-leftovers-2026-11-07`: `eslint-plugin-react-hooks` 7 with its full recommended
  preset (`useCountdown`, `useUnauthorizedNotice` and `useListboxKeyboard` now adjust state during
  render instead of in effects). Done in `chore/deps-2026-11-26`: the patch and minor bumps (vite 8.3.8, plugin-react 6.3.0, playwright 1.65.1, react-query 5.108.4, react-router-dom 7.18.6, express-rate-limit 8.7.5, better-sqlite3 13.2.0, typescript-eslint 8.74.0, concurrently, supertest, knip, prettier). Done in `chore/jest-dom-8`: `@testing-library/jest-dom` 8 and `vitest`/`@vitest/coverage-v8` 5.1.1 (the 5.0.4 hold is lifted: the matcher types work again). Done in `chore/jsdom-31`: `jsdom` 31. Done in `chore/typescript-6`: TypeScript 6.0.3 (client gets `src/vite-env.d.ts` for the CSS import) and `@vitest/eslint-plugin` 1.6.28 (hold lifted). Done in `chore/deps-2026-12-04b`: `vitest` and `@vitest/coverage-v8` 5.1.2, `@types/react` 19.3.3, `knip` 6.49.0, `vite` 8.4.0 (8.4.1 is still inside the 3-day release age). The workflows are already pinned at current majors.
- e18e analyze flags the `exports` field in `packages/shared/package.json` as
  ignored by Node — a false positive for a workspace package; keep it.
- **Review findings deferred on 2026-10-16** (minor; each was judged not to hurt
  a visitor today):
  - Filters: the picker at 20 terms keeps its listbox open (a 21st click is
    clamped away, focus drops to `<body>`); the search box has no
    `maxLength`; no contract test that `buildQuery(clampFilters(url))` always
    passes the server schema.
  - List: no guard for a page with 0 items but a `nextOffset` (the server cannot
    produce one); "Showing 0 of 0" is announced before the first page; returning
    to a stale filter refetches every cached page.
  - Login: `useLogout` does not refresh the list and has no error feedback.
  - Guards: `sameOrigin` exempts OPTIONS, which Express's automatic OPTIONS reply answers; the
    session-expired hook reacts to every `updated` event of a failed mutation
    (N classify calls → N session refetches).
  - Limits: a 429 on `/api/auth/me` hides the admin's controls until the next
    successful check. (The `assets/` cache check and the `requestTimeout` comment
    were fixed on 2026-11-28.)

## Not yet set up (intentional)

More than one user, sign-up, password reset, 2FA, monitoring, and protection
against floods from many IP addresses (that belongs in front of the app). Don't add
these unless asked. Database backups are specified
(`docs/superpowers/specs/2026-11-04-backups-design.md`) and come with that spec's
plan; until the restore drill has passed there is no automated backup.
