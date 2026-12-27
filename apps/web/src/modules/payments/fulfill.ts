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
  return db.runTransaction(async (transaction) => {
    const [freshOrderSnapshot, purchaseSnapshot] = await Promise.all([
      transaction.get(orderRef),
      transaction.get(purchaseRef)
    ]);
    if (!freshOrderSnapshot.exists) throw new PaymentFulfillmentError("Payment order no longer exists.", 404);
    const freshOrder = freshOrderSnapshot.data() || {};
    if (input.expectedUserId && freshOrder.userId !== input.expectedUserId) {
      throw new PaymentFulfillmentError("Payment order owner mismatch.", 403);
    }
    // Re-check all payment-critical order fields inside the transaction so
    // the preflight read cannot become stale before purchase fulfillment.
    if (
      String(freshOrder.razorpayOrderId || input.orderId) !== input.orderId ||
      Number(freshOrder.finalAmountPaisa) !== input.amountPaisa ||
      String(freshOrder.currency || "INR").toUpperCase() !== input.currency.toUpperCase()
    ) {
      throw new PaymentFulfillmentError("Payment amount, currency or order reference changed during verification.", 409);
    }
    if (!["created", "authorized", "paid"].includes(String(freshOrder.status || ""))) {
      throw new PaymentFulfillmentError("Payment order is not in a fulfillable state.", 409);
    }
    if (freshOrder.status === "paid") {
      if (freshOrder.razorpayPaymentId !== input.paymentId) {
        throw new PaymentFulfillmentError("Order was already completed with another payment.", 409);
      }
      return { purchaseId: String(freshOrder.purchaseId || purchaseId), alreadyProcessed: true };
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
        buyerName: String(freshOrder.userEmail || "Student").split("@")[0],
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
        ...(freshOrder.stream ? { stream: freshOrder.stream } : {}),
        ...(freshOrder.semester ? { semester: freshOrder.semester } : {}),
        programType: freshOrder.programType || null,
        courseId: freshOrder.courseId || null,
        subCourseId: freshOrder.subCourseId || null,
        subCourseTitle: freshOrder.subCourseTitle || null,
        stream: freshOrder.stream || null,
        semester: freshOrder.semester || null,
        medium: freshOrder.medium || null,
        amount: Number(freshOrder.finalAmount),
        originalAmount: Number(freshOrder.realPrice || freshOrder.finalAmount),
        status: "approved",
        paymentMethod: "razorpay",
        razorpayOrderId: input.orderId,
        razorpayPaymentId: input.paymentId,
        createdAt: FieldValue.serverTimestamp(),
        approvedAt: FieldValue.serverTimestamp()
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
