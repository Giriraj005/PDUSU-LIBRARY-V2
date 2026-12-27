import { FieldValue } from "firebase-admin/firestore";
import { adminDb } from "@/lib/firebase/admin";

export class PaymentFulfillmentError extends Error {
  constructor(message: string, public status = 409) {
    super(message);
  }
}

export async function fulfillCapturedPayment(input: {
  orderId: string;
  paymentId: string;
  amountPaisa: number;
  currency: string;
  expectedUserId?: string;
}) {
  const db = adminDb();
  const orderRef = db.collection("paymentOrders").doc(input.orderId);
  const orderSnapshot = await orderRef.get();
  if (!orderSnapshot.exists) throw new PaymentFulfillmentError("Payment order not found.", 404);
  const orderData = orderSnapshot.data() || {};
  if (input.expectedUserId && orderData.userId !== input.expectedUserId) {
    throw new PaymentFulfillmentError("This payment order belongs to another account.", 403);
  }
  if (Number(orderData.finalAmountPaisa) !== input.amountPaisa ||
      String(orderData.currency || "INR").toUpperCase() !== input.currency.toUpperCase()) {
    await orderRef.set({ status: "amount_mismatch", checkedAt: FieldValue.serverTimestamp() }, { merge: true });
    throw new PaymentFulfillmentError("Payment amount or currency does not match the order.", 400);
  }

  const purchaseId = "rzp_" + input.paymentId;
  const purchaseRef = db.collection("purchases").doc(purchaseId);
  const effectRef = db.collection("paymentEffects").doc(input.paymentId);
  const couponId = String(orderData.couponId || "");
  const couponRef = couponId ? db.collection("coupons").doc(couponId) : null;
  const couponReservationRef = couponId ? db.collection("couponReservations").doc(input.orderId) : null;
  const couponUserReservationRef = couponId ? db.collection("couponUserReservations").doc(couponId + "_" + String(orderData.userId)) : null;
  const buyerRef = db.collection("users").doc(String(orderData.userId));
  const creditReservationRef = db.collection("paymentCreditReservations").doc(input.orderId);
  const referrerUid = orderData.referrerUid && orderData.referrerUid !== orderData.userId ? String(orderData.referrerUid) : "";
  const referrerRef = referrerUid ? db.collection("users").doc(referrerUid) : null;
  const referralRef = referrerUid ? db.collection("referralTransactions").doc(purchaseId) : null;
  const buyerNotificationRef = db.collection("notifications").doc();
  const referrerNotificationRef = referrerUid ? db.collection("notifications").doc() : null;
  const buyerName = String(orderData.userEmail || "Student").split("@")[0] || "Student";

  return db.runTransaction(async (transaction) => {
    const reads = await Promise.all([
      transaction.get(orderRef),
      transaction.get(purchaseRef),
      transaction.get(effectRef),
      couponRef ? transaction.get(couponRef) : Promise.resolve(null),
      couponReservationRef ? transaction.get(couponReservationRef) : Promise.resolve(null),
      couponUserReservationRef ? transaction.get(couponUserReservationRef) : Promise.resolve(null),
      transaction.get(buyerRef),
      transaction.get(creditReservationRef),
      referrerRef ? transaction.get(referrerRef) : Promise.resolve(null),
      referralRef ? transaction.get(referralRef) : Promise.resolve(null)
    ]);
    const [freshOrderSnapshot, purchaseSnapshot, effectSnapshot, couponSnapshot,
      couponReservationSnapshot, couponUserReservationSnapshot, buyerSnapshot,
      creditReservationSnapshot, referrerSnapshot, referralSnapshot] = reads;

    if (!freshOrderSnapshot.exists) throw new PaymentFulfillmentError("Payment order no longer exists.", 404);
    const freshOrder = freshOrderSnapshot.data() || {};
    if (input.expectedUserId && freshOrder.userId !== input.expectedUserId) {
      throw new PaymentFulfillmentError("Payment order owner mismatch.", 403);
    }
    if (
      String(freshOrder.razorpayOrderId || input.orderId) !== input.orderId ||
      Number(freshOrder.finalAmountPaisa) !== input.amountPaisa ||
      String(freshOrder.currency || "INR").toUpperCase() !== input.currency.toUpperCase()
    ) {
      throw new PaymentFulfillmentError("Payment amount, currency or order reference changed during verification.", 409);
    }
    if (![ "created", "authorized", "paid" ].includes(String(freshOrder.status || ""))) {
      throw new PaymentFulfillmentError("Payment order is not in a fulfillable state.", 409);
    }
    if (freshOrder.status === "paid") {
      if (freshOrder.razorpayPaymentId !== input.paymentId) {
        throw new PaymentFulfillmentError("Order was already completed with another payment.", 409);
      }
      if (effectSnapshot.exists) {
        return { purchaseId: String(freshOrder.purchaseId || purchaseId), alreadyProcessed: true };
      }
      // A previous release may have marked the order paid before effects existed.
      // Continue below and repair effects idempotently.
    }

    if (purchaseSnapshot.exists) {
      const existing = purchaseSnapshot.data() || {};
      if (existing.userId !== freshOrder.userId || existing.razorpayOrderId !== input.orderId) {
        throw new PaymentFulfillmentError("This payment is already associated with another purchase.", 409);
      }
    } else {
      transaction.create(purchaseRef, {
        userId: freshOrder.userId,
        userEmail: freshOrder.userEmail || "",
        buyerName,
        bookId: freshOrder.bookId,
        bookTitle: freshOrder.bookTitle,
        packageId: freshOrder.packageId || null,
        packageTitle: freshOrder.packageTitle || freshOrder.bookTitle,
        purchaseType: freshOrder.purchaseType || null,
        isCombo: freshOrder.isCombo === true,
        ...(freshOrder.isCombo === true ? { bookIds: Array.isArray(freshOrder.bookIds) ? freshOrder.bookIds : [] } : {}),
        isUnitBundle: freshOrder.isUnitBundle === true,
        ...(freshOrder.isUnitBundle === true ? {
          unitBookIds: Array.isArray(freshOrder.unitBookIds) ? freshOrder.unitBookIds : [],
          subject: String(freshOrder.subject || "")
        } : {}),
        programType: freshOrder.programType || null,
        courseId: freshOrder.courseId || null,
        subCourseId: freshOrder.subCourseId || null,
        subCourseTitle: freshOrder.subCourseTitle || null,
        stream: freshOrder.stream || null,
        semester: freshOrder.semester || null,
        medium: freshOrder.medium || null,
        amount: Number(freshOrder.finalAmount),
        originalAmount: Number(freshOrder.realPrice || freshOrder.finalAmount),
        couponDiscount: Number(freshOrder.couponDiscount || 0),
        referralDiscount: Number(freshOrder.referralDiscount || 0),
        creditsUsed: Number(freshOrder.creditsUsed || 0),
        status: "approved",
        paymentMethod: "razorpay",
        razorpayOrderId: input.orderId,
        razorpayPaymentId: input.paymentId,
        createdAt: FieldValue.serverTimestamp(),
        approvedAt: FieldValue.serverTimestamp()
      });
    }

    if (!effectSnapshot.exists) {
      if (couponRef && couponSnapshot?.exists) {
        const coupon = couponSnapshot.data() || {};
        const reservedCount = Math.max(0, Number(coupon.reservedCount) || 0);
        transaction.update(couponRef, {
          usedCount: FieldValue.increment(1),
          reservedCount: Math.max(0, reservedCount - (couponReservationSnapshot?.exists ? 1 : 0)),
          usedBy: FieldValue.arrayUnion(String(freshOrder.userId)),
          updatedAt: FieldValue.serverTimestamp()
        });
      }
      if (couponReservationSnapshot?.exists) transaction.delete(couponReservationRef!);
      if (couponUserReservationSnapshot?.exists) transaction.delete(couponUserReservationRef!);

      const creditsRequested = Math.max(0, Number(freshOrder.creditsUsed) || 0);
      let creditsApplied = 0;
      if (creditsRequested > 0) {
        if (!buyerSnapshot?.exists || !creditReservationSnapshot?.exists) {
          throw new PaymentFulfillmentError("Reserved referral credits are missing; payment fulfillment needs review.", 409);
        }
        const buyer = buyerSnapshot.data() || {};
        const reservedTotal = Math.max(0, Number(buyer.referralCreditsReserved) || 0);
        const balance = Math.max(0, Number(buyer.referralCredits) || 0);
        const reservedForOrder = Math.max(0, Number(creditReservationSnapshot.data()?.amount) || 0);
        if (reservedForOrder !== creditsRequested || reservedTotal < reservedForOrder || balance < creditsRequested) {
          throw new PaymentFulfillmentError("Reserved referral credit balance does not match this order; payment fulfillment needs review.", 409);
        }
        creditsApplied = creditsRequested;
        transaction.update(buyerRef, {
          referralCredits: balance - creditsApplied,
          referralCreditsReserved: reservedTotal - reservedForOrder,
          creditsUsed: FieldValue.increment(creditsApplied)
        });
        transaction.delete(creditReservationRef);
      }

      if (referrerRef && referrerSnapshot?.exists && referralRef && !referralSnapshot?.exists) {
        transaction.create(referralRef, {
          referrerUid,
          buyerUid: String(freshOrder.userId),
          buyerEmail: freshOrder.userEmail || "",
          buyerName,
          bookTitle: freshOrder.bookTitle,
          packageId: freshOrder.packageId || null,
          packageTitle: freshOrder.packageTitle || freshOrder.bookTitle,
          courseId: freshOrder.courseId || null,
          courseTitle: freshOrder.courseTitle || null,
          referralCode: freshOrder.referralCode || null,
          purchaseId,
          purchaseAmount: Number(freshOrder.finalAmount),
          referrerReward: 15,
          buyerDiscount: 10,
          status: "credited",
          createdAt: FieldValue.serverTimestamp(),
          creditedAt: FieldValue.serverTimestamp()
        });
        transaction.update(referrerRef, {
          referralCredits: FieldValue.increment(15),
          referralCount: FieldValue.increment(1)
        });
        transaction.create(referrerNotificationRef!, {
          userId: referrerUid,
          type: "referral_credited",
          title: "Referral Credit Mila! 🎁",
          message: buyerName + " ne tumhara referral code use kiya! ₹15 turant credit ho gaye. 🎉",
          read: false,
          createdAt: FieldValue.serverTimestamp()
        });
      }

      transaction.create(buyerNotificationRef, {
        userId: String(freshOrder.userId),
        type: "payment_approved",
        title: "Payment Approved! ✅",
        message: "₹" + String(freshOrder.finalAmount) + " ka payment verify ho gaya. \"" + String(freshOrder.bookTitle || "Study material") + "\" ab access kar sakte ho!",
        read: false,
        createdAt: FieldValue.serverTimestamp()
      });
      transaction.create(effectRef, {
        userId: String(freshOrder.userId),
        orderId: input.orderId,
        purchaseId,
        creditsApplied,
        appliedAt: FieldValue.serverTimestamp()
      });
    }

    transaction.set(orderRef, {
      status: "paid",
      razorpayPaymentId: input.paymentId,
      paymentStatus: "captured",
      purchaseId,
      paidAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp()
    }, { merge: true });
    return { purchaseId, alreadyProcessed: false };
  });
}
