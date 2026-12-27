import { NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { verifyRequestIdToken, AuthenticationError } from "@/lib/auth/verify-id-token";
import { adminDb } from "@/lib/firebase/admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const snapshot = await adminDb().collection("communityDoubts").limit(150).get();
    const items = snapshot.docs
      .map((doc) => ({ id: doc.id, data: doc.data() }))
      .filter(({ data }) => data.published === true || data.status === "published" || data.status === "approved")
      .map(({ id, data }) => ({
        id,
        title: String(data.title || "Student question").slice(0, 160),
        question: String(data.question || "").slice(0, 2000),
        subject: String(data.subject || "").slice(0, 100),
        stream: String(data.stream || "").slice(0, 60),
        semester: String(data.semester || "").slice(0, 30),
        medium: String(data.medium || "").slice(0, 20),
        createdAt: data.createdAt?.toDate ? data.createdAt.toDate().toISOString() : null
      }))
      .sort((a, b) => String(b.createdAt || "").localeCompare(String(a.createdAt || "")));
    return NextResponse.json({ items }, { headers: { "Cache-Control": "public, max-age=30, stale-while-revalidate=120" } });
  } catch {
    return NextResponse.json({ error: "The student community is temporarily unavailable." }, { status: 503 });
  }
}

export async function POST(request: Request) {
  try {
    const token = await verifyRequestIdToken(request);
    const body = await request.json().catch(() => ({})) as Record<string, unknown>;
    const title = String(body.title || "").trim();
    const question = String(body.question || "").trim();
    const subject = String(body.subject || "").trim();
    const stream = String(body.stream || "").trim();
    const semester = String(body.semester || "").trim();
    const medium = String(body.medium || "").trim();
    if (title.length < 4 || title.length > 160 || question.length < 10 || question.length > 2000) {
      return NextResponse.json({ error: "Enter a title (4–160 characters) and question (10–2,000 characters)." }, { status: 400 });
    }
    const ref = await adminDb().collection("communityDoubts").add({
      userId: token.uid, title, question,
      subject: subject.slice(0, 100), stream: stream.slice(0, 60),
      semester: semester.slice(0, 30), medium: medium.slice(0, 20),
      status: "pending", published: false,
      createdAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp()
    });
    return NextResponse.json({ success: true, id: ref.id, message: "Your question was submitted for moderation." }, { status: 201 });
  } catch (error) {
    const status = error instanceof AuthenticationError ? 401 : 500;
    return NextResponse.json({ error: status === 401 ? "Please sign in to post a question." : "The question could not be submitted." }, { status });
  }
}
