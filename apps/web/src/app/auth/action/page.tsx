"use client";

import { useEffect, useState } from "react";
import { applyActionCode } from "firebase/auth";
import { firebaseAuth } from "@/lib/firebase/client";

export default function EmailActionPage() {
  const [mode, setMode] = useState("");
  const [code, setCode] = useState("");
  const [message, setMessage] = useState("Checking the verification link…");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    setMode(params.get("mode") || "");
    setCode(params.get("oobCode") || "");
    if (params.get("mode") !== "verifyEmail" || !params.get("oobCode")) {
      setMessage("This verification link is incomplete or invalid. Return to the app and request a new verification email.");
    } else {
      setMessage("Tap the button below to verify your email address.");
    }
  }, []);

  async function verifyEmail() {
    if (!code || mode !== "verifyEmail" || busy) return;
    setBusy(true);
    setMessage("Verifying your email address…");
    try {
      await applyActionCode(firebaseAuth(), code);
      setCode("");
      setMessage("Your email address is verified. You can now return to PDUSU Library and sign in again.");
    } catch {
      setMessage("This verification link has expired or has already been used. Return to PDUSU Library and sign in to request a fresh verification email.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main style={{ minHeight: "100vh", display: "grid", placeItems: "center", padding: 24, background: "#f4f7f5" }}>
      <section style={{ width: "100%", maxWidth: 440, background: "#fff", borderRadius: 18, padding: 28, boxShadow: "0 8px 32px rgba(0,0,0,.08)", textAlign: "center" }}>
        <h1 style={{ fontSize: 25, fontWeight: 700, marginBottom: 12, color: "#145b40" }}>PDUSU Library</h1>
        <h2 style={{ fontSize: 19, fontWeight: 600, marginBottom: 12 }}>Email verification</h2>
        <p style={{ lineHeight: 1.6, marginBottom: 22 }}>{message}</p>
        {mode === "verifyEmail" && code && (
          <button type="button" onClick={verifyEmail} disabled={busy} style={{ width: "100%", border: 0, borderRadius: 10, padding: "13px 18px", background: "#176b4a", color: "#fff", fontWeight: 600, opacity: busy ? .65 : 1 }}>
            {busy ? "Verifying…" : "Verify email address"}
          </button>
        )}
        <a href="/login" style={{ display: "inline-block", marginTop: 20, color: "#176b4a", textDecoration: "underline" }}>Return to sign in</a>
      </section>
    </main>
  );
}
