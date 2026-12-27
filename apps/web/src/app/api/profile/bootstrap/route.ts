import { randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { AuthenticationError, verifyRequestIdToken } from "@/lib/auth/verify-id-token";
import { adminDb } from "@/lib/firebase/admin";
import { LEGACY_COLLECTIONS } from "@/lib/legacy/collections";

export const runtime = "nodejs";

function newReferralCode(): string {
  return randomBytes(5).toString("hex").toUpperCase();
}

async function ensureReferralCode(uid: string): Promise<string> {
  const db = adminDb();
  const userRef = db.collection(LEGACY_COLLECTIONS.users).doc(uid);

  for (let attempt = 0; attempt < 8; attempt += 1) {
    const code = newReferralCode();
    const codeRef = db.collection(LEGACY_COLLECTIONS.referralCodes).doc(code);
    const result = await db.runTransaction(async (transaction) => {
      const userSnapshot = await transaction.get(userRef);
      const user = userSnapshot.exists ? userSnapshot.data() || {} : {};
      const existingCode = typeof user.referralCode === "string" ? user.referralCode.trim().toUpperCase() : "";
      if (existingCode) return { code: existingCode, collision: false };

      const [codeSnapshot, legacyOwnerQuery] = await Promise.all([
        transaction.get(codeRef),
        transaction.get(db.collection(LEGACY_COLLECTIONS.users).where("referralCode", "==", code).limit(1))
      ]);
      if (codeSnapshot.exists || !legacyOwnerQuery.empty) return { code: "", collision: true };

      const profile: Record<string, unknown> = {
        uid,
        referralCode: code,
        referralCredits: Number.isFinite(Number(user.referralCredits)) ? Math.max(0, Number(user.referralCredits)) : 0,
        referralCreditsReserved: Number.isFinite(Number(user.referralCreditsReserved)) ? Math.max(0, Number(user.referralCreditsReserved)) : 0,
        referralCount: Number.isFinite(Number(user.referralCount)) ? Math.max(0, Number(user.referralCount)) : 0,
        updatedAt: FieldValue.serverTimestamp()
      };
      if (!userSnapshot.exists) {
        profile.email = null;
        profile.createdAt = FieldValue.serverTimestamp();
      }
      transaction.set(userRef, profile, { merge: true });
      transaction.create(codeRef, {
        uid,
        referralCode: code,
        createdAt: FieldValue.serverTimestamp()
      });
      return { code, collision: false };
    });
    if (!result.collision) return result.code;
  }
  throw new Error("A unique referral code could not be assigned. Please retry.");
}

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
    const referralCode = await ensureReferralCode(token.uid);
    return NextResponse.json({ ok: true, uid: token.uid, referralCode });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unable to create profile.";
    const status = error instanceof AuthenticationError ? 401 : 500;
    return NextResponse.json({ error: message }, { status });
  }
}
