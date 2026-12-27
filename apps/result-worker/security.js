import { timingSafeEqual } from "node:crypto";

export const OFFICIAL_FORMS = Object.freeze({
  UG_NEP: "https://result26.shekhauniexam.in/NEP_RESULT.aspx",
  PG_NEP: "https://result26.shekhauniexam.in/PG_NEP_RESULT.aspx",
  UG_ANNUAL: "https://result26.shekhauniexam.in/UGResult.aspx",
  PG_ANNUAL: "https://result26.shekhauniexam.in/PG_Result.aspx",
  UGBED: "https://result26.shekhauniexam.in/ugbedresult.aspx",
  MA_CREDIT: "https://result26.shekhauniexam.in/MASemesterResult_credit.aspx"
});

const FORM_PATHS = new Set(Object.values(OFFICIAL_FORMS).map((value) => new URL(value).pathname.toLowerCase()));

export function safeEqual(received, expected) {
  const left = Buffer.from(String(received || ""));
  const right = Buffer.from(String(expected || ""));
  return left.length > 0 && left.length === right.length && timingSafeEqual(left, right);
}

export function resolveOfficialFormUrl(input) {
  let parsed;
  try { parsed = new URL(String(input || "")); } catch { throw new Error("Unsupported result form."); }
  if (parsed.protocol !== "https:" || parsed.hostname.toLowerCase() !== "result26.shekhauniexam.in" ||
      parsed.port || parsed.username || parsed.password || parsed.search || parsed.hash) {
    throw new Error("Unsupported result form.");
  }
  const path = parsed.pathname.toLowerCase();
  const match = Object.entries(OFFICIAL_FORMS).find(([, value]) => new URL(value).pathname.toLowerCase() === path);
  if (!match) throw new Error("Unsupported result form.");
  return match[1];
}

export function isAllowedBrowserRequest(rawUrl, formUrl, isNavigation = false) {
  try {
    const target = new URL(rawUrl);
    const base = new URL(resolveOfficialFormUrl(formUrl));
    if (target.protocol !== "https:" || target.hostname.toLowerCase() !== base.hostname ||
        target.port || target.username || target.password) return false;
    if (isNavigation && !FORM_PATHS.has(target.pathname.toLowerCase())) return false;
    return true;
  } catch {
    return false;
  }
}

export function validateWorkerPayload(body) {
  const rollNo = String(body?.rollNo || "").trim();
  const yearPart = String(body?.yearPart || "").trim();
  const resultType = String(body?.resultType || "MAIN").trim().toUpperCase();
  const dob = String(body?.dob || "").trim();
  const formUrl = resolveOfficialFormUrl(body?.formUrl);
  if (!/^[A-Za-z0-9][A-Za-z0-9\/-]{0,31}$/.test(rollNo)) throw new Error("Invalid roll number.");
  if (!yearPart || yearPart.length > 140 || /[\u0000-\u001f]/.test(yearPart)) throw new Error("Invalid result option.");
  if (!["MAIN", "REVAL", "SUPPLEMENTARY", "SPECIAL"].includes(resultType)) throw new Error("Invalid result type.");
  if (dob.length > 20 || /[\u0000-\u001f]/.test(dob)) throw new Error("Invalid date of birth.");
  return { rollNo, yearPart, resultType, dob, formUrl };
}
