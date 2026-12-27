import { NextResponse } from "next/server";
import type { DocumentData } from "firebase-admin/firestore";
import { adminDb } from "@/lib/firebase/admin";
import { LEGACY_COLLECTIONS } from "@/lib/legacy/collections";

export const runtime = "nodejs";
export const revalidate = 60;

const PUBLIC_BOOK_FIELDS = [
  "title", "subject", "category", "stream", "streams", "semester",
  "medium", "mediums", "price", "unitNumber",
  "description", "hasSecureAsset", "hasYtPassword"
] as const;

function publicBook(id: string, source: DocumentData) {
  let youtubeUrl = "";
  try {
    const parsed = new URL(String(source.youtubeUrl || ""));
    if (parsed.protocol === "https:" && ["youtube.com", "www.youtube.com", "m.youtube.com", "youtu.be", "youtube-nocookie.com", "www.youtube-nocookie.com"].includes(parsed.hostname.toLowerCase())) {
      youtubeUrl = parsed.toString();
    }
  } catch { /* ignore invalid legacy URLs */ }
  const safe: Record<string, unknown> = { id, hasVideo: Boolean(youtubeUrl), ...(youtubeUrl ? { youtubeUrl } : {}) };
  for (const field of PUBLIC_BOOK_FIELDS) {
    const value = source[field];
    if (value !== undefined && value !== null) safe[field] = value;
  }
  return safe;
}

export async function GET() {
  try {
    const snapshot = await adminDb()
      .collection(LEGACY_COLLECTIONS.books)
      .limit(500)
      .get();
    const books = snapshot.docs
      .filter((document) => {
        const data = document.data();
        return data.active !== false && data.published !== false && data.archived !== true;
      })
      .map((document) => publicBook(document.id, document.data()))
      .sort((a, b) => String(a.title || "").localeCompare(String(b.title || "")));
    return NextResponse.json({ books }, {
      headers: { "Cache-Control": "public, s-maxage=60, stale-while-revalidate=300" }
    });
  } catch {
    return NextResponse.json({ error: "Library data is temporarily unavailable." }, { status: 503 });
  }
}
