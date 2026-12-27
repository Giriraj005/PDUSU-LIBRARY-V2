"use client";

import { useEffect, useState } from "react";
import { onAuthStateChanged } from "firebase/auth";
import { firebaseAuth } from "@/lib/firebase/client";

type Payment = {
  orderId: string; userId: string; userEmail: string; title: string;
  purchaseType: string; status: string; currency: string; realAmount: number;
  finalAmount: number; couponDiscount: number; referralDiscount: number;
  creditsUsed: number; couponCode: string; referralCode: string;
  razorpayPaymentId: string; purchaseId: string; createdAt: string | null; paidAt: string | null;
};

const money = (amount: number, currency: string) => new Intl.NumberFormat("en-IN", {
  style: "currency", currency: currency || "INR", maximumFractionDigits: 2
}).format(Number.isFinite(amount) ? amount : 0);

export default function AdminPaymentsPage() {
  const [payments, setPayments] = useState<Payment[]>([]);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const [message, setMessage] = useState("");

  async function load(user: import("firebase/auth").User) {
    try {
      const token = await user.getIdToken();
      const response = await fetch("/api/admin/payments", {
        headers: { authorization: "Bearer " + token }, cache: "no-store"
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || "Unable to load payment records.");
      setPayments(Array.isArray(result.payments) ? result.payments : []);
      setState("ready");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Unable to load payment records.");
      setState("error");
    }
  }

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(firebaseAuth(), (user) => {
      if (!user) { window.location.replace("/login"); return; }
      void load(user);
    });
    return () => unsubscribe();
  }, []);

  return (
    <main className="page-shell student-page">
      <a className="back-link" href="/admin">← Admin console</a>
      <section className="student-welcome">
        <span className="eyebrow">ADMIN / PAYMENTS</span>
        <h1>Payment ledger</h1>
        <p>Read-only view of the latest 100 payment orders, discounts and fulfillment status. This screen does not issue refunds or change student access.</p>
        <button className="button button-primary" onClick={() => {
          const user = firebaseAuth().currentUser;
          if (user) { setState("loading"); void load(user); }
        }}>Refresh records</button>
      </section>
      {state === "loading" && <p>Loading payment records…</p>}
      {state === "error" && <p role="alert">{message}</p>}
      {state === "ready" && (
        <section className="student-links" aria-label="Payment records">
          {payments.length === 0 && <p>No payment orders found.</p>}
          {payments.map((payment) => (
            <article key={payment.orderId} className="student-welcome">
              <div className="eyebrow">{payment.status.toUpperCase()} · {payment.purchaseType}</div>
              <h2>{payment.title}</h2>
              <p>{payment.userEmail || payment.userId}</p>
              <p><strong>{money(payment.finalAmount, payment.currency)}</strong> <span>· List price {money(payment.realAmount, payment.currency)}</span></p>
              {(payment.couponDiscount > 0 || payment.referralDiscount > 0 || payment.creditsUsed > 0) && (
                <p>Coupon: {money(payment.couponDiscount, payment.currency)} · Referral: {money(payment.referralDiscount, payment.currency)} · Credits: {money(payment.creditsUsed, payment.currency)}</p>
              )}
              <p><small>Order: {payment.orderId}</small></p>
              {payment.razorpayPaymentId && <p><small>Razorpay payment: {payment.razorpayPaymentId}</small></p>}
              <p><small>Created: {payment.createdAt ? new Date(payment.createdAt).toLocaleString() : "—"} · Paid: {payment.paidAt ? new Date(payment.paidAt).toLocaleString() : "—"}</small></p>
            </article>
          ))}
        </section>
      )}
    </main>
  );
}
