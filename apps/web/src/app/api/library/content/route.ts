import { NextResponse } from "next/server";
import { createHash } from "node:crypto";
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { adminDb } from "@/lib/firebase/admin";
import { verifyRequestIdToken } from "@/lib/auth/verify-id-token";
import { LEGACY_COLLECTIONS } from "@/lib/legacy/collections";
import type { DocumentData } from "firebase-admin/firestore";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

class ContentError extends Error {
  constructor(message: string, public status: number) {
    super(message);
  }
}

function isActiveGrant(grant: DocumentData): boolean {
  if (grant.active === false || grant.revoked === true || grant.status === "revoked") return false;
  if (!grant.expiresAt) return true;
  const expiry = grant.expiresAt?.toDate ? grant.expiresAt.toDate() : new Date(grant.expiresAt);
  return Number.isFinite(expiry.getTime()) && expiry.getTime() > Date.now();
}

function adminEmailAllowed(email: string): boolean {
  const values = [process.env.ADMIN_EMAIL, process.env.ADMIN_EMAILS || ""]
    .filter(Boolean).flatMap((value) => String(value).split(","));
  return values.map((value) => value.trim().toLowerCase()).includes(email.toLowerCase());
}

function purchaseCoversBookMedium(purchaseMedium: unknown, book: DocumentData): boolean {
  const purchased = String(purchaseMedium || "Both").trim().toLowerCase();
  if (purchased === "both" || purchased === "hindi+english") return true;
  const bookMediums = [
    ...(Array.isArray(book.mediums) ? book.mediums.map(String) : []),
    String(book.medium || "")
  ].map((value) => value.trim().toLowerCase()).filter(Boolean);
  return !bookMediums.length || bookMediums.some((value) =>
    value === "both" || value === "hindi+english" || value === purchased
  );
}

async function hasAccess(uid: string, email: string, claims: Record<string, unknown>, bookId: string, book: DocumentData, asset: DocumentData): Promise<boolean> {
  const isAdmin = claims.admin === true || claims.role === "admin" || claims.role === "superadmin" ||
    (claims.email_verified === true && adminEmailAllowed(email));
  if (isAdmin) return true;
  if (book.active === false || book.published === false || book.archived === true) return false;

  const db = adminDb();
  if (book.category === "YT") {
    const hasPassword = Boolean(book.hasYtPassword || book.ytPasswordHash || book.ytCodeHash ||
      asset.ytPasswordHmac || asset.ytPasswordHash || asset.ytCodeHash || asset.ytPassword);
    if (!hasPassword) return true;
    const grantId = createHash("sha256").update(uid + ":" + bookId).digest("hex");
    const grantSnapshot = await db.collection(LEGACY_COLLECTIONS.ytAccessGrants).doc(grantId).get();
    if (!grantSnapshot.exists) return false;
    const grant = grantSnapshot.data() || {};
    const expiry = grant.expiresAt?.toDate ? grant.expiresAt.toDate() : new Date(grant.expiresAt || 0);
    return grant.userId === uid && grant.bookId === bookId && expiry.getTime() > Date.now();
  }

  const purchasesSnapshot = await db.collection(LEGACY_COLLECTIONS.purchases)
    .where("userId", "==", uid).limit(500).get();
  const purchases = purchasesSnapshot.docs.map((doc) => doc.data()).filter((item) => item.status === "approved");

  if (purchases.some((purchase) =>
    !purchase.packageId &&
    !["subjectPackage", "compulsoryPackage"].includes(String(purchase.purchaseType || "")) &&
    String(purchase.bookId || "") === bookId
  )) return true;

  const streams = Array.isArray(book.streams) && book.streams.length
    ? book.streams.map(String) : [String(book.stream || "")].filter(Boolean);
  const semester = String(book.semester || "");
  const subject = String(book.subject || book.title || "");

  if (purchases.some((purchase) => {
    if (purchase.isCombo !== true || !purchaseCoversBookMedium(purchase.medium, book)) return false;
    if (Array.isArray(purchase.bookIds)) return purchase.bookIds.map(String).includes(bookId);
    // Compatibility fallback for older combo purchases without an explicit
    // book ID list; new V2 orders always persist the exact protected IDs.
    return String(purchase.semester || "") === semester &&
      streams.includes(String(purchase.stream || ""));
  })) return true;

  if (purchases.some((purchase) =>
    purchase.isUnitBundle === true &&
    String(purchase.semester || "") === semester &&
    streams.includes(String(purchase.stream || "")) &&
    String(purchase.subject || "") === subject &&
    purchaseCoversBookMedium(purchase.medium, book) &&
    Array.isArray(purchase.unitBookIds) && purchase.unitBookIds.map(String).includes(bookId)
  )) return true;

  for (const collectionName of [LEGACY_COLLECTIONS.manualAccess, LEGACY_COLLECTIONS.manualPaidAccess]) {
    const snapshot = await db.collection(collectionName).where("userId", "==", uid).limit(500).get();
    const grant = snapshot.docs.map((doc) => doc.data()).find((item) => String(item.bookId || "") === bookId);
    if (grant && isActiveGrant(grant)) return true;
  }
  return false;
}

