"use client";

import { useEffect, useState } from "react";
import { onAuthStateChanged, signOut, type User } from "firebase/auth";
import { firebaseAuth } from "@/lib/firebase/client";

type Profile = {
  uid: string; email: string | null; displayName: string | null; isAdmin: boolean;
  referralCode: string | null; referralCredits: number; referralCount: number;
};

export default function DashboardHome() {
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [copyMessage, setCopyMessage] = useState("");

  useEffect(() => {
    let active = true;
    let unsubscribe = () => {};
    try {
      unsubscribe = onAuthStateChanged(firebaseAuth(), async (currentUser) => {
        if (!active) return;
        setUser(currentUser);
        if (!currentUser) {
          window.location.replace("/login");
          return;
        }
        try {
          const token = await currentUser.getIdToken();
          const response = await fetch("/api/me", { headers: { authorization: "Bearer " + token }, cache: "no-store" });
          if (!response.ok) throw new Error("Your account could not be verified. Please sign in again.");
          const data = (await response.json()) as Profile;
          if (active) setProfile(data);
        } catch (reason) {
          if (active) setError(reason instanceof Error ? reason.message : "Unable to load your profile.");
        } finally {
          if (active) setLoading(false);
        }
      });
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Firebase configuration is incomplete.");
      setLoading(false);
    }
    return () => { active = false; unsubscribe(); };
  }, []);

  async function logout() {
    await signOut(firebaseAuth());
    window.location.assign("/");
  }

  async function copyReferralCode() {
    if (!profile?.referralCode) return;
    try {
      await navigator.clipboard.writeText(profile.referralCode);
      setCopyMessage("Referral code copied.");
    } catch {
      setCopyMessage("Your referral code is " + profile.referralCode);
    }
  }

  if (loading) return <main className="page-shell"><p>Loading your student space…</p></main>;
  if (!user) return <main className="page-shell"><p>Redirecting to sign in…</p></main>;

  return (
    <main className="page-shell student-page">
      <header className="student-top"><a className="brand" href="/"><span className="brand-mark">P</span><span>PDUSU<span className="brand-light">LIBRARY</span></span></a><button className="button button-quiet" onClick={logout}>Sign out</button></header>
      <section className="student-welcome"><span className="eyebrow">YOUR STUDENT SPACE</span><h1>Welcome{profile?.displayName ? ", " + profile.displayName : ""}.</h1><p>{profile?.email || user.email || "Your student account"} · One place for your learning and university updates.</p></section>
      {error && <p className="form-message" role="alert">{error}</p>}
      <section className="student-links">
        <a href="/library"><span>01 / LEARNING</span><h2>Digital library</h2><p>Find books, notes, subject material and learning resources.</p><b>Open library ↗</b></a>
        <a href="/packages"><span>02 / PURCHASE</span><h2>Subject packages</h2><p>Browse published packages and purchase securely through Razorpay.</p><b>Explore packages ↗</b></a>
        <a href="/results"><span>02 / UNIVERSITY</span><h2>Result alerts</h2><p>Manage your university result alert registration.</p><b>View result alerts ↗</b></a>
        <a href="/account/refunds"><span>03 / ACCOUNT</span><h2>Refund requests</h2><p>Submit and track a manual review request for a paid order.</p><b>View refund requests ↗</b></a>
        <a href="/notices"><span>03 / UPDATES</span><h2>University notices</h2><p>Keep up with notices and academic announcements.</p><b>View notices ↗</b></a>
        {profile?.isAdmin && <a href="/admin"><span>04 / MANAGEMENT</span><h2>Admin console</h2><p>Manage content and platform operations.</p><b>Open admin ↗</b></a>}
      </section>
      <section className="student-welcome">
        <span className="eyebrow">REFER & EARN</span>
        <h2>Your referral code</h2>
        <p><strong>{profile?.referralCode || "Preparing your code…"}</strong></p>
        <p>Available credits: ₹{profile?.referralCredits ?? 0} · Successful referrals: {profile?.referralCount ?? 0}</p>
        <button type="button" className="button button-quiet" onClick={() => void copyReferralCode()} disabled={!profile?.referralCode}>Copy referral code</button>
        {copyMessage && <p className="form-message" role="status">{copyMessage}</p>}
      </section>
    </main>
  );
}
