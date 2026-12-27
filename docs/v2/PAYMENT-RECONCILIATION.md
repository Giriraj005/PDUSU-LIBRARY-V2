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

After deployment approval and configuration, invoke this endpoint from a trusted scheduler every 5–10 minutes. Send the secret in the Authorization header. Do not expose this endpoint as a public browser action.

## Limitations / next work

This endpoint is a recovery mechanism, not a full ledger or refund system. Coupon usage, referral rewards, referral-credit redemption and payment notifications are now applied inside the shared atomic fulfillment transaction, so reconciliation uses the same exactly-once effects as browser verification and signed webhooks.Refund issuance/reversal, refunded-access policy and admin payment operations are not implemented: the legacy backup contains only a draft policy checklist, not owner-approved eligibility or access-revocation rules. No live schedule, Firebase index, payment, or environment variable was changed by adding this code.
