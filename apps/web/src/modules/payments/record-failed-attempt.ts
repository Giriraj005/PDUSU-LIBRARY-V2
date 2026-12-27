import "server-only";
import { FieldValue } from "firebase-admin/firestore";
import { adminDb } from "@/lib/firebase/admin";

export class PaymentFailureRecordError extends Error {
  constructor(message: string, public status = 409) {
    super(message);
  }
}

/**
 * Records a provider-confirmed failed payment attempt.
 *
 * Razorpay payment.failed is an attempt-level event, not proof that the
 * Razorpay order is closed: the customer may retry against the same order.
 * Therefore this function deliberately does not change the order's
 * fulfillable status and never releases coupon or referral-credit reservations.
 */
export async function recordFailedPaymentAttempt(input: {
  orderId: string;
  paymentId: string;
  amountPaisa: number;
  currency: string;
}) {
  const db = adminDb();
  const orderRef = db.collection("paymentOrders").doc(input.orderId);
  const eventRef = db.collection("paymentFailureEvents").doc(input.paymentId);

  return db.runTransaction(async (transaction) => {
    const [orderSnapshot, eventSnapshot] = await Promise.all([
      transaction.get(orderRef),
      transaction.get(eventRef)
    ]);
    if (!orderSnapshot.exists) return { recorded: false, reason: "order_not_found" };
    if (eventSnapshot.exists) return { recorded: false, alreadyProcessed: true, reservationsRetained: true };

    const order = orderSnapshot.data() || {};
    if (
      String(order.razorpayOrderId || input.orderId) !== input.orderId ||
      Number(order.finalAmountPaisa) !== input.amountPaisa ||
      String(order.currency || "INR").toUpperCase() !== input.currency.toUpperCase()
    ) {
      throw new PaymentFailureRecordError("Failed payment does not match the stored order.", 409);
    }

    const userId = String(order.userId || "");
    transaction.create(eventRef, {
      orderId: input.orderId,
      paymentId: input.paymentId,
      userId,
      amountPaisa: input.amountPaisa,
      currency: input.currency.toUpperCase(),
      status: "failed_attempt",
      createdAt: FieldValue.serverTimestamp()
    });

    if (order.status !== "paid") {
      transaction.update(orderRef, {
        lastFailedPaymentId: input.paymentId,
        lastPaymentAttemptStatus: "failed",
        lastPaymentAttemptFailedAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp()
      });
    }

    return { recorded: true, reservationsRetained: true };
  });
}
