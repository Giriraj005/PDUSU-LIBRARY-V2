"use client";

import { useCallback, useEffect, useState } from "react";
import { onAuthStateChanged } from "firebase/auth";
import { firebaseAuth } from "@/lib/firebase/client";
import PackagePurchaseButton from "../package-purchase-button";

type Material = {
  id: string; title: string; contentType: string; materialSection: string;
  unit: string; medium: string; compulsoryCategory: string; sortOrder: number;
};
type PackageData = {
  id: string; title: string; subtitle: string; description: string; price: number;
  packageType: string; programType: string; stream: string; semester: string;
  medium: string; subCourseTitle: string; bannerImageUrl: string;
};

const SECTION_LABELS: Record<string, string> = {
  detailed_notes: "Detailed Notes",
  short_revision_notes: "Short Revision Notes",
  one_week_series: "One Week Series",
  previous_year_paper: "Previous Year Papers",
  expected_guess_paper: "Expected / Guess Papers"
};

export default function PackageDetail({ packageId }: { packageId: string }) {
  const [pkg, setPkg] = useState<PackageData | null>(null);
  const [materials, setMaterials] = useState<Material[]>([]);
  const [mediums, setMediums] = useState<string[]>([]);
  const [medium, setMedium] = useState("");
  const [unlocked, setUnlocked] = useState(false);
  const [demoUsed, setDemoUsed] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [readerTitle, setReaderTitle] = useState("");
  const [readerHtml, setReaderHtml] = useState("");
  const [readerPdf, setReaderPdf] = useState("");

  const load = useCallback(async () => {
    setLoading(true); setError("");
    try {
      const user = firebaseAuth().currentUser;
      const token = user ? await user.getIdToken() : "";
      const response = await fetch("/api/library/packages/" + encodeURIComponent(packageId) + (medium ? "?medium=" + encodeURIComponent(medium) : ""), {
        headers: token ? { authorization: "Bearer " + token } : {},
        cache: "no-store"
      });
      const data = await response.json() as {
        package?: PackageData; materials?: Material[]; mediums?: string[];
        selectedMedium?: string; unlocked?: boolean; demoUsed?: boolean; error?: string
      };
      if (!response.ok || !data.package) throw new Error(data.error || "Package details could not be loaded.");
      setPkg(data.package);
      setMaterials(data.materials || []);
      setMediums(data.mediums || []);
      setUnlocked(data.unlocked === true);
      setDemoUsed(data.demoUsed === true);
      if (!medium && data.selectedMedium) setMedium(data.selectedMedium);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Unable to load this package.");
    } finally { setLoading(false); }
  }, [packageId, medium]);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(firebaseAuth(), () => { void load(); });
    return unsubscribe;
  }, [load]);

  useEffect(() => () => {
    if (readerPdf) URL.revokeObjectURL(readerPdf);
  }, [readerPdf]);

  async function openMaterial(material: Material, demo = false) {
    const user = firebaseAuth().currentUser;
    if (!user) { window.location.assign("/login"); return; }
    setBusyId(material.id); setError(""); setMessage("");
    try {
      const token = await user.getIdToken();
      const url = "/api/library/package-content?packageId=" + encodeURIComponent(packageId) +
        "&materialId=" + encodeURIComponent(material.id) +
        "&medium=" + encodeURIComponent(medium || material.medium || "") +
        (demo ? "&demo=true" : "");
      const response = await fetch(url, { headers: { authorization: "Bearer " + token }, cache: "no-store" });
      if (!response.ok) {
        const data = await response.json().catch(() => ({})) as { error?: string };
        throw new Error(data.error || "This material is not available to your account.");
      }
      if ((response.headers.get("content-type") || "").includes("application/pdf")) {
        const blob = await response.blob();
        const nextUrl = URL.createObjectURL(blob);
        setReaderHtml("");
        setReaderPdf((old) => { if (old) URL.revokeObjectURL(old); return nextUrl; });
        setReaderTitle(material.title);
      } else {
        const data = await response.json() as { title?: string; content?: string; contentType?: string };
        if (data.contentType !== "html") throw new Error("Unsupported material format.");
        setReaderTitle(data.title || material.title);
        setReaderHtml(data.content || "");
        setReaderPdf((old) => { if (old) URL.revokeObjectURL(old); return ""; });
      }
      if (demo) {
        setDemoUsed(true);
        setMessage("One-time Unit 1 demo opened.");
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not open this material.");
    } finally { setBusyId(""); }
  }

  function closeReader() {
    setReaderPdf((old) => { if (old) URL.revokeObjectURL(old); return ""; });
    setReaderHtml("");
    setReaderTitle("");
  }

  const grouped = materials.reduce<Record<string, Material[]>>((groups, material) => {
    const key = material.compulsoryCategory ? material.compulsoryCategory + " / " + material.materialSection : material.materialSection;
    (groups[key] ||= []).push(material);
    return groups;
  }, {});

  if (loading && !pkg) return <main className="page-shell"><p>Loading package…</p></main>;

  return (
    <main className="page-shell student-page">
      <a className="back-link" href="/packages">← All packages</a>
      {error && <p className="form-message" role="alert">{error}</p>}
      {message && <p className="form-message" role="status">{message}</p>}
      {pkg && (
        <>
          <section className="student-welcome">
            <span className="eyebrow">{pkg.packageType === "compulsory" ? "COMPULSORY PACKAGE" : "SUBJECT PACKAGE"}</span>
            <h1>{pkg.title}</h1>
            <p>{pkg.subtitle || pkg.description || "Complete study material package"}</p>
            <div className="package-detail-meta">{[pkg.programType, pkg.stream, pkg.subCourseTitle, pkg.semester ? "Semester " + pkg.semester : "", pkg.medium].filter(Boolean).join(" · ")}</div>
            <div className="package-detail-purchase">
              <strong>₹{Number(pkg.price || 0).toLocaleString("en-IN")}</strong>
              {unlocked ? <span className="package-unlocked">✓ Purchased — full access enabled</span> :
                <PackagePurchaseButton packageId={pkg.id} packageType={pkg.packageType} title={pkg.title} onSuccess={load} />}
            </div>
          </section>
          {mediums.length > 1 && <label className="library-search"><span>Choose study medium</span><select value={medium} onChange={(event) => setMedium(event.target.value)}>{mediums.map((value) => <option key={value}>{value}</option>)}</select></label>}
          <section className="section-intro"><h2>Package materials</h2><span>{materials.length} materials · {unlocked ? "Unlocked" : "Locked"}</span></section>
          {Object.entries(grouped).map(([group, list]) => (
            <section className="package-material-group" key={group}>
              <h3>{group.includes(" / ") ? group : SECTION_LABELS[group] || group}</h3>
              <div className="package-material-list">
                {list.map((material) => {
                  const isDemo = material.materialSection === "detailed_notes" && material.unit === "unit_1" && !unlocked && !demoUsed;
                  const canOpen = unlocked || isDemo;
                  return (
                    <article className="package-material-row" key={material.id}>
                      <div><strong>{material.title || SECTION_LABELS[material.materialSection] || "Study material"}</strong><p>{[material.unit.replaceAll("_", " "), material.medium, material.contentType].filter(Boolean).join(" · ")}</p></div>
                      <button className="button button-quiet" disabled={!canOpen || busyId === material.id} onClick={() => void openMaterial(material, isDemo)}>
                        {busyId === material.id ? "Opening…" : unlocked ? "Open ↗" : isDemo ? "One-time demo" : "Locked"}
                      </button>
                    </article>
                  );
                })}
              </div>
            </section>
          ))}
          {materials.length === 0 && <p className="empty-state">Materials have not been uploaded to this package yet.</p>}
          {!unlocked && !demoUsed && materials.some((item) => item.materialSection === "detailed_notes" && item.unit === "unit_1") && <p className="package-demo-note">You can preview Detailed Notes Unit 1 once before purchasing.</p>}
        </>
      )}
      {(readerPdf || readerHtml) && (
        <div className="reader-backdrop" role="presentation" onClick={closeReader}>
          <section className="reader-dialog" role="dialog" aria-modal="true" aria-label={readerTitle} onClick={(event) => event.stopPropagation()}>
            <header className="reader-header"><strong>{readerTitle}</strong><button type="button" onClick={closeReader}>Close</button></header>
            {readerPdf ? <iframe className="reader-frame" src={readerPdf} title={readerTitle} /> : <iframe className="reader-frame" srcDoc={readerHtml} title={readerTitle} sandbox="" />}
          </section>
        </div>
      )}
    </main>
  );
}
