import { NextResponse } from "next/server";
import Razorpay from "razorpay";
import { verifyRequestIdToken } from "@/lib/auth/verify-id-token";
import { adminDb } from "@/lib/firebase/admin";
import type { Firestore } from "firebase-admin/firestore";
import { LEGACY_COLLECTIONS } from "@/lib/legacy/collections";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type PurchaseKind = "book" | "combo" | "unitBundle" | "subjectPackage" | "compulsoryPackage";
type ItemData = {
  bookId: string;
  bookTitle: string;
  realPrice: number;
  purchaseType: PurchaseKind;
  packageId?: string | null;
  packageTitle?: string | null;
  programType?: string | null;
  courseId?: string | null;
  subCourseId?: string | null;
  subCourseTitle?: string | null;
  stream?: string | null;
  semester?: string | null;
  medium?: string | null;
  subject?: string | null;
  isCombo?: boolean;
  isUnitBundle?: boolean;
  bookIds?: string[];
  unitBookIds?: string[];
};

class OrderInputError extends Error {
  constructor(message: string, public status = 400) { super(message); }
}

function getRazorpay() {
  const keyId = process.env.RAZORPAY_KEY_ID;
  const keySecret = process.env.RAZORPAY_KEY_SECRET;
  if (!keyId || !keySecret) throw new Error("Razorpay is not configured on the server.");
  return { client: new Razorpay({ key_id: keyId, key_secret: keySecret }), keyId };
}
function clean(value: unknown, max = 160): string {
  return String(value ?? "").replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, max);
}
function validId(value: string): boolean { return /^[A-Za-z0-9_-]{1,150}$/.test(value); }
function validPrice(value: unknown): number {
  const price = Number(value);
  if (!Number.isFinite(price) || price < 1 || price > 100000) throw new OrderInputError("The item price is invalid.", 409);
  return Math.round(price * 100) / 100;
}
function active(data: Record<string, unknown>): boolean {
  return data.active !== false && data.published !== false && data.archived !== true;
}
function streamsFor(book: Record<string, unknown>): string[] {
  const values = Array.isArray(book.streams) && book.streams.length ? book.streams : [book.stream];
  return values.map((value) => clean(value, 40)).filter(Boolean);
}
function mediumMatches(book: Record<string, unknown>, medium: string): boolean {
  if (!medium) return true;
  const values = Array.isArray(book.mediums) ? book.mediums.map((value) => clean(value, 30)) : [];
  const primary = clean(book.medium, 30);
  const all = [...values, primary].filter(Boolean);
  return !all.length || all.some((value) => {
    const normalized = value.toLowerCase().replace(/[ _]/g, "");
    return normalized === "both" || normalized === "hindi+english" || value === medium;
  });
}
async function enforceOrderRateLimit(db: Firestore, uid: string): Promise<void> {
  const ref = db.collection(LEGACY_COLLECTIONS.apiAttemptLimits).doc("payment-order-" + uid);
  const now = Date.now();
  const windowMs = 15 * 60 * 1000;
  const maxAttempts = 10;
  await db.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(ref);
    const data = snapshot.exists ? snapshot.data() || {} : {};
    const start = data.windowStart?.toDate?.()?.getTime?.() ?? Number(data.windowStart || 0);
    const activeWindow = start > 0 && now - start < windowMs;
    const count = activeWindow ? Math.max(0, Number(data.count) || 0) : 0;
    if (count >= maxAttempts) throw new OrderInputError("Too many checkout attempts. Please wait 15 minutes and try again.", 429);
    transaction.set(ref, {
      windowStart: activeWindow ? data.windowStart : new Date(now),
      count: count + 1,
      updatedAt: new Date(now)
    }, { merge: true });
  });
}

function purchaseCoversRequestedMedium(purchaseMedium: unknown, requestedMedium: unknown): boolean {
  const purchased = clean(purchaseMedium || "Both", 30).toLowerCase();
  const requested = clean(requestedMedium || "Both", 30).toLowerCase();
  if (requested === "both" || requested === "hindi+english") return purchased === "both" || purchased === "hindi+english";
  return purchased === "both" || purchased === "hindi+english" || purchased === requested;
}

