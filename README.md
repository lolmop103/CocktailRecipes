# Cocktail Recipes

[![CI](https://github.com/lolmop103/CocktailRecipes/actions/workflows/ci.yml/badge.svg)](https://github.com/lolmop103/CocktailRecipes/actions/workflows/ci.yml)

A cocktail and mocktail recipe manager: browse what you can make, filter by the
bottles you actually own, rate what you have tried, and group recipes into
collections.

Full-stack TypeScript — Node.js/Express + SQLite on the back, React + Vite on the front,
with the API contract defined once in a shared package and consumed by both.

![The recipe list: ruled paper, ingredient filters, and measurements set in monospace](docs/screenshot.png)

The layout is desktop-first, and it also works on a phone: below 680px the filter
panel stacks above the list, nothing scrolls sideways, and the primary action
stays reachable. A Playwright test at iPhone width guards that.

<img src="docs/screenshot-mobile.png" alt="The same view at phone width: tabs, stacked filters, sort bar and the New Recipe button" width="320">

_The cards start below the first screen on a phone; the filters come first so that a_
_small-screen user narrows the list before scrolling it._

## Prerequisites

- Node.js 24 LTS
- pnpm 12 (`npm install -g pnpm@12.15.0`; the repository refuses npm)

## Getting Started

```bash
# Install all workspace dependencies
pnpm install

# Start dev servers (Express API + Vite React, concurrent)
pnpm dev
```

- API: http://localhost:3000
- Client: http://localhost:5173

The database is created and seeded with eight classics on first run.

## Features

- **Cocktail / mocktail tabs** — alcoholic ingredients are hidden from the picker on the mocktail tab
- **Ingredient filtering** — include (must have all), exclude ("without"), and "only these ingredients" for what you can make right now
- **Search, rating filter and sorting** by name, rating or ingredient count
- **Full CRUD** with an ingredient autocomplete, glass types and tags
- **Ingredient classification** — new ingredients are classified alcoholic / non-alcoholic, which is what drives mocktail filtering
- **Collections** — group recipes and filter the grid by collection
- **Admin login** — anyone can browse and filter; only the logged-in owner can add, edit, rate, classify or delete
- **Built to stay up** — bounded filters, recipes loaded page by page as you scroll, per-IP rate limits
- **ml ⇄ oz toggle** — converts amounts on the fly, leaving "top up" and "10 leaves" alone

## Project Structure

```
cocktail/
├── packages/shared/         # The API contract: zod schemas + inferred types
│   └── src/schemas/         # Used by the server to validate, by the client to type
├── server/                  # Node.js / Express API
│   ├── src/
│   │   ├── app.ts           # Express app factory
│   │   ├── config/env.ts    # Zod-validated environment
│   │   ├── lib/             # logger, AppError hierarchy, validation
│   │   ├── routes/          # Thin HTTP adapters — parse, delegate, respond
│   │   ├── services/        # Use cases; throw domain errors, know no HTTP
│   │   └── data/            # connection, migrations, ids, stores
│   └── tests/
├── client/                  # React + Vite frontend
│   ├── src/
│   │   ├── routes.tsx       # React Router: /cocktails, /mocktails
│   │   ├── lib/             # TanStack Query client
│   │   └── features/Recipes # Page, components, query hooks, services
│   └── tests/
├── e2e/                     # Playwright journeys against the production build
├── AGENTS.md                # Development workflow and definition of done
└── AGENT.md                 # Project conventions & build commands
```

## Scripts

| Command              | Description                         |
| -------------------- | ----------------------------------- |
| `pnpm dev`           | Start all dev servers concurrently  |
| `pnpm build`         | Build all workspaces                |
| `pnpm test`          | Run all tests                       |
| `pnpm lint`          | Lint all workspaces                 |
| `pnpm typecheck`     | TypeScript check all workspaces     |
| `pnpm format`        | Format with Prettier                |
| `pnpm format:check`  | Verify formatting (CI gate)         |
| `pnpm knip`          | Find unused files, exports, deps    |
| `pnpm test:coverage` | Run tests and enforce 80% coverage  |
| `pnpm verify`        | Everything CI runs, in one command  |
| `pnpm e2e`           | Playwright browser tests (Chromium) |

## Architecture notes

- **One contract, two consumers.** `packages/shared` holds the zod schemas. The
  server validates with them; the client imports the inferred types with
  `import type`, so zod never reaches the browser bundle.
- **Server layering.** Routes parse and delegate. Services hold the use cases and
  throw `NotFoundError`/`ValidationError`; only the error middleware knows HTTP.
- **Migrations.** Versioned files in `server/src/data/migrations/`, each applied
  once inside a transaction and recorded in `schema_migrations`.
- **Server state.** TanStack Query owns fetching, caching, cancellation and
  invalidation. Filter state lives in the URL, so any view is shareable.

## Configuration

Copy `.env.example` to `.env`. Every variable is validated at startup by
`server/src/config/env.ts`, so a bad value fails the boot rather than surfacing
later as a confusing runtime error.

| Variable                | Default                    | Purpose                                                                                                        |
| ----------------------- | -------------------------- | -------------------------------------------------------------------------------------------------------------- |
| `PORT`                  | `3000`                     | API port                                                                                                       |
| `NODE_ENV`              | `development`              | `development`, `test`, `production`                                                                            |
| `CLIENT_ORIGIN`         | — (required in production) | Site's own origin (CORS, writes); `https://` outside localhost; dev: `:5173`                                   |
| `DATA_DIR`              | `<cwd>/data-store`         | Where `cocktail.db` is written                                                                                 |
| `LOG_LEVEL`             | `info`                     | `debug`, `info`, `warn`, `error`                                                                               |
| `ADMIN_USERNAME`        | — (required in production) | The one account that may change data                                                                           |
| `ADMIN_PASSWORD_HASH`   | — (required in production) | From `pnpm --filter cocktail-server hash-password`; keep the single quotes                                     |
| `ALLOW_WEAK_ADMIN_HASH` | `false`                    | Tests only: lets production accept the cheap test hash; never on a server; forced false by `compose.prod.yaml` |
| `SESSION_TTL_DAYS`      | `14`                       | How long a login lasts                                                                                         |
| `TRUST_PROXY_HOPS`      | — (required in production) | Proxies in front of the app; `0` locally, `1` behind Caddy, `2` Cloudflare                                     |

## Docker

```bash
docker compose up --build
```

The image serves the built client from Express on port 3000, runs as the
unprivileged `node` user, and keeps the database on the `cocktail-db` volume at
`/data`. It runs in production mode, so `.env` needs `ADMIN_USERNAME` and
`ADMIN_PASSWORD_HASH`. It is published on http://localhost:3009, a port
chosen to run alongside other local Docker stacks; set `HOST_PORT` in `.env` to
use another one.

For a real deployment behind Caddy, use `compose.prod.yaml` and follow
[docs/deploy.md](docs/deploy.md).

## Show it on your network

`docker-compose-test.yml` runs production's own container behind the local edge
Caddy from the [BinMark](https://github.com/lolmop103/BinMark) repo
(`infra/edge/compose.local.yml`), which adds HTTPS and compression as the server's
Caddy would. It has its own volume and publishes no port of its own.

```bash
docker compose -f ../BinMark/infra/edge/compose.local.yml up -d   # the edge, first
docker compose -f docker-compose-test.yml up -d --build
```

It needs `ADMIN_USERNAME` and `ADMIN_PASSWORD_HASH` in `.env`, `TRUST_PROXY_HOPS=1`,
and `LAN_HOST`: this PC's IPv4 address (`ipconfig`), the same value as in the
edge's `.env`.

| Address                   | Browse | Log in and edit |
| ------------------------- | ------ | --------------- |
| `https://<LAN_HOST>:8291` | yes    | yes             |
| `https://localhost:8291`  | yes    | no              |
| `http://localhost:8290`   | yes    | no              |

The app accepts changes from one address only, so log in at the LAN address, on
the PC as well. The certificate comes from the edge's own authority: friends click
through the warning once; for your own phone, trust the edge's root certificate as
described in BinMark's `infra/edge/README.md` ("Phones and other devices").

`docker compose -f docker-compose-test.yml down` keeps the recipes; `down -v`
resets them to the eight classics.

## Contributing

See [AGENTS.md](AGENTS.md) for the development workflow and [AGENT.md](AGENT.md) for
conventions, commands and commit format.

## License

[MIT](LICENSE)
