"use client";

import { useEffect, useState } from "react";
import { onAuthStateChanged } from "firebase/auth";
import { firebaseAuth } from "@/lib/firebase/client";

type RefundRequest = {
  orderId: string; userId: string; userEmail: string; title: string; amount: number;
  currency: string; paymentId: string; reason: string; status: string; adminNote: string;
  razorpayRefundId: string; manualRefundAmount: number; manualRefundRecordedAt: string | null;
  createdAt: string | null;
  events: Array<{ previousStatus: string; status: string; adminNote: string; actorRole: string; actorUid: string; razorpayRefundId?: string; manualRefundAmount?: number; createdAt: string | null }>;
};
const money = (amount: number, currency: string) => new Intl.NumberFormat("en-IN", {
  style: "currency", currency: currency || "INR", maximumFractionDigits: 2
}).format(Number.isFinite(amount) ? amount : 0);
const nextStatuses: Record<string, string[]> = {
  requested: ["under_review", "declined"],
  under_review: ["approved_for_manual_processing", "declined"],
  approved_for_manual_processing: ["manual_refund_recorded"]
};

export default function AdminRefundsPage() {
  const [items, setItems] = useState<RefundRequest[]>([]);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [choices, setChoices] = useState<Record<string, string>>({});
  const [refundIds, setRefundIds] = useState<Record<string, string>>({});
  const [refundAmounts, setRefundAmounts] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [loading, setLoading] = useState(true);

  async function load(user: import("firebase/auth").User) {
    const token = await user.getIdToken();
    const response = await fetch("/api/admin/refund-requests", { headers: { authorization: "Bearer " + token }, cache: "no-store" });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || "Unable to load refund requests.");
    setItems(Array.isArray(result.requests) ? result.requests : []);
  }
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(firebaseAuth(), (user) => {
      if (!user) { window.location.replace("/login"); return; }
      void load(user).catch((e) => setError(e instanceof Error ? e.message : "Unable to load requests.")).finally(() => setLoading(false));
    });
    return () => unsubscribe();
  }, []);

  async function update(orderId: string) {
    const user = firebaseAuth().currentUser;
    if (!user) return;
    setBusy(orderId); setError("");
    try {
      const token = await user.getIdToken();
      const response = await fetch("/api/admin/refund-requests", {
        method: "PATCH", headers: { authorization: "Bearer " + token, "content-type": "application/json" },
        body: JSON.stringify({
          orderId, status: choices[orderId], adminNote: notes[orderId] || "",
          ...(choices[orderId] === "manual_refund_recorded" ? {
            razorpayRefundId: refundIds[orderId] || "",
            manualRefundAmount: Number(refundAmounts[orderId] || 0)
          } : {})
        })
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || "Request could not be updated.");
      await load(user);
    } catch (e) { setError(e instanceof Error ? e.message : "Request could not be updated."); }
    finally { setBusy(""); }
  }

  return (
    <main className="page-shell student-page">
      <a className="back-link" href="/admin">← Admin console</a>
      <section className="student-welcome">
        <span className="eyebrow">ADMIN / PAYMENTS</span>
        <h1>Refund review queue</h1>
        <p>Manual review and record keeping only. No Razorpay refund is initiated and no student access is changed here.</p>
        <button className="button button-primary" onClick={() => {
          const user = firebaseAuth().currentUser;
          if (user) void load(user).catch((e) => setError(e instanceof Error ? e.message : "Refresh failed."));
        }}>Refresh requests</button>
      </section>
      {error && <p role="alert">{error}</p>}
      {loading && <p>Loading refund requests…</p>}
      {!loading && items.length === 0 && <p>No refund requests yet.</p>}
      <section className="student-links" aria-label="Refund requests">
        {items.map((item) => (
          <article className="student-welcome" key={item.orderId}>
            <div className="eyebrow">{item.status.replace(/_/g, " ")}</div>
            <h2>{item.title}</h2>
            <p>{item.userEmail || item.userId} · {money(item.amount, item.currency)}</p>
            <p><small>Order: {item.orderId} · Payment: {item.paymentId}</small></p>
            <p><strong>Student reason:</strong> {item.reason}</p>
            {item.adminNote && <p><strong>Latest admin note:</strong> {item.adminNote}</p>}
            {item.razorpayRefundId && <p><strong>Recorded refund:</strong> {item.razorpayRefundId} · {money(item.manualRefundAmount, item.currency)}{item.manualRefundRecordedAt ? " · " + new Date(item.manualRefundRecordedAt).toLocaleString() : ""}</p>}
            {item.events?.length > 0 && (
              <div>
                <strong>Review history</strong>
                <ul>
                  {item.events.map((event, index) => (
                    <li key={item.orderId + "-event-" + index}>
                      {event.previousStatus ? event.previousStatus.replace(/_/g, " ") + " → " : ""}{event.status.replace(/_/g, " ")} · {event.actorRole} {event.actorUid} · {event.createdAt ? new Date(event.createdAt).toLocaleString() : "time unavailable"} · {event.adminNote}
                      {event.razorpayRefundId ? " · " + event.razorpayRefundId + " · " + money(Number(event.manualRefundAmount || 0), item.currency) : ""}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {(nextStatuses[item.status] || []).length > 0 && (
              <div>
                <label htmlFor={"status-" + item.orderId}>Next status</label>
                <select id={"status-" + item.orderId} value={choices[item.orderId] || ""} onChange={(event) => setChoices((prior) => ({ ...prior, [item.orderId]: event.target.value }))}>
                  <option value="">Choose status</option>
                  {nextStatuses[item.status].map((status) => <option key={status} value={status}>{status.replace(/_/g, " ")}</option>)}
                </select>
                {choices[item.orderId] === "manual_refund_recorded" && (
                  <>
                    <label htmlFor={"refund-id-" + item.orderId}>Razorpay refund ID (required)</label>
                    <input id={"refund-id-" + item.orderId} value={refundIds[item.orderId] || ""} maxLength={80} placeholder="rfnd_…" onChange={(event) => setRefundIds((prior) => ({ ...prior, [item.orderId]: event.target.value.trim() }))} />
                    <label htmlFor={"refund-amount-" + item.orderId}>Actual amount refunded ({item.currency})</label>
                    <input id={"refund-amount-" + item.orderId} type="number" min="0.01" max={item.amount} step="0.01" value={refundAmounts[item.orderId] ?? String(item.amount)} onChange={(event) => setRefundAmounts((prior) => ({ ...prior, [item.orderId]: event.target.value }))} />
                  </>
                )}
                <label htmlFor={"note-" + item.orderId}>Admin update shown to the student (required)</label>
                <textarea id={"note-" + item.orderId} rows={3} maxLength={1000} value={notes[item.orderId] || ""} onChange={(event) => setNotes((prior) => ({ ...prior, [item.orderId]: event.target.value }))} />
                <button className="button button-primary" disabled={busy === item.orderId || !choices[item.orderId] || (choices[item.orderId] === "manual_refund_recorded" && (!refundIds[item.orderId] || !(Number(refundAmounts[item.orderId] ?? item.amount) > 0) || Number(refundAmounts[item.orderId] ?? item.amount) > item.amount))} onClick={() => void update(item.orderId)}>
                  {busy === item.orderId ? "Saving…" : "Save review update"}
                </button>
              </div>
            )}
          </article>
        ))}
      </section>
    </main>
  );
}
