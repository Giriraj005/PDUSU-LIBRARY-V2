import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  initializeTestEnvironment,
  assertFails,
  assertSucceeds
} from "@firebase/rules-unit-testing";
import {
  collection,
  doc,
  getDoc,
  setDoc,
  updateDoc,
  addDoc
} from "firebase/firestore";

let env;
before(async () => {
  const rules = await readFile(new URL("../firestore.rules", import.meta.url), "utf8");
  env = await initializeTestEnvironment({
    projectId: "demo-pdusu-library-v2",
    firestore: { rules, host: "127.0.0.1", port: 8080 }
  });
});
after(async () => { await env?.cleanup(); });

test("public book reads are limited to published, non-sensitive metadata", async () => {
  await env.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    await setDoc(doc(db, "books", "public"), { title: "Public notes", published: true });
    await setDoc(doc(db, "books", "private"), { title: "Private notes", published: true, driveUrl: "https://drive.google.com/private" });
    await setDoc(doc(db, "books", "draft"), { title: "Draft", published: false });
  });
  const student = env.authenticatedContext("student-1").firestore();
  await assertSucceeds(getDoc(doc(student, "books", "public")));
  await assertFails(getDoc(doc(student, "books", "private")));
  await assertFails(getDoc(doc(student, "books", "draft")));
});

test("users can edit only their own safe profile fields, never role or referral balances", async () => {
  const student = env.authenticatedContext("student-1", { email: "student@example.com", email_verified: true }).firestore();
  await assertSucceeds(setDoc(doc(student, "users", "student-1"), {
    uid: "student-1", email: "student@example.com", name: "Student"
  }));
  await assertSucceeds(updateDoc(doc(student, "users", "student-1"), { name: "Updated Student" }));
  await assertFails(updateDoc(doc(student, "users", "student-1"), { referralCredits: 500 }));
  await assertFails(updateDoc(doc(student, "users", "student-1"), { role: "admin" }));
  await assertFails(updateDoc(doc(student, "users", "student-1"), { email: "other@example.com" }));
  await assertFails(getDoc(doc(student, "users", "student-2")));
});

test("only an owner or admin can read a purchase and clients cannot write purchases", async () => {
  await env.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), "purchases", "purchase-1"), { userId: "student-1", status: "approved" });
  });
  const owner = env.authenticatedContext("student-1").firestore();
  const other = env.authenticatedContext("student-2").firestore();
  await assertSucceeds(getDoc(doc(owner, "purchases", "purchase-1")));
  await assertFails(getDoc(doc(other, "purchases", "purchase-1")));
  await assertFails(updateDoc(doc(owner, "purchases", "purchase-1"), { status: "approved" }));
});

test("notification owners can mark read but cannot alter content or ownership", async () => {
  await env.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), "notifications", "notice-1"), {
      userId: "student-1", title: "Payment received", message: "Approved", read: false
    });
  });
  const owner = env.authenticatedContext("student-1").firestore();
  await assertSucceeds(updateDoc(doc(owner, "notifications", "notice-1"), { read: true }));
  await assertFails(updateDoc(doc(owner, "notifications", "notice-1"), { message: "Changed" }));
  await assertFails(updateDoc(doc(owner, "notifications", "notice-1"), { userId: "student-2" }));
});

test("result registration PII is not directly readable by students", async () => {
  await env.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), "result_registrations", "reg-1"), {
      ownerUid: "student-1", rollNo: "12345", dateOfBirth: "01/01/2000"
    });
  });
  const student = env.authenticatedContext("student-1").firestore();
  await assertFails(getDoc(doc(student, "result_registrations", "reg-1")));
  const admin = env.authenticatedContext("admin-1", { admin: true }).firestore();
  await assertSucceeds(getDoc(doc(admin, "result_registrations", "reg-1")));
});

test("published notices are public while drafts remain private", async () => {
  await env.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), "notices", "published"), { title: "Notice", status: "published" });
    await setDoc(doc(context.firestore(), "notices", "draft"), { title: "Draft", status: "draft" });
  });
  const student = env.authenticatedContext("student-1").firestore();
  await assertSucceeds(getDoc(doc(student, "notices", "published")));
  await assertFails(getDoc(doc(student, "notices", "draft")));
});

