# V2 implementation status

Last updated: 2026-12-27

## Backend continuity

V2 uses the existing Firebase project `giriraj-pareek`. It does not create a Firebase project, replace Firestore, migrate existing student records, or use Firebase Storage.

The existing collections are reused, including:
- Identity and catalogue: `users`, `books`, `bookAssets`, `subjectPackages`
- Payments and access: `paymentOrders`, `paymentFailureEvents`, `paymentEffects`, `paymentCreditReservations`, `couponReservations`, `couponUserReservations`, `purchases`, `coupons`, `refundRequests`, `refundRequestEvents`, `manualAccess`, `manualPaidAccess`, `ytAccessGrants`
- Result alerts: `result_registrations`, `result_queue`, `result_outputs`, `result_sources`, `result_logs`
- Notifications: `notifications`

The existing Cloudflare result-worker service is called through server-to-server HTTPS using the worker secret in a request header. The V2 web app does not accept user-supplied result form URLs; it maps trusted form keys to the official Shekhawati result forms.

## Implemented in the V2 repository

- Firebase client and Admin SDK adapters are pinned to the existing `giriraj-pareek` project; mismatched project IDs are rejected.
- Legacy admin-email fallback is preserved only for verified email accounts; profile fields never grant administrator access.
- Verified Firebase ID-token authentication and profile bootstrap that merges only allowed fields into the existing `users/{uid}` document.
- Public library catalogue and protected content reader, including purchase/manual grants and expiring YT password grants.
- DNS/IP validation and redirect revalidation for outbound protected PDF requests.
- Admin-only YT six-digit code setting, legacy hash verification/upgrade, attempt limiting and 30-minute access grants.
- Existing subject package catalogue and package-material collections, including PDF/HTML/existing-book assets, medium filtering, purchase/manual access checks and the one-time Detailed Notes Unit 1 demo.
- Server-priced Razorpay checkout for direct books, legacy course combos, unit bundles and subject/compulsory packages; captured-payment verification and shared idempotent purchase fulfillment for checkout and signed webhooks.
- Legacy promotion rules ported for package checkout: coupon flat/percentage discounts with expiry, usage caps and one-use-per-user checks; coupon/referral exclusivity; ₹10 buyer referral discount; ₹15 referrer reward; and buyer referral-credit redemption. New accounts receive a unique server-issued referral code; students can view/share their code and see their own available credit balance from the dashboard. Package checkout exposes coupon, referral and credit inputs and returns a server-calculated price summary. Checkout order creation is rate-limited per account.
- Coupon usage slots and buyer referral-credit balances are reserved transactionally when a Razorpay order is created. Payment fulfillment atomically creates the purchase, consumes coupon/credit reservations, updates referrer balances/counts, records `referralTransactions` and `paymentEffects`, and writes buyer/referrer notifications. Repeated webhook/browser/reconciliation deliveries cannot double-apply these effects.
- Failed-payment reservation cleanup is implemented: the signed Razorpay payment.failed webhook re-fetches the payment and order payments, releases coupon/credit reservations transactionally only when the failed state is confirmed and every payment listed for the order is failed, and records an idempotent `paymentFailureEffects` entry. There is deliberately no timeout-only release for orders with no provider-confirmed terminal payment state.
- Cron-protected payment reconciliation endpoint recovers eligible captured payments by checking Razorpay order payments and reusing transactional fulfillment. A 15-minute GitHub Actions schedule is committed; it remains inactive until merged to the default branch and configured with the deployed app URL and server-only secret. The existing Firestore composite index is committed but not deployed.
- Direct book, combo and unit-bundle checkout resolves prices and eligible book IDs from existing Firestore records; client-supplied prices and entitlement IDs are ignored. Purchase records preserve legacy `isCombo`, `bookIds`, `isUnitBundle`, `unitBookIds`, `stream`, `semester` and `subject` entitlement fields.
- Library browser exposes direct book purchase buttons and server-derived combo/unit-bundle offers.
- Result-alert registration/status integration with existing Firestore collections.
- Queue processing through the existing result worker, including leases, retry states, fixed official-form mapping, manual CAPTCHA sessions and WhatsApp result alerts only when consent is present.
- A separate cron-authenticated WhatsApp notification retry worker with consent rechecks, transactional leases, bounded attempts and backoff; delivery failures are not treated as proof that a result is missing.
- Separate cron-protected WhatsApp retry endpoint with consent re-checks, transactional delivery leases, expired-lease recovery, capped attempts, exponential backoff and dead-letter state.
- WhatsApp template fallback is restricted to Meta's explicit 24-hour customer-service-window error; ambiguous network/time-out failures are not followed by a second send attempt.
- Admin-only catalogue and package-material create/edit/archive APIs and management screens, including legacy course metadata and YT code management.
- Admin-only coupon management API and screen for create/edit/activate/deactivate; usage counts, reserved counts and used-by records remain server-controlled, and max-use caps cannot be reduced below existing commitments.
- Admin-only read-only payment ledger showing the latest 100 orders, buyer, payment status, amounts, discounts, credits and Razorpay references, plus a read-only view of outstanding coupon/referral-credit reservations; no reservation-release or access mutation controls are exposed.
- CI workflow runs dependency installation, TypeScript checks, unit/security tests, Firestore Emulator security-rule tests and a production build. Release readiness requires all checks to pass on the latest `develop` head.
- The V2 Firestore rules are committed in `firestore.rules`, with default-deny fallback, admin/owner boundaries, protected payment/referral balances, safe public metadata, and CAB location/preferences validation. `firestore.indexes.json` includes the payment reconciliation composite index. Emulator tests run in CI; live rules and indexes have not been deployed.

- Student refund request page and API for paid orders; one request per order, authenticated ownership checks and server-side transaction.
- Admin-only refund review queue with constrained status transitions, required admin notes and append-only review-event history. Recording a manually processed refund requires the actual Razorpay refund ID and amount, rejects duplicate provider refund IDs, and records both in the audit history for the student and administrator. This is manual record keeping only: it does not call Razorpay refunds and never changes purchase/access entitlements.

## Not yet complete

- Automatic refund issuance/reversal and refund-related access revocation are intentionally not implemented; the owner has not approved eligibility, timelines or access policy. Manual refund completion can only be recorded after an operator processes it outside this app.
- Payment reconciliation still requires deployment approval, repository variable PDUSU_APP_URL, matching PAYMENT_RECONCILIATION_SECRET values in GitHub and the deployed server, Razorpay server credentials, Razorpay webhook subscription to payment.captured and payment.failed, and live index verification. The scheduled workflow is committed but does not run against production until merged to the default branch and configured.
- Telegram notification delivery/consent flow, result source discovery and notification monitoring/dead-letter review UI.
- Full university notices, timetable, community and helpdesk modules.
- Complete responsive QA, accessibility pass, live Firestore rules/index verification, compatibility review against any still-running legacy browser clients, and backup/restore drill.

## Operational boundaries

- Existing production Firebase data and rules have not been changed.
- No new Firebase project or Storage bucket has been created.
- No new Cloudflare Worker or Vercel production deployment has been created. The payment reconciliation schedule is code-only until the PR is merged and its repository/server configuration is supplied.
- The existing worker and Vercel environment variables must be reconnected to the V2 deployment when deployment is approved. The notification retry endpoint needs its own scheduled invocation using the same server-only `RESULT_CRON_SECRET`; no production cron has been changed.
- Do not run migrations, delete legacy collections, rotate existing secrets or change production rules without explicit approval.
