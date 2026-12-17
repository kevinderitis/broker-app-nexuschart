# NEXUSCHART: development roadmap

## Current status

- **Current phase:** 13 — QA and production.
- **Previous phase closed:** 12 — Administrative account access (audited impersonation), completed and validated by the user.
- **Next phase:** none; phase 13 pending execution.
- **Phase progress:** phases 0–9 implemented and validated by the user; phases 10–11 implemented pending local review; phase 12 closed and validated; phase 13 pending.

A phase is considered closed when its implementation and documentation are ready and the user confirms functional review. The next phase does not start until the current one is closed.

| Phase | Scope | Priority | Status |
|---:|---|---|---|
| 0 | Inspection and architecture | Core | Completed |
| 1 | Authentication and roles | Core | Implemented |
| 2 | Users, accounts and levels | Core | Implemented |
| 3 | Ledger and internal balances | Core | Implemented; prior manual review done, corrections included in current change |
| 4 | Customer CRM | Core | Implemented; prior manual review done |
| 5 | Leads and teams | High | Implemented; prior manual review done |
| 6 | Position management | Core | Implemented; prior manual review done |
| 7 | Risk Management and Margin Call | High | Completed and validated |
| 8 | Charts and CoinGecko data | High | Completed and validated |
| 9 | Operations Dashboard | High | Completed and validated |
| 10 | Chat and communications | Medium | Completed and validated |
| 11 | Promotions and notifications | Medium | Implemented; pending local review |
| 12 | Administrative account access (audited impersonation) | High | Completed and validated by the user |
| 13 | QA and production | Core | Pending |

## Deliverables by phase

### Phase 0 — Inspection and architecture

Initial inspection and architecture definition, MongoDB strategy, chart evaluation and price provider. Deliverables: `docs/architecture.md` and this roadmap. Completed on 2026-11-29.

### Phase 1 — Authentication and roles

NestJS API, CRM and customer portal as separate frontends, sessions, `MANAGER`, `TEAM_LEADER`, `OPERATOR` and `CUSTOMER` roles, protected routes and backend authorization. Implemented. Running it locally requires MongoDB and configured secrets.

### Phase 2 — Users, accounts and levels

Persistent profiles, accounts, status and assignments, configurable levels and inherited or individual limits. The CRM customer and the portal user are the same entity; each customer is linked to an account. Implemented.

### Phase 3 — Ledger and internal balances

Internal movements and paginated history. Immutable ledger: corrections are recorded as compensating entries, without deleting the original record. Includes idempotency and balance projection. Implemented. The current change fixed the sparse unique index for ordinary movements and enabled querying movements for accounts whose status is not `ACTIVE`.

### Phase 4 — Customer CRM

Customers, filters and search, profile, balance, assignment, limits, internal notes and activity. Notes belong to the same customer identifier as the portal user, but remain private to the CRM. Implemented.

### Phase 5 — Leads and teams

Lead and customer are modeled as the same entity. Includes internal staff, teams, assignment and reassignment, customer isolation per operator and expanded visibility for team leader and administrator. Implemented.

### Phase 6 — Position management

Internal positions, opening, editing, closing, history, reference prices, volume, Stop Loss/Take Profit and P/L; no orders are sent to markets. Implemented. Prices remain manual until the phase 8 market integration.

### Phase 7 — Risk Management and Margin Call

Risk limits per level and customer; calculation of equity, used/free margin and margin level; `Margin Warning`, `Margin Call` and `Critical Margin` states; alerts persisted on transitions and periodic backend monitor. Configurable validation requires `warning > call > critical`. There is no automatic liquidation.

The implementation includes risk endpoints and CRM/portal views. Partial limit updates were adjusted to preserve existing values and validate thresholds only when modified; account, ledger and risk queries were also corrected so that an account's operational status does not hide its profile or history. **Pending validation:** reopen the portal with the customer user and confirm that profile, account, balance, limits and movements load; confirm limit editing and risk view in the CRM.

