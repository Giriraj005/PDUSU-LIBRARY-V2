"use client";

import { useEffect, useState } from "react";
import { firebaseAuth } from "@/lib/firebase/client";

type ReaderContent = { contentType: "html"; title: string; content: string };

export default function BookAccessButton({ bookId }: { bookId: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [title, setTitle] = useState("Study material");
  const [pdfUrl, setPdfUrl] = useState("");
  const [html, setHtml] = useState("");

  useEffect(() => {
    return () => { if (pdfUrl) URL.revokeObjectURL(pdfUrl); };
  }, [pdfUrl]);

  async function openResource() {
    const user = firebaseAuth().currentUser;
    if (!user) {
      window.location.assign("/login");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const token = await user.getIdToken();
      const response = await fetch("/api/library/content?bookId=" + encodeURIComponent(bookId), {
        headers: { authorization: "Bearer " + token },
        cache: "no-store"
      });
      if (!response.ok) {
        const result = await response.json().catch(() => ({})) as { error?: string };
        throw new Error(result.error || "This resource is not available to your account.");
      }
      if ((response.headers.get("content-type") || "").includes("application/pdf")) {
        const blob = await response.blob();
        const nextUrl = URL.createObjectURL(blob);
        setHtml("");
        setPdfUrl((oldUrl) => {
          if (oldUrl) URL.revokeObjectURL(oldUrl);
          return nextUrl;
        });
      } else {
        const result = await response.json() as ReaderContent;
        if (result.contentType !== "html") throw new Error("Unsupported content format.");
        setTitle(result.title || "Study material");
        setHtml(result.content || "");
        setPdfUrl((oldUrl) => {
          if (oldUrl) URL.revokeObjectURL(oldUrl);
          return "";
        });
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Unable to open this resource.");
    } finally {
      setBusy(false);
    }
  }

  const isOpen = Boolean(pdfUrl || html);
  return (
    <div className="book-access-wrap">
      <button type="button" className="book-access-button" onClick={openResource} disabled={busy}>
        {busy ? "Checking access…" : "Open resource ↗"}
      </button>
      {error && <p className="book-access-error" role="alert">{error}</p>}
      {isOpen && (
        <div className="reader-backdrop" role="presentation" onClick={() => { setPdfUrl((old) => { if (old) URL.revokeObjectURL(old); return ""; }); setHtml(""); }}>
          <section className="reader-dialog" role="dialog" aria-modal="true" aria-label={title} onClick={(event) => event.stopPropagation()}>
            <header className="reader-header"><strong>{title}</strong><button type="button" onClick={() => { setPdfUrl((old) => { if (old) URL.revokeObjectURL(old); return ""; }); setHtml(""); }}>Close</button></header>
            {pdfUrl ? <iframe className="reader-frame" src={pdfUrl} title={title} /> : <iframe className="reader-frame" srcDoc={html} title={title} sandbox="" />}
          </section>
        </div>
      )}
    </div>
  );
}
