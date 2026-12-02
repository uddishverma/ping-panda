# Ping Panda · Discord Automation SaaS

A Next.js dashboard and Hono API for signed product-event webhooks, durable event processing, Discord delivery, and subscription-aware usage. Create channels, filter events by category, send test events, inspect payloads, process the queue, and retry failed deliveries.

## What works without credentials

Create a local account and channel, save its signing secret, and simulate an event. The database records the event and a **simulated** delivery. Demo mode sends no Discord messages and never enables a paid plan. The complete signed webhook intake and idempotency path works locally.

Stack: Next.js, TypeScript, Hono, Zod, Clerk Organizations, Stripe, Prisma with Neon/PostgreSQL; SQLite and local sessions for credential-free use.

## Run locally

Prerequisites: Node.js 24 LTS with npm. No external accounts are needed for demo mode.

```sh
npm ci
# Windows PowerShell:
Copy-Item .env.example .env.local
# macOS/Linux instead: cp .env.example .env.local
npm run dev
```

Open http://localhost:3000 and choose **Create an account**. Use any valid email and a password of at least 12 characters. Local sign-in does not send verification emails. Each local account has its own workspace. Data persists in ignored `data/app.db`; back up the entire `data/` directory for local self-hosting.

```sh
npm test
npm run build
npm start
```

`ALLOW_LOCAL_AUTH=true` explicitly permits local accounts in a production-mode private preview. Use Clerk for an internet-facing SaaS. Keep the default loopback binding for local previews; a production container can run `npx next start --hostname 0.0.0.0` behind an HTTPS reverse proxy.

## Identity, tenancy and storage

- Local: salted scrypt password hashes; random server-side sessions; HttpOnly, SameSite cookies; logout revokes sessions. Secure cookies are used in production, so use HTTPS for production-mode sign-in.
- Production: set `AUTH_MODE=clerk`, `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`, and `CLERK_SECRET_KEY`. Clerk Organizations define tenant boundaries. `org:admin` can configure destructive/admin operations; organization members use their team's workspace. Without an active organization the user's private workspace is used. Configure Clerk sign-in and Organization permissions in your Clerk dashboard.
- SQLite is the credential-free storage implementation. Setting `DATABASE_URL` switches to Prisma with the PostgreSQL adapter. Neon connections must use TLS. The Prisma CLI reads `DATABASE_URL` from the shell environment (not `.env.local`); set it before running `npm run db:migrate`.
- The indexed `Record` table stores typed application documents by tenant and kind. API schemas validate incoming content. Atomic inserts provide idempotency and compare-and-swap updates protect usage counters/delivery claims. The schema and initial PostgreSQL migration are committed.
- SQLite demo data is not automatically copied to PostgreSQL. Start a fresh production database or write an audited migration appropriate for your data.

## Deployment

1. Provision your own PostgreSQL/Neon database and Clerk application. No resources are created by this repository.
2. Add secrets through the hosting platform's secret manager. Set `APP_URL` to the exact HTTPS origin. Never commit `.env.local`, `data/`, or provider credentials.
3. Run `npm ci`, `npm run db:migrate`, and `npm run build`. Start Node behind a reverse proxy. Set upstream request body limits and rate limits, HTTPS, access logs, backups, and process restart policy.
4. Run the integration-specific checks below with test credentials before exposing the service. CI runs the credential-free tests and production compilation; it does not validate provider accounts.

## Security and operations

Cross-origin browser mutations are rejected. Login attempts are limited per account in persisted 15-minute windows. Add edge/IP throttling and abuse controls before public operation. Do not treat a local demo as a hardened public multi-tenant service. Records can contain sensitive transcripts/event data: define retention and backup policies for your organization. Application logs omit raw secrets. Database admin access still grants access to application records.

Tests cover password verification, origin rejection, authentication, tenant isolation, and concurrent quota enforcement, plus project-specific behaviors. No under-200ms performance guarantee or cloud deployment is claimed. Measure your own end-to-end latency under representative workloads.

## Discord and event intake

Set `DELIVERY_MODE=discord` and `ENCRYPTION_KEY` to 32 random bytes encoded as 64 hex characters. Keep that key backed up securely; existing channel secrets cannot be decrypted if it is lost. Demo mode creates an ignored local key in `data/encryption.key`; carry that key into the secret manager if migrating existing channels. Discord webhook URLs and inbound signing secrets are AES-256-GCM encrypted at rest.

Create a Discord webhook in your server's channel settings and paste its URL into an admin-created Ping Panda channel. Only exact `https://discord.com/api/webhooks/...` destinations are accepted; redirects and mentions are disabled. The endpoint URL and signing secret appear once after creation. Keep the signing secret in your backend, never client-side code.

