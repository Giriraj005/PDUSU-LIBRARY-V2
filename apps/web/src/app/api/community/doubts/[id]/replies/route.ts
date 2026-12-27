import { NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { verifyRequestIdToken, AuthenticationError } from "@/lib/auth/verify-id-token";
import { adminDb } from "@/lib/firebase/admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    if (!/^[A-Za-z0-9_-]{1,180}$/.test(id)) return NextResponse.json({ error: "Invalid question." }, { status: 400 });
    const db = adminDb();
    const parent = await db.collection("communityDoubts").doc(id).get();
    const data = parent.data() || {};
    if (!parent.exists || !(data.published === true || data.status === "published" || data.status === "approved")) {
      return NextResponse.json({ error: "This question is not available." }, { status: 404 });
    }
    const snapshot = await db.collection("communityDoubtReplies").where("doubtId", "==", id).limit(100).get();
    const items = snapshot.docs.map((doc) => ({ id: doc.id, data: doc.data() }))
      .filter(({ data }) => data.status === "published" || data.published === true)
      .map(({ id: replyId, data: reply }) => ({
        id: replyId, message: String(reply.message || "").slice(0, 2000),
        createdAt: reply.createdAt?.toDate ? reply.createdAt.toDate().toISOString() : null
      }))
      .sort((a, b) => String(a.createdAt || "").localeCompare(String(b.createdAt || "")));
    return NextResponse.json({ items }, { headers: { "Cache-Control": "public, max-age=30" } });
  } catch {
    return NextResponse.json({ error: "Replies are temporarily unavailable." }, { status: 503 });
  }
}

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const token = await verifyRequestIdToken(request);
    const { id } = await context.params;
    if (!/^[A-Za-z0-9_-]{1,180}$/.test(id)) return NextResponse.json({ error: "Invalid question." }, { status: 400 });
    const db = adminDb();
    const question = await db.collection("communityDoubts").doc(id).get();
    if (!question.exists || !(question.data()?.published === true || question.data()?.status === "published" || question.data()?.status === "approved")) {
      return NextResponse.json({ error: "This question is not available for replies." }, { status: 404 });
    }
    const body = await request.json().catch(() => ({})) as Record<string, unknown>;
    const message = String(body.message || "").trim();
    if (message.length < 1 || message.length > 2000) return NextResponse.json({ error: "Reply must be 1–2,000 characters." }, { status: 400 });
    const ref = await db.collection("communityDoubtReplies").add({
      doubtId: id, userId: token.uid, message, status: "pending", published: false,
      createdAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp()
    });
    return NextResponse.json({ success: true, id: ref.id }, { status: 201 });
  } catch (error) {
    const status = error instanceof AuthenticationError ? 401 : 500;
    return NextResponse.json({ error: status === 401 ? "Please sign in to reply." : "Your reply could not be submitted." }, { status });
  }
}
