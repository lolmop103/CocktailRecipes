# Login limits (WP24) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Bound login memory to one password check at a time, give each client address a small budget in front of the global throttle, limit login requests per address before parsing, and set the memory limit from a new measurement.

**Architecture:** A third `express-rate-limit` limiter next to the read and write ones; a new in-memory `loginBudget` beside `loginThrottle`; `authService.login` gains an in-flight flag and the budget calls around the unchanged throttle; the route passes the client key. Then a measurement on a throwaway stack sets `mem_limit`.

**Tech Stack:** Node 24, Express 5, TypeScript 6, `express-rate-limit` 8 (`ipKeyGenerator`), Vitest 5, supertest, Docker Compose.

**Spec:** `docs/superpowers/specs/2026-12-04-login-limits-design.md`

## Global Constraints

- Branch `feat/wp24-login-limits` (from `develop`). Public repository: commit messages and the PR name WP24 and the requirements only; never describe what was possible before. The local file `docs/security-review-2026-12-02.md` is never staged.
- Order per login: request limit → one in flight → address budget → global throttle → password check.
- Values: `LOGIN_REQUEST_LIMIT` 20 per 60 000 ms; `LOGIN_BUDGET` 5 attempts per 15 min, at most 10 000 addresses; in-flight refusal `Retry-After` 1 s.
- Every 429 from login uses `TooManyRequestsError('Too many attempts — try again shortly', retryAfterSeconds)` (the existing message); the limiter keeps its own handler and message.
- Address key: `ipKeyGenerator(req.ip ?? '')` from `express-rate-limit`.
- Logs never hold an address, username or password.
- Unchanged: scrypt cost, `LOGIN_THROTTLE`, session lifetime. No new dependency.
- Checks before each commit: `pnpm verify`; Task 4 also `pnpm e2e`.

## Review Focus

- A password check that throws must release the in-flight slot (else login is dead until restart) — test in Task 3.
- An address whose budget is used gets 429 even with the correct password, and another address still logs in — tests in Task 3.
- Requests refused inside the throttle's 30 s window must not use up budget — test in Task 3.
- The wall clock stepping back must not lock an address for longer than one window — test in Task 2.
- The budget table must stay at 10 000 addresses however many arrive — test in Task 2.

---

### Task 1: Login request limit per address

**Files:**

- Modify: `server/src/config/limits.ts` (add `LOGIN_REQUEST_LIMIT`; update the header comment, which says login is not limited per IP)
- Modify: `server/src/middleware/rateLimits.ts` (add `login`)
- Modify: `server/src/app.ts` (mount it with the other two, before `express.json`)
- Test: `server/tests/rateLimits.test.ts`

**Interfaces:**

- Produces: `LOGIN_REQUEST_LIMIT = { limit: 20, windowMs: MINUTE_MS } as const`; `createRateLimiters(): { read: RequestHandler; write: RequestHandler; login: RequestHandler }`.

- [ ] **Step 1: Write the failing tests** in a new `describe('login request limit')`:

```ts
it('login_21stRequestInAMinute_429BeforeTheBodyIsParsed', async () => {
  const app = createApp();
  const send = () =>
    request(app)
      .post('/api/auth/login')
      .set('Origin', TEST_ORIGIN)
      .set('Content-Type', 'application/json')
      .send('{not json');
  const last = await repeat(20, send);
  expect(last.status).toBe(400);
  const res = await send();
  expect(res.status).toBe(429);
  expect(res.body.retryAfterSeconds).toBeGreaterThan(0);
});

it('login_limitIsPerAddress', async () => {
  const app = await appBehindProxy();
  const from = (ip: string) =>
    request(app)
      .post('/api/auth/login')
      .set('Origin', TEST_ORIGIN)
      .set('X-Forwarded-For', ip)
      .set('Content-Type', 'application/json')
      .send('{not json');
  await repeat(21, () => from('203.0.113.1'));
  expect((await from('203.0.113.2')).status).toBe(400);
});
```

