"use client";

import { useCallback, useEffect, useState } from "react";
import { onAuthStateChanged } from "firebase/auth";
import { firebaseAuth } from "@/lib/firebase/client";

type QueueItem = {
  queueId: string; rollNo: string; yearPart: string; resultType: string;
  status: string; attempts: number; lastError: string; updatedAt: string | null;
};
type NotificationItem = {
  outputId: string; rollNo: string; yearPart: string;
  whatsapp: { status: string; attempts: number; lastError: string };
  telegram: { status: string; attempts: number; lastError: string };
  updatedAt: string | null;
};
type MonitorData = {
  source: {
    automaticCheckingPaused: boolean;
    updatedAt: string | null;
    approvedSources: Array<{ formKey: string; formUrl: string; source: string }>;
  };
  queueCounts: Record<string, number>;
  notificationCounts: Record<string, number>;
  queueItems: QueueItem[];
  notifications: NotificationItem[];
  deadLetters: NotificationItem[];
};

const pretty = (value: string) => value.replace(/_/g, " ");

export default function AdminResultAlertsPage() {
  const [data, setData] = useState<MonitorData | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const api = useCallback(async (method = "GET", payload?: Record<string, unknown>) => {
    const user = firebaseAuth().currentUser;
    if (!user) throw new Error("Please sign in as an administrator.");
    const token = await user.getIdToken();
    const response = await fetch("/api/admin/result-alerts/monitor", {
      method,
      headers: { authorization: "Bearer " + token, ...(payload ? { "content-type": "application/json" } : {}) },
      body: payload ? JSON.stringify(payload) : undefined,
      cache: "no-store"
    });
    const result = await response.json().catch(() => ({})) as Record<string, unknown>;
    if (!response.ok) throw new Error(String(result.error || "Result-alert operation failed."));
    return result;
  }, []);

  const load = useCallback(async () => {
    try {
      const result = await api();
      setData(result as unknown as MonitorData);
      setError("");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not load result-alert monitoring.");
    }
  }, [api]);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(firebaseAuth(), (user) => {
      if (!user) window.location.replace("/login");
      else void load();
    });
    return unsubscribe;
  }, [load]);

  async function act(method: string, payload: Record<string, unknown>, success: string) {
    setBusy(true); setError(""); setMessage("");
    try {
      await api(method, payload);
      setMessage(success);
      await load();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Operation failed.");
    } finally { setBusy(false); }
  }

  if (!data && !error) return <main className="page-shell"><p>Loading result-alert operations…</p></main>;

  return (
    <main className="page-shell student-page">
      <a className="back-link" href="/admin">← Admin console</a>
      <section className="student-welcome">
        <span className="eyebrow">RESULT ENGINE / OPERATIONS</span>
        <h1>Result-alert monitoring.</h1>
        <p>Review result queue health, WhatsApp and Telegram delivery, and failed notifications. Student identifiers are visible only to authorized administrators.</p>
      </section>
      {error && <p className="form-message" role="alert">{error}</p>}
      {message && <p className="form-message" role="status">{message}</p>}
      {data && <>
        <section className="result-form-card">
          <div className="section-intro">
            <div><span className="eyebrow">SOURCE CONTROL</span><h2>Automatic result checks</h2></div>
            <button className="button button-quiet" disabled={busy} onClick={() => void act("PATCH", { automaticCheckingPaused: !data.source.automaticCheckingPaused }, data.source.automaticCheckingPaused ? "Automatic checks resumed." : "Automatic checks paused.")}>
              {data.source.automaticCheckingPaused ? "Resume checks" : "Pause checks"}
            </button>
          </div>
          <p>Current state: <b>{data.source.automaticCheckingPaused ? "Paused" : "Running"}</b>. Pausing affects new automatic checks; it does not cancel in-flight worker requests.</p>
          <div className="section-intro"><h2>Approved result sources</h2></div>
          <div className="student-links">
            {data.source.approvedSources.map((source) => <article key={source.formKey}>
              <span>{source.source.replace(/-/g, " ")}</span>
              <h2>{source.formKey}</h2>
              <p>{source.formUrl}</p>
            </article>)}
            {data.source.approvedSources.length === 0 && <p className="empty-state">No approved result form sources were loaded.</p>}
          </div>
        </section>

        <section className="student-links">
          <article><span>QUEUE SNAPSHOT</span><h2>{Object.values(data.queueCounts).reduce((a, b) => a + b, 0)}</h2><p>{Object.entries(data.queueCounts).map(([key, value]) => pretty(key) + ": " + value).join(" · ") || "No queue records in the recent sample."}</p></article>
          <article><span>NOTIFICATION SNAPSHOT</span><h2>{data.notifications.length}</h2><p>{Object.entries(data.notificationCounts).map(([key, value]) => key.replace(":", " / ") + ": " + value).join(" · ") || "No result notifications in the recent sample."}</p></article>
          <article><span>DEAD LETTERS</span><h2>{data.deadLetters.length}</h2><p>Failed notifications requiring review. Counts reflect the latest 250 result outputs.</p></article>
        </section>

        <div className="section-intro"><h2>Dead-letter notifications</h2><button className="button button-quiet" onClick={() => void load()} disabled={busy}>Refresh</button></div>
        <section className="student-links">
          {data.deadLetters.map((item) => <article key={item.outputId}>
            <span>{item.rollNo} · {item.yearPart}</span>
            <h2>Notification needs review</h2>
            {(["whatsapp", "telegram"] as const).map((channel) => {
              const state = item[channel];
              return state.status === "dead_letter" ? <div key={channel}>
                <p><b>{channel.toUpperCase()}</b> · {pretty(state.status)} · {state.attempts} attempts</p>
                {state.lastError && <p>{state.lastError}</p>}
                <button className="button button-primary" disabled={busy} onClick={() => void act("POST", { action: "retry_notification", id: item.outputId, channel }, channel.toUpperCase() + " notification queued for retry.")}>Retry {channel}</button>
              </div> : null;
            })}
          </article>)}
          {data.deadLetters.length === 0 && <p className="empty-state">No dead-letter notifications in the latest 250 result outputs.</p>}
        </section>

        <div className="section-intro"><h2>Result queue</h2></div>
        <section className="student-links">
          {data.queueItems.map((item) => <article key={item.queueId}>
            <span>{item.rollNo} · {item.resultType}</span>
            <h2>{item.yearPart}</h2>
            <p>{pretty(item.status)} · {item.attempts} attempts</p>
            {item.lastError && <p>{item.lastError}</p>}
            {["failed", "failed_retrying", "not_found"].includes(item.status) && <button className="button button-primary" disabled={busy} onClick={() => void act("POST", { action: "retry_queue", id: item.queueId }, "Result check returned to the queue.")}>Retry result check</button>}
          </article>)}
          {data.queueItems.length === 0 && <p className="empty-state">No result queue records.</p>}
        </section>
      </>}
    </main>
  );
}
