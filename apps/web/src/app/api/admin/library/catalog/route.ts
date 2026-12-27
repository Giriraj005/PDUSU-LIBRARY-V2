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

function text(value: unknown, max = 160): string {
  return String(value ?? "").replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, max);
}

function withoutYtSecrets(data: Record<string, unknown>) {\n  const { ytPasswordHmac, ytPasswordHash, ytCodeHash, ytPassword, ytCode, ...safe } = data;\n  return safe;\n}\n\nfunction price(value: unknown): number {
  const amount = Number(value);
  if (!Number.isFinite(amount) || amount < 0 || amount > 100000) throw new InputError("Enter a valid price.");
  return Math.round(amount * 100) / 100;
}

function driveUrl(value: unknown): string {
  const raw = text(value, 2000);
  if (!raw) return "";
  let parsed: URL;
  try { parsed = new URL(raw); } catch { throw new InputError("Enter a valid Google Drive PDF link."); }
  const host = parsed.hostname.toLowerCase();
  if (parsed.protocol !== "https:" || !["drive.google.com", "docs.google.com"].includes(host)) {
    throw new InputError("Only Google Drive HTTPS links are accepted for protected PDF content.");
  }
  return parsed.toString();
}

function bookFields(body: Record<string, unknown>) {
  const title = text(body.title, 160);
  if (title.length < 3) throw new InputError("Book or resource title must contain at least 3 characters.");
  const streams = Array.isArray(body.streams) ? body.streams.map((value) => text(value, 40)).filter(Boolean).slice(0, 12) : [];
  const mediums = Array.isArray(body.mediums) ? body.mediums.map((value) => text(value, 30)).filter(Boolean).slice(0, 4) : [];
  const category = text(body.category, 40).toUpperCase();
  const youtubeUrl = text(body.youtubeUrl, 1000);
  if (youtubeUrl) {
    let parsed: URL;
    try { parsed = new URL(youtubeUrl); } catch { throw new InputError("Enter a valid YouTube URL."); }
    if (parsed.protocol !== "https:" || !["youtube.com", "www.youtube.com", "m.youtube.com", "youtu.be", "youtube-nocookie.com", "www.youtube-nocookie.com"].includes(parsed.hostname.toLowerCase())) {
      throw new InputError("Only official YouTube HTTPS links are accepted.");
    }
  }
  const contentType = ["html", "pdf", "none"].includes(String(body.contentType)) ? String(body.contentType) : "none";
  const html = contentType === "html" ? text(body.content, 100000) : "";
  const source = contentType === "pdf" ? driveUrl(body.driveUrl) : "";
  if (contentType === "html" && !html) throw new InputError("HTML notes content is required.");
  if (contentType === "pdf" && !source) throw new InputError("A Google Drive PDF link is required.");
  return {
    public: {
      title,
      subject: text(body.subject, 120),
      category,
      stream: text(body.stream, 40),
      streams,
      semester: text(body.semester, 20),
      medium: text(body.medium, 30),
      mediums,
      price: price(body.price),
      hasVideo: Boolean(youtubeUrl),
      unitNumber: text(body.unitNumber, 20),
      description: text(body.description, 1200),
      youtubeUrl,
      hasSecureAsset: contentType !== "none",
      ...(category !== "YT" || contentType === "none" ? { hasYtPassword: false } : {}),
      active: body.active !== false,
      published: body.published !== false,
      archived: false,
      updatedAt: FieldValue.serverTimestamp()
    },
    asset: {
      contentType,
      content: html || FieldValue.delete(),
      driveUrl: source || FieldValue.delete(),
      storageUrl: FieldValue.delete(),
      ...(contentType === "none" || category !== "YT" ? {
        ytPasswordHmac: FieldValue.delete(),
        ytPasswordHash: FieldValue.delete(),
        ytCodeHash: FieldValue.delete(),
        ytPassword: FieldValue.delete(),
        ytCode: FieldValue.delete()
      } : {}),
      title,
      updatedAt: FieldValue.serverTimestamp()
    }
  };
}

