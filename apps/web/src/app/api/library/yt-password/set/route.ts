import { NextResponse } from "next/server";
import { createHmac } from "node:crypto";
import { FieldValue } from "firebase-admin/firestore";
import { AuthorizationError, requireAdmin } from "@/lib/auth/require-admin";
import { AuthenticationError } from "@/lib/auth/verify-id-token";
import { adminDb } from "@/lib/firebase/admin";
import { LEGACY_COLLECTIONS } from "@/lib/legacy/collections";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    await requireAdmin(request);
    const body = await request.json().catch(() => ({})) as Record<string, unknown>;
    const bookId = String(body.bookId || "").trim();
    const code = String(body.password || body.code || "").trim();
    if (!/^[A-Za-z0-9_-]{1,150}$/.test(bookId) || !/^\d{6}$/.test(code)) {
      return NextResponse.json({ success: false, error: "Resource ID and a six-digit code are required." }, { status: 400 });
    }
    const pepper = process.env.YT_PASSWORD_PEPPER || process.env.FIREBASE_PRIVATE_KEY || "";
    if (!pepper) return NextResponse.json({ success: false, error: "Secure code storage is not configured." }, { status: 503 });
    const db = adminDb();
    const bookRef = db.collection(LEGACY_COLLECTIONS.books).doc(bookId);
    const snapshot = await bookRef.get();
    if (!snapshot.exists || snapshot.data()?.category !== "YT") {
      return NextResponse.json({ success: false, error: "Video class not found." }, { status: 404 });
    }
    const hmac = createHmac("sha256", pepper).update(code).digest("hex");
    await db.collection(LEGACY_COLLECTIONS.bookAssets).doc(bookId).set({
      ytPasswordHmac: hmac,
      ytPasswordVersion: "hmac-v1",
      ytPasswordHash: FieldValue.delete(),
      ytCodeHash: FieldValue.delete(),
      ytPassword: FieldValue.delete(),
      ytCode: FieldValue.delete(),
      updatedAt: FieldValue.serverTimestamp()
    }, { merge: true });
    await bookRef.set({
      hasYtPassword: true,
      ytPasswordHash: FieldValue.delete(),
      ytCodeHash: FieldValue.delete(),
      ytPassword: FieldValue.delete(),
      ytCode: FieldValue.delete(),
      updatedAt: FieldValue.serverTimestamp()
    }, { merge: true });
    return NextResponse.json({ success: true });
  } catch (error) {
    if (error instanceof AuthenticationError) return NextResponse.json({ success: false, error: error.message }, { status: 401 });
    if (error instanceof AuthorizationError) return NextResponse.json({ success: false, error: error.message }, { status: 403 });
    return NextResponse.json({ success: false, error: "Could not securely save the video access code." }, { status: 500 });
  }
}
