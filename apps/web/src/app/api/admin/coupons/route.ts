import { NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { adminDb } from "@/lib/firebase/admin";
import { AuthenticationError } from "@/lib/auth/verify-id-token";
import { AuthorizationError, requireAdmin } from "@/lib/auth/require-admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type CouponInput = {
  code: string;
  discountType: "flat" | "percent";
  discountValue: number;
  maxUses: number;
  expiresAt: Date | null;
  oneUsePerUser: boolean;
  active: boolean;
};

function parseCoupon(body: Record<string, unknown>): CouponInput | null {
  const code = String(body.code || "").trim().toUpperCase().replace(/\s+/g, "");
  const discountType = body.discountType === "percent" ? "percent" : body.discountType === "flat" ? "flat" : null;
  const discountValue = Number(body.discountValue);
  const maxUses = Number(body.maxUses ?? 0);
  const expiresRaw = body.expiresAt ? String(body.expiresAt) : "";
  const expiresAt = expiresRaw ? new Date(expiresRaw) : null;
  if (!/^[A-Z0-9_-]{4,40}$/.test(code) || !discountType) return null;
  if (!Number.isFinite(discountValue) || discountValue <= 0 || discountValue > (discountType === "percent" ? 100 : 100000)) return null;
  if (!Number.isInteger(maxUses) || maxUses < 0 || maxUses > 10000000) return null;
  if (expiresAt && !Number.isFinite(expiresAt.getTime())) return null;
  if (typeof body.oneUsePerUser !== "boolean" || typeof body.active !== "boolean") return null;
  return { code, discountType, discountValue: Math.round(discountValue * 100) / 100, maxUses, expiresAt, oneUsePerUser: body.oneUsePerUser, active: body.active };
}

function iso(value: unknown): string | null {
  if (!value) return null;
  const date = typeof (value as { toDate?: unknown }).toDate === "function"
    ? (value as { toDate: () => Date }).toDate()
    : new Date(value as string | number);
  return Number.isFinite(date.getTime()) ? date.toISOString() : null;
}

function errorResponse(error: unknown) {
  const message = error instanceof Error ? error.message : "Coupon operation failed.";
  const status = error instanceof AuthorizationError ? 403 :
    error instanceof AuthenticationError ? 401 :
    message === "Coupon not found." ? 404 :
    message.includes("already exists") || message.includes("Usage cap") || message.includes("policy cannot change") ? 409 : 500;
  return NextResponse.json({
    error: status === 401 ? "Sign in is required." : status === 403 ? "Administrator access is required." : message
  }, { status, headers: { "Cache-Control": "no-store" } });
}

export async function GET(request: Request) {
  try {
    await requireAdmin(request);
    const snapshot = await adminDb().collection("coupons").limit(200).get();
    const coupons = snapshot.docs.map((doc) => {
      const data = doc.data();
      return {
        id: doc.id,
        code: String(data.code || ""),
        discountType: data.discountType === "percent" ? "percent" : "flat",
        discountValue: Number(data.discountValue || 0),
        maxUses: Number(data.maxUses || 0),
        usedCount: Number(data.usedCount || 0),
        reservedCount: Number(data.reservedCount || 0),
        oneUsePerUser: data.oneUsePerUser === true,
        active: data.active === true,
        expiresAt: iso(data.expiresAt),
        createdAt: iso(data.createdAt),
        updatedAt: iso(data.updatedAt)
      };
    }).sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || ""));
    return NextResponse.json({ success: true, coupons }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    const admin = await requireAdmin(request);
    const body = await request.json().catch(() => ({})) as Record<string, unknown>;
    const coupon = parseCoupon(body);
    if (!coupon) return NextResponse.json({ error: "Enter a valid unique code, discount, usage cap and expiry." }, { status: 400 });
    if (coupon.expiresAt && coupon.expiresAt.getTime() <= Date.now()) {
      return NextResponse.json({ error: "New coupons must expire in the future." }, { status: 400 });
    }
    const db = adminDb();
    const ref = db.collection("coupons").doc();
    await db.runTransaction(async (transaction) => {
      const duplicate = await transaction.get(db.collection("coupons").where("code", "==", coupon.code).limit(1));
      if (!duplicate.empty) throw new Error("A coupon with this code already exists.");
      transaction.create(ref, {
        ...coupon,
        expiresAt: coupon.expiresAt,
        usedCount: 0,
        reservedCount: 0,
        usedBy: [],
        createdBy: String(admin.uid),
        updatedBy: String(admin.uid),
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp()
      });
    });
    return NextResponse.json({ success: true, id: ref.id }, { status: 201, headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function PATCH(request: Request) {
  try {
    const admin = await requireAdmin(request);
    const body = await request.json().catch(() => ({})) as Record<string, unknown>;
    const couponId = String(body.couponId || "").trim();
    const coupon = parseCoupon(body);
    if (!/^[A-Za-z0-9_-]{1,150}$/.test(couponId) || !coupon) {
      return NextResponse.json({ error: "Provide a valid coupon and coupon ID." }, { status: 400 });
    }
    if (coupon.active && coupon.expiresAt && coupon.expiresAt.getTime() <= Date.now()) {
      return NextResponse.json({ error: "An active coupon must expire in the future." }, { status: 400 });
    }
    const db = adminDb();
    const ref = db.collection("coupons").doc(couponId);
    await db.runTransaction(async (transaction) => {
      const snapshot = await transaction.get(ref);
      if (!snapshot.exists) throw new Error("Coupon not found.");
      const current = snapshot.data() || {};
      const usedCount = Math.max(0, Number(current.usedCount) || 0);
      const reservedCount = Math.max(0, Number(current.reservedCount) || 0);
      if (coupon.maxUses > 0 && coupon.maxUses < usedCount + reservedCount) {
        throw new Error("Usage cap cannot be lower than already used plus reserved coupon slots.");
      }
      if (coupon.oneUsePerUser !== (current.oneUsePerUser === true)) {
        const userReservations = await transaction.get(
          db.collection("couponUserReservations").where("couponId", "==", couponId).limit(1)
        );
        if (reservedCount > 0 || !userReservations.empty) {
          throw new Error("One-use-per-student policy cannot change while checkout reservations are outstanding.");
        }
      }
      if (coupon.code !== String(current.code || "")) {
        const duplicate = await transaction.get(db.collection("coupons").where("code", "==", coupon.code).limit(2));
        if (duplicate.docs.some((doc) => doc.id !== couponId)) throw new Error("A coupon with this code already exists.");
      }
      transaction.update(ref, {
        code: coupon.code,
        discountType: coupon.discountType,
        discountValue: coupon.discountValue,
        maxUses: coupon.maxUses,
        expiresAt: coupon.expiresAt,
        oneUsePerUser: coupon.oneUsePerUser,
        active: coupon.active,
        updatedBy: String(admin.uid),
        updatedAt: FieldValue.serverTimestamp()
      });
    });
    return NextResponse.json({ success: true }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return errorResponse(error);
  }
}
