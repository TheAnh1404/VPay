# VPay — Stellar Soroban Escrow Platform

[![CI](https://img.shields.io/badge/CI-GitHub_Actions-2088FF?logo=githubactions&logoColor=white)](.github/workflows/ci.yml)
[![Node.js](https://img.shields.io/badge/Node.js-%3E%3D24-339933?logo=node.js&logoColor=white)](package.json)
[![Next.js](https://img.shields.io/badge/Next.js-15.5-000000?logo=next.js&logoColor=white)](apps/web/package.json)
[![Rust](https://img.shields.io/badge/Rust-Soroban_SDK_22-000000?logo=rust&logoColor=white)](contracts/Cargo.toml)
[![Stellar](https://img.shields.io/badge/Stellar-Testnet-7D00FF?logo=stellar&logoColor=white)](contracts/README.md)

**VPay** is a two-party physical-goods escrow platform built on **Stellar Testnet** and **Soroban** smart contracts. Sellers create versioned trade terms and share invite links, buyers review terms and lock **USDC** (including VND-quoted FX rate locking) or **XLM** in on-chain escrow via the Varial (Freighter) wallet, and an automated worker reconciles ledger state, shipment milestones, disputes, conditional returns, and settlements.

---

## Overview

Online peer-to-peer commerce for physical goods suffers from counterparty trust gaps: buyers risk paying before shipment, while sellers risk shipping without guaranteed settlement. VPay solves this by coordinating off-chain trade workflows with on-chain Soroban settlement rules:

- **Sellers** draft immutable versioned terms, manage shipment tracking (simulated or HTTPS carrier relay), respond to cancellation/dispute requests, and view multi-wallet financial reports.
- **Buyers** inspect terms and product attachments via tokenized invitations, optionally lock a VND-to-USDC FX quote, fund escrow through Varial SEP-53/XDR signing, track delivery, and confirm release or file disputes within the inspection window.
- **Arbitrators (Resolvers)** review SHA-256-hashed evidence, issue evidence requests, evaluate mutual settlement proposals, and execute on-chain `decide` verdicts (`Refund`, `Release`, `Split`, or conditional `ReturnRequired`).
- **Operators (Admins)** monitor ledger reconciliation, operational alerts, carrier exceptions, user restrictions, support tickets, and system notifications.

---

## Key Features

- **Soroban V2 Escrow Smart Contract (`contracts/escrow`):**
  - Supports Stellar Asset Contract (**USDC**, 7 decimals) and legacy **XLM** escrow instances with `AUTH_REVOCABLE`-safe pull-claim fallback (`claim`).
  - Enforces deadline-based inspection windows, mutual/coordinator-verified cancellations, conditional return workflows, arbitrator assignment, and TTL maintenance (`maintain`).
- **VND-Quoted FX Engine (`apps/api/lib/fx.mjs`):**
  - Multi-source FX aggregation with `BigInt` ceiling rounding, spread/slippage guards, HMAC-signed short-lived quotes, and staleness protection.
- **Dual-Auth & Multi-Wallet Accounts (`apps/api/lib/accounts.mjs`):**
  - Email/password sessions (`scrypt` + `HttpOnly`, `SameSite=Strict` cookies) linked with one or more Varial wallets verified via **SEP-53** message signatures, alongside standalone wallet authentication for operators and resolvers.
- **Real-Time Notifications & HTML Email Delivery (`apps/api/lib/notifications.mjs`, `apps/api/lib/mail.mjs`):**
  - Per-recipient notification inbox with unread/urgent counters, category/priority filters, and targeted buyer invite notifications.
  - Real-time **Server-Sent Events (SSE)** stream (`/api/v1/notifications/stream`) powering in-app toasts, header bell popovers across User/Arbitration/Admin portals, and optional browser notifications.
  - Responsive HTML + plain-text transactional and account emails dispatched via configurable HTTPS mail relay with idempotency keys and exponential backoff retries.
- **Logistics & Carrier Integration (`apps/api/lib/logistics.mjs`, `apps/api/lib/carrier-booking.mjs`):**
  - Outbound and return shipment tracking with built-in simulator or HMAC-SHA256-signed HTTPS carrier relay and booking quote webhooks.
- **Background Reconciliation Worker (`apps/api/worker.mjs`):**
  - Polls Soroban RPC (`getTransaction` / `getLedgerEntries` with fallback RPC failover), settles expired inspection deadlines, escalates overdue reviews, processes carrier events, sends 24h deadline reminders, and delivers queued emails.

---

## Architecture & Tech Stack

```mermaid
flowchart LR
  BuyerSeller["Web Portals<br/>(Next.js 15 / React 19 / Varial SDK)"] -->|"/api/v1/* (Same-Origin Proxy + SSE)"| WebProxy["apps/web<br/>App Router Proxy"]
  WebProxy -->|"HTTP / SSE"| API["apps/api<br/>Node.js 24 Route Handlers"]
  API <--> DB[("PostgreSQL 17<br/>or SQLite WAL")]
  Worker["apps/api/worker.mjs<br/>Background Reconciler"] <--> DB
  API -->|"Prepare / Submit XDR"| Stellar["Stellar Testnet<br/>Soroban RPC & Horizon"]
  Worker -->|"Reconcile / Maintain / Settle"| Stellar
  Worker -->|"HTTPS JSON + Idempotency"| Relays["Optional External Relays<br/>Mail / Identity / Carrier"]
```

| Layer | Technologies & Libraries |
| --- | --- |
| **Frontend (`apps/web`)** | Next.js 15.5 (App Router), React 19, TypeScript 5.8, Tailwind CSS 3.4, Radix UI, Lucide React, `@stellar/varial-sdk` |
| **Backend API & Worker (`apps/api`)** | Node.js `>=24` (ESM), Next.js 15.5 Route Handlers, `@stellar/stellar-sdk` 13.3, PostgreSQL (`pg` 8.23) & built-in `node:sqlite` (WAL) |
| **Smart Contracts (`contracts/escrow`)** | Rust (Edition 2021, `wasm32v1-none`), `soroban-sdk` 22.0.0 |
| **Infrastructure & CI/CD** | Docker multi-stage builds, Docker Compose (`postgres:17-alpine`), GitHub Actions |

---

## Project Structure

```text
VPay/
├── .github/workflows/          # CI, Soroban contract build/test, and Testnet CD workflows
├── apps/
│   ├── api/                    # Backend REST/SSE API, business logic, DB layer & worker
│   │   ├── app/api/v1/         # Catch-all Next.js Route Handler entrypoint
│   │   ├── lib/                # Core modules (deals, payments, notifications, mail, fx, logistics, stellar, db)
│   │   ├── scripts/            # Database migration runner (migrate.mjs)
│   │   ├── tests/              # Node test runner suites (escrow, usdc-fx, notifications, varial)
│   │   ├── Dockerfile          # Multi-stage container image for API & Worker
│   │   └── worker.mjs          # Standalone background reconciliation & delivery worker
│   └── web/                    # Frontend web application (User, Seller, Arbitrator & Admin portals)
│       └── src/
│           ├── app/            # App Router pages (/app, /arbitration, /admin, /join, /checkout) + /api/v1 proxy
│           ├── components/     # UI primitives, layout shells & domain feature views
│           ├── lib/            # BigInt asset/VND formatters, route helpers & wallet utilities
│           ├── services/       # API & Varial wallet client services
│           └── types/          # Shared TypeScript interfaces
├── contracts/                  # Soroban smart contract workspace
│   ├── escrow/src/             # Escrow contract source (lib.rs) and unit tests (test.rs)
│   ├── scripts/                # Testnet USDC/SAC escrow deployment script
│   └── tests/                  # End-to-end Testnet smoke scenarios
├── scripts/                    # Monorepo dev orchestrator (dev-all.mjs & Windows job cleanup)
├── docker-compose.yml          # Full-stack local orchestration (postgres, api, worker, web)
└── package.json                # npm workspaces configuration & root scripts
```

---

## Getting Started

### Prerequisites

- **Node.js** `>= 24.0.0` and **npm**
- **Rust** toolchain (`1.88.0` in CI) with `wasm32v1-none` target *(only required for building/testing Soroban contracts)*
- **Docker** & **Docker Compose** *(optional, for containerized deployment)*

### Installation

1. Clone the repository and install workspace dependencies:

```bash
git clone https://github.com/TheAnh1404/VPay.git
cd VPay
npm ci
```

2. Create local environment files from the provided templates:

```bash
cp apps/api/.env.example apps/api/.env.local
cp apps/web/.env.example apps/web/.env.local
```

### Configuration

Configure `apps/api/.env.local` and `apps/web/.env.local` using safe placeholders below. Leave `DATABASE_URL` empty to use the built-in SQLite WAL database (`apps/api/data/vpay.sqlite`), or provide a PostgreSQL connection string for multi-container deployments.

#### Backend & Worker (`apps/api/.env.local`)

| Variable | Description | Example / Placeholder |
| --- | --- | --- |
| `VPAY_ORIGIN` | Public origin of the web app | `http://localhost:3000` |
| `DATABASE_URL` | PostgreSQL DSN (empty uses local SQLite) | `postgres://user:password@localhost:5432/vpay` |
| `VPAY_DB` | SQLite file path when `DATABASE_URL` is unset | `./data/vpay.sqlite` |
| `STELLAR_NETWORK_PASSPHRASE` | Stellar network passphrase | `Test SDF Network ; September 2015` |
| `STELLAR_RPC_URL` | Primary Soroban RPC endpoint | `https://soroban-testnet.stellar.org` |
| `STELLAR_RPC_FALLBACK_URL` | Optional failover Soroban RPC URL | `https://your-fallback-rpc.example` |
| `STELLAR_HORIZON_URL` | Stellar Horizon endpoint | `https://horizon-testnet.stellar.org` |
| `VPAY_USDC_ISSUER` | Testnet USDC issuer public key (`G...`) | `YOUR_TESTNET_USDC_ISSUER_PUBLIC_KEY` |
| `SOROBAN_ESCROW_CONTRACT_ID_USDC` | Deployed USDC Soroban escrow contract ID (`C...`) | `YOUR_USDC_ESCROW_CONTRACT_ID` |
| `SOROBAN_ESCROW_CONTRACT_ID_XLM_LEGACY` | Optional legacy XLM contract ID for read-only reconciliation | `YOUR_LEGACY_XLM_CONTRACT_ID` |
| `VPAY_ESCROW_CONTRACTS` | Optional JSON contract registry (overrides single IDs) | `[{"contractId":"C...","assetCode":"USDC",...}]` |
| `VPAY_ADMIN_ADDRESS` | Admin Stellar public key (`G...`) | `YOUR_ADMIN_PUBLIC_KEY` |
| `VPAY_COORDINATOR_SECRET` | Coordinator Stellar secret key (`S...`) | `YOUR_COORDINATOR_SECRET_KEY` |
| `VPAY_FX_MODE` | FX rate mode (`demo` or live aggregator) | `demo` |
| `VPAY_QUOTE_SECRET` | HMAC secret (`>= 32` chars) for quote signing | `YOUR_32_CHAR_RANDOM_QUOTE_SECRET` |
| `VPAY_LOGISTICS_SECRET` | HMAC secret (`>= 32` chars) for logistics webhook | `YOUR_32_CHAR_RANDOM_LOGISTICS_SECRET` |
| `VPAY_WORKER_SECRET` | Bearer secret (`>= 32` chars) for `POST /api/v1/worker/tick` | `YOUR_32_CHAR_RANDOM_WORKER_SECRET` |
| `VPAY_MAIL_RELAY_URL` | Optional HTTPS mail relay endpoint | `https://mail-relay.example.com/send` |
| `VPAY_MAIL_RELAY_TOKEN` | Bearer token (`>= 32` chars) for mail relay | `YOUR_32_CHAR_MAIL_RELAY_TOKEN` |
| `VPAY_EMAIL_TOKEN_SECRET` | HMAC secret (`>= 32` chars) for email verification/reset links | `YOUR_32_CHAR_EMAIL_TOKEN_SECRET` |
| `VPAY_IDENTITY_RELAY_URL` | Optional HTTPS KYC relay endpoint | `https://kyc-relay.example.com` |
| `VPAY_IDENTITY_RELAY_TOKEN` | Bearer token (`>= 32` chars) for KYC relay | `YOUR_32_CHAR_IDENTITY_TOKEN` |
| `VPAY_IDENTITY_HOSTED_ORIGIN` | Allowed HTTPS origin for hosted KYC flow | `https://kyc.example.com` |
| `VPAY_CARRIER_RELAY_URL` | Optional HTTPS carrier relay URL | `https://carrier-relay.example.com` |
| `VPAY_CARRIER_RELAY_TOKEN` | Bearer token for carrier relay | `YOUR_CARRIER_RELAY_TOKEN` |
| `VPAY_CARRIER_WEBHOOK_SECRET` | HMAC secret (`>= 32` chars) for incoming carrier callbacks | `YOUR_32_CHAR_CARRIER_WEBHOOK_SECRET` |
| `VPAY_CARRIER_BOOKING_URL` | Optional HTTPS carrier quote/booking endpoint | `https://carrier-booking.example.com` |
| `VPAY_MUTUAL_SETTLEMENT` | Enable mutual dispute settlement proposals (`0` or `1`) | `0` |

#### Frontend (`apps/web/.env.local`)

| Variable | Description | Example / Placeholder |
| --- | --- | --- |
| `VPAY_API_ORIGIN` | Internal backend URL used by `/api/v1/*` proxy | `http://localhost:4000` |
| `NEXT_PUBLIC_STELLAR_NETWORK` | Target Stellar network label | `TESTNET` |
| `NEXT_PUBLIC_SOROBAN_ESCROW_CONTRACT_ID` | Optional client contract override | `YOUR_ESCROW_CONTRACT_ID` |
| `NEXT_PUBLIC_VARIAL_SDK_URL` | Optional custom Varial SDK script URL | `https://unpkg.com/@stellar/varial-sdk@7.0.0/build/index.min.js` |

### Running the Project

#### Development Mode (Recommended)

Start the API (`:4000`), background worker, and web frontend (`:3000`) together from the repository root:

```bash
npm run dev:all
```

Or run each process in a separate terminal:

```bash
npm run dev:api
npm run worker:api
npm run dev:web
```

#### Production Build

```bash
npm run build:api
npm run build:web
```

> **Windows Note:** If Next.js encounters child-process `spawn EPERM` errors during `build:web`, run the two-phase build with a single worker thread:
> ```powershell
> $env:VPAY_BUILD_THREADS = '1'
> npm run build:phased --workspace=apps/web
> ```

#### Docker Compose

Run PostgreSQL, API, Worker, and Web via Docker Compose:

```bash
docker compose up --build -d
docker compose ps
```

To run with shared SQLite (`/data/vpay.sqlite`) without PostgreSQL:

```bash
DATABASE_URL="" docker compose up --build -d --no-deps api worker web
```

---

## Usage & Key Workflows

### API Endpoints (`/api/v1`)

All frontend requests go through the same-origin proxy at `http://localhost:3000/api/v1/*` (forwarding to `http://localhost:4000/api/v1/*`) to preserve `HttpOnly` session cookies and SSE streams.

- **Health & Policy:** `GET /api/v1/health`, `GET /api/v1/policy`
- **Authentication & Wallets:** `POST /api/v1/auth/register`, `POST /api/v1/auth/login`, `POST /api/v1/auth/wallet/challenge`, `POST /api/v1/auth/wallet/verify`, `GET /api/v1/me`
- **Invites & Escrow Lifecycle:**
  - `GET /api/v1/invites/:token`, `POST /api/v1/invites/:token/accept`
  - `POST /api/v1/transactions`, `POST /api/v1/transactions/:id/invite`, `POST /api/v1/transactions/:id/quotes`
  - `POST /api/v1/transactions/:id/prepare`, `POST /api/v1/transactions/:id/submit`, `POST /api/v1/transactions/:id/reconcile`
  - `POST /api/v1/transactions/:id/shipment`, `POST /api/v1/transactions/:id/evidence`, `POST /api/v1/transactions/:id/notes`
- **Notifications & Preferences:**
  - `GET /api/v1/notifications/inbox`, `GET /api/v1/notifications/unread-count`, `GET /api/v1/notifications/stream` (SSE)
  - `POST /api/v1/notifications/:id/read`, `POST /api/v1/notifications/read-all`, `POST /api/v1/notifications/test-email`
  - `GET / POST /api/v1/notification-preferences`
- **Admin & Worker:**
  - `GET /api/v1/admin/dashboard`, `POST /api/v1/admin/alerts`, `POST /api/v1/admin/notifications/send`, `GET /api/v1/admin/notifications/deliveries`
  - `POST /api/v1/worker/tick` (requires `Authorization: Bearer <VPAY_WORKER_SECRET>`)

### Deploying & Smoke-Testing the Soroban Contract

Build the contract and deploy to Stellar Testnet:

```bash
cd contracts
rustup target add wasm32v1-none
cargo build --workspace --locked --target wasm32v1-none --release
cd ..
npm --workspace=apps/api run deploy:usdc:testnet -- --check
npm --workspace=apps/api run deploy:usdc:testnet
```

Run Testnet smoke scenarios (`release`, `vnd-quoted`, `expiry`, `cancel`, `split`, `refund`, `return`, `return-dispute`):

```bash
npm --workspace=apps/api run smoke:testnet -- vnd-quoted
```

---

## Testing & Verification

Run the API unit and integration test suites (uses isolated temporary SQLite databases and mocked Stellar/relay doubles):

```bash
npm run test:api
```

Run frontend static typechecking and linting:

```bash
npm run typecheck:web
npm run lint:web
```

Run Soroban smart contract unit tests:

```bash
cd contracts
cargo test --workspace --locked
```

Verify database migrations against your configured database:

```bash
npm --workspace=apps/api run db:migrate
```

---

## Additional Documentation

- [API, Relays, and Reconciliation Guide](apps/api/README.md)
- [Soroban Escrow Contract Specification](contracts/README.md)

---

## Contributing & License

1. Fork the repository and create a feature branch from `main`.
2. Ensure `npm run test:api`, `npm run typecheck:web`, `npm run lint:web`, and `cargo test --workspace --locked` (when modifying `contracts/`) pass before opening a pull request.
3. Never commit `.env*` files, private keys, or database snapshots.

The Soroban contract workspace (`contracts/Cargo.toml`) is licensed under the **MIT** license; the root monorepo package is marked `"private": true` and does not currently include a standalone `LICENSE` file.
