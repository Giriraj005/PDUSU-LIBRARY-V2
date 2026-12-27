# PDUSU-LIBRARY V2

Unified rebuild of the former PDUSU-LIBRARY and Apni-Library-Result applications.

## Current status
The unified V2 application is implemented on `develop` through the core library, authentication, protected content, payments/promotions, result alerts, admin operations, university notices, timetable, community moderation, private helpdesk and a public-only offline PWA shell. Phase 5 UX/accessibility QA and Phase 6 production preparation remain. Main and production services have not been changed.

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
- Result queue processing uses `POST /api/result-alerts/process`; WhatsApp and Telegram delivery is centralized in `POST /api/result-alerts/notifications/process`.
- Both endpoints require the `x-cron-secret` header (or `Authorization: Bearer ...`) matching the server-only `RESULT_CRON_SECRET`.
- The committed 10-minute GitHub Actions workflow invokes both endpoints after the PR is merged to the default branch and `PDUSU_APP_URL` / `RESULT_CRON_SECRET` are configured. It safely skips when configuration is absent.
- WhatsApp delivery requires the student's WhatsApp consent. Telegram group notices require separate Telegram consent and contain only a generic course/result update, never a student's name, roll number, phone number or marks.
- Both channels use transactional leases, bounded retries, backoff and dead-letter status. Admins can monitor queue health, pause/resume automatic checks and manually retry eligible failed work at `/admin/result-alerts`.
- Result form options reuse the legacy-synced `result_form_options/active_nep_form` record only after official HTTPS host validation, with a static allowlisted fallback. Student-supplied URLs are never fetched.

## Student services\n- `/notices` and `/timetable` show published university updates.\n- `/community` supports moderated student questions and replies.\n- `/helpdesk` provides private student support requests; `/admin/helpdesk` is admin-only.\n- `/admin/university` manages notices and timetable entries; `/admin/community` moderates posts.\n- The PWA offline shell caches only public pages and static assets; authenticated pages and APIs are never cached.\n\n## Backups and release preparation
- `npm run preflight:release` checks required release settings and HTTPS origins without printing secret values.
- `npm run backup:firestore` creates an AES-256-GCM encrypted local Firestore document backup. Set `FIRESTORE_BACKUP_ENCRYPTION_KEY` locally.
- `npm run restore:firestore -- <backup-file>` is dry-run only. Applying requires `--apply --confirm-project=<projectId>`; restore merges documents and never deletes them.
- See `docs/v2/RELEASE-CHECKLIST.md` before any release. The backup does not include Firebase Authentication users, Supabase files or provider settings.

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
