"use client";

import { useEffect, useState } from "react";
import { onAuthStateChanged, type User } from "firebase/auth";
import { firebaseAuth } from "@/lib/firebase/client";

type Post = { id: string; title: string; question: string; subject: string; stream: string; semester: string; medium: string; createdAt: string | null };
type Reply = { id: string; message: string; createdAt: string | null };

export default function CommunityPage() {
  const [user, setUser] = useState<User | null>(null);
  const [items, setItems] = useState<Post[]>([]);
  const [replies, setReplies] = useState<Record<string, Reply[]>>({});
  const [title, setTitle] = useState("");
  const [question, setQuestion] = useState("");
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [replyNotices, setReplyNotices] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  async function loadPosts() {
    const response = await fetch("/api/community/doubts", { cache: "no-store" });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || "Community could not be loaded.");
    setItems(Array.isArray(data.items) ? data.items : []);
  }
  async function loadReplies(id: string) {
    const response = await fetch("/api/community/doubts/" + encodeURIComponent(id) + "/replies", { cache: "no-store" });
    const data = await response.json().catch(() => ({}));
    if (response.ok) setReplies((old) => ({ ...old, [id]: Array.isArray(data.items) ? data.items : [] }));
  }
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(firebaseAuth(), setUser);
    loadPosts().catch((reason) => setError(reason instanceof Error ? reason.message : "Community could not be loaded.")).finally(() => setLoading(false));
    return () => unsubscribe();
  }, []);
  async function submitQuestion(event: React.FormEvent) {
    event.preventDefault();
    if (!user) { setError("Sign in to submit a question."); return; }
    setBusy(true); setError(""); setMessage("");
    try {
      const token = await user.getIdToken();
      const response = await fetch("/api/community/doubts", { method: "POST", headers: { authorization: "Bearer " + token, "content-type": "application/json" }, body: JSON.stringify({ title, question }) });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "Question could not be submitted.");
      setTitle(""); setQuestion(""); setMessage(data.message || "Question submitted for moderation.");
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Question could not be submitted."); }
    finally { setBusy(false); }
  }
  async function submitReply(id: string) {
    if (!user) { setError("Sign in to reply."); return; }
    const messageText = String(replyDrafts[id] || "").trim();
    if (!messageText) return;
    setBusy(true); setError("");
    try {
      const token = await user.getIdToken();
      const response = await fetch("/api/community/doubts/" + encodeURIComponent(id) + "/replies", { method: "POST", headers: { authorization: "Bearer " + token, "content-type": "application/json" }, body: JSON.stringify({ message: messageText }) });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "Reply could not be sent.");
      setReplyDrafts((old) => ({ ...old, [id]: "" }));
      setReplyNotices((old) => ({ ...old, [id]: "Reply submitted for moderation." }));
      await loadReplies(id);
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Reply could not be sent."); }
    finally { setBusy(false); }
  }
  return <main className="page-shell student-page">
    <header className="student-top"><a className="brand" href="/"><span className="brand-mark">P</span><span>PDUSU<span className="brand-light">LIBRARY</span></span></a><a className="back-link" href="/dashboard">Student dashboard</a></header>
    <section className="student-welcome"><span className="eyebrow">STUDENT COMMUNITY</span><h1>Ask. Learn. Share.</h1><p>Ask academic questions and learn from the student community. Posts are moderated before publication.</p></section>
    <section className="community-compose"><h2>Ask a question</h2><form onSubmit={submitQuestion}><label>Question title<input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={160} minLength={4} required placeholder="e.g. B.Com Semester 2 exam pattern" /></label><label>Your question<textarea value={question} onChange={(e) => setQuestion(e.target.value)} minLength={10} maxLength={2000} rows={4} required placeholder="Add details so other students can help…" /></label><button className="button button-primary" disabled={busy || !user}>{busy ? "Please wait…" : "Submit for moderation"}</button>{!user && <p className="privacy-note">Sign in to submit questions and replies.</p>}</form></section>
    {message && <p className="form-message" role="status">{message}</p>}{error && <p className="form-message" role="alert">{error}</p>}
    <section className="community-list"><h2>Published questions</h2>{loading && <p className="empty-state">Loading community…</p>}{!loading && !items.length && <p className="empty-state">No published questions yet. Be the first to ask.</p>}
      {items.map((item) => <article className="community-card" key={item.id}><div className="notice-meta"><span>{[item.stream, item.semester, item.subject].filter(Boolean).join(" · ") || "Student question"}</span><span>{item.createdAt ? new Date(item.createdAt).toLocaleDateString("en-IN") : ""}</span></div><h3>{item.title}</h3><p>{item.question}</p><button className="text-button" type="button" onClick={() => void loadReplies(item.id)}>View replies</button>
        {(replies[item.id] || []).map((reply) => <blockquote className="community-reply" key={reply.id}>{reply.message}</blockquote>)}
        {replyNotices[item.id] && <p className="form-message" role="status">{replyNotices[item.id]}</p>}
        {user && <div className="community-reply-form"><input value={replyDrafts[item.id] || ""} onChange={(e) => setReplyDrafts((old) => ({ ...old, [item.id]: e.target.value }))} maxLength={2000} placeholder="Write a helpful reply…" /><button className="button button-quiet" disabled={busy} onClick={() => void submitReply(item.id)}>Reply</button></div>}
      </article>)}
    </section>
  </main>;
}
