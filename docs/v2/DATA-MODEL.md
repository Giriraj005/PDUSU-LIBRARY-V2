# Existing Firestore data model reuse

V2 keeps the existing Firebase project `giriraj-pareek` and reuses the legacy collections. This is an inventory of collection names identified in the supplied source backups, not a claim that every live field or rule has been verified.

## Existing collections used by V2

- Identity: `users`
- Library: `books`, `bookAssets`
- Packages: `subjectPackages`, `packageMaterials`, `packageMaterialAssets`
- Legacy bundle catalogue: `combos` (course/semester pricing; bundle entitlements are stored in `purchases`)
- Payments/access: `paymentOrders`, `purchases`, `coupons`, `manualAccess`, `manualPaidAccess`, `manualPackageAccess`, `manualCourseAccess`
- Video access: `ytAccessGrants`, `ytPasswordAttempts`
- Results: `result_registrations`, `result_queue`, `result_outputs`, `result_sources`, `result_logs`
- Notifications: `notifications`
- Operational controls: `apiAttemptLimits`, `packageDemoViews`, `referralCodes`, `couponReservations`, `couponUserReservations`, `paymentCreditReservations`, `paymentEffects`, `paymentFailureEvents`, `referralTransactions`, `refundRequests`, `refundRequestEvents`

## Data rules

Private records must retain explicit ownership and bounded field sizes. Result registration PII must never be exposed through public roll-number lookups. Public catalogue endpoints return only whitelisted metadata; private asset URLs, HTML content, payment details, DOB and phone numbers remain server-side.

No collections are renamed or migrated as part of the current build. No live collection has been created, deleted or rewritten by the setup work. Additional support collections listed above are used only within the same existing Firestore project; verify their presence/rules before production use.

## Not yet verified

- Current live Firestore security rules and indexes.
- Exact live field shapes and any data added after the backup ZIPs.
- Existing coupon/referral transaction and entitlement data.
- Backup/restore readiness and retention.