- [ ] **Step 2: Run** `pnpm --filter server exec vitest run tests/rateLimits.test.ts` — expected: the first new test FAILS (21st answers 400).
- [ ] **Step 3: Implement** the `login` limiter with `...common, ...LOGIN_REQUEST_LIMIT`, `skip: (req) => !(req.method === 'POST' && req.path === '/auth/login')`; mount as `app.use(API_PREFIX, limits.read, limits.write, limits.login)`.
- [ ] **Step 4: Run** the file again — PASS; then `pnpm verify` — green.
- [ ] **Step 5: Commit** `git commit -m "feat(server): per-address limit on login requests (WP24)"`

### Task 2: Address budget module

**Files:**

- Modify: `server/src/config/limits.ts` (add `LOGIN_BUDGET`)
- Create: `server/src/lib/loginBudget.ts`
- Modify: `server/tests/setup.ts` (also `loginBudget.reset()` before each test)
- Test: `server/tests/loginBudget.test.ts`

**Interfaces:**

- Produces:

```ts
export const LOGIN_BUDGET = {
  attempts: 5,
  windowMs: 15 * MINUTE_MS,
  maxAddresses: 10_000,
} as const;

export type BudgetCheck =
  { ok: true } | { ok: false; retryAfterSeconds: number; firstRefusal: boolean };

export const loginBudget: {
  check(key: string, now?: number): BudgetCheck; // never charges
  charge(key: string, now?: number): void; // one admitted attempt
  clear(key: string): void; // correct login
  reset(): void; // tests
  size(): number; // tests
};
```

Behaviour: one fixed window per key, starting at its first charge. An entry is expired when `now - windowStart >= windowMs` or `now < windowStart` (clock stepped back); an expired entry counts as absent. `check` refuses when the live entry's count is at least `attempts`, with `retryAfterSeconds = max(1, ceil((windowStart + windowMs - now) / 1000))` and `firstRefusal` true only on the first refusal of that window. Backed by a `Map`; when a new key would exceed `maxAddresses`, delete the oldest key (first in iteration order) first.

- [ ] **Step 1: Write the failing tests** (`SECOND = 1000`, `MINUTE = 60_000`):
  - `check_unknownAddress_ok`: `expect(loginBudget.check('a', 0)).toEqual({ ok: true })`.
  - `charge5_refusedUntilWindowEnd`: charge `'a'` at 0–4 s; `check('a', 10 * SECOND)` equals `{ ok: false, retryAfterSeconds: 890, firstRefusal: true }`; at 11 s `{ ok: false, retryAfterSeconds: 889, firstRefusal: false }`.
  - `charge4_stillOk`: four charges, `check` is `{ ok: true }`.
  - `check_afterWindow_okAgain`: five charges at 0; `check('a', 15 * MINUTE)` is `{ ok: true }`.
  - `addresses_areSeparate`: five charges on `'a'`; `check('b', 1)` is `{ ok: true }`.
  - `clear_onlyThatAddress`: five charges on `'a'` and `'b'`; `clear('a')`; `'a'` ok, `'b'` refused.
  - `clockSteppedBack_windowRestarts`: five charges at 100 s; `check('a', 50 * SECOND)` is `{ ok: true }`.
  - `manyAddresses_tableStaysBounded_oldestDropped`: five charges on `'first'`, then one charge on each of 10 000 other keys; `size()` is 10 000 and `check('first', 1)` is `{ ok: true }`.
- [ ] **Step 2: Run** `pnpm --filter server exec vitest run tests/loginBudget.test.ts` — FAIL (module missing).
- [ ] **Step 3: Implement** `loginBudget.ts` as specified; add the `LOGIN_BUDGET` doc comment ("per-address share of the global throttle, spec 2026-12-04").
- [ ] **Step 4: Run** the file — PASS; `pnpm verify` — green (knip: `size` and `reset` are used by tests only, as `loginThrottle.reset` is; if knip flags them, follow how the project already handles test-only exports).
- [ ] **Step 5: Commit** `git commit -m "feat(server): login budget per address (WP24)"`

