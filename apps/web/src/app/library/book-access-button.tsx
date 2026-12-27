"use client";

import { useEffect, useState } from "react";
import { firebaseAuth } from "@/lib/firebase/client";

type ReaderContent = { contentType: "html"; title: string; content: string };

export default function BookAccessButton({ bookId, requiresCode = false }: { bookId: string; requiresCode?: boolean }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [title, setTitle] = useState("Study material");
  const [pdfUrl, setPdfUrl] = useState("");
  const [html, setHtml] = useState("");
  const [showCode, setShowCode] = useState(false);
  const [code, setCode] = useState("");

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
        if (response.status === 403 && requiresCode) {
          setShowCode(true);
          setError("Enter the six-digit class access code to continue.");
          return;
        }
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

  async function verifyCode() {
    const user = firebaseAuth().currentUser;
    if (!user) { window.location.assign("/login"); return; }
    if (!/^\\d{6}$/.test(code.trim())) {
      setError("Enter the six-digit access code.");
      return;
    }
    setBusy(true); setError("");
    try {
      const token = await user.getIdToken();
      const response = await fetch("/api/library/yt-password/verify", {
        method: "POST",
        headers: { authorization: "Bearer " + token, "content-type": "application/json" },
        body: JSON.stringify({ bookId, password: code.trim() }),
        cache: "no-store"
      });
      const result = await response.json().catch(() => ({})) as { error?: string; success?: boolean };
      if (!response.ok || !result.success) throw new Error(result.error || "Access code could not be verified.");
      setShowCode(false); setCode("");
      await openResource();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Access code verification failed.");
    } finally { setBusy(false); }
  }

  const isOpen = Boolean(pdfUrl || html);
  return (
    <div className="book-access-wrap">
      <button type="button" className="book-access-button" onClick={openResource} disabled={busy}>
        {busy ? "Checking access…" : "Open resource ↗"}
      </button>
      {error && <p className="book-access-error" role="alert">{error}</p>}
      {showCode && (
        <div className="book-access-code">
          <label>Six-digit class access code<input inputMode="numeric" autoComplete="one-time-code" value={code} onChange={(event) => setCode(event.target.value.replace(/\\D/g, "").slice(0, 6))} maxLength={6} /></label>
          <button type="button" className="book-access-button" onClick={verifyCode} disabled={busy || code.length !== 6}>{busy ? "Verifying…" : "Verify code and open"}</button>
        </div>
      )}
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
