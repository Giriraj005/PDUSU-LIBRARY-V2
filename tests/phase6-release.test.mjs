import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { inspectEnvironment } from "../scripts/release-preflight.mjs";

async function source(path) { return readFile(new URL("../" + path, import.meta.url), "utf8"); }

test("Firestore backup encrypts all data and writes owner-only local files", async () => {
  const backup = await source("scripts/firestore-backup.mjs");
  const ignore = await source(".gitignore");
  const env = await source(".env.example");
  assert.match(backup, /aes-256-gcm/);
  assert.match(backup, /randomBytes\(12\)/);
  assert.match(backup, /mode: 0o600/);
  assert.match(backup, /flag: "wx"/);
  assert.match(backup, /FIRESTORE_BACKUP_ENCRYPTION_KEY/);
  assert.match(ignore, /backups\//);
  assert.match(ignore, /\*\.json\.enc/);
  assert.match(env, /FIRESTORE_BACKUP_ENCRYPTION_KEY=/);
});

test("Firestore restore is dry-run by default and requires explicit project confirmation", async () => {
  const restore = await source("scripts/firestore-restore.mjs");
  assert.match(restore, /process\.argv\.includes\("--apply"\)/);
  assert.match(restore, /--confirm-project=/);
  assert.match(restore, /confirmation !== projectId/);
  assert.match(restore, /merge: true/);
  assert.match(restore, /No documents were deleted/);
  assert.doesNotMatch(restore, /\.delete\(/);
});

test("Phase 6 release checklist separates preparation from production approval", async () => {
  const checklist = await source("docs/v2/RELEASE-CHECKLIST.md");
  assert.match(checklist, /RESULT_WORKER_SECRET/);
  assert.match(checklist, /PAYMENT_RECONCILIATION_SECRET/);
  assert.match(checklist, /PDUSU_APP_URL/);
  assert.match(checklist, /backup and restore/);
  assert.match(checklist, /explicit approval/);
  assert.match(checklist, /No production environment variables were read or changed/);
});

test("backup and restore scripts pass Node syntax validation", () => {
  for (const file of ["firestore-backup.mjs", "firestore-restore.mjs"]) {
    execFileSync(process.execPath, ["--check", fileURLToPath(new URL("../scripts/" + file, import.meta.url))]);
  }
});

test("backup and restore integration test is wired into Firestore Emulator CI", async () => {
  const integration = await source("tests/phase6-backup-emulator.test.mjs");
  const workflow = await source(".github/workflows/ci.yml");
  const pkg = JSON.parse(await source("package.json"));
  assert.match(integration, /skip: !emulatorHost/);
  assert.match(integration, /--confirm-project=/);
  assert.match(workflow, /npm run test:rules && npm run test:backup/);
  assert.equal(pkg.scripts["test:backup"], "node --test tests/phase6-backup-emulator.test.mjs");
});

test("release preflight validates names and URLs without revealing secret values", () => {
  const env = {
    NEXT_PUBLIC_APP_URL: "https://app.example.com",
    NEXT_PUBLIC_FIREBASE_API_KEY: "public-test-key",
    NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN: "demo.firebaseapp.com",
    NEXT_PUBLIC_FIREBASE_PROJECT_ID: "demo-project",
    NEXT_PUBLIC_FIREBASE_APP_ID: "1:123:web:demo",
    FIREBASE_PROJECT_ID: "demo-project",
    YT_PASSWORD_PEPPER: "test-pepper",
    FIREBASE_SERVICE_ACCOUNT_JSON: JSON.stringify({ project_id: "demo-project", client_email: "test@example.com", private_key: "never-print-this-private-key" }),
    ADMIN_EMAILS: "admin@example.com",
    RAZORPAY_KEY_ID: "rzp_test_demo",
    RAZORPAY_KEY_SECRET: "test-razorpay-secret",
    RAZORPAY_WEBHOOK_SECRET: "test-webhook-secret",
    PAYMENT_RECONCILIATION_SECRET: "test-reconcile-secret",
    CONTENT_ORIGIN: "https://content.example.com",
    CONTENT_SIGNING_SECRET: "test-content-secret",
    CONTENT_ALLOWED_HOSTS: "content.example.com",
    RESULT_WORKER_URL: "https://worker.example.com",
    RESULT_WORKER_SECRET: "test-worker-secret",
    RESULT_CRON_SECRET: "test-cron-secret",
    RESULT_OFFICIAL_HOSTS: "shekhauniexam.in",
    TARGET_RESULT_YEAR: "2026-27"
  };
  const result = inspectEnvironment(env);
  assert.equal(result.ok, true);
  assert.ok(result.warnings.some((warning) => warning.includes("WhatsApp")));
  assert.ok(result.warnings.some((warning) => warning.includes("Telegram")));
  assert.equal(JSON.stringify(result).includes("test-worker-secret"), false);
  assert.equal(JSON.stringify(result).includes("never-print-this-private-key"), false);
  const invalid = inspectEnvironment({ ...env, NEXT_PUBLIC_APP_URL: "http://app.example.com", FIREBASE_PROJECT_ID: "wrong-project" });
  assert.equal(invalid.ok, false);
  assert.ok(invalid.errors.some((error) => error.includes("NEXT_PUBLIC_APP_URL")));
  assert.ok(invalid.errors.some((error) => error.includes("must match")));
});
