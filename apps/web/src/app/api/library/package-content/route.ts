import { NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { verifyRequestIdToken } from "@/lib/auth/verify-id-token";
import { adminDb } from "@/lib/firebase/admin";
import { LEGACY_COLLECTIONS } from "@/lib/legacy/collections";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_PDF_BYTES = Math.min(50, Math.max(1, Number(process.env.SECURE_PDF_MAX_MB || 35))) * 1024 * 1024;

function clean(value: unknown, max = 180): string {
  return String(value || "").replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, max);
}

function isPrivateIp(address: string): boolean {
  const value = address.toLowerCase().split("%")[0];
  const family = isIP(value);
  if (family === 4) {
    const p = value.split(".").map(Number);
    return p[0] === 0 || p[0] === 10 || p[0] === 127 ||
      (p[0] === 169 && p[1] === 254) ||
      (p[0] === 172 && p[1] >= 16 && p[1] <= 31) ||
      (p[0] === 192 && (p[1] === 0 || p[1] === 168)) ||
      (p[0] === 100 && p[1] >= 64 && p[1] <= 127) ||
      (p[0] === 198 && (p[1] === 18 || p[1] === 19 || p[1] === 51)) ||
      (p[0] === 203 && p[1] === 0 && p[2] === 113) || p[0] >= 224;
  }
  if (family === 6) {
    if (value.startsWith("::ffff:")) return isPrivateIp(value.slice(7));
    return value === "::" || value === "::1" || value.startsWith("fc") ||
      value.startsWith("fd") || value.startsWith("fe8") || value.startsWith("fe9") ||
      value.startsWith("fea") || value.startsWith("feb") || value.startsWith("ff") ||
      value.startsWith("2001:db8:");
  }
  return true;
}

async function assertSafePdfUrl(raw: string): Promise<URL> {
  const url = new URL(raw);
  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  const extra = (process.env.CONTENT_ALLOWED_HOSTS || "").split(",").map((v) => v.trim().toLowerCase()).filter(Boolean);
  const allowed = ["drive.google.com", "drive.usercontent.google.com", "docs.google.com", ...extra];
  if (url.protocol !== "https:" || (!allowed.includes(host) && !host.endsWith(".googleusercontent.com"))) {
    throw new Error("PDF source is not on the approved HTTPS host list.");
  }
  if (url.username || url.password) throw new Error("Credentials in PDF URLs are not allowed.");
  const addresses = isIP(host) ? [{ address: host }] : await lookup(host, { all: true, verbatim: true });
  if (!addresses.length || addresses.some((entry) => isPrivateIp(entry.address))) {
    throw new Error("PDF source resolves to a private or reserved network.");
  }
  return url;
}

async function fetchBuffer(rawUrl: string): Promise<{ ok: boolean; status: number; contentType: string; buffer: Buffer }> {
  let current = rawUrl;
  for (let redirects = 0; redirects <= 5; redirects += 1) {
    await assertSafePdfUrl(current);
    const response = await fetch(current, {
      redirect: "manual",
      headers: { "User-Agent": "Mozilla/5.0 PDUSULibraryPackageReader/2.0", Accept: "application/pdf,application/octet-stream,*/*" },
      signal: AbortSignal.timeout(20000),
      cache: "no-store"
    });
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      const location = response.headers.get("location");
      await response.body?.cancel().catch(() => {});
      if (!location || redirects === 5) throw new Error("PDF source redirected too many times.");
      current = new URL(location, current).toString();
      continue;
    }
    const contentType = response.headers.get("content-type") || "";
    const declared = Number(response.headers.get("content-length") || 0);
    if (declared > MAX_PDF_BYTES) {
      await response.body?.cancel().catch(() => {});
      throw new Error("PDF exceeds the configured size limit.");
    }
    if (!response.body) return { ok: response.ok, status: response.status, contentType, buffer: Buffer.alloc(0) };
    const reader = response.body.getReader();
    const chunks: Buffer[] = [];
    let total = 0;
    while (true) {
      const part = await reader.read();
      if (part.done) break;
      total += part.value.byteLength;
      if (total > MAX_PDF_BYTES) {
        await reader.cancel().catch(() => {});
        throw new Error("PDF exceeds the configured size limit.");
      }
      chunks.push(Buffer.from(part.value));
    }
    return { ok: response.ok, status: response.status, contentType, buffer: Buffer.concat(chunks, total) };
  }
  throw new Error("PDF source could not be fetched safely.");
}

function extractDriveId(raw: string): string {
  return raw.match(/\/file\/d\/([A-Za-z0-9_-]+)/)?.[1] ||
    raw.match(/\/d\/([A-Za-z0-9_-]+)/)?.[1] ||
    raw.match(/[?&]id=([A-Za-z0-9_-]+)/)?.[1] || "";
}