test("CAB location and preference documents enforce the previously defined schema", async () => {
  const student = env.authenticatedContext("student-1").firestore();
  await assertSucceeds(setDoc(doc(student, "cabAlertUsers/student-1/locations/home"), {
    uid: "student-1", label: "Home", latitude: 27.2, longitude: 75.8,
    source: "manual", accuracyMeters: 5, updatedAt: new Date()
  }));
  await assertFails(setDoc(doc(student, "cabAlertUsers/student-1/locations/random"), {
    uid: "student-1", label: "Other", latitude: 27.2, longitude: 75.8,
    source: "manual", accuracyMeters: 5, updatedAt: new Date()
  }));
  await assertFails(setDoc(doc(student, "cabAlertUsers/student-1/locations/boarding"), {
    uid: "student-1", label: "Invalid latitude", latitude: 127.2, longitude: 75.8,
    source: "manual", accuracyMeters: 5, updatedAt: new Date()
  }));
  await assertSucceeds(setDoc(doc(student, "cabAlertUsers/student-1/settings/preferences"), {
    uid: "student-1", pickupSequence: ["home", "boarding"],
    alertStages: [15, 5, 3, 1], updatedAt: new Date()
  }));
  await assertFails(setDoc(doc(student, "cabAlertUsers/student-1/settings/wrong-id"), {
    uid: "student-1", pickupSequence: ["home", "boarding"],
    alertStages: [15, 5, 3, 1], updatedAt: new Date()
  }));
  await assertFails(setDoc(doc(student, "cabAlertUsers/student-1/settings/preferences"), {
    uid: "student-1", pickupSequence: ["home", "boarding"],
    alertStages: [15, 10, 5], updatedAt: new Date()
  }));
});

test("unknown collections are denied by default", async () => {
  const student = env.authenticatedContext("student-1").firestore();
  await assertFails(getDoc(doc(student, "unreviewedCollection", "document")));
  await assertFails(addDoc(collection(student, "unreviewedCollection"), { anything: true }));
});


test("administrator access uses a verified allowlisted email or server-issued admin claim", async () => {
  await env.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), "sessions", "session-1"), { uid: "student-1" });
  });
  const verifiedAdmin = env.authenticatedContext("admin-email", {
    email: "admin@pdsu.ac.in", email_verified: true
  }).firestore();
  const unverifiedAdmin = env.authenticatedContext("admin-email-2", {
    email: "admin@pdsu.ac.in", email_verified: false
  }).firestore();
  const claimedAdmin = env.authenticatedContext("admin-claim", { admin: true }).firestore();
  await assertSucceeds(getDoc(doc(verifiedAdmin, "sessions", "session-1")));
  await assertFails(getDoc(doc(unverifiedAdmin, "sessions", "session-1")));
  await assertSucceeds(getDoc(doc(claimedAdmin, "sessions", "session-1")));
});

test("community replies cannot be created for another account or rewritten by a different owner", async () => {
  const owner = env.authenticatedContext("student-1").firestore();
  const other = env.authenticatedContext("student-2").firestore();
  await assertSucceeds(setDoc(doc(owner, "communityDoubtReplies", "reply-1"), {
    userId: "student-1", message: "Helpful answer", createdAt: new Date()
  }));
  await assertFails(updateDoc(doc(other, "communityDoubtReplies", "reply-1"), {
    message: "Hijacked reply"
  }));
  await assertFails(setDoc(doc(other, "communityDoubtReplies", "reply-2"), {
    userId: "student-1", message: "Spoofed owner", createdAt: new Date()
  }));
});


test("public community posts do not expose student UID or contact details", async () => {
  await env.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    await setDoc(doc(db, "communityDoubts", "private-owner"), {
      userId: "student-1", question: "A student question", published: true
    });
    await setDoc(doc(db, "communityDoubts", "public-safe"), {
      question: "A moderated public question", published: true
    });
  });
  const student = env.authenticatedContext("student-2").firestore();
  const owner = env.authenticatedContext("student-1").firestore();
  await assertFails(getDoc(doc(student, "communityDoubts", "private-owner")));
  await assertSucceeds(getDoc(doc(owner, "communityDoubts", "private-owner")));
  await assertSucceeds(getDoc(doc(student, "communityDoubts", "public-safe")));
});


test("refund audit events are private to administrators", async () => {
  await env.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), "refundRequestEvents", "event-1"), {
      orderId: "order-1", status: "under_review", adminNote: "Checking documents"
    });
  });
  const student = env.authenticatedContext("student-1").firestore();
  const admin = env.authenticatedContext("admin-1", { admin: true }).firestore();
  await assertFails(getDoc(doc(student, "refundRequestEvents", "event-1")));
  await assertSucceeds(getDoc(doc(admin, "refundRequestEvents", "event-1")));
});


