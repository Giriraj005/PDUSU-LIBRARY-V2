"use client";

import { useCallback, useEffect, useState } from "react";
import { onAuthStateChanged } from "firebase/auth";
import { firebaseAuth } from "@/lib/firebase/client";

type QueueItem = { queueId: string; rollNo: string; yearPart: string; resultType: string; captchaSessionActive: boolean };

export default function AdminCaptchaPage() {
  const [items, setItems] = useState<QueueItem[]>([]);
  const [active, setActive] = useState<QueueItem | null>(null);
  const [sessionId, setSessionId] = useState("");
  const [image, setImage] = useState("");
  const [captchaText, setCaptchaText] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const api = useCallback(async (payload?: Record<string, unknown>) => {
    const user = firebaseAuth().currentUser;
    if (!user) throw new Error("Please sign in as an administrator.");
    const token = await user.getIdToken();
    const response = await fetch("/api/admin/result-alerts/captcha", {
      method: payload ? "POST" : "GET",
      headers: { authorization: "Bearer " + token, ...(payload ? { "content-type": "application/json" } : {}) },
      body: payload ? JSON.stringify(payload) : undefined,
      cache: "no-store"
    });
    const data = await response.json() as Record<string, unknown>;
    if (!response.ok) throw new Error(String(data.error || "CAPTCHA operation failed."));
    return data;
  }, []);

  const load = useCallback(async () => {
    try {
      const data = await api();
      setItems(Array.isArray(data.items) ? data.items as QueueItem[] : []);
      setError("");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not load CAPTCHA queue.");
    }
  }, [api]);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(firebaseAuth(), (user) => {
      if (!user) window.location.replace("/login");
      else void load();
    });
    return unsubscribe;
  }, [load]);

  async function start(item: QueueItem) {
    setBusy(true); setError(""); setMessage(""); setActive(item); setImage(""); setSessionId(""); setCaptchaText("");
    try {
      const data = await api({ action: "start", queueId: item.queueId });
      if (data.state === "awaiting_captcha") {
        setSessionId(String(data.sessionId || ""));
        setImage(String(data.imageBase64 || ""));
      } else {
        setMessage(String(data.message || "Queue item updated."));
        setActive(null);
        await load();
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not start CAPTCHA.");
    } finally { setBusy(false); }
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!active || !sessionId) return;
    setBusy(true); setError(""); setMessage("");
    try {
      const data = await api({ action: "submit", queueId: active.queueId, sessionId, text: captchaText });
      if (data.state === "captcha_rejected") {
        setImage(String(data.imageBase64 || ""));
        setCaptchaText("");
        setMessage("CAPTCHA was not accepted. Try the refreshed image.");
      } else if (data.state === "done") {
        setMessage(String(data.message || "Result queued."));
        setActive(null); setImage(""); setSessionId("");
        await load();
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not submit CAPTCHA.");
    } finally { setBusy(false); }
  }

  async function close() {
    if (!active) return;
    setBusy(true);
    try { await api({ action: "close", queueId: active.queueId, sessionId }); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "Could not close session."); }
    finally { setActive(null); setImage(""); setSessionId(""); setCaptchaText(""); setBusy(false); }
  }

  return (
    <main className="page-shell student-page">
      <a className="back-link" href="/admin">← Admin console</a>
      <section className="student-welcome">
        <span className="eyebrow">HUMAN-IN-THE-LOOP VERIFICATION</span>
        <h1>Result CAPTCHA queue.</h1>
        <p>Only an authorized administrator can open and submit CAPTCHA sessions for the existing result worker.</p>
      </section>
      {error && <p className="form-message" role="alert">{error}</p>}
      {message && <p className="form-message" role="status">{message}</p>}
      {active && image && (
        <section className="result-form-card">
          <h2>{active.rollNo} · {active.yearPart}</h2>
          <p>Enter the characters shown by the official university portal.</p>
          <img alt="University result CAPTCHA" src={"data:image/png;base64," + image} style={{ display: "block", maxWidth: "100%", height: "auto", margin: "16px 0", border: "1px solid #d7dce5", borderRadius: 8 }} />
          <form onSubmit={submit}>
            <label>CAPTCHA text<input autoComplete="off" value={captchaText} onChange={(event) => setCaptchaText(event.target.value)} minLength={2} maxLength={12} required /></label>
            <button className="button button-primary full-width" disabled={busy || !sessionId}>{busy ? "Please wait…" : "Submit CAPTCHA"}</button>
          </form>
          <button type="button" className="text-button" onClick={close} disabled={busy}>Close session</button>
        </section>
      )}
      <div className="section-intro"><h2>Waiting for manual verification</h2><button className="button button-quiet" onClick={() => void load()} disabled={busy}>Refresh queue</button></div>
      <section className="student-links">
        {items.map((item) => (
          <article key={item.queueId}>
            <span>ROLL NO. {item.rollNo}</span>
            <h2>{item.yearPart}</h2>
            <p>{item.resultType} · {item.captchaSessionActive ? "Session already active" : "Awaiting CAPTCHA"}</p>
            <button className="button button-primary" onClick={() => void start(item)} disabled={busy || Boolean(active)}>{busy ? "Please wait…" : "Open CAPTCHA ↗"}</button>
          </article>
        ))}
      </section>
      {items.length === 0 && <p className="empty-state">No registrations are waiting for CAPTCHA.</p>}
    </main>
  );
}
