import { NextResponse } from "next/server";
import { AuthenticationError, verifyRequestIdToken } from "@/lib/auth/verify-id-token";
import { hasAdminAccess } from "@/lib/auth/require-admin";
import { adminDb } from "@/lib/firebase/admin";
import { LEGACY_COLLECTIONS } from "@/lib/legacy/collections";

export const runtime = "nodejs";

export async function GET(request: Request) {
  try {
    const token = await verifyRequestIdToken(request);
    const snapshot = await adminDb().collection(LEGACY_COLLECTIONS.users).doc(token.uid).get();
    const profile = snapshot.exists ? snapshot.data() || {} : {};
    return NextResponse.json({
      uid: token.uid,
      email: token.email || null,
      displayName: typeof profile.displayName === "string" ? profile.displayName : typeof profile.name === "string" ? profile.name : null,
      referralCode: typeof profile.referralCode === "string" ? profile.referralCode : null,
      referralCredits: Math.max(0, Number(profile.referralCredits) || 0),
      referralCount: Math.max(0, Number(profile.referralCount) || 0),
      emailVerified: token.email_verified === true,
      isAdmin: hasAdminAccess(token)
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Authentication failed.";
    return NextResponse.json({ error: message }, { status: error instanceof AuthenticationError ? 401 : 500 });
  }
}
