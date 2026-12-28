"use client";

import { useState, type FormEvent } from "react";
import {
  createUserWithEmailAndPassword,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signOut,
  updateProfile
} from "firebase/auth";
import { firebaseAuth } from "@/lib/firebase/client";

type Mode = "signin" | "signup";

export default function LoginForm() {
  const [mode, setMode] = useState<Mode>("signin");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  async function bootstrapNewProfile(user: { getIdToken: () => Promise<string> }) {
    const idToken = await user.getIdToken();
    const response = await fetch("/api/profile/bootstrap", {
      method: "POST",
      headers: { authorization: "Bearer " + idToken, "content-type": "application/json" },
      body: JSON.stringify({ displayName: name.trim() })
    });
    if (!response.ok) {
      const result = (await response.json().catch(() => ({}))) as { error?: string };
      throw new Error(result.error || "Account created, but profile setup did not finish. Please sign in again.");
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setMessage("");
    try {
      const auth = firebaseAuth();
      if (mode === "signup") {
        const credential = await createUserWithEmailAndPassword(auth, email.trim(), password);
        if (name.trim()) await updateProfile(credential.user, { displayName: name.trim() });
        await bootstrapNewProfile(credential.user);
        window.location.replace("/dashboard");
        return;
      }

      // Only the configured administrator account needs the extra server-side
      // role check. Regular student sign-in stays on the fast path.
      const credential = await signInWithEmailAndPassword(auth, email.trim(), password);
      if ((credential.user.email || "").toLowerCase() === "admin@pdsu.ac.in") {
        const token = await credential.user.getIdToken();
        const response = await fetch("/api/admin/access", {
          headers: { authorization: "Bearer " + token },
          cache: "no-store"
        });

        if (response.ok) {
          window.location.replace("/admin");
          return;
        }

        const result = (await response.json().catch(() => ({}))) as { error?: string };
        if (response.status === 403 && !credential.user.emailVerified) {
          try {
            await sendEmailVerification(credential.user);
            setMessage(
              "A new Firebase verification email has been sent to " +
              credential.user.email +
              ". Open that email and tap Verify, then sign in again."
            );
          } catch (verificationError) {
            const code = verificationError && typeof verificationError === "object" && "code" in verificationError
              ? String(verificationError.code)
              : "";
            setMessage(
              "Firebase says this admin email is not verified, but it could not send a verification email" +
              (code ? " (" + code + ")" : "") +
              ". Check Firebase Authentication email templates and authorized domains, then try signing in again."
            );
          }
        } else if (response.status === 403) {
          setMessage(
            "Your account signed in, but the server did not grant administrator access. " +
            (result.error || "Check the server-side admin authorization settings.")
          );
        } else if (response.status === 401) {
          setMessage(result.error || "The server could not verify your sign-in. Please sign in again.");
        } else {
          setMessage(result.error || "Administrator access could not be checked. Please try again.");
        }
        await signOut(auth).catch(() => undefined);
        return;
      }
      window.location.replace("/dashboard");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Unable to continue. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  async function resetPassword() {
    if (!email.trim()) {
      setMessage("Enter your email address first.");
      return;
    }
    setBusy(true);
    setMessage("");
    try {
      await sendPasswordResetEmail(firebaseAuth(), email.trim());
      setMessage("Password reset email sent. Check your inbox.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not send the reset email.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="auth-card">
      <div className="auth-tabs" role="tablist" aria-label="Account access">
        <button type="button" className={mode === "signin" ? "active" : ""} onClick={() => setMode("signin")}>Sign in</button>
        <button type="button" className={mode === "signup" ? "active" : ""} onClick={() => setMode("signup")}>Create account</button>
      </div>
      <form onSubmit={submit}>
        {mode === "signup" && (
          <label>Full name
            <input autoComplete="name" value={name} onChange={(event) => setName(event.target.value)} maxLength={80} required />
          </label>
        )}
        <label>Email address
          <input type="email" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} required />
        </label>
        <label>Password
          <input type="password" autoComplete={mode === "signin" ? "current-password" : "new-password"} value={password} onChange={(event) => setPassword(event.target.value)} minLength={6} required />
        </label>
        <button className="button button-primary full-width" type="submit" disabled={busy}>
          {busy ? "Signing you in…" : mode === "signin" ? "Sign in securely" : "Create student account"}
        </button>
      </form>
      {mode === "signin" && <button className="text-button" type="button" onClick={resetPassword} disabled={busy}>Forgot password?</button>}
      {message && <p className="form-message" role="status">{message}</p>}
      <p className="fine-print">Your existing PDUSU account is retained. Sign-in does not create a new account.</p>
    </section>
  );
}
