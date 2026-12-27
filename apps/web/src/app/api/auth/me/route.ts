import { NextResponse } from "next/server";
import { AuthenticationError, verifyRequestIdToken } from "@/lib/auth/verify-id-token";
import { adminDb } from "@/lib/firebase/admin";
import { LEGACY_COLLECTIONS } from "@/lib/legacy/collections";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const token = await verifyRequestIdToken(request);
    const snapshot = await adminDb().collection(LEGACY_COLLECTIONS.users).doc(token.uid).get();
    const profile = snapshot.exists ? snapshot.data() ?? {} : {};
    const configuredAdmins = [process.env.ADMIN_EMAIL || "", process.env.ADMIN_EMAILS || ""]
      .join(",").split(",").map((value) => value.trim().toLowerCase()).filter(Boolean);
    const isAdmin = token.admin === true || token.role === "admin" || token.role === "superadmin" ||
      (token.email_verified === true && Boolean(token.email) && configuredAdmins.includes(String(token.email).toLowerCase()));
    return NextResponse.json({
      ok: true,
      user: {
        uid: token.uid,
        email: token.email ?? null,
        emailVerified: token.email_verified === true,
        displayName: typeof profile.displayName === "string" ? profile.displayName : token.name ?? null,
        isAdmin
      }
    }, { headers: { "Cache-Control": "no-store, private" } });
  } catch (error) {
    const status = error instanceof AuthenticationError ? 401 : 500;
    return NextResponse.json({ ok: false, error: status === 401 ? "Please sign in again." : "Unable to load your account." }, {
      status,
      headers: { "Cache-Control": "no-store" }
    });
  }
}
