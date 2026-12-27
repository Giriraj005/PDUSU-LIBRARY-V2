"use client";

import { useEffect, useState } from "react";
import { onAuthStateChanged, type User } from "firebase/auth";
import { firebaseAuth } from "@/lib/firebase/client";

type Item = { id: string; title?: string; status?: string; published?: boolean; course?: string; semester?: string; examDate?: string; category?: string };

export default function AdminUniversityPage() {
  const [user, setUser] = useState<User | null>(null);
  const [notices, setNotices] = useState<Item[]>([]);
  const [timetable, setTimetable] = useState<Item[]>([]);
  const [notice, setNotice] = useState({ title: "", summary: "", body: "", category: "General", link: "", published: true });
  const [exam, setExam] = useState({ title: "", course: "", semester: "", subject: "", examDate: "", examTime: "", venue: "", pdfUrl: "", published: true });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  async function load(current: User) {
    const token = await current.getIdToken();
    const response = await fetch("/api/admin/university", { headers: { authorization: "Bearer " + token }, cache: "no-store" });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || "Admin access required.");
    setNotices(Array.isArray(data.notices) ? data.notices : []);
    setTimetable(Array.isArray(data.timetable) ? data.timetable : []);
  }
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(firebaseAuth(), (current) => {
      setUser(current);
      if (!current) { window.location.replace("/login"); return; }
      load(current).catch((reason) => setError(reason instanceof Error ? reason.message : "Unable to load content."));
    });
    return () => unsubscribe();
  }, []);
  async function save(type: "notice" | "timetable", event: React.FormEvent) {
    event.preventDefault();
    if (!user) return;
    setBusy(true); setError(""); setMessage("");
    try {
      const token = await user.getIdToken();
      const payload = type === "notice" ? { type, ...notice } : { type, ...exam };
      const response = await fetch("/api/admin/university", { method: "POST", headers: { authorization: "Bearer " + token, "content-type": "application/json" }, body: JSON.stringify(payload) });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "Content could not be saved.");
      setMessage("Content saved successfully.");
      await load(user);
      if (type === "notice") setNotice({ title: "", summary: "", body: "", category: "General", link: "", published: true });
      else setExam({ title: "", course: "", semester: "", subject: "", examDate: "", examTime: "", venue: "", pdfUrl: "", published: true });
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Content could not be saved."); }
    finally { setBusy(false); }
  }
  async function toggle(type: "notice" | "timetable", id: string, published: boolean) {
    if (!user) return;
    setBusy(true); setError("");
    try {
      const token = await user.getIdToken();
      const response = await fetch("/api/admin/university", { method: "PATCH", headers: { authorization: "Bearer " + token, "content-type": "application/json" }, body: JSON.stringify({ type, id, published }) });
      if (!response.ok) throw new Error("Publication status could not be updated.");
      await load(user);
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Update failed."); }
    finally { setBusy(false); }
  }
  return <main className="page-shell student-page">
    <header className="student-top"><a className="brand" href="/admin">PDUSU<span className="brand-light">ADMIN</span></a><a className="back-link" href="/admin">Admin console</a></header>
    <section className="student-welcome"><span className="eyebrow">UNIVERSITY CONTENT</span><h1>Notices & timetable.</h1><p>Create, publish and archive university updates. Only published items appear in student pages.</p></section>
    {message && <p className="form-message" role="status">{message}</p>}{error && <p className="form-message" role="alert">{error}</p>}
    <section className="admin-content-grid">
      <form className="admin-form-card" onSubmit={(e) => void save("notice", e)}><h2>Publish a notice</h2>
        <label>Title<input required minLength={3} maxLength={180} value={notice.title} onChange={(e) => setNotice({ ...notice, title: e.target.value })} /></label>
        <label>Summary<input maxLength={500} value={notice.summary} onChange={(e) => setNotice({ ...notice, summary: e.target.value })} /></label>
        <label>Full notice<textarea rows={5} maxLength={6000} value={notice.body} onChange={(e) => setNotice({ ...notice, body: e.target.value })} /></label>
        <label>Category<input maxLength={60} value={notice.category} onChange={(e) => setNotice({ ...notice, category: e.target.value })} /></label>
        <label>Official HTTPS link<input type="url" placeholder="https://" value={notice.link} onChange={(e) => setNotice({ ...notice, link: e.target.value })} /></label>
        <label className="admin-check"><input type="checkbox" checked={notice.published} onChange={(e) => setNotice({ ...notice, published: e.target.checked })} /> Publish immediately</label>
        <button className="button button-primary" disabled={busy}>Save notice</button>
      </form>
      <form className="admin-form-card" onSubmit={(e) => void save("timetable", e)}><h2>Add an exam schedule</h2>
        <label>Title<input required minLength={3} maxLength={180} value={exam.title} onChange={(e) => setExam({ ...exam, title: e.target.value })} /></label>
        <label>Course<input maxLength={80} value={exam.course} onChange={(e) => setExam({ ...exam, course: e.target.value })} placeholder="B.A / B.Sc / M.Com" /></label>
        <label>Semester<input maxLength={40} value={exam.semester} onChange={(e) => setExam({ ...exam, semester: e.target.value })} /></label>
        <label>Subject<input maxLength={160} value={exam.subject} onChange={(e) => setExam({ ...exam, subject: e.target.value })} /></label>
        <div className="form-two-col"><label>Exam date<input type="date" value={exam.examDate} onChange={(e) => setExam({ ...exam, examDate: e.target.value })} /></label><label>Time<input maxLength={80} value={exam.examTime} onChange={(e) => setExam({ ...exam, examTime: e.target.value })} /></label></div>
        <label>Venue<input maxLength={160} value={exam.venue} onChange={(e) => setExam({ ...exam, venue: e.target.value })} /></label>
        <label>Official PDF HTTPS URL<input type="url" placeholder="https://" value={exam.pdfUrl} onChange={(e) => setExam({ ...exam, pdfUrl: e.target.value })} /></label>
        <label className="admin-check"><input type="checkbox" checked={exam.published} onChange={(e) => setExam({ ...exam, published: e.target.checked })} /> Publish immediately</label>
        <button className="button button-primary" disabled={busy}>Save timetable entry</button>
      </form>
    </section>
    <section className="admin-list"><h2>Notices</h2>{notices.map((item) => <article className="admin-list-row" key={item.id}><div><strong>{item.title}</strong><small>{item.status || "draft"}</small></div><button className="button button-quiet" disabled={busy} onClick={() => void toggle("notice", item.id, !(item.published === true || item.status === "published"))}>{item.published === true || item.status === "published" ? "Unpublish" : "Publish"}</button></article>)}</section>
    <section className="admin-list"><h2>Timetable entries</h2>{timetable.map((item) => <article className="admin-list-row" key={item.id}><div><strong>{item.title}</strong><small>{[item.course, item.semester, item.examDate, item.status].filter(Boolean).join(" · ")}</small></div><button className="button button-quiet" disabled={busy} onClick={() => void toggle("timetable", item.id, !(item.published === true || item.status === "published"))}>{item.published === true || item.status === "published" ? "Unpublish" : "Publish"}</button></article>)}</section>
  </main>;
}
