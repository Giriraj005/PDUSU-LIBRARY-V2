"use client";

import { useEffect, useState } from "react";
import { onAuthStateChanged, type User } from "firebase/auth";
import { firebaseAuth } from "@/lib/firebase/client";

type Ticket = { id: string; title: string; message: string; category: string; status: string; adminReply: string; createdAt: string | null };

export default function HelpdeskPage() {
  const [user, setUser] = useState<User | null>(null);
  const [items, setItems] = useState<Ticket[]>([]);
  const [title, setTitle] = useState("");
  const [messageText, setMessageText] = useState("");
  const [category, setCategory] = useState("General");
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  async function load(current: User) {
    const token = await current.getIdToken();
    const response = await fetch("/api/helpdesk/tickets", { headers: { authorization: "Bearer " + token }, cache: "no-store" });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || "Support requests could not be loaded.");
    setItems(Array.isArray(data.items) ? data.items : []);
  }
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(firebaseAuth(), (current) => {
      setUser(current);
      if (current) load(current).catch((reason) => setError(reason instanceof Error ? reason.message : "Unable to load support requests.")).finally(() => setLoading(false));
      else setLoading(false);
    });
    return () => unsubscribe();
  }, []);
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!user) { setError("Sign in to contact support."); return; }
    setBusy(true); setError(""); setNotice("");
    try {
      const token = await user.getIdToken();
      const response = await fetch("/api/helpdesk/tickets", { method: "POST", headers: { authorization: "Bearer " + token, "content-type": "application/json" }, body: JSON.stringify({ title, message: messageText, category }) });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "Support request could not be submitted.");
      setTitle(""); setMessageText(""); setNotice("Your support request has been submitted.");
      await load(user);
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Support request could not be submitted."); }
    finally { setBusy(false); }
  }
  return <main className="page-shell student-page">
    <header className="student-top"><a className="brand" href="/"><span className="brand-mark">P</span><span>PDUSU<span className="brand-light">LIBRARY</span></span></a><a className="back-link" href="/dashboard">Student dashboard</a></header>
    <section className="student-welcome"><span className="eyebrow">STUDENT SUPPORT</span><h1>How can we help?</h1><p>Send a private support request and track the response from the team.</p></section>
    {!user && <p className="empty-state">Please <a href="/login">sign in</a> to submit or view your support requests.</p>}
    {user && <section className="support-compose"><h2>New support request</h2><form onSubmit={submit}><label>Topic<input value={title} onChange={(e) => setTitle(e.target.value)} required minLength={4} maxLength={160} placeholder="Briefly describe the issue" /></label><label>Category<select value={category} onChange={(e) => setCategory(e.target.value)}><option>General</option><option>Account & login</option><option>Library access</option><option>Payment & purchase</option><option>Result alerts</option><option>Other</option></select></label><label>Message<textarea value={messageText} onChange={(e) => setMessageText(e.target.value)} required minLength={10} maxLength={3000} rows={5} placeholder="Explain what happened and what help you need…" /></label><button className="button button-primary" disabled={busy}>{busy ? "Submitting…" : "Submit support request"}</button></form></section>}
    {notice && <p className="form-message" role="status">{notice}</p>}{error && <p className="form-message" role="alert">{error}</p>}
    <section className="support-list"><h2>Your requests</h2>{loading && <p className="empty-state">Loading requests…</p>}{!loading && user && !items.length && <p className="empty-state">You have not submitted a support request yet.</p>}{items.map((item) => <article className="support-card" key={item.id}><div className="notice-meta"><span>{item.category}</span><span className="status-pill">{item.status.replace(/_/g, " ")}</span></div><h3>{item.title}</h3><p>{item.message}</p>{item.adminReply && <div className="support-reply"><strong>Team response</strong><p>{item.adminReply}</p></div>}</article>)}</section>
  </main>;
}