function allowedHosts(): Set<string> {
  const configured = (process.env.CONTENT_ALLOWED_HOSTS || "").split(",").map((value) => value.trim().toLowerCase()).filter(Boolean);
  return new Set(["drive.google.com", "drive.usercontent.google.com", "docs.google.com", ...configured]);
}

function isPrivateAddress(address: string): boolean {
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
    if (value.startsWith("::ffff:")) return isPrivateAddress(value.slice(7));
    return value === "::" || value === "::1" || value.startsWith("fc") ||
      value.startsWith("fd") || value.startsWith("fe8") || value.startsWith("fe9") ||
      value.startsWith("fea") || value.startsWith("feb") || value.startsWith("ff") ||
      value.startsWith("2001:db8:");
  }
  return true;
}

async function assertAllowedUrl(raw: string): Promise<URL> {
  const parsed = new URL(raw);
  const host = parsed.hostname.toLowerCase().replace(/^\\[|\\]$/g, "");
  const trustedGoogleusercontent = host.endsWith(".googleusercontent.com");
  if (parsed.protocol !== "https:" || (!allowedHosts().has(host) && !trustedGoogleusercontent)) {
    throw new ContentError("This content source is not on the approved HTTPS host list.", 400);
  }
  if (parsed.username || parsed.password) throw new ContentError("Credentials in content URLs are not allowed.", 400);
  const addresses = isIP(host) ? [{ address: host }] : await lookup(host, { all: true, verbatim: true });
  if (!addresses.length || addresses.some((entry) => isPrivateAddress(entry.address))) {
    throw new ContentError("Content source resolves to a private or reserved network.", 400);
  }
  return parsed;
}

async function fetchBuffer(rawUrl: string, maxBytes: number): Promise<{ ok: boolean; status: number; contentType: string; buffer: Buffer }> {
  let current = rawUrl;
  for (let redirects = 0; redirects <= 5; redirects += 1) {
    await assertAllowedUrl(current);
    const response = await fetch(current, {
      method: "GET",
      redirect: "manual",
      headers: { "User-Agent": "Mozilla/5.0 PDUSULibrarySecureReader/2.0", Accept: "application/pdf,application/octet-stream,text/html,*/*" },
      signal: AbortSignal.timeout(20000)
    });
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      const location = response.headers.get("location");
      await response.body?.cancel().catch(() => {});
      if (!location || redirects === 5) throw new ContentError("The content source redirected too many times.", 502);
      current = new URL(location, current).toString();
      continue;
    }
    const contentType = response.headers.get("content-type") || "";
    const declaredLength = Number(response.headers.get("content-length") || 0);
    if (declaredLength > maxBytes) {
      await response.body?.cancel().catch(() => {});
      throw new ContentError("PDF exceeds the configured size limit.", 413);
    }
    if (!response.body) return { ok: response.ok, status: response.status, contentType, buffer: Buffer.alloc(0) };
    const reader = response.body.getReader();
    const chunks: Buffer[] = [];
    let total = 0;
    while (true) {
      const part = await reader.read();
      if (part.done) break;
      total += part.value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => {});
        throw new ContentError("PDF exceeds the configured size limit.", 413);
      }
      chunks.push(Buffer.from(part.value));
    }
    return { ok: response.ok, status: response.status, contentType, buffer: Buffer.concat(chunks, total) };
  }
  throw new ContentError("Content source could not be fetched safely.", 502);
}

function extractDriveId(raw: string): string {
  return raw.match(/\/file\/d\/([A-Za-z0-9_-]+)/)?.[1] ||
    raw.match(/\/d\/([A-Za-z0-9_-]+)/)?.[1] ||
    raw.match(/[?&]id=([A-Za-z0-9_-]+)/)?.[1] || "";
}

function isPdf(buffer: Buffer): boolean {
  return buffer.length >= 5 && buffer.subarray(0, 5).toString("utf8") === "%PDF-";
}

