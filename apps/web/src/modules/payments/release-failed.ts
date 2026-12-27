import "server-only";
import { FieldValue } from "firebase-admin/firestore";
import { adminDb } from "@/lib/firebase/admin";

export class PaymentFailureReleaseError extends Error {
  constructor(message: string, public status = 409) {
    super(message);
  }
}

export async function releaseFailedPaymentReservations(input: {
  orderId: string;
  paymentId: string;
  amountPaisa: number;
  currency: string;
}) {
  const db = adminDb();
  const orderRef = db.collection("paymentOrders").doc(input.orderId);
  const effectRef = db.collection("paymentFailureEffects").doc(input.paymentId);

  return db.runTransaction(async (transaction) => {
    const orderSnapshot = await transaction.get(orderRef);
    const effectSnapshot = await transaction.get(effectRef);
    if (!orderSnapshot.exists) return { released: false, reason: "order_not_found" };
    if (effectSnapshot.exists) return { released: false, alreadyProcessed: true };

    const order = orderSnapshot.data() || {};
    if (
      String(order.razorpayOrderId || input.orderId) !== input.orderId ||
      Number(order.finalAmountPaisa) !== input.amountPaisa ||
      String(order.currency || "INR").toUpperCase() !== input.currency.toUpperCase()
    ) {
      throw new PaymentFailureReleaseError("Failed payment does not match the stored order.", 409);
    }
    if (order.status === "paid") return { released: false, reason: "order_already_paid" };
    if (!["created", "authorized", "failed"].includes(String(order.status || ""))) {
      return { released: false, reason: "order_not_releasable" };
    }

    const userId = String(order.userId || "");
    const couponId = String(order.couponId || "");
    const couponReservationRef = couponId ? db.collection("couponReservations").doc(input.orderId) : null;
    const couponUserReservationRef = couponId && userId
      ? db.collection("couponUserReservations").doc(couponId + "_" + userId)
      : null;
    const couponRef = couponId ? db.collection("coupons").doc(couponId) : null;
    const creditReservationRef = db.collection("paymentCreditReservations").doc(input.orderId);
    const buyerRef = userId ? db.collection("users").doc(userId) : null;

    const [couponSnapshot, couponReservationSnapshot, couponUserReservationSnapshot,
      creditReservationSnapshot, buyerSnapshot] = await Promise.all([
      couponRef ? transaction.get(couponRef) : Promise.resolve(null),
      couponReservationRef ? transaction.get(couponReservationRef) : Promise.resolve(null),
      couponUserReservationRef ? transaction.get(couponUserReservationRef) : Promise.resolve(null),
      transaction.get(creditReservationRef),
      buyerRef ? transaction.get(buyerRef) : Promise.resolve(null)
    ]);

    if (couponReservationSnapshot?.exists) {
      if (couponRef && couponSnapshot?.exists) {
        const reservedCount = Math.max(0, Number(couponSnapshot.data()?.reservedCount) || 0);
        transaction.update(couponRef, {
          reservedCount: Math.max(0, reservedCount - 1),
          updatedAt: FieldValue.serverTimestamp()
        });
      }
      transaction.delete(couponReservationRef!);
    }
    if (couponUserReservationSnapshot?.exists) transaction.delete(couponUserReservationRef!);

    if (creditReservationSnapshot.exists) {
      const reservedForOrder = Math.max(0, Number(creditReservationSnapshot.data()?.amount) || 0);
      if (buyerRef && buyerSnapshot?.exists) {
        const buyer = buyerSnapshot.data() || {};
        const reservedTotal = Math.max(0, Number(buyer.referralCreditsReserved) || 0);
        transaction.update(buyerRef, {
          referralCreditsReserved: Math.max(0, reservedTotal - reservedForOrder),
          updatedAt: FieldValue.serverTimestamp()
        });
      }
      transaction.delete(creditReservationRef);
    }

    transaction.update(orderRef, {
      status: "failed",
      paymentStatus: "failed",
      razorpayFailedPaymentId: input.paymentId,
      failedAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp()
    });
    transaction.create(effectRef, {
      orderId: input.orderId,
      paymentId: input.paymentId,
      userId,
      couponReservationReleased: Boolean(couponReservationSnapshot?.exists),
      creditReservationReleased: creditReservationSnapshot.exists,
      appliedAt: FieldValue.serverTimestamp()
    });
    return {
      released: true,
      couponReservationReleased: Boolean(couponReservationSnapshot?.exists),
      creditReservationReleased: creditReservationSnapshot.exists
    };
  });
}
