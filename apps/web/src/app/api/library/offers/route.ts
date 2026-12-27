import { NextResponse } from "next/server";
import { adminDb } from "@/lib/firebase/admin";
import { LEGACY_COLLECTIONS } from "@/lib/legacy/collections";

export const runtime = "nodejs";
export const revalidate = 60;

function active(data: Record<string, unknown>) {
  return data.active !== false && data.published !== false && data.archived !== true;
}
function streams(data: Record<string, unknown>): string[] {
  const values = Array.isArray(data.streams) && data.streams.length ? data.streams : [data.stream];
  return values.map((value) => String(value || "").trim()).filter(Boolean);
}
function mediums(data: Record<string, unknown>): string[] {
  const values = Array.isArray(data.mediums) ? data.mediums : [];
  const all = [...values, data.medium].map((value) => String(value || "").trim()).filter(Boolean);
  if (!all.length || all.some((value) => ["both", "hindi + english", "hindi+english", "hindi_english"].includes(value.toLowerCase()))) return ["Hindi", "English"];
  return [...new Set(all)];
}
function matchesMedium(data: Record<string, unknown>, medium: string) {
  return mediums(data).includes(medium);
}

export async function GET() {
  try {
    const db = adminDb();
    const [bookSnapshot, comboSnapshot] = await Promise.all([
      db.collection(LEGACY_COLLECTIONS.books).limit(500).get(),
      db.collection(LEGACY_COLLECTIONS.combos).limit(300).get()
    ]);
    const books = bookSnapshot.docs.filter((doc) => active(doc.data()) && doc.data().hasSecureAsset === true && doc.data().category !== "YT");
    const offers: Array<Record<string, unknown>> = [];

    for (const comboDoc of comboSnapshot.docs) {
      const combo = comboDoc.data();
      if (!active(combo)) continue;
      const stream = String(combo.stream || "").trim();
      const semester = String(combo.semester || "").trim();
      const price = Number(combo.price);
      if (!stream || !semester || !Number.isFinite(price) || price < 1) continue;
      const available = books.filter((doc) => streams(doc.data()).includes(stream) && String(doc.data().semester || "") === semester);
      const offeredMediums = [...new Set(available.flatMap((doc) => mediums(doc.data())))];
      for (const medium of offeredMediums) {
        const bookIds = available.filter((doc) => matchesMedium(doc.data(), medium)).map((doc) => doc.id);
        if (!bookIds.length) continue;
        offers.push({
          id: "combo_" + comboDoc.id + "_" + medium.toLowerCase(),
          itemType: "combo", title: stream + " " + semester + " Complete Bundle",
          price: Math.round(price * 100) / 100, stream, semester, medium, resourceCount: bookIds.length
        });
      }
    }

    const groups = new Map<string, { stream: string; semester: string; subject: string; medium: string; ids: string[]; total: number }>();
    for (const doc of books) {
      const book = doc.data();
      const unit = String(book.unitNumber || "").trim().toLowerCase();
      if (book.hasSecureAsset !== true || !unit || unit === "all") continue;
      const subject = String(book.subject || book.title || "").trim();
      const semester = String(book.semester || "").trim();
      for (const stream of streams(book)) {
        for (const medium of mediums(book)) {
          const key = [stream, semester, subject, medium].join("|");
          const group = groups.get(key) || { stream, semester, subject, medium, ids: [], total: 0 };
          group.ids.push(doc.id);
          group.total += Math.max(0, Number(book.price) || 0);
          groups.set(key, group);
        }
      }
    }
    for (const group of groups.values()) {
      if (group.ids.length < 2) continue;
      const price = Math.max(group.total - 5, group.ids.length * 5);
      if (!Number.isFinite(price) || price < 1) continue;
      offers.push({
        id: "unit_" + group.stream + "_" + group.semester + "_" + group.subject + "_" + group.medium,
        itemType: "unitBundle", title: group.subject + " — All Units Bundle",
        price, stream: group.stream, semester: group.semester, medium: group.medium,
        subject: group.subject, resourceCount: group.ids.length
      });
    }
    offers.sort((a, b) => String(a.itemType).localeCompare(String(b.itemType)) ||
      String(a.stream).localeCompare(String(b.stream)) ||
      String(a.semester).localeCompare(String(b.semester)) ||
      String(a.title).localeCompare(String(b.title)));
    return NextResponse.json({ offers }, {
      headers: { "Cache-Control": "public, s-maxage=60, stale-while-revalidate=300" }
    });
  } catch {
    return NextResponse.json({ error: "Library offers are temporarily unavailable." }, { status: 503 });
  }
}
