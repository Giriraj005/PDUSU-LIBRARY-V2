"use client";

import { useEffect, useState, type FormEvent } from "react";
import { onAuthStateChanged } from "firebase/auth";
import { firebaseAuth } from "@/lib/firebase/client";

type Coupon = {
  id: string; code: string; discountType: "flat" | "percent"; discountValue: number;
  maxUses: number; usedCount: number; reservedCount: number;
  oneUsePerUser: boolean; active: boolean; expiresAt: string | null;
  createdAt: string | null;
};

type FormState = {
  code: string; discountType: "flat" | "percent"; discountValue: string;
  maxUses: string; expiresAt: string; oneUsePerUser: boolean; active: boolean;
};

const emptyForm: FormState = {
  code: "", discountType: "flat", discountValue: "", maxUses: "0",
  expiresAt: "", oneUsePerUser: true, active: true
};

function localDateTime(value: string | null): string {
  if (!value) return "";
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "";
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

export default function AdminCouponsPage() {
  const [coupons, setCoupons] = useState<Coupon[]>([]);
  const [form, setForm] = useState<FormState>(emptyForm);
  const [editingId, setEditingId] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  async function request(path: string, method = "GET", body?: unknown) {
    const user = firebaseAuth().currentUser;
    if (!user) throw new Error("Sign in is required.");
    const token = await user.getIdToken();
    const response = await fetch(path, {
      method,
      headers: {
        authorization: "Bearer " + token,
        ...(body ? { "content-type": "application/json" } : {})
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
      cache: "no-store"
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || "Coupon operation failed.");
    return result;
  }

  async function load() {
    setLoading(true);
    try {
      const result = await request("/api/admin/coupons");
      setCoupons(Array.isArray(result.coupons) ? result.coupons : []);
      setError("");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Unable to load coupons.");
    } finally { setLoading(false); }
  }

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(firebaseAuth(), (user) => {
      if (!user) { window.location.replace("/login"); return; }
      void load();
    });
    return () => unsubscribe();
  }, []);

  function edit(coupon: Coupon) {
    setEditingId(coupon.id);
    setForm({
      code: coupon.code,
      discountType: coupon.discountType,
      discountValue: String(coupon.discountValue),
      maxUses: String(coupon.maxUses),
      expiresAt: localDateTime(coupon.expiresAt),
      oneUsePerUser: coupon.oneUsePerUser,
      active: coupon.active
    });
    setMessage("");
    setError("");
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true); setError(""); setMessage("");
    try {
      const payload = {
        code: form.code.trim().toUpperCase().replace(/\s+/g, ""),
        discountType: form.discountType,
        discountValue: Number(form.discountValue),
        maxUses: Number(form.maxUses),
        expiresAt: form.expiresAt ? new Date(form.expiresAt).toISOString() : null,
        oneUsePerUser: form.oneUsePerUser,
        active: form.active,
        ...(editingId ? { couponId: editingId } : {})
      };
      await request("/api/admin/coupons", editingId ? "PATCH" : "POST", payload);
      setMessage(editingId ? "Coupon updated." : "Coupon created.");
      setEditingId("");
      setForm(emptyForm);
      await load();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Coupon could not be saved.");
    } finally { setBusy(false); }
  }

  async function toggle(coupon: Coupon) {
    setBusy(true); setError(""); setMessage("");
    try {
      await request("/api/admin/coupons", "PATCH", {
        couponId: coupon.id,
        code: coupon.code,
        discountType: coupon.discountType,
        discountValue: coupon.discountValue,
        maxUses: coupon.maxUses,
        expiresAt: coupon.expiresAt,
        oneUsePerUser: coupon.oneUsePerUser,
        active: !coupon.active
      });
      setMessage(coupon.active ? "Coupon deactivated." : "Coupon activated.");
      await load();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Coupon status could not be changed.");
    } finally { setBusy(false); }
  }

  return (
    <main className="page-shell student-page">
      <a className="back-link" href="/admin">← Admin console</a>
      <section className="student-welcome">
        <span className="eyebrow">ADMIN / PROMOTIONS</span>
        <h1>Coupon management</h1>
        <p>Create and manage package coupon codes. Usage counts, reserved slots and used-by records are maintained by payment fulfillment and cannot be edited here. Deactivate coupons instead of deleting them.</p>
        <button className="button button-quiet" type="button" onClick={() => void load()} disabled={busy}>Refresh coupons</button>
      </section>

      <section className="auth-card">
        <h2>{editingId ? "Edit coupon" : "Create coupon"}</h2>
        <form onSubmit={save}>
          <label>
            Coupon code
            <input value={form.code} maxLength={40} autoComplete="off" required
              onChange={(event) => setForm((prior) => ({ ...prior, code: event.target.value.toUpperCase().replace(/\s+/g, "") }))} />
          </label>
          <label>
            Discount type
            <select value={form.discountType} onChange={(event) => setForm((prior) => ({ ...prior, discountType: event.target.value as "flat" | "percent" }))}>
              <option value="flat">Flat amount (₹)</option>
              <option value="percent">Percentage (%)</option>
            </select>
          </label>
          <label>
            Discount value
            <input type="number" min="0.01" max={form.discountType === "percent" ? 100 : 100000} step="0.01"
              value={form.discountValue} required onChange={(event) => setForm((prior) => ({ ...prior, discountValue: event.target.value }))} />
          </label>
          <label>
            Maximum uses (0 = unlimited)
            <input type="number" min="0" max="10000000" step="1" value={form.maxUses} required
              onChange={(event) => setForm((prior) => ({ ...prior, maxUses: event.target.value }))} />
          </label>
          <label>
            Expiry (optional)
            <input type="datetime-local" value={form.expiresAt}
              onChange={(event) => setForm((prior) => ({ ...prior, expiresAt: event.target.value }))} />
          </label>
          <label className="checkbox-row">
            <input type="checkbox" checked={form.oneUsePerUser}
              onChange={(event) => setForm((prior) => ({ ...prior, oneUsePerUser: event.target.checked }))} />
            One use per student
          </label>
          <label className="checkbox-row">
            <input type="checkbox" checked={form.active}
              onChange={(event) => setForm((prior) => ({ ...prior, active: event.target.checked }))} />
            Active and available at checkout
          </label>
          <div className="form-actions">
            <button className="button button-primary" type="submit" disabled={busy}>{busy ? "Saving…" : editingId ? "Save changes" : "Create coupon"}</button>
            {editingId && <button className="button button-quiet" type="button" disabled={busy} onClick={() => { setEditingId(""); setForm(emptyForm); }}>Cancel edit</button>}
          </div>
        </form>
        {message && <p className="form-message" role="status">{message}</p>}
        {error && <p className="form-message" role="alert">{error}</p>}
      </section>

      <section className="student-links" aria-label="Coupons">
        <h2>Existing coupons</h2>
        {loading && <p>Loading coupons…</p>}
        {!loading && coupons.length === 0 && <p>No coupons found.</p>}
        {coupons.map((coupon) => (
          <article className="student-welcome" key={coupon.id}>
            <div className="eyebrow">{coupon.active ? "ACTIVE" : "INACTIVE"} · {coupon.discountType.toUpperCase()}</div>
            <h2>{coupon.code}</h2>
            <p><strong>{coupon.discountType === "percent" ? coupon.discountValue + "%" : "₹" + coupon.discountValue}</strong> discount</p>
            <p>Used: {coupon.usedCount} · Reserved: {coupon.reservedCount} · Limit: {coupon.maxUses || "Unlimited"} · One per student: {coupon.oneUsePerUser ? "Yes" : "No"}</p>
            <p>Expires: {coupon.expiresAt ? new Date(coupon.expiresAt).toLocaleString() : "No expiry"}</p>
            <div className="form-actions">
              <button type="button" className="button button-quiet" disabled={busy} onClick={() => edit(coupon)}>Edit</button>
              <button type="button" className="button button-quiet" disabled={busy} onClick={() => void toggle(coupon)}>{coupon.active ? "Deactivate" : "Activate"}</button>
            </div>
          </article>
        ))}
      </section>
    </main>
  );
}
