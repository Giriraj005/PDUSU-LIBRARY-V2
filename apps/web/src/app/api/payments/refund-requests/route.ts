import { NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { verifyRequestIdToken, AuthenticationError } from "@/lib/auth/verify-id-token";
import { adminDb } from "@/lib/firebase/admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function iso(value: unknown): string | null {
  if (!value) return null;
  const date = typeof (value as { toDate?: unknown }).toDate === "function"
    ? (value as { toDate: () => Date }).toDate()
    : new Date(value as string | number);
  return Number.isFinite(date.getTime()) ? date.toISOString() : null;
}

export async function GET(request: Request) {
  try {
    const token = await verifyRequestIdToken(request);
    const db = adminDb();
    const [orders, requests] = await Promise.all([
      db.collection("paymentOrders").where("userId", "==", token.uid).limit(100).get(),
      db.collection("refundRequests").where("userId", "==", token.uid).limit(100).get()
    ]);
    const requestByOrder = new Map(requests.docs.map((doc) => [String(doc.data().orderId || doc.id), {
      status: String(doc.data().status || "requested"),
      reason: String(doc.data().reason || ""),
      adminNote: String(doc.data().adminNote || ""),
      razorpayRefundId: String(doc.data().razorpayRefundId || ""),
      manualRefundAmount: Number(doc.data().manualRefundAmount || 0),
      manualRefundRecordedAt: iso(doc.data().manualRefundRecordedAt),
      createdAt: iso(doc.data().createdAt),
      updatedAt: iso(doc.data().updatedAt)
    }]));
    const eligibleOrders = orders.docs
      .filter((doc) => doc.data().status === "paid" && Boolean(doc.data().razorpayPaymentId) && Number(doc.data().finalAmount || 0) > 0)
      .map((doc) => {
        const data = doc.data();
        return {
          orderId: doc.id,
          title: String(data.bookTitle || data.packageTitle || "Study material"),
          amount: Number(data.finalAmount || 0),
          currency: String(data.currency || "INR"),
          paymentId: String(data.razorpayPaymentId || ""),
          paidAt: iso(data.paidAt),
          refundRequest: requestByOrder.get(doc.id) || null
        };
      });
    return NextResponse.json({ success: true, orders: eligibleOrders }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    const status = error instanceof AuthenticationError ? 401 : 500;
    return NextResponse.json({ error: status === 401 ? "Sign in is required." : "Refund requests could not be loaded." }, { status, headers: { "Cache-Control": "no-store" } });
  }
}

export async function POST(request: Request) {
  try {
    const token = await verifyRequestIdToken(request);
    const body = await request.json().catch(() => ({})) as Record<string, unknown>;
    const orderId = String(body.orderId || "").trim();
    const reason = String(body.reason || "").replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, 1000);
    if (!/^[A-Za-z0-9_-]{1,150}$/.test(orderId)) {
      return NextResponse.json({ error: "Select a valid payment order." }, { status: 400 });
    }
    if (reason.length < 10) {
      return NextResponse.json({ error: "Please explain the reason in at least 10 characters." }, { status: 400 });
    }
    const db = adminDb();
    const orderRef = db.collection("paymentOrders").doc(orderId);
    const requestRef = db.collection("refundRequests").doc(orderId);
    const eventRef = db.collection("refundRequestEvents").doc();
    await db.runTransaction(async (transaction) => {
      const [orderSnapshot, requestSnapshot] = await Promise.all([
        transaction.get(orderRef), transaction.get(requestRef)
      ]);
      if (!orderSnapshot.exists) throw new Error("ORDER_NOT_FOUND");
      const order = orderSnapshot.data() || {};
      if (order.userId !== token.uid) throw new Error("ORDER_NOT_OWNED");
      if (order.status !== "paid" || !order.razorpayPaymentId) throw new Error("ORDER_NOT_PAID");
      if (requestSnapshot.exists) throw new Error("REQUEST_EXISTS");
      transaction.create(requestRef, {
        orderId,
        userId: token.uid,
        userEmail: String(order.userEmail || token.email || ""),
        title: String(order.bookTitle || order.packageTitle || "Study material"),
        amount: Number(order.finalAmount || 0),
        currency: String(order.currency || "INR"),
        razorpayPaymentId: String(order.razorpayPaymentId),
        purchaseId: String(order.purchaseId || ""),
        reason,
        status: "requested",
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp()
      });
      transaction.create(eventRef, {
        orderId,
        previousStatus: "",
        status: "requested",
        adminNote: "Student submitted a refund request.",
        actorRole: "student",
        actorUid: token.uid,
        createdAt: FieldValue.serverTimestamp()
      });
    });
    return NextResponse.json({ success: true, message: "Your request has been submitted for manual review." }, { status: 201, headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    const code = error instanceof Error ? error.message : "";
    const known: Record<string, { status: number; message: string }> = {
      ORDER_NOT_FOUND: { status: 404, message: "Payment order not found." },
      ORDER_NOT_OWNED: { status: 403, message: "This payment order does not belong to your account." },
      ORDER_NOT_PAID: { status: 409, message: "Only successfully paid orders can have a refund request." },
      REQUEST_EXISTS: { status: 409, message: "A refund request already exists for this order." }
    };
    if (known[code]) return NextResponse.json({ error: known[code].message }, { status: known[code].status });
    const status = error instanceof AuthenticationError ? 401 : 500;
    return NextResponse.json({ error: status === 401 ? "Sign in is required." : "Your request could not be submitted." }, { status, headers: { "Cache-Control": "no-store" } });
  }
}
