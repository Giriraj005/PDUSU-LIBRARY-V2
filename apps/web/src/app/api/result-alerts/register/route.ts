import { NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { verifyRequestIdToken } from "@/lib/auth/verify-id-token";
import { adminDb } from "@/lib/firebase/admin";
import { LEGACY_COLLECTIONS } from "@/lib/legacy/collections";
import { getResultOptions, normalizeResultType } from "@/modules/result-alerts/options";

export const runtime = "nodejs";

class RequestError extends Error {
  constructor(message: string, public status: number) {
    super(message);
  }
}

function clean(value: unknown, max = 100): string {
  return String(value || "").replace(/[\u0000-\u001f\u007f]/g, "").replace(/\s+/g, " ").trim().slice(0, max);
}

function normalizeRollNo(value: unknown): string {
  return clean(value, 24).replace(/[^0-9A-Za-z/-]/g, "").toUpperCase();
}

function normalizeMobile(value: unknown): string {
  const digits = String(value || "").replace(/\D/g, "");
  if (digits.length === 10) return "91" + digits;
  if (digits.length >= 11 && digits.length <= 13) return digits;
  return "";
}

function normalizeDob(value: unknown): string {
  const raw = clean(value, 20);
  const match = raw.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return "";
  const [, year, month, day] = match;
  const date = new Date(Number(year), Number(month) - 1, Number(day));
  if (date.getFullYear() !== Number(year) || date.getMonth() !== Number(month) - 1 || date.getDate() !== Number(day)) return "";
  return day + "/" + month + "/" + year;
}

function normalizeKey(value: string): string {
  return value.toUpperCase().replace(/[^A-Z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 180);
}

function semesterFromLabel(label: string): string {
  return label.match(/SEMESTER\s*[- ]?([IVX]+)/i)?.[1] ||
    label.match(/PART\s*[- ]?([IVX]+)/i)?.[1] || "";
}

export async function POST(request: Request) {
  try {
    const token = await verifyRequestIdToken(request);
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const studentName = clean(body.studentName, 100);
    const rollNo = normalizeRollNo(body.rollNo);
    const mobile = normalizeMobile(body.mobile);
    const dateOfBirth = normalizeDob(body.dateOfBirth);
    const selectedOption = clean(body.yearPart, 180);
    const resultType = normalizeResultType(body.resultType);
    const consentWhatsAppResult = body.consentWhatsAppResult === true;
    const consentTelegramGroup = body.consentTelegramGroup === true;

    if (studentName.length < 2) throw new RequestError("Enter your full name.", 400);
    if (rollNo.length < 3 || rollNo.length > 24) throw new RequestError("Enter a valid university roll number.", 400);
    if (consentWhatsAppResult && !mobile) {
      throw new RequestError("Enter a valid mobile number to receive WhatsApp result alerts, or leave WhatsApp consent unchecked.", 400);
    }
    if (!dateOfBirth) throw new RequestError("Enter a valid date of birth.", 400);
    if (!consentWhatsAppResult) throw new RequestError("Please consent to receive result updates on WhatsApp.", 400);

    const options = await getResultOptions();
    const option = options.find((item) => item.label === selectedOption || item.value === selectedOption);
    if (!option) throw new RequestError("Select a valid course/result option from the list.", 400);

    const yearPart = option.yearPart;
    const formUrl = option.formUrl;
    const formKey = option.formKey;
    const semester = semesterFromLabel(yearPart);
    const course = yearPart.replace(/\s+SEMESTER\s*[- ]?[IVX]+$/i, "").replace(/\s+PART\s*[- ]?[IVX]+$/i, "").trim();

    const db = adminDb();
    const registrations = db.collection(LEGACY_COLLECTIONS.resultRegistrations);
    const registrationRef = registrations.doc();
    const queueId = normalizeKey([rollNo, yearPart, resultType, process.env.TARGET_RESULT_YEAR || "2025-26"].join("_"));
    const queueRef = db.collection(LEGACY_COLLECTIONS.resultQueue).doc(queueId);
    const outputRef = db.collection(LEGACY_COLLECTIONS.resultOutputs).doc(queueId);
    const rateRef = db.collection(LEGACY_COLLECTIONS.apiAttemptLimits).doc("result-alert-" + token.uid);
    const duplicateQuery = registrations.where("rollNo", "==", rollNo).limit(30);

    let trackingId = registrationRef.id;
    let updated = false;
    let responseStatus = "waiting";
    await db.runTransaction(async (transaction) => {
      const [rateSnapshot, duplicateSnapshot, queueSnapshot, outputSnapshot] = await Promise.all([
        transaction.get(rateRef),
        transaction.get(duplicateQuery),
        transaction.get(queueRef),
        transaction.get(outputRef)
      ]);

      const rate = rateSnapshot.exists ? rateSnapshot.data() || {} : {};
      const windowStart = rate.windowStart?.toDate ? rate.windowStart.toDate().getTime() : Number(rate.windowStart || 0);
      const withinWindow = windowStart > 0 && Date.now() - windowStart < 60 * 60 * 1000;
      const count = withinWindow ? Number(rate.count || 0) : 0;
      if (count >= 5) throw new RequestError("Too many registrations from this account. Try again after one hour.", 429);

      const duplicate = duplicateSnapshot.docs.find((document) => {
        const data = document.data();
        return data.yearPart === yearPart && (data.resultType || "MAIN") === resultType;
      });

      let targetRef = registrationRef;
      let prior = {} as Record<string, unknown>;
      if (duplicate) {
        const data = duplicate.data();
        if (data.ownerUid !== token.uid) {
          throw new RequestError("This roll number already has a registration. Sign in with the original account or contact support.", 409);
        }
        targetRef = duplicate.ref;
        prior = data;
        trackingId = duplicate.id;
        updated = true;
      }

      const now = FieldValue.serverTimestamp();
      const registration: Record<string, unknown> = {
        ownerUid: token.uid,
        rollNo,
        course,
        semester,
        yearPart,
        resultType,
        formUrl,
        formKey,
        studentName,
        mobile,
        dateOfBirth,
        consentWhatsAppResult,
        consentTelegramGroup,
        consentRecordedAt: now,
        status: prior.resultFound === true ? "result_found" : "waiting",
        resultFound: prior.resultFound === true,
        updatedAt: now
      };
      if (!updated) registration.createdAt = now;
      if (prior.resultFound === true && prior.resultId) registration.resultId = prior.resultId;
      transaction.set(targetRef, registration, { merge: true });

      const queueData = queueSnapshot.exists ? queueSnapshot.data() || {} : {};
      const alreadyFound = queueData.status === "result_found" || prior.resultFound === true;
      const activeQueueStatuses = new Set(["checking", "needs_captcha", "pending", "failed_retrying"]);
      const preservedStatus = alreadyFound ? "result_found" :
        activeQueueStatuses.has(String(queueData.status || "")) ? String(queueData.status) : "pending";
      const queuePayload: Record<string, unknown> = {
        registrationId: targetRef.id,
        rollNo,
        course,
        semester,
        yearPart,
        resultType,
        formUrl,
        formKey,
        dateOfBirth,
        status: preservedStatus,
        attempts: Number(queueData.attempts || 0),
        resultFound: alreadyFound,
        updatedAt: now
      };
      responseStatus = alreadyFound ? "result_found" : String(prior.status || preservedStatus);
      if (!queueSnapshot.exists) queuePayload.createdAt = now;
      transaction.set(queueRef, queuePayload, { merge: true });

      // If a student changes consent after a result was already found, queue
      // newly consented channels again and stop any channel they opted out of.
      if (alreadyFound && outputSnapshot.exists) {
        const output = outputSnapshot.data() || {};
        const deliveryUpdate: Record<string, unknown> = {};
        if (output.studentWhatsAppSent !== true) {
          if (consentWhatsAppResult && mobile && (!output.studentWhatsAppStatus || output.studentWhatsAppStatus === "not_consented")) {
            deliveryUpdate.studentWhatsAppStatus = "pending";
            deliveryUpdate.studentWhatsAppAttempts = 0;
            deliveryUpdate.studentWhatsAppNextAttemptAt = FieldValue.delete();
            deliveryUpdate.studentWhatsAppLeaseUntil = FieldValue.delete();
          } else if ((!consentWhatsAppResult || !mobile) && output.studentWhatsAppStatus !== "not_consented") {
            deliveryUpdate.studentWhatsAppStatus = "not_consented";
            deliveryUpdate.studentWhatsAppLeaseUntil = FieldValue.delete();
          }
        }
        if (output.studentTelegramSent !== true) {
          if (consentTelegramGroup && (!output.studentTelegramStatus || output.studentTelegramStatus === "not_consented")) {
            deliveryUpdate.studentTelegramStatus = "pending";
            deliveryUpdate.studentTelegramAttempts = 0;
            deliveryUpdate.studentTelegramNextAttemptAt = FieldValue.delete();
            deliveryUpdate.studentTelegramLeaseUntil = FieldValue.delete();
          } else if (!consentTelegramGroup && output.studentTelegramStatus !== "not_consented") {
            deliveryUpdate.studentTelegramStatus = "not_consented";
            deliveryUpdate.studentTelegramLeaseUntil = FieldValue.delete();
          }
        }
        if (Object.keys(deliveryUpdate).length) {
          deliveryUpdate.updatedAt = now;
          transaction.set(outputRef, deliveryUpdate, { merge: true });
        }
      }

      transaction.set(rateRef, {
        windowStart: withinWindow ? rate.windowStart : now,
        count: count + 1,
        updatedAt: now
      }, { merge: true });
    });

    return NextResponse.json({
      success: true,
      trackingId,
      updated,
      status: responseStatus,
      message: updated ? "Your existing registration has been updated." : "Your result alert registration is complete."
    });
  } catch (error) {
    if (error instanceof RequestError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    const message = error instanceof Error ? error.message : "Unable to register for result alerts.";
    const status = message.includes("sign-in") || message.includes("session") ? 401 : 500;
    return NextResponse.json({ success: false, error: status === 401 ? message : "Registration could not be completed. Please try again." }, { status });
  }
}
