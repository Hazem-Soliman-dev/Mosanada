# 🏗️ Mosanada SaaS

[![CI](https://github.com/Hazem-Soliman-dev/mosanada-saas/actions/workflows/ci.yml/badge.svg)](https://github.com/Hazem-Soliman-dev/mosanada-saas/actions/workflows/ci.yml)
[![MIT License](https://img.shields.io/badge/License-MIT-green.svg)](https://opensource.org/licenses/MIT)
[![NestJS](https://img.shields.io/badge/NestJS-v11-red.svg)](https://nestjs.com/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.x-blue.svg)](https://typescriptlang.org/)
[![Prisma](https://img.shields.io/badge/Prisma-v6-2D3748.svg)](https://prisma.io/)
[![PostgreSQL](https://img.shields.io/badge/PostgreSQL-16-336791.svg)](https://www.postgresql.org/)
[![Railway](https://img.shields.io/badge/Deploy-Railway-0B0D0E.svg)](https://railway.app/)

**Multi-tenant SaaS backend** for subscription management with **double-entry bookkeeping**, **deferred revenue recognition**, **partial payments**, **idempotent billing**, and **SaaS analytics**.

Each tenant (company) manages its own team members, plans, customers, subscriptions, invoices, payments, chart of accounts, and financial reports — strictly isolated at the database query level.

---

## 🛠️ Tech Stack

| Layer | Technology |
|-------|-----------|
| Framework | NestJS v11 (Node.js + TypeScript) |
| Database | PostgreSQL (Railway / Neon.tech) |
| ORM | Prisma v6 (`Prisma.Decimal` precision + SQL `groupBy` reports) |
| Auth & RBAC | JWT (Passport + bcrypt) with `ADMIN` / `MEMBER` roles guard |
| Security | Helmet headers, CORS allowlist, `@nestjs/throttler` rate limiting, `ParseUUIDPipe`, startup env validation |
| API Docs | Swagger UI (`/api/docs`), Scalar Interactive Reference (`/api/reference`), OpenAPI 3.0 JSON (`/api/docs-json`) |
| Deploy | Railway (PostgreSQL + Node service, healthcheck at `/api/health`) |
| License | MIT |

---

## 🏛️ Architecture & Double-Entry Flow

### Request & Multi-Tenant Pipeline

```mermaid
flowchart LR
  Req["HTTP Request"] --> Helmet["Helmet + CORS + Throttler"]
  Helmet --> Pipe["ValidationPipe (whitelist + forbidNonWhitelisted)"]
  Pipe --> Jwt["JwtAuthGuard -> @TenantId()"]
  Jwt --> Rbac["RolesGuard (@Roles ADMIN)"]
  Rbac --> Service["Domain Services (Invoices / Payments / Subscriptions)"]
  Service --> Ledger["LedgerService (Double-Entry Invariant + Prisma.Decimal)"]
  Ledger --> Db["PostgreSQL (tenantId indexes + FK Restrict)"]
  Pipe --> Filter["AllExceptionsFilter (Http + Prisma P2002/P2025/P2003)"]
```

### Double-Entry Bookkeeping Lifecycle

```mermaid
flowchart TD
  Inv["POST /api/billing/generate-invoices"] -->|"DR 1002 Accounts Receivable / CR 2001 Deferred Revenue"| AR["Invoice PENDING"]
  AR -->|"PATCH /api/invoices/:id/void (unpaid only)"| Void["DR 2001 Deferred Revenue / CR 1002 AR (VOID)"]
  AR -->|"POST /api/payments (partial or full + Idempotency-Key)"| Pay["DR 1001 Cash / CR 1002 AR"]
  Pay -->|"Remaining > 0"| Partial["PARTIALLY_PAID"]
  Pay -->|"Remaining == 0"| Paid["PAID"]
  AR -->|"POST /api/accounting/recognize-revenue (periodEnd <= asOfDate)"| Rev["DR 2001 Deferred Revenue / CR 4001 Subscription Revenue"]
  Rev --> Reports["Income Statement, Balance Sheet, Trial Balance & SaaS Metrics"]
```

### Key Engineering Decisions

- **Row-Level Multi-Tenancy & Indexes:** Every entity carries `tenantId` with composite indexes (`@@index([tenantId, ...])`), scoped on every query from the JWT `tenantId`.
- **Centralized `LedgerService` & `Prisma.Decimal`:** All journal entries pass through `LedgerService.postJournalEntry`, which enforces `SUM(debit) === SUM(credit)` using `Prisma.Decimal` arithmetic (zero binary floating-point drift).
- **Concurrency & Idempotency:** Invoice generation, revenue recognition (`@@unique([tenantId, referenceType, referenceId])`), payment processing (atomic conditional `updateMany` + `Idempotency-Key` header), and voiding are transaction-safe and idempotent.
- **SQL Aggregation Reports:** Financial statements and trial balances execute single-query SQL `groupBy` aggregations rather than N+1 in-memory scans.
- **Audit-Trail Integrity:** Child financial foreign keys use `ON DELETE RESTRICT`, and plans/customers with existing subscriptions or invoices return `409 Conflict` instead of cascading deletes.

---

## 📦 API Endpoints

| Group | Method & Path | Access | Description |
|-------|---------------|--------|-------------|
| **Health** | `GET /api/health` | Public | Service uptime and PostgreSQL connectivity check |
| **Auth** | `POST /api/auth/register` | Public | Register tenant + `ADMIN` user + seed Chart of Accounts |
| **Auth** | `POST /api/auth/login` | Public | Login and receive JWT (`userId`, `tenantId`, `role`) |
| **Auth** | `GET /api/auth/me` | Auth | Current authenticated user profile & tenant summary |
| **Users** | `POST /api/users` | Admin | Invite/create a tenant user (`ADMIN` or `MEMBER`) |
| **Users** | `GET /api/users` | Admin | Paginated list of tenant team members |
| **Plans** | `POST /api/plans` | Admin | Create subscription plan (`MONTHLY`, `QUARTERLY`, `YEARLY`) |
| **Plans** | `GET /api/plans` | Auth | Paginated list of plans (`?isActive=true\|false`) |
| **Plans** | `GET /api/plans/:id` | Auth | Get plan details |
| **Plans** | `PUT /api/plans/:id` | Admin | Update plan details |
| **Plans** | `DELETE /api/plans/:id` | Admin | Delete unused plan (`409` if subscriptions exist) |
| **Customers** | `POST /api/customers` | Auth | Create customer (normalized unique email per tenant) |
| **Customers** | `GET /api/customers` | Auth | Paginated list of customers (`?search=...`) |
| **Customers** | `GET /api/customers/:id` | Auth | Get customer details |
| **Customers** | `PUT /api/customers/:id` | Auth | Update customer details |
| **Customers** | `DELETE /api/customers/:id` | Auth | Delete unused customer (`409` if subscriptions/invoices exist) |
| **Subscriptions** | `POST /api/subscriptions` | Auth | Subscribe customer to an active plan |
| **Subscriptions** | `GET /api/subscriptions` | Auth | Paginated subscriptions (`?status=...&customerId=...`) |
| **Subscriptions** | `GET /api/subscriptions/:id` | Auth | Get subscription details with invoices |
| **Subscriptions** | `PATCH /api/subscriptions/:id/pause` | Auth | Pause an active subscription |
| **Subscriptions** | `PATCH /api/subscriptions/:id/resume` | Auth | Resume a paused subscription |
| **Subscriptions** | `PATCH /api/subscriptions/:id/change-plan` | Auth | Upgrade/downgrade to another active plan |
| **Subscriptions** | `PATCH /api/subscriptions/:id/cancel` | Auth | Cancel subscription |
| **Billing** | `POST /api/billing/generate-invoices` | Admin | Generate recurring invoices + auto-rollover expired periods |
| **Billing** | `POST /api/billing/mark-overdue` | Admin | Mark past-due invoices as `OVERDUE` |
| **Billing** | `GET /api/invoices` | Auth | Paginated invoices (`?status=...&customerId=...`) with balances |
| **Billing** | `GET /api/invoices/:id` | Auth | Get invoice details with `amountPaid` & `remainingBalance` |
| **Billing** | `PATCH /api/invoices/:id/void` | Admin | Void unpaid invoice & post reversing journal entry |
| **Payments** | `POST /api/payments` | Auth | Record full/partial payment (supports `Idempotency-Key` header) |
| **Payments** | `GET /api/payments` | Auth | Paginated payments (`?invoiceId=...&method=...`) |
| **Accounting** | `GET /api/accounts` | Auth | Chart of accounts |
| **Accounting** | `GET /api/accounts/:id/ledger` | Auth | Account ledger with running balance |
| **Accounting** | `GET /api/journal-entries` | Auth | Paginated journal entries (`?referenceType=...&from=...&to=...`) |
| **Accounting** | `POST /api/accounting/recognize-revenue` | Admin | Idempotent revenue recognition (supports optional `asOfDate`) |
| **Reports** | `GET /api/reports/income-statement` | Auth | Revenue, expenses, and net income for date range |
| **Reports** | `GET /api/reports/balance-sheet` | Auth | Assets, liabilities, equity, and `balanceCheck` as of date |
| **Reports** | `GET /api/reports/trial-balance` | Auth | Per-account debits/credits and `isBalanced` check |
| **Reports** | `GET /api/reports/saas-metrics` | Auth | MRR, ARR, subscription breakdown, churn rate & AR aging |

---

## 🧪 60-Second Interactive Demo Flow

Open **`/api/docs`** (Swagger UI — automatically captures JWT on register/login) or **`/api/reference`** (Scalar):

1. **Register** → `POST /api/auth/register`
2. **Create Plan** (\$500/mo) → `POST /api/plans`
3. **Create Customer** → `POST /api/customers`
4. **Create Subscription** → `POST /api/subscriptions`
5. **Generate Invoices** → `POST /api/billing/generate-invoices` (`AR = $500`, `Deferred Revenue = $500`)
6. **Partial Payment** (\$200 + `Idempotency-Key: pay-1`) → `POST /api/payments` (`PARTIALLY_PAID`, `remainingBalance = $300`)
7. **Final Payment** (\$300 + `Idempotency-Key: pay-2`) → `POST /api/payments` (`PAID`, `Cash = $500`, `AR = $0`)
8. **Recognize Revenue** → `POST /api/accounting/recognize-revenue` with `{ "asOfDate": "2099-01-01T00:00:00.000Z" }` (`Subscription Revenue = $500`, `Deferred Revenue = $0`)
9. **Verify Reports** →
   - `GET /api/reports/balance-sheet` → `balanceCheck: true`
   - `GET /api/reports/trial-balance` → `isBalanced: true`
   - `GET /api/reports/saas-metrics` → `mrr: 500`, `arr: 6000`

---

## 🚀 Local Setup & Verification

```bash
# 1. Clone & install
git clone https://github.com/Hazem-Soliman-dev/mosanada-saas.git
cd mosanada-saas
npm install

# 2. Configure environment
cp .env.example .env
# Set DATABASE_URL and JWT_SECRET (minimum 16 characters)

# 3. Generate Prisma client & run migrations
npx prisma generate
npx prisma migrate dev

# 4. Start development server
npm run start:dev

# 5. Open API Documentation
# Swagger UI: http://localhost:3000/api/docs
# Scalar UI:  http://localhost:3000/api/reference
```

Run tests and production build:

```bash
npm run lint:check
npm test
npm run test:e2e
npm run build
```

---

## 🚂 Deploy on Railway

1. Create a Railway project with a **PostgreSQL** service (or connect an external Neon PostgreSQL URL).
2. Connect your GitHub repository to a Railway Node.js service.
3. Configure environment variables:
   - `DATABASE_URL` — PostgreSQL connection string
   - `JWT_SECRET` — **required**, at least 16 characters
   - `NODE_ENV=production`
   - `CORS_ORIGIN` — optional comma-separated allowed origins (defaults to `*`)
   - `THROTTLE_TTL_MS` / `THROTTLE_LIMIT` — optional rate-limit overrides (defaults `60000` ms / `100` reqs)
4. Set build & start commands:
   - **Build Command:** `npm run build`
   - **Pre-deploy / Migration Command:** `npx prisma migrate deploy`
   - **Start Command:** `npm run start:prod`
5. Set Railway Healthcheck Path to **`/api/health`**.

---

## 📄 License

[MIT](LICENSE) — open source, use freely.
