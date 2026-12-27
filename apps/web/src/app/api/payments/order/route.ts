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
      String(purchase.semester || "") === String(item.semester || "");
    if (item.isUnitBundle) return purchase.isUnitBundle === true &&
      String(purchase.stream || "") === String(item.stream || "") &&
      String(purchase.semester || "") === String(item.semester || "") &&
      String(purchase.subject || "") === String(item.subject || "");
    return String(purchase.packageId || "") === String(item.packageId || "") &&
      String(purchase.medium || "Both") === String(item.medium || "Both");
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
  const medium = clean(body.medium, 30);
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
    return active(book) && streamsFor(book).includes(stream) &&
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
    const item = await resolveItem(db, body);
    if (await existingEntitlement(db, token.uid, item)) {
      return NextResponse.json({ error: "You already have access to this item." }, { status: 409 });
    }

    const { client, keyId } = getRazorpay();
    const amountPaisa = Math.round(item.realPrice * 100);
    const order = await client.orders.create({
      amount: amountPaisa, currency: "INR",
      receipt: ("pdusu_" + token.uid.slice(0, 8) + "_" + Date.now()).slice(0, 40),
      notes: { userId: token.uid, bookId: item.bookId, purchaseType: item.purchaseType }
    });
    await db.collection("paymentOrders").doc(order.id).create({
      razorpayOrderId: order.id, userId: token.uid, userEmail: token.email || "",
      ...item, finalAmount: item.realPrice, finalAmountPaisa: amountPaisa,
      currency: "INR", status: "created", createdAt: new Date(), updatedAt: new Date()
    });
    return NextResponse.json({
      success: true, orderId: order.id, amount: amountPaisa, currency: "INR",
      keyId, itemTitle: item.bookTitle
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
