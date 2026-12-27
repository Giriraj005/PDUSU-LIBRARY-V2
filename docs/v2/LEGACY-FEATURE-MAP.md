# Legacy feature mapping

## PDUSU-LIBRARY backup
- Student experience: course and semester catalog, subject content, notes/PDFs, YouTube lessons, profile and personal library.
- Commerce: packages, Razorpay order/verification, coupons, referrals and protected entitlements.
- Administration: student/content operations, announcements, university notices, doubt moderation and settings.
- Integrations: Firebase Auth/Firestore, Supabase image upload, Telegram and university sources.

## Apni-Library-result backup
- Student result registration and status experience.
- Course/semester/year catalog and result portal discovery.
- Result queue, parser, fetcher, retry and result output processing.
- Admin result monitoring, CAPTCHA/manual actions and notifications.
- Telegram/WhatsApp messaging and Cloudflare browser worker.

## Consolidation rules
One shared identity, one result-alert domain, one notification preferences model and one admin console. Port logic only after security review; do not copy public PII lookup, arbitrary form URL fetch, query-string secrets or unbounded logging patterns.
