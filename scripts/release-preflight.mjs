import path from "node:path";
import { fileURLToPath } from "node:url";

const REQUIRED = [
  "NEXT_PUBLIC_APP_URL", "NEXT_PUBLIC_FIREBASE_API_KEY", "NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN",
  "NEXT_PUBLIC_FIREBASE_PROJECT_ID", "NEXT_PUBLIC_FIREBASE_APP_ID", "FIREBASE_PROJECT_ID",
  "YT_PASSWORD_PEPPER", "RAZORPAY_KEY_ID", "RAZORPAY_KEY_SECRET", "RAZORPAY_WEBHOOK_SECRET", "PAYMENT_RECONCILIATION_SECRET",
  "CONTENT_ORIGIN", "CONTENT_SIGNING_SECRET",
  "RESULT_WORKER_URL", "RESULT_WORKER_SECRET", "RESULT_CRON_SECRET", "RESULT_OFFICIAL_HOSTS", "TARGET_RESULT_YEAR"
];

function isHttpsUrl(value) {
  try {
    const url = new URL(String(value || ""));
    return url.protocol === "https:" && !url.username && !url.password && !url.search && !url.hash;
  } catch { return false; }
}

export function inspectEnvironment(env = process.env) {
  const errors = [];
  const warnings = [];
  for (const name of REQUIRED) if (!String(env[name] || "").trim()) errors.push(name);

  if (!String(env.ADMIN_EMAILS || env.ADMIN_EMAIL || "").trim()) errors.push("ADMIN_EMAILS or ADMIN_EMAIL");
  if (!String(env.FIREBASE_SERVICE_ACCOUNT_JSON || "").trim() &&
      (!String(env.FIREBASE_CLIENT_EMAIL || "").trim() || !String(env.FIREBASE_PRIVATE_KEY || "").trim())) {
    errors.push("FIREBASE_SERVICE_ACCOUNT_JSON or FIREBASE_CLIENT_EMAIL + FIREBASE_PRIVATE_KEY");
  }

  for (const name of ["NEXT_PUBLIC_APP_URL", "CONTENT_ORIGIN", "RESULT_WORKER_URL"]) {
    if (String(env[name] || "").trim() && !isHttpsUrl(env[name])) errors.push(name + " must be a valid HTTPS URL without credentials, query or fragment");
  }
  if (env.NEXT_PUBLIC_FIREBASE_PROJECT_ID && env.FIREBASE_PROJECT_ID &&
      env.NEXT_PUBLIC_FIREBASE_PROJECT_ID !== env.FIREBASE_PROJECT_ID) {
    errors.push("NEXT_PUBLIC_FIREBASE_PROJECT_ID must match FIREBASE_PROJECT_ID");
  }
  if (!String(env.CONTENT_ALLOWED_HOSTS || "").trim()) warnings.push("CONTENT_ALLOWED_HOSTS is empty; external PDF hosts remain unavailable until explicitly allowlisted");
  warnings.push("Confirm TARGET_RESULT_YEAR against the official university result portal before enabling scheduled checks");
  if (env.FIREBASE_SERVICE_ACCOUNT_JSON) {
    try {
      const account = JSON.parse(env.FIREBASE_SERVICE_ACCOUNT_JSON);
      if (account.project_id && env.FIREBASE_PROJECT_ID && account.project_id !== env.FIREBASE_PROJECT_ID) {
        errors.push("FIREBASE_SERVICE_ACCOUNT_JSON project_id must match FIREBASE_PROJECT_ID");
      }
      if (!account.client_email || !account.private_key) errors.push("FIREBASE_SERVICE_ACCOUNT_JSON must include client_email and private_key");
    } catch { errors.push("FIREBASE_SERVICE_ACCOUNT_JSON must be valid JSON"); }
  }

  const whatsapp = ["WHATSAPP_ACCESS_TOKEN", "WHATSAPP_PHONE_NUMBER_ID", "WHATSAPP_STUDENT_RESULT_TEMPLATE_NAME", "WHATSAPP_STUDENT_RESULT_TEMPLATE_LANG"];
  if (whatsapp.some((name) => String(env[name] || "").trim()) && whatsapp.some((name) => !String(env[name] || "").trim())) {
    warnings.push("WhatsApp integration is partially configured; complete all WHATSAPP_* values before enabling delivery");
  } else if (!whatsapp.every((name) => String(env[name] || "").trim())) warnings.push("WhatsApp provider is not configured");
  const telegram = ["TELEGRAM_BOT_TOKEN", "TELEGRAM_PUBLIC_CHAT_ID"];
  if (telegram.some((name) => String(env[name] || "").trim()) && telegram.some((name) => !String(env[name] || "").trim())) {
    warnings.push("Telegram integration is partially configured; complete TELEGRAM_BOT_TOKEN and TELEGRAM_PUBLIC_CHAT_ID before enabling delivery");
  } else if (!telegram.every((name) => String(env[name] || "").trim())) warnings.push("Telegram provider is not configured");
  const supabase = ["SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "SUPABASE_PUBLIC_BUCKET"];
  if (supabase.some((name) => String(env[name] || "").trim()) && supabase.some((name) => !String(env[name] || "").trim())) {
    warnings.push("Supabase image storage is partially configured; complete all SUPABASE_* values before enabling uploads");
  }
  return { ok: errors.length === 0, errors, warnings };
}

function main() {
  const result = inspectEnvironment();
  if (process.argv.includes("--json")) process.stdout.write(JSON.stringify(result, null, 2) + "\n");
  else {
    if (result.ok) process.stdout.write("Required release environment names and URL checks passed. No secret values were printed.\n");
    else process.stderr.write("Release preflight failed. Missing or invalid settings: " + result.errors.join(", ") + "\n");
    for (const warning of result.warnings) process.stdout.write("Optional integration: " + warning + "\n");
  }
  if (!result.ok) process.exitCode = 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