### Task 3: Wire one-in-flight and the budget into login

**Files:**

- Modify: `server/src/services/authService.ts` (`login`)
- Modify: `server/src/routes/auth.ts:18-20` (pass the key)
- Test: `server/tests/auth.test.ts`, `server/tests/loginLogging.test.ts`

**Interfaces:**

- Consumes: `loginBudget.check/charge/clear` (Task 2), `loginThrottle` (unchanged).
- Produces: `authService.login(username: string, password: string, now = Date.now(), clientKey = ''): Promise<{ token: string; maxAgeMs: number }>`; the route calls `authService.login(username, password, Date.now(), ipKeyGenerator(req.ip ?? ''))`.

Order inside `login` after the configuration check: (1) a module-level `inFlight` flag set → throw 429 with 1 s; (2) `loginBudget.check(clientKey, now)` refused → if `firstRefusal`, `logger.warn('Login refused: address budget used', { retryAfterSeconds })`, throw 429 with its `retryAfterSeconds`; (3) `loginThrottle.admit(now)` as today; when admitted, `loginBudget.charge(clientKey, now)`; (4) set `inFlight = true` synchronously before awaiting `verifyPassword`, release it in `finally`; (5) on success `loginBudget.clear(clientKey)` next to `loginThrottle.succeed()`.

- [ ] **Step 1: Update and write the failing tests** in `describe('authService.login throttle')` (uses the `verify` spy). Admitted-attempt times for one address, passing the throttle: `T = [0, 1, 2, 33, 64].map((s) => s * 1000)`.
  - Rename `login_100Parallel_atMostThreeReachVerify` → `login_100Parallel_onlyOneReachesVerify`: `expect(verify).toHaveBeenCalledTimes(1)`, refused `toHaveLength(99)`.
  - `login_whileACheckRuns_secondRefused429RetryAfter1`: `verify.mockImplementationOnce(() => pending)` with a promise resolved by hand; second call rejects `toMatchObject({ status: 429, retryAfterSeconds: 1 })`; `verify` called once; resolve `false`, first rejects with `UnauthorizedError`.
  - `login_checkThrows_slotIsReleased`: `verify.mockRejectedValueOnce(new Error('boom'))`; first call rejects; a second call (`now` + 1 s) reaches `verify` (called twice).
  - `login_budgetUsed_correctPasswordFromThatAddressRefused`: wrong logins from `'A'` at `T`; at 95 s the correct credentials from `'A'` reject `toMatchObject({ status: 429, retryAfterSeconds: 805 })`; `verify` called 5 times.
  - `login_budgetUsed_otherAddressLogsIn`: as above, then correct credentials from `'B'` at 95 s resolve with a token.
  - `login_refusalsInsideTheWindow_doNotUseBudget`: wrong from `'A'` at 0, 1, 2 s; at 3, 4, 5 s each rejects 429 (throttle); at 33 s rejects `UnauthorizedError` (reached `verify`).
  - `login_correct_clearsTheAddressBudget`: wrong from `'A'` at 0, 1, 2, 33 s, correct at 64 s; then `loginBudget.check('A', 65_000)` is `{ ok: true }`.
