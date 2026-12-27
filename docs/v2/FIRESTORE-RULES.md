# Firestore security rules

## Runtime model

V2 uses Firebase Authentication in the browser and performs Firestore reads/writes through authenticated Next.js server routes using the Firebase Admin SDK. Admin SDK calls bypass Firestore Security Rules; browser SDK calls do not.

The rules in the repository are a least-privilege client boundary, not a replacement for server-side authorization. They preserve the existing project and collection names and use a final deny-all rule for unreviewed collections.

## Main protections

- Admin is recognized only by a server-issued admin/role claim or the verified admin@pdsu.ac.in compatibility account.
- Users can read their own profile and update only profile fields. UID, email, admin role, access grants and referral balances remain protected.
- Purchases and payment orders are owner/admin readable; client-side writes are denied.
- Refund requests are owner/admin readable but client writes are denied; refund audit events and failed-payment attempt records are administrator-only.
- Book and package metadata reads are constrained; private asset documents are admin-only.
- Result registration documents, queue jobs and operational logs are admin-only because they contain student identifiers and status data. Student status access goes through authenticated server APIs.
- Notifications are owner-readable; owners may only mark them read.
- Public community reads exclude documents containing UID, email, phone, mobile, roll number, DOB or other identity fields. Owner access remains isolated.
- CAB Alert locations use fixed IDs home, routematic, boarding, validated coordinates, source, accuracy and timestamp. Preferences are restricted to the preferences document with the exact alert stages [15, 5, 3, 1].
- Unknown collections are denied by default.

## Tests

tests/firestore-rules.rules.mjs runs against the Firestore Emulator through @firebase/rules-unit-testing. CI starts the emulator and executes the tests using npm run test:rules.

## Deployment warning

These rules are committed to the V2 repository only. They have not been deployed to giriraj-pareek. The legacy browser application previously performed direct Firestore reads and writes in multiple collections. Before deploying these rules, verify that no still-running legacy client depends on direct access, and review the exact production rules and indexes. Do not deploy rules or indexes without explicit approval.