import { getApp, getApps, initializeApp, type FirebaseApp } from "firebase/app";
import { getAuth, type Auth } from "firebase/auth";
import { getFirestore, type Firestore } from "firebase/firestore";

function getConfig() {
  const projectId = process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || "giriraj-pareek";
  if (projectId !== "giriraj-pareek") throw new Error("V2 must connect to the existing giriraj-pareek Firebase project.");
  const config = {
    apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY || "AIzaSyBHFVlEkyAFLuMuYsbdBuHpr0OjyWmVQK4",
    authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN || "giriraj-pareek.firebaseapp.com",
    projectId,
    appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID || "1:364401883193:web:4c8f03ca3e5ceb31c235e8",
    messagingSenderId: "364401883193"
  };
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
