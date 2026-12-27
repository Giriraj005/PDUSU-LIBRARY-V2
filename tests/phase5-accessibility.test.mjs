import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

async function source(path) { return readFile(new URL("../" + path, import.meta.url), "utf8"); }

test("global layout provides a skip link, main-content target and document language", async () => {
  const layout = await source("apps/web/src/app/layout.tsx");
  assert.match(layout, /<html lang="en">/);
  assert.match(layout, /className="skip-link"/);
  assert.match(layout, /href="#main-content"/);
  assert.match(layout, /id="main-content" tabIndex=\{-1\}/);
});

test("global styles expose visible focus, usable controls and reduced-motion support", async () => {
  const css = await source("apps/web/src/app/globals.css");
  assert.match(css, /:focus-visible/);
  assert.match(css, /outline:3px solid/);
  assert.match(css, /min-height:44px/);
  assert.match(css, /prefers-reduced-motion:reduce/);
  assert.match(css, /\.skip-link:focus/);
});

test("new student workflows use semantic headings, labels and status/error announcements", async () => {
  const pages = await Promise.all([
    source("apps/web/src/app/notices/page.tsx"),
    source("apps/web/src/app/timetable/page.tsx"),
    source("apps/web/src/app/community/page.tsx"),
    source("apps/web/src/app/helpdesk/page.tsx")
  ]);
  for (const page of pages) {
    assert.match(page, /<main/);
    assert.match(page, /<h1/);
  }
  assert.match(pages[2], /<label>/);
  assert.match(pages[2], /role="status"/);
  assert.match(pages[2], /role="alert"/);
  assert.match(pages[3], /<label>/);
  assert.match(pages[3], /role="status"/);
  assert.match(pages[3], /role="alert"/);
});

test("admin content workflows provide labelled controls and actionable publication states", async () => {
  const pages = await Promise.all([
    source("apps/web/src/app/admin/university/page.tsx"),
    source("apps/web/src/app/admin/community/page.tsx"),
    source("apps/web/src/app/admin/helpdesk/page.tsx")
  ]);
  for (const page of pages) {
    assert.match(page, /<main/);
    assert.match(page, /<h1/);
  }
  assert.match(pages[0], /<label/);
  assert.match(pages[0], /Publish immediately/);
  assert.match(pages[1], /Approve & publish/);
  assert.match(pages[1], /Approve reply/);
  assert.match(pages[1], /Reject/);
  assert.match(pages[2], /<label/);
  assert.match(pages[2], /Team response/);
});
