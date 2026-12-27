import { NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { requireAdmin, AuthorizationError } from "@/lib/auth/require-admin";
import { adminDb } from "@/lib/firebase/admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    await requireAdmin(request);
    const db = adminDb();
    const [questions, replies] = await Promise.all([
      db.collection("communityDoubts").limit(100).get(),
      db.collection("communityDoubtReplies").limit(150).get()
    ]);
    return NextResponse.json({
      items: questions.docs.map((doc) => {
        const data = doc.data();
        return { id: doc.id, title: String(data.title || "").slice(0, 160), question: String(data.question || "").slice(0, 2000),
          subject: String(data.subject || ""), stream: String(data.stream || ""), semester: String(data.semester || ""),
          status: String(data.status || "pending"), ownerUid: String(data.userId || "") };
      }),
      replies: replies.docs.map((doc) => {
        const data = doc.data();
        return { id: doc.id, doubtId: String(data.doubtId || ""), message: String(data.message || "").slice(0, 2000),
          status: String(data.status || "pending"), ownerUid: String(data.userId || "") };
      })
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return NextResponse.json({ error: error instanceof AuthorizationError ? "Administrator access is required." : "Unable to load community moderation queue." }, { status: error instanceof AuthorizationError ? 403 : 500 });
  }
}

export async function PATCH(request: Request) {
  try {
    await requireAdmin(request);
    const body = await request.json().catch(() => ({})) as Record<string, unknown>;
    const kind = String(body.kind || "question");
    const id = String(body.id || "");
    const status = String(body.status || "");
    if (!["question", "reply"].includes(kind) || !/^[A-Za-z0-9_-]{1,180}$/.test(id) ||
        !["published", "rejected", "pending"].includes(status)) {
      return NextResponse.json({ error: "Invalid moderation update." }, { status: 400 });
    }
    const collection = kind === "reply" ? "communityDoubtReplies" : "communityDoubts";
    await adminDb().collection(collection).doc(id).set({
      status, published: status === "published",
      moderatedAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp()
    }, { merge: true });
    return NextResponse.json({ success: true });
  } catch (error) {
    return NextResponse.json({ error: error instanceof AuthorizationError ? "Administrator access is required." : "Unable to moderate community content." }, { status: error instanceof AuthorizationError ? 403 : 500 });
  }
}
