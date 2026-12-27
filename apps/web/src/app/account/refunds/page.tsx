"use client";

import { useEffect, useState } from "react";
import { onAuthStateChanged } from "firebase/auth";
import { firebaseAuth } from "@/lib/firebase/client";

type RefundOrder = {
  orderId: string; title: string; amount: number; currency: string; paymentId: string;
  paidAt: string | null;
  refundRequest: null | {
    status: string; reason: string; adminNote: string; createdAt: string | null; updatedAt: string | null;
    razorpayRefundId: string; manualRefundAmount: number; manualRefundRecordedAt: string | null;
  };
};

const statusLabel = (value: string) => value.replace(/_/g, " ");
const money = (amount: number, currency: string) => new Intl.NumberFormat("en-IN", {
  style: "currency", currency: currency || "INR", maximumFractionDigits: 2
}).format(Number.isFinite(amount) ? amount : 0);

export default function AccountRefundsPage() {
  const [orders, setOrders] = useState<RefundOrder[]>([]);
  const [reason, setReason] = useState<Record<string, string>>({});
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [loading, setLoading] = useState(true);

  async function load(user: import("firebase/auth").User) {
    try {
      const token = await user.getIdToken();
      const response = await fetch("/api/payments/refund-requests", { headers: { authorization: "Bearer " + token }, cache: "no-store" });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || "Unable to load payment orders.");
      setOrders(Array.isArray(result.orders) ? result.orders : []);
      setError("");
    } catch (e) { setError(e instanceof Error ? e.message : "Unable to load payment orders."); }
    finally { setLoading(false); }
  }

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(firebaseAuth(), (user) => {
      if (!user) { window.location.replace("/login"); return; }
      void load(user);
    });
    return () => unsubscribe();
  }, []);

  async function submit(orderId: string) {
    const user = firebaseAuth().currentUser;
    if (!user) return;
    setBusy(orderId); setError(""); setMessage("");
    try {
      const token = await user.getIdToken();
      const response = await fetch("/api/payments/refund-requests", {
        method: "POST", headers: { authorization: "Bearer " + token, "content-type": "application/json" },
        body: JSON.stringify({ orderId, reason: reason[orderId] || "" })
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || "Request could not be submitted.");
      setMessage("Your refund request has been submitted for manual review.");
      await load(user);
    } catch (e) { setError(e instanceof Error ? e.message : "Request could not be submitted."); }
    finally { setBusy(""); }
  }

  return (
    <main className="page-shell student-page">
      <a className="back-link" href="/dashboard">← Student dashboard</a>
      <section className="student-welcome">
        <span className="eyebrow">ACCOUNT / PAYMENTS</span>
        <h1>Refund requests</h1>
        <p>Submit a request for a successfully paid order. Every request is reviewed manually; submission does not guarantee approval or a refund. Your library access is not changed by this request.</p>
      </section>
      {message && <p role="status">{message}</p>}
      {error && <p role="alert">{error}</p>}
      {loading && <p>Loading your paid orders…</p>}
      {!loading && orders.length === 0 && <p>No paid orders are available for refund review.</p>}
      <section className="student-links" aria-label="Paid orders">
        {orders.map((order) => (
          <article className="student-welcome" key={order.orderId}>
            <h2>{order.title}</h2>
            <p><strong>{money(order.amount, order.currency)}</strong> · Paid {order.paidAt ? new Date(order.paidAt).toLocaleString() : "date unavailable"}</p>
            <p><small>Order: {order.orderId} · Payment: {order.paymentId || "—"}</small></p>
            {order.refundRequest ? (
              <div>
                <p><strong>Request status:</strong> {statusLabel(order.refundRequest.status)}</p>
                <p><strong>Your reason:</strong> {order.refundRequest.reason}</p>
                {order.refundRequest.adminNote && <p><strong>Admin update:</strong> {order.refundRequest.adminNote}</p>}
                {order.refundRequest.razorpayRefundId && <p><strong>Refund recorded:</strong> {order.refundRequest.razorpayRefundId} · {money(order.refundRequest.manualRefundAmount, order.currency)}{order.refundRequest.manualRefundRecordedAt ? " · " + new Date(order.refundRequest.manualRefundRecordedAt).toLocaleString() : ""}</p>}
              </div>
            ) : (
              <div>
                <label htmlFor={"reason-" + order.orderId}>Why are you requesting a refund?</label>
                <textarea id={"reason-" + order.orderId} value={reason[order.orderId] || ""} maxLength={1000} rows={3}
                  onChange={(event) => setReason((prior) => ({ ...prior, [order.orderId]: event.target.value }))} />
                <button className="button button-primary" disabled={busy === order.orderId} onClick={() => void submit(order.orderId)}>
                  {busy === order.orderId ? "Submitting…" : "Submit for review"}
                </button>
              </div>
            )}
          </article>
        ))}
      </section>
    </main>
  );
}