- [ ] **Step 2:** In `loginLogging.test.ts` add `budgetRefusal_logsOneLineWithoutTheAddress`: use the `T` sequence from `'198.51.100.9'`, then two more attempts at 95 s and 96 s; `linesOf('Login refused: address budget used')` has length 1 and `JSON.stringify(warn.mock.calls)` does not contain `'198.51.100.9'`.
- [ ] **Step 3:** In `auth.test.ts` `describe('login throttle over HTTP')` add `login_budgetIsKeyedOnTheClientAddress`: an app behind one proxy (`vi.stubEnv('TRUST_PROXY_HOPS', '1')`, `vi.resetModules()`, import `createApp` and the module's `TEST_ADMIN` helper fresh), `vi.useFakeTimers({ toFake: ['Date'] })`, five wrong logins from `X-Forwarded-For: 203.0.113.7` at the `T` times (`vi.setSystemTime`), the sixth from it with correct credentials → 429; correct credentials from `203.0.113.8` → 204.
- [ ] **Step 4: Run** `pnpm --filter server exec vitest run tests/auth.test.ts tests/loginLogging.test.ts` — the new tests FAIL.
- [ ] **Step 5: Implement** as described above.
- [ ] **Step 6: Run** both files — PASS; `pnpm verify` — green.
- [ ] **Step 7: Commit** `git commit -m "feat(server): one password check at a time and the address budget on login (WP24)"`

### Task 4: Measure the memory limit, set it, document

**Files:**

- Modify: `compose.prod.yaml:51-52`
- Modify: `docs/deploy.md` ("Container hardening" limits table and text, "What protects the site" if it lists login protections, "Server needs" resource-limits line)
- Modify: `docs/superpowers/specs/2026-12-04-login-limits-design.md` ("Measured")
- Modify: `CLAUDE.md` ("Current status & next steps": the login sentence gains the request limit, one check at a time and the address budget; the WP numbering sentence becomes: WP1–WP4 in this file are this repository's go-public packages, WP5 onward are BinMark's `docs/security-work-packages.md`)

- [ ] **Step 1: Build and start a throwaway stack** like the 2026-11-04 measurement (spec `2026-11-04-compose-hardening-design.md`, "Measured"): image built from this branch; compose project `cocktail-wp24-check`; a temporary network passed as `CADDY_NETWORK` plus a published `127.0.0.1:3191:3000` in a throwaway override; a throwaway `.env` outside the repository with a real hash from `pnpm --filter server hash-password`, `TRUST_PROXY_HOPS=0`, `CLIENT_ORIGIN=http://localhost:3191`; `mem_limit`/`memswap_limit` lifted to 512m for the measurement. Never use or touch the owner's stacks or the volume `cocktail-prod-db` (override the volume name).
- [ ] **Step 2: Seed 1000 recipes** inside the container with `docker exec … node -e` using `dist/data/recipeStore.js`, as `scripts/load-probe.mjs` `seed()` does.
- [ ] **Step 3: Load:** 4 parallel read loops on `/api/recipes` (list, search, detail) for the whole run; then 3 parallel wrong logins (`Origin: http://localhost:3191`); then 20 parallel; three rounds. Record the cgroup `memory.peak` and `oom_kill` from `memory.events` (`docker exec … cat /sys/fs/cgroup/…`) and the `docker stats` peak.
- [ ] **Step 4: Compute** the limit: peak plus 30 %, rounded up to a multiple of 64m. Restart the stack at that limit, repeat one round: `oom_kill` stays 0 and the container stays up.
- [ ] **Step 5: STOP — owner checkpoint.** Report the numbers and the proposed limit to the main session; continue only after the owner's go.
- [ ] **Step 6: Edit** `compose.prod.yaml` (both values equal), `docs/deploy.md`, the spec's "Measured" (method, peaks, chosen value) and `CLAUDE.md` as listed under Files.
- [ ] **Step 7: Remove** the throwaway stack, its volume, network, image and `.env`.
- [ ] **Step 8: Run** `pnpm verify` and `pnpm e2e` — both green; `bash scripts/check-compose-prod.sh` passes. If an e2e login answers 429, report it instead of changing the limits (the suite runs one worker and logs in a few times).
- [ ] **Step 9: Commit** `git commit -m "chore(compose): memory limit from the login measurement; docs (WP24)"`

After Task 4 (main session, not the implementer): the new memory limit is a server need, handed to server-ops-kit with the skill `declaring-server-needs`, and the PR body carries a "Server needs" section.
