# Small Server Fixes (WP26) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fixed client-error answers, no weak admin hash in production, no `.env` in the build context, a same-origin API and stricter headers.

**Architecture:** Three tasks: the error handler; the production settings (compose, startup warning, compose guard, `.dockerignore`); the headers and the removal of CORS in `app.ts`.

**Tech Stack:** Express 5, TypeScript, Vitest, supertest, helmet, Docker Compose, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-04-small-fixes-design.md`

## Global Constraints

- Branch `fix/wp26-small-fixes` (from `develop`). Public repository: commits and the PR name WP26 and the requirements only; never describe what was possible before. Local review notes are never staged.
- No new dependency; `cors` and `@types/cors` are removed.
- Fixed client messages: `Invalid JSON`, `Request too large`, `Unsupported content type`; other client errors without an app message use the status's standard text from `node:http` `STATUS_CODES` (`Bad Request` for 400).
- Logs never hold a request body or any fragment of one.
- Checks before each commit: `pnpm verify`; Task 2 also `bash scripts/check-compose-prod.sh` and `bash scripts/check-compose-prod.test.sh`; Task 3 also `pnpm e2e`.

## Review Focus

- A malformed JSON login body: neither the response nor the warn line holds any fragment of it — test in Task 1.
- The app's own 404 for unknown `/api` paths keeps its message — test in Task 1.
- The owner's test stack extends `compose.prod.yaml` and must still render and pass the guard with the flag forced false — covered by the guard run in Task 2.
- Development without CORS: the client reaches `/api` through Vite's proxy (same origin) — Task 3 checks `client/vite.config.ts` still proxies `/api` and touches nothing there.
- A same-origin write still passes the origin check after CORS is gone — `pnpm e2e` (login, edit) in Task 3.

---

### Task 1: Client errors answer fixed messages

**Files:**

- Modify: `server/src/middleware/errorHandler.ts` (`bodyFor`)
- Test: `server/tests/errorHandler.test.ts`, `server/tests/production.test.ts`

**Interfaces:** none new; `errorHandler` keeps its signature.

Rules in `bodyFor`, after the app's own errors:

- An http-error with a string `type` (body-parser): `entity.parse.failed` → `Invalid JSON`; `entity.too.large` → `Request too large`; `charset.unsupported` and `encoding.unsupported` → `Unsupported content type`; any other type → `STATUS_CODES[status]`.
- An http-error without `type` keeps its message (the app's own `createError`, e.g. the `/api` 404).
- Any other error carrying a numeric `status` or `statusCode` from 400 to 499 → that status with `STATUS_CODES[status]`.
- Everything else is unchanged (500, `Unhandled error`).

- [ ] **Step 1: Write the failing tests** in `errorHandler.test.ts`:
  - `bodyParserJsonError_fixedMessage`: `createError(400, 'Unexpected token p in JSON at position 7: "pass', { type: 'entity.parse.failed' })` → `res.json` called with `{ status: 400, message: 'Invalid JSON' }`; the warn spy's calls, stringified, do not contain `pass`.
  - `bodyParserTooLarge_fixedMessage`: status 413, type `entity.too.large` → `{ status: 413, message: 'Request too large' }`.
  - `bodyParserCharset_fixedMessage`: status 415, type `charset.unsupported`, message `unsupported charset "NOPE"` → `{ status: 415, message: 'Unsupported content type' }`.
  - `clientErrorWithStatus_standardText_noErrorLog`: `Object.assign(new URIError('URI malformed'), { status: 400 })` → `{ status: 400, message: 'Bad Request' }`; `logger.error` not called; one warn line without `stack`.
  - `passesThrough_httpErrors` stays green (an http-error without `type` keeps its message).
- [ ] **Step 2:** In `production.test.ts` add:
  - `malformedPercentEncoding_api_400`: `GET /api/recipes/%E0%A4%A` → 400, body `{ status: 400, message: 'Bad Request' }`, `logger.error` not called.
  - `malformedPercentEncoding_page_noServerError`: `GET /%E0%A4%A` → status below 500, `logger.error` not called.
  - `malformedJsonLogin_fixedMessage_bodyNotLogged`: `POST /api/auth/login`, `Origin` set to the test environment's `CLIENT_ORIGIN`, `Content-Type: application/json`, body `{"username":"a","password":"hunter2-secret` → 400 `Invalid JSON`; the response text and the stringified warn calls do not contain `hunter2`.
  - Extend `answersUnknownApiRoutes_withJson404_notTheShell`: `res.body.message` is `Cannot GET /api/nope`.
- [ ] **Step 3: Run** `pnpm --filter cocktail-server exec vitest run tests/errorHandler.test.ts tests/production.test.ts` — the new tests FAIL.
- [ ] **Step 4: Implement** the rules above in `errorHandler.ts`.
- [ ] **Step 5: Run** both files — PASS; `pnpm verify` — green.
- [ ] **Step 6: Commit** `git commit -m "fix(server): client errors answer fixed messages (WP26)"`

### Task 2: Production settings — weak hash and build context

**Files:**

- Modify: `compose.prod.yaml` (`environment`), `server/src/index.ts`, `.dockerignore`, `scripts/check-compose-prod.sh`, `scripts/check-compose-prod.test.sh`, `docs/deploy.md` ("Server needs" env line), `README.md` (`ALLOW_WEAK_ADMIN_HASH` row)
- Create: `server/src/config/startupWarnings.ts`
- Test: `server/tests/startupWarnings.test.ts`

**Interfaces:**

- Produces: `export function startupWarnings(settings: { NODE_ENV: string; ALLOW_WEAK_ADMIN_HASH: boolean }): string[]`; `index.ts` logs each entry with `logger.warn` once at start.

- [ ] **Step 1: Write the failing tests** in `startupWarnings.test.ts`:
  - `production_weakHashAllowed_oneWarning`: `{ NODE_ENV: 'production', ALLOW_WEAK_ADMIN_HASH: true }` → array of length 1 whose entry contains `ALLOW_WEAK_ADMIN_HASH`.
  - `production_weakHashOff_none`: `ALLOW_WEAK_ADMIN_HASH: false` → `[]`.
  - `development_weakHashAllowed_none`: `NODE_ENV: 'development'`, `true` → `[]`.
- [ ] **Step 2: Run** `pnpm --filter cocktail-server exec vitest run tests/startupWarnings.test.ts` — FAIL (module missing).
- [ ] **Step 3: Implement** `startupWarnings` and log its entries in `index.ts` before `app.listen`.
- [ ] **Step 4:** `compose.prod.yaml`: under `environment` add `ALLOW_WEAK_ADMIN_HASH: 'false'` with a one-line comment (wins over `env_file`; tests set it without this file).
- [ ] **Step 5:** Compose guard: in `check-compose-prod.sh` fail `ALLOW_WEAK_ADMIN_HASH` unless the rendered `environment.ALLOW_WEAK_ADMIN_HASH` is `"false"`. In `check-compose-prod.test.sh` add `run_case allow-weak ALLOW_WEAK_ADMIN_HASH prod` with an edit that removes that line. Run both scripts — `OK` and all cases pass, including the render of `docker-compose-test.yml`.
- [ ] **Step 6:** `.dockerignore`: add `**/.env` and `**/.env.*` under the existing `.env` lines. Verify with a throwaway file: create `server/.env` with `X=1`, run `docker build --no-cache -q -f - . <<'EOF'` with `FROM busybox`, `COPY . /ctx`, `RUN ! find /ctx -name '.env*' | grep .` → the build succeeds; delete `server/.env` and the image. Never commit the throwaway file.
- [ ] **Step 7: Docs:** `docs/deploy.md` "Server needs" env line: `ALLOW_WEAK_ADMIN_HASH` is fixed to `false` by the compose file and is not set in the server's `.env`. `README.md` row: add "forced false by `compose.prod.yaml`".
- [ ] **Step 8: Run** `pnpm verify` — green; both compose scripts — pass.
- [ ] **Step 9: Commit** `git commit -m "fix(deploy): weak admin hash off in production, no .env in the build context (WP26)"`

### Task 3: Same-origin API and stricter headers

**Files:**

- Modify: `server/src/app.ts`, `server/package.json` and `pnpm-lock.yaml` (remove `cors`, `@types/cors` with `pnpm --filter cocktail-server remove cors @types/cors`), `README.md` (`CLIENT_ORIGIN` row: "Site's own origin (writes)"), `docs/deploy.md` (any mention of CORS)
- Test: `server/tests/production.test.ts`

Values:

- CSP `frameAncestors: ["'none'"]`.
- `Permissions-Policy: accelerometer=(), autoplay=(), camera=(), display-capture=(), encrypted-media=(), fullscreen=(), geolocation=(), gyroscope=(), magnetometer=(), microphone=(), midi=(), payment=(), picture-in-picture=(), publickey-credentials-get=(), screen-wake-lock=(), sync-xhr=(), usb=(), xr-spatial-tracking=()` on every response, set by a small middleware next to helmet.

- [ ] **Step 1: Write the failing tests** in `production.test.ts`:
  - `csp_directives_matchPolicy`: expect `'frame-ancestors': ["'none'"]`.
  - `permissionsPolicy_allFeaturesOff`: `GET /` and `GET /api/health` both carry the exact header above.
  - `crossOrigin_noCorsHeaders`: `GET /api/recipes` with `Origin: https://other.example` and an `OPTIONS /api/recipes` preflight with that origin and `Access-Control-Request-Method: POST` → neither response has `access-control-allow-origin` or `access-control-allow-credentials`.
- [ ] **Step 2: Run** `pnpm --filter cocktail-server exec vitest run tests/production.test.ts` — the new tests FAIL.
- [ ] **Step 3: Implement:** remove the `cors` import and middleware, set `frameAncestors`, add the header middleware, remove the two dependencies. Leave `client/vite.config.ts` as it is (its `/api` proxy keeps development same-origin) and `sameOrigin(env.CLIENT_ORIGIN)` in `routes/index.ts`.
- [ ] **Step 4: Docs:** the `README.md` and `docs/deploy.md` wording above.
- [ ] **Step 5: Run** `pnpm verify` and `pnpm e2e` — both green. If an e2e spec breaks on a header, report it instead of loosening the header.
- [ ] **Step 6: Commit** `git commit -m "fix(server): same-origin API, no framing, browser features off (WP26)"`

After Task 3 (main session): final branch review, PR into `develop` with a "Server needs" section (`ALLOW_WEAK_ADMIN_HASH` fixed false; nothing else).
