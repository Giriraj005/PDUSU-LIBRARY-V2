import { NextResponse } from "next/server";
import { adminDb } from "@/lib/firebase/admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function iso(value: unknown): string | null {
  if (!value) return null;
  if (typeof value === "string") return value;
  if (typeof (value as { toDate?: () => Date }).toDate === "function") {
    return (value as { toDate: () => Date }).toDate().toISOString();
  }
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
    const snapshot = await adminDb().collection("universityNotices").limit(150).get();
    const items = snapshot.docs
      .map((doc) => ({ id: doc.id, data: doc.data() }))
      .filter(({ data }) => data.published === true || data.status === "published")
      .map(({ id, data }) => ({
        id,
        title: String(data.title || "University notice").slice(0, 180),
        summary: String(data.summary || "").slice(0, 500),
        body: String(data.body || "").slice(0, 6000),
        category: String(data.category || "General").slice(0, 60),
        link: safeHttps(data.link),
        publishedAt: iso(data.publishedAt || data.updatedAt || data.createdAt)
      }))
      .sort((a, b) => String(b.publishedAt || "").localeCompare(String(a.publishedAt || "")));
    return NextResponse.json({ items }, { headers: { "Cache-Control": "public, max-age=60, stale-while-revalidate=300" } });
  } catch {
    return NextResponse.json({ error: "University notices are temporarily unavailable." }, { status: 503 });
  }
}
