import { NextResponse } from "next/server";
import { adminDb } from "@/lib/firebase/admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function iso(value: unknown): string | null {
  if (!value) return null;
  if (typeof value === "string") return value;
  if (typeof (value as { toDate?: () => Date }).toDate === "function") return (value as { toDate: () => Date }).toDate().toISOString();
  return null;
}
function safeHttps(value: unknown): string {
  try {
    const url = new URL(String(value || ""));
    return url.protocol === "https:" && !url.username && !url.password ? url.toString() : "";
  } catch { return ""; }
}

export async function GET() {
  try {
    const snapshot = await adminDb().collection("examTimetables").limit(150).get();
    const items = snapshot.docs
      .map((doc) => ({ id: doc.id, data: doc.data() }))
      .filter(({ data }) => data.active === true || data.published === true || data.status === "published")
      .map(({ id, data }) => ({
        id,
        title: String(data.title || "Examination timetable").slice(0, 180),
        course: String(data.course || data.stream || "").slice(0, 80),
        semester: String(data.semester || "").slice(0, 40),
        subject: String(data.subject || "").slice(0, 160),
        examDate: String(data.examDate || data.date || "").slice(0, 40),
        examTime: String(data.examTime || data.time || "").slice(0, 80),
        venue: String(data.venue || "").slice(0, 160),
        pdfUrl: safeHttps(data.pdfUrl || data.link),
        updatedAt: iso(data.updatedAt || data.createdAt)
      }))
      .sort((a, b) => String(a.examDate || "").localeCompare(String(b.examDate || "")));
    return NextResponse.json({ items }, { headers: { "Cache-Control": "public, max-age=60, stale-while-revalidate=300" } });
  } catch {
    return NextResponse.json({ error: "The examination timetable is temporarily unavailable." }, { status: 503 });
  }
}
