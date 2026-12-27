import { NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { timingSafeEqual } from "node:crypto";
import { adminDb } from "@/lib/firebase/admin";
import { LEGACY_COLLECTIONS } from "@/lib/legacy/collections";
import { sendStudentResultWhatsApp } from "@/modules/notifications/whatsapp";
import { sendStudentResultTelegram } from "@/modules/notifications/telegram";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Channel = "whatsapp" | "telegram";

function secretMatches(received: string, expected: string): boolean {
  const left = Buffer.from(received);
  const right = Buffer.from(expected);
  return left.length > 0 && left.length === right.length && timingSafeEqual(left, right);
}

function fields(channel: Channel) {
  const prefix = channel === "whatsapp" ? "studentWhatsApp" : "studentTelegram";
  return {
    status: prefix + "Status",
    attempts: prefix + "Attempts",
    lease: prefix + "LeaseUntil",
    next: prefix + "NextAttemptAt",
    sent: prefix + "Sent",
    error: prefix + "LastError"
  };
}

async function claimDelivery(
  db: FirebaseFirestore.Firestore,
  outputRef: FirebaseFirestore.DocumentReference,
  registrationRef: FirebaseFirestore.DocumentReference,
  channel: Channel
): Promise<{ claimed: boolean; attempts: number }> {
  const field = fields(channel);
  return db.runTransaction(async (transaction) => {
    const [snapshot, registrationSnapshot] = await Promise.all([
      transaction.get(outputRef),
      transaction.get(registrationRef)
    ]);
    if (!snapshot.exists) return { claimed: false, attempts: 0 };
    const data = snapshot.data() || {};
    const registration = registrationSnapshot.exists ? registrationSnapshot.data() || {} : {};
    const consented = channel === "whatsapp"
      ? registration.consentWhatsAppResult === true && Boolean(registration.mobile)
      : registration.consentTelegramGroup === true;
    if (!consented) {
      transaction.set(outputRef, {
        [field.status]: "not_consented",
        [field.lease]: FieldValue.delete(),
        updatedAt: FieldValue.serverTimestamp()
      }, { merge: true });
      return { claimed: false, attempts: Number(data[field.attempts] || 0) };
    }
    const status = String(data[field.status] || "");
    const attempts = Number(data[field.attempts] || 0);
    if (data[field.sent] === true || status === "sent") return { claimed: false, attempts };
    if (!["failed", "pending", "sending"].includes(status)) return { claimed: false, attempts };
    const lease = data[field.lease];
    const leaseMs = lease?.toDate ? lease.toDate().getTime() : new Date(lease || 0).getTime();
    if (status === "sending" && leaseMs > Date.now()) return { claimed: false, attempts };
    const nextAt = data[field.next];
    const nextMs = nextAt?.toDate ? nextAt.toDate().getTime() : new Date(nextAt || 0).getTime();
    if (nextMs > Date.now()) return { claimed: false, attempts };
    if (attempts >= 5) {
      transaction.set(outputRef, { [field.status]: "dead_letter", updatedAt: FieldValue.serverTimestamp() }, { merge: true });
      return { claimed: false, attempts };
    }
    transaction.set(outputRef, {
      [field.status]: "sending",
      [field.attempts]: attempts + 1,
      [field.lease]: new Date(Date.now() + 5 * 60 * 1000),
      updatedAt: FieldValue.serverTimestamp()
    }, { merge: true });
    return { claimed: true, attempts: attempts + 1 };
  });
}

function approvedOfficialResultUrl(value: string): string {
  const parsed = new URL(value);
  const allowedPaths = new Set([
    "/nep_result.aspx", "/pg_nep_result.aspx", "/ugresult.aspx",
    "/pg_result.aspx", "/ugbedresult.aspx", "/masemesterresult_credit.aspx"
  ]);
  if (parsed.protocol !== "https:" || parsed.hostname !== "result26.shekhauniexam.in" ||
      parsed.port || parsed.username || parsed.password || parsed.search || parsed.hash ||
      !allowedPaths.has(parsed.pathname.toLowerCase())) {
    throw new Error("Stored result portal URL is not approved.");
  }
  return parsed.toString();
}

function retryDelayMs(attempt: number): number {
  return [5, 15, 60, 360][Math.min(Math.max(attempt - 1, 0), 3)] * 60 * 1000;
}

async function deliverChannel(input: {
  db: FirebaseFirestore.Firestore;
  outputRef: FirebaseFirestore.DocumentReference;
  queue: Record<string, unknown>;
  registration: Record<string, unknown>;
  output: Record<string, unknown>;
  channel: Channel;
}): Promise<string> {
  const { db, outputRef, queue, registration, output, channel } = input;
  const field = fields(channel);
  const consented = channel === "whatsapp"
    ? registration.consentWhatsAppResult === true && Boolean(registration.mobile)
    : registration.consentTelegramGroup === true;
  if (!consented) {
    await outputRef.set({
      [field.status]: "not_consented",
      [field.lease]: FieldValue.delete(),
      updatedAt: FieldValue.serverTimestamp()
    }, { merge: true });
    return "not_consented";
  }

  const registrationRef = db.collection(LEGACY_COLLECTIONS.resultRegistrations).doc(String(queue.registrationId || ""));
  const claim = await claimDelivery(db, outputRef, registrationRef, channel);
  if (!claim.claimed) return "skipped";
  let errorMessage = "";
  let sent = false;
  try {
    const officialUrl = approvedOfficialResultUrl(String(queue.formUrl || ""));
    if (channel === "whatsapp") {
      const delivery = await sendStudentResultWhatsApp({
        to: String(registration.mobile),
        rollNo: String(queue.rollNo || ""),
        yearPart: String(queue.yearPart || ""),
        summary: String(output.marksSummary || output.resultText || "").slice(0, 1200),
        officialUrl
      });
      sent = delivery.success;
      await outputRef.set({
        studentWhatsAppMethod: delivery.method,
        studentWhatsAppMessageId: delivery.messageId || null
      }, { merge: true });
    } else {
      const delivery = await sendStudentResultTelegram({
        yearPart: String(queue.yearPart || ""),
        officialUrl
      });
      sent = delivery.success;
      await outputRef.set({
        studentTelegramMessageId: delivery.messageId || null
      }, { merge: true });
    }
  } catch (error) {
    errorMessage = error instanceof Error ? error.message.slice(0, 400) : "Notification delivery failed.";
  }

  const exhausted = !sent && claim.attempts >= 5;
  const status = sent ? "sent" : exhausted ? "dead_letter" : "failed";
  await outputRef.set({
    [field.status]: status,
    [field.sent]: sent,
    [field.error]: errorMessage,
    [field.next]: sent || exhausted ? FieldValue.delete() : new Date(Date.now() + retryDelayMs(claim.attempts)),
    [field.lease]: FieldValue.delete(),
    updatedAt: FieldValue.serverTimestamp()
  }, { merge: true });

  await registrationRef.set({
    ...(channel === "whatsapp" ? {
      studentWhatsAppSent: sent,
      studentWhatsAppStatus: status,
      studentWhatsAppLastError: errorMessage
    } : {
      studentTelegramSent: sent,
      studentTelegramStatus: status,
      studentTelegramLastError: errorMessage
    }),
    updatedAt: FieldValue.serverTimestamp()
  }, { merge: true });
  return status;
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
    const queries = await Promise.all((["whatsapp", "telegram"] as Channel[]).flatMap((channel) => {
      const field = fields(channel);
      return ["failed", "pending", "sending"].map((status) =>
        outputs.where(field.status, "==", status).limit(10).get()
      );
    }));
    const unique = new Map<string, FirebaseFirestore.QueryDocumentSnapshot>();
    for (const snapshot of queries) for (const doc of snapshot.docs) unique.set(doc.id, doc);

    const results: Array<{ outputId: string; channel: string; status: string }> = [];
    for (const [outputId, outputDoc] of unique) {
      if (results.length >= 6) break;
      const output = outputDoc.data();
      const queueSnapshot = await db.collection(LEGACY_COLLECTIONS.resultQueue).doc(outputId).get();
      if (!queueSnapshot.exists) continue;
      const queue = queueSnapshot.data() || {};
      if (queue.status !== "result_found" || !queue.registrationId) continue;
      const registrationSnapshot = await db.collection(LEGACY_COLLECTIONS.resultRegistrations).doc(String(queue.registrationId)).get();
      if (!registrationSnapshot.exists) continue;
      const registration = registrationSnapshot.data() || {};

      for (const channel of ["whatsapp", "telegram"] as Channel[]) {
        const field = fields(channel);
        const status = String(output[field.status] || "");
        if (!["failed", "pending", "sending"].includes(status)) continue;
        const result = await deliverChannel({
          db, outputRef: outputDoc.ref, queue, registration, output, channel
        });
        if (result !== "skipped") results.push({ outputId, channel, status: result });
      }
      // Bound the amount of outbound work per cron invocation.
      if (results.length >= 6) break;
    }

    return NextResponse.json({
      success: true,
      processed: results.length,
      results
    }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ error: "Notification retry processing failed." }, { status: 500 });
  }
}
