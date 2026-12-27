# Legacy backend reuse policy

## Decision
PDUSU-LIBRARY V2 reuses the backend already connected to the two legacy applications. It does not provision a new Firebase or Supabase project and does not migrate existing user, purchase, content, or result records as part of the initial build.

## Existing services identified in the backups
- Firebase project: `giriraj-pareek`; Firebase Authentication and Cloud Firestore.
- Existing Firestore collections include `users`, `books`, `bookAssets`, `purchases`, `combos`, `subjectPackages`, `paymentOrders`, `coupons`, `notifications`, `universityNotices`, and the legacy result-alert collections.
- Existing Supabase Storage integration is used for profile/banner images. Firebase Storage is not required.
- Existing Razorpay, Telegram and WhatsApp integrations are retained behind server-side modules.
- The result-alert application uses collections including `result_registrations`, `result_queue`, `result_outputs`, `result_sources`, and `result_logs`.

## Compatibility rules
1. Preserve existing collection names and document identifiers until a deliberate, reviewed compatibility plan exists.
2. Do not run destructive migrations, bulk rewrites, or collection renames.
3. Do not treat user profile fields such as `role`, `admin`, or `isAdmin` as proof of administrator status.
4. Verify Firebase ID tokens on the server. Admin endpoints require server-issued Firebase custom claims.
5. Keep Supabase service-role credentials server-only. Never place them in a `NEXT_PUBLIC_` variable.
6. Keep payment signing secrets and notification tokens server-only.
7. No Firebase Storage dependency is introduced.
8. Existing environment variable names are mapped through a compatibility layer; production secrets are configured only by the owner.

## Known configuration keys in the legacy code
Firebase: `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY`.
Supabase Storage: `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`.
Razorpay: `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`.
Messaging: `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`, `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`.

This document records what is present in the supplied backup source. It does not prove that every old production secret or integration is currently active.
