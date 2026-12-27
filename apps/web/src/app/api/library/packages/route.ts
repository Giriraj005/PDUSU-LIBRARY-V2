import { NextResponse } from "next/server";
import { adminDb } from "@/lib/firebase/admin";
import { LEGACY_COLLECTIONS } from "@/lib/legacy/collections";

export const runtime = "nodejs";
export const revalidate = 60;

const FIELDS = ["title", "subtitle", "price", "programType", "courseId", "stream", "semester", "medium", "packageType", "subCourseId", "subCourseTitle", "description", "sortOrder", "bannerImageUrl"] as const;

export async function GET() {
  try {
    const snapshot = await adminDb().collection(LEGACY_COLLECTIONS.subjectPackages).limit(500).get();
    const packages = snapshot.docs
      .filter((doc) => {
        const data = doc.data();
        return data.active !== false && data.published !== false && data.archived !== true;
      })
      .map((doc) => {
        const data = doc.data();
        const safe: Record<string, unknown> = { id: doc.id };
        for (const field of FIELDS) {
          const value = data[field];
          if (value !== undefined && value !== null) safe[field] = value;
        }
        return safe;
      })
      .sort((a, b) => Number(a.sortOrder || 0) - Number(b.sortOrder || 0) || String(a.title || "").localeCompare(String(b.title || "")));
    return NextResponse.json({ packages }, {
      headers: { "Cache-Control": "public, s-maxage=60, stale-while-revalidate=300" }
    });
  } catch {
    return NextResponse.json({ error: "Packages are temporarily unavailable." }, { status: 503 });
  }
}
