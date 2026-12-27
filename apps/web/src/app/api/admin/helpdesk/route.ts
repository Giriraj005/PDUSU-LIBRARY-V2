import { NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { requireAdmin, AuthorizationError } from "@/lib/auth/require-admin";
import { adminDb } from "@/lib/firebase/admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    await requireAdmin(request);
    const snapshot = await adminDb().collection("helpDeskQueries").limit(100).get();
    const items = snapshot.docs.map((doc) => ({ id: doc.id, ...doc.data() }))
      .map((item) => ({
        id: item.id, uid: String(item.uid || item.userId || ""),
        title: String(item.title || item.subject || "Support request").slice(0, 160),
        message: String(item.message || item.query || "").slice(0, 3000),
        category: String(item.category || "General").slice(0, 60),
        status: String(item.status || "open").slice(0, 30),
        adminReply: String(item.adminReply || "").slice(0, 3000),
        createdAt: item.createdAt?.toDate ? item.createdAt.toDate().toISOString() : null
      }));
    return NextResponse.json({ items }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return NextResponse.json({ error: error instanceof AuthorizationError ? "Administrator access is required." : "Unable to load support queue." }, { status: error instanceof AuthorizationError ? 403 : 500 });
  }
}

export async function PATCH(request: Request) {
  try {
    await requireAdmin(request);
    const body = await request.json().catch(() => ({})) as Record<string, unknown>;
    const id = String(body.id || "");
    const status = String(body.status || "");
    const adminReply = String(body.adminReply || "").trim();
    if (!/^[A-Za-z0-9_-]{1,180}$/.test(id) || !["open", "in_progress", "resolved", "closed"].includes(status) || adminReply.length > 3000) {
      return NextResponse.json({ error: "Invalid support update." }, { status: 400 });
    }
    await adminDb().collection("helpDeskQueries").doc(id).set({
      status, adminReply, updatedAt: FieldValue.serverTimestamp(),
      events: FieldValue.arrayUnion({ status, note: adminReply, at: new Date().toISOString() })
    }, { merge: true });
    return NextResponse.json({ success: true });
  } catch (error) {
    return NextResponse.json({ error: error instanceof AuthorizationError ? "Administrator access is required." : "Unable to update support request." }, { status: error instanceof AuthorizationError ? 403 : 500 });
  }
}
