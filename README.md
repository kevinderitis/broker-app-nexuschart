# NEXUSCHART

Internal platform for account management, position simulation and CRM. It is not a broker and does not execute real trades or process payments.

## Requirements

- Node.js 22 or later
- npm 10 or later
- MongoDB deployed as a Replica Set (a single-node Replica Set is also valid) or MongoDB Atlas

## Development

1. Copy `apps/api/.env.example` to `apps/api/.env` and set random secrets for `JWT_ACCESS_SECRET` and `INITIAL_MANAGER_SETUP_TOKEN`.
2. Configure `MONGODB_URI` to point at a Replica Set. The ledger uses MongoDB transactions to update balance, movement and audit atomically; a standalone instance will not work. Local example: `mongodb://127.0.0.1:27017/nexuschart?replicaSet=rs0`. Do not use real credentials in versioned files.
3. Install dependencies with `npm install`.
4. Run `npm run dev`.
5. Open the CRM at `http://localhost:5173/setup` and create the first administrator with the initial token.
6. Sign in at `http://localhost:5173/login`. The customer portal runs at `http://localhost:5174`.

Initial setup only works when no user exists. After creating the administrator, remove `INITIAL_MANAGER_SETUP_TOKEN` from the environment. The initial administrator can invite internal members from `POST /api/v1/auth/users`.

## Initial API

- `GET /api/v1/health`
- `POST /api/v1/auth/bootstrap` — one-time setup of the first manager
- `POST /api/v1/auth/login` — access JWT and HttpOnly refresh cookie
- `POST /api/v1/auth/refresh` — refresh token rotation
- `POST /api/v1/auth/logout` — refresh token revocation
- `GET /api/v1/auth/me` — authenticated profile
- `POST /api/v1/auth/users` — internal invitation, manager only
- `GET /api/v1/account-levels` — list levels, manager only
- `POST /api/v1/account-levels` — create level, manager only
- `PATCH /api/v1/account-levels/:id` and `DELETE /api/v1/account-levels/:id` — edit/delete level, manager only
- `GET /api/v1/customers` — search and list customers, manager only
- `POST /api/v1/customers` — create customer with account and level, manager only
- `GET /api/v1/customers/:id` — view profile with account, manager only
- `GET /api/v1/customers/:id/notes` and `POST /api/v1/customers/:id/notes` — read/create internal CRM notes, manager only
- `GET /api/v1/customers/:id/activity` — audited activity timeline for the customer and their account, manager only
- `PATCH /api/v1/customers/:id/status` — activate/suspend/close customer and account, manager only
- `PATCH /api/v1/customers/:id/level` — assign level, manager only
- `PATCH /api/v1/customers/:id/limits` — set individual limits, manager only
- `GET /api/v1/accounts/me` — view own account only, customer role
- `GET /api/v1/accounts/me/profile` — view own customer profile, customer role
- `PATCH /api/v1/accounts/me/profile` — update own name and phone (email is read-only), customer role
- `PATCH /api/v1/accounts/me/password` — change own password with current password confirmation, customer role
- `POST /api/v1/accounts/:accountId/deposits` and `/withdrawals` — internal movement, manager only; require `Idempotency-Key`
- `POST /api/v1/accounts/:accountId/transactions/:entryId/correction` — record immutable compensation, manager only; requires `Idempotency-Key`
- `GET /api/v1/accounts/:accountId/transactions` and `GET /api/v1/transactions` — account and global history, manager only
- `GET /api/v1/transactions/me` — own account movements, customer role

The access token is kept in memory in the frontend; it is not persisted to localStorage. The refresh token is sent only through an HttpOnly cookie with `SameSite=Strict`. In production, use HTTPS and set `COOKIE_SECURE=true`, an explicit origin and strong secrets.

## Status

The CRM and portal are independent frontends (`apps/crm` and `apps/portal`) sharing the API and database. Phase 2 adds persisted customer accounts and levels. Phase 3 adds decimal balance, an append-only ledger, movement history and compensating corrections. Every balance change and its audit event commit in the same MongoDB transaction. Administrative actions also write append-only events to `audit_events`.

To onboard customers, sign in as manager, create one or more levels under “Account levels” and then use “Customers”. The customer signs in to the portal with the temporary password set during onboarding.
