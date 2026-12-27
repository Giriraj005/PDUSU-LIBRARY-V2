import { NextResponse } from "next/server";
import { createHmac, timingSafeEqual } from "node:crypto";
import Razorpay from "razorpay";
import { verifyRequestIdToken } from "@/lib/auth/verify-id-token";
import { fulfillCapturedPayment, PaymentFulfillmentError } from "@/modules/payments/fulfill";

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
    const body = await request.json().catch(() => ({})) as Record<string, unknown>;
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

    const payment = await client.payments.fetch(paymentId);
    if (!payment || payment.order_id !== orderId) {
      return NextResponse.json({ error: "Payment does not match this order." }, { status: 400 });
    }
    if (payment.status !== "captured") {
      return NextResponse.json({ error: "Payment has not been captured yet." }, { status: 409 });
    }

    const result = await fulfillCapturedPayment({
      orderId,
      paymentId,
      amountPaisa: Number(payment.amount),
      currency: String(payment.currency || "INR"),
      expectedUserId: token.uid
    });
    return NextResponse.json({
      success: true,
      purchaseId: result.purchaseId,
      alreadyProcessed: result.alreadyProcessed
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof PaymentFulfillmentError) {
      return NextResponse.json({ error: error.message }, { status: error.status, headers: { "Cache-Control": "no-store" } });
    }
    const message = error instanceof Error ? error.message : "";
    const unauthorized = message.includes("sign-in") || message.includes("session");
    return NextResponse.json({
      error: unauthorized ? message : "Payment verification could not be completed. If money was deducted, contact support with your payment ID."
    }, { status: unauthorized ? 401 : 500, headers: { "Cache-Control": "no-store" } });
  }
}
