"use client";

import { useEffect, useState } from "react";
import { onAuthStateChanged, signOut } from "firebase/auth";
import { firebaseAuth } from "@/lib/firebase/client";

const sections = [
  { number: "01", group: "ACADEMIC CONTENT", title: "Library catalogue", detail: "Create and update books, notes and subject packages.", href: "/admin/library", action: "Manage catalogue", icon: "▤" },
  { number: "02", group: "ACADEMIC CONTENT", title: "Package materials", detail: "Manage notes, revision material, papers and package files.", href: "/admin/library/materials", action: "Manage materials", icon: "▧" },
  { number: "03", group: "UNIVERSITY", title: "Notices & timetable", detail: "Publish examination notices and official schedules.", href: "/admin/university", action: "Manage updates", icon: "▦" },
  { number: "04", group: "COMMUNITY", title: "Question moderation", detail: "Review student questions and replies before publishing.", href: "/admin/community", action: "Review submissions", icon: "◎" },
  { number: "05", group: "STUDENT SUPPORT", title: "Helpdesk queue", detail: "Respond to private student support requests.", href: "/admin/helpdesk", action: "Open helpdesk", icon: "✉" },
  { number: "06", group: "RESULT OPERATIONS", title: "Result alerts", detail: "Monitor result processing and notification operations.", href: "/admin/result-alerts", action: "View operations", icon: "◷" },
  { number: "07", group: "RESULT OPERATIONS", title: "CAPTCHA review", detail: "Handle official university portal CAPTCHA challenges.", href: "/admin/captcha", action: "Review queue", icon: "⌁" },
  { number: "08", group: "COMMERCE", title: "Coupons", detail: "Create, edit and deactivate package discount codes.", href: "/admin/coupons", action: "Manage coupons", icon: "%" },
  { number: "09", group: "COMMERCE", title: "Payment ledger", detail: "Review payment orders, discounts and fulfillment status.", href: "/admin/payments", action: "Review payments", icon: "₹" },
  { number: "10", group: "COMMERCE", title: "Refund review", detail: "Review refund requests and record manual decisions.", href: "/admin/refunds", action: "Review refunds", icon: "↩" }
];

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
        const response = await fetch("/api/admin/access", {
          headers: { authorization: "Bearer " + token }, cache: "no-store"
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

  if (state === "checking") return <main className="admin-loading"><div className="admin-loading-mark">P</div><p>Verifying secure administrator access…</p></main>;
  if (state === "denied") return (
    <main className="page-shell admin-denied">
      <a className="back-link" href="/dashboard">← Student dashboard</a>
      <section className="admin-denied-card">
        <span className="admin-kicker">SECURITY CHECK</span>
        <h1>Administrator access is not enabled for this account.</h1>
        <p>{message}</p>
        <p className="admin-help">Access is granted only by an existing Firebase administrator claim or the server-side ADMIN_EMAIL / ADMIN_EMAILS allowlist. Student profile fields cannot grant admin privileges.</p>
        <a className="button button-primary" href="/dashboard">Return to dashboard</a>
      </section>
    </main>
  );

  return (
    <main className="admin-shell">
      <aside className="admin-sidebar">
        <a className="admin-brand" href="/"><span className="admin-brand-mark">P</span><span>PDUSU<span>LIBRARY</span></span></a>
        <div className="admin-side-label">WORKSPACE</div>
        <a className="admin-side-link active" href="/admin"><span>⌂</span> Overview</a>
        <a className="admin-side-link" href="/dashboard"><span>◉</span> Student view</a>
        <div className="admin-side-label">MANAGEMENT</div>
        {sections.map((item) => <a className="admin-side-link" href={item.href} key={item.number}><span>{item.icon}</span>{item.title}</a>)}
        <div className="admin-sidebar-bottom"><span className="admin-online-dot" /> Secure admin session</div>
      </aside>
      <section className="admin-main">
        <header className="admin-topbar">
          <div><span className="admin-kicker">PDUSU LIBRARY / CONTROL CENTER</span><div className="admin-breadcrumb">Administrator workspace</div></div>
          <div className="admin-user"><span className="admin-user-avatar">{email.slice(0, 1).toUpperCase() || "A"}</span><span className="admin-user-email">{email}</span><button className="button button-quiet" onClick={logout}>Sign out</button></div>
        </header>
        <div className="admin-content">
          <section className="admin-hero">
            <div><span className="admin-kicker">ADMINISTRATOR OVERVIEW</span><h1>Good to see you.</h1><p>Manage your university learning platform from one workspace.</p></div>
            <div className="admin-hero-stamp"><span>PDUSU</span><strong>CONTROL<br/>CENTER</strong><small>SECURE ACCESS</small></div>
          </section>
          <div className="admin-section-heading"><div><span className="admin-kicker">PLATFORM TOOLS</span><h2>Management workspace</h2></div><span className="admin-tool-count">{sections.length} modules</span></div>
          <div className="admin-module-grid">
            {sections.map((item) => (
              <a className="admin-module-card" href={item.href} key={item.number}>
                <div className="admin-module-top"><span className="admin-module-icon">{item.icon}</span><span className="admin-module-number">{item.number}</span></div>
                <span className="admin-module-group">{item.group}</span><h3>{item.title}</h3><p>{item.detail}</p>
                <span className="admin-module-action">{item.action}<b>↗</b></span>
              </a>
            ))}
          </div>
          <footer className="admin-footer"><span>PDUSU-LIBRARY · ADMINISTRATOR WORKSPACE</span><span>Existing account · Server-verified access</span></footer>
        </div>
      </section>
    </main>
  );
}
