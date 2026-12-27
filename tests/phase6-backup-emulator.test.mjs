import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { initializeApp, deleteApp } from "firebase-admin/app";
import { getFirestore, Timestamp } from "firebase-admin/firestore";
import { randomUUID } from "node:crypto";

const emulatorHost = process.env.FIRESTORE_EMULATOR_HOST;
test("encrypted Firestore backup and merge restore round-trip root and nested documents", { skip: !emulatorHost }, async () => {
  const projectId = "demo-pdusu-library-v2";
  const key = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
  const app = initializeApp({ projectId }, "phase6-backup-test-" + randomUUID());
  const db = getFirestore(app);
  const collectionName = "backupRestoreSmoke";
  const docId = "run-" + randomUUID();
  const ref = db.collection(collectionName).doc(docId);
  const tempDir = await mkdtemp(path.join(os.tmpdir(), "pdusu-firestore-backup-"));
  const backupPath = path.join(tempDir, "smoke.json.enc");
  const backupScript = fileURLToPath(new URL("../scripts/firestore-backup.mjs", import.meta.url));
  const restoreScript = fileURLToPath(new URL("../scripts/firestore-restore.mjs", import.meta.url));
  const env = { ...process.env, FIREBASE_PROJECT_ID: projectId, FIRESTORE_BACKUP_ENCRYPTION_KEY: key };
  try {
    await ref.set({ title: "before restore", count: 7, createdAt: Timestamp.fromDate(new Date("2026-01-02T03:04:05.000Z")) });
    await ref.collection("nestedItems").doc("child").set({ message: "nested backup data", active: true });
    execFileSync(process.execPath, [backupScript, "--output=" + backupPath], { env, stdio: "pipe" });

    await ref.delete();
    await ref.collection("nestedItems").doc("child").delete();

    const dryRun = execFileSync(process.execPath, [restoreScript, backupPath], { env, encoding: "utf8" });
    assert.match(dryRun, /DRY RUN only/);
    assert.equal((await ref.get()).exists, false, "dry-run must not write data");

    execFileSync(process.execPath, [restoreScript, backupPath, "--apply", "--confirm-project=" + projectId], { env, stdio: "pipe" });
    const restored = await ref.get();
    assert.equal(restored.data()?.title, "before restore");
    assert.equal(restored.data()?.count, 7);
    assert.equal(restored.data()?.createdAt?.toDate().toISOString(), "2026-01-02T03:04:05.000Z");
    const nested = await ref.collection("nestedItems").doc("child").get();
    assert.equal(nested.data()?.message, "nested backup data");
  } finally {
    await ref.collection("nestedItems").doc("child").delete().catch(() => {});
    await ref.delete().catch(() => {});
    await rm(tempDir, { recursive: true, force: true });
    await deleteApp(app);
  }
});
