export const RESULT_FORM_URLS: Record<string, string> = {
  UG_NEP: "https://result26.shekhauniexam.in/NEP_RESULT.aspx",
  PG_NEP: "https://result26.shekhauniexam.in/PG_NEP_RESULT.aspx",
  UG_ANNUAL: "https://result26.shekhauniexam.in/UGResult.aspx",
  PG_ANNUAL: "https://result26.shekhauniexam.in/PG_Result.aspx",
  UGBED: "https://result26.shekhauniexam.in/ugbedresult.aspx",
  MA_CREDIT: "https://result26.shekhauniexam.in/MASemesterResult_credit.aspx"
};

export function guessResultFormKey(yearPart: string): string {
  const value = yearPart.trim().toUpperCase();
  if (value.includes("PART") && /^(B\.A|B\.SC|B\.COM|B\.B\.A|B\.C\.A)/.test(value)) return "UG_ANNUAL";
  if (value.includes("FINAL") || value.includes("PREVIOUS")) return "PG_ANNUAL";
  if (value.includes("CREDIT")) return "MA_CREDIT";
  if (value.includes("B.ED") || value.includes("M.ED")) return "UGBED";
  if (/^(M\.|MA |M\.A|M\.SC|M\.COM|M\.C\.A|M\.B\.A|L\.L\.M)/.test(value)) return "PG_NEP";
  return "UG_NEP";
}

export function resultWorkerUrl(path: string): string {
  const raw = process.env.RESULT_WORKER_URL || process.env.WORKER_URL || "";
  const parsed = new URL(raw);
  if (parsed.protocol !== "https:") throw new Error("Result worker URL must use HTTPS.");
  parsed.pathname = (parsed.pathname.endsWith("/fetch-result") ? parsed.pathname.slice(0, -"/fetch-result".length) : parsed.pathname).replace(/\/+$/, "");
  parsed.pathname += "/" + path.replace(/^\/+/, "");
  return parsed.toString();
}

export async function callResultWorker(path: string, payload: Record<string, unknown>) {
  const secret = process.env.RESULT_WORKER_SECRET || process.env.WORKER_SECRET || "";
  if (!secret) throw new Error("Result worker secret is not configured.");
  const response = await fetch(resultWorkerUrl(path), {
    method: "POST",
    headers: { "content-type": "application/json", "x-worker-secret": secret },
    body: JSON.stringify(payload),
    cache: "no-store",
    signal: AbortSignal.timeout(90000)
  });
  const data = await response.json().catch(() => null) as Record<string, unknown> | null;
  if (!response.ok || !data) throw new Error(String(data?.error || "Result worker request failed."));
  return data;
}