function packageFields(body: Record<string, unknown>) {
  const title = text(body.title, 160);
  if (title.length < 3) throw new InputError("Package title must contain at least 3 characters.");
  const packageType = body.packageType === "compulsory" ? "compulsory" : "subject";
  const bannerImageUrl = text(body.bannerImageUrl, 2000);
  if (bannerImageUrl) {
    let image: URL;
    try { image = new URL(bannerImageUrl); } catch { throw new InputError("Enter a valid package banner URL."); }
    const storageHost = process.env.SUPABASE_URL ? new URL(process.env.SUPABASE_URL).hostname.toLowerCase() : "";
    if (image.protocol !== "https:" || !storageHost || image.hostname.toLowerCase() !== storageHost) {
      throw new InputError("Package banners must use the existing Supabase Storage project.");
    }
  }
  const sortOrder = Number(body.sortOrder || 0);
  if (!Number.isSafeInteger(sortOrder) || sortOrder < 0 || sortOrder > 1000000) throw new InputError("Package sort order is invalid.");
  return {
    title,
    subtitle: text(body.subtitle, 240),
    description: text(body.description, 1200),
    price: price(body.price),
    programType: text(body.programType, 20),
    courseId: text(body.courseId, 120),
    stream: text(body.stream, 40),
    semester: text(body.semester, 20),
    medium: text(body.medium, 30),
    packageType,
    subCourseId: text(body.subCourseId, 120),
    subCourseTitle: text(body.subCourseTitle, 120),
    sortOrder,
    bannerImageUrl,
    active: body.active !== false,
    published: body.published !== false,
    archived: false,
    updatedAt: FieldValue.serverTimestamp()
  };
}

function handleError(error: unknown) {
  if (error instanceof AuthenticationError) return NextResponse.json({ error: error.message }, { status: 401 });
  if (error instanceof AuthorizationError) return NextResponse.json({ error: error.message }, { status: 403 });
  if (error instanceof InputError) return NextResponse.json({ error: error.message }, { status: error.status });
  return NextResponse.json({ error: "Admin catalogue operation failed." }, { status: 500 });
}

