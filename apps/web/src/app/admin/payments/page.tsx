"use client";

import { useEffect, useState } from "react";
import { onAuthStateChanged } from "firebase/auth";
import { firebaseAuth } from "@/lib/firebase/client";

type Reservation = {
  kind: string; orderId: string; userId: string; reference: string;
  amount: number; createdAt: string | null;
};

type Payment = {
  orderId: string; userId: string; userEmail: string; title: string;
  purchaseType: string; status: string; currency: string; realAmount: number;
  finalAmount: number; couponDiscount: number; referralDiscount: number;
  creditsUsed: number; couponCode: string; referralCode: string;
  razorpayPaymentId: string; lastFailedPaymentId: string; lastPaymentAttemptStatus: string;
  lastPaymentAttemptFailedAt: string | null; purchaseId: string; createdAt: string | null; paidAt: string | null;
};

const money = (amount: number, currency: string) => new Intl.NumberFormat("en-IN", {
  style: "currency", currency: currency || "INR", maximumFractionDigits: 2
}).format(Number.isFinite(amount) ? amount : 0);

export default function AdminPaymentsPage() {
  const [payments, setPayments] = useState<Payment[]>([]);
  const [reservations, setReservations] = useState<Reservation[]>([]);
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
      setReservations(Array.isArray(result.reservations) ? result.reservations : []);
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
        <>
        <article className="student-welcome">
          <h2>Outstanding checkout reservations</h2>
          <p>{reservations.length} reservation records currently remain in the coupon/referral-credit reservation collections.</p>
          <p><strong>Important:</strong> reservations are not released automatically. An order may still be payable after a delay; releasing a reservation without a provider-confirmed terminal state could break coupon caps or referral-credit accounting.</p>
          {reservations.length > 0 && (
            <ul>
              {reservations.map((reservation) => (
                <li key={reservation.kind + ":" + reservation.orderId}>
                  {reservation.kind.replace(/_/g, " ")} · Order {reservation.orderId} · User {reservation.userId || "—"} · {reservation.reference || "—"}{reservation.amount > 0 ? " · ₹" + reservation.amount : ""} · {reservation.createdAt ? new Date(reservation.createdAt).toLocaleString() : "date unavailable"}
                </li>
              ))}
            </ul>
          )}
        </article>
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
              {payment.lastFailedPaymentId && <p><small>{payment.status === "paid" ? "Earlier failed attempt (later payment captured): " : "Last failed attempt: "}{payment.lastFailedPaymentId} · {payment.lastPaymentAttemptFailedAt ? new Date(payment.lastPaymentAttemptFailedAt).toLocaleString() : "time unavailable"}{payment.status === "paid" ? "" : " · Reservations retained while the order may be retried"}</small></p>}
              <p><small>Created: {payment.createdAt ? new Date(payment.createdAt).toLocaleString() : "—"} · Paid: {payment.paidAt ? new Date(payment.paidAt).toLocaleString() : "—"}</small></p>
            </article>
          ))}
        </section>
        </>
      )}
    </main>
  );
}
