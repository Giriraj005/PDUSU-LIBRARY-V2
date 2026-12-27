import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { OFFICIAL_FORMS, resolveOfficialFormUrl, isAllowedBrowserRequest, validateWorkerPayload, safeEqual } from "../security.js";

test("only exact allowlisted official result forms are accepted", () => {
  for (const url of Object.values(OFFICIAL_FORMS)) assert.equal(resolveOfficialFormUrl(url), url);
  for (const url of [
    "http://result26.shekhauniexam.in/NEP_RESULT.aspx",
    "https://evil.example/NEP_RESULT.aspx",
    "https://result26.shekhauniexam.in.evil.example/NEP_RESULT.aspx",
    "https://result26.shekhauniexam.in:8443/NEP_RESULT.aspx",
    "https://user@result26.shekhauniexam.in/NEP_RESULT.aspx",
    "https://result26.shekhauniexam.in/NEP_RESULT.aspx?next=https://evil.example",
    "https://result26.shekhauniexam.in/unknown.aspx"
  ]) assert.throws(() => resolveOfficialFormUrl(url));
});

test("browser requests cannot leave the official HTTPS host or navigate to arbitrary paths", () => {
  const form = OFFICIAL_FORMS.UG_NEP;
  assert.equal(isAllowedBrowserRequest(form, form, true), true);
  assert.equal(isAllowedBrowserRequest("https://result26.shekhauniexam.in/assets/site.css", form, false), true);
  assert.equal(isAllowedBrowserRequest("https://evil.example/steal", form, false), false);
  assert.equal(isAllowedBrowserRequest("http://result26.shekhauniexam.in/NEP_RESULT.aspx", form, true), false);
  assert.equal(isAllowedBrowserRequest("https://result26.shekhauniexam.in/redirect.aspx", form, true), false);
});

test("worker request payload is normalized and strictly validated", () => {
  assert.deepEqual(validateWorkerPayload({ rollNo: "12345", yearPart: "B.A SEMESTER I", formUrl: OFFICIAL_FORMS.UG_NEP }), {
    rollNo: "12345", yearPart: "B.A SEMESTER I", resultType: "MAIN", dob: "", formUrl: OFFICIAL_FORMS.UG_NEP
  });
  assert.throws(() => validateWorkerPayload({ rollNo: "12345", yearPart: "x", formUrl: "https://evil.example" }));
  assert.throws(() => validateWorkerPayload({ rollNo: "../etc/passwd", yearPart: "x", formUrl: OFFICIAL_FORMS.UG_NEP }));
  assert.throws(() => validateWorkerPayload({ rollNo: "12345", yearPart: "x", resultType: "UNSUPPORTED", formUrl: OFFICIAL_FORMS.UG_NEP }));
});

test("service secret comparison rejects empty, mismatched and length-mismatched values", () => {
  assert.equal(safeEqual("secret", "secret"), true);
  assert.equal(safeEqual("", ""), false);
  assert.equal(safeEqual("secret", "secreT"), false);
  assert.equal(safeEqual("short", "longer"), false);
});

test("worker authentication is header-only and the existing singleton Durable Object is preserved", async () => {
  const server = await readFile(new URL("../server.js", import.meta.url), "utf8");
  const entry = await readFile(new URL("../src/index.js", import.meta.url), "utf8");
  const pkg = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8"));
  assert.match(server, /req\.get\("x-worker-secret"\)/);
  assert.doesNotMatch(server, /req\.query\.secret|req\.body\?\.secret|body\.secret/);
  assert.match(entry, /getByName\("cf-singleton-container"\)/);
  assert.match(entry, /enableInternet: true/);
  assert.doesNotMatch(entry, /@cloudflare\/containers/);
  assert.equal(pkg.dependencies["playwright"], "1.63.0");
  assert.equal(pkg.dependencies["express"], "4.21.2");
  assert.equal("@cloudflare/containers" in pkg.dependencies, false);
});

test("all Cloudflare worker and browser-fetcher JavaScript files pass syntax validation", () => {
  for (const file of ["../server.js", "../resultFetcher.js", "../src/index.js"]) {
    execFileSync(process.execPath, ["--check", fileURLToPath(new URL(file, import.meta.url))]);
  }
});

test("result classification retains dialog, CAPTCHA, table and marks extraction signals", async () => {
  const fetcher = await readFile(new URL("../resultFetcher.js", import.meta.url), "utf8");
  assert.match(fetcher, /detectCaptchaError/);
  assert.match(fetcher, /detectNotFound/);
  assert.match(fetcher, /locator\("table"\)/);
  assert.match(fetcher, /extractUsefulLines/);
  assert.match(fetcher, /captcha_rejected/);
  assert.match(fetcher, /session\.attempts/);
  assert.match(fetcher, /item\.index === yearIndex/);
  assert.match(fetcher, /"SUPP"/);
});
