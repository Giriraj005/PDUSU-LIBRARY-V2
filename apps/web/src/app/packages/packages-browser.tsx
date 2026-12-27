"use client";

import { useEffect, useMemo, useState } from "react";
import PackagePurchaseButton from "./package-purchase-button";

type PackageItem = {
  id: string;
  title?: string;
  subtitle?: string;
  description?: string;
  price?: number | string;
  programType?: string;
  stream?: string;
  semester?: string | number;
  medium?: string;
  packageType?: string;
  subCourseTitle?: string;
};

export default function PackagesBrowser() {
  const [items, setItems] = useState<PackageItem[]>([]);
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    fetch("/api/library/packages", { cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) throw new Error("The existing packages could not be loaded.");
        return response.json() as Promise<{ packages: PackageItem[] }>;
      })
      .then((data) => { if (active) setItems(data.packages || []); })
      .catch((reason) => { if (active) setError(reason instanceof Error ? reason.message : "Unable to load packages."); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  const filtered = useMemo(() => {
    const term = query.trim().toLowerCase();
    if (!term) return items;
    return items.filter((item) => [item.title, item.subtitle, item.description, item.stream, item.semester, item.medium, item.subCourseTitle]
      .some((value) => String(value || "").toLowerCase().includes(term)));
  }, [items, query]);

  return (
    <main className="page-shell">
      <a className="back-link" href="/dashboard">← Student dashboard</a>
      <section className="student-welcome"><span className="eyebrow">EXISTING FIRESTORE PACKAGES</span><h1>Subject packages.</h1><p>Choose a published package. Prices and payment status are verified by the existing server-side Razorpay and Firestore backend.</p></section>
      <label className="library-search"><span>Search packages</span><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search course, subject, semester or medium…" /></label>
      {loading && <p>Loading existing packages…</p>}
      {error && <p className="form-message" role="alert">{error}</p>}
      {!loading && !error && <p className="library-count">{filtered.length} packages available</p>}
      <section className="library-grid">
        {filtered.map((item) => (
          <article className="library-card" key={item.id}>
            <div className="library-card-top"><span>{item.packageType === "compulsory" ? "COMPULSORY PACKAGE" : "SUBJECT PACKAGE"}</span><span>₹{Number(item.price || 0).toLocaleString("en-IN")}</span></div>
            <h2>{item.title || "Study package"}</h2>
            <p>{item.subtitle || item.description || "University study material"}</p>
            <div className="library-meta">{[item.programType, item.stream, item.subCourseTitle, item.semester ? "Semester " + item.semester : "", item.medium].filter(Boolean).join(" · ")}</div>
            <div className="hero-actions"><a className="button button-quiet" href={"/packages/" + encodeURIComponent(item.id)}>View materials ↗</a><PackagePurchaseButton packageId={item.id} packageType={item.packageType} title={item.title || "Study package"} /></div>
          </article>
        ))}
      </section>
      {!loading && !error && filtered.length === 0 && <p className="empty-state">No matching packages found.</p>}
    </main>
  );
}