### Phase 8 — Charts and CoinGecko market data

Backend market, asset, OHLC data, available timeframes, charts, caching and rate-limit adapter. No invented prices will be shown; actual provider and granularity will be indicated. Before commercializing, confirm CoinGecko plan and rights.

### Phase 9 — Operations Dashboard

Global and role-specific views for customers, operations, transactions, positions, margin calls, activity and communications. Metrics derived only from persisted data.

### Phase 10 — Chat and communications

Support inbox and customer/CRM conversations, assignment, history, statuses and internal notes.

### Phase 11 — Promotions and notifications

Campaigns, segmentation by level/customer, frequency limits, dismissals and notification center.

### Phase 12 — Administrative account access

Temporary impersonation without knowing the customer password. Record administrator, customer, reason, start/end, duration and actions; revoke sessions; the session allows everything the customer can do (it is not read-only). The session always identifies the administrator.

Implemented:

- `ImpersonationSession` (`impersonation_sessions`): administrator, customer, reason, `startedAt`, `expiresAt`, `endedAt`, `endReason`, `readOnly:false`, `adminTokenVersion`, `customerTokenVersion`, one-time handoff code (`handoffHash`/`handoffExpiresAt`/`handoffUsedAt`), `actionCount`, `lastActionAt`, optional IP/User-Agent.
- `POST /api/v1/impersonation/sessions` (MANAGER): creates a session with a required reason and bounded duration (`IMPERSONATION_TTL_MINUTES`, `IMPERSONATION_MAX_TTL_MINUTES`); does not require or expose the customer password; returns short-lived `handoffCode` and `portalUrl`. Revokes previous active sessions for the same admin+customer.
- `GET /api/v1/impersonation/sessions` (`?status=active|ended|all`), `GET /api/v1/impersonation/sessions/:id`, `POST /api/v1/impersonation/sessions/:id/end` (MANAGER, revoke).
- `POST /api/v1/auth/impersonation/exchange`: public exchange of `handoffCode` (single use) for a temporary access token. Does not create a refresh session.
- `GET /api/v1/auth/impersonation/context` and `POST /api/v1/auth/impersonation/end` (impersonation token).
- JWT token with customer `sub`/`role` + `imp: { sessionId, adminId, adminRole, adminVer }` claims; TTL bounded to the session. `JwtAuthGuard` revalidates the active session and active administrator on every request.
- **Same permissions as the customer:** the session keeps `role=CUSTOMER`; it can do everything that customer can do. It does not allow operations the customer cannot do, nor administrative actions; `POST /auth/impersonation/end` allows closing the session itself. It is not read-only.
- **Auditing:** the action is always attributed to the administrator; records `impersonationSessionId`, `impersonatedCustomerId`, `impersonation`, `impersonatedRole`. Events `impersonation.start`, `impersonation.exchange`, `impersonation.access`, `impersonation.end`. `AuditService.impersonationSummary` / `listImpersonationActions`.
- **CRM:** "Sign in as customer" button on the profile (MANAGER only, active customer) with reason + duration modal; opens the portal in a new tab; "Accesses" section with sessions, status, actions, duration and "Revoke".
- **Portal:** entry at `?impersonation=<handoffCode>`, token reception, temporary session, banner with administrator/reason/expiry and "Sign out"; does not use normal refresh or the customer password; chat enabled as for the customer.

### Phase 13 — QA and production

Comprehensive review of security, indexes, accessibility, performance and responsiveness; verification of flows, builds, Docker, deployment and operational/API documentation.

## Cross-cutting rules

- CRM and portal are separate applications using the same modular backend and the same MongoDB database.
- Permissions and assignment scope are checked in the backend, not only in the interface.
- Do not introduce fictitious customer, balance, transaction or market data in product environments.
- Every relevant financial and administrative action leaves an audit record. The ledger is never edited or deleted.
- Do not implement real trading, brokers, payments, gateways or blockchain.
- Close and document each phase before starting the next; ask the user for local review before marking a phase validated.
