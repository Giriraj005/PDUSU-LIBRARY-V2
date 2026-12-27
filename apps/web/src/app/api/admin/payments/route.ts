import { NextResponse } from "next/server";
import { adminDb } from "@/lib/firebase/admin";
import { AuthenticationError } from "@/lib/auth/verify-id-token";
import { AuthorizationError, requireAdmin } from "@/lib/auth/require-admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function iso(value: unknown): string | null {
  if (!value) return null;
  if (typeof (value as { toDate?: unknown }).toDate === "function") {
    return (value as { toDate: () => Date }).toDate().toISOString();
  }
  const date = new Date(value as string | number);
  return Number.isFinite(date.getTime()) ? date.toISOString() : null;
}

export async function GET(request: Request) {
  try {
    await requireAdmin(request);
    const db = adminDb();
    const [snapshot, couponReservations, creditReservations] = await Promise.all([
      db.collection("paymentOrders").orderBy("createdAt", "desc").limit(100).get(),
      db.collection("couponReservations").limit(100).get(),
      db.collection("paymentCreditReservations").limit(100).get()
    ]);
    const payments = snapshot.docs.map((doc) => {
      const data = doc.data();
      return {
        orderId: doc.id,
        userId: String(data.userId || ""),
        userEmail: String(data.userEmail || ""),
        title: String(data.bookTitle || data.packageTitle || "Study material"),
        purchaseType: String(data.purchaseType || "unknown"),
        status: String(data.status || "unknown"),
        currency: String(data.currency || "INR"),
        realAmount: Number(data.realPrice || 0),
        finalAmount: Number(data.finalAmount || 0),
        couponDiscount: Number(data.couponDiscount || 0),
        referralDiscount: Number(data.referralDiscount || 0),
        creditsUsed: Number(data.creditsUsed || 0),
        couponCode: String(data.couponCode || ""),
        referralCode: String(data.referralCode || ""),
        razorpayPaymentId: String(data.razorpayPaymentId || ""),
        lastFailedPaymentId: String(data.lastFailedPaymentId || ""),
        lastPaymentAttemptStatus: String(data.lastPaymentAttemptStatus || ""),
        lastPaymentAttemptFailedAt: iso(data.lastPaymentAttemptFailedAt),
        purchaseId: String(data.purchaseId || ""),
        createdAt: iso(data.createdAt),
        paidAt: iso(data.paidAt)
      };
    });
    const reservations = [
      ...couponReservations.docs.map((doc) => {
        const data = doc.data();
        return {
          kind: "coupon",
          orderId: String(data.orderId || doc.id),
          userId: String(data.userId || ""),
          reference: String(data.couponId || ""),
          amount: 0,
          createdAt: iso(data.createdAt)
        };
      }),
      ...creditReservations.docs.map((doc) => {
        const data = doc.data();
        return {
          kind: "referral_credit",
          orderId: String(data.orderId || doc.id),
          userId: String(data.userId || ""),
          reference: "Referral credits",
          amount: Number(data.amount || 0),
          createdAt: iso(data.createdAt)
        };
      })
    ].sort((a, b) => (a.createdAt || "").localeCompare(b.createdAt || ""));
    return NextResponse.json({ success: true, payments, reservations }, {
      headers: { "Cache-Control": "no-store" }
    });
  } catch (error) {
    const status = error instanceof AuthorizationError ? 403 : error instanceof AuthenticationError ? 401 : 500;
    return NextResponse.json({
      error: status === 401 ? "Sign in is required." : status === 403 ? "Administrator access is required." : "Payment records could not be loaded."
    }, { status, headers: { "Cache-Control": "no-store" } });
  }
}
