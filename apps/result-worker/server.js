import express from "express";
import {
  fetchResultWithBrowser, fetchOptionsWithBrowser, startCaptchaSession,
  submitCaptchaSession, closeCaptchaSession
} from "./resultFetcher.js";
import { safeEqual, resolveOfficialFormUrl, validateWorkerPayload } from "./security.js";

const app = express();
app.disable("x-powered-by");
app.use(express.json({ limit: "24kb", strict: true }));

function requireWorkerSecret(req, res, next) {
  const expected = process.env.WORKER_SECRET || "";
  const supplied = req.get("x-worker-secret") || "";
  if (!expected || !safeEqual(supplied, expected)) {
    return res.status(401).json({ success: false, error: "Unauthorized worker request." });
  }
  next();
}

function sendFailure(res, error, fallback) {
  const message = error instanceof Error ? error.message : fallback;
  const status = /unsupported result form|invalid roll number|invalid result option|invalid result type|invalid date of birth/i.test(message) ? 400 : 502;
  return res.status(status).json({ success: false, error: status === 400 ? message : fallback });
}

app.get("/", (_req, res) => res.json({ success: true, name: "PDUSU Result Worker", status: "online" }));
app.get("/health", (_req, res) => res.json({ success: true, status: "ok" }));

app.get("/fetch-options", requireWorkerSecret, async (req, res) => {
  try {
    const url = resolveOfficialFormUrl(req.query.url);
    res.set("Cache-Control", "no-store");
    return res.json(await fetchOptionsWithBrowser({ url }));
  } catch (error) { return sendFailure(res, error, "Could not fetch official result options."); }
});

app.post("/fetch-result", requireWorkerSecret, async (req, res) => {
  try {
    const payload = validateWorkerPayload(req.body);
    res.set("Cache-Control", "no-store");
    return res.json(await fetchResultWithBrowser(payload));
  } catch (error) { return sendFailure(res, error, "Result lookup failed."); }
});

app.get("/fetch-result", requireWorkerSecret, async (req, res) => {
  try {
    const payload = validateWorkerPayload(req.query);
    res.set("Cache-Control", "no-store");
    return res.json(await fetchResultWithBrowser(payload));
  } catch (error) { return sendFailure(res, error, "Result lookup failed."); }
});

app.post("/captcha/start", requireWorkerSecret, async (req, res) => {
  try {
    const payload = validateWorkerPayload(req.body);
    res.set("Cache-Control", "no-store");
    return res.json({ success: true, ...await startCaptchaSession(payload) });
  } catch (error) { return sendFailure(res, error, "Could not start CAPTCHA session."); }
});

app.post("/captcha/submit", requireWorkerSecret, async (req, res) => {
  const sessionId = String(req.body?.sessionId || "");
  const text = String(req.body?.text || "").trim();
  if (!/^[0-9a-f-]{36}$/i.test(sessionId) || !/^[A-Za-z0-9]{2,12}$/.test(text)) {
    return res.status(400).json({ success: false, error: "Invalid CAPTCHA submission." });
  }
  try {
    res.set("Cache-Control", "no-store");
    return res.json({ success: true, ...await submitCaptchaSession({ sessionId, text }) });
  } catch { return res.status(502).json({ success: false, error: "Could not submit CAPTCHA." }); }
});

app.post("/captcha/close", requireWorkerSecret, async (req, res) => {
  const sessionId = String(req.body?.sessionId || "");
  if (!/^[0-9a-f-]{36}$/i.test(sessionId)) return res.status(400).json({ success: false, error: "Invalid CAPTCHA session." });
  try { return res.json({ success: true, ...await closeCaptchaSession(sessionId) }); }
  catch { return res.status(502).json({ success: false, error: "Could not close CAPTCHA session." }); }
});

const port = Number(process.env.PORT || 3000);
app.listen(port, "0.0.0.0", () => console.log("PDUSU result worker listening on " + port));
