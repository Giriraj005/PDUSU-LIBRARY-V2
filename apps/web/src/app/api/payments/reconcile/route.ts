import { createHmac, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import Razorpay from "razorpay";
import { adminDb } from "@/lib/firebase/admin";
import { fulfillCapturedPayment, PaymentFulfillmentError } from "@/modules/payments/fulfill";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function authorized(request: Request, secret: string): boolean {
  const supplied = request.headers.get("authorization") || "";
  const token = supplied.replace(/^Bearer\s+/i, "");
  if (!token || token.length !== secret.length) return false;
  const expected = createHmac("sha256", secret).update("pdusu-payment-reconciliation").digest();
  const received = createHmac("sha256", secret).update(token).digest();
  return timingSafeEqual(expected, received);
}

export async function POST(request: Request) {
  const secret = process.env.PAYMENT_RECONCILIATION_SECRET;
  if (!secret) return NextResponse.json({ error: "Payment reconciliation is not configured." }, { status: 503 });
  if (!authorized(request, secret)) return NextResponse.json({ error: "Unauthorized." }, { status: 401 });

  const keyId = process.env.RAZORPAY_KEY_ID;
  const keySecret = process.env.RAZORPAY_KEY_SECRET;
  if (!keyId || !keySecret) return NextResponse.json({ error: "Payment provider is not configured." }, { status: 503 });

  const db = adminDb();
  const client = new Razorpay({ key_id: keyId, key_secret: keySecret });
  const cutoff = Date.now() - 10 * 60 * 1000;
  const snapshot = await db.collection("paymentOrders").orderBy("createdAt", "asc").limit(50).get();
  const candidates = snapshot.docs.filter((doc) => {
    const data = doc.data();
    const createdAt = data.createdAt?.toMillis?.();
    return ["created", "authorized"].includes(String(data.status || "")) &&
      typeof createdAt === "number" && createdAt <= cutoff;
  }).slice(0, 10);

  let inspected = 0;
  let fulfilled = 0;
  let alreadyProcessed = 0;
  let errors = 0;

  for (const doc of candidates) {
    inspected += 1;
    const order = doc.data();
    try {
      const response = await client.orders.fetchPayments(doc.id);
      const payments = Array.isArray(response.items) ? response.items : [];
      const captured = payments.find((payment) =>
        payment.status === "captured" &&
        payment.order_id === doc.id &&
        Number(payment.amount) === Number(order.finalAmountPaisa) &&
        String(payment.currency || "INR").toUpperCase() === String(order.currency || "INR").toUpperCase()
      );
      if (!captured?.id) continue;
      const result = await fulfillCapturedPayment({
        orderId: doc.id,
        paymentId: captured.id,
        amountPaisa: Number(captured.amount),
        currency: String(captured.currency || "INR")
      });
      if (result.alreadyProcessed) alreadyProcessed += 1;
      else fulfilled += 1;
    } catch (error) {
      errors += 1;
      if (error instanceof PaymentFulfillmentError && error.status < 500) continue;
    }
  }

  return NextResponse.json({
    success: true,
    inspected,
    fulfilled,
    alreadyProcessed,
    errors
  }, { headers: { "Cache-Control": "no-store" } });
}
