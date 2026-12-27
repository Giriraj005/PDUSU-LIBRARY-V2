import { NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { requireAdmin, AuthorizationError } from "@/lib/auth/require-admin";
import { adminDb } from "@/lib/firebase/admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function safeHttps(value: unknown): string {
  if (!value) return "";
  try {
    const url = new URL(String(value));
    if (url.protocol !== "https:" || url.username || url.password) throw new Error("invalid");
    return url.toString();
  } catch { throw new Error("Links must be valid HTTPS URLs."); }
}

export async function GET(request: Request) {
  try {
    await requireAdmin(request);
    const db = adminDb();
    const [notices, timetable] = await Promise.all([
      db.collection("universityNotices").limit(100).get(),
      db.collection("examTimetables").limit(100).get()
    ]);
    return NextResponse.json({
      notices: notices.docs.map((doc) => ({ id: doc.id, ...doc.data() })),
      timetable: timetable.docs.map((doc) => ({ id: doc.id, ...doc.data() }))
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return NextResponse.json({ error: error instanceof AuthorizationError ? "Administrator access is required." : "Unable to load university content." }, { status: error instanceof AuthorizationError ? 403 : 500 });
  }
}

export async function POST(request: Request) {
  try {
    await requireAdmin(request);
    const body = await request.json().catch(() => ({})) as Record<string, unknown>;
    const type = String(body.type || "");
    const title = String(body.title || "").trim();
    if (!["notice", "timetable"].includes(type) || title.length < 3 || title.length > 180) {
      return NextResponse.json({ error: "Choose a content type and enter a valid title." }, { status: 400 });
    }
    const isPublished = body.published === true;
    const common = { title, status: isPublished ? "published" : "draft", published: isPublished, active: isPublished, createdAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp(), ...(isPublished ? { publishedAt: FieldValue.serverTimestamp() } : {}) };
    const data = type === "notice"
      ? { ...common, summary: String(body.summary || "").slice(0, 500), body: String(body.body || "").slice(0, 6000), category: String(body.category || "General").slice(0, 60), link: safeHttps(body.link) }
      : { ...common, course: String(body.course || "").slice(0, 80), semester: String(body.semester || "").slice(0, 40), subject: String(body.subject || "").slice(0, 160), examDate: String(body.examDate || "").slice(0, 40), examTime: String(body.examTime || "").slice(0, 80), venue: String(body.venue || "").slice(0, 160), pdfUrl: safeHttps(body.pdfUrl) };
    const ref = await adminDb().collection(type === "notice" ? "universityNotices" : "examTimetables").add(data);
    return NextResponse.json({ success: true, id: ref.id }, { status: 201 });
  } catch (error) {
    const status = error instanceof AuthorizationError ? 403 : 400;
    return NextResponse.json({ error: error instanceof AuthorizationError ? "Administrator access is required." : error instanceof Error ? error.message : "Unable to publish content." }, { status });
  }
}

export async function PATCH(request: Request) {
  try {
    await requireAdmin(request);
    const body = await request.json().catch(() => ({})) as Record<string, unknown>;
    const type = String(body.type || "");
    const id = String(body.id || "");
    const published = body.published === true;
    if (!["notice", "timetable"].includes(type) || !/^[A-Za-z0-9_-]{1,180}$/.test(id)) {
      return NextResponse.json({ error: "Invalid content item." }, { status: 400 });
    }
    const collection = type === "notice" ? "universityNotices" : "examTimetables";
    await adminDb().collection(collection).doc(id).set({
      status: published ? "published" : "draft", published, active: published,
      ...(published ? { publishedAt: FieldValue.serverTimestamp() } : {}),
      updatedAt: FieldValue.serverTimestamp()
    }, { merge: true });
    return NextResponse.json({ success: true });
  } catch (error) {
    return NextResponse.json({ error: error instanceof AuthorizationError ? "Administrator access is required." : "Unable to update content." }, { status: error instanceof AuthorizationError ? 403 : 500 });
  }
}
