import { NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { verifyRequestIdToken, AuthenticationError } from "@/lib/auth/verify-id-token";
import { hasAdminAccess } from "@/lib/auth/require-admin";
import { adminDb } from "@/lib/firebase/admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function iso(value: unknown): string | null {
  if (!value) return null;
  if (typeof value === "string") return value;
  if (typeof (value as { toDate?: () => Date }).toDate === "function") return (value as { toDate: () => Date }).toDate().toISOString();
  return null;
}

export async function GET(request: Request) {
  try {
    const token = await verifyRequestIdToken(request);
    const collection = adminDb().collection("helpDeskQueries");
    const snapshots = hasAdminAccess(token)
      ? [await collection.limit(100).get()]
      : await Promise.all([
          collection.where("uid", "==", token.uid).limit(50).get(),
          collection.where("userId", "==", token.uid).limit(50).get()
        ]);
    const uniqueDocs = new Map(snapshots.flatMap((snapshot) => snapshot.docs).map((doc) => [doc.id, doc] as const));
    const items = [...uniqueDocs.values()].map((doc) => {
      const data = doc.data();
      return {
        id: doc.id, title: String(data.title || data.subject || "Support request").slice(0, 160),
        message: String(data.message || data.query || "").slice(0, 3000),
        category: String(data.category || "General").slice(0, 60),
        status: String(data.status || "open").slice(0, 30),
        adminReply: hasAdminAccess(token) || data.uid === token.uid ? String(data.adminReply || "").slice(0, 3000) : "",
        createdAt: iso(data.createdAt), updatedAt: iso(data.updatedAt)
      };
    }).sort((a, b) => String(b.createdAt || "").localeCompare(String(a.createdAt || "")));
    return NextResponse.json({ items }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return NextResponse.json({ error: error instanceof AuthenticationError ? "Please sign in to view support requests." : "Support requests are unavailable." }, { status: error instanceof AuthenticationError ? 401 : 503 });
  }
}

export async function POST(request: Request) {
  try {
    const token = await verifyRequestIdToken(request);
    const body = await request.json().catch(() => ({})) as Record<string, unknown>;
    const title = String(body.title || "").trim();
    const message = String(body.message || "").trim();
    const category = String(body.category || "General").trim();
    if (title.length < 4 || title.length > 160 || message.length < 10 || message.length > 3000) {
      return NextResponse.json({ error: "Enter a title (4–160 characters) and message (10–3,000 characters)." }, { status: 400 });
    }
    const ref = await adminDb().collection("helpDeskQueries").add({
      uid: token.uid, userId: token.uid, title, subject: title, message,
      category: category.slice(0, 60), status: "open", adminReply: "",
      createdAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp()
    });
    return NextResponse.json({ success: true, id: ref.id }, { status: 201 });
  } catch (error) {
    return NextResponse.json({ error: error instanceof AuthenticationError ? "Please sign in to submit a support request." : "The support request could not be submitted." }, { status: error instanceof AuthenticationError ? 401 : 500 });
  }
}
