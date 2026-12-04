# Login limits (WP24) — design

Date: 2026-12-04. Status: approved by the owner on 2026-12-04.

## Intent

Before the first deploy, login must keep the container's memory bounded however many
login requests arrive at once, and one client address must not be able to keep the
owner from logging in. The global login throttle of the login-hardening work
(`2026-11-05-login-session-hardening-design.md`) stays: it caps password guesses for
everyone together. This work adds limits in front of it.

## Goals

- At most one password check (scrypt, about 32 MiB each) runs at any moment.
- One client address can use only a small share of the throttle's windows, so the owner
  from another address gets a window.
- Login requests are limited per address before their body is parsed.
- The container memory limit is re-measured with logins in the load and set from the
  measurement.

## Non-goals

- Limits against many addresses at once (out of scope by the project's choice; see
  `CLAUDE.md`, "Not yet set up").
- Changing the scrypt cost, the throttle numbers (3 free attempts, 30 s window, 15 min idle
  reset) or the 14-day session lifetime.
- An edge rate limit in `infra/edge/sites/cocktailrecipes.caddy` (considered, see
  Approaches).

## Anti-goals

- A per-address limit that replaces the global throttle (it would let many addresses
  guess faster).
- A queue of waiting logins (memory would grow with the queue).
- Logging client addresses, usernames or passwords (the existing log policy).

## Approaches

|     | Approach                                                    | Trade-off                                                                                                                                                                       |                         |
| --- | ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------- |
| A   | Per-address budget in the app, in front of the throttle     | Small, unit-tested here; needs the real client address (`TRUST_PROXY_HOPS`, and Caddy trusting the CDN ranges behind a CDN)                                                     | **chosen by the owner** |
| B   | The same limit as an edge `rate_limit` on `/api/auth/login` | No app code, stops requests before the app; counts the owner's refused retries too, cannot be tested in this repository, skipped by anything that reaches the app without Caddy | not chosen              |
| C   | Keep the accepted risk of the login-hardening spec          | Nothing to build; relies on manual blocking at the edge                                                                                                                         | not chosen              |

## Design

Every `POST /api/auth/login` passes these checks in order. The first refusal answers
`429` with `Retry-After` and the usual JSON error shape.

1. **Login request limit (per address):** 20 requests per minute, an
   `express-rate-limit` limiter mounted with the existing read and write limiters, before
   `express.json`. It counts every login request, valid or not.
2. **One check in flight:** if a password check is running, answer `429` with
   `Retry-After: 1` at once. Neither the budget nor the throttle is touched.
3. **Address budget:** each address may have 5 attempts per 15 minutes admitted by the
   throttle. Requests the throttle refuses (inside its 30 s window) do not count. A
   correct login clears that address's count. An address whose budget is used is refused
   before the throttle, so it does not take a window. `Retry-After` is the time until its
   15-minute window ends.
4. **Global throttle:** unchanged.
5. Password check, then the session as today.

The address key is `ipKeyGenerator(req.ip)` from `express-rate-limit`, the same key the
existing limiters use: an IPv4 address as is, IPv6 grouped per /56, IPv4-mapped IPv6 as
IPv4. The budget is held in memory with at most 10 000 addresses; when full, the oldest
entry is dropped. When an address first runs out of budget in its window, one warn line is
logged without the address.

**Memory limit.** Measured on a throwaway stack with the production image and the limits
of `compose.prod.yaml`: 1000 seeded recipes, reads running, then 3 and then 20 parallel
wrong logins. The new `mem_limit` (equal to `memswap_limit`) is the measured peak plus
30 %, rounded up to a multiple of 64m (as the 2026-11-04 rule gave 128m). The numbers are shown to the
owner before the pull request. `docs/deploy.md` ("Container hardening" and "Server
needs") carries the new value; server-ops-kit receives it as a server need.

## Constraints

- Public repository: this spec and the commits describe requirements only.
- Release age and trust policy of `pnpm-workspace.yaml` apply; no new dependency is
  needed (`ipKeyGenerator` is exported by `express-rate-limit` 8).
- One process, one replica (the throttle and the budget are per process).

## Left to the builder

Names of internal helpers, the exact log message text, and how the measurement load is
scripted (the 2026-11-04 compose-hardening measurement is the model).

## Measured

Method (as 2026-11-04): throwaway stack `cocktail-wp24-check` from the image built on this
branch, the hardened `compose.prod.yaml` with only the memory limit lifted to 512m, a
temporary network and volume, a real password hash, 1000 seeded recipes. Four parallel read
loops ran throughout; per round 20 s of 3 parallel wrong logins, then 20 s of 20 parallel;
three rounds. Memory is the cgroup `memory.peak` and `oom_kill`, plus a `docker stats` peak.

| Round | memory.peak | oom_kill | docker stats peak | 3 parallel logins | 20 parallel logins |
| ----- | ----------- | -------- | ----------------- | ----------------- | ------------------ |
| 1     | 99.5 MiB    | 0        | 39.5 MiB          | 401: 3, 429: 3558 | 429: 8160          |
| 2     | 100.6 MiB   | 0        | 40.3 MiB          | 401: 1, 429: 4169 | 429: 9640          |
| 3     | 102.3 MiB   | 0        | 40.4 MiB          | 401: 1, 429: 3743 | 429: 10220         |

Overall peak 102.3 MiB. Of it, 97.5 MiB was reached right after seeding, which runs a second
node process in the container cgroup. In the 512m rounds 5 real password checks ran. Few ran because all load came from one
client address, so the request limit, the budget and the throttle refused the rest; at most
one check runs at any moment, whatever the number of addresses.

Chosen: `mem_limit` = `memswap_limit` = 192m (peak plus 30 % is 133 MiB, rounded up to a
multiple of 64m). It leaves room for a one-off process run inside the container. Confirmation
run at 192m: peak 72.5 MiB, 3 password checks during reads, `oom_kill` 0, container up.

Efficiency: the login limiter adds one in-memory store with an unref'd 60 s cleanup timer
and one entry per address per minute, bounded by time like the read and write limiters.
The budget map is bounded at 10 000 addresses. No other timers.
