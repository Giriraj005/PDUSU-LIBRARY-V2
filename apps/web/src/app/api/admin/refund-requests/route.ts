import { NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { adminDb } from "@/lib/firebase/admin";
import { AuthenticationError } from "@/lib/auth/verify-id-token";
import { AuthorizationError, requireAdmin } from "@/lib/auth/require-admin";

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
    await requireAdmin(request);
    const db = adminDb();
    const [snapshot, eventSnapshot] = await Promise.all([
      db.collection("refundRequests").limit(200).get(),
      db.collection("refundRequestEvents").orderBy("createdAt", "desc").limit(500).get()
    ]);
    const eventsByOrder = new Map<string, Array<{ previousStatus: string; status: string; adminNote: string; actorRole: string; actorUid: string; razorpayRefundId: string; manualRefundAmount: number; createdAt: string | null }>>();
    for (const eventDoc of eventSnapshot.docs) {
      const event = eventDoc.data();
      const orderId = String(event.orderId || "");
      const entries = eventsByOrder.get(orderId) || [];
      entries.push({
        previousStatus: String(event.previousStatus || ""),
        status: String(event.status || ""),
        adminNote: String(event.adminNote || ""),
        actorRole: String(event.actorRole || "admin"),
        actorUid: String(event.actorUid || event.reviewedBy || ""),
        razorpayRefundId: String(event.razorpayRefundId || ""),
        manualRefundAmount: Number(event.manualRefundAmount || 0),
        createdAt: iso(event.createdAt)
      });
      eventsByOrder.set(orderId, entries);
    }
    const requests = snapshot.docs.map((doc) => {
      const data = doc.data();
      return {
        orderId: doc.id,
        userId: String(data.userId || ""),
        userEmail: String(data.userEmail || ""),
        title: String(data.title || "Study material"),
        amount: Number(data.amount || 0),
        currency: String(data.currency || "INR"),
        paymentId: String(data.razorpayPaymentId || ""),
        reason: String(data.reason || ""),
        status: String(data.status || "requested"),
        adminNote: String(data.adminNote || ""),
        razorpayRefundId: String(data.razorpayRefundId || ""),
        manualRefundAmount: Number(data.manualRefundAmount || 0),
        manualRefundRecordedAt: iso(data.manualRefundRecordedAt),
        createdAt: iso(data.createdAt),
        updatedAt: iso(data.updatedAt),
        events: eventsByOrder.get(doc.id) || []
      };
    }).sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || ""));
    return NextResponse.json({ success: true, requests }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    const status = error instanceof AuthorizationError ? 403 : error instanceof AuthenticationError ? 401 : 500;
    return NextResponse.json({ error: status === 401 ? "Sign in is required." : status === 403 ? "Administrator access is required." : "Refund requests could not be loaded." }, { status, headers: { "Cache-Control": "no-store" } });
  }
}

export async function PATCH(request: Request) {
  try {
    const admin = await requireAdmin(request);
    const body = await request.json().catch(() => ({})) as Record<string, unknown>;
    const orderId = String(body.orderId || "").trim();
    const nextStatus = String(body.status || "");
    const note = String(body.adminNote || "").replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, 1000);
    const razorpayRefundId = String(body.razorpayRefundId || "").trim();
    const manualRefundAmount = Number(body.manualRefundAmount);
    const allowed = new Set(["under_review", "approved_for_manual_processing", "declined", "manual_refund_recorded"]);
    if (!/^[A-Za-z0-9_-]{1,150}$/.test(orderId) || !allowed.has(nextStatus) || note.length < 3) {
      return NextResponse.json({ error: "Provide a valid request, review status and admin note." }, { status: 400 });
    }
    if (nextStatus === "manual_refund_recorded" &&
      (!/^rfnd_[A-Za-z0-9]{6,64}$/.test(razorpayRefundId) ||
       !Number.isFinite(manualRefundAmount) || manualRefundAmount <= 0)) {
      return NextResponse.json({ error: "Record the provider refund ID and actual refund amount to complete this review." }, { status: 400 });
    }
    const db = adminDb();
    const ref = db.collection("refundRequests").doc(orderId);
    const eventRef = db.collection("refundRequestEvents").doc();
    await db.runTransaction(async (transaction) => {
      const snapshot = await transaction.get(ref);
      if (!snapshot.exists) throw new Error("REQUEST_NOT_FOUND");
      const currentData = snapshot.data() || {};
      const current = String(currentData.status || "requested");
      const transitions: Record<string, string[]> = {
        requested: ["under_review", "declined"],
        under_review: ["approved_for_manual_processing", "declined"],
        approved_for_manual_processing: ["manual_refund_recorded"]
      };
      if (!transitions[current]?.includes(nextStatus)) throw new Error("INVALID_TRANSITION");
      if (nextStatus === "manual_refund_recorded") {
        const originalAmount = Number(currentData.amount || 0);
        if (!Number.isFinite(originalAmount) || manualRefundAmount > originalAmount) {
          throw new Error("INVALID_REFUND_AMOUNT");
        }
        const duplicateRefund = await transaction.get(
          db.collection("refundRequests").where("razorpayRefundId", "==", razorpayRefundId).limit(2)
        );
        if (duplicateRefund.docs.some((doc) => doc.id !== orderId)) throw new Error("DUPLICATE_REFUND_REFERENCE");
      }
      transaction.update(ref, {
        status: nextStatus,
        adminNote: note,
        reviewedBy: String(admin.uid),
        updatedAt: FieldValue.serverTimestamp(),
        ...(nextStatus === "manual_refund_recorded" ? {
          razorpayRefundId,
          manualRefundAmount: Math.round(manualRefundAmount * 100) / 100,
          manualRefundRecordedAt: FieldValue.serverTimestamp()
        } : {})
      });
      transaction.create(eventRef, {
        orderId,
        previousStatus: current,
        status: nextStatus,
        adminNote: note,
        reviewedBy: String(admin.uid),
        actorRole: "admin",
        actorUid: String(admin.uid),
        ...(nextStatus === "manual_refund_recorded" ? {
          razorpayRefundId,
          manualRefundAmount: Math.round(manualRefundAmount * 100) / 100
        } : {}),
        createdAt: FieldValue.serverTimestamp()
      });
    });
    return NextResponse.json({ success: true }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    const code = error instanceof Error ? error.message : "";
    if (code === "REQUEST_NOT_FOUND") return NextResponse.json({ error: "Refund request not found." }, { status: 404 });
    if (code === "INVALID_TRANSITION") return NextResponse.json({ error: "That status change is not allowed." }, { status: 409 });
    if (code === "INVALID_REFUND_AMOUNT") return NextResponse.json({ error: "Refund amount must be greater than zero and cannot exceed the original payment." }, { status: 400 });
    if (code === "DUPLICATE_REFUND_REFERENCE") return NextResponse.json({ error: "This provider refund ID is already recorded against another request." }, { status: 409 });
    const status = error instanceof AuthorizationError ? 403 : error instanceof AuthenticationError ? 401 : 500;
    return NextResponse.json({ error: status === 401 ? "Sign in is required." : status === 403 ? "Administrator access is required." : "Refund request could not be updated." }, { status, headers: { "Cache-Control": "no-store" } });
  }
}
