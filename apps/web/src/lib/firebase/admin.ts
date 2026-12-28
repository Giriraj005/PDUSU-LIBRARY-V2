import "server-only";
import { createPrivateKey } from "node:crypto";
import { cert, getApps, initializeApp, type App } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";

function normalizePrivateKey(value: string): string {
  let key = value.trim();
  if (
    (key.startsWith('"') && key.endsWith('"')) ||
    (key.startsWith("'") && key.endsWith("'"))
  ) {
    key = key.slice(1, -1).trim();
  }
  key = key
    .replace(/\\r\\n/g, "\n")
    .replace(/\\n/g, "\n")
    .replace(/\\r/g, "\n")
    .replace(/\r\n/g, "\n")
    .trim();

  if (!key.startsWith("-----BEGIN PRIVATE KEY-----") || !key.includes("-----END PRIVATE KEY-----")) {
    throw new Error("FIREBASE_PRIVATE_KEY must be the complete PEM private_key value from the Firebase service-account JSON file.");
  }

  try {
    createPrivateKey({ key, format: "pem" });
  } catch {
    throw new Error("FIREBASE_PRIVATE_KEY could not be parsed. Replace it with the complete private_key value from a newly generated service-account JSON file, without JSON quotation marks.");
  }
  return key;
}

function serviceAccount() {
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  if (raw) {
    const parsed = JSON.parse(raw) as {
      project_id?: string;
      client_email?: string;
      private_key?: string;
    };
    if (parsed.project_id !== "giriraj-pareek" || !parsed.client_email || !parsed.private_key) {
      throw new Error("FIREBASE_SERVICE_ACCOUNT_JSON must contain valid credentials for the existing giriraj-pareek project.");
    }
    return {
      projectId: parsed.project_id,
      clientEmail: parsed.client_email,
      privateKey: normalizePrivateKey(parsed.private_key)
    };
  }

  const projectId = process.env.FIREBASE_PROJECT_ID || "giriraj-pareek";
  const clientEmail = process.env.FIREBASE_CLIENT_EMAIL;
  const rawPrivateKey = process.env.FIREBASE_PRIVATE_KEY;
  if (projectId !== "giriraj-pareek") throw new Error("V2 must connect to the existing giriraj-pareek project.");
  if (!clientEmail || !rawPrivateKey) {
    throw new Error("Configure FIREBASE_SERVICE_ACCOUNT_JSON or FIREBASE_CLIENT_EMAIL and FIREBASE_PRIVATE_KEY.");
  }
  return { projectId, clientEmail, privateKey: normalizePrivateKey(rawPrivateKey) };
}

let app: App | undefined;
export function firebaseAdminApp(): App {
  if (app) return app;
  const existing = getApps().find((item) => item.name === "pdusu-library-v2-admin");
  if (existing) {
    app = existing;
    return app;
  }
  app = initializeApp({ credential: cert(serviceAccount()) }, "pdusu-library-v2-admin");
  return app;
}

export function adminAuth() {
  return getAuth(firebaseAdminApp());
}

export function adminDb() {
  return getFirestore(firebaseAdminApp());
}
