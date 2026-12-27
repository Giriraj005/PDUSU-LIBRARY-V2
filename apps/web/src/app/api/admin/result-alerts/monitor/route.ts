import { NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { requireAdmin, AuthorizationError } from "@/lib/auth/require-admin";
import { AuthenticationError } from "@/lib/auth/verify-id-token";
import { adminDb } from "@/lib/firebase/admin";
import { LEGACY_COLLECTIONS } from "@/lib/legacy/collections";
import { getResultOptions } from "@/modules/result-alerts/options";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function iso(value: unknown): string | null {
  if (!value) return null;
  const date = typeof (value as { toDate?: unknown }).toDate === "function"
    ? (value as { toDate: () => Date }).toDate()
    : new Date(value as string | number);
  return Number.isFinite(date.getTime()) ? date.toISOString() : null;
}

function errorResponse(error: unknown) {
  const status = error instanceof AuthorizationError ? 403 :
    error instanceof AuthenticationError ? 401 : 500;
  return NextResponse.json({
    error: status === 401 ? "Sign in is required." :
      status === 403 ? "Administrator access is required." :
      "Result-alert monitoring is unavailable."
  }, { status, headers: { "Cache-Control": "no-store" } });
}

export async function GET(request: Request) {
  try {
    await requireAdmin(request);
    const db = adminDb();
    const [queueSnapshot, outputSnapshot, sourceSnapshot, resultOptions] = await Promise.all([
      db.collection(LEGACY_COLLECTIONS.resultQueue).orderBy("updatedAt", "desc").limit(250).get(),
      db.collection(LEGACY_COLLECTIONS.resultOutputs).orderBy("updatedAt", "desc").limit(250).get(),
      db.collection(LEGACY_COLLECTIONS.resultSources).doc("pdusu_main").get(),
      getResultOptions()
    ]);

    const queueCounts: Record<string, number> = {};
    const queueItems = queueSnapshot.docs.map((doc) => {
      const data = doc.data();
      const status = String(data.status || "unknown");
      queueCounts[status] = (queueCounts[status] || 0) + 1;
      return {
        queueId: doc.id,
        rollNo: String(data.rollNo || ""),
        yearPart: String(data.yearPart || ""),
        resultType: String(data.resultType || "MAIN"),
        status,
        attempts: Number(data.attempts || 0),
        lastError: String(data.lastError || "").slice(0, 300),
        updatedAt: iso(data.updatedAt)
      };
    });

    const notificationCounts: Record<string, number> = {};
    const notifications = outputSnapshot.docs.map((doc) => {
      const data = doc.data();
      const whatsappStatus = String(data.studentWhatsAppStatus || "not_started");
      const telegramStatus = String(data.studentTelegramStatus || "not_started");
      notificationCounts["whatsapp:" + whatsappStatus] = (notificationCounts["whatsapp:" + whatsappStatus] || 0) + 1;
      notificationCounts["telegram:" + telegramStatus] = (notificationCounts["telegram:" + telegramStatus] || 0) + 1;
      return {
        outputId: doc.id,
        rollNo: String(data.rollNo || ""),
        yearPart: String(data.yearPart || ""),
        whatsapp: {
          status: whatsappStatus,
          attempts: Number(data.studentWhatsAppAttempts || 0),
          lastError: String(data.studentWhatsAppLastError || "").slice(0, 300)
        },
        telegram: {
          status: telegramStatus,
          attempts: Number(data.studentTelegramAttempts || 0),
          lastError: String(data.studentTelegramLastError || "").slice(0, 300)
        },
        updatedAt: iso(data.updatedAt)
      };
    });
    const deadLetters = notifications.filter((item) =>
      item.whatsapp.status === "dead_letter" || item.telegram.status === "dead_letter"
    );
    const approvedSources = Array.from(new Map(resultOptions.map((option) => [option.formKey, {
      formKey: option.formKey,
      formUrl: option.formUrl,
      source: option.source
    }])).values());

    return NextResponse.json({
      success: true,
      source: {
        automaticCheckingPaused: sourceSnapshot.exists && sourceSnapshot.data()?.automaticCheckingPaused === true,
        updatedAt: sourceSnapshot.exists ? iso(sourceSnapshot.data()?.updatedAt) : null,
        approvedSources
      },
      queueCounts,
      notificationCounts,
      queueItems,
      notifications,
      deadLetters
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function PATCH(request: Request) {
  try {
    const admin = await requireAdmin(request);
    const body = await request.json().catch(() => ({})) as Record<string, unknown>;
    if (typeof body.automaticCheckingPaused !== "boolean") {
      return NextResponse.json({ error: "Provide automaticCheckingPaused as a boolean." }, { status: 400 });
    }
    await adminDb().collection(LEGACY_COLLECTIONS.resultSources).doc("pdusu_main").set({
      automaticCheckingPaused: body.automaticCheckingPaused,
      updatedAt: FieldValue.serverTimestamp(),
      updatedBy: String(admin.uid)
    }, { merge: true });
    return NextResponse.json({ success: true, automaticCheckingPaused: body.automaticCheckingPaused }, {
      headers: { "Cache-Control": "no-store" }
    });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    const admin = await requireAdmin(request);
    const body = await request.json().catch(() => ({})) as Record<string, unknown>;
    const action = String(body.action || "");
    const id = String(body.id || "");
    if (!/^[A-Za-z0-9_-]{1,180}$/.test(id)) {
      return NextResponse.json({ error: "A valid queue/output ID is required." }, { status: 400 });
    }
    const db = adminDb();

    if (action === "retry_queue") {
      const ref = db.collection(LEGACY_COLLECTIONS.resultQueue).doc(id);
      await db.runTransaction(async (transaction) => {
        const snapshot = await transaction.get(ref);
        if (!snapshot.exists) throw new Error("ITEM_NOT_FOUND");
        const data = snapshot.data() || {};
        if (!["failed", "failed_retrying", "not_found"].includes(String(data.status || ""))) {
          throw new Error("ITEM_NOT_RETRYABLE");
        }
        transaction.set(ref, {
          status: "pending",
          attempts: 0,
          leaseUntil: FieldValue.delete(),
          lastError: FieldValue.delete(),
          manualReviewRequestedBy: String(admin.uid),
          manualReviewRequestedAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp()
        }, { merge: true });
      });
      return NextResponse.json({ success: true, message: "Result check returned to the queue." });
    }

    if (action === "retry_notification") {
      const channel = String(body.channel || "");
      if (channel !== "whatsapp" && channel !== "telegram") {
        return NextResponse.json({ error: "Choose WhatsApp or Telegram." }, { status: 400 });
      }
      const outputRef = db.collection(LEGACY_COLLECTIONS.resultOutputs).doc(id);
      const queueRef = db.collection(LEGACY_COLLECTIONS.resultQueue).doc(id);
      const queueSnapshot = await queueRef.get();
      if (!queueSnapshot.exists || queueSnapshot.data()?.status !== "result_found") {
        return NextResponse.json({ error: "A confirmed result is required before retrying a notification." }, { status: 409 });
      }
      const registrationId = String(queueSnapshot.data()?.registrationId || "");
      if (!registrationId) return NextResponse.json({ error: "Registration record is missing." }, { status: 409 });
      const registrationRef = db.collection(LEGACY_COLLECTIONS.resultRegistrations).doc(registrationId);
      const registrationSnapshot = await registrationRef.get();
      if (!registrationSnapshot.exists) return NextResponse.json({ error: "Registration record is missing." }, { status: 404 });
      const registration = registrationSnapshot.data() || {};
      if (channel === "whatsapp" && (registration.consentWhatsAppResult !== true || !registration.mobile)) {
        return NextResponse.json({ error: "The student has not consented to WhatsApp result delivery." }, { status: 409 });
      }
      if (channel === "telegram" && registration.consentTelegramGroup !== true) {
        return NextResponse.json({ error: "The student has not consented to a Telegram group notice." }, { status: 409 });
      }
      await db.runTransaction(async (transaction) => {
        const snapshot = await transaction.get(outputRef);
        if (!snapshot.exists) throw new Error("OUTPUT_NOT_FOUND");
        const data = snapshot.data() || {};
        const statusField = channel === "whatsapp" ? "studentWhatsAppStatus" : "studentTelegramStatus";
        const attemptsField = channel === "whatsapp" ? "studentWhatsAppAttempts" : "studentTelegramAttempts";
        const leaseField = channel === "whatsapp" ? "studentWhatsAppLeaseUntil" : "studentTelegramLeaseUntil";
        const nextField = channel === "whatsapp" ? "studentWhatsAppNextAttemptAt" : "studentTelegramNextAttemptAt";
        const sentField = channel === "whatsapp" ? "studentWhatsAppSent" : "studentTelegramSent";
        if (data[sentField] === true || data[statusField] === "sent") throw new Error("ALREADY_SENT");
        transaction.set(outputRef, {
          [statusField]: "pending",
          [attemptsField]: 0,
          [leaseField]: FieldValue.delete(),
          [nextField]: FieldValue.delete(),
          ...(channel === "whatsapp" ? { studentWhatsAppLastError: FieldValue.delete() } : { studentTelegramLastError: FieldValue.delete() }),
          manualRetryBy: String(admin.uid),
          manualRetryAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp()
        }, { merge: true });
      });
      return NextResponse.json({ success: true, message: channel.toUpperCase() + " notification returned to the retry queue." });
    }

    return NextResponse.json({ error: "Unsupported monitoring action." }, { status: 400 });
  } catch (error) {
    const code = error instanceof Error ? error.message : "";
    if (code === "ITEM_NOT_FOUND" || code === "OUTPUT_NOT_FOUND") {
      return NextResponse.json({ error: "The selected record was not found." }, { status: 404 });
    }
    if (code === "ITEM_NOT_RETRYABLE" || code === "ALREADY_SENT") {
      return NextResponse.json({ error: "This record cannot be retried in its current state." }, { status: 409 });
    }
    return errorResponse(error);
  }
}
