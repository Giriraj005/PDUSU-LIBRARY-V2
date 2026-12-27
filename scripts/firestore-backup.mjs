import { createCipheriv, randomBytes } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { cert, initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";

function keyFromEnv() {
  const raw = String(process.env.FIRESTORE_BACKUP_ENCRYPTION_KEY || "").trim();
  if (!raw) throw new Error("Set FIRESTORE_BACKUP_ENCRYPTION_KEY to a private 32-byte hex key.");
  const key = /^[a-f0-9]{64}$/i.test(raw) ? Buffer.from(raw, "hex") : Buffer.from(raw, "base64");
  if (key.length !== 32) throw new Error("FIRESTORE_BACKUP_ENCRYPTION_KEY must decode to exactly 32 bytes.");
  return key;
}
function connect() {
  const projectId = String(process.env.FIREBASE_PROJECT_ID || "").trim();
  if (!projectId) throw new Error("FIREBASE_PROJECT_ID is required.");
  if (process.env.FIRESTORE_EMULATOR_HOST) {
    const app = initializeApp({ projectId }, "pdusu-firestore-backup");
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
  const app = initializeApp({ credential: cert(account), projectId }, "pdusu-firestore-backup");
  return { db: getFirestore(app), projectId };
}
function serialize(value) {
  if (value === null || value === undefined) return value ?? null;
  if (value instanceof Date) return { $type: "date", iso: value.toISOString() };
  if (value && typeof value.toDate === "function" && Number.isInteger(value.seconds) && Number.isInteger(value.nanoseconds)) {
    return { $type: "timestamp", seconds: value.seconds, nanoseconds: value.nanoseconds };
  }
  if (value && value.constructor?.name === "GeoPoint") return { $type: "geopoint", latitude: value.latitude, longitude: value.longitude };
  if (value && typeof value.path === "string" && value.constructor?.name.includes("DocumentReference")) return { $type: "documentReference", path: value.path };
  if (Buffer.isBuffer(value) || value instanceof Uint8Array) return { $type: "bytes", base64: Buffer.from(value).toString("base64") };
  if (value && value.constructor?.name === "Bytes" && typeof value.toUint8Array === "function") return { $type: "bytes", base64: Buffer.from(value.toUint8Array()).toString("base64") };
  if (Array.isArray(value)) return value.map(serialize);
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, serialize(item)]));
  return value;
}
async function exportCollection(collectionRef) {
  const snapshot = await collectionRef.get();
  const documents = [];
  for (const doc of snapshot.docs) {
    const nested = await doc.ref.listCollections();
    const subcollections = [];
    for (const subcollection of nested) subcollections.push(await exportCollection(subcollection));
    documents.push({ id: doc.id, data: serialize(doc.data()), subcollections });
  }
  return { id: collectionRef.id, documents };
}
function parseOutputArg() {
  const arg = process.argv.find((value) => value.startsWith("--output="));
  return arg ? arg.slice("--output=".length) : "";
}
async function main() {
  const key = keyFromEnv();
  const { db, projectId } = connect();
  const collections = await db.listCollections();
  const exported = [];
  for (const collection of collections) exported.push(await exportCollection(collection));
  const payload = { format: "pdusu-firestore-backup", version: 1, projectId, createdAt: new Date().toISOString(), collections: exported };
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([cipher.update(JSON.stringify(payload), "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  const magic = Buffer.from("PDUSU-FS-BACKUP-V1\n", "utf8");
  const output = path.resolve(parseOutputArg() || path.join("backups", "firestore-" + projectId + "-" + new Date().toISOString().replace(/[:.]/g, "-") + ".json.enc"));
  await mkdir(path.dirname(output), { recursive: true });
  await writeFile(output, Buffer.concat([magic, iv, tag, encrypted]), { mode: 0o600, flag: "wx" });
  let documentCount = 0;
  const count = (collection) => { documentCount += collection.documents.length; for (const doc of collection.documents) for (const sub of doc.subcollections || []) count(sub); };
  for (const collection of exported) count(collection);
  process.stdout.write("Encrypted Firestore backup created. Project: " + projectId + "; documents: " + documentCount + "; file: " + output + "\n");
}
main().catch((error) => { process.stderr.write((error instanceof Error ? error.message : "Backup failed") + "\n"); process.exitCode = 1; });
