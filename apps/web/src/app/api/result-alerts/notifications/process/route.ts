import { NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { timingSafeEqual } from "node:crypto";
import { adminDb } from "@/lib/firebase/admin";
import { LEGACY_COLLECTIONS } from "@/lib/legacy/collections";
import { sendStudentResultWhatsApp } from "@/modules/notifications/whatsapp";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function secretMatches(received: string, expected: string): boolean {
  const left = Buffer.from(received);
  const right = Buffer.from(expected);
  return left.length > 0 && left.length === right.length && timingSafeEqual(left, right);
}

async function claimDelivery(
  db: FirebaseFirestore.Firestore,
  outputRef: FirebaseFirestore.DocumentReference
): Promise<{ claimed: boolean; attempts: number }> {
  return db.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(outputRef);
    if (!snapshot.exists) return { claimed: false, attempts: 0 };
    const data = snapshot.data() || {};
    if (data.studentWhatsAppSent === true || data.studentWhatsAppStatus === "sent") {
      return { claimed: false, attempts: Number(data.studentWhatsAppAttempts || 0) };
    }
    const status = String(data.studentWhatsAppStatus || "");
    if (!["failed", "pending", "sending"].includes(status)) return { claimed: false, attempts: Number(data.studentWhatsAppAttempts || 0) };
    const lease = data.studentWhatsAppLeaseUntil;
    const leaseMs = lease?.toDate ? lease.toDate().getTime() : new Date(lease || 0).getTime();
    if (status === "sending" && leaseMs > Date.now()) return { claimed: false, attempts: Number(data.studentWhatsAppAttempts || 0) };
    const nextAt = data.studentWhatsAppNextAttemptAt;
    const nextMs = nextAt?.toDate ? nextAt.toDate().getTime() : new Date(nextAt || 0).getTime();
    if (nextMs > Date.now()) return { claimed: false, attempts: Number(data.studentWhatsAppAttempts || 0) };

    const attempts = Number(data.studentWhatsAppAttempts || 0);
    if (attempts >= 5) {
      transaction.set(outputRef, { studentWhatsAppStatus: "dead_letter", updatedAt: FieldValue.serverTimestamp() }, { merge: true });
      return { claimed: false, attempts };
    }
    transaction.set(outputRef, {
      studentWhatsAppStatus: "sending",
      studentWhatsAppAttempts: attempts + 1,
      studentWhatsAppLeaseUntil: new Date(Date.now() + 5 * 60 * 1000),
      updatedAt: FieldValue.serverTimestamp()
    }, { merge: true });
    return { claimed: true, attempts: attempts + 1 };
  });
}

function approvedOfficialResultUrl(value: string): string {
  const parsed = new URL(value);
  const allowedPaths = new Set([
    "/nep_result.aspx",
    "/pg_nep_result.aspx",
    "/ugresult.aspx",
    "/pg_result.aspx",
    "/ugbedresult.aspx",
    "/masemesterresult_credit.aspx"
  ]);
  if (
    parsed.protocol !== "https:" ||
    parsed.hostname !== "result26.shekhauniexam.in" ||
    parsed.port ||
    parsed.username ||
    parsed.password ||
    parsed.search ||
    parsed.hash ||
    !allowedPaths.has(parsed.pathname.toLowerCase())
  ) {
    throw new Error("Stored result portal URL is not approved.");
  }
  return parsed.toString();
}

function retryDelayMs(attempt: number): number {
  return [5, 15, 60, 360][Math.min(Math.max(attempt - 1, 0), 3)] * 60 * 1000;
}

