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
Razorpay orders, captured payment verification, webhook reconciliation, append-only ledger, atomic coupons/referrals and access grants. Acceptance: replayed events cannot double-fulfill or double-credit.

## Stage 5 — admin operations
Student management, role-specific views, content publishing, manual grants, payment operations and audit logs. Acceptance: permission matrix tests.

## Stage 6 — result alerts and worker
Canonical registration/consent model, queue leases/retries/dead-letter handling, reviewed port of parser/catalog/discovery, official-host allowlist, worker authentication, CAPTCHA manual flow, notification deduplication. Acceptance: no public PII lookup and no arbitrary URL fetch.

## Stage 7 — university services and community
Notices, timetables, doubts, answers, helpdesk and notifications. Acceptance: source validation, moderation and ownership tests.

## Stage 8 — PWA, accessibility and performance
Manifest, service worker, offline read-only shell, mobile-first navigation and accessibility tests.

## Stage 9 — release readiness
Security review, dependency audit, backup/restore drill and observability. Preview only until explicit production approval.

## Working rule
Build and verify one stage at a time. Stop for approval before destructive actions, live schema/rules changes, paid provisioning, production-branch merges or production deployment.
