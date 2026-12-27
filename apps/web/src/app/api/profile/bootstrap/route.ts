import { NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { AuthenticationError, verifyRequestIdToken } from "@/lib/auth/verify-id-token";
import { adminDb } from "@/lib/firebase/admin";
import { LEGACY_COLLECTIONS } from "@/lib/legacy/collections";

export const runtime = "nodejs";

export async function POST(request: Request) {
  try {
    const token = await verifyRequestIdToken(request);
    const body = (await request.json().catch(() => ({}))) as { displayName?: unknown };
    const displayName =
      typeof body.displayName === "string" ? body.displayName.trim().slice(0, 80) : "";
    const userRef = adminDb().collection(LEGACY_COLLECTIONS.users).doc(token.uid);
    const existing = await userRef.get();

    const profile: Record<string, unknown> = {
      uid: token.uid,
      email: token.email || null,
      updatedAt: FieldValue.serverTimestamp()
    };
    if (displayName) profile.displayName = displayName;
    if (!existing.exists) profile.createdAt = FieldValue.serverTimestamp();

    await userRef.set(profile, { merge: true });
    return NextResponse.json({ ok: true, uid: token.uid });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unable to create profile.";
    const status = message.includes("sign-in") || message.includes("session") ? 401 : 400;
    return NextResponse.json({ error: message }, { status });
  }
}