export async function POST(request: Request) {
  const expected = process.env.RESULT_CRON_SECRET || process.env.CRON_SECRET || "";
  const supplied = request.headers.get("x-cron-secret") ||
    request.headers.get("authorization")?.replace(/^Bearer\s+/i, "") || "";
  if (!expected || !secretMatches(supplied, expected)) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }

  try {
    const db = adminDb();
    const outputs = db.collection(LEGACY_COLLECTIONS.resultOutputs);
    const [failedSnapshot, pendingSnapshot, sendingSnapshot] = await Promise.all([
      outputs.where("studentWhatsAppStatus", "==", "failed").limit(10).get(),
      outputs.where("studentWhatsAppStatus", "==", "pending").limit(10).get(),
      outputs.where("studentWhatsAppStatus", "==", "sending").limit(10).get()
    ]);
    const candidates = [...failedSnapshot.docs, ...pendingSnapshot.docs, ...sendingSnapshot.docs];
    const results: Array<{ outputId: string; status: string }> = [];

    for (const outputDoc of candidates) {
      if (results.length >= 3) break;
      const output = outputDoc.data();
      const queueDoc = await db.collection(LEGACY_COLLECTIONS.resultQueue).doc(outputDoc.id).get();
      if (!queueDoc.exists) continue;
      const queue = queueDoc.data() || {};
      const registrationId = String(queue.registrationId || "");
      if (!registrationId) continue;
      const registrationRef = db.collection(LEGACY_COLLECTIONS.resultRegistrations).doc(registrationId);
      const registrationSnapshot = await registrationRef.get();
      if (!registrationSnapshot.exists) continue;
      const registration = registrationSnapshot.data() || {};

      if (registration.consentWhatsAppResult !== true || !registration.mobile) {
        await outputDoc.ref.set({
          studentWhatsAppStatus: "not_consented",
          studentWhatsAppLeaseUntil: FieldValue.delete(),
          updatedAt: FieldValue.serverTimestamp()
        }, { merge: true });
        continue;
      }

      const claim = await claimDelivery(db, outputDoc.ref);
      if (!claim.claimed) continue;
      let status = "failed";
      let errorMessage = "";
      let method = String(output.studentWhatsAppMethod || "");
      try {
        const formUrl = approvedOfficialResultUrl(String(output.officialUrl || queue.formUrl || ""));
        const delivery = await sendStudentResultWhatsApp({
          to: String(registration.mobile),
          rollNo: String(queue.rollNo || output.rollNo || ""),
          yearPart: String(queue.yearPart || output.yearPart || ""),
          summary: String(output.marksSummary || output.resultText || "").slice(0, 1200),
          officialUrl: formUrl
        });
        status = delivery.success ? "sent" : "failed";
        method = delivery.method;
      } catch (error) {
        errorMessage = error instanceof Error ? error.message.slice(0, 500) : "WhatsApp delivery failed.";
      }

      const exhausted = status !== "sent" && claim.attempts >= 5;
      await outputDoc.ref.set({
        studentWhatsAppStatus: status === "sent" ? "sent" : exhausted ? "dead_letter" : "failed",
        studentWhatsAppSent: status === "sent",
        studentWhatsAppMethod: method,
        studentWhatsAppLastError: errorMessage,
        studentWhatsAppNextAttemptAt: status === "sent" || exhausted
          ? FieldValue.delete()
          : new Date(Date.now() + retryDelayMs(claim.attempts)),
        studentWhatsAppLeaseUntil: FieldValue.delete(),
        updatedAt: FieldValue.serverTimestamp()
      }, { merge: true });
      await registrationRef.set({
        studentWhatsAppSent: status === "sent",
        studentWhatsAppStatus: status === "sent" ? "sent" : exhausted ? "dead_letter" : "failed",
        studentWhatsAppLastError: errorMessage,
        updatedAt: FieldValue.serverTimestamp()
      }, { merge: true });
      results.push({ outputId: outputDoc.id, status: status === "sent" ? "sent" : exhausted ? "dead_letter" : "failed" });
    }

    return NextResponse.json({ success: true, processed: results.length, results }, {
      headers: { "Cache-Control": "no-store" }
    });
  } catch {
    return NextResponse.json({ error: "Notification retry processing failed." }, { status: 500 });
  }
}