The intake request body is JSON:

```json
{"id":"550e8400-e29b-41d4-a716-446655440000","title":"New signup","description":"A member joined","category":"signup"}
```

`x-panda-timestamp` is Unix time in seconds. `x-panda-signature` is hex HMAC-SHA256 over `timestamp + '.' + exactRawBody` using the channel secret. Signatures expire after five minutes. The same event ID/payload is accepted idempotently; reusing an ID with different content yields 409. Each channel can optionally accept only one category. Accepted events return 202 and enter the queue; this does not mean Discord delivery has occurred.

```sh
# Set PANDA_ENDPOINT and PANDA_SECRET in your shell first.
node scripts/send-event.mjs
```

## Delivery worker

Set `WORKER_TOKEN` and `APP_URL`. Schedule `node scripts/worker.mjs` once a minute in a trusted job runner, with those environment variables. It calls authenticated `POST /api/worker`. Each drain attempts up to 20 eligible events per workspace. The UI's **Process queue** button runs the same logic for the current workspace.

Claims use compare-and-swap to prevent concurrent delivery attempts. Failed attempts back off exponentially, honor bounded Retry-After values, and stop after five attempts. Discord's acceptance is recorded as `delivered`; it is not proof that a user read the message. In demo mode the terminal state is `simulated`.

There is an unavoidable delivery ambiguity if the process dies after Discord accepts a request but before the database update. A `sending` record then remains for operator investigation; do not automatically reset it without checking Discord. Delivery is not exactly-once across the external service boundary. Pending events are durable, and a later worker run can resume ordinary failures. Reconcile stale `sending` records administratively after inspecting the destination. Queue rows are hints per tenant and intentionally remain so future runs can discover new events.

## Stripe billing

Use Stripe **test mode first**. Create a recurring price and configure `STRIPE_SECRET_KEY`, `STRIPE_PRICE_ID`, and `STRIPE_WEBHOOK_SECRET`. Set the webhook endpoint to `/api/stripe` and subscribe to `customer.subscription.created`, `.updated`, and `.deleted`. Enable the Stripe customer portal. Checkout places the server-derived tenant ID in subscription metadata. Webhooks verify the raw-body signature and retrieve the current subscription state before updating entitlement, so retries are idempotent. Entitlements require an active/trialing subscription containing the configured price.

Free allowance: 100 events per UTC calendar month; Pro: 10,000. Only unique accepted events consume quota. Billing management and channel creation require organization admin role. The app redirects users to Stripe-hosted checkout/portal; it does not collect card data. Test successful checkout, cancellations, payment failures, and portal changes before enabling live Stripe keys. Multiple simultaneous checkout sessions are a billing edge case: before a commercial launch, add a single-subscription reconciliation policy and customer reuse appropriate for your account.

## API

| Endpoint | Behavior |
|---|---|
| `GET /api/workspace` | Safe channel metadata, tenant events and plan |
| `POST /api/workspace/channels` | Admin-only encrypted channel creation |
| `POST /api/workspace/events` | Authenticated validated test event |
| `POST /api/ingest/:channelId` | HMAC-authenticated external event |
| `POST /api/workspace/drain` | Process current workspace queue |
| `POST /api/workspace/retry/:id` | Retry eligible failed event |
| `POST /api/worker` | Token-protected scheduled queue drain |
| `POST /api/workspace/checkout` | Admin-only Stripe Checkout |
| `POST /api/workspace/portal` | Admin-only billing portal |
| `POST /api/stripe` | Verified Stripe webhook |

`src/lib/events.ts` owns Zod input contracts and inferred types. External producers should use the example signing client. HTTP handlers reject unknown payload fields, malformed IDs, and invalid category filters. Integration tests exercise signed ingestion, deduplication, tamper rejection, tenant isolation, and local delivery.

## Container and database checks

`docker build -t ping-panda .` builds a Node 24 Linux container. Provide production environment variables at runtime and run migrations separately before starting it. For private demo self-hosting, persist `/app/data` and explicitly enable local auth behind HTTPS. Container execution has not been verified on this Windows host.

CI provisions PostgreSQL 17, applies the committed migration, and enables the optional PostgreSQL integration test via `TEST_DATABASE_URL`. Locally that one test is skipped unless a disposable database URL is supplied. CI execution itself requires the GitHub upload and is not claimed as completed locally.

The package override for `effect@3.22.5` keeps Prisma's CLI dependency on a patched compatible 3.x release. Lockfiles are committed; use `npm ci` for reproducible installation.
