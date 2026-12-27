import { createDecipheriv } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { cert, initializeApp } from "firebase-admin/app";
import { getFirestore, GeoPoint, Timestamp } from "firebase-admin/firestore";

const MAGIC = Buffer.from("PDUSU-FS-BACKUP-V1\n", "utf8");
function keyFromEnv() {
  const raw = String(process.env.FIRESTORE_BACKUP_ENCRYPTION_KEY || "").trim();
  if (!raw) throw new Error("Set FIRESTORE_BACKUP_ENCRYPTION_KEY to the same private 32-byte hex key used for backup.");
  const key = /^[a-f0-9]{64}$/i.test(raw) ? Buffer.from(raw, "hex") : Buffer.from(raw, "base64");
  if (key.length !== 32) throw new Error("FIRESTORE_BACKUP_ENCRYPTION_KEY must decode to exactly 32 bytes.");
  return key;
}
function connect() {
  const projectId = String(process.env.FIREBASE_PROJECT_ID || "").trim();
  if (!projectId) throw new Error("FIREBASE_PROJECT_ID is required.");
  if (process.env.FIRESTORE_EMULATOR_HOST) {
    const app = initializeApp({ projectId }, "pdusu-firestore-restore");
    return { db: getFirestore(app), projectId };
  }
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  const account = raw ? JSON.parse(raw) : {
    project_id: projectId,
    client_email: process.env.FIREBASE_CLIENT_EMAIL,
    private_key: String(process.env.FIREBASE_PRIVATE_KEY || "").replace(/\\n/g, "\n")
  };
  if (!account.client_email || !account.private_key) throw new Error("Firebase Admin service-account credentials are required.");
  if (account.project_id && account.project_id !== projectId) throw new Error("Service-account project does not match FIREBASE_PROJECT_ID.");
  const app = initializeApp({ credential: cert(account), projectId }, "pdusu-firestore-restore");
  return { db: getFirestore(app), projectId };
}
function decryptBackup(file, key) {
  if (file.length < MAGIC.length + 28 || !file.subarray(0, MAGIC.length).equals(MAGIC)) throw new Error("Not a supported PDUSU encrypted backup.");
  const iv = file.subarray(MAGIC.length, MAGIC.length + 12);
  const tag = file.subarray(MAGIC.length + 12, MAGIC.length + 28);
  const ciphertext = file.subarray(MAGIC.length + 28);
  const decipher = createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(tag);
  return JSON.parse(Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8"));
}
function deserialize(value, db) {
  if (Array.isArray(value)) return value.map((item) => deserialize(item, db));
  if (!value || typeof value !== "object") return value;
  if (value.$type === "timestamp") return new Timestamp(value.seconds, value.nanoseconds);
  if (value.$type === "date") return new Date(value.iso);
  if (value.$type === "geopoint") return new GeoPoint(value.latitude, value.longitude);
  if (value.$type === "documentReference") return db.doc(value.path);
  if (value.$type === "bytes") return Buffer.from(value.base64, "base64");
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, deserialize(item, db)]));
}
function countDocuments(collection) {
  return collection.documents.reduce((sum, doc) => sum + 1 + (doc.subcollections || []).reduce((subSum, sub) => subSum + countDocuments(sub), 0), 0);
}
async function main() {
  const fileArg = process.argv.find((value) => !value.startsWith("--") && value !== process.argv[0] && value !== process.argv[1]);
  if (!fileArg) throw new Error("Usage: npm run restore:firestore -- <backup-file> [--apply --confirm-project=<projectId>]");
  const key = keyFromEnv();
  const { db, projectId } = connect();
  const backup = decryptBackup(await readFile(path.resolve(fileArg)), key);
  if (backup.format !== "pdusu-firestore-backup" || backup.version !== 1 || !Array.isArray(backup.collections)) throw new Error("Backup format is invalid.");
  if (backup.projectId !== projectId) throw new Error("Backup project " + backup.projectId + " does not match configured project " + projectId + ".");
  const documentCount = backup.collections.reduce((sum, collection) => sum + countDocuments(collection), 0);
  const apply = process.argv.includes("--apply");
  const confirmation = process.argv.find((value) => value.startsWith("--confirm-project="))?.slice("--confirm-project=".length);
  if (!apply) {
    process.stdout.write("DRY RUN only. Project: " + projectId + "; documents available: " + documentCount + ". No writes performed.\n");
    process.stdout.write("To apply, rerun with --apply --confirm-project=" + projectId + ". Existing documents are merged; no documents are deleted.\n");
    return;
  }
  if (confirmation !== projectId) throw new Error("Restore requires --confirm-project=" + projectId + " exactly.");
  let batch = db.batch();
  let pending = 0;
  let written = 0;
  async function queue(ref, data) {
    batch.set(ref, deserialize(data, db), { merge: true });
    pending += 1;
    written += 1;
    if (pending >= 400) {
      await batch.commit();
      batch = db.batch();
      pending = 0;
    }
  }
  async function restoreCollection(collection, parentPath = "") {
    const ref = parentPath ? db.doc(parentPath).collection(collection.id) : db.collection(collection.id);
    for (const doc of collection.documents) {
      const docRef = ref.doc(doc.id);
      await queue(docRef, doc.data);
      for (const subcollection of doc.subcollections || []) await restoreCollection(subcollection, docRef.path);
    }
  }
  for (const collection of backup.collections) await restoreCollection(collection);
  if (pending) await batch.commit();
  process.stdout.write("Restore completed for " + written + " documents in project " + projectId + ". No documents were deleted.\n");
}
main().catch((error) => { process.stderr.write((error instanceof Error ? error.message : "Restore failed") + "\n"); process.exitCode = 1; });