function isPdf(buffer: Buffer): boolean {
  return buffer.length >= 5 && buffer.subarray(0, 5).toString("utf8") === "%PDF-";
}

async function fetchPdf(source: string): Promise<Buffer> {
  const parsed = await assertSafePdfUrl(source);
  const id = extractDriveId(source);
  const candidates = id && ["drive.google.com", "docs.google.com"].includes(parsed.hostname.toLowerCase())
    ? [
        "https://drive.google.com/uc?export=download&id=" + encodeURIComponent(id),
        "https://drive.usercontent.google.com/download?id=" + encodeURIComponent(id) + "&export=download&confirm=t"
      ]
    : [source];
  let lastPreview = "";
  for (const candidate of candidates) {
    const response = await fetchBuffer(candidate);
    lastPreview = "status=" + response.status + ", type=" + response.contentType;
    if (!response.ok) continue;
    if (isPdf(response.buffer)) return response.buffer;
    const text = response.buffer.toString("utf8");
    const confirm = text.match(/confirm=([0-9A-Za-z_]+)/)?.[1] || text.match(/name="confirm" value="([^"]+)"/)?.[1];
    if (confirm && id) {
      const confirmed = await fetchBuffer("https://drive.google.com/uc?export=download&id=" + encodeURIComponent(id) + "&confirm=" + encodeURIComponent(confirm));
      if (confirmed.ok && isPdf(confirmed.buffer)) return confirmed.buffer;
      lastPreview = "confirm " + confirmed.status + ", " + confirmed.contentType;
    }
  }
  throw new Error("A valid PDF could not be fetched from the approved source. " + lastPreview);
}

function grantActive(grant: Record<string, unknown>): boolean {
  if (grant.active === false || grant.revoked === true || grant.status === "revoked") return false;
  if (!grant.expiresAt) return true;
  const expiry = (grant.expiresAt as { toDate?: () => Date })?.toDate?.() || new Date(grant.expiresAt as string | number);
  return Number.isFinite(expiry.getTime()) && expiry.getTime() > Date.now();
}

function mediumMatches(accessMedium: unknown, requestedMedium: unknown): boolean {
  const access = clean(accessMedium || "Both");
  const requested = clean(requestedMedium || "");
  return !access || access === "Both" || !requested || access === requested;
}

async function hasPackageAccess(uid: string, claims: Record<string, unknown>, packageId: string, medium: string, pkg: Record<string, unknown>): Promise<boolean> {
  const adminEmail = String(claims.email || "").toLowerCase();
  const allowedAdmins = [process.env.ADMIN_EMAIL || "", process.env.ADMIN_EMAILS || ""].join(",").split(",").map((v) => v.trim().toLowerCase()).filter(Boolean);
  if (claims.admin === true || claims.role === "admin" || claims.role === "superadmin" || (claims.email_verified === true && allowedAdmins.includes(adminEmail))) return true;

  const db = adminDb();
  const purchases = await db.collection(LEGACY_COLLECTIONS.purchases)
    .where("userId", "==", uid).where("status", "==", "approved").limit(300).get();
  if (purchases.docs.some((doc) => {
    const purchase = doc.data();
    return String(purchase.packageId || "") === packageId && mediumMatches(purchase.medium, medium);
  })) return true;

  const manual = await db.collection(LEGACY_COLLECTIONS.manualPackageAccess)
    .where("userId", "==", uid).where("packageId", "==", packageId).limit(1).get();
  if (!manual.empty && grantActive(manual.docs[0].data())) return true;

  const courseAccess = await db.collection(LEGACY_COLLECTIONS.manualCourseAccess)
    .where("userId", "==", uid).where("active", "==", true).limit(100).get();
  return courseAccess.docs.some((doc) => {
    const grant = doc.data();
    return grantActive(grant) &&
      (!grant.stream || clean(grant.stream) === clean(pkg.stream)) &&
      (!grant.semester || clean(grant.semester) === clean(pkg.semester)) &&
      (!grant.programType || clean(grant.programType) === clean(pkg.programType)) &&
      mediumMatches(grant.medium, medium || clean(pkg.medium)) &&
      (!grant.subCourseId || clean(grant.subCourseId) === clean(pkg.subCourseId));
  });
}

