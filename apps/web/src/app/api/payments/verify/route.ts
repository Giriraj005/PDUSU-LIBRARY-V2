import { NextResponse } from "next/server";
import { createHmac, timingSafeEqual } from "node:crypto";
import Razorpay from "razorpay";
import { FieldValue } from "firebase-admin/firestore";
import { verifyRequestIdToken } from "@/lib/auth/verify-id-token";
import { adminDb } from "@/lib/firebase/admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function getRazorpay() {
  const keyId = process.env.RAZORPAY_KEY_ID;
  const keySecret = process.env.RAZORPAY_KEY_SECRET;
  if (!keyId || !keySecret) throw new Error("Razorpay is not configured on the server.");
  return { client: new Razorpay({ key_id: keyId, key_secret: keySecret }), keySecret };
}

function validSignature(orderId: string, paymentId: string, signature: string, secret: string): boolean {
  if (!/^[a-f0-9]{64}$/i.test(signature)) return false;
  const expected = createHmac("sha256", secret).update(orderId + "|" + paymentId).digest();
  const received = Buffer.from(signature, "hex");
  return received.length === expected.length && timingSafeEqual(expected, received);
}

export async function POST(request: Request) {
  try {
    const token = await verifyRequestIdToken(request);
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const orderId = typeof body.razorpay_order_id === "string" ? body.razorpay_order_id.trim() : "";
    const paymentId = typeof body.razorpay_payment_id === "string" ? body.razorpay_payment_id.trim() : "";
    const signature = typeof body.razorpay_signature === "string" ? body.razorpay_signature.trim() : "";
    if (!orderId || !paymentId || !signature) {
      return NextResponse.json({ error: "Payment verification details are incomplete." }, { status: 400 });
    }

    const { client, keySecret } = getRazorpay();
    if (!validSignature(orderId, paymentId, signature, keySecret)) {
      return NextResponse.json({ error: "Payment signature is invalid." }, { status: 400 });
    }

    const db = adminDb();
    const orderRef = db.collection("paymentOrders").doc(orderId);
    const orderSnapshot = await orderRef.get();
    if (!orderSnapshot.exists) return NextResponse.json({ error: "Payment order not found." }, { status: 404 });
    const orderData = orderSnapshot.data() || {};
    if (orderData.userId !== token.uid) return NextResponse.json({ error: "This payment order belongs to another account." }, { status: 403 });

    const payment = await client.payments.fetch(paymentId);
    if (!payment || payment.order_id !== orderId) {
      return NextResponse.json({ error: "Payment does not match this order." }, { status: 400 });
    }
    if (String(payment.currency || "").toUpperCase() !== String(orderData.currency || "INR").toUpperCase()) {
      return NextResponse.json({ error: "Payment currency does not match the order." }, { status: 400 });
    }
    if (Number(payment.amount) !== Number(orderData.finalAmountPaisa)) {
      await orderRef.set({ status: "amount_mismatch", checkedAt: FieldValue.serverTimestamp() }, { merge: true });
      return NextResponse.json({ error: "Payment amount does not match the order." }, { status: 400 });
    }
    if (payment.status !== "captured") {
      return NextResponse.json({ error: "Payment has not been captured yet." }, { status: 409 });
    }

    const purchaseId = "rzp_" + paymentId;
    const purchaseRef = db.collection("purchases").doc(purchaseId);
    const result = await db.runTransaction(async (transaction) => {
      const [freshOrderSnapshot, purchaseSnapshot] = await Promise.all([
        transaction.get(orderRef),
        transaction.get(purchaseRef)
      ]);
      if (!freshOrderSnapshot.exists) throw new Error("Payment order no longer exists.");
      const freshOrder = freshOrderSnapshot.data() || {};
      if (freshOrder.userId !== token.uid) throw new Error("Payment order owner mismatch.");
      if (freshOrder.status === "paid") {
        if (freshOrder.razorpayPaymentId !== paymentId) throw new Error("Order was already completed with another payment.");
        return { purchaseId: String(freshOrder.purchaseId || purchaseId), alreadyProcessed: true };
      }
      if (purchaseSnapshot.exists) {
        const existing = purchaseSnapshot.data() || {};
        if (existing.userId !== token.uid || existing.razorpayOrderId !== orderId) {
          throw new Error("This payment is already associated with another purchase.");
        }
      } else {
        transaction.create(purchaseRef, {
          userId: token.uid,
          userEmail: freshOrder.userEmail || token.email || "",
          buyerName: token.name || (token.email || "Student").split("@")[0],
          bookId: freshOrder.bookId,
          bookTitle: freshOrder.bookTitle,
          packageId: freshOrder.packageId || null,
          packageTitle: freshOrder.packageTitle || freshOrder.bookTitle,
          purchaseType: freshOrder.purchaseType || null,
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
          razorpayOrderId: orderId,
          razorpayPaymentId: paymentId,
          createdAt: FieldValue.serverTimestamp(),
          approvedAt: FieldValue.serverTimestamp()
        });
      }
      transaction.set(orderRef, {
        status: "paid",
        razorpayPaymentId: paymentId,
        paymentStatus: payment.status,
        purchaseId,
        paidAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp()
      }, { merge: true });
      return { purchaseId, alreadyProcessed: false };
    });

    return NextResponse.json({ success: true, purchaseId: result.purchaseId, alreadyProcessed: result.alreadyProcessed }, {
      headers: { "Cache-Control": "no-store" }
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    const unauthorized = message.includes("sign-in") || message.includes("session");
    return NextResponse.json({
      error: unauthorized ? message : "Payment verification could not be completed. If money was deducted, contact support with your payment ID."
    }, { status: unauthorized ? 401 : 500, headers: { "Cache-Control": "no-store" } });
  }
}
