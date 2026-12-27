"use client";

import { useCallback, useEffect, useState } from "react";
import { onAuthStateChanged } from "firebase/auth";
import { firebaseAuth } from "@/lib/firebase/client";

type PackageItem = { id: string; title: string; packageType?: string };
type MaterialItem = { id: string; title?: string; materialSection?: string; unit?: string; medium?: string; contentType?: string; compulsoryCategory?: string; active?: boolean; published?: boolean; sortOrder?: number; asset?: Record<string, unknown> };
type FormState = Record<string, string | boolean>;
const blank: FormState = {
  id: "", title: "", materialSection: "detailed_notes", unit: "unit_1", medium: "Hindi",
  contentType: "pdf", driveUrl: "", content: "", existingBookId: "",
  compulsoryCategory: "", sortOrder: "0", active: true, published: true
};

export default function PackageMaterialsManager() {
  const [packages, setPackages] = useState<PackageItem[]>([]);
  const [packageId, setPackageId] = useState("");
  const [materials, setMaterials] = useState<MaterialItem[]>([]);
  const [form, setForm] = useState<FormState>(blank);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const call = useCallback(async (url: string, method = "GET", payload?: Record<string, unknown>) => {
    const user = firebaseAuth().currentUser;
    if (!user) throw new Error("Please sign in as an administrator.");
    const token = await user.getIdToken();
    const response = await fetch(url, {
      method,
      headers: { authorization: "Bearer " + token, ...(payload ? { "content-type": "application/json" } : {}) },
      body: payload ? JSON.stringify(payload) : undefined,
      cache: "no-store"
    });
    const data = await response.json() as Record<string, unknown>;
    if (!response.ok) throw new Error(String(data.error || "Admin request failed."));
    return data;
  }, []);

  const loadPackages = useCallback(async () => {
    const data = await call("/api/admin/library/catalog");
    const list = Array.isArray(data.packages) ? data.packages as PackageItem[] : [];
    setPackages(list);
    if (!packageId && list[0]) setPackageId(list[0].id);
  }, [call, packageId]);

  const loadMaterials = useCallback(async () => {
    if (!packageId) { setMaterials([]); return; }
    const data = await call("/api/admin/library/materials?packageId=" + encodeURIComponent(packageId));
    setMaterials(Array.isArray(data.materials) ? data.materials as MaterialItem[] : []);
  }, [call, packageId]);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(firebaseAuth(), (user) => {
      if (!user) window.location.replace("/login");
      else {
        setLoading(true);
        void loadPackages().catch((reason) => setError(reason instanceof Error ? reason.message : "Could not load packages.")).finally(() => setLoading(false));
      }
    });
    return unsubscribe;
  }, [loadPackages]);

  useEffect(() => { if (packageId) void loadMaterials().catch((reason) => setError(reason instanceof Error ? reason.message : "Could not load materials.")); }, [packageId, loadMaterials]);

  function setField(key: string, value: string | boolean) { setForm((old) => ({ ...old, [key]: value })); }
  function reset() { setForm({ ...blank }); setError(""); setMessage(""); }

  function edit(item: MaterialItem) {
    const asset = item.asset || {};
    setForm({
      ...blank,
      id: item.id,
      title: String(item.title || ""),
      materialSection: String(item.materialSection || "detailed_notes"),
      unit: String(item.unit || ""),
      medium: String(item.medium || "Both"),
      contentType: String(asset.contentType || item.contentType || "pdf"),
      driveUrl: String(asset.driveUrl || ""),
      content: String(asset.content || ""),
      existingBookId: String(asset.existingBookId || ""),
      compulsoryCategory: String(item.compulsoryCategory || ""),
      sortOrder: String(item.sortOrder || "0"),
      active: item.active !== false,
      published: item.published !== false
    });
  }

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!packageId) { setError("Select a package first."); return; }
    setBusy(true); setError(""); setMessage("");
    try {
      await call("/api/admin/library/materials", form.id ? "PATCH" : "POST", {
        ...form,
        packageId,
        price: undefined,
        sortOrder: Number(form.sortOrder || 0)
      });
      setMessage(form.id ? "Material updated." : "Material added to the existing package.");
      reset();
      await loadMaterials();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not save material.");
    } finally { setBusy(false); }
  }

  async function archive(item: MaterialItem) {
    if (!window.confirm("Archive this material? The file and existing record will be preserved.")) return;
    setBusy(true); setError("");
    try {
      await call("/api/admin/library/materials", "DELETE", { id: item.id });
      setMessage("Material archived.");
      await loadMaterials();
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Could not archive material."); }
    finally { setBusy(false); }
  }

  return (
    <main className="page-shell student-page">
      <a className="back-link" href="/admin">← Admin console</a>
      <section className="student-welcome"><span className="eyebrow">LEGACY PACKAGE MATERIALS</span><h1>Package material manager.</h1><p>Attach Google Drive PDFs, HTML notes or existing books to your existing subject packages. Firebase Storage is not used.</p></section>
      {error && <p className="form-message" role="alert">{error}</p>}
      {message && <p className="form-message" role="status">{message}</p>}
      <section className="result-form-card">
        <label>Select package<select value={packageId} onChange={(event) => { setPackageId(event.target.value); reset(); }}><option value="">Choose a package…</option>{packages.map((item) => <option key={item.id} value={item.id}>{item.title} {item.packageType === "compulsory" ? "(Compulsory)" : ""}</option>)}</select></label>
        <h2>{form.id ? "Edit material" : "Add material"}</h2>
        <form onSubmit={save}>
          <label>Material title<input value={String(form.title)} onChange={(event) => setField("title", event.target.value)} maxLength={180} required /></label>
          <div className="form-two-col">
            <label>Section<select value={String(form.materialSection)} onChange={(event) => setField("materialSection", event.target.value)}><option value="detailed_notes">Detailed Notes</option><option value="short_revision_notes">Short Revision Notes</option><option value="one_week_series">One Week Series</option><option value="previous_year_paper">Previous Year Papers</option><option value="expected_guess_paper">Expected / Guess Papers</option></select></label>
            <label>Unit<input value={String(form.unit)} onChange={(event) => setField("unit", event.target.value)} placeholder="unit_1 / multi / blank" maxLength={30} /></label>
            <label>Medium<select value={String(form.medium)} onChange={(event) => setField("medium", event.target.value)}><option>Hindi</option><option>English</option><option>Both</option></select></label>
            <label>Content type<select value={String(form.contentType)} onChange={(event) => setField("contentType", event.target.value)}><option value="pdf">Google Drive PDF</option><option value="html">HTML notes</option><option value="existingBook">Existing book/resource</option></select></label>
          </div>
          {form.contentType === "pdf" && <label>Google Drive PDF URL<input value={String(form.driveUrl)} onChange={(event) => setField("driveUrl", event.target.value)} required placeholder="https://drive.google.com/file/d/…" /></label>}
          {form.contentType === "html" && <label>HTML content<textarea rows={8} value={String(form.content)} onChange={(event) => setField("content", event.target.value)} required /></label>}
          {form.contentType === "existingBook" && <label>Existing book document ID<input value={String(form.existingBookId)} onChange={(event) => setField("existingBookId", event.target.value)} required /></label>}
          <div className="form-two-col">
            <label>Compulsory category (optional)<input value={String(form.compulsoryCategory)} onChange={(event) => setField("compulsoryCategory", event.target.value)} maxLength={60} /></label>
            <label>Sort order<input type="number" min="0" max="1000000" value={String(form.sortOrder)} onChange={(event) => setField("sortOrder", event.target.value)} /></label>
          </div>
          <div className="consent-group"><label className="consent-row"><input type="checkbox" checked={form.active === true} onChange={(event) => setField("active", event.target.checked)} /><span>Active</span></label><label className="consent-row"><input type="checkbox" checked={form.published === true} onChange={(event) => setField("published", event.target.checked)} /><span>Published</span></label></div>
          <div className="hero-actions"><button className="button button-primary" type="submit" disabled={busy || !packageId}>{busy ? "Saving…" : form.id ? "Save changes" : "Add material"}</button><button className="button button-quiet" type="button" onClick={reset} disabled={busy}>Clear form</button></div>
        </form>
      </section>
      <section className="section-intro"><h2>Existing materials</h2><span>{materials.length} records</span></section>
      <section className="library-grid">
        {materials.map((item) => <article className="library-card" key={item.id}><div className="library-card-top"><span>{item.materialSection || "MATERIAL"}</span><span>{item.published === false ? "DRAFT" : "PUBLISHED"}</span></div><h2>{item.title || "Untitled material"}</h2><p>{[item.unit, item.medium, item.contentType].filter(Boolean).join(" · ")}</p><div className="hero-actions"><button className="button button-quiet" onClick={() => edit(item)} disabled={busy}>Edit</button><button className="button button-quiet" onClick={() => void archive(item)} disabled={busy}>Archive</button></div></article>)}
      </section>
      {loading && <p>Loading packages…</p>}
      {!loading && packageId && materials.length === 0 && <p className="empty-state">No materials in this package yet.</p>}
    </main>
  );
}