async function existingEntitlement(db: Firestore, uid: string, item: ItemData): Promise<boolean> {
  const snapshot = await db.collection(LEGACY_COLLECTIONS.purchases).where("userId", "==", uid).limit(500).get();
  return snapshot.docs.some((doc) => {
    const purchase = doc.data();
    if (purchase.status !== "approved") return false;
    if (item.purchaseType === "book") {
      return !purchase.packageId && !purchase.isCombo && !purchase.isUnitBundle &&
        !["subjectPackage", "compulsoryPackage"].includes(String(purchase.purchaseType || "")) &&
        String(purchase.bookId || "") === item.bookId;
    }
    if (item.isCombo) return purchase.isCombo === true &&
      String(purchase.stream || "") === String(item.stream || "") &&
      String(purchase.semester || "") === String(item.semester || "") &&
      purchaseCoversRequestedMedium(purchase.medium, item.medium);
    if (item.isUnitBundle) return purchase.isUnitBundle === true &&
      String(purchase.stream || "") === String(item.stream || "") &&
      String(purchase.semester || "") === String(item.semester || "") &&
      String(purchase.subject || "") === String(item.subject || "") &&
      purchaseCoversRequestedMedium(purchase.medium, item.medium);
    return String(purchase.packageId || "") === String(item.packageId || "") &&
      purchaseCoversRequestedMedium(purchase.medium, item.medium);
  });
}

