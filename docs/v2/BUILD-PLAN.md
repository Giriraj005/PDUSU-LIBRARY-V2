# V2 Build Roadmap and Acceptance Gates

## Stage 0 — source learning and architecture
Inspect both supplied backups, map features and APIs, identify Firebase project candidate `giriraj-pareek`, define domain boundaries and security invariants. No live Firebase writes.

## Stage 1 — repository foundation
Monorepo, Next.js App Router, shared packages, isolated worker workspace, env template, implementation rules, health endpoint and smoke tests. Acceptance: typecheck, tests and build pass; no secrets committed. Implemented on develop; latest branch CI is the release verification source.

## Stage 2 — Firebase integration and security
Verify access and configuration names without exposing values. Implement sign-in, registration, password reset and profiles. Define and test Firestore rules. Admin roles use custom claims/server-controlled records. Acceptance: student cannot access another student's private data or self-grant admin. Implemented in code with Firestore Emulator tests; live Firestore rules remain unchanged until explicit deployment approval and legacy-client compatibility review.

## Stage 3 — catalog and library
Course/semester/subject/unit schema, admin CRUD, content publication, protected PDF/HTML delivery, YouTube access and entitlements. Acceptance: unpublished/paid content is inaccessible without entitlement.

## Stage 4 — packages, payments and promotions
Razorpay orders, captured payment verification, signed captured/failed webhooks, idempotent failed-attempt audit events, scheduled reconciliation workflow, append-only payment effects, coupons/referrals/credits, and access grants. Package checkout includes promotion controls and server-calculated price summaries. Failed attempts retain reservations because the Razorpay order may still be retryable; no automatic reservation release is enabled. CI covers TypeScript, unit/security tests, Firestore Emulator rules and production build. Implemented in repository; production webhook, secrets, schedule and index activation remain deployment gates. Acceptance: replayed events cannot double-fulfill or double-credit, and failed attempts cannot release resources needed by a retry.

## Stage 5 — admin operations
Student management, role-specific views, content publishing, manual grants, coupon create/edit/deactivate management, read-only payment/reservation ledger, student refund requests and admin manual-review queue with append-only review history. Automatic refund issuance and access revocation remain blocked pending owner-approved policy. Acceptance: permission matrix tests.

## Stage 6 — result alerts and worker
Canonical registration/consent model, queue leases/retries/dead-letter handling, validated legacy-synced official form options with static allowlisted fallback, worker authentication, CAPTCHA manual flow, consent-aware WhatsApp and generic non-identifying Telegram group notices, scheduled processing, admin queue/source monitoring and manual retry controls. Acceptance: no public PII lookup, no arbitrary URL fetch, no notification without channel consent. Core application workflows and the source port are implemented on develop. The existing worker's runtime smoke test and an approved production cutover remain release gates; V2 continues using the existing deployed worker until cutover is explicitly approved.

## Phase 4 — student services and PWA
Implemented on develop: public published-notice and timetable APIs/pages; private student helpdesk tickets with owner-scoped reads and admin replies; moderated community questions and replies; admin publishing, timetable management, moderation and helpdesk queue; dashboard navigation; installable manifest and a read-only offline shell that deliberately excludes authenticated routes and APIs. Firestore timetable reads now require explicit active/published state. Acceptance is covered by unit/static tests and Firestore Emulator rules tests; latest CI must pass.

## Phase 5 — UX, accessibility and workflow QA
Pending: mobile/tablet/desktop viewport review, keyboard/focus and screen-reader pass, contrast audit, responsive form and table review, loading/empty/error state review, and end-to-end student/admin workflows across library, payments, result alerts, notices, timetable, community and helpdesk. Fix issues and add regression tests before calling this phase complete.

## Phase 6 — production preparation
Partially implemented on develop: environment/secret mapping and a release checklist are documented; a release preflight script validates required names, HTTPS origins and Firebase project consistency without printing secret values; AES-256-GCM local Firestore backup and dry-run restore scripts are added. CI runs an encrypted backup/restore round-trip against the Firestore Emulator, including dry-run and nested subcollections. Restore requires explicit --apply and exact project confirmation, merges only, and never deletes documents. Still pending: run the backup and restore drill against a separate non-production Firebase project; verify existing live Firestore collections/rules/indexes read-only; verify the existing Cloudflare worker and rollback path; verify Razorpay/WhatsApp/Telegram credentials only after approved configuration; final security/regression audit; preview build and deployment checks. Production deployment, live rules/data changes, secret updates and cutover require explicit owner approval.

## Working rule
Build and verify one stage at a time. Stop for approval before destructive actions, live schema/rules changes, paid provisioning, production-branch merges or production deployment.
