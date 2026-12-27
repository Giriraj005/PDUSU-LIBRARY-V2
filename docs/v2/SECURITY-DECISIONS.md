# Security decisions

- Verify Firebase ID tokens server-side.
- Never trust client-supplied UID, role, price, entitlement or payment status.
- Admin authorization comes only from server-controlled claims/records.
- Do not expose result registration PII through public roll-number lookups.
- Do not accept arbitrary form URLs; use approved source IDs and host allowlists.
- Block private/reserved IPs and revalidate redirects/DNS before worker fetches.
- Keep service secrets in environment secret stores; never query strings.
- Use POST for state-changing actions and protect against CSRF where applicable.
- Rate-limit registration, messaging, file delivery and CAPTCHA operations.
- Redact names, roll numbers, DOB, phone numbers and credentials from logs.
- Use idempotency and transactions for payments, coupons, referrals and result notifications.
- Treat Razorpay payment.failed as an attempt-level event: record it idempotently, but retain checkout reservations because the same transaction may later be captured or retried.
- Firebase Storage is not used.
- No production deployment or live Firebase rules/data changes without explicit approval.
