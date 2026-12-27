import { NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { timingSafeEqual } from "node:crypto";
import { adminDb } from "@/lib/firebase/admin";
import { LEGACY_COLLECTIONS } from "@/lib/legacy/collections";
import { sendStudentResultWhatsApp } from "@/modules/notifications/whatsapp";
import { guessResultFormKey } from "@/modules/result-alerts/worker";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const FORM_URLS: Record<string, string> = {
  UG_NEP: "https://result26.shekhauniexam.in/NEP_RESULT.aspx",
  PG_NEP: "https://result26.shekhauniexam.in/PG_NEP_RESULT.aspx",
  UG_ANNUAL: "https://result26.shekhauniexam.in/UGResult.aspx",
  PG_ANNUAL: "https://result26.shekhauniexam.in/PG_Result.aspx",
  UGBED: "https://result26.shekhauniexam.in/ugbedresult.aspx",
  MA_CREDIT: "https://result26.shekhauniexam.in/MASemesterResult_credit.aspx"
};

function secretMatches(received: string, expected: string): boolean {
  const left = Buffer.from(received);
  const right = Buffer.from(expected);
  return left.length === right.length && left.length > 0 && timingSafeEqual(left, right);
}

async function claimStudentWhatsAppDelivery(
  db: FirebaseFirestore.Firestore,
  outputRef: FirebaseFirestore.DocumentReference
): Promise<boolean> {
  return db.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(outputRef);
    const output = snapshot.exists ? snapshot.data() || {} : {};
    if (output.studentWhatsAppSent === true || output.studentWhatsAppStatus === "sent") return false;

    const lease = output.studentWhatsAppLeaseUntil;
    const leaseMs = lease?.toDate ? lease.toDate().getTime() : new Date(lease || 0).getTime();
    if (output.studentWhatsAppStatus === "sending" && leaseMs > Date.now()) return false;

    transaction.set(outputRef, {
      studentWhatsAppStatus: "sending",
      studentWhatsAppLeaseUntil: new Date(Date.now() + 5 * 60 * 1000),
      updatedAt: FieldValue.serverTimestamp()
    }, { merge: true });
    return true;
  });
}

function workerEndpoint(): string {
  const raw = process.env.RESULT_WORKER_URL || process.env.WORKER_URL || "";
  const parsed = new URL(raw);
  if (parsed.protocol !== "https:") throw new Error("Result worker URL must use HTTPS.");
  parsed.pathname = parsed.pathname.replace(/\/+$/, "");
  if (!parsed.pathname.endsWith("/fetch-result")) parsed.pathname += "/fetch-result";
  return parsed.toString();
}

