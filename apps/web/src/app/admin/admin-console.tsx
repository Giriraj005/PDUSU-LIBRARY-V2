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
      if (!user) { window.location.replace("/login"); return; }
      setEmail(user.email || "");
      try {
        const token = await user.getIdToken();
        const response = await fetch("/api/admin/access", { headers: { authorization: "Bearer " + token }, cache: "no-store" });
        if (!response.ok) {
          const result = (await response.json().catch(() => ({}))) as { error?: string };
          throw new Error(result.error || "This account is not authorized for the admin console.");
        }
        if (active) setState("allowed");
      } catch (error) {
        if (active) { setMessage(error instanceof Error ? error.message : "Administrator access could not be verified."); setState("denied"); }
      }
    });
    return () => { active = false; unsubscribe(); };
  }, []);
  async function logout() { await signOut(firebaseAuth()); window.location.assign("/"); }
  if (state === "checking") return <main className="page-shell"><p>Verifying administrator access…</p></main>;
  if (state === "denied") return <main className="page-shell"><a className="back-link" href="/dashboard">← Student dashboard</a><section className="student-welcome"><span className="eyebrow">RESTRICTED AREA</span><h1>Access not permitted.</h1><p>{message}</p><p>Admin access must be assigned through Firebase custom claims or the existing server-side ADMIN_EMAIL setting.</p></section></main>;
  return <main className="page-shell student-page">
    <header className="student-top"><a className="brand" href="/"><span className="brand-mark">P</span><span>PDUSU<span className="brand-light">LIBRARY</span></span></a><button className="button button-quiet" onClick={logout}>Sign out</button></header>
    <section className="student-welcome"><span className="eyebrow">ADMINISTRATOR CONSOLE</span><h1>Platform control.</h1><p>Signed in as {email}. The existing Firebase backend is connected.</p></section>
    <section className="student-links">
      <a href="/admin/library"><span>01 / CATALOGUE</span><h2>Library management</h2><p>Create, edit and archive books, notes and subject packages.</p><b>Manage catalogue ↗</b></a>
      <a href="/admin/library/materials"><span>02 / STUDY MATERIALS</span><h2>Package materials</h2><p>Manage detailed notes, revision notes, papers and package assets.</p><b>Manage materials ↗</b></a>
      <a href="/admin/university"><span>03 / UNIVERSITY</span><h2>Notices & timetable</h2><p>Publish examination notices and timetable entries.</p><b>Manage university content ↗</b></a>
      <a href="/admin/community"><span>04 / MODERATION</span><h2>Community questions</h2><p>Review and publish student questions.</p><b>Moderate questions ↗</b></a>
      <a href="/admin/helpdesk"><span>05 / SUPPORT</span><h2>Helpdesk queue</h2><p>Review private support requests and send responses.</p><b>Open helpdesk ↗</b></a>
      <a href="/admin/result-alerts"><span>06 / RESULT OPERATIONS</span><h2>Result-alert monitoring</h2><p>Monitor queue health, consent-aware notifications and dead letters.</p><b>Open result operations ↗</b></a>
      <a href="/admin/captcha"><span>07 / HUMAN REVIEW</span><h2>CAPTCHA queue</h2><p>Handle official university portal CAPTCHA challenges.</p><b>Open CAPTCHA queue ↗</b></a>
      <a href="/admin/coupons"><span>08 / PROMOTIONS</span><h2>Coupon management</h2><p>Create, edit and deactivate package coupon codes.</p><b>Manage coupons ↗</b></a>
      <a href="/admin/payments"><span>09 / FINANCE</span><h2>Payment ledger</h2><p>Review payment orders, discounts, credits and reservations.</p><b>Review payments ↗</b></a>
      <a href="/admin/refunds"><span>10 / FINANCE</span><h2>Refund review queue</h2><p>Review refund requests and record manual decisions.</p><b>Review refunds ↗</b></a>
    </section>
  </main>;
}
