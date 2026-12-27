"use client";

import { useEffect, useState } from "react";

type Notice = { id: string; title: string; summary: string; body: string; category: string; link: string; publishedAt: string | null };

export default function NoticesPage() {
  const [items, setItems] = useState<Notice[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    fetch("/api/university/notices", { cache: "no-store" })
      .then(async (response) => {
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(data.error || "Notices could not be loaded.");
        if (active) setItems(Array.isArray(data.items) ? data.items : []);
      })
      .catch((reason) => { if (active) setError(reason instanceof Error ? reason.message : "Notices could not be loaded."); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);
  return <main className="page-shell student-page">
    <header className="student-top"><a className="brand" href="/"><span className="brand-mark">P</span><span>PDUSU<span className="brand-light">LIBRARY</span></span></a><a className="back-link" href="/dashboard">Student dashboard</a></header>
    <section className="student-welcome"><span className="eyebrow">UNIVERSITY UPDATES</span><h1>Notices & announcements.</h1><p>Published university and examination updates in one place.</p></section>
    {loading && <p className="empty-state">Loading notices…</p>}
    {error && <p className="form-message" role="alert">{error}</p>}
    {!loading && !error && !items.length && <p className="empty-state">No published notices at the moment.</p>}
    <section className="notice-list">{items.map((item) => <article className="notice-card" key={item.id}>
      <div className="notice-meta"><span>{item.category}</span><span>{item.publishedAt ? new Date(item.publishedAt).toLocaleDateString("en-IN") : "Latest update"}</span></div>
      <h2>{item.title}</h2>{item.summary && <p className="notice-summary">{item.summary}</p>}
      {item.body && <p className="notice-body">{item.body}</p>}
      {item.link && <a className="notice-link" href={item.link} target="_blank" rel="noreferrer">Open official notice ↗</a>}
    </article>)}</section>
  </main>;
}
