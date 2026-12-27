# PDUSU-LIBRARY V2

Unified rebuild of the former PDUSU-LIBRARY and Apni-Library-Result applications.

## Current status
The unified V2 application is implemented on the develop branch through the core library, student authentication, protected content, server-priced checkout, payment fulfillment, result-alert workflows, admin catalogue and coupon operations, payment ledger, manual refund review, and Firestore security-rule tests. The implementation is still in release hardening; main and production services have not been changed.

## Prerequisites
- Node.js 24.12+
- npm 10+
- Access to the existing Firebase project `giriraj-pareek` for later environment setup

## Local setup
1. Copy `.env.example` to `apps/web/.env.local` when ready to configure local credentials.
2. Fill Firebase client settings and server-only Firebase Admin credentials locally.
3. Run `npm install`.
4. Run `npm run dev`.

Never paste secrets into chat or commit them.

## Result-alert operations (when deployment is approved)
- The existing queue processor is `POST /api/result-alerts/process`.
- Failed WhatsApp result notifications are retried by `POST /api/result-alerts/notifications/process`.
- Both endpoints require the `x-cron-secret` header (or `Authorization: Bearer ...`) matching the server-only `RESULT_CRON_SECRET`.
- Configure a separate scheduled invocation for the notification retry endpoint; do not expose either endpoint publicly or place the secret in a URL.
- The retry worker checks recorded WhatsApp consent, uses bounded retries and dead-letter status, and reclaims expired delivery leases.

## Workspace
- `apps/web`: unified Next.js student/admin app and server APIs.
- `apps/result-worker`: isolated result browser automation service.
- `packages/shared-types`: cross-module domain contracts.
- `packages/validation`: shared validation helpers.
- `docs/v2`: architecture, source inventory, feature mapping, data model, security and roadmap.

## Safety
- Firebase Storage is intentionally not used; existing Drive content and Supabase image storage remain the content sources.
- The V2 Firestore rules are tested in the local Emulator but have not been deployed to the existing Firebase project. Review legacy browser-client compatibility before any live rules deployment.
- A 15-minute payment reconciliation workflow is committed but inactive until the PR is merged to the default branch and its app URL and server-only secret are configured.
- No production deployment, live Firebase rules/data change, PR merge, or repository deletion is performed without explicit user approval.