async function resolveAsset(material: Record<string, unknown>, asset: Record<string, unknown>) {
  const contentType = String(asset.contentType || material.contentType || "none");
  if (contentType === "existingBook") {
    const bookId = clean(asset.existingBookId || material.bookId || material.existingBookId, 150);
    if (!bookId) throw new Error("Existing resource reference is missing.");
    const db = adminDb();
    const book = await db.collection(LEGACY_COLLECTIONS.books).doc(bookId).get();
    if (!book.exists) throw new Error("Referenced resource not found.");
    const data = book.data() || {};
    if (data.active === false || data.published === false || data.archived === true) throw new Error("Referenced resource is not published.");
    const bookAsset = await db.collection(LEGACY_COLLECTIONS.bookAssets).doc(bookId).get();
    const saved = bookAsset.exists ? bookAsset.data() || {} : {};
    return {
      contentType: String(saved.contentType || data.contentType || "none"),
      content: String(saved.content || data.content || ""),
      driveUrl: String(saved.driveUrl || data.driveUrl || ""),
      title: String(data.title || material.title || "")
    };
  }
  return {
    contentType,
    content: String(asset.content || ""),
    driveUrl: String(asset.driveUrl || asset.storageUrl || ""),
    title: String(material.title || asset.title || "")
  };
}

export async function GET(request: Request) {
  try {
    const token = await verifyRequestIdToken(request);
    const params = new URL(request.url).searchParams;
    const packageId = clean(params.get("packageId"), 150);
    const materialId = clean(params.get("materialId"), 150);
    const requestedMedium = clean(params.get("medium"), 30);
    const demo = params.get("demo") === "true";
    if (!/^[A-Za-z0-9_-]{1,150}$/.test(packageId) || !/^[A-Za-z0-9_-]{1,150}$/.test(materialId)) {
      return NextResponse.json({ error: "Package and material IDs are required." }, { status: 400 });
    }

    const db = adminDb();
    const [packageSnapshot, materialSnapshot, assetSnapshot] = await Promise.all([
      db.collection(LEGACY_COLLECTIONS.subjectPackages).doc(packageId).get(),
      db.collection(LEGACY_COLLECTIONS.packageMaterials).doc(materialId).get(),
      db.collection(LEGACY_COLLECTIONS.packageMaterialAssets).doc(materialId).get()
    ]);
    if (!packageSnapshot.exists || !materialSnapshot.exists) return NextResponse.json({ error: "Package material not found." }, { status: 404 });
    const pkg = packageSnapshot.data() || {};
    const material = materialSnapshot.data() || {};
    const asset = assetSnapshot.exists ? assetSnapshot.data() || {} : {};
    if (pkg.active === false || pkg.published === false || pkg.archived === true ||
        material.active === false || material.published === false || material.archived === true ||
        String(material.packageId || "") !== packageId) {
      return NextResponse.json({ error: "Package material is not available." }, { status: 404 });
    }

    const medium = requestedMedium || clean(material.medium) || clean(pkg.medium);
    if (!mediumMatches(pkg.medium, medium) || !mediumMatches(material.medium, medium)) {
      return NextResponse.json({ error: "This medium is not available for the selected material." }, { status: 400 });
    }

    const hasAccess = await hasPackageAccess(token.uid, token as unknown as Record<string, unknown>, packageId, medium, pkg);
    if (!hasAccess) {
      if (!demo) return NextResponse.json({ error: "Package purchase required." }, { status: 403 });
      if (material.materialSection !== "detailed_notes" || material.unit !== "unit_1") {
        return NextResponse.json({ error: "Only the Detailed Notes Unit 1 demo is available." }, { status: 403 });
      }
      const demoId = (token.uid + "_" + packageId).replace(/[^A-Za-z0-9_-]/g, "_");
      const demoRef = db.collection(LEGACY_COLLECTIONS.packageDemoViews).doc(demoId);
      const created = await db.runTransaction(async (transaction) => {
        const prior = await transaction.get(demoRef);
        if (prior.exists) return false;
        transaction.create(demoRef, {
          userId: token.uid, packageId, materialId, medium,
          packageType: String(pkg.packageType || ""),
          openedAt: FieldValue.serverTimestamp()
        });
        return true;
      });
      if (!created) return NextResponse.json({ error: "The one-time demo has already been used for this package." }, { status: 403 });
    }

    const resolved = await resolveAsset(material, asset);
    if (resolved.contentType === "html") {
      return NextResponse.json({
        contentType: "html",
        title: resolved.title,
        content: resolved.content || "<p>Content is not available yet.</p>"
      }, { headers: { "Cache-Control": "no-store" } });
    }

    const source = resolved.driveUrl || resolved.content;
    if (!source || !/^https:\/\//i.test(source)) {
      return NextResponse.json({ error: "PDF source is not available." }, { status: 404 });
    }
    const pdf = await fetchPdf(source);
    return new Response(new Uint8Array(pdf), {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": 'inline; filename="package-material.pdf"',
        "Content-Length": String(pdf.length),
        "Cache-Control": "no-store, private",
        "X-Content-Type-Options": "nosniff"
      }
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Package content could not be opened.";
    const status = message.includes("sign-in") || message.includes("session") ? 401 : 500;
    return NextResponse.json({ error: status === 401 ? message : "Package content could not be opened safely." }, {
      status,
      headers: { "Cache-Control": "no-store" }
    });
  }
}
