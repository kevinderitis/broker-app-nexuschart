# NEXUSCHART: architecture and technical decisions

**Status:** phases 0–10 implemented and validated by the user; phase 11 in implementation. Phases 12–13 pending.

**Updated:** 2026-11-30

## 1. Scope and limits

NEXUSCHART will be an independent platform for account management, internal position simulation and CRM operations. It is not a broker: it does not execute real orders or connect to brokers, exchanges, payment gateways or blockchains. Buys and sells in the application represent internal positions. External market prices only feed charts and authorized internal calculations.

The customer portal and the administrative CRM will be separate frontend applications. They will share a modular backend API and a single MongoDB database. Business logic and authorization will reside in the backend; future mobile applications and integrations can use the same API.

## 2. Repository status

The repository already contains an application under development organized as an npm monorepo: `apps/api` (NestJS/Mongoose), `apps/crm` (React/Vite) and `apps/portal` (React/Vite). This document describes the implemented architecture and pending decisions, not just an initial proposal.

The CRM and portal are separate frontends, with a shared API and database. Logic and access rules belong to the API. Functional status by phase is maintained in `docs/roadmap.md`: phase 7 is the current phase until the user confirms the portal and CRM review; phase 8 is next.

## 3. Proposed architecture

### Applications

- **Customer portal:** React, TypeScript, Vite and React Router.
- **Internal CRM:** a separate React application with its own navigation and permissions.
- **API:** NestJS with TypeScript, versioned REST, domain modules and input validation.
- **Persistence:** MongoDB with Mongoose. One database; collections segregated by domain and explicit references.
- **Infrastructure:** independent per-environment configurations, secrets in environment variables, Docker and structured logs. Do not include secrets in the repository.

Frontend separation is not a security boundary: every endpoint must authorize the action and the data scope. Authorization will combine roles and granular permissions with assignment scope (team/customer). Authenticated customer access will be limited to their own records.

### Backend modules

Implemented modules: `auth`, `account-management` (users, accounts and levels), `ledger`, `crm`, `leads` (assignment and teams), `positions`, `risk` and `audit`. `market-data`, `communications`, `notifications` and `admin-access` are future phases. Main collections include `users`, `accounts`, account levels, ledger entries, CRM notes, positions, risk alerts and audit events. Frontends query the API and do not access MongoDB directly.

### Financial data and auditing

- Use exact decimal amounts (for example, `Decimal128` with explicit currency), never binary `float` for money.
- The ledger will be append-only: every credit, debit or adjustment generates a persistent entry. A correction is recorded as a compensating movement referencing the original; the original movement is never deleted or overwritten.
- Administrative operations on customers, accounts and levels leave append-only events with actor, role, subject, action, correlation and result. Passwords and tokens are not recorded.
- Balance mutations must be atomic, idempotent and audited. The balance must be derived from the ledger or maintained as a reconcilable projection within a MongoDB transaction when the topology allows it.
- Phase 3 keeps `accounts.balance` as a current balance projection updated alongside the entry and audit in a single transaction. MongoDB must therefore run as a Replica Set, even in local development.
- Internal CRM notes are stored in `customer_notes` as append-only records. The portal has no endpoints to read them; the CRM timeline combines those notes with successful audit events for the customer and their account.
- Audit events record actor, affected subject, action, UTC date/time, result and sufficient context. Do not store passwords, tokens or secrets in logs.
- Administrative impersonation will be an explicit, revocable temporary session linked to the administrator and customer. The record will include start, end/duration, reason and actions performed. The session retains the customer role and allows everything that customer can do; it still attributes actions to the administrator. It never exposes or reuses the customer password.

The API preserves `accounts.balance` as a projection and updates the balance alongside the ledger entry in a transaction. Entries use an idempotency key; corrections point to the original movement. Normal movements do not share a null value in the unique `correctionOf` index.

### Risk and positions

Positions are internal records, not executable exchange orders. Phase 6 persists opening, modifications, closing, Stop Loss/Take Profit and reference prices in their own collection; actions are audited and P/L is computed with scaled decimals. Until market data is integrated in phase 8, the reference price is managed manually.

Phase 7 computes equity, used margin, free margin and margin level. Thresholds inherited by level or overridden per account generate `Margin Warning`, `Margin Call` and `Critical Margin`; the order must be `warning > call > critical`. The backend monitor checks accounts periodically and retains transitions in `risk_alerts`. Calculations use available reference prices and do not convert currencies. No automatic liquidation is implemented.

An account's status (`ACTIVE`, `SUSPENDED` or `CLOSED`) governs its trading operations, but must not remove the customer's access to profile information, balance, limits or history. Own-account, ledger and risk queries identify the link by `userId` first; status is presented as account data and is not used as an existence filter.

**Pending validation for phase 7:** verify in a customer session that the portal shows account information, balance, limits and movements; verify in the CRM saving individual limits and reviewing the calculation/alerts. The API build was performed after the last account-query changes; functional acceptance still depends on user review.

### Market data and charts

CoinGecko integration will sit behind a backend adapter with server-only keys, caching, rate limits, error handling and visible attribution. The Demo API is suitable for development, but official documentation states it does not include commercial rights for a sold product; those rights require a paid plan. The Demo plan currently publishes 10,000 monthly calls/credits and 100 calls per minute. Availability and historical granularity depend on endpoint and plan: the actually returned interval must be communicated, and missing data must not be simulated.