async function resolveItem(db: Firestore, body: Record<string, unknown>): Promise<ItemData> {
  const itemType = clean(body.itemType || body.purchaseType, 40);
  if (itemType === "subjectPackage" || itemType === "compulsoryPackage") {
    const packageId = clean(body.packageId, 150);
    if (!validId(packageId)) throw new OrderInputError("A valid package is required.");
    const snapshot = await db.collection(LEGACY_COLLECTIONS.subjectPackages).doc(packageId).get();
    if (!snapshot.exists) throw new OrderInputError("Package not found.", 404);
    const pkg = snapshot.data() || {};
    if (!active(pkg)) throw new OrderInputError("This package is not currently available.", 409);
    const expected = pkg.packageType === "compulsory" ? "compulsoryPackage" : "subjectPackage";
    if (itemType !== expected) throw new OrderInputError("Package type does not match the selected item.");
    return {
      bookId: packageId, bookTitle: clean(pkg.title, 120) || "Study package",
      realPrice: validPrice(pkg.price), purchaseType: expected, packageId,
      packageTitle: clean(pkg.title, 120), programType: clean(pkg.programType, 20),
      courseId: clean(pkg.courseId, 120), subCourseId: clean(pkg.subCourseId, 120),
      subCourseTitle: clean(pkg.subCourseTitle, 120), stream: clean(pkg.stream, 40),
      semester: clean(pkg.semester, 20), medium: clean(pkg.medium, 30)
    };
  }

  const stream = clean(body.stream, 40);
  const semester = clean(body.semester, 20);
  const medium = clean(body.medium, 30) || "Hindi";
  if (!stream || !semester) throw new OrderInputError("Select a course and semester.");
  if (itemType === "book") {
    const bookId = clean(body.bookId, 150);
    if (!validId(bookId)) throw new OrderInputError("A valid book is required.");
    const snapshot = await db.collection(LEGACY_COLLECTIONS.books).doc(bookId).get();
    if (!snapshot.exists) throw new OrderInputError("Study resource not found.", 404);
    const book = snapshot.data() || {};
    if (!active(book)) throw new OrderInputError("This resource is not currently available.", 409);
    if (book.category === "YT") throw new OrderInputError("YouTube class resources are not sold individually.");
    if (book.hasSecureAsset !== true) throw new OrderInputError("This resource does not have a purchasable protected file.", 409);
    if (!streamsFor(book).includes(stream) || clean(book.semester, 20) !== semester || !mediumMatches(book, medium)) {
      throw new OrderInputError("The selected resource does not match the selected course, semester or medium.", 409);
    }
    return {
      bookId, bookTitle: clean(book.title, 120) || "Study material",
      realPrice: validPrice(book.price), purchaseType: "book",
      stream, semester, medium: medium || clean(book.medium, 30)
    };
  }

  const booksSnapshot = await db.collection(LEGACY_COLLECTIONS.books).limit(500).get();
  const books = booksSnapshot.docs.filter((doc) => {
    const book = doc.data();
    return active(book) && book.hasSecureAsset === true && streamsFor(book).includes(stream) &&
      clean(book.semester, 20) === semester && mediumMatches(book, medium) &&
      book.category !== "YT";
  });
  if (itemType === "combo") {
    const comboSnapshot = await db.collection(LEGACY_COLLECTIONS.combos).limit(300).get();
    const comboDoc = comboSnapshot.docs.find((doc) => {
      const data = doc.data();
      return String(data.stream || "") === stream && String(data.semester || "") === semester && active(data);
    });
    if (!comboDoc) throw new OrderInputError("This course and semester combo is not available.", 404);
    const combo = comboDoc.data();
    const bookIds = books.map((doc) => doc.id);
    if (!bookIds.length) throw new OrderInputError("No published resources are available in this combo.", 409);
    const mediumLabel = medium || "Hindi";
    return {
      bookId: "COMBO_" + stream + "_" + semester + "_" + mediumLabel,
      bookTitle: clean(body.title, 120) || stream + " " + semester + " Complete Bundle",
      realPrice: validPrice(combo.price), purchaseType: "combo", isCombo: true,
      stream, semester, medium: mediumLabel, bookIds
    };
  }
  if (itemType === "unitBundle") {
    const subject = clean(body.subject, 120);
    if (!subject) throw new OrderInputError("A subject is required for a unit bundle.");
    const unitBooks = books.filter((doc) => {
      const book = doc.data();
      const unit = clean(book.unitNumber, 20).toLowerCase();
      return book.hasSecureAsset === true && (clean(book.subject || book.title, 120) === subject) && unit && unit !== "all";
    });
    if (unitBooks.length < 2) throw new OrderInputError("At least two published unit resources are required for this bundle.", 409);
    const unitBookIds = unitBooks.map((doc) => doc.id);
    const total = unitBooks.reduce((sum, doc) => sum + Math.max(0, Number(doc.data().price) || 0), 0);
    const bundlePrice = Math.max(total - 5, unitBooks.length * 5);
    return {
      bookId: "BUNDLE_" + stream + "_" + semester + "_" + subject.replace(/\s/g, "_"),
      bookTitle: subject + " — All Units Bundle",
      realPrice: validPrice(bundlePrice), purchaseType: "unitBundle", isUnitBundle: true,
      stream, semester, medium: medium || "Hindi", subject, unitBookIds
    };
  }
  throw new OrderInputError("This purchase type is not supported.");
}

