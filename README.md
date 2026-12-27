# PDUSU-LIBRARY V2

Unified rebuild of the former PDUSU-LIBRARY and Apni-Library-Result applications.

## Current stage
Architecture and foundation scaffold. Not production-ready. The supplied legacy ZIP backups are read-only source references.

## Prerequisites
- Node.js 22+
- npm 10+
- Access to the existing Firebase project `giriraj-pareek` for later environment setup

## Local setup
1. Copy `.env.example` to `apps/web/.env.local` when ready to configure local credentials.
2. Fill Firebase client settings and server-only Firebase Admin credentials locally.
3. Run `npm install`.
4. Run `npm run dev`.

Never paste secrets into chat or commit them.

## Workspace
- `apps/web`: unified Next.js student/admin app and server APIs.
- `apps/result-worker`: isolated result browser automation service.
- `packages/shared-types`: cross-module domain contracts.
- `packages/validation`: shared validation helpers.
- `docs/v2`: architecture, source inventory, feature mapping, data model, security and roadmap.

## Safety
- Firebase Storage is intentionally not used.
- Existing Firebase project is the selected project; live configuration has not been changed.
- No production deployment is configured or authorized.
- Do not merge or deploy production without explicit user approval.
