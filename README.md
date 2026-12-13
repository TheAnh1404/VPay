<!-- TODO: Add hero banner (recommended 1280x640) -->

<div align="center">

# VPay

**Two-way peer-to-peer escrow for physical commerce, powered by Stellar Soroban.**

[![CI](https://img.shields.io/github/actions/workflow/status/TheAnh1404/VPay/ci.yml?branch=main&style=for-the-badge&logo=githubactions&logoColor=white&label=CI)](.github/workflows/ci.yml)
[![Next.js](https://img.shields.io/badge/Next.js-15.5-000000?style=for-the-badge&logo=next.js&logoColor=white)](apps/web/package.json)
[![React](https://img.shields.io/badge/React-19-20232A?style=for-the-badge&logo=react&logoColor=61DAFB)](apps/web/package.json)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.8-3178C6?style=for-the-badge&logo=typescript&logoColor=white)](apps/web/package.json)
[![Node.js](https://img.shields.io/badge/Node.js-%3E%3D24-339933?style=for-the-badge&logo=node.js&logoColor=white)](package.json)
[![Rust](https://img.shields.io/badge/Soroban_SDK-22.0-000000?style=for-the-badge&logo=rust&logoColor=white)](contracts/Cargo.toml)
[![PostgreSQL](https://img.shields.io/badge/PostgreSQL-17-4169E1?style=for-the-badge&logo=postgresql&logoColor=white)](docker-compose.yml)
[![License](https://img.shields.io/badge/Contracts_License-MIT-16865B?style=for-the-badge)](contracts/Cargo.toml)

[Features](#-key-features) • [Preview](#-preview--showcase) • [Architecture](#-system-architecture) • [Tech Stack](#-tech-stack) • [Getting Started](#-getting-started) • [Project Structure](#-project-structure)

</div>

---

## Overview

Peer-to-peer online transactions for physical goods face a fundamental trust gap: buyers hesitate to pay before delivery, and sellers risk shipping without guaranteed settlement. **VPay** bridges that gap by pairing structured off-chain trade workflows (invitations, carrier milestones, evidence hashing, and dispute mediation) with non-custodial **Soroban** smart contracts on **Stellar Testnet**.

Funds remain locked in an on-chain escrow vault until delivery is verified and the inspection window closes—protecting buyers, sellers, community jurors, and resolvers with deterministic settlement rules.

---

## Key Features

- **Soroban V2 Escrow & Pull-Claim Safety (`contracts/escrow`):** Supports **USDC** (Stellar Asset Contract, 7 decimals) alongside legacy read-only XLM escrow reconciliation, enforcing inspection deadlines, mutual cancellations, conditional returns, and `AUTH_REVOCABLE`-safe fallback claims.
- **VND-Quoted FX Lock Engine:** Aggregates market rates with pure `BigInt` ceiling math, spread/slippage guards, and HMAC-signed short-lived quotes so sellers can list in VND while settling in USDC.
- **Two-Tier Dispute & 9-Member Community Jury (`contracts/jury`):** Combines SHA-256-hashed evidence verification (with in-browser integrity checks), mutual settlement proposals, a stake-backed 9-juror community panel, and dedicated Arbitrator execution portals.
- **Unified Stitch Light Multi-Portal Web App (`apps/web`):** Role-aware workspace for Buyers and Sellers (interactive 3D landing showcase, 3-step buyer checkout, escrow creation wizard, finance receipts) plus isolated **Arbitration** and **Admin Operations** consoles with proactive 10-minute session freshness guards.
- **Dual Authentication & Multi-Wallet Binding:** Combines email/password sessions (`scrypt` + `HttpOnly`, `SameSite=Strict` cookies) with one or more Varial wallets verified via **SEP-53** message signatures, alongside wallet-only authentication for resolvers and operators.
- **Real-Time Notifications & Logistics Automation (`apps/api/worker.mjs`):** Streams live updates via **Server-Sent Events (SSE)**, dispatches idempotent transactional emails, tracks outbound/return shipments (simulator or HMAC-signed HTTPS carrier relay), and runs continuous Soroban ledger reconciliation.

---

## Preview / Showcase

> [!NOTE]
> Add captured screenshots to `docs/images/` using the paths below to activate the visual showcase grid. Recommended captures:
> 1. `landing-3d.png` — Interactive 3D Isometric Escrow Vault landing page (`/`)
> 2. `buyer-checkout.png` — 3-step buyer join, preflight checklist & USDC/VND quote lock (`/checkout/[id]`)
> 3. `workspace-dashboard.png` — User Action Centre, unified transactions & dispute stepper (`/app/dashboard`)
> 4. `arbitration-console.png` — Arbitrator SLA queue & two-sided financial confirmation (`/arbitration/cases`)

| 3D Landing & Trust Showcase | 3-Step Buyer Checkout |
| :---: | :---: |
| ![VPay 3D Landing Preview](./docs/images/landing-3d.png) | ![VPay Buyer Checkout Preview](./docs/images/buyer-checkout.png) |
| **User Workspace & Disputes** | **Arbitration & Admin Console** |
| ![VPay Workspace Dashboard Preview](./docs/images/workspace-dashboard.png) | ![VPay Arbitration Console Preview](./docs/images/arbitration-console.png) |

---

## System Architecture

```mermaid
flowchart LR
  User["Web Portals<br/>(User / Buyer / Arbitrator / Admin)"] -->|"Same-Origin Proxy & SSE (/api/v1/*)"| Web["apps/web<br/>Next.js 15 App Router"]
  Web -->|"HTTP / SSE"| API["apps/api<br/>REST & Auth Route Handlers"]
  API <--> DB[("PostgreSQL 17<br/>or SQLite WAL")]
  Worker["apps/api/worker.mjs<br/>Reconciler & Delivery Worker"] <--> DB
  API -->|"Prepare / Submit XDR"| Stellar["Stellar Testnet<br/>Soroban RPC & Horizon"]
  Worker -->|"Reconcile / Maintain TTL / Settle"| Stellar
  Stellar <--> Contracts["Soroban Contracts<br/>Escrow V2 & Jury"]
  Worker -->|"HTTPS JSON + HMAC / Idempotency"| Relays["External Relays (Optional)<br/>Mail / KYC / Carrier"]
```

### Component Interaction

1. **Same-Origin Frontend & Proxy (`apps/web`):** Serves the Stitch Light UI and proxies `/api/v1/*` calls to `apps/api` so `HttpOnly` session cookies and real-time SSE notification streams work seamlessly on a single origin.
2. **API & Domain Engine (`apps/api`):** Validates trade terms, generates short-lived FX quotes, verifies SEP-53 wallet signatures, builds Soroban XDR payloads for client-side Varial signing, and records immutable audit logs.
3. **Background Reconciler (`worker.mjs`):** Polls Soroban RPC (with automatic fallback RPC failover), reconciles ledger entries, triggers expired inspection settlements, processes carrier webhooks, extends contract TTLs, and delivers queued emails.
4. **Soroban Contracts (`contracts/escrow`, `contracts/jury`):** Enforce deterministic fund custody, revision-checked arbitration verdicts, conditional return locks, pull-claim recovery, and jury staking/reward distribution.

---

## Tech Stack

| Layer | Technologies |
| :--- | :--- |
| **Frontend** | Next.js 15.5 (App Router), React 19, TypeScript 5.8, Tailwind CSS 3.4, Radix UI, Lucide React, CSS-3D |
| **Backend & Worker** | Node.js `>=24` (ESM), Next.js 15.5 Route Handlers, `@stellar/stellar-sdk` 13.3 |
| **Smart Contracts** | Rust (Edition 2021, `wasm32v1-none`), `soroban-sdk` 22.0.0 |
| **Database** | PostgreSQL 17 (`pg` 8.23) or built-in Node.js SQLite (`node:sqlite` WAL mode) |
| **Infrastructure & CI/CD** | Docker multi-stage builds, Docker Compose, GitHub Actions (API, Web, Docker, Soroban CI/CD) |

---

## Getting Started

### Prerequisites

- **Node.js** `>= 24.0.0` and **npm**
- **Rust** toolchain with `wasm32v1-none` target *(only required if building or modifying Soroban smart contracts)*
- **Docker** & **Docker Compose** *(optional, for containerized Postgres + full-stack orchestration)*

### Installation

1. **Clone the repository and install workspace dependencies:**

```bash
git clone https://github.com/TheAnh1404/VPay.git
cd VPay
npm ci
```

2. **Create local environment files from the templates:**

```bash
cp apps/api/.env.example apps/api/.env.local
cp apps/web/.env.example apps/web/.env.local
```

### Environment Configuration

Leave `DATABASE_URL` empty for zero-setup local development with SQLite WAL (`apps/api/data/vpay.sqlite`), or point it to PostgreSQL for multi-container runs.

<details>
<summary><strong>Sanitized Environment Variables — Backend & Worker (<code>apps/api/.env.local</code>)</strong></summary>

```dotenv
# Web & Database
VPAY_ORIGIN=http://localhost:3000
# Leave DATABASE_URL empty to use SQLite fallback (VPAY_DB)
DATABASE_URL=postgresql://user:password@localhost:5432/vpay
VPAY_DB=./data/vpay.sqlite

# Stellar Testnet & Soroban Contracts
STELLAR_NETWORK_PASSPHRASE="Test SDF Network ; September 2015"
STELLAR_RPC_URL=https://soroban-testnet.stellar.org
STELLAR_RPC_FALLBACK_URL=
STELLAR_HORIZON_URL=https://horizon-testnet.stellar.org
VPAY_USDC_ISSUER=<YOUR_TESTNET_USDC_ISSUER_PUBLIC_KEY>
SOROBAN_ESCROW_CONTRACT_ID_USDC=<YOUR_USDC_ESCROW_CONTRACT_ID>
SOROBAN_ESCROW_CONTRACT_ID_XLM_LEGACY=
SOROBAN_JURY_CONTRACT_ID=<YOUR_JURY_CONTRACT_ID>

# Operator & Coordinator Keys (Testnet only — never commit real keys)
VPAY_ADMIN_ADDRESS=<YOUR_ADMIN_PUBLIC_KEY>
VPAY_COORDINATOR_SECRET=<YOUR_COORDINATOR_SECRET_KEY>
VPAY_TESTNET_DEPLOYER_SECRET=<YOUR_DEPLOYER_SECRET_KEY>

# FX & Security Secrets (generate >= 32 random chars per secret)
VPAY_FX_MODE=demo
VPAY_FX_DEMO_RATE=25450
VPAY_QUOTE_SECRET=<YOUR_32_CHAR_RANDOM_QUOTE_SECRET>
VPAY_LOGISTICS_SECRET=<YOUR_32_CHAR_RANDOM_LOGISTICS_SECRET>
VPAY_WORKER_SECRET=<YOUR_32_CHAR_RANDOM_WORKER_SECRET>
VPAY_JURY_SEAL_SECRET=<YOUR_32_CHAR_RANDOM_JURY_SEAL_SECRET>
VPAY_EMAIL_TOKEN_SECRET=<YOUR_32_CHAR_RANDOM_EMAIL_TOKEN_SECRET>

# Optional HTTPS Relays (Mail, KYC Identity, Carrier)
VPAY_MAIL_RELAY_URL=
VPAY_MAIL_RELAY_TOKEN=<YOUR_MAIL_RELAY_TOKEN>
VPAY_IDENTITY_RELAY_URL=
VPAY_IDENTITY_RELAY_TOKEN=<YOUR_IDENTITY_RELAY_TOKEN>
VPAY_IDENTITY_HOSTED_ORIGIN=
VPAY_CARRIER_RELAY_URL=
VPAY_CARRIER_RELAY_TOKEN=<YOUR_CARRIER_RELAY_TOKEN>
VPAY_CARRIER_WEBHOOK_SECRET=<YOUR_CARRIER_WEBHOOK_SECRET>
VPAY_CARRIER_BOOKING_URL=

# Feature Flags
VPAY_MUTUAL_SETTLEMENT=0
```

</details>

<details>
<summary><strong>Sanitized Environment Variables — Frontend (<code>apps/web/.env.local</code>)</strong></summary>

```dotenv
# Internal API origin for /api/v1/* same-origin proxy (use http://api:4000 in Docker)
VPAY_API_ORIGIN=http://localhost:4000

# Public Stellar client hints (runtime policy is also served by /api/v1/policy)
NEXT_PUBLIC_STELLAR_NETWORK=TESTNET
NEXT_PUBLIC_SOROBAN_ESCROW_CONTRACT_ID=
NEXT_PUBLIC_VARIAL_SDK_URL=
```

</details>

### Running the Application

#### Development Mode

Start the API (`:4000`), background worker, and web frontend (`:3000`) concurrently from the root:

```bash
npm run dev:all
```

Or run each service in its own terminal:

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

> [!TIP]
> On Windows environments where Next.js hits `spawn EPERM` child-process limits during `build:web`, use the single-thread phased build:
> ```powershell
> $env:VPAY_BUILD_THREADS = '1'
> npm run build:phased --workspace=apps/web
> ```

#### Docker Compose

Run PostgreSQL, API, Worker, and Web together:

```bash
docker compose up --build -d
docker compose ps
```

To run with shared SQLite instead of PostgreSQL:

```bash
DATABASE_URL="" docker compose up --build -d --no-deps api worker web
```

### Verification & Contract Deployment

```bash
# API unit & integration tests (isolated temp SQLite + mocked doubles)
npm run test:api

# Frontend static checks
npm run typecheck:web
npm run lint:web

# Database migrations
npm --workspace=apps/api run db:migrate

# Soroban smart contract unit tests & WASM build
cd contracts
rustup target add wasm32v1-none
cargo test --workspace --locked
cargo build --workspace --locked --target wasm32v1-none --release
```

<details>
<summary><strong>Deploying & Smoke-Testing on Stellar Testnet</strong></summary>

```bash
# Verify configuration & deploy USDC SAC escrow contract
npm --workspace=apps/api run deploy:usdc:testnet -- --check
npm --workspace=apps/api run deploy:usdc:testnet

# Deploy 9-juror contract
npm --workspace=apps/api run deploy:jury:testnet

# Run Testnet smoke scenarios (release, vnd-quoted, expiry, cancel, split, refund, return, return-dispute)
npm --workspace=apps/api run smoke:testnet -- vnd-quoted
```

</details>

---

## Project Structure

```text
VPay/
├── .github/workflows/          # CI, Soroban contract build/test, and Testnet CD workflows
├── apps/
│   ├── api/                    # Backend REST/SSE API, FX/logistics/mail domain modules & worker
│   │   ├── app/api/v1/         # Next.js Route Handler entrypoint
│   │   ├── lib/                # Core domain logic (deals, payments, notifications, fx, db)
│   │   ├── scripts/            # Database migration runner (migrate.mjs)
│   │   ├── tests/              # Node test suites
│   │   └── worker.mjs          # Background Soroban reconciliation & relay delivery worker
│   └── web/                    # Frontend multi-portal application (Stitch Light UI)
│       ├── public/images/      # Static illustrations and vault visual assets
│       └── src/
│           ├── app/            # App Router pages (/app, /arbitration, /admin, /join, /checkout)
│           ├── components/     # UI primitives, shared components, layout shells & domain views
│           ├── lib/            # BigInt asset/VND formatters, terminology, errors & route helpers
│           ├── services/       # API proxy & Varial wallet integration
│           └── types/          # Shared TypeScript interfaces
├── contracts/                  # Rust Soroban smart contract workspace
│   ├── escrow/                 # Escrow V2 contract (USDC SAC + legacy XLM reconciliation)
│   ├── jury/                   # 9-juror staking & settlement contract
│   ├── scripts/                # Testnet deployment scripts
│   └── tests/                  # End-to-end Testnet smoke scenarios
├── scripts/                    # Monorepo dev orchestrator (dev-all.mjs)
├── docker-compose.yml          # Full-stack local orchestration (postgres, api, worker, web)
└── package.json                # npm workspaces configuration & root scripts
```

Further component docs: [API, Relays & Reconciliation Guide](apps/api/README.md) · [Soroban Escrow Contract Specification](contracts/README.md).

---

## Contributing & License

### Contributing

1. Fork the repository and create a branch from `main`.
2. Verify all checks pass before opening a pull request:
   - `npm run test:api`
   - `npm run typecheck:web`
   - `npm run lint:web`
   - `cargo test --workspace --locked` *(when modifying `contracts/`)*
3. Never commit `.env*` files, private keys, or database snapshots.

### License

The Soroban smart contract workspace ([contracts/Cargo.toml](contracts/Cargo.toml)) is licensed under the **MIT** license. The root monorepo packages (`apps/web`, `apps/api`) are currently marked `"private": true` with no standalone root `LICENSE` file.
