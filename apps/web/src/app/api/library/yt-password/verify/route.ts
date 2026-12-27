import { NextResponse } from "next/server";
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { FieldValue, Timestamp } from "firebase-admin/firestore";
import { verifyRequestIdToken } from "@/lib/auth/verify-id-token";
import { adminDb } from "@/lib/firebase/admin";
import { LEGACY_COLLECTIONS } from "@/lib/legacy/collections";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function safeEqual(leftValue: string, rightValue: string): boolean {
  const left = Buffer.from(leftValue, "utf8");
  const right = Buffer.from(rightValue, "utf8");
  return left.length === right.length && timingSafeEqual(left, right);
}

function passwordHmac(code: string): string {
  const pepper = process.env.YT_PASSWORD_PEPPER || process.env.FIREBASE_PRIVATE_KEY || "";
  if (!pepper) throw new Error("Secure code verification is not configured.");
  return createHmac("sha256", pepper).update(code).digest("hex");
}

export async function POST(request: Request) {
  try {
    const token = await verifyRequestIdToken(request);
    const body = await request.json().catch(() => ({})) as Record<string, unknown>;
    const bookId = String(body.bookId || "").trim();
    const password = String(body.password || body.code || "").trim();
    if (!/^[A-Za-z0-9_-]{1,150}$/.test(bookId) || !/^\d{6}$/.test(password)) {
      return NextResponse.json({ success: false, error: "Resource ID and six-digit code are required." }, { status: 400 });
    }

    const db = adminDb();
    const bookRef = db.collection(LEGACY_COLLECTIONS.books).doc(bookId);
    const bookSnapshot = await bookRef.get();
    if (!bookSnapshot.exists) return NextResponse.json({ success: false, error: "Class not found." }, { status: 404 });
    const book = bookSnapshot.data() || {};
    if (book.category !== "YT" || book.active === false || book.published === false || book.archived === true) {
      return NextResponse.json({ success: false, error: "This class is not available." }, { status: 404 });
    }

    const attemptId = createHash("sha256").update(token.uid + ":" + bookId).digest("hex");
    const attemptRef = db.collection(LEGACY_COLLECTIONS.ytPasswordAttempts).doc(attemptId);
    const nowMs = Date.now();
    const allowed = await db.runTransaction(async (transaction) => {
      const snapshot = await transaction.get(attemptRef);
      const data = snapshot.exists ? snapshot.data() || {} : {};
      const start = Number(data.windowStart || 0);
      const count = start > nowMs - 15 * 60 * 1000 ? Number(data.count || 0) : 0;
      if (count >= 10) return false;
      transaction.set(attemptRef, {
        userId: token.uid,
        bookId,
        windowStart: count ? start : nowMs,
        count: count + 1,
        updatedAt: FieldValue.serverTimestamp()
      }, { merge: true });
      return true;
    });
    if (!allowed) return NextResponse.json({ success: false, error: "Too many code attempts. Try again in 15 minutes." }, { status: 429 });

    const assetSnapshot = await db.collection(LEGACY_COLLECTIONS.bookAssets).doc(bookId).get();
    const asset = assetSnapshot.exists ? assetSnapshot.data() || {} : {};
    const suppliedHash = createHash("sha256").update(password).digest("hex");
    const storedHmac = String(asset.ytPasswordHmac || "");
    const storedHash = String(book.ytPasswordHash || book.ytCodeHash || asset.ytPasswordHash || asset.ytCodeHash || "");
    const legacyPlain = String(asset.ytPassword || book.ytPassword || book.ytCode || "");
    const valid = storedHmac
      ? safeEqual(passwordHmac(password), storedHmac.toLowerCase())
      : storedHash
        ? safeEqual(suppliedHash, storedHash.toLowerCase())
        : legacyPlain ? safeEqual(password, legacyPlain) : false;
    if (!valid) return NextResponse.json({ success: false, error: "Invalid access code." }, { status: 401 });

    if (!storedHmac) {
      await db.collection(LEGACY_COLLECTIONS.bookAssets).doc(bookId).set({
        ytPasswordHmac: passwordHmac(password),
        ytPasswordVersion: "hmac-v1",
        ytPasswordHash: FieldValue.delete(),
        ytCodeHash: FieldValue.delete(),
        ytPassword: FieldValue.delete(),
        ytCode: FieldValue.delete(),
        updatedAt: FieldValue.serverTimestamp()
      }, { merge: true });
      await bookRef.set({
        ytPasswordHash: FieldValue.delete(),
        ytCodeHash: FieldValue.delete(),
        ytPassword: FieldValue.delete(),
        ytCode: FieldValue.delete(),
        updatedAt: FieldValue.serverTimestamp()
      }, { merge: true });
    }

    await attemptRef.set({ count: 0, windowStart: nowMs, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
    const grantId = createHash("sha256").update(token.uid + ":" + bookId).digest("hex");
    await db.collection(LEGACY_COLLECTIONS.ytAccessGrants).doc(grantId).set({
      userId: token.uid,
      bookId,
      createdAt: Timestamp.fromMillis(nowMs),
      expiresAt: Timestamp.fromMillis(nowMs + 30 * 60 * 1000)
    });
    return NextResponse.json({ success: true, verified: true, expiresIn: 1800 }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    const unauthorized = message.includes("sign-in") || message.includes("session");
    return NextResponse.json({ success: false, error: unauthorized ? message : "Code verification failed. Please try again." }, {
      status: unauthorized ? 401 : 500,
      headers: { "Cache-Control": "no-store" }
    });
  }
}
