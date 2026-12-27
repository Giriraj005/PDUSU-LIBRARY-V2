import { NextResponse } from "next/server";
import { verifyRequestIdToken } from "@/lib/auth/verify-id-token";
import { adminDb } from "@/lib/firebase/admin";
import { LEGACY_COLLECTIONS } from "@/lib/legacy/collections";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function clean(value: unknown): string { return String(value || "").trim(); }
function mediumMatches(accessValue: unknown, requestedValue: unknown): boolean {
  const access = clean(accessValue || "Both");
  const requested = clean(requestedValue || "");
  return !access || access === "Both" || !requested || access === requested;
}
function grantActive(grant: Record<string, unknown>): boolean {
  if (grant.active === false || grant.revoked === true || grant.status === "revoked") return false;
  if (!grant.expiresAt) return true;
  const date = (grant.expiresAt as { toDate?: () => Date })?.toDate?.() || new Date(grant.expiresAt as string | number);
  return Number.isFinite(date.getTime()) && date.getTime() > Date.now();
}

async function accessFor(uid: string, claims: Record<string, unknown>, packageId: string, medium: string, pkg: Record<string, unknown>) {
  const email = String(claims.email || "").toLowerCase();
  const admins = [process.env.ADMIN_EMAIL || "", process.env.ADMIN_EMAILS || ""].join(",").split(",").map((x) => x.trim().toLowerCase()).filter(Boolean);
  if (claims.admin === true || claims.role === "admin" || claims.role === "superadmin" || (claims.email_verified === true && admins.includes(email))) return true;
  const db = adminDb();
  const purchases = await db.collection(LEGACY_COLLECTIONS.purchases).where("userId", "==", uid).where("status", "==", "approved").limit(300).get();
  if (purchases.docs.some((doc) => {
    const data = doc.data();
    return String(data.packageId || "") === packageId && mediumMatches(data.medium, medium);
  })) return true;
  const manual = await db.collection(LEGACY_COLLECTIONS.manualPackageAccess).where("userId", "==", uid).where("packageId", "==", packageId).limit(1).get();
  if (!manual.empty && grantActive(manual.docs[0].data())) return true;
  const course = await db.collection(LEGACY_COLLECTIONS.manualCourseAccess).where("userId", "==", uid).where("active", "==", true).limit(100).get();
  return course.docs.some((doc) => {
    const data = doc.data();
    return grantActive(data) &&
      (!data.stream || clean(data.stream) === clean(pkg.stream)) &&
      (!data.semester || clean(data.semester) === clean(pkg.semester)) &&
      (!data.programType || clean(data.programType) === clean(pkg.programType)) &&
      mediumMatches(data.medium, medium || clean(pkg.medium)) &&
      (!data.subCourseId || clean(data.subCourseId) === clean(pkg.subCourseId));
  });
}

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    if (!/^[A-Za-z0-9_-]{1,150}$/.test(id)) return NextResponse.json({ error: "Invalid package ID." }, { status: 400 });
    const db = adminDb();
    const packageSnapshot = await db.collection(LEGACY_COLLECTIONS.subjectPackages).doc(id).get();
    if (!packageSnapshot.exists) return NextResponse.json({ error: "Package not found." }, { status: 404 });
    const pkg = packageSnapshot.data() || {};
    if (pkg.active === false || pkg.published === false || pkg.archived === true) return NextResponse.json({ error: "Package is not available." }, { status: 404 });

    const params = new URL(request.url).searchParams;
    const medium = clean(params.get("medium")) || (clean(pkg.medium) === "Both" ? "Hindi" : clean(pkg.medium));
    const materialsSnapshot = await db.collection(LEGACY_COLLECTIONS.packageMaterials)
      .where("packageId", "==", id).limit(500).get();
    const materialRecords: Record<string, unknown>[] = materialsSnapshot.docs.map((doc) => ({
      ...(doc.data() as Record<string, unknown>),
      id: doc.id
    }));
    const materials = materialRecords
      .filter((material) => material.active !== false && material.published !== false && material.archived !== true && mediumMatches(material.medium, medium))
      .sort((a, b) => Number(a.sortOrder || 0) - Number(b.sortOrder || 0))
      .map((material) => ({
        id: String(material.id || ""),
        title: String(material.title || ""),
        contentType: String(material.contentType || ""),
        materialSection: String(material.materialSection || ""),
        unit: String(material.unit || ""),
        medium: String(material.medium || ""),
        compulsoryCategory: String(material.compulsoryCategory || ""),
        sortOrder: Number(material.sortOrder || 0)
      }));

    let uid = "";
    let unlocked = false;
    let demoUsed = false;
    const authHeader = request.headers.get("authorization") || "";
    if (authHeader.startsWith("Bearer ")) {
      try {
        const token = await verifyRequestIdToken(request);
        uid = token.uid;
        unlocked = await accessFor(uid, token as unknown as Record<string, unknown>, id, medium, pkg);
        const demoId = (uid + "_" + id).replace(/[^A-Za-z0-9_-]/g, "_");
        const demoSnapshot = await db.collection(LEGACY_COLLECTIONS.packageDemoViews).doc(demoId).get();
        demoUsed = demoSnapshot.exists;
      } catch { /* Public catalogue remains visible; protected content still requires auth. */ }
    }

    return NextResponse.json({
      package: {
        id,
        title: String(pkg.title || ""),
        subtitle: String(pkg.subtitle || ""),
        description: String(pkg.description || ""),
        price: Number(pkg.price || 0),
        packageType: String(pkg.packageType || "subject"),
        programType: String(pkg.programType || ""),
        courseId: String(pkg.courseId || ""),
        stream: String(pkg.stream || ""),
        semester: String(pkg.semester || ""),
        medium: String(pkg.medium || ""),
        subCourseId: String(pkg.subCourseId || ""),
        subCourseTitle: String(pkg.subCourseTitle || ""),
        bannerImageUrl: String(pkg.bannerImageUrl || "")
      },
      materials,
      mediums: clean(pkg.medium) === "Both" ? ["Hindi", "English"] : [clean(pkg.medium) || "Hindi"],
      selectedMedium: medium,
      unlocked,
      demoUsed
    }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ error: "Package details could not be loaded." }, { status: 500 });
  }
}
