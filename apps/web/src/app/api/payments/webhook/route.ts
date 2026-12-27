import { createHmac, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { fulfillCapturedPayment, PaymentFulfillmentError } from "@/modules/payments/fulfill";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function validWebhookSignature(rawBody: string, signature: string, secret: string): boolean {
  if (!/^[a-f0-9]{64}$/i.test(signature)) return false;
  const expected = createHmac("sha256", secret).update(rawBody).digest();
  const received = Buffer.from(signature, "hex");
  return received.length === expected.length && timingSafeEqual(expected, received);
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
    if (event.event !== "payment.captured") {
      return NextResponse.json({ received: true, ignored: true });
    }
    const payment = event.payload?.payment?.entity;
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
    if (error instanceof PaymentFulfillmentError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    return NextResponse.json({ error: "Webhook processing failed." }, { status: 500 });
  }
}
