import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

async function source(path) {
  return readFile(new URL("../" + path, import.meta.url), "utf8");
}

test("public university endpoints return only published notice and timetable content", async () => {
  const notices = await source("apps/web/src/app/api/university/notices/route.ts");
  const timetable = await source("apps/web/src/app/api/university/timetable/route.ts");
  assert.match(notices, /data\.published === true \|\| data\.status === "published"/);
  assert.match(timetable, /data\.active === true \|\| data\.published === true \|\| data\.status === "published"/);
  assert.doesNotMatch(notices, /userId|ownerUid|rollNo|dateOfBirth/);
  assert.doesNotMatch(timetable, /userId|ownerUid|rollNo|dateOfBirth/);
  assert.match(notices, /safeHttps/);
  assert.match(timetable, /safeHttps/);
});

test("community public responses omit account identifiers and private questions are not exposed", async () => {
  const route = await source("apps/web/src/app/api/community/doubts/route.ts");
  const replies = await source("apps/web/src/app/api/community/doubts/[id]/replies/route.ts");
  assert.match(route, /data\.published === true \|\| data\.status === "published" \|\| data\.status === "approved"/);
  assert.match(route, /verifyRequestIdToken/);
  assert.match(route, /status: "pending", published: false/);
  assert.doesNotMatch(route, /ownerUid:|email:|phone:|rollNo:/);
  assert.match(replies, /question\.exists/);
  assert.match(replies, /data\.published === true/);
  assert.match(replies, /data\.status === "published"/);
  assert.match(replies, /status: "pending", published: false/);
});

test("helpdesk reads are owner-scoped and admin updates require server-side authorization", async () => {
  const student = await source("apps/web/src/app/api/helpdesk/tickets/route.ts");
  const admin = await source("apps/web/src/app/api/admin/helpdesk/route.ts");
  assert.match(student, /verifyRequestIdToken/);
  assert.match(student, /where\("uid", "==", token\.uid\)/);
  assert.match(student, /where\("userId", "==", token\.uid\)/);
  assert.match(student, /hasAdminAccess\(token\)/);
  assert.match(admin, /requireAdmin\(request\)/);
  assert.match(admin, /\["open", "in_progress", "resolved", "closed"\]/);
});

test("university publishing and community moderation are protected by requireAdmin", async () => {
  const university = await source("apps/web/src/app/api/admin/university/route.ts");
  const moderation = await source("apps/web/src/app/api/admin/community/route.ts");
  assert.equal((university.match(/requireAdmin\(request\)/g) || []).length, 3);
  assert.equal((moderation.match(/requireAdmin\(request\)/g) || []).length, 2);
  assert.match(university, /Links must be valid HTTPS URLs/);
  assert.match(moderation, /\["published", "rejected", "pending"\]/);
  assert.match(moderation, /communityDoubtReplies/);
  assert.match(moderation, /kind === "reply"/);
});

test("PWA service worker caches only public pages and never caches authenticated APIs or screens", async () => {
  const worker = await source("apps/web/public/sw.js");
  const layout = await source("apps/web/src/app/layout.tsx");
  const manifest = await source("apps/web/public/manifest.webmanifest");
  assert.match(worker, /PUBLIC_NAVIGATION = new Set\(\["\/", "\/notices", "\/timetable"\]\)/);
  assert.match(worker, /PRIVATE_PREFIXES/);
  assert.match(worker, /if \(request\.method !== "GET"\) return/);
  assert.match(worker, /url\.pathname\.startsWith\(prefix \+ "\/"\)/);
  assert.match(layout, /PwaRegister/);
  assert.match(manifest, /"display": "standalone"/);
  assert.match(manifest, /pdusu\.svg/);
});

test("student and admin dashboards expose the Phase 4 student-service routes", async () => {
  const dashboard = await source("apps/web/src/app/dashboard/dashboard-home.tsx");
  const admin = await source("apps/web/src/app/admin/admin-console.tsx");
  for (const route of ["/notices", "/timetable", "/community", "/helpdesk"]) assert.ok(dashboard.includes('href="' + route + '"'));
  for (const route of ["/admin/university", "/admin/community", "/admin/helpdesk"]) assert.ok(admin.includes('href="' + route + '"'));
});
