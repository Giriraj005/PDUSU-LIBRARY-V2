# Phase 6 — production preparation and release checklist

This checklist prepares the existing V2 project for a controlled release. It does not authorize a production deployment, Firebase rule/data change, Cloudflare worker cutover, secret rotation, or PR merge.

## 1. Environment mapping

Set values only in the hosting provider's encrypted environment settings. Never commit .env.local, service-account JSON, private keys or provider tokens. Run npm run preflight:release in the preview environment before release; it checks required variable names, project-ID consistency and HTTPS origins, and reports names only (never values).

| Area | Variables |
|---|---|
| Firebase client | NEXT_PUBLIC_FIREBASE_API_KEY, NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN, NEXT_PUBLIC_FIREBASE_PROJECT_ID, NEXT_PUBLIC_FIREBASE_APP_ID |
| Firebase Admin | FIREBASE_PROJECT_ID, FIREBASE_CLIENT_EMAIL, FIREBASE_PRIVATE_KEY or FIREBASE_SERVICE_ACCOUNT_JSON, YT_PASSWORD_PEPPER |
| App/admin | NEXT_PUBLIC_APP_URL, APP_ENV, ADMIN_EMAIL, ADMIN_EMAILS |
| Razorpay | RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET, RAZORPAY_WEBHOOK_SECRET, PAYMENT_RECONCILIATION_SECRET |
| Protected content | CONTENT_ORIGIN, CONTENT_SIGNING_SECRET, CONTENT_ALLOWED_HOSTS |
| Image storage only | SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, SUPABASE_PUBLIC_BUCKET |
| Telegram | TELEGRAM_BOT_TOKEN, TELEGRAM_PUBLIC_CHAT_ID, TELEGRAM_ADMIN_CHAT_ID |
| WhatsApp | WHATSAPP_ACCESS_TOKEN, WHATSAPP_PHONE_NUMBER_ID, WHATSAPP_STUDENT_RESULT_TEMPLATE_NAME, WHATSAPP_STUDENT_RESULT_TEMPLATE_LANG |
| Result worker | RESULT_WORKER_URL, RESULT_WORKER_SECRET, RESULT_CRON_SECRET, TARGET_RESULT_YEAR, RESULT_OFFICIAL_HOSTS |

The app-side RESULT_WORKER_SECRET must match the Cloudflare Container WORKER_SECRET. Do not expose either to the browser. RESULT_CRON_SECRET is separate and is used only by the result-alert GitHub Actions workflow.

GitHub Actions configuration after approval:
- Repository variable: PDUSU_APP_URL (HTTPS app origin).
- Repository secret: RESULT_CRON_SECRET.
- Repository secret: PAYMENT_RECONCILIATION_SECRET.
- Matching secrets must also be present in the deployed app's server environment.
- Schedules are code-only and skip safely while values are absent.

Cloudflare Container runtime:
- Existing Worker name: pdusu-result-worker.
- Existing Durable Object class/binding/migration: ResultWorker, RESULT_WORKER, v1.
- Container process uses WORKER_SECRET and port 3000.
- Verify the current deployed image, default scheduling policy, instance size, environment and rollback path before any cutover. Do not create a replacement worker or change the production service during preparation.

## 2. Existing Firebase verification (read-only first)

Before release, an operator with access to the existing giriraj-pareek project must verify:
- Firebase project ID matches the client and Admin environment settings.
- Existing collection names and legacy field compatibility are intact.
- Required composite indexes are deployed and healthy.
- Current live rules are exported and compared with the proposed firestore.rules; do not publish repository rules blindly because older clients may still depend on legacy access.
- No student records, payment documents, referral balances, result registrations or consent records are migrated or rewritten as part of this review.

## 3. Payment and messaging checks

- Verify Razorpay test credentials and signed webhook verification in a non-production environment first.
- Confirm webhook subscriptions include payment.captured and payment.failed.
- Confirm payment reconciliation is only activated after the V2 app URL and server secret match.
- Verify WhatsApp template approval/language and Telegram bot permissions before enabling delivery.
- Run provider tests with test accounts and explicit consent; never use real student details in smoke tests.
- Keep refund issuance manual until the owner approves refund eligibility, timing and access policy.

## 4. Encrypted backup and restore

The scripts npm run backup:firestore and npm run restore:firestore -- <backup-file> create and restore an encrypted local backup of Firestore documents and nested subcollections using AES-256-GCM. This does not back up Firebase Authentication users, Supabase image objects, provider credentials or Cloudflare configuration. Set a private 32-byte FIRESTORE_BACKUP_ENCRYPTION_KEY locally. The output is written under backups/, excluded from Git and created with owner-only permissions.

Restore is dry-run by default. Applying a restore requires both --apply and an exact --confirm-project=<projectId>. Restore uses merge writes and never deletes documents. CI runs an encrypted backup/restore round-trip against the Firestore Emulator, including dry-run and nested-subcollection restoration. A separate non-production Firebase project drill is still required before release. Do not run a restore against production without separate explicit approval.

## 5. Final release gates

- Latest CI green on the exact PR head: typecheck, unit/security tests, Firestore Emulator rules and Next.js production build.
- Worker Docker/Playwright smoke test against only the allowlisted official university portal; verify result classification and manual CAPTCHA start/submit/close lifecycle.
- Mobile/tablet/desktop, keyboard, screen-reader, contrast and reduced-motion review.
- Verify preview environment variables without printing values.
- Complete encrypted backup and non-production restore drill.
- Review rollback steps for Vercel, Cloudflare worker and Firestore rules/indexes.
- Owner explicitly approves merge, production deployment, live rules/index changes, schedules and worker cutover.

## 6. Not performed automatically

No production environment variables were read or changed, no live Firebase rules or data were changed, no provider messages were sent, no payment/refund transaction was run, no Cloudflare deployment was made, and no production deployment was started.
