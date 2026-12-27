# PDUSU-LIBRARY V2 — Architecture Blueprint

## Product boundary
One student application, one identity system, one Firestore data plane and one admin console. Library, purchases, result alerts, university notices, doubts and notifications are modules, not separate apps.

## Runtime topology
- `apps/web`: Next.js App Router, student/admin UI and server APIs.
- `apps/result-worker`: isolated browser automation service, independently deployable from this repository.
- Firebase Authentication: identity; Firestore: application records, queues, entitlements and audit events.
- Razorpay: payment gateway; server verification and webhooks only.
- Google Drive / Cloudflare R2: protected PDF delivery. Supabase Storage: profile/banner images only.
- WhatsApp / Telegram: notification providers behind one module.
- Vercel: web hosting; Cloudflare: result worker hosting.

## Authentication and authorization
Verify Firebase ID tokens server-side. Identity comes from verified token UID, never a body-supplied UID. Student routes enforce ownership and entitlements. Admin routes require custom claims and/or a server-controlled `admin_roles/{uid}` record. Editable profile fields never grant admin access. Audit privileged mutations.

## Result lifecycle
`registration_requested -> validated -> queued -> claimed -> checking -> found | not_found | captcha_required | retryable_error | permanent_error`.
Queue claims and leases use Firestore transactions. Jobs have bounded attempts, `nextAttemptAt`, lease expiry and dead-letter/manual-review state. Unique event keys prevent duplicate notifications. Public APIs never reveal registration documents by roll number. Worker accepts only job ID and server-approved source ID, never arbitrary URLs. Enforce official host allowlist, redirect checks and DNS/IP validation. CAPTCHA uses explicit manual admin handling.

## Payments
Server calculates price from package catalog. Razorpay order creation is server-side. Verify signature and captured status. Verify webhook signature and record events idempotently. Keep append-only payment ledger and update entitlements transactionally. Coupon caps and referral credits must be atomic. Reconcile captured-but-unfulfilled and refunded-but-active cases.

## Content delivery
Separate public catalog metadata from protected assets. Do not put private file URLs in public documents. No Firebase Storage. Begin with controlled Google Drive source URLs and a backend proxy with allowlist, size/time limits, redirect validation and MIME sniffing. Evaluate R2 for signed URLs. Supabase service role remains server-only and is for images only.

## Operations
Separate development, preview and production configuration. Never commit secrets. Rate-limit sensitive operations. Redact PII from logs. Test backups and restores. CI gates include typecheck, unit/integration/security tests, dependency and secret scans, and build. Production deploy requires explicit approval.
