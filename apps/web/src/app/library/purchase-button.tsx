"use client";

import { useState } from "react";
import { firebaseAuth } from "@/lib/firebase/client";

declare global {
  interface Window {
    Razorpay?: new (options: Record<string, unknown>) => { open: () => void };
  }
}
type ItemType = "book" | "combo" | "unitBundle";
type Props = {
  itemType: ItemType;
  title: string;
  payload: Record<string, string>;
  onSuccess?: () => void | Promise<void>;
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
export default function LibraryPurchaseButton({ itemType, title, payload, onSuccess }: Props) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  async function purchase() {
    const user = firebaseAuth().currentUser;
    if (!user) { window.location.assign("/login"); return; }
    setBusy(true); setMessage(""); setError("");
    try {
      const token = await user.getIdToken();
      await loadCheckout();
      if (!window.Razorpay) throw new Error("Payment checkout is unavailable.");
      const response = await fetch("/api/payments/order", {
        method: "POST",
        headers: { authorization: "Bearer " + token, "content-type": "application/json" },
        body: JSON.stringify({ itemType, ...payload }),
        cache: "no-store"
      });
      const order = await response.json() as { orderId?: string; amount?: number; currency?: string; keyId?: string; error?: string };
      if (!response.ok || !order.orderId || !order.keyId) throw new Error(order.error || "Could not create payment order.");
      const checkout = new window.Razorpay({
        key: order.keyId, amount: order.amount, currency: order.currency || "INR",
        name: "PDUSU-LIBRARY", description: title, order_id: order.orderId,
        prefill: { email: user.email || "" }, theme: { color: "#173f35" },
        handler: async (payment: { razorpay_order_id: string; razorpay_payment_id: string; razorpay_signature: string }) => {
          try {
            const freshToken = await user.getIdToken(true);
            const verify = await fetch("/api/payments/verify", {
              method: "POST",
              headers: { authorization: "Bearer " + freshToken, "content-type": "application/json" },
              body: JSON.stringify(payment), cache: "no-store"
            });
            const result = await verify.json() as { success?: boolean; error?: string };
            if (!verify.ok || !result.success) throw new Error(result.error || "Payment verification failed.");
            setMessage("Payment verified. Your access is now active.");
            await onSuccess?.();
          } catch (reason) {
            setError(reason instanceof Error ? reason.message : "Verification failed. Keep your payment ID for support.");
          } finally { setBusy(false); }
        },
        modal: { ondismiss: () => setBusy(false) }
      });
      checkout.open();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Unable to start checkout.");
      setBusy(false);
    }
  }
  return <div className="book-access-wrap">
    <button type="button" className="book-access-button" onClick={purchase} disabled={busy}>
      {busy ? "Preparing secure checkout…" : "Buy now ↗"}
    </button>
    {message && <p className="form-message" role="status">{message}</p>}
    {error && <p className="form-message" role="alert">{error}</p>}
  </div>;
}
