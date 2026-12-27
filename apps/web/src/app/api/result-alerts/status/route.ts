import { NextResponse } from "next/server";
import { AuthenticationError, verifyRequestIdToken } from "@/lib/auth/verify-id-token";
import { adminDb } from "@/lib/firebase/admin";
import { LEGACY_COLLECTIONS } from "@/lib/legacy/collections";

export const runtime = "nodejs";

export async function GET(request: Request) {
  try {
    const token = await verifyRequestIdToken(request);
    const trackingId = new URL(request.url).searchParams.get("trackingId") || "";
    if (!/^[A-Za-z0-9_-]{10,150}$/.test(trackingId)) {
      return NextResponse.json({ error: "A valid tracking ID is required." }, { status: 400 });
    }

    const snapshot = await adminDb().collection(LEGACY_COLLECTIONS.resultRegistrations).doc(trackingId).get();
    if (!snapshot.exists || snapshot.data()?.ownerUid !== token.uid) {
      return NextResponse.json({ error: "Registration not found." }, { status: 404 });
    }

    const data = snapshot.data() || {};
    const updatedAt = data.updatedAt?.toDate ? data.updatedAt.toDate().toISOString() : null;
    return NextResponse.json({
      trackingId,
      status: String(data.status || "waiting"),
      resultFound: data.resultFound === true,
      updatedAt,
      officialPortal: "https://shekhauniexam.in/"
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof AuthenticationError) {
      return NextResponse.json({ error: "Please sign in to view your result-alert status." }, { status: 401 });
    }
    return NextResponse.json({ error: "Result-alert status is temporarily unavailable." }, { status: 500 });
  }
}
