import "server-only";
import { adminDb } from "@/lib/firebase/admin";

export type ResultOption = {
  label: string;
  value: string;
  yearPart: string;
  formKey: string;
  formUrl: string;
  source: "legacy-fallback" | "legacy-live-options";
};

const BASE = "https://result26.shekhauniexam.in/";
const FORM_URLS: Record<string, string> = {
  UG_NEP: BASE + "NEP_RESULT.aspx",
  PG_NEP: BASE + "PG_NEP_RESULT.aspx",
  UG_ANNUAL: BASE + "UGResult.aspx",
  PG_ANNUAL: BASE + "PG_Result.aspx",
  UGBED: BASE + "ugbedresult.aspx",
  MA_CREDIT: BASE + "MASemesterResult_credit.aspx"
};

function make(label: string, formKey: string): ResultOption {
  return { label, value: label, yearPart: label, formKey, formUrl: FORM_URLS[formKey], source: "legacy-fallback" };
}

function fallbackOptions(): ResultOption[] {
  const options: ResultOption[] = [];
  const ug = ["B.A", "B.SC", "B.COM", "B.B.A", "B.C.A"];
  const roman = ["I", "II", "III", "IV", "V", "VI"];
  for (const course of ug) for (const semester of roman) options.push(make(course + " SEMESTER " + semester, "UG_NEP"));

  const pg = [
    "M.A DRAWING AND PAINTING", "M.A ECONOMICS", "M.A ENGLISH", "M.A HINDI",
    "M.A HISTORY", "M.A JMC", "M.A PHILOSOPHY", "M.A POLITICAL SCIENCE",
    "M.A PUBLIC ADMINISTRATION", "M.A SANSKRIT", "M.A SOCIOLOGY", "M.A URDU",
    "M.A/M.SC GEOGRAPHY", "M.A/M.SC MATHEMATICS", "M.A/M.SC PSYCHOLOGY",
    "M.A/M.SC YOGA", "M.COM ABST", "M.COM BADM", "M.COM EAFM",
    "M.SC BOTANY", "M.SC CHEMISTRY", "M.SC PHYSICS", "M.SC ZOOLOGY",
    "M.SC FORENSIC SCIENCE", "M.C.A", "M.B.A", "L.L.M"
  ];
  for (const course of pg) for (const semester of ["I", "III"]) options.push(make(course + " SEMESTER " + semester, "PG_NEP"));

  const annual = [
    "B.A PART-II", "B.A PART-III", "B.SC PART-II", "B.SC PART-III",
    "B.COM PART-II", "B.COM PART-III", "B.B.A PART-II", "B.B.A PART-III",
    "B.C.A PART-II", "B.C.A PART-III"
  ];
  for (const label of annual) options.push(make(label, "UG_ANNUAL"));

  const integrated = [
    "B.ED SEMESTER-I", "B.ED SEMESTER-II", "B.A. B.ED. SEMESTER-I",
    "B.A. B.ED. SEMESTER-II", "B.SC. B.ED. SEMESTER-I",
    "B.SC. B.ED. SEMESTER-II", "M.ED. SEMESTER I", "M.ED. SEMESTER II"
  ];
  for (const label of integrated) options.push(make(label, "UGBED"));

  for (const course of ["M.A ECONOMICS", "M.A ENGLISH", "M.A HINDI", "M.A HISTORY", "M.A POLITICAL SCIENCE", "M.COM EAFM", "M.SC BOTANY", "M.SC CHEMISTRY", "M.SC PHYSICS", "M.SC ZOOLOGY"]) {
    options.push(make(course + " (PREVIOUS)", "PG_ANNUAL"));
    options.push(make(course + " (FINAL)", "PG_ANNUAL"));
  }
  return options;
}

function safeFormKey(url: string): string | null {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "https:" || parsed.port || parsed.username || parsed.password || parsed.search || parsed.hash ||
        !["result26.shekhauniexam.in", "shekhauniexam.in"].includes(parsed.hostname.toLowerCase())) return null;
    const path = parsed.pathname.toLowerCase();
    if (path.includes("pg_nep")) return "PG_NEP";
    if (path.includes("nep_result")) return "UG_NEP";
    if (path.includes("pg_result")) return "PG_ANNUAL";
    if (path.includes("ugresult")) return "UG_ANNUAL";
    if (path.includes("ugbed")) return "UGBED";
    if (path.includes("credit")) return "MA_CREDIT";
    return null;
  } catch {
    return null;
  }
}

function looksLikeOption(value: string): boolean {
  const text = value.toUpperCase();
  return text.length > 3 && ["SEMESTER", "PART", "PREVIOUS", "FINAL", "B.A", "B.SC", "B.COM", "M.A", "M.SC", "M.COM", "B.ED", "M.ED", "L.L.M", "M.B.A", "M.C.A"].some((term) => text.includes(term));
}

export async function getResultOptions(): Promise<ResultOption[]> {
  const map = new Map<string, ResultOption>();
  for (const option of fallbackOptions()) map.set(option.label.toUpperCase(), option);

  // Reuse the old admin-synced form options document, but only accept official
  // university URLs. A student-supplied URL is never used as a fetch target.
  try {
    const snapshot = await adminDb().collection("result_form_options").doc("active_nep_form").get();
    const data = snapshot.exists ? snapshot.data() || {} : {};
    const formUrl = typeof data.formUrl === "string" ? data.formUrl : "";
    const formKey = safeFormKey(formUrl);
    if (formKey && Array.isArray(data.selects)) {
      for (const select of data.selects) {
        if (!select || !Array.isArray(select.options)) continue;
        for (const item of select.options) {
          const label = String(item?.label || item?.value || "").replace(/\s+/g, " ").trim();
          const value = String(item?.value || item?.label || "").trim();
          if (!looksLikeOption(label) || !value || label.length > 140 || value.length > 180) continue;
          map.set(label.toUpperCase(), {
            label, value, yearPart: label, formKey, formUrl: FORM_URLS[formKey], source: "legacy-live-options"
          });
        }
      }
    }
  } catch {
    // The static legacy options remain usable if the old options document is absent.
  }

  return Array.from(map.values()).sort((a, b) => a.label.localeCompare(b.label));
}

export function normalizeResultType(value: unknown): "MAIN" | "REVAL" | "SUPPLEMENTARY" | "SPECIAL" {
  const text = String(value || "MAIN").trim().toUpperCase();
  if (text.includes("REVAL")) return "REVAL";
  if (text.includes("SUPP")) return "SUPPLEMENTARY";
  if (text.includes("SPECIAL")) return "SPECIAL";
  return "MAIN";
}
