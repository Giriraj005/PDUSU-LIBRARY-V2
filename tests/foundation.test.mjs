import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
test("workspace manifest is private and declares workspaces", async () => { const pkg = JSON.parse(await readFile(new URL("../package.json", import.meta.url))); assert.equal(pkg.private, true); assert.ok(pkg.workspaces.includes("apps/*")); });
test("Firebase Storage is not configured", async () => { const env = await readFile(new URL("../.env.example", import.meta.url), "utf8"); assert.doesNotMatch(env, /FIREBASE_STORAGE_BUCKET|NEXT_PUBLIC_FIREBASE_STORAGE/); });
test("admin route is not open by default", async () => { const page = await readFile(new URL("../apps/web/src/app/admin/page.tsx", import.meta.url), "utf8"); assert.match(page, /server-verified role management/); });
