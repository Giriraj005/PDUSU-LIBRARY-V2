"use client";

import { useEffect, useState } from "react";
import { onAuthStateChanged, signOut } from "firebase/auth";
import { firebaseAuth } from "@/lib/firebase/client";

export default function AdminConsole() {
  const [state, setState] = useState<"checking" | "allowed" | "denied">("checking");
  const [email, setEmail] = useState("");
  const [message, setMessage] = useState("");

  useEffect(() => {
    let active = true;
    const unsubscribe = onAuthStateChanged(firebaseAuth(), async (user) => {
      if (!active) return;
      if (!user) {
        window.location.replace("/login");
        return;
      }
      setEmail(user.email || "");
      try {
        const token = await user.getIdToken();
        const response = await fetch("/api/admin/access", {
          headers: { authorization: "Bearer " + token },
          cache: "no-store"
        });
        if (!response.ok) {
          const result = (await response.json().catch(() => ({}))) as { error?: string };
          throw new Error(result.error || "This account is not authorized for the admin console.");
        }
        if (active) setState("allowed");
      } catch (error) {
        if (active) {
          setMessage(error instanceof Error ? error.message : "Administrator access could not be verified.");
          setState("denied");
        }
      }
    });
    return () => { active = false; unsubscribe(); };
  }, []);

  async function logout() {
    await signOut(firebaseAuth());
    window.location.assign("/");
  }

  if (state === "checking") return <main className="page-shell"><p>Verifying administrator access…</p></main>;
  if (state === "denied") {
    return (
      <main className="page-shell">
        <a className="back-link" href="/dashboard">← Student dashboard</a>
        <section className="student-welcome">
          <span className="eyebrow">RESTRICTED AREA</span>
          <h1>Access not permitted.</h1>
          <p>{message}</p>
          <p>Admin access must be assigned through Firebase custom claims or the existing server-side ADMIN_EMAIL setting.</p>
        </section>
      </main>
    );
  }

  return (
    <main className="page-shell student-page">
      <header className="student-top">
        <a className="brand" href="/">
          <span className="brand-mark">P</span>
          <span>PDUSU<span className="brand-light">LIBRARY</span></span>
        </a>
        <button className="button button-quiet" onClick={logout}>Sign out</button>
      </header>
      <section className="student-welcome">
        <span className="eyebrow">ADMINISTRATOR CONSOLE</span>
        <h1>Platform control.</h1>
        <p>Signed in as {email}. The existing Firebase backend is connected.</p>
      </section>
      <section className="student-links">
        <a href="/library">
          <span>01 / CONTENT</span>
          <h2>Library catalogue</h2>
          <p>Review existing Firestore books and study resources.</p>
          <b>View catalogue ↗</b>
        </a>
        <a href="/results">
          <span>02 / RESULT ENGINE</span>
          <h2>Result alerts</h2>
          <p>Continue the existing result-alert service integration.</p>
          <b>Open result alerts ↗</b>
        </a>
        <a href="/admin/result-alerts">
          <span>03 / RESULT OPERATIONS</span>
          <h2>Result-alert monitoring</h2>
          <p>Monitor queue health, consent-aware WhatsApp/Telegram delivery, dead letters and approved result sources.</p>
          <b>Open result operations ↗</b>
        </a>
        <a href="/admin/captcha">
          <span>03 / HUMAN REVIEW</span>
          <h2>CAPTCHA queue</h2>
          <p>Handle official university portal CAPTCHA challenges.</p>
          <b>Open CAPTCHA queue ↗</b>
        </a>
        <a href="/admin/library">
          <span>04 / CATALOGUE</span>
          <h2>Library management</h2>
          <p>Create, edit and archive books, notes and subject packages.</p>
          <b>Manage catalogue ↗</b>
        </a>
        <a href="/admin/library/materials">
          <span>05 / STUDY MATERIALS</span>
          <h2>Package materials</h2>
          <p>Manage detailed notes, revision notes, papers and package assets.</p>
          <b>Manage package materials ↗</b>
        </a>
        <a href="/admin/coupons">
          <span>06 / PROMOTIONS</span>
          <h2>Coupon management</h2>
          <p>Create, edit and deactivate package coupon codes.</p>
          <b>Manage coupons ↗</b>
        </a>
        <a href="/admin/payments">
          <span>07 / FINANCE</span>
          <h2>Payment ledger</h2>
          <p>Review payment orders, discounts, credits and outstanding reservations.</p>
          <b>Review payments ↗</b>
        </a>
        <a href="/admin/refunds">
          <span>08 / FINANCE</span>
          <h2>Refund review queue</h2>
          <p>Review student refund requests and record manual decisions. No automatic refunds or access changes.</p>
          <b>Review refund requests ↗</b>
        </a>
      </section>
    </main>
  );
}
