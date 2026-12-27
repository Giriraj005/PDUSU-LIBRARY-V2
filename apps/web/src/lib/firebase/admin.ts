import "server-only";
import { cert, getApps, initializeApp, type App } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";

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
      privateKey: parsed.private_key.replace(/\\n/g, "\n")
    };
  }

  const projectId = process.env.FIREBASE_PROJECT_ID || "giriraj-pareek";
  const clientEmail = process.env.FIREBASE_CLIENT_EMAIL;
  const privateKey = process.env.FIREBASE_PRIVATE_KEY?.replace(/\\n/g, "\n");
  if (projectId !== "giriraj-pareek") throw new Error("V2 must connect to the existing giriraj-pareek Firebase project.");
  if (!clientEmail || !privateKey) {
    throw new Error("Configure FIREBASE_SERVICE_ACCOUNT_JSON or FIREBASE_CLIENT_EMAIL and FIREBASE_PRIVATE_KEY.");
  }
  return { projectId, clientEmail, privateKey };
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
