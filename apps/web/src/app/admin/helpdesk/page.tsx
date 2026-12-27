"use client";

import { useEffect, useState } from "react";
import { onAuthStateChanged, type User } from "firebase/auth";
import { firebaseAuth } from "@/lib/firebase/client";

type Item = { id: string; uid: string; title: string; message: string; category: string; status: string; adminReply: string; createdAt: string | null };

export default function AdminHelpdeskPage() {
  const [user, setUser] = useState<User | null>(null);
  const [items, setItems] = useState<Item[]>([]);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [statuses, setStatuses] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  async function load(current: User) {
    const token = await current.getIdToken();
    const response = await fetch("/api/admin/helpdesk", { headers: { authorization: "Bearer " + token }, cache: "no-store" });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || "Admin access required.");
    const rows = Array.isArray(data.items) ? data.items : [];
    setItems(rows);
    setStatuses(Object.fromEntries(rows.map((item: Item) => [item.id, item.status])));
    setDrafts(Object.fromEntries(rows.map((item: Item) => [item.id, item.adminReply || ""])));
  }
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(firebaseAuth(), (current) => {
      setUser(current);
      if (!current) { window.location.replace("/login"); return; }
      load(current).catch((reason) => setError(reason instanceof Error ? reason.message : "Unable to load support queue."));
    });
    return () => unsubscribe();
  }, []);
  async function save(item: Item) {
    if (!user) return;
    setBusy(item.id); setError("");
    try {
      const token = await user.getIdToken();
      const response = await fetch("/api/admin/helpdesk", { method: "PATCH", headers: { authorization: "Bearer " + token, "content-type": "application/json" }, body: JSON.stringify({ id: item.id, status: statuses[item.id] || item.status, adminReply: drafts[item.id] || "" }) });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "Update failed.");
      await load(user);
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Update failed."); }
    finally { setBusy(""); }
  }
  return <main className="page-shell student-page"><header className="student-top"><a className="brand" href="/admin">PDUSU<span className="brand-light">ADMIN</span></a><a className="back-link" href="/admin">Admin console</a></header>
    <section className="student-welcome"><span className="eyebrow">PRIVATE STUDENT SUPPORT</span><h1>Helpdesk queue.</h1><p>Review private student requests and send a response.</p></section>
    {error && <p className="form-message" role="alert">{error}</p>}
    <section className="support-list">{items.map((item) => <article className="support-card" key={item.id}><div className="notice-meta"><span>{item.category}</span><span>{item.status}</span></div><h3>{item.title}</h3><p>{item.message}</p><label>Status<select value={statuses[item.id] || item.status} onChange={(e) => setStatuses((old) => ({ ...old, [item.id]: e.target.value }))}><option value="open">Open</option><option value="in_progress">In progress</option><option value="resolved">Resolved</option><option value="closed">Closed</option></select></label><label>Team response<textarea rows={3} maxLength={3000} value={drafts[item.id] || ""} onChange={(e) => setDrafts((old) => ({ ...old, [item.id]: e.target.value }))} /></label><button className="button button-primary" disabled={busy === item.id} onClick={() => void save(item)}>{busy === item.id ? "Saving…" : "Save response"}</button></article>)}</section>
    {!items.length && <p className="empty-state">No support requests are waiting.</p>}
  </main>;
}