export async function POST(request: Request) {
  try {
    const token = await verifyRequestIdToken(request);
    const body = await request.json().catch(() => ({})) as Record<string, unknown>;
    const db = adminDb();
    await enforceOrderRateLimit(db, token.uid);
    const item = await resolveItem(db, body);
    if (await existingEntitlement(db, token.uid, item)) {
      return NextResponse.json({ error: "You already have access to this item." }, { status: 409 });
    }

    // Legacy policy: coupons apply to subject/compulsory packages only.
    // A coupon and referral code cannot be combined. Referral credits are
    // accepted only for package checkout, matching the original checkout.
    const packagePurchase = item.purchaseType === "subjectPackage" || item.purchaseType === "compulsoryPackage";
    // Coupon IDs are server-resolved only; never let a client bypass the code gate.
    const couponCodeInput = packagePurchase ? clean(body.couponCode, 80).toUpperCase().replace(/\s+/g, "") : "";
    const referralCodeInput = packagePurchase ? clean(body.referralCode, 80).toUpperCase().replace(/\s+/g, "") : "";
    let couponId = "";
    if (couponCodeInput) {
      const matchingCoupons = await db.collection("coupons").where("code", "==", couponCodeInput).limit(2).get();
      if (matchingCoupons.docs.length !== 1) throw new OrderInputError("Coupon code is invalid or ambiguous.", 409);
      couponId = matchingCoupons.docs[0].id;
    }
    if (couponId && referralCodeInput) {
      throw new OrderInputError("Coupon and referral codes cannot be combined.", 400);
    }
    const requestedCredits = packagePurchase ? Math.max(0, Math.floor(Number(body.creditsUsed) || 0)) : 0;
    let couponDiscount = 0;
    let couponCode: string | null = null;
    let referrerUid: string | null = null;
    let acceptedReferralCode: string | null = null;
    let referralDiscount = 0;
    let creditsUsed = 0;

    if (couponId) {
      if (!validId(couponId)) throw new OrderInputError("Invalid coupon.", 400);
      const couponSnap = await db.collection("coupons").doc(couponId).get();
      if (!couponSnap.exists) throw new OrderInputError("Coupon is invalid or expired.", 409);
      const coupon = couponSnap.data() || {};
      const expiry = coupon.expiresAt?.toDate?.() ?? (coupon.expiresAt ? new Date(coupon.expiresAt as string) : null);
      const maxUses = Math.max(0, Number(coupon.maxUses) || 0);
      const usedCount = Math.max(0, Number(coupon.usedCount) || 0);
      const reservedCount = Math.max(0, Number(coupon.reservedCount) || 0);
      const usedBy = Array.isArray(coupon.usedBy) ? coupon.usedBy : [];
      if (coupon.active !== true || (expiry && (!Number.isFinite(expiry.getTime()) || expiry.getTime() <= Date.now())) ||
          (maxUses > 0 && usedCount + reservedCount >= maxUses) || (coupon.oneUsePerUser === true && usedBy.includes(token.uid))) {
        throw new OrderInputError("Coupon is invalid, expired or its usage limit has been reached.", 409);
      }
      const value = Math.max(0, Number(coupon.discountValue) || 0);
      if (value <= 0) throw new OrderInputError("Coupon discount is not configured.", 409);
      couponDiscount = coupon.discountType === "percent" ? Math.round(item.realPrice * value / 100) : Math.round(value);
      couponDiscount = Math.max(0, Math.min(couponDiscount, item.realPrice - 1));
      couponCode = clean(coupon.code, 80) || couponId;
    }

    let finalAmount = item.realPrice - couponDiscount;
    if (referralCodeInput) {
      const referrerQuery = await db.collection("users").where("referralCode", "==", referralCodeInput).limit(2).get();
      if (referrerQuery.docs.length !== 1) throw new OrderInputError("Referral code is invalid or ambiguous.", 409);
      if (referrerQuery.docs[0].id === token.uid) throw new OrderInputError("You cannot use your own referral code.", 400);
      referrerUid = referrerQuery.docs[0].id;
      acceptedReferralCode = referralCodeInput;
      referralDiscount = Math.min(10, Math.max(0, finalAmount - 1));
      if (referralDiscount < 1) throw new OrderInputError("Referral discount is not available for this order.", 409);
      finalAmount -= referralDiscount;
    }

    if (requestedCredits > 0) {
      const buyerSnap = await db.collection("users").doc(token.uid).get();
      const buyer = buyerSnap.exists ? buyerSnap.data() || {} : {};
      const availableCredits = Math.max(0, Number(buyer.referralCredits) || 0);
      const reservedCredits = Math.max(0, Number(buyer.referralCreditsReserved) || 0);
      creditsUsed = Math.min(requestedCredits, Math.max(0, availableCredits - reservedCredits), Math.floor(Math.max(0, finalAmount - 1)));
      finalAmount -= creditsUsed;
    }
    finalAmount = Math.max(1, Math.round(finalAmount * 100) / 100);
    const amountPaisa = Math.round(finalAmount * 100);

    const { client, keyId } = getRazorpay();
    const order = await client.orders.create({
      amount: amountPaisa, currency: "INR",
      receipt: ("pdusu_" + token.uid.slice(0, 8) + "_" + Date.now()).slice(0, 40),
      notes: { userId: token.uid, bookId: item.bookId, purchaseType: item.purchaseType }
    });

    const orderRef = db.collection("paymentOrders").doc(order.id);
    const couponRef = couponId ? db.collection("coupons").doc(couponId) : null;
    const buyerRef = db.collection("users").doc(token.uid);
    const reservationRef = db.collection("couponReservations").doc(order.id);
    const buyerCreditReservationRef = db.collection("paymentCreditReservations").doc(order.id);
    await db.runTransaction(async (tx) => {
      const couponSnap = couponRef ? await tx.get(couponRef) : null;
      const buyerSnap = creditsUsed > 0 ? await tx.get(buyerRef) : null;
      const userReservationRef = couponId ? db.collection("couponUserReservations").doc(couponId + "_" + token.uid) : null;
      const userReservationSnap = userReservationRef ? await tx.get(userReservationRef) : null;

      if (couponSnap?.exists) {
        const coupon = couponSnap.data() || {};
        const expiry = coupon.expiresAt?.toDate?.() ?? (coupon.expiresAt ? new Date(coupon.expiresAt as string) : null);
        const maxUses = Math.max(0, Number(coupon.maxUses) || 0);
        const reservedCount = Math.max(0, Number(coupon.reservedCount) || 0);
        const usedCount = Math.max(0, Number(coupon.usedCount) || 0);
        const usedBy = Array.isArray(coupon.usedBy) ? coupon.usedBy : [];
        if (coupon.active !== true || (expiry && (!Number.isFinite(expiry.getTime()) || expiry.getTime() <= Date.now())) ||
            (maxUses > 0 && usedCount + reservedCount >= maxUses) ||
            (coupon.oneUsePerUser === true && (usedBy.includes(token.uid) || userReservationSnap?.exists))) {
          throw new OrderInputError("Coupon usage limit was reached. Please retry without this coupon.", 409);
        }
        tx.update(couponRef!, { reservedCount: reservedCount + 1, updatedAt: new Date() });
        tx.create(reservationRef, { orderId: order.id, couponId, userId: token.uid, status: "reserved", createdAt: new Date() });
        if (userReservationRef && coupon.oneUsePerUser === true) tx.create(userReservationRef, { orderId: order.id, couponId, userId: token.uid, createdAt: new Date() });
      } else if (couponId) {
        throw new OrderInputError("Coupon no longer exists.", 409);
      }

      if (creditsUsed > 0) {
        if (!buyerSnap?.exists) throw new OrderInputError("Referral credit balance changed. Please retry.", 409);
        const buyer = buyerSnap.data() || {};
        const available = Math.max(0, Number(buyer.referralCredits) || 0);
        const reserved = Math.max(0, Number(buyer.referralCreditsReserved) || 0);
        if (available - reserved < creditsUsed) throw new OrderInputError("Referral credit balance changed. Please retry.", 409);
        tx.update(buyerRef, { referralCreditsReserved: reserved + creditsUsed });
        tx.create(buyerCreditReservationRef, { orderId: order.id, userId: token.uid, amount: creditsUsed, status: "reserved", createdAt: new Date() });
      }

      tx.create(orderRef, {
        razorpayOrderId: order.id, userId: token.uid, userEmail: token.email || "",
        ...item, realPrice: item.realPrice, finalAmount, finalAmountPaisa: amountPaisa,
        couponId: couponId || null, couponCode, couponDiscount,
        referrerUid, referralCode: acceptedReferralCode, referralDiscount,
        creditsUsed, currency: "INR", status: "created",
        createdAt: new Date(), updatedAt: new Date()
      });
    });
    return NextResponse.json({
      success: true, orderId: order.id, amount: amountPaisa, currency: "INR",
      keyId, itemTitle: item.bookTitle,
      summary: {
        listPrice: item.realPrice,
        couponDiscount,
        referralDiscount,
        creditsUsed,
        finalAmount
      }
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof OrderInputError) return NextResponse.json({ error: error.message }, { status: error.status });
    const message = error instanceof Error ? error.message : "";
    const unauthorized = message.includes("sign-in") || message.includes("session");
    return NextResponse.json({
      error: unauthorized ? message : "Unable to create a payment order. Please try again."
    }, { status: unauthorized ? 401 : 500, headers: { "Cache-Control": "no-store" } });
  }
}