export async function POST(request: Request) {
  const cronSecret = process.env.RESULT_CRON_SECRET || process.env.CRON_SECRET || "";
  const supplied = request.headers.get("x-cron-secret") || request.headers.get("authorization")?.replace(/^Bearer\s+/i, "") || "";
  if (!cronSecret || !secretMatches(supplied, cronSecret)) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }

  const workerSecret = process.env.RESULT_WORKER_SECRET || process.env.WORKER_SECRET || "";
  if (!workerSecret) return NextResponse.json({ error: "Result worker is not configured." }, { status: 503 });

  try {
    const db = adminDb();
    const source = await db.collection(LEGACY_COLLECTIONS.resultSources).doc("pdusu_main").get();
    if (source.exists && source.data()?.automaticCheckingPaused === true) {
      return NextResponse.json({ success: true, status: "paused", processed: 0 });
    }

    const queue = db.collection(LEGACY_COLLECTIONS.resultQueue);
    const [readySnapshot, checkingSnapshot] = await Promise.all([
      queue.where("status", "in", ["pending", "failed_retrying"]).limit(3).get(),
      queue.where("status", "==", "checking").limit(10).get()
    ]);
    const staleChecking = checkingSnapshot.docs.filter((doc) => {
      const lease = doc.data().leaseUntil;
      const leaseMs = lease?.toDate ? lease.toDate().getTime() : new Date(lease || 0).getTime();
      return leaseMs <= Date.now();
    }).slice(0, Math.max(0, 3 - readySnapshot.docs.length));
    const candidates = [...readySnapshot.docs, ...staleChecking].slice(0, 3);
    const results: Array<{ queueId: string; status: string }> = [];
    if (!candidates.length) return NextResponse.json({ success: true, processed: 0, found: 0, needsCaptcha: 0, results });
    const endpoint = workerEndpoint();

    for (const candidate of candidates) {
      const claim = await db.runTransaction(async (transaction) => {
        const fresh = await transaction.get(candidate.ref);
        if (!fresh.exists) return null;
        const item = fresh.data() || {};
        const leaseUntil = item.leaseUntil?.toDate ? item.leaseUntil.toDate().getTime() : new Date(item.leaseUntil || 0).getTime();
        if (item.status === "checking" && leaseUntil > Date.now()) return null;
        if (!["pending", "failed_retrying", "checking"].includes(String(item.status))) return null;
        const attempts = Number(item.attempts || 0) + 1;
        transaction.set(candidate.ref, {
          status: "checking",
          attempts,
          leaseUntil: new Date(Date.now() + 3 * 60 * 1000),
          updatedAt: FieldValue.serverTimestamp()
        }, { merge: true });
        return { item, attempts };
      });
      if (!claim) continue;

      const item = claim.item;
      const formKey = String(item.formKey || guessResultFormKey(String(item.yearPart || "")));
      const formUrl = FORM_URLS[formKey];
      if (!formUrl || !item.rollNo || !item.yearPart || !item.registrationId) {
        await candidate.ref.set({
          status: "failed",
          lastError: "Queue record is missing a valid official form key or required fields.",
          leaseUntil: FieldValue.delete(),
          updatedAt: FieldValue.serverTimestamp()
        }, { merge: true });
        results.push({ queueId: candidate.id, status: "failed_retrying" });
        continue;
      }

      try {
        const registrationSnapshot = await db.collection(LEGACY_COLLECTIONS.resultRegistrations).doc(String(item.registrationId)).get();
        const registration = registrationSnapshot.exists ? registrationSnapshot.data() || {} : {};
        let workerResult: Record<string, unknown> | null = null;
        if (item.hasManualResult === true && item.manualWorkerResult && typeof item.manualWorkerResult === "object") {
          workerResult = item.manualWorkerResult as Record<string, unknown>;
        } else {
          const response = await fetch(endpoint, {
            method: "POST",
            headers: {
              "content-type": "application/json",
              "x-worker-secret": workerSecret
            },
            body: JSON.stringify({
              rollNo: String(item.rollNo),
              yearPart: String(item.yearPart),
              resultType: String(item.resultType || "MAIN"),
              dob: String(registration.dateOfBirth || item.dateOfBirth || ""),
              formUrl
            }),
            signal: AbortSignal.timeout(90000),
            cache: "no-store"
          });
          workerResult = await response.json().catch(() => null) as Record<string, unknown> | null;
          if (!response.ok || !workerResult || workerResult.success !== true) {
            throw new Error(String(workerResult?.error || "Result worker request failed."));
          }
        }
        if (!workerResult || workerResult.success !== true) {
          throw new Error("Manual result data is incomplete. Re-open the CAPTCHA session.");
        }

        const needsHuman = workerResult.needsHuman === true || workerResult.resultStatus === "captcha_required";
        const resultFound = workerResult.resultFound === true;
        const finalStatus = needsHuman ? "needs_captcha" : resultFound ? "result_found" :
          claim.attempts >= 5 ? "not_found" : "failed_retrying";
        const update = {
          status: finalStatus,
          resultFound,
          workerResultStatus: String(workerResult.resultStatus || ""),
          lastError: String(workerResult.reason || ""),
          leaseUntil: FieldValue.delete(),
          ...(resultFound ? { hasManualResult: false, manualWorkerResult: FieldValue.delete() } : {}),
          updatedAt: FieldValue.serverTimestamp()
        };

        if (resultFound) {
          const outputId = candidate.id;
          const outputRef = db.collection(LEGACY_COLLECTIONS.resultOutputs).doc(outputId);
          const previousOutput = await outputRef.get();
          const previousData = previousOutput.exists ? previousOutput.data() || {} : {};
          let whatsappSent = previousData.studentWhatsAppSent === true;
          let whatsappMethod = String(previousData.studentWhatsAppMethod || "");
          let whatsappError = String(previousData.studentWhatsAppLastError || "");
          let whatsappStatus = whatsappSent ? "sent" : String(previousData.studentWhatsAppStatus || "pending");
          if (!whatsappSent && registration.consentWhatsAppResult === true && registration.mobile) {
            const claimed = await claimStudentWhatsAppDelivery(db, outputRef);
            if (claimed) {
              try {
                const delivery = await sendStudentResultWhatsApp({
                  to: String(registration.mobile),
                  rollNo: String(item.rollNo),
                  yearPart: String(item.yearPart),
                  summary: String(workerResult.marksSummary || workerResult.textPreview || "").slice(0, 1200),
                  officialUrl: formUrl
                });
                whatsappSent = delivery.success;
                whatsappMethod = delivery.method;
                whatsappStatus = delivery.success ? "sent" : "failed";
                whatsappError = "";
              } catch (deliveryError) {
                whatsappStatus = "failed";
                whatsappError = deliveryError instanceof Error ? deliveryError.message.slice(0, 500) : "WhatsApp delivery failed.";
              }
              await outputRef.set({
                studentWhatsAppSent: whatsappSent,
                studentWhatsAppStatus: whatsappStatus,
                studentWhatsAppMethod: whatsappMethod,
                studentWhatsAppLastError: whatsappError,
                studentWhatsAppLeaseUntil: FieldValue.delete(),
                updatedAt: FieldValue.serverTimestamp()
              }, { merge: true });
            } else {
              whatsappStatus = String(previousData.studentWhatsAppStatus || "sending");
            }
          } else if (!registration.consentWhatsAppResult || !registration.mobile) {
            whatsappStatus = "not_consented";
          }

          await outputRef.set({
            rollNo: String(item.rollNo),
            yearPart: String(item.yearPart),
            resultType: String(item.resultType || "MAIN"),
            resultText: String(workerResult.textPreview || "").slice(0, 3500),
            marksSummary: String(workerResult.marksSummary || "").slice(0, 3500),
            officialUrl: formUrl,
            workerResultStatus: String(workerResult.resultStatus || ""),
            studentWhatsAppSent: whatsappSent,
            studentWhatsAppStatus: whatsappStatus,
            studentWhatsAppMethod: whatsappMethod,
            studentWhatsAppLastError: whatsappError,
            fetchedAt: FieldValue.serverTimestamp(),
            updatedAt: FieldValue.serverTimestamp()
          }, { merge: true });

          if (registration.ownerUid) {
            await db.collection(LEGACY_COLLECTIONS.notifications).doc("result_" + outputId).set({
              userId: String(registration.ownerUid),
              type: "result_found",
              title: "Your university result is available",
              message: "A result was detected for " + String(item.yearPart) + ". Open the official university portal to view your marksheet.",
              officialUrl: formUrl,
              read: false,
              createdAt: FieldValue.serverTimestamp()
            }, { merge: true });
          }

          await db.collection(LEGACY_COLLECTIONS.resultRegistrations).doc(String(item.registrationId)).set({
            status: "result_found",
            resultFound: true,
            resultId: outputId,
            studentWhatsAppSent: whatsappSent,
            studentWhatsAppLastError: whatsappError,
            updatedAt: FieldValue.serverTimestamp()
          }, { merge: true });
        } else {
          await db.collection(LEGACY_COLLECTIONS.resultRegistrations).doc(String(item.registrationId)).set({
            status: finalStatus,
            resultFound: false,
            updatedAt: FieldValue.serverTimestamp()
          }, { merge: true });
        }
        await candidate.ref.set(update, { merge: true });
        results.push({ queueId: candidate.id, status: finalStatus });
      } catch (error) {
        // A transport/worker error is not evidence that no result exists.
        const finalStatus = claim.attempts >= 5 ? "failed" : "failed_retrying";
        await candidate.ref.set({
          status: finalStatus,
          lastError: (error instanceof Error ? error.message : "Worker request failed.").slice(0, 500),
          leaseUntil: FieldValue.delete(),
          updatedAt: FieldValue.serverTimestamp()
        }, { merge: true });
        await db.collection(LEGACY_COLLECTIONS.resultRegistrations).doc(String(item.registrationId)).set({
          status: finalStatus,
          updatedAt: FieldValue.serverTimestamp()
        }, { merge: true });
        results.push({ queueId: candidate.id, status: finalStatus });
      }
    }

    return NextResponse.json({
      success: true,
      processed: results.length,
      found: results.filter((item) => item.status === "result_found").length,
      needsCaptcha: results.filter((item) => item.status === "needs_captcha").length,
      results
    }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ error: "Result queue processing failed." }, { status: 500 });
  }
}
