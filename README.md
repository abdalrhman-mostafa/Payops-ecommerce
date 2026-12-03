# PayOps Ecommerce v2.1

A learning/starter commerce application with a Next.js storefront and staff
console, backed by independently deployable Commerce, Identity, and payment
gateway services. Payments use simulated connectors by default; this is not a
production-ready financial platform.

## Architecture

| Service | Responsibility | Data |
|---|---|---|
| Web / BFF | Next.js storefront and staff UI, same-origin API gateway, cookie transport, composed read views | None; no Prisma client or database URL |
| Commerce | Products, stock/reservations, orders, payments, refunds, ledger, idempotency, webhooks, staff audit and outbox | Private PostgreSQL database |
| Identity | Customers, password hashes, sessions, auth throttling, saved carts and event inbox | Separate private PostgreSQL database |
| Gateway | Payment API, API keys, hosted card page, simulated connectors and signed webhooks | Separate private PostgreSQL database |
| Worker | One-minute maintenance tick; calls Commerce's authenticated internal endpoint | None; uses the Commerce image |

Commerce and Identity do not read each other's tables. The financial modules
remain together in Commerce so stock reservation, order creation and ledger
writes can share a local database transaction. This is not a collection of
separate orders, payments and inventory services.

## Important: upgrading from v1.6

Use a fresh project folder and keep the old folder and its `.env` for rollback.
The v2 services use separate databases and do not migrate v1 customers, carts,
orders or ledger records. The setup scripts refuse to overwrite a v1 `.env`.
If old data matters, stop and plan a reviewed export/import; no migration is
included.

Do not use `docker compose down -v` unless you intend to delete the volumes for
the stack you are stopping. Check for host-port conflicts before starting both
the old and new stacks.

## Quick start

Requires Docker Desktop/Engine with Compose v2. Node.js 20+ is only needed if
you use the Node-based setup script or run services outside Docker.

### Windows

```powershell
powershell -ExecutionPolicy Bypass -File .\setup-local.ps1
docker compose config --quiet
docker compose up --build -d --wait
docker compose ps
```

### macOS/Linux

```bash
node setup-local.mjs
docker compose config --quiet
docker compose up --build -d --wait
docker compose ps
```

The setup script creates a local `.env`, preserves any existing file, and does
not print secrets. For staff login, open `.env` locally and use the token named
`local-admin` in `ADMIN_TOKENS`. Do not share or commit `.env`.

### Local addresses

| Service | Address |
|---|---|
| Storefront and staff UI | `http://localhost:3004` |
| Customer account | `http://localhost:3004/account` |
| Staff login | `http://localhost:3004/login` |
| Bundled gateway API and hosted checkout | `http://localhost:3010` |
| Prometheus | `http://localhost:9090` |
| Grafana | `http://localhost:3003` |

Use the generated `GRAFANA_ADMIN_PASSWORD` from `.env` to sign in to Grafana
as `admin`. Commerce and Identity APIs and all three databases are private to
the Compose networks; they do not publish host ports. The gateway's port 3010
is bound to loopback and serves both its API and hosted checkout page.

The Compose file's default checkout configuration expects the separate PayOps
Q1 stack on the host: API at `http://localhost:3000`, hosted payment page at
`http://localhost:8083`. To use that integration, ensure `PAYOPS_API_KEY` and
`GATEWAY_WEBHOOK_SECRET` in this project's `.env` match the Q1 test API key and
the registered webhook endpoint secret. Configure Q1 to allow the storefront
origin `http://localhost:3004`, and point its webhook to
`http://host.docker.internal:3004/api/webhooks/payops`.

To use the bundled gateway instead, set these values in `.env`:

```dotenv
GATEWAY_URL=http://gateway:3000
GATEWAY_PUBLIC_URL=http://localhost:3010
PAYOPS_API_KEY=<the GATEWAY_TEST_KEY value from this .env>
```

The bundled gateway uses simulated test connectors; no real money is
processed. See [Gateway documentation](docs/GATEWAY.md) for the API, test
cards, webhook behavior and provider details. The Q1 integration is also
described there; use the addresses above for this Compose configuration.

## Common commands

```bash
docker compose logs -f web commerce identity gateway worker
docker compose restart identity
docker compose up --build -d --no-deps web
docker compose up --build -d --no-deps commerce
docker compose up --build -d --no-deps identity
docker compose down
```

Services can be rebuilt independently, but schema and API compatibility are
your responsibility. Startup schema synchronization is for this local
starter, not a production migration strategy. Read
[Operations](docs/OPERATIONS.md) before working with data.

## Smoke check

The smoke check creates QA customers and orders in the local demo database and
consumes seeded stock. Never run it against live money or real customer data.

```bash
docker compose exec -T commerce sh -c \
  'TEST_APP_URL=http://web:3000 TEST_COMMERCE_URL=http://localhost:3000 node scripts/compose-smoke.mjs'
```

See [Verification](VERIFICATION.md) for the checks performed and their limits.

## More information

- [Architecture and flows](docs/ARCHITECTURE.md)
- [API and service contracts](docs/API.md)
- [Gateway API, integration and test cards](docs/GATEWAY.md)
- [Operations, deployment and recovery](docs/OPERATIONS.md)
- `docs/history/` contains archived v1 documentation, not current setup guides.
- This repository does not include a v2 Kubernetes deployment.
