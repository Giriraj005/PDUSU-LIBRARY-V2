import { NextResponse } from "next/server";
import Razorpay from "razorpay";
import { verifyRequestIdToken } from "@/lib/auth/verify-id-token";
import { adminDb } from "@/lib/firebase/admin";
import { LEGACY_COLLECTIONS } from "@/lib/legacy/collections";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function getRazorpay() {
  const keyId = process.env.RAZORPAY_KEY_ID;
  const keySecret = process.env.RAZORPAY_KEY_SECRET;
  if (!keyId || !keySecret) throw new Error("Razorpay is not configured on the server.");
  return { client: new Razorpay({ key_id: keyId, key_secret: keySecret }), keyId };
}

export async function POST(request: Request) {
  try {
    const token = await verifyRequestIdToken(request);
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const packageId = typeof body.packageId === "string" ? body.packageId.trim() : "";
    const purchaseType = typeof body.purchaseType === "string" ? body.purchaseType.trim() : "";
    if (!/^[A-Za-z0-9_-]{1,150}$/.test(packageId)) {
      return NextResponse.json({ error: "A valid package is required." }, { status: 400 });
    }
    if (!["subjectPackage", "compulsoryPackage"].includes(purchaseType)) {
      return NextResponse.json({ error: "This purchase type is not supported." }, { status: 400 });
    }

    const db = adminDb();
    const packageSnapshot = await db.collection(LEGACY_COLLECTIONS.subjectPackages).doc(packageId).get();
    if (!packageSnapshot.exists) return NextResponse.json({ error: "Package not found." }, { status: 404 });
    const pkg = packageSnapshot.data() || {};
    if (pkg.active === false || pkg.published === false || pkg.archived === true) {
      return NextResponse.json({ error: "This package is not currently available." }, { status: 409 });
    }
    const expectedPurchaseType = pkg.packageType === "compulsory" ? "compulsoryPackage" : "subjectPackage";
    if (purchaseType !== expectedPurchaseType) {
      return NextResponse.json({ error: "Package type does not match the selected item." }, { status: 400 });
    }
    const realPrice = Number(pkg.price);
    if (!Number.isSafeInteger(Math.round(realPrice * 100)) || realPrice < 1 || realPrice > 100000) {
      return NextResponse.json({ error: "The package price is invalid." }, { status: 409 });
    }

    const { client, keyId } = getRazorpay();
    const amountPaisa = Math.round(realPrice * 100);
    const title = String(pkg.title || "Study package").slice(0, 120);
    const order = await client.orders.create({
      amount: amountPaisa,
      currency: "INR",
      receipt: ("pdusu_" + token.uid.slice(0, 8) + "_" + Date.now()).slice(0, 40),
      notes: { userId: token.uid, packageId, purchaseType }
    });

    await db.collection("paymentOrders").doc(order.id).create({
      razorpayOrderId: order.id,
      userId: token.uid,
      userEmail: token.email || "",
      bookId: packageId,
      bookTitle: title,
      packageId,
      packageTitle: title,
      purchaseType: expectedPurchaseType,
      programType: String(pkg.programType || ""),
      courseId: String(pkg.courseId || ""),
      subCourseId: String(pkg.subCourseId || ""),
      subCourseTitle: String(pkg.subCourseTitle || ""),
      stream: String(pkg.stream || ""),
      semester: String(pkg.semester || ""),
      medium: String(pkg.medium || ""),
      realPrice,
      finalAmount: realPrice,
      finalAmountPaisa: amountPaisa,
      currency: "INR",
      status: "created",
      createdAt: new Date(),
      updatedAt: new Date()
    });

    return NextResponse.json({
      success: true,
      orderId: order.id,
      amount: amountPaisa,
      currency: "INR",
      keyId,
      packageTitle: title
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    const unauthorized = message.includes("sign-in") || message.includes("session");
    return NextResponse.json({
      error: unauthorized ? message : "Unable to create a payment order. Please try again."
    }, { status: unauthorized ? 401 : 500, headers: { "Cache-Control": "no-store" } });
  }
}
