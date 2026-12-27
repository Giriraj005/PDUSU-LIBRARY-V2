import { createHmac, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import Razorpay from "razorpay";
import { fulfillCapturedPayment, PaymentFulfillmentError } from "@/modules/payments/fulfill";
import { PaymentFailureReleaseError, releaseFailedPaymentReservations } from "@/modules/payments/release-failed";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function validWebhookSignature(rawBody: string, signature: string, secret: string): boolean {
  if (!/^[a-f0-9]{64}$/i.test(signature)) return false;
  const expected = createHmac("sha256", secret).update(rawBody).digest();
  const received = Buffer.from(signature, "hex");
  return received.length === expected.length && timingSafeEqual(expected, received);
}

function razorpayClient() {
  const keyId = process.env.RAZORPAY_KEY_ID;
  const keySecret = process.env.RAZORPAY_KEY_SECRET;
  if (!keyId || !keySecret) throw new Error("Payment provider is not configured.");
  return new Razorpay({ key_id: keyId, key_secret: keySecret });
}

export async function POST(request: Request) {
  const secret = process.env.RAZORPAY_WEBHOOK_SECRET;
  if (!secret) return NextResponse.json({ error: "Webhook is not configured." }, { status: 503 });

  const rawBody = await request.text();
  const signature = request.headers.get("x-razorpay-signature") || "";
  if (!validWebhookSignature(rawBody, signature, secret)) {
    return NextResponse.json({ error: "Invalid webhook signature." }, { status: 401 });
  }

  try {
    const event = JSON.parse(rawBody) as {
      event?: string;
      payload?: { payment?: { entity?: { id?: string; order_id?: string; amount?: number; currency?: string; status?: string } } };
    };
    const payment = event.payload?.payment?.entity;

    if (event.event === "payment.failed") {
      if (!payment?.id || !payment.order_id) {
        return NextResponse.json({ error: "Failed payment payload is incomplete." }, { status: 400 });
      }
      const client = razorpayClient();
      const confirmedPayment = await client.payments.fetch(payment.id);
      if (confirmedPayment.order_id !== payment.order_id) {
        return NextResponse.json({ error: "Failed payment does not match the webhook order." }, { status: 400 });
      }
      if (confirmedPayment.status !== "failed") {
        return NextResponse.json({ error: "Payment provider has not confirmed a failed state yet." }, { status: 409 });
      }

      // A failed payment attempt must not release reservations while another
      // payment for the same order is still authorized or captured.
      const orderPayments = await client.orders.fetchPayments(payment.order_id);
      const items = Array.isArray(orderPayments.items) ? orderPayments.items : [];
      const failedPaymentPresent = items.some((item) =>
        item.id === payment.id && item.status === "failed"
      );
      if (!failedPaymentPresent) {
        return NextResponse.json({ error: "Failed payment is not yet visible in the provider order ledger." }, { status: 409 });
      }
      const activePayment = items.some((item) =>
        !["failed", "refunded"].includes(String(item.status || ""))
      );
      if (activePayment) {
        return NextResponse.json({ received: true, skipped: true, reason: "order_has_active_payment" });
      }

      const result = await releaseFailedPaymentReservations({
        orderId: payment.order_id,
        paymentId: payment.id,
        amountPaisa: Number(confirmedPayment.amount),
        currency: String(confirmedPayment.currency || "INR")
      });
      return NextResponse.json({ received: true, ...result });
    }

    if (event.event !== "payment.captured") {
      return NextResponse.json({ received: true, ignored: true });
    }
    if (!payment?.id || !payment.order_id || payment.status !== "captured") {
      return NextResponse.json({ error: "Captured payment payload is incomplete." }, { status: 400 });
    }

    const result = await fulfillCapturedPayment({
      orderId: payment.order_id,
      paymentId: payment.id,
      amountPaisa: Number(payment.amount),
      currency: String(payment.currency || "INR")
    });
    return NextResponse.json({ received: true, ...result });
  } catch (error) {
    if (error instanceof PaymentFulfillmentError || error instanceof PaymentFailureReleaseError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    return NextResponse.json({ error: "Webhook processing failed." }, { status: 500 });
  }
}