async function fetchPdf(source: string, maxBytes: number): Promise<Buffer> {
  const parsed = await assertAllowedUrl(source);
  const fileId = extractDriveId(source);
  const candidates = fileId && ["drive.google.com", "docs.google.com"].includes(parsed.hostname.toLowerCase())
    ? [
        "https://drive.google.com/uc?export=download&id=" + encodeURIComponent(fileId),
        "https://drive.usercontent.google.com/download?id=" + encodeURIComponent(fileId) + "&export=download&confirm=t"
      ]
    : [source];

  let lastPreview = "";
  for (const candidate of candidates) {
    const result = await fetchBuffer(candidate, maxBytes);
    if (!result.ok) continue;
    if (isPdf(result.buffer)) return result.buffer;
    const preview = result.buffer.subarray(0, 12000).toString("utf8");
    lastPreview = preview.slice(0, 500);
    const confirm = preview.match(/confirm=([0-9A-Za-z_]+)/)?.[1] ||
      preview.match(/name=["']confirm["']\s+value=["']([^"']+)["']/i)?.[1];
    if (fileId && confirm) {
      const confirmedUrl = "https://drive.google.com/uc?export=download&id=" + encodeURIComponent(fileId) + "&confirm=" + encodeURIComponent(confirm);
      const confirmed = await fetchBuffer(confirmedUrl, maxBytes);
      if (confirmed.ok && isPdf(confirmed.buffer)) return confirmed.buffer;
    }
  }
  throw new ContentError(lastPreview ? "The source did not return a valid PDF file." : "The PDF source could not be downloaded.", 502);
}

export async function GET(request: Request) {
  try {
    const token = await verifyRequestIdToken(request);
    const bookId = new URL(request.url).searchParams.get("bookId") || "";
    if (!/^[A-Za-z0-9_-]{1,150}$/.test(bookId)) throw new ContentError("A valid resource ID is required.", 400);

    const db = adminDb();
    const bookSnapshot = await db.collection(LEGACY_COLLECTIONS.books).doc(bookId).get();
    if (!bookSnapshot.exists) throw new ContentError("Resource not found.", 404);
    const book = bookSnapshot.data() || {};
    const assetSnapshot = await db.collection(LEGACY_COLLECTIONS.bookAssets).doc(bookId).get();
    const asset = assetSnapshot.exists ? assetSnapshot.data() || {} : {};

    if (!(await hasAccess(token.uid, token.email || "", token as unknown as Record<string, unknown>, bookId, book, asset))) {
      throw new ContentError("You do not have access to this resource. Purchase or request access first.", 403);
    }
    if (book.category === "YT" && book.hasSecureAsset !== true) {
      throw new ContentError("Protected class notes are not available for this item.", 404);
    }

    const contentType = String(asset.contentType || book.contentType || "none");
    const htmlContent = String(asset.content || book.content || "");
    const driveUrl = String(asset.driveUrl || book.driveUrl || "");
    if (contentType === "html") {
      return NextResponse.json({
        contentType: "html",
        title: String(book.title || asset.title || "Study notes").slice(0, 160),
        content: htmlContent || "<p>Content is not available yet.</p>"
      }, { headers: { "Cache-Control": "no-store, private" } });
    }

    const sourceUrl = driveUrl || htmlContent;
    if (!sourceUrl || !/^https:\/\//i.test(sourceUrl)) throw new ContentError("PDF source is not available.", 404);
    const maxBytes = Math.min(Math.max(Number(process.env.SECURE_PDF_MAX_BYTES || 35 * 1024 * 1024), 1024 * 1024), 50 * 1024 * 1024);
    const pdf = await fetchPdf(sourceUrl, maxBytes);
    const responseBody = new Uint8Array(pdf.byteLength);
    responseBody.set(pdf);
    return new Response(responseBody, {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": 'inline; filename="study-notes.pdf"',
        "Content-Length": String(pdf.length),
        "Cache-Control": "no-store, private",
        "X-Content-Type-Options": "nosniff"
      }
    });
  } catch (error) {
    if (error instanceof ContentError) {
      return NextResponse.json({ error: error.message }, { status: error.status, headers: { "Cache-Control": "no-store" } });
    }
    const message = error instanceof Error ? error.message : "";
    const unauthorized = message.includes("sign-in") || message.includes("session");
    return NextResponse.json({ error: unauthorized ? message : "Secure content could not be opened. Please try again." }, {
      status: unauthorized ? 401 : 500,
      headers: { "Cache-Control": "no-store" }
    });
  }
}