**Recommended decision for charts:** TradingView Lightweight Charts. Its license is Apache 2.0 and permits commercial use under its terms; the documentation requires including the NOTICE notice and attributing/linking TradingView on a public page (the chart's attribution logo may satisfy the link). ECharts (Apache 2.0) is an alternative if the required experience exceeds Lightweight Charts' financial capabilities. Three.js is not necessary for conventional 2D financial charts and would increase interaction/accessibility effort.

## 4. Security strategy

- Short-lived access JWT and rotating refresh tokens stored securely (server-side hash; `HttpOnly`, `Secure`, `SameSite` cookie where applicable), revocable per session.
- Passwords with Argon2id or bcrypt with parameters reviewed at implementation time.
- Initial roles: `MANAGER`, `TEAM_LEADER`, `OPERATOR` for the CRM and `CUSTOMER` for the portal; permissions checked in the backend and filtered by assignments.
- MFA, brute-force protection, session validation, CSRF when cookies are used, restricted CORS and rate limiting are defined in the authentication/QA phase.
- Financial actions, configuration changes, assignments and administrative account access require auditing.
- CRM content (internal notes, communications, impersonation) is separated from the portal through API controls and DTOs; hiding it only in the UI is not enough.

## 5. Pending implementation decisions

They will be resolved when reaching the corresponding phase: deployment and MongoDB topology; email/notification provider; data retention and export policy; exact permissions per operation; CoinGecko commercial plan and actual quotas; and jurisdictional privacy requirements. They are not blockers for the architecture document, but they are for production.

## 6. Verified references (checked: 2026-11-29)

- [TradingView Lightweight Charts: license and attribution](https://github.com/tradingview/lightweight-charts#license): Apache 2.0 and notice/attribution requirements.
- [Apache ECharts: download and license](https://echarts.apache.org/en/download.html): Apache 2.0.
- [CoinGecko: commercial use rights](https://support.coingecko.com/articles/1043089972-what-are-the-differences-between-commercial-and-custom-licenses): Demo does not include commercial rights; paid plans include standard commercial rights per terms.
- [CoinGecko: pricing, limits and capabilities](https://www.coingecko.com/en/api): published limits and API offering.
- [CoinGecko: historical granularity](https://support.coingecko.com/articles/5723073761-what-granularity-do-you-support-for-historical-data): granularity and range vary by plan.

Commercial terms, limits and versions may change; verify the official pages again before contracting or deploying the integration.

## 6. Demo Environments

### 6.1 Scope
NEXUSCHART will include a Demo Environments module allowing potential customers to explore the platform without registration or credentials. Each demo is an independent, isolated environment with its own data scope, duration, and participant limits.

### 6.2 Core Concepts
- **DemoSession**: The primary entity, tracking state through `PENDING → ACTIVE → EXPIRED/REVOKED → CLEANING → CLEANED`.
- **DemoLink**: Reusable CRM and Portal tokens sharing one data environment per demo.
- **DemoAccessSession**: Independent browser session per link exchange; no shared refresh token.

### 6.3 Demo Lifecycle
1. **Creation**: Administrator creates a demo via `POST /api/v1/demo/sessions`. Demo starts in `PENDING` status.
2. **Activation**: First link use activates the demo; `activatedAt` and `expiresAt` are set. Duration = `durationMinutes` from creation.
3. **Operation**: Participants access via `https://crm.nexuschart.com/demo/{token}` (CRM manager) or `https://app.nexuschart.com/demo/{token}` (Portal customer). Each browser gets an independent session.
4. **Expiry**: At `expiresAt`, the backend immediately rejects all further operations. Demo status changes to `EXPIRED`.
5. **Revocation**: Administrator can revoke individual links or the entire demo. Link revocation blocks new sessions; demo revocation invalidates all sessions.
6. **Cleanup**: Scheduled job (`DEMO_CLEANUP_INTERVAL_MINUTES`, default 5m) detects expired/revoked demos, invalidates sessions/links, and deletes all operational data. Only minimal admin metadata is retained.

### 6.4 Data Isolation
All demo records include `demoSessionId`. Queries use `demoScope(actor)` or `demoIdScope(demoId)` to enforce scoping. Real records use `demoSessionId: null`. Key scoped entities: Users, Accounts, LedgerEntries, CustomerNotes, AuditEvents, Positions, RiskSnapshots, RiskAlerts, Notifications, Campaigns, Conversations, Messages, PromoBanners, Teams.

### 6.5 Security
- Demo auth uses derived HMAC key; real JWT guard rejects demo tokens
- Tokens: ≥32 bytes entropy; hash stored only
- Rate-limited exchange (30/min/IP)
- Per-link revocation vs full demo revocation
- Admin routes: `JwtAuthGuard + RolesGuard + @RequireRoles(MANAGER)`
- No refresh token; TTL bounded to demo duration

### 6.6 Endpoints
Administrative: `POST/GET/DELETE /api/v1/demo/sessions`, `POST/DELETE /api/v1/demo/sessions/:id/links/:kind/:action`
Access: `POST /api/v1/demo/access/exchange`, `POST /api/v1/demo/access/logout`, `GET /api/v1/demo/access/status`

### 6.7 Testing
Unit/integration tests for creation, access, isolation, expiry, cleanup, concurrency, and regression. Existing auth system unchanged.

### 6.8 References
- MongoDB Replica Set requirement for transactions
- JWT Access Secret derivation for demo tokens
