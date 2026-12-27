import { NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { requireAdmin, AuthorizationError } from "@/lib/auth/require-admin";
import { adminDb } from "@/lib/firebase/admin";
import { LEGACY_COLLECTIONS } from "@/lib/legacy/collections";
import { callResultWorker, RESULT_FORM_URLS, guessResultFormKey } from "@/modules/result-alerts/worker";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function errorResponse(error: unknown) {
  const status = error instanceof AuthorizationError ? 403 :
    error instanceof Error && /sign-in|session/i.test(error.message) ? 401 : 500;
  return NextResponse.json({ error: status === 500 ? "CAPTCHA operation failed." : error instanceof Error ? error.message : "Access denied." }, {
    status,
    headers: { "Cache-Control": "no-store" }
  });
}

export async function GET(request: Request) {
  try {
    await requireAdmin(request);
    const snapshot = await adminDb().collection(LEGACY_COLLECTIONS.resultQueue)
      .where("status", "==", "needs_captcha").limit(25).get();
    const items = snapshot.docs.map((doc) => {
      const data = doc.data();
      return {
        queueId: doc.id,
        rollNo: String(data.rollNo || ""),
        yearPart: String(data.yearPart || ""),
        resultType: String(data.resultType || "MAIN"),
        formKey: String(data.formKey || ""),
        captchaSessionActive: Boolean(data.captchaSessionId)
      };
    });
    return NextResponse.json({ items }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    await requireAdmin(request);
    const body = await request.json().catch(() => ({})) as Record<string, unknown>;
    const action = String(body.action || "");
    const queueId = String(body.queueId || "");
    if (!/^[A-Za-z0-9_-]{1,180}$/.test(queueId)) {
      return NextResponse.json({ error: "A valid queue ID is required." }, { status: 400 });
    }
    const db = adminDb();
    const queueRef = db.collection(LEGACY_COLLECTIONS.resultQueue).doc(queueId);
    const queueSnapshot = await queueRef.get();
    if (!queueSnapshot.exists) return NextResponse.json({ error: "Queue item not found." }, { status: 404 });
    const item = queueSnapshot.data() || {};
    const formUrl = RESULT_FORM_URLS[String(item.formKey || guessResultFormKey(String(item.yearPart || "")))];
    if (!formUrl || !item.rollNo || !item.yearPart) {
      return NextResponse.json({ error: "Queue item does not reference a supported official result form." }, { status: 409 });
    }

    if (action === "start") {
      if (item.status !== "needs_captcha") return NextResponse.json({ error: "This item is not waiting for CAPTCHA." }, { status: 409 });
      const registrationSnapshot = item.registrationId
        ? await db.collection(LEGACY_COLLECTIONS.resultRegistrations).doc(String(item.registrationId)).get()
        : null;
      const registration = registrationSnapshot?.exists ? registrationSnapshot.data() || {} : {};
      const result = await callResultWorker("/captcha/start", {
        rollNo: String(item.rollNo),
        yearPart: String(item.yearPart),
        resultType: String(item.resultType || "MAIN"),
        dob: String(registration.dateOfBirth || item.dateOfBirth || ""),
        formUrl
      });
      if (result.state === "awaiting_captcha" && typeof result.sessionId === "string" && typeof result.imageBase64 === "string") {
        await queueRef.set({ captchaSessionId: result.sessionId, captchaStartedAt: FieldValue.serverTimestamp() }, { merge: true });
        return NextResponse.json({ state: result.state, sessionId: result.sessionId, imageBase64: result.imageBase64, fullPage: result.fullPage === true });
      }
      if (result.state === "done" && result.result && typeof result.result === "object") {
        await queueRef.set({
          status: "pending",
          hasManualResult: true,
          manualWorkerResult: result.result,
          captchaSessionId: FieldValue.delete(),
          updatedAt: FieldValue.serverTimestamp()
        }, { merge: true });
        return NextResponse.json({ state: "done", message: "No CAPTCHA was required. The result has been queued for processing." });
      }
      return NextResponse.json({ error: String(result.error || "Could not start CAPTCHA session.") }, { status: 502 });
    }

    if (action === "submit") {
      const sessionId = String(body.sessionId || "");
      const text = String(body.text || "").trim();
      if (!sessionId || sessionId !== item.captchaSessionId) {
        return NextResponse.json({ error: "CAPTCHA session expired. Start a new session." }, { status: 409 });
      }
      if (!/^[A-Za-z0-9]{2,12}$/.test(text)) {
        return NextResponse.json({ error: "Enter the CAPTCHA exactly as shown." }, { status: 400 });
      }
      const result = await callResultWorker("/captcha/submit", { sessionId, text });
      if (result.state === "captcha_rejected" && typeof result.imageBase64 === "string") {
        return NextResponse.json({ state: result.state, imageBase64: result.imageBase64, fullPage: result.fullPage === true, reason: String(result.reason || "") });
      }
      if (result.state === "done" && result.result && typeof result.result === "object") {
        await queueRef.set({
          status: "pending",
          hasManualResult: true,
          manualWorkerResult: result.result,
          captchaSessionId: FieldValue.delete(),
          updatedAt: FieldValue.serverTimestamp()
        }, { merge: true });
        return NextResponse.json({ state: "done", message: "CAPTCHA accepted. The result has been queued for processing." });
      }
      if (result.state === "expired") {
        await queueRef.set({ captchaSessionId: FieldValue.delete() }, { merge: true });
        return NextResponse.json({ state: "expired", error: "The CAPTCHA session expired. Start again." }, { status: 409 });
      }
      return NextResponse.json({ error: String(result.error || "CAPTCHA could not be submitted.") }, { status: 502 });
    }

    if (action === "close") {
      const sessionId = String(body.sessionId || item.captchaSessionId || "");
      if (sessionId && sessionId === item.captchaSessionId) {
        await callResultWorker("/captcha/close", { sessionId }).catch(() => null);
      }
      await queueRef.set({ captchaSessionId: FieldValue.delete() }, { merge: true });
      return NextResponse.json({ success: true });
    }

    return NextResponse.json({ error: "Unsupported CAPTCHA action." }, { status: 400 });
  } catch (error) {
    return errorResponse(error);
  }
}
