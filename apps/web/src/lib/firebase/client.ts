import { getApp, getApps, initializeApp, type FirebaseApp } from "firebase/app";
import { getAuth, type Auth } from "firebase/auth";
import { getFirestore, type Firestore } from "firebase/firestore";

function getConfig() {
  const config = {
    apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY || "AIzaSyBHFVlEkyAFLuMuYsbdBuHpr0OjyWmVQK4",
    authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
    projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || "giriraj-pareek",
    appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID || "1:364401883193:web:4c8f03ca3e5ceb31c235e8",
    messagingSenderId: "364401883193"
  };
  const missing = Object.entries(config)
    .filter(([key, value]) => key !== "projectId" && key !== "messagingSenderId" && !value)
    .map(([key]) => key);
  if (missing.length) {
    throw new Error("Missing Firebase client configuration: " + missing.join(", "));
  }
  return config;
}

let app: FirebaseApp | undefined;
export function firebaseApp(): FirebaseApp {
  if (app) return app;
  const config = getConfig();
  app = getApps().length ? getApp() : initializeApp(config);
  return app;
}

export function firebaseAuth(): Auth {
  return getAuth(firebaseApp());
}

export function firestoreDb(): Firestore {
  return getFirestore(firebaseApp());
}
