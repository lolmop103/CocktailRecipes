# Small server fixes (WP26) — design

Date: 2026-12-04. Status: approved by the owner on 2026-12-04. Size: a small change.

## Intent

Before release 0.1.1, tighten how the server answers bad requests, one production setting, the
image build context and the response headers. Nothing a normal visitor sees changes.

## Goals, non-goals, anti-goals

- **Goals:** client mistakes answer `4xx` with a fixed message and one warn line; production
  never accepts the test-only admin hash; no `.env` file at any depth enters the image build;
  the API is same-origin only; pages cannot be framed; browser features the site does not use
  are off.
- **Non-goals:** new limits, logging changes beyond the error handler, the edge's headers.
- **Anti-goals:** request bodies or their fragments in responses or logs; a stack trace logged
  for a client mistake; breaking the e2e tests, the CI smoke test or the owner's test stack.

## Design

1. **Client errors (error handler).** An error that carries a `4xx` `status` or `statusCode`
   and is not one of the app's own errors is a client error: it answers that status and logs
   one `Request rejected` warn line without a stack. Its message is fixed:
   - body-parser errors by `type`: `entity.parse.failed` → `Invalid JSON`;
     `entity.too.large` → `Request too large`; `charset.unsupported` and
     `encoding.unsupported` → `Unsupported content type`; any other type → the status's
     standard text;
   - other client errors without a message of the app's own (for example a malformed
     percent-encoding in the URL, `400`) → the status's standard text (`Bad Request`).

   The app's own errors and the 404 the app creates for unknown `/api` paths keep their
   messages. `5xx` handling is unchanged.

2. **Weak admin hash.** `compose.prod.yaml` sets `ALLOW_WEAK_ADMIN_HASH: 'false'` under
   `environment`, which wins over `env_file`. The server logs one warn line at start when it
   runs in production with the flag on (e2e, CI smoke test and load probe, which do not use
   `compose.prod.yaml`).
3. **Build context.** `.dockerignore` also excludes `**/.env` and `**/.env.*`. `.gitignore`
   already matches `.env` at any depth.
4. **Same-origin API.** The `cors` middleware and the `cors` and `@types/cors` dependencies go:
   only the site's own origin calls the API (owner, 2026-12-04), and development reaches it
   through Vite's proxy. The origin check on writes (`sameOrigin(CLIENT_ORIGIN)`) stays.
5. **Headers.** Content Security Policy `frame-ancestors 'none'`. A `Permissions-Policy`
   header turns off camera, microphone, geolocation, payment, USB and the other features the
   site does not use.

## Approaches

| Point                   | Considered                                             | Chosen                                                             |
| ----------------------- | ------------------------------------------------------ | ------------------------------------------------------------------ |
| CORS                    | keep it without `credentials`; remove it               | remove (owner: no other origin will call the API)                  |
| Error messages          | pass library messages through; fixed messages per type | fixed messages                                                     |
| Weak hash in production | refuse to start; force false in compose and warn       | force false and warn (e2e and CI need the flag in production mode) |

## Constraints

- Public repository: this spec, the commits and the PR describe requirements only.
- No new dependency; two are removed.
- `pnpm verify` and `pnpm e2e` stay green; `scripts/check-compose-prod.sh` passes.

## Server needs

`ALLOW_WEAK_ADMIN_HASH` is fixed to `false` by `compose.prod.yaml`; the server's `.env` must
not set it (the compose wins anyway). Everything else: n/a — no port, domain, volume, limit,
job or health change.

## Left to the builder

Helper names, the exact `Permissions-Policy` feature list (all off), and the warn text.
