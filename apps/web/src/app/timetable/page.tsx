"use client";

import { useEffect, useState } from "react";

type TimetableItem = { id: string; title: string; course: string; semester: string; subject: string; examDate: string; examTime: string; venue: string; pdfUrl: string };

export default function TimetablePage() {
  const [items, setItems] = useState<TimetableItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    fetch("/api/university/timetable", { cache: "no-store" })
      .then(async (response) => {
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(data.error || "Timetable could not be loaded.");
        if (active) setItems(Array.isArray(data.items) ? data.items : []);
      })
      .catch((reason) => { if (active) setError(reason instanceof Error ? reason.message : "Timetable could not be loaded."); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);
  return <main className="page-shell student-page">
    <header className="student-top"><a className="brand" href="/"><span className="brand-mark">P</span><span>PDUSU<span className="brand-light">LIBRARY</span></span></a><a className="back-link" href="/dashboard">Student dashboard</a></header>
    <section className="student-welcome"><span className="eyebrow">EXAMINATION SCHEDULE</span><h1>Timetable.</h1><p>Check published examination dates, subjects and official timetable documents.</p></section>
    {loading && <p className="empty-state">Loading timetable…</p>}
    {error && <p className="form-message" role="alert">{error}</p>}
    {!loading && !error && !items.length && <p className="empty-state">No active examination timetable has been published.</p>}
    <section className="timetable-list">{items.map((item) => <article className="timetable-card" key={item.id}>
      <div><span className="eyebrow">{[item.course, item.semester].filter(Boolean).join(" · ") || "UNIVERSITY EXAM"}</span><h2>{item.title}</h2>
      {item.subject && <p>{item.subject}</p>}</div>
      <dl><div><dt>Exam date</dt><dd>{item.examDate || "To be announced"}</dd></div><div><dt>Time</dt><dd>{item.examTime || "As per official schedule"}</dd></div><div><dt>Venue</dt><dd>{item.venue || "As per admit card"}</dd></div></dl>
      {item.pdfUrl && <a className="notice-link" href={item.pdfUrl} target="_blank" rel="noreferrer">View official timetable ↗</a>}
    </article>)}</section>
  </main>;
}
