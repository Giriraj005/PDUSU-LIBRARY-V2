"use client";

import { useEffect, useState } from "react";
import { onAuthStateChanged, type User } from "firebase/auth";
import { firebaseAuth } from "@/lib/firebase/client";

type Item = { id: string; title: string; question: string; subject: string; stream: string; semester: string; status: string };
type ReplyItem = { id: string; doubtId: string; message: string; status: string };

export default function AdminCommunityPage() {
  const [user, setUser] = useState<User | null>(null);
  const [items, setItems] = useState<Item[]>([]);
  const [replies, setReplies] = useState<ReplyItem[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  async function load(current: User) {
    const token = await current.getIdToken();
    const response = await fetch("/api/admin/community", { headers: { authorization: "Bearer " + token }, cache: "no-store" });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || "Admin access required.");
    setItems(Array.isArray(data.items) ? data.items : []);
    setReplies(Array.isArray(data.replies) ? data.replies : []);
  }
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(firebaseAuth(), (current) => {
      setUser(current);
      if (!current) { window.location.replace("/login"); return; }
      load(current).catch((reason) => setError(reason instanceof Error ? reason.message : "Unable to load questions."));
    });
    return () => unsubscribe();
  }, []);
  async function moderate(kind: "question" | "reply", id: string, status: "published" | "rejected" | "pending") {
    if (!user) return;
    const busyKey = kind + ":" + id;
    setBusy(busyKey); setError("");
    try {
      const token = await user.getIdToken();
      const response = await fetch("/api/admin/community", { method: "PATCH", headers: { authorization: "Bearer " + token, "content-type": "application/json" }, body: JSON.stringify({ kind, id, status }) });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "Moderation failed.");
      await load(user);
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Moderation failed."); }
    finally { setBusy(""); }
  }
  return <main className="page-shell student-page"><header className="student-top"><a className="brand" href="/admin">PDUSU<span className="brand-light">ADMIN</span></a><a className="back-link" href="/admin">Admin console</a></header>
    <section className="student-welcome"><span className="eyebrow">COMMUNITY MODERATION</span><h1>Review student questions and replies.</h1><p>Approve only academic questions and replies that are appropriate for public viewing.</p></section>
    {error && <p className="form-message" role="alert">{error}</p>}
    <section className="admin-list">{items.map((item) => <article className="community-card" key={item.id}><div className="notice-meta"><span>{item.status}</span><span>{[item.stream, item.semester, item.subject].filter(Boolean).join(" · ")}</span></div><h3>{item.title}</h3><p>{item.question}</p><div className="admin-actions"><button className="button button-primary" disabled={busy === "question:" + item.id} onClick={() => void moderate("question", item.id, "published")}>Approve & publish</button><button className="button button-quiet" disabled={busy === "question:" + item.id} onClick={() => void moderate("question", item.id, "rejected")}>Reject</button><button className="button button-quiet" disabled={busy === "question:" + item.id} onClick={() => void moderate("question", item.id, "pending")}>Keep pending</button></div></article>)}</section>
    <section className="admin-list"><h2>Student replies</h2>{replies.map((reply) => <article className="community-card" key={reply.id}><div className="notice-meta"><span>{reply.status}</span><span>Question: {reply.doubtId}</span></div><p>{reply.message}</p><div className="admin-actions"><button className="button button-primary" disabled={busy === "reply:" + reply.id} onClick={() => void moderate("reply", reply.id, "published")}>Approve reply</button><button className="button button-quiet" disabled={busy === "reply:" + reply.id} onClick={() => void moderate("reply", reply.id, "rejected")}>Reject reply</button><button className="button button-quiet" disabled={busy === "reply:" + reply.id} onClick={() => void moderate("reply", reply.id, "pending")}>Keep pending</button></div></article>)}</section>
    {!items.length && !replies.length && <p className="empty-state">No community submissions found.</p>}
  </main>;
}
