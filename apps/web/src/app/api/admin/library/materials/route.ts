import { NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { AuthorizationError, requireAdmin } from "@/lib/auth/require-admin";
import { AuthenticationError } from "@/lib/auth/verify-id-token";
import { adminDb } from "@/lib/firebase/admin";
import { LEGACY_COLLECTIONS } from "@/lib/legacy/collections";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

class InputError extends Error {
  constructor(message: string, public status = 400) { super(message); }
}
function clean(value: unknown, max = 180): string {
  return String(value ?? "").replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, max);
}
function safeDriveUrl(value: unknown): string {
  const raw = clean(value, 2000);
  if (!raw) return "";
  let url: URL;
  try { url = new URL(raw); } catch { throw new InputError("Enter a valid Google Drive PDF link."); }
  if (url.protocol !== "https:" || !["drive.google.com", "docs.google.com"].includes(url.hostname.toLowerCase())) {
    throw new InputError("Only Google Drive HTTPS links are accepted for PDF materials.");
  }
  return url.toString();
}
function parseMaterial(body: Record<string, unknown>) {
  const title = clean(body.title, 180);
  const packageId = clean(body.packageId, 150);
  const materialSection = clean(body.materialSection, 50);
  const unit = clean(body.unit, 30);
  const medium = clean(body.medium || "Both", 20);
  const contentType = String(body.contentType || "");
  const allowedSections = ["detailed_notes", "short_revision_notes", "one_week_series", "previous_year_paper", "expected_guess_paper"];
  if (!/^[A-Za-z0-9_-]{1,150}$/.test(packageId)) throw new InputError("Select a valid package.");
  if (title.length < 2) throw new InputError("Material title is required.");
  if (!allowedSections.includes(materialSection)) throw new InputError("Select a valid material section.");
  if (!["Hindi", "English", "Both"].includes(medium)) throw new InputError("Select a valid medium.");
  if (!["pdf", "html", "existingBook"].includes(contentType)) throw new InputError("Select a supported content type.");
  const driveUrl = contentType === "pdf" ? safeDriveUrl(body.driveUrl) : "";
  const content = contentType === "html" ? clean(body.content, 100000) : "";
  const existingBookId = contentType === "existingBook" ? clean(body.existingBookId, 150) : "";
  if (contentType === "pdf" && !driveUrl) throw new InputError("Google Drive PDF URL is required.");
  if (contentType === "html" && !content) throw new InputError("HTML content is required.");
  if (contentType === "existingBook" && !/^[A-Za-z0-9_-]{1,150}$/.test(existingBookId)) throw new InputError("Select an existing book.");
  const sortOrder = Number(body.sortOrder || 0);
  if (!Number.isSafeInteger(sortOrder) || sortOrder < 0 || sortOrder > 1000000) throw new InputError("Sort order is invalid.");
  return {
    packageId, title, materialSection, unit, medium, contentType,
    compulsoryCategory: clean(body.compulsoryCategory, 60),
    sortOrder,
    active: body.active !== false,
    published: body.published !== false,
    asset: {
      materialId: "",
      packageId,
      contentType,
      driveUrl: driveUrl || FieldValue.delete(),
      content: content || FieldValue.delete(),
      storageUrl: FieldValue.delete(),
      existingBookId: existingBookId || FieldValue.delete(),
      updatedAt: FieldValue.serverTimestamp()
    }
  };
}
function errorResponse(error: unknown) {
  if (error instanceof AuthenticationError) return NextResponse.json({ error: error.message }, { status: 401 });
  if (error instanceof AuthorizationError) return NextResponse.json({ error: error.message }, { status: 403 });
  if (error instanceof InputError) return NextResponse.json({ error: error.message }, { status: error.status });
  return NextResponse.json({ error: "Package material operation failed." }, { status: 500 });
}

export async function GET(request: Request) {
  try {
    await requireAdmin(request);
    const packageId = clean(new URL(request.url).searchParams.get("packageId"), 150);
    if (!/^[A-Za-z0-9_-]{1,150}$/.test(packageId)) throw new InputError("A valid package ID is required.");
    const db = adminDb();
    const packageSnapshot = await db.collection(LEGACY_COLLECTIONS.subjectPackages).doc(packageId).get();
    if (!packageSnapshot.exists) throw new InputError("Package not found.", 404);
    const snapshot = await db.collection(LEGACY_COLLECTIONS.packageMaterials).where("packageId", "==", packageId).limit(500).get();
    const materials: Array<Record<string, unknown> & { id: string; asset: Record<string, unknown> }> = await Promise.all(snapshot.docs.map(async (doc) => {
      const asset = await db.collection(LEGACY_COLLECTIONS.packageMaterialAssets).doc(doc.id).get();
      const materialData = doc.data() as Record<string, unknown>;
      const assetData = asset.exists ? asset.data() as Record<string, unknown> : {};
      return { id: doc.id, ...materialData, asset: assetData };
    }));
    return NextResponse.json({ materials: materials.sort((a, b) => Number(a.sortOrder || 0) - Number(b.sortOrder || 0)) }, {
      headers: { "Cache-Control": "no-store" }
    });
  } catch (error) { return errorResponse(error); }
}

