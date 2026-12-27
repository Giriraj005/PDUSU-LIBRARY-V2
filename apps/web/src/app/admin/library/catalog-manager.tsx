"use client";

import { useCallback, useEffect, useState } from "react";
import { onAuthStateChanged } from "firebase/auth";
import { firebaseAuth } from "@/lib/firebase/client";

type Item = { id: string; title?: string; price?: number; category?: string; stream?: string; semester?: string | number; packageType?: string; published?: boolean; active?: boolean };
type FormState = Record<string, string | boolean>;

const blank: FormState = {
  entityType: "book", id: "", title: "", subject: "", category: "BOOK", stream: "", semester: "",
  medium: "Hindi", price: "0", description: "", youtubeUrl: "", contentType: "none",
  driveUrl: "", content: "", ytPassword: "", subtitle: "", programType: "UG", packageType: "subject",
  courseId: "", subCourseId: "", subCourseTitle: "", sortOrder: "0", bannerImageUrl: "", active: true, published: true
};

export default function CatalogueManager() {
  const [books, setBooks] = useState<Item[]>([]);
  const [packages, setPackages] = useState<Item[]>([]);
  const [form, setForm] = useState<FormState>(blank);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const request = useCallback(async (method = "GET", payload?: Record<string, unknown>, query = "") => {
    const user = firebaseAuth().currentUser;
    if (!user) throw new Error("Please sign in as an administrator.");
    const token = await user.getIdToken();
    const response = await fetch("/api/admin/library/catalog" + query, {
      method,
      headers: { authorization: "Bearer " + token, ...(payload ? { "content-type": "application/json" } : {}) },
      body: payload ? JSON.stringify(payload) : undefined,
      cache: "no-store"
    });
    const data = await response.json() as Record<string, unknown>;
    if (!response.ok) throw new Error(String(data.error || "Catalogue request failed."));
    return data;
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await request();
      setBooks(Array.isArray(data.books) ? data.books as Item[] : []);
      setPackages(Array.isArray(data.packages) ? data.packages as Item[] : []);
      setError("");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not load catalogue.");
    } finally { setLoading(false); }
  }, [request]);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(firebaseAuth(), (user) => {
      if (!user) window.location.replace("/login");
      else void load();
    });
    return unsubscribe;
  }, [load]);

  function setField(key: string, value: string | boolean) {
    setForm((current) => ({ ...current, [key]: value }));
  }

  function reset() {
    setForm({ ...blank });
    setMessage("");
    setError("");
  }

  async function edit(item: Item, entityType: "book" | "package") {
    setBusy(true); setError(""); setMessage("");
    try {
      const data = await request("GET", undefined, entityType === "book" ? "?bookId=" + encodeURIComponent(item.id) : "?packageId=" + encodeURIComponent(item.id));
      const source = (entityType === "book" ? data.book : data.package) as Record<string, unknown>;
      const asset = (source.asset || {}) as Record<string, unknown>;
      setForm({
        ...blank,
        entityType,
        id: item.id,
        title: String(source.title || ""),
        subject: String(source.subject || ""),
        category: String(source.category || "BOOK"),
        stream: String(source.stream || ""),
        semester: String(source.semester || ""),
        medium: String(source.medium || "Hindi"),
        price: String(source.price ?? "0"),
        description: String(source.description || ""),
        youtubeUrl: String(source.youtubeUrl || ""),
        contentType: String(asset.contentType || source.contentType || "none"),
        driveUrl: String(asset.driveUrl || ""),
        content: String(asset.content || ""),
        ytPassword: "",
        subtitle: String(source.subtitle || ""),
        programType: String(source.programType || "UG"),
        packageType: String(source.packageType || "subject"),
        courseId: String(source.courseId || ""),
        subCourseId: String(source.subCourseId || ""),
        subCourseTitle: String(source.subCourseTitle || ""),
        sortOrder: String(source.sortOrder || "0"),
        bannerImageUrl: String(source.bannerImageUrl || ""),
        active: source.active !== false,
        published: source.published !== false
      });
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not load item.");
    } finally { setBusy(false); }
  }

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true); setError(""); setMessage("");
    try {
      const entityType = String(form.entityType);
      const payload = { ...form, entityType, price: Number(form.price || 0) };
      const data = await request(form.id ? "PATCH" : "POST", payload);
      const savedId = form.id || String(data.id || "");
      if (entityType === "book" && String(form.category) === "YT" && String(form.ytPassword || "").trim()) {
        const user = firebaseAuth().currentUser;
        if (!user) throw new Error("Administrator session expired.");
        const token = await user.getIdToken();
        const response = await fetch("/api/library/yt-password/set", {
          method: "POST",
          headers: { authorization: "Bearer " + token, "content-type": "application/json" },
          body: JSON.stringify({ bookId: savedId, password: String(form.ytPassword).trim() }),
          cache: "no-store"
        });
        const result = await response.json().catch(() => ({})) as { error?: string; success?: boolean };
        if (!response.ok || !result.success) throw new Error(result.error || "Resource saved, but the video access code could not be saved.");
      }
      setMessage(form.id ? "Catalogue item updated." : "Catalogue item created in the existing Firestore database.");
      reset();
      await load();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not save catalogue item.");
    } finally { setBusy(false); }
  }

  async function archive(item: Item, entityType: "book" | "package") {
    if (!window.confirm("Archive this item? It will be hidden from students; existing records are preserved.")) return;
    setBusy(true); setError(""); setMessage("");
    try {
      await request("DELETE", { id: item.id, entityType });
      setMessage("Item archived. No records were permanently deleted.");
      await load();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not archive item.");
    } finally { setBusy(false); }
  }

  const isBook = form.entityType === "book";

  return (
    <main className="page-shell student-page">
      <a className="back-link" href="/admin">← Admin console</a>
      <section className="student-welcome"><span className="eyebrow">EXISTING FIRESTORE DATABASE</span><h1>Catalogue management.</h1><p>Create, edit and archive library resources and packages without moving the existing database.</p></section>
      {error && <p className="form-message" role="alert">{error}</p>}
      {message && <p className="form-message" role="status">{message}</p>}
      <section className="result-form-card">
        <h2>{form.id ? "Edit catalogue item" : "Add a catalogue item"}</h2>
        <form onSubmit={save}>
          <label>Item type<select value={String(form.entityType)} onChange={(event) => setForm({ ...blank, entityType: event.target.value })} disabled={Boolean(form.id)}><option value="book">Book / study resource</option><option value="package">Subject / compulsory package</option></select></label>
          <label>Title<input value={String(form.title)} onChange={(event) => setField("title", event.target.value)} maxLength={160} required /></label>
          {isBook ? (
            <>
              <div className="form-two-col">
                <label>Subject<input value={String(form.subject)} onChange={(event) => setField("subject", event.target.value)} maxLength={120} /></label>
                <label>Category<input value={String(form.category)} onChange={(event) => setField("category", event.target.value)} maxLength={40} /></label>
                <label>Stream<input value={String(form.stream)} onChange={(event) => setField("stream", event.target.value)} maxLength={40} /></label>
                <label>Semester<input value={String(form.semester)} onChange={(event) => setField("semester", event.target.value)} maxLength={20} /></label>
                <label>Medium<input value={String(form.medium)} onChange={(event) => setField("medium", event.target.value)} maxLength={30} /></label>
                <label>Price (₹)<input type="number" min="0" max="100000" step="0.01" value={String(form.price)} onChange={(event) => setField("price", event.target.value)} required /></label>
              </div>
              <label>YouTube URL<input value={String(form.youtubeUrl)} onChange={(event) => setField("youtubeUrl", event.target.value)} placeholder="https://www.youtube.com/…" /></label>
              <label>Protected content type<select value={String(form.contentType)} onChange={(event) => setField("contentType", event.target.value)}><option value="none">No protected content</option><option value="pdf">Google Drive PDF</option><option value="html">HTML notes</option></select></label>
              {form.contentType === "pdf" && <label>Google Drive PDF URL<input value={String(form.driveUrl)} onChange={(event) => setField("driveUrl", event.target.value)} placeholder="https://drive.google.com/file/d/…" required /></label>}
              {form.contentType === "html" && <label>HTML notes<textarea rows={8} value={String(form.content)} onChange={(event) => setField("content", event.target.value)} required /></label>}
              {form.category === "YT" && form.contentType === "pdf" && <label>Six-digit PDF access code (leave blank to keep the current code)<input inputMode="numeric" value={String(form.ytPassword)} onChange={(event) => setField("ytPassword", event.target.value.replace(/\D/g, "").slice(0, 6))} maxLength={6} /></label>}
            </>
          ) : (
            <>
              <label>Subtitle<input value={String(form.subtitle)} onChange={(event) => setField("subtitle", event.target.value)} maxLength={240} /></label>
              <div className="form-two-col">
                <label>Package type<select value={String(form.packageType)} onChange={(event) => setField("packageType", event.target.value)}><option value="subject">Subject package</option><option value="compulsory">Compulsory package</option></select></label>
                <label>Program<select value={String(form.programType)} onChange={(event) => setField("programType", event.target.value)}><option value="UG">UG</option><option value="PG">PG</option></select></label>
                <label>Stream<input value={String(form.stream)} onChange={(event) => setField("stream", event.target.value)} maxLength={40} /></label>
                <label>Semester<input value={String(form.semester)} onChange={(event) => setField("semester", event.target.value)} maxLength={20} /></label>
                <label>Medium<input value={String(form.medium)} onChange={(event) => setField("medium", event.target.value)} maxLength={30} /></label>
                <label>Price (₹)<input type="number" min="0" max="100000" step="0.01" value={String(form.price)} onChange={(event) => setField("price", event.target.value)} required /></label>
              </div>
              <div className="form-two-col">
                <label>Course ID<input value={String(form.courseId)} onChange={(event) => setField("courseId", event.target.value)} maxLength={120} /></label>
                <label>Sub-course ID<input value={String(form.subCourseId)} onChange={(event) => setField("subCourseId", event.target.value)} maxLength={120} /></label>
                <label>PG sub-course title<input value={String(form.subCourseTitle)} onChange={(event) => setField("subCourseTitle", event.target.value)} maxLength={120} /></label>
                <label>Sort order<input type="number" min="0" max="1000000" value={String(form.sortOrder)} onChange={(event) => setField("sortOrder", event.target.value)} /></label>
              </div>
              <label>Existing Supabase banner image URL<input value={String(form.bannerImageUrl)} onChange={(event) => setField("bannerImageUrl", event.target.value)} placeholder="https://…supabase.co/storage/v1/object/public/…" /></label>
            </>
          )}
          <label>Description<textarea rows={3} value={String(form.description)} onChange={(event) => setField("description", event.target.value)} maxLength={1200} /></label>
          <div className="consent-group">
            <label className="consent-row"><input type="checkbox" checked={form.active === true} onChange={(event) => setField("active", event.target.checked)} /><span>Active</span></label>
            <label className="consent-row"><input type="checkbox" checked={form.published === true} onChange={(event) => setField("published", event.target.checked)} /><span>Published for students</span></label>
          </div>
          <div className="hero-actions"><button className="button button-primary" type="submit" disabled={busy}>{busy ? "Saving…" : form.id ? "Save changes" : "Create item"}</button><button className="button button-quiet" type="button" onClick={reset} disabled={busy}>Clear form</button></div>
        </form>
      </section>
      <section className="section-intro"><h2>Existing books and resources</h2><span>{books.length} records</span></section>
      <section className="library-grid">
        {books.map((item) => <article className="library-card" key={item.id}><div className="library-card-top"><span>{item.category || "RESOURCE"}</span><span>{item.published === false ? "DRAFT" : "PUBLISHED"}</span></div><h2>{item.title || "Untitled"}</h2><p>{[item.stream, item.semester ? "Semester " + item.semester : ""].filter(Boolean).join(" · ")}</p><div className="hero-actions"><button className="button button-quiet" onClick={() => void edit(item, "book")} disabled={busy}>Edit</button><button className="button button-quiet" onClick={() => void archive(item, "book")} disabled={busy}>Archive</button></div></article>)}
      </section>
      <section className="section-intro"><h2>Existing packages</h2><span>{packages.length} records</span></section>
      <section className="library-grid">
        {packages.map((item) => <article className="library-card" key={item.id}><div className="library-card-top"><span>{item.packageType === "compulsory" ? "COMPULSORY" : "SUBJECT PACKAGE"}</span><span>₹{Number(item.price || 0).toLocaleString("en-IN")}</span></div><h2>{item.title || "Untitled"}</h2><p>{[item.stream, item.semester ? "Semester " + item.semester : ""].filter(Boolean).join(" · ")}</p><div className="hero-actions"><button className="button button-quiet" onClick={() => void edit(item, "package")} disabled={busy}>Edit</button><button className="button button-quiet" onClick={() => void archive(item, "package")} disabled={busy}>Archive</button></div></article>)}
      </section>
      {loading && <p>Loading existing catalogue…</p>}
    </main>
  );
}