test("referral code ownership records are not directly accessible to students", async () => {
  await env.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), "referralCodes", "AB12CD34EF"), {
      uid: "student-1", referralCode: "AB12CD34EF"
    });
  });
  const student = env.authenticatedContext("student-1").firestore();
  const admin = env.authenticatedContext("admin-1", { admin: true }).firestore();
  await assertFails(getDoc(doc(student, "referralCodes", "AB12CD34EF")));
  await assertSucceeds(getDoc(doc(admin, "referralCodes", "AB12CD34EF")));
});


test("failed payment attempt audit events are administrator-only", async () => {
  await env.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), "paymentFailureEvents", "payment-1"), {
      orderId: "order-1", paymentId: "payment-1", status: "failed_attempt"
    });
  });
  const student = env.authenticatedContext("student-1").firestore();
  const admin = env.authenticatedContext("admin-1", { admin: true }).firestore();
  await assertFails(getDoc(doc(student, "paymentFailureEvents", "payment-1")));
  await assertFails(setDoc(doc(student, "paymentFailureEvents", "forged"), { status: "failed_attempt" }));
  await assertSucceeds(getDoc(doc(admin, "paymentFailureEvents", "payment-1")));
  await assertSucceeds(setDoc(doc(admin, "paymentFailureEvents", "admin-event"), { status: "failed_attempt" }));
});

test("refund requests are private to their owner and cannot be client-written", async () => {
  await env.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), "refundRequests", "order-1"), {
      orderId: "order-1", userId: "student-1", status: "requested"
    });
  });
  const owner = env.authenticatedContext("student-1").firestore();
  const other = env.authenticatedContext("student-2").firestore();
  const admin = env.authenticatedContext("admin-1", { admin: true }).firestore();
  await assertSucceeds(getDoc(doc(owner, "refundRequests", "order-1")));
  await assertFails(getDoc(doc(other, "refundRequests", "order-1")));
  await assertFails(setDoc(doc(owner, "refundRequests", "order-2"), {
    orderId: "order-2", userId: "student-1", status: "requested"
  }));
  await assertSucceeds(getDoc(doc(admin, "refundRequests", "order-1")));
});


test("timetable documents must be explicitly active or published for student reads", async () => {
  await env.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    await setDoc(doc(db, "examTimetables", "published"), { title: "Exam schedule", published: true });
    await setDoc(doc(db, "examTimetables", "draft"), { title: "Draft schedule", active: false, status: "draft" });
    await setDoc(doc(db, "examTimetables", "implicit"), { title: "Unpublished by omission" });
  });
  const student = env.authenticatedContext("student-1").firestore();
  const admin = env.authenticatedContext("admin-1", { admin: true }).firestore();
  await assertSucceeds(getDoc(doc(student, "examTimetables", "published")));
  await assertFails(getDoc(doc(student, "examTimetables", "draft")));
  await assertFails(getDoc(doc(student, "examTimetables", "implicit")));
  await assertSucceeds(getDoc(doc(admin, "examTimetables", "draft")));
});

test("helpdesk ticket records are never directly readable or writable by students", async () => {
  await env.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), "helpDeskQueries", "ticket-1"), { uid: "student-1", title: "Private support" });
  });
  const student = env.authenticatedContext("student-1").firestore();
  const admin = env.authenticatedContext("admin-1", { admin: true }).firestore();
  await assertFails(getDoc(doc(student, "helpDeskQueries", "ticket-1")));
  await assertFails(setDoc(doc(student, "helpDeskQueries", "ticket-2"), { uid: "student-1", title: "Forged" }));
  await assertSucceeds(getDoc(doc(admin, "helpDeskQueries", "ticket-1")));
});


test("legacy catalogue collections retain their existing active-default behavior", async () => {
  await env.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    await setDoc(doc(db, "combos", "legacy-active"), { title: "Legacy combo" });
    await setDoc(doc(db, "coreSubjects", "legacy-active"), { title: "Legacy core subject" });
    await setDoc(doc(db, "subjectPacks", "legacy-active"), { title: "Legacy subject pack" });
  });
  const student = env.authenticatedContext("student-1").firestore();
  await assertSucceeds(getDoc(doc(student, "combos", "legacy-active")));
  await assertSucceeds(getDoc(doc(student, "coreSubjects", "legacy-active")));
  await assertSucceeds(getDoc(doc(student, "subjectPacks", "legacy-active")));
});