export async function GET(request: Request) {
  try {
    await requireAdmin(request);
    const db = adminDb();
    const url = new URL(request.url);
    const bookId = text(url.searchParams.get("bookId"), 150);
    const packageId = text(url.searchParams.get("packageId"), 150);
    if ((bookId && !/^[A-Za-z0-9_-]{1,150}$/.test(bookId)) || (packageId && !/^[A-Za-z0-9_-]{1,150}$/.test(packageId))) {
      throw new InputError("A valid catalogue ID is required.");
    }
    if (bookId) {
      const ref = db.collection(LEGACY_COLLECTIONS.books).doc(bookId);
      const [bookSnapshot, assetSnapshot] = await Promise.all([
        ref.get(),
        db.collection(LEGACY_COLLECTIONS.bookAssets).doc(bookId).get()
      ]);
      if (!bookSnapshot.exists) throw new InputError("Resource not found.", 404);
      return NextResponse.json({
        book: { id: bookSnapshot.id, ...withoutYtSecrets(bookSnapshot.data() || {}), ...(assetSnapshot.exists ? { asset: withoutYtSecrets(assetSnapshot.data() || {}) } : {}) }
      }, { headers: { "Cache-Control": "no-store" } });
    }
    if (packageId) {
      const snapshot = await db.collection(LEGACY_COLLECTIONS.subjectPackages).doc(packageId).get();
      if (!snapshot.exists) throw new InputError("Package not found.", 404);
      return NextResponse.json({ package: { id: snapshot.id, ...snapshot.data() } }, { headers: { "Cache-Control": "no-store" } });
    }
    const [books, packages] = await Promise.all([
      db.collection(LEGACY_COLLECTIONS.books).limit(500).get(),
      db.collection(LEGACY_COLLECTIONS.subjectPackages).limit(500).get()
    ]);
    return NextResponse.json({
      books: books.docs.map((doc) => ({ id: doc.id, ...withoutYtSecrets(doc.data()) })),
      packages: packages.docs.map((doc) => ({ id: doc.id, ...doc.data() }))
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) { return handleError(error); }
}

export async function POST(request: Request) {
  try {
    await requireAdmin(request);
    const body = await request.json().catch(() => ({})) as Record<string, unknown>;
    const entityType = String(body.entityType || "");
    const db = adminDb();
    if (entityType === "book") {
      const { public: publicData, asset } = bookFields(body);
      const ref = db.collection(LEGACY_COLLECTIONS.books).doc();
      const batch = db.batch();
      batch.create(ref, { ...publicData, createdAt: FieldValue.serverTimestamp() });
      if (asset.contentType !== "none") batch.set(db.collection(LEGACY_COLLECTIONS.bookAssets).doc(ref.id), {
        ...asset, createdAt: FieldValue.serverTimestamp()
      }, { merge: true });
      await batch.commit();
      return NextResponse.json({ success: true, id: ref.id });
    }
    if (entityType === "package") {
      const ref = db.collection(LEGACY_COLLECTIONS.subjectPackages).doc();
      await ref.create({ ...packageFields(body), createdAt: FieldValue.serverTimestamp() });
      return NextResponse.json({ success: true, id: ref.id });
    }
    throw new InputError("Choose a valid catalogue item type.");
  } catch (error) { return handleError(error); }
}

export async function PATCH(request: Request) {
  try {
    await requireAdmin(request);
    const body = await request.json().catch(() => ({})) as Record<string, unknown>;
    const id = text(body.id, 150);
    if (!/^[A-Za-z0-9_-]{1,150}$/.test(id)) throw new InputError("A valid item ID is required.");
    const db = adminDb();
    if (body.entityType === "book") {
      const { public: publicData, asset } = bookFields(body);
      const ref = db.collection(LEGACY_COLLECTIONS.books).doc(id);
      if (!(await ref.get()).exists) throw new InputError("Resource not found.", 404);
      const batch = db.batch();
      batch.set(ref, publicData, { merge: true });
      batch.set(db.collection(LEGACY_COLLECTIONS.bookAssets).doc(id), asset, { merge: true });
      await batch.commit();
      return NextResponse.json({ success: true });
    }
    if (body.entityType === "package") {
      const ref = db.collection(LEGACY_COLLECTIONS.subjectPackages).doc(id);
      if (!(await ref.get()).exists) throw new InputError("Package not found.", 404);
      await ref.set(packageFields(body), { merge: true });
      return NextResponse.json({ success: true });
    }
    throw new InputError("Choose a valid catalogue item type.");
  } catch (error) { return handleError(error); }
}

export async function DELETE(request: Request) {
  try {
    await requireAdmin(request);
    const body = await request.json().catch(() => ({})) as Record<string, unknown>;
    const id = text(body.id, 150);
    if (!/^[A-Za-z0-9_-]{1,150}$/.test(id)) throw new InputError("A valid item ID is required.");
    const collection = body.entityType === "book" ? LEGACY_COLLECTIONS.books :
      body.entityType === "package" ? LEGACY_COLLECTIONS.subjectPackages : "";
    if (!collection) throw new InputError("Choose a valid catalogue item type.");
    const ref = adminDb().collection(collection).doc(id);
    if (!(await ref.get()).exists) throw new InputError("Catalogue item not found.", 404);
    await ref.set({
      active: false,
      published: false,
      archived: true,
      updatedAt: FieldValue.serverTimestamp()
    }, { merge: true });
    return NextResponse.json({ success: true, archived: true });
  } catch (error) { return handleError(error); }
}
