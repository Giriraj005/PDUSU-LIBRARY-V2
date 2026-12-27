# Payment reconciliation

## Purpose

The cron-only endpoint at `POST /api/payments/reconcile` recovers a captured Razorpay payment if the browser verification request or Razorpay webhook did not complete purchase fulfillment.

## Safety controls

- Requires `Authorization: Bearer <PAYMENT_RECONCILIATION_SECRET>`.
- Uses only server-side Razorpay credentials.
- Examines a bounded batch of at most 10 eligible orders per invocation.
- Considers only `created` or `authorized` payment orders older than 10 minutes.
- Queries Razorpay for the payments attached to each known order ID.
- Fulfills only a payment whose status is `captured`, whose order ID matches, and whose amount/currency exactly match the server-owned payment order.
- Reuses the existing transactional, idempotent `fulfillCapturedPayment` function.
- Does not accept order IDs, amounts, payment IDs or user IDs from the caller.
- Does not mark an order failed merely because no captured payment is found.

## Required configuration

Set `PAYMENT_RECONCILIATION_SECRET` to a strong random server-only secret. Never expose it through a `NEXT_PUBLIC_*` variable or commit its value.

The existing Firebase `paymentOrders` query uses `status IN [created, authorized]` ordered by `createdAt ASC`. Firestore may request a composite index for `status ASC, createdAt ASC`; create that index in the existing Firebase project only after reviewing the generated index definition and receiving deployment approval.

## Scheduling

A GitHub Actions workflow is committed at .github/workflows/payment-reconciliation.yml. It runs every 15 minutes on the repository's default branch and can also be started manually. Before it can send a request, configure:

- Repository variable PDUSU_APP_URL with the deployed HTTPS origin (no path suffix).
- Repository secret PAYMENT_RECONCILIATION_SECRET with a strong random value.
- The same PAYMENT_RECONCILIATION_SECRET in the deployed server environment, alongside RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET.

The workflow safely skips while these values are absent. Scheduled runs begin only after the workflow is merged to the default branch; adding the workflow to develop does not activate production scheduling. Do not expose this endpoint as a public browser action.

## Razorpay webhook configuration

Configure the Razorpay webhook URL to POST to /api/payments/webhook and subscribe to both payment.captured and payment.failed. Set RAZORPAY_WEBHOOK_SECRET on the server to the matching webhook secret. The captured event fulfils the purchase; the failed event records a provider-confirmed failed attempt. It does not release coupon or referral-credit reservations.

## Reservation safety policy

Coupon usage slots and referral-credit balances are reserved when a Razorpay order is created and consumed atomically when a payment is captured. A signed `payment.failed` webhook re-fetches the payment from Razorpay and records an idempotent `paymentFailureEvents/{paymentId}` record. It leaves the local order in its retryable state and deliberately retains both reservations.

A failed payment is an attempt-level event, not proof that the Razorpay order is closed. Razorpay's official webhook documentation explicitly describes a payment.failed webhook followed by payment.captured for the same transaction, including UPI retries. The Orders documentation also explains that an order remains attempted until a payment is captured. Releasing a coupon slot or referral credits after one failed attempt could let the student retry successfully after those resources have already been reused elsewhere. See [Razorpay payment webhook events](https://github.com/razorpay/markdown-docs/blob/master/webhooks/payments.md) and [Razorpay order states](https://razorpay.com/docs/payments/orders). There is no automatic timeout-based or failed-attempt-based release. Outstanding reservations remain visible in the admin payment ledger until a provider-supported terminal cancellation/expiry process is designed and verified. Do not manually delete reservation documents or decrement reserved balances independently.


## Limitations / next work

This endpoint is a recovery mechanism, not a full ledger or refund system. Coupon usage, referral rewards, referral-credit redemption and payment notifications are applied inside the shared atomic fulfillment transaction, so reconciliation uses the same exactly-once effects as browser verification and signed webhooks. A trusted schedule and server-only configuration must be added only after deployment approval. Refund issuance/reversal and refunded-access policy remain intentionally manual because the legacy backup contains only a draft policy checklist, not owner-approved eligibility or access-revocation rules. No live schedule, Firebase index, payment, or environment variable was changed by adding this code.
