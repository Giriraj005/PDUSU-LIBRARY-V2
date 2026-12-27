"use client";

import { useEffect, useState } from "react";
import { onAuthStateChanged, type User } from "firebase/auth";
import { firebaseAuth } from "@/lib/firebase/client";

type Option = { label: string; value: string; yearPart: string };
type Registration = { trackingId: string; status: string; message: string };
type StatusResult = { status: string; resultFound: boolean; updatedAt: string | null; officialPortal: string };

export default function ResultAlertForm() {
  const [user, setUser] = useState<User | null>(null);
  const [options, setOptions] = useState<Option[]>([]);
  const [studentName, setStudentName] = useState("");
  const [rollNo, setRollNo] = useState("");
  const [mobile, setMobile] = useState("");
  const [dateOfBirth, setDateOfBirth] = useState("");
  const [yearPart, setYearPart] = useState("");
  const [resultType, setResultType] = useState("MAIN");
  const [consentWhatsAppResult, setConsentWhatsAppResult] = useState(false);
  const [consentTelegramGroup, setConsentTelegramGroup] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [registration, setRegistration] = useState<Registration | null>(null);
  const [statusResult, setStatusResult] = useState<StatusResult | null>(null);
  const [statusBusy, setStatusBusy] = useState(false);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(firebaseAuth(), (currentUser) => {
      setUser(currentUser);
      if (!currentUser) window.location.replace("/login");
    });
    fetch("/api/result-alerts/options")
      .then((response) => response.json())
      .then((data: { options?: Option[] }) => {
        const next = data.options || [];
        setOptions(next);
        if (next.length) setYearPart(next[0].value);
      })
      .catch(() => setError("Course options could not be loaded. Please refresh the page."));
    return unsubscribe;
  }, []);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!user) return;
    setBusy(true);
    setError("");
    setRegistration(null);
    try {
      const token = await user.getIdToken();
      const response = await fetch("/api/result-alerts/register", {
        method: "POST",
        headers: { authorization: "Bearer " + token, "content-type": "application/json" },
        body: JSON.stringify({ studentName, rollNo, mobile, dateOfBirth, yearPart, resultType, consentWhatsAppResult, consentTelegramGroup })
      });
      const data = await response.json() as Registration & { error?: string };
      if (!response.ok) throw new Error(data.error || "Registration failed.");
      setRegistration(data);
      setStatusResult(null);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Unable to register.");
    } finally {
      setBusy(false);
    }
  }


  async function checkStatus() {
    if (!user || !registration) return;
    setStatusBusy(true);
    setError("");
    try {
      const token = await user.getIdToken();
      const response = await fetch("/api/result-alerts/status?trackingId=" + encodeURIComponent(registration.trackingId), {
        headers: { authorization: "Bearer " + token }, cache: "no-store"
      });
      const data = await response.json() as StatusResult & { error?: string };
      if (!response.ok) throw new Error(data.error || "Could not load status.");
      setStatusResult(data);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Unable to check status.");
    } finally {
      setStatusBusy(false);
    }
  }

  if (!user) return <p>Checking your student account…</p>;

  return (
    <section className="result-form-card">
      <form onSubmit={submit}>
        <div className="form-two-col">
          <label>Student name<input value={studentName} onChange={(event) => setStudentName(event.target.value)} maxLength={100} required /></label>
          <label>University roll number<input value={rollNo} onChange={(event) => setRollNo(event.target.value)} maxLength={24} required /></label>
          <label>Mobile number (optional if WhatsApp is off)<input type="tel" inputMode="numeric" value={mobile} onChange={(event) => setMobile(event.target.value)} maxLength={15} /></label>
          <label>Date of birth<input type="date" value={dateOfBirth} onChange={(event) => setDateOfBirth(event.target.value)} required /></label>
        </div>
        <label>Course / result option<select value={yearPart} onChange={(event) => setYearPart(event.target.value)} required>{options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</select></label>
        <label>Result type<select value={resultType} onChange={(event) => setResultType(event.target.value)}><option value="MAIN">Main result</option><option value="REVAL">Revaluation</option><option value="SUPPLEMENTARY">Supplementary</option><option value="SPECIAL">Special</option></select></label>
        <div className="consent-group">
          <label className="consent-row"><input type="checkbox" checked={consentWhatsAppResult} onChange={(event) => setConsentWhatsAppResult(event.target.checked)} /><span>I agree to receive my result alert on the mobile number provided through WhatsApp (optional).</span></label>
          <label className="consent-row"><input type="checkbox" checked={consentTelegramGroup} onChange={(event) => setConsentTelegramGroup(event.target.checked)} /><span>I separately agree that a generic course-level result notice may be posted in the university Telegram group (optional). No name, roll number, phone number or marks will be shared.</span></label>
        </div>
        <p className="privacy-note">Your roll number, date of birth and contact details are used only to process this result-alert request. Status is visible only from the same signed-in account.</p>
        <button className="button button-primary full-width" type="submit" disabled={busy || options.length === 0}>{busy ? "Submitting…" : "Register for result alerts →"}</button>
      </form>
      {error && <p className="form-message" role="alert">{error}</p>}
      {registration && <div className="registration-success"><b>{registration.message}</b><span>Tracking ID: {registration.trackingId}</span><small>Save this ID. Your status is tied to your signed-in student account.</small><button className="text-button" type="button" onClick={checkStatus} disabled={statusBusy}>{statusBusy ? "Checking…" : "Check current status"}</button>{statusResult && <p className="status-summary">Status: <b>{statusResult.status.replace(/_/g, " ")}</b> · {statusResult.resultFound ? "Result detected" : "Waiting for result"}{statusResult.updatedAt ? " · Updated " + new Date(statusResult.updatedAt).toLocaleString() : ""}</p>}</div>}
    </section>
  );
}
