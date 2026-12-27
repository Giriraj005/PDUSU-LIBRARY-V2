"use client";

import { useState } from "react";
import { firebaseAuth } from "@/lib/firebase/client";

declare global {
  interface Window {
    Razorpay?: new (options: Record<string, unknown>) => { open: () => void };
  }
}

type Props = { packageId: string; packageType?: string; title: string; onSuccess?: () => void | Promise<void> };
type PriceSummary = {
  listPrice: number;
  couponDiscount: number;
  referralDiscount: number;
  creditsUsed: number;
  finalAmount: number;
};

async function loadCheckout(): Promise<void> {
  if (window.Razorpay) return;
  await new Promise<void>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>('script[data-razorpay-checkout="true"]');
    if (existing) {
      existing.addEventListener("load", () => resolve(), { once: true });
      existing.addEventListener("error", () => reject(new Error("Payment checkout could not load.")), { once: true });
      return;
    }
    const script = document.createElement("script");
    script.src = "https://checkout.razorpay.com/v1/checkout.js";
    script.async = true;
    script.dataset.razorpayCheckout = "true";
    script.onload = () => resolve();
    script.onerror = () => reject(new Error("Payment checkout could not load."));
    document.body.appendChild(script);
  });
}

const money = (amount: number) => new Intl.NumberFormat("en-IN", {
  style: "currency", currency: "INR", maximumFractionDigits: 2
}).format(Number.isFinite(amount) ? amount : 0);

export default function PackagePurchaseButton({ packageId, packageType, title, onSuccess }: Props) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [couponCode, setCouponCode] = useState("");
  const [referralCode, setReferralCode] = useState("");
  const [creditsUsed, setCreditsUsed] = useState("0");
  const [summary, setSummary] = useState<PriceSummary | null>(null);

  async function purchase() {
    const user = firebaseAuth().currentUser;
    if (!user) {
      window.location.assign("/login");
      return;
    }
    setBusy(true); setMessage(""); setError(""); setSummary(null);
    try {
      const token = await user.getIdToken();
      await loadCheckout();
      if (!window.Razorpay) throw new Error("Payment checkout is unavailable.");
      const purchaseType = packageType === "compulsory" ? "compulsoryPackage" : "subjectPackage";
      const orderResponse = await fetch("/api/payments/order", {
        method: "POST",
        headers: { authorization: "Bearer " + token, "content-type": "application/json" },
        body: JSON.stringify({
          packageId,
          purchaseType,
          couponCode: couponCode.trim(),
          referralCode: referralCode.trim(),
          creditsUsed: Math.max(0, Math.floor(Number(creditsUsed) || 0))
        }),
        cache: "no-store"
      });
      const order = await orderResponse.json() as {
        orderId?: string; amount?: number; currency?: string; keyId?: string;
        error?: string; summary?: PriceSummary;
      };
      if (!orderResponse.ok || !order.orderId || !order.keyId) throw new Error(order.error || "Could not create payment order.");
      setSummary(order.summary || null);

      const checkout = new window.Razorpay({
        key: order.keyId,
        amount: order.amount,
        currency: order.currency || "INR",
        name: "PDUSU-LIBRARY",
        description: title,
        order_id: order.orderId,
        prefill: { email: user.email || "" },
        theme: { color: "#173f35" },
        handler: async (payment: { razorpay_order_id: string; razorpay_payment_id: string; razorpay_signature: string }) => {
          try {
            const verifyToken = await user.getIdToken(true);
            const response = await fetch("/api/payments/verify", {
              method: "POST",
              headers: { authorization: "Bearer " + verifyToken, "content-type": "application/json" },
              body: JSON.stringify(payment),
              cache: "no-store"
            });
            const result = await response.json() as { success?: boolean; error?: string };
            if (!response.ok || !result.success) throw new Error(result.error || "Payment verification failed.");
            setMessage("Payment verified. Your package access is now active.");
            await onSuccess?.();
          } catch (reason) {
            setError(reason instanceof Error ? reason.message : "Payment verification failed. Keep your payment ID for support.");
          } finally {
            setBusy(false);
          }
        },
        modal: { ondismiss: () => setBusy(false) }
      });
      checkout.open();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Unable to start checkout.");
      setBusy(false);
    }
  }

  return (
    <div className="book-access-wrap">
      <div className="auth-card">
        <label>
          Coupon code
          <input
            type="text" autoComplete="off" maxLength={80} value={couponCode}
            onChange={(event) => {
              const value = event.target.value;
              setCouponCode(value);
              if (value.trim()) setReferralCode("");
              setSummary(null);
            }}
            disabled={busy || Boolean(referralCode.trim())}
            placeholder="Enter coupon code"
          />
        </label>
        <label>
          Referral code
          <input
            type="text" autoComplete="off" maxLength={80} value={referralCode}
            onChange={(event) => {
              const value = event.target.value;
              setReferralCode(value);
              if (value.trim()) setCouponCode("");
              setSummary(null);
            }}
            disabled={busy || Boolean(couponCode.trim())}
            placeholder="Enter a friend's referral code"
          />
        </label>
        <label>
          Use referral credits (₹)
          <input
            type="number" inputMode="numeric" min="0" step="1" max="100000"
            value={creditsUsed}
            onChange={(event) => { setCreditsUsed(event.target.value); setSummary(null); }}
            disabled={busy}
          />
        </label>
        <p className="fine-print">Coupon and referral codes cannot be combined. Referral credits can be used with either. Discounts and available credits are checked securely by the server.</p>
        {summary && (
          <div className="form-message" role="status">
            <p>List price: {money(summary.listPrice)}</p>
            {summary.couponDiscount > 0 && <p>Coupon discount: −{money(summary.couponDiscount)}</p>}
            {summary.referralDiscount > 0 && <p>Referral discount: −{money(summary.referralDiscount)}</p>}
            {summary.creditsUsed > 0 && <p>Referral credits: −{money(summary.creditsUsed)}</p>}
            <p><strong>Payable: {money(summary.finalAmount)}</strong></p>
          </div>
        )}
        <button type="button" className="book-access-button" onClick={purchase} disabled={busy}>
          {busy ? "Preparing secure checkout…" : "Buy package ↗"}
        </button>
      </div>
      {message && <p className="form-message" role="status">{message}</p>}
      {error && <p className="form-message" role="alert">{error}</p>}
    </div>
  );
}
