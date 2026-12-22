# NEXUSCHART

Internal platform for account management, position simulation and CRM operations. It is not a broker and does not execute real trades or process payments.

## Demo Environments

A complete system for presenting NexusChart to potential customers without requiring registration or credentials. Each demo environment is isolated, supports multiple concurrent participants, and automatically cleans up its data when expired.

### Quick Start

1. Start the API server: `npm run start:dev -w @nexuschart/api`
2. Create a demo: `POST /api/v1/demo/sessions` (manager role required)
3. Access CRM demo: `GET /demo/crm?token={token}`
4. Access Portal demo: `GET /demo/portal?token={token}`
5. Admin panel: `GET /admin/demo-sessions`

### Features

- **Multiple participants**: Share CRM or Portal links with many users; each browser gets an independent session
- **Auto-activation**: Demo starts on first link use; `activatedAt` and `expiresAt` set then
- **Expiry enforcement**: Backend validates expiry on every request; immediately rejects access when expired
- **Data isolation**: All records scoped by `demoSessionId`; demos never access real user data
- **Auto-cleanup**: Scheduled job removes all demo data after expiry/revocation
- **Two links per demo**: One for CRM manager, one for Portal customer, sharing the same data environment

### API Endpoints

#### Administration (manager role required)

- `POST /api/v1/demo/sessions` — Create a new demo environment
- `GET /api/v1/demo/sessions` — List all demos
- `GET /api/v1/demo/sessions/:id` — Get demo detail
- `PATCH /api/v1/demo/sessions/:id/extend` — Extend demo duration
- `POST /api/v1/demo/sessions/:id/revoke` — Revoke a demo completely
- `DELETE /api/v1/demo/sessions/:id` — Request administrative deletion
- `POST /api/v1/demo/sessions/:id/links/crm/revoke` — Revoke CRM link
- `POST /api/v1/demo/sessions/:id/links/portal/revoke` — Revoke Portal link
- `POST /api/v1/demo/sessions/:id/links/crm/rotate` — Regenerate CRM link
- `POST /api/v1/demo/sessions/:id/links/portal/rotate` — Regenerate Portal link

#### Demo Access

- `POST /api/v1/demo/access/exchange` — Exchange token for a browser session
- `POST /api/v1/demo/access/logout` — Log out of current demo session
- `GET /api/v1/demo/access/status` — Check demo status and remaining time

#### Shared Links (no auth required for exchange)

- CRM: `https://crm.nexuschart.com/demo/{token}`
- Portal: `https://app.nexuschart.com/demo/{token}`

### Architecture

- **DemoSession**: Core entity with status flow `PENDING → ACTIVE → EXPIRED/REVOKED → CLEANING → CLEANED`
- **DemoLink**: Reusable tokens (hashes only stored); not single-use; each browser gets independent session
- **DemoAccessSession**: One independent browser/participant session per link exchange; no shared refresh token
- **Isolation**: Every record scoped by `demoSessionId`; backend validates context, never trusts client-supplied IDs
- **Cleanup**: Batch-processed, idempotent, resumable; uses atomic locking/heartbeat for concurrent safety
- **Expiry**: Validated on every backend request; not reliant on JWT expiry, frontend, or MongoDB TTL

### Security

- Demo auth uses a derived HMAC key (`HMAC(JWT_ACCESS_SECRET, 'nexuschart:demo-access:v1')`); real JWT guard rejects demo tokens
- Tokens: ≥32 bytes entropy; hash stored only; never logged or full-exposed
- Rate-limited token exchange (30 attempts/min/IP)
- Per-link revocation blocks new sessions without necessarily killing existing ones
- Full demo revocation invalidates all sessions
- Admin routes require real manager authentication (`JwtAuthGuard + RolesGuard + @RequireRoles(MANAGER)`)
- No refresh token for demo sessions; TTL bounded to remaining demo duration

### Data Isolation

All demo records include `demoSessionId` field. Key entities scoped:

- Users, Accounts, AccountLevels, LedgerEntries, CustomerNotes
- AuditEvents, Positions, RiskSnapshots, RiskAlerts
- Notifications, Campaigns, Conversations, Messages
- PromoBanners, Teams, and other operational entities

Queries always include `...demoScope(actor)` or `demoIdScope(demoId)` to enforce scoping. Real records use `demoSessionId: null` matching.

### Development

- Node.js 22 or later
- npm 10 or later
- MongoDB deployed as Replica Set (single-node Replica Set valid for local dev)
- Copy `apps/api/.env.example` to `apps/api/.env` and set random secrets
- Configure `MONGODB_URI` pointing to a Replica Set
- Run `npm run dev`
- First manager setup at `http://localhost:5173/setup`

### Prior Phases (existing)

The platform already contains: auth, account-management, ledger, crm, leads, positions, risk, audit, communications, notifications, marketing modules. Demo Environments is Phase 11 addition.

### Criterion of Acceptance

1. Admin can create a demo from the CRM
2. Each demo generates CRM and Portal links
3. Links share the same data environment
4. Links are reusable (not single-use)
5. Multiple participants can enter simultaneously
6. Each browser has an independent session
7. Different companies have completely isolated demos
8. No user/password needed to access a demo
9. Demo starts counting from first access
10. Expiration shared between CRM and Portal
11. Backend blocks access immediately when expired
12. Admin can extend or revoke demos
13. All sessions invalidated on revoke or expiry
14. Scheduler removes all operational data
15. Cleanup is safe, idempotent, reanudable
16. No orphan records
17. Real data and other demos not affected
18. Only minimal admin metadata retained
19. Existing tests and auth system continue working
10. MongoDB Replica Set required for transactions