export async function POST(request: Request) {
  try {
    await requireAdmin(request);
    const body = await request.json().catch(() => ({})) as Record<string, unknown>;
    const parsed = parseMaterial(body);
    const db = adminDb();
    const packageSnapshot = await db.collection(LEGACY_COLLECTIONS.subjectPackages).doc(parsed.packageId).get();
    if (!packageSnapshot.exists) throw new InputError("Package not found.", 404);
    const pkg = packageSnapshot.data() || {};
    if (parsed.contentType === "existingBook") {
      const bookId = String(parsed.asset.existingBookId || "");
      const book = await db.collection(LEGACY_COLLECTIONS.books).doc(bookId).get();
      const bookData = book.data() || {};
      if (!book.exists || bookData.active === false || bookData.published === false || bookData.archived === true) {
        throw new InputError("Select an existing published book or resource.", 404);
      }
    }
    const materialRef = db.collection(LEGACY_COLLECTIONS.packageMaterials).doc();
    const batch = db.batch();
    batch.create(materialRef, {
      packageId: parsed.packageId,
      packageType: String(pkg.packageType || "subject"),
      title: parsed.title,
      materialSection: parsed.materialSection,
      unit: parsed.unit,
      medium: parsed.medium,
      contentType: parsed.contentType,
      compulsoryCategory: parsed.compulsoryCategory,
      sortOrder: parsed.sortOrder || Date.now(),
      active: parsed.active,
      published: parsed.published,
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp()
    });
    batch.set(db.collection(LEGACY_COLLECTIONS.packageMaterialAssets).doc(materialRef.id), {
      ...parsed.asset,
      materialId: materialRef.id,
      createdAt: FieldValue.serverTimestamp()
    }, { merge: true });
    await batch.commit();
    return NextResponse.json({ success: true, id: materialRef.id });
  } catch (error) { return errorResponse(error); }
}

export async function PATCH(request: Request) {
  try {
    await requireAdmin(request);
    const body = await request.json().catch(() => ({})) as Record<string, unknown>;
    const id = clean(body.id, 150);
    if (!/^[A-Za-z0-9_-]{1,150}$/.test(id)) throw new InputError("A valid material ID is required.");
    const parsed = parseMaterial(body);
    const db = adminDb();
    const materialRef = db.collection(LEGACY_COLLECTIONS.packageMaterials).doc(id);
    const existing = await materialRef.get();
    if (!existing.exists || String(existing.data()?.packageId || "") !== parsed.packageId) throw new InputError("Material not found in this package.", 404);
    if (parsed.contentType === "existingBook") {
      const bookId = String(parsed.asset.existingBookId || "");
      const book = await db.collection(LEGACY_COLLECTIONS.books).doc(bookId).get();
      const bookData = book.data() || {};
      if (!book.exists || bookData.active === false || bookData.published === false || bookData.archived === true) {
        throw new InputError("Select an existing published book or resource.", 404);
      }
    }
    const batch = db.batch();
    batch.set(materialRef, {
      title: parsed.title,
      materialSection: parsed.materialSection,
      unit: parsed.unit,
      medium: parsed.medium,
      contentType: parsed.contentType,
      compulsoryCategory: parsed.compulsoryCategory,
      sortOrder: parsed.sortOrder,
      active: parsed.active,
      published: parsed.published,
      updatedAt: FieldValue.serverTimestamp()
    }, { merge: true });
    batch.set(db.collection(LEGACY_COLLECTIONS.packageMaterialAssets).doc(id), {
      ...parsed.asset,
      materialId: id,
      updatedAt: FieldValue.serverTimestamp()
    }, { merge: true });
    await batch.commit();
    return NextResponse.json({ success: true });
  } catch (error) { return errorResponse(error); }
}

export async function DELETE(request: Request) {
  try {
    await requireAdmin(request);
    const body = await request.json().catch(() => ({})) as Record<string, unknown>;
    const id = clean(body.id, 150);
    if (!/^[A-Za-z0-9_-]{1,150}$/.test(id)) throw new InputError("A valid material ID is required.");
    const ref = adminDb().collection(LEGACY_COLLECTIONS.packageMaterials).doc(id);
    if (!(await ref.get()).exists) throw new InputError("Material not found.", 404);
    await ref.set({
      active: false, published: false, archived: true, updatedAt: FieldValue.serverTimestamp()
    }, { merge: true });
    return NextResponse.json({ success: true, archived: true });
  } catch (error) { return errorResponse(error); }
}
