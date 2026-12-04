# Supply chain (WP27) — design

Date: 2026-12-04. Status: approved by the owner on 2026-12-04. Size: a small change.

## Intent

Every image build uses one known base image, a published image is rescanned every week,
development tooling is audited too, and pinned GitHub Actions get update pull requests.

## Goals, non-goals, anti-goals

- **Goals:** the `Dockerfile` base image is pinned by digest; the weekly `security`
  workflow scans the newest released image and audits all dependencies, dev tooling
  included; `.github/dependabot.yml` proposes GitHub Actions updates.
- **Non-goals:** npm or Docker updates by Dependabot (they stay with the session-start
  dependency check, agent-kit's rule); changing the release workflow.
- **Anti-goals:** a public issue listing open findings (the repository is public, so
  agent-kit's `security/report` block is not used); a check that blocks pull requests on
  advisories in tooling.

## Design

1. **Base image.** Both `FROM node:24-alpine` lines carry the multi-arch index digest
   (`node:24-alpine@sha256:…`), written once (an `ARG` before the first `FROM`). The
   digest is updated through the dependency check.
2. **`security.yml` on agent-kit's v2 blocks:** `security/workflow`, `security/audit` v2
   (production dependencies, high and above), `security/image` v2 and `security/ok` with
   both jobs. No `security/report`.
3. **Image scan target.** The release never publishes `latest`; the scheduled run scans
   the tag of the newest GitHub release (`gh release view --json tagName`), a manual run
   the `image_tag` input. The block carries a comment naming this local change.
4. **Dev audit.** A second job in `security.yml`, `audit-all`, runs
   `pnpm audit --audit-level high` over all dependencies, with the same summary and
   output shape as `security/audit`. It is listed in `security-ok`, so a finding turns the weekly run red (the owner is notified).
   It runs only in the `security` workflow, never on pull requests.
5. **Dependabot.** agent-kit's `dependabot` block with `__INTEGRATION_BRANCH__` =
   `develop`: GitHub Actions only, one grouped pull request a week.
6. **Docs.** `CLAUDE.md` (security workflow description) and `AGENTS.md` if they name
   the audit scope.

## Approaches

| Point              | Considered                                    | Chosen                                       |
| ------------------ | --------------------------------------------- | -------------------------------------------- |
| Scheduled scan tag | publish `latest`; scan the newest release tag | newest release tag (releases stay versioned) |
| Dev audit          | summary only; red weekly run                  | red weekly run, never on pull requests       |
| Base image updates | Dependabot docker; the dependency check       | the dependency check (agent-kit's rule)      |

## Owner-only

Enabling Dependabot security alerts and updates in the repository settings.

## Server needs

n/a — no port, domain, env var, volume, limit, job or health change on the server.
