"use client";

import { useEffect, useMemo, useState } from "react";
import BookAccessButton from "./book-access-button";
import LibraryPurchaseButton from "./purchase-button";

type Offer = { id: string; itemType: "combo" | "unitBundle"; title: string; price: number; stream: string; semester: string; medium: string; subject?: string; resourceCount: number };

type Book = {
  id: string;
  title?: string;
  subject?: string;
  category?: string;
  stream?: string;
  streams?: string[];
  semester?: string | number;
  medium?: string;
  mediums?: string[];
  price?: number | string;
  hasVideo?: boolean;
  youtubeUrl?: string;
  unitNumber?: string | number;
  description?: string;
  hasSecureAsset?: boolean;
  hasYtPassword?: boolean;
};

export default function LibraryBrowser() {
  const [books, setBooks] = useState<Book[]>([]);
  const [offers, setOffers] = useState<Offer[]>([]);
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    fetch("/api/library/offers", { cache: "no-store" })
      .then(async (response) => response.ok ? response.json() as Promise<{ offers: Offer[] }> : { offers: [] })
      .then((data) => { if (active) setOffers(data.offers || []); })
      .catch(() => {});
    fetch("/api/library/books", { cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) throw new Error("The existing library could not be loaded.");
        return response.json() as Promise<{ books: Book[] }>;
      })
      .then((data) => { if (active) setBooks(data.books || []); })
      .catch((reason) => { if (active) setError(reason instanceof Error ? reason.message : "Unable to load library."); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  const filtered = useMemo(() => {
    const term = query.trim().toLowerCase();
    if (!term) return books;
    return books.filter((book) => [book.title, book.subject, book.category, book.stream, ...(book.streams || []), book.semester, book.description]
      .some((value) => String(value || "").toLowerCase().includes(term)));
  }, [books, query]);

  return (
    <main className="page-shell">
      <a className="back-link" href="/dashboard">← Student dashboard</a>
      <section className="student-welcome"><span className="eyebrow">EXISTING FIRESTORE LIBRARY</span><h1>Study library.</h1><p>Browse the material already stored in your PDUSU library database.</p></section>
      <label className="library-search"><span>Search your library</span><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search by title, subject, course or semester…" /></label>
      {loading && <p>Loading existing library records…</p>}
      {error && <p className="form-message" role="alert">{error}</p>}
      {!loading && !error && <p className="library-count">{filtered.length} resources found</p>}
      <section className="library-grid">
        {filtered.map((book) => (
          <article className="library-card" key={book.id}>
            <div className="library-card-top"><span>{book.category || "STUDY MATERIAL"}</span><span>{book.price && Number(book.price) > 0 ? "₹" + book.price : "FREE"}</span></div>
            <h2>{book.title || "Untitled resource"}</h2>
            <p>{book.subject || book.description || "University learning material"}</p>
            <div className="library-meta">{[book.stream || (book.streams || []).join(" / "), book.semester ? "Semester " + book.semester : "", book.medium || (book.mediums || []).join(" / "), book.unitNumber ? "Unit " + book.unitNumber : ""].filter(Boolean).join(" · ")}</div>
            <div className="library-flags">{book.hasSecureAsset && <span>Protected content</span>}{book.hasVideo && <span>Video available</span>}{book.hasYtPassword && <span>Access code required</span>}</div>
            {book.youtubeUrl && <a className="book-access-button" href={book.youtubeUrl} target="_blank" rel="noopener noreferrer">Watch class video ↗</a>}
            {book.hasSecureAsset && <BookAccessButton bookId={book.id} requiresCode={book.category === "YT" && book.hasYtPassword === true} />}
            {book.hasSecureAsset === true && Number(book.price || 0) > 0 && book.category !== "YT" && <LibraryPurchaseButton itemType="book" title={book.title || "Study material"} payload={{ bookId: book.id, stream: book.stream || (book.streams || [])[0] || "", semester: String(book.semester || ""), medium: book.medium || (book.mediums || [])[0] || "" }} />}
          </article>
        ))}
      </section>
      {!loading && !error && filtered.length === 0 && <p className="empty-state">No matching resources. Try another search.</p>}
    </main>
  );
}
